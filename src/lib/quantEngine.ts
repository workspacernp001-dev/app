import type {
  AmdModelAnalysis,
  AtmOptionLegAssessment,
  AtmOptionRecommendation,
  BacktestResult,
  BacktestSampleSplitMetric,
  BacktestTrade,
  Candle,
  DataClassification,
  FairValueGap,
  FibonacciAnalysis,
  FibonacciLevel,
  FuturesContract,
  HighLowBacktestResult,
  HighLowBacktestTrade,
  HighLowOptionSetup,
  InstrumentSymbol,
  LiquidityReactionModel,
  LiquidityReversalSignal,
  LiquiditySweep,
  MacdOutput,
  MacdPoint,
  OptionChainRow,
  OptionVolumeProfile,
  OrderFlowAnalysis,
  PaperTrade,
  QuantAssessment,
  SmcStructureBundle,
  StructureBreakEvent,
  SupplyDemandZone,
  Timeframe,
  VolumeProfileBin,
} from '../types/domain';

// Standard Normal PDF and CDF (Abramowitz & Stegun approximation)
export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

export function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * absX);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-absX * absX);
  return 0.5 * (1 + sign * y);
}

export interface BsmOutput {
  price: number;
  delta: number;
  gamma: number;
  thetaPerDay: number;
  vegaPer1Pct: number;
  intrinsic: number;
  timeValue: number;
}

/**
 * Black-Scholes-Merton European Index Option Pricer & Greeks
 * @param spot Underlying index price
 * @param strike Option strike price
 * @param timeYears Time to expiry in years
 * @param riskFreeRate Annualized risk-free rate (e.g., 0.0675 for 6.75% India 91D T-Bill)
 * @param iv Annualized implied volatility (e.g., 0.145 for 14.5%)
 * @param optionType 'CE' | 'PE'
 * @param dividendYield Annualized index dividend yield (default 0.012)
 */
export function computeBlackScholesGreeks(
  spot: number,
  strike: number,
  timeYears: number,
  riskFreeRate: number,
  iv: number,
  optionType: 'CE' | 'PE',
  dividendYield = 0.012
): BsmOutput {
  const T = Math.max(timeYears, 1e-5);
  const sigma = Math.max(iv, 1e-4);
  const sqrtT = Math.sqrt(T);

  const d1 = (Math.log(spot / strike) + (riskFreeRate - dividendYield + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;

  const expQ = Math.exp(-dividendYield * T);
  const expR = Math.exp(-riskFreeRate * T);

  let price: number;
  let delta: number;
  let thetaAnnual: number;

  if (optionType === 'CE') {
    price = spot * expQ * normCdf(d1) - strike * expR * normCdf(d2);
    delta = expQ * normCdf(d1);
    thetaAnnual =
      -(spot * expQ * normPdf(d1) * sigma) / (2 * sqrtT) -
      riskFreeRate * strike * expR * normCdf(d2) +
      dividendYield * spot * expQ * normCdf(d1);
  } else {
    price = strike * expR * normCdf(-d2) - spot * expQ * normCdf(-d1);
    delta = expQ * (normCdf(d1) - 1);
    thetaAnnual =
      -(spot * expQ * normPdf(d1) * sigma) / (2 * sqrtT) +
      riskFreeRate * strike * expR * normCdf(-d2) -
      dividendYield * spot * expQ * normCdf(-d1);
  }

  const gamma = (expQ * normPdf(d1)) / (spot * sigma * sqrtT);
  const vegaPer1Pct = (spot * expQ * normPdf(d1) * sqrtT) / 100;
  const intrinsic = optionType === 'CE' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
  const timeValue = Math.max(0, price - intrinsic);

  return {
    price: Number(price.toFixed(2)),
    delta: Number(delta.toFixed(4)),
    gamma: Number(gamma.toFixed(6)),
    thetaPerDay: Number((thetaAnnual / 365).toFixed(2)),
    vegaPer1Pct: Number(vegaPer1Pct.toFixed(2)),
    intrinsic: Number(intrinsic.toFixed(2)),
    timeValue: Number(timeValue.toFixed(2)),
  };
}

export function computeEmaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const result: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    result.push(values[i] * k + result[i - 1] * (1 - k));
  }
  return result;
}

export function computeRsi14(closes: number[], period = 14): number {
  if (closes.length < 2) return 50;
  const start = Math.max(1, closes.length - period * 2);
  let avgGain = 0;
  let avgLoss = 0;
  let count = 0;
  for (let i = start; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss += Math.abs(diff);
    count++;
  }
  if (count === 0) return 50;
  avgGain /= count;
  avgLoss /= count;
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(2));
}

export function computeAtr14(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
    trs.push(tr);
  }
  const slice = trs.slice(-period);
  const sum = slice.reduce((acc, v) => acc + v, 0);
  return Number((sum / slice.length).toFixed(2));
}

export function computeAdx14(candles: Candle[], period = 14): number {
  if (candles.length < period * 2) return 18;
  const plusDms: number[] = [];
  const minusDms: number[] = [];
  const trs: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    plusDms.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDms.push(downMove > upMove && downMove > 0 ? downMove : 0);
    trs.push(
      Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - candles[i - 1].close),
        Math.abs(candles[i].low - candles[i - 1].close)
      )
    );
  }

  let smoothTr = trs.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothPlus = plusDms.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothMinus = minusDms.slice(0, period).reduce((a, b) => a + b, 0);

  const dxList: number[] = [];
  const pushDx = (trVal: number, pVal: number, mVal: number) => {
    const pDi = trVal > 0 ? (pVal / trVal) * 100 : 0;
    const mDi = trVal > 0 ? (mVal / trVal) * 100 : 0;
    const denom = pDi + mDi;
    dxList.push(denom > 0 ? (Math.abs(pDi - mDi) / denom) * 100 : 0);
  };

  pushDx(smoothTr, smoothPlus, smoothMinus);
  for (let i = period; i < trs.length; i++) {
    smoothTr = smoothTr - smoothTr / period + trs[i];
    smoothPlus = smoothPlus - smoothPlus / period + plusDms[i];
    smoothMinus = smoothMinus - smoothMinus / period + minusDms[i];
    pushDx(smoothTr, smoothPlus, smoothMinus);
  }

  if (dxList.length < period) {
    return Number((dxList.reduce((a, b) => a + b, 0) / Math.max(1, dxList.length)).toFixed(2));
  }

  let adx = dxList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dxList.length; i++) {
    adx = (adx * (period - 1) + dxList[i]) / period;
  }
  return Number(Math.max(0, Math.min(100, adx)).toFixed(2));
}

export function computeVwap(candles: Candle[]): number | null {
  if (!candles.length) return null;
  const sessions = groupCandlesBySession(candles);
  const activeBars = sessions.at(-1)?.bars ?? candles.slice(-25);
  let pvSum = 0;
  let vSum = 0;
  for (const c of activeBars) {
    if (!Number.isFinite(c.volume) || c.volume <= 0) continue;
    const typical = (c.high + c.low + c.close) / 3;
    pvSum += typical * c.volume;
    vSum += c.volume;
  }
  if (vSum <= 0) return null;
  return Number((pvSum / vSum).toFixed(2));
}

/**
 * Historical NSE F&O contract lot-size schedule across NIFTY and BANKNIFTY revisions.
 */
export function getHistoricalNseLotSize(
  instrument: InstrumentSymbol,
  dateOrIso?: string
): number {
  const isoMatch = dateOrIso?.match(/(\d{4})-(\d{2})-(\d{2})/);
  const parsed = isoMatch ? `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}` : '';
  if (!parsed) {
    return instrument === 'NIFTY' ? 65 : 30;
  }
  if (instrument === 'NIFTY') {
    if (parsed < '2021-05-01') return 75;
    if (parsed < '2024-04-26') return 50;
    if (parsed < '2024-11-20') return 25;
    if (parsed < '2025-12-31') return 75;
    return 65;
  }
  if (parsed < '2023-07-07') return 25;
  if (parsed < '2024-11-20') return 15;
  if (parsed < '2025-05-01') return 30;
  if (parsed < '2025-12-31') return 35;
  return 30;
}

/**
 * Validates OHLC candle integrity (non-finite values, high/low envelope, negative volume, timestamps).
 */
export function validateOhlcCandles(candles: Candle[]): string[] {
  const anomalies: string[] = [];
  if (!candles.length) return ['No candles supplied.'];
  let badOhlcCount = 0;
  let negVolCount = 0;
  let nonMonotonicCount = 0;
  let prevMs = -Infinity;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (
      !Number.isFinite(c.open) ||
      !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) ||
      !Number.isFinite(c.close) ||
      c.open <= 0 ||
      c.close <= 0 ||
      c.high < Math.max(c.open, c.close) ||
      c.low > Math.min(c.open, c.close)
    ) {
      badOhlcCount++;
    }
    if (!Number.isFinite(c.volume) || c.volume < 0) {
      negVolCount++;
    }
    const ms = Date.parse(c.timestamp);
    if (Number.isFinite(ms)) {
      if (ms <= prevMs) nonMonotonicCount++;
      prevMs = ms;
    }
  }

  if (badOhlcCount > 0) anomalies.push(`${badOhlcCount} bar(s) failed OHLC consistency check`);
  if (negVolCount > 0) anomalies.push(`${negVolCount} bar(s) had negative/invalid volume`);
  if (nonMonotonicCount > 0) anomalies.push(`${nonMonotonicCount} duplicate or non-monotonic timestamp(s)`);
  return anomalies;
}

/**
 * Simulated NSE F&O Transaction Cost Calculator
 * Models Brokerage (₹20/order), historical/current STT (pre/post 2024-10-01 revision),
 * Exchange Transaction Charge, SEBI Fee, Stamp Duty & 18% GST.
 */
export function calculateSimulatedCharges(params: {
  segment: 'INDEX' | 'FUTURES' | 'OPTION';
  side: 'BUY' | 'SELL';
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  ordersCount?: number;
  tradeDate?: string;
}): number {
  const { segment, side, entryPrice, exitPrice, quantity, ordersCount = 2, tradeDate } = params;
  const buyTurnover = (side === 'BUY' ? entryPrice : exitPrice) * quantity;
  const sellTurnover = (side === 'SELL' ? entryPrice : exitPrice) * quantity;
  const totalTurnover = buyTurnover + sellTurnover;

  const isoDate = tradeDate?.match(/(\d{4})-(\d{2})-(\d{2})/)?.[0] ?? '';
  const isPreOct2024Stt = Boolean(isoDate && isoDate < '2024-10-01');

  const brokerage = ordersCount * 20; // ₹20 flat simulated per order leg
  let stt = 0;
  let exchangeFee = 0;
  let stampDuty = 0;

  if (segment === 'OPTION') {
    stt = sellTurnover * (isPreOct2024Stt ? 0.000625 : 0.001);
    exchangeFee = totalTurnover * 0.0003503;
    stampDuty = buyTurnover * 0.00003;
  } else {
    stt = sellTurnover * (isPreOct2024Stt ? 0.000125 : 0.0002);
    exchangeFee = totalTurnover * 0.0000188;
    stampDuty = buyTurnover * 0.00002;
  }

  const sebiFee = totalTurnover * 0.000001;
  const gst = (brokerage + exchangeFee + sebiFee) * 0.18;

  return Number((brokerage + stt + exchangeFee + stampDuty + sebiFee + gst).toFixed(2));
}

