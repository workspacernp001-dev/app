import React, { useState } from 'react';
import type {
  Candle,
  FairValueGap,
  FibonacciAnalysis,
  HighLowOptionSetup,
  LiquiditySweep,
  MacdOutput,
  OptionChainRow,
  SupplyDemandZone,
} from '../../types/domain';
import { computeEmaSeries } from '../../lib/quantEngine';

export function CandlestickChart({
  candles,
  height = 300,
  showVwap = true,
  showEma = true,
  supplyZones = [],
  demandZones = [],
  fvgs = [],
  fibonacci,
  liquiditySweeps = [],
  showSd = false,
  showFvg = false,
  showFib = false,
  showSweeps = false,
}: {
  candles: Candle[];
  height?: number;
  showVwap?: boolean;
  showEma?: boolean;
  supplyZones?: SupplyDemandZone[];
  demandZones?: SupplyDemandZone[];
  fvgs?: FairValueGap[];
  fibonacci?: FibonacciAnalysis;
  liquiditySweeps?: LiquiditySweep[];
  showSd?: boolean;
  showFvg?: boolean;
  showFib?: boolean;
  showSweeps?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 820;
  const padLeft = 14;
  const padRight = 64;
  const padTop = 16;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  if (!candles.length) {
    return (
      <div className="h-64 flex items-center justify-center text-sm text-slate-500">
        No candle data available for this timeframe.
      </div>
    );
  }

  const closes = candles.map((c) => c.close);
  const ema9 = computeEmaSeries(closes, 9);
  const ema21 = computeEmaSeries(closes, 21);

  const minPrice = Math.min(...candles.map((c) => c.low));
  const maxPrice = Math.max(...candles.map((c) => c.high));
  const priceSpan = Math.max(maxPrice - minPrice, 0.5);
  const yMin = minPrice - priceSpan * 0.06;
  const yMax = maxPrice + priceSpan * 0.06;
  const yDecimals = yMax < 1000 ? 2 : 0;

  const toX = (i: number) => padLeft + ((i + 0.5) / candles.length) * plotW;
  const toY = (p: number) => padTop + ((yMax - p) / (yMax - yMin)) * plotH;

  const barW = Math.max(1.5, Math.min(10, (plotW / candles.length) * 0.62));
  const yTicks = Array.from({ length: 5 }, (_, idx) => yMin + ((yMax - yMin) * idx) / 4);

  const buildLinePath = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(' ');

  const hovered = hoverIdx !== null ? candles[hoverIdx] : candles[candles.length - 1];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
        <div className="flex flex-wrap items-center gap-4">
          <span>T: {hovered.timestamp}</span>
          <span>O: {hovered.open.toFixed(2)}</span>
          <span>H: {hovered.high.toFixed(2)}</span>
          <span>L: {hovered.low.toFixed(2)}</span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            C: {hovered.close.toFixed(2)}
          </span>
          {hovered.vwap !== undefined && hovered.vwap !== null && <span>VWAP: {hovered.vwap.toFixed(2)}</span>}
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          {showEma && (
            <>
              <span className="text-sky-600 dark:text-sky-400">— EMA 9</span>
              <span className="text-amber-600 dark:text-amber-400">— EMA 21</span>
            </>
          )}
          {showVwap && <span className="text-indigo-600 dark:text-indigo-400">-- VWAP</span>}
        </div>
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto select-none"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {yTicks.map((tick, idx) => {
            const y = toY(tick);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeDasharray="3 3"
                />
                <text
                  x={width - padRight + 6}
                  y={y + 4}
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                >
                  {tick.toFixed(yDecimals)}
                </text>
              </g>
            );
          })}

          {/* Supply & Demand Zone Bands */}
          {showSd &&
            [...demandZones, ...supplyZones].map((z) => {
              const clampedHigh = Math.min(yMax, Math.max(yMin, z.high));
              const clampedLow = Math.min(yMax, Math.max(yMin, z.low));
              if (clampedHigh <= yMin || clampedLow >= yMax) return null;
              const yTop = toY(clampedHigh);
              const yBot = toY(clampedLow);
              const rectH = Math.max(3, yBot - yTop);
              const isDemand = z.type === 'DEMAND';
              return (
                <g key={z.id}>
                  <rect
                    x={padLeft}
                    y={yTop}
                    width={plotW}
                    height={rectH}
                    className={
                      isDemand
                        ? 'fill-emerald-500/12 stroke-emerald-500/45'
                        : 'fill-rose-500/12 stroke-rose-500/45'
                    }
                    strokeWidth={0.8}
                  />
                  <text
                    x={padLeft + 4}
                    y={Math.max(padTop + 10, yTop + 9)}
                    className={
                      isDemand
                        ? 'fill-emerald-700 dark:fill-emerald-400 text-[9px] font-mono'
                        : 'fill-rose-700 dark:fill-rose-400 text-[9px] font-mono'
                    }
                  >
                    {isDemand ? 'Demand' : 'Supply'} {z.low.toFixed(0)}–{z.high.toFixed(0)}
                  </text>
                </g>
              );
            })}

          {/* Fair Value Gap Bands */}
          {showFvg &&
            fvgs.map((f) => {
              const clampedHigh = Math.min(yMax, Math.max(yMin, f.high));
              const clampedLow = Math.min(yMax, Math.max(yMin, f.low));
              if (clampedHigh <= yMin || clampedLow >= yMax) return null;
              const yTop = toY(clampedHigh);
              const yBot = toY(clampedLow);
              const rectH = Math.max(3, yBot - yTop);
              const isBull = f.type === 'BULLISH_FVG';
              return (
                <g key={f.id}>
                  <rect
                    x={padLeft + plotW * 0.25}
                    y={yTop}
                    width={plotW * 0.75}
                    height={rectH}
                    className={
                      isBull
                        ? 'fill-sky-500/12 stroke-sky-500/50'
                        : 'fill-amber-500/12 stroke-amber-500/50'
                    }
                    strokeDasharray="3 2"
                    strokeWidth={0.8}
                  />
                  <text
                    x={width - padRight - 4}
                    y={Math.max(padTop + 10, yTop + 9)}
                    textAnchor="end"
                    className={
                      isBull
                        ? 'fill-sky-700 dark:fill-sky-400 text-[9px] font-mono'
                        : 'fill-amber-700 dark:fill-amber-400 text-[9px] font-mono'
                    }
                  >
                    {isBull ? '+FVG' : '-FVG'} {f.sizePts.toFixed(0)}p
                  </text>
                </g>
              );
            })}

          {/* Fibonacci Retracement Levels */}
          {showFib &&
            fibonacci &&
            fibonacci.levels
              .filter((l) => !l.isExtension && [0, 0.382, 0.5, 0.618, 0.786, 1].includes(l.ratio))
              .map((lvl) => {
                if (lvl.price < yMin || lvl.price > yMax) return null;
                const y = toY(lvl.price);
                return (
                  <g key={lvl.label}>
                    <line
                      x1={padLeft}
                      x2={width - padRight}
                      y1={y}
                      y2={y}
                      className={
                        lvl.isGoldenPocket
                          ? 'stroke-amber-500/75 dark:stroke-amber-400/75'
                          : 'stroke-violet-400/55 dark:stroke-violet-500/55'
                      }
                      strokeDasharray={lvl.isGoldenPocket ? '5 3' : '2 3'}
                      strokeWidth={lvl.isGoldenPocket ? 1.2 : 0.9}
                    />
                    <text
                      x={padLeft + 4}
                      y={y - 2}
                      className={
                        lvl.isGoldenPocket
                          ? 'fill-amber-700 dark:fill-amber-300 text-[9px] font-mono font-semibold'
                          : 'fill-violet-700 dark:fill-violet-300 text-[9px] font-mono'
                      }
                    >
                      Fib {lvl.label} ({lvl.price.toFixed(0)})
                    </text>
                  </g>
                );
              })}

          {candles.map((c, i) => {
            const x = toX(i);
            const isUp = c.close >= c.open;
            const bodyTop = toY(Math.max(c.open, c.close));
            const bodyBot = toY(Math.min(c.open, c.close));
            const bodyH = Math.max(1.5, bodyBot - bodyTop);
            const colorClass = isUp
              ? 'fill-emerald-600 stroke-emerald-600 dark:fill-emerald-500 dark:stroke-emerald-500'
              : 'fill-rose-600 stroke-rose-600 dark:fill-rose-500 dark:stroke-rose-500';
            return (
              <g key={i} onMouseEnter={() => setHoverIdx(i)} className="cursor-crosshair">
                <rect
                  x={x - plotW / candles.length / 2}
                  y={padTop}
                  width={plotW / candles.length}
                  height={plotH}
                  fill="transparent"
                />
                {hoverIdx === i && (
                  <line
                    x1={x}
                    x2={x}
                    y1={padTop}
                    y2={padTop + plotH}
                    className="stroke-slate-400/50 dark:stroke-slate-600/50"
                    strokeDasharray="2 2"
                  />
                )}
                <line x1={x} x2={x} y1={toY(c.high)} y2={toY(c.low)} className={colorClass} strokeWidth={1.2} />
                <rect
                  x={x - barW / 2}
                  y={bodyTop}
                  width={barW}
                  height={bodyH}
                  className={colorClass}
                  rx={0.5}
                />
              </g>
            );
          })}

          {showVwap && candles.every((c) => c.vwap !== undefined && c.vwap !== null) && (
            <path
              d={buildLinePath(candles.map((c) => c.vwap as number))}
              fill="none"
              className="stroke-indigo-600 dark:stroke-indigo-400"
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
          )}

          {showEma && (
            <>
              <path
                d={buildLinePath(ema9)}
                fill="none"
                className="stroke-sky-600 dark:stroke-sky-400"
                strokeWidth={1.5}
              />
              <path
                d={buildLinePath(ema21)}
                fill="none"
                className="stroke-amber-600 dark:stroke-amber-400"
                strokeWidth={1.5}
              />
            </>
          )}

          {/* Liquidity Sweep Markers */}
          {showSweeps &&
            liquiditySweeps.map((sw) => {
              const barIdx = candles.findIndex((c) => c.timestamp === sw.timestamp);
              if (barIdx < 0) return null;
              const cx = toX(barIdx);
              const cy = toY(sw.wickExtreme);
              const isBsl = sw.side === 'BSL';
              return (
                <g key={sw.id}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={3.5}
                    className={
                      isBsl
                        ? 'fill-rose-500 stroke-white dark:stroke-slate-900'
                        : 'fill-emerald-500 stroke-white dark:stroke-slate-900'
                    }
                    strokeWidth={1}
                  />
                  <text
                    x={cx}
                    y={isBsl ? Math.max(padTop + 10, cy - 6) : Math.min(height - padBottom - 4, cy + 12)}
                    textAnchor="middle"
                    className={
                      isBsl
                        ? 'fill-rose-700 dark:fill-rose-400 text-[9px] font-mono font-semibold'
                        : 'fill-emerald-700 dark:fill-emerald-400 text-[9px] font-mono font-semibold'
                    }
                  >
                    {sw.side}
                  </text>
                </g>
              );
            })}

          {/* X-axis sparse labels */}
          {candles
            .filter((_, i) => i % Math.max(1, Math.floor(candles.length / 7)) === 0)
            .map((c, idx) => {
              const origIdx = candles.indexOf(c);
              return (
                <text
                  key={idx}
                  x={toX(origIdx)}
                  y={height - 6}
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                >
                  {c.timestamp}
                </text>
              );
            })}
        </svg>
      </div>
    </div>
  );
}

