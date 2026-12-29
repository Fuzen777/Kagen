import {
  DEFAULT_BACKDROP_STRENGTH,
  clampBackdropStrength,
  isTransparencyReduced,
  type Backdrop,
} from "@fuzen/ui/core";

export const BACKDROP_STORAGE_KEY = "kagen-window-backdrop";
export const BACKDROP_STRENGTH_STORAGE_KEY = "kagen-window-backdrop-strength";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage access errors.
  }
}

/** The saved effect. "off", from before the shared effects, reads as solid. */
export function readBackdrop(): Backdrop {
  const raw = read(BACKDROP_STORAGE_KEY);
  return raw === "mica" || raw === "micaAlt" || raw === "acrylic" ? raw : "solid";
}

export function saveBackdrop(backdrop: Backdrop): void {
  save(BACKDROP_STORAGE_KEY, backdrop);
}

export function readBackdropStrength(): number {
  const raw = read(BACKDROP_STRENGTH_STORAGE_KEY);
  return raw ? clampBackdropStrength(Number(raw)) : DEFAULT_BACKDROP_STRENGTH;
}

export function saveBackdropStrength(strength: number): void {
  save(BACKDROP_STRENGTH_STORAGE_KEY, String(clampBackdropStrength(strength)));
}

interface BackdropHost {
  setBackdrop: (backdrop: Backdrop, strength: number) => Promise<Backdrop>;
  /** Fills the window behind the page with the page color, or clears that fill so an effect can show. */
  paintWindow: (solid: boolean, dark: boolean) => Promise<void>;
}

/** Whether an effect was ever asked for. Until then the shared plugin has nothing to undo, and Android has none. */
let used = false;
/** One change at a time, in order, so the window's fill always matches the effect shown last. */
let applying: Promise<unknown> = Promise.resolve();

/**
 * Shows an effect behind the window, or fills it with the page color when there is none. Resolves to false only when
 * Windows refused the effect, not when its own Transparency Effects setting keeps the window solid.
 */
export function applyBackdrop(backdrop: Backdrop, dark: boolean, host: BackdropHost): Promise<boolean> {
  const next = applying.then(async () => {
    used ||= backdrop !== "solid";
    const shown = used ? await host.setBackdrop(backdrop, readBackdropStrength()) : "solid";
    await host.paintWindow(shown === "solid", dark).catch(() => {});
    return shown === backdrop || isTransparencyReduced();
  });
  applying = next;
  return next;
}
