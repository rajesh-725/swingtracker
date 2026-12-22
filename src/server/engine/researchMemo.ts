import type { IcResearchMemo, MacroAssetReading, OhlcvBar, QuarterFinancial } from '../../shared/types.js';
import { FACTOR_LABELS, lookupIndustryProfile, SECTOR_MARGIN_NORMS } from '../data/industries.js';
import {
  fetchNseBalance,
  fetchNseQuote,
  fetchNseQuarters,
  fetchWikipediaSummary,
  fetchYahooBars,
} from '../data/marketData.js';
import { DEFAULT_UNIVERSE, UNIVERSE_MAP } from '../data/universe.js';
import { atrSeries, ema, sma } from './indicators.js';
import { classifyWyckoffPhase } from './regime.js';

function pctRet(bars: OhlcvBar[], days: number): number | null {
  if (bars.length <= days) return null;
  const old = bars[bars.length - 1 - days].close;
  const now = bars[bars.length - 1].close;
  return old > 0 ? Number((((now - old) / old) * 100).toFixed(1)) : null;
}

function lin10(val: number | null, low: number, high: number): number | null {
  if (val === null || !Number.isFinite(val)) return null;
  const r = ((val - low) / (high - low)) * 10;
  return Number(Math.max(0, Math.min(10, r)).toFixed(1));
}

function computeYoY(quarters: QuarterFinancial[], field: 'incomeCr' | 'profitCr'): {
  growthPct: number | null;
  pairs: number;
} {
  const byMonth = new Map<string, QuarterFinancial>();
  quarters.forEach((q) => byMonth.set(q.date.slice(0, 7), q));
  let nowSum = 0;
  let prevSum = 0;
  let pairs = 0;
  for (const q of quarters.slice(-4)) {
    const [y, m] = q.date.slice(0, 7).split('-').map(Number);
    const prevKey = `${y - 1}-${String(m).padStart(2, '0')}`;
    const pq = byMonth.get(prevKey);
    if (pq && q[field] !== null && pq[field] !== null) {
      nowSum += q[field]!;
      prevSum += pq[field]!;
      pairs++;
    }
  }
  if (pairs === 0 || prevSum <= 0) return { growthPct: null, pairs };
  return { growthPct: Number((((nowSum - prevSum) / prevSum) * 100).toFixed(1)), pairs };
}

/**
 * Institutional Indian Equity Research Memo Generator (Prompt 2 Framework)
 * Strict zero-fabrication: separates Reported Data, Calculated Metrics, Analyst Assumptions, and Unverified Primary-Filing Items.
 */
