export interface AppIdentity {
  name: string;
  icon: string;
  /** Set in a Dev build, which wears it as a pill after the plain name in its title bar and phone header. */
  pill?: string;
}

/** What the app calls itself: Kagen Dev has a name and an icon of its own, so the two are never confused. */
export function appIdentity(isDevBuild: boolean | undefined): AppIdentity {
  return isDevBuild
    ? { name: "Kagen Dev", icon: "/icon-dev.svg", pill: "Dev" }
    : { name: "Kagen", icon: "/icon.svg" };
}
