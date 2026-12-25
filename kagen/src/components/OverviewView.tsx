import { useMemo, useState } from "react";
import { useContextMenu } from "@fuzen/ui/react";
import { AlertTriangle, Pencil, Plus } from "lucide-react";
import type { Category, OccurrenceView, PeriodSummary, RadarView } from "../types.ts";
import { balanceTone, exactMoneyTooltip, fmtMoney } from "../format.ts";
import { CategoryIcon, resolveCategoryColor } from "../icons.tsx";
import { buildEntryContextMenu, type EntryContextMenuHandlers } from "../entryContextMenu.tsx";
import { BalanceCurve } from "./BalanceCurve.tsx";
import { StartingBalanceEditor } from "./StartingBalanceEditor.tsx";

interface Props {
  summary: PeriodSummary;
  radar: RadarView;
  categories: Category[];
  currency: string;
  wholeUnitsOnly?: boolean;
  checkinDismissed: boolean;
  onConfirmStartingBalance: (minor: number) => void;
  onResetStartingBalance: () => void;
  onDismissCheckin: () => void;
  onOpenAdd: () => void;
  onEditOccurrence: (occ: OccurrenceView) => void;
  menuHandlers: EntryContextMenuHandlers;
}

type RadarSegment = "upcoming" | "renewals" | "instalments";

