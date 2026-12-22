---
name: trader-scanner
description: Two-stage NSE Nifty 50 / Next 50 / F&O chart scanner for Swing & Intraday 5m setups using the single unified research-backed pipeline (no mode toggles).
---
# Chart Scanner (Skill 1 of 11)
Runs the unified SwingTracker scan across liquid NSE equities: objective Nifty+VIX+ER10+Breadth market regime, Smart Money displacement, 13 Swing setups, and 5m ORB/VWAP/Liquidity Sweep setups.

## CLI
```powershell
python skills/trader-scanner/run.py
```
## Pipeline Order
`scanner -> news -> entry -> exit -> timemachine -> budget -> risk -> broker (yes) -> alerts`
