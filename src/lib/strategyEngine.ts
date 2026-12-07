import type {
  AngelFiveYearBacktestBundle,
  AtmOptionEvaluation,
  BacktestResult,
  BacktestSampleSplitMetric,
  BacktestTrade,
  Candle,
  ContractBucketBacktestRow,
  DataClassification,
  FiveYearBacktestTrade,
  FiveYearMultiContractBacktestReport,
  FuturesContract,
  IndividualStrategyId,
  IndividualStrategyRecommendation,
  InstrumentSymbol,
  OptionChainRow,
  StrategyComparisonRow,
  StrategySignal,
  StrategySpecification,
  Timeframe,
} from '../types/domain';
import {
  buildOptionVolumeProfile,
  calculateSimulatedCharges,
  computeAdx14,
  computeAtr14,
  computeBlackScholesGreeks,
  computeEmaSeries,
  computeHighLowOptionSetup,
  computeRsi14,
  computeSmartMoneyAndOrderFlow,
  computeVwap,
  getHistoricalNseLotSize,
  groupCandlesBySession,
  runHighLowStrategyBacktest,
  validateOhlcCandles,
} from './quantEngine';

export interface PrimaryStrategyDescriptor {
  id: IndividualStrategyId | 'high-low-opening-range';
  name: string;
  shortName: string;
  category: string;
  tier: 'V1_BASELINE' | 'CORE_V2';
  timeframes: Timeframe[];
  marketHypothesis: string;
  entryRules: string[];
  exitAndSlTpRules: string;
}

export const PRIMARY_EIGHT_STRATEGIES: PrimaryStrategyDescriptor[] = [
  {
    id: 'high-low-opening-range',
    name: 'High-Low Opening Range & Volume Profile',
    shortName: 'High-Low OR + VP',
    category: 'Opening Range & Option Volume Profile',
    tier: 'V1_BASELINE',
    timeframes: ['5m', '15m'],
    marketHypothesis:
      'Breaks above the 15-minute option Value Area High (VAH) with successful retest & hold above POC identify institutional accumulation for directional momentum.',
    entryRules: [
      'Capture first three completed 5-minute bars (09:15–09:30 IST) and compute POC / VAH / VAL.',
      'Trigger setup when a completed candle breaks above VAH (or below VAL in bidirectional mode).',
      'Enter ATM CE/PE only after retest & hold respecting Value Area + POC risk boundary.',
    ],
    exitAndSlTpRules: 'Stop at POC (or rolling VP invalidation); Fixed 2:1 R:R target; EOD session exit.',
  },
  {
    id: 'trend-following',
    name: 'Institutional Trend Following (EMA + ADX)',
    shortName: 'Trend Following',
    category: 'Systematic Trend Capture',
    tier: 'CORE_V2',
    timeframes: ['5m', '15m', '30m', '1h', '1d'],
    marketHypothesis:
      'When ADX(14) >= 20 and EMA(9) > EMA(21) >= EMA(50), directional continuation aligns with institutional order flow.',
    entryRules: [
      'Require ADX(14) >= 20.',
      'Bullish stack EMA(9) > EMA(21) >= EMA(50) & close > VWAP (or EMA21 when volume=0).',
      'Bearish stack inverted with RSI(14) in non-exhausted zone.',
    ],
    exitAndSlTpRules: 'Stop 1.3×ATR; Target 2.6×ATR; early exit on EMA(9)/EMA(21) reversal cross.',
  },
  {
    id: 'mean-reversion',
    name: 'Range Mean Reversion (Z-Score + RSI)',
    shortName: 'Mean Reversion',
    category: 'Statistical Mean Reversion',
    tier: 'CORE_V2',
    timeframes: ['5m', '15m', '30m', '1d'],
    marketHypothesis:
      'In range regimes (ADX <= 34), stretched 20-bar z-score excursions with RSI extremes revert toward rolling fair value.',
    entryRules: [
      'Pause when ADX(14) > 34 (strong trend kill-switch).',
      'Enter ATM CE on oversold z-score <= -1.15 & RSI <= 42; ATM PE on z-score >= +1.15 & RSI >= 58.',
    ],
    exitAndSlTpRules: 'Stop 1.3×ATR; Target 1.9×ATR / rolling 20-bar mean.',
  },
  {
    id: 'vwap-vp',
    name: 'VWAP & Volume Profile Acceptance',
    shortName: 'VWAP & VP',
    category: 'Auction Market Theory',
    tier: 'CORE_V2',
    timeframes: ['5m', '15m'],
    marketHypothesis:
      'Clean auction acceptance outside VAH/VAL aligned with session VWAP (or POC when exchange volume is 0) signals fair-value migration.',
    entryRules: [
      'Compute 24-bar Volume Profile VAH, VAL, POC and session-reset VWAP.',
      'Enter ATM CE when close > VAH & close > VWAP (or POC); ATM PE when close < VAL & close < VWAP (or POC).',
    ],
    exitAndSlTpRules: 'Stop 1.2×ATR / POC; Target 2.4×ATR (2:1 R:R).',
  },
  {
    id: 'liquidity-smc',
    name: 'Liquidity Sweep + BOS/CHoCH + FVG Combined',
    shortName: 'Liquidity & SMC',
    category: 'Smart Money & Market Microstructure',
    tier: 'CORE_V2',
    timeframes: ['5m', '15m', '1h', '1d'],
    marketHypothesis:
      'Completed stop-sweeps followed by confirmed BOS/CHoCH and unfilled FVG imbalances mark institutional repricing.',
    entryRules: [
      'Detect completed BSL/SSL sweep reclaim or confirmed BOS/CHoCH close.',
      'Select ATM CE/PE aligned with reclaimed microstructure.',
    ],
    exitAndSlTpRules: 'Stop 1.15×ATR beyond sweep extreme; Target 2.4×ATR.',
  },
  {
    id: 'options-vol',
    name: 'Options Volatility Skew & Greeks Edge',
    shortName: 'Options Vol & Greeks',
    category: 'Derivatives Volatility & Greeks',
    tier: 'CORE_V2',
    timeframes: ['5m', '15m', '30m'],
    marketHypothesis:
      'Trades ATM CE/PE only when directional EMA/ADX edge pairs with non-excessive IV (<24%) and acceptable L1 bid-ask spread.',
    entryRules: [
      'Require EMA(9)/EMA(21) trend alignment, ADX >= 17, RSI non-exhausted.',
      'Gate on ATM option IV < 24% and bid-ask spread <= 2.5%.',
    ],
    exitAndSlTpRules: 'Stop 1.25×ATR; Target 2.5×ATR.',
  },
  {
    id: 'quant-stat',
    name: 'Quant Statistical Rolling Z-Momentum',
    shortName: 'Quant Stat',
    category: 'Quantitative Statistical',
    tier: 'CORE_V2',
    timeframes: ['5m', '15m', '1h', '1d'],
    marketHypothesis:
      '10-bar log return standardized by 20-bar realized volatility isolates high signal-to-noise directional drift.',
    entryRules: [
      'Require |Vol-Adj t-stat| >= 1.15 with rolling z-score in non-exhausted band [0.35, 2.35].',
    ],
    exitAndSlTpRules: 'Stop 1.35×ATR; Target 2.6×ATR.',
  },
  {
    id: 'hybrid-inst',
    name: 'Hybrid Institutional Meta-Strategy',
    shortName: 'Hybrid Institutional',
    category: 'Multi-Regime Ensemble Router',
    tier: 'CORE_V2',
    timeframes: ['5m', '15m', '30m', '1d'],
    marketHypothesis:
      'Combines causal Trend, SMC Confluence, and Mean-Reversion sub-models, requiring >= 2 aligned votes without high-severity conflict.',
    entryRules: [
      'Classify regime causally (TREND / HIGH_VOL / RANGE).',
      'Require >= 2 aligned bullish or bearish sub-model votes.',
    ],
    exitAndSlTpRules: 'Stop 1.25×ATR; Target 2.5×ATR.',
  },
];