export function OverviewView({
  summary,
  radar,
  categories,
  currency,
  wholeUnitsOnly = false,
  checkinDismissed,
  onConfirmStartingBalance,
  onResetStartingBalance,
  onDismissCheckin,
  onOpenAdd,
  onEditOccurrence,
  menuHandlers,
}: Props) {
  const { openContextMenu } = useContextMenu();
  const [radarSeg, setRadarSeg] = useState<RadarSegment>("upcoming");
  const [editingStart, setEditingStart] = useState(false);
  const [editingHeroStart, setEditingHeroStart] = useState(false);
  const catMap = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c])),
    [categories],
  );

  const tone = balanceTone(summary.safeToSpendMinor, summary.overdraftLimitMinor);
  const showCheckin =
    summary.status === "current" &&
    !summary.startingBalanceConfirmed &&
    !checkinDismissed;

  const isEmpty =
    summary.entries.length === 0 &&
    summary.startingBalanceMinor === 0 &&
    !summary.startingBalanceOverridden;
  const maxCat = Math.max(1, ...summary.categories.map((c) => c.amountMinor));

  const radarItems =
    radarSeg === "upcoming"
      ? radar.upcoming
      : radarSeg === "renewals"
      ? radar.renewals
      : radar.endingInstalments;

  return (
    <div className="space-y-4">
      {showCheckin &&
        (editingStart ? (
          <div className="rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-2">
            <StartingBalanceEditor
              key={`checkin-${summary.periodId}-${summary.startingBalanceMinor}`}
              suggestedMinor={summary.suggestedStartingBalanceMinor}
              currentMinor={summary.startingBalanceMinor}
              overridden={summary.startingBalanceOverridden}
              currency={currency}
              wholeUnitsOnly={wholeUnitsOnly}
              onSave={(minor) => {
                onConfirmStartingBalance(minor);
                setEditingStart(false);
              }}
              onResetAuto={() => {
                onResetStartingBalance();
                setEditingStart(false);
              }}
              onCancel={() => setEditingStart(false)}
            />
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-3 text-xs">
            <div className="flex min-w-0 items-center gap-2.5">
              <AlertTriangle size={15} className="shrink-0 text-[var(--kg-amber)]" />
              <span className="text-[var(--kg-text-1)]">
                New period check-in: confirm starting balance{" "}
                <strong
                  className="font-semibold tabular-nums"
                  data-tooltip={exactMoneyTooltip(summary.suggestedStartingBalanceMinor, currency, wholeUnitsOnly)}
                >
                  {fmtMoney(summary.suggestedStartingBalanceMinor, currency, wholeUnitsOnly)}
                </strong>
                ?
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onConfirmStartingBalance(summary.suggestedStartingBalanceMinor)}
                className="kg-focus h-8 cursor-pointer rounded-md border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setEditingStart(true)}
                className="kg-focus h-8 cursor-pointer rounded-md px-2.5 font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
              >
                Adjust…
              </button>
              <button
                type="button"
                onClick={onDismissCheckin}
                className="kg-focus h-8 cursor-pointer rounded-md px-2 font-medium text-[var(--kg-text-3)] hover:text-[var(--kg-text-1)]"
              >
                Dismiss
              </button>
            </div>
          </div>
        ))}

      {/* Hero Safe to Spend + Balance Curve */}
      <section className="space-y-4 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--kg-text-3)]">Safe to Spend</span>
              <span
                className="rounded px-2 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: tone.bgColor, color: tone.color }}
              >
                {tone.label}
              </span>
            </div>
            <div
              className="text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl"
              style={{ color: tone.color }}
            >
              <span data-tooltip={exactMoneyTooltip(summary.safeToSpendMinor, currency, wholeUnitsOnly)}>
                {fmtMoney(summary.safeToSpendMinor, currency, wholeUnitsOnly)}
              </span>
            </div>
            <p className="text-xs text-[var(--kg-text-2)] tabular-nums">
              As of Today:{" "}
              <span
                className="font-medium text-[var(--kg-text-1)]"
                data-tooltip={exactMoneyTooltip(summary.asOfTodayMinor, currency, wholeUnitsOnly)}
              >
                {fmtMoney(summary.asOfTodayMinor, currency, wholeUnitsOnly)}
              </span>
              <span className="text-[var(--kg-text-3)]">
                {" "}
                · Overdraft Limit{" "}
                <span data-tooltip={exactMoneyTooltip(summary.overdraftLimitMinor, currency, wholeUnitsOnly)}>
                  {fmtMoney(summary.overdraftLimitMinor, currency, wholeUnitsOnly)}
                </span>
              </span>
            </p>
          </div>

          <div className="flex gap-5 text-right text-xs tabular-nums">
            <button
              type="button"
              onClick={() => setEditingHeroStart((v) => !v)}
              data-tooltip="Edit Starting Balance"
              aria-expanded={editingHeroStart}
              className={`kg-focus group -my-1 -ml-2 cursor-pointer rounded-lg px-2 py-1 text-right transition hover:bg-[var(--kg-control)] ${
                editingHeroStart ? "bg-[var(--kg-control)]" : ""
              }`}
            >
              <div className="flex items-center justify-end gap-1 text-[var(--kg-text-3)]">
                {summary.startingBalanceOverridden &&
                  summary.startingBalanceAdjustmentMinor !== 0 && (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[var(--kg-amber)]"
                      aria-hidden="true"
                    />
                  )}
                <span>Start</span>
                <Pencil
                  size={10}
                  className="opacity-50 transition group-hover:opacity-100"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-0.5 font-medium text-[var(--kg-text-1)]">
                <span
                  data-tooltip={exactMoneyTooltip(
                    summary.startingBalanceMinor,
                    currency,
                    wholeUnitsOnly,
                  )}
                >
                  {fmtMoney(summary.startingBalanceMinor, currency, wholeUnitsOnly)}
                </span>
              </div>
            </button>
            <div>
              <div className="text-[var(--kg-text-3)]">Income</div>
              <div className="mt-0.5 font-medium text-[var(--kg-green)]">
                <span data-tooltip={exactMoneyTooltip(summary.totalIncomeMinor, currency, wholeUnitsOnly)}>
                  {fmtMoney(summary.totalIncomeMinor, currency, wholeUnitsOnly)}
                </span>
              </div>
            </div>
            <div>
              <div className="text-[var(--kg-text-3)]">Planned</div>
              <div className="mt-0.5 font-medium text-[var(--kg-text-1)]">
                <span data-tooltip={exactMoneyTooltip(summary.totalPlannedExpensesMinor, currency, wholeUnitsOnly)}>
                  {fmtMoney(summary.totalPlannedExpensesMinor, currency, wholeUnitsOnly)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {editingHeroStart && (
          <StartingBalanceEditor
            key={`hero-${summary.periodId}-${summary.startingBalanceMinor}`}
            suggestedMinor={summary.suggestedStartingBalanceMinor}
            currentMinor={summary.startingBalanceMinor}
            overridden={summary.startingBalanceOverridden}
            currency={currency}
            wholeUnitsOnly={wholeUnitsOnly}
            onSave={(minor) => {
              onConfirmStartingBalance(minor);
              setEditingHeroStart(false);
            }}
            onResetAuto={() => {
              onResetStartingBalance();
              setEditingHeroStart(false);
            }}
            onCancel={() => setEditingHeroStart(false)}
          />
        )}

        {isEmpty ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-[var(--kg-border)] bg-[var(--kg-page)] px-4 py-8 text-center">
            <p className="text-xs text-[var(--kg-text-3)]">
              No entries logged for {summary.label} yet. Add an income or expense to plot your
              balance curve.
            </p>
            <button
              type="button"
              onClick={onOpenAdd}
              className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--kg-sig-fill)] px-3.5 text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
            >
              <Plus size={14} />
              <span>Add First Entry</span>
            </button>
          </div>
        ) : (
          <BalanceCurve
            points={summary.balanceCurve}
            overdraftLimitMinor={summary.overdraftLimitMinor}
            currency={currency}
            wholeUnitsOnly={wholeUnitsOnly}
            suggestedStartingBalanceMinor={summary.suggestedStartingBalanceMinor}
            startingBalanceAdjustmentMinor={summary.startingBalanceAdjustmentMinor}
            firstEntryDayIndex={summary.firstEntryDayIndex}
          />
        )}
      </section>

      {/* Bento Row: Categories + Radar */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Category Breakdown */}
        <section className="min-w-0 space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Category Breakdown</h2>
            <span className="text-xs text-[var(--kg-text-3)]">Vs Prior Period</span>
          </div>

          {summary.categories.length === 0 ? (
            <p className="py-4 text-xs text-[var(--kg-text-3)]">
              Category totals and period comparisons appear once you log expenses.
            </p>
          ) : (
            <div className="space-y-3">
              {summary.categories.map((cat) => {
                const barWidth = Math.max(4, Math.round((cat.amountMinor / maxCat) * 100));
                const delta = cat.deltaPct;
                const deltaLabel =
                  delta === null
                    ? "New"
                    : Math.abs(delta) < 0.1
                    ? "Same"
                    : `${delta > 0 ? "+" : "−"}${Math.abs(delta).toFixed(1)}%`;
                const deltaColor =
                  delta === null
                    ? "var(--kg-text-3)"
                    : delta > 0.1
                    ? "var(--kg-red)"
                    : delta < -0.1
                    ? "var(--kg-green)"
                    : "var(--kg-text-3)";

                return (
                  <div key={cat.categoryId} className="min-w-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <CategoryIcon
                          name={cat.icon}
                          size={15}
                          color={cat.color}
                          className="shrink-0 text-[var(--kg-text-2)]"
                        />
                        <span
                          className="truncate text-[var(--kg-text-1)]"
                          data-tooltip={cat.name}
                        >
                          {cat.name}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                        <span className="text-[var(--kg-text-3)]">
                          {Math.round(cat.sharePct)}%
                        </span>
                        <span style={{ color: deltaColor }}>{deltaLabel}</span>
                        <span
                          className="font-medium text-[var(--kg-text-1)]"
                          data-tooltip={exactMoneyTooltip(cat.amountMinor, currency, wholeUnitsOnly)}
                        >
                          {fmtMoney(cat.amountMinor, currency, wholeUnitsOnly)}
                        </span>
                      </div>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--kg-border)]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${barWidth}%`,
                          backgroundColor: cat.color ?? "var(--kg-accent)",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Radar */}
        <section className="min-w-0 space-y-3 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Radar</h2>
            <div className="inline-flex gap-0.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-0.5">
              {(
                [
                  { id: "upcoming", label: "Upcoming" },
                  { id: "renewals", label: "Renewals" },
                  { id: "instalments", label: "Instalments" },
                ] as const
              ).map((seg) => (
                <button
                  key={seg.id}
                  type="button"
                  aria-pressed={radarSeg === seg.id}
                  onClick={() => setRadarSeg(seg.id)}
                  className={`kg-focus h-8 cursor-pointer rounded-md px-2.5 text-xs font-medium ${
                    radarSeg === seg.id
                      ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                      : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                  }`}
                >
                  {seg.label}
                </button>
              ))}
            </div>
          </div>

          {radarItems.length === 0 ? (
            <p className="py-4 text-xs text-[var(--kg-text-3)]">
              {radarSeg === "upcoming"
                ? "No upcoming entries left in this period."
                : radarSeg === "renewals"
                ? "No multi-month renewals due in the next 13 months."
                : "No active instalments in this period."}
            </p>
          ) : (
            <ul className="space-y-2">
              {radarItems.map((item) => {
                const cat = catMap[item.categoryId];
                return (
                  <li key={`${item.entryId}-${item.date}`}>
                    <button
                      type="button"
                      onClick={() => onEditOccurrence(item)}
                      onContextMenu={(ev) => openContextMenu(ev, buildEntryContextMenu(item, menuHandlers))}
                      className="kg-focus flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2 text-left text-xs hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)]"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <CategoryIcon
                          name={cat?.icon ?? "sparkles"}
                          color={resolveCategoryColor(cat)}
                          size={15}
                          className="shrink-0 text-[var(--kg-text-2)]"
                        />
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-medium text-[var(--kg-text-1)]">
                              {item.name}
                            </span>
                            {item.subtitle && (
                              <span className="truncate text-[var(--kg-text-3)]">
                                · {item.subtitle}
                              </span>
                            )}
                          </div>
                          <div className="text-[var(--kg-text-3)] tabular-nums">
                            {item.date}
                            {radarSeg === "renewals" && item.frequencyMonths
                              ? ` · Every ${item.frequencyMonths} mo`
                              : ""}
                            {radarSeg === "instalments" && item.instalmentIndex && item.totalMonths
                              ? ` · ${item.instalmentIndex}/${item.totalMonths}`
                              : ""}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 font-semibold tabular-nums ${
                          item.kind === "income"
                            ? "text-[var(--kg-green)]"
                            : "text-[var(--kg-text-1)]"
                        }`}
                        data-tooltip={exactMoneyTooltip(item.amountMinor, currency, wholeUnitsOnly)}
                      >
                        {item.kind === "income" ? "+" : "−"}
                        {fmtMoney(item.amountMinor, currency, wholeUnitsOnly)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
