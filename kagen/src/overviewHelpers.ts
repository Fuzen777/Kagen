import type { OccurrenceView, PeriodSummary } from "./types.ts";

export interface RadarInstalmentGroup {
  endingThisPeriod: OccurrenceView[];
  endingNextPeriod: OccurrenceView[];
  ongoing: OccurrenceView[];
  endingThisPeriodFreedMinor: number;
  endingNextPeriodFreedMinor: number;
}

function isOutflowKind(kind: OccurrenceView["kind"]): boolean {
  return kind === "expense" || kind === "savings_deposit";
}

export function groupRadarInstalments(
  items: OccurrenceView[],
  currentPeriodId: string,
  nextPeriodId: string,
): RadarInstalmentGroup {
  const endingThisPeriod: OccurrenceView[] = [];
  const endingNextPeriod: OccurrenceView[] = [];
  const ongoing: OccurrenceView[] = [];
  let endingThisPeriodFreedMinor = 0;
  let endingNextPeriodFreedMinor = 0;

  for (const item of items) {
    if (item.finalPeriodId === currentPeriodId) {
      endingThisPeriod.push(item);
      if (isOutflowKind(item.kind)) {
        endingThisPeriodFreedMinor += item.amountMinor;
      }
    } else if (item.finalPeriodId === nextPeriodId) {
      endingNextPeriod.push(item);
      if (isOutflowKind(item.kind)) {
        endingNextPeriodFreedMinor += item.amountMinor;
      }
    } else {
      ongoing.push(item);
    }
  }

  return {
    endingThisPeriod,
    endingNextPeriod,
    ongoing,
    endingThisPeriodFreedMinor,
    endingNextPeriodFreedMinor,
  };
}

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
