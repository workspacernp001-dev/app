# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document in `/users/{userId}` and its subcollections (`paperTrades`, `decisionLogs`, `auditRuns`, `historicalSnapshots`) is readable and writable ONLY by the authenticated, email-verified user whose `request.auth.uid == userId`.
2. **PII Isolation**: User email addresses reside exclusively inside `/users/{userId}` and can never be read or listed by any other user.
3. **Immutable Ownership & Creation Timestamps**: `uid` / `ownerId` and `createdAt` cannot be modified after document creation; `createdAt` and `updatedAt` must equal `request.time`.
4. **Terminal State Locking**: Once a `PaperTrade` transitions to `status == 'CLOSED'`, no further mutations are permitted via client writes.
5. **Strict Key & Type Enforcement**: All writes enforce `hasAll` and `hasOnly` key allowlists, enum membership, numeric bounds, and string `.size()` limits to prevent shadow fields and resource exhaustion.
6. **Path ID Hardening**: All document IDs (`userId`, `tradeId`, `decisionId`, `auditId`, `snapshotId`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` characters.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Read on User Workspace**: `get /users/user_abc` with `auth = null`.
2. **Cross-User PII Read**: `get /users/user_abc` with `auth = { uid: 'attacker', email_verified: true }`.
3. **Unverified Email Write**: `create /users/user_abc` with `auth = { uid: 'user_abc', email_verified: false }`.
4. **Shadow Field Injection on Create**: `create /users/user_abc/paperTrades/t1` including extra field `isAdminApproved: true`.
5. **Identity Spoofing in Subcollection**: `create /users/user_abc/paperTrades/t1` where `ownerId: 'victim_xyz'` while `auth.uid == 'user_abc'`.
6. **Client-Spoofed Timestamp**: `create /users/user_abc/paperTrades/t1` where `createdAt` is a hardcoded string instead of `request.time`.
7. **Post-Close Terminal Mutation**: `update /users/user_abc/paperTrades/t_closed` attempting to change `netPnl` or `status` back to `OPEN`.
8. **ID Poisoning Attack**: `create /users/user_abc/paperTrades/bad$id..123` violating `^[a-zA-Z0-9_\-]+$`.
9. **Resource Exhaustion (1MB String)**: `create /users/user_abc/paperTrades/t2` with `notes` > 1000 characters.
10. **Invalid Enum Mode Injection**: `create /users/user_abc/paperTrades/t3` with `mode: 'live_broker_order'`.
11. **Immutable Field Modification**: `update /users/user_abc/decisionLogs/d1` attempting to alter `ownerId` or `createdAt`.
12. **Blanket Collection List Attempt**: `list /users` by any signed-in non-admin user.
