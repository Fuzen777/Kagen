import { describe, expect, it } from "vitest";
import {
  ANDROID_AUTO_CHECK_COOLDOWN_MS,
  ANDROID_LAST_CHECK_KEY,
  parseAndroidOfferReleases,
  readLastAndroidCheckAt,
  saveLastAndroidCheckAt,
  shouldAutoCheckAndroidUpdate,
} from "./androidUpdate.ts";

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

describe("androidUpdate", () => {
  it("reads and persists last check timestamp", () => {
    const storage = createMemoryStorage();
    expect(readLastAndroidCheckAt(storage)).toBeNull();

    saveLastAndroidCheckAt("2026-12-27T09:00:00Z", storage);
    expect(storage.dump().get(ANDROID_LAST_CHECK_KEY)).toBe("2026-12-27T09:00:00Z");
    expect(readLastAndroidCheckAt(storage)).toBe("2026-12-27T09:00:00Z");
  });

  it("evaluates auto-check cooldown accurately", () => {
    const now = Date.parse("2026-12-27T12:00:00Z");
    expect(shouldAutoCheckAndroidUpdate(null, now)).toBe(true);
    expect(shouldAutoCheckAndroidUpdate("", now)).toBe(true);
    expect(shouldAutoCheckAndroidUpdate("not-a-date", now)).toBe(true);

    const recent = new Date(now - ANDROID_AUTO_CHECK_COOLDOWN_MS + 1000).toISOString();
    expect(shouldAutoCheckAndroidUpdate(recent, now)).toBe(false);

    const expired = new Date(now - ANDROID_AUTO_CHECK_COOLDOWN_MS).toISOString();
    expect(shouldAutoCheckAndroidUpdate(expired, now)).toBe(true);
  });

  it("parses Android release notes using shared offer parser", () => {
    const parsed = parseAndroidOfferReleases({
      latestVersion: "0.3.0",
      releaseDate: "2026-12-27",
      notes: "### Features\n- **Android Updates** - Check for signed APK releases in Settings.",
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0].version).toBe("0.3.0");
    expect(parsed[0].date).toBe("2026-12-27");
    expect(parsed[0].groups[0].title).toBe("Features");
    expect(parsed[0].groups[0].items[0].label).toBe("Android Updates");

    expect(
      parseAndroidOfferReleases({
        latestVersion: "0.3.0",
        releaseDate: "2026-12-27",
        notes: "   ",
      }),
    ).toEqual([]);
  });
});
