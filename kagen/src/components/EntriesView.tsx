import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  Bell,
  ChevronDown,
  ChevronRight,
  Layers,
  List,
  PauseCircle,
  Plus,
  Search,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import type {
  Category,
  EntriesHistoryView,
  OccurrenceView,
  PeriodSummary,
  RecurringRuleView,
} from "../types.ts";
import { balanceTone, exactMoneyTooltip, fmtMoney } from "../format.ts";
import type { EntriesMode } from "../entriesModeHelpers.ts";
import {
  areAllGroupsCollapsed,
  groupEntriesByCategory,
  readCollapsedCategories,
  saveCollapsedCategories,
  toggleCollapsedCategory,
} from "../categoryHelpers.ts";
import { CategoryIcon, resolveCategoryColor } from "../icons.tsx";
import {
  filterEntries,
  readEntriesCurveOpen,
  saveEntriesCurveOpen,
  type EntryScheduleFilter,
  type EntryTypeFilter,
} from "../entryFilterHelpers.ts";
import { buildEntryContextMenu, type EntryContextMenuHandlers } from "../entryContextMenu.tsx";
import { isCheckingInflow, isSavingsKind } from "../savingsHelpers.ts";
import { useTouchContextMenu } from "../touchContextMenu.ts";
import { BalanceCurve } from "./BalanceCurve.tsx";
import { EntriesHistoryPanel } from "./EntriesHistoryPanel.tsx";
import { RecurringRulesPanel } from "./RecurringRulesPanel.tsx";
import { StartingBalanceEditor } from "./StartingBalanceEditor.tsx";

interface Props {
  summary: PeriodSummary;
  mode: EntriesMode;
  onChangeMode: (next: EntriesMode) => void;
  recurringRules: RecurringRuleView[];
  entriesHistory: EntriesHistoryView | null;
  historyLoading: boolean;
  historyIncludeFuture: boolean;
  onToggleHistoryIncludeFuture: (next: boolean) => void;
  overduePaused: OccurrenceView[];
  onResumeToday: (occ: OccurrenceView) => void;
  onUnpauseEntry: (occ: OccurrenceView) => void;
  onDeleteOverdue: (occ: OccurrenceView) => void;
  onResumeRule: (occ: OccurrenceView) => void;
  categories: Category[];
  currency: string;
  wholeUnitsOnly?: boolean;
  groupByCategory: boolean;
  sortMode: string;
  initialCategoryFilter?: string;
  onToggleGroup: (next: boolean) => void;
  onChangeSort: (next: string) => void;
  onSaveStartingBalance: (minor: number) => void;
  onResetStartingBalance: () => void;
  onOpenAdjustSavings: (date: string) => void;
  onOpenAdd: () => void;
  onEditOccurrence: (occ: OccurrenceView) => void;
  menuHandlers: EntryContextMenuHandlers;
}

