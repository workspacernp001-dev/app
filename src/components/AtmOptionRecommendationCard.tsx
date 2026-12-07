import React, { useState } from 'react';
import type { AtmOptionRecommendation } from '../types/domain';
import { useApp } from '../contexts/AppContext';

export function AtmOptionRecommendationCard({
  rec,
}: {
  rec: AtmOptionRecommendation;
}) {
  const {
    setSelectedOptionStrike,
    setSelectedOptionType,
    setActiveModule,
    addManualTrade,
  } = useApp();
  const [paperMsg, setPaperMsg] = useState<string | null>(null);
  const [simAck, setSimAck] = useState(false);

  const actionColor =
    rec.action === 'BUY ATM CE'
      ? 'text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30'
      : rec.action === 'BUY ATM PE'
      ? 'text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/30'
      : rec.action === 'ATM NON-DIRECTIONAL / STRADDLE WATCH'
      ? 'text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/30'
      : 'text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30';

  const handleInspect = (type: 'CE' | 'PE') => {
    setSelectedOptionStrike(rec.atmStrike);
    setSelectedOptionType(type);
    setActiveModule('individual-options');
  };

  const handleLogPaperTrade = async () => {
    if (!rec.recommendedLeg || !rec.entryLtp || !rec.stopLossLtp || !rec.targetLtp) return;
    try {
      await addManualTrade({
        instrument: rec.instrument,
        contractSymbol: `${rec.instrument} ${rec.atmStrike} ${rec.recommendedLeg.optionType} (${rec.expiry})`,
        segment: 'OPTION',
        optionType: rec.recommendedLeg.optionType,
        strike: rec.atmStrike,
        expiry: rec.expiry,
        side: 'BUY',
        quantity: rec.lotSize,
        lotSize: rec.lotSize,
        entryPrice: rec.entryLtp,
        stopLoss: rec.stopLossLtp,
        targetPrice: rec.targetLtp,
        strategyTag: 'ATM-SMC-MACD-Fib',
        notes: rec.confluenceSummary,
        isDemoData: !rec.isLiveOptions,
        allowDemoReplay: rec.isLiveOptions ? false : simAck,
      });
      setPaperMsg(`Logged 1 lot (${rec.lotSize} qty) ${rec.instrument} ${rec.atmStrike} ${rec.recommendedLeg.optionType} to Manual Paper Trading.`);
    } catch (err) {
      setPaperMsg(`Safety Gate Blocked: ${err instanceof Error ? err.message : 'Order rejected'}`);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            ATM Strike {rec.atmStrike} · Expiry {rec.expiry} ({rec.dte}d DTE) · Lot {rec.lotSize} ·{' '}
            {rec.isLiveOptions ? 'Live NSE Option Quotes' : 'DEMO BSM Quotes'}
          </div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
            At-The-Money (ATM) Option Recommendation & Greeks Analysis
          </h3>
        </div>
        <div className={`px-3 py-1.5 rounded-md border text-xs font-mono font-semibold ${actionColor}`}>
          {rec.action}
        </div>
      </div>

      {/* Top ATM Greeks & Straddle Pricing Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
        <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
          <div className="text-slate-500">ATM Straddle vs 1-SD Move</div>
          <div className="font-mono font-semibold text-sm mt-0.5">
            ₹{rec.atmStraddlePremium.toFixed(1)} vs ±{rec.expectedMovePts.toFixed(0)}p
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Expected Move: ±{rec.expectedMovePct.toFixed(2)}%
          </div>
        </div>
        <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
          <div className="text-slate-500">ATM Put-Call IV Skew</div>
          <div className="font-mono font-semibold text-sm mt-0.5">
            {rec.putCallIvSkewPct >= 0 ? `+${rec.putCallIvSkewPct.toFixed(2)}%` : `${rec.putCallIvSkewPct.toFixed(2)}%`}
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            CE {rec.ceLeg?.iv.toFixed(1) ?? '—'}% / PE {rec.peLeg?.iv.toFixed(1) ?? '—'}%
          </div>
        </div>
        <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
          <div className="text-slate-500">Theta Burn / Lot / Day</div>
          <div className="font-mono font-semibold text-sm mt-0.5 text-rose-700 dark:text-rose-400">
            ₹{rec.thetaBurnPerLotDay.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Gamma × ATR Δ: {rec.gammaAtrMove.toFixed(3)}
          </div>
        </div>
        <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
          <div className="text-slate-500">
            {rec.recommendedLeg ? `${rec.atmStrike} ${rec.recommendedLeg.optionType} Setup` : 'Setup Levels'}
          </div>
          {rec.recommendedLeg && rec.entryLtp && rec.stopLossLtp && rec.targetLtp ? (
            <>
              <div className="font-mono font-semibold text-sm mt-0.5">
                ₹{rec.entryLtp.toFixed(1)} → ₹{rec.targetLtp.toFixed(1)}
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                SL ₹{rec.stopLossLtp.toFixed(1)} · Lot ₹{(rec.lotCapital ?? 0).toLocaleString('en-IN')}
              </div>
            </>
          ) : (
            <div className="font-mono text-xs text-slate-500 mt-1">No directional trigger active</div>
          )}
        </div>
      </div>

      {/* Side-by-Side ATM CE vs PE Comparison */}
      {rec.ceLeg && rec.peLeg && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
          {[rec.ceLeg, rec.peLeg].map((leg) => {
            const isRec =
              rec.recommendedLeg?.optionType === leg.optionType &&
              rec.recommendedLeg?.strike === leg.strike;
            return (
              <div
                key={leg.optionType}
                className={`p-3 rounded border ${
                  isRec
                    ? leg.optionType === 'CE'
                      ? 'border-emerald-400 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : 'border-rose-400 dark:border-rose-700 bg-rose-50/40 dark:bg-rose-950/20'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    ATM {leg.strike} {leg.optionType} {isRec ? '· SELECTED' : ''}
                  </span>
                  <button
                    onClick={() => handleInspect(leg.optionType)}
                    className="font-sans text-[11px] text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    Inspect {leg.optionType} →
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2 mt-2 text-[11px]">
                  <div>LTP: ₹{leg.ltp.toFixed(2)}</div>
                  <div>IV: {leg.iv.toFixed(1)}%</div>
                  <div>Δ: {leg.delta.toFixed(2)}</div>
                  <div>
                    Spread:{' '}
                    {leg.spreadPct !== null && Number.isFinite(leg.spreadPct)
                      ? `${leg.spreadPct.toFixed(2)}%`
                      : 'N/A (No L1 Depth)'}
                  </div>
                  <div>Γ: {leg.gamma.toFixed(4)}</div>
                  <div className="text-rose-600 dark:text-rose-400">Θ: {leg.theta.toFixed(1)}</div>
                  <div>ν: {leg.vega.toFixed(1)}</div>
                  <div>
                    OI Δ:{' '}
                    {leg.oiChange !== null && Number.isFinite(leg.oiChange)
                      ? `${(leg.oiChange / 1000).toFixed(0)}k`
                      : 'N/A'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Rationale & Risk Warnings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
        <div className="space-y-1">
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            ATM Confluence Drivers
          </div>
          <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-400">
            {rec.rationale.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            Execution & Risk Caveats
          </div>
          <ul className="list-disc pl-4 space-y-1 text-amber-700 dark:text-amber-400">
            {rec.riskWarnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
          {rec.recommendedLeg && (
            <div className="space-y-2 pt-1">
              {!rec.isLiveOptions && (
                <label className="flex items-center gap-2 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simAck}
                    onChange={(e) => setSimAck(e.target.checked)}
                    className="rounded"
                  />
                  <span>Acknowledge SIMULATED BSM option pricing before logging paper trade</span>
                </label>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleInspect(rec.recommendedLeg!.optionType)}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Open {rec.atmStrike} {rec.recommendedLeg.optionType} Payoff
                </button>
                <button
                  onClick={() => void handleLogPaperTrade()}
                  className="px-3 py-1.5 text-xs font-medium rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90"
                >
                  Log Paper Trade (1 Lot)
                </button>
              </div>
            </div>
          )}
          {paperMsg && (
            <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
              {paperMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
