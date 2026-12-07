import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, RefreshCw, ShieldAlert, StepForward, Target } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { DEMO_EXPIRIES, LOT_SIZES } from '../lib/demoMarketData';
import {
  buildSessionOptionCandles,
  computeBlackScholesGreeks,
  computeHighLowOptionSetup,
  computeTradeAnalytics,
  groupCandlesBySession,
  runHighLowStrategyBacktest,
} from '../lib/quantEngine';
import {
  INDIVIDUAL_STRATEGY_SPECS,
  PRIMARY_EIGHT_STRATEGIES,
  buildIndividualStrategyRecommendation,
  evaluateIndividualStrategySignal,
  runAngelFiveYearMultiContractBacktest,
  runIndividualStrategyBacktest,
} from '../lib/strategyEngine';
import { EquityCurveChart, OptionVolumeProfileChart } from '../components/charts/MarketCharts';
import type {
  BacktestResult,
  Candle,
  FiveYearBacktestTrade,
  HighLowOptionSetup,
  IndividualStrategyId,
  IndividualStrategyRecommendation,
  InstrumentSymbol,
  PaperTrade,
  StrategySignal,
} from '../types/domain';

type StrategySubTab = 'monitor' | 'backtest' | 'autotrade';
type StrategyLibFilter = 'PRIMARY_8' | 'ALL' | 'INST_QUANT' | 'SMC_ORDERFLOW' | 'MACD_FIB';
type LegFocusKey = 'NIFTY_CE' | 'NIFTY_PE' | 'BANKNIFTY_CE' | 'BANKNIFTY_PE';
type AutoModeType = 'REPLAY_SESSION' | 'LIVE_POLL';
type UnifiedStrategyChoice =
  | 'high-low-opening-range'
  | 'high-low-opening-range-bidir'
  | IndividualStrategyId;
type StrategyBacktestRange = '60d-5m' | '5y-daily' | 'weekly-5m';

const CORE_V2_TIER = 'CORE_V2' as const;
const ADDITIONAL_TIER = 'ADDITIONAL' as const;

function roundAtmStrike(spot: number, inst: InstrumentSymbol): number {
  const step = inst === 'NIFTY' ? 50 : 100;
  return Math.round(spot / step) * step;
}

const STAGE_LABELS: Record<
  HighLowOptionSetup['stage'],
  { label: string; colorClass: string }
> = {
  BUILDING_OPEN_RANGE: {
    label: 'Building 15m Open Range',
    colorClass:
      'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300 dark:border-slate-700',
  },
  INSIDE_VALUE_AREA: {
    label: 'Inside 70% Value Area · Wait Breakout',
    colorClass:
      'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-300 dark:border-slate-700',
  },
  BREAKOUT_WAITING_RETEST: {
    label: 'Broke Out > VAH · Wait Edge Retest',
    colorClass:
      'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border-amber-300 dark:border-amber-800',
  },
  RETEST_HOLD_ENTRY: {
    label: 'VA Edge Held · Entry Active (2:1)',
    colorClass:
      'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800',
  },
  INVALIDATED_BELOW_POC: {
    label: 'Failed < POC · Reset Watcher',
    colorClass:
      'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300 border-rose-300 dark:border-rose-800',
  },
  BEARISH_BREAKDOWN_WAITING_RETEST: {
    label: 'Broke Down < VAL · Wait Reject Retest',
    colorClass:
      'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border-amber-300 dark:border-amber-800',
  },
  BEARISH_RETEST_REJECT_ENTRY: {
    label: 'VAL Rejected · Short Entry Active (2:1)',
    colorClass:
      'bg-purple-50 text-purple-800 dark:bg-purple-950/40 dark:text-purple-300 border-purple-300 dark:border-purple-800',
  },
  INVALIDATED_ABOVE_POC: {
    label: 'Reclaimed > POC · Reset Bear Watcher',
    colorClass:
      'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300 border-rose-300 dark:border-rose-800',
  },
};