export const INDIVIDUAL_STRATEGY_SPECS: StrategySpecification[] = [
  {
    id: 'orb',
    name: 'Opening Range Breakout (ORB Institutional)',
    category: 'Intraday Momentum & Session Structure',
    tier: 'CORE_V2',
    strategyVersion: 'v2.0-core',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Institutional order flow clearing the first 15m opening range with closing acceptance sustains directional expansion when volatility expands.',
    eligibleRegimes: ['OPEN_EXPANSION', 'TREND'],
    timeframes: ['5m', '15m'],
    entryRules: [
      'Lock 15m Opening Range (first 3 × 5m bars) high/low.',
      'Enter ATM CE on completed close > OR High + 0.15×ATR (ATM PE on close < OR Low - 0.15×ATR).',
      'Require ADX(14) >= 18 and ATM spread <= 2.5%.',
    ],
    exitAndSlTpRules: 'Stop at OR midpoint (Delta-scaled option SL); Target at 2.0×Risk; EOD session close.',
    positionSizingModel: 'Volatility-capped 1–2 lots per ₹25,000 max daily paper risk.',
    riskLimits: 'Max 2 ORB attempts per session; blocked if ATM bid-ask spread > 2.5%.',
    dataRequirements: 'Completed 5m or 15m OHLC candles + ATM CE/PE option chain.',
    failureModes: ['Opening whip-saw false breakouts on event days', 'Wide spreads at 09:15–09:20 open'],
  },
  {
    id: 'trend-following',
    name: 'Institutional Trend Following (EMA + ADX)',
    category: 'Systematic Trend Capture',
    tier: 'CORE_V2',
    strategyVersion: 'v2.0-core',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'When ADX(14) > 22 and EMA(9) > EMA(21) > EMA(50), pullbacks toward EMA(21) offer asymmetric continuation via ATM CE/PE.',
    eligibleRegimes: ['TREND'],
    timeframes: ['5m', '15m', '30m', '1h', '1d'],
    entryRules: [
      'Regime filter: ADX(14) >= 22.',
      'Bullish stack EMA(9) > EMA(21) > EMA(50) & close > VWAP (inverted for Bearish).',
      'Select ATM CE (Bullish) or ATM PE (Bearish) after verifying Greeks & theta burn.',
    ],
    exitAndSlTpRules: 'Stop 1.3×ATR; Target 2.3×ATR; early exit on EMA(9)/EMA(21) cross.',
    positionSizingModel: 'ATR-normalized unit risk capped by maxOpenLots.',
    riskLimits: 'Disabled during sideways ADX < 18 regimes.',
    dataRequirements: 'At least 55 historical completed OHLC bars + ATM option chain.',
    failureModes: ['Mean-reverting sideways days causing EMA whipsaws'],
  },
  {
    id: 'mean-reversion',
    name: 'Range Mean Reversion (Z-Score + RSI)',
    category: 'Statistical Mean Reversion',
    tier: 'CORE_V2',
    strategyVersion: 'v2.0-core',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'In low-ADX range environments, extreme 20-bar z-score excursions (>±1.45σ) with RSI divergence revert toward rolling mean.',
    eligibleRegimes: ['RANGE'],
    timeframes: ['5m', '15m', '30m', '1d'],
    entryRules: [
      'Regime gate: ADX(14) <= 34 (avoids runaway parabolic trends).',
      'ATM CE when 20-bar z-score <= -1.20 & RSI(14) <= 40, or spot <= EMA(21) - 1.35×ATR & RSI <= 38.',
      'ATM PE when 20-bar z-score >= +1.20 & RSI(14) >= 60, or spot >= EMA(21) + 1.35×ATR & RSI >= 62.',
    ],
    exitAndSlTpRules: 'Stop at 1.3×ATR beyond extreme; Target at 20-bar mean / 1.9×ATR.',
    positionSizingModel: 'Half-size in transition regimes; max 2 lots.',
    riskLimits: 'Hard kill-switch if ADX breaks > 34 (strong trend ignition).',
    dataRequirements: 'At least 30 completed OHLC bars + ATM option chain.',
    failureModes: ['Breakout days where range snaps into sustained trend'],
  },
  {
    id: 'vwap-vp',
    name: 'VWAP & Volume Profile Acceptance',
    category: 'Auction Market Theory',
    tier: 'CORE_V2',
    strategyVersion: 'v2.0-core',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Reclaims of Value Area edges and Point of Control anchored with VWAP reflect institutional acceptance and fair-value migration.',
    eligibleRegimes: ['TREND', 'RANGE'],
    timeframes: ['5m', '15m'],
    entryRules: [
      'Build 24-bin Volume Profile over rolling 24 bars (uses real volume or explicit range proxy).',
      'ATM CE on close > VAH & close > VWAP.',
      'ATM PE on close < VAL & close < VWAP.',
    ],
    exitAndSlTpRules: 'Stop at POC (or 1.25×ATR fallback); Fixed 2.0×R target.',
    positionSizingModel: 'POC-distance risk sizing with cost-viability floor.',
    riskLimits: 'Flags proxy volume whenever exchange bar volume == 0.',
    dataRequirements: 'Intraday OHLC bars + ATM option chain.',
    failureModes: ['Spot index bars carrying 0 exchange volume degrade VP precision to range-weighted proxy'],
  },
  {
    id: 'liquidity-smc',
    name: 'Liquidity Sweep + BOS/CHoCH + FVG Combined',
    category: 'Smart Money & Market Microstructure',
    tier: 'CORE_V2',
    strategyVersion: 'v2.0-core',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Buy-side/sell-side stop sweeps followed by Break of Structure / Change of Character and unfilled FVG mark institutional reversal points.',
    eligibleRegimes: ['TREND', 'HIGH_VOL'],
    timeframes: ['5m', '15m', '1h', '1d'],
    entryRules: [
      'Detect completed SSL/BSL pivot sweep with close-back reclaim.',
      'Require causal BOS or CHoCH close confirmation.',
      'Select ATM CE/PE aligned with reclaimed structure & unfilled FVG.',
    ],
    exitAndSlTpRules: 'Stop beyond swept wick extreme + 0.2×ATR; Target 2.2×Risk.',
    positionSizingModel: 'Risk-normalized lot sizing capped by maxOpenLots.',
    riskLimits: 'Blocked on unconfirmed forming candles or wide ATM spread > 2.5%.',
    dataRequirements: 'At least 45 completed OHLC bars + ATM option chain.',
    failureModes: ['High-impact news spikes piercing sweeps without structural follow-through'],
  },
  {
    id: 'options-vol',
    name: 'Options Volatility Skew & Greeks Edge',
    category: 'Derivatives Volatility & Greeks',
    tier: 'CORE_V2',
    strategyVersion: 'v2.0-core',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Directional momentum trades on ATM CE/PE execute only when IV skew, Gamma/ATR convexity, bid-ask spread, and theta burn are favorable.',
    eligibleRegimes: ['TREND', 'HIGH_VOL'],
    timeframes: ['5m', '15m', '30m'],
    entryRules: [
      'Evaluate ATM CE/PE Greeks (Delta 0.35–0.65, Bid-Ask spread <= 2.5%).',
      'Filter directional trend when IV Skew aligns (moderate IV < 24%).',
      'Verify daily Theta burn <= 8% of option premium on non-expiry sessions.',
    ],
    exitAndSlTpRules: 'Option premium stop at 1.1×Delta-scaled ATR; Target at 2.0×Risk.',
    positionSizingModel: 'Premium-at-risk sizing (max loss <= 40% of daily paper risk budget).',
    riskLimits: 'Blocked when option chain is stale, missing, or bid-ask spread > 2.5%.',
    dataRequirements: 'Live or active NSE ATM option chain + Greeks + spot OHLC.',
    failureModes: ['Post-event IV crush reducing option price despite spot holding flat'],
  },
  {
    id: 'quant-stat',
    name: 'Quant Statistical Rolling Z-Momentum',
    category: 'Quantitative Statistical',
    tier: 'CORE_V2',
    strategyVersion: 'v2.0-core',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Volatility-adjusted return momentum (return/realized-vol ratio > threshold) captures persistent statistical drift.',
    eligibleRegimes: ['TREND', 'HIGH_VOL'],
    timeframes: ['5m', '15m', '1h', '1d'],
    entryRules: [
      'Compute 10-bar log return standardized by 20-bar realized volatility.',
      'ATM CE when Vol-Adj Momentum >= +1.25 and rolling z-score in [0.4, 2.3].',
      'ATM PE when Vol-Adj Momentum <= -1.25 and rolling z-score in [-2.3, -0.4].',
    ],
    exitAndSlTpRules: 'Dynamic 1.4×ATR stop; 2.2×ATR target; time-stop on regime flip.',
    positionSizingModel: 'Half-Kelly capped variance scaling.',
    riskLimits: 'Requires >= 35 bars for stable covariance estimate.',
    dataRequirements: 'Minimum 35 historical bars + ATM option chain.',
    failureModes: ['Sudden volatility regime jumps invalidating prior 20-bar realized vol'],
  },
  {
    id: 'hybrid-inst',
    name: 'Hybrid Institutional Meta-Strategy',
    category: 'Multi-Regime Ensemble Router',
    tier: 'CORE_V2',
    strategyVersion: 'v2.0-core',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Dynamically selects Trend/ORB/SMC models in expansion regimes and Mean-Reversion/VP in balanced regimes while vetoing conflicts.',
    eligibleRegimes: ['TREND', 'RANGE', 'HIGH_VOL', 'OPEN_EXPANSION'],
    timeframes: ['5m', '15m', '30m', '1d'],
    entryRules: [
      'Classify regime strictly causally (TREND, HIGH_VOL, or RANGE).',
      'Require >= 2 sub-models in agreement AND zero high-severity conflict from SMC/OrderFlow.',
      'Validate ATM CE/PE option spread and theta burn before contract selection.',
    ],
    exitAndSlTpRules: 'Regime-adaptive 1.3×ATR stop, minimum 2.0×R target.',
    positionSizingModel: 'Regime-scaled fractional risk (0.5× in HIGH_VOL, 1.0× in TREND).',
    riskLimits: 'Vetoed automatically if critical data audit fails or ATM spread > 2.5%.',
    dataRequirements: 'Spot/Futures OHLC + ATM Option Chain Greeks.',
    failureModes: ['Regime lag across sudden macro announcements'],
  },
  {
    id: 'supply-demand',
    name: 'Supply & Demand Zone Analysis',
    category: 'SMC, Supply/Demand & Structure',
    tier: 'ADDITIONAL',
    strategyVersion: 'v2.0-additional',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Unmitigated institutional origin bases preceding sharp displacement (>1.3×ATR) act as high-probability reaction zones on first retest.',
    eligibleRegimes: ['TREND', 'RANGE', 'HIGH_VOL'],
    timeframes: ['5m', '15m', '30m', '1h', '1d'],
    entryRules: [
      'Detect active Supply/Demand zones from completed bars preceding >= 1.3×ATR impulse.',
      'Enter ATM CE when spot tests/reclaims active Demand zone with bullish close.',
      'Enter ATM PE when spot rejects from active Supply zone with bearish close.',
    ],
    exitAndSlTpRules: 'Stop beyond proximal/distal zone edge + 0.2×ATR; Target 2.1×Risk.',
    positionSizingModel: 'Zone-width risk sizing capped at maxOpenLots.',
    riskLimits: 'Avoid mitigated (tested >= 2 times) zones; validate ATM spread & Greeks.',
    dataRequirements: 'Completed OHLC bars + ATM CE/PE option chain.',
    failureModes: ['Macro trend exhaustion slicing cleanly through prior demand/supply shelves'],
  },
  {
    id: 'liquidity-sweep',
    name: 'Liquidity Sweep Analysis (BSL / SSL)',
    category: 'SMC & Liquidity Engineering',
    tier: 'ADDITIONAL',
    strategyVersion: 'v2.0-additional',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Wick intrusions beyond prior swing highs (BSL) or swing lows (SSL) followed by immediate close-back rejection trap retail stops.',
    eligibleRegimes: ['RANGE', 'HIGH_VOL', 'OPEN_EXPANSION'],
    timeframes: ['5m', '15m', '30m', '1d'],
    entryRules: [
      'Identify recent swing high (BSL) and swing low (SSL) over rolling window.',
      'ATM CE when SSL low is swept by wick and bar closes firmly above swept low.',
      'ATM PE when BSL high is swept by wick and bar closes firmly below swept high.',
    ],
    exitAndSlTpRules: 'Stop beyond sweep wick extreme + 0.15×ATR; Target 2.0×Risk.',
    positionSizingModel: 'Tight wick-risk normalized ATM CE/PE lots.',
    riskLimits: 'Blocked if bar closes outside swept extreme (true breakout, not sweep).',
    dataRequirements: 'Completed OHLC candles + ATM CE/PE option chain.',
    failureModes: ['Strong news-driven trend breakouts extending straight through stops'],
  },
  {
    id: 'fvg-imbalance',
    name: 'Fair Value Gap (FVG) Imbalance',
    category: 'SMC Imbalance & Repricing',
    tier: 'ADDITIONAL',
    strategyVersion: 'v2.0-additional',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      '3-candle displacement imbalances leave unfulfilled institutional resting orders; retracements into unfilled FVGs resume trend.',
    eligibleRegimes: ['TREND', 'HIGH_VOL'],
    timeframes: ['5m', '15m', '1h', '1d'],
    entryRules: [
      'Map unfilled Bullish FVGs (bar[i-2].high < bar[i].low) and Bearish FVGs (bar[i-2].low > bar[i].high).',
      'ATM CE when spot dips near/inside unfilled Bullish FVG and closes above FVG midpoint.',
      'ATM PE when spot rallies into unfilled Bearish FVG and rejects below midpoint.',
    ],
    exitAndSlTpRules: 'Stop beyond distal edge of FVG; Target 2.2×Risk.',
    positionSizingModel: 'Imbalance-width normalized ATM option lots.',
    riskLimits: 'Ignores filled (>75% mitigated) FVGs; checks ATM spread <= 2.5%.',
    dataRequirements: 'Completed OHLC candles + ATM CE/PE option chain.',
    failureModes: ['Inverse FVG flips during sharp intraday reversals'],
  },
  {
    id: 'order-flow',
    name: 'Order Flow Delta & OI Pressure',
    category: 'Order Flow & Derivatives Positioning',
    tier: 'ADDITIONAL',
    strategyVersion: 'v2.0-additional',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Combining Close-Location-Value buying/selling delta pressure with futures OI buildup and ATM option OIΔ reveals aggressive positioning.',
    eligibleRegimes: ['TREND', 'OPEN_EXPANSION', 'HIGH_VOL'],
    timeframes: ['5m', '15m', '30m'],
    entryRules: [
      'Compute rolling 20-bar CLV candle delta pressure (-100% to +100%).',
      'Require dominant buyer/seller imbalance (|deltaPressure| >= 18%) aligned with futures buildup & PCR/OIΔ.',
      'Select ATM CE on net buying + put-writing support, or ATM PE on net selling + call-writing resistance.',
    ],
    exitAndSlTpRules: 'Stop 1.25×ATR; Target 2.0×Risk; exit if CLV flow flips negative.',
    positionSizingModel: 'Flow-conviction lot sizing capped by portfolio risk.',
    riskLimits: 'Explicitly discloses L2 order-book unavailability when broker depth is absent.',
    dataRequirements: 'OHLCV bars + Futures buildup + ATM Option Chain OIΔ.',
    failureModes: ['Low-volume afternoon chop producing noisy CLV oscillations'],
  },
  {
    id: 'liquidity-reversal',
    name: 'Liquidity Reversal Model',
    category: 'SMC & Reversal Execution',
    tier: 'ADDITIONAL',
    strategyVersion: 'v2.0-additional',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Confirmed stop-hunt sweeps that trigger an opposite-direction minor Market Structure Shift (CHoCH) produce high R:R option swings.',
    eligibleRegimes: ['RANGE', 'HIGH_VOL', 'OPEN_EXPANSION'],
    timeframes: ['5m', '15m', '1h', '1d'],
    entryRules: [
      'Require active SSL/BSL reclaimed sweep AND displacement magnitude >= 0.45×ATR.',
      'Confirm directional alignment with recent structure break or MACD turn.',
      'Execute ATM CE (bullish sweep reversal) or ATM PE (bearish sweep reversal).',
    ],
    exitAndSlTpRules: 'Stop behind reversal sweep tail; Target 2.3×Risk.',
    positionSizingModel: 'Risk-parity ATM option sizing.',
    riskLimits: 'Rejects weak reversals lacking displacement confirmation.',
    dataRequirements: 'Completed OHLC candles + ATM CE/PE option chain.',
    failureModes: ['V-shaped reversals stalling at opposite higher-timeframe liquidity pool'],
  },
  {
    id: 'liquidity-reaction',
    name: 'Liquidity Reaction Model',
    category: 'Auction Reaction & Microstructure',
    tier: 'ADDITIONAL',
    strategyVersion: 'v2.0-additional',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Classifies price behavior at prior highs/lows into STRONG_REJECTION, ABSORPTION_REVERSAL, or ACCEPTANCE_CONTINUATION before picking ATM CE/PE.',
    eligibleRegimes: ['TREND', 'RANGE', 'HIGH_VOL'],
    timeframes: ['5m', '15m', '30m', '1d'],
    entryRules: [
      'Measure wick-to-body ratio, close acceptance vs prior extreme, and structural level proximity.',
      'Trigger ATM CE/PE when state enters STRONG_REJECTION, ABSORPTION_REVERSAL, or ACCEPTANCE_CONTINUATION with clear bias.',
      'Filter ATM option contract for Delta >= 0.40 and spread <= 2.5%.',
    ],
    exitAndSlTpRules: 'Stop at invalidation of reaction candle high/low; Target 2.0×Risk.',
    positionSizingModel: 'Reaction-score scaled ATM option lots.',
    riskLimits: 'Remains WAIT during NEUTRAL_RANGE equilibrium.',
    dataRequirements: 'Completed OHLC bars + ATM option chain.',
    failureModes: ['Indecisive doji clusters at range midpoint'],
  },
  {
    id: 'amd-power3',
    name: 'Accumulation–Manipulation–Distribution (AMD / Power of 3)',
    category: 'Institutional Session Cycle',
    tier: 'ADDITIONAL',
    strategyVersion: 'v2.0-additional',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Tight Accumulation compression is frequently followed by a Judas false breakout (Manipulation) sweeping trapped traders before real Distribution.',
    eligibleRegimes: ['OPEN_EXPANSION', 'RANGE', 'TREND'],
    timeframes: ['5m', '15m', '30m', '1d'],
    entryRules: [
      'Detect tight accumulation box across early/prior window bars.',
      'Identify Judas false-sweep outside accumulation range or clean Distribution expansion.',
      'Enter ATM CE (Bullish Distribution/Spring) or ATM PE (Bearish Distribution/Upthrust).',
    ],
    exitAndSlTpRules: 'Stop beyond Judas manipulation wick or box midpoint; Target 2.2×Risk.',
    positionSizingModel: 'Fixed risk per trade; max 2 lots.',
    riskLimits: 'Waits in Consolidation when accumulation box width exceeds trend threshold.',
    dataRequirements: 'Completed OHLC candles + ATM CE/PE option chain.',
    failureModes: ['True trend day breaking cleanly without Manipulation pullback'],
  },
  {
    id: 'macd-momentum',
    name: 'MACD (12, 26, 9) Crossover & Momentum',
    category: 'Technical Momentum',
    tier: 'ADDITIONAL',
    strategyVersion: 'v2.0-additional',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Positive MACD(12,26,9) histogram acceleration aligned with Signal crossover captures intermediate directional legs on ATM options.',
    eligibleRegimes: ['TREND', 'HIGH_VOL'],
    timeframes: ['5m', '15m', '30m', '1h', '1d'],
    entryRules: [
      'Compute EMA(12) - EMA(26) MACD line and 9-period Signal line strictly causally.',
      'ATM CE on BULLISH_CROSS or BULLISH_MOMENTUM with RSI < 74 (non-exhausted).',
      'ATM PE on BEARISH_CROSS or BEARISH_MOMENTUM with RSI > 26.',
    ],
    exitAndSlTpRules: 'Stop 1.35×ATR; Target 2.2×ATR; early exit on opposite MACD histogram flip.',
    positionSizingModel: 'ATR risk-normalized ATM option lots.',
    riskLimits: 'Requires >= 35 completed bars so EMA(26)+Signal(9) settle cleanly.',
    dataRequirements: 'Minimum 35 completed OHLC bars + ATM option chain.',
    failureModes: ['Choppy flat markets producing repeated signal-line whipsaws'],
  },
  {
    id: 'fibonacci-golden-pocket',
    name: 'Fibonacci Golden Pocket (61.8%–78.6%) & Extensions',
    category: 'Technical Harmonic Retracement',
    tier: 'ADDITIONAL',
    strategyVersion: 'v2.0-additional',
    implementationStatus: 'IMPLEMENTED',
    marketHypothesis:
      'Deep pullbacks into the 61.8%–78.6% Fibonacci Golden Pocket of a primary swing offer tight invalidation and high asymmetric payoffs.',
    eligibleRegimes: ['TREND', 'RANGE'],
    timeframes: ['5m', '15m', '30m', '1h', '1d'],
    entryRules: [
      'Anchor Swing High and Swing Low causally across prior 45 completed bars.',
      'Enter ATM CE in UPSWING inside Golden Pocket (0.618–0.786) or 0.382 bounce with bullish close.',
      'Enter ATM PE in DOWNSWING inside Golden Pocket (0.618–0.786) with bearish close.',
    ],
    exitAndSlTpRules: 'Stop beyond 0.886 / 100% swing origin; Target toward -0.272 extension (min 2:1 R:R).',
    positionSizingModel: 'Pocket-stop normalized ATM option lots.',
    riskLimits: 'Blocked if swing amplitude < 0.8×ATR (flat range).',
    dataRequirements: 'At least 30 completed OHLC bars + ATM option chain.',
    failureModes: ['Macro impulse reversing 100%+ through prior swing origin'],
  },
];

