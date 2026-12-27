import { describe, expect, it } from "vitest";
import {
  computeBudgetUsage,
  computeOverviewBreakdowns,
  groupCategoryExpenses,
  groupRadarInstalments,
} from "./overviewHelpers.ts";
import type { OccurrenceView } from "./types.ts";

function makeInstalment(overrides: Partial<OccurrenceView> = {}): OccurrenceView {
  return {
    entryId: "inst-1",
    seriesId: "inst-1",
    seriesVersion: 1,
    periodId: "2026-03-01",
    kind: "expense",
    schedule: "instalment",
    name: "Laptop",
    categoryId: "other",
    amountMinor: 10_000,
    date: "2026-03-10",
    baseDate: "2026-01-10",
    frequencyMonths: null,
    instalmentIndex: 3,
    totalMonths: 3,
    skipped: false,
    overridden: false,
    projected: false,
    hasEndDate: true,
    finalPeriodId: "2026-03-01",
    ...overrides,
  };
}

describe("computeBudgetUsage", () => {
  it("calculates healthy usage including savings deposits and withdrawals", () => {
    const usage = computeBudgetUsage({
      startingBalanceMinor: 50_000,
      totalIncomeMinor: 100_000,
      totalPlannedExpensesMinor: 60_000,
      totalSavingsDepositsMinor: 15_000,
      totalSavingsWithdrawalsMinor: 0,
      safeToSpendMinor: 75_000,
      overdraftLimitMinor: -10_000,
    });
    expect(usage.outflowsMinor).toBe(75_000);
    expect(usage.availableMinor).toBe(150_000);
    expect(usage.barPct).toBe(50);
    expect(usage.label).toBe("50% used");
    expect(usage.tone).toBe("normal");
  });

  it("includes savings withdrawals in available checking funds", () => {
    const usage = computeBudgetUsage({
      startingBalanceMinor: 0,
      totalIncomeMinor: 80_000,
      totalPlannedExpensesMinor: 80_000,
      totalSavingsDepositsMinor: 0,
      totalSavingsWithdrawalsMinor: 20_000,
      safeToSpendMinor: 20_000,
      overdraftLimitMinor: 0,
    });
    expect(usage.availableMinor).toBe(100_000);
    expect(usage.label).toBe("80% used");
    expect(usage.tone).toBe("normal");
  });

  it("marks >= 85% and allowed overdraft buffer as amber", () => {
    const highPct = computeBudgetUsage({
      startingBalanceMinor: 0,
      totalIncomeMinor: 100_000,
      totalPlannedExpensesMinor: 90_000,
      totalSavingsDepositsMinor: 0,
      totalSavingsWithdrawalsMinor: 0,
      safeToSpendMinor: 10_000,
      overdraftLimitMinor: -10_000,
    });
    expect(highPct.label).toBe("90% used");
    expect(highPct.tone).toBe("amber");

    const inBuffer = computeBudgetUsage({
      startingBalanceMinor: 0,
      totalIncomeMinor: 100_000,
      totalPlannedExpensesMinor: 105_000,
      totalSavingsDepositsMinor: 0,
      totalSavingsWithdrawalsMinor: 0,
      safeToSpendMinor: -5_000,
      overdraftLimitMinor: -10_000,
    });
    expect(inBuffer.barPct).toBe(100);
    expect(inBuffer.label).toBe("105% used");
    expect(inBuffer.tone).toBe("amber");
  });

  it("marks exceeding allowed overdraft as red and clamps bar width to 100%", () => {
    const over = computeBudgetUsage({
      startingBalanceMinor: 0,
      totalIncomeMinor: 100_000,
      totalPlannedExpensesMinor: 120_000,
      totalSavingsDepositsMinor: 0,
      totalSavingsWithdrawalsMinor: 0,
      safeToSpendMinor: -20_000,
      overdraftLimitMinor: -10_000,
    });
    expect(over.barPct).toBe(100);
    expect(over.label).toBe("120% used");
    expect(over.tone).toBe("red");
  });

  it("handles zero and negative available funds without NaN", () => {
    const zeroBoth = computeBudgetUsage({
      startingBalanceMinor: 0,
      totalIncomeMinor: 0,
      totalPlannedExpensesMinor: 0,
      totalSavingsDepositsMinor: 0,
      totalSavingsWithdrawalsMinor: 0,
      safeToSpendMinor: 0,
      overdraftLimitMinor: 0,
    });
    expect(zeroBoth.rawPct).toBe(0);
    expect(zeroBoth.barPct).toBe(0);
    expect(zeroBoth.label).toBe("—");
    expect(zeroBoth.tone).toBe("normal");

    const negAvailWithSpend = computeBudgetUsage({
      startingBalanceMinor: -5_000,
      totalIncomeMinor: 0,
      totalPlannedExpensesMinor: 10_000,
      totalSavingsDepositsMinor: 0,
      totalSavingsWithdrawalsMinor: 0,
      safeToSpendMinor: -15_000,
      overdraftLimitMinor: -20_000,
    });
    expect(negAvailWithSpend.rawPct).toBeNull();
    expect(negAvailWithSpend.barPct).toBe(100);
    expect(negAvailWithSpend.label).toBe("100%+ used");
    expect(negAvailWithSpend.tone).toBe("amber");
  });
});

