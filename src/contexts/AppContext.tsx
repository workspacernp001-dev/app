import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  createAuditRunDoc,
  createDecisionLogDoc,
  createHistoricalSnapshotDoc,
  createNotificationDoc,
  createPaperTradeDoc,
  deleteNotificationDoc,
  deletePaperTradeDoc,
  ensureAutoTradeConfigOnce,
  ensureUserWorkspace,
  initializeStrategyAccountsOnce,
  markNotificationReadDoc,
  signInWithGooglePopup,
  signOutUser,
  subscribeAuditRuns,
  subscribeAutoTradeConfig,
  subscribeDecisionLogs,
  subscribeHistoricalSnapshots,
  subscribeNotifications,
  subscribePaperTrades,
  subscribeStrategyAccounts,
  subscribeUserWorkspace,
  testFirestoreConnection,
  updateAutoTradeConfigDoc,
  updateDecisionLogDoc,
  updatePaperTradeDoc,
  updateStrategyAccountDoc,
  updateUserWorkspacePreferences,
} from '../lib/firebase';
import { runIndependentSystemAudit, type AuditExecutionReport } from '../lib/auditEngine';
import { validatePaperTradeExecution } from '../lib/tradeSafetyGate';
import {
  PRIMARY_EIGHT_STRATEGIES,
  buildIndividualStrategyRecommendation,
} from '../lib/strategyEngine';
import {
  DEMO_EXPIRIES,
  DEMO_INDIA_VIX,
  DEMO_SPOT_ANCHORS,
  LOT_SIZES,
  getDemoCandles,
  getDemoFuturesContracts,
  getDemoOptionChain,
} from '../lib/demoMarketData';
import { calculateSimulatedCharges } from '../lib/quantEngine';
import { getNseSessionStatus } from '../lib/marketCalendar';
import type {
  AngelBrokerStatus,
  AngelChainBundle,
  AngelFiveYearBacktestBundle,
  AngelStreamStatus,
  AngelValidationReport,
  AuditRun,
  AutoEngineLog,
  AutoTradeSystemConfig,
  Candle,
  CouncilDeliberation,
  DataClassification,
  DataProvenance,
  DecisionLog,
  FiiDiiBundle,
  FuturesContract,
  GrowwChainBundle,
  GrowwChartBundle,
  HistoricalAvailabilityDiscoveryBundle,
  HistoricalIntraday5mBundle,
  HistoricalSnapshot,
  InstrumentSymbol,
  ModuleId,
  NewsMacroBundle,
  NotificationCategory,
  NotificationSeverity,
  NseLiveCmBundle,
  NseMcpBundle,
  OptionChainRow,
  PaperTrade,
  PersistentNotification,
  SafetyGateResult,
  StrategyCapitalAccount,
  ThemeMode,
  Timeframe,
  UserWorkspace,
  YahooIntradayBundle,
} from '../types/domain';

export type AutoTradeLiveStatus =
  | 'WAITING_AUTH'
  | 'WAITING_BROKER'
  | 'WAITING_LIVE_MARKET'
  | 'RUNNING_LIVE'
  | 'AI_COUNCIL_PENDING_PHASE'
  | 'PAUSED';

interface ServerHealthStatus {
  checked: boolean;
  geminiConfigured: boolean;
  geminiModel: string;
  nseFeedStatus: string;
  googleDriveStatus: string;
}

interface AppContextValue {
  activeModule: ModuleId;
  setActiveModule: (mod: ModuleId) => void;
  instrument: InstrumentSymbol;
  setInstrument: (inst: InstrumentSymbol) => void;
  timeframe: Timeframe;
  setTimeframe: (tf: Timeframe) => void;
  theme: ThemeMode;
  toggleTheme: () => void;
  selectedOptionStrike: number | null;
  setSelectedOptionStrike: (strike: number | null) => void;
  selectedOptionType: 'CE' | 'PE';
  setSelectedOptionType: (type: 'CE' | 'PE') => void;
  selectedExpiry: string;
  setSelectedExpiry: (exp: string) => void;

  // Auth & Cloud Persistence
  user: User | null;
  authLoading: boolean;
  firestoreReachable: boolean;
  workspace: UserWorkspace;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  updatePreferences: (updates: Partial<UserWorkspace>) => Promise<void>;

  // Server health & NSE MCPs (Bhavcopy EOD + Live Cash Market)
  serverHealth: ServerHealthStatus;
  refreshServerHealth: () => Promise<void>;
  nseMcpData: NseMcpBundle | null;
  nseMcpLoading: boolean;
  nseMcpError: string | null;
  refreshNseMcpData: (force?: boolean) => Promise<void>;
  nseCmmktData: NseLiveCmBundle | null;
  nseCmmktLoading: boolean;
  nseCmmktError: string | null;
  refreshNseCmmktData: (force?: boolean) => Promise<void>;
  newsMacroData: NewsMacroBundle | null;
  newsMacroLoading: boolean;
  refreshNewsMacro: (force?: boolean) => Promise<void>;
  fiiDiiData: FiiDiiBundle | null;
  fiiDiiLoading: boolean;
  refreshFiiDii: (force?: boolean) => Promise<void>;
  yahooIntradayData: YahooIntradayBundle | null;
  yahooIntradayLoading: boolean;
  yahooIntradayError: string | null;
  refreshYahooIntraday: (force?: boolean) => Promise<void>;
  growwChartData: GrowwChartBundle | null;
  growwChartLoading: boolean;
  growwChartError: string | null;
  refreshGrowwChart: (force?: boolean, targetInst?: InstrumentSymbol, targetTf?: Timeframe) => Promise<void>;
  autoRefreshCharts: boolean;
  setAutoRefreshCharts: (enabled: boolean) => void;
  lastChartUpdatedAt: string | null;
  refreshActiveChartsNow: () => Promise<void>;
  growwChainData: GrowwChainBundle | null;
  growwChainLoading: boolean;
  growwChainError: string | null;
  refreshGrowwChain: (forceExpiry?: string, instOverride?: InstrumentSymbol, forceRefresh?: boolean) => Promise<void>;
  angelStatus: AngelBrokerStatus;
  angelStreamStatus: AngelStreamStatus | null;
  angelValidationReport: AngelValidationReport | null;
  angelChainData: AngelChainBundle | null;
  angelLoading: boolean;
  angelError: string | null;
  angelAuthUrl: string | null;
  refreshAngelStatus: (tokenOverride?: string | null) => Promise<void>;
  refreshAngelToken: () => Promise<boolean>;
  runAngelValidation: () => Promise<AngelValidationReport | null>;
  connectAngelOAuth: () => Promise<void>;
  connectAngelTotp: () => Promise<void>;
  disconnectAngel: () => Promise<void>;
  refreshAngelChain: (forceExpiry?: string, instOverride?: InstrumentSymbol) => Promise<void>;
  fetchAngelContractCandles: (
    symboltoken: string,
    exchange: 'NFO' | 'NSE',
    tf: Timeframe
  ) => Promise<Candle[] | null>;
  fetchAngelFiveYearBacktestData: () => Promise<AngelFiveYearBacktestBundle>;
  fetchHistoricalFiveYearData: (preferAngel?: boolean) => Promise<AngelFiveYearBacktestBundle>;
  fetchHistoricalIntraday5mData: (force?: boolean) => Promise<HistoricalIntraday5mBundle>;
  angelAvailabilityBundle: HistoricalAvailabilityDiscoveryBundle | null;
  angelAvailabilityLoading: boolean;
  fetchAngelDataAvailability: () => Promise<HistoricalAvailabilityDiscoveryBundle>;
  fetchAngelHistoricalRange: (params: {
    instrument: InstrumentSymbol;
    timeframe: Timeframe;
    symboltoken?: string;
    exchange?: 'NSE' | 'NFO';
    from?: string;
    to?: string;
  }) => Promise<Candle[]>;
  historicalFiveYearBundle: AngelFiveYearBacktestBundle | null;
  historicalIntraday5mBundle: HistoricalIntraday5mBundle | null;
  getActiveFutures: (inst: InstrumentSymbol) => {
    contracts: FuturesContract[];
    isLive: boolean;
    sourceLabel: string;
    classification: DataClassification;
    provenance: DataProvenance;
  };
  getActiveOptionChain: (inst: InstrumentSymbol, expiryOverride?: string) => {
    rows: OptionChainRow[];
    expiries: Array<{ label: string; dte: number }>;
    activeExpiry: string;
    dte: number;
    lotSize: number;
    isLive: boolean;
    sourceLabel: string;
    greeksSource: string;
    fetchedAt?: string;
    classification: DataClassification;
    provenance: DataProvenance;
  };
  getActiveCandles: (inst: InstrumentSymbol, tf: Timeframe, count?: number) => {
    candles: Candle[];
    isOfficialEod: boolean;
    sourceLabel: string;
    classification: DataClassification;
    provenance: DataProvenance;
  };
  getActiveSpotAnchor: (inst: InstrumentSymbol) => {
    price: number;
    isOfficialEod: boolean;
    isLiveCm?: boolean;
    asOfDate?: string;
    pointsChange?: number;
    pctChange?: number;
    pe?: number;
    pb?: number;
  };
  getActiveVix: () => {
    value: number;
    changePct: number;
    isOfficialEod: boolean;
    isLiveCm?: boolean;
    asOfDate?: string;
  };

  // Paper Trades & Centralized Safety Gate
  paperTrades: PaperTrade[];
  lastSafetyGateResult: SafetyGateResult | null;
  evaluateTradeSafetyGate: (
    input: {
      instrument: InstrumentSymbol;
      contractSymbol: string;
      segment: 'INDEX' | 'FUTURES' | 'OPTION';
      optionType: 'CE' | 'PE' | 'NONE';
      strike: number;
      expiry: string;
      side: 'BUY' | 'SELL';
      quantity: number;
      lotSize: number;
      entryPrice: number;
      stopLoss: number;
      targetPrice: number;
      strategyTag: string;
      strategyId?: string;
      notes: string;
      isDemoData: boolean;
      allowDemoReplay?: boolean;
    },
    mode: 'manual' | 'auto'
  ) => SafetyGateResult;
  addManualTrade: (input: {
    instrument: InstrumentSymbol;
    contractSymbol: string;
    segment: 'INDEX' | 'FUTURES' | 'OPTION';
    optionType: 'CE' | 'PE' | 'NONE';
    strike: number;
    expiry: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    lotSize: number;
    entryPrice: number;
    stopLoss: number;
    targetPrice: number;
    strategyTag: string;
    strategyId?: string;
    aiCouncilRecommendation?: string | null;
    dataSource?: string;
    exchangeTimestamp?: string | null;
    signalGeneratedAt?: string | null;
    recommendationAt?: string | null;
    validationAt?: string | null;
    entryExecutedAt?: string | null;
    slippageApplied?: number | null;
    notes: string;
    isDemoData: boolean;
    allowDemoReplay?: boolean;
  }) => Promise<PaperTrade>;
  addAutoTrade: (input: {
    instrument: InstrumentSymbol;
    contractSymbol: string;
    segment: 'INDEX' | 'FUTURES' | 'OPTION';
    optionType: 'CE' | 'PE' | 'NONE';
    strike: number;
    expiry: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    lotSize: number;
    entryPrice: number;
    stopLoss: number;
    targetPrice: number;
    strategyTag: string;
    strategyId?: string;
    aiCouncilRecommendation?: string | null;
    dataSource?: string;
    exchangeTimestamp?: string | null;
    signalGeneratedAt?: string | null;
    recommendationAt?: string | null;
    validationAt?: string | null;
    entryExecutedAt?: string | null;
    slippageApplied?: number | null;
    notes: string;
    isDemoData: boolean;
    allowDemoReplay?: boolean;
  }) => Promise<PaperTrade>;
  strategyAccounts: StrategyCapitalAccount[];
  autoTradeConfig: AutoTradeSystemConfig;
  autoTradeLiveStatus: AutoTradeLiveStatus;
  updateAutoTradeConfig: (updates: Partial<AutoTradeSystemConfig>) => Promise<void>;
  initializeAutoCapitalAccounts: () => Promise<void>;
  autoEngineLogs: AutoEngineLog[];
  appendAutoEngineLog: (entry: Omit<AutoEngineLog, 'id' | 'timestamp'>) => void;
  clearAutoEngineLogs: () => void;
  partialExitTrade: (trade: PaperTrade, exitQty: number, exitPrice: number) => Promise<void>;
  closePaperTrade: (trade: PaperTrade, exitPrice: number, notes?: string, exitReason?: string) => Promise<void>;
  updateTradeLevels: (tradeId: string, stopLoss: number, targetPrice: number, notes: string) => Promise<void>;
  removePaperTrade: (tradeId: string) => Promise<void>;

