import type { Express, Request, Response } from "express";
import { buildServerProvenance, normalizeEpochMs } from "./marketProvenance.ts";

interface CacheEntry<T> {
  fetchedAt: number;
  payload: T;
}

const growwChartCache = new Map<string, CacheEntry<unknown>>();
const growwChainCache = new Map<string, CacheEntry<unknown>>();

const MONTH_NAMES = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];

function formatIsoExpiryLabel(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate;
  const mon = MONTH_NAMES[Number(m[2]) - 1] ?? m[2];
  return `${m[3]} ${mon} ${m[1]}`;
}

function parseLabelToIsoExpiry(input: string): string {
  const trimmed = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const m = /^(\d{2})\s+([A-Z]{3})\s+(\d{4})/.exec(trimmed.toUpperCase());
  if (!m) return "";
  const monIdx = MONTH_NAMES.indexOf(m[2]);
  if (monIdx === -1) return "";
  return `${m[3]}-${String(monIdx + 1).padStart(2, "0")}-${m[1]}`;
}

function daysToExpiryFromIso(isoDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return 7;
  const targetMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 10, 0, 0);
  const diffDays = Math.ceil((targetMs - Date.now()) / (24 * 60 * 60 * 1000));
  return Math.max(1, diffDays);
}

function parseFuturesExpiryMs(expStr: string): number {
  const cleaned = expStr.replace(/['']/g, "").trim();
  const m = /^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{2,4})$/.exec(cleaned);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const day = Number(m[1]);
  const monIdx = MONTH_NAMES.indexOf(m[2].toUpperCase());
  const yr = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  if (monIdx === -1) return Number.MAX_SAFE_INTEGER;
  return Date.UTC(yr, monIdx, day, 10, 0, 0);
}

// Standard Normal PDF & CDF for exact Market-IV & Greeks calculation from live option LTPs
function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * absX);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-absX * absX);
  return 0.5 * (1 + sign * y);
}

function bsmPriceAndGreeks(
  spot: number,
  strike: number,
  dteDays: number,
  sigma: number,
  type: "CE" | "PE"
) {
  const T = Math.max(1 / 365, dteDays / 365);
  const r = 0.0675;
  const q = 0.012;
  const s = Math.max(0.04, sigma);
  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(spot / strike) + (r - q + 0.5 * s * s) * T) / (s * sqrtT);
  const d2 = d1 - s * sqrtT;
  const discQ = Math.exp(-q * T);
  const discR = Math.exp(-r * T);
  const pdf = normPdf(d1);

  const price =
    type === "CE"
      ? spot * discQ * normCdf(d1) - strike * discR * normCdf(d2)
      : strike * discR * normCdf(-d2) - spot * discQ * normCdf(-d1);
  const delta = type === "CE" ? discQ * normCdf(d1) : discQ * (normCdf(d1) - 1);
  const gamma = (discQ * pdf) / (spot * s * sqrtT);
  const thetaAnnual =
    type === "CE"
      ? -(spot * discQ * pdf * s) / (2 * sqrtT) -
        r * strike * discR * normCdf(d2) +
        q * spot * discQ * normCdf(d1)
      : -(spot * discQ * pdf * s) / (2 * sqrtT) +
        r * strike * discR * normCdf(-d2) -
        q * spot * discQ * normCdf(-d1);
  const vegaPer1Pct = (spot * discQ * pdf * sqrtT) / 100;

  return {
    price,
    delta: Number(delta.toFixed(4)),
    gamma: Number(gamma.toFixed(6)),
    theta: Number((thetaAnnual / 365).toFixed(2)),
    vega: Number(vegaPer1Pct.toFixed(2)),
  };
}

