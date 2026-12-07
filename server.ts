import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, Type } from "@google/genai";
import { isAngelSessionConnected, registerAngelSmartApiRoutes } from "./server/angelSmartApi.ts";
import { registerGrowwMarketDataRoutes } from "./server/growwMarketData.ts";
import { fetchNewsMacroBundle, buildAiCouncilNewsContext } from "./server/newsMacroService.ts";
import { fetchFiiDiiBundle } from "./server/fiiDiiService.ts";
import { validatePaperTradeExecution, type SafetyGateInput } from "./src/lib/tradeSafetyGate.ts";
import { calculateSimulatedCharges } from "./src/lib/quantEngine.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProduction = process.env.NODE_ENV === "production";
const PORT = isProduction
  ? Number(process.env.PORT || 3000)
  : Number(process.env.DEFAULT_APP_PORT || 3000);

interface CouncilRequestPayload {
  instrument: string;
  timeframe: string;
  marketSnapshot: Record<string, unknown>;
  strategyContext?: string;
}

const NSE_MCP_URL = "https://mcp.nseindia.in/bhavcopy/cm/mcp";
const NSE_CMMKT_MCP_URL = "https://mcp.nseindia.in/cmmkt/mcp";
let mcpRpcCounter = 1;

interface McpCacheEntry {
  fetchedAt: number;
  payload: unknown;
}
let nseMcpCache: McpCacheEntry | null = null;
let nseCmmktCache: McpCacheEntry | null = null;
const yahooIntradayCache = new Map<string, McpCacheEntry>();

