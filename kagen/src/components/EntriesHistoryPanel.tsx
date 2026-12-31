import { useMemo, useState } from "react";
import { useTouchContextMenu } from "../touchContextMenu.ts";
import { Bell, ChevronRight, History } from "lucide-react";
import { filterHistoryPeriods } from "../entriesModeHelpers.ts";
import type {
  EntryScheduleFilter,
  EntryTypeFilter,
} from "../entryFilterHelpers.ts";
import { buildEntryContextMenu, type EntryContextMenuHandlers } from "../entryContextMenu.tsx";
import { exactMoneyTooltip, fmtMoney } from "../format.ts";
import { CategoryIcon, resolveCategoryColor } from "../icons.tsx";
import { isCheckingInflow, isSavingsKind } from "../savingsHelpers.ts";
import type { Category, EntriesHistoryView, OccurrenceView } from "../types.ts";
import {
  SCHEDULE_FILTER_OPTIONS,
  TYPE_FILTER_OPTIONS,
  categoryFilterOptions,
} from "../filterBarHelpers.ts";
import { EntryFilterBar } from "./EntryFilterBar.tsx";

interface Props {
  history: EntriesHistoryView | null;
  loading: boolean;
  includeFuture: boolean;
  onToggleIncludeFuture: (next: boolean) => void;
  categories: Category[];
  currency: string;
  wholeUnitsOnly?: boolean;
  onEditOccurrence: (occ: OccurrenceView) => void;
  menuHandlers: EntryContextMenuHandlers;
}

