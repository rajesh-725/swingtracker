---
name: trader-timemachine
description: Deterministic seeded Monte Carlo replay (stop-first intrabar rule) comparing target hit share vs break-even 1/(1+R) before risking capital.
---
# Time Machine (Skill 5 of 11)
Replays 5,000+ simulated paths from the stock's own recent bar ratios + checks historical non-overlapping windows.

## CLI
```powershell
python skills/trader-timemachine/run.py BANKBARODA 290.3 278.14 314.63 LONG SWING
```
