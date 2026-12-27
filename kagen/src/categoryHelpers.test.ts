import { describe, expect, it } from "vitest";
import {
  areAllGroupsCollapsed,
  canDeleteCategory,
  COLLAPSED_CATEGORY_GROUPS_KEY,
  countCategoryReferences,
  formatCategoryDeleteTooltip,
  groupEntriesByCategory,
  isProtectedCategory,
  readCollapsedCategories,
  saveCollapsedCategories,
  toggleCollapsedCategory,
} from "./categoryHelpers.ts";
import type { Category, Entry, PeriodOverride, Template } from "./types.ts";

function makeCategory(
  id: string,
  archived = false,
  sortOrder = 0,
  name = id,
): Category {
  return {
    id,
    name,
    icon: "sparkles",
    sortOrder,
    archived,
    updatedAt: 1,
  };
}

describe("categoryHelpers", () => {
  it("protects income, savings, other, and the last non-archived category", () => {
    expect(isProtectedCategory("income")).toBe(true);
    expect(isProtectedCategory("savings")).toBe(true);
    expect(isProtectedCategory("other")).toBe(true);
    expect(isProtectedCategory("games")).toBe(false);

    const list = [
      makeCategory("income"),
      makeCategory("savings"),
      makeCategory("other"),
      makeCategory("games"),
      makeCategory("old", true),
    ];
    expect(canDeleteCategory(list[0], list)).toBe(false);
    expect(canDeleteCategory(list[1], list)).toBe(false);
    expect(canDeleteCategory(list[2], list)).toBe(false);
    expect(canDeleteCategory(list[3], list)).toBe(true);
    expect(canDeleteCategory(list[4], list)).toBe(true);

    const solo = [makeCategory("solo"), makeCategory("old", true)];
    expect(canDeleteCategory(solo[0], solo)).toBe(false);
    expect(canDeleteCategory(solo[1], solo)).toBe(true);
  });

  it("counts referencing entries, overrides, and templates", () => {
    const entries = [
      { categoryId: "games" },
      { categoryId: "groceries" },
    ] as Entry[];
    const periodOverrides = [
      { categoryId: "games" },
      { categoryId: null },
    ] as PeriodOverride[];
    const templates = [
      { categoryId: "games" },
      { categoryId: "" },
    ] as Template[];

    const refs = countCategoryReferences("games", {
      entries,
      periodOverrides,
      templates,
    });
    expect(refs).toEqual({
      entries: 1,
      overrides: 1,
      templates: 1,
      total: 3,
    });
    expect(formatCategoryDeleteTooltip(refs, "Other")).toBe(
      "Delete & Move 3 Items to Other",
    );
    expect(
      formatCategoryDeleteTooltip(
        { entries: 1, overrides: 0, templates: 0, total: 1 },
        "Other",
      ),
    ).toBe("Delete & Move 1 Item to Other");
    expect(
      formatCategoryDeleteTooltip(
        { entries: 0, overrides: 0, templates: 0, total: 0 },
        "Other",
      ),
    ).toBe("Delete Unused Category");
  });

  it("groups entries by custom category sortOrder, tie-breaking by name and placing unknown IDs last", () => {
    const catMap: Record<string, Category> = {
      housing: makeCategory("housing", false, 0, "Housing"),
      groceries: makeCategory("groceries", false, 1, "Groceries"),
      bills: makeCategory("bills", false, 2, "Bills"),
      zeta: makeCategory("zeta", false, 5, "Zeta"),
      alpha: makeCategory("alpha", false, 5, "Alpha"),
    };
    const entries = [
      { id: "e1", categoryId: "bills" },
      { id: "e2", categoryId: "missing-b" },
      { id: "e3", categoryId: "zeta" },
      { id: "e4", categoryId: "groceries" },
      { id: "e5", categoryId: "housing" },
      { id: "e6", categoryId: "missing-a" },
      { id: "e7", categoryId: "alpha" },
      { id: "e8", categoryId: "housing" },
    ];

    const grouped = groupEntriesByCategory(entries, catMap);
    expect(grouped.map(([catId]) => catId)).toEqual([
      "housing",
      "groceries",
      "bills",
      "alpha",
      "zeta",
      "missing-a",
      "missing-b",
    ]);
    expect(grouped[0][1].map((e) => e.id)).toEqual(["e5", "e8"]);
  });

  it("reads, saves, toggles, and checks collapsed category groups safely", () => {
    const backing = new Map<string, string>();
    const storage = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
    };

    expect([...readCollapsedCategories(storage)]).toEqual([]);
    backing.set(COLLAPSED_CATEGORY_GROUPS_KEY, "{bad-json");
    expect([...readCollapsedCategories(storage)]).toEqual([]);
    backing.set(COLLAPSED_CATEGORY_GROUPS_KEY, JSON.stringify(["housing", 42, "bills"]));
    const loaded = readCollapsedCategories(storage);
    expect([...loaded]).toEqual(["housing", "bills"]);

    const expanded = toggleCollapsedCategory(loaded, "housing");
    expect(expanded.has("housing")).toBe(false);
    expect(expanded.has("bills")).toBe(true);
    const recollapsed = toggleCollapsedCategory(expanded, "housing");
    expect(recollapsed.has("housing")).toBe(true);

    saveCollapsedCategories(recollapsed, storage);
    expect(readCollapsedCategories(storage)).toEqual(new Set(["bills", "housing"]));

    expect(areAllGroupsCollapsed([], recollapsed)).toBe(false);
    expect(areAllGroupsCollapsed(["housing", "bills"], recollapsed)).toBe(true);
    expect(areAllGroupsCollapsed(["housing", "groceries"], recollapsed)).toBe(false);
  });
});
