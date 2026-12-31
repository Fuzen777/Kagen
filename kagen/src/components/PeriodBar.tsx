import { useRef } from "react";
import { useContextMenu } from "@fuzen/ui/react";
import { CalendarCheck, CalendarClock, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { formatPeriodStatusLabel } from "../periodHelpers.ts";
import type { PeriodStatus } from "../types.ts";

interface Props {
  label: string;
  status: PeriodStatus;
  daysLeft?: number | null;
  onPrev: () => void;
  onNext: () => void;
  onJumpToday: () => void;
  onNudgeStart: () => void;
}

const STEP_BUTTON =
  "kg-focus flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)] md:h-8 md:w-8";

/** Steps between periods. The dates open a menu for what concerns the period itself. */
export function PeriodBar({
  label,
  status,
  daysLeft = null,
  onPrev,
  onNext,
  onJumpToday,
  onNudgeStart,
}: Props) {
  const { openContextMenu } = useContextMenu();
  const barRef = useRef<HTMLDivElement | null>(null);
  const statusLabel = formatPeriodStatusLabel(status, daysLeft);

  const openMenu = () => {
    const bar = barRef.current?.getBoundingClientRect();
    if (!bar) return;
    openContextMenu(
      { x: bar.left, y: bar.bottom + 4 },
      [
        {
          id: "current-period",
          label: "Go to Current Period",
          icon: <CalendarCheck size={14} />,
          disabled: status === "current",
          onSelect: onJumpToday,
        },
        {
          id: "adjust-start",
          label: "Adjust Start…",
          icon: <CalendarClock size={14} />,
          onSelect: onNudgeStart,
        },
      ],
      { ariaLabel: "Period Options" },
    );
  };

  return (
    <div
      ref={barRef}
      className="inline-flex max-w-full items-center rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)] p-0.5"
    >
      <button
        type="button"
        onClick={onPrev}
        data-tooltip="Previous Period"
        aria-label="Previous Period"
        className={STEP_BUTTON}
      >
        <ChevronLeft size={16} />
      </button>

      <button
        type="button"
        onClick={openMenu}
        aria-haspopup="menu"
        data-tooltip="Period Options"
        className="kg-focus inline-flex h-9 min-w-0 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium whitespace-nowrap text-[var(--kg-text-1)] hover:bg-[var(--kg-control)] md:h-8"
      >
        <span className="truncate">
          {label}
          {statusLabel !== null && (
            <span className="tabular-nums text-[var(--kg-text-3)]"> · {statusLabel}</span>
          )}
        </span>
        <ChevronDown size={13} className="shrink-0 text-[var(--kg-text-3)]" />
      </button>

      {status !== "current" && (
        <button
          type="button"
          onClick={onJumpToday}
          data-tooltip="Go to Current Period"
          aria-label="Go to Current Period"
          className={STEP_BUTTON}
        >
          <CalendarCheck size={15} />
        </button>
      )}

      <button
        type="button"
        onClick={onNext}
        data-tooltip="Next Period"
        aria-label="Next Period"
        className={STEP_BUTTON}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
