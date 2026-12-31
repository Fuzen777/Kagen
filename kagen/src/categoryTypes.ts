import { iconDefaults } from "./iconDefaults.ts";
import { isTransferKind, resolveDefaultSavingsEntryKind } from "./savingsHelpers.ts";
import type { Category, CategoryType, EntryKind, SavingsDirection } from "./types.ts";

export const CATEGORY_TYPE_LABELS: Readonly<Record<CategoryType, string>> = {
  expense: "Expense",
  income: "Income",
  savings: "Savings",
};

/** Savings transfers always belong to the Savings category, so only that one can start one. */
export function categoryTypeChoices(category: Pick<Category, "id">): CategoryType[] {
  return category.id === "savings" ? ["expense", "income", "savings"] : ["expense", "income"];
}

/** What a new entry becomes when this category is picked: the type set for it, else its icon's. */
export function categoryType(
  category: Pick<Category, "id" | "icon" | "defaultType">,
): CategoryType {
  const { kind } = iconDefaults(category.icon);
  const type = category.defaultType ?? (isTransferKind(kind) ? "savings" : (kind as CategoryType));
  return categoryTypeChoices(category).includes(type) ? type : "expense";
}

export function typeToEntryKind(type: CategoryType, direction?: SavingsDirection): EntryKind {
  return type === "savings" ? resolveDefaultSavingsEntryKind(direction) : type;
}

/** The category a new entry starts with: the first one meant for expenses, so the two never disagree. */
export function firstExpenseCategoryId(active: readonly Category[]): string {
  return (active.find((category) => categoryType(category) === "expense") ?? active[0])?.id ?? "other";
}
