import React, { useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { getDemoOptionCandles } from '../lib/demoMarketData';
import { computeBlackScholesGreeks } from '../lib/quantEngine';
import { CandlestickChart, PayoffChart } from '../components/charts/MarketCharts';
import type { Candle } from '../types/domain';

export function IndividualOptionsModule() {
  const {
    instrument,
    timeframe,
    setTimeframe,
    selectedExpiry,
    selectedOptionStrike,
    setSelectedOptionStrike,
    selectedOptionType,
    setSelectedOptionType,
    addManualTrade,
    setActiveModule,
    getActiveCandles,
    getActiveSpotAnchor,
    getActiveOptionChain,
    fetchAngelContractCandles,
    angelStatus,
  } = useApp();

  const spotAnchor = getActiveSpotAnchor(instrument);
  const {
    rows,
    dte: activeDte,
    lotSize: activeLotSize,
    isLive: isLiveOption,
    sourceLabel: optionSourceLabel,
  } = getActiveOptionChain(instrument, selectedExpiry);
  const atmRow = rows.find((r) => r.isAtm) ?? rows[Math.floor(rows.length / 2)];
  const activeStrike = selectedOptionStrike ?? atmRow.strike;
  const activeRow = rows.find((r) => r.strike === activeStrike) ?? atmRow;
  const leg = selectedOptionType === 'CE' ? activeRow.ce : activeRow.pe;

  const spot = spotAnchor.price;

  // Interactive BSM "What-If" Simulator Controls
  const [simSpotShift, setSimSpotShift] = useState(0);
  const [simIvShift, setSimIvShift] = useState(0);
  const [simDaysElapsed, setSimDaysElapsed] = useState(0);
  const [simSide, setSimSide] = useState<'BUY' | 'SELL'>('BUY');
  const [showOptionEma, setShowOptionEma] = useState(true);
  const [showOptionVwap, setShowOptionVwap] = useState(true);
  const [tradeFeedback, setTradeFeedback] = useState<string | null>(null);
  const [liveContractCandles, setLiveContractCandles] = useState<Candle[] | null>(null);
  const [simAck, setSimAck] = useState(false);

  useEffect(() => {
    let active = true;
    if (angelStatus.connected && leg.symbolToken) {
      fetchAngelContractCandles(leg.symbolToken, 'NFO', timeframe).then((data) => {
        if (active) setLiveContractCandles(data && data.length > 0 ? data : null);
      });
    } else {
      setLiveContractCandles(null);
    }
    return () => {
      active = false;
    };
  }, [angelStatus.connected, leg.symbolToken, timeframe]);

  const { candles: underlyingCandles, isOfficialEod: isOfficialUnderlying } = getActiveCandles(
    instrument,
    timeframe,
    100
  );
  const optionCandles =
    liveContractCandles ??
    getDemoOptionCandles({
      underlyingCandles,
      strike: leg.strike,
      optionType: leg.optionType,
      dteDays: activeDte,
      ivPct: leg.iv,
    });
  const isLiveOptionChart = Boolean(liveContractCandles && liveContractCandles.length > 0);

  useEffect(() => {
    setSimSpotShift(0);
    setSimIvShift(0);
    setSimDaysElapsed(0);
  }, [activeStrike, selectedOptionType, instrument]);

  const simSpot = spot + simSpotShift;
  const simIv = Math.max(0.05, leg.iv / 100 + simIvShift / 100);
  const simDte = Math.max(0.05, activeDte - simDaysElapsed);
  const simGreeks = computeBlackScholesGreeks(
    simSpot,
    leg.strike,
    simDte / 365,
    0.0675,
    simIv,
    leg.optionType
  );

  const strikeDistancePct = (((leg.strike - spot) / spot) * 100).toFixed(2);
  const lotSize = leg.lotSize || activeLotSize;

  const handleLogOptionPaperTrade = async () => {
    const sl =
      simSide === 'BUY'
        ? Number(Math.max(1, leg.ltp * 0.72).toFixed(2))
        : Number((leg.ltp * 1.3).toFixed(2));
    const target =
      simSide === 'BUY'
        ? Number((leg.ltp * 1.45).toFixed(2))
        : Number(Math.max(1, leg.ltp * 0.55).toFixed(2));

    try {
      await addManualTrade({
        instrument,
        contractSymbol: leg.tradingSymbol || `${instrument} ${leg.strike} ${leg.optionType}`,
        segment: 'OPTION',
        optionType: leg.optionType,
        strike: leg.strike,
        expiry: leg.expiry,
        side: simSide,
        quantity: lotSize,
        lotSize,
        entryPrice: leg.ltp,
        stopLoss: sl,
        targetPrice: target,
        strategyTag: isLiveOption ? `Option Contract Analysis (${optionSourceLabel})` : 'Option Contract Analysis (DEMO)',
        notes: `IV ${leg.iv.toFixed(1)}%, Delta ${leg.delta.toFixed(3)}, Spread ${
          leg.spreadPct !== null ? `${leg.spreadPct.toFixed(2)}%` : 'N/A (No L1 Depth)'
        }.`,
        isDemoData: !isLiveOption,
        allowDemoReplay: isLiveOption ? false : simAck,
      });
      setTradeFeedback(`Logged ${simSide} ${instrument} ${leg.strike} ${leg.optionType} (1 lot = ${lotSize} qty) to Manual Paper Trading.`);
    } catch (err) {
      setTradeFeedback(`Safety Gate Blocked: ${err instanceof Error ? err.message : 'Order rejected'}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Contract Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {optionSourceLabel} · {leg.expiry} ({activeDte} DTE) · Lot Size {lotSize}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {leg.tradingSymbol || `${instrument} ${leg.strike} ${leg.optionType}`} — Deep Contract Analytics
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={leg.strike}
              onChange={(e) => setSelectedOptionStrike(Number(e.target.value))}
              className="px-3 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {rows.map((r) => (
                <option key={r.strike} value={r.strike}>
                  Strike {r.strike} {r.isAtm ? '(ATM)' : ''}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800">
              {(['CE', 'PE'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setSelectedOptionType(t)}
                  className={`px-3 py-1 text-xs font-mono rounded ${
                    selectedOptionType === t
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Greeks & Execution Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          {[
            { label: isLiveOption ? 'LTP (LIVE)' : 'LTP (DEMO)', val: `₹${leg.ltp.toFixed(2)}` },
            {
              label: 'Bid / Ask',
              val:
                leg.bid !== null && leg.ask !== null
                  ? `${leg.bid.toFixed(1)} / ${leg.ask.toFixed(1)}`
                  : 'Unavailable',
            },
            {
              label: 'Spread %',
              val:
                leg.spreadPct !== null && Number.isFinite(leg.spreadPct)
                  ? `${leg.spreadPct.toFixed(2)}%`
                  : 'Unavailable',
            },
            { label: 'IV %', val: `${leg.iv.toFixed(2)}%` },
            { label: 'Delta (Δ)', val: leg.delta.toFixed(4) },
            { label: 'Gamma (Γ)', val: leg.gamma.toFixed(5) },
            { label: 'Theta / Day', val: `₹${leg.theta.toFixed(2)}` },
            { label: 'Strike Dist.', val: `${strikeDistancePct}%` },
          ].map((m) => (
            <div key={m.label} className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">{m.label}</div>
              <div className="text-sm font-mono font-semibold mt-0.5">{m.val}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Option Contract Candlestick Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {isLiveOptionChart
                ? `LIVE Angel One NFO Contract Candles (${timeframe}) · Token ${leg.symbolToken}`
                : `BSM-Reconstructed Option Premium Curve (${timeframe}) · Derived from ${
                    isOfficialUnderlying ? `Real Spot Underlying (${timeframe})` : 'Spot-Anchored DEMO Underlying'
                  } + ${isLiveOption ? 'Live Market-IV' : 'IV Skew'}`}
            </div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {instrument} {leg.strike} {leg.optionType} ({leg.expiry}) — Premium OHLC & VWAP Chart
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="inline-flex items-center p-0.5 rounded bg-slate-200/70 dark:bg-slate-800 font-mono">
              {(['5m', '15m', '1h', '1d'] as const).map((tf) => (
                <button
                  key={tf}
                  onClick={() => setTimeframe(tf)}
                  className={`px-2 py-0.5 rounded ${
                    timeframe === tf
                      ? 'bg-white dark:bg-slate-900 font-semibold text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showOptionEma}
                onChange={(e) => setShowOptionEma(e.target.checked)}
                className="rounded"
              />
              <span>EMA 9/21</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showOptionVwap}
                onChange={(e) => setShowOptionVwap(e.target.checked)}
                className="rounded"
              />
              <span>VWAP</span>
            </label>
          </div>
        </div>

        <CandlestickChart
          candles={optionCandles}
          height={300}
          showEma={showOptionEma}
          showVwap={showOptionVwap}
        />
      </div>

      {/* Interactive BSM What-If Simulator + Expiry Payoff */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Interactive Black-Scholes-Merton Scenario Simulator
          </h3>

          <div className="space-y-3 text-xs">
            <div>
              <div className="flex justify-between mb-1">
                <span>Underlying Spot Shift</span>
                <span className="font-mono">
                  {simSpotShift >= 0 ? `+${simSpotShift}` : simSpotShift} pts ({simSpot.toFixed(1)})
                </span>
              </div>
              <input
                type="range"
                min={-600}
                max={600}
                step={25}
                value={simSpotShift}
                onChange={(e) => setSimSpotShift(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span>Implied Volatility Shift</span>
                <span className="font-mono">
                  {simIvShift >= 0 ? `+${simIvShift}%` : `${simIvShift}%`} (New IV: {(simIv * 100).toFixed(1)}%)
                </span>
              </div>
              <input
                type="range"
                min={-6}
                max={10}
                step={0.5}
                value={simIvShift}
                onChange={(e) => setSimIvShift(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span>Time Decay (Days Elapsed)</span>
                <span className="font-mono">
                  +{simDaysElapsed}d ({simDte.toFixed(1)} DTE left)
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(1, activeDte - 1)}
                step={1}
                value={simDaysElapsed}
                onChange={(e) => setSimDaysElapsed(Number(e.target.value))}
                className="w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 font-mono text-xs">
            <div>
              <div className="text-slate-500">Projected Price</div>
              <div className="text-base font-semibold mt-0.5">₹{simGreeks.price.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-slate-500">Simulated P&L / Lot</div>
              <div
                className={`text-base font-semibold mt-0.5 ${
                  (simSide === 'BUY' ? simGreeks.price - leg.ltp : leg.ltp - simGreeks.price) >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                ₹{((simSide === 'BUY' ? simGreeks.price - leg.ltp : leg.ltp - simGreeks.price) * lotSize).toFixed(0)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">New Delta / Vega</div>
              <div className="text-base font-semibold mt-0.5">
                {simGreeks.delta.toFixed(2)} / ₹{simGreeks.vegaPer1Pct.toFixed(1)}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Expiry Payoff Profile (1 Lot = {lotSize} Qty)
            </h3>
            <div className="inline-flex items-center p-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-xs">
              {(['BUY', 'SELL'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setSimSide(s)}
                  className={`px-2.5 py-1 rounded font-mono ${
                    simSide === s
                      ? 'bg-white dark:bg-slate-900 font-semibold text-slate-900 dark:text-slate-100'
                      : 'text-slate-500'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <PayoffChart
            spot={spot}
            strike={leg.strike}
            optionType={leg.optionType}
            premium={leg.ltp}
            side={simSide}
            lotSize={lotSize}
          />

          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            {!isLiveOption && (
              <label className="flex items-center gap-2 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simAck}
                  onChange={(e) => setSimAck(e.target.checked)}
                  className="rounded"
                />
                <span>Acknowledge SIMULATED option chain pricing before manual paper trade</span>
              </label>
            )}
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500">
                Intrinsic: ₹{computeBlackScholesGreeks(spot, leg.strike, activeDte / 365, 0.0675, leg.iv / 100, leg.optionType).intrinsic.toFixed(2)}
              </span>
              <button
                onClick={handleLogOptionPaperTrade}
                className="px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90"
              >
                Send {simSide} Contract to Manual Paper Trade
              </button>
            </div>
          </div>

          {tradeFeedback && (
            <div className="p-2.5 rounded bg-slate-100 dark:bg-slate-800 text-xs flex items-center justify-between">
              <span>{tradeFeedback}</span>
              <button
                onClick={() => setActiveModule('manual-paper-trading')}
                className="text-sky-600 dark:text-sky-400 hover:underline font-medium"
              >
                View Ledger →
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
