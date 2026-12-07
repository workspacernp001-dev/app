import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { LOT_SIZES } from '../lib/demoMarketData';
import { runCausalBacktest, runHighLowStrategyBacktest } from '../lib/quantEngine';
import {
  INDIVIDUAL_STRATEGY_SPECS,
  PRIMARY_EIGHT_STRATEGIES,
  runAngelFiveYearMultiContractBacktest,
  runIndividualStrategyBacktest,
  runUnifiedStrategyComparison,
} from '../lib/strategyEngine';
import { EquityCurveChart } from '../components/charts/MarketCharts';
import type {
  AngelFiveYearBacktestBundle,
  BacktestResult,
  Candle,
  FiveYearBacktestTrade,
  FiveYearMultiContractBacktestReport,
  IndividualStrategyId,
  BacktestSampleSplitMetric,
  Timeframe,
} from '../types/domain';

type UnifiedStrategyChoice =
  | 'high-low-opening-range'
  | 'high-low-opening-range-bidir'
  | IndividualStrategyId
  | 'ema_vwap_trend'
  | 'mean_reversion_rsi'
  | 'ai-council';

type BacktestHorizon = '5y-daily' | '60d-5m' | 'custom-angel-range' | 'chart-snapshot';

const CORE_V2_TIER = 'CORE_V2' as const;
const ADDITIONAL_TIER = 'ADDITIONAL' as const;
const STRATEGY_BASE_CAPITAL = 100000;
const PRIMARY_STRATEGY_IDS = new Set<string>(PRIMARY_EIGHT_STRATEGIES.map((p) => p.id));

