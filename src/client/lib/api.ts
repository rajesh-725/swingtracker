import type {
  BacktestPayload,
  CorrelationMatrixPayload,
  DailyScanSnapshot,
  Direction,
  IcResearchMemo,
  JournalConfig,
  JournalIntelligence,
  PaperTradeEntry,
  RiskCheckResponse,
  SignalPreset,
  StockDetailPayload,
  TimeMachinePayload,
  TradeHorizon,
  UniverseStock,
} from '../../shared/types';

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((err as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getUniverse: () => getJson<{ stocks: UniverseStock[] }>('/api/universe'),
  getScan: (preset: SignalPreset, fresh = false) =>
    getJson<DailyScanSnapshot>(`/api/scan?preset=${preset}${fresh ? '&fresh=1' : ''}`),
  getStock: (symbol: string, tf: '1d' | '5m', preset: SignalPreset) =>
    getJson<StockDetailPayload>(`/api/stock/${encodeURIComponent(symbol)}?tf=${tf}&preset=${preset}`),
  getCorrelations: (fresh = false) =>
    getJson<CorrelationMatrixPayload>(`/api/correlations${fresh ? '?fresh=1' : ''}`),
  getBacktest: (symbol: string, exit: 'rr2_20' | 'rr3_40' | 'ema20' | 'trail3' | 'time10') =>
    getJson<BacktestPayload>(`/api/backtest/${encodeURIComponent(symbol)}?exit=${exit}`),
  runTimeMachine: (body: {
    symbol: string;
    horizon: TradeHorizon;
    direction: Direction;
    entry: number;
    stopLoss: number;
    target: number;
    replays?: number;
    seed?: number;
    stepsForward?: number;
  }) => postJson<TimeMachinePayload>('/api/timemachine', body),
  getResearch: (symbol: string, fresh = false) =>
    getJson<IcResearchMemo>(`/api/research/${encodeURIComponent(symbol)}${fresh ? '?fresh=1' : ''}`),
  getJournal: () =>
    getJson<{ entries: PaperTradeEntry[]; intelligence: JournalIntelligence; riskConfig: JournalConfig }>('/api/journal'),
  saveRiskConfig: (cfg: JournalConfig) => postJson<JournalConfig>('/api/risk/config', cfg),
  checkRisk: (body: {
    symbol: string;
    horizon: TradeHorizon;
    direction: Direction;
    entryPrice: number;
    stopLoss: number;
    target: number;
    overrideQty?: number;
  }) => postJson<RiskCheckResponse>('/api/risk/check', body),
  createTrade: (body: {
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
  }) => postJson<{ ok: boolean; trade?: PaperTradeEntry; riskCheck: RiskCheckResponse }>('/api/journal/trade', body),
  closeTrade: (id: string, exitPrice: number, exitReason?: string) =>
    postJson<{ ok: boolean; trade: PaperTradeEntry }>(`/api/journal/trade/${encodeURIComponent(id)}/close`, {
      exitPrice,
      exitReason,
    }),
  deleteTrade: async (id: string) => {
    const res = await fetch(`/api/journal/trade/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return res.json();
  },
  importCsv: (csvText: string) => postJson<{ ok: boolean; imported: number }>('/api/journal/import-csv', { csvText }),
};

export function fmtInr(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `₹${val.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

export function fmtPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(digits)}%`;
}

export function fmtCr(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  if (val >= 100_000) return `₹${(val / 100_000).toFixed(2)} L Cr`;
  return `₹${val.toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`;
}

export function getIstClock(): { time: string; session: string } {
  const now = new Date(Date.now() + 19_800 * 1000);
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const ss = String(now.getUTCSeconds()).padStart(2, '0');
  const day = now.getUTCDay();
  const min = now.getUTCHours() * 60 + now.getUTCMinutes();
  let session = 'CLOSED';
  if (day >= 1 && day <= 5) {
    if (min >= 540 && min < 555) session = 'PRE-OPEN';
    else if (min >= 555 && min < 570) session = 'OPEN AUCTION';
    else if (min >= 570 && min < 675) session = 'MORNING DRIVE';
    else if (min >= 675 && min < 810) session = 'MIDDAY CHOP';
    else if (min >= 810 && min < 930) session = 'POWER HOUR';
  }
  return { time: `${hh}:${mm}:${ss} IST`, session };
}
