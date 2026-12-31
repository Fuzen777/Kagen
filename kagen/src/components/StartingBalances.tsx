import { useState } from "react";
import { accountName, everydayAccounts } from "../accounts.ts";
import { exactMoneyTooltip, fmtMoney } from "../format.ts";
import type { PeriodSummary } from "../types.ts";
import { StartingBalanceEditor } from "./StartingBalanceEditor.tsx";

interface Props {
  summary: PeriodSummary;
  currency: string;
  wholeUnitsOnly?: boolean;
  onSave: (minor: number, accountId: string) => void;
  onReset: (accountId: string) => void;
  onClose: () => void;
}

/** Sets what each everyday account had when the period started. With one account, it is only that one's field. */
export function StartingBalances({
  summary,
  currency,
  wholeUnitsOnly = false,
  onSave,
  onReset,
  onClose,
}: Props) {
  const everyday = new Set(everydayAccounts().map((account) => account.id));
  const views = summary.accounts.filter((view) => everyday.has(view.accountId));
  const [openId, setOpenId] = useState<string | null>(null);
  const isSingle = views.length === 1;

  const editor = (view: PeriodSummary["accounts"][number]) => (
    <StartingBalanceEditor
      key={`${summary.periodId}-${view.accountId}-${view.startingBalanceMinor}`}
      suggestedMinor={view.suggestedStartingBalanceMinor}
      currentMinor={view.startingBalanceMinor}
      overridden={view.startingBalanceOverridden}
      currency={currency}
      wholeUnitsOnly={wholeUnitsOnly}
      onSave={(minor) => {
        onSave(minor, view.accountId);
        if (isSingle) onClose();
        else setOpenId(null);
      }}
      onResetAuto={() => {
        onReset(view.accountId);
        if (isSingle) onClose();
        else setOpenId(null);
      }}
      onCancel={isSingle ? onClose : () => setOpenId(null)}
    />
  );

  if (isSingle) return editor(views[0]);
  return (
    <div className="space-y-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium text-[var(--kg-text-2)]">Starting Balances</span>
        <button
          type="button"
          onClick={onClose}
          className="kg-focus h-7 cursor-pointer rounded-md px-2 font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
        >
          Done
        </button>
      </div>
      {views.map((view) =>
        openId === view.accountId ? (
          <div key={view.accountId} className="space-y-1">
            <span className="block text-[var(--kg-text-2)]">{accountName(view.accountId)}</span>
            {editor(view)}
          </div>
        ) : (
          <button
            key={view.accountId}
            type="button"
            onClick={() => setOpenId(view.accountId)}
            className="kg-focus flex h-9 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 text-left hover:bg-[var(--kg-control)]"
          >
            <span className="truncate text-[var(--kg-text-1)]">{accountName(view.accountId)}</span>
            <span
              className={`shrink-0 font-medium tabular-nums ${
                view.startingBalanceOverridden
                  ? "text-[var(--kg-amber)]"
                  : "text-[var(--kg-text-1)]"
              }`}
              data-tooltip={exactMoneyTooltip(view.startingBalanceMinor, currency, wholeUnitsOnly)}
            >
              {fmtMoney(view.startingBalanceMinor, currency, wholeUnitsOnly)}
            </span>
          </button>
        ),
      )}
    </div>
  );
}
