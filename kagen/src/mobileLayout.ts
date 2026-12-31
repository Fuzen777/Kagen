/** Narrower than this, Kagen has its phone layout, and its dialogs are bottom sheets. */
export const PHONE_LAYOUT_BELOW = 768;

export function isCompactMobileLandscapeViewport(
  isDesktop: boolean,
  width: number,
  height: number,
): boolean {
  return !isDesktop && width >= PHONE_LAYOUT_BELOW && height <= 520;
}

export type SidebarSide = "left" | "right";

export const LANDSCAPE_SIDEBAR_SIDE_KEY = "kagen-landscape-sidebar-side";

/** Which side of the phone the landscape sidebar is on. Saved on this device only. */
export function readLandscapeSidebarSide(
  storage: Pick<Storage, "getItem"> | null = localStorageOrNull(),
): SidebarSide {
  try {
    return storage?.getItem(LANDSCAPE_SIDEBAR_SIDE_KEY) === "right" ? "right" : "left";
  } catch {
    return "left";
  }
}

export function saveLandscapeSidebarSide(
  side: SidebarSide,
  storage: Pick<Storage, "setItem"> | null = localStorageOrNull(),
): void {
  try {
    storage?.setItem(LANDSCAPE_SIDEBAR_SIDE_KEY, side);
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}

function localStorageOrNull(): Storage | null {
  return typeof window === "undefined" ? null : window.localStorage;
}
