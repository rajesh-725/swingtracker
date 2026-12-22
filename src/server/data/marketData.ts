import fs from 'node:fs';
import path from 'node:path';
import type { OhlcvBar, QuarterFinancial } from '../../shared/types.js';
import { config } from '../config.js';

const IST_OFFSET_SEC = 19_800; // +05:30
const YAHOO_HOSTS = ['query2.finance.yahoo.com', 'query1.finance.yahoo.com'];
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface CacheEntry<T> {
  fetchedAt: number;
  data: T;
}

fs.mkdirSync(config.cacheDir, { recursive: true });

function readCache<T>(key: string, maxAgeMs: number): T | null {
  try {
    const file = path.join(config.cacheDir, `${key}.json`);
    if (!fs.existsSync(file)) return null;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as CacheEntry<T>;
    if (!raw || typeof raw.fetchedAt !== 'number') return null;
    if (Date.now() - raw.fetchedAt > maxAgeMs) return null;
    return raw.data;
  } catch {
    return null;
  }
}

function readStaleCache<T>(key: string): T | null {
  try {
    const file = path.join(config.cacheDir, `${key}.json`);
    if (!fs.existsSync(file)) return null;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as CacheEntry<T>;
    return raw?.data ?? null;
  } catch {
    return null;
  }
}

function writeCache<T>(key: string, data: T): void {
  try {
    const file = path.join(config.cacheDir, `${key}.json`);
    fs.writeFileSync(file, JSON.stringify({ fetchedAt: Date.now(), data } satisfies CacheEntry<T>), 'utf8');
  } catch {
    // Non-fatal cache write failure
  }
}

