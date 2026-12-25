import { describe, expect, it } from "vitest";
import { resolveCategoryColor } from "./icons.tsx";

describe("resolveCategoryColor", () => {
  it("resolves built-in defaults, custom colors, and explicit cleared monochrome", () => {
    expect(resolveCategoryColor(null)).toBeNull();
    expect(resolveCategoryColor({ id: "housing", color: null })).toBe("#60a5fa");
    expect(resolveCategoryColor({ id: "housing" })).toBe("#60a5fa");
    expect(resolveCategoryColor({ id: "housing", color: "#ff00aa" })).toBe("#ff00aa");
    expect(resolveCategoryColor({ id: "housing", color: "" })).toBeNull();
    expect(resolveCategoryColor({ id: "custom-cat" })).toBeNull();
    expect(resolveCategoryColor({ id: "custom-cat", color: "#14b8a6" })).toBe("#14b8a6");
  });
});
