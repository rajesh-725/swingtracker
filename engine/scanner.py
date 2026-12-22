"""Daily Swing + Intraday Scanner, Smart Money Displacement Flow, Sector Horizon Map,
3 Entry Precision methods, and Failed-Setup Filters.
Synthesizes market-lab (sectors/SMC/features) + day-trader-skill (closed-bar ORB/exit/two-stage scan)."""
import numpy as np
import pandas as pd

from . import agents as AG
from . import correlations as CO
from . import regime as RG
from . import smc as SMC
from . import structure as S
from .universe import SECTORS, UNIVERSE, UNIVERSE_MAP


def _entry_options(direction: str, entry: float, stop: float, tgt2: float, pb: float, ret: float) -> list[dict]:
    sgn = 1.0 if direction == "LONG" else -1.0
    def rr(e):
        r = max(0.01, (e - stop) * sgn)
        return round(((tgt2 - e) * sgn) / r, 2)
    return [
        {"method": "PULLBACK", "label": "Pullback", "price": round(pb, 2), "rr": rr(pb), "pros": "Tighter stop & highest R:R at value (EMA20/VWAP/OB).", "note": "Limit near value zone; cancel if close breaks stop."},
        {"method": "RETEST", "label": "Breakout Retest", "price": round(ret, 2), "rr": rr(ret), "pros": "Confirms flipped level held (fewer fakeouts).", "note": "Wait for low-volume rejection wick on retest."},
        {"method": "CONFIRM", "label": "Confirmation", "price": round(entry, 2), "rr": rr(entry), "pros": "Highest fill rate on true momentum expansion.", "note": "Closed bar trigger; respect anti-chase ATR cap."},
    ]


