"""NSE News & Corporate Announcements Monitor (trader-news equivalent).
Zero extra dependencies: parses Google News India RSS via stdlib xml.etree.ElementTree
plus NSE corporate announcements API with polite disk caching."""
import email.utils
import urllib.parse
import xml.etree.ElementTree as ET

from . import market as M

TAGS = [
    ("EARNINGS", ("result", "quarter", "q1", "q2", "q3", "q4", "profit", "revenue", "ebitda", "pat", "guidance")),
    ("ORDER/DEAL", ("order", "contract", "win", "bag", "acquir", "merger", "deal", "stake", "partnership", "mou")),
    ("REGULATORY", ("sebi", "rbi", "fda", "usfda", "penalty", "notice", "tax", "probe", "court", "ban")),
    ("CORP_ACTION", ("dividend", "split", "bonus", "buyback", "rights", "agm", "board meeting", "fundrais")),
    ("RISK", ("resign", "downgrade", "default", "fraud", "raid", "loss", "crash", "recall", "warning")),
]


def _tag_headline(title: str) -> list[str]:
    low = title.lower()
    hits = [tag for tag, kws in TAGS if any(k in low for k in kws)]
    return hits or ["NEWS"]


def fetch_symbol_news(symbol: str, company_name: str | None = None, limit: int = 8, fresh: bool = False) -> dict:
    sym = symbol.upper().replace(".NS", "").strip()
    key = f"news_{sym}"
    if not fresh:
        c = M.cache_get(key, 1800)
        if c is not None:
            return c

    items: list[dict] = []
    # 1. NSE official corporate announcements
    try:
        rows = M.nse_json(f"corporate-announcements?index=equities&symbol={urllib.parse.quote(sym)}", timeout=8)
        if isinstance(rows, list):
            for r in rows[:6]:
                title = str(r.get("desc") or r.get("attchmntText") or "").strip()
                if not title:
                    continue
                items.append({
                    "source": "NSE Filing",
                    "title": title[:160],
                    "time": str(r.get("an_dt") or ""),
                    "url": str(r.get("attchmntFile") or ""),
                    "tags": _tag_headline(title),
                })
    except Exception:
        pass

    # 2. Google News India RSS (reliable free public feed)
    query = f"{company_name or sym} NSE stock India"
    rss_url = f"https://news.google.com/rss/search?q={urllib.parse.quote(query)}&hl=en-IN&gl=IN&ceid=IN:en"
    try:
        raw = M._read_url(rss_url, {"User-Agent": M.UA}, timeout=8)
        root = ET.fromstring(raw)
        for it in root.findall("./channel/item")[:limit]:
            title = (it.findtext("title") or "").strip()
            link = (it.findtext("link") or "").strip()
            pub = (it.findtext("pubDate") or "").strip()
            src = (it.findtext("source") or "News").strip()
            try:
                dt = email.utils.parsedate_to_datetime(pub).astimezone(M.IST).strftime("%d %b %H:%M")
            except Exception:
                dt = pub[:16]
            if title:
                items.append({
                    "source": src,
                    "title": title[:160],
                    "time": dt,
                    "url": link,
                    "tags": _tag_headline(title),
                })
    except Exception:
        pass

    # Flag high-risk event headlines
    risk_hits = sum(1 for x in items if "RISK" in x["tags"] or "REGULATORY" in x["tags"])
    earnings_hits = sum(1 for x in items if "EARNINGS" in x["tags"])
    out = {
        "symbol": sym,
        "count": len(items),
        "risk_flag": risk_hits > 0,
        "earnings_flag": earnings_hits > 0,
        "items": items[:limit],
    }
    M.cache_set(key, out)
    return out
