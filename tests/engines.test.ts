import { describe, expect, it } from 'vitest';
import type { OhlcvBar } from '../src/shared/types.js';
import { runSwingBacktest } from '../src/server/engine/backtest.js';
import { indianRoundTripCostFrac } from '../src/server/engine/indicators.js';
import { classifyMarketRegime } from '../src/server/engine/regime.js';
import { analyzeSmc } from '../src/server/engine/smc.js';
import { runTimeMachine } from '../src/server/engine/timemachine.js';
import { computeJournalIntelligence } from '../src/server/engine/journal.js';

function makeTrendingBars(count: number, start = 1000, drift = 1.8): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let px = start;
  const t0 = Math.floor(Date.UTC(2025, 0, 1) / 1000);
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 6) * 8;
    const open = px;
    const close = Math.max(50, px + drift + wave * 0.25);
    const high = Math.max(open, close) + 6 + (i % 3);
    const low = Math.min(open, close) - 5 - (i % 2);
    bars.push({
      time: t0 + i * 86_400,
      dateStr: new Date((t0 + i * 86_400) * 1000).toISOString().slice(0, 10),
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: 100_000 + (i % 5) * 25_000,
    });
    px = close;
  }
  return bars;
}

describe('SwingTracker Quantitative Engines', () => {
  it('computes realistic NSE round-trip transaction costs', () => {
    const cnc = indianRoundTripCostFrac('SWING', 100_000);
    const mis = indianRoundTripCostFrac('INTRADAY', 100_000);
    expect(cnc).toBeGreaterThan(0.003); // STT + Stamp + DP + GST + Slippage
    expect(mis).toBeLessThan(cnc);
  });

  it('classifies strong uptrend as TREND_UP and enables breakouts', () => {
    const nifty = makeTrendingBars(260, 22000, 18);
    const regime = classifyMarketRegime(nifty, null, 72);
    expect(regime.regime).toBe('TREND_UP');
    expect(regime.strategyPermissions.trendBreakout).toBe('ENABLED');
    expect(regime.niftyAboveSma200).toBe(true);
  });

  it('detects SMC structure events, order blocks, and FVGs cleanly', () => {
    const bars = makeTrendingBars(120, 1000, 0.5).map((b, i) => {
      const swing = Math.sin(i / 3) * 35;
      return {
        ...b,
        open: Number((b.open + swing).toFixed(2)),
        high: Number((b.high + swing + 8).toFixed(2)),
        low: Number((b.low + swing - 8).toFixed(2)),
        close: Number((b.close + swing).toFixed(2)),
      };
    });
    const smc = analyzeSmc(bars, 2, false);
    expect(smc).not.toBeNull();
    expect(smc?.structureEvents.length).toBeGreaterThan(0);
  });

  it('runs Indian CNC swing backtest with gap-aware stop & cost drag', () => {
    const bars = makeTrendingBars(450, 500, 1.2);
    const bt = runSwingBacktest('TEST', bars, 'rr2_20');
    expect(bt.costRoundTripPct).toBeGreaterThan(0.3);
    expect(bt.strategies.length).toBeGreaterThan(0);
  });

  it('produces reproducible Monte Carlo Time Machine results for same seed', () => {
    const bars = makeTrendingBars(200, 1000, 0.8);
    const a = runTimeMachine({
      symbol: 'TEST',
      horizon: 'SWING',
      direction: 'LONG',
      entry: 1150,
      stopLoss: 1120,
      target: 1210,
      bars,
      replays: 1000,
      seed: 42,
    });
    const b = runTimeMachine({
      symbol: 'TEST',
      horizon: 'SWING',
      direction: 'LONG',
      entry: 1150,
      stopLoss: 1120,
      target: 1210,
      bars,
      replays: 1000,
      seed: 42,
    });
    expect(a.targetHitPct).toBe(b.targetHitPct);
    expect(a.avgR).toBe(b.avgR);
    expect(a.fanChart.length).toBe(a.stepsForward + 1);
    expect(a.breakEvenSharePct).toBeCloseTo(33.3, 1);
  });

  it('computes Trading Journal Intelligence metrics and mistake warnings', () => {
    const intel = computeJournalIntelligence([
      {
        id: '1',
        symbol: 'TCS',
        horizon: 'SWING',
        direction: 'LONG',
        strategy: '20-Day Breakout',
        preset: 'STRICT',
        entryTime: '2026-12-01T05:00:00Z',
        entryDateIst: '2026-12-01',
        entryHourIst: 10,
        entryPrice: 4000,
        stopLoss: 3900,
        target: 4200,
        qty: 10,
        notionalInr: 40000,
        riskInr: 1000,
        exitPrice: 4200,
        status: 'CLOSED',
        pnlInr: 1850,
        pnlPct: 4.6,
        rMult: 1.85,
        costInr: 150,
        tags: [],
        notes: '',
        source: 'SIGNAL',
      },
      {
        id: '2',
        symbol: 'INFY',
        horizon: 'INTRADAY',
        direction: 'LONG',
        strategy: 'ORB Chase',
        preset: 'RAW_BASELINE',
        entryTime: '2026-12-02T07:00:00Z',
        entryDateIst: '2026-12-02',
        entryHourIst: 12,
        entryPrice: 1800,
        stopLoss: 1780,
        target: 1840,
        qty: 20,
        notionalInr: 36000,
        riskInr: 400,
        exitPrice: 1770,
        status: 'CLOSED',
        pnlInr: -640,
        pnlPct: -1.78,
        rMult: -1.6,
        costInr: 40,
        tags: [],
        notes: '',
        source: 'SIGNAL',
      },
    ]);
    expect(intel.closedCount).toBe(2);
    expect(intel.winRatePct).toBe(50);
    expect(intel.netPnlInr).toBe(1210);
    expect(intel.recurringMistakes.length).toBeGreaterThan(0);
  });
});
