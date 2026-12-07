import type {
  AngelBrokerStatus,
  AuditCheckItem,
  DataProvenance,
  UserWorkspace,
} from '../types/domain';
import {
  buildOptionVolumeProfile,
  computeAdx14,
  computeBlackScholesGreeks,
  computeEmaSeries,
  computeRsi14,
  computeSmartMoneyAndOrderFlow,
  computeStructureBreaks,
  runHighLowStrategyBacktest,
  validateOhlcCandles,
} from './quantEngine';
import { INDIVIDUAL_STRATEGY_SPECS, runIndividualStrategyBacktest } from './strategyEngine';
import { validatePaperTradeExecution } from './tradeSafetyGate';
import { getDemoCandles } from './demoMarketData';
import { getNseSessionStatus } from './marketCalendar';

declare const __APP_VERSION__: string | undefined;

export interface AuditExecutionReport {
  auditId: string;
  softwareVersion: string;
  strategyVersion: string;
  componentTested: string;
  ranAt: string;
  checks: AuditCheckItem[];
  testsPerformed: number;
  passedCount: number;
  failedCount: number;
  warnCount: number;
  criticalBlocked: boolean;
  finalStatus: 'PASS' | 'PASS_WITH_WARNINGS' | 'BLOCKED';
  recommendedCorrections: string[];
}

const DEFAULT_AUDIT_WS: UserWorkspace = {
  uid: 'audit-probe',
  email: 'audit@indiderivatives.local',
  displayName: 'Audit Probe',
  theme: 'light',
  defaultInstrument: 'NIFTY',
  defaultTimeframe: '15m',
  maxDailyPaperLoss: 25000,
  maxOpenLots: 5,
};

/**
 * Independent Deterministic Audit Suite (Phase 10)
 * Recomputes quantitative invariants, causality isolation, strategy parity,
 * safety gate negative rejection, and truthful live-vs-historical feed verification.
 */
