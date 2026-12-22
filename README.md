# SwingTracker v3 — Pure Python NSE Signal, Swing Lab & 11-Skill Terminal

A **100% Python** (`ThreadingHTTPServer` + `numpy` + `pandas` + `tzdata`) local market workbench combining:

- **[`heysanjeevv/market-lab`](https://github.com/heysanjeevv/market-lab)** — Pure-black Dark / Light visual system (`Barlow Condensed` + `Inter` + `JetBrains Mono`), **Smart Money Displacement Flow**, **Sector Bubble Horizon Map**, **Swing Lab Equity Curve** (with shaded `CASH` bands when Nifty < 200-DMA), **TradingView `lightweight-charts` v4.2.0**, circular **Score Ring (`/100`) Research Note**, 7-quarter combo bars+line, and Indian CNC/MIS cost model.
- **[`Jakeschincariol/day-trader-skill`](https://github.com/Jakeschincariol/day-trader-skill)** — **ALL 11 skills** adapted natively for Indian NSE equities (each in `skills/trader-*/` with `SKILL.md` + executable `run.py`), powering **ONE single unified research-backed pipeline** (**no `STRICT`/`BAL`/`RAW` mode toggles!**).
- **Prompts 1 & 2** — Objective Market Regime permissions, 3 Entry Precision options, Failed-Setup filters, 60-day Macro Correlations (`DXY`, `USD/INR`, `Brent`, `Copper`, `Gold`, `S&P 500`, `US 10Y`, `India VIX`), **Autonomous Self-Paper-Trading Validation** (Forward + Walk-Forward), **Trading Journal Intelligence**, and **9-Section Institutional Equity IC Memo** (zero fabrication, hard solvency veto).

---

## The 11 Unified NSE Agent Skills (`skills/trader-*/`)

| # | Skill | Job |
| :-: | :--- | :--- |
| 1 | `trader-scanner` | Two-stage Nifty 50/Next 50/F&O daily & 5m ORB/VWAP/SMC scan |
| 2 | `trader-news` | NSE corporate announcements & Google News India RSS risk flags |
| 3 | `trader-entry` | Strict closed-bar trigger check (ignores wicks & partial bars) |
| 4 | `trader-exit` | Pre-entry stop & R-target planner (`atr:K`, `pct:X`, `or-mid`, `swing-low`) |
| 5 | `trader-timemachine` | Seeded stop-first Monte Carlo replay vs break-even `1/(1+R)` |
| 6 | `trader-budget` | Whole-share INR position sizer (risk cap, pos cap, cash buffer) |
| 7 | `trader-risk` | Mechanical `PASS`/`BLOCK` + SHA-256 fingerprint |
| 8 | `trader-broker` | Paper-only ticket requiring literal `"yes"` for ONE order |
| 9 | `trader-alerts` | Price/Stop/Target + NSE opening bell & `15:15 IST` flat-by alerts |
| 10 | `trader-analyst` | 9-section Institutional Equity IC Memo (`/100` + solvency veto) |
| 11 | `trader-deals` | NSE Bulk & Block Deals tracker (India equivalent of `trader-pelosi`) |

---

## Quick Start

```powershell
pip install -r requirements.txt
python -m unittest discover -s tests -v
python app.py                      # Open http://localhost:8820
python auto_paper_cli.py --wf 60   # Headless auto-paper sync + 60d walk-forward proof
```
