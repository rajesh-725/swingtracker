"""Monte Carlo Time Machine — deterministic seeded trade replay before risking capital.
Ported directly from Jakeschincariol/day-trader-skill/trader-timemachine/timemachine.py
with conservative stop-first intrabar rule and break-even share edge verdict."""
import random
import numpy as np
import pandas as pd


def _pct(arr_sorted: list[float], q: float) -> float:
    if not arr_sorted:
        return 0.0
    idx = min(len(arr_sorted) - 1, max(0, int(q * len(arr_sorted))))
    return float(arr_sorted[idx])


def run(df: pd.DataFrame, symbol: str, horizon: str, direction: str,
        entry: float, stop: float, target: float,
        replays: int = 5000, seed: int = 19, steps: int | None = None) -> dict:
    sgn = 1.0 if direction == "LONG" else -1.0
    risk = (entry - stop) * sgn
    reward = (target - entry) * sgn
    if risk <= 0 or reward <= 0:
        raise ValueError("Stop and target must sit on valid sides of entry.")
    rr = reward / risk
    replays = max(500, min(10_000, int(replays)))
    steps = steps or (40 if horizon == "INTRADAY" else 15)
    max_chg = 0.05 if horizon == "INTRADAY" else 0.18

    o, h, l, c = (df[k].to_numpy(dtype=float) for k in ("open", "high", "low", "close"))
    pool = []
    for i in range(1, len(c)):
        pc = c[i - 1]
        if pc <= 0 or c[i] <= 0 or abs(c[i] / pc - 1.0) > max_chg:
            continue
        pool.append((h[i] / pc, l[i] / pc, c[i] / pc))
    if len(pool) < 30:
        raise ValueError(f"Need >= 30 clean bars for Time Machine replay (got {len(pool)}).")

    rng = random.Random(seed)
    n_pool = len(pool)
    fan_cap = min(1500, replays)
    step_vals = [[] for _ in range(steps + 1)]
    hits_t = hits_s = hits_n = green = 0
    sum_r = 0.0
    exits = []

    for r in range(replays):
        px = entry
        state = 0  # 0 open, 1 target, -1 stop
        exit_px = entry
        if r < fan_cap:
            step_vals[0].append(entry)
        for s in range(1, steps + 1):
            hr, lr, cr = pool[rng.randrange(n_pool)]
            hi, lo, cl = px * hr, px * lr, px * cr
            if state == 0:
                if direction == "LONG":
                    if lo <= stop:
                        state, exit_px = -1, stop
                    elif hi >= target:
                        state, exit_px = 1, target
                else:
                    if hi >= stop:
                        state, exit_px = -1, stop
                    elif lo <= target:
                        state, exit_px = 1, target
            px = cl
            if r < fan_cap:
                step_vals[s].append(px if state == 0 else exit_px)
        if state == 0:
            exit_px = px
            hits_n += 1
            rm = ((exit_px - entry) * sgn) / risk
        elif state == 1:
            hits_t += 1
            rm = rr
        else:
            hits_s += 1
            rm = -1.0
        sum_r += rm
        if state == 1 or (state == 0 and (exit_px - entry) * sgn > 0):
            green += 1
        exits.append(exit_px)

    exits.sort()
    decided = hits_t + hits_s
    be = 1.0 / (1.0 + rr)
    act = (hits_t / decided) if decided > 0 else 0.5
    gap = (act - be) * 100.0
    avg_r = sum_r / replays
    neither_pct = hits_n / replays * 100.0

    if abs(gap) < 5:
        verdict, tone = ("Close to a coin flip" if abs(rr - 1.0) < 0.05 else "Close to break-even"), "NEUTRAL"
    elif gap >= 15:
        verdict, tone = "Strongly leans toward the target", "POSITIVE"
    elif gap >= 5:
        verdict, tone = "Leans toward the target", "POSITIVE"
    elif gap <= -15:
        verdict, tone = "Strongly leans toward the stop", "NEGATIVE"
    else:
        verdict, tone = "Leans toward the stop", "NEGATIVE"

    fan = []
    for s, b in enumerate(step_vals):
        b.sort()
        fan.append({
            "step": s,
            "p05": round(_pct(b, 0.05), 2),
            "p25": round(_pct(b, 0.25), 2),
            "p50": round(_pct(b, 0.50), 2),
            "p75": round(_pct(b, 0.75), 2),
            "p95": round(_pct(b, 0.95), 2),
        })

    hmin, hmax = _pct(exits, 0.01), _pct(exits, 0.99)
    bins = 20
    bw = max(0.01, (hmax - hmin) / bins)
    cnt = [0] * bins
    for p in exits:
        idx = min(bins - 1, max(0, int((p - hmin) / bw)))
        cnt[idx] += 1
    hist = [{"lo": round(hmin + i * bw, 2), "hi": round(hmin + (i + 1) * bw, 2), "pct": round(cnt[i] / replays * 100, 1)} for i in range(bins)]

    # Non-overlapping historical rule replay
    h_n = h_w = 0
    h_sr = 0.0
    sd_pct, td_pct = risk / entry, reward / entry
    for i in range(0, len(c) - steps, max(5, steps)):
        ep = c[i]
        sp = ep * (1 - sgn * sd_pct)
        tp = ep * (1 + sgn * td_pct)
        rm = ((c[i + steps] - ep) * sgn) / (ep * sd_pct)
        for j in range(i + 1, i + steps + 1):
            if direction == "LONG":
                if l[j] <= sp: rm = -1.0; break
                if h[j] >= tp: rm = rr; break
            else:
                if h[j] >= sp: rm = -1.0; break
                if l[j] <= tp: rm = rr; break
        h_n += 1
        if rm > 0: h_w += 1
        h_sr += rm

    note_parts = []
    if neither_pct > 40:
        note_parts.append(f"{neither_pct:.1f}% hit neither side in {steps} bars (time exit dominates).")
    if (gap > 0 and avg_r < 0) or (gap < 0 and avg_r > 0):
        note_parts.append(f"Average R ({avg_r:+.2f}R) diverges from decided-share lean.")
    note_parts.append("Built from historical bar ratios; news, gaps & earnings shocks can exceed the pool.")

    return {
        "symbol": symbol,
        "horizon": horizon,
        "direction": direction,
        "entry": round(entry, 2),
        "stop": round(stop, 2),
        "target": round(target, 2),
        "rr": round(rr, 2),
        "replays": replays,
        "seed": seed,
        "steps": steps,
        "bars_in_pool": len(pool),
        "target_pct": round(hits_t / replays * 100, 1),
        "stop_pct": round(hits_s / replays * 100, 1),
        "neither_pct": round(neither_pct, 1),
        "green_pct": round(green / replays * 100, 1),
        "be_pct": round(be * 100, 1),
        "decided_pct": round(act * 100, 1),
        "edge_gap_pts": round(gap, 1),
        "avg_r": round(avg_r, 2),
        "p05_exit": round(_pct(exits, 0.05), 2),
        "median_exit": round(_pct(exits, 0.50), 2),
        "p95_exit": round(_pct(exits, 0.95), 2),
        "verdict": verdict,
        "tone": tone,
        "note": " ".join(note_parts),
        "fan": fan,
        "hist": hist,
        "historical": {"samples": h_n, "win_pct": round(h_w / h_n * 100) if h_n else 0, "avg_r": round(h_sr / h_n, 2) if h_n else 0},
    }
