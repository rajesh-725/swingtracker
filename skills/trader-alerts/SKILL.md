---
name: trader-alerts
description: Price, stop, target, opening auction, and 15:15 IST flat-by alerts checker for NSE SwingTracker positions.
---
# Price Alerts (Skill 9 of 11)
Tracks `ABOVE`, `BELOW`, `STOP`, and `TARGET` alerts in `data/alerts.json` plus automatic NSE opening bell & intraday square-off warnings.

## CLI
```powershell
python skills/trader-alerts/run.py list
python skills/trader-alerts/run.py add BANKBARODA STOP 278.0 "Swing stop"
```
