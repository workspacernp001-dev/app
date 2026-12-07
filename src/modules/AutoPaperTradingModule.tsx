import React, { useMemo, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { computeTradeAnalytics } from '../lib/quantEngine';
import { PRIMARY_EIGHT_STRATEGIES } from '../lib/strategyEngine';
import type {
  AutoTradeAuthorityMode,
  InstrumentSymbol,
  PaperTrade,
  StrategyCapitalAccount,
} from '../types/domain';

function formatIst(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return (
    d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }) + ' IST'
  );
}

function formatDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '—';
  if (sec < 60) return `${Math.round(sec)}s`;
  const mins = Math.floor(sec / 60);
  const remSec = Math.round(sec % 60);
  if (mins < 60) return `${mins}m ${remSec}s`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return `${hrs}h ${remMin}m`;
}

export function AutoPaperTradingModule() {
  const {
    user,
    signIn,
    angelStatus,
    paperTrades,
    strategyAccounts,
    autoTradeConfig,
    autoTradeLiveStatus,
    updateAutoTradeConfig,
    initializeAutoCapitalAccounts,
    closePaperTrade,
    autoEngineLogs,
    clearAutoEngineLogs,
    liveAuditReport,
    setActiveModule,
    getActiveOptionChain,
  } = useApp();

  const [ledgerFilterStrategy, setLedgerFilterStrategy] = useState<string>('ALL');
  const [ledgerFilterStatus, setLedgerFilterStatus] = useState<'ALL' | 'OPEN' | 'CLOSED'>('ALL');
  const [actionError, setActionError] = useState<string | null>(null);

  const niftyChain = getActiveOptionChain('NIFTY');
  const bankChain = getActiveOptionChain('BANKNIFTY');

  const autoTrades = useMemo(() => paperTrades.filter((t) => t.mode === 'auto'), [paperTrades]);
  const openAutoTrades = useMemo(() => autoTrades.filter((t) => t.status !== 'CLOSED'), [autoTrades]);
  const autoStats = useMemo(() => computeTradeAnalytics(autoTrades), [autoTrades]);

  const getLiveOptionMark = (trade: PaperTrade): number | null => {
    const ch = trade.instrument === 'BANKNIFTY' ? bankChain : niftyChain;
    if (!ch.isLive || trade.segment !== 'OPTION') return null;
    const row = ch.rows.find((r) => r.strike === trade.strike);
    const ltp = trade.optionType === 'PE' ? row?.pe.ltp : row?.ce.ltp;
    return ltp && Number.isFinite(ltp) && ltp > 0 ? Number(ltp.toFixed(2)) : null;
  };

  // Combine persisted Firestore strategy accounts with fallback uninitialized ₹1L baselines
  const displayAccounts = useMemo<StrategyCapitalAccount[]>(() => {
    const byId = new Map(strategyAccounts.map((a) => [a.strategyId, a]));
    return PRIMARY_EIGHT_STRATEGIES.map((spec) => {
      const persisted = byId.get(spec.id);
      const base: StrategyCapitalAccount = persisted ?? {
        ownerId: user?.uid || 'unauthenticated',
        strategyId: spec.id,
        strategyName: spec.name,
        initialCapital: 100000,
        availableBalance: 100000,
        committedCapital: 0,
        realizedPnl: 0,
        unrealizedPnl: 0,
        equity: 100000,
        peakEquity: 100000,
        maxDrawdown: 0,
        maxDrawdownPct: 0,
        exposurePct: 0,
        openLots: 0,
        totalTrades: 0,
        wins: 0,
        isBankrupt: false,
        bankruptAt: null,
        bankruptcyThreshold: 0,
        initializedAt: '',
        updatedAt: '',
      };

      const stratOpenTrades = openAutoTrades.filter((t) => t.strategyId === spec.id);
      const liveUnrealized = stratOpenTrades.reduce((sum, t) => {
        const mark = getLiveOptionMark(t);
        if (mark === null) return sum;
        const gross =
          t.side === 'BUY'
            ? (mark - t.entryPrice) * t.quantity
            : (t.entryPrice - mark) * t.quantity;
        return sum + gross;
      }, 0);

      const liveEquity = Number((base.initialCapital + base.realizedPnl + liveUnrealized).toFixed(2));
      const exposurePct =
        liveEquity > 0 ? Number(((base.committedCapital / liveEquity) * 100).toFixed(2)) : 0;

      return {
        ...base,
        unrealizedPnl: Number(liveUnrealized.toFixed(2)),
        equity: liveEquity,
        exposurePct,
      };
    });
  }, [strategyAccounts, user?.uid, openAutoTrades, niftyChain, bankChain]);

  const capitalTotals = useMemo(() => {
    const totalInitial = displayAccounts.reduce((s, a) => s + a.initialCapital, 0);
    const totalAvail = displayAccounts.reduce((s, a) => s + a.availableBalance, 0);
    const totalCommitted = displayAccounts.reduce((s, a) => s + a.committedCapital, 0);
    const totalRealized = displayAccounts.reduce((s, a) => s + a.realizedPnl, 0);
    const totalUnrealized = displayAccounts.reduce((s, a) => s + a.unrealizedPnl, 0);
    const totalEquity = displayAccounts.reduce((s, a) => s + a.equity, 0);
    const bankruptCount = displayAccounts.filter((a) => a.isBankrupt).length;
    return {
      totalInitial,
      totalAvail,
      totalCommitted,
      totalRealized,
      totalUnrealized,
      totalEquity,
      bankruptCount,
      activeCount: displayAccounts.length - bankruptCount,
    };
  }, [displayAccounts]);

  const filteredAutoTrades = useMemo(() => {
    return autoTrades.filter((t) => {
      if (ledgerFilterStrategy !== 'ALL' && t.strategyId !== ledgerFilterStrategy) return false;
      if (ledgerFilterStatus === 'OPEN' && t.status === 'CLOSED') return false;
      if (ledgerFilterStatus === 'CLOSED' && t.status !== 'CLOSED') return false;
      return true;
    });
  }, [autoTrades, ledgerFilterStrategy, ledgerFilterStatus]);

  const handleSquareOffAll = async () => {
    setActionError(null);
    for (const trade of openAutoTrades) {
      const mark = getLiveOptionMark(trade) ?? trade.entryPrice;
      await closePaperTrade(
        trade,
        mark,
        `Manual Square-Off @ ₹${mark.toFixed(2)}`,
        `Manual Square-Off @ ₹${mark.toFixed(2)}`
      );
    }
  };

  const handleAuthoritySwitch = async (mode: AutoTradeAuthorityMode) => {
    setActionError(null);
    try {
      await updateAutoTradeConfig({ authorityMode: mode });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update authority mode.');
    }
  };

  const statusMeta: Record<typeof autoTradeLiveStatus, { label: string; cls: string }> = {
    WAITING_AUTH: {
      label: 'WAITING FOR FIREBASE SIGN-IN',
      cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    },
    WAITING_BROKER: {
      label: 'WAITING FOR ANGEL ONE SMARTAPI',
      cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    },
    WAITING_LIVE_MARKET: {
      label: 'STANDBY — AWAITING OPEN LIVE NSE MARKET',
      cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
    },
    RUNNING_LIVE: {
      label: 'RUNNING LIVE FORWARD TESTING',
      cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    },
    AI_COUNCIL_PENDING_PHASE: {
      label: 'AI COUNCIL — PENDING NEXT PHASE (ENTRIES DISABLED)',
      cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    },
    PAUSED: {
      label: 'PAUSED BY USER',
      cls: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300',
    },
  };

  const isPersistedCapitalReady = Boolean(user && strategyAccounts.length === PRIMARY_EIGHT_STRATEGIES.length);

  return (
    <div className="space-y-6">
      {/* Live-Only Forward-Testing Initialization & Status Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <span className={`px-2 py-0.5 rounded font-semibold ${statusMeta[autoTradeLiveStatus].cls}`}>
                {statusMeta[autoTradeLiveStatus].label}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-600 dark:text-slate-400">
                Audit Gate: {liveAuditReport.criticalBlocked ? 'NON-LIVE / BLOCKED' : 'CLEAR'}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-600 dark:text-slate-400">
                Ledger: {isPersistedCapitalReady ? 'Firestore Persisted (₹8,00,000)' : 'Pending Initialization'}
              </span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Auto-Trade Live Forward Testing &amp; ₹8,00,000 Capital Ledger
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-4xl">
              Evaluates the 8 Primary Strategies against verified{' '}
              <strong>LIVE_MARKET_DATA</strong> during NSE market hours using persistent{' '}
              <strong>₹1,00,000 × 8 = ₹8,00,000</strong> isolated strategy ledgers in Firestore.{' '}
              <strong>Simulated &amp; historical replay fills are strictly disabled in Auto Trade</strong>{' '}
              (manual simulation remains available in Paper Trading). Never sends live brokerage orders.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!user && (
              <button
                type="button"
                onClick={() => void signIn()}
                className="px-3.5 py-2 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-700"
              >
                Sign In with Google
              </button>
            )}
            {!angelStatus.connected && (
              <button
                type="button"
                onClick={() => setActiveModule('data-connections')}
                className="px-3.5 py-2 text-xs font-medium rounded-md bg-amber-600 text-white hover:bg-amber-700"
              >
                Connect Angel One SmartAPI →
              </button>
            )}
            {user && angelStatus.connected && !isPersistedCapitalReady && (
              <button
                type="button"
                onClick={() => void initializeAutoCapitalAccounts()}
                className="px-3.5 py-2 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700"
              >
                Initialize ₹8,00,000 Ledgers Now
              </button>
            )}
            {openAutoTrades.length > 0 && (
              <button
                type="button"
                onClick={() => void handleSquareOffAll()}
                className="px-3.5 py-2 text-xs font-medium rounded-md bg-rose-600 text-white hover:bg-rose-700"
              >
                Square Off Open ({openAutoTrades.length})
              </button>
            )}
          </div>
        </div>

        {/* 4 Automatic Initialization Gate Checks */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs font-mono">
          <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-sans text-slate-500">1. Firebase Authentication</div>
            <div className={`font-semibold mt-0.5 ${user ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'}`}>
              {user ? `Signed In (${user.email || user.uid.slice(0, 8)})` : 'Not Signed In'}
            </div>
          </div>
          <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-sans text-slate-500">2. Angel One SmartAPI</div>
            <div
              className={`font-semibold mt-0.5 ${
                angelStatus.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'
              }`}
            >
              {angelStatus.connected
                ? `Connected (${angelStatus.clientCodeMasked || 'Active'})`
                : 'Disconnected'}
            </div>
          </div>
          <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-sans text-slate-500">3. NIFTY / BANKNIFTY Live Feed</div>
            <div
              className={`font-semibold mt-0.5 ${
                niftyChain.provenance.classification === 'LIVE_MARKET_DATA' && !niftyChain.provenance.isStale
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {niftyChain.provenance.classification}
              {niftyChain.provenance.isStale ? ' (STALE)' : ''}
            </div>
          </div>
          <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-sans text-slate-500">4. Persistence Guarantee</div>
            <div className="font-semibold mt-0.5 text-slate-700 dark:text-slate-200">
              {isPersistedCapitalReady
                ? 'One-Time ₹8L Locked (No Reset)'
                : 'Auto-initializes once on Auth + Broker'}
            </div>
          </div>
        </div>
      </div>

      {/* Authority Mode & Execution Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Execution Authority Mode &amp; Forward-Test Controls
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Choose whether Auto Trade acts on the 8 Primary Independent Strategies or switches to AI Council Mode (reserved for next phase).
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => void handleAuthoritySwitch('INDEPENDENT_STRATEGY')}
              className={`px-3 py-1.5 rounded border font-medium ${
                autoTradeConfig.authorityMode === 'INDEPENDENT_STRATEGY'
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Independent Strategy Mode
            </button>
            <button
              type="button"
              onClick={() => void handleAuthoritySwitch('AI_COUNCIL')}
              className={`px-3 py-1.5 rounded border font-medium ${
                autoTradeConfig.authorityMode === 'AI_COUNCIL'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              AI Council (Pending Next Phase)
            </button>
          </div>
        </div>

        {autoTradeConfig.authorityMode === 'AI_COUNCIL' && (
          <div className="p-3 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200">
            <strong>AI Council Auto-Trade Reserved for Next Operational Phase:</strong> New automatic entries are intentionally disabled while AI Council authority mode is selected. No artificial AI council trades are generated. Open positions remain monitored for stop-loss/target/EOD exits.
          </div>
        )}

        {actionError && (
          <div className="p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 font-mono">
            {actionError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-slate-500 mb-1">Active Strategy Scope</label>
            <select
              value={autoTradeConfig.selectedStrategyId}
              onChange={(e) => void updateAutoTradeConfig({ selectedStrategyId: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            >
              <option value="ALL">All 8 Primary Strategies (₹8,00,000)</option>
              {PRIMARY_EIGHT_STRATEGIES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortName} (₹1,00,000)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Instrument Scope</label>
            <select
              value={autoTradeConfig.instrumentScope}
              onChange={(e) =>
                void updateAutoTradeConfig({
                  instrumentScope: e.target.value as InstrumentSymbol | 'BOTH',
                })
              }
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            >
              <option value="BOTH">NIFTY + BANKNIFTY</option>
              <option value="NIFTY">NIFTY Only</option>
              <option value="BANKNIFTY">BANKNIFTY Only</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Lots / Signal</label>
            <input
              type="number"
              min={1}
              max={10}
              value={autoTradeConfig.lotsPerTrade}
              onChange={(e) =>
                void updateAutoTradeConfig({
                  lotsPerTrade: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                })
              }
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Max Open Lots / Strategy</label>
            <input
              type="number"
              min={1}
              max={20}
              value={autoTradeConfig.maxConcurrentLotsPerStrategy}
              onChange={(e) =>
                void updateAutoTradeConfig({
                  maxConcurrentLotsPerStrategy: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                })
              }
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() =>
                void updateAutoTradeConfig({ autoStartEnabled: !autoTradeConfig.autoStartEnabled })
              }
              className={`w-full px-3 py-1.5 rounded font-medium text-white ${
                autoTradeConfig.autoStartEnabled
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-slate-600 hover:bg-slate-700'
              }`}
            >
              {autoTradeConfig.autoStartEnabled ? 'Auto-Engine Armed (Click to Pause)' : 'Auto-Engine Paused (Click to Arm)'}
            </button>
          </div>
        </div>
      </div>

      {/* Combined ₹8,00,000 Summary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 font-mono">
        {[
          { label: 'Total Allocated', val: `₹${capitalTotals.totalInitial.toLocaleString('en-IN')}` },
          { label: 'Combined Available', val: `₹${Math.round(capitalTotals.totalAvail).toLocaleString('en-IN')}` },
          { label: 'Committed Margin', val: `₹${Math.round(capitalTotals.totalCommitted).toLocaleString('en-IN')}` },
          {
            label: 'Realized P&L',
            val: `${capitalTotals.totalRealized >= 0 ? '+' : ''}₹${Math.round(capitalTotals.totalRealized).toLocaleString('en-IN')}`,
            cls:
              capitalTotals.totalRealized >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400',
          },
          {
            label: 'Unrealized MTM',
            val: `${capitalTotals.totalUnrealized >= 0 ? '+' : ''}₹${Math.round(capitalTotals.totalUnrealized).toLocaleString('en-IN')}`,
            cls:
              capitalTotals.totalUnrealized >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400',
          },
          { label: 'Combined Equity', val: `₹${Math.round(capitalTotals.totalEquity).toLocaleString('en-IN')}` },
          {
            label: 'Active / Bankrupt',
            val: `${capitalTotals.activeCount} Active · ${capitalTotals.bankruptCount} Halted`,
            cls: capitalTotals.bankruptCount > 0 ? 'text-rose-600 dark:text-rose-400' : '',
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3"
          >
            <div className="text-[11px] font-sans text-slate-500">{kpi.label}</div>
            <div className={`text-sm font-semibold mt-1 ${kpi.cls ?? ''}`}>{kpi.val}</div>
          </div>
        ))}
      </div>

      {/* ₹1,00,000 × 8 Strategy Capital Allocation Ledger */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Isolated ₹1,00,000 Strategy Capital Allocation Ledgers (8 Primary Strategies = ₹8,00,000)
            </h3>
            <p className="text-[11px] text-slate-500">
              Each strategy maintains independent balance, drawdown, exposure %, and bankruptcy stop. Re-login or reconnect never resets balances.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Closed Win Rate: {autoStats.totalTrades} trades ({autoStats.winRatePct}%)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                <th className="py-2.5 px-3 font-medium">Strategy</th>
                <th className="py-2.5 px-3 font-medium text-right">Initial</th>
                <th className="py-2.5 px-3 font-medium text-right">Available</th>
                <th className="py-2.5 px-3 font-medium text-right">Committed</th>
                <th className="py-2.5 px-3 font-medium text-right">Realized</th>
                <th className="py-2.5 px-3 font-medium text-right">Unrealized</th>
                <th className="py-2.5 px-3 font-medium text-right">Equity</th>
                <th className="py-2.5 px-3 font-medium text-right">Max DD</th>
                <th className="py-2.5 px-3 font-medium text-right">Exposure</th>
                <th className="py-2.5 px-3 font-medium text-right">Trades (Win%)</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {displayAccounts.map((acct) => {
                const winRate =
                  acct.totalTrades > 0 ? ((acct.wins / acct.totalTrades) * 100).toFixed(0) : '0';
                return (
                  <tr key={acct.strategyId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-sans font-medium text-slate-900 dark:text-slate-100">
                      {acct.strategyName}
                    </td>
                    <td className="py-2.5 px-3 text-right">₹1,00,000</td>
                    <td className="py-2.5 px-3 text-right">
                      ₹{Math.round(acct.availableBalance).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      ₹{Math.round(acct.committedCapital).toLocaleString('en-IN')}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-semibold ${
                        acct.realizedPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {acct.realizedPnl >= 0 ? '+' : ''}₹
                      {Math.round(acct.realizedPnl).toLocaleString('en-IN')}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right ${
                        acct.unrealizedPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {acct.unrealizedPnl >= 0 ? '+' : ''}₹
                      {Math.round(acct.unrealizedPnl).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold">
                      ₹{Math.round(acct.equity).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-500">
                      ₹{Math.round(acct.maxDrawdown).toLocaleString('en-IN')} ({acct.maxDrawdownPct.toFixed(1)}%)
                    </td>
                    <td className="py-2.5 px-3 text-right">{acct.exposurePct.toFixed(1)}%</td>
                    <td className="py-2.5 px-3 text-right">
                      {acct.totalTrades} ({winRate}%)
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          acct.isBankrupt
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        }`}
                      >
                        {acct.isBankrupt ? 'BANKRUPT / HALTED' : 'ACTIVE'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Open Auto Positions + Live Engine Decision Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Open Live Auto Positions ({openAutoTrades.length})</h3>
            <span className="text-xs font-mono text-slate-500">Live Option Chain Mark</span>
          </div>
          {openAutoTrades.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No open live auto positions. Entries execute automatically only when Firebase Auth + Angel One SmartAPI + Live NSE Market Data are active.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {openAutoTrades.map((t) => {
                const mark = getLiveOptionMark(t);
                const mtm =
                  mark !== null
                    ? t.side === 'BUY'
                      ? (mark - t.entryPrice) * t.quantity
                      : (t.entryPrice - mark) * t.quantity
                    : null;
                return (
                  <div key={t.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        [{t.strategyId || t.strategyTag}] {t.side} {t.contractSymbol} · Qty {t.quantity}
                      </div>
                      <div className="font-mono text-slate-500 mt-0.5">
                        Entry ₹{t.entryPrice.toFixed(2)} · Mark{' '}
                        {mark !== null ? `₹${mark.toFixed(2)}` : 'Unavailable'} · SL ₹{t.stopLoss.toFixed(2)} · Tgt ₹{t.targetPrice.toFixed(2)}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`font-mono font-semibold ${
                          mtm === null
                            ? 'text-slate-400'
                            : mtm >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {mtm === null ? '—' : mtm >= 0 ? `+₹${mtm.toFixed(0)}` : `-₹${Math.abs(mtm).toFixed(0)}`}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void closePaperTrade(
                            t,
                            mark ?? t.entryPrice,
                            'Manual Close from Live Auto Monitor',
                            'Manual Close from Live Auto Monitor'
                          )
                        }
                        className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Auto-Engine Execution &amp; Safety Log ({autoEngineLogs.length})</h3>
            {autoEngineLogs.length > 0 && (
              <button
                type="button"
                onClick={clearAutoEngineLogs}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Clear Log
              </button>
            )}
          </div>
          {autoEngineLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No live execution events logged yet. Capital initialization, entries, exits, and safety blocks appear here in real time.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {autoEngineLogs.map((log) => (
                <div key={log.id} className="px-4 py-2.5 flex items-start justify-between gap-3">
                  <div>
                    <span className="font-mono text-slate-400 mr-2">[{log.barTimestamp}]</span>
                    <span
                      className={`font-mono font-semibold mr-2 ${
                        log.action === 'ENTRY' || log.action === 'CAPITAL_INIT'
                          ? 'text-sky-600 dark:text-sky-400'
                          : log.action === 'EXIT_TARGET'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : log.action === 'EXIT_SL' || log.action === 'CIRCUIT_BREAKER'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {log.action}
                    </span>
                    <span className="text-slate-700 dark:text-slate-300">{log.message}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Full IST Lifecycle Trade Transparency Ledger (Open & Closed Immutable Audit Trail) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">
              Immutable Auto-Trade Execution Lifecycle Ledger ({filteredAutoTrades.length} Trades)
            </h3>
            <p className="text-[11px] text-slate-500">
              Complete IST timestamps (Signal → Recommendation → Validation → Entry → Exit), data source, slippage, charges, and exit reason. Closed trades cannot be deleted.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={ledgerFilterStrategy}
              onChange={(e) => setLedgerFilterStrategy(e.target.value)}
              className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            >
              <option value="ALL">All Strategies</option>
              {PRIMARY_EIGHT_STRATEGIES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortName}
                </option>
              ))}
            </select>
            <select
              value={ledgerFilterStatus}
              onChange={(e) => setLedgerFilterStatus(e.target.value as 'ALL' | 'OPEN' | 'CLOSED')}
              className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            >
              <option value="ALL">All Statuses</option>
              <option value="OPEN">Open Only</option>
              <option value="CLOSED">Closed Only</option>
            </select>
            <span className="font-mono text-slate-500 ml-2">
              Total Charges: ₹{autoStats.totalCosts.toFixed(2)}
            </span>
          </div>
        </div>

        {filteredAutoTrades.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No auto trades recorded matching the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px] font-mono">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 bg-slate-50 dark:bg-slate-950">
                  <th className="py-2.5 px-3 font-medium">Trade ID / Strategy</th>
                  <th className="py-2.5 px-3 font-medium">Authority</th>
                  <th className="py-2.5 px-3 font-medium">Contract &amp; Expiry</th>
                  <th className="py-2.5 px-3 font-medium">Side / Qty</th>
                  <th className="py-2.5 px-3 font-medium">Data Source &amp; Exch IST</th>
                  <th className="py-2.5 px-3 font-medium">Signal / Rec / Val IST</th>
                  <th className="py-2.5 px-3 font-medium">Entry / Exit IST &amp; Hold</th>
                  <th className="py-2.5 px-3 font-medium text-right">Entry / Exit / SL / TP</th>
                  <th className="py-2.5 px-3 font-medium text-right">Slip / Chg</th>
                  <th className="py-2.5 px-3 font-medium text-right">Net P&amp;L</th>
                  <th className="py-2.5 px-3 font-medium">Status / Exit Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredAutoTrades.map((t) => {
                  const lots = Math.max(1, Math.round(t.quantity / Math.max(1, t.lotSize)));
                  return (
                    <tr key={t.id} className="align-top hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{t.id}</div>
                        <div className="font-sans text-slate-600 dark:text-slate-400">
                          {t.strategyId || t.strategyTag}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-sans text-slate-600 dark:text-slate-400 max-w-[140px]">
                        {t.aiCouncilRecommendation || 'Independent Strategy'}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{t.contractSymbol}</div>
                        <div className="text-slate-500">
                          {t.instrument} · Exp {t.expiry}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div>{t.side}</div>
                        <div className="text-slate-500">
                          {t.quantity} ({lots} lot{lots > 1 ? 's' : ''})
                        </div>
                      </td>
                      <td className="py-2.5 px-3 max-w-[160px]">
                        <div className="font-sans truncate text-slate-700 dark:text-slate-300">
                          {t.dataSource || 'N/A'}
                        </div>
                        <div className="text-slate-500">{formatIst(t.exchangeTimestamp)}</div>
                      </td>
                      <td className="py-2.5 px-3 space-y-0.5 text-slate-600 dark:text-slate-400">
                        <div>Sig: {formatIst(t.signalGeneratedAt)}</div>
                        <div>Rec: {formatIst(t.recommendationAt)}</div>
                        <div>Val: {formatIst(t.validationAt)}</div>
                      </td>
                      <td className="py-2.5 px-3 space-y-0.5 text-slate-600 dark:text-slate-400">
                        <div>In: {formatIst(t.entryExecutedAt || t.createdAt)}</div>
                        <div>Out: {formatIst(t.exitExecutedAt)}</div>
                        <div>Hold: {formatDuration(t.holdingDurationSec)}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right space-y-0.5">
                        <div>
                          In ₹{t.entryPrice.toFixed(2)} / Out{' '}
                          {t.exitPrice > 0 ? `₹${t.exitPrice.toFixed(2)}` : '—'}
                        </div>
                        <div className="text-slate-500">
                          SL ₹{t.stopLoss.toFixed(2)} / TP ₹{t.targetPrice.toFixed(2)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right space-y-0.5">
                        <div>{t.slippageApplied ? `₹${t.slippageApplied.toFixed(2)}` : '—'}</div>
                        <div className="text-slate-500">₹{t.transactionCosts.toFixed(2)}</div>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-semibold ${
                          t.netPnl >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {t.status === 'CLOSED' ? `₹${t.netPnl.toFixed(2)}` : 'OPEN'}
                      </td>
                      <td className="py-2.5 px-3 font-sans max-w-[180px]">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold mb-0.5 ${
                            t.status === 'CLOSED'
                              ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                          }`}
                        >
                          {t.status === 'CLOSED' ? 'CLOSED · IMMUTABLE' : t.status}
                        </span>
                        <div className="text-slate-500 truncate">{t.exitReason || t.notes}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
