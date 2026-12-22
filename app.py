"""SwingTracker v2 — 100% Python Server (market-lab ThreadingHTTPServer + day-trader-skill pipeline).
Run: python app.py   ->   http://localhost:8820"""
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import pandas as pd

from engine import auto_paper as AP
from engine import backtest as BT
from engine import correlations as CO
from engine import market as M
from engine import pipeline as PL
from engine import research as RS
from engine import scanner as SC
from engine import smc as SMC
from engine import structure as S
from engine import timemachine as TM
from engine.universe import MACRO, SECTORS, UNIVERSE, UNIVERSE_MAP

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
PORT = int(os.environ.get("SWINGTRACKER_PORT", "8820"))

_LOCK = threading.Lock()
_CTX: dict = {"ts": 0, "stocks": {}, "intra": {}, "macro": {}, "sectors": {}, "status": "BOOT"}
_SCAN_CACHE: dict[str, dict] = {}


def _load_context(fresh: bool = False) -> dict:
    with _LOCK:
        if not fresh and _CTX["stocks"] and time.time() - _CTX["ts"] < 900:
            return _CTX
    macro_dfs, sec_dfs, stock_dfs, intra_dfs = {}, {}, {}, {}
    live_n = 0

    with ThreadPoolExecutor(max_workers=10) as ex:
        f_mac = {ex.submit(M.fetch_bars, d["symbol"], "1d", "2y" if d["key"] == "nifty" else "1y", fresh): d["key"] for d in MACRO}
        f_sec = {ex.submit(M.fetch_bars, s["yahoo"], "1d", "1y", fresh): s["name"] for s in SECTORS}
        f_stk = {ex.submit(M.fetch_bars, u["symbol"], "1d", "2y", fresh): u["symbol"] for u in UNIVERSE}
        for f, k in f_mac.items():
            try:
                df, _src = f.result()
                macro_dfs[k] = df
            except Exception:
                pass
        for f, k in f_sec.items():
            try:
                df, _src = f.result()
                sec_dfs[k] = df
            except Exception:
                pass
        for f in as_completed(f_stk):
            sym = f_stk[f]
            try:
                df, src = f.result()
                if len(df) >= 60:
                    stock_dfs[sym] = df
                    if src == "LIVE":
                        live_n += 1
            except Exception:
                pass

    # Intraday 5m scan for top 18 most active stocks (day-trader-skill Stage 2 pattern)
    heat = []
    for sym, df in stock_dfs.items():
        if len(df) < 21:
            continue
        mv = abs(float(df["close"].iloc[-1] / df["close"].iloc[-2] - 1)) * 100
        vx = float(df["volume"].iloc[-1] / max(1.0, df["volume"].iloc[-20:].mean()))
        heat.append((mv + vx * 0.8, sym))
    heat.sort(reverse=True)
    top_syms = [s for _, s in heat[:18]]
    with ThreadPoolExecutor(max_workers=6) as ex:
        f_in = {ex.submit(M.fetch_bars, s, "5m", "10d", fresh): s for s in top_syms}
        for f, s in f_in.items():
            try:
                df5, _ = f.result()
                if len(df5) >= 35:
                    intra_dfs[s] = df5
            except Exception:
                pass

    status = "OFFLINE" if not stock_dfs else "LIVE" if live_n > len(stock_dfs) * 0.4 else "CACHE"
    with _LOCK:
        _CTX.update(ts=time.time(), stocks=stock_dfs, intra=intra_dfs, macro=macro_dfs, sectors=sec_dfs, status=status)
        _SCAN_CACHE.clear()
        return _CTX


def _get_scan(preset: str = "STRICT", fresh: bool = False) -> dict:
    preset = preset.upper()
    if preset not in ("STRICT", "BALANCED", "RAW"):
        preset = "STRICT"
    ctx = _load_context(fresh)
    if not fresh and preset in _SCAN_CACHE:
        return _SCAN_CACHE[preset]
    data = SC.build_scan_payload(ctx["stocks"], ctx["intra"], ctx["macro"], ctx["sectors"], preset, ctx["status"])
    _SCAN_CACHE[preset] = data
    # Autonomously paper-trade every generated Long/Short signal for honest validation
    try:
        AP.sync_from_scan(data, ctx["stocks"], ctx["intra"])
    except Exception:
        pass
    return data


