export type SignalPreset = 'STRICT' | 'BALANCED' | 'RAW_BASELINE';
export type TradeHorizon = 'SWING' | 'INTRADAY';
export type Direction = 'LONG' | 'SHORT';
export type MarketRegimeType = 'TREND_UP' | 'TREND_DOWN' | 'SIDEWAYS_RANGE' | 'HIGH_VOL_REVERSAL';
export type WyckoffPhase = 'ACCUMULATION' | 'MARKUP' | 'DISTRIBUTION' | 'MARKDOWN';
export type SessionBucket = 'PRE_OPEN' | 'OPEN_AUCTION' | 'MORNING_DRIVE' | 'MIDDAY_CHOP' | 'POWER_HOUR' | 'CLOSED';
export type RiskVerdict = 'PASS' | 'BLOCK';

export interface OhlcvBar {
  time: number; // Unix seconds
  dateStr: string; // YYYY-MM-DD (IST) or YYYY-MM-DD HH:mm
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface UniverseStock {
  symbol: string;
  name: string;
  sector: string;
  industry: string;
  basicIndustry?: string;
  indexTier: 'NIFTY50' | 'NIFTY_NEXT50' | 'FNO';
}

export interface SmcZone {
  side: 'BULL' | 'BEAR';
  kind: 'OB' | 'FVG';
  low: number;
  high: number;
  formedTime: number;
  status: 'UNTOUCHED' | 'TESTED' | 'FILLED' | 'BROKEN';
  distPct: number;
}

export interface StructureEvent {
  time: number;
  type: 'BOS' | 'CHoCH';
  dir: 'bull' | 'bear';
  level: number;
}

export interface SmcAnalysis {
  bias: 'BULL' | 'BEAR' | 'NEUTRAL';
  structureEvents: StructureEvent[];
  orderBlocks: SmcZone[];
  fvgs: SmcZone[];
  pdh?: number;
  pdl?: number;
  pdc?: number;
  orHigh?: number;
  orLow?: number;
  swept: string[];
  vwap?: number;
}

export interface MarketRegimeSummary {
  regime: MarketRegimeType;
  asOfDate: string;
  niftyClose: number;
  niftyChange1dPct: number;
  niftyChange5dPct: number;
  niftyAboveEma20: boolean;
  niftyAboveEma50: boolean;
  niftyAboveSma200: boolean;
  efficiencyRatio10: number;
  range5dPct: number;
  indiaVix: number | null;
  vixChange5dPct: number | null;
  breadthAdvPct: number;
  confidencePct: number;
  strategyPermissions: {
    trendBreakout: 'ENABLED' | 'REDUCED' | 'BLOCKED';
    pullback: 'ENABLED' | 'REDUCED' | 'BLOCKED';
    meanReversion: 'ENABLED' | 'REDUCED' | 'BLOCKED';
    intradayOrb: 'ENABLED' | 'REDUCED' | 'BLOCKED';
  };
  objectiveRules: string[];
  guidance: string;
}

export interface EntryPrecisionOption {
  method: 'PULLBACK' | 'BREAKOUT_RETEST' | 'CONFIRMATION';
  label: string;
  entryPrice: number;
  pros: string;
  limitations: string;
  executionNote: string;
  rrToT2: number;
}

export interface GateCheckResult {
  locationPassed: boolean;
  locationReason: string;
  triggerPassed: boolean;
  triggerReason: string;
  trapFilterPassed: boolean;
  trapFilterReason: string;
  confluencePassed: boolean;
  confluenceReason: string;
}

export interface ConvictionComponent {
  key: 'trend' | 'rs' | 'volume' | 'smc' | 'sector' | 'macro' | 'quality';
  label: string;
  weight: number;
  score: number; // -1 to +1
  detail: string;
}

export interface TradeSignal {
  id: string;
  symbol: string;
  name: string;
  sector: string;
  indexTier: 'NIFTY50' | 'NIFTY_NEXT50' | 'FNO';
  horizon: TradeHorizon;
  direction: Direction;
  strategy: string;
  strategyKind: 'TREND' | 'MEAN_REVERSION' | 'BREAKOUT' | 'SMC' | 'ORB' | 'SWEEP';
  preset: SignalPreset;
  asOfTime: number;
  asOfDate: string;
  ltp: number;
  change1dPct: number;
  entry: number;
  stopLoss: number;
  target1: number; // 1.5R or structure
  target2: number; // 2.0R
  target3: number; // 3.0R
  riskPts: number;
  riskPct: number;
  rrGross: number;
  rrNetCost: number;
  roundTripCostPct: number;
  convictionScore: number; // -100 to +100
  convictionPct: number; // 0 to 100
  agreeCount: number;
  gates: GateCheckResult;
  components: ConvictionComponent[];
  entryOptions: EntryPrecisionOption[];
  wyckoffPhase: WyckoffPhase;
  rs63Pct: number | null;
  volRatio: number;
  turnoverCr: number;
  atrPct: number;
  deliveryPct: number | null;
  sessionBucket?: SessionBucket;
  macroAlignment: 'SUPPORTS' | 'NEUTRAL' | 'CONTRADICTS';
  macroNote: string;
  failedSetupWarnings: string[];
  dataSource: 'YAHOO_LIVE' | 'NSE_YAHOO' | 'CACHE';
  smcSummary: string;
}

export interface SectorPerf {
  sector: string;
  indexSymbol: string;
  change1dPct: number;
  change1wPct: number;
  change1mPct: number;
  change3mPct: number;
  rs3mVsNifty: number;
  breadthAdvPct: number;
  stockCount: number;
  leaders: Array<{ symbol: string; change1dPct: number; rs63Pct: number | null }>;
  laggards: Array<{ symbol: string; change1dPct: number; rs63Pct: number | null }>;
  trendStatus: 'LEADING' | 'IMPROVING' | 'WEAKENING' | 'LAGGING';
}

export interface MacroAssetReading {
  key: string;
  label: string;
  symbol: string;
  last: number | null;
  change1dPct: number | null;
  change1mPct: number | null;
  change3mPct: number | null;
  corrNifty20d: number | null;
  corrNifty60d: number | null;
}

export interface CorrelationMatrixPayload {
  asOfDate: string;
  assets: MacroAssetReading[];
  labels: string[];
  matrix60d: Array<Array<number | null>>;
  sectorCorrelations: Array<{
    sector: string;
    corrDxy60d: number | null;
    corrUsdinr60d: number | null;
    corrBrent60d: number | null;
    corrSpx60d: number | null;
    corrVix60d: number | null;
    corrUs10y60d: number | null;
    thesisSignal: 'SUPPORTS' | 'NEUTRAL' | 'CONTRADICTS';
    note: string;
  }>;
}

export interface DailyScanSnapshot {
  generatedAt: string;
  asOfDate: string;
  preset: SignalPreset;
  dataStatus: 'LIVE' | 'PARTIAL_CACHE' | 'OFFLINE_ERROR';
  dataNote: string;
  sessionBucket: SessionBucket;
  universeScanned: number;
  universeFailed: number;
  regime: MarketRegimeSummary;
  topSwingLongs: TradeSignal[];
  topSwingShorts: TradeSignal[];
  topIntradaySetups: TradeSignal[];
  allSwingSignals: TradeSignal[];
  suppressedCount: number;
  sectors: SectorPerf[];
  macroQuick: MacroAssetReading[];
}

export interface StockDetailPayload {
  symbol: string;
  name: string;
  sector: string;
  industry: string;
  timeframe: '1d' | '5m';
  asOfDate: string;
  dataSource: string;
  bars: OhlcvBar[];
  overlays: {
    ema20: Array<number | null>;
    sma50: Array<number | null>;
    sma100: Array<number | null>;
    sma200: Array<number | null>;
    vwap: Array<number | null>;
    bbUpper: Array<number | null>;
    bbLower: Array<number | null>;
  };
  smc: SmcAnalysis | null;
  technicals: {
    ltp: number;
    change1dPct: number;
    high52w: number | null;
    low52w: number | null;
    fromHigh52wPct: number | null;
    rsi14: number | null;
    rsi2: number | null;
    adx14: number | null;
    atr14: number | null;
    atrPct: number | null;
    er10: number | null;
    rs21Pct: number | null;
    rs63Pct: number | null;
    rs126Pct: number | null;
    volRatio: number | null;
    avgTurnoverCr: number | null;
    wyckoffPhase: WyckoffPhase;
    distEma20Pct: number | null;
    distSma50Pct: number | null;
    distSma100Pct: number | null;
    distSma200Pct: number | null;
    deliveryPct: number | null;
  };
  activeSignals: TradeSignal[];
  macroReadings: MacroAssetReading[];
}

export interface BacktestStrategySummary {
  strategy: string;
  kind: 'TREND' | 'MEAN_REVERSION' | 'BREAKOUT';
  exitMode: string;
  trades: number;
  wins: number;
  winRatePct: number;
  avgNetPct: number;
  avgR: number;
  expectancyR: number;
  profitFactor: number | null;
  maxDrawdownPct: number;
  avgHoldDays: number;
  regimeStats: {
    uptrendTrades: number;
    uptrendWinPct: number;
    uptrendAvgR: number;
    nonUptrendTrades: number;
    nonUptrendWinPct: number;
    nonUptrendAvgR: number;
  };
}

export interface BacktestPayload {
  symbol: string;
  barsUsed: number;
  costRoundTripPct: number;
  fromDate: string;
  toDate: string;
  strategies: BacktestStrategySummary[];
  bestStrategy: BacktestStrategySummary | null;
  recentTrades: Array<{
    strategy: string;
    exitMode: string;
    entryDate: string;
    exitDate: string;
    days: number;
    entryPrice: number;
    exitPrice: number;
    netPct: number;
    rMult: number;
    inUptrend: boolean;
  }>;
}

export interface TimeMachinePayload {
  symbol: string;
  horizon: TradeHorizon;
  direction: Direction;
  entry: number;
  stopLoss: number;
  target: number;
  rewardRisk: number;
  replays: number;
  sessionsInPool: number;
  stepsForward: number;
  targetHitPct: number;
  stopHitPct: number;
  neitherPct: number;
  greenPct: number;
  breakEvenSharePct: number;
  actualDecidedSharePct: number;
  edgeGapPts: number;
  avgR: number;
  medianExit: number;
  p05Exit: number;
  p95Exit: number;
  verdict: string;
  verdictTone: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE';
  note: string;
  fanChart: Array<{
    step: number;
    p05: number;
    p25: number;
    p50: number;
    p75: number;
    p95: number;
  }>;
  histogram: Array<{
    binLow: number;
    binHigh: number;
    count: number;
    pct: number;
  }>;
  historicalRule: {
    samples: number;
    wins: number;
    winPct: number;
    avgR: number;
  };
}

export interface QuarterFinancial {
  label: string;
  date: string;
  kind: string;
  incomeCr: number | null;
  pbtCr: number | null;
  profitCr: number | null;
  eps: number | null;
}

export interface IcResearchMemo {
  symbol: string;
  name: string;
  sector: string;
  industry: string;
  basicIndustry: string;
  generatedAt: string;
  priceDate: string;
  ltp: number | null;
  mcapCr: number | null;
  pe: number | null;
  sectorPe: number | null;
  deliveryPct: number | null;
  high52w: number | null;
  low52w: number | null;
  classification:
    | 'High-quality compounder'
    | 'Growth opportunity'
    | 'Cyclical opportunity'
    | 'Value opportunity'
    | 'Speculative investment'
    | 'Avoid';
  decision: 'Buy' | 'Hold' | 'Watchlist' | 'Avoid';
  overallScore100: number | null;
  verifiedWeightTotal: number;
  vetoTriggered: boolean;
  vetoReasons: string[];
  scoreBreakdown: Array<{
    category: string;
    weight: number;
    score10: number | null;
    weightedContribution: number | null;
    basis: 'REPORTED_DATA' | 'CALCULATED' | 'PARTIAL_DATA';
    note: string;
  }>;
  executiveSummary: string[];
  wiki: { title: string; text: string; url?: string } | null;
  businessDescription: string;
  financials: {
    quarters: QuarterFinancial[];
    ttmIncomeCr: number | null;
    ttmProfitCr: number | null;
    ttmMarginPct: number | null;
    normMarginPct: number;
    incomeGrowthYoYPct: number | null;
    profitGrowthYoYPct: number | null;
    latestQProfitYoYPct: number | null;
    profitableQuarters: number;
    totalQuarters: number;
    debtToEquity: number | null;
    balanceAsOf: string | null;
    unverifiedItems: string[];
  };
  governance: {
    verifiedChecks: string[];
    unverifiedChecks: string[];
    positives: string[];
    warnings: string[];
  };
  growthScenarios: Array<{
    scenario: 'Bear' | 'Base' | 'Bull';
    patGrowthPct: number;
    marginAssumptionPct: number | null;
    assumptions: string;
  }>;
  valuationScenarios: Array<{
    scenario: 'Bear' | 'Base' | 'Bull';
    peMultiple: number | null;
    impliedEps: number | null;
    estimatedValue: number | null;
    upsidePct: number | null;
    basis: string;
  }>;
  fairValueEstimate: number | null;
  attractiveEntryPrice: number | null;
  marginOfSafetyPct: number | null;
  valuationLabel: 'Undervalued' | 'Fairly valued' | 'Expensive' | 'Insufficient data';
  peers: Array<{
    symbol: string;
    name: string;
    mcapCr: number | null;
    pe: number | null;
    ret3mPct: number | null;
    rs63Pct: number | null;
  }>;
  technicals: {
    uptrend: boolean;
    wyckoffPhase: WyckoffPhase;
    rs63Pct: number | null;
    fromHigh52wPct: number | null;
    atrPct: number | null;
    distEma20Pct: number | null;
    distSma50Pct: number | null;
    distSma100Pct: number | null;
    distSma200Pct: number | null;
    confirmsFundamental: string;
  };
  macroDrivers: Array<{
    factor: string;
    effect: number;
    why: string;
    chg3mPct: number | null;
    push: 'TAILWIND' | 'HEADWIND' | 'VOLATILITY_RISK' | 'NEUTRAL';
  }>;
  swot: {
    strengths: string[];
    weaknesses: string[];
    opportunities: string[];
    threats: string[];
  };
  topRisks: Array<{
    title: string;
    severity: 'HIGH' | 'MEDIUM' | 'LOW';
    whatCouldHappen: string;
    earlyWarning: string;
    invalidator: string;
  }>;
  quarterlyMonitoring: string[];
  sources: string[];
  dataGapsDisclaimer: string;
}

export interface JournalConfig {
  capitalInr: number;
  cashBufferPct: number;
  maxRiskPctPerTrade: number;
  maxDailyLossPct: number;
  maxPositionPct: number;
  maxPositions: number;
  minRewardRisk: number;
  paperOnly: boolean;
}

export interface PaperTradeEntry {
  id: string;
  symbol: string;
  horizon: TradeHorizon;
  direction: Direction;
  strategy: string;
  preset: SignalPreset;
  entryTime: string; // ISO
  entryDateIst: string;
  entryHourIst: number;
  entryPrice: number;
  stopLoss: number;
  target: number;
  qty: number;
  notionalInr: number;
  riskInr: number;
  exitTime?: string;
  exitPrice?: number;
  exitReason?: string;
  status: 'OPEN' | 'CLOSED';
  pnlInr: number;
  pnlPct: number;
  rMult: number;
  costInr: number;
  tags: string[];
  notes: string;
  source: 'SIGNAL' | 'MANUAL' | 'CSV_IMPORT';
}

export interface RiskCheckResponse {
  verdict: RiskVerdict;
  qty: number;
  notionalInr: number;
  riskInr: number;
  riskPctOfCapital: number;
  rewardInr: number;
  rewardRisk: number;
  costEstimateInr: number;
  positionPct: number;
  dailyRiskUsedInr: number;
  blocks: string[];
  warnings: string[];
}

export interface JournalIntelligence {
  totalTrades: number;
  openCount: number;
  closedCount: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netPnlInr: number;
  profitFactor: number | null;
  expectancyR: number;
  avgWinR: number;
  avgLossR: number;
  maxWinStreak: number;
  maxLossStreak: number;
  byStrategy: Array<{ key: string; trades: number; winPct: number; netPnlInr: number; avgR: number }>;
  byHorizon: Array<{ key: string; trades: number; winPct: number; netPnlInr: number; avgR: number }>;
  byHourIst: Array<{ hour: string; trades: number; winPct: number; netPnlInr: number; avgR: number }>;
  byWeekday: Array<{ day: string; trades: number; winPct: number; netPnlInr: number; avgR: number }>;
  recurringMistakes: string[];
  dataBackedActions: string[];
}
