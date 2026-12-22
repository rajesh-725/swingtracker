---
name: swing-scanner
description: Two-stage NSE Swing & Intraday scanner using market-lab features and Prompt 1 regime/trap filters.
---
Use `GET /api/scan?preset=STRICT` (`STRICT` / `BALANCED` / `RAW`).
Always check `regime.permissions` first, inspect all 3 entry options (`PULLBACK`, `RETEST`, `CONFIRM`), and validate stops via `/api/risk/check`.
