import { describe, expect, it } from "vitest";
import { FIRST_TICKED, SETUP_CATEGORIES, categoriesInUse, offeredCategories, previewPeriod } from "./setupHelpers.ts";
import { CATEGORY_ICON_KEYS } from "./icons.tsx";
import type { Category } from "./types.ts";

describe("setup categories", () => {
  it("offers each one once, with an icon that exists", () => {
    const ids = SETUP_CATEGORIES.map((category) => category.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(SETUP_CATEGORIES.every(({ icon }) => CATEGORY_ICON_KEYS.includes(icon))).toBe(true);
    expect(FIRST_TICKED.every((id) => ids.includes(id))).toBe(true);
    expect(ids).toEqual(expect.arrayContaining(["pets", "family", "travel"]));
  });

  it("never offers the ones the app always keeps", () => {
    const ids = SETUP_CATEGORIES.map((category) => category.id);
    for (const kept of ["income", "savings", "other"]) expect(ids).not.toContain(kept);
  });

  it("ticks what an existing budget uses", () => {
    const categories = [
      { id: "housing", archived: false },
      { id: "games", archived: true },
    ] as Category[];
    expect(categoriesInUse(categories)).toEqual(["housing"]);
  });

  it("uses the budget's own names, and never offers a name twice", () => {
    const offered = offeredCategories([
      { id: "housing", name: "Home", icon: "key" },
      { id: "my-own", name: "pets", icon: "cat" },
    ] as Category[]);
    expect(offered[0]).toEqual({ id: "housing", name: "Home", icon: "key" });
    expect(offered.some((category) => category.id === "pets")).toBe(false);
    expect(offered).toHaveLength(SETUP_CATEGORIES.length - 1);
  });
});

describe("previewPeriod", () => {
  it("starts this month or last month, depending on today", () => {
    expect(previewPeriod("2027-01-20", 5).label).toBe("Jan 5 – Feb 4");
    expect(previewPeriod("2027-01-03", 5).label).toBe("Dec 5 – Jan 4");
    expect(previewPeriod("2027-01-05", 5).start).toBe("2027-01-05");
  });

  it("covers the whole month from day 1, also in February", () => {
    expect(previewPeriod("2028-02-10", 1).label).toBe("Feb 1 – Feb 29");
    expect(previewPeriod("2026-12-31", 28).label).toBe("Dec 28 – Jan 27");
  });
});
