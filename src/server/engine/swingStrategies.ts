import type {
  ConvictionComponent,
  Direction,
  EntryPrecisionOption,
  MarketRegimeSummary,
  OhlcvBar,
  SignalPreset,
  TradeSignal,
  UniverseStock,
} from '../../shared/types.js';
import {
  adxSeries,
  atrSeries,
  bollingerSeries,
  ema,
  getCurrentSessionBucket,
  indianRoundTripCostFrac,
  macdSeries,
  rollingMax,
  rollingMin,
  rsiSeries,
  sessionVwapSeries,
  sma,
  supertrendSeries,
} from './indicators.js';
import { classifyWyckoffPhase } from './regime.js';
import { analyzeSmc } from './smc.js';

interface DailyFeatures {
  n: number;
  last: OhlcvBar;
  prev: OhlcvBar;
  ema10: number;
  ema20: number;
  ema20Prev: number;
  sma50: number;
  sma100: number;
  sma200: number;
  atr: number;
  atrPct: number;
  rsi2: number;
  rsi14: number;
  adx: number;
  pdi: number;
  mdi: number;
  macd: number;
  macdSig: number;
  macdPrev: number;
  macdSigPrev: number;
  stDir: number;
  stDirPrev: number;
  stLine: number;
  bbUpper: number;
  bbLower: number;
  bbWidth: number;
  bbWidthMin120: number;
  hh20: number;
  hh55: number;
  hh252: number;
  ll10: number;
  ll20: number;
  ll55: number;
  vAvg50: number;
  volRatio: number;
  turnoverCr: number;
  rs63: number | null;
  roc63: number;
  isNr7Prev: boolean;
  isInsidePrev: boolean;
  uptrend: boolean;
  downtrend: boolean;
}

function buildDailyFeatures(bars: OhlcvBar[], niftyRoc63: number | null): DailyFeatures | null {
  const n = bars.length;
  if (n < 60) return null;
  const closes = bars.map((b) => b.close);
  const highs = bars.map((b) => b.high);
  const lows = bars.map((b) => b.low);
  const vols = bars.map((b) => b.volume);

  const e10 = ema(closes, 10);
  const e20 = ema(closes, 20);
  const s50 = sma(closes, 50);
  const s100 = sma(closes, 100);
  const s200 = sma(closes, 200);
  const atrArr = atrSeries(bars, 14);
  const r2 = rsiSeries(closes, 2);
  const r14 = rsiSeries(closes, 14);
  const { adx, pdi, mdi } = adxSeries(bars, 14);
  const mac = macdSeries(closes);
  const st = supertrendSeries(bars, 10, 3.0);
  const bb = bollingerSeries(closes, 20, 2.0);

  const hh20 = rollingMax(highs, 20, 1);
  const hh55 = rollingMax(highs, 55, 1);
  const hh252 = rollingMax(highs, Math.min(252, n - 1), 1);
  const ll10 = rollingMin(lows, 10, 1);
  const ll20 = rollingMin(lows, 20, 1);
  const ll55 = rollingMin(lows, 55, 1);
  const vAvg50Arr = sma(vols, 50);

  const i = n - 1;
  const last = bars[i];
  const prev = bars[i - 1];
  const c = last.close;
  const atr = atrArr[i] || c * 0.015;
  const vAvg50 = vAvg50Arr[i - 1] ?? vAvg50Arr[i] ?? Math.max(1, last.volume);
  const roc63 = n > 63 && closes[i - 63] > 0 ? ((c - closes[i - 63]) / closes[i - 63]) * 100 : 0;

  const validWidths = bb.width.slice(Math.max(0, i - 120), i).filter((x): x is number => x !== null);
  const bbWidthMin120 = validWidths.length ? Math.min(...validWidths) : bb.width[i] ?? 0.1;

  // NR7 / Inside day on previous bar
  let isNr7Prev = false;
  if (i >= 8) {
    const prevRng = bars[i - 1].high - bars[i - 1].low;
    const min7 = Math.min(...bars.slice(i - 7, i).map((b) => b.high - b.low));
    isNr7Prev = prevRng <= min7 * 1.001;
  }
  const isInsidePrev =
    i >= 2 && bars[i - 1].high < bars[i - 2].high && bars[i - 1].low > bars[i - 2].low;

  const m50 = s50[i] ?? e20[i];
  const m100 = s100[i] ?? m50;
  const m200 = s200[i] ?? m100;

  return {
    n,
    last,
    prev,
    ema10: e10[i],
    ema20: e20[i],
    ema20Prev: e20[i - 1],
    sma50: m50,
    sma100: m100,
    sma200: m200,
    atr,
    atrPct: (atr / Math.max(c, 1)) * 100,
    rsi2: r2[i],
    rsi14: r14[i],
    adx: adx[i],
    pdi: pdi[i],
    mdi: mdi[i],
    macd: mac.macd[i],
    macdSig: mac.signal[i],
    macdPrev: mac.macd[i - 1],
    macdSigPrev: mac.signal[i - 1],
    stDir: st.dir[i],
    stDirPrev: st.dir[i - 1],
    stLine: st.line[i],
    bbUpper: bb.upper[i] ?? c * 1.03,
    bbLower: bb.lower[i] ?? c * 0.97,
    bbWidth: bb.width[i] ?? 0.1,
    bbWidthMin120,
    hh20: hh20[i] ?? c,
    hh55: hh55[i] ?? c,
    hh252: hh252[i] ?? c,
    ll10: ll10[i] ?? c,
    ll20: ll20[i] ?? c,
    ll55: ll55[i] ?? c,
    vAvg50,
    volRatio: vAvg50 > 0 ? last.volume / vAvg50 : 1,
    turnoverCr: (last.close * last.volume) / 1e7,
    rs63: niftyRoc63 !== null ? Number((roc63 - niftyRoc63).toFixed(1)) : null,
    roc63,
    isNr7Prev,
    isInsidePrev,
    uptrend: c > m200 && m50 > m200 && e20[i] >= m50 * 0.985,
    downtrend: c < m200 && m50 < m200 && e20[i] <= m50 * 1.015,
  };
}

