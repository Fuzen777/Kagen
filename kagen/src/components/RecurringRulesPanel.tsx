import { useMemo, useState } from "react";
import { useContextMenu } from "@fuzen/ui/react";
import { Bell, PauseCircle, PlayCircle, Plus, Repeat, Search } from "lucide-react";
import {
  filterRecurringRules,
  type RecurringRuleFilter,
} from "../entriesModeHelpers.ts";
import { buildEntryContextMenu, type EntryContextMenuHandlers } from "../entryContextMenu.tsx";
import { exactMoneyTooltip, fmtMoney } from "../format.ts";
import { CategoryIcon, resolveCategoryColor } from "../icons.tsx";
import { isCheckingInflow, isSavingsKind } from "../savingsHelpers.ts";
import type { Category, OccurrenceView, RecurringRuleView } from "../types.ts";

interface Props {
  rules: RecurringRuleView[];
  categories: Category[];
  currency: string;
  wholeUnitsOnly?: boolean;
  onOpenAdd: () => void;
  onEditOccurrence: (occ: OccurrenceView) => void;
  onResumeRule: (occ: OccurrenceView) => void;
  menuHandlers: EntryContextMenuHandlers;
}

export function RecurringRulesPanel({
  rules,
  categories,
  currency,
  wholeUnitsOnly = false,
  onOpenAdd,
  onEditOccurrence,
  onResumeRule,
  menuHandlers,
}: Props) {
  const { openContextMenu } = useContextMenu();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [ruleFilter, setRuleFilter] = useState<RecurringRuleFilter>("all");
  const [showEnded, setShowEnded] = useState(false);

  const catMap = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c])),
    [categories],
  );

  const filtered = useMemo(
    () =>
      filterRecurringRules(rules, {
        filter: ruleFilter,
        showEnded,
        search,
        categoryFilter,
        catMap,
      }),
    [rules, ruleFilter, showEnded, search, categoryFilter, catMap],
  );

  const hasFilters =
    ruleFilter !== "all" || categoryFilter !== "all" || search.trim().length > 0;

  return (
    <div id="sec-en-rules" className="scroll-mt-4 space-y-3">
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
            placeholder="Search Rules…"
            className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] pr-3 pl-9 text-xs text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter Rules by Category"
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
            checked={showEnded}
            onChange={(e) => setShowEnded(e.target.checked)}
          />
          <span>Show Ended</span>
        </label>
      </div>

      {/* Filter Chips */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all", label: "All" },
              { id: "monthly", label: "Monthly" },
              { id: "non_monthly", label: "Non-Monthly" },
              { id: "instalment", label: "Instalments" },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              aria-pressed={ruleFilter === chip.id}
              onClick={() => setRuleFilter(chip.id)}
              className={`kg-focus h-8 cursor-pointer rounded-md px-2.5 text-xs font-medium ${
                ruleFilter === chip.id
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
                setRuleFilter("all");
                setCategoryFilter("all");
                setSearch("");
              }}
              className="kg-focus h-7 cursor-pointer rounded-md px-2 text-[11px] font-medium text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            >
              Clear Filters
            </button>
          )}
        </div>

        <span className="text-xs tabular-nums text-[var(--kg-text-3)]">
          {filtered.length} {filtered.length === 1 ? "rule" : "rules"}
        </span>
      </div>

      {/* Rules List */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-10 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--kg-control)] text-[var(--kg-text-3)]">
            <Repeat size={18} />
          </div>
          <h3 className="text-sm font-semibold">No Matching Rules</h3>
          <p className="max-w-xs text-xs text-[var(--kg-text-3)]">
            {rules.length === 0
              ? "Create a recurring or instalment entry to track it here across periods."
              : "Try clearing filters or toggling Show Ended."}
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
      ) : (
        <div className="space-y-1.5">
          {filtered.map((rule) => {
            const cat = catMap[rule.categoryId];
            const isSavings = isSavingsKind(rule.kind);
            const instalmentStep =
              rule.anchorOccurrence.instalmentIndex ?? rule.paidInstalments;
            const rowContent = (
              <button
                type="button"
                onClick={() => onEditOccurrence(rule.anchorOccurrence)}
                onContextMenu={(ev) =>
                  openContextMenu(
                    ev,
                    buildEntryContextMenu(rule.anchorOccurrence, menuHandlers),
                  )
                }
                className={`kg-focus flex min-h-12 min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-left text-xs transition hover:bg-[var(--kg-control)] ${
                  rule.paused && !rule.ended
                    ? "rounded-lg sm:rounded-r-none"
                    : "w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)] hover:border-[var(--kg-accent)]"
                } ${rule.ended ? "opacity-65" : rule.paused ? "opacity-80" : ""}`}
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
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span
                        className="truncate font-medium text-[var(--kg-text-1)]"
                        data-tooltip={
                          rule.subtitle ? `${rule.name} · ${rule.subtitle}` : rule.name
                        }
                      >
                        {rule.name}
                      </span>
                      {rule.subtitle && (
                        <span className="truncate text-[var(--kg-text-3)]">
                          · {rule.subtitle}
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
                          {rule.kind === "savings_deposit" ? "To Savings" : "From Savings"}
                        </span>
                      )}
                      {rule.schedule === "recurring" && (
                        <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--kg-text-2)]">
                          {rule.frequencyMonths && rule.frequencyMonths > 1
                            ? `Every ${rule.frequencyMonths} mo`
                            : "Monthly"}
                        </span>
                      )}
                      {rule.schedule === "instalment" && rule.totalMonths && (
                        <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--kg-text-2)]">
                          {instalmentStep ?? 0}/{rule.totalMonths}
                        </span>
                      )}
                      {rule.paused && !rule.ended && (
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
                      {rule.endDate && (
                        <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--kg-text-3)]">
                          Ends {rule.endDate}
                        </span>
                      )}
                      {rule.hasCancelReminder && !rule.ended && !rule.paused && (
                        <span
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
                          style={
                            rule.cancelReminderDue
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
                          <span>{rule.cancelReminderDue ? "Cancel Due" : "Cancel Alert"}</span>
                        </span>
                      )}
                      {rule.ended && (
                        <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] text-[var(--kg-text-3)]">
                          {rule.hasSuccessor ? "Replaced" : "Ended"}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[var(--kg-text-3)]">
                      {cat?.name ?? rule.categoryId} ·{" "}
                      <span className="tabular-nums">
                        {rule.ended
                          ? rule.latestDate
                            ? `Last ${rule.latestDate}`
                            : `Started ${rule.baseDate}`
                          : rule.paused
                            ? rule.pausedSince
                              ? `Paused since ${rule.pausedSince}`
                              : "Paused"
                            : rule.nextDueDate
                              ? `Next ${rule.nextDueDate}`
                              : `Started ${rule.baseDate}`}
                      </span>
                    </div>
                  </div>
                </div>

                <span
                  className={`shrink-0 text-sm font-semibold tabular-nums ${
                    rule.kind === "income"
                      ? "text-[var(--kg-green)]"
                      : isSavings
                        ? ""
                        : "text-[var(--kg-text-1)]"
                  }`}
                  style={isSavings ? { color: "var(--kg-sig-text)" } : undefined}
                  data-tooltip={exactMoneyTooltip(rule.amountMinor, currency, wholeUnitsOnly)}
                >
                  {isCheckingInflow(rule.kind) ? "+" : "−"}
                  {fmtMoney(rule.amountMinor, currency, wholeUnitsOnly)}
                </span>
              </button>
            );

            if (!rule.paused || rule.ended) {
              return <div key={rule.entryId}>{rowContent}</div>;
            }

            return (
              <div
                key={rule.entryId}
                className="flex flex-col overflow-hidden rounded-lg border bg-[var(--kg-surface)] sm:flex-row sm:items-stretch"
                style={{ borderColor: "var(--kg-amber-border)" }}
              >
                {rowContent}
                <div className="flex shrink-0 items-center justify-end border-t border-[var(--kg-amber-border)] px-2.5 py-1.5 sm:border-t-0 sm:border-l">
                  <button
                    type="button"
                    onClick={() => onResumeRule(rule.anchorOccurrence)}
                    className="kg-focus inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium hover:opacity-90"
                    style={{
                      backgroundColor: "var(--kg-amber-soft)",
                      color: "var(--kg-amber)",
                    }}
                  >
                    <PlayCircle size={13} />
                    <span>Resume</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
