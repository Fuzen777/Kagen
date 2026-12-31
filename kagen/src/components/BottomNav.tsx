import { Fragment } from "react";
import { Plus } from "lucide-react";
import { MAIN_TABS, type MainTabId } from "../mainTabs.ts";

interface Props {
  current: string;
  onSelect: (id: MainTabId) => void;
  onAdd: () => void;
  savingsAlert?: boolean;
}

/** The tabs of a phone or a narrow window, with a round Add Entry in the middle. */
export function BottomNav({ current, onSelect, onAdd, savingsAlert = false }: Props) {
  return (
    <nav
      aria-label="Main Views"
      className="kg-safe-bottom flex shrink-0 items-center border-t border-[var(--kg-border)] bg-[var(--kg-surface)] px-2 pt-1.5 md:hidden"
    >
      {MAIN_TABS.map((tab, index) => {
        const Icon = tab.icon;
        const active = current === tab.id;
        return (
          <Fragment key={tab.id}>
            {index === MAIN_TABS.length / 2 && (
              <button
                type="button"
                onClick={onAdd}
                data-tooltip="Add Entry"
                aria-label="Add Entry"
                className="kg-bottom-add kg-focus mx-1.5 -mt-5 flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--kg-sig-fill)] text-white hover:bg-[var(--kg-sig-fill-hover)]"
              >
                <Plus size={22} strokeWidth={2.2} />
              </button>
            )}
            <button
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onSelect(tab.id)}
              className={`kg-focus flex min-h-[44px] min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] ${
                active
                  ? "bg-[var(--kg-control)] text-[var(--kg-text-1)]"
                  : "text-[var(--kg-text-3)]"
              }`}
            >
              <span className="relative">
                <Icon size={17} />
                {tab.id === "accounts" && savingsAlert && (
                  <span
                    aria-label="Savings pool goes negative"
                    className="absolute -top-0.5 -right-1 h-1.5 w-1.5 rounded-full bg-[var(--kg-red)]"
                  />
                )}
              </span>
              <span>{tab.label}</span>
            </button>
          </Fragment>
        );
      })}
    </nav>
  );
}
