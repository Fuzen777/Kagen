import { useState, type MouseEvent, type ReactNode } from "react";
import { useContextMenu, type ReactContextMenuEntry } from "@fuzen/ui/react";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  EllipsisVertical,
  List,
  Pencil,
  Plus,
  Star,
  Trash2,
  Wallet,
} from "lucide-react";
import { everydayAccounts, savingsAccounts } from "../accounts.ts";
import { exactMoneyTooltip, fmtMoney } from "../format.ts";
import { shortDate } from "../periodHelpers.ts";
import { useTouchContextMenu } from "../touchContextMenu.ts";
import type { Account, AccountPeriodView } from "../types.ts";

interface Props {
  accounts: readonly Account[];
  /** Every account over the period of today. */
  today: readonly AccountPeriodView[];
  periodEnd: string;
  mainAccountId: string;
  /** The savings account shown below. */
  openAccountId: string;
  /** Savings accounts that go below zero at some point. */
  dippingIds: ReadonlySet<string>;
  /** Accounts nothing would be lost with. */
  unusedIds: ReadonlySet<string>;
  currency: string;
  wholeUnitsOnly?: boolean;
  onOpenSavings: (id: string) => void;
  onShowEntries: (id: string) => void;
  onAdd: () => void;
  onEdit: (account: Account) => void;
  onChange: (account: Account) => void;
  onSetMain: (id: string) => void;
  onReorder: (ids: string[]) => void;
  onDelete: (account: Account) => void;
  /** The savings account that is open. */
  children: ReactNode;
}

function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--kg-text-2)]">
      {children}
    </span>
  );
}

