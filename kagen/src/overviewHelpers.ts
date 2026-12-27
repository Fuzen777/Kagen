import type { PeriodSummary } from "./types.ts";

export type BudgetUsageTone = "normal" | "amber" | "red";

export interface BudgetUsage {
  outflowsMinor: number;
  availableMinor: number;
  rawPct: number | null;
  barPct: number;
  label: string;
  tone: BudgetUsageTone;
}

/**
 * Measures committed checking outflows against total available checking funds:
 * `(totalPlannedExpensesMinor + totalSavingsDepositsMinor) / (startingBalanceMinor + totalIncomeMinor + totalSavingsWithdrawalsMinor)`.
 */
export function computeBudgetUsage(
  summary: Pick<
    PeriodSummary,
    | "startingBalanceMinor"
    | "totalIncomeMinor"
    | "totalPlannedExpensesMinor"
    | "totalSavingsDepositsMinor"
    | "totalSavingsWithdrawalsMinor"
    | "safeToSpendMinor"
    | "overdraftLimitMinor"
  >,
): BudgetUsage {
  const outflowsMinor =
    summary.totalPlannedExpensesMinor + summary.totalSavingsDepositsMinor;
  const availableMinor =
    summary.startingBalanceMinor +
    summary.totalIncomeMinor +
    summary.totalSavingsWithdrawalsMinor;

  let rawPct: number | null;
  let barPct: number;
  let label: string;

  if (availableMinor > 0) {
    rawPct = (outflowsMinor / availableMinor) * 100;
    barPct = Math.max(0, Math.min(100, rawPct));
    label = `${Math.round(rawPct)}% used`;
  } else if (outflowsMinor <= 0) {
    rawPct = 0;
    barPct = 0;
    label = "—";
  } else {
    rawPct = null;
    barPct = 100;
    label = "100%+ used";
  }

  let tone: BudgetUsageTone = "normal";
  if (summary.safeToSpendMinor < summary.overdraftLimitMinor) {
    tone = "red";
  } else if (
    summary.safeToSpendMinor < 0 ||
    (rawPct !== null && rawPct >= 85) ||
    (availableMinor <= 0 && outflowsMinor > 0)
  ) {
    tone = "amber";
  }

  return {
    outflowsMinor,
    availableMinor,
    rawPct,
    barPct,
    label,
    tone,
  };
}
