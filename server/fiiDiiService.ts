import type {
  FiiDiiBundle,
  FiiDiiFlowRecord,
  FiiDiiSourceHealth,
} from '../src/types/domain';

let cachedFiiDii: { fetchedAtMs: number; bundle: FiiDiiBundle } | null = null;
let lastValidFlowRecord: FiiDiiFlowRecord | null = null;
let lastValidHistory: FiiDiiFlowRecord[] = [];

function parseNum(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[₹,\s]/g, '');
    if (!cleaned || cleaned === '-' || cleaned === 'NA') return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

async function fetchTextWithTimeout(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 7000
): Promise<{ status: number; text: string; ok: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal, headers });
    const text = await res.text();
    return { status: res.status, text, ok: res.ok };
  } finally {
    clearTimeout(timer);
  }
}

async function probeNseFiiDii(nowIso: string): Promise<{
  health: FiiDiiSourceHealth[];
  records: FiiDiiFlowRecord[];
}> {
  const reportUrl = 'https://www.nseindia.com/reports/fii-dii';
  const apiUrl = 'https://www.nseindia.com/api/fiidiiTradeReact';
  const browserHeaders = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    Accept: 'application/json, text/html, */*',
    'Accept-Language': 'en-US,en;q=0.9',
  };

  const health: FiiDiiSourceHealth[] = [];
  const records: FiiDiiFlowRecord[] = [];
  let cookieHeader = '';

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const pageRes = await fetch(reportUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: browserHeaders,
    });
    clearTimeout(timer);
    const rawSetCookie = pageRes.headers.get('set-cookie');
    if (rawSetCookie) {
      cookieHeader = rawSetCookie
        .split(/,(?=[^;]+=)/)
        .map((c) => c.split(';')[0].trim())
        .filter(Boolean)
        .join('; ');
    }
    health.push({
      name: 'NSE India — FII/DII Report Page',
      url: reportUrl,
      status: pageRes.ok ? 'HTML_ONLY' : 'BLOCKED',
      httpStatus: pageRes.status,
      reason: pageRes.ok
        ? 'NSE FII/DII HTML shell responded.'
        : `HTTP ${pageRes.status} from NSE FII/DII page.`,
      lastCheckedAt: nowIso,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    health.push({
      name: 'NSE India — FII/DII Report Page',
      url: reportUrl,
      status: /abort|timeout/i.test(msg) ? 'TIMEOUT' : 'BLOCKED',
      httpStatus: null,
      reason: msg,
      lastCheckedAt: nowIso,
    });
  }

  try {
    const res = await fetchTextWithTimeout(apiUrl, {
      ...browserHeaders,
      Referer: reportUrl,
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    });
    if (!res.ok) {
      health.push({
        name: 'NSE India — FII/DII JSON API',
        url: apiUrl,
        status: 'BLOCKED',
        httpStatus: res.status,
        reason: `HTTP ${res.status} returned by NSE API edge.`,
        lastCheckedAt: nowIso,
      });
      return { health, records };
    }

    const parsed = JSON.parse(res.text) as Array<{
      category?: string;
      date?: string;
      buyValue?: string | number;
      sellValue?: string | number;
      netValue?: string | number;
    }>;

    if (!Array.isArray(parsed) || parsed.length === 0) {
      health.push({
        name: 'NSE India — FII/DII JSON API',
        url: apiUrl,
        status: 'EMPTY',
        httpStatus: res.status,
        reason: 'NSE FII/DII JSON response contained no rows.',
        lastCheckedAt: nowIso,
      });
      return { health, records };
    }

    const fiiRow = parsed.find((r) => /fii|fpi/i.test(String(r.category || '')));
    const diiRow = parsed.find((r) => /dii/i.test(String(r.category || '')));
    const dateStr = String(fiiRow?.date || diiRow?.date || '').trim() || nowIso.slice(0, 10);

    const fiiBuy = parseNum(fiiRow?.buyValue);
    const fiiSell = parseNum(fiiRow?.sellValue);
    const fiiNet = parseNum(fiiRow?.netValue);
    const diiBuy = parseNum(diiRow?.buyValue);
    const diiSell = parseNum(diiRow?.sellValue);
    const diiNet = parseNum(diiRow?.netValue);
    const totalNet =
      fiiNet !== null && diiNet !== null ? Number((fiiNet + diiNet).toFixed(2)) : null;

    if (fiiNet !== null || diiNet !== null) {
      records.push({
        date: dateStr,
        segment: 'CASH_MARKET',
        fiiGrossBuyCr: fiiBuy,
        fiiGrossSellCr: fiiSell,
        fiiNetCr: fiiNet,
        diiGrossBuyCr: diiBuy,
        diiGrossSellCr: diiSell,
        diiNetCr: diiNet,
        totalNetCr: totalNet,
        source: 'NSE India (Provisional Cash Market)',
        sourceUrl: reportUrl,
        status: 'PROVISIONAL',
        fetchedAt: nowIso,
      });
    }

    health.push({
      name: 'NSE India — FII/DII JSON API',
      url: apiUrl,
      status: records.length > 0 ? 'AVAILABLE' : 'EMPTY',
      httpStatus: res.status,
      reason:
        records.length > 0
          ? `Retrieved NSE provisional FII/DII cash market numbers for ${dateStr}.`
          : 'Parsed JSON lacked numeric FII/DII net values.',
      lastCheckedAt: nowIso,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    health.push({
      name: 'NSE India — FII/DII JSON API',
      url: apiUrl,
      status: /abort|timeout/i.test(msg) ? 'TIMEOUT' : 'BLOCKED',
      httpStatus: null,
      reason: msg,
      lastCheckedAt: nowIso,
    });
  }

  return { health, records };
}

function tryExtractDepositoryFlowFromHtml(
  html: string,
  sourceName: string,
  sourceUrl: string,
  nowIso: string
): FiiDiiFlowRecord | null {
  // Look for explicit date + numeric net FPI/FII cash equity table rows
  const stripped = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const dateMatch = stripped.match(
    /\b(\d{1,2}[-/ ](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d{1,2})[-/ ]20\d{2}|20\d{2}-\d{2}-\d{2})\b/i
  );
  // Look for "Equity" followed by Buy / Sell / Net numbers
  const eqMatch = stripped.match(
    /Equity[^0-9-]{0,40}([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+(-?[\d,]+\.\d{2})/i
  );
  if (!eqMatch) return null;
  const buy = parseNum(eqMatch[1]);
  const sell = parseNum(eqMatch[2]);
  const net = parseNum(eqMatch[3]);
  if (net === null) return null;
  return {
    date: dateMatch?.[1] || nowIso.slice(0, 10),
    segment: 'CASH_MARKET',
    fiiGrossBuyCr: buy,
    fiiGrossSellCr: sell,
    fiiNetCr: net,
    diiGrossBuyCr: null,
    diiGrossSellCr: null,
    diiNetCr: null,
    totalNetCr: net,
    source: sourceName,
    sourceUrl,
    status: 'FINAL',
    fetchedAt: nowIso,
  };
}

async function probeSecondaryDepository(
  name: string,
  url: string,
  nowIso: string
): Promise<{ health: FiiDiiSourceHealth; record: FiiDiiFlowRecord | null }> {
  try {
    const res = await fetchTextWithTimeout(url, {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9',
    });
    if (!res.ok) {
      return {
        health: {
          name,
          url,
          status: 'BLOCKED',
          httpStatus: res.status,
          reason: `HTTP ${res.status} returned by upstream.`,
          lastCheckedAt: nowIso,
        },
        record: null,
      };
    }
    const extracted = tryExtractDepositoryFlowFromHtml(res.text, name, url, nowIso);
    return {
      health: {
        name,
        url,
        status: extracted ? 'AVAILABLE' : 'HTML_ONLY',
        httpStatus: res.status,
        reason: extracted
          ? `Extracted equity FPI stats for ${extracted.date}.`
          : `HTTP ${res.status} reachable, HTML table requires browser session or ASPX postback for tabular parsing.`,
        lastCheckedAt: nowIso,
      },
      record: extracted,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      health: {
        name,
        url,
        status: /abort|timeout/i.test(msg) ? 'TIMEOUT' : 'BLOCKED',
        httpStatus: null,
        reason: msg,
        lastCheckedAt: nowIso,
      },
      record: null,
    };
  }
}

export async function fetchFiiDiiBundle(forceRefresh = false): Promise<FiiDiiBundle> {
  if (!forceRefresh && cachedFiiDii && Date.now() - cachedFiiDii.fetchedAtMs < 120_000) {
    return cachedFiiDii.bundle;
  }

  const nowIso = new Date().toISOString();
  const [nseRes, sebiRes, nsdlRes, cdslRes] = await Promise.all([
    probeNseFiiDii(nowIso),
    probeSecondaryDepository(
      'SEBI — FPI Investment Statistics',
      'https://www.sebi.gov.in/statistics/fpi-investment.html',
      nowIso
    ),
    probeSecondaryDepository(
      'NSDL — FPI Latest Daily Report',
      'https://fpi.nsdl.co.in/web/Reports/Latest.aspx',
      nowIso
    ),
    probeSecondaryDepository(
      'CDSL — FII Daily Data',
      'https://www.cdslindia.com/Publications/FIIDailyData.aspx',
      nowIso
    ),
  ]);

  const sources: FiiDiiSourceHealth[] = [
    ...nseRes.health,
    sebiRes.health,
    nsdlRes.health,
    cdslRes.health,
  ];

  const liveRecords: FiiDiiFlowRecord[] = [
    ...nseRes.records,
    ...(sebiRes.record ? [sebiRes.record] : []),
    ...(nsdlRes.record ? [nsdlRes.record] : []),
    ...(cdslRes.record ? [cdslRes.record] : []),
  ];

  let latest: FiiDiiFlowRecord | null = liveRecords[0] ?? null;
  let history: FiiDiiFlowRecord[] = liveRecords;
  let isStaleRetained = false;
  let staleNote: string | null = null;

  if (latest) {
    lastValidFlowRecord = latest;
    lastValidHistory = liveRecords;
  } else if (lastValidFlowRecord) {
    latest = lastValidFlowRecord;
    history = lastValidHistory;
    isStaleRetained = true;
    staleNote = `Live FII/DII sources temporarily unreachable at ${nowIso}; retaining last genuine verified observation from ${lastValidFlowRecord.date} (${lastValidFlowRecord.source}).`;
  } else {
    staleNote =
      'All public FII/DII institutional endpoints (NSE, SEBI, NSDL, CDSL) currently blocked automated extraction or returned empty HTML shells. No hardcoded values substituted.';
  }

  const bundle: FiiDiiBundle = {
    fetchedAt: nowIso,
    unit: 'INR Crore',
    latest,
    history,
    isStaleRetained,
    staleNote,
    derivativesOiNote:
      'Cash Market FII/FPI & DII Equity Flows only (₹ Crore). Participant-wise F&O Index/Stock Derivatives OI requires separate NSE Participant-Wise OI archival or authorized broker analytics.',
    sources,
  };

  cachedFiiDii = { fetchedAtMs: Date.now(), bundle };
  return bundle;
}
