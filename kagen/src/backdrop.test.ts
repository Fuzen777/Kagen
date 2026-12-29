import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backdrop } from "@fuzen/ui/core";
import { applyBackdrop, readOldBackdropChoice } from "./backdrop.ts";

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

const choice = (backdrop: Backdrop) => ({ backdrop, strength: 35 });

function fakeHost(show: (backdrop: Backdrop) => Backdrop | Promise<Backdrop> = (backdrop) => backdrop) {
  return {
    setBackdrop: vi.fn(async (backdrop: Backdrop, _strength: number) => show(backdrop)),
    paintWindow: vi.fn(async (_solid: boolean, _dark: boolean) => {}),
  };
}

describe("the choice saved before each theme had its own", () => {
  it("is solid by default, for unknown values, and for the older Off", () => {
    expect(readOldBackdropChoice()).toEqual({ backdrop: "solid", strength: 80 });
    for (const value of ["glass", "off"]) {
      stored.set("kagen-window-backdrop", value);
      expect(readOldBackdropChoice().backdrop).toBe("solid");
    }
  });

  it("is read back with its strength", () => {
    stored.set("kagen-window-backdrop", "mica");
    stored.set("kagen-window-backdrop-strength", "0");
    expect(readOldBackdropChoice()).toEqual({ backdrop: "mica", strength: 0 });
    stored.set("kagen-window-backdrop-strength", "clear");
    expect(readOldBackdropChoice().strength).toBe(80);
  });
});

describe("applyBackdrop", () => {
  // First, since the module remembers once an effect was used.
  it("never calls the plugin while no effect was used, as on Android", async () => {
    const host = fakeHost();
    await expect(applyBackdrop(choice("solid"), true, host)).resolves.toBe(true);
    expect(host.setBackdrop).not.toHaveBeenCalled();
    expect(host.paintWindow).toHaveBeenLastCalledWith(true, true);
  });

  it("clears the window's fill under an effect, and fills it again when off", async () => {
    const host = fakeHost();
    await expect(applyBackdrop(choice("mica"), true, host)).resolves.toBe(true);
    expect(host.setBackdrop).toHaveBeenLastCalledWith("mica", 35);
    expect(host.paintWindow).toHaveBeenLastCalledWith(false, true);

    await expect(applyBackdrop(choice("solid"), false, host)).resolves.toBe(true);
    expect(host.setBackdrop).toHaveBeenLastCalledWith("solid", 35);
    expect(host.paintWindow).toHaveBeenLastCalledWith(true, false);
  });

  it("reports an effect Windows refused", async () => {
    const host = fakeHost(() => "solid");
    await expect(applyBackdrop(choice("acrylic"), true, host)).resolves.toBe(false);
    expect(host.paintWindow).toHaveBeenLastCalledWith(true, true);
  });

  it("accepts Mica in place of a missing Mica Alt", async () => {
    const host = fakeHost(() => "mica");
    await expect(applyBackdrop(choice("micaAlt"), false, host)).resolves.toBe(true);
    expect(host.paintWindow).toHaveBeenLastCalledWith(false, false);
  });

  it("isn't a failure when Transparency Effects are off in Windows", async () => {
    reduced = true;
    const host = fakeHost(() => "solid");
    await expect(applyBackdrop(choice("mica"), true, host)).resolves.toBe(true);
    expect(host.paintWindow).toHaveBeenLastCalledWith(true, true);
  });

  it("applies quick changes in order", async () => {
    const host = fakeHost(async (backdrop) => {
      if (backdrop === "mica") await new Promise((resolve) => setTimeout(resolve, 20));
      return backdrop;
    });
    await Promise.all([applyBackdrop(choice("mica"), true, host), applyBackdrop(choice("solid"), true, host)]);
    expect(host.paintWindow.mock.calls.map(([solid]) => solid)).toEqual([false, true]);
  });
});
