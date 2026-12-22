import React, { useEffect, useRef, useState } from 'react';
import type { OhlcvBar, SmcAnalysis, TradeSignal } from '../../shared/types';

interface Props {
  bars: OhlcvBar[];
  overlays: {
    ema20: Array<number | null>;
    sma50: Array<number | null>;
    sma200: Array<number | null>;
    vwap: Array<number | null>;
  };
  smc: SmcAnalysis | null;
  activeSignal: TradeSignal | null;
  showSmc: boolean;
  showMas: boolean;
  timeframe: '1d' | '5m';
}

export const PriceChart: React.FC<Props> = ({
  bars,
  overlays,
  smc,
  activeSignal,
  showSmc,
  showMas,
  timeframe,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [size, setSize] = useState({ w: 900, h: 420 });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      setSize({ w: Math.max(320, Math.floor(r.width)), h: Math.max(320, Math.floor(r.height)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || bars.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.w * dpr;
    canvas.height = size.h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const padL = 12;
    const padR = 72;
    const padT = 18;
    const padB = 26;
    const chartW = size.w - padL - padR;
    const volH = 62;
    const priceH = size.h - padT - padB - volH - 12;

    // Background
    ctx.fillStyle = '#070c14';
    ctx.fillRect(0, 0, size.w, size.h);

    const displayBars = bars.slice(-120);
    const offset = bars.length - displayBars.length;
    const n = displayBars.length;

    let minP = Infinity;
    let maxP = -Infinity;
    let maxV = 1;
    for (const b of displayBars) {
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
      if (b.volume > maxV) maxV = b.volume;
    }
    if (activeSignal) {
      minP = Math.min(minP, activeSignal.stopLoss, activeSignal.target1);
      maxP = Math.max(maxP, activeSignal.stopLoss, activeSignal.target2);
    }
    const padP = (maxP - minP) * 0.08 || 1;
    minP -= padP;
    maxP += padP;

    const yOf = (p: number) => padT + ((maxP - p) / Math.max(maxP - minP, 0.01)) * priceH;
    const xStep = chartW / Math.max(n, 1);
    const xOf = (i: number) => padL + i * xStep + xStep / 2;

    // Gridlines
    ctx.strokeStyle = 'rgba(148,163,184,0.08)';
    ctx.lineWidth = 1;
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#64748b';
    for (let g = 0; g <= 5; g++) {
      const p = minP + ((maxP - minP) * g) / 5;
      const y = Math.round(yOf(p)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(size.w - padR, y);
      ctx.stroke();
      ctx.fillText(p.toFixed(1), size.w - padR + 8, y + 3);
    }

    // SMC Order Blocks & FVGs
    if (showSmc && smc) {
      for (const z of smc.orderBlocks.slice(0, 4)) {
        const yTop = yOf(z.high);
        const yBot = yOf(z.low);
        ctx.fillStyle = z.side === 'BULL' ? 'rgba(16,185,129,0.12)' : 'rgba(244,63,94,0.12)';
        ctx.strokeStyle = z.side === 'BULL' ? 'rgba(16,185,129,0.35)' : 'rgba(244,63,94,0.35)';
        ctx.fillRect(padL, yTop, chartW, Math.max(2, yBot - yTop));
        ctx.strokeRect(padL, yTop, chartW, Math.max(2, yBot - yTop));
        ctx.fillStyle = z.side === 'BULL' ? 'rgba(52,211,153,0.85)' : 'rgba(251,113,133,0.85)';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(`${z.side} OB`, padL + 6, yTop + 10);
      }
      for (const f of smc.fvgs.slice(0, 3)) {
        const yTop = yOf(f.high);
        const yBot = yOf(f.low);
        ctx.fillStyle = f.side === 'BULL' ? 'rgba(56,189,248,0.08)' : 'rgba(251,191,36,0.08)';
        ctx.fillRect(padL + chartW * 0.35, yTop, chartW * 0.65, Math.max(2, yBot - yTop));
      }
      // PDH / PDL / ORH / ORL
      const drawHLine = (lvl: number | undefined, color: string, label: string) => {
        if (!lvl || lvl < minP || lvl > maxP) return;
        const y = Math.round(yOf(lvl)) + 0.5;
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(size.w - padR, y);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = color;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(label, padL + 6, y - 4);
      };
      if (timeframe === '5m') {
        drawHLine(smc.orHigh, 'rgba(56,189,248,0.65)', `ORH ${smc.orHigh?.toFixed(1)}`);
        drawHLine(smc.orLow, 'rgba(56,189,248,0.65)', `ORL ${smc.orLow?.toFixed(1)}`);
      }
      drawHLine(smc.pdh, 'rgba(251,191,36,0.45)', `PDH ${smc.pdh?.toFixed(1)}`);
      drawHLine(smc.pdl, 'rgba(251,191,36,0.45)', `PDL ${smc.pdl?.toFixed(1)}`);
    }

    // Active Signal Entry / SL / T2 lines
    if (activeSignal) {
      const tagLevel = (price: number, color: string, label: string) => {
        const y = Math.round(yOf(price)) + 0.5;
        ctx.save();
        ctx.setLineDash([5, 3]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(size.w - padR, y);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = color;
        ctx.fillRect(size.w - padR + 2, y - 8, 66, 16);
        ctx.fillStyle = '#050910';
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.fillText(label, size.w - padR + 6, y + 3);
      };
      tagLevel(activeSignal.stopLoss, '#f43f5e', `SL ${activeSignal.stopLoss.toFixed(0)}`);
      tagLevel(activeSignal.entry, '#38bdf8', `IN ${activeSignal.entry.toFixed(0)}`);
      tagLevel(activeSignal.target2, '#10b981', `T2 ${activeSignal.target2.toFixed(0)}`);
    }

    // Volume histogram
    const volTop = padT + priceH + 12;
    const barW = Math.max(2, Math.floor(xStep * 0.65));
    for (let i = 0; i < n; i++) {
      const b = displayBars[i];
      const vh = (b.volume / maxV) * volH;
      const bull = b.close >= b.open;
      ctx.fillStyle = bull ? 'rgba(16,185,129,0.28)' : 'rgba(244,63,94,0.28)';
      ctx.fillRect(xOf(i) - barW / 2, volTop + volH - vh, barW, vh);
    }

    // Candlesticks
    for (let i = 0; i < n; i++) {
      const b = displayBars[i];
      const x = xOf(i);
      const bull = b.close >= b.open;
      const col = bull ? '#10b981' : '#f43f5e';
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, yOf(b.high));
      ctx.lineTo(x, yOf(b.low));
      ctx.stroke();
      const yO = yOf(b.open);
      const yC = yOf(b.close);
      const h = Math.max(1.5, Math.abs(yC - yO));
      ctx.fillRect(x - barW / 2, Math.min(yO, yC), barW, h);
    }

    // Moving averages & VWAP
    if (showMas) {
      const drawLine = (arr: Array<number | null>, color: string, width = 1.4) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < n; i++) {
          const val = arr[offset + i];
          if (val === null || val === undefined) {
            started = false;
            continue;
          }
          const x = xOf(i);
          const y = yOf(val);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      };
      drawLine(overlays.ema20, '#38bdf8', 1.4);
      drawLine(overlays.sma50, '#fbbf24', 1.3);
      drawLine(overlays.sma200, '#c084fc', 1.4);
      if (timeframe === '5m') drawLine(overlays.vwap, '#f472b6', 1.5);
    }

    // X-axis date ticks
    ctx.fillStyle = '#64748b';
    ctx.font = '10px "JetBrains Mono", monospace';
    const stepLbl = Math.max(1, Math.floor(n / 6));
    for (let i = 0; i < n; i += stepLbl) {
      const lbl = timeframe === '1d' ? displayBars[i].dateStr.slice(5) : displayBars[i].dateStr.slice(11);
      ctx.fillText(lbl, xOf(i) - 16, size.h - 8);
    }

    // Hover crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
      const x = xOf(hoverIdx);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(226,232,240,0.35)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, size.h - padB);
      ctx.stroke();
      ctx.restore();
    }
  }, [bars, overlays, smc, activeSignal, showSmc, showMas, timeframe, size, hoverIdx]);

  const displayBars = bars.slice(-120);
  const hovered = hoverIdx !== null ? displayBars[hoverIdx] : displayBars[displayBars.length - 1];

  return (
    <div ref={wrapRef} className="relative h-full w-full min-h-[360px] select-none overflow-hidden rounded-lg border border-slate-800/80">
      <canvas
        ref={canvasRef}
        className="block h-full w-full cursor-crosshair"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = e.clientX - rect.left - 12;
          const chartW = rect.width - 84;
          const idx = Math.floor((relX / Math.max(chartW, 1)) * displayBars.length);
          if (idx >= 0 && idx < displayBars.length) setHoverIdx(idx);
          else setHoverIdx(null);
        }}
        onMouseLeave={() => setHoverIdx(null)}
      />
      {hovered && (
        <div className="pointer-events-none absolute left-3 top-2.5 flex flex-wrap items-center gap-3 rounded-md bg-slate-950/85 px-2.5 py-1 text-[11px] font-mono-num backdrop-blur border border-slate-800/80">
          <span className="text-slate-400">{hovered.dateStr}</span>
          <span>O <b className="text-slate-200">{hovered.open.toFixed(1)}</b></span>
          <span>H <b className="text-emerald-400">{hovered.high.toFixed(1)}</b></span>
          <span>L <b className="text-rose-400">{hovered.low.toFixed(1)}</b></span>
          <span>C <b className={hovered.close >= hovered.open ? 'text-emerald-400' : 'text-rose-400'}>{hovered.close.toFixed(1)}</b></span>
          <span>Vol <b className="text-sky-300">{(hovered.volume / 1000).toFixed(0)}k</b></span>
        </div>
      )}
      {showMas && (
        <div className="pointer-events-none absolute right-20 top-2.5 flex items-center gap-2.5 text-[10px] font-mono-num">
          <span className="text-sky-400">● EMA20</span>
          <span className="text-amber-400">● SMA50</span>
          <span className="text-purple-400">● SMA200</span>
          {timeframe === '5m' && <span className="text-pink-400">● VWAP</span>}
        </div>
      )}
    </div>
  );
};