function classifyRegime(candles: Candle[]): 'TREND' | 'RANGE' | 'HIGH_VOL' | 'OPEN_EXPANSION' {
  if (candles.length < 20) return 'RANGE';
  const adx = computeAdx14(candles, 14);
  const atr = computeAtr14(candles, 14);
  const lastClose = candles[candles.length - 1].close || 1;
  const atrPct = (atr / lastClose) * 100;
  if (atrPct > 0.55) return 'HIGH_VOL';
  if (adx >= 23) return 'TREND';
  return 'RANGE';
}

function buildAtmOptionEvaluation(params: {
  instrument: InstrumentSymbol;
  atmRow: OptionChainRow | undefined;
  atmStrike: number;
  bias: 'LONG' | 'SHORT' | 'WAIT';
  atr: number;
  lastClose: number;
  isLiveOptions: boolean;
  expiry: string;
  dte: number;
}): AtmOptionEvaluation | null {
  const { atmRow, atmStrike, bias, atr, lastClose, isLiveOptions, expiry, dte } = params;
  if (!atmRow) return null;

  const ce = atmRow.ce;
  const pe = atmRow.pe;
  const atmStraddlePremium = Number((ce.ltp + pe.ltp).toFixed(2));
  const avgIv = (ce.iv + pe.iv) / 2 || 13.8;
  const expectedMovePts = Number(
    (lastClose * (avgIv / 100) * Math.sqrt(Math.max(1, dte) / 365)).toFixed(1)
  );
  const ivSkewPct = Number((pe.iv - ce.iv).toFixed(2));

  const selectedLeg = bias === 'LONG' ? ce : bias === 'SHORT' ? pe : null;
  const selectedDelta = selectedLeg ? selectedLeg.delta : null;
  const selectedGamma = selectedLeg ? selectedLeg.gamma : null;
  const dailyThetaPct =
    selectedLeg && selectedLeg.ltp > 0
      ? Number(((Math.abs(selectedLeg.theta) / selectedLeg.ltp) * 100).toFixed(2))
      : null;
  const spreadCandidates = [ce.spreadPct, pe.spreadPct].filter(
    (s): s is number => s !== null && Number.isFinite(s)
  );
  const spreadPct = selectedLeg
    ? selectedLeg.spreadPct
    : spreadCandidates.length
    ? Math.max(...spreadCandidates)
    : null;
  const selectedOiChange = selectedLeg ? selectedLeg.oiChange : null;

  const warnings: string[] = [];
  if (!isLiveOptions) {
    warnings.push('ATM option chain uses spot-anchored BSM/snapshot pricing (non-live broker ticks).');
  }
  if (spreadPct === null) {
    warnings.push('ATM option L1 bid-ask spread unavailable; manual DOM liquidity verification required.');
  } else if (spreadPct > 2.5) {
    warnings.push(`Wide ATM spread (${spreadPct.toFixed(2)}% > 2.5% limit).`);
  }
  if (dailyThetaPct !== null && dailyThetaPct > 10 && dte <= 2) {
    warnings.push(`Elevated expiry-week theta burn (${dailyThetaPct}%/day on DTE ${dte}).`);
  }
  const gammaAtrBoost = selectedGamma ? selectedGamma * atr : 0;

  let selectionReason = `ATM Strike ${atmStrike} evaluated: CE ₹${ce.ltp.toFixed(1)} (IV ${ce.iv.toFixed(1)}%, Δ ${ce.delta.toFixed(2)}) vs PE ₹${pe.ltp.toFixed(1)} (IV ${pe.iv.toFixed(1)}%, Δ ${pe.delta.toFixed(2)}). Straddle ₹${atmStraddlePremium.toFixed(1)} implies ±${expectedMovePts} pts.`;
  if (bias === 'LONG') {
    const oiStr = ce.oiChange !== null ? ce.oiChange.toLocaleString('en-IN') : 'N/A';
    const sprStr = ce.spreadPct !== null ? `${ce.spreadPct.toFixed(2)}%` : 'N/A';
    selectionReason = `Selected ATM ${atmStrike} CE (₹${ce.ltp.toFixed(1)}, Δ ${ce.delta.toFixed(2)}, Γ·ATR +${gammaAtrBoost.toFixed(3)}, OIΔ ${oiStr}, Spread ${sprStr}) based on Bullish ATM option fit.`;
  } else if (bias === 'SHORT') {
    const oiStr = pe.oiChange !== null ? pe.oiChange.toLocaleString('en-IN') : 'N/A';
    const sprStr = pe.spreadPct !== null ? `${pe.spreadPct.toFixed(2)}%` : 'N/A';
    selectionReason = `Selected ATM ${atmStrike} PE (₹${pe.ltp.toFixed(1)}, Δ ${pe.delta.toFixed(2)}, Γ·ATR +${gammaAtrBoost.toFixed(3)}, OIΔ ${oiStr}, Spread ${sprStr}) based on Bearish ATM option fit.`;
  }

  return {
    atmStrike,
    expiry,
    dte,
    ceLtp: ce.ltp,
    peLtp: pe.ltp,
    ceIv: ce.iv,
    peIv: pe.iv,
    ivSkewPct,
    selectedDelta,
    selectedGamma,
    dailyThetaPct,
    spreadPct,
    atmStraddlePremium,
    expectedMovePts,
    selectedOiChange,
    selectionReason,
    warnings,
  };
}

export function evaluateIndividualStrategySignal(params: {
  strategyId: IndividualStrategyId;
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  candles: Candle[];
  optionChain: OptionChainRow[];
  isLiveOptions: boolean;
  frontFuture?: FuturesContract;
  expiryLabel?: string;
  dte?: number;
}): StrategySignal {
  const {
    strategyId,
    instrument,
    timeframe,
    candles: rawCandles,
    optionChain,
    isLiveOptions,
    frontFuture,
    expiryLabel,
    dte = 6,
  } = params;
  const spec =
    INDIVIDUAL_STRATEGY_SPECS.find((s) => s.id === strategyId) ?? INDIVIDUAL_STRATEGY_SPECS[0];
  // Strictly evaluate completed bars when > 5 bars exist
  const candles = rawCandles.length > 5 ? rawCandles.slice(0, -1) : rawCandles;
  const regime = classifyRegime(candles);
  const closes = candles.map((c) => c.close);
  const lastClose = closes[closes.length - 1] ?? 0;
  const lastBar = candles[candles.length - 1];
  const atr = Math.max(computeAtr14(candles, 14), lastClose * 0.0015 || 15);
  const adx = computeAdx14(candles, 14);
  const rsi = computeRsi14(closes, 14);
  const ema9 = computeEmaSeries(closes, 9).at(-1) ?? lastClose;
  const ema21 = computeEmaSeries(closes, 21).at(-1) ?? lastClose;
  const ema50 = computeEmaSeries(closes, 50).at(-1) ?? lastClose;
  const vwap = computeVwap(candles);
  const smc = computeSmartMoneyAndOrderFlow({
    candles,
    frontFuture,
    optionChain,
    excludeFormingBar: false,
  });

  const step = instrument === 'NIFTY' ? 50 : 100;
  const atmRow =
    optionChain.find((r) => r.isAtm) ??
    optionChain[Math.floor(optionChain.length / 2)];
  const atmStrike = atmRow?.strike ?? Math.round(lastClose / step) * step;
  const resolvedExpiry = expiryLabel || atmRow?.ce.expiry || 'Current Expiry';

  if (candles.length < 25 || !lastBar) {
    return {
      strategyId,
      strategyName: spec.name,
      tier: spec.tier,
      strategyVersion: spec.strategyVersion,
      implementationStatus: spec.implementationStatus,
      instrument,
      timeframe,
      regime,
      bias: 'WAIT',
      recommendedContract: `${instrument} ${atmStrike} CE/PE`,
      segment: 'OPTION',
      optionType: 'NONE',
      strike: atmStrike,
      confidenceScore: 0,
      scoreLabel: 'Rule-Fit Score (Uncalibrated, 0–100)',
      entryPrice: null,
      stopLoss: null,
      targetPrice: null,
      rewardToRisk: null,
      atmAnalysis: buildAtmOptionEvaluation({
        instrument,
        atmRow,
        atmStrike,
        bias: 'WAIT',
        atr,
        lastClose,
        isLiveOptions,
        expiry: resolvedExpiry,
        dte,
      }),
      rationale: ['Insufficient completed historical bars (< 25).'],
      blockedReason: 'Insufficient completed candles',
    };
  }

  const win20 = closes.slice(-20);
  const mean20 = win20.reduce((s, v) => s + v, 0) / win20.length;
  const std20 = Math.max(
    1,
    Math.sqrt(win20.reduce((s, v) => s + Math.pow(v - mean20, 2), 0) / win20.length)
  );
  const zScore = (lastClose - mean20) / std20;

  const ruleEval = evaluateStrategyRuleAtBar({
    strategyId,
    timeframe,
    hist: candles,
    closes,
    bar: lastBar,
    atr,
    adx,
    rsi,
    ema9,
    ema21,
    ema50,
    vwap,
    regime,
    zScore,
    smc,
  });

  let bias: StrategySignal['bias'] = ruleEval.signalDir ?? 'WAIT';
  let confidenceScore = ruleEval.confidenceScore;
  const rationale: string[] = [...ruleEval.rationale];
  let blockedReason: string | null = ruleEval.blockedReason;

  // Live ATM option chain validation layer for options-vol
  if (strategyId === 'options-vol') {
    if (!atmRow) {
      bias = 'WAIT';
      blockedReason = 'Option chain rows unavailable.';
    } else if (bias === 'LONG') {
      const ivSkew = atmRow.pe.iv - atmRow.ce.iv;
      if (atmRow.ce.spreadPct !== null && atmRow.ce.spreadPct > 2.5) {
        bias = 'WAIT';
        blockedReason = `ATM CE spread (${atmRow.ce.spreadPct.toFixed(2)}%) exceeds 2.5% limit.`;
      } else if (atmRow.ce.iv >= 24) {
        bias = 'WAIT';
        rationale.push(`ATM CE IV (${atmRow.ce.iv.toFixed(1)}%) above 24% volatility cap.`);
      } else {
        rationale.push(
          `ATM CE Δ ${atmRow.ce.delta.toFixed(2)}, IV ${atmRow.ce.iv.toFixed(1)}%, PE-CE Skew ${ivSkew.toFixed(1)}%.`
        );
        if (atmRow.ce.spreadPct === null) {
          rationale.push('L1 CE bid-ask spread unavailable from current feed.');
        }
      }
    } else if (bias === 'SHORT') {
      const ivSkew = atmRow.pe.iv - atmRow.ce.iv;
      if (atmRow.pe.spreadPct !== null && atmRow.pe.spreadPct > 2.5) {
        bias = 'WAIT';
        blockedReason = `ATM PE spread (${atmRow.pe.spreadPct.toFixed(2)}%) exceeds 2.5% limit.`;
      } else if (atmRow.pe.iv >= 24) {
        bias = 'WAIT';
        rationale.push(`ATM PE IV (${atmRow.pe.iv.toFixed(1)}%) above 24% volatility cap.`);
      } else {
        rationale.push(
          `ATM PE Δ ${atmRow.pe.delta.toFixed(2)}, IV ${atmRow.pe.iv.toFixed(1)}%, PE-CE Skew ${ivSkew.toFixed(1)}%.`
        );
        if (atmRow.pe.spreadPct === null) {
          rationale.push('L1 PE bid-ask spread unavailable from current feed.');
        }
      }
    }
  }

  // Mandatory ATM CE/PE Option Evaluation for every strategy
  const atmAnalysis = buildAtmOptionEvaluation({
    instrument,
    atmRow,
    atmStrike,
    bias,
    atr,
    lastClose,
    isLiveOptions,
    expiry: resolvedExpiry,
    dte,
  });

  if (atmAnalysis) {
    rationale.push(atmAnalysis.selectionReason);
  }

  let optionType: StrategySignal['optionType'] = 'NONE';
  let entryPrice: number | null = null;
  let stopLoss: number | null = null;
  let targetPrice: number | null = null;
  let rewardToRisk: number | null = null;
  let recommendedContract = `${instrument} ${atmStrike} CE/PE`;

  if (bias !== 'WAIT' && atmRow) {
    optionType = bias === 'LONG' ? 'CE' : 'PE';
    const leg = optionType === 'CE' ? atmRow.ce : atmRow.pe;
    recommendedContract = leg.tradingSymbol || `${instrument} ${atmStrike} ${optionType}`;
    if (leg.spreadPct !== null && leg.spreadPct > 2.5) {
      blockedReason = `ATM ${atmStrike} ${optionType} bid-ask spread (${leg.spreadPct.toFixed(2)}%) exceeds 2.5% execution cap.`;
      bias = 'WAIT';
      optionType = 'NONE';
    } else if (leg.ltp > 0) {
      const absDelta = Math.max(0.35, Math.min(0.65, Math.abs(leg.delta) || 0.5));
      const riskOpt = Math.max(leg.ltp * 0.14, atr * absDelta * 0.9);
      const rewardOpt = riskOpt * 2.0;
      entryPrice = Number(leg.ltp.toFixed(2));
      stopLoss = Number(Math.max(1, entryPrice - riskOpt).toFixed(2));
      targetPrice = Number((entryPrice + rewardOpt).toFixed(2));
      rewardToRisk = Number(
        ((targetPrice - entryPrice) / Math.max(0.5, entryPrice - stopLoss)).toFixed(2)
      );
    } else {
      blockedReason = 'ATM Option LTP is 0; cannot construct valid option trade.';
      bias = 'WAIT';
      optionType = 'NONE';
    }
  }

  return {
    strategyId,
    strategyName: spec.name,
    tier: spec.tier,
    strategyVersion: spec.strategyVersion,
    implementationStatus: spec.implementationStatus,
    instrument,
    timeframe,
    regime,
    bias,
    recommendedContract,
    segment: 'OPTION',
    optionType,
    strike: atmStrike,
    confidenceScore,
    scoreLabel: 'Rule-Fit Score (Uncalibrated, 0–100)',
    entryPrice,
    stopLoss,
    targetPrice,
    rewardToRisk,
    atmAnalysis,
    rationale,
    blockedReason,
  };
}

