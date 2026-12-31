/** Every stored amount counts thousandths of its currency's unit, whatever the currency: 12.50 € is 12500. */
export const MINOR_PER_UNIT = 1000;

/** ISO 4217 currencies without decimals. The core has the same lists in `money.rs`, and a test compares them. */
export const NO_DECIMAL_CODES: readonly string[] =
  "BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF".split(" ");
/** ISO 4217 currencies with three decimals. */
export const THREE_DECIMAL_CODES: readonly string[] = "BHD IQD JOD KWD LYD OMR TND".split(" ");

/** How many decimals a currency uses. */
export function currencyDecimals(currency: string): number {
  const code = currency.trim().toUpperCase();
  if (NO_DECIMAL_CODES.includes(code)) return 0;
  return THREE_DECIMAL_CODES.includes(code) ? 3 : 2;
}

let activeDecimals = 2;

/** The budget has one currency, so typed amounts read its decimals from here. Set with the money format. */
export function setActiveDecimals(decimals: number): void {
  activeDecimals = decimals;
}

export function getActiveDecimals(): number {
  return activeDecimals;
}

/** The smallest stored step an amount with `decimals` decimals can make. */
export function minorPerStep(decimals: number): number {
  return MINOR_PER_UNIT / 10 ** decimals;
}

/** Rounds a typed number to what its currency can hold. */
export function unitsToMinor(units: number, decimals: number): number {
  const steps = Math.round(Math.abs(units) * 10 ** decimals + 1e-9);
  const minor = steps * minorPerStep(decimals);
  return units < 0 && minor > 0 ? -minor : minor;
}

/** "1234.50": plain digits rounded to `decimals`, without a sign for zero. */
export function minorToPlain(minor: number, decimals: number): string {
  const steps = Math.round(Math.abs(minor) / minorPerStep(decimals));
  const digits = String(steps).padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const plain = decimals === 0 ? whole : `${whole}.${digits.slice(-decimals)}`;
  return minor < 0 && steps > 0 ? `-${plain}` : plain;
}