function solveImpliedVol(
  marketPrice: number,
  spot: number,
  strike: number,
  dteDays: number,
  type: "CE" | "PE",
  fallbackIv = 0.14
): { iv: number; ivSource: "SOLVED_MARKET_IV" | "FALLBACK_ESTIMATE" } {
  const T = Math.max(1 / 365, dteDays / 365);
  const r = 0.0675;
  const q = 0.012;
  const intrinsic =
    type === "CE"
      ? Math.max(0, spot * Math.exp(-q * T) - strike * Math.exp(-r * T))
      : Math.max(0, strike * Math.exp(-r * T) - spot * Math.exp(-q * T));

  if (!Number.isFinite(marketPrice) || marketPrice <= intrinsic + 0.3) {
    return { iv: fallbackIv, ivSource: "FALLBACK_ESTIMATE" };
  }

  let lo = 0.04;
  let hi = 1.2;
  const pLo = bsmPriceAndGreeks(spot, strike, dteDays, lo, type).price;
  const pHi = bsmPriceAndGreeks(spot, strike, dteDays, hi, type).price;
  if (marketPrice <= pLo) return { iv: lo, ivSource: "SOLVED_MARKET_IV" };
  if (marketPrice >= pHi) return { iv: hi, ivSource: "SOLVED_MARKET_IV" };

  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) * 0.5;
    const pMid = bsmPriceAndGreeks(spot, strike, dteDays, mid, type).price;
    if (pMid < marketPrice) lo = mid;
    else hi = mid;
  }
  return { iv: (lo + hi) * 0.5, ivSource: "SOLVED_MARKET_IV" };
}

