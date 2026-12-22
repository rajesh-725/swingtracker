"""Portfolio Tools adapted from Jakeschincariol/trader-skill v1 for India (NSE):
  1. trader-copycat   -> FII/DII daily cash flows + weight-capped Momentum Leaders basket
  2. trader-rebalance -> Current holdings vs target weights -> whole-share drift orders
  3. trader-tax       -> Indian STCG (20%, <365d) vs LTCG (12.5%, >365d, ₹1.25L exempt) & loss-harvest check"""
from datetime import datetime

import pandas as pd

from . import market as M
from . import screener as SCR

STCG_RATE = 0.20          # India equity delivery STCG (< 12 months)
LTCG_RATE = 0.125         # India equity delivery LTCG (>= 12 months)
LTCG_EXEMPT_INR = 125_000.0
INTRA_TAX_NOTE = "Intraday equity P&L is treated as speculative business income (slab rate)."


def fii_dii_and_basket(stock_dfs: dict[str, pd.DataFrame], nifty_df: pd.DataFrame | None,
                       budget_inr: float = 500_000.0, top_n: int = 8,
                       cash_buffer_pct: float = 10.0, max_cap_pct: float = 20.0) -> dict:
    """Fetches public NSE FII/DII net cash flows + builds a re-normalized capped RS-leader basket."""
    fii_dii = []
    try:
        rows = M.nse_json("fiidiiTradeReact", timeout=8)
        if isinstance(rows, list):
            for r in rows:
                fii_dii.append({
                    "category": r.get("category"), "date": r.get("date"),
                    "buy_cr": r.get("buyValue"), "sell_cr": r.get("sellValue"), "net_cr": r.get("netValue"),
                })
    except Exception:
        pass

    scr = SCR.screen_universe(stock_dfs, nifty_df, {"min_rs63": 5.0, "uptrend_only": True, "min_turnover_cr": 25.0})
    picks = scr["matches"][:max(3, min(15, int(top_n)))]
    if not picks:
        picks = SCR.screen_universe(stock_dfs, nifty_df, {"min_turnover_cr": 25.0})["matches"][:max(3, min(15, int(top_n)))]

    # Iterative weight-capping & renormalization (from trader-skill/trader-budget/size.py)
    raw_w = [max(1.0, p["rank_score"]) for p in picks]
    total_w = sum(raw_w) or 1.0
    weights = [w / total_w * 100.0 for w in raw_w]
    for _ in range(8):
        excess = sum(max(0.0, w - max_cap_pct) for w in weights)
        if excess <= 0.01:
            break
        capped = [min(w, max_cap_pct) for w in weights]
        free_idx = [i for i, w in enumerate(capped) if w < max_cap_pct - 0.01]
        if not free_idx:
            weights = capped
            break
        free_sum = sum(capped[i] for i in free_idx) or 1.0
        for i in free_idx:
            capped[i] += excess * (capped[i] / free_sum)
        weights = capped

    investable = budget_inr * (1.0 - cash_buffer_pct / 100.0)
    basket = []
    deployed = 0.0
    for p, w in zip(picks, weights):
        alloc = investable * (w / 100.0)
        qty = int(alloc // max(p["ltp"], 1.0))
        cost = qty * p["ltp"]
        deployed += cost
        basket.append({
            "symbol": p["symbol"], "sector": p["sector"], "ltp": p["ltp"], "rs63": p["rs63"],
            "weight_pct": round(w, 1), "target_inr": round(alloc), "qty": qty, "actual_inr": round(cost),
        })

    return {
        "fii_dii": fii_dii,
        "budget_inr": round(budget_inr),
        "cash_buffer_inr": round(budget_inr * cash_buffer_pct / 100.0),
        "idle_inr": round(investable - deployed),
        "basket": basket,
        "note": "Copycat Momentum Basket re-normalized with iterative max-position cap (trader-copycat/budget pattern).",
    }


def rebalance_plan(holdings: list[dict], target_basket: list[dict], ltp_map: dict[str, float],
                   band_pct: float = 2.0) -> dict:
    """Compare current holdings vs target basket weights -> exact Buy/Trim whole-share drift orders."""
    cur_val_map: dict[str, float] = {}
    for h in holdings:
        sym = str(h["symbol"]).upper()
        px = ltp_map.get(sym) or float(h.get("price", 0))
        cur_val_map[sym] = cur_val_map.get(sym, 0.0) + int(h.get("qty", 0)) * px
    total_val = sum(cur_val_map.values())
    if total_val <= 0:
        return {"total_val": 0, "band_pct": band_pct, "orders": [], "note": "Add current holdings to compute rebalance drift orders."}

    tgt_map = {b["symbol"]: float(b["weight_pct"]) for b in target_basket}
    syms = sorted(set(cur_val_map.keys()) | set(tgt_map.keys()))
    orders = []
    for sym in syms:
        px = ltp_map.get(sym) or next((b["ltp"] for b in target_basket if b["symbol"] == sym), 0)
        if px <= 0:
            continue
        cur_inr = cur_val_map.get(sym, 0.0)
        cur_w = cur_inr / total_val * 100.0
        tgt_w = tgt_map.get(sym, 0.0)
        drift = tgt_w - cur_w
        if abs(drift) < band_pct:
            action, qty = "HOLD", 0
        else:
            diff_inr = (drift / 100.0) * total_val
            qty = int(abs(diff_inr) // px)
            action = "BUY" if drift > 0 and qty > 0 else "SELL" if drift < 0 and qty > 0 else "HOLD"
        orders.append({
            "symbol": sym, "ltp": round(px, 2), "cur_pct": round(cur_w, 1), "tgt_pct": round(tgt_w, 1),
            "drift_pct": round(drift, 1), "action": action, "qty": qty, "est_inr": round(qty * px),
        })
    orders.sort(key=lambda x: -abs(x["drift_pct"]))
    return {"total_val": round(total_val), "band_pct": band_pct, "orders": orders}


def indian_tax_summary(closed_trades: list[dict], open_trades: list[dict], ltp_map: dict[str, float]) -> dict:
    """Estimate Indian equity STCG (20%), LTCG (12.5% above ₹1.25L), and tax-loss harvesting candidates."""
    stcg = ltcg = intra = 0.0
    today = datetime.now(M.IST).date()
    for t in closed_trades:
        pnl = float(t.get("pnl_inr", 0))
        if t.get("horizon") == "INTRADAY":
            intra += pnl
            continue
        try:
            d_in = datetime.fromisoformat(str(t.get("date"))[:10]).date()
            d_out = datetime.fromisoformat(str(t.get("exit_date") or today)[:10]).date()
            days = (d_out - d_in).days
        except Exception:
            days = 30
        if days >= 365:
            ltcg += pnl
        else:
            stcg += pnl

    stcg_tax = round(max(0.0, stcg) * STCG_RATE)
    ltcg_taxable = max(0.0, ltcg - LTCG_EXEMPT_INR)
    ltcg_tax = round(ltcg_taxable * LTCG_RATE)

    harvest = []
    for t in open_trades:
        if t.get("horizon") == "INTRADAY":
            continue
        px = ltp_map.get(t["symbol"])
        if px is None:
            continue
        unr = (px - float(t["entry"])) * (1.0 if t.get("direction") == "LONG" else -1.0) * int(t.get("qty", 0))
        if unr < -500:
            harvest.append({"symbol": t["symbol"], "unrealized_inr": round(unr), "potential_tax_offset": round(abs(unr) * STCG_RATE)})

    return {
        "stcg_gain_inr": round(stcg), "stcg_est_tax": stcg_tax, "stcg_rate_pct": 20.0,
        "ltcg_gain_inr": round(ltcg), "ltcg_exempt_left": round(max(0.0, LTCG_EXEMPT_INR - max(0.0, ltcg))),
        "ltcg_est_tax": ltcg_tax, "ltcg_rate_pct": 12.5,
        "intraday_speculative_inr": round(intra),
        "total_delivery_est_tax": stcg_tax + ltcg_tax,
        "harvest_candidates": harvest,
        "note": f"Indicative estimates only (not tax advice). {INTRA_TAX_NOTE}",
    }
