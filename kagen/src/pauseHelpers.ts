import type { OccurrenceView, PauseRange } from "./types.ts";

/** Whether there is still a pause to end. A dated one that is over stays shown, but there is nothing left to resume. */
export function canResume(
  occ: Pick<OccurrenceView, "paused" | "resumesOn">,
  todayIso: string,
): boolean {
  return Boolean(occ.paused) && !(occ.resumesOn && occ.resumesOn <= todayIso);
}

/** Whether the rule itself is paused today, whichever of its payments is being looked at. */
export function isRulePaused(ranges: readonly PauseRange[] | undefined, todayIso: string): boolean {
  return (ranges ?? []).some(
    (range) => !range.to || (range.from <= todayIso && range.to >= todayIso),
  );
}

export function pausedLabel(resumesOn: string | undefined, todayIso: string): string {
  return resumesOn && resumesOn > todayIso ? `Paused · Resumes ${resumesOn}` : "Paused";
}

function addMonths(iso: string, months: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay)))
    .toISOString()
    .slice(0, 10);
}

/** How many payments a pause from `fromIso` until `resumeIso` leaves out. */
export function countPaused(
  rule: Pick<OccurrenceView, "baseDate" | "frequencyMonths" | "schedule">,
  fromIso: string,
  resumeIso: string,
): number {
  const step = rule.schedule === "instalment" ? 1 : Math.max(1, rule.frequencyMonths ?? 1);
  let count = 0;
  for (let index = 0; index < 1200; index += 1) {
    const due = addMonths(rule.baseDate, index * step);
    if (due >= resumeIso) break;
    if (due >= fromIso) count += 1;
  }
  return count;
}

/** What the pause will do, said in the pause window. */
export function describePause(
  rule: Pick<OccurrenceView, "baseDate" | "frequencyMonths" | "schedule">,
  fromIso: string,
  resumeIso: string,
): string {
  const count = countPaused(rule, fromIso, resumeIso);
  if (count === 0) return "No payment is due before then, so nothing changes.";
  const payments = `${count} ${count === 1 ? "payment is" : "payments are"} left out`;
  return rule.schedule === "instalment"
    ? `${payments}, and the rest move back ${count} ${count === 1 ? "month" : "months"}.`
    : `${payments}.`;
}
