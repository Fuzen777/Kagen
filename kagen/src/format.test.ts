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
    expect(inputToMinor("12.34")).toBe(12340);
    expect(inputToMinor("12,50")).toBe(12500);
    expect(inputToMinor("7.73+3.95")).toBe(11680);
    expect(inputToMinor("(10+5)*2")).toBe(30000);
    expect(inputToMinor("")).toBe(0);
    expect(minorToInput(95000)).toBe("95.00");
    expect(minorToInput(12000, true)).toBe("12");
    expect(minorToInput(0, true)).toBe("0");
    expect(minorToInput(-12000, true)).toBe("-12");
    expect(minorToInput(12490, true)).toBe("12.49");
    expect(minorToInput(-12490, true)).toBe("-12.49");
  });

  it("rounds displayed amounts to nearest whole unit when wholeUnitsOnly is enabled", () => {
    expect(fmtMoney(12490, "EUR", true)).toBe("€12");
    expect(fmtMoney(12500, "EUR", true)).toBe("€13");
    expect(fmtMoney(-12490, "EUR", true)).toBe("-€12");
    expect(fmtMoney(-200, "EUR", true)).toBe("€0");
    expect(exactMoneyTooltip(12490, "EUR", false)).toBeUndefined();
    expect(exactMoneyTooltip(12000, "EUR", true)).toBeUndefined();
    expect(exactMoneyTooltip(12490, "EUR", true)).toBe("Exact: €12.49");
  });

  it("supports all 6 currency symbol placements and 3 number separator styles", () => {
    expect(resolveCurrencySymbol("EUR")).toBe("€");
    expect(resolveCurrencySymbol("USD")).toBe("$");

    expect(fmtMoney(1234560, "EUR", false, { currencyFormat: "symbol_space_before" })).toBe(
      "€\u00A01,234.56",
    );
    expect(fmtMoney(1234560, "EUR", false, { currencyFormat: "symbol_narrow_space_before" })).toBe(
      "€\u202F1,234.56",
    );
    expect(fmtMoney(1234560, "EUR", false, { currencyFormat: "symbol_before" })).toBe("€1,234.56");
    expect(fmtMoney(1234560, "EUR", false, { currencyFormat: "symbol_after" })).toBe("1,234.56€");
    expect(fmtMoney(1234560, "EUR", false, { currencyFormat: "symbol_narrow_space_after" })).toBe(
      "1,234.56\u202F€",
    );
    expect(fmtMoney(1234560, "EUR", false, { currencyFormat: "symbol_space_after" })).toBe(
      "1,234.56\u00A0€",
    );

    expect(
      fmtMoney(1234560, "EUR", false, {
        currencyFormat: "symbol_space_after",
        numberFormat: "space_comma",
      }),
    ).toBe("1\u202F234,56\u00A0€");
    expect(
      fmtMoney(-1234560, "EUR", false, {
        currencyFormat: "symbol_narrow_space_after",
        numberFormat: "space_comma",
      }),
    ).toBe("-1\u202F234,56\u202F€");
    expect(
      fmtMoney(-1234560, "EUR", false, {
        currencyFormat: "symbol_after",
        numberFormat: "dot_comma",
      }),
    ).toBe("-1.234,56€");

    expect(
      exactMoneyTooltip(12490, "EUR", true, {
        currencyFormat: "symbol_narrow_space_after",
        numberFormat: "space_comma",
      }),
    ).toBe("Exact: 12,49\u202F€");
  });

  it("classifies balance zones against allowed overdraft", () => {
    expect(balanceTone(5000, -150000).label).toBe("Healthy");
    expect(balanceTone(-50000, -150000).label).toBe("Allowed Overdraft");
    expect(balanceTone(-200000, -150000).label).toBe("Over Limit");
  });
});