function buildSplitMetrics(trades: BacktestTrade[]): BacktestSampleSplitMetric[] {
  const calc = (
    label: BacktestSampleSplitMetric['label'],
    slice: BacktestTrade[]
  ): BacktestSampleSplitMetric => {
    const wins = slice.filter((t) => t.netPnl > 0).length;
    const gp = slice.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
    const gl = Math.abs(slice.filter((t) => t.netPnl <= 0).reduce((s, t) => s + t.netPnl, 0));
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
      winRatePct: slice.length ? Number(((wins / slice.length) * 100).toFixed(1)) : 0,
      netPnl: Number(slice.reduce((s, t) => s + t.netPnl, 0).toFixed(2)),
      profitFactor: gl > 0 ? Number((gp / gl).toFixed(2)) : gp > 0 ? 9.99 : 0,
      maxDrawdown: Number(dd.toFixed(2)),
    };
  };
  const n = trades.length;
  const isEnd = Math.floor(n * 0.5);
  const valEnd = Math.floor(n * 0.75);
  return [
    calc('In-Sample', trades.slice(0, isEnd)),
    calc('Validation', trades.slice(isEnd, valEnd)),
    calc('Out-of-Sample', trades.slice(valEnd)),
  ];
}

function detectHighLowRollingVpRetestAtBar(
  hist: Candle[],
  bar: Candle,
  atr: number,
  bidirectional: boolean
): { signalDir: 'LONG' | 'SHORT' | null; slMult: number; tpMult: number } {
  if (hist.length < 22) {
    return { signalDir: null, slMult: 1.0, tpMult: 2.0 };
  }
  const rangeBars = hist.slice(-19, -4);
  const watchBars = hist.slice(-4, -1);
  const vp = buildOptionVolumeProfile(
    rangeBars,
    24,
    rangeBars.some((b) => b.volume > 0) ? 'UNDERLYING_VOLUME' : 'ESTIMATED_RANGE_PROXY'
  );
  if (vp.bins.length === 0 || vp.vah <= vp.poc) {
    return { signalDir: null, slMult: 1.0, tpMult: 2.0 };
  }

  const brokeOutVah =
    watchBars.some((w) => w.close > vp.vah) &&
    !watchBars.some((w) => w.close < vp.poc);
  if (
    brokeOutVah &&
    bar.low <= vp.vah * 1.015 &&
    bar.close >= vp.vah &&
    bar.close > vp.poc
  ) {
    const pocRiskAtr = Math.max(0.55, Math.min(1.8, (bar.close - vp.poc) / Math.max(1, atr)));
    return {
      signalDir: 'LONG',
      slMult: Number(pocRiskAtr.toFixed(2)),
      tpMult: Number((pocRiskAtr * 2.0).toFixed(2)),
    };
  }

  if (bidirectional && vp.val < vp.poc) {
    const brokeDownVal =
      watchBars.some((w) => w.close < vp.val) &&
      !watchBars.some((w) => w.close > vp.poc);
    if (
      brokeDownVal &&
      bar.high >= vp.val * 0.985 &&
      bar.close <= vp.val &&
      bar.close < vp.poc
    ) {
      const pocRiskAtr = Math.max(0.55, Math.min(1.8, (vp.poc - bar.close) / Math.max(1, atr)));
      return {
        signalDir: 'SHORT',
        slMult: Number(pocRiskAtr.toFixed(2)),
        tpMult: Number((pocRiskAtr * 2.0).toFixed(2)),
      };
    }
  }

  return { signalDir: null, slMult: 1.0, tpMult: 2.0 };
}

