# SwingTracker v2 — Pure Python NSE Signal, Swing Lab & IC Research Terminal

A **100% Python** (`ThreadingHTTPServer` + `numpy` + `pandas` + `tzdata`) local market terminal combining:

- **[`heysanjeevv/market-lab`](https://github.com/heysanjeevv/market-lab)** — Pure-black Dark / Light visual design system (`Barlow Condensed` + `Inter` + `JetBrains Mono`), **Smart Money Displacement Flow**, **Sector Bubble Horizon Map** (`RUNNING` zone above Nifty 50), **Swing Lab Portfolio Equity Curve** (with shaded `CASH` bands when Nifty < 200-DMA), **TradingView `lightweight-charts` v4.2.0** SMC chart, circular **Score Ring (`/100`) Research Note**, 7-quarter combo bars+line, and Indian CNC transaction cost model.
- **[`Jakeschincariol/day-trader-skill`](https://github.com/Jakeschincariol/day-trader-skill)** — Two-stage polite Yahoo scanning (`query2` → `query1` fallback), closed-bar intraday discipline, deterministic stop-first **Monte Carlo Time Machine**, whole-share position sizer, **SHA-fingerprinted Risk Gate (`PASS`/`BLOCK`)**, **explicit single-order `"yes"` approval**, and modular `SKILL.md` agent workflows.
- **Prompts 1 & 2** — Objective Market Regime permissions, 3 Entry Precision methods (`Pullback`, `Breakout Retest`, `Confirmation`), Failed-Setup filters, 60-day **Macro Cross-Asset Correlations** (`DXY`, `USD/INR`, `Brent`, `Copper`, `Gold`, `S&P 500`, `US 10Y`, `India VIX`), **Trading Journal Intelligence**, and **9-Section Institutional Equity IC Memo** (with hard solvency veto, `>=35` score / `>=50` verdict weight guards, and zero fabrication).

> **Zero Node.js / Zero npm / Zero build step.** Uses only `numpy`, `pandas`, `tzdata`. No `flowtrendswip` code. Paper trading only — not SEBI-registered investment advice.

---

## Quick Start

```powershell
# Windows (or double-click run.bat)
pip install -r requirements.txt
python -m unittest discover -s tests -v
python app.py
```

Open **http://localhost:8820**.

---

## Views
1. **Smart Money & Picks:** Glowing displacement flow graph, Market Regime gate, Top Swing Longs, Intraday 5m Setups (`ORB 15m`, `VWAP`, `PDH/PDL Sweeps`), and Short/F&O Watchlist.
2. **Sector Map & Macro:** Interactive bubble horizon chart relative to Nifty 50 (`Today / 1W / 1M / 3M`), breadth, clickable leaders, and 60-day macro correlation matrix + sector thesis alignment.
3. **Swing Lab & Time Machine:** Portfolio equity curve vs Equal-Weight Universe vs Nifty 50 (shaded `CASH` bands), 13-strategy single-stock backtester with Indian CNC costs, and 5,000-path stop-first Monte Carlo Time Machine fan chart.
4. **Stock Chart & Research Note Modal:** TradingView `lightweight-charts` candlestick chart (`1D` / `5m`) with SMC `BOS`/`CHoCH` markers, OB/FVG/PDH/PDL/Signal lines, 3 Entry Precision options, circular `/100` IC Score Ring, 7-quarter combo chart, Bear/Base/Bull valuation, and unverified AR checklist.
5. **Risk & Journal:** Fingerprinted pre-trade risk gate, literal `"yes"` single-order approval ticket, CSV importer, and Trading Journal Intelligence Analyst.