def evaluate_swing(stock: dict, df: pd.DataFrame, nifty_roc63: float | None, reg: dict,
                   sec_rs3m: float | None, macro_tag: str, macro_note: str) -> tuple[list[dict], int]:
    if df is None or len(df) < 60:
        return [], 0
    o, h, l, c, v = (df[k].to_numpy(dtype=float) for k in ("open", "high", "low", "close", "volume"))
    e10, e20 = S.ema(c, 10), S.ema(c, 20)
    s50, s100, s200 = S.sma(c, 50), S.sma(c, 100), S.sma(c, 200)
    a = S.atr(h, l, c, 14)
    r2, r14 = S.rsi(c, 2), S.rsi(c, 14)
    adxv, pdi, mdi = S.adx(h, l, c, 14)
    st_d, st_l = S.supertrend(h, l, c, 10, 3.0)
    m_line = S.ema(c, 12) - S.ema(c, 26)
    m_sig = S.ema(m_line, 9)
    sma20 = pd.Series(c).rolling(20).mean().to_numpy()
    sd20 = pd.Series(c).rolling(20).std().to_numpy()
    bbu = sma20 + 2 * sd20
    bbw = 4 * sd20 / np.maximum(sma20, 1e-9)
    bbw_min = pd.Series(bbw).rolling(min(120, len(c) - 1)).min().to_numpy()

    i = len(c) - 1
    px, prev_c = float(c[i]), float(c[i - 1])
    atr_i = float(a[i]) if a[i] > 0 else px * 0.015
    m50 = float(s50[i]) if np.isfinite(s50[i]) else float(e20[i])
    m200 = float(s200[i]) if np.isfinite(s200[i]) else m50
    hh20 = float(np.max(h[max(0, i - 20):i]))
    hh55 = float(np.max(h[max(0, i - 55):i]))
    hh252 = float(np.max(h[max(0, i - 252):i]))
    ll10 = float(np.min(l[max(0, i - 10):i]))
    ll20 = float(np.min(l[max(0, i - 20):i]))
    vavg = float(np.mean(v[max(0, i - 50):i])) or max(1.0, v[i])
    vol_x = float(v[i] / vavg)
    turn_cr = float(px * v[i] / 1e7)
    roc63 = float((px / c[i - 63] - 1) * 100) if i > 63 and c[i - 63] > 0 else 0.0
    rs63 = round(roc63 - nifty_roc63, 1) if nifty_roc63 is not None else None
    chg1d = round((px / prev_c - 1) * 100, 2) if prev_c > 0 else 0.0

    uptrend = px > m200 and m50 > m200 and e20[i] >= m50 * 0.985
    downtrend = px < m200 and m50 < m200 and e20[i] <= m50 * 1.015
    wyck = RG.wyckoff_phase(c)
    smc_r = SMC.read(df, 2, False)

    rng = max(0.01, float(h[i] - l[i]))
    up_wick = (float(h[i]) - max(float(o[i]), px)) / rng * 100.0
    dn_wick = (min(float(o[i]), px) - float(l[i])) / rng * 100.0

    cands = []
    if px > hh20 and uptrend:
        cands.append(("LONG", "20-Day Breakout", "BREAKOUT", min(e20[i], px - 1.8 * atr_i), f"Closed > 20d high ₹{hh20:.1f} ({vol_x:.1f}× vol)", max(e20[i], hh20 - 0.35 * atr_i), hh20))
    if px > hh55 and px > m50:
        cands.append(("LONG", "55-Day Turtle", "BREAKOUT", px - 2.2 * atr_i, f"Closed > 55d high ₹{hh55:.1f} ({vol_x:.1f}× vol)", hh55 - 0.4 * atr_i, hh55))
    if i >= 11:
        r10h, r10l = float(np.max(h[i - 10:i])), float(np.min(l[i - 10:i]))
        if px >= 0.90 * hh252 and (r10h - r10l) < 3.6 * atr_i and px > r10h and uptrend:
            cands.append(("LONG", "VCP Tightening Break", "BREAKOUT", r10l - 0.25 * atr_i, f"Tight 10d base broke > ₹{r10h:.1f} near 52W high", (r10h + r10l) / 2, r10h))
    if l[i] <= e20[i] * 1.008 and px > e20[i] and px > o[i] and uptrend:
        cands.append(("LONG", "Pullback to 20 EMA", "TREND", min(l[i], l[i - 1]) - 0.4 * atr_i, f"Bullish close reclaiming 20 EMA ₹{e20[i]:.1f}", e20[i], (l[i] + px) / 2))
    if l[i] <= m50 * 1.012 and px > m50 and px > o[i] and px > m200:
        cands.append(("LONG", "Pullback to 50 SMA", "TREND", min(l[i], m50) - 0.5 * atr_i, f"Defended 50 SMA ₹{m50:.1f} in uptrend", m50, m50 * 1.003))
    if i >= 8:
        prev_rng = h[i - 1] - l[i - 1]
        min7 = float(np.min(h[i - 7:i] - l[i - 7:i]))
        inside = h[i - 1] < h[i - 2] and l[i - 1] > l[i - 2]
        if (prev_rng <= min7 * 1.001 or inside) and px > h[i - 1] and uptrend:
            lbl = "NR7 Expansion" if prev_rng <= min7 * 1.001 else "Inside-Day Break"
            cands.append(("LONG", lbl, "BREAKOUT", l[i - 1] - 0.3 * atr_i, f"Broke prior {lbl.split()[0]} high ₹{h[i - 1]:.1f}", (h[i - 1] + l[i - 1]) / 2, h[i - 1]))
    if np.isfinite(bbw[i]) and np.isfinite(bbw_min[i]) and bbw[i] <= bbw_min[i] * 1.25 and px > bbu[i] and px > m50:
        cands.append(("LONG", "Volatility Squeeze", "BREAKOUT", e20[i] - 0.3 * atr_i, f"BB expansion > ₹{bbu[i]:.1f} from 120d low width", e20[i], bbu[i] * 0.995))
    if st_d[i] > 0 and st_d[i - 1] < 0 and px > m200:
        cands.append(("LONG", "Supertrend Flip", "TREND", min(st_l[i], px - 1.8 * atr_i), f"Supertrend(10,3) flipped bullish @ ₹{st_l[i]:.1f}", e20[i], st_l[i] + 0.5 * atr_i))
    if rs63 is not None and rs63 > 10 and uptrend and px > e10[i] and prev_c <= e10[i - 1] * 1.005:
        cands.append(("LONG", "RS Leader Dip-Buy", "TREND", ll10 - 0.3 * atr_i, f"Leader reclaimed 10 EMA (RS63 +{rs63}%)", e10[i], e10[i] * 1.002))
    if m_line[i] > m_sig[i] and m_line[i - 1] <= m_sig[i - 1] and m_line[i] > 0 and uptrend:
        cands.append(("LONG", "MACD > 0 Cross", "TREND", px - 2.0 * atr_i, "MACD crossed above signal above zero line", e20[i], px - 0.3 * atr_i))
    if r2[i] < 12 and px > m200 and px < e20[i]:
        cands.append(("LONG", "RSI(2) Dip", "MR", px - 2.2 * atr_i, f"Oversold pullback RSI(2)={r2[i]:.1f} > 200-DMA", px - 0.25 * atr_i, l[i] + 0.3 * rng))
    if dn_wick >= 50 and up_wick <= 22 and l[i] <= e20[i] * 1.015 and px > m200:
        cands.append(("LONG", "Hammer @ EMA20", "TREND", min(l[i], l[i - 1]) - 0.3 * atr_i, "Buyer tail absorption near rising 20 EMA", (l[i] + px) / 2, e20[i]))
    if smc_r:
        bull_ob = next((z for z in smc_r["order_blocks"] if z["dir"] == 1 and px >= z["lo"] * 0.985 and l[i] <= z["hi"] * 1.015), None)
        if bull_ob and px > o[i] and px > m200:
            cands.append(("LONG", "SMC Bull OB Retest", "SMC", bull_ob["lo"] - 0.35 * atr_i, f"Rejected Bull OB ₹{bull_ob['lo']}–{bull_ob['hi']}", (bull_ob["lo"] + bull_ob["hi"]) / 2, bull_ob["hi"]))
    if px < ll20 and downtrend:
        cands.append(("SHORT", "20d Breakdown (F&O)", "BREAKOUT", max(e20[i], px + 1.8 * atr_i), f"Closed < 20d low ₹{ll20:.1f} ({vol_x:.1f}× vol)", min(e20[i], ll20 + 0.35 * atr_i), ll20))
    elif h[i] >= e20[i] * 0.992 and px < e20[i] and px < o[i] and downtrend:
        cands.append(("SHORT", "EMA20 Reject (F&O)", "TREND", max(h[i], h[i - 1]) + 0.4 * atr_i, f"Rejected falling 20 EMA ₹{e20[i]:.1f}", e20[i], (h[i] + px) / 2))

    cost = S.indian_cost_frac("SWING")
    out, supp = [], 0
    for d, strat, kind, sl, trig, pb, ret in cands:
        sgn = 1.0 if d == "LONG" else -1.0
        risk = (px - sl) * sgn
        if risk <= 0 or risk / px > 0.14 or risk / px < 0.004:
            supp += 1
            continue
        t1, t2, t3 = px + sgn * 1.5 * risk, px + sgn * 2.0 * risk, px + sgn * 3.0 * risk
        net_rr = ((2.0 * risk) / px - cost) / (risk / px + cost)
        warns = []
        ext_atr = ((px - e20[i]) * sgn) / max(atr_i, 0.01)
        if ext_atr > 2.2: warns.append(f"Extended {ext_atr:.1f}× ATR from EMA20")
        if d == "LONG" and up_wick > 42 and kind != "MR": warns.append(f"Upper-wick supply {up_wick:.0f}%")
        if turn_cr < 15: warns.append(f"Low turnover ₹{turn_cr:.0f} Cr")
        if d == "LONG" and reg["regime"] == "TREND_DOWN": warns.append("Counter-regime (Nifty TREND_DOWN)")
        if d == "LONG" and reg["regime"] == "HIGH_VOL_REVERSAL" and kind == "BREAKOUT": warns.append("Breakout blocked in HIGH_VOL")
        if macro_tag == "CONTRADICTS": warns.append(f"Macro headwind: {macro_note}")

        comps = [
            ("Trend/ADX", 20, 0.85 if ((d == "LONG" and uptrend) or (d == "SHORT" and downtrend)) else 0.25 if (d == "LONG" and px > m200) else -0.4, f"ADX {adxv[i]:.1f} · {wyck}"),
            ("RS vs Nifty", 20, 0.0 if rs63 is None else max(-1, min(1, (rs63 if d == "LONG" else -rs63) / 15)), f"{rs63:+.1f}%" if rs63 is not None else "n/a"),
            ("Volume", 15, 0.9 if vol_x >= 1.5 else 0.45 if vol_x >= 1.1 else 0.0 if vol_x >= 0.8 else -0.45, f"{vol_x:.2f}× 50d avg"),
            ("SMC Bias", 15, 0.8 if smc_r and ((d == "LONG" and smc_r["bias"] == "BULL") or (d == "SHORT" and smc_r["bias"] == "BEAR")) else 0.1 if (not smc_r or smc_r["bias"] == "NEUTRAL") else -0.5, smc_r["bias"] if smc_r else "N/A"),
            ("Sector RS", 10, 0.0 if sec_rs3m is None else max(-1, min(1, (sec_rs3m if d == "LONG" else -sec_rs3m) / 8)), f"{sec_rs3m:+.1f}%" if sec_rs3m is not None else "n/a"),
            ("Macro", 10, 0.65 if macro_tag == "SUPPORTS" else -0.6 if macro_tag == "CONTRADICTS" else 0.0, macro_note),
            ("Liquidity", 10, 0.7 if turn_cr >= 100 else 0.35 if turn_cr >= 25 else -0.4, f"₹{turn_cr:.0f} Cr"),
        ]
        score = round(sum(wt * sc for _, wt, sc, _ in comps))
        agree = sum(1 for _, _, sc, _ in comps if sc > 0.15)

        g_loc = (px > m200 or kind == "SMC") if d == "LONG" else (px < m200)
        g_trig = True if kind == "MR" else vol_x >= 0.8
        g_trap = ext_atr <= 2.5 and turn_cr >= 15 and not (d == "LONG" and reg["regime"] == "HIGH_VOL_REVERSAL" and kind == "BREAKOUT")
        g_conf = score >= 20 and agree >= 3 and net_rr >= 1.35

        if not (g_loc and g_trig and g_trap and g_conf):
            supp += 1
            continue

        out.append({
            "id": f"{stock['symbol']}|SWING|{strat}|{df.index[-1].date()}",
            "symbol": stock["symbol"],
            "name": stock["name"],
            "sector": stock["sector"],
            "tier": stock["tier"],
            "horizon": "SWING",
            "direction": d,
            "strategy": strat,
            "kind": kind,
            "as_of": str(df.index[-1].date()),
            "ltp": round(px, 2),
            "chg1d": chg1d,
            "entry": round(px, 2),
            "stop": round(sl, 2),
            "t1": round(t1, 2),
            "t2": round(t2, 2),
            "t3": round(t3, 2),
            "risk_pct": round(risk / px * 100, 2),
            "net_rr": round(net_rr, 2),
            "cost_pct": round(cost * 100, 3),
            "score": score,
            "agree": agree,
            "vol_x": round(vol_x, 2),
            "rs63": rs63,
            "turnover_cr": round(turn_cr, 1),
            "atr_pct": round(atr_i / px * 100, 2),
            "wyckoff": wyck,
            "trigger_note": trig,
            "warnings": warns,
            "macro_tag": macro_tag,
            "macro_note": macro_note,
            "components": [{"label": lbl, "weight": wt, "score": round(sc, 2), "detail": det} for lbl, wt, sc, det in comps],
            "entries": _entry_options(d, px, sl, t2, pb, ret),
            "smc_bias": smc_r["bias"] if smc_r else "NEUTRAL",
            "gates": {"location": g_loc, "trigger": g_trig, "trap": g_trap, "confluence": g_conf},
        })

    best_l = max((x for x in out if x["direction"] == "LONG"), key=lambda x: x["score"], default=None)
    best_s = max((x for x in out if x["direction"] == "SHORT"), key=lambda x: x["score"], default=None)
    return [x for x in (best_l, best_s) if x], supp


