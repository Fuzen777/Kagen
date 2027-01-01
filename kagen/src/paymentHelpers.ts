import type { EntryKind, EntrySchedule, OccurrenceView } from "./types.ts";

const WORDS: Record<EntryKind, { now: string; done: string }> = {
  expense: { now: "Pay", done: "Paid" },
  income: { now: "Receive", done: "Received" },
  transfer_out: { now: "Transfer", done: "Transferred" },
  transfer_in: { now: "Transfer", done: "Transferred" },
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

/** Whether it belongs in the totals. Income that didn't come on its day is left out until it does. */
export function countsInTotals(
  occ: Pick<OccurrenceView, "kind" | "skipped" | "paused" | "confirmation">,
): boolean {
  return (
    !occ.skipped && !occ.paused && !(occ.kind === "income" && occ.confirmation === "overdue")
  );
}

export function confirmLabel(kind: EntryKind): string {
  return `Confirm ${WORDS[kind].done}`;
}

export function lateLabel(kind: EntryKind): string {
  return `${WORDS[kind].now} Late`;
}

/** Savings transfers never wait for confirmation, and what was confirmed is settled. */
export function canPayLate(occ: OccurrenceView): boolean {
  return (
    (occ.kind === "expense" || occ.kind === "income") &&
    !occ.skipped &&
    !occ.paused &&
    !occ.confirmation &&
    !occ.confirmed
  );
}

/**
 * From when an entry's payments wait for confirmation. For a rule that is today, so nothing already past becomes overdue.
 * A one-time entry waits whatever its date.
 */
export function confirmFrom(
  isRequired: boolean,
  previous: string | null | undefined,
  schedule: EntrySchedule,
  date: string,
  todayIso: string,
): string | null {
  if (!isRequired) return null;
  if (schedule === "one_time") return date;
  return previous ?? todayIso;
}

/** The day a payment is due on by its rule, which is what it is known by. */
export function dueDateOf(occ: Pick<OccurrenceView, "date" | "dueDate">): string {
  return occ.dueDate ?? occ.date;
}

/** What an edited payment's badge says. */
export function editedLabel(
  occ: Pick<OccurrenceView, "kind" | "date" | "dueDate" | "confirmed">,
): string {
  if (!occ.confirmed) return "Edited This Period";
  const { done } = WORDS[occ.kind];
  if (!occ.dueDate) return done;
  return `${done} ${occ.date < occ.dueDate ? "Early" : "Late"}`;
}
