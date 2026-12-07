import type {
  Candle,
  ConstituentStock,
  FuturesContract,
  InstrumentSymbol,
  MacroEvent,
  OptionChainRow,
  Timeframe,
} from '../types/domain';
import { computeBlackScholesGreeks } from './quantEngine';

/**
 * Deterministic PRNG so DEMO datasets are reproducible and auditable (never fluctuating fake random ticks).
 */
function seededNoise(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export const DEMO_EXPIRIES: Record<InstrumentSymbol, { label: string; dte: number }[]> = {
  NIFTY: [
    { label: '10 DEC 2026', dte: 6 },
    { label: '17 DEC 2026', dte: 13 },
    { label: '31 DEC 2026 (Monthly)', dte: 27 },
  ],
  BANKNIFTY: [
    { label: '30 DEC 2026 (Monthly)', dte: 26 },
    { label: '27 JAN 2027 (Next)', dte: 54 },
  ],
};

export const LOT_SIZES: Record<InstrumentSymbol, number> = {
  NIFTY: 65,
  BANKNIFTY: 30,
};

export const DEMO_SPOT_ANCHORS: Record<InstrumentSymbol, number> = {
  NIFTY: 24380.45,
  BANKNIFTY: 52140.8,
};

export const DEMO_INDIA_VIX = {
  value: 13.84,
  changePct: -1.42,
  note: 'DEMO SNAPSHOT — Live NSE India VIX feed not connected',
};

const TIMEFRAME_STEP_MINUTES: Record<Timeframe, number> = {
  '1m': 1,
  '3m': 3,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '1h': 60,
  '1d': 1440,
};

export function getDemoCandles(
  instrument: InstrumentSymbol,
  timeframe: Timeframe,
  count = 64,
  spotOverride?: number
): Candle[] {
  const anchor = spotOverride ?? DEMO_SPOT_ANCHORS[instrument];
  const volatilityUnit = instrument === 'NIFTY' ? 14 : 38;
  const tfMultiplier = Math.sqrt(TIMEFRAME_STEP_MINUTES[timeframe] / 15);
  const stepMin = TIMEFRAME_STEP_MINUTES[timeframe];
  const baseTime = new Date('2026-12-04T09:15:00+05:30').getTime();

  const candles: Candle[] = [];
  let price = anchor - (instrument === 'NIFTY' ? 110 : 280);
  let pvSum = 0;
  let vSum = 0;

  for (let i = 0; i < count; i++) {
    const seed = i + (instrument === 'NIFTY' ? 100 : 500) + stepMin * 7;
    const drift = i < count * 0.45 ? 0.18 : i < count * 0.72 ? -0.08 : 0.22;
    const shock = (seededNoise(seed) - 0.48 + drift) * volatilityUnit * tfMultiplier;
    const open = price;
    const close = Number((open + shock).toFixed(2));
    const wickUp = seededNoise(seed + 11) * volatilityUnit * 0.65 * tfMultiplier;
    const wickDown = seededNoise(seed + 23) * volatilityUnit * 0.65 * tfMultiplier;
    const high = Number((Math.max(open, close) + wickUp).toFixed(2));
    const low = Number((Math.min(open, close) - wickDown).toFixed(2));
    const volume = Math.round((95000 + seededNoise(seed + 37) * 140000) * tfMultiplier);

    const typical = (high + low + close) / 3;
    pvSum += typical * volume;
    vSum += volume;

    const ts = new Date(baseTime + i * stepMin * 60_000);
    const label =
      timeframe === '1d'
        ? ts.toISOString().slice(0, 10)
        : ts.toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
            timeZone: 'Asia/Kolkata',
          });

    candles.push({
      timestamp: label,
      open,
      high,
      low,
      close,
      volume,
      vwap: Number((pvSum / vSum).toFixed(2)),
      isDemo: true,
    });
    price = close;
  }

  return candles;
}

/**
 * Reconstructs deterministic DEMO option premium candles across underlying bars using BSM
 * so Individual Options Analysis renders a complete OHLC + VWAP candlestick chart.
 */
