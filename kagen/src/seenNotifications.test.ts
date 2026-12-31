import { describe, expect, it } from "vitest";
import { isSeenAtOnce } from "./seenNotifications.ts";

describe("isSeenAtOnce", () => {
  it("leaves only warnings and errors for the bell while Kagen is in front", () => {
    expect(isSeenAtOnce("info", true)).toBe(true);
    expect(isSeenAtOnce("success", true)).toBe(true);
    expect(isSeenAtOnce("warning", true)).toBe(false);
    expect(isSeenAtOnce("error", true)).toBe(false);
  });

  it("counts everything that arrives behind other windows", () => {
    for (const tone of ["info", "success", "warning", "error"] as const) {
      expect(isSeenAtOnce(tone, false)).toBe(false);
    }
  });
});
