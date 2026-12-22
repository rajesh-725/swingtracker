"""Autonomous Self-Paper-Trading & Signal Validation Engine.

Purpose:
  Automatically paper-trades EVERY Long & Short signal SwingTracker generates (STRICT, BALANCED, RAW)
  to objectively measure whether signals carry real edge AFTER Indian transaction costs, using:
    1. Conservative stop-first intrabar resolution (both hit in bar => STOP).
    2. Gap-through-stop fills (gap past stop => fills at open, never idealized stop).
    3. Honest tracking of Win %, Profit Factor, Expectancy (R), MFE/MAE, Max Drawdown,
       Long vs Short, Preset vs Preset, Strategy Leaderboard & Regime breakdown.
    4. Walk-Forward Out-of-Sample Replay (strictly no lookahead: Day i close -> Day i+1 open)
       so users get immediate statistical validation alongside live forward paper trades.

Strictly PAPER simulation for validation — NEVER places real broker orders and stays
separate from the human-approved 'yes' personal journal in engine/pipeline.py.
"""
import json
import threading
import time
from datetime import datetime

import numpy as np
import pandas as pd

from . import agents as AG
from . import correlations as CO
from . import market as M
from . import regime as RG
from . import scanner as SC
from . import structure as S
from .market import DATA, IST, JOURNAL_DIR
from .universe import UNIVERSE

LEDGER_PATH = DATA / "auto_paper_ledger.json"
REPORT_MD = JOURNAL_DIR / "auto-paper-validation.md"
WF_CACHE_PATH = DATA / "walk_forward_latest.json"
_LOCK = threading.Lock()
NOTIONAL_PER_TRADE = 100_000.0  # Standardized ₹1L notional per signal for fair apples-to-apples validation


def _load_ledger() -> dict:
    if LEDGER_PATH.exists():
        try:
            d = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
            if isinstance(d, dict) and "trades" in d:
                return d
        except Exception:
            pass
    return {"trades": {}, "last_sync": None, "runs": 0}


def _save_ledger(ledger: dict) -> None:
    LEDGER_PATH.write_text(json.dumps(ledger, indent=2, default=float), encoding="utf-8")
    try:
        REPORT_MD.write_text(_render_markdown(ledger), encoding="utf-8")
    except Exception:
        pass


def _trade_key(sig: dict) -> str:
    d_key = sig["as_of"][:10] if sig["horizon"] == "SWING" else sig["as_of"][:16]
    return f"DESK|{sig['horizon']}|{sig['symbol']}|{sig['direction']}|{d_key}"