/** Every account with what it holds today: everyday ones, then savings, with the savings account that is open below. */
export function AccountsView(props: Props) {
  const { accounts, today, mainAccountId, openAccountId, currency, wholeUnitsOnly = false } = props;
  const { openContextMenu } = useContextMenu();
  const { getTriggerProps } = useTouchContextMenu();
  const [showArchived, setShowArchived] = useState(false);
  const everyday = everydayAccounts(accounts);
  const savings = savingsAccounts(accounts);
  const archived = accounts.filter((account) => account.archived);

  const menuFor = (account: Account): ReactContextMenuEntry[] => {
    const group = account.kind === "everyday" ? everyday : savings;
    const place = group.findIndex((item) => item.id === account.id);
    const isMain = account.id === mainAccountId;
    const move = (by: 1 | -1) => {
      const ids = group.map((item) => item.id);
      ids.splice(place + by, 0, ...ids.splice(place, 1));
      const others = accounts.filter((item) => !ids.includes(item.id)).map((item) => item.id);
      props.onReorder(account.kind === "everyday" ? [...ids, ...others] : [...others, ...ids]);
    };
    const items: ReactContextMenuEntry[] = [
      {
        id: "edit",
        label: "Edit Account…",
        icon: <Pencil size={15} />,
        onSelect: () => props.onEdit(account),
      },
      {
        id: "entries",
        label: "Show Entries",
        icon: <List size={15} />,
        onSelect: () => props.onShowEntries(account.id),
      },
      { type: "separator", id: "sep-use" },
      {
        id: "include",
        label: account.included ? "Leave Out of Safe to Spend" : "Count in Safe to Spend",
        icon: <Wallet size={15} />,
        onSelect: () => props.onChange({ ...account, included: !account.included }),
      },
    ];
    if (account.kind === "everyday" && !isMain) {
      items.push({
        id: "main",
        label: "Set as Main Account",
        icon: <Star size={15} />,
        onSelect: () => props.onSetMain(account.id),
      });
    }
    if (place > 0) {
      items.push({
        id: "earlier",
        label: "Move Earlier",
        icon: <ArrowUp size={15} />,
        onSelect: () => move(-1),
      });
    }
    if (place < group.length - 1) {
      items.push({
        id: "later",
        label: "Move Later",
        icon: <ArrowDown size={15} />,
        onSelect: () => move(1),
      });
    }
    if (isMain || group.length === 1) return items;
    items.push({ type: "separator", id: "sep-remove" });
    if (props.unusedIds.has(account.id)) {
      items.push({
        id: "delete",
        label: "Delete Account",
        icon: <Trash2 size={15} />,
        danger: true,
        onSelect: () => props.onDelete(account),
      });
    } else {
      items.push({
        id: "archive",
        label: "Archive Account",
        icon: <Archive size={15} />,
        onSelect: () => props.onChange({ ...account, archived: true }),
      });
    }
    return items;
  };

  const openMenu = (event: MouseEvent<HTMLButtonElement>, account: Account) => {
    const box = event.currentTarget.getBoundingClientRect();
    // The button is at the right of its card, so the menu opens to its left.
    openContextMenu({ x: Math.max(8, box.right - 250), y: box.bottom + 4 }, menuFor(account), {
      ariaLabel: account.name,
    });
  };

  const card = (account: Account) => {
    const view = today.find((item) => item.accountId === account.id);
    const amount = view?.asOfTodayMinor ?? 0;
    const planned = view?.endingBalanceMinor ?? 0;
    const isSavings = account.kind === "savings";
    const isOpen = isSavings && account.id === openAccountId;
    const isLow = isSavings
      ? props.dippingIds.has(account.id)
      : Math.min(amount, planned) < -(view?.overdraftLimitMinor ?? 0);
    return (
      <div key={account.id} className="relative min-w-0">
        <button
          type="button"
          data-account-id={account.id}
          aria-pressed={isSavings ? isOpen : undefined}
          {...getTriggerProps({
            onTap: () =>
              isSavings ? props.onOpenSavings(account.id) : props.onShowEntries(account.id),
            getItems: () => menuFor(account),
          })}
          className={`kg-focus kg-long-press-target w-full cursor-pointer space-y-1 rounded-xl border p-3.5 pr-11 text-left ${
            isSavings
              ? `border-[var(--kg-sig-fill)] bg-[var(--kg-sig-soft)] hover:brightness-110 ${
                  isOpen ? "ring-2 ring-[var(--kg-sig-fill)]" : ""
                }`
              : "border-[var(--kg-border)] bg-[var(--kg-surface)] hover:border-[var(--kg-accent)] hover:bg-[var(--kg-control)]"
          }`}
          style={isLow ? { borderColor: "var(--kg-red-border)" } : undefined}
        >
          <span className="flex flex-wrap items-center gap-1.5 text-xs">
            <span
              className={`truncate font-medium ${
                isSavings ? "text-[var(--kg-sig-text)]" : "text-[var(--kg-text-2)]"
              }`}
            >
              {account.name}
            </span>
            {everyday.length > 1 && account.id === mainAccountId && <Tag>Main</Tag>}
            {!isSavings && !account.included && <Tag>Not in Safe to Spend</Tag>}
            {isSavings && account.included && <Tag>In Safe to Spend</Tag>}
          </span>
          <span
            className="block text-xl font-semibold tabular-nums"
            style={{ color: isLow && amount < 0 ? "var(--kg-red)" : "var(--kg-text-1)" }}
            data-tooltip={exactMoneyTooltip(amount, currency, wholeUnitsOnly)}
          >
            {fmtMoney(amount, currency, wholeUnitsOnly)}
          </span>
          <span
            className={`block text-xs tabular-nums ${
              isLow ? "text-[var(--kg-red)]" : "text-[var(--kg-text-3)]"
            }`}
          >
            {isLow && isSavings
              ? "Dips below 0"
              : `${fmtMoney(planned, currency, wholeUnitsOnly)} on ${shortDate(props.periodEnd)}`}
          </span>
        </button>
        <button
          type="button"
          onClick={(event) => openMenu(event, account)}
          data-tooltip="Account Options"
          aria-label={`Options for ${account.name}`}
          aria-haspopup="menu"
          className="kg-focus absolute top-2 right-2 flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
        >
          <EllipsisVertical size={15} />
        </button>
      </div>
    );
  };

  const grid = "grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3";
  return (
    <div className="space-y-5 pb-6">
      <section id="sec-acc-everyday" className="scroll-mt-4 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Everyday</h2>
          <button
            type="button"
            onClick={props.onAdd}
            className="kg-focus inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-xs font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
          >
            <Plus size={14} />
            <span>Add Account…</span>
          </button>
        </div>
        <div className={grid}>{everyday.map(card)}</div>
      </section>

      <section id="sec-acc-savings" className="scroll-mt-4 space-y-2.5">
        <h2 className="text-sm font-semibold text-[var(--kg-sig-text)]">Savings</h2>
        <div className={grid}>{savings.map(card)}</div>
      </section>

      {props.children}

      {archived.length > 0 && (
        <section className="space-y-2">
          <button
            type="button"
            aria-expanded={showArchived}
            onClick={() => setShowArchived(!showArchived)}
            className="kg-focus flex cursor-pointer items-center gap-1.5 rounded text-xs font-medium text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
          >
            <ChevronRight
              size={14}
              className={`transition-transform duration-150 ${showArchived ? "rotate-90" : ""}`}
            />
            Archived
            <span className="tabular-nums text-[var(--kg-text-3)]">{archived.length}</span>
          </button>
          {showArchived &&
            archived.map((account) => (
              <div
                key={account.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)] px-3 py-2 text-xs"
              >
                <span className="truncate text-[var(--kg-text-2)]">{account.name}</span>
                <button
                  type="button"
                  onClick={() => props.onChange({ ...account, archived: false })}
                  className="kg-focus inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                >
                  <ArchiveRestore size={14} />
                  Unarchive
                </button>
              </div>
            ))}
        </section>
      )}
    </div>
  );
}