export function evaluateStrategyRuleAtBar(params: {
  strategyId: IndividualStrategyId | 'high-low-opening-range' | 'high-low-opening-range-bidir';
  timeframe: Timeframe;
  hist: Candle[];
  closes: number[];
  bar: Candle;
  atr: number;
  adx: number;
  rsi: number;
  ema9: number;
  ema21: number;
  ema50: number;
  vwap: number | null;
  regime: 'TREND' | 'RANGE' | 'HIGH_VOL' | 'OPEN_EXPANSION';
  zScore: number;
  smc?: ReturnType<typeof computeSmartMoneyAndOrderFlow>;
}): {
  signalDir: 'LONG' | 'SHORT' | null;
  slMult: number;
  tpMult: number;
  confidenceScore: number;
  rationale: string[];
  blockedReason: string | null;
} {
  const {
    strategyId,
    timeframe,
    hist,
    closes,
    bar,
    atr,
    adx,
    rsi,
    ema9,
    ema21,
    ema50,
    vwap,
    regime,
    zScore,
    smc: precomputedSmc,
  } = params;

  if (strategyId === 'high-low-opening-range') {
    const res = detectHighLowRollingVpRetestAtBar(hist, bar, atr, false);
    return {
      ...res,
      confidenceScore: res.signalDir ? 74 : 50,
      rationale: [],
      blockedReason: null,
    };
  }
  if (strategyId === 'high-low-opening-range-bidir') {
    const res = detectHighLowRollingVpRetestAtBar(hist, bar, atr, true);
    return {
      ...res,
      confidenceScore: res.signalDir ? 74 : 50,
      rationale: [],
      blockedReason: null,
    };
  }

  let signalDir: 'LONG' | 'SHORT' | null = null;
  let slMult = 1.3;
  let tpMult = 2.4;
  let confidenceScore = 50;
  const rationale: string[] = [];
  let blockedReason: string | null = null;

  const getSmc = () =>
    precomputedSmc ??
    computeSmartMoneyAndOrderFlow({
      candles: hist.slice(-75),
      excludeFormingBar: false,
    });

  if (strategyId === 'orb') {
    if (timeframe === '1d') {
      blockedReason =
        'Opening Range Breakout (ORB) requires intraday bars (1m–15m); disabled on 1d daily candles.';
      rationale.push(blockedReason);
    } else {
      const sessions = groupCandlesBySession(hist);
      const latestSessionBars = sessions.at(-1)?.bars ?? [];
      const orCount = timeframe === '5m' ? 3 : 1;
      if (latestSessionBars.length <= orCount) {
        rationale.push('Building session 15m Opening Range; waiting for range lock.');
      } else {
        const orBars = latestSessionBars.slice(0, orCount);
        const orHigh = Math.max(...orBars.map((b) => b.high));
        const orLow = Math.min(...orBars.map((b) => b.low));
        if (bar.close > orHigh + atr * 0.15 && adx >= 18) {
          signalDir = 'LONG';
          confidenceScore = Math.min(84, Math.round(58 + adx * 0.6));
          rationale.push(
            `Closed above session 15m OR high (${orHigh.toFixed(1)}) with ADX ${adx.toFixed(1)}.`
          );
        } else if (bar.close < orLow - atr * 0.15 && adx >= 18) {
          signalDir = 'SHORT';
          confidenceScore = Math.min(84, Math.round(58 + adx * 0.6));
          rationale.push(
            `Closed below session 15m OR low (${orLow.toFixed(1)}) with ADX ${adx.toFixed(1)}.`
          );
        } else {
          rationale.push(
            `Spot ${bar.close.toFixed(1)} inside OR band (${orLow.toFixed(1)}–${orHigh.toFixed(1)}).`
          );
        }
      }
    }
    slMult = 1.1;
    tpMult = 2.2;
  } else if (strategyId === 'trend-following') {
    const vwapLongOk = vwap !== null ? bar.close > vwap : bar.close > ema21;
    const vwapShortOk = vwap !== null ? bar.close < vwap : bar.close < ema21;
    const vwapLabel = vwap !== null ? `above VWAP (₹${vwap.toFixed(1)})` : 'above EMA21 (VWAP unavailable — zero volume)';
    const vwapLabelShort = vwap !== null ? `below VWAP (₹${vwap.toFixed(1)})` : 'below EMA21 (VWAP unavailable — zero volume)';
    if (adx >= 20 && ema9 > ema21 && ema21 >= ema50 && vwapLongOk && rsi >= 50 && rsi <= 74) {
      signalDir = 'LONG';
      confidenceScore = Math.min(88, Math.round(55 + (adx - 18) * 1.1));
      rationale.push(`Bullish EMA 9>21>=50 stack ${vwapLabel}, ADX ${adx.toFixed(1)}, RSI ${rsi.toFixed(1)}.`);
    } else if (adx >= 20 && ema9 < ema21 && ema21 <= ema50 && vwapShortOk && rsi <= 50 && rsi >= 26) {
      signalDir = 'SHORT';
      confidenceScore = Math.min(88, Math.round(55 + (adx - 18) * 1.1));
      rationale.push(`Bearish EMA 9<21<=50 stack ${vwapLabelShort}, ADX ${adx.toFixed(1)}, RSI ${rsi.toFixed(1)}.`);
    } else {
      rationale.push(`ADX ${adx.toFixed(1)} or EMA alignment not in clean trending state.`);
    }
    slMult = 1.3;
    tpMult = 2.6;
  } else if (strategyId === 'mean-reversion') {
    if (adx > 34) {
      blockedReason = `ADX ${adx.toFixed(1)} > 34 strong trend threshold (Mean Reversion paused in runaway trend).`;
      rationale.push(blockedReason);
    } else if ((zScore <= -1.15 && rsi <= 42) || (bar.close - ema21 <= -1.25 * atr && rsi <= 40)) {
      signalDir = 'LONG';
      confidenceScore = Math.min(84, Math.round(60 + Math.abs(zScore) * 10));
      rationale.push(`Oversold mean-reversion: z-score ${zScore.toFixed(2)}σ, RSI ${rsi.toFixed(1)}, ADX ${adx.toFixed(1)}.`);
    } else if ((zScore >= 1.15 && rsi >= 58) || (bar.close - ema21 >= 1.25 * atr && rsi >= 60)) {
      signalDir = 'SHORT';
      confidenceScore = Math.min(84, Math.round(60 + Math.abs(zScore) * 10));
      rationale.push(`Overbought mean-reversion: z-score +${zScore.toFixed(2)}σ, RSI ${rsi.toFixed(1)}, ADX ${adx.toFixed(1)}.`);
    } else {
      rationale.push(`Z-score (${zScore.toFixed(2)}σ) / RSI (${rsi.toFixed(1)}) within equilibrium band.`);
    }
    slMult = 1.3;
    tpMult = 1.9;
  } else if (strategyId === 'vwap-vp') {
    const vp = buildOptionVolumeProfile(
      hist.slice(-24),
      24,
      hist.some((c) => c.volume > 0) ? 'UNDERLYING_VOLUME' : 'ESTIMATED_RANGE_PROXY'
    );
    const vwapLongOk = vwap !== null ? bar.close > vwap : bar.close > vp.poc;
    const vwapShortOk = vwap !== null ? bar.close < vwap : bar.close < vp.poc;
    const refText = vwap !== null ? `VWAP (${vwap.toFixed(1)})` : `POC (${vp.poc.toFixed(1)}; session VWAP unavailable — zero volume)`;
    if (bar.close > vp.vah && vwapLongOk) {
      signalDir = 'LONG';
      confidenceScore = vwap !== null ? 72 : 66;
      rationale.push(`Acceptance above VAH (${vp.vah.toFixed(1)}) and ${refText}. POC @ ${vp.poc.toFixed(1)}.`);
    } else if (bar.close < vp.val && vwapShortOk) {
      signalDir = 'SHORT';
      confidenceScore = vwap !== null ? 72 : 66;
      rationale.push(`Acceptance below VAL (${vp.val.toFixed(1)}) and ${refText}. POC @ ${vp.poc.toFixed(1)}.`);
    } else {
      rationale.push(`Trading inside Volume Profile VA (${vp.val.toFixed(1)}–${vp.vah.toFixed(1)}).`);
    }
    if (vp.isProxy) {
      rationale.push(`Volume Profile mode: ${vp.profileSourceType} (disclosed proxy).`);
    }
    if (vwap === null) {
      rationale.push('Session VWAP unavailable due to zero exchange bar volume (never substituted with last close).');
    }
    slMult = 1.2;
    tpMult = 2.4;
  } else if (strategyId === 'liquidity-smc') {
    const smc = getSmc();
    const latestBreak = smc.structureBreaks[0];
    const priorLow = Math.min(...hist.slice(-14, -1).map((c) => c.low));
    const priorHigh = Math.max(...hist.slice(-14, -1).map((c) => c.high));
    if (smc.liquidityReversal.active && smc.liquidityReversal.direction === 'BULLISH_REVERSAL') {
      signalDir = 'LONG';
      confidenceScore = smc.liquidityReversal.confidenceScore;
      rationale.push(smc.liquidityReversal.summary);
    } else if (smc.liquidityReversal.active && smc.liquidityReversal.direction === 'BEARISH_REVERSAL') {
      signalDir = 'SHORT';
      confidenceScore = smc.liquidityReversal.confidenceScore;
      rationale.push(smc.liquidityReversal.summary);
    } else if (latestBreak && latestBreak.confirmedOnClose) {
      signalDir = latestBreak.direction === 'BULLISH' ? 'LONG' : 'SHORT';
      confidenceScore = 66;
      rationale.push(latestBreak.note);
    } else if (bar.low < priorLow && bar.close > priorLow) {
      signalDir = 'LONG';
      confidenceScore = 64;
      rationale.push(`Causal SSL sweep & reclaim above ${priorLow.toFixed(1)}.`);
    } else if (bar.high > priorHigh && bar.close < priorHigh) {
      signalDir = 'SHORT';
      confidenceScore = 64;
      rationale.push(`Causal BSL sweep & reclaim below ${priorHigh.toFixed(1)}.`);
    } else {
      rationale.push('Awaiting confirmed sweep reclaim or BOS/CHoCH.');
    }
    slMult = 1.15;
    tpMult = 2.4;
  } else if (strategyId === 'options-vol') {
    if (ema9 > ema21 && adx >= 17 && rsi > 51 && rsi < 72) {
      signalDir = 'LONG';
      confidenceScore = 71;
      rationale.push(`Options-Vol directional trend filter bullish (EMA 9>21, ADX ${adx.toFixed(1)}, RSI ${rsi.toFixed(1)}).`);
    } else if (ema9 < ema21 && adx >= 17 && rsi < 49 && rsi > 28) {
      signalDir = 'SHORT';
      confidenceScore = 71;
      rationale.push(`Options-Vol directional trend filter bearish (EMA 9<21, ADX ${adx.toFixed(1)}, RSI ${rsi.toFixed(1)}).`);
    } else {
      rationale.push('ATM Greeks/IV skew or directional momentum filter neutral.');
    }
    slMult = 1.25;
    tpMult = 2.5;
  } else if (strategyId === 'quant-stat') {
    const baseClose = closes[Math.max(0, closes.length - 11)] || bar.close;
    const ret10 = baseClose > 0 ? Math.log(bar.close / baseClose) : 0;
    const rets: number[] = [];
    for (let k = Math.max(1, closes.length - 20); k < closes.length; k++) {
      if (closes[k - 1] > 0) rets.push(Math.log(closes[k] / closes[k - 1]));
    }
    const vol20 = Math.max(
      0.001,
      Math.sqrt(rets.reduce((s, x) => s + x * x, 0) / Math.max(1, rets.length)) * Math.sqrt(10)
    );
    const tStat = ret10 / vol20;
    if (tStat >= 1.15 && zScore >= 0.35 && zScore <= 2.35) {
      signalDir = 'LONG';
      confidenceScore = Math.min(85, Math.round(58 + tStat * 10));
      rationale.push(`Vol-adjusted momentum t-stat +${tStat.toFixed(2)} with z-score +${zScore.toFixed(2)}σ.`);
    } else if (tStat <= -1.15 && zScore <= -0.35 && zScore >= -2.35) {
      signalDir = 'SHORT';
      confidenceScore = Math.min(85, Math.round(58 + Math.abs(tStat) * 10));
      rationale.push(`Vol-adjusted momentum t-stat ${tStat.toFixed(2)} with z-score ${zScore.toFixed(2)}σ.`);
    } else {
      rationale.push(`Stat momentum t-stat (${tStat.toFixed(2)}) inside neutral threshold ±1.15.`);
    }
    slMult = 1.35;
    tpMult = 2.6;
  } else if (strategyId === 'hybrid-inst') {
    const smc = getSmc();
    const subTrend = adx >= 21 ? (ema9 > ema21 ? 1 : -1) : 0;
    const subSmc = smc.confluenceScore >= 20 ? 1 : smc.confluenceScore <= -20 ? -1 : 0;
    const subRev = adx < 21 ? (zScore <= -1.3 ? 1 : zScore >= 1.3 ? -1 : 0) : 0;
    const voteSum = subTrend + subSmc + subRev;
    if (voteSum >= 2 || (subTrend > 0 && subTrend === subSmc)) {
      signalDir = 'LONG';
      confidenceScore = 79;
      rationale.push(`Hybrid Meta-Ensemble (${regime}): Bullish alignment across Trend/SMC/Stat (votes=${voteSum}).`);
    } else if (voteSum <= -2 || (subTrend < 0 && subTrend === subSmc)) {
      signalDir = 'SHORT';
      confidenceScore = 79;
      rationale.push(`Hybrid Meta-Ensemble (${regime}): Bearish alignment across Trend/SMC/Stat (votes=${voteSum}).`);
    } else {
      rationale.push(`Hybrid Meta-Ensemble (${regime}): Sub-models conflicted or neutral (votes=${voteSum}).`);
    }
    slMult = 1.25;
    tpMult = 2.5;
  } else if (strategyId === 'supply-demand') {
    const smc = getSmc();
    const activeDemand = smc.demandZones.find((z) => z.status !== 'Mitigated');
    const activeSupply = smc.supplyZones.find((z) => z.status !== 'Mitigated');
    const nearDemand =
      activeDemand && bar.close >= activeDemand.low - atr * 0.4 && bar.close <= activeDemand.high + atr * 0.8;
    const nearSupply =
      activeSupply && bar.close >= activeSupply.low - atr * 0.8 && bar.close <= activeSupply.high + atr * 0.4;
    if (nearDemand && bar.close >= bar.open) {
      signalDir = 'LONG';
      confidenceScore = 74;
      rationale.push(
        `Bullish rejection off ${activeDemand!.status.toLowerCase()} Demand zone ${activeDemand!.low.toFixed(1)}–${activeDemand!.high.toFixed(1)} (${activeDemand!.strengthAtr}x ATR).`
      );
    } else if (nearSupply && bar.close <= bar.open) {
      signalDir = 'SHORT';
      confidenceScore = 74;
      rationale.push(
        `Bearish rejection off ${activeSupply!.status.toLowerCase()} Supply zone ${activeSupply!.low.toFixed(1)}–${activeSupply!.high.toFixed(1)} (${activeSupply!.strengthAtr}x ATR).`
      );
    } else {
      rationale.push(
        `Price (${bar.close.toFixed(1)}) between active Demand (${activeDemand ? `${activeDemand.low.toFixed(0)}–${activeDemand.high.toFixed(0)}` : 'none'}) and Supply (${activeSupply ? `${activeSupply.low.toFixed(0)}–${activeSupply.high.toFixed(0)}` : 'none'}).`
      );
    }
    slMult = 1.15;
    tpMult = 2.4;
  } else if (strategyId === 'liquidity-sweep') {
    const smc = getSmc();
    const latestSweep = smc.liquiditySweeps[0];
    if (latestSweep && latestSweep.reclaimed) {
      signalDir = latestSweep.side === 'SSL' ? 'LONG' : 'SHORT';
      confidenceScore = 76;
      rationale.push(latestSweep.note);
    } else {
      rationale.push('No fresh reclaimed BSL/SSL stop-sweep detected on recent completed bars.');
    }
    slMult = 1.1;
    tpMult = 2.2;
  } else if (strategyId === 'fvg-imbalance') {
    const smc = getSmc();
    const activeBullFvg = smc.fvgs.find((f) => f.type === 'BULLISH_FVG' && f.status !== 'Mitigated');
    const activeBearFvg = smc.fvgs.find((f) => f.type === 'BEARISH_FVG' && f.status !== 'Mitigated');
    if (activeBullFvg && bar.close >= activeBullFvg.low - atr * 0.5 && bar.close <= activeBullFvg.high + atr) {
      signalDir = 'LONG';
      confidenceScore = 73;
      rationale.push(`Spot reacting off ${activeBullFvg.status} Bullish FVG ${activeBullFvg.low.toFixed(1)}–${activeBullFvg.high.toFixed(1)}.`);
    } else if (activeBearFvg && bar.close <= activeBearFvg.high + atr * 0.5 && bar.close >= activeBearFvg.low - atr) {
      signalDir = 'SHORT';
      confidenceScore = 73;
      rationale.push(`Spot reacting off ${activeBearFvg.status} Bearish FVG ${activeBearFvg.low.toFixed(1)}–${activeBearFvg.high.toFixed(1)}.`);
    } else {
      rationale.push(`Tracking ${smc.fvgs.filter((f) => f.status !== 'Mitigated').length} active unfilled FVG(s); awaiting clean zone reaction.`);
    }
    slMult = 1.2;
    tpMult = 2.5;
  } else if (strategyId === 'order-flow') {
    const smc = getSmc();
    const delta = smc.orderFlow.candleDeltaPressurePct;
    const putSupport = smc.orderFlow.optionFlowBias === 'Put Writing / Call Resistance';
    const callRes = smc.orderFlow.optionFlowBias === 'Call Writing / Put Support';
    if (delta >= 16 || (delta >= 8 && putSupport)) {
      signalDir = 'LONG';
      confidenceScore = Math.min(82, Math.round(62 + Math.abs(delta) * 0.35));
      rationale.push(`Order Flow Net Buying (${delta >= 0 ? '+' : ''}${delta}%), Futures: ${smc.orderFlow.futuresBuildup}, Chain: ${smc.orderFlow.optionFlowBias}.`);
    } else if (delta <= -16 || (delta <= -8 && callRes)) {
      signalDir = 'SHORT';
      confidenceScore = Math.min(82, Math.round(62 + Math.abs(delta) * 0.35));
      rationale.push(`Order Flow Net Selling (${delta}%), Futures: ${smc.orderFlow.futuresBuildup}, Chain: ${smc.orderFlow.optionFlowBias}.`);
    } else {
      rationale.push(smc.orderFlow.summary);
    }
    slMult = 1.2;
    tpMult = 2.3;
  } else if (strategyId === 'liquidity-reversal') {
    const smc = getSmc();
    if (smc.liquidityReversal.active && smc.liquidityReversal.direction === 'BULLISH_REVERSAL') {
      signalDir = 'LONG';
      confidenceScore = smc.liquidityReversal.confidenceScore;
      rationale.push(smc.liquidityReversal.summary);
    } else if (smc.liquidityReversal.active && smc.liquidityReversal.direction === 'BEARISH_REVERSAL') {
      signalDir = 'SHORT';
      confidenceScore = smc.liquidityReversal.confidenceScore;
      rationale.push(smc.liquidityReversal.summary);
    } else {
      rationale.push(smc.liquidityReversal.summary);
    }
    slMult = 1.15;
    tpMult = 2.5;
  } else if (strategyId === 'liquidity-reaction') {
    const smc = getSmc();
    if (smc.liquidityReaction.state !== 'NEUTRAL_RANGE' && smc.liquidityReaction.bias === 'Bullish') {
      signalDir = 'LONG';
      confidenceScore = Math.max(66, smc.liquidityReaction.score);
      rationale.push(`${smc.liquidityReaction.state}: ${smc.liquidityReaction.summary}`);
    } else if (smc.liquidityReaction.state !== 'NEUTRAL_RANGE' && smc.liquidityReaction.bias === 'Bearish') {
      signalDir = 'SHORT';
      confidenceScore = Math.max(66, smc.liquidityReaction.score);
      rationale.push(`${smc.liquidityReaction.state}: ${smc.liquidityReaction.summary}`);
    } else {
      rationale.push(smc.liquidityReaction.summary);
    }
    slMult = 1.15;
    tpMult = 2.3;
  } else if (strategyId === 'amd-power3') {
    const smc = getSmc();
    if (smc.amd.bias === 'Bullish' && (smc.amd.phase === 'MANIPULATION' || smc.amd.phase === 'DISTRIBUTION')) {
      signalDir = 'LONG';
      confidenceScore = smc.amd.phase === 'DISTRIBUTION' ? 77 : 71;
      rationale.push(`AMD ${smc.amd.phase} (Bullish): ${smc.amd.summary}`);
    } else if (smc.amd.bias === 'Bearish' && (smc.amd.phase === 'MANIPULATION' || smc.amd.phase === 'DISTRIBUTION')) {
      signalDir = 'SHORT';
      confidenceScore = smc.amd.phase === 'DISTRIBUTION' ? 77 : 71;
      rationale.push(`AMD ${smc.amd.phase} (Bearish): ${smc.amd.summary}`);
    } else {
      rationale.push(`AMD Phase: ${smc.amd.phase} (${smc.amd.accumulationRange.low.toFixed(1)}–${smc.amd.accumulationRange.high.toFixed(1)}). ${smc.amd.summary}`);
    }
    slMult = 1.2;
    tpMult = 2.5;
  } else if (strategyId === 'macd-momentum') {
    const smc = getSmc();
    if ((smc.macd.bias === 'BULLISH_CROSSOVER' || smc.macd.bias === 'BULLISH_MOMENTUM') && rsi < 74) {
      signalDir = 'LONG';
      confidenceScore = smc.macd.bias === 'BULLISH_CROSSOVER' ? 76 : 69;
      rationale.push(`MACD (${smc.macd.macd.toFixed(1)} vs Signal ${smc.macd.signal.toFixed(1)}, Hist +${smc.macd.histogram.toFixed(1)}) signals ${smc.macd.bias}.`);
    } else if ((smc.macd.bias === 'BEARISH_CROSSOVER' || smc.macd.bias === 'BEARISH_MOMENTUM') && rsi > 26) {
      signalDir = 'SHORT';
      confidenceScore = smc.macd.bias === 'BEARISH_CROSSOVER' ? 76 : 69;
      rationale.push(`MACD (${smc.macd.macd.toFixed(1)} vs Signal ${smc.macd.signal.toFixed(1)}, Hist ${smc.macd.histogram.toFixed(1)}) signals ${smc.macd.bias}.`);
    } else {
      rationale.push(`MACD flat/neutral (${smc.macd.histogram.toFixed(2)}).`);
    }
    slMult = 1.3;
    tpMult = 2.4;
  } else if (strategyId === 'fibonacci-golden-pocket') {
    const smc = getSmc();
    const fib = smc.fibonacci;
    const isBullBar = bar.close >= bar.open;
    const isBearBar = bar.close <= bar.open;
    const gpLow = Math.min(fib.goldenPocket[0], fib.goldenPocket[1]);
    const gpHigh = Math.max(fib.goldenPocket[0], fib.goldenPocket[1]);
    if (fib.direction === 'UPSWING' && (fib.inGoldenPocket || fib.nearestLevel.ratio === 0.382) && isBullBar) {
      signalDir = 'LONG';
      confidenceScore = fib.inGoldenPocket ? 78 : 68;
      rationale.push(`${fib.spotZoneSummary} Golden Pocket ₹${gpLow.toFixed(1)}–${gpHigh.toFixed(1)}.`);
    } else if (fib.direction === 'DOWNSWING' && (fib.inGoldenPocket || fib.nearestLevel.ratio === 0.382) && isBearBar) {
      signalDir = 'SHORT';
      confidenceScore = fib.inGoldenPocket ? 78 : 68;
      rationale.push(`${fib.spotZoneSummary} Golden Pocket ₹${gpLow.toFixed(1)}–${gpHigh.toFixed(1)}.`);
    } else {
      rationale.push(fib.spotZoneSummary);
    }
    slMult = 1.2;
    tpMult = 2.4;
  }

  return { signalDir, slMult, tpMult, confidenceScore, rationale, blockedReason };
}

function detectCausalSignalAtBar(
  strategyId: IndividualStrategyId | 'high-low-opening-range' | 'high-low-opening-range-bidir',
  timeframe: Timeframe,
  hist: Candle[],
  closes: number[],
  bar: Candle,
  atr: number,
  adx: number,
  rsi: number,
  ema9: number,
  ema21: number,
  ema50: number,
  vwap: number | null,
  regime: 'TREND' | 'RANGE' | 'HIGH_VOL',
  zScore: number
): { signalDir: 'LONG' | 'SHORT' | null; slMult: number; tpMult: number } {
  const evaluated = evaluateStrategyRuleAtBar({
    strategyId,
    timeframe,
    hist,
    closes,
    bar,
    atr,
    adx,
    rsi,
    ema9,
    ema21,
    ema50,
    vwap,
    regime,
    zScore,
  });
  return {
    signalDir: evaluated.signalDir,
    slMult: evaluated.slMult,
    tpMult: evaluated.tpMult,
  };
}

/**
 * Strictly causal bar-by-bar backtester for all 17 Individual Strategies + V1 baselines.
 */
