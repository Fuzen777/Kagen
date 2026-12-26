import type { Category, KagenData } from "./types.ts";

export interface CategoryRefCounts {
  entries: number;
  overrides: number;
  templates: number;
  total: number;
}

export function isProtectedCategory(categoryId: string): boolean {
  return categoryId === "income" || categoryId === "savings" || categoryId === "other";
}

export function canDeleteCategory(
  cat: Category,
  allCategories: Category[],
): boolean {
  if (isProtectedCategory(cat.id)) return false;
  if (!cat.archived) {
    const activeCount = allCategories.filter((c) => !c.archived).length;
    if (activeCount <= 1) return false;
  }
  return true;
}

export function countCategoryReferences(
  categoryId: string,
  data: Pick<KagenData, "entries" | "periodOverrides" | "templates">,
): CategoryRefCounts {
  let entries = 0;
  let overrides = 0;
  let templates = 0;

  for (const entry of data.entries) {
    if (entry.categoryId === categoryId) entries += 1;
  }
  for (const ov of data.periodOverrides) {
    if (ov.categoryId === categoryId) overrides += 1;
  }
  for (const tpl of data.templates) {
    if (tpl.categoryId === categoryId) templates += 1;
  }

  return {
    entries,
    overrides,
    templates,
    total: entries + overrides + templates,
  };
}

export function formatCategoryDeleteTooltip(
  refs: CategoryRefCounts,
  fallbackName: string,
): string {
  if (refs.total === 0) return "Delete Unused Category";
  const itemWord = refs.total === 1 ? "Item" : "Items";
  return `Delete & Move ${refs.total} ${itemWord} to ${fallbackName}`;
}
