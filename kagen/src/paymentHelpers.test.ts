import { describe, expect, it } from "vitest";
import { canPayEarly, earlyLabel, editedLabel } from "./paymentHelpers.ts";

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
    const paid = { kind: "expense", date: "2027-01-08", dueDate: "2027-01-27" } as const;
    expect(editedLabel(paid, TODAY)).toBe("Paid Early");
    expect(editedLabel({ ...paid, kind: "income" }, TODAY)).toBe("Received Early");
    // Later than due, or planned for a day still to come.
    expect(editedLabel({ ...paid, date: "2027-01-30" }, TODAY)).toBe("Edited This Period");
    expect(editedLabel({ ...paid, date: "2027-01-25" }, TODAY)).toBe("Edited This Period");
    expect(editedLabel({ ...paid, dueDate: undefined }, TODAY)).toBe("Edited This Period");
  });
});
