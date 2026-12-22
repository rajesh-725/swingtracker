import dotenv from 'dotenv';
import path from 'node:path';
import type { SignalPreset } from '../shared/types.js';

dotenv.config();

const rootDir = process.cwd();
const dataDir = path.join(rootDir, 'data');

function parsePreset(val: string | undefined): SignalPreset {
  if (val === 'BALANCED' || val === 'RAW_BASELINE') return val;
  return 'STRICT';
}

export const config = {
  port: Number(process.env.PORT ?? 3010),
  defaultPreset: parsePreset(process.env.DEFAULT_PRESET),
  universeMode: (process.env.UNIVERSE_MODE ?? 'NIFTY100').toUpperCase(),
  defaultCapitalInr: Number(process.env.DEFAULT_CAPITAL_INR ?? 500_000),
  maxRiskPctPerTrade: Number(process.env.MAX_RISK_PCT_PER_TRADE ?? 1.0),
  maxDailyLossPct: Number(process.env.MAX_DAILY_LOSS_PCT ?? 3.0),
  maxPositions: Number(process.env.MAX_POSITIONS ?? 5),
  cacheTtlMin: Number(process.env.CACHE_TTL_MIN ?? 30),
  dataDir,
  cacheDir: path.join(dataDir, 'cache'),
  journalDir: path.join(dataDir, 'journal'),
  fyersAppId: (process.env.FYERS_APP_ID ?? '').trim(),
  fyersSecretId: (process.env.FYERS_SECRET_ID ?? '').trim(),
  fyersRedirectUri: (process.env.FYERS_REDIRECT_URI ?? 'http://localhost:3010/auth/fyers/callback').trim(),
};
