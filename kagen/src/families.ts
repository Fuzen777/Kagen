import { iconDefaults } from "./iconDefaults.ts";
import type { Category, CategoryFamily } from "./types.ts";

/** Where categories go when their family is deleted. It always exists. */
export const UNSORTED_FAMILY = "unsorted";

/**
 * The family a category belongs to: the one picked for it, else its icon's default. A family that no longer exists
 * leaves its categories in Unsorted.
 */
export function familyOf(
  category: Pick<Category, "icon" | "familyId">,
  families: readonly CategoryFamily[],
): CategoryFamily | undefined {
  const find = (id: string | null | undefined) => families.find((family) => family.id === id);
  return (
    find(category.familyId) ?? find(iconDefaults(category.icon).family) ?? find(UNSORTED_FAMILY)
  );
}

export function countInFamily(
  familyId: string,
  categories: readonly Category[],
  families: readonly CategoryFamily[],
): number {
  return categories.filter((category) => familyOf(category, families)?.id === familyId).length;
}
