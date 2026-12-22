"""Swing Lab Backtester — 13 Indian CNC delivery strategies + Portfolio Equity Curve
vs Equal-Weight Universe vs Nifty 50 with shaded CASH bands (when Nifty < 200-DMA).
Direct port & enhancement of market-lab/lab/swing.py."""
import numpy as np
import pandas as pd

from . import structure as S

COST = S.indian_cost_frac("SWING", 100_000.0)


def _follow(o, h, l, c, atr_arr, e20, ie, stop, mode):
    e = o[ie]
    r = e - stop
    n = len(c)
    tgt = {"rr2_20": e + 2 * r, "rr3_40": e + 3 * r}.get(mode)
    maxd = {"rr2_20": 20, "rr3_40": 40, "time10": 10, "ema20": 90, "trail3": 90}.get(mode, 20)
    st, peak = stop, e
    for j in range(ie, min(n, ie + maxd)):
        if j > ie and o[j] <= st:
            return j, float(o[j])
        if l[j] <= st:
            return j, float(st)
        if tgt is not None and h[j] >= tgt:
            return j, float(max(tgt, o[j]) if j > ie else tgt)
        if mode == "ema20" and j > ie and c[j] < e20[j]:
            return j, float(c[j])
        if mode == "trail3":
            peak = max(peak, c[j])
            if peak >= e + r:
                st = max(st, e)
            st = max(st, peak - 3 * atr_arr[j])
    j = min(n - 1, ie + maxd - 1)
    return j, float(c[j])


def _strats_for_df(df: pd.DataFrame, nifty_s200_ok: np.ndarray | None = None):
    o, h, l, c, v = (df[k].to_numpy(dtype=float) for k in ("open", "high", "low", "close", "volume"))
    a = S.atr(h, l, c, 14)
    e10, e20 = S.ema(c, 10), S.ema(c, 20)
    s50, s200 = S.sma(c, 50), S.sma(c, 200)
    r2 = S.rsi(c, 2)
    adxv, pdi, mdi = S.adx(h, l, c, 14)
    st_d, st_l = S.supertrend(h, l, c, 10, 3.0)
    mac = S.ema(c, 12) - S.ema(c, 26)
    macs = S.ema(mac, 9)
    sma20 = pd.Series(c).rolling(20).mean().to_numpy()
    sd20 = pd.Series(c).rolling(20).std().to_numpy()
    bbl = sma20 - 2 * sd20
    hh20 = pd.Series(h).rolling(20).max().shift(1).to_numpy()
    hh55 = pd.Series(h).rolling(55).max().shift(1).to_numpy()
    ll10 = pd.Series(l).rolling(10).min().shift(1).to_numpy()
    vavg = pd.Series(v).rolling(50).mean().shift(1).to_numpy()
    up = (c > np.nan_to_num(s200, nan=1e18)) & (np.nan_to_num(s50, nan=0) > np.nan_to_num(s200, nan=1e18)) & (e20 > np.nan_to_num(s50, nan=1e18))
    rng = h - l
    nr7 = rng <= pd.Series(rng).rolling(7).min().to_numpy()
    inside = (h < S.shift(h)) & (l > S.shift(l))

    defs = {
        "20-Day Breakout": ((c > np.nan_to_num(hh20, nan=1e18)) & up, c - 2 * a),
        "55-Day Turtle": ((c > np.nan_to_num(hh55, nan=1e18)) & up, c - 2.5 * a),
        "VCP Tightening Break": (
            (c >= 0.90 * pd.Series(h).rolling(min(252, len(c) - 1)).max().shift(1).fillna(1e18).to_numpy())
            & ((pd.Series(h).rolling(10).max().shift(1).to_numpy() - pd.Series(l).rolling(10).min().shift(1).to_numpy()) < 3.6 * a)
            & (c > pd.Series(h).rolling(10).max().shift(1).fillna(1e18).to_numpy()) & up,
            pd.Series(l).rolling(10).min().shift(1).to_numpy() - 0.3 * a,
        ),
        "Pullback to 20 EMA": ((l <= e20) & (c > e20) & (c > o) & up, np.fmin(l, S.shift(l, 1, l[0])) - 0.5 * a),
        "Pullback to 50 SMA": ((l <= np.nan_to_num(s50, nan=0) * 1.01) & (c > np.nan_to_num(s50, nan=1e18)) & (c > o) & up, l - 0.5 * a),
        "RSI(2) Dip": ((r2 < 10) & (c > np.nan_to_num(s200, nan=1e18)), c - 2.5 * a),
        "3 Down Days": ((c < S.shift(c)) & (S.shift(c) < S.shift(c, 2)) & (S.shift(c, 2) < S.shift(c, 3)) & up, c - 2.5 * a),
        "BB Lower Dip": ((c < np.nan_to_num(bbl, nan=-1)) & (c > np.nan_to_num(s200, nan=1e18)), c - 2.5 * a),
        "NR7 Expansion": (S.shift(nr7.astype(float), 1, 0) > 0 & (c > S.shift(h)) & up, S.shift(l) - 0.3 * a),
        "Inside-Day Break": (S.shift(inside.astype(float), 1, 0) > 0 & (c > S.shift(h, 2)) & up, S.shift(l) - 0.3 * a),
        "Supertrend Flip": ((st_d > 0) & (S.shift(st_d, 1, 1) < 0) & (c > np.nan_to_num(s200, nan=1e18)), st_l),
        "MACD > 0 Cross": ((mac > macs) & (S.shift(mac) <= S.shift(macs)) & (mac > 0) & up, c - 2.5 * a),
        "ADX Trend Dip": ((adxv > 25) & (pdi > mdi) & (c > e10) & (S.shift(c) <= S.shift(e10)) & up, ll10 - 0.3 * a),
    }
    # Fix operator precedence safely for boolean masks
    defs["NR7 Expansion"] = ((S.shift(nr7.astype(float), 1, 0) > 0) & (c > S.shift(h)) & up, S.shift(l) - 0.3 * a)
    defs["Inside-Day Break"] = ((S.shift(inside.astype(float), 1, 0) > 0) & (c > S.shift(h, 2)) & up, S.shift(l) - 0.3 * a)
    return defs, (o, h, l, c, a, e20, up, vavg)


