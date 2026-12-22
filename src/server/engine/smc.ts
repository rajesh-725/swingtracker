import type { OhlcvBar, SmcAnalysis, SmcZone, StructureEvent } from '../../shared/types.js';
import { sessionVwapSeries } from './indicators.js';

/**
 * Smart Money Concepts analyzer (BOS / CHoCH, Order Blocks, Fair Value Gaps, PDH/PDL/PDC, ORB, Liquidity Sweeps).
 * Adapted cleanly from market-lab/sm/smc.py + FlowScopeAgent OB/FVG rules.
 */
export function analyzeSmc(bars: OhlcvBar[], swingLen = 2, isIntraday = false): SmcAnalysis | null {
  if (bars.length < Math.max(25, swingLen * 4 + 5)) return null;
  const windowBars = bars.slice(-Math.min(bars.length, 260));
  const n = windowBars.length;
  const lastPrice = windowBars[n - 1].close;

  // Swing highs & lows
  const sh: Array<{ i: number; price: number }> = [];
  const sl: Array<{ i: number; price: number }> = [];
  for (let i = swingLen; i < n - swingLen; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - swingLen; j <= i + swingLen; j++) {
      if (j === i) continue;
      if (windowBars[j].high >= windowBars[i].high) isHigh = false;
      if (windowBars[j].low <= windowBars[i].low) isLow = false;
    }
    if (isHigh) sh.push({ i, price: windowBars[i].high });
    if (isLow) sl.push({ i, price: windowBars[i].low });
  }

  // Structure events (BOS / CHoCH)
  const structureEvents: StructureEvent[] = [];
  let bias: 'BULL' | 'BEAR' | 'NEUTRAL' = 'NEUTRAL';
  let lastSwH: number | null = null;
  let lastSwL: number | null = null;
  let shPtr = 0;
  let slPtr = 0;

  for (let i = 0; i < n; i++) {
    while (shPtr < sh.length && sh[shPtr].i + swingLen <= i) {
      lastSwH = sh[shPtr].price;
      shPtr++;
    }
    while (slPtr < sl.length && sl[slPtr].i + swingLen <= i) {
      lastSwL = sl[slPtr].price;
      slPtr++;
    }
    if (lastSwH !== null && windowBars[i].close > lastSwH) {
      structureEvents.push({
        time: windowBars[i].time,
        type: bias === 'BEAR' ? 'CHoCH' : 'BOS',
        dir: 'bull',
        level: Number(lastSwH.toFixed(2)),
      });
      bias = 'BULL';
      lastSwH = null;
    } else if (lastSwL !== null && windowBars[i].close < lastSwL) {
      structureEvents.push({
        time: windowBars[i].time,
        type: bias === 'BULL' ? 'CHoCH' : 'BOS',
        dir: 'bear',
        level: Number(lastSwL.toFixed(2)),
      });
      bias = 'BEAR';
      lastSwL = null;
    }
  }

  // Order Blocks: last opposite-colored candle before each structure break
  const timeToIdx = new Map<number, number>();
  windowBars.forEach((b, i) => timeToIdx.set(b.time, i));

  const obs: SmcZone[] = [];
  for (const ev of structureEvents) {
    const k = timeToIdx.get(ev.time);
    if (k === undefined) continue;
    const isBull = ev.dir === 'bull';
    let obIdx = -1;
    for (let m = k - 1; m >= Math.max(0, k - 12); m--) {
      if (isBull ? windowBars[m].close < windowBars[m].open : windowBars[m].close > windowBars[m].open) {
        obIdx = m;
        break;
      }
    }
    if (obIdx < 0) continue;
    const obBar = windowBars[obIdx];
    let tested = false;
    let broken = false;
    for (let j = k + 1; j < n; j++) {
      if (isBull) {
        if (windowBars[j].low <= obBar.high) tested = true;
        if (windowBars[j].close < obBar.low) broken = true;
      } else {
        if (windowBars[j].high >= obBar.low) tested = true;
        if (windowBars[j].close > obBar.high) broken = true;
      }
    }
    if (broken) continue;
    const refEdge = lastPrice > obBar.high ? obBar.high : lastPrice < obBar.low ? obBar.low : lastPrice;
    obs.push({
      side: isBull ? 'BULL' : 'BEAR',
      kind: 'OB',
      low: Number(obBar.low.toFixed(2)),
      high: Number(obBar.high.toFixed(2)),
      formedTime: obBar.time,
      status: tested ? 'TESTED' : 'UNTOUCHED',
      distPct: Number((((refEdge - lastPrice) / lastPrice) * 100).toFixed(2)),
    });
  }

  // Fair Value Gaps (3-candle imbalance)
  const fvgs: SmcZone[] = [];
  for (let i = 2; i < n; i++) {
    let side: 'BULL' | 'BEAR' | null = null;
    let lo = 0;
    let hi = 0;
    if (windowBars[i].low > windowBars[i - 2].high) {
      side = 'BULL';
      lo = windowBars[i - 2].high;
      hi = windowBars[i].low;
    } else if (windowBars[i].high < windowBars[i - 2].low) {
      side = 'BEAR';
      lo = windowBars[i].high;
      hi = windowBars[i - 2].low;
    }
    if (!side || hi - lo <= 0) continue;
    let touched = false;
    let filled = false;
    for (let j = i + 1; j < n; j++) {
      if (side === 'BULL') {
        if (windowBars[j].low <= hi) touched = true;
        if (windowBars[j].low <= lo) filled = true;
      } else {
        if (windowBars[j].high >= lo) touched = true;
        if (windowBars[j].high >= hi) filled = true;
      }
    }
    if (filled) continue;
    const refEdge = lastPrice > hi ? hi : lastPrice < lo ? lo : lastPrice;
    fvgs.push({
      side,
      kind: 'FVG',
      low: Number(lo.toFixed(2)),
      high: Number(hi.toFixed(2)),
      formedTime: windowBars[i].time,
      status: touched ? 'TESTED' : 'UNTOUCHED',
      distPct: Number((((refEdge - lastPrice) / lastPrice) * 100).toFixed(2)),
    });
  }

  const nearSort = (zs: SmcZone[]) =>
    zs.sort((a, b) => Math.abs((a.low + a.high) / 2 - lastPrice) - Math.abs((b.low + b.high) / 2 - lastPrice));

  // Liquidity levels (PDH/PDL/PDC, ORB, Sweeps)
  let pdh: number | undefined;
  let pdl: number | undefined;
  let pdc: number | undefined;
  let orHigh: number | undefined;
  let orLow: number | undefined;
  const swept: string[] = [];
  let vwap: number | undefined;

  if (isIntraday) {
    const days = Array.from(new Set(windowBars.map((b) => b.dateStr.slice(0, 10)))).sort();
    const todayKey = days[days.length - 1];
    const prevKey = days.length > 1 ? days[days.length - 2] : undefined;
    const todayBars = windowBars.filter((b) => b.dateStr.slice(0, 10) === todayKey);
    if (prevKey) {
      const prevBars = windowBars.filter((b) => b.dateStr.slice(0, 10) === prevKey);
      if (prevBars.length > 0) {
        pdh = Math.max(...prevBars.map((b) => b.high));
        pdl = Math.min(...prevBars.map((b) => b.low));
        pdc = prevBars[prevBars.length - 1].close;
      }
    }
    const orbBars = todayBars.slice(0, 3); // first 15m (3 x 5m bars)
    if (orbBars.length >= 2) {
      orHigh = Math.max(...orbBars.map((b) => b.high));
      orLow = Math.min(...orbBars.map((b) => b.low));
    }
    if (pdh !== undefined && todayBars.some((b) => b.high > pdh!)) {
      swept.push(lastPrice < pdh ? 'PDH Swept & Rejected' : 'PDH Broken');
    }
    if (pdl !== undefined && todayBars.some((b) => b.low < pdl!)) {
      swept.push(lastPrice > pdl ? 'PDL Swept & Reclaimed' : 'PDL Broken');
    }
    const vwArr = sessionVwapSeries(windowBars);
    const lastVw = vwArr[vwArr.length - 1];
    if (lastVw !== null) vwap = Number(lastVw.toFixed(2));
  } else if (n >= 2) {
    const prev = windowBars[n - 2];
    const curr = windowBars[n - 1];
    pdh = prev.high;
    pdl = prev.low;
    pdc = prev.close;
    if (curr.high > prev.high && curr.close < prev.high) swept.push('Prev Day High Swept & Rejected');
    if (curr.low < prev.low && curr.close > prev.low) swept.push('Prev Day Low Swept & Reclaimed');
  }

  return {
    bias,
    structureEvents: structureEvents.slice(-20),
    orderBlocks: nearSort(obs).slice(0, 6),
    fvgs: nearSort(fvgs).slice(0, 6),
    pdh,
    pdl,
    pdc,
    orHigh,
    orLow,
    swept,
    vwap,
  };
}
