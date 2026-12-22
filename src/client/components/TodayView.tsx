import React from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Clock,
  FileText,
  Flame,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { DailyScanSnapshot, TradeSignal } from '../../shared/types';
import { fmtInr, fmtPct } from '../lib/api';

interface Props {
  scan: DailyScanSnapshot;
  onInspect: (symbol: string, tf?: '1d' | '5m') => void;
  onTimeMachine: (sig: TradeSignal) => void;
  onResearch: (symbol: string) => void;
  onQuickPaper: (sig: TradeSignal) => void;
}

const REGIME_STYLES = {
  TREND_UP: { bg: 'from-emerald-500/15 to-transparent border-emerald-500/30', text: 'text-emerald-400', label: 'TREND UP' },
  TREND_DOWN: { bg: 'from-rose-500/15 to-transparent border-rose-500/30', text: 'text-rose-400', label: 'TREND DOWN' },
  SIDEWAYS_RANGE: { bg: 'from-amber-500/15 to-transparent border-amber-500/30', text: 'text-amber-300', label: 'SIDEWAYS RANGE' },
  HIGH_VOL_REVERSAL: { bg: 'from-fuchsia-500/15 to-transparent border-fuchsia-500/30', text: 'text-fuchsia-300', label: 'HIGH-VOL REVERSAL' },
};

const PERM_BADGE: Record<string, string> = {
  ENABLED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  REDUCED: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  BLOCKED: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
};

