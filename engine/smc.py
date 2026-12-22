"""Smart-Money read: BOS/CHoCH, Order Blocks, Fair Value Gaps, PDH/PDL/PDC, Opening Range,
liquidity sweeps, intraday VWAP, and chronological event log. Ported from market-lab/sx/smc.py."""
import numpy as np
import pandas as pd

from . import structure as S
from .market import IST


def _day(idx):
    return pd.Index(idx.tz_convert(IST).date)


def _hm(t):
    return pd.Timestamp(t).tz_convert(IST).strftime("%H:%M")


def fvgs(df: pd.DataFrame, lookback: int = 260) -> list[dict]:
    d = df.iloc[-lookback:]
    h, l = d["high"].to_numpy(), d["low"].to_numpy()
    out = []
    for i in range(2, len(d)):
        if l[i] > h[i - 2]:
            out.append({"dir": 1, "lo": float(h[i - 2]), "hi": float(l[i]), "i": i})
        elif h[i] < l[i - 2]:
            out.append({"dir": -1, "lo": float(h[i]), "hi": float(l[i - 2]), "i": i})
    for g in out:
        lo_a, hi_a = l[g["i"] + 1 :], h[g["i"] + 1 :]
        if g["dir"] > 0:
            g["touched"] = bool((lo_a <= g["hi"]).any())
            g["filled"] = bool((lo_a <= g["lo"]).any())
        else:
            g["touched"] = bool((hi_a >= g["lo"]).any())
            g["filled"] = bool((hi_a >= g["hi"]).any())
        g["time"] = d.index[g["i"]]
        g["status"] = "filled" if g["filled"] else "touched" if g["touched"] else "untouched"
    return out


def order_blocks(df: pd.DataFrame, events: pd.DataFrame, lookback: int = 260) -> list[dict]:
    d = df.iloc[-lookback:]
    o, h, l, c = (d[k].to_numpy() for k in ("open", "high", "low", "close"))
    idx_map = {t: i for i, t in enumerate(d.index)}
    out = []
    ev_rows = list(zip(events["time"].tolist(), events["type"].tolist(), events["dir"].tolist())) if len(events) else []
    for e_time, e_type, e_dir in ev_rows:
        k = idx_map.get(e_time)
        if k is None:
            continue
        s = 1 if e_dir == "bull" else -1
        j = None
        for m in range(k - 1, max(k - 14, -1), -1):
            if (c[m] < o[m]) if s > 0 else (c[m] > o[m]):
                j = m
                break
        if j is None:
            continue
        ob = {"dir": s, "lo": float(l[j]), "hi": float(h[j]), "time": d.index[j], "formed": d.index[k], "type": e_type}
        after = slice(k + 1, len(d))
        ob["tested"] = bool(((l[after] <= ob["hi"]) if s > 0 else (h[after] >= ob["lo"])).any())
        ob["broken"] = bool(((c[after] < ob["lo"]) if s > 0 else (c[after] > ob["hi"])).any())
        out.append(ob)
    return out


def vwap_series(df: pd.DataFrame) -> pd.Series | None:
    if "volume" not in df or df["volume"].fillna(0).sum() == 0:
        return None
    tp = (df["high"] + df["low"] + df["close"]) / 3.0
    day = _day(df.index)
    v = df["volume"].fillna(0).astype(float)
    return (tp * v).groupby(day.values).cumsum() / v.groupby(day.values).cumsum().replace(0, np.nan)


