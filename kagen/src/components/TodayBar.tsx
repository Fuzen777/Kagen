import { exactMoneyTooltip, fmtMoney } from "../format.ts";
import { formatTodayBarDate } from "../todayBar.ts";

interface Props {
  today: string;
  stillToPayMinor: number;
  currency: string;
  wholeUnitsOnly: boolean;
}

/** Sits between what is still to come and what is past. Only information, so it can't be clicked. */
export function TodayBar({ today, stillToPayMinor, currency, wholeUnitsOnly }: Props) {
  return (
    <div
      role="note"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-lg border px-3 py-1.5 text-xs"
      style={{ backgroundColor: "var(--kg-sig-soft)", borderColor: "var(--kg-sig-fill)" }}
    >
      <span className="font-semibold text-[var(--kg-sig-text)]">{formatTodayBarDate(today)}</span>
      {stillToPayMinor > 0 && (
        <span className="tabular-nums text-[var(--kg-text-2)]">
          Still to Pay{" "}
          <span
            className="font-semibold text-[var(--kg-text-1)]"
            data-tooltip={exactMoneyTooltip(stillToPayMinor, currency, wholeUnitsOnly)}
          >
            {fmtMoney(stillToPayMinor, currency, wholeUnitsOnly)}
          </span>
        </span>
      )}
    </div>
  );
}
