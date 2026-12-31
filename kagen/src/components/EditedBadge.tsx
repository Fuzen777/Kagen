import { editedLabel } from "../paymentHelpers.ts";
import type { OccurrenceView } from "../types.ts";

/** Marks a payment changed for its own period only, or confirmed. */
export function EditedBadge({ occ }: { occ: OccurrenceView }) {
  return (
    <span
      className="shrink-0 rounded px-1.5 py-0.5 text-[11px]"
      style={
        occ.confirmed
          ? { backgroundColor: "var(--kg-control)", color: "var(--kg-green)" }
          : { backgroundColor: "var(--kg-amber-soft)", color: "var(--kg-amber)" }
      }
    >
      {editedLabel(occ)}
    </span>
  );
}
