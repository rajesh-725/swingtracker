import React, { useEffect, useState } from 'react';
import { AlertTriangle, FileText, Printer, RefreshCw, ShieldAlert } from 'lucide-react';
import type { IcResearchMemo } from '../../shared/types';
import { api, fmtCr, fmtInr, fmtPct } from '../lib/api';

interface Props {
  symbol: string;
  onInspect: (sym: string) => void;
}

const DECISION_STYLE: Record<string, string> = {
  Buy: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  Hold: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  Watchlist: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  Avoid: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
};

export const ResearchMemoView: React.FC<Props> = ({ symbol, onInspect }) => {
  const [memo, setMemo] = useState<IcResearchMemo | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = (fresh = false) => {
    setLoading(true);
    setErr('');
    api
      .getResearch(symbol, fresh)
      .then(setMemo)
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol]);

  if (loading) {
    return (
      <div className="panel rounded-xl p-12 text-center text-sm text-slate-400">
        Assembling Institutional IC Research Memo for <b>{symbol}</b> (NSE filings, peers, technicals, macro)...
      </div>
    );
  }
  if (err || !memo) {
    return <div className="panel rounded-xl p-8 text-center text-sm text-rose-400">{err || 'Memo unavailable'}</div>;
  }

  return (
    <div className="space-y-5 max-w-[1320px] mx-auto">
      {/* Executive Summary Banner */}
      <div className="panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <FileText className="w-5 h-5 text-amber-400" />
              <h1 className="text-2xl font-bold text-white tracking-tight">{memo.name}</h1>
              <span className="font-mono-num text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">{memo.symbol}</span>
              <span className={`px-3 py-0.5 rounded-full text-xs font-bold uppercase border ${DECISION_STYLE[memo.decision]}`}>
                {memo.decision}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {memo.sector} · {memo.basicIndustry} · Classification: <b className="text-slate-200">{memo.classification}</b> · Price Date: {memo.priceDate}
            </p>
          </div>

          <div className="flex items-center gap-3 no-print">
            <button onClick={() => load(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-200 cursor-pointer">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-200 hover:bg-white text-slate-900 px-3 py-1.5 text-xs font-bold cursor-pointer">
              <Printer className="w-3.5 h-3.5" /> Print IC Memo
            </button>
          </div>
        </div>

        {memo.vetoTriggered && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 p-3.5 flex items-start gap-2.5 text-xs text-rose-200">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <b className="uppercase tracking-wider">Investment Veto Triggered:</b>{' '}
              {memo.vetoReasons.join(' · ')}
            </div>
          </div>
        )}

        {/* Headline KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            ['Verified IC Score', memo.overallScore100 !== null ? `${memo.overallScore100}/100` : 'N/A', `over ${memo.verifiedWeightTotal}/100 wt`],
            ['LTP', fmtInr(memo.ltp), `52W H ${fmtInr(memo.high52w, 0)}`],
            ['Market Cap', fmtCr(memo.mcapCr), memo.deliveryPct ? `Del ${memo.deliveryPct}%` : 'NSE Quote'],
            ['P/E vs Sector', `${memo.pe ?? '—'}×`, `Sector ${memo.sectorPe ?? '—'}×`],
            ['Fair Value (Base)', fmtInr(memo.fairValueEstimate, 1), memo.valuationLabel],
            ['Entry (20% MoS)', fmtInr(memo.attractiveEntryPrice, 1), memo.marginOfSafetyPct !== null ? `MoS ${memo.marginOfSafetyPct}%` : '—'],
          ].map(([k, v, sub]) => (
            <div key={k} className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{k}</div>
              <div className="font-mono-num text-base font-bold text-white mt-0.5">{v}</div>
              <div className="text-[10px] text-slate-500 font-mono-num">{sub}</div>
            </div>
          ))}
        </div>

        {/* One-Page Executive Summary */}
        <div className="rounded-xl bg-slate-950/50 border border-slate-800/70 p-4 space-y-1.5 text-xs text-slate-300 leading-relaxed">
          <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300 mb-1">Executive Investment Summary</div>
          {memo.executiveSummary.map((line, i) => (
            <p key={i}>• {line}</p>
          ))}
        </div>
      </div>

      {/* Weighted IC Score Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="panel rounded-xl p-5 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            9. Weighted IC Scoring Matrix (Total 100 · Verified {memo.verifiedWeightTotal}/100)
          </h2>
          <div className="space-y-2.5">
            {memo.scoreBreakdown.map((s) => (
              <div key={s.category} className="rounded-lg bg-slate-950/60 border border-slate-800/70 p-3">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white">{s.category}</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 uppercase">{s.basis.replace('_', ' ')}</span>
                  </div>
                  <span className="font-mono-num text-emerald-300 font-bold">
                    {s.score10 !== null ? `${s.score10}/10` : 'UNSCORED'} <span className="text-slate-500">(wt {s.weight})</span>
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">{s.note}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Business Quality & Macro Drivers */}
        <section className="panel rounded-xl p-5 space-y-4">
          <div className="space-y-1.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">1. Business Quality &amp; Overview</h2>
            <p className="text-xs text-slate-300 leading-relaxed">{memo.businessDescription}</p>
            {memo.wiki && (
              <p className="text-xs text-slate-400 leading-relaxed border-l-2 border-slate-700 pl-3 mt-2">
                {memo.wiki.text}{' '}
                {memo.wiki.url && (
                  <a href={memo.wiki.url} target="_blank" rel="noreferrer" className="text-sky-400 hover:underline">
                    Wikipedia
                  </a>
                )}
              </p>
            )}
          </div>

          <div className="pt-3 border-t border-slate-800/70 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">Macro &amp; Industry Drivers (3M)</h3>
            {memo.macroDrivers.map((d) => (
              <div key={d.factor} className="flex items-center justify-between text-xs rounded bg-slate-950/60 px-3 py-2">
                <div>
                  <span className="font-medium text-slate-200">{d.factor}</span>
                  <span className="text-slate-500 text-[11px] block">{d.why}</span>
                </div>
                <div className="text-right font-mono-num">
                  <span
                    className={`text-[10px] font-sans font-bold px-2 py-0.5 rounded border ${
                      d.push === 'TAILWIND'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : d.push === 'HEADWIND'
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                          : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {d.push}
                  </span>
                  {d.chg3mPct !== null && <div className="text-[10px] text-slate-400 mt-0.5">{fmtPct(d.chg3mPct, 1)}</div>}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Financials (Section 2) */}
      <section className="panel rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            2. Financial Health — Reported NSE Quarterly Results (₹ Cr, Consolidated Prioritized)
          </h2>
          <div className="flex flex-wrap gap-3 text-[11px] font-mono-num text-slate-300">
            <span>TTM Rev: <b className="text-white">{fmtCr(memo.financials.ttmIncomeCr)}</b></span>
            <span>TTM PAT: <b className="text-white">{fmtCr(memo.financials.ttmProfitCr)}</b></span>
            <span>Margin: <b className="text-amber-300">{memo.financials.ttmMarginPct ?? '—'}%</b> (norm ~{memo.financials.normMarginPct}%)</span>
            <span>D/E: <b className="text-sky-300">{memo.financials.debtToEquity ?? '—'}×</b></span>
          </div>
        </div>
        {memo.financials.quarters.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs font-mono-num">
              <thead>
                <tr className="text-slate-400 border-b border-slate-800">
                  <th className="text-left py-2 pr-3">Quarter</th>
                  <th className="text-left px-2 py-2">Basis</th>
                  <th className="text-right px-2 py-2">Total Income (₹ Cr)</th>
                  <th className="text-right px-2 py-2">PBT (₹ Cr)</th>
                  <th className="text-right px-2 py-2">Net Profit (₹ Cr)</th>
                  <th className="text-right pl-2 py-2">EPS (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {memo.financials.quarters.map((q) => (
                  <tr key={q.date}>
                    <td className="py-2 pr-3 font-sans font-semibold text-white">{q.label}</td>
                    <td className="px-2 text-slate-400 font-sans text-[11px]">{q.kind || 'Standalone'}</td>
                    <td className="text-right px-2 text-slate-200">{q.incomeCr?.toLocaleString('en-IN') ?? '—'}</td>
                    <td className="text-right px-2 text-slate-300">{q.pbtCr?.toLocaleString('en-IN') ?? '—'}</td>
                    <td className={`text-right px-2 font-semibold ${(q.profitCr ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {q.profitCr?.toLocaleString('en-IN') ?? '—'}
                    </td>
                    <td className="text-right pl-2 text-slate-200">{q.eps?.toFixed(2) ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-xs text-slate-400">Quarterly filing endpoint unavailable right now; no numbers fabricated.</div>
        )}
        <div className="rounded-lg bg-amber-500/8 border border-amber-500/20 p-3 text-[11px] text-amber-200">
          <b>Requires Primary Annual Report Verification:</b> {memo.financials.unverifiedItems.join(' · ')}
        </div>
      </section>

      {/* Valuation & Growth Scenarios (Sections 4 & 5) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="panel rounded-xl p-5 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            5. Valuation Scenarios (Transparent EPS × Multiple Assumptions)
          </h2>
          <table className="w-full text-xs font-mono-num">
            <thead>
              <tr className="text-slate-400 border-b border-slate-800">
                <th className="text-left py-2">Scenario</th>
                <th className="text-right px-2">P/E</th>
                <th className="text-right px-2">Implied EPS</th>
                <th className="text-right px-2">Est. Value</th>
                <th className="text-right pl-2">Upside</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {memo.valuationScenarios.map((v) => (
                <tr key={v.scenario}>
                  <td className="py-2 font-sans font-semibold text-white">{v.scenario}</td>
                  <td className="text-right px-2 text-slate-300">{v.peMultiple ? `${v.peMultiple}×` : '—'}</td>
                  <td className="text-right px-2 text-slate-300">{v.impliedEps ? `₹${v.impliedEps}` : '—'}</td>
                  <td className="text-right px-2 text-white font-bold">{fmtInr(v.estimatedValue, 1)}</td>
                  <td className={`text-right pl-2 font-bold ${(v.upsidePct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {fmtPct(v.upsidePct, 1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-slate-400">
            Fair value uses moderated Base growth × sector P/E anchor. Attractive entry applies a 20% margin of safety.
          </p>
        </section>

        {/* Peer Comparison (Section 6) */}
        <section className="panel rounded-xl p-5 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            6. Competitive Positioning (Sector Peers)
          </h2>
          <table className="w-full text-xs font-mono-num">
            <thead>
              <tr className="text-slate-400 border-b border-slate-800">
                <th className="text-left py-2">Peer</th>
                <th className="text-right px-2">MCap</th>
                <th className="text-right px-2">P/E</th>
                <th className="text-right px-2">3M Ret</th>
                <th className="text-right pl-2">RS63</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {memo.peers.map((p) => (
                <tr key={p.symbol} className="hover:bg-slate-800/30">
                  <td className="py-2 font-sans">
                    <button onClick={() => onInspect(p.symbol)} className="text-sky-300 font-semibold hover:underline cursor-pointer">
                      {p.symbol}
                    </button>
                  </td>
                  <td className="text-right px-2 text-slate-300">{p.mcapCr ? fmtCr(p.mcapCr) : '—'}</td>
                  <td className="text-right px-2 text-slate-300">{p.pe ? `${p.pe}×` : '—'}</td>
                  <td className={`text-right px-2 ${(p.ret3mPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{fmtPct(p.ret3mPct, 1)}</td>
                  <td className={`text-right pl-2 font-semibold ${(p.rs63Pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{fmtPct(p.rs63Pct, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {/* Risks & Monitoring (Sections 8 & 9) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="panel rounded-xl p-5 space-y-2.5">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">8. Top 5 Thesis-Breaking Risks</h2>
          </div>
          {memo.topRisks.map((r) => (
            <div key={r.title} className="rounded-lg bg-slate-950/65 border border-slate-800/70 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">{r.title}</span>
                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${r.severity === 'HIGH' ? 'bg-rose-500/20 text-rose-300' : r.severity === 'MEDIUM' ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-300'}`}>
                  {r.severity}
                </span>
              </div>
              <p className="text-slate-400">{r.whatCouldHappen}</p>
              <p className="text-[11px] text-slate-500"><b>Watch:</b> {r.earlyWarning} · <b>Invalidator:</b> {r.invalidator}</p>
            </div>
          ))}
        </section>

        <section className="panel rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200 mb-2">
              3. Governance Audit Status &amp; Technical Alignment
            </h2>
            <p className="text-xs text-sky-300 bg-sky-500/10 border border-sky-500/25 rounded-lg p-3 mb-3">
              <b>Technical Check:</b> {memo.technicals.confirmsFundamental}
            </p>
            <div className="text-[11px] text-slate-400 space-y-1">
              <div className="font-semibold text-amber-300">Unverified Governance Checklist (Manual Review Required):</div>
              {memo.governance.unverifiedChecks.map((u, i) => (
                <div key={i}>□ {u}</div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800/70">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 mb-2">4-Quarter Monitoring Checklist</h3>
            <ul className="space-y-1.5 text-xs text-slate-300">
              {memo.quarterlyMonitoring.map((q, i) => (
                <li key={i}>• {q}</li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      {/* Sources & Zero-Fabrication Footer */}
      <div className="rounded-xl bg-slate-950/60 border border-slate-800/70 p-4 text-[11px] text-slate-400 space-y-1">
        <div><b className="text-slate-200">Data Integrity Policy:</b> {memo.dataGapsDisclaimer}</div>
        <div><b className="text-slate-200">Sources:</b> {memo.sources.join(' · ')}</div>
      </div>
    </div>
  );
};
