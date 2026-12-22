import fs from 'node:fs';
import path from 'node:path';
import type {
  Direction,
  JournalConfig,
  JournalIntelligence,
  PaperTradeEntry,
  RiskCheckResponse,
  SignalPreset,
  TradeHorizon,
} from '../../shared/types.js';
import { config } from '../config.js';
import { formatIstDate } from '../data/marketData.js';
import { indianRoundTripCostFrac } from './indicators.js';

const STATE_FILE = path.join(config.dataDir, 'paper-journal.json');
const CONFIG_FILE = path.join(config.dataDir, 'risk-config.json');
const MASTER_MD = path.join(config.journalDir, 'swingtracker-journal.md');

export function loadRiskConfig(): JournalConfig {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) as JournalConfig;
    }
  } catch {
    // Fall back to defaults
  }
  return {
    capitalInr: config.defaultCapitalInr,
    cashBufferPct: 10,
    maxRiskPctPerTrade: config.maxRiskPctPerTrade,
    maxDailyLossPct: config.maxDailyLossPct,
    maxPositionPct: 25,
    maxPositions: config.maxPositions,
    minRewardRisk: 1.5,
    paperOnly: true,
  };
}

export function saveRiskConfig(next: JournalConfig): JournalConfig {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export function loadJournalEntries(): PaperTradeEntry[] {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as PaperTradeEntry[];
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch {
    // Ignore corrupt file
  }
  return [];
}

function saveJournalEntries(entries: PaperTradeEntry[]): void {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.journalDir, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(entries, null, 2), 'utf8');
  fs.writeFileSync(MASTER_MD, renderJournalMarkdown(entries), 'utf8');
}

function renderJournalMarkdown(entries: PaperTradeEntry[]): string {
  const intel = computeJournalIntelligence(entries);
  const lines = [
    '# SwingTracker — Paper Trade & Signal Journal',
    '',
    `> Last updated: \`${new Date().toISOString()}\` · Paper-Only Mode (Human-in-the-Loop)`,
    '',
    '## Performance Snapshot',
    `- **Closed Trades:** ${intel.closedCount} (Open: ${intel.openCount})`,
    `- **Win Rate:** ${intel.winRatePct}% (${intel.wins}W / ${intel.losses}L)`,
    `- **Net P&L:** ₹${intel.netPnlInr.toFixed(0)}`,
    `- **Profit Factor:** ${intel.profitFactor ?? '-'} | **Expectancy:** ${intel.expectancyR >= 0 ? '+' : ''}${intel.expectancyR}R`,
    '',
    '## Trade Log',
    '',
    '| Date (IST) | Symbol | Horizon | Dir | Strategy | Entry | SL | Target | Exit | Qty | P&L (₹) | R-Mult | Status |',
    '| :--- | :--- | :---: | :---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | :---: | :---: |',
  ];
  for (const t of entries) {
    lines.push(
      `| ${t.entryDateIst} | ${t.symbol} | ${t.horizon} | ${t.direction} | ${t.strategy} | ${t.entryPrice.toFixed(1)} | ${t.stopLoss.toFixed(1)} | ${t.target.toFixed(1)} | ${t.exitPrice !== undefined ? t.exitPrice.toFixed(1) : '-'} | ${t.qty} | ${t.pnlInr.toFixed(0)} | ${t.rMult.toFixed(2)}R | ${t.status} |`
    );
  }
  return lines.join('\n') + '\n';
}

