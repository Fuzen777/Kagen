import { describe, expect, it } from "vitest";
import {
  ENTRIES_CURVE_OPEN_KEY,
  filterEntries,
  readEntriesCurveOpen,
  saveEntriesCurveOpen,
} from "./entryFilterHelpers.ts";
import type { Category, EntryKind, EntrySchedule, OccurrenceView } from "./types.ts";

function makeOcc(
  id: string,
  kind: EntryKind,
  schedule: EntrySchedule,
  categoryId: string,
  name: string,
  subtitle?: string,
): OccurrenceView {
  return {
    entryId: id,
    seriesId: id,
    seriesVersion: 1,
    periodId: "2026-12",
    kind,
    schedule,
    name,
    subtitle: subtitle ?? null,
    categoryId,
    amountMinor: 1000,
    date: "2026-12-10",
    baseDate: "2026-12-10",
    frequencyMonths: schedule === "recurring" ? 1 : null,
    instalmentIndex: schedule === "instalment" ? 1 : null,
    totalMonths: schedule === "instalment" ? 4 : null,
    skipped: false,
    overridden: false,
    projected: false,
    hasEndDate: false,
  };
}

const catMap: Record<string, Category> = {
  income: { id: "income", name: "Income", icon: "wallet", sortOrder: 0, archived: false, updatedAt: 1 },
  tech: { id: "tech", name: "Tech", icon: "laptop", sortOrder: 1, archived: false, updatedAt: 1 },
  savings: { id: "savings", name: "Savings", icon: "piggy-bank", sortOrder: 2, archived: false, updatedAt: 1 },
  groceries: { id: "groceries", name: "Groceries", icon: "shopping-cart", sortOrder: 3, archived: false, updatedAt: 1 },
};

const sample: OccurrenceView[] = [
  makeOcc("e1", "income", "recurring", "income", "Salary"),
  makeOcc("e2", "expense", "one_time", "groceries", "Carrefour", "Weekly run"),
  makeOcc("e3", "expense", "instalment", "tech", "MacBook Pro", "Apple 4x"),
  makeOcc("e4", "savings_deposit", "recurring", "savings", "Emergency Fund"),
  makeOcc("e5", "savings_withdrawal", "one_time", "savings", "Trip Draw"),
];

describe("filterEntries", () => {
  it("filters independently by type", () => {
    expect(
      filterEntries(sample, {
        typeFilter: "expense",
        scheduleFilter: "all",
        categoryFilter: "all",
        search: "",
        catMap,
      }).map((e) => e.entryId),
    ).toEqual(["e2", "e3"]);

    expect(
      filterEntries(sample, {
        typeFilter: "savings",
        scheduleFilter: "all",
        categoryFilter: "all",
        search: "",
        catMap,
      }).map((e) => e.entryId),
    ).toEqual(["e4", "e5"]);
  });

  it("filters independently by schedule", () => {
    expect(
      filterEntries(sample, {
        typeFilter: "all",
        scheduleFilter: "one_time",
        categoryFilter: "all",
        search: "",
        catMap,
      }).map((e) => e.entryId),
    ).toEqual(["e2", "e5"]);

    expect(
      filterEntries(sample, {
        typeFilter: "all",
        scheduleFilter: "recurring",
        categoryFilter: "all",
        search: "",
        catMap,
      }).map((e) => e.entryId),
    ).toEqual(["e1", "e4"]);

    expect(
      filterEntries(sample, {
        typeFilter: "all",
        scheduleFilter: "instalment",
        categoryFilter: "all",
        search: "",
        catMap,
      }).map((e) => e.entryId),
    ).toEqual(["e3"]);
  });

  it("combines type, schedule, category, and search orthogonally", () => {
    expect(
      filterEntries(sample, {
        typeFilter: "savings",
        scheduleFilter: "recurring",
        categoryFilter: "all",
        search: "",
        catMap,
      }).map((e) => e.entryId),
    ).toEqual(["e4"]);

    expect(
      filterEntries(sample, {
        typeFilter: "expense",
        scheduleFilter: "instalment",
        categoryFilter: "tech",
        search: "apple",
        catMap,
      }).map((e) => e.entryId),
    ).toEqual(["e3"]);

    expect(
      filterEntries(sample, {
        typeFilter: "expense",
        scheduleFilter: "one_time",
        categoryFilter: "all",
        search: "grocer",
        catMap,
      }).map((e) => e.entryId),
    ).toEqual(["e2"]);
  });
});

describe("entries balance curve preference", () => {
  it("defaults to collapsed and persists open/closed state", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };

    expect(readEntriesCurveOpen(storage)).toBe(false);
    saveEntriesCurveOpen(true, storage);
    expect(map.get(ENTRIES_CURVE_OPEN_KEY)).toBe("1");
    expect(readEntriesCurveOpen(storage)).toBe(true);
    saveEntriesCurveOpen(false, storage);
    expect(map.get(ENTRIES_CURVE_OPEN_KEY)).toBe("0");
    expect(readEntriesCurveOpen(storage)).toBe(false);
  });

  it("handles missing or throwing storage gracefully", () => {
    expect(readEntriesCurveOpen(null)).toBe(false);
    expect(() => saveEntriesCurveOpen(true, null)).not.toThrow();

    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(readEntriesCurveOpen(throwing)).toBe(false);
    expect(() => saveEntriesCurveOpen(true, throwing)).not.toThrow();
  });
});
