import { useState } from "react";
import { Button } from "@fuzen/ui/react";
import { Dialog } from "./Dialog.tsx";
import { entryLabel } from "../notificationTargets.ts";
import { describePause } from "../pauseHelpers.ts";
import { shortDate } from "../periodHelpers.ts";
import type { OccurrenceView } from "../types.ts";
import { RadioCard } from "./RadioCard.tsx";

export interface PauseTarget {
  occ: OccurrenceView;
  /** When the paused period starts, and the next ones after it. */
  from: string;
  nextStarts: readonly string[];
}

interface Props {
  open?: boolean;
  target: PauseTarget;
  onPause: (resumeOn: string | null) => Promise<void>;
  onClose: () => void;
}

/** Pauses a rule until a date, or until someone resumes it. */
export function PauseDialog({ open = true, target, onPause, onClose }: Props) {
  const { occ, from, nextStarts } = target;
  const [untilDate, setUntilDate] = useState(true);
  const [resumeOn, setResumeOn] = useState(nextStarts[0]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isValid = !untilDate || resumeOn > from;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={`Pause ${entryLabel(occ)}`}
      subtitle={`From ${shortDate(from)}`}
      autoFocus={false}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!isValid}
            loading={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onPause(untilDate ? resumeOn : null);
              } catch (err) {
                setError(String(err));
                setSaving(false);
              }
            }}
          >
            Pause Rule
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-xs">
        <RadioCard
          name="pause-end"
          title="Until…"
          description="Payments due on this date or later count again."
          isSelected={untilDate}
          onSelect={() => setUntilDate(true)}
        >
            <div className="flex flex-wrap items-center gap-1.5">
              {nextStarts.map((start) => (
                <button
                  key={start}
                  type="button"
                  aria-pressed={untilDate && resumeOn === start}
                  onClick={() => setResumeOn(start)}
                  className={`kg-focus h-8 cursor-pointer rounded-md border px-2.5 font-medium tabular-nums ${
                    untilDate && resumeOn === start
                      ? "border-[var(--kg-sig-fill)] text-[var(--kg-sig-text)]"
                      : "border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
                  }`}
                >
                  {shortDate(start)}
                </button>
              ))}
              <input
                type="date"
                aria-label="Resume Date"
                value={resumeOn}
                onChange={(event) => setResumeOn(event.target.value)}
                className="h-8 rounded-md border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
              />
            </div>
            {untilDate && (
              <p
                className={isValid ? "text-[var(--kg-text-2)]" : "text-[var(--kg-red)]"}
                role={isValid ? "status" : "alert"}
              >
                {isValid
                  ? describePause(occ, from, resumeOn)
                  : `Pick a date after ${shortDate(from)}.`}
              </p>
            )}
        </RadioCard>
        <RadioCard
          name="pause-end"
          title="Indefinitely"
          description="Until you resume it yourself."
          isSelected={!untilDate}
          onSelect={() => setUntilDate(false)}
        />
        {error && (
          <p role="alert" className="text-[var(--kg-red)]">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
