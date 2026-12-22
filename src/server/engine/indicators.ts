import type { OhlcvBar, SessionBucket, TradeHorizon } from '../../shared/types.js';
import { getIstMinutesNow } from '../data/marketData.js';

export function sma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(values[0] ?? 0);
  if (values.length === 0) return out;
  const k = 2 / (period + 1);
  out[0] = values[0];
  for (let i = 1; i < values.length; i++) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

export function rma(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(0);
  if (values.length === 0) return out;
  out[0] = values[0];
  const alpha = 1 / period;
  for (let i = 1; i < values.length; i++) {
    out[i] = alpha * values[i] + (1 - alpha) * out[i - 1];
  }
  return out;
}

export function atrSeries(bars: OhlcvBar[], period = 14): number[] {
  if (bars.length === 0) return [];
  const tr = bars.map((b, i) => {
    if (i === 0) return b.high - b.low;
    const prevC = bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - prevC), Math.abs(b.low - prevC));
  });
  return rma(tr, period);
}

export function rsiSeries(closes: number[], period = 14): number[] {
  if (closes.length === 0) return [];
  const gains = closes.map((c, i) => (i === 0 ? 0 : Math.max(c - closes[i - 1], 0)));
  const losses = closes.map((c, i) => (i === 0 ? 0 : Math.max(closes[i - 1] - c, 0)));
  const avgG = rma(gains, period);
  const avgL = rma(losses, period);
  return avgG.map((g, i) => {
    const l = Math.max(avgL[i], 1e-12);
    return 100 - 100 / (1 + g / l);
  });
}

export function adxSeries(bars: OhlcvBar[], period = 14): { adx: number[]; pdi: number[]; mdi: number[] } {
  const n = bars.length;
  if (n === 0) return { adx: [], pdi: [], mdi: [] };
  const atr = atrSeries(bars, period);
  const pdm: number[] = [0];
  const mdm: number[] = [0];
  for (let i = 1; i < n; i++) {
    const up = bars[i].high - bars[i - 1].high;
    const dn = bars[i - 1].low - bars[i].low;
    pdm.push(up > dn && up > 0 ? up : 0);
    mdm.push(dn > up && dn > 0 ? dn : 0);
  }
  const sp = rma(pdm, period);
  const sm = rma(mdm, period);
  const pdi = sp.map((v, i) => (100 * v) / Math.max(atr[i], 1e-12));
  const mdi = sm.map((v, i) => (100 * v) / Math.max(atr[i], 1e-12));
  const dx = pdi.map((p, i) => (100 * Math.abs(p - mdi[i])) / Math.max(p + mdi[i], 1e-12));
  return { adx: rma(dx, period), pdi, mdi };
}

export function bollingerSeries(closes: number[], period = 20, mult = 2): {
  mid: Array<number | null>;
  upper: Array<number | null>;
  lower: Array<number | null>;
  width: Array<number | null>;
} {
  const mid = sma(closes, period);
  const upper: Array<number | null> = new Array(closes.length).fill(null);
  const lower: Array<number | null> = new Array(closes.length).fill(null);
  const width: Array<number | null> = new Array(closes.length).fill(null);
  for (let i = period - 1; i < closes.length; i++) {
    const m = mid[i]!;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      variance += (closes[j] - m) ** 2;
    }
    const sd = Math.sqrt(variance / period);
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
    width[i] = m > 0 ? (4 * sd) / m : null;
  }
  return { mid, upper, lower, width };
}

export function macdSeries(closes: number[]): { macd: number[]; signal: number[]; hist: number[] } {
  const e12 = ema(closes, 12);
  const e26 = ema(closes, 26);
  const macd = e12.map((v, i) => v - e26[i]);
  const signal = ema(macd, 9);
  return { macd, signal, hist: macd.map((v, i) => v - signal[i]) };
}

export function supertrendSeries(bars: OhlcvBar[], period = 10, mult = 3): { dir: number[]; line: number[] } {
  const n = bars.length;
  if (n === 0) return { dir: [], line: [] };
  const atr = atrSeries(bars, period);
  const dir = new Array<number>(n).fill(1);
  const line = new Array<number>(n).fill(bars[0].close);
  let upperBand = 0;
  let lowerBand = 0;
  for (let i = 0; i < n; i++) {
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const basicUp = hl2 + mult * atr[i];
    const basicLo = hl2 - mult * atr[i];
    if (i === 0) {
      upperBand = basicUp;
      lowerBand = basicLo;
      dir[i] = 1;
      line[i] = lowerBand;
      continue;
    }
    const prevC = bars[i - 1].close;
    upperBand = basicUp < upperBand || prevC > upperBand ? basicUp : upperBand;
    lowerBand = basicLo > lowerBand || prevC < lowerBand ? basicLo : lowerBand;
    if (bars[i].close > upperBand) dir[i] = 1;
    else if (bars[i].close < lowerBand) dir[i] = -1;
    else dir[i] = dir[i - 1];
    line[i] = dir[i] === 1 ? lowerBand : upperBand;
  }
  return { dir, line };
}

