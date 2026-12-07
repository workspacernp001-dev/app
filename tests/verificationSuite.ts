import assert from 'node:assert/strict';
import {
  buildOptionVolumeProfile,
  buildSessionOptionCandles,
  calculateSimulatedCharges,
  computeAtmOptionRecommendation,
  computeBlackScholesGreeks,
  computeHighLowOptionSetup,
  computeQuantAssessment,
  computeSmartMoneyAndOrderFlow,
  computeStructureBreaks,
  computeVwap,
  getHistoricalNseLotSize,
  runHighLowStrategyBacktest,
  validateOhlcCandles,
} from '../src/lib/quantEngine';
import {
  INDIVIDUAL_STRATEGY_SPECS,
  PRIMARY_EIGHT_STRATEGIES,
  buildIndividualStrategyRecommendation,
  evaluateIndividualStrategySignal,
  runAngelFiveYearMultiContractBacktest,
  runIndividualStrategyBacktest,
  runUnifiedStrategyComparison,
} from '../src/lib/strategyEngine';
import { getNseSessionStatus } from '../src/lib/marketCalendar';
import { validatePaperTradeExecution } from '../src/lib/tradeSafetyGate';
import {
  COUNCIL_SEVEN_ROLES,
  buildDeterministicCouncilInputs,
  enforceCouncilSafetyInvariants,
} from '../src/lib/aiCouncilPipeline';
import { runIndependentSystemAudit } from '../src/lib/auditEngine';
import {
  getDemoCandles,
  getDemoFuturesContracts,
  getDemoOptionChain,
} from '../src/lib/demoMarketData';
import { normalizeEpochMs } from '../server/marketProvenance';
import {
  MANDATORY_NEWS_SOURCE_REGISTRY,
  buildAiCouncilNewsContext,
  classifyNewsMacroCategory,
} from '../server/newsMacroService';
import type {
  AngelFiveYearBacktestBundle,
  Candle,
  CouncilDeliberation,
  DataProvenance,
  PaperTrade,
  StrategyCapitalAccount,
  UserWorkspace,
} from '../src/types/domain';

let passed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

const sample5m = getDemoCandles('NIFTY', '5m', 75);
const sample15m = getDemoCandles('NIFTY', '15m', 75);
const sampleChain = getDemoOptionChain('NIFTY');
const sampleFutures = getDemoFuturesContracts('NIFTY');

const sampleWorkspace: UserWorkspace = {
  uid: 'verify-user',
  email: 'verify@indiderivatives.local',
  displayName: 'Verifier',
  theme: 'light',
  defaultInstrument: 'NIFTY',
  defaultTimeframe: '15m',
  maxDailyPaperLoss: 25000,
  maxOpenLots: 5,
};

const freshLiveProvenance: DataProvenance = {
  classification: 'LIVE_MARKET_DATA',
  source: 'Angel One SmartAPI',
  exchange: 'NSE',
  instrument: 'NIFTY',
  timestamp: new Date().toISOString(),
  fetchedAt: new Date().toISOString(),
  ageMs: 1200,
  isMarketOpen: true,
  isStale: false,
  validationStatus: 'VALID',
  missingFields: [],
};

// 1. Volume Profile invariants + HVN/LVN + zero-volume proxy guard
test('1. buildOptionVolumeProfile invariants & zero-volume proxy guard', () => {
  const realVolBars = sample5m.slice(0, 6);
  const vp = buildOptionVolumeProfile(realVolBars, 24, 'EXCHANGE_OPTION_VOLUME');
  assert.ok(vp.val <= vp.poc && vp.poc <= vp.vah, 'VAL <= POC <= VAH');
  assert.ok(vp.valueAreaVolumePct >= 65, 'Value Area covers >= 65% of volume');
  assert.ok(Array.isArray(vp.hvnLevels) && Array.isArray(vp.lvnLevels), 'HVN/LVN arrays present');
  assert.equal(vp.profileSourceType, 'EXCHANGE_OPTION_VOLUME');
  assert.equal(vp.isProxy, false);

  const bimodalBars = [
    { timestamp: '09:15', open: 100, high: 104, low: 98, close: 103, volume: 100000, isDemo: false },
    { timestamp: '09:20', open: 104, high: 120, low: 104, close: 118, volume: 1000, isDemo: false },
    { timestamp: '09:25', open: 119, high: 124, low: 117, close: 122, volume: 90000, isDemo: false },
  ];
  const bimodalVp = buildOptionVolumeProfile(bimodalBars, 20, 'EXCHANGE_OPTION_VOLUME');
  assert.ok(bimodalVp.bins.some((b) => b.isHvn) && (bimodalVp.hvnLevels?.length ?? 0) > 0, 'HVN tagged');
  assert.ok(bimodalVp.bins.some((b) => b.isLvn) && (bimodalVp.lvnLevels?.length ?? 0) > 0, 'LVN tagged');

  const zeroBars = realVolBars.map((b) => ({ ...b, volume: 0 }));
  const zeroVp = buildOptionVolumeProfile(zeroBars, 20, 'UNDERLYING_VOLUME');
  assert.equal(zeroVp.profileSourceType, 'ESTIMATED_RANGE_PROXY');
  assert.equal(zeroVp.isProxy, true);
  assert.equal(zeroVp.totalVolume, 0);
  assert.ok(zeroVp.val <= zeroVp.poc && zeroVp.poc <= zeroVp.vah);
});

