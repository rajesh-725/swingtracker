import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  FileText,
  FlaskConical,
  Globe2,
  LayoutDashboard,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { DailyScanSnapshot, SignalPreset, TradeSignal, UniverseStock } from '../shared/types';
import { api, getIstClock } from './lib/api';
import { TodayView } from './components/TodayView';
import { InspectorView } from './components/InspectorView';
import { SectorMacroView } from './components/SectorMacroView';
import { LabView } from './components/LabView';
import { ResearchMemoView } from './components/ResearchMemoView';
import { JournalView } from './components/JournalView';

type Tab = 'today' | 'inspector' | 'sectors' | 'lab' | 'research' | 'journal';

export default function App() {
  const [tab, setTab] = useState<Tab>('today');
  const [preset, setPreset] = useState<SignalPreset>('STRICT');
  const [scan, setScan] = useState<DailyScanSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanError, setScanError] = useState('');
  const [universe, setUniverse] = useState<UniverseStock[]>([]);
  const [selectedSymbol, setSelectedSymbol] = useState('RELIANCE');
  const [inspectorTf, setInspectorTf] = useState<'1d' | '5m'>('1d');
  const [tmSignal, setTmSignal] = useState<TradeSignal | null>(null);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [clock, setClock] = useState(getIstClock());
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'err' } | null>(null);

  const notify = (msg: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ msg, tone });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    const id = setInterval(() => setClock(getIstClock()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    api.getUniverse().then((r) => setUniverse(r.stocks)).catch(() => {});
  }, []);

  const runScan = (p = preset, fresh = false) => {
    setLoading(true);
    setScanError('');
    api
      .getScan(p, fresh)
      .then((res) => {
        setScan(res);
        if (res.topSwingLongs[0] && selectedSymbol === 'RELIANCE') {
          setSelectedSymbol(res.topSwingLongs[0].symbol);
        }
      })
      .catch((err) => setScanError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    runScan(preset, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset]);

  const filteredStocks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return universe.slice(0, 10);
    return universe
      .filter((s) => s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.sector.toLowerCase().includes(q))
      .slice(0, 10);
  }, [search, universe]);

  const handleInspect = (sym: string, tf: '1d' | '5m' = '1d') => {
    setSelectedSymbol(sym);
    setInspectorTf(tf);
    setTab('inspector');
  };

  const handleTimeMachine = (sig: TradeSignal) => {
    setSelectedSymbol(sig.symbol);
    setTmSignal(sig);
    setTab('lab');
  };

  const handleResearch = (sym: string) => {
    setSelectedSymbol(sym);
    setTab('research');
  };

  const handleQuickPaper = async (sig: TradeSignal) => {
    try {
      const check = await api.checkRisk({
        symbol: sig.symbol,
        horizon: sig.horizon,
        direction: sig.direction,
        entryPrice: sig.entry,
        stopLoss: sig.stopLoss,
        target: sig.target2,
      });
      if (check.verdict === 'BLOCK') {
        notify(`Risk BLOCK on ${sig.symbol}: ${check.blocks[0]}`, 'err');
        handleInspect(sig.symbol, sig.horizon === 'INTRADAY' ? '5m' : '1d');
        return;
      }
      await api.createTrade({
        symbol: sig.symbol,
        horizon: sig.horizon,
        direction: sig.direction,
        strategy: sig.strategy,
        preset: sig.preset,
        entryPrice: sig.entry,
        stopLoss: sig.stopLoss,
        target: sig.target2,
        qty: check.qty,
        notes: `Approved from Today's Picks (${sig.convictionScore} score)`,
      });
      notify(`Paper trade logged: ${sig.direction} ${check.qty} × ${sig.symbol} @ ₹${sig.entry}`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not log paper trade', 'err');
    }
  };

  const NAV: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
    { id: 'today', label: "Today's Picks", icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'inspector', label: 'Chart & Gates', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'sectors', label: 'Sectors & Macro', icon: <Globe2 className="w-4 h-4" /> },
    { id: 'lab', label: 'Lab & Replay', icon: <FlaskConical className="w-4 h-4" /> },
    { id: 'research', label: 'IC Memo', icon: <FileText className="w-4 h-4" /> },
    { id: 'journal', label: 'Risk & Journal', icon: <BookOpen className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#050910]">
      {/* Top Command Bar */}
      <header className="no-print sticky top-0 z-40 border-b border-slate-800/80 bg-[#060b14]/92 backdrop-blur-md">
        <div className="max-w-[1600px] mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-emerald-400 to-sky-500 flex items-center justify-center shadow-lg shadow-emerald-500/20">
              <ShieldCheck className="w-5 h-5 text-slate-950" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold tracking-tight text-white">SwingTracker</span>
                <span className="text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  NSE · Paper First
                </span>
              </div>
              <div className="text-[10px] font-mono-num text-slate-400">
                {clock.time} · <span className={clock.session === 'CLOSED' ? 'text-slate-500' : 'text-emerald-400'}>{clock.session}</span>
              </div>
            </div>
          </div>

          {/* Global Stock Search */}
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
            <input
              value={search}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && search.trim()) {
                  handleInspect(search.trim().toUpperCase());
                  setSearch('');
                  setSearchOpen(false);
                }
              }}
              placeholder="Search NSE symbol (e.g. TCS)..."
              className="w-full rounded-lg bg-slate-950 border border-slate-800 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60"
            />
            {searchOpen && filteredStocks.length > 0 && (
              <div className="absolute left-0 right-0 top-9 rounded-lg bg-[#0b1220] border border-slate-700/80 shadow-2xl overflow-hidden z-50">
                {filteredStocks.map((s) => (
                  <button
                    key={s.symbol}
                    onMouseDown={() => {
                      setSelectedSymbol(s.symbol);
                      if (tab === 'today' || tab === 'sectors' || tab === 'journal') setTab('inspector');
                      setSearch('');
                      setSearchOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left text-xs hover:bg-slate-800/80 flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <span className="font-bold text-white">{s.symbol}</span>
                      <span className="text-slate-400 ml-2 text-[11px]">{s.name.slice(0, 22)}</span>
                    </div>
                    <span className="text-[10px] text-slate-500">{s.sector}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Preset Toggle + Scan Button */}
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
              {(['STRICT', 'BALANCED', 'RAW_BASELINE'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setPreset(p)}
                  className={`px-2.5 py-1 rounded-md font-bold tracking-wide cursor-pointer ${
                    preset === p
                      ? p === 'STRICT'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : p === 'BALANCED'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {p === 'RAW_BASELINE' ? 'RAW' : p}
                </button>
              ))}
            </div>

            <button
              onClick={() => runScan(preset, true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 text-slate-950 disabled:text-slate-400 px-3 py-1.5 text-xs font-bold transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Scanning...' : 'Scan NSE'}
            </button>
          </div>
        </div>

        {/* Sub Navigation Tabs */}
        <div className="max-w-[1600px] mx-auto px-4 flex items-center gap-1 overflow-x-auto border-t border-slate-800/50">
          {NAV.map((n) => (
            <button
              key={n.id}
              onClick={() => setTab(n.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                tab === n.id
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              {n.icon} {n.label}
            </button>
          ))}
          <div className="ml-auto hidden md:flex items-center gap-2 text-[11px] font-mono-num text-slate-500 py-2">
            <span>Active: <b className="text-sky-300">{selectedSymbol}</b></span>
            {scan && (
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-sans font-semibold ${scan.dataStatus === 'LIVE' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                {scan.dataStatus}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 py-6">
        {tab === 'today' && (
          loading && !scan ? (
            <div className="panel rounded-2xl p-16 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-emerald-400 animate-spin mx-auto" />
              <div className="text-base font-bold text-white">Scanning Nifty 50 &amp; F&amp;O Universe...</div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Fetching live NSE daily/intraday OHLCV, India VIX, sector indices &amp; macro cross-assets (DXY, USD/INR, Brent, Copper, S&amp;P 500) to run the 4-Gate pipeline.
              </p>
            </div>
          ) : scanError && !scan ? (
            <div className="panel rounded-2xl p-12 text-center space-y-3">
              <div className="text-base font-bold text-rose-400">Scan Failed</div>
              <p className="text-xs text-slate-400">{scanError}</p>
              <button onClick={() => runScan(preset, true)} className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer">
                Retry Scan
              </button>
            </div>
          ) : scan ? (
            <TodayView
              scan={scan}
              onInspect={handleInspect}
              onTimeMachine={handleTimeMachine}
              onResearch={handleResearch}
              onQuickPaper={handleQuickPaper}
            />
          ) : null
        )}

        {tab === 'inspector' && (
          <InspectorView
            symbol={selectedSymbol}
            timeframe={inspectorTf}
            preset={preset}
            onTimeframeChange={setInspectorTf}
            onOpenTimeMachine={handleTimeMachine}
            onOpenResearch={handleResearch}
            onNotify={notify}
          />
        )}

        {tab === 'sectors' && <SectorMacroView sectors={scan?.sectors ?? []} onInspect={handleInspect} />}

        {tab === 'lab' && <LabView symbol={selectedSymbol} initialSignal={tmSignal} />}

        {tab === 'research' && <ResearchMemoView symbol={selectedSymbol} onInspect={handleInspect} />}

        {tab === 'journal' && <JournalView onNotify={notify} />}
      </main>

      {/* Footer */}
      <footer className="no-print border-t border-slate-800/60 bg-[#05080f] py-3 px-4 text-center text-[11px] text-slate-500">
        SwingTracker · Educational &amp; research workbench synthesizing <code>market-lab</code>, <code>day-trader-skill</code>, and <code>flowtrendswip</code>. Not SEBI-registered investment advice. Paper trading &amp; explicit human approval enforced by default.
      </footer>

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-2xl border ${
            toast.tone === 'ok'
              ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-200'
              : 'bg-rose-950/95 border-rose-500/50 text-rose-200'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
