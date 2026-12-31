import type { OccurrenceView } from "./types.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Today · Jan 24", in the same style as the period's own dates. */
export function formatTodayBarDate(todayIso: string): string {
  const [, month, day] = todayIso.split("-").map(Number);
  return `Today · ${MONTHS[month - 1]} ${day}`;
}

/** What the expenses dated after today add up to. Today's own already count in As of Today. */
export function sumStillToPay(entries: readonly OccurrenceView[], todayIso: string): number {
  return entries
    .filter((e) => e.kind === "expense" && !e.skipped && !e.paused && e.date > todayIso)
    .reduce((total, e) => total + e.amountMinor, 0);
}

/** Where today falls in rows sorted newest first: after everything still to come. */
export function findTodayIndex(
  newestFirst: readonly Pick<OccurrenceView, "date">[],
  todayIso: string,
): number {
  const index = newestFirst.findIndex((e) => e.date <= todayIso);
  return index === -1 ? newestFirst.length : index;
}
