---
name: timemachine-replay
description: Conservative stop-first Monte Carlo trade replay before risking capital.
---
Use `POST /api/timemachine` with `{symbol, horizon, direction, entry, stop, target, replays: 5000, seed: 19}`.
Compare `decided_pct` against `be_pct` (`1/(1+R)`).