const SignalCard: React.FC<{
  sig: TradeSignal;
  onInspect: Props['onInspect'];
  onTimeMachine: Props['onTimeMachine'];
  onResearch: Props['onResearch'];
  onQuickPaper: Props['onQuickPaper'];
}> = ({ sig, onInspect, onTimeMachine, onResearch, onQuickPaper }) => {
  const isLong = sig.direction === 'LONG';
  return (
    <div className="panel panel-hover rounded-xl p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onInspect(sig.symbol, sig.horizon === 'INTRADAY' ? '5m' : '1d')}
              className="text-base font-bold tracking-tight text-white hover:text-emerald-300 transition-colors cursor-pointer"
            >
              {sig.symbol}
            </button>
            <span
              className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded border ${
                isLong
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
              }`}
            >
              {sig.direction}
            </span>
            <span className="px-1.5 py-0.5 text-[10px] font-mono-num rounded bg-slate-800/80 text-slate-300">
              {sig.sector}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[230px]">{sig.strategy}</p>
        </div>

        <div className="text-right">
          <div className="font-mono-num text-sm font-bold text-white">{fmtInr(sig.ltp, 1)}</div>
          <div className={`font-mono-num text-[11px] font-semibold ${sig.change1dPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {fmtPct(sig.change1dPct)}
          </div>
        </div>
      </div>

      {/* Levels Bar */}
      <div className="grid grid-cols-4 gap-2 rounded-lg bg-slate-950/70 border border-slate-800/70 p-2.5 text-center">
        <div>
          <div className="text-[9px] uppercase tracking-wider text-slate-500">Entry</div>
          <div className="font-mono-num text-xs font-semibold text-sky-300">{sig.entry.toFixed(1)}</div>
        </div>
        <div>
          <div className="text-[9px] uppercase tracking-wider text-slate-500">Stop</div>
          <div className="font-mono-num text-xs font-semibold text-rose-400">{sig.stopLoss.toFixed(1)}</div>
        </div>
        <div>
          <div className="text-[9px] uppercase tracking-wider text-slate-500">Target 2</div>
          <div className="font-mono-num text-xs font-semibold text-emerald-400">{sig.target2.toFixed(1)}</div>
        </div>
        <div>
          <div className="text-[9px] uppercase tracking-wider text-slate-500">Net R:R</div>
          <div className="font-mono-num text-xs font-semibold text-amber-300">{sig.rrNetCost.toFixed(2)}</div>
        </div>
      </div>

      {/* Conviction & Metrics */}
      <div className="flex items-center justify-between text-[11px] text-slate-300">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 font-mono-num font-bold text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            {sig.convictionScore >= 0 ? `+${sig.convictionScore}` : sig.convictionScore}
          </span>
          <span className="text-slate-500">·</span>
          <span className="font-mono-num">{sig.agreeCount}/7 aligned</span>
        </div>
        <div className="flex items-center gap-2 font-mono-num text-[10px]">
          <span className="text-slate-400">Vol {sig.volRatio.toFixed(1)}×</span>
          {sig.rs63Pct !== null && (
            <span className={sig.rs63Pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              RS {sig.rs63Pct >= 0 ? '+' : ''}{sig.rs63Pct}%
            </span>
          )}
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-slate-400 line-clamp-2">{sig.gates.triggerReason}</p>

      {/* Action Buttons */}
      <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800/70">
        <button
          onClick={() => onInspect(sig.symbol, sig.horizon === 'INTRADAY' ? '5m' : '1d')}
          className="flex-1 inline-flex items-center justify-center gap-1 rounded-md bg-slate-800/80 hover:bg-slate-700/80 px-2 py-1.5 text-[11px] font-medium text-slate-200 transition cursor-pointer"
        >
          <BarChart3 className="w-3 h-3 text-sky-400" /> Chart
        </button>
        <button
          onClick={() => onTimeMachine(sig)}
          className="flex-1 inline-flex items-center justify-center gap-1 rounded-md bg-slate-800/80 hover:bg-slate-700/80 px-2 py-1.5 text-[11px] font-medium text-slate-200 transition cursor-pointer"
        >
          <Clock className="w-3 h-3 text-purple-400" /> Replay
        </button>
        <button
          onClick={() => onResearch(sig.symbol)}
          className="flex-1 inline-flex items-center justify-center gap-1 rounded-md bg-slate-800/80 hover:bg-slate-700/80 px-2 py-1.5 text-[11px] font-medium text-slate-200 transition cursor-pointer"
        >
          <FileText className="w-3 h-3 text-amber-400" /> Memo
        </button>
        <button
          onClick={() => onQuickPaper(sig)}
          className="flex-1 inline-flex items-center justify-center gap-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 px-2 py-1.5 text-[11px] font-semibold text-emerald-300 transition cursor-pointer"
        >
          Paper
        </button>
      </div>
    </div>
  );
};

export const TodayView: React.FC<Props> = ({ scan, onInspect, onTimeMachine, onResearch, onQuickPaper }) => {
  const { regime } = scan;
  const rStyle = REGIME_STYLES[regime.regime];

  return (
    <div className="space-y-6">
      {/* Regime Hero Banner */}
      <section className={`rounded-2xl border bg-gradient-to-r p-5 ${rStyle.bg}`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className={`inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest ${rStyle.text}`}>
                <Activity className="w-4 h-4" /> Market Regime: {rStyle.label}
              </span>
              <span className="font-mono-num text-[11px] rounded-full bg-slate-900/70 border border-slate-700/60 px-2.5 py-0.5 text-slate-300">
                Confidence {regime.confidencePct}%
              </span>
              <span className="font-mono-num text-[11px] text-slate-400">
                As of {scan.asOfDate} · {scan.universeScanned} NSE stocks scanned · {scan.suppressedCount} filtered out
              </span>
            </div>
            <p className="text-sm text-slate-200 max-w-3xl">{regime.guidance}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {[
                ['Breakouts', regime.strategyPermissions.trendBreakout],
                ['Pullbacks', regime.strategyPermissions.pullback],
                ['Mean-Rev', regime.strategyPermissions.meanReversion],
                ['Intraday ORB', regime.strategyPermissions.intradayOrb],
              ].map(([name, state]) => (
                <span
                  key={name}
                  className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded border ${PERM_BADGE[state]}`}
                >
                  {name}: {state}
                </span>
              ))}
            </div>
          </div>

          {/* Index KPI Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
            <div className="rounded-xl bg-slate-950/65 border border-slate-800/80 px-3.5 py-2.5">
              <div className="text-[10px] uppercase text-slate-400">Nifty 50</div>
              <div className="font-mono-num text-sm font-bold text-white">{regime.niftyClose.toLocaleString('en-IN')}</div>
              <div className={`font-mono-num text-[11px] ${regime.niftyChange1dPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {fmtPct(regime.niftyChange1dPct)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-950/65 border border-slate-800/80 px-3.5 py-2.5">
              <div className="text-[10px] uppercase text-slate-400">India VIX</div>
              <div className="font-mono-num text-sm font-bold text-white">{regime.indiaVix ?? '—'}</div>
              <div className="font-mono-num text-[11px] text-slate-400">
                5d {regime.vixChange5dPct !== null ? fmtPct(regime.vixChange5dPct, 1) : '—'}
              </div>
            </div>
            <div className="rounded-xl bg-slate-950/65 border border-slate-800/80 px-3.5 py-2.5">
              <div className="text-[10px] uppercase text-slate-400">Efficiency (ER10)</div>
              <div className="font-mono-num text-sm font-bold text-sky-300">{regime.efficiencyRatio10.toFixed(2)}</div>
              <div className="font-mono-num text-[11px] text-slate-400">Rng {regime.range5dPct.toFixed(2)}%</div>
            </div>
            <div className="rounded-xl bg-slate-950/65 border border-slate-800/80 px-3.5 py-2.5">
              <div className="text-[10px] uppercase text-slate-400">Breadth Adv</div>
              <div className={`font-mono-num text-sm font-bold ${regime.breadthAdvPct >= 50 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {regime.breadthAdvPct}%
              </div>
              <div className="font-mono-num text-[11px] text-slate-400">
                {regime.niftyAboveSma200 ? '> 200 DMA' : '< 200 DMA'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Macro Pulse Strip */}
      <section className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2.5">
        {scan.macroQuick
          .filter((m) => m.key !== 'nifty')
          .map((m) => (
            <div key={m.key} className="panel rounded-lg px-3 py-2 flex flex-col justify-between">
              <span className="text-[10px] text-slate-400 truncate">{m.label.split(' (')[0]}</span>
              <div className="flex items-baseline justify-between mt-1">
                <span className="font-mono-num text-xs font-bold text-slate-100">
                  {m.last !== null ? m.last.toFixed(m.last > 500 ? 0 : 2) : '—'}
                </span>
                <span
                  className={`font-mono-num text-[10px] font-semibold ${
                    (m.change1dPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {fmtPct(m.change1dPct, 1)}
                </span>
              </div>
            </div>
          ))}
      </section>

      {/* Top Swing Long Picks */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-100">
              Top Swing Setups — Long ({scan.topSwingLongs.length})
            </h2>
            <span className="text-[11px] text-slate-500">4-Gate Filtered · CNC Cost-Adjusted</span>
          </div>
        </div>
        {scan.topSwingLongs.length === 0 ? (
          <div className="panel rounded-xl p-6 text-center text-sm text-slate-400 flex flex-col items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-400" />
            <p>No swing longs passed all <strong>{scan.preset}</strong> gates under the current <strong>{regime.regime}</strong> regime.</p>
            <p className="text-xs text-slate-500">Switch preset to <b>BALANCED</b> in the top bar to inspect borderline setups.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {scan.topSwingLongs.map((sig) => (
              <SignalCard
                key={sig.id}
                sig={sig}
                onInspect={onInspect}
                onTimeMachine={onTimeMachine}
                onResearch={onResearch}
                onQuickPaper={onQuickPaper}
              />
            ))}
          </div>
        )}
      </section>

      {/* Top Intraday Setups (5m) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-100">
              Best Intraday Setups — 5m ({scan.topIntradaySetups.length})
            </h2>
            <span className="text-[11px] text-slate-500">ORB 15m · VWAP · PDH/PDL Sweeps · Flat-by 15:15 IST</span>
          </div>
        </div>
        {scan.topIntradaySetups.length === 0 ? (
          <div className="panel rounded-xl p-5 text-center text-xs text-slate-400">
            No active 5m intraday setups passed the <b>{scan.preset}</b> filter right now (try again during market hours or switch to BALANCED).
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {scan.topIntradaySetups.map((sig) => (
              <SignalCard
                key={sig.id}
                sig={sig}
                onInspect={onInspect}
                onTimeMachine={onTimeMachine}
                onResearch={onResearch}
                onQuickPaper={onQuickPaper}
              />
            ))}
          </div>
        )}
      </section>

      {/* Swing Shorts / F&O Hedge Watchlist & Top Sectors */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <section className="xl:col-span-2 space-y-3">
          <div className="flex items-center gap-2">
            <TrendingDown className="w-4 h-4 text-rose-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-100">
              Short / F&O Watchlist ({scan.topSwingShorts.length})
            </h2>
          </div>
          {scan.topSwingShorts.length === 0 ? (
            <div className="panel rounded-xl p-5 text-xs text-slate-400">
              No short breakdown setups qualified under the <b>{scan.preset}</b> preset.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {scan.topSwingShorts.slice(0, 4).map((sig) => (
                <SignalCard
                  key={sig.id}
                  sig={sig}
                  onInspect={onInspect}
                  onTimeMachine={onTimeMachine}
                  onResearch={onResearch}
                  onQuickPaper={onQuickPaper}
                />
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <ArrowUpRight className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-100">Leading Sectors (RS 3M)</h2>
          </div>
          <div className="panel rounded-xl divide-y divide-slate-800/70">
            {scan.sectors.slice(0, 7).map((sec) => (
              <div key={sec.sector} className="px-4 py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-white">{sec.sector}</div>
                  <div className="text-[10px] text-slate-400">
                    Breadth {sec.breadthAdvPct}% · Top:{' '}
                    {sec.leaders.slice(0, 2).map((l) => (
                      <button
                        key={l.symbol}
                        onClick={() => onInspect(l.symbol)}
                        className="text-sky-300 hover:underline mr-1.5 cursor-pointer"
                      >
                        {l.symbol}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="text-right font-mono-num">
                  <div className={`text-xs font-bold ${sec.rs3mVsNifty >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    RS {sec.rs3mVsNifty >= 0 ? '+' : ''}{sec.rs3mVsNifty}%
                  </div>
                  <div className={`text-[10px] ${sec.change1dPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    1D {fmtPct(sec.change1dPct, 1)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