export function OptionOiChart({
  rows,
  isLive = false,
}: {
  rows: OptionChainRow[];
  isLive?: boolean;
}) {
  const maxOi = Math.max(...rows.flatMap((r) => [r.ce.oi, r.pe.oi]), 1);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
        <span>Strike-wise Open Interest ({isLive ? 'Live NSE' : 'DEMO'})</span>
        <div className="flex items-center gap-4 font-mono">
          <span className="text-rose-600 dark:text-rose-400">Call OI (Resistance)</span>
          <span className="text-emerald-600 dark:text-emerald-400">Put OI (Support)</span>
        </div>
      </div>
      <div className="space-y-1.5">
        {rows.map((r) => {
          const cePct = (r.ce.oi / maxOi) * 100;
          const pePct = (r.pe.oi / maxOi) * 100;
          return (
            <div
              key={r.strike}
              className={`grid grid-cols-[1fr_76px_1fr] items-center gap-2 text-xs font-mono py-0.5 ${
                r.isAtm ? 'bg-slate-100 dark:bg-slate-800/70 rounded px-1' : ''
              }`}
            >
              <div className="flex items-center justify-end gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {(r.ce.oi / 100000).toFixed(1)}L
                </span>
                <div className="w-full max-w-[200px] h-2.5 bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden flex justify-end">
                  <div className="h-full bg-rose-500/80" style={{ width: `${cePct}%` }} />
                </div>
              </div>
              <div className="text-center font-semibold text-slate-800 dark:text-slate-200">
                {r.strike}
              </div>
              <div className="flex items-center gap-2">
                <div className="w-full max-w-[200px] h-2.5 bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                  <div className="h-full bg-emerald-500/80" style={{ width: `${pePct}%` }} />
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {(r.pe.oi / 100000).toFixed(1)}L
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PayoffChart({
  spot,
  strike,
  optionType,
  premium,
  side,
  lotSize,
}: {
  spot: number;
  strike: number;
  optionType: 'CE' | 'PE';
  premium: number;
  side: 'BUY' | 'SELL';
  lotSize: number;
}) {
  const width = 640;
  const height = 220;
  const padL = 62;
  const padR = 20;
  const padT = 16;
  const padB = 28;
  const rangePct = 0.04;
  const minSpot = spot * (1 - rangePct);
  const maxSpot = spot * (1 + rangePct);
  const steps = 40;

  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const s = minSpot + ((maxSpot - minSpot) * i) / steps;
    const intrinsic = optionType === 'CE' ? Math.max(0, s - strike) : Math.max(0, strike - s);
    const unitPnl = side === 'BUY' ? intrinsic - premium : premium - intrinsic;
    return { s, pnl: unitPnl * lotSize };
  });

  const minPnl = Math.min(...points.map((p) => p.pnl), -1000);
  const maxPnl = Math.max(...points.map((p) => p.pnl), 1000);
  const span = Math.max(maxPnl - minPnl, 100);
  const yMin = minPnl - span * 0.08;
  const yMax = maxPnl + span * 0.08;

  const toX = (s: number) => padL + ((s - minSpot) / (maxSpot - minSpot)) * (width - padL - padR);
  const toY = (pnl: number) => padT + ((yMax - pnl) / (yMax - yMin)) * (height - padT - padB);
  const zeroY = toY(0);

  const path = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(p.s).toFixed(1)},${toY(p.pnl).toFixed(1)}`)
    .join(' ');

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
      <line
        x1={padL}
        x2={width - padR}
        y1={zeroY}
        y2={zeroY}
        className="stroke-slate-300 dark:stroke-slate-700"
        strokeDasharray="4 3"
      />
      <line
        x1={toX(spot)}
        x2={toX(spot)}
        y1={padT}
        y2={height - padB}
        className="stroke-sky-500/60"
        strokeDasharray="3 3"
      />
      <path d={path} fill="none" className="stroke-slate-900 dark:stroke-slate-100" strokeWidth={2} />
      <text x={8} y={zeroY + 4} className="fill-slate-500 text-[10px] font-mono">
        ₹0
      </text>
      <text x={8} y={padT + 10} className="fill-emerald-600 dark:fill-emerald-400 text-[10px] font-mono">
        +₹{Math.round(yMax)}
      </text>
      <text x={8} y={height - padB} className="fill-rose-600 dark:fill-rose-400 text-[10px] font-mono">
        ₹{Math.round(yMin)}
      </text>
      <text
        x={toX(spot)}
        y={height - 6}
        textAnchor="middle"
        className="fill-sky-600 dark:fill-sky-400 text-[10px] font-mono"
      >
        Spot {spot.toFixed(0)}
      </text>
    </svg>
  );
}

export function EquityCurveChart({
  data,
}: {
  data: { index: number; timestamp: string; equity: number }[];
}) {
  if (!data.length) {
    return (
      <div className="h-44 flex items-center justify-center text-sm text-slate-500">
        Run a simulation to view the equity curve.
      </div>
    );
  }
  const width = 760;
  const height = 210;
  const padL = 64;
  const padR = 18;
  const padT = 16;
  const padB = 26;

  const vals = data.map((d) => d.equity);
  const minVal = Math.min(0, ...vals);
  const maxVal = Math.max(0, ...vals);
  const span = Math.max(maxVal - minVal, 100);
  const yMin = minVal - span * 0.08;
  const yMax = maxVal + span * 0.08;

  const toX = (i: number) =>
    padL + (i / Math.max(1, data.length - 1)) * (width - padL - padR);
  const toY = (v: number) => padT + ((yMax - v) / (yMax - yMin)) * (height - padT - padB);
  const zeroY = toY(0);

  const path = data
    .map((d, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(d.equity).toFixed(1)}`)
    .join(' ');

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
      <line
        x1={padL}
        x2={width - padR}
        y1={zeroY}
        y2={zeroY}
        className="stroke-slate-300 dark:stroke-slate-700"
        strokeDasharray="4 3"
      />
      <path d={path} fill="none" className="stroke-sky-600 dark:stroke-sky-400" strokeWidth={2} />
      <text x={8} y={padT + 10} className="fill-slate-500 text-[10px] font-mono">
        ₹{Math.round(yMax)}
      </text>
      <text x={8} y={zeroY + 4} className="fill-slate-500 text-[10px] font-mono">
        ₹0
      </text>
      <text x={8} y={height - padB} className="fill-slate-500 text-[10px] font-mono">
        ₹{Math.round(yMin)}
      </text>
    </svg>
  );
}

