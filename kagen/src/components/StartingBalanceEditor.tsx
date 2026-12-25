import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { evaluateAmountExpression } from "../amountMath.ts";
import { exactMoneyTooltip, fmtMoney, minorToInput } from "../format.ts";
import { AmountInput } from "./AmountInput.tsx";

interface Props {
  suggestedMinor: number;
  currentMinor: number;
  overridden: boolean;
  currency: string;
  wholeUnitsOnly?: boolean;
  onSave: (minor: number) => void;
  onResetAuto: () => void;
  onCancel: () => void;
}

export function StartingBalanceEditor({
  suggestedMinor,
  currentMinor,
  overridden,
  currency,
  wholeUnitsOnly = false,
  onSave,
  onResetAuto,
  onCancel,
}: Props) {
  const [draft, setDraft] = useState(minorToInput(currentMinor, wholeUnitsOnly));
  const evalRes = evaluateAmountExpression(draft, { wholeUnitsOnly });
  const isInvalidDraft = draft.trim().length > 0 && !evalRes.ok;
  const parsedMinor = evalRes.ok && evalRes.minor !== null ? evalRes.minor : 0;
  const deltaMinor = parsedMinor - suggestedMinor;

  const deltaLabel = isInvalidDraft
    ? "Invalid expression"
    : deltaMinor === 0
    ? "Matches Carried Over"
    : `${deltaMinor > 0 ? "+" : "−"}${fmtMoney(Math.abs(deltaMinor), currency, wholeUnitsOnly)} adjustment`;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (isInvalidDraft) return;
        onSave(parsedMinor);
      }}
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="flex items-center gap-2 text-[var(--kg-text-2)]">
          <span>Starting Balance ({currency})</span>
          <AmountInput
            value={draft}
            onChange={setDraft}
            currency={currency}
            ariaLabel={`Starting Balance (${currency})`}
            allowNegative={true}
            wholeUnitsOnly={wholeUnitsOnly}
            autoFocus={true}
            className="h-8 w-28 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-xs tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
          />
        </label>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
          <span className="text-[var(--kg-text-3)]">
            Carried over{" "}
            <span
              className="text-[var(--kg-text-2)]"
              data-tooltip={exactMoneyTooltip(suggestedMinor, currency, wholeUnitsOnly)}
            >
              {fmtMoney(suggestedMinor, currency, wholeUnitsOnly)}
            </span>
          </span>
          <span className="text-[var(--kg-text-3)]">·</span>
          <span
            className={
              isInvalidDraft
                ? "font-medium text-[var(--kg-red)]"
                : deltaMinor === 0
                ? "text-[var(--kg-text-3)]"
                : "font-medium text-[var(--kg-amber)]"
            }
            data-tooltip={
              !isInvalidDraft && deltaMinor !== 0
                ? exactMoneyTooltip(deltaMinor, currency, wholeUnitsOnly)
                : undefined
            }
          >
            {deltaLabel}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {overridden && (
          <button
            type="button"
            onClick={onResetAuto}
            className="kg-focus inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 font-medium text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
          >
            <RotateCcw size={12} />
            <span>Reset to Auto</span>
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="kg-focus h-8 cursor-pointer rounded-md px-2.5 font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isInvalidDraft}
          className="kg-focus h-8 cursor-pointer rounded-md bg-[var(--kg-sig-fill)] px-3 font-medium text-white hover:bg-[var(--kg-sig-fill-hover)] disabled:opacity-50"
        >
          Save Balance
        </button>
      </div>
    </form>
  );
}