export function EntriesHistoryPanel({
  history,
  loading,
  includeFuture,
  onToggleIncludeFuture,
  categories,
  currency,
  wholeUnitsOnly = false,
  onEditOccurrence,
  menuHandlers,
}: Props) {
  const { getTriggerProps } = useTouchContextMenu();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<EntryTypeFilter>("all");
  const [scheduleFilter, setScheduleFilter] = useState<EntryScheduleFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [collapsedPeriods, setCollapsedPeriods] = useState<Set<string>>(() => new Set());

  const catMap = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c])),
    [categories],
  );

  const filtered = useMemo(() => {
    if (!history) return { periods: [], totalMatches: 0 };
    return filterHistoryPeriods(history.periods, {
      typeFilter,
      scheduleFilter,
      categoryFilter,
      search,
      catMap,
    });
  }, [history, typeFilter, scheduleFilter, categoryFilter, search, catMap]);

  const hasFilters =
    typeFilter !== "all" ||
    scheduleFilter !== "all" ||
    categoryFilter !== "all" ||
    search.trim().length > 0;

  const togglePeriod = (periodId: string) => {
    setCollapsedPeriods((prev) => {
      const next = new Set(prev);
      if (next.has(periodId)) next.delete(periodId);
      else next.add(periodId);
      return next;
    });
  };

  return (
    <div id="sec-en-history" className="scroll-mt-4 space-y-3">
      <EntryFilterBar
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search Across All Periods…"
        count={filtered.totalMatches}
        countLabel={`${filtered.totalMatches} in ${filtered.periods.length} ${
          filtered.periods.length === 1 ? "period" : "periods"
        }`}
        groups={[
          {
            id: "type",
            label: "Type",
            control: "segments",
            options: TYPE_FILTER_OPTIONS,
            value: typeFilter,
            onChange: (next) => setTypeFilter(next as EntryTypeFilter),
          },
          {
            id: "schedule",
            label: "Schedule",
            control: "segments",
            options: SCHEDULE_FILTER_OPTIONS,
            value: scheduleFilter,
            onChange: (next) => setScheduleFilter(next as EntryScheduleFilter),
          },
          {
            id: "category",
            label: "Category",
            control: "select",
            options: categoryFilterOptions(categories, categoryFilter),
            value: categoryFilter,
            onChange: setCategoryFilter,
          },
        ]}
        toggles={[
          {
            id: "future",
            label: "Include Future",
            checked: includeFuture,
            onChange: onToggleIncludeFuture,
          },
        ]}
      />

      {/* Results */}
      {loading && !history ? (
        <p className="py-10 text-center text-xs text-[var(--kg-text-3)]">
          Loading History…
        </p>
      ) : filtered.periods.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-10 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--kg-control)] text-[var(--kg-text-3)]">
            <History size={18} />
          </div>
          <h3 className="text-sm font-semibold">No Matching Entries</h3>
          <p className="max-w-xs text-xs text-[var(--kg-text-3)]">
            {hasFilters
              ? "Try broadening your search or clearing filters."
              : "Entries you log across periods will appear here."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.periods.map(({ period, entries }) => {
            const isCollapsed = collapsedPeriods.has(period.periodId);
            return (
              <section
                key={period.periodId}
                className="space-y-2 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-3"
              >
                <button
                  type="button"
                  aria-expanded={!isCollapsed}
                  onClick={() => togglePeriod(period.periodId)}
                  className="kg-focus flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 rounded-md text-left text-xs"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <ChevronRight
                      size={14}
                      className={`shrink-0 text-[var(--kg-text-3)] transition-transform duration-150 ${
                        isCollapsed ? "" : "rotate-90"
                      }`}
                    />
                    <span className="font-semibold text-[var(--kg-text-1)]">
                      {period.label}
                    </span>
                    {period.status === "current" && (
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: "var(--kg-sig-soft)",
                          color: "var(--kg-sig-text)",
                        }}
                      >
                        Current
                      </span>
                    )}
                    {period.status === "future" && (
                      <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--kg-text-3)]">
                        Future
                      </span>
                    )}
                    <span className="tabular-nums text-[var(--kg-text-3)]">
                      · {entries.length}
                    </span>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-3 text-[11px] tabular-nums">
                    <span
                      className="text-[var(--kg-green)]"
                      data-tooltip={`Income: ${exactMoneyTooltip(period.incomeMinor, currency, wholeUnitsOnly)}`}
                    >
                      +{fmtMoney(period.incomeMinor, currency, wholeUnitsOnly)}
                    </span>
                    <span
                      className="text-[var(--kg-text-2)]"
                      data-tooltip={`Spent: ${exactMoneyTooltip(period.expenseMinor, currency, wholeUnitsOnly)}`}
                    >
                      −{fmtMoney(period.expenseMinor, currency, wholeUnitsOnly)}
                    </span>
                    <span
                      className={`font-semibold ${
                        period.netMinor >= 0
                          ? "text-[var(--kg-green)]"
                          : "text-[var(--kg-red)]"
                      }`}
                      data-tooltip={`Net: ${exactMoneyTooltip(period.netMinor, currency, wholeUnitsOnly)}`}
                    >
                      {period.netMinor >= 0 ? "+" : "−"}
                      {fmtMoney(Math.abs(period.netMinor), currency, wholeUnitsOnly)}
                    </span>
                  </div>
                </button>

                {!isCollapsed && (
                  <div className="space-y-1.5 border-t border-[var(--kg-border-soft)] pt-2">
                    {entries.map((e) => {
                      const cat = catMap[e.categoryId];
                      const isSavings = isSavingsKind(e.kind);
                      return (
                        <button
                          key={`${e.entryId}-${e.periodId}-${e.date}`}
                          type="button"
                          {...getTriggerProps({
                            onTap: () => onEditOccurrence(e),
                            getItems: () => buildEntryContextMenu(e, menuHandlers),
                          })}
                          className={`kg-focus kg-long-press-target flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2 text-left text-xs transition hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)] ${
                            e.skipped || e.paused ? "opacity-65" : ""
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--kg-control)] text-[var(--kg-text-2)]">
                              <CategoryIcon
                                name={cat?.icon ?? "sparkles"}
                                color={resolveCategoryColor(cat)}
                                size={14}
                              />
                            </span>
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                <span
                                  className={`truncate font-medium text-[var(--kg-text-1)] ${
                                    e.skipped ? "line-through" : ""
                                  }`}
                                >
                                  {e.name}
                                </span>
                                {e.subtitle && (
                                  <span
                                    className={`truncate text-[var(--kg-text-3)] ${
                                      e.skipped ? "line-through" : ""
                                    }`}
                                  >
                                    · {e.subtitle}
                                  </span>
                                )}
                                {isSavings && (
                                  <span
                                    className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                                    style={{
                                      backgroundColor: "var(--kg-sig-soft)",
                                      color: "var(--kg-sig-text)",
                                    }}
                                  >
                                    {e.kind === "savings_deposit"
                                      ? "To Savings"
                                      : "From Savings"}
                                  </span>
                                )}
                                {e.skipped && (
                                  <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[10px] text-[var(--kg-text-3)]">
                                    Skipped
                                  </span>
                                )}
                                {e.paused && (
                                  <span
                                    className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                                    style={{
                                      backgroundColor: "var(--kg-amber-soft)",
                                      color: "var(--kg-amber)",
                                    }}
                                  >
                                    Paused
                                  </span>
                                )}
                                {!e.skipped && e.overridden && (
                                  <span
                                    className="rounded px-1.5 py-0.5 text-[10px]"
                                    style={{
                                      backgroundColor: "var(--kg-amber-soft)",
                                      color: "var(--kg-amber)",
                                    }}
                                  >
                                    Edited This Period
                                  </span>
                                )}
                                {e.instalmentIndex && e.totalMonths && (
                                  <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--kg-text-2)]">
                                    {e.instalmentIndex}/{e.totalMonths}
                                  </span>
                                )}
                                {e.schedule === "recurring" && !e.skipped && (
                                  <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[10px] text-[var(--kg-text-3)]">
                                    {e.frequencyMonths && e.frequencyMonths > 1
                                      ? `Every ${e.frequencyMonths} mo`
                                      : "Monthly"}
                                  </span>
                                )}
                                {e.schedule === "recurring" &&
                                  !e.skipped &&
                                  !isSavings &&
                                  e.hasCancelReminder && (
                                    <span
                                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium"
                                      style={
                                        e.cancelReminderDue
                                          ? {
                                              backgroundColor: "var(--kg-amber-soft)",
                                              color: "var(--kg-amber)",
                                            }
                                          : {
                                              backgroundColor: "var(--kg-sig-soft)",
                                              color: "var(--kg-sig-text)",
                                            }
                                      }
                                    >
                                      <Bell size={9} />
                                      <span>
                                        {e.cancelReminderDue ? "Cancel Due" : "Cancel Alert"}
                                      </span>
                                    </span>
                                  )}
                              </div>
                              <div className="truncate text-[11px] text-[var(--kg-text-3)]">
                                {cat?.name ?? e.categoryId} ·{" "}
                                <span className="tabular-nums">{e.date}</span>
                              </div>
                            </div>
                          </div>

                          <span
                            className={`shrink-0 text-sm font-semibold tabular-nums ${
                              e.kind === "income"
                                ? "text-[var(--kg-green)]"
                                : isSavings
                                  ? ""
                                  : "text-[var(--kg-text-1)]"
                            }`}
                            style={
                              isSavings ? { color: "var(--kg-sig-text)" } : undefined
                            }
                            data-tooltip={exactMoneyTooltip(
                              e.amountMinor,
                              currency,
                              wholeUnitsOnly,
                            )}
                          >
                            {isCheckingInflow(e.kind) ? "+" : "−"}
                            {fmtMoney(e.amountMinor, currency, wholeUnitsOnly)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
