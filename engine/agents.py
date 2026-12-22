"""17-Skill Multi-Agent Conviction Desk for SwingTracker (v6 — Regime-Adaptive + Fundamentals).

Combines ALL 17 NSE-adapted skills into a 6-Agent Institutional Committee with ZERO hardcoded
directional bias and REAL fundamental / sector-rotation / upcoming-trend checks:
  1. Macro & Flow Agent       (dynamic regime incl. DISTRIBUTION/CASH gate, correlations, FII/DII)
  2. Quant & Edge Agent       (scanner, sector rotation RRG phase, upcoming trend accel, gaps, cost/R)
  3. Research & Catalyst      (NSE quote/PE/margin/PAT YoY/D:E fundamentals + news risk + Bulk/Block deals)
  4. Execution & TM Agent     (closed-bar entry, net R:R exit math, stop-first Monte Carlo Time Machine)
  5. Risk & Portfolio Agent   (whole-share INR sizing, PASS/BLOCK + SHA, alerts, tax note)
  6. Chief Investment Officer (weighted 0-100 Conviction Score, A+/A/B/C grade, stand-aside CASH discipline)

Strict output caps enforced:
  - SWING filter:    0 to 5 BEST stocks/day ONLY (max 2/sector; stands in cash on weak longs!).
  - INTRADAY filter: 0 to 5 LONG + 0 to 5 SHORT ONLY (never padded with weak/low-R:R calls).
"""
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd

from . import deals as DL
from . import entry_exit as EE
from . import market as M
from . import news as NW
from . import pipeline as PL
from . import quant_extras as QX
from . import structure as S
from . import timemachine as TM

SWING_CAP = 5
INTRA_LONG_CAP = 5
INTRA_SHORT_CAP = 5
MAX_PER_SECTOR_SWING = 2


def _fetch_fii_dii_bias() -> tuple[str, str, list[dict]]:
    rows = []
    try:
        raw = M.nse_json("fiidiiTradeReact", timeout=6)
        if isinstance(raw, list):
            for r in raw:
                rows.append({
                    "category": str(r.get("category", "")),
                    "date": str(r.get("date", "")),
                    "net_cr": float(r.get("netValue", 0) or 0),
                })
    except Exception:
        return "NEUTRAL", "FII/DII feed unavailable", []
    if not rows:
        return "NEUTRAL", "FII/DII feed empty", []
    net_tot = sum(r["net_cr"] for r in rows)
    fii = next((r["net_cr"] for r in rows if "FII" in r["category"].upper()), 0.0)
    dii = next((r["net_cr"] for r in rows if "DII" in r["category"].upper()), 0.0)
    if net_tot > 500 or (fii > 0 and dii > 0):
        return "BULLISH", f"Institutions net +₹{net_tot:,.0f} Cr (FII {fii:+,.0f}, DII {dii:+,.0f})", rows
    if net_tot < -500 or (fii < -1000 and dii < 500):
        return "BEARISH", f"Institutions net ₹{net_tot:,.0f} Cr (FII {fii:+,.0f}, DII {dii:+,.0f})", rows
    return "NEUTRAL", f"Mixed institutional flow (FII {fii:+,.0f}, DII {dii:+,.0f} Cr)", rows


def _sector_rotation_phase(sec_m1: float | None, sec_m3: float | None, n_m1: float = 0.0, n_m3: float = 0.0) -> str:
    """RRG-style Sector Rotation phase relative to Nifty 50 (TradeFinder Sector Scope)."""
    if sec_m1 is None or sec_m3 is None:
        return "NEUTRAL"
    rs1 = sec_m1 - n_m1
    rs3 = sec_m3 - n_m3
    if rs3 >= 0 and rs1 >= 0:
        return "LEADING"
    if rs3 < 0 and rs1 >= 0:
        return "IMPROVING"
    if rs3 >= 0 and rs1 < 0:
        return "WEAKENING"
    return "LAGGING"


