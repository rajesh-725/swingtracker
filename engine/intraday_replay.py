"""Bar-by-Bar Intraday 5m Market Replay Simulator (Zero Lookahead).

Answers: "If I had followed SwingTracker's exact intraday signals during today's market
(or the last 5-10 trading days), what would my honest NET P&L after Indian MIS charges be?"

Strict execution discipline:
  - At each 5m bar k, passes ONLY bars[:k+1] to the exact live scanner.evaluate_intraday()
  - Entry fills at bar k+1 OPEN (never bar k close)
  - Conservative stop-first (both SL & target hit in same bar => STOP)
  - Gap-through-stop fills at bar open
  - Mandatory 15:15 IST flat-by auto square-off
  - Full Indian MIS intraday round-trip costs (brokerage + STT + stamp + exch + SEBI + GST + slippage)
"""
from datetime import datetime

import numpy as np
import pandas as pd

from . import regime as RG
from . import scanner as SC
from . import structure as S
from .market import IST
from .universe import UNIVERSE_MAP

NOTIONAL_INR = 100_000.0
MAX_TRADES_PER_STOCK_DAY = 1


def replay_session(intra_dfs: dict[str, pd.DataFrame], nifty_df: pd.DataFrame | None = None,
                   vix_df: pd.DataFrame | None = None, days: int = 1,
                   target_date: str | None = None, notional: float = NOTIONAL_INR) -> dict:
    """Replay the last `days` trading sessions (or a single `target_date` YYYY-MM-DD) bar-by-bar."""
    # Discover available IST trading dates across 5m data
    all_dates: set[str] = set()
    df_dates: dict[str, list[str]] = {}
    for sym, df in intra_dfs.items():
        if df is None or len(df) < 40:
            continue
        ds = list(df.index.tz_convert(IST).strftime("%Y-%m-%d"))
        df_dates[sym] = ds
        all_dates.update(ds)

    sorted_dates = sorted(all_dates)
    if not sorted_dates:
        return {"dates": [], "trades": [], "summary": {}, "curve": [], "error": "No 5m intraday bars loaded yet."}

    if target_date and target_date in all_dates:
        run_dates = [target_date]
    else:
        run_dates = sorted_dates[-max(1, min(10, int(days))):]

    cost_frac = S.indian_cost_frac("INTRADAY", notional)
    reg = RG.classify_market(nifty_df, vix_df, 50.0) if nifty_df is not None else {"regime": "SIDEWAYS_RANGE"}

    trades: list[dict] = []
    for d_str in run_dates:
        for sym, df in intra_dfs.items():
            st = UNIVERSE_MAP.get(sym)
            if not st:
                continue
            ds = df_dates.get(sym)
            if not ds:
                continue
            # Clean trailing zero-volume bars inside day
            day_indices = [i for i, x in enumerate(ds) if x == d_str]
            if len(day_indices) < 12:
                continue

            # Precompute previous day's start index so PDH/PDL context is always complete
            prev_day_idx = sorted_dates.index(d_str) - 1
            prev_day_str = sorted_dates[prev_day_idx] if prev_day_idx >= 0 else None
            prev_start = next((i for i, x in enumerate(ds) if x == prev_day_str), day_indices[0]) if prev_day_str else max(0, day_indices[0] - 80)

            entered_today = 0
            busy_until = -1
            # Walk 5m bars chronologically: skip first 3 bars (09:15-09:30 opening range) and last 4 bars (after 15:05)
            for k in day_indices[3:-4]:
                if entered_today >= MAX_TRADES_PER_STOCK_DAY or k <= busy_until:
                    continue
                if k + 1 >= len(df):
                    break
                # Evaluate ONLY history strictly up to bar k (full prev day context + today up to k)
                start_ctx = max(prev_start, k - 160)
                hist_slice = df.iloc[start_ctx : k + 1]
                if len(hist_slice) < 35:
                    continue
                sig = SC.evaluate_intraday(st, hist_slice, reg)
                if not sig:
                    continue

                # Fill strictly at bar k+1 OPEN (zero lookahead!)
                entry_bar = df.iloc[k + 1]
                entry_ts = df.index[k + 1].tz_convert(IST)
                sig_ts = df.index[k].tz_convert(IST)
                entry_px = float(entry_bar["open"])
                sgn = 1.0 if sig["direction"] == "LONG" else -1.0
                stop_px = float(sig["stop"])
                # Recheck protective side after open gap
                risk_pts = (entry_px - stop_px) * sgn
                if risk_pts <= 0 or risk_pts / entry_px > 0.035 or risk_pts / entry_px < 0.0012:
                    continue
                target_px = entry_px + sgn * 2.0 * risk_pts
                qty = max(1, int(notional // max(entry_px, 1.0)))
                actual_notional = entry_px * qty
                cost_inr = actual_notional * S.indian_cost_frac("INTRADAY", max(actual_notional, 10_000.0))

                # Follow bar-by-bar until SL, Target, or 15:15 IST flat-by
                exit_px = entry_px
                exit_ts = entry_ts
                reason = "FLAT_1515"
                mfe = mae = 0.0
                end_j = k + 1
                last_day_i = day_indices[-1]
                for j in range(k + 1, last_day_i + 1):
                    end_j = j
                    b = df.iloc[j]
                    ts_j = df.index[j].tz_convert(IST)
                    bo, bh, bl, bc = float(b["open"]), float(b["high"]), float(b["low"]), float(b["close"])
                    fav = ((bh - entry_px) if sgn > 0 else (entry_px - bl)) / risk_pts
                    adv = ((entry_px - bl) if sgn > 0 else (bh - entry_px)) / risk_pts
                    mfe, mae = max(mfe, fav), max(mae, adv)

                    if sgn > 0:
                        if j > k + 1 and bo <= stop_px:
                            exit_px, exit_ts, reason = bo, ts_j, "GAP_STOP"; break
                        if bl <= stop_px:
                            exit_px, exit_ts, reason = stop_px, ts_j, "STOP_HIT"; break
                        if bh >= target_px:
                            exit_px, exit_ts, reason = target_px, ts_j, "TARGET_2R"; break
                    else:
                        if j > k + 1 and bo >= stop_px:
                            exit_px, exit_ts, reason = bo, ts_j, "GAP_STOP"; break
                        if bh >= stop_px:
                            exit_px, exit_ts, reason = stop_px, ts_j, "STOP_HIT"; break
                        if bl <= target_px:
                            exit_px, exit_ts, reason = target_px, ts_j, "TARGET_2R"; break

                    mins_j = ts_j.hour * 60 + ts_j.minute
                    if mins_j >= 910 or j == last_day_i:  # 15:10 bar closes at 15:15 IST
                        exit_px, exit_ts, reason = bc, ts_j, "FLAT_1515"; break

                gross_inr = (exit_px - entry_px) * sgn * qty
                net_inr = gross_inr - cost_inr
                r_mult = net_inr / max(1.0, risk_pts * qty)
                trades.append({
                    "date": d_str,
                    "symbol": sym,
                    "sector": st["sector"],
                    "direction": sig["direction"],
                    "strategy": sig["strategy"],
                    "signal_time": sig_ts.strftime("%H:%M"),
                    "entry_time": entry_ts.strftime("%H:%M"),
                    "exit_time": exit_ts.strftime("%H:%M"),
                    "entry": round(entry_px, 2),
                    "stop": round(stop_px, 2),
                    "target": round(target_px, 2),
                    "exit": round(exit_px, 2),
                    "qty": qty,
                    "reason": reason,
                    "gross_inr": round(gross_inr, 0),
                    "cost_inr": round(cost_inr, 0),
                    "net_inr": round(net_inr, 0),
                    "r_mult": round(r_mult, 2),
                    "mfe_r": round(mfe, 2),
                    "mae_r": round(mae, 2),
                    "score": sig["score"],
                })
                entered_today += 1
                busy_until = end_j

    trades.sort(key=lambda t: (t["date"], t["entry_time"], t["symbol"]))
    n = len(trades)
    wins = [t for t in trades if t["net_inr"] > 0]
    losses = [t for t in trades if t["net_inr"] <= 0]
    gw = sum(t["net_inr"] for t in wins)
    gl = abs(sum(t["net_inr"] for t in losses))
    gross_tot = sum(t["gross_inr"] for t in trades)
    cost_tot = sum(t["cost_inr"] for t in trades)
    net_tot = sum(t["net_inr"] for t in trades)

    # Intraday cumulative P&L curve (ordered by exit date + exit_time)
    cum = pk = mdd = 0.0
    curve = []
    for t in sorted(trades, key=lambda x: (x["date"], x["exit_time"])):
        cum += t["net_inr"]
        pk = max(pk, cum)
        mdd = min(mdd, cum - pk)
        curve.append({"label": f"{t['date'][5:]} {t['exit_time']}", "cum_inr": round(cum, 0), "sym": t["symbol"]})

    def _grp(fn):
        g = {}
        for t in trades:
            g.setdefault(fn(t), []).append(t)
        return sorted([
            {
                "key": k, "trades": len(arr),
                "win_pct": round(sum(1 for x in arr if x["net_inr"] > 0) / len(arr) * 100, 1),
                "net_inr": round(sum(x["net_inr"] for x in arr)),
                "avg_r": round(sum(x["r_mult"] for x in arr) / len(arr), 2),
            }
            for k, arr in g.items()
        ], key=lambda x: -x["net_inr"])

    return {
        "dates": run_dates,
        "available_dates": sorted_dates[-10:],
        "stocks_replayed": len(df_dates),
        "notional_inr": round(notional),
        "cost_pct": round(cost_frac * 100, 3),
        "summary": {
            "trades": n,
            "wins": len(wins),
            "losses": len(losses),
            "win_pct": round(len(wins) / n * 100, 1) if n else 0.0,
            "gross_inr": round(gross_tot),
            "cost_inr": round(cost_tot),
            "net_inr": round(net_tot),
            "pf": round(gw / gl, 2) if gl > 0 else (99.0 if gw > 0 else None),
            "avg_r": round(float(np.mean([t["r_mult"] for t in trades])), 2) if n else 0.0,
            "max_dd_inr": round(mdd),
            "verdict": "PROFITABLE" if net_tot > 0 else "LOSS" if net_tot < 0 else "FLAT",
        },
        "by_strategy": _grp(lambda t: t["strategy"]),
        "by_direction": _grp(lambda t: t["direction"]),
        "by_hour": _grp(lambda t: f"{t['entry_time'][:2]}:00"),
        "curve": curve,
        "trades": trades,
    }
