import { useState } from "react";
import { Button } from "@fuzen/ui/react";
import { Dialog } from "./Dialog.tsx";
import { minorToInput, readAmountField, todayIso } from "../format.ts";
import { entryLabel } from "../notificationTargets.ts";
import { confirmLabel, lateLabel } from "../paymentHelpers.ts";
import { shortDate } from "../periodHelpers.ts";
import type { OccurrenceView } from "../types.ts";
import { AmountInput } from "./AmountInput.tsx";

export interface PaymentDateTarget {
  occ: OccurrenceView;
  /** Confirm it on a date, or put it off to one. */
  action: "confirm" | "late";
}

interface Props {
  open?: boolean;
  target: PaymentDateTarget;
  currency: string;
  onSave: (date: string, amountMinor: number | null) => Promise<void>;
  onClose: () => void;
}

/** Asks when a payment was made and how much it was, or when it is expected now. */
export function PaymentDateDialog({ open = true, target, currency, onSave, onClose }: Props) {
  const { occ, action } = target;
  const isConfirm = action === "confirm";
  const today = todayIso();
  const due = occ.dueDate ?? occ.date;
  const [date, setDate] = useState(isConfirm || occ.date < today ? today : occ.date);
  const [amount, setAmount] = useState(minorToInput(occ.amountMinor));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const label = isConfirm ? confirmLabel(occ.kind) : lateLabel(occ.kind);
  const isWrongDate = !date || (isConfirm && date > today);

  const save = async () => {
    const typed = readAmountField(amount, occ.amountMinor);
    if (isConfirm && (!typed.ok || !typed.minor || typed.minor <= 0)) {
      setError("Enter an amount greater than zero.");
      return;
    }
    setSaving(true);
    try {
      await onSave(date, isConfirm ? typed.minor : null);
    } catch (err) {
      setError(String(err));
      setSaving(false);
    }
  };

  const field =
    "h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]";
  const message = isWrongDate
    ? isConfirm
      ? "Pick today or an earlier date."
      : "Pick a date."
    : error;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={`${label}: ${entryLabel(occ)}`}
      subtitle={`Due ${shortDate(due)}`}
      autoFocus={false}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={isWrongDate} loading={saving} onClick={() => void save()}>
            {label}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        {!isConfirm && (
          <p className="text-[var(--kg-text-2)]">
            It waits until you confirm it, and becomes overdue once this date is over.
          </p>
        )}
        <div className={isConfirm ? "grid grid-cols-2 gap-3" : ""}>
          <div className="space-y-1.5">
            <label htmlFor="payment-date" className="block font-medium text-[var(--kg-text-2)]">
              {isConfirm ? "Date" : "Expected On"}
            </label>
            <input
              id="payment-date"
              type="date"
              value={date}
              max={isConfirm ? today : undefined}
              onChange={(event) => setDate(event.target.value)}
              className={field}
            />
          </div>
          {isConfirm && (
            <div className="space-y-1.5">
              <label
                htmlFor="payment-amount"
                className="block font-medium text-[var(--kg-text-2)]"
              >
                Amount ({currency})
              </label>
              <AmountInput
                id="payment-amount"
                value={amount}
                onChange={(next) => {
                  setError(null);
                  setAmount(next);
                }}
                currency={currency}
                className={field}
              />
            </div>
          )}
        </div>
        {message && (
          <p role="alert" className="text-[var(--kg-red)]">
            {message}
          </p>
        )}
      </div>
    </Dialog>
  );
}
