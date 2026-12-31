import { filterComboBoxOptions } from "@fuzen/ui/core";
import { describe, expect, it } from "vitest";
import { CURRENCY_CODES, currencyOptions } from "./currencies.ts";

const find = (query: string) =>
  filterComboBoxOptions(currencyOptions("EUR"), query, true).map((option) => option.value);

describe("currency suggestions", () => {
  it("finds a currency by its code, symbol or name", () => {
    for (const query of ["EUR", "eur", "€", "euro"]) expect(find(query)[0]).toBe("EUR");
    expect(find("yen")).toEqual(["JPY"]);
    expect(find("£")[0]).toBe("GBP");
  });

  it("puts the US dollar first among the dollars", () => {
    const dollars = find("$");
    expect(dollars[0]).toBe("USD");
    expect(dollars.length).toBeGreaterThan(5);
  });

  it("offers nothing for a code that doesn't exist", () => {
    expect(find("ABC")).toEqual([]);
  });

  it("lists each currency once, common ones first and the rest in order", () => {
    expect(new Set(CURRENCY_CODES).size).toBe(CURRENCY_CODES.length);
    expect(CURRENCY_CODES[0]).toBe("EUR");
    const rest = CURRENCY_CODES.slice(12);
    expect(rest).toEqual([...rest].sort());
  });

  it("knows a name for every currency in use", () => {
    const supported = new Set(Intl.supportedValuesOf("currency"));
    expect(CURRENCY_CODES.filter((code) => !supported.has(code))).toEqual([]);
    expect(currencyOptions("EUR").filter((option) => !option.description)).toEqual([]);
  });

  it("keeps a saved code that isn't in the list", () => {
    const options = currencyOptions("DEM");
    expect(options[0].value).toBe("DEM");
    expect(options).toHaveLength(CURRENCY_CODES.length + 1);
    expect(currencyOptions("XYZ")[0]).toEqual({ value: "XYZ", label: "XYZ", description: undefined });
  });
});
