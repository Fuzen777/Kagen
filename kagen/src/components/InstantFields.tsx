import { useEffect, useRef, useState } from "react";
import { NumberStepper } from "@fuzen/ui/react";
import { evaluateAmountExpression } from "../amountMath.ts";
import { minorToInput } from "../format.ts";
import { AmountInput } from "./AmountInput.tsx";

/** Steps come fast while a button is held, so only the value they stop on is saved. */
const STEP_SAVE_DELAY_MS = 400;

interface InstantAmountProps {
  id?: string;
  savedMinor: number;
  onSave: (minor: number) => Promise<void>;
  currency: string;
  wholeUnitsOnly: boolean;
  className?: string;
}

/** An amount of zero or more that saves on Enter or when leaving the field. Anything invalid goes back to what was saved. */
export function InstantAmount({
  id,
  savedMinor,
  onSave,
  currency,
  wholeUnitsOnly,
  className,
}: InstantAmountProps) {
  const [draft, setDraft] = useState<string | null>(null);

  const commit = async () => {
    if (draft === null) return;
    const typed = evaluateAmountExpression(draft);
    if (draft.trim() && typed.ok && typed.minor !== null && typed.minor >= 0) {
      if (typed.minor !== savedMinor) await onSave(typed.minor);
    }
    setDraft(null);
  };

  return (
    <div
      onBlur={() => void commit()}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void commit();
        } else if (event.key === "Escape" && draft !== null) {
          event.preventDefault();
          setDraft(null);
        }
      }}
    >
      <AmountInput
        id={id}
        value={draft ?? minorToInput(savedMinor, wholeUnitsOnly)}
        onChange={setDraft}
        currency={currency}
        allowNegative={false}
        wholeUnitsOnly={wholeUnitsOnly}
        stepOnHover={false}
        className={className}
      />
    </div>
  );
}

interface InstantNumberProps {
  saved: number;
  onSave: (value: number) => Promise<void>;
  min: number;
  max: number;
  ariaLabel: string;
}

/** A number that saves by itself: typed on Enter or when leaving the field, stepped once the steps stop. */
export function InstantNumber({ saved, onSave, min, max, ariaLabel }: InstantNumberProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const pendingRef = useRef<{ value: number; timer: number } | null>(null);
  const onSaveRef = useRef(onSave);
  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  const flush = () => {
    const pending = pendingRef.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingRef.current = null;
    void onSaveRef.current(pending.value).then(() => {
      // A later step may already be waiting to be saved.
      if (!pendingRef.current) setDraft(null);
    });
  };

  // Leaving Settings right after a step still saves it.
  useEffect(() => {
    return () => {
      const pending = pendingRef.current;
      if (!pending) return;
      window.clearTimeout(pending.timer);
      pendingRef.current = null;
      void onSaveRef.current(pending.value);
    };
  }, []);

  return (
    <span onBlur={flush}>
      <NumberStepper
        value={draft ?? saved}
        min={min}
        max={max}
        ariaLabel={ariaLabel}
        onChange={(next) => {
          if (pendingRef.current) window.clearTimeout(pendingRef.current.timer);
          setDraft(next);
          pendingRef.current = {
            value: next,
            timer: window.setTimeout(flush, STEP_SAVE_DELAY_MS),
          };
        }}
      />
    </span>
  );
}