export function getDemoOptionCandles(params: {
  underlyingCandles: Candle[];
  strike: number;
  optionType: 'CE' | 'PE';
  dteDays: number;
  ivPct: number;
}): Candle[] {
  const { underlyingCandles, strike, optionType, dteDays, ivPct } = params;
  const iv = Math.max(0.06, ivPct / 100);
  const candles: Candle[] = [];
  let pvSum = 0;
  let vSum = 0;

  for (let i = 0; i < underlyingCandles.length; i++) {
    const bar = underlyingCandles[i];
    const remainingRatio = 1 - i / Math.max(1, underlyingCandles.length);
    const tYears = Math.max(0.25, dteDays + remainingRatio * 0.6) / 365;
    const ivJitter = iv + (seededNoise(i + strike) - 0.5) * 0.008;

    const openP = computeBlackScholesGreeks(bar.open, strike, tYears, 0.0675, ivJitter, optionType).price;
    const closeP = computeBlackScholesGreeks(bar.close, strike, tYears, 0.0675, ivJitter, optionType).price;
    const extremeHighSpot = optionType === 'CE' ? bar.high : bar.low;
    const extremeLowSpot = optionType === 'CE' ? bar.low : bar.high;
    const highRaw = computeBlackScholesGreeks(extremeHighSpot, strike, tYears, 0.0675, ivJitter, optionType).price;
    const lowRaw = computeBlackScholesGreeks(extremeLowSpot, strike, tYears, 0.0675, ivJitter, optionType).price;

    const open = Number(Math.max(0.5, openP).toFixed(2));
    const close = Number(Math.max(0.5, closeP).toFixed(2));
    const high = Number(Math.max(open, close, highRaw).toFixed(2));
    const low = Number(Math.max(0.5, Math.min(open, close, lowRaw)).toFixed(2));
    const barRangeFactor = Math.max(0.25, (high - low) / Math.max(1, open * 0.012));
    const openSessionBoost = i < 3 ? 1.55 : i < 6 ? 1.25 : 1.0;
    const volume =
      bar.volume > 0
        ? Math.max(500, Math.round(bar.volume * (0.35 + seededNoise(i + strike + 19) * 0.4)))
        : Math.max(1200, Math.round((45000 * barRangeFactor * openSessionBoost) * (0.7 + seededNoise(i + strike + 19) * 0.6)));

    const typical = (high + low + close) / 3;
    pvSum += typical * volume;
    vSum += volume;

    candles.push({
      timestamp: bar.timestamp,
      open,
      high,
      low,
      close,
      volume,
      vwap: Number((pvSum / vSum).toFixed(2)),
      isDemo: true,
      source: 'DEMO BSM-Reconstructed Option Premium',
    });
  }

  return candles;
}

export function getDemoFuturesContracts(instrument: InstrumentSymbol, spotOverride?: number): FuturesContract[] {
  const spot = spotOverride ?? DEMO_SPOT_ANCHORS[instrument];
  const lotSize = LOT_SIZES[instrument];
  if (instrument === 'NIFTY') {
    const f1 = Number((spot * 1.0043).toFixed(2));
    const f2 = Number((spot * 1.0095).toFixed(2));
    const f3 = Number((spot * 1.015).toFixed(2));
    return [
      {
        symbol: 'NIFTY 31 DEC FUT',
        instrument: 'NIFTY',
        expiry: '31 DEC 2026',
        daysToExpiry: 27,
        spotPrice: spot,
        futuresPrice: f1,
        changePct: 0.44,
        volume: 112450,
        openInterest: 13842000,
        oiChange: 418500,
        oiChangePct: 3.12,
        bid: Number((f1 - 1.0).toFixed(2)),
        ask: Number((f1 + 1.1).toFixed(2)),
        lotSize,
        buildupType: 'Long Buildup',
        isDemo: true,
      },
      {
        symbol: 'NIFTY 27 JAN FUT',
        instrument: 'NIFTY',
        expiry: '27 JAN 2027',
        daysToExpiry: 54,
        spotPrice: spot,
        futuresPrice: f2,
        changePct: 0.41,
        volume: 18420,
        openInterest: 2415000,
        oiChange: 96000,
        oiChangePct: 4.14,
        bid: Number((f2 - 2.5).toFixed(2)),
        ask: Number((f2 + 3.0).toFixed(2)),
        lotSize,
        buildupType: 'Long Buildup',
        isDemo: true,
      },
      {
        symbol: 'NIFTY 24 FEB FUT',
        instrument: 'NIFTY',
        expiry: '24 FEB 2027',
        daysToExpiry: 82,
        spotPrice: spot,
        futuresPrice: f3,
        changePct: 0.38,
        volume: 3120,
        openInterest: 482000,
        oiChange: -12000,
        oiChangePct: -2.43,
        bid: Number((f3 - 7.5).toFixed(2)),
        ask: Number((f3 + 8.5).toFixed(2)),
        lotSize,
        buildupType: 'Short Covering',
        isDemo: true,
      },
    ];
  }

  const bf1 = Number((spot * 1.0047).toFixed(2));
  const bf2 = Number((spot * 1.0102).toFixed(2));
  return [
    {
      symbol: 'BANKNIFTY 30 DEC FUT',
      instrument: 'BANKNIFTY',
      expiry: '30 DEC 2026',
      daysToExpiry: 26,
      spotPrice: spot,
      futuresPrice: bf1,
      changePct: -0.28,
      volume: 86400,
      openInterest: 3180000,
      oiChange: 142000,
      oiChangePct: 4.67,
      bid: Number((bf1 - 4.0).toFixed(2)),
      ask: Number((bf1 + 4.5).toFixed(2)),
      lotSize,
      buildupType: 'Short Buildup',
      isDemo: true,
    },
    {
      symbol: 'BANKNIFTY 27 JAN FUT',
      instrument: 'BANKNIFTY',
      expiry: '27 JAN 2027',
      daysToExpiry: 54,
      spotPrice: spot,
      futuresPrice: bf2,
      changePct: -0.22,
      volume: 12190,
      openInterest: 642000,
      oiChange: 24500,
      oiChangePct: 3.97,
      bid: Number((bf2 - 9.0).toFixed(2)),
      ask: Number((bf2 + 9.0).toFixed(2)),
      lotSize,
      buildupType: 'Short Buildup',
      isDemo: true,
    },
  ];
}

