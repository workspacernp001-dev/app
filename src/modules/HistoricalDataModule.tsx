import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { getDemoCandles, getDemoOptionChain } from '../lib/demoMarketData';

export function HistoricalDataModule() {
  const {
    instrument,
    timeframe,
    historicalSnapshots,
    saveSnapshotMetadata,
    user,
    getActiveCandles,
    getActiveSpotAnchor,
    getActiveVix,
  } = useApp();
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const { candles, isOfficialEod, sourceLabel } = getActiveCandles(instrument, timeframe, 64);
  const spotAnchor = getActiveSpotAnchor(instrument);
  const vix = getActiveVix();
  const optionChain = getDemoOptionChain(instrument, undefined, spotAnchor.price, vix.value);

  const downloadCsv = (filename: string, csvContent: string) => {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCandlesCsv = () => {
    const header = 'instrument,timeframe,timestamp_ist,open,high,low,close,volume,derived_vwap,data_origin\n';
    const origin = isOfficialEod ? 'NSE_BHAVCOPY_MCP_EOD' : 'DEMO_RAW';
    const rows = candles
      .map(
        (c) =>
          `${instrument},${timeframe},${c.timestamp},${c.open},${c.high},${c.low},${c.close},${c.volume},${c.vwap ?? ''},${origin}`
      )
      .join('\n');
    downloadCsv(`${instrument}_${timeframe}_${isOfficialEod ? 'nse_eod' : 'demo'}_ohlcv.csv`, header + rows);
  };

  const handleExportOptionChainCsv = () => {
    const header =
      'instrument,expiry,strike,ce_ltp,ce_iv,ce_oi,ce_delta,pe_ltp,pe_iv,pe_oi,pe_delta,data_origin\n';
    const rows = optionChain
      .map(
        (r) =>
          `${instrument},${r.ce.expiry},${r.strike},${r.ce.ltp},${r.ce.iv},${r.ce.oi},${r.ce.delta},${r.pe.ltp},${r.pe.iv},${r.pe.oi},${r.pe.delta},DEMO_DERIVED_BSM`
      )
      .join('\n');
    downloadCsv(`${instrument}_option_chain_demo.csv`, header + rows);
  };

  const handleExportParquetSchemaManifest = () => {
    const manifest = {
      schemaVersion: '1.0.0',
      datasetName: `${instrument}_${timeframe}_research_snapshot`,
      dataOrigin: isOfficialEod ? 'NSE_BHAVCOPY_MCP_EOD' : 'DEMO',
      timezone: 'Asia/Kolkata',
      chronologicalSplitPolicy: {
        trainPct: 70,
        validationPct: 15,
        testPct: 15,
        leakageGuard: 'Strictly monotonic timestamp ordering; no future-window normalization',
      },
      parquetColumns: [
        { name: 'timestamp_ist', type: 'TIMESTAMP_MILLIS', layer: 'RAW' },
        { name: 'instrument', type: 'UTF8', layer: 'RAW' },
        { name: 'open', type: 'DOUBLE', layer: 'RAW' },
        { name: 'high', type: 'DOUBLE', layer: 'RAW' },
        { name: 'low', type: 'DOUBLE', layer: 'RAW' },
        { name: 'close', type: 'DOUBLE', layer: 'RAW' },
        { name: 'volume', type: 'INT64', layer: 'RAW' },
        { name: 'vwap', type: 'DOUBLE', layer: 'DERIVED' },
      ],
      sampleRecords: candles.slice(0, 10),
    };
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${instrument}_${timeframe}_parquet_schema_manifest.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRegisterSnapshot = async () => {
    await saveSnapshotMetadata({
      datasetName: `${instrument}_${timeframe}_${isOfficialEod ? 'nse_eod' : 'demo'}_archive`,
      instrument,
      timeframe,
      dataOrigin: isOfficialEod ? 'USER_IMPORT' : 'DEMO',
      recordCount: candles.length,
      schemaVersion: 'v1.0-ohlcv',
    });
    setSavedNotice(
      `Snapshot metadata archived (${user ? 'Firestore' : 'Local Session'}).`
    );
  };

  return (
    <div className="space-y-6">
      {/* Architecture & Export Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Raw vs Derived Separation · Schema v1.0 · Timezone Asia/Kolkata · Active: {sourceLabel}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              Historical Data Repository & Future ML Pipeline
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              onClick={handleExportCandlesCsv}
              className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Export OHLCV CSV
            </button>
            <button
              onClick={handleExportOptionChainCsv}
              className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Export Option Chain CSV
            </button>
            <button
              onClick={handleExportParquetSchemaManifest}
              className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Parquet Schema Manifest
            </button>
            <button
              onClick={handleRegisterSnapshot}
              className="px-3.5 py-1.5 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium hover:opacity-90"
            >
              Log Snapshot Metadata
            </button>
          </div>
        </div>

        {savedNotice && (
          <div className="p-2.5 rounded bg-slate-100 dark:bg-slate-800 text-xs">{savedNotice}</div>
        )}

        {/* 3-Tier Storage Architecture */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
          <div className="p-3 rounded border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-semibold">1. Cloud Operational DB (Firestore)</div>
            <p className="text-slate-500">
              Active for workspace preferences, manual paper trades, decision logs, audit runs, and snapshot catalog.
            </p>
          </div>
          <div className="p-3 rounded border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-semibold">2. Google Drive Historical Archive</div>
            <p className="text-slate-500">
              Not yet authorized. Planned destination for bulk CSV/Parquet daily option-chain & candle archives.
            </p>
          </div>
          <div className="p-3 rounded border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-semibold">3. ML Dataset & Chronological Split</div>
            <p className="text-slate-500">
              Collecting data does not auto-train models. Enforces chronological 70/15/15 Train/Val/Test split to block leakage.
            </p>
          </div>
        </div>
      </div>

      {/* Discovered Historical Data Availability (Angel One SmartAPI + NSE Datasets) */}
      <HistoricalAvailabilityPanel />

      {/* Snapshot Catalog */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <h3 className="text-sm font-semibold">Registered Dataset Snapshots ({historicalSnapshots.length})</h3>
        {historicalSnapshots.length === 0 ? (
          <p className="text-xs text-slate-500">
            No snapshot records logged yet. Click "Log Snapshot Metadata" above to catalog the active dataset.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-4 font-sans font-medium">Dataset</th>
                  <th className="py-2 pr-4 font-medium">Instrument</th>
                  <th className="py-2 pr-4 font-medium">Interval</th>
                  <th className="py-2 pr-4 font-medium">Origin</th>
                  <th className="py-2 pr-4 font-medium text-right">Records</th>
                  <th className="py-2 font-medium">Schema</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {historicalSnapshots.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-4 font-sans font-medium">{s.datasetName}</td>
                    <td className="py-2 pr-4">{s.instrument}</td>
                    <td className="py-2 pr-4">{s.timeframe}</td>
                    <td className="py-2 pr-4 text-amber-700 dark:text-amber-400">{s.dataOrigin}</td>
                    <td className="py-2 pr-4 text-right">{s.recordCount}</td>
                    <td className="py-2">{s.schemaVersion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Sample Raw vs Derived Preview */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
          Active Snapshot Preview — {instrument} {timeframe} (First 12 Rows · DEMO)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                <th className="py-2 px-4 font-medium">IST Time</th>
                <th className="py-2 px-4 font-medium text-right">Raw Open</th>
                <th className="py-2 px-4 font-medium text-right">Raw High</th>
                <th className="py-2 px-4 font-medium text-right">Raw Low</th>
                <th className="py-2 px-4 font-medium text-right">Raw Close</th>
                <th className="py-2 px-4 font-medium text-right">Raw Volume</th>
                <th className="py-2 px-4 font-medium text-right">Derived VWAP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {candles.slice(0, 12).map((c, idx) => (
                  <tr key={idx}>
                    <td className="py-2 px-4">{c.timestamp}</td>
                    <td className="py-2 px-4 text-right">{c.open.toFixed(2)}</td>
                    <td className="py-2 px-4 text-right">{c.high.toFixed(2)}</td>
                    <td className="py-2 px-4 text-right">{c.low.toFixed(2)}</td>
                    <td className="py-2 px-4 text-right">{c.close.toFixed(2)}</td>
                    <td className="py-2 px-4 text-right">{c.volume.toLocaleString('en-IN')}</td>
                    <td className="py-2 px-4 text-right">{c.vwap?.toFixed(2) ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
  );
}

function HistoricalAvailabilityPanel() {
  const {
    angelAvailabilityBundle,
    angelAvailabilityLoading,
    fetchAngelDataAvailability,
    angelStatus,
  } = useApp();

  React.useEffect(() => {
    if (!angelAvailabilityBundle && !angelAvailabilityLoading) {
      void fetchAngelDataAvailability();
    }
  }, [angelStatus.connected]);

  const rows = angelAvailabilityBundle?.records ?? [];
  const windowLimits = angelAvailabilityBundle?.smartApiWindowLimits ?? {
    '1m': 30,
    '3m': 60,
    '5m': 100,
    '10m': 100,
    '15m': 200,
    '30m': 200,
    '1h': 400,
    '1d': 2000,
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            SmartAPI Actual Coverage Discovery · Zero Fabricated 5Y Assumptions ·{' '}
            {angelAvailabilityBundle?.brokerConnected ? 'Angel One Connected' : 'Broker Login Required for Full Probe'}
          </div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
            Data Availability Inventory (Per Instrument, Exchange &amp; Interval)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Official SmartAPI request-window caps: {Object.entries(windowLimits).map(([tf, days]) => `${tf}: ${days}d`).join(' · ')}.
            These are per-request limits, not total provider retention; expired historical option contracts &amp; historical Greeks are never fabricated.
          </p>
        </div>

        <button
          onClick={() => void fetchAngelDataAvailability()}
          disabled={angelAvailabilityLoading}
          className="px-3.5 py-1.5 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium disabled:opacity-50"
        >
          {angelAvailabilityLoading ? 'Discovering History...' : 'Discover Actual History'}
        </button>
      </div>

      {angelAvailabilityBundle?.derivativesDisclosure && (
        <div className="p-3 rounded border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 text-xs text-amber-800 dark:text-amber-200">
          {angelAvailabilityBundle.derivativesDisclosure}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs font-mono tabular-nums">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="py-2 pr-3 font-sans font-medium">Instrument</th>
              <th className="py-2 pr-3 font-medium">Type</th>
              <th className="py-2 pr-3 font-medium">Exch / Token</th>
              <th className="py-2 pr-3 font-medium">TF (Max/Req)</th>
              <th className="py-2 pr-3 font-medium">Earliest Candle</th>
              <th className="py-2 pr-3 font-medium">Latest Candle</th>
              <th className="py-2 pr-3 font-medium text-right">Candles</th>
              <th className="py-2 pr-3 font-medium">Coverage</th>
              <th className="py-2 pr-3 font-medium">Gaps / OI</th>
              <th className="py-2 pr-3 font-medium">Last Retrieved</th>
              <th className="py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={11} className="py-4 text-center font-sans text-slate-500">
                  Click &quot;Discover Actual History&quot; to inspect genuine available date ranges.
                </td>
              </tr>
            ) : (
              rows.map((r, idx) => (
                <tr key={`${r.token}-${r.timeframe}-${idx}`}>
                  <td className="py-2 pr-3 font-sans font-medium text-slate-900 dark:text-slate-100">{r.instrument}</td>
                  <td className="py-2 pr-3">{r.assetClass}</td>
                  <td className="py-2 pr-3">{r.exchange}:{r.token}</td>
                  <td className="py-2 pr-3">{r.timeframe} ({r.maxDaysPerRequest}d)</td>
                  <td className="py-2 pr-3">{r.earliestAvailable ?? '—'}</td>
                  <td className="py-2 pr-3">{r.latestAvailable ?? '—'}</td>
                  <td className="py-2 pr-3 text-right">{r.candleCount.toLocaleString('en-IN')}</td>
                  <td className="py-2 pr-3">{r.coverageLabel}</td>
                  <td className="py-2 pr-3">
                    {r.missingGapsCount > 0 ? `${r.missingGapsCount} gap(s)` : '0 gaps'}
                    {r.oiAvailable !== null ? ` · OI: ${r.oiAvailable ? 'Yes' : 'No'}` : ''}
                  </td>
                  <td className="py-2 pr-3">
                    {r.lastRetrievedAt ? new Date(r.lastRetrievedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST' : '—'}
                  </td>
                  <td className="py-2 font-semibold">
                    <span
                      className={
                        r.status === 'AVAILABLE'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : r.status === 'REQUIRES_BROKER'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
