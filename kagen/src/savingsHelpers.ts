import type {
  EntryKind,
  OccurrenceView,
  SavingsAdjustmentMode,
  SavingsDirection,
  SavingsHistoryItem,
  SavingsSummaryView,
} from "./types.ts";

export function isSavingsKind(kind: EntryKind): boolean {
  return kind === "savings_deposit" || kind === "savings_withdrawal";
}

export function isCheckingInflow(kind: EntryKind): boolean {
  return kind === "income" || kind === "savings_withdrawal";
}

export function isCheckingOutflow(kind: EntryKind): boolean {
  return kind === "expense" || kind === "savings_deposit";
}

export function baseCashflowKind(kind: EntryKind): "expense" | "income" {
  return kind === "income" || kind === "savings_withdrawal" ? "income" : "expense";
}

export function toEntryKind(base: "expense" | "income", isSavings: boolean): EntryKind {
  if (!isSavings) return base;
  return base === "expense" ? "savings_deposit" : "savings_withdrawal";
}

export function resolveDefaultSavingsEntryKind(direction?: SavingsDirection): EntryKind {
  return direction === "withdraw" ? "savings_withdrawal" : "savings_deposit";
}

export function entryKindToggleLabel(base: "expense" | "income", isSavings: boolean): string {
  if (isSavings) {
    return base === "expense" ? "Deposit" : "Withdraw";
  }
  return base === "expense" ? "Expense" : "Income";
}

function eventOrderRank(item: SavingsHistoryItem): number {
  if (item.eventKind === "deposit") return 0;
  if (item.eventKind === "adjustment" && item.adjustment?.mode === "delta") return 1;
  if (item.eventKind === "withdrawal") return 2;
  return 3;
}

function sortHistoryChronological(history: readonly SavingsHistoryItem[]): SavingsHistoryItem[] {
  return [...history].sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    const rankCmp = eventOrderRank(a) - eventOrderRank(b);
    if (rankCmp !== 0) return rankCmp;
    if (a.adjustment && b.adjustment) {
      const tsCmp = a.adjustment.updatedAt - b.adjustment.updatedAt;
      if (tsCmp !== 0) return tsCmp;
      return a.adjustment.id.localeCompare(b.adjustment.id);
    }
    return a.id.localeCompare(b.id);
  });
}

function applyHistoryItem(running: number, item: SavingsHistoryItem): number {
  if (item.eventKind === "adjustment" && item.adjustment?.mode === "checkpoint") {
    return item.adjustment.amountMinor;
  }
  return running + item.deltaMinor;
}

/**
 * Replays the savings timeline chronologically to compute the running balance immediately
 * before a Checkpoint or Delta adjustment on `targetDate`, excluding `editingAdjustmentId`.
 */
export function computePriorSavingsBalanceForDate(
  savings: Pick<SavingsSummaryView, "history"> | null | undefined,
  targetDate: string,
  mode: SavingsAdjustmentMode,
  editingAdjustmentId?: string | null,
): number {
  if (!savings || !targetDate) return 0;
  const maxSameDayRank = mode === "delta" ? 1 : 3;
  let running = 0;

  for (const item of sortHistoryChronological(savings.history)) {
    if (editingAdjustmentId && item.adjustment?.id === editingAdjustmentId) {
      continue;
    }
    if (item.date > targetDate) break;
    if (item.date === targetDate && eventOrderRank(item) > maxSameDayRank) {
      break;
    }
    running = applyHistoryItem(running, item);
  }
  return running;
}

export interface WithdrawalEstimate {
  priorBalanceMinor: number;
  afterBalanceMinor: number;
  goesNegative: boolean;
}

/**
 * Estimates the Savings Pool balance on `draftDate` before and after a `From Savings`
 * withdrawal of `draftAmountMinor`, excluding `editingOccurrence` when editing an existing entry.
 */
export function estimateSavingsAfterWithdrawal(
  savings: Pick<SavingsSummaryView, "history"> | null | undefined,
  draftDate: string,
  draftAmountMinor: number,
  editingOccurrence?: Pick<OccurrenceView, "entryId" | "periodId" | "date"> | null,
): WithdrawalEstimate {
  const safeAmount = Math.max(0, Math.round(draftAmountMinor));
  if (!savings || !draftDate) {
    const afterBalanceMinor = -safeAmount;
    return {
      priorBalanceMinor: 0,
      afterBalanceMinor,
      goesNegative: afterBalanceMinor < 0,
    };
  }

  let running = 0;
  for (const item of sortHistoryChronological(savings.history)) {
    if (
      editingOccurrence &&
      item.occurrence &&
      item.occurrence.entryId === editingOccurrence.entryId &&
      item.occurrence.periodId === editingOccurrence.periodId &&
      item.occurrence.date === editingOccurrence.date
    ) {
      continue;
    }
    if (item.date > draftDate) break;
    if (item.date === draftDate && eventOrderRank(item) > 2) {
      break;
    }
    running = applyHistoryItem(running, item);
  }

  const afterBalanceMinor = running - safeAmount;
  return {
    priorBalanceMinor: running,
    afterBalanceMinor,
    goesNegative: afterBalanceMinor < 0,
  };
}
