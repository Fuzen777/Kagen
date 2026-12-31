import type { ComboBoxOption } from "@fuzen/ui";
import { resolveCurrencySymbol } from "./format.ts";

/** Listed first, so "$" offers the US dollar before the other dollars. */
const COMMON_CODES = ["EUR", "USD", "GBP", "JPY", "CHF", "CAD", "AUD", "CNY", "INR", "BRL", "KRW", "MXN"];

/** Every national currency in use, from ISO 4217. `Intl` also lists currencies that no longer exist. */
const ISO_4217_CODES =
  "AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY " +
  "COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR " +
  "ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK " +
  "MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF " +
  "SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU " +
  "UZS VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG";

export const CURRENCY_CODES: readonly string[] = [
  ...COMMON_CODES,
  ...ISO_4217_CODES.split(" ").filter((code) => !COMMON_CODES.includes(code)),
];

function currencyName(code: string): string {
  try {
    return new Intl.DisplayNames("en", { type: "currency" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * One suggestion per currency: the code, then its symbol and name, so typing any of the three finds it. A saved code
 * that isn't in the list stays there until another one is picked.
 */
export function currencyOptions(saved: string): ComboBoxOption[] {
  const codes = CURRENCY_CODES.includes(saved) ? CURRENCY_CODES : [saved, ...CURRENCY_CODES];
  return codes.map((code) => {
    const symbol = resolveCurrencySymbol(code);
    const name = currencyName(code);
    return {
      value: code,
      label: code,
      description: [symbol, name].filter((part) => part !== code).join(" · ") || undefined,
    };
  });
}
