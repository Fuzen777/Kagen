import type { Account, EntryKind, KagenData, OccurrenceView } from "./types.ts";

export const CHECKING_ID = "checking";
export const FIRST_SAVINGS_ID = "savings";

/** An entry, a rule or a payment: whatever moves money. */
export type Movement = Pick<OccurrenceView, "kind" | "accountId" | "transferAccountId">;

/** The budget's accounts, for the rows and labels that name them. Set before each render, like the money format. */
let known: readonly Account[] = [];

export function setKnownAccounts(accounts: readonly Account[]): void {
  known = accounts;
}

export function accountName(id: string | null | undefined): string {
  return known.find((account) => account.id === id)?.name ?? "Unknown";
}

const isTransfer = (kind: EntryKind) => kind === "transfer_out" || kind === "transfer_in";

export function everydayAccounts(accounts: readonly Account[] = known): Account[] {
  return accounts.filter((account) => account.kind === "everyday" && !account.archived);
}

export function savingsAccounts(accounts: readonly Account[] = known): Account[] {
  return accounts.filter((account) => account.kind === "savings" && !account.archived);
}

/** With one everyday account and one savings account, nothing ever needs to ask which. */
export function hasAccountChoice(accounts: readonly Account[] = known): boolean {
  return everydayAccounts(accounts).length > 1 || savingsAccounts(accounts).length > 1;
}

/** The account new entries go to. */
export function mainAccountId(accounts: readonly Account[], wanted: string): string {
  const usable = everydayAccounts(accounts);
  return (usable.find((account) => account.id === wanted) ?? usable[0])?.id ?? CHECKING_ID;
}

/** The two sides of a transfer. */
export function transferSides(movement: Movement): { from: string; to: string } {
  const own = movement.accountId ?? CHECKING_ID;
  const other = movement.transferAccountId ?? FIRST_SAVINGS_ID;
  return movement.kind === "transfer_in" ? { from: other, to: own } : { from: own, to: other };
}

/** What a transfer's badge says: its two accounts, or only the direction when there is a single pair. */
export function transferLabel(movement: Movement): string {
  if (!hasAccountChoice()) return movement.kind === "transfer_out" ? "To Savings" : "From Savings";
  const { from, to } = transferSides(movement);
  return `${accountName(from)} → ${accountName(to)}`;
}

/** The account to name on a row, when there is more than one it could be. */
export function rowAccountName(movement: Movement): string | null {
  if (isTransfer(movement.kind)) return null;
  const id = movement.accountId ?? CHECKING_ID;
  return everydayAccounts().length > 1 || id !== CHECKING_ID ? accountName(id) : null;
}

/** Whether it adds to or takes from the accounts in Safe to Spend. A transfer between two of them does neither. */
export function flowDirection(movement: Movement): 1 | -1 | 0 {
  if (movement.kind === "income") return 1;
  if (movement.kind === "expense") return -1;
  const { from, to } = transferSides(movement);
  const counts = (id: string) =>
    known.find((account) => account.id === id)?.included ?? id === CHECKING_ID;
  if (counts(from) === counts(to)) return 0;
  return counts(to) ? 1 : -1;
}

export function flowSign(movement: Movement): "+" | "−" | "" {
  const direction = flowDirection(movement);
  return direction > 0 ? "+" : direction < 0 ? "−" : "";
}

export function isOnAccount(movement: Movement, accountId: string): boolean {
  if (!isTransfer(movement.kind)) return (movement.accountId ?? CHECKING_ID) === accountId;
  const { from, to } = transferSides(movement);
  return from === accountId || to === accountId;
}

/** The Account filter of the Entries views. Archived accounts are left out, unless one is the current filter. */
export function accountFilterOptions(
  accounts: readonly Account[],
  current: string,
): { id: string; label: string }[] {
  return [
    { id: "all", label: "All Accounts" },
    ...accounts
      .filter((account) => !account.archived || account.id === current)
      .map((account) => ({ id: account.id, label: account.name })),
  ];
}

/** What transfers did to Safe to Spend over a period, for the totals strip. */
export function transferTotal(summary: {
  totalSavingsDepositsMinor: number;
  totalSavingsWithdrawalsMinor: number;
}): { label: string; minor: number } | null {
  const { totalSavingsDepositsMinor: out, totalSavingsWithdrawalsMinor: back } = summary;
  if (out === 0 && back === 0) return null;
  if (hasAccountChoice()) return { label: "Transfers", minor: back - out };
  const label = back === 0 ? "To Savings" : out === 0 ? "From Savings" : "Net Savings";
  return { label, minor: out - back };
}

/** Whether anything would be lost with this account. One that is used can only be archived. */
export function isAccountUsed(data: KagenData, accountId: string): boolean {
  return (
    accountId === CHECKING_ID ||
    accountId === FIRST_SAVINGS_ID ||
    data.entries.some((entry) => isOnAccount(entry, accountId)) ||
    data.savingsAdjustments.some((item) => (item.accountId ?? FIRST_SAVINGS_ID) === accountId) ||
    data.periods.some((period) => period.otherBalances?.[accountId] !== undefined)
  );
}