// 2. BSM Put-Call parity & Delta parity
test('2. computeBlackScholesGreeks Put-Call & Delta parity', () => {
  const S = 24400;
  const K = 24400;
  const T = 10 / 365;
  const r = 0.0675;
  const q = 0.012;
  const iv = 0.145;
  const call = computeBlackScholesGreeks(S, K, T, r, iv, 'CE', q);
  const put = computeBlackScholesGreeks(S, K, T, r, iv, 'PE', q);
  const rhs = S * Math.exp(-q * T) - K * Math.exp(-r * T);
  assert.ok(Math.abs(call.price - put.price - rhs) < 0.05, 'Put-Call parity < 0.05');
  assert.ok(Math.abs(call.delta - put.delta - Math.exp(-q * T)) < 0.002, 'Delta parity < 0.002');
});

// 3. Causal prefix look-ahead isolation (BOS/CHoCH + SMC)
test('3. computeStructureBreaks & computeSmartMoneyAndOrderFlow zero look-ahead leak', () => {
  const origBreaks = computeStructureBreaks(sample15m.slice(0, 40));
  const origSmc = computeSmartMoneyAndOrderFlow({
    candles: sample15m.slice(0, 40),
    optionChain: sampleChain,
    excludeFormingBar: true,
  });

  const mutated = [...sample15m];
  mutated[60] = { ...mutated[60], high: 99999, low: 500, close: 48000 };
  const mutBreaks = computeStructureBreaks(mutated.slice(0, 40));
  const mutSmc = computeSmartMoneyAndOrderFlow({
    candles: mutated.slice(0, 40),
    optionChain: sampleChain,
    excludeFormingBar: true,
  });

  assert.deepEqual(origBreaks, mutBreaks, 'Structure breaks prefix unchanged');
  assert.equal(origSmc.confluenceScore, mutSmc.confluenceScore, 'SMC confluence prefix unchanged');
  assert.deepEqual(origSmc.fvgs, mutSmc.fvgs, 'FVGs prefix unchanged');
});

// 4. High-Low Opening Range Classic VAH vs Bidirectional isolation
test('4. High-Low Opening Range Classic VAH vs Bidirectional isolation', () => {
  const optBars = buildSessionOptionCandles({
    underlyingBars: sample5m.slice(0, 20),
    strike: 24300,
    optionType: 'CE',
    dteDays: 6,
    ivPct: 14,
  });

  const sClassic = computeHighLowOptionSetup({
    instrument: 'NIFTY',
    optionType: 'CE',
    strike: 24300,
    expiry: '10 DEC 2026',
    lotSize: 65,
    sessionLabel: 'Test Session',
    spotRangeBars: sample5m.slice(0, 20),
    optionCandles5m: optBars,
    isLiveOptionChain: false,
    isLiveOptionCandles: false,
    volumeSourceLabel: 'Test',
    breakoutMode: 'classic-bullish',
  });
  const sBidir = computeHighLowOptionSetup({
    instrument: 'NIFTY',
    optionType: 'CE',
    strike: 24300,
    expiry: '10 DEC 2026',
    lotSize: 65,
    sessionLabel: 'Test Session',
    spotRangeBars: sample5m.slice(0, 20),
    optionCandles5m: optBars,
    isLiveOptionChain: false,
    isLiveOptionCandles: false,
    volumeSourceLabel: 'Test',
    breakoutMode: 'bidirectional',
  });
  assert.equal(sClassic.breakoutMode, 'classic-bullish');
  assert.equal(sBidir.breakoutMode, 'bidirectional');

  const bearOptBars = [
    { timestamp: '09:15', open: 150, high: 155, low: 145, close: 150, volume: 10000, isDemo: false },
    { timestamp: '09:20', open: 150, high: 154, low: 146, close: 151, volume: 12000, isDemo: false },
    { timestamp: '09:25', open: 151, high: 155, low: 145, close: 149, volume: 15000, isDemo: false },
    { timestamp: '09:30', open: 148, high: 149, low: 132, close: 134, volume: 18000, isDemo: false },
    { timestamp: '09:35', open: 134, high: 148, low: 130, close: 131, volume: 16000, isDemo: false },
  ];
  const classicBear = computeHighLowOptionSetup({
    instrument: 'NIFTY',
    optionType: 'CE',
    strike: 24300,
    expiry: '10 DEC 2026',
    lotSize: 65,
    sessionLabel: 'Bear Session',
    spotRangeBars: bearOptBars,
    optionCandles5m: bearOptBars,
    isLiveOptionChain: false,
    isLiveOptionCandles: true,
    volumeSourceLabel: 'Test',
    breakoutMode: 'classic-bullish',
  });
  const bidirBear = computeHighLowOptionSetup({
    instrument: 'NIFTY',
    optionType: 'CE',
    strike: 24300,
    expiry: '10 DEC 2026',
    lotSize: 65,
    sessionLabel: 'Bear Session',
    spotRangeBars: bearOptBars,
    optionCandles5m: bearOptBars,
    isLiveOptionChain: false,
    isLiveOptionCandles: true,
    volumeSourceLabel: 'Test',
    breakoutMode: 'bidirectional',
  });
  assert.notEqual(classicBear.stage, 'BEARISH_RETEST_REJECT_ENTRY');
  assert.equal(bidirBear.stage, 'BEARISH_RETEST_REJECT_ENTRY');

  const btClassic = runHighLowStrategyBacktest({
    candlesByInstrument: { NIFTY: sample5m },
    instrumentScope: 'NIFTY',
    optionScope: 'BOTH',
    lots: 1,
    breakoutMode: 'classic-bullish',
  });
  const btBidir = runHighLowStrategyBacktest({
    candlesByInstrument: { NIFTY: sample5m },
    instrumentScope: 'NIFTY',
    optionScope: 'BOTH',
    lots: 1,
    breakoutMode: 'bidirectional',
  });
  assert.equal(btClassic.breakoutMode, 'classic-bullish');
  assert.equal(btClassic.strategyName, 'High-Low Opening Range & 5m ATM Volume Profile');
  assert.equal(btBidir.breakoutMode, 'bidirectional');
  assert.equal(btClassic.sampleSplits?.length, 3);
  assert.equal(btBidir.sampleSplits?.length, 3);
});