interface RawCandidate {
  direction: Direction;
  strategy: string;
  strategyKind: TradeSignal['strategyKind'];
  stopLoss: number;
  triggerNote: string;
  locationNote: string;
  entryPullback: number;
  entryRetest: number;
}

function buildEntryOptions(
  direction: Direction,
  entry: number,
  stopLoss: number,
  target2: number,
  pullbackPx: number,
  retestPx: number
): EntryPrecisionOption[] {
  const sgn = direction === 'LONG' ? 1 : -1;
  const calcRr = (e: number) => {
    const risk = Math.max(0.01, (e - stopLoss) * sgn);
    const reward = (target2 - e) * sgn;
    return Number((reward / risk).toFixed(2));
  };
  return [
    {
      method: 'PULLBACK',
      label: 'Pullback Entry',
      entryPrice: Number(pullbackPx.toFixed(2)),
      pros: 'Tighter stop-loss and highest R:R; enters near value (EMA20 / VWAP / OB midpoint).',
      limitations: 'Misses strong runaway breakouts that never retrace.',
      executionNote: 'Place limit order near support/value zone; cancel if structure closes through SL.',
      rrToT2: calcRr(pullbackPx),
    },
    {
      method: 'BREAKOUT_RETEST',
      label: 'Breakout Retest',
      entryPrice: Number(retestPx.toFixed(2)),
      pros: 'Confirms broken level flipped from resistance to support (lower fakeout rate).',
      limitations: 'Slightly fewer fills; requires patience for retest candle.',
      executionNote: 'Wait for pullback touch + low-volume rejection wick on the flipped level.',
      rrToT2: calcRr(retestPx),
    },
    {
      method: 'CONFIRMATION',
      label: 'Confirmation Close',
      entryPrice: Number(entry.toFixed(2)),
      pros: 'Highest participation probability on true momentum expansion.',
      limitations: 'Wider stop distance and lower R:R if extended from moving averages.',
      executionNote: 'Enter on close/next-open confirmation; respect hard anti-chase ATR limit.',
      rrToT2: calcRr(entry),
    },
  ];
}

export interface EvaluateStockOptions {
  stock: UniverseStock;
  dailyBars: OhlcvBar[];
  niftyRoc63: number | null;
  regime: MarketRegimeSummary;
  preset: SignalPreset;
  sectorRs3m: number | null;
  macroAlignment: 'SUPPORTS' | 'NEUTRAL' | 'CONTRADICTS';
  macroNote: string;
  deliveryPct: number | null;
  dataSource: 'YAHOO_LIVE' | 'NSE_YAHOO' | 'CACHE';
}