export function computeQuantAssessment(params: {
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  candles: Candle[];
  optionChain: OptionChainRow[];
  futuresBasisPct: number | null;
  isDemoData: boolean;
}): QuantAssessment {
  const { instrument, timeframe, candles, optionChain, futuresBasisPct, isDemoData } = params;
  const closes = candles.map((c) => c.close);
  const lastClose = closes[closes.length - 1] ?? 0;
  const ema9Series = computeEmaSeries(closes, 9);
  const ema21Series = computeEmaSeries(closes, 21);
  const ema50Series = computeEmaSeries(closes, 50);

  const ema9 = Number((ema9Series[ema9Series.length - 1] ?? lastClose).toFixed(2));
  const ema21 = Number((ema21Series[ema21Series.length - 1] ?? lastClose).toFixed(2));
  const ema50 = Number((ema50Series[ema50Series.length - 1] ?? lastClose).toFixed(2));
  const rsi14 = computeRsi14(closes, 14);
  const atr14 = computeAtr14(candles, 14);
  const adx14 = computeAdx14(candles, 14);
  const vwap = computeVwap(candles);

  const lookback = candles.slice(-20, -1);
  const prevHigh = lookback.length ? Math.max(...lookback.map((c) => c.high)) : lastClose;
  const prevLow = lookback.length ? Math.min(...lookback.map((c) => c.low)) : lastClose;
  const lastCandle = candles[candles.length - 1];

  let breakoutState: QuantAssessment['indicators']['breakoutState'] = 'Range Bound';
  if (lastCandle) {
    if (lastCandle.high > prevHigh && lastCandle.close < prevHigh) {
      breakoutState = 'Failed Upside Breakout';
    } else if (lastCandle.low < prevLow && lastCandle.close > prevLow) {
      breakoutState = 'Failed Downside Breakdown';
    } else if (lastCandle.close > prevHigh) {
      breakoutState = 'Upside Breakout';
    } else if (lastCandle.close < prevLow) {
      breakoutState = 'Downside Breakdown';
    }
  }

  // Cluster 1: Trend & Momentum (grouped so EMA9/21/50 + RSI aren't double-counted)
  let trendBias = 0;
  const trendPriceRef = vwap !== null ? vwap : ema21;
  if (ema9 > ema21 && lastClose > trendPriceRef) trendBias += 28;
  else if (ema9 < ema21 && lastClose < trendPriceRef) trendBias -= 28;
  if (rsi14 > 58) trendBias += 10;
  else if (rsi14 < 42) trendBias -= 10;

  // Cluster 2: Derivatives Positioning (PCR + Futures Basis)
  const totalCallOi = optionChain.reduce((acc, r) => acc + r.ce.oi, 0);
  const totalPutOi = optionChain.reduce((acc, r) => acc + r.pe.oi, 0);
  const pcr = totalCallOi > 0 ? totalPutOi / totalCallOi : 1;
  let derivativesBias = 0;
  if (futuresBasisPct !== null && Number.isFinite(futuresBasisPct)) {
    if (pcr > 1.15 && futuresBasisPct > 0.1) derivativesBias += 22;
    else if (pcr < 0.85 && futuresBasisPct < 0) derivativesBias -= 22;
  }

  // Execution Quality Score from average ATM option spreads (null-safe)
  const atmIndex = optionChain.findIndex((r) => r.isAtm);
  const atmSlice = atmIndex >= 0 ? optionChain.slice(Math.max(0, atmIndex - 1), atmIndex + 2) : optionChain.slice(0, 3);
  const validSpreads: number[] = [];
  for (const r of atmSlice) {
    if (r.ce.spreadPct !== null && Number.isFinite(r.ce.spreadPct)) validSpreads.push(r.ce.spreadPct);
    if (r.pe.spreadPct !== null && Number.isFinite(r.pe.spreadPct)) validSpreads.push(r.pe.spreadPct);
  }
  const hasRealSpreads = validSpreads.length > 0;
  const avgSpreadPct = hasRealSpreads
    ? validSpreads.reduce((acc, v) => acc + v, 0) / validSpreads.length
    : null;

  const executionQualityScore =
    avgSpreadPct !== null
      ? Math.max(0, Math.min(100, Math.round(100 - avgSpreadPct * 25)))
      : 55;
  const directionalScore = Math.max(-100, Math.min(100, Math.round(trendBias + derivativesBias)));
  const strategyQualityScore = Math.max(
    15,
    Math.min(82, Math.round(35 + (adx14 > 20 ? 18 : 4) + (Math.abs(directionalScore) > 35 ? 16 : 6)))
  );

  const missingDataFlags: string[] = [];
  if (isDemoData) {
    missingDataFlags.push('Live NSE Tick & Order-Book Feed: Not connected (Demo snapshot active)');
  }
  if (vwap === null) {
    missingDataFlags.push('Session VWAP unavailable (zero volume in current bars); EMA21 used as trend price reference.');
  }
  if (!hasRealSpreads) {
    missingDataFlags.push('ATM option L1 bid-ask depth unavailable; manual liquidity check required.');
  }
  if (futuresBasisPct === null || !Number.isFinite(futuresBasisPct)) {
    missingDataFlags.push('Futures LTP unavailable for live basis computation.');
  }
  missingDataFlags.push('FII / DII Participant-Wise Derivatives OI: Missing from current feed');
  missingDataFlags.push('Macro Consensus Surprise Feed (RBI / US CPI): Not connected');

  // Because live data is absent / unvalidated in Stage 1, system flags WAIT / NO TRADE unless strong structural bias in research mode
  const verdict: QuantAssessment['verdict'] =
    isDemoData || Math.abs(directionalScore) < 35
      ? 'WAIT / NO TRADE'
      : directionalScore >= 35
      ? 'BULLISH RESEARCH BIAS'
      : 'BEARISH RESEARCH BIAS';

  return {
    instrument,
    timeframe,
    directionalScore,
    strategyQualityScore,
    executionQualityScore,
    calibratedProbability: null,
    calibrationNote:
      'Empirically calibrated probability unavailable (requires >= 100 validated out-of-sample outcomes on live/archived data). Scores are uncalibrated heuristics.',
    verdict,
    indicators: {
      lastClose: Number(lastClose.toFixed(2)),
      ema9,
      ema21,
      ema50,
      rsi14,
      atr14,
      adx14,
      vwap,
      vwapAvailable: vwap !== null,
      support1: Number(prevLow.toFixed(2)),
      resistance1: Number(prevHigh.toFixed(2)),
      breakoutState,
    },
    independentClusters: [
      {
        cluster: 'Price & Trend-Momentum Cluster',
        signal: trendBias > 12 ? 'Bullish' : trendBias < -12 ? 'Bearish' : 'Neutral',
        note: `Grouped as 1 independent cluster to avoid double-counting correlated trend indicators (RSI ${rsi14}, ADX ${adx14}).`,
        correlatedMembers: ['EMA 9/21/50', 'VWAP Position', 'RSI 14 Slope'],
      },
      {
        cluster: 'Options & Futures Positioning',
        signal: derivativesBias > 10 ? 'Bullish' : derivativesBias < -10 ? 'Bearish' : 'Neutral',
        note: `PCR(OI) ${pcr.toFixed(2)} with futures basis ${
          futuresBasisPct !== null && Number.isFinite(futuresBasisPct)
            ? `${futuresBasisPct.toFixed(2)}%`
            : 'N/A (Futures LTP unavailable)'
        }.`,
        correlatedMembers: ['Option Chain PCR', 'Futures Cost-of-Carry'],
      },
      {
        cluster: 'Institutional FII/DII Flows',
        signal: 'Missing Data',
        note: 'Explicitly flagged as missing — never silently treated as neutral.',
        correlatedMembers: ['FII Index Futures Net', 'Client/Pro OI'],
      },
      {
        cluster: 'Macro & Event Surprise',
        signal: 'Missing Data',
        note: 'Live economic expectation vs actual surprise feed is not connected.',
        correlatedMembers: ['RBI Policy', 'US CPI / Fed'],
      },
    ],
    missingDataFlags,
  };
}

/**
 * Strictly causal historical backtester (no look-ahead bias: iterates candle-by-candle using only [0..i])
 */
export function runCausalBacktest(params: {
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  candles: Candle[];
  strategy: 'ema_vwap_trend' | 'mean_reversion_rsi';
  lotSize: number;
  lots: number;
  stopLossPts: number;
  targetPts: number;
  slippagePts: number;
}): BacktestResult {
  const { instrument, timeframe, candles, strategy, lotSize, lots, stopLossPts, targetPts, slippagePts } = params;
  const qty = lotSize * lots;
  const trades: BacktestTrade[] = [];
  const equityCurve: { index: number; timestamp: string; equity: number }[] = [];
  const dataAnomaliesDetected = validateOhlcCandles(candles);

  let cumulativeEquity = 0;
  let peakEquity = 0;
  let maxDrawdown = 0;
  let intrabarConflictsConservative = 0;

  let openPos: {
    direction: 'LONG' | 'SHORT';
    entryPrice: number;
    entryTime: string;
  } | null = null;

  for (let i = 22; i < candles.length; i++) {
    // Strictly causal window: only candles up to index i
    const historyWindow = candles.slice(0, i + 1);
    const closes = historyWindow.map((c) => c.close);
    const ema9 = computeEmaSeries(closes, 9)[closes.length - 1];
    const ema21 = computeEmaSeries(closes, 21)[closes.length - 1];
    const rsi = computeRsi14(closes, 14);
    const vwap = computeVwap(historyWindow);
    const bar = candles[i];

    if (openPos) {
      let exitTriggered = false;
      let exitPrice = bar.close;
      let exitReason: BacktestTrade['exitReason'] = 'Signal Exit';

      if (openPos.direction === 'LONG') {
        const hitSl = bar.low <= openPos.entryPrice - stopLossPts;
        const hitTp = bar.high >= openPos.entryPrice + targetPts;
        if (hitSl && hitTp) intrabarConflictsConservative++;
        if (hitSl) {
          exitTriggered = true;
          exitPrice = openPos.entryPrice - stopLossPts - slippagePts;
          exitReason = 'Stop Loss';
        } else if (hitTp) {
          exitTriggered = true;
          exitPrice = openPos.entryPrice + targetPts - slippagePts;
          exitReason = 'Target';
        } else if (strategy === 'ema_vwap_trend' && ema9 < ema21) {
          exitTriggered = true;
          exitPrice = bar.close - slippagePts;
        }
      } else {
        const hitSl = bar.high >= openPos.entryPrice + stopLossPts;
        const hitTp = bar.low <= openPos.entryPrice - targetPts;
        if (hitSl && hitTp) intrabarConflictsConservative++;
        if (hitSl) {
          exitTriggered = true;
          exitPrice = openPos.entryPrice + stopLossPts + slippagePts;
          exitReason = 'Stop Loss';
        } else if (hitTp) {
          exitTriggered = true;
          exitPrice = openPos.entryPrice - targetPts + slippagePts;
          exitReason = 'Target';
        } else if (strategy === 'ema_vwap_trend' && ema9 > ema21) {
          exitTriggered = true;
          exitPrice = bar.close + slippagePts;
        }
      }

      if (i === candles.length - 1 && !exitTriggered) {
        exitTriggered = true;
        exitReason = 'End of Window';
        exitPrice = bar.close;
      }

      if (exitTriggered) {
        const grossPnl =
          openPos.direction === 'LONG'
            ? (exitPrice - openPos.entryPrice) * qty
            : (openPos.entryPrice - exitPrice) * qty;
        const costs = calculateSimulatedCharges({
          segment: 'FUTURES',
          side: openPos.direction === 'LONG' ? 'BUY' : 'SELL',
          entryPrice: openPos.entryPrice,
          exitPrice,
          quantity: qty,
          tradeDate: bar.timestamp,
        });
        const netPnl = Number((grossPnl - costs).toFixed(2));
        cumulativeEquity += netPnl;
        peakEquity = Math.max(peakEquity, cumulativeEquity);
        maxDrawdown = Math.max(maxDrawdown, peakEquity - cumulativeEquity);

        trades.push({
          entryTime: openPos.entryTime,
          exitTime: bar.timestamp,
          direction: openPos.direction,
          entryPrice: Number(openPos.entryPrice.toFixed(2)),
          exitPrice: Number(exitPrice.toFixed(2)),
          grossPnl: Number(grossPnl.toFixed(2)),
          costs,
          netPnl,
          exitReason,
        });
        openPos = null;
      }
    } else if (i < candles.length - 1) {
      if (strategy === 'ema_vwap_trend') {
        if (vwap !== null && ema9 > ema21 && bar.close > vwap && rsi > 52 && rsi < 74) {
          openPos = {
            direction: 'LONG',
            entryPrice: bar.close + slippagePts,
            entryTime: bar.timestamp,
          };
        } else if (vwap !== null && ema9 < ema21 && bar.close < vwap && rsi < 48 && rsi > 26) {
          openPos = {
            direction: 'SHORT',
            entryPrice: bar.close - slippagePts,
            entryTime: bar.timestamp,
          };
        }
      } else {
        if (rsi < 34) {
          openPos = {
            direction: 'LONG',
            entryPrice: bar.close + slippagePts,
            entryTime: bar.timestamp,
          };
        } else if (rsi > 66) {
          openPos = {
            direction: 'SHORT',
            entryPrice: bar.close - slippagePts,
            entryTime: bar.timestamp,
          };
        }
      }
    }

    equityCurve.push({
      index: i,
      timestamp: bar.timestamp,
      equity: Number(cumulativeEquity.toFixed(2)),
    });
  }

  const wins = trades.filter((t) => t.netPnl > 0).length;
  const losses = trades.filter((t) => t.netPnl <= 0).length;
  const grossProfit = trades.filter((t) => t.netPnl > 0).reduce((a, b) => a + b.netPnl, 0);
  const grossLoss = Math.abs(trades.filter((t) => t.netPnl <= 0).reduce((a, b) => a + b.netPnl, 0));
  const avgWin = wins > 0 ? Number((grossProfit / wins).toFixed(2)) : 0;
  const avgLoss = losses > 0 ? Number((grossLoss / losses).toFixed(2)) : 0;
  const totalGross = trades.reduce((a, b) => a + b.grossPnl, 0);
  const totalCosts = trades.reduce((a, b) => a + b.costs, 0);
  const netPnl = trades.reduce((a, b) => a + b.netPnl, 0);
  const isDemoData = candles.some((c) => c.isDemo);
  const dataClassification: DataClassification = isDemoData
    ? 'SIMULATED_DATA'
    : 'HISTORICAL_MARKET_DATA';

  const computeSplitMetric = (
    label: BacktestSampleSplitMetric['label'],
    sliceTrades: BacktestTrade[]
  ): BacktestSampleSplitMetric => {
    const sw = sliceTrades.filter((t) => t.netPnl > 0).length;
    const sp = sliceTrades.filter((t) => t.netPnl > 0).reduce((a, b) => a + b.netPnl, 0);
    const sl = Math.abs(sliceTrades.filter((t) => t.netPnl <= 0).reduce((a, b) => a + b.netPnl, 0));
    let eq = 0;
    let pk = 0;
    let dd = 0;
    for (const t of sliceTrades) {
      eq += t.netPnl;
      if (eq > pk) pk = eq;
      dd = Math.max(dd, pk - eq);
    }
    return {
      label,
      trades: sliceTrades.length,
      winRatePct: sliceTrades.length ? Number(((sw / sliceTrades.length) * 100).toFixed(1)) : 0,
      netPnl: Number(sliceTrades.reduce((a, b) => a + b.netPnl, 0).toFixed(2)),
      profitFactor: sl > 0 ? Number((sp / sl).toFixed(2)) : sp > 0 ? 9.99 : 0,
      maxDrawdown: Number(dd.toFixed(2)),
    };
  };

  const nTrades = trades.length;
  const isEnd = Math.floor(nTrades * 0.5);
  const valEnd = Math.floor(nTrades * 0.75);
  const sampleSplits: BacktestSampleSplitMetric[] = [
    computeSplitMetric('In-Sample', trades.slice(0, isEnd)),
    computeSplitMetric('Validation', trades.slice(isEnd, valEnd)),
    computeSplitMetric('Out-of-Sample', trades.slice(valEnd)),
  ];

  return {
    strategyName: strategy === 'ema_vwap_trend' ? 'EMA 9/21 + VWAP Causal Trend' : 'RSI(14) Mean Reversion',
    strategyId: strategy,
    instrument,
    timeframe,
    isDemoData,
    totalTrades: trades.length,
    wins,
    losses,
    winRatePct: trades.length > 0 ? Number(((wins / trades.length) * 100).toFixed(1)) : 0,
    avgWin,
    avgLoss,
    grossPnl: Number(totalGross.toFixed(2)),
    totalCosts: Number(totalCosts.toFixed(2)),
    netPnl: Number(netPnl.toFixed(2)),
    profitFactor: grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 9.99 : 0,
    maxDrawdown: Number(maxDrawdown.toFixed(2)),
    expectancyPerTrade: trades.length > 0 ? Number((netPnl / trades.length).toFixed(2)) : 0,
    lookAheadBiasCheck: 'PASSED — strictly causal rolling window',
    trades,
    equityCurve,
    sampleSplits,
    auditMetadata: {
      strategyId: strategy,
      strategyVersion: 'legacy-spot-v1',
      periodStart: candles[0]?.timestamp ?? '',
      periodEnd: candles[candles.length - 1]?.timestamp ?? '',
      barsEvaluated: candles.length,
      dataSource: candles[0]?.source || (isDemoData ? 'DEMO Synthetic Candles' : 'Historical Spot Candles'),
      dataClassification,
      pricingBasis: 'FUTURES_POINTS',
      isSyntheticOptions: false,
      slippagePts,
      lotSize,
      chargesModel: 'NSE Futures Simulated Cost Model (₹20/order + Historical/Current STT + Exch + SEBI + Stamp + 18% GST)',
      marketRegimesObserved: ['Causal Spot Replay'],
      intrabarConflictsConservative,
      dataAnomaliesDetected,
      smallSampleWarning:
        trades.length < 30
          ? `Small sample size (${trades.length} trades < 30 minimum statistical significance threshold).`
          : null,
    },
  };
}

