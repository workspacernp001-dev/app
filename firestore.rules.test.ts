/**
 * Security Rules Adversarial Test Specification ("Dirty Dozen")
 * Documents the 12 adversarial payloads validated against firestore.rules.
 */
export interface AdversarialPayloadCase {
  id: string;
  title: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialPayloadCase[] = [
  {
    id: 'DD-01',
    title: 'Unauthenticated read on user workspace',
    operation: 'get',
    path: '/users/user_abc',
    auth: null,
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    title: 'Cross-user PII read attempt',
    operation: 'get',
    path: '/users/user_abc',
    auth: { uid: 'attacker_999', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    title: 'Unverified email workspace write',
    operation: 'create',
    path: '/users/user_abc',
    auth: { uid: 'user_abc', email_verified: false },
    payload: { uid: 'user_abc', email: 'unverified@example.com' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    title: 'Shadow field injection on PaperTrade create',
    operation: 'create',
    path: '/users/user_abc/paperTrades/trade_1',
    auth: { uid: 'user_abc', email_verified: true },
    payload: { ownerId: 'user_abc', isAdminApproved: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    title: 'Identity spoofing in subcollection',
    operation: 'create',
    path: '/users/user_abc/paperTrades/trade_2',
    auth: { uid: 'user_abc', email_verified: true },
    payload: { ownerId: 'victim_xyz', mode: 'manual' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    title: 'Client-spoofed createdAt timestamp',
    operation: 'create',
    path: '/users/user_abc/paperTrades/trade_3',
    auth: { uid: 'user_abc', email_verified: true },
    payload: { ownerId: 'user_abc', createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    title: 'Post-close terminal mutation on CLOSED paper trade',
    operation: 'update',
    path: '/users/user_abc/paperTrades/trade_closed',
    auth: { uid: 'user_abc', email_verified: true },
    payload: { status: 'OPEN', netPnl: 999999 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    title: 'ID poisoning attack with disallowed characters',
    operation: 'create',
    path: '/users/user_abc/paperTrades/bad$id..123',
    auth: { uid: 'user_abc', email_verified: true },
    payload: { ownerId: 'user_abc' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    title: 'Resource exhaustion via oversized notes string',
    operation: 'create',
    path: '/users/user_abc/paperTrades/trade_4',
    auth: { uid: 'user_abc', email_verified: true },
    payload: { ownerId: 'user_abc', notes: 'x'.repeat(2500) },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    title: 'Invalid trading mode injection (live broker order)',
    operation: 'create',
    path: '/users/user_abc/paperTrades/trade_5',
    auth: { uid: 'user_abc', email_verified: true },
    payload: { ownerId: 'user_abc', mode: 'live_broker_order' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    title: 'Immutable ownerId modification on DecisionLog update',
    operation: 'update',
    path: '/users/user_abc/decisionLogs/dec_1',
    auth: { uid: 'user_abc', email_verified: true },
    payload: { ownerId: 'other_user', lessonsNote: 'tampered' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    title: 'Blanket collection list attempt on /users',
    operation: 'list',
    path: '/users',
    auth: { uid: 'user_abc', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-13',
    title: 'Cross-user notification read / injection attempt',
    operation: 'create',
    path: '/users/user_abc/notifications/notif_1',
    auth: { uid: 'attacker_999', email_verified: true },
    payload: { ownerId: 'user_abc', title: 'Spoofed', severity: 'CRITICAL' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-14',
    title: 'Immutable notification message tampering on read-toggle update',
    operation: 'update',
    path: '/users/user_abc/notifications/notif_1',
    auth: { uid: 'user_abc', email_verified: true },
    payload: { read: true, message: 'Tampered alert message' },
    expectedResult: 'PERMISSION_DENIED',
  },
];
