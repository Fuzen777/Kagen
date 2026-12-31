import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { exactMoneyTooltip, fmtMoney, minorToInput, readAmountField, todayIso } from "../format.ts";
import { computePriorSavingsBalanceForDate } from "../savingsHelpers.ts";
import { useHasChanges } from "../useHasChanges.ts";
import type { SavingsAdjustmentModalDraftSnapshot } from "../modalRecovery.ts";
import type {
  SavingsAdjustment,
  SavingsAdjustmentMode,
  SavingsSummaryView,
} from "../types.ts";
import { AmountInput } from "./AmountInput.tsx";
import { Dialog } from "./Dialog.tsx";

interface Props {
  open: boolean;
  currency: string;
  wholeUnitsOnly?: boolean;
  /** The savings account it is for, and its name when there are several. */
  accountId: string;
  accountLabel?: string | null;
  savings: SavingsSummaryView | null;
  editingAdjustment?: SavingsAdjustment | null;
  initialDate?: string | null;
  recoveredDraft?: SavingsAdjustmentModalDraftSnapshot | null;
  onDraftChange?: (draft: SavingsAdjustmentModalDraftSnapshot) => void;
  onClose: () => void;
  onSave: (adjustment: SavingsAdjustment) => Promise<void>;
  onDelete?: (adjustmentId: string) => Promise<void>;
}