export function runIndividualStrategyBacktest(params: {
  strategyId: IndividualStrategyId | 'high-low-opening-range' | 'high-low-opening-range-bidir';
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  candles: Candle[];
  lotSize: number;
  lots: number;
  slippagePts?: number;
  slScale?: number;
  tpScale?: number;
  skipSensitivity?: boolean;
}): BacktestResult {
  const {
    strategyId,
    instrument,
    timeframe,
    candles,
    lotSize,
    lots,
    slippagePts = 1.5,
    slScale = 1.0,
    tpScale = 1.0,
    skipSensitivity = false,
  } = params;
  const spec =
    strategyId === 'high-low-opening-range'
      ? {
          id: strategyId,
          name: 'High-Low Opening Range & Volume Profile (Rolling VP Retest)',
          tier: 'V1_BASELINE' as const,
          strategyVersion: 'v1.0-baseline',
        }
      : strategyId === 'high-low-opening-range-bidir'
      ? {
          id: strategyId,
          name: 'High-Low Opening Range & Volume Profile (Bidirectional Retest)',
          tier: 'V1_EXTENSION' as const,
          strategyVersion: 'v1.1-bidirectional',
        }
      : INDIVIDUAL_STRATEGY_SPECS.find((s) => s.id === strategyId) ?? INDIVIDUAL_STRATEGY_SPECS[0];

  const isDemoData = candles.some((c) => c.isDemo);
  const dataClassification: DataClassification = isDemoData
    ? 'SIMULATED_DATA'
    : 'HISTORICAL_MARKET_DATA';
  const dataAnomaliesDetected = validateOhlcCandles(candles);

  if (strategyId === 'orb' && timeframe === '1d') {
    const timeframeRejectedReason =
      'Opening Range Breakout (ORB) requires intraday bars (1m–15m); disabled on 1d daily candles.';
    return {
      strategyName: spec.name,
      strategyId: spec.id,
      instrument,
      timeframe,
      isDemoData,
      totalTrades: 0,
      wins: 0,
      losses: 0,
      winRatePct: 0,
      avgWin: 0,
      avgLoss: 0,
      grossPnl: 0,
      totalCosts: 0,
      netPnl: 0,
      profitFactor: 0,
      maxDrawdown: 0,
      expectancyPerTrade: 0,
      lookAheadBiasCheck: 'PASSED — intraday timeframe gate enforced on ORB',
      trades: [],
      equityCurve: [],
      sampleSplits: buildSplitMetrics([]),
      auditMetadata: {
        strategyId: spec.id,
        strategyVersion: spec.strategyVersion,
        periodStart: candles[0]?.timestamp ?? '',
        periodEnd: candles[candles.length - 1]?.timestamp ?? '',
        barsEvaluated: candles.length,
        dataSource: candles[0]?.source || (isDemoData ? 'DEMO Candles' : 'Historical Spot Candles'),
        dataClassification,
        pricingBasis: 'SPOT_INDEX_PROXY',
        isSyntheticOptions: false,
        slippagePts,
        lotSize,
        chargesModel:
          'NSE Derivatives Simulated Cost Model (₹20/order + Historical/Current STT + Exch + SEBI + Stamp + 18% GST)',
        marketRegimesObserved: [],
        intrabarConflictsConservative: 0,
        dataAnomaliesDetected,
        timeframeRejectedReason,
        parameterStabilityScore: null,
        smallSampleWarning: timeframeRejectedReason,
      },
    };
  }

  const qty = Math.max(1, lots) * lotSize;
  const trades: BacktestTrade[] = [];
  const equityCurve: { index: number; timestamp: string; equity: number }[] = [];
  const observedRegimes = new Set<string>();

  let eq = 0;
  let pk = 0;
  let maxDrawdown = 0;
  let intrabarConflictsConservative = 0;
  let openPos: {
    direction: 'LONG' | 'SHORT';
    entryPrice: number;
    entryTime: string;
    slPrice: number;
    tpPrice: number;
    regime: 'TREND' | 'RANGE' | 'HIGH_VOL';
  } | null = null;

  const startIdx = Math.min(Math.max(25, Math.floor(candles.length * 0.12)), Math.max(25, candles.length - 2));

  for (let i = startIdx; i < candles.length; i++) {
    const hist = candles.slice(0, i + 1);
    const closes = hist.map((c) => c.close);
    const bar = candles[i];
    const atr = Math.max(computeAtr14(hist, 14), bar.close * 0.0015 || 15);
    const adx = computeAdx14(hist, 14);
    const rsi = computeRsi14(closes, 14);
    const ema9 = computeEmaSeries(closes, 9).at(-1) ?? bar.close;
    const ema21 = computeEmaSeries(closes, 21).at(-1) ?? bar.close;
    const ema50 = computeEmaSeries(closes, 50).at(-1) ?? bar.close;
    const vwap = computeVwap(hist);
    const atrPct = (atr / Math.max(1, bar.close)) * 100;
    const regime: 'TREND' | 'RANGE' | 'HIGH_VOL' =
      atrPct > 0.55 ? 'HIGH_VOL' : adx >= 23 ? 'TREND' : 'RANGE';
    observedRegimes.add(regime);

    if (openPos) {
      let exitReason: BacktestTrade['exitReason'] | null = null;
      let exitPrice = bar.close;

      if (openPos.direction === 'LONG') {
        const hitSl = bar.low <= openPos.slPrice;
        const hitTp = bar.high >= openPos.tpPrice;
        if (hitSl && hitTp) intrabarConflictsConservative++;
        if (hitSl) {
          exitReason = 'Stop Loss';
          exitPrice = openPos.slPrice - slippagePts;
        } else if (hitTp) {
          exitReason = 'Target';
          exitPrice = openPos.tpPrice - slippagePts;
        } else if (strategyId === 'trend-following' && ema9 < ema21) {
          exitReason = 'Signal Exit';
          exitPrice = bar.close - slippagePts;
        }
      } else {
        const hitSl = bar.high >= openPos.slPrice;
        const hitTp = bar.low <= openPos.tpPrice;
        if (hitSl && hitTp) intrabarConflictsConservative++;
        if (hitSl) {
          exitReason = 'Stop Loss';
          exitPrice = openPos.slPrice + slippagePts;
        } else if (hitTp) {
          exitReason = 'Target';
          exitPrice = openPos.tpPrice + slippagePts;
        } else if (strategyId === 'trend-following' && ema9 > ema21) {
          exitReason = 'Signal Exit';
          exitPrice = bar.close + slippagePts;
        }
      }

      if (!exitReason && i === candles.length - 1) {
        exitReason = 'End of Window';
        exitPrice = bar.close;
      }

      if (exitReason) {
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
        eq += netPnl;
        pk = Math.max(pk, eq);
        maxDrawdown = Math.max(maxDrawdown, pk - eq);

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
          regime: openPos.regime,
        });
        openPos = null;
      }
    } else if (i < candles.length - 1) {
      const win20 = closes.slice(-20);
      const mean20 = win20.reduce((s, v) => s + v, 0) / win20.length;
      const std20 = Math.max(
        1,
        Math.sqrt(win20.reduce((s, v) => s + Math.pow(v - mean20, 2), 0) / win20.length)
      );
      const zScore = (bar.close - mean20) / std20;

      const { signalDir, slMult, tpMult } = detectCausalSignalAtBar(
        strategyId,
        timeframe,
        hist,
        closes,
        bar,
        atr,
        adx,
        rsi,
        ema9,
        ema21,
        ema50,
        vwap,
        regime,
        zScore
      );

      if (signalDir) {
        const entryPrice = signalDir === 'LONG' ? bar.close + slippagePts : bar.close - slippagePts;
        const effSlMult = slMult * slScale;
        const effTpMult = tpMult * tpScale;
        const slPrice = signalDir === 'LONG' ? entryPrice - atr * effSlMult : entryPrice + atr * effSlMult;
        const tpPrice = signalDir === 'LONG' ? entryPrice + atr * effTpMult : entryPrice - atr * effTpMult;
        openPos = {
          direction: signalDir,
          entryPrice,
          entryTime: bar.timestamp,
          slPrice,
          tpPrice,
          regime,
        };
      }
    }

    equityCurve.push({
      index: i,
      timestamp: bar.timestamp,
      equity: Number(eq.toFixed(2)),
    });
  }

  const wins = trades.filter((t) => t.netPnl > 0).length;
  const losses = trades.filter((t) => t.netPnl <= 0).length;
  const gp = trades.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
  const gl = Math.abs(trades.filter((t) => t.netPnl <= 0).reduce((s, t) => s + t.netPnl, 0));
  const netPnl = trades.reduce((s, t) => s + t.netPnl, 0);
  const totalGross = trades.reduce((s, t) => s + t.grossPnl, 0);
  const totalCosts = trades.reduce((s, t) => s + t.costs, 0);

  let parameterStabilityScore: number | null = null;
  if (!skipSensitivity && trades.length >= 3 && candles.length <= 450) {
    const down = runIndividualStrategyBacktest({
      strategyId,
      instrument,
      timeframe,
      candles,
      lotSize,
      lots,
      slippagePts,
      slScale: 0.85,
      tpScale: 0.85,
      skipSensitivity: true,
    });
    const up = runIndividualStrategyBacktest({
      strategyId,
      instrument,
      timeframe,
      candles,
      lotSize,
      lots,
      slippagePts,
      slScale: 1.15,
      tpScale: 1.15,
      skipSensitivity: true,
    });
    const baseSign = Math.sign(netPnl);
    const sameSignCount =
      (Math.sign(down.netPnl) === baseSign ? 1 : 0) +
      (Math.sign(up.netPnl) === baseSign ? 1 : 0);
    const wrSpan = Math.max(
      Math.abs(down.winRatePct - (trades.length ? (wins / trades.length) * 100 : 0)),
      Math.abs(up.winRatePct - (trades.length ? (wins / trades.length) * 100 : 0))
    );
    parameterStabilityScore = Math.max(
      10,
      Math.min(100, Math.round(40 + sameSignCount * 22 - wrSpan * 0.8))
    );
  }

  return {
    strategyName: spec.name,
    strategyId: spec.id,
    instrument,
    timeframe,
    isDemoData,
    totalTrades: trades.length,
    wins,
    losses,
    winRatePct: trades.length ? Number(((wins / trades.length) * 100).toFixed(1)) : 0,
    avgWin: wins > 0 ? Number((gp / wins).toFixed(2)) : 0,
    avgLoss: losses > 0 ? Number((gl / losses).toFixed(2)) : 0,
    grossPnl: Number(totalGross.toFixed(2)),
    totalCosts: Number(totalCosts.toFixed(2)),
    netPnl: Number(netPnl.toFixed(2)),
    profitFactor: gl > 0 ? Number((gp / gl).toFixed(2)) : gp > 0 ? 9.99 : 0,
    maxDrawdown: Number(maxDrawdown.toFixed(2)),
    expectancyPerTrade: trades.length ? Number((netPnl / trades.length).toFixed(2)) : 0,
    lookAheadBiasCheck: 'PASSED — strictly causal rolling window [0..i] (conservative SL-first on intrabar tie)',
    trades,
    equityCurve,
    sampleSplits: buildSplitMetrics(trades),
    auditMetadata: {
      strategyId: spec.id,
      strategyVersion: spec.strategyVersion,
      periodStart: candles[0]?.timestamp ?? '',
      periodEnd: candles[candles.length - 1]?.timestamp ?? '',
      barsEvaluated: candles.length,
      dataSource: candles[0]?.source || (isDemoData ? 'DEMO Candles' : 'Historical Spot Candles'),
      dataClassification,
      pricingBasis: 'SPOT_INDEX_PROXY',
      isSyntheticOptions: false,
      slippagePts,
      lotSize,
      chargesModel:
        'NSE Derivatives Simulated Cost Model (₹20/order + Historical/Current STT + Exch + SEBI + Stamp + 18% GST)',
      marketRegimesObserved: Array.from(observedRegimes),
      intrabarConflictsConservative,
      dataAnomaliesDetected,
      timeframeRejectedReason: null,
      parameterStabilityScore,
      smallSampleWarning:
        trades.length < 30
          ? `Small sample size (${trades.length} trades < 30 statistical significance floor).`
          : null,
    },
  };
}

/**
 * Compares High-Low Opening Range & 5m ATM Volume Profile alongside all 17 individual strategies
 * on identical bars, lot size, slippage, and In-Sample / Validation / Out-of-Sample splits.
 */
export function runUnifiedStrategyComparison(params: {
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  candles: Candle[];
  intradayCandles5m?: Candle[];
  lotSize: number;
  lots: number;
  ivPct?: number;
  dteDays?: number;
}): StrategyComparisonRow[] {
  const {
    instrument,
    timeframe,
    candles,
    intradayCandles5m,
    lotSize,
    lots,
    ivPct = 13.8,
    dteDays = 6,
  } = params;
  const rows: StrategyComparisonRow[] = [];

  // 1. High-Low Opening Range & 5m ATM Volume Profile (Classic V1 Baseline & Bidirectional V1 Extension)
  const hlSourceCandles =
    intradayCandles5m && intradayCandles5m.length >= 12 ? intradayCandles5m : candles;
  const isDailyWindow = timeframe === '1d' && !(intradayCandles5m && intradayCandles5m.length >= 12);

  for (const mode of ['classic-bullish', 'bidirectional'] as const) {
    const modeId =
      mode === 'classic-bullish' ? 'high-low-opening-range' : 'high-low-opening-range-bidir';
    const tier = mode === 'classic-bullish' ? 'V1_BASELINE' : 'V1_EXTENSION';
    const strategyVersion = mode === 'classic-bullish' ? 'v1.0-baseline' : 'v1.1-bidirectional';
    if (isDailyWindow) {
      const res = runIndividualStrategyBacktest({
        strategyId: modeId,
        instrument,
        timeframe,
        candles,
        lotSize,
        lots,
        skipSensitivity: true,
      });
      const oos = res.sampleSplits?.find((s) => s.label === 'Out-of-Sample');
      rows.push({
        strategyId: modeId,
        strategyName:
          mode === 'classic-bullish'
            ? 'High-Low Opening Range & Volume Profile (Rolling 15-Bar VAH Retest)'
            : 'High-Low Opening Range (Bidirectional Rolling VAH/VAL Mode)',
        tier,
        strategyVersion,
        category: 'Opening Range & Volume Profile',
        implementationStatus: 'IMPLEMENTED',
        totalTrades: res.totalTrades,
        winRatePct: res.winRatePct,
        avgWin: res.avgWin ?? 0,
        avgLoss: res.avgLoss ?? 0,
        netPnl: res.netPnl,
        profitFactor: res.profitFactor,
        maxDrawdown: res.maxDrawdown,
        expectancyPerTrade: res.expectancyPerTrade,
        oosNetPnl: oos?.netPnl ?? 0,
        oosWinRatePct: oos?.winRatePct ?? 0,
        pricingBasis: 'SPOT_INDEX_PROXY',
        smallSampleWarning: res.auditMetadata?.smallSampleWarning ?? null,
      });
    } else {
      const hlRes = runHighLowStrategyBacktest({
        candlesByInstrument: { [instrument]: hlSourceCandles },
        instrumentScope: instrument,
        optionScope: 'BOTH',
        lots,
        ivByInstrument: { [instrument]: ivPct },
        dteByInstrument: { [instrument]: dteDays },
        lotSizeOverrides: { [instrument]: lotSize },
        breakoutMode: mode,
      });
      const oos = hlRes.sampleSplits?.find((s) => s.label === 'Out-of-Sample');
      rows.push({
        strategyId: modeId,
        strategyName:
          mode === 'classic-bullish'
            ? 'High-Low Opening Range & 5m ATM Volume Profile'
            : 'High-Low Opening Range (Bidirectional VAH/VAL Mode)',
        tier,
        strategyVersion,
        category: 'Opening Range & Volume Profile',
        implementationStatus: 'IMPLEMENTED',
        totalTrades: hlRes.totalTrades,
        winRatePct: hlRes.winRatePct,
        avgWin: hlRes.avgWin ?? 0,
        avgLoss: hlRes.avgLoss ?? 0,
        netPnl: hlRes.netPnl,
        profitFactor: hlRes.profitFactor,
        maxDrawdown: hlRes.maxDrawdown,
        expectancyPerTrade: hlRes.expectancyPerTrade,
        oosNetPnl: oos?.netPnl ?? 0,
        oosWinRatePct: oos?.winRatePct ?? 0,
        pricingBasis: 'BSM_ROLLING_OPTIONS',
        smallSampleWarning: hlRes.smallSampleWarning ?? null,
      });
    }
  }

  // 2. All 17 individual strategies (8 Core V2 + 9 Additional)
  for (const spec of INDIVIDUAL_STRATEGY_SPECS) {
    const res = runIndividualStrategyBacktest({
      strategyId: spec.id,
      instrument,
      timeframe,
      candles,
      lotSize,
      lots,
      skipSensitivity: true,
    });
    const oos = res.sampleSplits?.find((s) => s.label === 'Out-of-Sample');
    rows.push({
      strategyId: spec.id,
      strategyName: spec.name,
      tier: spec.tier,
      strategyVersion: spec.strategyVersion,
      category: spec.category,
      implementationStatus: spec.implementationStatus,
      totalTrades: res.totalTrades,
      winRatePct: res.winRatePct,
      avgWin: res.avgWin ?? 0,
      avgLoss: res.avgLoss ?? 0,
      netPnl: res.netPnl,
      profitFactor: res.profitFactor,
      maxDrawdown: res.maxDrawdown,
      expectancyPerTrade: res.expectancyPerTrade,
      oosNetPnl: oos?.netPnl ?? 0,
      oosWinRatePct: oos?.winRatePct ?? 0,
      pricingBasis: 'SPOT_INDEX_PROXY',
      smallSampleWarning: res.auditMetadata?.smallSampleWarning ?? null,
    });
  }

  return rows;
}

