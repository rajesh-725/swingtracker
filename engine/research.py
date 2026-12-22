"""Institutional 9-Section Indian Equity Research Note / IC Memo.
Combines market-lab/lab/research.py (NSE filings, combo bars, Wikipedia, macro drivers)
with Prompt 2 exact /100 weights, hard solvency veto, >=35/>=50 weight guards, and zero fabrication."""
import numpy as np
import pandas as pd

from . import market as M
from . import regime as RG
from . import structure as S
from .universe import MARGIN_NORM, SECTOR_PROFILES, UNIVERSE, UNIVERSE_MAP


def _lin10(val, a, b):
    if val is None or not np.isfinite(val):
        return None
    return round(max(0.0, min(10.0, (val - a) / (b - a) * 10.0)), 1)


def _ret(df: pd.DataFrame | None, days: int):
    if df is None or len(df) <= days:
        return None
    p0, p1 = float(df["close"].iloc[-1 - days]), float(df["close"].iloc[-1])
    return round((p1 / p0 - 1) * 100, 1) if p0 > 0 else None


def build_memo(symbol: str, stock_df: pd.DataFrame | None, nifty_df: pd.DataFrame | None,
               macro_reads: list[dict], all_dfs: dict[str, pd.DataFrame], fresh: bool = False) -> dict:
    sym = symbol.upper().replace(".NS", "").strip()
    meta = UNIVERSE_MAP.get(sym, {"symbol": sym, "name": sym, "sector": "Equities", "basic": "Equities", "tier": "FNO"})
    q = M.fetch_nse_quote(sym, fresh) or {}
    fin = M.fetch_nse_quarters(sym, fresh)
    bal = M.fetch_nse_balance(sym, fresh)
    name = q.get("name") or meta["name"]
    sector = meta["sector"]
    wiki = M.fetch_wiki(name)
    what, drivers = SECTOR_PROFILES.get(sector, (f"Listed Indian business in {sector}.", [("dxy", -1, "EM risk flows"), ("spx", 1, "global equity sentiment")]))
    is_fin = sector in ("Bank", "PSU Bank", "Fin Services")

    ltp = round(float(stock_df["close"].iloc[-1]), 2) if stock_df is not None and len(stock_df) else q.get("ltp")
    price_date = str(stock_df.index[-1].date()) if stock_df is not None and len(stock_df) else M.now_ist().date().isoformat()
    mcap_cr = q.get("mcap_cr")
    inc = [x["income_cr"] for x in fin if x["income_cr"] is not None]
    pat = [x["profit_cr"] for x in fin if x["profit_cr"] is not None]
    ttm_inc = round(sum(inc[-4:]), 1) if len(inc) >= 4 else None
    ttm_pat = round(sum(pat[-4:]), 1) if len(pat) >= 4 else None
    margin = round(ttm_pat / ttm_inc * 100, 1) if ttm_inc and ttm_pat is not None and ttm_inc > 0 else None
    norm = MARGIN_NORM.get(sector, 10)
    prof_q = sum(1 for p in pat if p > 0)

    # YoY growth across paired quarters
    by_m = {x["date"][:7]: x for x in fin}
    def _yoy(field):
        s_now = s_prev = 0.0
        pairs = 0
        for x in fin[-4:]:
            dt = pd.Timestamp(x["date"]) - pd.DateOffset(years=1)
            y = by_m.get(str(dt.date())[:7])
            if y and x[field] is not None and y[field] is not None:
                s_now += x[field]; s_prev += y[field]; pairs += 1
        return (round((s_now / s_prev - 1) * 100, 1), pairs) if (pairs and s_prev > 0) else (None, pairs)

    g_inc, _ = _yoy("income_cr")
    g_pat, n_pairs = _yoy("profit_cr")
    pe = q.get("pe") if (q.get("pe") or 0) > 0 else (round(mcap_cr / ttm_pat, 1) if mcap_cr and ttm_pat and ttm_pat > 0 else None)
    spe = q.get("sector_pe") if (q.get("sector_pe") or 0) > 0 else None

    # Technicals
    tech = {"uptrend": False, "wyckoff": "ACCUMULATION", "rs63": None, "from_high": None, "ret1y": None, "ret3m": None, "d20": None, "d50": None, "d200": None, "atr_pct": None}
    n3m = _ret(nifty_df, 63)
    if stock_df is not None and len(stock_df) >= 60:
        c = stock_df["close"].to_numpy(dtype=float)
        h = stock_df["high"].to_numpy(dtype=float)
        l = stock_df["low"].to_numpy(dtype=float)
        e20 = float(S.ema(c, 20)[-1])
        s50 = float(S.sma(c, 50)[-1])
        s200 = float(S.sma(c, 200)[-1]) if len(c) >= 200 and np.isfinite(S.sma(c, 200)[-1]) else s50
        hh252 = float(np.max(h[-252:]))
        r3m = _ret(stock_df, 63)
        tech = {
            "uptrend": bool(c[-1] > s200 and s50 > s200 and e20 >= s50 * 0.99),
            "wyckoff": RG.wyckoff_phase(c),
            "rs63": round(r3m - n3m, 1) if (r3m is not None and n3m is not None) else None,
            "from_high": round((c[-1] / hh252 - 1) * 100, 1) if hh252 > 0 else None,
            "ret1y": _ret(stock_df, 250),
            "ret3m": r3m,
            "d20": round((c[-1] / e20 - 1) * 100, 1),
            "d50": round((c[-1] / s50 - 1) * 100, 1),
            "d200": round((c[-1] / s200 - 1) * 100, 1),
            "atr_pct": round(float(S.atr(h, l, c, 14)[-1]) / c[-1] * 100, 2),
        }

    # Macro drivers
    mmap = {m["key"]: m for m in macro_reads}
    econ = []
    for fac, eff, why in drivers:
        mr = mmap.get(fac) or {}
        ch = mr.get("chg3m")
        push = "NEUTRAL"
        if ch is not None and eff != 0:
            thr = 1.5 if fac == "usdinr" else 3.0
            if abs(ch) >= thr:
                push = "TAILWIND" if eff * (1 if ch > 0 else -1) > 0 else "HEADWIND"
        econ.append({"factor": mr.get("label") or fac.upper(), "why": why, "chg3m": ch, "push": push})

    # Peers
    peers = []
    for p in [u for u in UNIVERSE if u["sector"] == sector and u["symbol"] != sym][:5]:
        pdf = all_dfs.get(p["symbol"])
        pq = M.fetch_nse_quote(p["symbol"], False) or {}
        pr3 = _ret(pdf, 63)
        peers.append({
            "symbol": p["symbol"], "name": p["name"][:24], "mcap_cr": pq.get("mcap_cr"),
            "pe": pq.get("pe"), "ret3m": pr3, "rs63": round(pr3 - n3m, 1) if (pr3 is not None and n3m is not None) else None,
        })

    # Weighted /100 Score (EXACT Prompt 2 weights: 20/20/15/15/20/10)
    size_s = _lin10(np.log10(max(mcap_cr, 1)), 2.5, 5.5) if mcap_cr else None
    cons_s = round(prof_q / len(pat) * 10, 1) if pat else None
    mrg_s = _lin10(margin / norm, 0, 2) if margin is not None else None
    de = bal.get("de")
    de_s = None if (is_fin or de is None) else (9.5 if de < 0.3 else 8.0 if de < 0.6 else 6.0 if de < 1.0 else 3.5 if de < 2.0 else 1.0)
    def _avg(xs):
        v = [x for x in xs if x is not None]
        return round(sum(v) / len(v), 1) if v else None

    b_sc = _avg([size_s, cons_s, mrg_s])
    f_sc = _avg([cons_s, mrg_s, de_s])
    g_sc = _avg([_lin10(g_inc, -10, 25), _lin10(g_pat, -20, 40)])
    v_sc = None
    if pe and spe:
        r = pe / spe
        v_sc = 9.0 if r <= 0.7 else 7.5 if r <= 0.9 else 6.0 if r <= 1.1 else 4.5 if r <= 1.4 else 3.0 if r <= 2.0 else 1.5
        if g_pat and g_pat > 20 and r < 1.5:
            v_sc = min(10.0, v_sc + 1.0)
    elif ttm_pat is not None and ttm_pat <= 0:
        v_sc = 2.0
    prs_rs = [x["rs63"] for x in peers if x["rs63"] is not None]
    c_sc = _lin10(tech["rs63"] - float(np.mean(prs_rs)), -15, 15) if (tech["rs63"] is not None and prs_rs) else (_lin10(tech["rs63"], -15, 15) if tech["rs63"] is not None else None)

    breakdown = [
        {"cat": "Business Quality", "wt": 20, "score": b_sc, "basis": "CALCULATED" if b_sc is not None else "UNSCORED", "note": "Scale + consistency + margin vs sector norm (moat needs AR)."},
        {"cat": "Financial Health", "wt": 20, "score": f_sc, "basis": "CALCULATED" if f_sc is not None else "UNSCORED", "note": f"Quarterly filings & D/E={de if not is_fin else 'n/a (financial)'}. OCF/FCF needs AR."},
        {"cat": "Management & Governance", "wt": 15, "score": None, "basis": "UNVERIFIED", "note": "Intentionally unscored: pledging, RPTs, auditor notes & concalls require primary filings."},
        {"cat": "Growth Opportunity", "wt": 15, "score": g_sc, "basis": "CALCULATED" if g_sc is not None else "UNSCORED", "note": f"YoY revenue {g_inc}% / PAT {g_pat}% ({n_pairs} paired Qs)."},
        {"cat": "Valuation", "wt": 20, "score": v_sc, "basis": "REPORTED" if v_sc is not None else "UNSCORED", "note": f"P/E {pe}× vs sector {spe}×."},
        {"cat": "Competitive Positioning", "wt": 10, "score": c_sc, "basis": "CALCULATED" if c_sc is not None else "UNSCORED", "note": f"3M RS ({tech['rs63']}%) vs sector peers."},
    ]
    ver_wt = sum(x["wt"] for x in breakdown if x["score"] is not None)
    raw_sum = sum((x["score"] / 10.0) * x["wt"] for x in breakdown if x["score"] is not None)
    total = round(raw_sum / ver_wt * 100) if ver_wt >= 35 else None

    veto = []
    if not is_fin and de is not None and de > 2.5:
        veto.append(f"High leverage veto: D/E {de:.2f}× > 2.5×")
    if len(pat) >= 4 and prof_q <= len(pat) // 2:
        veto.append(f"Persistent loss veto: profitable in only {prof_q}/{len(pat)} quarters")

    # Valuation scenarios (transparent EPS × multiple)
    eps = (ltp / pe) if (ltp and pe and pe > 0) else None
    base_g = max(-5.0, min(25.0, g_pat * 0.7 if g_pat is not None else 10.0))
    anchor_pe = spe or pe
    val_rows = []
    for label, g, mult in (("Bear", max(-15.0, base_g - 10), 0.85), ("Base", base_g, 1.0), ("Bull", min(35.0, base_g + 10), 1.15)):
        ieps = round(eps * (1 + g / 100), 2) if eps else None
        mpe = round(anchor_pe * mult, 1) if anchor_pe else None
        ev = round(ieps * mpe, 1) if (ieps and mpe) else None
        up = round((ev / ltp - 1) * 100, 1) if (ev and ltp) else None
        val_rows.append({"scenario": label, "growth": round(g, 1), "pe": mpe, "eps": ieps, "value": ev, "upside": up})
    fv = val_rows[1]["value"]
    mos = round((fv - ltp) / fv * 100, 1) if (fv and ltp) else None
    val_lbl = "Insufficient data" if mos is None else "Undervalued" if mos >= 15 else "Fairly valued" if mos >= -10 else "Expensive"

    if veto: decision = "Avoid"
    elif ver_wt < 50 or total is None: decision = "Watchlist"
    elif total >= 72 and val_lbl != "Expensive" and tech["uptrend"]: decision = "Buy"
    elif total >= 62 and tech["uptrend"]: decision = "Hold"
    elif total < 45: decision = "Avoid"
    else: decision = "Watchlist"

    lines = [f"{name}: {what}"]
    if mcap_cr: lines.append(f"Market value: ₹{mcap_cr:,} Cr · P/E {pe or 'n/a'}× vs sector ~{spe or 'n/a'}×.")
    if ttm_inc: lines.append(f"TTM Income ₹{ttm_inc:,.0f} Cr · TTM Profit ₹{ttm_pat:,.0f} Cr (margin {margin}% vs ~{norm}% sector norm).")
    if g_inc is not None or g_pat is not None: lines.append(f"YoY change: Income {g_inc if g_inc is not None else 'n/a'}%, Profit {g_pat if g_pat is not None else 'n/a'}%.")
    if ver_wt < 50: lines.append(f"Note: Only {ver_wt}/100 weight verified right now — decision capped at Watchlist (zero fabrication).")

    return {
        "symbol": sym, "name": name, "sector": sector, "basic": q.get("basic") or meta["basic"], "tier": meta["tier"],
        "price_date": price_date, "ltp": ltp, "mcap_cr": mcap_cr, "pe": pe, "sector_pe": spe,
        "delivery": q.get("delivery"), "high52": q.get("high52") or (round(float(stock_df["high"].tail(252).max()), 2) if stock_df is not None and len(stock_df) else None),
        "low52": q.get("low52") or (round(float(stock_df["low"].tail(252).min()), 2) if stock_df is not None and len(stock_df) else None),
        "total": total, "verified_wt": ver_wt, "decision": decision, "veto": veto,
        "summary": lines, "wiki": wiki, "quarters": fin, "balance": bal,
        "ttm": {"income": ttm_inc, "profit": ttm_pat, "margin": margin, "norm": norm, "g_inc": g_inc, "g_pat": g_pat, "prof_q": prof_q, "n_q": len(pat)},
        "breakdown": breakdown, "valuation": val_rows, "fair_value": fv, "entry_mos20": round(fv * 0.8, 1) if fv else None,
        "mos_pct": mos, "val_label": val_lbl, "peers": peers, "tech": tech, "economy": econ,
        "unverified": [
            "5-year Cash Flow Statement (OCF vs PAT & FCF yield)",
            "Working capital (Debtor days, Inventory days)",
            "ROE / ROCE & incremental returns on capital",
            "Promoter pledging %, RPTs, auditor qualifications, concall transcripts",
        ],
    }
