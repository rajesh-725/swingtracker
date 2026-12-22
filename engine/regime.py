"""Objective Pre-Session & Live Market Regime Classifier + Wyckoff Phase.
Combines market-lab/lab/regime.py with Prompt 1 #2 objective strategy-permission rules."""
import numpy as np
import pandas as pd

from . import structure as S


def classify_market(nifty_df: pd.DataFrame | None, vix_df: pd.DataFrame | None, breadth_adv_pct: float) -> dict:
    if nifty_df is None or len(nifty_df) < 55:
        return {
            "regime": "SIDEWAYS_RANGE",
            "as_of": "N/A",
            "nifty_close": 0,
            "nifty_chg1d": 0,
            "nifty_chg5d": 0,
            "above_ema20": False,
            "above_ema50": False,
            "above_sma200": False,
            "er10": 0,
            "range5d_pct": 0,
            "india_vix": None,
            "vix_chg5d": None,
            "breadth_adv_pct": round(breadth_adv_pct),
            "confidence_pct": 40,
            "permissions": {"breakout": "REDUCED", "pullback": "REDUCED", "mean_rev": "ENABLED", "orb": "REDUCED"},
            "rules": ["Insufficient Nifty history (<55 bars); defaulting cautiously to SIDEWAYS_RANGE."],
            "guidance": "Keep risk reduced until full index history loads.",
        }

    c = nifty_df["close"].to_numpy(dtype=float)
    h = nifty_df["high"].to_numpy(dtype=float)
    l = nifty_df["low"].to_numpy(dtype=float)
    last, prev, c5 = float(c[-1]), float(c[-2]), float(c[-6])
    e20_arr = S.ema(c, 20)
    e50_arr = S.ema(c, 50)
    e20 = float(e20_arr[-1])
    e20_prev5 = float(e20_arr[-6]) if len(e20_arr) >= 6 else e20
    e50 = float(e50_arr[-1])
    s200_arr = S.sma(c, 200)
    s200 = float(s200_arr[-1]) if np.isfinite(s200_arr[-1]) else e50
    er10 = S.efficiency_ratio(c, 10)
    rng5 = float(np.mean((h[-5:] - l[-5:]) / np.maximum(c[-5:], 1.0) * 100.0))
    chg5d = round((last / c5 - 1) * 100, 2) if c5 > 0 else 0.0
    e20_slope = round((e20 / max(e20_prev5, 1.0) - 1) * 100, 2)

    vix = vix_chg5 = None
    if vix_df is not None and len(vix_df) >= 6:
        vc = vix_df["close"].to_numpy(dtype=float)
        vix = round(float(vc[-1]), 2)
        if vc[-6] > 0:
            vix_chg5 = round(float((vc[-1] / vc[-6] - 1) * 100), 1)

    ab20, ab50, ab200 = last > e20, last > e50, last > s200
    high_vol = (vix is not None and vix >= 18) or (vix_chg5 is not None and vix_chg5 >= 15) or rng5 >= 1.75
    rules = []
    stand_aside_longs = False

    if high_vol and er10 < 0.42:
        regime = "HIGH_VOL_REVERSAL"
        stand_aside_longs = True
        conf = min(92, round(60 + max(0, rng5 - 1.5) * 20))
        perms = {"breakout": "BLOCKED", "pullback": "REDUCED", "mean_rev": "ENABLED", "orb": "REDUCED"}
        rules.append(f"High-vol whipsaw: VIX={vix} (5d {vix_chg5}%), 5d range={rng5:.2f}%, ER10={er10:.2f} < 0.42.")
        guidance = "Fade extremes & PDH/PDL liquidity sweeps with tight stops. Avoid breakout chasing."
    elif ab20 and e20 > e50 and er10 >= 0.32:
        regime = "TREND_UP"
        conf = min(95, round(58 + er10 * 35 + (10 if ab200 else 0) + (8 if breadth_adv_pct >= 55 else 0)))
        perms = {"breakout": "ENABLED", "pullback": "ENABLED", "mean_rev": "REDUCED", "orb": "ENABLED"}
        rules.append(f"Uptrend: Nifty {last:.0f} > EMA20 {e20:.0f} > EMA50 {e50:.0f} and ER10={er10:.2f} >= 0.32.")
        guidance = "Prioritize RS leaders, 20-EMA pullbacks, VCP/20d breakouts, and long ORB drives."
    elif not ab20 and e20 < e50 and er10 >= 0.32:
        regime = "TREND_DOWN"
        stand_aside_longs = True
        conf = min(95, round(58 + er10 * 35 + (10 if not ab200 else 0) + (8 if breadth_adv_pct <= 45 else 0)))
        perms = {"breakout": "BLOCKED", "pullback": "BLOCKED", "mean_rev": "REDUCED", "orb": "ENABLED"}
        rules.append(f"Downtrend: Nifty {last:.0f} < EMA20 {e20:.0f} < EMA50 {e50:.0f} and ER10={er10:.2f} >= 0.32.")
        guidance = "Protect CNC capital (stay in cash on longs); favor F&O breakdowns & intraday short rallies."
    elif not ab20 and (not ab50 or chg5d <= -0.75) and (breadth_adv_pct < 50 or e20_slope <= -0.15):
        regime = "DISTRIBUTION"
        stand_aside_longs = True
        conf = min(90, round(60 + abs(min(0, chg5d)) * 6 + max(0, 50 - breadth_adv_pct) * 0.4))
        perms = {"breakout": "BLOCKED", "pullback": "BLOCKED", "mean_rev": "REDUCED", "orb": "ENABLED"}
        rules.append(f"Distribution: Nifty {last:.0f} < EMA20 {e20:.0f} (5d {chg5d:+.2f}%, EMA20 slope {e20_slope:+.2f}%), breadth {round(breadth_adv_pct)}%.")
        guidance = "Weak distribution tape — CASH is a position on CNC longs. Favor selective F&O shorts & 4-Gate OB/sweep rejections."
    else:
        regime = "SIDEWAYS_RANGE"
        stand_aside_longs = (not ab20 and breadth_adv_pct < 42)
        conf = min(88, round(55 + (0.45 - min(er10, 0.45)) * 60))
        perms = {"breakout": "REDUCED", "pullback": "ENABLED", "mean_rev": "ENABLED", "orb": "REDUCED"}
        rules.append(f"Range: ER10={er10:.2f} < 0.32 or mixed EMA alignment around Nifty {last:.0f}.")
        guidance = "Demand clean structural locations (EMA20/SMA50/OB/VWAP) and bank profits faster (1.5R–2R)."

    rules.append(f"Breadth: {round(breadth_adv_pct)}% advancing · Nifty > 200-DMA ({s200:.0f}): {'YES' if ab200 else 'NO'}.")
    return {
        "regime": regime,
        "stand_aside_longs": stand_aside_longs,
        "as_of": str(nifty_df.index[-1].date()),
        "nifty_close": round(last, 2),
        "nifty_chg1d": round((last / prev - 1) * 100, 2) if prev > 0 else 0,
        "nifty_chg5d": chg5d,
        "ema20": round(e20, 1),
        "ema50": round(e50, 1),
        "ema20_slope": e20_slope,
        "above_ema20": ab20,
        "above_ema50": ab50,
        "above_sma200": ab200,
        "sma200": round(s200, 1),
        "er10": er10,
        "range5d_pct": round(rng5, 2),
        "india_vix": vix,
        "vix_chg5d": vix_chg5,
        "breadth_adv_pct": round(breadth_adv_pct),
        "confidence_pct": conf,
        "permissions": perms,
        "rules": rules,
        "guidance": guidance,
    }


def wyckoff_phase(c: np.ndarray) -> str:
    if len(c) < 60:
        return "ACCUMULATION"
    s50 = S.sma(c, 50)
    s200 = S.sma(c, 200)
    m50 = s50[-1] if np.isfinite(s50[-1]) else c[-1]
    m50_prev = s50[-15] if len(s50) > 15 and np.isfinite(s50[-15]) else m50
    m200 = s200[-1] if np.isfinite(s200[-1]) else m50
    slope = m50 - m50_prev
    if c[-1] > m50 and m50 >= m200 and slope >= 0:
        return "MARKUP"
    if c[-1] < m50 and m50 <= m200 and slope <= 0:
        return "MARKDOWN"
    if c[-1] >= m200 and (slope < 0 or c[-1] < m50):
        return "DISTRIBUTION"
    return "ACCUMULATION"