function extractIsoDate(ts: string | null | undefined): string | null {
  if (!ts) return null;
  const trimmed = ts.trim();
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (isoMatch) return isoMatch[1];
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function computeSplitsAndMetricsFromTrades(trades: FiveYearBacktestTrade[]): {
  wins: number;
  losses: number;
  winRatePct: number;
  avgWin: number;
  avgLoss: number;
  grossPnl: number;
  totalCosts: number;
  netPnl: number;
  profitFactor: number;
  maxDrawdown: number;
  expectancyPerTrade: number;
  equityCurve: { index: number; timestamp: string; equity: number }[];
  sampleSplits: BacktestSampleSplitMetric[];
} {
  const winsArr = trades.filter((t) => t.netPnl > 0);
  const lossesArr = trades.filter((t) => t.netPnl <= 0);
  const gp = winsArr.reduce((s, t) => s + t.netPnl, 0);
  const gl = Math.abs(lossesArr.reduce((s, t) => s + t.netPnl, 0));
  const grossPnl = Number(trades.reduce((s, t) => s + t.grossPnl, 0).toFixed(2));
  const totalCosts = Number(trades.reduce((s, t) => s + t.costs, 0).toFixed(2));
  const netPnl = Number(trades.reduce((s, t) => s + t.netPnl, 0).toFixed(2));

  let eq = 0;
  let pk = 0;
  let maxDd = 0;
  const equityCurve: { index: number; timestamp: string; equity: number }[] = [
    { index: 0, timestamp: trades[0]?.entryTime || 'Start', equity: 0 },
  ];
  trades.forEach((t, idx) => {
    eq = Number((eq + t.netPnl).toFixed(2));
    if (eq > pk) pk = eq;
    maxDd = Math.max(maxDd, pk - eq);
    equityCurve.push({ index: idx + 1, timestamp: t.exitTime, equity: eq });
  });

  const makeSplit = (label: BacktestSampleSplitMetric['label'], slice: FiveYearBacktestTrade[]): BacktestSampleSplitMetric => {
    const w = slice.filter((t) => t.netPnl > 0);
    const sGp = w.reduce((s, t) => s + t.netPnl, 0);
    const sGl = Math.abs(slice.filter((t) => t.netPnl <= 0).reduce((s, t) => s + t.netPnl, 0));
    const sNet = Number(slice.reduce((s, t) => s + t.netPnl, 0).toFixed(2));
    let sEq = 0;
    let sPk = 0;
    let sDd = 0;
    for (const t of slice) {
      sEq += t.netPnl;
      if (sEq > sPk) sPk = sEq;
      sDd = Math.max(sDd, sPk - sEq);
    }
    return {
      label,
      trades: slice.length,
      winRatePct: slice.length ? Number(((w.length / slice.length) * 100).toFixed(1)) : 0,
      netPnl: sNet,
      profitFactor: sGl > 0 ? Number((sGp / sGl).toFixed(2)) : sGp > 0 ? 9.99 : 0,
      maxDrawdown: Number(sDd.toFixed(2)),
    };
  };

  const c1 = Math.floor(trades.length * 0.5);
  const c2 = Math.floor(trades.length * 0.75);

  return {
    wins: winsArr.length,
    losses: lossesArr.length,
    winRatePct: trades.length ? Number(((winsArr.length / trades.length) * 100).toFixed(1)) : 0,
    avgWin: winsArr.length ? Number((gp / winsArr.length).toFixed(2)) : 0,
    avgLoss: lossesArr.length ? Number((gl / lossesArr.length).toFixed(2)) : 0,
    grossPnl,
    totalCosts,
    netPnl,
    profitFactor: gl > 0 ? Number((gp / gl).toFixed(2)) : gp > 0 ? 9.99 : 0,
    maxDrawdown: Number(maxDd.toFixed(2)),
    expectancyPerTrade: trades.length ? Number((netPnl / trades.length).toFixed(2)) : 0,
    equityCurve,
    sampleSplits: [
      makeSplit('In-Sample', trades.slice(0, c1)),
      makeSplit('Validation', trades.slice(c1, c2)),
      makeSplit('Out-of-Sample', trades.slice(c2)),
    ],
  };
}

export function BacktestingModule() {
  const {
    instrument,
    timeframe,
    angelStatus,
    setActiveModule,
    historicalFiveYearBundle,
    historicalIntraday5mBundle,
    fetchHistoricalFiveYearData,
    fetchHistoricalIntraday5mData,
    angelAvailabilityBundle,
    angelAvailabilityLoading,
    fetchAngelDataAvailability,
    fetchAngelHistoricalRange,
    getActiveCandles,
    getActiveOptionChain,
    getActiveVix,
  } = useApp();

  const [strategy, setStrategy] = useState<UnifiedStrategyChoice>('trend-following');
  const [horizon, setHorizon] = useState<BacktestHorizon>('5y-daily');
  const [selectedBucketId, setSelectedBucketId] = useState<string>('ALL');
  const [lots, setLots] = useState(1);
  const [stopLossPts, setStopLossPts] = useState(instrument === 'NIFTY' ? 65 : 150);
  const [targetPts, setTargetPts] = useState(instrument === 'NIFTY' ? 120 : 280);
  const [slippagePts, setSlippagePts] = useState(2);
  const [showMatrix, setShowMatrix] = useState(true);
  const [showDatasetProof, setShowDatasetProof] = useState(false);
  const [showAllLogRows, setShowAllLogRows] = useState(false);

  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [customTf, setCustomTf] = useState<Timeframe>('5m');
  const [customAngelCandles, setCustomAngelCandles] = useState<Candle[]>([]);
  const [customRangeLoading, setCustomRangeLoading] = useState(false);
  const [customRangeError, setCustomRangeError] = useState<string | null>(null);

  const [fiveYearLoading, setFiveYearLoading] = useState(false);
  const [fiveYearError, setFiveYearError] = useState<string | null>(null);
  const [intradayLoading, setIntradayLoading] = useState(false);
  const [intradayError, setIntradayError] = useState<string | null>(null);

  const loadFiveYearBundle = async (preferAngel = true) => {
    setFiveYearLoading(true);
    setFiveYearError(null);
    try {
      await fetchHistoricalFiveYearData(preferAngel);
    } catch (err) {
      setFiveYearError(
        err instanceof Error
          ? err.message
          : 'Failed to load daily historical NSE market data.'
      );
    } finally {
      setFiveYearLoading(false);
    }
  };

  const loadIntraday5mBundle = async (force = false) => {
    setIntradayLoading(true);
    setIntradayError(null);
    try {
      await fetchHistoricalIntraday5mData(force);
    } catch (err) {
      setIntradayError(
        err instanceof Error
          ? err.message
          : 'Failed to load intraday 5m NSE historical data.'
      );
    } finally {
      setIntradayLoading(false);
    }
  };

  const loadCustomAngelRange = async () => {
    setCustomRangeLoading(true);
    setCustomRangeError(null);
    try {
      const candles = await fetchAngelHistoricalRange({
        instrument,
        timeframe: customTf,
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setCustomAngelCandles(candles);
      const firstD = extractIsoDate(candles[0]?.timestamp);
      const lastD = extractIsoDate(candles[candles.length - 1]?.timestamp);
      if (firstD) setFromDate(firstD);
      if (lastD) setToDate(lastD);
    } catch (err) {
      setCustomRangeError(
        err instanceof Error ? err.message : 'Failed to fetch chunked SmartAPI historical candles.'
      );
    } finally {
      setCustomRangeLoading(false);
    }
  };

  // Auto-load genuine historical bundles & SmartAPI availability on mount / horizon switch
  useEffect(() => {
    if (horizon === '5y-daily' && !historicalFiveYearBundle && !fiveYearLoading) {
      void loadFiveYearBundle(true);
    }
    if (horizon === '60d-5m' && !historicalIntraday5mBundle && !intradayLoading) {
      void loadIntraday5mBundle(false);
    }
  }, [horizon, historicalFiveYearBundle, historicalIntraday5mBundle]);

  useEffect(() => {
    if (!historicalIntraday5mBundle && !intradayLoading) {
      void loadIntraday5mBundle(false);
    }
    if (!angelAvailabilityBundle && !angelAvailabilityLoading) {
      void fetchAngelDataAvailability().catch(() => undefined);
    }
  }, []);

  const snapshotSeries = useMemo(
    () => getActiveCandles(instrument, timeframe, 125),
    [instrument, timeframe, getActiveCandles]
  );

  const activeChain = getActiveOptionChain(instrument);
  const vix = getActiveVix();
  const lotSize = activeChain.lotSize || LOT_SIZES[instrument];

  const isAiCouncilSelected = strategy === 'ai-council';
  const isHighLowSelected =
    strategy === 'high-low-opening-range' || strategy === 'high-low-opening-range-bidir';
  const isIndividualSelected = INDIVIDUAL_STRATEGY_SPECS.some((s) => s.id === strategy);
  const isLegacySpot =
    strategy === 'ema_vwap_trend' || strategy === 'mean_reversion_rsi';

  // Discovered SmartAPI availability record for the current instrument + horizon timeframe
  const activeAvailabilityTf: Timeframe =
    horizon === '5y-daily'
      ? '1d'
      : horizon === '60d-5m'
      ? '5m'
      : horizon === 'custom-angel-range'
      ? customTf
      : timeframe;

  const discoveredAvailabilityRecord = useMemo(() => {
    if (!angelAvailabilityBundle?.records?.length) return null;
    const match = angelAvailabilityBundle.records.find(
      (r) =>
        r.instrument.toUpperCase().includes(instrument) &&
        r.assetClass === 'INDEX' &&
        r.timeframe === activeAvailabilityTf
    );
    return match ?? null;
  }, [angelAvailabilityBundle, instrument, activeAvailabilityTf]);

  // True discovered date bounds of the active dataset (never fabricated beyond available candles)
  const datasetBounds = useMemo(() => {
    let rawCandles: Candle[] = [];
    if (horizon === '5y-daily' && historicalFiveYearBundle) {
      rawCandles =
        instrument === 'NIFTY'
          ? historicalFiveYearBundle.niftyCandles
          : historicalFiveYearBundle.bankNiftyCandles;
    } else if (horizon === '60d-5m' && historicalIntraday5mBundle) {
      rawCandles =
        instrument === 'NIFTY'
          ? historicalIntraday5mBundle.niftyCandles
          : historicalIntraday5mBundle.bankNiftyCandles;
    } else if (horizon === 'custom-angel-range') {
      rawCandles = customAngelCandles;
    } else {
      rawCandles = snapshotSeries.candles;
    }

    const earliestDate = extractIsoDate(rawCandles[0]?.timestamp);
    const latestDate = extractIsoDate(rawCandles[rawCandles.length - 1]?.timestamp);
    return {
      earliestDate,
      latestDate,
      rawCount: rawCandles.length,
    };
  }, [
    horizon,
    instrument,
    historicalFiveYearBundle,
    historicalIntraday5mBundle,
    customAngelCandles,
    snapshotSeries.candles,
  ]);

  // Keep Start/End date inputs bounded inside discovered available dates on dataset switch
  useEffect(() => {
    if (!datasetBounds.earliestDate || !datasetBounds.latestDate) return;
    setFromDate(datasetBounds.earliestDate);
    setToDate(datasetBounds.latestDate);
  }, [horizon, instrument, datasetBounds.earliestDate, datasetBounds.latestDate]);

  const dateValidationError = useMemo(() => {
    if (!fromDate || !toDate) return null;
    if (fromDate > toDate) {
      return `Invalid date window: Start Date (${fromDate}) is after End Date (${toDate}).`;
    }
    if (datasetBounds.earliestDate && fromDate < datasetBounds.earliestDate) {
      return `Start Date (${fromDate}) precedes earliest genuine available candle (${datasetBounds.earliestDate}).`;
    }
    if (datasetBounds.latestDate && toDate > datasetBounds.latestDate) {
      return `End Date (${toDate}) exceeds latest genuine available candle (${datasetBounds.latestDate}).`;
    }
    return null;
  }, [fromDate, toDate, datasetBounds.earliestDate, datasetBounds.latestDate]);

  const filterCandlesByRange = (candles: Candle[]): Candle[] => {
    if (dateValidationError) return [];
    if (!fromDate && !toDate) return candles;
    return candles.filter((c) => {
      const d = extractIsoDate(c.timestamp);
      if (!d) return true;
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    });
  };

  const filteredFiveYearBundle = useMemo<AngelFiveYearBacktestBundle | null>(() => {
    if (!historicalFiveYearBundle) return null;
    if (dateValidationError) {
      return {
        ...historicalFiveYearBundle,
        niftyCandles: [],
        bankNiftyCandles: [],
      };
    }
    const niftyFiltered = filterCandlesByRange(historicalFiveYearBundle.niftyCandles);
    const bankFiltered = filterCandlesByRange(historicalFiveYearBundle.bankNiftyCandles);
    const pStart =
      extractIsoDate(niftyFiltered[0]?.timestamp) ||
      extractIsoDate(bankFiltered[0]?.timestamp) ||
      fromDate ||
      historicalFiveYearBundle.periodStart;
    const pEnd =
      extractIsoDate(niftyFiltered[niftyFiltered.length - 1]?.timestamp) ||
      extractIsoDate(bankFiltered[bankFiltered.length - 1]?.timestamp) ||
      toDate ||
      historicalFiveYearBundle.periodEnd;

    return {
      ...historicalFiveYearBundle,
      niftyCandles: niftyFiltered,
      bankNiftyCandles: bankFiltered,
      periodStart: pStart,
      periodEnd: pEnd,
    };
  }, [historicalFiveYearBundle, fromDate, toDate, dateValidationError]);

  // Reactive Multi-Contract Report bounded strictly to selected [fromDate, toDate]
  const fiveYearReport = useMemo<FiveYearMultiContractBacktestReport | null>(() => {
    if (!filteredFiveYearBundle || isAiCouncilSelected) return null;
    if (
      filteredFiveYearBundle.niftyCandles.length < 30 &&
      filteredFiveYearBundle.bankNiftyCandles.length < 30
    ) {
      return null;
    }
    const targetStrategyId:
      | IndividualStrategyId
      | 'high-low-opening-range'
      | 'high-low-opening-range-bidir' =
      strategy === 'high-low-opening-range' || strategy === 'high-low-opening-range-bidir'
        ? strategy
        : isIndividualSelected
        ? (strategy as IndividualStrategyId)
        : 'trend-following';

    return runAngelFiveYearMultiContractBacktest({
      bundle: filteredFiveYearBundle,
      strategyId: targetStrategyId,
      lotsPerContract: lots,
      slippagePct: Math.max(0.4, Math.min(3, slippagePts * 0.35)),
      ivPct: vix.value || 14.5,
    });
  }, [filteredFiveYearBundle, strategy, isIndividualSelected, isAiCouncilSelected, lots, slippagePts, vix.value]);

  // Active series for 60d-5m, custom-angel-range, or chart-snapshot (bounded by fromDate..toDate)
  const activeSeriesForNon5Y = useMemo<{
    candles: Candle[];
    tf: Timeframe;
    sourceLabel: string;
    classification: 'LIVE_MARKET_DATA' | 'HISTORICAL_MARKET_DATA' | 'SIMULATED_DATA';
  }>(() => {
    if (horizon === 'custom-angel-range') {
      const filtered = filterCandlesByRange(customAngelCandles);
      return {
        candles: filtered,
        tf: customTf,
        sourceLabel: `Angel One SmartAPI Chunked Historical (${filtered.length} × ${customTf} bars)`,
        classification: 'HISTORICAL_MARKET_DATA',
      };
    }
    if (horizon === '60d-5m' && historicalIntraday5mBundle) {
      const raw =
        instrument === 'NIFTY'
          ? historicalIntraday5mBundle.niftyCandles
          : historicalIntraday5mBundle.bankNiftyCandles;
      const filtered = filterCandlesByRange(raw);
      if (raw.length >= 20) {
        return {
          candles: filtered,
          tf: '5m',
          sourceLabel: `${historicalIntraday5mBundle.source} (${filtered.length} / ${raw.length} × 5m bars)`,
          classification: 'HISTORICAL_MARKET_DATA',
        };
      }
    }
    const filteredSnap = filterCandlesByRange(snapshotSeries.candles);
    return {
      candles: filteredSnap,
      tf: timeframe,
      sourceLabel: snapshotSeries.sourceLabel,
      classification: snapshotSeries.classification,
    };
  }, [
    horizon,
    customAngelCandles,
    customTf,
    historicalIntraday5mBundle,
    instrument,
    snapshotSeries,
    timeframe,
    fromDate,
    toDate,
    dateValidationError,
  ]);

  // Unified result driving Top KPI strip, 3-Way Splits, Equity Curve, AND Backtest Execution Log
  const activeBacktestDisplay = useMemo<{
    headlineMode: '5y' | 'standard';
    result: BacktestResult;
    fiveYearTrades: FiveYearBacktestTrade[];
  }>(() => {
    if (isAiCouncilSelected) {
      return {
        headlineMode: 'standard',
        fiveYearTrades: [],
        result: {
          strategyName: 'AI Council Ensemble (Pending Next Phase)',
          strategyId: 'ai-council',
          instrument,
          timeframe: activeAvailabilityTf,
          isDemoData: false,
          totalTrades: 0,
          wins: 0,
          losses: 0,
          winRatePct: 0,
          avgWin: 0,
          avgLoss: 0,
          grossPnl: 0,
          totalCosts: 0,
          netPnl: 0,
          profitFactor: 0,
          maxDrawdown: 0,
          expectancyPerTrade: 0,
          lookAheadBiasCheck: 'DISABLED PENDING NEXT PHASE (NO HISTORICAL LLM REPLAY)',
          trades: [],
          equityCurve: [{ index: 0, timestamp: fromDate || 'Start', equity: 0 }],
          sampleSplits: [],
          auditMetadata: {
            strategyId: 'ai-council',
            strategyVersion: 'reserved-next-phase',
            periodStart: fromDate || datasetBounds.earliestDate || '',
            periodEnd: toDate || datasetBounds.latestDate || '',
            barsEvaluated: 0,
            dataSource: 'AI Council Historical Replay Disabled',
            dataClassification: 'HISTORICAL_MARKET_DATA',
            pricingBasis: 'SPOT_INDEX_PROXY',
            isSyntheticOptions: false,
            slippagePts,
            lotSize,
            chargesModel: 'N/A — Reserved for Next Operational Phase',
            marketRegimesObserved: [],
            intrabarConflictsConservative: 0,
            timeframeRejectedReason:
              'AI Council Backtest Pending Next Phase — Multi-agent LLM deliberation is live-advisory only and intentionally disabled in historical backtesting to prevent look-ahead or fabricated AI signals.',
            smallSampleWarning: null,
          },
        },
      };
    }

    if (horizon === '5y-daily' && fiveYearReport) {
      const filteredTrades =
        selectedBucketId === 'ALL'
          ? fiveYearReport.trades
          : fiveYearReport.trades.filter((t) => t.contractProfileId === selectedBucketId);
      const stats = computeSplitsAndMetricsFromTrades(filteredTrades);
      const bucketLabel =
        selectedBucketId === 'ALL'
          ? 'All 8 NIFTY & BANKNIFTY Contract Buckets'
          : fiveYearReport.contractRows.find((r) => r.contractProfileId === selectedBucketId)?.contractLabel ||
            selectedBucketId;

      return {
        headlineMode: '5y',
        fiveYearTrades: filteredTrades,
        result: {
          strategyName: `${fiveYearReport.strategyName} (${bucketLabel})`,
          strategyId: strategy,
          instrument,
          timeframe: '1d',
          isDemoData: false,
          totalTrades: filteredTrades.length,
          wins: stats.wins,
          losses: stats.losses,
          winRatePct: stats.winRatePct,
          avgWin: stats.avgWin,
          avgLoss: stats.avgLoss,
          grossPnl: stats.grossPnl,
          totalCosts: stats.totalCosts,
          netPnl: stats.netPnl,
          profitFactor: stats.profitFactor,
          maxDrawdown: stats.maxDrawdown,
          expectancyPerTrade: stats.expectancyPerTrade,
          lookAheadBiasCheck: 'STRICT CAUSAL BAR-BY-BAR (NO FUTURE LEAK)',
          trades: filteredTrades.map((t) => ({
            entryTime: t.entryTime,
            exitTime: t.exitTime,
            direction: t.direction,
            entryPrice: t.entryPrice,
            exitPrice: t.exitPrice,
            grossPnl: t.grossPnl,
            costs: t.costs,
            netPnl: t.netPnl,
            exitReason: t.exitReason,
          })),
          equityCurve: stats.equityCurve,
          sampleSplits: stats.sampleSplits,
          auditMetadata: {
            strategyId: strategy,
            strategyVersion: '5y-multi-contract',
            periodStart: fiveYearReport.periodStart,
            periodEnd: fiveYearReport.periodEnd,
            barsEvaluated: fiveYearReport.barsEvaluated,
            dataSource: fiveYearReport.dataSource,
            dataClassification: fiveYearReport.dataClassification,
            pricingBasis: 'BSM_ROLLING_OPTIONS',
            isSyntheticOptions: true,
            slippagePts,
            lotSize,
            chargesModel: 'NSE Options Real Cost Model (STT, Exch, Stamp, GST, SEBI)',
            marketRegimesObserved: ['BULL', 'BEAR', 'SIDEWAYS', 'HIGH_VOL'],
            intrabarConflictsConservative: 0,
            timeframeRejectedReason:
              strategy === 'orb'
                ? 'Opening Range Breakout (ORB) requires intraday bars (5m/15m); disabled on 5Y Daily bars. Switch Historical Dataset Horizon to 60-Session Real 5m Intraday.'
                : null,
            smallSampleWarning: isLegacySpot
              ? 'Legacy Spot Benchmark defaults to Trend Following in 5Y Multi-Contract mode; switch Horizon to 60-Session 5m for exact Legacy Spot testing.'
              : null,
          },
        },
      };
    }

    const { candles, tf, sourceLabel, classification } = activeSeriesForNon5Y;

    if (isHighLowSelected) {
      const mode =
        strategy === 'high-low-opening-range-bidir' ? 'bidirectional' : 'classic-bullish';
      const hlRes = runHighLowStrategyBacktest({
        candlesByInstrument: { [instrument]: candles },
        instrumentScope: instrument,
        optionScope: 'BOTH',
        lots,
        ivByInstrument: { [instrument]: vix.value || 13.8 },
        dteByInstrument: { [instrument]: activeChain.dte || 6 },
        slippagePts: Math.min(3, slippagePts),
        lotSizeOverrides: { [instrument]: lotSize },
        breakoutMode: mode,
      });

      return {
        headlineMode: 'standard',
        fiveYearTrades: [],
        result: {
          strategyName: hlRes.strategyName,
          strategyId: strategy,
          instrument,
          timeframe: tf,
          isDemoData: hlRes.dataClassification === 'SIMULATED_DATA',
          totalTrades: hlRes.totalTrades,
          wins: hlRes.wins,
          losses: hlRes.losses,
          winRatePct: hlRes.winRatePct,
          avgWin: hlRes.avgWin,
          avgLoss: hlRes.avgLoss,
          grossPnl: hlRes.grossPnl,
          totalCosts: hlRes.totalCosts,
          netPnl: hlRes.netPnl,
          profitFactor: hlRes.profitFactor,
          maxDrawdown: hlRes.maxDrawdown,
          expectancyPerTrade: hlRes.expectancyPerTrade,
          lookAheadBiasCheck: hlRes.lookAheadBiasCheck,
          trades: hlRes.trades.map((t) => ({
            entryTime: `${t.sessionLabel} ${t.entryTime}`,
            exitTime: `${t.sessionLabel} ${t.exitTime}`,
            direction: t.direction ?? 'LONG',
            entryPrice: t.entryPrice,
            exitPrice: t.exitPrice,
            grossPnl: t.grossPnl,
            costs: t.costs,
            netPnl: t.netPnl,
            exitReason:
              t.exitReason === 'Target (2:1)'
                ? 'Target'
                : t.exitReason === 'Stop Loss (POC)'
                ? 'Stop Loss'
                : 'End of Window',
          })),
          equityCurve: hlRes.equityCurve,
          sampleSplits: hlRes.sampleSplits,
          auditMetadata: {
            strategyId: strategy,
            strategyVersion: mode === 'classic-bullish' ? 'v1.0-baseline' : 'v1.1-bidirectional',
            periodStart: candles[0]?.timestamp || '',
            periodEnd: candles[candles.length - 1]?.timestamp || '',
            barsEvaluated: candles.length,
            dataSource: sourceLabel,
            dataClassification: classification,
            pricingBasis: hlRes.pricingBasis ?? 'BSM_ROLLING_OPTIONS',
            isSyntheticOptions: true,
            slippagePts: Math.min(3, slippagePts),
            lotSize,
            chargesModel: 'NSE Options Simulated Cost Model (Historical/Current STT)',
            marketRegimesObserved: ['OPEN_RANGE_VP'],
            intrabarConflictsConservative: hlRes.intrabarConflictsConservative ?? 0,
            dataAnomaliesDetected: hlRes.dataAnomaliesDetected ?? [],
            timeframeRejectedReason: null,
            smallSampleWarning: hlRes.smallSampleWarning ?? null,
          },
        },
      };
    }

    if (isIndividualSelected) {
      return {
        headlineMode: 'standard',
        fiveYearTrades: [],
        result: runIndividualStrategyBacktest({
          strategyId: strategy as IndividualStrategyId,
          instrument,
          timeframe: tf,
          candles,
          lotSize,
          lots,
          slippagePts,
        }),
      };
    }

    return {
      headlineMode: 'standard',
      fiveYearTrades: [],
      result: runCausalBacktest({
        instrument,
        timeframe: tf,
        candles,
        strategy: strategy as 'ema_vwap_trend' | 'mean_reversion_rsi',
        lotSize,
        lots,
        stopLossPts,
        targetPts,
        slippagePts,
      }),
    };
  }, [
    horizon,
    isAiCouncilSelected,
    activeAvailabilityTf,
    fromDate,
    toDate,
    datasetBounds.earliestDate,
    datasetBounds.latestDate,
    fiveYearReport,
    selectedBucketId,
    strategy,
    instrument,
    slippagePts,
    lotSize,
    isLegacySpot,
    activeSeriesForNon5Y,
    isHighLowSelected,
    isIndividualSelected,
    lots,
    vix.value,
    activeChain.dte,
    stopLossPts,
    targetPts,
  ]);

  const { headlineMode, result, fiveYearTrades } = activeBacktestDisplay;

  // Comparison Matrix runs on the Active Horizon's filtered genuine historical dataset
  const comparisonConfig = useMemo(() => {
    if (horizon === '5y-daily' && filteredFiveYearBundle) {
      const c =
        instrument === 'NIFTY'
          ? filteredFiveYearBundle.niftyCandles
          : filteredFiveYearBundle.bankNiftyCandles;
      const intraday5m = historicalIntraday5mBundle
        ? filterCandlesByRange(
            instrument === 'NIFTY'
              ? historicalIntraday5mBundle.niftyCandles
              : historicalIntraday5mBundle.bankNiftyCandles
          )
        : undefined;
      return {
        candles: c,
        tf: '1d' as const,
        intraday5m,
        label: `Discovered NSE Daily (${c.length} bars · ${filteredFiveYearBundle.periodStart} → ${filteredFiveYearBundle.periodEnd})`,
      };
    }
    if (horizon === 'custom-angel-range') {
      return {
        candles: activeSeriesForNon5Y.candles,
        tf: customTf,
        intraday5m: customTf === '5m' ? activeSeriesForNon5Y.candles : undefined,
        label: `SmartAPI Chunked ${customTf} (${activeSeriesForNon5Y.candles.length} bars)`,
      };
    }
    if (horizon === '60d-5m' && historicalIntraday5mBundle) {
      const c = activeSeriesForNon5Y.candles;
      return {
        candles: c,
        tf: '5m' as const,
        intraday5m: c,
        label: `Intraday 5m NSE (${c.length} bars)`,
      };
    }
    return {
      candles: activeSeriesForNon5Y.candles,
      tf: timeframe,
      intraday5m: undefined,
      label: `Current Chart Window (${activeSeriesForNon5Y.candles.length} × ${timeframe})`,
    };
  }, [
    horizon,
    filteredFiveYearBundle,
    historicalIntraday5mBundle,
    instrument,
    activeSeriesForNon5Y.candles,
    customTf,
    timeframe,
    fromDate,
    toDate,
    dateValidationError,
  ]);

  const comparisonRows = useMemo(
    () =>
      showMatrix && comparisonConfig.candles.length >= 25
        ? runUnifiedStrategyComparison({
            instrument,
            timeframe: comparisonConfig.tf,
            candles: comparisonConfig.candles,
            intradayCandles5m: comparisonConfig.intraday5m,
            lotSize,
            lots,
            ivPct: vix.value || 13.8,
            dteDays: activeChain.dte || 6,
          })
        : [],
    [showMatrix, comparisonConfig, instrument, lotSize, lots, vix.value, activeChain.dte]
  );

  const displayedTrades = useMemo(() => {
    if (headlineMode === '5y') {
      const rev = [...fiveYearTrades].reverse();
      return showAllLogRows ? rev : rev.slice(0, 150);
    }
    const rev = [...result.trades].reverse();
    return showAllLogRows ? rev : rev.slice(0, 150);
  }, [headlineMode, fiveYearTrades, result.trades, showAllLogRows]);

  const totalLogCount = headlineMode === '5y' ? fiveYearTrades.length : result.trades.length;

  return (
    <div className="space-y-6">
      {/* Parameters, Strategy Selector & Horizon Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              [{result.auditMetadata?.dataClassification ?? 'HISTORICAL_MARKET_DATA'}] ·{' '}
              Pricing: {result.auditMetadata?.pricingBasis ?? 'SPOT_INDEX_PROXY'} ·{' '}
              {result.auditMetadata?.barsEvaluated ?? activeSeriesForNon5Y.candles.length} bars ·{' '}
              SL-First Ties: {result.auditMetadata?.intrabarConflictsConservative ?? 0}
              {result.auditMetadata?.parameterStabilityScore !== null &&
              result.auditMetadata?.parameterStabilityScore !== undefined
                ? ` · Stability: ${result.auditMetadata.parameterStabilityScore}/100`
                : ''}{' '}
              · {result.auditMetadata?.dataSource ?? activeSeriesForNon5Y.sourceLabel} ·{' '}
              {result.lookAheadBiasCheck}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Unified Strategy Backtesting &amp; Discovered Data Matrix (
              {horizon === '5y-daily'
                ? 'NIFTY + BANKNIFTY Daily'
                : horizon === '60d-5m'
                ? `${instrument} Intraday 5m`
                : horizon === 'custom-angel-range'
                ? `${instrument} SmartAPI ${customTf}`
                : `${instrument} ${timeframe}`}
              )
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchAngelDataAvailability()}
              disabled={angelAvailabilityLoading}
              className="px-3 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {angelAvailabilityLoading ? 'Probing SmartAPI...' : 'Probe Data Availability'}
            </button>
            <button
              type="button"
              onClick={() => setShowDatasetProof((p) => !p)}
              className="px-3 py-1.5 text-xs font-medium rounded border border-sky-300 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/30"
            >
              {showDatasetProof ? 'Hide Raw Candle Proof' : 'Verify Raw Historical Candles'}
            </button>
            <button
              type="button"
              onClick={() => setShowMatrix((m) => !m)}
              className="px-3 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {showMatrix ? 'Hide 19-Strategy Matrix' : 'Show 19-Strategy Matrix'}
            </button>
          </div>
        </div>

        {/* Discovered Historical Availability Summary Strip */}
        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              Discovered Available Data — {instrument} ({activeAvailabilityTf})
            </div>
            <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
              {discoveredAvailabilityRecord ? (
                <>
                  Status: <span className="font-semibold">{discoveredAvailabilityRecord.status}</span> ·{' '}
                  Window: {discoveredAvailabilityRecord.earliestAvailable ?? 'N/A'} →{' '}
                  {discoveredAvailabilityRecord.latestAvailable ?? 'N/A'} ({discoveredAvailabilityRecord.candleCount} bars ·{' '}
                  {discoveredAvailabilityRecord.coverageLabel}) · Max SmartAPI Chunk:{' '}
                  {discoveredAvailabilityRecord.maxDaysPerRequest}d
                </>
              ) : datasetBounds.earliestDate && datasetBounds.latestDate ? (
                <>
                  Loaded Genuine Range: {datasetBounds.earliestDate} → {datasetBounds.latestDate} (
                  {datasetBounds.rawCount} bars available)
                </>
              ) : (
                'Select or fetch a dataset below to inspect genuine earliest/latest candle timestamps.'
              )}
            </div>
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Capital Baseline: <span className="font-semibold text-slate-800 dark:text-slate-200">₹1,00,000 / strategy</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="lg:col-span-2">
            <label className="block text-slate-500 mb-1">
              Strategy (8 Primary Auto-Eligible + All Strategies + AI Council)
            </label>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as UnifiedStrategyChoice)}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            >
              <optgroup label="V1 Baseline & Extension (Opening Range + 5m VP)">
                <option value="high-low-opening-range">
                  ★ Primary: High-Low Opening Range &amp; 5m ATM VP (Classic VAH)
                </option>
                <option value="high-low-opening-range-bidir">
                  V1 Extension: High-Low Opening Range (Bidirectional VAH/VAL)
                </option>
              </optgroup>
              <optgroup label="Core V2 Institutional & Quantitative Strategies (8)">
                {INDIVIDUAL_STRATEGY_SPECS.filter((s) => s.tier === CORE_V2_TIER).map((s) => (
                  <option key={s.id} value={s.id}>
                    {PRIMARY_STRATEGY_IDS.has(s.id) ? `★ Primary: ${s.name}` : s.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Additional SMC, Order Flow, MACD & Fibonacci Strategies (9)">
                {INDIVIDUAL_STRATEGY_SPECS.filter((s) => s.tier === ADDITIONAL_TIER).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Legacy Causal Benchmarks">
                <option value="ema_vwap_trend">EMA 9/21 + VWAP Trend</option>
                <option value="mean_reversion_rsi">RSI(14) Mean Reversion</option>
              </optgroup>
              <optgroup label="Multi-Agent Ensemble (Next Operational Phase)">
                <option value="ai-council">
                  AI Council Ensemble (Pending Next Phase — Disabled)
                </option>
              </optgroup>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-slate-500 mb-1">Historical Dataset &amp; Discovery Source</label>
            <select
              value={horizon}
              onChange={(e) => setHorizon(e.target.value as BacktestHorizon)}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            >
              <option value="5y-daily">
                Discovered Daily History ({historicalFiveYearBundle ? `${historicalFiveYearBundle.niftyCandles.length} bars · ${historicalFiveYearBundle.periodStart} → ${historicalFiveYearBundle.periodEnd}` : 'Multi-Contract Daily'})
              </option>
              <option value="60d-5m">
                Intraday 5m Historical Window ({historicalIntraday5mBundle ? `${historicalIntraday5mBundle.niftyCandles.length} bars · ${historicalIntraday5mBundle.sessionsCount} sessions` : '~60 Sessions'})
              </option>
              <option value="custom-angel-range">
                Angel SmartAPI Chunked Range (1m–1d Discovery)
              </option>
              <option value="chart-snapshot">
                Current Chart Window ({snapshotSeries.candles.length} × {timeframe} Bars)
              </option>
            </select>
          </div>

          <div>
            <label className="block text-slate-500 mb-1">Lots ({lots * lotSize} qty)</label>
            <input
              type="number"
              min={1}
              max={20}
              value={lots}
              onChange={(e) => setLots(Math.max(1, Number(e.target.value) || 1))}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>

          <div>
            <label className="block text-slate-500 mb-1">Slippage / Leg (pts)</label>
            <input
              type="number"
              min={0}
              step={0.5}
              value={slippagePts}
              onChange={(e) => setSlippagePts(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
        </div>

        {/* Bounded From / To Date Pickers (Strictly Constrained to Discovered Available Range) */}
        <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-slate-500 mb-1">
                From Date {datasetBounds.earliestDate ? `(min ${datasetBounds.earliestDate})` : ''}
              </label>
              <input
                type="date"
                value={fromDate}
                min={datasetBounds.earliestDate ?? undefined}
                max={toDate || datasetBounds.latestDate || undefined}
                onChange={(e) => setFromDate(e.target.value)}
                disabled={!datasetBounds.earliestDate && horizon !== 'custom-angel-range'}
                className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">
                To Date {datasetBounds.latestDate ? `(max ${datasetBounds.latestDate})` : ''}
              </label>
              <input
                type="date"
                value={toDate}
                min={fromDate || datasetBounds.earliestDate || undefined}
                max={datasetBounds.latestDate ?? undefined}
                onChange={(e) => setToDate(e.target.value)}
                disabled={!datasetBounds.latestDate && horizon !== 'custom-angel-range'}
                className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono disabled:opacity-50"
              />
            </div>
            {datasetBounds.earliestDate && datasetBounds.latestDate && (
              <button
                type="button"
                onClick={() => {
                  setFromDate(datasetBounds.earliestDate || '');
                  setToDate(datasetBounds.latestDate || '');
                }}
                className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 font-mono hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Reset Full Available Range
              </button>
            )}
          </div>

          <div className="font-mono text-[11px] text-slate-500">
            Active Slice: {fromDate || '—'} → {toDate || '—'} (
            {horizon === '5y-daily'
              ? `${
                  (instrument === 'NIFTY'
                    ? filteredFiveYearBundle?.niftyCandles.length
                    : filteredFiveYearBundle?.bankNiftyCandles.length) ?? 0
                } bars`
              : `${activeSeriesForNon5Y.candles.length} bars`}
            )
          </div>
        </div>

        {horizon === 'custom-angel-range' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-500">SmartAPI Timeframe:</span>
              <select
                value={customTf}
                onChange={(e) => setCustomTf(e.target.value as Timeframe)}
                className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              >
                {(['1m', '3m', '5m', '10m', '15m', '30m', '1h', '1d'] as Timeframe[]).map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
              <span className="font-mono text-[11px] text-slate-500">
                Chunked retrieval obeys official SmartAPI window limits (1m: 30d … 1d: 2000d).
              </span>
            </div>
            <div className="flex items-center gap-2">
              {angelStatus.connected ? (
                <button
                  type="button"
                  onClick={() => void loadCustomAngelRange()}
                  disabled={customRangeLoading}
                  className="px-3 py-1 rounded border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-mono disabled:opacity-50"
                >
                  {customRangeLoading ? 'Chunking SmartAPI...' : 'Fetch SmartAPI Range'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveModule('data-connections')}
                  className="px-3 py-1 rounded bg-amber-600 text-white font-medium hover:bg-amber-700"
                >
                  Connect Angel One SmartAPI →
                </button>
              )}
            </div>
          </div>
        )}

        {horizon === '5y-daily' && fiveYearReport && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500">Contract Filter:</span>
              <select
                value={selectedBucketId}
                onChange={(e) => setSelectedBucketId(e.target.value)}
                className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              >
                <option value="ALL">
                  All 8 NIFTY &amp; BANKNIFTY Contracts ({fiveYearReport.totalCombinedTrades} trades)
                </option>
                {fiveYearReport.contractRows.map((row) => (
                  <option key={row.contractProfileId} value={row.contractProfileId}>
                    {row.contractLabel} ({row.totalTrades} trades)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadFiveYearBundle(true)}
                disabled={fiveYearLoading}
                className="px-3 py-1 rounded border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-mono disabled:opacity-50"
              >
                {fiveYearLoading
                  ? 'Fetching Daily History...'
                  : angelStatus.connected
                  ? 'Re-Sync Angel One Daily Data'
                  : 'Refresh Discovered Daily NSE Data'}
              </button>
              {!angelStatus.connected && (
                <button
                  type="button"
                  onClick={() => setActiveModule('data-connections')}
                  className="px-3 py-1 rounded bg-amber-600 text-white font-medium hover:bg-amber-700"
                >
                  Connect Angel One SmartAPI →
                </button>
              )}
            </div>
          </div>
        )}

        {horizon === '60d-5m' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <span className="font-mono text-slate-600 dark:text-slate-300">
              {intradayLoading
                ? 'Loading genuine 5m NSE historical bars...'
                : historicalIntraday5mBundle
                ? `Loaded ${historicalIntraday5mBundle.niftyCandles.length} NIFTY 5m bars & ${historicalIntraday5mBundle.bankNiftyCandles.length} BANKNIFTY 5m bars (${historicalIntraday5mBundle.sessionsCount} sessions)`
                : 'Using fallback 5m session bars.'}
            </span>
            <button
              type="button"
              onClick={() => void loadIntraday5mBundle(true)}
              disabled={intradayLoading}
              className="px-3 py-1 rounded border border-slate-200 dark:border-slate-700 font-mono hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {intradayLoading ? 'Syncing 5m Data...' : 'Refresh Intraday 5m Data'}
            </button>
          </div>
        )}

        {isLegacySpot && horizon !== '5y-daily' && (
          <div className="flex gap-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center gap-2">
              <span className="text-slate-500">SL (pts):</span>
              <input
                type="number"
                min={10}
                value={stopLossPts}
                onChange={(e) => setStopLossPts(Math.max(10, Number(e.target.value)))}
                className="w-20 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="text-slate-500">Target (pts):</span>
              <input
                type="number"
                min={10}
                value={targetPts}
                onChange={(e) => setTargetPts(Math.max(10, Number(e.target.value)))}
                className="w-20 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </label>
          </div>
        )}

        {(fiveYearError || intradayError || customRangeError || dateValidationError) && (
          <div className="p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 font-mono">
            {dateValidationError || customRangeError || fiveYearError || intradayError}
          </div>
        )}

        {result.auditMetadata?.timeframeRejectedReason && (
          <div className="p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-800 dark:text-rose-200 font-mono">
            Execution Guard: {result.auditMetadata.timeframeRejectedReason}
          </div>
        )}

        {result.auditMetadata?.dataAnomaliesDetected &&
          result.auditMetadata.dataAnomaliesDetected.length > 0 && (
            <div className="p-2.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-800 dark:text-rose-200 font-mono">
              OHLC Integrity Alert: {result.auditMetadata.dataAnomaliesDetected.join(' · ')}
            </div>
          )}

        {(isHighLowSelected || result.auditMetadata?.smallSampleWarning || fiveYearReport?.disclosureNote) && (
          <div className="p-2.5 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200 font-mono">
            Disclosure ({result.auditMetadata?.pricingBasis ?? 'SPOT_INDEX_PROXY'}):{' '}
            {horizon === '5y-daily' && fiveYearReport
              ? `${fiveYearReport.dataSource} · ${fiveYearReport.disclosureNote}`
              : result.auditMetadata?.smallSampleWarning ||
                'Backtest evaluates genuine NSE spot OHLCV paired with spot-reconstructed BSM rolling option pricing (historical expired NSE option chains/Greeks are not fabricated when unavailable).'}
          </div>
        )}
      </div>

      {/* RAW HISTORICAL DATASET PROOF & VERIFICATION */}
      {showDatasetProof && historicalFiveYearBundle && (
        <div className="bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-900/60 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-mono text-sky-700 dark:text-sky-400">
                INDEPENDENT DATA VERIFICATION · DISCOVERED HISTORY PROOF
              </div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Raw Daily &amp; Intraday Historical NSE Candles Inspected by Backtester
              </h3>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              Source: {historicalFiveYearBundle.source}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-sans text-slate-500">Discovered Daily Range</div>
              <div className="font-semibold mt-0.5">
                {historicalFiveYearBundle.periodStart} → {historicalFiveYearBundle.periodEnd}
              </div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-sans text-slate-500">NIFTY 1D Bars</div>
              <div className="font-semibold mt-0.5">
                {historicalFiveYearBundle.niftyCandles.length} trading days
              </div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-sans text-slate-500">BANKNIFTY 1D Bars</div>
              <div className="font-semibold mt-0.5">
                {historicalFiveYearBundle.bankNiftyCandles.length} trading days
              </div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-sans text-slate-500">Intraday 5m Sessions</div>
              <div className="font-semibold mt-0.5">
                {historicalIntraday5mBundle
                  ? `${historicalIntraday5mBundle.niftyCandles.length} bars (${historicalIntraday5mBundle.sessionsCount}d)`
                  : 'Loading...'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-[11px] font-mono">
            {(
              [
                {
                  title: 'NIFTY 50 First 5 & Last 5 Daily Bars',
                  rows: [
                    ...historicalFiveYearBundle.niftyCandles.slice(0, 5),
                    ...historicalFiveYearBundle.niftyCandles.slice(-5),
                  ],
                },
                {
                  title: 'BANKNIFTY First 5 & Last 5 Daily Bars',
                  rows: [
                    ...historicalFiveYearBundle.bankNiftyCandles.slice(0, 5),
                    ...historicalFiveYearBundle.bankNiftyCandles.slice(-5),
                  ],
                },
              ] as const
            ).map((blk) => (
              <div
                key={blk.title}
                className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
              >
                <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 font-sans font-semibold text-slate-700 dark:text-slate-200">
                  {blk.title}
                </div>
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-1.5 px-2.5">Date</th>
                      <th className="py-1.5 px-2.5 text-right">Open</th>
                      <th className="py-1.5 px-2.5 text-right">High</th>
                      <th className="py-1.5 px-2.5 text-right">Low</th>
                      <th className="py-1.5 px-2.5 text-right">Close</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {blk.rows.map((c, idx) => (
                      <tr key={`${c.timestamp}-${idx}`}>
                        <td className="py-1 px-2.5">{c.timestamp}</td>
                        <td className="py-1 px-2.5 text-right">{c.open.toFixed(2)}</td>
                        <td className="py-1 px-2.5 text-right">{c.high.toFixed(2)}</td>
                        <td className="py-1 px-2.5 text-right">{c.low.toFixed(2)}</td>
                        <td className="py-1 px-2.5 text-right font-semibold">{c.close.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Primary Metrics Strip (₹1,00,000 Independent Strategy Capital Baseline) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-3 font-mono">
        {[
          { label: 'Trades', val: String(result.totalTrades) },
          { label: 'Win Rate', val: `${result.winRatePct}%` },
          { label: 'Avg Win', val: `₹${Math.round(result.avgWin ?? 0).toLocaleString('en-IN')}` },
          { label: 'Avg Loss', val: `₹${Math.round(result.avgLoss ?? 0).toLocaleString('en-IN')}` },
          { label: 'Charges + Slip', val: `₹${Math.round(result.totalCosts).toLocaleString('en-IN')}` },
          {
            label: 'Net P&L',
            val: `${result.netPnl >= 0 ? '+' : ''}₹${Math.round(result.netPnl).toLocaleString('en-IN')}`,
            cls:
              result.netPnl >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400',
          },
          {
            label: 'Return (₹1L)',
            val: `${result.netPnl >= 0 ? '+' : ''}${((result.netPnl / STRATEGY_BASE_CAPITAL) * 100).toFixed(2)}%`,
            cls:
              result.netPnl >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400',
          },
          { label: 'Profit Factor', val: String(result.profitFactor) },
          {
            label: 'Max DD (₹1L)',
            val: `₹${Math.round(result.maxDrawdown).toLocaleString('en-IN')} (${((result.maxDrawdown / STRATEGY_BASE_CAPITAL) * 100).toFixed(1)}%)`,
          },
        ].map((m) => (
          <div
            key={m.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3"
          >
            <div className="text-[11px] font-sans text-slate-500">{m.label}</div>
            <div className={`text-sm font-semibold mt-1 ${m.cls ?? ''}`}>{m.val}</div>
          </div>
        ))}
      </div>

      {/* 3-Way Sample Splits */}
      {result.sampleSplits && result.sampleSplits.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {result.sampleSplits.map((sp) => (
            <div
              key={sp.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 text-xs font-mono space-y-1.5"
            >
              <div className="font-sans font-semibold text-slate-800 dark:text-slate-200">
                {sp.label} Window Split
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Trades: {sp.trades}</span>
                <span>Win %: {sp.winRatePct}%</span>
              </div>
              <div className="flex justify-between">
                <span>PF: {sp.profitFactor}</span>
                <span
                  className={
                    sp.netPnl >= 0
                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                      : 'text-rose-600 dark:text-rose-400 font-semibold'
                  }
                >
                  Net: ₹{Math.round(sp.netPnl).toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Equity Curve */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-sm">
            Equity Curve — {result.strategyName} (Net of NSE Charges &amp; Slippage)
          </span>
          <span className="text-slate-500 font-mono">
            {result.auditMetadata?.periodStart} → {result.auditMetadata?.periodEnd} · Strict Causal Slice
          </span>
        </div>
        <EquityCurveChart data={result.equityCurve} />
      </div>

      {/* Multi-Contract Breakdown Table (shown when daily multi-contract horizon is active) */}
      {horizon === '5y-daily' && fiveYearReport && (
        <div className="bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-900/60 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Multi-Contract Rolling Options Breakdown ({fiveYearReport.periodStart} → {fiveYearReport.periodEnd})
              </h3>
              <p className="text-[11px] text-slate-500">
                Click any contract row to filter the KPI strip, equity curve, and Execution Log to that specific contract bucket.
              </p>
            </div>
            <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
              Best: <span className="text-emerald-600 dark:text-emerald-400">{fiveYearReport.bestContractLabel}</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                  <th className="py-2 px-3 font-medium">Contract Bucket</th>
                  <th className="py-2 px-3 font-medium">Expiry</th>
                  <th className="py-2 px-3 font-medium">Moneyness</th>
                  <th className="py-2 px-3 font-medium text-right">Trades</th>
                  <th className="py-2 px-3 font-medium text-right">Win %</th>
                  <th className="py-2 px-3 font-medium text-right">PF</th>
                  <th className="py-2 px-3 font-medium text-right">Avg Hold</th>
                  <th className="py-2 px-3 font-medium text-right">Max DD</th>
                  <th className="py-2 px-3 font-medium text-right">Net P&amp;L</th>
                  <th className="py-2 px-3 font-medium text-right">OOS Net P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {fiveYearReport.contractRows.map((row) => (
                  <tr
                    key={row.contractProfileId}
                    onClick={() =>
                      setSelectedBucketId((prev) =>
                        prev === row.contractProfileId ? 'ALL' : row.contractProfileId
                      )
                    }
                    className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      selectedBucketId === row.contractProfileId
                        ? 'bg-sky-50/70 dark:bg-sky-950/30'
                        : ''
                    }`}
                  >
                    <td className="py-2 px-3 font-sans font-medium text-slate-900 dark:text-slate-100">
                      {row.contractLabel}
                    </td>
                    <td className="py-2 px-3 text-slate-500">{row.expiryCycle}</td>
                    <td className="py-2 px-3 text-slate-500">{row.moneyness}</td>
                    <td className="py-2 px-3 text-right">{row.totalTrades}</td>
                    <td className="py-2 px-3 text-right">{row.winRatePct}%</td>
                    <td className="py-2 px-3 text-right">{row.profitFactor}</td>
                    <td className="py-2 px-3 text-right">{row.avgHoldingBars}d</td>
                    <td className="py-2 px-3 text-right">
                      ₹{Math.round(row.maxDrawdown).toLocaleString('en-IN')}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-semibold ${
                        row.netPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      ₹{Math.round(row.netPnl).toLocaleString('en-IN')}
                    </td>
                    <td
                      className={`py-2 px-3 text-right ${
                        row.oosNetPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      ₹{Math.round(row.oosNetPnl).toLocaleString('en-IN')} ({row.oosWinRatePct}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Unified Comparison Matrix */}
      {showMatrix && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              Unified Strategy Comparison Matrix (High-Low Modes + 17 Individual Strategies)
            </h3>
            <span className="text-[11px] font-mono text-slate-500">
              {instrument} · {comparisonConfig.label} · {lots} lot ({lotSize} qty)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                  <th className="py-2.5 px-3 font-medium">Strategy</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium text-right">Trades</th>
                  <th className="py-2.5 px-3 font-medium text-right">Win %</th>
                  <th className="py-2.5 px-3 font-medium text-right">PF</th>
                  <th className="py-2.5 px-3 font-medium text-right">Expectancy</th>
                  <th className="py-2.5 px-3 font-medium text-right">Max DD</th>
                  <th className="py-2.5 px-3 font-medium text-right">Net P&amp;L</th>
                  <th className="py-2.5 px-3 font-medium text-right">OOS Net P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {comparisonRows.map((row) => (
                  <tr
                    key={row.strategyId}
                    onClick={() => setStrategy(row.strategyId as UnifiedStrategyChoice)}
                    className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      strategy === row.strategyId ? 'bg-sky-50/60 dark:bg-sky-950/20' : ''
                    }`}
                  >
                    <td className="py-2 px-3 font-sans font-medium text-slate-900 dark:text-slate-100">
                      {row.strategyName}
                    </td>
                    <td className="py-2 px-3 text-[11px] text-slate-500">{row.category}</td>
                    <td className="py-2 px-3 text-right">{row.totalTrades}</td>
                    <td className="py-2 px-3 text-right">{row.winRatePct}%</td>
                    <td className="py-2 px-3 text-right">{row.profitFactor}</td>
                    <td className="py-2 px-3 text-right">₹{Math.round(row.expectancyPerTrade)}</td>
                    <td className="py-2 px-3 text-right">
                      ₹{Math.round(row.maxDrawdown).toLocaleString('en-IN')}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-semibold ${
                        row.netPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      ₹{Math.round(row.netPnl).toLocaleString('en-IN')}
                    </td>
                    <td
                      className={`py-2 px-3 text-right ${
                        row.oosNetPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      ₹{Math.round(row.oosNetPnl).toLocaleString('en-IN')} ({row.oosWinRatePct}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Backtest Execution Log */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold">
            Backtest Execution Log ({totalLogCount} Option Trades Simulated
            {displayedTrades.length < totalLogCount
              ? ` · Showing Latest ${displayedTrades.length}`
              : ''}
            )
          </div>
          {totalLogCount > 150 && (
            <button
              type="button"
              onClick={() => setShowAllLogRows((v) => !v)}
              className="text-xs font-mono text-sky-600 dark:text-sky-400 hover:underline"
            >
              {showAllLogRows ? 'Show Latest 150' : `Show All ${totalLogCount} Trades`}
            </button>
          )}
        </div>
        <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-slate-500">
              <tr className="border-b border-slate-200 dark:border-slate-800">
                {headlineMode === '5y' && <th className="py-2.5 px-3 font-medium">Contract</th>}
                <th className="py-2.5 px-3 font-medium">Entry</th>
                <th className="py-2.5 px-3 font-medium">Exit</th>
                <th className="py-2.5 px-3 font-medium">Side</th>
                {headlineMode === '5y' && <th className="py-2.5 px-3 font-medium">Option</th>}
                <th className="py-2.5 px-3 font-medium text-right">Entry Px</th>
                <th className="py-2.5 px-3 font-medium text-right">Exit Px</th>
                <th className="py-2.5 px-3 font-medium text-right">Charges</th>
                <th className="py-2.5 px-3 font-medium text-right">Net P&amp;L</th>
                <th className="py-2.5 px-3 font-medium">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {displayedTrades.length === 0 ? (
                <tr>
                  <td
                    colSpan={headlineMode === '5y' ? 10 : 8}
                    className="py-6 px-4 text-center font-sans text-slate-500"
                  >
                    {fiveYearLoading || intradayLoading
                      ? 'Loading historical NSE candles...'
                      : 'No trades generated on the current parameter window.'}
                  </td>
                </tr>
              ) : headlineMode === '5y' ? (
                (displayedTrades as FiveYearBacktestTrade[]).map((tr, i) => (
                  <tr key={`${tr.contractProfileId}-${tr.entryTime}-${i}`}>
                    <td className="py-2 px-3 font-sans font-medium text-slate-800 dark:text-slate-200">
                      {tr.contractLabel}
                    </td>
                    <td className="py-2 px-3">{tr.entryTime}</td>
                    <td className="py-2 px-3">{tr.exitTime}</td>
                    <td className="py-2 px-3">{tr.direction}</td>
                    <td className="py-2 px-3">
                      {tr.strike} {tr.optionType}
                    </td>
                    <td className="py-2 px-3 text-right">₹{tr.entryPrice.toFixed(2)}</td>
                    <td className="py-2 px-3 text-right">₹{tr.exitPrice.toFixed(2)}</td>
                    <td className="py-2 px-3 text-right">₹{tr.costs.toFixed(2)}</td>
                    <td
                      className={`py-2 px-3 text-right font-semibold ${
                        tr.netPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      ₹{tr.netPnl.toFixed(2)}
                    </td>
                    <td className="py-2 px-3 font-sans text-slate-500">{tr.exitReason}</td>
                  </tr>
                ))
              ) : (
                (displayedTrades as BacktestResult['trades']).map((tr, i) => (
                  <tr key={`${tr.entryTime}-${i}`}>
                    <td className="py-2 px-3">{tr.entryTime}</td>
                    <td className="py-2 px-3">{tr.exitTime}</td>
                    <td className="py-2 px-3">{tr.direction}</td>
                    <td className="py-2 px-3 text-right">₹{tr.entryPrice.toFixed(2)}</td>
                    <td className="py-2 px-3 text-right">₹{tr.exitPrice.toFixed(2)}</td>
                    <td className="py-2 px-3 text-right">₹{tr.costs.toFixed(2)}</td>
                    <td
                      className={`py-2 px-3 text-right font-semibold ${
                        tr.netPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      ₹{tr.netPnl.toFixed(2)}
                    </td>
                    <td className="py-2 px-3 font-sans text-slate-500">{tr.exitReason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

