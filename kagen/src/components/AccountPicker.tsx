import { Select } from "@fuzen/ui/react";
import { ArrowLeftRight } from "lucide-react";
import { transferSides } from "../accounts.ts";
import type { Account, EntryKind } from "../types.ts";

/** Stands for "no account chosen", which a template keeps as the main account of the day it is used. */
const MAIN = "";

export interface AccountChoice {
  accountId: string | null;
  transferAccountId: string;
}

interface Props {
  accounts: readonly Account[];
  kind: EntryKind;
  value: AccountChoice;
  onChange: (next: AccountChoice) => void;
  /** Offers the main account as a choice of its own, for templates. */
  allowMain?: boolean;
}

/** The account of an entry, or both sides of a transfer. */
export function AccountPicker({ accounts, kind, value, onChange, allowMain = false }: Props) {
  const isTransfer = kind === "transfer_out" || kind === "transfer_in";
  const own = value.accountId ?? MAIN;
  const other = value.transferAccountId;
  const sides = transferSides({ kind, accountId: own, transferAccountId: other });
  const options = (current: string) => [
    ...(allowMain ? [{ value: MAIN, label: "Main Account" }] : []),
    ...accounts
      .filter((account) => !account.archived || account.id === current)
      .map((account) => ({ value: account.id, label: account.name })),
  ];
  const setSides = (from: string, to: string) => {
    const [nextOwn, nextOther] = kind === "transfer_in" ? [to, from] : [from, to];
    onChange({ accountId: nextOwn === MAIN ? null : nextOwn, transferAccountId: nextOther });
  };
  /** Only the entry's own side can be the main account. */
  const sideOptions = (side: "from" | "to") => {
    const isOwn = (kind === "transfer_in") === (side === "to");
    return options(sides[side]).filter((option) => isOwn || option.value !== MAIN);
  };

  if (!isTransfer) {
    return (
      <div className="space-y-1.5">
        <span className="block font-medium text-[var(--kg-text-2)]">Account</span>
        <Select
          options={options(own)}
          value={own}
          onChange={(next) => onChange({ ...value, accountId: next === MAIN ? null : next })}
          ariaLabel="Account"
        />
      </div>
    );
  }
  return (
    <div className="flex items-end gap-2">
      <div className="min-w-0 flex-1 space-y-1.5">
        <span className="block font-medium text-[var(--kg-text-2)]">From</span>
        <Select
          options={sideOptions("from")}
          value={sides.from}
          onChange={(from) => setSides(from, from === sides.to ? sides.from : sides.to)}
          ariaLabel="From"
        />
      </div>
      <button
        type="button"
        data-tooltip="Swap"
        aria-label="Swap"
        disabled={own === MAIN}
        onClick={() => setSides(sides.to, sides.from)}
        className="kg-focus flex h-[30px] w-[30px] shrink-0 cursor-pointer items-center justify-center rounded-md bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)] disabled:cursor-default disabled:opacity-40"
      >
        <ArrowLeftRight size={14} />
      </button>
      <div className="min-w-0 flex-1 space-y-1.5">
        <span className="block font-medium text-[var(--kg-text-2)]">To</span>
        <Select
          options={sideOptions("to")}
          value={sides.to}
          onChange={(to) => setSides(to === sides.from ? sides.to : sides.from, to)}
          ariaLabel="To"
        />
      </div>
    </div>
  );
}