def _upcoming_trend_profile(daily_df: pd.DataFrame | None, nifty_df: pd.DataFrame | None = None) -> dict:
    """Measure forward trend acceleration: EMA20 slope, SMA50 slope, ER10, and RS21 vs RS63 acceleration."""
    if daily_df is None or len(daily_df) < 65:
        return {"trend_label": "UNKNOWN", "ema20_slope": 0.0, "rs_accel": 0.0, "er10": 0.0}
    c = daily_df["close"].to_numpy(dtype=float)
    e20 = S.ema(c, 20)
    s50 = S.sma(c, 50)
    e20_slope = float((e20[-1] / max(e20[-6], 1.0) - 1.0) * 100.0)
    s50_slope = float((s50[-1] / max(s50[-11], 1.0) - 1.0) * 100.0) if np.isfinite(s50[-11]) else 0.0
    er10 = S.efficiency_ratio(c, 10)
    r21 = (c[-1] / c[-22] - 1.0) * 100.0
    r63 = (c[-1] / c[-64] - 1.0) * 100.0
    if nifty_df is not None and len(nifty_df) >= 65:
        nc = nifty_df["close"].to_numpy(dtype=float)
        rs21 = r21 - (nc[-1] / nc[-22] - 1.0) * 100.0
        rs63 = r63 - (nc[-1] / nc[-64] - 1.0) * 100.0
        rs_accel = rs21 - (rs63 / 3.0)
    else:
        rs_accel = r21 - (r63 / 3.0)

    if e20_slope > 0.6 and s50_slope > 0.2 and rs_accel > 0:
        lbl = "ACCEL_UP"
    elif e20_slope > 0.1 and c[-1] > e20[-1]:
        lbl = "RISING"
    elif e20_slope < -0.6 and s50_slope < -0.2 and rs_accel < 0:
        lbl = "ACCEL_DOWN"
    elif e20_slope < -0.1 and c[-1] < e20[-1]:
        lbl = "FALLING"
    else:
        lbl = "BASE/CHOP"
    return {
        "trend_label": lbl,
        "ema20_slope": round(e20_slope, 2),
        "rs_accel": round(float(rs_accel), 2),
        "er10": round(er10, 2),
    }


def _fetch_fund_snapshot(sym: str) -> dict | None:
    """Fetch verified NSE fundamentals (cached politely). Returns None if unavailable — zero fabrication."""
    try:
        q = M.fetch_nse_quote(sym, False) or {}
        fin = M.fetch_nse_quarters(sym, False) or []
        bal = M.fetch_nse_balance(sym, False) or {}
        if not q and not fin:
            return None
        inc = [x["income_cr"] for x in fin if x.get("income_cr") is not None]
        pat = [x["profit_cr"] for x in fin if x.get("profit_cr") is not None]
        ttm_inc = sum(inc[-4:]) if len(inc) >= 4 else None
        ttm_pat = sum(pat[-4:]) if len(pat) >= 4 else None
        margin = round(ttm_pat / ttm_inc * 100, 1) if (ttm_inc and ttm_pat is not None and ttm_inc > 0) else None
        # YoY PAT growth on last 2 paired quarters if available
        pat_yoy = None
        by_m = {x["date"][:7]: x for x in fin if x.get("date")}
        if fin:
            s_now = s_prev = 0.0
            pairs = 0
            for x in fin[-4:]:
                try:
                    dt = pd.Timestamp(x["date"]) - pd.DateOffset(years=1)
                    y = by_m.get(str(dt.date())[:7])
                    if y and x.get("profit_cr") is not None and y.get("profit_cr") is not None:
                        s_now += x["profit_cr"]; s_prev += y["profit_cr"]; pairs += 1
                except Exception:
                    pass
            if pairs and s_prev > 0:
                pat_yoy = round((s_now / s_prev - 1.0) * 100.0, 1)
        return {
            "pe": round(float(q["pe"]), 1) if (q.get("pe") or 0) > 0 else None,
            "sector_pe": round(float(q["sector_pe"]), 1) if (q.get("sector_pe") or 0) > 0 else None,
            "mcap_cr": round(float(q["mcap_cr"]), 0) if q.get("mcap_cr") else None,
            "margin_pct": margin,
            "pat_yoy_pct": pat_yoy,
            "de": round(float(bal["de"]), 2) if bal.get("de") is not None else None,
            "loss_making": (ttm_pat is not None and ttm_pat < 0),
        }
    except Exception:
        return None


