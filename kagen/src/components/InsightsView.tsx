import type {
  InsightsPeriodRange,
  InsightsView as InsightsData,
  UiState,
  UiStatePatch,
} from "../types.ts";
import { exactMoneyTooltip, fmtMoney } from "../format.ts";
import { InsightsChart } from "./InsightsChart.tsx";

interface Props {
  insights: InsightsData | null;
  uiState: UiState;
  currency: string;
  wholeUnitsOnly?: boolean;
  onUpdateUiState: (patch: UiStatePatch) => void;
}

const RANGE_OPTIONS: ReadonlyArray<{ id: InsightsPeriodRange; label: string }> = [
  { id: "6", label: "6" },
  { id: "12", label: "12" },
  { id: "24", label: "24" },
  { id: "all", label: "All" },
];

export function InsightsView({
  insights,
  uiState,
  currency,
  wholeUnitsOnly = false,
  onUpdateUiState,
}: Props) {
  const activeRange: InsightsPeriodRange =
    uiState.insightsPeriodRange === "6" ||
    uiState.insightsPeriodRange === "24" ||
    uiState.insightsPeriodRange === "all"
      ? uiState.insightsPeriodRange
      : "12";

  return (
    <div className="space-y-4">
      <section
        id="sec-in-chart"
        className="scroll-mt-4 space-y-4 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 sm:p-5"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Income vs Expenses</h2>
              <p className="text-xs text-[var(--kg-text-3)]">
                {activeRange === "all"
                  ? "All recorded periods"
                  : `Up to the last ${activeRange} periods`}
              </p>
            </div>

            <div
              role="group"
              aria-label="Period Range"
              className="inline-flex gap-0.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-0.5 text-xs"
            >
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={activeRange === opt.id}
                  onClick={() => onUpdateUiState({ insightsPeriodRange: opt.id })}
                  className={`kg-focus h-8 cursor-pointer rounded-md px-2.5 font-medium tabular-nums ${
                    activeRange === opt.id
                      ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                      : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex items-center gap-1.5 text-[var(--kg-text-2)]">
              <label htmlFor="in-start-period">Starting Period</label>
              <input
                id="in-start-period"
                type="date"
                value={uiState.insightsStartPeriod}
                onChange={(e) =>
                  onUpdateUiState({ insightsStartPeriod: e.target.value })
                }
                className="h-8 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-xs tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
              />
              {uiState.insightsStartPeriod && (
                <button
                  type="button"
                  onClick={() => onUpdateUiState({ insightsStartPeriod: "" })}
                  className="kg-focus h-8 cursor-pointer rounded-md px-2 text-[11px] font-medium text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                >
                  Clear
                </button>
              )}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 py-1.5 text-[var(--kg-text-2)]">
              <input
                type="checkbox"
                checked={uiState.insightsExcludeEmpty}
                onChange={(e) =>
                  onUpdateUiState({ insightsExcludeEmpty: e.target.checked })
                }
              />
              <span>Hide Empty</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 py-1.5 text-[var(--kg-text-2)]">
              <input
                type="checkbox"
                checked={Boolean(uiState.insightsExcludeNoIncome)}
                onChange={(e) =>
                  onUpdateUiState({ insightsExcludeNoIncome: e.target.checked })
                }
              />
              <span>Ignore No-Income</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 py-1.5 text-[var(--kg-text-2)]">
              <input
                type="checkbox"
                checked={Boolean(uiState.insightsExcludeNoExpenses)}
                onChange={(e) =>
                  onUpdateUiState({ insightsExcludeNoExpenses: e.target.checked })
                }
              />
              <span>Ignore No-Expenses</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-[var(--kg-text-2)]">
              <span>Min Entries</span>
              <input
                type="number"
                min={0}
                max={100}
                value={uiState.insightsMinEntries}
                onChange={(e) =>
                  onUpdateUiState({
                    insightsMinEntries: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="h-8 w-16 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-xs tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-3 text-xs sm:grid-cols-3">
          <div>
            <div className="text-[var(--kg-text-3)]">Average Income</div>
            <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--kg-green)]">
              <span data-tooltip={exactMoneyTooltip(insights?.avgIncomeMinor ?? 0, currency, wholeUnitsOnly)}>
                {fmtMoney(insights?.avgIncomeMinor ?? 0, currency, wholeUnitsOnly)}
              </span>
            </div>
          </div>
          <div>
            <div className="text-[var(--kg-text-3)]">Average Spent</div>
            <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--kg-red)]">
              <span data-tooltip={exactMoneyTooltip(insights?.avgExpenseMinor ?? 0, currency, wholeUnitsOnly)}>
                {fmtMoney(insights?.avgExpenseMinor ?? 0, currency, wholeUnitsOnly)}
              </span>
            </div>
          </div>
          <div>
            <div className="text-[var(--kg-text-3)]">Average Net</div>
            <div
              className={`mt-0.5 text-base font-semibold tabular-nums ${
                (insights?.avgNetMinor ?? 0) >= 0
                  ? "text-[var(--kg-green)]"
                  : "text-[var(--kg-red)]"
              }`}
            >
              <span data-tooltip={exactMoneyTooltip(insights?.avgNetMinor ?? 0, currency, wholeUnitsOnly)}>
                {fmtMoney(insights?.avgNetMinor ?? 0, currency, wholeUnitsOnly)}
              </span>
            </div>
          </div>
        </div>

        {insights ? (
          <InsightsChart
            points={insights.points}
            currency={currency}
            wholeUnitsOnly={wholeUnitsOnly}
          />
        ) : (
          <p className="py-8 text-center text-xs text-[var(--kg-text-3)]">Loading Insights…</p>
        )}
      </section>

      {insights && insights.points.length > 0 && (
        <section
          id="sec-in-totals"
          className="scroll-mt-4 space-y-2 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
        >
          <h3 className="text-sm font-semibold">Period Totals</h3>
          <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
            <div className="rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-3">
              <div className="text-[var(--kg-text-3)]">Total Income</div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--kg-green)]">
                <span data-tooltip={exactMoneyTooltip(insights.totalIncomeMinor, currency, wholeUnitsOnly)}>
                  {fmtMoney(insights.totalIncomeMinor, currency, wholeUnitsOnly)}
                </span>
              </div>
            </div>
            <div className="rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-3">
              <div className="text-[var(--kg-text-3)]">Total Spent</div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--kg-text-1)]">
                <span data-tooltip={exactMoneyTooltip(insights.totalExpenseMinor, currency, wholeUnitsOnly)}>
                  {fmtMoney(insights.totalExpenseMinor, currency, wholeUnitsOnly)}
                </span>
              </div>
            </div>
            <div className="rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-3">
              <div className="text-[var(--kg-text-3)]">Total Net</div>
              <div
                className={`mt-0.5 font-semibold tabular-nums ${
                  insights.totalNetMinor >= 0
                    ? "text-[var(--kg-green)]"
                    : "text-[var(--kg-red)]"
                }`}
              >
                <span data-tooltip={exactMoneyTooltip(insights.totalNetMinor, currency, wholeUnitsOnly)}>
                  {fmtMoney(insights.totalNetMinor, currency, wholeUnitsOnly)}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