/** Pre-trade mechanical risk gate (inspired by Jakeschincariol/day-trader-skill/trader-risk/check.py). */
export function runPreTradeRiskCheck(input: {
  symbol: string;
  horizon: TradeHorizon;
  direction: Direction;
  entryPrice: number;
  stopLoss: number;
  target: number;
  overrideQty?: number;
}): RiskCheckResponse {
  const rc = loadRiskConfig();
  const entries = loadJournalEntries();
  const todayIst = formatIstDate(Math.floor(Date.now() / 1000));
  const blocks: string[] = [];
  const warnings: string[] = [];

  const sgn = input.direction === 'LONG' ? 1 : -1;
  const riskPerShare = (input.entryPrice - input.stopLoss) * sgn;
  const rewardPerShare = (input.target - input.entryPrice) * sgn;

  if (riskPerShare <= 0) blocks.push('Stop-loss must be on the protective side of entry.');
  if (rewardPerShare <= 0) blocks.push('Target must be on the profitable side of entry.');
  if (input.entryPrice > 0 && Math.abs(riskPerShare) / input.entryPrice < 0.001) {
    blocks.push('Stop distance < 0.10% of price (too tight to survive spread/slippage).');
  }
  if (input.horizon === 'SWING' && input.direction === 'SHORT') {
    warnings.push('NSE CNC delivery cannot short — use Futures or F&O Options for swing shorts.');
  }

  const maxRiskInr = (rc.capitalInr * rc.maxRiskPctPerTrade) / 100;
  const maxPosInr = (rc.capitalInr * rc.maxPositionPct) / 100;
  const usableCash = rc.capitalInr * (1 - rc.cashBufferPct / 100);

  const openPositions = entries.filter((e) => e.status === 'OPEN');
  const openNotional = openPositions.reduce((s, e) => s + e.notionalInr, 0);
  const availableCash = Math.max(0, usableCash - openNotional);

  let qty = 0;
  if (riskPerShare > 0) {
    const qtyByRisk = Math.floor(maxRiskInr / riskPerShare);
    const qtyByPos = Math.floor(maxPosInr / input.entryPrice);
    const qtyByCash = Math.floor(availableCash / input.entryPrice);
    qty = input.overrideQty && input.overrideQty > 0 ? Math.floor(input.overrideQty) : Math.max(0, Math.min(qtyByRisk, qtyByPos, qtyByCash));
  }

  const notionalInr = qty * input.entryPrice;
  const riskInr = qty * Math.max(0, riskPerShare);
  const rewardInr = qty * Math.max(0, rewardPerShare);
  const rewardRisk = riskPerShare > 0 ? rewardPerShare / riskPerShare : 0;
  const costEstimateInr = notionalInr * indianRoundTripCostFrac(input.horizon, Math.max(notionalInr, 10_000));
  const riskPctOfCapital = rc.capitalInr > 0 ? (riskInr / rc.capitalInr) * 100 : 0;
  const positionPct = rc.capitalInr > 0 ? (notionalInr / rc.capitalInr) * 100 : 0;

  const todayEntries = entries.filter((e) => e.entryDateIst === todayIst);
  const dailyRiskUsedInr = todayEntries.reduce((s, e) => s + e.riskInr, 0);
  const maxDailyLossInr = (rc.capitalInr * rc.maxDailyLossPct) / 100;

  if (qty <= 0) blocks.push('Computed position size is 0 (insufficient cash/buffer or excessive stop distance).');
  if (riskInr > maxRiskInr * 1.02) blocks.push(`Trade risk ₹${riskInr.toFixed(0)} exceeds max per-trade limit ₹${maxRiskInr.toFixed(0)}.`);
  if (positionPct > rc.maxPositionPct * 1.02) blocks.push(`Position ${positionPct.toFixed(1)}% exceeds max ${rc.maxPositionPct}%.`);
  if (dailyRiskUsedInr + riskInr > maxDailyLossInr) {
    blocks.push(`Cumulative daily risk ₹${(dailyRiskUsedInr + riskInr).toFixed(0)} exceeds max daily loss limit ₹${maxDailyLossInr.toFixed(0)}.`);
  }
  if (openPositions.length >= rc.maxPositions) {
    blocks.push(`Already at max concurrent positions (${openPositions.length}/${rc.maxPositions}).`);
  }
  if (openPositions.some((e) => e.symbol === input.symbol)) {
    blocks.push(`Duplicate open position already exists for ${input.symbol}.`);
  }
  if (rewardRisk < rc.minRewardRisk) {
    blocks.push(`Reward:Risk ${rewardRisk.toFixed(2)} below minimum ${rc.minRewardRisk.toFixed(2)}.`);
  }
  if (notionalInr > availableCash) {
    blocks.push(`Notional ₹${notionalInr.toFixed(0)} dips into ${rc.cashBufferPct}% cash buffer (avail ₹${availableCash.toFixed(0)}).`);
  }

  return {
    verdict: blocks.length === 0 ? 'PASS' : 'BLOCK',
    qty,
    notionalInr: Number(notionalInr.toFixed(0)),
    riskInr: Number(riskInr.toFixed(0)),
    riskPctOfCapital: Number(riskPctOfCapital.toFixed(2)),
    rewardInr: Number(rewardInr.toFixed(0)),
    rewardRisk: Number(rewardRisk.toFixed(2)),
    costEstimateInr: Number(costEstimateInr.toFixed(0)),
    positionPct: Number(positionPct.toFixed(1)),
    dailyRiskUsedInr: Number(dailyRiskUsedInr.toFixed(0)),
    blocks,
    warnings,
  };
}

