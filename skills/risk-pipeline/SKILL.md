---
name: risk-pipeline
description: SHA-fingerprinted pre-trade risk gate and literal 'yes' single-order paper approval.
---
1. `POST /api/risk/check` -> returns `PASS`/`BLOCK` + `fingerprint`.
2. `POST /api/journal/approve` -> requires `reply: "yes"` for ONE exact order. Never batch-approve.
