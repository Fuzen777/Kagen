import { describe, expect, it } from "vitest";
import {
  balanceTone,
  exactMoneyTooltip,
  fmtMoney,
  inputToMinor,
  minorToInput,
  resolveCurrencySymbol,
} from "./format.ts";

describe("format helpers", () => {
  it("converts decimal inputs and arithmetic expressions to integer minor units", () => {
    expect(inputToMinor("12.34")).toBe(1234);
    expect(inputToMinor("12,50")).toBe(1250);
    expect(inputToMinor("7.73+3.95")).toBe(1168);
    expect(inputToMinor("(10+5)*2")).toBe(3000);
    expect(inputToMinor("")).toBe(0);
    expect(minorToInput(9500)).toBe("95.00");
    expect(minorToInput(1200, true)).toBe("12");
    expect(minorToInput(0, true)).toBe("0");
    expect(minorToInput(-1200, true)).toBe("-12");
    expect(minorToInput(1249, true)).toBe("12.49");
    expect(minorToInput(-1249, true)).toBe("-12.49");
  });

  it("rounds displayed amounts to nearest whole unit when wholeUnitsOnly is enabled", () => {
    expect(fmtMoney(1249, "EUR", true)).toBe("€12");
    expect(fmtMoney(1250, "EUR", true)).toBe("€13");
    expect(fmtMoney(-1249, "EUR", true)).toBe("-€12");
    expect(fmtMoney(-20, "EUR", true)).toBe("€0");
    expect(exactMoneyTooltip(1249, "EUR", false)).toBeUndefined();
    expect(exactMoneyTooltip(1200, "EUR", true)).toBeUndefined();
    expect(exactMoneyTooltip(1249, "EUR", true)).toBe("Exact: €12.49");
  });

  it("supports all 6 currency symbol placements and 3 number separator styles", () => {
    expect(resolveCurrencySymbol("EUR")).toBe("€");
    expect(resolveCurrencySymbol("USD")).toBe("$");

    expect(fmtMoney(123456, "EUR", false, { currencyFormat: "symbol_space_before" })).toBe(
      "€\u00A01,234.56",
    );
    expect(fmtMoney(123456, "EUR", false, { currencyFormat: "symbol_narrow_space_before" })).toBe(
      "€\u202F1,234.56",
    );
    expect(fmtMoney(123456, "EUR", false, { currencyFormat: "symbol_before" })).toBe("€1,234.56");
    expect(fmtMoney(123456, "EUR", false, { currencyFormat: "symbol_after" })).toBe("1,234.56€");
    expect(fmtMoney(123456, "EUR", false, { currencyFormat: "symbol_narrow_space_after" })).toBe(
      "1,234.56\u202F€",
    );
    expect(fmtMoney(123456, "EUR", false, { currencyFormat: "symbol_space_after" })).toBe(
      "1,234.56\u00A0€",
    );

    expect(
      fmtMoney(123456, "EUR", false, {
        currencyFormat: "symbol_space_after",
        numberFormat: "space_comma",
      }),
    ).toBe("1\u202F234,56\u00A0€");
    expect(
      fmtMoney(-123456, "EUR", false, {
        currencyFormat: "symbol_narrow_space_after",
        numberFormat: "space_comma",
      }),
    ).toBe("-1\u202F234,56\u202F€");
    expect(
      fmtMoney(-123456, "EUR", false, {
        currencyFormat: "symbol_after",
        numberFormat: "dot_comma",
      }),
    ).toBe("-1.234,56€");

    expect(
      exactMoneyTooltip(1249, "EUR", true, {
        currencyFormat: "symbol_narrow_space_after",
        numberFormat: "space_comma",
      }),
    ).toBe("Exact: 12,49\u202F€");
  });

  it("classifies balance zones against allowed overdraft", () => {
    expect(balanceTone(500, -15000).label).toBe("Healthy");
    expect(balanceTone(-5000, -15000).label).toBe("Allowed Overdraft");
    expect(balanceTone(-20000, -15000).label).toBe("Over Limit");
  });
});
