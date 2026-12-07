import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import {
  computeAtmOptionRecommendation,
  computeQuantAssessment,
  computeSmartMoneyAndOrderFlow,
} from '../lib/quantEngine';
import {
  COUNCIL_SEVEN_ROLES,
  buildDeterministicCouncilInputs,
  enforceCouncilSafetyInvariants,
} from '../lib/aiCouncilPipeline';

export function AiCouncilModule() {
  const {
    instrument,
    timeframe,
    serverHealth,
    latestDeliberation,
    setLatestDeliberation,
    saveDecisionLog,
    decisionLogs,
    setActiveModule,
    nseMcpData,
    newsMacroData,
    paperTrades,
    workspace,
    liveAuditReport,
    getActiveCandles,
    getActiveSpotAnchor,
    getActiveVix,
    getActiveFutures,
    getActiveOptionChain,
  } = useApp();

  const [strategyContext, setStrategyContext] = useState('Multi-factor intraday & positional derivatives scan');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const {
    candles,
    isOfficialEod,
    sourceLabel,
    provenance: spotProvenance,
  } = getActiveCandles(instrument, timeframe, 100);
  const spotAnchor = getActiveSpotAnchor(instrument);
  const vix = getActiveVix();
  const { contracts: futs, isLive: isLiveFutures } = getActiveFutures(instrument);
  const {
    rows: chain,
    activeExpiry,
    dte,
    lotSize,
    isLive: isLiveOptions,
    sourceLabel: chainSourceLabel,
    greeksSource,
  } = getActiveOptionChain(instrument);
  const frontFut = futs[0];
  const basisPct =
    frontFut && frontFut.futuresPrice !== null && frontFut.spotPrice > 0
      ? ((frontFut.futuresPrice - frontFut.spotPrice) / frontFut.spotPrice) * 100
      : null;
  const quant = computeQuantAssessment({
    instrument,
    timeframe,
    candles,
    optionChain: chain,
    futuresBasisPct: basisPct,
    isDemoData: !isOfficialEod && !isLiveOptions,
  });
  const smc = computeSmartMoneyAndOrderFlow({
    candles,
    frontFuture: futs[0],
    optionChain: chain,
  });
  const atmRec = computeAtmOptionRecommendation({
    instrument,
    timeframe,
    spotPrice: spotAnchor.price || quant.indicators.lastClose,
    expiry: activeExpiry,
    dte,
    lotSize,
    optionChain: chain,
    indicators: quant.indicators,
    smc,
    isLiveOptions,
  });

  const handleConveneCouncil = async () => {
    setLoading(true);
    setErrorMsg(null);
    setSavedNotice(null);
    try {
      const deterministicCtx = buildDeterministicCouncilInputs({
        instrument,
        timeframe,
        spotPrice: spotAnchor.price || quant.indicators.lastClose,
        vixValue: vix.value,
        candles,
        optionChain: chain,
        futures: futs,
        assessment: quant,
        smc,
        atmRec,
        provenance: spotProvenance,
        isLiveOptions,
        auditCriticalBlocked: liveAuditReport.criticalBlocked,
        existingTrades: paperTrades,
        workspace,
        newsMacro: newsMacroData,
      });

      const atmIdx = chain.findIndex((r) => r.isAtm);
      const centerIdx = atmIdx >= 0 ? atmIdx : Math.floor(chain.length / 2);
      const atm = chain[centerIdx];
      const totalCallOi = chain.reduce((a, r) => a + r.ce.oi, 0);
      const totalPutOi = chain.reduce((a, r) => a + r.pe.oi, 0);
      const otmPutIv = chain[3]?.pe.iv ?? 0;
      const otmCallIv = chain[chain.length - 4]?.ce.iv ?? 0;
      const ivSkewPct = Number((otmPutIv - otmCallIv).toFixed(2));
      const atmAvgIv = atm ? (atm.ce.iv + atm.pe.iv) / 2 : 0;
      const expectedMovePts = Number(
        (spotAnchor.price * (atmAvgIv / 100) * Math.sqrt(Math.max(1, dte) / 365)).toFixed(1)
      );
      const nearMoneySlice = chain.slice(Math.max(0, centerIdx - 2), centerIdx + 3).map((r) => ({
        strike: r.strike,
        isAtm: r.isAtm,
        ce: {
          ltp: r.ce.ltp,
          iv: r.ce.iv,
          delta: r.ce.delta,
          gamma: r.ce.gamma,
          theta: r.ce.theta,
          vega: r.ce.vega,
          oi: r.ce.oi,
        },
        pe: {
          ltp: r.pe.ltp,
          iv: r.pe.iv,
          delta: r.pe.delta,
          gamma: r.pe.gamma,
          theta: r.pe.theta,
          vega: r.pe.vega,
          oi: r.pe.oi,
        },
      }));

      const snapshot = {
        ...deterministicCtx.structuredSnapshot,
        indexDataSource: sourceLabel,
        derivativesChainSource: isLiveOptions
          ? `${chainSourceLabel} (${greeksSource})`
          : `DEMO_BSM_CHAIN (${greeksSource} — Not live NSE F&O)`,
        instrument,
        timeframe,
        spotClose: spotAnchor.price,
        nseBreadth: nseMcpData?.breadth || null,
        indicators: quant.indicators,
        futuresFrontContract: futs[0],
        futuresIsLive: isLiveFutures,
        indiaVix: vix,
        optionChainGreeksAnalysis: {
          isLive: isLiveOptions,
          greeksSource,
          expiry: activeExpiry,
          dte,
          pcrOi: Number((totalPutOi / Math.max(1, totalCallOi)).toFixed(2)),
          ivSkewPct,
          atmStrike: atm?.strike,
          atmStraddlePremium: atm ? Number((atm.ce.ltp + atm.pe.ltp).toFixed(2)) : null,
          expectedMovePts,
          atmSpreadPct:
            atm && atm.ce.spreadPct !== null && atm.pe.spreadPct !== null
              ? Number(((atm.ce.spreadPct + atm.pe.spreadPct) / 2).toFixed(2))
              : null,
          atmCallGreeks: atm
            ? {
                iv: atm.ce.iv,
                delta: atm.ce.delta,
                gamma: atm.ce.gamma,
                theta: atm.ce.theta,
                vega: atm.ce.vega,
              }
            : null,
          atmPutGreeks: atm
            ? {
                iv: atm.pe.iv,
                delta: atm.pe.delta,
                gamma: atm.pe.gamma,
                theta: atm.pe.theta,
                vega: atm.pe.vega,
              }
            : null,
          straddleGreeks: atm
            ? {
                netDelta: Number((atm.ce.delta + atm.pe.delta).toFixed(4)),
                totalGamma: Number((atm.ce.gamma + atm.pe.gamma).toFixed(5)),
                dailyTheta: Number((atm.ce.theta + atm.pe.theta).toFixed(2)),
                totalVega: Number((atm.ce.vega + atm.pe.vega).toFixed(2)),
              }
            : null,
          nearMoneyStrikes: nearMoneySlice,
        },
        smcAndTechnicalStructure: {
          macd: {
            macd: smc.macd.macd,
            signal: smc.macd.signal,
            histogram: smc.macd.histogram,
            bias: smc.macd.bias,
          },
          fibonacci: {
            direction: smc.fibonacci.direction,
            swingHigh: smc.fibonacci.swingHigh,
            swingLow: smc.fibonacci.swingLow,
            goldenPocket: smc.fibonacci.goldenPocket,
            inGoldenPocket: smc.fibonacci.inGoldenPocket,
            spotZoneSummary: smc.fibonacci.spotZoneSummary,
          },
          supplyZones: smc.supplyZones,
          demandZones: smc.demandZones,
          fairValueGaps: smc.fvgs,
          liquiditySweeps: smc.liquiditySweeps,
          liquidityReversal: smc.liquidityReversal,
          liquidityReactionModel: smc.liquidityReaction,
          amdModel: smc.amd,
          orderFlow: smc.orderFlow,
          confluenceScore: smc.confluenceScore,
        },
        atmOptionRecommendation: {
          action: atmRec.action,
          atmStrike: atmRec.atmStrike,
          atmStraddlePremium: atmRec.atmStraddlePremium,
          expectedMovePts: atmRec.expectedMovePts,
          putCallIvSkewPct: atmRec.putCallIvSkewPct,
          recommendedLeg: atmRec.recommendedLeg,
          entryLtp: atmRec.entryLtp,
          stopLossLtp: atmRec.stopLossLtp,
          targetLtp: atmRec.targetLtp,
          rationale: atmRec.rationale,
        },
        newsMacroFeed: newsMacroData,
        missingDataFlags: Array.from(
          new Set([...quant.missingDataFlags, ...(newsMacroData?.missingCapabilities ?? [])])
        ),
      };

      const res = await fetch('/api/council/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instrument,
          timeframe,
          strategyContext,
          marketSnapshot: snapshot,
        }),
      });

      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || `Server returned ${res.status}`);
      }
      const hardened = enforceCouncilSafetyInvariants(payload, deterministicCtx);
      setLatestDeliberation(hardened);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reach AI Council endpoint.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveToJournal = async (wasTraded: boolean) => {
    if (!latestDeliberation) return;
    const r = latestDeliberation.result;
    await saveDecisionLog({
      instrument: latestDeliberation.instrument,
      timeframe: latestDeliberation.timeframe,
      verdict: r.finalVerdict,
      directionalScore: r.directionalScore,
      strategyQualityScore: r.strategyQualityScore,
      executionQualityScore: r.executionQualityScore,
      wasTraded,
      linkedTradeId: '',
      outcomeStatus: 'PENDING_REVIEW',
      dataQualityFlag: isLiveOptions
        ? chainSourceLabel.includes('Angel')
          ? 'LIVE_ANGEL_FNO'
          : 'LIVE_GROWW_NSE'
        : isOfficialEod
        ? 'REAL_SPOT_DEMO_FNO'
        : 'DEMO_SNAPSHOT',
      reasoningSummary: r.chairmanSynthesis,
      lessonsNote: '',
      strategyVersion: 'research-v0.1',
    });
    setSavedNotice('Deliberation saved to Learning & Mistake Analysis journal.');
  };

  const gradedCount = decisionLogs.filter((d) => d.outcomeStatus !== 'PENDING_REVIEW').length;

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Single-Request {COUNCIL_SEVEN_ROLES.length}-Role Institutional Simulation + Deterministic Risk Manager Veto · Model:{' '}
              {serverHealth.geminiModel} · Feed [{spotProvenance.classification}]
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              AI Research Council (Single-Request 7-Role Governance Simulation)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              Convenes Market Regime, Strategy Research, Quantitative, Derivatives, Risk Manager (hard veto), Independent Challenger, and Chief Strategy Selector over deterministic candidate strategy rankings.
            </p>
          </div>

          <button
            onClick={handleConveneCouncil}
            disabled={loading}
            className="px-4 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            {loading
              ? `Convening ${COUNCIL_SEVEN_ROLES.length} Institutional Roles...`
              : `Convene 7-Role AI Council (${instrument} ${timeframe})`}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <label className="text-xs text-slate-600 dark:text-slate-400">Research Context:</label>
          <input
            type="text"
            value={strategyContext}
            onChange={(e) => setStrategyContext(e.target.value)}
            className="flex-1 min-w-[260px] px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <span className="text-xs font-mono text-slate-500">
            Engine Status: {serverHealth.geminiConfigured ? 'Ready' : 'Key Not Configured'}
          </span>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Deliberation Result */}
      {latestDeliberation ? (
        <div className="space-y-6">
          {/* Chairman Synthesis & Three Scores */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-slate-500">
                  Evaluated {new Date(latestDeliberation.generatedAt).toLocaleString()} · {latestDeliberation.instrument}{' '}
                  {latestDeliberation.timeframe}
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  Chief Verdict: {latestDeliberation.result.finalVerdict}
                  {latestDeliberation.result.selectedStrategyId && (
                    <span className="ml-2 text-xs font-mono font-normal text-slate-500">
                      (Strategy: {latestDeliberation.result.selectedStrategyId})
                    </span>
                  )}
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleSaveToJournal(false)}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Log Decision to Learning Engine
                </button>
              </div>
            </div>

            {latestDeliberation.result.riskVetoApplied && (
              <div className="p-3 rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 space-y-1">
                <div className="font-semibold">
                  Risk Manager Deterministic Veto Enforced (Verdict Locked to WAIT / NO TRADE)
                </div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {(latestDeliberation.result.riskVetoReasons || []).map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            {savedNotice && (
              <div className="p-2.5 rounded bg-slate-100 dark:bg-slate-800 text-xs flex items-center justify-between">
                <span>{savedNotice}</span>
                <button
                  onClick={() => setActiveModule('learning-analysis')}
                  className="text-sky-600 dark:text-sky-400 hover:underline font-medium"
                >
                  Open Learning Journal →
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 font-mono">
              <div className="p-3 rounded border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">A. Directional Score</div>
                <div className="text-xl font-semibold mt-0.5">
                  {latestDeliberation.result.directionalScore} / 100
                </div>
              </div>
              <div className="p-3 rounded border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">B. Strategy Quality</div>
                <div className="text-xl font-semibold mt-0.5">
                  {latestDeliberation.result.strategyQualityScore} / 100
                </div>
              </div>
              <div className="p-3 rounded border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">C. Execution Quality</div>
                <div className="text-xl font-semibold mt-0.5">
                  {latestDeliberation.result.executionQualityScore} / 100
                </div>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100">Chief Strategy Selector Synthesis</div>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                {latestDeliberation.result.chairmanSynthesis}
              </p>
              <div className="text-amber-700 dark:text-amber-400">
                Data Quality Caveat: {latestDeliberation.result.dataQualityCaveat}
              </div>
              <div className="text-slate-500">
                Calibration Note: {latestDeliberation.result.calibratedProbabilityNote}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div>
                <div className="font-semibold mb-1.5">Key Council Disagreements</div>
                <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-400">
                  {latestDeliberation.result.keyDisagreements.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="font-semibold mb-1.5">Explicitly Flagged Missing Data</div>
                <ul className="list-disc pl-4 space-y-1 text-amber-700 dark:text-amber-400">
                  {latestDeliberation.result.missingDataFlags.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* Candidate Strategy Rankings */}
          {latestDeliberation.result.candidateRankings &&
            latestDeliberation.result.candidateRankings.length > 0 && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
                  Candidate Strategy Rankings (High-Low + 17 Individual Strategies)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                        <th className="py-2 px-4 font-medium">Strategy</th>
                        <th className="py-2 px-4 font-medium">Eligibility</th>
                        <th className="py-2 px-4 font-medium text-right">Score</th>
                        <th className="py-2 px-4 font-medium">Deterministic Rationale</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {latestDeliberation.result.candidateRankings.map((rk) => (
                        <tr key={rk.strategyId}>
                          <td className="py-2 px-4 font-medium text-slate-900 dark:text-slate-100">
                            {rk.strategyName}
                          </td>
                          <td className="py-2 px-4 font-mono">
                            <span
                              className={
                                rk.eligibility === 'ELIGIBLE'
                                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                  : rk.eligibility === 'BLOCKED'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-500'
                              }
                            >
                              {rk.eligibility}
                            </span>
                          </td>
                          <td className="py-2 px-4 text-right font-mono">{rk.score}</td>
                          <td className="py-2 px-4 text-slate-600 dark:text-slate-400">{rk.rationale}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          {/* 7 Institutional Role Reports */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {latestDeliberation.result.analysts.map((a, idx) => (
              <div
                key={idx}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{a.role}</div>
                  <span className="text-xs font-mono text-slate-600 dark:text-slate-300 shrink-0">
                    {a.stance} ({a.confidence}%)
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {a.evidenceSummary}
                </p>
                <div className="text-[11px] text-amber-700 dark:text-amber-400">
                  Uncertainty: {a.uncertaintyNote}
                </div>
                {a.correlationWarning && (
                  <div className="text-[11px] text-slate-500">
                    Correlation check: {a.correlationWarning}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center space-y-2">
          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No AI Council Deliberation Run Yet
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
            Click "Convene AI Council" above to send the current {instrument} {timeframe} DEMO snapshot and missing-data flags
            to the server-side Gemini Council. No pre-fabricated AI opinions are shown until requested.
          </p>
        </div>
      )}

      {/* Historical Analyst Calibration Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Analyst Historical Accuracy & Calibration Ledger</h3>
          <span className="text-xs font-mono text-slate-500">
            Graded Outcomes Logged: {gradedCount} / 100 minimum required
          </span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Empirical probability calibration requires at least 100 graded out-of-sample outcomes in Learning & Mistake Analysis.
          Until then, calibration metrics remain explicitly uncomputed rather than fabricated.
        </p>
      </div>
    </div>
  );
}
