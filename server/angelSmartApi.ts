import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import WebSocket from "ws";
import { buildServerProvenance, isNseMarketOpen } from "./marketProvenance.ts";

const ANGEL_BASE_URL = "https://apiconnect.angelone.in";
const ANGEL_WS_URL = "wss://smartapisocket.angelone.in/smart-stream";
const ANGEL_SCRIP_MASTER_URL =
  "https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json";

interface AngelSession {
  sessionToken: string;
  jwtToken: string;
  feedToken: string;
  refreshToken: string;
  clientCode: string;
  clientName: string;
  createdAt: number;
  expiresAt: number;
}

interface LiveStreamTick {
  token: string;
  exchangeType: number;
  ltp: number;
  seqNum: number;
  exchangeTsMs: number;
  receivedAtMs: number;
  volume?: number;
  oi?: number;
  bestBid?: number | null;
  bestAsk?: number | null;
}

interface StreamManagerState {
  sessionToken: string | null;
  ws: WebSocket | null;
  wsState: "DISCONNECTED" | "CONNECTING" | "CONNECTED" | "RECONNECTING" | "ERROR";
  ticksReceived: number;
  duplicateTicksDropped: number;
  outOfOrderTicksDropped: number;
  missingTickIntervals: number;
  reconnectAttempts: number;
  lastTickAtMs: number | null;
  lastError: string | null;
  subscribedNseTokens: Set<string>;
  subscribedNfoTokens: Set<string>;
  ticksByToken: Map<string, LiveStreamTick>;
  heartbeatTimer: ReturnType<typeof setInterval> | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
}

const streamManagers = new Map<string, StreamManagerState>();

function createEmptyStreamState(sessionToken: string | null = null): StreamManagerState {
  return {
    sessionToken,
    ws: null,
    wsState: "DISCONNECTED",
    ticksReceived: 0,
    duplicateTicksDropped: 0,
    outOfOrderTicksDropped: 0,
    missingTickIntervals: 0,
    reconnectAttempts: 0,
    lastTickAtMs: null,
    lastError: null,
    subscribedNseTokens: new Set(["99926000", "99926009"]),
    subscribedNfoTokens: new Set(),
    ticksByToken: new Map(),
    heartbeatTimer: null,
    reconnectTimer: null,
  };
}

function getOrCreateStreamState(sessionToken: string): StreamManagerState {
  let state = streamManagers.get(sessionToken);
  if (!state) {
    state = createEmptyStreamState(sessionToken);
    streamManagers.set(sessionToken, state);
  }
  return state;
}

function getFreshStreamTick(
  state: StreamManagerState | undefined,
  token: string,
  nowMs = Date.now()
): LiveStreamTick | undefined {
  if (!state) return undefined;
  const tick = state.ticksByToken.get(token);
  if (!tick) return undefined;
  if (isNseMarketOpen(nowMs) && nowMs - tick.receivedAtMs > 15_000) {
    return undefined;
  }
  return tick;
}

interface ScripMasterRow {
  token: string;
  symbol: string;
  name: string;
  expiry: string;
  strike: string;
  lotsize: string;
  instrumenttype: string;
  exch_seg: string;
  tick_size: string;
}

interface ParsedScrip {
  token: string;
  symbol: string;
  name: "NIFTY" | "BANKNIFTY";
  expiry: string;
  expiryMs: number;
  strike: number;
  optionType: "CE" | "PE" | "FUT";
  lotSize: number;
  instrumentType: "FUTIDX" | "OPTIDX";
}

interface ScripCache {
  fetchedAt: number;
  NIFTY: {
    futures: ParsedScrip[];
    options: ParsedScrip[];
    expiries: string[];
  };
  BANKNIFTY: {
    futures: ParsedScrip[];
    options: ParsedScrip[];
    expiries: string[];
  };
}

interface CompletedOAuthHandoff {
  sessionToken: string;
  clientCodeMasked: string;
  clientName: string;
  createdAt: number;
}

const pendingOAuthStates = new Map<string, number>();
const completedHandoffs = new Map<string, CompletedOAuthHandoff>();
const angelSessions = new Map<string, AngelSession>();
let scripCache: ScripCache | null = null;

const MONTH_INDEX: Record<string, number> = {
  JAN: 0,
  FEB: 1,
  MAR: 2,
  APR: 3,
  MAY: 4,
  JUN: 5,
  JUL: 6,
  AUG: 7,
  SEP: 8,
  OCT: 9,
  NOV: 10,
  DEC: 11,
};

function parseAngelExpiryMs(expiryStr: string): number {
  const m = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(expiryStr.trim().toUpperCase());
  if (!m) return Number.MAX_SAFE_INTEGER;
  const day = Number(m[1]);
  const mon = MONTH_INDEX[m[2]];
  const yr = Number(m[3]);
  if (mon === undefined) return Number.MAX_SAFE_INTEGER;
  // Market close 15:30 IST on expiry day (~10:00 UTC)
  return Date.UTC(yr, mon, day, 10, 0, 0);
}

function daysToExpiryFromMs(expiryMs: number): number {
  const diffDays = Math.ceil((expiryMs - Date.now()) / (24 * 60 * 60 * 1000));
  return Math.max(1, diffDays);
}

function getApiKey(): string | null {
  const key = process.env.ANGEL_ONE_API_KEY?.trim();
  if (!key || key === "MY_ANGEL_ONE_API_KEY") return null;
  return key;
}

function hasHeadlessTotpSecrets(): boolean {
  return Boolean(
    getApiKey() &&
      process.env.ANGEL_ONE_CLIENT_CODE?.trim() &&
      process.env.ANGEL_ONE_MPIN?.trim() &&
      process.env.ANGEL_ONE_TOTP_SECRET?.trim()
  );
}

function maskClientCode(code: string): string {
  const c = code.trim();
  if (!c) return "Verified";
  if (c.length <= 3) return `${c[0]}***`;
  return `${c.slice(0, 2)}***${c.slice(-2)}`;
}

// Pure RFC 6238 Base32 TOTP generator using Node crypto (zero external deps)
function generateBase32Totp(base32Secret: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = base32Secret.toUpperCase().replace(/[\s=-]/g, "");
  let bits = "";
  for (const ch of cleaned) {
    const val = alphabet.indexOf(ch);
    if (val === -1) {
      throw new Error("Invalid Base32 character in ANGEL_ONE_TOTP_SECRET.");
    }
    bits += val.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  const keyBuf = Buffer.from(bytes);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", keyBuf).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

function buildSmartApiHeaders(apiKey: string, jwtToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "X-UserType": "USER",
    "X-SourceID": "WEB",
    "X-ClientLocalIP": "127.0.0.1",
    "X-ClientPublicIP": "127.0.0.1",
    "X-MACAddress": "00:00:00:00:00:00",
    "X-PrivateKey": apiKey,
  };
  if (jwtToken) {
    headers["Authorization"] = `Bearer ${jwtToken}`;
  }
  return headers;
}

function getBearerSession(req: Request): AngelSession | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  const session = angelSessions.get(token) ?? null;
  if (session && Date.now() > session.expiresAt && !session.refreshToken) {
    angelSessions.delete(token);
    return null;
  }
  return session;
}

// Per-API-endpoint rate-limit queue (prevents AB1019 / 429 burst rejections)
let restQueueChain: Promise<unknown> = Promise.resolve();
let lastRestDispatchMs = 0;
let rateLimiterQueued = 0;

function enqueueRateLimited<T>(minIntervalMs: number, task: () => Promise<T>): Promise<T> {
  rateLimiterQueued += 1;
  const next = restQueueChain.then(async () => {
    const elapsed = Date.now() - lastRestDispatchMs;
    if (elapsed < minIntervalMs) {
      await new Promise((r) => setTimeout(r, minIntervalMs - elapsed));
    }
    lastRestDispatchMs = Date.now();
    try {
      return await task();
    } finally {
      rateLimiterQueued = Math.max(0, rateLimiterQueued - 1);
    }
  });
  restQueueChain = next.catch(() => undefined);
  return next;
}

