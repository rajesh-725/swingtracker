"""day-trader-skill Safety Pipeline:
  Exit Planner -> Whole-Share Position Sizer -> SHA-Fingerprinted Risk Gate (PASS/BLOCK)
  -> Explicit single-order 'yes' Approval Log -> Journal Intelligence (Prompt 1 #7).
Paper trading only. Append-only audit trail synced to data/journal/swingtracker-journal.md."""
import csv
import hashlib
import io
import json
import os
from datetime import datetime

from . import structure as S
from .market import DATA, IST, JOURNAL_DIR

CFG_PATH = DATA / "risk_config.json"
RISK_PATH = DATA / "risk_verdicts.json"
TRADES_PATH = DATA / "paper_trades.json"
JOURNAL_MD = JOURNAL_DIR / "swingtracker-journal.md"


def load_config() -> dict:
    if CFG_PATH.exists():
        try:
            return json.loads(CFG_PATH.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {
        "capital_inr": float(os.environ.get("SWINGTRACKER_CAPITAL_INR", "500000")),
        "cash_buffer_pct": 10.0,
        "max_risk_pct": float(os.environ.get("SWINGTRACKER_MAX_RISK_PCT", "1.0")),
        "max_daily_loss_pct": float(os.environ.get("SWINGTRACKER_MAX_DAILY_LOSS_PCT", "3.0")),
        "max_position_pct": 25.0,
        "max_positions": int(os.environ.get("SWINGTRACKER_MAX_POSITIONS", "5")),
        "min_rr": 1.5,
        "paper_only": True,
    }


def save_config(cfg: dict) -> dict:
    CFG_PATH.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
    return cfg


def load_trades() -> list[dict]:
    if TRADES_PATH.exists():
        try:
            return json.loads(TRADES_PATH.read_text(encoding="utf-8"))
        except Exception:
            pass
    return []


def _save_trades(trades: list[dict]) -> None:
    TRADES_PATH.write_text(json.dumps(trades, indent=2), encoding="utf-8")
    intel = intelligence(trades)
    lines = [
        "# SwingTracker — Paper Trade & Approval Journal",
        "",
        f"> Updated: `{datetime.now(IST).isoformat()[:19]} IST` · Paper-Only · Fingerprinted Approval Required",
        "",
        f"- **Closed:** {intel['closed']} (Open: {intel['open']}) · **Win %:** {intel['win_pct']}% · **Net P&L:** ₹{intel['net_pnl']:,.0f} · **PF:** {intel['pf']} · **Expectancy:** {intel['expectancy_r']:+.2f}R",
        "",
        "| Date (IST) | Symbol | Hor | Dir | Strategy | Entry | SL | Target | Exit | Qty | P&L (₹) | R | Status |",
        "| :--- | :--- | :---: | :---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | :---: | :---: |",
    ]
    for t in trades:
        lines.append(f"| {t['date']} | {t['symbol']} | {t['horizon']} | {t['direction']} | {t['strategy']} | {t['entry']:.1f} | {t['stop']:.1f} | {t['target']:.1f} | {t.get('exit', '-')} | {t['qty']} | {t['pnl_inr']:.0f} | {t['r_mult']:.2f}R | {t['status']} |")
    JOURNAL_MD.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _fingerprint(order: dict) -> str:
    payload = json.dumps({
        "symbol": order["symbol"], "horizon": order["horizon"], "direction": order["direction"],
        "entry": round(float(order["entry"]), 2), "stop": round(float(order["stop"]), 2),
        "target": round(float(order["target"]), 2), "qty": int(order["qty"]),
    }, sort_keys=True)
    return hashlib.sha256(payload.encode()).hexdigest()[:16]


def check_risk(inp: dict) -> dict:
    """Whole-share position sizer + mechanical risk gate (from day-trader-skill/size.py & check.py)."""
    cfg = load_config()
    trades = load_trades()
    today = datetime.now(IST).date().isoformat()
    sym = str(inp["symbol"]).upper()
    horizon = str(inp.get("horizon", "SWING")).upper()
    direction = str(inp.get("direction", "LONG")).upper()
    entry, stop, target = float(inp["entry"]), float(inp["stop"]), float(inp["target"])
    sgn = 1.0 if direction == "LONG" else -1.0
    rps = (entry - stop) * sgn
    rew = (target - entry) * sgn
    blocks, warns = [], []

    if rps <= 0: blocks.append("Stop-loss must sit on the protective side of entry.")
    if rew <= 0: blocks.append("Target must sit on the profitable side of entry.")
    if entry > 0 and abs(rps) / entry < 0.001: blocks.append("Stop < 0.10% from entry (inside spread noise).")
    if horizon == "SWING" and direction == "SHORT": warns.append("NSE CNC delivery cannot short — use Futures/Options for swing shorts.")

    cap = float(cfg["capital_inr"])
    max_loss = cap * cfg["max_risk_pct"] / 100.0
    max_pos = cap * cfg["max_position_pct"] / 100.0
    usable = cap * (1.0 - cfg["cash_buffer_pct"] / 100.0)
    open_t = [t for t in trades if t["status"] == "OPEN"]
    open_not = sum(t["notional"] for t in open_t)
    avail = max(0.0, usable - open_not)

    qty = 0
    if rps > 0:
        qty = int(inp["qty"]) if inp.get("qty") and int(inp["qty"]) > 0 else max(0, min(int(max_loss // rps), int(max_pos // entry), int(avail // entry)))
    notional = qty * entry
    risk_inr = qty * max(0.0, rps)
    rr = rew / rps if rps > 0 else 0.0
    cost_inr = notional * S.indian_cost_frac(horizon, max(notional, 10_000))
    daily_risk = sum(t["risk_inr"] for t in trades if t["date"] == today)
    max_daily = cap * cfg["max_daily_loss_pct"] / 100.0

    if qty <= 0: blocks.append("Position size is 0 (stop too wide or insufficient cash buffer).")
    if risk_inr > max_loss * 1.02: blocks.append(f"Risk ₹{risk_inr:,.0f} exceeds per-trade cap ₹{max_loss:,.0f}.")
    if daily_risk + risk_inr > max_daily: blocks.append(f"Daily risk ₹{daily_risk + risk_inr:,.0f} exceeds cap ₹{max_daily:,.0f}.")
    if len(open_t) >= cfg["max_positions"]: blocks.append(f"Max concurrent positions reached ({len(open_t)}/{cfg['max_positions']}).")
    if any(t["symbol"] == sym for t in open_t): blocks.append(f"Open position already exists for {sym}.")
    if rr < cfg["min_rr"]: blocks.append(f"Reward:Risk {rr:.2f} below min {cfg['min_rr']:.2f}.")
    if notional > avail: blocks.append(f"Notional ₹{notional:,.0f} dips into cash buffer (avail ₹{avail:,.0f}).")

    fp = _fingerprint({"symbol": sym, "horizon": horizon, "direction": direction, "entry": entry, "stop": stop, "target": target, "qty": qty})
    verdict = "PASS" if not blocks else "BLOCK"
    res = {
        "verdict": verdict, "fingerprint": fp, "qty": qty, "notional": round(notional),
        "risk_inr": round(risk_inr), "risk_pct": round(risk_inr / cap * 100, 2) if cap else 0,
        "reward_inr": round(qty * max(0.0, rew)), "rr": round(rr, 2), "cost_inr": round(cost_inr),
        "daily_risk_used": round(daily_risk), "blocks": blocks, "warnings": warns,
    }
    if verdict == "PASS":
        vmap = json.loads(RISK_PATH.read_text(encoding="utf-8")) if RISK_PATH.exists() else {}
        vmap[fp] = {"symbol": sym, "date": today, "verdict": "PASS"}
        RISK_PATH.write_text(json.dumps(vmap, indent=2), encoding="utf-8")
    return res


def approve_order(inp: dict) -> dict:
    """Requires literal 'yes' reply for a SINGLE fingerprinted order (day-trader-skill/ticket.py)."""
    reply = str(inp.get("reply", "")).strip().lower()
    if reply not in ("yes", "y"):
        return {"ok": False, "error": "Approval requires literal 'yes' for this single order (no 'ok', 'sure', or batch approval)."}
    chk = check_risk(inp)
    if chk["verdict"] != "PASS":
        return {"ok": False, "error": "Risk gate BLOCKED order: " + " | ".join(chk["blocks"]), "risk": chk}
    now = datetime.now(IST)
    trade = {
        "id": f"{inp['symbol'].upper()}-{int(now.timestamp())}",
        "symbol": inp["symbol"].upper(), "horizon": inp.get("horizon", "SWING").upper(),
        "direction": inp.get("direction", "LONG").upper(), "strategy": inp.get("strategy", "Manual"),
        "date": now.date().isoformat(), "hour_ist": now.hour,
        "entry": round(float(inp["entry"]), 2), "stop": round(float(inp["stop"]), 2),
        "target": round(float(inp["target"]), 2), "qty": chk["qty"],
        "notional": chk["notional"], "risk_inr": chk["risk_inr"], "cost_inr": chk["cost_inr"],
        "fingerprint": chk["fingerprint"], "approved_reply": reply,
        "status": "OPEN", "pnl_inr": 0, "r_mult": 0, "notes": inp.get("notes", ""),
    }
    trades = load_trades()
    trades.insert(0, trade)
    _save_trades(trades)
    return {"ok": True, "trade": trade, "risk": chk}


def close_trade(trade_id: str, exit_price: float) -> dict | None:
    trades = load_trades()
    for t in trades:
        if t["id"] == trade_id:
            sgn = 1.0 if t["direction"] == "LONG" else -1.0
            cost = t["notional"] * S.indian_cost_frac(t["horizon"], max(t["notional"], 10_000))
            pnl = (exit_price - t["entry"]) * sgn * t["qty"] - cost
            t.update({"status": "CLOSED", "exit": round(exit_price, 2), "cost_inr": round(cost),
                      "pnl_inr": round(pnl), "r_mult": round(pnl / max(1.0, t["risk_inr"]), 2)})
            _save_trades(trades)
            return t
    return None


def delete_trade(trade_id: str) -> bool:
    trades = load_trades()
    nxt = [t for t in trades if t["id"] != trade_id]
    if len(nxt) == len(trades):
        return False
    _save_trades(nxt)
    return True


def import_csv(text: str) -> int:
    rdr = csv.DictReader(io.StringIO(text.strip()))
    trades = load_trades()
    n = 0
    for row in rdr:
        r = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
        sym = r.get("symbol", "").upper()
        if not sym or not r.get("entry"):
            continue
        ep = float(r["entry"])
        sl = float(r.get("stop") or ep * 0.98)
        tp = float(r.get("target") or ep + 2 * abs(ep - sl))
        qty = max(1, int(float(r.get("qty") or 10)))
        d = "SHORT" if "SHORT" in r.get("direction", "LONG").upper() else "LONG"
        h = "INTRADAY" if "INTRA" in r.get("horizon", "SWING").upper() else "SWING"
        ex = float(r["exit"]) if r.get("exit") else None
        sgn = 1.0 if d == "LONG" else -1.0
        notional = ep * qty
        risk = max(1.0, abs(ep - sl) * qty)
        cost = notional * S.indian_cost_frac(h, max(notional, 10_000))
        pnl = ((ex - ep) * sgn * qty - cost) if ex is not None else 0.0
        trades.insert(0, {
            "id": f"CSV-{sym}-{n}-{int(datetime.now().timestamp())}",
            "symbol": sym, "horizon": h, "direction": d, "strategy": r.get("strategy") or "Imported",
            "date": (r.get("date") or datetime.now(IST).date().isoformat())[:10],
            "hour_ist": int(r.get("hour") or 10), "entry": ep, "stop": sl, "target": tp, "qty": qty,
            "notional": round(notional), "risk_inr": round(risk), "cost_inr": round(cost),
            "exit": ex, "status": "CLOSED" if ex is not None else "OPEN",
            "pnl_inr": round(pnl), "r_mult": round(pnl / risk, 2), "notes": r.get("notes", ""),
        })
        n += 1
    if n:
        _save_trades(trades)
    return n


def intelligence(trades: list[dict]) -> dict:
    """Trading Journal Intelligence Analyst (Prompt 1 #7)."""
    cl = [t for t in trades if t["status"] == "CLOSED"]
    wins = [t for t in cl if t["pnl_inr"] > 0]
    losses = [t for t in cl if t["pnl_inr"] <= 0]
    gw = sum(t["pnl_inr"] for t in wins)
    gl = abs(sum(t["pnl_inr"] for t in losses))
    def _grp(fn):
        m = {}
        for t in cl:
            m.setdefault(fn(t), []).append(t)
        return sorted([{"key": k, "n": len(v), "win_pct": round(sum(1 for x in v if x["pnl_inr"] > 0) / len(v) * 100),
                        "pnl": round(sum(x["pnl_inr"] for x in v)), "avg_r": round(sum(x["r_mult"] for x in v) / len(v), 2)}
                       for k, v in m.items()], key=lambda x: -x["pnl"])
    by_strat = _grp(lambda t: t["strategy"])
    by_hour = _grp(lambda t: f"{int(t.get('hour_ist', 10)):02d}:00")
    mistakes, actions = [], []
    if not cl:
        actions.append("Approve paper trades from Today's Picks or import your CSV journal to unlock setup/hour analytics.")
    else:
        if by_strat and by_strat[-1]["pnl"] < 0:
            mistakes.append(f"Weakest setup: '{by_strat[-1]['key']}' lost ₹{abs(by_strat[-1]['pnl']):,} ({by_strat[-1]['win_pct']}% win).")
            actions.append(f"Tighten gates or pause '{by_strat[-1]['key']}' until expectancy > 0.")
        if by_strat and by_strat[0]["pnl"] > 0:
            actions.append(f"Focus capital on '{by_strat[0]['key']}' (+₹{by_strat[0]['pnl']:,}, {by_strat[0]['avg_r']:+.2f}R avg).")
        big_l = sum(1 for t in cl if t["r_mult"] < -1.15)
        if big_l:
            mistakes.append(f"{big_l} trade(s) exceeded -1.15R (stop slippage, gap risk, or widened stops).")
            actions.append("Enforce hard stops; never widen SL after entry.")
        weak_h = sorted(by_hour, key=lambda x: x["pnl"])[0] if by_hour else None
        if weak_h and weak_h["pnl"] < 0 and weak_h["n"] >= 2:
            mistakes.append(f"Weakest IST hour: {weak_h['key']} (₹{weak_h['pnl']:,}, {weak_h['win_pct']}% win).")
            actions.append(f"Avoid or cut size on entries at {weak_h['key']} IST.")
    return {
        "total": len(trades), "open": len(trades) - len(cl), "closed": len(cl),
        "wins": len(wins), "losses": len(losses),
        "win_pct": round(len(wins) / len(cl) * 100) if cl else 0,
        "net_pnl": round(sum(t["pnl_inr"] for t in cl)),
        "pf": round(gw / gl, 2) if gl > 0 else None,
        "expectancy_r": round(sum(t["r_mult"] for t in cl) / len(cl), 2) if cl else 0,
        "by_strategy": by_strat, "by_hour": by_hour, "mistakes": mistakes, "actions": actions,
    }
