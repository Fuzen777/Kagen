import type { NotificationTarget } from "@fuzen/ui";
import type { Entry, OccurrenceView } from "./types.ts";

export type SettingsSection =
  | "sec-set-appearance"
  | "sec-set-periods"
  | "sec-set-reminders"
  | "sec-set-sync"
  | "sec-set-categories"
  | "sec-set-backup"
  | "sec-set-about";

/** Where clicking a message, or its line in the history, leads. */
export type NotificationRoute =
  /** `period` is any day in it: the one a payment is due on, for a message about that payment. */
  | { kind: "entry"; entryId: string; period: string }
  | { kind: "adjustment"; adjustmentId: string }
  | { kind: "view"; view: "overview" | "entries" | "accounts" | "templates" }
  | { kind: "settings"; section: SettingsSection };

const VIEW_LABELS = {
  overview: "Overview",
  entries: "Entries",
  accounts: "Accounts",
  templates: "Templates",
} as const;

/** The shared notifications keep a target as text, so a route is packed into its ID. */
export function toTarget(route: NotificationRoute): NotificationTarget {
  switch (route.kind) {
    case "entry":
      return { id: `entry|${route.entryId}|${route.period}`, label: "Entries" };
    case "adjustment":
      return { id: `adjustment|${route.adjustmentId}`, label: "Accounts" };
    case "view":
      return { id: `view|${route.view}`, label: VIEW_LABELS[route.view] };
    case "settings":
      return { id: `settings|${route.section}`, label: "Settings" };
  }
}

export function parseTarget(target: NotificationTarget | undefined): NotificationRoute | null {
  const [kind, first, second] = target?.id.split("|") ?? [];
  if (!first) return null;
  switch (kind) {
    case "entry":
      return second ? { kind, entryId: first, period: second } : null;
    case "adjustment":
      return { kind, adjustmentId: first };
    case "view":
      return first in VIEW_LABELS ? { kind, view: first as keyof typeof VIEW_LABELS } : null;
    case "settings":
      return first.startsWith("sec-set-") ? { kind, section: first as SettingsSection } : null;
    default:
      return null;
  }
}

/** "Google One · Pro": how a message names an entry. */
export function entryLabel(entry: Pick<Entry | OccurrenceView, "name" | "subtitle">): string {
  return entry.subtitle ? `${entry.name} · ${entry.subtitle}` : entry.name;
}

/** The entry that `next` has and `previous` hasn't. A new entry only gets its ID when it is saved. */
export function findAddedEntry(
  previous: readonly Entry[],
  next: readonly Entry[],
): Entry | undefined {
  const known = new Set(previous.map((entry) => entry.id));
  return next.find((entry) => !known.has(entry.id));
}

/** The version of a rule that applies now: an edit from a period onward adds one. */
export function findLatestVersion(entries: readonly Entry[], seriesId: string): Entry | undefined {
  return entries
    .filter((entry) => entry.seriesId === seriesId)
    .reduce<Entry | undefined>(
      (latest, entry) =>
        !latest || (entry.seriesVersion ?? 1) > (latest.seriesVersion ?? 1) ? entry : latest,
      undefined,
    );
}

function isOnScreen(selector: string): boolean {
  return [...document.querySelectorAll<HTMLElement>(selector)].some((row) => {
    const box = row.getBoundingClientRect();
    return box.height > 0 && box.bottom > 0 && box.top < window.innerHeight;
  });
}

/** Waits until React has drawn the last change. A hidden window never paints, so it doesn't wait long. */
export function afterNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    const fallback = setTimeout(resolve, 100);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(fallback);
        resolve();
      }, 0),
    );
  });
}

/**
 * Whether the list already shows this entry, so a message about it would only repeat what can be seen. A change to one
 * period shows on that period's row. A change to a rule also shows in Recurring Rules.
 */
export function isEntryOnScreen(entryId: string, scope: { periodId: string } | "rule"): boolean {
  const id = CSS.escape(entryId);
  return scope === "rule"
    ? isOnScreen(`[data-entry-id="${id}"], [data-rule-id="${id}"]`)
    : isOnScreen(`[data-entry-id="${id}"][data-period-id="${CSS.escape(scope.periodId)}"]`);
}

export function isAdjustmentOnScreen(adjustmentId: string): boolean {
  return isOnScreen(`[data-adjustment-id="${CSS.escape(adjustmentId)}"]`);
}
