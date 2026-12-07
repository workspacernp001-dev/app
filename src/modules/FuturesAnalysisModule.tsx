import React, { useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';

export function FuturesAnalysisModule() {
  const { instrument, setActiveModule, addManualTrade, getActiveFutures, getActiveSpotAnchor } = useApp();
  const spotAnchor = getActiveSpotAnchor(instrument);
  const { contracts, isLive, sourceLabel } = getActiveFutures(instrument);
  const [selectedSymbol, setSelectedSymbol] = useState(contracts[0]?.symbol || '');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [simAck, setSimAck] = useState(false);

  useEffect(() => {
    if (contracts.length > 0 && !contracts.some((c) => c.symbol === selectedSymbol)) {
      setSelectedSymbol(contracts[0].symbol);
    }
  }, [contracts, selectedSymbol]);

  const activeContract = contracts.find((c) => c.symbol === selectedSymbol) ?? contracts[0];
  const activeFuturesPrice = activeContract?.futuresPrice ?? null;
  const basisPts =
    activeContract && activeFuturesPrice !== null
      ? activeFuturesPrice - activeContract.spotPrice
      : null;
  const basisPct =
    activeContract && basisPts !== null && activeContract.spotPrice > 0
      ? (basisPts / activeContract.spotPrice) * 100
      : null;
  const annualizedCarry =
    activeContract && basisPct !== null
      ? (basisPct * (365 / Math.max(1, activeContract.daysToExpiry))).toFixed(2)
      : null;
  const spreadPts =
    activeContract && activeContract.ask !== null && activeContract.bid !== null
      ? activeContract.ask - activeContract.bid
      : null;

  const logSimulatedFuture = async (side: 'BUY' | 'SELL') => {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!activeContract || activeFuturesPrice === null || activeFuturesPrice <= 0) {
      setErrorMessage('Live futures LTP unavailable for this contract; cannot log a paper trade without an explicit price.');
      return;
    }
    try {
      await addManualTrade({
        instrument,
        contractSymbol: activeContract.symbol,
        segment: 'FUTURES',
        optionType: 'NONE',
        strike: 0,
        expiry: activeContract.expiry,
        side,
        quantity: activeContract.lotSize,
        lotSize: activeContract.lotSize,
        entryPrice: activeFuturesPrice,
        stopLoss: Number(
          (side === 'BUY' ? activeFuturesPrice - 120 : activeFuturesPrice + 120).toFixed(2)
        ),
        targetPrice: Number(
          (side === 'BUY' ? activeFuturesPrice + 220 : activeFuturesPrice - 220).toFixed(2)
        ),
        strategyTag: isLive ? `Futures Basis Research (${sourceLabel})` : 'Futures Basis Research (DEMO)',
        notes: `Logged from Futures Analysis (${activeContract.buildupType}).`,
        isDemoData: !isLive,
        allowDemoReplay: isLive ? false : simAck,
      });
      setStatusMessage(`Simulated ${side} 1 lot (${activeContract.lotSize} qty) added to Manual Paper Trading.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Safety Gate blocked paper order.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {sourceLabel} · {instrument} · Basis & Cost-of-Carry
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Index Futures Term Structure & Positioning
            </h2>
          </div>

          <div className="inline-flex items-center p-1 rounded-md bg-slate-200/70 dark:bg-slate-800">
            {contracts.map((c) => (
              <button
                key={c.symbol}
                onClick={() => setSelectedSymbol(c.symbol)}
                className={`px-3 py-1.5 text-xs font-mono rounded transition-colors ${
                  activeContract.symbol === c.symbol
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {c.expiry}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500">Futures LTP {isLive ? '(LIVE)' : '(DEMO)'}</div>
            <div className="text-xl font-mono font-semibold mt-1">
              {activeFuturesPrice !== null ? activeFuturesPrice.toFixed(2) : 'Unavailable'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              Spot Anchor {spotAnchor.isOfficialEod ? '(LIVE/NSE)' : '(DEMO)'}
            </div>
            <div className="text-xl font-mono font-semibold mt-1">{activeContract.spotPrice.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Premium / Basis</div>
            <div className="text-xl font-mono font-semibold mt-1">
              {basisPts !== null && basisPct !== null
                ? `${basisPts >= 0 ? `+${basisPts.toFixed(2)}` : basisPts.toFixed(2)} (${basisPct.toFixed(2)}%)`
                : 'Unavailable'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Annualized Carry</div>
            <div className="text-xl font-mono font-semibold mt-1">
              {annualizedCarry !== null ? `${annualizedCarry}% p.a.` : 'N/A'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              Bid-Ask Spread ({activeContract.depthAvailable ? 'L1 Depth' : 'No Depth'})
            </div>
            <div className="text-xl font-mono font-semibold mt-1">
              {spreadPts !== null ? `${spreadPts.toFixed(2)} pts` : 'Unavailable'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-1">
            <div className="text-xs text-slate-600 dark:text-slate-400 font-mono">
              Lot Size: {activeContract.lotSize} · OI: {(activeContract.openInterest / 100000).toFixed(2)}L · Positioning:{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">{activeContract.buildupType}</span>
            </div>
            {!isLive && (
              <label className="flex items-center gap-2 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simAck}
                  onChange={(e) => setSimAck(e.target.checked)}
                  className="rounded"
                />
                <span>Acknowledge SIMULATED futures pricing before manual paper trade</span>
              </label>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void logSimulatedFuture('BUY')}
              disabled={activeFuturesPrice === null}
              className="px-3 py-1.5 text-xs font-medium rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              Simulate Long Paper Entry
            </button>
            <button
              onClick={() => void logSimulatedFuture('SELL')}
              disabled={activeFuturesPrice === null}
              className="px-3 py-1.5 text-xs font-medium rounded bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-40"
            >
              Simulate Short Paper Entry
            </button>
          </div>
        </div>

        {errorMessage && (
          <div className="p-2.5 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
            Safety Gate Blocked: {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div className="p-2.5 rounded bg-slate-100 dark:bg-slate-800 text-xs flex items-center justify-between">
            <span>{statusMessage}</span>
            <button
              onClick={() => setActiveModule('manual-paper-trading')}
              className="text-sky-600 dark:text-sky-400 hover:underline font-medium"
            >
              Open Paper Ledger →
            </button>
          </div>
        )}
      </div>

      {/* All Expiries Comparison Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
          Expiry-Wise Futures Comparison ({instrument} · {sourceLabel})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950">
                <th className="py-2.5 px-4 font-medium">Contract</th>
                <th className="py-2.5 px-4 font-medium text-right">DTE</th>
                <th className="py-2.5 px-4 font-medium text-right">LTP</th>
                <th className="py-2.5 px-4 font-medium text-right">Change %</th>
                <th className="py-2.5 px-4 font-medium text-right">Basis</th>
                <th className="py-2.5 px-4 font-medium text-right">Volume</th>
                <th className="py-2.5 px-4 font-medium text-right">Open Interest</th>
                <th className="py-2.5 px-4 font-medium text-right">OI Δ %</th>
                <th className="py-2.5 px-4 font-medium">Buildup</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {contracts.map((c) => {
                const rowBasis = c.futuresPrice !== null ? c.futuresPrice - c.spotPrice : null;
                return (
                  <tr key={c.symbol} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono font-medium">{c.symbol}</td>
                    <td className="py-2.5 px-4 text-right font-mono">{c.daysToExpiry}</td>
                    <td className="py-2.5 px-4 text-right font-mono">
                      {c.futuresPrice !== null ? c.futuresPrice.toFixed(2) : 'N/A'}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono ${
                        c.changePct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {c.changePct >= 0 ? `+${c.changePct}%` : `${c.changePct}%`}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono">
                      {rowBasis !== null ? `${rowBasis >= 0 ? '+' : ''}${rowBasis.toFixed(2)}` : 'N/A'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono">{c.volume.toLocaleString('en-IN')}</td>
                    <td className="py-2.5 px-4 text-right font-mono">{(c.openInterest / 100000).toFixed(2)}L</td>
                    <td className="py-2.5 px-4 text-right font-mono">
                      {c.oiChangePct !== null ? `${c.oiChangePct}%` : 'N/A'}
                    </td>
                    <td className="py-2.5 px-4">{c.buildupType}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
