import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import type { Direction, JournalConfig, SignalPreset, TradeHorizon } from '../shared/types.js';
import { config } from './config.js';
import { fetchYahooBars } from './data/marketData.js';
import { DEFAULT_UNIVERSE } from './data/universe.js';
import { runSwingBacktest } from './engine/backtest.js';
import {
  closePaperTrade,
  computeJournalIntelligence,
  createPaperTrade,
  deletePaperTrade,
  importTradesCsv,
  loadJournalEntries,
  loadRiskConfig,
  runPreTradeRiskCheck,
  saveRiskConfig,
} from './engine/journal.js';
import { generateIcResearchMemo } from './engine/researchMemo.js';
import {
  getCorrelationsData,
  getNiftyBarsAndMacro,
  getStockDetail,
  runFullDailyScan,
} from './engine/scannerService.js';
import { runTimeMachine } from './engine/timemachine.js';

const app = Fastify({ logger: false });
await app.register(cors, { origin: true });

app.get('/api/health', async () => ({ ok: true, name: 'SwingTracker', version: '1.0.0' }));

app.get('/api/universe', async () => ({ stocks: DEFAULT_UNIVERSE }));

app.get<{ Querystring: { preset?: SignalPreset; fresh?: string } }>('/api/scan', async (req, reply) => {
  try {
    const preset: SignalPreset =
      req.query.preset === 'BALANCED' || req.query.preset === 'RAW_BASELINE' ? req.query.preset : 'STRICT';
    const fresh = req.query.fresh === '1' || req.query.fresh === 'true';
    return await runFullDailyScan(preset, fresh);
  } catch (err) {
    return reply.code(500).send({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get<{
  Params: { symbol: string };
  Querystring: { tf?: '1d' | '5m'; preset?: SignalPreset };
}>('/api/stock/:symbol', async (req, reply) => {
  try {
    const tf = req.params.symbol && req.query.tf === '5m' ? '5m' : '1d';
    const preset: SignalPreset =
      req.query.preset === 'BALANCED' || req.query.preset === 'RAW_BASELINE' ? req.query.preset : 'STRICT';
    return await getStockDetail(req.params.symbol, tf, preset);
  } catch (err) {
    return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get<{ Querystring: { fresh?: string } }>('/api/correlations', async (req, reply) => {
  try {
    return await getCorrelationsData(req.query.fresh === '1');
  } catch (err) {
    return reply.code(500).send({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get<{
  Params: { symbol: string };
  Querystring: { exit?: 'rr2_20' | 'rr3_40' | 'ema20' | 'trail3' | 'time10' };
}>('/api/backtest/:symbol', async (req, reply) => {
  try {
    const sym = req.params.symbol.toUpperCase().replace(/\.NS$/i, '');
    const res = await fetchYahooBars(sym, '1d', '5y', false).catch(() => fetchYahooBars(sym, '1d', '2y', false));
    const exitMode = req.query.exit ?? 'rr2_20';
    return runSwingBacktest(sym, res.bars, exitMode);
  } catch (err) {
    return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post<{
  Body: {
    symbol: string;
    horizon: TradeHorizon;
    direction: Direction;
    entry: number;
    stopLoss: number;
    target: number;
    replays?: number;
    seed?: number;
    stepsForward?: number;
  };
}>('/api/timemachine', async (req, reply) => {
  try {
    const { symbol, horizon, direction, entry, stopLoss, target, replays, seed, stepsForward } = req.body;
    const sym = symbol.toUpperCase().replace(/\.NS$/i, '');
    const interval = horizon === 'INTRADAY' ? '5m' : '1d';
    const range = horizon === 'INTRADAY' ? '60d' : '2y';
    const res = await fetchYahooBars(sym, interval, range, false);
    return runTimeMachine({
      symbol: sym,
      horizon,
      direction,
      entry: Number(entry),
      stopLoss: Number(stopLoss),
      target: Number(target),
      bars: res.bars,
      replays,
      seed,
      stepsForward,
    });
  } catch (err) {
    return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get<{ Params: { symbol: string }; Querystring: { fresh?: string } }>(
  '/api/research/:symbol',
  async (req, reply) => {
    try {
      const { niftyBars, macroReadings } = await getNiftyBarsAndMacro();
      return await generateIcResearchMemo(req.params.symbol, niftyBars, macroReadings, req.query.fresh === '1');
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  }
);

// --- Risk Config & Paper Trade Journal ---
app.get('/api/risk/config', async () => loadRiskConfig());

app.post<{ Body: JournalConfig }>('/api/risk/config', async (req) => {
  return saveRiskConfig(req.body);
});

app.post<{
  Body: {
    symbol: string;
    horizon: TradeHorizon;
    direction: Direction;
    entryPrice: number;
    stopLoss: number;
    target: number;
    overrideQty?: number;
  };
}>('/api/risk/check', async (req) => runPreTradeRiskCheck(req.body));

app.get('/api/journal', async () => {
  const entries = loadJournalEntries();
  return {
    entries,
    intelligence: computeJournalIntelligence(entries),
    riskConfig: loadRiskConfig(),
  };
});

app.post<{
  Body: {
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
  };
}>('/api/journal/trade', async (req, reply) => {
  const result = createPaperTrade({ ...req.body, source: 'SIGNAL' });
  if (!result.ok) {
    return reply.code(400).send(result);
  }
  return result;
});

app.post<{ Params: { id: string }; Body: { exitPrice: number; exitReason?: string } }>(
  '/api/journal/trade/:id/close',
  async (req, reply) => {
    const updated = closePaperTrade(req.params.id, Number(req.body.exitPrice), req.body.exitReason);
    if (!updated) return reply.code(404).send({ error: 'Trade not found' });
    return { ok: true, trade: updated };
  }
);

app.delete<{ Params: { id: string } }>('/api/journal/trade/:id', async (req, reply) => {
  const ok = deletePaperTrade(req.params.id);
  if (!ok) return reply.code(404).send({ error: 'Trade not found' });
  return { ok: true };
});

app.post<{ Body: { csvText: string } }>('/api/journal/import-csv', async (req) => {
  const imported = importTradesCsv(req.body.csvText ?? '');
  return { ok: true, imported };
});

// Serve built Vite client
const clientDist = path.join(process.cwd(), 'dist', 'client');
if (fs.existsSync(clientDist)) {
  await app.register(fastifyStatic, {
    root: clientDist,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
    },
  });
  app.setNotFoundHandler((_req, reply) => {
    reply.type('text/html').send(fs.readFileSync(path.join(clientDist, 'index.html'), 'utf8'));
  });
}

app.listen({ port: config.port, host: '127.0.0.1' }, (err, address) => {
  if (err) {
    console.error(err);
    process.exit(1);
  }
  console.log(`SwingTracker API & UI running at ${address} (preset=${config.defaultPreset})`);
});
