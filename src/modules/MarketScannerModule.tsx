import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import {
  computeAtmOptionRecommendation,
  computeQuantAssessment,
  computeSmartMoneyAndOrderFlow,
} from '../lib/quantEngine';
import type { InstrumentSymbol } from '../types/domain';

type ScannerView = 'indices' | 'futures' | 'options' | 'option-chains';

export function MarketScannerModule() {
  const {
    timeframe,
    setInstrument,
    setActiveModule,
    setSelectedOptionStrike,
    setSelectedOptionType,
    liveAuditReport,
    nseMcpData,
    yahooIntradayData,
    growwChartData,
    growwChainData,
    angelStatus,
    getActiveCandles,
    getActiveSpotAnchor,
    getActiveFutures,
    getActiveOptionChain,
  } = useApp();
  const [view, setView] = useState<ScannerView>('indices');
  const [searchQuery, setSearchQuery] = useState('');

  const instruments: InstrumentSymbol[] = ['NIFTY', 'BANKNIFTY'];

  const indexScans = instruments.map((inst) => {
    const { candles, isOfficialEod } = getActiveCandles(inst, timeframe, 100);
    const spotAnchor = getActiveSpotAnchor(inst);
    const { contracts: futs, isLive: isLiveFut, sourceLabel: futsSource } = getActiveFutures(inst);
    const { rows: chain, isLive: isLiveFno, activeExpiry, dte, lotSize, sourceLabel: chainSource } = getActiveOptionChain(inst);
    const basisPct =
      futs[0]?.futuresPrice !== null && futs[0]?.futuresPrice !== undefined && futs[0].spotPrice > 0
        ? ((futs[0].futuresPrice - futs[0].spotPrice) / futs[0].spotPrice) * 100
        : 0;
    const quant = computeQuantAssessment({
      instrument: inst,
      timeframe,
      candles,
      optionChain: chain,
      futuresBasisPct: basisPct,
      isDemoData: !isOfficialEod && !isLiveFno,
    });
    const smc = computeSmartMoneyAndOrderFlow({
      candles,
      frontFuture: futs[0],
      optionChain: chain,
    });
    const atmRec = computeAtmOptionRecommendation({
      instrument: inst,
      timeframe,
      spotPrice: spotAnchor.price || quant.indicators.lastClose,
      expiry: activeExpiry,
      dte,
      lotSize,
      optionChain: chain,
      indicators: quant.indicators,
      smc,
      isLiveOptions: isLiveFno,
    });
    return { inst, quant, smc, atmRec, spot: spotAnchor.price, isOfficialEod, chain, futs, isLiveFno, isLiveFut, futsSource, chainSource, activeExpiry };
  });

  const anyLiveFno = indexScans.some((s) => s.isLiveFno);
  const anyLiveCharts = Boolean(growwChartData?.connected || (yahooIntradayData?.connected && timeframe !== '1d'));
  const allFutures = indexScans.flatMap((s) => s.futs);
  const allOptions = indexScans.flatMap((s) =>
    s.chain.flatMap((row) => [
      { inst: s.inst, leg: row.ce },
      { inst: s.inst, leg: row.pe },
    ])
  );

  const filteredFutures = allFutures.filter((f) =>
    f.symbol.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const filteredOptions = allOptions.filter((o) =>
    `${o.inst} ${o.leg.strike} ${o.leg.optionType}`.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const pipelineStages = [
    {
      step: '01',
      name: 'Collect Market Data',
      status: angelStatus.connected
        ? `Live Angel One NFO + ${timeframe} Spot Connected`
        : anyLiveFno && anyLiveCharts
        ? `Groww Live NSE (${timeframe} Charts + F&O Chains)`
        : anyLiveCharts
        ? `Real ${timeframe} Spot + NSE CM · F&O DEMO`
        : nseMcpData?.connected
        ? `NSE EOD Connected (${nseMcpData.asOfDate}) · F&O DEMO`
        : 'DEMO Snapshot Active · Live F&O Not Connected',
    },
    { step: '02', name: 'Quantitative Universe Scan', status: `2 Indices · ${allFutures.length} Futures · ${allOptions.length} Option Legs` },
    { step: '03', name: 'Candidate Shortlisting', status: 'Filtered by Liquidity & Structure' },
    { step: '04', name: 'Multi-TF & Greeks Check', status: `Active Interval: ${timeframe}` },
    { step: '05', name: 'AI Council Review', status: 'On-Demand Server Evaluation Ready' },
    {
      step: '06',
      name: 'Independent Risk & Audit Gate',
      status: liveAuditReport.criticalBlocked ? 'BLOCKED (No Live F&O Feed)' : 'Clear (AUD-06B Passed)',
    },
    { step: '07', name: 'Final Output', status: anyLiveFno ? 'Live Research Scoring Active' : 'WAIT / NO TRADE (Research Only)' },
  ];

  return (
    <div className="space-y-6">
      {/* Coverage & Freshness Disclosure */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Coverage: 2 Indices ({anyLiveCharts ? `Groww Live ${timeframe} Charts` : 'NSE EOD/CM Spot'}) ·{' '}
              {angelStatus.connected
                ? 'LIVE Angel One F&O (±7 ATM)'
                : anyLiveFno || growwChainData?.connected
                ? 'LIVE Groww NSE Option Chains & Futures (±7 ATM)'
                : 'F&O Option Chains DEMO (±7 ATM)'}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-1">
              Multi-Stage Derivatives Market Scanner
            </h2>
          </div>
          <div className="text-xs font-mono text-slate-600 dark:text-slate-400 text-right">
            <div>
              {growwChartData?.connected
                ? `Groww Chart (${timeframe}): ${growwChartData.candles[growwChartData.candles.length - 1]?.timestamp ?? 'Active'}`
                : yahooIntradayData?.connected && timeframe !== '1d'
                ? `Intraday Spot (${timeframe}): ${yahooIntradayData.candles[yahooIntradayData.candles.length - 1]?.timestamp ?? 'Active'}`
                : `NSE EOD: ${nseMcpData?.asOfDate ?? 'DEMO'}`}
            </div>
            <div className="text-amber-700 dark:text-amber-400">
              {angelStatus.connected
                ? 'Missing: FII/DII Participant OI'
                : anyLiveFno
                ? 'Missing: 5-Level L2 Order Depth, FII/DII Participant OI'
                : 'Missing: Live F&O Option Chain / Tick Depth, FII/DII OI'}
            </div>
          </div>
        </div>

        {/* 7-stage scanner pipeline */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          {pipelineStages.map((st) => (
            <div
              key={st.step}
              className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-1"
            >
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Stage {st.step}
              </div>
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100">{st.name}</div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400">{st.status}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Scanner Tabs & Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-md bg-slate-200/70 dark:bg-slate-800">
          {(
            [
              { id: 'indices', label: 'Indices' },
              { id: 'futures', label: 'Futures' },
              { id: 'options', label: 'Individual Options' },
              { id: 'option-chains', label: 'Option Chains' },
            ] as { id: ScannerView; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setView(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                view === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {(view === 'futures' || view === 'options') && (
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter symbol or strike..."
            className="px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-56"
          />
        )}
      </div>

      {/* View 1: Indices */}
      {view === 'indices' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950">
                  <th className="py-3 px-4 font-medium">
                    Index ({anyLiveCharts ? 'Groww LIVE' : nseMcpData?.connected ? 'NSE EOD' : 'DEMO'})
                  </th>
                  <th className="py-3 px-4 font-medium text-right">Spot</th>
                  <th className="py-3 px-4 font-medium text-right">Directional Score</th>
                  <th className="py-3 px-4 font-medium text-right">SMC Score</th>
                  <th className="py-3 px-4 font-medium">AMD / Reaction</th>
                  <th className="py-3 px-4 font-medium">ATM Option Stance</th>
                  <th className="py-3 px-4 font-medium">Final Gate</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {indexScans.map(({ inst, quant, smc, atmRec, spot }) => (
                  <tr key={inst} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                      {inst} ({timeframe})
                    </td>
                    <td className="py-3 px-4 text-right font-mono">{spot.toFixed(2)}</td>
                    <td className="py-3 px-4 text-right font-mono">
                      {quant.directionalScore > 0 ? `+${quant.directionalScore}` : quant.directionalScore}
                    </td>
                    <td className="py-3 px-4 text-right font-mono">
                      {smc.confluenceScore > 0 ? `+${smc.confluenceScore}` : smc.confluenceScore}
                    </td>
                    <td className="py-3 px-4 text-[11px] font-mono">
                      {smc.amd.phase} · {smc.liquidityReaction.state.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 font-mono">
                      <span
                        className={
                          atmRec.action === 'BUY ATM CE'
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : atmRec.action === 'BUY ATM PE'
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-amber-600 dark:text-amber-400'
                        }
                      >
                        {atmRec.action} ({atmRec.atmStrike})
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-amber-700 dark:text-amber-400">{quant.verdict}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => {
                          setInstrument(inst);
                          setActiveModule('index-analysis');
                        }}
                        className="text-sky-600 dark:text-sky-400 hover:underline font-medium"
                      >
                        Analyze →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* View 2: Futures */}
      {view === 'futures' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950">
                  <th className="py-3 px-4 font-medium">
                    Contract ({angelStatus.connected ? 'Angel One LIVE' : anyLiveFno ? 'Groww LIVE' : 'DEMO'})
                  </th>
                  <th className="py-3 px-4 font-medium">Expiry (DTE)</th>
                  <th className="py-3 px-4 font-medium text-right">Futures LTP</th>
                  <th className="py-3 px-4 font-medium text-right">Basis</th>
                  <th className="py-3 px-4 font-medium text-right">OI Change</th>
                  <th className="py-3 px-4 font-medium">Positioning</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredFutures.map((f) => {
                  const fBasis = f.futuresPrice !== null ? f.futuresPrice - f.spotPrice : null;
                  return (
                    <tr key={f.symbol} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold">{f.symbol}</td>
                      <td className="py-3 px-4 font-mono">
                        {f.expiry} ({f.daysToExpiry}d)
                      </td>
                      <td className="py-3 px-4 text-right font-mono">
                        {f.futuresPrice !== null ? f.futuresPrice.toFixed(2) : 'N/A'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono">
                        {fBasis !== null ? `${fBasis >= 0 ? '+' : ''}${fBasis.toFixed(2)}` : 'N/A'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono">
                        {f.oiChangePct !== null
                          ? `${f.oiChangePct > 0 ? `+${f.oiChangePct}%` : `${f.oiChangePct}%`}`
                          : 'N/A'}
                      </td>
                      <td className="py-3 px-4">{f.buildupType}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => {
                            setInstrument(f.instrument);
                            setActiveModule('futures-analysis');
                          }}
                          className="text-sky-600 dark:text-sky-400 hover:underline font-medium"
                        >
                          Inspect →
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* View 3: Individual Options */}
      {view === 'options' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950">
                  <th className="py-3 px-4 font-medium">
                    Option Contract ({angelStatus.connected ? 'Angel One LIVE' : anyLiveFno ? 'Groww LIVE' : 'DEMO'})
                  </th>
                  <th className="py-3 px-4 font-medium text-right">LTP</th>
                  <th className="py-3 px-4 font-medium text-right">IV %</th>
                  <th className="py-3 px-4 font-medium text-right">Delta (Δ)</th>
                  <th className="py-3 px-4 font-medium text-right">Gamma (Γ)</th>
                  <th className="py-3 px-4 font-medium text-right">Theta (Θ)</th>
                  <th className="py-3 px-4 font-medium text-right">Vega (ν)</th>
                  <th className="py-3 px-4 font-medium text-right">Spread %</th>
                  <th className="py-3 px-4 font-medium text-right">OI</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredOptions.slice(0, 20).map(({ inst, leg }) => (
                  <tr
                    key={`${inst}-${leg.strike}-${leg.optionType}`}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-2.5 px-4 font-mono font-medium">
                      {inst} {leg.strike} {leg.optionType} ({leg.expiry})
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono">{leg.ltp.toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right font-mono">{leg.iv.toFixed(2)}%</td>
                    <td className="py-2.5 px-4 text-right font-mono">{leg.delta.toFixed(3)}</td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-500 dark:text-slate-400">
                      {leg.gamma.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-rose-600 dark:text-rose-400">
                      {leg.theta.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-500 dark:text-slate-400">
                      {leg.vega.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono">
                      {leg.spreadPct !== null && Number.isFinite(leg.spreadPct)
                        ? `${leg.spreadPct.toFixed(2)}%`
                        : 'N/A'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono">{(leg.oi / 100000).toFixed(2)}L</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={() => {
                          setInstrument(inst);
                          setSelectedOptionStrike(leg.strike);
                          setSelectedOptionType(leg.optionType);
                          setActiveModule('individual-options');
                        }}
                        className="text-sky-600 dark:text-sky-400 hover:underline font-medium"
                      >
                        Analyze Contract →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* View 4: Option Chains Summary */}
      {view === 'option-chains' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {indexScans.map(({ inst, chain, isLiveFno, activeExpiry }) => {
            const callOi = chain.reduce((a, r) => a + r.ce.oi, 0);
            const putOi = chain.reduce((a, r) => a + r.pe.oi, 0);
            const pcr = callOi > 0 ? putOi / callOi : 0;
            const atm = chain.find((r) => r.isAtm);
            return (
              <div
                key={inst}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">
                    {inst} Option Chain Summary{' '}
                    {isLiveFno
                      ? angelStatus.connected
                        ? '(LIVE Angel One)'
                        : '(LIVE Groww NSE)'
                      : '(DEMO)'}
                  </h3>
                  <span className="text-xs font-mono text-slate-500">{activeExpiry}</span>
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs font-mono pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="text-slate-500">PCR (OI)</div>
                    <div className="text-base font-semibold mt-0.5">{pcr.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">ATM Strike</div>
                    <div className="text-base font-semibold mt-0.5">{atm?.strike ?? '-'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">ATM Straddle</div>
                    <div className="text-base font-semibold mt-0.5">
                      {atm ? (atm.ce.ltp + atm.pe.ltp).toFixed(1) : '-'}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setInstrument(inst);
                    setActiveModule('options-chain');
                  }}
                  className="w-full py-2 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Open Full {inst} Option Chain →
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