export function createPaperTrade(input: {
  symbol: string;
  horizon: TradeHorizon;
  direction: Direction;
  strategy: string;
  preset: SignalPreset;
  entryPrice: number;
  stopLoss: number;
  target: number;
  qty: number;
  notes?: string;
  tags?: string[];
  source?: 'SIGNAL' | 'MANUAL' | 'CSV_IMPORT';
  forceAllow?: boolean;
}): { ok: boolean; trade?: PaperTradeEntry; riskCheck: RiskCheckResponse } {
  const rc = runPreTradeRiskCheck({
    symbol: input.symbol,
    horizon: input.horizon,
    direction: input.direction,
    entryPrice: input.entryPrice,
    stopLoss: input.stopLoss,
    target: input.target,
    overrideQty: input.qty,
  });
  if (rc.verdict === 'BLOCK' && !input.forceAllow) {
    return { ok: false, riskCheck: rc };
  }

  const now = new Date();
  const ist = new Date(now.getTime() + 19_800 * 1000);
  const entry: PaperTradeEntry = {
    id: `${input.symbol}-${Date.now()}`,
    symbol: input.symbol.toUpperCase(),
    horizon: input.horizon,
    direction: input.direction,
    strategy: input.strategy,
    preset: input.preset,
    entryTime: now.toISOString(),
    entryDateIst: ist.toISOString().slice(0, 10),
    entryHourIst: ist.getUTCHours(),
    entryPrice: Number(input.entryPrice.toFixed(2)),
    stopLoss: Number(input.stopLoss.toFixed(2)),
    target: Number(input.target.toFixed(2)),
    qty: Math.max(1, Math.floor(input.qty || rc.qty)),
    notionalInr: Number((input.entryPrice * Math.max(1, Math.floor(input.qty || rc.qty))).toFixed(0)),
    riskInr: Number((Math.abs(input.entryPrice - input.stopLoss) * Math.max(1, Math.floor(input.qty || rc.qty))).toFixed(0)),
    status: 'OPEN',
    pnlInr: 0,
    pnlPct: 0,
    rMult: 0,
    costInr: rc.costEstimateInr,
    tags: input.tags ?? [],
    notes: input.notes ?? '',
    source: input.source ?? 'SIGNAL',
  };

  const entries = loadJournalEntries();
  entries.unshift(entry);
  saveJournalEntries(entries);
  return { ok: true, trade: entry, riskCheck: rc };
}

export function closePaperTrade(id: string, exitPrice: number, exitReason = 'Manual Close'): PaperTradeEntry | null {
  const entries = loadJournalEntries();
  const idx = entries.findIndex((e) => e.id === id);
  if (idx < 0) return null;
  const t = entries[idx];
  const sgn = t.direction === 'LONG' ? 1 : -1;
  const grossPnl = (exitPrice - t.entryPrice) * sgn * t.qty;
  const cost = t.notionalInr * indianRoundTripCostFrac(t.horizon, Math.max(t.notionalInr, 10_000));
  const netPnl = grossPnl - cost;
  const risk = Math.max(1, Math.abs(t.entryPrice - t.stopLoss) * t.qty);

  entries[idx] = {
    ...t,
    status: 'CLOSED',
    exitTime: new Date().toISOString(),
    exitPrice: Number(exitPrice.toFixed(2)),
    exitReason,
    costInr: Number(cost.toFixed(0)),
    pnlInr: Number(netPnl.toFixed(0)),
    pnlPct: t.notionalInr > 0 ? Number(((netPnl / t.notionalInr) * 100).toFixed(2)) : 0,
    rMult: Number((netPnl / risk).toFixed(2)),
  };
  saveJournalEntries(entries);
  return entries[idx];
}

export function deletePaperTrade(id: string): boolean {
  const entries = loadJournalEntries();
  const next = entries.filter((e) => e.id !== id);
  if (next.length === entries.length) return false;
  saveJournalEntries(next);
  return true;
}

