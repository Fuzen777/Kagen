import { describe, expect, it } from "vitest";
import { resolveTheme } from "./theme.ts";

describe("resolveTheme", () => {
  it("resolves auto, dark, and light modes against system preference", () => {
    expect(resolveTheme("auto", true)).toBe("dark");
    expect(resolveTheme("auto", false)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });
});
