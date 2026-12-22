# SwingTracker v4 — Pure Python 17-Skill NSE Trading & Investing Desk

A **100% Python** (`ThreadingHTTPServer` + `numpy` + `pandas` + `tzdata`) local market workbench combining:

- **[`heysanjeevv/market-lab`](https://github.com/heysanjeevv/market-lab)** — Pure-black Dark / Light visual system (`Barlow Condensed` + `Inter` + `JetBrains Mono`), **Smart Money Displacement Flow**, **Sector Bubble Horizon Map**, **Swing Lab Equity Curve** (with shaded `CASH` bands when Nifty < 200-DMA), **TradingView `lightweight-charts` v4.2.0**, circular **Score Ring (`/100`) Research Note**, **Opening Gap Study**, **Adaptive Strategy Rotator**, and Indian CNC/MIS cost model.
- **[`Jakeschincariol/day-trader-skill`](https://github.com/Jakeschincariol/day-trader-skill)** (v2) + **[`Jakeschincariol/trader-skill`](https://github.com/Jakeschincariol/trader-skill)** (v1) — **17 unified Indian NSE skills** (`skills/trader-*/`, each with `SKILL.md` + callable `run.py`), powering **one single research-backed pipeline**.
- **Prompts 1 & 2** — Objective Market Regime permissions, 3 Entry Precision options, Failed-Setup filters, 60-day Macro Correlations, **Autonomous Self-Paper-Trading Validation**, **Trading Journal Intelligence**, and **9-Section Institutional Equity IC Memo** (zero fabrication, hard solvency veto).

---

## All 17 Unified NSE Skills (`skills/trader-*/`)

| # | Skill | Source | Job |
| :-: | :--- | :--- | :--- |
| 1 | `trader-scanner` | day-trader-skill + market-lab | Nifty 50/Next 50/F&O daily & 5m ORB/VWAP/SMC scan |
| 2 | `trader-news` | day-trader-skill | NSE corporate announcements & Google News India RSS |
| 3 | `trader-entry` | day-trader-skill | Strict closed-bar trigger check (ignores wicks) |
| 4 | `trader-exit` | day-trader-skill | Pre-entry stop & R-target planner (`atr:K`, `pct:X`, `or-mid`, `swing-low`) |
| 5 | `trader-timemachine` | day-trader-skill | Seeded stop-first Monte Carlo replay vs break-even `1/(1+R)` |
| 6 | `trader-budget` | day-trader-skill | Whole-share INR position sizer (risk cap, pos cap, cash buffer) |
| 7 | `trader-risk` | day-trader-skill | Mechanical `PASS`/`BLOCK` + SHA-256 fingerprint |
| 8 | `trader-broker` | day-trader-skill | Paper-only ticket requiring literal `"yes"` for ONE order |
| 9 | `trader-alerts` | day-trader-skill | Price/Stop/Target + NSE opening bell & `15:15 IST` flat-by |
| 10 | `trader-analyst` | day-trader-skill + market-lab | 9-section Institutional Equity IC Memo (`/100` + veto) |
| 11 | `trader-deals` | day-trader-skill (`pelosi`) | NSE Bulk & Block Deals institutional disclosures |
| 12 | `trader-screener` | **trader-skill v1** | Custom RS63/Vol×/ATR%/52W/Wyckoff stock screener |
| 13 | `trader-copycat` | **trader-skill v1** | NSE FII/DII flows & weight-capped momentum basket |
| 14 | `trader-rebalance` | **trader-skill v1** | Whole-share Buy/Sell/Hold drift rebalance orders |
| 15 | `trader-tax` | **trader-skill v1** | Indian STCG (20%) / LTCG (12.5%, ₹1.25L exempt) & loss harvest |
| 16 | `trader-gaps` | **market-lab** | Opening Gap Fill vs Gap-and-Go odds per NSE stock |
| 17 | `trader-adaptive` | **market-lab** | Trailing strategy rotation (`ACTIVE` / `REDUCED` / `PAUSE`) |

*(Paper-trade journals and runtime caches are gitignored so the repository stays clean.)*

---

## Quick Start

```powershell
pip install -r requirements.txt
python -m unittest discover -s tests -v
python app.py                      # Open http://localhost:8820
python auto_paper_cli.py --wf 60   # Optional headless validation run
```