def _macro_agent(sig: dict, reg: dict, fii_bias: str, fii_note: str) -> dict:
    """Agent 1: Dynamic Regime + Stand-Aside CASH Gate + Cross-Asset Macro + FII/DII Flow."""
    d = sig["direction"]
    rg_name = reg.get("regime", "SIDEWAYS_RANGE")
    stand_aside_longs = bool(reg.get("stand_aside_longs", False))
    nifty_1d = float(reg.get("nifty_chg1d", 0.0) or 0.0)
    nifty_5d = float(reg.get("nifty_chg5d", 0.0) or 0.0)
    breadth = float(reg.get("breadth_adv_pct", 50.0) or 50.0)
    pts = 50.0
    notes = []
    veto = False

    if d == "LONG":
        if rg_name == "TREND_UP":
            pts += 24; notes.append("Nifty TREND_UP tailwind")
        elif rg_name in ("TREND_DOWN", "DISTRIBUTION"):
            pts -= 30; veto = True; notes.append(f"CASH gate ({rg_name}: 5d {nifty_5d:+.1f}%, breadth {breadth:.0f}%)")
        elif rg_name == "HIGH_VOL_REVERSAL":
            pts -= 22; veto = True; notes.append("High-vol reversal — longs paused")
        elif stand_aside_longs:
            pts -= 22; veto = True; notes.append(f"Weak tape (breadth {breadth:.0f}%, <EMA20) — stand aside")
        if sig["horizon"] == "INTRADAY":
            if nifty_1d >= 0.25:
                pts += 12; notes.append(f"Nifty intraday +{nifty_1d:.2f}% aligns")
            elif nifty_1d <= -0.30:
                pts -= 22; notes.append(f"Counter-trend vs Nifty {nifty_1d:.2f}%")
    else:
        if rg_name in ("TREND_DOWN", "DISTRIBUTION"):
            pts += 26; notes.append(f"{rg_name} short tailwind (5d {nifty_5d:+.1f}%)")
        elif rg_name == "TREND_UP":
            pts -= 22; veto = True; notes.append("Shorting against TREND_UP blocked")
        elif rg_name == "SIDEWAYS_RANGE" and nifty_5d < -0.5 and breadth < 48:
            pts += 14; notes.append("Weak Nifty drift supports shorts")
        if sig["horizon"] == "INTRADAY":
            if nifty_1d <= -0.25:
                pts += 14; notes.append(f"Nifty intraday {nifty_1d:.2f}% aligns")
            elif nifty_1d >= 0.30:
                pts -= 22; notes.append(f"Shorting into Nifty +{nifty_1d:.2f}%")

    mtag = sig.get("macro_tag", "NEUTRAL")
    if (d == "LONG" and mtag == "SUPPORTS") or (d == "SHORT" and mtag == "CONTRADICTS"):
        pts += 10; notes.append("Macro supports")
    elif (d == "LONG" and mtag == "CONTRADICTS") or (d == "SHORT" and mtag == "SUPPORTS"):
        pts -= 10; notes.append("Macro headwind")

    if (d == "LONG" and fii_bias == "BULLISH") or (d == "SHORT" and fii_bias == "BEARISH"):
        pts += 8; notes.append("FII/DII aligned")
    elif (d == "LONG" and fii_bias == "BEARISH") or (d == "SHORT" and fii_bias == "BULLISH"):
        pts -= 6; notes.append("FII/DII opposing")

    pts = max(0.0, min(100.0, pts))
    verdict = "VETO" if veto else ("PASS" if pts >= 56 else "CAUTION" if pts >= 38 else "VETO")
    return {
        "agent": "Macro & Flow",
        "skills": ["regime", "correlations", "trader-copycat"],
        "score": round(pts),
        "verdict": verdict,
        "note": "; ".join(notes) if notes else f"Neutral regime ({rg_name}); {fii_note}",
    }


