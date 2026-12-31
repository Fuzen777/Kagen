import { useState } from "react";
import { Button, Modal } from "@fuzen/ui/react";
import { entryLabel } from "../notificationTargets.ts";
import { describePause } from "../pauseHelpers.ts";
import { shortDate } from "../periodHelpers.ts";
import type { OccurrenceView } from "../types.ts";

export interface PauseTarget {
  occ: OccurrenceView;
  /** When the paused period starts, and the next ones after it. */
  from: string;
  nextStarts: readonly string[];
}

interface Props {
  target: PauseTarget;
  onPause: (resumeOn: string | null) => Promise<void>;
  onClose: () => void;
}

/** Pauses a rule until a date, or until someone resumes it. */
export function PauseDialog({ target, onPause, onClose }: Props) {
  const { occ, from, nextStarts } = target;
  const [untilDate, setUntilDate] = useState(true);
  const [resumeOn, setResumeOn] = useState(nextStarts[0]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isValid = !untilDate || resumeOn > from;

  const card = (isSelected: boolean) =>
    `flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 ${
      isSelected
        ? "border-[var(--kg-sig-fill)] bg-[var(--kg-sig-soft)]"
        : "border-[var(--kg-border)] hover:bg-[var(--kg-control)]"
    }`;

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Pause ${entryLabel(occ)}`}
      subtitle={`From ${shortDate(from)}`}
      autoFocus={false}
      manageTooltips={false}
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
        <div className={card(untilDate)} onClick={() => setUntilDate(true)}>
          <input
            type="radio"
            name="pause-end"
            id="pause-until"
            checked={untilDate}
            onChange={() => setUntilDate(true)}
            className="mt-0.5 accent-[var(--kg-sig-fill)]"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <label htmlFor="pause-until" className="block cursor-pointer">
              <span className="block font-medium text-[var(--kg-text-1)]">Until…</span>
              <span className="block text-[var(--kg-text-2)]">
                Payments due on this date or later count again.
              </span>
            </label>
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
          </div>
        </div>
        <label className={card(!untilDate)}>
          <input
            type="radio"
            name="pause-end"
            checked={!untilDate}
            onChange={() => setUntilDate(false)}
            className="mt-0.5 accent-[var(--kg-sig-fill)]"
          />
          <span>
            <span className="block font-medium text-[var(--kg-text-1)]">Indefinitely</span>
            <span className="block text-[var(--kg-text-2)]">Until you resume it yourself.</span>
          </span>
        </label>
        {error && (
          <p role="alert" className="text-[var(--kg-red)]">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
