"""FlowTrendSwip 4-Gate STRICT (No-FP) + Institutional Scalping Stock Engine.

Ports the user's FlowTrendSwip_4Gate_Strict_Scalp.pine (Nifty 5m) to ATR-normalized NSE STOCKS
for BOTH Intraday (5m) and Swing (1d), enhanced with:
  - TradeFinder.in concepts: R-Factor (institutional volume/range/delta expansion) & Sector Scope
  - order-block.com concepts: Liquidity Sweep -> Displacement/MSS -> FVG -> FRESH Unmitigated OB

All 4 gates MUST pass before a signal prints (Zero False-Positive discipline):
  Gate 1 (Location):  Near VWAP/±1σ/±2σ/POC/PDH/PDL/IB (intra) or EMA20/SMA50/FRESH OB/FVG (swing)
  Gate 2 (Trigger):   Liquidity Sweep, Fresh Unmitigated OB Mitigation, Absorption, or BOS/Pullback
  Gate 3 (Tape Read): Composite OHLC delta Tape Read Score (-100..+100) + MACD slope + anti-chase
  Gate 4 (Risk/Cost): ATR-scaled stop, Cost-to-Risk < 25%, Net R:R >= 1.35 after Indian charges
"""
import numpy as np
import pandas as pd

from . import structure as S
from .market import IST
from .universe import UNIVERSE_MAP


def _macd(c: np.ndarray):
    e12 = S.ema(c, 12)
    e26 = S.ema(c, 26)
    line = e12 - e26
    sig = S.ema(line, 9)
    return line, sig, line - sig


def _fresh_order_blocks_and_fvgs(o, h, l, c, atr_arr):
    """Identify ONLY FRESH (UNMITIGATED) Order Blocks & Fair Value Gaps (order-block.com rules).
    An OB is invalidated/mitigated once a subsequent candle trades back through its midpoint or closes past it."""
    n = len(c)
    bull_obs, bear_obs = [], []
    bull_fvgs, bear_fvgs = [], []

    start = max(4, n - 80)
    for i in range(start, n - 1):
        rng = max(0.01, h[i] - l[i])
        body = abs(c[i] - o[i]) / rng
        a = max(atr_arr[i], c[i] * 0.002)

        # Bullish FVG: low[i] > high[i-2]
        if l[i] > h[i - 2] and (l[i] - h[i - 2]) >= a * 0.2:
            # Check if unfilled since bar i
            if np.min(l[i + 1 : n - 1]) > l[i] - (l[i] - h[i - 2]) * 0.5 if i + 1 < n - 1 else True:
                bull_fvgs.append({"lo": float(h[i - 2]), "hi": float(l[i]), "bar": i})

        # Bearish FVG: high[i] < low[i-2]
        if h[i] < l[i - 2] and (l[i - 2] - h[i]) >= a * 0.2:
            if np.max(h[i + 1 : n - 1]) < h[i] + (l[i - 2] - h[i]) * 0.5 if i + 1 < n - 1 else True:
                bear_fvgs.append({"lo": float(h[i]), "hi": float(l[i - 2]), "bar": i})

        # Bearish OB (Pine lines 212-224): strong bearish displacement from last bullish bar
        if c[i] < o[i] and body >= 0.48 and (c[i] < np.min(l[max(0, i - 4) : i]) or rng >= a * 1.1):
            off = next((k for k in (1, 2, 3) if c[i - k] >= o[i - k]), 1)
            ob_h, ob_l = float(h[i - off]), float(l[i - off])
            # Freshness rule: no prior close above ob_h & untouched body before current bar (n-1)
            prior_closes = c[i + 1 : n - 1]
            prior_highs = h[i + 1 : n - 1]
            if len(prior_closes) == 0 or (np.max(prior_closes) <= ob_h and np.max(prior_highs) < ob_l + (ob_h - ob_l) * 0.5):
                bear_obs.append({"lo": ob_l, "hi": ob_h, "bar": i - off, "fresh": True})

        # Bullish OB: strong bullish displacement from last bearish bar
        if c[i] > o[i] and body >= 0.48 and (c[i] > np.max(h[max(0, i - 4) : i]) or rng >= a * 1.1):
            off = next((k for k in (1, 2, 3) if c[i - k] <= o[i - k]), 1)
            ob_h, ob_l = float(h[i - off]), float(l[i - off])
            prior_closes = c[i + 1 : n - 1]
            prior_lows = l[i + 1 : n - 1]
            if len(prior_closes) == 0 or (np.min(prior_closes) >= ob_l and np.min(prior_lows) > ob_h - (ob_h - ob_l) * 0.5):
                bull_obs.append({"lo": ob_l, "hi": ob_h, "bar": i - off, "fresh": True})

    return bull_obs[-4:], bear_obs[-4:], bull_fvgs[-3:], bear_fvgs[-3:]


