import React, { useEffect, useState } from 'react';
import { BookOpen, Brain, Shield, Trash2, Upload } from 'lucide-react';
import type { JournalConfig, JournalIntelligence, PaperTradeEntry } from '../../shared/types';
import { api, fmtInr } from '../lib/api';

interface Props {
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export const JournalView: React.FC<Props> = ({ onNotify }) => {
  const [entries, setEntries] = useState<PaperTradeEntry[]>([]);
  const [intel, setIntel] = useState<JournalIntelligence | null>(null);
  const [cfg, setCfg] = useState<JournalConfig | null>(null);
  const [closePrices, setClosePrices] = useState<Record<string, string>>({});
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    'symbol,direction,horizon,strategy,entry,stop,target,exit,qty,date,hour,notes\nRELIANCE,LONG,SWING,20-Day Breakout,1280,1245,1350,1342,20,2026-12-10,10,Clean breakout'
  );

  const load = () => {
    api.getJournal().then((res) => {
      setEntries(res.entries);
      setIntel(res.intelligence);
      setCfg(res.riskConfig);
    });
  };

  useEffect(() => {
    load();
  }, []);

  const handleSaveCfg = async () => {
    if (!cfg) return;
    await api.saveRiskConfig(cfg);
    onNotify('Risk guardrails saved.', 'ok');
    load();
  };

  const handleClose = async (t: PaperTradeEntry) => {
    const px = Number(closePrices[t.id] || t.target);
    if (!Number.isFinite(px) || px <= 0) return;
    await api.closeTrade(t.id, px, 'Manual Close');
    onNotify(`Closed ${t.symbol} @ ${fmtInr(px)}`, 'ok');
    load();
  };

  const handleDelete = async (id: string) => {
    await api.deleteTrade(id);
    load();
  };

