import type {
  CorrelationMatrixPayload,
  DailyScanSnapshot,
  MacroAssetReading,
  OhlcvBar,
  SectorPerf,
  SignalPreset,
  StockDetailPayload,
  TradeSignal,
} from '../../shared/types.js';
import { fetchNseQuote, fetchYahooBars, mapConcurrent } from '../data/marketData.js';
import { DEFAULT_UNIVERSE, MACRO_SYMBOLS, SECTOR_INDICES, UNIVERSE_MAP } from '../data/universe.js';
import { buildCorrelationMatrix, buildMacroReadings, evaluateSectorMacroThesis } from './correlations.js';
import {
  adxSeries,
  atrSeries,
  bollingerSeries,
  efficiencyRatio,
  ema,
  getCurrentSessionBucket,
  rsiSeries,
  sessionVwapSeries,
  sma,
} from './indicators.js';
import { classifyMarketRegime, classifyWyckoffPhase } from './regime.js';
import { analyzeSmc } from './smc.js';
import { evaluateIntradaySignals, evaluateSwingSignals } from './swingStrategies.js';

interface CachedMarketContext {
  timestamp: number;
  dailyBarsBySymbol: Map<string, { bars: OhlcvBar[]; source: 'YAHOO_LIVE' | 'CACHE' }>;
  macroBars: Record<string, OhlcvBar[]>;
  sectorBars: Record<string, OhlcvBar[]>;
  macroReadings: MacroAssetReading[];
  failedSymbols: string[];
}

let cachedContext: CachedMarketContext | null = null;
let scanInFlight: Promise<CachedMarketContext> | null = null;
let cachedScanByPreset = new Map<SignalPreset, DailyScanSnapshot>();

function pctChange(bars: OhlcvBar[], days: number): number {
  if (bars.length <= days) return 0;
  const old = bars[bars.length - 1 - days].close;
  const now = bars[bars.length - 1].close;
  return old > 0 ? Number((((now - old) / old) * 100).toFixed(2)) : 0;
}

async function ensureMarketContext(forceFresh = false): Promise<CachedMarketContext> {
  if (!forceFresh && cachedContext && Date.now() - cachedContext.timestamp < 15 * 60_000) {
    return cachedContext;
  }
  if (scanInFlight && !forceFresh) return scanInFlight;

  const job = (async (): Promise<CachedMarketContext> => {
    // 1. Macro & Nifty + VIX
    const macroBars: Record<string, OhlcvBar[]> = {};
    await mapConcurrent(MACRO_SYMBOLS, 5, async (def) => {
      try {
        const res = await fetchYahooBars(def.symbol, '1d', '1y', forceFresh);
        macroBars[def.key] = res.bars;
      } catch {
        // Leave missing gracefully
      }
    });

    // 2. Sector indices
    const sectorBars: Record<string, OhlcvBar[]> = {};
    const uniqueSectorSymbols = Array.from(new Set(SECTOR_INDICES.map((s) => s.sector)));
    await mapConcurrent(SECTOR_INDICES, 5, async (def) => {
      try {
        const res = await fetchYahooBars(def.yahooSymbol, '1d', '1y', forceFresh);
        sectorBars[def.sector] = res.bars;
      } catch {
        // Ignore unavailable sector index
      }
    });
    void uniqueSectorSymbols;

    // 3. Universe daily bars (polite concurrency = 8)
    const dailyBarsBySymbol = new Map<string, { bars: OhlcvBar[]; source: 'YAHOO_LIVE' | 'CACHE' }>();
    const failedSymbols: string[] = [];
    await mapConcurrent(DEFAULT_UNIVERSE, 8, async (stock) => {
      try {
        const res = await fetchYahooBars(stock.symbol, '1d', '2y', forceFresh);
        if (res.bars.length >= 60) {
          dailyBarsBySymbol.set(stock.symbol, res);
        } else {
          failedSymbols.push(stock.symbol);
        }
      } catch {
        failedSymbols.push(stock.symbol);
      }
    });

    const macroReadings = buildMacroReadings(macroBars, MACRO_SYMBOLS);

    const ctx: CachedMarketContext = {
      timestamp: Date.now(),
      dailyBarsBySymbol,
      macroBars,
      sectorBars,
      macroReadings,
      failedSymbols,
    };
    cachedContext = ctx;
    cachedScanByPreset.clear();
    return ctx;
  })();

  scanInFlight = job;
  try {
    return await job;
  } finally {
    if (scanInFlight === job) scanInFlight = null;
  }
}

