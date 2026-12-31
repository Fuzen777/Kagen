import { CATEGORY_ICON_OPTIONS } from "./icons.tsx";
import type { EntryKind } from "./types.ts";

/** The families every budget starts with. */
export type DefaultFamilyId = "money_in" | "essentials" | "lifestyle" | "unsorted";

export const ICONS_BY_FAMILY: Readonly<Record<DefaultFamilyId, readonly string[]>> = {
  money_in: ["wallet", "banknote", "coins", "piggy-bank", "trending-up", "briefcase"],
  essentials: [
    "home", "zap", "droplet", "flame", "wifi", "phone", "wrench", "shield", "shopping-cart", "car", "fuel", "bus",
    "train-front", "bike", "heart-pulse", "pill", "baby", "paw-print", "graduation-cap", "receipt", "landmark",
    "credit-card", "smartphone",
  ],
  lifestyle: [
    "shopping-bag", "utensils", "coffee", "wine", "shirt", "package", "plane", "dumbbell", "tv", "repeat", "gamepad-2",
    "music", "film", "book-open", "ticket", "laptop", "gift", "heart",
  ],
  unsorted: ["sparkles"],
};

/** Every other icon is for expenses. */
const INCOME_ICONS: readonly string[] = ["wallet", "banknote", "coins", "trending-up", "briefcase"];
const SAVINGS_ICONS: readonly string[] = ["piggy-bank"];

export interface IconDefaults {
  /** What a category with this icon is called at first. */
  name: string;
  family: DefaultFamilyId;
  kind: EntryKind;
}

const DEFAULTS = new Map<string, IconDefaults>(
  (Object.entries(ICONS_BY_FAMILY) as [DefaultFamilyId, readonly string[]][]).flatMap(
    ([family, icons]) =>
      icons.map((icon): [string, IconDefaults] => [
        icon,
        {
          name: CATEGORY_ICON_OPTIONS.find((option) => option.id === icon)?.label ?? icon,
          family,
          kind: SAVINGS_ICONS.includes(icon)
            ? "savings_deposit"
            : INCOME_ICONS.includes(icon)
              ? "income"
              : "expense",
        },
      ]),
  ),
);

/** What a category with this icon starts with. An unknown icon is drawn as Other, so it starts like it. */
export function iconDefaults(icon: string): IconDefaults {
  return DEFAULTS.get(icon) ?? (DEFAULTS.get("sparkles") as IconDefaults);
}
