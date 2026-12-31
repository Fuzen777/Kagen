import type { Entry, EntryKind, EntrySchedule, OccurrenceView, Template } from "./types.ts";

export interface EntryDraft {
  kind: EntryKind;
  schedule: EntrySchedule;
  name: string;
  subtitle: string | null;
  categoryId: string;
  accountId?: string;
  transferAccountId?: string;
  amountMinor: number;
  date: string;
  frequencyMonths: number | null;
  endDate: string | null;
  totalMonths: number | null;
  requireConfirmation?: boolean;
}

export function clampDateToPeriod(today: string, periodStart: string, periodEnd: string): string {
  if (today < periodStart) return periodStart;
  if (today > periodEnd) return periodEnd;
  return today;
}

export function buildDuplicateDraft(
  occ: OccurrenceView,
  baseEntry: Entry | null,
  today: string,
  periodStart: string,
  periodEnd: string,
): EntryDraft {
  const fullTotalMonths =
    occ.schedule === "instalment"
      ? ((baseEntry?.instalmentOffset ?? 0) + (baseEntry?.totalMonths ?? occ.totalMonths ?? 4))
      : null;

  return {
    kind: occ.kind,
    schedule: occ.schedule,
    name: occ.name,
    subtitle: occ.subtitle ?? baseEntry?.subtitle ?? null,
    categoryId: occ.categoryId,
    accountId: occ.accountId,
    transferAccountId: occ.transferAccountId,
    amountMinor: occ.amountMinor,
    date: clampDateToPeriod(today, periodStart, periodEnd),
    frequencyMonths:
      occ.schedule === "recurring"
        ? (occ.frequencyMonths ?? baseEntry?.frequencyMonths ?? 1)
        : null,
    endDate: null,
    totalMonths: fullTotalMonths,
    requireConfirmation: Boolean(baseEntry?.confirmFrom),
  };
}

export function buildTemplateDraftFromEntry(
  occ: OccurrenceView,
  baseEntry: Entry | null,
): Partial<Template> {
  const fullTotalMonths =
    occ.schedule === "instalment"
      ? ((baseEntry?.instalmentOffset ?? 0) + (baseEntry?.totalMonths ?? occ.totalMonths ?? 4))
      : null;

  return {
    label: null,
    kind: occ.kind,
    schedule: occ.schedule,
    name: occ.name,
    subtitle: occ.subtitle ?? baseEntry?.subtitle ?? null,
    categoryId: occ.categoryId,
    accountId: occ.accountId ?? null,
    transferAccountId: occ.transferAccountId ?? null,
    amountMinor: occ.amountMinor > 0 ? occ.amountMinor : null,
    frequencyMonths:
      occ.schedule === "recurring"
        ? (occ.frequencyMonths ?? baseEntry?.frequencyMonths ?? 1)
        : null,
    totalMonths: fullTotalMonths,
    startPaused: Boolean(occ.paused || baseEntry?.paused),
    requireConfirmation: Boolean(baseEntry?.confirmFrom),
  };
}
