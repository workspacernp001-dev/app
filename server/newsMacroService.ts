import type {
  AiCouncilNewsContext,
  InstrumentSymbol,
  NewsCausalImpactDirection,
  NewsConfirmationStatus,
  NewsImportanceLevel,
  NewsMacroBundle,
  NewsMacroCategory,
  NewsMacroItem,
  NewsSourceHealth,
  NewsSourceType,
} from '../src/types/domain';

interface RegistryFeedConfig {
  id: string;
  name: string;
  region: NewsSourceHealth['region'];
  url: string;
  feedKind: NewsSourceHealth['feedKind'];
  sourceType: NewsSourceType;
  reliability: NewsMacroItem['reliability'];
  confirmationStatus: NewsConfirmationStatus;
  defaultCategory: NewsMacroCategory;
  defaultSectors: string[];
  affectedInstruments: InstrumentSymbol[];
}

export const MANDATORY_NEWS_SOURCE_REGISTRY: RegistryFeedConfig[] = [
  // India Exchanges & Derivatives Coverage (Open Accessible RSS Feeds)
  {
    id: 'google-news-nse-fando',
    name: 'NSE, NIFTY & SEBI Derivatives News RSS',
    region: 'INDIA_NSE',
    url: 'https://news.google.com/rss/search?q=NSE+NIFTY+BANKNIFTY+SEBI+derivatives&hl=en-IN&gl=IN&ceid=IN:en',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Derivatives & Expiry Structure',
    defaultSectors: ['NIFTY 50', 'BANK NIFTY', 'Derivatives'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'google-news-fii-dii',
    name: 'India FII/FPI & DII Flows News RSS',
    region: 'INDIA_NSE',
    url: 'https://news.google.com/rss/search?q=FII+DII+India+stock+market+flows&hl=en-IN&gl=IN&ceid=IN:en',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Institutional Flows (FII/FPI/DII)',
    defaultSectors: ['NIFTY 50', 'BANK NIFTY'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'bs-markets-rss',
    name: 'Business Standard — Markets RSS',
    region: 'INDIA_NSE',
    url: 'https://www.business-standard.com/rss/markets-106.rss',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Corporate Results & Guidance',
    defaultSectors: ['NIFTY 50', 'Equities'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'et-stocks-rss',
    name: 'Economic Times — Stocks & Results RSS',
    region: 'INDIA_NSE',
    url: 'https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Corporate Results & Guidance',
    defaultSectors: ['NIFTY 50', 'Equities'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'ndtv-profit-rss',
    name: 'NDTV Profit — Markets & Corporate RSS',
    region: 'INDIA_NSE',
    url: 'https://feeds.feedburner.com/ndtvprofit-latest',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Corporate Results & Guidance',
    defaultSectors: ['NIFTY 50', 'Equities'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'nse-bhavcopy-mcp',
    name: 'NSE Bhavcopy MCP (Market Data Feed — Excluded from News)',
    region: 'INDIA_NSE',
    url: 'https://mcp.nseindia.in/bhavcopy/cm/mcp',
    feedKind: 'MARKET_DATA_FEED',
    sourceType: 'exchange_regulatory',
    reliability: 'EXCHANGE_REGULATORY',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Derivatives & Expiry Structure',
    defaultSectors: ['Market Data Feed'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'nse-cmmkt-mcp',
    name: 'NSE Live CM MCP (Market Data Feed — Excluded from News)',
    region: 'INDIA_NSE',
    url: 'https://mcp.nseindia.in/cmmkt/mcp',
    feedKind: 'MARKET_DATA_FEED',
    sourceType: 'exchange_regulatory',
    reliability: 'EXCHANGE_REGULATORY',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Derivatives & Expiry Structure',
    defaultSectors: ['Market Data Feed'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },

  // BSE & Indian Markets
  {
    id: 'bse-notices-xml',
    name: 'BSE India — Notices XML',
    region: 'INDIA_BSE',
    url: 'https://www.bseindia.com/data/xml/notices.xml',
    feedKind: 'NEWS_XML',
    sourceType: 'exchange_regulatory',
    reliability: 'EXCHANGE_REGULATORY',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Exchange & Regulatory Circulars',
    defaultSectors: ['Indian Equities', 'Derivatives'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'et-markets-rss',
    name: 'Economic Times — Markets RSS',
    region: 'INDIA_BSE',
    url: 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Global Equity & Risk Sentiment',
    defaultSectors: ['Indian Equities', 'NIFTY 50'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },

  // SEBI
  {
    id: 'sebi-rss',
    name: 'SEBI — Official RSS Feed',
    region: 'INDIA_SEBI',
    url: 'https://www.sebi.gov.in/sebirss.xml',
    feedKind: 'NEWS_RSS',
    sourceType: 'exchange_regulatory',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Exchange & Regulatory Circulars',
    defaultSectors: ['Derivatives Regulation', 'NIFTY 50', 'BANK NIFTY'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'sebi-home',
    name: 'SEBI — Regulatory Portal',
    region: 'INDIA_SEBI',
    url: 'https://www.sebi.gov.in/',
    feedKind: 'NEWS_HTML',
    sourceType: 'exchange_regulatory',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Exchange & Regulatory Circulars',
    defaultSectors: ['Capital Markets Regulation'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },

  // RBI & Banking Finance
  {
    id: 'rbi-press-rss',
    name: 'RBI — Press Releases RSS',
    region: 'INDIA_RBI',
    url: 'https://www.rbi.org.in/pressreleases_rss.xml',
    feedKind: 'NEWS_RSS',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Central Bank Policy & Liquidity',
    defaultSectors: ['BANK NIFTY', 'Financials', 'NIFTY 50'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'rbi-notifications-rss',
    name: 'RBI — Notifications RSS',
    region: 'INDIA_RBI',
    url: 'https://www.rbi.org.in/notifications_rss.xml',
    feedKind: 'NEWS_RSS',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Banking & Financial Sector News',
    defaultSectors: ['BANK NIFTY', 'Financials'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'rbi-home',
    name: 'RBI — Portal',
    region: 'INDIA_RBI',
    url: 'https://www.rbi.org.in/',
    feedKind: 'NEWS_HTML',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Central Bank Policy & Liquidity',
    defaultSectors: ['BANK NIFTY', 'Sovereign Rates'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'bs-finance-rss',
    name: 'Business Standard — Banking & Finance RSS',
    region: 'INDIA_RBI',
    url: 'https://www.business-standard.com/rss/finance-103.rss',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Banking & Financial Sector News',
    defaultSectors: ['BANK NIFTY', 'Financials'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },

  // Gov of India & India Economy
  {
    id: 'pib-rss',
    name: 'PIB India — Finance & Commerce RSS',
    region: 'INDIA_GOV',
    url: 'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3&reg=3',
    feedKind: 'NEWS_RSS',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Government Policy & Fiscal Announcements',
    defaultSectors: ['NIFTY 50', 'Infrastructure', 'PSU'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'pib-home',
    name: 'PIB India — Press Information Bureau',
    region: 'INDIA_GOV',
    url: 'https://www.pib.gov.in/',
    feedKind: 'NEWS_HTML',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Government Policy & Fiscal Announcements',
    defaultSectors: ['India Policy'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'bs-economy-rss',
    name: 'Business Standard — Economy & Policy RSS',
    region: 'INDIA_GOV',
    url: 'https://www.business-standard.com/rss/economy-policy-102.rss',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Government Policy & Fiscal Announcements',
    defaultSectors: ['NIFTY 50', 'BANK NIFTY', 'Sovereign Bonds'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'incometax',
    name: 'Income Tax India Portal',
    region: 'INDIA_GOV',
    url: 'https://www.incometax.gov.in/',
    feedKind: 'NEWS_HTML',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Taxation & Regulatory Reform',
    defaultSectors: ['Taxation', 'Equities'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'et-economy-rss',
    name: 'Economic Times — Economy & GST Policy RSS',
    region: 'INDIA_GOV',
    url: 'https://economictimes.indiatimes.com/news/economy/rssfeeds/1373380680.cms',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Macroeconomic Data',
    defaultSectors: ['Consumption', 'Auto', 'Industrials'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'hindu-bl-economy-rss',
    name: 'Hindu BusinessLine — India Economy RSS',
    region: 'INDIA_GOV',
    url: 'https://www.thehindubusinessline.com/economy/feeder/default.rss',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Macroeconomic Data',
    defaultSectors: ['CPI/IIP/GDP', 'NIFTY 50'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },

  // US Official & Economy
  {
    id: 'fed-monetary-rss',
    name: 'US Federal Reserve — Monetary Policy RSS',
    region: 'US',
    url: 'https://www.federalreserve.gov/feeds/press_monetary.xml',
    feedKind: 'NEWS_RSS',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Central Bank Policy & Liquidity',
    defaultSectors: ['Global Risk Sentiment', 'IT Sector', 'USD/INR & Yields'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'fed-newsevents',
    name: 'US Federal Reserve — News & Events',
    region: 'US',
    url: 'https://www.federalreserve.gov/newsevents.htm',
    feedKind: 'NEWS_HTML',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Central Bank Policy & Liquidity',
    defaultSectors: ['Global Risk Sentiment', 'US Yields'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'us-treasury',
    name: 'US Department of the Treasury',
    region: 'US',
    url: 'https://home.treasury.gov/news',
    feedKind: 'NEWS_HTML',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'FX, Bond Yields & Sovereign Rates',
    defaultSectors: ['US Treasury Yields', 'USD/INR'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'us-eia',
    name: 'US EIA — Energy & Crude Inventory',
    region: 'US',
    url: 'https://www.eia.gov/',
    feedKind: 'NEWS_HTML',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Commodities, Crude Oil & Energy',
    defaultSectors: ['Crude Oil', 'OMCs / Energy', 'INR Inflation'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'cnbc-economy-rss',
    name: 'CNBC — US & Global Economy RSS',
    region: 'US',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Macroeconomic Data',
    defaultSectors: ['US CPI / Payrolls', 'IT Sector', 'Global Equities'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'us-bea',
    name: 'US BEA — GDP & PCE Releases',
    region: 'US',
    url: 'https://www.bea.gov/news',
    feedKind: 'NEWS_HTML',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Macroeconomic Data',
    defaultSectors: ['US GDP / PCE', 'IT Sector'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },

  // International
  {
    id: 'mc-marketreports-rss',
    name: 'Moneycontrol — Market & Commodity Reports RSS',
    region: 'INTERNATIONAL',
    url: 'https://www.moneycontrol.com/rss/marketreports.xml',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Commodities, Crude Oil & Energy',
    defaultSectors: ['Brent Crude', 'India CAD / Energy', 'NIFTY 50'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'ecb-rss',
    name: 'ECB — Press Releases RSS',
    region: 'INTERNATIONAL',
    url: 'https://www.ecb.europa.eu/rss/press.html',
    feedKind: 'NEWS_RSS',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Central Bank Policy & Liquidity',
    defaultSectors: ['Global Rates', 'EUR/USD', 'Global Risk Sentiment'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'ecb-press-html',
    name: 'ECB — Press Index',
    region: 'INTERNATIONAL',
    url: 'https://www.ecb.europa.eu/press/html/index.en.html',
    feedKind: 'NEWS_HTML',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Central Bank Policy & Liquidity',
    defaultSectors: ['Eurozone Rates'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'boe-news',
    name: 'Bank of England — News',
    region: 'INTERNATIONAL',
    url: 'https://www.bankofengland.co.uk/news',
    feedKind: 'NEWS_HTML',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Central Bank Policy & Liquidity',
    defaultSectors: ['UK Rates', 'Global Liquidity'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'bis-speeches-rss',
    name: 'BIS — Central Bank Speeches & Policy RSS',
    region: 'INTERNATIONAL',
    url: 'https://www.bis.org/doclist/cbspeeches.rss',
    feedKind: 'NEWS_RSS',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Central Bank Policy & Liquidity',
    defaultSectors: ['Global Monetary Policy', 'Emerging Markets'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'worldbank-news',
    name: 'World Bank — Macro & Commodity News',
    region: 'INTERNATIONAL',
    url: 'https://www.worldbank.org/en/news',
    feedKind: 'NEWS_HTML',
    sourceType: 'official',
    reliability: 'PRIMARY_OFFICIAL',
    confirmationStatus: 'confirmed',
    defaultCategory: 'Global Equity & Risk Sentiment',
    defaultSectors: ['Global Growth', 'Commodities'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },

  // Media
  {
    id: 'cnbc-finance-rss',
    name: 'CNBC — Global Finance & Markets RSS',
    region: 'MEDIA',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Global Equity & Risk Sentiment',
    defaultSectors: ['Global Equities', 'FX & Commodities'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
  {
    id: 'mw-topstories-rss',
    name: 'MarketWatch — Top Market Stories RSS',
    region: 'MEDIA',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
    feedKind: 'NEWS_RSS',
    sourceType: 'media',
    reliability: 'WIRE_MEDIA',
    confirmationStatus: 'provisional',
    defaultCategory: 'Global Equity & Risk Sentiment',
    defaultSectors: ['US & Global Business'],
    affectedInstruments: ['NIFTY', 'BANKNIFTY'],
  },
];

let cachedNewsBundle: { fetchedAtMs: number; asOfKey: string; bundle: NewsMacroBundle } | null = null;
const lifecycleRegistry = new Map<string, { titleHash: string; firstSeenAt: string }>();

function decodeEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(regex);
  return match ? decodeEntities(match[1]) : '';
}

function canonicalizeUrl(rawUrl: string, baseUrl: string): string {
  try {
    const u = new URL(rawUrl, baseUrl);
    u.hash = '';
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach((p) =>
      u.searchParams.delete(p)
    );
    return u.toString();
  } catch {
    return rawUrl || baseUrl;
  }
}

export function classifyNewsMacroCategory(
  title: string,
  summary: string,
  defaultCategory: NewsMacroCategory
): NewsMacroCategory {
  const text = `${title} ${summary}`.toLowerCase();
  if (/trading halt|technical glitch|outage|connectivity disruption|settlement delay|circuit breaker/.test(text)) {
    return 'Operational / Exchange Disruptions';
  }
  if (/unverified|rumour|rumor|speculation|unconfirmed/.test(text)) {
    return 'Unverified / Rumor';
  }
  if (/lot size|expiry|weekly contract|strike interval|f&o|derivatives|open interest|option chain|margin requirement/.test(text)) {
    return 'Derivatives & Expiry Structure';
  }
  if (/fii|fpi|dii|foreign portfolio|institutional flow/.test(text)) {
    return 'Institutional Flows (FII/FPI/DII)';
  }
  if (/sebi|circular|surveillance|gsm|esm|regulatory framework|exchange notice|compliance/.test(text)) {
    return 'Exchange & Regulatory Circulars';
  }
  if (/rbi|mpc|fomc|ecb|bank of england|federal reserve|repo rate|crr|slr|policy rate|liquidity injection|omo|monetary policy/.test(text)) {
    return 'Central Bank Policy & Liquidity';
  }
  if (/cpi|inflation|gdp|iip|pmi|payroll|unemployment|pce|trade deficit|macroeconomic|industrial production/.test(text)) {
    return 'Macroeconomic Data';
  }
  if (/crude|brent|wti|opec|natural gas|lng|eia inventory|refinery|energy/.test(text)) {
    return 'Commodities, Crude Oil & Energy';
  }
  if (/treasury yield|g-sec|sovereign bond|usd\/inr|dollar index|forex reserve|exchange rate|rupee/.test(text)) {
    return 'FX, Bond Yields & Sovereign Rates';
  }
  if (/gst|income tax|stt|capital gains|taxation|customs duty|surcharge/.test(text)) {
    return 'Taxation & Regulatory Reform';
  }
  if (/budget|fiscal|cabinet approval|ply|pli scheme|subsidy|disinvestment|government policy/.test(text)) {
    return 'Government Policy & Fiscal Announcements';
  }
  if (/merger|acquisition|demerger|buyback|amalgamation|stake sale|open offer|restructuring/.test(text)) {
    return 'Mergers, Acquisitions & Restructuring';
  }
  if (/q[1-4]|quarterly results|ebitda|net profit|guidance|dividend|board meeting|financial results|earnings/.test(text)) {
    return 'Corporate Results & Guidance';
  }
  if (/bank|nbfc|npa|credit growth|lending|deposit|psu bank|hdfc|icici|sbi/.test(text)) {
    return 'Banking & Financial Sector News';
  }
  if (/software|it services|semiconductor|artificial intelligence|\bai\b|cloud|tech/.test(text)) {
    return 'IT, Technology & AI Sector News';
  }
  if (/auto|ev|infrastructure|railway|defence|cement|steel|manufacturing|capex/.test(text)) {
    return 'Industrial, Infrastructure & Auto';
  }
  if (/tariff|sanction|war|missile|middle east|red sea|supply chain|geopolitical/.test(text)) {
    return 'Geopolitical & Supply-Chain Events';
  }
  return defaultCategory;
}

function inferCausalDirectionAndImportance(
  title: string,
  summary: string,
  category: NewsMacroCategory,
  feed: RegistryFeedConfig
): {
  causalImpactDirection: NewsCausalImpactDirection;
  causalImpactRationale: string;
  importance: NewsImportanceLevel;
  impact: NewsMacroItem['impact'];
  sentiment: NewsMacroItem['sentiment'];
  affectedIndicesAndSectors: string[];
} {
  const text = `${title} ${summary}`.toLowerCase();
  const sectors = new Set<string>(feed.defaultSectors);
  if (/bank|rbi|repo|liquidity|credit|nbfc/.test(text)) sectors.add('BANK NIFTY');
  if (/it|ai|usfed|fomc|cpi|treasury/.test(text)) sectors.add('NIFTY IT');
  if (/crude|opec|oil|energy/.test(text)) sectors.add('Energy / OMCs');
  if (/auto|gst|infra|capex/.test(text)) sectors.add('NIFTY Auto / Infra');
  if (/f&o|expiry|margin|lot|sebi/.test(text)) sectors.add('NSE Derivatives');

  let causalImpactDirection: NewsCausalImpactDirection = 'Uncertain';
  let causalImpactRationale = 'Policy/market release recorded; directional equity-derivatives impact requires price confirmation.';
  let sentiment: NewsMacroItem['sentiment'] = 'NEUTRAL';

  if (feed.confirmationStatus === 'unverified') {
    causalImpactDirection = 'Uncertain';
    sentiment = 'UNVERIFIED';
    causalImpactRationale = 'Unverified source; requires official regulatory or exchange confirmation.';
  } else if (/rate cut|accommodative|liquidity injection|stimulus|tax cut|surge|expansion|strong growth|upgrade/.test(text)) {
    causalImpactDirection = 'Positive';
    sentiment = 'DOVISH';
    causalImpactRationale = 'Easing financial conditions or supportive growth catalyst typically lowers discount rates and supports risk appetite.';
  } else if (/rate hike|tighten|hawkish|inflation jump|tariff|sanction|outage|halt|margin hike|default|slump/.test(text)) {
    causalImpactDirection = 'Negative';
    sentiment = /rate hike|tighten|hawkish|inflation/.test(text) ? 'HAWKISH' : 'RISK_OFF';
    causalImpactRationale = 'Tighter liquidity, higher cost of capital, or operational/macro headwind increases near-term volatility risk.';
  } else if (/unchanged|keeps rate|mixed|in line|revises|circular|notice|tender|workshop|seminar/.test(text)) {
    causalImpactDirection = /workshop|seminar|tender|holiday|appointment/.test(text)
      ? 'No material market impact identified'
      : 'Mixed';
    causalImpactRationale =
      causalImpactDirection === 'No material market impact identified'
        ? 'Routine administrative/operational notice with no direct index pricing impact identified.'
        : 'Mixed implications across sectors/maturities.';
  }

  let importance: NewsImportanceLevel = 'Medium';
  let impact: NewsMacroItem['impact'] = 'MEDIUM';
  if (
    /mpc|fomc|repo rate|monetary policy|trading halt|circuit|lot size|stt|union budget|cpi|gdp|sebi.*derivatives|margin/.test(
      text
    )
  ) {
    importance = 'Critical';
    impact = 'HIGH';
  } else if (
    category === 'Central Bank Policy & Liquidity' ||
    category === 'Derivatives & Expiry Structure' ||
    category === 'Macroeconomic Data' ||
    category === 'Operational / Exchange Disruptions' ||
    category === 'Institutional Flows (FII/FPI/DII)'
  ) {
    importance = 'High';
    impact = 'HIGH';
  } else if (causalImpactDirection === 'No material market impact identified') {
    importance = 'Low';
    impact = 'LOW';
  }

  return {
    causalImpactDirection,
    causalImpactRationale,
    importance,
    impact,
    sentiment,
    affectedIndicesAndSectors: Array.from(sectors),
  };
}

function parseInlineDateToIso(text: string): string | null {
  const isoMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    const ms = Date.parse(`${isoMatch[1]}T00:00:00+05:30`);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  const dmyMatch = text.match(
    /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+20\d{2})\b/i
  );
  if (dmyMatch) {
    const ms = Date.parse(dmyMatch[1]);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  return null;
}

function makeItemWithLifecycle(
  partial: Omit<NewsMacroItem, 'lifecycleStatus'>,
  nowIso: string
): NewsMacroItem {
  const titleHash = `${partial.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 64)}:${partial.summary.length}`;
  const prev = lifecycleRegistry.get(partial.canonicalUrl);
  let lifecycleStatus: NewsMacroItem['lifecycleStatus'] = 'new';
  if (prev) {
    if (prev.titleHash !== titleHash) {
      lifecycleStatus = 'updated';
      lifecycleRegistry.set(partial.canonicalUrl, { titleHash, firstSeenAt: prev.firstSeenAt });
    } else if (partial.publishedAt && Date.now() - Date.parse(partial.publishedAt) > 7 * 86_400_000) {
      lifecycleStatus = 'stale';
    } else {
      lifecycleStatus = 'new';
    }
  } else {
    lifecycleRegistry.set(partial.canonicalUrl, { titleHash, firstSeenAt: nowIso });
  }
  return { ...partial, lifecycleStatus };
}

function parseRssOrXmlFeed(
  xml: string,
  feed: RegistryFeedConfig,
  asOfMs: number,
  retrievedAtIso: string
): NewsMacroItem[] {
  const items: NewsMacroItem[] = [];
  const blocks = xml.match(/<(item|entry|notice|row)\b[\s\S]*?<\/\1>/gi) ?? [];

  for (let i = 0; i < blocks.length && items.length < 10; i++) {
    const block = blocks[i];
    const title = extractTag(block, 'title') || extractTag(block, 'subject') || extractTag(block, 'headline');
    if (!title || title.length < 8) continue;

    let link = extractTag(block, 'link') || extractTag(block, 'url');
    if (!link) {
      const hrefMatch = block.match(/<link[^>]+href=["']([^"']+)["']/i);
      link = hrefMatch?.[1] ?? feed.url;
    }
    const canonicalUrl = canonicalizeUrl(link, feed.url);

    const rawDate =
      extractTag(block, 'pubDate') ||
      extractTag(block, 'updated') ||
      extractTag(block, 'published') ||
      extractTag(block, 'dc:date') ||
      extractTag(block, 'date');
    const parsedMs = rawDate ? Date.parse(rawDate) : NaN;
    // STRICT NO-FAKE-TIMESTAMP RULE: leave null if absent/unparseable; filter lookahead only when valid date exists
    if (Number.isFinite(parsedMs) && parsedMs > asOfMs) continue;
    const publishedAt = Number.isFinite(parsedMs) ? new Date(parsedMs).toISOString() : null;

    const description =
      extractTag(block, 'description') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'content') ||
      title;
    const cleanSummary = description.slice(0, 260);

    const category = classifyNewsMacroCategory(title, cleanSummary, feed.defaultCategory);
    const analysis = inferCausalDirectionAndImportance(title, cleanSummary, category, feed);

    items.push(
      makeItemWithLifecycle(
        {
          id: `${feed.id}-${i}-${title.slice(0, 12).replace(/\W/g, '')}`,
          category,
          title,
          source: feed.name,
          sourceType: feed.sourceType,
          reliability: feed.reliability,
          confirmationStatus: feed.confirmationStatus,
          sourceUrl: canonicalUrl,
          canonicalUrl,
          publishedAt,
          retrievedAt: retrievedAtIso,
          eventAt: publishedAt,
          consensus: null,
          actual: null,
          surprise: null,
          affectedInstruments: feed.affectedInstruments,
          affectedIndicesAndSectors: analysis.affectedIndicesAndSectors,
          causalImpactDirection: analysis.causalImpactDirection,
          causalImpactRationale: analysis.causalImpactRationale,
          importance: analysis.importance,
          impact: analysis.impact,
          sentiment: analysis.sentiment,
          verificationStatus: 'VERIFIED_PUBLIC_FEED',
          summary: cleanSummary,
        },
        retrievedAtIso
      )
    );
  }
  return items;
}

function parseHtmlHeadlines(
  html: string,
  feed: RegistryFeedConfig,
  asOfMs: number,
  retrievedAtIso: string
): NewsMacroItem[] {
  const items: NewsMacroItem[] = [];
  const anchorRegex = /<a\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const seenLocal = new Set<string>();

  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(html)) !== null && items.length < 5) {
    const href = match[1].trim();
    const rawText = decodeEntities(match[2]);
    if (!rawText || rawText.length < 24 || rawText.length > 220) continue;
    if (/^(skip to|read more|click here|home|contact|privacy|terms|cookie|login|sign in|menu|subscribe)/i.test(rawText)) {
      continue;
    }
    const lowerHref = href.toLowerCase();
    const looksRelevant =
      /news|press|release|circular|notice|speech|report|article|bulletin|monetary|cpi|gdp|markets|story|fpi|stats/.test(
        lowerHref
      ) || /rate|policy|gdp|cpi|inflation|market|circular|sebi|rbi|crude|yield|tax|fii|dii|bank/i.test(rawText);
    if (!looksRelevant) continue;

    const canonicalUrl = canonicalizeUrl(href, feed.url);
    if (seenLocal.has(canonicalUrl) || seenLocal.has(rawText.toLowerCase())) continue;
    seenLocal.add(canonicalUrl);
    seenLocal.add(rawText.toLowerCase());

    const contextWindow = html.slice(Math.max(0, match.index - 120), Math.min(html.length, match.index + match[0].length + 140));
    const publishedAt = parseInlineDateToIso(decodeEntities(contextWindow));
    if (publishedAt && Date.parse(publishedAt) > asOfMs) continue;

    const category = classifyNewsMacroCategory(rawText, feed.name, feed.defaultCategory);
    const analysis = inferCausalDirectionAndImportance(rawText, feed.name, category, feed);

    items.push(
      makeItemWithLifecycle(
        {
          id: `${feed.id}-h-${items.length}`,
          category,
          title: rawText,
          source: feed.name,
          sourceType: feed.sourceType,
          reliability: feed.reliability,
          confirmationStatus: feed.confirmationStatus,
          sourceUrl: canonicalUrl,
          canonicalUrl,
          publishedAt,
          retrievedAt: retrievedAtIso,
          eventAt: publishedAt,
          consensus: null,
          actual: null,
          surprise: null,
          affectedInstruments: feed.affectedInstruments,
          affectedIndicesAndSectors: analysis.affectedIndicesAndSectors,
          causalImpactDirection: analysis.causalImpactDirection,
          causalImpactRationale: analysis.causalImpactRationale,
          importance: analysis.importance,
          impact: analysis.impact,
          sentiment: analysis.sentiment,
          verificationStatus: 'VERIFIED_PUBLIC_FEED',
          summary: `Captured from ${feed.name} (${feed.url}). Timestamp ${publishedAt ? 'extracted from release listing' : 'not explicitly stated on index link'}.`,
        },
        retrievedAtIso
      )
    );
  }
  return items;
}

async function probeSingleRegistryFeed(
  feed: RegistryFeedConfig,
  asOfMs: number,
  nowIso: string
): Promise<{ health: NewsSourceHealth; items: NewsMacroItem[] }> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);

  if (feed.feedKind === 'MARKET_DATA_FEED') {
    try {
      const res = await fetch(feed.url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - startedAt;
      return {
        health: {
          id: feed.id,
          name: feed.name,
          region: feed.region,
          url: feed.url,
          feedKind: feed.feedKind,
          status: 'NON_NEWS_MARKET_DATA',
          httpStatus: res.status,
          formatDetected: 'MCP JSON-RPC (Market Data Only)',
          itemCount: 0,
          lastCheckedAt: nowIso,
          lastSuccessAt: res.ok ? nowIso : null,
          latencyMs,
          reason: `Strictly classified as MARKET_DATA_FEED (HTTP ${res.status}); never mixed into news items.`,
        },
        items: [],
      };
    } catch (err) {
      clearTimeout(timer);
      return {
        health: {
          id: feed.id,
          name: feed.name,
          region: feed.region,
          url: feed.url,
          feedKind: feed.feedKind,
          status: 'NON_NEWS_MARKET_DATA',
          httpStatus: null,
          formatDetected: 'MCP Market Data Endpoint',
          itemCount: 0,
          lastCheckedAt: nowIso,
          lastSuccessAt: null,
          latencyMs: Date.now() - startedAt,
          reason: `Market-data MCP probe failed (${err instanceof Error ? err.message : String(err)}); kept separate from news.`,
        },
        items: [],
      };
    }
  }

  try {
    const res = await fetch(feed.url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - startedAt;
    const contentType = res.headers.get('content-type') || 'unknown';

    if (!res.ok) {
      return {
        health: {
          id: feed.id,
          name: feed.name,
          region: feed.region,
          url: feed.url,
          feedKind: feed.feedKind,
          status: 'BLOCKED',
          httpStatus: res.status,
          formatDetected: contentType,
          itemCount: 0,
          lastCheckedAt: nowIso,
          lastSuccessAt: null,
          latencyMs,
          reason: `HTTP ${res.status} returned by upstream server.`,
        },
        items: [],
      };
    }

    const body = await res.text();
    const isXml = /<(?:rss|feed|rdf|notices|channel|item|entry)\b/i.test(body.slice(0, 1200));
    const parsedItems = isXml
      ? parseRssOrXmlFeed(body, feed, asOfMs, nowIso)
      : parseHtmlHeadlines(body, feed, asOfMs, nowIso);

    const status: NewsSourceHealth['status'] = parsedItems.length > 0 ? 'AVAILABLE' : 'EMPTY';
    return {
      health: {
        id: feed.id,
        name: feed.name,
        region: feed.region,
        url: feed.url,
        feedKind: feed.feedKind,
        status,
        httpStatus: res.status,
        formatDetected: isXml ? 'RSS / Atom / XML' : 'HTML Portal',
        itemCount: parsedItems.length,
        lastCheckedAt: nowIso,
        lastSuccessAt: status === 'AVAILABLE' ? nowIso : null,
        latencyMs,
        reason:
          status === 'EMPTY'
            ? `HTTP ${res.status} reached, but no structured headlines/items parsed (JS-rendered or portal wrapper).`
            : undefined,
      },
      items: parsedItems,
    };
  } catch (err) {
    clearTimeout(timer);
    const msg = err instanceof Error ? err.message : String(err);
    const isTimeout = /abort|timeout/i.test(msg);
    return {
      health: {
        id: feed.id,
        name: feed.name,
        region: feed.region,
        url: feed.url,
        feedKind: feed.feedKind,
        status: isTimeout ? 'TIMEOUT' : 'BLOCKED',
        httpStatus: null,
        formatDetected: 'unreachable',
        itemCount: 0,
        lastCheckedAt: nowIso,
        lastSuccessAt: null,
        latencyMs: Date.now() - startedAt,
        reason: isTimeout ? 'Timed out (5.5s)' : msg,
      },
      items: [],
    };
  }
}

export function buildAiCouncilNewsContext(
  items: NewsMacroItem[],
  sourceHealth: NewsSourceHealth[],
  asOfIso: string
): AiCouncilNewsContext {
  const highOrCrit = items.filter((i) => i.importance === 'Critical' || i.importance === 'High');
  const eventRiskLevel: AiCouncilNewsContext['eventRiskLevel'] =
    highOrCrit.some((i) => i.importance === 'Critical')
      ? 'ELEVATED'
      : highOrCrit.length > 0
      ? 'MODERATE'
      : 'NORMAL';

  return {
    generatedAt: new Date().toISOString(),
    asOfIso,
    eventRiskLevel,
    criticalOrHighItemsCount: highOrCrit.length,
    activeEventWindows: highOrCrit.slice(0, 6).map((i) => `${i.source}: ${i.title}`),
    items: items.slice(0, 18).map((i) => ({
      id: i.id,
      title: i.title,
      category: i.category,
      source: i.source,
      sourceType: i.sourceType,
      confirmationStatus: i.confirmationStatus,
      importance: i.importance,
      causalImpactDirection: i.causalImpactDirection,
      affectedIndicesAndSectors: i.affectedIndicesAndSectors,
      publishedAt: i.publishedAt,
      retrievedAt: i.retrievedAt,
      summary: i.summary,
      sourceUrl: i.sourceUrl,
    })),
    sourceHealthSummary: {
      availableNewsSources: sourceHealth.filter((s) => s.status === 'AVAILABLE').length,
      blockedOrTimeoutSources: sourceHealth.filter(
        (s) => s.status === 'BLOCKED' || s.status === 'TIMEOUT' || s.status === 'EMPTY'
      ).length,
      marketDataFeedsSeparated: sourceHealth.filter((s) => s.status === 'NON_NEWS_MARKET_DATA').length,
    },
  };
}

export async function fetchNewsMacroBundle(
  asOfIso?: string,
  forceRefresh = false
): Promise<NewsMacroBundle> {
  const now = new Date();
  const parsedAsOf = asOfIso ? Date.parse(asOfIso) : NaN;
  const asOfMs = Number.isFinite(parsedAsOf) ? parsedAsOf : now.getTime();
  const effectiveAsOfIso = new Date(asOfMs).toISOString();
  const asOfKey = asOfIso ? effectiveAsOfIso.slice(0, 16) : 'LIVE';

  if (
    !forceRefresh &&
    cachedNewsBundle &&
    cachedNewsBundle.asOfKey === asOfKey &&
    Date.now() - cachedNewsBundle.fetchedAtMs < 60_000
  ) {
    return cachedNewsBundle.bundle;
  }

  const nowIso = now.toISOString();
  const results = await Promise.all(
    MANDATORY_NEWS_SOURCE_REGISTRY.map((feed) => probeSingleRegistryFeed(feed, asOfMs, nowIso))
  );

  const sourceHealth = results.map((r) => r.health);
  const rawItems = results.flatMap((r) => r.items);

  // Deduplicate across canonical URL and normalized headline
  const dedupedMap = new Map<string, NewsMacroItem>();
  for (const item of rawItems) {
    const normTitle = item.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const dedupeKey = item.canonicalUrl !== item.sourceUrl ? item.canonicalUrl : `${normTitle}`;
    const existing = dedupedMap.get(dedupeKey) ?? dedupedMap.get(normTitle);
    if (existing) {
      // Keep higher-reliability source if duplicated across wire/official
      if (item.reliability === 'PRIMARY_OFFICIAL' && existing.reliability !== 'PRIMARY_OFFICIAL') {
        dedupedMap.set(normTitle, item);
      }
      continue;
    }
    dedupedMap.set(normTitle, item);
  }

  const dedupedItems = Array.from(dedupedMap.values());
  dedupedItems.sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    if (ta !== tb) return tb - ta;
    const rank = { Critical: 4, High: 3, Medium: 2, Low: 1 };
    return rank[b.importance] - rank[a.importance];
  });

  const connectedSources = sourceHealth
    .filter((s) => s.status === 'AVAILABLE')
    .map((s) => s.name);
  const unreachableSources = sourceHealth
    .filter((s) => s.status === 'BLOCKED' || s.status === 'TIMEOUT' || s.status === 'EMPTY')
    .map((s) => ({ source: s.name, reason: s.reason || s.status }));

  const recentWindowMs = 48 * 60 * 60 * 1000;
  const highImpactRiskWindow = dedupedItems.some(
    (item) =>
      (item.importance === 'Critical' || item.importance === 'High') &&
      item.publishedAt !== null &&
      asOfMs - Date.parse(item.publishedAt) <= recentWindowMs
  );

  const aiCouncilNewsContext = buildAiCouncilNewsContext(
    dedupedItems,
    sourceHealth,
    effectiveAsOfIso
  );

  const missingCapabilities = [
    'Licensed Real-Time Economic Consensus & Surprise Expectations Feed (not configured; consensus/actual/surprise fields remain explicitly null).',
    'NSE Bhavcopy & CM Live MCP endpoints are strictly segregated as NON_NEWS_MARKET_DATA.',
  ];
  if (unreachableSources.length > 0) {
    missingCapabilities.push(
      `${unreachableSources.length} configured news endpoint(s) returned HTTP error, timeout, or JS-empty wrapper (see Source Health Matrix).`
    );
  }

  const bundle: NewsMacroBundle = {
    fetchedAt: nowIso,
    asOfIso: effectiveAsOfIso,
    connectedSources,
    unreachableSources,
    sourceHealth,
    missingCapabilities,
    highImpactRiskWindow,
    items: dedupedItems.slice(0, 60),
    aiCouncilNewsContext,
    disclosureNote:
      'All configured NSE, BSE, SEBI, RBI, Indian Gov, US, International, and Media URLs are probed directly with zero fabricated dates (missing publishedAt remains null) and strict anti-lookahead filtering when publishedAt is present. NSE MCP endpoints are excluded from news items.',
  };

  cachedNewsBundle = { fetchedAtMs: Date.now(), asOfKey, bundle };
  return bundle;
}