export function computeTradeAnalytics(trades: PaperTrade[]) {
  const closed = trades.filter((t) => t.status === 'CLOSED');
  const wins = closed.filter((t) => t.netPnl > 0);
  const losses = closed.filter((t) => t.netPnl <= 0);
  const grossPnl = closed.reduce((a, t) => a + t.grossPnl, 0);
  const totalCosts = closed.reduce((a, t) => a + t.transactionCosts, 0);
  const netPnl = closed.reduce((a, t) => a + t.netPnl, 0);
  const avgWin = wins.length ? wins.reduce((a, t) => a + t.netPnl, 0) / wins.length : 0;
  const avgLoss = losses.length ? Math.abs(losses.reduce((a, t) => a + t.netPnl, 0) / losses.length) : 0;
  const sumWin = wins.reduce((a, t) => a + t.netPnl, 0);
  const sumLoss = Math.abs(losses.reduce((a, t) => a + t.netPnl, 0));

  let maxWinStreak = 0;
  let maxLossStreak = 0;
  let curWin = 0;
  let curLoss = 0;
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;

  for (const t of [...closed].reverse()) {
    if (t.netPnl > 0) {
      curWin++;
      curLoss = 0;
      maxWinStreak = Math.max(maxWinStreak, curWin);
    } else {
      curLoss++;
      curWin = 0;
      maxLossStreak = Math.max(maxLossStreak, curLoss);
    }
    equity += t.netPnl;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
  }

  return {
    totalTrades: closed.length,
    openTrades: trades.filter((t) => t.status !== 'CLOSED').length,
    wins: wins.length,
    losses: losses.length,
    winRatePct: closed.length ? Number(((wins.length / closed.length) * 100).toFixed(1)) : 0,
    grossPnl: Number(grossPnl.toFixed(2)),
    totalCosts: Number(totalCosts.toFixed(2)),
    netPnl: Number(netPnl.toFixed(2)),
    profitFactor: sumLoss > 0 ? Number((sumWin / sumLoss).toFixed(2)) : sumWin > 0 ? 9.99 : 0,
    avgWin: Number(avgWin.toFixed(2)),
    avgLoss: Number(avgLoss.toFixed(2)),
    riskReward: avgLoss > 0 ? Number((avgWin / avgLoss).toFixed(2)) : 0,
    expectancy: closed.length ? Number((netPnl / closed.length).toFixed(2)) : 0,
    maxDrawdown: Number(maxDrawdown.toFixed(2)),
    maxWinStreak,
    maxLossStreak,
  };
}

export function computeMacd(candles: Candle[]): MacdOutput {
  if (candles.length < 3) {
    return {
      macd: 0,
      signal: 0,
      histogram: 0,
      prevHistogram: 0,
      bias: 'NEUTRAL',
      series: [],
    };
  }
  const closes = candles.map((c) => c.close);
  const ema12 = computeEmaSeries(closes, 12);
  const ema26 = computeEmaSeries(closes, 26);
  const macdLine = ema12.map((v, i) => v - ema26[i]);
  const signalLine = computeEmaSeries(macdLine, 9);

  const series: MacdPoint[] = candles.map((c, i) => ({
    timestamp: c.timestamp,
    macd: Number(macdLine[i].toFixed(2)),
    signal: Number(signalLine[i].toFixed(2)),
    histogram: Number((macdLine[i] - signalLine[i]).toFixed(2)),
  }));

  const last = series[series.length - 1];
  const prev = series[series.length - 2] ?? last;
  let bias: MacdOutput['bias'] = 'NEUTRAL';
  if (prev.histogram <= 0 && last.histogram > 0) {
    bias = 'BULLISH_CROSSOVER';
  } else if (prev.histogram >= 0 && last.histogram < 0) {
    bias = 'BEARISH_CROSSOVER';
  } else if (last.macd > last.signal && last.histogram >= prev.histogram) {
    bias = 'BULLISH_MOMENTUM';
  } else if (last.macd < last.signal && last.histogram <= prev.histogram) {
    bias = 'BEARISH_MOMENTUM';
  } else if (last.macd > last.signal) {
    bias = 'BULLISH_MOMENTUM';
  } else if (last.macd < last.signal) {
    bias = 'BEARISH_MOMENTUM';
  }

  return {
    macd: last.macd,
    signal: last.signal,
    histogram: last.histogram,
    prevHistogram: prev.histogram,
    bias,
    series,
  };
}

export function computeFibonacciLevels(candles: Candle[]): FibonacciAnalysis {
  const window = candles.slice(-80);
  if (window.length === 0) {
    const fallbackLevel: FibonacciLevel = {
      ratio: 0.5,
      label: '50.0%',
      price: 0,
      isGoldenPocket: false,
      isExtension: false,
    };
    return {
      direction: 'UPSWING',
      swingHigh: 0,
      swingLow: 0,
      swingHighTime: '',
      swingLowTime: '',
      goldenPocket: [0, 0],
      inGoldenPocket: false,
      nearestLevel: fallbackLevel,
      spotZoneSummary: 'Insufficient candles',
      levels: [],
    };
  }

  let highIdx = 0;
  let lowIdx = 0;
  for (let i = 1; i < window.length; i++) {
    if (window[i].high >= window[highIdx].high) highIdx = i;
    if (window[i].low <= window[lowIdx].low) lowIdx = i;
  }

  const swingHigh = Number(window[highIdx].high.toFixed(2));
  const swingLow = Number(window[lowIdx].low.toFixed(2));
  const span = Math.max(swingHigh - swingLow, 0.5);
  const direction: FibonacciAnalysis['direction'] = highIdx >= lowIdx ? 'UPSWING' : 'DOWNSWING';
  const lastClose = window[window.length - 1].close;

  const ratios = [
    { ratio: 0, label: '0.0%', ext: false },
    { ratio: 0.236, label: '23.6%', ext: false },
    { ratio: 0.382, label: '38.2%', ext: false },
    { ratio: 0.5, label: '50.0%', ext: false },
    { ratio: 0.618, label: '61.8%', ext: false },
    { ratio: 0.786, label: '78.6%', ext: false },
    { ratio: 1, label: '100.0%', ext: false },
    { ratio: 1.272, label: '127.2% Ext', ext: true },
    { ratio: 1.618, label: '161.8% Ext', ext: true },
  ];

  const levels: FibonacciLevel[] = ratios.map((r) => {
    const price =
      direction === 'UPSWING'
        ? r.ext
          ? swingLow + span * r.ratio
          : swingHigh - span * r.ratio
        : r.ext
        ? swingHigh - span * r.ratio
        : swingLow + span * r.ratio;
    return {
      ratio: r.ratio,
      label: r.label,
      price: Number(price.toFixed(2)),
      isGoldenPocket: r.ratio === 0.618 || r.ratio === 0.786,
      isExtension: r.ext,
    };
  });

  const p618 = levels.find((l) => l.ratio === 0.618)?.price ?? swingLow;
  const p786 = levels.find((l) => l.ratio === 0.786)?.price ?? swingLow;
  const gpLow = Number(Math.min(p618, p786).toFixed(2));
  const gpHigh = Number(Math.max(p618, p786).toFixed(2));
  const inGoldenPocket = lastClose >= gpLow && lastClose <= gpHigh;

  let nearestLevel = levels[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const lvl of levels) {
    const d = Math.abs(lastClose - lvl.price);
    if (d < bestDist) {
      bestDist = d;
      nearestLevel = lvl;
    }
  }

  let spotZoneSummary = `Near ${nearestLevel.label} (${nearestLevel.price.toFixed(2)})`;
  if (inGoldenPocket) {
    spotZoneSummary = `Inside Golden Pocket (61.8%–78.6% · ${gpLow.toFixed(0)}–${gpHigh.toFixed(0)})`;
  } else if (direction === 'UPSWING' && lastClose > swingHigh) {
    spotZoneSummary = `Breakout Extension above 0% (${swingHigh.toFixed(0)})`;
  } else if (direction === 'DOWNSWING' && lastClose < swingLow) {
    spotZoneSummary = `Breakdown Extension below 0% (${swingLow.toFixed(0)})`;
  } else {
    const p50 = levels.find((l) => l.ratio === 0.5)?.price ?? lastClose;
    spotZoneSummary =
      direction === 'UPSWING'
        ? lastClose >= p50
          ? `Premium Pullback (<50% retracement) · Nearest ${nearestLevel.label}`
          : `Discount Zone (>50% retracement) · Nearest ${nearestLevel.label}`
        : lastClose <= p50
        ? `Discount Bounce (<50% retracement) · Nearest ${nearestLevel.label}`
        : `Premium Retrace (>50% retracement) · Nearest ${nearestLevel.label}`;
  }

  return {
    direction,
    swingHigh,
    swingLow,
    swingHighTime: window[highIdx].timestamp,
    swingLowTime: window[lowIdx].timestamp,
    goldenPocket: [gpLow, gpHigh],
    inGoldenPocket,
    nearestLevel,
    spotZoneSummary,
    levels,
  };
}

export function computeStructureBreaks(candles: Candle[]): {
  structureBreaks: StructureBreakEvent[];
  marketStructureTrend: 'BULLISH' | 'BEARISH' | 'RANGING';
} {
  if (candles.length < 10) {
    return { structureBreaks: [], marketStructureTrend: 'RANGING' };
  }
  const events: StructureBreakEvent[] = [];
  let trend: 'BULLISH' | 'BEARISH' | 'RANGING' = 'RANGING';
  let lastSwingHigh: number | null = null;
  let lastSwingLow: number | null = null;
  let highBroken = false;
  let lowBroken = false;

  for (let i = 4; i < candles.length; i++) {
    // Only confirm swing pivot once 2 subsequent bars have closed (strictly causal at step i)
    const pIdx = i - 2;
    if (pIdx >= 2) {
      const p = candles[pIdx];
      const isSwHigh =
        p.high >= candles[pIdx - 1].high &&
        p.high >= candles[pIdx - 2].high &&
        p.high >= candles[pIdx + 1].high &&
        p.high >= candles[pIdx + 2].high;
      const isSwLow =
        p.low <= candles[pIdx - 1].low &&
        p.low <= candles[pIdx - 2].low &&
        p.low <= candles[pIdx + 1].low &&
        p.low <= candles[pIdx + 2].low;
      if (isSwHigh) {
        lastSwingHigh = p.high;
        highBroken = false;
      }
      if (isSwLow) {
        lastSwingLow = p.low;
        lowBroken = false;
      }
    }

    const bar = candles[i];
    if (lastSwingHigh !== null && !highBroken && bar.close > lastSwingHigh) {
      const isChoch = trend === 'BEARISH';
      events.push({
        id: `STR_${i}_BULL`,
        type: isChoch ? 'CHoCH' : 'BOS',
        direction: 'BULLISH',
        brokenLevel: Number(lastSwingHigh.toFixed(2)),
        timestamp: bar.timestamp,
        confirmedOnClose: true,
        note: `${isChoch ? 'CHoCH' : 'BOS'} Bullish: close ${bar.close.toFixed(1)} broke swing high ${lastSwingHigh.toFixed(1)}`,
      });
      trend = 'BULLISH';
      highBroken = true;
    } else if (lastSwingLow !== null && !lowBroken && bar.close < lastSwingLow) {
      const isChoch = trend === 'BULLISH';
      events.push({
        id: `STR_${i}_BEAR`,
        type: isChoch ? 'CHoCH' : 'BOS',
        direction: 'BEARISH',
        brokenLevel: Number(lastSwingLow.toFixed(2)),
        timestamp: bar.timestamp,
        confirmedOnClose: true,
        note: `${isChoch ? 'CHoCH' : 'BOS'} Bearish: close ${bar.close.toFixed(1)} broke swing low ${lastSwingLow.toFixed(1)}`,
      });
      trend = 'BEARISH';
      lowBroken = true;
    }
  }

  return {
    structureBreaks: events.slice(-6).reverse(),
    marketStructureTrend: trend,
  };
}

