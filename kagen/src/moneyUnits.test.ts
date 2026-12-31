import coreMoney from "../core/src/money.rs?raw";
import { afterEach, describe, expect, it } from "vitest";
import { evaluateAmountExpression, formatEvaluatedAmount } from "./amountMath.ts";
import { computeAmountStep } from "./amountStepper.ts";
import { CURRENCY_CODES } from "./currencies.ts";
import { exactMoneyTooltip, fmtMoney, minorToInput, readAmountField } from "./format.ts";
import {
  NO_DECIMAL_CODES,
  THREE_DECIMAL_CODES,
  currencyDecimals,
  minorToPlain,
  setActiveDecimals,
  unitsToMinor,
} from "./moneyUnits.ts";

/** What the app does when the budget's currency changes. */
const use = (currency: string) => setActiveDecimals(currencyDecimals(currency));

afterEach(() => use("EUR"));

describe("decimals per currency", () => {
  it("follows ISO 4217, even where Intl shows fewer", () => {
    expect(["EUR", "JPY", "KWD", "HUF"].map(currencyDecimals)).toEqual([2, 0, 3, 2]);
    expect(currencyDecimals(" jpy ")).toBe(0);
  });

  it("has the same lists as the core", () => {
    const list = (name: string) =>
      [...(new RegExp(`${name}[^=]*= \\[([^\\]]*)\\]`).exec(coreMoney)?.[1] ?? "").matchAll(/"(\w{3})"/g)].map(
        (match) => match[1],
      );
    expect(list("NO_DECIMALS")).toEqual(NO_DECIMAL_CODES);
    expect(list("THREE_DECIMALS")).toEqual(THREE_DECIMAL_CODES);
  });

  it("only names currencies that can be picked", () => {
    const missing = [...NO_DECIMAL_CODES, ...THREE_DECIMAL_CODES].filter(
      (code) => !CURRENCY_CODES.includes(code),
    );
    expect(missing).toEqual([]);
  });
});

describe("amounts in each kind of currency", () => {
  it("shows yen without decimals and dinars with three", () => {
    expect(fmtMoney(1_234_000, "JPY")).toBe("¥1,234");
    expect(fmtMoney(1_234_567, "KWD", false, { currencyFormat: "symbol_space_after" })).toBe(
      "1,234.567\u00A0KWD",
    );
    expect(fmtMoney(-5, "KWD", false, { currencyFormat: "symbol_after" })).toBe("-0.005KWD");
  });

  it("rounds what is shown after switching, and loses nothing underneath", () => {
    const saved = 12_500;
    expect(fmtMoney(saved, "EUR")).toBe("€12.50");
    expect(fmtMoney(saved, "JPY")).toBe("¥13");
    expect(fmtMoney(1_005, "EUR")).toBe("€1.01");
    expect(fmtMoney(-400, "JPY")).toBe("¥0");
  });

  it("keeps rounding displayed amounts on top of it", () => {
    expect(fmtMoney(1_500, "KWD", true, { currencyFormat: "symbol_after" })).toBe("2KWD");
    expect(exactMoneyTooltip(1_234, "KWD", true, { currencyFormat: "symbol_after" })).toBe(
      "Exact: 1.234KWD",
    );
    expect(exactMoneyTooltip(12_500, "JPY", true)).toBeUndefined();
  });
});

describe("typing amounts in each kind of currency", () => {
  it("rounds what is typed to what the currency can hold", () => {
    const minor = (raw: string) => evaluateAmountExpression(raw).minor;
    use("JPY");
    expect([minor("1234"), minor("12.5"), minor("100/3")]).toEqual([1_234_000, 13_000, 33_000]);
    use("KWD");
    expect([minor("1.234"), minor("1,2345"), minor("10/3")]).toEqual([1_234, 1_235, 3_333]);
    use("EUR");
    expect([minor("1.005"), minor("-1.005"), minor("0.1+0.2")]).toEqual([1_010, -1_010, 300]);
  });

  it("fills fields and results with the right decimals", () => {
    use("JPY");
    expect(minorToInput(1_234_000)).toBe("1234");
    expect(formatEvaluatedAmount(33_000, "100.0/3")).toBe("33");
    use("KWD");
    expect(minorToInput(1_234)).toBe("1.234");
    expect(formatEvaluatedAmount(3_333, "10/3")).toBe("3.333");
  });

  it("steps by the smallest coin the currency has", () => {
    const step = (value: string, more = {}) =>
      computeAmountStep({ value, selectionStart: value.length, direction: 1, ...more }).value;
    use("KWD");
    expect([step("1.234"), step("1.234", { shiftKey: true }), step("1.234", { ctrlKey: true })]).toEqual([
      "1.235",
      "1.244",
      "1.334",
    ]);
    use("JPY");
    expect([step("100"), step("100.5")]).toEqual(["101", "102"]);
  });
});

describe("readAmountField", () => {
  it("keeps the hidden decimals of an amount that wasn't touched", () => {
    use("JPY");
    expect(minorToInput(12_500)).toBe("13");
    expect(readAmountField("13", 12_500).minor).toBe(12_500);
    expect(readAmountField("14", 12_500).minor).toBe(14_000);
    expect(readAmountField("13", null).minor).toBe(13_000);
  });

  it("still reports what can't be read", () => {
    expect(readAmountField("", 12_500).ok).toBe(false);
    expect(readAmountField("1/0", 12_500).error).toBe("Division by zero");
  });
});

describe("plain amounts", () => {
  it("round-trips every step", () => {
    for (const decimals of [0, 2, 3]) {
      for (const minor of [0, 7_000, 1_234_000, -99_000]) {
        expect(unitsToMinor(Number(minorToPlain(minor, decimals)), decimals)).toBe(minor);
      }
    }
    expect(Object.is(unitsToMinor(-0.0001, 2), 0)).toBe(true);
  });
});
