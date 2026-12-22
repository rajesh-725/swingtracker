---
name: trader-entry
description: Strict closed-bar Entry Timer (ignores intra-bar wicks) for ORB 15m or key breakout price levels on NSE stocks.
---
# Entry Timer (Skill 3 of 11)
Verifies that a completed candle CLOSED beyond the trigger level (never wicks or partial bars).

## CLI
```powershell
python skills/trader-entry/run.py RELIANCE orb
python skills/trader-entry/run.py RELIANCE level 1300
```
