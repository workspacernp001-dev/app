import React from 'react';
import { useApp } from '../contexts/AppContext';
import {
  computeAtmOptionRecommendation,
  computeQuantAssessment,
  computeSmartMoneyAndOrderFlow,
  computeTradeAnalytics,
} from '../lib/quantEngine';
import { CandlestickChart } from '../components/charts/MarketCharts';

export function DashboardModule() {
  const {
    instrument,
    timeframe,
    setActiveModule,
    paperTrades,
    liveAuditReport,
    user,
    firestoreReachable,
    serverHealth,
    nseMcpData,
    nseCmmktData,
    newsMacroData,
    newsMacroLoading,
    refreshNewsMacro,
    yahooIntradayData,
    growwChartData,
    growwChainData,
    angelStatus,
    getActiveCandles,
    getActiveSpotAnchor,
    getActiveVix,
    getActiveFutures,
    getActiveOptionChain,
    unreadNotificationCount,
  } = useApp();

  const {
    candles,
    isOfficialEod,
    sourceLabel,
    classification: candleClass,
  } = getActiveCandles(instrument, timeframe, 125);
  const spotAnchor = getActiveSpotAnchor(instrument);
  const vix = getActiveVix();

  const { contracts: futures, isLive: isLiveFutures } = getActiveFutures(instrument);
  const frontFuture = futures[0];
  const {
    rows: optionChain,
    activeExpiry,
    dte,
    lotSize,
    isLive: isLiveOptions,
    classification: chainClass,
  } = getActiveOptionChain(instrument);
  const hasFrontFutPrice =
    frontFuture?.futuresPrice !== null && frontFuture?.futuresPrice !== undefined;
  const frontFutBasis =
    hasFrontFutPrice && frontFuture ? frontFuture.futuresPrice! - frontFuture.spotPrice : null;
  const basisPct =
    frontFutBasis !== null && frontFuture.spotPrice > 0
      ? (frontFutBasis / frontFuture.spotPrice) * 100
      : 0;

  const assessment = computeQuantAssessment({
    instrument,
    timeframe,
    candles,
    optionChain,
    futuresBasisPct: basisPct,
    isDemoData: !isOfficialEod && !isLiveOptions,
  });

  const smc = computeSmartMoneyAndOrderFlow({
    candles,
    frontFuture,
    optionChain,
  });

  const atmRec = computeAtmOptionRecommendation({
    instrument,
    timeframe,
    spotPrice: spotAnchor.price || assessment.indicators.lastClose,
    expiry: activeExpiry,
    dte,
    lotSize,
    optionChain,
    indicators: assessment.indicators,
    smc,
    isLiveOptions,
  });

  const analytics = computeTradeAnalytics(paperTrades.filter((t) => t.mode === 'manual'));
  const totalCallOi = optionChain.reduce((a, r) => a + r.ce.oi, 0);
  const totalPutOi = optionChain.reduce((a, r) => a + r.pe.oi, 0);
  const pcrOi = totalCallOi > 0 ? totalPutOi / totalCallOi : 0;

  return (
    <div className="space-y-6">
      {/* Top Hero / Executive Overview */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {angelStatus.connected
                ? `ANGEL ONE SMARTAPI (${angelStatus.clientCodeMasked}) [${chainClass}] · ${instrument} · ${activeExpiry}`
                : isLiveOptions
                ? `GROWW NSE (${spotAnchor.asOfDate || 'Snapshot'}) [${chainClass}] · ${instrument} · ${activeExpiry}`
                : spotAnchor.isLiveCm
                ? `NSE CM MCP (${spotAnchor.asOfDate}) · Spot [${candleClass}] · F&O [${chainClass}]`
                : spotAnchor.isOfficialEod
                ? `NSE BHAVCOPY EOD (${spotAnchor.asOfDate}) · Spot [${candleClass}] · F&O [${chainClass}]`
                : `SIMULATED_DATA · ${instrument} · ${timeframe} interval`}
            </div>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              {instrument === 'NIFTY' ? 'NIFTY 50 Derivatives Overview' : 'BANK NIFTY Derivatives Overview'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setActiveModule('strategy')}
              className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Strategies
            </button>
            <button
              onClick={() => setActiveModule('scanner')}
              className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Market Scanner
            </button>
            <button
              onClick={() => setActiveModule('ai-council')}
              className="px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90"
            >
              Convene AI Council (7 Roles)
            </button>
          </div>
        </div>

        {/* 4-column key market strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {spotAnchor.isLiveCm
                ? `Spot Price (NSE Live CM ${spotAnchor.asOfDate})`
                : spotAnchor.isOfficialEod
                ? `Spot Close (NSE EOD ${spotAnchor.asOfDate})`
                : 'Spot Close (DEMO)'}
            </div>
            <div className="text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {spotAnchor.price.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
              {spotAnchor.pctChange !== undefined
                ? `${spotAnchor.pctChange >= 0 ? '+' : ''}${spotAnchor.pctChange}% · P/E ${spotAnchor.pe ?? '—'}`
                : `RSI(14): ${assessment.indicators.rsi14} · ADX(14): ${assessment.indicators.adx14}`}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Front Futures & Basis{' '}
              {isLiveFutures
                ? angelStatus.connected
                  ? '(Angel One LIVE)'
                  : '(Groww NSE Live)'
                : '(DEMO)'}
            </div>
            <div className="text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {hasFrontFutPrice
                ? frontFuture.futuresPrice!.toLocaleString('en-IN', { minimumFractionDigits: 2 })
                : 'Unavailable'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
              Basis:{' '}
              {frontFutBasis !== null
                ? `${frontFutBasis >= 0 ? '+' : ''}${frontFutBasis.toFixed(2)} (${basisPct.toFixed(2)}%)`
                : 'N/A'}{' '}
              · {frontFuture.buildupType}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              India VIX {vix.isOfficialEod ? `(NSE)` : '(DEMO)'} & PCR {isLiveOptions ? '(LIVE)' : '(DEMO)'}
            </div>
            <div className="text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
              VIX {vix.value.toFixed(2)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
              VIX Δ: {vix.changePct}% · Chain PCR {isLiveOptions ? '' : '(DEMO)'}: {pcrOi.toFixed(2)} · {activeExpiry}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              NSE Market Breadth {nseMcpData?.breadth ? `(EOD ${nseMcpData.breadth.date})` : '(Paper Ledger)'}
            </div>
            <div className="text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {nseMcpData?.breadth ? `A/D ${nseMcpData.breadth.ad_ratio}` : `₹${analytics.netPnl.toLocaleString('en-IN')}`}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
              {nseMcpData?.breadth
                ? `${nseMcpData.breadth.advances} Adv · ${nseMcpData.breadth.declines} Dec (${nseMcpData.breadth.total_stocks} stocks)`
                : `${analytics.openTrades} open · ${analytics.totalTrades} closed`}
            </div>
          </div>
        </div>
      </div>

      {/* Three Separate Scores + Verdict Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            A. Directional Score (Not a Probability)
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100">
              {assessment.directionalScore > 0 ? `+${assessment.directionalScore}` : assessment.directionalScore} / 100
            </span>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {assessment.directionalScore > 15
                ? 'Bullish Tilt'
                : assessment.directionalScore < -15
                ? 'Bearish Tilt'
                : 'Neutral'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Derived strictly from independent clusters after deduplicating correlated trend indicators.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            B. Strategy Quality Score (Structural Fit)
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100">
              {assessment.strategyQualityScore} / 100
            </span>
            <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
              Calibrated Prob: N/A
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Empirical win probability is withheld until 100+ validated out-of-sample outcomes exist.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            C. Execution Quality Score & Final Action
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-mono font-semibold text-slate-900 dark:text-slate-100">
              {assessment.executionQualityScore} / 100
            </span>
            <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
              {assessment.verdict}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            System returns WAIT / NO TRADE whenever intraday F&O tick feeds are absent or audit checks block execution.
          </p>
        </div>
      </div>

      {/* Compact SMC, MACD, Fib & ATM Option Pulse */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            SMC · Order Flow · MACD · Fibonacci &amp; ATM Option Pulse ({instrument} {timeframe})
          </div>
          <div className="flex items-center gap-3 text-xs">
            <button
              onClick={() => setActiveModule('index-analysis')}
              className="text-sky-600 dark:text-sky-400 hover:underline"
            >
              Open Full SMC &amp; Fib View →
            </button>
            <button
              onClick={() => setActiveModule('options-chain')}
              className="text-sky-600 dark:text-sky-400 hover:underline"
            >
              Open ATM Option Chain →
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs font-mono">
          <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
            <div className="text-[10px] font-sans text-slate-500">ATM Option Rec ({atmRec.atmStrike})</div>
            <div
              className={`font-semibold mt-0.5 ${
                atmRec.action === 'BUY ATM CE'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : atmRec.action === 'BUY ATM PE'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {atmRec.action}
            </div>
          </div>
          <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
            <div className="text-[10px] font-sans text-slate-500">AMD Phase</div>
            <div className="font-semibold mt-0.5">
              {smc.amd.phase} ({smc.amd.bias})
            </div>
          </div>
          <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
            <div className="text-[10px] font-sans text-slate-500">Liquidity Reaction</div>
            <div className="font-semibold mt-0.5 truncate">
              {smc.liquidityReaction.state.replace(/_/g, ' ')}
            </div>
          </div>
          <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
            <div className="text-[10px] font-sans text-slate-500">Order Flow Proxy</div>
            <div className="font-semibold mt-0.5">
              {smc.orderFlow.candleDeltaPressurePct > 0 ? '+' : ''}
              {smc.orderFlow.candleDeltaPressurePct}% ({smc.orderFlow.futuresBuildup})
            </div>
          </div>
          <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
            <div className="text-[10px] font-sans text-slate-500">MACD (12,26,9)</div>
            <div className="font-semibold mt-0.5">{smc.macd.bias.replace(/_/g, ' ')}</div>
          </div>
          <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
            <div className="text-[10px] font-sans text-slate-500">Fibonacci Zone</div>
            <div className="font-semibold mt-0.5">
              {smc.fibonacci.inGoldenPocket ? 'Golden Pocket' : smc.fibonacci.nearestLevel.label}
            </div>
          </div>
        </div>
      </div>

      {/* Main Chart + Missing Data & System Readiness */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {instrument} {timeframe} Chart
              </h3>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Source: {sourceLabel}
              </div>
            </div>
            <button
              onClick={() => setActiveModule('index-analysis')}
              className="text-xs text-sky-600 dark:text-sky-400 hover:underline"
            >
              Deep Index Analysis →
            </button>
          </div>
          <CandlestickChart candles={candles} height={290} showVwap={!isOfficialEod} />
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Data Integrity & Connection Transparency
          </h3>
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">NSE Live CM MCP (cmmkt)</span>
              <span
                className={`font-mono ${
                  nseCmmktData?.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {nseCmmktData?.connected ? `Connected (${nseCmmktData.nseTimestamp})` : 'Connecting'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">NSE Bhavcopy MCP (EOD)</span>
              <span
                className={`font-mono ${
                  nseMcpData?.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {nseMcpData?.connected ? `Connected (${nseMcpData.asOfDate})` : 'Connecting'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">Groww Public NSE (Charts + F&O)</span>
              <span
                className={`font-mono ${
                  growwChartData?.connected || growwChainData?.connected
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : yahooIntradayData?.connected
                    ? 'text-sky-600 dark:text-sky-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {growwChartData?.connected || growwChainData?.connected
                  ? `Connected (${candles.length} × ${timeframe} bars${
                      growwChainData?.connected ? ` · ${growwChainData.activeExpiry}` : ''
                    })`
                  : yahooIntradayData?.connected
                  ? `Yahoo Backup (${yahooIntradayData.candles.length} × ${yahooIntradayData.timeframe} bars)`
                  : 'Loading'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">Optional L2 / Broker (Angel One)</span>
              {angelStatus.connected ? (
                <span className="font-mono text-emerald-600 dark:text-emerald-400">
                  Connected ({angelStatus.clientCodeMasked})
                </span>
              ) : (
                <button
                  onClick={() => setActiveModule('data-connections')}
                  className="font-mono text-slate-600 dark:text-slate-300 hover:underline"
                >
                  {angelStatus.apiKeyConfigured
                    ? 'Optional · Connect Anytime →'
                    : 'Optional (Groww F&O Active)'}
                </button>
              )}
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">Cloud Database (Firestore)</span>
              <span
                className={`font-mono ${
                  firestoreReachable ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {firestoreReachable ? (user ? 'Connected & Signed In' : 'Reachable (Sign In)') : 'Offline'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">AI Council Engine (Server)</span>
              <span
                className={`font-mono ${
                  serverHealth.geminiConfigured
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {serverHealth.geminiConfigured ? 'Ready' : 'Key Required'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">Data Classification (Chart / F&amp;O)</span>
              <span className="font-mono text-slate-800 dark:text-slate-200">
                {candleClass} / {chainClass}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <span className="text-slate-600 dark:text-slate-400">Audit Gate · Alerts</span>
              <span className="font-mono text-rose-600 dark:text-rose-400">
                {liveAuditReport.criticalBlocked ? 'BLOCKED BY AUDIT' : 'CLEAR'} · {unreadNotificationCount} unread
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Explicitly Missing Inputs
            </div>
            <ul className="space-y-1 text-xs text-slate-500 dark:text-slate-400 list-disc pl-4">
              {assessment.missingDataFlags.map((flag, idx) => (
                <li key={idx}>{flag}</li>
              ))}
            </ul>
          </div>

          <button
            onClick={() => setActiveModule('data-connections')}
            className="w-full py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Manage Data Sources & Connections
          </button>
        </div>
      </div>

      {/* Live CM Movers & Sectoral Indices when cmmkt MCP connected */}
      {nseCmmktData?.connected && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {instrument} Top Movers (NSE Live CM MCP)
              </h3>
              <span className="text-xs font-mono text-slate-500">{nseCmmktData.nseTimestamp}</span>
            </div>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div className="space-y-1.5">
                <div className="font-medium text-emerald-600 dark:text-emerald-400">Top Gainers</div>
                {(nseCmmktData.movers[instrument]?.gainers ?? []).slice(0, 5).map((g) => (
                  <div key={g.symbol} className="flex items-center justify-between font-mono py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="font-sans font-medium">{g.symbol}</span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {g.ltp.toFixed(1)} (+{g.perChange.toFixed(2)}%)
                    </span>
                  </div>
                ))}
              </div>
              <div className="space-y-1.5">
                <div className="font-medium text-rose-600 dark:text-rose-400">Top Losers</div>
                {(nseCmmktData.movers[instrument]?.losers ?? []).slice(0, 5).map((l) => (
                  <div key={l.symbol} className="flex items-center justify-between font-mono py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="font-sans font-medium">{l.symbol}</span>
                    <span className="text-rose-600 dark:text-rose-400">
                      {l.ltp.toFixed(1)} ({l.perChange.toFixed(2)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                NSE Sectoral Pulse (Live CM MCP)
              </h3>
              <span className="text-xs font-mono text-slate-500">{nseCmmktData.indices.sectoral.length} sectors</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              {nseCmmktData.indices.sectoral.slice(0, 9).map((sec) => (
                <div
                  key={sec.indexName}
                  className="p-2 rounded border border-slate-200 dark:border-slate-800 font-mono"
                >
                  <div className="font-sans text-[11px] text-slate-500 truncate">{sec.indexName}</div>
                  <div className="flex items-baseline justify-between mt-0.5">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{sec.last.toFixed(0)}</span>
                    <span
                      className={
                        sec.percChange >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {sec.percChange >= 0 ? `+${sec.percChange.toFixed(2)}%` : `${sec.percChange.toFixed(2)}%`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Live Central Bank & Macro Releases (RBI + Fed RSS; consensus null until licensed feed) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Official Central-Bank, Exchange &amp; Macro News ({newsMacroData?.connectedSources.length ?? 0} Active Sources)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {newsMacroData?.disclosureNote ||
                'Anti-lookahead timestamp filtered (publishedAt <= asOf). Missing publishedAt remains null; consensus/surprise remain null.'}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono">
            {newsMacroData?.highImpactRiskWindow && (
              <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                HIGH-IMPACT MACRO WINDOW
              </span>
            )}
            <button
              type="button"
              onClick={() => setActiveModule('market-news')}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-sky-600 dark:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Open Full News &amp; FII/DII →
            </button>
            <button
              type="button"
              onClick={() => void refreshNewsMacro(true)}
              disabled={newsMacroLoading}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {newsMacroLoading ? 'Refreshing...' : 'Refresh Feeds'}
            </button>
          </div>
        </div>

        {newsMacroData?.unreachableSources && newsMacroData.unreachableSources.length > 0 && (
          <div className="text-[11px] font-mono text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded px-3 py-1.5">
            {newsMacroData.unreachableSources.length} endpoint(s) blocked/empty/timed out — inspect Source Health Matrix in Market News &amp; FII/DII tab.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 font-medium">Published (IST)</th>
                <th className="py-2 pr-4 font-medium">Source</th>
                <th className="py-2 pr-4 font-medium">Release Title</th>
                <th className="py-2 pr-4 font-medium">Category</th>
                <th className="py-2 pr-4 font-medium">Impact</th>
                <th className="py-2 font-medium">Direction</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {!newsMacroData || newsMacroData.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-slate-500 font-mono">
                    {newsMacroLoading
                      ? 'Probing official NSE, BSE, SEBI, RBI, Indian Gov, Fed, ECB & media feeds...'
                      : 'No verified public news items loaded.'}
                  </td>
                </tr>
              ) : (
                newsMacroData.items.slice(0, 8).map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2.5 pr-4 font-mono whitespace-nowrap">
                      {ev.publishedAt
                        ? new Date(ev.publishedAt).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: false,
                            timeZone: 'Asia/Kolkata',
                          })
                        : 'Not Provided'}
                    </td>
                    <td className="py-2.5 pr-4 whitespace-nowrap text-slate-600 dark:text-slate-400">
                      {ev.source}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100 max-w-md truncate">
                      {ev.title}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[11px] whitespace-nowrap">
                      {ev.category}
                    </td>
                    <td className="py-2.5 pr-4 font-mono">{ev.importance ?? ev.impact}</td>
                    <td className="py-2.5 font-mono text-slate-600 dark:text-slate-400">
                      {ev.causalImpactDirection ?? ev.sentiment}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
