"""Technical indicators, fractal swings, HH/HL/LH/LL, BOS/CHoCH, and NSE transaction cost math.
Adapted from market-lab/sx/structure.py & market-lab/lab/swing.py."""
import numpy as np
import pandas as pd


def ema(x: np.ndarray, n: int) -> np.ndarray:
    return pd.Series(x, dtype=float).ewm(span=n, adjust=False).mean().to_numpy()


def sma(x: np.ndarray, n: int) -> np.ndarray:
    return pd.Series(x, dtype=float).rolling(n).mean().to_numpy()


def rma(x: np.ndarray, n: int) -> np.ndarray:
    return pd.Series(x, dtype=float).ewm(alpha=1.0 / n, adjust=False).mean().to_numpy()


def shift(x: np.ndarray, k: int = 1, fill: float = np.nan) -> np.ndarray:
    out = np.empty(len(x), dtype=float)
    if k <= 0:
        return x.astype(float).copy()
    out[:k] = fill
    out[k:] = x[:-k]
    return out


def atr(h: np.ndarray, l: np.ndarray, c: np.ndarray, n: int = 14) -> np.ndarray:
    pc = shift(c, 1, c[0])
    tr = np.maximum(h - l, np.maximum(np.abs(h - pc), np.abs(l - pc)))
    return rma(tr, n)


def rsi(c: np.ndarray, n: int = 14) -> np.ndarray:
    d = np.diff(c, prepend=c[0])
    up = rma(np.maximum(d, 0.0), n)
    dn = np.maximum(rma(np.maximum(-d, 0.0), n), 1e-12)
    return 100.0 - 100.0 / (1.0 + up / dn)


def adx(h: np.ndarray, l: np.ndarray, c: np.ndarray, n: int = 14):
    a = np.maximum(atr(h, l, c, n), 1e-12)
    up = h - shift(h, 1, h[0])
    dn = shift(l, 1, l[0]) - l
    pdm = np.where((up > dn) & (up > 0), up, 0.0)
    mdm = np.where((dn > up) & (dn > 0), dn, 0.0)
    pdi = 100.0 * rma(pdm, n) / a
    mdi = 100.0 * rma(mdm, n) / a
    dx = 100.0 * np.abs(pdi - mdi) / np.maximum(pdi + mdi, 1e-12)
    return rma(dx, n), pdi, mdi


def supertrend(h: np.ndarray, l: np.ndarray, c: np.ndarray, n: int = 10, mult: float = 3.0):
    a = atr(h, l, c, n)
    hl2 = (h + l) / 2.0
    up, dn = hl2 - mult * a, hl2 + mult * a
    fu, fd, d = up.copy(), dn.copy(), np.ones(len(c))
    for i in range(1, len(c)):
        fu[i] = max(up[i], fu[i - 1]) if c[i - 1] > fu[i - 1] else up[i]
        fd[i] = min(dn[i], fd[i - 1]) if c[i - 1] < fd[i - 1] else dn[i]
        d[i] = 1.0 if c[i] > fd[i - 1] else -1.0 if c[i] < fu[i - 1] else d[i - 1]
    return d, np.where(d > 0, fu, fd)


def efficiency_ratio(c: np.ndarray, n: int = 10) -> float:
    if len(c) <= n:
        return 0.0
    net = abs(float(c[-1] - c[-1 - n]))
    path = float(np.sum(np.abs(np.diff(c[-n - 1:]))))
    return round(net / path, 2) if path > 0 else 0.0


def indian_cost_frac(horizon: str = "SWING", notional: float = 100_000.0) -> float:
    """Realistic NSE round-trip transaction cost fraction (from market-lab/lab/swing.py)."""
    notional = max(notional, 10_000.0)
    if horizon == "SWING":
        stt = 0.002
        stamp = 0.00015
        txn = 2 * 0.0000297
        sebi = 2 * 0.000001
        dp = 15.93 / notional
        gst = 0.18 * (txn + sebi + dp)
        slip = 0.001
        return stt + stamp + txn + sebi + dp + gst + slip
    brok = 2 * min(20.0, 0.0003 * notional) / notional
    stt = 0.00025
    stamp = 0.00003
    txn = 2 * 0.0000297
    sebi = 2 * 0.000001
    gst = 0.18 * (brok + txn + sebi)
    slip = 0.0006
    return brok + stt + stamp + txn + sebi + gst + slip


def swings(df: pd.DataFrame, n: int = 2) -> pd.DataFrame:
    h, l = df["high"].to_numpy(), df["low"].to_numpy()
    out = []
    for i in range(n, len(df) - n):
        if h[i] == h[i - n : i + n + 1].max():
            out.append((df.index[i], "H", float(h[i]), df.index[i + n]))
        if l[i] == l[i - n : i + n + 1].min():
            out.append((df.index[i], "L", float(l[i]), df.index[i + n]))
    return pd.DataFrame(out, columns=["time", "kind", "price", "confirmed_at"])


def structure_events(df: pd.DataFrame, sw: pd.DataFrame) -> tuple[pd.DataFrame, int]:
    events, trend = [], 0
    hi = lo = None
    used_hi = used_lo = None
    if sw.empty:
        return pd.DataFrame(columns=["time", "type", "dir", "level"]), 0
    sw_sorted = sw.sort_values("confirmed_at")
    sw_rows = list(zip(sw_sorted["time"].tolist(), sw_sorted["kind"].tolist(), sw_sorted["price"].tolist(), sw_sorted["confirmed_at"].tolist()))
    j = 0
    ns = len(sw_rows)
    times = df.index.tolist()
    closes = df["close"].to_numpy()
    for i in range(len(times)):
        t = times[i]
        while j < ns and sw_rows[j][3] <= t:
            r = sw_rows[j]
            if r[1] == "H":
                hi = r
            else:
                lo = r
            j += 1
        c = closes[i]
        if hi is not None and c > hi[2] and used_hi != hi[0]:
            events.append((t, "CHoCH" if trend < 0 else "BOS", "bull", float(hi[2])))
            trend, used_hi = 1, hi[0]
        elif lo is not None and c < lo[2] and used_lo != lo[0]:
            events.append((t, "CHoCH" if trend > 0 else "BOS", "bear", float(lo[2])))
            trend, used_lo = -1, lo[0]
    return pd.DataFrame(events, columns=["time", "type", "dir", "level"]), trend
