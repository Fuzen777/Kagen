import { afterEach, describe, expect, it } from "vitest";
import { resolveCategoryColor, setFamilyColorSource } from "./categoryColor.ts";
import { countInFamily, familyOf } from "./families.ts";
import type { Category, CategoryFamily } from "./types.ts";

const family = (id: string, color: string): CategoryFamily => ({
  id,
  name: id,
  color,
  sortOrder: 0,
  updatedAt: 0,
});
const families = [
  family("money_in", "#1da65a"),
  family("essentials", "#3b82f6"),
  family("lifestyle", "#a855f7"),
  family("unsorted", "#7a7a7a"),
];
const category = (icon: string, more: Partial<Category> = {}): Category => ({
  id: icon,
  name: icon,
  icon,
  sortOrder: 0,
  archived: false,
  updatedAt: 0,
  ...more,
});

afterEach(() => setFamilyColorSource(null));

describe("familyOf", () => {
  it("uses the icon's family until another is picked", () => {
    expect(familyOf(category("piggy-bank"), families)?.id).toBe("money_in");
    expect(familyOf(category("piggy-bank", { familyId: "lifestyle" }), families)?.id).toBe(
      "lifestyle",
    );
    expect(familyOf(category("piggy-bank", { familyId: null }), families)?.id).toBe("money_in");
  });

  it("falls back when a family is gone", () => {
    expect(familyOf(category("tv", { familyId: "deleted" }), families)?.id).toBe("lifestyle");
    const without = families.filter((item) => item.id !== "lifestyle");
    expect(familyOf(category("tv"), without)?.id).toBe("unsorted");
  });

  it("counts the categories of a family", () => {
    const categories = [category("tv"), category("shirt"), category("home"), category("sparkles")];
    expect(countInFamily("lifestyle", categories, families)).toBe(2);
    expect(countInFamily("unsorted", categories, families)).toBe(1);
  });
});

describe("colors by family", () => {
  it("replaces a category's own color only while it is on", () => {
    const own = category("home", { color: "#e04f4f" });
    expect(resolveCategoryColor(own, "dark")).toBe("#e04f4f");
    setFamilyColorSource((item) => familyOf(item, families)?.color ?? null);
    expect(resolveCategoryColor(own, "dark")).toBe("#3b82f6");
    expect(resolveCategoryColor(null, "dark")).toBe("#7a7a7a");
    setFamilyColorSource(null);
    expect(resolveCategoryColor(own, "dark")).toBe("#e04f4f");
  });
});
