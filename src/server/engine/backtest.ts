import type { BacktestPayload, BacktestStrategySummary, OhlcvBar } from '../../shared/types.js';
import {
  adxSeries,
  atrSeries,
  bollingerSeries,
  ema,
  indianRoundTripCostFrac,
  macdSeries,
  rollingMax,
  rollingMin,
  rsiSeries,
  sma,
  supertrendSeries,
} from './indicators.js';

interface BtResult {
  exitIdx: number;
  exitPrice: number;
}

type ExitMode = 'rr2_20' | 'rr3_40' | 'ema20' | 'trail3' | 'time10';

function followTrade(
  bars: OhlcvBar[],
  atr: number[],
  ema20: number[],
  ie: number,
  stopInit: number,
  mode: ExitMode
): BtResult {
  const n = bars.length;
  const e = bars[ie].open;
  const r = e - stopInit;
  const tgt = mode === 'rr2_20' ? e + 2 * r : mode === 'rr3_40' ? e + 3 * r : null;
  const maxd = mode === 'rr2_20' ? 20 : mode === 'rr3_40' ? 40 : mode === 'time10' ? 10 : 80;

  let st = stopInit;
  let peak = e;
  for (let j = ie; j < Math.min(n, ie + maxd); j++) {
    const b = bars[j];
    if (j > ie && b.open <= st) return { exitIdx: j, exitPrice: b.open }; // Gap through stop
    if (b.low <= st) return { exitIdx: j, exitPrice: st };
    if (tgt !== null && b.high >= tgt) {
      return { exitIdx: j, exitPrice: j > ie ? Math.max(tgt, b.open) : tgt };
    }
    if (mode === 'ema20' && j > ie && b.close < ema20[j]) return { exitIdx: j, exitPrice: b.close };
    if (mode === 'trail3') {
      peak = Math.max(peak, b.close);
      if (peak >= e + r) st = Math.max(st, e); // breakeven at +1R
      st = Math.max(st, peak - 3 * atr[j]);
    }
  }
  const endIdx = Math.min(n - 1, ie + maxd - 1);
  return { exitIdx: endIdx, exitPrice: bars[endIdx].close };
}

/**
 * Multi-strategy Indian CNC delivery swing backtester.
 * Signal at day i close -> Entry at day i+1 open -> Gap-aware stop -> Full CNC cost model.
 * Adapted directly from market-lab/lab/swing.py.
 */
