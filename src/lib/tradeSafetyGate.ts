import { getNseSessionStatus } from './marketCalendar';
import type {
  DataProvenance,
  InstrumentSymbol,
  PaperTrade,
  SafetyGateResult,
  StrategyCapitalAccount,
  UserWorkspace,
} from '../types/domain';

export interface SafetyGateInput {
  mode: 'manual' | 'auto';
  instrument: InstrumentSymbol;
  contractSymbol: string;
  segment: 'INDEX' | 'FUTURES' | 'OPTION';
  optionType: 'CE' | 'PE' | 'NONE';
  strike: number;
  expiry: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  lotSize: number;
  entryPrice: number;
  stopLoss: number;
  targetPrice: number;
  strategyTag: string;
  strategyId?: string;
  strategyAccount?: StrategyCapitalAccount;
  isDemoData: boolean;
  allowDemoReplay?: boolean;
  provenance?: DataProvenance;
  existingTrades: PaperTrade[];
  workspace: UserWorkspace;
  auditCriticalBlocked: boolean;
  auditCalculationFailed?: boolean;
  minRewardToRisk?: number;
  openUnrealizedPnl?: number;
  checkServerClock?: boolean;
  nowMs?: number;
}

function getIstDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD
}

/**
 * Centralized Paper-Trade Execution Safety Gate (Phase 9)
 * Enforces contract, lot multiple, SL/TP directional geometry, R:R feasibility,
 * max open lots, max daily paper loss, duplicate position/signal prevention,
 * data freshness/provenance, and independent audit status before any paper order.
 */
