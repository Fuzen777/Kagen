import { describe, expect, it } from "vitest";
import {
  baseCashflowKind,
  computePriorSavingsBalanceForDate,
  entryKindToggleLabel,
  estimateSavingsAfterWithdrawal,
  isCheckingInflow,
  isCheckingOutflow,
  isTransferKind,
  resolveDefaultSavingsEntryKind,
  toEntryKind,
} from "./savingsHelpers.ts";
import type { SavingsHistoryItem, SavingsSummaryView } from "./types.ts";

function makeHistoryItem(overrides: Partial<SavingsHistoryItem>): SavingsHistoryItem {
  return {
    id: overrides.id ?? "item-1",
    eventKind: overrides.eventKind ?? "deposit",
    date: overrides.date ?? "2026-03-01",
    name: overrides.name ?? "Transfer",
    deltaMinor: overrides.deltaMinor ?? 0,
    balanceBeforeMinor: overrides.balanceBeforeMinor ?? 0,
    balanceAfterMinor: overrides.balanceAfterMinor ?? 0,
    projected: overrides.projected ?? false,
    causesNegative: overrides.causesNegative ?? false,
    occurrence: overrides.occurrence ?? null,
    adjustment: overrides.adjustment ?? null,
  };
}

describe("savingsHelpers", () => {
  it("maps entry kinds accurately between checking cashflow and savings transfers", () => {
    expect(isTransferKind("expense")).toBe(false);
    expect(isTransferKind("income")).toBe(false);
    expect(isTransferKind("transfer_out")).toBe(true);
    expect(isTransferKind("transfer_in")).toBe(true);

    expect(isCheckingInflow("income")).toBe(true);
    expect(isCheckingInflow("transfer_in")).toBe(true);
    expect(isCheckingInflow("expense")).toBe(false);
    expect(isCheckingInflow("transfer_out")).toBe(false);

    expect(isCheckingOutflow("expense")).toBe(true);
    expect(isCheckingOutflow("transfer_out")).toBe(true);
    expect(isCheckingOutflow("income")).toBe(false);
    expect(isCheckingOutflow("transfer_in")).toBe(false);

    expect(baseCashflowKind("transfer_out")).toBe("expense");
    expect(baseCashflowKind("transfer_in")).toBe("income");
    expect(toEntryKind("expense", true)).toBe("transfer_out");
    expect(toEntryKind("income", true)).toBe("transfer_in");
    expect(toEntryKind("expense", false)).toBe("expense");

    expect(resolveDefaultSavingsEntryKind(undefined)).toBe("transfer_out");
    expect(resolveDefaultSavingsEntryKind("deposit")).toBe("transfer_out");
    expect(resolveDefaultSavingsEntryKind("withdraw")).toBe("transfer_in");

    expect(entryKindToggleLabel("expense", false)).toBe("Expense");
    expect(entryKindToggleLabel("income", false)).toBe("Income");
    expect(entryKindToggleLabel("expense", true)).toBe("Deposit");
    expect(entryKindToggleLabel("income", true)).toBe("Withdraw");
  });

  it("computes prior balance for checkpoint and delta adjustments while excluding edited item", () => {
    const savings: Pick<SavingsSummaryView, "history"> = {
      history: [
        makeHistoryItem({
          id: "adj::chk-1",
          eventKind: "adjustment",
          date: "2026-03-10",
          deltaMinor: 20_000,
          adjustment: {
            id: "chk-1",
            date: "2026-03-10",
            mode: "checkpoint",
            amountMinor: 100_000,
            updatedAt: 200,
          },
        }),
        makeHistoryItem({
          id: "wdr::w1",
          eventKind: "withdrawal",
          date: "2026-03-10",
          deltaMinor: -10_000,
        }),
        makeHistoryItem({
          id: "adj::del-1",
          eventKind: "adjustment",
          date: "2026-03-10",
          deltaMinor: 5_000,
          adjustment: {
            id: "del-1",
            date: "2026-03-10",
            mode: "delta",
            amountMinor: 5_000,
            updatedAt: 150,
          },
        }),
        makeHistoryItem({
          id: "dep::d1",
          eventKind: "deposit",
          date: "2026-03-01",
          deltaMinor: 85_000,
        }),
      ],
    };

    // Before delta on Mar 10: deposit (85k) + existing delta (5k) = 90k.
    expect(computePriorSavingsBalanceForDate(savings, "2026-03-10", "delta")).toBe(90_000);
    // Editing del-1 excludes it -> 85k.
    expect(computePriorSavingsBalanceForDate(savings, "2026-03-10", "delta", "del-1")).toBe(
      85_000,
    );
    // Editing chk-1 excludes it -> deposit (85k) + delta (5k) - withdrawal (10k) = 80k.
    expect(
      computePriorSavingsBalanceForDate(savings, "2026-03-10", "checkpoint", "chk-1"),
    ).toBe(80_000);
    // After Mar 10 checkpoint, balance on Mar 15 is 100k.
    expect(computePriorSavingsBalanceForDate(savings, "2026-03-15", "checkpoint")).toBe(100_000);
  });

  it("estimates withdrawal impact and avoids double-counting when editing an existing withdrawal", () => {
    const savings: Pick<SavingsSummaryView, "history"> = {
      history: [
        makeHistoryItem({
          id: "wdr::w1",
          eventKind: "withdrawal",
          date: "2026-03-10",
          deltaMinor: -30_000,
          occurrence: {
            entryId: "w1",
            seriesId: "w1",
            seriesVersion: 1,
            periodId: "2026-03-01",
            kind: "transfer_in",
            schedule: "one_time",
            name: "Draw",
            categoryId: "savings",
            amountMinor: 30_000,
            date: "2026-03-10",
            baseDate: "2026-03-10",
            frequencyMonths: null,
            instalmentIndex: null,
            totalMonths: null,
            skipped: false,
            overridden: false,
            projected: false,
            hasEndDate: false,
          },
        }),
        makeHistoryItem({
          id: "dep::d1",
          eventKind: "deposit",
          date: "2026-03-01",
          deltaMinor: 50_000,
        }),
      ],
    };

    // New 25k withdrawal on Mar 12 after 50k - 30k = 20k dips to -5k.
    expect(estimateSavingsAfterWithdrawal(savings, "2026-03-12", 25_000)).toEqual({
      priorBalanceMinor: 20_000,
      afterBalanceMinor: -5_000,
      goesNegative: true,
    });

    // Editing w1 from 30k -> 45k excludes old 30k (prior 50k) -> +5k healthy.
    expect(
      estimateSavingsAfterWithdrawal(savings, "2026-03-10", 45_000, {
        entryId: "w1",
        periodId: "2026-03-01",
        date: "2026-03-10",
      }),
    ).toEqual({
      priorBalanceMinor: 50_000,
      afterBalanceMinor: 5_000,
      goesNegative: false,
    });
  });
});