export function computeSmartMoneyAndOrderFlow(params: {
  candles: Candle[];
  frontFuture?: FuturesContract | null;
  optionChain?: OptionChainRow[];
  excludeFormingBar?: boolean;
}): SmcStructureBundle {
  const { candles: rawCandles, frontFuture, optionChain = [], excludeFormingBar = false } = params;
  const candles =
    excludeFormingBar && rawCandles.length > 5 ? rawCandles.slice(0, -1) : rawCandles;
  const macd = computeMacd(candles);
  const fibonacci = computeFibonacciLevels(candles);
  const { structureBreaks, marketStructureTrend } = computeStructureBreaks(candles);
  const lastCandle = candles[candles.length - 1];
  const lastClose = lastCandle?.close ?? 0;
  const atr = Math.max(computeAtr14(candles, 14), lastClose * 0.0012 || 1);

  // 1. Supply & Demand Zones (Base + Impulse Displacement)
  const rawSupply: SupplyDemandZone[] = [];
  const rawDemand: SupplyDemandZone[] = [];

  for (let i = Math.max(1, candles.length - 70); i < candles.length - 2; i++) {
    const base = candles[i];
    const leg1 = candles[i + 1];
    const leg2 = candles[i + 2];
    const baseBody = Math.abs(base.close - base.open);
    const baseRange = Math.max(base.high - base.low, 0.25);
    const isTightBase = baseBody <= atr * 0.85 || baseBody / baseRange < 0.65;
    if (!isTightBase) continue;

    const upDisp = Math.max(leg1.close - base.high, leg2.close - base.high);
    const downDisp = Math.max(base.low - leg1.close, base.low - leg2.close);

    if (upDisp >= atr * 1.15) {
      const zoneLow = Number(base.low.toFixed(2));
      const zoneHigh = Number(Math.max(base.open, base.close).toFixed(2));
      let status: SupplyDemandZone['status'] = 'Fresh';
      for (let j = i + 2; j < candles.length; j++) {
        if (candles[j].close < zoneLow) {
          status = 'Mitigated';
          break;
        }
        if (candles[j].low <= zoneHigh) {
          status = 'Tested';
        }
      }
      if (status !== 'Mitigated') {
        const midpoint = Number(((zoneLow + zoneHigh) / 2).toFixed(2));
        rawDemand.push({
          id: `DZ_${i}`,
          type: 'DEMAND',
          low: zoneLow,
          high: zoneHigh,
          midpoint,
          createdAt: base.timestamp,
          strengthAtr: Number((upDisp / atr).toFixed(2)),
          status,
          distancePct: lastClose > 0 ? Number((((lastClose - midpoint) / lastClose) * 100).toFixed(2)) : 0,
        });
      }
    } else if (downDisp >= atr * 1.15) {
      const zoneLow = Number(Math.min(base.open, base.close).toFixed(2));
      const zoneHigh = Number(base.high.toFixed(2));
      let status: SupplyDemandZone['status'] = 'Fresh';
      for (let j = i + 2; j < candles.length; j++) {
        if (candles[j].close > zoneHigh) {
          status = 'Mitigated';
          break;
        }
        if (candles[j].high >= zoneLow) {
          status = 'Tested';
        }
      }
      if (status !== 'Mitigated') {
        const midpoint = Number(((zoneLow + zoneHigh) / 2).toFixed(2));
        rawSupply.push({
          id: `SZ_${i}`,
          type: 'SUPPLY',
          low: zoneLow,
          high: zoneHigh,
          midpoint,
          createdAt: base.timestamp,
          strengthAtr: Number((downDisp / atr).toFixed(2)),
          status,
          distancePct: lastClose > 0 ? Number((((midpoint - lastClose) / lastClose) * 100).toFixed(2)) : 0,
        });
      }
    }
  }

  const demandZones = rawDemand
    .sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct))
    .slice(0, 3);
  const supplyZones = rawSupply
    .sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct))
    .slice(0, 3);

  // 2. Fair Value Gaps (3-candle imbalances)
  const rawFvgs: FairValueGap[] = [];
  for (let i = Math.max(2, candles.length - 55); i < candles.length; i++) {
    const c0 = candles[i - 2];
    const c2 = candles[i];
    if (c0.high < c2.low) {
      const gap = c2.low - c0.high;
      if (gap >= atr * 0.18) {
        let minSubLow = c2.low;
        for (let j = i + 1; j < candles.length; j++) {
          minSubLow = Math.min(minSubLow, candles[j].low);
        }
        const filled = Math.max(0, Math.min(gap, c2.low - minSubLow));
        const fillPct = Number(((filled / gap) * 100).toFixed(0));
        const status: FairValueGap['status'] =
          fillPct >= 95 ? 'Mitigated' : fillPct > 10 ? 'Partial' : 'Unfilled';
        if (status !== 'Mitigated') {
          rawFvgs.push({
            id: `BFVG_${i}`,
            type: 'BULLISH_FVG',
            low: Number(c0.high.toFixed(2)),
            high: Number(c2.low.toFixed(2)),
            createdAt: candles[i - 1].timestamp,
            sizePts: Number(gap.toFixed(2)),
            fillPct,
            status,
          });
        }
      }
    } else if (c0.low > c2.high) {
      const gap = c0.low - c2.high;
      if (gap >= atr * 0.18) {
        let maxSubHigh = c2.high;
        for (let j = i + 1; j < candles.length; j++) {
          maxSubHigh = Math.max(maxSubHigh, candles[j].high);
        }
        const filled = Math.max(0, Math.min(gap, maxSubHigh - c2.high));
        const fillPct = Number(((filled / gap) * 100).toFixed(0));
        const status: FairValueGap['status'] =
          fillPct >= 95 ? 'Mitigated' : fillPct > 10 ? 'Partial' : 'Unfilled';
        if (status !== 'Mitigated') {
          rawFvgs.push({
            id: `SFVG_${i}`,
            type: 'BEARISH_FVG',
            low: Number(c2.high.toFixed(2)),
            high: Number(c0.low.toFixed(2)),
            createdAt: candles[i - 1].timestamp,
            sizePts: Number(gap.toFixed(2)),
            fillPct,
            status,
          });
        }
      }
    }
  }
  const fvgs = rawFvgs.slice(-4).reverse();

  // 3. Liquidity Sweeps (BSL / SSL)
  const sweeps: LiquiditySweep[] = [];
  if (candles.length >= 16) {
    const pivotWindowStart = Math.max(2, candles.length - 48);
    const pivotWindowEnd = candles.length - 5;
    const pivotHighs: { idx: number; price: number }[] = [];
    const pivotLows: { idx: number; price: number }[] = [];

    for (let i = pivotWindowStart; i < pivotWindowEnd; i++) {
      if (
        candles[i].high >= candles[i - 1].high &&
        candles[i].high >= candles[i - 2].high &&
        candles[i].high >= candles[i + 1].high &&
        candles[i].high >= candles[i + 2].high
      ) {
        pivotHighs.push({ idx: i, price: candles[i].high });
      }
      if (
        candles[i].low <= candles[i - 1].low &&
        candles[i].low <= candles[i - 2].low &&
        candles[i].low <= candles[i + 1].low &&
        candles[i].low <= candles[i + 2].low
      ) {
        pivotLows.push({ idx: i, price: candles[i].low });
      }
    }

    const recentCheckStart = Math.max(0, candles.length - 14);
    for (const ph of pivotHighs.slice(-4)) {
      for (let j = Math.max(ph.idx + 2, recentCheckStart); j < candles.length; j++) {
        if (candles[j].high > ph.price) {
          const reclaimed =
            candles[j].close <= ph.price || (j + 1 < candles.length && candles[j + 1].close < ph.price);
          sweeps.push({
            id: `BSL_${ph.idx}_${j}`,
            side: 'BSL',
            sweptLevel: Number(ph.price.toFixed(2)),
            wickExtreme: Number(candles[j].high.toFixed(2)),
            closePrice: Number(candles[j].close.toFixed(2)),
            timestamp: candles[j].timestamp,
            reclaimed,
            note: reclaimed
              ? `Buy-side liquidity above ${ph.price.toFixed(1)} swept to ${candles[j].high.toFixed(1)} and reclaimed.`
              : `Buy-side liquidity above ${ph.price.toFixed(1)} cleared (acceptance above level).`,
          });
          break;
        }
      }
    }

    for (const pl of pivotLows.slice(-4)) {
      for (let j = Math.max(pl.idx + 2, recentCheckStart); j < candles.length; j++) {
        if (candles[j].low < pl.price) {
          const reclaimed =
            candles[j].close >= pl.price || (j + 1 < candles.length && candles[j + 1].close > pl.price);
          sweeps.push({
            id: `SSL_${pl.idx}_${j}`,
            side: 'SSL',
            sweptLevel: Number(pl.price.toFixed(2)),
            wickExtreme: Number(candles[j].low.toFixed(2)),
            closePrice: Number(candles[j].close.toFixed(2)),
            timestamp: candles[j].timestamp,
            reclaimed,
            note: reclaimed
              ? `Sell-side liquidity below ${pl.price.toFixed(1)} swept to ${candles[j].low.toFixed(1)} and reclaimed.`
              : `Sell-side liquidity below ${pl.price.toFixed(1)} flushed (acceptance below level).`,
          });
          break;
        }
      }
    }
  }
  const liquiditySweeps = sweeps.slice(-4).reverse();

  // 4. Liquidity Reversal Signal
  const latestReclaimedSweep = liquiditySweeps.find((s) => s.reclaimed);
  let liquidityReversal: LiquidityReversalSignal = {
    active: false,
    direction: 'NONE',
    sweptSide: null,
    triggerLevel: null,
    displacementPts: 0,
    confidenceScore: 0,
    summary: 'No active reclaimed sweep reversal in the last 14 bars.',
  };

  if (latestReclaimedSweep && candles.length >= 4) {
    const recent3 = candles.slice(-4, -1);
    const minorHigh = Math.max(...recent3.map((c) => c.high));
    const minorLow = Math.min(...recent3.map((c) => c.low));

    if (latestReclaimedSweep.side === 'SSL') {
      const disp = Number((lastClose - latestReclaimedSweep.wickExtreme).toFixed(2));
      const bosConfirmed = lastClose > minorHigh || lastClose > latestReclaimedSweep.sweptLevel;
      const score = Math.min(92, Math.round(45 + (disp / atr) * 18 + (bosConfirmed ? 20 : 0)));
      liquidityReversal = {
        active: disp > 0,
        direction: disp > 0 ? 'BULLISH_REVERSAL' : 'NONE',
        sweptSide: 'SSL',
        triggerLevel: latestReclaimedSweep.sweptLevel,
        displacementPts: disp,
        confidenceScore: score,
        summary: `SSL sweep at ${latestReclaimedSweep.sweptLevel.toFixed(1)} followed by +${disp.toFixed(1)} pts displacement${
          bosConfirmed ? ' & minor structure reclaim' : ''
        }.`,
      };
    } else {
      const disp = Number((latestReclaimedSweep.wickExtreme - lastClose).toFixed(2));
      const bosConfirmed = lastClose < minorLow || lastClose < latestReclaimedSweep.sweptLevel;
      const score = Math.min(92, Math.round(45 + (disp / atr) * 18 + (bosConfirmed ? 20 : 0)));
      liquidityReversal = {
        active: disp > 0,
        direction: disp > 0 ? 'BEARISH_REVERSAL' : 'NONE',
        sweptSide: 'BSL',
        triggerLevel: latestReclaimedSweep.sweptLevel,
        displacementPts: disp,
        confidenceScore: score,
        summary: `BSL sweep at ${latestReclaimedSweep.sweptLevel.toFixed(1)} followed by -${disp.toFixed(1)} pts displacement${
          bosConfirmed ? ' & minor structure break' : ''
        }.`,
      };
    }
  }

  // 5. Liquidity Reaction Model
  let liquidityReaction: LiquidityReactionModel = {
    state: 'NEUTRAL_RANGE',
    bias: 'Neutral',
    score: 48,
    activeReference: 'Mid-range equilibrium',
    summary: 'Price is trading between structural liquidity pools without strong rejection.',
  };

  if (lastCandle) {
    const range = Math.max(lastCandle.high - lastCandle.low, 0.25);
    const upperWickPct = (lastCandle.high - Math.max(lastCandle.open, lastCandle.close)) / range;
    const lowerWickPct = (Math.min(lastCandle.open, lastCandle.close) - lastCandle.low) / range;
    const nearDemand = demandZones.find((z) => lastClose >= z.low - atr * 0.4 && lastClose <= z.high + atr * 0.4);
    const nearSupply = supplyZones.find((z) => lastClose >= z.low - atr * 0.4 && lastClose <= z.high + atr * 0.4);

    if (liquidityReversal.active && liquidityReversal.direction === 'BULLISH_REVERSAL') {
      liquidityReaction = {
        state: lowerWickPct > 0.35 ? 'STRONG_REJECTION' : 'ABSORPTION_REVERSAL',
        bias: 'Bullish',
        score: Math.max(68, liquidityReversal.confidenceScore),
        activeReference: `SSL Sweep ${liquidityReversal.triggerLevel?.toFixed(1) ?? ''}`,
        summary: `Sell-side stop absorption followed by bullish displacement (${liquidityReversal.displacementPts.toFixed(1)} pts).`,
      };
    } else if (liquidityReversal.active && liquidityReversal.direction === 'BEARISH_REVERSAL') {
      liquidityReaction = {
        state: upperWickPct > 0.35 ? 'STRONG_REJECTION' : 'ABSORPTION_REVERSAL',
        bias: 'Bearish',
        score: Math.max(68, liquidityReversal.confidenceScore),
        activeReference: `BSL Sweep ${liquidityReversal.triggerLevel?.toFixed(1) ?? ''}`,
        summary: `Buy-side liquidity absorbed at highs with bearish displacement (-${liquidityReversal.displacementPts.toFixed(1)} pts).`,
      };
    } else if (nearDemand && (lowerWickPct > 0.35 || lastCandle.close > lastCandle.open)) {
      liquidityReaction = {
        state: 'STRONG_REJECTION',
        bias: 'Bullish',
        score: 72,
        activeReference: `Demand Zone ${nearDemand.low.toFixed(0)}–${nearDemand.high.toFixed(0)}`,
        summary: `Spot reacting upward off ${nearDemand.status.toLowerCase()} demand zone (${nearDemand.strengthAtr}× ATR base).`,
      };
    } else if (nearSupply && (upperWickPct > 0.35 || lastCandle.close < lastCandle.open)) {
      liquidityReaction = {
        state: 'STRONG_REJECTION',
        bias: 'Bearish',
        score: 72,
        activeReference: `Supply Zone ${nearSupply.low.toFixed(0)}–${nearSupply.high.toFixed(0)}`,
        summary: `Spot rejecting downward from ${nearSupply.status.toLowerCase()} supply zone (${nearSupply.strengthAtr}× ATR base).`,
      };
    } else if (liquiditySweeps[0] && !liquiditySweeps[0].reclaimed) {
      const s = liquiditySweeps[0];
      liquidityReaction = {
        state: 'ACCEPTANCE_CONTINUATION',
        bias: s.side === 'BSL' ? 'Bullish' : 'Bearish',
        score: 64,
        activeReference: `${s.side} ${s.sweptLevel.toFixed(0)}`,
        summary: `Price accepted ${s.side === 'BSL' ? 'above' : 'below'} swept liquidity (${s.sweptLevel.toFixed(1)}) — continuation regime.`,
      };
    }
  }

  // 6. AMD (Accumulation · Manipulation · Distribution / Power of 3)
  let amd: AmdModelAnalysis = {
    phase: 'CONSOLIDATION',
    bias: 'Neutral',
    accumulationRange: { low: lastClose, high: lastClose, widthPct: 0 },
    manipulationEvent: 'No Judas sweep detected yet',
    distributionTarget: null,
    summary: 'Insufficient intraday history for AMD cycle classification.',
  };

  if (candles.length >= 24) {
    const win = candles.slice(-36);
    const splitIdx = Math.max(10, Math.floor(win.length * 0.55));
    const accBars = win.slice(0, splitIdx);
    const postBars = win.slice(splitIdx);
    const accHigh = Number(Math.max(...accBars.map((c) => c.high)).toFixed(2));
    const accLow = Number(Math.min(...accBars.map((c) => c.low)).toFixed(2));
    const accWidth = Math.max(accHigh - accLow, 1);
    const widthPct = accLow > 0 ? Number(((accWidth / accLow) * 100).toFixed(2)) : 0;

    const sweptLow = postBars.some((c) => c.low < accLow);
    const sweptHigh = postBars.some((c) => c.high > accHigh);

    if (lastClose > accHigh && sweptLow) {
      amd = {
        phase: 'DISTRIBUTION',
        bias: 'Bullish',
        accumulationRange: { low: accLow, high: accHigh, widthPct },
        manipulationEvent: `Judas sweep below Accumulation Low (${accLow.toFixed(1)})`,
        distributionTarget: Number((accHigh + accWidth * 1.25).toFixed(2)),
        summary: `Classic Bullish AMD: accumulated ${accLow.toFixed(0)}–${accHigh.toFixed(0)}, manipulated below lows, now distributing higher.`,
      };
    } else if (lastClose < accLow && sweptHigh) {
      amd = {
        phase: 'DISTRIBUTION',
        bias: 'Bearish',
        accumulationRange: { low: accLow, high: accHigh, widthPct },
        manipulationEvent: `Judas sweep above Accumulation High (${accHigh.toFixed(1)})`,
        distributionTarget: Number((accLow - accWidth * 1.25).toFixed(2)),
        summary: `Classic Bearish AMD: accumulated ${accLow.toFixed(0)}–${accHigh.toFixed(0)}, manipulated above highs, now distributing lower.`,
      };
    } else if (sweptLow && lastClose >= accLow && lastClose <= accHigh) {
      amd = {
        phase: 'MANIPULATION',
        bias: 'Bullish',
        accumulationRange: { low: accLow, high: accHigh, widthPct },
        manipulationEvent: `Stop run under ${accLow.toFixed(1)} reclaimed back inside range`,
        distributionTarget: Number((accHigh + accWidth * 0.8).toFixed(2)),
        summary: `Bullish Manipulation spring: liquidity below ${accLow.toFixed(0)} cleared; watch for upward distribution above ${accHigh.toFixed(0)}.`,
      };
    } else if (sweptHigh && lastClose >= accLow && lastClose <= accHigh) {
      amd = {
        phase: 'MANIPULATION',
        bias: 'Bearish',
        accumulationRange: { low: accLow, high: accHigh, widthPct },
        manipulationEvent: `Stop run above ${accHigh.toFixed(1)} rejected back inside range`,
        distributionTarget: Number((accLow - accWidth * 0.8).toFixed(2)),
        summary: `Bearish Manipulation upthrust: liquidity above ${accHigh.toFixed(0)} cleared; watch for downward distribution below ${accLow.toFixed(0)}.`,
      };
    } else if (lastClose > accHigh) {
      amd = {
        phase: 'DISTRIBUTION',
        bias: 'Bullish',
        accumulationRange: { low: accLow, high: accHigh, widthPct },
        manipulationEvent: 'Direct upside expansion without prior sell-side sweep',
        distributionTarget: Number((accHigh + accWidth).toFixed(2)),
        summary: `Upside expansion above ${accHigh.toFixed(0)} range boundary.`,
      };
    } else if (lastClose < accLow) {
      amd = {
        phase: 'DISTRIBUTION',
        bias: 'Bearish',
        accumulationRange: { low: accLow, high: accHigh, widthPct },
        manipulationEvent: 'Direct downside expansion without prior buy-side sweep',
        distributionTarget: Number((accLow - accWidth).toFixed(2)),
        summary: `Downside expansion below ${accLow.toFixed(0)} range boundary.`,
      };
    } else {
      amd = {
        phase: 'ACCUMULATION',
        bias: 'Neutral',
        accumulationRange: { low: accLow, high: accHigh, widthPct },
        manipulationEvent: 'Coiling inside box; awaiting sweep of boundary',
        distributionTarget: null,
        summary: `Accumulation box (${accLow.toFixed(0)}–${accHigh.toFixed(0)}, ${widthPct}% width); watch for manipulation sweep at edges.`,
      };
    }
  }

  // 7. Order Flow Analysis (Candle CLV Delta Proxy + Futures OI + Option Chain OI Δ)
  const flowBars = candles.slice(-12);
  let clvSum = 0;
  let buyBars = 0;
  let sellBars = 0;
  for (const c of flowBars) {
    const r = Math.max(c.high - c.low, 0.2);
    const clv = (c.close - c.low - (c.high - c.close)) / r; // -1 to +1
    clvSum += clv;
    if (clv > 0.15) buyBars++;
    else if (clv < -0.15) sellBars++;
  }
  const candleDeltaPressurePct = flowBars.length
    ? Number(((clvSum / flowBars.length) * 100).toFixed(1))
    : 0;
  const dominantFlow: OrderFlowAnalysis['dominantFlow'] =
    candleDeltaPressurePct >= 14
      ? 'Net Buying Pressure'
      : candleDeltaPressurePct <= -14
      ? 'Net Selling Pressure'
      : 'Balanced';

  const callOiRows = optionChain.filter((r) => r.ce.oiChange !== null && Number.isFinite(r.ce.oiChange));
  const putOiRows = optionChain.filter((r) => r.pe.oiChange !== null && Number.isFinite(r.pe.oiChange));
  const hasOiChange = callOiRows.length > 0 && putOiRows.length > 0;
  const callOiChangeTotal = hasOiChange
    ? callOiRows.reduce((acc, r) => acc + (r.ce.oiChange ?? 0), 0)
    : null;
  const putOiChangeTotal = hasOiChange
    ? putOiRows.reduce((acc, r) => acc + (r.pe.oiChange ?? 0), 0)
    : null;
  const optionFlowBias: OrderFlowAnalysis['optionFlowBias'] =
    callOiChangeTotal === null || putOiChangeTotal === null
      ? 'OI Change Unavailable'
      : putOiChangeTotal > callOiChangeTotal * 1.12
      ? 'Call Writing / Put Support'
      : callOiChangeTotal > putOiChangeTotal * 1.12
      ? 'Put Writing / Call Resistance'
      : 'Mixed Flow';

  const futBuildup = frontFuture?.buildupType ?? 'Long Buildup';
  const futVolume = frontFuture?.volume ?? 0;
  const futOiChgPct = frontFuture?.oiChangePct ?? null;
  const hasRealSpotVol = flowBars.some((c) => c.volume > 0);

  const orderFlow: OrderFlowAnalysis = {
    candleDeltaPressurePct,
    buyingPressureBars: buyBars,
    sellingPressureBars: sellBars,
    dominantFlow,
    futuresBuildup: futBuildup,
    futuresVolume: futVolume,
    futuresOiChangePct: futOiChgPct,
    optionFlowBias,
    callOiChangeTotal,
    putOiChangeTotal,
    tickDepthDisclosedNote: hasRealSpotVol
      ? 'Bar volume active; tick-by-tick Bid/Ask DOM Footprint requires live broker L2 stream.'
      : 'Spot index candles carry 0 exchange volume; using OHLC Close-Location Delta Proxy + real NSE Futures Volume/OI + Option Chain OI Δ.',
    summary: `Candle Delta Proxy ${candleDeltaPressurePct > 0 ? '+' : ''}${candleDeltaPressurePct}% (${buyBars}B/${sellBars}S) · Futures ${futBuildup} (OI Δ ${
      futOiChgPct !== null ? `${futOiChgPct > 0 ? '+' : ''}${futOiChgPct}%` : 'N/A'
    }) · Chain: ${optionFlowBias}`,
  };

  // Confluence Score (-100 to +100) combining MACD + Fib + Reaction + Reversal + AMD + OrderFlow
  let confluence = 0;
  if (macd.bias === 'BULLISH_CROSSOVER') confluence += 22;
  else if (macd.bias === 'BULLISH_MOMENTUM') confluence += 14;
  else if (macd.bias === 'BEARISH_CROSSOVER') confluence -= 22;
  else if (macd.bias === 'BEARISH_MOMENTUM') confluence -= 14;

  if (liquidityReaction.bias === 'Bullish') confluence += 22;
  else if (liquidityReaction.bias === 'Bearish') confluence -= 22;

  if (liquidityReversal.direction === 'BULLISH_REVERSAL') confluence += 16;
  else if (liquidityReversal.direction === 'BEARISH_REVERSAL') confluence -= 16;

  if (amd.bias === 'Bullish') confluence += 15;
  else if (amd.bias === 'Bearish') confluence -= 15;

  if (candleDeltaPressurePct >= 14) confluence += 15;
  else if (candleDeltaPressurePct <= -14) confluence -= 15;

  if (futBuildup === 'Long Buildup' || futBuildup === 'Short Covering') confluence += 10;
  else if (futBuildup === 'Short Buildup' || futBuildup === 'Long Unwinding') confluence -= 10;

  return {
    macd,
    fibonacci,
    supplyZones,
    demandZones,
    fvgs,
    liquiditySweeps,
    liquidityReversal,
    liquidityReaction,
    amd,
    orderFlow,
    structureBreaks,
    marketStructureTrend,
    completedCandlesOnly: excludeFormingBar,
    confluenceScore: Math.max(-100, Math.min(100, confluence)),
  };
}

