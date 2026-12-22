---
name: trader-exit
description: Pre-entry Exit Planner setting protective stop-loss (atr:K, pct:X, or-mid, or-low, swing-low, price:X) and R-multiple target BEFORE entry.
---
# Exit Planner (Skill 4 of 11)
Refuses invalid stops/targets and computes Indian cost-adjusted Net R:R.

## CLI
```powershell
python skills/trader-exit/run.py BANKBARODA 290.3 LONG atr:1.5 2R SWING
```
