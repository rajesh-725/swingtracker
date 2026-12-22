"""Extra quantitative research skills adapted from market-lab:
  1. trader-gaps     -> Opening Gap Fill vs Gap-and-Go probabilities (market-lab/lab/gaps.py)
  2. trader-adaptive -> Rolling Strategy Rotation ranking what's working NOW (market-lab/lab/adaptive.py)"""
import numpy as np
import pandas as pd

from . import backtest as BT


def gap_study(symbol: str, df: pd.DataFrame, min_gap_pct: float = 0.75) -> dict:
    """Measure how often opening gaps (>= min_gap_pct) fill intraday vs continue & close with the gap."""
    if df is None or len(df) < 40:
        return {"symbol": symbol, "samples": 0, "up_gaps": {}, "down_gaps": {}}
    o, h, l, c = (df[k].to_numpy(float) for k in ("open", "high", "low", "close"))
    up, dn = [], []
    for i in range(1, len(c)):
        pc = c[i - 1]
        if pc <= 0:
            continue
        gap = (o[i] / pc - 1.0) * 100.0
        if gap >= min_gap_pct:
            filled = l[i] <= pc
            cont = c[i] > o[i]
            move = (c[i] / o[i] - 1.0) * 100.0
            up.append((gap, filled, cont, move))
        elif gap <= -min_gap_pct:
            filled = h[i] >= pc
            cont = c[i] < o[i]
            move = (c[i] / o[i] - 1.0) * 100.0
            dn.append((gap, filled, cont, move))

    def _agg(arr):
        if not arr:
            return {"count": 0, "avg_gap_pct": 0, "fill_pct": 0, "continue_pct": 0, "avg_oc_pct": 0, "bias": "NO DATA"}
        fill_p = round(sum(1 for x in arr if x[1]) / len(arr) * 100, 1)
        cont_p = round(sum(1 for x in arr if x[2]) / len(arr) * 100, 1)
        bias = "FADE (GAP FILL)" if fill_p >= 60 else "FOLLOW (GAP & GO)" if cont_p >= 58 else "MIXED"
        return {
            "count": len(arr),
            "avg_gap_pct": round(float(np.mean([x[0] for x in arr])), 2),
            "fill_pct": fill_p,
            "continue_pct": cont_p,
            "avg_oc_pct": round(float(np.mean([x[3] for x in arr])), 2),
            "bias": bias,
        }

    return {
        "symbol": symbol.upper(), "min_gap_pct": min_gap_pct, "bars": len(c),
        "samples": len(up) + len(dn), "up_gaps": _agg(up), "down_gaps": _agg(dn),
    }


def adaptive_rotation(stock_dfs: dict[str, pd.DataFrame], sample_limit: int = 25) -> dict:
    """Rank swing strategies by their trailing performance across a liquid NSE sample
    so traders emphasize what is ACTUALLY working in the current market regime."""
    syms = list(stock_dfs.keys())[:sample_limit]
    agg: dict[str, dict] = {}
    for sym in syms:
        res = BT.run_symbol(sym, stock_dfs[sym], "rr2_20")
        for s in res.get("strategies", []):
            k = s["strategy"]
            row = agg.setdefault(k, {"strategy": k, "trades": 0, "wins_est": 0.0, "sum_r": 0.0, "sum_net": 0.0})
            n = int(s["trades"])
            row["trades"] += n
            row["wins_est"] += n * (s["win_pct"] / 100.0)
            row["sum_r"] += n * s["expectancy_r"]
            row["sum_net"] += n * s["avg_net_pct"]

    ranked = []
    for k, v in agg.items():
        if v["trades"] < 10:
            continue
        avg_r = round(v["sum_r"] / v["trades"], 2)
        ranked.append({
            "strategy": k,
            "trades": v["trades"],
            "win_pct": round(v["wins_est"] / v["trades"] * 100, 1),
            "avg_net_pct": round(v["sum_net"] / v["trades"], 2),
            "expectancy_r": avg_r,
            "status": "ACTIVE" if avg_r >= 0.15 else "REDUCED" if avg_r >= 0.0 else "PAUSE",
        })
    ranked.sort(key=lambda x: -x["expectancy_r"])
    return {
        "stocks_sampled": len(syms),
        "active": [x["strategy"] for x in ranked if x["status"] == "ACTIVE"],
        "paused": [x["strategy"] for x in ranked if x["status"] == "PAUSE"],
        "strategies": ranked,
    }