describe("groupRadarInstalments", () => {
  it("buckets instalments into ending this period, ending next period, and ongoing", () => {
    const items = [
      makeInstalment({
        entryId: "this-exp",
        amountMinor: 5_000,
        date: "2026-03-02",
        finalPeriodId: "2026-03-01",
      }),
      makeInstalment({
        entryId: "this-sav",
        kind: "savings_deposit",
        amountMinor: 2_500,
        finalPeriodId: "2026-03-01",
      }),
      makeInstalment({
        entryId: "this-inc",
        kind: "income",
        amountMinor: 9_000,
        finalPeriodId: "2026-03-01",
      }),
      makeInstalment({
        entryId: "next-exp",
        amountMinor: 4_000,
        finalPeriodId: "2026-04-01",
      }),
      makeInstalment({
        entryId: "ongoing-exp",
        amountMinor: 12_000,
        finalPeriodId: "2028-02-01",
      }),
      makeInstalment({
        entryId: "unknown-final",
        amountMinor: 3_000,
        finalPeriodId: null,
      }),
    ];

    const grouped = groupRadarInstalments(items, "2026-03-01", "2026-04-01");
    expect(grouped.endingThisPeriod.map((i) => i.entryId)).toEqual([
      "this-exp",
      "this-sav",
      "this-inc",
    ]);
    expect(grouped.endingNextPeriod.map((i) => i.entryId)).toEqual(["next-exp"]);
    expect(grouped.ongoing.map((i) => i.entryId)).toEqual([
      "ongoing-exp",
      "unknown-final",
    ]);
    // Excludes income from freed-up outflow sum.
    expect(grouped.endingThisPeriodFreedMinor).toBe(7_500);
    expect(grouped.endingNextPeriodFreedMinor).toBe(4_000);
  });

  it("handles empty groups cleanly", () => {
    const grouped = groupRadarInstalments(
      [makeInstalment({ entryId: "far", finalPeriodId: "2027-06-01" })],
      "2026-03-01",
      "2026-04-01",
    );
    expect(grouped.endingThisPeriod).toEqual([]);
    expect(grouped.endingNextPeriod).toEqual([]);
    expect(grouped.ongoing).toHaveLength(1);
    expect(grouped.endingThisPeriodFreedMinor).toBe(0);
    expect(grouped.endingNextPeriodFreedMinor).toBe(0);
  });
});

