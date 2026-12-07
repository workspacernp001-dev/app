import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Newspaper,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import type {
  NewsConfirmationStatus,
  NewsImportanceLevel,
  NewsMacroCategory,
  NewsSourceHealth,
} from '../types/domain';

const ALL_18_CATEGORIES: NewsMacroCategory[] = [
  'Macroeconomic Data',
  'Central Bank Policy & Liquidity',
  'Exchange & Regulatory Circulars',
  'Derivatives & Expiry Structure',
  'Institutional Flows (FII/FPI/DII)',
  'Corporate Results & Guidance',
  'Mergers, Acquisitions & Restructuring',
  'Government Policy & Fiscal Announcements',
  'Taxation & Regulatory Reform',
  'Commodities, Crude Oil & Energy',
  'FX, Bond Yields & Sovereign Rates',
  'Global Equity & Risk Sentiment',
  'Banking & Financial Sector News',
  'IT, Technology & AI Sector News',
  'Industrial, Infrastructure & Auto',
  'Geopolitical & Supply-Chain Events',
  'Operational / Exchange Disruptions',
  'Unverified / Rumor',
];

function formatIstTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Timestamp Not Provided by Source';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Timestamp Not Provided by Source';
  return (
    new Date(ms).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }) + ' IST'
  );
}

function formatCrore(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'Unavailable';
  const sign = val > 0 ? '+' : '';
  return `${sign}₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Cr`;
}

