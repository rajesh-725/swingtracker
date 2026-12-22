"""NSE Institutional & Insider Activity Tracker (trader-deals — India equivalent of trader-pelosi).
Fetches public NSE Bulk Deals, Block Deals & Large-Order disclosures with polite caching."""
from . import market as M


def fetch_deals(fresh: bool = False) -> dict:
    key = "nse_deals_latest"
    if not fresh:
        c = M.cache_get(key, 3600)
        if c is not None:
            return c

    bulk: list[dict] = []
    block: list[dict] = []
    status = "LIVE"
    try:
        d1 = M.nse_json("snapshot-capital-market-largedeal", timeout=10)
        if isinstance(d1, dict):
            for r in (d1.get("BULK_DEALS_DATA") or [])[:20]:
                bulk.append({
                    "symbol": r.get("symbol", ""),
                    "client": str(r.get("clientName", ""))[:36],
                    "side": str(r.get("buySell", "")).upper(),
                    "qty": r.get("qty"),
                    "price": r.get("watp"),
                    "date": r.get("date", ""),
                })
            for r in (d1.get("BLOCK_DEALS_DATA") or [])[:20]:
                block.append({
                    "symbol": r.get("symbol", ""),
                    "client": str(r.get("clientName", ""))[:36],
                    "side": str(r.get("buySell", "")).upper(),
                    "qty": r.get("qty"),
                    "price": r.get("watp"),
                    "date": r.get("date", ""),
                })
    except Exception:
        status = "UNAVAILABLE"

    if not bulk and not block:
        stale = M.cache_get(key, -1)
        if stale and (stale.get("bulk") or stale.get("block")):
            return {**stale, "status": "CACHE"}

    out = {
        "status": status,
        "updated_at": M.now_ist().strftime("%Y-%m-%d %H:%M IST"),
        "bulk": bulk,
        "block": block,
        "note": "Public NSE large-deal disclosures (Bulk & Block deals) — India equivalent of trader-pelosi."
        if (bulk or block)
        else "NSE large-deal endpoint unavailable right now (often rate-limited outside market hours). Zero data fabricated.",
    }
    if bulk or block:
        M.cache_set(key, out)
    return out