def run_symbol(symbol: str, df: pd.DataFrame, exit_mode: str = "rr2_20") -> dict:
    if df is None or len(df) < 120:
        return {"symbol": symbol, "cost_pct": round(COST * 100, 3), "strategies": [], "recent": []}
    defs, (o, h, l, c, a, e20, up, _va) = _strats_for_df(df)
    start = min(205, len(c) // 4)
    dates = [str(d.date()) for d in df.index]
    summaries, recent = [], []
    for name, (sig, stop_arr) in defs.items():
        busy = -1
        trades = []
        for i in range(start, len(c) - 2):
            if not sig[i]:
                continue
            ie = i + 1
            if ie <= busy or not np.isfinite(stop_arr[i]):
                continue
            e = float(o[ie])
            r = e - float(stop_arr[i])
            if r <= 0 or r / e > 0.22:
                continue
            j, px = _follow(o, h, l, c, a, e20, ie, float(stop_arr[i]), exit_mode)
            busy = j
            net = (px - e) / e - COST
            rm = (net * e) / r
            trades.append({"strategy": name, "d_in": dates[ie], "d_out": dates[j], "days": j - ie + 1, "entry": round(e, 2), "exit": round(px, 2), "net_pct": round(net * 100, 2), "r": round(rm, 2), "up": bool(up[i])})
        if not trades:
            continue
        eq = pk = 100.0
        mdd = 0.0
        for t in trades:
            eq *= 1 + t["net_pct"] / 100.0
            pk = max(pk, eq)
            mdd = min(mdd, (eq / pk - 1) * 100.0)
        gw = sum(t["net_pct"] for t in trades if t["net_pct"] > 0)
        gl = abs(sum(t["net_pct"] for t in trades if t["net_pct"] < 0))
        summaries.append({
            "strategy": name,
            "trades": len(trades),
            "win_pct": round(sum(1 for t in trades if t["net_pct"] > 0) / len(trades) * 100),
            "avg_net_pct": round(float(np.mean([t["net_pct"] for t in trades])), 2),
            "expectancy_r": round(float(np.mean([t["r"] for t in trades])), 2),
            "pf": round(gw / gl, 2) if gl > 0 else None,
            "max_dd": round(mdd, 2),
            "avg_days": round(float(np.mean([t["days"] for t in trades])), 1),
        })
        recent.extend(trades[-3:])
    summaries.sort(key=lambda x: -x["expectancy_r"])
    recent.sort(key=lambda x: x["d_in"], reverse=True)
    return {
        "symbol": symbol,
        "bars": len(c),
        "from": dates[start],
        "to": dates[-1],
        "cost_pct": round(COST * 100, 3),
        "strategies": summaries,
        "best": summaries[0] if summaries else None,
        "recent": recent[:20],
    }


def portfolio_equity_curve(stock_dfs: dict[str, pd.DataFrame], nifty_df: pd.DataFrame | None,
                           strategy: str = "Pullback to 20 EMA", exit_mode: str = "rr3_40") -> dict:
    """Build market-lab Swing Lab signature equity curve vs Equal-Weight Universe vs Nifty 50
    with shaded CASH bands whenever Nifty closes below its 200-DMA."""
    if nifty_df is None or len(nifty_df) < 220:
        return {"dates": [], "system": [], "universe": [], "nifty": [], "cash": [], "stats": {}}
    nd = nifty_df.copy()
    nd.index = pd.Index(nd.index.date)
    nd = nd.groupby(level=0).last()
    n_s200 = nd["close"].rolling(200).mean()
    n_ok = (nd["close"] > n_s200).to_dict()
    dates_all = sorted(nd.index)[200:]
    if len(dates_all) < 40:
        return {"dates": [], "system": [], "universe": [], "nifty": [], "cash": [], "stats": {}}

    # Collect trades across universe for selected strategy
    all_trades = []
    eqw_rets = {d: [] for d in dates_all}
    for sym, df in stock_dfs.items():
        if df is None or len(df) < 220:
            continue
        dd = df.copy()
        dd.index = pd.Index(dd.index.date)
        dd = dd.groupby(level=0).last()
        rc = dd["close"].pct_change().to_dict()
        for d in dates_all:
            v = rc.get(d)
            if v is not None and np.isfinite(v) and abs(v) < 0.25:
                eqw_rets[d].append(float(v))
        defs, (o, h, l, c, a, e20, _up, _va) = _strats_for_df(dd)
        if strategy not in defs:
            continue
        sig, stop_arr = defs[strategy]
        dt_list = list(dd.index)
        busy = -1
        for i in range(200, len(c) - 2):
            if not sig[i] or not n_ok.get(dt_list[i], False):
                continue
            ie = i + 1
            if ie <= busy or not np.isfinite(stop_arr[i]):
                continue
            e = float(o[ie])
            r = e - float(stop_arr[i])
            if r <= 0 or r / e > 0.22:
                continue
            j, px = _follow(o, h, l, c, a, e20, ie, float(stop_arr[i]), exit_mode)
            busy = j
            all_trades.append((dt_list[ie], dt_list[j], (px - e) / e - COST))

    # Daily compounded curves (max 10 slots × 10% weight)
    sys_daily = {d: 0.0 for d in dates_all}
    by_in = {}
    for din, dout, ret_f in all_trades:
        by_in.setdefault(din, []).append((dout, ret_f))
    active = []
    for d in dates_all:
        active = [x for x in active if x[0] > d]
        for dout, ret_f in by_in.get(d, []):
            if len(active) < 10:
                active.append((dout, ret_f))
                sys_daily[d] += 0.1 * ret_f

    sys_eq, uni_eq, nif_eq = [100.0], [100.0], [100.0]
    n_close = nd["close"].to_dict()
    for i in range(1, len(dates_all)):
        d, dp = dates_all[i], dates_all[i - 1]
        sys_eq.append(sys_eq[-1] * (1 + sys_daily[d]))
        ur = float(np.mean(eqw_rets[d])) if eqw_rets[d] else 0.0
        uni_eq.append(uni_eq[-1] * (1 + ur))
        nr = (n_close[d] / n_close[dp] - 1) if n_close.get(dp) else 0.0
        nif_eq.append(nif_eq[-1] * (1 + nr))

    def _stats(curve):
        arr = np.array(curve, dtype=float)
        yrs = max(0.25, len(arr) / 252.0)
        cagr = ((arr[-1] / arr[0]) ** (1 / yrs) - 1) * 100
        pk = np.maximum.accumulate(arr)
        mdd = float(np.min((arr / pk - 1) * 100))
        dr = np.diff(arr) / np.maximum(arr[:-1], 1e-9)
        sharpe = float(np.mean(dr) / np.std(dr) * np.sqrt(252)) if np.std(dr) > 0 else 0.0
        return {"cagr": round(cagr, 1), "max_dd": round(mdd, 1), "sharpe": round(sharpe, 2), "final": round(float(arr[-1]), 1)}

    cash_flags = [not n_ok.get(d, True) for d in dates_all]
    return {
        "strategy": strategy,
        "exit_mode": exit_mode,
        "cost_pct": round(COST * 100, 3),
        "trades": len(all_trades),
        "cash_days": int(sum(cash_flags)),
        "total_days": len(dates_all),
        "dates": [str(d) for d in dates_all],
        "system": [round(x, 2) for x in sys_eq],
        "universe": [round(x, 2) for x in uni_eq],
        "nifty": [round(x, 2) for x in nif_eq],
        "cash": cash_flags,
        "stats": {"system": _stats(sys_eq), "universe": _stats(uni_eq), "nifty": _stats(nif_eq)},
    }