  // Persistent Notifications
  notifications: PersistentNotification[];
  unreadNotificationCount: number;
  pushNotification: (entry: {
    title: string;
    message: string;
    category: NotificationCategory;
    severity: NotificationSeverity;
    dedupeKey?: string;
  }) => Promise<void>;
  markNotificationRead: (notificationId: string, read?: boolean) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (notificationId: string) => Promise<void>;

  // AI Council & Learning Decision Logs
  latestDeliberation: CouncilDeliberation | null;
  setLatestDeliberation: (d: CouncilDeliberation | null) => void;
  decisionLogs: DecisionLog[];
  saveDecisionLog: (entry: Omit<DecisionLog, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateDecisionLog: (
    decisionId: string,
    updates: Partial<Pick<DecisionLog, 'wasTraded' | 'linkedTradeId' | 'outcomeStatus' | 'lessonsNote'>>
  ) => Promise<void>;

  // System Audit
  liveAuditReport: AuditExecutionReport;
  auditHistory: AuditRun[];
  runAndSaveAudit: () => Promise<AuditExecutionReport>;

  // Historical Snapshots
  historicalSnapshots: HistoricalSnapshot[];
  saveSnapshotMetadata: (snap: Omit<HistoricalSnapshot, 'id' | 'ownerId' | 'createdAt'>) => Promise<void>;

  // Persistence notice
  cloudError: string | null;
  clearCloudError: () => void;
}

const DEFAULT_WORKSPACE: UserWorkspace = {
  uid: 'local-session',
  email: '',
  displayName: 'Local Research Session',
  theme: 'light',
  defaultInstrument: 'NIFTY',
  defaultTimeframe: '15m',
  maxDailyPaperLoss: 25000,
  maxOpenLots: 10,
};

const DEFAULT_AUTO_TRADE_CONFIG: AutoTradeSystemConfig = {
  ownerId: 'local-session',
  authorityMode: 'INDEPENDENT_STRATEGY',
  selectedStrategyId: 'ALL',
  instrumentScope: 'BOTH',
  lotsPerTrade: 1,
  maxConcurrentLotsPerStrategy: 2,
  autoStartEnabled: true,
  capitalInitializedOnce: false,
  initializedAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
};

const LOCAL_NOTIF_KEY = 'indideriv_notifications_v1';

const AppContext = createContext<AppContextValue | null>(null);

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

function buildClientProvenance(params: {
  source: string;
  exchange: 'NSE' | 'NFO' | 'SYNTHETIC';
  instrument: InstrumentSymbol;
  fetchedAt?: string;
  hasExchangeTimestamp?: boolean;
  isSimulated?: boolean;
  missingFields?: string[];
  note?: string;
}): DataProvenance {
  const now = Date.now();
  const fetchedMs = params.fetchedAt ? new Date(params.fetchedAt).getTime() : now;
  const ageMs = Number.isFinite(fetchedMs) ? Math.max(0, now - fetchedMs) : 0;
  const session = getNseSessionStatus(now);
  const isMarketOpen = session.isOpen;
  const isStale = isMarketOpen ? ageMs > 120_000 : false;
  const missingFields = params.missingFields ?? [];
  const hasTimestamp = Boolean(params.hasExchangeTimestamp);
  const classification: DataClassification = params.isSimulated
    ? 'SIMULATED_DATA'
    : isMarketOpen && hasTimestamp && !isStale
    ? 'LIVE_MARKET_DATA'
    : 'HISTORICAL_MARKET_DATA';

  return {
    classification,
    source: params.source,
    exchange: params.exchange,
    instrument: params.instrument,
    timestamp: params.fetchedAt || new Date(now).toISOString(),
    fetchedAt: params.fetchedAt || new Date(now).toISOString(),
    ageMs,
    isMarketOpen,
    isStale,
    hasExchangeTimestamp: hasTimestamp,
    holidayName: session.holidayName,
    validationStatus: params.isSimulated
      ? 'SIMULATED'
      : isStale
      ? 'STALE'
      : missingFields.length > 0
      ? 'PARTIAL'
      : 'VALID',
    missingFields,
    note: params.note,
  };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [instrument, setInstrument] = useState<InstrumentSymbol>('NIFTY');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('indideriv_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [selectedOptionStrike, setSelectedOptionStrike] = useState<number | null>(null);
  const [selectedOptionType, setSelectedOptionType] = useState<'CE' | 'PE'>('CE');
  const [selectedExpiry, setSelectedExpiry] = useState<string>('');

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [firestoreReachable, setFirestoreReachable] = useState(false);
  const [workspace, setWorkspace] = useState<UserWorkspace>(DEFAULT_WORKSPACE);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [paperTrades, setPaperTrades] = useState<PaperTrade[]>([]);
  const [strategyAccounts, setStrategyAccounts] = useState<StrategyCapitalAccount[]>([]);
  const [autoTradeConfig, setAutoTradeConfig] = useState<AutoTradeSystemConfig>(DEFAULT_AUTO_TRADE_CONFIG);
  const autoInitTriggeredRef = useRef<string | null>(null);
  const autoTradeTickBusyRef = useRef(false);
  const [decisionLogs, setDecisionLogs] = useState<DecisionLog[]>([]);
  const [auditHistory, setAuditHistory] = useState<AuditRun[]>([]);
  const [historicalSnapshots, setHistoricalSnapshots] = useState<HistoricalSnapshot[]>([]);
  const [latestDeliberation, setLatestDeliberation] = useState<CouncilDeliberation | null>(null);

  const [serverHealth, setServerHealth] = useState<ServerHealthStatus>({
    checked: false,
    geminiConfigured: false,
    geminiModel: 'gemini-4-hydrogen',
    nseFeedStatus: 'not_configured',
    googleDriveStatus: 'not_configured',
  });

  const [nseMcpData, setNseMcpData] = useState<NseMcpBundle | null>(null);
  const [nseMcpLoading, setNseMcpLoading] = useState(false);
  const [nseMcpError, setNseMcpError] = useState<string | null>(null);

  const [nseCmmktData, setNseCmmktData] = useState<NseLiveCmBundle | null>(null);
  const [nseCmmktLoading, setNseCmmktLoading] = useState(false);
  const [nseCmmktError, setNseCmmktError] = useState<string | null>(null);
  const [newsMacroData, setNewsMacroData] = useState<NewsMacroBundle | null>(null);
  const [newsMacroLoading, setNewsMacroLoading] = useState(false);
  const [fiiDiiData, setFiiDiiData] = useState<FiiDiiBundle | null>(null);
  const [fiiDiiLoading, setFiiDiiLoading] = useState(false);
  const [yahooIntradayMap, setYahooIntradayMap] = useState<Record<string, YahooIntradayBundle>>({});
  const [yahooIntradayLoading, setYahooIntradayLoading] = useState(false);
  const [yahooIntradayError, setYahooIntradayError] = useState<string | null>(null);

  const [growwChartMap, setGrowwChartMap] = useState<Record<string, GrowwChartBundle>>({});
  const [growwChartLoading, setGrowwChartLoading] = useState(false);
  const [growwChartError, setGrowwChartError] = useState<string | null>(null);
  const [autoRefreshCharts, setAutoRefreshCharts] = useState(true);
  const [lastChartUpdatedAt, setLastChartUpdatedAt] = useState<string | null>(null);
  const [growwChainMap, setGrowwChainMap] = useState<Record<string, GrowwChainBundle>>({});
  const [growwChainLoading, setGrowwChainLoading] = useState(false);
  const [growwChainError, setGrowwChainError] = useState<string | null>(null);

  const [angelSessionToken, setAngelSessionToken] = useState<string | null>(null);
  const [angelStatus, setAngelStatus] = useState<AngelBrokerStatus>({
    broker: 'Angel One SmartAPI',
    apiKeyConfigured: false,
    totpSecretsConfigured: false,
    connected: false,
    clientCodeMasked: null,
    clientName: null,
    connectedAt: null,
    callbackUrl: '/api/broker/angel/callback',
  });
  const [angelChainMap, setAngelChainMap] = useState<Record<string, AngelChainBundle>>({});
  const [angelValidationReport, setAngelValidationReport] = useState<AngelValidationReport | null>(null);
  const [angelLoading, setAngelLoading] = useState(false);
  const [angelError, setAngelError] = useState<string | null>(null);
  const [angelAuthUrl, setAngelAuthUrl] = useState<string | null>(null);
  const angelPollTimerRef = useRef<number | null>(null);
  const [historicalFiveYearBundle, setHistoricalFiveYearBundle] =
    useState<AngelFiveYearBacktestBundle | null>(null);
  const [historicalIntraday5mBundle, setHistoricalIntraday5mBundle] =
    useState<HistoricalIntraday5mBundle | null>(null);
  const [angelAvailabilityBundle, setAngelAvailabilityBundle] =
    useState<HistoricalAvailabilityDiscoveryBundle | null>(null);
  const [angelAvailabilityLoading, setAngelAvailabilityLoading] = useState(false);

  const [autoEngineLogs, setAutoEngineLogs] = useState<AutoEngineLog[]>([]);
  const [lastSafetyGateResult, setLastSafetyGateResult] = useState<SafetyGateResult | null>(null);
  const [notifications, setNotifications] = useState<PersistentNotification[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_NOTIF_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore corrupt local storage
    }
    return [];
  });
  const notifDedupeRef = useRef<Map<string, number>>(new Map());

