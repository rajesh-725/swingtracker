---
name: timemachine-replay
description: Replay a planned NSE swing or intraday trade through 2,000–10,000 conservative stop-first Monte Carlo simulations via POST /api/timemachine.
---

# Time Machine Replay Skill

Before logging a paper trade, call `POST /api/timemachine` with `{ symbol, horizon, direction, entry, stopLoss, target, replays: 5000 }`.

## Interpretation
- Compare `actualDecidedSharePct` against `breakEvenSharePct` (`1 / (1 + R)`).
- Treat `neitherPct > 40%` as time-exit dominated.
- Simulation uses historical bar ratios only; earnings, regulatory shocks, and overnight gaps can exceed historical distributions.