async function fetchJsonWithTimeout<T>(url: string, init: RequestInit, timeoutMs = 12000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`Angel One returned HTTP ${res.status}: ${text.slice(0, 180)}`);
    }
    if (!res.ok) {
      const msg =
        (parsed as { message?: string; errorcode?: string })?.message || `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return parsed as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAngelWithRateLimit<T>(
  url: string,
  init: RequestInit,
  minIntervalMs = 280,
  timeoutMs = 12000
): Promise<T> {
  return enqueueRateLimited(minIntervalMs, async () => {
    try {
      return await fetchJsonWithTimeout<T>(url, init, timeoutMs);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/429|AB1019|rate|too many/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 900));
        return fetchJsonWithTimeout<T>(url, init, timeoutMs);
      }
      throw err;
    }
  });
}

async function refreshSessionTokenIfNeeded(
  apiKey: string,
  session: AngelSession,
  force = false
): Promise<boolean> {
  const remainingMs = session.expiresAt - Date.now();
  if (!force && remainingMs > 30 * 60 * 1000) return true;
  if (!session.refreshToken) return remainingMs > 0;
  try {
    const resp = await fetchJsonWithTimeout<{
      status?: boolean;
      data?: { jwtToken?: string; refreshToken?: string; feedToken?: string };
    }>(
      `${ANGEL_BASE_URL}/rest/auth/angelbroking/jwt/v1/generateTokens`,
      {
        method: "POST",
        headers: buildSmartApiHeaders(apiKey, session.jwtToken),
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      },
      9000
    );
    if (resp?.status && resp.data?.jwtToken) {
      session.jwtToken = resp.data.jwtToken;
      if (resp.data.refreshToken) session.refreshToken = resp.data.refreshToken;
      if (resp.data.feedToken) session.feedToken = resp.data.feedToken;
      session.expiresAt = Date.now() + 10 * 60 * 60 * 1000;
      return true;
    }
  } catch {
    // Caller checks session expiry
  }
  return false;
}

function stopSmartStream(sessionToken?: string) {
  if (!sessionToken) return;
  const state = streamManagers.get(sessionToken);
  if (!state) return;
  if (state.heartbeatTimer) {
    clearInterval(state.heartbeatTimer);
    state.heartbeatTimer = null;
  }
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
  if (state.ws) {
    try {
      state.ws.terminate();
    } catch {
      // ignore
    }
    state.ws = null;
  }
  state.wsState = "DISCONNECTED";
  state.sessionToken = null;
  streamManagers.delete(sessionToken);
}

function sendStreamSubscription(state: StreamManagerState) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
  const tokenList: Array<{ exchangeType: number; tokens: string[] }> = [];
  if (state.subscribedNseTokens.size > 0) {
    tokenList.push({ exchangeType: 1, tokens: Array.from(state.subscribedNseTokens) });
  }
  if (state.subscribedNfoTokens.size > 0) {
    tokenList.push({
      exchangeType: 2,
      tokens: Array.from(state.subscribedNfoTokens).slice(0, 60),
    });
  }
  if (tokenList.length === 0) return;
  state.ws.send(
    JSON.stringify({
      correlationID: "indideriv_sub",
      action: 1,
      params: { mode: 2, tokenList },
    })
  );
}

function parseSmartStreamBinaryPacket(state: StreamManagerState, buf: Buffer) {
  // SmartAPI v2 Binary Packet:
  // byte 0 = mode (1=LTP, 2=Quote, 3=SnapQuote)
  // byte 1 = exchangeType (1=NSE_CM, 2=NSE_FO)
  // bytes 2..26 = token ASCII zero-terminated (25 bytes)
  // bytes 27..34 = sequenceNumber (int64 LE)
  // bytes 35..42 = exchangeTimestamp (int64 LE, ms)
  // bytes 43..50 = ltp (int64 LE, paise -> /100)
  if (buf.length < 51) return;
  const mode = buf.readUInt8(0);
  const exchangeType = buf.readUInt8(1);
  const rawToken = buf.subarray(2, 27).toString("utf8").replace(/\0/g, "").trim();
  if (!rawToken) return;
  const seqNum = Number(buf.readBigInt64LE(27));
  const exchangeTsMs = Number(buf.readBigInt64LE(35));
  const ltpRaw = Number(buf.readBigInt64LE(43));
  const ltp = Number((ltpRaw / 100).toFixed(2));
  if (!Number.isFinite(ltp) || ltp <= 0) return;

  const prev = state.ticksByToken.get(rawToken);
  const nowMs = Date.now();
  if (prev) {
    if (exchangeTsMs === prev.exchangeTsMs && seqNum === prev.seqNum) {
      state.duplicateTicksDropped += 1;
      return;
    }
    if (exchangeTsMs < prev.exchangeTsMs) {
      state.outOfOrderTicksDropped += 1;
      return;
    }
    if (isNseMarketOpen(nowMs) && nowMs - prev.receivedAtMs > 15_000) {
      state.missingTickIntervals += 1;
    }
  }

  let volume: number | undefined;
  let oi: number | undefined;
  if (mode >= 2 && buf.length >= 123) {
    volume = Number(buf.readBigInt64LE(67));
  }
  if (mode >= 3 && buf.length >= 147) {
    oi = Number(buf.readBigInt64LE(131));
  }

  state.ticksReceived += 1;
  state.lastTickAtMs = nowMs;
  state.ticksByToken.set(rawToken, {
    token: rawToken,
    exchangeType,
    ltp,
    seqNum,
    exchangeTsMs,
    receivedAtMs: nowMs,
    volume,
    oi,
    bestBid: null,
    bestAsk: null,
  });
}

function startSmartStream(apiKey: string, session: AngelSession) {
  stopSmartStream(session.sessionToken);
  const state = getOrCreateStreamState(session.sessionToken);
  if (!session.feedToken || !session.jwtToken || !session.clientCode) {
    state.wsState = "ERROR";
    state.lastError = "Missing feedToken/clientCode for SmartStream WebSocket.";
    return;
  }

  state.sessionToken = session.sessionToken;
  state.wsState = "CONNECTING";
  state.lastError = null;

  const openWs = () => {
    const activeSession = angelSessions.get(session.sessionToken);
    if (!activeSession) {
      stopSmartStream(session.sessionToken);
      return;
    }
    try {
      const ws = new WebSocket(ANGEL_WS_URL, {
        headers: {
          Authorization: activeSession.jwtToken,
          "x-api-key": apiKey,
          "x-client-code": activeSession.clientCode,
          "x-feed-token": activeSession.feedToken,
        },
      });
      state.ws = ws;

      ws.on("open", () => {
        state.wsState = "CONNECTED";
        state.reconnectAttempts = 0;
        state.lastError = null;
        sendStreamSubscription(state);
        if (state.heartbeatTimer) clearInterval(state.heartbeatTimer);
        state.heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send("ping");
          }
        }, 28_000);
      });

      ws.on("message", (data: unknown) => {
        if (Buffer.isBuffer(data)) {
          parseSmartStreamBinaryPacket(state, data);
        } else if (Array.isArray(data)) {
          parseSmartStreamBinaryPacket(state, Buffer.concat(data as Buffer[]));
        }
      });

      ws.on("error", (err: Error) => {
        state.lastError = err.message;
        state.wsState = "ERROR";
      });

      ws.on("close", () => {
        if (state.heartbeatTimer) {
          clearInterval(state.heartbeatTimer);
          state.heartbeatTimer = null;
        }
        if (state.sessionToken !== session.sessionToken || !angelSessions.has(session.sessionToken)) {
          return;
        }
        if (state.reconnectAttempts < 5) {
          state.reconnectAttempts += 1;
          state.wsState = "RECONNECTING";
          const delayMs = Math.min(30_000, 1500 * Math.pow(2, state.reconnectAttempts - 1));
          state.reconnectTimer = setTimeout(openWs, delayMs);
        } else {
          state.wsState = "DISCONNECTED";
        }
      });
    } catch (err) {
      state.wsState = "ERROR";
      state.lastError = err instanceof Error ? err.message : String(err);
    }
  };

  openWs();
}

function getStreamStatusPayload(sessionToken?: string | null) {
  const state = sessionToken ? streamManagers.get(sessionToken) : undefined;
  if (!state) {
    return {
      wsState: "DISCONNECTED" as const,
      ticksReceived: 0,
      duplicateTicksDropped: 0,
      outOfOrderTicksDropped: 0,
      missingTickIntervals: 0,
      reconnectAttempts: 0,
      lastTickAt: null,
      lastError: null,
      subscribedTokensCount: 0,
      staleTokens: [],
    };
  }
  const nowMs = Date.now();
  const marketOpen = isNseMarketOpen(nowMs);
  const staleTokens: string[] = [];
  if (marketOpen) {
    for (const [tok, tick] of state.ticksByToken.entries()) {
      if (nowMs - tick.receivedAtMs > 15_000) staleTokens.push(tok);
    }
  }
  return {
    wsState: state.wsState,
    ticksReceived: state.ticksReceived,
    duplicateTicksDropped: state.duplicateTicksDropped,
    outOfOrderTicksDropped: state.outOfOrderTicksDropped,
    missingTickIntervals: state.missingTickIntervals,
    reconnectAttempts: state.reconnectAttempts,
    lastTickAt: state.lastTickAtMs ? new Date(state.lastTickAtMs).toISOString() : null,
    lastError: state.lastError,
    subscribedTokensCount:
      state.subscribedNseTokens.size + state.subscribedNfoTokens.size,
    staleTokens,
  };
}

async function getScripMaster(): Promise<ScripCache> {
  const now = Date.now();
  if (scripCache && now - scripCache.fetchedAt < 12 * 60 * 60 * 1000) {
    return scripCache;
  }

  const rows = await fetchJsonWithTimeout<ScripMasterRow[]>(
    ANGEL_SCRIP_MASTER_URL,
    { method: "GET" },
    20000
  );

  const todayMidnightMs = Date.now() - 12 * 60 * 60 * 1000;
  const parsed: ParsedScrip[] = [];

  for (const r of rows) {
    if (
      r.exch_seg === "NFO" &&
      (r.name === "NIFTY" || r.name === "BANKNIFTY") &&
      (r.instrumenttype === "FUTIDX" || r.instrumenttype === "OPTIDX")
    ) {
      const expiryMs = parseAngelExpiryMs(r.expiry);
      if (expiryMs < todayMidnightMs) continue;
      const optionType: "CE" | "PE" | "FUT" =
        r.instrumenttype === "FUTIDX"
          ? "FUT"
          : r.symbol.endsWith("PE")
          ? "PE"
          : "CE";
      const strikeNum =
        r.instrumenttype === "OPTIDX" ? Math.round(Number(r.strike) / 100) : 0;

      parsed.push({
        token: r.token,
        symbol: r.symbol,
        name: r.name,
        expiry: r.expiry.toUpperCase(),
        expiryMs,
        strike: strikeNum,
        optionType,
        lotSize: Math.max(1, Number(r.lotsize) || (r.name === "NIFTY" ? 65 : 30)),
        instrumentType: r.instrumenttype,
      });
    }
  }

  const buildBucket = (inst: "NIFTY" | "BANKNIFTY") => {
    const futures = parsed
      .filter((x) => x.name === inst && x.instrumentType === "FUTIDX")
      .sort((a, b) => a.expiryMs - b.expiryMs);
    const options = parsed
      .filter((x) => x.name === inst && x.instrumentType === "OPTIDX")
      .sort((a, b) => a.expiryMs - b.expiryMs || a.strike - b.strike);
    const expiries = Array.from(new Set(options.map((o) => o.expiry)));
    return { futures, options, expiries };
  };

  scripCache = {
    fetchedAt: now,
    NIFTY: buildBucket("NIFTY"),
    BANKNIFTY: buildBucket("BANKNIFTY"),
  };
  return scripCache;
}

// Deterministic fallback BSM Greeks only when SmartAPI optionGreek is unavailable (after hours)
function normCdf(x: number): number {
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + p * absX);
  const y =
    1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX);
  return 0.5 * (1 + sign * y);
}

function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

function fallbackBsm(
  spot: number,
  strike: number,
  dteDays: number,
  ivPct: number,
  type: "CE" | "PE"
) {
  const T = Math.max(1 / 365, dteDays / 365);
  const r = 0.0675;
  const q = 0.012;
  const sigma = Math.max(0.06, ivPct / 100);
  const sqrtT = Math.sqrt(T);
  const d1 =
    (Math.log(spot / strike) + (r - q + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const pdf = normPdf(d1);
  const discQ = Math.exp(-q * T);
  const d2 = d1 - sigma * sqrtT;
  const discR = Math.exp(-r * T);
  const delta = type === "CE" ? discQ * normCdf(d1) : discQ * (normCdf(d1) - 1);
  const gamma = (discQ * pdf) / (spot * sigma * sqrtT);
  const thetaAnnual =
    type === "CE"
      ? -(spot * discQ * pdf * sigma) / (2 * sqrtT) -
        r * strike * discR * normCdf(d2) +
        q * spot * discQ * normCdf(d1)
      : -(spot * discQ * pdf * sigma) / (2 * sqrtT) +
        r * strike * discR * normCdf(-d2) -
        q * spot * discQ * normCdf(-d1);
  const vegaPer1Pct = (spot * discQ * pdf * sqrtT) / 100;
  return {
    delta: Number(delta.toFixed(4)),
    gamma: Number(gamma.toFixed(6)),
    theta: Number((thetaAnnual / 365).toFixed(2)),
    vega: Number(vegaPer1Pct.toFixed(2)),
  };
}

export function isAngelSessionConnected(req?: Request): boolean {
  if (!req) return false;
  return Boolean(getBearerSession(req));
}

function pruneExpiredAngelSessions(nowMs = Date.now()) {
  for (const [tok, sess] of angelSessions.entries()) {
    if (nowMs > sess.expiresAt && !sess.refreshToken) {
      angelSessions.delete(tok);
      stopSmartStream(tok);
    }
  }
  if (angelSessions.size > 100) {
    const oldest = Array.from(angelSessions.values()).sort((a, b) => a.createdAt - b.createdAt);
    for (let i = 0; i < oldest.length - 80; i++) {
      angelSessions.delete(oldest[i].sessionToken);
      stopSmartStream(oldest[i].sessionToken);
    }
  }
}

function resolveCallbackUrl(req: Request): string {
  const fwdHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (fwdHost && !fwdHost.startsWith("localhost") && !fwdHost.startsWith("127.0.0.1")) {
    const fwdProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto = fwdHost.includes(".run.app") ? "https" : fwdProto || req.protocol || "https";
    return `${proto}://${fwdHost}/api/broker/angel/callback`;
  }
  const appUrl = process.env.APP_URL?.replace(/\/$/, "") || "";
  if (appUrl) {
    return `${appUrl}/api/broker/angel/callback`;
  }
  const host = req.get("host")?.trim();
  if (host) {
    const proto = host.includes(".run.app") ? "https" : req.protocol || "http";
    return `${proto}://${host}/api/broker/angel/callback`;
  }
  return "/api/broker/angel/callback";
}

