import type { ColorPreset } from "@fuzen/ui/core";
import type { ResolvedTheme } from "./theme.ts";
import type { Category } from "./types.ts";

export const DEFAULT_NEUTRAL_CATEGORY_COLOR = "#7a7a7a";

export const DEFAULT_CATEGORY_COLORS: Readonly<Record<string, string>> = {
  income: "#1da65a",
  housing: "#3b82f6",
  utilities: "#c97a16",
  subscriptions: "#8b6df0",
  groceries: "#6c9e24",
  transport: "#1e96d4",
  dining: "#e06526",
  health: "#e0457b",
  games: "#a855f7",
  clothing: "#d152a8",
  gifts: "#e04f4f",
  savings: "#b5891e",
  other: "#7a7a7a",
};

export const CATEGORY_COLOR_PRESETS: readonly ColorPreset[] = [
  { hex: "#7a7a7a", label: "Grey" },
  { hex: "#8b7e74", label: "Stone" },
  { hex: "#e04f4f", label: "Red" },
  { hex: "#e0457b", label: "Rose" },
  { hex: "#d152a8", label: "Pink" },
  { hex: "#a855f7", label: "Purple" },
  { hex: "#8b6df0", label: "Violet" },
  { hex: "#6875f5", label: "Indigo" },
  { hex: "#3b82f6", label: "Blue" },
  { hex: "#1e96d4", label: "Sky" },
  { hex: "#149e90", label: "Teal" },
  { hex: "#1da65a", label: "Emerald" },
  { hex: "#6c9e24", label: "Olive" },
  { hex: "#b5891e", label: "Gold" },
  { hex: "#c97a16", label: "Amber" },
  { hex: "#e06526", label: "Orange" },
];

type Rgb = [number, number, number];
type Hsl = [number, number, number];

const DARK_SURFACE_RGB: Rgb = [0x17, 0x17, 0x17];
const LIGHT_SURFACE_RGB: Rgb = [0xff, 0xff, 0xff];

let activeTheme: ResolvedTheme = "dark";

/** What a category needs to have a color. Tests and old data may only have an ID. */
type ColoredCategory = Pick<Category, "id"> & Partial<Pick<Category, "color" | "icon" | "familyId">>;

let familyColorSource: ((category: Pick<Category, "icon" | "familyId">) => string | null) | null =
  null;

/** While set, categories show their family's color. Their own stays saved for when it is turned off. */
export function setFamilyColorSource(source: typeof familyColorSource): void {
  familyColorSource = source;
}

export function setActiveCategoryTheme(theme: ResolvedTheme): void {
  activeTheme = theme;
}

export function getActiveCategoryTheme(): ResolvedTheme {
  return activeTheme;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function parseHexColor(hex: string): Rgb | null {
  const trimmed = hex.trim();
  const shortMatch = /^#([0-9a-f]{3})$/i.exec(trimmed);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split("");
    return [parseInt(r + r, 16), parseInt(g + g, 16), parseInt(b + b, 16)];
  }
  const fullMatch = /^#([0-9a-f]{6})$/i.exec(trimmed);
  if (!fullMatch) return null;
  const num = parseInt(fullMatch[1], 16);
  return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff];
}

function rgbToHex([r, g, b]: Rgb): string {
  const toByte = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function relativeLuminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatioHex(hexA: string, hexB: string): number {
  const a = parseHexColor(hexA);
  const b = parseHexColor(hexB);
  if (!a || !b) return 1;
  return contrastRatioRgb(a, b);
}

function contrastRatioRgb(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function rgbToHsl([r, g, b]: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;
  if (delta === 0) return [0, 0, l];
  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h: number;
  if (max === rn) h = ((gn - bn) / delta + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / delta + 2) / 6;
  else h = ((rn - gn) / delta + 4) / 6;
  return [h, s, l];
}

function hslToRgb([h, s, l]: Hsl): Rgb {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, tInput: number) => {
    let t = tInput;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

/**
 * Normalizes extreme custom category colors for display against the active theme surface
 * without mutating the user's stored hex value. Already-balanced colors (>= 3.0:1 contrast)
 * pass through unchanged.
 */
export function normalizeCategoryColorForTheme(
  hex: string | null | undefined,
  theme: ResolvedTheme = activeTheme,
): string {
  if (!hex) return DEFAULT_NEUTRAL_CATEGORY_COLOR;
  const rgb = parseHexColor(hex);
  if (!rgb) return DEFAULT_NEUTRAL_CATEGORY_COLOR;

  const surfaceRgb = theme === "dark" ? DARK_SURFACE_RGB : LIGHT_SURFACE_RGB;
  const [h, sRaw, lRaw] = rgbToHsl(rgb);
  const contrast = contrastRatioRgb(rgb, surfaceRgb);

  if (contrast >= 3.0 && lRaw >= 0.15 && lRaw <= 0.85 && !(sRaw > 0.92 && contrast > 12)) {
    return rgbToHex(rgb);
  }

  const s = Math.min(sRaw, 0.82);
  let l = theme === "dark" ? clamp(lRaw, 0.52, 0.76) : clamp(lRaw, 0.28, 0.46);
  let candidate = hslToRgb([h, s, l]);

  if (theme === "light") {
    while (contrastRatioRgb(candidate, surfaceRgb) < 3.0 && l > 0.2) {
      l = Math.max(0.2, l - 0.02);
      candidate = hslToRgb([h, s, l]);
    }
  } else {
    while (contrastRatioRgb(candidate, surfaceRgb) < 3.0 && l < 0.84) {
      l = Math.min(0.84, l + 0.02);
      candidate = hslToRgb([h, s, l]);
    }
  }

  return rgbToHex(candidate);
}

export function isCategoryColorCleared(
  cat?: { id: string; color?: string | null } | null,
): boolean {
  if (!cat) return true;
  if (cat.color === "") return true;
  if (cat.color === null || cat.color === undefined) {
    return !(cat.id in DEFAULT_CATEGORY_COLORS);
  }
  return cat.color.trim().length === 0;
}

export function resolveRawCategoryColor(
  cat?: { id: string; color?: string | null } | null,
): string | null {
  if (!cat) return null;
  if (cat.color === "") return null;
  if (typeof cat.color === "string" && cat.color.trim().length > 0) {
    return cat.color.trim();
  }
  return DEFAULT_CATEGORY_COLORS[cat.id] ?? null;
}

export function resolveCategoryColor(
  cat?: ColoredCategory | null,
  theme: ResolvedTheme = activeTheme,
): string {
  const raw =
    cat && familyColorSource
      ? familyColorSource({ icon: cat.icon ?? "", familyId: cat.familyId })
      : resolveRawCategoryColor(cat);
  return normalizeCategoryColorForTheme(raw ?? DEFAULT_NEUTRAL_CATEGORY_COLOR, theme);
}
