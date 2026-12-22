# SwingTracker — NSE Institutional Signal, Backtest & Equity Research Terminal

A unified, local-first **Node.js + TypeScript + React** trading workbench for **NSE Nifty 50 / Next 50 / F&O stocks**, synthesizing the strongest engineering ideas from three open-source toolkits:

- **[`heysanjeevv/market-lab`](https://github.com/heysanjeevv/market-lab)** — NSE sector relative strength map, 13-strategy CNC delivery swing backtester with realistic Indian transaction costs, SMC zones, and NSE public filing / macro research architecture.
- **[`Jakeschincariol/day-trader-skill`](https://github.com/Jakeschincariol/day-trader-skill)** — Modular `SKILL.md` agent workflows, Monte Carlo **Time Machine** replay (conservative stop-first rule + break-even edge gap verdict), mechanical pre-trade risk gate (`PASS`/`BLOCK`), paper-trading-first human approval.
- **[`rajesh-725/flowtrendswip`](https://github.com/rajesh-725/flowtrendswip)** — Dark institutional terminal UX, 4-Gate signal filtering (`STRICT` / `BALANCED` / `RAW_BASELINE`), market regime gating, OB/FVG overlays, and automated Markdown/JSON trade journaling.

> **Disclaimer:** Educational and research software only — **not** SEBI-registered financial or investment advice. Live broker execution is intentionally omitted; **paper trading with explicit human approval** is enforced by default.

---

## Core Modules

1. **Today's Picks (Command Center):**
   - Objective **Market Regime Classifier** (`TREND_UP`, `TREND_DOWN`, `SIDEWAYS_RANGE`, `HIGH_VOL_REVERSAL`) using Nifty 50 EMA20/50/SMA200, Efficiency Ratio (`ER10`), India VIX, and universe advancing breadth — turning strategy families `ENABLED` / `REDUCED` / `BLOCKED`.
   - Top **Swing Long**, **Intraday 5m** (`ORB 15m`, `VWAP`, `PDH/PDL Liquidity Sweeps`), and **Short / F&O Watchlist** signals ranked by a 7-component conviction score and 4-Gate filters.
   - Macro pulse strip (`DXY`, `USD/INR`, `Brent`, `Copper`, `Gold`, `S&P 500`, `US 10Y`, `India VIX`).
2. **Chart & 4-Gate Inspector:**
   - High-DPI interactive HTML5 Canvas candlestick chart (`1D` / `5m`) with `EMA20 / SMA50 / SMA200 / VWAP`, SMC **Order Blocks & FVGs**, `PDH/PDL/ORH/ORL`, and Signal Entry/SL/Target bands.
   - **3 Entry Precision Methods** side-by-side (`Pullback`, `Breakout Retest`, `Confirmation Close`) with R:R and execution rules.
   - **Pre-Trade Risk Sizer (Paper Ticket):** Auto-sizes position in `₹`, checks daily loss, cash buffer, max position %, duplicate symbol, min R:R, and estimates full NSE charges.
3. **Sector Map & Macro Correlations:**
   - NSE Sector Relative Strength (`1D / 1W / 1M / RS3M vs Nifty`), breadth bars, and clickable leaders.
   - Rolling **60-day Pearson Correlation Matrix** across global macro assets & sector thesis alignment (`SUPPORTS` / `NEUTRAL` / `CONTRADICTS`).
4. **Strategy Lab & Monte Carlo Time Machine:**
   - **13-Strategy Indian CNC Delivery Backtester** (`rr2_20`, `rr3_40`, `ema20`, `trail3`, `time10`) with gap-through-stop fills, full Indian costs (`STT + Stamp + Exch + SEBI + DP + GST + Slippage`), and **Uptrend vs Non-Uptrend** regime splits.
   - **Deterministic Seeded Monte Carlo Time Machine** (`2,000–10,000` replays) with SVG Fan Chart (`P5/P25/P50/P75/P95`), outcome histogram, break-even edge gap verdict, and historical rule check.
5. **Institutional Equity IC Research Memo:**
   - Structured 9-section memo covering Executive Summary, Business Quality, Reported NSE Consolidated Quarterly Financials, Valuation Scenarios (`Bear/Base/Bull`), Peer Comps, Technical Structure vs Fundamentals, Macro Drivers, Top 5 Risks, Governance Checklist, 4-Quarter Monitoring, and Weighted `/100` Score with Hard Solvency Veto.
   - **Strict Zero-Fabrication Policy:** Missing primary-filing items (OCF/FCF, ROE/ROCE, debtor days, RPTs, pledging, auditor notes, concall transcripts) are explicitly flagged as *Unverified* instead of guessed.
6. **Risk & Trading Journal Intelligence:**
   - Persistent paper-trade log synced to `data/journal/swingtracker-journal.md`.
   - CSV trade importer + **Journal Intelligence Analyst** identifying best/worst strategies, weak IST entry hours, expectancy, profit factor, recurring mistakes, and data-backed improvements.

---

## Quick Start

```powershell
# Windows (PowerShell)
Copy-Item .env.example .env
npm install
npm run build
npm test
npm start
```

Open **http://127.0.0.1:3010** in your browser. Zero paid API keys required — uses public Yahoo Finance v8 chart APIs (`query2` with `query1` fallback), NSE India public endpoints, and Wikipedia summaries with smart local disk caching (`data/cache/`).

CLI Daily Scan:
```powershell
npm run scan -- STRICT
```

---

## Modular Agent Skills (`skills/`)

Structured following the `day-trader-skill` `SKILL.md` pattern:
- `skills/swing-scanner/SKILL.md`
- `skills/ic-research/SKILL.md`
- `skills/timemachine-replay/SKILL.md`
- `skills/journal-intel/SKILL.md`
