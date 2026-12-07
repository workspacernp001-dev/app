import React, { useMemo, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { LOT_SIZES, getDemoCandles } from '../lib/demoMarketData';
import { computeTradeAnalytics, runCausalBacktest } from '../lib/quantEngine';

type AnalyticsTab = 'manual' | 'automatic' | 'backtest' | 'compare';

export function TradeAnalyticsModule() {
  const { paperTrades, instrument, timeframe } = useApp();
  const [tab, setTab] = useState<AnalyticsTab>('manual');

  const manualTrades = useMemo(() => paperTrades.filter((t) => t.mode === 'manual'), [paperTrades]);
  const autoTrades = useMemo(() => paperTrades.filter((t) => t.mode === 'auto'), [paperTrades]);

  const manualStats = useMemo(() => computeTradeAnalytics(manualTrades), [manualTrades]);
  const autoStats = useMemo(() => computeTradeAnalytics(autoTrades), [autoTrades]);
  const demoBacktest = useMemo(
    () =>
      runCausalBacktest({
        instrument,
        timeframe,
        candles: getDemoCandles(instrument, timeframe, 84),
        strategy: 'ema_vwap_trend',
        lotSize: LOT_SIZES[instrument],
        lots: 1,
        stopLossPts: instrument === 'NIFTY' ? 65 : 150,
        targetPts: instrument === 'NIFTY' ? 120 : 280,
        slippagePts: 2,
      }),
    [instrument, timeframe]
  );

  const closedManual = manualTrades.filter((t) => t.status === 'CLOSED');
  const niftyTrades = closedManual.filter((t) => t.instrument === 'NIFTY');
  const bankNiftyTrades = closedManual.filter((t) => t.instrument === 'BANKNIFTY');
  const ceTrades = closedManual.filter((t) => t.optionType === 'CE');
  const peTrades = closedManual.filter((t) => t.optionType === 'PE');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Strict Record Isolation · Manual, Automatic, and Backtesting records are never mixed
          </div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Trade Performance Analytics
          </h2>
        </div>

        <div className="inline-flex items-center p-1 rounded-md bg-slate-200/70 dark:bg-slate-800">
          {(
            [
              { id: 'manual', label: 'Manual Paper' },
              { id: 'automatic', label: 'Auto Paper' },
              { id: 'backtest', label: 'Backtest (DEMO)' },
              { id: 'compare', label: 'Mode Comparison' },
            ] as { id: AnalyticsTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                tab === t.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'manual' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 font-mono">
            {[
              { label: 'Closed Trades', val: String(manualStats.totalTrades) },
              { label: 'Wins / Losses', val: `${manualStats.wins} / ${manualStats.losses}` },
              { label: 'Win Rate', val: `${manualStats.winRatePct}%` },
              { label: 'Gross P&L', val: `₹${manualStats.grossPnl.toLocaleString('en-IN')}` },
              { label: 'Tx Costs', val: `₹${manualStats.totalCosts.toLocaleString('en-IN')}` },
              { label: 'Net P&L', val: `₹${manualStats.netPnl.toLocaleString('en-IN')}` },
              { label: 'Profit Factor', val: String(manualStats.profitFactor) },
              { label: 'Avg Win / Loss', val: `₹${manualStats.avgWin} / ₹${manualStats.avgLoss}` },
              { label: 'Expectancy', val: `₹${manualStats.expectancy}` },
              { label: 'Max Drawdown', val: `₹${manualStats.maxDrawdown}` },
            ].map((item) => (
              <div
                key={item.label}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5"
              >
                <div className="text-[11px] font-sans text-slate-500">{item.label}</div>
                <div className="text-base font-semibold mt-1">{item.val}</div>
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold">Manual Breakdown by Instrument & Option Type</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono">
              <div>
                <div className="text-slate-500 font-sans">NIFTY Closed</div>
                <div className="text-sm font-semibold mt-1">
                  {niftyTrades.length} trades · ₹{niftyTrades.reduce((a, b) => a + b.netPnl, 0).toFixed(0)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-sans">BANKNIFTY Closed</div>
                <div className="text-sm font-semibold mt-1">
                  {bankNiftyTrades.length} trades · ₹{bankNiftyTrades.reduce((a, b) => a + b.netPnl, 0).toFixed(0)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-sans">Calls (CE)</div>
                <div className="text-sm font-semibold mt-1">
                  {ceTrades.length} trades · ₹{ceTrades.reduce((a, b) => a + b.netPnl, 0).toFixed(0)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-sans">Puts (PE)</div>
                <div className="text-sm font-semibold mt-1">
                  {peTrades.length} trades · ₹{peTrades.reduce((a, b) => a + b.netPnl, 0).toFixed(0)}
                </div>
              </div>
            </div>
            <div className="text-xs text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
              Max Win Streak: {manualStats.maxWinStreak} · Max Loss Streak: {manualStats.maxLossStreak} · Risk/Reward:{' '}
              {manualStats.riskReward}
            </div>
          </div>
        </div>
      )}

      {tab === 'automatic' && (
        <div className="space-y-4">
          {autoStats.totalTrades === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center space-y-2">
              <div className="text-sm font-medium">No Closed Automatic Paper Trades Recorded Yet</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Open Automatic Paper Trading and run the in-app Simulated Auto Engine to record autonomous paper trades here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 font-mono">
              {[
                { label: 'Closed Auto Trades', val: String(autoStats.totalTrades) },
                { label: 'Wins / Losses', val: `${autoStats.wins} / ${autoStats.losses}` },
                { label: 'Win Rate', val: `${autoStats.winRatePct}%` },
                { label: 'Gross P&L', val: `₹${autoStats.grossPnl.toLocaleString('en-IN')}` },
                { label: 'Tx Costs', val: `₹${autoStats.totalCosts.toLocaleString('en-IN')}` },
                { label: 'Net P&L', val: `₹${autoStats.netPnl.toLocaleString('en-IN')}` },
                { label: 'Profit Factor', val: String(autoStats.profitFactor) },
                { label: 'Avg Win / Loss', val: `₹${autoStats.avgWin} / ₹${autoStats.avgLoss}` },
                { label: 'Expectancy', val: `₹${autoStats.expectancy}` },
                { label: 'Max Drawdown', val: `₹${autoStats.maxDrawdown}` },
              ].map((item) => (
                <div
                  key={item.label}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5"
                >
                  <div className="text-[11px] font-sans text-slate-500">{item.label}</div>
                  <div className="text-base font-semibold mt-1">{item.val}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'backtest' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
          {[
            { label: 'DEMO Backtest Trades', val: String(demoBacktest.totalTrades) },
            { label: 'Win Rate', val: `${demoBacktest.winRatePct}%` },
            { label: 'Net P&L', val: `₹${demoBacktest.netPnl.toLocaleString('en-IN')}` },
            { label: 'Max Drawdown', val: `₹${demoBacktest.maxDrawdown.toLocaleString('en-IN')}` },
          ].map((m) => (
            <div
              key={m.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4"
            >
              <div className="text-[11px] font-sans text-slate-500">{m.label}</div>
              <div className="text-base font-semibold mt-1">{m.val}</div>
            </div>
          ))}
        </div>
      )}

      {tab === 'compare' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <table className="w-full text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                <th className="py-3 px-4 font-sans font-medium">Trading Mode</th>
                <th className="py-3 px-4 font-medium text-right">Trades</th>
                <th className="py-3 px-4 font-medium text-right">Win Rate</th>
                <th className="py-3 px-4 font-medium text-right">Tx Costs</th>
                <th className="py-3 px-4 font-medium text-right">Net P&L</th>
                <th className="py-3 px-4 font-medium text-right">Max Drawdown</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              <tr>
                <td className="py-3 px-4 font-sans font-medium">Manual Paper Trading</td>
                <td className="py-3 px-4 text-right">{manualStats.totalTrades}</td>
                <td className="py-3 px-4 text-right">{manualStats.winRatePct}%</td>
                <td className="py-3 px-4 text-right">₹{manualStats.totalCosts.toFixed(0)}</td>
                <td className="py-3 px-4 text-right">₹{manualStats.netPnl.toFixed(0)}</td>
                <td className="py-3 px-4 text-right">₹{manualStats.maxDrawdown.toFixed(0)}</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-sans font-medium">Automatic Paper Trading (Simulated)</td>
                <td className="py-3 px-4 text-right">{autoStats.totalTrades}</td>
                <td className="py-3 px-4 text-right">
                  {autoStats.totalTrades > 0 ? `${autoStats.winRatePct}%` : '—'}
                </td>
                <td className="py-3 px-4 text-right">₹{autoStats.totalCosts.toFixed(0)}</td>
                <td className="py-3 px-4 text-right">₹{autoStats.netPnl.toFixed(0)}</td>
                <td className="py-3 px-4 text-right">₹{autoStats.maxDrawdown.toFixed(0)}</td>
              </tr>
              <tr>
                <td className="py-3 px-4 font-sans font-medium">Historical Backtest (DEMO)</td>
                <td className="py-3 px-4 text-right">{demoBacktest.totalTrades}</td>
                <td className="py-3 px-4 text-right">{demoBacktest.winRatePct}%</td>
                <td className="py-3 px-4 text-right">₹{demoBacktest.totalCosts.toFixed(0)}</td>
                <td className="py-3 px-4 text-right">₹{demoBacktest.netPnl.toFixed(0)}</td>
                <td className="py-3 px-4 text-right">₹{demoBacktest.maxDrawdown.toFixed(0)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
