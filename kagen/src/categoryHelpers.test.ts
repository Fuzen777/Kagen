import { describe, expect, it } from "vitest";
import {
  canDeleteCategory,
  countCategoryReferences,
  formatCategoryDeleteTooltip,
  isProtectedCategory,
} from "./categoryHelpers.ts";
import type { Category, Entry, PeriodOverride, Template } from "./types.ts";

function makeCategory(id: string, archived = false): Category {
  return {
    id,
    name: id,
    icon: "sparkles",
    sortOrder: 0,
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
});