def _quant_agent(sig: dict, daily_df: pd.DataFrame | None, nifty_df: pd.DataFrame | None,
                 sec_phase: str) -> dict:
    """Agent 2: Technical Structure + Sector Rotation Phase + Upcoming Trend + Gap Study + Cost/R."""
    d = sig["direction"]
    pts = 50.0
    notes = []

    base_sc = float(sig.get("score", 0))
    pts += max(-15.0, min(22.0, (base_sc - 35.0) * 0.55))

    # Sector Rotation alignment (TradeFinder Sector Scope / RRG)
    if d == "LONG":
        if sec_phase == "LEADING":
            pts += 12; notes.append("Sector LEADING")
        elif sec_phase == "IMPROVING":
            pts += 7; notes.append("Sector IMPROVING")
        elif sec_phase == "LAGGING":
            pts -= 12; notes.append("Sector LAGGING")
    else:
        if sec_phase == "LAGGING":
            pts += 12; notes.append("Sector LAGGING (short tailwind)")
        elif sec_phase == "WEAKENING":
            pts += 7; notes.append("Sector WEAKENING")
        elif sec_phase == "LEADING":
            pts -= 12; notes.append("Shorting LEADING sector")

    # Upcoming trend acceleration (slope + RS21 vs RS63)
    tp = _upcoming_trend_profile(daily_df, nifty_df)
    tl = tp["trend_label"]
    if d == "LONG":
        if tl == "ACCEL_UP":
            pts += 12; notes.append(f"Upcoming trend ACCEL_UP (slope {tp['ema20_slope']:+.1f}%)")
        elif tl == "RISING":
            pts += 6; notes.append("EMA20 rising")
        elif tl in ("ACCEL_DOWN", "FALLING"):
            pts -= 14; notes.append(f"Falling momentum ({tl})")
    else:
        if tl == "ACCEL_DOWN":
            pts += 12; notes.append(f"Upcoming trend ACCEL_DOWN (slope {tp['ema20_slope']:+.1f}%)")
        elif tl == "FALLING":
            pts += 6; notes.append("EMA20 falling")
        elif tl in ("ACCEL_UP", "RISING"):
            pts -= 14; notes.append(f"Rising momentum ({tl})")

    # Intraday MIS Cost-to-Risk gate
    risk_pct = float(sig.get("risk_pct", 1.0))
    cost_pct = float(sig.get("cost_pct", 0.142))
    cost_to_r = (cost_pct / max(0.05, risk_pct)) * 100.0
    if sig["horizon"] == "INTRADAY":
        if cost_to_r <= 18:
            pts += 10; notes.append(f"Clean cost/R ({cost_to_r:.0f}%)")
        elif cost_to_r > 28:
            pts -= 22; notes.append(f"Cost drag {cost_to_r:.0f}% of 1R")

    vx = float(sig.get("vol_x", 1.0))
    if vx >= 1.5:
        pts += 8; notes.append(f"Strong vol {vx:.1f}×")
    elif vx < 0.85:
        pts -= 6; notes.append(f"Light vol {vx:.1f}×")

    if daily_df is not None and len(daily_df) >= 60:
        gs = QX.gap_study(sig["symbol"], daily_df, min_gap_pct=0.75)
        ug, dg = gs.get("up_gaps", {}), gs.get("down_gaps", {})
        if d == "LONG" and ug.get("count", 0) >= 8 and ug.get("continue_pct", 0) >= 55:
            pts += 4; notes.append(f"Up-gaps follow {ug['continue_pct']}%")
        elif d == "SHORT" and dg.get("count", 0) >= 8 and dg.get("continue_pct", 0) >= 55:
            pts += 4; notes.append(f"Down-gaps follow {dg['continue_pct']}%")

    pts = max(0.0, min(100.0, pts))
    verdict = "PASS" if pts >= 56 else "CAUTION" if pts >= 38 else "VETO"
    return {
        "agent": "Quant & Edge",
        "skills": ["trader-scanner", "trader-screener", "trader-gaps", "trader-adaptive"],
        "score": round(pts),
        "verdict": verdict,
        "sector_phase": sec_phase,
        "upcoming_trend": tp,
        "cost_to_r_pct": round(cost_to_r, 1),
        "note": "; ".join(notes) if notes else "Balanced structure",
    }


