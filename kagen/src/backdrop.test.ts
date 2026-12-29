import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backdrop } from "@fuzen/ui/core";
import {
  BACKDROP_STORAGE_KEY,
  BACKDROP_STRENGTH_STORAGE_KEY,
  applyBackdrop,
  readBackdrop,
  readBackdropStrength,
  saveBackdrop,
  saveBackdropStrength,
} from "./backdrop.ts";

const stored = new Map<string, string>();
let reduced = false;

beforeEach(() => {
  stored.clear();
  reduced = false;
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
    },
    matchMedia: () => ({ matches: reduced }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function fakeHost(show: (backdrop: Backdrop) => Backdrop | Promise<Backdrop> = (backdrop) => backdrop) {
  return {
    setBackdrop: vi.fn(async (backdrop: Backdrop, _strength: number) => show(backdrop)),
    paintWindow: vi.fn(async (_solid: boolean, _dark: boolean) => {}),
  };
}

describe("saved transparency", () => {
  it("is solid by default, for unknown values, and for the older Off", () => {
    expect(readBackdrop()).toBe("solid");
    for (const value of ["glass", "off"]) {
      stored.set(BACKDROP_STORAGE_KEY, value);
      expect(readBackdrop()).toBe("solid");
    }
  });

  it("keeps the choices saved before the shared effects", () => {
    stored.set("kagen-window-backdrop", "mica");
    expect(readBackdrop()).toBe("mica");
    saveBackdrop("micaAlt");
    expect(readBackdrop()).toBe("micaAlt");
  });

  it("starts the strength at 80 and keeps it between 0 and 100", () => {
    expect(readBackdropStrength()).toBe(80);
    saveBackdropStrength(0);
    expect(readBackdropStrength()).toBe(0);
    saveBackdropStrength(140);
    expect(readBackdropStrength()).toBe(100);
    stored.set(BACKDROP_STRENGTH_STORAGE_KEY, "clear");
    expect(readBackdropStrength()).toBe(80);
  });
});

describe("applyBackdrop", () => {
  // First, since the module remembers once an effect was used.
  it("never calls the plugin while no effect was used, as on Android", async () => {
    const host = fakeHost();
    await expect(applyBackdrop("solid", true, host)).resolves.toBe(true);
    expect(host.setBackdrop).not.toHaveBeenCalled();
    expect(host.paintWindow).toHaveBeenLastCalledWith(true, true);
  });

  it("clears the window's fill under an effect, and fills it again when off", async () => {
    const host = fakeHost();
    saveBackdropStrength(35);
    await expect(applyBackdrop("mica", true, host)).resolves.toBe(true);
    expect(host.setBackdrop).toHaveBeenLastCalledWith("mica", 35);
    expect(host.paintWindow).toHaveBeenLastCalledWith(false, true);

    await expect(applyBackdrop("solid", false, host)).resolves.toBe(true);
    expect(host.setBackdrop).toHaveBeenLastCalledWith("solid", 35);
    expect(host.paintWindow).toHaveBeenLastCalledWith(true, false);
  });

  it("reports an effect Windows refused", async () => {
    const host = fakeHost(() => "solid");
    await expect(applyBackdrop("acrylic", true, host)).resolves.toBe(false);
    expect(host.paintWindow).toHaveBeenLastCalledWith(true, true);
  });

  it("isn't a failure when Transparency Effects are off in Windows", async () => {
    reduced = true;
    const host = fakeHost(() => "solid");
    await expect(applyBackdrop("mica", true, host)).resolves.toBe(true);
    expect(host.paintWindow).toHaveBeenLastCalledWith(true, true);
  });

  it("applies quick changes in order", async () => {
    const host = fakeHost(async (backdrop) => {
      if (backdrop === "mica") await new Promise((resolve) => setTimeout(resolve, 20));
      return backdrop;
    });
    await Promise.all([applyBackdrop("mica", true, host), applyBackdrop("solid", true, host)]);
    expect(host.paintWindow.mock.calls.map(([solid]) => solid)).toEqual([false, true]);
  });
});
