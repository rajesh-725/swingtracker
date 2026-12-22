"""SwingTracker v3 — 100% Python (market-lab UI + ALL 11 day-trader-skill NSE skills).
Single unified research-backed pipeline (no STRICT/BAL/RAW mode toggles).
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

from engine import alerts as AL
from engine import auto_paper as AP
from engine import backtest as BT
from engine import correlations as CO
from engine import deals as DL
from engine import entry_exit as EE
from engine import four_gate as FG
from engine import intraday_replay as IR
from engine import market as M
from engine import news as NW
from engine import pipeline as PL
from engine import portfolio_tools as PT
from engine import quant_extras as QX
from engine import research as RS
from engine import scanner as SC
from engine import screener as SCR
from engine import smc as SMC
from engine import structure as S
from engine import timemachine as TM
from engine.universe import MACRO, SECTORS, UNIVERSE, UNIVERSE_MAP

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
PORT = int(os.environ.get("SWINGTRACKER_PORT", "8820"))

SKILLS_MANIFEST = [
    {"step": 1, "id": "trader-scanner", "name": "Chart Scanner", "role": "Swing & 5m ORB/VWAP/SMC scan"},
    {"step": 2, "id": "trader-news", "name": "News Monitor", "role": "NSE announcements & RSS risk flags"},
    {"step": 3, "id": "trader-entry", "name": "Entry Timer", "role": "Closed-bar trigger check (no wicks)"},
    {"step": 4, "id": "trader-exit", "name": "Exit Planner", "role": "Pre-entry stop & R-target math"},
    {"step": 5, "id": "trader-timemachine", "name": "Time Machine", "role": "Stop-first Monte Carlo replay"},
    {"step": 6, "id": "trader-budget", "name": "Position Sizer", "role": "Whole-share INR risk-capped sizing"},
    {"step": 7, "id": "trader-risk", "name": "Risk Manager", "role": "PASS/BLOCK + SHA fingerprint"},
    {"step": 8, "id": "trader-broker", "name": "Paper Ticket", "role": "Literal 'yes' single-order log"},
    {"step": 9, "id": "trader-alerts", "name": "Price Alerts", "role": "Stop/target/15:15 IST flat-by"},
    {"step": 10, "id": "trader-analyst", "name": "IC Analyst", "role": "9-section NSE equity research memo"},
    {"step": 11, "id": "trader-deals", "name": "Bulk/Block Deals", "role": "NSE institutional deal disclosures"},
    {"step": 12, "id": "trader-screener", "name": "Stock Screener", "role": "Custom RS/Vol/ATR/Trend screener"},
    {"step": 13, "id": "trader-copycat", "name": "FII/DII & Copycat", "role": "NSE FII/DII flows & capped basket"},
    {"step": 14, "id": "trader-rebalance", "name": "Rebalancer", "role": "Weight-drift Buy/Sell orders"},
    {"step": 15, "id": "trader-tax", "name": "India Tax Desk", "role": "STCG 20% / LTCG 12.5% & harvest"},
    {"step": 16, "id": "trader-gaps", "name": "Gap Study", "role": "Gap Fill vs Gap-and-Go odds"},
    {"step": 17, "id": "trader-adaptive", "name": "Adaptive Rotator", "role": "Ranks active vs paused setups"},
]

_LOCK = threading.Lock()
_CTX: dict = {"ts": 0, "stocks": {}, "intra": {}, "macro": {}, "sectors": {}, "status": "BOOT"}
_SCAN_CACHE: dict = {"ts": 0, "data": None}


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
            try: macro_dfs[k], _ = f.result()
            except Exception: pass
        for f, k in f_sec.items():
            try: sec_dfs[k], _ = f.result()
            except Exception: pass
        for f in as_completed(f_stk):
            sym = f_stk[f]
            try:
                df, src = f.result()
                if len(df) >= 60:
                    stock_dfs[sym] = df
                    if src == "LIVE": live_n += 1
            except Exception:
                pass

    heat = []
    for sym, df in stock_dfs.items():
        if len(df) < 21: continue
        mv = abs(float(df["close"].iloc[-1] / df["close"].iloc[-2] - 1)) * 100
        vx = float(df["volume"].iloc[-1] / max(1.0, df["volume"].iloc[-20:].mean()))
        heat.append((mv + vx * 0.8, sym))
    heat.sort(reverse=True)
    with ThreadPoolExecutor(max_workers=8) as ex:
        f_in = {ex.submit(M.fetch_bars, s, "5m", "10d", fresh): s for _, s in heat[:36]}
        for f, s in f_in.items():
            try:
                df5, _ = f.result()
                if len(df5) >= 35: intra_dfs[s] = df5
            except Exception:
                pass

    status = "OFFLINE" if not stock_dfs else "LIVE" if live_n > len(stock_dfs) * 0.4 else "CACHE"
    with _LOCK:
        _CTX.update(ts=time.time(), stocks=stock_dfs, intra=intra_dfs, macro=macro_dfs, sectors=sec_dfs, status=status)
        _SCAN_CACHE["data"] = None
        return _CTX


def _get_scan(fresh: bool = False) -> dict:
    ctx = _load_context(fresh)
    if not fresh and _SCAN_CACHE["data"] is not None:
        return _SCAN_CACHE["data"]
    data = SC.build_scan_payload(ctx["stocks"], ctx["intra"], ctx["macro"], ctx["sectors"], ctx["status"])
    _SCAN_CACHE["data"] = data
    _SCAN_CACHE["ts"] = time.time()
    try:
        AP.sync_from_scan(data, ctx["stocks"], ctx["intra"])
    except Exception:
        pass
    return data


def _sync_unified(fresh: bool = True) -> dict:
    ctx = _load_context(fresh)
    data = SC.build_scan_payload(ctx["stocks"], ctx["intra"], ctx["macro"], ctx["sectors"], ctx["status"])
    _SCAN_CACHE["data"] = data
    st = AP.sync_from_scan(data, ctx["stocks"], ctx["intra"])
    return {"ok": True, "synced": st, "validation": AP.get_validation_summary()}


def _ltp_map() -> dict[str, float]:
    ctx = _CTX
    return {sym: float(df["close"].iloc[-1]) for sym, df in ctx["stocks"].items() if len(df)}


def _auto_paper_daemon():
    while True:
        time.sleep(1800)
        try:
            t = M.now_ist()
            mins = t.hour * 60 + t.minute
            if t.weekday() < 5 and 560 <= mins <= 940:
                _sync_unified(fresh=True)
                AL.evaluate_alerts(_ltp_map())
        except Exception:
            pass


def _stock_detail(sym: str, tf: str = "1d") -> dict:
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
    ma = lambda arr: [{"time": int(t.timestamp()), "value": round(float(v), 2)} for t, v in zip(d.index, arr) if pd.notna(v)]
    smc_r = SMC.read(d, 2, is_intra)

    meta = UNIVERSE_MAP.get(sym, {"symbol": sym, "name": sym, "sector": "Equities", "basic": "Equities", "tier": "FNO"})
    sc = _get_scan(False)
    sig = next((x for x in (sc["swing_longs"] + sc["swing_shorts"] + sc["intraday"]) if x["symbol"] == sym), None)
    if sig is None and not is_intra:
        sigs, _ = SC.evaluate_swing(meta, daily, sc["nifty_perf"]["m3"], sc["regime"], None, "NEUTRAL", "Chart inspect")
        sig = sigs[0] if sigs else None
    elif sig is None and is_intra:
        sig = SC.evaluate_intraday(meta, df, sc["regime"])

    entry_chk = EE.check_entry(df, sym, "orb" if is_intra else "level", float(d["high"].iloc[-21:-1].max()) if (not is_intra and len(d) > 22) else None)
    return {
        "symbol": sym, "name": meta["name"], "sector": meta["sector"], "tf": tf,
        "candles": candles, "ema20": ma(S.ema(c, 20)), "sma50": ma(S.sma(c, 50)), "sma200": ma(S.sma(c, 200)),
        "smc": smc_r, "signal": sig, "entry_check": entry_chk,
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
                return self._send_json({"ok": True, "engine": "python", "method": "UNIFIED_11_SKILL", "skills": len(SKILLS_MANIFEST), "status": _CTX["status"], "time": M.now_ist().isoformat()[:19]})
            if p == "/api/skills":
                return self._send_json({"skills": SKILLS_MANIFEST})
            if p == "/api/universe":
                return self._send_json({"stocks": UNIVERSE})
            if p == "/api/scan":
                return self._send_json(_get_scan(qs.get("fresh", ["0"])[0] == "1"))
            if p.startswith("/api/stock/"):
                return self._send_json(_stock_detail(unquote(p.split("/api/stock/")[1]), qs.get("tf", ["1d"])[0]))
            if p.startswith("/api/news/"):
                sym = unquote(p.split("/api/news/")[1]).upper()
                meta = UNIVERSE_MAP.get(sym, {})
                return self._send_json(NW.fetch_symbol_news(sym, meta.get("name"), fresh=qs.get("fresh", ["0"])[0] == "1"))
            if p.startswith("/api/entry/"):
                sym = unquote(p.split("/api/entry/")[1]).upper()
                setup = qs.get("setup", ["orb"])[0]
                lvl = float(qs["level"][0]) if "level" in qs else None
                df, _ = M.fetch_bars(sym, "1d" if setup == "level" else "5m", "3mo" if setup == "level" else "10d", False)
                return self._send_json(EE.check_entry(df, sym, setup, lvl))
            if p == "/api/deals":
                return self._send_json(DL.fetch_deals(qs.get("fresh", ["0"])[0] == "1"))
            if p == "/api/screener":
                ctx = _load_context(False)
                rules = {
                    "min_rs63": float(qs.get("min_rs63", ["0"])[0]),
                    "min_vol_x": float(qs.get("min_vol_x", ["0"])[0]),
                    "max_atr_pct": float(qs.get("max_atr_pct", ["6"])[0]),
                    "min_turnover_cr": float(qs.get("min_turnover_cr", ["15"])[0]),
                    "uptrend_only": qs.get("uptrend", ["0"])[0] == "1",
                    "sector": qs.get("sector", [""])[0],
                }
                return self._send_json(SCR.screen_universe(ctx["stocks"], ctx["macro"].get("nifty"), rules))
            if p == "/api/copycat":
                ctx = _load_context(False)
                return self._send_json(PT.fii_dii_and_basket(ctx["stocks"], ctx["macro"].get("nifty"), float(qs.get("budget", ["500000"])[0]), int(qs.get("top", ["8"])[0])))
            if p == "/api/tax":
                tr = PL.load_trades()
                return self._send_json(PT.indian_tax_summary([t for t in tr if t["status"] == "CLOSED"], [t for t in tr if t["status"] == "OPEN"], _ltp_map()))
            if p.startswith("/api/gaps/"):
                sym = unquote(p.split("/api/gaps/")[1]).upper()
                df, _ = M.fetch_bars(sym, "1d", "2y", False)
                return self._send_json(QX.gap_study(sym, df, float(qs.get("min_gap", ["0.75"])[0])))
            if p == "/api/adaptive":
                ctx = _load_context(False)
                return self._send_json(QX.adaptive_rotation(ctx["stocks"], sample_limit=int(qs.get("n", ["25"])[0])))
            if p == "/api/alerts":
                return self._send_json(AL.evaluate_alerts(_ltp_map()))
            if p == "/api/correlations":
                ctx = _load_context(qs.get("fresh", ["0"])[0] == "1")
                return self._send_json(CO.full_matrix(ctx["macro"], ctx["sectors"]))
            if p == "/api/swing-lab":
                ctx = _load_context(False)
                return self._send_json(BT.portfolio_equity_curve(ctx["stocks"], ctx["macro"].get("nifty"), qs.get("strategy", ["Pullback to 20 EMA"])[0], qs.get("exit", ["rr3_40"])[0]))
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
                return self._send_json(RS.build_memo(sym, df, ctx["macro"].get("nifty"), CO.macro_readings(ctx["macro"]), ctx["stocks"], qs.get("fresh", ["0"])[0] == "1"))
            if p == "/api/journal":
                trades = PL.load_trades()
                return self._send_json({"trades": trades, "intel": PL.intelligence(trades), "config": PL.load_config()})
            if p == "/api/validation":
                return self._send_json(AP.get_validation_summary())
            if p == "/api/four-gate":
                ctx = _load_context(False)
                hor = qs.get("horizon", ["INTRADAY"])[0].upper()
                sc = _get_scan(False)
                sec_rs = {s["name"]: s.get("vs_nifty_1m", 0.0) for s in (sc.get("sectors") or [])}
                return self._send_json(FG.scan_universe(ctx["stocks"], ctx["intra"], horizon=hor, sector_rs_map=sec_rs, reg=sc.get("regime")))
            if p == "/api/past-signals":
                ctx = _load_context(False)
                d_filt = qs.get("date", ["ALL"])[0]
                h_filt = qs.get("horizon", ["ALL"])[0]
                return self._send_json(AP.get_past_signals_view(d_filt, h_filt, ctx["stocks"]))
            if p == "/api/intraday-replay":
                ctx = _load_context(qs.get("fresh", ["0"])[0] == "1")
                days_n = int(qs.get("days", ["1"])[0])
                t_date = qs.get("date", [None])[0]
                return self._send_json(IR.replay_session(ctx["intra"], ctx["macro"].get("nifty"), ctx["macro"].get("vix"), days=days_n, target_date=t_date))
            return super().do_GET()
        except Exception as e:
            return self._send_json({"error": str(e)}, 500)

    def do_POST(self):
        u = urlparse(self.path)
        p = u.path
        try:
            body = self._read_body()
            if p == "/api/exit-plan":
                sym = str(body["symbol"]).upper()
                hor = str(body.get("horizon", "SWING")).upper()
                df, _ = M.fetch_bars(sym, "5m" if hor == "INTRADAY" else "1d", "15d" if hor == "INTRADAY" else "1y", False)
                return self._send_json(EE.plan_exit(float(body["entry"]), str(body.get("direction", "LONG")), str(body.get("stop_rule", "atr:1.5")), str(body.get("target_rule", "2R")), df=df, horizon=hor))
            if p == "/api/timemachine":
                sym = str(body["symbol"]).upper().replace(".NS", "")
                hor = str(body.get("horizon", "SWING")).upper()
                df, _ = M.fetch_bars(sym, "5m" if hor == "INTRADAY" else "1d", "60d" if hor == "INTRADAY" else "2y", False)
                return self._send_json(TM.run(df, sym, hor, str(body.get("direction", "LONG")).upper(), float(body["entry"]), float(body["stop"]), float(body["target"]), int(body.get("replays", 5000)), int(body.get("seed", 19))))
            if p == "/api/alerts":
                return self._send_json(AL.add_alert(str(body["symbol"]), str(body["condition"]), float(body["price"]), str(body.get("note", ""))))
            if p == "/api/rebalance":
                ctx = _load_context(False)
                basket = body.get("target_basket") or PT.fii_dii_and_basket(ctx["stocks"], ctx["macro"].get("nifty"))["basket"]
                holdings = body.get("holdings") or [{"symbol": t["symbol"], "qty": t["qty"], "price": t["entry"]} for t in PL.load_trades() if t["status"] == "OPEN"]
                return self._send_json(PT.rebalance_plan(holdings, basket, _ltp_map(), float(body.get("band_pct", 2.0))))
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
                return self._send_json(_sync_unified(bool(body.get("fresh", True))))
            if p == "/api/validation/walk-forward":
                ctx = _load_context(False)
                return self._send_json(AP.run_walk_forward(ctx["stocks"], ctx["macro"], int(body.get("days", 60))))
            if p == "/api/past-signals/backfill":
                ctx = _load_context(False)
                days_n = int(body.get("days", 5))
                return self._send_json(AP.backfill_past_swing_signals(ctx["stocks"], ctx["macro"], days_n))
            return self._send_json({"error": "Not found"}, 404)
        except Exception as e:
            return self._send_json({"error": str(e)}, 400)

    def do_DELETE(self):
        if self.path.startswith("/api/journal/"):
            return self._send_json({"ok": PL.delete_trade(unquote(self.path.split("/api/journal/")[1]))})
        if self.path.startswith("/api/alerts/"):
            return self._send_json({"ok": AL.delete_alert(unquote(self.path.split("/api/alerts/")[1]))})
        return self._send_json({"error": "Not found"}, 404)


def main():
    threading.Thread(target=_auto_paper_daemon, daemon=True).start()
    print(f"SwingTracker v5 (100% Python + 17-Skill 6-Agent Desk + Past Signal Tracker) -> http://localhost:{PORT}")
    print("Strict caps: Swing = Top 5/day | Intraday = Top 5 Long & Top 5 Short. Auto-paper sync every 30m in NSE hours.")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
