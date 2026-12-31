import { describe, expect, it } from "vitest";
import {
  canPayEarly,
  canPayLate,
  confirmFrom,
  countsInTotals,
  earlyLabel,
  editedLabel,
} from "./paymentHelpers.ts";
import type { OccurrenceView } from "./types.ts";

const TODAY = "2027-01-20";

describe("paying early", () => {
  it("is offered for what is still to come", () => {
    const occ = { date: "2027-01-27", skipped: false, paused: false };
    expect(canPayEarly(occ, TODAY)).toBe(true);
    expect(canPayEarly({ ...occ, date: TODAY }, TODAY)).toBe(false);
    expect(canPayEarly({ ...occ, skipped: true }, TODAY)).toBe(false);
    expect(canPayEarly({ ...occ, paused: true }, TODAY)).toBe(false);
  });

  it("is worded for the kind of entry", () => {
    expect(earlyLabel("expense")).toBe("Pay Early");
    expect(earlyLabel("income")).toBe("Receive Early");
    expect(earlyLabel("savings_deposit")).toBe("Transfer Early");
  });

  it("names it once it is done", () => {
    const paid = {
      kind: "expense",
      date: "2027-01-08",
      dueDate: "2027-01-27",
      confirmed: true,
    } as const;
    expect(editedLabel(paid)).toBe("Paid Early");
    expect(editedLabel({ ...paid, kind: "income" })).toBe("Received Early");
    expect(editedLabel({ ...paid, date: "2027-01-30" })).toBe("Paid Late");
    expect(editedLabel({ ...paid, dueDate: undefined })).toBe("Paid");
    expect(editedLabel({ ...paid, confirmed: false })).toBe("Edited This Period");
  });
});

describe("waiting for confirmation", () => {
  const occ = { kind: "expense", skipped: false, paused: false } as OccurrenceView;

  it("keeps income that didn't come out of the totals, and bills in them", () => {
    expect(countsInTotals({ ...occ, confirmation: "overdue" })).toBe(true);
    expect(countsInTotals({ ...occ, kind: "income", confirmation: "unconfirmed" })).toBe(true);
    expect(countsInTotals({ ...occ, kind: "income", confirmation: "overdue" })).toBe(false);
    expect(countsInTotals({ ...occ, skipped: true })).toBe(false);
  });

  it("is offered for bills and income that aren't settled", () => {
    expect(canPayLate(occ)).toBe(true);
    expect(canPayLate({ ...occ, kind: "savings_deposit" })).toBe(false);
    expect(canPayLate({ ...occ, confirmation: "unconfirmed" })).toBe(false);
    expect(canPayLate({ ...occ, confirmed: true })).toBe(false);
  });

  it("starts today for a rule, and keeps the day it started from", () => {
    expect(confirmFrom(true, null, "recurring", "2026-10-05", TODAY)).toBe(TODAY);
    expect(confirmFrom(true, "2026-12-01", "recurring", "2026-10-05", TODAY)).toBe("2026-12-01");
    expect(confirmFrom(true, null, "one_time", "2026-10-05", TODAY)).toBe("2026-10-05");
    expect(confirmFrom(false, "2026-12-01", "recurring", "2026-10-05", TODAY)).toBeNull();
  });
});