export function StrategyModule() {
  const {
    workspace,
    paperTrades,
    addManualTrade,
    addAutoTrade,
    closePaperTrade,
    removePaperTrade,
    autoEngineLogs,
    appendAutoEngineLog,
    clearAutoEngineLogs,
    getActiveCandles,
    getActiveVix,
    getActiveOptionChain,
    fetchAngelContractCandles,
    historicalFiveYearBundle,
    historicalIntraday5mBundle,
    fetchHistoricalFiveYearData,
    fetchHistoricalIntraday5mData,
    angelStatus,
  } = useApp();

  const [subTab, setSubTab] = useState<StrategySubTab>('monitor');
  const [breakoutMode, setBreakoutMode] = useState<'classic-bullish' | 'bidirectional'>('classic-bullish');
  const [strategyInstrument, setStrategyInstrument] = useState<InstrumentSymbol>('NIFTY');
  const [selectedStrategyId, setSelectedStrategyId] = useState<IndividualStrategyId>('trend-following');
  const [selectedUnifiedStrategy, setSelectedUnifiedStrategy] =
    useState<UnifiedStrategyChoice>('high-low-opening-range');
  const [libFilter, setLibFilter] = useState<StrategyLibFilter>('PRIMARY_8');
  const [onDemandRec, setOnDemandRec] = useState<IndividualStrategyRecommendation | null>(null);
  const [selectedLegKey, setSelectedLegKey] = useState<LegFocusKey>('NIFTY_CE');
  const [sessionIndexFromEnd, setSessionIndexFromEnd] = useState(0); // 0 = latest session
  const [retestTolPct, setRetestTolPct] = useState(1.8);
  const [weeklyCandles, setWeeklyCandles] = useState<
    Record<InstrumentSymbol, { candles: Candle[]; sourceLabel: string }>
  >({
    NIFTY: { candles: [], sourceLabel: '' },
    BANKNIFTY: { candles: [], sourceLabel: '' },
  });
  const [loadingWeekly, setLoadingWeekly] = useState(false);
  const [loadingHistDataset, setLoadingHistDataset] = useState(false);
  const [angelOptionCandlesMap, setAngelOptionCandlesMap] = useState<
    Partial<Record<LegFocusKey, Candle[]>>
  >({});
  const [manualTradeNote, setManualTradeNote] = useState<string | null>(null);
  const [strategyError, setStrategyError] = useState<string | null>(null);

  // Backtest state
  const [btRange, setBtRange] = useState<StrategyBacktestRange>('60d-5m');
  const [btScope, setBtScope] = useState<InstrumentSymbol | 'BOTH'>('BOTH');
  const [btLegScope, setBtLegScope] = useState<'BOTH' | 'CE' | 'PE'>('BOTH');
  const [btLots, setBtLots] = useState(1);
  const [btSlippage, setBtSlippage] = useState(0.6);

  // Auto-Trade state
  const [autoInstrumentScope, setAutoInstrumentScope] = useState<InstrumentSymbol | 'BOTH'>('BOTH');
  const [autoModeType, setAutoModeType] = useState<AutoModeType>('REPLAY_SESSION');
  const [autoLots, setAutoLots] = useState(1);
  const [autoMaxOpenLots, setAutoMaxOpenLots] = useState(Math.min(4, Math.max(2, workspace.maxOpenLots)));
  const [autoMaxDailyLoss, setAutoMaxDailyLoss] = useState(workspace.maxDailyPaperLoss);
  const [autoSpeedMs, setAutoSpeedMs] = useState(1100);
  const [simAckAccepted, setSimAckAccepted] = useState(false);
  const [isAutoRunning, setIsAutoRunning] = useState(false);
  const [replayBarIdx, setReplayBarIdx] = useState(3);

  const vix = getActiveVix();
  const niftyChain = getActiveOptionChain('NIFTY');
  const bankChain = getActiveOptionChain('BANKNIFTY');

  const fetchWeeklyData = async () => {
    setLoadingWeekly(true);
    try {
      const [nRes, bRes] = await Promise.allSettled([
        fetch('/api/market-data/groww-candles?instrument=NIFTY&timeframe=5m&range=weekly').then(
          (r) => r.json()
        ),
        fetch(
          '/api/market-data/groww-candles?instrument=BANKNIFTY&timeframe=5m&range=weekly'
        ).then((r) => r.json()),
      ]);

      setWeeklyCandles((prev) => {
        const next = { ...prev };
        if (nRes.status === 'fulfilled' && Array.isArray(nRes.value?.candles) && nRes.value.candles.length >= 6) {
          next.NIFTY = {
            candles: nRes.value.candles,
            sourceLabel: 'Groww Live 5m Multi-Session Feed',
          };
        }
        if (bRes.status === 'fulfilled' && Array.isArray(bRes.value?.candles) && bRes.value.candles.length >= 6) {
          next.BANKNIFTY = {
            candles: bRes.value.candles,
            sourceLabel: 'Groww Live 5m Multi-Session Feed',
          };
        }
        return next;
      });
    } catch {
      // Fallback handled seamlessly below via getActiveCandles
    } finally {
      setLoadingWeekly(false);
    }
  };

  useEffect(() => {
    void fetchWeeklyData();
  }, []);

  // Auto-load 60-Session 5m or 5-Year historical candles when Backtest sub-tab needs them
  useEffect(() => {
    if (subTab !== 'backtest') return;
    if (btRange === '60d-5m' && !historicalIntraday5mBundle) {
      setLoadingHistDataset(true);
      void fetchHistoricalIntraday5mData(false).finally(() => setLoadingHistDataset(false));
    } else if (btRange === '5y-daily' && !historicalFiveYearBundle) {
      setLoadingHistDataset(true);
      void fetchHistoricalFiveYearData(true).finally(() => setLoadingHistDataset(false));
    }
  }, [subTab, btRange, historicalIntraday5mBundle, historicalFiveYearBundle]);

  const activeSpot5m = useMemo(() => {
    const fallbackN = getActiveCandles('NIFTY', '5m', 125);
    const fallbackB = getActiveCandles('BANKNIFTY', '5m', 125);

    const niftyCandles =
      weeklyCandles.NIFTY.candles.length >= 6 ? weeklyCandles.NIFTY.candles : fallbackN.candles;
    const bankCandles =
      weeklyCandles.BANKNIFTY.candles.length >= 6
        ? weeklyCandles.BANKNIFTY.candles
        : fallbackB.candles;

    return {
      NIFTY: {
        candles: niftyCandles,
        sourceLabel:
          weeklyCandles.NIFTY.candles.length >= 6
            ? weeklyCandles.NIFTY.sourceLabel
            : fallbackN.sourceLabel,
      },
      BANKNIFTY: {
        candles: bankCandles,
        sourceLabel:
          weeklyCandles.BANKNIFTY.candles.length >= 6
            ? weeklyCandles.BANKNIFTY.sourceLabel
            : fallbackB.sourceLabel,
      },
    };
  }, [weeklyCandles, getActiveCandles]);

  // Fetch real Angel One NFO 5m option candles for current live ATM legs if connected
  useEffect(() => {
    let active = true;
    if (!angelStatus.connected) {
      setAngelOptionCandlesMap({});
      return;
    }

    const loadAngelLegs = async () => {
      const next: Partial<Record<LegFocusKey, Candle[]>> = {};
      const pairs: Array<{
        key: LegFocusKey;
        row: ReturnType<typeof getActiveOptionChain>['rows'][number] | undefined;
        opt: 'CE' | 'PE';
      }> = [
        { key: 'NIFTY_CE', row: niftyChain.rows.find((r) => r.isAtm), opt: 'CE' },
        { key: 'NIFTY_PE', row: niftyChain.rows.find((r) => r.isAtm), opt: 'PE' },
        { key: 'BANKNIFTY_CE', row: bankChain.rows.find((r) => r.isAtm), opt: 'CE' },
        { key: 'BANKNIFTY_PE', row: bankChain.rows.find((r) => r.isAtm), opt: 'PE' },
      ];

      await Promise.all(
        pairs.map(async ({ key, row, opt }) => {
          const token = opt === 'CE' ? row?.ce.symbolToken : row?.pe.symbolToken;
          if (!token) return;
          const bars = await fetchAngelContractCandles(token, 'NFO', '5m');
          if (bars && bars.length >= 3) {
            next[key] = bars;
          }
        })
      );

      if (active) setAngelOptionCandlesMap(next);
    };

    void loadAngelLegs();
    return () => {
      active = false;
    };
  }, [angelStatus.connected, niftyChain.activeExpiry, bankChain.activeExpiry]);

  const sessionsByInst = useMemo(() => {
    return {
      NIFTY: groupCandlesBySession(activeSpot5m.NIFTY.candles),
      BANKNIFTY: groupCandlesBySession(activeSpot5m.BANKNIFTY.candles),
    };
  }, [activeSpot5m]);

  const availableSessionLabels = useMemo(() => {
    const nSessions = sessionsByInst.NIFTY;
    return nSessions.map((s, idx) => ({
      offsetFromEnd: nSessions.length - 1 - idx,
      label: s.sessionLabel,
      barsCount: s.bars.length,
    }));
  }, [sessionsByInst]);

  // Build live / selected-session High-Low setups for all 4 ATM legs: NIFTY CE/PE & BANKNIFTY CE/PE
  const setups = useMemo(() => {
    const buildFor = (inst: InstrumentSymbol, optionType: 'CE' | 'PE'): HighLowOptionSetup => {
      const chain = inst === 'NIFTY' ? niftyChain : bankChain;
      const sessions = sessionsByInst[inst];
      const safeIdx = Math.max(0, sessions.length - 1 - sessionIndexFromEnd);
      const sess = sessions[safeIdx] ?? { sessionLabel: 'Active Session', bars: [] };
      const openSpot = sess.bars[0]?.open ?? 0;
      const atmStrike = roundAtmStrike(openSpot, inst);
      const expiryMeta = chain.expiries[0] ?? DEMO_EXPIRIES[inst][0];
      const dteDays = Math.max(1, chain.dte || expiryMeta.dte || 6);
      const lotSize = chain.lotSize || LOT_SIZES[inst];

      const atmRow =
        chain.rows.find((r) => r.strike === atmStrike) ??
        chain.rows.find((r) => r.isAtm) ??
        chain.rows[0];
      const chainLeg = optionType === 'CE' ? atmRow?.ce : atmRow?.pe;
      const ivPct = chainLeg && chainLeg.iv > 0 ? chainLeg.iv : vix.value || 13.8;

      const key = `${inst}_${optionType}` as LegFocusKey;
      const angelBars = sessionIndexFromEnd === 0 ? angelOptionCandlesMap[key] : undefined;
      const hasAngelBars = Boolean(angelBars && angelBars.length >= 3);

      const isSpotLive = !sess.bars[0]?.isDemo;
      const volumeSourceLabel = hasAngelBars
        ? 'Live Angel One NFO 5m Option Volume'
        : isSpotLive
        ? 'Live Groww 5m Spot → BSM Option Curve + Range-Weighted Volume Proxy'
        : 'DEMO Synthetic Spot → BSM Option Curve + Range-Weighted Volume Proxy';

      const optionCandles5m = hasAngelBars
        ? angelBars!
        : buildSessionOptionCandles({
            underlyingBars: sess.bars,
            strike: atmStrike,
            optionType,
            dteDays,
            ivPct,
            sourceLabel: volumeSourceLabel,
            isDemo: !hasAngelBars,
          });

      return computeHighLowOptionSetup({
        instrument: inst,
        optionType,
        strike: atmStrike,
        expiry: chain.activeExpiry || expiryMeta.label,
        lotSize,
        sessionLabel: sess.sessionLabel,
        spotRangeBars: sess.bars,
        optionCandles5m,
        isLiveOptionChain: chain.isLive,
        isLiveOptionCandles: hasAngelBars,
        volumeSourceLabel,
        retestTolerancePct: retestTolPct,
        breakoutMode,
      });
    };

    return {
      NIFTY_CE: buildFor('NIFTY', 'CE'),
      NIFTY_PE: buildFor('NIFTY', 'PE'),
      BANKNIFTY_CE: buildFor('BANKNIFTY', 'CE'),
      BANKNIFTY_PE: buildFor('BANKNIFTY', 'PE'),
    };
  }, [
    niftyChain,
    bankChain,
    sessionsByInst,
    sessionIndexFromEnd,
    angelOptionCandlesMap,
    vix.value,
    retestTolPct,
    breakoutMode,
  ]);

  const focusedSetup = setups[selectedLegKey];

  // Live signals for all 17 standalone Individual Strategies (each with mandatory ATM option evaluation)
  const individualSignals = useMemo<StrategySignal[]>(() => {
    const chain = strategyInstrument === 'NIFTY' ? niftyChain : bankChain;
    const tfCandles = getActiveCandles(strategyInstrument, '15m', 90).candles;
    const candlesForStrategy =
      tfCandles.length >= 25 ? tfCandles : activeSpot5m[strategyInstrument].candles;
    return INDIVIDUAL_STRATEGY_SPECS.map((spec) =>
      evaluateIndividualStrategySignal({
        strategyId: spec.id,
        instrument: strategyInstrument,
        timeframe: '15m',
        candles: candlesForStrategy,
        optionChain: chain.rows,
        isLiveOptions: chain.isLive,
      })
    );
  }, [strategyInstrument, niftyChain, bankChain, getActiveCandles, activeSpot5m]);

  // Multi-session / Multi-year Strategy Backtest result (supports High-Low AND all 17 Individual Strategies)
  const effectiveBreakoutMode: 'classic-bullish' | 'bidirectional' =
    selectedUnifiedStrategy === 'high-low-opening-range-bidir'
      ? 'bidirectional'
      : selectedUnifiedStrategy === 'high-low-opening-range'
      ? 'classic-bullish'
      : breakoutMode;

  const isHlStrategySelected =
    selectedUnifiedStrategy === 'high-low-opening-range' ||
    selectedUnifiedStrategy === 'high-low-opening-range-bidir';

  const backtestCandles5m = useMemo(() => {
    if (btRange === '60d-5m' && historicalIntraday5mBundle) {
      return {
        NIFTY:
          historicalIntraday5mBundle.niftyCandles.length >= 20
            ? historicalIntraday5mBundle.niftyCandles
            : activeSpot5m.NIFTY.candles,
        BANKNIFTY:
          historicalIntraday5mBundle.bankNiftyCandles.length >= 20
            ? historicalIntraday5mBundle.bankNiftyCandles
            : activeSpot5m.BANKNIFTY.candles,
        sourceLabel: `${historicalIntraday5mBundle.source} (~60 NSE Sessions · ${historicalIntraday5mBundle.niftyCandles.length} × 5m bars)`,
      };
    }
    return {
      NIFTY: activeSpot5m.NIFTY.candles,
      BANKNIFTY: activeSpot5m.BANKNIFTY.candles,
      sourceLabel: activeSpot5m.NIFTY.sourceLabel,
    };
  }, [btRange, historicalIntraday5mBundle, activeSpot5m]);

  const highLowBacktestResult = useMemo(() => {
    const niftyAtm = niftyChain.rows.find((r) => r.isAtm);
    const bankAtm = bankChain.rows.find((r) => r.isAtm);
    return runHighLowStrategyBacktest({
      candlesByInstrument: {
        NIFTY: backtestCandles5m.NIFTY,
        BANKNIFTY: backtestCandles5m.BANKNIFTY,
      },
      instrumentScope: btScope,
      optionScope: btLegScope,
      lots: btLots,
      ivByInstrument: {
        NIFTY: niftyAtm ? (niftyAtm.ce.iv + niftyAtm.pe.iv) / 2 : vix.value,
        BANKNIFTY: bankAtm ? (bankAtm.ce.iv + bankAtm.pe.iv) / 2 : vix.value,
      },
      dteByInstrument: {
        NIFTY: niftyChain.dte || 6,
        BANKNIFTY: bankChain.dte || 15,
      },
      slippagePts: btSlippage,
      retestTolerancePct: retestTolPct,
      lotSizeOverrides: {
        NIFTY: niftyChain.lotSize || LOT_SIZES.NIFTY,
        BANKNIFTY: bankChain.lotSize || LOT_SIZES.BANKNIFTY,
      },
      breakoutMode: effectiveBreakoutMode,
    });
  }, [
    backtestCandles5m,
    btScope,
    btLegScope,
    btLots,
    btSlippage,
    retestTolPct,
    niftyChain,
    bankChain,
    vix.value,
    effectiveBreakoutMode,
  ]);

  const fiveYearUnifiedReport = useMemo(() => {
    if (btRange !== '5y-daily' || !historicalFiveYearBundle) return null;
    return runAngelFiveYearMultiContractBacktest({
      bundle: historicalFiveYearBundle,
      strategyId: selectedUnifiedStrategy,
      lotsPerContract: btLots,
      slippagePct: Math.max(0.4, Math.min(3, btSlippage * 0.6)),
      ivPct: vix.value || 14.5,
    });
  }, [btRange, historicalFiveYearBundle, selectedUnifiedStrategy, btLots, btSlippage, vix.value]);

  const individual5mBacktestResult = useMemo<BacktestResult | null>(() => {
    if (btRange === '5y-daily' || isHlStrategySelected) return null;
    const targetInst: InstrumentSymbol = btScope === 'BANKNIFTY' ? 'BANKNIFTY' : 'NIFTY';
    const c = backtestCandles5m[targetInst];
    const chain = targetInst === 'NIFTY' ? niftyChain : bankChain;
    return runIndividualStrategyBacktest({
      strategyId: selectedUnifiedStrategy as IndividualStrategyId,
      instrument: targetInst,
      timeframe: '5m',
      candles: c,
      lotSize: chain.lotSize || LOT_SIZES[targetInst],
      lots: btLots,
      slippagePts: btSlippage,
    });
  }, [
    btRange,
    isHlStrategySelected,
    btScope,
    backtestCandles5m,
    selectedUnifiedStrategy,
    niftyChain,
    bankChain,
    btLots,
    btSlippage,
  ]);

  // Strategy Auto-Trades (strictly scoped by mode === 'auto' across selected strategy engine)
  const strategyAutoTrades = useMemo(
    () => paperTrades.filter((t) => t.mode === 'auto'),
    [paperTrades]
  );
  const openStrategyAutoTrades = useMemo(
    () => strategyAutoTrades.filter((t) => t.status !== 'CLOSED'),
    [strategyAutoTrades]
  );
  const closedStrategyAutoTrades = useMemo(
    () => strategyAutoTrades.filter((t) => t.status === 'CLOSED'),
    [strategyAutoTrades]
  );
  const strategyAutoStats = useMemo(
    () => computeTradeAnalytics(strategyAutoTrades),
    [strategyAutoTrades]
  );

  // Latest session bars length for replay stepper
  const latestSessionBarsCount = useMemo(() => {
    const nBars = sessionsByInst.NIFTY[sessionsByInst.NIFTY.length - 1]?.bars.length ?? 0;
    const bBars =
      sessionsByInst.BANKNIFTY[sessionsByInst.BANKNIFTY.length - 1]?.bars.length ?? 0;
    return Math.max(nBars, bBars, 6);
  }, [sessionsByInst]);

  // Compute current mark price for any open Strategy Auto Trade (prefers live option LTP in LIVE_POLL)
  const getMarkForTrade = (trade: PaperTrade, barLimit?: number): number => {
    const chain = trade.instrument === 'NIFTY' ? niftyChain : bankChain;
    if (typeof barLimit !== 'number' && chain.isLive && trade.segment === 'OPTION') {
      const row = chain.rows.find((r) => r.strike === trade.strike);
      const liveLtp = trade.optionType === 'PE' ? row?.pe.ltp : row?.ce.ltp;
      if (typeof liveLtp === 'number' && liveLtp > 0) {
        return Number(liveLtp.toFixed(2));
      }
    }

    const instSessions = sessionsByInst[trade.instrument];
    const latestSess = instSessions[instSessions.length - 1];
    const bars = latestSess?.bars ?? [];
    if (!bars.length) return trade.entryPrice;

    const slice =
      typeof barLimit === 'number'
        ? bars.slice(0, Math.min(bars.length, Math.max(1, barLimit)))
        : bars;
    const bar = slice[slice.length - 1];
    if (!bar) return trade.entryPrice;

    const dteDays = Math.max(1, chain.dte || 6);
    const iv = Math.max(0.08, (vix.value || 13.8) / 100);
    const bsm = computeBlackScholesGreeks(
      bar.close,
      trade.strike,
      dteDays / 365,
      0.0675,
      iv,
      trade.optionType === 'PE' ? 'PE' : 'CE'
    );
    return Number(Math.max(0.5, bsm.price).toFixed(2));
  };

  const unrealizedAutoMtm = openStrategyAutoTrades.reduce((sum, t) => {
    const mark = getMarkForTrade(
      t,
      autoModeType === 'REPLAY_SESSION' ? replayBarIdx : undefined
    );
    const legPnl =
      t.side === 'SELL'
        ? (t.entryPrice - mark) * t.quantity
        : (mark - t.entryPrice) * t.quantity;
    return sum + legPnl;
  }, 0);

  const totalStrategyDailyPnl = strategyAutoStats.netPnl + unrealizedAutoMtm;
  const circuitBreakerTripped = totalStrategyDailyPnl <= -Math.abs(autoMaxDailyLoss);

  // Refs to keep interval callback fresh without stale closures
  const evalRef = useRef<() => Promise<void>>(async () => {});

  evalRef.current = async () => {
    if (!simAckAccepted) {
      setIsAutoRunning(false);
      return;
    }

    const activeBarLimit =
      autoModeType === 'REPLAY_SESSION' ? replayBarIdx : undefined;

    const targetInsts: InstrumentSymbol[] =
      autoInstrumentScope === 'BOTH' ? ['NIFTY', 'BANKNIFTY'] : [autoInstrumentScope];

    // Step 1: Check Exits for any open High-Low Strategy auto positions (TP 2:1 or SL @ POC)
    for (const trade of openStrategyAutoTrades) {
      const chain = trade.instrument === 'NIFTY' ? niftyChain : bankChain;

      if (autoModeType === 'LIVE_POLL' && chain.isLive && trade.segment === 'OPTION') {
        const row = chain.rows.find((r) => r.strike === trade.strike);
        const liveLtp = trade.optionType === 'PE' ? row?.pe.ltp : row?.ce.ltp;
        if (typeof liveLtp === 'number' && liveLtp > 0) {
          const hitSl = trade.side === 'SELL' ? liveLtp >= trade.stopLoss : liveLtp <= trade.stopLoss;
          const hitTp = trade.side === 'SELL' ? liveLtp <= trade.targetPrice : liveLtp >= trade.targetPrice;
          if (hitSl || hitTp) {
            const exitPx = hitSl ? trade.stopLoss : trade.targetPrice;
            const reason = hitSl
              ? `Live Option POC Stop Hit @ ₹${exitPx.toFixed(2)} (LTP ₹${liveLtp.toFixed(2)})`
              : `Live Option 2:1 Target Hit @ ₹${exitPx.toFixed(2)} (LTP ₹${liveLtp.toFixed(2)})`;
            await closePaperTrade(trade, exitPx, reason);
            appendAutoEngineLog({
              barTimestamp: 'LIVE_CHAIN',
              instrument: trade.instrument,
              action: hitSl ? 'EXIT_SL' : 'EXIT_TARGET',
              message: `${trade.contractSymbol}: ${reason}`,
            });
            continue;
          }
        }
      }

      const instSessions = sessionsByInst[trade.instrument];
      const latestSess = instSessions[instSessions.length - 1];
      const sessBars = latestSess?.bars ?? [];
      const evalBars =
        typeof activeBarLimit === 'number'
          ? sessBars.slice(0, Math.min(sessBars.length, activeBarLimit))
          : sessBars;
      const latestSpotBar = evalBars[evalBars.length - 1];
      if (!latestSpotBar) continue;

      const ivPct = vix.value || 13.8;
      const dteDays = Math.max(1, chain.dte || 6);
      const optSlice = buildSessionOptionCandles({
        underlyingBars: evalBars,
        strike: trade.strike,
        optionType: trade.optionType === 'PE' ? 'PE' : 'CE',
        dteDays,
        ivPct,
      });
      const currentOptBar = optSlice[optSlice.length - 1];
      if (!currentOptBar) continue;

      const hitSl =
        trade.side === 'SELL'
          ? currentOptBar.high >= trade.stopLoss || currentOptBar.close >= trade.stopLoss
          : currentOptBar.low <= trade.stopLoss || currentOptBar.close <= trade.stopLoss;
      const hitTp =
        trade.side === 'SELL'
          ? currentOptBar.low <= trade.targetPrice || currentOptBar.close <= trade.targetPrice
          : currentOptBar.high >= trade.targetPrice || currentOptBar.close >= trade.targetPrice;

      if (hitSl || hitTp) {
        const exitPx = hitSl ? trade.stopLoss : trade.targetPrice;
        const reason = hitSl
          ? `POC Stop Loss Hit @ ₹${exitPx.toFixed(2)} (${currentOptBar.timestamp})`
          : `Fixed 2:1 Target Hit @ ₹${exitPx.toFixed(2)} (${currentOptBar.timestamp})`;
        await closePaperTrade(trade, exitPx, reason);
        appendAutoEngineLog({
          barTimestamp: currentOptBar.timestamp,
          instrument: trade.instrument,
          action: hitSl ? 'EXIT_SL' : 'EXIT_TARGET',
          message: `${trade.contractSymbol}: ${reason}`,
        });
      }
    }

    if (circuitBreakerTripped) {
      appendAutoEngineLog({
        barTimestamp: new Date().toLocaleTimeString('en-IN', { hour12: false }),
        instrument: targetInsts[0],
        action: 'CIRCUIT_BREAKER',
        message: `Daily loss cap ₹${autoMaxDailyLoss} reached (${totalStrategyDailyPnl.toFixed(0)}). Auto entries paused.`,
      });
      setIsAutoRunning(false);
      return;
    }

    // Step 2: Evaluate candidate ATM CE/PE legs per selected strategy (High-Low OR any Individual Strategy)
    const openLotsCount = openStrategyAutoTrades.reduce(
      (sum, t) => sum + Math.max(1, Math.round(t.quantity / Math.max(1, t.lotSize))),
      0
    );

    let currentOpenLots = openLotsCount;

    if (!isHlStrategySelected) {
      for (const inst of targetInsts) {
        const chain = inst === 'NIFTY' ? niftyChain : bankChain;
        const tf15m = getActiveCandles(inst, '15m', 90).candles;
        const candles = tf15m.length >= 25 ? tf15m : sessionsByInst[inst].flatMap((s) => s.bars);
        if (candles.length < 25) continue;

        const evalSlice =
          typeof activeBarLimit === 'number' && autoModeType === 'REPLAY_SESSION'
            ? candles.slice(0, Math.min(candles.length, 25 + activeBarLimit))
            : candles;

        const sig = evaluateIndividualStrategySignal({
          strategyId: selectedUnifiedStrategy as IndividualStrategyId,
          instrument: inst,
          timeframe: '15m',
          candles: evalSlice,
          optionChain: chain.rows,
          isLiveOptions: chain.isLive,
        });

        const barTs = evalSlice[evalSlice.length - 1]?.timestamp || 'LIVE';

        if (
          sig.bias !== 'WAIT' &&
          !sig.blockedReason &&
          sig.optionType !== 'NONE' &&
          sig.entryPrice !== null &&
          sig.stopLoss !== null &&
          sig.targetPrice !== null
        ) {
          const alreadyOpen = openStrategyAutoTrades.some(
            (t) => t.instrument === inst && t.optionType === sig.optionType && t.strike === sig.strike
          );
          if (alreadyOpen) continue;

          const lotSize = chain.lotSize || LOT_SIZES[inst];
          if (currentOpenLots + autoLots > autoMaxOpenLots) {
            appendAutoEngineLog({
              barTimestamp: barTs,
              instrument: inst,
              action: 'SKIP',
              message: `Max open lots (${autoMaxOpenLots}) reached — skipped ${sig.recommendedContract} (${sig.strategyName}).`,
            });
            continue;
          }

          try {
            await addAutoTrade({
              instrument: inst,
              contractSymbol: sig.recommendedContract,
              segment: 'OPTION',
              optionType: sig.optionType,
              strike: sig.strike,
              expiry: chain.activeExpiry || DEMO_EXPIRIES[inst][0].label,
              side: 'BUY',
              quantity: autoLots * lotSize,
              lotSize,
              entryPrice: sig.entryPrice,
              stopLoss: sig.stopLoss,
              targetPrice: sig.targetPrice,
              strategyTag: sig.strategyName,
              notes: `[${sig.strategyName}] Regime ${sig.regime} · ${sig.rationale.slice(0, 2).join(' | ')}`,
              isDemoData: !chain.isLive,
              allowDemoReplay: simAckAccepted,
            });
            currentOpenLots += autoLots;
            appendAutoEngineLog({
              barTimestamp: barTs,
              instrument: inst,
              action: 'ENTRY',
              message: `${sig.recommendedContract} BUY @ ₹${sig.entryPrice.toFixed(1)} (${sig.strategyName}) · SL ₹${sig.stopLoss.toFixed(1)} · TP ₹${sig.targetPrice.toFixed(1)}`,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Safety Gate blocked order.';
            setStrategyError(msg);
            appendAutoEngineLog({
              barTimestamp: barTs,
              instrument: inst,
              action: 'SKIP',
              message: `Safety Gate blocked ${sig.recommendedContract}: ${msg}`,
            });
          }
        }
      }
    } else {
      const autoHlMode = effectiveBreakoutMode;
      for (const inst of targetInsts) {
        const instSessions = sessionsByInst[inst];
        const latestSess = instSessions[instSessions.length - 1];
        if (!latestSess || latestSess.bars.length < 4) continue;

        const evalSpotBars =
          typeof activeBarLimit === 'number'
            ? latestSess.bars.slice(0, Math.min(latestSess.bars.length, activeBarLimit))
            : latestSess.bars;
        if (evalSpotBars.length < 4) continue;

        const chain = inst === 'NIFTY' ? niftyChain : bankChain;
        const atmStrike = roundAtmStrike(evalSpotBars[0].open, inst);
        const lotSize = chain.lotSize || LOT_SIZES[inst];
        const dteDays = Math.max(1, chain.dte || 6);
        const expiryLabel = chain.activeExpiry || DEMO_EXPIRIES[inst][0].label;

        for (const optType of ['CE', 'PE'] as const) {
          const atmRow = chain.rows.find((r) => r.strike === atmStrike) ?? chain.rows.find((r) => r.isAtm);
          const leg = optType === 'CE' ? atmRow?.ce : atmRow?.pe;
          const ivPct = leg && leg.iv > 0 ? leg.iv : vix.value || 13.8;

          const key = `${inst}_${optType}` as LegFocusKey;
          const angelFull = autoModeType === 'LIVE_POLL' ? angelOptionCandlesMap[key] : undefined;
          const optBars =
            angelFull && angelFull.length >= 4
              ? angelFull
              : buildSessionOptionCandles({
                  underlyingBars: evalSpotBars,
                  strike: atmStrike,
                  optionType: optType,
                  dteDays,
                  ivPct,
                });

          const setup = computeHighLowOptionSetup({
            instrument: inst,
            optionType: optType,
            strike: atmStrike,
            expiry: expiryLabel,
            lotSize,
            sessionLabel: latestSess.sessionLabel,
            spotRangeBars: evalSpotBars,
            optionCandles5m: optBars,
            isLiveOptionChain: chain.isLive,
            isLiveOptionCandles: Boolean(angelFull && angelFull.length >= 4),
            volumeSourceLabel: 'High-Low Strategy Auto Engine',
            retestTolerancePct: retestTolPct,
            breakoutMode: autoHlMode,
          });

          const contractSymbol = `${inst} ${expiryLabel.split(' ')[0]} ${atmStrike} ${optType}`;

          // Avoid duplicate open or already-traded contract for the same session & retest timestamp
          const alreadyOpen = openStrategyAutoTrades.some(
            (t) => t.instrument === inst && t.optionType === optType && t.strike === atmStrike
          );
          const alreadyTriggeredThisSession = strategyAutoTrades.some(
            (t) =>
              t.instrument === inst &&
              t.optionType === optType &&
              t.strike === atmStrike &&
              t.notes.includes(setup.sessionLabel) &&
              setup.retestBarTs !== null &&
              t.notes.includes(setup.retestBarTs)
          );

          if (alreadyOpen || alreadyTriggeredThisSession) continue;

          const isBullTrigger = setup.stage === 'RETEST_HOLD_ENTRY';
          const isBearTrigger =
            autoHlMode === 'bidirectional' && setup.stage === 'BEARISH_RETEST_REJECT_ENTRY';

          if (
            (isBullTrigger || isBearTrigger) &&
            setup.entryPrice !== null &&
            setup.stopLoss !== null &&
            setup.targetPrice !== null
          ) {
            if (currentOpenLots + autoLots > autoMaxOpenLots) {
              appendAutoEngineLog({
                barTimestamp: setup.retestBarTs ?? 'LIVE',
                instrument: inst,
                action: 'SKIP',
                message: `Max open lots (${autoMaxOpenLots}) reached — skipped ${contractSymbol} retest entry @ ₹${setup.entryPrice.toFixed(1)}.`,
              });
              continue;
            }

            const orderSide: 'BUY' | 'SELL' = isBearTrigger ? 'SELL' : 'BUY';

            try {
              await addAutoTrade({
                instrument: inst,
                contractSymbol,
                segment: 'OPTION',
                optionType: optType,
                strike: atmStrike,
                expiry: expiryLabel,
                side: orderSide,
                quantity: autoLots * lotSize,
                lotSize,
                entryPrice: setup.entryPrice,
                stopLoss: setup.stopLoss,
                targetPrice: setup.targetPrice,
                strategyTag:
                  autoHlMode === 'bidirectional'
                    ? 'High-Low Opening Range & 5m ATM Volume Profile (Bidirectional)'
                    : 'High-Low Opening Range & 5m ATM Volume Profile',
                notes: `[${setup.sessionLabel}] ${isBearTrigger ? `VAL ${setup.profile.val.toFixed(1)} rejected` : `VAH ${setup.profile.vah.toFixed(1)} retest held`} @ ${setup.retestBarTs} | SL @ POC ${setup.stopLoss.toFixed(1)} | 2:1 Target ${setup.targetPrice.toFixed(1)}`,
                isDemoData: !setup.isLiveOptionCandles,
                allowDemoReplay: simAckAccepted,
              });

              currentOpenLots += autoLots;

              appendAutoEngineLog({
                barTimestamp: setup.retestBarTs ?? 'LIVE',
                instrument: inst,
                action: 'ENTRY',
                message: `${contractSymbol} ${orderSide} @ ₹${setup.entryPrice.toFixed(1)} (${setup.sessionLabel}) · SL @ POC ₹${setup.stopLoss.toFixed(1)} · 2:1 TP ₹${setup.targetPrice.toFixed(1)}`,
              });
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Safety Gate blocked order.';
              setStrategyError(msg);
              appendAutoEngineLog({
                barTimestamp: setup.retestBarTs ?? 'LIVE',
                instrument: inst,
                action: 'SKIP',
                message: `Safety Gate blocked ${contractSymbol}: ${msg}`,
              });
            }
          }
        }
      }
    }

    // Advance replay cursor if running replay
    if (autoModeType === 'REPLAY_SESSION') {
      setReplayBarIdx((prev) => {
        if (prev >= latestSessionBarsCount) {
          setIsAutoRunning(false);
          return prev;
        }
        return prev + 1;
      });
    }
  };

  useEffect(() => {
    if (!isAutoRunning) return;
    const timer = setInterval(() => {
      void evalRef.current();
    }, autoSpeedMs);
    return () => clearInterval(timer);
  }, [isAutoRunning, autoSpeedMs]);

  const handleEmergencySquareOff = async () => {
    setIsAutoRunning(false);
    for (const t of openStrategyAutoTrades) {
      const mark = getMarkForTrade(
        t,
        autoModeType === 'REPLAY_SESSION' ? replayBarIdx : undefined
      );
      await closePaperTrade(t, mark, `Emergency Strategy Square-Off @ ₹${mark.toFixed(2)}`);
      appendAutoEngineLog({
        barTimestamp: new Date().toLocaleTimeString('en-IN', { hour12: false }),
        instrument: t.instrument,
        action: 'EXIT_SIGNAL',
        message: `${t.contractSymbol}: Emergency Strategy Square-Off @ ₹${mark.toFixed(2)}`,
      });
    }
  };

  const handleManualPaperEnterSetup = async (setup: HighLowOptionSetup) => {
    if (setup.entryPrice === null || setup.stopLoss === null || setup.targetPrice === null) return;
    setStrategyError(null);
    setManualTradeNote(null);
    const side: 'BUY' | 'SELL' = setup.stage === 'BEARISH_RETEST_REJECT_ENTRY' ? 'SELL' : 'BUY';
    try {
      await addManualTrade({
        instrument: setup.instrument,
        contractSymbol: setup.contractSymbol,
        segment: 'OPTION',
        optionType: setup.optionType,
        strike: setup.strike,
        expiry: setup.expiry,
        side,
        quantity: setup.lotSize,
        lotSize: setup.lotSize,
        entryPrice: setup.entryPrice,
        stopLoss: setup.stopLoss,
        targetPrice: setup.targetPrice,
        strategyTag:
          breakoutMode === 'bidirectional'
            ? 'High-Low Opening Range & 5m ATM Volume Profile (Bidirectional)'
            : 'High-Low Opening Range & 5m ATM Volume Profile',
        notes: `${side === 'SELL' ? `VAL (${setup.profile.val.toFixed(1)}) reject` : `VAH (${setup.profile.vah.toFixed(1)}) retest hold`} @ ${setup.retestBarTs} | SL @ POC ${setup.stopLoss.toFixed(1)} | 2:1 TP ${setup.targetPrice.toFixed(1)}`,
        isDemoData: !setup.isLiveOptionCandles,
        allowDemoReplay: simAckAccepted,
      });
      setManualTradeNote(`Sent ${setup.contractSymbol} 1-lot ${side} paper order @ ₹${setup.entryPrice.toFixed(2)}.`);
    } catch (err) {
      setStrategyError(err instanceof Error ? err.message : 'Paper-trade Safety Gate rejected this order.');
    }
  };

  const handleEnterIndividualSignal = async (sig: StrategySignal) => {
    if (
      sig.bias === 'WAIT' ||
      sig.optionType === 'NONE' ||
      sig.entryPrice === null ||
      sig.stopLoss === null ||
      sig.targetPrice === null
    ) {
      return;
    }
    setStrategyError(null);
    setManualTradeNote(null);
    const chain = sig.instrument === 'NIFTY' ? niftyChain : bankChain;
    const lotSize = chain.lotSize || LOT_SIZES[sig.instrument];
    try {
      await addManualTrade({
        instrument: sig.instrument,
        contractSymbol: sig.recommendedContract,
        segment: 'OPTION',
        optionType: sig.optionType,
        strike: sig.strike,
        expiry: chain.activeExpiry || DEMO_EXPIRIES[sig.instrument][0].label,
        side: 'BUY',
        quantity: lotSize,
        lotSize,
        entryPrice: sig.entryPrice,
        stopLoss: sig.stopLoss,
        targetPrice: sig.targetPrice,
        strategyTag: sig.strategyName,
        notes: `${sig.strategyName} (${sig.regime}) · ${sig.rationale.slice(0, 2).join(' | ')}`,
        isDemoData: !chain.isLive,
        allowDemoReplay: simAckAccepted,
      });
      setManualTradeNote(`Sent paper order for ${sig.recommendedContract} (${sig.strategyName}) @ ₹${sig.entryPrice.toFixed(2)}.`);
    } catch (err) {
      setStrategyError(err instanceof Error ? err.message : 'Paper-trade Safety Gate rejected this order.');
    }
  };

  const handleGenerateRecommendation = (
    targetStrategy: UnifiedStrategyChoice = selectedUnifiedStrategy,
    targetInst: InstrumentSymbol = strategyInstrument
  ) => {
    const chain = targetInst === 'NIFTY' ? niftyChain : bankChain;
    const spot5m = activeSpot5m[targetInst].candles;
    const tf15m = getActiveCandles(targetInst, '15m', 90).candles;
    const isHl =
      targetStrategy === 'high-low-opening-range' ||
      targetStrategy === 'high-low-opening-range-bidir';
    const evalCandles = isHl
      ? spot5m
      : tf15m.length >= 25
      ? tf15m
      : spot5m;
    const legKey = `${targetInst}_CE` as LegFocusKey;
    const setupForOpt = setups[legKey];
    const rec = buildIndividualStrategyRecommendation({
      strategyId: targetStrategy,
      instrument: targetInst,
      timeframe: isHl ? '5m' : '15m',
      candles: evalCandles,
      optionChain: chain.rows,
      isLiveOptions: chain.isLive,
      expiryLabel: chain.activeExpiry,
      dte: chain.dte,
      strategyCapitalBalance: 100000,
      optionCandles5m: isHl ? angelOptionCandlesMap[legKey] ?? setupForOpt.optionCandles5m : undefined,
      isLiveOptionCandles: isHl ? setupForOpt.isLiveOptionCandles : chain.isLive,
      volumeSourceLabel: isHl ? setupForOpt.volumeSourceLabel : '15m Index Candles',
      sessionLabel: setupForOpt.sessionLabel,
    });
    setOnDemandRec(rec);
  };

  const unifiedCatalog = useMemo(() => {
    const hlEntries = [
      {
        id: 'high-low-opening-range' as UnifiedStrategyChoice,
        name: 'High-Low Opening Range & Volume Profile',
        category: 'Opening Range & 5m Option VP',
        tierLabel: 'PRIMARY 8 · V1 BASELINE',
        isPrimary8: true,
        group: 'INST_QUANT' as const,
      },
      {
        id: 'high-low-opening-range-bidir' as UnifiedStrategyChoice,
        name: 'High-Low Opening Range & VP (Bidirectional VAH/VAL)',
        category: 'Opening Range & 5m Option VP',
        tierLabel: 'V1 EXTENSION',
        isPrimary8: false,
        group: 'INST_QUANT' as const,
      },
    ];
    const smcIds = new Set<IndividualStrategyId>([
      'liquidity-smc',
      'supply-demand',
      'liquidity-sweep',
      'fvg-imbalance',
      'order-flow',
      'liquidity-reversal',
      'liquidity-reaction',
      'amd-power3',
    ]);
    const techIds = new Set<IndividualStrategyId>(['macd-momentum', 'fibonacci-golden-pocket']);
    const primaryCoreIds = new Set(PRIMARY_EIGHT_STRATEGIES.map((p) => p.id));
    const indEntries = INDIVIDUAL_STRATEGY_SPECS.map((s) => ({
      id: s.id as UnifiedStrategyChoice,
      name: s.name,
      category: s.category,
      tierLabel: primaryCoreIds.has(s.id) ? 'PRIMARY 8 · CORE V2' : s.tier === CORE_V2_TIER ? 'CORE V2' : 'ADDITIONAL',
      isPrimary8: primaryCoreIds.has(s.id),
      group: smcIds.has(s.id)
        ? ('SMC_ORDERFLOW' as const)
        : techIds.has(s.id)
        ? ('MACD_FIB' as const)
        : ('INST_QUANT' as const),
    }));
    const all = [...hlEntries, ...indEntries];
    return all.filter((entry) => {
      if (libFilter === 'PRIMARY_8') return entry.isPrimary8;
      if (libFilter === 'ALL') return true;
      return entry.group === libFilter;
    });
  }, [libFilter]);

  return (
    <div className="space-y-6">
      {/* Unified Strategies Header + Strategy Listing & Selection */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Target className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Unified Strategies Workbench · Primary 8 &amp; Extended Strategy Library (19)
              </h1>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Select any strategy below (including High-Low Opening Range &amp; Volume Profile and all Core V2 / SMC strategies) to inspect live setup rules, generate an on-demand Individual Strategy Recommendation, run a backtest, or monitor Auto-Trade.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleGenerateRecommendation(selectedUnifiedStrategy, strategyInstrument)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700"
            >
              Get Individual Strategy Recommendation
            </button>
            <button
              type="button"
              onClick={() => void fetchWeeklyData()}
              disabled={loadingWeekly}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingWeekly ? 'animate-spin' : ''}`} />
              {loadingWeekly ? 'Syncing 5m Sessions...' : 'Refresh 5m Sessions'}
            </button>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-950">
              {(
                [
                  { id: 'monitor', label: 'Strategy Detail & Live Setup' },
                  { id: 'backtest', label: 'Backtest Selected' },
                  { id: 'autotrade', label: 'Auto-Trade Ledger' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    subTab === tab.id
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Filter & Instrument Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-950">
            {(
              [
                { id: 'PRIMARY_8', label: 'Primary 8 (₹8L Auto Eligible)' },
                { id: 'ALL', label: 'All Strategies (19)' },
                { id: 'INST_QUANT', label: 'Opening Range & Institutional' },
                { id: 'SMC_ORDERFLOW', label: 'SMC & Order Flow' },
                { id: 'MACD_FIB', label: 'MACD & Fibonacci' },
              ] as const
            ).map((flt) => (
              <button
                key={flt.id}
                type="button"
                onClick={() => setLibFilter(flt.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  libFilter === flt.id
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {flt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500">Evaluate On:</span>
            {(['NIFTY', 'BANKNIFTY'] as const).map((inst) => (
              <button
                key={inst}
                type="button"
                onClick={() => {
                  setStrategyInstrument(inst);
                  setSelectedLegKey(`${inst}_CE` as LegFocusKey);
                  setOnDemandRec(null);
                }}
                className={`px-3 py-1 rounded-md font-mono font-medium border ${
                  strategyInstrument === inst
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {inst}
              </button>
            ))}
          </div>
        </div>

        {/* Unified Strategy Listing & Selection Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {unifiedCatalog.map((item) => {
            const active = selectedUnifiedStrategy === item.id;
            const sig =
              item.id !== 'high-low-opening-range' && item.id !== 'high-low-opening-range-bidir'
                ? individualSignals.find((s) => s.strategyId === item.id)
                : null;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedUnifiedStrategy(item.id);
                  setOnDemandRec(null);
                  if (item.id === 'high-low-opening-range') setBreakoutMode('classic-bullish');
                  else if (item.id === 'high-low-opening-range-bidir') setBreakoutMode('bidirectional');
                  else setSelectedStrategyId(item.id);
                }}
                className={`text-left rounded-lg border p-3 transition-all ${
                  active
                    ? 'border-sky-500 ring-1 ring-sky-500/40 bg-sky-50/40 dark:bg-sky-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                  <span className="text-sky-700 dark:text-sky-400 font-semibold">{item.tierLabel}</span>
                  {sig ? (
                    <span
                      className={
                        sig.bias === 'LONG'
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : sig.bias === 'SHORT'
                          ? 'text-rose-600 dark:text-rose-400 font-semibold'
                          : 'text-slate-500'
                      }
                    >
                      {sig.blockedReason ? 'BLOCKED' : sig.bias}
                    </span>
                  ) : (
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      5m VP LIVE
                    </span>
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mt-1 line-clamp-2">
                  {item.name}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">{item.category}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ON-DEMAND INDIVIDUAL STRATEGY RECOMMENDATION PANEL */}
      {onDemandRec && (
        <div className="bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-mono text-sky-700 dark:text-sky-400 font-semibold">
                INDIVIDUAL STRATEGY RECOMMENDATION · STRICTLY ADVISORY &amp; ISOLATED
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {onDemandRec.strategyName} · {onDemandRec.instrument} ({onDemandRec.timeframe})
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`px-3 py-1 rounded-md text-xs font-mono font-semibold border ${
                  onDemandRec.direction === 'BULLISH'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                    : onDemandRec.direction === 'BEARISH'
                    ? 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                    : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                }`}
              >
                {onDemandRec.direction === 'NO_TRADE'
                  ? 'NO TRADE'
                  : `${onDemandRec.direction} · ${onDemandRec.recommendedContract}`}
              </span>
              <button
                type="button"
                onClick={() => setOnDemandRec(null)}
                className="text-xs px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Dismiss
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs font-mono">
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] font-sans text-slate-500">Contract &amp; Expiry</div>
              <div className="font-semibold mt-0.5">{onDemandRec.recommendedContract}</div>
              <div className="text-[10px] text-slate-400">{onDemandRec.expiry || 'N/A'}</div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] font-sans text-slate-500">Entry / Stop Loss</div>
              <div className="font-semibold mt-0.5">
                {onDemandRec.entryPrice !== null ? `₹${onDemandRec.entryPrice.toFixed(2)}` : '—'} /{' '}
                {onDemandRec.stopLoss !== null ? `₹${onDemandRec.stopLoss.toFixed(2)}` : '—'}
              </div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] font-sans text-slate-500">Target / R:R</div>
              <div className="font-semibold mt-0.5 text-emerald-600 dark:text-emerald-400">
                {onDemandRec.targetPrice !== null ? `₹${onDemandRec.targetPrice.toFixed(2)}` : '—'} (
                {onDemandRec.rewardToRisk !== null ? `${onDemandRec.rewardToRisk}:1` : '—'})
              </div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] font-sans text-slate-500">Suggested Lots / Qty</div>
              <div className="font-semibold mt-0.5">
                {onDemandRec.suggestedLots} lot ({onDemandRec.suggestedQuantity} qty)
              </div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] font-sans text-slate-500">Market Regime</div>
              <div className="font-semibold mt-0.5">{onDemandRec.marketRegime}</div>
            </div>
            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] font-sans text-slate-500">Strategy Capital</div>
              <div className="font-semibold mt-0.5">
                ₹{onDemandRec.strategyCapitalBalance.toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="font-semibold text-slate-800 dark:text-slate-200">Entry Conditions</div>
              <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-400">
                {onDemandRec.entryConditions.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="font-semibold text-slate-800 dark:text-slate-200">Supporting Indicators &amp; Evidence</div>
              <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 space-y-0.5">
                {Object.entries(onDemandRec.technicalIndicators).slice(0, 6).map(([k, v]) => (
                  <div key={k} className="flex justify-between">
                    <span>{k}</span>
                    <span className="font-semibold">{v ?? 'N/A'}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="font-semibold text-slate-800 dark:text-slate-200">Rejection / Guard Reasons</div>
              {onDemandRec.rejectionReasons.length === 0 ? (
                <p className="text-emerald-600 dark:text-emerald-400">
                  All single-strategy signal conditions satisfied on active candle/option chain.
                </p>
              ) : (
                <ul className="list-disc pl-4 space-y-0.5 text-amber-700 dark:text-amber-300">
                  {onDemandRec.rejectionReasons.map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2">
            {onDemandRec.advisoryNotice} · Generated{' '}
            {new Date(onDemandRec.generatedAt).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: false,
              timeZone: 'Asia/Kolkata',
            })}{' '}
            IST
          </div>
        </div>
      )}

      {/* SUB-TAB 1: STRATEGY DETAIL & LIVE SETUP */}
      {subTab === 'monitor' && !isHlStrategySelected && (() => {
        const spec = INDIVIDUAL_STRATEGY_SPECS.find((s) => s.id === selectedUnifiedStrategy) ?? INDIVIDUAL_STRATEGY_SPECS[0];
        const sig = individualSignals.find((s) => s.strategyId === spec.id);
        const atm = sig?.atmAnalysis ?? null;
        return (
          <div className="space-y-4">
            {strategyError && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300 font-mono">
                Safety Gate Blocked: {strategyError}
              </div>
            )}
            {manualTradeNote && (
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 font-mono">
                {manualTradeNote}
              </div>
            )}
            {!(strategyInstrument === 'NIFTY' ? niftyChain.isLive : bankChain.isLive) && (
              <label className="flex items-center gap-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simAckAccepted}
                  onChange={(e) => setSimAckAccepted(e.target.checked)}
                />
                <span>
                  {strategyInstrument} option chain is in non-live/BSM simulation mode. Check to acknowledge simulated paper-order replay before placing a manual paper order.
                </span>
              </label>
            )}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {spec.name}
                    </h2>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                      {spec.implementationStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {spec.category} · Regimes: {spec.eligibleRegimes.join(', ')} · Timeframes: {spec.timeframes.join(', ')}
                  </p>
                </div>

                {sig && (
                  <span
                    className={`text-xs font-mono font-semibold px-3 py-1 rounded-md border ${
                      sig.blockedReason
                        ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                        : sig.bias === 'LONG'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                        : sig.bias === 'SHORT'
                        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                        : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {sig.blockedReason ? 'BLOCKED' : `${sig.bias} (${sig.confidenceScore}%)`}
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {spec.marketHypothesis}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-950/60 rounded-lg p-3.5 border border-slate-100 dark:border-slate-800">
                <div>
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Entry Rules:</span>
                  <ul className="list-disc pl-4 mt-1 space-y-1 text-slate-600 dark:text-slate-400">
                    {spec.entryRules.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-1.5 text-slate-600 dark:text-slate-400">
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Exit/SL/TP: </span>
                    {spec.exitAndSlTpRules}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Sizing: </span>
                    {spec.positionSizingModel}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Risk Limits: </span>
                    {spec.riskLimits}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Data Requirements: </span>
                    {spec.dataRequirements}
                  </div>
                </div>
              </div>

              {atm && (
                <div className="rounded-lg border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/20 p-3 text-xs font-mono space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-slate-700 dark:text-slate-200 font-semibold">
                    <span>
                      ATM Option Analysis · {strategyInstrument} {atm.atmStrike} ({atm.expiry}, {atm.dte} DTE)
                    </span>
                    <span className="text-sky-700 dark:text-sky-300">
                      1-SD Expected Move: ±{atm.expectedMovePts} pts
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-slate-600 dark:text-slate-300">
                    <span>CE: ₹{atm.ceLtp} ({atm.ceIv}% IV)</span>
                    <span>PE: ₹{atm.peLtp} ({atm.peIv}% IV)</span>
                    <span>
                      Δ: {atm.selectedDelta} · Spread:{' '}
                      {atm.spreadPct !== null ? `${atm.spreadPct.toFixed(2)}%` : 'N/A (No L1 Depth)'}
                    </span>
                    <span>Θ/Day: {atm.dailyThetaPct}% · IV Skew: {atm.ivSkewPct}%</span>
                  </div>
                </div>
              )}

              {sig && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                    <span className="text-slate-600 dark:text-slate-300">
                      Regime: <strong>{sig.regime}</strong> · {sig.recommendedContract}
                    </span>
                    {sig.entryPrice !== null && (
                      <span className="text-slate-800 dark:text-slate-200">
                        Entry ₹{sig.entryPrice.toFixed(1)} · SL ₹{sig.stopLoss?.toFixed(1)} · TP ₹{sig.targetPrice?.toFixed(1)} ({sig.rewardToRisk}:1)
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {sig.blockedReason ? `Blocked: ${sig.blockedReason}` : sig.rationale.join(' ')}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-400">
                      Failure Mode: {spec.failureModes[0]}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleGenerateRecommendation(spec.id, strategyInstrument)}
                        className="px-3 py-1.5 rounded-md text-xs font-semibold border border-sky-300 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/30"
                      >
                        Get Advisory Recommendation
                      </button>
                      <button
                        type="button"
                        disabled={
                          sig.bias === 'WAIT' ||
                          Boolean(sig.blockedReason) ||
                          sig.entryPrice === null ||
                          (!(sig.instrument === 'NIFTY' ? niftyChain.isLive : bankChain.isLive) && !simAckAccepted)
                        }
                        onClick={() => void handleEnterIndividualSignal(sig)}
                        className="px-3 py-1.5 rounded-md text-xs font-semibold bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {sig.bias !== 'WAIT' && sig.entryPrice !== null
                          ? !(sig.instrument === 'NIFTY' ? niftyChain.isLive : bankChain.isLive) && !simAckAccepted
                            ? 'Acknowledge Sim Above'
                            : `Paper BUY ATM ${sig.optionType} (1 Lot)`
                          : 'Waiting Signal'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {subTab === 'monitor' && isHlStrategySelected && (
        <div className="space-y-5">
          {/* High-Low Opening Range Rules + Breakout Mode */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  High-Low Opening Range &amp; 5m ATM Option Volume Profile ({breakoutMode === 'bidirectional' ? 'Bidirectional VAH/VAL' : 'Classic VAH'})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Marks first three completed 5m bars (09:15–09:30 IST), builds 70% Value Area (POC/VAH/VAL), waits for VA edge breakout + retest hold, stops at POC, targets 2:1.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-950">
                {(
                  [
                    { id: 'classic-bullish', label: 'Classic VAH' },
                    { id: 'bidirectional', label: 'Bidirectional VAH/VAL' },
                  ] as const
                ).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setBreakoutMode(v.id);
                      setSelectedUnifiedStrategy(
                        v.id === 'bidirectional'
                          ? 'high-low-opening-range-bidir'
                          : 'high-low-opening-range'
                      );
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors ${
                      breakoutMode === v.id
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {/* Session + Retest Tolerance Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span>5m Session:</span>
                <select
                  value={sessionIndexFromEnd}
                  onChange={(e) => setSessionIndexFromEnd(Number(e.target.value))}
                  className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 font-mono text-xs"
                >
                  {availableSessionLabels
                    .slice()
                    .reverse()
                    .map((s) => (
                      <option key={s.offsetFromEnd} value={s.offsetFromEnd}>
                        {s.offsetFromEnd === 0 ? `${s.label} (Latest)` : s.label} ({s.barsCount} bars)
                      </option>
                    ))}
                </select>
              </label>

              <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span>Edge Retest Tolerance %:</span>
                <input
                  type="number"
                  step="0.2"
                  min="0.4"
                  max="5"
                  value={retestTolPct}
                  onChange={(e) => setRetestTolPct(Math.max(0.4, Number(e.target.value) || 1.8))}
                  className="w-16 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 font-mono text-xs"
                />
              </label>
            </div>

            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Data Source: {focusedSetup.volumeSourceLabel}
            </div>
          </div>

          {/* 4-Card Scanner Grid: NIFTY CE/PE & BANKNIFTY CE/PE */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {(['NIFTY_CE', 'NIFTY_PE', 'BANKNIFTY_CE', 'BANKNIFTY_PE'] as LegFocusKey[]).map(
              (key) => {
                const s = setups[key];
                const badge = STAGE_LABELS[s.stage];
                const isSelected = selectedLegKey === key;

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedLegKey(key)}
                    className={`text-left rounded-xl border p-3.5 transition-all ${
                      isSelected
                        ? 'border-sky-500 ring-1 ring-sky-500/40 bg-white dark:bg-slate-900'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 font-mono">
                        {s.instrument} {s.strike} {s.optionType}
                      </span>
                      <span className="text-xs font-mono text-slate-600 dark:text-slate-300">
                        ₹{s.currentLtp.toFixed(1)}
                      </span>
                    </div>

                    <div className="mt-2">
                      <span
                        className={`inline-block text-[10px] font-medium px-2 py-0.5 rounded border ${badge.colorClass}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-1.5 text-[11px] font-mono">
                      <div>
                        <div className="text-slate-400">VAL</div>
                        <div className="text-slate-700 dark:text-slate-200">
                          {s.profile.val.toFixed(1)}
                        </div>
                      </div>
                      <div>
                        <div className="text-amber-500">POC</div>
                        <div className="font-semibold text-amber-600 dark:text-amber-400">
                          {s.profile.poc.toFixed(1)}
                        </div>
                      </div>
                      <div>
                        <div className="text-sky-500">VAH</div>
                        <div className="font-semibold text-sky-600 dark:text-sky-400">
                          {s.profile.vah.toFixed(1)}
                        </div>
                      </div>
                    </div>

                    {(s.stage === 'RETEST_HOLD_ENTRY' || s.stage === 'BEARISH_RETEST_REJECT_ENTRY') &&
                      s.entryPrice !== null && (
                        <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono">
                          <span className={s.stage === 'BEARISH_RETEST_REJECT_ENTRY' ? 'text-purple-600 dark:text-purple-400' : 'text-emerald-600 dark:text-emerald-400'}>
                            {s.stage === 'BEARISH_RETEST_REJECT_ENTRY' ? 'Short' : 'Entry'} ₹{s.entryPrice.toFixed(1)}
                          </span>
                          <span className="text-slate-500">
                            SL {s.stopLoss?.toFixed(1)} · TP {s.targetPrice?.toFixed(1)}
                          </span>
                        </div>
                      )}
                  </button>
                );
              }
            )}
          </div>

          {/* Detailed Chart + Metrics Panel */}
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono">
                    {focusedSetup.contractSymbol} · 5m Volume Profile Chart ({focusedSetup.sessionLabel})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Spot 15m Range: {focusedSetup.spotRangeLow.toFixed(1)} –{' '}
                    {focusedSetup.spotRangeHigh.toFixed(1)} · Option 15m Range:{' '}
                    {focusedSetup.optionRangeLow.toFixed(1)} –{' '}
                    {focusedSetup.optionRangeHigh.toFixed(1)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                  <span
                    className={`px-2 py-0.5 rounded border ${
                      focusedSetup.profile.isProxy
                        ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                    }`}
                  >
                    {focusedSetup.profile.profileSourceType || 'ESTIMATED_RANGE_PROXY'}
                  </span>
                  <span className="text-slate-500">
                    {focusedSetup.profile.valueAreaVolumePct}% VA Vol
                  </span>
                </div>
              </div>

              <OptionVolumeProfileChart setup={focusedSetup} height={330} />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono">
                <div>
                  <span className="text-slate-500">HVN Levels: </span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {focusedSetup.profile.hvnLevels?.length
                      ? focusedSetup.profile.hvnLevels.slice(0, 4).map((x) => x.toFixed(1)).join(', ')
                      : 'None'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">LVN Levels: </span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {focusedSetup.profile.lvnLevels?.length
                      ? focusedSetup.profile.lvnLevels.slice(0, 4).map((x) => x.toFixed(1)).join(', ')
                      : 'None'}
                  </span>
                </div>
              </div>

              {focusedSetup.validationWarnings && focusedSetup.validationWarnings.length > 0 && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded-lg px-3 py-2">
                  {focusedSetup.validationWarnings.join(' · ')}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Setup Verdict ({breakoutMode === 'bidirectional' ? 'Bidirectional VAH/VAL' : 'Classic VAH'})
                  </span>
                  <span
                    className={`text-[10px] font-medium px-2 py-0.5 rounded border ${
                      STAGE_LABELS[focusedSetup.stage].colorClass
                    }`}
                  >
                    {STAGE_LABELS[focusedSetup.stage].label}
                  </span>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {focusedSetup.statusNote}
                </p>

                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-mono">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Value Area High (VAH)</span>
                    <span className="text-sky-600 dark:text-sky-400 font-semibold">
                      ₹{focusedSetup.profile.vah.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Point of Control (POC / Stop)</span>
                    <span className="text-amber-600 dark:text-amber-400 font-semibold">
                      ₹{focusedSetup.profile.poc.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Value Area Low (VAL)</span>
                    <span className="text-slate-700 dark:text-slate-200">
                      ₹{focusedSetup.profile.val.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Breakout Bar</span>
                    <span>{focusedSetup.breakoutBarTs ?? '—'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Retest Entry Bar</span>
                    <span>{focusedSetup.retestBarTs ?? '—'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Entry Price</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {focusedSetup.entryPrice !== null
                        ? `₹${focusedSetup.entryPrice.toFixed(2)}`
                        : 'Waiting Retest'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Fixed 2:1 Target</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {focusedSetup.targetPrice !== null
                        ? `₹${focusedSetup.targetPrice.toFixed(2)} (${focusedSetup.stage === 'BEARISH_RETEST_REJECT_ENTRY' ? '-' : '+'}${focusedSetup.rewardPts?.toFixed(1)})`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Risk / Lot ({focusedSetup.lotSize} qty)</span>
                    <span>
                      {focusedSetup.riskPts !== null
                        ? `₹${Math.round(focusedSetup.riskPts * focusedSetup.lotSize).toLocaleString('en-IN')}`
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                {!focusedSetup.isLiveOptionCandles && (
                  <label className="flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded-lg p-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simAckAccepted}
                      onChange={(e) => setSimAckAccepted(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      Acknowledge BSM / simulated 5m option candle replay before paper execution.
                    </span>
                  </label>
                )}
                <button
                  type="button"
                  disabled={
                    (focusedSetup.stage !== 'RETEST_HOLD_ENTRY' &&
                      focusedSetup.stage !== 'BEARISH_RETEST_REJECT_ENTRY') ||
                    (!focusedSetup.isLiveOptionCandles && !simAckAccepted)
                  }
                  onClick={() => void handleManualPaperEnterSetup(focusedSetup)}
                  className="w-full py-2 px-3 rounded-lg text-xs font-semibold bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90"
                >
                  {!focusedSetup.isLiveOptionCandles && !simAckAccepted
                    ? 'Confirm Simulation Notice Above to Execute'
                    : focusedSetup.stage === 'RETEST_HOLD_ENTRY'
                    ? `Paper BUY ${focusedSetup.contractSymbol} (1 Lot)`
                    : focusedSetup.stage === 'BEARISH_RETEST_REJECT_ENTRY'
                    ? `Paper SELL ${focusedSetup.contractSymbol} (1 Lot)`
                    : 'Waiting for VA Edge Retest'}
                </button>
                {manualTradeNote && (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
                    {manualTradeNote}
                  </p>
                )}
                {strategyError && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 font-mono">
                    Safety Gate: {strategyError}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* End unified monitor detail blocks */}

      {/* SUB-TAB 3: STRATEGY BACKTEST */}
      {subTab === 'backtest' && (() => {
        const use5Y = btRange === '5y-daily' && Boolean(fiveYearUnifiedReport);
        const useHL = !use5Y && isHlStrategySelected;

        const summaryStats = use5Y && fiveYearUnifiedReport
          ? {
              name: fiveYearUnifiedReport.strategyName,
              totalTrades: fiveYearUnifiedReport.totalCombinedTrades,
              winRatePct: fiveYearUnifiedReport.combinedWinRatePct,
              avgWin: (() => {
                const w = fiveYearUnifiedReport.trades.filter((t) => t.netPnl > 0);
                return w.length ? w.reduce((s, t) => s + t.netPnl, 0) / w.length : 0;
              })(),
              avgLoss: (() => {
                const l = fiveYearUnifiedReport.trades.filter((t) => t.netPnl <= 0);
                return l.length ? Math.abs(l.reduce((s, t) => s + t.netPnl, 0)) / l.length : 0;
              })(),
              grossPnl: fiveYearUnifiedReport.trades.reduce((s, t) => s + t.grossPnl, 0),
              totalCosts: fiveYearUnifiedReport.trades.reduce((s, t) => s + t.costs, 0),
              netPnl: fiveYearUnifiedReport.combinedNetPnl,
              profitFactor: (() => {
                const gp = fiveYearUnifiedReport.trades.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
                const gl = Math.abs(fiveYearUnifiedReport.trades.filter((t) => t.netPnl <= 0).reduce((s, t) => s + t.netPnl, 0));
                return gl > 0 ? gp / gl : gp > 0 ? 9.99 : 0;
              })(),
              maxDrawdown: Math.max(...fiveYearUnifiedReport.contractRows.map((r) => r.maxDrawdown), 0),
              expectancy: fiveYearUnifiedReport.totalCombinedTrades
                ? fiveYearUnifiedReport.combinedNetPnl / fiveYearUnifiedReport.totalCombinedTrades
                : 0,
              splits: fiveYearUnifiedReport.sampleSplits,
              curve: fiveYearUnifiedReport.combinedEquityCurve,
              basis: `${fiveYearUnifiedReport.dataSource} (${fiveYearUnifiedReport.periodStart} → ${fiveYearUnifiedReport.periodEnd} · ${fiveYearUnifiedReport.barsEvaluated} daily bars)`,
              cls: fiveYearUnifiedReport.dataClassification,
              pricingBasis: 'BSM_ROLLING_OPTIONS',
              intrabarConflictsConservative: 0,
              parameterStabilityScore: null as number | null,
              dataAnomalies: [] as string[],
              timeframeRejectedReason:
                selectedUnifiedStrategy === 'orb'
                  ? 'Opening Range Breakout (ORB) requires intraday bars (5m/15m); disabled on 5Y Daily bars. Switch Historical Dataset Range to 60-Session Real 5m NSE.'
                  : null,
              biasCheck: 'STRICT CAUSAL BAR-BY-BAR (NO FUTURE LEAK)',
              warning: fiveYearUnifiedReport.disclosureNote,
            }
          : useHL
          ? {
              name: highLowBacktestResult.strategyName,
              totalTrades: highLowBacktestResult.totalTrades,
              winRatePct: highLowBacktestResult.winRatePct,
              avgWin: highLowBacktestResult.avgWin ?? 0,
              avgLoss: highLowBacktestResult.avgLoss ?? 0,
              grossPnl: highLowBacktestResult.grossPnl,
              totalCosts: highLowBacktestResult.totalCosts,
              netPnl: highLowBacktestResult.netPnl,
              profitFactor: highLowBacktestResult.profitFactor,
              maxDrawdown: highLowBacktestResult.maxDrawdown,
              expectancy: highLowBacktestResult.expectancyPerTrade,
              splits: highLowBacktestResult.sampleSplits ?? [],
              curve: highLowBacktestResult.equityCurve,
              basis: `${backtestCandles5m.sourceLabel} (${highLowBacktestResult.sessionsAnalyzed} instrument-sessions)`,
              cls: btRange === '60d-5m' ? 'HISTORICAL_MARKET_DATA' : (highLowBacktestResult.dataClassification || 'SIMULATED_DATA'),
              pricingBasis: highLowBacktestResult.pricingBasis || 'BSM_ROLLING_OPTIONS',
              intrabarConflictsConservative: highLowBacktestResult.intrabarConflictsConservative ?? 0,
              parameterStabilityScore: null as number | null,
              dataAnomalies: highLowBacktestResult.dataAnomaliesDetected ?? [],
              timeframeRejectedReason: null as string | null,
              biasCheck: highLowBacktestResult.lookAheadBiasCheck,
              warning: highLowBacktestResult.smallSampleWarning ?? null,
            }
          : {
              name: individual5mBacktestResult?.strategyName ?? selectedUnifiedStrategy,
              totalTrades: individual5mBacktestResult?.totalTrades ?? 0,
              winRatePct: individual5mBacktestResult?.winRatePct ?? 0,
              avgWin: individual5mBacktestResult?.avgWin ?? 0,
              avgLoss: individual5mBacktestResult?.avgLoss ?? 0,
              grossPnl: individual5mBacktestResult?.grossPnl ?? 0,
              totalCosts: individual5mBacktestResult?.totalCosts ?? 0,
              netPnl: individual5mBacktestResult?.netPnl ?? 0,
              profitFactor: individual5mBacktestResult?.profitFactor ?? 0,
              maxDrawdown: individual5mBacktestResult?.maxDrawdown ?? 0,
              expectancy: individual5mBacktestResult?.expectancyPerTrade ?? 0,
              splits: individual5mBacktestResult?.sampleSplits ?? [],
              curve: individual5mBacktestResult?.equityCurve ?? [],
              basis: backtestCandles5m.sourceLabel,
              cls: individual5mBacktestResult?.auditMetadata?.dataClassification || 'HISTORICAL_MARKET_DATA',
              pricingBasis: individual5mBacktestResult?.auditMetadata?.pricingBasis || 'SPOT_INDEX_PROXY',
              intrabarConflictsConservative: individual5mBacktestResult?.auditMetadata?.intrabarConflictsConservative ?? 0,
              parameterStabilityScore: individual5mBacktestResult?.auditMetadata?.parameterStabilityScore ?? null,
              dataAnomalies: individual5mBacktestResult?.auditMetadata?.dataAnomaliesDetected ?? [],
              timeframeRejectedReason: individual5mBacktestResult?.auditMetadata?.timeframeRejectedReason ?? null,
              biasCheck: individual5mBacktestResult?.lookAheadBiasCheck || 'STRICT CAUSAL',
              warning: individual5mBacktestResult?.auditMetadata?.smallSampleWarning ?? null,
            };

        return (
        <div className="space-y-5">
          {/* Parameters + Strategy Selector */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
              <label className="space-y-1 lg:col-span-2">
                <span className="text-slate-500">Strategy (All 19 Strategies)</span>
                <select
                  value={selectedUnifiedStrategy}
                  onChange={(e) => {
                    const next = e.target.value as UnifiedStrategyChoice;
                    setSelectedUnifiedStrategy(next);
                    if (next === 'high-low-opening-range') setBreakoutMode('classic-bullish');
                    else if (next === 'high-low-opening-range-bidir') setBreakoutMode('bidirectional');
                    else setSelectedStrategyId(next);
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 font-mono"
                >
                  <optgroup label="V1 Immutable Baseline & Extension (Opening Range + 5m VP)">
                    <option value="high-low-opening-range">
                      V1 Baseline: High-Low Opening Range (Classic VAH)
                    </option>
                    <option value="high-low-opening-range-bidir">
                      V1 Extension: High-Low Opening Range (Bidirectional VAH/VAL)
                    </option>
                  </optgroup>
                  <optgroup label="Core V2 Institutional & Quantitative (8)">
                    {INDIVIDUAL_STRATEGY_SPECS.filter((s) => s.tier === CORE_V2_TIER).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Additional SMC, Order Flow, MACD & Fibonacci (9)">
                    {INDIVIDUAL_STRATEGY_SPECS.filter((s) => s.tier === ADDITIONAL_TIER).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>

              <label className="space-y-1 lg:col-span-2">
                <span className="text-slate-500">Historical Dataset Range</span>
                <select
                  value={btRange}
                  onChange={(e) => setBtRange(e.target.value as StrategyBacktestRange)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 font-mono"
                >
                  <option value="60d-5m">
                    60-Session Real 5m NSE (~4,500 Bars · ~60 Sessions)
                  </option>
                  <option value="5y-daily">
                    5-Year Real NSE Daily (~1,235 Bars · 8 Option Contracts)
                  </option>
                  <option value="weekly-5m">
                    Current Weekly 5m Window (Groww ~5 Sessions)
                  </option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-500">Instruments</span>
                <select
                  value={btScope}
                  onChange={(e) => setBtScope(e.target.value as InstrumentSymbol | 'BOTH')}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 font-mono"
                >
                  <option value="BOTH">NIFTY + BANKNIFTY</option>
                  <option value="NIFTY">NIFTY ATM Only</option>
                  <option value="BANKNIFTY">BANKNIFTY ATM Only</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-500">Lots / Trade</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={btLots}
                  onChange={(e) => setBtLots(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 font-mono"
                />
              </label>
            </div>

            {isHlStrategySelected && btRange !== '5y-daily' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <label className="space-y-1">
                  <span className="text-slate-500">Option Legs</span>
                  <select
                    value={btLegScope}
                    onChange={(e) => setBtLegScope(e.target.value as 'BOTH' | 'CE' | 'PE')}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 font-mono"
                  >
                    <option value="BOTH">ATM CE &amp; PE</option>
                    <option value="CE">ATM CE Only</option>
                    <option value="PE">ATM PE Only</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-500">Slippage (pts/leg)</span>
                  <input
                    type="number"
                    step="0.2"
                    min={0}
                    max={5}
                    value={btSlippage}
                    onChange={(e) => setBtSlippage(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 font-mono"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-slate-500">Retest Tol %</span>
                  <input
                    type="number"
                    step="0.2"
                    min="0.4"
                    max="5"
                    value={retestTolPct}
                    onChange={(e) => setRetestTolPct(Math.max(0.4, Number(e.target.value) || 1.8))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 font-mono"
                  />
                </label>
              </div>
            )}

            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono">
              <span>
                {summaryStats.name} · Pricing: {summaryStats.pricingBasis} · SL-First Ties:{' '}
                {summaryStats.intrabarConflictsConservative}
                {summaryStats.parameterStabilityScore !== null
                  ? ` · Stability: ${summaryStats.parameterStabilityScore}/100`
                  : ''}
              </span>
              <span>
                {loadingHistDataset
                  ? 'Syncing NSE historical feed...'
                  : `Classification: ${summaryStats.cls} · ${summaryStats.basis}`}
              </span>
            </div>

            {summaryStats.timeframeRejectedReason && (
              <div className="mt-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 px-3 py-2 text-xs text-rose-800 dark:text-rose-300 font-mono">
                Timeframe Guard: {summaryStats.timeframeRejectedReason}
              </div>
            )}

            {summaryStats.dataAnomalies.length > 0 && (
              <div className="mt-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 px-3 py-2 text-xs text-rose-800 dark:text-rose-300 font-mono">
                OHLC Integrity Alert: {summaryStats.dataAnomalies.join(' · ')}
              </div>
            )}

            {summaryStats.warning && (
              <div className="mt-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                {summaryStats.warning}
              </div>
            )}
          </div>

          {/* Summary Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-3">
            {[
              { label: 'Trades', val: `${summaryStats.totalTrades}` },
              {
                label: 'Win Rate',
                val: `${summaryStats.winRatePct.toFixed(1)}%`,
                cls: summaryStats.winRatePct >= 40 ? 'text-emerald-600 dark:text-emerald-400' : '',
              },
              {
                label: 'Avg Win',
                val: `₹${Math.round(summaryStats.avgWin).toLocaleString('en-IN')}`,
                cls: 'text-emerald-600 dark:text-emerald-400',
              },
              {
                label: 'Avg Loss',
                val: `₹${Math.round(summaryStats.avgLoss).toLocaleString('en-IN')}`,
                cls: 'text-rose-600 dark:text-rose-400',
              },
              {
                label: 'Gross P&L',
                val: `₹${Math.round(summaryStats.grossPnl).toLocaleString('en-IN')}`,
              },
              {
                label: 'NSE Charges',
                val: `₹${Math.round(summaryStats.totalCosts).toLocaleString('en-IN')}`,
              },
              {
                label: 'Net P&L',
                val: `₹${Math.round(summaryStats.netPnl).toLocaleString('en-IN')}`,
                cls:
                  summaryStats.netPnl >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400',
              },
              { label: 'Profit Factor', val: `${summaryStats.profitFactor.toFixed(2)}` },
              {
                label: 'Max Drawdown',
                val: `₹${Math.round(summaryStats.maxDrawdown).toLocaleString('en-IN')}`,
              },
            ].map((m) => (
              <div
                key={m.label}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3"
              >
                <div className="text-[11px] text-slate-500">{m.label}</div>
                <div className={`text-base font-semibold font-mono mt-1 ${m.cls ?? 'text-slate-900 dark:text-slate-100'}`}>
                  {m.val}
                </div>
              </div>
            ))}
          </div>

          {/* 3-Way Sample Splits */}
          {summaryStats.splits.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {summaryStats.splits.map((sp) => (
                <div
                  key={sp.label}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 text-xs font-mono space-y-1.5"
                >
                  <div className="flex items-center justify-between font-sans font-semibold text-slate-800 dark:text-slate-200">
                    <span>{sp.label} Split</span>
                    <span className="text-slate-500 font-mono">{sp.trades} trades</span>
                  </div>
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>Win Rate: {sp.winRatePct.toFixed(1)}%</span>
                    <span>PF: {sp.profitFactor.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className={sp.netPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
                      Net: {sp.netPnl >= 0 ? '+' : ''}₹{Math.round(sp.netPnl).toLocaleString('en-IN')}
                    </span>
                    <span className="text-slate-500">DD: ₹{Math.round(sp.maxDrawdown).toLocaleString('en-IN')}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Equity Curve */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Cumulative Net P&amp;L Curve — {summaryStats.name} (NSE Charges &amp; Slippage Deducted)
            </h3>
            <EquityCurveChart data={summaryStats.curve} />
          </div>

          {/* Trades Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Simulated Strategy Trade Log ({summaryStats.totalTrades})
              </h3>
              <span className="text-[11px] text-slate-500 font-mono">
                Expectancy: ₹{summaryStats.expectancy.toFixed(0)}/trade
              </span>
            </div>

            <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
              {use5Y && fiveYearUnifiedReport ? (
                <table className="w-full text-xs font-mono">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2">Contract</th>
                      <th className="text-left px-3 py-2">Entry</th>
                      <th className="text-left px-3 py-2">Exit</th>
                      <th className="text-left px-3 py-2">Side</th>
                      <th className="text-left px-3 py-2">Option</th>
                      <th className="text-right px-3 py-2">Entry Px</th>
                      <th className="text-right px-3 py-2">Exit Px</th>
                      <th className="text-right px-3 py-2">Net P&amp;L</th>
                      <th className="text-left px-3 py-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {fiveYearUnifiedReport.trades.slice(-150).reverse().map((t: FiveYearBacktestTrade, idx: number) => (
                      <tr key={`${t.contractProfileId}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-3 py-2 font-sans font-medium">{t.contractLabel}</td>
                        <td className="px-3 py-2">{t.entryTime}</td>
                        <td className="px-3 py-2">{t.exitTime}</td>
                        <td className="px-3 py-2">{t.direction}</td>
                        <td className="px-3 py-2">{t.strike} {t.optionType}</td>
                        <td className="px-3 py-2 text-right">₹{t.entryPrice.toFixed(1)}</td>
                        <td className="px-3 py-2 text-right">₹{t.exitPrice.toFixed(1)}</td>
                        <td className={`px-3 py-2 text-right font-semibold ${t.netPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {t.netPnl >= 0 ? '+' : ''}₹{Math.round(t.netPnl).toLocaleString('en-IN')}
                        </td>
                        <td className="px-3 py-2 font-sans text-slate-500">{t.exitReason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : useHL ? (
                <table className="w-full text-xs font-mono">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2">Session</th>
                      <th className="text-left px-3 py-2">Contract</th>
                      <th className="text-right px-3 py-2">70% VA</th>
                      <th className="text-right px-3 py-2">POC</th>
                      <th className="text-left px-3 py-2">BO → Entry → Exit</th>
                      <th className="text-right px-3 py-2">Entry</th>
                      <th className="text-right px-3 py-2">SL / 2:1 TP</th>
                      <th className="text-right px-3 py-2">Exit</th>
                      <th className="text-right px-3 py-2">Net P&amp;L</th>
                      <th className="text-left px-3 py-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {highLowBacktestResult.trades.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-6 text-center text-slate-500 font-sans">
                          No VAH/VAL breakout + edge-retest entries triggered across these 5m sessions with current tolerance.
                        </td>
                      </tr>
                    ) : (
                      highLowBacktestResult.trades.slice(-150).reverse().map((t, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                            {t.sessionLabel}
                          </td>
                          <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                            {t.contractSymbol}
                          </td>
                          <td className="px-3 py-2 text-right text-sky-600 dark:text-sky-400">
                            {t.val.toFixed(1)}–{t.vah.toFixed(1)}
                          </td>
                          <td className="px-3 py-2 text-right text-amber-600 dark:text-amber-400">
                            {t.poc.toFixed(1)}
                          </td>
                          <td className="px-3 py-2 text-slate-500">
                            {t.breakoutTime.split(' ').slice(-1)[0]} →{' '}
                            {t.entryTime.split(' ').slice(-1)[0]} →{' '}
                            {t.exitTime.split(' ').slice(-1)[0]}
                          </td>
                          <td className="px-3 py-2 text-right">₹{t.entryPrice.toFixed(1)}</td>
                          <td className="px-3 py-2 text-right text-slate-500">
                            {t.stopLoss.toFixed(1)} / {t.targetPrice.toFixed(1)}
                          </td>
                          <td className="px-3 py-2 text-right">₹{t.exitPrice.toFixed(1)}</td>
                          <td
                            className={`px-3 py-2 text-right font-semibold ${
                              t.netPnl >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {t.netPnl >= 0 ? '+' : ''}₹{Math.round(t.netPnl).toLocaleString('en-IN')}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded ${
                                t.exitReason === 'Target (2:1)'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : t.exitReason === 'Stop Loss (POC)'
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {t.exitReason}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-xs font-mono">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2">Entry</th>
                      <th className="text-left px-3 py-2">Exit</th>
                      <th className="text-left px-3 py-2">Side</th>
                      <th className="text-right px-3 py-2">Entry Px</th>
                      <th className="text-right px-3 py-2">Exit Px</th>
                      <th className="text-right px-3 py-2">Charges</th>
                      <th className="text-right px-3 py-2">Net P&amp;L</th>
                      <th className="text-left px-3 py-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(individual5mBacktestResult?.trades ?? []).slice(-150).reverse().map((tr, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2">{tr.entryTime}</td>
                        <td className="px-3 py-2">{tr.exitTime}</td>
                        <td className="px-3 py-2">{tr.direction}</td>
                        <td className="px-3 py-2 text-right">₹{tr.entryPrice.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right">₹{tr.exitPrice.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right">₹{tr.costs.toFixed(2)}</td>
                        <td className={`px-3 py-2 text-right font-semibold ${tr.netPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          ₹{tr.netPnl.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 font-sans text-slate-500">{tr.exitReason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
        );
      })()}

      {/* SUB-TAB 3: STRATEGY AUTO-TRADE */}
      {subTab === 'autotrade' && (
        <div className="space-y-5">
          {/* Auto-Trade Controls */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Strategy Auto-Trade Engine (Paper Mode · All 19 Strategies)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Automatically enters ATM CE/PE paper positions per the selected strategy and exits at SL or Target through the enforced Safety Gate.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!simAckAccepted}
                  onClick={() => setIsAutoRunning((r) => !r)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                    isAutoRunning
                      ? 'bg-amber-500 text-white'
                      : 'bg-emerald-600 text-white disabled:opacity-40'
                  }`}
                >
                  {isAutoRunning ? (
                    <>
                      <Pause className="w-3.5 h-3.5" /> Pause Auto-Trade
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" /> Start Auto-Trade
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={!simAckAccepted || isAutoRunning}
                  onClick={() => void evalRef.current()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40"
                >
                  <StepForward className="w-3.5 h-3.5" /> Step +1 Bar
                </button>

                <button
                  type="button"
                  disabled={openStrategyAutoTrades.length === 0}
                  onClick={() => void handleEmergencySquareOff()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold disabled:opacity-40"
                >
                  <ShieldAlert className="w-3.5 h-3.5" /> Square Off All ({openStrategyAutoTrades.length})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-slate-500">Auto-Trade Strategy (All 19 Strategies)</span>
                <select
                  value={selectedUnifiedStrategy}
                  onChange={(e) => {
                    const next = e.target.value as UnifiedStrategyChoice;
                    setSelectedUnifiedStrategy(next);
                    if (next === 'high-low-opening-range') setBreakoutMode('classic-bullish');
                    else if (next === 'high-low-opening-range-bidir') setBreakoutMode('bidirectional');
                    else setSelectedStrategyId(next);
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 font-mono"
                >
                  <optgroup label="V1 Immutable Baseline & Extension (Opening Range + 5m VP)">
                    <option value="high-low-opening-range">
                      V1 Baseline: High-Low Opening Range (Classic VAH)
                    </option>
                    <option value="high-low-opening-range-bidir">
                      V1 Extension: High-Low Opening Range (Bidirectional VAH/VAL)
                    </option>
                  </optgroup>
                  <optgroup label="Core V2 Institutional & Quantitative (8)">
                    {INDIVIDUAL_STRATEGY_SPECS.filter((s) => s.tier === CORE_V2_TIER).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Additional SMC, Order Flow, MACD & Fibonacci (9)">
                    {INDIVIDUAL_STRATEGY_SPECS.filter((s) => s.tier === ADDITIONAL_TIER).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-500">Execution Feed</span>
                <select
                  value={autoModeType}
                  onChange={(e) => {
                    setIsAutoRunning(false);
                    setAutoModeType(e.target.value as AutoModeType);
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 font-mono"
                >
                  <option value="REPLAY_SESSION">5m Session Replay</option>
                  <option value="LIVE_POLL">Live Session Polling</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-500">Instruments</span>
                <select
                  value={autoInstrumentScope}
                  onChange={(e) =>
                    setAutoInstrumentScope(e.target.value as InstrumentSymbol | 'BOTH')
                  }
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 font-mono"
                >
                  <option value="BOTH">NIFTY + BANKNIFTY</option>
                  <option value="NIFTY">NIFTY ATM CE/PE</option>
                  <option value="BANKNIFTY">BANKNIFTY ATM CE/PE</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-500">Lots / Entry</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={autoLots}
                  onChange={(e) => setAutoLots(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-500">Max Open Lots</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={autoMaxOpenLots}
                  onChange={(e) => setAutoMaxOpenLots(Math.max(1, Number(e.target.value) || 2))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-500">Daily Loss Cap (₹)</span>
                <input
                  type="number"
                  step={500}
                  min={1000}
                  value={autoMaxDailyLoss}
                  onChange={(e) =>
                    setAutoMaxDailyLoss(Math.max(1000, Number(e.target.value) || 5000))
                  }
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-500">Tick Interval (ms)</span>
                <select
                  value={autoSpeedMs}
                  onChange={(e) => setAutoSpeedMs(Number(e.target.value))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 font-mono"
                >
                  <option value={600}>Fast (0.6s)</option>
                  <option value={1100}>Normal (1.1s)</option>
                  <option value={2500}>Slow (2.5s)</option>
                </select>
              </label>
            </div>

            {autoModeType === 'REPLAY_SESSION' && (
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
                <span>
                  Replay Cursor: Bar {Math.min(replayBarIdx, latestSessionBarsCount)} /{' '}
                  {latestSessionBarsCount} (Open range ends Bar 3)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsAutoRunning(false);
                    setReplayBarIdx(3);
                  }}
                  className="text-sky-600 dark:text-sky-400 hover:underline"
                >
                  Reset Cursor to Bar 3
                </button>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={simAckAccepted}
                onChange={(e) => {
                  setSimAckAccepted(e.target.checked);
                  if (!e.target.checked) setIsAutoRunning(false);
                }}
              />
              <span>
                Paper Trading Simulation Acknowledged — entries &amp; exits persist to your isolated paper ledger with zero real brokerage execution.
              </span>
            </label>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Open Strategy Trades</div>
              <div className="text-base font-semibold font-mono mt-1">
                {openStrategyAutoTrades.length}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Unrealized MTM</div>
              <div
                className={`text-base font-semibold font-mono mt-1 ${
                  unrealizedAutoMtm >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {unrealizedAutoMtm >= 0 ? '+' : ''}₹{Math.round(unrealizedAutoMtm).toLocaleString('en-IN')}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Realized Net P&amp;L</div>
              <div
                className={`text-base font-semibold font-mono mt-1 ${
                  strategyAutoStats.netPnl >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {strategyAutoStats.netPnl >= 0 ? '+' : ''}₹
                {Math.round(strategyAutoStats.netPnl).toLocaleString('en-IN')}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">Circuit Breaker Status</div>
              <div
                className={`text-sm font-semibold font-mono mt-1 ${
                  circuitBreakerTripped
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {circuitBreakerTripped ? 'TRIPPED (PAUSED)' : 'ARMED'}
              </div>
            </div>
          </div>

          {/* Open Positions + Auto Execution Log */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Open Strategy Auto Positions ({openStrategyAutoTrades.length})
              </h3>
              {openStrategyAutoTrades.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  No open High-Low Strategy auto positions. Start Auto-Trade or Step +1 Bar to evaluate VAH retest triggers.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {openStrategyAutoTrades.map((t) => {
                    const mark = getMarkForTrade(
                      t,
                      autoModeType === 'REPLAY_SESSION' ? replayBarIdx : undefined
                    );
                    const pnl =
                      t.side === 'SELL'
                        ? (t.entryPrice - mark) * t.quantity
                        : (mark - t.entryPrice) * t.quantity;
                    return (
                      <div
                        key={t.id}
                        className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 text-xs font-mono space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {t.contractSymbol} ({t.quantity} qty)
                          </span>
                          <span
                            className={
                              pnl >= 0
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : 'text-rose-600 dark:text-rose-400 font-semibold'
                            }
                          >
                            {pnl >= 0 ? '+' : ''}₹{Math.round(pnl).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="flex flex-wrap justify-between text-[11px] text-slate-500">
                          <span>Entry ₹{t.entryPrice.toFixed(1)}</span>
                          <span>Mark ₹{mark.toFixed(1)}</span>
                          <span className="text-amber-600 dark:text-amber-400">
                            POC SL ₹{t.stopLoss.toFixed(1)}
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            2:1 TP ₹{t.targetPrice.toFixed(1)}
                          </span>
                        </div>
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              void closePaperTrade(t, mark, `Manual Strategy Exit @ ₹${mark.toFixed(2)}`)
                            }
                            className="text-[11px] px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            Close @ ₹{mark.toFixed(1)}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Autonomous Execution Log ({autoEngineLogs.length})
                </h3>
                {autoEngineLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={clearAutoEngineLogs}
                    className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    Clear Logs
                  </button>
                )}
              </div>
              <div className="max-h-64 overflow-y-auto space-y-2 text-[11px] font-mono">
                {autoEngineLogs.length === 0 ? (
                  <p className="text-slate-500 font-sans py-4">
                    No autonomous events recorded yet.
                  </p>
                ) : (
                  autoEngineLogs.slice(0, 30).map((log) => (
                    <div
                      key={log.id}
                      className="border border-slate-100 dark:border-slate-800 rounded-md p-2 space-y-0.5"
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`font-semibold ${
                            log.action === 'ENTRY'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : log.action === 'EXIT_TARGET' || log.action === 'EXIT_SIGNAL'
                              ? 'text-sky-600 dark:text-sky-400'
                              : log.action === 'EXIT_SL' || log.action === 'CIRCUIT_BREAKER'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          [{log.action}] {log.instrument} · {log.barTimestamp}
                        </span>
                        <span className="text-slate-400">{log.timestamp}</span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-300 font-sans">
                        {log.message}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Closed Strategy Auto Trades */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Closed Strategy Auto-Trades ({closedStrategyAutoTrades.length})
              </h3>
              <span className="text-[11px] text-slate-500 font-mono">
                Win Rate: {strategyAutoStats.winRatePct.toFixed(1)}%
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  <tr>
                    <th className="text-left px-3 py-2">Contract</th>
                    <th className="text-right px-3 py-2">Qty</th>
                    <th className="text-right px-3 py-2">Entry</th>
                    <th className="text-right px-3 py-2">SL / TP</th>
                    <th className="text-right px-3 py-2">Exit</th>
                    <th className="text-right px-3 py-2">Net P&amp;L</th>
                    <th className="text-left px-3 py-2">Notes</th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {closedStrategyAutoTrades.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-5 text-center text-slate-500 font-sans">
                        Closed High-Low auto-trades will appear here.
                      </td>
                    </tr>
                  ) : (
                    closedStrategyAutoTrades.map((t) => (
                      <tr key={t.id}>
                        <td className="px-3 py-2 font-semibold">{t.contractSymbol}</td>
                        <td className="px-3 py-2 text-right">{t.quantity}</td>
                        <td className="px-3 py-2 text-right">₹{t.entryPrice.toFixed(1)}</td>
                        <td className="px-3 py-2 text-right text-slate-500">
                          {t.stopLoss.toFixed(1)} / {t.targetPrice.toFixed(1)}
                        </td>
                        <td className="px-3 py-2 text-right">₹{t.exitPrice.toFixed(1)}</td>
                        <td
                          className={`px-3 py-2 text-right font-semibold ${
                            t.netPnl >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {t.netPnl >= 0 ? '+' : ''}₹{Math.round(t.netPnl).toLocaleString('en-IN')}
                        </td>
                        <td className="px-3 py-2 font-sans text-slate-600 dark:text-slate-300 max-w-xs truncate">
                          {t.notes}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => void removePaperTrade(t.id)}
                            className="text-[11px] text-rose-500 hover:underline"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
