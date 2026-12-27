export type WindowBackdrop = "mica" | "acrylic" | "off";

export interface WindowBackdropSupport {
  mica: boolean;
  acrylic: boolean;
}

export const BACKDROP_STORAGE_KEY = "kagen-window-backdrop";

export function readWindowBackdrop(): WindowBackdrop {
  try {
    const raw = window.localStorage.getItem(BACKDROP_STORAGE_KEY);
    if (raw === "mica" || raw === "acrylic") return raw;
  } catch {
    // Ignore storage access errors.
  }
  return "off";
}

export function saveWindowBackdrop(backdrop: WindowBackdrop): void {
  try {
    window.localStorage.setItem(BACKDROP_STORAGE_KEY, backdrop);
  } catch {
    // Ignore storage access errors.
  }
}

type SetNativeBackdrop = (mode: WindowBackdrop, dark: boolean) => Promise<WindowBackdrop>;

/** One change at a time, in order, so quick clicks can't leave the page and the window on different materials. */
let applying: Promise<unknown> = Promise.resolve();

/**
 * Shows a material behind the window and makes the page's surfaces translucent to match. Resolves to the material
 * really shown, which is "off" where Windows refuses it.
 */
export function applyWindowBackdrop(
  mode: WindowBackdrop,
  dark: boolean,
  setNative: SetNativeBackdrop,
): Promise<WindowBackdrop> {
  const next = applying.then(async () => {
    const root = document.documentElement;
    // The page turns solid before its material goes away, and translucent only once there is one behind it.
    if (mode === "off") delete root.dataset.backdrop;
    const shown = await setNative(mode, dark).catch((): WindowBackdrop => "off");
    if (shown === "off") delete root.dataset.backdrop;
    else root.dataset.backdrop = shown;
    return shown;
  });
  applying = next;
  return next;
}
