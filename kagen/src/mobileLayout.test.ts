import { describe, expect, it } from "vitest";
import { isCompactMobileLandscapeViewport } from "./mobileLayout.ts";

describe("isCompactMobileLandscapeViewport", () => {
  it("detects short mobile landscape viewports only on non-desktop", () => {
    expect(isCompactMobileLandscapeViewport(false, 915, 412)).toBe(true);
    expect(isCompactMobileLandscapeViewport(false, 844, 390)).toBe(true);
    expect(isCompactMobileLandscapeViewport(false, 768, 520)).toBe(true);
    expect(isCompactMobileLandscapeViewport(false, 412, 915)).toBe(false);
    expect(isCompactMobileLandscapeViewport(false, 1024, 768)).toBe(false);
    expect(isCompactMobileLandscapeViewport(true, 915, 412)).toBe(false);
  });
});
