import { useState } from "react";
import { Button, ToggleSwitch } from "@fuzen/ui/react";
import { Dialog } from "./Dialog.tsx";
import { minorToInput, readAmountField } from "../format.ts";
import type { Account } from "../types.ts";
import { useHasChanges } from "../useHasChanges.ts";
import { AmountInput } from "./AmountInput.tsx";
import { RadioCard } from "./RadioCard.tsx";

export interface AccountForm {
  account: Account;
  isMain: boolean;
  /** What a new account has now. */
  balanceMinor: number;
}

interface Props {
  open?: boolean;
  /** Null to add one. */
  account: Account | null;
  isMain: boolean;
  overdraftMinor: number;
  currency: string;
  onSave: (form: AccountForm) => Promise<void>;
  onClose: () => void;
}

/** Adds an account, or changes one. What it is, everyday or savings, is only chosen once. */
export function AccountDialog({
  open = true,
  account,
  isMain,
  overdraftMinor,
  currency,
  onSave,
  onClose,
}: Props) {
  const [name, setName] = useState(account?.name ?? "");
  const [kind, setKind] = useState<Account["kind"]>(account?.kind ?? "everyday");
  const [included, setIncluded] = useState(account?.included ?? true);
  const [main, setMain] = useState(isMain);
  const [balance, setBalance] = useState("");
  const [overdraft, setOverdraft] = useState(minorToInput(overdraftMinor));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isEveryday = kind === "everyday";
  const hasChanges = useHasChanges({ name, kind, included, main, balance, overdraft });

  const save = async () => {
    const typedBalance = readAmountField(balance, null);
    const typedOverdraft = readAmountField(overdraft, overdraftMinor);
    if (!name.trim()) {
      setError("Enter a name for this account.");
      return;
    }
    if ((balance.trim() && !typedBalance.ok) || (overdraft.trim() && !typedOverdraft.ok)) {
      setError("Enter a valid amount.");
      return;
    }
    setSaving(true);
    try {
      await onSave({
        account: {
          id: account?.id ?? "",
          name: name.trim(),
          kind,
          included,
          overdraftMinor: isEveryday ? Math.abs(typedOverdraft.minor ?? 0) : 0,
          sortOrder: account?.sortOrder ?? 0,
          archived: account?.archived ?? false,
          updatedAt: 0,
        },
        isMain: main && isEveryday,
        balanceMinor: typedBalance.minor ?? 0,
      });
    } catch (err) {
      setError(String(err));
      setSaving(false);
    }
  };

  const field =
    "h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]";

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={account ? "Edit Account" : "Add Account"}
      hasChanges={hasChanges}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {account ? "Save Changes" : "Add Account"}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4 text-xs"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor="account-name" className="block font-medium text-[var(--kg-text-2)]">
            Name
          </label>
          <input
            id="account-name"
            type="text"
            autoComplete="off"
            value={name}
            onChange={(event) => {
              setError(null);
              setName(event.target.value);
            }}
            placeholder={isEveryday ? "e.g. Joint, Cash…" : "e.g. Holiday, Emergency…"}
            className={field}
          />
        </div>

        {!account && (
          <div className="space-y-2">
            <RadioCard
              name="account-kind"
              title="Everyday"
              description="For spending. It counts in Safe to Spend."
              isSelected={isEveryday}
              onSelect={() => {
                setKind("everyday");
                setIncluded(true);
              }}
            />
            <RadioCard
              name="account-kind"
              title="Savings"
              description="Has its own growth curve and history, and stays out of Safe to Spend."
              isSelected={!isEveryday}
              onSelect={() => {
                setKind("savings");
                setIncluded(false);
              }}
            />
          </div>
        )}

        {(!account || isEveryday) && (
          <div className="grid grid-cols-2 gap-3">
            {!account && (
              <div className="space-y-1.5">
                <label
                  htmlFor="account-balance"
                  className="block font-medium text-[var(--kg-text-2)]"
                >
                  Balance Now ({currency})
                </label>
                <AmountInput
                  id="account-balance"
                  value={balance}
                  onChange={setBalance}
                  currency={currency}
                  allowNegative={isEveryday}
                  className={`${field} tabular-nums`}
                />
              </div>
            )}
            {isEveryday && (
              <div className="space-y-1.5">
                <label
                  htmlFor="account-overdraft"
                  className="block font-medium text-[var(--kg-text-2)]"
                >
                  Allowed Overdraft
                </label>
                <AmountInput
                  id="account-overdraft"
                  value={overdraft}
                  onChange={setOverdraft}
                  currency={currency}
                  className={`${field} tabular-nums`}
                />
              </div>
            )}
          </div>
        )}

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[var(--kg-text-1)]">Count in Safe to Spend</span>
            <ToggleSwitch
              checked={included}
              onChange={setIncluded}
              ariaLabel="Count in Safe to Spend"
            />
          </div>
          {isEveryday && !isMain && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[var(--kg-text-1)]">Main Account for New Entries</span>
              <ToggleSwitch
                checked={main}
                onChange={setMain}
                ariaLabel="Main Account for New Entries"
              />
            </div>
          )}
        </div>
        {error && (
          <p role="alert" className="text-[var(--kg-red)]">
            {error}
          </p>
        )}
        {/* Enter saves from any field. */}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
