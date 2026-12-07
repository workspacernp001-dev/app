export type InstrumentSymbol = 'NIFTY' | 'BANKNIFTY';
export type Timeframe = '1m' | '3m' | '5m' | '15m' | '30m' | '1h' | '1d';
export type ThemeMode = 'light' | 'dark';

export type ModuleId =
  | 'dashboard'
  | 'scanner'
  | 'index-analysis'
  | 'futures-analysis'
  | 'options-chain'
  | 'individual-options'
  | 'strategy'
  | 'ai-council'
  | 'manual-paper-trading'
  | 'auto-paper-trading'
  | 'backtesting'
  | 'trade-analytics'
  | 'market-news'
  | 'learning-analysis'
  | 'system-audit'
  | 'historical-data'
  | 'data-connections'
  | 'settings';

export type DataClassification =
  | 'LIVE_MARKET_DATA'
  | 'HISTORICAL_MARKET_DATA'
  | 'SIMULATED_DATA';

export interface DataProvenance {
  classification: DataClassification;
  source: string;
  exchange: 'NSE' | 'NFO' | 'SYNTHETIC';
  instrument: InstrumentSymbol;
  timestamp: string;
  fetchedAt: string;
  ageMs: number;
  isMarketOpen: boolean;
  isStale: boolean;
  hasExchangeTimestamp?: boolean;
  holidayName?: string | null;
  validationStatus: 'VALID' | 'PARTIAL' | 'STALE' | 'UNAVAILABLE' | 'SIMULATED';
  missingFields: string[];
  note?: string;
}

export interface Candle {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  vwap?: number;
  isDemo: boolean;
  source?: string;
  classification?: DataClassification;
  volumeAvailable?: boolean;
}

export interface NseMcpIndexRecord {
  indexName: string;
  open: number;
  high: number;
  low: number;
  close: number;
  pointsChange: number;
  pctChange: number;
  volume: number;
  turnoverCr?: number;
  pe?: number;
  pb?: number;
  divYield?: number;
  date: string;
}

export interface NseMcpBundle {
  connected: boolean;
  source: string;
  endpoint: string;
  fetchedAt: string;
  asOfDate: string;
  scopeNote: string;
  cacheStatus: {
    total_records?: number;
    total_symbols?: number;
    cache_from?: string;
    cache_to?: string;
  };
  indices: {
    NIFTY: { latest: NseMcpIndexRecord | null; history: NseMcpIndexRecord[] };
    BANKNIFTY: { latest: NseMcpIndexRecord | null; history: NseMcpIndexRecord[] };
  };
  indiaVix: {
    indexName: string;
    close: number;
    pointsChange: number;
    pctChange: number;
    date: string;
  } | null;
  breadth: {
    date: string;
    total_stocks: number;
    advances: number;
    declines: number;
    unchanged: number;
    ad_ratio: number;
  } | null;
  constituents: Array<{
    symbol: string;
    close: number;
    open: number;
    high: number;
    low: number;
    prev_close: number;
    pct_change: number;
    volume: number;
    date: string;
  }>;
}

export interface NseLiveCmIndex {
  indexName: string;
  last: number;
  previousClose: number;
  change: number;
  percChange: number;
  open?: number;
  high?: number;
  low?: number;
  timeVal?: string;
}

export interface NseLiveCmMover {
  symbol: string;
  ltp: number;
  prev_price: number;
  perChange: number;
  turnover?: string;
}

export interface NseLiveCmBundle {
  connected: boolean;
  source: string;
  endpoint: string;
  fetchedAt: string;
  nseTimestamp: string;
  scopeNote: string;
  status: {
    available: boolean;
    lastCrawled: string;
    crawlIntervalMinutes: number;
    segmentCounts?: Record<string, number>;
  } | null;
  indices: {
    NIFTY: NseLiveCmIndex | null;
    BANKNIFTY: NseLiveCmIndex | null;
    allDerivatives: NseLiveCmIndex[];
    sectoral: NseLiveCmIndex[];
  };
  indiaVix: (NseLiveCmIndex & {
    yearHigh?: number;
    yearLow?: number;
    comparisons?: {
      oneWeekAgo?: { baseDate: string; baseValue: number; changePct: number };
      oneMonthAgo?: { baseDate: string; baseValue: number; changePct: number };
      oneYearAgo?: { baseDate: string; baseValue: number; changePct: number };
    };
  }) | null;
  movers: {
    NIFTY: { gainers?: NseLiveCmMover[]; losers?: NseLiveCmMover[] };
    BANKNIFTY: { gainers?: NseLiveCmMover[]; losers?: NseLiveCmMover[] };
  };
  constituents: Array<{
    symbol: string;
    openPrice: number;
    highPrice: number;
    lowPrice: number;
    preClosePrice: number;
    lastTradedPrice: number;
    change: number;
    perChange: number;
    volume: number;
    latestTimestamp?: string;
  }>;
}

export interface AutoEngineLog {
  id: string;
  timestamp: string;
  barTimestamp: string;
  instrument: InstrumentSymbol;
  action: 'ENTRY' | 'EXIT_TARGET' | 'EXIT_SL' | 'EXIT_SIGNAL' | 'CIRCUIT_BREAKER' | 'SKIP' | 'CAPITAL_INIT' | 'INFO';
  message: string;
}

export interface YahooIntradayBundle {
  connected: boolean;
  source: string;
  symbol: string;
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  fetchedAt: string;
  regularMarketPrice: number;
  candles: Candle[];
}

