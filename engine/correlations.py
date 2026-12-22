"""Rolling 20d/60d cross-asset Pearson correlations & sector macro thesis alignment (Prompt 1 #6)."""
import numpy as np
import pandas as pd

from .universe import MACRO


def _ret_series(df: pd.DataFrame | None) -> pd.Series | None:
    if df is None or len(df) < 15:
        return None
    s = df["close"].pct_change().dropna()
    s.index = pd.Index(s.index.date)
    return s.groupby(level=0).last()


def _corr(a: pd.Series | None, b: pd.Series | None, win: int = 60) -> float | None:
    if a is None or b is None:
        return None
    j = pd.concat([a, b], axis=1, join="inner").dropna().tail(win)
    if len(j) < 12:
        return None
    v = float(j.iloc[:, 0].corr(j.iloc[:, 1]))
    return None if np.isnan(v) else round(v, 2)


def _chg(df: pd.DataFrame | None, n: int) -> float | None:
    if df is None or len(df) <= n:
        return None
    p0, p1 = float(df["close"].iloc[-1 - n]), float(df["close"].iloc[-1])
    return round((p1 / p0 - 1) * 100, 2) if p0 > 0 else None


def macro_readings(macro_dfs: dict[str, pd.DataFrame]) -> list[dict]:
    nr = _ret_series(macro_dfs.get("nifty"))
    out = []
    for d in MACRO:
        df = macro_dfs.get(d["key"])
        rs = _ret_series(df)
        out.append({
            "key": d["key"],
            "label": d["label"],
            "symbol": d["symbol"],
            "last": round(float(df["close"].iloc[-1]), 2) if df is not None and len(df) else None,
            "chg1d": _chg(df, 1),
            "chg1m": _chg(df, 21),
            "chg3m": _chg(df, 63),
            "corr20": 1.0 if d["key"] == "nifty" else _corr(rs, nr, 20),
            "corr60": 1.0 if d["key"] == "nifty" else _corr(rs, nr, 60),
        })
    return out


def sector_thesis(sector: str, readings: list[dict]) -> tuple[str, str]:
    m = {x["key"]: x for x in readings}
    dxy = (m.get("dxy") or {}).get("chg1m") or 0
    brent = (m.get("brent") or {}).get("chg1m") or 0
    inr = (m.get("usdinr") or {}).get("chg1m") or 0
    spx = (m.get("spx") or {}).get("chg1m") or 0
    cop = (m.get("copper") or {}).get("chg1m") or 0
    vix = (m.get("vix") or {}).get("last") or 14
    score, notes = 0, []
    if sector == "IT":
        if spx > 1.5: score += 1; notes.append(f"SPX +{spx}%")
        if spx < -2: score -= 1; notes.append(f"SPX {spx}%")
        if inr > 0.5: score += 1; notes.append("INR softer")
    elif sector == "Pharma":
        if inr > 0.5 or dxy > 1: score += 1; notes.append("USD export tailwind")
    elif sector == "Metal":
        if cop > 2: score += 1; notes.append(f"Copper +{cop}%")
        if cop < -2: score -= 1; notes.append(f"Copper {cop}%")
        if dxy > 1.8: score -= 1; notes.append(f"DXY +{dxy}%")
    elif sector in ("Auto", "FMCG", "Infra"):
        if brent < -2: score += 1; notes.append(f"Crude {brent}%")
        if brent > 4: score -= 1; notes.append(f"Crude +{brent}%")
    elif sector in ("Bank", "PSU Bank", "Fin Services", "Realty"):
        if dxy > 2: score -= 1; notes.append(f"DXY +{dxy}%")
        if spx > 1.5: score += 1; notes.append("Risk-on SPX")
        if vix > 18: score -= 1; notes.append(f"VIX {vix}")
    tag = "SUPPORTS" if score > 0 else "CONTRADICTS" if score < 0 else "NEUTRAL"
    return tag, (", ".join(notes) or "Neutral macro backdrop")


def full_matrix(macro_dfs: dict[str, pd.DataFrame], sector_dfs: dict[str, pd.DataFrame]) -> dict:
    reads = macro_readings(macro_dfs)
    rets = {d["key"]: _ret_series(macro_dfs.get(d["key"])) for d in MACRO}
    labels = [d["label"] for d in MACRO]
    keys = [d["key"] for d in MACRO]
    mat = [[1.0 if k1 == k2 else _corr(rets[k1], rets[k2], 60) for k2 in keys] for k1 in keys]

    sec_rows = []
    for sname, sdf in sector_dfs.items():
        sr = _ret_series(sdf)
        tag, note = sector_thesis(sname, reads)
        sec_rows.append({
            "sector": sname,
            "dxy": _corr(sr, rets.get("dxy"), 60),
            "usdinr": _corr(sr, rets.get("usdinr"), 60),
            "brent": _corr(sr, rets.get("brent"), 60),
            "spx": _corr(sr, rets.get("spx"), 60),
            "vix": _corr(sr, rets.get("vix"), 60),
            "us10y": _corr(sr, rets.get("us10y"), 60),
            "thesis": tag,
            "note": note,
        })
    return {"assets": reads, "labels": labels, "matrix": mat, "sectors": sec_rows}
