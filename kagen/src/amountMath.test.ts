import { describe, expect, it } from "vitest";
import { evaluateAmountExpression, formatEvaluatedAmount } from "./amountMath.ts";

describe("evaluateAmountExpression", () => {
  it("evaluates addition, subtraction, multiplication, division, and parentheses", () => {
    expect(evaluateAmountExpression("7.73+3.95")).toMatchObject({
      isExpression: true,
      ok: true,
      minor: 11680,
    });
    expect(evaluateAmountExpression("7,73+3,95")).toMatchObject({
      isExpression: true,
      ok: true,
      minor: 11680,
    });
    expect(evaluateAmountExpression("(12.50+4.20)*2")).toMatchObject({
      isExpression: true,
      ok: true,
      minor: 33400,
    });
    expect(evaluateAmountExpression("100/4")).toMatchObject({
      isExpression: true,
      ok: true,
      minor: 25000,
    });
    expect(evaluateAmountExpression("20×3-5÷2")).toMatchObject({
      isExpression: true,
      ok: true,
      minor: 57500,
    });
  });

  it("treats plain negative numbers as non-expressions", () => {
    expect(evaluateAmountExpression("-150.00")).toMatchObject({
      isExpression: false,
      ok: true,
      minor: -150000,
    });
    expect(evaluateAmountExpression("42.50")).toMatchObject({
      isExpression: false,
      ok: true,
      minor: 42500,
    });
    expect(evaluateAmountExpression("")).toEqual({
      isExpression: false,
      ok: false,
      value: null,
      minor: null,
    });
  });

  it("rounds to whole units when wholeUnitsOnly is enabled", () => {
    expect(evaluateAmountExpression("25/2", { wholeUnitsOnly: true })).toMatchObject({
      isExpression: true,
      ok: true,
      minor: 13000,
    });
  });

  it("rejects division by zero and malformed/incomplete expressions", () => {
    expect(evaluateAmountExpression("10/0")).toMatchObject({
      isExpression: true,
      ok: false,
      error: "Division by zero",
    });
    expect(evaluateAmountExpression("7+")).toMatchObject({ isExpression: true, ok: false });
    expect(evaluateAmountExpression("(5+2")).toMatchObject({ isExpression: true, ok: false });
    expect(evaluateAmountExpression("abc")).toMatchObject({ isExpression: false, ok: false });
  });
});

describe("formatEvaluatedAmount", () => {
  it("preserves whole numbers and comma decimals cleanly", () => {
    expect(formatEvaluatedAmount(11680, "7.73+3.95")).toBe("11.68");
    expect(formatEvaluatedAmount(11680, "7,73+3,95")).toBe("11,68");
    expect(formatEvaluatedAmount(25000, "100/4")).toBe("25");
    expect(formatEvaluatedAmount(25000, "100.00/4")).toBe("25.00");
    expect(formatEvaluatedAmount(13000, "25/2", true)).toBe("13");
  });
});
