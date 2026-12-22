import React, { useEffect, useState } from 'react';
import { Globe2, RefreshCw } from 'lucide-react';
import type { CorrelationMatrixPayload, SectorPerf } from '../../shared/types';
import { api, fmtPct } from '../lib/api';

interface Props {
  sectors: SectorPerf[];
  onInspect: (symbol: string) => void;
}

function corrCellStyle(v: number | null): string {
  if (v === null) return 'bg-slate-900 text-slate-600';
  if (v >= 0.6) return 'bg-emerald-500/40 text-emerald-100';
  if (v >= 0.3) return 'bg-emerald-500/20 text-emerald-200';
  if (v <= -0.6) return 'bg-rose-500/40 text-rose-100';
  if (v <= -0.3) return 'bg-rose-500/20 text-rose-200';
  return 'bg-slate-800/50 text-slate-400';
}

export const SectorMacroView: React.FC<Props> = ({ sectors, onInspect }) => {
  const [corr, setCorr] = useState<CorrelationMatrixPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const load = (fresh = false) => {
    setLoading(true);
    api
      .getCorrelations(fresh)
      .then(setCorr)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load(false);
  }, []);

  return (
    <div className="space-y-6">
      {/* Sector Heatmap Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-100">
            NSE Sector Relative Strength Map (vs Nifty 50)
          </h2>
          <span className="text-xs text-slate-400">Sorted by 3M Relative Strength</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {sectors.map((s) => {
            const statusStyle =
              s.trendStatus === 'LEADING'
                ? 'border-emerald-500/35 from-emerald-500/12'
                : s.trendStatus === 'IMPROVING'
                  ? 'border-sky-500/30 from-sky-500/10'
                  : s.trendStatus === 'WEAKENING'
                    ? 'border-amber-500/30 from-amber-500/10'
                    : 'border-rose-500/30 from-rose-500/12';
            return (
              <div key={s.sector} className={`rounded-xl border bg-gradient-to-br to-slate-950/90 p-4 space-y-2.5 ${statusStyle}`}>
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-sm font-bold text-white">{s.sector}</div>
                    <div className="text-[10px] font-mono-num text-slate-400">{s.indexSymbol} · {s.stockCount} stocks</div>
                  </div>
                  <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-900/80 text-slate-200 border border-slate-700/60">
                    {s.trendStatus}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-1 text-center font-mono-num text-[11px] bg-slate-950/50 rounded-lg p-2">
                  {[
                    ['1D', s.change1dPct],
                    ['1W', s.change1wPct],
                    ['1M', s.change1mPct],
                    ['RS3M', s.rs3mVsNifty],
                  ].map(([k, v]) => (
                    <div key={k as string}>
                      <div className="text-[9px] text-slate-500">{k}</div>
                      <div className={`font-semibold ${(v as number) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {(v as number) >= 0 ? '+' : ''}{(v as number).toFixed(1)}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Breadth bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>Advancing Breadth</span>
                    <span className="font-mono-num text-slate-200">{s.breadthAdvPct}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full ${s.breadthAdvPct >= 50 ? 'bg-emerald-400' : 'bg-rose-400'}`}
                      style={{ width: `${s.breadthAdvPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1 text-[10px]">
                  {s.leaders.slice(0, 3).map((l) => (
                    <button
                      key={l.symbol}
                      onClick={() => onInspect(l.symbol)}
                      className="rounded bg-slate-900/90 hover:bg-emerald-500/20 border border-slate-700/70 px-1.5 py-0.5 font-mono-num text-emerald-300 cursor-pointer"
                    >
                      {l.symbol} {fmtPct(l.change1dPct, 1)}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Macro Correlation Matrix (Prompt 1 #6) */}
      <section className="panel rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-100">
              60-Day Cross-Asset Macro Correlation Matrix
            </h2>
          </div>
          <button
            onClick={() => load(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 hover:bg-slate-700 px-3 py-1 text-xs text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Macro
          </button>
        </div>

        {loading || !corr ? (
          <div className="py-8 text-center text-xs text-slate-400">Computing rolling 20d/60d correlations...</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] font-mono-num border-collapse">
                <thead>
                  <tr>
                    <th className="text-left py-2 pr-3 text-slate-400 font-semibold">Asset</th>
                    {corr.labels.map((l) => (
                      <th key={l} className="px-2 py-2 text-center text-slate-400 font-semibold whitespace-nowrap">
                        {l.slice(0, 8)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {corr.labels.map((rowLabel, i) => (
                    <tr key={rowLabel} className="border-t border-slate-800/60">
                      <td className="py-2 pr-3 text-slate-200 font-sans font-medium whitespace-nowrap">{rowLabel}</td>
                      {corr.matrix60d[i].map((val, j) => (
                        <td key={j} className="p-0.5">
                          <div className={`rounded py-1.5 text-center font-semibold ${corrCellStyle(val)}`}>
                            {val !== null ? val.toFixed(2) : '—'}
                          </div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Sector Macro Thesis Table */}
            <div className="pt-4 border-t border-slate-800/70">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3">
                Sector vs Macro Thesis Alignment (60d Corr + Current 1M Macro Trend)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-800">
                      <th className="text-left py-2 pr-3">Sector</th>
                      <th className="text-right px-2 py-2">DXY</th>
                      <th className="text-right px-2 py-2">USD/INR</th>
                      <th className="text-right px-2 py-2">Brent</th>
                      <th className="text-right px-2 py-2">S&amp;P 500</th>
                      <th className="text-right px-2 py-2">India VIX</th>
                      <th className="text-center px-3 py-2">Macro Thesis</th>
                      <th className="text-left pl-3 py-2">Signal Driver</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50 font-mono-num">
                    {corr.sectorCorrelations.map((row) => (
                      <tr key={row.sector} className="hover:bg-slate-800/30">
                        <td className="py-2 pr-3 font-sans font-semibold text-white">{row.sector}</td>
                        <td className="text-right px-2 text-slate-300">{row.corrDxy60d?.toFixed(2) ?? '—'}</td>
                        <td className="text-right px-2 text-slate-300">{row.corrUsdinr60d?.toFixed(2) ?? '—'}</td>
                        <td className="text-right px-2 text-slate-300">{row.corrBrent60d?.toFixed(2) ?? '—'}</td>
                        <td className="text-right px-2 text-slate-300">{row.corrSpx60d?.toFixed(2) ?? '—'}</td>
                        <td className="text-right px-2 text-slate-300">{row.corrVix60d?.toFixed(2) ?? '—'}</td>
                        <td className="text-center px-3">
                          <span
                            className={`text-[10px] font-sans font-bold px-2 py-0.5 rounded border ${
                              row.thesisSignal === 'SUPPORTS'
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : row.thesisSignal === 'CONTRADICTS'
                                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                  : 'bg-slate-800 text-slate-300 border-slate-700'
                            }`}
                          >
                            {row.thesisSignal}
                          </span>
                        </td>
                        <td className="pl-3 font-sans text-slate-400">{row.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
