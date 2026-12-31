import { useEffect, useRef, useState } from "react";
import { evaluateAmountExpression, formatEvaluatedAmount } from "../amountMath.ts";
import {
  computeAmountStep,
  detectCaretZone,
  findDecimalSeparatorIndex,
  type AmountZone,
} from "../amountStepper.ts";
import {
  AMOUNT_INPUT_TOOLTIP,
  evaluateTooltipPointerMove,
  isModifierOnlyKey,
  type PointerPoint,
} from "../amountTooltip.ts";
import { fmtMoney } from "../format.ts";
import { getActiveDecimals, minorToPlain } from "../moneyUnits.ts";

export interface AmountInputProps {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  currency?: string;
  placeholder?: string;
  ariaLabel?: string;
  allowNegative?: boolean;
  wholeUnitsOnly?: boolean;
  autoFocus?: boolean;
  /** Off where the value saves by itself, so scrolling past the field never changes it. */
  stepOnHover?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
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
 * - ArrowUp / ArrowDown (when focused) step Unit (±1) or the currency's smallest decimal (±0.01 for the euro)
 * - Mouse wheel steps both when focused (caret zone) AND when merely hovered (pointer zone)
 * - Shift multiplies ×10 (±10 / ±0.10); Ctrl/Cmd multiplies ×100 (±100 / ±1.00)
 */
export function AmountInput({
  id,
  value,
  onChange,
  currency = "EUR",
  placeholder,
  ariaLabel,
  allowNegative = false,
  wholeUnitsOnly = false,
  autoFocus = false,
  stepOnHover = true,
  inputRef: externalRef,
  className = "",
}: AmountInputProps) {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const inputRef = externalRef ?? internalRef;
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const allowNegativeRef = useRef(allowNegative);
  const [tooltipSuppressed, setTooltipSuppressed] = useState(false);
  const tooltipSuppressedRef = useRef(false);
  const tooltipAnchorRef = useRef<PointerPoint | null>(null);

  const suppressTooltip = (el: HTMLInputElement, nextAnchor?: PointerPoint | null) => {
    if (el.hasAttribute("data-tooltip")) {
      // Clear any open tooltip or pending hover timer before focusin bubbles to document.
      el.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
      el.removeAttribute("data-tooltip");
    }
    tooltipSuppressedRef.current = true;
    if (nextAnchor !== undefined) {
      tooltipAnchorRef.current = nextAnchor;
    }
    setTooltipSuppressed(true);
  };

  const restoreTooltip = (el: HTMLInputElement, triggerHover: boolean) => {
    tooltipSuppressedRef.current = false;
    tooltipAnchorRef.current = null;
    setTooltipSuppressed(false);
    el.setAttribute("data-tooltip", AMOUNT_INPUT_TOOLTIP);
    if (triggerHover) {
      el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    }
  };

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
    if (autoFocus && inputRef.current) {
      const el = inputRef.current;
      el.focus();
      const sep = findDecimalSeparatorIndex(el.value);
      const pos = sep === -1 ? el.value.length : sep;
      el.setSelectionRange(pos, pos);
    }
  }, [autoFocus, inputRef]);

  // Attach non-passive wheel listener so scrolling over the input steps the amount
  // whether focused or just hovered, without scrolling the parent modal/page.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;

    const handleWheel = (event: WheelEvent) => {
      const focused = document.activeElement === el;
      if (event.deltaY === 0 || (!focused && !stepOnHover)) return;
      event.preventDefault();
      event.stopPropagation();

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
  }, [inputRef, stepOnHover]);

  const mathEval = evaluateAmountExpression(value);

  const resolveExpressionIfValid = () => {
    const res = evaluateAmountExpression(valueRef.current);
    if (
      res.isExpression &&
      res.ok &&
      res.minor !== null &&
      (allowNegativeRef.current || res.minor >= 0)
    ) {
      const formatted = formatEvaluatedAmount(res.minor, valueRef.current);
      valueRef.current = formatted;
      onChangeRef.current(formatted);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isModifierOnlyKey(event.key)) {
      suppressTooltip(event.currentTarget, null);
    }
    if (event.key === "=") {
      event.preventDefault();
      resolveExpressionIfValid();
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
    });

    valueRef.current = res.value;
    onChange(res.value);
    window.requestAnimationFrame(() => {
      if (document.activeElement === el) {
        el.setSelectionRange(res.caretPos, res.caretPos);
      }
    });
  };

  const isInvalidNegative =
    mathEval.isExpression && mathEval.ok && mathEval.minor !== null && !allowNegative && mathEval.minor < 0;

  return (
    <span className={className.includes("w-full") ? "flex w-full flex-col" : "inline-flex flex-col"}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={ariaLabel}
        value={value}
        placeholder={placeholder ?? minorToPlain(0, wholeUnitsOnly ? 0 : getActiveDecimals())}
        onChange={(e) => onChange(e.target.value)}
        onPointerDown={(e) => suppressTooltip(e.currentTarget, { x: e.clientX, y: e.clientY })}
        onFocus={(e) => {
          if (tooltipSuppressedRef.current) {
            suppressTooltip(e.currentTarget);
          } else {
            suppressTooltip(e.currentTarget, null);
          }
        }}
        onPointerMove={(e) => {
          const decision = evaluateTooltipPointerMove(
            tooltipSuppressedRef.current,
            e.pointerType,
            tooltipAnchorRef.current,
            { x: e.clientX, y: e.clientY },
          );
          tooltipAnchorRef.current = decision.nextAnchor;
          if (decision.shouldRestore) {
            restoreTooltip(e.currentTarget, true);
          }
        }}
        onPointerLeave={(e) => {
          if (tooltipSuppressedRef.current) {
            restoreTooltip(e.currentTarget, false);
          }
        }}
        onBlur={(e) => {
          resolveExpressionIfValid();
          if (tooltipSuppressedRef.current) {
            restoreTooltip(e.currentTarget, false);
          }
        }}
        onKeyDown={handleKeyDown}
        data-tooltip={tooltipSuppressed ? undefined : AMOUNT_INPUT_TOOLTIP}
        className={className}
      />
      {mathEval.isExpression && (
        <span
          aria-live="polite"
          className={`mt-1 text-right text-[11px] tabular-nums ${
            isInvalidNegative || mathEval.error === "Division by zero"
              ? "text-[var(--kg-red)]"
              : mathEval.ok
              ? "text-[var(--kg-sig-text)]"
              : "text-[var(--kg-text-3)]"
          }`}
        >
          {mathEval.ok && mathEval.minor !== null
            ? isInvalidNegative
              ? "Must be ≥ 0"
              : `= ${fmtMoney(mathEval.minor, currency, false)}`
            : mathEval.error === "Division by zero"
            ? "Invalid (÷ 0)"
            : "…"}
        </span>
      )}
    </span>
  );
}