export async function runFullDailyScan(
  preset: SignalPreset = 'STRICT',
  forceFresh = false
): Promise<DailyScanSnapshot> {
  if (!forceFresh && cachedScanByPreset.has(preset)) {
    return cachedScanByPreset.get(preset)!;
  }

  const ctx = await ensureMarketContext(forceFresh);
  const niftyBars = ctx.macroBars['nifty'] ?? [];
  const vixBars = ctx.macroBars['vix'] ?? null;
  const niftyRoc63 = niftyBars.length > 64 ? pctChange(niftyBars, 63) : null;

  // Breadth (% advancing today)
  let advCount = 0;
  let totalValid = 0;
  for (const [, v] of ctx.dailyBarsBySymbol) {
    if (v.bars.length >= 2) {
      totalValid++;
      if (v.bars[v.bars.length - 1].close > v.bars[v.bars.length - 2].close) advCount++;
    }
  }
  const breadthAdvPct = totalValid > 0 ? (advCount / totalValid) * 100 : 50;
  const regime = classifyMarketRegime(niftyBars, vixBars, breadthAdvPct);

  // Sector heatmap & relative strength
  const sectors: SectorPerf[] = [];
  const sectorRsMap = new Map<string, number>();
  for (const def of SECTOR_INDICES) {
    const members = DEFAULT_UNIVERSE.filter((s) => s.sector === def.sector);
    const rows = members
      .map((m) => {
        const entry = ctx.dailyBarsBySymbol.get(m.symbol);
        if (!entry || entry.bars.length < 22) return null;
        const chg1d = pctChange(entry.bars, 1);
        const chg1w = pctChange(entry.bars, 5);
        const chg1m = pctChange(entry.bars, 21);
        const chg3m = pctChange(entry.bars, 63);
        const rs63 = niftyRoc63 !== null ? Number((chg3m - niftyRoc63).toFixed(1)) : null;
        return { symbol: m.symbol, chg1d, chg1w, chg1m, chg3m, rs63 };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const sBars = ctx.sectorBars[def.sector];
    const avg = (arr: number[]) => (arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : 0);
    const change1dPct = sBars && sBars.length >= 2 ? pctChange(sBars, 1) : avg(rows.map((r) => r.chg1d));
    const change1wPct = sBars && sBars.length >= 6 ? pctChange(sBars, 5) : avg(rows.map((r) => r.chg1w));
    const change1mPct = sBars && sBars.length >= 22 ? pctChange(sBars, 21) : avg(rows.map((r) => r.chg1m));
    const change3mPct = sBars && sBars.length >= 64 ? pctChange(sBars, 63) : avg(rows.map((r) => r.chg3m));
    const rs3m = niftyRoc63 !== null ? Number((change3mPct - niftyRoc63).toFixed(1)) : 0;
    sectorRsMap.set(def.sector, rs3m);

    const breadth = rows.length ? Math.round((rows.filter((r) => r.chg1d > 0).length / rows.length) * 100) : 50;
    const trendStatus: SectorPerf['trendStatus'] =
      rs3m >= 2 && change1mPct >= 0
        ? 'LEADING'
        : rs3m < 2 && change1mPct >= 0
          ? 'IMPROVING'
          : rs3m >= 0 && change1mPct < 0
            ? 'WEAKENING'
            : 'LAGGING';

    const sortedBy1d = [...rows].sort((a, b) => b.chg1d - a.chg1d);
    sectors.push({
      sector: def.sector,
      indexSymbol: def.indexSymbol,
      change1dPct,
      change1wPct,
      change1mPct,
      change3mPct,
      rs3mVsNifty: rs3m,
      breadthAdvPct: breadth,
      stockCount: rows.length,
      leaders: sortedBy1d.slice(0, 3).map((r) => ({ symbol: r.symbol, change1dPct: r.chg1d, rs63Pct: r.rs63 })),
      laggards: sortedBy1d.slice(-2).reverse().map((r) => ({ symbol: r.symbol, change1dPct: r.chg1d, rs63Pct: r.rs63 })),
      trendStatus,
    });
  }
  sectors.sort((a, b) => b.rs3mVsNifty - a.rs3mVsNifty);

  // Swing Signal Scan across entire loaded universe
  const allSwing: TradeSignal[] = [];
  let suppressedCount = 0;
  for (const stock of DEFAULT_UNIVERSE) {
    const entry = ctx.dailyBarsBySymbol.get(stock.symbol);
    if (!entry) continue;
    const macro = evaluateSectorMacroThesis(stock.sector, ctx.macroReadings);
    const { signals, suppressed } = evaluateSwingSignals({
      stock,
      dailyBars: entry.bars,
      niftyRoc63,
      regime,
      preset,
      sectorRs3m: sectorRsMap.get(stock.sector) ?? null,
      macroAlignment: macro.alignment,
      macroNote: macro.note,
      deliveryPct: null,
      dataSource: entry.source,
    });
    allSwing.push(...signals);
    suppressedCount += suppressed;
  }

  const topSwingLongs = allSwing
    .filter((s) => s.direction === 'LONG')
    .sort((a, b) => b.convictionScore - a.convictionScore || b.volRatio - a.volRatio)
    .slice(0, 12);

  const topSwingShorts = allSwing
    .filter((s) => s.direction === 'SHORT')
    .sort((a, b) => b.convictionScore - a.convictionScore || b.volRatio - a.volRatio)
    .slice(0, 8);

  // Intraday 5m Scan on top 20 most active/high-momentum Nifty 50/F&O stocks
  const activePool = DEFAULT_UNIVERSE.map((stock) => {
    const e = ctx.dailyBarsBySymbol.get(stock.symbol);
    if (!e || e.bars.length < 2) return null;
    const last = e.bars[e.bars.length - 1];
    const prev = e.bars[e.bars.length - 2];
    const moveAbs = Math.abs((last.close - prev.close) / Math.max(prev.close, 1));
    const avgVol = e.bars.slice(-20).reduce((s, b) => s + b.volume, 0) / Math.min(20, e.bars.length);
    const volSpike = avgVol > 0 ? last.volume / avgVol : 1;
    return { stock, heat: moveAbs * 100 + volSpike * 0.8 };
  })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.heat - a.heat)
    .slice(0, 18);

  const intradaySigs: TradeSignal[] = [];
  await mapConcurrent(activePool, 6, async ({ stock }) => {
    try {
      const res = await fetchYahooBars(stock.symbol, '5m', '10d', false);
      const sig = evaluateIntradaySignals(stock, res.bars, regime, preset, res.source);
      if (sig) intradaySigs.push(sig);
    } catch {
      // Skip if 5m feed unavailable for this symbol
    }
  });
  intradaySigs.sort((a, b) => b.convictionScore - a.convictionScore);

  const liveCount = Array.from(ctx.dailyBarsBySymbol.values()).filter((v) => v.source === 'YAHOO_LIVE').length;
  const dataStatus: DailyScanSnapshot['dataStatus'] =
    ctx.dailyBarsBySymbol.size === 0
      ? 'OFFLINE_ERROR'
      : liveCount > ctx.dailyBarsBySymbol.size * 0.5
        ? 'LIVE'
        : 'PARTIAL_CACHE';

  const snap: DailyScanSnapshot = {
    generatedAt: new Date().toISOString(),
    asOfDate: regime.asOfDate,
    preset,
    dataStatus,
    dataNote:
      dataStatus === 'OFFLINE_ERROR'
        ? 'Could not reach Yahoo Finance/NSE from this network. Check internet connection and retry Scan.'
        : dataStatus === 'LIVE'
          ? `Live Yahoo Finance + NSE data (${ctx.dailyBarsBySymbol.size}/${DEFAULT_UNIVERSE.length} tickers scanned).`
          : `Using cached local bars (${ctx.dailyBarsBySymbol.size}/${DEFAULT_UNIVERSE.length} tickers loaded).`,
    sessionBucket: getCurrentSessionBucket(),
    universeScanned: ctx.dailyBarsBySymbol.size,
    universeFailed: ctx.failedSymbols.length,
    regime,
    topSwingLongs,
    topSwingShorts,
    topIntradaySetups: intradaySigs.slice(0, 10),
    allSwingSignals: allSwing.sort((a, b) => b.convictionScore - a.convictionScore),
    suppressedCount,
    sectors,
    macroQuick: ctx.macroReadings,
  };

  cachedScanByPreset.set(preset, snap);
  return snap;
}

export async function getCorrelationsData(forceFresh = false): Promise<CorrelationMatrixPayload> {
  const ctx = await ensureMarketContext(forceFresh);
  return buildCorrelationMatrix(ctx.macroBars, ctx.sectorBars, MACRO_SYMBOLS);
}

export async function getNiftyBarsAndMacro(): Promise<{
  niftyBars: OhlcvBar[];
  macroReadings: MacroAssetReading[];
}> {
  const ctx = await ensureMarketContext(false);
  return { niftyBars: ctx.macroBars['nifty'] ?? [], macroReadings: ctx.macroReadings };
}

export async function getStockDetail(
  rawSymbol: string,
  timeframe: '1d' | '5m' = '1d',
  preset: SignalPreset = 'STRICT'
): Promise<StockDetailPayload> {
  const symbol = rawSymbol.toUpperCase().replace(/\.NS$/i, '').trim();
  const stock = UNIVERSE_MAP.get(symbol) ?? {
    symbol,
    name: symbol,
    sector: 'Equities',
    industry: 'Equities',
    indexTier: 'FNO' as const,
  };

  const ctx = await ensureMarketContext(false);
  const dailyPromise = ctx.dailyBarsBySymbol.has(symbol)
    ? Promise.resolve(ctx.dailyBarsBySymbol.get(symbol)!)
    : fetchYahooBars(symbol, '1d', '2y', false);
  const barsPromise = timeframe === '1d' ? dailyPromise : fetchYahooBars(symbol, '5m', '15d', false);

  const [barsRes, dailyRes, quote] = await Promise.all([
    barsPromise,
    dailyPromise,
    fetchNseQuote(symbol, false).catch(() => null),
  ]);

  const bars = barsRes.bars;
  const dBars = dailyRes.bars;
  const closes = bars.map((b) => b.close);
  const dCloses = dBars.map((b) => b.close);

  const ema20Arr = ema(closes, 20).map((v) => Number(v.toFixed(2)));
  const sma50Arr = sma(closes, 50).map((v) => (v !== null ? Number(v.toFixed(2)) : null));
  const sma100Arr = sma(closes, 100).map((v) => (v !== null ? Number(v.toFixed(2)) : null));
  const sma200Arr = sma(closes, 200).map((v) => (v !== null ? Number(v.toFixed(2)) : null));
  const vwArr = timeframe === '5m' ? sessionVwapSeries(bars).map((v) => (v !== null ? Number(v.toFixed(2)) : null)) : new Array(bars.length).fill(null);
  const bb = bollingerSeries(closes, 20, 2);
  const smc = analyzeSmc(bars, 2, timeframe === '5m');

  const dn = dBars.length;
  const ltp = dn > 0 ? dCloses[dn - 1] : 0;
  const prevC = dn > 1 ? dCloses[dn - 2] : ltp;
  const niftyBars = ctx.macroBars['nifty'] ?? [];
  const niftyRoc = (days: number) => (niftyBars.length > days ? pctChange(niftyBars, days) : null);
  const rsCalc = (days: number) => {
    const nR = niftyRoc(days);
    if (nR === null || dn <= days) return null;
    return Number((pctChange(dBars, days) - nR).toFixed(1));
  };

  const dE20 = dn >= 20 ? ema(dCloses, 20)[dn - 1] : null;
  const dS50 = dn >= 50 ? sma(dCloses, 50)[dn - 1] : null;
  const dS100 = dn >= 100 ? sma(dCloses, 100)[dn - 1] : null;
  const dS200 = dn >= 200 ? sma(dCloses, 200)[dn - 1] : null;
  const dAtr = dn >= 15 ? atrSeries(dBars, 14)[dn - 1] : null;
  const dRsi14 = dn >= 15 ? rsiSeries(dCloses, 14)[dn - 1] : null;
  const dRsi2 = dn >= 5 ? rsiSeries(dCloses, 2)[dn - 1] : null;
  const dAdx = dn >= 15 ? adxSeries(dBars, 14).adx[dn - 1] : null;
  const high52w = dn >= 20 ? Math.max(...dBars.slice(-252).map((b) => b.high)) : null;
  const low52w = dn >= 20 ? Math.min(...dBars.slice(-252).map((b) => b.low)) : null;
  const avgVol50 = dn >= 50 ? dBars.slice(-51, -1).reduce((s, b) => s + b.volume, 0) / 50 : null;
  const avgTurn =
    dn >= 20 ? dBars.slice(-20).reduce((s, b) => s + (b.close * b.volume) / 1e7, 0) / 20 : null;

  const regime = classifyMarketRegime(niftyBars, ctx.macroBars['vix'] ?? null, 50);
  const macro = evaluateSectorMacroThesis(stock.sector, ctx.macroReadings);
  const activeSignals: TradeSignal[] = [];
  if (dBars.length >= 60) {
    activeSignals.push(
      ...evaluateSwingSignals({
        stock,
        dailyBars: dBars,
        niftyRoc63: niftyRoc(63),
        regime,
        preset,
        sectorRs3m: null,
        macroAlignment: macro.alignment,
        macroNote: macro.note,
        deliveryPct: quote?.deliveryPct ?? null,
        dataSource: dailyRes.source,
      }).signals
    );
  }
  if (timeframe === '5m') {
    const intra = evaluateIntradaySignals(stock, bars, regime, preset, barsRes.source);
    if (intra) activeSignals.unshift(intra);
  }

  const dist = (ref: number | null) => (ltp && ref ? Number((((ltp - ref) / ref) * 100).toFixed(1)) : null);

  return {
    symbol,
    name: quote?.name ?? stock.name,
    sector: stock.sector,
    industry: quote?.industry ?? stock.industry,
    timeframe,
    asOfDate: bars[bars.length - 1]?.dateStr ?? '',
    dataSource: barsRes.source,
    bars: bars.slice(-160),
    overlays: {
      ema20: ema20Arr.slice(-160),
      sma50: sma50Arr.slice(-160),
      sma100: sma100Arr.slice(-160),
      sma200: sma200Arr.slice(-160),
      vwap: vwArr.slice(-160),
      bbUpper: bb.upper.slice(-160).map((v) => (v !== null ? Number(v.toFixed(2)) : null)),
      bbLower: bb.lower.slice(-160).map((v) => (v !== null ? Number(v.toFixed(2)) : null)),
    },
    smc,
    technicals: {
      ltp: Number(ltp.toFixed(2)),
      change1dPct: prevC > 0 ? Number((((ltp - prevC) / prevC) * 100).toFixed(2)) : 0,
      high52w,
      low52w,
      fromHigh52wPct: dist(high52w),
      rsi14: dRsi14 !== null ? Number(dRsi14.toFixed(1)) : null,
      rsi2: dRsi2 !== null ? Number(dRsi2.toFixed(1)) : null,
      adx14: dAdx !== null ? Number(dAdx.toFixed(1)) : null,
      atr14: dAtr !== null ? Number(dAtr.toFixed(2)) : null,
      atrPct: dAtr && ltp ? Number(((dAtr / ltp) * 100).toFixed(2)) : null,
      er10: dn >= 12 ? Number(efficiencyRatio(dCloses, 10).toFixed(2)) : null,
      rs21Pct: rsCalc(21),
      rs63Pct: rsCalc(63),
      rs126Pct: rsCalc(126),
      volRatio: avgVol50 && avgVol50 > 0 ? Number((dBars[dn - 1].volume / avgVol50).toFixed(2)) : null,
      avgTurnoverCr: avgTurn !== null ? Number(avgTurn.toFixed(1)) : null,
      wyckoffPhase: classifyWyckoffPhase(dBars),
      distEma20Pct: dist(dE20),
      distSma50Pct: dist(dS50),
      distSma100Pct: dist(dS100),
      distSma200Pct: dist(dS200),
      deliveryPct: quote?.deliveryPct ?? null,
    },
    activeSignals,
    macroReadings: ctx.macroReadings,
  };
}