describe("groupCategoryExpenses", () => {
  it("groups repeated titles case-insensitively across subtitles and excludes skipped/non-expense", () => {
    const entries: OccurrenceView[] = [
      makeInstalment({
        entryId: "g1",
        schedule: "one_time",
        categoryId: "groceries",
        name: "Carrefour",
        subtitle: "Express",
        amountMinor: 1_500,
        date: "2026-03-04",
      }),
      makeInstalment({
        entryId: "g2",
        schedule: "one_time",
        categoryId: "groceries",
        name: "carrefour",
        subtitle: "Hyper",
        amountMinor: 6_000,
        date: "2026-03-12",
      }),
      makeInstalment({
        entryId: "g3",
        schedule: "one_time",
        categoryId: "groceries",
        name: "Bakery",
        amountMinor: 800,
        date: "2026-03-09",
      }),
      makeInstalment({
        entryId: "g-skip",
        schedule: "one_time",
        categoryId: "groceries",
        name: "Carrefour",
        amountMinor: 9_000,
        skipped: true,
      }),
      makeInstalment({
        entryId: "g-inc",
        kind: "income",
        schedule: "one_time",
        categoryId: "groceries",
        name: "Refund",
        amountMinor: 2_000,
      }),
      makeInstalment({
        entryId: "g-sav",
        kind: "savings_deposit",
        schedule: "one_time",
        categoryId: "groceries",
        name: "Vault",
        amountMinor: 3_000,
      }),
      makeInstalment({
        entryId: "other-cat",
        schedule: "one_time",
        categoryId: "dining",
        name: "Cafe",
        amountMinor: 1_200,
      }),
    ];

    const groups = groupCategoryExpenses(entries, "groceries");
    expect(groups.map((g) => g.key)).toEqual(["carrefour", "bakery"]);
    expect(groups[0].totalMinor).toBe(7_500);
    expect(groups[0].displayTitle).toBe("carrefour");
    expect(groups[0].occurrences.map((o) => o.entryId)).toEqual(["g2", "g1"]);
    expect(groups[1].totalMinor).toBe(800);
    expect(groups[1].occurrences).toHaveLength(1);
  });
});

describe("computeOverviewBreakdowns", () => {
  it("separates income, instalments, and recurring expenses while excluding skipped, one-time expenses, and savings transfers", () => {
    const entries: OccurrenceView[] = [
      makeInstalment({
        entryId: "inc-salary",
        kind: "income",
        schedule: "recurring",
        name: "Salary",
        amountMinor: 250_000,
      }),
      makeInstalment({
        entryId: "inc-bonus",
        kind: "income",
        schedule: "one_time",
        name: "Bonus",
        amountMinor: 30_000,
      }),
      makeInstalment({
        entryId: "inc-skip",
        kind: "income",
        schedule: "recurring",
        name: "Skipped",
        amountMinor: 9_999,
        skipped: true,
      }),
      makeInstalment({
        entryId: "sav-dep",
        kind: "savings_deposit",
        schedule: "recurring",
        name: "Savings",
        amountMinor: 20_000,
      }),
      makeInstalment({
        entryId: "sav-wd",
        kind: "savings_withdrawal",
        schedule: "one_time",
        name: "Draw",
        amountMinor: 5_000,
      }),
      makeInstalment({
        entryId: "one-exp",
        kind: "expense",
        schedule: "one_time",
        name: "Coffee",
        amountMinor: 400,
      }),
      makeInstalment({
        entryId: "inst-laptop",
        kind: "expense",
        schedule: "instalment",
        name: "Laptop",
        amountMinor: 15_000,
      }),
      makeInstalment({
        entryId: "rec-rent",
        kind: "expense",
        schedule: "recurring",
        name: "Rent",
        amountMinor: 90_000,
      }),
      makeInstalment({
        entryId: "rec-sub",
        kind: "expense",
        schedule: "recurring",
        name: "Music",
        amountMinor: 1_200,
      }),
      makeInstalment({
        entryId: "rec-skip",
        kind: "expense",
        schedule: "recurring",
        name: "Paused Sub",
        amountMinor: 2_000,
        skipped: true,
      }),
      makeInstalment({
        entryId: "rec-paused",
        kind: "expense",
        schedule: "recurring",
        name: "Actually Paused Sub",
        amountMinor: 3_500,
        paused: true,
      }),
    ];

    const res = computeOverviewBreakdowns(entries);
    expect(res.incomeItems.map((i) => i.entryId)).toEqual(["inc-salary", "inc-bonus"]);
    expect(res.incomeTotalMinor).toBe(280_000);
    expect(res.instalmentItems.map((i) => i.entryId)).toEqual(["inst-laptop"]);
    expect(res.instalmentTotalMinor).toBe(15_000);
    expect(res.recurringItems.map((i) => i.entryId)).toEqual(["rec-rent", "rec-sub"]);
    expect(res.recurringTotalMinor).toBe(91_200);
    expect(res.commitmentsTotalMinor).toBe(106_200);
  });
});
