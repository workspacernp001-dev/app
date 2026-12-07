import type {
  AtmOptionRecommendation,
  Candle,
  CouncilDeliberation,
  DataProvenance,
  FuturesContract,
  HighLowOptionSetup,
  IndividualStrategyId,
  InstrumentSymbol,
  NewsMacroBundle,
  OptionChainRow,
  PaperTrade,
  QuantAssessment,
  SmcStructureBundle,
  StrategySignal,
  Timeframe,
  UserWorkspace,
} from '../types/domain';
import { INDIVIDUAL_STRATEGY_SPECS, evaluateIndividualStrategySignal } from './strategyEngine';

export interface CouncilCandidateRanking {
  strategyId: string;
  strategyName: string;
  eligibility: 'ELIGIBLE' | 'BLOCKED' | 'NEUTRAL';
  score: number;
  rationale: string;
  signalBias?: 'LONG' | 'SHORT' | 'WAIT';
}

export interface DeterministicCouncilContext {
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  regime: string;
  individualSignals: StrategySignal[];
  candidateRankings: CouncilCandidateRanking[];
  recommendedStrategyId: string;
  riskVetoApplied: boolean;
  riskVetoReasons: string[];
  dataQualityCaveats: string[];
  structuredSnapshot: Record<string, unknown>;
}

export const COUNCIL_SEVEN_ROLES = [
  'Market Regime Analyst',
  'Strategy Research Analyst',
  'Quantitative Analyst',
  'Derivatives Analyst',
  'Risk Manager',
  'Independent Challenger',
  'Chief Strategy Selector',
] as const;

/**
 * Deterministic pre-AI Council evaluation pipeline (Phase 7).
 * Evaluates High-Low Opening Range + all 17 Individual Strategies (including ATM Option Greeks/IV analysis)
 * and enforces hard mathematical Risk Manager veto invariants before LLM synthesis.
 */
