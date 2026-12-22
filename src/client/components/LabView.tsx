import React, { useEffect, useState } from 'react';
import { Clock, FlaskConical, Play } from 'lucide-react';
import type {
  BacktestPayload,
  Direction,
  TimeMachinePayload,
  TradeHorizon,
  TradeSignal,
} from '../../shared/types';
import { api, fmtInr, fmtPct } from '../lib/api';

interface Props {
  symbol: string;
  initialSignal: TradeSignal | null;
}

export const LabView: React.FC<Props> = ({ symbol, initialSignal }) => {
  const [sym, setSym] = useState(symbol);
  const [exitMode, setExitMode] = useState<'rr2_20' | 'rr3_40' | 'ema20' | 'trail3' | 'time10'>('rr2_20');
  const [bt, setBt] = useState<BacktestPayload | null>(null);
  const [btLoading, setBtLoading] = useState(false);

  // Time Machine state
  const [horizon, setHorizon] = useState<TradeHorizon>(initialSignal?.horizon ?? 'SWING');
  const [direction, setDirection] = useState<Direction>(initialSignal?.direction ?? 'LONG');
  const [entry, setEntry] = useState(initialSignal ? String(initialSignal.entry) : '');
  const [stopLoss, setStopLoss] = useState(initialSignal ? String(initialSignal.stopLoss) : '');
  const [target, setTarget] = useState(initialSignal ? String(initialSignal.target2) : '');
  const [replays, setReplays] = useState(5000);
  const [tm, setTm] = useState<TimeMachinePayload | null>(null);
  const [tmLoading, setTmLoading] = useState(false);
  const [tmErr, setTmErr] = useState('');

  useEffect(() => {
    setSym(symbol);
  }, [symbol]);

  useEffect(() => {
    if (initialSignal) {
      setSym(initialSignal.symbol);
      setHorizon(initialSignal.horizon);
      setDirection(initialSignal.direction);
      setEntry(String(initialSignal.entry));
      setStopLoss(String(initialSignal.stopLoss));
      setTarget(String(initialSignal.target2));
    }
  }, [initialSignal]);

  const runBt = (targetSym = sym, mode = exitMode) => {
    setBtLoading(true);
    api
      .getBacktest(targetSym, mode)
      .then((res) => {
        setBt(res);
        // Auto-seed Time Machine inputs if blank
        if (!entry && res.recentTrades[0]) {
          const px = res.recentTrades[0].exitPrice;
          setEntry(px.toFixed(1));
          setStopLoss((px * 0.97).toFixed(1));
          setTarget((px * 1.06).toFixed(1));
        }
      })
      .catch(() => setBt(null))
      .finally(() => setBtLoading(false));
  };

  useEffect(() => {
    runBt(sym, exitMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sym, exitMode]);

  const runTm = () => {
    setTmErr('');
    setTmLoading(true);
    api
      .runTimeMachine({
        symbol: sym,
        horizon,
        direction,
        entry: Number(entry),
        stopLoss: Number(stopLoss),
        target: Number(target),
        replays,
      })
      .then(setTm)
      .catch((err) => setTmErr(err instanceof Error ? err.message : String(err)))
      .finally(() => setTmLoading(false));
  };

  // Auto-run Time Machine when launched directly from a signal
  useEffect(() => {
    if (initialSignal && entry && stopLoss && target) {
      runTm();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSignal]);

  // SVG Fan chart helper
  const renderFanChart = (data: TimeMachinePayload) => {
    const W = 680;
    const H = 260;
    const padL = 52;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const cW = W - padL - padR;
    const cH = H - padT - padB;

    const vals = [data.stopLoss, data.target, data.entry, ...data.fanChart.flatMap((d) => [d.p05, d.p95])];
    const minP = Math.min(...vals) * 0.996;
    const maxP = Math.max(...vals) * 1.004;
    const xOf = (step: number) => padL + (step / Math.max(1, data.stepsForward)) * cW;
    const yOf = (p: number) => padT + ((maxP - p) / Math.max(0.01, maxP - minP)) * cH;

    const areaPath = (loKey: 'p05' | 'p25', hiKey: 'p95' | 'p75') => {
      const top = data.fanChart.map((d) => `${xOf(d.step)},${yOf(d[hiKey])}`).join(' L ');
      const bot = [...data.fanChart].reverse().map((d) => `${xOf(d.step)},${yOf(d[loKey])}`).join(' L ');
      return `M ${top} L ${bot} Z`;
    };
    const medLine = data.fanChart.map((d, i) => `${i === 0 ? 'M' : 'L'} ${xOf(d.step)},${yOf(d.p50)}`).join(' ');

    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto rounded-lg bg-slate-950/70 border border-slate-800/80">
        <path d={areaPath('p05', 'p95')} fill="rgba(56,189,248,0.12)" />
        <path d={areaPath('p25', 'p75')} fill="rgba(56,189,248,0.22)" />
        <path d={medLine} fill="none" stroke="#38bdf8" strokeWidth="2.2" />

        {/* Target / Entry / Stop lines */}
        <line x1={padL} x2={W - padR} y1={yOf(data.target)} y2={yOf(data.target)} stroke="#10b981" strokeDasharray="5 3" strokeWidth="1.5" />
        <line x1={padL} x2={W - padR} y1={yOf(data.entry)} y2={yOf(data.entry)} stroke="#e2e8f0" strokeDasharray="2 3" strokeWidth="1" />
        <line x1={padL} x2={W - padR} y1={yOf(data.stopLoss)} y2={yOf(data.stopLoss)} stroke="#f43f5e" strokeDasharray="5 3" strokeWidth="1.5" />

        <text x={8} y={yOf(data.target) + 3} fill="#10b981" fontSize="10" fontFamily="monospace">T {data.target}</text>
        <text x={8} y={yOf(data.entry) + 3} fill="#e2e8f0" fontSize="10" fontFamily="monospace">IN {data.entry}</text>
        <text x={8} y={yOf(data.stopLoss) + 3} fill="#f43f5e" fontSize="10" fontFamily="monospace">SL {data.stopLoss}</text>

        <text x={padL} y={H - 8} fill="#64748b" fontSize="10" fontFamily="monospace">Start</text>
        <text x={W - padR - 60} y={H - 8} fill="#64748b" fontSize="10" fontFamily="monospace">+{data.stepsForward} {data.horizon === 'INTRADAY' ? 'bars' : 'days'}</text>
      </svg>
    );
  };

  return (
    <div className="space-y-6">
      {/* Monte Carlo Time Machine */}
      <section className="panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-purple-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">
              Monte Carlo Time Machine (Replay Before Risking Capital)
            </h2>
          </div>
          <span className="text-[11px] text-slate-400">Conservative stop-first intrabar rule · Seeded & reproducible</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5 text-xs">
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">Symbol</label>
            <input value={sym} onChange={(e) => setSym(e.target.value.toUpperCase())} className="w-full rounded bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono-num text-white" />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">Horizon</label>
            <select value={horizon} onChange={(e) => setHorizon(e.target.value as TradeHorizon)} className="w-full rounded bg-slate-950 border border-slate-800 px-2 py-1.5 text-white">
              <option value="SWING">Swing (1D)</option>
              <option value="INTRADAY">Intraday (5m)</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">Direction</label>
            <select value={direction} onChange={(e) => setDirection(e.target.value as Direction)} className="w-full rounded bg-slate-950 border border-slate-800 px-2 py-1.5 text-white">
              <option value="LONG">LONG</option>
              <option value="SHORT">SHORT</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">Entry (₹)</label>
            <input type="number" value={entry} onChange={(e) => setEntry(e.target.value)} className="w-full rounded bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono-num text-white" />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">Stop-Loss (₹)</label>
            <input type="number" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} className="w-full rounded bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono-num text-white" />
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">Target (₹)</label>
            <input type="number" value={target} onChange={(e) => setTarget(e.target.value)} className="w-full rounded bg-slate-950 border border-slate-800 px-2.5 py-1.5 font-mono-num text-white" />
          </div>
          <div className="flex items-end">
            <button
              onClick={runTm}
              disabled={tmLoading || !entry || !stopLoss || !target}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-purple-500 hover:bg-purple-400 disabled:bg-slate-800 text-white disabled:text-slate-500 py-1.5 text-xs font-bold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" /> {tmLoading ? 'Simulating...' : `Run ${replays.toLocaleString()}`}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[10px] text-slate-500">
          <span>Replays:</span>
          {[2000, 5000, 10000].map((r) => (
            <button
              key={r}
              onClick={() => setReplays(r)}
              className={`px-2 py-0.5 rounded border cursor-pointer ${replays === r ? 'border-purple-500/50 bg-purple-500/15 text-purple-300' : 'border-slate-800 text-slate-400'}`}
            >
              {r.toLocaleString()}
            </button>
          ))}
        </div>

        {tmErr && <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded p-2.5">{tmErr}</div>}

        {tm && (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 pt-2">
            <div className="xl:col-span-2 space-y-3">
              {renderFanChart(tm)}
              <div className="text-[11px] text-slate-400 flex flex-wrap justify-between gap-2 px-1">
                <span>Fan bands: P5–P95 (light), P25–P75 (mid), Median (solid blue). Pool: {tm.sessionsInPool} sessions.</span>
                <span className="font-mono-num">Exit P5: {fmtInr(tm.p05Exit, 1)} · Med: {fmtInr(tm.medianExit, 1)} · P95: {fmtInr(tm.p95Exit, 1)}</span>
              </div>
              {/* Histogram */}
              <div className="rounded-lg bg-slate-950/60 border border-slate-800/70 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-2">Outcome Distribution</div>
                <div className="flex items-end gap-1 h-16">
                  {tm.histogram.map((b, i) => {
                    const maxPct = Math.max(...tm.histogram.map((x) => x.pct), 1);
                    const hPct = (b.pct / maxPct) * 100;
                    const mid = (b.binLow + b.binHigh) / 2;
                    const isGreen = tm.direction === 'LONG' ? mid >= tm.entry : mid <= tm.entry;
                    return (
                      <div
                        key={i}
                        title={`₹${b.binLow}–₹${b.binHigh}: ${b.pct}%`}
                        className={`flex-1 rounded-t ${isGreen ? 'bg-emerald-500/60' : 'bg-rose-500/60'}`}
                        style={{ height: `${Math.max(4, hPct)}%` }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div
                className={`rounded-xl border p-4 ${
                  tm.verdictTone === 'POSITIVE'
                    ? 'bg-emerald-500/10 border-emerald-500/35'
                    : tm.verdictTone === 'NEGATIVE'
                      ? 'bg-rose-500/10 border-rose-500/35'
                      : 'bg-amber-500/10 border-amber-500/35'
                }`}
              >
                <div className="text-[10px] uppercase tracking-wider text-slate-300">Edge Verdict ({tm.rewardRisk}R)</div>
                <div className="text-base font-bold text-white mt-0.5">{tm.verdict}</div>
                <div className="text-xs font-mono-num text-slate-300 mt-1">
                  Target Share: <b>{tm.actualDecidedSharePct}%</b> vs Break-Even: <b>{tm.breakEvenSharePct}%</b> ({tm.edgeGapPts >= 0 ? '+' : ''}{tm.edgeGapPts} pts)
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs font-mono-num">
                <div className="rounded-lg bg-slate-950/70 border border-slate-800/70 p-3">
                  <div className="text-[10px] text-slate-400">Hit Target First</div>
                  <div className="text-lg font-bold text-emerald-400">{tm.targetHitPct}%</div>
                </div>
                <div className="rounded-lg bg-slate-950/70 border border-slate-800/70 p-3">
                  <div className="text-[10px] text-slate-400">Hit Stop First</div>
                  <div className="text-lg font-bold text-rose-400">{tm.stopHitPct}%</div>
                </div>
                <div className="rounded-lg bg-slate-950/70 border border-slate-800/70 p-3">
                  <div className="text-[10px] text-slate-400">Neither (Time Exit)</div>
                  <div className="text-lg font-bold text-amber-300">{tm.neitherPct}%</div>
                </div>
                <div className="rounded-lg bg-slate-950/70 border border-slate-800/70 p-3">
                  <div className="text-[10px] text-slate-400">Expected R</div>
                  <div className={`text-lg font-bold ${tm.avgR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {tm.avgR >= 0 ? '+' : ''}{tm.avgR}R
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-slate-950/70 border border-slate-800/70 p-3 text-[11px] space-y-1">
                <div className="font-semibold text-slate-200">Historical Rule Check</div>
                <div className="text-slate-400 font-mono-num">
                  {tm.historicalRule.samples} windows · {tm.historicalRule.winPct}% green · avg {tm.historicalRule.avgR >= 0 ? '+' : ''}{tm.historicalRule.avgR}R
                </div>
                <p className="text-[10px] text-slate-500 pt-1">{tm.note}</p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Multi-Strategy Indian CNC Backtester */}
      <section className="panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-white">
              Swing Strategy Backtester — {sym} (Full Indian CNC Delivery Costs)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400">Exit Rule:</span>
            {([
              ['rr2_20', '2R / 20d'],
              ['rr3_40', '3R / 40d'],
              ['ema20', 'Close < EMA20'],
              ['trail3', '3× ATR Trail'],
              ['time10', '10-Day Time'],
            ] as const).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setExitMode(k)}
                className={`px-2.5 py-1 rounded border cursor-pointer ${
                  exitMode === k
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 font-semibold'
                    : 'border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {btLoading ? (
          <div className="py-8 text-center text-xs text-slate-400">Running 13 swing strategies on {sym} daily history...</div>
        ) : bt && bt.strategies.length > 0 ? (
          <>
            <div className="text-xs text-slate-400 flex flex-wrap gap-4 font-mono-num">
              <span>Range: <b className="text-slate-200">{bt.fromDate} → {bt.toDate}</b> ({bt.barsUsed} bars)</span>
              <span>RT Cost: <b className="text-amber-300">{bt.costRoundTripPct}%</b> (STT + Stamp + Exch + DP + GST + Slippage)</span>
              {bt.bestStrategy && (
                <span>Top Edge: <b className="text-emerald-400">{bt.bestStrategy.strategy} ({bt.bestStrategy.expectancyR >= 0 ? '+' : ''}{bt.bestStrategy.expectancyR}R)</b></span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800">
                    <th className="text-left py-2 pr-3">Strategy</th>
                    <th className="text-center px-2 py-2">Kind</th>
                    <th className="text-right px-2 py-2">Trades</th>
                    <th className="text-right px-2 py-2">Win %</th>
                    <th className="text-right px-2 py-2">Avg Net %</th>
                    <th className="text-right px-2 py-2">Expectancy</th>
                    <th className="text-right px-2 py-2">PF</th>
                    <th className="text-right px-2 py-2">Max DD</th>
                    <th className="text-right px-2 py-2">Hold</th>
                    <th className="text-right pl-3 py-2">Uptrend vs Other (Avg R)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50 font-mono-num">
                  {bt.strategies.map((s) => (
                    <tr key={s.strategy} className="hover:bg-slate-800/30">
                      <td className="py-2 pr-3 font-sans font-semibold text-white">{s.strategy}</td>
                      <td className="text-center px-2 font-sans text-[10px] text-slate-400">{s.kind}</td>
                      <td className="text-right px-2 text-slate-300">{s.trades}</td>
                      <td className="text-right px-2 text-slate-200">{s.winRatePct}%</td>
                      <td className={`text-right px-2 font-semibold ${s.avgNetPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {fmtPct(s.avgNetPct)}
                      </td>
                      <td className={`text-right px-2 font-bold ${s.expectancyR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {s.expectancyR >= 0 ? '+' : ''}{s.expectancyR}R
                      </td>
                      <td className="text-right px-2 text-slate-300">{s.profitFactor ?? '∞'}</td>
                      <td className="text-right px-2 text-rose-300">{s.maxDrawdownPct}%</td>
                      <td className="text-right px-2 text-slate-400">{s.avgHoldDays}d</td>
                      <td className="text-right pl-3 text-[11px]">
                        <span className="text-emerald-400">{s.regimeStats.uptrendAvgR}R ({s.regimeStats.uptrendTrades})</span>
                        <span className="text-slate-600 mx-1">/</span>
                        <span className="text-amber-300">{s.regimeStats.nonUptrendAvgR}R ({s.regimeStats.nonUptrendTrades})</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="py-6 text-center text-xs text-slate-400">Insufficient daily bar history for backtesting {sym}.</div>
        )}
      </section>
    </div>
  );
};
