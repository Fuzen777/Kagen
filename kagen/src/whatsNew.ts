import { compareVersions, parseChangelog, releasesBetween } from "@fuzen/ui/core";
import type { ChangelogRelease } from "@fuzen/ui/core";
import type { UpdateMode } from "@fuzen/ui/core";

export const KAGEN_REPO_URL = "https://github.com/Fuzen777/Kagen";

export const UPDATE_MODE_STORAGE_KEY = "kagen-update-mode";
export const WHATS_NEW_AUTO_OPEN_KEY = "kagen-whats-new-auto-open";
export const LAST_SEEN_VERSION_KEY = "kagen-last-seen-version";

const VALID_UPDATE_MODES: readonly UpdateMode[] = ["manual", "notify", "download", "auto"];

// Eagerly bundle root CHANGELOG.md when present; gracefully return empty string before first release.
const changelogModules = import.meta.glob<string>("../../CHANGELOG.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

export function loadKagenChangelog(): ChangelogRelease[] {
  const raw = Object.values(changelogModules)[0] ?? "";
  if (!raw.trim()) return [];
  return parseChangelog(raw);
}

export function isUpdateMode(value: unknown): value is UpdateMode {
  return typeof value === "string" && (VALID_UPDATE_MODES as readonly string[]).includes(value);
}

export function readUpdateMode(storage?: Pick<Storage, "getItem">): UpdateMode {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    const raw = store?.getItem(UPDATE_MODE_STORAGE_KEY);
    return isUpdateMode(raw) ? raw : "notify";
  } catch {
    return "notify";
  }
}

export function saveUpdateMode(mode: UpdateMode, storage?: Pick<Storage, "setItem">): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    store?.setItem(UPDATE_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors.
  }
}

export function readWhatsNewAutoOpen(storage?: Pick<Storage, "getItem">): boolean {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    const raw = store?.getItem(WHATS_NEW_AUTO_OPEN_KEY);
    if (raw === null || raw === undefined) return true;
    return raw !== "0";
  } catch {
    return true;
  }
}

export function saveWhatsNewAutoOpen(enabled: boolean, storage?: Pick<Storage, "setItem">): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    store?.setItem(WHATS_NEW_AUTO_OPEN_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage errors.
  }
}

export function readLastSeenVersion(storage?: Pick<Storage, "getItem">): string | null {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    const raw = store?.getItem(LAST_SEEN_VERSION_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function saveLastSeenVersion(version: string, storage?: Pick<Storage, "setItem">): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    store?.setItem(LAST_SEEN_VERSION_KEY, version.trim());
  } catch {
    // Ignore storage errors.
  }
}

export function resolvePostUpdateReleases(
  allReleases: readonly ChangelogRelease[],
  lastSeenVersion: string | null,
  currentVersion: string,
): ChangelogRelease[] {
  if (!lastSeenVersion || compareVersions(lastSeenVersion, currentVersion) >= 0) {
    return [];
  }
  return releasesBetween(allReleases, lastSeenVersion, currentVersion);
}

export function hasUnseenChangelog(
  allReleases: readonly ChangelogRelease[],
  lastSeenVersion: string | null,
  currentVersion: string,
): boolean {
  return resolvePostUpdateReleases(allReleases, lastSeenVersion, currentVersion).length > 0;
}