def read(df: pd.DataFrame, swing: int = 2, is_intraday: bool = False) -> dict | None:
    if df is None or len(df) < 25:
        return None
    d = df.iloc[-min(len(df), 260):].copy()
    sw = S.swings(d, swing)
    ev, trend = S.structure_events(d, sw)
    last = float(d["close"].iloc[-1])
    bias = "BULL" if trend > 0 else "BEAR" if trend < 0 else "NEUTRAL"

    obs_raw = [x for x in order_blocks(d, ev) if not x["broken"]]
    fvs_raw = [x for x in fvgs(d) if not x["filled"]]

    def fmt(z):
        edge = z["hi"] if last > z["hi"] else z["lo"] if last < z["lo"] else last
        return {
            "dir": z["dir"],
            "lo": round(z["lo"], 2),
            "hi": round(z["hi"], 2),
            "time": int(z["time"].timestamp()),
            "dist_pct": round((edge / last - 1) * 100, 2),
            "tested": z.get("tested", False),
            "status": z.get("status", "tested" if z.get("tested") else "untouched"),
        }

    near = lambda zs: sorted(zs, key=lambda z: abs((z["lo"] + z["hi"]) / 2 - last))[:4]
    liq: dict = {"swept": []}
    events_log = []
    vw_data = []

    if is_intraday:
        days = sorted(set(_day(d.index)))
        today = d[np.asarray(_day(d.index) == days[-1])]
        if len(days) > 1:
            prev = d[np.asarray(_day(d.index) == days[-2])]
            liq["pdh"] = round(float(prev["high"].max()), 2)
            liq["pdl"] = round(float(prev["low"].min()), 2)
            liq["pdc"] = round(float(prev["close"].iloc[-1]), 2)
        if len(today) >= 3:
            orb = today.iloc[:3]
            liq["or_hi"] = round(float(orb["high"].max()), 2)
            liq["or_lo"] = round(float(orb["low"].min()), 2)
        for k, side in (("pdh", 1), ("pdl", -1)):
            if k in liq:
                hit = today[today["high"] > liq[k]] if side > 0 else today[today["low"] < liq[k]]
                if len(hit):
                    status = "rejected" if (side > 0 and last < liq[k]) else "reclaimed" if (side < 0 and last > liq[k]) else "broken"
                    liq["swept"].append(f"{k.upper()} {status} {_hm(hit.index[0])}")
                    events_log.append((hit.index[0], f"{k.upper()} swept ({status})"))
        vw = vwap_series(d)
        if vw is not None:
            liq["vwap"] = round(float(vw.iloc[-1]), 2)
            vw_data = [{"time": int(t.timestamp()), "value": round(float(v), 2)} for t, v in vw.items() if t >= today.index[0] and not np.isnan(v)]
            up_vol = today[today["close"] >= today["open"]]["volume"].sum()
            tot_vol = today["volume"].sum()
            liq["buyers_pct"] = round(float(up_vol / tot_vol * 100)) if tot_vol > 0 else None
        today_ev = ev[ev["time"] >= today.index[0]] if len(ev) else ev
        for _, r in today_ev.iterrows():
            events_log.append((r["time"], f"{r['type']} {'up' if r['dir'] == 'bull' else 'down'} @ {r['level']:.1f}"))
    else:
        if len(d) >= 2:
            liq["pdh"] = round(float(d["high"].iloc[-2]), 2)
            liq["pdl"] = round(float(d["low"].iloc[-2]), 2)
            liq["pdc"] = round(float(d["close"].iloc[-2]), 2)
            if d["high"].iloc[-1] > d["high"].iloc[-2] and last < d["high"].iloc[-2]:
                liq["swept"].append("PDH swept & rejected")
            if d["low"].iloc[-1] < d["low"].iloc[-2] and last > d["low"].iloc[-2]:
                liq["swept"].append("PDL swept & reclaimed")
        for _, r in ev.tail(6).iterrows():
            events_log.append((r["time"], f"{r['type']} {'up' if r['dir'] == 'bull' else 'down'} @ {r['level']:.1f}"))

    events_log.sort(key=lambda x: x[0])
    last_ev = ev.iloc[-1] if len(ev) else None
    return {
        "price": round(last, 2),
        "bias": bias,
        "structure_last": None if last_ev is None else {
            "type": last_ev["type"],
            "dir": last_ev["dir"],
            "level": round(float(last_ev["level"]), 2),
            "label": f"{last_ev['type']} {'up' if last_ev['dir'] == 'bull' else 'down'}",
        },
        "order_blocks": [fmt(z) for z in near(obs_raw)],
        "fvgs": [fmt(z) for z in near(fvs_raw)],
        "liquidity": liq,
        "events_log": [{"time": _hm(t) if is_intraday else str(t.date()), "text": txt} for t, txt in events_log[-10:]],
        "markers": [
            {"time": int(r["time"].timestamp()), "type": r["type"], "dir": r["dir"], "level": round(float(r["level"]), 2)}
            for _, r in ev.tail(30).iterrows()
        ],
        "vwap": vw_data,
    }
