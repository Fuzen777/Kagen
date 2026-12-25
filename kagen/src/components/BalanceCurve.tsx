import { useState } from "react";
import type { BalancePoint } from "../types.ts";
import { fmtMoney } from "../format.ts";

interface Props {
  points: BalancePoint[];
  overdraftLimitMinor: number;
  currency: string;
  wholeUnitsOnly?: boolean;
  suggestedStartingBalanceMinor?: number;
  startingBalanceAdjustmentMinor?: number;
  firstEntryDayIndex?: number | null;
}

export function BalanceCurve({
  points,
  overdraftLimitMinor,
  currency,
  wholeUnitsOnly = false,
  suggestedStartingBalanceMinor,
  startingBalanceAdjustmentMinor = 0,
  firstEntryDayIndex = null,
}: Props) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return null;
  }

  const width = 420;
  const height = 118;
  const padX = 10;
  const padTop = 16;
  const padBot = 20;

  const hasAdjustment =
    startingBalanceAdjustmentMinor !== 0 && suggestedStartingBalanceMinor !== undefined;

  const values = points.map((p) => p.balanceMinor);
  if (hasAdjustment && suggestedStartingBalanceMinor !== undefined) {
    values.push(suggestedStartingBalanceMinor);
  }
  const minV = Math.min(0, overdraftLimitMinor, ...values) - 10_000;
  const maxV = Math.max(10_000, ...values) + 10_000;
  const range = maxV - minV || 1;
  const denom = Math.max(points.length - 1, 1);

  const xOf = (i: number) => padX + (i / denom) * (width - padX * 2);
  const yOf = (v: number) => padTop + ((maxV - v) / range) * (height - padTop - padBot);

  const zeroY = yOf(0);
  const todayPoint = points.find((p) => p.isToday);
  const todayX = todayPoint ? xOf(todayPoint.dayIndex) : null;
  const todayRatio = todayPoint ? todayPoint.dayIndex / denom : null;

  const segments: Array<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    color: string;
    dashed: boolean;
  }> = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const x1 = xOf(i);
    const y1 = yOf(a.balanceMinor);
    const x2 = xOf(i + 1);
    const y2 = yOf(b.balanceMinor);
    const cA = a.balanceMinor >= 0 ? "var(--kg-green)" : "var(--kg-red)";
    const cB = b.balanceMinor >= 0 ? "var(--kg-green)" : "var(--kg-red)";
    const dashed =
      hasAdjustment && firstEntryDayIndex !== null && i < firstEntryDayIndex;
    if ((a.balanceMinor >= 0 && b.balanceMinor >= 0) || (a.balanceMinor < 0 && b.balanceMinor < 0)) {
      segments.push({ x1, y1, x2, y2, color: cA, dashed });
    } else {
      const ratio = a.balanceMinor / (a.balanceMinor - b.balanceMinor);
      const xm = x1 + (x2 - x1) * ratio;
      segments.push({ x1, y1, x2: xm, y2: zeroY, color: cA, dashed });
      segments.push({ x1: xm, y1: zeroY, x2, y2, color: cB, dashed });
    }
  }

  const activePoint = hoverIdx !== null ? points[hoverIdx] : null;
  const showStartLabel = todayRatio === null || todayRatio > 0.1;
  const showEndLabel = todayRatio === null || todayRatio < 0.9;
  const startX = xOf(0);
  const startY = yOf(points[0].balanceMinor);
  const suggestedY =
    hasAdjustment && suggestedStartingBalanceMinor !== undefined
      ? yOf(suggestedStartingBalanceMinor)
      : null;

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full overflow-visible select-none"
        role="img"
        aria-label="Projected period balance curve"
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
            strokeDasharray={seg.dashed ? "4 3" : undefined}
            opacity={seg.dashed ? 0.75 : undefined}
          />
        ))}
        {hasAdjustment && suggestedY !== null && (
          <g>
            <line
              x1={startX}
              y1={suggestedY}
              x2={startX}
              y2={startY}
              stroke="var(--kg-amber)"
              strokeWidth={1.75}
              strokeDasharray="3 2"
            />
            <circle
              cx={startX}
              cy={suggestedY}
              r={3.5}
              fill="var(--kg-surface)"
              stroke="var(--kg-amber)"
              strokeWidth={1.75}
            />
            <circle
              cx={startX}
              cy={startY}
              r={4}
              fill="var(--kg-amber)"
              stroke="var(--kg-surface)"
              strokeWidth={1.5}
            />
          </g>
        )}
        {activePoint && (
          <>
            <line
              x1={xOf(activePoint.dayIndex)}
              y1={padTop}
              x2={xOf(activePoint.dayIndex)}
              y2={height - padBot}
              stroke="var(--kg-text-2)"
              strokeWidth={1}
              opacity={0.45}
            />
            <circle
              cx={xOf(activePoint.dayIndex)}
              cy={yOf(activePoint.balanceMinor)}
              r={4}
              fill={
                activePoint.dayIndex === 0 && hasAdjustment
                  ? "var(--kg-amber)"
                  : activePoint.balanceMinor >= 0
                  ? "var(--kg-green)"
                  : activePoint.balanceMinor >= overdraftLimitMinor
                  ? "var(--kg-amber)"
                  : "var(--kg-red)"
              }
              stroke="var(--kg-surface)"
              strokeWidth={1.5}
            />
          </>
        )}
        {points.map((p, i) => {
          const step = (width - padX * 2) / Math.max(points.length, 1);
          return (
            <rect
              key={p.date}
              x={xOf(i) - step / 2}
              y={padTop - 4}
              width={Math.max(step, 8)}
              height={height - padTop - padBot + 8}
              fill="transparent"
              onPointerEnter={() => setHoverIdx(i)}
              onPointerDown={() => setHoverIdx(i)}
            />
          );
        })}
        {showStartLabel && (
          <text x={padX} y={height - 2} fill="var(--kg-text-3)" fontSize="11">
            {points[0].date.slice(5)}
          </text>
        )}
        {todayX !== null && (
          <text
            x={todayX}
            y={padTop - 4}
            fill="var(--kg-accent)"
            fontSize="11"
            textAnchor="middle"
          >
            Today
          </text>
        )}
        {showEndLabel && (
          <text
            x={width - padX}
            y={height - 2}
            fill="var(--kg-text-3)"
            fontSize="11"
            textAnchor="end"
          >
            {points[points.length - 1].date.slice(5)}
          </text>
        )}
      </svg>

      {activePoint && (
        <div
          className="pointer-events-none absolute top-0 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 py-1.5 text-xs shadow-lg"
          style={
            activePoint.dayIndex / denom > 0.65
              ? { left: "0.5rem" }
              : { right: "0.5rem" }
          }
        >
          <div className="text-[var(--kg-text-2)] tabular-nums">{activePoint.date}</div>
          <div
            className="font-semibold tabular-nums"
            style={{
              color:
                activePoint.balanceMinor >= 0
                  ? "var(--kg-green)"
                  : activePoint.balanceMinor >= overdraftLimitMinor
                  ? "var(--kg-amber)"
                  : "var(--kg-red)",
            }}
          >
            {fmtMoney(activePoint.balanceMinor, currency, wholeUnitsOnly)}
          </div>
          {activePoint.dayIndex === 0 &&
            hasAdjustment &&
            suggestedStartingBalanceMinor !== undefined && (
              <div className="mt-1 border-t border-[var(--kg-border)] pt-1 text-[11px] tabular-nums">
                <div className="font-medium text-[var(--kg-amber)]">
                  Balance Adjustment{" "}
                  {startingBalanceAdjustmentMinor > 0 ? "+" : "−"}
                  {fmtMoney(
                    Math.abs(startingBalanceAdjustmentMinor),
                    currency,
                    wholeUnitsOnly,
                  )}{" "}
                  — untracked gap
                </div>
                <div className="text-[var(--kg-text-3)]">
                  {fmtMoney(suggestedStartingBalanceMinor, currency, wholeUnitsOnly)} →{" "}
                  {fmtMoney(activePoint.balanceMinor, currency, wholeUnitsOnly)}
                </div>
              </div>
            )}
        </div>
      )}
    </div>
  );
}
