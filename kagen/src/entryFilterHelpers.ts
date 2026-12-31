import { isOnAccount } from "./accounts.ts";
import { isTransferKind } from "./savingsHelpers.ts";
import type { Category, OccurrenceView } from "./types.ts";

export type EntryTypeFilter = "all" | "expense" | "income" | "savings";
export type EntryScheduleFilter = "all" | "one_time" | "recurring" | "instalment";

export interface EntryFilterCriteria {
  typeFilter: EntryTypeFilter;
  scheduleFilter: EntryScheduleFilter;
  categoryFilter: string;
  /** Every account when left out. */
  accountFilter?: string;
  search: string;
  catMap: Readonly<Record<string, Category>>;
}

export function filterEntries(
  entries: readonly OccurrenceView[],
  {
    typeFilter,
    scheduleFilter,
    categoryFilter,
    accountFilter = "all",
    search,
    catMap,
  }: EntryFilterCriteria,
): OccurrenceView[] {
  let rows = [...entries];

  if (typeFilter === "expense") {
    rows = rows.filter((e) => e.kind === "expense");
  } else if (typeFilter === "income") {
    rows = rows.filter((e) => e.kind === "income");
  } else if (typeFilter === "savings") {
    rows = rows.filter((e) => isTransferKind(e.kind));
  }

  if (scheduleFilter !== "all") {
    rows = rows.filter((e) => e.schedule === scheduleFilter);
  }

  if (categoryFilter !== "all") {
    rows = rows.filter((e) => e.categoryId === categoryFilter);
  }

  if (accountFilter !== "all") {
    rows = rows.filter((e) => isOnAccount(e, accountFilter));
  }

  const q = search.trim().toLowerCase();
  if (q) {
    rows = rows.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        (e.subtitle ?? "").toLowerCase().includes(q) ||
        (catMap[e.categoryId]?.name ?? "").toLowerCase().includes(q),
    );
  }

  return rows;
}

export const ENTRIES_CURVE_OPEN_KEY = "kagen-entries-show-balance-curve";

export function readEntriesCurveOpen(
  storage?: Pick<Storage, "getItem"> | null,
): boolean {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    return store?.getItem(ENTRIES_CURVE_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveEntriesCurveOpen(
  open: boolean,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== "undefined"
          ? window.localStorage
          : null;
    store?.setItem(ENTRIES_CURVE_OPEN_KEY, open ? "1" : "0");
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}