export function MacdChart({
  macd,
  height = 145,
}: {
  macd: MacdOutput;
  height?: number;
}) {
  const series = macd.series;
  if (!series.length) {
    return (
      <div className="h-32 flex items-center justify-center text-xs text-slate-500">
        Insufficient candles for MACD (12, 26, 9).
      </div>
    );
  }

  const width = 820;
  const padLeft = 14;
  const padRight = 64;
  const padTop = 12;
  const padBottom = 16;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allVals = series.flatMap((p) => [p.macd, p.signal, p.histogram, 0]);
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const span = Math.max(maxVal - minVal, 1);
  const yMin = minVal - span * 0.1;
  const yMax = maxVal + span * 0.1;

  const toX = (i: number) => padLeft + ((i + 0.5) / series.length) * plotW;
  const toY = (v: number) => padTop + ((yMax - v) / (yMax - yMin)) * plotH;
  const zeroY = toY(0);
  const barW = Math.max(1.5, Math.min(8, (plotW / series.length) * 0.58));

  const buildPath = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(' ');

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
        <div className="flex items-center gap-4 text-slate-600 dark:text-slate-400">
          <span className="font-sans font-medium text-slate-800 dark:text-slate-200">
            MACD (12, 26, 9)
          </span>
          <span className="text-sky-600 dark:text-sky-400">MACD: {macd.macd.toFixed(2)}</span>
          <span className="text-amber-600 dark:text-amber-400">Signal: {macd.signal.toFixed(2)}</span>
          <span
            className={
              macd.histogram >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }
          >
            Hist: {macd.histogram >= 0 ? `+${macd.histogram.toFixed(2)}` : macd.histogram.toFixed(2)}
          </span>
        </div>
        <span
          className={`text-[11px] font-semibold ${
            macd.bias.includes('BULLISH')
              ? 'text-emerald-600 dark:text-emerald-400'
              : macd.bias.includes('BEARISH')
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-slate-500'
          }`}
        >
          {macd.bias.replace(/_/g, ' ')}
        </span>
      </div>

      <div className="w-full overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto select-none">
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={zeroY}
            y2={zeroY}
            className="stroke-slate-300 dark:stroke-slate-700"
            strokeDasharray="3 3"
          />
          {series.map((pt, i) => {
            const x = toX(i);
            const yVal = toY(pt.histogram);
            const top = Math.min(zeroY, yVal);
            const h = Math.max(1, Math.abs(zeroY - yVal));
            return (
              <rect
                key={i}
                x={x - barW / 2}
                y={top}
                width={barW}
                height={h}
                className={
                  pt.histogram >= 0
                    ? 'fill-emerald-500/60 dark:fill-emerald-500/50'
                    : 'fill-rose-500/60 dark:fill-rose-500/50'
                }
              />
            );
          })}
          <path
            d={buildPath(series.map((p) => p.macd))}
            fill="none"
            className="stroke-sky-600 dark:stroke-sky-400"
            strokeWidth={1.5}
          />
          <path
            d={buildPath(series.map((p) => p.signal))}
            fill="none"
            className="stroke-amber-600 dark:stroke-amber-400"
            strokeWidth={1.3}
          />
          <text
            x={width - padRight + 6}
            y={padTop + 8}
            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
          >
            {yMax.toFixed(1)}
          </text>
          <text
            x={width - padRight + 6}
            y={zeroY + 3}
            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
          >
            0.0
          </text>
          <text
            x={width - padRight + 6}
            y={height - padBottom}
            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
          >
            {yMin.toFixed(1)}
          </text>
        </svg>
      </div>
    </div>
  );
}

