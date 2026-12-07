import React, { useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { DEMO_EXPIRIES, LOT_SIZES } from '../lib/demoMarketData';
import { calculateSimulatedCharges } from '../lib/quantEngine';
import type { PaperTrade } from '../types/domain';

export function ManualPaperTradingModule() {
  const {
    instrument,
    paperTrades,
    addManualTrade,
    evaluateTradeSafetyGate,
    partialExitTrade,
    closePaperTrade,
    updateTradeLevels,
    removePaperTrade,
    getActiveOptionChain,
    getActiveFutures,
    getActiveSpotAnchor,
    user,
  } = useApp();

  const activeChain = getActiveOptionChain(instrument);
  const activeFuts = getActiveFutures(instrument);
  const spotAnchor = getActiveSpotAnchor(instrument);
  const lotSize = activeChain.lotSize || LOT_SIZES[instrument];
  const atmRow = activeChain.rows.find((r) => r.isAtm) ?? activeChain.rows[0];

  const [segment, setSegment] = useState<'OPTION' | 'FUTURES' | 'INDEX'>('OPTION');
  const [optionType, setOptionType] = useState<'CE' | 'PE'>('CE');
  const [strike, setStrike] = useState(
    atmRow?.strike ??
      Math.round(spotAnchor.price / (instrument === 'NIFTY' ? 50 : 100)) *
        (instrument === 'NIFTY' ? 50 : 100)
  );
  const [expiry, setExpiry] = useState(activeChain.activeExpiry || DEMO_EXPIRIES[instrument][0].label);
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [lots, setLots] = useState(1);
  const [entryPrice, setEntryPrice] = useState(() => {
    const legLtp = optionType === 'CE' ? atmRow?.ce.ltp : atmRow?.pe.ltp;
    return legLtp && legLtp > 0 ? Number(legLtp.toFixed(2)) : 145;
  });
  const [stopLoss, setStopLoss] = useState(() => Number((entryPrice * 0.72).toFixed(2)));
  const [targetPrice, setTargetPrice] = useState(() => Number((entryPrice * 1.48).toFixed(2)));
  const [strategyTag, setStrategyTag] = useState('Discretionary Structure');
  const [notes, setNotes] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [simAckAccepted, setSimAckAccepted] = useState(false);

  // Sync strike/expiry/LTP cleanly from active market feed when instrument or segment switches
  const syncMarketPrice = (
    targetSegment = segment,
    targetOptType = optionType,
    targetStrike = strike,
    targetSide = side
  ) => {
    let refLtp = 0;
    if (targetSegment === 'OPTION') {
      const row =
        activeChain.rows.find((r) => r.strike === targetStrike) ??
        activeChain.rows.find((r) => r.isAtm) ??
        activeChain.rows[0];
      if (row) {
        setStrike(row.strike);
        refLtp = targetOptType === 'CE' ? row.ce.ltp : row.pe.ltp;
      }
      setExpiry(activeChain.activeExpiry || DEMO_EXPIRIES[instrument][0].label);
    } else if (targetSegment === 'FUTURES') {
      const front = activeFuts.contracts[0];
      if (front) {
        refLtp = front.futuresPrice ?? 0;
        setExpiry(front.expiry);
      }
    } else {
      refLtp = spotAnchor.price;
    }

    if (refLtp > 0) {
      const px = Number(refLtp.toFixed(2));
      setEntryPrice(px);
      if (targetSegment === 'OPTION') {
        setStopLoss(
          targetSide === 'BUY'
            ? Number(Math.max(0.5, px * 0.72).toFixed(2))
            : Number((px * 1.28).toFixed(2))
        );
        setTargetPrice(
          targetSide === 'BUY'
            ? Number((px * 1.5).toFixed(2))
            : Number(Math.max(0.5, px * 0.5).toFixed(2))
        );
      } else {
        const riskPts = instrument === 'NIFTY' ? 80 : 180;
        setStopLoss(
          targetSide === 'BUY' ? Number((px - riskPts).toFixed(2)) : Number((px + riskPts).toFixed(2))
        );
        setTargetPrice(
          targetSide === 'BUY'
            ? Number((px + riskPts * 2).toFixed(2))
            : Number((px - riskPts * 2).toFixed(2))
        );
      }
    }
  };

  useEffect(() => {
    const nextAtm = activeChain.rows.find((r) => r.isAtm) ?? activeChain.rows[0];
    syncMarketPrice(segment, optionType, nextAtm?.strike ?? strike, side);
  }, [instrument]);

  // Modal/inline action state for closing or partially exiting an open trade
  const [exitInputs, setExitInputs] = useState<
    Record<string, { price: string; qty: string; sl: string; tgt: string; note: string }>
  >({});

  const qty = lots * lotSize;
  const estCharges = calculateSimulatedCharges({
    segment,
    side,
    entryPrice,
    exitPrice: targetPrice,
    quantity: qty,
  });

  const isCurrentFeedDemo =
    segment === 'OPTION'
      ? !activeChain.isLive
      : segment === 'FUTURES'
      ? !activeFuts.isLive
      : !spotAnchor.isOfficialEod;

  const contractSymbolPreview =
    segment === 'OPTION'
      ? `${instrument} ${strike} ${optionType}`
      : segment === 'FUTURES'
      ? `${instrument} FUT (${expiry})`
      : `${instrument} SPOT SIM`;

  const safetyGatePreview = evaluateTradeSafetyGate(
    {
      instrument,
      contractSymbol: contractSymbolPreview,
      segment,
      optionType: segment === 'OPTION' ? optionType : 'NONE',
      strike: segment === 'OPTION' ? strike : 0,
      expiry,
      side,
      quantity: qty,
      lotSize,
      entryPrice,
      stopLoss,
      targetPrice,
      strategyTag,
      notes,
      isDemoData: isCurrentFeedDemo,
      allowDemoReplay: simAckAccepted,
    },
    'manual'
  );

  const handleCreateTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);
    try {
      await addManualTrade({
        instrument,
        contractSymbol: contractSymbolPreview,
        segment,
        optionType: segment === 'OPTION' ? optionType : 'NONE',
        strike: segment === 'OPTION' ? strike : 0,
        expiry,
        side,
        quantity: qty,
        lotSize,
        entryPrice,
        stopLoss,
        targetPrice,
        strategyTag,
        notes,
        isDemoData: isCurrentFeedDemo,
        allowDemoReplay: simAckAccepted,
      });
      setNotes('');
      setSubmitSuccess(`Logged ${side} ${contractSymbolPreview} (${qty} qty) to Manual Paper Ledger.`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Safety Gate blocked paper order.');
    }
  };

  const getDraft = (t: PaperTrade) =>
    exitInputs[t.id] ?? {
      price: String(t.entryPrice),
      qty: String(Math.max(t.lotSize, Math.floor(t.quantity / 2))),
      sl: String(t.stopLoss),
      tgt: String(t.targetPrice),
      note: t.notes,
    };

  const setDraftField = (tradeId: string, t: PaperTrade, field: string, value: string) => {
    const cur = getDraft(t);
    setExitInputs((prev) => ({
      ...prev,
      [tradeId]: { ...cur, [field]: value },
    }));
  };

  const manualTrades = paperTrades.filter((t) => t.mode === 'manual');
  const openTrades = manualTrades.filter((t) => t.status !== 'CLOSED');
  const closedTrades = manualTrades.filter((t) => t.status === 'CLOSED');

  return (
    <div className="space-y-6">
      {/* Entry Form */}
      <form
        onSubmit={handleCreateTrade}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Simulated Ledger Only · {user ? 'Synced to Cloud Firestore' : 'Local Session (Sign in to save permanently)'}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Manual Paper Trade Entry ({instrument})
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
            <button
              type="button"
              onClick={() => syncMarketPrice()}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-sans font-medium"
            >
              Sync Active {segment} LTP
            </button>
            <span>
              1 Lot = {lotSize} Qty · Est. Fees: ₹{estCharges.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">Segment</label>
            <select
              value={segment}
              onChange={(e) => setSegment(e.target.value as 'OPTION' | 'FUTURES' | 'INDEX')}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="OPTION">Option</option>
              <option value="FUTURES">Futures</option>
              <option value="INDEX">Index Sim</option>
            </select>
          </div>

          {segment === 'OPTION' && (
            <>
              <div>
                <label className="block text-slate-500 mb-1">Type</label>
                <select
                  value={optionType}
                  onChange={(e) => setOptionType(e.target.value as 'CE' | 'PE')}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                >
                  <option value="CE">CE</option>
                  <option value="PE">PE</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Strike</label>
                <input
                  type="number"
                  value={strike}
                  onChange={(e) => setStrike(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-slate-500 mb-1">Expiry</label>
            <select
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            >
              {(activeChain.expiries.length ? activeChain.expiries : DEMO_EXPIRIES[instrument]).map((exp) => (
                <option key={exp.label} value={exp.label}>
                  {exp.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-500 mb-1">Side</label>
            <select
              value={side}
              onChange={(e) => setSide(e.target.value as 'BUY' | 'SELL')}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            >
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-500 mb-1">Lots ({qty} qty)</label>
            <input
              type="number"
              min={1}
              max={100}
              value={lots}
              onChange={(e) => setLots(Math.max(1, Number(e.target.value)))}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>

          <div>
            <label className="block text-slate-500 mb-1">Entry Price</label>
            <input
              type="number"
              step="0.05"
              value={entryPrice}
              onChange={(e) => setEntryPrice(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>

          <div>
            <label className="block text-slate-500 mb-1">Stop Loss</label>
            <input
              type="number"
              step="0.05"
              value={stopLoss}
              onChange={(e) => setStopLoss(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>

          <div>
            <label className="block text-slate-500 mb-1">Target</label>
            <input
              type="number"
              step="0.05"
              value={targetPrice}
              onChange={(e) => setTargetPrice(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-slate-500 mb-1">Strategy Tag</label>
            <input
              type="text"
              value={strategyTag}
              onChange={(e) => setStrategyTag(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        {isCurrentFeedDemo && (
          <label className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded px-3 py-2 cursor-pointer">
            <input
              type="checkbox"
              checked={simAckAccepted}
              onChange={(e) => setSimAckAccepted(e.target.checked)}
              className="rounded"
            />
            <span>
              Acknowledge Simulation Mode: Current {segment} feed is simulated/non-live; check to allow explicit paper replay.
            </span>
          </label>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Trade rationale, market structure & risk notes..."
            className="flex-1 min-w-[240px] px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={!safetyGatePreview.allowed}
            className="px-4 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-40"
          >
            Log Simulated Entry
          </button>
        </div>

        <div
          className={`p-2.5 rounded border text-xs ${
            safetyGatePreview.allowed
              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300'
              : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="font-mono font-semibold">
            Safety Gate Pre-Check: {safetyGatePreview.allowed ? 'PASS' : 'BLOCKED'}
          </div>
          {safetyGatePreview.blockedReasons.length > 0 && (
            <div className="mt-0.5">{safetyGatePreview.blockedReasons.join(' | ')}</div>
          )}
          {safetyGatePreview.warnings.length > 0 && (
            <div className="mt-0.5 text-amber-700 dark:text-amber-300">
              Warnings: {safetyGatePreview.warnings.join(' · ')}
            </div>
          )}
        </div>

        {submitError && (
          <div className="p-2.5 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
            Order Rejected by Safety Gate: {submitError}
          </div>
        )}
        {submitSuccess && (
          <div className="p-2.5 rounded bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
            {submitSuccess}
          </div>
        )}
      </form>

      {/* Open / Partial Positions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Open & Partially Exited Positions ({openTrades.length})</h3>
          <span className="text-xs text-slate-500">Supports partial exits, SL/target edits, and simulated close</span>
        </div>

        {openTrades.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No open simulated positions. Log an entry above or send a contract from Futures / Options Analysis.
          </p>
        ) : (
          <div className="space-y-4">
            {openTrades.map((t) => {
              const draft = getDraft(t);
              return (
                <div
                  key={t.id}
                  className="p-4 rounded-md border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {t.side} {t.contractSymbol} · Qty {t.quantity} · Entry ₹{t.entryPrice.toFixed(2)} · Status: {t.status}
                    </div>
                    <div className="font-mono text-slate-500">
                      Realized Partial Net: ₹{t.netPnl.toFixed(2)} · Tag: {t.strategyTag}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                    <div>
                      <label className="text-[11px] text-slate-500">Exit Price</label>
                      <input
                        type="number"
                        step="0.05"
                        value={draft.price}
                        onChange={(e) => setDraftField(t.id, t, 'price', e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">Partial Qty</label>
                      <input
                        type="number"
                        value={draft.qty}
                        onChange={(e) => setDraftField(t.id, t, 'qty', e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">Stop Loss</label>
                      <input
                        type="number"
                        step="0.05"
                        value={draft.sl}
                        onChange={(e) => setDraftField(t.id, t, 'sl', e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">Target</label>
                      <input
                        type="number"
                        step="0.05"
                        value={draft.tgt}
                        onChange={(e) => setDraftField(t.id, t, 'tgt', e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">Notes</label>
                      <input
                        type="text"
                        value={draft.note}
                        onChange={(e) => setDraftField(t.id, t, 'note', e.target.value)}
                        className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        updateTradeLevels(t.id, Number(draft.sl), Number(draft.tgt), draft.note)
                      }
                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Save Adjustments
                    </button>
                    {t.quantity > t.lotSize && (
                      <button
                        type="button"
                        onClick={() => partialExitTrade(t, Number(draft.qty), Number(draft.price))}
                        className="px-2.5 py-1 rounded border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                      >
                        Partial Exit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => closePaperTrade(t, Number(draft.price), draft.note)}
                      className="px-2.5 py-1 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                    >
                      Close Position
                    </button>
                    <button
                      type="button"
                      onClick={() => removePaperTrade(t.id)}
                      className="ml-auto text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Closed Trades Ledger */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Closed Manual Paper Trades ({closedTrades.length})</h3>
          <span className="text-xs text-slate-500">Locked upon close for audit integrity</span>
        </div>
        {closedTrades.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No closed manual paper trades yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 bg-slate-50 dark:bg-slate-950">
                  <th className="py-2.5 px-4 font-medium">Contract</th>
                  <th className="py-2.5 px-4 font-medium">Side</th>
                  <th className="py-2.5 px-4 font-medium text-right">Qty</th>
                  <th className="py-2.5 px-4 font-medium text-right">Entry</th>
                  <th className="py-2.5 px-4 font-medium text-right">Exit</th>
                  <th className="py-2.5 px-4 font-medium text-right">Charges</th>
                  <th className="py-2.5 px-4 font-medium text-right">Net P&L</th>
                  <th className="py-2.5 px-4 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                {closedTrades.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 px-4 font-sans font-medium">{t.contractSymbol}</td>
                    <td className="py-2.5 px-4">{t.side}</td>
                    <td className="py-2.5 px-4 text-right">{t.quantity}</td>
                    <td className="py-2.5 px-4 text-right">₹{t.entryPrice.toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right">₹{t.exitPrice.toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right">₹{t.transactionCosts.toFixed(2)}</td>
                    <td
                      className={`py-2.5 px-4 text-right font-semibold ${
                        t.netPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      ₹{t.netPnl.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 font-sans text-slate-500 max-w-xs truncate">{t.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