export function sessionVwapSeries(bars: OhlcvBar[]): Array<number | null> {
  const out: Array<number | null> = new Array(bars.length).fill(null);
  let curDay = '';
  let cumPV = 0;
  let cumV = 0;
  for (let i = 0; i < bars.length; i++) {
    const day = bars[i].dateStr.slice(0, 10);
    if (day !== curDay) {
      curDay = day;
      cumPV = 0;
      cumV = 0;
    }
    const tp = (bars[i].high + bars[i].low + bars[i].close) / 3;
    cumPV += tp * bars[i].volume;
    cumV += bars[i].volume;
    out[i] = cumV > 0 ? cumPV / cumV : null;
  }
  return out;
}

export function efficiencyRatio(closes: number[], period = 10): number {
  const n = closes.length;
  if (n <= period) return 0;
  const net = Math.abs(closes[n - 1] - closes[n - 1 - period]);
  let path = 0;
  for (let i = n - period; i < n; i++) {
    path += Math.abs(closes[i] - closes[i - 1]);
  }
  return path > 0 ? net / path : 0;
}

export function rollingMax(arr: number[], period: number, shiftBy = 0): Array<number | null> {
  const out: Array<number | null> = new Array(arr.length).fill(null);
  for (let i = 0; i < arr.length; i++) {
    const end = i - shiftBy;
    const start = end - period + 1;
    if (start < 0 || end < 0) continue;
    let m = -Infinity;
    for (let j = start; j <= end; j++) if (arr[j] > m) m = arr[j];
    out[i] = m;
  }
  return out;
}

export function rollingMin(arr: number[], period: number, shiftBy = 0): Array<number | null> {
  const out: Array<number | null> = new Array(arr.length).fill(null);
  for (let i = 0; i < arr.length; i++) {
    const end = i - shiftBy;
    const start = end - period + 1;
    if (start < 0 || end < 0) continue;
    let m = Infinity;
    for (let j = start; j <= end; j++) if (arr[j] < m) m = arr[j];
    out[i] = m;
  }
  return out;
}

export function pearsonCorr(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 10) return null;
  const a = xs.slice(-n);
  const b = ys.slice(-n);
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const xa = a[i] - ma;
    const xb = b[i] - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  const den = Math.sqrt(da * db);
  return den > 0 ? Number((num / den).toFixed(2)) : null;
}

/** Realistic NSE round-trip transaction cost as a fraction (inspired by market-lab/lab/swing.py). */
export function indianRoundTripCostFrac(horizon: TradeHorizon, notionalInr = 100_000): number {
  if (horizon === 'SWING') {
    // Delivery (CNC): STT 0.1% x2, Stamp 0.015% buy, NSE txn 0.00297% x2, SEBI 0.0001% x2, DP ₹15.93 sell, GST 18%, slippage 0.10% RT
    const stt = 0.002;
    const stamp = 0.00015;
    const txn = 2 * 0.0000297;
    const sebi = 2 * 0.000001;
    const dp = 15.93 / Math.max(notionalInr, 10_000);
    const gst = 0.18 * (txn + sebi + dp);
    const slippage = 0.001;
    return stt + stamp + txn + sebi + dp + gst + slippage;
  }
  // Intraday (MIS): Brokerage ₹40 RT capped @ 0.03%/side, STT 0.025% sell, Stamp 0.003% buy, NSE txn, SEBI, GST, slippage 0.06% RT
  const brok = (2 * Math.min(20, 0.0003 * notionalInr)) / Math.max(notionalInr, 10_000);
  const stt = 0.00025;
  const stamp = 0.00003;
  const txn = 2 * 0.0000297;
  const sebi = 2 * 0.000001;
  const gst = 0.18 * (brok + txn + sebi);
  const slippage = 0.0006;
  return brok + stt + stamp + txn + sebi + gst + slippage;
}

export function getCurrentSessionBucket(): SessionBucket {
  const { minutesOfDay, weekday } = getIstMinutesNow();
  if (weekday === 0 || weekday === 6) return 'CLOSED';
  if (minutesOfDay >= 540 && minutesOfDay < 555) return 'PRE_OPEN';
  if (minutesOfDay >= 555 && minutesOfDay < 570) return 'OPEN_AUCTION';
  if (minutesOfDay >= 570 && minutesOfDay < 675) return 'MORNING_DRIVE'; // 09:30–11:15
  if (minutesOfDay >= 675 && minutesOfDay < 810) return 'MIDDAY_CHOP';   // 11:15–13:30
  if (minutesOfDay >= 810 && minutesOfDay < 930) return 'POWER_HOUR';    // 13:30–15:30
  return 'CLOSED';
}