  const handleImport = async () => {
    const res = await api.importCsv(csvText);
    onNotify(`Imported ${res.imported} trade(s) into Journal Intelligence.`, 'ok');
    setCsvOpen(false);
    load();
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      {intel && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            ['Net P&L (Paper)', fmtInr(intel.netPnlInr, 0), intel.netPnlInr >= 0 ? 'text-emerald-400' : 'text-rose-400'],
            ['Win Rate', `${intel.winRatePct}%`, 'text-white'],
            ['Closed / Open', `${intel.closedCount} / ${intel.openCount}`, 'text-sky-300'],
            ['Profit Factor', intel.profitFactor !== null ? String(intel.profitFactor) : '—', 'text-amber-300'],
            ['Expectancy', `${intel.expectancyR >= 0 ? '+' : ''}${intel.expectancyR}R`, intel.expectancyR >= 0 ? 'text-emerald-400' : 'text-rose-400'],
            ['Avg W / Avg L', `+${intel.avgWinR}R / ${intel.avgLossR}R`, 'text-slate-200'],
          ].map(([k, v, cls]) => (
            <div key={k} className="panel rounded-xl p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">{k}</div>
              <div className={`font-mono-num text-lg font-bold mt-0.5 ${cls}`}>{v}</div>
            </div>
          ))}
        </div>
      )}

      {/* Journal Intelligence Panel (Prompt 1 #7) */}
      {intel && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="panel rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-purple-400" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Trading Journal Intelligence Analyst
              </h2>
            </div>
            {intel.recurringMistakes.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase text-rose-300">Recurring Mistakes Detected</div>
                {intel.recurringMistakes.map((m, i) => (
                  <div key={i} className="text-xs text-rose-200 bg-rose-500/10 border border-rose-500/25 rounded p-2">
                    {m}
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase text-emerald-300">Data-Backed Improvements</div>
              {intel.dataBackedActions.map((a, i) => (
                <div key={i} className="text-xs text-slate-200 bg-slate-950/65 border border-slate-800/70 rounded p-2">
                  • {a}
                </div>
              ))}
            </div>
          </section>

          {/* Risk Guardrails Config */}
          {cfg && (
            <section className="panel rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-emerald-400" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-white">Mechanical Risk Rules</h2>
                </div>
                <button
                  onClick={handleSaveCfg}
                  className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-3 py-1 text-[11px] font-bold cursor-pointer"
                >
                  Save Rules
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                {[
                  ['Capital (₹)', 'capitalInr'],
                  ['Max Risk / Trade %', 'maxRiskPctPerTrade'],
                  ['Max Daily Loss %', 'maxDailyLossPct'],
                  ['Max Position %', 'maxPositionPct'],
                  ['Cash Buffer %', 'cashBufferPct'],
                  ['Min Reward:Risk', 'minRewardRisk'],
                ].map(([lbl, key]) => (
                  <div key={key}>
                    <label className="text-[10px] text-slate-400 block mb-1">{lbl}</label>
                    <input
                      type="number"
                      step="0.1"
                      value={cfg[key as keyof JournalConfig] as number}
                      onChange={(e) => setCfg({ ...cfg, [key]: Number(e.target.value) })}
                      className="w-full rounded bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono-num text-white"
                    />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Breakdown Tables */}
      {intel && intel.closedCount > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="panel rounded-xl p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">Performance by Strategy</h3>
            <table className="w-full text-xs font-mono-num">
              <thead>
                <tr className="text-slate-500 border-b border-slate-800">
                  <th className="text-left py-1.5">Strategy</th>
                  <th className="text-right">N</th>
                  <th className="text-right">Win%</th>
                  <th className="text-right">Avg R</th>
                  <th className="text-right">P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {intel.byStrategy.map((r) => (
                  <tr key={r.key}>
                    <td className="py-1.5 font-sans text-slate-200">{r.key}</td>
                    <td className="text-right text-slate-400">{r.trades}</td>
                    <td className="text-right text-slate-200">{r.winPct}%</td>
                    <td className={`text-right ${r.avgR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{r.avgR}R</td>
                    <td className={`text-right font-semibold ${r.netPnlInr >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{fmtInr(r.netPnlInr, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel rounded-xl p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">Performance by Entry Hour (IST)</h3>
            <table className="w-full text-xs font-mono-num">
              <thead>
                <tr className="text-slate-500 border-b border-slate-800">
                  <th className="text-left py-1.5">Hour</th>
                  <th className="text-right">N</th>
                  <th className="text-right">Win%</th>
                  <th className="text-right">Avg R</th>
                  <th className="text-right">P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {intel.byHourIst.map((r) => (
                  <tr key={r.hour}>
                    <td className="py-1.5 text-slate-200">{r.hour}</td>
                    <td className="text-right text-slate-400">{r.trades}</td>
                    <td className="text-right text-slate-200">{r.winPct}%</td>
                    <td className={`text-right ${r.avgR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{r.avgR}R</td>
                    <td className={`text-right font-semibold ${r.netPnlInr >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{fmtInr(r.netPnlInr, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Trade Log */}
      <section className="panel rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-sky-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-white">
              Paper Trade Log ({entries.length}) · Auto-synced to data/journal/swingtracker-journal.md
            </h2>
          </div>
          <button
            onClick={() => setCsvOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 hover:bg-slate-700 px-3 py-1 text-xs text-slate-200 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" /> Import CSV
          </button>
        </div>

        {csvOpen && (
          <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-3 space-y-2">
            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded bg-slate-900 border border-slate-700 p-2 text-xs font-mono-num text-slate-200"
            />
            <button onClick={handleImport} className="rounded bg-sky-500 hover:bg-sky-400 text-slate-950 px-3 py-1 text-xs font-bold cursor-pointer">
              Import Trades
            </button>
          </div>
        )}

        {entries.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            No paper trades logged yet. Approve a signal from <b>Today&apos;s Picks</b> or <b>Chart Inspector</b>, or import your CSV journal.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs font-mono-num">
              <thead>
                <tr className="text-slate-400 border-b border-slate-800">
                  <th className="text-left py-2">Date</th>
                  <th className="text-left px-2">Symbol</th>
                  <th className="text-center px-2">Dir</th>
                  <th className="text-left px-2">Strategy</th>
                  <th className="text-right px-2">Entry</th>
                  <th className="text-right px-2">SL</th>
                  <th className="text-right px-2">Target</th>
                  <th className="text-right px-2">Qty</th>
                  <th className="text-right px-2">P&amp;L</th>
                  <th className="text-right px-2">R</th>
                  <th className="text-right pl-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {entries.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-800/30">
                    <td className="py-2 text-slate-400">{t.entryDateIst}</td>
                    <td className="px-2 font-sans font-bold text-white">{t.symbol}</td>
                    <td className="text-center px-2">
                      <span className={`text-[10px] font-sans font-bold px-1.5 py-0.5 rounded ${t.direction === 'LONG' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
                        {t.direction}
                      </span>
                    </td>
                    <td className="px-2 font-sans text-slate-300 truncate max-w-[160px]">{t.strategy}</td>
                    <td className="text-right px-2 text-slate-200">{t.entryPrice.toFixed(1)}</td>
                    <td className="text-right px-2 text-rose-400">{t.stopLoss.toFixed(1)}</td>
                    <td className="text-right px-2 text-emerald-400">{t.target.toFixed(1)}</td>
                    <td className="text-right px-2 text-slate-300">{t.qty}</td>
                    <td className={`text-right px-2 font-semibold ${t.pnlInr >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {t.status === 'CLOSED' ? fmtInr(t.pnlInr, 0) : 'OPEN'}
                    </td>
                    <td className="text-right px-2 text-slate-300">{t.status === 'CLOSED' ? `${t.rMult}R` : '—'}</td>
                    <td className="text-right pl-2">
                      <div className="inline-flex items-center gap-1">
                        {t.status === 'OPEN' && (
                          <>
                            <input
                              type="number"
                              placeholder={String(t.target)}
                              value={closePrices[t.id] ?? ''}
                              onChange={(e) => setClosePrices({ ...closePrices, [t.id]: e.target.value })}
                              className="w-16 rounded bg-slate-950 border border-slate-700 px-1.5 py-0.5 text-[11px] text-white"
                            />
                            <button
                              onClick={() => handleClose(t)}
                              className="rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-2 py-0.5 text-[10px] font-sans font-bold text-amber-300 cursor-pointer"
                            >
                              Close
                            </button>
                          </>
                        )}
                        <button onClick={() => handleDelete(t.id)} className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
