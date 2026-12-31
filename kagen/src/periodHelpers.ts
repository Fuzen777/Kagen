import type { PeriodStatus } from "./types.ts";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

function parseIsoUtcDay(iso: string): number | null {
  const match = ISO_DATE_RE.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(utcMs / MS_PER_DAY);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `2027-01-05` as `Jan 5`. */
export function shortDate(iso: string): string {
  const [, month, day] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

/** Inclusive count of calendar days left from `todayIso` through `periodEndIso` (inclusive). */
export function computeInclusiveDaysLeft(
  todayIso: string,
  periodEndIso: string,
): number | null {
  const todayDay = parseIsoUtcDay(todayIso);
  const endDay = parseIsoUtcDay(periodEndIso);
  if (todayDay === null || endDay === null) return null;
  const diff = endDay - todayDay + 1;
  return diff >= 1 ? diff : null;
}

export function formatDaysLeftLabel(days: number): string {
  return days === 1 ? "1 day left" : `${days} days left`;
}

/** What follows a period's dates. The current period only counts its days left, which already says it's current. */
export function formatPeriodStatusLabel(
  status: PeriodStatus,
  daysLeft: number | null,
): string | null {
  if (status === "past") return "Past";
  if (status === "future") return "Next";
  return daysLeft !== null && daysLeft >= 1 ? formatDaysLeftLabel(daysLeft) : null;
}
