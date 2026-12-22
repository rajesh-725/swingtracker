"""Price, Stop, Target & 15:15 IST Flat-By Alerts (trader-alerts equivalent).
Evaluates active alerts live against latest scanned prices."""
import json
import time

from .market import DATA, now_ist

ALERTS_PATH = DATA / "alerts.json"


def load_alerts() -> list[dict]:
    if ALERTS_PATH.exists():
        try:
            d = json.loads(ALERTS_PATH.read_text(encoding="utf-8"))
            if isinstance(d, list):
                return d
        except Exception:
            pass
    return []


def _save_alerts(items: list[dict]) -> None:
    ALERTS_PATH.write_text(json.dumps(items, indent=2), encoding="utf-8")


def add_alert(symbol: str, cond: str, price: float, note: str = "") -> dict:
    cond = cond.upper().strip()
    if cond not in ("ABOVE", "BELOW", "STOP", "TARGET"):
        raise ValueError("Alert condition must be ABOVE, BELOW, STOP, or TARGET.")
    item = {
        "id": f"AL-{symbol.upper()}-{int(time.time() * 1000)}",
        "symbol": symbol.upper().replace(".NS", "").strip(),
        "condition": cond,
        "price": round(float(price), 2),
        "note": note.strip(),
        "status": "ACTIVE",
        "created_at": now_ist().strftime("%Y-%m-%d %H:%M IST"),
        "triggered_at": None,
        "triggered_price": None,
    }
    items = load_alerts()
    items.insert(0, item)
    _save_alerts(items)
    return item


def delete_alert(alert_id: str) -> bool:
    items = load_alerts()
    nxt = [a for a in items if a["id"] != alert_id]
    if len(nxt) == len(items):
        return False
    _save_alerts(nxt)
    return True


def evaluate_alerts(ltp_map: dict[str, float]) -> dict:
    """Check all ACTIVE alerts against current prices + NSE session bell / 15:15 flat-by alerts."""
    items = load_alerts()
    changed = False
    now = now_ist()
    ts_str = now.strftime("%Y-%m-%d %H:%M IST")
    mins = now.hour * 60 + now.minute
    bell_alerts = []
    if now.weekday() < 5:
        if 555 <= mins < 570:
            bell_alerts.append("OPENING AUCTION (09:15–09:30 IST): Avoid chasing opening wicks.")
        if 900 <= mins <= 920:
            bell_alerts.append("FLAT-BY WARNING (15:00–15:20 IST): Close intraday MIS positions before auto-square-off.")

    for a in items:
        if a["status"] != "ACTIVE":
            continue
        px = ltp_map.get(a["symbol"])
        if px is None:
            continue
        hit = (
            (a["condition"] in ("ABOVE", "TARGET") and px >= a["price"])
            or (a["condition"] in ("BELOW", "STOP") and px <= a["price"])
        )
        if hit:
            a["status"] = "TRIGGERED"
            a["triggered_at"] = ts_str
            a["triggered_price"] = round(float(px), 2)
            changed = True

    if changed:
        _save_alerts(items)
    return {
        "alerts": items,
        "active_count": sum(1 for a in items if a["status"] == "ACTIVE"),
        "triggered_count": sum(1 for a in items if a["status"] == "TRIGGERED"),
        "session_alerts": bell_alerts,
    }