async function callNseMcpTool<T>(
  endpointUrl: string,
  toolName: string,
  args: Record<string, unknown>
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  const res = await fetch(endpointUrl, {
    method: "POST",
    signal: controller.signal,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: mcpRpcCounter++,
      method: "tools/call",
      params: { name: toolName, arguments: args },
    }),
  });
  clearTimeout(timer);
  if (!res.ok) {
    throw new Error(`NSE MCP HTTP ${res.status}`);
  }
  const rpc = (await res.json()) as {
    result?: { content?: Array<{ type: string; text?: string }>; isError?: boolean };
    error?: { message?: string };
  };
  if (rpc.error) {
    throw new Error(rpc.error.message || "NSE MCP RPC error");
  }
  const text = rpc.result?.content?.[0]?.text;
  if (!text) {
    throw new Error(`Empty response from NSE MCP tool ${toolName}`);
  }
  if (rpc.result?.isError) {
    throw new Error(text);
  }
  return JSON.parse(text) as T;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  // Basic HTTP security headers (iframe-safe; never set X-Frame-Options: DENY)
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  // Lightweight per-IP sliding-window rate limiter for compute/auth endpoints
  const rateBuckets = new Map<string, number[]>();
  const rateLimit = (maxRequests: number, windowMs: number) => {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const ip = req.ip || req.socket.remoteAddress || "unknown";
      const key = `${req.baseUrl}${req.path}:${ip}`;
      const nowMs = Date.now();
      const recent = (rateBuckets.get(key) || []).filter((ts) => nowMs - ts < windowMs);
      if (recent.length >= maxRequests) {
        res.status(429).json({
          error: "Too many requests; please wait briefly before retrying.",
          code: "RATE_LIMITED",
        });
        return;
      }
      recent.push(nowMs);
      rateBuckets.set(key, recent);
      next();
    };
  };

  app.use("/api/broker/angel", rateLimit(90, 60_000));

  // Angel One SmartAPI routes (OAuth callback, server TOTP login, live F&O quotes/Greeks/candles)
  registerAngelSmartApiRoutes(app);

  // Groww Public NSE Market Data routes (1m-1d index charts, live option chains, futures & Market-IV Greeks)
  registerGrowwMarketDataRoutes(app);

  // Health & real server status endpoint (never fabricates external connections)
  app.get("/api/health", (req, res) => {
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY");
    const angelKeyConfigured = Boolean(
      process.env.ANGEL_ONE_API_KEY && process.env.ANGEL_ONE_API_KEY !== "MY_ANGEL_ONE_API_KEY"
    );
    const angelLive = isAngelSessionConnected(req);
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      environment: isProduction ? "production" : "development",
      services: {
        geminiCouncil: {
          configured: geminiConfigured,
          model: "gemini-4-hydrogen",
          status: geminiConfigured ? "available" : "not_configured",
        },
        nseBhavcopyMcp: {
          configured: true,
          endpoint: NSE_MCP_URL,
          status: nseMcpCache ? "connected" : "ready",
          scope: "Official NSE Daily EOD Bhavcopy (Cash Equities, Indices, India VIX, Market Breadth)",
        },
        nseLiveCmMcp: {
          configured: true,
          endpoint: NSE_CMMKT_MCP_URL,
          status: nseCmmktCache ? "connected" : "ready",
          scope: "Official NSE Live Cash Market MCP (1-min Indices, India VIX, Sectoral Indices, Movers & Stock Quotes)",
        },
        growwPublicData: {
          configured: true,
          status: "ready",
          scope: "Groww Public NSE Charts (1m-1d), Option Chains, Futures & Market-IV Greeks",
        },
        yahooIntradayIndexFeed: {
          configured: true,
          status: yahooIntradayCache.size > 0 ? "connected" : "ready",
          scope: "Backup Public Yahoo Finance Intraday Spot Index OHLC (1m-1h for ^NSEI & ^NSEBANK)",
        },
        nseIntradayDerivativesFeed: {
          configured: angelKeyConfigured,
          status: angelLive ? "connected" : angelKeyConfigured ? "awaiting_login" : "not_configured",
          provider: "Angel One SmartAPI",
          targetUrl: "https://smartapi.angelone.in/",
          note: angelLive
            ? "Connected to Angel One SmartAPI for live NIFTY/BANKNIFTY NFO futures, option chains, Greeks & market depth."
            : angelKeyConfigured
            ? "ANGEL_ONE_API_KEY detected on server. Click Connect Angel One in Data Sources & Connections to start a live F&O session."
            : "Add ANGEL_ONE_API_KEY in AI Studio Secrets to connect your Angel One SmartAPI account (₹0/month).",
        },
        googleDrive: {
          configured: false,
          status: "not_configured",
          note: "Google Drive archive OAuth not yet authorized.",
        },
      },
    });
  });

  // Real Official NSE Bhavcopy MCP data endpoint
  app.get("/api/market-data/nse-bhavcopy", async (req, res) => {
    const forceRefresh = req.query.refresh === "true";
    const now = Date.now();
    if (!forceRefresh && nseMcpCache && now - nseMcpCache.fetchedAt < 60_000) {
      res.json(nseMcpCache.payload);
      return;
    }

    try {
      const [
        cacheStatus,
        niftyHist,
        bankHist,
        vixSnap,
        breadth,
        bulkQuotes,
      ] = await Promise.all([
        callNseMcpTool<Record<string, unknown>>(NSE_MCP_URL, "get_cache_status", {}),
        callNseMcpTool<{
          index: string;
          from_date: string;
          to_date: string;
          trading_days: number;
          data: Array<{
            indexName: string;
            open: number;
            high: number;
            low: number;
            close: number;
            pointsChange: number;
            pctChange: number;
            volume: number;
            turnoverCr?: number;
            pe?: number;
            pb?: number;
            divYield?: number;
            date: string;
          }>;
        }>(NSE_MCP_URL, "get_index_history", { indexName: "Nifty 50", months: 3, endDate: "today" }),
        callNseMcpTool<{
          index: string;
          from_date: string;
          to_date: string;
          trading_days: number;
          data: Array<{
            indexName: string;
            open: number;
            high: number;
            low: number;
            close: number;
            pointsChange: number;
            pctChange: number;
            volume: number;
            turnoverCr?: number;
            pe?: number;
            pb?: number;
            divYield?: number;
            date: string;
          }>;
        }>(NSE_MCP_URL, "get_index_history", { indexName: "Nifty Bank", months: 3, endDate: "today" }),
        callNseMcpTool<{
          date: string;
          indices: Array<{
            indexName: string;
            close: number;
            pointsChange: number;
            pctChange: number;
            date: string;
          }>;
        }>(NSE_MCP_URL, "get_index_snapshot", { date: "today", filter: "India VIX" }),
        callNseMcpTool<{
          date: string;
          total_stocks: number;
          advances: number;
          declines: number;
          unchanged: number;
          ad_ratio: number;
          total_volume: number;
        }>(NSE_MCP_URL, "get_market_breadth", { date: "today" }),
        callNseMcpTool<{
          quotes: Array<{
            symbol: string;
            close: number;
            open: number;
            high: number;
            low: number;
            prev_close: number;
            pct_change: number;
            volume: number;
            date: string;
          }>;
        }>(NSE_MCP_URL, "get_bulk_quote", {
          symbols: ["HDFCBANK", "ICICIBANK", "SBIN", "KOTAKBANK", "AXISBANK", "RELIANCE", "INFY", "TCS", "ITC", "LT"],
        }),
      ]);

      const niftyLatest = niftyHist.data[niftyHist.data.length - 1] || null;
      const bankLatest = bankHist.data[bankHist.data.length - 1] || null;
      const vixLatest = vixSnap.indices?.[0] || null;

      const payload = {
        connected: true,
        source: "NSE Official Bhavcopy MCP",
        endpoint: NSE_MCP_URL,
        fetchedAt: new Date().toISOString(),
        asOfDate: niftyLatest?.date || breadth.date,
        scopeNote: "Official Daily EOD Cash & Index Bhavcopy. Intraday ticks and F&O option chains are not included in CM Bhavcopy.",
        cacheStatus,
        indices: {
          NIFTY: {
            latest: niftyLatest,
            history: niftyHist.data,
          },
          BANKNIFTY: {
            latest: bankLatest,
            history: bankHist.data,
          },
        },
        indiaVix: vixLatest,
        breadth,
        constituents: bulkQuotes.quotes || [],
      };

      nseMcpCache = { fetchedAt: now, payload };
      res.json(payload);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("NSE Bhavcopy MCP error:", msg);
      res.status(502).json({
        connected: false,
        source: "NSE Official Bhavcopy MCP",
        endpoint: NSE_MCP_URL,
        error: msg,
      });
    }
  });

  // Real Official NSE Live Cash Market MCP data endpoint (https://mcp.nseindia.in/cmmkt/mcp)
  app.get("/api/market-data/nse-cmmkt", async (req, res) => {
    const forceRefresh = req.query.refresh === "true";
    const now = Date.now();
    if (!forceRefresh && nseCmmktCache && now - nseCmmktCache.fetchedAt < 45_000) {
      res.json(nseCmmktCache.payload);
      return;
    }

    try {
      const constituentSymbols = [
        "HDFCBANK",
        "ICICIBANK",
        "SBIN",
        "KOTAKBANK",
        "AXISBANK",
        "RELIANCE",
        "INFY",
        "TCS",
        "ITC",
        "LT",
      ];

      interface LiveIndexItem {
        indexName: string;
        last: number;
        previousClose: number;
        change: number;
        percChange: number;
        open?: number;
        high?: number;
        low?: number;
        timeVal?: string;
      }

      const [derivIndices, sectoralIndices, vixQuote, niftyMovers, bankMovers, allStocksStatus, ...stockQuotes] =
        await Promise.all([
          callNseMcpTool<{
            nseTimestamp: string;
            updatedAt: string;
            indices?: { derivatives?: LiveIndexItem[] };
          }>(NSE_CMMKT_MCP_URL, "cm_get_live_indices", { group: "derivatives", nameFilter: "" }),
          callNseMcpTool<{
            nseTimestamp: string;
            updatedAt: string;
            indices?: { sectoral?: LiveIndexItem[] };
          }>(NSE_CMMKT_MCP_URL, "cm_get_live_indices", { group: "sectoral", nameFilter: "" }),
          callNseMcpTool<{
            nseTimestamp: string;
            updatedAt: string;
            index?: LiveIndexItem & {
              yearHigh?: number;
              yearLow?: number;
              comparisons?: {
                oneWeekAgo?: { baseDate: string; baseValue: number; changePct: number };
                oneMonthAgo?: { baseDate: string; baseValue: number; changePct: number };
                oneYearAgo?: { baseDate: string; baseValue: number; changePct: number };
              };
            };
          }>(NSE_CMMKT_MCP_URL, "cm_get_index_quote", { indexName: "INDIA VIX" }),
          callNseMcpTool<{
            gainers?: Array<{ symbol: string; ltp: number; prev_price: number; perChange: number; turnover: string }>;
            losers?: Array<{ symbol: string; ltp: number; prev_price: number; perChange: number; turnover: string }>;
          }>(NSE_CMMKT_MCP_URL, "nse_get_market_movers", { indexName: "NIFTY", limit: 5 }),
          callNseMcpTool<{
            gainers?: Array<{ symbol: string; ltp: number; prev_price: number; perChange: number; turnover: string }>;
            losers?: Array<{ symbol: string; ltp: number; prev_price: number; perChange: number; turnover: string }>;
          }>(NSE_CMMKT_MCP_URL, "nse_get_market_movers", { indexName: "BANKNIFTY", limit: 5 }),
          callNseMcpTool<{
            available: boolean;
            lastCrawled: string;
            crawlIntervalMinutes: number;
            segmentCounts?: Record<string, number>;
          }>(NSE_CMMKT_MCP_URL, "cm_get_allstocks_status", {}),
          ...constituentSymbols.map((symbol) =>
            callNseMcpTool<{
              updatedAt?: string;
              stock?: {
                symbol: string;
                openPrice: number;
                highPrice: number;
                lowPrice: number;
                preClosePrice: number;
                lastTradedPrice: number;
                change: number;
                perChange: number;
                volume: number;
                latestTimestamp?: string;
              };
            }>(NSE_CMMKT_MCP_URL, "cm_get_stock_quote", { symbol }).catch(() => null)
          ),
        ]);

      const derivList = derivIndices.indices?.derivatives || [];
      const niftyLive = derivList.find((i) => i.indexName === "NIFTY 50") || null;
      const bankLive = derivList.find((i) => i.indexName === "NIFTY BANK") || null;

      const parsedQuotes = stockQuotes
        .map((q) => q?.stock)
        .filter((s): s is NonNullable<typeof s> => Boolean(s));

      const payload = {
        connected: true,
        source: "NSE Official Live Cash Market MCP",
        endpoint: NSE_CMMKT_MCP_URL,
        fetchedAt: new Date().toISOString(),
        nseTimestamp: derivIndices.nseTimestamp,
        scopeNote:
          "Official NSE Live Cash Market feed (1-min refresh during 09:15–15:30 IST; latest published close outside market hours). Does not include F&O option chains or futures order books.",
        status: allStocksStatus,
        indices: {
          NIFTY: niftyLive,
          BANKNIFTY: bankLive,
          allDerivatives: derivList,
          sectoral: sectoralIndices.indices?.sectoral || [],
        },
        indiaVix: vixQuote.index || null,
        movers: {
          NIFTY: niftyMovers,
          BANKNIFTY: bankMovers,
        },
        constituents: parsedQuotes,
      };

      nseCmmktCache = { fetchedAt: now, payload };
      res.json(payload);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("NSE Live CM MCP error:", msg);
      res.status(502).json({
        connected: false,
        source: "NSE Official Live Cash Market MCP",
        endpoint: NSE_CMMKT_MCP_URL,
        error: msg,
      });
    }
  });

  // Free Public Intraday Spot Index OHLC Feed (Yahoo Finance ^NSEI & ^NSEBANK)
  app.get("/api/market-data/yahoo-intraday", async (req, res) => {
    const inst = req.query.instrument === "BANKNIFTY" ? "BANKNIFTY" : "NIFTY";
    const tfRaw = String(req.query.timeframe || "15m");
    const allowedTfs = ["1m", "3m", "5m", "15m", "30m", "1h"];
    const tf = allowedTfs.includes(tfRaw) ? tfRaw : "15m";
    const forceRefresh = req.query.refresh === "true";
    const cacheKey = `${inst}_${tf}`;
    const now = Date.now();
    const cached = yahooIntradayCache.get(cacheKey);
    if (!forceRefresh && cached && now - cached.fetchedAt < 30_000) {
      res.json(cached.payload);
      return;
    }

    const yahooSym = inst === "BANKNIFTY" ? "^NSEBANK" : "^NSEI";
    const mapping: Record<string, { range: string; interval: string }> = {
      "1m": { range: "1d", interval: "1m" },
      "3m": { range: "1d", interval: "1m" },
      "5m": { range: "5d", interval: "5m" },
      "15m": { range: "5d", interval: "15m" },
      "30m": { range: "1mo", interval: "30m" },
      "1h": { range: "1mo", interval: "60m" },
    };
    const { range, interval } = mapping[tf];

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
        yahooSym
      )}?range=${range}&interval=${interval}`;
      const r = await fetch(url, {
        signal: controller.signal,
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      clearTimeout(timer);
      if (!r.ok) {
        throw new Error(`Yahoo Finance HTTP ${r.status}`);
      }
      const data = (await r.json()) as {
        chart?: {
          result?: Array<{
            meta?: { regularMarketPrice?: number; regularMarketTime?: number };
            timestamp?: number[];
            indicators?: {
              quote?: Array<{
                open?: Array<number | null>;
                high?: Array<number | null>;
                low?: Array<number | null>;
                close?: Array<number | null>;
                volume?: Array<number | null>;
              }>;
            };
          }>;
        };
      };

      const result = data.chart?.result?.[0];
      const tsList = result?.timestamp || [];
      const quote = result?.indicators?.quote?.[0];
      if (!result || !quote || tsList.length === 0) {
        throw new Error("Empty intraday chart payload from Yahoo Finance");
      }

      const rawBars: Array<{
        epochSec: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
      }> = [];

      for (let i = 0; i < tsList.length; i++) {
        const o = quote.open?.[i];
        const h = quote.high?.[i];
        const l = quote.low?.[i];
        const c = quote.close?.[i];
        if (o == null || h == null || l == null || c == null) continue;
        rawBars.push({
          epochSec: tsList[i],
          open: Number(o.toFixed(2)),
          high: Number(h.toFixed(2)),
          low: Number(l.toFixed(2)),
          close: Number(c.toFixed(2)),
          volume: Number(quote.volume?.[i] || 0),
        });
      }

      const formatIstLabel = (epochSec: number) => {
        const dt = new Date(epochSec * 1000);
        if (tf === "1m" || tf === "3m" || tf === "5m") {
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

      const validOhlcBars = rawBars.filter(
        (b) =>
          Number.isFinite(b.epochSec) &&
          b.open > 0 &&
          b.high > 0 &&
          b.low > 0 &&
          b.close > 0 &&
          b.high >= b.low &&
          b.high >= Math.max(b.open, b.close) &&
          b.low <= Math.min(b.open, b.close)
      );

      let finalCandles = validOhlcBars.map((b) => ({
        timestamp: formatIstLabel(b.epochSec),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
        volumeAvailable: b.volume > 0,
        isDemo: false,
        source: `Yahoo Finance Free Spot Index (${yahooSym})`,
      }));

      if (tf === "3m") {
        // Align aggregation strictly to 3-minute (180s) clock buckets anchored in IST (+19800s)
        const buckets = new Map<number, typeof validOhlcBars>();
        for (const bar of validOhlcBars) {
          const istEpochSec = bar.epochSec + 19800;
          const bucketKey = Math.floor(istEpochSec / 180) * 180 - 19800;
          const arr = buckets.get(bucketKey) || [];
          arr.push(bar);
          buckets.set(bucketKey, arr);
        }
        finalCandles = Array.from(buckets.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([bucketEpochSec, chunk]) => {
            const vol = chunk.reduce((s, x) => s + x.volume, 0);
            return {
              timestamp: formatIstLabel(bucketEpochSec),
              open: chunk[0].open,
              high: Number(Math.max(...chunk.map((x) => x.high)).toFixed(2)),
              low: Number(Math.min(...chunk.map((x) => x.low)).toFixed(2)),
              close: chunk[chunk.length - 1].close,
              volume: vol,
              volumeAvailable: vol > 0,
              isDemo: false,
              source: `Yahoo Finance Free Spot Index (${yahooSym}, IST 3m clock-bucketed)`,
            };
          });
      }

      const payload = {
        connected: true,
        source: "Yahoo Finance Free Public Index Feed",
        symbol: yahooSym,
        instrument: inst,
        timeframe: tf,
        fetchedAt: new Date().toISOString(),
        regularMarketPrice: result.meta?.regularMarketPrice ?? finalCandles[finalCandles.length - 1]?.close,
        candles: finalCandles.slice(-96),
      };

      yahooIntradayCache.set(cacheKey, { fetchedAt: now, payload });
      res.json(payload);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("Yahoo intraday error:", msg);
      res.status(502).json({
        connected: false,
        source: "Yahoo Finance Free Public Index Feed",
        symbol: yahooSym,
        instrument: inst,
        timeframe: tf,
        error: msg,
      });
    }
  });

  // Live probe against fixed NSE URL (safe fixed endpoint; never fakes success)
  app.post("/api/market-data/test-nse", async (_req, res) => {
    const targetUrl = "https://www.nseindia.in/";
    const startedAt = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const response = await fetch(targetUrl, {
        method: "GET",
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept: "text/html,application/json",
        },
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - startedAt;
      const serverHeader = response.headers.get("server") || "unknown";

      res.json({
        testedAt: new Date().toISOString(),
        targetUrl,
        reachable: response.ok,
        httpStatus: response.status,
        serverHeader,
        latencyMs,
        feedStatus: response.ok ? "available_web_only" : "blocked_or_denied",
        reason: response.ok
          ? "Website responded, but public HTML pages are not a licensed real-time derivatives feed."
          : `NSE edge returned HTTP ${response.status} (${serverHeader}). Automated server access is blocked; connect an authorized SEBI broker or market-data vendor API instead.`,
      });
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      res.status(502).json({
        testedAt: new Date().toISOString(),
        targetUrl,
        reachable: false,
        httpStatus: null,
        latencyMs,
        feedStatus: "error",
        reason: error instanceof Error ? error.message : "Network probe failed.",
      });
    }
  });

  // Real public Central-Bank, Exchange, Regulatory & Macro News feed (35 endpoints; consensus explicitly null)
  app.get("/api/market-data/news-macro", async (req, res) => {
    try {
      const asOf = typeof req.query.asOf === "string" ? req.query.asOf : undefined;
      const forceRefresh = req.query.refresh === "true";
      const bundle = await fetchNewsMacroBundle(asOf, forceRefresh);
      res.json(bundle);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      res.status(502).json({
        fetchedAt: new Date().toISOString(),
        asOfIso: new Date().toISOString(),
        connectedSources: [],
        unreachableSources: [{ source: "News/Macro Service", reason: msg }],
        sourceHealth: [],
        missingCapabilities: [msg],
        highImpactRiskWindow: false,
        items: [],
        disclosureNote: "Public macro/news aggregator encountered an upstream error.",
      });
    }
  });

  // Normalized AI Council News Context endpoint
  app.get("/api/council/news-context", async (req, res) => {
    try {
      const asOf = typeof req.query.asOf === "string" ? req.query.asOf : undefined;
      const forceRefresh = req.query.refresh === "true";
      const bundle = await fetchNewsMacroBundle(asOf, forceRefresh);
      const context =
        bundle.aiCouncilNewsContext ??
        buildAiCouncilNewsContext(bundle.items, bundle.sourceHealth, bundle.asOfIso);
      res.json(context);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      res.status(502).json({ error: msg });
    }
  });

  // Genuine FII/FPI & DII Cash-Market Flows (NSE, SEBI, NSDL, CDSL; zero hardcoded data)
  app.get("/api/market-data/fii-dii", async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === "true";
      const bundle = await fetchFiiDiiBundle(forceRefresh);
      res.json(bundle);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      res.status(502).json({
        fetchedAt: new Date().toISOString(),
        unit: "INR Crore",
        latest: null,
        history: [],
        isStaleRetained: false,
        staleNote: `FII/DII service error: ${msg}`,
        derivativesOiNote:
          "Cash Market FII/FPI & DII Equity Flows only (INR Crore).",
        sources: [],
      });
    }
  });

  // Server-side Paper-Trade Safety Gate Validation & Transaction Cost Estimation
  app.post("/api/paper-trades/validate", rateLimit(60, 60_000), (req, res) => {
    const body = req.body as Partial<SafetyGateInput> | undefined;
    if (
      !body ||
      (body.mode !== "manual" && body.mode !== "auto") ||
      (body.instrument !== "NIFTY" && body.instrument !== "BANKNIFTY") ||
      typeof body.contractSymbol !== "string" ||
      (body.segment !== "INDEX" && body.segment !== "FUTURES" && body.segment !== "OPTION") ||
      (body.side !== "BUY" && body.side !== "SELL") ||
      !body.workspace ||
      typeof body.workspace.maxOpenLots !== "number" ||
      typeof body.workspace.maxDailyPaperLoss !== "number"
    ) {
      res.status(400).json({
        allowed: false,
        error: "Malformed paper-trade safety validation payload.",
      });
      return;
    }

    const gateInput: SafetyGateInput = {
      mode: body.mode,
      instrument: body.instrument,
      contractSymbol: body.contractSymbol,
      segment: body.segment,
      optionType: body.optionType || "NONE",
      strike: Number(body.strike ?? 0),
      expiry: String(body.expiry ?? ""),
      side: body.side,
      quantity: Number(body.quantity ?? 0),
      lotSize: Number(body.lotSize ?? 0),
      entryPrice: Number(body.entryPrice ?? 0),
      stopLoss: Number(body.stopLoss ?? 0),
      targetPrice: Number(body.targetPrice ?? 0),
      strategyTag: String(body.strategyTag ?? "Manual"),
      strategyId: typeof body.strategyId === "string" ? body.strategyId : undefined,
      strategyAccount: body.strategyAccount,
      isDemoData: Boolean(body.isDemoData),
      allowDemoReplay: Boolean(body.allowDemoReplay),
      provenance: body.provenance,
      existingTrades: Array.isArray(body.existingTrades) ? body.existingTrades : [],
      workspace: body.workspace,
      auditCriticalBlocked: Boolean(body.auditCriticalBlocked),
      auditCalculationFailed: Boolean(body.auditCalculationFailed),
      minRewardToRisk: typeof body.minRewardToRisk === "number" ? body.minRewardToRisk : undefined,
      openUnrealizedPnl: typeof body.openUnrealizedPnl === "number" ? body.openUnrealizedPnl : 0,
    };

    const gate = validatePaperTradeExecution(gateInput);
    const estimatedCharges =
      gateInput.entryPrice > 0 && gateInput.quantity > 0
        ? calculateSimulatedCharges({
            segment: gateInput.segment,
            side: gateInput.side,
            entryPrice: gateInput.entryPrice,
            exitPrice: gateInput.targetPrice > 0 ? gateInput.targetPrice : gateInput.entryPrice,
            quantity: gateInput.quantity,
            tradeDate: new Date().toISOString(),
          })
        : 0;

    if (!gate.allowed) {
      res.status(422).json({
        allowed: false,
        gate,
        estimatedCharges,
      });
      return;
    }

    res.json({
      allowed: true,
      gate,
      estimatedCharges,
    });
  });

  // Server-side AI Council evaluation using @google/genai
  app.post("/api/council/evaluate", rateLimit(20, 60_000), async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      res.status(503).json({
        error: "GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets to run live AI Council deliberations.",
        code: "GEMINI_NOT_CONFIGURED",
      });
      return;
    }

    const body = req.body as Partial<CouncilRequestPayload>;
    if (!body || !body.instrument || !body.marketSnapshot) {
      res.status(400).json({
        error: "Missing instrument or marketSnapshot in request payload.",
        code: "INVALID_PAYLOAD",
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const snap = body.marketSnapshot as {
        deterministicRiskVeto?: { riskVetoApplied?: boolean; riskVetoReasons?: string[] };
        candidateRankings?: Array<{
          strategyId: string;
          strategyName: string;
          eligibility: string;
          score: number;
          rationale: string;
        }>;
      };
      const deterministicVeto = Boolean(snap?.deterministicRiskVeto?.riskVetoApplied);
      const deterministicVetoReasons = Array.isArray(snap?.deterministicRiskVeto?.riskVetoReasons)
        ? snap.deterministicRiskVeto!.riskVetoReasons
        : [];

      const prompt = [
        `You are simulating an institutional 7-role Indian Index Derivatives AI Council evaluating ${body.instrument} on the ${body.timeframe || "15m"} timeframe.`,
        `CRITICAL HONESTY & GOVERNANCE RULES:`,
        `1. Respect data provenance strictly (LIVE_MARKET_DATA vs HISTORICAL_MARKET_DATA vs SIMULATED_DATA). Never claim historical or simulated data is live tick flow.`,
        `2. Never treat correlated indicators (EMA + MACD + close slope) as independent confirmations.`,
        `3. Separate Directional Score (-100 to +100), Strategy Quality Score (0 to 100), and Execution Quality Score (0 to 100).`,
        `4. Never output fake calibrated probabilities unless sample size >= 100 validated out-of-sample trades exists.`,
        `5. HARD RISK VETO INVARIANT: If deterministicRiskVeto.riskVetoApplied is true, Risk Manager MUST apply a veto and finalVerdict MUST be "WAIT / NO TRADE" and selectedStrategyId MUST be "WAIT / NO TRADE".`,
        `6. Convene ALL 7 independent institutional roles in the "analysts" array:`,
        `   - Market Regime Analyst (Trend / Range / High-Vol classification)`,
        `   - Strategy Research Analyst (Evaluates High-Low Opening Range & 5m ATM Volume Profile and all 17 individual institutional, SMC, Order Flow, MACD & Fibonacci strategies)`,
        `   - Quantitative Analyst (Multi-factor causality, statistical edge, drawdown bounds)`,
        `   - Derivatives Analyst (Futures basis/OI buildup, ATM IV, Greeks, put-call skew, bid-ask spread)`,
        `   - Risk Manager (Hard veto on liquidity/spread/staleness/demo/daily-loss/max-lots)`,
        `   - Independent Challenger (Steelmans the opposite side & flags overfitting or single-regime fragility)`,
        `   - Chief Strategy Selector (Selects optimal strategy from candidateRankings or outputs "WAIT / NO TRADE")`,
        ``,
        `Strategy Context: ${body.strategyContext || "High-Low Opening Range + 17 Individual ATM Options Strategies"}`,
        `Market Snapshot JSON:`,
        JSON.stringify(body.marketSnapshot, null, 2),
      ].join("\n");

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          systemInstruction:
            "You are an institutional Indian derivatives research council. Output strictly valid JSON matching the schema. Convene all 7 specified roles, honor deterministic Risk Manager vetoes without override, distinguish live vs historical vs simulated data, and output selectedStrategyId.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              finalVerdict: {
                type: Type.STRING,
                description: "Must be one of: WAIT / NO TRADE, BULLISH RESEARCH BIAS, BEARISH RESEARCH BIAS, NEUTRAL / RANGE",
              },
              selectedStrategyId: { type: Type.STRING },
              riskVetoApplied: { type: Type.BOOLEAN },
              riskVetoReasons: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              directionalScore: { type: Type.NUMBER },
              strategyQualityScore: { type: Type.NUMBER },
              executionQualityScore: { type: Type.NUMBER },
              calibratedProbabilityNote: { type: Type.STRING },
              dataQualityCaveat: { type: Type.STRING },
              chairmanSynthesis: { type: Type.STRING },
              keyDisagreements: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              missingDataFlags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              candidateRankings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    strategyId: { type: Type.STRING },
                    strategyName: { type: Type.STRING },
                    eligibility: { type: Type.STRING },
                    score: { type: Type.NUMBER },
                    rationale: { type: Type.STRING },
                  },
                  required: ["strategyId", "strategyName", "eligibility", "score", "rationale"],
                },
              },
              analysts: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    role: { type: Type.STRING },
                    stance: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                    evidenceSummary: { type: Type.STRING },
                    uncertaintyNote: { type: Type.STRING },
                    correlationWarning: { type: Type.STRING },
                  },
                  required: [
                    "role",
                    "stance",
                    "confidence",
                    "evidenceSummary",
                    "uncertaintyNote",
                  ],
                },
              },
            },
            required: [
              "finalVerdict",
              "selectedStrategyId",
              "riskVetoApplied",
              "riskVetoReasons",
              "directionalScore",
              "strategyQualityScore",
              "executionQualityScore",
              "calibratedProbabilityNote",
              "dataQualityCaveat",
              "chairmanSynthesis",
              "keyDisagreements",
              "missingDataFlags",
              "analysts",
            ],
          },
        },
      });

      const rawText = (response.text ?? "").trim();
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      // Server-side safety enforcement: AI cannot override deterministic Risk Manager veto
      if (deterministicVeto) {
        parsed.finalVerdict = "WAIT / NO TRADE";
        parsed.selectedStrategyId = "WAIT / NO TRADE";
        parsed.riskVetoApplied = true;
        parsed.riskVetoReasons = Array.from(
          new Set([...(Array.isArray(parsed.riskVetoReasons) ? (parsed.riskVetoReasons as string[]) : []), ...deterministicVetoReasons])
        );
      }
      if (!Array.isArray(parsed.candidateRankings) && Array.isArray(snap?.candidateRankings)) {
        parsed.candidateRankings = snap.candidateRankings;
      }

      res.json({
        generatedAt: new Date().toISOString(),
        model: "gemini-4-hydrogen",
        instrument: body.instrument,
        timeframe: body.timeframe || "15m",
        result: parsed,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("AI Council evaluation error:", message);
      res.status(502).json({
        error: `AI Council call failed: ${message}`,
        code: "GEMINI_UPSTREAM_ERROR",
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`IndiDerivatives Research Desk server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