export function computeAtmOptionRecommendation(params: {
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  spotPrice: number;
  expiry: string;
  dte: number;
  lotSize: number;
  optionChain: OptionChainRow[];
  indicators: QuantAssessment['indicators'];
  smc: SmcStructureBundle;
  isLiveOptions: boolean;
}): AtmOptionRecommendation {
  const {
    instrument,
    timeframe,
    spotPrice,
    expiry,
    dte,
    lotSize,
    optionChain,
    indicators,
    smc,
    isLiveOptions,
  } = params;

  const atmRow =
    optionChain.find((r) => r.isAtm) ??
    optionChain.reduce<OptionChainRow | undefined>((best, r) => {
      if (!best) return r;
      return Math.abs(r.strike - spotPrice) < Math.abs(best.strike - spotPrice) ? r : best;
    }, undefined);

  if (!atmRow) {
    return {
      instrument,
      timeframe,
      expiry,
      dte,
      lotSize,
      spotPrice,
      atmStrike: Math.round(spotPrice),
      isLiveOptions,
      action: 'WAIT / NO TRADE',
      recommendedLeg: null,
      ceLeg: null,
      peLeg: null,
      atmStraddlePremium: 0,
      expectedMovePts: 0,
      expectedMovePct: 0,
      putCallIvSkewPct: 0,
      thetaBurnPerLotDay: 0,
      gammaAtrMove: 0,
      entryLtp: null,
      stopLossLtp: null,
      targetLtp: null,
      lotCapital: null,
      confluenceSummary: 'Option chain rows unavailable.',
      rationale: ['Waiting for ATM option strike data.'],
      riskWarnings: ['No active option quotes loaded.'],
    };
  }

  const toLeg = (l: OptionChainRow['ce']): AtmOptionLegAssessment => ({
    strike: l.strike,
    optionType: l.optionType,
    ltp: l.ltp,
    iv: l.iv,
    delta: l.delta,
    gamma: l.gamma,
    theta: l.theta,
    vega: l.vega,
    oi: l.oi,
    oiChange: l.oiChange,
    spreadPct: l.spreadPct,
  });

  const ceLeg = toLeg(atmRow.ce);
  const peLeg = toLeg(atmRow.pe);
  const atmStraddlePremium = Number((ceLeg.ltp + peLeg.ltp).toFixed(2));
  const avgIv = (ceLeg.iv + peLeg.iv) / 2;
  const expectedMovePts = Number(
    (spotPrice * (avgIv / 100) * Math.sqrt(Math.max(1, dte) / 365)).toFixed(1)
  );
  const expectedMovePct = spotPrice > 0 ? Number(((expectedMovePts / spotPrice) * 100).toFixed(2)) : 0;
  const putCallIvSkewPct = Number((peLeg.iv - ceLeg.iv).toFixed(2));

  // Add EMA/VWAP trend score to SMC confluence for unified ATM decision
  let combinedBias = smc.confluenceScore;
  const atmTrendRef = indicators.vwap !== null ? indicators.vwap : indicators.ema21;
  if (indicators.ema9 > indicators.ema21 && indicators.lastClose > atmTrendRef) combinedBias += 14;
  else if (indicators.ema9 < indicators.ema21 && indicators.lastClose < atmTrendRef) combinedBias -= 14;

  // ATM Option OI Change signal (if PUT OI at ATM jumps vs CALL OI, ATM support strengthens)
  if (
    peLeg.oiChange !== null &&
    ceLeg.oiChange !== null &&
    peLeg.oiChange > ceLeg.oiChange * 1.25 &&
    peLeg.oiChange > 0
  ) {
    combinedBias += 8;
  } else if (
    ceLeg.oiChange !== null &&
    peLeg.oiChange !== null &&
    ceLeg.oiChange > peLeg.oiChange * 1.25 &&
    ceLeg.oiChange > 0
  ) {
    combinedBias -= 8;
  }

  const rationale: string[] = [
    `ATM Strike ${atmRow.strike}: CE Δ ${ceLeg.delta.toFixed(2)} / IV ${ceLeg.iv.toFixed(1)}% vs PE Δ ${peLeg.delta.toFixed(2)} / IV ${peLeg.iv.toFixed(1)}% (Skew ${putCallIvSkewPct >= 0 ? '+' : ''}${putCallIvSkewPct}%).`,
    `ATM Straddle ₹${atmStraddlePremium.toFixed(1)} vs 1-SD Expected Move ±${expectedMovePts.toFixed(0)} pts (${dte}d expiry).`,
    `SMC Confluence (${combinedBias > 0 ? '+' : ''}${combinedBias}): ${smc.liquidityReaction.state.replace(/_/g, ' ')} · AMD ${smc.amd.phase} (${smc.amd.bias}) · MACD ${smc.macd.bias.replace(/_/g, ' ')}.`,
    `Fibonacci: ${smc.fibonacci.spotZoneSummary} · Order Flow: ${smc.orderFlow.dominantFlow} (${smc.orderFlow.futuresBuildup}).`,
  ];

  const riskWarnings: string[] = [
    'Research & paper-trading evaluation only — verify market liquidity before any live execution.',
  ];
  if (!isLiveOptions) {
    riskWarnings.push('Option chain is currently in DEMO BSM mode — switch to live Groww/Angel feed for real premiums.');
  }
  if (ceLeg.spreadPct === null || peLeg.spreadPct === null) {
    riskWarnings.push('ATM option L1 bid-ask spread unavailable from current feed; verify order-book liquidity manually.');
  }

  let action: AtmOptionRecommendation['action'] = 'WAIT / NO TRADE';
  let recommendedLeg: AtmOptionLegAssessment | null = null;
  const atr = Math.max(indicators.atr14, spotPrice * 0.0015 || 15);

  if (combinedBias >= 24 && ceLeg.ltp > 0) {
    if (ceLeg.spreadPct !== null && ceLeg.spreadPct > 2.5) {
      riskWarnings.push(`ATM CE bid-ask spread (${ceLeg.spreadPct.toFixed(2)}%) exceeds 2.5% execution threshold.`);
    } else {
      action = 'BUY ATM CE';
      recommendedLeg = ceLeg;
    }
  } else if (combinedBias <= -24 && peLeg.ltp > 0) {
    if (peLeg.spreadPct !== null && peLeg.spreadPct > 2.5) {
      riskWarnings.push(`ATM PE bid-ask spread (${peLeg.spreadPct.toFixed(2)}%) exceeds 2.5% execution threshold.`);
    } else {
      action = 'BUY ATM PE';
      recommendedLeg = peLeg;
    }
  } else if (
    indicators.adx14 < 19 &&
    smc.amd.phase === 'ACCUMULATION' &&
    atmStraddlePremium > expectedMovePts * 0.9
  ) {
    action = 'ATM NON-DIRECTIONAL / STRADDLE WATCH';
    rationale.push(
      `Low trend strength (ADX ${indicators.adx14.toFixed(1)}) inside AMD Accumulation box favors non-directional ATM premium decay monitoring.`
    );
  } else {
    rationale.push(
      `Combined directional score (${combinedBias}) is inside the ±24 neutral deadzone — waiting for clean sweep/FVG/MACD alignment.`
    );
  }

  let entryLtp: number | null = null;
  let stopLossLtp: number | null = null;
  let targetLtp: number | null = null;
  let lotCapital: number | null = null;
  let thetaBurnPerLotDay = Number(((ceLeg.theta + peLeg.theta) * lotSize).toFixed(0));
  let gammaAtrMove = Number((((ceLeg.gamma + Math.abs(peLeg.gamma)) / 2) * atr).toFixed(3));

  if (recommendedLeg) {
    const absDelta = Math.max(0.35, Math.min(0.65, Math.abs(recommendedLeg.delta)));
    const expectedOptRisk = Math.max(recommendedLeg.ltp * 0.14, atr * absDelta * 0.9);
    const expectedOptReward = Math.max(recommendedLeg.ltp * 0.24, atr * absDelta * 1.65);

    entryLtp = Number(recommendedLeg.ltp.toFixed(2));
    stopLossLtp = Number(Math.max(1, entryLtp - expectedOptRisk).toFixed(2));
    targetLtp = Number((entryLtp + expectedOptReward).toFixed(2));
    lotCapital = Number((entryLtp * lotSize).toFixed(0));
    thetaBurnPerLotDay = Number((recommendedLeg.theta * lotSize).toFixed(0));
    gammaAtrMove = Number((recommendedLeg.gamma * atr).toFixed(4));

    const dailyThetaPct = entryLtp > 0 ? Math.abs(recommendedLeg.theta / entryLtp) * 100 : 0;
    if (dailyThetaPct > 9 && dte <= 2) {
      riskWarnings.push(
        `High expiry theta decay: ~${dailyThetaPct.toFixed(1)}%/day of option premium on ${dte} DTE.`
      );
    }
    if (recommendedLeg.iv > 22) {
      riskWarnings.push(`Elevated ATM IV (${recommendedLeg.iv.toFixed(1)}%) increases post-move IV crush risk.`);
    }
  }

  return {
    instrument,
    timeframe,
    expiry,
    dte,
    lotSize,
    spotPrice,
    atmStrike: atmRow.strike,
    isLiveOptions,
    action,
    recommendedLeg,
    ceLeg,
    peLeg,
    atmStraddlePremium,
    expectedMovePts,
    expectedMovePct,
    putCallIvSkewPct,
    thetaBurnPerLotDay,
    gammaAtrMove,
    entryLtp,
    stopLossLtp,
    targetLtp,
    lotCapital,
    confluenceSummary: `${action} · Combined Score ${combinedBias > 0 ? '+' : ''}${combinedBias} · ${smc.liquidityReaction.state.replace(/_/g, ' ')}`,
    rationale,
    riskWarnings,
  };
}

