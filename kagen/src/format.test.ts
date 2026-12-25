import { describe, expect, it } from "vitest";
import { balanceTone, inputToMinor, minorToInput } from "./format.ts";

describe("format helpers", () => {
  it("converts decimal inputs to integer minor units", () => {
    expect(inputToMinor("12.34")).toBe(1234);
    expect(inputToMinor("12,50")).toBe(1250);
    expect(inputToMinor("")).toBe(0);
    expect(minorToInput(9500)).toBe("95.00");
  });

  it("classifies balance zones against allowed overdraft", () => {
    expect(balanceTone(500, -15000).label).toBe("Healthy");
    expect(balanceTone(-5000, -15000).label).toBe("Allowed Overdraft");
    expect(balanceTone(-20000, -15000).label).toBe("Over Limit");
  });
});
