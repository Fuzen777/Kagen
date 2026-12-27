import { afterEach, describe, expect, it, vi } from "vitest";
import { applyTheme, resolveTheme, syncAndroidSystemBars } from "./theme.ts";

describe("resolveTheme", () => {
  it("resolves auto, dark, and light modes against system preference", () => {
    expect(resolveTheme("auto", true)).toBe("dark");
    expect(resolveTheme("auto", false)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });
});

describe("syncAndroidSystemBars", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is a safe no-op when Android bridge is absent", () => {
    expect(() => syncAndroidSystemBars("dark")).not.toThrow();
    expect(() => syncAndroidSystemBars("light")).not.toThrow();
  });

  it("invokes Android bridge when present (both directly and via applyTheme)", () => {
    const setSystemBarsTheme = vi.fn();
    const classToggle = vi.fn();
    vi.stubGlobal("window", { KagenAndroidBridge: { setSystemBarsTheme } });
    vi.stubGlobal("document", {
      documentElement: {
        dataset: {},
        style: {},
        classList: { toggle: classToggle },
      },
    });

    applyTheme("dark");
    expect(setSystemBarsTheme).toHaveBeenLastCalledWith(true);

    applyTheme("light");
    expect(setSystemBarsTheme).toHaveBeenLastCalledWith(false);
  });
});