export function buildDeterministicCouncilInputs(params: {
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  spotPrice: number;
  vixValue: number;
  candles: Candle[];
  optionChain: OptionChainRow[];
  futures: FuturesContract[];
  assessment: QuantAssessment;
  smc: SmcStructureBundle;
  atmRec: AtmOptionRecommendation;
  highLowClassicSetup?: HighLowOptionSetup | null;
  highLowBidirSetup?: HighLowOptionSetup | null;
  provenance: DataProvenance;
  isLiveOptions: boolean;
  auditCriticalBlocked: boolean;
  existingTrades: PaperTrade[];
  workspace: UserWorkspace;
  newsMacro?: NewsMacroBundle | null;
}): DeterministicCouncilContext {
  const {
    instrument,
    timeframe,
    spotPrice,
    vixValue,
    candles,
    optionChain,
    futures,
    assessment,
    smc,
    atmRec,
    highLowClassicSetup,
    highLowBidirSetup,
    provenance,
    isLiveOptions,
    auditCriticalBlocked,
    existingTrades,
    workspace,
    newsMacro,
  } = params;

  const riskVetoReasons: string[] = [];
  const dataQualityCaveats: string[] = [];

  if (provenance.classification === 'SIMULATED_DATA') {
    dataQualityCaveats.push(`Market candles classified as SIMULATED_DATA (${provenance.source}).`);
    riskVetoReasons.push('Simulated data active: live execution ineligible.');
  } else if (provenance.classification === 'HISTORICAL_MARKET_DATA') {
    dataQualityCaveats.push(
      `Historical market snapshot (${provenance.source}); NSE live session is closed or feed is delayed.`
    );
  }

  if (provenance.isStale && provenance.classification === 'LIVE_MARKET_DATA') {
    riskVetoReasons.push(`Live market data is STALE (${Math.round(provenance.ageMs / 1000)}s old).`);
  }

  if (!isLiveOptions) {
    dataQualityCaveats.push('Option chain is simulated BSM (no live NSE option quotes).');
    riskVetoReasons.push('F&O option chain is DEMO/simulated; real-money option decisions blocked.');
  }

  if (auditCriticalBlocked) {
    riskVetoReasons.push('Independent System Audit flagged a critical auto-trading block.');
  }

  if (newsMacro?.highImpactRiskWindow) {
    dataQualityCaveats.push(
      'Recent high-impact central bank release (RBI/Fed RSS within 48h) active; macro volatility risk heightened.'
    );
  }

  const spreadVals = [
    atmRec.recommendedLeg?.spreadPct,
    atmRec.ceLeg?.spreadPct,
    atmRec.peLeg?.spreadPct,
  ].filter((s): s is number => s !== null && s !== undefined && Number.isFinite(s));
  if (spreadVals.length === 0) {
    dataQualityCaveats.push('ATM option L1 bid-ask spread unavailable from current feed.');
  } else {
    const atmSpread = Math.max(...spreadVals);
    if (atmSpread > 2.5) {
      riskVetoReasons.push(`ATM Option bid-ask spread (${atmSpread.toFixed(2)}%) exceeds 2.5% safety limit.`);
    }
  }

  const openLots = existingTrades
    .filter((t) => t.status === 'OPEN' || t.status === 'PARTIAL')
    .reduce((s, t) => s + Math.max(1, Math.ceil(t.quantity / Math.max(1, t.lotSize))), 0);
  if (openLots >= workspace.maxOpenLots) {
    riskVetoReasons.push(
      `Portfolio open lots (${openLots}) already reached maxOpenLots (${workspace.maxOpenLots}).`
    );
  }

  // Evaluate all 17 standalone individual strategies deterministically with ATM Option evaluation
  const individualSignals: StrategySignal[] = INDIVIDUAL_STRATEGY_SPECS.map((spec) =>
    evaluateIndividualStrategySignal({
      strategyId: spec.id as IndividualStrategyId,
      instrument,
      timeframe,
      candles,
      optionChain,
      isLiveOptions,
    })
  );

  const rankings: CouncilCandidateRanking[] = [];

  if (highLowClassicSetup) {
    const isActive = highLowClassicSetup.stage === 'RETEST_HOLD_ENTRY';
    rankings.push({
      strategyId: 'high-low-opening-range',
      strategyName: 'High-Low Opening Range & 5m ATM Volume Profile',
      eligibility: isActive ? 'ELIGIBLE' : 'NEUTRAL',
      score: isActive ? 74 : 42,
      rationale: highLowClassicSetup.statusNote,
      signalBias: isActive ? 'LONG' : 'WAIT',
    });
  }

  if (highLowBidirSetup) {
    const isActive =
      highLowBidirSetup.stage === 'RETEST_HOLD_ENTRY' ||
      highLowBidirSetup.stage === 'BEARISH_RETEST_REJECT_ENTRY';
    rankings.push({
      strategyId: 'high-low-opening-range-bidir',
      strategyName: 'High-Low Opening Range & 5m ATM Volume Profile (Bidirectional)',
      eligibility: isActive ? 'ELIGIBLE' : 'NEUTRAL',
      score: isActive ? 78 : 45,
      rationale: highLowBidirSetup.statusNote,
      signalBias:
        highLowBidirSetup.stage === 'RETEST_HOLD_ENTRY'
          ? 'LONG'
          : highLowBidirSetup.stage === 'BEARISH_RETEST_REJECT_ENTRY'
          ? 'SHORT'
          : 'WAIT',
    });
  }

  for (const sig of individualSignals) {
    rankings.push({
      strategyId: sig.strategyId,
      strategyName: sig.strategyName,
      eligibility: sig.blockedReason ? 'BLOCKED' : sig.bias !== 'WAIT' ? 'ELIGIBLE' : 'NEUTRAL',
      score: sig.blockedReason ? 0 : sig.bias !== 'WAIT' ? sig.confidenceScore : 40,
      rationale: sig.blockedReason || sig.rationale.join(' '),
      signalBias: sig.bias,
    });
  }

  rankings.sort((a, b) => b.score - a.score);

  const riskVetoApplied = riskVetoReasons.length > 0;
  const topEligible = rankings.find((r) => r.eligibility === 'ELIGIBLE');
  const recommendedStrategyId =
    !riskVetoApplied && topEligible ? topEligible.strategyId : 'WAIT / NO TRADE';

  const frontFut = futures[0];
  const primaryAtmEval = individualSignals[0]?.atmAnalysis ?? null;

  const structuredSnapshot: Record<string, unknown> = {
    instrument,
    timeframe,
    spotPrice,
    indiaVix: vixValue,
    provenance,
    regime: individualSignals[0]?.regime ?? 'UNKNOWN',
    indicators: assessment.indicators,
    smcConfluenceScore: smc.confluenceScore,
    marketStructureTrend: smc.marketStructureTrend,
    structureBreaks: smc.structureBreaks.slice(0, 3),
    liquidityReaction: smc.liquidityReaction,
    amdModel: smc.amd,
    orderFlow: smc.orderFlow,
    frontFutures: frontFut
      ? {
          symbol: frontFut.symbol,
          ltp: frontFut.futuresPrice,
          basisPct:
            frontFut.futuresPrice !== null && Number.isFinite(frontFut.futuresPrice) && spotPrice > 0
              ? Number((((frontFut.futuresPrice - spotPrice) / spotPrice) * 100).toFixed(3))
              : null,
          oi: frontFut.openInterest,
          oiChangePct: frontFut.oiChangePct,
          buildupType: frontFut.buildupType,
          depthAvailable: frontFut.depthAvailable ?? false,
        }
      : null,
    atmOptionSummary: {
      atmStrike: atmRec.atmStrike,
      expiry: atmRec.expiry,
      dte: atmRec.dte,
      straddlePremium: atmRec.atmStraddlePremium,
      expectedMovePts: atmRec.expectedMovePts,
      ivSkewPct: atmRec.putCallIvSkewPct,
      action: atmRec.action,
      ceIv: atmRec.ceLeg?.iv ?? null,
      peIv: atmRec.peLeg?.iv ?? null,
      ceDelta: atmRec.ceLeg?.delta ?? null,
      peDelta: atmRec.peLeg?.delta ?? null,
      strategyAtmEvaluation: primaryAtmEval,
    },
    newsMacroSummary: newsMacro
      ? {
          fetchedAt: newsMacro.fetchedAt,
          highImpactRiskWindow: newsMacro.highImpactRiskWindow,
          connectedSources: newsMacro.connectedSources,
          unreachableSources: newsMacro.unreachableSources,
          recentItems: newsMacro.items.slice(0, 5).map((item) => ({
            category: item.category,
            title: item.title,
            source: item.source,
            publishedAt: item.publishedAt,
            impact: item.impact,
            sentiment: item.sentiment,
            consensus: item.consensus,
          })),
        }
      : null,
    candidateRankings: rankings,
    deterministicRiskVeto: {
      riskVetoApplied,
      riskVetoReasons,
    },
    missingDataFlags: Array.from(
      new Set([...assessment.missingDataFlags, ...(newsMacro?.missingCapabilities ?? [])])
    ),
  };

  return {
    instrument,
    timeframe,
    regime: individualSignals[0]?.regime ?? 'RANGE',
    individualSignals,
    candidateRankings: rankings,
    recommendedStrategyId,
    riskVetoApplied,
    riskVetoReasons,
    dataQualityCaveats,
    structuredSnapshot,
  };
}

