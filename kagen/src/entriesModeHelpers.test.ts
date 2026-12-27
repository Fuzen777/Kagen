import { describe, expect, it } from "vitest";
import { filterHistoryPeriods, filterRecurringRules } from "./entriesModeHelpers.ts";
import type { Category, HistoryPeriodGroup, RecurringRuleView } from "./types.ts";

function makeRule(overrides: Partial<RecurringRuleView> = {}): RecurringRuleView {
  const entryId = overrides.entryId ?? "r1";
  return {
    entryId,
    seriesId: entryId,
    seriesVersion: 1,
    kind: "expense",
    schedule: "recurring",
    name: "Rule",
    subtitle: null,
    categoryId: "utilities",
    amountMinor: 5_000,
    baseDate: "2026-01-01",
    frequencyMonths: 1,
    endDate: null,
    totalMonths: null,
    paidInstalments: null,
    nextDueDate: "2026-04-01",
    latestDate: "2026-04-01",
    ended: false,
    hasSuccessor: false,
    hasCancelReminder: false,
    cancelReminderDue: false,
    anchorOccurrence: {
      entryId,
      seriesId: entryId,
      seriesVersion: 1,
      periodId: "2026-04-01",
      kind: "expense",
      schedule: overrides.schedule ?? "recurring",
      name: overrides.name ?? "Rule",
      subtitle: overrides.subtitle ?? null,
      categoryId: overrides.categoryId ?? "utilities",
      amountMinor: overrides.amountMinor ?? 5_000,
      date: "2026-04-01",
      baseDate: "2026-01-01",
      frequencyMonths: overrides.frequencyMonths ?? 1,
      instalmentIndex: null,
      totalMonths: overrides.totalMonths ?? null,
      skipped: false,
      overridden: false,
      projected: true,
      hasEndDate: false,
    },
    ...overrides,
  };
}

const catMap: Record<string, Category> = {
  utilities: { id: "utilities", name: "Utilities", icon: "zap", sortOrder: 0, archived: false, updatedAt: 1 },
  transport: { id: "transport", name: "Transport", icon: "car", sortOrder: 1, archived: false, updatedAt: 1 },
};

describe("filterRecurringRules", () => {
  const rules: RecurringRuleView[] = [
    makeRule({ entryId: "monthly", name: "Fiber", subtitle: "Orange", frequencyMonths: 1 }),
    makeRule({ entryId: "annual", name: "Car Insurance", categoryId: "transport", frequencyMonths: 12 }),
    makeRule({ entryId: "inst", name: "Scooter", schedule: "instalment", frequencyMonths: null, totalMonths: 4, paidInstalments: 2 }),
    makeRule({ entryId: "ended", name: "Old Gym", ended: true, nextDueDate: null }),
  ];

  it("hides ended rules by default and reveals them with showEnded", () => {
    expect(
      filterRecurringRules(rules, {
        filter: "all",
        showEnded: false,
        search: "",
        categoryFilter: "all",
        catMap,
      }).map((r) => r.entryId),
    ).toEqual(["monthly", "annual", "inst"]);

    expect(
      filterRecurringRules(rules, {
        filter: "all",
        showEnded: true,
        search: "",
        categoryFilter: "all",
        catMap,
      }).map((r) => r.entryId),
    ).toEqual(["monthly", "annual", "inst", "ended"]);
  });

  it("filters by monthly, non-monthly, instalment, category, and search", () => {
    expect(
      filterRecurringRules(rules, {
        filter: "monthly",
        showEnded: false,
        search: "",
        categoryFilter: "all",
        catMap,
      }).map((r) => r.entryId),
    ).toEqual(["monthly"]);

    expect(
      filterRecurringRules(rules, {
        filter: "non_monthly",
        showEnded: false,
        search: "",
        categoryFilter: "all",
        catMap,
      }).map((r) => r.entryId),
    ).toEqual(["annual"]);

    expect(
      filterRecurringRules(rules, {
        filter: "instalment",
        showEnded: false,
        search: "",
        categoryFilter: "all",
        catMap,
      }).map((r) => r.entryId),
    ).toEqual(["inst"]);

    expect(
      filterRecurringRules(rules, {
        filter: "all",
        showEnded: false,
        search: "orange",
        categoryFilter: "all",
        catMap,
      }).map((r) => r.entryId),
    ).toEqual(["monthly"]);

    expect(
      filterRecurringRules(rules, {
        filter: "all",
        showEnded: false,
        search: "transport",
        categoryFilter: "transport",
        catMap,
      }).map((r) => r.entryId),
    ).toEqual(["annual"]);
  });
});

describe("filterHistoryPeriods", () => {
  it("filters across periods, omits empty periods, and counts total matches", () => {
    const mar: HistoryPeriodGroup = {
      periodId: "2026-03-01",
      start: "2026-03-01",
      end: "2026-03-31",
      label: "Mar 1 – Mar 31",
      status: "current",
      incomeMinor: 0,
      expenseMinor: 5_000,
      netMinor: -5_000,
      entries: [
        makeRule({ entryId: "mar-sub", name: "Fiber", subtitle: "Orange", categoryId: "utilities" }).anchorOccurrence,
      ],
    };
    const feb: HistoryPeriodGroup = {
      periodId: "2026-02-01",
      start: "2026-02-01",
      end: "2026-02-28",
      label: "Feb 1 – Feb 28",
      status: "past",
      incomeMinor: 0,
      expenseMinor: 2_000,
      netMinor: -2_000,
      entries: [
        makeRule({ entryId: "feb-car", name: "Fuel", categoryId: "transport" }).anchorOccurrence,
      ],
    };
    const jan: HistoryPeriodGroup = {
      periodId: "2026-01-01",
      start: "2026-01-01",
      end: "2026-01-31",
      label: "Jan 1 – Jan 31",
      status: "past",
      incomeMinor: 0,
      expenseMinor: 5_000,
      netMinor: -5_000,
      entries: [
        makeRule({ entryId: "jan-sub", name: "Fiber", subtitle: "Pro", categoryId: "utilities" }).anchorOccurrence,
      ],
    };

    const res = filterHistoryPeriods([mar, feb, jan], {
      typeFilter: "expense",
      scheduleFilter: "all",
      categoryFilter: "all",
      search: "fiber",
      catMap,
    });
    expect(res.totalMatches).toBe(2);
    expect(res.periods.map((p) => p.period.periodId)).toEqual(["2026-03-01", "2026-01-01"]);

    const byCat = filterHistoryPeriods([mar, feb, jan], {
      typeFilter: "all",
      scheduleFilter: "all",
      categoryFilter: "transport",
      search: "",
      catMap,
    });
    expect(byCat.totalMatches).toBe(1);
    expect(byCat.periods.map((p) => p.period.periodId)).toEqual(["2026-02-01"]);
  });
});
