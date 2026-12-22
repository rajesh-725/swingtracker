import type { Direction, OhlcvBar, TimeMachinePayload, TradeHorizon } from '../../shared/types.js';

/** Seeded PRNG (Mulberry32) so identical inputs + seed always produce reproducible results. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pct(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[idx];
}

export interface TimeMachineParams {
  symbol: string;
  horizon: TradeHorizon;
  direction: Direction;
  entry: number;
  stopLoss: number;
  target: number;
  bars: OhlcvBar[]; // 5m bars for INTRADAY, 1d bars for SWING
  replays?: number;
  seed?: number;
  stepsForward?: number;
}

/**
 * Monte Carlo Time Machine Replay Engine
 * Ported directly from Jakeschincariol/day-trader-skill/trader-timemachine/timemachine.py
 * with conservative stop-first intrabar checking and break-even edge gap verdict.
 */
export function runTimeMachine(params: TimeMachineParams): TimeMachinePayload {
  const { symbol, horizon, direction, entry, stopLoss, target, bars } = params;
  const replays = Math.max(500, Math.min(10_000, params.replays ?? 5_000));
  const seed = params.seed ?? 19;
  const sgn = direction === 'LONG' ? 1 : -1;
  const risk = (entry - stopLoss) * sgn;
  const reward = (target - entry) * sgn;
  if (risk <= 0 || reward <= 0) {
    throw new Error('Invalid entry/stop/target geometry for direction.');
  }
  const rewardRisk = reward / risk;
  const stepsForward = params.stepsForward ?? (horizon === 'INTRADAY' ? 40 : 15);
  const rand = mulberry32(seed);

  // Build ratio pool: (open, high, low, close) / prevClose
  interface BarRatio {
    o: number;
    h: number;
    l: number;
    c: number;
  }
  const pool: BarRatio[] = [];
  for (let i = 1; i < bars.length; i++) {
    const prevC = bars[i - 1].close;
    const b = bars[i];
    if (prevC <= 0 || b.close <= 0) continue;
    // Skip extreme split/bad prints (>20% single bar move for daily, >5% for 5m)
    const maxChg = horizon === 'INTRADAY' ? 0.05 : 0.18;
    if (Math.abs(b.close / prevC - 1) > maxChg) continue;
    pool.push({
      o: b.open / prevC,
      h: b.high / prevC,
      l: b.low / prevC,
      c: b.close / prevC,
    });
  }

  if (pool.length < 30) {
    throw new Error(`Not enough clean historical bars for replay (${pool.length}).`);
  }

  const sessionsInPool =
    horizon === 'INTRADAY' ? Math.max(1, new Set(bars.map((b) => b.dateStr.slice(0, 10))).size) : Math.floor(bars.length / 20);

  let hitsTarget = 0;
  let hitsStop = 0;
  let hitsNeither = 0;
  let green = 0;
  let sumR = 0;
  const exitPrices: number[] = [];

  // Track fan-chart paths on a subset (up to 1,500) for speed & crisp percentiles
  const fanSampleCount = Math.min(1_500, replays);
  const stepBuckets: number[][] = Array.from({ length: stepsForward + 1 }, () => []);

  for (let rIdx = 0; rIdx < replays; rIdx++) {
    let price = entry;
    let outcome: 'TARGET' | 'STOP' | 'NEITHER' = 'NEITHER';
    let exitPrice = entry;

    if (rIdx < fanSampleCount) stepBuckets[0].push(entry);

    for (let s = 1; s <= stepsForward; s++) {
      const br = pool[Math.floor(rand() * pool.length)];
      const hi = price * br.h;
      const lo = price * br.l;
      const cl = price * br.c;

      if (outcome === 'NEITHER') {
        // Conservative stop-first rule (if a bar touches both stop and target, stop counts!)
        if (direction === 'LONG') {
          if (lo <= stopLoss) {
            outcome = 'STOP';
            exitPrice = stopLoss;
          } else if (hi >= target) {
            outcome = 'TARGET';
            exitPrice = target;
          }
        } else {
          if (hi >= stopLoss) {
            outcome = 'STOP';
            exitPrice = stopLoss;
          } else if (lo <= target) {
            outcome = 'TARGET';
            exitPrice = target;
          }
        }
      }
      price = cl;
      if (rIdx < fanSampleCount) {
        stepBuckets[s].push(outcome === 'NEITHER' ? price : exitPrice);
      }
    }

    if (outcome === 'NEITHER') {
      exitPrice = price;
      hitsNeither++;
    } else if (outcome === 'TARGET') {
      hitsTarget++;
    } else {
      hitsStop++;
    }

    const rMult = outcome === 'TARGET' ? rewardRisk : outcome === 'STOP' ? -1 : ((exitPrice - entry) * sgn) / risk;
    sumR += rMult;
    if (outcome === 'TARGET' || (outcome === 'NEITHER' && (exitPrice - entry) * sgn > 0)) {
      green++;
    }
    exitPrices.push(exitPrice);
  }

  exitPrices.sort((a, b) => a - b);
  const decided = hitsTarget + hitsStop;
  const breakEvenShare = 1 / (1 + rewardRisk);
  const actualShare = decided > 0 ? hitsTarget / decided : 0.5;
  const edgeGapPts = (actualShare - breakEvenShare) * 100;
  const avgR = sumR / replays;
  const neitherPct = (hitsNeither / replays) * 100;

  let verdict: string;
  let verdictTone: TimeMachinePayload['verdictTone'] = 'NEUTRAL';
  if (Math.abs(edgeGapPts) < 5) {
    verdict = rewardRisk === 1 ? 'Close to a coin flip' : 'Close to break-even';
    verdictTone = 'NEUTRAL';
  } else if (edgeGapPts >= 15) {
    verdict = 'Strongly leans toward the target';
    verdictTone = 'POSITIVE';
  } else if (edgeGapPts >= 5) {
    verdict = 'Leans toward the target';
    verdictTone = 'POSITIVE';
  } else if (edgeGapPts <= -15) {
    verdict = 'Strongly leans toward the stop';
    verdictTone = 'NEGATIVE';
  } else {
    verdict = 'Leans toward the stop';
    verdictTone = 'NEGATIVE';
  }

  const notes: string[] = [];
  if (neitherPct > 40) {
    notes.push(`${neitherPct.toFixed(1)}% of replays hit neither stop nor target within ${stepsForward} bars — time-exit dominates.`);
  }
  if ((edgeGapPts > 0 && avgR < 0) || (edgeGapPts < 0 && avgR > 0)) {
    notes.push(`Average R (${avgR >= 0 ? '+' : ''}${avgR.toFixed(2)}R) diverges from decided-share lean due to open-at-end paths.`);
  }
  notes.push('Simulated from recent historical bar ratios; not a prediction of news, gaps, or earnings shocks.');

  // Fan chart percentiles
  const fanChart = stepBuckets.map((bucket, step) => {
    bucket.sort((a, b) => a - b);
    return {
      step,
      p05: Number(pct(bucket, 0.05).toFixed(2)),
      p25: Number(pct(bucket, 0.25).toFixed(2)),
      p50: Number(pct(bucket, 0.5).toFixed(2)),
      p75: Number(pct(bucket, 0.75).toFixed(2)),
      p95: Number(pct(bucket, 0.95).toFixed(2)),
    };
  });

  // 20-bin histogram between P01 and P99
  const hMin = pct(exitPrices, 0.01);
  const hMax = pct(exitPrices, 0.99);
  const binCount = 20;
  const binWidth = Math.max(0.01, (hMax - hMin) / binCount);
  const counts = new Array<number>(binCount).fill(0);
  for (const p of exitPrices) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor((p - hMin) / binWidth)));
    counts[idx]++;
  }
  const histogram = counts.map((count, i) => ({
    binLow: Number((hMin + i * binWidth).toFixed(2)),
    binHigh: Number((hMin + (i + 1) * binWidth).toFixed(2)),
    count,
    pct: Number(((count / replays) * 100).toFixed(1)),
  }));

  // Simple historical rule check on non-overlapping blocks of length stepsForward
  let histSamples = 0;
  let histWins = 0;
  let histSumR = 0;
  const stepStride = Math.max(5, stepsForward);
  for (let i = 0; i + stepsForward < bars.length; i += stepStride) {
    const ePx = bars[i].close;
    const stopDistPct = risk / entry;
    const tgtDistPct = reward / entry;
    const sPx = ePx * (1 - sgn * stopDistPct);
    const tPx = ePx * (1 + sgn * tgtDistPct);
    let outR = ((bars[i + stepsForward].close - ePx) * sgn) / (ePx * stopDistPct);
    for (let j = i + 1; j <= i + stepsForward; j++) {
      if (direction === 'LONG') {
        if (bars[j].low <= sPx) {
          outR = -1;
          break;
        }
        if (bars[j].high >= tPx) {
          outR = rewardRisk;
          break;
        }
      } else {
        if (bars[j].high >= sPx) {
          outR = -1;
          break;
        }
        if (bars[j].low <= tPx) {
          outR = rewardRisk;
          break;
        }
      }
    }
    histSamples++;
    if (outR > 0) histWins++;
    histSumR += outR;
  }

  return {
    symbol,
    horizon,
    direction,
    entry: Number(entry.toFixed(2)),
    stopLoss: Number(stopLoss.toFixed(2)),
    target: Number(target.toFixed(2)),
    rewardRisk: Number(rewardRisk.toFixed(2)),
    replays,
    sessionsInPool,
    stepsForward,
    targetHitPct: Number(((hitsTarget / replays) * 100).toFixed(1)),
    stopHitPct: Number(((hitsStop / replays) * 100).toFixed(1)),
    neitherPct: Number(neitherPct.toFixed(1)),
    greenPct: Number(((green / replays) * 100).toFixed(1)),
    breakEvenSharePct: Number((breakEvenShare * 100).toFixed(1)),
    actualDecidedSharePct: Number((actualShare * 100).toFixed(1)),
    edgeGapPts: Number(edgeGapPts.toFixed(1)),
    avgR: Number(avgR.toFixed(2)),
    medianExit: Number(pct(exitPrices, 0.5).toFixed(2)),
    p05Exit: Number(pct(exitPrices, 0.05).toFixed(2)),
    p95Exit: Number(pct(exitPrices, 0.95).toFixed(2)),
    verdict,
    verdictTone,
    note: notes.join(' '),
    fanChart,
    histogram,
    historicalRule: {
      samples: histSamples,
      wins: histWins,
      winPct: histSamples ? Math.round((histWins / histSamples) * 100) : 0,
      avgR: histSamples ? Number((histSumR / histSamples).toFixed(2)) : 0,
    },
  };
}