export function MarketNewsModule() {
  const {
    newsMacroData,
    newsMacroLoading,
    refreshNewsMacro,
    fiiDiiData,
    fiiDiiLoading,
    refreshFiiDii,
  } = useApp();

  const [regionFilter, setRegionFilter] = useState<'ALL' | NewsSourceHealth['region']>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | NewsMacroCategory>('ALL');
  const [importanceFilter, setImportanceFilter] = useState<'ALL' | NewsImportanceLevel>('ALL');
  const [confirmFilter, setConfirmFilter] = useState<'ALL' | NewsConfirmationStatus>('ALL');
  const [showHealthMatrix, setShowHealthMatrix] = useState(true);

  const sourceHealth = newsMacroData?.sourceHealth ?? [];
  const newsOnlyHealth = sourceHealth.filter((s) => s.status !== 'NON_NEWS_MARKET_DATA');
  const marketDataMcpHealth = sourceHealth.filter((s) => s.status === 'NON_NEWS_MARKET_DATA');

  const sourceRegionByName = useMemo(() => {
    const map = new Map<string, NewsSourceHealth['region']>();
    for (const s of sourceHealth) map.set(s.name, s.region);
    return map;
  }, [sourceHealth]);

  const filteredItems = useMemo(() => {
    const items = newsMacroData?.items ?? [];
    return items.filter((item) => {
      if (regionFilter !== 'ALL') {
        const reg = sourceRegionByName.get(item.source);
        if (reg !== regionFilter) return false;
      }
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (importanceFilter !== 'ALL' && item.importance !== importanceFilter) return false;
      if (confirmFilter !== 'ALL' && item.confirmationStatus !== confirmFilter) return false;
      return true;
    });
  }, [newsMacroData, regionFilter, categoryFilter, importanceFilter, confirmFilter, sourceRegionByName]);

  const councilCtx = newsMacroData?.aiCouncilNewsContext;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Newspaper className="w-5 h-5 text-slate-700 dark:text-slate-300" />
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Market News, Institutional Flows (FII/FPI &amp; DII) &amp; Official Source Registry
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Probes official NSE, BSE, SEBI, RBI, Indian Government, US Federal/Treasury/BLS/BEA/EIA, ECB, BoE, IMF, World Bank, OPEC, NSDL, CDSL, Reuters &amp; AP URLs. Missing publication dates remain <code className="font-mono">null</code>; zero fabricated headlines or flows.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshFiiDii(true)}
            disabled={fiiDiiLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${fiiDiiLoading ? 'animate-spin' : ''}`} />
            {fiiDiiLoading ? 'Probing FII/DII...' : 'Refresh FII/DII'}
          </button>
          <button
            type="button"
            onClick={() => void refreshNewsMacro(true)}
            disabled={newsMacroLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${newsMacroLoading ? 'animate-spin' : ''}`} />
            {newsMacroLoading ? 'Probing 35 URLs...' : 'Refresh News Feeds'}
          </button>
        </div>
      </div>

      {/* SECTION 1: Genuine FII/FPI & DII Cash Market Flows */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Genuine FII / FPI &amp; DII Cash-Market Equity Flows (₹ Crore)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {fiiDiiData?.derivativesOiNote ||
                'Cash Market Equity Flows only (₹ Crore). Derivatives Participant OI is tracked separately and never mixed with Cash numbers.'}
            </p>
          </div>
          {fiiDiiData?.latest && (
            <span
              className={`px-2.5 py-0.5 text-[11px] font-mono font-semibold rounded border ${
                fiiDiiData.isStaleRetained
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
              }`}
            >
              {fiiDiiData.latest.status} · {fiiDiiData.latest.date}
              {fiiDiiData.isStaleRetained ? ' · STALE RETAINED' : ''}
            </span>
          )}
        </div>

        {fiiDiiData?.staleNote && (
          <div className="p-3 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{fiiDiiData.staleNote}</span>
          </div>
        )}

        {fiiDiiData?.latest ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                FII / FPI Net Cash Flow
              </div>
              <div
                className={`text-xl font-mono font-semibold ${
                  (fiiDiiData.latest.fiiNetCr ?? 0) >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatCrore(fiiDiiData.latest.fiiNetCr)}
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                Buy: {formatCrore(fiiDiiData.latest.fiiGrossBuyCr)} · Sell:{' '}
                {formatCrore(fiiDiiData.latest.fiiGrossSellCr)}
              </div>
            </div>

            <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                DII Net Cash Flow
              </div>
              <div
                className={`text-xl font-mono font-semibold ${
                  (fiiDiiData.latest.diiNetCr ?? 0) >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatCrore(fiiDiiData.latest.diiNetCr)}
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                Buy: {formatCrore(fiiDiiData.latest.diiGrossBuyCr)} · Sell:{' '}
                {formatCrore(fiiDiiData.latest.diiGrossSellCr)}
              </div>
            </div>

            <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Combined Institutional Net · Source
              </div>
              <div
                className={`text-xl font-mono font-semibold ${
                  (fiiDiiData.latest.totalNetCr ?? 0) >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatCrore(fiiDiiData.latest.totalNetCr)}
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                {fiiDiiData.latest.source} · Checked {formatIstTimestamp(fiiDiiData.latest.fetchedAt)}
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-mono text-slate-600 dark:text-slate-400">
            {fiiDiiLoading
              ? 'Probing NSE, SEBI, NSDL & CDSL endpoints for latest verified Cash Market FII/FPI & DII flows...'
              : 'No verified FII/DII numeric row retrieved right now (all public pages blocked automated extraction or require interactive browser session). Zero sample numbers fabricated.'}
          </div>
        )}

        {/* Institutional Flow Source Health Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-1.5 pr-3 font-medium">Institutional Source</th>
                <th className="py-1.5 pr-3 font-medium">Status</th>
                <th className="py-1.5 pr-3 font-medium">HTTP</th>
                <th className="py-1.5 pr-3 font-medium">Checked (IST)</th>
                <th className="py-1.5 font-medium">Observed Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(fiiDiiData?.sources ?? []).map((src) => (
                <tr key={src.url}>
                  <td className="py-1.5 pr-3 font-medium whitespace-nowrap">
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      {src.name}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </td>
                  <td className="py-1.5 pr-3 font-mono">
                    <span
                      className={
                        src.status === 'AVAILABLE'
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : src.status === 'HTML_ONLY'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {src.status}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3 font-mono">{src.httpStatus ?? '—'}</td>
                  <td className="py-1.5 pr-3 font-mono whitespace-nowrap">
                    {formatIstTimestamp(src.lastCheckedAt)}
                  </td>
                  <td className="py-1.5 text-slate-600 dark:text-slate-400">{src.reason || 'OK'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 2: AI Council News Context Summary */}
      {councilCtx && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              Structured AI Council News Context (Available via <code className="font-mono">/api/council/news-context</code>)
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono">
              <span
                className={
                  councilCtx.eventRiskLevel === 'ELEVATED'
                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                    : councilCtx.eventRiskLevel === 'MODERATE'
                    ? 'text-amber-600 dark:text-amber-400 font-semibold'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
              >
                Event Risk: {councilCtx.eventRiskLevel}
              </span>
              <span>Critical/High: {councilCtx.criticalOrHighItemsCount}</span>
              <span>Active News Sources: {councilCtx.sourceHealthSummary.availableNewsSources}</span>
              <span>Blocked/Empty/Timeout: {councilCtx.sourceHealthSummary.blockedOrTimeoutSources}</span>
              <span>NSE MCP Segregated: {councilCtx.sourceHealthSummary.marketDataFeedsSeparated}</span>
            </div>
          </div>
          {councilCtx.activeEventWindows.length > 0 && (
            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
              Key Active Releases: {councilCtx.activeEventWindows.slice(0, 3).join(' | ')}
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: News Feed Filters & Items */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Verified Financial, Regulatory &amp; Macro Headlines ({filteredItems.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value as 'ALL' | NewsSourceHealth['region'])}
              className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">All Regions</option>
              <option value="INDIA_NSE">NSE India</option>
              <option value="INDIA_BSE">BSE India</option>
              <option value="INDIA_SEBI">SEBI</option>
              <option value="INDIA_RBI">RBI</option>
              <option value="INDIA_GOV">Gov of India</option>
              <option value="US">US Official</option>
              <option value="INTERNATIONAL">International</option>
              <option value="MEDIA">Reuters / AP</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | NewsMacroCategory)}
              className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 max-w-[230px]"
            >
              <option value="ALL">All 18 Categories</option>
              {ALL_18_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={importanceFilter}
              onChange={(e) => setImportanceFilter(e.target.value as 'ALL' | NewsImportanceLevel)}
              className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">All Importance</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>

            <select
              value={confirmFilter}
              onChange={(e) => setConfirmFilter(e.target.value as 'ALL' | NewsConfirmationStatus)}
              className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">All Confirmation</option>
              <option value="confirmed">Confirmed</option>
              <option value="provisional">Provisional</option>
              <option value="unverified">Unverified</option>
            </select>
          </div>
        </div>

        <div className="space-y-3">
          {filteredItems.length === 0 ? (
            <div className="p-6 text-center text-xs font-mono text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-md">
              {newsMacroLoading
                ? 'Probing mandatory official and wire feeds...'
                : 'No verified headlines match the active filters.'}
            </div>
          ) : (
            filteredItems.map((item) => (
              <div
                key={item.id}
                className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 space-y-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 max-w-4xl">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {item.source}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {item.category}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-semibold ${
                          item.importance === 'Critical'
                            ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                            : item.importance === 'High'
                            ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {item.importance}
                      </span>
                      <span className="text-slate-500">
                        {item.confirmationStatus} · {item.lifecycleStatus}
                      </span>
                    </div>
                    <a
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:underline inline-flex items-center gap-1"
                    >
                      {item.title}
                      <ExternalLink className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                    </a>
                  </div>

                  <div className="text-right text-[11px] font-mono space-y-0.5 shrink-0">
                    <div className="flex items-center justify-end gap-1">
                      {item.causalImpactDirection === 'Positive' ? (
                        <TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : item.causalImpactDirection === 'Negative' ? (
                        <TrendingDown className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                      ) : null}
                      <span
                        className={
                          item.causalImpactDirection === 'Positive'
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : item.causalImpactDirection === 'Negative'
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-slate-600 dark:text-slate-300'
                        }
                      >
                        {item.causalImpactDirection}
                      </span>
                    </div>
                    <div className="text-slate-500">
                      Published: {formatIstTimestamp(item.publishedAt)}
                    </div>
                    <div className="text-slate-400">
                      Retrieved: {formatIstTimestamp(item.retrievedAt)}
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {item.summary}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800/70">
                  <span>
                    Causal Rationale: <strong className="font-medium text-slate-700 dark:text-slate-300">{item.causalImpactRationale}</strong>
                  </span>
                  <span className="font-mono">
                    Sectors: {item.affectedIndicesAndSectors.join(', ')} · Consensus:{' '}
                    {item.consensus ?? 'null'}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* SECTION 4: Full Mandatory 35-Endpoint Source Health Matrix */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Mandatory Source Registry Health Matrix ({newsOnlyHealth.length} News/Flow Endpoints + {marketDataMcpHealth.length} Segregated NSE Market-Data MCPs)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Every configured URL shows real live HTTP probe status, format detection, latency, and timestamp. NSE Bhavcopy &amp; CM Live MCP endpoints are strictly separated as NON_NEWS_MARKET_DATA.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowHealthMatrix((s) => !s)}
            className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {showHealthMatrix ? 'Hide Matrix' : 'Show Matrix'}
          </button>
        </div>

        {showHealthMatrix && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Region</th>
                  <th className="py-2 pr-3 font-medium">Source Endpoint</th>
                  <th className="py-2 pr-3 font-medium">Kind</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">HTTP</th>
                  <th className="py-2 pr-3 font-medium">Format</th>
                  <th className="py-2 pr-3 font-medium">Items</th>
                  <th className="py-2 pr-3 font-medium">Latency</th>
                  <th className="py-2 font-medium">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                {sourceHealth.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-3 font-sans text-[11px] whitespace-nowrap">{s.region}</td>
                    <td className="py-2 pr-3 font-sans">
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                      >
                        {s.name}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                    <td className="py-2 pr-3 text-[11px]">{s.feedKind}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {s.status === 'AVAILABLE' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> AVAILABLE
                        </span>
                      ) : s.status === 'NON_NEWS_MARKET_DATA' ? (
                        <span className="text-sky-600 dark:text-sky-400 font-semibold">
                          NON_NEWS_MARKET_DATA
                        </span>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400">{s.status}</span>
                      )}
                    </td>
                    <td className="py-2 pr-3">{s.httpStatus ?? '—'}</td>
                    <td className="py-2 pr-3 font-sans text-[11px]">{s.formatDetected}</td>
                    <td className="py-2 pr-3">{s.itemCount}</td>
                    <td className="py-2 pr-3">{s.latencyMs}ms</td>
                    <td className="py-2 font-sans text-[11px] text-slate-500 max-w-xs truncate" title={s.reason}>
                      {s.reason || 'OK'}
                    </td>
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
