import { countsInTotals } from "./paymentHelpers.ts";
import { shortDate } from "./periodHelpers.ts";
import type { OccurrenceView } from "./types.ts";

/** "Today · Jan 24", in the same style as the period's own dates. */
export function formatTodayBarDate(todayIso: string): string {
  return `Today · ${shortDate(todayIso)}`;
}

/** What the expenses dated after today, or still waiting for confirmation, add up to. The others count in As of Today. */
export function sumStillToPay(entries: readonly OccurrenceView[], todayIso: string): number {
  return entries
    .filter(
      (e) => e.kind === "expense" && countsInTotals(e) && (e.date > todayIso || e.confirmation),
    )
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
