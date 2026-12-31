import { todayIso } from "../format.ts";
import { editedLabel } from "../paymentHelpers.ts";
import type { OccurrenceView } from "../types.ts";

/** Marks a payment changed for its own period only, or paid early. */
export function EditedBadge({ occ }: { occ: OccurrenceView }) {
  return (
    <span
      className="shrink-0 rounded px-1.5 py-0.5 text-[11px]"
      style={{ backgroundColor: "var(--kg-amber-soft)", color: "var(--kg-amber)" }}
    >
      {editedLabel(occ, todayIso())}
    </span>
  );
}