export function runSwingBacktest(
  symbol: string,
  bars: OhlcvBar[],
  exitMode: ExitMode = 'rr2_20'
): BacktestPayload {
  const costFrac = indianRoundTripCostFrac('SWING');
  const n = bars.length;
  if (n < 120) {
    return {
      symbol,
      barsUsed: n,
      costRoundTripPct: Number((costFrac * 100).toFixed(3)),
      fromDate: bars[0]?.dateStr ?? '',
      toDate: bars[n - 1]?.dateStr ?? '',
      strategies: [],
      bestStrategy: null,
      recentTrades: [],
    };
  }

  const closes = bars.map((b) => b.close);
  const highs = bars.map((b) => b.high);
  const lows = bars.map((b) => b.low);
  const vols = bars.map((b) => b.volume);

  const atr = atrSeries(bars, 14);
  const e10 = ema(closes, 10);
  const e20 = ema(closes, 20);
  const s50 = sma(closes, 50);
  const s200 = sma(closes, 200);
  const r2 = rsiSeries(closes, 2);
  const mac = macdSeries(closes);
  const st = supertrendSeries(bars, 10, 3);
  const bb = bollingerSeries(closes, 20, 2);
  const { adx, pdi, mdi } = adxSeries(bars, 14);

  const hh20 = rollingMax(highs, 20, 1);
  const hh55 = rollingMax(highs, 55, 1);
  const ll10 = rollingMin(lows, 10, 1);
  const vAvg50 = sma(vols, 50);

  const isUptrend = (i: number) => {
    const m50 = s50[i] ?? e20[i];
    const m200 = s200[i] ?? m50;
    return closes[i] > m200 && m50 > m200 && e20[i] > m50;
  };

  const stratDefs: Array<{
    name: string;
    kind: 'TREND' | 'MEAN_REVERSION' | 'BREAKOUT';
    evalAt: (i: number) => number | null; // returns stopLoss if triggered
  }> = [
    {
      name: '20-Day Breakout',
      kind: 'BREAKOUT',
      evalAt: (i) => (hh20[i] && closes[i] > hh20[i]! && isUptrend(i) ? closes[i] - 2 * atr[i] : null),
    },
    {
      name: '55-Day Turtle Breakout',
      kind: 'BREAKOUT',
      evalAt: (i) => (hh55[i] && closes[i] > hh55[i]! && isUptrend(i) ? closes[i] - 2.5 * atr[i] : null),
    },
    {
      name: 'Pullback to 20 EMA',
      kind: 'TREND',
      evalAt: (i) =>
        isUptrend(i) && lows[i] <= e20[i] && closes[i] > e20[i] && closes[i] > bars[i].open
          ? Math.min(lows[i], lows[i - 1]) - 0.5 * atr[i]
          : null,
    },
    {
      name: 'Pullback to 50 SMA',
      kind: 'TREND',
      evalAt: (i) => {
        const m50 = s50[i];
        const m200 = s200[i];
        return m50 && m200 && closes[i] > m200 && m50 > m200 && lows[i] <= m50 * 1.01 && closes[i] > m50 && closes[i] > bars[i].open
          ? lows[i] - 0.5 * atr[i]
          : null;
      },
    },
    {
      name: 'RSI(2) Oversold Dip',
      kind: 'MEAN_REVERSION',
      evalAt: (i) => {
        const m200 = s200[i] ?? s50[i];
        return m200 && r2[i] < 10 && closes[i] > m200 ? closes[i] - 2.5 * atr[i] : null;
      },
    },
    {
      name: '3 Down Days in Uptrend',
      kind: 'MEAN_REVERSION',
      evalAt: (i) =>
        i >= 3 && isUptrend(i) && closes[i] < closes[i - 1] && closes[i - 1] < closes[i - 2] && closes[i - 2] < closes[i - 3]
          ? closes[i] - 2.5 * atr[i]
          : null,
    },
    {
      name: 'BB Lower Dip',
      kind: 'MEAN_REVERSION',
      evalAt: (i) => {
        const m200 = s200[i] ?? s50[i];
        return m200 && bb.lower[i] && closes[i] < bb.lower[i]! && closes[i] > m200 ? closes[i] - 2.5 * atr[i] : null;
      },
    },
    {
      name: 'NR7 Expansion Break',
      kind: 'BREAKOUT',
      evalAt: (i) => {
        if (i < 8 || !isUptrend(i)) return null;
        const prevRng = bars[i - 1].high - bars[i - 1].low;
        const min7 = Math.min(...bars.slice(i - 7, i).map((b) => b.high - b.low));
        return prevRng <= min7 * 1.001 && closes[i] > highs[i - 1] ? lows[i - 1] - 0.3 * atr[i] : null;
      },
    },
    {
      name: 'Inside-Day Breakout',
      kind: 'BREAKOUT',
      evalAt: (i) =>
        i >= 3 && isUptrend(i) && highs[i - 1] < highs[i - 2] && lows[i - 1] > lows[i - 2] && closes[i] > highs[i - 2]
          ? lows[i - 1] - 0.3 * atr[i]
          : null,
    },
    {
      name: 'Supertrend Flip Long',
      kind: 'TREND',
      evalAt: (i) => {
        const m200 = s200[i] ?? s50[i];
        return m200 && st.dir[i] === 1 && st.dir[i - 1] === -1 && closes[i] > m200 ? st.line[i] : null;
      },
    },
    {
      name: 'MACD > 0 Cross',
      kind: 'TREND',
      evalAt: (i) =>
        isUptrend(i) && mac.macd[i] > mac.signal[i] && mac.macd[i - 1] <= mac.signal[i - 1] && mac.macd[i] > 0
          ? closes[i] - 2.5 * atr[i]
          : null,
    },
    {
      name: 'ADX Trend Dip-Buy',
      kind: 'TREND',
      evalAt: (i) =>
        isUptrend(i) && adx[i] > 25 && pdi[i] > mdi[i] && closes[i] > e10[i] && closes[i - 1] <= e10[i - 1] && ll10[i]
          ? ll10[i]! - 0.3 * atr[i]
          : null,
    },
    {
      name: 'Pocket Pivot',
      kind: 'BREAKOUT',
      evalAt: (i) => {
        const va = vAvg50[i - 1] ?? 0;
        const m50 = s50[i] ?? closes[i];
        if (!isUptrend(i) || closes[i] <= closes[i - 1] || closes[i] <= e10[i] || lows[i] > m50 * 1.05 || va <= 0) return null;
        let maxDnVol = 0;
        for (let k = Math.max(1, i - 10); k < i; k++) {
          if (closes[k] < closes[k - 1] && vols[k] > maxDnVol) maxDnVol = vols[k];
        }
        return vols[i] > maxDnVol && maxDnVol > 0 ? closes[i] - 2 * atr[i] : null;
      },
    },
  ];

  const startIdx = Math.min(210, Math.floor(n * 0.25));
  const summaries: BacktestStrategySummary[] = [];
  const allRecent: BacktestPayload['recentTrades'] = [];

  for (const def of stratDefs) {
    let busy = -1;
    const trades: Array<{
      entryDate: string;
      exitDate: string;
      days: number;
      entryPrice: number;
      exitPrice: number;
      netPct: number;
      rMult: number;
      inUptrend: boolean;
    }> = [];

    for (let i = startIdx; i < n - 2; i++) {
      const ie = i + 1;
      if (ie <= busy) continue;
      const stop = def.evalAt(i);
      if (stop === null || !Number.isFinite(stop)) continue;
      const e = bars[ie].open;
      const r = e - stop;
      if (r <= 0 || r / e > 0.22) continue;

      const { exitIdx, exitPrice } = followTrade(bars, atr, e20, ie, stop, exitMode);
      busy = exitIdx;
      const gross = (exitPrice - e) / e;
      const net = gross - costFrac;
      const rMult = (net * e) / r;
      trades.push({
        entryDate: bars[ie].dateStr,
        exitDate: bars[exitIdx].dateStr,
        days: exitIdx - ie + 1,
        entryPrice: Number(e.toFixed(2)),
        exitPrice: Number(exitPrice.toFixed(2)),
        netPct: Number((net * 100).toFixed(2)),
        rMult: Number(rMult.toFixed(2)),
        inUptrend: isUptrend(i),
      });
    }

    if (trades.length === 0) continue;

    const wins = trades.filter((t) => t.netPct > 0).length;
    const avgNet = trades.reduce((s, t) => s + t.netPct, 0) / trades.length;
    const avgR = trades.reduce((s, t) => s + t.rMult, 0) / trades.length;
    const grossWin = trades.filter((t) => t.netPct > 0).reduce((s, t) => s + t.netPct, 0);
    const grossLoss = Math.abs(trades.filter((t) => t.netPct < 0).reduce((s, t) => s + t.netPct, 0));
    const pf = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : null;

    // Max drawdown on compounding equity curve
    let eq = 100;
    let peakEq = 100;
    let maxDd = 0;
    for (const t of trades) {
      eq *= 1 + t.netPct / 100;
      peakEq = Math.max(peakEq, eq);
      const dd = ((eq - peakEq) / peakEq) * 100;
      if (dd < maxDd) maxDd = dd;
    }

    const up = trades.filter((t) => t.inUptrend);
    const nonUp = trades.filter((t) => !t.inUptrend);

    summaries.push({
      strategy: def.name,
      kind: def.kind,
      exitMode,
      trades: trades.length,
      wins,
      winRatePct: Math.round((wins / trades.length) * 100),
      avgNetPct: Number(avgNet.toFixed(2)),
      avgR: Number(avgR.toFixed(2)),
      expectancyR: Number(avgR.toFixed(2)),
      profitFactor: pf,
      maxDrawdownPct: Number(maxDd.toFixed(2)),
      avgHoldDays: Number((trades.reduce((s, t) => s + t.days, 0) / trades.length).toFixed(1)),
      regimeStats: {
        uptrendTrades: up.length,
        uptrendWinPct: up.length ? Math.round((up.filter((t) => t.netPct > 0).length / up.length) * 100) : 0,
        uptrendAvgR: up.length ? Number((up.reduce((s, t) => s + t.rMult, 0) / up.length).toFixed(2)) : 0,
        nonUptrendTrades: nonUp.length,
        nonUptrendWinPct: nonUp.length
          ? Math.round((nonUp.filter((t) => t.netPct > 0).length / nonUp.length) * 100)
          : 0,
        nonUptrendAvgR: nonUp.length
          ? Number((nonUp.reduce((s, t) => s + t.rMult, 0) / nonUp.length).toFixed(2))
          : 0,
      },
    });

    for (const t of trades.slice(-3)) {
      allRecent.push({ strategy: def.name, exitMode, ...t });
    }
  }

  summaries.sort((a, b) => b.expectancyR - a.expectancyR);
  allRecent.sort((a, b) => b.entryDate.localeCompare(a.entryDate));

  return {
    symbol,
    barsUsed: n,
    costRoundTripPct: Number((costFrac * 100).toFixed(3)),
    fromDate: bars[startIdx]?.dateStr ?? '',
    toDate: bars[n - 1]?.dateStr ?? '',
    strategies: summaries,
    bestStrategy: summaries[0] ?? null,
    recentTrades: allRecent.slice(0, 25),
  };
}
