"""IST market clock, polite Yahoo Finance (query2 -> query1 fallback, spark + v8),
NSE India public API helpers with cookie warmup, and lightweight JSON/pickle disk cache."""
import gzip
import http.cookiejar
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

IST = ZoneInfo("Asia/Kolkata")
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
CACHE = DATA / "py_cache"
JOURNAL_DIR = DATA / "journal"
for _p in (DATA, CACHE, JOURNAL_DIR):
    _p.mkdir(parents=True, exist_ok=True)

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
YAHOO_HOSTS = ("query2.finance.yahoo.com", "query1.finance.yahoo.com")
NSE_API = "https://www.nseindia.com/api"
CACHE_TTL_SEC = int(os.environ.get("SWINGTRACKER_CACHE_TTL_MIN", "30")) * 60

_nse_cj = http.cookiejar.CookieJar()
_nse_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_nse_cj))
_nse_warm_ts = 0.0


def _safe(key: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_-]", "_", key)


def cache_get(key: str, max_age_sec: int):
    p = CACHE / f"{_safe(key)}.json"
    if not p.exists():
        return None
    if max_age_sec >= 0 and time.time() - p.stat().st_mtime > max_age_sec:
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def cache_set(key: str, data) -> None:
    p = CACHE / f"{_safe(key)}.json"
    try:
        p.write_text(json.dumps(data, default=float), encoding="utf-8")
    except Exception:
        pass


def now_ist() -> datetime:
    return datetime.now(IST)


def session_bucket(t: datetime | None = None) -> str:
    t = t or now_ist()
    if t.weekday() >= 5:
        return "CLOSED"
    m = t.hour * 60 + t.minute
    if 540 <= m < 555:
        return "PRE-OPEN"
    if 555 <= m < 570:
        return "OPEN AUCTION"
    if 570 <= m < 675:
        return "MORNING DRIVE"
    if 675 <= m < 810:
        return "MIDDAY CHOP"
    if 810 <= m < 930:
        return "POWER HOUR"
    return "CLOSED"


def yahoo_ticker(sym: str) -> str:
    if sym.startswith("^") or "=" in sym or sym.endswith(".NS") or sym.endswith(".BO"):
        return sym
    return f"{sym}.NS"


def _read_url(url: str, headers: dict, timeout: int = 12, use_nse: bool = False) -> bytes:
    req = urllib.request.Request(url, headers=headers)
    opener = _nse_opener.open if use_nse else urllib.request.urlopen
    with opener(req, timeout=timeout) as r:
        raw = r.read()
        if r.headers.get("Content-Encoding") == "gzip":
            raw = gzip.decompress(raw)
        return raw


def _warm_nse() -> None:
    global _nse_warm_ts
    if time.time() - _nse_warm_ts < 600:
        return
    try:
        _read_url(
            "https://www.nseindia.com/",
            {"User-Agent": UA, "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9"},
            timeout=8,
            use_nse=True,
        )
        _nse_warm_ts = time.time()
    except Exception:
        pass


def nse_json(path_and_query: str, timeout: int = 12):
    _warm_nse()
    url = f"{NSE_API}/{path_and_query.lstrip('/')}"
    headers = {
        "User-Agent": UA,
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": "https://www.nseindia.com/",
    }
    return json.loads(_read_url(url, headers, timeout=timeout, use_nse=True).decode("utf-8"))


def get_json(url: str, timeout: int = 12):
    headers = {"User-Agent": UA, "Accept": "application/json"}
    return json.loads(_read_url(url, headers, timeout=timeout).decode("utf-8"))