export async function generateIcResearchMemo(
  rawSymbol: string,
  niftyBars: OhlcvBar[],
  macroReadings: MacroAssetReading[],
  forceFresh = false
): Promise<IcResearchMemo> {
  const symbol = rawSymbol.toUpperCase().replace(/\.NS$/i, '').trim();
  const meta = UNIVERSE_MAP.get(symbol);

  const [dailyRes, quote, quarters, balance] = await Promise.all([
    fetchYahooBars(symbol, '1d', '2y', forceFresh).catch(() => ({ bars: [] as OhlcvBar[], source: 'CACHE' as const })),
    fetchNseQuote(symbol, forceFresh),
    fetchNseQuarters(symbol, forceFresh),
    fetchNseBalance(symbol, forceFresh),
  ]);

  const name = quote?.name ?? meta?.name ?? symbol;
  const sector = meta?.sector ?? quote?.sector ?? 'Equities';
  const industry = quote?.industry ?? meta?.industry ?? sector;
  const basicIndustry = quote?.basicIndustry ?? meta?.basicIndustry ?? industry;
  const profile = lookupIndustryProfile(basicIndustry, sector);
  const wiki = await fetchWikipediaSummary(name);

  const bars = dailyRes.bars;
  const closes = bars.map((b) => b.close);
  const n = bars.length;
  const ltp = n > 0 ? closes[n - 1] : quote?.ltp ?? null;
  const priceDate = n > 0 ? bars[n - 1].dateStr : new Date().toISOString().slice(0, 10);

  // Financials (TTM & YoY)
  const incVals = quarters.map((q) => q.incomeCr).filter((x): x is number => x !== null);
  const patVals = quarters.map((q) => q.profitCr).filter((x): x is number => x !== null);
  const ttmInc = incVals.length >= 4 ? Number(incVals.slice(-4).reduce((a, b) => a + b, 0).toFixed(1)) : null;
  const ttmPat = patVals.length >= 4 ? Number(patVals.slice(-4).reduce((a, b) => a + b, 0).toFixed(1)) : null;
  const ttmMargin = ttmInc && ttmPat !== null && ttmInc > 0 ? Number(((ttmPat / ttmInc) * 100).toFixed(1)) : null;
  const normMargin = SECTOR_MARGIN_NORMS[sector] ?? 10;

  const incYoY = computeYoY(quarters, 'incomeCr');
  const patYoY = computeYoY(quarters, 'profitCr');
  const latestQ = quarters[quarters.length - 1];
  const prevYearQ = quarters.length >= 5 ? quarters[quarters.length - 5] : undefined;
  const latestQPatYoY =
    latestQ?.profitCr !== null &&
    latestQ?.profitCr !== undefined &&
    prevYearQ?.profitCr !== null &&
    prevYearQ?.profitCr !== undefined &&
    prevYearQ.profitCr > 0
      ? Number((((latestQ.profitCr - prevYearQ.profitCr) / prevYearQ.profitCr) * 100).toFixed(1))
      : null;
  const profitableQ = patVals.filter((p) => p > 0).length;

  const mcapCr = quote?.mcapCr ?? null;
  let pe = quote?.pe && quote.pe > 0 ? quote.pe : null;
  if (!pe && mcapCr && ttmPat && ttmPat > 0) {
    pe = Number((mcapCr / ttmPat).toFixed(1));
  }
  const sectorPe = quote?.sectorPe && quote.sectorPe > 0 ? quote.sectorPe : null;
  const isFinancial = ['Bank', 'PSU Bank', 'Fin Services'].includes(sector);

  // Technicals
  const e20 = n >= 20 ? ema(closes, 20)[n - 1] : null;
  const s50 = n >= 50 ? sma(closes, 50)[n - 1] : null;
  const s100 = n >= 100 ? sma(closes, 100)[n - 1] : null;
  const s200 = n >= 200 ? sma(closes, 200)[n - 1] : null;
  const atr = n >= 15 ? atrSeries(bars, 14)[n - 1] : null;
  const high52w = n >= 20 ? Math.max(...bars.slice(-252).map((b) => b.high)) : quote?.high52w ?? null;
  const low52w = n >= 20 ? Math.min(...bars.slice(-252).map((b) => b.low)) : quote?.low52w ?? null;
  const stock3m = pctRet(bars, 63);
  const nifty3m = pctRet(niftyBars, 63);
  const rs63 = stock3m !== null && nifty3m !== null ? Number((stock3m - nifty3m).toFixed(1)) : null;
  const wyckoff = classifyWyckoffPhase(bars);
  const uptrend = Boolean(ltp && s50 && s200 && ltp > s200 && s50 > s200 && (e20 ?? 0) > s50 * 0.99);
  const distPct = (ref: number | null) =>
    ltp && ref && ref > 0 ? Number((((ltp - ref) / ref) * 100).toFixed(1)) : null;

  // Macro Drivers
  const macroMap = new Map(macroReadings.map((m) => [m.key, m]));
  const macroDrivers: IcResearchMemo['macroDrivers'] = profile.drivers.map((d) => {
    const mr = macroMap.get(d.factor);
    const chg = mr?.change3mPct ?? null;
    let push: IcResearchMemo['macroDrivers'][number]['push'] = 'NEUTRAL';
    if (chg !== null && d.effect !== 0) {
      const thr = d.factor === 'usdinr' ? 1.5 : 3.0;
      if (Math.abs(chg) >= thr) {
        push = d.effect * (chg > 0 ? 1 : -1) > 0 ? 'TAILWIND' : 'HEADWIND';
      }
    } else if (chg !== null && Math.abs(chg) >= 10) {
      push = 'VOLATILITY_RISK';
    }
    return {
      factor: FACTOR_LABELS[d.factor] ?? d.factor,
      effect: d.effect,
      why: d.why,
      chg3mPct: chg,
      push,
    };
  });

  // Peers (fetch cached daily bars for 3m return comparison where available)
  const peerCandidates = DEFAULT_UNIVERSE.filter((u) => u.sector === sector && u.symbol !== symbol).slice(0, 5);
  const peers = await Promise.all(
    peerCandidates.map(async (p) => {
      const [pBarsRes, pQuote] = await Promise.all([
        fetchYahooBars(p.symbol, '1d', '1y', false).catch(() => ({ bars: [] as OhlcvBar[] })),
        fetchNseQuote(p.symbol, false).catch(() => null),
      ]);
      const p3m = pctRet(pBarsRes.bars, 63);
      return {
        symbol: p.symbol,
        name: p.name.slice(0, 28),
        mcapCr: pQuote?.mcapCr ?? null,
        pe: pQuote?.pe ?? null,
        ret3mPct: p3m,
        rs63Pct: p3m !== null && nifty3m !== null ? Number((p3m - nifty3m).toFixed(1)) : null,
      };
    })
  );

  // Scoring — EXACT Prompt 2 Weights summing to 100
  const sizeScore = mcapCr ? lin10(Math.log10(Math.max(mcapCr, 1)), 2.5, 5.5) : null;
  const consistencyScore = patVals.length > 0 ? Number(((profitableQ / patVals.length) * 10).toFixed(1)) : null;
  const marginScore = ttmMargin !== null ? lin10(ttmMargin / normMargin, 0, 2) : null;
  const businessScore =
    sizeScore !== null || consistencyScore !== null || marginScore !== null
      ? Number(
          (
            [sizeScore, consistencyScore, marginScore].filter((x): x is number => x !== null).reduce((a, b) => a + b, 0) /
            [sizeScore, consistencyScore, marginScore].filter((x) => x !== null).length
          ).toFixed(1)
        )
      : null;

  const de = balance.debtToEquity;
  const deScore =
    isFinancial || de === null ? null : de < 0.3 ? 9.5 : de < 0.6 ? 8 : de < 1 ? 6 : de < 2 ? 3.5 : 1.0;
  const finParts = [consistencyScore, marginScore, deScore].filter((x): x is number => x !== null);
  const financialScore = finParts.length ? Number((finParts.reduce((a, b) => a + b, 0) / finParts.length).toFixed(1)) : null;

  // Management & Governance: explicitly PARTIAL — we only score what NSE exposes publicly and flag primary-filing items unverified!
  const govScore: number | null = consistencyScore !== null ? null : null; // Do NOT fabricate governance score without AR/RPT/pledge filings!

  const growthParts = [
    lin10(incYoY.growthPct, -10, 25),
    lin10(patYoY.growthPct, -20, 40),
    lin10(latestQPatYoY, -30, 50),
  ].filter((x): x is number => x !== null);
  const growthScore = growthParts.length
    ? Number((growthParts.reduce((a, b) => a + b, 0) / growthParts.length).toFixed(1))
    : null;

  let valuationScore: number | null = null;
  if (pe && sectorPe) {
    const r = pe / sectorPe;
    valuationScore =
      r <= 0.7 ? 9.0 : r <= 0.9 ? 7.5 : r <= 1.1 ? 6.0 : r <= 1.4 ? 4.5 : r <= 2.0 ? 3.0 : 1.5;
    if (patYoY.growthPct !== null && patYoY.growthPct > 20 && r < 1.5) {
      valuationScore = Math.min(10, valuationScore + 1.0);
    }
  } else if (ttmPat !== null && ttmPat <= 0) {
    valuationScore = 2.0;
  }

  const peerRsVals = peers.map((p) => p.rs63Pct).filter((x): x is number => x !== null);
  const compScore =
    rs63 !== null && peerRsVals.length > 0
      ? lin10(rs63 - peerRsVals.reduce((a, b) => a + b, 0) / peerRsVals.length, -15, 15)
      : rs63 !== null
        ? lin10(rs63, -15, 15)
        : null;

  const scoreBreakdown: IcResearchMemo['scoreBreakdown'] = [
    {
      category: 'Business Quality',
      weight: 20,
      score10: businessScore,
      weightedContribution: businessScore !== null ? Number(((businessScore / 10) * 20).toFixed(1)) : null,
      basis: businessScore !== null ? 'CALCULATED' : 'PARTIAL_DATA',
      note: 'Proxy from scale (Mcap), earnings consistency & margin vs sector norm; moat/pricing power needs AR verification.',
    },
    {
      category: 'Financial Health',
      weight: 20,
      score10: financialScore,
      weightedContribution: financialScore !== null ? Number(((financialScore / 10) * 20).toFixed(1)) : null,
      basis: financialScore !== null ? 'CALCULATED' : 'PARTIAL_DATA',
      note: `Based on NSE quarterly filings & D/E (${isFinancial ? 'N/A for financials' : de ?? 'n/a'}). OCF/FCF/debtor days require full annual report.`,
    },
    {
      category: 'Management & Governance',
      weight: 15,
      score10: govScore,
      weightedContribution: null,
      basis: 'PARTIAL_DATA',
      note: 'Unscored by design: promoter pledging, RPTs, auditor resignations, remuneration & concall shifts require primary filings.',
    },
    {
      category: 'Growth Opportunity',
      weight: 15,
      score10: growthScore,
      weightedContribution: growthScore !== null ? Number(((growthScore / 10) * 15).toFixed(1)) : null,
      basis: growthScore !== null ? 'CALCULATED' : 'PARTIAL_DATA',
      note: `YoY revenue (${incYoY.growthPct ?? 'n/a'}%) & PAT (${patYoY.growthPct ?? 'n/a'}%) across ${patYoY.pairs} paired quarters.`,
    },
    {
      category: 'Valuation',
      weight: 20,
      score10: valuationScore,
      weightedContribution: valuationScore !== null ? Number(((valuationScore / 10) * 20).toFixed(1)) : null,
      basis: valuationScore !== null ? 'REPORTED_DATA' : 'PARTIAL_DATA',
      note: `Current P/E ${pe ?? 'n/a'}× vs sector P/E ${sectorPe ?? 'n/a'}× (TTM).`,
    },
    {
      category: 'Competitive Positioning',
      weight: 10,
      score10: compScore,
      weightedContribution: compScore !== null ? Number(((compScore / 10) * 10).toFixed(1)) : null,
      basis: compScore !== null ? 'CALCULATED' : 'PARTIAL_DATA',
      note: `3M relative strength (${rs63 ?? 'n/a'}%) vs sector peers.`,
    },
  ];

  const verifiedWeightTotal = scoreBreakdown
    .filter((s) => s.weightedContribution !== null)
    .reduce((a, s) => a + s.weight, 0);
  const rawVerifiedSum = scoreBreakdown
    .filter((s) => s.weightedContribution !== null)
    .reduce((a, s) => a + s.weightedContribution!, 0);
  const overallScore100 =
    verifiedWeightTotal >= 35 ? Math.round((rawVerifiedSum / verifiedWeightTotal) * 100) : null;

  // Hard Solvency / Earnings Veto check
  const vetoReasons: string[] = [];
  if (!isFinancial && de !== null && de > 2.5) {
    vetoReasons.push(`High leverage flag: Debt/Equity = ${de.toFixed(2)}× (>2.5× threshold)`);
  }
  if (patVals.length >= 4 && profitableQ <= Math.floor(patVals.length / 2)) {
    vetoReasons.push(`Persistent losses: profitable in only ${profitableQ}/${patVals.length} reported quarters`);
  }
  const vetoTriggered = vetoReasons.length > 0;

  // Valuation Scenarios (transparent EPS x multiple — NEVER fabricated without baseline EPS!)
  const ttmEps = ltp && pe && pe > 0 ? ltp / pe : null;
  const baseGrowth = Math.max(-5, Math.min(25, patYoY.growthPct !== null ? patYoY.growthPct * 0.7 : 10));
  const bearGrowth = Math.max(-15, baseGrowth - 10);
  const bullGrowth = Math.min(35, baseGrowth + 10);
  const anchorPe = sectorPe ?? pe ?? null;

  const makeValRow = (
    scenario: 'Bear' | 'Base' | 'Bull',
    g: number,
    peMultFactor: number,
    basis: string
  ) => {
    const impliedEps = ttmEps ? Number((ttmEps * (1 + g / 100)).toFixed(2)) : null;
    const peMultiple = anchorPe ? Number((anchorPe * peMultFactor).toFixed(1)) : null;
    const estVal = impliedEps && peMultiple ? Number((impliedEps * peMultiple).toFixed(1)) : null;
    const upside = estVal && ltp && ltp > 0 ? Number((((estVal - ltp) / ltp) * 100).toFixed(1)) : null;
    return { scenario, peMultiple, impliedEps, estimatedValue: estVal, upsidePct: upside, basis };
  };

  const valuationScenarios = [
    makeValRow('Bear', bearGrowth, 0.85, 'Conservative EPS growth & 15% multiple compression vs sector P/E'),
    makeValRow('Base', baseGrowth, 1.0, 'Moderated earnings growth at sector-median P/E multiple'),
    makeValRow('Bull', bullGrowth, 1.15, 'Execution beat & 15% quality re-rating premium vs sector P/E'),
  ];

  const fairValue = valuationScenarios[1].estimatedValue;
  const attractiveEntry = fairValue ? Number((fairValue * 0.8).toFixed(1)) : null; // 20% MoS
  const marginOfSafetyPct =
    fairValue && ltp && fairValue > 0 ? Number((((fairValue - ltp) / fairValue) * 100).toFixed(1)) : null;
  const valuationLabel: IcResearchMemo['valuationLabel'] =
    marginOfSafetyPct === null
      ? 'Insufficient data'
      : marginOfSafetyPct >= 15
        ? 'Undervalued'
        : marginOfSafetyPct >= -10
          ? 'Fairly valued'
          : 'Expensive';

  // Classification & Decision
  let classification: IcResearchMemo['classification'] = 'Watchlist' as IcResearchMemo['classification'];
  if (vetoTriggered) classification = 'Avoid';
  else if (overallScore100 !== null && overallScore100 >= 75 && profitableQ === patVals.length && (patYoY.growthPct ?? 0) >= 12)
    classification = 'High-quality compounder';
  else if ((patYoY.growthPct ?? 0) >= 20) classification = 'Growth opportunity';
  else if (valuationLabel === 'Undervalued' && (overallScore100 ?? 0) >= 55) classification = 'Value opportunity';
  else if (['Metal', 'Energy', 'Infra'].includes(sector)) classification = 'Cyclical opportunity';
  else classification = 'Speculative investment';

  let decision: IcResearchMemo['decision'] = 'Watchlist';
  if (vetoTriggered || (verifiedWeightTotal >= 50 && overallScore100 !== null && overallScore100 < 45)) decision = 'Avoid';
  else if (verifiedWeightTotal >= 50 && overallScore100 !== null && overallScore100 >= 72 && valuationLabel !== 'Expensive' && uptrend) decision = 'Buy';
  else if (verifiedWeightTotal >= 50 && overallScore100 !== null && overallScore100 >= 62 && uptrend) decision = 'Hold';
  else decision = 'Watchlist';

  // SWOT
  const strengths: string[] = [];
  const weaknesses: string[] = [];
  const opportunities: string[] = [];
  const threats: string[] = [];
  if (patYoY.growthPct !== null && patYoY.growthPct > 15) strengths.push(`PAT grew +${patYoY.growthPct}% YoY (${patYoY.pairs} paired Qs).`);
  if (incYoY.growthPct !== null && incYoY.growthPct > 12) strengths.push(`Revenue grew +${incYoY.growthPct}% YoY.`);
  if (ttmMargin !== null && ttmMargin >= normMargin) strengths.push(`Net margin ${ttmMargin}% beats ${sector} norm (~${normMargin}%).`);
  if (patVals.length >= 6 && profitableQ === patVals.length) strengths.push(`Profitable in all ${patVals.length} recent quarters.`);
  if (!isFinancial && de !== null && de < 0.3) strengths.push(`Low balance-sheet leverage (D/E ${de.toFixed(2)}×).`);
  if (rs63 !== null && rs63 > 8) strengths.push(`Outperformed Nifty by +${rs63}% over 3M.`);

  if (patYoY.growthPct !== null && patYoY.growthPct < -5) weaknesses.push(`PAT contracted ${patYoY.growthPct}% YoY.`);
  if (ttmMargin !== null && ttmMargin < normMargin * 0.6) weaknesses.push(`Thin margin (${ttmMargin}% vs ~${normMargin}% norm).`);
  if (!isFinancial && de !== null && de > 1.2) weaknesses.push(`Elevated leverage (D/E ${de.toFixed(2)}×).`);
  if (pe && sectorPe && pe > sectorPe * 1.4) weaknesses.push(`Valuation premium (${pe}× vs sector ${sectorPe}×) leaves slim margin of safety.`);
  if (patVals.length > profitableQ) weaknesses.push(`Reported losses in ${patVals.length - profitableQ}/${patVals.length} quarters.`);

  if (valuationLabel === 'Undervalued' && (patYoY.growthPct ?? 0) > 0) opportunities.push('Trading below base fair-value estimate with positive earnings momentum.');
  if (uptrend && (distPct(high52w) ?? -99) > -10) opportunities.push('Constructive Stage-2 uptrend within 10% of 52W high.');
  macroDrivers.filter((m) => m.push === 'TAILWIND').forEach((m) => opportunities.push(`${m.factor} tailwind (${m.why}).`));

  macroDrivers.filter((m) => m.push === 'HEADWIND').forEach((m) => threats.push(`${m.factor} headwind (${m.why}).`));
  if ((distPct(high52w) ?? 0) < -25) threats.push(`Deep drawdown (${distPct(high52w)}% from 52W high) signals overhead supply.`);
  if (atr && ltp && (atr / ltp) * 100 > 3.2) threats.push(`High daily volatility (ATR ${((atr / ltp) * 100).toFixed(1)}%).`);
  threats.push('Unverified primary-filing items (RPTs, pledging, OCF vs PAT, auditor notes) must be reviewed before sizing.');

  const executiveSummary = [
    `${name} (${symbol}) — ${profile.what}`,
    `Market Cap: ${mcapCr ? `₹${mcapCr.toLocaleString('en-IN')} Cr` : 'N/A'} | LTP: ${ltp ? `₹${ltp.toFixed(2)} (${priceDate})` : 'N/A'} | P/E: ${pe ?? 'N/A'}× vs Sector ${sectorPe ?? 'N/A'}×.`,
    `TTM Revenue: ${ttmInc ? `₹${ttmInc.toLocaleString('en-IN')} Cr` : 'N/A'} | TTM PAT: ${ttmPat !== null ? `₹${ttmPat.toLocaleString('en-IN')} Cr` : 'N/A'} | Net Margin: ${ttmMargin !== null ? `${ttmMargin}%` : 'N/A'}.`,
    `Verified IC Score: ${overallScore100 !== null ? `${overallScore100}/100` : 'N/A'} (weighted over ${verifiedWeightTotal}/100 publicly verifiable points; Governance requires manual AR/filing audit).`,
    `Technical Context: ${wyckoff} phase (${uptrend ? 'Uptrend' : 'Non-uptrend'}), RS63 vs Nifty: ${rs63 !== null ? `${rs63 >= 0 ? '+' : ''}${rs63}%` : 'N/A'}. Decision: ${decision}.`,
  ];

  return {
    symbol,
    name,
    sector,
    industry,
    basicIndustry,
    generatedAt: new Date().toISOString(),
    priceDate,
    ltp,
    mcapCr,
    pe,
    sectorPe,
    deliveryPct: quote?.deliveryPct ?? null,
    high52w,
    low52w,
    classification,
    decision,
    overallScore100,
    verifiedWeightTotal,
    vetoTriggered,
    vetoReasons,
    scoreBreakdown,
    executiveSummary,
    wiki,
    businessDescription: profile.what,
    financials: {
      quarters,
      ttmIncomeCr: ttmInc,
      ttmProfitCr: ttmPat,
      ttmMarginPct: ttmMargin,
      normMarginPct: normMargin,
      incomeGrowthYoYPct: incYoY.growthPct,
      profitGrowthYoYPct: patYoY.growthPct,
      latestQProfitYoYPct: latestQPatYoY,
      profitableQuarters: profitableQ,
      totalQuarters: patVals.length,
      debtToEquity: de,
      balanceAsOf: balance.asOf,
      unverifiedItems: [
        '5-year Cash Flow Statement (OCF vs PAT conversion & FCF)',
        'Working capital efficiency (Debtor days, Inventory days)',
        'ROE / ROCE & incremental return on capital employed',
        'Capex split (maintenance vs growth) & contingent liabilities',
        'Notes to accounts for exceptional/other income quality',
      ],
    },
    governance: {
      verifiedChecks: [
        `Earnings consistency tracked across ${patVals.length} NSE integrated filings (${profitableQ} profitable).`,
        `Consolidated filings prioritized automatically over standalone where available.`,
      ],
      unverifiedChecks: [
        'Promoter shareholding trend & share pledging % (check latest BSE/NSE SHP)',
        'Related-party transactions (RPTs) % of revenue/PAT',
        'Auditor qualifications, emphasis of matter, or resignations',
        'Executive remuneration vs profit growth & minority alignment',
        'Management guidance vs actual delivery across earnings call transcripts',
      ],
      positives: strengths.slice(0, 3),
      warnings: [
        ...(vetoReasons),
        ...(weaknesses.slice(0, 2)),
        'Governance score intentionally left unpopulated until primary AR/SHP/concall documents are attached.',
      ].slice(0, 3),
    },
    growthScenarios: [
      {
        scenario: 'Bear',
        patGrowthPct: Number(bearGrowth.toFixed(1)),
        marginAssumptionPct: ttmMargin !== null ? Number((ttmMargin - 1.5).toFixed(1)) : null,
        assumptions: 'Demand slowdown, pricing pressure, or macro headwinds compress margins by ~150 bps.',
      },
      {
        scenario: 'Base',
        patGrowthPct: Number(baseGrowth.toFixed(1)),
        marginAssumptionPct: ttmMargin,
        assumptions: 'Normalized sector trajectory with moderated YoY earnings growth and stable margins.',
      },
      {
        scenario: 'Bull',
        patGrowthPct: Number(bullGrowth.toFixed(1)),
        marginAssumptionPct: ttmMargin !== null ? Number((ttmMargin + 1.5).toFixed(1)) : null,
        assumptions: 'Market-share gains, operating leverage, and favorable macro tailwinds expand margins ~150 bps.',
      },
    ],
    valuationScenarios,
    fairValueEstimate: fairValue,
    attractiveEntryPrice: attractiveEntry,
    marginOfSafetyPct,
    valuationLabel,
    peers,
    technicals: {
      uptrend,
      wyckoffPhase: wyckoff,
      rs63Pct: rs63,
      fromHigh52wPct: distPct(high52w),
      atrPct: atr && ltp ? Number(((atr / ltp) * 100).toFixed(2)) : null,
      distEma20Pct: distPct(e20),
      distSma50Pct: distPct(s50),
      distSma100Pct: distPct(s100),
      distSma200Pct: distPct(s200),
      confirmsFundamental:
        uptrend && decision !== 'Avoid'
          ? 'Price action CONFIRMS constructive thesis (Stage-2 uptrend above 50/200-DMA).'
          : !uptrend && valuationLabel === 'Undervalued'
            ? 'Price action DIVERGES from valuation (cheap but in base/downtrend — wait for technical reclaim).'
            : 'Price action urges caution / patience on entry timing.',
    },
    macroDrivers,
    swot: {
      strengths: strengths.length ? strengths : ['No standout numeric strength detected in available filings.'],
      weaknesses: weaknesses.length ? weaknesses : ['No major numeric weakness flagged in available filings.'],
      opportunities: opportunities.length ? opportunities : ['Monitor next quarterly results for catalyst inflection.'],
      threats: threats.length ? threats : ['Standard equity market and macro risk.'],
    },
    topRisks: [
      {
        title: 'Valuation & Expectations Risk',
        severity: valuationLabel === 'Expensive' ? 'HIGH' : 'MEDIUM',
        whatCouldHappen: pe && sectorPe ? `Multiple derating if P/E (${pe}×) reverts toward sector norm (${sectorPe}×).` : 'Earnings miss triggers P/E compression.',
        earlyWarning: 'Two consecutive quarters of slowing YoY PAT growth.',
        invalidator: 'Margin contraction >200 bps with rising receivables.',
      },
      {
        title: 'Primary Filing & Governance Blind Spot',
        severity: 'HIGH',
        whatCouldHappen: 'Hidden RPTs, rising promoter pledges, or weak OCF-to-PAT conversion unseen in headline quarterly numbers.',
        earlyWarning: 'Auditor change, qualified opinion, or sudden CFO resignation.',
        invalidator: 'Confirmed accounting irregularity or governance breach (immediate veto).',
      },
      {
        title: 'Macro / Input-Cost Headwind',
        severity: macroDrivers.some((m) => m.push === 'HEADWIND') ? 'HIGH' : 'MEDIUM',
        whatCouldHappen: `Adverse move in ${macroDrivers[0]?.factor ?? 'global macro conditions'} impacting realizations or costs.`,
        earlyWarning: '3M move >5% against sector sensitivity.',
        invalidator: 'Sustained structural shift compressing gross margins.',
      },
      {
        title: 'Balance Sheet & Liquidity Risk',
        severity: !isFinancial && de !== null && de > 1.2 ? 'HIGH' : 'LOW',
        whatCouldHappen: 'Refinancing cost spike or working-capital stretch.',
        earlyWarning: 'Debt/Equity rising above 1.5× or falling interest coverage.',
        invalidator: 'Solvency stress or covenant breach.',
      },
      {
        title: 'Technical Breakdown / Overhead Supply',
        severity: uptrend ? 'LOW' : 'MEDIUM',
        whatCouldHappen: 'Breakdown below 200-DMA triggering institutional de-risking.',
        earlyWarning: 'Close below SMA50 on >1.5× average volume with falling RS63.',
        invalidator: 'Lower low below SMA200 with persistent negative RS vs Nifty.',
      },
    ],
    quarterlyMonitoring: [
      `YoY Revenue & PAT trajectory vs Base assumption (${baseGrowth.toFixed(1)}% PAT growth).`,
      `Net profit margin trend relative to ${sector} norm (~${normMargin}%).`,
      'Promoter shareholding, pledging %, and institutional (FII/DII) flow changes.',
      'Management commentary on capex, order book, pricing power, and demand visibility.',
      'Relative strength vs Nifty 50 (RS63) & delivery volume confirmation.',
    ],
    sources: [
      'NSE India integrated quarterly filings (consolidated prioritized)',
      'NSE India quote & classification API',
      'Yahoo Finance daily OHLCV (dated price history)',
      'Wikipedia public company summary',
    ],
    dataGapsDisclaimer:
      'Automated memo strictly avoids fabricating missing data. Unverified items (5-yr OCF/FCF, ROE/ROCE, debtor days, RPTs, pledging, auditor notes, concall transcripts) are flagged explicitly and must be verified from annual reports before committing institutional capital.',
  };
}