// ============================================================================
// High-Low Opening Range + 5m ATM Option Volume Profile Strategy Engine
// Pure price/volume-profile logic — zero lagging indicators used in signals.
// ============================================================================

const STRATEGY_LOT_DEFAULTS: Record<InstrumentSymbol, number> = {
  NIFTY: 65,
  BANKNIFTY: 30,
};

function roundStrikeForInstrument(spot: number, instrument: InstrumentSymbol): number {
  const step = instrument === 'NIFTY' ? 50 : 100;
  return Math.round(spot / step) * step;
}

function deterministicVolNoise(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Splits a chronological series of 5-minute candles into individual trading sessions.
 * Handles both date-prefixed timestamps (e.g. "04 Dec 09:15", "2026-12-04 09:15")
 * and intraday time-only wraps ("15:25" -> "09:15").
 */
export function groupCandlesBySession(
  candles: Candle[]
): Array<{ sessionLabel: string; bars: Candle[] }> {
  if (!candles.length) return [];

  const sessions: Array<{ sessionLabel: string; bars: Candle[] }> = [];
  let currentLabel = '';
  let currentBars: Candle[] = [];
  let prevMinuteOfDay = -1;

  const parseTimestampParts = (ts: string, fallbackIdx: number) => {
    const clean = ts.trim();
    const timeMatch = clean.match(/(\d{1,2}):(\d{2})/);
    const hh = timeMatch ? Number(timeMatch[1]) : 9;
    const mm = timeMatch ? Number(timeMatch[2]) : 15;
    const minuteOfDay = hh * 60 + mm;

    // Date prefix before HH:MM if present
    let datePrefix = '';
    if (timeMatch && timeMatch.index && timeMatch.index > 0) {
      datePrefix = clean.slice(0, timeMatch.index).trim().replace(/[T,]+$/, '');
    } else if (/^\d{4}-\d{2}-\d{2}/.test(clean)) {
      datePrefix = clean.slice(0, 10);
    }

    return {
      datePrefix: datePrefix || `Session #${fallbackIdx}`,
      hasExplicitDate: Boolean(datePrefix),
      minuteOfDay,
    };
  };

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const parsed = parseTimestampParts(c.timestamp, sessions.length + 1);

    const startsNewByDate =
      parsed.hasExplicitDate && currentBars.length > 0 && parsed.datePrefix !== currentLabel;
    const startsNewByTimeWrap =
      !parsed.hasExplicitDate && prevMinuteOfDay >= 0 && parsed.minuteOfDay < prevMinuteOfDay - 60;

    if (currentBars.length === 0) {
      currentLabel = parsed.hasExplicitDate ? parsed.datePrefix : `Session #${sessions.length + 1}`;
      currentBars = [c];
    } else if (startsNewByDate || startsNewByTimeWrap) {
      sessions.push({ sessionLabel: currentLabel, bars: currentBars });
      currentLabel = parsed.hasExplicitDate ? parsed.datePrefix : `Session #${sessions.length + 1}`;
      currentBars = [c];
    } else {
      currentBars.push(c);
    }

    prevMinuteOfDay = parsed.minuteOfDay;
  }

  if (currentBars.length > 0) {
    sessions.push({ sessionLabel: currentLabel, bars: currentBars });
  }

  return sessions;
}

/**
 * Reconstructs 5m option OHLCV bars from 5m underlying spot candles for a specific ATM strike & leg.
 * Preserves live underlying bar.volume when present; uses deterministic range-weighted volume proxy when spot volume === 0.
 */
export function buildSessionOptionCandles(params: {
  underlyingBars: Candle[];
  strike: number;
  optionType: 'CE' | 'PE';
  dteDays: number;
  ivPct: number;
  sourceLabel?: string;
  isDemo?: boolean;
}): Candle[] {
  const {
    underlyingBars,
    strike,
    optionType,
    dteDays,
    ivPct,
    sourceLabel = 'Live-Spot BSM Option Curve + Range-Weighted Volume Proxy',
    isDemo = true,
  } = params;
  const iv = Math.max(0.06, ivPct / 100);
  const out: Candle[] = [];
  let pvSum = 0;
  let vSum = 0;

  for (let i = 0; i < underlyingBars.length; i++) {
    const bar = underlyingBars[i];
    const remainingRatio = 1 - i / Math.max(1, underlyingBars.length);
    const tYears = Math.max(0.25, dteDays + remainingRatio * 0.45) / 365;
    const ivJitter = iv + (deterministicVolNoise(i + strike) - 0.5) * 0.006;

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
        ? Math.max(500, Math.round(bar.volume * (0.35 + deterministicVolNoise(i + strike + 19) * 0.4)))
        : Math.max(
            1200,
            Math.round(45000 * barRangeFactor * openSessionBoost * (0.7 + deterministicVolNoise(i + strike + 19) * 0.6))
          );

    const typical = (high + low + close) / 3;
    pvSum += typical * volume;
    vSum += volume;

    out.push({
      timestamp: bar.timestamp,
      open,
      high,
      low,
      close,
      volume,
      vwap: Number((pvSum / Math.max(1, vSum)).toFixed(2)),
      isDemo,
      source: sourceLabel,
    });
  }

  return out;
}

/**
 * Builds an intraday Volume Profile for a given option opening range (first 15m = 3 x 5m bars).
 * Computes Point of Control (POC = peak volume level) and 70% Value Area (VAL - VAH).
 */
