import { iconDefaults } from "./iconDefaults.ts";
import type { Category, SetupCategory } from "./types.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Every category the wizard offers, in the order it shows them. Income, Savings and Other are always there. */
export const SETUP_CATEGORIES: readonly SetupCategory[] = [
  { id: "housing", name: "Housing", icon: "home" },
  { id: "utilities", name: "Utilities", icon: "zap" },
  { id: "groceries", name: "Groceries", icon: "shopping-cart" },
  { id: "transport", name: "Transport", icon: "car" },
  { id: "health", name: "Health", icon: "heart-pulse" },
  { id: "dining", name: "Dining", icon: "utensils" },
  { id: "subscriptions", name: "Subscriptions", icon: "tv" },
  { id: "games", name: "Games", icon: "gamepad-2" },
  { id: "clothing", name: "Clothing", icon: "shirt" },
  { id: "gifts", name: "Gifts", icon: "gift" },
  // Not in a budget unless they are picked here, so these are named after their icons.
  ...["paw-print", "baby", "plane", "dumbbell", "graduation-cap", "shield"].map((icon) => {
    const { name } = iconDefaults(icon);
    return { id: name.toLowerCase(), name, icon };
  }),
];

export const FIRST_TICKED: readonly string[] = [
  "housing",
  "utilities",
  "groceries",
  "transport",
  "health",
  "dining",
];

/** Running the setup again: categories the budget already has go by the name and icon they have there. */
export function offeredCategories(existing: readonly Category[]): SetupCategory[] {
  const names = new Set(existing.map((category) => category.name.trim().toLowerCase()));
  return SETUP_CATEGORIES.flatMap((offered) => {
    const own = existing.find((category) => category.id === offered.id);
    if (own) return [{ id: own.id, name: own.name, icon: own.icon }];
    return names.has(offered.name.toLowerCase()) ? [] : [offered];
  });
}

/** Running the setup again: what the budget already uses is ticked and stays that way. */
export function categoriesInUse(categories: readonly Category[]): string[] {
  return categories.filter((category) => !category.archived).map((category) => category.id);
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toShort(iso: string): string {
  const [, month, day] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

/** The period today falls in when periods start on `startDay` (1 to 28), for the wizard's preview. */
export function previewPeriod(
  todayIso: string,
  startDay: number,
): { start: string; startLabel: string; label: string } {
  const [year, month, day] = todayIso.split("-").map(Number);
  const startMonth = day >= startDay ? month - 1 : month - 2;
  const start = toIso(new Date(Date.UTC(year, startMonth, startDay)));
  const end = toIso(new Date(Date.UTC(year, startMonth + 1, startDay - 1)));
  return { start, startLabel: toShort(start), label: `${toShort(start)} – ${toShort(end)}` };
}
