import { describe, expect, it } from "vitest";
import {
  computeInclusiveDaysLeft,
  formatDaysLeftLabel,
  formatPeriodStatusLabel,
} from "./periodHelpers.ts";

describe("computeInclusiveDaysLeft", () => {
  it("counts remaining days inclusively across normal dates", () => {
    expect(computeInclusiveDaysLeft("2026-12-27", "2027-01-04")).toBe(9);
  });

  it("returns 1 on the final day of the period", () => {
    expect(computeInclusiveDaysLeft("2026-12-31", "2026-12-31")).toBe(1);
  });

  it("handles DST transitions and leap years via UTC days", () => {
    expect(computeInclusiveDaysLeft("2026-03-07", "2026-03-09")).toBe(3);
    expect(computeInclusiveDaysLeft("2026-10-31", "2026-11-02")).toBe(3);
    expect(computeInclusiveDaysLeft("2028-02-28", "2028-03-01")).toBe(3);
  });

  it("returns null for past-end or invalid dates", () => {
    expect(computeInclusiveDaysLeft("2027-01-05", "2027-01-04")).toBeNull();
    expect(computeInclusiveDaysLeft("bad-date", "2027-01-04")).toBeNull();
    expect(computeInclusiveDaysLeft("2026-02-30", "2026-03-04")).toBeNull();
  });
});

describe("formatDaysLeftLabel", () => {
  it("uses singular and plural phrasing", () => {
    expect(formatDaysLeftLabel(1)).toBe("1 day left");
    expect(formatDaysLeftLabel(9)).toBe("9 days left");
  });
});

describe("formatPeriodStatusLabel", () => {
  it("shows only the days left for the current period", () => {
    expect(formatPeriodStatusLabel("current", 9)).toBe("9 days left");
    expect(formatPeriodStatusLabel("current", null)).toBeNull();
  });

  it("keeps the label of past and future periods", () => {
    expect(formatPeriodStatusLabel("past", null)).toBe("Past");
    expect(formatPeriodStatusLabel("future", null)).toBe("Next");
  });
});
