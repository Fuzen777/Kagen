import { useMemo, useState } from "react";
import { useContextMenu } from "@fuzen/ui/react";
import { Bell, ChevronRight, History, Search } from "lucide-react";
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
  const { openContextMenu } = useContextMenu();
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
      {/* Search & Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--kg-text-3)]"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Across All Periods…"
            className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] pr-3 pl-9 text-xs text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter History by Category"
          className="h-9 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-xs text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
        >
          <option value="all">All Categories</option>
          {categories
            .filter((c) => !c.archived)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>

        <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-xs text-[var(--kg-text-2)]">
          <input
            type="checkbox"
            checked={includeFuture}
            onChange={(e) => onToggleIncludeFuture(e.target.checked)}
          />
          <span>Include Future</span>
        </label>
      </div>

      {/* Orthogonal Type + Schedule Filter Groups */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="min-w-[54px] text-[10px] font-semibold tracking-wider text-[var(--kg-text-3)] uppercase">
              Type
            </span>
            {(
              [
                { id: "all", label: "All" },
                { id: "expense", label: "Expenses" },
                { id: "income", label: "Income" },
                { id: "savings", label: "Savings" },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                aria-pressed={typeFilter === chip.id}
                onClick={() => setTypeFilter(chip.id)}
                className={`kg-focus h-8 cursor-pointer rounded-md px-2.5 text-xs font-medium ${
                  typeFilter === chip.id
                    ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                    : "border border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <span className="text-xs tabular-nums text-[var(--kg-text-3)]">
            {filtered.totalMatches}{" "}
            {filtered.totalMatches === 1 ? "entry" : "entries"} ·{" "}
            {filtered.periods.length}{" "}
            {filtered.periods.length === 1 ? "period" : "periods"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="min-w-[54px] text-[10px] font-semibold tracking-wider text-[var(--kg-text-3)] uppercase">
            Schedule
          </span>
          {(
            [
              { id: "all", label: "All" },
              { id: "one_time", label: "One-Time" },
              { id: "recurring", label: "Recurring" },
              { id: "instalment", label: "Instalments" },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              aria-pressed={scheduleFilter === chip.id}
              onClick={() => setScheduleFilter(chip.id)}
              className={`kg-focus h-8 cursor-pointer rounded-md px-2.5 text-xs font-medium ${
                scheduleFilter === chip.id
                  ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                  : "border border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
              }`}
            >
              {chip.label}
            </button>
          ))}
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setTypeFilter("all");
                setScheduleFilter("all");
                setCategoryFilter("all");
                setSearch("");
              }}
              className="kg-focus h-7 cursor-pointer rounded-md px-2 text-[11px] font-medium text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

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
                          onClick={() => onEditOccurrence(e)}
                          onContextMenu={(ev) =>
                            openContextMenu(
                              ev,
                              buildEntryContextMenu(e, menuHandlers),
                            )
                          }
                          className={`kg-focus flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2 text-left text-xs transition hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)] ${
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
