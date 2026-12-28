export interface AppIdentity {
  name: string;
  icon: string;
}

/** What the app calls itself: Kagen Dev has a name and an icon of its own, so the two are never confused. */
export function appIdentity(isDevBuild: boolean | undefined): AppIdentity {
  return isDevBuild
    ? { name: "Kagen Dev", icon: "/icon-dev.svg" }
    : { name: "Kagen", icon: "/icon.svg" };
}
