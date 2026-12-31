import { useRef, useState } from "react";
import { Dialog } from "./Dialog.tsx";
import { shortDate } from "../periodHelpers.ts";
import type { StopOptions } from "../types.ts";

export interface StopTarget {
  /** "Claude · Pro": the plan that is running. */
  label: string;
  options: StopOptions;
}

interface Props {
  open?: boolean;
  target: StopTarget;
  /** Stops after the last payment due by this date. */
  onStop: (until: string) => Promise<void>;
  onClose: () => void;
}

/** One click on a choice stops the subscription. Nothing asks again, since a message offers Undo. */
export function StopDialog({ open = true, target, onStop, onClose }: Props) {
  const { afterThis, afterNext } = target.options;
  const [isPicking, setIsPicking] = useState(false);
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // A date typed digit by digit changes many times, so it waits for Enter. One picked from the calendar is final.
  const isTyping = useRef(false);

  const stop = async (until: string) => {
    if (saving) return;
    // Nothing typed yet, or a year of five digits.
    if (until.length !== 10) {
      setError("Enter a full date.");
      return;
    }
    setSaving(true);
    try {
      await onStop(until);
    } catch (err) {
      setError(String(err));
      setSaving(false);
    }
  };

  const choice =
    "kg-focus flex h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-transparent px-3 text-left text-sm text-[var(--kg-text-1)] hover:border-[var(--kg-sig-fill)] hover:bg-[var(--kg-sig-soft)] hover:text-[var(--kg-sig-text)] disabled:cursor-default disabled:opacity-50";
  const day = "shrink-0 text-xs tabular-nums text-[var(--kg-text-3)]";

  return (
    <Dialog open={open} onClose={onClose} size="sm" title={`Stop ${target.label}`}>
      <div className="space-y-1">
        <button
          type="button"
          disabled={saving}
          onClick={() => void stop(afterThis.date)}
          className={choice}
        >
          <span>After This Payment</span>
          <span className={day}>{shortDate(afterThis.date)}</span>
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void stop(afterNext.date)}
          className={choice}
        >
          <span>After the Next One</span>
          <span className={day}>{shortDate(afterNext.date)}</span>
        </button>
        {isPicking ? (
          <div className="flex items-center justify-between gap-3 px-3 py-1">
            <label htmlFor="stop-date" className="text-sm text-[var(--kg-text-1)]">
              On a Date
            </label>
            <input
              id="stop-date"
              type="date"
              autoFocus
              value={date}
              min={afterThis.date}
              disabled={saving}
              onKeyDown={(event) => {
                isTyping.current = true;
                if (event.key === "Enter") void stop(date);
              }}
              onPointerDown={() => {
                isTyping.current = false;
              }}
              onChange={(event) => {
                setDate(event.target.value);
                setError(null);
                if (!isTyping.current && event.target.value) void stop(event.target.value);
              }}
              className="h-9 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
            />
          </div>
        ) : (
          <button
            type="button"
            disabled={saving}
            onClick={() => setIsPicking(true)}
            className={choice}
          >
            On a Date…
          </button>
        )}
        {error && (
          <p role="alert" className="px-3 text-xs text-[var(--kg-red)]">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