// 5. All 17 Individual Strategies + ATM Option Evaluation + 3-way splits + 19-row comparison matrix
test('5. All 17 Individual Strategies + ATM option analysis + 19-row comparison matrix', () => {
  assert.equal(INDIVIDUAL_STRATEGY_SPECS.length, 17);
  for (const spec of INDIVIDUAL_STRATEGY_SPECS) {
    assert.equal(spec.implementationStatus, 'IMPLEMENTED');
    const sig = evaluateIndividualStrategySignal({
      strategyId: spec.id,
      instrument: 'NIFTY',
      timeframe: '15m',
      candles: sample15m,
      optionChain: sampleChain,
      isLiveOptions: false,
    });
    assert.equal(sig.strategyId, spec.id);
    assert.ok(sig.atmAnalysis, `${spec.id} includes mandatory atmAnalysis`);
    assert.ok(sig.atmAnalysis!.atmStrike > 0, `${spec.id} evaluates ATM strike`);
    assert.ok(sig.atmAnalysis!.ceIv > 0 && sig.atmAnalysis!.peIv > 0, `${spec.id} evaluates CE/PE IV`);
    const bt = runIndividualStrategyBacktest({
      strategyId: spec.id,
      instrument: 'NIFTY',
      timeframe: '15m',
      candles: sample15m,
      lotSize: 65,
      lots: 1,
    });
    assert.equal(bt.sampleSplits?.length, 3);
    assert.deepEqual(
      bt.sampleSplits?.map((s) => s.label),
      ['In-Sample', 'Validation', 'Out-of-Sample']
    );
  }

  const comparison = runUnifiedStrategyComparison({
    instrument: 'NIFTY',
    timeframe: '15m',
    candles: sample15m,
    lotSize: 65,
    lots: 1,
  });
  assert.equal(comparison.length, 19, '2 High-Low modes + 17 Individual comparison rows');
});

