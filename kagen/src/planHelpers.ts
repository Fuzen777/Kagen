import { shortDate } from "./periodHelpers.ts";
import { computeUpcomingRenewals } from "./reminderHelpers.ts";
import type { Entry, EntryKind, LastPayment } from "./types.ts";

export type EndsMode = "never" | "after" | "on_date";

/** How the Ends field is set. The count and the date are both kept, so switching back and forth loses nothing. */
export interface Ends {
  mode: EndsMode;
  count: string;
  date: string;
}

export interface ResolvedEnds {
  /** What is stored: the day before the first payment that isn't charged. */
  endDate: string | null;
  ending: LastPayment | null;
  error: string | null;
}

export function endsFromDate(endDate: string | null | undefined): Ends {
  return { mode: endDate ? "on_date" : "never", count: "1", date: endDate ?? "" };
}

function dayBefore(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
}

/**
 * Works out the last payment of a rule due on `anchor` and every `frequencyMonths` after it, counting from `from`.
 */
export function resolveEnds(
  ends: Ends,
  anchor: string,
  from: string,
  frequencyMonths: number,
): ResolvedEnds {
  if (ends.mode === "never") return { endDate: null, ending: null, error: null };
  const fail = (error: string) => ({ endDate: null, ending: null, error });
  const dues = computeUpcomingRenewals(anchor, frequencyMonths, null, from, 600);
  if (dues.length === 0) return fail("Pick a start date first.");

  let last: number;
  if (ends.mode === "after") {
    const count = Math.floor(Number(ends.count));
    if (!Number.isFinite(count) || count < 1) return fail("Enter at least 1 payment.");
    last = count - 1;
  } else {
    if (!ends.date) return fail("Pick an end date.");
    last = dues.findLastIndex((due) => due <= ends.date);
    if (last < 0) return fail(`Pick ${shortDate(dues[0])} or a later date.`);
  }
  if (last + 1 >= dues.length) return fail("That is too far away.");
  const ending = { date: dues[last], notCharged: dues[last + 1] };
  return { endDate: dayBefore(ending.notCharged), ending, error: null };
}

export function endingText(ending: LastPayment): string {
  return `Last payment: ${shortDate(ending.date)}. Nothing on ${shortDate(ending.notCharged)}.`;
}

const isSamePlan = (a: Entry, b: Entry) =>
  a.name === b.name && (a.subtitle ?? "") === (b.subtitle ?? "");

/** The version of this rule that has none after it. */
export function latestVersion(entries: readonly Entry[], entryId: string): Entry | undefined {
  let entry = entries.find((item) => item.id === entryId);
  for (let guard = 0; entry && guard < entries.length; guard += 1) {
    const current: Entry = entry;
    const next = entries.find((item) => item.previousEntryId === current.id);
    if (!next) break;
    entry = next;
  }
  return entry;
}

/**
 * Whether a rule goes on, was stopped but still runs, or is over. One that another plan took over from is over too, even
 * before its end date, since that plan is the one to stop.
 */
export function planState(
  entries: readonly Entry[],
  entryId: string,
  todayIso: string,
): "renewing" | "stopped" | "over" {
  const entry = entries.find((item) => item.id === entryId);
  const latest = latestVersion(entries, entryId);
  if (!entry || !latest || latest.schedule !== "recurring" || !isSamePlan(entry, latest)) {
    return "over";
  }
  if (!latest.endDate) return "renewing";
  return latest.endDate >= todayIso ? "stopped" : "over";
}

/** Subscriptions with this title that still run on `startDate`, which a new one may be meant to replace. */
export function findRunningPlans(
  entries: readonly Entry[],
  title: string,
  kind: EntryKind,
  startDate: string,
): Entry[] {
  const wanted = title.trim().toLowerCase();
  if (!wanted || !startDate) return [];
  return entries.filter(
    (entry) =>
      entry.schedule === "recurring" &&
      entry.kind === kind &&
      entry.name.trim().toLowerCase() === wanted &&
      entry.date < startDate &&
      (!entry.endDate || entry.endDate >= startDate) &&
      !entries.some((next) => next.previousEntryId === entry.id),
  );
}

/** "Pro won't renew on Jan 15. Its Dec 15 payment stays." */
export function replacesText(entry: Entry, startDate: string): string {
  const step = entry.frequencyMonths ?? 1;
  const dues = computeUpcomingRenewals(entry.date, step, null, entry.date, 600);
  const next = dues.find((due) => due >= startDate);
  const last = dues.findLast((due) => due < startDate);
  const plan = entry.subtitle || entry.name;
  return [
    next && `${plan} won't renew on ${shortDate(next)}.`,
    last && `Its ${shortDate(last)} payment stays.`,
  ]
    .filter(Boolean)
    .join(" ");
}
