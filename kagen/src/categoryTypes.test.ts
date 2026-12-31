import { describe, expect, it } from "vitest";
import {
  categoryType,
  categoryTypeChoices,
  firstExpenseCategoryId,
  typeToEntryKind,
} from "./categoryTypes.ts";
import type { Category } from "./types.ts";

const category = (id: string, icon: string, more: Partial<Category> = {}): Category => ({
  id,
  name: id,
  icon,
  sortOrder: 0,
  archived: false,
  updatedAt: 0,
  ...more,
});

describe("categoryType", () => {
  it("comes from the icon until it is set", () => {
    expect(categoryType(category("income", "wallet"))).toBe("income");
    expect(categoryType(category("housing", "home"))).toBe("expense");
    expect(categoryType(category("savings", "piggy-bank"))).toBe("savings");
    expect(categoryType(category("side", "briefcase", { defaultType: "expense" }))).toBe("expense");
    expect(categoryType(category("housing", "home", { defaultType: null }))).toBe("expense");
  });

  it("keeps savings transfers to the Savings category", () => {
    expect(categoryType(category("trip", "piggy-bank"))).toBe("expense");
    expect(categoryType(category("trip", "plane", { defaultType: "savings" }))).toBe("expense");
    expect(categoryTypeChoices({ id: "trip" })).not.toContain("savings");
    expect(categoryTypeChoices({ id: "savings" })).toContain("savings");
  });
});

describe("typeToEntryKind", () => {
  it("makes savings a deposit, or a withdrawal when that is the default", () => {
    expect(typeToEntryKind("savings")).toBe("savings_deposit");
    expect(typeToEntryKind("savings", "withdraw")).toBe("savings_withdrawal");
    expect(typeToEntryKind("income", "withdraw")).toBe("income");
  });
});

describe("firstExpenseCategoryId", () => {
  it("skips categories meant for income or savings", () => {
    const active = [category("income", "wallet"), category("housing", "home")];
    expect(firstExpenseCategoryId(active)).toBe("housing");
    expect(firstExpenseCategoryId(active.slice(0, 1))).toBe("income");
    expect(firstExpenseCategoryId([])).toBe("other");
  });
});