def _catalyst_agent(sig: dict, news_obj: dict | None, deals_map: dict[str, list[dict]],
                    fund: dict | None) -> dict:
    """Agent 3: Real Fundamentals (PE/Margin/PAT YoY/D:E) + NSE News Risk + Bulk/Block Deals."""
    d = sig["direction"]
    pts = 58.0
    notes = []
    risk_veto = False

    # Verified fundamentals (only scored when actually present — NEVER fabricated)
    if fund:
        if fund.get("loss_making") and d == "LONG":
            pts -= 18; notes.append("TTM loss-making")
        if fund.get("pat_yoy_pct") is not None:
            g = fund["pat_yoy_pct"]
            if d == "LONG":
                if g >= 15: pts += 12; notes.append(f"PAT YoY +{g:.0f}%")
                elif g < -15: pts -= 12; notes.append(f"PAT YoY {g:.0f}%")
            else:
                if g < -10: pts += 8; notes.append(f"Weak PAT YoY {g:.0f}%")
        if fund.get("pe") and fund.get("sector_pe") and d == "LONG":
            ratio = fund["pe"] / max(1.0, fund["sector_pe"])
            if ratio <= 1.1: pts += 6; notes.append(f"PE {fund['pe']}≤Sec {fund['sector_pe']}")
            elif ratio >= 2.2: pts -= 8; notes.append(f"Rich PE {fund['pe']} vs Sec {fund['sector_pe']}")
        if fund.get("de") is not None and fund["de"] > 2.0 and d == "LONG":
            pts -= 12; notes.append(f"High D/E {fund['de']}")

    if news_obj and news_obj.get("count", 0) > 0:
        if news_obj.get("risk_flag"):
            pts -= 35; risk_veto = True; notes.append("REGULATORY/RISK headline")
        elif news_obj.get("earnings_flag"):
            pts -= 6; notes.append("Earnings volatility")
        else:
            pts += 5; notes.append(f"{news_obj['count']} clean filings/news")

    d_rows = deals_map.get(sig["symbol"], [])
    if d_rows:
        buys = sum(1 for x in d_rows if x.get("side") == "BUY")
        sells = sum(1 for x in d_rows if x.get("side") == "SELL")
        if (d == "LONG" and buys > sells) or (d == "SHORT" and sells > buys):
            pts += 14; notes.append(f"Bulk/Block aligned ({buys}B/{sells}S)")
        elif (d == "LONG" and sells > buys) or (d == "SHORT" and buys > sells):
            pts -= 12; notes.append(f"Bulk/Block opposing ({buys}B/{sells}S)")

    pts = max(0.0, min(100.0, pts))
    verdict = "VETO" if risk_veto else ("PASS" if pts >= 56 else "CAUTION")
    return {
        "agent": "Catalyst & Fund",
        "skills": ["trader-news", "trader-deals", "trader-analyst"],
        "score": round(pts),
        "verdict": verdict,
        "fundamentals": fund,
        "note": "; ".join(notes) if notes else "No live fundamental/news alert",
    }