def fetch_bars(sym: str, interval: str = "1d", rng: str | None = None, fresh: bool = False) -> tuple[pd.DataFrame, str]:
    """Fetch OHLCV DataFrame (UTC DatetimeIndex) from Yahoo v8 chart (query2 -> query1 fallback)."""
    rng = rng or ("2y" if interval == "1d" else "15d")
    ticker = yahoo_ticker(sym)
    key = f"yf_{ticker}_{interval}_{rng}"
    ttl = CACHE_TTL_SEC if interval == "1d" else 300

    rows = None if fresh else cache_get(key, ttl)
    src = "CACHE"
    if rows is None:
        last_err = None
        for host in YAHOO_HOSTS:
            url = f"https://{host}/v8/finance/chart/{urllib.parse.quote(ticker)}?interval={interval}&range={rng}&includePrePost=false"
            try:
                data = get_json(url, timeout=14)
                res = data["chart"]["result"][0]
                ts = res.get("timestamp") or []
                q = res["indicators"]["quote"][0]
                built = []
                for i, t in enumerate(ts):
                    o, h, l, c = q["open"][i], q["high"][i], q["low"][i], q["close"][i]
                    v = q.get("volume", [0] * len(ts))[i] or 0
                    if None in (o, h, l, c) or c <= 0:
                        continue
                    built.append([int(t), round(float(o), 2), round(float(h), 2), round(float(l), 2), round(float(c), 2), int(max(0, v))])
                if built:
                    rows = built
                    cache_set(key, rows)
                    src = "LIVE"
                    break
            except urllib.error.HTTPError as e:
                last_err = e
                if e.code == 429:
                    time.sleep(1.2)
            except Exception as e:
                last_err = e
        if rows is None:
            rows = cache_get(key, -1)  # stale fallback
            if rows is None:
                raise RuntimeError(f"Unable to fetch {ticker}: {last_err}")

    df = pd.DataFrame(rows, columns=["ts", "open", "high", "low", "close", "volume"])
    df.index = pd.to_datetime(df["ts"], unit="s", utc=True)
    if interval == "1d":
        df["date"] = df.index.tz_convert(IST).date
        df = df.drop_duplicates(subset=["date"], keep="last").drop(columns=["date"])
    return df.sort_index(), src


def fetch_spark_closes(symbols: list[str], interval: str = "1d", rng: str = "3mo") -> dict[str, list[float]]:
    """Stage-1 batch close fetcher (20 tickers per Yahoo spark request — from day-trader-skill/scan.py)."""
    out: dict[str, list[float]] = {}
    for i in range(0, len(symbols), 20):
        chunk = [yahoo_ticker(s) for s in symbols[i : i + 20]]
        qs = urllib.parse.urlencode({"symbols": ",".join(chunk), "interval": interval, "range": rng})
        for host in YAHOO_HOSTS:
            try:
                data = get_json(f"https://{host}/v7/finance/spark?{qs}", timeout=12)
                for item in data.get("spark", {}).get("result", []):
                    sym_raw = item.get("symbol", "")
                    sym = sym_raw[:-3] if sym_raw.endswith(".NS") else sym_raw
                    r0 = (item.get("response") or [{}])[0]
                    closes = (r0.get("indicators", {}).get("quote") or [{}])[0].get("close") or []
                    clean = [float(x) for x in closes if x is not None and x > 0]
                    if clean:
                        out[sym] = clean
                break
            except Exception:
                continue
        time.sleep(0.15)
    return out


def fetch_nse_quote(sym: str, fresh: bool = False) -> dict | None:
    key = f"nseq_{sym}"
    if not fresh:
        c = cache_get(key, 6 * 3600)
        if c:
            return c
    try:
        d = nse_json(f"NextApi/apiClient/GetQuoteApi?functionName=getSymbolData&marketType=N&series=EQ&symbol={urllib.parse.quote(sym)}")
        e = d["equityResponse"][0]
        si, ti, pi, md = e.get("secInfo") or {}, e.get("tradeInfo") or {}, e.get("priceInfo") or {}, e.get("metaData") or {}
        def _f(x):
            try:
                return float(str(x).replace(",", "").strip())
            except Exception:
                return None
        out = {
            "name": md.get("companyName"),
            "macro": si.get("macro"),
            "sector": si.get("sector"),
            "industry": si.get("industryInfo") or si.get("industry"),
            "basic": si.get("basicIndustry"),
            "index": si.get("index"),
            "pe": _f(si.get("pdSymbolPe")),
            "sector_pe": _f(si.get("pdSectorPe")),
            "mcap_cr": round(_f(ti.get("totalMarketCap")) / 1e7) if _f(ti.get("totalMarketCap")) else None,
            "delivery": _f(ti.get("deliveryToTradedQuantity")),
            "high52": _f(pi.get("yearHigh")),
            "low52": _f(pi.get("yearLow")),
            "ltp": _f(md.get("lastPrice") or ti.get("lastPrice")),
            "pct": _f(md.get("pChange")),
        }
        cache_set(key, out)
        return out
    except Exception:
        return cache_get(key, -1)


