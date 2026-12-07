import React, { useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { OptionOiChart } from '../components/charts/MarketCharts';
import { AtmOptionRecommendationCard } from '../components/AtmOptionRecommendationCard';
import {
  computeAtmOptionRecommendation,
  computeQuantAssessment,
  computeSmartMoneyAndOrderFlow,
} from '../lib/quantEngine';

export function OptionsChainModule() {
  const {
    instrument,
    timeframe,
    selectedExpiry,
    setSelectedExpiry,
    setSelectedOptionStrike,
    setSelectedOptionType,
    setActiveModule,
    getActiveSpotAnchor,
    getActiveCandles,
    getActiveFutures,
    getActiveOptionChain,
    refreshAngelChain,
    refreshGrowwChain,
    angelStatus,
    angelLoading,
    growwChainLoading,
  } = useApp();

  const [showAllGreeks, setShowAllGreeks] = useState(true);
  const [autoRefreshLive, setAutoRefreshLive] = useState(false);

  const spotAnchor = getActiveSpotAnchor(instrument);
  const { candles, isOfficialEod } = getActiveCandles(instrument, timeframe, 125);
  const { contracts: futs } = getActiveFutures(instrument);
  const {
    rows,
    expiries,
    activeExpiry,
    dte,
    lotSize,
    isLive,
    sourceLabel,
    greeksSource,
    fetchedAt,
  } = getActiveOptionChain(instrument, selectedExpiry);
  const spot = spotAnchor.price;
  const isRefreshing = angelStatus.connected ? angelLoading : growwChainLoading;

  const basisPct =
    futs[0]?.futuresPrice !== null && futs[0]?.futuresPrice !== undefined && futs[0].spotPrice > 0
      ? ((futs[0].futuresPrice - futs[0].spotPrice) / futs[0].spotPrice) * 100
      : 0;
  const assessment = computeQuantAssessment({
    instrument,
    timeframe,
    candles,
    optionChain: rows,
    futuresBasisPct: basisPct,
    isDemoData: !isOfficialEod && !isLive,
  });
  const smc = computeSmartMoneyAndOrderFlow({
    candles,
    frontFuture: futs[0],
    optionChain: rows,
  });
  const atmRec = computeAtmOptionRecommendation({
    instrument,
    timeframe,
    spotPrice: spot,
    expiry: activeExpiry,
    dte,
    lotSize,
    optionChain: rows,
    indicators: assessment.indicators,
    smc,
    isLiveOptions: isLive,
  });

  const triggerChainRefresh = (expiryTarget: string, force = true) => {
    if (angelStatus.connected) {
      void refreshAngelChain(expiryTarget);
    } else {
      void refreshGrowwChain(expiryTarget, instrument, force);
    }
  };

  useEffect(() => {
    if (!isLive || !autoRefreshLive) return;
    const timer = window.setInterval(() => {
      triggerChainRefresh(activeExpiry, true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [isLive, autoRefreshLive, activeExpiry, angelStatus.connected, instrument]);

  const totalCallOi = rows.reduce((a, r) => a + r.ce.oi, 0);
  const totalPutOi = rows.reduce((a, r) => a + r.pe.oi, 0);
  const totalCallVol = rows.reduce((a, r) => a + r.ce.volume, 0);
  const totalPutVol = rows.reduce((a, r) => a + r.pe.volume, 0);
  const pcrOi = totalCallOi > 0 ? totalPutOi / totalCallOi : 0;
  const pcrVol = totalCallVol > 0 ? totalPutVol / totalCallVol : 0;

  // Compute Max Pain strike deterministically
  let maxPainStrike = rows[0]?.strike ?? 0;
  let minPayout = Number.POSITIVE_INFINITY;
  for (const candidate of rows) {
    let totalPayout = 0;
    for (const r of rows) {
      totalPayout += Math.max(0, candidate.strike - r.strike) * r.ce.oi;
      totalPayout += Math.max(0, r.strike - candidate.strike) * r.pe.oi;
    }
    if (totalPayout < minPayout) {
      minPayout = totalPayout;
      maxPainStrike = candidate.strike;
    }
  }

  // Volatility skew (OTM Put IV - OTM Call IV)
  const otmPut = rows[3]?.pe.iv ?? 0;
  const otmCall = rows[rows.length - 4]?.ce.iv ?? 0;
  const ivSkew = Number((otmPut - otmCall).toFixed(2));

  // Chain Greeks & Expected Move Analytics (ATM centered)
  const atmRow = rows.find((r) => r.isAtm) ?? rows[Math.floor(rows.length / 2)];
  const atmStraddle = atmRow ? atmRow.ce.ltp + atmRow.pe.ltp : 0;
  const atmAvgIv = atmRow ? (atmRow.ce.iv + atmRow.pe.iv) / 2 : 0;
  const expectedMovePts = spot * (atmAvgIv / 100) * Math.sqrt(Math.max(1, dte) / 365);
  const expectedMovePct = spot > 0 ? (expectedMovePts / spot) * 100 : 0;
  const atmStraddleTheta = atmRow ? atmRow.ce.theta + atmRow.pe.theta : 0;
  const atmStraddleVega = atmRow ? atmRow.ce.vega + atmRow.pe.vega : 0;
  const atmStraddleGamma = atmRow ? atmRow.ce.gamma + atmRow.pe.gamma : 0;

  const inspectContract = (strike: number, type: 'CE' | 'PE') => {
    setSelectedOptionStrike(strike);
    setSelectedOptionType(type);
    setActiveModule('individual-options');
  };

  return (
    <div className="space-y-6">
      {/* Header & Option Chain Summary Metrics */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {sourceLabel} · {instrument} Spot {spot.toFixed(2)} · Lot {lotSize} · {greeksSource}
              {isLive && fetchedAt && (
                <span>
                  {' '}
                  · Updated{' '}
                  {new Date(fetchedAt).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: false,
                    timeZone: 'Asia/Kolkata',
                  })}{' '}
                  IST
                </span>
              )}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Complete Strike-Wise Option Chain & Greeks
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowAllGreeks((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {showAllGreeks ? 'Compact View' : 'Full Greeks (Δ · Γ · Θ · ν)'}
            </button>
            {isLive && (
              <>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoRefreshLive}
                    onChange={(e) => setAutoRefreshLive(e.target.checked)}
                    className="rounded"
                  />
                  <span>Auto 15s</span>
                </label>
                <button
                  onClick={() => triggerChainRefresh(activeExpiry, true)}
                  disabled={isRefreshing}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-50"
                >
                  {isRefreshing ? 'Refreshing...' : 'Refresh Live Quotes'}
                </button>
              </>
            )}
            <div className="inline-flex items-center p-1 rounded-md bg-slate-200/70 dark:bg-slate-800 overflow-x-auto max-w-full">
              {expiries.map((exp) => (
                <button
                  key={exp.label}
                  onClick={() => {
                    setSelectedExpiry(exp.label);
                    if (isLive) {
                      triggerChainRefresh(exp.label, false);
                    }
                  }}
                  className={`px-3 py-1.5 text-xs font-mono rounded transition-colors whitespace-nowrap ${
                    activeExpiry === exp.label
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {exp.label} ({exp.dte}d)
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Row 1: Chain Liquidity & Positioning */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
          <div>
            <div className="text-slate-500">PCR (Open Interest)</div>
            <div className="text-lg font-mono font-semibold mt-0.5">{pcrOi.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-slate-500">PCR (Volume)</div>
            <div className="text-lg font-mono font-semibold mt-0.5">{pcrVol.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-slate-500">Max Pain Strike</div>
            <div className="text-lg font-mono font-semibold mt-0.5">{maxPainStrike}</div>
          </div>
          <div>
            <div className="text-slate-500">Put-Call IV Skew</div>
            <div className="text-lg font-mono font-semibold mt-0.5">
              {ivSkew >= 0 ? `+${ivSkew}%` : `${ivSkew}%`}
            </div>
          </div>
        </div>

        {/* Row 2: Chain-Level Greeks & Expected Move Analytics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs">
          <div>
            <div className="text-slate-500">ATM Straddle ({atmRow?.strike ?? '—'})</div>
            <div className="text-base font-mono font-semibold mt-0.5">
              ₹{atmStraddle.toFixed(2)}
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              Lot Cost: ₹{(atmStraddle * lotSize).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </div>
          </div>
          <div>
            <div className="text-slate-500">1-SD Expected Move ({dte}d)</div>
            <div className="text-base font-mono font-semibold mt-0.5">
              ±{expectedMovePts.toFixed(0)} pts (±{expectedMovePct.toFixed(2)}%)
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              Range: {(spot - expectedMovePts).toFixed(0)}–{(spot + expectedMovePts).toFixed(0)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">ATM Straddle Theta (Θ / day)</div>
            <div className="text-base font-mono font-semibold mt-0.5 text-rose-700 dark:text-rose-400">
              ₹{atmStraddleTheta.toFixed(2)} / unit
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              Per Lot: ₹{(atmStraddleTheta * lotSize).toFixed(0)}/day
            </div>
          </div>
          <div>
            <div className="text-slate-500">ATM Gamma (Γ) & Vega (ν)</div>
            <div className="text-base font-mono font-semibold mt-0.5">
              Γ {atmStraddleGamma.toFixed(5)} · ν ₹{atmStraddleVega.toFixed(1)}
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              ATM IV Avg: {atmAvgIv.toFixed(2)}%
            </div>
          </div>
        </div>
      </div>

      {/* ATM Option Analysis & Recommendation */}
      <AtmOptionRecommendationCard rec={atmRec} />

      {/* Strike-wise Option Chain Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Click any Call (CE) or Put (PE) LTP to open Deep Contract Analytics · Δ Delta, Γ Gamma, Θ Theta/day, ν Vega/1% IV
          </span>
          <span className={`font-mono ${isLive ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}`}>
            {isLive
              ? angelStatus.connected
                ? 'LIVE Angel One NFO'
                : 'LIVE Groww NSE'
              : 'DEMO Snapshot (BSM Greeks)'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-2 text-right font-medium">CE OI (L)</th>
                <th className="py-2.5 px-2 text-right font-medium">CE IV%</th>
                {showAllGreeks && (
                  <>
                    <th className="py-2.5 px-2 text-right font-medium" title="Vega per 1% IV change">
                      CE ν
                    </th>
                    <th className="py-2.5 px-2 text-right font-medium" title="Daily Theta decay">
                      CE Θ
                    </th>
                    <th className="py-2.5 px-2 text-right font-medium" title="Gamma">
                      CE Γ
                    </th>
                  </>
                )}
                <th className="py-2.5 px-2 text-right font-medium" title="Delta">
                  CE Δ
                </th>
                <th className="py-2.5 px-2 text-right font-medium">CE LTP</th>
                <th className="py-2.5 px-3 text-center font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800">
                  STRIKE
                </th>
                <th className="py-2.5 px-2 text-left font-medium">PE LTP</th>
                <th className="py-2.5 px-2 text-left font-medium" title="Delta">
                  PE Δ
                </th>
                {showAllGreeks && (
                  <>
                    <th className="py-2.5 px-2 text-left font-medium" title="Gamma">
                      PE Γ
                    </th>
                    <th className="py-2.5 px-2 text-left font-medium" title="Daily Theta decay">
                      PE Θ
                    </th>
                    <th className="py-2.5 px-2 text-left font-medium" title="Vega per 1% IV change">
                      PE ν
                    </th>
                  </>
                )}
                <th className="py-2.5 px-2 text-left font-medium">PE IV%</th>
                <th className="py-2.5 px-2 text-left font-medium">PE OI (L)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((row) => (
                <tr
                  key={row.strike}
                  className={
                    row.isAtm
                      ? 'bg-sky-50/70 dark:bg-sky-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }
                >
                  <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-400">
                    {(row.ce.oi / 100000).toFixed(1)}
                  </td>
                  <td className="py-2 px-2 text-right">{row.ce.iv.toFixed(1)}</td>
                  {showAllGreeks && (
                    <>
                      <td className="py-2 px-2 text-right text-slate-500 dark:text-slate-400">
                        {row.ce.vega.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 text-right text-rose-600 dark:text-rose-400">
                        {row.ce.theta.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-500 dark:text-slate-400">
                        {row.ce.gamma.toFixed(4)}
                      </td>
                    </>
                  )}
                  <td className="py-2 px-2 text-right">{row.ce.delta.toFixed(2)}</td>
                  <td className="py-2 px-2 text-right">
                    <button
                      onClick={() => inspectContract(row.strike, 'CE')}
                      className="font-semibold text-sky-700 dark:text-sky-400 hover:underline"
                    >
                      {row.ce.ltp.toFixed(2)}
                    </button>
                  </td>
                  <td className="py-2 px-3 text-center font-bold bg-slate-100/80 dark:bg-slate-800/70 text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {row.strike}
                    {row.isAtm && (
                      <span className="ml-1 text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                        ATM
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-2 text-left">
                    <button
                      onClick={() => inspectContract(row.strike, 'PE')}
                      className="font-semibold text-rose-700 dark:text-rose-400 hover:underline"
                    >
                      {row.pe.ltp.toFixed(2)}
                    </button>
                  </td>
                  <td className="py-2 px-2 text-left">{row.pe.delta.toFixed(2)}</td>
                  {showAllGreeks && (
                    <>
                      <td className="py-2 px-2 text-left text-slate-500 dark:text-slate-400">
                        {row.pe.gamma.toFixed(4)}
                      </td>
                      <td className="py-2 px-2 text-left text-rose-600 dark:text-rose-400">
                        {row.pe.theta.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 text-left text-slate-500 dark:text-slate-400">
                        {row.pe.vega.toFixed(1)}
                      </td>
                    </>
                  )}
                  <td className="py-2 px-2 text-left">{row.pe.iv.toFixed(1)}</td>
                  <td className="py-2 px-2 text-left text-slate-600 dark:text-slate-400">
                    {(row.pe.oi / 100000).toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* OI Visual Breakdown */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <OptionOiChart rows={rows} isLive={isLive} />
      </div>
    </div>
  );
}
