import { useState } from "react";
import type { SavingsCurvePoint } from "../types.ts";
import { fmtMoney } from "../format.ts";

interface Props {
  points: SavingsCurvePoint[];
  currency: string;
  wholeUnitsOnly?: boolean;
}

export function SavingsCurve({ points, currency, wholeUnitsOnly = false }: Props) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return null;
  }

  const width = 560;
  const height = 156;
  const padX = 16;
  const padTop = 18;
  const padBot = 24;

  const allValues: number[] = [0];
  for (const p of points) {
    allValues.push(p.balanceMinor);
    if (
      p.hasAdjustment &&
      p.preAdjustmentBalanceMinor !== null &&
      p.preAdjustmentBalanceMinor !== undefined
    ) {
      allValues.push(p.preAdjustmentBalanceMinor);
    }
  }
  const minRaw = Math.min(...allValues);
  const maxRaw = Math.max(...allValues);
  const padding = Math.max(10_000, Math.round((maxRaw - minRaw) * 0.12));
  const minV = minRaw - padding;
  const maxV = maxRaw + padding;
  const range = maxV - minV || 1;
  const denom = Math.max(points.length - 1, 1);

  const xOf = (i: number) => padX + (i / denom) * (width - padX * 2);
  const yOf = (v: number) => padTop + ((maxV - v) / range) * (height - padTop - padBot);

  const zeroY = yOf(0);
  const todayIdx = points.findIndex((p) => p.isToday);
  const todayX = todayIdx >= 0 ? xOf(todayIdx) : null;
  const todayRatio = todayIdx >= 0 ? todayIdx / denom : null;

  const segments: Array<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    color: string;
  }> = [];

  const pushInterpolatedSegment = (
    x1: number,
    v1: number,
    x2: number,
    v2: number,
  ) => {
    const y1 = yOf(v1);
    const y2 = yOf(v2);
    const cA = v1 >= 0 ? "var(--kg-sig-text)" : "var(--kg-red)";
    const cB = v2 >= 0 ? "var(--kg-sig-text)" : "var(--kg-red)";
    if ((v1 >= 0 && v2 >= 0) || (v1 < 0 && v2 < 0)) {
      segments.push({ x1, y1, x2, y2, color: cA });
    } else {
      const ratio = v1 / (v1 - v2);
      const xm = x1 + (x2 - x1) * ratio;
      segments.push({ x1, y1, x2: xm, y2: zeroY, color: cA });
      segments.push({ x1: xm, y1: zeroY, x2, y2, color: cB });
    }
  };

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const x1 = xOf(i);
    const x2 = xOf(i + 1);
    const endVal =
      b.hasAdjustment &&
      b.preAdjustmentBalanceMinor !== null &&
      b.preAdjustmentBalanceMinor !== undefined
        ? b.preAdjustmentBalanceMinor
        : b.balanceMinor;
    pushInterpolatedSegment(x1, a.balanceMinor, x2, endVal);
  }

  const adjustments = points
    .map((p, i) => ({ point: p, index: i }))
    .filter(
      ({ point }) =>
        point.hasAdjustment &&
        point.preAdjustmentBalanceMinor !== null &&
        point.preAdjustmentBalanceMinor !== undefined,
    );

  const activePoint = hoverIdx !== null ? points[hoverIdx] : null;
  const showStartLabel = todayRatio === null || todayRatio > 0.1;
  const showEndLabel = todayRatio === null || todayRatio < 0.9;

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full overflow-visible select-none"
        role="img"
        aria-label="All-time savings pool growth curve"
        onPointerLeave={() => setHoverIdx(null)}
      >
        <line
          x1={padX}
          y1={zeroY}
          x2={width - padX}
          y2={zeroY}
          stroke="var(--kg-border)"
          strokeWidth={1}
          strokeDasharray="3 3"
        />

        {todayX !== null && (
          <line
            x1={todayX}
            y1={padTop}
            x2={todayX}
            y2={height - padBot}
            stroke="var(--kg-accent)"
            strokeWidth={1}
            strokeDasharray="2 3"
            opacity={0.75}
          />
        )}

        {segments.map((seg, i) => (
          <line
            key={i}
            x1={seg.x1}
            y1={seg.y1}
            x2={seg.x2}
            y2={seg.y2}
            stroke={seg.color}
            strokeWidth={2}
            strokeLinecap="round"
          />
        ))}

        {adjustments.map(({ point, index }) => {
          const x = xOf(index);
          const preY = yOf(point.preAdjustmentBalanceMinor as number);
          const postY = yOf(point.balanceMinor);
          return (
            <g key={`adj-${point.date}`}>
              <line
                x1={x}
                y1={preY}
                x2={x}
                y2={postY}
                stroke="var(--kg-amber)"
                strokeWidth={1.75}
                strokeDasharray="3 2"
              />
              <circle
                cx={x}
                cy={preY}
                r={3.5}
                fill="var(--kg-surface)"
                stroke="var(--kg-amber)"
                strokeWidth={1.75}
              />
              <circle
                cx={x}
                cy={postY}
                r={4}
                fill="var(--kg-amber)"
                stroke="var(--kg-surface)"
                strokeWidth={1.5}
              />
            </g>
          );
        })}

        {activePoint && hoverIdx !== null && (
          <>
            <line
              x1={xOf(hoverIdx)}
              y1={padTop}
              x2={xOf(hoverIdx)}
              y2={height - padBot}
              stroke="var(--kg-text-2)"
              strokeWidth={1}
              opacity={0.45}
            />
            <circle
              cx={xOf(hoverIdx)}
              cy={yOf(activePoint.balanceMinor)}
              r={4.25}
              fill={
                activePoint.hasAdjustment
                  ? "var(--kg-amber)"
                  : activePoint.balanceMinor >= 0
                    ? "var(--kg-sig-text)"
                    : "var(--kg-red)"
              }
              stroke="var(--kg-surface)"
              strokeWidth={1.5}
            />
          </>
        )}

        {points.map((p, i) => {
          const prevX = i === 0 ? 0 : (xOf(i - 1) + xOf(i)) / 2;
          const nextX = i === points.length - 1 ? width : (xOf(i) + xOf(i + 1)) / 2;
          return (
            <rect
              key={`${p.date}-${i}`}
              x={prevX}
              y={padTop - 4}
              width={Math.max(nextX - prevX, 2)}
              height={height - padTop - padBot + 8}
              fill="transparent"
              onPointerEnter={() => setHoverIdx(i)}
              onPointerDown={() => setHoverIdx(i)}
            />
          );
        })}

        {showStartLabel && (
          <text x={padX} y={height - 4} fill="var(--kg-text-3)" fontSize="11">
            {points[0].date}
          </text>
        )}
        {todayX !== null && (
          <text
            x={todayX}
            y={padTop - 5}
            fill="var(--kg-accent)"
            fontSize="11"
            textAnchor="middle"
          >
            Today
          </text>
        )}
        {showEndLabel && (
          <text x={width - padX} y={height - 4} fill="var(--kg-text-3)" fontSize="11" textAnchor="end">
            {points[points.length - 1].date}
          </text>
        )}
      </svg>

      {activePoint && hoverIdx !== null && (
        <div
          className="pointer-events-none absolute top-0 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 py-1.5 text-xs shadow-lg"
          style={hoverIdx / denom > 0.65 ? { left: "0.5rem" } : { right: "0.5rem" }}
        >
          <div className="text-[var(--kg-text-2)] tabular-nums">
            {activePoint.date}
            {activePoint.isToday ? " · Today" : ""}
          </div>
          <div
            className="font-semibold tabular-nums"
            style={{
              color: activePoint.balanceMinor >= 0 ? "var(--kg-sig-text)" : "var(--kg-red)",
            }}
          >
            {fmtMoney(activePoint.balanceMinor, currency, wholeUnitsOnly)}
          </div>
          {activePoint.hasAdjustment &&
            activePoint.preAdjustmentBalanceMinor !== null &&
            activePoint.preAdjustmentBalanceMinor !== undefined && (
              <div className="mt-1 border-t border-[var(--kg-border)] pt-1 text-[11px] tabular-nums">
                <div className="font-medium text-[var(--kg-amber)]">
                  Savings Adjustment{" "}
                  {activePoint.adjustmentDeltaMinor >= 0 ? "+" : "−"}
                  {fmtMoney(
                    Math.abs(activePoint.adjustmentDeltaMinor),
                    currency,
                    wholeUnitsOnly,
                  )}
                </div>
                <div className="text-[var(--kg-text-3)]">
                  {fmtMoney(activePoint.preAdjustmentBalanceMinor, currency, wholeUnitsOnly)} →{" "}
                  {fmtMoney(activePoint.balanceMinor, currency, wholeUnitsOnly)}
                </div>
              </div>
            )}
        </div>
      )}
    </div>
  );
}