export function validatePaperTradeExecution(input: SafetyGateInput): SafetyGateResult {
  const blockedReasons: string[] = [];
  const warnings: string[] = [];
  const rulesEvaluated: string[] = [
    'CONTRACT_AND_EXPIRY',
    'QUANTITY_AND_LOT_STEP',
    'DIRECTIONAL_SL_TP_GEOMETRY',
    'RISK_REWARD_FEASIBILITY',
    'MAX_OPEN_LOTS_LIMIT',
    'MAX_DAILY_LOSS_LIMIT',
    'STRATEGY_CAPITAL_ISOLATION',
    'DUPLICATE_POSITION_SIGNAL_GUARD',
    'DATA_FRESHNESS_AND_PROVENANCE',
    'MARKET_HOURS_ENFORCEMENT',
    'SYSTEM_AUDIT_GATE',
  ];

  // 1. Instrument, Contract, Expiry & Prices
  if (!['NIFTY', 'BANKNIFTY'].includes(input.instrument)) {
    blockedReasons.push(`Unsupported instrument "${input.instrument}". Only NIFTY and BANKNIFTY are permitted.`);
  }
  if (!input.contractSymbol || input.contractSymbol.trim().length < 2) {
    blockedReasons.push('Contract symbol is required and must be at least 2 characters.');
  }
  if (!input.expiry || input.expiry.trim().length < 2) {
    blockedReasons.push('Valid contract expiry is required.');
  }
  if (input.segment === 'OPTION' && !['CE', 'PE'].includes(input.optionType)) {
    blockedReasons.push('Option trade must specify optionType CE or PE.');
  }
  if (input.segment === 'OPTION' && (!Number.isFinite(input.strike) || input.strike <= 0)) {
    blockedReasons.push(`Option trade must specify a valid positive strike (> 0, received ${input.strike}).`);
  }
  if (!Number.isFinite(input.entryPrice) || input.entryPrice <= 0) {
    blockedReasons.push(`Entry price must be finite and > 0 (received ${input.entryPrice}).`);
  }
  if (!Number.isFinite(input.stopLoss) || input.stopLoss <= 0) {
    blockedReasons.push(`Stop-loss price must be finite and > 0 (received ${input.stopLoss}).`);
  }
  if (!Number.isFinite(input.targetPrice) || input.targetPrice <= 0) {
    blockedReasons.push(`Target price must be finite and > 0 (received ${input.targetPrice}).`);
  }

  // 2. Quantity & Lot Multiple
  if (!Number.isFinite(input.lotSize) || input.lotSize < 1) {
    blockedReasons.push(`Invalid lot size (${input.lotSize}). Must be >= 1.`);
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    blockedReasons.push(`Quantity must be > 0 (received ${input.quantity}).`);
  } else if (input.lotSize >= 1 && input.quantity % input.lotSize !== 0) {
    blockedReasons.push(
      `Quantity (${input.quantity}) must be an exact multiple of lot size (${input.lotSize}).`
    );
  }

  // 3 & 4. Directional SL / TP Geometry & R:R Feasibility
  if (
    Number.isFinite(input.entryPrice) &&
    input.entryPrice > 0 &&
    Number.isFinite(input.stopLoss) &&
    input.stopLoss > 0 &&
    Number.isFinite(input.targetPrice) &&
    input.targetPrice > 0
  ) {
    if (input.side === 'BUY') {
      if (input.stopLoss >= input.entryPrice) {
        blockedReasons.push(
          `BUY order invalid geometry: Stop Loss (${input.stopLoss}) must be strictly below Entry (${input.entryPrice}).`
        );
      }
      if (input.targetPrice <= input.entryPrice) {
        blockedReasons.push(
          `BUY order invalid geometry: Target (${input.targetPrice}) must be strictly above Entry (${input.entryPrice}).`
        );
      }
    } else {
      if (input.stopLoss <= input.entryPrice) {
        blockedReasons.push(
          `SELL order invalid geometry: Stop Loss (${input.stopLoss}) must be strictly above Entry (${input.entryPrice}).`
        );
      }
      if (input.targetPrice >= input.entryPrice) {
        blockedReasons.push(
          `SELL order invalid geometry: Target (${input.targetPrice}) must be strictly below Entry (${input.entryPrice}).`
        );
      }
    }

    const riskPts = Math.abs(input.entryPrice - input.stopLoss);
    const rewardPts = Math.abs(input.targetPrice - input.entryPrice);
    const minRr = input.minRewardToRisk ?? 1.0;
    if (riskPts <= 0) {
      blockedReasons.push('Zero distance between Entry and Stop Loss.');
    } else {
      const rr = rewardPts / riskPts;
      if (rr < minRr) {
        blockedReasons.push(
          `Reward-to-Risk ratio (${rr.toFixed(2)}:1) is below minimum safety floor (${minRr.toFixed(1)}:1).`
        );
      } else if (rr < 1.5) {
        warnings.push(`Sub-optimal Reward-to-Risk (${rr.toFixed(2)}:1 < 1.5:1 benchmark).`);
      }
    }
  }

  // 5. Max Open Lots Enforcement
  const activeTrades = input.existingTrades.filter(
    (t) => t.status === 'OPEN' || t.status === 'PARTIAL'
  );
  const currentOpenLots = activeTrades.reduce(
    (sum, t) => sum + Math.max(1, Math.ceil(t.quantity / Math.max(1, t.lotSize))),
    0
  );
  const requestedLots =
    input.lotSize >= 1 && input.quantity > 0 ? Math.ceil(input.quantity / input.lotSize) : 1;

  if (!Number.isFinite(input.workspace.maxOpenLots) || input.workspace.maxOpenLots <= 0) {
    blockedReasons.push('Workspace maxOpenLots limit is invalid or missing; Safety Gate fails closed.');
  } else if (currentOpenLots + requestedLots > input.workspace.maxOpenLots) {
    blockedReasons.push(
      `Max Open Lots limit exceeded: ${currentOpenLots} active + ${requestedLots} new = ${
        currentOpenLots + requestedLots
      } lots > limit ${input.workspace.maxOpenLots}.`
    );
  }

  // 6. Max Daily Paper Loss Enforcement (Fail-Closed on non-finite limits/P&L)
  if (!Number.isFinite(input.workspace.maxDailyPaperLoss) || input.workspace.maxDailyPaperLoss <= 0) {
    blockedReasons.push('Workspace maxDailyPaperLoss limit is invalid or missing; Safety Gate fails closed.');
  } else if (input.openUnrealizedPnl !== undefined && !Number.isFinite(input.openUnrealizedPnl)) {
    blockedReasons.push('Non-finite open unrealized P&L detected; Safety Gate fails closed.');
  } else {
    const todayIst = getIstDateKey(new Date());
    const realizedPnlToday = input.existingTrades
      .filter((t) => t.status !== 'OPEN' && getIstDateKey(t.updatedAt || t.createdAt) === todayIst)
      .reduce((sum, t) => sum + (Number.isFinite(Number(t.netPnl)) ? Number(t.netPnl) : 0), 0);

    const unrealizedLoss = Math.min(0, Number(input.openUnrealizedPnl || 0));
    const effectiveDailyPnl = realizedPnlToday + unrealizedLoss;

    if (-effectiveDailyPnl >= input.workspace.maxDailyPaperLoss) {
      blockedReasons.push(
        `Daily Paper Loss Circuit Breaker tripped: Effective today's P&L ₹${effectiveDailyPnl.toLocaleString(
          'en-IN'
        )} (realized ₹${realizedPnlToday.toLocaleString('en-IN')}, open unrealized ₹${unrealizedLoss.toLocaleString(
          'en-IN'
        )}) breaches limit ₹${input.workspace.maxDailyPaperLoss.toLocaleString('en-IN')}.`
      );
    }
  }

  // 6B. Isolated Strategy Capital & Bankruptcy Enforcement (₹1,00,000 per Strategy)
  if (input.mode === 'auto' && input.strategyAccount) {
    if (input.strategyAccount.isBankrupt || input.strategyAccount.availableBalance <= 0) {
      blockedReasons.push(
        `Strategy "${input.strategyAccount.strategyName}" isolated ₹1,00,000 ledger is bankrupt/exhausted (available ₹${input.strategyAccount.availableBalance.toFixed(
          0
        )}); further auto entries permanently stopped.`
      );
    } else if (
      Number.isFinite(input.entryPrice) &&
      Number.isFinite(input.quantity) &&
      input.entryPrice * input.quantity > input.strategyAccount.availableBalance
    ) {
      blockedReasons.push(
        `Order capital ₹${Math.round(input.entryPrice * input.quantity).toLocaleString(
          'en-IN'
        )} exceeds isolated balance ₹${Math.round(
          input.strategyAccount.availableBalance
        ).toLocaleString('en-IN')} for ${input.strategyAccount.strategyName}.`
      );
    }
  }

  // 7. Duplicate Position / Duplicate Signal Prevention
  const exactActiveMatch = activeTrades.find(
    (t) =>
      (t.contractSymbol === input.contractSymbol ||
        (t.instrument === input.instrument &&
          t.segment === input.segment &&
          t.expiry === input.expiry &&
          t.strike === input.strike &&
          t.optionType === input.optionType)) &&
      t.side === input.side &&
      t.mode === input.mode
  );
  if (exactActiveMatch) {
    if (input.mode === 'auto') {
      blockedReasons.push(
        `Duplicate auto-trade signal blocked: Active ${exactActiveMatch.side} position already open for ${exactActiveMatch.contractSymbol}.`
      );
    } else {
      const ageMs = Date.now() - new Date(exactActiveMatch.createdAt).getTime();
      if (ageMs >= 0 && ageMs < 10_000) {
        blockedReasons.push(
          `Duplicate rapid submission prevented for ${input.contractSymbol} (cooldown 10s).`
        );
      } else {
        warnings.push(
          `Already holding an ${exactActiveMatch.status} ${exactActiveMatch.side} position in ${input.contractSymbol}.`
        );
      }
    }
  }

  // 8. Data Freshness, Market Hours & Provenance Check (Fail-Closed)
  if (input.mode === 'auto' && input.checkServerClock) {
    const nseClock = getNseSessionStatus(input.nowMs ?? Date.now());
    if (!nseClock.isOpen) {
      blockedReasons.push(
        `Auto Paper-Trading entries are restricted to live NSE market hours (09:15–15:30 IST). Current status: ${nseClock.statusReason}.`
      );
    }
  }

  if (!input.provenance) {
    blockedReasons.push(
      'Market data provenance metadata is missing; Safety Gate fails closed to protect fill integrity.'
    );
  } else {
    if (input.provenance.validationStatus === 'UNAVAILABLE') {
      blockedReasons.push(
        `Market data provenance status is UNAVAILABLE (${input.provenance.source}); execution blocked.`
      );
    }
    if (input.provenance.classification === 'LIVE_MARKET_DATA' && input.provenance.isStale) {
      blockedReasons.push(
        `Live market data from ${input.provenance.source} is STALE (${Math.round(
          input.provenance.ageMs / 1000
        )}s old). Execution blocked to protect fill integrity.`
      );
    } else if (input.mode === 'auto') {
      if (input.provenance.classification !== 'LIVE_MARKET_DATA') {
        blockedReasons.push(
          `Auto Paper-Trading strictly requires LIVE_MARKET_DATA (${input.provenance.classification} from ${input.provenance.source} rejected; replay/simulated execution is disabled in Auto mode).`
        );
      } else if (!input.provenance.isMarketOpen) {
        blockedReasons.push(
          `NSE Market is closed; Auto Paper-Trading only executes during active live market sessions.`
        );
      }
    } else if (
      input.provenance.classification === 'HISTORICAL_MARKET_DATA' &&
      !input.provenance.isMarketOpen
    ) {
      warnings.push(
        `NSE market closed — executing manual paper simulation against ${input.provenance.source} (${input.provenance.classification}).`
      );
    }
  }

  if (input.isDemoData || input.provenance?.classification === 'SIMULATED_DATA') {
    if (input.mode === 'auto') {
      blockedReasons.push(
        'Auto paper-trading strictly forbids SIMULATED_DATA / demo replay execution; live market data is mandatory.'
      );
    } else if (!input.allowDemoReplay) {
      blockedReasons.push(
        'Manual paper-trading blocked on SIMULATED_DATA until explicit Simulation / Replay acknowledgment is enabled.'
      );
    } else {
      warnings.push('Using simulated/demo pricing — results are non-live simulation only.');
    }
  }

  // 9. System Audit Gate Status Check
  if (input.auditCalculationFailed) {
    blockedReasons.push(
      'Core quantitative calculation audit check FAILED. Resolve audit failures before placing paper orders.'
    );
  }
  if (input.mode === 'auto' && input.auditCriticalBlocked) {
    blockedReasons.push(
      'Independent System Audit has critical auto-trading blocks active. Check System Audit module for remediation.'
    );
  }

  return {
    allowed: blockedReasons.length === 0,
    blockedReasons,
    warnings,
    checkedAt: new Date().toISOString(),
    rulesEvaluated,
  };
}