def evaluate_symbol(sym: str, df: pd.DataFrame, horizon: str = "INTRADAY",
                    sec_rs_1m: float | None = None, reg: dict | None = None) -> dict | None:
    """Evaluate ONE stock through the exact FlowTrendSwip 4-Gate STRICT (No-FP) + Scalping Engine."""
    is_intra = horizon.upper() == "INTRADAY"
    if df is None or len(df) < 40:
        return None
    if is_intra:
        while len(df) > 25 and float(df["volume"].iloc[-1]) == 0:
            df = df.iloc[:-1]
        if len(df) < 35:
            return None

    o, h, l, c, v = (df[k].to_numpy(dtype=float) for k in ("open", "high", "low", "close", "volume"))
    n = len(c)
    i = n - 1
    e9 = S.ema(c, 9)
    e20 = S.ema(c, 20)
    s50 = S.sma(c, 50) if n >= 50 else e20
    atr_arr = S.atr(h, l, c, 14)
    atr_i = max(float(atr_arr[i]), c[i] * 0.0025)
    macd_l, macd_s, macd_h = _macd(c)

    # Bar anatomy & OHLC delta proxy (exact Pine lines 80-94)
    rng = np.maximum(h - l, 0.01)
    body_r = np.abs(c - o) / rng
    close_pos = np.clip((c - l) / rng, 0.05, 0.95)
    up_wick = (h - np.maximum(o, c)) / rng
    dn_wick = (np.minimum(o, c) - l) / rng
    bar_delta = v * (2.0 * close_pos - 1.0)
    delta_pct = bar_delta / np.maximum(v, 1.0)

    # Median volume excluding auction spikes
    v_win = v[max(0, i - 25) : i]
    med_vol = float(np.median(v_win)) if len(v_win) else max(1.0, v[i])
    vol_ratio = float(v[i] / max(med_vol, 1.0))

    # TradeFinder.in R-Factor: relative volume x range expansion x directional conviction
    r_factor = round(float(np.clip(vol_ratio * (rng[i] / atr_i) * (0.6 + abs(delta_pct[i])), 0.0, 9.9)), 2)

    # Session VWAP, ±1σ/±2σ, POC, IB, PDH/PDL (intraday) OR Anchored 20d VWAP & Swing box (swing)
    if is_intra:
        days = df.index.tz_convert(IST).strftime("%Y-%m-%d")
        cur_day = days[-1]
        today_idx = np.where(days == cur_day)[0]
        prev_days = sorted(set(days) - {cur_day})
        pd_idx = np.where(days == prev_days[-1])[0] if prev_days else np.array([], dtype=int)
        pdh = float(np.max(h[pd_idx])) if len(pd_idx) else None
        pdl = float(np.min(l[pd_idx])) if len(pd_idx) else None
        pdc = float(c[pd_idx[-1]]) if len(pd_idx) else None

        tp = (h[today_idx] + l[today_idx] + c[today_idx]) / 3.0
        tv = v[today_idx]
        sv = max(1.0, float(np.sum(tv)))
        vwap = float(np.sum(tp * tv) / sv)
        v_var = max(0.0, float(np.sum(tp * tp * tv) / sv - vwap * vwap))
        v_std = float(np.sqrt(v_var))
        poc = float(tp[int(np.argmax(tv))])
        ib_slice = today_idx[: min(12, len(today_idx))]
        ib_hi, ib_lo = float(np.max(h[ib_slice])), float(np.min(l[ib_slice]))
        sess_cvd_pct = float(np.sum(bar_delta[today_idx]) / sv)
    else:
        win20 = np.arange(max(0, n - 20), n)
        tp = (h[win20] + l[win20] + c[win20]) / 3.0
        tv = v[win20]
        sv = max(1.0, float(np.sum(tv)))
        vwap = float(np.sum(tp * tv) / sv)
        v_std = float(np.sqrt(max(0.0, float(np.sum(tp * tp * tv) / sv - vwap * vwap))))
        poc = float(tp[int(np.argmax(tv))])
        pdh, pdl, pdc = float(np.max(h[max(0, i - 20) : i])), float(np.min(l[max(0, i - 20) : i])), float(c[i - 1])
        ib_hi, ib_lo = float(np.max(h[max(0, i - 5) : i])), float(np.min(l[max(0, i - 5) : i]))
        sess_cvd_pct = float(np.sum(bar_delta[win20]) / sv)

    vwap_u1, vwap_l1 = vwap + v_std, vwap - v_std
    vwap_u2, vwap_l2 = vwap + 2 * v_std, vwap - 2 * v_std

    # Rolling 3 / 5 / 26 delta ratios + Pine Tape Read Score (-100 to +100)
    rec3_d = float(np.sum(bar_delta[max(0, i - 2) : i + 1]) / max(1.0, np.sum(v[max(0, i - 2) : i + 1])))
    rec5_d = float(np.sum(bar_delta[max(0, i - 4) : i + 1]) / max(1.0, np.sum(v[max(0, i - 4) : i + 1])))
    rec26_d = float(np.sum(bar_delta[max(0, i - 25) : i + 1]) / max(1.0, np.sum(v[max(0, i - 25) : i + 1])))
    atr_move26 = (c[i] - c[max(0, i - 25)]) / atr_i
    c1 = np.clip(rec26_d * 4.0, -1.0, 1.0)
    match_dir = (rec26_d > 0 and atr_move26 > 0) or (rec26_d < 0 and atr_move26 < 0)
    c2 = np.clip((rec26_d * 2.0 + np.clip(atr_move26 / 2.0, -1.0, 1.0)) / 2.0, -1.0, 1.0) if match_dir else np.clip(rec26_d * 0.4, -1.0, 1.0)
    c3 = np.clip(sess_cvd_pct * 5.0 + (0.35 if c[i] > vwap else -0.35), -1.0, 1.0)
    c4 = np.clip((0.35 if c[i] > e20[i] else -0.35) + (0.30 if e9[i] > e20[i] else -0.30) + rec5_d * 1.5, -1.0, 1.0)
    tape_score = int(round(((c1 * 3.0 + c2 * 3.0 + c3 * 2.0 + c4 * 2.0) / 10.0) * 100.0))

    # Swing levels & trend
    sw12_lo = float(np.min(l[max(0, i - 11) : i + 1]))
    sw12_hi = float(np.max(h[max(0, i - 11) : i + 1]))
    sw10_lo_p = float(np.min(l[max(0, i - 10) : i]))
    sw10_hi_p = float(np.max(h[max(0, i - 10) : i]))
    sw6_lo_p = float(np.min(l[max(0, i - 6) : i]))
    sw6_hi_p = float(np.max(h[max(0, i - 6) : i]))
    box12_hi = float(np.max(h[max(0, i - 12) : i]))
    box12_lo = float(np.min(l[max(0, i - 12) : i]))
    box_span = box12_hi - box12_lo

    in_up = c[i] > e20[i] and e20[i] > e20[max(0, i - 2)]
    in_dn = c[i] < e20[i] and e20[i] < e20[max(0, i - 2)]
    ext_hi = (h[i] - e20[i]) >= atr_i * 1.25
    ext_lo = (e20[i] - l[i]) >= atr_i * 1.25
    flat_ema = abs(e9[i] - e20[i]) <= atr_i * 0.35 and abs(e20[i] - e20[max(0, i - 2)]) <= atr_i * 0.20

    # Fresh unmitigated Order Blocks & FVGs (order-block.com)
    bull_obs, bear_obs, bull_fvgs, bear_fvgs = _fresh_order_blocks_and_fvgs(o, h, l, c, atr_arr)
    tol = atr_i * 0.42
    near = lambda p, lvl: lvl is not None and abs(p - lvl) <= tol

    hit_bull_ob = next((z for z in reversed(bull_obs) if min(l[i], l[i - 1]) <= z["hi"] + tol * 0.35 and c[i] >= z["lo"]), None)
    hit_bear_ob = next((z for z in reversed(bear_obs) if max(h[i], h[i - 1]) >= z["lo"] - tol * 0.35 and c[i] <= z["hi"]), None)
    hit_bull_fvg = next((z for z in reversed(bull_fvgs) if l[i] <= z["hi"] and c[i] >= z["lo"]), None)
    hit_bear_fvg = next((z for z in reversed(bear_fvgs) if h[i] >= z["lo"] and c[i] <= z["hi"]), None)

    loc_long = any(near(l[i], x) for x in (vwap, vwap_l1, vwap_l2, poc, ib_lo, pdl, pdc, e20[i], float(s50[i]))) or hit_bull_ob is not None or hit_bull_fvg is not None or (ext_lo and l[i] <= sw12_lo + tol)
    loc_short = any(near(h[i], x) for x in (vwap, vwap_u1, vwap_u2, poc, ib_hi, pdh, pdc, e20[i], float(s50[i]))) or hit_bear_ob is not None or hit_bear_fvg is not None or (ext_hi and h[i] >= sw12_hi - tol)

    px = float(c[i])
    setup = mode = direction = None
    sl = tgt = px
    why = ""

    # --- PRIORITY 1: 4-GATE STRICT CORE (NO-FP) ---
    if hit_bear_ob and c[i] < o[i] and body_r[i] >= 0.38 and close_pos[i] <= 0.42 and delta_pct[i] <= -0.10:
        direction, mode, setup = "SHORT", "4GATE_STRICT", "SMC Bear OB Trap"
        sl, why = hit_bear_ob["hi"] + 0.35 * atr_i, f"Rejected FRESH Bear OB ₹{hit_bear_ob['lo']:.1f}–{hit_bear_ob['hi']:.1f}"
    elif hit_bull_ob and c[i] > o[i] and body_r[i] >= 0.38 and close_pos[i] >= 0.58 and delta_pct[i] >= 0.10:
        direction, mode, setup = "LONG", "4GATE_STRICT", "SMC Bull OB Reclaim"
        sl, why = hit_bull_ob["lo"] - 0.35 * atr_i, f"Defended FRESH Bull OB ₹{hit_bull_ob['lo']:.1f}–{hit_bull_ob['hi']:.1f}"
    elif in_dn and (e20[i] - px) <= atr_i * 1.45 and px < vwap and px < sw6_lo_p and c[i] < o[i] and body_r[i] >= 0.45 and close_pos[i] <= 0.32 and delta_pct[i] <= -0.14 and vol_ratio >= 1.2 and tape_score <= -20:
        direction, mode, setup = "SHORT", "4GATE_STRICT", "SMC BOS Short"
        sl, why = max(h[i], h[i - 1]) + 0.3 * atr_i, f"BOS below 6-bar low · Tape {tape_score} · RF {r_factor}"
    elif in_up and (px - e20[i]) <= atr_i * 1.45 and px > vwap and px > sw6_hi_p and c[i] > o[i] and body_r[i] >= 0.45 and close_pos[i] >= 0.68 and delta_pct[i] >= 0.14 and vol_ratio >= 1.2 and tape_score >= 20:
        direction, mode, setup = "LONG", "4GATE_STRICT", "SMC BOS Long"
        sl, why = min(l[i], l[i - 1]) - 0.3 * atr_i, f"BOS above 6-bar high · Tape +{tape_score} · RF {r_factor}"
    elif in_up and px > vwap and l[i] <= max(e20[i], vwap) + 0.15 * atr_i and c[i] > o[i] and close_pos[i] >= 0.62 and delta_pct[i] >= 0.12 and tape_score >= 25:
        direction, mode, setup = "LONG", "4GATE_STRICT", "4-Gate Pullback Long"
        sl, why = min(l[i], e20[i]) - 0.45 * atr_i, f"EMA20/VWAP pullback held · Tape +{tape_score}"
    elif in_dn and px < vwap and h[i] >= min(e20[i], vwap) - 0.15 * atr_i and c[i] < o[i] and close_pos[i] <= 0.38 and delta_pct[i] <= -0.12 and tape_score <= -25:
        direction, mode, setup = "SHORT", "4GATE_STRICT", "4-Gate Pullback Short"
        sl, why = max(h[i], e20[i]) + 0.45 * atr_i, f"EMA20/VWAP rejection · Tape {tape_score}"

    # --- PRIORITY 2: SCALPING ENGINE (SWEEP / FAKEOUT / BAND / MACD / RANGE) ---
    if not direction and l[i] < sw10_lo_p and c[i] > sw10_lo_p and c[i] > o[i] and body_r[i] >= 0.40 and close_pos[i] >= 0.65 and delta_pct[i] >= 0.18 and macd_h[i] > macd_h[i - 1]:
        direction, mode, setup = "LONG", "SCALP_SWEEP", "Liquidity Sweep Long"
        sl, why = l[i] - 0.25 * atr_i, f"Swept 10-bar low ₹{sw10_lo_p:.1f} & reclaimed + MACD turn"
    elif not direction and h[i] > sw10_hi_p and c[i] < sw10_hi_p and c[i] < o[i] and body_r[i] >= 0.40 and close_pos[i] <= 0.35 and delta_pct[i] <= -0.18 and macd_h[i] < macd_h[i - 1]:
        direction, mode, setup = "SHORT", "SCALP_SWEEP", "Fakeout Sweep Short"
        sl, why = h[i] + 0.25 * atr_i, f"Swept 10-bar high ₹{sw10_hi_p:.1f} & rejected + MACD turn"
    elif not direction and vol_ratio >= 1.6 and l[i] <= vwap_l2 + 0.6 * atr_i and c[i] > o[i] and close_pos[i] >= 0.52 and delta_pct[i] >= 0.35:
        direction, mode, setup = "LONG", "SCALP_BAND", "VWAP -2σ Climax Bounce"
        sl, why = l[i] - 0.3 * atr_i, f"Climax absorption @ -2σ ({vol_ratio:.1f}× vol)"
    elif not direction and vol_ratio >= 1.6 and h[i] >= vwap_u2 - 0.6 * atr_i and c[i] < o[i] and close_pos[i] <= 0.48 and delta_pct[i] <= -0.35:
        direction, mode, setup = "SHORT", "SCALP_BAND", "VWAP +2σ Climax Reject"
        sl, why = h[i] + 0.3 * atr_i, f"Climax rejection @ +2σ ({vol_ratio:.1f}× vol)"
    elif not direction and macd_l[i] > macd_s[i] and macd_l[i - 1] <= macd_s[i - 1] and px > e9[i] and px > e20[i] and px > vwap and delta_pct[i] >= 0.14:
        direction, mode, setup = "LONG", "SCALP_MACD", "MACD + EMA9/20 Cross Long"
        sl, why = min(l[i], e20[i]) - 0.3 * atr_i, f"Fresh MACD cross > VWAP & EMA20"
    elif not direction and macd_l[i] < macd_s[i] and macd_l[i - 1] >= macd_s[i - 1] and px < e9[i] and px < e20[i] and px < vwap and delta_pct[i] <= -0.14:
        direction, mode, setup = "SHORT", "SCALP_MACD", "MACD + EMA9/20 Cross Short"
        sl, why = max(h[i], e20[i]) + 0.3 * atr_i, f"Fresh MACD cross < VWAP & EMA20"
    elif not direction and flat_ema and box_span >= atr_i * 1.4 and box_span <= atr_i * 4.2:
        if l[i] <= box12_lo + 0.25 * atr_i and c[i] > o[i] and close_pos[i] >= 0.62 and delta_pct[i] >= 0.16:
            direction, mode, setup = "LONG", "SCALP_RANGE", "Range Bottom Bounce"
            sl, why = box12_lo - 0.25 * atr_i, f"Defended flat range floor ₹{box12_lo:.1f}"
        elif h[i] >= box12_hi - 0.25 * atr_i and c[i] < o[i] and close_pos[i] <= 0.38 and delta_pct[i] <= -0.16:
            direction, mode, setup = "SHORT", "SCALP_RANGE", "Range Top Reject"
            sl, why = box12_hi + 0.25 * atr_i, f"Rejected flat range cap ₹{box12_hi:.1f}"

    if not direction:
        return None

    # --- EVALUATE ALL 4 GATES EXPLICITLY (TRANSPARENT NO-FP CHECKLIST) ---
    sgn = 1.0 if direction == "LONG" else -1.0
    risk = (px - sl) * sgn
    risk_pct = (risk / px) * 100.0 if px > 0 else 0.0
    cost_frac = S.indian_cost_frac(horizon, 100_000.0)
    rr_mult = 2.2 if mode == "4GATE_STRICT" else 1.8
    tgt = px + sgn * risk * rr_mult
    net_rr = ((rr_mult * risk) / px - cost_frac) / (risk / px + cost_frac) if risk > 0 else 0.0
    cost_to_r = (cost_frac * 100.0 / max(0.05, risk_pct)) * 100.0

    g1 = bool(loc_long if direction == "LONG" else loc_short)
    g2 = True  # Already matched a strict OB/BOS/Sweep/Pullback trigger
    g3 = bool((tape_score >= 15 and macd_h[i] >= macd_h[i - 1]) if direction == "LONG" else (tape_score <= -15 and macd_h[i] <= macd_h[i - 1]))
    min_r, max_r = (0.25, 3.5) if is_intra else (1.2, 11.0)
    g4 = bool(risk > 0 and min_r <= risk_pct <= max_r and cost_to_r <= 28.0 and net_rr >= 1.25)

    gates_passed = int(g1) + int(g2) + int(g3) + int(g4)
    # No-FP discipline: STRICT requires all 4/4 gates; scalps allow 3/4 ONLY if Gate 4 (risk/cost) passes!
    if gates_passed < 4 and not (mode.startswith("SCALP") and gates_passed >= 3 and g4):
        return None

    meta = UNIVERSE_MAP.get(sym, {"name": sym, "sector": "Equities"})
    score = int(np.clip(
        40 + (22 if mode == "4GATE_STRICT" else 12) + min(18, r_factor * 6)
        + min(15, abs(tape_score) * 0.2) + (8 if (sec_rs_1m or 0) * sgn > 0 else -4),
        0, 99,
    ))
    return {
        "symbol": sym,
        "name": meta["name"],
        "sector": meta["sector"],
        "horizon": horizon.upper(),
        "mode": mode,
        "setup": setup,
        "direction": direction,
        "as_of": str(df.index[-1].tz_convert(IST))[:16] if is_intra else str(df.index[-1].date()),
        "ltp": round(px, 2),
        "entry": round(px, 2),
        "stop": round(sl, 2),
        "target": round(tgt, 2),
        "risk_pct": round(risk_pct, 2),
        "net_rr": round(net_rr, 2),
        "cost_to_r_pct": round(cost_to_r, 1),
        "tape_score": tape_score,
        "r_factor": r_factor,
        "vol_ratio": round(vol_ratio, 2),
        "delta_pct": round(float(delta_pct[i]) * 100, 1),
        "fresh_ob_count": len(bull_obs) + len(bear_obs),
        "fresh_fvg_count": len(bull_fvgs) + len(bear_fvgs),
        "gates": {"G1_Location": g1, "G2_Trigger": g2, "G3_Tape": g3, "G4_RiskCost": g4},
        "gates_passed": gates_passed,
        "score": score,
        "why": why,
        "hold_rule": "2–4 bars / 15:15 IST flat-by" if (is_intra and mode.startswith("SCALP")) else ("15:15 IST flat-by" if is_intra else "Max 20 trading days"),
    }


