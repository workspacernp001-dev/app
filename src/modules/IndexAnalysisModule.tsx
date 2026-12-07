import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { DEMO_CONSTITUENTS } from '../lib/demoMarketData';
import {
  computeAtmOptionRecommendation,
  computeQuantAssessment,
  computeSmartMoneyAndOrderFlow,
} from '../lib/quantEngine';
import { CandlestickChart, MacdChart } from '../components/charts/MarketCharts';
import { AtmOptionRecommendationCard } from '../components/AtmOptionRecommendationCard';
import type { ConstituentStock } from '../types/domain';

export function IndexAnalysisModule() {
  const {
    instrument,
    timeframe,
    setTimeframe,
    nseMcpData,
    nseCmmktData,
    getActiveCandles,
    getActiveFutures,
    getActiveOptionChain,
    getActiveSpotAnchor,
  } = useApp();
  const [showEma, setShowEma] = useState(true);
  const [showVwap, setShowVwap] = useState(true);
  const [showSd, setShowSd] = useState(true);
  const [showFvg, setShowFvg] = useState(true);
  const [showFib, setShowFib] = useState(true);
  const [showSweeps, setShowSweeps] = useState(true);
  const [showMacd, setShowMacd] = useState(true);

  const { candles, isOfficialEod, sourceLabel } = getActiveCandles(instrument, timeframe, 125);
  const spotAnchor = getActiveSpotAnchor(instrument);
  const { contracts: futs } = getActiveFutures(instrument);
  const {
    rows: chain,
    activeExpiry,
    dte,
    lotSize,
    isLive: isLiveOptions,
  } = getActiveOptionChain(instrument);
  const basisPct =
    futs[0]?.futuresPrice !== null && futs[0]?.futuresPrice !== undefined && futs[0].spotPrice > 0
      ? ((futs[0].futuresPrice - futs[0].spotPrice) / futs[0].spotPrice) * 100
      : 0;

  const assessment = computeQuantAssessment({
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
    spotPrice: spotAnchor.price || assessment.indicators.lastClose,
    expiry: activeExpiry,
    dte,
    lotSize,
    optionChain: chain,
    indicators: assessment.indicators,
    smc,
    isLiveOptions,
  });

  // Merge real NSE Live CM MCP or Bhavcopy EOD constituent quotes when connected
  const baseConstituents = DEMO_CONSTITUENTS.filter((c) => c.index === instrument);
  const constituents: ConstituentStock[] = baseConstituents.map((c) => {
    const cmLive = nseCmmktData?.constituents?.find((q) => q.symbol === c.symbol);
    if (cmLive) {
      return {
        ...c,
        ltp: cmLive.lastTradedPrice,
        changePct: cmLive.perChange,
        vwapBias: 'EOD Close',
        isDemo: false,
      };
    }
    const eodQuote = nseMcpData?.constituents?.find((q) => q.symbol === c.symbol);
    if (eodQuote) {
      return {
        ...c,
        ltp: eodQuote.close,
        changePct: eodQuote.pct_change,
        vwapBias: 'EOD Close',
        isDemo: false,
      };
    }
    return c;
  });

  const advancing = constituents.filter((c) => c.changePct > 0).length;

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              {sourceLabel}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              Underlying Spot Structure, SMC & Technical Engine ({instrument})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {!isOfficialEod && nseMcpData?.connected && (
              <button
                onClick={() => setTimeframe('1d')}
                className="px-2.5 py-1 rounded border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
              >
                Switch to Official 1d NSE Bhavcopy
              </button>
            )}
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showEma}
                onChange={(e) => setShowEma(e.target.checked)}
                className="rounded"
              />
              <span>EMA 9/21</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showSd}
                onChange={(e) => setShowSd(e.target.checked)}
                className="rounded"
              />
              <span>S&amp;D Zones</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showFvg}
                onChange={(e) => setShowFvg(e.target.checked)}
                className="rounded"
              />
              <span>FVG</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showFib}
                onChange={(e) => setShowFib(e.target.checked)}
                className="rounded"
              />
              <span>Fibonacci</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showSweeps}
                onChange={(e) => setShowSweeps(e.target.checked)}
                className="rounded"
              />
              <span>Sweeps</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showMacd}
                onChange={(e) => setShowMacd(e.target.checked)}
                className="rounded"
              />
              <span>MACD</span>
            </label>
            {!isOfficialEod && (
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showVwap}
                  onChange={(e) => setShowVwap(e.target.checked)}
                  className="rounded"
                />
                <span>VWAP</span>
              </label>
            )}
          </div>
        </div>

        <CandlestickChart
          candles={candles}
          height={340}
          showEma={showEma}
          showVwap={showVwap && !isOfficialEod}
          supplyZones={smc.supplyZones}
          demandZones={smc.demandZones}
          fvgs={smc.fvgs}
          fibonacci={smc.fibonacci}
          liquiditySweeps={smc.liquiditySweeps}
          showSd={showSd}
          showFvg={showFvg}
          showFib={showFib}
          showSweeps={showSweeps}
        />

        {showMacd && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
            <MacdChart macd={smc.macd} />
          </div>
        )}
      </div>

      {/* Computed Indicators Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        {[
          { label: 'Last Close', val: assessment.indicators.lastClose.toFixed(2) },
          {
            label: isOfficialEod ? 'EMA 50' : 'VWAP',
            val: isOfficialEod
              ? assessment.indicators.ema50.toFixed(2)
              : assessment.indicators.vwap !== null
              ? assessment.indicators.vwap.toFixed(2)
              : 'N/A (0 Vol)',
          },
          { label: 'EMA 9 / 21', val: `${assessment.indicators.ema9.toFixed(0)} / ${assessment.indicators.ema21.toFixed(0)}` },
          { label: 'RSI (14)', val: assessment.indicators.rsi14.toFixed(2) },
          { label: 'MACD Hist', val: `${smc.macd.histogram >= 0 ? '+' : ''}${smc.macd.histogram.toFixed(2)}` },
          { label: 'ATR (14)', val: assessment.indicators.atr14.toFixed(2) },
          { label: 'ADX (14)', val: assessment.indicators.adx14.toFixed(2) },
          { label: 'SMC Confluence', val: `${smc.confluenceScore > 0 ? '+' : ''}${smc.confluenceScore} / 100` },
        ].map((item) => (
          <div
            key={item.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3"
          >
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</div>
            <div className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1 truncate">
              {item.val}
            </div>
          </div>
        ))}
      </div>

      {/* ATM Option Recommendation & Greeks Confluence */}
      <AtmOptionRecommendationCard rec={atmRec} />

      {/* AMD · Liquidity Reaction Model · Liquidity Reversal */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              AMD (Power of 3) Cycle
            </span>
            <span
              className={`text-xs font-mono font-semibold ${
                smc.amd.bias === 'Bullish'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : smc.amd.bias === 'Bearish'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-500'
              }`}
            >
              {smc.amd.phase} · {smc.amd.bias}
            </span>
          </div>
          <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
            Acc Box: {smc.amd.accumulationRange.low.toFixed(0)}–{smc.amd.accumulationRange.high.toFixed(0)} (
            {smc.amd.accumulationRange.widthPct}%)
            {smc.amd.distributionTarget !== null && ` · Target ${smc.amd.distributionTarget.toFixed(0)}`}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">{smc.amd.summary}</p>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Manipulation: {smc.amd.manipulationEvent}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Liquidity Reaction Model
            </span>
            <span
              className={`text-xs font-mono font-semibold ${
                smc.liquidityReaction.bias === 'Bullish'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : smc.liquidityReaction.bias === 'Bearish'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-500'
              }`}
            >
              {smc.liquidityReaction.state.replace(/_/g, ' ')} ({smc.liquidityReaction.score}/100)
            </span>
          </div>
          <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
            Ref: {smc.liquidityReaction.activeReference}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">{smc.liquidityReaction.summary}</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Liquidity Reversal Signal
            </span>
            <span
              className={`text-xs font-mono font-semibold ${
                smc.liquidityReversal.direction === 'BULLISH_REVERSAL'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : smc.liquidityReversal.direction === 'BEARISH_REVERSAL'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-500'
              }`}
            >
              {smc.liquidityReversal.active
                ? `${smc.liquidityReversal.direction.replace(/_/g, ' ')} (${smc.liquidityReversal.confidenceScore}%)`
                : 'NONE ACTIVE'}
            </span>
          </div>
          <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
            {smc.liquidityReversal.triggerLevel
              ? `Swept ${smc.liquidityReversal.sweptSide} @ ${smc.liquidityReversal.triggerLevel.toFixed(1)} · Disp ${smc.liquidityReversal.displacementPts.toFixed(1)} pts`
              : 'Waiting for BSL/SSL sweep + displacement reclaim'}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">{smc.liquidityReversal.summary}</p>
        </div>
      </div>

      {/* Supply & Demand + FVGs + Liquidity Sweeps */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Supply &amp; Demand Zones
          </h3>
          <div className="space-y-2 text-xs font-mono">
            {smc.supplyZones.length === 0 && smc.demandZones.length === 0 ? (
              <div className="text-slate-500 font-sans">No active unmitigated S&amp;D bases in lookback.</div>
            ) : (
              [...smc.supplyZones, ...smc.demandZones].map((z) => (
                <div
                  key={z.id}
                  className="p-2 rounded border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2"
                >
                  <div>
                    <span
                      className={
                        z.type === 'DEMAND'
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : 'text-rose-600 dark:text-rose-400 font-semibold'
                      }
                    >
                      {z.type}
                    </span>{' '}
                    <span>
                      {z.low.toFixed(0)}–{z.high.toFixed(0)}
                    </span>
                    <div className="text-[10px] text-slate-500">
                      {z.createdAt} · {z.strengthAtr}× ATR
                    </div>
                  </div>
                  <div className="text-right">
                    <div>{z.status}</div>
                    <div className="text-[10px] text-slate-500">{z.distancePct.toFixed(2)}% away</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Fair Value Gaps (FVG Imbalances)
          </h3>
          <div className="space-y-2 text-xs font-mono">
            {smc.fvgs.length === 0 ? (
              <div className="text-slate-500 font-sans">No active unfilled FVGs in recent bars.</div>
            ) : (
              smc.fvgs.map((f) => (
                <div
                  key={f.id}
                  className="p-2 rounded border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2"
                >
                  <div>
                    <span
                      className={
                        f.type === 'BULLISH_FVG'
                          ? 'text-sky-600 dark:text-sky-400 font-semibold'
                          : 'text-amber-600 dark:text-amber-400 font-semibold'
                      }
                    >
                      {f.type === 'BULLISH_FVG' ? 'Bullish FVG' : 'Bearish FVG'}
                    </span>{' '}
                    <span>
                      {f.low.toFixed(0)}–{f.high.toFixed(0)}
                    </span>
                    <div className="text-[10px] text-slate-500">
                      {f.createdAt} · Gap {f.sizePts.toFixed(1)} pts
                    </div>
                  </div>
                  <div className="text-right">
                    <div>{f.status}</div>
                    <div className="text-[10px] text-slate-500">{f.fillPct}% filled</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Liquidity Sweeps (BSL / SSL)
          </h3>
          <div className="space-y-2 text-xs">
            {smc.liquiditySweeps.length === 0 ? (
              <div className="text-slate-500">No pivot stop-runs detected in the last 14 bars.</div>
            ) : (
              smc.liquiditySweeps.map((sw) => (
                <div
                  key={sw.id}
                  className="p-2 rounded border border-slate-100 dark:border-slate-800 space-y-0.5"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span
                      className={
                        sw.side === 'BSL'
                          ? 'text-rose-600 dark:text-rose-400 font-semibold'
                          : 'text-emerald-600 dark:text-emerald-400 font-semibold'
                      }
                    >
                      {sw.side} @ {sw.sweptLevel.toFixed(1)}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {sw.reclaimed ? 'Reclaimed' : 'Accepted'} · {sw.timestamp}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">{sw.note}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Order Flow & Fibonacci Retracement / Extension */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Order Flow &amp; Derivatives Positioning
            </h3>
            <span
              className={`text-xs font-mono font-semibold ${
                smc.orderFlow.dominantFlow === 'Net Buying Pressure'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : smc.orderFlow.dominantFlow === 'Net Selling Pressure'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-500'
              }`}
            >
              {smc.orderFlow.dominantFlow}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-slate-500 font-sans">Candle Delta Proxy (12b)</div>
              <div className="text-base font-semibold mt-0.5">
                {smc.orderFlow.candleDeltaPressurePct > 0 ? '+' : ''}
                {smc.orderFlow.candleDeltaPressurePct}%
              </div>
              <div className="text-[10px] text-slate-500">
                {smc.orderFlow.buyingPressureBars} Buy / {smc.orderFlow.sellingPressureBars} Sell bars
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">Futures OI &amp; Buildup</div>
              <div className="text-base font-semibold mt-0.5">{smc.orderFlow.futuresBuildup}</div>
              <div className="text-[10px] text-slate-500">
                Vol {smc.orderFlow.futuresVolume.toLocaleString('en-IN')} · OI Δ{' '}
                {smc.orderFlow.futuresOiChangePct !== null
                  ? `${smc.orderFlow.futuresOiChangePct > 0 ? '+' : ''}${smc.orderFlow.futuresOiChangePct}%`
                  : 'N/A'}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-sans">Option Chain OI Flow</div>
              <div className="text-sm font-semibold mt-0.5">{smc.orderFlow.optionFlowBias}</div>
              <div className="text-[10px] text-slate-500">
                {smc.orderFlow.callOiChangeTotal !== null && smc.orderFlow.putOiChangeTotal !== null
                  ? `CE Δ ${(smc.orderFlow.callOiChangeTotal / 100000).toFixed(1)}L / PE Δ ${(smc.orderFlow.putOiChangeTotal / 100000).toFixed(1)}L`
                  : 'Exchange OI change unavailable'}
              </div>
            </div>
          </div>

          <div className="p-2.5 rounded bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-[11px] text-amber-800 dark:text-amber-300">
            Data transparency: {smc.orderFlow.tickDepthDisclosedNote}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Fibonacci Retracement &amp; Extensions ({smc.fibonacci.direction})
              </h3>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {smc.fibonacci.spotZoneSummary}
              </div>
            </div>
            <span className="text-xs font-mono text-slate-500">
              Swing {smc.fibonacci.swingLow.toFixed(0)} → {smc.fibonacci.swingHigh.toFixed(0)}
            </span>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-xs font-mono">
            {smc.fibonacci.levels.map((lvl) => (
              <div
                key={lvl.label}
                className={`p-2 rounded border ${
                  lvl.isGoldenPocket
                    ? 'border-amber-400 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-950/30'
                    : lvl.label === smc.fibonacci.nearestLevel.label
                    ? 'border-sky-400 dark:border-sky-700 bg-sky-50/50 dark:bg-sky-950/20'
                    : 'border-slate-100 dark:border-slate-800'
                }`}
              >
                <div className="text-[10px] text-slate-500">{lvl.label}</div>
                <div className="font-semibold mt-0.5">{lvl.price.toFixed(1)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Correlation-Aware Cluster Breakdown + Constituents */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Independent Evidence Clusters (Anti-Double-Counting)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Correlated trend indicators are grouped into a single cluster vote; missing feeds are never treated as neutral.
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {assessment.independentClusters.map((c) => (
              <div key={c.cluster} className="py-3 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{c.cluster}</span>
                  <span
                    className={`font-mono ${
                      c.signal === 'Bullish'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : c.signal === 'Bearish'
                        ? 'text-rose-600 dark:text-rose-400'
                        : c.signal === 'Missing Data'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500'
                    }`}
                  >
                    {c.signal}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">{c.note}</p>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  Members: {c.correlatedMembers.join(' · ')}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Key Index Constituents{' '}
              {nseCmmktData?.connected
                ? `(NSE Live CM MCP)`
                : nseMcpData?.connected
                ? `(NSE Bhavcopy EOD ${nseMcpData.asOfDate})`
                : '(DEMO Sample)'}
            </h3>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Breadth: {advancing}/{constituents.length} Advancing
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Stock</th>
                  <th className="py-2 pr-3 font-medium text-right">Weight %</th>
                  <th className="py-2 pr-3 font-medium text-right">LTP / Close</th>
                  <th className="py-2 pr-3 font-medium text-right">Change %</th>
                  <th className="py-2 font-medium">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {constituents.map((st) => (
                  <tr key={st.symbol}>
                    <td className="py-2 pr-3 font-medium">{st.symbol}</td>
                    <td className="py-2 pr-3 text-right font-mono">{st.weightPct.toFixed(1)}%</td>
                    <td className="py-2 pr-3 text-right font-mono">{st.ltp.toFixed(2)}</td>
                    <td
                      className={`py-2 pr-3 text-right font-mono ${
                        st.changePct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {st.changePct >= 0 ? `+${st.changePct.toFixed(2)}%` : `${st.changePct.toFixed(2)}%`}
                    </td>
                    <td className="py-2 font-mono text-slate-600 dark:text-slate-400">
                      {st.isDemo ? 'DEMO' : nseCmmktData?.connected ? 'NSE CM' : 'NSE EOD'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