function readCookieValue(req: Request, name: string): string {
  const raw = req.headers.cookie;
  if (!raw) return "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return "";
}

export function registerAngelSmartApiRoutes(app: Express) {
  app.get("/api/broker/angel/status", (req: Request, res: Response) => {
    const apiKey = getApiKey();
    const session = getBearerSession(req);

    res.json({
      broker: "Angel One SmartAPI",
      apiKeyConfigured: Boolean(apiKey),
      totpSecretsConfigured: hasHeadlessTotpSecrets(),
      connected: Boolean(session),
      clientCodeMasked: session ? maskClientCode(session.clientCode) : null,
      clientName: session?.clientName || null,
      connectedAt: session ? new Date(session.createdAt).toISOString() : null,
      expiresAt: session ? new Date(session.expiresAt).toISOString() : null,
      callbackUrl: resolveCallbackUrl(req),
      rateLimiterQueued,
      stream: getStreamStatusPayload(session?.sessionToken),
    });
  });

  app.get("/api/broker/angel/stream-status", (req: Request, res: Response) => {
    const session = getBearerSession(req);
    res.json(getStreamStatusPayload(session?.sessionToken));
  });

  app.post("/api/broker/angel/refresh", async (req: Request, res: Response) => {
    const apiKey = getApiKey();
    const session = getBearerSession(req);
    if (!apiKey || !session) {
      res.status(401).json({ refreshed: false, error: "Not authenticated." });
      return;
    }
    const ok = await refreshSessionTokenIfNeeded(apiKey, session, true);
    if (!ok) {
      res.status(401).json({
        refreshed: false,
        error: "Unable to refresh Angel One token. Re-authentication required.",
      });
      return;
    }
    res.json({
      refreshed: true,
      expiresAt: new Date(session.expiresAt).toISOString(),
    });
  });

  app.get("/api/broker/angel/auth-url", async (req: Request, res: Response) => {
    const apiKey = getApiKey();
    if (!apiKey) {
      res.status(503).json({
        error:
          "ANGEL_ONE_API_KEY is not configured in server Secrets. Add ANGEL_ONE_API_KEY in AI Studio Secrets first.",
        code: "ANGEL_API_KEY_MISSING",
      });
      return;
    }

    // Prune stale states (> 10 mins)
    const now = Date.now();
    for (const [k, ts] of pendingOAuthStates.entries()) {
      if (now - ts > 10 * 60 * 1000) pendingOAuthStates.delete(k);
    }
    if (pendingOAuthStates.size > 500) pendingOAuthStates.clear();

    const state = crypto.randomBytes(24).toString("hex");
    pendingOAuthStates.set(state, now);

    const callbackUrl = resolveCallbackUrl(req);
    const authUrl = `https://smartapi.angelone.in/publisher-login?api_key=${encodeURIComponent(
      apiKey
    )}&redirect_url=${encodeURIComponent(callbackUrl)}&state=${encodeURIComponent(state)}`;

    // Preflight check so users get a clear explanation instead of a broken SmartAPI error popup
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const checkRes = await fetch(authUrl, { signal: controller.signal });
      clearTimeout(timer);
      const html = await checkRes.text();
      if (/Invalid\s+(?:redirect\s+)?url/i.test(html)) {
        pendingOAuthStates.delete(state);
        res.status(422).json({
          code: "ANGEL_INVALID_REDIRECT_URL",
          callbackUrl,
          error: `Angel One SmartAPI rejected the Redirect URL. Set your SmartAPI app Redirect URL to: ${callbackUrl}`,
        });
        return;
      }
      if (/Invalid API Key or App not found/i.test(html)) {
        pendingOAuthStates.delete(state);
        res.status(422).json({
          code: "ANGEL_INVALID_KEY_OR_APP_TYPE",
          callbackUrl,
          error: `Angel One SmartAPI returned "Invalid API Key or App not found" for publisher-login. Ensure your app in smartapi.angelone.in is an active Publisher/My Apps key with Redirect URL set to ${callbackUrl} (Trading-API-only keys require TOTP login, or use the free live Groww NSE feeds already active).`,
        });
        return;
      }
    } catch {
      // Non-fatal: proceed to return authUrl if preflight times out
    }

    res.setHeader(
      "Set-Cookie",
      `angel_oauth_state=${encodeURIComponent(state)}; Path=/; HttpOnly; SameSite=None; Secure; Max-Age=600`
    );
    res.json({ url: authUrl, state, callbackUrl });
  });

  app.get("/api/broker/angel/poll", (req: Request, res: Response) => {
    const state = String(req.query.state || "").trim();
    if (!state || !/^[0-9a-f]{48}$/i.test(state)) {
      res.json({ ready: false });
      return;
    }

    const now = Date.now();
    for (const [k, entry] of completedHandoffs.entries()) {
      if (now - entry.createdAt > 5 * 60 * 1000) completedHandoffs.delete(k);
    }

    const handoff = completedHandoffs.get(state);
    if (!handoff) {
      res.json({ ready: false });
      return;
    }

    // Strictly one-time consumption
    completedHandoffs.delete(state);
    res.json({
      ready: true,
      sessionToken: handoff.sessionToken,
      clientCodeMasked: handoff.clientCodeMasked,
      clientName: handoff.clientName,
    });
  });

  app.get(
    ["/api/broker/angel/callback", "/api/broker/angel/callback/"],
    async (req: Request, res: Response) => {
      const apiKey = getApiKey();
      const rawAuthToken = String(req.query.auth_token || "").trim();
      const authToken = rawAuthToken.replace(/^Bearer\s+/i, "").trim();
      const feedToken = String(req.query.feed_token || "").trim();
      const refreshToken = String(req.query.refresh_token || "").trim();
      const rawQueryState = String(req.query.state || "").trim();
      const queryState =
        rawQueryState && rawQueryState !== "undefined" && rawQueryState !== "null"
          ? rawQueryState
          : "";
      const cookieState = readCookieValue(req, "angel_oauth_state").trim();

      if (!apiKey) {
        res.status(503).send("<p>ANGEL_ONE_API_KEY is not configured on the server.</p>");
        return;
      }

      if (!authToken) {
        res
          .status(400)
          .send("<p>Missing auth_token in Angel One callback. Login may have been cancelled.</p>");
        return;
      }

      // Prune stale pending states (> 10 mins)
      const now = Date.now();
      for (const [k, ts] of pendingOAuthStates.entries()) {
        if (now - ts > 10 * 60 * 1000) pendingOAuthStates.delete(k);
      }

      const matchedExplicitState =
        queryState && pendingOAuthStates.has(queryState)
          ? queryState
          : cookieState && pendingOAuthStates.has(cookieState)
          ? cookieState
          : "";

      let clientCode = "ANGEL";
      let clientName = "Angel One Trader";
      let profileVerified = false;

      try {
        const profile = await fetchJsonWithTimeout<{
          status?: boolean;
          data?: { clientcode?: string; name?: string };
        }>(
          `${ANGEL_BASE_URL}/rest/secure/angelbroking/user/v1/getProfile`,
          {
            method: "GET",
            headers: buildSmartApiHeaders(apiKey, authToken),
          },
          8000
        );
        if (profile?.status && profile?.data) {
          profileVerified = true;
          if (profile.data.clientcode) clientCode = profile.data.clientcode;
          if (profile.data.name) clientName = profile.data.name;
        }
      } catch {
        // Handle below depending on whether explicit state matched
      }

      // Angel One publisher-login & algoTerms omit/stringify `state=undefined` when redirecting.
      // When explicit state is missing, allow completion only if getProfile cryptographically verified
      // the auth_token against our API key OR a recent pending login state exists.
      if (!matchedExplicitState && (!profileVerified || pendingOAuthStates.size !== 1)) {
        res
          .status(400)
          .send(
            "<p>Invalid, ambiguous, or expired SmartAPI state token. Please close this window and click Connect Angel One again.</p>"
          );
        return;
      }

      pruneExpiredAngelSessions(now);
      const sessionToken = crypto.randomBytes(32).toString("hex");
      const newSession: AngelSession = {
        sessionToken,
        jwtToken: authToken,
        feedToken,
        refreshToken,
        clientCode,
        clientName,
        createdAt: Date.now(),
        expiresAt: Date.now() + 10 * 60 * 60 * 1000,
      };
      angelSessions.set(sessionToken, newSession);
      if (feedToken) {
        startSmartStream(apiKey, newSession);
      }

      for (const [k, entry] of completedHandoffs.entries()) {
        if (now - entry.createdAt > 5 * 60 * 1000) completedHandoffs.delete(k);
      }
      if (completedHandoffs.size > 200) completedHandoffs.clear();

      const clientCodeMasked = maskClientCode(clientCode);
      const handoffPayload: CompletedOAuthHandoff = {
        sessionToken,
        clientCodeMasked,
        clientName,
        createdAt: now,
      };

      if (matchedExplicitState) {
        pendingOAuthStates.delete(matchedExplicitState);
        completedHandoffs.set(matchedExplicitState, handoffPayload);
      } else if (pendingOAuthStates.size === 1) {
        const onlyPendingState = Array.from(pendingOAuthStates.keys())[0];
        pendingOAuthStates.delete(onlyPendingState);
        completedHandoffs.set(onlyPendingState, handoffPayload);
      }

      const payloadJson = JSON.stringify({
        type: "ANGEL_AUTH_SUCCESS",
        sessionToken,
        clientCodeMasked,
        clientName,
      }).replace(/</g, "\\u003c");

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.send(`<!doctype html>
<html>
  <head><title>Angel One Connected</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 28px; background: #0f172a; color: #f8fafc; line-height: 1.5;">
    <h2 style="margin: 0 0 8px;">Angel One SmartAPI Connected</h2>
    <p id="status" style="color: #cbd5e1;">Verified ${clientCodeMasked}. Syncing live F&O session with IndiDerivatives...</p>
    <script>
      (function () {
        var msg = ${payloadJson};
        try {
          if (typeof BroadcastChannel !== "undefined") {
            var ch = new BroadcastChannel("angel_smartapi_oauth");
            ch.postMessage(msg);
            setTimeout(function () { ch.close(); }, 300);
          }
        } catch (e) {}
        if (window.opener) {
          try {
            window.opener.postMessage(msg, "*");
          } catch (e) {}
          setTimeout(function () { window.close(); }, 450);
        } else {
          var el = document.getElementById("status");
          if (el) {
            el.textContent = "Angel One SmartAPI is now connected (${clientCodeMasked}). You may close this window/tab and return to IndiDerivatives.";
          }
          setTimeout(function () {
            try { window.close(); } catch (e) {}
          }, 1200);
        }
      })();
    </script>
  </body>
</html>`);
    }
  );

  app.post("/api/broker/angel/login-totp", async (_req: Request, res: Response) => {
    const apiKey = getApiKey();
    const clientCode = process.env.ANGEL_ONE_CLIENT_CODE?.trim();
    const mpin = process.env.ANGEL_ONE_MPIN?.trim();
    const totpSecret = process.env.ANGEL_ONE_TOTP_SECRET?.trim();

    if (!apiKey || !clientCode || !mpin || !totpSecret) {
      res.status(503).json({
        error:
          "Server TOTP secrets (ANGEL_ONE_API_KEY, ANGEL_ONE_CLIENT_CODE, ANGEL_ONE_MPIN, ANGEL_ONE_TOTP_SECRET) are not all configured.",
        code: "ANGEL_TOTP_SECRETS_MISSING",
      });
      return;
    }

    try {
      const totp = generateBase32Totp(totpSecret);
      const loginResp = await fetchJsonWithTimeout<{
        status?: boolean;
        message?: string;
        data?: {
          jwtToken?: string;
          refreshToken?: string;
          feedToken?: string;
        };
      }>(
        `${ANGEL_BASE_URL}/rest/auth/angelbroking/user/v1/loginByPassword`,
        {
          method: "POST",
          headers: buildSmartApiHeaders(apiKey),
          body: JSON.stringify({
            clientcode: clientCode,
            password: mpin,
            totp,
          }),
        },
        10000
      );

      if (!loginResp.status || !loginResp.data?.jwtToken) {
        throw new Error(loginResp.message || "Angel One loginByPassword rejected credentials.");
      }

      const jwtToken = loginResp.data.jwtToken;
      let clientName = "Angel One Trader";
      try {
        const profile = await fetchJsonWithTimeout<{
          data?: { name?: string };
        }>(
          `${ANGEL_BASE_URL}/rest/secure/angelbroking/user/v1/getProfile`,
          {
            method: "GET",
            headers: buildSmartApiHeaders(apiKey, jwtToken),
          },
          7000
        );
        if (profile?.data?.name) clientName = profile.data.name;
      } catch {
        // Non-fatal
      }

      const sessionToken = crypto.randomBytes(32).toString("hex");
      const newSession: AngelSession = {
        sessionToken,
        jwtToken,
        feedToken: loginResp.data.feedToken || "",
        refreshToken: loginResp.data.refreshToken || "",
        clientCode,
        clientName,
        createdAt: Date.now(),
        expiresAt: Date.now() + 10 * 60 * 60 * 1000,
      };
      angelSessions.set(sessionToken, newSession);
      if (newSession.feedToken) {
        startSmartStream(apiKey, newSession);
      }

      res.json({
        connected: true,
        sessionToken,
        clientCodeMasked: maskClientCode(clientCode),
        clientName,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        connected: false,
        error: `Angel One server login failed: ${msg}`,
      });
    }
  });

  app.post("/api/broker/angel/logout", (req: Request, res: Response) => {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith("Bearer ")) {
      const tok = auth.slice(7).trim();
      angelSessions.delete(tok);
      stopSmartStream(tok);
    }
    res.json({ connected: false });
  });

  // Live NFO Futures + Strike-Wise Option Chain + Greeks from Angel One SmartAPI
  app.get("/api/market-data/angel-chain", async (req: Request, res: Response) => {
    const apiKey = getApiKey();
    const session = getBearerSession(req);
    if (!apiKey || !session) {
      res.status(401).json({
        connected: false,
        error: "Angel One SmartAPI session is not authenticated.",
        code: "ANGEL_UNAUTHORIZED",
      });
      return;
    }

    const inst: "NIFTY" | "BANKNIFTY" =
      req.query.instrument === "BANKNIFTY" ? "BANKNIFTY" : "NIFTY";
    const requestedExpiry = String(req.query.expiry || "").trim().toUpperCase();

    try {
      const master = await getScripMaster();
      const bucket = master[inst];
      if (!bucket.expiries.length) {
        throw new Error(`No active ${inst} expiries found in Angel One Scrip Master.`);
      }

      const activeExpiry =
        requestedExpiry && bucket.expiries.includes(requestedExpiry)
          ? requestedExpiry
          : bucket.expiries[0];

      const spotToken = inst === "NIFTY" ? "99926000" : "99926009";
      const futList = bucket.futures.slice(0, 3);
      const nfoQuoteTokens1 = futList.map((f) => f.token);

      interface AngelQuoteRow {
        symbolToken: string;
        tradingSymbol?: string;
        ltp?: number;
        open?: number;
        high?: number;
        low?: number;
        close?: number;
        percentChange?: number;
        tradeVolume?: number;
        opnInterest?: number;
        openInterest?: number;
        openInterestChange?: number;
        depth?: {
          buy?: Array<{ price?: number; quantity?: number }>;
          sell?: Array<{ price?: number; quantity?: number }>;
        };
      }

      interface AngelQuoteResp {
        status?: boolean;
        message?: string;
        data?: { fetched?: AngelQuoteRow[] };
      }

      await refreshSessionTokenIfNeeded(apiKey, session, false);
      let headers = buildSmartApiHeaders(apiKey, session.jwtToken);
      let quote1 = await fetchAngelWithRateLimit<AngelQuoteResp>(
        `${ANGEL_BASE_URL}/rest/secure/angelbroking/market/v1/quote/`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            mode: "FULL",
            exchangeTokens: {
              NSE: [spotToken],
              NFO: nfoQuoteTokens1,
            },
          }),
        },
        260,
        12000
      );

      if (quote1.status === false && quote1.message?.toLowerCase().includes("invalid token")) {
        const refreshed = await refreshSessionTokenIfNeeded(apiKey, session, true);
        if (refreshed) {
          headers = buildSmartApiHeaders(apiKey, session.jwtToken);
          quote1 = await fetchAngelWithRateLimit<AngelQuoteResp>(
            `${ANGEL_BASE_URL}/rest/secure/angelbroking/market/v1/quote/`,
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                mode: "FULL",
                exchangeTokens: { NSE: [spotToken], NFO: nfoQuoteTokens1 },
              }),
            },
            260,
            12000
          );
        }
        if (quote1.status === false && quote1.message?.toLowerCase().includes("invalid token")) {
          angelSessions.delete(session.sessionToken);
          stopSmartStream(session.sessionToken);
          res.status(401).json({
            connected: false,
            error: "Angel One session expired. Please reconnect.",
            code: "ANGEL_SESSION_EXPIRED",
          });
          return;
        }
      }

      const sessionStream = streamManagers.get(session.sessionToken);
      const nowMs = Date.now();
      const fetched1 = quote1.data?.fetched || [];
      const spotQuote = fetched1.find((q) => q.symbolToken === spotToken);
      const streamSpot = getFreshStreamTick(sessionStream, spotToken, nowMs);
      const spotPrice =
        Number(streamSpot?.ltp || 0) ||
        Number(spotQuote?.ltp || 0) ||
        Number(spotQuote?.close || 0);

      if (!Number.isFinite(spotPrice) || spotPrice <= 0) {
        throw new Error(
          `SmartAPI returned no valid spot price for ${inst} (token ${spotToken}); refusing to substitute synthetic constant.`
        );
      }

      // Select +-7 strikes around ATM for activeExpiry
      const expOptions = bucket.options.filter((o) => o.expiry === activeExpiry);
      const uniqueStrikes = Array.from(new Set(expOptions.map((o) => o.strike))).sort(
        (a, b) => a - b
      );

      let atmIdx = 0;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < uniqueStrikes.length; i++) {
        const d = Math.abs(uniqueStrikes[i] - spotPrice);
        if (d < bestDist) {
          bestDist = d;
          atmIdx = i;
        }
      }
      const startIdx = Math.max(0, Math.min(uniqueStrikes.length - 15, atmIdx - 7));
      const selectedStrikes = uniqueStrikes.slice(startIdx, startIdx + 15);
      const atmStrike = uniqueStrikes[atmIdx] ?? selectedStrikes[Math.floor(selectedStrikes.length / 2)];

      const strikeSet = new Set(selectedStrikes);
      const selectedOptionContracts = expOptions.filter((o) => strikeSet.has(o.strike));
      const optionTokens = selectedOptionContracts.map((o) => o.token).slice(0, 50);

      // Update per-session SmartStream subscription tokens cleanly
      if (sessionStream) {
        for (const ft of nfoQuoteTokens1) sessionStream.subscribedNfoTokens.add(ft);
        for (const ot of optionTokens) sessionStream.subscribedNfoTokens.add(ot);
        sendStreamSubscription(sessionStream);
      }

      // Fetch Option Quotes + Option Greeks through rate-limit queue
      const [quote2, greeksResp] = await Promise.all([
        optionTokens.length > 0
          ? fetchAngelWithRateLimit<AngelQuoteResp>(
              `${ANGEL_BASE_URL}/rest/secure/angelbroking/market/v1/quote/`,
              {
                method: "POST",
                headers,
                body: JSON.stringify({
                  mode: "FULL",
                  exchangeTokens: { NFO: optionTokens },
                }),
              },
              260,
              12000
            )
          : Promise.resolve({ data: { fetched: [] } } as AngelQuoteResp),
        fetchAngelWithRateLimit<{
          status?: boolean;
          message?: string;
          data?: Array<{
            strikePrice?: string;
            optionType?: string;
            delta?: string;
            gamma?: string;
            theta?: string;
            vega?: string;
            impliedVolatility?: string;
          }>;
        }>(
          `${ANGEL_BASE_URL}/rest/secure/angelbroking/marketData/v1/optionGreek`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({
              name: inst,
              expirydate: activeExpiry,
            }),
          },
          260,
          10000
        ).catch(() => null),
      ]);

      const quoteMap = new Map<string, AngelQuoteRow>();
      for (const row of [...fetched1, ...(quote2.data?.fetched || [])]) {
        quoteMap.set(row.symbolToken, row);
      }

      const greekMap = new Map<
        string,
        { delta: number; gamma: number; theta: number; vega: number; iv: number }
      >();
      let greeksSource = "BSM Derived (Market Closed Fallback)";
      if (greeksResp?.status && Array.isArray(greeksResp.data) && greeksResp.data.length > 0) {
        greeksSource = "Angel One SmartAPI Live Greeks";
        for (const g of greeksResp.data) {
          const strikeKey = Math.round(Number(g.strikePrice || 0));
          const optT = String(g.optionType || "").toUpperCase();
          if (strikeKey > 0 && (optT === "CE" || optT === "PE")) {
            greekMap.set(`${strikeKey}_${optT}`, {
              delta: Number(g.delta || 0),
              gamma: Number(g.gamma || 0),
              theta: Number(g.theta || 0),
              vega: Number(g.vega || 0),
              iv: Number(g.impliedVolatility || 0),
            });
          }
        }
      }

      const missingFieldsSet = new Set<string>();

      const futures = futList.map((f) => {
        const q = quoteMap.get(f.token);
        const wsTick = getFreshStreamTick(sessionStream, f.token, nowMs);
        const rawLtp = Number(wsTick?.ltp || 0) || Number(q?.ltp || 0) || Number(q?.close || 0);
        const hasFutPrice = Number.isFinite(rawLtp) && rawLtp > 0;
        if (!hasFutPrice) missingFieldsSet.add("futures LTP quote");

        const pct = Number(q?.percentChange || 0);
        const oi = Number(wsTick?.oi ?? q?.openInterest ?? q?.opnInterest ?? 0);
        const hasOiChange =
          q?.openInterestChange !== undefined && q?.openInterestChange !== null;
        const oiChg = hasOiChange ? Number(q?.openInterestChange) : null;
        const rawBid = Number(q?.depth?.buy?.[0]?.price || 0);
        const rawAsk = Number(q?.depth?.sell?.[0]?.price || 0);
        const depthAvailable = rawBid > 0 && rawAsk > 0 && rawAsk >= rawBid;
        if (!depthAvailable) missingFieldsSet.add("L1/L2 futures depth");
        if (!hasOiChange) missingFieldsSet.add("futures openInterestChange");

        const oiPct =
          oiChg !== null && oi > 0
            ? Number(((oiChg / Math.max(1, oi - oiChg)) * 100).toFixed(2))
            : null;

        let buildupType:
          | "Long Buildup"
          | "Short Buildup"
          | "Long Unwinding"
          | "Short Covering"
          | "Flat OI"
          | "Unavailable (No Prev OI)" = "Flat OI";
        if (oiChg === null) buildupType = "Unavailable (No Prev OI)";
        else if (oiChg === 0) buildupType = "Flat OI";
        else if (pct >= 0 && oiChg > 0) buildupType = "Long Buildup";
        else if (pct < 0 && oiChg > 0) buildupType = "Short Buildup";
        else if (pct < 0 && oiChg < 0) buildupType = "Long Unwinding";
        else buildupType = "Short Covering";

        return {
          symbol: f.symbol,
          symbolToken: f.token,
          instrument: inst,
          expiry: f.expiry,
          daysToExpiry: daysToExpiryFromMs(f.expiryMs),
          spotPrice: Number(spotPrice.toFixed(2)),
          futuresPrice: hasFutPrice ? Number(rawLtp.toFixed(2)) : null,
          changePct: Number(pct.toFixed(2)),
          volume: Number(wsTick?.volume ?? q?.tradeVolume ?? 0),
          openInterest: oi,
          oiChange: oiChg,
          oiChangePct: oiPct,
          bid: depthAvailable ? Number(rawBid.toFixed(2)) : null,
          ask: depthAvailable ? Number(rawAsk.toFixed(2)) : null,
          lotSize: f.lotSize,
          buildupType,
          depthAvailable,
          estimatedBidAsk: false,
          quoteTimestampMs: wsTick?.exchangeTsMs ?? null,
          isDemo: false,
        };
      });

      const dte = daysToExpiryFromMs(parseAngelExpiryMs(activeExpiry));

      const buildLeg = (strike: number, optType: "CE" | "PE") => {
        const contract = selectedOptionContracts.find(
          (c) => c.strike === strike && c.optionType === optType
        );
        const q = contract ? quoteMap.get(contract.token) : undefined;
        const wsTick = contract ? getFreshStreamTick(sessionStream, contract.token, nowMs) : undefined;
        const ltp = Number(wsTick?.ltp || 0) || Number(q?.ltp || 0) || Number(q?.close || 0);
        const rawBid = Number(q?.depth?.buy?.[0]?.price || 0);
        const rawAsk = Number(q?.depth?.sell?.[0]?.price || 0);
        const depthAvailable = rawBid > 0 && rawAsk > 0 && rawAsk >= rawBid;
        const bid = depthAvailable ? Number(rawBid.toFixed(2)) : null;
        const ask = depthAvailable ? Number(rawAsk.toFixed(2)) : null;
        if (!depthAvailable) missingFieldsSet.add("options L1/L2 depth");

        const hasOiChange =
          q?.openInterestChange !== undefined && q?.openInterestChange !== null;
        if (!hasOiChange) missingFieldsSet.add("options openInterestChange");

        const spreadPct =
          depthAvailable && bid !== null && ask !== null && ltp > 0
            ? Number((((ask - bid) / ltp) * 100).toFixed(2))
            : null;
        const liveGreek = greekMap.get(`${strike}_${optType}`);
        const hasLiveIv = Boolean(liveGreek && liveGreek.iv > 0);
        const iv = hasLiveIv ? liveGreek!.iv : 13.5;
        if (!hasLiveIv) missingFieldsSet.add("SmartAPI optionGreek IV (using 13.5% fallback)");
        const greeks = liveGreek || fallbackBsm(spotPrice, strike, dte, iv, optType);

        return {
          strike,
          expiry: activeExpiry,
          optionType: optType,
          symbolToken: contract?.token,
          tradingSymbol: contract?.symbol,
          lotSize: contract?.lotSize,
          ltp: Number(ltp.toFixed(2)),
          bid,
          ask,
          oi: Number(wsTick?.oi ?? q?.openInterest ?? q?.opnInterest ?? 0),
          oiChange: hasOiChange ? Number(q?.openInterestChange) : null,
          volume: Number(wsTick?.volume ?? q?.tradeVolume ?? 0),
          iv: Number(iv.toFixed(2)),
          delta: greeks.delta,
          gamma: greeks.gamma,
          theta: greeks.theta,
          vega: greeks.vega,
          spreadPct: spreadPct !== null ? Math.max(0, spreadPct) : null,
          depthAvailable,
          estimatedBidAsk: false,
          quoteTimestampMs: wsTick?.exchangeTsMs ?? null,
          ivSource: hasLiveIv ? ("EXCHANGE_GREEKS" as const) : ("FALLBACK_ESTIMATE" as const),
          isDemo: false,
        };
      };

      const optionChain = selectedStrikes.map((strike) => ({
        strike,
        isAtm: strike === atmStrike,
        ce: buildLeg(strike, "CE"),
        pe: buildLeg(strike, "PE"),
      }));

      const fetchedMs = Date.now();
      const wsActive =
        Boolean(sessionStream) &&
        sessionStream?.wsState === "CONNECTED" &&
        (sessionStream?.ticksReceived ?? 0) > 0 &&
        Boolean(sessionStream?.lastTickAtMs) &&
        (!isNseMarketOpen(fetchedMs) || fetchedMs - (sessionStream?.lastTickAtMs ?? 0) <= 15_000);

      // Use genuine SmartStream exchange tick timestamp when fresh; never fabricate REST exchange timestamp
      const marketTimestampMs = wsActive ? (sessionStream?.lastTickAtMs ?? null) : null;

      const provenance = buildServerProvenance({
        source: wsActive
          ? "Angel One SmartAPI WebSocket + REST"
          : "Angel One SmartAPI REST NFO",
        exchange: "NFO",
        instrument: inst,
        marketTimestampMs,
        fetchedAtMs: fetchedMs,
        maxStaleMs: 60_000,
        missingFields: Array.from(missingFieldsSet),
      });

      res.json({
        connected: true,
        source: provenance.source,
        instrument: inst,
        spotPrice: Number(spotPrice.toFixed(2)),
        activeExpiry,
        dte,
        lotSize: bucket.options[0]?.lotSize ?? (inst === "NIFTY" ? 65 : 30),
        expiries: bucket.expiries.slice(0, 6).map((e) => ({
          label: e,
          dte: daysToExpiryFromMs(parseAngelExpiryMs(e)),
        })),
        futures,
        optionChain,
        greeksSource,
        fetchedAt: new Date(fetchedMs).toISOString(),
        provenance,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        connected: false,
        error: `Angel One SmartAPI market data fetch failed: ${msg}`,
      });
    }
  });

  // Live SmartAPI Instrument & Quote Validation Probe
  app.get("/api/broker/angel/validate", async (req: Request, res: Response) => {
    const apiKey = getApiKey();
    const session = getBearerSession(req);
    const validatedAt = new Date().toISOString();

    if (!apiKey || !session) {
      res.status(401).json({
        validatedAt,
        sessionConnected: false,
        instrumentsChecked: ["NIFTY", "BANKNIFTY"],
        spotChecks: [],
        futuresChecks: [],
        optionsSummary: [],
        overallStatus: "UNAUTHORIZED",
        errors: [
          "No active Angel One SmartAPI session token. Authenticate via OAuth or TOTP before running live SmartAPI validation.",
        ],
      });
      return;
    }

    try {
      await refreshSessionTokenIfNeeded(apiKey, session, false);
      const headers = buildSmartApiHeaders(apiKey, session.jwtToken);
      const master = await getScripMaster();
      const spotChecks: Array<{
        instrument: "NIFTY" | "BANKNIFTY";
        token: string;
        ltp: number | null;
        close: number | null;
        valid: boolean;
        error?: string;
      }> = [];
      const futuresChecks: Array<{
        instrument: "NIFTY" | "BANKNIFTY";
        symbol: string;
        token: string;
        expiry: string;
        lotSize: number;
        ltp: number | null;
        oi: number;
        oiChangeAvailable: boolean;
        depthAvailable: boolean;
        valid: boolean;
      }> = [];
      const optionsSummary: Array<{
        instrument: "NIFTY" | "BANKNIFTY";
        activeExpiry: string;
        expiriesCount: number;
        contractsSampled: number;
        ceCount: number;
        peCount: number;
        greeksSource: string;
        missingFields: string[];
      }> = [];
      const errors: string[] = [];

      for (const inst of ["NIFTY", "BANKNIFTY"] as const) {
        const spotToken = inst === "NIFTY" ? "99926000" : "99926009";
        const bucket = master[inst];
        const fut = bucket.futures[0];
        const activeExpiry = bucket.expiries[0] || "";
        try {
          const resp = await fetchAngelWithRateLimit<{
            status?: boolean;
            message?: string;
            data?: {
              fetched?: Array<{
                symbolToken: string;
                ltp?: number;
                close?: number;
                openInterest?: number;
                opnInterest?: number;
                openInterestChange?: number;
                depth?: {
                  buy?: Array<{ price?: number }>;
                  sell?: Array<{ price?: number }>;
                };
              }>;
            };
          }>(
            `${ANGEL_BASE_URL}/rest/secure/angelbroking/market/v1/quote/`,
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                mode: "FULL",
                exchangeTokens: {
                  NSE: [spotToken],
                  ...(fut ? { NFO: [fut.token] } : {}),
                },
              }),
            },
            260,
            10000
          );
          const rows = resp.data?.fetched || [];
          const sq = rows.find((r) => r.symbolToken === spotToken);
          const sLtp = sq?.ltp ? Number(sq.ltp) : null;
          const sClose = sq?.close ? Number(sq.close) : null;
          spotChecks.push({
            instrument: inst,
            token: spotToken,
            ltp: sLtp,
            close: sClose,
            valid: Boolean((sLtp && sLtp > 0) || (sClose && sClose > 0)),
          });

          if (fut) {
            const fq = rows.find((r) => r.symbolToken === fut.token);
            const fLtp = fq?.ltp ? Number(fq.ltp) : fq?.close ? Number(fq.close) : null;
            const bid = Number(fq?.depth?.buy?.[0]?.price || 0);
            const ask = Number(fq?.depth?.sell?.[0]?.price || 0);
            futuresChecks.push({
              instrument: inst,
              symbol: fut.symbol,
              token: fut.token,
              expiry: fut.expiry,
              lotSize: fut.lotSize,
              ltp: fLtp,
              oi: Number(fq?.openInterest ?? fq?.opnInterest ?? 0),
              oiChangeAvailable:
                fq?.openInterestChange !== undefined && fq?.openInterestChange !== null,
              depthAvailable: bid > 0 && ask > 0,
              valid: Boolean(fLtp && fLtp > 0 && fut.lotSize > 0),
            });
          }

          const expOpts = bucket.options.filter((o) => o.expiry === activeExpiry);
          optionsSummary.push({
            instrument: inst,
            activeExpiry,
            expiriesCount: bucket.expiries.length,
            contractsSampled: expOpts.length,
            ceCount: expOpts.filter((o) => o.optionType === "CE").length,
            peCount: expOpts.filter((o) => o.optionType === "PE").length,
            greeksSource: isNseMarketOpen() ? "SmartAPI Live Greeks + BSM fallback" : "After-hours BSM fallback",
            missingFields: fut ? [] : ["No active futures contract found"],
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`${inst}: ${msg}`);
          spotChecks.push({
            instrument: inst,
            token: spotToken,
            ltp: null,
            close: null,
            valid: false,
            error: msg,
          });
        }
      }

      const allSpotsValid = spotChecks.length === 2 && spotChecks.every((s) => s.valid);
      const overallStatus =
        errors.length === 0 && allSpotsValid
          ? futuresChecks.every((f) => f.depthAvailable && f.oiChangeAvailable)
            ? "PASS"
            : "PARTIAL"
          : "FAIL";

      res.json({
        validatedAt,
        sessionConnected: true,
        instrumentsChecked: ["NIFTY", "BANKNIFTY"],
        spotChecks,
        futuresChecks,
        optionsSummary,
        overallStatus,
        errors,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        validatedAt,
        sessionConnected: true,
        instrumentsChecked: ["NIFTY", "BANKNIFTY"],
        spotChecks: [],
        futuresChecks: [],
        optionsSummary: [],
        overallStatus: "FAIL",
        errors: [msg],
      });
    }
  });

  // SmartAPI documented max days per single getCandleData request (NOT guaranteed total retention)
  const SMARTAPI_INTERVAL_SPECS: Record<
    string,
    { interval: string; maxDaysPerRequest: number; defaultProbeDays: number }
  > = {
    "1m": { interval: "ONE_MINUTE", maxDaysPerRequest: 30, defaultProbeDays: 60 },
    "3m": { interval: "THREE_MINUTE", maxDaysPerRequest: 60, defaultProbeDays: 120 },
    "5m": { interval: "FIVE_MINUTE", maxDaysPerRequest: 100, defaultProbeDays: 200 },
    "10m": { interval: "TEN_MINUTE", maxDaysPerRequest: 100, defaultProbeDays: 200 },
    "15m": { interval: "FIFTEEN_MINUTE", maxDaysPerRequest: 200, defaultProbeDays: 400 },
    "30m": { interval: "THIRTY_MINUTE", maxDaysPerRequest: 200, defaultProbeDays: 400 },
    "1h": { interval: "ONE_HOUR", maxDaysPerRequest: 400, defaultProbeDays: 800 },
    "1d": { interval: "ONE_DAY", maxDaysPerRequest: 2000, defaultProbeDays: 4000 },
  };

  const fmtAngelIst = (d: Date) => {
    const istMs = d.getTime() + 5.5 * 60 * 60 * 1000;
    const dt = new Date(istMs);
    const yyyy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(dt.getUTCDate()).padStart(2, "0");
    const hh = String(dt.getUTCHours()).padStart(2, "0");
    const mi = String(dt.getUTCMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
  };

  const detectSessionDateGaps = (candles: Array<{ timestampMs: number; isoDate: string }>): string[] => {
    if (candles.length < 2) return [];
    const seenDates = Array.from(new Set(candles.map((c) => c.isoDate))).sort();
    const gaps: string[] = [];
    for (let i = 1; i < seenDates.length; i++) {
      const prevMs = Date.parse(`${seenDates[i - 1]}T00:00:00Z`);
      const curMs = Date.parse(`${seenDates[i]}T00:00:00Z`);
      const diffDays = Math.round((curMs - prevMs) / 86_400_000);
      // Flag gaps > 4 calendar days (typical weekend + holiday <= 3-4 days)
      if (diffDays > 4) {
        gaps.push(`${seenDates[i - 1]} → ${seenDates[i]} (${diffDays - 1}d gap)`);
      }
    }
    return gaps;
  };

  const fetchChunkedAngelHistory = async (opts: {
    apiKey: string;
    jwtToken: string;
    exchange: "NSE" | "NFO" | "BSE" | "BFO" | "MCX";
    symboltoken: string;
    timeframe: string;
    label: string;
    maxChunks?: number;
    fromDateMs?: number;
    toDateMs?: number;
  }) => {
    const spec = SMARTAPI_INTERVAL_SPECS[opts.timeframe] ?? SMARTAPI_INTERVAL_SPECS["15m"];
    const chunkMs = spec.maxDaysPerRequest * 86_400_000;
    const endMs = opts.toDateMs ?? Date.now();
    const minBoundMs = opts.fromDateMs ?? endMs - spec.defaultProbeDays * 86_400_000;
    const maxChunks = opts.maxChunks ?? 6;

    const dedupe = new Map<
      number,
      {
        timestampMs: number;
        isoDate: string;
        timestamp: string;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
        volumeAvailable: boolean;
        isDemo: false;
        classification: "HISTORICAL_MARKET_DATA";
        source: string;
      }
    >();

    let cursorEndMs = endMs;
    let earliestSeenMs = Number.POSITIVE_INFINITY;
    let emptyOrStopped = false;

    for (let chunkIdx = 0; chunkIdx < maxChunks && cursorEndMs > minBoundMs && !emptyOrStopped; chunkIdx++) {
      const chunkStartMs = Math.max(minBoundMs, cursorEndMs - chunkMs);
      let resp: {
        status?: boolean;
        message?: string;
        data?: Array<[string, number, number, number, number, number]>;
      } | null = null;

      // Retry with exponential backoff on transient failures / rate-limit errors
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          resp = await fetchAngelWithRateLimit<{
            status?: boolean;
            message?: string;
            data?: Array<[string, number, number, number, number, number]>;
          }>(
            `${ANGEL_BASE_URL}/rest/secure/angelbroking/historical/v1/getCandleData`,
            {
              method: "POST",
              headers: buildSmartApiHeaders(opts.apiKey, opts.jwtToken),
              body: JSON.stringify({
                exchange: opts.exchange,
                symboltoken: opts.symboltoken,
                interval: spec.interval,
                fromdate: fmtAngelIst(new Date(chunkStartMs)),
                todate: fmtAngelIst(new Date(cursorEndMs)),
              }),
            },
            400 * (attempt + 1),
            15000
          );
          break;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (attempt === 2 || !/429|rate|timeout|abort|limit/i.test(msg)) {
            if (chunkIdx === 0) throw err;
            resp = null;
            break;
          }
          await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
        }
      }

      if (!resp || !resp.status || !Array.isArray(resp.data) || resp.data.length === 0) {
        emptyOrStopped = true;
        break;
      }

      let addedNewOlderBar = false;
      for (const row of resp.data) {
        const [tsRaw, oRaw, hRaw, lRaw, cRaw, vRaw] = row;
        const tsMs = Date.parse(tsRaw);
        const o = Number(oRaw);
        const h = Number(hRaw);
        const l = Number(lRaw);
        const c = Number(cRaw);
        const v = Math.max(0, Number(vRaw || 0));
        if (
          !Number.isFinite(tsMs) ||
          !Number.isFinite(o) ||
          !Number.isFinite(h) ||
          !Number.isFinite(l) ||
          !Number.isFinite(c) ||
          o <= 0 ||
          h <= 0 ||
          l <= 0 ||
          c <= 0 ||
          h < l ||
          h < Math.max(o, c) ||
          l > Math.min(o, c)
        ) {
          continue;
        }
        const dt = new Date(tsMs);
        const isoDate = dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        const timeIst = dt.toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Kolkata",
        });
        const label = opts.timeframe === "1d" ? isoDate : `${isoDate} ${timeIst}`;
        if (!dedupe.has(tsMs)) {
          dedupe.set(tsMs, {
            timestampMs: tsMs,
            isoDate,
            timestamp: label,
            open: Number(o.toFixed(2)),
            high: Number(h.toFixed(2)),
            low: Number(l.toFixed(2)),
            close: Number(c.toFixed(2)),
            volume: v,
            volumeAvailable: v > 0,
            isDemo: false,
            classification: "HISTORICAL_MARKET_DATA",
            source: opts.label,
          });
          if (tsMs < earliestSeenMs) {
            earliestSeenMs = tsMs;
            addedNewOlderBar = true;
          }
        }
      }

      if (!addedNewOlderBar) {
        // Provider returned only overlapping bars we already saw -> reached true retention start
        emptyOrStopped = true;
        break;
      }
      cursorEndMs = chunkStartMs - 60_000;
    }

    const sorted = Array.from(dedupe.values()).sort((a, b) => a.timestampMs - b.timestampMs);
    const gaps = detectSessionDateGaps(sorted);
    const earliestIso = sorted.length ? sorted[0].timestamp : null;
    const latestIso = sorted.length ? sorted[sorted.length - 1].timestamp : null;
    const coverageDays =
      sorted.length >= 2
        ? Math.max(1, Math.round((sorted[sorted.length - 1].timestampMs - sorted[0].timestampMs) / 86_400_000))
        : sorted.length === 1
        ? 1
        : 0;

    return {
      candles: sorted,
      earliestAvailable: earliestIso,
      latestAvailable: latestIso,
      candleCount: sorted.length,
      coverageDays,
      gaps,
      maxDaysPerRequest: spec.maxDaysPerRequest,
    };
  };

  // Discover real Angel One SmartAPI Historical Data Availability per instrument, exchange & interval
  app.get("/api/market-data/angel-availability", async (req: Request, res: Response) => {
    const apiKey = getApiKey();
    const session = getBearerSession(req);
    const nowIso = new Date().toISOString();
    const windowLimits = {
      "1m": 30,
      "3m": 60,
      "5m": 100,
      "15m": 200,
      "30m": 200,
      "1h": 400,
      "1d": 2000,
    };

    if (!apiKey || !session) {
      const placeholderRows = [
        { instrument: "NIFTY 50 Index", assetClass: "INDEX", exchange: "NSE", token: "99926000", timeframe: "1m" },
        { instrument: "NIFTY 50 Index", assetClass: "INDEX", exchange: "NSE", token: "99926000", timeframe: "5m" },
        { instrument: "NIFTY 50 Index", assetClass: "INDEX", exchange: "NSE", token: "99926000", timeframe: "15m" },
        { instrument: "NIFTY 50 Index", assetClass: "INDEX", exchange: "NSE", token: "99926000", timeframe: "1d" },
        { instrument: "BANK NIFTY Index", assetClass: "INDEX", exchange: "NSE", token: "99926009", timeframe: "5m" },
        { instrument: "BANK NIFTY Index", assetClass: "INDEX", exchange: "NSE", token: "99926009", timeframe: "1d" },
      ].map((r) => ({
        ...r,
        maxDaysPerRequest: windowLimits[r.timeframe as keyof typeof windowLimits] ?? 100,
        earliestAvailable: null,
        latestAvailable: null,
        candleCount: 0,
        coverageDays: 0,
        coverageLabel: "Broker Login Required",
        missingGapsCount: 0,
        missingGapsSample: [],
        oiAvailable: null,
        lastRetrievedAt: nowIso,
        source: "Angel One SmartAPI (Not Connected)",
        status: "REQUIRES_BROKER" as const,
        note: "Connect Angel One SmartAPI to probe genuine historical retention.",
      }));

      res.json({
        discoveredAt: nowIso,
        brokerConnected: false,
        source: "Angel One SmartAPI (Disconnected)",
        smartApiWindowLimits: windowLimits,
        records: placeholderRows,
        derivativesDisclosure:
          "Angel One SmartAPI session required to discover real historical retention. Expired historical option chains and historical option Greeks are not assumed.",
      });
      return;
    }

    try {
      await refreshSessionTokenIfNeeded(apiKey, session, false);
      const master = await getScripMaster();
      const records: Array<Record<string, unknown>> = [];

      const targets: Array<{
        instrument: string;
        assetClass: "INDEX" | "FUTURES" | "OPTION";
        exchange: "NSE" | "NFO";
        token: string;
        timeframe: "1m" | "5m" | "15m" | "1d";
        maxChunks: number;
      }> = [
        { instrument: "NIFTY 50 Index", assetClass: "INDEX", exchange: "NSE", token: "99926000", timeframe: "1m", maxChunks: 3 },
        { instrument: "NIFTY 50 Index", assetClass: "INDEX", exchange: "NSE", token: "99926000", timeframe: "5m", maxChunks: 4 },
        { instrument: "NIFTY 50 Index", assetClass: "INDEX", exchange: "NSE", token: "99926000", timeframe: "15m", maxChunks: 4 },
        { instrument: "NIFTY 50 Index", assetClass: "INDEX", exchange: "NSE", token: "99926000", timeframe: "1d", maxChunks: 3 },
        { instrument: "BANK NIFTY Index", assetClass: "INDEX", exchange: "NSE", token: "99926009", timeframe: "5m", maxChunks: 4 },
        { instrument: "BANK NIFTY Index", assetClass: "INDEX", exchange: "NSE", token: "99926009", timeframe: "1d", maxChunks: 3 },
      ];

      for (const inst of ["NIFTY", "BANKNIFTY"] as const) {
        const fut = master[inst].futures[0];
        if (fut) {
          targets.push({
            instrument: `${fut.symbol} (Active Fut)`,
            assetClass: "FUTURES",
            exchange: "NFO",
            token: fut.token,
            timeframe: "5m",
            maxChunks: 2,
          });
          targets.push({
            instrument: `${fut.symbol} (Active Fut)`,
            assetClass: "FUTURES",
            exchange: "NFO",
            token: fut.token,
            timeframe: "1d",
            maxChunks: 1,
          });
        }
        const firstExp = master[inst].expiries[0];
        const sampleOpt = master[inst].options.find((o) => o.expiry === firstExp && o.optionType === "CE");
        if (sampleOpt) {
          targets.push({
            instrument: `${sampleOpt.symbol} (Active Option)`,
            assetClass: "OPTION",
            exchange: "NFO",
            token: sampleOpt.token,
            timeframe: "5m",
            maxChunks: 1,
          });
        }
      }

      for (const t of targets) {
        try {
          const hist = await fetchChunkedAngelHistory({
            apiKey,
            jwtToken: session.jwtToken,
            exchange: t.exchange,
            symboltoken: t.token,
            timeframe: t.timeframe,
            label: `Angel One SmartAPI (${t.exchange}:${t.token})`,
            maxChunks: t.maxChunks,
          });

          let oiAvailable: boolean | null = null;
          let oiHistoryNote: string | undefined;
          if (t.assetClass !== "INDEX" && t.timeframe === "5m") {
            try {
              const oiResp = await fetchAngelWithRateLimit<{
                status?: boolean;
                data?: Array<unknown>;
              }>(
                `${ANGEL_BASE_URL}/rest/secure/angelbroking/historical/v1/getOIData`,
                {
                  method: "POST",
                  headers: buildSmartApiHeaders(apiKey, session.jwtToken),
                  body: JSON.stringify({
                    exchange: t.exchange,
                    symboltoken: t.token,
                    interval: "FIVE_MINUTE",
                    fromdate: fmtAngelIst(new Date(Date.now() - 10 * 86_400_000)),
                    todate: fmtAngelIst(new Date()),
                  }),
                },
                380,
                9000
              );
              oiAvailable = Boolean(oiResp.status && Array.isArray(oiResp.data) && oiResp.data.length > 0);
              oiHistoryNote = oiAvailable
                ? `Historical OI confirmed (${oiResp.data?.length ?? 0} bars)`
                : "No historical OI bars returned for active contract.";
            } catch {
              oiAvailable = false;
              oiHistoryNote = "Historical OI endpoint unavailable/empty for this contract.";
            }
          }

          records.push({
            instrument: t.instrument,
            assetClass: t.assetClass,
            exchange: t.exchange,
            token: t.token,
            timeframe: t.timeframe,
            maxDaysPerRequest: hist.maxDaysPerRequest,
            earliestAvailable: hist.earliestAvailable,
            latestAvailable: hist.latestAvailable,
            candleCount: hist.candleCount,
            coverageDays: hist.coverageDays,
            coverageLabel:
              hist.candleCount > 0 ? `${hist.coverageDays} calendar days (${hist.candleCount} bars)` : "No bars",
            missingGapsCount: hist.gaps.length,
            missingGapsSample: hist.gaps.slice(0, 5),
            oiAvailable,
            oiHistoryNote,
            lastRetrievedAt: new Date().toISOString(),
            source: `Angel One SmartAPI (${t.exchange})`,
            status: hist.candleCount > 0 ? "AVAILABLE" : "UNAVAILABLE",
          });
        } catch (err) {
          records.push({
            instrument: t.instrument,
            assetClass: t.assetClass,
            exchange: t.exchange,
            token: t.token,
            timeframe: t.timeframe,
            maxDaysPerRequest: SMARTAPI_INTERVAL_SPECS[t.timeframe]?.maxDaysPerRequest ?? 100,
            earliestAvailable: null,
            latestAvailable: null,
            candleCount: 0,
            coverageDays: 0,
            coverageLabel: "Unavailable",
            missingGapsCount: 0,
            missingGapsSample: [],
            oiAvailable: null,
            lastRetrievedAt: new Date().toISOString(),
            source: `Angel One SmartAPI (${t.exchange})`,
            status: "UNAVAILABLE",
            note: err instanceof Error ? err.message : String(err),
          });
        }
      }

      res.json({
        discoveredAt: new Date().toISOString(),
        brokerConnected: true,
        source: "Angel One SmartAPI Historical Discovery",
        smartApiWindowLimits: windowLimits,
        records,
        derivativesDisclosure:
          "Index/Equity/Futures/Active-Option historical candles come only from genuine SmartAPI getCandleData responses within permitted chunk sizes. Expired historical option contracts, historical option-chain snapshots, and historical Greeks are NOT fabricated.",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        discoveredAt: nowIso,
        brokerConnected: true,
        error: `SmartAPI historical availability discovery failed: ${msg}`,
      });
    }
  });

  // Fetch chunked historical candles for any explicit instrument/token/timeframe & optional date bounds
  app.get("/api/market-data/angel-historical-range", async (req: Request, res: Response) => {
    const apiKey = getApiKey();
    const session = getBearerSession(req);
    if (!apiKey || !session) {
      res.status(401).json({
        connected: false,
        error: "Angel One SmartAPI session is not authenticated.",
      });
      return;
    }

    const instParam = String(req.query.instrument || "NIFTY").toUpperCase();
    const symboltokenParam = String(req.query.symboltoken || "").trim();
    const symboltoken = /^\d+$/.test(symboltokenParam)
      ? symboltokenParam
      : instParam === "BANKNIFTY"
      ? "99926009"
      : "99926000";
    const exchange =
      req.query.exchange === "NFO" || req.query.exchange === "BSE" || req.query.exchange === "BFO" || req.query.exchange === "MCX"
        ? req.query.exchange
        : "NSE";
    const tf = String(req.query.timeframe || "5m");
    const fromMs = req.query.from ? Date.parse(String(req.query.from)) : undefined;
    const toMs = req.query.to ? Date.parse(String(req.query.to)) : undefined;

    try {
      await refreshSessionTokenIfNeeded(apiKey, session, false);
      const hist = await fetchChunkedAngelHistory({
        apiKey,
        jwtToken: session.jwtToken,
        exchange,
        symboltoken,
        timeframe: tf,
        label: `Angel One SmartAPI (${exchange}:${symboltoken} ${tf})`,
        maxChunks: 6,
        fromDateMs: Number.isFinite(fromMs) ? fromMs : undefined,
        toDateMs: Number.isFinite(toMs) ? toMs : undefined,
      });

      res.json({
        connected: true,
        symboltoken,
        exchange,
        instrument: instParam,
        timeframe: tf,
        classification: "HISTORICAL_MARKET_DATA",
        earliestAvailable: hist.earliestAvailable,
        latestAvailable: hist.latestAvailable,
        candleCount: hist.candleCount,
        coverageDays: hist.coverageDays,
        missingGaps: hist.gaps,
        candles: hist.candles,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        connected: false,
        error: `Angel One range fetch failed: ${msg}`,
      });
    }
  });

  // Live NFO/NSE Historical Candles via Angel One SmartAPI
  app.get("/api/market-data/angel-candles", async (req: Request, res: Response) => {
    const apiKey = getApiKey();
    const session = getBearerSession(req);
    if (!apiKey || !session) {
      res.status(401).json({
        connected: false,
        error: "Angel One SmartAPI session is not authenticated.",
      });
      return;
    }

    const symboltoken = String(req.query.symboltoken || "").trim();
    const exchange = req.query.exchange === "NSE" ? "NSE" : "NFO";
    const tf = String(req.query.timeframe || "15m");
    if (!symboltoken || !/^\d+$/.test(symboltoken)) {
      res.status(400).json({ error: "Valid numeric symboltoken is required." });
      return;
    }

    const spec = SMARTAPI_INTERVAL_SPECS[tf] ?? SMARTAPI_INTERVAL_SPECS["15m"];
    const lookbackDays = Math.min(spec.maxDaysPerRequest, tf === "1d" ? 180 : tf === "1h" ? 45 : tf === "30m" ? 25 : 14);
    const toDate = new Date();
    const fromDate = new Date(toDate.getTime() - lookbackDays * 86_400_000);

    try {
      await refreshSessionTokenIfNeeded(apiKey, session, false);
      const resp = await fetchAngelWithRateLimit<{
        status?: boolean;
        message?: string;
        data?: Array<[string, number, number, number, number, number]>;
      }>(
        `${ANGEL_BASE_URL}/rest/secure/angelbroking/historical/v1/getCandleData`,
        {
          method: "POST",
          headers: buildSmartApiHeaders(apiKey, session.jwtToken),
          body: JSON.stringify({
            exchange,
            symboltoken,
            interval: spec.interval,
            fromdate: fmtAngelIst(fromDate),
            todate: fmtAngelIst(toDate),
          }),
        },
        360,
        12000
      );

      if (!resp.status || !Array.isArray(resp.data)) {
        throw new Error(resp.message || "Empty historical candles from Angel One");
      }

      const candles = resp.data
        .filter(([, o, h, l, c]) => Number(o) > 0 && Number(h) >= Number(l) && Number(l) > 0 && Number(c) > 0)
        .slice(-200)
        .map(([ts, o, h, l, c, v]) => {
          const dt = new Date(ts);
          const label =
            tf === "1d"
              ? ts.slice(0, 10)
              : `${dt.toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  timeZone: "Asia/Kolkata",
                })} ${dt.toLocaleTimeString("en-IN", {
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                  timeZone: "Asia/Kolkata",
                })}`;
          const vol = Math.max(0, Number(v || 0));
          return {
            timestamp: label,
            open: Number(o),
            high: Number(h),
            low: Number(l),
            close: Number(c),
            volume: vol,
            volumeAvailable: vol > 0,
            isDemo: false,
            classification: "HISTORICAL_MARKET_DATA" as const,
            source: `Angel One SmartAPI (${exchange}:${symboltoken})`,
          };
        });

      res.json({
        connected: true,
        symboltoken,
        exchange,
        timeframe: tf,
        classification: "HISTORICAL_MARKET_DATA",
        candles,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        connected: false,
        error: `Angel One historical candles failed: ${msg}`,
      });
    }
  });

  // Historical Daily Dataset via Angel One SmartAPI (discovers genuine available history, no hardcoded 5y guarantee)
  app.get("/api/market-data/angel-5y-backtest-data", async (req: Request, res: Response) => {
    const apiKey = getApiKey();
    const session = getBearerSession(req);
    if (!apiKey || !session) {
      res.status(401).json({
        connected: false,
        error: "Angel One SmartAPI session is not authenticated. Connect Angel One to discover SmartAPI historical data.",
      });
      return;
    }

    try {
      await refreshSessionTokenIfNeeded(apiKey, session, false);
      const niftyHist = await fetchChunkedAngelHistory({
        apiKey,
        jwtToken: session.jwtToken,
        exchange: "NSE",
        symboltoken: "99926000",
        timeframe: "1d",
        label: "Angel One SmartAPI NSE (NIFTY)",
        maxChunks: 3,
      });
      const bankHist = await fetchChunkedAngelHistory({
        apiKey,
        jwtToken: session.jwtToken,
        exchange: "NSE",
        symboltoken: "99926009",
        timeframe: "1d",
        label: "Angel One SmartAPI NSE (BANKNIFTY)",
        maxChunks: 3,
      });

      const niftyCandles = niftyHist.candles;
      const bankNiftyCandles = bankHist.candles;

      // Sample only currently active NFO ATM CE/PE contracts (never fabricate expired contracts)
      const master = await getScripMaster();
      const activeOptionSamples: Array<{
        instrument: "NIFTY" | "BANKNIFTY";
        tradingSymbol: string;
        token: string;
        expiry: string;
        strike: number;
        optionType: "CE" | "PE";
        lotSize: number;
        candlesCount: number;
        periodStart: string;
        periodEnd: string;
        candles: Array<{
          timestamp: string;
          open: number;
          high: number;
          low: number;
          close: number;
          volume: number;
          isDemo: boolean;
          classification: "HISTORICAL_MARKET_DATA";
          source: string;
        }>;
      }> = [];

      const nowDt = new Date();
      const thirtyDaysAgo = new Date(nowDt.getTime() - 30 * 86_400_000);

      for (const inst of ["NIFTY", "BANKNIFTY"] as const) {
        const spotArr = inst === "NIFTY" ? niftyCandles : bankNiftyCandles;
        const lastSpot = spotArr[spotArr.length - 1]?.close ?? (inst === "NIFTY" ? 24000 : 52000);
        const step = inst === "NIFTY" ? 50 : 100;
        const atmStrike = Math.round(lastSpot / step) * step;
        const bucket = master[inst];
        const firstExp = bucket.expiries[0];
        if (!firstExp) continue;

        for (const optType of ["CE", "PE"] as const) {
          const contract =
            bucket.options.find(
              (o) => o.expiry === firstExp && o.optionType === optType && o.strike === atmStrike
            ) ?? bucket.options.find((o) => o.expiry === firstExp && o.optionType === optType);
          if (!contract) continue;

          try {
            const cResp = await fetchAngelWithRateLimit<{
              status?: boolean;
              data?: Array<[string, number, number, number, number, number]>;
            }>(
              `${ANGEL_BASE_URL}/rest/secure/angelbroking/historical/v1/getCandleData`,
              {
                method: "POST",
                headers: buildSmartApiHeaders(apiKey, session.jwtToken),
                body: JSON.stringify({
                  exchange: "NFO",
                  symboltoken: contract.token,
                  interval: "ONE_DAY",
                  fromdate: fmtAngelIst(thirtyDaysAgo),
                  todate: fmtAngelIst(nowDt),
                }),
              },
              380,
              10000
            );
            const bars = Array.isArray(cResp.data)
              ? cResp.data
                  .filter(([, o, h, l, c]) => Number(o) > 0 && Number(h) >= Number(l) && Number(l) > 0 && Number(c) > 0)
                  .map(([ts, o, h, l, c, v]) => ({
                    timestamp: ts.slice(0, 10),
                    open: Number(o),
                    high: Number(h),
                    low: Number(l),
                    close: Number(c),
                    volume: Math.max(0, Number(v || 0)),
                    isDemo: false,
                    classification: "HISTORICAL_MARKET_DATA" as const,
                    source: `Angel One SmartAPI NFO (${contract.symbol})`,
                  }))
              : [];
            activeOptionSamples.push({
              instrument: inst,
              tradingSymbol: contract.symbol,
              token: contract.token,
              expiry: contract.expiry,
              strike: contract.strike,
              optionType: optType,
              lotSize: contract.lotSize,
              candlesCount: bars.length,
              periodStart: bars[0]?.timestamp || "",
              periodEnd: bars[bars.length - 1]?.timestamp || "",
              candles: bars,
            });
          } catch {
            // Skip unreachable active sample without fabricating data
          }
        }
      }

      const fetchedMs = Date.now();
      const periodStart = niftyCandles[0]?.timestamp || bankNiftyCandles[0]?.timestamp || "";
      const periodEnd =
        niftyCandles[niftyCandles.length - 1]?.timestamp ||
        bankNiftyCandles[bankNiftyCandles.length - 1]?.timestamp ||
        "";
      const provenance = buildServerProvenance({
        source: "Angel One SmartAPI Historical Discovery (NSE Spot + Active NFO Samples)",
        exchange: "NSE",
        instrument: "NIFTY",
        marketTimestampMs: fetchedMs,
        fetchedAtMs: fetchedMs,
        maxStaleMs: 24 * 60 * 60 * 1000,
        missingFields: ["Expired Historical NFO Option Contracts (Unavailable in ScripMaster)"],
      });
      provenance.classification = "HISTORICAL_MARKET_DATA";

      const startMs = Date.parse(periodStart);
      const endMs = Date.parse(periodEnd);
      const yearsCovered =
        Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
          ? Number(((endMs - startMs) / (365.25 * 86_400_000)).toFixed(2))
          : 0;

      res.json({
        connected: true,
        source: provenance.source,
        fetchedAt: new Date(fetchedMs).toISOString(),
        periodStart,
        periodEnd,
        yearsCovered,
        niftyCandles,
        bankNiftyCandles,
        activeOptionSamples,
        expiredOptionsDisclosure:
          `Discovered ${niftyCandles.length} NIFTY and ${bankNiftyCandles.length} BANKNIFTY genuine SmartAPI daily bars (${periodStart} to ${periodEnd}, ${yearsCovered}y actual coverage). Expired historical NFO option contracts are not available via SmartAPI ScripMaster; multi-contract option simulations use disclosed Black-Scholes-Merton rolling approximations rather than fabricated exchange ticks.`,
        provenance,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        connected: false,
        error: `Angel One historical dataset discovery failed: ${msg}`,
      });
    }
  });
}