/**
 * Runs a 5-year historical multi-contract backtest across NIFTY & BANKNIFTY option contracts
 * using Angel One SmartAPI 5-year spot OHLC + rolling BSM contract repricing.
 */
export function runAngelFiveYearMultiContractBacktest(params: {
  bundle: AngelFiveYearBacktestBundle;
  strategyId: IndividualStrategyId | 'high-low-opening-range' | 'high-low-opening-range-bidir';
  lotsPerContract?: number;
  slippagePct?: number;
  ivPct?: number;
}): FiveYearMultiContractBacktestReport {
  const { bundle, strategyId, lotsPerContract = 1, slippagePct = 0.8, ivPct = 14.5 } = params;

  const contractProfiles: Array<{
    id: string;
    label: string;
    instrument: InstrumentSymbol;
    expiryCycle: ContractBucketBacktestRow['expiryCycle'];
    dte: number;
    moneyness: ContractBucketBacktestRow['moneyness'];
    strikeOffsetSteps: number;
    legMode: 'DIR' | 'CE' | 'PE';
  }> = [
    {
      id: 'nifty-w-atm-dir',
      label: 'NIFTY Weekly ATM CE/PE',
      instrument: 'NIFTY',
      expiryCycle: 'Weekly (7 DTE)',
      dte: 7,
      moneyness: 'ATM Directional (CE/PE)',
      strikeOffsetSteps: 0,
      legMode: 'DIR',
    },
    {
      id: 'nifty-w-otm-dir',
      label: 'NIFTY Weekly 1-OTM CE/PE',
      instrument: 'NIFTY',
      expiryCycle: 'Weekly (7 DTE)',
      dte: 7,
      moneyness: '1-Step OTM CE/PE',
      strikeOffsetSteps: 1,
      legMode: 'DIR',
    },
    {
      id: 'nifty-m-atm-dir',
      label: 'NIFTY Monthly ATM CE/PE',
      instrument: 'NIFTY',
      expiryCycle: 'Monthly (25 DTE)',
      dte: 25,
      moneyness: 'ATM Directional (CE/PE)',
      strikeOffsetSteps: 0,
      legMode: 'DIR',
    },
    {
      id: 'nifty-m-itm-dir',
      label: 'NIFTY Monthly 1-ITM CE/PE',
      instrument: 'NIFTY',
      expiryCycle: 'Monthly (25 DTE)',
      dte: 25,
      moneyness: '1-Step ITM CE/PE',
      strikeOffsetSteps: -1,
      legMode: 'DIR',
    },
    {
      id: 'bank-w-atm-dir',
      label: 'BANKNIFTY Weekly ATM CE/PE',
      instrument: 'BANKNIFTY',
      expiryCycle: 'Weekly (7 DTE)',
      dte: 7,
      moneyness: 'ATM Directional (CE/PE)',
      strikeOffsetSteps: 0,
      legMode: 'DIR',
    },
    {
      id: 'bank-w-otm-dir',
      label: 'BANKNIFTY Weekly 1-OTM CE/PE',
      instrument: 'BANKNIFTY',
      expiryCycle: 'Weekly (7 DTE)',
      dte: 7,
      moneyness: '1-Step OTM CE/PE',
      strikeOffsetSteps: 1,
      legMode: 'DIR',
    },
    {
      id: 'bank-m-atm-dir',
      label: 'BANKNIFTY Monthly ATM CE/PE',
      instrument: 'BANKNIFTY',
      expiryCycle: 'Monthly (25 DTE)',
      dte: 25,
      moneyness: 'ATM Directional (CE/PE)',
      strikeOffsetSteps: 0,
      legMode: 'DIR',
    },
    {
      id: 'bank-m-itm-dir',
      label: 'BANKNIFTY Monthly 1-ITM CE/PE',
      instrument: 'BANKNIFTY',
      expiryCycle: 'Monthly (25 DTE)',
      dte: 25,
      moneyness: '1-Step ITM CE/PE',
      strikeOffsetSteps: -1,
      legMode: 'DIR',
    },
  ];

  const specName =
    strategyId === 'high-low-opening-range'
      ? 'High-Low Opening Range & Volume Profile (Rolling 15-Bar VAH Retest)'
      : strategyId === 'high-low-opening-range-bidir'
      ? 'High-Low Opening Range & Volume Profile (Bidirectional VAH/VAL Retest)'
      : INDIVIDUAL_STRATEGY_SPECS.find((s) => s.id === strategyId)?.name || strategyId;

  const contractRows: ContractBucketBacktestRow[] = [];
  const allCombinedTrades: FiveYearBacktestTrade[] = [];

  const instSignalCache: Record<
    InstrumentSymbol,
    Array<{ barIdx: number; dir: 'LONG' | 'SHORT'; holdSlMult: number; holdTpMult: number }>
  > = {
    NIFTY: [],
    BANKNIFTY: [],
  };

  for (const inst of ['NIFTY', 'BANKNIFTY'] as const) {
    const candles = inst === 'NIFTY' ? bundle.niftyCandles : bundle.bankNiftyCandles;
    if (candles.length < 30) continue;

    for (let i = 26; i < candles.length - 1; i++) {
      const hist = candles.slice(0, i + 1);
      const closes = hist.map((c) => c.close);
      const bar = candles[i];
      const atr = Math.max(computeAtr14(hist, 14), bar.close * 0.005 || 80);
      const adx = computeAdx14(hist, 14);
      const rsi = computeRsi14(closes, 14);
      const ema9 = computeEmaSeries(closes, 9).at(-1) ?? bar.close;
      const ema21 = computeEmaSeries(closes, 21).at(-1) ?? bar.close;
      const ema50 = computeEmaSeries(closes, 50).at(-1) ?? bar.close;
      const vwap = computeVwap(hist);
      const atrPct = (atr / Math.max(1, bar.close)) * 100;
      const regime: 'TREND' | 'RANGE' | 'HIGH_VOL' =
        atrPct > 1.2 ? 'HIGH_VOL' : adx >= 23 ? 'TREND' : 'RANGE';
      const win20 = closes.slice(-20);
      const mean20 = win20.reduce((s, v) => s + v, 0) / win20.length;
      const std20 = Math.max(
        1,
        Math.sqrt(win20.reduce((s, v) => s + Math.pow(v - mean20, 2), 0) / win20.length)
      );
      const zScore = (bar.close - mean20) / std20;

      const { signalDir, slMult, tpMult } = detectCausalSignalAtBar(
        strategyId,
        '1d',
        hist,
        closes,
        bar,
        atr,
        adx,
        rsi,
        ema9,
        ema21,
        ema50,
        vwap,
        regime,
        zScore
      );
      if (signalDir) {
        instSignalCache[inst].push({
          barIdx: i,
          dir: signalDir,
          holdSlMult: slMult,
          holdTpMult: tpMult,
        });
      }
    }
  }

  for (const prof of contractProfiles) {
    const candles = prof.instrument === 'NIFTY' ? bundle.niftyCandles : bundle.bankNiftyCandles;
    const signals = instSignalCache[prof.instrument];
    const latestLotSize = getHistoricalNseLotSize(
      prof.instrument,
      candles[candles.length - 1]?.timestamp
    );
    const step = prof.instrument === 'NIFTY' ? 50 : 100;
    const trades: FiveYearBacktestTrade[] = [];
    let totalHoldingBars = 0;

    let busyUntilIdx = -1;
    for (const sig of signals) {
      if (sig.barIdx <= busyUntilIdx) continue;
      if (prof.legMode === 'CE' && sig.dir !== 'LONG') continue;
      if (prof.legMode === 'PE' && sig.dir !== 'SHORT') continue;

      const entryBar = candles[sig.barIdx];
      const tradeLotSize = getHistoricalNseLotSize(prof.instrument, entryBar.timestamp);
      const qty = Math.max(1, lotsPerContract) * tradeLotSize;
      const optType: 'CE' | 'PE' = sig.dir === 'LONG' ? 'CE' : 'PE';
      const baseAtm = Math.round(entryBar.close / step) * step;
      const strike =
        optType === 'CE'
          ? baseAtm + prof.strikeOffsetSteps * step
          : baseAtm - prof.strikeOffsetSteps * step;

      const histSlice = candles.slice(Math.max(0, sig.barIdx - 14), sig.barIdx + 1);
      const atr = Math.max(computeAtr14(histSlice, 14), entryBar.close * 0.005 || 80);
      const spotSl =
        sig.dir === 'LONG'
          ? entryBar.close - atr * sig.holdSlMult
          : entryBar.close + atr * sig.holdSlMult;
      const spotTp =
        sig.dir === 'LONG'
          ? entryBar.close + atr * sig.holdTpMult
          : entryBar.close - atr * sig.holdTpMult;

      const ivDecimal = Math.max(0.1, ivPct / 100);
      const entryOpt = computeBlackScholesGreeks(
        entryBar.close,
        strike,
        prof.dte / 365,
        0.0675,
        ivDecimal,
        optType
      );
      const entryOptPx = Number(
        (Math.max(5, entryOpt.price) * (1 + slippagePct / 100)).toFixed(2)
      );

      let exitIdx = Math.min(candles.length - 1, sig.barIdx + Math.max(3, Math.floor(prof.dte / 2)));
      let exitSpot = candles[exitIdx].close;
      let exitReason: BacktestTrade['exitReason'] = 'End of Window';

      for (let j = sig.barIdx + 1; j <= exitIdx; j++) {
        const b = candles[j];
        if (sig.dir === 'LONG') {
          if (b.low <= spotSl) {
            exitIdx = j;
            exitSpot = spotSl;
            exitReason = 'Stop Loss';
            break;
          }
          if (b.high >= spotTp) {
            exitIdx = j;
            exitSpot = spotTp;
            exitReason = 'Target';
            break;
          }
        } else {
          if (b.high >= spotSl) {
            exitIdx = j;
            exitSpot = spotSl;
            exitReason = 'Stop Loss';
            break;
          }
          if (b.low <= spotTp) {
            exitIdx = j;
            exitSpot = spotTp;
            exitReason = 'Target';
            break;
          }
        }
      }

      const elapsedBars = Math.max(1, exitIdx - sig.barIdx);
      const remDte = Math.max(1, prof.dte - elapsedBars);
      const exitOpt = computeBlackScholesGreeks(
        exitSpot,
        strike,
        remDte / 365,
        0.0675,
        ivDecimal,
        optType
      );
      const exitOptPx = Number(
        Math.max(0.5, exitOpt.price * (1 - slippagePct / 100)).toFixed(2)
      );
      const grossPnl = Number(((exitOptPx - entryOptPx) * qty).toFixed(2));
      const costs = calculateSimulatedCharges({
        segment: 'OPTION',
        side: 'BUY',
        entryPrice: entryOptPx,
        exitPrice: exitOptPx,
        quantity: qty,
        tradeDate: candles[exitIdx].timestamp,
      });
      const netPnl = Number((grossPnl - costs).toFixed(2));

      const tr: FiveYearBacktestTrade = {
        contractProfileId: prof.id,
        contractLabel: prof.label,
        instrument: prof.instrument,
        optionType: optType,
        strike,
        entryTime: entryBar.timestamp,
        exitTime: candles[exitIdx].timestamp,
        direction: sig.dir,
        entryPrice: entryOptPx,
        exitPrice: exitOptPx,
        grossPnl,
        costs,
        netPnl,
        exitReason,
      };
      trades.push(tr);
      allCombinedTrades.push(tr);
      totalHoldingBars += elapsedBars;
      busyUntilIdx = exitIdx;
    }

    let eq = 0;
    let pk = 0;
    let maxDd = 0;
    for (const t of trades) {
      eq += t.netPnl;
      if (eq > pk) pk = eq;
      maxDd = Math.max(maxDd, pk - eq);
    }

    const wins = trades.filter((t) => t.netPnl > 0).length;
    const gp = trades.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
    const gl = Math.abs(trades.filter((t) => t.netPnl <= 0).reduce((s, t) => s + t.netPnl, 0));
    const netPnl = Number(trades.reduce((s, t) => s + t.netPnl, 0).toFixed(2));
    const totalCosts = Number(trades.reduce((s, t) => s + t.costs, 0).toFixed(2));
    const grossPnl = Number(trades.reduce((s, t) => s + t.grossPnl, 0).toFixed(2));
    const splits = buildSplitMetrics(trades);
    const oos = splits.find((s) => s.label === 'Out-of-Sample');

    contractRows.push({
      contractProfileId: prof.id,
      contractLabel: prof.label,
      instrument: prof.instrument,
      expiryCycle: prof.expiryCycle,
      moneyness: prof.moneyness,
      lotSize: latestLotSize,
      totalTrades: trades.length,
      wins,
      winRatePct: trades.length ? Number(((wins / trades.length) * 100).toFixed(1)) : 0,
      grossPnl,
      totalCosts,
      netPnl,
      profitFactor: gl > 0 ? Number((gp / gl).toFixed(2)) : gp > 0 ? 9.99 : 0,
      maxDrawdown: Number(maxDd.toFixed(2)),
      expectancyPerTrade: trades.length ? Number((netPnl / trades.length).toFixed(2)) : 0,
      avgHoldingBars: trades.length ? Number((totalHoldingBars / trades.length).toFixed(1)) : 0,
      oosNetPnl: oos?.netPnl ?? 0,
      oosWinRatePct: oos?.winRatePct ?? 0,
      valuationBasis: 'HISTORICAL_SPOT_BSM_ROLLING_CONTRACT',
    });
  }

  allCombinedTrades.sort((a, b) => a.exitTime.localeCompare(b.exitTime));
  let combEq = 0;
  const combinedEquityCurve: { index: number; timestamp: string; equity: number }[] = [
    { index: 0, timestamp: bundle.periodStart || 'Start', equity: 0 },
  ];
  allCombinedTrades.forEach((tr, idx) => {
    combEq = Number((combEq + tr.netPnl).toFixed(2));
    combinedEquityCurve.push({
      index: idx + 1,
      timestamp: tr.exitTime,
      equity: combEq,
    });
  });

  const sortedByNet = [...contractRows].sort((a, b) => b.netPnl - a.netPnl);
  const combinedWins = allCombinedTrades.filter((t) => t.netPnl > 0).length;
  const combinedNetPnl = Number(allCombinedTrades.reduce((s, t) => s + t.netPnl, 0).toFixed(2));

  return {
    strategyId,
    strategyName: specName,
    dataSource: bundle.source,
    periodStart: bundle.periodStart,
    periodEnd: bundle.periodEnd,
    barsEvaluated: bundle.niftyCandles.length + bundle.bankNiftyCandles.length,
    niftyBarsCount: bundle.niftyCandles.length,
    bankNiftyBarsCount: bundle.bankNiftyCandles.length,
    lotsPerContract,
    slippagePct,
    totalCombinedTrades: allCombinedTrades.length,
    combinedNetPnl,
    combinedWinRatePct: allCombinedTrades.length
      ? Number(((combinedWins / allCombinedTrades.length) * 100).toFixed(1))
      : 0,
    bestContractLabel: sortedByNet[0]?.contractLabel ?? '—',
    worstContractLabel: sortedByNet[sortedByNet.length - 1]?.contractLabel ?? '—',
    activeNfoContractsSampled: bundle.activeOptionSamples.length,
    dataClassification: bundle.provenance.classification,
    isSyntheticOptions: true,
    disclosureNote: bundle.expiredOptionsDisclosure,
    contractRows,
    trades: allCombinedTrades,
    combinedEquityCurve,
    sampleSplits: buildSplitMetrics(allCombinedTrades),
    niftySampleFirstBars: bundle.niftyCandles.slice(0, 5),
    niftySampleLastBars: bundle.niftyCandles.slice(-5),
    bankSampleFirstBars: bundle.bankNiftyCandles.slice(0, 5),
    bankSampleLastBars: bundle.bankNiftyCandles.slice(-5),
  };
}