export function importTradesCsv(csvText: string): number {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return 0;
  const header = lines[0].toLowerCase().split(',').map((h) => h.trim());
  const col = (name: string) => header.findIndex((h) => h.includes(name));
  const iSym = col('symbol');
  const iDir = col('dir');
  const iHor = col('horizon');
  const iStrat = col('strat');
  const iEntry = col('entry');
  const iStop = col('stop');
  const iTgt = col('target');
  const iExit = col('exit');
  const iQty = col('qty');
  const iDate = col('date');
  const iHour = col('hour');
  const iNote = col('note');

  const entries = loadJournalEntries();
  let imported = 0;
  for (let i = 1; i < lines.length; i++) {
    const p = lines[i].split(',').map((x) => x.trim());
    const symbol = (p[iSym >= 0 ? iSym : 0] ?? '').toUpperCase();
    const entryPrice = Number(p[iEntry >= 0 ? iEntry : 4]);
    const stopLoss = Number(p[iStop >= 0 ? iStop : 5]);
    const exitPrice = iExit >= 0 && p[iExit] ? Number(p[iExit]) : undefined;
    const qty = Math.max(1, Number(p[iQty >= 0 ? iQty : 8]) || 10);
    if (!symbol || !Number.isFinite(entryPrice) || entryPrice <= 0) continue;

    const dir: Direction = (p[iDir >= 0 ? iDir : 1] ?? 'LONG').toUpperCase().includes('SHORT') ? 'SHORT' : 'LONG';
    const horizon: TradeHorizon = (p[iHor >= 0 ? iHor : 2] ?? 'SWING').toUpperCase().includes('INTRA')
      ? 'INTRADAY'
      : 'SWING';
    const sgn = dir === 'LONG' ? 1 : -1;
    const validStop = Number.isFinite(stopLoss) && stopLoss > 0 ? stopLoss : entryPrice * (1 - sgn * 0.02);
    const target = iTgt >= 0 && Number(p[iTgt]) > 0 ? Number(p[iTgt]) : entryPrice + sgn * 2 * Math.abs(entryPrice - validStop);
    const notional = entryPrice * qty;
    const cost = notional * indianRoundTripCostFrac(horizon, Math.max(notional, 10_000));
    const netPnl = exitPrice !== undefined && Number.isFinite(exitPrice) ? (exitPrice - entryPrice) * sgn * qty - cost : 0;
    const risk = Math.max(1, Math.abs(entryPrice - validStop) * qty);
    const dateStr = (iDate >= 0 && p[iDate] ? p[iDate] : new Date().toISOString().slice(0, 10)).slice(0, 10);
    const hourVal = iHour >= 0 && Number.isFinite(Number(p[iHour])) ? Number(p[iHour]) : 10;

    entries.unshift({
      id: `CSV-${symbol}-${Date.now()}-${i}`,
      symbol,
      horizon,
      direction: dir,
      strategy: iStrat >= 0 && p[iStrat] ? p[iStrat] : 'Imported Setup',
      preset: 'STRICT',
      entryTime: `${dateStr}T05:00:00.000Z`,
      entryDateIst: dateStr,
      entryHourIst: hourVal,
      entryPrice,
      stopLoss: validStop,
      target,
      qty,
      notionalInr: Math.round(notional),
      riskInr: Math.round(risk),
      exitPrice: exitPrice !== undefined && Number.isFinite(exitPrice) ? exitPrice : undefined,
      exitReason: exitPrice !== undefined ? 'CSV Import' : undefined,
      status: exitPrice !== undefined && Number.isFinite(exitPrice) ? 'CLOSED' : 'OPEN',
      pnlInr: Math.round(netPnl),
      pnlPct: notional > 0 ? Number(((netPnl / notional) * 100).toFixed(2)) : 0,
      rMult: Number((netPnl / risk).toFixed(2)),
      costInr: Math.round(cost),
      tags: ['CSV'],
      notes: iNote >= 0 ? p[iNote] ?? '' : '',
      source: 'CSV_IMPORT',
    });
    imported++;
  }
  if (imported > 0) saveJournalEntries(entries);
  return imported;
}

