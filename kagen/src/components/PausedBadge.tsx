import { PauseCircle } from "lucide-react";
import { todayIso } from "../format.ts";
import { pausedLabel } from "../pauseHelpers.ts";

/** Marks a paused row, with the date it counts again while that is still to come. */
export function PausedBadge({ resumesOn, label }: { resumesOn?: string; label?: string }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
      style={{ backgroundColor: "var(--kg-amber-soft)", color: "var(--kg-amber)" }}
    >
      <PauseCircle size={10} />
      <span>{label ?? pausedLabel(resumesOn, todayIso())}</span>
    </span>
  );
}