export function OptionVolumeProfileChart({
  setup,
  height = 310,
}: {
  setup: HighLowOptionSetup;
  height?: number;
}) {
  const candles = setup.optionCandles5m;
  const { profile } = setup;
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!candles.length) {
    return (
      <div className="h-64 flex items-center justify-center text-sm text-slate-500">
        No 5-minute option candles available for this session.
      </div>
    );
  }

  const width = 860;
  const padLeft = 14;
  const profileWidth = 112;
  const padRight = 64;
  const padTop = 16;
  const padBottom = 26;
  const candlePlotW = width - padLeft - profileWidth - padRight - 10;
  const profileXStart = padLeft + candlePlotW + 8;
  const plotH = height - padTop - padBottom;

  const priceCandidates: number[] = [];
  for (const c of candles) {
    priceCandidates.push(c.low, c.high);
  }
  if (profile.rangeLow > 0) priceCandidates.push(profile.rangeLow);
  if (profile.rangeHigh > 0) priceCandidates.push(profile.rangeHigh);
  if (setup.targetPrice != null) priceCandidates.push(setup.targetPrice);
  if (setup.stopLoss != null) priceCandidates.push(setup.stopLoss);

  const rawMin = Math.min(...priceCandidates);
  const rawMax = Math.max(...priceCandidates);
  const span = Math.max(rawMax - rawMin, 2);
  const minPrice = rawMin - span * 0.06;
  const maxPrice = rawMax + span * 0.06;

  const toX = (i: number) => padLeft + ((i + 0.5) / candles.length) * candlePlotW;
  const toY = (p: number) => padTop + ((maxPrice - p) / (maxPrice - minPrice)) * plotH;
  const candleWidth = Math.max(3, Math.min(11, (candlePlotW / candles.length) * 0.62));
  const maxBinVol = Math.max(...profile.bins.map((b) => b.volume), 1);

  const activeCandle = hoverIdx !== null ? candles[hoverIdx] : candles[candles.length - 1];
  const openRangeEndX =
    candles.length >= 3
      ? padLeft + (3 / candles.length) * candlePlotW
      : padLeft + candlePlotW;

  const breakoutIdx = setup.breakoutBarTs
    ? candles.findIndex((c) => c.timestamp === setup.breakoutBarTs)
    : -1;
  const retestIdx = setup.retestBarTs
    ? candles.findIndex((c) => c.timestamp === setup.retestBarTs)
    : -1;

  const yTicks = Array.from({ length: 5 }, (_, idx) => {
    const val = minPrice + ((maxPrice - minPrice) * idx) / 4;
    return { val, y: toY(val) };
  });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-slate-900 dark:text-slate-100 font-semibold">
            {activeCandle.timestamp}
          </span>
          <span>O {activeCandle.open.toFixed(1)}</span>
          <span>H {activeCandle.high.toFixed(1)}</span>
          <span>L {activeCandle.low.toFixed(1)}</span>
          <span>C {activeCandle.close.toFixed(1)}</span>
          <span className="text-sky-600 dark:text-sky-400">
            70% VA: {profile.val.toFixed(1)}–{profile.vah.toFixed(1)}
          </span>
          <span className="text-amber-600 dark:text-amber-400">
            POC: {profile.poc.toFixed(1)}
          </span>
        </div>
        <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
          15m Open Range + 5m Volume Profile
        </span>
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto select-none"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Y-axis grid */}
          {yTicks.map((t, i) => (
            <g key={i}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={t.y}
                y2={t.y}
                className="stroke-slate-200 dark:stroke-slate-800/80"
                strokeDasharray="2 3"
              />
              <text
                x={width - padRight + 6}
                y={t.y + 3}
                className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
              >
                {t.val.toFixed(1)}
              </text>
            </g>
          ))}

          {/* First 15-minute Opening Range shaded window (first 3 x 5m bars) */}
          <rect
            x={padLeft}
            y={padTop}
            width={Math.max(4, openRangeEndX - padLeft)}
            height={plotH}
            className="fill-slate-400/10 dark:fill-slate-500/10"
          />
          <line
            x1={openRangeEndX}
            x2={openRangeEndX}
            y1={padTop}
            y2={height - padBottom}
            className="stroke-slate-400/50 dark:stroke-slate-600/70"
            strokeDasharray="3 3"
          />
          <text
            x={padLeft + 4}
            y={padTop + 11}
            className="fill-slate-500 dark:fill-slate-400 text-[9px] font-mono"
          >
            15m Open Range
          </text>

          {/* 70% Value Area Band (VAL - VAH) */}
          {profile.vah > profile.val && (
            <g>
              <rect
                x={padLeft}
                y={toY(profile.vah)}
                width={candlePlotW + profileWidth + 8}
                height={Math.max(2, toY(profile.val) - toY(profile.vah))}
                className="fill-sky-500/10 dark:fill-sky-400/10"
              />
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={toY(profile.vah)}
                y2={toY(profile.vah)}
                className="stroke-sky-500/80"
                strokeWidth={1.2}
                strokeDasharray="4 3"
              />
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={toY(profile.val)}
                y2={toY(profile.val)}
                className="stroke-sky-500/50"
                strokeWidth={1}
                strokeDasharray="3 4"
              />
              <text
                x={padLeft + 4}
                y={toY(profile.vah) - 3}
                className="fill-sky-600 dark:fill-sky-400 text-[9px] font-mono"
              >
                VAH {profile.vah.toFixed(1)}
              </text>
              <text
                x={padLeft + 4}
                y={toY(profile.val) + 10}
                className="fill-sky-600/80 dark:fill-sky-400/80 text-[9px] font-mono"
              >
                VAL {profile.val.toFixed(1)}
              </text>
            </g>
          )}

          {/* Point of Control (POC) Line */}
          {profile.poc > 0 && (
            <g>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={toY(profile.poc)}
                y2={toY(profile.poc)}
                className="stroke-amber-500"
                strokeWidth={1.5}
                strokeDasharray="5 3"
              />
              <text
                x={candlePlotW - 58}
                y={toY(profile.poc) - 4}
                className="fill-amber-600 dark:fill-amber-400 text-[9px] font-mono font-semibold"
              >
                POC {profile.poc.toFixed(1)}
              </text>
            </g>
          )}

          {/* Setup Entry & 2:1 Target Lines if Triggered */}
          {setup.entryPrice !== null && (
            <line
              x1={padLeft}
              x2={candlePlotW + padLeft}
              y1={toY(setup.entryPrice)}
              y2={toY(setup.entryPrice)}
              className="stroke-indigo-500"
              strokeWidth={1.2}
              strokeDasharray="2 2"
            />
          )}
          {setup.targetPrice !== null && (
            <g>
              <line
                x1={padLeft}
                x2={candlePlotW + padLeft}
                y1={toY(setup.targetPrice)}
                y2={toY(setup.targetPrice)}
                className="stroke-emerald-500"
                strokeWidth={1.4}
                strokeDasharray="4 2"
              />
              <text
                x={padLeft + 4}
                y={toY(setup.targetPrice) - 3}
                className="fill-emerald-600 dark:fill-emerald-400 text-[9px] font-mono font-semibold"
              >
                2:1 TP {setup.targetPrice.toFixed(1)}
              </text>
            </g>
          )}

          {/* 5-Minute Option Candlesticks */}
          {candles.map((c, i) => {
            const x = toX(i);
            const isUp = c.close >= c.open;
            const yHigh = toY(c.high);
            const yLow = toY(c.low);
            const yOpen = toY(c.open);
            const yClose = toY(c.close);
            const bodyTop = Math.min(yOpen, yClose);
            const bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));
            const colorClass = isUp
              ? 'fill-emerald-500 stroke-emerald-500'
              : 'fill-rose-500 stroke-rose-500';

            return (
              <g
                key={c.timestamp + i}
                onMouseEnter={() => setHoverIdx(i)}
                className="cursor-crosshair"
              >
                <line x1={x} x2={x} y1={yHigh} y2={yLow} className={colorClass} strokeWidth={1.1} />
                <rect
                  x={x - candleWidth / 2}
                  y={bodyTop}
                  width={candleWidth}
                  height={bodyHeight}
                  className={colorClass}
                  rx={0.5}
                />
                {i === breakoutIdx && (
                  <g>
                    <circle cx={x} cy={yHigh - 7} r={3.5} className="fill-sky-500" />
                    <text
                      x={x}
                      y={yHigh - 13}
                      textAnchor="middle"
                      className="fill-sky-600 dark:fill-sky-400 text-[8px] font-mono font-semibold"
                    >
                      BO
                    </text>
                  </g>
                )}
                {i === retestIdx && (
                  <g>
                    <circle cx={x} cy={yLow + 8} r={4} className="fill-emerald-500" />
                    <text
                      x={x}
                      y={yLow + 18}
                      textAnchor="middle"
                      className="fill-emerald-600 dark:fill-emerald-400 text-[8px] font-mono font-semibold"
                    >
                      ENTRY
                    </text>
                  </g>
                )}
                <rect
                  x={x - candlePlotW / candles.length / 2}
                  y={padTop}
                  width={candlePlotW / candles.length}
                  height={plotH}
                  fill="transparent"
                />
              </g>
            );
          })}

          {/* Horizontal Volume Profile Histogram Bins on Right Side */}
          <line
            x1={profileXStart}
            x2={profileXStart}
            y1={padTop}
            y2={height - padBottom}
            className="stroke-slate-300 dark:stroke-slate-700"
          />
          <text
            x={profileXStart + 4}
            y={padTop + 11}
            className="fill-slate-500 dark:fill-slate-400 text-[9px] font-mono"
          >
            Vol Profile (70% VA)
          </text>
          {profile.bins.map((bin, idx) => {
            const yTop = toY(bin.high);
            const yBot = toY(bin.low);
            const barH = Math.max(1.5, Math.abs(yBot - yTop) - 0.8);
            const barW = Math.max(2, (bin.volume / maxBinVol) * (profileWidth - 6));
            const binClass = bin.isPoc
              ? 'fill-amber-500/85'
              : bin.inValueArea
              ? 'fill-sky-500/65 dark:fill-sky-400/65'
              : 'fill-slate-400/35 dark:fill-slate-600/45';

            return (
              <rect
                key={idx}
                x={profileXStart + 2}
                y={Math.min(yTop, yBot)}
                width={barW}
                height={barH}
                className={binClass}
                rx={0.5}
              />
            );
          })}

          {/* X-axis labels */}
          {[0, Math.floor(candles.length / 2), candles.length - 1]
            .filter((v, idx, a) => a.indexOf(v) === idx)
            .map((idx) => (
              <text
                key={idx}
                x={toX(idx)}
                y={height - 6}
                textAnchor="middle"
                className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
              >
                {candles[idx].timestamp}
              </text>
            ))}
        </svg>
      </div>
    </div>
  );
}


