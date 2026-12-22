import type { MarketRegimeSummary, MarketRegimeType, OhlcvBar, WyckoffPhase } from '../../shared/types.js';
import { efficiencyRatio, ema, sma } from './indicators.js';

/**
 * Objective Pre-Session & Live Market Regime Classifier
 * Combines market-lab/lab/regime.py (Nifty EMA20/50, ER10, India VIX, 5d range)
 * with Prompt 1 #2 objective regime rules and FlowScopeAgent regime typing.
 */
export function classifyMarketRegime(
  niftyBars: OhlcvBar[],
  vixBars: OhlcvBar[] | null,
  breadthAdvPct: number
): MarketRegimeSummary {
  const n = niftyBars.length;
  if (n < 55) {
    return {
      regime: 'SIDEWAYS_RANGE',
      asOfDate: niftyBars[n - 1]?.dateStr ?? 'N/A',
      niftyClose: niftyBars[n - 1]?.close ?? 0,
      niftyChange1dPct: 0,
      niftyChange5dPct: 0,
      niftyAboveEma20: false,
      niftyAboveEma50: false,
      niftyAboveSma200: false,
      efficiencyRatio10: 0,
      range5dPct: 0,
      indiaVix: null,
      vixChange5dPct: null,
      breadthAdvPct,
      confidencePct: 40,
      strategyPermissions: {
        trendBreakout: 'REDUCED',
        pullback: 'REDUCED',
        meanReversion: 'ENABLED',
        intradayOrb: 'REDUCED',
      },
      objectiveRules: ['Insufficient Nifty history (<55 bars); defaulting cautiously to SIDEWAYS_RANGE.'],
      guidance: 'Reduce position sizing until full index history loads.',
    };
  }

  const closes = niftyBars.map((b) => b.close);
  const last = closes[n - 1];
  const prev = closes[n - 2];
  const c5 = closes[n - 6];
  const e20 = ema(closes, 20)[n - 1];
  const e50 = ema(closes, 50)[n - 1];
  const s200Arr = sma(closes, 200);
  const s200 = s200Arr[n - 1] ?? e50;

  const chg1d = prev > 0 ? ((last - prev) / prev) * 100 : 0;
  const chg5d = c5 > 0 ? ((last - c5) / c5) * 100 : 0;
  const er10 = efficiencyRatio(closes, 10);
  const last5 = niftyBars.slice(-5);
  const range5dPct = last5.reduce((s, b) => s + ((b.high - b.low) / Math.max(b.close, 1)) * 100, 0) / last5.length;

  let indiaVix: number | null = null;
  let vixChg5d: number | null = null;
  if (vixBars && vixBars.length >= 6) {
    indiaVix = Number(vixBars[vixBars.length - 1].close.toFixed(2));
    const v5 = vixBars[vixBars.length - 6].close;
    vixChg5d = v5 > 0 ? Number((((indiaVix - v5) / v5) * 100).toFixed(1)) : null;
  }

  const aboveE20 = last > e20;
  const aboveE50 = last > e50;
  const aboveS200 = last > s200;

  const highVol =
    (indiaVix !== null && indiaVix >= 18) ||
    (vixChg5d !== null && vixChg5d >= 15) ||
    range5dPct >= 1.75;

  let regime: MarketRegimeType;
  let confidencePct: number;
  let permissions: MarketRegimeSummary['strategyPermissions'];
  let guidance: string;
  const objectiveRules: string[] = [];

  if (highVol && er10 < 0.42) {
    regime = 'HIGH_VOL_REVERSAL';
    confidencePct = Math.min(92, Math.round(60 + (range5dPct - 1.5) * 20));
    permissions = {
      trendBreakout: 'BLOCKED',
      pullback: 'REDUCED',
      meanReversion: 'ENABLED',
      intradayOrb: 'REDUCED',
    };
    objectiveRules.push(
      `High-volatility condition triggered: India VIX=${indiaVix ?? 'N/A'} (5d chg ${vixChg5d ?? 'N/A'}%), 5d avg range=${range5dPct.toFixed(2)}%, ER10=${er10.toFixed(2)} < 0.42.`
    );
    guidance = 'Fade extremes & liquidity sweeps with tighter stops; avoid chasing breakouts in choppy high-VIX whipsaws.';
  } else if (aboveE20 && e20 > e50 && er10 >= 0.32) {
    regime = 'TREND_UP';
    confidencePct = Math.min(95, Math.round(58 + er10 * 35 + (aboveS200 ? 10 : 0) + (breadthAdvPct >= 55 ? 8 : 0)));
    permissions = {
      trendBreakout: 'ENABLED',
      pullback: 'ENABLED',
      meanReversion: 'REDUCED',
      intradayOrb: 'ENABLED',
    };
    objectiveRules.push(
      `Uptrend rule satisfied: Nifty (${last.toFixed(0)}) > EMA20 (${e20.toFixed(0)}) > EMA50 (${e50.toFixed(0)}) & ER10=${er10.toFixed(2)} >= 0.32.`
    );
    guidance = 'Favor RS leaders, 20-EMA pullbacks, VCP/20d breakouts, and long ORB drives; suppress counter-trend shorts.';
  } else if (!aboveE20 && e20 < e50 && er10 >= 0.32) {
    regime = 'TREND_DOWN';
    confidencePct = Math.min(95, Math.round(58 + er10 * 35 + (!aboveS200 ? 10 : 0) + (breadthAdvPct <= 45 ? 8 : 0)));
    permissions = {
      trendBreakout: 'BLOCKED',
      pullback: 'REDUCED',
      meanReversion: 'REDUCED',
      intradayOrb: 'ENABLED',
    };
    objectiveRules.push(
      `Downtrend rule satisfied: Nifty (${last.toFixed(0)}) < EMA20 (${e20.toFixed(0)}) < EMA50 (${e50.toFixed(0)}) & ER10=${er10.toFixed(2)} >= 0.32.`
    );
    guidance = 'Protect capital on CNC longs; focus on intraday short pullbacks/breakdowns or defensive relative-strength leaders only.';
  } else {
    regime = 'SIDEWAYS_RANGE';
    confidencePct = Math.min(88, Math.round(55 + (0.45 - Math.min(er10, 0.45)) * 60));
    permissions = {
      trendBreakout: 'REDUCED',
      pullback: 'ENABLED',
      meanReversion: 'ENABLED',
      intradayOrb: 'REDUCED',
    };
    objectiveRules.push(
      `Range rule satisfied: ER10=${er10.toFixed(2)} < 0.32 or mixed EMA alignment (Nifty vs EMA20/50).`
    );
    guidance = 'Demand tighter structural locations (VWAP ±2σ, OB/FVG, Range bounds) and take partial profits faster (1.5R–2R).';
  }

  objectiveRules.push(
    `Breadth: ${breadthAdvPct.toFixed(0)}% of scanned universe advancing. Nifty > SMA200: ${aboveS200 ? 'YES' : 'NO'}.`
  );
  if (indiaVix !== null) {
    objectiveRules.push(
      `Volatility filter: India VIX ${indiaVix} (${vixChg5d !== null ? `${vixChg5d >= 0 ? '+' : ''}${vixChg5d}% 5d` : 'n/a'}). Threshold >= 18 flags high-vol regime.`
    );
  }

  return {
    regime,
    asOfDate: niftyBars[n - 1].dateStr,
    niftyClose: Number(last.toFixed(2)),
    niftyChange1dPct: Number(chg1d.toFixed(2)),
    niftyChange5dPct: Number(chg5d.toFixed(2)),
    niftyAboveEma20: aboveE20,
    niftyAboveEma50: aboveE50,
    niftyAboveSma200: aboveS200,
    efficiencyRatio10: Number(er10.toFixed(2)),
    range5dPct: Number(range5dPct.toFixed(2)),
    indiaVix,
    vixChange5dPct: vixChg5d,
    breadthAdvPct: Number(breadthAdvPct.toFixed(0)),
    confidencePct,
    strategyPermissions: permissions,
    objectiveRules,
    guidance,
  };
}

/** Wyckoff market cycle phase classifier based on price vs SMA50/SMA200 and slope. */
export function classifyWyckoffPhase(bars: OhlcvBar[]): WyckoffPhase {
  if (bars.length < 60) return 'ACCUMULATION';
  const closes = bars.map((b) => b.close);
  const n = closes.length;
  const c = closes[n - 1];
  const s50 = sma(closes, 50);
  const s200 = sma(closes, 200);
  const m50 = s50[n - 1] ?? c;
  const m50Prev = s50[Math.max(0, n - 15)] ?? m50;
  const m200 = s200[n - 1] ?? m50;
  const slope50 = m50 - m50Prev;

  if (c > m50 && m50 >= m200 && slope50 >= 0) return 'MARKUP';
  if (c < m50 && m50 <= m200 && slope50 <= 0) return 'MARKDOWN';
  if (c >= m200 && (slope50 < 0 || c < m50)) return 'DISTRIBUTION';
  return 'ACCUMULATION';
}