export function EntriesView({
  summary,
  mode,
  onChangeMode,
  recurringRules,
  entriesHistory,
  historyLoading,
  historyIncludeFuture,
  onToggleHistoryIncludeFuture,
  overduePaused,
  onResumeToday,
  onUnpauseEntry,
  onDeleteOverdue,
  onResumeRule,
  categories,
  currency,
  wholeUnitsOnly = false,
  groupByCategory,
  sortMode,
  initialCategoryFilter = "all",
  onToggleGroup,
  onChangeSort,
  onSaveStartingBalance,
  onResetStartingBalance,
  onOpenAdjustSavings,
  onOpenAdd,
  onEditOccurrence,
  menuHandlers,
}: Props) {
  const { getTriggerProps } = useTouchContextMenu();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<EntryTypeFilter>("all");
  const [scheduleFilter, setScheduleFilter] = useState<EntryScheduleFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter);
  const [editingAdjustment, setEditingAdjustment] = useState(false);
  const [confirmDeleteOverdueId, setConfirmDeleteOverdueId] = useState<string | null>(null);
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(() =>
    readCollapsedCategories(),
  );
  const [showCurve, setShowCurve] = useState<boolean>(() => readEntriesCurveOpen());

  const safeTone = balanceTone(summary.safeToSpendMinor, summary.overdraftLimitMinor);
  const hasSavingsTransfers =
    summary.totalSavingsDepositsMinor > 0 || summary.totalSavingsWithdrawalsMinor > 0;
  const savingsMetricLabel =
    summary.totalSavingsWithdrawalsMinor === 0
      ? "To Savings"
      : summary.totalSavingsDepositsMinor === 0
        ? "From Savings"
        : "Net Savings";

  const handleToggleCurve = () => {
    setShowCurve((prev) => {
      const next = !prev;
      saveEntriesCurveOpen(next);
      return next;
    });
  };

  const hasCombinedFilter = typeFilter !== "all" && scheduleFilter !== "all";
  const hasAnyFilter =
    typeFilter !== "all" || scheduleFilter !== "all" || categoryFilter !== "all";

  const showAdjustmentRow =
    summary.startingBalanceOverridden &&
    summary.startingBalanceAdjustmentMinor !== 0 &&
    typeFilter === "all" &&
    scheduleFilter === "all" &&
    categoryFilter === "all" &&
    !search.trim();

  const catMap = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c])),
    [categories],
  );

  const filtered = useMemo(() => {
    const rows = filterEntries(summary.entries, {
      typeFilter,
      scheduleFilter,
      categoryFilter,
      search,
      catMap,
    });
    if (sortMode === "amount") {
      rows.sort((a, b) => b.amountMinor - a.amountMinor);
    } else if (sortMode === "name") {
      rows.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      rows.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
    }
    return rows;
  }, [summary.entries, typeFilter, scheduleFilter, categoryFilter, search, sortMode, catMap]);

  const cycleSort = () => {
    const order = ["date", "amount", "name"];
    const next = order[(order.indexOf(sortMode) + 1) % order.length];
    onChangeSort(next);
  };

  const renderRow = (e: OccurrenceView) => {
    const cat = catMap[e.categoryId];
    const isSavings = isSavingsKind(e.kind);
    const isFlagged =
      !e.skipped && e.kind === "savings_withdrawal" && Boolean(e.savingsPoolNegative);

    const rowButton = (
      <button
        type="button"
        {...getTriggerProps({
          onTap: () => onEditOccurrence(e),
          getItems: () => buildEntryContextMenu(e, menuHandlers),
        })}
        className={`kg-focus kg-long-press-target flex min-h-12 min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-left text-xs transition hover:bg-[var(--kg-control)] ${
          isFlagged
            ? "rounded-lg sm:rounded-r-none"
            : "w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)] hover:border-[var(--kg-accent)]"
        } ${e.skipped || e.paused ? "opacity-65" : ""}`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--kg-control)] text-[var(--kg-text-2)]">
            <CategoryIcon
              name={cat?.icon ?? "sparkles"}
              color={resolveCategoryColor(cat)}
              size={15}
            />
          </span>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span
                className={`truncate font-medium text-[var(--kg-text-1)] ${
                  e.skipped ? "line-through" : ""
                }`}
                data-tooltip={e.subtitle ? `${e.name} · ${e.subtitle}` : e.name}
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
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: "var(--kg-sig-soft)",
                    color: "var(--kg-sig-text)",
                  }}
                >
                  {e.kind === "savings_deposit" ? "To Savings" : "From Savings"}
                </span>
              )}
              {isFlagged && (
                <span
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: "var(--kg-red-soft)",
                    color: "var(--kg-red)",
                  }}
                >
                  Pool Negative
                </span>
              )}
              {e.skipped && (
                <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] text-[var(--kg-text-3)]">
                  Skipped
                </span>
              )}
              {e.paused && (
                <span
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: "var(--kg-amber-soft)",
                    color: "var(--kg-amber)",
                  }}
                >
                  <PauseCircle size={10} />
                  <span>Paused</span>
                </span>
              )}
              {!e.skipped && e.overridden && (
                <span
                  className="rounded px-1.5 py-0.5 text-[11px]"
                  style={{ backgroundColor: "var(--kg-amber-soft)", color: "var(--kg-amber)" }}
                >
                  Edited This Period
                </span>
              )}
              {e.instalmentIndex && e.totalMonths && (
                <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--kg-text-2)]">
                  {e.instalmentIndex}/{e.totalMonths}
                </span>
              )}
              {e.schedule === "recurring" && !e.skipped && (
                <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] text-[var(--kg-text-3)]">
                  {e.frequencyMonths && e.frequencyMonths > 1
                    ? `Every ${e.frequencyMonths} mo`
                    : "Monthly"}
                </span>
              )}
              {e.schedule === "recurring" && !e.skipped && !isSavings && e.hasCancelReminder && (
                <span
                  data-tooltip={
                    e.cancelReminderDue
                      ? "Cancel Reminder Due"
                      : "Cancel Reminder Scheduled"
                  }
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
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
                  <Bell size={10} />
                  <span>{e.cancelReminderDue ? "Cancel Due" : "Cancel Alert"}</span>
                </span>
              )}
            </div>
            <div className="truncate text-[var(--kg-text-3)]">
              {cat?.name ?? e.categoryId} · <span className="tabular-nums">{e.date}</span>
              {e.projected ? " · Projected" : ""}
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
            isSavings
              ? { color: isFlagged ? "var(--kg-red)" : "var(--kg-sig-text)" }
              : undefined
          }
          data-tooltip={exactMoneyTooltip(e.amountMinor, currency, wholeUnitsOnly)}
        >
          {isCheckingInflow(e.kind) ? "+" : "−"}
          {fmtMoney(e.amountMinor, currency, wholeUnitsOnly)}
        </span>
      </button>
    );

    const rowKey = `${e.entryId}-${e.periodId}-${e.date}`;
    if (!isFlagged) {
      return <div key={rowKey}>{rowButton}</div>;
    }

    return (
      <div
        key={rowKey}
        className="flex flex-col overflow-hidden rounded-lg border bg-[var(--kg-surface)] sm:flex-row sm:items-stretch"
        style={{ borderColor: "var(--kg-red-border)" }}
      >
        {rowButton}
        <div className="flex shrink-0 items-center justify-end border-t border-[var(--kg-red-border)] px-2.5 py-1.5 sm:border-t-0 sm:border-l">
          <button
            type="button"
            onClick={() => onOpenAdjustSavings(e.date)}
            className="kg-focus h-8 cursor-pointer rounded-md bg-[var(--kg-red-soft)] px-2.5 text-xs font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
          >
            Adjust Balance
          </button>
        </div>
      </div>
    );
  };

  const grouped = useMemo(() => {
    if (!groupByCategory) return null;
    return groupEntriesByCategory(filtered, catMap);
  }, [filtered, groupByCategory, catMap]);

  const visibleGroupIds = useMemo(
    () => (grouped ? grouped.map(([catId]) => catId) : []),
    [grouped],
  );
  const allCollapsed = areAllGroupsCollapsed(visibleGroupIds, collapsedCats);

  const handleToggleCategoryGroup = (catId: string) => {
    setCollapsedCats((prev) => {
      const next = toggleCollapsedCategory(prev, catId);
      saveCollapsedCategories(next);
      return next;
    });
  };

  const handleToggleAllGroups = () => {
    setCollapsedCats((prev) => {
      const next = new Set(prev);
      if (allCollapsed) {
        for (const id of visibleGroupIds) next.delete(id);
      } else {
        for (const id of visibleGroupIds) next.add(id);
      }
      saveCollapsedCategories(next);
      return next;
    });
  };

  const activeRuleCount = useMemo(
    () => recurringRules.filter((r) => !r.ended).length,
    [recurringRules],
  );

  return (
    <div className="space-y-3">
      {/* Overdue Paused One-Time Entries Queue */}
      {overduePaused.length > 0 && (
        <section
          aria-label="Needs Attention"
          className="space-y-2.5 rounded-xl border bg-[var(--kg-surface)] p-3.5 text-xs"
          style={{ borderColor: "var(--kg-amber-border)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle size={15} className="shrink-0 text-[var(--kg-amber)]" />
              <h2 className="text-sm font-semibold text-[var(--kg-text-1)]">
                Needs Attention
              </h2>
              <span
                className="rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
                style={{
                  backgroundColor: "var(--kg-amber-soft)",
                  color: "var(--kg-amber)",
                }}
              >
                {overduePaused.length} overdue
              </span>
            </div>
            <span className="text-[11px] text-[var(--kg-text-3)]">
              Past-dated paused one-time entries
            </span>
          </div>

          <div className="space-y-2">
            {overduePaused.map((occ) => {
              const cat = catMap[occ.categoryId];
              const confirming = confirmDeleteOverdueId === occ.entryId;
              return (
                <div
                  key={`overdue-${occ.entryId}`}
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CategoryIcon
                      name={cat?.icon ?? "sparkles"}
                      color={resolveCategoryColor(cat)}
                      size={15}
                      className="shrink-0 text-[var(--kg-text-2)]"
                    />
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="truncate font-medium text-[var(--kg-text-1)]">
                          {occ.name}
                        </span>
                        {occ.subtitle && (
                          <span className="truncate text-[var(--kg-text-3)]">
                            · {occ.subtitle}
                          </span>
                        )}
                      </div>
                      <div className="tabular-nums text-[var(--kg-text-3)]">
                        {occ.date} ·{" "}
                        <span
                          className="font-medium text-[var(--kg-text-1)]"
                          data-tooltip={exactMoneyTooltip(
                            occ.amountMinor,
                            currency,
                            wholeUnitsOnly,
                          )}
                        >
                          {isCheckingInflow(occ.kind) ? "+" : "−"}
                          {fmtMoney(occ.amountMinor, currency, wholeUnitsOnly)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {confirming ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteOverdueId(null);
                            onDeleteOverdue(occ);
                          }}
                          className="kg-focus h-8 cursor-pointer rounded-md bg-[var(--kg-red-soft)] px-2.5 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteOverdueId(null)}
                          className="kg-focus h-8 cursor-pointer rounded-md px-2 text-[var(--kg-text-3)] hover:text-[var(--kg-text-1)]"
                        >
                          Keep
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onResumeToday(occ)}
                          className="kg-focus h-8 cursor-pointer rounded-md bg-[var(--kg-sig-fill)] px-2.5 font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
                        >
                          Resume Today
                        </button>
                        <button
                          type="button"
                          onClick={() => onUnpauseEntry(occ)}
                          className="kg-focus h-8 cursor-pointer rounded-md border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 font-medium text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
                        >
                          Unpause
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditOccurrence(occ)}
                          className="kg-focus h-8 cursor-pointer rounded-md px-2 font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteOverdueId(occ.entryId)}
                          className="kg-focus h-8 cursor-pointer rounded-md px-2 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-soft)]"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Shared Entries Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Entries View Mode"
          className="inline-flex gap-0.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)] p-0.5 text-xs"
        >
          {(
            [
              { id: "this_period", label: "This Period" },
              { id: "all_history", label: "All History" },
              { id: "recurring_rules", label: "Recurring Rules", count: activeRuleCount },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={mode === tab.id}
              onClick={() => onChangeMode(tab.id)}
              className={`kg-focus inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 font-medium ${
                mode === tab.id
                  ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                  : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
              }`}
            >
              <span>{tab.label}</span>
              {"count" in tab && tab.count > 0 && (
                <span className="rounded bg-[var(--kg-page)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--kg-text-3)]">
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {mode !== "this_period" && (
          <button
            type="button"
            onClick={onOpenAdd}
            className="kg-focus hidden h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--kg-sig-fill)] px-3 text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)] md:inline-flex"
          >
            <Plus size={14} />
            <span>Add Entry</span>
          </button>
        )}
      </div>

      {mode === "all_history" ? (
        <EntriesHistoryPanel
          history={entriesHistory}
          loading={historyLoading}
          includeFuture={historyIncludeFuture}
          onToggleIncludeFuture={onToggleHistoryIncludeFuture}
          categories={categories}
          currency={currency}
          wholeUnitsOnly={wholeUnitsOnly}
          onEditOccurrence={onEditOccurrence}
          menuHandlers={menuHandlers}
        />
      ) : mode === "recurring_rules" ? (
        <RecurringRulesPanel
          rules={recurringRules}
          categories={categories}
          currency={currency}
          wholeUnitsOnly={wholeUnitsOnly}
          onOpenAdd={onOpenAdd}
          onEditOccurrence={onEditOccurrence}
          onResumeRule={onResumeRule}
          menuHandlers={menuHandlers}
        />
      ) : (
        <>
      {/* Compact Live Period Summary Strip */}
      <section
        id="sec-en-summary"
        className="scroll-mt-4 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] px-3.5 py-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs tabular-nums">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <div>
              <span className="text-[var(--kg-text-3)]">Start </span>
              <span
                className="font-medium text-[var(--kg-text-1)]"
                data-tooltip={exactMoneyTooltip(
                  summary.startingBalanceMinor,
                  currency,
                  wholeUnitsOnly,
                )}
              >
                {fmtMoney(summary.startingBalanceMinor, currency, wholeUnitsOnly)}
              </span>
            </div>
            <div>
              <span className="text-[var(--kg-text-3)]">Income </span>
              <span
                className="font-medium text-[var(--kg-green)]"
                data-tooltip={exactMoneyTooltip(
                  summary.totalIncomeMinor,
                  currency,
                  wholeUnitsOnly,
                )}
              >
                {fmtMoney(summary.totalIncomeMinor, currency, wholeUnitsOnly)}
              </span>
            </div>
            <div>
              <span className="text-[var(--kg-text-3)]">Planned </span>
              <span
                className="font-medium text-[var(--kg-text-1)]"
                data-tooltip={exactMoneyTooltip(
                  summary.totalPlannedExpensesMinor,
                  currency,
                  wholeUnitsOnly,
                )}
              >
                {fmtMoney(summary.totalPlannedExpensesMinor, currency, wholeUnitsOnly)}
              </span>
            </div>
            {hasSavingsTransfers && (
              <div>
                <span className="text-[var(--kg-text-3)]">{savingsMetricLabel} </span>
                <span
                  className="font-medium"
                  style={{ color: "var(--kg-sig-text)" }}
                  data-tooltip={exactMoneyTooltip(
                    summary.netSavingsMinor,
                    currency,
                    wholeUnitsOnly,
                  )}
                >
                  {summary.netSavingsMinor > 0 ? "+" : summary.netSavingsMinor < 0 ? "−" : ""}
                  {fmtMoney(Math.abs(summary.netSavingsMinor), currency, wholeUnitsOnly)}
                </span>
              </div>
            )}
            <div>
              <span className="text-[var(--kg-text-3)]">Safe to Spend </span>
              <span
                className="font-semibold"
                style={{ color: safeTone.color }}
                data-tooltip={exactMoneyTooltip(
                  summary.safeToSpendMinor,
                  currency,
                  wholeUnitsOnly,
                )}
              >
                {fmtMoney(summary.safeToSpendMinor, currency, wholeUnitsOnly)}
              </span>
            </div>
          </div>

          {summary.balanceCurve.length > 0 && (
            <button
              type="button"
              aria-expanded={showCurve}
              onClick={handleToggleCurve}
              data-tooltip={showCurve ? "Hide Balance Curve" : "Show Balance Curve"}
              className={`kg-focus inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-medium ${
                showCurve
                  ? "border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                  : "border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
              }`}
            >
              <TrendingUp size={12} />
              <span>Curve</span>
              <ChevronDown
                size={12}
                className={`transition-transform duration-150 ${showCurve ? "rotate-180" : ""}`}
              />
            </button>
          )}
        </div>

        {showCurve && summary.balanceCurve.length > 0 && (
          <div className="mt-2.5 border-t border-[var(--kg-border-soft)] pt-2.5">
            <BalanceCurve
              compact
              points={summary.balanceCurve}
              overdraftLimitMinor={summary.overdraftLimitMinor}
              currency={currency}
              wholeUnitsOnly={wholeUnitsOnly}
              suggestedStartingBalanceMinor={summary.suggestedStartingBalanceMinor}
              startingBalanceAdjustmentMinor={summary.startingBalanceAdjustmentMinor}
              firstEntryDayIndex={summary.firstEntryDayIndex}
            />
          </div>
        )}
      </section>

      {/* Search & Controls */}
      <div id="sec-en-search" className="flex scroll-mt-4 flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--kg-text-3)]"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Entries…"
            className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] pr-3 pl-9 text-xs text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by Category"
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

        <button
          type="button"
          aria-pressed={groupByCategory}
          onClick={() => onToggleGroup(!groupByCategory)}
          className={`kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${
            groupByCategory
              ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
              : "border border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
          }`}
        >
          <Layers size={14} />
          <span>Group</span>
        </button>

        <button
          type="button"
          onClick={cycleSort}
          data-tooltip="Cycle Sort (Date / Amount / Name)"
          className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-xs font-medium text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
        >
          <ArrowUpDown size={14} />
          <span>Sort: {sortMode[0].toUpperCase() + sortMode.slice(1)}</span>
        </button>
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

          <div className="flex items-center gap-2">
            {groupByCategory && visibleGroupIds.length > 0 && (
              <button
                type="button"
                onClick={handleToggleAllGroups}
                className="kg-focus h-8 cursor-pointer rounded-md border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-xs font-medium text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
              >
                {allCollapsed ? "Expand All" : "Collapse All"}
              </button>
            )}
            <span className="text-xs tabular-nums text-[var(--kg-text-3)]">
              {filtered.length} {filtered.length === 1 ? "entry" : "entries"}
            </span>
          </div>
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
          {hasCombinedFilter && (
            <span
              className="ml-1 text-[11px] font-medium"
              style={{ color: "var(--kg-sig-text)" }}
            >
              Combined Filter Active
            </span>
          )}
          {hasAnyFilter && (
            <button
              type="button"
              onClick={() => {
                setTypeFilter("all");
                setScheduleFilter("all");
                setCategoryFilter("all");
              }}
              className="kg-focus h-7 cursor-pointer rounded-md px-2 text-[11px] font-medium text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Balance Adjustment Event (Excluded from Entry Counts & Totals) */}
      {showAdjustmentRow && (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setEditingAdjustment((v) => !v)}
            aria-expanded={editingAdjustment}
            className="kg-focus flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left text-xs transition hover:border-[var(--kg-amber)]"
            style={{
              backgroundColor: "var(--kg-surface)",
              borderColor: "var(--kg-amber-border)",
            }}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                style={{
                  backgroundColor: "var(--kg-amber-soft)",
                  color: "var(--kg-amber)",
                }}
              >
                <SlidersHorizontal size={15} />
              </span>
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate font-medium text-[var(--kg-text-1)]">
                    Balance Adjustment
                  </span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[11px]"
                    style={{
                      backgroundColor: "var(--kg-amber-soft)",
                      color: "var(--kg-amber)",
                    }}
                  >
                    Untracked Gap
                  </span>
                </div>
                <div className="truncate tabular-nums text-[var(--kg-text-3)]">
                  Period Start · {summary.start} ·{" "}
                  {fmtMoney(summary.suggestedStartingBalanceMinor, currency, wholeUnitsOnly)} →{" "}
                  {fmtMoney(summary.startingBalanceMinor, currency, wholeUnitsOnly)}
                </div>
              </div>
            </div>

            <span
              className="shrink-0 text-sm font-semibold tabular-nums text-[var(--kg-amber)]"
              data-tooltip={exactMoneyTooltip(
                summary.startingBalanceAdjustmentMinor,
                currency,
                wholeUnitsOnly,
              )}
            >
              {summary.startingBalanceAdjustmentMinor > 0 ? "+" : "−"}
              {fmtMoney(
                Math.abs(summary.startingBalanceAdjustmentMinor),
                currency,
                wholeUnitsOnly,
              )}
            </span>
          </button>

          {editingAdjustment && (
            <StartingBalanceEditor
              key={`adj-${summary.periodId}-${summary.startingBalanceMinor}`}
              suggestedMinor={summary.suggestedStartingBalanceMinor}
              currentMinor={summary.startingBalanceMinor}
              overridden={summary.startingBalanceOverridden}
              currency={currency}
              wholeUnitsOnly={wholeUnitsOnly}
              onSave={(minor) => {
                onSaveStartingBalance(minor);
                setEditingAdjustment(false);
              }}
              onResetAuto={() => {
                onResetStartingBalance();
                setEditingAdjustment(false);
              }}
              onCancel={() => setEditingAdjustment(false)}
            />
          )}
        </div>
      )}

      {/* List */}
      <div id="sec-en-list" className="scroll-mt-4 space-y-2">
      {filtered.length === 0 && !showAdjustmentRow ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-10 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--kg-control)] text-[var(--kg-text-3)]">
            <List size={18} />
          </div>
          <h3 className="text-sm font-semibold">No Matching Entries</h3>
          <p className="max-w-xs text-xs text-[var(--kg-text-3)]">
            Try clearing your filters or log a new entry for {summary.label}.
          </p>
          <button
            type="button"
            onClick={onOpenAdd}
            className="kg-focus mt-1 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--kg-sig-fill)] px-3.5 text-xs font-medium text-white hover:bg-[var(--kg-sig-fill-hover)]"
          >
            <Plus size={14} />
            <span>Add Entry</span>
          </button>
        </div>
      ) : filtered.length === 0 ? null : grouped ? (
        <div className="space-y-4">
          {grouped.map(([catId, rows]) => {
            const cat = catMap[catId];
            const isCollapsed = collapsedCats.has(catId);
            const net = rows
              .filter((r) => !r.skipped && !r.paused)
              .reduce(
                (acc, r) => acc + (isCheckingInflow(r.kind) ? r.amountMinor : -r.amountMinor),
                0,
              );
            return (
              <div key={catId} className="space-y-2">
                <button
                  type="button"
                  aria-expanded={!isCollapsed}
                  onClick={() => handleToggleCategoryGroup(catId)}
                  className="kg-focus group flex w-full cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-left text-xs hover:bg-[var(--kg-control)]"
                >
                  <ChevronRight
                    size={14}
                    className={`shrink-0 text-[var(--kg-text-3)] transition-transform duration-150 ${
                      isCollapsed ? "" : "rotate-90"
                    }`}
                  />
                  <CategoryIcon
                    name={cat?.icon ?? "sparkles"}
                    color={resolveCategoryColor(cat)}
                    size={14}
                    className="shrink-0 text-[var(--kg-text-2)]"
                  />
                  <span className="font-medium text-[var(--kg-text-2)] group-hover:text-[var(--kg-text-1)]">
                    {cat?.name ?? catId}
                  </span>
                  {isCollapsed && (
                    <span className="tabular-nums text-[11px] text-[var(--kg-text-3)]">
                      ({rows.length})
                    </span>
                  )}
                  <span className="flex-1 border-t border-[var(--kg-border)]" />
                  <span
                    className="tabular-nums text-[var(--kg-text-3)]"
                    data-tooltip={exactMoneyTooltip(net, currency, wholeUnitsOnly)}
                  >
                    {fmtMoney(net, currency, wholeUnitsOnly)}
                  </span>
                </button>
                {!isCollapsed && (
                  <div className="space-y-1.5">{rows.map(renderRow)}</div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-1.5">{filtered.map(renderRow)}</div>
      )}
      </div>
        </>
      )}
    </div>
  );
}