export interface AngelStreamStatus {
  wsState: 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'ERROR';
  ticksReceived: number;
  duplicateTicksDropped: number;
  outOfOrderTicksDropped: number;
  missingTickIntervals: number;
  reconnectAttempts: number;
  lastTickAt: string | null;
  lastError: string | null;
  subscribedTokensCount: number;
  staleTokens: string[];
}

export interface AngelValidationReport {
  validatedAt: string;
  sessionConnected: boolean;
  instrumentsChecked: InstrumentSymbol[];
  spotChecks: Array<{
    instrument: InstrumentSymbol;
    token: string;
    ltp: number | null;
    close: number | null;
    valid: boolean;
    error?: string;
  }>;
  futuresChecks: Array<{
    instrument: InstrumentSymbol;
    symbol: string;
    token: string;
    expiry: string;
    lotSize: number;
    ltp: number | null;
    oi: number;
    oiChangeAvailable: boolean;
    depthAvailable: boolean;
    valid: boolean;
  }>;
  optionsSummary: Array<{
    instrument: InstrumentSymbol;
    activeExpiry: string;
    expiriesCount: number;
    contractsSampled: number;
    ceCount: number;
    peCount: number;
    greeksSource: string;
    missingFields: string[];
  }>;
  overallStatus: 'PASS' | 'PARTIAL' | 'FAIL' | 'UNAUTHORIZED';
  errors: string[];
}

export interface AngelBrokerStatus {
  broker: string;
  apiKeyConfigured: boolean;
  totpSecretsConfigured: boolean;
  connected: boolean;
  clientCodeMasked: string | null;
  clientName: string | null;
  connectedAt: string | null;
  expiresAt?: string | null;
  callbackUrl: string;
  rateLimiterQueued?: number;
  stream?: AngelStreamStatus;
}

export interface AngelChainBundle {
  connected: boolean;
  source: string;
  instrument: InstrumentSymbol;
  spotPrice: number;
  activeExpiry: string;
  dte: number;
  lotSize: number;
  expiries: Array<{ label: string; dte: number }>;
  futures: FuturesContract[];
  optionChain: OptionChainRow[];
  greeksSource: string;
  fetchedAt: string;
  provenance?: DataProvenance;
}

export interface AngelFiveYearContractSample {
  instrument: InstrumentSymbol;
  tradingSymbol: string;
  token: string;
  expiry: string;
  strike: number;
  optionType: 'CE' | 'PE';
  lotSize: number;
  candlesCount: number;
  periodStart: string;
  periodEnd: string;
  candles: Candle[];
}

export interface AngelFiveYearBacktestBundle {
  connected: boolean;
  source: string;
  fetchedAt: string;
  periodStart: string;
  periodEnd: string;
  yearsCovered: number;
  niftyCandles: Candle[];
  bankNiftyCandles: Candle[];
  activeOptionSamples: AngelFiveYearContractSample[];
  expiredOptionsDisclosure: string;
  provenance: DataProvenance;
}

export interface GrowwChartBundle {
  connected: boolean;
  source: string;
  symbol: string;
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  fetchedAt: string;
  regularMarketPrice: number;
  candles: Candle[];
  provenance?: DataProvenance;
}

export interface GrowwChainBundle {
  connected: boolean;
  source: string;
  instrument: InstrumentSymbol;
  spotPrice: number;
  spotChange?: number;
  spotChangePct?: number;
  activeExpiry: string;
  dte: number;
  lotSize: number;
  expiries: Array<{ label: string; dte: number }>;
  futures: FuturesContract[];
  optionChain: OptionChainRow[];
  greeksSource: string;
  fetchedAt: string;
  provenance?: DataProvenance;
}

export interface FuturesContract {
  symbol: string;
  symbolToken?: string;
  instrument: InstrumentSymbol;
  expiry: string;
  daysToExpiry: number;
  spotPrice: number;
  futuresPrice: number | null;
  changePct: number;
  volume: number;
  openInterest: number;
  oiChange: number | null;
  oiChangePct: number | null;
  bid: number | null;
  ask: number | null;
  lotSize: number;
  buildupType:
    | 'Long Buildup'
    | 'Short Buildup'
    | 'Long Unwinding'
    | 'Short Covering'
    | 'Flat OI'
    | 'Unavailable (No Prev OI)';
  depthAvailable?: boolean;
  estimatedBidAsk?: boolean;
  quoteTimestampMs?: number | null;
  isDemo: boolean;
}

export interface OptionLeg {
  strike: number;
  expiry: string;
  optionType: 'CE' | 'PE';
  symbolToken?: string;
  tradingSymbol?: string;
  lotSize?: number;
  ltp: number;
  bid: number | null;
  ask: number | null;
  oi: number;
  oiChange: number | null;
  volume: number;
  iv: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  spreadPct: number | null;
  depthAvailable?: boolean;
  estimatedBidAsk?: boolean;
  quoteTimestampMs?: number | null;
  ivSource?: 'EXCHANGE_GREEKS' | 'SOLVED_MARKET_IV' | 'FALLBACK_ESTIMATE';
  isDemo: boolean;
}

export interface OptionChainRow {
  strike: number;
  isAtm: boolean;
  ce: OptionLeg;
  pe: OptionLeg;
}

export interface ConstituentStock {
  symbol: string;
  index: InstrumentSymbol;
  weightPct: number;
  ltp: number;
  changePct: number;
  vwapBias: 'Above VWAP' | 'Below VWAP' | 'EOD Close';
  isDemo: boolean;
}