def fetch_nse_quarters(sym: str, fresh: bool = False) -> list[dict]:
    key = f"nseqtr_{sym}"
    if not fresh:
        c = cache_get(key, 12 * 3600)
        if c is not None:
            return c
    try:
        rows = nse_json(f"NextApi/apiClient/GetQuoteApi?functionName=getIntegratedFilingData&symbol={urllib.parse.quote(sym)}") or []
        def _f(x):
            try:
                return float(str(x).replace(",", "").strip())
            except Exception:
                return None
        by = {}
        for r in rows:
            q = r.get("gfrQuaterEnded")
            if not q:
                continue
            kind = r.get("gfrConsolidated") or ""
            cur = by.get(q)
            if cur is None or (kind == "Consolidated" and cur["kind"] != "Consolidated" and _f(r.get("gfrNetProLoss")) is not None):
                by[q] = {
                    "q": q,
                    "kind": kind,
                    "income": _f(r.get("gfrTotalIncome")),
                    "pbt": _f(r.get("gfrProBefTax")),
                    "profit": _f(r.get("gfrNetProLoss")),
                    "eps": _f(r.get("gfrErnPerShare")),
                }
        out = []
        for q, v in by.items():
            try:
                dt = pd.Timestamp(q)
            except Exception:
                continue
            out.append({
                "date": str(dt.date()),
                "label": dt.strftime("%b %y"),
                "kind": v["kind"],
                "income_cr": round(v["income"] / 100, 1) if v["income"] is not None else None,
                "pbt_cr": round(v["pbt"] / 100, 1) if v["pbt"] is not None else None,
                "profit_cr": round(v["profit"] / 100, 1) if v["profit"] is not None else None,
                "eps": round(v["eps"], 2) if v["eps"] is not None else None,
            })
        out = sorted(out, key=lambda x: x["date"])[-8:]
        if out:
            cache_set(key, out)
        return out
    except Exception:
        return cache_get(key, -1) or []


def fetch_nse_balance(sym: str, fresh: bool = False) -> dict:
    key = f"nsebal_{sym}"
    if not fresh:
        c = cache_get(key, 24 * 3600)
        if c:
            return c
    try:
        d = nse_json(f"results-comparision?symbol={urllib.parse.quote(sym)}")
        r = (d.get("resCmpData") or [{}])[0]
        def _f(x):
            try:
                return float(str(x).replace(",", "").strip())
            except Exception:
                return None
        out = {"de": _f(r.get("re_debt_eqt_rat")), "as_of": r.get("re_to_dt")}
        cache_set(key, out)
        return out
    except Exception:
        return cache_get(key, -1) or {"de": None, "as_of": None}


def fetch_wiki(name: str) -> dict | None:
    if not name:
        return None
    key = f"wiki_{name[:30]}"
    c = cache_get(key, 7 * 86400)
    if c is not None:
        return c or None
    short = re.sub(r"\b(limited|ltd\.?)$", "", name.strip(), flags=re.I).strip()
    plain = lambda t: re.sub(r"[^a-z0-9]+", "", re.sub(r"\b(limited|ltd\.?)$", "", re.sub(r"\(.*?\)", " ", t.lower()).replace("&", " and ").strip()))
    want = plain(short)
    try:
        s = get_json("https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=3&srsearch=" + urllib.parse.quote(f"{short} company India"), timeout=8)
        for hit in s.get("query", {}).get("search", []):
            title = hit["title"]
            p = get_json("https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(title.replace(" ", "_")), timeout=8)
            ext = p.get("extract") or ""
            if ext and want and (plain(title) == want or plain(ext).startswith(want)):
                sent = re.split(r"(?<=[.!?])\s+", ext)
                out = {"title": title, "text": " ".join(sent[:3]), "url": (p.get("content_urls") or {}).get("desktop", {}).get("page")}
                cache_set(key, out)
                return out
    except Exception:
        pass
    cache_set(key, {})
    return None
