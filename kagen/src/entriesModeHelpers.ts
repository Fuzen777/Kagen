import { isOnAccount } from "./accounts.ts";
import { filterEntries, type EntryFilterCriteria } from "./entryFilterHelpers.ts";
import type {
  Category,
  HistoryPeriodGroup,
  OccurrenceView,
  RecurringRuleView,
} from "./types.ts";

export type EntriesMode = "this_period" | "all_history" | "recurring_rules";
export type RecurringRuleFilter = "all" | "monthly" | "non_monthly" | "instalment";

export interface FilteredHistoryPeriod {
  period: HistoryPeriodGroup;
  entries: OccurrenceView[];
}

export function filterHistoryPeriods(
  periods: readonly HistoryPeriodGroup[],
  criteria: EntryFilterCriteria,
): { periods: FilteredHistoryPeriod[]; totalMatches: number } {
  const matched: FilteredHistoryPeriod[] = [];
  let totalMatches = 0;

  for (const period of periods) {
    const entries = filterEntries(period.entries, criteria);
    if (entries.length === 0) continue;
    entries.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
    matched.push({ period, entries });
    totalMatches += entries.length;
  }

  return { periods: matched, totalMatches };
}

export interface RecurringRuleFilterCriteria {
  filter: RecurringRuleFilter;
  showEnded: boolean;
  search: string;
  categoryFilter: string;
  /** Every account when left out. */
  accountFilter?: string;
  catMap: Readonly<Record<string, Category>>;
}

export function filterRecurringRules(
  rules: readonly RecurringRuleView[],
  {
    filter,
    showEnded,
    search,
    categoryFilter,
    accountFilter = "all",
    catMap,
  }: RecurringRuleFilterCriteria,
): RecurringRuleView[] {
  let rows = showEnded ? [...rules] : rules.filter((r) => !r.ended);
  if (accountFilter !== "all") rows = rows.filter((r) => isOnAccount(r, accountFilter));

  if (filter === "monthly") {
    rows = rows.filter(
      (r) => r.schedule === "recurring" && (r.frequencyMonths ?? 1) === 1,
    );
  } else if (filter === "non_monthly") {
    rows = rows.filter(
      (r) => r.schedule === "recurring" && (r.frequencyMonths ?? 1) > 1,
    );
  } else if (filter === "instalment") {
    rows = rows.filter((r) => r.schedule === "instalment");
  }

  if (categoryFilter !== "all") {
    rows = rows.filter((r) => r.categoryId === categoryFilter);
  }

  const q = search.trim().toLowerCase();
  if (q) {
    rows = rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.subtitle ?? "").toLowerCase().includes(q) ||
        (catMap[r.categoryId]?.name ?? "").toLowerCase().includes(q),
    );
  }

  return rows;
}
