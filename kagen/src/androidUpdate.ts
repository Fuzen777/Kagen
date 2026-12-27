import { parseOfferReleases, type ChangelogRelease } from "@fuzen/ui/core";
import type { AndroidUpdateCheckResult } from "./types.ts";

export const ANDROID_LAST_CHECK_KEY = "kagen-android-update-last-check";
export const ANDROID_AUTO_CHECK_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export type AndroidUpdatePhase = "idle" | "checking" | "upToDate" | "available" | "failed";

export interface AndroidUpdateState {
  phase: AndroidUpdatePhase;
  checkedAt: string | null;
  result: AndroidUpdateCheckResult | null;
  errorMessage: string | null;
}

export function readLastAndroidCheckAt(storage?: Pick<Storage, "getItem">): string | null {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    const raw = store?.getItem(ANDROID_LAST_CHECK_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function saveLastAndroidCheckAt(
  checkedAtIso: string,
  storage?: Pick<Storage, "setItem">,
): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    store?.setItem(ANDROID_LAST_CHECK_KEY, checkedAtIso.trim());
  } catch {
    // Ignore storage errors.
  }
}

export function shouldAutoCheckAndroidUpdate(
  lastCheckedAtIso: string | null,
  nowMs: number = Date.now(),
): boolean {
  if (!lastCheckedAtIso || !lastCheckedAtIso.trim()) return true;
  const parsed = Date.parse(lastCheckedAtIso);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed >= ANDROID_AUTO_CHECK_COOLDOWN_MS;
}

export function parseAndroidOfferReleases(
  result: Pick<AndroidUpdateCheckResult, "latestVersion" | "releaseDate" | "notes">,
): ChangelogRelease[] {
  if (!result.latestVersion || !result.notes || !result.notes.trim()) return [];
  return parseOfferReleases({
    targetVersion: result.latestVersion,
    releaseDate: result.releaseDate,
    notes: result.notes,
  });
}
