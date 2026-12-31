import { evaluateAmountExpression, type MathEvalResult } from "./amountMath.ts";
import {
  MINOR_PER_UNIT,
  currencyDecimals,
  getActiveDecimals,
  minorToPlain,
  setActiveDecimals,
} from "./moneyUnits.ts";
import type { CurrencyFormat, NumberFormat } from "./types.ts";

export interface MoneyFormatOptions {
  currencyFormat?: CurrencyFormat;
  numberFormat?: NumberFormat;
}

export const CURRENCY_FORMAT_OPTIONS: readonly {
  id: CurrencyFormat;
  label: (symbol: string) => string;
  tooltip: string;
}[] = [
  { id: "symbol_space_before", label: (s) => `${s}\u00A01`, tooltip: "Space Before (NBSP)" },
  {
    id: "symbol_narrow_space_before",
    label: (s) => `${s}\u202F1`,
    tooltip: "Narrow Space Before (French Thin NBSP)",
  },
  { id: "symbol_before", label: (s) => `${s}1`, tooltip: "No Space Before" },
  { id: "symbol_after", label: (s) => `1${s}`, tooltip: "No Space After" },
  {
    id: "symbol_narrow_space_after",
    label: (s) => `1\u202F${s}`,
    tooltip: "Narrow Space After (French Thin NBSP)",
  },
  { id: "symbol_space_after", label: (s) => `1\u00A0${s}`, tooltip: "Space After (NBSP)" },
];

export const NUMBER_FORMAT_OPTIONS: readonly {
  id: NumberFormat;
  label: string;
  tooltip: string;
}[] = [
  { id: "comma_dot", label: "1,234.56", tooltip: "Comma Thousands, Dot Decimal" },
  {
    id: "space_comma",
    label: "1\u202F234,56",
    tooltip: "Narrow NBSP Thousands, Comma Decimal",
  },
  { id: "dot_comma", label: "1.234,56", tooltip: "Dot Thousands, Comma Decimal" },
];

const symbolCache = new Map<string, string>();
let activeMoneyFormat: MoneyFormatOptions = {
  currencyFormat: "symbol_before",
  numberFormat: "comma_dot",
};

export function setActiveMoneyFormat(options: MoneyFormatOptions & { currency: string }): void {
  setActiveDecimals(currencyDecimals(options.currency));
  activeMoneyFormat = {
    currencyFormat: options.currencyFormat ?? "symbol_before",
    numberFormat: options.numberFormat ?? "comma_dot",
  };
}

export function resolveCurrencySymbol(currency = "EUR"): string {
  const code = currency.trim().toUpperCase() || "EUR";
  const cached = symbolCache.get(code);
  if (cached) return cached;
  let symbol = code;
  try {
    const parts = new Intl.NumberFormat("en-IE", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);
    const found = parts.find((p) => p.type === "currency")?.value;
    if (found) symbol = found;
  } catch {
    symbol = code;
  }
  symbolCache.set(code, symbol);
  return symbol;
}

function groupThousands(digits: string, sep: string): string {
  if (digits.length <= 3) return digits;
  let out = "";
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) {
      out += sep;
    }
    out += digits[i];
  }
  return out;
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function fmtMoney(
  minor: number,
  currency = "EUR",
  wholeUnitsOnly = false,
  options?: MoneyFormatOptions,
): string {
  const currencyFormat: CurrencyFormat =
    options?.currencyFormat ?? activeMoneyFormat.currencyFormat ?? "symbol_before";
  const numberFormat: NumberFormat =
    options?.numberFormat ?? activeMoneyFormat.numberFormat ?? "comma_dot";
  const thousandsSep =
    numberFormat === "space_comma" ? "\u202F" : numberFormat === "dot_comma" ? "." : ",";
  const decimalSep = numberFormat === "comma_dot" ? "." : ",";

  const plain = minorToPlain(minor, wholeUnitsOnly ? 0 : currencyDecimals(currency));
  const isNegative = plain.startsWith("-");
  const [intPart, fracPart] = plain.replace("-", "").split(".");
  const grouped = groupThousands(intPart, thousandsSep);
  const numStr = fracPart === undefined ? grouped : `${grouped}${decimalSep}${fracPart}`;

  const symbol = resolveCurrencySymbol(currency);
  let formatted: string;
  switch (currencyFormat) {
    case "symbol_space_before":
      formatted = `${symbol}\u00A0${numStr}`;
      break;
    case "symbol_narrow_space_before":
      formatted = `${symbol}\u202F${numStr}`;
      break;
    case "symbol_after":
      formatted = `${numStr}${symbol}`;
      break;
    case "symbol_narrow_space_after":
      formatted = `${numStr}\u202F${symbol}`;
      break;
    case "symbol_space_after":
      formatted = `${numStr}\u00A0${symbol}`;
      break;
    case "symbol_before":
    default:
      formatted = `${symbol}${numStr}`;
      break;
  }

  return isNegative ? `-${formatted}` : formatted;
}

export function exactMoneyTooltip(
  minor: number,
  currency = "EUR",
  wholeUnitsOnly = false,
  options?: MoneyFormatOptions,
): string | undefined {
  if (!wholeUnitsOnly || minor % MINOR_PER_UNIT === 0 || currencyDecimals(currency) === 0) {
    return undefined;
  }
  return `Exact: ${fmtMoney(minor, currency, false, options)}`;
}

/** What an amount field starts with, in the decimals of the budget's currency. */
export function minorToInput(minor: number, wholeUnitsOnly = false): string {
  const isWhole = minor % MINOR_PER_UNIT === 0;
  return minorToPlain(minor, wholeUnitsOnly && isWhole ? 0 : getActiveDecimals());
}

/**
 * Reads an amount field. Text left as the field was filled in keeps the stored amount, with the decimals the currency
 * doesn't show, so saving another change to the entry never rounds it.
 */
export function readAmountField(
  raw: string,
  filledMinor: number | null | undefined,
  wholeUnitsOnly = false,
): MathEvalResult {
  const typed = evaluateAmountExpression(raw);
  const untouched =
    filledMinor !== null &&
    filledMinor !== undefined &&
    raw.trim() === minorToInput(filledMinor, wholeUnitsOnly);
  return typed.ok && untouched ? { ...typed, minor: filledMinor } : typed;
}

export function inputToMinor(raw: string): number {
  const res = evaluateAmountExpression(raw);
  return res.ok && res.minor !== null ? res.minor : 0;
}

export interface BalanceTone {
  label: string;
  textClass: string;
  bgColor: string;
  color: string;
}

export function balanceTone(minor: number, overdraftLimitMinor: number): BalanceTone {
  if (minor >= 0) {
    return {
      label: "Healthy",
      textClass: "text-[var(--kg-green)]",
      bgColor: "var(--kg-green-soft)",
      color: "var(--kg-green)",
    };
  }
  if (minor >= overdraftLimitMinor) {
    return {
      label: "Allowed Overdraft",
      textClass: "text-[var(--kg-amber)]",
      bgColor: "var(--kg-amber-soft)",
      color: "var(--kg-amber)",
    };
  }
  return {
    label: "Over Limit",
    textClass: "text-[var(--kg-red)]",
    bgColor: "var(--kg-red-soft)",
    color: "var(--kg-red)",
  };
}
