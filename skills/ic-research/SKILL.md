---
name: ic-research
description: Generate a sceptical, evidence-driven 9-section Institutional Investment Committee memo for any NSE equity via /api/research/:symbol.
---

# Institutional Equity IC Research Skill

Fetches reported NSE consolidated quarterly filings, quote/PE, sector peers, macro sensitivities, Wikipedia overview, and daily technicals via `/api/research/:symbol`.

## Non-Negotiable Rules
1. Distinguish **Reported Data**, **Calculated Metrics**, **Analyst Assumptions**, and **Unverified Primary-Filing Items**.
2. Never fabricate ROE/ROCE, OCF/FCF, RPTs, pledging %, auditor notes, or concall commentary when unavailable.
3. Respect `vetoTriggered`: a solvency or governance red flag overrides the weighted `/100` score.
4. Separate business quality from valuation and entry timing.
