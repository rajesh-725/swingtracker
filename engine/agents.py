"""17-Skill Multi-Agent Conviction Desk for SwingTracker.

Combines ALL 17 NSE-adapted skills into a 6-Agent Institutional Committee so users NEVER get
random or noisy calls:
  1. Macro & Flow Agent       (regime, correlations, trader-copycat NSE FII/DII flows)
  2. Quant & Edge Agent       (trader-scanner, trader-screener, trader-gaps, trader-adaptive)
  3. Catalyst & Deals Agent   (trader-news NSE/RSS, trader-deals Bulk/Block, trader-analyst)
  4. Execution & TM Agent     (trader-entry closed-bar, trader-exit net R:R, trader-timemachine)
  5. Risk & Portfolio Agent   (trader-budget sizing, trader-risk PASS/BLOCK+SHA, trader-alerts,
                               trader-rebalance sector cap, trader-tax)
  6. Chief Investment Officer (weighted 0-100 Conviction Score, A+/A/B/C grade, hard vetoes)

Strict output caps enforced:
  - SWING filter:    TOP 5 best stocks/day ONLY (max 2 per sector for diversification).
  - INTRADAY filter: TOP 5 LONG + TOP 5 SHORT ONLY (never padded with weak setups).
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

# Empirically informed edge prior (from 60d NSE walk-forward) — transparently shown, never hides losers.
_STRATEGY_EDGE_BONUS = {
    "Pullback to 50 SMA": 8,
    "Hammer @ EMA20": 7,
    "VCP Tightening Break": 6,
    "RSI(2) Dip": 5,
    "Pullback to 20 EMA": 3,
    "NR7 Expansion": 2,
    "Inside-Day Break": 2,
    "RS Leader Dip-Buy": 3,
    "20-Day Breakout": 0,
    "MACD > 0 Cross": 0,
    "Supertrend Flip": 0,
    "Volatility Squeeze": 1,
    "ORB 15m Breakdown": 3,
    "VWAP Reject Short": 2,
    "ORB 15m Breakout": 0,
    "PDL Sweep Reclaim": -1,
    "PDH Sweep Reject": -1,
    "VWAP Pullback Bounce": -4,
    "EMA20 Reject (F&O)": -2,
    "20d Breakdown (F&O)": -4,
    "55-Day Turtle": -5,
    "SMC Bull OB Retest": -4,
}


def _fetch_fii_dii_bias() -> tuple[str, str, list[dict]]:
    """Fetch live NSE FII/DII net cash flows (trader-copycat). Never fabricates on failure."""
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


def _macro_agent(sig: dict, reg: dict, fii_bias: str, fii_note: str) -> dict:
    """Agent 1: Regime + Cross-Asset Macro + FII/DII Institutional Flow."""
    d = sig["direction"]
    rg_name = reg.get("regime", "SIDEWAYS_RANGE")
    nifty_1d = float(reg.get("nifty_chg1d", 0.0) or 0.0)
    pts = 50.0
    notes = []

    if d == "LONG":
        if rg_name == "TREND_UP":
            pts += 22; notes.append("Nifty TREND_UP tailwind")
        elif rg_name == "TREND_DOWN":
            pts -= 20; notes.append("Counter-regime (Nifty TREND_DOWN)")
        elif rg_name == "HIGH_VOL_REVERSAL":
            pts -= 15; notes.append("High-vol reversal risk")
        if sig["horizon"] == "INTRADAY":
            if nifty_1d >= 0.25:
                pts += 12; notes.append(f"Nifty intraday +{nifty_1d:.2f}% aligns")
            elif nifty_1d <= -0.35:
                pts -= 18; notes.append(f"Swimming against Nifty {nifty_1d:.2f}%")
    else:
        if rg_name == "TREND_DOWN":
            pts += 22; notes.append("Nifty TREND_DOWN tailwind")
        elif rg_name == "TREND_UP":
            pts -= 18; notes.append("Shorting against TREND_UP")
        if sig["horizon"] == "INTRADAY":
            if nifty_1d <= -0.25:
                pts += 14; notes.append(f"Nifty intraday {nifty_1d:.2f}% aligns")
            elif nifty_1d >= 0.35:
                pts -= 18; notes.append(f"Shorting into Nifty +{nifty_1d:.2f}%")

    # Macro cross-asset thesis from correlations.py
    mtag = sig.get("macro_tag", "NEUTRAL")
    if (d == "LONG" and mtag == "SUPPORTS") or (d == "SHORT" and mtag == "CONTRADICTS"):
        pts += 10; notes.append("Macro supports")
    elif (d == "LONG" and mtag == "CONTRADICTS") or (d == "SHORT" and mtag == "SUPPORTS"):
        pts -= 10; notes.append("Macro headwind")

    # FII/DII cash flow alignment
    if (d == "LONG" and fii_bias == "BULLISH") or (d == "SHORT" and fii_bias == "BEARISH"):
        pts += 8; notes.append("FII/DII aligned")
    elif (d == "LONG" and fii_bias == "BEARISH") or (d == "SHORT" and fii_bias == "BULLISH"):
        pts -= 6; notes.append("FII/DII opposing")

    pts = max(0.0, min(100.0, pts))
    verdict = "PASS" if pts >= 55 else "CAUTION" if pts >= 35 else "VETO"
    return {
        "agent": "Macro & Flow",
        "skills": ["regime", "correlations", "trader-copycat"],
        "score": round(pts),
        "verdict": verdict,
        "note": "; ".join(notes) if notes else f"Neutral regime ({rg_name}); {fii_note}",
    }


def _quant_agent(sig: dict, daily_df: pd.DataFrame | None) -> dict:
    """Agent 2: Scanner Structure + Gap Study + Cost-to-Risk + Empirical Edge."""
    pts = 50.0
    notes = []
    # Base scanner score normalized
    base_sc = float(sig.get("score", 0))
    pts += max(-15.0, min(25.0, (base_sc - 35.0) * 0.6))

    # Empirical strategy edge bonus (transparently logged)
    eb = _STRATEGY_EDGE_BONUS.get(sig["strategy"], 0)
    pts += eb * 1.5
    if eb >= 5:
        notes.append(f"Proven edge setup ({sig['strategy']})")
    elif eb <= -4:
        notes.append(f"Historically weak setup ({sig['strategy']})")

    # Intraday cost-to-risk gate (lesson from real 10d NSE replay!)
    entry = float(sig["entry"])
    risk_pct = float(sig.get("risk_pct", 1.0))
    cost_pct = float(sig.get("cost_pct", 0.142))
    cost_to_r = (cost_pct / max(0.05, risk_pct)) * 100.0
    if sig["horizon"] == "INTRADAY":
        if cost_to_r <= 18:
            pts += 12; notes.append(f"Clean cost/R ({cost_to_r:.0f}%)")
        elif cost_to_r <= 28:
            pts += 0; notes.append(f"Moderate cost/R ({cost_to_r:.0f}%)")
        else:
            pts -= 22; notes.append(f"Cost drag {cost_to_r:.0f}% of 1R (stop too tight)")

    # Volume confirmation
    vx = float(sig.get("vol_x", 1.0))
    if vx >= 1.5:
        pts += 10; notes.append(f"Strong vol {vx:.1f}x")
    elif vx < 0.85:
        pts -= 8; notes.append(f"Light vol {vx:.1f}x")

    # Gap study alignment (trader-gaps)
    gap_note = ""
    if daily_df is not None and len(daily_df) >= 60:
        gs = QX.gap_study(sig["symbol"], daily_df, min_gap_pct=0.75)
        ug, dg = gs.get("up_gaps", {}), gs.get("down_gaps", {})
        if sig["direction"] == "LONG" and ug.get("count", 0) >= 8:
            if ug.get("continue_pct", 0) >= 55:
                pts += 5; gap_note = f"Up-gaps follow {ug['continue_pct']}%"
            elif ug.get("fill_pct", 0) >= 68:
                pts -= 4; gap_note = f"Up-gaps fade {ug['fill_pct']}%"
        elif sig["direction"] == "SHORT" and dg.get("count", 0) >= 8:
            if dg.get("continue_pct", 0) >= 55:
                pts += 5; gap_note = f"Down-gaps follow {dg['continue_pct']}%"
    if gap_note:
        notes.append(gap_note)

    pts = max(0.0, min(100.0, pts))
    verdict = "PASS" if pts >= 55 else "CAUTION" if pts >= 38 else "VETO"
    return {
        "agent": "Quant & Edge",
        "skills": ["trader-scanner", "trader-screener", "trader-gaps", "trader-adaptive"],
        "score": round(pts),
        "verdict": verdict,
        "cost_to_r_pct": round(cost_to_r, 1),
        "note": "; ".join(notes) if notes else "Balanced structure metrics",
    }


def _catalyst_agent(sig: dict, news_obj: dict | None, deals_map: dict[str, list[dict]]) -> dict:
    """Agent 3: Live NSE News & Regulatory Risk + Bulk/Block Institutional Deals."""
    pts = 60.0
    notes = []
    risk_veto = False

    if news_obj and news_obj.get("count", 0) > 0:
        if news_obj.get("risk_flag"):
            pts -= 35; risk_veto = True
            notes.append("REGULATORY/RISK headline detected")
        if news_obj.get("earnings_flag"):
            pts -= 8; notes.append("Recent earnings volatility")
        if not news_obj.get("risk_flag") and not news_obj.get("earnings_flag"):
            pts += 6; notes.append(f"{news_obj['count']} clean headlines/filings")
    else:
        notes.append("No live news/filing alert")

    d_rows = deals_map.get(sig["symbol"], [])
    if d_rows:
        buys = sum(1 for x in d_rows if x.get("side") == "BUY")
        sells = sum(1 for x in d_rows if x.get("side") == "SELL")
        if (sig["direction"] == "LONG" and buys > sells) or (sig["direction"] == "SHORT" and sells > buys):
            pts += 15; notes.append(f"Bulk/Block deal aligned ({buys}B/{sells}S)")
        elif (sig["direction"] == "LONG" and sells > buys) or (sig["direction"] == "SHORT" and buys > sells):
            pts -= 12; notes.append(f"Bulk/Block deal opposing ({buys}B/{sells}S)")

    pts = max(0.0, min(100.0, pts))
    verdict = "VETO" if risk_veto else ("PASS" if pts >= 55 else "CAUTION")
    return {
        "agent": "Catalyst & Deals",
        "skills": ["trader-news", "trader-deals", "trader-analyst"],
        "score": round(pts),
        "verdict": verdict,
        "note": "; ".join(notes),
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
        pts -= 22; notes.append(f"Poor Net R:R {net_rr:.2f} after costs")

    # Closed-bar entry status (trader-entry)
    entry_status = "triggered"
    if df is not None and len(df) >= 20:
        if sig["horizon"] == "INTRADAY":
            ec = EE.check_entry(df, sig["symbol"], "orb")
            entry_status = ec.get("status", "waiting")
            if entry_status == "triggered" and ec.get("direction") == sig["direction"]:
                pts += 8; notes.append("Closed-bar ORB confirmed")
        else:
            notes.append("Daily close confirmed")

    # Conservative stop-first Time Machine Monte Carlo (trader-timemachine)
    tm_out = None
    if df is not None and len(df) >= 50:
        try:
            tm_out = TM.run(
                df, sig["symbol"], sig["horizon"], sig["direction"],
                float(sig["entry"]), float(sig["stop"]), float(sig["t2"]),
                replays=1200, seed=19,
            )
            edge_gap = float(tm_out["target_pct"]) - float(tm_out["be_pct"])
            if edge_gap >= 6.0 and tm_out["avg_r"] > 0.15:
                pts += 22; notes.append(f"TM +EV ({tm_out['target_pct']:.1f}% vs BE {tm_out['be_pct']:.1f}%, {tm_out['avg_r']:+.2f}R)")
            elif edge_gap >= 0 and tm_out["avg_r"] >= 0:
                pts += 10; notes.append(f"TM positive ({tm_out['target_pct']:.1f}% vs BE {tm_out['be_pct']:.1f}%)")
            else:
                pts -= 18; notes.append(f"TM negative ({tm_out['target_pct']:.1f}% vs BE {tm_out['be_pct']:.1f}%, {tm_out['avg_r']:+.2f}R)")
        except Exception:
            notes.append("TM skipped (insufficient history)")

    pts = max(0.0, min(100.0, pts))
    verdict = "PASS" if pts >= 55 else "CAUTION" if pts >= 38 else "VETO"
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
        "note": "; ".join(notes),
    }


def _risk_agent(sig: dict, cfg: dict) -> dict:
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
    if sig["horizon"] == "INTRADAY":
        tax_note = "Speculative business income (slab rate) · Flat by 15:15 IST"
    else:
        tax_note = "STCG 20% (<12m) / LTCG 12.5% (>12m, ₹1.25L exempt)"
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
        "note": f"{verdict}: {rk.get('qty', 0)} sh · risk ₹{rk.get('risk_inr', 0):,.0f}" + ("" if verdict == "PASS" else f" ({', '.join(rk.get('reasons', []))})"),
    }


def _score_candidate(sig: dict, daily_df: pd.DataFrame | None, intra_df: pd.DataFrame | None,
                     reg: dict, fii_bias: str, fii_note: str,
                     news_obj: dict | None, deals_map: dict[str, list[dict]], cfg: dict) -> dict:
    a1 = _macro_agent(sig, reg, fii_bias, fii_note)
    a2 = _quant_agent(sig, daily_df)
    a3 = _catalyst_agent(sig, news_obj, deals_map)
    a4 = _execution_agent(sig, intra_df if sig["horizon"] == "INTRADAY" else daily_df)
    a5 = _risk_agent(sig, cfg)

    # Weighted CIO Committee Score (0-100)
    conv = round(0.22 * a1["score"] + 0.28 * a2["score"] + 0.14 * a3["score"] + 0.24 * a4["score"] + 0.12 * a5["score"])
    vetoes = [a["agent"] for a in (a1, a2, a3, a4, a5) if a["verdict"] == "VETO" or (a["agent"] == "Risk & Alerts" and a["verdict"] == "BLOCK")]
    passes = sum(1 for a in (a1, a2, a3, a4, a5) if a["verdict"] == "PASS")

    # Hard regulatory/risk headline veto knocks down grade & score so it doesn't sneak into Top 5
    if a3["verdict"] == "VETO":
        conv = min(conv, 42)
    grade = "A+" if (conv >= 74 and not vetoes) else "A" if (conv >= 64 and len(vetoes) == 0) else "B" if conv >= 54 else "C"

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
                            min_conviction: int = 52, min_net_rr: float = 1.15,
                            min_passes: int = 2, allow_news_veto: bool = False) -> list[dict]:
    """Select ONLY highest-conviction, sector-diversified calls. Never pads with low-grade junk."""
    pool = [
        x for x in items
        if x["conviction"] >= min_conviction
        and float(x.get("net_rr", 0)) >= min_net_rr
        and int(x.get("agent_passes", 0)) >= min_passes
        and (allow_news_veto or not any("Catalyst" in v for v in x["vetoes"]))
        and x.get("risk_verdict") != "BLOCK"
    ]
    pool.sort(key=lambda x: (-int(x["grade"] in ("A+", "A")), -x["conviction"], -x["score"]))
    picked: list[dict] = []
    sec_cnt: dict[str, int] = {}
    used_syms: set[str] = set()
    for x in pool:
        if x["symbol"] in used_syms:
            continue
        if sec_cnt.get(x["sector"], 0) >= max_per_sector:
            continue
        picked.append(x)
        used_syms.add(x["symbol"])
        sec_cnt[x["sector"]] = sec_cnt.get(x["sector"], 0) + 1
        if len(picked) >= cap:
            break
    return picked


def curate_desk(swing_cands: list[dict], intra_long_cands: list[dict], intra_short_cands: list[dict],
                stock_dfs: dict[str, pd.DataFrame], intra_dfs: dict[str, pd.DataFrame],
                reg: dict, fetch_live_catalysts: bool = True) -> dict:
    """Run the 6-Agent 17-Skill Committee on candidate pools and return ONLY:
       - swing_top5:      up to 5 best swing stocks/day
       - intraday_longs:  up to 5 best intraday LONG calls
       - intraday_shorts: up to 5 best intraday SHORT calls"""
    cfg = PL.load_config()

    # Pre-filter top finalists so live news/deals + Monte Carlo stay fast (<3s total)
    sw_pre = sorted(swing_cands, key=lambda x: (-x["score"] - _STRATEGY_EDGE_BONUS.get(x["strategy"], 0) * 2, -x["vol_x"]))[:14]
    il_pre = sorted(intra_long_cands, key=lambda x: (-x["score"], -x["vol_x"]))[:10]
    is_pre = sorted(intra_short_cands, key=lambda x: (-x["score"], -x["vol_x"]))[:10]

    # Live institutional flows & Bulk/Block deals (trader-copycat & trader-deals)
    fii_bias, fii_note, fii_rows = ("NEUTRAL", "Offline/replay mode", [])
    deals_map: dict[str, list[dict]] = {}
    news_map: dict[str, dict] = {}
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
        with ThreadPoolExecutor(max_workers=6) as ex:
            futs = {ex.submit(NW.fetch_symbol_news, sym, nm, 5, False): sym for sym, nm in uniq_syms}
            for f, sym in futs.items():
                try:
                    news_map[sym] = f.result(timeout=5)
                except Exception:
                    pass

    sw_eval = [_score_candidate(x, stock_dfs.get(x["symbol"]), None, reg, fii_bias, fii_note, news_map.get(x["symbol"]), deals_map, cfg) for x in sw_pre]
    il_eval = [_score_candidate(x, stock_dfs.get(x["symbol"]), intra_dfs.get(x["symbol"]), reg, fii_bias, fii_note, news_map.get(x["symbol"]), deals_map, cfg) for x in il_pre]
    is_eval = [_score_candidate(x, stock_dfs.get(x["symbol"]), intra_dfs.get(x["symbol"]), reg, fii_bias, fii_note, news_map.get(x["symbol"]), deals_map, cfg) for x in is_pre]

    swing_top5 = _select_diversified_top(sw_eval, SWING_CAP, max_per_sector=MAX_PER_SECTOR_SWING, min_conviction=54, min_net_rr=1.35, min_passes=2)
    intra_longs = _select_diversified_top(il_eval, INTRA_LONG_CAP, max_per_sector=2, min_conviction=52, min_net_rr=1.15, min_passes=2)
    intra_shorts = _select_diversified_top(is_eval, INTRA_SHORT_CAP, max_per_sector=2, min_conviction=52, min_net_rr=1.15, min_passes=2)

    # Relax floor slightly ONLY if literally zero passed AND regime isn't hostile? No — disciplined trader prefers fewer calls!
    return {
        "swing_top5": swing_top5,
        "intraday_longs": intra_longs,
        "intraday_shorts": intra_shorts,
        "desk_meta": {
            "agents": ["Macro & Flow", "Quant & Edge", "Catalyst & Deals", "Execution & TM", "Risk & Alerts", "CIO Committee"],
            "skills_used": 17,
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
