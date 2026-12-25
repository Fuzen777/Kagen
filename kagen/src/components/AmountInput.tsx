import { useEffect, useRef } from "react";
import {
  computeAmountStep,
  detectCaretZone,
  findDecimalSeparatorIndex,
  type AmountZone,
} from "../amountStepper.ts";

export interface AmountInputProps {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  allowNegative?: boolean;
  wholeUnitsOnly?: boolean;
  autoFocus?: boolean;
  className?: string;
}

/** Measures whether pointer X sits past the decimal separator inside an unfocused input. */
function detectHoverZone(input: HTMLInputElement, clientX: number): AmountZone {
  const sepIdx = findDecimalSeparatorIndex(input.value);
  if (sepIdx === -1) return "unit";

  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return "unit";
    const style = window.getComputedStyle(input);
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const rect = input.getBoundingClientRect();
    const padLeft = parseFloat(style.paddingLeft) || 0;
    const borderLeft = parseFloat(style.borderLeftWidth) || 0;
    const prefixWidth = ctx.measureText(input.value.slice(0, sepIdx + 1)).width;
    const sepScreenX = rect.left + borderLeft + padLeft + prefixWidth - input.scrollLeft;
    return clientX > sepScreenX ? "decimal" : "unit";
  } catch {
    return "unit";
  }
}

/**
 * Caret- and hover-aware decimal amount input:
 * - ArrowUp / ArrowDown (when focused) step Unit (±1) or Decimal (±0.01)
 * - Mouse wheel steps both when focused (caret zone) AND when merely hovered (pointer zone)
 * - Shift multiplies ×10 (±10 / ±0.10); Ctrl/Cmd multiplies ×100 (±100 / ±1.00)
 */
export function AmountInput({
  id,
  value,
  onChange,
  placeholder,
  ariaLabel,
  allowNegative = false,
  wholeUnitsOnly = false,
  autoFocus = false,
  className = "",
}: AmountInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const allowNegativeRef = useRef(allowNegative);
  const wholeUnitsOnlyRef = useRef(wholeUnitsOnly);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    allowNegativeRef.current = allowNegative;
  }, [allowNegative]);
  useEffect(() => {
    wholeUnitsOnlyRef.current = wholeUnitsOnly;
  }, [wholeUnitsOnly]);

  useEffect(() => {
    if (autoFocus && inputRef.current) {
      const el = inputRef.current;
      el.focus();
      const sep = findDecimalSeparatorIndex(el.value);
      const pos = sep === -1 ? el.value.length : sep;
      el.setSelectionRange(pos, pos);
    }
  }, [autoFocus]);

  // Attach non-passive wheel listener so scrolling over the input steps the amount
  // whether focused or just hovered, without scrolling the parent modal/page.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;

    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      event.preventDefault();
      event.stopPropagation();

      const focused = document.activeElement === el;
      const direction: 1 | -1 = event.deltaY < 0 ? 1 : -1;
      const zoneOverride = focused ? undefined : detectHoverZone(el, event.clientX);

      const res = computeAmountStep({
        value: valueRef.current,
        selectionStart: focused ? el.selectionStart : null,
        zoneOverride,
        direction,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey || event.metaKey,
        allowNegative: allowNegativeRef.current,
        wholeUnitsOnly: wholeUnitsOnlyRef.current,
      });

      valueRef.current = res.value;
      onChangeRef.current(res.value);

      if (focused) {
        window.requestAnimationFrame(() => {
          if (document.activeElement === el) {
            el.setSelectionRange(res.caretPos, res.caretPos);
          }
        });
      }
    };

    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", handleWheel);
    };
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (wholeUnitsOnly && (event.key === "." || event.key === ",")) {
      event.preventDefault();
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();

    const el = event.currentTarget;
    const direction: 1 | -1 = event.key === "ArrowUp" ? 1 : -1;
    const zone = detectCaretZone(el.value, el.selectionStart);
    const res = computeAmountStep({
      value: el.value,
      selectionStart: el.selectionStart,
      zoneOverride: zone,
      direction,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey || event.metaKey,
      allowNegative,
      wholeUnitsOnly,
    });

    valueRef.current = res.value;
    onChange(res.value);
    window.requestAnimationFrame(() => {
      if (document.activeElement === el) {
        el.setSelectionRange(res.caretPos, res.caretPos);
      }
    });
  };

  return (
    <input
      ref={inputRef}
      id={id}
      type="text"
      inputMode={wholeUnitsOnly ? "numeric" : "decimal"}
      autoComplete="off"
      aria-label={ariaLabel}
      value={value}
      placeholder={placeholder ?? (wholeUnitsOnly ? "0" : "0.00")}
      onChange={(e) =>
        onChange(wholeUnitsOnly ? e.target.value.replace(/[.,]/g, "") : e.target.value)
      }
      onKeyDown={handleKeyDown}
      data-tooltip="Scroll or Up/Down to step · Shift ×10 · Ctrl ×100"
      className={className}
    />
  );
}