def evaluate_intraday(stock: dict, df5: pd.DataFrame, reg: dict) -> dict | None:
    if df5 is None or len(df5) < 35:
        return None
    # Drop trailing zero-volume Yahoo closing ticks
    while len(df5) > 20 and df5["volume"].iloc[-1] == 0:
        df5 = df5.iloc[:-1]
    smc_r = SMC.read(df5, 2, True)
    if not smc_r:
        return None
    liq = smc_r["liquidity"]
    vwap = liq.get("vwap") or float(df5["close"].iloc[-1])
    c = df5["close"].to_numpy(dtype=float)
    o = df5["open"].to_numpy(dtype=float)
    h = df5["high"].to_numpy(dtype=float)
    l = df5["low"].to_numpy(dtype=float)
    v = df5["volume"].to_numpy(dtype=float)
    a = float(S.atr(h, l, c, 14)[-1]) or c[-1] * 0.004
    vol_avg = float(np.mean(v[-21:-1])) or max(1.0, v[-1])
    vol_x = float(v[-1] / vol_avg)
    px, prev_c = float(c[-1]), float(c[-2])
    d = strat = trig = None
    sl = pb = ret = px

    or_hi, or_lo = liq.get("or_hi"), liq.get("or_lo")
    if or_hi and or_lo:
        or_mid = (or_hi + or_lo) / 2
        if px > or_hi and prev_c <= or_hi * 1.002 and px > vwap:
            d, strat, sl = "LONG", "ORB 15m Breakout", min(or_mid, px - 1.2 * a)
            trig, pb, ret = f"Closed > ORH ₹{or_hi:.1f} above VWAP ({vol_x:.1f}× vol)", or_mid, or_hi
        elif px < or_lo and prev_c >= or_lo * 0.998 and px < vwap:
            d, strat, sl = "SHORT", "ORB 15m Breakdown", max(or_mid, px + 1.2 * a)
            trig, pb, ret = f"Closed < ORL ₹{or_lo:.1f} below VWAP ({vol_x:.1f}× vol)", or_mid, or_lo
    if not d and liq.get("pdl") and l[-1] < liq["pdl"] and px > liq["pdl"] and px > o[-1]:
        d, strat, sl = "LONG", "PDL Sweep Reclaim", l[-1] - 0.4 * a
        trig, pb, ret = f"Swept PDL ₹{liq['pdl']:.1f} & reclaimed", liq["pdl"], liq["pdl"] * 1.001
    elif not d and liq.get("pdh") and h[-1] > liq["pdh"] and px < liq["pdh"] and px < o[-1]:
        d, strat, sl = "SHORT", "PDH Sweep Reject", h[-1] + 0.4 * a
        trig, pb, ret = f"Swept PDH ₹{liq['pdh']:.1f} & rejected", liq["pdh"], liq["pdh"] * 0.999
    elif not d and l[-1] <= vwap * 1.0015 and px > vwap and px > o[-1]:
        d, strat, sl = "LONG", "VWAP Pullback Bounce", min(l[-1], vwap) - 0.6 * a
        trig, pb, ret = f"Defended VWAP ₹{vwap:.1f} ({vol_x:.1f}× vol)", vwap, vwap * 1.001
    elif not d and h[-1] >= vwap * 0.9985 and px < vwap and px < o[-1]:
        d, strat, sl = "SHORT", "VWAP Reject Short", max(h[-1], vwap) + 0.6 * a
        trig, pb, ret = f"Rejected VWAP ₹{vwap:.1f} ({vol_x:.1f}× vol)", vwap, vwap * 0.999
    if not d:
        return None
    sgn = 1.0 if d == "LONG" else -1.0
    risk = (px - sl) * sgn
    if risk <= 0 or risk / px < 0.0015 or risk / px > 0.03:
        return None
    cost = S.indian_cost_frac("INTRADAY")
    net_rr = ((2.0 * risk) / px - cost) / (risk / px + cost)
    score = int(max(0, min(95, (25 if vol_x >= 1.4 else 15 if vol_x >= 1.0 else 5) + (25 if smc_r["bias"] == ("BULL" if d == "LONG" else "BEAR") else 5) + (20 if net_rr >= 1.4 else 5) + (15 if "Sweep" in strat else 10))))
    if score < 35:
        return None
    t2 = px + sgn * 2.0 * risk
    pdc = liq.get("pdc") or prev_c
    return {
        "id": f"{stock['symbol']}|INTRADAY|{strat}|{df5.index[-1]}",
        "symbol": stock["symbol"], "name": stock["name"], "sector": stock["sector"], "tier": stock["tier"],
        "horizon": "INTRADAY", "direction": d, "strategy": strat, "kind": "ORB" if "ORB" in strat else "SWEEP" if "Sweep" in strat else "TREND",
        "as_of": str(df5.index[-1].tz_convert("Asia/Kolkata"))[:16],
        "ltp": round(px, 2), "chg1d": round((px / pdc - 1) * 100, 2) if pdc else 0,
        "entry": round(px, 2), "stop": round(sl, 2), "t1": round(px + sgn * 1.5 * risk, 2), "t2": round(t2, 2), "t3": round(px + sgn * 3.0 * risk, 2),
        "risk_pct": round(risk / px * 100, 2), "net_rr": round(net_rr, 2), "cost_pct": round(cost * 100, 3),
        "score": score, "agree": max(2, min(7, round(score / 14))), "vol_x": round(vol_x, 2), "rs63": None,
        "turnover_cr": round(px * v[-1] / 1e7, 1), "atr_pct": round(a / px * 100, 2), "wyckoff": "MARKUP" if d == "LONG" else "MARKDOWN",
        "trigger_note": trig, "warnings": [], "macro_tag": "NEUTRAL", "macro_note": "Intraday 5m structure",
        "entries": _entry_options(d, px, sl, t2, pb, ret), "smc_bias": smc_r["bias"],
    }


