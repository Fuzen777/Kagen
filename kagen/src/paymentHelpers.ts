import type { EntryKind, OccurrenceView } from "./types.ts";

const WORDS: Record<EntryKind, { now: string; done: string }> = {
  expense: { now: "Pay", done: "Paid" },
  income: { now: "Receive", done: "Received" },
  savings_deposit: { now: "Transfer", done: "Transferred" },
  savings_withdrawal: { now: "Transfer", done: "Transferred" },
};

/** "Pay Early" for a bill, "Receive Early" for a salary. */
export function earlyLabel(kind: EntryKind): string {
  return `${WORDS[kind].now} Early`;
}

export function canPayEarly(
  occ: Pick<OccurrenceView, "date" | "skipped" | "paused">,
  todayIso: string,
): boolean {
  return occ.date > todayIso && !occ.skipped && !occ.paused;
}

/** What an edited payment's badge says. */
export function editedLabel(
  occ: Pick<OccurrenceView, "kind" | "date" | "dueDate">,
  todayIso: string,
): string {
  return occ.dueDate && occ.date < occ.dueDate && occ.date <= todayIso
    ? `${WORDS[occ.kind].done} Early`
    : "Edited This Period";
}