/** Trading Journal Intelligence Analyst (Prompt 1 #7). */
export function computeJournalIntelligence(entries: PaperTradeEntry[]): JournalIntelligence {
  const closed = entries.filter((e) => e.status === 'CLOSED');
  const openCount = entries.length - closed.length;
  const wins = closed.filter((e) => e.pnlInr > 0);
  const losses = closed.filter((e) => e.pnlInr <= 0);
  const netPnlInr = closed.reduce((s, e) => s + e.pnlInr, 0);
  const grossWin = wins.reduce((s, e) => s + e.pnlInr, 0);
  const grossLoss = Math.abs(losses.reduce((s, e) => s + e.pnlInr, 0));
  const profitFactor = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : null;
  const expectancyR = closed.length ? Number((closed.reduce((s, e) => s + e.rMult, 0) / closed.length).toFixed(2)) : 0;
  const avgWinR = wins.length ? Number((wins.reduce((s, e) => s + e.rMult, 0) / wins.length).toFixed(2)) : 0;
  const avgLossR = losses.length ? Number((losses.reduce((s, e) => s + e.rMult, 0) / losses.length).toFixed(2)) : 0;

  let maxWinStreak = 0;
  let maxLossStreak = 0;
  let curW = 0;
  let curL = 0;
  for (const t of [...closed].reverse()) {
    if (t.pnlInr > 0) { curW++; curL = 0; maxWinStreak = Math.max(maxWinStreak, curW); }
    else { curL++; curW = 0; maxLossStreak = Math.max(maxLossStreak, curL); }
  }

  const groupAgg = (keyFn: (t: PaperTradeEntry) => string) => {
    const m = new Map<string, PaperTradeEntry[]>();
    for (const t of closed) {
      const k = keyFn(t);
      const arr = m.get(k) ?? [];
      arr.push(t);
      m.set(k, arr);
    }
    return Array.from(m.entries())
      .map(([key, arr]) => ({
        key,
        trades: arr.length,
        winPct: Math.round((arr.filter((x) => x.pnlInr > 0).length / arr.length) * 100),
        netPnlInr: Math.round(arr.reduce((s, x) => s + x.pnlInr, 0)),
        avgR: Number((arr.reduce((s, x) => s + x.rMult, 0) / arr.length).toFixed(2)),
      }))
      .sort((a, b) => b.netPnlInr - a.netPnlInr);
  };

  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const byStrategy = groupAgg((t) => t.strategy);
  const byHorizon = groupAgg((t) => t.horizon);
  const byHourIst = groupAgg((t) => `${String(t.entryHourIst).padStart(2, '0')}:00`).map((r) => ({
    hour: r.key,
    trades: r.trades,
    winPct: r.winPct,
    netPnlInr: r.netPnlInr,
    avgR: r.avgR,
  }));
  const byWeekday = groupAgg((t) => weekdays[new Date(t.entryDateIst + 'T00:00:00Z').getUTCDay()] ?? 'N/A').map(
    (r) => ({ day: r.key, trades: r.trades, winPct: r.winPct, netPnlInr: r.netPnlInr, avgR: r.avgR })
  );

  const recurringMistakes: string[] = [];
  const dataBackedActions: string[] = [];

  if (closed.length === 0) {
    dataBackedActions.push('Approve paper trades from Today’s Top Picks or import your CSV journal to unlock setup/hour intelligence.');
  } else {
    const worstStrat = byStrategy[byStrategy.length - 1];
    const bestStrat = byStrategy[0];
    if (worstStrat && worstStrat.netPnlInr < 0) {
      recurringMistakes.push(`Weakest setup: "${worstStrat.key}" lost ₹${Math.abs(worstStrat.netPnlInr)} across ${worstStrat.trades} trades (${worstStrat.winPct}% win).`);
      dataBackedActions.push(`Pause or tighten gates on "${worstStrat.key}" until out-of-sample expectancy > 0.`);
    }
    if (bestStrat && bestStrat.netPnlInr > 0) {
      dataBackedActions.push(`Concentrate capital on "${bestStrat.key}" (+₹${bestStrat.netPnlInr}, ${bestStrat.avgR}R avg).`);
    }
    const bigLossCount = closed.filter((t) => t.rMult < -1.15).length;
    if (bigLossCount > 0) {
      recurringMistakes.push(`${bigLossCount} trade(s) exceeded -1.15R — stop slippage, gap risk, or moved stop-losses.`);
      dataBackedActions.push('Never widen a stop after entry; reduce size before earnings/event risk.');
    }
    const weakHour = [...byHourIst].sort((a, b) => a.netPnlInr - b.netPnlInr)[0];
    if (weakHour && weakHour.netPnlInr < 0 && weakHour.trades >= 2) {
      recurringMistakes.push(`Weakest IST entry hour: ${weakHour.hour} (₹${weakHour.netPnlInr}, ${weakHour.winPct}% win).`);
      dataBackedActions.push(`Restrict new entries during ${weakHour.hour} IST or require STRICT preset.`);
    }
  }

  return {
    totalTrades: entries.length,
    openCount,
    closedCount: closed.length,
    wins: wins.length,
    losses: losses.length,
    winRatePct: closed.length ? Math.round((wins.length / closed.length) * 100) : 0,
    netPnlInr: Math.round(netPnlInr),
    profitFactor,
    expectancyR,
    avgWinR,
    avgLossR,
    maxWinStreak,
    maxLossStreak,
    byStrategy,
    byHorizon,
    byHourIst,
    byWeekday,
    recurringMistakes,
    dataBackedActions,
  };
}
