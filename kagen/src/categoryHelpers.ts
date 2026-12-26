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

export function groupEntriesByCategory<T extends { categoryId: string }>(
  entries: readonly T[],
  catMap: Readonly<Record<string, Category>>,
): Array<[string, T[]]> {
  const map = new Map<string, T[]>();
  for (const entry of entries) {
    const list = map.get(entry.categoryId);
    if (list) {
      list.push(entry);
    } else {
      map.set(entry.categoryId, [entry]);
    }
  }
  return [...map.entries()].sort((a, b) => {
    const catA = catMap[a[0]];
    const catB = catMap[b[0]];
    const orderA = catA?.sortOrder ?? Number.MAX_SAFE_INTEGER;
    const orderB = catB?.sortOrder ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    const nameA = catA?.name ?? a[0];
    const nameB = catB?.name ?? b[0];
    return nameA.localeCompare(nameB);
  });
}
