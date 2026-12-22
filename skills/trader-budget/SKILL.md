---
name: trader-budget
description: Whole-share INR position sizer capped by max loss per trade, max position %, and cash buffer.
---
# Budget & Position Sizer (Skill 6 of 11)
Calculates safe whole-share quantity in ₹ so no single stop breaches your configured max loss.

## CLI
```powershell
python skills/trader-budget/run.py BANKBARODA 290.3 278.14 314.63 LONG SWING
```