export function evaluateSwingSignals(opts: EvaluateStockOptions): {
  signals: TradeSignal[];
  suppressed: number;
} {
  const { stock, dailyBars, niftyRoc63, regime, preset, sectorRs3m, macroAlignment, macroNote, deliveryPct, dataSource } = opts;
  const f = buildDailyFeatures(dailyBars, niftyRoc63);
  if (!f) return { signals: [], suppressed: 0 };

  const smc = analyzeSmc(dailyBars, 2, false);
  const wyckoff = classifyWyckoffPhase(dailyBars);
  const c = f.last.close;
  const change1dPct = f.prev.close > 0 ? ((c - f.prev.close) / f.prev.close) * 100 : 0;
  const rng = Math.max(0.01, f.last.high - f.last.low);
  const upperWickPct = ((f.last.high - Math.max(f.last.open, c)) / rng) * 100;
  const lowerWickPct = ((Math.min(f.last.open, c) - f.last.low) / rng) * 100;
  const body = Math.abs(c - f.last.open);

  const candidates: RawCandidate[] = [];

  // 1. 20-Day Breakout
  if (c > f.hh20 && f.uptrend) {
    candidates.push({
      direction: 'LONG',
      strategy: '20-Day Breakout',
      strategyKind: 'BREAKOUT',
      stopLoss: Math.min(f.ema20, c - 1.8 * f.atr),
      triggerNote: `Closed above 20d high ₹${f.hh20.toFixed(1)} with ${f.volRatio.toFixed(2)}× avg volume`,
      locationNote: `Stage-2 uptrend (C > SMA50 > SMA200), RS63 ${f.rs63 ?? 'n/a'}%`,
      entryPullback: Math.max(f.ema20, f.hh20 - 0.35 * f.atr),
      entryRetest: f.hh20,
    });
  }
  // 2. 55-Day Turtle Breakout
  if (c > f.hh55 && c > f.sma50) {
    candidates.push({
      direction: 'LONG',
      strategy: '55-Day Turtle Breakout',
      strategyKind: 'BREAKOUT',
      stopLoss: c - 2.2 * f.atr,
      triggerNote: `Closed above 55d high ₹${f.hh55.toFixed(1)} (${f.volRatio.toFixed(2)}× vol)`,
      locationNote: `Multi-month breakout above SMA50 (₹${f.sma50.toFixed(1)})`,
      entryPullback: f.hh55 - 0.4 * f.atr,
      entryRetest: f.hh55,
    });
  }
  // 3. VCP Tightening Breakout
  const r10Highs = dailyBars.slice(-11, -1).map((b) => b.high);
  const r10Lows = dailyBars.slice(-11, -1).map((b) => b.low);
  if (r10Highs.length === 10) {
    const r10Max = Math.max(...r10Highs);
    const r10Min = Math.min(...r10Lows);
    if (c >= 0.9 * f.hh252 && r10Max - r10Min < 3.6 * f.atr && c > r10Max && f.uptrend) {
      candidates.push({
        direction: 'LONG',
        strategy: 'VCP Tightening Break',
        strategyKind: 'BREAKOUT',
        stopLoss: r10Min - 0.25 * f.atr,
        triggerNote: `Volatility contraction base broke above ₹${r10Max.toFixed(1)} (${f.volRatio.toFixed(2)}× vol)`,
        locationNote: `Within 10% of 52W high (₹${f.hh252.toFixed(1)})`,
        entryPullback: (r10Max + r10Min) / 2,
        entryRetest: r10Max,
      });
    }
  }
  // 4. Pullback to 20 EMA
  if (f.last.low <= f.ema20 * 1.008 && c > f.ema20 && c > f.last.open && f.uptrend) {
    candidates.push({
      direction: 'LONG',
      strategy: 'Pullback to 20 EMA',
      strategyKind: 'TREND',
      stopLoss: Math.min(f.last.low, f.prev.low) - 0.4 * f.atr,
      triggerNote: `Bullish rejection off 20 EMA (₹${f.ema20.toFixed(1)}) closing green`,
      locationNote: `Uptrend value touch near rising 20 EMA`,
      entryPullback: f.ema20,
      entryRetest: (f.last.low + c) / 2,
    });
  }
  // 5. Pullback to 50 SMA
  if (f.last.low <= f.sma50 * 1.012 && c > f.sma50 && c > f.last.open && c > f.sma200) {
    candidates.push({
      direction: 'LONG',
      strategy: 'Pullback to 50 SMA',
      strategyKind: 'TREND',
      stopLoss: Math.min(f.last.low, f.sma50) - 0.5 * f.atr,
      triggerNote: `Defended 50 SMA (₹${f.sma50.toFixed(1)}) with bullish close`,
      locationNote: `Institutional 50-DMA support above 200-DMA`,
      entryPullback: f.sma50,
      entryRetest: f.sma50 * 1.003,
    });
  }
  // 6. NR7 / Inside-Day Volatility Expansion
  if ((f.isNr7Prev || f.isInsidePrev) && c > f.prev.high && f.uptrend) {
    candidates.push({
      direction: 'LONG',
      strategy: f.isNr7Prev ? 'NR7 Expansion Break' : 'Inside-Day Breakout',
      strategyKind: 'BREAKOUT',
      stopLoss: f.prev.low - 0.3 * f.atr,
      triggerNote: `Broke prior ${f.isNr7Prev ? 'NR7' : 'inside-day'} high ₹${f.prev.high.toFixed(1)}`,
      locationNote: `Tight coil inside primary uptrend`,
      entryPullback: (f.prev.high + f.prev.low) / 2,
      entryRetest: f.prev.high,
    });
  }
  // 7. Volatility Squeeze Break (BB tightest in 120d)
  if (f.bbWidth <= f.bbWidthMin120 * 1.25 && c > f.bbUpper && c > f.sma50) {
    candidates.push({
      direction: 'LONG',
      strategy: 'BB Squeeze Breakout',
      strategyKind: 'BREAKOUT',
      stopLoss: f.ema20 - 0.3 * f.atr,
      triggerNote: `Closed above upper BB (₹${f.bbUpper.toFixed(1)}) from 120d low bandwidth`,
      locationNote: `Compression-to-expansion setup above SMA50`,
      entryPullback: f.ema20,
      entryRetest: f.bbUpper * 0.995,
    });
  }
  // 8. Supertrend Flip Bullish
  if (f.stDir === 1 && f.stDirPrev === -1 && c > f.sma200) {
    candidates.push({
      direction: 'LONG',
      strategy: 'Supertrend Flip Long',
      strategyKind: 'TREND',
      stopLoss: Math.min(f.stLine, c - 1.8 * f.atr),
      triggerNote: `Supertrend(10,3) flipped bullish at ₹${f.stLine.toFixed(1)}`,
      locationNote: `Above 200-DMA structural floor`,
      entryPullback: f.ema20,
      entryRetest: f.stLine + 0.5 * f.atr,
    });
  }
  // 9. RS Leader Dip-Buy (Momentum leaders reclaiming 10 EMA)
  if (f.rs63 !== null && f.rs63 > 10 && f.uptrend && c > f.ema10 && f.prev.close <= f.ema10 * 1.005) {
    candidates.push({
      direction: 'LONG',
      strategy: 'RS Leader Dip-Buy',
      strategyKind: 'TREND',
      stopLoss: f.ll10 - 0.3 * f.atr,
      triggerNote: `Reclaimed 10 EMA with RS63 +${f.rs63}% vs Nifty`,
      locationNote: `Top relative-strength leader holding uptrend`,
      entryPullback: f.ema10,
      entryRetest: f.ema10 * 1.002,
    });
  }
  // 10. MACD > 0 Bullish Cross
  if (f.macd > f.macdSig && f.macdPrev <= f.macdSigPrev && f.macd > 0 && f.uptrend) {
    candidates.push({
      direction: 'LONG',
      strategy: 'MACD > 0 Cross',
      strategyKind: 'TREND',
      stopLoss: c - 2.0 * f.atr,
      triggerNote: `MACD crossed signal above zero line in uptrend`,
      locationNote: `Momentum reset above SMA50/SMA200`,
      entryPullback: f.ema20,
      entryRetest: c - 0.3 * f.atr,
    });
  }
  // 11. RSI(2) Mean-Reversion Dip (in uptrend above SMA200)
  if (f.rsi2 < 12 && c > f.sma200 && c < f.ema20) {
    candidates.push({
      direction: 'LONG',
      strategy: 'RSI(2) Oversold Dip',
      strategyKind: 'MEAN_REVERSION',
      stopLoss: c - 2.2 * f.atr,
      triggerNote: `Extreme short-term washout RSI(2)=${f.rsi2.toFixed(1)}`,
      locationNote: `Long-term uptrend intact above 200-DMA (₹${f.sma200.toFixed(1)})`,
      entryPullback: c - 0.25 * f.atr,
      entryRetest: f.last.low + 0.3 * rng,
    });
  }
  // 12. Bullish Engulfing / Hammer at EMA20 or Bull OB
  const nearBullOb = smc?.orderBlocks.find(
    (z) => z.side === 'BULL' && c >= z.low * 0.985 && f.last.low <= z.high * 1.015
  );
  const isBullEngulf = c > f.last.open && f.prev.close < f.prev.open && c >= f.prev.open && f.last.open <= f.prev.close;
  const isHammer = lowerWickPct >= 50 && upperWickPct <= 22 && body / rng <= 0.38;
  if ((isBullEngulf || isHammer || nearBullOb) && c > f.sma200 && (f.last.low <= f.ema20 * 1.015 || Boolean(nearBullOb))) {
    if (nearBullOb && c > f.last.open) {
      candidates.push({
        direction: 'LONG',
        strategy: 'SMC Bull OB Retest',
        strategyKind: 'SMC',
        stopLoss: nearBullOb.low - 0.35 * f.atr,
        triggerNote: `Rejected unmitigated Bull OB ₹${nearBullOb.low}–₹${nearBullOb.high}`,
        locationNote: `Institutional demand zone above 200-DMA`,
        entryPullback: (nearBullOb.low + nearBullOb.high) / 2,
        entryRetest: nearBullOb.high,
      });
    } else if (isBullEngulf || isHammer) {
      candidates.push({
        direction: 'LONG',
        strategy: isBullEngulf ? 'Bullish Engulfing @EMA' : 'Hammer Rejection @MA',
        strategyKind: 'TREND',
        stopLoss: Math.min(f.last.low, f.prev.low) - 0.3 * f.atr,
        triggerNote: `${isBullEngulf ? 'Engulfing reversal' : 'Long lower-wick hammer'} near EMA20`,
        locationNote: `Buyer absorption at dynamic support`,
        entryPullback: (f.last.low + c) / 2,
        entryRetest: f.ema20,
      });
    }
  }
  // 13. Bearish Breakdown / Pullback (for Intraday / F&O Short Watchlist)
  if (c < f.ll20 && f.downtrend) {
    candidates.push({
      direction: 'SHORT',
      strategy: '20-Day Breakdown (F&O)',
      strategyKind: 'BREAKOUT',
      stopLoss: Math.max(f.ema20, c + 1.8 * f.atr),
      triggerNote: `Closed below 20d low ₹${f.ll20.toFixed(1)} (${f.volRatio.toFixed(2)}× vol)`,
      locationNote: `Downtrend structure (C < SMA50 < SMA200)`,
      entryPullback: Math.min(f.ema20, f.ll20 + 0.35 * f.atr),
      entryRetest: f.ll20,
    });
  } else if (f.last.high >= f.ema20 * 0.992 && c < f.ema20 && c < f.last.open && f.downtrend) {
    candidates.push({
      direction: 'SHORT',
      strategy: 'Pullback to 20 EMA Short (F&O)',
      strategyKind: 'TREND',
      stopLoss: Math.max(f.last.high, f.prev.high) + 0.4 * f.atr,
      triggerNote: `Rejected declining 20 EMA (₹${f.ema20.toFixed(1)}) closing red`,
      locationNote: `Lower-high supply zone in downtrend`,
      entryPullback: f.ema20,
      entryRetest: (f.last.high + c) / 2,
    });
  }

  // Evaluate each candidate through the 4-Gate Pipeline & pick best per direction
  const accepted: TradeSignal[] = [];
  let suppressed = 0;

  for (const cand of candidates) {
    const sgn = cand.direction === 'LONG' ? 1 : -1;
    const riskPts = (c - cand.stopLoss) * sgn;
    if (riskPts <= 0 || riskPts / c > 0.14 || riskPts / c < 0.004) {
      suppressed++;
      continue;
    }

    const costFrac = indianRoundTripCostFrac('SWING');
    const target1 = c + sgn * 1.5 * riskPts;
    const target2 = c + sgn * 2.0 * riskPts;
    const target3 = c + sgn * 3.0 * riskPts;
    const grossRr = 2.0;
    const netRr = ((2.0 * riskPts) / c - costFrac) / (riskPts / c + costFrac);

    // Failed Setup / Trap Warnings (Prompt 1 #4)
    const warnings: string[] = [];
    const distEma20Atr = ((c - f.ema20) * sgn) / Math.max(f.atr, 0.01);
    if (distEma20Atr > 2.2) warnings.push(`Overextended ${distEma20Atr.toFixed(1)}× ATR from 20 EMA (chase risk)`);
    if (cand.direction === 'LONG' && upperWickPct > 42 && cand.strategyKind !== 'MEAN_REVERSION') {
      warnings.push(`Heavy upper-wick supply rejection (${upperWickPct.toFixed(0)}% of bar range)`);
    }
    if (cand.direction === 'SHORT' && lowerWickPct > 42) {
      warnings.push(`Lower-wick buyer absorption (${lowerWickPct.toFixed(0)}% of bar range)`);
    }
    if (f.turnoverCr < 15) warnings.push(`Low daily turnover (₹${f.turnoverCr.toFixed(1)} Cr)`);
    if (cand.direction === 'LONG' && regime.regime === 'TREND_DOWN') {
      warnings.push(`Counter-regime: Nifty is in TREND_DOWN`);
    }
    if (cand.direction === 'LONG' && regime.regime === 'HIGH_VOL_REVERSAL' && cand.strategyKind === 'BREAKOUT') {
      warnings.push(`Breakouts blocked in HIGH_VOL_REVERSAL (VIX=${regime.indiaVix ?? 'high'})`);
    }
    if (macroAlignment === 'CONTRADICTS') warnings.push(`Macro headwind: ${macroNote}`);

    // 7-Component Conviction Score (-100..+100)
    const trendScore =
      cand.direction === 'LONG'
        ? (f.uptrend ? 0.85 : c > f.sma200 ? 0.3 : -0.4) + (f.adx > 22 ? 0.15 : 0)
        : (f.downtrend ? 0.85 : c < f.sma200 ? 0.3 : -0.4) + (f.adx > 22 ? 0.15 : 0);
    const rsScore =
      f.rs63 === null ? 0 : Math.max(-1, Math.min(1, ((cand.direction === 'LONG' ? f.rs63 : -f.rs63) / 15)));
    const volScore =
      f.volRatio >= 1.5 ? 0.9 : f.volRatio >= 1.1 ? 0.45 : f.volRatio >= 0.8 ? 0.0 : -0.45;
    const smcScore =
      smc === null
        ? 0
        : (cand.direction === 'LONG' && smc.bias === 'BULL') || (cand.direction === 'SHORT' && smc.bias === 'BEAR')
          ? 0.8
          : smc.bias === 'NEUTRAL'
            ? 0.1
            : -0.5;
    const secScore =
      sectorRs3m === null ? 0 : Math.max(-1, Math.min(1, (cand.direction === 'LONG' ? sectorRs3m : -sectorRs3m) / 8));
    const macScore = macroAlignment === 'SUPPORTS' ? 0.65 : macroAlignment === 'CONTRADICTS' ? -0.6 : 0;
    const qualScore =
      (deliveryPct !== null ? (deliveryPct >= 50 ? 0.5 : deliveryPct >= 35 ? 0.2 : -0.2) : 0.1) +
      (f.turnoverCr >= 100 ? 0.3 : f.turnoverCr >= 25 ? 0.15 : -0.3);

    const components: ConvictionComponent[] = [
      { key: 'trend', label: 'Trend & ADX Structure', weight: 20, score: Number(Math.max(-1, Math.min(1, trendScore)).toFixed(2)), detail: `ADX ${f.adx.toFixed(1)}, ${wyckoff}` },
      { key: 'rs', label: 'RS vs Nifty (63d)', weight: 20, score: Number(rsScore.toFixed(2)), detail: `${f.rs63 !== null ? `${f.rs63 >= 0 ? '+' : ''}${f.rs63}%` : 'n/a'}` },
      { key: 'volume', label: 'Volume Expansion', weight: 15, score: Number(volScore.toFixed(2)), detail: `${f.volRatio.toFixed(2)}× 50d avg` },
      { key: 'smc', label: 'SMC Structure & Zones', weight: 15, score: Number(smcScore.toFixed(2)), detail: `SMC Bias: ${smc?.bias ?? 'N/A'}` },
      { key: 'sector', label: 'Sector Momentum', weight: 10, score: Number(secScore.toFixed(2)), detail: `${stock.sector} RS3M: ${sectorRs3m !== null ? `${sectorRs3m >= 0 ? '+' : ''}${sectorRs3m}%` : 'n/a'}` },
      { key: 'macro', label: 'Macro Correlations', weight: 10, score: Number(macScore.toFixed(2)), detail: macroNote },
      { key: 'quality', label: 'Liquidity & Delivery', weight: 10, score: Number(Math.max(-1, Math.min(1, qualScore)).toFixed(2)), detail: `₹${f.turnoverCr.toFixed(0)} Cr${deliveryPct !== null ? ` · Del ${deliveryPct.toFixed(0)}%` : ''}` },
    ];

    const totalScore = Math.round(components.reduce((s, x) => s + x.score * x.weight, 0));
    const agreeCount = components.filter((x) => x.score > 0.15).length;

    // 4-Gate Checks
    const g1Pass =
      cand.direction === 'LONG'
        ? c > f.sma200 || cand.strategyKind === 'SMC'
        : c < f.sma200;
    const g2Pass = cand.strategyKind === 'MEAN_REVERSION' ? true : f.volRatio >= (preset === 'STRICT' ? 1.0 : 0.7);
    const g3Pass =
      preset === 'RAW_BASELINE'
        ? true
        : preset === 'BALANCED'
          ? distEma20Atr <= 2.8 && f.turnoverCr >= 15
          : warnings.length === 0 || (warnings.length === 1 && warnings[0].startsWith('Macro headwind'));
    const g4Pass =
      preset === 'RAW_BASELINE'
        ? true
        : preset === 'BALANCED'
          ? totalScore >= 20 && agreeCount >= 3
          : totalScore >= 38 && agreeCount >= 4 && netRr >= 1.5;

    if (!(g1Pass && g2Pass && g3Pass && g4Pass)) {
      suppressed++;
      continue;
    }

    const smcSummary = smc
      ? `${smc.bias} structure · ${smc.orderBlocks.length} active OB · ${smc.fvgs.length} open FVG${smc.swept.length ? ` · ${smc.swept[0]}` : ''}`
      : 'Standard trend structure';

    accepted.push({
      id: `${stock.symbol}|SWING|${cand.strategy}|${f.last.dateStr}`,
      symbol: stock.symbol,
      name: stock.name,
      sector: stock.sector,
      indexTier: stock.indexTier,
      horizon: 'SWING',
      direction: cand.direction,
      strategy: cand.strategy,
      strategyKind: cand.strategyKind,
      preset,
      asOfTime: f.last.time,
      asOfDate: f.last.dateStr,
      ltp: Number(c.toFixed(2)),
      change1dPct: Number(change1dPct.toFixed(2)),
      entry: Number(c.toFixed(2)),
      stopLoss: Number(cand.stopLoss.toFixed(2)),
      target1: Number(target1.toFixed(2)),
      target2: Number(target2.toFixed(2)),
      target3: Number(target3.toFixed(2)),
      riskPts: Number(riskPts.toFixed(2)),
      riskPct: Number(((riskPts / c) * 100).toFixed(2)),
      rrGross: grossRr,
      rrNetCost: Number(netRr.toFixed(2)),
      roundTripCostPct: Number((costFrac * 100).toFixed(3)),
      convictionScore: totalScore,
      convictionPct: Math.round(((totalScore + 100) / 200) * 100),
      agreeCount,
      gates: {
        locationPassed: g1Pass,
        locationReason: cand.locationNote,
        triggerPassed: g2Pass,
        triggerReason: cand.triggerNote,
        trapFilterPassed: g3Pass,
        trapFilterReason: warnings.length ? warnings.join(' · ') : 'Passed anti-chase, wick-trap, regime & liquidity filters',
        confluencePassed: g4Pass,
        confluenceReason: `Score ${totalScore >= 0 ? '+' : ''}${totalScore} (${agreeCount}/7 aligned), Net R:R ${netRr.toFixed(2)}`,
      },
      components,
      entryOptions: buildEntryOptions(cand.direction, c, cand.stopLoss, target2, cand.entryPullback, cand.entryRetest),
      wyckoffPhase: wyckoff,
      rs63Pct: f.rs63,
      volRatio: Number(f.volRatio.toFixed(2)),
      turnoverCr: Number(f.turnoverCr.toFixed(1)),
      atrPct: Number(f.atrPct.toFixed(2)),
      deliveryPct,
      macroAlignment,
      macroNote,
      failedSetupWarnings: warnings,
      dataSource,
      smcSummary,
    });
  }

  // Keep highest-conviction signal per direction for clean, actionable output
  const bestLong = accepted.filter((s) => s.direction === 'LONG').sort((a, b) => b.convictionScore - a.convictionScore)[0];
  const bestShort = accepted.filter((s) => s.direction === 'SHORT').sort((a, b) => b.convictionScore - a.convictionScore)[0];
  const out: TradeSignal[] = [];
  if (bestLong) out.push(bestLong);
  if (bestShort) out.push(bestShort);
  return { signals: out, suppressed };
}