def _execution_agent(sig: dict, df: pd.DataFrame | None) -> dict:
    """Agent 4: Closed-Bar Entry + Net R:R Exit Math + Stop-First Monte Carlo Time Machine."""
    pts = 50.0
    notes = []
    net_rr = float(sig.get("net_rr", 1.0))
    if net_rr >= 1.7:
        pts += 16; notes.append(f"Strong Net R:R {net_rr:.2f}")
    elif net_rr >= 1.4:
        pts += 8; notes.append(f"Net R:R {net_rr:.2f}")
    elif net_rr >= 1.2:
        pts -= 5; notes.append(f"Tight Net R:R {net_rr:.2f}")
    else:
        pts -= 22; notes.append(f"Poor Net R:R {net_rr:.2f}")

    if df is not None and len(df) >= 20 and sig["horizon"] == "INTRADAY":
        ec = EE.check_entry(df, sig["symbol"], "orb")
        if ec.get("status") == "triggered" and ec.get("direction") == sig["direction"]:
            pts += 8; notes.append("Closed-bar ORB confirmed")

    tm_out = None
    if df is not None and len(df) >= 50:
        try:
            tm_out = TM.run(
                df, sig["symbol"], sig["horizon"], sig["direction"],
                float(sig["entry"]), float(sig["stop"]), float(sig["t2"]),
                replays=1200, seed=19,
            )
            edge_gap = float(tm_out["target_pct"]) - float(tm_out["be_pct"])
            if edge_gap >= 5.0 and tm_out["avg_r"] > 0.12:
                pts += 22; notes.append(f"TM +EV ({tm_out['target_pct']:.1f}% vs BE {tm_out['be_pct']:.1f}%, {tm_out['avg_r']:+.2f}R)")
            elif tm_out["avg_r"] >= 0:
                pts += 10; notes.append(f"TM +R ({tm_out['avg_r']:+.2f}R)")
            else:
                pts -= 16; notes.append(f"TM -EV ({tm_out['avg_r']:+.2f}R)")
        except Exception:
            pass

    pts = max(0.0, min(100.0, pts))
    verdict = "PASS" if pts >= 56 else "CAUTION" if pts >= 38 else "VETO"
    return {
        "agent": "Execution & TM",
        "skills": ["trader-entry", "trader-exit", "trader-timemachine"],
        "score": round(pts),
        "verdict": verdict,
        "tm": {
            "target_pct": float(tm_out["target_pct"]),
            "be_pct": float(tm_out["be_pct"]),
            "avg_r": round(float(tm_out["avg_r"]), 2),
            "stop_pct": float(tm_out["stop_pct"]),
        } if tm_out else None,
        "note": "; ".join(notes) if notes else "Closed-bar verified",
    }


def _risk_agent(sig: dict) -> dict:
    """Agent 5: Whole-Share Position Sizing + Mechanical PASS/BLOCK + SHA + Alerts + Tax."""
    rk = PL.check_risk({
        "symbol": sig["symbol"],
        "horizon": sig["horizon"],
        "direction": sig["direction"],
        "entry": sig["entry"],
        "stop": sig["stop"],
        "target": sig["t2"],
    })
    verdict = rk.get("verdict", "BLOCK")
    pts = 80.0 if verdict == "PASS" else 20.0
    tax_note = "Speculative business income (slab) · Flat 15:15 IST" if sig["horizon"] == "INTRADAY" else "STCG 20% (<12m) / LTCG 12.5% (>12m, ₹1.25L exempt)"
    return {
        "agent": "Risk & Alerts",
        "skills": ["trader-budget", "trader-risk", "trader-alerts", "trader-rebalance", "trader-tax"],
        "score": round(pts),
        "verdict": verdict,
        "qty": rk.get("qty", 0),
        "risk_inr": rk.get("risk_inr", 0),
        "sha": (rk.get("fingerprint") or "")[:10],
        "flat_by": "15:15 IST" if sig["horizon"] == "INTRADAY" else "20 trading days",
        "tax_note": tax_note,
        "note": f"{verdict}: {rk.get('qty', 0)} sh · risk ₹{rk.get('risk_inr', 0):,.0f}",
    }


