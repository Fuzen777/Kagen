import { describe, expect, it } from "vitest";
import { computeAmountStep, detectCaretZone } from "./amountStepper.ts";

describe("detectCaretZone", () => {
  it("classifies unit vs decimal positions for dot and comma separators", () => {
    expect(detectCaretZone("120.50", 0)).toBe("unit");
    expect(detectCaretZone("120.50", 3)).toBe("unit"); // right on '.'
    expect(detectCaretZone("120.50", 4)).toBe("decimal");
    expect(detectCaretZone("120,50", 5)).toBe("decimal");
    expect(detectCaretZone("120", 3)).toBe("unit");
  });
});

describe("computeAmountStep", () => {
  it("applies base, Shift x10, and Ctrl x100 steps in unit and decimal zones", () => {
    expect(
      computeAmountStep({ value: "100.00", selectionStart: 2, direction: 1 }).value,
    ).toBe("101.00");
    expect(
      computeAmountStep({ value: "100.00", selectionStart: 2, direction: 1, shiftKey: true }).value,
    ).toBe("110.00");
    expect(
      computeAmountStep({ value: "100.00", selectionStart: 2, direction: 1, ctrlKey: true }).value,
    ).toBe("200.00");

    expect(
      computeAmountStep({ value: "100.00", selectionStart: 5, direction: 1 }).value,
    ).toBe("100.01");
    expect(
      computeAmountStep({ value: "100.00", selectionStart: 5, direction: 1, shiftKey: true }).value,
    ).toBe("100.10");
    expect(
      computeAmountStep({ value: "100.00", selectionStart: 5, direction: 1, ctrlKey: true }).value,
    ).toBe("101.00");
  });

  it("preserves caret zone across digit carryovers and comma decimal separator", () => {
    const decCarry = computeAmountStep({
      value: "9.99",
      selectionStart: 4,
      direction: 1,
    });
    expect(decCarry.value).toBe("10.00");
    expect(decCarry.zone).toBe("decimal");
    expect(decCarry.caretPos).toBe(5);

    const unitCarry = computeAmountStep({
      value: "99.50",
      selectionStart: 2,
      direction: 1,
    });
    expect(unitCarry.value).toBe("100.50");
    expect(unitCarry.zone).toBe("unit");
    expect(unitCarry.caretPos).toBe(3);

    const comma = computeAmountStep({
      value: "12,34",
      selectionStart: 4,
      direction: -1,
    });
    expect(comma.value).toBe("12,33");
  });

  it("clamps to zero unless allowNegative is enabled", () => {
    expect(
      computeAmountStep({ value: "0.50", selectionStart: 1, direction: -1, allowNegative: false }),
    ).toMatchObject({ value: "0.00", minor: 0 });

    expect(
      computeAmountStep({ value: "0.50", selectionStart: 1, direction: -1, allowNegative: true }),
    ).toMatchObject({ value: "-0.50", minor: -50 });
  });
});