/**
 * Post-processes AI Council response to enforce hard deterministic Risk Manager veto
 * and guarantee strategy selection cannot override system safety constraints.
 */
export function enforceCouncilSafetyInvariants(
  deliberation: CouncilDeliberation,
  ctx: DeterministicCouncilContext
): CouncilDeliberation {
  const res = { ...deliberation.result };
  const clampScore = (val: unknown, min: number, max: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    return Math.max(min, Math.min(max, Math.round(n)));
  };

  res.directionalScore = clampScore(res.directionalScore, -100, 100);
  res.strategyQualityScore = clampScore(res.strategyQualityScore, 0, 100);
  res.executionQualityScore = clampScore(res.executionQualityScore, 0, 100);

  const validNonBlockedIds = new Set(
    ctx.candidateRankings.filter((c) => c.eligibility !== 'BLOCKED').map((c) => c.strategyId)
  );
  validNonBlockedIds.add('WAIT / NO TRADE');

  if (ctx.riskVetoApplied) {
    res.finalVerdict = 'WAIT / NO TRADE';
    res.selectedStrategyId = 'WAIT / NO TRADE';
    res.riskVetoApplied = true;
    res.riskVetoReasons = Array.from(
      new Set([...(res.riskVetoReasons || []), ...ctx.riskVetoReasons])
    );
    res.chairmanSynthesis = `[DETERMINISTIC RISK VETO ACTIVE] ${ctx.riskVetoReasons.join(' | ')} — ${res.chairmanSynthesis}`;
  } else {
    res.riskVetoApplied = Boolean(res.riskVetoApplied);
    res.riskVetoReasons = res.riskVetoReasons || [];
    if (res.finalVerdict === 'WAIT / NO TRADE') {
      res.selectedStrategyId = 'WAIT / NO TRADE';
    } else if (!res.selectedStrategyId || !validNonBlockedIds.has(res.selectedStrategyId)) {
      res.selectedStrategyId = ctx.recommendedStrategyId;
    }
  }

  if (!res.candidateRankings || res.candidateRankings.length === 0) {
    res.candidateRankings = ctx.candidateRankings.map((c) => ({
      strategyId: c.strategyId,
      strategyName: c.strategyName,
      eligibility: c.eligibility,
      score: c.score,
      rationale: c.rationale,
    }));
  }

  return {
    ...deliberation,
    result: res,
  };
}
