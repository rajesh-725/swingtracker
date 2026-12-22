import { runFullDailyScan } from '../engine/scannerService.js';
import type { SignalPreset } from '../../shared/types.js';

const presetArg = (process.argv[2]?.toUpperCase() as SignalPreset) || 'STRICT';
const preset: SignalPreset =
  presetArg === 'BALANCED' || presetArg === 'RAW_BASELINE' ? presetArg : 'STRICT';

console.log(`\nSwingTracker Daily NSE Scan (preset=${preset})...`);
const snap = await runFullDailyScan(preset, false);

console.log(`As Of: ${snap.asOfDate} | Status: ${snap.dataStatus} | Scanned: ${snap.universeScanned}`);
console.log(
  `Regime: ${snap.regime.regime} (${snap.regime.confidencePct}%) | Nifty: ${snap.regime.niftyClose} (${snap.regime.niftyChange1dPct >= 0 ? '+' : ''}${snap.regime.niftyChange1dPct}%) | VIX: ${snap.regime.indiaVix ?? 'N/A'} | Breadth: ${snap.regime.breadthAdvPct}% adv`
);
console.log(`Suppressed low-quality setups: ${snap.suppressedCount}\n`);

if (snap.topSwingLongs.length) {
  console.log('Top Swing Longs:');
  console.table(
    snap.topSwingLongs.slice(0, 8).map((s) => ({
      Symbol: s.symbol,
      Sector: s.sector,
      Strategy: s.strategy,
      Entry: s.entry,
      SL: s.stopLoss,
      T2: s.target2,
      'Net R:R': s.rrNetCost,
      Score: s.convictionScore,
      'Vol ×': s.volRatio,
      'RS63 %': s.rs63Pct,
    }))
  );
} else {
  console.log('No STRICT swing longs qualified under current regime/filters.');
}

if (snap.topIntradaySetups.length) {
  console.log('\nTop Intraday Setups (5m):');
  console.table(
    snap.topIntradaySetups.slice(0, 6).map((s) => ({
      Symbol: s.symbol,
      Dir: s.direction,
      Strategy: s.strategy,
      Entry: s.entry,
      SL: s.stopLoss,
      T2: s.target2,
      Score: s.convictionScore,
      'Vol ×': s.volRatio,
    }))
  );
}