/**
 * Enforces strict NSE market-hours-only exits for Auto Paper-Trading.
 * Auto trades may ONLY be entered and exited during live NSE market hours (09:15-15:30 IST).
 */
export function validateAutoTradeExit(params: {
  mode: 'manual' | 'auto';
  contractSymbol: string;
  exitPrice: number;
  provenance?: DataProvenance;
  checkServerClock?: boolean;
  nowMs?: number;
}): SafetyGateResult {
  const blockedReasons: string[] = [];
  const warnings: string[] = [];
  const rulesEvaluated = ['EXIT_PRICE_FINITE', 'AUTO_EXIT_MARKET_HOURS', 'AUTO_EXIT_DATA_PROVENANCE'];

  if (!Number.isFinite(params.exitPrice) || params.exitPrice <= 0) {
    blockedReasons.push(`Exit price must be finite and > 0 (received ${params.exitPrice}).`);
  }

  if (params.mode === 'auto') {
    if (params.checkServerClock !== false) {
      const nseClock = getNseSessionStatus(params.nowMs ?? Date.now());
      if (!nseClock.isOpen) {
        blockedReasons.push(
          `Auto Paper-Trading exits are strictly permitted only during NSE market hours (09:15–15:30 IST). Position "${params.contractSymbol}" remains open until market open (${nseClock.statusReason}).`
        );
      }
    }
    if (!params.provenance) {
      blockedReasons.push('Market data provenance is required for Auto Paper-Trade exits.');
    } else {
      if (params.provenance.classification !== 'LIVE_MARKET_DATA') {
        blockedReasons.push(
          `Auto Paper-Trade exit requires LIVE_MARKET_DATA (received ${params.provenance.classification}).`
        );
      }
      if (!params.provenance.isMarketOpen) {
        blockedReasons.push('NSE Market is closed; Auto Paper-Trade exits are blocked outside market hours.');
      }
      if (params.provenance.isStale) {
        blockedReasons.push(
          `Live market data from ${params.provenance.source} is STALE (${Math.round(
            params.provenance.ageMs / 1000
          )}s); exit deferred until fresh quote arrives.`
        );
      }
    }
  }

  return {
    allowed: blockedReasons.length === 0,
    blockedReasons,
    warnings,
    checkedAt: new Date().toISOString(),
    rulesEvaluated,
  };
}

