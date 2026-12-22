"""Standalone Entry Timer (trader-entry) & Exit Planner (trader-exit).
Enforces day-trader-skill closed-bar discipline (wicks ignored) and stop-before-entry rules."""
import numpy as np
import pandas as pd

from . import structure as S
from .market import IST


def check_entry(df: pd.DataFrame, symbol: str, setup: str = "orb", level: float | None = None,
                or_minutes: int = 15, min_vol_x: float = 0.0) -> dict:
    """Strict closed-bar entry check (ported from day-trader-skill/trader-entry/entry.py).
    Ignores intra-bar wicks; only completed bar CLOSES trigger."""
    if df is None or len(df) < 5:
        return {"symbol": symbol, "status": "no-data", "reason": "Insufficient bars."}
    c = df["close"].to_numpy(dtype=float)
    h = df["high"].to_numpy(dtype=float)
    l = df["low"].to_numpy(dtype=float)
    v = df["volume"].to_numpy(dtype=float)

    if setup == "level" and level is not None:
        last_c = float(c[-1])
        ok = last_c > level
        return {
            "symbol": symbol.upper(), "setup": "level", "level": round(float(level), 2),
            "last_close": round(last_c, 2), "status": "triggered" if ok else "waiting",
            "bar_time": str(df.index[-1].tz_convert(IST))[:16],
            "reason": f"Closed ₹{last_c:.2f} > ₹{level:.2f}" if ok else f"Waiting for close > ₹{level:.2f} (last ₹{last_c:.2f}).",
        }

    # Default: 15-minute Opening Range Breakout on 5m bars
    days = df.index.tz_convert(IST).date
    today = days[-1]
    tdf = df[days == today]
    n_or = max(1, or_minutes // 5)
    if len(tdf) <= n_or:
        return {"symbol": symbol.upper(), "setup": "orb", "status": "waiting", "reason": "Opening range still forming."}
    orb = tdf.iloc[:n_or]
    or_hi, or_lo = float(orb["high"].max()), float(orb["low"].min())
    or_vol = float(orb["volume"].mean()) or 1.0
    after = tdf.iloc[n_or:]
    for idx in range(len(after)):
        row = after.iloc[idx]
        vx = float(row["volume"]) / or_vol
        if float(row["close"]) > or_hi and vx >= min_vol_x:
            return {
                "symbol": symbol.upper(), "setup": "orb", "status": "triggered",
                "direction": "LONG", "entry": round(float(row["close"]), 2),
                "or_high": round(or_hi, 2), "or_low": round(or_lo, 2),
                "vol_x": round(vx, 2), "bar_time": str(after.index[idx].tz_convert(IST))[:16],
                "reason": f"First completed 5m close > ORH ₹{or_hi:.2f} ({vx:.2f}× OR avg vol).",
            }
        if float(row["close"]) < or_lo and vx >= min_vol_x:
            return {
                "symbol": symbol.upper(), "setup": "orb", "status": "triggered",
                "direction": "SHORT", "entry": round(float(row["close"]), 2),
                "or_high": round(or_hi, 2), "or_low": round(or_lo, 2),
                "vol_x": round(vx, 2), "bar_time": str(after.index[idx].tz_convert(IST))[:16],
                "reason": f"First completed 5m close < ORL ₹{or_lo:.2f} ({vx:.2f}× OR avg vol).",
            }
    return {
        "symbol": symbol.upper(), "setup": "orb", "status": "waiting",
        "or_high": round(or_hi, 2), "or_low": round(or_lo, 2),
        "last_close": round(float(tdf["close"].iloc[-1]), 2),
        "reason": f"No completed close outside OR ₹{or_lo:.2f}–₹{or_hi:.2f} yet.",
    }


def plan_exit(entry: float, direction: str = "LONG", stop_rule: str = "atr:1.5",
              target_rule: str = "2R", df: pd.DataFrame | None = None,
              or_high: float | None = None, or_low: float | None = None,
              horizon: str = "SWING") -> dict:
    """Sets stop & target BEFORE entry (ported from day-trader-skill/trader-exit/exit.py)."""
    direction = direction.upper()
    sgn = 1.0 if direction == "LONG" else -1.0
    sr = stop_rule.strip().lower()

    if sr == "or-mid" and or_high is not None and or_low is not None:
        stop = (or_high + or_low) / 2.0
    elif sr == "or-low" and or_low is not None:
        stop = or_low
    elif sr.startswith("pct:"):
        p = float(sr.split(":")[1]) / 100.0
        stop = entry * (1.0 - sgn * p)
    elif sr.startswith("price:"):
        stop = float(sr.split(":")[1])
    elif sr.startswith("atr:") and df is not None and len(df) >= 15:
        k = float(sr.split(":")[1])
        a = float(S.atr(df["high"].to_numpy(float), df["low"].to_numpy(float), df["close"].to_numpy(float), 14)[-1])
        stop = entry - sgn * k * a
    elif sr == "swing-low" and df is not None and len(df) >= 10:
        stop = float(df["low"].tail(10).min()) if sgn > 0 else float(df["high"].tail(10).max())
    else:
        stop = entry * (1.0 - sgn * 0.02)

    risk = (entry - stop) * sgn
    if risk <= 0:
        raise ValueError(f"Stop ₹{stop:.2f} sits on the wrong side of entry ₹{entry:.2f} for {direction}.")
    if risk / entry < 0.0005:
        raise ValueError("Risk < 0.05% of price — too tight to survive spread/slippage.")

    tr = target_rule.strip().upper()
    if tr.startswith("PRICE:"):
        target = float(tr.split(":")[1])
        rr = ((target - entry) * sgn) / risk
    else:
        rr = float(tr.rstrip("R") or "2")
        target = entry + sgn * rr * risk
    if rr <= 0:
        raise ValueError("Target must sit on the profitable side of entry.")

    cost_frac = S.indian_cost_frac(horizon, 100_000.0)
    net_rr = ((rr * risk) / entry - cost_frac) / (risk / entry + cost_frac)
    return {
        "direction": direction, "horizon": horizon,
        "entry": round(entry, 2), "stop": round(stop, 2), "target": round(target, 2),
        "risk_pts": round(risk, 2), "risk_pct": round(risk / entry * 100, 2),
        "gross_rr": round(rr, 2), "net_rr": round(net_rr, 2),
        "cost_pct": round(cost_frac * 100, 3),
        "flat_by": "15:15 IST" if horizon == "INTRADAY" else "20 trading days",
        "stop_rule": stop_rule, "target_rule": target_rule,
        "note": "A stop is a plan, not a guarantee: gaps can fill past it.",
    }
