import { describe, expect, it } from "vitest";
import {
  endingText,
  endsFromDate,
  findRunningPlans,
  latestVersion,
  planState,
  replacesText,
  resolveEnds,
} from "./planHelpers.ts";
import type { Entry } from "./types.ts";

const TODAY = "2026-12-31";

function rule(id: string, more: Partial<Entry> = {}): Entry {
  return {
    id,
    seriesId: "claude",
    kind: "expense",
    schedule: "recurring",
    name: "Claude",
    subtitle: "Pro",
    categoryId: "subscriptions",
    amountMinor: 20_000,
    date: "2026-06-15",
    frequencyMonths: 1,
    endDate: null,
    totalMonths: null,
    updatedAt: 1,
    ...more,
  } as Entry;
}

describe("the Ends field", () => {
  const after = (count: string) => ({ mode: "after" as const, count, date: "" });

  it("names the last payment and the first one not charged", () => {
    const once = resolveEnds(after("1"), TODAY, TODAY, 1);
    expect(once.endDate).toBe("2027-01-30");
    expect(endingText(once.ending!)).toBe("Last payment: Dec 31. Nothing on Jan 31.");
    expect(resolveEnds(after("3"), TODAY, TODAY, 1).ending).toEqual({
      date: "2027-02-28",
      notCharged: "2027-03-31",
    });
    expect(resolveEnds(after("1"), TODAY, TODAY, 12).endDate).toBe("2027-12-30");
  });

  it("counts from the payment being edited, on the days of the rule", () => {
    const ends = resolveEnds(after("1"), "2026-10-31", "2027-02-28", 1);
    expect(ends.ending).toEqual({ date: "2027-02-28", notCharged: "2027-03-31" });
  });

  it("ends with the last payment up to a date", () => {
    const on = (date: string) => ({ mode: "on_date" as const, count: "1", date });
    expect(resolveEnds(on("2027-01-15"), TODAY, TODAY, 1).endDate).toBe("2027-01-30");
    expect(resolveEnds(on("2027-01-31"), TODAY, TODAY, 1).endDate).toBe("2027-02-27");
    // What is stored gives the same end again.
    expect(resolveEnds(endsFromDate("2027-01-30"), TODAY, TODAY, 1).endDate).toBe("2027-01-30");
    expect(resolveEnds(on("2026-12-30"), TODAY, TODAY, 1).error).toBe(
      "Pick Dec 31 or a later date.",
    );
  });

  it("asks for what is missing", () => {
    expect(resolveEnds(endsFromDate(null), TODAY, TODAY, 1)).toEqual({
      endDate: null,
      ending: null,
      error: null,
    });
    expect(resolveEnds(after("0"), TODAY, TODAY, 1).error).toBe("Enter at least 1 payment.");
    expect(resolveEnds(after(""), TODAY, TODAY, 1).error).toBe("Enter at least 1 payment.");
    expect(resolveEnds({ mode: "on_date", count: "1", date: "" }, TODAY, TODAY, 1).error).toBe(
      "Pick an end date.",
    );
  });
});

describe("the state of a subscription", () => {
  it("follows the version that is running", () => {
    const old = rule("a", { endDate: "2026-12-04" });
    const now = rule("b", { previousEntryId: "a", amountMinor: 22_000 });
    expect(latestVersion([old, now], "a")?.id).toBe("b");
    expect(planState([old, now], "a", TODAY)).toBe("renewing");
    const stopped = { ...now, endDate: "2027-01-14" };
    expect(planState([old, stopped], "a", TODAY)).toBe("stopped");
    expect(planState([old, { ...now, endDate: "2026-12-30" }], "b", TODAY)).toBe("over");
  });

  it("is over once another plan took over", () => {
    const pro = rule("a", { endDate: "2027-01-09" });
    const max = rule("b", { previousEntryId: "a", subtitle: "Max", date: "2027-01-10" });
    expect(planState([pro, max], "a", TODAY)).toBe("over");
    expect(planState([pro, max], "b", TODAY)).toBe("renewing");
  });
});

describe("what a new subscription may replace", () => {
  it("finds the ones with its title that still run", () => {
    const entries = [
      rule("pro"),
      rule("ended", { endDate: "2026-11-14" }),
      rule("later", { date: "2027-03-01" }),
      rule("other", { name: "Netflix" }),
      rule("income", { kind: "income" }),
      rule("once", { schedule: "one_time" }),
    ];
    const found = findRunningPlans(entries, " claude ", "expense", TODAY);
    expect(found.map((entry) => entry.id)).toEqual(["pro"]);
    expect(findRunningPlans(entries, "", "expense", TODAY)).toEqual([]);
  });

  it("says what stays and what won't be charged", () => {
    expect(replacesText(rule("pro"), TODAY)).toBe(
      "Pro won't renew on Jan 15. Its Dec 15 payment stays.",
    );
    expect(replacesText(rule("x", { subtitle: null }), "2026-12-15")).toBe(
      "Claude won't renew on Dec 15. Its Nov 15 payment stays.",
    );
  });
});