def _init_paper_trade(sig: dict, mode: str = "FORWARD_PAPER") -> dict:
    cost_frac = S.indian_cost_frac(sig["horizon"], NOTIONAL_PER_TRADE)
    entry = float(sig["entry"])
    qty = max(1, int(NOTIONAL_PER_TRADE // max(entry, 1.0)))
    notional = entry * qty
    stop = float(sig["stop"])
    t2 = float(sig["t2"])
    risk_pts = max(0.01, abs(entry - stop))
    return {
        "key": _trade_key(sig),
        "mode": mode,
        "method": "UNIFIED_11_SKILL",
        "horizon": sig["horizon"],
        "symbol": sig["symbol"],
        "sector": sig["sector"],
        "direction": sig["direction"],
        "strategy": sig["strategy"],
        "kind": sig.get("kind", "TREND"),
        "regime": sig.get("regime_at_entry", "UNKNOWN"),
        "signal_date": sig["as_of"],
        "logged_at": datetime.now(IST).isoformat()[:19],
        "entry": round(entry, 2),
        "stop": round(stop, 2),
        "target1": round(float(sig.get("t1", t2)), 2),
        "target": round(t2, 2),
        "qty": qty,
        "notional": round(notional, 2),
        "risk_pts": round(risk_pts, 2),
        "risk_inr": round(risk_pts * qty, 2),
        "cost_frac": round(cost_frac, 5),
        "cost_inr": round(notional * cost_frac, 2),
        "score": sig.get("score", 0),
        "conviction": sig.get("conviction", sig.get("score", 0)),
        "grade": sig.get("grade", "—"),
        "status": "OPEN",
        "current_price": round(entry, 2),
        "latest_ltp": round(entry, 2),
        "exit_price": None,
        "exit_date": None,
        "exit_reason": None,
        "bars_held": 0,
        "mfe_r": 0.0,
        "mae_r": 0.0,
        "pnl_inr": 0.0,
        "net_pct": 0.0,
        "r_mult": 0.0,
    }


def _mark_and_resolve(trade: dict, future_bars: pd.DataFrame) -> dict:
    """Resolve an open paper trade strictly bar-by-bar with stop-first & gap-through-stop rules."""
    if trade["status"] != "OPEN" or future_bars is None or len(future_bars) == 0:
        return trade
    sgn = 1.0 if trade["direction"] == "LONG" else -1.0
    entry, stop, target = trade["entry"], trade["stop"], trade["target"]
    risk = max(0.01, trade["risk_pts"])
    max_bars = 40 if trade["horizon"] == "INTRADAY" else 20

    mfe = float(trade.get("mfe_r", 0.0))
    mae = float(trade.get("mae_r", 0.0))
    bars_held = 0
    exited = False
    exit_px = float(future_bars["close"].iloc[-1])
    exit_dt = str(future_bars.index[-1])[:16] if trade["horizon"] == "INTRADAY" else str(future_bars.index[-1].date())
    reason = "HOLDING"

    for i in range(len(future_bars)):
        row = future_bars.iloc[i]
        o, h, l, c = float(row["open"]), float(row["high"]), float(row["low"]), float(row["close"])
        dt_str = str(future_bars.index[i])[:16] if trade["horizon"] == "INTRADAY" else str(future_bars.index[i].date())
        bars_held += 1

        # Update MFE / MAE
        fav = ((h - entry) if sgn > 0 else (entry - l)) / risk
        adv = ((entry - l) if sgn > 0 else (h - entry)) / risk
        mfe = max(mfe, fav)
        mae = max(mae, adv)

        # Conservative Gap-through-Stop & Stop-First rule
        if sgn > 0:
            if o <= stop:
                exit_px, exit_dt, reason, exited = o, dt_str, "GAP_STOP", True; break
            if l <= stop:
                exit_px, exit_dt, reason, exited = stop, dt_str, "STOP_HIT", True; break
            if h >= target:
                exit_px, exit_dt, reason, exited = max(target, o), dt_str, "TARGET_2R_HIT", True; break
        else:
            if o >= stop:
                exit_px, exit_dt, reason, exited = o, dt_str, "GAP_STOP", True; break
            if h >= stop:
                exit_px, exit_dt, reason, exited = stop, dt_str, "STOP_HIT", True; break
            if l <= target:
                exit_px, exit_dt, reason, exited = min(target, o), dt_str, "TARGET_2R_HIT", True; break

        if bars_held >= max_bars:
            exit_px, exit_dt, reason, exited = c, dt_str, f"TIME_EXIT_{max_bars}B", True; break

    gross_inr = (exit_px - entry) * sgn * trade["qty"]
    net_inr = gross_inr - trade["cost_inr"]
    net_pct = (net_inr / max(1.0, trade["notional"])) * 100.0
    r_mult = net_inr / max(1.0, trade["risk_inr"])

    trade.update({
        "current_price": round(exit_px, 2),
        "bars_held": bars_held,
        "mfe_r": round(mfe, 2),
        "mae_r": round(mae, 2),
        "pnl_inr": round(net_inr, 0),
        "net_pct": round(net_pct, 2),
        "r_mult": round(r_mult, 2),
    })
    if exited:
        trade.update({
            "status": "CLOSED",
            "exit_price": round(exit_px, 2),
            "exit_date": exit_dt,
            "exit_reason": reason,
        })
    return trade


def sync_from_scan(scan_payload: dict, stock_dfs: dict[str, pd.DataFrame],
                   intra_dfs: dict[str, pd.DataFrame]) -> dict:
    """1. Auto-record every new Long/Short signal from the unified 11-skill scan.
       2. Mark-to-market & resolve all OPEN forward paper trades against newer bars."""
    regime_name = (scan_payload.get("regime") or {}).get("regime", "UNKNOWN")
    added = 0
    resolved = 0

    with _LOCK:
        ledger = _load_ledger()
        trades = ledger["trades"]

        all_sigs = (
            list(scan_payload.get("swing_top5") or (list(scan_payload.get("swing_longs") or []) + list(scan_payload.get("swing_shorts") or [])))
            + list(scan_payload.get("intraday_longs") or [])
            + list(scan_payload.get("intraday_shorts") or [])
        )
        if not all_sigs and scan_payload.get("intraday"):
            all_sigs = list(scan_payload.get("intraday") or [])
        for sig in all_sigs:
            k = _trade_key(sig)
            if k not in trades:
                t_obj = _init_paper_trade({**sig, "regime_at_entry": regime_name}, "FORWARD_PAPER")
                trades[k] = t_obj
                added += 1

        # Refresh latest_ltp on ALL records (including CLOSED) so users always see Signal Price vs Current Price!
        for k, t in trades.items():
            sym = t["symbol"]
            df_d = stock_dfs.get(sym)
            if df_d is not None and len(df_d) > 0:
                t["latest_ltp"] = round(float(df_d["close"].iloc[-1]), 2)
            if t.get("status") != "OPEN":
                continue
            if t["horizon"] == "INTRADAY":
                df5 = intra_dfs.get(sym)
                if df5 is None or len(df5) == 0:
                    continue
                sig_ts = t["signal_date"][:16]
                future = df5[df5.index.tz_convert(IST).strftime("%Y-%m-%d %H:%M") > sig_ts]
                before = t["status"]
                _mark_and_resolve(t, future)
                if before == "OPEN" and t["status"] == "CLOSED":
                    resolved += 1
            else:
                df = stock_dfs.get(sym)
                if df is None or len(df) == 0:
                    continue
                sig_d = t["signal_date"][:10]
                future = df[df.index.tz_convert(IST).strftime("%Y-%m-%d") > sig_d]
                before = t["status"]
                _mark_and_resolve(t, future)
                if before == "OPEN" and t["status"] == "CLOSED":
                    resolved += 1

        ledger["last_sync"] = datetime.now(IST).isoformat()[:19]
        ledger["runs"] = int(ledger.get("runs", 0)) + 1
        _save_ledger(ledger)
    return {"added": added, "resolved": resolved, "total": len(ledger["trades"])}


def compute_stats(trade_list: list[dict]) -> dict:
    """Compute honest institutional performance & confidence verdict on a trade list."""
    closed = [t for t in trade_list if t["status"] == "CLOSED"]
    open_t = [t for t in trade_list if t["status"] == "OPEN"]
    n = len(closed)
    wins = [t for t in closed if t["pnl_inr"] > 0]
    losses = [t for t in closed if t["pnl_inr"] <= 0]
    gw = sum(t["pnl_inr"] for t in wins)
    gl = abs(sum(t["pnl_inr"] for t in losses))
    pf = round(gw / gl, 2) if gl > 0 else (99.0 if gw > 0 else None)
    net_pnl = sum(t["pnl_inr"] for t in closed)
    open_pnl = sum(t["pnl_inr"] for t in open_t)
    exp_r = round(float(np.mean([t["r_mult"] for t in closed])), 2) if n else 0.0
    win_pct = round(len(wins) / n * 100, 1) if n else 0.0
    avg_mfe = round(float(np.mean([t["mfe_r"] for t in closed])), 2) if n else 0.0
    avg_mae = round(float(np.mean([t["mae_r"] for t in closed])), 2) if n else 0.0

    # Max drawdown on standardized cumulative R
    cum = pk = mdd = 0.0
    for t in sorted(closed, key=lambda x: x.get("exit_date") or x["signal_date"]):
        cum += float(t["r_mult"])
        pk = max(pk, cum)
        mdd = min(mdd, cum - pk)

    # Honest validation grade
    if n < 15:
        grade, tone, msg = "ACCUMULATING", "amber", f"Only {n} closed trades — need >= 30 trades for statistical confidence."
    elif exp_r >= 0.20 and (pf or 0) >= 1.35 and n >= 30:
        grade, tone, msg = "VALIDATED", "up", f"Positive edge verified across {n} trades (PF {pf}, {exp_r:+.2f}R avg after Indian costs)."
    elif exp_r > 0 and (pf or 0) >= 1.05:
        grade, tone, msg = "PROMISING / CAUTION", "blue", f"Slightly positive edge ({exp_r:+.2f}R, PF {pf}) — continue paper trading to confirm."
    else:
        grade, tone, msg = "NO EDGE / DO NOT TRADE", "down", f"Negative/flat expectancy ({exp_r:+.2f}R, PF {pf}) after costs — tighten filters or pause weak setups."

    return {
        "total": len(trade_list), "open": len(open_t), "closed": n,
        "wins": len(wins), "losses": len(losses), "win_pct": win_pct,
        "net_pnl": round(net_pnl), "open_pnl": round(open_pnl),
        "pf": pf, "expectancy_r": exp_r, "avg_mfe_r": avg_mfe, "avg_mae_r": avg_mae,
        "max_dd_r": round(mdd, 2), "cum_r": round(cum, 2),
        "grade": grade, "tone": tone, "verdict_msg": msg,
    }


def _breakdown(trades: list[dict], key_fn) -> list[dict]:
    groups: dict[str, list[dict]] = {}
    for t in trades:
        if t["status"] != "CLOSED":
            continue
        groups.setdefault(str(key_fn(t)), []).append(t)
    rows = []
    for k, arr in groups.items():
        st = compute_stats(arr)
        rows.append({
            "key": k, "trades": st["closed"], "wins": st["wins"], "losses": st["losses"],
            "win_pct": st["win_pct"], "net_pnl": st["net_pnl"], "pf": st["pf"],
            "expectancy_r": st["expectancy_r"], "avg_mfe_r": st["avg_mfe_r"], "avg_mae_r": st["avg_mae_r"],
        })
    return sorted(rows, key=lambda x: (-x["expectancy_r"], -x["trades"]))


def get_past_signals_view(date_filter: str | None = None, horizon_filter: str | None = None,
                          stock_dfs: dict[str, pd.DataFrame] | None = None) -> dict:
    """Return persistent Past Signals log grouped by date with Signal Price, Current Price,
    Exit Price/Reason, Return %, Net P&L (₹ on ₹1L notional after Indian costs), and R-multiple."""
    ledger = _load_ledger()
    all_t = list(ledger["trades"].values())
    # Ensure latest_ltp stays fresh if stock_dfs provided
    if stock_dfs:
        for t in all_t:
            df = stock_dfs.get(t["symbol"])
            if df is not None and len(df) > 0:
                t["latest_ltp"] = round(float(df["close"].iloc[-1]), 2)

    if horizon_filter and horizon_filter.upper() in ("SWING", "INTRADAY"):
        all_t = [t for t in all_t if t["horizon"] == horizon_filter.upper()]

    avail_dates = sorted({t["signal_date"][:10] for t in all_t}, reverse=True)
    filtered = [t for t in all_t if (not date_filter or date_filter == "ALL" or t["signal_date"][:10] == date_filter)]
    filtered.sort(key=lambda x: (x["signal_date"][:10], -float(x.get("conviction", x.get("score", 0)))), reverse=True)

    # Group summary by signal date (e.g., 2026-12-18, 2026-12-21, 2026-12-22)
    by_date_map: dict[str, list[dict]] = {}
    for t in all_t:
        by_date_map.setdefault(t["signal_date"][:10], []).append(t)
    by_date = []
    for d_str in sorted(by_date_map.keys(), reverse=True):
        arr = by_date_map[d_str]
        wins = sum(1 for x in arr if x["pnl_inr"] > 0)
        tot_pnl = sum(float(x["pnl_inr"]) for x in arr)
        avg_pct = float(np.mean([float(x["net_pct"]) for x in arr])) if arr else 0.0
        by_date.append({
            "date": d_str,
            "count": len(arr),
            "open": sum(1 for x in arr if x["status"] == "OPEN"),
            "closed": sum(1 for x in arr if x["status"] == "CLOSED"),
            "wins": wins,
            "win_pct": round(wins / len(arr) * 100, 1) if arr else 0.0,
            "avg_net_pct": round(avg_pct, 2),
            "net_pnl": round(tot_pnl),
        })

    # Overall KPIs including live MTM P&L for OPEN picks
    n = len(filtered)
    wins_f = sum(1 for x in filtered if x["pnl_inr"] > 0)
    tot_pnl_f = sum(float(x["pnl_inr"]) for x in filtered)
    avg_pct_f = float(np.mean([float(x["net_pct"]) for x in filtered])) if n else 0.0
    return {
        "available_dates": avail_dates,
        "selected_date": date_filter or "ALL",
        "selected_horizon": horizon_filter or "ALL",
        "summary": {
            "signals": n,
            "open": sum(1 for x in filtered if x["status"] == "OPEN"),
            "target_hit": sum(1 for x in filtered if "TARGET" in str(x.get("exit_reason") or "")),
            "stopped": sum(1 for x in filtered if "STOP" in str(x.get("exit_reason") or "")),
            "wins": wins_f,
            "win_pct": round(wins_f / n * 100, 1) if n else 0.0,
            "avg_net_pct": round(avg_pct_f, 2),
            "net_pnl": round(tot_pnl_f),
        },
        "by_date": by_date,
        "signals": filtered[:150],
    }


def backfill_past_swing_signals(stock_dfs: dict[str, pd.DataFrame], macro_dfs: dict[str, pd.DataFrame],
                                days: int = 5) -> dict:
    """Zero-lookahead replay of the EXACT Top-5 Swing multi-agent desk at the close of each of
    the last `days` trading sessions (e.g., 16, 17, 18, 21, 22 Dec). Marks each signal against
    subsequent real bars up to today's live close and tags rows as BACKFILL_REPLAY."""
    nifty = macro_dfs.get("nifty")
    vix = macro_dfs.get("vix")
    if nifty is None or len(nifty) < 120:
        return {"ok": False, "error": "Insufficient Nifty history."}

    all_dates = [str(t.date()) for t in nifty.index]
    # Run the last N completed sessions up to the latest date
    target_dates = all_dates[-max(1, min(15, int(days))):]
    added = 0
    resolved = 0

    with _LOCK:
        ledger = _load_ledger()
        trades = ledger["trades"]

        for d_str in target_dates:
            # Never overwrite/duplicate a date that already has live FORWARD_PAPER swing picks
            if any(t.get("horizon") == "SWING" and t.get("mode") == "FORWARD_PAPER" and t["signal_date"][:10] == d_str for t in trades.values()):
                continue
            n_sub = nifty[nifty.index.strftime("%Y-%m-%d") <= d_str]
            v_sub = vix[vix.index.strftime("%Y-%m-%d") <= d_str] if vix is not None else None
            if len(n_sub) < 70:
                continue
            n_roc63 = float((n_sub["close"].iloc[-1] / n_sub["close"].iloc[-64] - 1) * 100) if len(n_sub) > 64 else 0.0
            m_sub = {k: df[df.index.strftime("%Y-%m-%d") <= d_str] for k, df in macro_dfs.items() if df is not None}
            m_reads = CO.macro_readings(m_sub)

            adv = dec = 0
            sliced_stocks: dict[str, pd.DataFrame] = {}
            for st in UNIVERSE:
                df = stock_dfs.get(st["symbol"])
                if df is None:
                    continue
                sub = df[df.index.strftime("%Y-%m-%d") <= d_str]
                if len(sub) < 60:
                    continue
                sliced_stocks[st["symbol"]] = sub
                if sub["close"].iloc[-1] >= sub["close"].iloc[-2]:
                    adv += 1
                else:
                    dec += 1
            breadth = (adv / max(1, adv + dec)) * 100.0
            reg = RG.classify_market(n_sub, v_sub, breadth)

            sw_cands = []
            for st in UNIVERSE:
                sub = sliced_stocks.get(st["symbol"])
                if sub is None:
                    continue
                m_tag, m_note = CO.sector_thesis(st["sector"], m_reads)
                sigs, _ = SC.evaluate_swing(st, sub, n_roc63, reg, None, m_tag, m_note)
                sw_cands.extend(sigs)

            curated = AG.curate_desk(sw_cands, [], [], sliced_stocks, {}, reg, fetch_live_catalysts=False, nifty_df=n_sub)
            for sig in curated["swing_top5"]:
                k = _trade_key(sig)
                if k in trades:
                    continue
                t_obj = _init_paper_trade({**sig, "regime_at_entry": reg["regime"]}, "BACKFILL_REPLAY")
                # Resolve against strictly future real bars after d_str
                full_df = stock_dfs.get(sig["symbol"])
                if full_df is not None and len(full_df) > 0:
                    t_obj["latest_ltp"] = round(float(full_df["close"].iloc[-1]), 2)
                    future = full_df[full_df.index.strftime("%Y-%m-%d") > d_str]
                    if len(future) > 0:
                        _mark_and_resolve(t_obj, future)
                        if t_obj["status"] == "CLOSED":
                            resolved += 1
                trades[k] = t_obj
                added += 1

        ledger["last_sync"] = datetime.now(IST).isoformat()[:19]
        _save_ledger(ledger)
    return {"ok": True, "dates": target_dates, "added": added, "resolved": resolved, "total": len(ledger["trades"])}


def get_validation_summary() -> dict:
    ledger = _load_ledger()
    all_t = list(ledger["trades"].values())
    all_t.sort(key=lambda x: x["signal_date"], reverse=True)
    wf = json.loads(WF_CACHE_PATH.read_text(encoding="utf-8")) if WF_CACHE_PATH.exists() else None
    return {
        "last_sync": ledger.get("last_sync"),
        "runs": ledger.get("runs", 0),
        "method": "UNIFIED_11_SKILL",
        "forward_overall": compute_stats(all_t),
        "by_direction": _breakdown(all_t, lambda t: t["direction"]),
        "by_horizon": _breakdown(all_t, lambda t: t["horizon"]),
        "by_strategy": _breakdown(all_t, lambda t: t["strategy"]),
        "by_regime": _breakdown(all_t, lambda t: t["regime"]),
        "open_trades": [t for t in all_t if t["status"] == "OPEN"][:50],
        "closed_trades": [t for t in all_t if t["status"] == "CLOSED"][:80],
        "walk_forward": wf,
    }


def run_walk_forward(stock_dfs: dict[str, pd.DataFrame], macro_dfs: dict[str, pd.DataFrame],
                     days: int = 60) -> dict:
    """Honest Out-of-Sample Walk-Forward Replay across the ENTIRE universe for the last N trading days.
    Strictly NO lookahead: evaluates the single unified method on bars[:i+1], enters at bar[i+1].open,
    stop-first fills, full Indian CNC delivery costs."""
    nifty_df = macro_dfs.get("nifty")
    vix_df = macro_dfs.get("vix")
    if nifty_df is None or len(nifty_df) < 120:
        raise ValueError("Need >= 120 Nifty daily bars for walk-forward replay.")

    m_reads = CO.macro_readings(macro_dfs)
    days = max(20, min(120, int(days)))
    trades: list[dict] = []

    # Evaluate every 3rd trading day step for fast, clean non-clustered out-of-sample checks (~5-10s runtime)
    n_idx = nifty_df.index
    raw_dates = [str(d.date()) for d in n_idx[max(65, len(n_idx) - days - 5):-3]]
    eval_dates = raw_dates[::3] if len(raw_dates) > 20 else raw_dates
    if len(eval_dates) < 5:
        eval_dates = [str(d.date()) for d in n_idx[-min(days, len(n_idx) - 65):-3]]

    # Pre-index stock frames by date string for fast slicing
    date_pos = {}
    for sym, df in stock_dfs.items():
        ds = list(df.index.tz_convert(IST).strftime("%Y-%m-%d"))
        date_pos[sym] = {d: i for i, d in enumerate(ds)}
    nifty_ds = list(nifty_df.index.tz_convert(IST).strftime("%Y-%m-%d"))
    nifty_pos = {d: i for i, d in enumerate(nifty_ds)}

    busy_until: dict[str, str] = {}
    for d_str in eval_dates:
        ni = nifty_pos.get(d_str)
        if ni is None or ni < 64:
            continue
        n_slice = nifty_df.iloc[:ni + 1]
        v_slice = vix_df.iloc[:min(len(vix_df), ni + 1)] if vix_df is not None else None
        n_roc63 = float((n_slice["close"].iloc[-1] / n_slice["close"].iloc[-64] - 1) * 100) if len(n_slice) > 64 else 0.0
        reg = RG.classify_market(n_slice, v_slice, 50.0)

        for st in UNIVERSE:
            sym = st["symbol"]
            df = stock_dfs.get(sym)
            pos = date_pos.get(sym, {}).get(d_str)
            if df is None or pos is None or pos < 65 or pos >= len(df) - 2:
                continue
            if busy_until.get(sym, "") >= d_str:
                continue
            slice_df = df.iloc[:pos + 1]
            m_tag, m_note = CO.sector_thesis(st["sector"], m_reads)
            sigs, _ = SC.evaluate_swing(st, slice_df, n_roc63, reg, None, m_tag, m_note)
            if not sigs:
                continue
            sig = sigs[0]
            # Strictly enter at NEXT day's OPEN (zero lookahead!)
            next_open = float(df["open"].iloc[pos + 1])
            sig_next = {**sig, "entry": next_open, "regime_at_entry": reg["regime"]}
            t = _init_paper_trade(sig_next, "WALK_FORWARD")
            # Adjust stop/target relative to actual next_open gap check
            sgn = 1.0 if t["direction"] == "LONG" else -1.0
            if (next_open - t["stop"]) * sgn <= 0:
                continue
            t["risk_pts"] = round(abs(next_open - t["stop"]), 2)
            t["risk_inr"] = round(t["risk_pts"] * t["qty"], 2)
            future = df.iloc[pos + 1:min(len(df), pos + 22)]
            _mark_and_resolve(t, future)
            if t["status"] == "CLOSED":
                busy_until[sym] = t["exit_date"] or d_str
            trades.append(t)

    # Also build cumulative R equity curve
    closed_sorted = sorted([t for t in trades if t["status"] == "CLOSED"], key=lambda x: x["exit_date"] or x["signal_date"])
    cum_r = 0.0
    curve = []
    for t in closed_sorted:
        cum_r += float(t["r_mult"])
        curve.append({"date": t["exit_date"], "cum_r": round(cum_r, 2), "sym": t["symbol"], "dir": t["direction"]})

    result = {
        "generated_at": datetime.now(IST).isoformat()[:19],
        "method": "UNIFIED_11_SKILL",
        "days": days,
        "from_date": eval_dates[0] if eval_dates else "",
        "to_date": eval_dates[-1] if eval_dates else "",
        "overall": compute_stats(trades),
        "by_direction": _breakdown(trades, lambda t: t["direction"]),
        "by_strategy": _breakdown(trades, lambda t: t["strategy"]),
        "by_regime": _breakdown(trades, lambda t: t["regime"]),
        "curve": curve[-250:],
        "sample_trades": sorted(trades, key=lambda x: x["signal_date"], reverse=True)[:40],
    }
    WF_CACHE_PATH.write_text(json.dumps(result, indent=2, default=float), encoding="utf-8")
    return result


def _render_markdown(ledger: dict) -> str:
    all_t = list(ledger["trades"].values())
    st = compute_stats(all_t)
    lines = [
        "# SwingTracker — Autonomous Self-Paper-Trading Validation Report",
        "",
        f"> Last sync: `{ledger.get('last_sync')}` · Total scans: `{ledger.get('runs', 0)}` · Standardized `₹1,00,000` notional per signal",
        "",
        f"## Confidence Verdict: **{st['grade']}**",
        f"> {st['verdict_msg']}",
        "",
        f"- **Closed:** {st['closed']} | **Open:** {st['open']} | **Win %:** {st['win_pct']}% | **PF:** {st['pf']} | **Expectancy:** `{st['expectancy_r']:+.2f}R` | **Max DD:** `{st['max_dd_r']:.2f}R` | **Net P&L:** `₹{st['net_pnl']:,.0f}`",
        "",
        "## Recent Forward Paper Trades",
        "",
        "| Date | Symbol | Hor | Dir | Strategy | Entry | Stop | Target | Exit/LTP | P&L (₹) | R | Status |",
        "| :--- | :--- | :---: | :---: | :--- | ---: | ---: | ---: | ---: | ---: | :---: | :--- |",
    ]
    for t in sorted(all_t, key=lambda x: x["signal_date"], reverse=True)[:60]:
        px = t["exit_price"] if t["status"] == "CLOSED" else t["current_price"]
        lines.append(f"| {t['signal_date'][:10]} | {t['symbol']} | {t['horizon']} | {t['direction']} | {t['strategy']} | {t['entry']} | {t['stop']} | {t['target']} | {px} | {t['pnl_inr']:.0f} | {t['r_mult']:+.2f}R | {t['exit_reason'] or 'OPEN'} |")
    return "\n".join(lines) + "\n"
