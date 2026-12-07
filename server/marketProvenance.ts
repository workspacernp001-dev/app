import {
  getIstClockInfo,
  getNseSessionStatus,
  isNseMarketOpen as sharedIsNseMarketOpen,
} from "../src/lib/marketCalendar.ts";

export type ServerDataClassification =
  | "LIVE_MARKET_DATA"
  | "HISTORICAL_MARKET_DATA"
  | "SIMULATED_DATA";

export interface ServerDataProvenance {
  classification: ServerDataClassification;
  source: string;
  exchange: "NSE" | "NFO" | "SYNTHETIC";
  instrument: "NIFTY" | "BANKNIFTY";
  timestamp: string;
  fetchedAt: string;
  ageMs: number;
  isMarketOpen: boolean;
  isStale: boolean;
  hasExchangeTimestamp?: boolean;
  holidayName?: string | null;
  validationStatus: "VALID" | "PARTIAL" | "STALE" | "UNAVAILABLE" | "SIMULATED";
  missingFields: string[];
  note?: string;
}

export function getIstClock(nowMs = Date.now()): {
  dayOfWeek: number;
  minuteOfDay: number;
  isoIst: string;
} {
  const c = getIstClockInfo(nowMs);
  return {
    dayOfWeek: c.dayOfWeek,
    minuteOfDay: c.minuteOfDay,
    isoIst: c.isoIst,
  };
}

export function isNseMarketOpen(nowMs = Date.now()): boolean {
  return sharedIsNseMarketOpen(nowMs);
}

/**
 * Normalizes Unix timestamps that may arrive as seconds (~1.7e9) or milliseconds (~1.7e12).
 * Rejects implausible pre-2000 or far-future timestamps by returning null.
 */
export function normalizeEpochMs(rawTs: unknown, referenceNowMs = Date.now()): number | null {
  if (typeof rawTs === "number" && Number.isFinite(rawTs) && rawTs > 0) {
    const ms = rawTs < 1e12 ? rawTs * 1000 : rawTs;
    if (ms >= 946_684_800_000 && ms <= referenceNowMs + 7 * 86_400_000) {
      return Math.round(ms);
    }
    return null;
  }
  if (typeof rawTs === "string" && rawTs.trim()) {
    const num = Number(rawTs);
    if (Number.isFinite(num) && num > 0) {
      return normalizeEpochMs(num, referenceNowMs);
    }
    const parsed = Date.parse(rawTs);
    if (Number.isFinite(parsed) && parsed >= 946_684_800_000 && parsed <= referenceNowMs + 7 * 86_400_000) {
      return parsed;
    }
  }
  return null;
}

export function buildServerProvenance(params: {
  source: string;
  exchange: "NSE" | "NFO" | "SYNTHETIC";
  instrument: "NIFTY" | "BANKNIFTY";
  marketTimestampMs?: number | null;
  marketTimestampLabel?: string;
  fetchedAtMs?: number;
  maxStaleMs?: number;
  missingFields?: string[];
  isSimulated?: boolean;
  note?: string;
}): ServerDataProvenance {
  const fetchedAtMs = params.fetchedAtMs ?? Date.now();
  const sessionStatus = getNseSessionStatus(fetchedAtMs);
  const marketOpen = sessionStatus.isOpen;

  const normalizedMarketMs = normalizeEpochMs(params.marketTimestampMs, fetchedAtMs);
  const hasGenuineTimestamp = normalizedMarketMs !== null;

  const tsMs = hasGenuineTimestamp ? normalizedMarketMs : fetchedAtMs;
  const ageMs = hasGenuineTimestamp ? Math.max(0, fetchedAtMs - tsMs) : Number.MAX_SAFE_INTEGER;
  const maxStaleMs = params.maxStaleMs ?? 120_000;
  const isStale = params.isSimulated
    ? false
    : !hasGenuineTimestamp
    ? marketOpen
    : marketOpen
    ? ageMs > maxStaleMs
    : false;

  const missingFields = [...(params.missingFields ?? [])];
  if (!params.isSimulated && !hasGenuineTimestamp) {
    if (!missingFields.some((f) => f.toLowerCase().includes("timestamp"))) {
      missingFields.push("Verified exchange market timestamp");
    }
  }

  // Never classify data without an authentic exchange/bar timestamp as LIVE_MARKET_DATA.
  // Never treat fetch time as proof that a quote is live.
  let classification: ServerDataClassification;
  if (params.isSimulated) {
    classification = "SIMULATED_DATA";
  } else if (marketOpen && hasGenuineTimestamp && ageMs <= maxStaleMs) {
    classification = "LIVE_MARKET_DATA";
  } else {
    classification = "HISTORICAL_MARKET_DATA";
  }

  let validationStatus: ServerDataProvenance["validationStatus"] = "VALID";
  if (params.isSimulated) validationStatus = "SIMULATED";
  else if (isStale) validationStatus = "STALE";
  else if (missingFields.length > 0 || !hasGenuineTimestamp) validationStatus = "PARTIAL";

  const timestampStr = hasGenuineTimestamp
    ? params.marketTimestampLabel || new Date(tsMs).toISOString()
    : params.marketTimestampLabel || `UNVERIFIED_TIMESTAMP (fetched ${new Date(fetchedAtMs).toISOString()})`;

  let derivedNote = params.note;
  if (!derivedNote && !params.isSimulated) {
    if (!marketOpen) {
      derivedNote = `${sessionStatus.reason} Data classified as HISTORICAL_MARKET_DATA (latest published session snapshot).`;
    } else if (!hasGenuineTimestamp) {
      derivedNote =
        "Upstream response lacked a verified exchange quote timestamp; fetch timestamp is NOT treated as live proof. Classified as HISTORICAL_MARKET_DATA.";
    } else if (isStale) {
      derivedNote = `Exchange quote timestamp is stale (${Math.round(
        ageMs / 1000
      )}s old > ${Math.round(maxStaleMs / 1000)}s limit). Classified as HISTORICAL_MARKET_DATA.`;
    }
  }

  return {
    classification,
    source: params.source,
    exchange: params.exchange,
    instrument: params.instrument,
    timestamp: timestampStr,
    fetchedAt: new Date(fetchedAtMs).toISOString(),
    ageMs: hasGenuineTimestamp ? ageMs : 0,
    isMarketOpen: marketOpen,
    isStale,
    hasExchangeTimestamp: hasGenuineTimestamp,
    holidayName: sessionStatus.holidayName,
    validationStatus,
    missingFields,
    note: derivedNote,
  };
}
