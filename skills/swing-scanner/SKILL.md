---
name: swing-scanner
description: Run SwingTracker's 4-Gate NSE Nifty swing and intraday scanner with market regime gating, entry precision comparison, and Indian cost-adjusted R:R.
---

# Swing Scanner Skill

Use `/api/scan?preset=STRICT` (or `BALANCED` / `RAW_BASELINE`) to scan the NSE Nifty 50 / Next 50 / F&O universe.

## Rules
1. Always inspect `regime.regime` and `regime.strategyPermissions` before selecting setups.
2. In `TREND_DOWN` or `HIGH_VOL_REVERSAL`, suppress breakout chasing and cut sizing.
3. For every candidate, compare all 3 entry options (`PULLBACK`, `BREAKOUT_RETEST`, `CONFIRMATION`) from `/api/stock/:symbol`.
4. Always run `/api/risk/check` before recommending a paper trade; respect `BLOCK` verdicts.