export interface MacroEvent {
  id: string;
  dateTime: string;
  region: 'India' | 'US' | 'Global';
  event: string;
  expected: string | null;
  actual: string | null;
  impact: 'High' | 'Medium' | 'Low';
  status: 'Scheduled' | 'Released' | 'Missing Consensus';
  isDemo: true;
}

export interface QuantAssessment {
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  directionalScore: number; // -100 to +100
  strategyQualityScore: number; // 0 to 100
  executionQualityScore: number; // 0 to 100
  calibratedProbability: number | null;
  calibrationNote: string;
  verdict: 'WAIT / NO TRADE' | 'BULLISH RESEARCH BIAS' | 'BEARISH RESEARCH BIAS' | 'NEUTRAL / RANGE';
  indicators: {
    lastClose: number;
    ema9: number;
    ema21: number;
    ema50: number;
    rsi14: number;
    atr14: number;
    adx14: number;
    vwap: number | null;
    vwapAvailable?: boolean;
    support1: number;
    resistance1: number;
    breakoutState: 'Range Bound' | 'Upside Breakout' | 'Downside Breakdown' | 'Failed Upside Breakout' | 'Failed Downside Breakdown';
  };
  independentClusters: {
    cluster: string;
    signal: 'Bullish' | 'Bearish' | 'Neutral' | 'Missing Data';
    note: string;
    correlatedMembers: string[];
  }[];
  missingDataFlags: string[];
}

