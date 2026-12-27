import { describe, expect, it } from "vitest";
import { computeBudgetUsage } from "./overviewHelpers.ts";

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