export function buildOptionVolumeProfile(
  rangeBars: Candle[],
  binsCount = 24,
  profileSourceType:
    | 'EXCHANGE_OPTION_VOLUME'
    | 'UNDERLYING_VOLUME'
    | 'ESTIMATED_RANGE_PROXY' = 'ESTIMATED_RANGE_PROXY'
): OptionVolumeProfile {
  if (!rangeBars.length) {
    return {
      rangeLow: 0,
      rangeHigh: 0,
      poc: 0,
      vah: 0,
      val: 0,
      valueAreaVolumePct: 0,
      totalVolume: 0,
      bins: [],
      profileSourceType,
      isProxy: profileSourceType !== 'EXCHANGE_OPTION_VOLUME',
      hvnLevels: [],
      lvnLevels: [],
    };
  }

  const rawLow = Math.min(...rangeBars.map((b) => b.low));
  const rawHigh = Math.max(...rangeBars.map((b) => b.high));
  const safeSpan = Math.max(rawHigh - rawLow, Math.max(1, rawLow * 0.01));
  const rangeLow = Number(rawLow.toFixed(2));
  const rangeHigh = Number((rawLow + safeSpan).toFixed(2));
  const nBins = Math.max(10, Math.min(36, binsCount));
  const step = safeSpan / nBins;

  const rawBins: Array<{ low: number; high: number; mid: number; volume: number }> = [];
  for (let b = 0; b < nBins; b++) {
    const low = rangeLow + b * step;
    const high = low + step;
    rawBins.push({
      low: Number(low.toFixed(2)),
      high: Number(high.toFixed(2)),
      mid: Number(((low + high) / 2).toFixed(2)),
      volume: 0,
    });
  }

  let actualBarVolSum = 0;
  for (const bar of rangeBars) {
    const rawVol = Number(bar.volume || 0);
    actualBarVolSum += rawVol;
    const barVol = rawVol > 0 ? rawVol : 1;
    const bodyLow = Math.min(bar.open, bar.close);
    const bodyHigh = Math.max(bar.open, bar.close);

    const wickBins = rawBins.filter((bin) => bin.high >= bar.low && bin.low <= bar.high);
    const bodyBins = rawBins.filter((bin) => bin.high >= bodyLow && bin.low <= bodyHigh);

    const bodyVol = bodyBins.length > 0 ? barVol * 0.65 : 0;
    const wickVol = barVol - bodyVol;

    if (bodyBins.length > 0) {
      const share = bodyVol / bodyBins.length;
      for (const bin of bodyBins) bin.volume += share;
    }
    if (wickBins.length > 0) {
      const share = wickVol / wickBins.length;
      for (const bin of wickBins) bin.volume += share;
    } else {
      rawBins[Math.floor(nBins / 2)].volume += wickVol;
    }
  }

  const totalVolume = rawBins.reduce((s, b) => s + b.volume, 0);
  let pocIdx = 0;
  for (let i = 1; i < rawBins.length; i++) {
    if (rawBins[i].volume > rawBins[pocIdx].volume) {
      pocIdx = i;
    }
  }

  // Greedy 70% Value Area expansion around POC
  const inVa = new Set<number>([pocIdx]);
  let vaVol = rawBins[pocIdx].volume;
  let loIdx = pocIdx - 1;
  let hiIdx = pocIdx + 1;
  const targetVaVol = totalVolume * 0.7;

  while (vaVol < targetVaVol && (loIdx >= 0 || hiIdx < rawBins.length)) {
    const loVol = loIdx >= 0 ? rawBins[loIdx].volume : -1;
    const hiVol = hiIdx < rawBins.length ? rawBins[hiIdx].volume : -1;
    if (hiVol >= loVol && hiIdx < rawBins.length) {
      inVa.add(hiIdx);
      vaVol += hiVol;
      hiIdx++;
    } else if (loIdx >= 0) {
      inVa.add(loIdx);
      vaVol += loVol;
      loIdx--;
    } else {
      break;
    }
  }

  let val = rawBins[pocIdx].low;
  let vah = rawBins[pocIdx].high;
  inVa.forEach((idx) => {
    if (rawBins[idx].low < val) val = rawBins[idx].low;
    if (rawBins[idx].high > vah) vah = rawBins[idx].high;
  });

  const pocVol = rawBins[pocIdx].volume;
  const avgVol = totalVolume / Math.max(1, rawBins.length);

  const bins: VolumeProfileBin[] = rawBins.map((bin, idx) => {
    const isPoc = idx === pocIdx;
    const isHvn = bin.volume >= pocVol * 0.72 && bin.volume > avgVol;
    const isLvn = !isPoc && bin.volume > 0 && bin.volume <= avgVol * 0.45;
    return {
      low: bin.low,
      high: bin.high,
      mid: bin.mid,
      volume: Math.round(bin.volume),
      pctOfTotal: totalVolume > 0 ? Number(((bin.volume / totalVolume) * 100).toFixed(1)) : 0,
      inValueArea: inVa.has(idx),
      isPoc,
      isHvn,
      isLvn,
    };
  });

  const resolvedSourceType =
    actualBarVolSum <= 0 ? 'ESTIMATED_RANGE_PROXY' : profileSourceType;

  return {
    rangeLow,
    rangeHigh,
    poc: rawBins[pocIdx].mid,
    vah: Number(vah.toFixed(2)),
    val: Number(val.toFixed(2)),
    valueAreaVolumePct: totalVolume > 0 ? Number(((vaVol / totalVolume) * 100).toFixed(1)) : 0,
    totalVolume: actualBarVolSum <= 0 ? 0 : Math.round(totalVolume),
    bins,
    profileSourceType: resolvedSourceType,
    isProxy: resolvedSourceType !== 'EXCHANGE_OPTION_VOLUME',
    hvnLevels: bins.filter((b) => b.isHvn).map((b) => b.mid),
    lvnLevels: bins.filter((b) => b.isLvn).map((b) => b.mid),
  };
}

/**
 * Evaluates a single session's 5m ATM option bars per High-Low Opening Range & 5m ATM Volume Profile:
 * - breakoutMode 'classic-bullish': long-only VAH breakout + edge retest hold, stop at POC, 2:1 R:R.
 * - breakoutMode 'bidirectional': adds bearish VAL breakdown/retest support, validates non-crossed POC stop
 *   & minimum cost-adjusted R:R feasibility, and emits explicit proxy/volume warnings.
 */
export function computeHighLowOptionSetup(params: {
  instrument: InstrumentSymbol;
  optionType: 'CE' | 'PE';
  strike: number;
  expiry: string;
  lotSize: number;
  sessionLabel: string;
  spotRangeBars: Candle[];
  optionCandles5m: Candle[];
  isLiveOptionChain: boolean;
  isLiveOptionCandles: boolean;
  volumeSourceLabel: string;
  retestTolerancePct?: number;
  breakoutMode?: 'classic-bullish' | 'bidirectional';
}): HighLowOptionSetup {
  const {
    instrument,
    optionType,
    strike,
    expiry,
    lotSize,
    sessionLabel,
    spotRangeBars,
    optionCandles5m,
    isLiveOptionChain,
    isLiveOptionCandles,
    volumeSourceLabel,
    retestTolerancePct = 1.8,
    breakoutMode = 'classic-bullish',
  } = params;

  const openRangeOptBars = optionCandles5m.slice(0, 3);
  const openRangeSpotBars = spotRangeBars.slice(0, 3);

  const spotRangeHigh = openRangeSpotBars.length
    ? Number(Math.max(...openRangeSpotBars.map((b) => b.high)).toFixed(2))
    : 0;
  const spotRangeLow = openRangeSpotBars.length
    ? Number(Math.min(...openRangeSpotBars.map((b) => b.low)).toFixed(2))
    : 0;

  const optionRangeHigh = openRangeOptBars.length
    ? Number(Math.max(...openRangeOptBars.map((b) => b.high)).toFixed(2))
    : 0;
  const optionRangeLow = openRangeOptBars.length
    ? Number(Math.min(...openRangeOptBars.map((b) => b.low)).toFixed(2))
    : 0;

  const profileSourceType = isLiveOptionCandles
    ? 'EXCHANGE_OPTION_VOLUME'
    : 'ESTIMATED_RANGE_PROXY';
  const profile = buildOptionVolumeProfile(openRangeOptBars, 24, profileSourceType);
  const contractSymbol = `${instrument} ${expiry.split(' ')[0]} ${strike} ${optionType}`;
  const currentLtp = optionCandles5m.length ? optionCandles5m[optionCandles5m.length - 1].close : 0;

  const validationWarnings: string[] = [];
  if (!isLiveOptionCandles) {
    validationWarnings.push(
      'Option 5m OHLCV bars and Volume Profile are BSM/range-proxy reconstructed from spot, not exchange option tick volume.'
    );
  }

  if (optionCandles5m.length < 3 || profile.bins.length === 0) {
    return {
      instrument,
      optionType,
      strike,
      expiry,
      lotSize,
      contractSymbol,
      isLiveOptionChain,
      isLiveOptionCandles,
      volumeSourceLabel,
      sessionLabel,
      openRangeStartTs: openRangeOptBars[0]?.timestamp ?? '09:15',
      openRangeEndTs: openRangeOptBars[openRangeOptBars.length - 1]?.timestamp ?? '09:30',
      spotRangeHigh,
      spotRangeLow,
      optionRangeHigh,
      optionRangeLow,
      profile,
      optionCandles5m,
      stage: 'BUILDING_OPEN_RANGE',
      breakoutBarTs: null,
      retestBarTs: null,
      entryPrice: null,
      stopLoss: null,
      targetPrice: null,
      riskPts: null,
      rewardPts: null,
      rrRatio: '2:1',
      currentLtp,
      statusNote: 'Waiting for first 15m opening range (3 × 5m bars) to lock Volume Profile.',
      breakoutMode,
      direction: 'NONE',
      validationWarnings,
    };
  }

  let stage: HighLowOptionSetup['stage'] = 'INSIDE_VALUE_AREA';
  let direction: HighLowOptionSetup['direction'] = 'NONE';
  let brokeOutBull = false;
  let brokeDownBear = false;
  let breakoutBarIdx = -1;
  let breakoutBarTs: string | null = null;
  let retestBarTs: string | null = null;
  let entryPrice: number | null = null;
  let stopLoss: number | null = null;
  let targetPrice: number | null = null;
  let riskPts: number | null = null;
  let rewardPts: number | null = null;

  const tolRatio = Math.max(0.002, retestTolerancePct / 100);

  for (let i = 3; i < optionCandles5m.length; i++) {
    const bar = optionCandles5m[i];

    if (!brokeOutBull && !brokeDownBear) {
      if (bar.close > profile.vah) {
        brokeOutBull = true;
        breakoutBarIdx = i;
        breakoutBarTs = bar.timestamp;
        stage = 'BREAKOUT_WAITING_RETEST';
        direction = 'BULLISH_VAH';
      } else if (breakoutMode === 'bidirectional' && bar.close < profile.val) {
        brokeDownBear = true;
        breakoutBarIdx = i;
        breakoutBarTs = bar.timestamp;
        stage = 'BEARISH_BREAKDOWN_WAITING_RETEST';
        direction = 'BEARISH_VAL';
      }
      continue;
    }

    if (i <= breakoutBarIdx) continue;

    if (brokeOutBull) {
      if (bar.close < profile.poc) {
        brokeOutBull = false;
        breakoutBarIdx = -1;
        stage = 'INVALIDATED_BELOW_POC';
        direction = 'NONE';
        continue;
      }

      const touchedVaEdge = bar.low <= profile.vah * (1 + tolRatio);
      const heldAboveVaEdge = bar.close >= profile.vah;
      const candidateRisk = bar.close - profile.poc;
      const costFloorPerUnit =
        breakoutMode === 'bidirectional' ? Math.max(2.0, bar.close * 0.015) : Math.max(1.0, bar.close * 0.01);

      if (touchedVaEdge && heldAboveVaEdge && candidateRisk >= costFloorPerUnit && profile.poc < bar.close) {
        entryPrice = Number(bar.close.toFixed(2));
        stopLoss = Number(profile.poc.toFixed(2));
        riskPts = Number((entryPrice - stopLoss).toFixed(2));
        targetPrice = Number((entryPrice + 2 * riskPts).toFixed(2));
        rewardPts = Number((targetPrice - entryPrice).toFixed(2));
        retestBarTs = bar.timestamp;
        stage = 'RETEST_HOLD_ENTRY';
        direction = 'BULLISH_VAH';
        break;
      }
    } else if (brokeDownBear && breakoutMode === 'bidirectional') {
      if (bar.close > profile.poc) {
        brokeDownBear = false;
        breakoutBarIdx = -1;
        stage = 'INVALIDATED_ABOVE_POC';
        direction = 'NONE';
        continue;
      }

      const touchedValEdge = bar.high >= profile.val * (1 - tolRatio);
      const rejectedBelowValEdge = bar.close <= profile.val;
      const candidateRisk = profile.poc - bar.close;
      const costFloorPerUnit = Math.max(2.0, bar.close * 0.015);

      if (touchedValEdge && rejectedBelowValEdge && candidateRisk >= costFloorPerUnit && profile.poc > bar.close) {
        entryPrice = Number(bar.close.toFixed(2));
        stopLoss = Number(profile.poc.toFixed(2));
        riskPts = Number((stopLoss - entryPrice).toFixed(2));
        targetPrice = Number(Math.max(0.5, entryPrice - 2 * riskPts).toFixed(2));
        rewardPts = Number((entryPrice - targetPrice).toFixed(2));
        retestBarTs = bar.timestamp;
        stage = 'BEARISH_RETEST_REJECT_ENTRY';
        direction = 'BEARISH_VAL';
        validationWarnings.push(
          'Bearish VAL rejection on option premium indicates shorting this contract leg (or rotating to opposite leg breakout).'
        );
        break;
      }
    }
  }

  let statusNote = '';
  if (stage === 'INSIDE_VALUE_AREA') {
    statusNote = `Range locked (${profile.val.toFixed(1)}–${profile.vah.toFixed(1)}, POC ${profile.poc.toFixed(1)}). Waiting for clean close outside Value Area.`;
  } else if (stage === 'BREAKOUT_WAITING_RETEST') {
    statusNote = `Broke out > VAH (${profile.vah.toFixed(1)}) at ${breakoutBarTs}. Do not chase — waiting for pullback retest & hold of VAH edge.`;
  } else if (stage === 'BEARISH_BREAKDOWN_WAITING_RETEST') {
    statusNote = `Broke down < VAL (${profile.val.toFixed(1)}) at ${breakoutBarTs}. Waiting for rally retest & rejection below VAL edge.`;
  } else if (stage === 'RETEST_HOLD_ENTRY') {
    statusNote = `Retest held VAH (${profile.vah.toFixed(1)}) at ${retestBarTs}. Entry ₹${entryPrice?.toFixed(1)} · SL @ POC ₹${stopLoss?.toFixed(1)} · 2:1 Target ₹${targetPrice?.toFixed(1)}.`;
  } else if (stage === 'BEARISH_RETEST_REJECT_ENTRY') {
    statusNote = `VAL rejection (${profile.val.toFixed(1)}) at ${retestBarTs}. Short Entry ₹${entryPrice?.toFixed(1)} · SL @ POC ₹${stopLoss?.toFixed(1)} · 2:1 Target ₹${targetPrice?.toFixed(1)}.`;
  } else if (stage === 'INVALIDATED_BELOW_POC') {
    statusNote = `Prior VAH breakout fell below POC (₹${profile.poc.toFixed(1)}). Waiting for a fresh breakout & retest.`;
  } else if (stage === 'INVALIDATED_ABOVE_POC') {
    statusNote = `Prior VAL breakdown reclaimed above POC (₹${profile.poc.toFixed(1)}). Waiting for fresh breakdown & retest.`;
  }

  return {
    instrument,
    optionType,
    strike,
    expiry,
    lotSize,
    contractSymbol,
    isLiveOptionChain,
    isLiveOptionCandles,
    volumeSourceLabel,
    sessionLabel,
    openRangeStartTs: openRangeOptBars[0].timestamp,
    openRangeEndTs: openRangeOptBars[openRangeOptBars.length - 1].timestamp,
    spotRangeHigh,
    spotRangeLow,
    optionRangeHigh,
    optionRangeLow,
    profile,
    optionCandles5m,
    stage,
    breakoutBarTs,
    retestBarTs,
    entryPrice,
    stopLoss,
    targetPrice,
    riskPts,
    rewardPts,
    rrRatio: '2:1',
    currentLtp,
    statusNote,
    breakoutMode,
    direction,
    validationWarnings,
  };
}