export function getDemoOptionChain(
  instrument: InstrumentSymbol,
  expiryLabel?: string,
  spotOverride?: number,
  vixOverride?: number
): OptionChainRow[] {
  const spot = spotOverride ?? DEMO_SPOT_ANCHORS[instrument];
  const step = instrument === 'NIFTY' ? 50 : 100;
  const atm = Math.round(spot / step) * step;
  const expiries = DEMO_EXPIRIES[instrument];
  const selectedExpiry = expiries.find((e) => e.label === expiryLabel) ?? expiries[0];
  const timeYears = selectedExpiry.dte / 365;
  const baseIv = vixOverride ? Math.max(0.09, vixOverride / 100) : instrument === 'NIFTY' ? 0.138 : 0.162;

  const rows: OptionChainRow[] = [];
  for (let offset = -7; offset <= 7; offset++) {
    const strike = atm + offset * step;
    const distanceRatio = (strike - spot) / spot;
    // Volatility smile + typical Indian index put skew
    const ceIv = Number((baseIv + Math.max(0, distanceRatio) * 0.42 + Math.abs(distanceRatio) * 0.25).toFixed(4));
    const peIv = Number((baseIv + Math.max(0, -distanceRatio) * 0.68 + Math.abs(distanceRatio) * 0.28).toFixed(4));

    const ceBsm = computeBlackScholesGreeks(spot, strike, timeYears, 0.0675, ceIv, 'CE');
    const peBsm = computeBlackScholesGreeks(spot, strike, timeYears, 0.0675, peIv, 'PE');

    const seed = strike + selectedExpiry.dte;
    const ceSpreadRatio = ceBsm.price > 40 ? 0.004 : 0.015;
    const peSpreadRatio = peBsm.price > 40 ? 0.004 : 0.015;

    const ceOi = Math.round(1800000 + Math.max(0, 6 - Math.abs(offset - 2)) * 850000 + seededNoise(seed + 1) * 420000);
    const peOi = Math.round(1950000 + Math.max(0, 6 - Math.abs(offset + 2)) * 920000 + seededNoise(seed + 2) * 460000);

    rows.push({
      strike,
      isAtm: strike === atm,
      ce: {
        strike,
        expiry: selectedExpiry.label,
        optionType: 'CE',
        ltp: ceBsm.price,
        bid: Number((ceBsm.price * (1 - ceSpreadRatio)).toFixed(2)),
        ask: Number((ceBsm.price * (1 + ceSpreadRatio)).toFixed(2)),
        oi: ceOi,
        oiChange: Math.round((seededNoise(seed + 5) - 0.35) * 320000),
        volume: Math.round(ceOi * (1.2 + seededNoise(seed + 9) * 1.4)),
        iv: Number((ceIv * 100).toFixed(2)),
        delta: ceBsm.delta,
        gamma: ceBsm.gamma,
        theta: ceBsm.thetaPerDay,
        vega: ceBsm.vegaPer1Pct,
        spreadPct: Number((ceSpreadRatio * 200).toFixed(2)),
        isDemo: true,
      },
      pe: {
        strike,
        expiry: selectedExpiry.label,
        optionType: 'PE',
        ltp: peBsm.price,
        bid: Number((peBsm.price * (1 - peSpreadRatio)).toFixed(2)),
        ask: Number((peBsm.price * (1 + peSpreadRatio)).toFixed(2)),
        oi: peOi,
        oiChange: Math.round((seededNoise(seed + 7) - 0.3) * 360000),
        volume: Math.round(peOi * (1.15 + seededNoise(seed + 13) * 1.5)),
        iv: Number((peIv * 100).toFixed(2)),
        delta: peBsm.delta,
        gamma: peBsm.gamma,
        theta: peBsm.thetaPerDay,
        vega: peBsm.vegaPer1Pct,
        spreadPct: Number((peSpreadRatio * 200).toFixed(2)),
        isDemo: true,
      },
    });
  }
  return rows;
}

