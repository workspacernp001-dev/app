import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  CandlestickChart as CandleIcon,
  CheckCheck,
  Database,
  FileCheck2,
  FlaskConical,
  Layers,
  LayoutDashboard,
  Link2,
  Menu,
  Moon,
  Newspaper,
  PlayCircle,
  RefreshCw,
  ScanSearch,
  Settings,
  ShieldAlert,
  Sun,
  Target,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import type { InstrumentSymbol, ModuleId, Timeframe } from '../types/domain';

interface NavGroup {
  label: string;
  items: { id: ModuleId; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Market Intelligence',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'scanner', label: 'Market Scanner', icon: ScanSearch },
      { id: 'index-analysis', label: 'Index Analysis', icon: TrendingUp },
      { id: 'futures-analysis', label: 'Futures Analysis', icon: CandleIcon },
      { id: 'options-chain', label: 'Options Chain', icon: Layers },
      { id: 'individual-options', label: 'Individual Options', icon: Activity },
      { id: 'market-news', label: 'Market News & FII/DII', icon: Newspaper },
    ],
  },
  {
    label: 'Research & Simulation',
    items: [
      { id: 'strategy', label: 'Strategies', icon: Target },
      { id: 'ai-council', label: 'AI Council', icon: Brain },
      { id: 'manual-paper-trading', label: 'Manual Paper Trading', icon: PlayCircle },
      { id: 'auto-paper-trading', label: 'Automatic Paper Trading', icon: ShieldAlert },
      { id: 'backtesting', label: 'Backtesting', icon: FlaskConical },
      { id: 'trade-analytics', label: 'Trade Analytics', icon: BarChart3 },
    ],
  },
  {
    label: 'Audit, Learning & Storage',
    items: [
      { id: 'learning-analysis', label: 'Learning & Mistakes', icon: BookOpen },
      { id: 'system-audit', label: 'System Audit & Validation', icon: FileCheck2 },
      { id: 'historical-data', label: 'Historical Data Repository', icon: Database },
      { id: 'data-connections', label: 'Data Sources & Connections', icon: Link2 },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const TIMEFRAMES: Timeframe[] = ['1m', '3m', '5m', '15m', '30m', '1h', '1d'];

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    activeModule,
    setActiveModule,
    instrument,
    setInstrument,
    timeframe,
    setTimeframe,
    theme,
    toggleTheme,
    user,
    signIn,
    signOut,
    cloudError,
    clearCloudError,
    nseMcpData,
    nseCmmktData,
    yahooIntradayData,
    growwChartData,
    growwChartLoading,
    autoRefreshCharts,
    setAutoRefreshCharts,
    lastChartUpdatedAt,
    refreshActiveChartsNow,
    growwChainData,
    angelStatus,
    angelError,
    getActiveOptionChain,
    getActiveCandles,
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
  } = useApp();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const activeChainMeta = getActiveOptionChain(instrument);
  const activeCandlesMeta = getActiveCandles(instrument, timeframe, 10);

  const currentItem = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeModule);

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-14 px-5 flex items-center border-b border-slate-200 dark:border-slate-800">
          <button
            onClick={() => setActiveModule('dashboard')}
            className="text-base font-display font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
          >
            IndiDerivatives
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="px-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {group.label}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveModule(item.id)}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm transition-colors text-left ${
                      active
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <div className="font-medium text-slate-700 dark:text-slate-300">
            Paper & Research Only
          </div>
          <div>No live brokerage orders</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="font-display font-bold text-slate-900 dark:text-slate-100">
                IndiDerivatives
              </span>
              <button
                onClick={() => setMobileNavOpen(false)}
                className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
              {NAV_GROUPS.map((group) => (
                <div key={group.label} className="space-y-1">
                  <div className="px-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {group.label}
                  </div>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeModule === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => {
                          setActiveModule(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm transition-colors text-left ${
                          active
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-14 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline">Workspace</span>
              <span className="text-slate-400 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentItem?.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 relative">
            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Open notifications"
                title="Persistent system, safety-gate & paper trade notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                    {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg z-40 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Notifications ({notifications.length})
                    </span>
                    <div className="flex items-center gap-2">
                      {unreadNotificationCount > 0 && (
                        <button
                          onClick={() => void markAllNotificationsRead()}
                          className="inline-flex items-center gap-1 text-[11px] text-sky-600 dark:text-sky-400 hover:underline"
                        >
                          <CheckCheck className="w-3 h-3" /> Mark all read
                        </button>
                      )}
                      <button
                        onClick={() => setNotifOpen(false)}
                        className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <div className="p-5 text-center text-xs text-slate-500">
                        No persistent alerts yet. Trade actions, safety-gate blocks, feed changes &amp; audits are saved here.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`p-3 text-xs space-y-1 ${
                            n.read ? 'opacity-70' : 'bg-slate-50/70 dark:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              onClick={() => void markNotificationRead(n.id, !n.read)}
                              className="text-left font-semibold text-slate-900 dark:text-slate-100 hover:underline"
                            >
                              {!n.read && (
                                <span className="inline-block w-1.5 h-1.5 rounded-full bg-sky-500 mr-1.5 align-middle" />
                              )}
                              {n.title}
                            </button>
                            <button
                              onClick={() => void deleteNotification(n.id)}
                              className="text-slate-400 hover:text-rose-500 shrink-0"
                              title="Delete notification"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                            {n.message}
                          </p>
                          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                            <span
                              className={
                                n.severity === 'CRITICAL'
                                  ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                  : n.severity === 'WARNING'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : n.severity === 'SUCCESS'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : ''
                              }
                            >
                              {n.category} · {n.severity}
                            </span>
                            <span>{new Date(n.createdAt).toLocaleTimeString('en-IN', { hour12: false })}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={toggleTheme}
              className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Toggle color theme"
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {user ? (
              <button
                onClick={signOut}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Sign out ({user.displayName?.split(' ')[0] || 'User'})
              </button>
            ) : (
              <button
                onClick={signIn}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
              >
                Sign in with Google
              </button>
            )}
          </div>
        </header>

        {/* Sub-header Workspace Toolbar (Instrument + Timeframe + Honest Demo Disclosure) */}
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800">
              {(['NIFTY', 'BANKNIFTY'] as InstrumentSymbol[]).map((sym) => (
                <button
                  key={sym}
                  onClick={() => setInstrument(sym)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    instrument === sym
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {sym === 'NIFTY' ? 'NIFTY 50' : 'BANK NIFTY'}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  onClick={() => setTimeframe(tf)}
                  className={`px-2 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap ${
                    timeframe === tf
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
            <label
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer select-none"
              title="Charts update every 15s (60s on 1d) backed by 10s Groww NSE cache; minimum bar granularity is 1m"
            >
              <input
                type="checkbox"
                checked={autoRefreshCharts}
                onChange={(e) => setAutoRefreshCharts(e.target.checked)}
                className="rounded"
              />
              <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                {autoRefreshCharts ? (timeframe === '1d' ? 'Auto 60s' : 'Live 15s') : 'Paused'}
              </span>
            </label>

            <button
              onClick={() => void refreshActiveChartsNow()}
              disabled={growwChartLoading}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              title="Refresh chart & option chain now"
            >
              <RefreshCw className={`w-3 h-3 ${growwChartLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="text-xs font-medium flex flex-wrap items-center gap-2">
            {nseCmmktData?.connected ? (
              <span className="text-emerald-700 dark:text-emerald-400">
                NSE CM Live MCP ({nseCmmktData.nseTimestamp})
              </span>
            ) : nseMcpData?.connected ? (
              <span className="text-emerald-700 dark:text-emerald-400">
                NSE Bhavcopy MCP (EOD {nseMcpData.asOfDate})
              </span>
            ) : (
              <span className="text-amber-700 dark:text-amber-400">NSE MCPs Connecting...</span>
            )}
            <span className="text-slate-400">·</span>
            {(growwChartData?.connected || yahooIntradayData?.connected) && (
              <>
                <span
                  className={
                    activeCandlesMeta.classification === 'LIVE_MARKET_DATA'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-sky-700 dark:text-sky-400'
                  }
                >
                  {growwChartData?.connected
                    ? `Groww Charts (${timeframe}): ${
                        activeCandlesMeta.classification === 'LIVE_MARKET_DATA'
                          ? 'LIVE MARKET DATA'
                          : 'HISTORICAL / CLOSED SNAPSHOT'
                      }${
                        lastChartUpdatedAt
                          ? ` · ${new Date(lastChartUpdatedAt).toLocaleTimeString('en-IN', {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                              hour12: false,
                              timeZone: 'Asia/Kolkata',
                            })} IST`
                          : ''
                      }`
                    : `Yahoo Spot (${timeframe}): ${activeCandlesMeta.classification}`}
                </span>
                <span className="text-slate-400">·</span>
              </>
            )}
            <span
              className={
                activeChainMeta.classification === 'LIVE_MARKET_DATA'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : activeChainMeta.classification === 'HISTORICAL_MARKET_DATA'
                  ? 'text-sky-700 dark:text-sky-400'
                  : 'text-slate-600 dark:text-slate-400'
              }
            >
              {angelStatus.connected
                ? `Angel One F&O (${angelStatus.clientCodeMasked}) [${activeChainMeta.classification}] · Paper Only`
                : growwChainData?.connected
                ? `F&O Chain: Groww NSE (${growwChainData.activeExpiry}) [${activeChainMeta.classification}] · Paper Only`
                : 'F&O Chains: SIMULATED_DATA (BSM Greeks) · Paper Only'}
            </span>
            {!angelStatus.connected && (
              <button
                onClick={() => setActiveModule('data-connections')}
                className="px-2 py-0.5 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 whitespace-nowrap"
                title="Optional: Connect Angel One SmartAPI whenever you choose"
              >
                Connect Angel One (Optional)
              </button>
            )}
          </div>
        </div>

        {angelError && !angelStatus.connected && (
          <div className="mx-4 lg:mx-6 mt-4 p-3 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 flex items-center justify-between gap-4 text-xs text-amber-900 dark:text-amber-200">
            <span>Angel One notice: {angelError}</span>
            <button
              onClick={() => setActiveModule('data-connections')}
              className="underline font-medium shrink-0"
            >
              Open Connections
            </button>
          </div>
        )}

        {cloudError && (
          <div className="mx-4 lg:mx-6 mt-4 p-3 rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 flex items-center justify-between gap-4 text-xs text-rose-800 dark:text-rose-200">
            <span className="font-mono break-all">Cloud sync notice: {cloudError}</span>
            <button onClick={clearCloudError} className="underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