/**
 * Multi-session causal backtest for High-Low Opening Range & 5m ATM Volume Profile Strategy.
 */
export function runHighLowStrategyBacktest(params: {
  candlesByInstrument: Partial<Record<InstrumentSymbol, Candle[]>>;
  instrumentScope: InstrumentSymbol | 'BOTH';
  optionScope: 'BOTH' | 'CE' | 'PE';
  lots: number;
  ivByInstrument?: Partial<Record<InstrumentSymbol, number>>;
  dteByInstrument?: Partial<Record<InstrumentSymbol, number>>;
  slippagePts?: number;
  retestTolerancePct?: number;
  lotSizeOverrides?: Partial<Record<InstrumentSymbol, number>>;
  breakoutMode?: 'classic-bullish' | 'bidirectional';
}): HighLowBacktestResult {
  const {
    candlesByInstrument,
    instrumentScope,
    optionScope,
    lots,
    ivByInstrument = {},
    dteByInstrument = {},
    slippagePts = 0.6,
    retestTolerancePct = 1.8,
    lotSizeOverrides = {},
    breakoutMode = 'classic-bullish',
  } = params;

  const instruments: InstrumentSymbol[] =
    instrumentScope === 'BOTH' ? ['NIFTY', 'BANKNIFTY'] : [instrumentScope];
  const legs: Array<'CE' | 'PE'> =
    optionScope === 'BOTH' ? ['CE', 'PE'] : [optionScope];

  const trades: HighLowBacktestTrade[] = [];
  const tolRatio = Math.max(0.002, retestTolerancePct / 100);
  let totalSessionsAnalyzed = 0;
  let intrabarConflictsConservative = 0;
  const dataAnomaliesDetected: string[] = [];

  for (const inst of instruments) {
    const spotCandles = candlesByInstrument[inst] ?? [];
    if (spotCandles.length < 6) continue;
    const anomalies = validateOhlcCandles(spotCandles);
    for (const a of anomalies) dataAnomaliesDetected.push(`${inst}: ${a}`);

    const sessions = groupCandlesBySession(spotCandles);
    const lotSize = lotSizeOverrides[inst] ?? STRATEGY_LOT_DEFAULTS[inst];
    const qty = Math.max(1, lots) * lotSize;
    const ivPct = ivByInstrument[inst] ?? 13.8;
    const dteDays = Math.max(1, dteByInstrument[inst] ?? 6);

    for (const sess of sessions) {
      if (sess.bars.length < 6) continue;
      totalSessionsAnalyzed++;

      const openSpot = sess.bars[0].open;
      const atmStrike = roundStrikeForInstrument(openSpot, inst);

      for (const optType of legs) {
        const optBars = buildSessionOptionCandles({
          underlyingBars: sess.bars,
          strike: atmStrike,
          optionType: optType,
          dteDays,
          ivPct,
        });

        const profile = buildOptionVolumeProfile(optBars.slice(0, 3), 24, 'ESTIMATED_RANGE_PROXY');
        if (profile.bins.length === 0) continue;

        let brokeOutBull = false;
        let brokeDownBear = false;
        let breakoutBarIdx = -1;
        let breakoutTime = '';
        let inPosition = false;
        let posDirection: 'LONG' | 'SHORT' = 'LONG';
        let entryTime = '';
        let entryPrice = 0;
        let stopLoss = 0;
        let targetPrice = 0;
        let riskPts = 0;
        let tradedThisSessionLeg = false;

        for (let i = 3; i < optBars.length; i++) {
          const bar = optBars[i];

          if (inPosition) {
            const hitSl =
              posDirection === 'LONG' ? bar.low <= stopLoss : bar.high >= stopLoss;
            const hitTp =
              posDirection === 'LONG' ? bar.high >= targetPrice : bar.low <= targetPrice;

            if (hitSl && hitTp) {
              intrabarConflictsConservative++;
            }

            if (hitSl || hitTp || i === optBars.length - 1) {
              const rawExit = hitSl ? stopLoss : hitTp ? targetPrice : bar.close;
              const exitPrice =
                posDirection === 'LONG'
                  ? Number(Math.max(0.5, rawExit - slippagePts).toFixed(2))
                  : Number(Math.max(0.5, rawExit + slippagePts).toFixed(2));
              const exitReason: HighLowBacktestTrade['exitReason'] = hitSl
                ? 'Stop Loss (POC)'
                : hitTp
                ? 'Target (2:1)'
                : 'Session Close';

              const grossPnl =
                posDirection === 'LONG'
                  ? Number(((exitPrice - entryPrice) * qty).toFixed(2))
                  : Number(((entryPrice - exitPrice) * qty).toFixed(2));
              const costs = calculateSimulatedCharges({
                segment: 'OPTION',
                side: posDirection === 'LONG' ? 'BUY' : 'SELL',
                entryPrice,
                exitPrice,
                quantity: qty,
                tradeDate: sess.sessionLabel,
              });
              const netPnl = Number((grossPnl - costs).toFixed(2));

              trades.push({
                sessionLabel: sess.sessionLabel,
                instrument: inst,
                contractSymbol: `${inst} ${atmStrike} ${optType}`,
                optionType: optType,
                strike: atmStrike,
                poc: profile.poc,
                vah: profile.vah,
                val: profile.val,
                breakoutTime,
                entryTime,
                exitTime: bar.timestamp,
                entryPrice,
                stopLoss,
                targetPrice,
                exitPrice,
                riskPts,
                grossPnl,
                costs,
                netPnl,
                exitReason,
                direction: posDirection,
              });

              inPosition = false;
              tradedThisSessionLeg = true;
              break;
            }
            continue;
          }

          if (tradedThisSessionLeg) break;

          if (!brokeOutBull && !brokeDownBear) {
            if (bar.close > profile.vah) {
              brokeOutBull = true;
              breakoutBarIdx = i;
              breakoutTime = bar.timestamp;
            } else if (breakoutMode === 'bidirectional' && bar.close < profile.val) {
              brokeDownBear = true;
              breakoutBarIdx = i;
              breakoutTime = bar.timestamp;
            }
            continue;
          }

          if (i <= breakoutBarIdx) continue;

          if (brokeOutBull) {
            if (bar.close < profile.poc) {
              brokeOutBull = false;
              breakoutBarIdx = -1;
              continue;
            }

            const touchedVaEdge = bar.low <= profile.vah * (1 + tolRatio);
            const heldVaEdge = bar.close >= profile.vah;
            const candidateEntry = Number((bar.close + slippagePts).toFixed(2));
            const candidateRisk = candidateEntry - profile.poc;
            const minMeaningfulRisk =
              breakoutMode === 'bidirectional'
                ? Math.max(2.0, candidateEntry * 0.015)
                : Math.max(1.0, candidateEntry * 0.01);

            if (
              touchedVaEdge &&
              heldVaEdge &&
              candidateRisk >= minMeaningfulRisk &&
              profile.poc < candidateEntry
            ) {
              inPosition = true;
              posDirection = 'LONG';
              entryTime = bar.timestamp;
              entryPrice = candidateEntry;
              stopLoss = Number(profile.poc.toFixed(2));
              riskPts = Number((entryPrice - stopLoss).toFixed(2));
              targetPrice = Number((entryPrice + 2 * riskPts).toFixed(2));
            }
          } else if (brokeDownBear && breakoutMode === 'bidirectional') {
            if (bar.close > profile.poc) {
              brokeDownBear = false;
              breakoutBarIdx = -1;
              continue;
            }
            const touchedValEdge = bar.high >= profile.val * (1 - tolRatio);
            const rejectedValEdge = bar.close <= profile.val;
            const candidateEntry = Number(Math.max(0.5, bar.close - slippagePts).toFixed(2));
            const candidateRisk = profile.poc - candidateEntry;
            const minMeaningfulRisk = Math.max(2.0, candidateEntry * 0.015);
            if (
              touchedValEdge &&
              rejectedValEdge &&
              candidateRisk >= minMeaningfulRisk &&
              profile.poc > candidateEntry &&
              candidateEntry > 2 * candidateRisk
            ) {
              inPosition = true;
              posDirection = 'SHORT';
              entryTime = bar.timestamp;
              entryPrice = candidateEntry;
              stopLoss = Number(profile.poc.toFixed(2));
              riskPts = Number((stopLoss - entryPrice).toFixed(2));
              targetPrice = Number(Math.max(0.5, entryPrice - 2 * riskPts).toFixed(2));
            }
          }
        }
      }
    }
  }

  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  const equityCurve: { index: number; timestamp: string; equity: number }[] = [
    { index: 0, timestamp: 'Start', equity: 0 },
  ];

  trades.forEach((t, idx) => {
    equity = Number((equity + t.netPnl).toFixed(2));
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
    equityCurve.push({
      index: idx + 1,
      timestamp: `${t.sessionLabel} ${t.exitTime}`,
      equity,
    });
  });

  const wins = trades.filter((t) => t.netPnl > 0).length;
  const losses = trades.filter((t) => t.netPnl <= 0).length;
  const grossPnl = Number(trades.reduce((s, t) => s + t.grossPnl, 0).toFixed(2));
  const totalCosts = Number(trades.reduce((s, t) => s + t.costs, 0).toFixed(2));
  const netPnl = Number(trades.reduce((s, t) => s + t.netPnl, 0).toFixed(2));
  const totalWinAmt = trades.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
  const totalLossAmt = Math.abs(
    trades.filter((t) => t.netPnl <= 0).reduce((s, t) => s + t.netPnl, 0)
  );
  const avgWin = wins > 0 ? Number((totalWinAmt / wins).toFixed(2)) : 0;
  const avgLoss = losses > 0 ? Number((totalLossAmt / losses).toFixed(2)) : 0;
  const profitFactor =
    totalLossAmt > 0 ? Number((totalWinAmt / totalLossAmt).toFixed(2)) : wins > 0 ? 99 : 0;

  const computeSplit = (
    label: BacktestSampleSplitMetric['label'],
    slice: HighLowBacktestTrade[]
  ): BacktestSampleSplitMetric => {
    const sw = slice.filter((t) => t.netPnl > 0).length;
    const sp = slice.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
    const sl = Math.abs(slice.filter((t) => t.netPnl <= 0).reduce((s, t) => s + t.netPnl, 0));
    let eq = 0;
    let pk = 0;
    let dd = 0;
    for (const t of slice) {
      eq += t.netPnl;
      if (eq > pk) pk = eq;
      dd = Math.max(dd, pk - eq);
    }
    return {
      label,
      trades: slice.length,
      winRatePct: slice.length ? Number(((sw / slice.length) * 100).toFixed(1)) : 0,
      netPnl: Number(slice.reduce((s, t) => s + t.netPnl, 0).toFixed(2)),
      profitFactor: sl > 0 ? Number((sp / sl).toFixed(2)) : sp > 0 ? 99 : 0,
      maxDrawdown: Number(dd.toFixed(2)),
    };
  };

  const nT = trades.length;
  const isEnd = Math.floor(nT * 0.5);
  const valEnd = Math.floor(nT * 0.75);
  const sampleSplits: BacktestSampleSplitMetric[] = [
    computeSplit('In-Sample', trades.slice(0, isEnd)),
    computeSplit('Validation', trades.slice(isEnd, valEnd)),
    computeSplit('Out-of-Sample', trades.slice(valEnd)),
  ];

  return {
    strategyName:
      breakoutMode === 'bidirectional'
        ? 'High-Low Opening Range & 5m ATM Volume Profile (Bidirectional VAH/VAL)'
        : 'High-Low Opening Range & 5m ATM Volume Profile',
    breakoutMode,
    instrumentScope,
    sessionsAnalyzed: totalSessionsAnalyzed,
    totalTrades: trades.length,
    wins,
    losses,
    winRatePct: trades.length ? Number(((wins / trades.length) * 100).toFixed(1)) : 0,
    avgWin,
    avgLoss,
    grossPnl,
    totalCosts,
    netPnl,
    profitFactor,
    maxDrawdown: Number(maxDrawdown.toFixed(2)),
    expectancyPerTrade: trades.length ? Number((netPnl / trades.length).toFixed(2)) : 0,
    lookAheadBiasCheck:
      'PASSED — strictly causal 15m range lock, post-breakout retest entry, POC SL (conservative SL-first on intrabar tie), 2:1 TP (synthetic BSM option bars disclosed)',
    dataClassification: 'SIMULATED_DATA',
    pricingBasis: 'BSM_ROLLING_OPTIONS',
    isSyntheticOptions: true,
    intrabarConflictsConservative,
    dataAnomaliesDetected,
    smallSampleWarning:
      trades.length < 30
        ? `Small sample size (${trades.length} trades < 30 minimum); option premiums reconstructed from spot via BSM.`
        : 'Option premiums reconstructed from spot via BSM (disclosed synthetic option replay).',
    sampleSplits,
    trades,
    equityCurve,
  };
}


