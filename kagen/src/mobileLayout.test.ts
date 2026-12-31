import { describe, expect, it } from "vitest";
import {
  LANDSCAPE_SIDEBAR_SIDE_KEY,
  isCompactMobileLandscapeViewport,
  readLandscapeSidebarSide,
  saveLandscapeSidebarSide,
} from "./mobileLayout.ts";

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

describe("landscape sidebar side", () => {
  it("defaults to the left and remembers the right", () => {
    const saved = new Map<string, string>();
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
    };
    expect(readLandscapeSidebarSide(storage)).toBe("left");
    saveLandscapeSidebarSide("right", storage);
    expect(saved.get(LANDSCAPE_SIDEBAR_SIDE_KEY)).toBe("right");
    expect(readLandscapeSidebarSide(storage)).toBe("right");
    saveLandscapeSidebarSide("left", storage);
    expect(readLandscapeSidebarSide(storage)).toBe("left");
  });

  it("falls back to the left for an unknown value or a blocked storage", () => {
    expect(readLandscapeSidebarSide({ getItem: () => "top" })).toBe("left");
    expect(
      readLandscapeSidebarSide({
        getItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toBe("left");
    expect(readLandscapeSidebarSide(null)).toBe("left");
  });
});
