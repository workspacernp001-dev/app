import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AuditRun,
  AutoTradeSystemConfig,
  DecisionLog,
  HistoricalSnapshot,
  PaperTrade,
  PersistentNotification,
  StrategyCapitalAccount,
  UserWorkspace,
} from '../types/domain';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<{
  reachable: boolean;
  error?: string;
}> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { reachable: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration:', msg);
      return { reachable: false, error: msg };
    }
    // Permission denied on /test/connection proves Firestore server responded
    return { reachable: true };
  }
}

export async function signInWithGooglePopup() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutUser() {
  return signOut(auth);
}

function toIsoTimestamp(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export async function ensureUserWorkspace(workspace: UserWorkspace): Promise<void> {
  const path = `users/${workspace.uid}`;
  const ref = doc(db, 'users', workspace.uid);
  try {
    await setDoc(
      ref,
      {
        uid: workspace.uid.slice(0, 128),
        email: workspace.email.slice(0, 254),
        displayName: workspace.displayName.slice(0, 120) || 'Researcher',
        theme: workspace.theme,
        defaultInstrument: workspace.defaultInstrument,
        defaultTimeframe: workspace.defaultTimeframe,
        maxDailyPaperLoss: workspace.maxDailyPaperLoss,
        maxOpenLots: workspace.maxOpenLots,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserWorkspacePreferences(
  uid: string,
  updates: Partial<
    Pick<
      UserWorkspace,
      'displayName' | 'theme' | 'defaultInstrument' | 'defaultTimeframe' | 'maxDailyPaperLoss' | 'maxOpenLots'
    >
  >
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserWorkspace(
  uid: string,
  onData: (ws: UserWorkspace | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        uid: d.uid,
        email: d.email,
        displayName: d.displayName,
        theme: d.theme,
        defaultInstrument: d.defaultInstrument,
        defaultTimeframe: d.defaultTimeframe,
        maxDailyPaperLoss: d.maxDailyPaperLoss,
        maxOpenLots: d.maxOpenLots,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribePaperTrades(
  uid: string,
  onData: (trades: PaperTrade[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/paperTrades`;
  const q = query(
    collection(db, 'users', uid, 'paperTrades'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: PaperTrade[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerId: d.ownerId,
          mode: d.mode,
          instrument: d.instrument,
          contractSymbol: d.contractSymbol,
          segment: d.segment,
          optionType: d.optionType,
          strike: d.strike,
          expiry: d.expiry,
          side: d.side,
          quantity: d.quantity,
          lotSize: d.lotSize,
          entryPrice: d.entryPrice,
          exitPrice: d.exitPrice,
          stopLoss: d.stopLoss,
          targetPrice: d.targetPrice,
          partialExitsCount: d.partialExitsCount,
          status: d.status,
          grossPnl: d.grossPnl,
          transactionCosts: d.transactionCosts,
          netPnl: d.netPnl,
          strategyTag: d.strategyTag,
          strategyId: d.strategyId ?? undefined,
          aiCouncilRecommendation: d.aiCouncilRecommendation ?? null,
          dataSource: d.dataSource ?? undefined,
          exchangeTimestamp: d.exchangeTimestamp ?? null,
          signalGeneratedAt: d.signalGeneratedAt ?? null,
          recommendationAt: d.recommendationAt ?? null,
          validationAt: d.validationAt ?? null,
          entryExecutedAt: d.entryExecutedAt ?? null,
          exitExecutedAt: d.exitExecutedAt ?? null,
          holdingDurationSec: typeof d.holdingDurationSec === 'number' ? d.holdingDurationSec : null,
          exitReason: d.exitReason ?? null,
          slippageApplied: typeof d.slippageApplied === 'number' ? d.slippageApplied : null,
          notes: d.notes,
          isDemoData: Boolean(d.isDemoData),
          createdAt: toIsoTimestamp(d.createdAt),
          updatedAt: toIsoTimestamp(d.updatedAt),
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeNotifications(
  uid: string,
  onData: (notifications: PersistentNotification[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/notifications`;
  const q = query(
    collection(db, 'users', uid, 'notifications'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: PersistentNotification[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerId: d.ownerId,
          title: d.title,
          message: d.message,
          category: d.category,
          severity: d.severity,
          read: Boolean(d.read),
          dedupeKey: d.dedupeKey || docSnap.id,
          createdAt: toIsoTimestamp(d.createdAt),
          updatedAt: toIsoTimestamp(d.updatedAt),
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function createNotificationDoc(
  uid: string,
  notif: Omit<PersistentNotification, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const path = `users/${uid}/notifications/${notif.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'notifications', notif.id), {
      ownerId: uid,
      title: notif.title.slice(0, 120) || 'System Notice',
      message: notif.message.slice(0, 600) || 'Update recorded',
      category: notif.category,
      severity: notif.severity,
      read: notif.read,
      dedupeKey: notif.dedupeKey.slice(0, 128) || notif.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markNotificationReadDoc(
  uid: string,
  notificationId: string,
  read = true
): Promise<void> {
  const path = `users/${uid}/notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notificationId), {
      read,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNotificationDoc(uid: string, notificationId: string): Promise<void> {
  const path = `users/${uid}/notifications/${notificationId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notifications', notificationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createPaperTradeDoc(uid: string, trade: Omit<PaperTrade, 'createdAt' | 'updatedAt'>): Promise<void> {
  const path = `users/${uid}/paperTrades/${trade.id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      mode: trade.mode,
      instrument: trade.instrument,
      contractSymbol: trade.contractSymbol.slice(0, 64),
      segment: trade.segment,
      optionType: trade.optionType,
      strike: trade.strike,
      expiry: trade.expiry.slice(0, 32),
      side: trade.side,
      quantity: trade.quantity,
      lotSize: trade.lotSize,
      entryPrice: trade.entryPrice,
      exitPrice: trade.exitPrice,
      stopLoss: trade.stopLoss,
      targetPrice: trade.targetPrice,
      partialExitsCount: trade.partialExitsCount,
      status: trade.status,
      grossPnl: trade.grossPnl,
      transactionCosts: trade.transactionCosts,
      netPnl: trade.netPnl,
      strategyTag: trade.strategyTag.slice(0, 80),
      notes: trade.notes.slice(0, 1000),
      isDemoData: trade.isDemoData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (trade.strategyId) payload.strategyId = trade.strategyId.slice(0, 64);
    if (trade.aiCouncilRecommendation !== undefined) {
      payload.aiCouncilRecommendation = trade.aiCouncilRecommendation
        ? trade.aiCouncilRecommendation.slice(0, 300)
        : null;
    }
    if (trade.dataSource) payload.dataSource = trade.dataSource.slice(0, 120);
    if (trade.exchangeTimestamp !== undefined) payload.exchangeTimestamp = trade.exchangeTimestamp ? trade.exchangeTimestamp.slice(0, 64) : null;
    if (trade.signalGeneratedAt !== undefined) payload.signalGeneratedAt = trade.signalGeneratedAt ? trade.signalGeneratedAt.slice(0, 64) : null;
    if (trade.recommendationAt !== undefined) payload.recommendationAt = trade.recommendationAt ? trade.recommendationAt.slice(0, 64) : null;
    if (trade.validationAt !== undefined) payload.validationAt = trade.validationAt ? trade.validationAt.slice(0, 64) : null;
    if (trade.entryExecutedAt !== undefined) payload.entryExecutedAt = trade.entryExecutedAt ? trade.entryExecutedAt.slice(0, 64) : null;
    if (trade.exitExecutedAt !== undefined) payload.exitExecutedAt = trade.exitExecutedAt ? trade.exitExecutedAt.slice(0, 64) : null;
    if (trade.holdingDurationSec !== undefined) payload.holdingDurationSec = trade.holdingDurationSec ?? null;
    if (trade.exitReason !== undefined) payload.exitReason = trade.exitReason ? trade.exitReason.slice(0, 200) : null;
    if (trade.slippageApplied !== undefined) payload.slippageApplied = trade.slippageApplied ?? null;

    await setDoc(doc(db, 'users', uid, 'paperTrades', trade.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePaperTradeDoc(
  uid: string,
  tradeId: string,
  updates: Partial<
    Pick<
      PaperTrade,
      | 'quantity'
      | 'exitPrice'
      | 'stopLoss'
      | 'targetPrice'
      | 'partialExitsCount'
      | 'status'
      | 'grossPnl'
      | 'transactionCosts'
      | 'netPnl'
      | 'exitExecutedAt'
      | 'holdingDurationSec'
      | 'exitReason'
      | 'notes'
    >
  >
): Promise<void> {
  const path = `users/${uid}/paperTrades/${tradeId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    for (const [k, v] of Object.entries(updates)) {
      if (v !== undefined) clean[k] = v;
    }
    if (typeof updates.notes === 'string') clean.notes = updates.notes.slice(0, 1000);
    if (typeof updates.exitReason === 'string') clean.exitReason = updates.exitReason.slice(0, 200);
    if (typeof updates.exitExecutedAt === 'string') clean.exitExecutedAt = updates.exitExecutedAt.slice(0, 64);

    await updateDoc(doc(db, 'users', uid, 'paperTrades', tradeId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePaperTradeDoc(uid: string, tradeId: string): Promise<void> {
  const path = `users/${uid}/paperTrades/${tradeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'paperTrades', tradeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeStrategyAccounts(
  uid: string,
  onData: (accounts: StrategyCapitalAccount[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/strategyAccounts`;
  const q = query(collection(db, 'users', uid, 'strategyAccounts'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list: StrategyCapitalAccount[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          ownerId: d.ownerId,
          strategyId: d.strategyId || docSnap.id,
          strategyName: d.strategyName,
          initialCapital: Number(d.initialCapital ?? 100000),
          availableBalance: Number(d.availableBalance ?? 0),
          committedCapital: Number(d.committedCapital ?? 0),
          realizedPnl: Number(d.realizedPnl ?? 0),
          unrealizedPnl: Number(d.unrealizedPnl ?? 0),
          equity: Number(d.equity ?? 100000),
          peakEquity: Number(d.peakEquity ?? 100000),
          maxDrawdown: Number(d.maxDrawdown ?? 0),
          maxDrawdownPct: Number(d.maxDrawdownPct ?? 0),
          exposurePct: Number(d.exposurePct ?? 0),
          openLots: Number(d.openLots ?? 0),
          totalTrades: Number(d.totalTrades ?? 0),
          wins: Number(d.wins ?? 0),
          isBankrupt: Boolean(d.isBankrupt),
          bankruptAt: d.bankruptAt ?? null,
          bankruptcyThreshold: Number(d.bankruptcyThreshold ?? 0),
          initializedAt: toIsoTimestamp(d.initializedAt),
          updatedAt: toIsoTimestamp(d.updatedAt),
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function initializeStrategyAccountsOnce(
  uid: string,
  specs: Array<{ id: string; name: string }>
): Promise<boolean> {
  const colPath = `users/${uid}/strategyAccounts`;
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'users', uid, 'strategyAccounts'), where('ownerId', '==', uid))
    );
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    let createdAny = false;
    for (const spec of specs) {
      if (existingIds.has(spec.id)) continue;
      await setDoc(doc(db, 'users', uid, 'strategyAccounts', spec.id), {
        ownerId: uid,
        strategyId: spec.id,
        strategyName: spec.name.slice(0, 120),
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
        initializedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      createdAny = true;
    }
    return createdAny;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, colPath);
  }
}

export async function updateStrategyAccountDoc(
  uid: string,
  strategyId: string,
  updates: Partial<
    Pick<
      StrategyCapitalAccount,
      | 'availableBalance'
      | 'committedCapital'
      | 'realizedPnl'
      | 'unrealizedPnl'
      | 'equity'
      | 'peakEquity'
      | 'maxDrawdown'
      | 'maxDrawdownPct'
      | 'exposurePct'
      | 'openLots'
      | 'totalTrades'
      | 'wins'
      | 'isBankrupt'
      | 'bankruptAt'
    >
  >
): Promise<void> {
  const path = `users/${uid}/strategyAccounts/${strategyId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    for (const [k, v] of Object.entries(updates)) {
      if (v !== undefined) clean[k] = v;
    }
    await updateDoc(doc(db, 'users', uid, 'strategyAccounts', strategyId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeAutoTradeConfig(
  uid: string,
  onData: (config: AutoTradeSystemConfig | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/autoTradeConfig/default`;
  return onSnapshot(
    doc(db, 'users', uid, 'autoTradeConfig', 'default'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        ownerId: d.ownerId,
        authorityMode: d.authorityMode === 'AI_COUNCIL' ? 'AI_COUNCIL' : 'INDEPENDENT_STRATEGY',
        selectedStrategyId: d.selectedStrategyId || 'ALL',
        instrumentScope: d.instrumentScope || 'BOTH',
        lotsPerTrade: Number(d.lotsPerTrade ?? 1),
        maxConcurrentLotsPerStrategy: Number(d.maxConcurrentLotsPerStrategy ?? 2),
        autoStartEnabled: Boolean(d.autoStartEnabled),
        capitalInitializedOnce: Boolean(d.capitalInitializedOnce),
        initializedAt: toIsoTimestamp(d.initializedAt),
        updatedAt: toIsoTimestamp(d.updatedAt),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function ensureAutoTradeConfigOnce(
  uid: string,
  defaults: Omit<AutoTradeSystemConfig, 'ownerId' | 'initializedAt' | 'updatedAt'>
): Promise<void> {
  const path = `users/${uid}/autoTradeConfig/default`;
  const ref = doc(db, 'users', uid, 'autoTradeConfig', 'default');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    await setDoc(ref, {
      ownerId: uid,
      authorityMode: defaults.authorityMode,
      selectedStrategyId: defaults.selectedStrategyId.slice(0, 64),
      instrumentScope: defaults.instrumentScope,
      lotsPerTrade: defaults.lotsPerTrade,
      maxConcurrentLotsPerStrategy: defaults.maxConcurrentLotsPerStrategy,
      autoStartEnabled: defaults.autoStartEnabled,
      capitalInitializedOnce: defaults.capitalInitializedOnce,
      initializedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAutoTradeConfigDoc(
  uid: string,
  updates: Partial<
    Pick<
      AutoTradeSystemConfig,
      | 'authorityMode'
      | 'selectedStrategyId'
      | 'instrumentScope'
      | 'lotsPerTrade'
      | 'maxConcurrentLotsPerStrategy'
      | 'autoStartEnabled'
      | 'capitalInitializedOnce'
    >
  >
): Promise<void> {
  const path = `users/${uid}/autoTradeConfig/default`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    for (const [k, v] of Object.entries(updates)) {
      if (v !== undefined) clean[k] = v;
    }
    await updateDoc(doc(db, 'users', uid, 'autoTradeConfig', 'default'), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeDecisionLogs(
  uid: string,
  onData: (logs: DecisionLog[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/decisionLogs`;
  const q = query(
    collection(db, 'users', uid, 'decisionLogs'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: DecisionLog[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerId: d.ownerId,
          instrument: d.instrument,
          timeframe: d.timeframe,
          verdict: d.verdict,
          directionalScore: d.directionalScore,
          strategyQualityScore: d.strategyQualityScore,
          executionQualityScore: d.executionQualityScore,
          wasTraded: Boolean(d.wasTraded),
          linkedTradeId: d.linkedTradeId || '',
          outcomeStatus: d.outcomeStatus,
          dataQualityFlag: d.dataQualityFlag,
          reasoningSummary: d.reasoningSummary,
          lessonsNote: d.lessonsNote || '',
          strategyVersion: d.strategyVersion,
          createdAt: toIsoTimestamp(d.createdAt),
          updatedAt: toIsoTimestamp(d.updatedAt),
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function createDecisionLogDoc(uid: string, entry: Omit<DecisionLog, 'createdAt' | 'updatedAt'>): Promise<void> {
  const path = `users/${uid}/decisionLogs/${entry.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'decisionLogs', entry.id), {
      ownerId: uid,
      instrument: entry.instrument,
      timeframe: entry.timeframe,
      verdict: entry.verdict,
      directionalScore: entry.directionalScore,
      strategyQualityScore: entry.strategyQualityScore,
      executionQualityScore: entry.executionQualityScore,
      wasTraded: entry.wasTraded,
      linkedTradeId: entry.linkedTradeId.slice(0, 128),
      outcomeStatus: entry.outcomeStatus,
      dataQualityFlag: entry.dataQualityFlag.slice(0, 64),
      reasoningSummary: entry.reasoningSummary.slice(0, 2000),
      lessonsNote: entry.lessonsNote.slice(0, 1000),
      strategyVersion: entry.strategyVersion.slice(0, 32),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDecisionLogDoc(
  uid: string,
  decisionId: string,
  updates: Partial<Pick<DecisionLog, 'wasTraded' | 'linkedTradeId' | 'outcomeStatus' | 'lessonsNote'>>
): Promise<void> {
  const path = `users/${uid}/decisionLogs/${decisionId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'decisionLogs', decisionId), {
      ...updates,
      ...(updates.lessonsNote !== undefined ? { lessonsNote: updates.lessonsNote.slice(0, 1000) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createAuditRunDoc(uid: string, run: Omit<AuditRun, 'createdAt'>): Promise<void> {
  const path = `users/${uid}/auditRuns/${run.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'auditRuns', run.id), {
      ownerId: uid,
      softwareVersion: run.softwareVersion.slice(0, 32),
      strategyVersion: run.strategyVersion.slice(0, 32),
      passedCount: run.passedCount,
      failedCount: run.failedCount,
      criticalBlocked: run.criticalBlocked,
      summary: run.summary.slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAuditRuns(
  uid: string,
  onData: (runs: AuditRun[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/auditRuns`;
  const q = query(
    collection(db, 'users', uid, 'auditRuns'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: AuditRun[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerId: d.ownerId,
          softwareVersion: d.softwareVersion,
          strategyVersion: d.strategyVersion,
          passedCount: d.passedCount,
          failedCount: d.failedCount,
          criticalBlocked: Boolean(d.criticalBlocked),
          summary: d.summary,
          createdAt: toIsoTimestamp(d.createdAt),
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function createHistoricalSnapshotDoc(
  uid: string,
  snap: Omit<HistoricalSnapshot, 'createdAt'>
): Promise<void> {
  const path = `users/${uid}/historicalSnapshots/${snap.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'historicalSnapshots', snap.id), {
      ownerId: uid,
      datasetName: snap.datasetName.slice(0, 120),
      instrument: snap.instrument,
      timeframe: snap.timeframe,
      dataOrigin: snap.dataOrigin,
      recordCount: snap.recordCount,
      schemaVersion: snap.schemaVersion.slice(0, 32),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeHistoricalSnapshots(
  uid: string,
  onData: (snaps: HistoricalSnapshot[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/historicalSnapshots`;
  const q = query(
    collection(db, 'users', uid, 'historicalSnapshots'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: HistoricalSnapshot[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerId: d.ownerId,
          datasetName: d.datasetName,
          instrument: d.instrument,
          timeframe: d.timeframe,
          dataOrigin: d.dataOrigin,
          recordCount: d.recordCount,
          schemaVersion: d.schemaVersion,
          createdAt: toIsoTimestamp(d.createdAt),
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}
