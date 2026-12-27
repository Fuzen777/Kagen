import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BACKDROP_STORAGE_KEY,
  applyWindowBackdrop,
  readWindowBackdrop,
  saveWindowBackdrop,
  type WindowBackdrop,
} from "./backdrop.ts";

const dataset: Record<string, string> = {};
const stored = new Map<string, string>();

beforeEach(() => {
  delete dataset.backdrop;
  stored.clear();
  vi.stubGlobal("document", { documentElement: { dataset } });
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("saved window backdrop", () => {
  it("is off by default and for unknown values", () => {
    expect(readWindowBackdrop()).toBe("off");
    stored.set(BACKDROP_STORAGE_KEY, "micaAlt");
    expect(readWindowBackdrop()).toBe("off");
  });

  it("reads back what was saved", () => {
    saveWindowBackdrop("acrylic");
    expect(readWindowBackdrop()).toBe("acrylic");
  });
});

describe("applyWindowBackdrop", () => {
  it("marks the page with the material that is shown, and clears it when off", async () => {
    const setNative = vi.fn(async (mode: WindowBackdrop) => mode);
    await expect(applyWindowBackdrop("mica", true, setNative)).resolves.toBe("mica");
    expect(setNative).toHaveBeenLastCalledWith("mica", true);
    expect(dataset.backdrop).toBe("mica");

    await applyWindowBackdrop("off", true, setNative);
    expect(dataset.backdrop).toBeUndefined();
  });

  it("keeps the page solid when Windows refuses the material or the call fails", async () => {
    await expect(applyWindowBackdrop("mica", true, async () => "off")).resolves.toBe("off");
    expect(dataset.backdrop).toBeUndefined();
    const failing = () => Promise.reject(new Error("no window"));
    await expect(applyWindowBackdrop("acrylic", true, failing)).resolves.toBe("off");
    expect(dataset.backdrop).toBeUndefined();
  });

  it("applies quick changes in order", async () => {
    const slowFirst = async (mode: WindowBackdrop) => {
      if (mode === "mica") await new Promise((resolve) => setTimeout(resolve, 20));
      return mode;
    };
    await Promise.all([
      applyWindowBackdrop("mica", true, slowFirst),
      applyWindowBackdrop("acrylic", true, slowFirst),
    ]);
    expect(dataset.backdrop).toBe("acrylic");
  });
});
