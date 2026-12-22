---
name: journal-intel
description: Audit paper trades or imported CSV trade logs via GET /api/journal to uncover recurring mistakes, weak IST hours, best setups, and expectancy improvements.
---

# Trading Journal Intelligence Skill

Fetch `/api/journal` to read `entries` and `intelligence`.
- Highlight weakest setup and weakest IST hour backed by trade count and R-expectancy.
- Flag trades worse than `-1.15R` as stop-discipline or gap-risk leaks.
- Recommend tightening gates or reducing sizing only where data supports it.