def _score_candidate(sig: dict, daily_df: pd.DataFrame | None, intra_df: pd.DataFrame | None,
                     nifty_df: pd.DataFrame | None, sec_phase: str, reg: dict,
                     fii_bias: str, fii_note: str, news_obj: dict | None,
                     deals_map: dict[str, list[dict]], fund: dict | None) -> dict:
    a1 = _macro_agent(sig, reg, fii_bias, fii_note)
    a2 = _quant_agent(sig, daily_df, nifty_df, sec_phase)
    a3 = _catalyst_agent(sig, news_obj, deals_map, fund)
    a4 = _execution_agent(sig, intra_df if sig["horizon"] == "INTRADAY" else daily_df)
    a5 = _risk_agent(sig)

    conv = round(0.24 * a1["score"] + 0.28 * a2["score"] + 0.14 * a3["score"] + 0.22 * a4["score"] + 0.12 * a5["score"])
    vetoes = [a["agent"] for a in (a1, a2, a3, a4, a5) if a["verdict"] in ("VETO", "BLOCK")]
    passes = sum(1 for a in (a1, a2, a3, a4, a5) if a["verdict"] == "PASS")
    if a3["verdict"] == "VETO":
        conv = min(conv, 40)
    if a1["verdict"] == "VETO":
        conv = min(conv, 45)
    grade = "A+" if (conv >= 74 and not vetoes) else "A" if (conv >= 64 and not vetoes) else "B" if conv >= 54 else "C"

    reasons = [a["note"] for a in (a2, a4, a1) if a["verdict"] == "PASS"][:3]
    flags = [f"{a['agent']}: {a['note']}" for a in (a1, a2, a3, a4, a5) if a["verdict"] in ("VETO", "BLOCK")]

    return {
        **sig,
        "conviction": conv,
        "grade": grade,
        "agent_passes": passes,
        "vetoes": vetoes,
        "risk_verdict": a5["verdict"],
        "sized_qty": a5["qty"],
        "sized_risk_inr": a5["risk_inr"],
        "risk_sha": a5["sha"],
        "tm": a4.get("tm"),
        "sector_phase": a2["sector_phase"],
        "upcoming_trend": a2["upcoming_trend"],
        "fundamentals": fund,
        "flat_by": a5["flat_by"],
        "tax_note": a5["tax_note"],
        "conviction_reasons": reasons,
        "risk_flags": flags,
        "agents": [
            {"name": a1["agent"], "score": a1["score"], "verdict": a1["verdict"], "note": a1["note"]},
            {"name": a2["agent"], "score": a2["score"], "verdict": a2["verdict"], "note": a2["note"]},
            {"name": a3["agent"], "score": a3["score"], "verdict": a3["verdict"], "note": a3["note"]},
            {"name": a4["agent"], "score": a4["score"], "verdict": a4["verdict"], "note": a4["note"]},
            {"name": a5["agent"], "score": a5["score"], "verdict": a5["verdict"], "note": a5["note"]},
        ],
    }


def _select_diversified_top(items: list[dict], cap: int, max_per_sector: int = 2,
                            min_conviction: int = 56, min_net_rr: float = 1.30,
                            min_passes: int = 3) -> list[dict]:
    """Select ONLY highest-conviction, un-vetoed, sector-diversified calls.
    Returns FEWER (or 0 — CASH) when the market offers no clean edge."""
    pool = [
        x for x in items
        if x["conviction"] >= min_conviction
        and float(x.get("net_rr", 0)) >= min_net_rr
        and int(x.get("agent_passes", 0)) >= min_passes
        and len(x["vetoes"]) == 0
        and x.get("risk_verdict") != "BLOCK"
    ]
    pool.sort(key=lambda x: (-int(x["grade"] in ("A+", "A")), -x["conviction"], -x["score"]))
    picked: list[dict] = []
    sec_cnt: dict[str, int] = {}
    used_syms: set[str] = set()
    for x in pool:
        if x["symbol"] in used_syms or sec_cnt.get(x["sector"], 0) >= max_per_sector:
            continue
        picked.append(x)
        used_syms.add(x["symbol"])
        sec_cnt[x["sector"]] = sec_cnt.get(x["sector"], 0) + 1
        if len(picked) >= cap:
            break
    return picked


