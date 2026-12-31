import { useEffect, useState } from "react";
import { fmtMoney } from "../format.ts";
import { entryLabel } from "../notificationTargets.ts";
import { shortDate } from "../periodHelpers.ts";
import { isCheckingInflow } from "../savingsHelpers.ts";
import type { Entry, OccurrenceView } from "../types.ts";
import { LastPaymentBadge } from "./LastPaymentBadge.tsx";

interface Props {
  plan: Entry;
  currency: string;
  preview: (plan: Entry) => Promise<OccurrenceView[]>;
}

/** The payments of the old and new plans in the period the new one starts in, before anything is saved. */
export function PlanPreview({ plan, currency, preview }: Props) {
  const [rows, setRows] = useState<OccurrenceView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(plan);

  useEffect(() => {
    let isCurrent = true;
    preview(JSON.parse(key) as Entry).then(
      (next) => {
        if (!isCurrent) return;
        setRows(next);
        setError(null);
      },
      (err) => {
        if (isCurrent) setError(String(err));
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [key, preview]);

  if (error) {
    return (
      <p role="alert" className="text-[var(--kg-red)]">
        {error}
      </p>
    );
  }
  return (
    <div className="space-y-1.5">
      <span className="block text-[var(--kg-text-3)]">This Period</span>
      <ul className="space-y-1.5">
        {rows.map((row) => (
          <li
            key={`${row.entryId}-${row.date}`}
            className="flex items-center justify-between gap-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2"
          >
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="truncate font-medium text-[var(--kg-text-1)]">
                  {entryLabel(row)}
                </span>
                {row.isLast && <LastPaymentBadge />}
              </span>
              <span className="block tabular-nums text-[var(--kg-text-3)]">
                {shortDate(row.date)}
              </span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-[var(--kg-text-1)]">
              {isCheckingInflow(row.kind) ? "+" : "−"}
              {fmtMoney(row.amountMinor, currency)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