def _sync_all_presets(fresh: bool = True) -> dict:
    ctx = _load_context(fresh)
    summary = {}
    for p in ("STRICT", "BALANCED", "RAW"):
        data = SC.build_scan_payload(ctx["stocks"], ctx["intra"], ctx["macro"], ctx["sectors"], p, ctx["status"])
        _SCAN_CACHE[p] = data
        summary[p] = AP.sync_from_scan(data, ctx["stocks"], ctx["intra"])
    return {"ok": True, "synced": summary, "validation": AP.get_validation_summary()}


def _auto_paper_daemon():
    """Lightweight background loop: syncs & marks-to-market every 30m during NSE session (09:20-15:40 IST)."""
    while True:
        time.sleep(1800)
        try:
            t = M.now_ist()
            mins = t.hour * 60 + t.minute
            if t.weekday() < 5 and 560 <= mins <= 940:
                _sync_all_presets(fresh=True)
        except Exception:
            pass


def _stock_detail(sym: str, tf: str = "1d", preset: str = "STRICT") -> dict:
    sym = sym.upper().replace(".NS", "").strip()
    ctx = _load_context(False)
    daily = ctx["stocks"].get(sym)
    if daily is None:
        daily, _ = M.fetch_bars(sym, "1d", "2y", False)
    if tf == "5m":
        df = ctx["intra"].get(sym)
        if df is None:
            df, _ = M.fetch_bars(sym, "5m", "15d", False)
        is_intra = True
    else:
        df, is_intra = daily, False

    d = df.tail(220)
    candles = [{"time": int(t.timestamp()), "open": round(float(r.open), 2), "high": round(float(r.high), 2),
                "low": round(float(r.low), 2), "close": round(float(r.close), 2), "volume": int(r.volume)}
               for t, r in d.iterrows()]
    c = d["close"].to_numpy(dtype=float)
    e20 = S.ema(c, 20)
    s50 = S.sma(c, 50)
    s200 = S.sma(c, 200)
    ma = lambda arr: [{"time": int(t.timestamp()), "value": round(float(v), 2)} for t, v in zip(d.index, arr) if pd.notna(v)]
    smc_r = SMC.read(d, 2, is_intra)

    meta = UNIVERSE_MAP.get(sym, {"symbol": sym, "name": sym, "sector": "Equities", "basic": "Equities", "tier": "FNO"})
    sc = _get_scan(preset, False)
    sig = next((x for x in (sc["swing_longs"] + sc["swing_shorts"] + sc["intraday"]) if x["symbol"] == sym), None)
    if sig is None and not is_intra:
        sigs, _ = SC.evaluate_swing(meta, daily, sc["nifty_perf"]["m3"], sc["regime"], "RAW", None, "NEUTRAL", "Chart inspect")
        sig = sigs[0] if sigs else None
    elif sig is None and is_intra:
        sig = SC.evaluate_intraday(meta, df, sc["regime"], "RAW")

    return {
        "symbol": sym, "name": meta["name"], "sector": meta["sector"], "tf": tf,
        "candles": candles, "ema20": ma(e20), "sma50": ma(s50), "sma200": ma(s200),
        "smc": smc_r, "signal": sig,
    }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def log_message(self, fmt, *args):
        pass

    def _send_json(self, obj, code: int = 200):
        body = json.dumps(obj, default=float).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n).decode("utf-8")) if n else {}

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        qs = parse_qs(u.query)
        p = u.path
        try:
            if p == "/api/health":
                return self._send_json({"ok": True, "engine": "python", "status": _CTX["status"], "time": M.now_ist().isoformat()[:19]})
            if p == "/api/universe":
                return self._send_json({"stocks": UNIVERSE})
            if p == "/api/scan":
                return self._send_json(_get_scan(qs.get("preset", ["STRICT"])[0], qs.get("fresh", ["0"])[0] == "1"))
            if p.startswith("/api/stock/"):
                sym = unquote(p.split("/api/stock/")[1])
                return self._send_json(_stock_detail(sym, qs.get("tf", ["1d"])[0], qs.get("preset", ["STRICT"])[0]))
            if p == "/api/correlations":
                ctx = _load_context(qs.get("fresh", ["0"])[0] == "1")
                return self._send_json(CO.full_matrix(ctx["macro"], ctx["sectors"]))
            if p == "/api/swing-lab":
                ctx = _load_context(False)
                strat = qs.get("strategy", ["Pullback to 20 EMA"])[0]
                ex = qs.get("exit", ["rr3_40"])[0]
                return self._send_json(BT.portfolio_equity_curve(ctx["stocks"], ctx["macro"].get("nifty"), strat, ex))
            if p.startswith("/api/backtest/"):
                sym = unquote(p.split("/api/backtest/")[1]).upper()
                df, _ = M.fetch_bars(sym, "1d", "5y", False)
                return self._send_json(BT.run_symbol(sym, df, qs.get("exit", ["rr2_20"])[0]))
            if p.startswith("/api/research/"):
                sym = unquote(p.split("/api/research/")[1]).upper()
                ctx = _load_context(False)
                df = ctx["stocks"].get(sym)
                if df is None:
                    df, _ = M.fetch_bars(sym, "1d", "2y", False)
                m_reads = CO.macro_readings(ctx["macro"])
                return self._send_json(RS.build_memo(sym, df, ctx["macro"].get("nifty"), m_reads, ctx["stocks"], qs.get("fresh", ["0"])[0] == "1"))
            if p == "/api/journal":
                trades = PL.load_trades()
                return self._send_json({"trades": trades, "intel": PL.intelligence(trades), "config": PL.load_config()})
            if p == "/api/validation":
                return self._send_json(AP.get_validation_summary())
            return super().do_GET()
        except Exception as e:
            return self._send_json({"error": str(e)}, 500)

    def do_POST(self):
        u = urlparse(self.path)
        p = u.path
        try:
            body = self._read_body()
            if p == "/api/timemachine":
                sym = str(body["symbol"]).upper().replace(".NS", "")
                hor = str(body.get("horizon", "SWING")).upper()
                df, _ = M.fetch_bars(sym, "5m" if hor == "INTRADAY" else "1d", "60d" if hor == "INTRADAY" else "2y", False)
                return self._send_json(TM.run(df, sym, hor, str(body.get("direction", "LONG")).upper(),
                                              float(body["entry"]), float(body["stop"]), float(body["target"]),
                                              int(body.get("replays", 5000)), int(body.get("seed", 19))))
            if p == "/api/risk/config":
                return self._send_json(PL.save_config(body))
            if p == "/api/risk/check":
                return self._send_json(PL.check_risk(body))
            if p == "/api/journal/approve":
                res = PL.approve_order(body)
                return self._send_json(res, 200 if res.get("ok") else 400)
            if p == "/api/journal/close":
                t = PL.close_trade(str(body["id"]), float(body["exit"]))
                return self._send_json({"ok": bool(t), "trade": t}, 200 if t else 404)
            if p == "/api/journal/import":
                return self._send_json({"ok": True, "imported": PL.import_csv(str(body.get("csv", "")))})
            if p == "/api/validation/sync":
                return self._send_json(_sync_all_presets(bool(body.get("fresh", True))))
            if p == "/api/validation/walk-forward":
                ctx = _load_context(False)
                days = int(body.get("days", 60))
                preset = str(body.get("preset", "BALANCED")).upper()
                return self._send_json(AP.run_walk_forward(ctx["stocks"], ctx["macro"], days, preset))
            return self._send_json({"error": "Not found"}, 404)
        except Exception as e:
            return self._send_json({"error": str(e)}, 400)

    def do_DELETE(self):
        if self.path.startswith("/api/journal/"):
            tid = unquote(self.path.split("/api/journal/")[1])
            return self._send_json({"ok": PL.delete_trade(tid)})
        return self._send_json({"error": "Not found"}, 404)


def main():
    threading.Thread(target=_auto_paper_daemon, daemon=True).start()
    print(f"SwingTracker v2 (Python + market-lab UI + day-trader-skill pipeline) -> http://localhost:{PORT}")
    print("Auto-paper validation enabled (syncs STRICT/BALANCED/RAW Long & Short signals every 30m in NSE hours).")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
