---
name: trader-broker
description: Paper-only order ticket & explicit literal 'yes' approval gate for ONE fingerprinted order (never places live broker orders).
---
# Order Ticket & Approval Gate (Skill 8 of 11)
Enforces explicit human-in-the-loop approval: refuses `"ok"`, `"sure"`, or batch approvals. Logs append-only to `data/paper_trades.json` and `data/journal/swingtracker-journal.md`.

## CLI
```powershell
python skills/trader-broker/run.py BANKBARODA 290.3 278.14 314.63 yes
```