export function SavingsAdjustmentModal({
  open,
  currency,
  wholeUnitsOnly = false,
  accountId,
  accountLabel = null,
  savings,
  editingAdjustment = null,
  initialDate = null,
  recoveredDraft = null,
  onDraftChange,
  onClose,
  onSave,
  onDelete,
}: Props) {
  const isEditing = editingAdjustment !== null;
  const [mode, setMode] = useState<SavingsAdjustmentMode>(
    recoveredDraft?.mode ?? editingAdjustment?.mode ?? "checkpoint",
  );
  const [date, setDate] = useState(
    recoveredDraft?.date ?? editingAdjustment?.date ?? initialDate ?? todayIso(),
  );
  const [amount, setAmount] = useState(
    recoveredDraft !== null
      ? recoveredDraft.amount
      : editingAdjustment
        ? minorToInput(editingAdjustment.amountMinor, wholeUnitsOnly)
        : "",
  );
  const [note, setNote] = useState(
    recoveredDraft?.note ?? editingAdjustment?.note ?? "",
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !onDraftChange) return;
    onDraftChange({ mode, date, amount, note, accountId });
  }, [open, onDraftChange, mode, date, amount, note, accountId]);

  const formId = useId();
  const amountRef = useRef<HTMLInputElement | null>(null);
  const hasChanges = useHasChanges({ mode, date, amount, note }, Boolean(recoveredDraft));

  const priorBalanceMinor = useMemo(
    () =>
      computePriorSavingsBalanceForDate(
        savings,
        date,
        mode,
        editingAdjustment?.id ?? null,
      ),
    [savings, date, mode, editingAdjustment?.id],
  );

  const evalRes = readAmountField(amount, editingAdjustment?.amountMinor, wholeUnitsOnly);
  const hasDraft = amount.trim().length > 0;
  const isValidExpr = hasDraft && evalRes.ok && evalRes.minor !== null;
  const parsedMinor = isValidExpr ? (evalRes.minor as number) : 0;

  const previewDeltaMinor =
    mode === "checkpoint" ? parsedMinor - priorBalanceMinor : parsedMinor;
  const previewAfterMinor =
    mode === "checkpoint" ? parsedMinor : priorBalanceMinor + parsedMinor;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date.trim()) {
      setError("Choose a date for this adjustment.");
      return;
    }
    if (!hasDraft || !evalRes.ok || evalRes.minor === null) {
      setError(
        evalRes.error === "Division by zero"
          ? "Cannot divide by zero."
          : "Enter a valid amount expression.",
      );
      return;
    }
    if (mode === "delta" && evalRes.minor === 0) {
      setError("Enter a non-zero delta amount.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        id: editingAdjustment?.id ?? "",
        accountId,
        date: date.trim(),
        mode,
        amountMinor: evalRes.minor,
        note: note.trim() || null,
        updatedAt: 0,
      });
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      hasChanges={hasChanges}
      className="kg-editor"
      initialFocusRef={amountRef}
      title={`${isEditing ? "Edit Savings Adjustment" : "Adjust Savings Balance"}${
        accountLabel ? ` · ${accountLabel}` : ""
      }`}
      subtitle="Does not affect checking Safe to Spend or Insights."
      footer={
        <div className="space-y-2 text-xs">
          {error && (
            <p className="rounded-lg border border-[var(--kg-red-border)] bg-[var(--kg-red-soft)] px-3 py-2 text-xs text-[var(--kg-red)]">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {isEditing && editingAdjustment && onDelete && (
                confirmDelete ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await onDelete(editingAdjustment.id);
                        onClose();
                      }}
                      className="kg-focus h-9 cursor-pointer rounded-lg bg-[var(--kg-red-soft)] px-3 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="kg-focus h-9 cursor-pointer rounded-lg px-2 text-[var(--kg-text-3)] hover:text-[var(--kg-text-1)]"
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-soft)]"
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>
                )
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="kg-focus h-9 cursor-pointer rounded-lg px-3.5 text-sm font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                form={formId}
                disabled={saving}
                className="kg-focus h-9 cursor-pointer rounded-lg bg-[var(--kg-sig-fill)] px-4 text-sm font-medium text-white hover:bg-[var(--kg-sig-fill-hover)] disabled:opacity-50"
              >
                {saving
                  ? "Saving…"
                  : isEditing
                    ? "Save Changes"
                    : "Save Adjustment"}
              </button>
            </div>
          </div>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Mode Toggle */}
          <div className="space-y-1.5">
            <span className="block font-medium text-[var(--kg-text-2)]">Adjustment Mode</span>
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-1">
              {(
                [
                  { id: "checkpoint", label: "Set Balance (Checkpoint)" },
                  { id: "delta", label: "± Delta" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={mode === opt.id}
                  onClick={() => setMode(opt.id)}
                  className={`kg-focus h-8 cursor-pointer rounded-md font-medium ${
                    mode === opt.id
                      ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                      : "text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[var(--kg-text-3)]">
              {mode === "checkpoint"
                ? "Pins the pool to this statement balance even if you backfill earlier transfers later."
                : "Adds or subtracts a fixed amount, such as bank interest or an untracked transfer."}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="sav-adj-date" className="block font-medium text-[var(--kg-text-2)]">
                Date
              </label>
              <input
                id="sav-adj-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="sav-adj-amount" className="block font-medium text-[var(--kg-text-2)]">
                {mode === "checkpoint"
                  ? `Target Balance (${currency})`
                  : `Delta Amount (${currency})`}
              </label>
              <AmountInput
                id="sav-adj-amount"
                inputRef={amountRef}
                value={amount}
                onChange={setAmount}
                currency={currency}
                allowNegative={true}
                wholeUnitsOnly={wholeUnitsOnly}
                autoFocus={true}
                placeholder={wholeUnitsOnly ? "0" : "0.00"}
                className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
              />
            </div>
          </div>

          {/* Live Preview */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs tabular-nums"
            style={{
              backgroundColor: "var(--kg-page)",
              borderColor:
                isValidExpr && previewDeltaMinor !== 0
                  ? "var(--kg-amber-border)"
                  : "var(--kg-border)",
            }}
          >
            <span className="text-[var(--kg-text-3)]">
              Prior on {date || "—"}:{" "}
              <span
                className="font-medium text-[var(--kg-text-2)]"
                data-tooltip={exactMoneyTooltip(priorBalanceMinor, currency, wholeUnitsOnly)}
              >
                {fmtMoney(priorBalanceMinor, currency, wholeUnitsOnly)}
              </span>
            </span>
            {isValidExpr ? (
              mode === "checkpoint" ? (
                <span className="font-medium text-[var(--kg-amber)]">
                  {previewDeltaMinor === 0
                    ? "Matches computed balance"
                    : `${previewDeltaMinor > 0 ? "+" : "−"}${fmtMoney(
                        Math.abs(previewDeltaMinor),
                        currency,
                        wholeUnitsOnly,
                      )} derived jump`}
                </span>
              ) : (
                <span className="font-medium text-[var(--kg-amber)]">
                  {fmtMoney(priorBalanceMinor, currency, wholeUnitsOnly)} →{" "}
                  {fmtMoney(previewAfterMinor, currency, wholeUnitsOnly)}
                </span>
              )
            ) : (
              <span className="text-[var(--kg-text-3)]">Enter an amount to preview</span>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="sav-adj-note" className="block font-medium text-[var(--kg-text-2)]">
              Note <span className="font-normal text-[var(--kg-text-3)]">(Optional)</span>
            </label>
            <input
              id="sav-adj-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Initial balance, annual interest, untracked months…"
              className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
            />
          </div>
      </form>
    </Dialog>
  );
}
