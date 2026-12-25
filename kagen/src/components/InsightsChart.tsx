import { useState } from "react";
import type { InsightsPoint } from "../types.ts";
import { fmtMoney } from "../format.ts";

interface Props {
  points: InsightsPoint[];
  currency: string;
  wholeUnitsOnly?: boolean;
}

export function InsightsChart({ points, currency, wholeUnitsOnly = false }: Props) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--kg-border)] bg-[var(--kg-page)] px-4 py-10 text-center text-xs text-[var(--kg-text-3)]">
        No periods match your current Insights filters.
      </div>
    );
  }

  const width = 560;
  const height = 186;
  const padX = 20;
  const padTop = 18;
  const padBot = 28;

  const allVals = points.flatMap((p) => [p.incomeMinor, p.expenseMinor]);
  const maxV = Math.max(10_000, ...allVals);
  const yMax = Math.ceil(maxV / 10_000) * 10_000;
  const denom = Math.max(points.length - 1, 1);

  const xOf = (i: number) =>
    points.length === 1 ? width / 2 : padX + (i / denom) * (width - padX * 2);
  const yOf = (v: number) => padTop + ((yMax - v) / (yMax || 1)) * (height - padTop - padBot);

  const incomePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.incomeMinor).toFixed(1)}`)
    .join(" ");
  const expensePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.expenseMinor).toFixed(1)}`)
    .join(" ");

  const active = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label="Income versus expenses over periods"
        onPointerLeave={() => setHoverIdx(null)}
      >
        {[0, 0.5, 1].map((frac) => {
          const y = padTop + frac * (height - padTop - padBot);
          return (
            <line
              key={frac}
              x1={padX}
              y1={y}
              x2={width - padX}
              y2={y}
              stroke="var(--kg-border)"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.65}
            />
          );
        })}

        {points.length > 1 && (
          <>
            <path d={incomePath} fill="none" stroke="var(--kg-green)" strokeWidth={2} strokeLinejoin="round" />
            <path d={expensePath} fill="none" stroke="var(--kg-red)" strokeWidth={2} strokeLinejoin="round" />
          </>
        )}

        {points.map((p, i) => {
          const x = xOf(i);
          const showLabel = points.length <= 7 || i % 2 === 0 || i === points.length - 1;
          return (
            <g key={p.periodId}>
              <circle cx={x} cy={yOf(p.incomeMinor)} r={hoverIdx === i ? 4.5 : 3} fill="var(--kg-green)" />
              <circle cx={x} cy={yOf(p.expenseMinor)} r={hoverIdx === i ? 4.5 : 3} fill="var(--kg-red)" />
              {showLabel && (
                <text x={x} y={height - 6} fill="var(--kg-text-3)" fontSize="11" textAnchor="middle">
                  {p.label}
                </text>
              )}
              <rect
                x={x - 18}
                y={padTop}
                width={36}
                height={height - padTop - padBot}
                fill="transparent"
                onPointerEnter={() => setHoverIdx(i)}
                onPointerDown={() => setHoverIdx(i)}
              />
            </g>
          );
        })}
      </svg>

      {active && (
        <div
          className="pointer-events-none absolute top-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 py-2 text-xs shadow-lg"
          style={hoverIdx !== null && hoverIdx / denom > 0.6 ? { left: "0.5rem" } : { right: "0.5rem" }}
        >
          <div className="mb-1 font-semibold text-[var(--kg-text-1)]">{active.label}</div>
          <div className="flex justify-between gap-4 tabular-nums">
            <span className="text-[var(--kg-text-2)]">Income</span>
            <span className="text-[var(--kg-green)]">{fmtMoney(active.incomeMinor, currency, wholeUnitsOnly)}</span>
          </div>
          <div className="flex justify-between gap-4 tabular-nums">
            <span className="text-[var(--kg-text-2)]">Expenses</span>
            <span className="text-[var(--kg-red)]">{fmtMoney(active.expenseMinor, currency, wholeUnitsOnly)}</span>
          </div>
          <div className="mt-1 flex justify-between gap-4 border-t border-[var(--kg-border)] pt-1 tabular-nums">
            <span className="text-[var(--kg-text-2)]">Net</span>
            <span
              className={active.netMinor >= 0 ? "text-[var(--kg-green)]" : "text-[var(--kg-red)]"}
            >
              {fmtMoney(active.netMinor, currency, wholeUnitsOnly)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
