import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID } from '../lib/firebase';

interface NseProbeResult {
  testedAt: string;
  targetUrl: string;
  reachable: boolean;
  httpStatus: number | null;
  serverHeader?: string;
  latencyMs: number;
  feedStatus: string;
  reason: string;
}

export function DataConnectionsModule() {
  const {
    user,
    signIn,
    signOut,
    firestoreReachable,
    serverHealth,
    refreshServerHealth,
    nseMcpData,
    nseMcpLoading,
    nseMcpError,
    refreshNseMcpData,
    nseCmmktData,
    nseCmmktLoading,
    nseCmmktError,
    refreshNseCmmktData,
    newsMacroData,
    newsMacroLoading,
    refreshNewsMacro,
    yahooIntradayData,
    yahooIntradayLoading,
    yahooIntradayError,
    refreshYahooIntraday,
    growwChartData,
    growwChartLoading,
    growwChartError,
    refreshGrowwChart,
    growwChainData,
    growwChainLoading,
    growwChainError,
    refreshGrowwChain,
    angelStatus,
    angelStreamStatus,
    angelValidationReport,
    angelChainData,
    angelLoading,
    angelError,
    angelAuthUrl,
    refreshAngelStatus,
    refreshAngelToken,
    runAngelValidation,
    connectAngelOAuth,
    connectAngelTotp,
    disconnectAngel,
    refreshAngelChain,
    instrument,
    timeframe,
  } = useApp();

  const [probingNse, setProbingNse] = useState(false);
  const [nseProbe, setNseProbe] = useState<NseProbeResult | null>(null);

  const handleTestNse = async () => {
    setProbingNse(true);
    try {
      const res = await fetch('/api/market-data/test-nse', { method: 'POST' });
      const data = (await res.json()) as NseProbeResult;
      setNseProbe(data);
    } catch (err) {
      setNseProbe({
        testedAt: new Date().toISOString(),
        targetUrl: 'https://www.nseindia.in/',
        reachable: false,
        httpStatus: null,
        latencyMs: 0,
        feedStatus: 'error',
        reason: err instanceof Error ? err.message : 'Probe request failed.',
      });
    } finally {
      setProbingNse(false);
    }
  };

  const connections = [
    {
      name: 'Angel One SmartAPI — Optional Live F&O Feed (NIFTY & BANKNIFTY)',
      status: angelStatus.connected
        ? `Connected (${angelStatus.clientCodeMasked ?? 'Live'})`
        : angelStatus.apiKeyConfigured
        ? 'Optional — Connect Anytime'
        : 'Optional — Not Configured',
      tone: angelStatus.connected
        ? 'text-emerald-600 dark:text-emerald-400'
        : angelStatus.apiKeyConfigured
        ? 'text-slate-600 dark:text-slate-300'
        : 'text-slate-500 dark:text-slate-400',
      detail: angelStatus.connected
        ? `Live NFO Futures, ±7 ATM Option Chain, SmartStream WS (${
            angelStreamStatus?.wsState ?? 'DISCONNECTED'
          } · ${angelStreamStatus?.ticksReceived ?? 0} ticks · ${
            angelStreamStatus?.duplicateTicksDropped ?? 0
          } dupes · ${angelStreamStatus?.reconnectAttempts ?? 0} reconnects), Rate Queue ${
            angelStatus.rateLimiterQueued ?? 0
          }${angelStatus.expiresAt ? ` · Token Exp ${new Date(angelStatus.expiresAt).toLocaleTimeString('en-IN')}` : ''}.${
            angelChainData ? ` Spot ₹${angelChainData.spotPrice.toFixed(2)}, Expiry ${angelChainData.activeExpiry}.` : ''
          }${angelError ? ` Notice: ${angelError}` : ''}`
        : angelError
        ? `Connection notice: ${angelError} · Configured Redirect URL for SmartAPI Portal: ${angelStatus.callbackUrl}`
        : angelStatus.apiKeyConfigured
        ? `Optional upgrade for authenticated NFO tokens, SmartStream WebSocket ticks & SmartAPI validation. Redirect URL: ${angelStatus.callbackUrl}. Until connected, Groww NSE Charts, Option Chains & Market-IV Greeks are active.`
        : `Optional ₹0/month live broker depth upgrade. Groww NSE charts & F&O option chains work with zero broker login.`,
      costNote:
        '₹0/month SmartAPI data access. Connect only if you want authenticated broker quotes & SmartStream WebSocket ticks.',
      action: angelStatus.connected ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void refreshAngelChain()}
            disabled={angelLoading}
            className="px-3 py-1.5 text-xs rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium disabled:opacity-50 whitespace-nowrap"
          >
            {angelLoading ? 'Refreshing...' : 'Refresh Live F&O'}
          </button>
          <button
            onClick={() => void refreshAngelToken()}
            disabled={angelLoading}
            className="px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Refresh Token
          </button>
          <button
            onClick={() => void runAngelValidation()}
            disabled={angelLoading}
            className="px-3 py-1.5 text-xs rounded border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/30 whitespace-nowrap"
          >
            Validate SmartAPI
          </button>
          <button
            onClick={() => void disconnectAngel()}
            className="px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Disconnect
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {angelStatus.totpSecretsConfigured && (
            <button
              onClick={() => void connectAngelTotp()}
              disabled={angelLoading}
              className="px-3 py-1.5 text-xs rounded bg-emerald-600 text-white font-medium hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
            >
              {angelLoading ? 'Connecting...' : 'Connect via Server TOTP'}
            </button>
          )}
          {angelStatus.apiKeyConfigured ? (
            <>
              <button
                onClick={() => void connectAngelOAuth()}
                disabled={angelLoading}
                className="px-3 py-1.5 text-xs rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium disabled:opacity-50 whitespace-nowrap"
              >
                {angelLoading ? 'Opening Login...' : 'Connect Angel One (OAuth)'}
              </button>
              <button
                onClick={() => void runAngelValidation()}
                disabled={angelLoading}
                className="px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Validate Session
              </button>
              {angelAuthUrl && (
                <a
                  href={angelAuthUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 text-xs rounded border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 whitespace-nowrap"
                >
                  Open Login Tab Directly
                </a>
              )}
            </>
          ) : (
            <button
              onClick={() => void refreshAngelStatus()}
              className="px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Re-Check Secrets
            </button>
          )}
        </div>
      ),
    },
    {
      name: 'NSE Official Bhavcopy MCP (https://mcp.nseindia.in/bhavcopy/cm/mcp)',
      status: nseMcpData?.connected
        ? `Connected (As of ${nseMcpData.asOfDate})`
        : nseMcpLoading
        ? 'Connecting...'
        : 'Error',
      tone: nseMcpData?.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400',
      detail: nseMcpData?.connected
        ? `Official NSE Cash & Index EOD Bhavcopy active (${nseMcpData.cacheStatus.total_records?.toLocaleString('en-IN') ?? '—'} records, ${nseMcpData.cacheStatus.cache_from ?? ''} to ${nseMcpData.cacheStatus.cache_to ?? ''}). Powers 1d Index OHLCV, India VIX, NSE Market Breadth, and Constituent EOD Closes.`
        : nseMcpError || 'Connecting to official NSE Bhavcopy MCP server...',
      costNote:
        'Public official NSE MCP endpoint (free EOD Cash/Index data; does not include intraday ticks or F&O option chains).',
      action: (
        <button
          onClick={() => refreshNseMcpData(true)}
          disabled={nseMcpLoading}
          className="px-3 py-1.5 text-xs rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium disabled:opacity-50 whitespace-nowrap"
        >
          {nseMcpLoading ? 'Refreshing...' : 'Refresh Bhavcopy MCP'}
        </button>
      ),
    },
    {
      name: 'NSE Official Live Cash Market MCP (https://mcp.nseindia.in/cmmkt/mcp)',
      status: nseCmmktData?.connected
        ? `Connected (${nseCmmktData.nseTimestamp})`
        : nseCmmktLoading
        ? 'Connecting...'
        : 'Error',
      tone: nseCmmktData?.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400',
      detail: nseCmmktData?.connected
        ? `Official NSE Cash Market feed (${nseCmmktData.status?.segmentCounts?.EQUITY?.toLocaleString('en-IN') ?? '3,100+'} equities, ${nseCmmktData.indices.sectoral.length} sectoral indices, ${nseCmmktData.status?.crawlIntervalMinutes ?? 1}-min refresh during 09:15–15:30 IST). Powers live/latest NIFTY, BANKNIFTY, India VIX, Sectoral Pulse, Movers & Constituents.`
        : nseCmmktError || 'Connecting to official NSE Live Cash Market MCP server...',
      costNote:
        'Public official NSE CM MCP endpoint (free Cash Market quotes & movers; does not include F&O option chains or futures order books).',
      action: (
        <button
          onClick={() => refreshNseCmmktData(true)}
          disabled={nseCmmktLoading}
          className="px-3 py-1.5 text-xs rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium disabled:opacity-50 whitespace-nowrap"
        >
          {nseCmmktLoading ? 'Refreshing...' : 'Refresh Live CM MCP'}
        </button>
      ),
    },
    {
      name: 'Groww Public NSE Feed (Charts 1m–1d, Option Chains, Futures & Market-IV Greeks)',
      status:
        growwChartData?.connected || growwChainData?.connected
          ? `Connected (${growwChartData?.candles.length ?? 0} × ${timeframe} bars · ${
              growwChainData?.activeExpiry ?? 'Option Chain Active'
            })`
          : growwChartLoading || growwChainLoading
          ? 'Connecting...'
          : 'Error',
      tone:
        growwChartData?.connected || growwChainData?.connected
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-amber-600 dark:text-amber-400',
      detail:
        growwChartData?.connected || growwChainData?.connected
          ? `Streaming live ${instrument} NSE candlesticks (${timeframe}, ${growwChartData?.candles.length ?? 0} bars) plus live Option Chain (${growwChainData?.expiries.length ?? 0} expiries, Lot ${growwChainData?.lotSize ?? '—'}), Futures contracts, and Market-IV solved Option Greeks (Spot ₹${growwChainData?.spotPrice.toFixed(2) ?? growwChartData?.regularMarketPrice.toFixed(2) ?? '—'}).`
          : growwChartError || growwChainError || 'Connecting to Groww Public NSE APIs...',
      costNote: '100% Free public NSE charting & derivatives endpoint (zero login or API key required).',
      action: (
        <button
          onClick={() => {
            void refreshGrowwChart(true);
            void refreshGrowwChain(undefined, instrument, true);
          }}
          disabled={growwChartLoading || growwChainLoading}
          className="px-3 py-1.5 text-xs rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium disabled:opacity-50 whitespace-nowrap"
        >
          {growwChartLoading || growwChainLoading ? 'Refreshing...' : 'Refresh Groww NSE'}
        </button>
      ),
    },
    {
      name: 'Backup Intraday Spot Index Feed (Yahoo Finance ^NSEI / ^NSEBANK)',
      status: yahooIntradayData?.connected
        ? `Standby Backup (${yahooIntradayData.timeframe}, ${yahooIntradayData.candles.length} bars)`
        : 'Automatic Backup (Standby)',
      tone: 'text-slate-600 dark:text-slate-300',
      detail: yahooIntradayData?.connected
        ? `Backup Yahoo Finance ${yahooIntradayData.timeframe} OHLC loaded for ${yahooIntradayData.symbol}. Automatically used only if Groww Public NSE Charting is unreachable.`
        : yahooIntradayError || 'Automatic fallback standby feed if Groww Charting API is unreachable.',
      costNote: 'Free public backup spot feed (Groww NSE Charting API is primary).',
      action: (
        <button
          onClick={() => refreshYahooIntraday(true)}
          disabled={yahooIntradayLoading || timeframe === '1d'}
          className="px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
        >
          {yahooIntradayLoading ? 'Refreshing...' : 'Test Yahoo Backup'}
        </button>
      ),
    },
    {
      name: 'Cloud Operational Database & Auth (Firebase)',
      status: firestoreReachable ? (user ? 'Connected' : 'Ready — Sign In Needed') : 'Unavailable',
      tone: firestoreReachable && user ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400',
      detail: `Project: ${FIREBASE_PROJECT_ID} · DB: ${FIREBASE_DATABASE_ID}. Stores paper trades, decision logs, audit runs, and user preferences.`,
      costNote: 'Free Spark tier quota included; upgrades only needed for high-volume reads.',
      action: user ? (
        <button
          onClick={signOut}
          className="px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          Sign Out ({user.email})
        </button>
      ) : (
        <button
          onClick={signIn}
          className="px-3 py-1.5 text-xs rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium"
        >
          Sign In with Google
        </button>
      ),
    },
    {
      name: 'AI Council Server Engine (Gemini API)',
      status: serverHealth.geminiConfigured ? 'Connected' : 'Not Configured',
      tone: serverHealth.geminiConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400',
      detail: `Server-side @google/genai endpoint using ${serverHealth.geminiModel}. API keys remain strictly on the server.`,
      costNote: 'Requires a valid Gemini API key configured in Secrets.',
      action: (
        <button
          onClick={refreshServerHealth}
          className="px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          Re-Check Server
        </button>
      ),
    },
    {
      name: 'Direct www.nseindia.in Public Probe',
      status: nseProbe ? `HTTP ${nseProbe.httpStatus ?? 'ERR'}` : 'Blocked (HTTP 403)',
      tone: 'text-slate-500 dark:text-slate-400',
      detail: nseProbe
        ? `Live probe (${nseProbe.latencyMs}ms at ${new Date(nseProbe.testedAt).toLocaleTimeString()}): ${nseProbe.reason}`
        : 'Diagnostic check verifying why unauthenticated www.nseindia.in scraping is blocked (use Angel One SmartAPI above for real F&O quotes).',
      costNote: 'Public website HTML endpoint (not an authorized derivatives API).',
      action: (
        <button
          onClick={handleTestNse}
          disabled={probingNse}
          className="px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
        >
          {probingNse ? 'Probing www.nseindia.in...' : 'Test www.nseindia.in'}
        </button>
      ),
    },
    {
      name: 'Central Bank & Macroeconomic RSS Feed (RBI + US Federal Reserve)',
      status:
        newsMacroData && newsMacroData.connectedSources.length > 0
          ? `Connected (${newsMacroData.connectedSources.length} feeds · ${newsMacroData.items.length} releases)`
          : newsMacroLoading
          ? 'Fetching RSS...'
          : 'Unreachable / Partial',
      tone:
        newsMacroData && newsMacroData.connectedSources.length > 0
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-amber-600 dark:text-amber-400',
      detail: newsMacroData
        ? `Connected: ${newsMacroData.connectedSources.join(', ') || 'None'}${
            newsMacroData.unreachableSources.length > 0
              ? ` · Unreachable: ${newsMacroData.unreachableSources.map((u) => `${u.source} (${u.reason})`).join('; ')}`
              : ''
          }. Strict anti-lookahead <= asOf filter active; consensus/surprise fields remain explicitly null (no licensed economic calendar API).`
        : 'Pulls official RBI Press Releases, RBI Notifications & US Federal Reserve Monetary Policy RSS feeds.',
      costNote:
        'Free official central-bank RSS feeds (consensus expectations & market-implied surprise require licensed calendar subscription).',
      action: (
        <button
          onClick={() => void refreshNewsMacro(true)}
          disabled={newsMacroLoading}
          className="px-3 py-1.5 text-xs rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium disabled:opacity-50 whitespace-nowrap"
        >
          {newsMacroLoading ? 'Refreshing RSS...' : 'Refresh Macro RSS'}
        </button>
      ),
    },
    {
      name: 'Google Drive Historical Archive',
      status: 'Not Configured',
      tone: 'text-slate-500 dark:text-slate-400',
      detail:
        'Optional destination for automated daily CSV/Parquet historical backups under your Google account.',
      costNote: 'Free within your Google Drive storage quota; requires explicit Google Drive OAuth authorization.',
      action: <span className="text-xs font-mono text-slate-500">Planned Archive Target</span>,
    },
    {
      name: 'Machine Learning Training Pipeline',
      status: 'Not Configured',
      tone: 'text-slate-500 dark:text-slate-400',
      detail:
        'Offline model training over chronologically split historical datasets once sufficient real observations accumulate.',
      costNote: 'External compute costs apply only when training jobs are provisioned.',
      action: <span className="text-xs font-mono text-slate-500">Future Phase</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Verified Real-Time Connection State · Unconfigured services are explicitly reported
        </div>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Data Sources & External Connections
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          This application never simulates a connected live feed. Below is the exact status of every operational, market-data, archive, and AI integration.
        </p>
      </div>

      {angelValidationReport && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Angel One SmartAPI Runtime Validation Report
            </h3>
            <span
              className={`font-mono font-semibold px-2 py-0.5 rounded border ${
                angelValidationReport.overallStatus === 'PASS'
                  ? 'border-emerald-300 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30'
                  : angelValidationReport.overallStatus === 'PARTIAL'
                  ? 'border-amber-300 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30'
                  : 'border-rose-300 text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30'
              }`}
            >
              {angelValidationReport.overallStatus}
            </span>
          </div>
          <div className="font-mono text-[11px] text-slate-500">
            Validated {new Date(angelValidationReport.validatedAt).toLocaleString()} · Session Connected:{' '}
            {String(angelValidationReport.sessionConnected)}
          </div>
          {angelValidationReport.errors.length > 0 && (
            <ul className="list-disc pl-4 text-rose-600 dark:text-rose-400 space-y-1">
              {angelValidationReport.errors.map((err, idx) => (
                <li key={idx}>{err}</li>
              ))}
            </ul>
          )}
          {angelValidationReport.spotChecks.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-[11px]">
              {angelValidationReport.spotChecks.map((sc) => (
                <div key={sc.instrument} className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
                  Spot {sc.instrument} (Token {sc.token}): LTP={sc.ltp ?? 'null'} · Valid={String(sc.valid)}
                </div>
              ))}
              {angelValidationReport.optionsSummary.map((op) => (
                <div key={op.instrument} className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
                  Options {op.instrument} ({op.activeExpiry}): CE={op.ceCount}, PE={op.peCount} · Greeks={op.greeksSource} · Missing={op.missingFields.join(', ') || 'None'}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="space-y-3">
        {connections.map((conn) => (
          <div
            key={conn.name}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="space-y-1 max-w-2xl">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {conn.name}
                </h3>
                <span className={`text-xs font-mono font-semibold ${conn.tone}`}>
                  {conn.status}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">{conn.detail}</p>
              <p className="text-[11px] text-slate-500">{conn.costNote}</p>
            </div>
            <div className="shrink-0">{conn.action}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