function safeKey(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function formatIstDate(unixSec: number): string {
  return new Date((unixSec + IST_OFFSET_SEC) * 1000).toISOString().slice(0, 10);
}

export function formatIstDateTime(unixSec: number): string {
  const iso = new Date((unixSec + IST_OFFSET_SEC) * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

export function getIstMinutesNow(): { dateStr: string; minutesOfDay: number; weekday: number } {
  const d = new Date(Date.now() + IST_OFFSET_SEC * 1000);
  return {
    dateStr: d.toISOString().slice(0, 10),
    minutesOfDay: d.getUTCHours() * 60 + d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

export function yahooTickerForNse(symbol: string): string {
  if (symbol.startsWith('^') || symbol.includes('=') || symbol.endsWith('.NS') || symbol.endsWith('.BO')) {
    return symbol;
  }
  return `${symbol}.NS`;
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string>, timeoutMs = 12_000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export interface FetchBarsResult {
  bars: OhlcvBar[];
  source: 'YAHOO_LIVE' | 'CACHE';
}

export async function fetchYahooBars(
  rawSymbol: string,
  interval: '1d' | '5m' | '15m' = '1d',
  range?: string,
  forceFresh = false
): Promise<FetchBarsResult> {
  const effectiveRange = range ?? (interval === '1d' ? '2y' : '60d');
  const ticker = yahooTickerForNse(rawSymbol);
  const key = `yf_${safeKey(ticker)}_${interval}_${safeKey(effectiveRange)}`;
  const ttlMs = interval === '1d' ? config.cacheTtlMin * 60_000 : 5 * 60_000;

  if (!forceFresh) {
    const cached = readCache<OhlcvBar[]>(key, ttlMs);
    if (cached && cached.length > 0) {
      return { bars: cached, source: 'CACHE' };
    }
  }

  let lastErr: unknown;
  for (const host of YAHOO_HOSTS) {
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${effectiveRange}&includePrePost=false`;
      const json = (await fetchJsonWithTimeout(url, { 'User-Agent': UA, Accept: 'application/json' }, 14_000)) as {
        chart?: {
          result?: Array<{
            timestamp?: number[];
            indicators?: {
              quote?: Array<{
                open?: Array<number | null>;
                high?: Array<number | null>;
                low?: Array<number | null>;
                close?: Array<number | null>;
                volume?: Array<number | null>;
              }>;
            };
          }>;
        };
      };
      const result = json.chart?.result?.[0];
      const ts = result?.timestamp ?? [];
      const q = result?.indicators?.quote?.[0];
      if (!ts.length || !q) {
        throw new Error(`Empty Yahoo payload for ${ticker}`);
      }
      const bars: OhlcvBar[] = [];
      for (let i = 0; i < ts.length; i++) {
        const o = q.open?.[i];
        const h = q.high?.[i];
        const l = q.low?.[i];
        const c = q.close?.[i];
        const v = q.volume?.[i] ?? 0;
        if (o == null || h == null || l == null || c == null || !Number.isFinite(c) || c <= 0) continue;
        bars.push({
          time: ts[i],
          dateStr: interval === '1d' ? formatIstDate(ts[i]) : formatIstDateTime(ts[i]),
          open: Number(o.toFixed(2)),
          high: Number(h.toFixed(2)),
          low: Number(l.toFixed(2)),
          close: Number(c.toFixed(2)),
          volume: Math.max(0, Math.round(v)),
        });
      }
      // Deduplicate by dateStr for daily bars (keep latest)
      const finalBars =
        interval === '1d'
          ? Array.from(new Map(bars.map((b) => [b.dateStr, b])).values()).sort((a, b) => a.time - b.time)
          : bars.sort((a, b) => a.time - b.time);

      if (finalBars.length > 0) {
        writeCache(key, finalBars);
        return { bars: finalBars, source: 'YAHOO_LIVE' };
      }
    } catch (err) {
      lastErr = err;
    }
  }

  const stale = readStaleCache<OhlcvBar[]>(key);
  if (stale && stale.length > 0) {
    return { bars: stale, source: 'CACHE' };
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Failed to fetch bars for ${ticker}`);
}

/** Polite bounded concurrency helper for scanning 100+ tickers without hammering free APIs. */
export async function mapConcurrent<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, idx: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = nextIdx++;
      if (i >= items.length) break;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

// --- NSE Public API Helper (graceful cookie warmup + fallback) ---
let nseCookieCache: { cookie: string; ts: number } = { cookie: '', ts: 0 };

async function getNseHeaders(): Promise<Record<string, string>> {
  const base: Record<string, string> = {
    'User-Agent': UA,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: 'https://www.nseindia.com/',
  };
  if (nseCookieCache.cookie && Date.now() - nseCookieCache.ts < 10 * 60_000) {
    return { ...base, Cookie: nseCookieCache.cookie };
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8_000);
    try {
      const res = await fetch('https://www.nseindia.com', { headers: base, signal: ctrl.signal });
      const setCookie = res.headers.getSetCookie?.() ?? [];
      if (setCookie.length > 0) {
        nseCookieCache = {
          cookie: setCookie.map((c) => c.split(';')[0]).join('; '),
          ts: Date.now(),
        };
        return { ...base, Cookie: nseCookieCache.cookie };
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Ignore cookie warmup errors; callers handle gracefully
  }
  return base;
}

function parseNum(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(String(v).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

export interface NseQuoteData {
  name: string | null;
  macro: string | null;
  sector: string | null;
  industry: string | null;
  basicIndustry: string | null;
  pe: number | null;
  sectorPe: number | null;
  mcapCr: number | null;
  deliveryPct: number | null;
  high52w: number | null;
  low52w: number | null;
  ltp: number | null;
}

export async function fetchNseQuote(symbol: string, forceFresh = false): Promise<NseQuoteData | null> {
  const key = `nse_quote_${safeKey(symbol)}`;
  if (!forceFresh) {
    const cached = readCache<NseQuoteData>(key, 6 * 3600_000);
    if (cached) return cached;
  }
  try {
    const headers = await getNseHeaders();
    const url = `https://www.nseindia.com/api/NextApi/apiClient/GetQuoteApi?functionName=getSymbolData&marketType=N&series=EQ&symbol=${encodeURIComponent(symbol)}`;
    const json = (await fetchJsonWithTimeout(url, headers, 10_000)) as {
      equityResponse?: Array<{
        secInfo?: Record<string, unknown>;
        tradeInfo?: Record<string, unknown>;
        priceInfo?: Record<string, unknown>;
        metaData?: Record<string, unknown>;
      }>;
    };
    const e = json.equityResponse?.[0];
    if (!e) return null;
    const si = e.secInfo ?? {};
    const ti = e.tradeInfo ?? {};
    const pi = e.priceInfo ?? {};
    const md = e.metaData ?? {};
    const mcapRaw = parseNum(ti.totalMarketCap);
    const data: NseQuoteData = {
      name: typeof md.companyName === 'string' ? md.companyName : null,
      macro: typeof si.macro === 'string' ? si.macro : null,
      sector: typeof si.sector === 'string' ? si.sector : null,
      industry: typeof (si.industryInfo ?? si.industry) === 'string' ? String(si.industryInfo ?? si.industry) : null,
      basicIndustry: typeof si.basicIndustry === 'string' ? si.basicIndustry : null,
      pe: parseNum(si.pdSymbolPe),
      sectorPe: parseNum(si.pdSectorPe),
      mcapCr: mcapRaw != null ? Number((mcapRaw / 1e7).toFixed(0)) : null,
      deliveryPct: parseNum(ti.deliveryToTradedQuantity),
      high52w: parseNum(pi.yearHigh),
      low52w: parseNum(pi.yearLow),
      ltp: parseNum(md.lastPrice ?? ti.lastPrice),
    };
    writeCache(key, data);
    return data;
  } catch {
    return readStaleCache<NseQuoteData>(key);
  }
}

export async function fetchNseQuarters(symbol: string, forceFresh = false): Promise<QuarterFinancial[]> {
  const key = `nse_q_${safeKey(symbol)}`;
  if (!forceFresh) {
    const cached = readCache<QuarterFinancial[]>(key, 12 * 3600_000);
    if (cached) return cached;
  }
  try {
    const headers = await getNseHeaders();
    const url = `https://www.nseindia.com/api/NextApi/apiClient/GetQuoteApi?functionName=getIntegratedFilingData&symbol=${encodeURIComponent(symbol)}`;
    const rows = (await fetchJsonWithTimeout(url, headers, 10_000)) as Array<Record<string, unknown>>;
    if (!Array.isArray(rows)) return [];

    const byQ = new Map<string, QuarterFinancial & { rawDate: number }>();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (const r of rows) {
      const qRaw = r.gfrQuaterEnded;
      if (typeof qRaw !== 'string' || !qRaw) continue;
      const dt = Date.parse(qRaw);
      if (Number.isNaN(dt)) continue;
      const kind = typeof r.gfrConsolidated === 'string' ? r.gfrConsolidated : '';
      const profitRaw = parseNum(r.gfrNetProLoss);
      const existing = byQ.get(qRaw);
      if (existing && !(kind === 'Consolidated' && existing.kind !== 'Consolidated' && profitRaw != null)) {
        continue;
      }
      const dObj = new Date(dt);
      const inc = parseNum(r.gfrTotalIncome);
      const pbt = parseNum(r.gfrProBefTax);
      byQ.set(qRaw, {
        rawDate: dt,
        date: dObj.toISOString().slice(0, 10),
        label: `${months[dObj.getUTCMonth()]} ${String(dObj.getUTCFullYear()).slice(2)}`,
        kind,
        incomeCr: inc != null ? Number((inc / 100).toFixed(1)) : null,
        pbtCr: pbt != null ? Number((pbt / 100).toFixed(1)) : null,
        profitCr: profitRaw != null ? Number((profitRaw / 100).toFixed(1)) : null,
        eps: parseNum(r.gfrErnPerShare),
      });
    }
    const out = Array.from(byQ.values())
      .sort((a, b) => a.rawDate - b.rawDate)
      .slice(-8)
      .map(({ rawDate: _r, ...rest }) => rest);
    if (out.length > 0) writeCache(key, out);
    return out;
  } catch {
    return readStaleCache<QuarterFinancial[]>(key) ?? [];
  }
}

export async function fetchNseBalance(symbol: string, forceFresh = false): Promise<{
  debtToEquity: number | null;
  asOf: string | null;
}> {
  const key = `nse_bal_${safeKey(symbol)}`;
  if (!forceFresh) {
    const cached = readCache<{ debtToEquity: number | null; asOf: string | null }>(key, 24 * 3600_000);
    if (cached) return cached;
  }
  try {
    const headers = await getNseHeaders();
    const url = `https://www.nseindia.com/api/results-comparision?symbol=${encodeURIComponent(symbol)}`;
    const json = (await fetchJsonWithTimeout(url, headers, 10_000)) as {
      resCmpData?: Array<Record<string, unknown>>;
    };
    const r = json.resCmpData?.[0];
    if (!r) return { debtToEquity: null, asOf: null };
    const out = {
      debtToEquity: parseNum(r.re_debt_eqt_rat),
      asOf: typeof r.re_to_dt === 'string' ? r.re_to_dt : null,
    };
    writeCache(key, out);
    return out;
  } catch {
    return readStaleCache<{ debtToEquity: number | null; asOf: string | null }>(key) ?? {
      debtToEquity: null,
      asOf: null,
    };
  }
}

function normalizeCompanyName(t: string): string {
  return t
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/^\s*the\s+/, '')
    .replace(/\b(limited|ltd\.?)\s*$/i, '')
    .replace(/[^a-z0-9]+/g, '');
}

export async function fetchWikipediaSummary(
  companyName: string
): Promise<{ title: string; text: string; url?: string } | null> {
  const key = `wiki_${safeKey(companyName).slice(0, 40)}`;
  const cached = readCache<{ title: string; text: string; url?: string }>(key, 7 * 24 * 3600_000);
  if (cached) return cached;
  const short = companyName.replace(/\b(limited|ltd\.?)\s*$/i, '').trim();
  const want = normalizeCompanyName(short);
  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=3&srsearch=${encodeURIComponent(`${short} company India`)}`;
    const sr = (await fetchJsonWithTimeout(searchUrl, { 'User-Agent': 'SwingTracker/1.0' }, 8_000)) as {
      query?: { search?: Array<{ title: string }> };
    };
    for (const hit of sr.query?.search ?? []) {
      const sumUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`;
      const p = (await fetchJsonWithTimeout(sumUrl, { 'User-Agent': 'SwingTracker/1.0' }, 8_000)) as {
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
      };
      const ext = p.extract ?? '';
      if (ext && want && (normalizeCompanyName(hit.title) === want || normalizeCompanyName(ext).startsWith(want))) {
        const sentences = ext.split(/(?<=[.!?])\s+/).slice(0, 3).join(' ');
        const out = { title: hit.title, text: sentences, url: p.content_urls?.desktop?.page };
        writeCache(key, out);
        return out;
      }
    }
    return null;
  } catch {
    return null;
  }
}
