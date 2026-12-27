import { describe, expect, it } from "vitest";
import { contrastRatioHex } from "./categoryColor.ts";
import {
  CATEGORY_COLOR_PRESETS,
  DEFAULT_NEUTRAL_CATEGORY_COLOR,
  isCategoryColorCleared,
  normalizeCategoryColorForTheme,
  resolveCategoryColor,
  setActiveCategoryTheme,
} from "./icons.tsx";

describe("category swatches & dual-mode normalization", () => {
  it("provides 16 balanced midtone presets with >= 3.0 contrast on both dark and light surfaces", () => {
    expect(CATEGORY_COLOR_PRESETS).toHaveLength(16);
    expect(CATEGORY_COLOR_PRESETS[0]).toEqual({ hex: "#7a7a7a", label: "Grey" });
    for (const preset of CATEGORY_COLOR_PRESETS) {
      expect(contrastRatioHex(preset.hex, "#171717")).toBeGreaterThanOrEqual(3.0);
      expect(contrastRatioHex(preset.hex, "#ffffff")).toBeGreaterThanOrEqual(3.0);
      expect(normalizeCategoryColorForTheme(preset.hex, "dark")).toBe(preset.hex);
      expect(normalizeCategoryColorForTheme(preset.hex, "light")).toBe(preset.hex);
    }
  });

  it("resolves built-in defaults and maps cleared or uncolored categories to neutral grey", () => {
    setActiveCategoryTheme("dark");
    expect(resolveCategoryColor(null)).toBe(DEFAULT_NEUTRAL_CATEGORY_COLOR);
    expect(resolveCategoryColor({ id: "housing", color: null })).toBe("#3b82f6");
    expect(resolveCategoryColor({ id: "groceries" })).toBe("#6c9e24");
    expect(resolveCategoryColor({ id: "other" })).toBe("#7a7a7a");
    expect(resolveCategoryColor({ id: "housing", color: "" })).toBe("#7a7a7a");
    expect(resolveCategoryColor({ id: "custom-cat" })).toBe("#7a7a7a");
    expect(resolveCategoryColor({ id: "custom-cat", color: "#149e90" })).toBe("#149e90");

    expect(isCategoryColorCleared(null)).toBe(true);
    expect(isCategoryColorCleared({ id: "housing", color: "" })).toBe(true);
    expect(isCategoryColorCleared({ id: "custom-cat" })).toBe(true);
    expect(isCategoryColorCleared({ id: "housing" })).toBe(false);
    expect(isCategoryColorCleared({ id: "custom-cat", color: "#149e90" })).toBe(false);
  });

  it("normalizes extreme custom colors to legible contrast in both dark and light modes", () => {
    const extremes = ["#ffffff", "#f8fafc", "#111111", "#000000", "#ffff00"];
    for (const hex of extremes) {
      const dark = normalizeCategoryColorForTheme(hex, "dark");
      const light = normalizeCategoryColorForTheme(hex, "light");
      expect(dark).toMatch(/^#[0-9a-f]{6}$/);
      expect(light).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrastRatioHex(dark, "#171717")).toBeGreaterThanOrEqual(3.0);
      expect(contrastRatioHex(light, "#ffffff")).toBeGreaterThanOrEqual(3.0);
    }
    expect(normalizeCategoryColorForTheme("not-a-color", "dark")).toBe("#7a7a7a");
  });
});
