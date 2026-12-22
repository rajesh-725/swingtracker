import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileText,
  Layers,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { RiskCheckResponse, SignalPreset, StockDetailPayload, TradeSignal } from '../../shared/types';
import { api, fmtCr, fmtInr, fmtPct } from '../lib/api';
import { PriceChart } from './PriceChart';

interface Props {
  symbol: string;
  timeframe: '1d' | '5m';
  preset: SignalPreset;
  onTimeframeChange: (tf: '1d' | '5m') => void;
  onOpenTimeMachine: (sig: TradeSignal) => void;
  onOpenResearch: (sym: string) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export const InspectorView: React.FC<Props> = ({
  symbol,
  timeframe,
  preset,
  onTimeframeChange,
  onOpenTimeMachine,
  onOpenResearch,
  onNotify,
}) => {
  const [data, setData] = useState<StockDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showSmc, setShowSmc] = useState(true);
  const [showMas, setShowMas] = useState(true);
  const [riskCheck, setRiskCheck] = useState<RiskCheckResponse | null>(null);
  const [customQty, setCustomQty] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api
      .getStock(symbol, timeframe, preset)
      .then((res) => {
        if (!alive) return;
        setData(res);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [symbol, timeframe, preset]);

  const activeSignal = data?.activeSignals[0] ?? null;

  useEffect(() => {
    if (!activeSignal) {
      setRiskCheck(null);
      return;
    }
    const q = Number(customQty);
    api
      .checkRisk({
        symbol: activeSignal.symbol,
        horizon: activeSignal.horizon,
        direction: activeSignal.direction,
        entryPrice: activeSignal.entry,
        stopLoss: activeSignal.stopLoss,
        target: activeSignal.target2,
        overrideQty: q > 0 ? q : undefined,
      })
      .then(setRiskCheck)
      .catch(() => setRiskCheck(null));
  }, [activeSignal, customQty]);

  const handlePaperSubmit = async () => {
    if (!activeSignal || !riskCheck) return;
    setSubmitting(true);
    try {
      await api.createTrade({
        symbol: activeSignal.symbol,
        horizon: activeSignal.horizon,
        direction: activeSignal.direction,
        strategy: activeSignal.strategy,
        preset: activeSignal.preset,
        entryPrice: activeSignal.entry,
        stopLoss: activeSignal.stopLoss,
        target: activeSignal.target2,
        qty: riskCheck.qty,
        notes: `Approved from Inspector (${activeSignal.gates.triggerReason})`,
      });
      onNotify(`Paper trade recorded: ${activeSignal.direction} ${riskCheck.qty} × ${activeSignal.symbol}`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Risk check blocked trade', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="panel rounded-xl p-12 text-center text-sm text-slate-400">Loading {symbol} ({timeframe}) chart & SMC telemetry...</div>;
  }
  if (error || !data) {
    return <div className="panel rounded-xl p-8 text-center text-sm text-rose-400">{error || 'Unable to load symbol'}</div>;
  }

  const t = data.technicals;

  return (
    <div className="space-y-5">
      {/* Header Strip */}
      <div className="panel rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold text-white tracking-tight">{data.symbol}</h2>
            <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">{data.sector}</span>
            <span className="text-xs px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-semibold">
              {t.wyckoffPhase}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">{data.name} · {data.industry} · Source: {data.dataSource}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-right pr-2">
            <div className="font-mono-num text-xl font-bold text-white">{fmtInr(t.ltp)}</div>
            <div className={`font-mono-num text-xs font-semibold ${t.change1dPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {fmtPct(t.change1dPct)} · {data.asOfDate}
            </div>
          </div>

          <div className="flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs">
            {(['1d', '5m'] as const).map((tf) => (
              <button
                key={tf}
                onClick={() => onTimeframeChange(tf)}
                className={`px-3 py-1 rounded-md font-mono-num font-semibold cursor-pointer ${
                  timeframe === tf ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                {tf.toUpperCase()}
              </button>
            ))}
          </div>

          <button
            onClick={() => onOpenResearch(data.symbol)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 px-3 py-1.5 text-xs font-semibold text-amber-300 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" /> IC Memo
          </button>
          {activeSignal && (
            <button
              onClick={() => onOpenTimeMachine(activeSignal)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 px-3 py-1.5 text-xs font-semibold text-purple-300 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" /> Time Machine
            </button>
          )}
        </div>
      </div>

      {/* Chart + Right Sidebar */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowSmc((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border cursor-pointer ${
                  showSmc ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300' : 'border-slate-800 text-slate-400'
                }`}
              >
                <Layers className="w-3 h-3" /> SMC / OB / FVG
              </button>
              <button
                onClick={() => setShowMas((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border cursor-pointer ${
                  showMas ? 'bg-sky-500/15 border-sky-500/35 text-sky-300' : 'border-slate-800 text-slate-400'
                }`}
              >
                Moving Averages
              </button>
            </div>
            {data.smc && (
              <span className="font-mono-num text-[11px] text-slate-400">
                Structure Bias: <b className={data.smc.bias === 'BULL' ? 'text-emerald-400' : data.smc.bias === 'BEAR' ? 'text-rose-400' : 'text-amber-300'}>{data.smc.bias}</b>
                {data.smc.swept.length ? ` · ${data.smc.swept[0]}` : ''}
              </span>
            )}
          </div>
          <div className="h-[440px]">
            <PriceChart
              bars={data.bars}
              overlays={data.overlays}
              smc={data.smc}
              activeSignal={activeSignal}
              showSmc={showSmc}
              showMas={showMas}
              timeframe={timeframe}
            />
          </div>

          {/* Technical Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
            {[
              ['RSI(14) / (2)', `${t.rsi14 ?? '—'} / ${t.rsi2 ?? '—'}`],
              ['ADX(14) / ER10', `${t.adx14 ?? '—'} / ${t.er10 ?? '—'}`],
              ['ATR(14)', t.atr14 ? `${t.atr14} (${t.atrPct}%)` : '—'],
              ['RS 21 / 63 / 126', `${t.rs21Pct ?? '—'} / ${t.rs63Pct ?? '—'} / ${t.rs126Pct ?? '—'}%`],
              ['From 52W High', fmtPct(t.fromHigh52wPct, 1)],
              ['Avg Turn / Del%', `${t.avgTurnoverCr ? fmtCr(t.avgTurnoverCr) : '—'} / ${t.deliveryPct ? `${t.deliveryPct}%` : '—'}`],
            ].map(([label, val]) => (
              <div key={label} className="panel rounded-lg px-3 py-2">
                <div className="text-[10px] text-slate-400">{label}</div>
                <div className="font-mono-num text-xs font-semibold text-white mt-0.5">{val}</div>
              </div>
            ))}
          </div>

          {/* DMA Distances */}
          <div className="panel rounded-xl p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3">
              Moving Average Structure (Distance from LTP)
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                ['20 EMA', t.distEma20Pct],
                ['50 SMA', t.distSma50Pct],
                ['100 SMA', t.distSma100Pct],
                ['200 SMA', t.distSma200Pct],
              ].map(([lbl, val]) => (
                <div key={lbl as string} className="rounded-lg bg-slate-950/60 border border-slate-800/70 p-2.5">
                  <div className="text-[10px] text-slate-400">{lbl}</div>
                  <div className={`font-mono-num text-sm font-bold ${(val as number | null ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {fmtPct(val as number | null, 1)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Active Signal + 4-Gate + Risk Sizer */}
        <div className="space-y-4">
          {activeSignal ? (
            <>
              <div className="panel rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                    Active {activeSignal.horizon} Signal
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                      activeSignal.direction === 'LONG'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    }`}
                  >
                    {activeSignal.direction} · {activeSignal.strategy}
                  </span>
                </div>

                {/* 4-Gate Audit */}
                <div className="space-y-2 text-[11px]">
                  {[
                    ['Gate 1 · Location', activeSignal.gates.locationPassed, activeSignal.gates.locationReason],
                    ['Gate 2 · Trigger', activeSignal.gates.triggerPassed, activeSignal.gates.triggerReason],
                    ['Gate 3 · Trap Filter', activeSignal.gates.trapFilterPassed, activeSignal.gates.trapFilterReason],
                    ['Gate 4 · Confluence', activeSignal.gates.confluencePassed, activeSignal.gates.confluenceReason],
                  ].map(([title, ok, reason]) => (
                    <div key={title as string} className="flex items-start gap-2 rounded-lg bg-slate-950/60 border border-slate-800/60 p-2">
                      {ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-semibold text-slate-200">{title}</div>
                        <div className="text-slate-400">{reason}</div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* 7-Component Conviction */}
                <div className="pt-2 border-t border-slate-800/70 space-y-1.5">
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-semibold text-slate-200">Conviction Breakdown</span>
                    <span className="font-mono-num font-bold text-emerald-300">
                      {activeSignal.convictionScore >= 0 ? '+' : ''}{activeSignal.convictionScore} / 100
                    </span>
                  </div>
                  {activeSignal.components.map((c) => {
                    const pct = Math.round(((c.score + 1) / 2) * 100);
                    return (
                      <div key={c.key} className="space-y-0.5">
                        <div className="flex justify-between text-[10px]">
                          <span className="text-slate-400">{c.label} ({c.weight})</span>
                          <span className="font-mono-num text-slate-300">{c.detail}</span>
                        </div>
                        <div className="h-1.5 w-full rounded bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full ${c.score >= 0.2 ? 'bg-emerald-400' : c.score <= -0.2 ? 'bg-rose-400' : 'bg-amber-300'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Entry Precision Comparison (Prompt 1 #5) */}
              <div className="panel rounded-xl p-4 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                  Entry Precision Comparison
                </h3>
                {activeSignal.entryOptions.map((opt) => (
                  <div key={opt.method} className="rounded-lg bg-slate-950/70 border border-slate-800/70 p-2.5 text-[11px]">
                    <div className="flex justify-between font-semibold">
                      <span className="text-sky-300">{opt.label}</span>
                      <span className="font-mono-num text-white">
                        {fmtInr(opt.entryPrice, 1)} · <span className="text-amber-300">{opt.rrToT2}R</span>
                      </span>
                    </div>
                    <p className="text-slate-400 mt-1">{opt.pros}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">{opt.executionNote}</p>
                  </div>
                ))}
              </div>

              {/* Pre-Trade Risk & Paper Ticket */}
              <div className="panel rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                    Pre-Trade Risk Sizer (Paper)
                  </h3>
                  {riskCheck && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${
                        riskCheck.verdict === 'PASS'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                          : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                      }`}
                    >
                      {riskCheck.verdict === 'PASS' ? <ShieldCheck className="w-3 h-3" /> : <ShieldAlert className="w-3 h-3" />}
                      {riskCheck.verdict}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <label className="text-slate-400 shrink-0">Override Qty:</label>
                  <input
                    type="number"
                    value={customQty}
                    onChange={(e) => setCustomQty(e.target.value)}
                    placeholder={riskCheck ? String(riskCheck.qty) : 'auto'}
                    className="w-full rounded bg-slate-950 border border-slate-800 px-2.5 py-1 font-mono-num text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {riskCheck && (
                  <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-num">
                    <div className="rounded bg-slate-950/60 p-2">
                      <span className="text-slate-500 block text-[10px]">Qty / Notional</span>
                      <span className="text-white font-semibold">{riskCheck.qty} / {fmtInr(riskCheck.notionalInr, 0)}</span>
                    </div>
                    <div className="rounded bg-slate-950/60 p-2">
                      <span className="text-slate-500 block text-[10px]">Max Risk (SL)</span>
                      <span className="text-rose-400 font-semibold">{fmtInr(riskCheck.riskInr, 0)} ({riskCheck.riskPctOfCapital}%)</span>
                    </div>
                    <div className="rounded bg-slate-950/60 p-2">
                      <span className="text-slate-500 block text-[10px]">Est. Reward (T2)</span>
                      <span className="text-emerald-400 font-semibold">{fmtInr(riskCheck.rewardInr, 0)} ({riskCheck.rewardRisk}R)</span>
                    </div>
                    <div className="rounded bg-slate-950/60 p-2">
                      <span className="text-slate-500 block text-[10px]">Est. Charges</span>
                      <span className="text-slate-300 font-semibold">{fmtInr(riskCheck.costEstimateInr, 0)}</span>
                    </div>
                  </div>
                )}

                {riskCheck?.blocks.map((b, i) => (
                  <div key={i} className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded p-2">
                    BLOCK: {b}
                  </div>
                ))}
                {riskCheck?.warnings.map((w, i) => (
                  <div key={i} className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded p-2">
                    WARN: {w}
                  </div>
                ))}

                <button
                  disabled={!riskCheck || riskCheck.verdict !== 'PASS' || submitting}
                  onClick={handlePaperSubmit}
                  className="w-full rounded-lg py-2 text-xs font-bold uppercase tracking-wider bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 transition cursor-pointer disabled:cursor-not-allowed"
                >
                  {submitting ? 'Recording...' : 'Approve & Log Paper Trade'}
                </button>
              </div>
            </>
          ) : (
            <div className="panel rounded-xl p-6 text-center space-y-2">
              <ShieldAlert className="w-6 h-6 text-amber-400 mx-auto" />
              <p className="text-sm font-semibold text-white">No Active {preset} Signal</p>
              <p className="text-xs text-slate-400">
                {data.symbol} does not currently meet all {preset} 4-gate conditions on {timeframe.toUpperCase()}. Switch to <b>RAW_BASELINE</b> or check another top-ranked setup.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
