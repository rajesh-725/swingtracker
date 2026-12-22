"""Custom Rule-Based NSE Stock Screener (trader-screener from Jakeschincariol/trader-skill v1)."""
import numpy as np
import pandas as pd

from . import regime as RG
from . import structure as S
from .universe import UNIVERSE


def screen_universe(stock_dfs: dict[str, pd.DataFrame], nifty_df: pd.DataFrame | None,
                    rules: dict | None = None) -> dict:
    """Filter and rank the NSE universe against custom technical/liquidity rules."""
    r = {
        "min_rs63": float((rules or {}).get("min_rs63", 0.0)),
        "min_vol_x": float((rules or {}).get("min_vol_x", 0.0)),
        "max_atr_pct": float((rules or {}).get("max_atr_pct", 6.0)),
        "min_turnover_cr": float((rules or {}).get("min_turnover_cr", 15.0)),
        "uptrend_only": bool((rules or {}).get("uptrend_only", False)),
        "near_52w_pct": float((rules or {}).get("near_52w_pct", -100.0)),
        "sector": str((rules or {}).get("sector", "")).strip(),
    }
    n_roc63 = float((nifty_df["close"].iloc[-1] / nifty_df["close"].iloc[-64] - 1) * 100) if nifty_df is not None and len(nifty_df) > 64 else 0.0
    hits = []
    for st in UNIVERSE:
        if r["sector"] and st["sector"].lower() != r["sector"].lower():
            continue
        df = stock_dfs.get(st["symbol"])
        if df is None or len(df) < 65:
            continue
        c = df["close"].to_numpy(float)
        h = df["high"].to_numpy(float)
        l = df["low"].to_numpy(float)
        v = df["volume"].to_numpy(float)
        px = float(c[-1])
        e20 = float(S.ema(c, 20)[-1])
        s50 = float(S.sma(c, 50)[-1])
        s200_a = S.sma(c, 200)
        s200 = float(s200_a[-1]) if np.isfinite(s200_a[-1]) else s50
        uptrend = px > s200 and s50 > s200 and e20 >= s50 * 0.985
        roc63 = (px / c[-64] - 1) * 100.0
        rs63 = round(roc63 - n_roc63, 1)
        vol_x = round(float(v[-1] / max(1.0, np.mean(v[-51:-1]))), 2)
        atr_pct = round(float(S.atr(h, l, c, 14)[-1]) / max(px, 1.0) * 100.0, 2)
        turn_cr = round(px * v[-1] / 1e7, 1)
        hh252 = float(np.max(h[-252:]))
        from_52w = round((px / max(hh252, 1.0) - 1) * 100.0, 1)
        rsi14 = round(float(S.rsi(c, 14)[-1]), 1)

        if r["uptrend_only"] and not uptrend: continue
        if rs63 < r["min_rs63"]: continue
        if vol_x < r["min_vol_x"]: continue
        if atr_pct > r["max_atr_pct"]: continue
        if turn_cr < r["min_turnover_cr"]: continue
        if from_52w < r["near_52w_pct"]: continue

        hits.append({
            "symbol": st["symbol"], "name": st["name"], "sector": st["sector"], "ltp": round(px, 2),
            "chg1d": round((px / c[-2] - 1) * 100, 2), "rs63": rs63, "vol_x": vol_x,
            "rsi14": rsi14, "atr_pct": atr_pct, "turnover_cr": turn_cr,
            "from_52w": from_52w, "uptrend": uptrend, "wyckoff": RG.wyckoff_phase(c),
            "rank_score": round(rs63 * 2.0 + vol_x * 8.0 + (10.0 if uptrend else 0.0) + max(-20.0, from_52w), 1),
        })
    hits.sort(key=lambda x: -x["rank_score"])
    return {"rules": r, "count": len(hits), "matches": hits[:30]}