// 6. Paper-Trade Safety Gate allow & 8 negative blocks
test('6. validatePaperTradeExecution allows valid & rejects all 8 unsafe scenarios', () => {
  const baseOrder = {
    mode: 'auto' as const,
    instrument: 'NIFTY' as const,
    contractSymbol: 'NIFTY 10 DEC 24400 CE',
    segment: 'OPTION' as const,
    optionType: 'CE' as const,
    strike: 24400,
    expiry: '10 DEC 2026',
    side: 'BUY' as const,
    quantity: 65,
    lotSize: 65,
    entryPrice: 120,
    stopLoss: 100,
    targetPrice: 160,
    strategyTag: 'Verify-Gate',
    isDemoData: false,
    provenance: freshLiveProvenance,
    existingTrades: [] as PaperTrade[],
    workspace: sampleWorkspace,
    auditCriticalBlocked: false,
  };

  assert.equal(validatePaperTradeExecution(baseOrder).allowed, true, 'Valid order allowed');

  assert.equal(
    validatePaperTradeExecution({ ...baseOrder, side: 'BUY', stopLoss: 125 }).allowed,
    false,
    'Blocks BUY SL >= Entry'
  );
  assert.equal(
    validatePaperTradeExecution({
      ...baseOrder,
      side: 'SELL',
      entryPrice: 120,
      stopLoss: 110,
      targetPrice: 80,
    }).allowed,
    false,
    'Blocks SELL SL <= Entry'
  );
  assert.equal(
    validatePaperTradeExecution({ ...baseOrder, quantity: 40 }).allowed,
    false,
    'Blocks non-lot-multiple quantity'
  );
  assert.equal(
    validatePaperTradeExecution({ ...baseOrder, entryPrice: 120, stopLoss: 100, targetPrice: 130 }).allowed,
    false,
    'Blocks R:R < 1.0'
  );
  assert.equal(
    validatePaperTradeExecution({ ...baseOrder, quantity: 65 * 6 }).allowed,
    false,
    'Blocks maxOpenLots exceeded'
  );

  const losingTradeToday: PaperTrade = {
    id: 'loss-1',
    ownerId: 'verify-user',
    mode: 'manual',
    instrument: 'NIFTY',
    contractSymbol: 'NIFTY 24400 CE',
    segment: 'OPTION',
    optionType: 'CE',
    strike: 24400,
    expiry: '10 DEC 2026',
    side: 'BUY',
    quantity: 65,
    lotSize: 65,
    entryPrice: 500,
    exitPrice: 100,
    stopLoss: 100,
    targetPrice: 900,
    partialExitsCount: 0,
    status: 'CLOSED',
    grossPnl: -26000,
    transactionCosts: 100,
    netPnl: -26100,
    strategyTag: 'Test',
    notes: 'loss',
    isDemoData: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  assert.equal(
    validatePaperTradeExecution({ ...baseOrder, existingTrades: [losingTradeToday] }).allowed,
    false,
    'Blocks daily loss circuit breaker'
  );

  const duplicateOpenAuto: PaperTrade = {
    ...losingTradeToday,
    id: 'open-dup',
    mode: 'auto',
    contractSymbol: baseOrder.contractSymbol,
    status: 'OPEN',
    netPnl: 0,
  };
  assert.equal(
    validatePaperTradeExecution({ ...baseOrder, existingTrades: [duplicateOpenAuto] }).allowed,
    false,
    'Blocks duplicate open auto signal'
  );

  assert.equal(
    validatePaperTradeExecution({
      ...baseOrder,
      provenance: { ...freshLiveProvenance, isStale: true, ageMs: 240_000 },
    }).allowed,
    false,
    'Blocks stale LIVE_MARKET_DATA'
  );

  const missingProvOrder = { ...baseOrder } as Partial<typeof baseOrder>;
  delete missingProvOrder.provenance;
  assert.equal(
    validatePaperTradeExecution(missingProvOrder as typeof baseOrder).allowed,
    false,
    'Fail-closed when provenance is omitted'
  );

  assert.equal(
    validatePaperTradeExecution({
      ...baseOrder,
      mode: 'manual',
      isDemoData: true,
      allowDemoReplay: false,
      provenance: { ...freshLiveProvenance, classification: 'SIMULATED_DATA' },
    }).allowed,
    false,
    'Blocks manual execution on SIMULATED_DATA without allowDemoReplay acknowledgment'
  );

  assert.equal(
    validatePaperTradeExecution({ ...baseOrder, strike: 0 }).allowed,
    false,
    'Blocks OPTION order with non-positive strike'
  );

  assert.equal(
    validatePaperTradeExecution({
      ...baseOrder,
      openUnrealizedPnl: -26000,
    }).allowed,
    false,
    'Trips daily loss circuit breaker including unrealized MTM loss'
  );

  assert.equal(
    validatePaperTradeExecution({
      ...baseOrder,
      contractSymbol: 'NIFTY RENAMED 24400 CE',
      existingTrades: [{ ...duplicateOpenAuto, contractSymbol: 'NIFTY ORIGINAL 24400 CE' }],
    }).allowed,
    false,
    'Blocks composite-key duplicate even if contractSymbol text differs'
  );
});

// 7. AI Council 7 roles & deterministic Risk Veto enforcement
test('7. buildDeterministicCouncilInputs & enforceCouncilSafetyInvariants enforce Risk Veto', () => {
  assert.equal(COUNCIL_SEVEN_ROLES.length, 7);
  const assessment = computeQuantAssessment({
    instrument: 'NIFTY',
    timeframe: '15m',
    candles: sample15m,
    optionChain: sampleChain,
    futuresBasisPct: 0.43,
    isDemoData: true,
  });
  const smc = computeSmartMoneyAndOrderFlow({
    candles: sample15m,
    frontFuture: sampleFutures[0],
    optionChain: sampleChain,
    excludeFormingBar: true,
  });
  const atmRec = computeAtmOptionRecommendation({
    instrument: 'NIFTY',
    timeframe: '15m',
    spotPrice: 24380,
    expiry: '10 DEC 2026',
    dte: 6,
    lotSize: 65,
    optionChain: sampleChain,
    indicators: assessment.indicators,
    smc,
    isLiveOptions: false,
  });

  const ctx = buildDeterministicCouncilInputs({
    instrument: 'NIFTY',
    timeframe: '15m',
    spotPrice: 24380,
    vixValue: 13.84,
    candles: sample15m,
    optionChain: sampleChain,
    futures: sampleFutures,
    assessment,
    smc,
    atmRec,
    provenance: { ...freshLiveProvenance, classification: 'SIMULATED_DATA' },
    isLiveOptions: false,
    auditCriticalBlocked: false,
    existingTrades: [],
    workspace: sampleWorkspace,
  });

  assert.equal(ctx.riskVetoApplied, true);
  assert.ok(ctx.riskVetoReasons.length >= 1);
  assert.equal(ctx.candidateRankings.length, 17);

  const mockAiOutput: CouncilDeliberation = {
    generatedAt: new Date().toISOString(),
    model: 'test-double',
    instrument: 'NIFTY',
    timeframe: '15m',
    result: {
      finalVerdict: 'BULLISH RESEARCH BIAS',
      directionalScore: 80,
      strategyQualityScore: 80,
      executionQualityScore: 80,
      calibratedProbabilityNote: 'Uncalibrated',
      dataQualityCaveat: 'Test',
      chairmanSynthesis: 'Bullish',
      keyDisagreements: [],
      missingDataFlags: [],
      analysts: [],
      selectedStrategyId: 'trend-following',
    },
  };

  const enforced = enforceCouncilSafetyInvariants(mockAiOutput, ctx);
  assert.equal(enforced.result.finalVerdict, 'WAIT / NO TRADE');
  assert.equal(enforced.result.selectedStrategyId, 'WAIT / NO TRADE');
  assert.equal(enforced.result.riskVetoApplied, true);

  const allowedCtx = buildDeterministicCouncilInputs({
    instrument: 'NIFTY',
    timeframe: '15m',
    spotPrice: 24380,
    vixValue: 13.84,
    candles: sample15m,
    optionChain: sampleChain.map((r) => ({
      ...r,
      ce: { ...r.ce, spreadPct: null, bid: null, ask: null },
      pe: { ...r.pe, spreadPct: null, bid: null, ask: null },
    })),
    futures: sampleFutures.map((f) => ({ ...f, futuresPrice: null, oiChange: null, oiChangePct: null })),
    assessment,
    smc,
    atmRec,
    provenance: { ...freshLiveProvenance, classification: 'HISTORICAL_MARKET_DATA', isMarketOpen: false },
    isLiveOptions: true,
    auditCriticalBlocked: false,
    existingTrades: [],
    workspace: sampleWorkspace,
  });
  assert.equal(allowedCtx.riskVetoApplied, false);
  const clamped = enforceCouncilSafetyInvariants(
    {
      ...mockAiOutput,
      result: {
        ...mockAiOutput.result,
        directionalScore: 150,
        strategyQualityScore: Number.NaN,
        executionQualityScore: -20,
        selectedStrategyId: 'non-existent-strategy',
      },
    },
    allowedCtx
  );
  assert.equal(clamped.result.directionalScore, 100, 'Clamps directionalScore > 100');
  assert.equal(clamped.result.strategyQualityScore, 0, 'Clamps NaN strategyQualityScore to 0');
  assert.equal(clamped.result.executionQualityScore, 0, 'Clamps negative executionQualityScore to 0');
  assert.equal(
    clamped.result.selectedStrategyId,
    allowedCtx.recommendedStrategyId,
    'Replaces unknown selectedStrategyId with deterministic top candidate'
  );
});

// 8. Independent Audit Suite core assertions
test('8. runIndependentSystemAudit passes core math, causality, strategy & safety gate checks', () => {
  const report = runIndependentSystemAudit({
    liveFeedConnected: false,
    cloudPersistenceReady: false,
    spotProvenance: { ...freshLiveProvenance, classification: 'HISTORICAL_MARKET_DATA' },
  });

  const requiredPassingIds = [
    'AUD-01',
    'AUD-02',
    'AUD-03',
    'AUD-04',
    'AUD-04B',
    'AUD-05',
    'AUD-05B',
    'AUD-10',
    'AUD-11',
  ];
  for (const id of requiredPassingIds) {
    const chk = report.checks.find((c) => c.id === id);
    assert.ok(chk, `Audit check ${id} exists`);
    assert.equal(chk.status, 'PASS', `Audit check ${id} PASS (actual: ${chk.status} - ${chk.actualValue})`);
  }
});

// 9. 5-Year Angel One Multi-Contract NIFTY + BANKNIFTY Backtester
test('9. runAngelFiveYearMultiContractBacktest evaluates 8 option contract buckets cleanly', () => {
  const makeSyntheticDaily = (baseSpot: number, count: number): Candle[] => {
    const out: Candle[] = [];
    let px = baseSpot;
    const startMs = Date.UTC(2021, 11, 1);
    for (let i = 0; i < count; i++) {
      const wave = Math.sin(i * 0.14) * (baseSpot * 0.008) + (baseSpot * 0.00025);
      const open = px;
      const close = Math.max(baseSpot * 0.6, open + wave);
      const high = Math.max(open, close) * 1.006;
      const low = Math.min(open, close) * 0.994;
      const d = new Date(startMs + i * 86400_000);
      out.push({
        timestamp: d.toISOString().slice(0, 10),
        open: Number(open.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        close: Number(close.toFixed(2)),
        volume: 100000 + (i % 7) * 5000,
        isDemo: false,
      });
      px = close;
    }
    return out;
  };

  const bundle: AngelFiveYearBacktestBundle = {
    connected: true,
    source: 'Angel One SmartAPI Historical (Test Fixture)',
    fetchedAt: new Date().toISOString(),
    periodStart: '2021-12-01',
    periodEnd: '2026-12-01',
    yearsCovered: 5,
    niftyCandles: makeSyntheticDaily(17500, 1240),
    bankNiftyCandles: makeSyntheticDaily(37000, 1240),
    activeOptionSamples: [],
    provenance: { ...freshLiveProvenance, classification: 'HISTORICAL_MARKET_DATA' },
    expiredOptionsDisclosure: 'Synthetic historical spot fixture + rolling BSM contract valuation.',
  };

  const report = runAngelFiveYearMultiContractBacktest({
    bundle,
    strategyId: 'macd-momentum',
    lotsPerContract: 1,
  });

  assert.equal(report.barsEvaluated, 2480);
  assert.equal(report.niftyBarsCount, 1240);
  assert.equal(report.bankNiftyBarsCount, 1240);
  assert.equal(report.contractRows.length, 8, 'Evaluates 8 NIFTY & BANKNIFTY Weekly/Monthly ATM/OTM/ITM contracts');
  assert.ok(report.totalCombinedTrades > 0, 'Generates multi-year trades across contract buckets');
  assert.equal(report.trades.length, report.totalCombinedTrades, 'Populates combined trades log');
  assert.equal(report.niftySampleFirstBars?.length, 5);
  assert.equal(report.niftySampleLastBars?.length, 5);
  assert.equal(report.bankSampleFirstBars?.length, 5);
  assert.equal(report.bankSampleLastBars?.length, 5);
  assert.equal(report.sampleSplits.length, 3);
  assert.equal(report.isSyntheticOptions, true);
});

// 10. All 19 strategies generate non-zero trades on multi-year daily data & High-Low is distinct from ORB
test('10. All 19 strategies generate non-zero distinct results over 5-year daily series', () => {
  const makeOscillatingDaily = (baseSpot: number, count: number): Candle[] => {
    const out: Candle[] = [];
    let px = baseSpot;
    const startMs = Date.UTC(2021, 11, 1);
    for (let i = 0; i < count; i++) {
      const cycle = Math.sin(i * 0.27) * (baseSpot * 0.012) + Math.cos(i * 0.07) * (baseSpot * 0.006);
      const shock = i % 29 === 0 ? -baseSpot * 0.022 : i % 37 === 0 ? baseSpot * 0.021 : 0;
      const open = px;
      const close = Math.max(baseSpot * 0.6, open + cycle + shock + baseSpot * 0.0002);
      const high = Math.max(open, close) * 1.007;
      const low = Math.min(open, close) * 0.993;
      const d = new Date(startMs + i * 86400_000);
      out.push({
        timestamp: d.toISOString().slice(0, 10),
        open: Number(open.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        close: Number(close.toFixed(2)),
        volume: 120000 + ((i * 17) % 9) * 8000,
        isDemo: false,
      });
      px = close;
    }
    return out;
  };

  const dailyNifty = makeOscillatingDaily(17500, 1235);
  const matrix = runUnifiedStrategyComparison({
    instrument: 'NIFTY',
    timeframe: '1d',
    candles: dailyNifty,
    lotSize: 65,
    lots: 1,
  });

  assert.equal(matrix.length, 19);
  for (const row of matrix) {
    if (row.strategyId === 'orb') {
      assert.equal(row.totalTrades, 0, 'ORB intentionally rejects 1d daily candles');
    } else {
      assert.ok(row.totalTrades > 0, `Strategy ${row.strategyId} generated > 0 trades (actual: ${row.totalTrades})`);
    }
  }

  const orbDaily = runIndividualStrategyBacktest({
    strategyId: 'orb',
    instrument: 'NIFTY',
    timeframe: '1d',
    candles: dailyNifty,
    lotSize: 65,
    lots: 1,
  });
  assert.equal(orbDaily.totalTrades, 0);
  assert.ok(orbDaily.auditMetadata?.timeframeRejectedReason, 'ORB 1d sets explicit timeframeRejectedReason');

  const multiSession5m: Candle[] = [];
  for (let d = 0; d < 4; d++) {
    const dayStr = `2026-12-0${d + 1}`;
    sample5m.forEach((b, idx) => {
      const hh = 9 + Math.floor((15 + idx * 5) / 60);
      const mm = (15 + idx * 5) % 60;
      const drift = d * 180 + (idx > 6 ? 140 : 0);
      multiSession5m.push({
        ...b,
        timestamp: `${dayStr} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
        open: b.open + drift,
        high: b.high + drift + (idx > 6 ? 45 : 0),
        low: b.low + drift,
        close: b.close + drift + (idx > 6 ? 35 : 0),
        isDemo: false,
      });
    });
  }
  const orb5m = runIndividualStrategyBacktest({
    strategyId: 'orb',
    instrument: 'NIFTY',
    timeframe: '5m',
    candles: multiSession5m,
    lotSize: 65,
    lots: 1,
  });
  assert.ok(orb5m.totalTrades > 0, `ORB generates trades on multi-session 5m bars (got ${orb5m.totalTrades})`);

  const hlClassic = matrix.find((r) => r.strategyId === 'high-low-opening-range')!;
  const hlBidir = matrix.find((r) => r.strategyId === 'high-low-opening-range-bidir')!;
  assert.notEqual(hlClassic.tier, 'CORE_V2');
  assert.equal(hlClassic.tier, 'V1_BASELINE');
  assert.equal(hlBidir.tier, 'V1_EXTENSION');
  const orb = matrix.find((r) => r.strategyId === 'orb')!;
  const sameAsOrb =
    hlClassic.totalTrades === orb.totalTrades && hlClassic.netPnl === orb.netPnl;
  assert.equal(sameAsOrb, false, 'High-Low Classic VAH must not alias ORB');
  const bidirSameAsClassic =
    hlBidir.totalTrades === hlClassic.totalTrades && hlBidir.netPnl === hlClassic.netPnl;
  assert.equal(bidirSameAsClassic, false, 'High-Low Bidirectional distinct from Classic VAH');
});

// 11. NSE Holiday Calendar, OHLC Validation, Historical Lot/STT Schedules, Hybrid Bearish Symmetry & Null Spread Guard
test('11. NSE holiday calendar, OHLC integrity, historical lot/STT, hybrid bearish symmetry & nullable spreads', () => {
  // Republic Day 2026-01-26 11:30 IST === 06:00 UTC
  const holidayStatus = getNseSessionStatus(Date.UTC(2026, 0, 26, 6, 0, 0));
  assert.equal(holidayStatus.isHoliday, true);
  assert.equal(holidayStatus.isOpen, false);
  assert.equal(holidayStatus.holidayName, 'Republic Day');

  assert.equal(validateOhlcCandles(sample15m).length, 0);
  const corruptAnomalies = validateOhlcCandles([
    { timestamp: '2026-12-01 09:15', open: 24000, high: 23900, low: 24100, close: 24050, volume: -5, isDemo: false },
  ]);
  assert.ok(corruptAnomalies.length >= 2, 'Detects high < low envelope & negative volume');

  assert.equal(getHistoricalNseLotSize('NIFTY', '2024-05-01'), 25);
  assert.equal(getHistoricalNseLotSize('NIFTY', '2026-03-01'), 65);
  const sttPre = calculateSimulatedCharges({
    segment: 'OPTION',
    side: 'BUY',
    entryPrice: 120,
    exitPrice: 150,
    quantity: 65,
    tradeDate: '2024-05-01',
  });
  const sttPost = calculateSimulatedCharges({
    segment: 'OPTION',
    side: 'BUY',
    entryPrice: 120,
    exitPrice: 150,
    quantity: 65,
    tradeDate: '2025-05-01',
  });
  assert.ok(sttPost > sttPre, 'Post-Oct-2024 STT exceeds pre-Oct-2024 STT');

  // Hybrid bearish symmetry on sustained downtrend
  const downBars: Candle[] = [];
  let px = 25200;
  for (let i = 0; i < 90; i++) {
    const drop = i < 20 ? -8 : -42 - (i % 3) * 10;
    const open = px;
    const close = px + drop;
    downBars.push({
      timestamp: `2026-11-${String(1 + Math.floor(i / 25)).padStart(2, '0')} ${String(9 + Math.floor((15 + (i % 25) * 15) / 60)).padStart(2, '0')}:${String((15 + (i % 25) * 15) % 60).padStart(2, '0')}`,
      open,
      high: open + 18,
      low: close - 20,
      close,
      volume: 45000 + i * 500,
      isDemo: false,
    });
    px = close;
  }
  const hybridBt = runIndividualStrategyBacktest({
    strategyId: 'hybrid-inst',
    instrument: 'NIFTY',
    timeframe: '15m',
    candles: downBars,
    lotSize: 65,
    lots: 1,
  });
  assert.ok(
    hybridBt.trades.some((t) => t.direction === 'SHORT'),
    'Hybrid Meta-Ensemble produces SHORT trades on bearish structure'
  );

  // Nullable spreadPct in computeAtmOptionRecommendation
  const nullSpreadChain = sampleChain.map((r) => ({
    ...r,
    ce: { ...r.ce, spreadPct: null, bid: null, ask: null },
    pe: { ...r.pe, spreadPct: null, bid: null, ask: null },
  }));
  const asm = computeQuantAssessment({
    instrument: 'NIFTY',
    timeframe: '15m',
    candles: sample15m,
    optionChain: nullSpreadChain,
    futuresBasisPct: 0.4,
    isDemoData: false,
  });
  const smc = computeSmartMoneyAndOrderFlow({
    candles: sample15m,
    optionChain: nullSpreadChain,
    excludeFormingBar: true,
  });
  const atmNull = computeAtmOptionRecommendation({
    instrument: 'NIFTY',
    timeframe: '15m',
    spotPrice: 24380,
    expiry: '10 DEC 2026',
    dte: 6,
    lotSize: 65,
    optionChain: nullSpreadChain,
    indicators: asm.indicators,
    smc,
    isLiveOptions: true,
  });
  assert.equal(atmNull.ceLeg?.spreadPct, null);
  assert.ok(atmNull.riskWarnings.some((w) => w.includes('spread unavailable')));
});

// 12. V2 Data Integrity, 35-Source News Segregation, Isolated Recommendation & Auto Capital Safety Gate
test('12. V2 epoch normalization, zero-volume null VWAP, News MCP exclusion, individual recommendation & ₹1L capital gate', () => {
  // Epoch seconds vs ms normalization
  const refNow = Date.UTC(2026, 11, 1, 10, 0, 0);
  const secVal = Math.floor(refNow / 1000);
  assert.equal(normalizeEpochMs(secVal, refNow), secVal * 1000, 'Converts 10-digit seconds to ms');
  assert.equal(normalizeEpochMs(refNow, refNow), refNow, 'Preserves 13-digit ms');
  assert.equal(normalizeEpochMs(100, refNow), null, 'Rejects pre-2000 invalid epoch');

  // Zero-volume VWAP strictly returns null (must NOT substitute lastClose)
  const zeroVolCandles = sample5m.slice(0, 10).map((c) => ({ ...c, volume: 0 }));
  assert.equal(computeVwap(zeroVolCandles), null, 'Zero-volume VWAP returns null');
  assert.ok(computeVwap(sample5m.slice(0, 10)) !== null, 'Positive-volume VWAP returns numeric value');

  // Primary 8 strategy registry integrity & isolated recommendation engine
  assert.equal(PRIMARY_EIGHT_STRATEGIES.length, 8);
  const recHl = buildIndividualStrategyRecommendation({
    strategyId: 'high-low-opening-range',
    instrument: 'NIFTY',
    timeframe: '5m',
    candles: sample5m,
    optionChain: sampleChain,
    isLiveOptions: false,
    strategyCapitalBalance: 100000,
  });
  assert.equal(recHl.strategyId, 'high-low-opening-range');
  assert.equal(recHl.strategyCapitalBalance, 100000);

  const recTrend = buildIndividualStrategyRecommendation({
    strategyId: 'trend-following',
    instrument: 'NIFTY',
    timeframe: '15m',
    candles: sample15m,
    optionChain: sampleChain,
    isLiveOptions: false,
    strategyCapitalBalance: 100000,
  });
  assert.equal(recTrend.strategyId, 'trend-following');
  assert.ok(recTrend.rejectionReasons.some((r) => r.includes('non-live')));

  // Mandatory 35-endpoint News & Macro registry & NSE MCP exclusion
  assert.equal(MANDATORY_NEWS_SOURCE_REGISTRY.length, 35, 'All 35 required endpoints registered');
  const mcpFeeds = MANDATORY_NEWS_SOURCE_REGISTRY.filter((f) => f.feedKind === 'MARKET_DATA_FEED');
  assert.equal(mcpFeeds.length, 2, 'Two NSE MCP feeds strictly tagged MARKET_DATA_FEED');
  assert.equal(
    classifyNewsMacroCategory('RBI keeps repo rate unchanged at MPC meeting', '', 'Macroeconomic Data'),
    'Central Bank Policy & Liquidity'
  );
  const councilCtx = buildAiCouncilNewsContext([], [], new Date(refNow).toISOString());
  assert.equal(councilCtx.eventRiskLevel, 'NORMAL');

  // Auto Trade V2 Safety Gate hardening
  const nowIso = new Date(refNow).toISOString();
  const healthyAccount: StrategyCapitalAccount = {
    ownerId: 'verify-user',
    strategyId: 'orb',
    strategyName: 'ORB',
    initialCapital: 100000,
    availableBalance: 100000,
    committedCapital: 0,
    realizedPnl: 0,
    unrealizedPnl: 0,
    equity: 100000,
    peakEquity: 100000,
    maxDrawdown: 0,
    maxDrawdownPct: 0,
    exposurePct: 0,
    openLots: 0,
    totalTrades: 0,
    wins: 0,
    isBankrupt: false,
    bankruptAt: null,
    bankruptcyThreshold: 500,
    initializedAt: nowIso,
    updatedAt: nowIso,
  };

  const baseAutoOrder = {
    mode: 'auto' as const,
    instrument: 'NIFTY' as const,
    contractSymbol: 'NIFTY 24400 CE',
    segment: 'OPTION' as const,
    optionType: 'CE' as const,
    strike: 24400,
    expiry: '10 DEC 2026',
    side: 'BUY' as const,
    quantity: 65,
    lotSize: 65,
    entryPrice: 120,
    stopLoss: 100,
    targetPrice: 160,
    strategyTag: 'ORB',
    strategyId: 'orb',
    strategyAccount: healthyAccount,
    isDemoData: false,
    allowDemoReplay: true,
    provenance: freshLiveProvenance,
    existingTrades: [] as PaperTrade[],
    workspace: sampleWorkspace,
    auditCriticalBlocked: false,
  };

  // Must block auto SIMULATED_DATA even if allowDemoReplay is true
  assert.equal(
    validatePaperTradeExecution({
      ...baseAutoOrder,
      isDemoData: true,
      allowDemoReplay: true,
      provenance: { ...freshLiveProvenance, classification: 'SIMULATED_DATA' },
    }).allowed,
    false,
    'Auto mode blocks SIMULATED_DATA even with allowDemoReplay=true'
  );

  // Must block auto HISTORICAL_MARKET_DATA even if allowDemoReplay is true
  assert.equal(
    validatePaperTradeExecution({
      ...baseAutoOrder,
      allowDemoReplay: true,
      provenance: { ...freshLiveProvenance, classification: 'HISTORICAL_MARKET_DATA', isMarketOpen: false },
    }).allowed,
    false,
    'Auto mode blocks HISTORICAL_MARKET_DATA'
  );

  // Must block bankrupt strategy ledger
  assert.equal(
    validatePaperTradeExecution({
      ...baseAutoOrder,
      strategyAccount: { ...healthyAccount, availableBalance: 0, isBankrupt: true },
    }).allowed,
    false,
    'Blocks bankrupt ₹1,00,000 strategy ledger'
  );

  // Must block when order cost exceeds isolated availableBalance
  assert.equal(
    validatePaperTradeExecution({
      ...baseAutoOrder,
      strategyAccount: { ...healthyAccount, availableBalance: 5000 }, // 120 * 65 = 7800 > 5000
    }).allowed,
    false,
    'Blocks auto order exceeding isolated strategy balance'
  );

  // Must fail closed on NaN limits / unrealized P&L
  assert.equal(
    validatePaperTradeExecution({
      ...baseAutoOrder,
      workspace: { ...sampleWorkspace, maxOpenLots: Number.NaN },
    }).allowed,
    false,
    'Fails closed on NaN maxOpenLots'
  );
  assert.equal(
    validatePaperTradeExecution({
      ...baseAutoOrder,
      openUnrealizedPnl: Number.NaN,
    }).allowed,
    false,
    'Fails closed on NaN openUnrealizedPnl'
  );
});

console.log(`\nVerification Summary: ${passed}/12 suites passed.`);