async function fetchGrowwJson<T>(url: string, timeoutMs = 10000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "application/json",
        Referer: "https://groww.in/",
      },
    });
    if (!res.ok) {
      throw new Error(`Groww HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export function registerGrowwMarketDataRoutes(app: Express) {
  // Public Groww Index Candlestick Chart API (1m, 3m, 5m, 15m, 30m, 1h, 1d)
  app.get("/api/market-data/groww-candles", async (req: Request, res: Response) => {
    const inst: "NIFTY" | "BANKNIFTY" =
      req.query.instrument === "BANKNIFTY" ? "BANKNIFTY" : "NIFTY";
    const tfRaw = String(req.query.timeframe || "15m");
    const allowedTfs = ["1m", "3m", "5m", "15m", "30m", "1h", "1d"];
    const tf = allowedTfs.includes(tfRaw) ? tfRaw : "15m";
    const rangeOverride = req.query.range === "weekly" ? "weekly" : "";
    const forceRefresh = req.query.refresh === "true";
    const cacheKey = `${inst}_${tf}_${rangeOverride || "std"}`;
    const now = Date.now();

    const cached = growwChartCache.get(cacheKey);
    if (!forceRefresh && cached && now - cached.fetchedAt < 10_000) {
      res.json(cached.payload);
      return;
    }

    const rangeCfg: Record<string, { path: string; intervalInMinutes: number }> = {
      "1m": { path: "daily", intervalInMinutes: 1 },
      "3m": { path: "daily", intervalInMinutes: 3 },
      "5m": { path: rangeOverride || "daily", intervalInMinutes: 5 },
      "15m": { path: "weekly", intervalInMinutes: 15 },
      "30m": { path: "weekly", intervalInMinutes: 30 },
      "1h": { path: "monthly", intervalInMinutes: 60 },
      "1d": { path: "1y", intervalInMinutes: 1440 },
    };
    const cfg = rangeCfg[tf];
    const url = `https://groww.in/v1/api/charting_service/v2/chart/exchange/NSE/segment/CASH/${inst}/${cfg.path}?intervalInMinutes=${cfg.intervalInMinutes}&minimal=false`;

    try {
      const data = await fetchGrowwJson<{
        candles?: Array<[number, number, number, number, number, number | null]>;
      }>(url, 9000);

      const raw = data.candles || [];
      if (!raw.length) {
        throw new Error(`Empty candles from Groww for ${inst} ${tf}`);
      }

      const formatTs = (epochSec: number) => {
        const dt = new Date(epochSec * 1000);
        if (tf === "1d") {
          return dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        }
        if ((tf === "1m" || tf === "3m" || tf === "5m") && !rangeOverride) {
          return dt.toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
            timeZone: "Asia/Kolkata",
          });
        }
        const day = dt.toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          timeZone: "Asia/Kolkata",
        });
        const hm = dt.toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Kolkata",
        });
        return `${day} ${hm}`;
      };

      const maxBars = rangeOverride ? 400 : 125;
      const validRaw = raw
        .filter((b) => {
          if (b.length < 5 || b[1] == null || b[2] == null || b[3] == null || b[4] == null) {
            return false;
          }
          const o = Number(b[1]);
          const h = Number(b[2]);
          const l = Number(b[3]);
          const c = Number(b[4]);
          return (
            Number.isFinite(o) &&
            Number.isFinite(h) &&
            Number.isFinite(l) &&
            Number.isFinite(c) &&
            o > 0 &&
            h > 0 &&
            l > 0 &&
            c > 0 &&
            h >= l &&
            h >= Math.max(o, c) &&
            l <= Math.min(o, c) &&
            normalizeEpochMs(b[0], now) !== null
          );
        })
        .slice(-maxBars);
      const candles = validRaw.map(([epochRaw, o, h, l, c, v]) => {
        const epochSec = Math.round((normalizeEpochMs(epochRaw, now) ?? now) / 1000);
        const vol = Math.max(0, Number(v || 0));
        return {
          timestamp: formatTs(epochSec),
          open: Number(Number(o).toFixed(2)),
          high: Number(Number(h).toFixed(2)),
          low: Number(Number(l).toFixed(2)),
          close: Number(Number(c).toFixed(2)),
          volume: vol,
          volumeAvailable: vol > 0,
          isDemo: false,
          source: `Groww Public NSE Chart (${inst} ${tf})`,
        };
      });

      const lastEpochMs = validRaw.length
        ? normalizeEpochMs(validRaw[validRaw.length - 1][0], now)
        : null;
      const hasAnyVolume = candles.some((c) => c.volume > 0);
      const missingFields = hasAnyVolume ? [] : ["volume (NSE spot index bars report 0 exchange volume)"];
      const provenance = buildServerProvenance({
        source: "Groww Public NSE Charting API",
        exchange: "NSE",
        instrument: inst,
        marketTimestampMs: lastEpochMs,
        marketTimestampLabel:
          candles[candles.length - 1]?.timestamp ||
          (lastEpochMs ? new Date(lastEpochMs).toISOString() : undefined),
        fetchedAtMs: now,
        maxStaleMs: tf === "1d" ? 24 * 60 * 60 * 1000 : 120_000,
        missingFields,
      });

      const lastClose = candles[candles.length - 1]?.close ?? 0;
      const payload = {
        connected: true,
        source: "Groww Public NSE Charting API",
        symbol: inst,
        instrument: inst,
        timeframe: tf,
        fetchedAt: new Date().toISOString(),
        regularMarketPrice: lastClose,
        candles: candles.map((c) => ({ ...c, classification: provenance.classification })),
        provenance,
      };

      growwChartCache.set(cacheKey, { fetchedAt: now, payload });
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        connected: false,
        source: "Groww Public NSE Charting API",
        instrument: inst,
        timeframe: tf,
        error: msg,
      });
    }
  });

  // Public Groww Live Option Chain + Futures + Spot API (NIFTY & BANKNIFTY)
  app.get("/api/market-data/groww-chain", async (req: Request, res: Response) => {
    const inst: "NIFTY" | "BANKNIFTY" =
      req.query.instrument === "BANKNIFTY" ? "BANKNIFTY" : "NIFTY";
    const slug = inst === "BANKNIFTY" ? "nifty-bank" : "nifty";
    const expiryRaw = String(req.query.expiry || "").trim();
    const expiryIso = parseLabelToIsoExpiry(expiryRaw);
    const forceRefresh = req.query.refresh === "true";

    const cacheKey = `${inst}_${expiryIso || "default"}`;
    const now = Date.now();
    const cached = growwChainCache.get(cacheKey);
    if (!forceRefresh && cached && now - cached.fetchedAt < 10_000) {
      res.json(cached.payload);
      return;
    }

    const url = `https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives/${slug}${
      expiryIso ? `?expiry=${encodeURIComponent(expiryIso)}` : ""
    }`;

    interface GrowwOptionContract {
      strikePrice?: number;
      growwContractId?: string;
      longDisplayName?: string;
      token?: string;
      marketLot?: number;
      ltp?: number;
      close?: number;
      openInterest?: number;
      prevOpenInterest?: number;
      volume?: number;
      totalBuyQty?: number;
      totalSellQty?: number;
    }

    interface GrowwChainResponse {
      optionChain?: {
        expiryDetailsDto?: {
          expiryDates?: string[];
          currentExpiry?: string;
          expiryLotSize?: number;
        };
        optionChains?: Array<{
          strikePrice?: number;
          callOption?: GrowwOptionContract;
          putOption?: GrowwOptionContract;
        }>;
      };
      futures?: Array<{
        contract?: string;
        expiry?: string;
        livePrice?: {
          ltp?: number;
          close?: number;
          dayChangePerc?: number;
          openInterest?: number;
          prevOpenInterest?: number;
          volume?: number;
          tsInMillis?: number;
        };
      }>;
      livePrice?: {
        value?: number;
        dayChange?: number;
        dayChangePerc?: number;
        tsInMillis?: number;
      };
    }

    try {
      const data = await fetchGrowwJson<GrowwChainResponse>(url, 10000);
      const rawChains = data.optionChain?.optionChains || [];
      if (!rawChains.length) {
        throw new Error(`No option chain strikes returned by Groww for ${inst}`);
      }

      const spotPrice = Number(data.livePrice?.value || 0);
      if (!spotPrice) {
        throw new Error(`Missing spot price in Groww response for ${inst}`);
      }

      const lotSize =
        Number(data.optionChain?.expiryDetailsDto?.expiryLotSize) ||
        (inst === "NIFTY" ? 65 : 30);
      const currentIso = data.optionChain?.expiryDetailsDto?.currentExpiry || expiryIso || "";
      const activeExpiry = formatIsoExpiryLabel(currentIso);
      const dte = currentIso ? daysToExpiryFromIso(currentIso) : 7;

      const expiries = (data.optionChain?.expiryDetailsDto?.expiryDates || [])
        .slice(0, 6)
        .map((iso) => ({
          label: formatIsoExpiryLabel(iso),
          dte: daysToExpiryFromIso(iso),
        }));

      // Build Futures contracts sorted nearest expiry first
      const futuresRaw = [...(data.futures || [])].sort(
        (a, b) => parseFuturesExpiryMs(a.expiry || "") - parseFuturesExpiryMs(b.expiry || "")
      );

      const futures = futuresRaw.map((f) => {
        const lp = f.livePrice || {};
        const rawFutPrice = Number(lp.ltp || lp.close || 0);
        const hasFutPrice = Number.isFinite(rawFutPrice) && rawFutPrice > 0;
        const pct = Number((lp.dayChangePerc || 0).toFixed(2));
        const oiShares = Math.round(Number(lp.openInterest || 0) * lotSize);
        const prevOiShares = Math.round(Number(lp.prevOpenInterest || 0) * lotSize);
        const hasPrevOi = prevOiShares > 0;
        const oiChg = hasPrevOi ? oiShares - prevOiShares : null;
        const oiChgPct =
          oiChg !== null ? Number(((oiChg / prevOiShares) * 100).toFixed(2)) : null;
        const volShares = Math.round(Number(lp.volume || 0) * lotSize);
        const expMs = parseFuturesExpiryMs(f.expiry || "");
        const futDte = Math.max(1, Math.ceil((expMs - Date.now()) / (24 * 60 * 60 * 1000)));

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
          symbol: f.contract || `${inst} FUT`,
          instrument: inst,
          expiry: (f.expiry || "").trim().toUpperCase(),
          daysToExpiry: futDte,
          spotPrice: Number(spotPrice.toFixed(2)),
          futuresPrice: hasFutPrice ? Number(rawFutPrice.toFixed(2)) : null,
          changePct: pct,
          volume: volShares,
          openInterest: oiShares,
          oiChange: oiChg,
          oiChangePct: oiChgPct,
          bid: null,
          ask: null,
          lotSize,
          buildupType,
          depthAvailable: false,
          estimatedBidAsk: false,
          quoteTimestampMs: normalizeEpochMs(lp.tsInMillis, now),
          isDemo: false,
        };
      });

      // Sort strikes ascending and center ±7 strikes around spotPrice
      const sortedRows = rawChains
        .filter((r) => typeof r.strikePrice === "number" && r.strikePrice > 0)
        .map((r) => ({
          strike: Math.round((r.strikePrice as number) / 100),
          callOption: r.callOption,
          putOption: r.putOption,
        }))
        .sort((a, b) => a.strike - b.strike);

      let atmIdx = 0;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < sortedRows.length; i++) {
        const dist = Math.abs(sortedRows[i].strike - spotPrice);
        if (dist < bestDist) {
          bestDist = dist;
          atmIdx = i;
        }
      }
      const startIdx = Math.max(0, Math.min(sortedRows.length - 15, atmIdx - 7));
      const sliceRows = sortedRows.slice(startIdx, startIdx + 15);
      const atmStrike = sortedRows[atmIdx]?.strike ?? sliceRows[Math.floor(sliceRows.length / 2)]?.strike;

      const buildLeg = (
        strike: number,
        optType: "CE" | "PE",
        opt?: GrowwOptionContract
      ) => {
        const ltp = Number(opt?.ltp || opt?.close || 0);
        const legLot = Number(opt?.marketLot || lotSize);
        const oi = Math.round(Number(opt?.openInterest || 0) * legLot);
        const prevOi = Math.round(Number(opt?.prevOpenInterest || 0) * legLot);
        const hasPrevOi = prevOi > 0;
        const oiChange = hasPrevOi ? oi - prevOi : null;
        const volume = Math.round(Number(opt?.volume || 0) * legLot);

        const ivResult = solveImpliedVol(ltp, spotPrice, strike, dte, optType, 0.14);
        const ivDecimal = ivResult.iv;
        const greeks = bsmPriceAndGreeks(spotPrice, strike, dte, ivDecimal, optType);

        // Groww public option-chain endpoint omits top-of-book L1/L2 bid/ask: never fabricate proxy spreads
        return {
          strike,
          expiry: activeExpiry,
          optionType: optType,
          symbolToken: opt?.token,
          tradingSymbol: opt?.growwContractId,
          lotSize: legLot,
          ltp: Number(ltp.toFixed(2)),
          bid: null,
          ask: null,
          oi,
          oiChange,
          volume,
          iv: Number((ivDecimal * 100).toFixed(2)),
          delta: greeks.delta,
          gamma: greeks.gamma,
          theta: greeks.theta,
          vega: greeks.vega,
          spreadPct: null,
          depthAvailable: false,
          estimatedBidAsk: false,
          ivSource: ivResult.ivSource,
          isDemo: false,
        };
      };

      const optionChain = sliceRows.map((r) => ({
        strike: r.strike,
        isAtm: r.strike === atmStrike,
        ce: buildLeg(r.strike, "CE", r.callOption),
        pe: buildLeg(r.strike, "PE", r.putOption),
      }));

      const fetchedIso = new Date(now).toISOString();
      const rawExchangeTs =
        normalizeEpochMs(data.livePrice?.tsInMillis, now) ??
        normalizeEpochMs(futuresRaw[0]?.livePrice?.tsInMillis, now);
      const missingFields = [
        "L1/L2 Bid-Ask Depth (unavailable on public Groww feed)",
        "FII/DII Participant OI",
      ];
      if (!futures.some((f) => f.futuresPrice !== null)) {
        missingFields.push("Futures contract LTP");
      }

      const provenance = buildServerProvenance({
        source: "Groww Public NSE Derivatives",
        exchange: "NFO",
        instrument: inst,
        marketTimestampMs: rawExchangeTs,
        fetchedAtMs: now,
        maxStaleMs: 120_000,
        missingFields,
      });

      const payload = {
        connected: true,
        source: "Groww Public NSE Derivatives",
        instrument: inst,
        spotPrice: Number(spotPrice.toFixed(2)),
        spotChange: Number((data.livePrice?.dayChange || 0).toFixed(2)),
        spotChangePct: Number((data.livePrice?.dayChangePerc || 0).toFixed(2)),
        activeExpiry,
        dte,
        lotSize,
        expiries,
        futures,
        optionChain,
        greeksSource: "Market-IV Solved BSM Greeks (Groww LTP)",
        fetchedAt: fetchedIso,
        provenance,
      };

      growwChainCache.set(cacheKey, { fetchedAt: now, payload });
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        connected: false,
        source: "Groww Public NSE Derivatives",
        instrument: inst,
        error: msg,
      });
    }
  });

  // Real Last-3-Months (90 days) NSE Spot Dataset directly from Groww Public Charting API
  let cached3mBundle: { fetchedAt: number; payload: unknown } | null = null;

  app.get("/api/market-data/groww-historical-3m", async (req: Request, res: Response) => {
    const forceRefresh = req.query.refresh === "true";
    const now = Date.now();
    if (!forceRefresh && cached3mBundle && now - cached3mBundle.fetchedAt < 10 * 60_000) {
      res.json(cached3mBundle.payload);
      return;
    }

    const fetchGrowwRange = async (
      inst: "NIFTY" | "BANKNIFTY",
      tf: "5m" | "15m" | "1h" | "1d",
      startMs: number,
      endMs: number
    ) => {
      const intervalMap = { "5m": 5, "15m": 15, "1h": 60, "1d": 1440 } as const;
      const mins = intervalMap[tf];
      const url = `https://groww.in/v1/api/charting_service/v2/chart/exchange/NSE/segment/CASH/${inst}?startTimeInMillis=${startMs}&endTimeInMillis=${endMs}&intervalInMinutes=${mins}&minimal=false`;
      const json = await fetchGrowwJson<{
        candles?: Array<[number, number, number, number, number, number | null]>;
      }>(url, 12000);
      const raw = json.candles || [];
      const dedupe = new Map<
        number,
        {
          timestamp: string;
          open: number;
          high: number;
          low: number;
          close: number;
          volume: number;
          volumeAvailable: boolean;
          isDemo: boolean;
          classification: "HISTORICAL_MARKET_DATA";
          source: string;
        }
      >();

      for (const b of raw) {
        if (b.length < 5 || b[1] == null || b[2] == null || b[3] == null || b[4] == null) continue;
        const o = Number(b[1]);
        const h = Number(b[2]);
        const l = Number(b[3]);
        const c = Number(b[4]);
        if (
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
        const tsMs = normalizeEpochMs(b[0], now);
        if (tsMs === null) continue;
        const dt = new Date(tsMs);
        const dateIst = dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        const timeIst = dt.toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Kolkata",
        });
        const label = tf === "1d" ? dateIst : `${dateIst} ${timeIst}`;
        const vol = Math.max(0, Number(b[5] || 0));
        dedupe.set(tsMs, {
          timestamp: label,
          open: Number(o.toFixed(2)),
          high: Number(h.toFixed(2)),
          low: Number(l.toFixed(2)),
          close: Number(c.toFixed(2)),
          volume: vol,
          volumeAvailable: vol > 0,
          isDemo: false,
          classification: "HISTORICAL_MARKET_DATA",
          source: `Groww Historical 3M NSE (${inst} ${tf})`,
        });
      }

      return Array.from(dedupe.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, c]) => c);
    };

    const fetchInst5m90d = async (inst: "NIFTY" | "BANKNIFTY") => {
      const c1 = now - 90 * 86_400_000;
      const c2 = now - 60 * 86_400_000;
      const c3 = now - 30 * 86_400_000;
      const chunks = await Promise.all([
        fetchGrowwRange(inst, "5m", c1, c2),
        fetchGrowwRange(inst, "5m", c2, c3),
        fetchGrowwRange(inst, "5m", c3, now),
      ]);
      const seen = new Map<string, (typeof chunks)[0][0]>();
      for (const arr of chunks) {
        for (const bar of arr) seen.set(bar.timestamp, bar);
      }
      return Array.from(seen.values()).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    };

    try {
      const start90Ms = now - 90 * 86_400_000;
      const [
        nifty5m,
        bank5m,
        nifty15m,
        bank15m,
        nifty1h,
        bank1h,
        nifty1d,
        bank1d,
      ] = await Promise.all([
        fetchInst5m90d("NIFTY"),
        fetchInst5m90d("BANKNIFTY"),
        fetchGrowwRange("NIFTY", "15m", start90Ms, now),
        fetchGrowwRange("BANKNIFTY", "15m", start90Ms, now),
        fetchGrowwRange("NIFTY", "1h", start90Ms, now),
        fetchGrowwRange("BANKNIFTY", "1h", start90Ms, now),
        fetchGrowwRange("NIFTY", "1d", start90Ms, now),
        fetchGrowwRange("BANKNIFTY", "1d", start90Ms, now),
      ]);

      const firstTs = nifty5m[0]?.timestamp.slice(0, 10) || nifty1d[0]?.timestamp || "";
      const lastTs =
        nifty5m[nifty5m.length - 1]?.timestamp.slice(0, 10) ||
        nifty1d[nifty1d.length - 1]?.timestamp ||
        "";
      const endMs = Date.parse(lastTs);

      const provenance = buildServerProvenance({
        source: "Groww Public NSE Charting API (Last 3 Months)",
        exchange: "NSE",
        instrument: "NIFTY",
        marketTimestampMs: Number.isFinite(endMs) ? endMs : now,
        fetchedAtMs: now,
        maxStaleMs: 24 * 60 * 60 * 1000,
        missingFields: ["Historical Expired NFO Option Ticks (Spot OHLCV Evaluated Without Fabrication)"],
      });
      provenance.classification = "HISTORICAL_MARKET_DATA";

      const payload = {
        connected: true,
        provider: "GROWW",
        source: "Groww Public NSE Charting API (Last 3 Months)",
        fetchedAt: new Date(now).toISOString(),
        periodStart: firstTs,
        periodEnd: lastTs,
        daysCovered: 90,
        niftyCandles: nifty1d,
        bankNiftyCandles: bank1d,
        series: {
          NIFTY: {
            "5m": nifty5m,
            "15m": nifty15m,
            "1h": nifty1h,
            "1d": nifty1d,
          },
          BANKNIFTY: {
            "5m": bank5m,
            "15m": bank15m,
            "1h": bank1h,
            "1d": bank1d,
          },
        },
        expiredOptionsDisclosure:
          `Genuine Groww NSE spot historical bars over the last 3 months (${firstTs} to ${lastTs}: ${nifty5m.length} NIFTY 5m / ${nifty15m.length} 15m / ${nifty1d.length} 1d bars). Zero computed candles or Yahoo Finance data.`,
        provenance,
      };

      cached3mBundle = { fetchedAt: now, payload };
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        connected: false,
        provider: "GROWW",
        source: "Groww Public NSE Charting API (Last 3 Months)",
        error: msg,
      });
    }
  });
}