export interface PaperTrade {
  id: string;
  ownerId: string;
  mode: 'manual' | 'auto';
  instrument: InstrumentSymbol;
  contractSymbol: string;
  segment: 'INDEX' | 'FUTURES' | 'OPTION';
  optionType: 'CE' | 'PE' | 'NONE';
  strike: number;
  expiry: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  lotSize: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  targetPrice: number;
  partialExitsCount: number;
  status: 'OPEN' | 'PARTIAL' | 'CLOSED';
  grossPnl: number;
  transactionCosts: number;
  netPnl: number;
  strategyTag: string;
  strategyId?: string;
  aiCouncilRecommendation?: string | null;
  dataSource?: string;
  exchangeTimestamp?: string | null;
  signalGeneratedAt?: string | null;
  recommendationAt?: string | null;
  validationAt?: string | null;
  entryExecutedAt?: string | null;
  exitExecutedAt?: string | null;
  holdingDurationSec?: number | null;
  exitReason?: string | null;
  slippageApplied?: number | null;
  notes: string;
  isDemoData: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AnalystReport {
  role: string;
  stance: string;
  confidence: number;
  evidenceSummary: string;
  uncertaintyNote: string;
  correlationWarning?: string;
}

export interface CouncilDeliberation {
  generatedAt: string;
  model: string;
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  result: {
    finalVerdict: 'WAIT / NO TRADE' | 'BULLISH RESEARCH BIAS' | 'BEARISH RESEARCH BIAS' | 'NEUTRAL / RANGE';
    directionalScore: number;
    strategyQualityScore: number;
    executionQualityScore: number;
    calibratedProbabilityNote: string;
    dataQualityCaveat: string;
    chairmanSynthesis: string;
    keyDisagreements: string[];
    missingDataFlags: string[];
    analysts: AnalystReport[];
    selectedStrategyId?: string;
    candidateRankings?: Array<{
      strategyId: string;
      strategyName: string;
      eligibility: 'ELIGIBLE' | 'BLOCKED' | 'NEUTRAL';
      score: number;
      rationale: string;
    }>;
    riskVetoApplied?: boolean;
    riskVetoReasons?: string[];
  };
}

export interface DecisionLog {
  id: string;
  ownerId: string;
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  verdict: 'WAIT / NO TRADE' | 'BULLISH RESEARCH BIAS' | 'BEARISH RESEARCH BIAS' | 'NEUTRAL / RANGE';
  directionalScore: number;
  strategyQualityScore: number;
  executionQualityScore: number;
  wasTraded: boolean;
  linkedTradeId: string;
  outcomeStatus: 'PENDING_REVIEW' | 'REASONABLE_WIN' | 'REASONABLE_LOSS' | 'BAD_DECISION' | 'MISSED_OPPORTUNITY';
  dataQualityFlag: string;
  reasoningSummary: string;
  lessonsNote: string;
  strategyVersion: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditCheckItem {
  id: string;
  category:
    | 'Calculation & Formula'
    | 'Backtest Integrity'
    | 'Data Integrity & Freshness'
    | 'Scanning Coverage'
    | 'AI Calibration'
    | 'Risk Enforcement'
    | 'Strategy Integrity';
  name: string;
  expectedValue: string;
  actualValue: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  blocksAutoTrading: boolean;
  detail: string;
  recommendedCorrection?: string;
}

export interface AuditRun {
  id: string;
  ownerId: string;
  softwareVersion: string;
  strategyVersion: string;
  passedCount: number;
  failedCount: number;
  criticalBlocked: boolean;
  summary: string;
  createdAt: string;
}

export interface HistoricalSnapshot {
  id: string;
  ownerId: string;
  datasetName: string;
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  dataOrigin: 'DEMO' | 'USER_IMPORT';
  recordCount: number;
  schemaVersion: string;
  createdAt: string;
}

export interface UserWorkspace {
  uid: string;
  email: string;
  displayName: string;
  theme: ThemeMode;
  defaultInstrument: InstrumentSymbol;
  defaultTimeframe: Timeframe;
  maxDailyPaperLoss: number;
  maxOpenLots: number;
}

export interface BacktestTrade {
  entryTime: string;
  exitTime: string;
  direction: 'LONG' | 'SHORT';
  entryPrice: number;
  exitPrice: number;
  grossPnl: number;
  costs: number;
  netPnl: number;
  exitReason: 'Target' | 'Stop Loss' | 'Signal Exit' | 'End of Window';
  regime?: 'TREND' | 'RANGE' | 'HIGH_VOL';
}

export interface BacktestSampleSplitMetric {
  label: 'In-Sample' | 'Validation' | 'Out-of-Sample';
  trades: number;
  winRatePct: number;
  netPnl: number;
  profitFactor: number;
  maxDrawdown: number;
}

export type BacktestPricingBasis =
  | 'SPOT_INDEX_PROXY'
  | 'FUTURES_POINTS'
  | 'BSM_ROLLING_OPTIONS'
  | 'HISTORICAL_OPTIONS_OHLCV';

export interface BacktestAuditMetadata {
  strategyId: string;
  strategyVersion: string;
  periodStart: string;
  periodEnd: string;
  barsEvaluated: number;
  dataSource: string;
  dataClassification: DataClassification;
  pricingBasis?: BacktestPricingBasis;
  isSyntheticOptions: boolean;
  slippagePts: number;
  lotSize: number;
  chargesModel: string;
  marketRegimesObserved: string[];
  intrabarConflictsConservative?: number;
  dataAnomaliesDetected?: string[];
  timeframeRejectedReason?: string | null;
  parameterStabilityScore?: number | null;
  smallSampleWarning: string | null;
}

export interface BacktestResult {
  strategyName: string;
  strategyId?: string;
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  isDemoData: boolean;
  totalTrades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  avgWin?: number;
  avgLoss?: number;
  grossPnl: number;
  totalCosts: number;
  netPnl: number;
  profitFactor: number;
  maxDrawdown: number;
  expectancyPerTrade: number;
  lookAheadBiasCheck: string;
  trades: BacktestTrade[];
  equityCurve: { index: number; timestamp: string; equity: number }[];
  sampleSplits?: BacktestSampleSplitMetric[];
  auditMetadata?: BacktestAuditMetadata;
}

export interface MacdPoint {
  timestamp: string;
  macd: number;
  signal: number;
  histogram: number;
}

export interface MacdOutput {
  macd: number;
  signal: number;
  histogram: number;
  prevHistogram: number;
  bias:
    | 'BULLISH_CROSSOVER'
    | 'BEARISH_CROSSOVER'
    | 'BULLISH_MOMENTUM'
    | 'BEARISH_MOMENTUM'
    | 'NEUTRAL';
  series: MacdPoint[];
}

export interface FibonacciLevel {
  ratio: number;
  label: string;
  price: number;
  isGoldenPocket: boolean;
  isExtension: boolean;
}

export interface FibonacciAnalysis {
  direction: 'UPSWING' | 'DOWNSWING';
  swingHigh: number;
  swingLow: number;
  swingHighTime: string;
  swingLowTime: string;
  goldenPocket: [number, number];
  inGoldenPocket: boolean;
  nearestLevel: FibonacciLevel;
  spotZoneSummary: string;
  levels: FibonacciLevel[];
}

export interface SupplyDemandZone {
  id: string;
  type: 'SUPPLY' | 'DEMAND';
  low: number;
  high: number;
  midpoint: number;
  createdAt: string;
  strengthAtr: number;
  status: 'Fresh' | 'Tested' | 'Mitigated';
  distancePct: number;
}

export interface FairValueGap {
  id: string;
  type: 'BULLISH_FVG' | 'BEARISH_FVG';
  low: number;
  high: number;
  createdAt: string;
  sizePts: number;
  fillPct: number;
  status: 'Unfilled' | 'Partial' | 'Mitigated';
}

export interface LiquiditySweep {
  id: string;
  side: 'BSL' | 'SSL';
  sweptLevel: number;
  wickExtreme: number;
  closePrice: number;
  timestamp: string;
  reclaimed: boolean;
  note: string;
}

export interface LiquidityReversalSignal {
  active: boolean;
  direction: 'BULLISH_REVERSAL' | 'BEARISH_REVERSAL' | 'NONE';
  sweptSide: 'BSL' | 'SSL' | null;
  triggerLevel: number | null;
  displacementPts: number;
  confidenceScore: number;
  summary: string;
}

export interface LiquidityReactionModel {
  state:
    | 'STRONG_REJECTION'
    | 'ABSORPTION_REVERSAL'
    | 'ACCEPTANCE_CONTINUATION'
    | 'NEUTRAL_RANGE';
  bias: 'Bullish' | 'Bearish' | 'Neutral';
  score: number;
  activeReference: string;
  summary: string;
}

export interface AmdModelAnalysis {
  phase: 'ACCUMULATION' | 'MANIPULATION' | 'DISTRIBUTION' | 'CONSOLIDATION';
  bias: 'Bullish' | 'Bearish' | 'Neutral';
  accumulationRange: {
    low: number;
    high: number;
    widthPct: number;
  };
  manipulationEvent: string;
  distributionTarget: number | null;
  summary: string;
}

export interface OrderFlowAnalysis {
  candleDeltaPressurePct: number; // -100 to +100
  buyingPressureBars: number;
  sellingPressureBars: number;
  dominantFlow: 'Net Buying Pressure' | 'Net Selling Pressure' | 'Balanced';
  futuresBuildup: string;
  futuresVolume: number;
  futuresOiChangePct: number | null;
  optionFlowBias: 'Call Writing / Put Support' | 'Put Writing / Call Resistance' | 'Mixed Flow' | 'OI Change Unavailable';
  callOiChangeTotal: number | null;
  putOiChangeTotal: number | null;
  tickDepthDisclosedNote: string;
  summary: string;
}

export interface StructureBreakEvent {
  id: string;
  type: 'BOS' | 'CHoCH';
  direction: 'BULLISH' | 'BEARISH';
  brokenLevel: number;
  timestamp: string;
  confirmedOnClose: boolean;
  note: string;
}

export interface SmcStructureBundle {
  macd: MacdOutput;
  fibonacci: FibonacciAnalysis;
  supplyZones: SupplyDemandZone[];
  demandZones: SupplyDemandZone[];
  fvgs: FairValueGap[];
  liquiditySweeps: LiquiditySweep[];
  liquidityReversal: LiquidityReversalSignal;
  liquidityReaction: LiquidityReactionModel;
  amd: AmdModelAnalysis;
  orderFlow: OrderFlowAnalysis;
  structureBreaks: StructureBreakEvent[];
  marketStructureTrend: 'BULLISH' | 'BEARISH' | 'RANGING';
  completedCandlesOnly: boolean;
  confluenceScore: number; // -100 to +100
}

export interface AtmOptionLegAssessment {
  strike: number;
  optionType: 'CE' | 'PE';
  ltp: number;
  iv: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  oi: number;
  oiChange: number | null;
  spreadPct: number | null;
}

export interface AtmOptionRecommendation {
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  expiry: string;
  dte: number;
  lotSize: number;
  spotPrice: number;
  atmStrike: number;
  isLiveOptions: boolean;
  action:
    | 'BUY ATM CE'
    | 'BUY ATM PE'
    | 'ATM NON-DIRECTIONAL / STRADDLE WATCH'
    | 'WAIT / NO TRADE';
  recommendedLeg: AtmOptionLegAssessment | null;
  ceLeg: AtmOptionLegAssessment | null;
  peLeg: AtmOptionLegAssessment | null;
  atmStraddlePremium: number;
  expectedMovePts: number;
  expectedMovePct: number;
  putCallIvSkewPct: number;
  thetaBurnPerLotDay: number;
  gammaAtrMove: number;
  entryLtp: number | null;
  stopLossLtp: number | null;
  targetLtp: number | null;
  lotCapital: number | null;
  confluenceSummary: string;
  rationale: string[];
  riskWarnings: string[];
}

export interface VolumeProfileBin {
  low: number;
  high: number;
  mid: number;
  volume: number;
  pctOfTotal: number;
  inValueArea: boolean;
  isPoc: boolean;
  isHvn?: boolean;
  isLvn?: boolean;
}

export interface OptionVolumeProfile {
  rangeLow: number;
  rangeHigh: number;
  poc: number;
  vah: number;
  val: number;
  valueAreaVolumePct: number;
  totalVolume: number;
  bins: VolumeProfileBin[];
  profileSourceType?:
    | 'EXCHANGE_OPTION_VOLUME'
    | 'UNDERLYING_VOLUME'
    | 'ESTIMATED_RANGE_PROXY';
  isProxy?: boolean;
  hvnLevels?: number[];
  lvnLevels?: number[];
}

export interface HighLowOptionSetup {
  instrument: InstrumentSymbol;
  optionType: 'CE' | 'PE';
  strike: number;
  expiry: string;
  lotSize: number;
  contractSymbol: string;
  isLiveOptionChain: boolean;
  isLiveOptionCandles: boolean;
  volumeSourceLabel: string;
  sessionLabel: string;
  openRangeStartTs: string;
  openRangeEndTs: string;
  spotRangeHigh: number;
  spotRangeLow: number;
  optionRangeHigh: number;
  optionRangeLow: number;
  profile: OptionVolumeProfile;
  optionCandles5m: Candle[];
  stage:
    | 'BUILDING_OPEN_RANGE'
    | 'INSIDE_VALUE_AREA'
    | 'BREAKOUT_WAITING_RETEST'
    | 'RETEST_HOLD_ENTRY'
    | 'INVALIDATED_BELOW_POC'
    | 'BEARISH_BREAKDOWN_WAITING_RETEST'
    | 'BEARISH_RETEST_REJECT_ENTRY'
    | 'INVALIDATED_ABOVE_POC';
  breakoutBarTs: string | null;
  retestBarTs: string | null;
  entryPrice: number | null;
  stopLoss: number | null;
  targetPrice: number | null;
  riskPts: number | null;
  rewardPts: number | null;
  rrRatio: string;
  currentLtp: number;
  statusNote: string;
  breakoutMode?: 'classic-bullish' | 'bidirectional';
  direction?: 'BULLISH_VAH' | 'BEARISH_VAL' | 'NONE';
  validationWarnings?: string[];
}

export interface HighLowBacktestTrade {
  sessionLabel: string;
  instrument: InstrumentSymbol;
  contractSymbol: string;
  optionType: 'CE' | 'PE';
  strike: number;
  poc: number;
  vah: number;
  val: number;
  breakoutTime: string;
  entryTime: string;
  exitTime: string;
  entryPrice: number;
  stopLoss: number;
  targetPrice: number;
  exitPrice: number;
  riskPts: number;
  grossPnl: number;
  costs: number;
  netPnl: number;
  exitReason: 'Target (2:1)' | 'Stop Loss (POC)' | 'Session Close';
  direction?: 'LONG' | 'SHORT';
}

export interface HighLowBacktestResult {
  strategyName: string;
  breakoutMode?: 'classic-bullish' | 'bidirectional';
  instrumentScope: InstrumentSymbol | 'BOTH';
  sessionsAnalyzed: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  avgWin?: number;
  avgLoss?: number;
  grossPnl: number;
  totalCosts: number;
  netPnl: number;
  profitFactor: number;
  maxDrawdown: number;
  expectancyPerTrade: number;
  lookAheadBiasCheck: string;
  dataClassification?: DataClassification;
  pricingBasis?: BacktestPricingBasis;
  isSyntheticOptions?: boolean;
  intrabarConflictsConservative?: number;
  dataAnomaliesDetected?: string[];
  smallSampleWarning?: string | null;
  sampleSplits?: BacktestSampleSplitMetric[];
  trades: HighLowBacktestTrade[];
  equityCurve: { index: number; timestamp: string; equity: number }[];
}

export type IndividualStrategyId =
  | 'orb'
  | 'trend-following'
  | 'mean-reversion'
  | 'vwap-vp'
  | 'liquidity-smc'
  | 'options-vol'
  | 'quant-stat'
  | 'hybrid-inst'
  | 'supply-demand'
  | 'liquidity-sweep'
  | 'fvg-imbalance'
  | 'order-flow'
  | 'liquidity-reversal'
  | 'liquidity-reaction'
  | 'amd-power3'
  | 'macd-momentum'
  | 'fibonacci-golden-pocket';

export type StrategyImplementationStatus =
  | 'IMPLEMENTED'
  | 'EXPERIMENTALLY_VALIDATED'
  | 'PROPOSED';

export type StrategyTier = 'CORE_V2' | 'ADDITIONAL' | 'V1_BASELINE' | 'V1_EXTENSION';

export interface StrategySpecification {
  id: IndividualStrategyId;
  name: string;
  category: string;
  tier: 'CORE_V2' | 'ADDITIONAL';
  strategyVersion: string;
  implementationStatus: StrategyImplementationStatus;
  marketHypothesis: string;
  eligibleRegimes: Array<'TREND' | 'RANGE' | 'HIGH_VOL' | 'OPEN_EXPANSION'>;
  timeframes: Timeframe[];
  entryRules: string[];
  exitAndSlTpRules: string;
  positionSizingModel: string;
  riskLimits: string;
  dataRequirements: string;
  failureModes: string[];
}

export interface AtmOptionEvaluation {
  atmStrike: number;
  expiry: string;
  dte: number;
  ceLtp: number;
  peLtp: number;
  ceIv: number;
  peIv: number;
  ivSkewPct: number;
  selectedDelta: number | null;
  selectedGamma: number | null;
  dailyThetaPct: number | null;
  spreadPct: number | null;
  atmStraddlePremium: number;
  expectedMovePts: number;
  selectedOiChange: number | null;
  selectionReason: string;
  warnings: string[];
}

export interface StrategySignal {
  strategyId: IndividualStrategyId;
  strategyName: string;
  tier?: 'CORE_V2' | 'ADDITIONAL';
  strategyVersion?: string;
  implementationStatus: StrategyImplementationStatus;
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  regime: 'TREND' | 'RANGE' | 'HIGH_VOL' | 'OPEN_EXPANSION';
  bias: 'LONG' | 'SHORT' | 'WAIT';
  recommendedContract: string;
  segment: 'FUTURES' | 'OPTION';
  optionType: 'CE' | 'PE' | 'NONE';
  strike: number;
  confidenceScore: number;
  scoreLabel?: string;
  entryPrice: number | null;
  stopLoss: number | null;
  targetPrice: number | null;
  rewardToRisk: number | null;
  atmAnalysis: AtmOptionEvaluation | null;
  rationale: string[];
  blockedReason: string | null;
}

export interface StrategyComparisonRow {
  strategyId: string;
  strategyName: string;
  tier?: StrategyTier;
  strategyVersion?: string;
  category: string;
  implementationStatus: StrategyImplementationStatus;
  totalTrades: number;
  winRatePct: number;
  avgWin: number;
  avgLoss: number;
  netPnl: number;
  profitFactor: number;
  maxDrawdown: number;
  expectancyPerTrade: number;
  oosNetPnl: number;
  oosWinRatePct: number;
  pricingBasis?: BacktestPricingBasis;
  smallSampleWarning: string | null;
}

export interface ContractBucketBacktestRow {
  contractProfileId: string;
  contractLabel: string;
  instrument: InstrumentSymbol;
  expiryCycle: 'Weekly (7 DTE)' | 'Monthly (25 DTE)';
  moneyness: 'ATM Directional (CE/PE)' | 'ATM CE Only' | 'ATM PE Only' | '1-Step OTM CE/PE' | '1-Step ITM CE/PE';
  lotSize: number;
  totalTrades: number;
  wins: number;
  winRatePct: number;
  grossPnl: number;
  totalCosts: number;
  netPnl: number;
  profitFactor: number;
  maxDrawdown: number;
  expectancyPerTrade: number;
  avgHoldingBars: number;
  oosNetPnl: number;
  oosWinRatePct: number;
  valuationBasis: 'HISTORICAL_SPOT_BSM_ROLLING_CONTRACT';
}

export interface HistoricalIntraday5mBundle {
  connected: boolean;
  source: string;
  fetchedAt: string;
  periodStart: string;
  periodEnd: string;
  sessionsCount: number;
  niftyCandles: Candle[];
  bankNiftyCandles: Candle[];
}

export interface FiveYearBacktestTrade extends BacktestTrade {
  contractProfileId: string;
  contractLabel: string;
  instrument: InstrumentSymbol;
  optionType: 'CE' | 'PE';
  strike: number;
}

export interface FiveYearMultiContractBacktestReport {
  strategyId: IndividualStrategyId | 'high-low-opening-range' | 'high-low-opening-range-bidir';
  strategyName: string;
  dataSource: string;
  periodStart: string;
  periodEnd: string;
  barsEvaluated: number;
  niftyBarsCount: number;
  bankNiftyBarsCount: number;
  lotsPerContract: number;
  slippagePct: number;
  totalCombinedTrades: number;
  combinedNetPnl: number;
  combinedWinRatePct: number;
  bestContractLabel: string;
  worstContractLabel: string;
  activeNfoContractsSampled: number;
  dataClassification: DataClassification;
  isSyntheticOptions: boolean;
  disclosureNote: string;
  contractRows: ContractBucketBacktestRow[];
  trades: FiveYearBacktestTrade[];
  combinedEquityCurve: { index: number; timestamp: string; equity: number }[];
  sampleSplits: BacktestSampleSplitMetric[];
  niftySampleFirstBars: Candle[];
  niftySampleLastBars: Candle[];
  bankSampleFirstBars: Candle[];
  bankSampleLastBars: Candle[];
}

export interface SafetyGateResult {
  allowed: boolean;
  blockedReasons: string[];
  warnings: string[];
  checkedAt: string;
  rulesEvaluated: string[];
}

export type NotificationSeverity = 'INFO' | 'WARNING' | 'CRITICAL' | 'SUCCESS';
export type NotificationCategory =
  | 'TRADE'
  | 'SAFETY_GATE'
  | 'DATA_FEED'
  | 'AUDIT'
  | 'SYSTEM'
  | 'STRATEGY';

export interface PersistentNotification {
  id: string;
  ownerId: string;
  title: string;
  message: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  read: boolean;
  dedupeKey: string;
  createdAt: string;
  updatedAt: string;
}

export type NewsMacroCategory =
  | 'Macroeconomic Data'
  | 'Central Bank Policy & Liquidity'
  | 'Exchange & Regulatory Circulars'
  | 'Derivatives & Expiry Structure'
  | 'Institutional Flows (FII/FPI/DII)'
  | 'Corporate Results & Guidance'
  | 'Mergers, Acquisitions & Restructuring'
  | 'Government Policy & Fiscal Announcements'
  | 'Taxation & Regulatory Reform'
  | 'Commodities, Crude Oil & Energy'
  | 'FX, Bond Yields & Sovereign Rates'
  | 'Global Equity & Risk Sentiment'
  | 'Banking & Financial Sector News'
  | 'IT, Technology & AI Sector News'
  | 'Industrial, Infrastructure & Auto'
  | 'Geopolitical & Supply-Chain Events'
  | 'Operational / Exchange Disruptions'
  | 'Unverified / Rumor'
  | 'RBI_POLICY'
  | 'FED_MACRO'
  | 'INDIA_MACRO'
  | 'NSE_CIRCULAR'
  | 'GLOBAL_RISK'
  | 'ECONOMIC_CALENDAR';

export type NewsSourceType = 'official' | 'exchange_regulatory' | 'media';
export type NewsConfirmationStatus = 'confirmed' | 'provisional' | 'unverified';
export type NewsCausalImpactDirection =
  | 'Positive'
  | 'Negative'
  | 'Mixed'
  | 'Uncertain'
  | 'No material market impact identified';
export type NewsImportanceLevel = 'Critical' | 'High' | 'Medium' | 'Low';
export type NewsItemLifecycleStatus = 'new' | 'updated' | 'duplicated' | 'stale';

export interface NewsSourceHealth {
  id: string;
  name: string;
  region: 'INDIA_NSE' | 'INDIA_BSE' | 'INDIA_SEBI' | 'INDIA_RBI' | 'INDIA_GOV' | 'US' | 'INTERNATIONAL' | 'MEDIA';
  url: string;
  feedKind: 'NEWS_RSS' | 'NEWS_HTML' | 'NEWS_XML' | 'MARKET_DATA_FEED' | 'REPORT_PAGE';
  status: 'AVAILABLE' | 'BLOCKED' | 'TIMEOUT' | 'EMPTY' | 'NON_NEWS_MARKET_DATA';
  httpStatus: number | null;
  formatDetected: string;
  itemCount: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  latencyMs: number;
  reason?: string;
}

export interface NewsMacroItem {
  id: string;
  category: NewsMacroCategory;
  title: string;
  source: string;
  sourceType: NewsSourceType;
  reliability: 'PRIMARY_OFFICIAL' | 'EXCHANGE_REGULATORY' | 'WIRE_MEDIA';
  confirmationStatus: NewsConfirmationStatus;
  sourceUrl: string;
  canonicalUrl: string;
  publishedAt: string | null;
  retrievedAt: string;
  eventAt: string | null;
  consensus: string | null;
  actual: string | null;
  surprise: string | null;
  affectedInstruments: InstrumentSymbol[];
  affectedIndicesAndSectors: string[];
  causalImpactDirection: NewsCausalImpactDirection;
  causalImpactRationale: string;
  importance: NewsImportanceLevel;
  lifecycleStatus: NewsItemLifecycleStatus;
  impact: 'HIGH' | 'MEDIUM' | 'LOW';
  sentiment: 'HAWKISH' | 'DOVISH' | 'RISK_ON' | 'RISK_OFF' | 'NEUTRAL' | 'UNVERIFIED';
  verificationStatus: 'VERIFIED_PUBLIC_FEED' | 'UNCONFIGURED_LICENSED_CALENDAR' | 'UNREACHABLE';
  summary: string;
}

export interface AiCouncilNewsContextItem {
  id: string;
  title: string;
  category: NewsMacroCategory;
  source: string;
  sourceType: NewsSourceType;
  confirmationStatus: NewsConfirmationStatus;
  importance: NewsImportanceLevel;
  causalImpactDirection: NewsCausalImpactDirection;
  affectedIndicesAndSectors: string[];
  publishedAt: string | null;
  retrievedAt: string;
  summary: string;
  sourceUrl: string;
}

export interface AiCouncilNewsContext {
  generatedAt: string;
  asOfIso: string;
  eventRiskLevel: 'ELEVATED' | 'MODERATE' | 'NORMAL';
  criticalOrHighItemsCount: number;
  activeEventWindows: string[];
  items: AiCouncilNewsContextItem[];
  sourceHealthSummary: {
    availableNewsSources: number;
    blockedOrTimeoutSources: number;
    marketDataFeedsSeparated: number;
  };
}

export interface NewsMacroBundle {
  fetchedAt: string;
  asOfIso: string;
  connectedSources: string[];
  unreachableSources: Array<{ source: string; reason: string }>;
  sourceHealth: NewsSourceHealth[];
  missingCapabilities: string[];
  highImpactRiskWindow: boolean;
  items: NewsMacroItem[];
  aiCouncilNewsContext?: AiCouncilNewsContext;
  disclosureNote: string;
}

export interface HistoricalDataAvailabilityRecord {
  instrument: string;
  assetClass: 'INDEX' | 'EQUITY' | 'FUTURES' | 'OPTION' | 'OPEN_INTEREST';
  exchange: 'NSE' | 'NFO' | 'BSE' | 'BFO' | 'MCX';
  token: string;
  timeframe: Timeframe;
  maxDaysPerRequest: number;
  earliestAvailable: string | null;
  latestAvailable: string | null;
  candleCount: number;
  coverageDays: number;
  coverageLabel: string;
  missingGapsCount: number;
  missingGapsSample: string[];
  oiAvailable: boolean | null;
  oiHistoryNote?: string;
  lastRetrievedAt: string;
  source: string;
  status: 'AVAILABLE' | 'PARTIAL' | 'UNAVAILABLE' | 'REQUIRES_BROKER';
  note?: string;
}

export interface HistoricalAvailabilityDiscoveryBundle {
  discoveredAt: string;
  brokerConnected: boolean;
  source: string;
  smartApiWindowLimits: Record<Timeframe, number>;
  records: HistoricalDataAvailabilityRecord[];
  derivativesDisclosure: string;
}

export interface FiiDiiFlowRecord {
  date: string;
  segment: 'CASH_MARKET';
  fiiGrossBuyCr: number | null;
  fiiGrossSellCr: number | null;
  fiiNetCr: number | null;
  diiGrossBuyCr: number | null;
  diiGrossSellCr: number | null;
  diiNetCr: number | null;
  totalNetCr: number | null;
  source: string;
  sourceUrl: string;
  status: 'PROVISIONAL' | 'FINAL' | 'UNAVAILABLE';
  fetchedAt: string;
}

export interface FiiDiiSourceHealth {
  name: string;
  url: string;
  status: 'AVAILABLE' | 'BLOCKED' | 'TIMEOUT' | 'EMPTY' | 'HTML_ONLY';
  httpStatus: number | null;
  reason?: string;
  lastCheckedAt: string;
}

export interface FiiDiiBundle {
  fetchedAt: string;
  unit: 'INR Crore';
  latest: FiiDiiFlowRecord | null;
  history: FiiDiiFlowRecord[];
  isStaleRetained: boolean;
  staleNote: string | null;
  derivativesOiNote: string;
  sources: FiiDiiSourceHealth[];
}

export interface StrategyCapitalAccount {
  ownerId: string;
  strategyId: string;
  strategyName: string;
  initialCapital: number;
  availableBalance: number;
  committedCapital: number;
  realizedPnl: number;
  unrealizedPnl: number;
  equity: number;
  peakEquity: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  exposurePct: number;
  openLots: number;
  totalTrades: number;
  wins: number;
  isBankrupt: boolean;
  bankruptAt: string | null;
  bankruptcyThreshold: number;
  initializedAt: string;
  updatedAt: string;
}

export type AutoTradeAuthorityMode = 'INDEPENDENT_STRATEGY' | 'AI_COUNCIL';

export interface AutoTradeSystemConfig {
  ownerId: string;
  authorityMode: AutoTradeAuthorityMode;
  selectedStrategyId: string;
  instrumentScope: InstrumentSymbol | 'BOTH';
  lotsPerTrade: number;
  maxConcurrentLotsPerStrategy: number;
  autoStartEnabled: boolean;
  capitalInitializedOnce: boolean;
  initializedAt: string;
  updatedAt: string;
}

export interface IndividualStrategyRecommendation {
  strategyId: string;
  strategyName: string;
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  generatedAt: string;
  direction: 'BULLISH' | 'BEARISH' | 'NO_TRADE';
  optionType: 'CE' | 'PE' | 'NONE';
  strike: number | null;
  expiry: string | null;
  recommendedContract: string;
  entryPrice: number | null;
  entryConditions: string[];
  stopLoss: number | null;
  targetPrice: number | null;
  rewardToRisk: number | null;
  suggestedQuantity: number;
  suggestedLots: number;
  lotSize: number;
  strategyCapitalBalance: number;
  technicalIndicators: Record<string, string | number | null>;
  marketRegime: string;
  supportingEvidence: string[];
  rejectionReasons: string[];
  advisoryNotice: string;
}
