import type { CorrelationMatrixPayload, MacroAssetReading, OhlcvBar } from '../../shared/types.js';
import { pearsonCorr } from './indicators.js';

function returnsByDate(bars: OhlcvBar[]): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1].close;
    const curr = bars[i].close;
    if (prev > 0 && curr > 0) {
      map.set(bars[i].dateStr, (curr - prev) / prev);
    }
  }
  return map;
}

function alignedCorr(a: OhlcvBar[] | undefined, b: OhlcvBar[] | undefined, window: number): number | null {
  if (!a || !b || a.length < 15 || b.length < 15) return null;
  const ra = returnsByDate(a);
  const rb = returnsByDate(b);
  const dates = Array.from(ra.keys())
    .filter((d) => rb.has(d))
    .sort()
    .slice(-window);
  if (dates.length < 12) return null;
  return pearsonCorr(
    dates.map((d) => ra.get(d)!),
    dates.map((d) => rb.get(d)!)
  );
}

function pctChg(bars: OhlcvBar[] | undefined, lookback: number): number | null {
  if (!bars || bars.length <= lookback) return null;
  const prev = bars[bars.length - 1 - lookback].close;
  const now = bars[bars.length - 1].close;
  if (prev <= 0) return null;
  return Number((((now - prev) / prev) * 100).toFixed(2));
}

export function buildMacroReadings(
  macroBars: Record<string, OhlcvBar[]>,
  defs: Array<{ key: string; label: string; symbol: string }>
): MacroAssetReading[] {
  const nifty = macroBars['nifty'];
  return defs.map((d) => {
    const bs = macroBars[d.key];
    return {
      key: d.key,
      label: d.label,
      symbol: d.symbol,
      last: bs?.length ? Number(bs[bs.length - 1].close.toFixed(2)) : null,
      change1dPct: pctChg(bs, 1),
      change1mPct: pctChg(bs, 21),
      change3mPct: pctChg(bs, 63),
      corrNifty20d: d.key === 'nifty' ? 1 : alignedCorr(bs, nifty, 20),
      corrNifty60d: d.key === 'nifty' ? 1 : alignedCorr(bs, nifty, 60),
    };
  });
}

export function evaluateSectorMacroThesis(
  sector: string,
  macroReadings: MacroAssetReading[]
): { alignment: 'SUPPORTS' | 'NEUTRAL' | 'CONTRADICTS'; note: string } {
  const byKey = new Map(macroReadings.map((m) => [m.key, m]));
  const dxy1m = byKey.get('dxy')?.change1mPct ?? 0;
  const brent1m = byKey.get('brent')?.change1mPct ?? 0;
  const usdinr1m = byKey.get('usdinr')?.change1mPct ?? 0;
  const spx1m = byKey.get('spx')?.change1mPct ?? 0;
  const copper1m = byKey.get('copper')?.change1mPct ?? 0;
  const vix = byKey.get('vix')?.last ?? 14;

  let score = 0;
  const notes: string[] = [];

  if (sector === 'IT') {
    if (spx1m > 1.5) { score++; notes.push(`SPX +${spx1m}%`); }
    if (spx1m < -2) { score--; notes.push(`SPX ${spx1m}%`); }
    if (usdinr1m > 0.5) { score++; notes.push(`INR weaker`); }
  } else if (sector === 'Pharma') {
    if (usdinr1m > 0.5 || dxy1m > 1) { score++; notes.push('Export USD tailwind'); }
  } else if (sector === 'Metal') {
    if (copper1m > 2) { score++; notes.push(`Copper +${copper1m}%`); }
    if (copper1m < -2) { score--; notes.push(`Copper ${copper1m}%`); }
    if (dxy1m > 1.8) { score--; notes.push(`Strong DXY +${dxy1m}%`); }
  } else if (sector === 'Auto' || sector === 'FMCG' || sector === 'Infra') {
    if (brent1m < -2) { score++; notes.push(`Lower crude ${brent1m}%`); }
    if (brent1m > 4) { score--; notes.push(`Crude spike +${brent1m}%`); }
  } else if (sector === 'Energy') {
    if (brent1m > 3) { score += 0; notes.push(`Brent volatile +${brent1m}%`); }
  } else {
    // Banks / Fin Services / Realty
    if (dxy1m > 2) { score--; notes.push(`Strong DXY +${dxy1m}%`); }
    if (spx1m > 1.5) { score++; notes.push(`Global risk-on`); }
    if (vix > 18) { score--; notes.push(`High VIX ${vix}`); }
  }

  const alignment = score > 0 ? 'SUPPORTS' : score < 0 ? 'CONTRADICTS' : 'NEUTRAL';
  return {
    alignment,
    note: notes.length ? notes.join(', ') : 'Balanced macro backdrop',
  };
}

export function buildCorrelationMatrix(
  macroBars: Record<string, OhlcvBar[]>,
  sectorBars: Record<string, OhlcvBar[]>,
  defs: Array<{ key: string; label: string; symbol: string }>
): CorrelationMatrixPayload {
  const assets = buildMacroReadings(macroBars, defs);
  const keys = defs.map((d) => d.key);
  const labels = defs.map((d) => d.label.split(' (')[0]);
  const matrix60d = keys.map((k1) =>
    keys.map((k2) => (k1 === k2 ? 1 : alignedCorr(macroBars[k1], macroBars[k2], 60)))
  );

  const sectorCorrelations = Object.entries(sectorBars).map(([sector, bars]) => {
    const thesis = evaluateSectorMacroThesis(sector, assets);
    return {
      sector,
      corrDxy60d: alignedCorr(bars, macroBars['dxy'], 60),
      corrUsdinr60d: alignedCorr(bars, macroBars['usdinr'], 60),
      corrBrent60d: alignedCorr(bars, macroBars['brent'], 60),
      corrSpx60d: alignedCorr(bars, macroBars['spx'], 60),
      corrVix60d: alignedCorr(bars, macroBars['vix'], 60),
      corrUs10y60d: alignedCorr(bars, macroBars['us10y'], 60),
      thesisSignal: thesis.alignment,
      note: thesis.note,
    };
  });

  const niftyBars = macroBars['nifty'] ?? [];
  return {
    asOfDate: niftyBars[niftyBars.length - 1]?.dateStr ?? 'N/A',
    assets,
    labels,
    matrix60d,
    sectorCorrelations,
  };
}
