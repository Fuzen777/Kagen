import { ChevronLeft, ChevronRight, CalendarClock } from "lucide-react";
import { formatDaysLeftLabel } from "../periodHelpers.ts";
import type { PeriodStatus } from "../types.ts";

interface Props {
  label: string;
  status: PeriodStatus;
  daysLeft?: number | null;
  onPrev: () => void;
  onNext: () => void;
  onJumpToday: () => void;
  onNudgeStart?: () => void;
}

const STATUS_LABEL: Record<PeriodStatus, string> = {
  past: "Past",
  current: "Current",
  future: "Next",
};

export function PeriodBar({
  label,
  status,
  daysLeft = null,
  onPrev,
  onNext,
  onJumpToday,
  onNudgeStart,
}: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex items-center rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)] p-0.5">
        <button
          type="button"
          onClick={onPrev}
          data-tooltip="Previous Period"
          aria-label="Previous Period"
          className="kg-focus flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)] md:h-8 md:w-8"
        >
          <ChevronLeft size={16} />
        </button>

        <button
          type="button"
          onClick={onJumpToday}
          data-tooltip={status === "current" ? "Current Budget Period" : "Jump to Current Period"}
          className="kg-focus h-9 cursor-pointer rounded-md px-2.5 text-xs font-medium whitespace-nowrap text-[var(--kg-text-1)] hover:bg-[var(--kg-control)] md:h-8"
        >
          {label}{" "}
          <span className="text-[var(--kg-text-3)]">· {STATUS_LABEL[status]}</span>
          {status === "current" && daysLeft !== null && daysLeft >= 1 && (
            <span className="tabular-nums text-[var(--kg-text-3)]">
              {" "}
              · {formatDaysLeftLabel(daysLeft)}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onNext}
          data-tooltip="Next Period"
          aria-label="Next Period"
          className="kg-focus flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)] md:h-8 md:w-8"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      {onNudgeStart && (
        <button
          type="button"
          onClick={onNudgeStart}
          data-tooltip="Adjust This Period's Start Date…"
          aria-label="Adjust Period Start Date"
          className="kg-focus flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-xs font-medium text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)] md:h-8"
        >
          <CalendarClock size={14} />
          <span className="hidden sm:inline">Adjust Start…</span>
        </button>
      )}
    </div>
  );
}
