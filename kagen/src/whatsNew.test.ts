import { describe, expect, it } from "vitest";
import { parseChangelog } from "@fuzen/ui/core";
import {
  LAST_SEEN_VERSION_KEY,
  UPDATE_MODE_STORAGE_KEY,
  WHATS_NEW_AUTO_OPEN_KEY,
  hasUnseenChangelog,
  readLastSeenVersion,
  readUpdateMode,
  readWhatsNewAutoOpen,
  resolvePostUpdateReleases,
  saveLastSeenVersion,
  saveUpdateMode,
  saveWhatsNewAutoOpen,
} from "./whatsNew.ts";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    dump: () => map,
  };
}

const SAMPLE_CHANGELOG = parseChangelog(`# Changelog

## 0.1.0 · 2026-12-26

### Features

- **Updater** - Adds signed in-app updates.

## 0.0.36 · 2026-12-25

### Fixed

- **Crash** - Fixes startup edge case.
`);

describe("whatsNew helpers", () => {
  it("defaults and validates persisted updateMode", () => {
    const store = createMemoryStorage();
    expect(readUpdateMode(store)).toBe("notify");

    saveUpdateMode("auto", store);
    expect(store.dump().get(UPDATE_MODE_STORAGE_KEY)).toBe("auto");
    expect(readUpdateMode(store)).toBe("auto");

    store.setItem(UPDATE_MODE_STORAGE_KEY, "invalid-value");
    expect(readUpdateMode(store)).toBe("notify");
  });

  it("persists auto-open and last-seen version flags", () => {
    const store = createMemoryStorage();
    expect(readWhatsNewAutoOpen(store)).toBe(true);
    saveWhatsNewAutoOpen(false, store);
    expect(store.dump().get(WHATS_NEW_AUTO_OPEN_KEY)).toBe("0");
    expect(readWhatsNewAutoOpen(store)).toBe(false);

    expect(readLastSeenVersion(store)).toBeNull();
    saveLastSeenVersion("0.1.0", store);
    expect(store.dump().get(LAST_SEEN_VERSION_KEY)).toBe("0.1.0");
    expect(readLastSeenVersion(store)).toBe("0.1.0");
  });

  it("returns intervening releases only when upgraded past lastSeenVersion", () => {
    expect(resolvePostUpdateReleases(SAMPLE_CHANGELOG, null, "0.1.0")).toEqual([]);
    expect(resolvePostUpdateReleases(SAMPLE_CHANGELOG, "0.1.0", "0.1.0")).toEqual([]);
    expect(resolvePostUpdateReleases(SAMPLE_CHANGELOG, "0.2.0", "0.1.0")).toEqual([]);

    const unseen = resolvePostUpdateReleases(SAMPLE_CHANGELOG, "0.0.36", "0.1.0");
    expect(unseen.map((r) => r.version)).toEqual(["0.1.0"]);
    expect(hasUnseenChangelog(SAMPLE_CHANGELOG, "0.0.36", "0.1.0")).toBe(true);
    expect(hasUnseenChangelog(SAMPLE_CHANGELOG, "0.1.0", "0.1.0")).toBe(false);
  });
});
