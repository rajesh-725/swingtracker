---
name: trader-risk
description: Mechanical pre-trade Risk Manager returning PASS/BLOCK plus a SHA-256 fingerprint of the exact order parameters.
---
# Risk Manager (Skill 7 of 11)
Blocks any trade breaching per-trade risk, daily loss cap, max concurrent positions, duplicate symbol, min R:R, or cash buffer.

## CLI
```powershell
python skills/trader-risk/run.py BANKBARODA 290.3 278.14 314.63 LONG SWING
```
