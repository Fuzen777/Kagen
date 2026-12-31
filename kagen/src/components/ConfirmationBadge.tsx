import type { OccurrenceView } from "../types.ts";

/** Marks a payment that waits for someone to confirm it. */
export function ConfirmationBadge({ state }: { state: NonNullable<OccurrenceView["confirmation"]> }) {
  const isOverdue = state === "overdue";
  return (
    <span
      className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium"
      style={{
        backgroundColor: isOverdue ? "var(--kg-red-soft)" : "var(--kg-amber-soft)",
        color: isOverdue ? "var(--kg-red)" : "var(--kg-amber)",
      }}
    >
      {isOverdue ? "Overdue" : "Unconfirmed"}
    </span>
  );
}