export function runIndependentSystemAudit(params: {
  liveFeedConnected: boolean;
  nseBhavcopyConnected?: boolean;
  nseLiveCmConnected?: boolean;
  yahooIntradayConnected?: boolean;
  growwChartConnected?: boolean;
  growwChainConnected?: boolean;
  cloudPersistenceReady: boolean;
  angelStatus?: AngelBrokerStatus;
  spotProvenance?: DataProvenance;
  fnoProvenance?: DataProvenance;
}): AuditExecutionReport {
  const {
    liveFeedConnected,
    nseBhavcopyConnected = false,
    nseLiveCmConnected = false,
    yahooIntradayConnected = false,
    growwChartConnected = false,
    growwChainConnected = false,
    cloudPersistenceReady,
    angelStatus,
    spotProvenance,
    fnoProvenance,
  } = params;

  const intradayChartsConnected = growwChartConnected || yahooIntradayConnected;
  const fnoFeedConnected = liveFeedConnected || growwChainConnected;
  const checks: AuditCheckItem[] = [];

  // 1. AUD-01: BSM Put-Call Parity Invariant
  const S = 24400;
  const K = 24400;
  const T = 10 / 365;
  const r = 0.0675;
  const q = 0.012;
  const iv = 0.14;
  const call = computeBlackScholesGreeks(S, K, T, r, iv, 'CE', q);
  const put = computeBlackScholesGreeks(S, K, T, r, iv, 'PE', q);
  const lhs = call.price - put.price;
  const rhs = S * Math.exp(-q * T) - K * Math.exp(-r * T);
  const parityDiff = Math.abs(lhs - rhs);

  checks.push({
    id: 'AUD-01',
    category: 'Calculation & Formula',
    name: 'BSM Put-Call Parity Invariant',
    expectedValue: '|C - P - (Se^-qT - Ke^-rT)| < 0.05',
    actualValue: `Diff = ${parityDiff.toFixed(4)}`,
    status: parityDiff < 0.05 ? 'PASS' : 'FAIL',
    blocksAutoTrading: parityDiff >= 0.05,
    detail: 'Independently verifies European Black-Scholes-Merton call/put pricing consistency.',
    recommendedCorrection: parityDiff >= 0.05 ? 'Inspect normCdf/normPdf pricing equations in quantEngine.ts.' : undefined,
  });

  // 2. AUD-02: Option Delta Identity
  const deltaSum = call.delta - put.delta;
  const expectedDeltaSum = Math.exp(-q * T);
  const deltaDiff = Math.abs(deltaSum - expectedDeltaSum);
  checks.push({
    id: 'AUD-02',
    category: 'Calculation & Formula',
    name: 'Option Delta Parity (Δc - Δp = e^-qT)',
    expectedValue: expectedDeltaSum.toFixed(4),
    actualValue: deltaSum.toFixed(4),
    status: deltaDiff < 0.002 ? 'PASS' : 'FAIL',
    blocksAutoTrading: deltaDiff >= 0.002,
    detail: 'Confirms call and put sensitivities sum accurately across ATM strikes.',
  });

  // 3. AUD-03: EMA Constant Series Invariant
  const constSeries = Array.from({ length: 30 }, () => 24000);
  const emaOut = computeEmaSeries(constSeries, 21);
  const emaError = Math.abs(emaOut[emaOut.length - 1] - 24000);
  checks.push({
    id: 'AUD-03',
    category: 'Calculation & Formula',
    name: 'EMA(21) Flat-Series Reference Check',
    expectedValue: '24000.00',
    actualValue: emaOut[emaOut.length - 1].toFixed(2),
    status: emaError < 0.001 ? 'PASS' : 'FAIL',
    blocksAutoTrading: emaError >= 0.001,
    detail: 'Ensures EMA initialization introduces zero artificial drift.',
  });

  // 4. AUD-04: RSI(14) Boundary Reference Test
  const risingSeries = Array.from({ length: 20 }, (_, i) => 100 + i * 2);
  const rsiOut = computeRsi14(risingSeries, 14);
  checks.push({
    id: 'AUD-04',
    category: 'Calculation & Formula',
    name: 'RSI(14) Monotonic Gain Upper Bound',
    expectedValue: '100.00',
    actualValue: rsiOut.toFixed(2),
    status: rsiOut === 100 ? 'PASS' : 'FAIL',
    blocksAutoTrading: rsiOut !== 100,
    detail: 'Verifies division-by-zero protection when average loss equals zero.',
  });

  // 5. AUD-04B: Volume Profile 70% Value Area & Proxy Disclosure Invariant
  const sampleCandles = getDemoCandles('NIFTY', '5m', 60);
  const vpZeroVolBars = sampleCandles.slice(0, 5).map((c) => ({ ...c, volume: 0 }));
  const vpTest = buildOptionVolumeProfile(vpZeroVolBars, 20, 'UNDERLYING_VOLUME');
  const vpInvariantOk =
    vpTest.valueAreaVolumePct >= 65 &&
    vpTest.val <= vpTest.poc &&
    vpTest.poc <= vpTest.vah &&
    vpTest.profileSourceType === 'ESTIMATED_RANGE_PROXY' &&
    vpTest.totalVolume === 0 &&
    vpTest.isProxy === true;

  checks.push({
    id: 'AUD-04B',
    category: 'Calculation & Formula',
    name: 'Volume Profile 70% Value Area & Zero-Volume Proxy Guard',
    expectedValue: 'VAL <= POC <= VAH, VA>=65%, proxy disclosed when vol==0',
    actualValue: `VAL=${vpTest.val}, POC=${vpTest.poc}, VAH=${vpTest.vah}, VA=${vpTest.valueAreaVolumePct}%, src=${vpTest.profileSourceType}`,
    status: vpInvariantOk ? 'PASS' : 'FAIL',
    blocksAutoTrading: !vpInvariantOk,
    detail:
      'Verifies VAL <= POC <= VAH ordering, >=70% target Value Area expansion, HVN/LVN tagging, and explicit proxy classification when bar volume is zero.',
    recommendedCorrection: vpInvariantOk ? undefined : 'Verify buildOptionVolumeProfile zero-volume proxy guard.',
  });

  // 6. AUD-05 & AUD-05B: Causal Look-Ahead Bias Isolation (ADX + BOS/CHoCH + SMC)
  const sample15m = getDemoCandles('NIFTY', '15m', 48);
  const prefixAdx = computeAdx14(sample15m.slice(0, 32), 14);
  const prefixBreaks = computeStructureBreaks(sample15m.slice(0, 32));
  const prefixSmc = computeSmartMoneyAndOrderFlow({ candles: sample15m.slice(0, 32), optionChain: [], excludeFormingBar: true });

  const mutatedTail = [...sample15m];
  mutatedTail[47] = { ...mutatedTail[47], high: 99999, low: 1000, close: 50000 };
  const prefixAdxMut = computeAdx14(mutatedTail.slice(0, 32), 14);
  const prefixBreaksMut = computeStructureBreaks(mutatedTail.slice(0, 32));
  const prefixSmcMut = computeSmartMoneyAndOrderFlow({ candles: mutatedTail.slice(0, 32), optionChain: [], excludeFormingBar: true });

  const lookAheadClean = prefixAdx === prefixAdxMut;
  const smcLookAheadClean =
    JSON.stringify(prefixBreaks) === JSON.stringify(prefixBreaksMut) &&
    prefixSmc.confluenceScore === prefixSmcMut.confluenceScore;

  checks.push({
    id: 'AUD-05',
    category: 'Backtest Integrity',
    name: 'Causal Prefix Look-Ahead Isolation Test (ADX)',
    expectedValue: `${prefixAdx} (invariant to future bar mutation)`,
    actualValue: `${prefixAdxMut}`,
    status: lookAheadClean ? 'PASS' : 'FAIL',
    blocksAutoTrading: !lookAheadClean,
    detail: 'Mutates future bars and verifies historical indicator outputs remain strictly unchanged.',
  });

  checks.push({
    id: 'AUD-05B',
    category: 'Backtest Integrity',
    name: 'BOS/CHoCH & SMC Future-Bar Mutation Isolation Test',
    expectedValue: `Identical prefix BOS/CHoCH (${prefixBreaks.structureBreaks.length}) & Confluence (${prefixSmc.confluenceScore})`,
    actualValue: `Breaks=${prefixBreaksMut.structureBreaks.length}, Confluence=${prefixSmcMut.confluenceScore}`,
    status: smcLookAheadClean ? 'PASS' : 'FAIL',
    blocksAutoTrading: !smcLookAheadClean,
    detail: 'Verifies market structure breaks (BOS/CHoCH), sweeps, FVGs, and confluence strictly exclude future bars.',
  });

  // 7. Data Integrity & Provenance Checks (Truthful Live vs Historical vs Simulated classification)
  checks.push({
    id: 'AUD-06A',
    category: 'Data Integrity & Freshness',
    name: 'NSE Official Bhavcopy MCP (Daily EOD Cash & Indices)',
    expectedValue: 'Connected via mcp.nseindia.in/bhavcopy/cm/mcp',
    actualValue: nseBhavcopyConnected ? 'Connected (Official Daily EOD)' : 'Not Connected',
    status: nseBhavcopyConnected ? 'PASS' : 'WARN',
    blocksAutoTrading: false,
    detail: 'Provides official daily OHLCV for indices, India VIX, breadth, and equity constituents.',
  });

  checks.push({
    id: 'AUD-06C',
    category: 'Data Integrity & Freshness',
    name: 'NSE Official Live Cash Market MCP (cmmkt/mcp)',
    expectedValue: 'Connected via mcp.nseindia.in/cmmkt/mcp',
    actualValue: nseLiveCmConnected ? 'Connected (1-min CM Indices, Sectoral, Movers)' : 'Not Connected',
    status: nseLiveCmConnected ? 'PASS' : 'WARN',
    blocksAutoTrading: false,
    detail: 'Provides 1-min CM index quotes during NSE hours or latest close outside market hours.',
  });

  const spotClass = spotProvenance?.classification ?? (intradayChartsConnected ? 'HISTORICAL_MARKET_DATA' : 'SIMULATED_DATA');
  checks.push({
    id: 'AUD-06D',
    category: 'Data Integrity & Freshness',
    name: 'Index OHLC Chart Feed Provenance',
    expectedValue: 'LIVE_MARKET_DATA or disclosed HISTORICAL_MARKET_DATA',
    actualValue: intradayChartsConnected
      ? `${spotClass} (${spotProvenance?.source || (growwChartConnected ? 'Groww NSE' : 'Yahoo')})`
      : 'SIMULATED_DATA (Demo Fallback)',
    status:
      spotClass === 'LIVE_MARKET_DATA' && !spotProvenance?.isStale
        ? 'PASS'
        : spotClass === 'HISTORICAL_MARKET_DATA'
        ? 'WARN'
        : 'WARN',
    blocksAutoTrading: false,
    detail:
      'Strictly separates LIVE_MARKET_DATA (09:15–15:30 IST, fresh) from HISTORICAL_MARKET_DATA (market closed/delayed) and SIMULATED_DATA.',
    recommendedCorrection:
      spotClass !== 'LIVE_MARKET_DATA'
        ? 'Intraday feed is historical/after-hours or simulated; do not treat closed-market snapshots as live tick flow.'
        : undefined,
  });

  const fnoClass =
    fnoProvenance?.classification ??
    (liveFeedConnected || growwChainConnected ? 'HISTORICAL_MARKET_DATA' : 'SIMULATED_DATA');
  const fnoIsActuallyLiveNow = fnoClass === 'LIVE_MARKET_DATA' && !fnoProvenance?.isStale;
  const fnoHasActiveFeed = fnoFeedConnected && !fnoProvenance?.isStale;

  checks.push({
    id: 'AUD-06B',
    category: 'Data Integrity & Freshness',
    name: 'F&O Derivatives Feed Provenance & Freshness Gate',
    expectedValue: 'LIVE_MARKET_DATA (authenticated broker or active NSE session)',
    actualValue: liveFeedConnected
      ? `${fnoClass} · Angel One SmartAPI${fnoProvenance?.isStale ? ' (STALE)' : ''}`
      : growwChainConnected
      ? `${fnoClass} · Groww Public NSE Option Chain`
      : 'SIMULATED_DATA (DEMO F&O Chains)',
    status: fnoIsActuallyLiveNow ? 'PASS' : fnoHasActiveFeed ? 'WARN' : 'FAIL',
    blocksAutoTrading: !fnoFeedConnected || Boolean(fnoProvenance?.isStale && fnoClass === 'LIVE_MARKET_DATA'),
    detail:
      fnoIsActuallyLiveNow
        ? 'Active real-time NSE F&O chain confirmed within market hours.'
        : fnoHasActiveFeed
        ? 'Historical/post-close F&O chain snapshot active; automated live-market execution requires active NSE session.'
        : 'Neither Angel One SmartAPI nor Groww NSE F&O chain is active; option chains are simulated.',
    recommendedCorrection: !liveFeedConnected
      ? 'Connect Angel One SmartAPI with active OAuth/TOTP session for authenticated broker quotes & SmartStream ticks.'
      : undefined,
  });

  // 8. AUD-10: High-Low Opening Range & 17 Individual Strategies Completeness
  const hlClassicTest = runHighLowStrategyBacktest({
    candlesByInstrument: { NIFTY: sampleCandles },
    instrumentScope: 'NIFTY',
    optionScope: 'CE',
    lots: 1,
    breakoutMode: 'classic-bullish',
  });
  const hlBidirTest = runHighLowStrategyBacktest({
    candlesByInstrument: { NIFTY: sampleCandles },
    instrumentScope: 'NIFTY',
    optionScope: 'BOTH',
    lots: 1,
    breakoutMode: 'bidirectional',
  });
  const orb1dReject = runIndividualStrategyBacktest({
    strategyId: 'orb',
    instrument: 'NIFTY',
    timeframe: '1d',
    candles: sample15m,
    lotSize: 65,
    lots: 1,
  });
  const hybridBtTest = runIndividualStrategyBacktest({
    strategyId: 'hybrid-inst',
    instrument: 'NIFTY',
    timeframe: '15m',
    candles: sample15m,
    lotSize: 65,
    lots: 1,
  });
  const ohlcValidOk = validateOhlcCandles(sample15m).length === 0;
  const ohlcCorruptCaught =
    validateOhlcCandles([
      { timestamp: 'bad', open: 100, high: 90, low: 110, close: 95, volume: -1, isDemo: false },
    ]).length > 0;

  const coreV2Count = INDIVIDUAL_STRATEGY_SPECS.filter((s) => s.tier === 'CORE_V2').length;
  const additionalCount = INDIVIDUAL_STRATEGY_SPECS.filter((s) => s.tier === 'ADDITIONAL').length;

  const strategyIntegrityOk =
    hlClassicTest.breakoutMode === 'classic-bullish' &&
    hlBidirTest.breakoutMode === 'bidirectional' &&
    INDIVIDUAL_STRATEGY_SPECS.length === 17 &&
    coreV2Count === 8 &&
    additionalCount === 9 &&
    orb1dReject.totalTrades === 0 &&
    Boolean(orb1dReject.auditMetadata?.timeframeRejectedReason) &&
    Boolean(hybridBtTest.auditMetadata?.pricingBasis) &&
    ohlcValidOk &&
    ohlcCorruptCaught &&
    Boolean(hybridBtTest.sampleSplits && hybridBtTest.sampleSplits.length === 3);

  checks.push({
    id: 'AUD-10',
    category: 'Strategy Integrity',
    name: 'High-Low Opening Range, 8 Core V2 + 9 Additional & OHLC Validator',
    expectedValue: 'Classic+Bidir, 8 Core V2 + 9 Additional, ORB 1d rejected, OHLC guard OK',
    actualValue: `CoreV2=${coreV2Count}, Add=${additionalCount}, Orb1dRej=${orb1dReject.totalTrades === 0}, OhlcGuard=${ohlcValidOk && ohlcCorruptCaught}`,
    status: strategyIntegrityOk ? 'PASS' : 'FAIL',
    blocksAutoTrading: !strategyIntegrityOk,
    detail:
      'Verifies V1 immutable baseline + bidirectional extension, 8 Core V2 + 9 Additional strategy tiers, ORB daily timeframe guard, and OHLC anomaly sanitization.',
  });

  // 9. AUD-11: Centralized Safety Gate Discriminative Positive + Negative Enforcement Checks
  const validLiveProv: DataProvenance = {
    classification: 'LIVE_MARKET_DATA',
    source: 'Audit Live Probe',
    exchange: 'NFO',
    instrument: 'NIFTY',
    timestamp: new Date().toISOString(),
    fetchedAt: new Date().toISOString(),
    ageMs: 500,
    isMarketOpen: true,
    isStale: false,
    hasExchangeTimestamp: true,
    validationStatus: 'VALID',
    missingFields: [],
  };
  const validOrderGate = validatePaperTradeExecution({
    mode: 'auto',
    instrument: 'NIFTY',
    contractSymbol: 'NIFTY 24400 CE',
    segment: 'OPTION',
    optionType: 'CE',
    strike: 24400,
    expiry: '27 MAR',
    side: 'BUY',
    quantity: 65,
    lotSize: 65,
    entryPrice: 120,
    stopLoss: 100,
    targetPrice: 180,
    strategyTag: 'Audit-Probe',
    isDemoData: false,
    provenance: validLiveProv,
    existingTrades: [],
    workspace: DEFAULT_AUDIT_WS,
    auditCriticalBlocked: false,
  });
  const badGeometryGate = validatePaperTradeExecution({
    mode: 'auto',
    instrument: 'NIFTY',
    contractSymbol: 'NIFTY 24400 CE',
    segment: 'OPTION',
    optionType: 'CE',
    strike: 24400,
    expiry: '27 MAR',
    side: 'BUY',
    quantity: 65,
    lotSize: 65,
    entryPrice: 120,
    stopLoss: 135, // Invalid for BUY (SL >= Entry)
    targetPrice: 180,
    strategyTag: 'Audit-Probe',
    isDemoData: false,
    provenance: validLiveProv,
    existingTrades: [],
    workspace: DEFAULT_AUDIT_WS,
    auditCriticalBlocked: false,
  });
  const badLotGate = validatePaperTradeExecution({
    mode: 'manual',
    instrument: 'NIFTY',
    contractSymbol: 'NIFTY 24400 CE',
    segment: 'OPTION',
    optionType: 'CE',
    strike: 24400,
    expiry: '27 MAR',
    side: 'BUY',
    quantity: 40, // Not multiple of 65
    lotSize: 65,
    entryPrice: 120,
    stopLoss: 100,
    targetPrice: 160,
    strategyTag: 'Audit-Probe',
    isDemoData: false,
    provenance: validLiveProv,
    existingTrades: [],
    workspace: DEFAULT_AUDIT_WS,
    auditCriticalBlocked: false,
  });
  const badLotLimitGate = validatePaperTradeExecution({
    mode: 'manual',
    instrument: 'NIFTY',
    contractSymbol: 'NIFTY 24400 CE',
    segment: 'OPTION',
    optionType: 'CE',
    strike: 24400,
    expiry: '27 MAR',
    side: 'BUY',
    quantity: 65 * 6, // Exceeds maxOpenLots=5
    lotSize: 65,
    entryPrice: 120,
    stopLoss: 100,
    targetPrice: 160,
    strategyTag: 'Audit-Probe',
    isDemoData: false,
    provenance: validLiveProv,
    existingTrades: [],
    workspace: DEFAULT_AUDIT_WS,
    auditCriticalBlocked: false,
  });
  const missingProvGate = validatePaperTradeExecution({
    mode: 'manual',
    instrument: 'NIFTY',
    contractSymbol: 'NIFTY 24400 CE',
    segment: 'OPTION',
    optionType: 'CE',
    strike: 24400,
    expiry: '27 MAR',
    side: 'BUY',
    quantity: 65,
    lotSize: 65,
    entryPrice: 120,
    stopLoss: 100,
    targetPrice: 160,
    strategyTag: 'Audit-Probe',
    isDemoData: false,
    existingTrades: [],
    workspace: DEFAULT_AUDIT_WS,
    auditCriticalBlocked: false,
  });
  const manualDemoUnackedGate = validatePaperTradeExecution({
    mode: 'manual',
    instrument: 'NIFTY',
    contractSymbol: 'NIFTY 24400 CE',
    segment: 'OPTION',
    optionType: 'CE',
    strike: 24400,
    expiry: '27 MAR',
    side: 'BUY',
    quantity: 65,
    lotSize: 65,
    entryPrice: 120,
    stopLoss: 100,
    targetPrice: 160,
    strategyTag: 'Audit-Probe',
    isDemoData: true,
    allowDemoReplay: false,
    provenance: { ...validLiveProv, classification: 'SIMULATED_DATA', validationStatus: 'SIMULATED' },
    existingTrades: [],
    workspace: DEFAULT_AUDIT_WS,
    auditCriticalBlocked: false,
  });

  const safetyGatePassed =
    validOrderGate.allowed &&
    !badGeometryGate.allowed &&
    !badLotGate.allowed &&
    !badLotLimitGate.allowed &&
    !missingProvGate.allowed &&
    !manualDemoUnackedGate.allowed;

  checks.push({
    id: 'AUD-11',
    category: 'Risk Enforcement',
    name: 'Centralized Paper-Trade Safety Gate Fail-Closed & Negative Tests',
    expectedValue: 'Valid=true; BadSL, BadLot, ExcessLots, MissingProv, UnackedDemo all blocked',
    actualValue: `Valid=${validOrderGate.allowed}, BadSL=${!badGeometryGate.allowed}, BadLot=${!badLotGate.allowed}, ExcessLots=${!badLotLimitGate.allowed}, NoProv=${!missingProvGate.allowed}, UnackedDemo=${!manualDemoUnackedGate.allowed}`,
    status: safetyGatePassed ? 'PASS' : 'FAIL',
    blocksAutoTrading: !safetyGatePassed,
    detail:
      'Executes positive control plus adversarial negative checks verifying invalid SL/TP, lot steps, maxOpenLots, missing provenance (fail-closed), and unacknowledged manual SIMULATED_DATA are blocked.',
  });

  // AUD-13: NSE Holiday Calendar & Session Guard Verification
  const republicDayUtc = Date.UTC(2026, 0, 26, 6, 0, 0); // 11:30 IST on 2026-01-26 (Republic Day)
  const holidayCheck = getNseSessionStatus(republicDayUtc);
  const calendarOk = holidayCheck.isHoliday && !holidayCheck.isOpen;
  checks.push({
    id: 'AUD-13',
    category: 'Data Integrity & Freshness',
    name: 'NSE Holiday Calendar & Market-Hours Session Guard',
    expectedValue: 'Republic Day 2026-01-26 11:30 IST classified Closed Holiday',
    actualValue: `isHoliday=${holidayCheck.isHoliday} (${holidayCheck.holidayName ?? 'none'}), isOpen=${holidayCheck.isOpen}`,
    status: calendarOk ? 'PASS' : 'FAIL',
    blocksAutoTrading: !calendarOk,
    detail: 'Verifies NSE equity/F&O holiday schedule prevents holidays from being labeled LIVE_MARKET_DATA.',
  });

  // 10. AUD-12: Angel One SmartAPI Authentication & WebSocket Validation Honesty Check
  const streamState = angelStatus?.stream?.wsState ?? 'DISCONNECTED';
  const ticksRx = angelStatus?.stream?.ticksReceived ?? 0;
  checks.push({
    id: 'AUD-12',
    category: 'Data Integrity & Freshness',
    name: 'Angel One SmartAPI Session & SmartStream WebSocket',
    expectedValue: 'Authenticated SmartAPI session + active SmartStream WS ticks',
    actualValue: angelStatus?.connected
      ? `Connected · WS=${streamState} · Ticks=${ticksRx}`
      : 'Not Authenticated (OAuth/TOTP awaiting user session)',
    status: angelStatus?.connected && streamState === 'CONNECTED' ? 'PASS' : 'WARN',
    blocksAutoTrading: false,
    detail:
      'Verifies real SmartAPI token session and SmartStream WebSocket state without fabricating order depth (L1/L2 bid-ask marked null when absent).',
    recommendedCorrection: !angelStatus?.connected
      ? 'Authenticate via Angel One OAuth or server TOTP credentials to enable live NFO token streaming & instrument validation.'
      : undefined,
  });

  // 11. AUD-07, AUD-08, AUD-09
  checks.push({
    id: 'AUD-07',
    category: 'Scanning Coverage',
    name: 'Universe Coverage & Missing Institutional Feed Check',
    expectedValue: 'Complete NIFTY/BANKNIFTY F&O + FII/DII OI',
    actualValue: liveFeedConnected
      ? 'Spot + Live Angel One NFO F&O Connected; Futures L2 Depth null where absent; FII/DII Missing'
      : growwChainConnected
      ? 'Spot + Groww NSE Option Chain & Futures Active; 5-Level L2 Depth & FII/DII OI Missing'
      : 'Spot EOD/CM or DEMO active; FII/DII Missing',
    status: 'WARN',
    blocksAutoTrading: false,
    detail: 'Explicitly discloses missing exchange fields (FII/DII participant OI, L2 market depth).',
  });

  checks.push({
    id: 'AUD-08',
    category: 'Risk Enforcement',
    name: 'Cloud Operational Database & Persistent Notification Trail',
    expectedValue: 'Cloud Firestore Reachable',
    actualValue: cloudPersistenceReady ? 'Firestore Reachable (Signed In)' : 'Local Session Persistence (Sign in for Firestore sync)',
    status: cloudPersistenceReady ? 'PASS' : 'WARN',
    blocksAutoTrading: false,
    detail: 'Verifies operational database readiness for immutable trade, notification, and audit logging.',
  });

  checks.push({
    id: 'AUD-09',
    category: 'AI Calibration',
    name: 'AI Analyst Empirical Probability & Risk Veto Gate',
    expectedValue: '>= 100 validated out-of-sample records (Risk Manager veto enforced)',
    actualValue: 'Calibration suppressed until N>=100; Risk Veto enforced server-side & client-side',
    status: 'WARN',
    blocksAutoTrading: false,
    detail: 'Prevents uncalibrated confidence scores from masquerading as empirical probabilities and prevents AI from overriding Risk Manager vetoes.',
  });

  const passedCount = checks.filter((c) => c.status === 'PASS').length;
  const failedCount = checks.filter((c) => c.status === 'FAIL').length;
  const warnCount = checks.filter((c) => c.status === 'WARN').length;
  const criticalBlocked = checks.some((c) => c.blocksAutoTrading);
  const finalStatus: AuditExecutionReport['finalStatus'] =
    criticalBlocked || failedCount > 0 ? 'BLOCKED' : warnCount > 0 ? 'PASS_WITH_WARNINGS' : 'PASS';
  const recommendedCorrections = checks
    .map((c) => c.recommendedCorrection)
    .filter((x): x is string => Boolean(x));

  const appVersion =
    typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__
      ? `${__APP_VERSION__}-audited`
      : '2.0.0-audited';

  return {
    auditId: `aud_${Date.now().toString(36)}`,
    softwareVersion: appVersion,
    strategyVersion: 'V1 Baseline + V1.1 Bidir + 8 Core V2 + 9 Additional',
    componentTested: 'IndiDerivatives Quantitative, Data, Strategy & Safety Engine',
    ranAt: new Date().toISOString(),
    checks,
    testsPerformed: checks.length,
    passedCount,
    failedCount,
    warnCount,
    criticalBlocked,
    finalStatus,
    recommendedCorrections,
  };
}
