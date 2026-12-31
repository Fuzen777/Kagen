import { describe, expect, it } from "vitest";
import { findTodayIndex, formatTodayBarDate, sumStillToPay } from "./todayBar.ts";
import type { OccurrenceView } from "./types.ts";

const TODAY = "2027-01-20";

function occ(date: string, amountMinor: number, more: Partial<OccurrenceView> = {}): OccurrenceView {
  return {
    entryId: `${date}-${amountMinor}`,
    seriesId: "s",
    seriesVersion: 1,
    periodId: "2027-01-05",
    kind: "expense",
    schedule: "one_time",
    name: "Entry",
    categoryId: "other",
    amountMinor,
    date,
    baseDate: date,
    frequencyMonths: null,
    instalmentIndex: null,
    totalMonths: null,
    skipped: false,
    overridden: false,
    projected: date > TODAY,
    hasEndDate: false,
    ...more,
  };
}

describe("sumStillToPay", () => {
  it("adds up the expenses after today, without today's own", () => {
    expect(
      sumStillToPay([occ("2027-01-29", 9000), occ("2027-01-21", 100), occ(TODAY, 4400)], TODAY),
    ).toBe(9100);
  });

  it("counts bills nobody confirmed yet, whatever their date", () => {
    const bills = [
      occ(TODAY, 100, { confirmation: "unconfirmed" }),
      occ("2026-12-27", 20, { confirmation: "overdue" }),
      occ("2027-01-06", 3, { confirmed: true }),
    ];
    expect(sumStillToPay(bills, TODAY)).toBe(120);
  });

  it("leaves out income, savings transfers, skipped and paused entries", () => {
    const later = "2027-01-25";
    expect(
      sumStillToPay(
        [
          occ(later, 1, { kind: "income" }),
          occ(later, 2, { kind: "savings_deposit" }),
          occ(later, 4, { kind: "savings_withdrawal" }),
          occ(later, 8, { skipped: true }),
          occ(later, 16, { paused: true }),
          occ(later, 32),
        ],
        TODAY,
      ),
    ).toBe(32);
  });
});

describe("findTodayIndex", () => {
  it("falls between what is still to come and today's entries", () => {
    expect(findTodayIndex([{ date: "2027-01-29" }, { date: TODAY }, { date: "2027-01-06" }], TODAY)).toBe(1);
  });

  it("is last when everything is still to come, and first when nothing is", () => {
    expect(findTodayIndex([{ date: "2027-01-29" }, { date: "2027-01-21" }], TODAY)).toBe(2);
    expect(findTodayIndex([{ date: TODAY }, { date: "2027-01-06" }], TODAY)).toBe(0);
    expect(findTodayIndex([], TODAY)).toBe(0);
  });
});

describe("formatTodayBarDate", () => {
  it("writes the month and day like the period bar", () => {
    expect(formatTodayBarDate("2027-01-24")).toBe("Today · Jan 24");
    expect(formatTodayBarDate("2026-12-05")).toBe("Today · Dec 5");
  });
});
