import { describe, expect, it } from "vitest";
import { applyLeadingSignShortcut } from "./leadingSign.ts";
import type { Category } from "./types.ts";

const baseCategories: Category[] = [
  { id: "income", name: "Income", icon: "wallet", sortOrder: 0, archived: false, updatedAt: 1 },
  { id: "housing", name: "Housing", icon: "home", sortOrder: 1, archived: false, updatedAt: 1 },
  { id: "groceries", name: "Groceries", icon: "shopping-cart", sortOrder: 2, archived: false, updatedAt: 1 },
];

describe("applyLeadingSignShortcut", () => {
  it("flips expense to income and assigns income category on leading +", () => {
    const res = applyLeadingSignShortcut({
      rawValue: "+50",
      enabled: true,
      currentKind: "expense",
      currentCategoryId: "groceries",
      lastExpenseCategoryId: "groceries",
      categories: baseCategories,
    });
    expect(res).toEqual({
      nextValue: "50",
      nextKind: "income",
      nextCategoryId: "income",
      nextLastExpenseCategoryId: "groceries",
      flippedTo: "income",
    });
  });

  it("consumes only the single leading + so infix math remains intact", () => {
    const res = applyLeadingSignShortcut({
      rawValue: "+45+15",
      enabled: true,
      currentKind: "expense",
      currentCategoryId: "housing",
      lastExpenseCategoryId: "housing",
      categories: baseCategories,
    });
    expect(res.nextValue).toBe("45+15");
    expect(res.nextKind).toBe("income");
    expect(res.nextCategoryId).toBe("income");
    expect(res.flippedTo).toBe("income");
  });

  it("flips income back to expense and restores the prior expense category on leading -", () => {
    const res = applyLeadingSignShortcut({
      rawValue: "-30",
      enabled: true,
      currentKind: "income",
      currentCategoryId: "income",
      lastExpenseCategoryId: "groceries",
      categories: baseCategories,
    });
    expect(res).toEqual({
      nextValue: "30",
      nextKind: "expense",
      nextCategoryId: "groceries",
      nextLastExpenseCategoryId: "groceries",
      flippedTo: "expense",
    });
  });

  it("strips leading + when already income without overwriting manual category choice", () => {
    const res = applyLeadingSignShortcut({
      rawValue: "+50",
      enabled: true,
      currentKind: "income",
      currentCategoryId: "housing",
      lastExpenseCategoryId: "groceries",
      categories: baseCategories,
    });
    expect(res.nextValue).toBe("50");
    expect(res.nextKind).toBe("income");
    expect(res.nextCategoryId).toBe("housing");
    expect(res.flippedTo).toBeNull();
  });

  it("does nothing when disabled (e.g. recurring edits)", () => {
    const res = applyLeadingSignShortcut({
      rawValue: "+50",
      enabled: false,
      currentKind: "expense",
      currentCategoryId: "groceries",
      lastExpenseCategoryId: "groceries",
      categories: baseCategories,
    });
    expect(res.nextValue).toBe("+50");
    expect(res.nextKind).toBe("expense");
    expect(res.nextCategoryId).toBe("groceries");
    expect(res.flippedTo).toBeNull();
  });

  it("does nothing for savings transfer kinds", () => {
    const dep = applyLeadingSignShortcut({
      rawValue: "+50",
      enabled: true,
      currentKind: "savings_deposit",
      currentCategoryId: "savings",
      lastExpenseCategoryId: "groceries",
      categories: baseCategories,
    });
    expect(dep.nextValue).toBe("+50");
    expect(dep.nextKind).toBe("savings_deposit");
    expect(dep.flippedTo).toBeNull();

    const wdr = applyLeadingSignShortcut({
      rawValue: "-50",
      enabled: true,
      currentKind: "savings_withdrawal",
      currentCategoryId: "savings",
      lastExpenseCategoryId: "groceries",
      categories: baseCategories,
    });
    expect(wdr.nextValue).toBe("-50");
    expect(wdr.nextKind).toBe("savings_withdrawal");
    expect(wdr.flippedTo).toBeNull();
  });

  it("keeps current category when income category is archived", () => {
    const archivedIncome = baseCategories.map((c) =>
      c.id === "income" ? { ...c, archived: true } : c,
    );
    const res = applyLeadingSignShortcut({
      rawValue: "+80",
      enabled: true,
      currentKind: "expense",
      currentCategoryId: "groceries",
      lastExpenseCategoryId: "groceries",
      categories: archivedIncome,
    });
    expect(res.nextValue).toBe("80");
    expect(res.nextKind).toBe("income");
    expect(res.nextCategoryId).toBe("groceries");
    expect(res.flippedTo).toBe("income");
  });
});
