import { useEffect, useRef, useState } from "react";
import { CircleCheck, PauseCircle, PiggyBank, Trash2, X } from "lucide-react";
import { FIRST_SAVINGS_ID, hasAccountChoice } from "../accounts.ts";
import type {
  Account,
  Category,
  EntryKind,
  EntrySchedule,
  SavingsDirection,
  Template,
} from "../types.ts";
import { categoryType, typeToEntryKind } from "../categoryTypes.ts";
import { minorToInput, readAmountField } from "../format.ts";
import { CategoryIcon, resolveCategoryColor } from "../icons.tsx";
import {
  baseCashflowKind,
  entryKindToggleLabel,
  isTransferKind,
  toEntryKind,
} from "../savingsHelpers.ts";
import { isTemplateValid } from "../templateHelpers.ts";
import type { TemplateModalDraftSnapshot } from "../modalRecovery.ts";
import { AccountPicker, type AccountChoice } from "./AccountPicker.tsx";
import { AmountInput } from "./AmountInput.tsx";
import { OptionToggle } from "./OptionToggle.tsx";

interface Props {
  open: boolean;
  mode: "create" | "edit";
  initialTemplate: Partial<Template> | null;
  currency: string;
  wholeUnitsOnly?: boolean;
  categories: Category[];
  accounts: readonly Account[];
  savingsDirection?: SavingsDirection;
  recoveredDraft?: TemplateModalDraftSnapshot | null;
  onDraftChange?: (draft: TemplateModalDraftSnapshot) => void;
  onClose: () => void;
  onSave: (tpl: Template) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

export function TemplateEditorModal({
  open,
  mode,
  initialTemplate,
  currency,
  wholeUnitsOnly = false,
  categories,
  accounts,
  savingsDirection,
  recoveredDraft = null,
  onDraftChange,
  onClose,
  onSave,
  onDelete,
}: Props) {
  const activeCategories = categories.filter((c) => !c.archived);

  const initialRawKind: EntryKind = initialTemplate?.kind ?? "expense";
  const [label, setLabel] = useState(
    recoveredDraft?.label ?? initialTemplate?.label ?? "",
  );
  const [baseKind, setBaseKind] = useState<"expense" | "income">(
    recoveredDraft?.baseKind ?? baseCashflowKind(initialRawKind),
  );
  const [isSavings, setIsSavings] = useState<boolean>(
    recoveredDraft?.isSavings ?? isTransferKind(initialRawKind),
  );
  const kind: EntryKind = toEntryKind(baseKind, isSavings);
  const [schedule, setSchedule] = useState<EntrySchedule>(
    recoveredDraft?.schedule ?? initialTemplate?.schedule ?? "one_time",
  );
  const [name, setName] = useState(
    recoveredDraft?.name ?? initialTemplate?.name ?? "",
  );
  const [subtitle, setSubtitle] = useState(
    recoveredDraft?.subtitle ?? initialTemplate?.subtitle ?? "",
  );
  const [amount, setAmount] = useState(
    recoveredDraft !== null
      ? recoveredDraft.amount
      : initialTemplate?.amountMinor !== undefined &&
          initialTemplate?.amountMinor !== null &&
          initialTemplate.amountMinor > 0
        ? minorToInput(initialTemplate.amountMinor, wholeUnitsOnly)
        : "",
  );
  const [categoryId, setCategoryId] = useState(
    recoveredDraft !== null
      ? recoveredDraft.isSavings
        ? "savings"
        : recoveredDraft.categoryId === "" ||
            activeCategories.some((c) => c.id === recoveredDraft.categoryId)
          ? recoveredDraft.categoryId
          : ""
      : isTransferKind(initialRawKind)
        ? "savings"
        : (initialTemplate?.categoryId ?? ""),
  );
  const lastNonSavingsCatRef = useRef<string>(
    recoveredDraft !== null
      ? !recoveredDraft.isSavings && recoveredDraft.categoryId !== "savings"
        ? recoveredDraft.categoryId
        : ""
      : !isTransferKind(initialRawKind) && initialTemplate?.categoryId !== "savings"
        ? (initialTemplate?.categoryId ?? "")
        : "",
  );
  const [frequencyMonths, setFrequencyMonths] = useState(
    recoveredDraft !== null
      ? recoveredDraft.frequencyMonths
      : initialTemplate?.frequencyMonths
        ? String(initialTemplate.frequencyMonths)
        : "",
  );
  const [totalMonths, setTotalMonths] = useState(
    recoveredDraft !== null
      ? recoveredDraft.totalMonths
      : initialTemplate?.totalMonths
        ? String(initialTemplate.totalMonths)
        : "",
  );
  const [account, setAccount] = useState<AccountChoice>(() => {
    const source = recoveredDraft ?? initialTemplate;
    return {
      accountId: source?.accountId ?? null,
      transferAccountId: source?.transferAccountId ?? FIRST_SAVINGS_ID,
    };
  });
  const hasChoice = hasAccountChoice(accounts);
  const [startPaused, setStartPaused] = useState<boolean>(
    recoveredDraft?.startPaused ?? Boolean(initialTemplate?.startPaused),
  );
  const [requireConfirmation, setRequireConfirmation] = useState<boolean>(
    recoveredDraft?.requireConfirmation ?? Boolean(initialTemplate?.requireConfirmation),
  );
  // Until the type is chosen by hand, a new template's follows its category.
  const [typeLockedByUser, setTypeLockedByUser] = useState(
    mode === "edit" || recoveredDraft !== null,
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !onDraftChange) return;
    onDraftChange({
      label,
      baseKind,
      isSavings,
      schedule,
      name,
      subtitle,
      amount,
      categoryId,
      frequencyMonths,
      totalMonths,
      startPaused,
      requireConfirmation,
      ...account,
    });
  }, [
    open,
    onDraftChange,
    label,
    baseKind,
    isSavings,
    schedule,
    name,
    subtitle,
    amount,
    categoryId,
    frequencyMonths,
    totalMonths,
    startPaused,
    requireConfirmation,
    account,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedAmount = amount.trim();
    const evalRes = readAmountField(trimmedAmount, initialTemplate?.amountMinor, wholeUnitsOnly);
    if (trimmedAmount && !evalRes.ok) {
      setError(
        evalRes.error === "Division by zero"
          ? "Cannot divide by zero."
          : "Enter a valid amount expression or leave blank.",
      );
      return;
    }
    const amountMinor =
      trimmedAmount && evalRes.ok && evalRes.minor !== null && evalRes.minor > 0
        ? evalRes.minor
        : null;
    if (trimmedAmount && evalRes.ok && evalRes.minor !== null && evalRes.minor < 0) {
      setError("Amount must be greater than zero or left blank.");
      return;
    }

    const parsedFreq = frequencyMonths.trim() ? Number(frequencyMonths) : null;
    if (schedule === "recurring" && parsedFreq !== null && (!Number.isFinite(parsedFreq) || parsedFreq < 1)) {
      setError("Enter a frequency of at least 1 month or leave blank.");
      return;
    }
    const parsedTotal = totalMonths.trim() ? Number(totalMonths) : null;
    if (schedule === "instalment" && parsedTotal !== null && (!Number.isFinite(parsedTotal) || parsedTotal < 2)) {
      setError("Enter at least 2 instalments or leave blank.");
      return;
    }

    const draft: Template = {
      id: mode === "edit" ? (initialTemplate?.id ?? "") : "",
      label: label.trim() || null,
      kind,
      schedule,
      name: name.trim(),
      subtitle: subtitle.trim() || null,
      categoryId: isSavings ? "savings" : categoryId,
      amountMinor,
      frequencyMonths:
        schedule === "recurring" && parsedFreq !== null
          ? Math.min(24, Math.floor(parsedFreq))
          : null,
      totalMonths:
        schedule === "instalment" && parsedTotal !== null
          ? Math.min(60, Math.floor(parsedTotal))
          : null,
      startPaused,
      requireConfirmation: requireConfirmation && !isSavings,
      accountId: account.accountId,
      transferAccountId: isSavings ? account.transferAccountId : null,
      updatedAt: 0,
    };

    if (!isTemplateValid(draft)) {
      setError("Set at least one field (label, title, amount, category, or schedule) to save.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "var(--kg-scrim)" }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-[480px] flex-col overflow-hidden rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--kg-border)] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--kg-text-1)]">
              {mode === "edit" ? "Edit Template" : "New Template"}
            </h2>
            <p className="text-xs text-[var(--kg-text-3)]">
              Leave any field blank to fill it when you use the template.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-tooltip="Close"
            aria-label="Close"
            className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col text-xs">
          <div className="kg-scroll min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {/* Template Label */}
          <div className="space-y-1.5">
            <label htmlFor="tpl-label" className="block font-medium text-[var(--kg-text-2)]">
              Template Label{" "}
              <span className="font-normal text-[var(--kg-text-3)]">(Optional)</span>
            </label>
            <input
              id="tpl-label"
              type="text"
              autoFocus
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. PayPal 4x (shown in lists; falls back to Title)"
              className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
            />
          </div>

          {/* Kind & Schedule */}
          <div className="space-y-1.5">
            <span className="block font-medium text-[var(--kg-text-2)]">Type</span>
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-1">
              {(["expense", "income"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={baseKind === k}
                  onClick={() => {
                    setBaseKind(k);
                    setTypeLockedByUser(true);
                  }}
                  className={`kg-focus h-8 cursor-pointer rounded-md font-medium ${
                    baseKind === k
                      ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                      : "text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                  }`}
                >
                  {entryKindToggleLabel(k, isSavings)}
                </button>
              ))}
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2 text-xs hover:border-[var(--kg-accent)]">
              <input
                type="checkbox"
                checked={isSavings}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setTypeLockedByUser(true);
                  setIsSavings(checked);
                  if (checked) {
                    if (categoryId && categoryId !== "savings") {
                      lastNonSavingsCatRef.current = categoryId;
                    }
                    setCategoryId("savings");
                  } else {
                    setCategoryId(lastNonSavingsCatRef.current);
                  }
                }}
                className="shrink-0"
              />
              <PiggyBank
                size={14}
                className="shrink-0"
                style={{ color: isSavings ? "var(--kg-sig-text)" : "var(--kg-text-3)" }}
              />
              <span className="font-medium text-[var(--kg-text-1)]">
                {hasChoice
                  ? "Transfer Between Accounts"
                  : baseKind === "expense"
                    ? "Transfer into Savings"
                    : "Draw from Savings"}
              </span>
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="block font-medium text-[var(--kg-text-2)]">Schedule</span>
            <div className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-1">
              {(
                [
                  { id: "one_time", label: "One-Time" },
                  { id: "recurring", label: "Recurring" },
                  { id: "instalment", label: "Instalment" },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={schedule === s.id}
                  onClick={() => setSchedule(s.id)}
                  className={`kg-focus h-8 cursor-pointer rounded-md font-medium ${
                    schedule === s.id
                      ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                      : "text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Title & Subtitle */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="tpl-title" className="block font-medium text-[var(--kg-text-2)]">
                Title <span className="font-normal text-[var(--kg-text-3)]">(Optional)</span>
              </label>
              <input
                id="tpl-title"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Lidl, Google One…"
                className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="tpl-subtitle" className="block font-medium text-[var(--kg-text-2)]">
                Subtitle <span className="font-normal text-[var(--kg-text-3)]">(Optional)</span>
              </label>
              <input
                id="tpl-subtitle"
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="e.g. Pro, Weekly Run…"
                className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
              />
            </div>
          </div>

          {/* Amount & Conditional Schedule Count */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="tpl-amount" className="block font-medium text-[var(--kg-text-2)]">
                Amount ({currency}){" "}
                <span className="font-normal text-[var(--kg-text-3)]">(Optional)</span>
              </label>
              <AmountInput
                id="tpl-amount"
                value={amount}
                onChange={setAmount}
                currency={currency}
                allowNegative={false}
                wholeUnitsOnly={wholeUnitsOnly}
                placeholder={wholeUnitsOnly ? "Blank or 0" : "Blank or 0.00"}
                className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
              />
            </div>

            {schedule === "instalment" && (
              <div className="space-y-1.5">
                <label
                  htmlFor="tpl-editor-instalments"
                  className="block font-medium text-[var(--kg-text-2)]"
                >
                  Default Instalments{" "}
                  <span className="font-normal text-[var(--kg-text-3)]">(Optional)</span>
                </label>
                <input
                  id="tpl-editor-instalments"
                  type="number"
                  min={2}
                  max={60}
                  value={totalMonths}
                  onChange={(e) => setTotalMonths(e.target.value)}
                  placeholder="e.g. 4"
                  className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
                />
              </div>
            )}

            {schedule === "recurring" && (
              <div className="space-y-1.5">
                <label
                  htmlFor="tpl-editor-freq"
                  className="block font-medium text-[var(--kg-text-2)]"
                >
                  Every N Months{" "}
                  <span className="font-normal text-[var(--kg-text-3)]">(Optional)</span>
                </label>
                <input
                  id="tpl-editor-freq"
                  type="number"
                  min={1}
                  max={24}
                  value={frequencyMonths}
                  onChange={(e) => setFrequencyMonths(e.target.value)}
                  placeholder="e.g. 1"
                  className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
                />
              </div>
            )}
          </div>

          {/* Optional Category Picker (hidden for Savings transfers) */}
          {!isSavings && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--kg-text-2)]">
                Category <span className="font-normal text-[var(--kg-text-3)]">(Optional)</span>
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[var(--kg-text-3)]">
                  {categoryId
                    ? (categories.find((c) => c.id === categoryId)?.name ?? "Custom")
                    : "No Preset"}
                </span>
                {categoryId && (
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryId("");
                      lastNonSavingsCatRef.current = "";
                    }}
                    className="kg-focus cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
              {activeCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  data-tooltip={cat.name}
                  aria-label={cat.name}
                  aria-pressed={categoryId === cat.id}
                  onClick={() => {
                    const nextCat = categoryId === cat.id ? "" : cat.id;
                    const nextKind =
                      nextCat && !typeLockedByUser
                        ? typeToEntryKind(categoryType(cat), savingsDirection)
                        : kind;
                    setBaseKind(baseCashflowKind(nextKind));
                    setIsSavings(isTransferKind(nextKind));
                    setCategoryId(nextCat);
                    if (!isTransferKind(nextKind)) lastNonSavingsCatRef.current = nextCat;
                  }}
                  className={`kg-focus flex h-10 cursor-pointer items-center justify-center rounded-lg border ${
                    categoryId === cat.id
                      ? "border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                      : "border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                  }`}
                >
                  <CategoryIcon name={cat.icon} color={resolveCategoryColor(cat)} size={16} />
                </button>
              ))}
            </div>
          </div>
          )}

          {hasChoice && (
            <AccountPicker
              accounts={accounts}
              kind={kind}
              value={account}
              onChange={setAccount}
              allowMain
            />
          )}

          {!isSavings && (
            <OptionToggle
              checked={requireConfirmation}
              onChange={setRequireConfirmation}
              icon={<CircleCheck size={14} />}
              title="Require Manual Confirmation"
              description="Entries made from this template wait until you confirm them."
            />
          )}

          <OptionToggle
            checked={startPaused}
            onChange={setStartPaused}
            icon={<PauseCircle size={14} />}
            title="Start Paused"
            description="Pre-checks Start Paused whenever you apply this template."
          />

          </div>

          {/* Sticky Footer */}
          <div className="shrink-0 space-y-2 border-t border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-3">
          {error && (
            <p className="rounded-lg border border-[var(--kg-red-border)] bg-[var(--kg-red-soft)] px-3 py-2 text-xs text-[var(--kg-red)]">
              {error}
            </p>
          )}

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {mode === "edit" && initialTemplate?.id && onDelete && (
                confirmDelete ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await onDelete(initialTemplate.id as string);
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
                disabled={saving}
                className="kg-focus h-9 cursor-pointer rounded-lg bg-[var(--kg-sig-fill)] px-4 text-sm font-medium text-white hover:bg-[var(--kg-sig-fill-hover)] disabled:opacity-50"
              >
                {saving ? "Saving…" : mode === "edit" ? "Save Changes" : "Save Template"}
              </button>
            </div>
          </div>
          </div>
        </form>
      </div>
    </div>
  );
}