export const DEMO_CONSTITUENTS: ConstituentStock[] = [
  { symbol: 'HDFCBANK', index: 'BANKNIFTY', weightPct: 28.4, ltp: 1742.5, changePct: -0.45, vwapBias: 'Below VWAP', isDemo: true },
  { symbol: 'ICICIBANK', index: 'BANKNIFTY', weightPct: 24.1, ltp: 1296.2, changePct: 0.32, vwapBias: 'Above VWAP', isDemo: true },
  { symbol: 'SBIN', index: 'BANKNIFTY', weightPct: 10.6, ltp: 834.8, changePct: -0.68, vwapBias: 'Below VWAP', isDemo: true },
  { symbol: 'KOTAKBANK', index: 'BANKNIFTY', weightPct: 9.8, ltp: 1785.0, changePct: 0.14, vwapBias: 'Above VWAP', isDemo: true },
  { symbol: 'AXISBANK', index: 'BANKNIFTY', weightPct: 9.2, ltp: 1152.4, changePct: -0.21, vwapBias: 'Below VWAP', isDemo: true },
  { symbol: 'RELIANCE', index: 'NIFTY', weightPct: 9.4, ltp: 1318.6, changePct: 0.78, vwapBias: 'Above VWAP', isDemo: true },
  { symbol: 'INFY', index: 'NIFTY', weightPct: 6.1, ltp: 1894.1, changePct: 1.12, vwapBias: 'Above VWAP', isDemo: true },
  { symbol: 'TCS', index: 'NIFTY', weightPct: 4.2, ltp: 4210.5, changePct: 0.65, vwapBias: 'Above VWAP', isDemo: true },
  { symbol: 'ITC', index: 'NIFTY', weightPct: 4.1, ltp: 478.2, changePct: 0.18, vwapBias: 'Above VWAP', isDemo: true },
  { symbol: 'LT', index: 'NIFTY', weightPct: 3.9, ltp: 3682.0, changePct: 0.94, vwapBias: 'Above VWAP', isDemo: true },
];

export const DEMO_MACRO_EVENTS: MacroEvent[] = [
  {
    id: 'm1',
    dateTime: '2026-12-06 10:00 IST',
    region: 'India',
    event: 'RBI MPC Repo Rate Decision & Stance',
    expected: '6.50% (Hold)',
    actual: null,
    impact: 'High',
    status: 'Scheduled',
    isDemo: true,
  },
  {
    id: 'm2',
    dateTime: '2026-12-11 19:00 IST',
    region: 'US',
    event: 'US CPI YoY Inflation Release',
    expected: null,
    actual: null,
    impact: 'High',
    status: 'Missing Consensus',
    isDemo: true,
  },
  {
    id: 'm3',
    dateTime: '2026-12-12 17:30 IST',
    region: 'India',
    event: 'India CPI & Industrial Output (IIP)',
    expected: '5.10%',
    actual: null,
    impact: 'Medium',
    status: 'Scheduled',
    isDemo: true,
  },
];
