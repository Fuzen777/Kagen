import {
  DEFAULT_BACKDROP_STRENGTH,
  clampBackdropStrength,
  isTransparencyReduced,
  type Backdrop,
  type BackdropChoice,
} from "@fuzen/ui/core";

/** Where Kagen saved one choice for both themes, before Fuzen-Kit kept one for each. */
const OLD_BACKDROP_KEY = "kagen-window-backdrop";
const OLD_STRENGTH_KEY = "kagen-window-backdrop-strength";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The choice saved for both themes. "off", from before the shared effects, reads as solid. */
export function readOldBackdropChoice(): BackdropChoice {
  const backdrop = read(OLD_BACKDROP_KEY);
  const strength = read(OLD_STRENGTH_KEY);
  return {
    backdrop: backdrop === "mica" || backdrop === "micaAlt" || backdrop === "acrylic" ? backdrop : "solid",
    strength: strength ? clampBackdropStrength(Number(strength)) : DEFAULT_BACKDROP_STRENGTH,
  };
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
export function applyBackdrop(
  { backdrop, strength }: BackdropChoice,
  dark: boolean,
  host: BackdropHost,
): Promise<boolean> {
  const next = applying.then(async () => {
    used ||= backdrop !== "solid";
    const shown = used ? await host.setBackdrop(backdrop, strength) : "solid";
    await host.paintWindow(shown === "solid", dark).catch(() => {});
    // Mica in place of a missing Mica Alt is no refusal.
    return backdrop === "solid" || shown !== "solid" || isTransparencyReduced();
  });
  applying = next;
  return next;
}
