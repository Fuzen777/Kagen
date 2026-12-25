export type AmountZone = "unit" | "decimal";

export interface AmountStepInput {
  value: string;
  selectionStart: number | null;
  zoneOverride?: AmountZone;
  direction: 1 | -1;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  allowNegative?: boolean;
  wholeUnitsOnly?: boolean;
}

export interface AmountStepResult {
  value: string;
  minor: number;
  deltaMinor: number;
  zone: AmountZone;
  caretPos: number;
}

export function findDecimalSeparatorIndex(value: string): number {
  return value.search(/[.,]/);
}

/**
 * Returns `"decimal"` when the caret sits strictly after `.` or `,`,
 * otherwise `"unit"`.
 */
export function detectCaretZone(value: string, selectionStart: number | null): AmountZone {
  const sepIdx = findDecimalSeparatorIndex(value);
  if (sepIdx === -1) return "unit";
  const pos = selectionStart ?? 0;
  return pos > sepIdx ? "decimal" : "unit";
}

function parseMinor(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, "").replace(",", ".");
  if (!cleaned || cleaned === "-" || cleaned === "+") return 0;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

/**
 * Computes the next formatted decimal string, integer minor-unit value, and
 * preserved caret index for a caret- or hover-aware money stepper event.
 */
export function computeAmountStep({
  value,
  selectionStart,
  zoneOverride,
  direction,
  shiftKey = false,
  ctrlKey = false,
  allowNegative = false,
  wholeUnitsOnly = false,
}: AmountStepInput): AmountStepResult {
  const sepIdxBefore = findDecimalSeparatorIndex(value);
  const hasDecimal = sepIdxBefore !== -1;

  if (wholeUnitsOnly || !hasDecimal) {
    const zone: AmountZone = "unit";
    const baseMinor = 100;
    const multiplier = ctrlKey ? 100 : shiftKey ? 10 : 1;
    const deltaMinor = direction * baseMinor * multiplier;
    const rawCurrentMinor = parseMinor(value);
    const currentMinor = wholeUnitsOnly ? Math.round(rawCurrentMinor / 100) * 100 : rawCurrentMinor;
    let nextMinor = currentMinor + deltaMinor;
    if (!allowNegative && nextMinor < 0) {
      nextMinor = 0;
    }

    const whole = Math.round(nextMinor / 100);
    const formatted = whole === 0 ? "0" : String(whole);
    const posBefore = selectionStart ?? value.length;
    const distFromEnd = Math.max(0, value.length - posBefore);
    const minPos = formatted.startsWith("-") ? 1 : 0;
    const caretPos = Math.max(minPos, formatted.length - distFromEnd);

    return {
      value: formatted,
      minor: nextMinor,
      deltaMinor: nextMinor - rawCurrentMinor,
      zone,
      caretPos,
    };
  }

  const zone = zoneOverride ?? detectCaretZone(value, selectionStart);
  const posBefore = selectionStart ?? sepIdxBefore;
  const offsetFromSep = posBefore - sepIdxBefore;

  const baseMinor = zone === "decimal" ? 1 : 100;
  const multiplier = ctrlKey ? 100 : shiftKey ? 10 : 1;
  const deltaMinor = direction * baseMinor * multiplier;
  const currentMinor = parseMinor(value);
  let nextMinor = currentMinor + deltaMinor;
  if (!allowNegative && nextMinor < 0) {
    nextMinor = 0;
  }

  const sepChar = value.includes(",") && !value.includes(".") ? "," : ".";
  const formatted = (nextMinor / 100).toFixed(2).replace(".", sepChar);
  const sepIdxAfter = findDecimalSeparatorIndex(formatted);

  let caretPos: number;
  if (zone === "decimal") {
    const desiredOffset = offsetFromSep > 0 ? offsetFromSep : 2;
    caretPos = Math.min(formatted.length, Math.max(sepIdxAfter + 1, sepIdxAfter + desiredOffset));
  } else {
    const distFromLeftOfSep =
      sepIdxBefore === -1 ? Math.max(0, value.length - posBefore) : Math.max(0, sepIdxBefore - posBefore);
    const minPos = formatted.startsWith("-") ? 1 : 0;
    caretPos = Math.max(minPos, sepIdxAfter - distFromLeftOfSep);
  }

  return {
    value: formatted,
    minor: nextMinor,
    deltaMinor: nextMinor - currentMinor,
    zone,
    caretPos,
  };
}