def curate_desk(swing_cands: list[dict], intra_long_cands: list[dict], intra_short_cands: list[dict],
                stock_dfs: dict[str, pd.DataFrame], intra_dfs: dict[str, pd.DataFrame],
                reg: dict, fetch_live_catalysts: bool = True,
                nifty_df: pd.DataFrame | None = None,
                sector_phases: dict[str, str] | None = None) -> dict:
    """Run the Regime-Adaptive 6-Agent 17-Skill Committee on candidate pools."""
    # Direction-neutral pre-sort (NO hardcoded LONG/SHORT bias!)
    sw_pre = sorted(swing_cands, key=lambda x: (-x["score"], -x["vol_x"]))[:16]
    il_pre = sorted(intra_long_cands, key=lambda x: (-x["score"], -x["vol_x"]))[:10]
    is_pre = sorted(intra_short_cands, key=lambda x: (-x["score"], -x["vol_x"]))[:10]

    fii_bias, fii_note, fii_rows = ("NEUTRAL", "Offline/replay mode", [])
    deals_map: dict[str, list[dict]] = {}
    news_map: dict[str, dict] = {}
    fund_map: dict[str, dict | None] = {}
    if fetch_live_catalysts:
        fii_bias, fii_note, fii_rows = _fetch_fii_dii_bias()
        try:
            dl = DL.fetch_deals(fresh=False)
            for row in (dl.get("bulk") or []) + (dl.get("block") or []):
                s = str(row.get("symbol", "")).upper()
                if s:
                    deals_map.setdefault(s, []).append(row)
        except Exception:
            pass
        uniq_syms = sorted({x["symbol"]: x["name"] for x in (sw_pre + il_pre + is_pre)}.items())
        sw_syms = {x["symbol"] for x in sw_pre}
        with ThreadPoolExecutor(max_workers=6) as ex:
            nf = {ex.submit(NW.fetch_symbol_news, sym, nm, 5, False): sym for sym, nm in uniq_syms}
            ff = {ex.submit(_fetch_fund_snapshot, sym): sym for sym in sw_syms}
            for f, sym in nf.items():
                try: news_map[sym] = f.result(timeout=5)
                except Exception: pass
            for f, sym in ff.items():
                try: fund_map[sym] = f.result(timeout=6)
                except Exception: pass

    sec_p = sector_phases or {}
    sw_eval = [_score_candidate(x, stock_dfs.get(x["symbol"]), None, nifty_df, sec_p.get(x["sector"], "NEUTRAL"), reg, fii_bias, fii_note, news_map.get(x["symbol"]), deals_map, fund_map.get(x["symbol"])) for x in sw_pre]
    il_eval = [_score_candidate(x, stock_dfs.get(x["symbol"]), intra_dfs.get(x["symbol"]), nifty_df, sec_p.get(x["sector"], "NEUTRAL"), reg, fii_bias, fii_note, news_map.get(x["symbol"]), deals_map, None) for x in il_pre]
    is_eval = [_score_candidate(x, stock_dfs.get(x["symbol"]), intra_dfs.get(x["symbol"]), nifty_df, sec_p.get(x["sector"], "NEUTRAL"), reg, fii_bias, fii_note, news_map.get(x["symbol"]), deals_map, None) for x in is_pre]

    swing_top5 = _select_diversified_top(sw_eval, SWING_CAP, max_per_sector=MAX_PER_SECTOR_SWING, min_conviction=58, min_net_rr=1.40, min_passes=3)
    intra_longs = _select_diversified_top(il_eval, INTRA_LONG_CAP, max_per_sector=2, min_conviction=54, min_net_rr=1.15, min_passes=3)
    intra_shorts = _select_diversified_top(is_eval, INTRA_SHORT_CAP, max_per_sector=2, min_conviction=54, min_net_rr=1.15, min_passes=3)

    return {
        "swing_top5": swing_top5,
        "intraday_longs": intra_longs,
        "intraday_shorts": intra_shorts,
        "desk_meta": {
            "agents": ["Macro & Flow", "Quant & Edge", "Catalyst & Fund", "Execution & TM", "Risk & Alerts", "CIO Committee"],
            "skills_used": 17,
            "stand_aside_longs": bool(reg.get("stand_aside_longs", False)),
            "fii_dii_bias": fii_bias,
            "fii_dii_note": fii_note,
            "fii_dii_rows": fii_rows,
            "deals_matched": len([s for s in set(deals_map) if s in {x["symbol"] for x in sw_pre + il_pre + is_pre}]),
            "swing_evaluated": len(sw_eval),
            "swing_selected": len(swing_top5),
            "swing_cap": SWING_CAP,
            "intra_long_evaluated": len(il_eval),
            "intra_long_selected": len(intra_longs),
            "intra_short_evaluated": len(is_eval),
            "intra_short_selected": len(intra_shorts),
            "intra_cap_each": INTRA_LONG_CAP,
            "rejected_total": (len(sw_eval) - len(swing_top5)) + (len(il_eval) - len(intra_longs)) + (len(is_eval) - len(intra_shorts)),
        },
    }