def build_scan_payload(stock_dfs: dict[str, pd.DataFrame], intra_dfs: dict[str, pd.DataFrame],
                       macro_dfs: dict[str, pd.DataFrame], sector_dfs: dict[str, pd.DataFrame],
                       data_status: str = "LIVE", use_live_catalysts: bool = True) -> dict:
    nifty_df = macro_dfs.get("nifty")
    vix_df = macro_dfs.get("vix")
    nifty_roc63 = float((nifty_df["close"].iloc[-1] / nifty_df["close"].iloc[-64] - 1) * 100) if nifty_df is not None and len(nifty_df) > 64 else None
    nifty_1d = float((nifty_df["close"].iloc[-1] / nifty_df["close"].iloc[-2] - 1) * 100) if nifty_df is not None and len(nifty_df) >= 2 else 0.0
    nifty_1w = float((nifty_df["close"].iloc[-1] / nifty_df["close"].iloc[-6] - 1) * 100) if nifty_df is not None and len(nifty_df) >= 6 else 0.0
    nifty_1m = float((nifty_df["close"].iloc[-1] / nifty_df["close"].iloc[-22] - 1) * 100) if nifty_df is not None and len(nifty_df) >= 22 else 0.0

    # Breadth & Smart Money Displacement points
    adv = dec = 0
    movers = []
    for st in UNIVERSE:
        df = stock_dfs.get(st["symbol"])
        if df is None or len(df) < 2:
            continue
        c = df["close"].to_numpy(dtype=float)
        o = df["open"].to_numpy(dtype=float)
        chg1d = round((c[-1] / c[-2] - 1) * 100, 2)
        chg_open = round((c[-1] / o[-1] - 1) * 100, 2) if o[-1] > 0 else chg1d
        chg1w = round((c[-1] / c[-6] - 1) * 100, 2) if len(c) >= 6 else chg1d
        chg1m = round((c[-1] / c[-22] - 1) * 100, 2) if len(c) >= 22 else chg1w
        chg3m = round((c[-1] / c[-64] - 1) * 100, 2) if len(c) >= 64 else chg1m
        rs63 = round(chg3m - nifty_roc63, 1) if nifty_roc63 is not None else 0.0
        vol_x = round(float(df["volume"].iloc[-1] / max(1.0, df["volume"].iloc[-21:-1].mean())), 2) if len(df) >= 21 else 1.0
        if chg1d >= 0: adv += 1
        else: dec += 1
        swept = ""
        if df["high"].iloc[-1] > df["high"].iloc[-2]: swept = "PDH swept"
        elif df["low"].iloc[-1] < df["low"].iloc[-2]: swept = "PDL swept"
        movers.append({
            "symbol": st["symbol"], "name": st["name"], "sector": st["sector"], "ltp": round(float(c[-1]), 2),
            "chg1d": chg1d, "chg_open": chg_open, "chg1w": chg1w, "chg1m": chg1m, "chg3m": chg3m,
            "rs63": rs63, "vol_x": vol_x, "swept": swept,
        })

    breadth_pct = (adv / max(1, adv + dec)) * 100.0
    reg = classify_reg = RG.classify_market(nifty_df, vix_df, breadth_pct)
    m_reads = CO.macro_readings(macro_dfs)

    # Sector Horizon Map (exact market-lab bubble horizon metrics + TradeFinder RRG phase!)
    sectors_out = []
    sec_rs_map = {}
    sec_phase_map = {}
    for sd in SECTORS:
        s_name = sd["name"]
        mem = [m for m in movers if m["sector"] == s_name]
        sdf = sector_dfs.get(s_name)
        def _mv(n, key):
            if sdf is not None and len(sdf) > n:
                return round(float((sdf["close"].iloc[-1] / sdf["close"].iloc[-1 - n] - 1) * 100), 2)
            return round(float(np.median([x[key] for x in mem])), 2) if mem else 0.0
        d1, w1, m1, m3 = _mv(1, "chg1d"), _mv(5, "chg1w"), _mv(21, "chg1m"), _mv(63, "chg3m")
        rs3m = round(m3 - nifty_roc63, 1) if nifty_roc63 is not None else 0.0
        sec_rs_map[s_name] = rs3m
        rot_phase = AG._sector_rotation_phase(m1, m3, nifty_1m, nifty_roc63 or 0.0)
        sec_phase_map[s_name] = rot_phase
        beating_n = sum(1 for x in mem if x["chg1d"] > nifty_1d)
        sectors_out.append({
            "name": s_name, "index": sd["index"], "group": sd["group"], "count": len(mem),
            "chg1d": d1, "chg1w": w1, "chg1m": m1, "chg3m": m3, "rs3m": rs3m,
            "rotation_phase": rot_phase,
            "vs_nifty_1d": round(d1 - nifty_1d, 2),
            "vs_nifty_1w": round(w1 - nifty_1w, 2),
            "vs_nifty_1m": round(m1 - nifty_1m, 2),
            "breadth": round(sum(1 for x in mem if x["chg1d"] > 0) / max(1, len(mem)) * 100),
            "beating": beating_n,
            "leaders": sorted(mem, key=lambda x: -x["chg1d"])[:4],
        })
    sectors_out.sort(key=lambda x: -x["vs_nifty_1d"])

    # Swing Signals
    all_sw, suppressed = [], 0
    for st in UNIVERSE:
        df = stock_dfs.get(st["symbol"])
        if df is None:
            continue
        m_tag, m_note = CO.sector_thesis(st["sector"], m_reads)
        sigs, sup = evaluate_swing(st, df, nifty_roc63, classify_reg, sec_rs_map.get(st["sector"]), m_tag, m_note)
        all_sw.extend(sigs)
        suppressed += sup

    # Intraday Signals — split LONG vs SHORT pools before 6-agent committee selection
    intra_long_cands, intra_short_cands = [], []
    for sym, df5 in intra_dfs.items():
        st = UNIVERSE_MAP.get(sym)
        if not st:
            continue
        sig = evaluate_intraday(st, df5, classify_reg)
        if not sig:
            continue
        if sig["direction"] == "LONG":
            intra_long_cands.append(sig)
        else:
            intra_short_cands.append(sig)

    # 17-Skill 6-Agent Conviction Desk:
    #   SWING    -> Top 5 BEST stocks/day ONLY (diversified max 2/sector)
    #   INTRADAY -> Top 5 LONG + Top 5 SHORT ONLY (never padded with weak calls)
    curated = AG.curate_desk(
        all_sw, intra_long_cands, intra_short_cands,
        stock_dfs, intra_dfs, classify_reg,
        fetch_live_catalysts=use_live_catalysts,
        nifty_df=nifty_df,
        sector_phases=sec_phase_map,
    )
    swing_top5 = curated["swing_top5"]
    intra_longs = curated["intraday_longs"]
    intra_shorts = curated["intraday_shorts"]
    intra_combined = intra_longs + intra_shorts

    # Nifty sparkline for Sector Map catalyst strip
    nifty_line = []
    if nifty_df is not None and len(nifty_df) >= 40:
        tail = nifty_df.tail(65)
        nifty_line = [{"date": str(t.date()), "close": round(float(v), 2)} for t, v in zip(tail.index, tail["close"])]

    return {
        "as_of": reg["as_of"],
        "method": "17_SKILL_MULTI_AGENT",
        "status": data_status,
        "scanned": len(stock_dfs),
        "adv": adv,
        "dec": dec,
        "suppressed": suppressed,
        "regime": reg,
        "nifty_perf": {"today": round(nifty_1d, 2), "w1": round(nifty_1w, 2), "m1": round(nifty_1m, 2), "m3": round(nifty_roc63 or 0, 2)},
        "nifty_line": nifty_line,
        "movers": sorted(movers, key=lambda x: -x["chg1d"]),
        "sectors": sectors_out,
        "macro": m_reads,
        "desk_meta": curated["desk_meta"],
        "swing_top5": swing_top5,
        "swing_longs": [s for s in swing_top5 if s["direction"] == "LONG"],
        "swing_shorts": [s for s in swing_top5 if s["direction"] == "SHORT"],
        "intraday_longs": intra_longs,
        "intraday_shorts": intra_shorts,
        "intraday": intra_combined,
    }
