import { isTransferKind } from "./savingsHelpers.ts";
import type { Category, EntryKind } from "./types.ts";

export interface LeadingSignInput {
  rawValue: string;
  enabled: boolean;
  currentKind: EntryKind;
  currentCategoryId: string;
  lastExpenseCategoryId: string;
  categories: Category[];
}

export interface LeadingSignResult {
  nextValue: string;
  nextKind: EntryKind;
  nextCategoryId: string;
  nextLastExpenseCategoryId: string;
  flippedTo: EntryKind | null;
}

export function resolveIncomeCategoryId(categories: Category[]): string | null {
  const active = categories.filter((c) => !c.archived);
  const byId = active.find((c) => c.id === "income");
  if (byId) return byId.id;
  const byName = active.find((c) => c.name.trim().toLowerCase() === "income");
  return byName?.id ?? null;
}

export function resolveFallbackExpenseCategoryId(
  categories: Category[],
  incomeCatId: string | null,
): string {
  const active = categories.filter((c) => !c.archived);
  const firstNonIncome = active.find((c) => c.id !== incomeCatId);
  return firstNonIncome?.id ?? "other";
}

/**
 * Handles leading `+` (Expense → Income + assign Income category) and leading `-`
 * (Income → Expense + restore prior Expense category) while preserving any trailing
 * infix operators so `+45+15` flips to Income and leaves `45+15` for inline math.
 */
export function applyLeadingSignShortcut({
  rawValue,
  enabled,
  currentKind,
  currentCategoryId,
  lastExpenseCategoryId,
  categories,
}: LeadingSignInput): LeadingSignResult {
  const unchanged: LeadingSignResult = {
    nextValue: rawValue,
    nextKind: currentKind,
    nextCategoryId: currentCategoryId,
    nextLastExpenseCategoryId: lastExpenseCategoryId,
    flippedTo: null,
  };
  if (!enabled || isTransferKind(currentKind)) return unchanged;

  const trimmedStart = rawValue.trimStart();
  const incomeCatId = resolveIncomeCategoryId(categories);

  if (trimmedStart.startsWith("+")) {
    const nextValue = trimmedStart.slice(1);
    if (currentKind === "expense") {
      const nextLastExpenseCategoryId =
        currentCategoryId !== incomeCatId ? currentCategoryId : lastExpenseCategoryId;
      return {
        nextValue,
        nextKind: "income",
        nextCategoryId: incomeCatId ?? currentCategoryId,
        nextLastExpenseCategoryId,
        flippedTo: "income",
      };
    }
    return {
      ...unchanged,
      nextValue,
    };
  }

  if (trimmedStart.startsWith("-") && currentKind === "income") {
    const nextValue = trimmedStart.slice(1);
    const active = categories.filter((c) => !c.archived);
    const canRestore =
      lastExpenseCategoryId !== incomeCatId &&
      active.some((c) => c.id === lastExpenseCategoryId);
    const nextCategoryId = canRestore
      ? lastExpenseCategoryId
      : resolveFallbackExpenseCategoryId(categories, incomeCatId);

    return {
      nextValue,
      nextKind: "expense",
      nextCategoryId,
      nextLastExpenseCategoryId: nextCategoryId,
      flippedTo: "expense",
    };
  }

  return unchanged;
}