/** Intraday 5m setup detector: ORB Breakout, VWAP Reclaim, Liquidity Sweep (PDH/PDL), SMC Retest. */
export function evaluateIntradaySignals(
  stock: UniverseStock,
  bars5m: OhlcvBar[],
  regime: MarketRegimeSummary,
  preset: SignalPreset,
  dataSource: 'YAHOO_LIVE' | 'CACHE'
): TradeSignal | null {
  if (bars5m.length < 35) return null;
  const days = Array.from(new Set(bars5m.map((b) => b.dateStr.slice(0, 10)))).sort();
  const todayKey = days[days.length - 1];
  const todayBars = bars5m.filter((b) => b.dateStr.slice(0, 10) === todayKey);
  if (todayBars.length < 5) return null;

  const smc = analyzeSmc(bars5m, 2, true);
  if (!smc) return null;

  const vwArr = sessionVwapSeries(bars5m);
  const last = bars5m[bars5m.length - 1];
  const prev = bars5m[bars5m.length - 2];
  const vwap = vwArr[vwArr.length - 1] ?? last.close;
  const atrArr = atrSeries(bars5m, 14);
  const atr = atrArr[atrArr.length - 1] || last.close * 0.004;

  const avgVol =
    bars5m.slice(-21, -1).reduce((s, b) => s + b.volume, 0) / Math.max(1, Math.min(20, bars5m.length - 1));
  const refVol = last.volume > 0 ? last.volume : prev.volume;
  const volRatio = avgVol > 0 ? refVol / avgVol : 1;
  const turnoverCr = (last.close * last.volume) / 1e7;
  const dayOpen = todayBars[0].open;
  const change1dPct = smc.pdc && smc.pdc > 0 ? ((last.close - smc.pdc) / smc.pdc) * 100 : ((last.close - dayOpen) / dayOpen) * 100;

  let dir: Direction | null = null;
  let strat = '';
  let kind: TradeSignal['strategyKind'] = 'ORB';
  let stopLoss = last.close - atr;
  let triggerNote = '';
  let locationNote = '';
  let pullbackPx = vwap;
  let retestPx = last.close;

  // 1. Opening Range Breakout (ORB 15m)
  if (smc.orHigh && smc.orLow && todayBars.length >= 4) {
    const orMid = (smc.orHigh + smc.orLow) / 2;
    if (last.close > smc.orHigh && prev.close <= smc.orHigh * 1.002 && last.close > vwap) {
      dir = 'LONG';
      strat = 'ORB 15m Breakout Long';
      kind = 'ORB';
      stopLoss = Math.min(orMid, last.close - 1.2 * atr);
      triggerNote = `Broke ORH ₹${smc.orHigh.toFixed(1)} above VWAP (${volRatio.toFixed(1)}× vol)`;
      locationNote = `Session OR ₹${smc.orLow.toFixed(1)}–₹${smc.orHigh.toFixed(1)}`;
      pullbackPx = orMid + 0.3 * (smc.orHigh - orMid);
      retestPx = smc.orHigh;
    } else if (last.close < smc.orLow && prev.close >= smc.orLow * 0.998 && last.close < vwap) {
      dir = 'SHORT';
      strat = 'ORB 15m Breakdown Short';
      kind = 'ORB';
      stopLoss = Math.max(orMid, last.close + 1.2 * atr);
      triggerNote = `Broke ORL ₹${smc.orLow.toFixed(1)} below VWAP (${volRatio.toFixed(1)}× vol)`;
      locationNote = `Session OR ₹${smc.orLow.toFixed(1)}–₹${smc.orHigh.toFixed(1)}`;
      pullbackPx = orMid - 0.3 * (orMid - smc.orLow);
      retestPx = smc.orLow;
    }
  }

  // 2. PDH / PDL Liquidity Sweep Reversal
  if (!dir && smc.pdl && last.low < smc.pdl && last.close > smc.pdl && last.close > last.open) {
    dir = 'LONG';
    strat = 'PDL Liquidity Sweep Reclaim';
    kind = 'SWEEP';
    stopLoss = last.low - 0.4 * atr;
    triggerNote = `Swept PDL ₹${smc.pdl.toFixed(1)} and reclaimed with bullish close`;
    locationNote = `Institutional stop-hunt reversal at prior day low`;
    pullbackPx = smc.pdl;
    retestPx = smc.pdl * 1.001;
  } else if (!dir && smc.pdh && last.high > smc.pdh && last.close < smc.pdh && last.close < last.open) {
    dir = 'SHORT';
    strat = 'PDH Liquidity Sweep Reject';
    kind = 'SWEEP';
    stopLoss = last.high + 0.4 * atr;
    triggerNote = `Swept PDH ₹${smc.pdh.toFixed(1)} and rejected back below`;
    locationNote = `Institutional stop-hunt reversal at prior day high`;
    pullbackPx = smc.pdh;
    retestPx = smc.pdh * 0.999;
  }

  // 3. VWAP Pullback Continuation
  if (!dir && last.low <= vwap * 1.0015 && last.close > vwap && last.close > last.open && last.close > dayOpen) {
    dir = 'LONG';
    strat = 'VWAP Pullback Bounce';
    kind = 'TREND';
    stopLoss = Math.min(last.low, vwap) - 0.6 * atr;
    triggerNote = `Defended intraday VWAP ₹${vwap.toFixed(1)} (${volRatio.toFixed(1)}× vol)`;
    locationNote = `Above VWAP & day open ₹${dayOpen.toFixed(1)}`;
    pullbackPx = vwap;
    retestPx = vwap * 1.001;
  } else if (!dir && last.high >= vwap * 0.9985 && last.close < vwap && last.close < last.open && last.close < dayOpen) {
    dir = 'SHORT';
    strat = 'VWAP Rejection Short';
    kind = 'TREND';
    stopLoss = Math.max(last.high, vwap) + 0.6 * atr;
    triggerNote = `Rejected intraday VWAP ₹${vwap.toFixed(1)} (${volRatio.toFixed(1)}× vol)`;
    locationNote = `Below VWAP & day open ₹${dayOpen.toFixed(1)}`;
    pullbackPx = vwap;
    retestPx = vwap * 0.999;
  }

  if (!dir) return null;
  const sgn = dir === 'LONG' ? 1 : -1;
  const riskPts = (last.close - stopLoss) * sgn;
  if (riskPts <= 0 || riskPts / last.close < 0.0015 || riskPts / last.close > 0.03) return null;

  const costFrac = indianRoundTripCostFrac('INTRADAY');
  const netRr = ((2.0 * riskPts) / last.close - costFrac) / (riskPts / last.close + costFrac);
  const warnings: string[] = [];
  const sessionBucket = getCurrentSessionBucket();
  if (sessionBucket === 'MIDDAY_CHOP') warnings.push('Midday chop window (11:15–13:30 IST): higher fakeout risk');
  if (volRatio < 1.1 && kind === 'ORB') warnings.push(`Sub-average breakout volume (${volRatio.toFixed(1)}×)`);
  if (preset === 'STRICT' && netRr < 1.2) warnings.push(`Cost-adjusted R:R compressed (${netRr.toFixed(2)})`);

  const baseScore =
    (volRatio >= 1.5 ? 25 : volRatio >= 1.1 ? 15 : 5) +
    (smc.bias === (dir === 'LONG' ? 'BULL' : 'BEAR') ? 25 : 0) +
    ((dir === 'LONG' && regime.regime === 'TREND_UP') || (dir === 'SHORT' && regime.regime === 'TREND_DOWN') ? 20 : 5) +
    (kind === 'SWEEP' ? 15 : 10) -
    warnings.length * 10;

  const score = Math.max(-100, Math.min(100, baseScore));
  if (preset === 'STRICT' && score < 35) return null;

  const target1 = last.close + sgn * 1.5 * riskPts;
  const target2 = last.close + sgn * 2.0 * riskPts;
  const target3 = last.close + sgn * 3.0 * riskPts;

  return {
    id: `${stock.symbol}|INTRADAY|${strat}|${last.dateStr}`,
    symbol: stock.symbol,
    name: stock.name,
    sector: stock.sector,
    indexTier: stock.indexTier,
    horizon: 'INTRADAY',
    direction: dir,
    strategy: strat,
    strategyKind: kind,
    preset,
    asOfTime: last.time,
    asOfDate: last.dateStr,
    ltp: Number(last.close.toFixed(2)),
    change1dPct: Number(change1dPct.toFixed(2)),
    entry: Number(last.close.toFixed(2)),
    stopLoss: Number(stopLoss.toFixed(2)),
    target1: Number(target1.toFixed(2)),
    target2: Number(target2.toFixed(2)),
    target3: Number(target3.toFixed(2)),
    riskPts: Number(riskPts.toFixed(2)),
    riskPct: Number(((riskPts / last.close) * 100).toFixed(2)),
    rrGross: 2.0,
    rrNetCost: Number(netRr.toFixed(2)),
    roundTripCostPct: Number((costFrac * 100).toFixed(3)),
    convictionScore: score,
    convictionPct: Math.round(((score + 100) / 200) * 100),
    agreeCount: Math.max(2, Math.min(7, Math.round((score + 100) / 30))),
    gates: {
      locationPassed: true,
      locationReason: locationNote,
      triggerPassed: volRatio >= (preset === 'STRICT' ? 1.0 : 0.6),
      triggerReason: triggerNote,
      trapFilterPassed: warnings.length <= 1,
      trapFilterReason: warnings.length ? warnings.join(' · ') : 'Clean intraday structure & session liquidity',
      confluencePassed: score >= (preset === 'RAW_BASELINE' ? -100 : preset === 'BALANCED' ? 20 : 35),
      confluenceReason: `Intraday score +${score} · Flat-by 15:15 IST`,
    },
    components: [
      { key: 'smc', label: 'Intraday Structure/SMC', weight: 25, score: smc.bias === (dir === 'LONG' ? 'BULL' : 'BEAR') ? 0.85 : 0.2, detail: `${smc.bias} 5m bias` },
      { key: 'volume', label: 'Relative 5m Volume', weight: 25, score: volRatio >= 1.5 ? 0.9 : volRatio >= 1.1 ? 0.5 : -0.2, detail: `${volRatio.toFixed(2)}× avg` },
      { key: 'trend', label: 'Regime Alignment', weight: 25, score: (dir === 'LONG' && regime.regime === 'TREND_UP') || (dir === 'SHORT' && regime.regime === 'TREND_DOWN') ? 0.8 : 0.1, detail: regime.regime },
      { key: 'quality', label: 'Cost-Adj R:R', weight: 25, score: netRr >= 1.5 ? 0.8 : netRr >= 1.2 ? 0.4 : -0.3, detail: `Net ${netRr.toFixed(2)}R` },
    ],
    entryOptions: buildEntryOptions(dir, last.close, stopLoss, target2, pullbackPx, retestPx),
    wyckoffPhase: dir === 'LONG' ? 'MARKUP' : 'MARKDOWN',
    rs63Pct: null,
    volRatio: Number(volRatio.toFixed(2)),
    turnoverCr: Number(turnoverCr.toFixed(1)),
    atrPct: Number(((atr / last.close) * 100).toFixed(2)),
    deliveryPct: null,
    sessionBucket,
    macroAlignment: 'NEUTRAL',
    macroNote: 'Intraday 5m VWAP/ORB/SMC driven',
    failedSetupWarnings: warnings,
    dataSource,
    smcSummary: `${smc.bias} 5m · VWAP ₹${vwap.toFixed(1)}${smc.orHigh ? ` · OR ₹${smc.orLow?.toFixed(0)}–${smc.orHigh.toFixed(0)}` : ''}${smc.swept.length ? ` · ${smc.swept[0]}` : ''}`,
  };
}
