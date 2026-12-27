import type { Category, RecurringRuleView } from "./types.ts";

export type EntriesMode = "this_period" | "recurring_rules";
export type RecurringRuleFilter = "all" | "monthly" | "non_monthly" | "instalment";

export interface RecurringRuleFilterCriteria {
  filter: RecurringRuleFilter;
  showEnded: boolean;
  search: string;
  categoryFilter: string;
  catMap: Readonly<Record<string, Category>>;
}

export function filterRecurringRules(
  rules: readonly RecurringRuleView[],
  { filter, showEnded, search, categoryFilter, catMap }: RecurringRuleFilterCriteria,
): RecurringRuleView[] {
  let rows = showEnded ? [...rules] : rules.filter((r) => !r.ended);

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
