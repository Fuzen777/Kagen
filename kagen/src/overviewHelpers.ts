import { countsInTotals } from "./paymentHelpers.ts";
import type { OccurrenceView, PeriodSummary } from "./types.ts";

export interface OverviewBreakdowns {
  incomeItems: OccurrenceView[];
  incomeTotalMinor: number;
  instalmentItems: OccurrenceView[];
  instalmentTotalMinor: number;
  recurringItems: OccurrenceView[];
  recurringTotalMinor: number;
  commitmentsTotalMinor: number;
}

function compareBreakdownItems(a: OccurrenceView, b: OccurrenceView): number {
  return (
    b.amountMinor - a.amountMinor ||
    a.date.localeCompare(b.date) ||
    a.name.localeCompare(b.name)
  );
}

export function computeOverviewBreakdowns(
  entries: readonly OccurrenceView[],
): OverviewBreakdowns {
  const incomeItems: OccurrenceView[] = [];
  const instalmentItems: OccurrenceView[] = [];
  const recurringItems: OccurrenceView[] = [];
  let incomeTotalMinor = 0;
  let instalmentTotalMinor = 0;
  let recurringTotalMinor = 0;

  for (const e of entries) {
    if (
      !countsInTotals(e) ||
      e.kind === "savings_deposit" ||
      e.kind === "savings_withdrawal"
    ) {
      continue;
    }
    if (e.kind === "income") {
      incomeItems.push(e);
      incomeTotalMinor += e.amountMinor;
    } else if (e.schedule === "instalment") {
      instalmentItems.push(e);
      instalmentTotalMinor += e.amountMinor;
    } else if (e.schedule === "recurring") {
      recurringItems.push(e);
      recurringTotalMinor += e.amountMinor;
    }
  }

  incomeItems.sort(compareBreakdownItems);
  instalmentItems.sort(compareBreakdownItems);
  recurringItems.sort(compareBreakdownItems);

  return {
    incomeItems,
    incomeTotalMinor,
    instalmentItems,
    instalmentTotalMinor,
    recurringItems,
    recurringTotalMinor,
    commitmentsTotalMinor: instalmentTotalMinor + recurringTotalMinor,
  };
}

export interface CategoryTitleGroup {
  key: string;
  displayTitle: string;
  totalMinor: number;
  occurrences: OccurrenceView[];
}

export function groupCategoryExpenses(
  entries: readonly OccurrenceView[],
  categoryId: string,
): CategoryTitleGroup[] {
  const buckets = new Map<string, OccurrenceView[]>();
  for (const e of entries) {
    if (!countsInTotals(e) || e.kind !== "expense" || e.categoryId !== categoryId) {
      continue;
    }
    const key = e.name.trim().toLowerCase();
    const list = buckets.get(key);
    if (list) list.push(e);
    else buckets.set(key, [e]);
  }

  const groups: CategoryTitleGroup[] = [];
  for (const [key, list] of buckets) {
    list.sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (a.subtitle ?? "").localeCompare(b.subtitle ?? "") ||
        a.entryId.localeCompare(b.entryId),
    );
    const totalMinor = list.reduce((sum, item) => sum + item.amountMinor, 0);
    groups.push({
      key,
      displayTitle: list[0].name,
      totalMinor,
      occurrences: list,
    });
  }

  groups.sort(
    (a, b) =>
      b.totalMinor - a.totalMinor || a.displayTitle.localeCompare(b.displayTitle),
  );
  return groups;
}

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
