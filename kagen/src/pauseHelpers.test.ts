import { describe, expect, it } from "vitest";
import {
  canResume,
  countPaused,
  describePause,
  isRulePaused,
  pausedLabel,
} from "./pauseHelpers.ts";

const TODAY = "2027-01-20";
const monthly = { baseDate: "2026-10-31", frequencyMonths: 1, schedule: "recurring" as const };

describe("what is left to resume", () => {
  it("is a pause that isn't over yet", () => {
    expect(canResume({ paused: true }, TODAY)).toBe(true);
    expect(canResume({ paused: true, resumesOn: "2027-02-01" }, TODAY)).toBe(true);
    expect(canResume({ paused: true, resumesOn: "2027-01-20" }, TODAY)).toBe(false);
    expect(canResume({ paused: false }, TODAY)).toBe(false);
  });

  it("looks at the whole rule from any of its payments", () => {
    expect(isRulePaused(undefined, TODAY)).toBe(false);
    expect(isRulePaused([{ from: "2027-01-05", to: null }], TODAY)).toBe(true);
    expect(isRulePaused([{ from: "2027-01-05", to: "2027-01-20" }], TODAY)).toBe(true);
    expect(isRulePaused([{ from: "2027-02-05", to: "2027-03-04" }], TODAY)).toBe(false);
    expect(isRulePaused([{ from: "2026-02-05", to: "2026-03-04" }], TODAY)).toBe(false);
  });

  it("names the date only while it is to come", () => {
    expect(pausedLabel("2027-02-01", TODAY)).toBe("Paused · Resumes 2027-02-01");
    expect(pausedLabel("2026-12-01", TODAY)).toBe("Paused");
    expect(pausedLabel(undefined, TODAY)).toBe("Paused");
  });
});

describe("what a pause leaves out", () => {
  it("counts payments due before the resume date, at the end of short months too", () => {
    expect(countPaused(monthly, "2027-01-05", "2027-02-05")).toBe(1);
    expect(countPaused(monthly, "2027-02-05", "2027-02-28")).toBe(0);
    expect(countPaused(monthly, "2027-02-05", "2027-03-01")).toBe(1);
    expect(countPaused({ ...monthly, frequencyMonths: 12 }, "2027-01-05", "2027-06-05")).toBe(0);
  });

  it("says so, with what happens to instalments", () => {
    const plan = { ...monthly, frequencyMonths: null, schedule: "instalment" as const };
    expect(describePause(monthly, "2027-01-05", "2027-03-05")).toBe("2 payments are left out.");
    expect(describePause(plan, "2027-01-05", "2027-02-05")).toBe(
      "1 payment is left out, and the rest move back 1 month.",
    );
    expect(describePause({ ...monthly, frequencyMonths: 12 }, "2027-01-05", "2027-03-05")).toBe(
      "No payment is due before then, so nothing changes.",
    );
  });
});
