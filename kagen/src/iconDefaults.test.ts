import { describe, expect, it } from "vitest";
import { ICONS_BY_FAMILY, iconDefaults } from "./iconDefaults.ts";
import { CATEGORY_ICON_KEYS, CATEGORY_ICON_OPTIONS } from "./icons.tsx";

describe("icon defaults", () => {
  it("places each of the 48 icons in exactly one family", () => {
    const placed = Object.values(ICONS_BY_FAMILY).flat();
    expect(placed).toHaveLength(48);
    expect([...placed].sort()).toEqual([...CATEGORY_ICON_KEYS].sort());
    expect(new Set(placed).size).toBe(48);
  });

  it("names a category after its icon", () => {
    for (const { id, label } of CATEGORY_ICON_OPTIONS) expect(iconDefaults(id).name).toBe(label);
    expect(iconDefaults("shopping-cart")).toEqual({
      name: "Groceries",
      family: "essentials",
      kind: "expense",
    });
  });

  it("gives income and savings icons their own type", () => {
    const icons = (kind: string) =>
      CATEGORY_ICON_KEYS.filter((icon) => iconDefaults(icon).kind === kind).sort();
    expect(icons("income")).toEqual(["banknote", "briefcase", "coins", "trending-up", "wallet"]);
    expect(icons("savings_deposit")).toEqual(["piggy-bank"]);
    expect(icons("expense")).toHaveLength(42);
  });

  it("treats an unknown icon like Other", () => {
    expect(iconDefaults("gone")).toEqual({ name: "Other", family: "unsorted", kind: "expense" });
  });
});
