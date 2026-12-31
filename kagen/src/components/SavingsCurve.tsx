import type { SavingsCurvePoint } from "../types.ts";
import { fmtMoney } from "../format.ts";
import { MINOR_PER_UNIT } from "../moneyUnits.ts";
import { useChartScrub } from "../chartScrub.ts";
import { ChartTooltip } from "./ChartTooltip.tsx";

interface Props {
  points: SavingsCurvePoint[];
  currency: string;
  wholeUnitsOnly?: boolean;
}

export function SavingsCurve({ points, currency, wholeUnitsOnly = false }: Props) {
  const width = 560;
  const height = 156;
  const padX = 16;
  const padTop = 18;
  const padBot = 24;

  const { containerRef, activeIndex, pointerMode, svgProps } = useChartScrub({
    pointCount: points.length,
    viewBoxWidth: width,
    padX,
  });

  if (points.length === 0) {
    return null;
  }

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
  const padding = Math.max(100 * MINOR_PER_UNIT, Math.round((maxRaw - minRaw) * 0.12));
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

  const activePoint = activeIndex !== null ? points[activeIndex] : null;
  const showStartLabel = todayRatio === null || todayRatio > 0.1;
  const showEndLabel = todayRatio === null || todayRatio < 0.9;

  return (
    <div ref={containerRef} className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full touch-pan-y overflow-visible select-none"
        role="img"
        aria-label="All-time savings pool growth curve"
        {...svgProps}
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
                fill="var(--kg-chart-knockout)"
                stroke="var(--kg-amber)"
                strokeWidth={1.75}
              />
              <circle
                cx={x}
                cy={postY}
                r={4}
                fill="var(--kg-amber)"
                stroke="var(--kg-chart-knockout)"
                strokeWidth={1.5}
              />
            </g>
          );
        })}

        {activePoint && activeIndex !== null && (
          <>
            <line
              x1={xOf(activeIndex)}
              y1={padTop}
              x2={xOf(activeIndex)}
              y2={height - padBot}
              stroke="var(--kg-text-2)"
              strokeWidth={1}
              opacity={0.45}
            />
            <circle
              cx={xOf(activeIndex)}
              cy={yOf(activePoint.balanceMinor)}
              r={4.25}
              fill={
                activePoint.hasAdjustment
                  ? "var(--kg-amber)"
                  : activePoint.balanceMinor >= 0
                    ? "var(--kg-sig-text)"
                    : "var(--kg-red)"
              }
              stroke="var(--kg-chart-knockout)"
              strokeWidth={1.5}
            />
          </>
        )}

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

      {activePoint && activeIndex !== null && (
        <ChartTooltip
          containerRef={containerRef}
          activeIndex={activeIndex}
          pointCount={points.length}
          pointerMode={pointerMode}
          pointSvgX={xOf(activeIndex)}
          pointSvgY={yOf(activePoint.balanceMinor)}
          viewBoxWidth={width}
          viewBoxHeight={height}
          cornerTop="0px"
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
        </ChartTooltip>
      )}
    </div>
  );
}