/**
 * Generates an on-demand advisory Individual Strategy Recommendation for ANY selected strategy
 * (including High-Low Opening Range Classic/Bidirectional and all CORE_V2 / ADDITIONAL strategies).
 * Strictly isolated to the selected strategy; cannot combine strategies or bypass Auto Trade authority.
 */
export function buildIndividualStrategyRecommendation(params: {
  strategyId: IndividualStrategyId | 'high-low-opening-range' | 'high-low-opening-range-bidir';
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  candles: Candle[];
  optionChain: OptionChainRow[];
  isLiveOptions: boolean;
  frontFuture?: FuturesContract;
  expiryLabel?: string;
  dte?: number;
  strategyCapitalBalance?: number;
  optionCandles5m?: Candle[];
  isLiveOptionCandles?: boolean;
  volumeSourceLabel?: string;
  sessionLabel?: string;
}): IndividualStrategyRecommendation {
  const {
    strategyId,
    instrument,
    timeframe,
    candles,
    optionChain,
    isLiveOptions,
    frontFuture,
    expiryLabel,
    dte = 6,
    strategyCapitalBalance = 100000,
    optionCandles5m,
    isLiveOptionCandles = false,
    volumeSourceLabel = 'Exchange Option / Spot Candles',
    sessionLabel = 'Latest Session',
  } = params;

  const generatedAt = new Date().toISOString();
  const lastCandle = candles[candles.length - 1];
  const lotSize = getHistoricalNseLotSize(instrument, lastCandle?.timestamp);
  const closes = candles.map((c) => c.close);
  const lastClose = closes[closes.length - 1] ?? 0;
  const ema9 = computeEmaSeries(closes, 9).at(-1) ?? lastClose;
  const ema21 = computeEmaSeries(closes, 21).at(-1) ?? lastClose;
  const rsi14 = computeRsi14(closes, 14);
  const adx14 = computeAdx14(candles, 14);
  const atr14 = computeAtr14(candles, 14);
  const vwap = computeVwap(candles);
  const regime = classifyRegime(candles);

  const step = instrument === 'NIFTY' ? 50 : 100;
  const atmRow = optionChain.find((r) => r.isAtm) ?? optionChain[Math.floor(optionChain.length / 2)];
  const atmStrike = atmRow?.strike ?? Math.round(lastClose / step) * step;
  const resolvedExpiry = expiryLabel || atmRow?.ce.expiry || null;

  const technicalIndicators: Record<string, string | number | null> = {
    'Spot Close': lastClose > 0 ? Number(lastClose.toFixed(2)) : null,
    'EMA 9': ema9 > 0 ? Number(ema9.toFixed(2)) : null,
    'EMA 21': ema21 > 0 ? Number(ema21.toFixed(2)) : null,
    'RSI (14)': Number(rsi14.toFixed(2)),
    'ADX (14)': Number(adx14.toFixed(2)),
    'ATR (14)': Number(atr14.toFixed(2)),
    'Session VWAP': vwap !== null ? Number(vwap.toFixed(2)) : 'Unavailable (0 vol)',
    'ATM Strike': atmStrike > 0 ? atmStrike : null,
    'ATM CE IV (%)': atmRow ? Number(atmRow.ce.iv.toFixed(2)) : null,
    'ATM PE IV (%)': atmRow ? Number(atmRow.pe.iv.toFixed(2)) : null,
  };

  if (strategyId === 'high-low-opening-range' || strategyId === 'high-low-opening-range-bidir') {
    const isBidir = strategyId === 'high-low-opening-range-bidir';
    const strategyName = isBidir
      ? 'High-Low Opening Range & Volume Profile (Bidirectional)'
      : 'High-Low Opening Range & Volume Profile';
    const completedSpotBars = candles.length > 5 ? candles.slice(0, -1) : candles;
    const spotRangeBars = completedSpotBars.slice(-75);
    const ceOptCandles = optionCandles5m && optionCandles5m.length >= 3 ? optionCandles5m : spotRangeBars;

    const setup = computeHighLowOptionSetup({
      instrument,
      optionType: 'CE',
      strike: atmStrike,
      expiry: resolvedExpiry || 'Current Expiry',
      lotSize,
      sessionLabel,
      spotRangeBars,
      optionCandles5m: ceOptCandles,
      isLiveOptionChain: isLiveOptions,
      isLiveOptionCandles,
      volumeSourceLabel,
      breakoutMode: isBidir ? 'bidirectional' : 'classic-bullish',
    });

    const isBullEntry = setup.stage === 'RETEST_HOLD_ENTRY';
    const isBearEntry = isBidir && setup.stage === 'BEARISH_RETEST_REJECT_ENTRY';
    const peLeg = atmRow?.pe;
    const ceLeg = atmRow?.ce;
    const activeDirection: IndividualStrategyRecommendation['direction'] = isBullEntry
      ? 'BULLISH'
      : isBearEntry
      ? 'BEARISH'
      : 'NO_TRADE';

    const rejectionReasons: string[] = [...(setup.validationWarnings ?? [])];
    if (activeDirection === 'NO_TRADE') {
      rejectionReasons.push(`Current setup stage is ${setup.stage}: ${setup.statusNote}`);
    }
    if (strategyCapitalBalance <= 10000) {
      rejectionReasons.push(
        `Strategy simulated capital balance (₹${strategyCapitalBalance.toLocaleString('en-IN')}) is below safe reserve.`
      );
    }

    const entryPx =
      activeDirection === 'BULLISH'
        ? setup.entryPrice ?? ceLeg?.ltp ?? null
        : activeDirection === 'BEARISH'
        ? peLeg?.ltp ?? setup.entryPrice ?? null
        : null;
    const riskPts = setup.riskPts ?? (entryPx ? Number((entryPx * 0.16).toFixed(2)) : null);
    const stopLoss =
      activeDirection !== 'NO_TRADE' && entryPx && riskPts
        ? Number(Math.max(1, entryPx - riskPts).toFixed(2))
        : setup.stopLoss;
    const targetPrice =
      activeDirection !== 'NO_TRADE' && entryPx && riskPts
        ? Number((entryPx + riskPts * 2).toFixed(2))
        : setup.targetPrice;

    const maxLotsAffordable =
      entryPx && entryPx > 0
        ? Math.max(1, Math.min(2, Math.floor(strategyCapitalBalance / (entryPx * lotSize))))
        : 1;

    return {
      strategyId,
      strategyName,
      instrument,
      timeframe,
      generatedAt,
      direction: activeDirection,
      optionType: activeDirection === 'BULLISH' ? 'CE' : activeDirection === 'BEARISH' ? 'PE' : 'NONE',
      strike: atmStrike > 0 ? atmStrike : null,
      expiry: resolvedExpiry,
      recommendedContract:
        activeDirection === 'BULLISH'
          ? ceLeg?.tradingSymbol || `${instrument} ${atmStrike} CE`
          : activeDirection === 'BEARISH'
          ? peLeg?.tradingSymbol || `${instrument} ${atmStrike} PE`
          : `${instrument} ${atmStrike} CE/PE (No Active Entry)`,
      entryPrice: entryPx,
      entryConditions: [
        'First three completed 5m opening-range bars locked (09:15–09:30 IST).',
        isBidir
          ? 'Breakout above VAH (Bullish CE) or breakdown below VAL (Bearish PE) confirmed on candle close.'
          : 'Breakout above VAH confirmed on completed candle close.',
        'Pullback retest holds Value Area boundary without invalidating POC.',
      ],
      stopLoss,
      targetPrice,
      rewardToRisk:
        entryPx && stopLoss && targetPrice && entryPx > stopLoss
          ? Number(((targetPrice - entryPx) / (entryPx - stopLoss)).toFixed(2))
          : null,
      suggestedLots: activeDirection === 'NO_TRADE' ? 0 : maxLotsAffordable,
      suggestedQuantity: activeDirection === 'NO_TRADE' ? 0 : maxLotsAffordable * lotSize,
      lotSize,
      strategyCapitalBalance,
      technicalIndicators: {
        ...technicalIndicators,
        'OR POC': setup.profile.poc,
        'OR VAH': setup.profile.vah,
        'OR VAL': setup.profile.val,
        'Setup Stage': setup.stage,
      },
      marketRegime: regime,
      supportingEvidence: [
        `Opening Range POC ₹${setup.profile.poc.toFixed(1)}, VAH ₹${setup.profile.vah.toFixed(1)}, VAL ₹${setup.profile.val.toFixed(1)}.`,
        setup.statusNote,
      ],
      rejectionReasons,
      advisoryNotice:
        'Advisory single-strategy recommendation only. Does not execute brokerage orders and cannot override Auto Trade authority.',
    };
  }

  const sig = evaluateIndividualStrategySignal({
    strategyId,
    instrument,
    timeframe,
    candles,
    optionChain,
    isLiveOptions,
    frontFuture,
    expiryLabel: resolvedExpiry ?? undefined,
    dte,
  });

  const spec = INDIVIDUAL_STRATEGY_SPECS.find((s) => s.id === strategyId);
  const direction: IndividualStrategyRecommendation['direction'] =
    sig.bias === 'LONG' ? 'BULLISH' : sig.bias === 'SHORT' ? 'BEARISH' : 'NO_TRADE';

  const rejectionReasons: string[] = [];
  if (sig.blockedReason) rejectionReasons.push(sig.blockedReason);
  if (direction === 'NO_TRADE' && !sig.blockedReason) {
    rejectionReasons.push('Entry rule conditions not met on latest completed candle — holding NO TRADE.');
  }
  if (!isLiveOptions) {
    rejectionReasons.push('Option chain pricing is non-live / BSM estimate; live tick feed required for Auto Trade.');
  }
  if (strategyCapitalBalance <= 10000) {
    rejectionReasons.push(`Strategy capital balance (₹${strategyCapitalBalance.toLocaleString('en-IN')}) is critically low.`);
  }

  const maxLotsAffordable =
    sig.entryPrice && sig.entryPrice > 0
      ? Math.max(1, Math.min(2, Math.floor(strategyCapitalBalance / (sig.entryPrice * lotSize))))
      : 1;

  return {
    strategyId: sig.strategyId,
    strategyName: sig.strategyName,
    instrument,
    timeframe,
    generatedAt,
    direction,
    optionType: sig.optionType,
    strike: sig.strike > 0 ? sig.strike : null,
    expiry: resolvedExpiry,
    recommendedContract: sig.recommendedContract,
    entryPrice: sig.entryPrice,
    entryConditions: spec?.entryRules ?? ['Evaluated against strategy entry criteria'],
    stopLoss: sig.stopLoss,
    targetPrice: sig.targetPrice,
    rewardToRisk: sig.rewardToRisk,
    suggestedLots: direction === 'NO_TRADE' ? 0 : maxLotsAffordable,
    suggestedQuantity: direction === 'NO_TRADE' ? 0 : maxLotsAffordable * lotSize,
    lotSize,
    strategyCapitalBalance,
    technicalIndicators,
    marketRegime: sig.regime,
    supportingEvidence: sig.rationale,
    rejectionReasons,
    advisoryNotice:
      'Advisory single-strategy recommendation only. Does not combine strategies, place real orders, or bypass Auto Trade authority.',
  };
}