  const stopAngelPolling = () => {
    if (angelPollTimerRef.current !== null) {
      window.clearInterval(angelPollTimerRef.current);
      angelPollTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!user) {
      try {
        localStorage.setItem(LOCAL_NOTIF_KEY, JSON.stringify(notifications.slice(0, 60)));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [notifications, user]);

  const pushNotification: AppContextValue['pushNotification'] = async (entry) => {
    const key = entry.dedupeKey || `${entry.category}:${entry.title}`;
    const nowMs = Date.now();
    const prevMs = notifDedupeRef.current.get(key) ?? 0;
    if (nowMs - prevMs < 60_000) return;
    notifDedupeRef.current.set(key, nowMs);

    const nowIso = new Date(nowMs).toISOString();
    const notif: PersistentNotification = {
      id: makeId('ntf'),
      ownerId: user ? user.uid : 'local-session',
      title: entry.title.slice(0, 120),
      message: entry.message.slice(0, 600),
      category: entry.category,
      severity: entry.severity,
      read: false,
      dedupeKey: key.slice(0, 128),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (user) {
      try {
        await createNotificationDoc(user.uid, notif);
      } catch (e) {
        setNotifications((prev) => [notif, ...prev].slice(0, 60));
        setCloudError((e as Error).message);
      }
    } else {
      setNotifications((prev) => [notif, ...prev].slice(0, 60));
    }
  };

  const markNotificationRead: AppContextValue['markNotificationRead'] = async (id, read = true) => {
    if (user) {
      await markNotificationReadDoc(user.uid, id, read);
    } else {
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read, updatedAt: new Date().toISOString() } : n))
      );
    }
  };

  const markAllNotificationsRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    if (user) {
      await Promise.allSettled(unread.map((n) => markNotificationReadDoc(user.uid, n.id, true)));
    } else {
      const nowIso = new Date().toISOString();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true, updatedAt: nowIso })));
    }
  };

  const deleteNotification: AppContextValue['deleteNotification'] = async (id) => {
    if (user) {
      await deleteNotificationDoc(user.uid, id);
    } else {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    }
  };

  // Sync Tailwind .dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('indideriv_theme', theme);
  }, [theme]);

  // Reset expiry label & strike when switching index (prefer active Groww/Angel expiry)
  useEffect(() => {
    const nextExp =
      (angelSessionToken ? angelChainMap[instrument]?.activeExpiry : undefined) ||
      growwChainMap[`${instrument}_default`]?.activeExpiry ||
      '';
    setSelectedExpiry(nextExp);
    setSelectedOptionStrike(null);
  }, [instrument]);

  const refreshServerHealth = async () => {
    try {
      const res = await fetch('/api/health');
      if (!res.ok) return;
      const data = await res.json();
      setServerHealth({
        checked: true,
        geminiConfigured: Boolean(data?.services?.geminiCouncil?.configured),
        geminiModel: data?.services?.geminiCouncil?.model || 'gemini-4-hydrogen',
        nseFeedStatus: data?.services?.nseIntradayDerivativesFeed?.status || 'unavailable',
        googleDriveStatus: data?.services?.googleDrive?.status || 'not_configured',
      });
    } catch {
      setServerHealth((prev) => ({ ...prev, checked: true }));
    }
  };

  const refreshNseMcpData = async (force = false) => {
    setNseMcpLoading(true);
    setNseMcpError(null);
    try {
      const res = await fetch(`/api/market-data/nse-bhavcopy${force ? '?refresh=true' : ''}`);
      const data = await res.json();
      if (!res.ok || !data.connected) {
        throw new Error(data?.error || `NSE MCP HTTP ${res.status}`);
      }
      setNseMcpData(data as NseMcpBundle);
    } catch (err) {
      setNseMcpError(err instanceof Error ? err.message : 'Failed to load NSE Bhavcopy MCP data.');
    } finally {
      setNseMcpLoading(false);
    }
  };

  const refreshNseCmmktData = async (force = false) => {
    setNseCmmktLoading(true);
    setNseCmmktError(null);
    try {
      const res = await fetch(`/api/market-data/nse-cmmkt${force ? '?refresh=true' : ''}`);
      const data = await res.json();
      if (!res.ok || !data.connected) {
        throw new Error(data?.error || `NSE Live CM MCP HTTP ${res.status}`);
      }
      setNseCmmktData(data as NseLiveCmBundle);
    } catch (err) {
      setNseCmmktError(err instanceof Error ? err.message : 'Failed to load NSE Live CM MCP data.');
    } finally {
      setNseCmmktLoading(false);
    }
  };

  const refreshNewsMacro = async (force = false) => {
    setNewsMacroLoading(true);
    try {
      const res = await fetch(`/api/market-data/news-macro${force ? '?refresh=true' : ''}`);
      const data = await res.json();
      setNewsMacroData(data as NewsMacroBundle);
    } catch {
      // Keep previous or null state cleanly
    } finally {
      setNewsMacroLoading(false);
    }
  };

  const refreshFiiDii = async (force = false) => {
    setFiiDiiLoading(true);
    try {
      const res = await fetch(`/api/market-data/fii-dii${force ? '?refresh=true' : ''}`);
      const data = await res.json();
      setFiiDiiData(data as FiiDiiBundle);
    } catch {
      // Keep previous or null state cleanly
    } finally {
      setFiiDiiLoading(false);
    }
  };

  const refreshYahooIntraday = async (force = false, targetInst = instrument, targetTf = timeframe) => {
    if (targetTf === '1d') return;
    const key = `${targetInst}_${targetTf}`;
    setYahooIntradayLoading(true);
    setYahooIntradayError(null);
    try {
      const res = await fetch(
        `/api/market-data/yahoo-intraday?instrument=${targetInst}&timeframe=${targetTf}${force ? '&refresh=true' : ''}`
      );
      const data = await res.json();
      if (!res.ok || !data.connected) {
        throw new Error(data?.error || `Yahoo Intraday HTTP ${res.status}`);
      }
      setYahooIntradayMap((prev) => ({ ...prev, [key]: data as YahooIntradayBundle }));
    } catch (err) {
      setYahooIntradayError(err instanceof Error ? err.message : 'Failed to load backup intraday index data.');
    } finally {
      setYahooIntradayLoading(false);
    }
  };

  const refreshGrowwChart = async (
    force = false,
    targetInst: InstrumentSymbol = instrument,
    targetTf: Timeframe = timeframe
  ) => {
    const key = `${targetInst}_${targetTf}`;
    setGrowwChartLoading(true);
    setGrowwChartError(null);
    try {
      const res = await fetch(
        `/api/market-data/groww-candles?instrument=${targetInst}&timeframe=${targetTf}${
          force ? '&refresh=true' : ''
        }`
      );
      const data = await res.json();
      if (!res.ok || !data.connected) {
        throw new Error(data?.error || `Groww Chart HTTP ${res.status}`);
      }
      setGrowwChartMap((prev) => ({ ...prev, [key]: data as GrowwChartBundle }));
      setLastChartUpdatedAt(data.fetchedAt || new Date().toISOString());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load Groww NSE chart data.';
      setGrowwChartError(msg);
      if (targetTf !== '1d') {
        void refreshYahooIntraday(force, targetInst, targetTf);
      }
    } finally {
      setGrowwChartLoading(false);
    }
  };

  const refreshActiveChartsNow = async () => {
    await Promise.allSettled([
      refreshGrowwChart(true, instrument, timeframe),
      angelSessionToken
        ? fetchAngelChainWithToken(angelSessionToken, instrument, selectedExpiry)
        : refreshGrowwChain(selectedExpiry || undefined, instrument, true),
      refreshNseCmmktData(true),
    ]);
  };

  const refreshGrowwChain = async (
    forceExpiry?: string,
    instOverride?: InstrumentSymbol,
    forceRefresh = false
  ) => {
    const targetInst = instOverride || instrument;
    setGrowwChainLoading(true);
    setGrowwChainError(null);
    try {
      const qs = new URLSearchParams({ instrument: targetInst });
      if (forceExpiry) qs.set('expiry', forceExpiry);
      if (forceRefresh) qs.set('refresh', 'true');
      const res = await fetch(`/api/market-data/groww-chain?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.connected) {
        throw new Error(data?.error || `Groww Option Chain HTTP ${res.status}`);
      }
      const bundle = data as GrowwChainBundle;
      setGrowwChainMap((prev) => {
        const next = { ...prev, [`${targetInst}_${bundle.activeExpiry}`]: bundle };
        if (!forceExpiry) {
          next[`${targetInst}_default`] = bundle;
        }
        return next;
      });
      if (targetInst === instrument) {
        setSelectedExpiry((cur) => {
          if (!cur || !bundle.expiries.some((e) => e.label === cur)) {
            return bundle.activeExpiry;
          }
          return forceExpiry ? bundle.activeExpiry : cur;
        });
      }
    } catch (err) {
      setGrowwChainError(
        err instanceof Error ? err.message : 'Failed to load Groww NSE Option Chain & Futures.'
      );
    } finally {
      setGrowwChainLoading(false);
    }
  };

  const refreshAngelStatus = async (tokenOverride?: string | null) => {
    const token = tokenOverride !== undefined ? tokenOverride : angelSessionToken;
    try {
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/broker/angel/status', { headers });
      if (!res.ok) return;
      const data = (await res.json()) as AngelBrokerStatus;
      setAngelStatus(data);
    } catch {
      // Non-fatal
    }
  };

  const refreshAngelToken = async (): Promise<boolean> => {
    if (!angelSessionToken) return false;
    setAngelLoading(true);
    try {
      const res = await fetch('/api/broker/angel/refresh', {
        method: 'POST',
        headers: { Authorization: `Bearer ${angelSessionToken}` },
      });
      const data = await res.json();
      if (!res.ok || !data.refreshed) {
        throw new Error(data?.error || `Angel token refresh HTTP ${res.status}`);
      }
      await refreshAngelStatus(angelSessionToken);
      void pushNotification({
        title: 'Angel One SmartAPI Token Refreshed',
        message: `Session refreshed (expires ${data.expiresAt || 'later today'}).`,
        category: 'DATA_FEED',
        severity: 'SUCCESS',
        dedupeKey: 'angel_token_refresh',
      });
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Angel One token refresh failed.';
      setAngelError(msg);
      void pushNotification({
        title: 'Angel One Token Refresh Failed',
        message: msg,
        category: 'DATA_FEED',
        severity: 'WARNING',
        dedupeKey: 'angel_token_refresh_err',
      });
      return false;
    } finally {
      setAngelLoading(false);
    }
  };

  const runAngelValidation = async (): Promise<AngelValidationReport | null> => {
    setAngelLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (angelSessionToken) headers.Authorization = `Bearer ${angelSessionToken}`;
      const res = await fetch('/api/broker/angel/validate', { headers });
      const report = (await res.json()) as AngelValidationReport;
      setAngelValidationReport(report);
      void pushNotification({
        title: `Angel SmartAPI Validation: ${report.overallStatus}`,
        message:
          report.errors.length > 0
            ? report.errors.join(' | ')
            : `Checked ${report.instrumentsChecked.join(', ')} spot, futures & option contracts.`,
        category: 'DATA_FEED',
        severity:
          report.overallStatus === 'PASS'
            ? 'SUCCESS'
            : report.overallStatus === 'PARTIAL'
            ? 'WARNING'
            : 'CRITICAL',
        dedupeKey: `angel_validate_${report.overallStatus}`,
      });
      return report;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Angel One validation failed.';
      setAngelError(msg);
      return null;
    } finally {
      setAngelLoading(false);
    }
  };

  const fetchAngelChainWithToken = async (
    token: string,
    targetInst: InstrumentSymbol,
    targetExpiry?: string
  ) => {
    setAngelLoading(true);
    setAngelError(null);
    try {
      const qs = new URLSearchParams({ instrument: targetInst });
      if (targetExpiry && !targetExpiry.includes(' ')) {
        qs.set('expiry', targetExpiry);
      }
      const res = await fetch(`/api/market-data/angel-chain?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || !data.connected) {
        if (res.status === 401) {
          setAngelSessionToken(null);
          setAngelChainMap({});
          void refreshAngelStatus(null);
          void pushNotification({
            title: 'Angel One Session Expired',
            message: 'SmartAPI session returned HTTP 401 and was cleared safely.',
            category: 'DATA_FEED',
            severity: 'WARNING',
            dedupeKey: 'angel_session_401',
          });
        }
        throw new Error(data?.error || `Angel One HTTP ${res.status}`);
      }
      const bundle = data as AngelChainBundle;
      setAngelChainMap((prev) => ({ ...prev, [targetInst]: bundle }));
      if (bundle.activeExpiry && targetExpiry !== bundle.activeExpiry) {
        setSelectedExpiry(bundle.activeExpiry);
      }
    } catch (err) {
      setAngelError(err instanceof Error ? err.message : 'Failed to fetch live Angel One F&O chain.');
    } finally {
      setAngelLoading(false);
    }
  };

  const refreshAngelChain = async (forceExpiry?: string, instOverride?: InstrumentSymbol) => {
    if (!angelSessionToken) return;
    await fetchAngelChainWithToken(
      angelSessionToken,
      instOverride || instrument,
      forceExpiry ?? selectedExpiry
    );
  };

  const applyAngelSession = async (token: string, instTarget: InstrumentSymbol = instrument) => {
    stopAngelPolling();
    setAngelSessionToken(token);
    setAngelAuthUrl(null);
    setAngelError(null);
    await refreshAngelStatus(token);
    await fetchAngelChainWithToken(token, instTarget);
    await refreshServerHealth();
    void pushNotification({
      title: 'Angel One SmartAPI Connected',
      message: `Live NFO session initialized for ${instTarget}.`,
      category: 'DATA_FEED',
      severity: 'SUCCESS',
      dedupeKey: 'angel_connected',
    });
  };

  const connectAngelOAuth = async () => {
    stopAngelPolling();
    setAngelError(null);
    setAngelLoading(true);
    try {
      const res = await fetch('/api/broker/angel/auth-url');
      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data?.error || 'Could not initialize Angel One login URL.');
      }

      setAngelAuthUrl(data.url);

      // IMPORTANT: Use `noopener` so Angel One's login JS redirects the popup itself
      // (`window.location.href = ...`) rather than trying to navigate `window.opener.location.href`,
      // which fails inside the AI Studio cross-origin iframe. Under `noopener`, browsers always
      // return `null` from window.open even when the popup opens successfully.
      window.open(data.url, 'angel_smartapi_oauth', 'width=540,height=720,noopener');

      const oauthState = typeof data.state === 'string' ? data.state : '';
      if (oauthState) {
        let attempts = 0;
        angelPollTimerRef.current = window.setInterval(async () => {
          attempts += 1;
          if (attempts > 150) {
            stopAngelPolling();
            return;
          }
          try {
            const pollRes = await fetch(
              `/api/broker/angel/poll?state=${encodeURIComponent(oauthState)}`
            );
            if (!pollRes.ok) return;
            const pollData = await pollRes.json();
            if (pollData?.ready && typeof pollData.sessionToken === 'string') {
              await applyAngelSession(pollData.sessionToken, instrument);
            }
          } catch {
            // Transient poll failure; keep waiting until timeout
          }
        }, 2000);
      }
    } catch (err) {
      stopAngelPolling();
      setAngelError(err instanceof Error ? err.message : 'Angel One OAuth popup failed.');
    } finally {
      setAngelLoading(false);
    }
  };

  const connectAngelTotp = async () => {
    stopAngelPolling();
    setAngelError(null);
    setAngelLoading(true);
    try {
      const res = await fetch('/api/broker/angel/login-totp', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.connected || !data.sessionToken) {
        throw new Error(data?.error || `Angel One TOTP login failed (HTTP ${res.status})`);
      }
      await applyAngelSession(data.sessionToken, instrument);
    } catch (err) {
      setAngelError(err instanceof Error ? err.message : 'Angel One TOTP login failed.');
    } finally {
      setAngelLoading(false);
    }
  };

  const disconnectAngel = async () => {
    stopAngelPolling();
    try {
      if (angelSessionToken) {
        await fetch('/api/broker/angel/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${angelSessionToken}` },
        });
      }
    } finally {
      setAngelSessionToken(null);
      setAngelAuthUrl(null);
      setAngelChainMap({});
      setAngelError(null);
      await refreshAngelStatus(null);
      await refreshServerHealth();
      void pushNotification({
        title: 'Angel One Disconnected',
        message: 'SmartAPI session terminated cleanly.',
        category: 'DATA_FEED',
        severity: 'INFO',
        dedupeKey: 'angel_disconnected',
      });
    }
  };

  const fetchAngelContractCandles: AppContextValue['fetchAngelContractCandles'] = async (
    symboltoken,
    exchange,
    tf
  ) => {
    if (!angelSessionToken) return null;
    try {
      const qs = new URLSearchParams({ symboltoken, exchange, timeframe: tf });
      const res = await fetch(`/api/market-data/angel-candles?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${angelSessionToken}` },
      });
      const data = await res.json();
      if (!res.ok || !data.connected || !Array.isArray(data.candles)) return null;
      return data.candles as Candle[];
    } catch {
      return null;
    }
  };

  const fetchAngelFiveYearBacktestData: AppContextValue['fetchAngelFiveYearBacktestData'] = async () => {
    if (!angelSessionToken) {
      throw new Error('Angel One SmartAPI is not connected. Connect Angel One first to pull 5-year historical data.');
    }
    const res = await fetch('/api/market-data/angel-5y-backtest-data', {
      headers: { Authorization: `Bearer ${angelSessionToken}` },
    });
    const data = await res.json();
    if (!res.ok || !data.connected) {
      throw new Error(data?.error || `Angel One 5-year data HTTP ${res.status}`);
    }
    const typed = data as AngelFiveYearBacktestBundle;
    setHistoricalFiveYearBundle(typed);
    return typed;
  };

  const fetchHistoricalFiveYearData: AppContextValue['fetchHistoricalFiveYearData'] = async (
    preferAngel = true
  ) => {
    if (preferAngel && angelSessionToken) {
      try {
        return await fetchAngelFiveYearBacktestData();
      } catch {
        // Fallback seamlessly to public Yahoo Finance NSE 5Y if SmartAPI returns transient chunk/rate limit error
      }
    }
    const res = await fetch('/api/market-data/historical-5y');
    const data = await res.json();
    if (!res.ok || !data.connected) {
      throw new Error(data?.error || `Historical 5Y NSE data HTTP ${res.status}`);
    }
    const typed = data as AngelFiveYearBacktestBundle;
    setHistoricalFiveYearBundle(typed);
    return typed;
  };

  const fetchHistoricalIntraday5mData: AppContextValue['fetchHistoricalIntraday5mData'] = async (
    force = false
  ) => {
    if (!force && historicalIntraday5mBundle?.connected) {
      return historicalIntraday5mBundle;
    }
    const res = await fetch(`/api/market-data/historical-intraday-5m${force ? '?refresh=true' : ''}`);
    const data = await res.json();
    if (!res.ok || !data.connected) {
      throw new Error(data?.error || `60-session 5m intraday NSE data HTTP ${res.status}`);
    }
    const typed = data as HistoricalIntraday5mBundle;
    setHistoricalIntraday5mBundle(typed);
    return typed;
  };

  const fetchAngelDataAvailability: AppContextValue['fetchAngelDataAvailability'] = async () => {
    setAngelAvailabilityLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (angelSessionToken) headers.Authorization = `Bearer ${angelSessionToken}`;
      const res = await fetch('/api/market-data/angel-availability', { headers });
      const data = (await res.json()) as HistoricalAvailabilityDiscoveryBundle;
      setAngelAvailabilityBundle(data);
      return data;
    } finally {
      setAngelAvailabilityLoading(false);
    }
  };

  const fetchAngelHistoricalRange: AppContextValue['fetchAngelHistoricalRange'] = async ({
    instrument: targetInst,
    timeframe: tf,
    symboltoken,
    exchange,
    from,
    to,
  }) => {
    if (!angelSessionToken) {
      throw new Error('Angel One SmartAPI connection is required to fetch historical range data.');
    }
    const qs = new URLSearchParams({ instrument: targetInst, timeframe: tf });
    if (symboltoken) qs.set('symboltoken', symboltoken);
    if (exchange) qs.set('exchange', exchange);
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const res = await fetch(`/api/market-data/angel-historical-range?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${angelSessionToken}` },
    });
    const data = await res.json();
    if (!res.ok || !data.connected || !Array.isArray(data.candles)) {
      throw new Error(data?.error || `Historical range fetch failed (HTTP ${res.status}).`);
    }
    return data.candles as Candle[];
  };

  useEffect(() => {
    testFirestoreConnection().then((res) => setFirestoreReachable(res.reachable));
    refreshServerHealth();
    refreshNseMcpData(false);
    refreshNseCmmktData(false);
    void refreshNewsMacro(false);
    void refreshFiiDii(false);
    void refreshGrowwChain(undefined, 'NIFTY', false);
    void refreshGrowwChain(undefined, 'BANKNIFTY', false);
    void refreshAngelStatus(null);
  }, []);

  useEffect(() => {
    return () => stopAngelPolling();
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost') && !origin.includes('127.0.0.1')) {
        return;
      }
      if (event.data?.type === 'ANGEL_AUTH_SUCCESS' && typeof event.data?.sessionToken === 'string') {
        const token = event.data.sessionToken as string;
        void applyAngelSession(token, instrument);
      }
    };
    window.addEventListener('message', onMessage);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('angel_smartapi_oauth');
        bc.onmessage = (event) => {
          if (event.data?.type === 'ANGEL_AUTH_SUCCESS' && typeof event.data?.sessionToken === 'string') {
            void applyAngelSession(event.data.sessionToken as string, instrument);
          }
        };
      } catch {
        bc = null;
      }
    }

    return () => {
      window.removeEventListener('message', onMessage);
      bc?.close();
    };
  }, [instrument]);

  useEffect(() => {
    if (angelSessionToken) {
      void fetchAngelChainWithToken(angelSessionToken, instrument, selectedExpiry);
    }
  }, [instrument, angelSessionToken]);

  useEffect(() => {
    void refreshGrowwChart(false, 'NIFTY', timeframe);
    void refreshGrowwChart(false, 'BANKNIFTY', timeframe);
  }, [instrument, timeframe]);

  useEffect(() => {
    if (!autoRefreshCharts) return;
    const intervalMs = timeframe === '1d' ? 60000 : 15000;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void refreshGrowwChart(false, instrument, timeframe);
      if (timeframe !== '1d') {
        if (angelSessionToken) {
          void fetchAngelChainWithToken(angelSessionToken, instrument, selectedExpiry);
        } else {
          void refreshGrowwChain(selectedExpiry || undefined, instrument, false);
        }
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [autoRefreshCharts, instrument, timeframe, selectedExpiry, angelSessionToken]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setUser(fbUser);
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  // Subscribe to Firestore collections when user is signed in
  useEffect(() => {
    if (!user) {
      setWorkspace(DEFAULT_WORKSPACE);
      return;
    }

    const handleSubError = (err: Error) => {
      setCloudError(err.message);
    };

    const unsubWs = subscribeUserWorkspace(
      user.uid,
      (ws) => {
        if (!ws) {
          const initial: UserWorkspace = {
            uid: user.uid,
            email: user.email || 'user@example.com',
            displayName: user.displayName || 'Researcher',
            theme,
            defaultInstrument: instrument,
            defaultTimeframe: timeframe,
            maxDailyPaperLoss: 25000,
            maxOpenLots: 10,
          };
          ensureUserWorkspace(initial).catch((e) => setCloudError((e as Error).message));
        } else {
          setWorkspace(ws);
        }
      },
      handleSubError
    );

    const unsubTrades = subscribePaperTrades(user.uid, setPaperTrades, handleSubError);
    const unsubStrategyAccounts = subscribeStrategyAccounts(user.uid, setStrategyAccounts, handleSubError);
    const unsubAutoCfg = subscribeAutoTradeConfig(
      user.uid,
      (cfg) => {
        if (cfg) setAutoTradeConfig(cfg);
      },
      handleSubError
    );
    const unsubDecisions = subscribeDecisionLogs(user.uid, setDecisionLogs, handleSubError);
    const unsubAudits = subscribeAuditRuns(user.uid, setAuditHistory, handleSubError);
    const unsubSnaps = subscribeHistoricalSnapshots(user.uid, setHistoricalSnapshots, handleSubError);
    const unsubNotifs = subscribeNotifications(user.uid, setNotifications, handleSubError);

    return () => {
      unsubWs();
      unsubTrades();
      unsubStrategyAccounts();
      unsubAutoCfg();
      unsubDecisions();
      unsubAudits();
      unsubSnaps();
      unsubNotifs();
    };
  }, [user]);

  const toggleTheme = () => {
    const next: ThemeMode = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    if (user) {
      updateUserWorkspacePreferences(user.uid, { theme: next }).catch((e) =>
        setCloudError((e as Error).message)
      );
    }
  };

  const signIn = async () => {
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Google Sign-In failed');
    }
  };

  const signOut = async () => {
    await signOutUser();
    autoInitTriggeredRef.current = null;
    setPaperTrades([]);
    setStrategyAccounts([]);
    setAutoTradeConfig(DEFAULT_AUTO_TRADE_CONFIG);
    setDecisionLogs([]);
    setAuditHistory([]);
    setHistoricalSnapshots([]);
  };

  const updatePreferences = async (updates: Partial<UserWorkspace>) => {
    const next = { ...workspace, ...updates };
    setWorkspace(next);
    if (updates.theme) setTheme(updates.theme);
    if (updates.defaultInstrument) setInstrument(updates.defaultInstrument);
    if (updates.defaultTimeframe) setTimeframe(updates.defaultTimeframe);
    if (user) {
      await updateUserWorkspacePreferences(user.uid, {
        displayName: next.displayName,
        theme: next.theme,
        defaultInstrument: next.defaultInstrument,
        defaultTimeframe: next.defaultTimeframe,
        maxDailyPaperLoss: next.maxDailyPaperLoss,
        maxOpenLots: next.maxOpenLots,
      });
    }
  };

  const getTradeSafetyContext = () => {
    const chainBundle = getActiveOptionChain(instrument);
    const chainProv = chainBundle.provenance;
    const calcFailed = liveAuditReport.checks.some(
      (c) => (c.category === 'Calculation & Formula' || c.category === 'Strategy Integrity') && c.status === 'FAIL'
    );

    const futsNifty = getActiveFutures('NIFTY').contracts;
    const futsBank = getActiveFutures('BANKNIFTY').contracts;
    const chainNifty = getActiveOptionChain('NIFTY').rows;
    const chainBank = getActiveOptionChain('BANKNIFTY').rows;
    const niftySpot = getActiveSpotAnchor('NIFTY').price;
    const bankSpot = getActiveSpotAnchor('BANKNIFTY').price;

    const openUnrealizedPnl = paperTrades
      .filter((t) => t.status === 'OPEN' || t.status === 'PARTIAL')
      .reduce((sum, t) => {
        let markPrice: number | null = null;
        if (t.segment === 'INDEX') {
          markPrice = t.instrument === 'BANKNIFTY' ? bankSpot : niftySpot;
        } else if (t.segment === 'FUTURES') {
          const list = t.instrument === 'BANKNIFTY' ? futsBank : futsNifty;
          const match = list.find((f) => f.symbol === t.contractSymbol) ?? list[0];
          markPrice = match?.futuresPrice ?? null;
        } else if (t.segment === 'OPTION') {
          const rows = t.instrument === 'BANKNIFTY' ? chainBank : chainNifty;
          const row = rows.find((r) => r.strike === t.strike);
          if (row) {
            markPrice = t.optionType === 'PE' ? row.pe.ltp : row.ce.ltp;
          }
        }
        if (markPrice === null || !Number.isFinite(markPrice) || markPrice <= 0) return sum;
        const raw =
          t.side === 'BUY'
            ? (markPrice - t.entryPrice) * t.quantity
            : (t.entryPrice - markPrice) * t.quantity;
        return sum + raw;
      }, 0);

    return {
      chainProv,
      calcFailed,
      openUnrealizedPnl: Number(openUnrealizedPnl.toFixed(2)),
    };
  };

  const evaluateTradeSafetyGate: AppContextValue['evaluateTradeSafetyGate'] = (input, mode) => {
    const { chainProv, calcFailed, openUnrealizedPnl } = getTradeSafetyContext();
    const strategyAccount =
      mode === 'auto' && input.strategyId
        ? strategyAccounts.find((a) => a.strategyId === input.strategyId)
        : undefined;
    return validatePaperTradeExecution({
      ...input,
      mode,
      strategyAccount,
      allowDemoReplay: Boolean(input.allowDemoReplay),
      provenance: chainProv,
      existingTrades: paperTrades,
      workspace,
      auditCriticalBlocked: liveAuditReport.criticalBlocked,
      auditCalculationFailed: calcFailed,
      openUnrealizedPnl,
    });
  };

  const createTradeWithMode = async (
    input: Parameters<AppContextValue['addManualTrade']>[0],
    mode: 'manual' | 'auto'
  ): Promise<PaperTrade> => {
    const { allowDemoReplay, ...tradeFields } = input;
    const explicitAck = Boolean(allowDemoReplay);
    const { chainProv, calcFailed, openUnrealizedPnl } = getTradeSafetyContext();
    const targetChain = getActiveOptionChain(tradeFields.instrument);
    const effectiveProv = targetChain.provenance ?? chainProv;
    const strategyAccount =
      mode === 'auto' && tradeFields.strategyId
        ? strategyAccounts.find((a) => a.strategyId === tradeFields.strategyId)
        : undefined;

    let gate = validatePaperTradeExecution({
      ...tradeFields,
      mode,
      strategyAccount,
      allowDemoReplay: explicitAck,
      provenance: effectiveProv,
      existingTrades: paperTrades,
      workspace,
      auditCriticalBlocked: liveAuditReport.criticalBlocked,
      auditCalculationFailed: calcFailed,
      openUnrealizedPnl,
    });

    if (gate.allowed) {
      try {
        const res = await fetch('/api/paper-trades/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...tradeFields,
            mode,
            strategyAccount,
            allowDemoReplay: explicitAck,
            provenance: effectiveProv,
            existingTrades: paperTrades,
            workspace,
            auditCriticalBlocked: liveAuditReport.criticalBlocked,
            auditCalculationFailed: calcFailed,
            openUnrealizedPnl,
          }),
        });
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as
            | { gate?: SafetyGateResult; error?: string }
            | null;
          if (payload?.gate && !payload.gate.allowed) {
            gate = payload.gate;
          } else if (res.status === 400 || res.status === 422) {
            gate = {
              allowed: false,
              blockedReasons: [payload?.error || `Server safety gate rejected order (HTTP ${res.status}).`],
              warnings: gate.warnings,
              checkedAt: new Date().toISOString(),
              rulesEvaluated: gate.rulesEvaluated,
            };
          }
        }
      } catch {
        // Offline/local fallback uses authoritative client Safety Gate already evaluated above
      }
    }

    setLastSafetyGateResult(gate);
    if (!gate.allowed) {
      const reasonStr = gate.blockedReasons.join(' | ');
      void pushNotification({
        title: `Safety Gate Blocked ${mode.toUpperCase()} Order (${tradeFields.contractSymbol})`,
        message: reasonStr,
        category: 'SAFETY_GATE',
        severity: 'CRITICAL',
        dedupeKey: `gate_block_${tradeFields.contractSymbol}_${mode}`,
      });
      throw new Error(reasonStr);
    }

    const id = makeId(mode === 'auto' ? 'apt' : 'pt');
    const now = new Date().toISOString();
    const trade: PaperTrade = {
      id,
      ownerId: user ? user.uid : 'local-session',
      mode,
      ...tradeFields,
      dataSource: tradeFields.dataSource ?? effectiveProv.source,
      exchangeTimestamp: tradeFields.exchangeTimestamp ?? effectiveProv.timestamp,
      validationAt: tradeFields.validationAt ?? gate.checkedAt,
      entryExecutedAt: tradeFields.entryExecutedAt ?? now,
      exitPrice: 0,
      partialExitsCount: 0,
      status: 'OPEN',
      grossPnl: 0,
      transactionCosts: 0,
      netPnl: 0,
      createdAt: now,
      updatedAt: now,
    };
    if (user) {
      await createPaperTradeDoc(user.uid, trade);
      if (mode === 'auto' && trade.strategyId && strategyAccount) {
        const notional = Number((trade.entryPrice * trade.quantity).toFixed(2));
        const lots = Math.max(1, Math.round(trade.quantity / Math.max(1, trade.lotSize)));
        const nextCommitted = Number((strategyAccount.committedCapital + notional).toFixed(2));
        const nextAvail = Math.max(
          0,
          Number((strategyAccount.initialCapital + strategyAccount.realizedPnl - nextCommitted).toFixed(2))
        );
        const equity = Number((strategyAccount.initialCapital + strategyAccount.realizedPnl).toFixed(2));
        const exposurePct = equity > 0 ? Number(((nextCommitted / equity) * 100).toFixed(2)) : 0;
        await updateStrategyAccountDoc(user.uid, trade.strategyId, {
          committedCapital: nextCommitted,
          availableBalance: nextAvail,
          openLots: strategyAccount.openLots + lots,
          exposurePct,
        });
      }
    } else {
      setPaperTrades((prev) => [trade, ...prev]);
    }
    void pushNotification({
      title: `${mode === 'auto' ? 'Auto' : 'Manual'} Paper Entry: ${trade.side} ${trade.contractSymbol}`,
      message: `${trade.quantity} qty @ ₹${trade.entryPrice.toFixed(2)} | SL ₹${trade.stopLoss.toFixed(
        2
      )} | Target ₹${trade.targetPrice.toFixed(2)}`,
      category: 'TRADE',
      severity: 'INFO',
      dedupeKey: `trade_entry_${trade.id}`,
    });
    return trade;
  };

  const addManualTrade: AppContextValue['addManualTrade'] = (input) => createTradeWithMode(input, 'manual');
  const addAutoTrade: AppContextValue['addAutoTrade'] = (input) => createTradeWithMode(input, 'auto');

  const appendAutoEngineLog: AppContextValue['appendAutoEngineLog'] = (entry) => {
    const row: AutoEngineLog = {
      id: makeId('alog'),
      timestamp: new Date().toLocaleTimeString('en-IN', { hour12: false }),
      ...entry,
    };
    setAutoEngineLogs((prev) => [row, ...prev].slice(0, 60));
  };

  const clearAutoEngineLogs = () => setAutoEngineLogs([]);

  const partialExitTrade: AppContextValue['partialExitTrade'] = async (trade, exitQty, exitPrice) => {
    if (trade.status === 'CLOSED' || exitQty <= 0 || exitQty >= trade.quantity) return;
    const rawPnl =
      trade.side === 'BUY'
        ? (exitPrice - trade.entryPrice) * exitQty
        : (trade.entryPrice - exitPrice) * exitQty;
    const partialCost = calculateSimulatedCharges({
      segment: trade.segment,
      side: trade.side,
      entryPrice: trade.entryPrice,
      exitPrice,
      quantity: exitQty,
      tradeDate: new Date().toISOString(),
    });
    const remainingQty = trade.quantity - exitQty;
    const grossPnl = Number((trade.grossPnl + rawPnl).toFixed(2));
    const transactionCosts = Number((trade.transactionCosts + partialCost).toFixed(2));
    const netPnl = Number((grossPnl - transactionCosts).toFixed(2));
    const partialExitsCount = trade.partialExitsCount + 1;

    if (user) {
      await updatePaperTradeDoc(user.uid, trade.id, {
        quantity: remainingQty,
        exitPrice,
        partialExitsCount,
        status: 'PARTIAL',
        grossPnl,
        transactionCosts,
        netPnl,
      });
    } else {
      setPaperTrades((prev) =>
        prev.map((t) =>
          t.id === trade.id
            ? {
                ...t,
                quantity: remainingQty,
                exitPrice,
                partialExitsCount,
                status: 'PARTIAL',
                grossPnl,
                transactionCosts,
                netPnl,
                updatedAt: new Date().toISOString(),
              }
            : t
        )
      );
    }
  };

  const closePaperTrade: AppContextValue['closePaperTrade'] = async (
    trade,
    exitPrice,
    notes,
    exitReason
  ) => {
    if (trade.status === 'CLOSED') return;
    const legGross =
      trade.side === 'BUY'
        ? (exitPrice - trade.entryPrice) * trade.quantity
        : (trade.entryPrice - exitPrice) * trade.quantity;
    const legCost = calculateSimulatedCharges({
      segment: trade.segment,
      side: trade.side,
      entryPrice: trade.entryPrice,
      exitPrice,
      quantity: trade.quantity,
      tradeDate: new Date().toISOString(),
    });
    const grossPnl = Number((trade.grossPnl + legGross).toFixed(2));
    const transactionCosts = Number((trade.transactionCosts + legCost).toFixed(2));
    const netPnl = Number((grossPnl - transactionCosts).toFixed(2));
    const nextNotes = notes !== undefined ? notes : trade.notes;
    const exitExecutedAt = new Date().toISOString();
    const entryStartMs = Date.parse(trade.entryExecutedAt || trade.createdAt);
    const holdingDurationSec = Number.isFinite(entryStartMs)
      ? Math.max(0, Math.round((Date.now() - entryStartMs) / 1000))
      : null;
    const finalExitReason = exitReason || nextNotes || 'Closed';

    if (user) {
      await updatePaperTradeDoc(user.uid, trade.id, {
        exitPrice,
        status: 'CLOSED',
        grossPnl,
        transactionCosts,
        netPnl,
        exitExecutedAt,
        holdingDurationSec,
        exitReason: finalExitReason,
        notes: nextNotes,
      });

      if (trade.mode === 'auto' && trade.strategyId) {
        const account = strategyAccounts.find((a) => a.strategyId === trade.strategyId);
        if (account) {
          const origNotional = Number((trade.entryPrice * trade.quantity).toFixed(2));
          const origLots = Math.max(1, Math.round(trade.quantity / Math.max(1, trade.lotSize)));
          const nextCommitted = Math.max(0, Number((account.committedCapital - origNotional).toFixed(2)));
          const nextRealized = Number((account.realizedPnl + netPnl).toFixed(2));
          const nextAvail = Math.max(
            0,
            Number((account.initialCapital + nextRealized - nextCommitted).toFixed(2))
          );
          const nextEquity = Number((account.initialCapital + nextRealized).toFixed(2));
          const nextPeak = Math.max(account.peakEquity, nextEquity);
          const nextDd = Math.max(account.maxDrawdown, Number((nextPeak - nextEquity).toFixed(2)));
          const nextDdPct = nextPeak > 0 ? Number(((nextDd / nextPeak) * 100).toFixed(2)) : 0;
          const nextOpenLots = Math.max(0, account.openLots - origLots);
          const nextExposurePct =
            nextEquity > 0 ? Number(((nextCommitted / nextEquity) * 100).toFixed(2)) : 0;
          const nextBankrupt =
            account.isBankrupt || nextEquity <= account.bankruptcyThreshold;

          await updateStrategyAccountDoc(user.uid, trade.strategyId, {
            availableBalance: nextAvail,
            committedCapital: nextCommitted,
            realizedPnl: nextRealized,
            equity: nextEquity,
            peakEquity: nextPeak,
            maxDrawdown: nextDd,
            maxDrawdownPct: nextDdPct,
            exposurePct: nextExposurePct,
            openLots: nextOpenLots,
            totalTrades: account.totalTrades + 1,
            wins: account.wins + (netPnl > 0 ? 1 : 0),
            isBankrupt: nextBankrupt,
            bankruptAt: nextBankrupt ? account.bankruptAt || exitExecutedAt : null,
          });
        }
      }
    } else {
      setPaperTrades((prev) =>
        prev.map((t) =>
          t.id === trade.id
            ? {
                ...t,
                exitPrice,
                status: 'CLOSED',
                grossPnl,
                transactionCosts,
                netPnl,
                exitExecutedAt,
                holdingDurationSec,
                exitReason: finalExitReason,
                notes: nextNotes,
                updatedAt: exitExecutedAt,
              }
            : t
        )
      );
    }
    void pushNotification({
      title: `Closed ${trade.contractSymbol} (${netPnl >= 0 ? '+' : ''}₹${Math.round(netPnl).toLocaleString('en-IN')})`,
      message: finalExitReason || `Exited @ ₹${exitPrice.toFixed(2)}`,
      category: 'TRADE',
      severity: netPnl >= 0 ? 'SUCCESS' : 'WARNING',
      dedupeKey: `trade_close_${trade.id}`,
    });
  };

  const updateTradeLevels: AppContextValue['updateTradeLevels'] = async (
    tradeId,
    stopLoss,
    targetPrice,
    notes
  ) => {
    if (user) {
      await updatePaperTradeDoc(user.uid, tradeId, { stopLoss, targetPrice, notes });
    } else {
      setPaperTrades((prev) =>
        prev.map((t) =>
          t.id === tradeId
            ? { ...t, stopLoss, targetPrice, notes, updatedAt: new Date().toISOString() }
            : t
        )
      );
    }
  };

  const removePaperTrade = async (tradeId: string) => {
    const existing = paperTrades.find((t) => t.id === tradeId);
    if (existing?.status === 'CLOSED') {
      throw new Error('Closed trades belong to the immutable execution audit ledger and cannot be deleted.');
    }
    if (user) {
      await deletePaperTradeDoc(user.uid, tradeId);
    } else {
      setPaperTrades((prev) => prev.filter((t) => t.id !== tradeId));
    }
  };

  const saveDecisionLog: AppContextValue['saveDecisionLog'] = async (entry) => {
    const id = makeId('dec');
    const now = new Date().toISOString();
    const record: DecisionLog = {
      id,
      ownerId: user ? user.uid : 'local-session',
      ...entry,
      createdAt: now,
      updatedAt: now,
    };
    if (user) {
      await createDecisionLogDoc(user.uid, record);
    } else {
      setDecisionLogs((prev) => [record, ...prev]);
    }
  };

  const updateDecisionLog: AppContextValue['updateDecisionLog'] = async (decisionId, updates) => {
    if (user) {
      await updateDecisionLogDoc(user.uid, decisionId, updates);
    } else {
      setDecisionLogs((prev) =>
        prev.map((d) =>
          d.id === decisionId ? { ...d, ...updates, updatedAt: new Date().toISOString() } : d
        )
      );
    }
  };

  const nseBhavcopyConnected = Boolean(nseMcpData?.connected);
  const nseLiveCmConnected = Boolean(nseCmmktData?.connected);
  const yahooIntradayData = yahooIntradayMap[`${instrument}_${timeframe}`] ?? null;
  const yahooIntradayConnected = Object.keys(yahooIntradayMap).length > 0;
  const growwChartData = growwChartMap[`${instrument}_${timeframe}`] ?? null;
  const growwChartConnected = Object.keys(growwChartMap).length > 0;
  const growwChainData =
    (selectedExpiry ? growwChainMap[`${instrument}_${selectedExpiry}`] : undefined) ??
    growwChainMap[`${instrument}_default`] ??
    null;
  const growwChainConnected = Boolean(
    growwChainMap[`${instrument}_default`]?.connected ||
      growwChainMap['NIFTY_default']?.connected ||
      growwChainMap['BANKNIFTY_default']?.connected
  );
  const angelChainData = angelChainMap[instrument] ?? null;
  const angelConnected = Boolean(angelSessionToken && angelStatus.connected);

  const getActiveSpotAnchor: AppContextValue['getActiveSpotAnchor'] = (inst) => {
    const angelBundle = angelChainMap[inst];
    const growwDefault = growwChainMap[`${inst}_default`];
    const liveCm = nseCmmktData?.indices?.[inst];
    const eodLatest = nseMcpData?.indices?.[inst]?.latest;
    if (angelConnected && angelBundle?.spotPrice) {
      return {
        price: angelBundle.spotPrice,
        isOfficialEod: true,
        isLiveCm: true,
        asOfDate: new Date(angelBundle.fetchedAt).toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
          timeZone: 'Asia/Kolkata',
        }) + ' IST',
        pointsChange: liveCm?.change ?? eodLatest?.pointsChange,
        pctChange: liveCm?.percChange ?? eodLatest?.pctChange,
        pe: eodLatest?.pe,
        pb: eodLatest?.pb,
      };
    }
    if (liveCm) {
      return {
        price: liveCm.last,
        isOfficialEod: true,
        isLiveCm: true,
        asOfDate: nseCmmktData?.nseTimestamp || eodLatest?.date,
        pointsChange: liveCm.change,
        pctChange: liveCm.percChange,
        pe: eodLatest?.pe,
        pb: eodLatest?.pb,
      };
    }
    if (growwDefault?.connected && growwDefault.spotPrice > 0) {
      return {
        price: growwDefault.spotPrice,
        isOfficialEod: true,
        isLiveCm: true,
        asOfDate:
          new Date(growwDefault.fetchedAt).toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
            timeZone: 'Asia/Kolkata',
          }) + ' IST',
        pointsChange: growwDefault.spotChange ?? eodLatest?.pointsChange,
        pctChange: growwDefault.spotChangePct ?? eodLatest?.pctChange,
        pe: eodLatest?.pe,
        pb: eodLatest?.pb,
      };
    }
    if (eodLatest) {
      return {
        price: eodLatest.close,
        isOfficialEod: true,
        isLiveCm: false,
        asOfDate: eodLatest.date,
        pointsChange: eodLatest.pointsChange,
        pctChange: eodLatest.pctChange,
        pe: eodLatest.pe,
        pb: eodLatest.pb,
      };
    }
    return {
      price: DEMO_SPOT_ANCHORS[inst],
      isOfficialEod: false,
      isLiveCm: false,
    };
  };

  const getActiveFutures: AppContextValue['getActiveFutures'] = (inst) => {
    const bundle = angelChainMap[inst];
    if (angelConnected && bundle?.connected && bundle.futures.length > 0) {
      const provenance =
        bundle.provenance ??
        buildClientProvenance({
          source: 'Angel One SmartAPI Live NFO',
          exchange: 'NFO',
          instrument: inst,
          fetchedAt: bundle.fetchedAt,
        });
      return {
        contracts: bundle.futures,
        isLive: true,
        sourceLabel: 'Angel One SmartAPI Live NFO',
        classification: provenance.classification,
        provenance,
      };
    }
    const growwBundle = growwChainMap[`${inst}_default`];
    if (growwBundle?.connected && growwBundle.futures.length > 0) {
      const provenance =
        growwBundle.provenance ??
        buildClientProvenance({
          source: 'Groww Live NSE Futures',
          exchange: 'NFO',
          instrument: inst,
          fetchedAt: growwBundle.fetchedAt,
        });
      return {
        contracts: growwBundle.futures,
        isLive: true,
        sourceLabel: 'Groww Live NSE Futures',
        classification: provenance.classification,
        provenance,
      };
    }
    const anchor = getActiveSpotAnchor(inst);
    const provenance = buildClientProvenance({
      source: 'DEMO Synthetic Futures',
      exchange: 'SYNTHETIC',
      instrument: inst,
      isSimulated: true,
      missingFields: ['Live Futures Quote', 'Exchange OI Change', 'L1/L2 Depth'],
    });
    return {
      contracts: getDemoFuturesContracts(inst, anchor.price),
      isLive: false,
      sourceLabel: 'DEMO Synthetic Futures',
      classification: provenance.classification,
      provenance,
    };
  };

  const getActiveOptionChain: AppContextValue['getActiveOptionChain'] = (inst, expiryOverride) => {
    const bundle = angelChainMap[inst];
    if (angelConnected && bundle?.connected && bundle.optionChain.length > 0) {
      const provenance =
        bundle.provenance ??
        buildClientProvenance({
          source: 'Angel One SmartAPI Live NFO',
          exchange: 'NFO',
          instrument: inst,
          fetchedAt: bundle.fetchedAt,
        });
      return {
        rows: bundle.optionChain,
        expiries: bundle.expiries,
        activeExpiry: bundle.activeExpiry,
        dte: bundle.dte,
        lotSize: bundle.lotSize,
        isLive: true,
        sourceLabel: 'Angel One SmartAPI Live NFO',
        greeksSource: bundle.greeksSource,
        fetchedAt: bundle.fetchedAt,
        classification: provenance.classification,
        provenance,
      };
    }
    const growwBundle =
      (expiryOverride ? growwChainMap[`${inst}_${expiryOverride}`] : undefined) ??
      growwChainMap[`${inst}_default`];
    if (growwBundle?.connected && growwBundle.optionChain.length > 0) {
      const provenance =
        growwBundle.provenance ??
        buildClientProvenance({
          source: 'Groww Live NSE Option Chain',
          exchange: 'NFO',
          instrument: inst,
          fetchedAt: growwBundle.fetchedAt,
        });
      return {
        rows: growwBundle.optionChain,
        expiries: growwBundle.expiries,
        activeExpiry: growwBundle.activeExpiry,
        dte: growwBundle.dte,
        lotSize: growwBundle.lotSize,
        isLive: true,
        sourceLabel: 'Groww Live NSE Option Chain',
        greeksSource: growwBundle.greeksSource,
        fetchedAt: growwBundle.fetchedAt,
        classification: provenance.classification,
        provenance,
      };
    }
    const anchor = getActiveSpotAnchor(inst);
    const vix = getActiveVix();
    const demoExps = DEMO_EXPIRIES[inst];
    const targetExp =
      expiryOverride && demoExps.some((e) => e.label === expiryOverride)
        ? expiryOverride
        : demoExps[0].label;
    const expMeta = demoExps.find((e) => e.label === targetExp) ?? demoExps[0];
    const provenance = buildClientProvenance({
      source: 'DEMO Option Chain (Spot-Anchored BSM)',
      exchange: 'SYNTHETIC',
      instrument: inst,
      isSimulated: true,
      missingFields: ['Live Option LTP', 'Exchange OI', 'Real Bid/Ask Spread'],
    });
    return {
      rows: getDemoOptionChain(inst, expMeta.label, anchor.price, vix.value),
      expiries: demoExps,
      activeExpiry: expMeta.label,
      dte: expMeta.dte,
      lotSize: LOT_SIZES[inst],
      isLive: false,
      sourceLabel: 'DEMO Option Chain (Spot-Anchored BSM)',
      greeksSource: 'DEMO BSM (Spot-Anchored)',
      classification: provenance.classification,
      provenance,
    };
  };

  const getActiveCandles: AppContextValue['getActiveCandles'] = (inst, tf, count = 125) => {
    const history = nseMcpData?.indices?.[inst]?.history;
    const growwBundle = growwChartMap[`${inst}_${tf}`];

    if (tf === '1d') {
      if (history && history.length > 0) {
        const latestEodDate = history[history.length - 1]?.date || '';
        const latestGrowwDate = growwBundle?.candles?.[growwBundle.candles.length - 1]?.timestamp || '';
        if (growwBundle?.connected && growwBundle.candles.length > 0 && latestGrowwDate > latestEodDate) {
          const provenance =
            growwBundle.provenance ??
            buildClientProvenance({
              source: `Groww Public NSE Charting API (1d · ${inst})`,
              exchange: 'NSE',
              instrument: inst,
              fetchedAt: growwBundle.fetchedAt,
            });
          return {
            candles: growwBundle.candles.slice(-count),
            isOfficialEod: true,
            sourceLabel: `Groww Public NSE Charting API (1d · ${inst})`,
            classification: provenance.classification,
            provenance,
          };
        }
        const candles: Candle[] = history.slice(-count).map((h) => ({
          timestamp: h.date,
          open: h.open,
          high: h.high,
          low: h.low,
          close: h.close,
          volume: h.volume || 0,
          isDemo: false,
          source: 'NSE Official Bhavcopy MCP',
          classification: 'HISTORICAL_MARKET_DATA',
        }));
        const provenance = buildClientProvenance({
          source: `NSE Official Bhavcopy EOD (${nseMcpData?.asOfDate || 'Latest'})`,
          exchange: 'NSE',
          instrument: inst,
          fetchedAt: nseMcpData?.fetchedAt,
        });
        provenance.classification = 'HISTORICAL_MARKET_DATA';
        return {
          candles,
          isOfficialEod: true,
          sourceLabel: provenance.source,
          classification: 'HISTORICAL_MARKET_DATA',
          provenance,
        };
      }
      if (growwBundle?.connected && growwBundle.candles.length > 0) {
        const provenance =
          growwBundle.provenance ??
          buildClientProvenance({
            source: `Groww Public NSE Charting API (1d · ${inst})`,
            exchange: 'NSE',
            instrument: inst,
            fetchedAt: growwBundle.fetchedAt,
          });
        return {
          candles: growwBundle.candles.slice(-count),
          isOfficialEod: true,
          sourceLabel: `Groww Public NSE Charting API (1d · ${inst})`,
          classification: provenance.classification,
          provenance,
        };
      }
    }

    if (tf !== '1d' && growwBundle?.connected && growwBundle.candles.length > 0) {
      const provenance =
        growwBundle.provenance ??
        buildClientProvenance({
          source: `Groww Public NSE Charting API (${tf} · ${inst})`,
          exchange: 'NSE',
          instrument: inst,
          fetchedAt: growwBundle.fetchedAt,
        });
      return {
        candles: growwBundle.candles.slice(-count),
        isOfficialEod: true,
        sourceLabel: `Groww Public NSE Charting API (${tf} · ${inst})`,
        classification: provenance.classification,
        provenance,
      };
    }

    const yahooBundle = yahooIntradayMap[`${inst}_${tf}`];
    if (tf !== '1d' && yahooBundle?.connected && yahooBundle.candles.length > 0) {
      const provenance = buildClientProvenance({
        source: `Yahoo Finance Backup Intraday Spot (${tf} · ${yahooBundle.symbol})`,
        exchange: 'NSE',
        instrument: inst,
        fetchedAt: yahooBundle.fetchedAt,
      });
      return {
        candles: yahooBundle.candles.slice(-count),
        isOfficialEod: true,
        sourceLabel: provenance.source,
        classification: provenance.classification,
        provenance,
      };
    }

    const anchor = getActiveSpotAnchor(inst);
    const label = anchor.isOfficialEod
      ? `DEMO ${tf} Intraday Snapshot (anchored to NSE ${anchor.isLiveCm ? 'CM' : 'EOD'} ${anchor.price.toFixed(2)})`
      : `DEMO ${tf} Intraday Snapshot`;
    const provenance = buildClientProvenance({
      source: label,
      exchange: 'SYNTHETIC',
      instrument: inst,
      isSimulated: true,
      missingFields: ['Live Intraday Spot OHLC'],
    });
    return {
      candles: getDemoCandles(inst, tf, Math.min(count, 64), anchor.price),
      isOfficialEod: false,
      sourceLabel: label,
      classification: 'SIMULATED_DATA',
      provenance,
    };
  };

  const getActiveVix: AppContextValue['getActiveVix'] = () => {
    if (nseCmmktData?.indiaVix) {
      return {
        value: nseCmmktData.indiaVix.last,
        changePct: nseCmmktData.indiaVix.percChange,
        isOfficialEod: true,
        isLiveCm: true,
        asOfDate: nseCmmktData.nseTimestamp,
      };
    }
    if (nseMcpData?.indiaVix) {
      return {
        value: nseMcpData.indiaVix.close,
        changePct: nseMcpData.indiaVix.pctChange,
        isOfficialEod: true,
        isLiveCm: false,
        asOfDate: nseMcpData.indiaVix.date,
      };
    }
    return {
      value: DEMO_INDIA_VIX.value,
      changePct: DEMO_INDIA_VIX.changePct,
      isOfficialEod: false,
      isLiveCm: false,
    };
  };

  const spotProvenanceForAudit = useMemo(
    () => getActiveCandles(instrument, timeframe, 10).provenance,
    [instrument, timeframe, growwChartMap, yahooIntradayMap, nseMcpData, nseCmmktData]
  );

  const fnoProvenanceForAudit = useMemo(
    () => getActiveOptionChain(instrument).provenance,
    [instrument, angelConnected, angelChainMap, growwChainMap, nseMcpData, nseCmmktData]
  );

  const liveAuditReport = useMemo(
    () =>
      runIndependentSystemAudit({
        liveFeedConnected: angelConnected,
        nseBhavcopyConnected,
        nseLiveCmConnected,
        yahooIntradayConnected,
        growwChartConnected,
        growwChainConnected,
        cloudPersistenceReady: firestoreReachable && Boolean(user),
        angelStatus,
        spotProvenance: spotProvenanceForAudit,
        fnoProvenance: fnoProvenanceForAudit,
      }),
    [
      firestoreReachable,
      user,
      nseBhavcopyConnected,
      nseLiveCmConnected,
      yahooIntradayConnected,
      growwChartConnected,
      growwChainConnected,
      angelConnected,
      angelStatus,
      spotProvenanceForAudit,
      fnoProvenanceForAudit,
    ]
  );

  const runAndSaveAudit = async () => {
    const report = runIndependentSystemAudit({
      liveFeedConnected: angelConnected,
      nseBhavcopyConnected,
      nseLiveCmConnected,
      yahooIntradayConnected,
      growwChartConnected,
      growwChainConnected,
      cloudPersistenceReady: firestoreReachable && Boolean(user),
      angelStatus,
      spotProvenance: spotProvenanceForAudit,
      fnoProvenance: fnoProvenanceForAudit,
    });
    const runRecord: AuditRun = {
      id: makeId('aud'),
      ownerId: user ? user.uid : 'local-session',
      softwareVersion: report.softwareVersion,
      strategyVersion: report.strategyVersion,
      passedCount: report.passedCount,
      failedCount: report.failedCount,
      criticalBlocked: report.criticalBlocked,
      summary: `${report.passedCount} passed, ${report.warnCount} warn, ${report.failedCount} failed [${report.finalStatus}].`,
      createdAt: report.ranAt,
    };
    if (user) {
      await createAuditRunDoc(user.uid, runRecord);
    } else {
      setAuditHistory((prev) => [runRecord, ...prev]);
    }
    void pushNotification({
      title: `Independent Audit Completed: ${report.finalStatus}`,
      message: runRecord.summary,
      category: 'AUDIT',
      severity: report.criticalBlocked ? 'CRITICAL' : report.warnCount > 0 ? 'WARNING' : 'SUCCESS',
      dedupeKey: `audit_run_${report.finalStatus}`,
    });
    return report;
  };

  const saveSnapshotMetadata: AppContextValue['saveSnapshotMetadata'] = async (snap) => {
    const record: HistoricalSnapshot = {
      id: makeId('snap'),
      ownerId: user ? user.uid : 'local-session',
      ...snap,
      createdAt: new Date().toISOString(),
    };
    if (user) {
      await createHistoricalSnapshotDoc(user.uid, record);
    } else {
      setHistoricalSnapshots((prev) => [record, ...prev]);
    }
  };

  const initializeAutoCapitalAccounts = async () => {
    if (!user) return;
    try {
      const createdAny = await initializeStrategyAccountsOnce(
        user.uid,
        PRIMARY_EIGHT_STRATEGIES.map((s) => ({ id: s.id, name: s.name }))
      );
      await ensureAutoTradeConfigOnce(user.uid, {
        authorityMode: autoTradeConfig.authorityMode,
        selectedStrategyId: autoTradeConfig.selectedStrategyId,
        instrumentScope: autoTradeConfig.instrumentScope,
        lotsPerTrade: autoTradeConfig.lotsPerTrade,
        maxConcurrentLotsPerStrategy: autoTradeConfig.maxConcurrentLotsPerStrategy,
        autoStartEnabled: autoTradeConfig.autoStartEnabled,
        capitalInitializedOnce: true,
      });
      if (createdAny) {
        appendAutoEngineLog({
          barTimestamp: new Date().toLocaleTimeString('en-IN', { hour12: false, timeZone: 'Asia/Kolkata' }),
          instrument,
          action: 'CAPITAL_INIT',
          message:
            'Initialized ₹8,00,000 paper capital ledger (₹1,00,000 × 8 Primary Strategies) in Firestore.',
        });
        void pushNotification({
          title: 'Auto-Trade ₹8,00,000 Capital Initialized',
          message: 'Allocated ₹1,00,000 × 8 independent strategy ledgers (one-time persistent setup).',
          category: 'STRATEGY',
          severity: 'SUCCESS',
          dedupeKey: `capital_init_${user.uid}`,
        });
      }
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Failed to initialize ₹8,00,000 capital ledgers.');
    }
  };

  const updateAutoTradeConfig: AppContextValue['updateAutoTradeConfig'] = async (updates) => {
    const next: AutoTradeSystemConfig = {
      ...autoTradeConfig,
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    setAutoTradeConfig(next);
    if (user && workspace.uid === user.uid) {
      await ensureAutoTradeConfigOnce(user.uid, {
        authorityMode: next.authorityMode,
        selectedStrategyId: next.selectedStrategyId,
        instrumentScope: next.instrumentScope,
        lotsPerTrade: next.lotsPerTrade,
        maxConcurrentLotsPerStrategy: next.maxConcurrentLotsPerStrategy,
        autoStartEnabled: next.autoStartEnabled,
        capitalInitializedOnce: next.capitalInitializedOnce,
      });
      await updateAutoTradeConfigDoc(user.uid, {
        authorityMode: next.authorityMode,
        selectedStrategyId: next.selectedStrategyId,
        instrumentScope: next.instrumentScope,
        lotsPerTrade: next.lotsPerTrade,
        maxConcurrentLotsPerStrategy: next.maxConcurrentLotsPerStrategy,
        autoStartEnabled: next.autoStartEnabled,
        capitalInitializedOnce: next.capitalInitializedOnce,
      });
    }
  };

  // Auto-initialize ₹8L capital accounts once upon Firebase Auth + Angel One connection
  useEffect(() => {
    if (!user || !angelConnected || !firestoreReachable) return;
    if (workspace.uid !== user.uid) return;
    if (autoInitTriggeredRef.current === user.uid) return;
    autoInitTriggeredRef.current = user.uid;
    void initializeAutoCapitalAccounts();
  }, [user, angelConnected, firestoreReachable, workspace.uid]);

  const niftyChainActive = getActiveOptionChain('NIFTY');
  const bankChainActive = getActiveOptionChain('BANKNIFTY');

  const hasVerifiedLiveMarket = Boolean(
    angelConnected &&
      ((niftyChainActive.isLive &&
        niftyChainActive.provenance.classification === 'LIVE_MARKET_DATA' &&
        !niftyChainActive.provenance.isStale &&
        niftyChainActive.provenance.isMarketOpen) ||
        (bankChainActive.isLive &&
          bankChainActive.provenance.classification === 'LIVE_MARKET_DATA' &&
          !bankChainActive.provenance.isStale &&
          bankChainActive.provenance.isMarketOpen))
  );

  const autoTradeLiveStatus: AutoTradeLiveStatus = !user
    ? 'WAITING_AUTH'
    : !angelConnected
    ? 'WAITING_BROKER'
    : autoTradeConfig.authorityMode === 'AI_COUNCIL'
    ? 'AI_COUNCIL_PENDING_PHASE'
    : !autoTradeConfig.autoStartEnabled
    ? 'PAUSED'
    : !hasVerifiedLiveMarket
    ? 'WAITING_LIVE_MARKET'
    : 'RUNNING_LIVE';

  // Live-Market Forward-Testing Loop (Strictly non-simulated, exits managed continuously)
  const liveAutoTickRef = useRef<() => Promise<void>>(async () => {});
  liveAutoTickRef.current = async () => {
    if (!user || !angelConnected || autoTradeTickBusyRef.current) return;
    autoTradeTickBusyRef.current = true;
    try {
      const nowIstLabel = new Date().toLocaleTimeString('en-IN', {
        hour12: false,
        timeZone: 'Asia/Kolkata',
      });
      const nseSession = getNseSessionStatus();
      const istParts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date());
      const isIntradayEod = nseSession.isOpen && istParts >= '15:20';

      // 1. Manage exits on open live auto positions using live broker option chain LTPs
      const openAutoTrades = paperTrades.filter((t) => t.mode === 'auto' && t.status !== 'CLOSED');
      for (const trade of openAutoTrades) {
        const ch = getActiveOptionChain(trade.instrument);
        if (!ch.isLive || ch.provenance.classification !== 'LIVE_MARKET_DATA' || ch.provenance.isStale) {
          continue;
        }
        const matchRow = ch.rows.find((r) => r.strike === trade.strike);
        const ltp =
          trade.segment === 'OPTION' && matchRow
            ? trade.optionType === 'PE'
              ? matchRow.pe.ltp
              : matchRow.ce.ltp
            : null;
        if (ltp === null || !Number.isFinite(ltp) || ltp <= 0) continue;

        const hitTarget = trade.side === 'BUY' ? ltp >= trade.targetPrice : ltp <= trade.targetPrice;
        const hitStop = trade.side === 'BUY' ? ltp <= trade.stopLoss : ltp >= trade.stopLoss;
        if (hitTarget || hitStop || isIntradayEod) {
          const reason = hitTarget
            ? `Live Target Hit @ ₹${ltp.toFixed(2)}`
            : hitStop
            ? `Live Stop-Loss Hit @ ₹${ltp.toFixed(2)}`
            : `Intraday EOD Square-Off (${istParts} IST)`;
          await closePaperTrade(trade, ltp, `${reason} (${ch.sourceLabel})`, reason);
          appendAutoEngineLog({
            barTimestamp: nowIstLabel,
            instrument: trade.instrument,
            action: hitTarget ? 'EXIT_TARGET' : hitStop ? 'EXIT_SL' : 'EXIT_SIGNAL',
            message: `${trade.contractSymbol} (${trade.strategyId || trade.strategyTag}): ${reason}`,
          });
        }
      }

      // 2. Stop before entries unless strictly RUNNING_LIVE with Independent Strategy authority
      if (autoTradeLiveStatus !== 'RUNNING_LIVE') return;

      const scopes: InstrumentSymbol[] =
        autoTradeConfig.instrumentScope === 'BOTH'
          ? ['NIFTY', 'BANKNIFTY']
          : [autoTradeConfig.instrumentScope];

      for (const targetInst of scopes) {
        const ch = getActiveOptionChain(targetInst);
        if (!ch.isLive || ch.provenance.classification !== 'LIVE_MARKET_DATA' || ch.provenance.isStale || !ch.provenance.isMarketOpen) {
          continue;
        }
        const candleBundle = getActiveCandles(targetInst, '5m', 120);
        if (candleBundle.classification === 'SIMULATED_DATA' || candleBundle.candles.length < 26) {
          continue;
        }

        for (const spec of PRIMARY_EIGHT_STRATEGIES) {
          if (autoTradeConfig.selectedStrategyId !== 'ALL' && autoTradeConfig.selectedStrategyId !== spec.id) {
            continue;
          }
          const acct = strategyAccounts.find((a) => a.strategyId === spec.id);
          if (acct?.isBankrupt || (acct && acct.availableBalance <= 0)) continue;

          const activeForStrategy = openAutoTrades.filter((t) => t.strategyId === spec.id);
          const openLotsForStrategy = activeForStrategy.reduce(
            (s, t) => s + Math.max(1, Math.round(t.quantity / Math.max(1, t.lotSize))),
            0
          );
          if (openLotsForStrategy + autoTradeConfig.lotsPerTrade > autoTradeConfig.maxConcurrentLotsPerStrategy) {
            continue;
          }
          if (activeForStrategy.some((t) => t.instrument === targetInst)) {
            continue;
          }

          const signalTs = new Date().toISOString();
          const rec = buildIndividualStrategyRecommendation({
            strategyId: spec.id,
            instrument: targetInst,
            timeframe: '5m',
            candles: candleBundle.candles,
            optionChain: ch.rows,
            isLiveOptions: ch.isLive,
            expiryLabel: ch.activeExpiry,
            strategyCapitalBalance: acct?.availableBalance ?? 100000,
          });
          if (
            rec.direction === 'NO_TRADE' ||
            rec.optionType === 'NONE' ||
            !rec.strike ||
            !rec.entryPrice ||
            !rec.stopLoss ||
            !rec.targetPrice
          ) {
            continue;
          }

          try {
            const valTs = new Date().toISOString();
            await addAutoTrade({
              instrument: targetInst,
              contractSymbol: rec.recommendedContract,
              segment: 'OPTION',
              optionType: rec.optionType,
              strike: rec.strike,
              expiry: rec.expiry || ch.activeExpiry,
              side: 'BUY',
              quantity: rec.suggestedQuantity,
              lotSize: rec.lotSize,
              entryPrice: rec.entryPrice,
              stopLoss: rec.stopLoss,
              targetPrice: rec.targetPrice,
              strategyTag: `Auto: ${spec.shortName}`,
              strategyId: spec.id,
              aiCouncilRecommendation: 'N/A — Independent Strategy Authority',
              dataSource: ch.sourceLabel,
              exchangeTimestamp: ch.provenance.timestamp,
              signalGeneratedAt: signalTs,
              recommendationAt: rec.generatedAt,
              validationAt: valTs,
              entryExecutedAt: new Date().toISOString(),
              slippageApplied: 0.5,
              notes: `Live Forward Test (${spec.shortName}): ${rec.supportingEvidence[0] || rec.marketRegime}`,
              isDemoData: false,
              allowDemoReplay: false,
            });
            appendAutoEngineLog({
              barTimestamp: nowIstLabel,
              instrument: targetInst,
              action: 'ENTRY',
              message: `[${spec.shortName}] BUY ${rec.suggestedLots} lot ${rec.recommendedContract} @ ₹${rec.entryPrice.toFixed(2)}`,
            });
          } catch (err) {
            appendAutoEngineLog({
              barTimestamp: nowIstLabel,
              instrument: targetInst,
              action: 'SKIP',
              message: `[${spec.shortName}] Blocked: ${err instanceof Error ? err.message : 'Safety Gate rejected'}`,
            });
          }
        }
      }
    } finally {
      autoTradeTickBusyRef.current = false;
    }
  };

  useEffect(() => {
    if (!user || !angelConnected) return;
    const id = window.setInterval(() => {
      void liveAutoTickRef.current();
    }, 15_000);
    return () => window.clearInterval(id);
  }, [user, angelConnected]);

  return (
    <AppContext.Provider
      value={{
        activeModule,
        setActiveModule,
        instrument,
        setInstrument,
        timeframe,
        setTimeframe,
        theme,
        toggleTheme,
        selectedOptionStrike,
        setSelectedOptionStrike,
        selectedOptionType,
        setSelectedOptionType,
        selectedExpiry,
        setSelectedExpiry,
        user,
        authLoading,
        firestoreReachable,
        workspace,
        signIn,
        signOut,
        updatePreferences,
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
        fiiDiiData,
        fiiDiiLoading,
        refreshFiiDii,
        yahooIntradayData,
        yahooIntradayLoading,
        yahooIntradayError,
        refreshYahooIntraday,
        growwChartData,
        growwChartLoading,
        growwChartError,
        refreshGrowwChart,
        autoRefreshCharts,
        setAutoRefreshCharts,
        lastChartUpdatedAt,
        refreshActiveChartsNow,
        growwChainData,
        growwChainLoading,
        growwChainError,
        refreshGrowwChain,
        angelStatus,
        angelStreamStatus: angelStatus.stream ?? null,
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
        fetchAngelContractCandles,
        fetchAngelFiveYearBacktestData,
        fetchHistoricalFiveYearData,
        fetchHistoricalIntraday5mData,
        angelAvailabilityBundle,
        angelAvailabilityLoading,
        fetchAngelDataAvailability,
        fetchAngelHistoricalRange,
        historicalFiveYearBundle,
        historicalIntraday5mBundle,
        getActiveFutures,
        getActiveOptionChain,
        getActiveCandles,
        getActiveSpotAnchor,
        getActiveVix,
        paperTrades,
        lastSafetyGateResult,
        evaluateTradeSafetyGate,
        addManualTrade,
        addAutoTrade,
        strategyAccounts,
        autoTradeConfig,
        autoTradeLiveStatus,
        updateAutoTradeConfig,
        initializeAutoCapitalAccounts,
        autoEngineLogs,
        appendAutoEngineLog,
        clearAutoEngineLogs,
        partialExitTrade,
        closePaperTrade,
        updateTradeLevels,
        removePaperTrade,
        notifications,
        unreadNotificationCount: notifications.filter((n) => !n.read).length,
        pushNotification,
        markNotificationRead,
        markAllNotificationsRead,
        deleteNotification,
        latestDeliberation,
        setLatestDeliberation,
        decisionLogs,
        saveDecisionLog,
        updateDecisionLog,
        liveAuditReport,
        auditHistory,
        runAndSaveAudit,
        historicalSnapshots,
        saveSnapshotMetadata,
        cloudError,
        clearCloudError: () => setCloudError(null),
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