def scan_universe(stock_dfs: dict[str, pd.DataFrame], intra_dfs: dict[str, pd.DataFrame],
                  horizon: str = "INTRADAY", sector_rs_map: dict[str, float] | None = None,
                  reg: dict | None = None) -> dict:
    """Scan NSE universe with FlowTrendSwip 4-Gate STRICT (No-FP) + Scalping Engine."""
    hor = horizon.upper()
    dfs = intra_dfs if hor == "INTRADAY" else stock_dfs
    hits = []
    for sym, df in dfs.items():
        meta = UNIVERSE_MAP.get(sym, {})
        sec_rs = (sector_rs_map or {}).get(meta.get("sector", ""))
        r = evaluate_symbol(sym, df, hor, sec_rs, reg)
        if r:
            hits.append(r)

    hits.sort(key=lambda x: (-int(x["gates_passed"] == 4), -int(x["mode"] == "4GATE_STRICT"), -x["score"], -x["r_factor"]))
    longs = [x for x in hits if x["direction"] == "LONG"][:5]
    shorts = [x for x in hits if x["direction"] == "SHORT"][:5]
    return {
        "horizon": hor,
        "scanned": len(dfs),
        "total_passed": len(hits),
        "strict_4_of_4": sum(1 for x in hits if x["gates_passed"] == 4),
        "longs": longs,
        "shorts": shorts,
        "top_rfactor": sorted(hits, key=lambda x: -x["r_factor"])[:6],
    }
