import { describe, expect, it } from "vitest";
import {
  entryLabel,
  findAddedEntry,
  findLatestVersion,
  parseTarget,
  toTarget,
  type NotificationRoute,
} from "./notificationTargets.ts";
import type { Entry } from "./types.ts";

const entry = (id: string, seriesId: string, seriesVersion?: number) =>
  ({ id, seriesId, seriesVersion, name: id }) as Entry;

describe("notification targets", () => {
  it("survives being stored as text", () => {
    const routes: NotificationRoute[] = [
      { kind: "entry", entryId: "ab12-2", period: "2027-01-05" },
      { kind: "adjustment", adjustmentId: "adj-1" },
      { kind: "view", view: "accounts" },
      { kind: "settings", section: "sec-set-sync" },
    ];
    expect(routes.map((route) => parseTarget(toTarget(route)))).toEqual(routes);
  });

  it("names the screen it leads to", () => {
    expect(toTarget({ kind: "entry", entryId: "a", period: "2027-01-05" }).label).toBe("Entries");
    expect(toTarget({ kind: "settings", section: "sec-set-about" }).label).toBe("Settings");
  });

  it("ignores a target it doesn't know", () => {
    expect(parseTarget(undefined)).toBeNull();
    for (const id of ["", "entry|a", "view|nowhere", "settings|elsewhere", "other|x"]) {
      expect(parseTarget({ id, label: "" })).toBeNull();
    }
  });
});

describe("entryLabel", () => {
  it("adds the subtitle when there is one", () => {
    expect(entryLabel({ name: "Google One", subtitle: "Pro" })).toBe("Google One · Pro");
    expect(entryLabel({ name: "Rent", subtitle: null })).toBe("Rent");
  });
});

describe("finding the entry a message is about", () => {
  it("finds the one that was just added", () => {
    const before = [entry("a-1", "a")];
    expect(findAddedEntry(before, [...before, entry("b-1", "b")])?.id).toBe("b-1");
    expect(findAddedEntry(before, before)).toBeUndefined();
  });

  it("finds the latest version of a rule", () => {
    const entries = [entry("a-1", "a", 1), entry("a-3", "a", 3), entry("a-2", "a", 2), entry("b-9", "b", 9)];
    expect(findLatestVersion(entries, "a")?.id).toBe("a-3");
    expect(findLatestVersion([entry("old", "old")], "old")?.id).toBe("old");
    expect(findLatestVersion(entries, "gone")).toBeUndefined();
  });
});
