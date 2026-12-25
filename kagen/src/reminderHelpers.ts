import { fmtMoney } from "./format.ts";
import type { CancelReminderView } from "./types.ts";

function parseIsoParts(iso: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return [year, month, day];
}

function formatIsoParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function addDaysIso(iso: string, delta: number): string {
  const parts = parseIsoParts(iso);
  if (!parts) return iso;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return formatIsoParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addMonthsClampedIso(iso: string, months: number): string {
  const parts = parseIsoParts(iso);
  if (!parts) return iso;
  const [y, m, d] = parts;
  const total = y * 12 + (m - 1) + months;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  const maxDay = daysInMonth(nextYear, nextMonth);
  return formatIsoParts(nextYear, nextMonth, Math.min(d, maxDay));
}

export function computeUpcomingRenewals(
  anchorDate: string,
  frequencyMonths: number,
  endDate: string | null,
  fromDate: string,
  count = 6,
): string[] {
  if (!parseIsoParts(anchorDate) || !parseIsoParts(fromDate) || count <= 0) {
    return [];
  }
  const freq = Math.max(1, Math.floor(frequencyMonths || 1));
  const out: string[] = [];
  for (let step = 0; step < 600; step++) {
    const candidate = addMonthsClampedIso(anchorDate, step * freq);
    if (endDate && candidate > endDate) break;
    if (candidate >= fromDate) {
      out.push(candidate);
      if (out.length >= count) break;
    }
  }
  return out;
}

export function formatReminderPreview(
  mode: "before_renewal" | "custom_date",
  targetRenewalDate: string,
  leadDays: number,
  customDate: string,
): string {
  if (mode === "custom_date") {
    return customDate
      ? `Will remind on ${customDate} (custom date)`
      : "Choose a reminder date.";
  }
  if (!targetRenewalDate) {
    return "Choose a target renewal date.";
  }
  const safeDays = Math.max(0, Math.floor(Number.isFinite(leadDays) ? leadDays : 0));
  const remindOn = addDaysIso(targetRenewalDate, -safeDays);
  const dayWord = safeDays === 1 ? "day" : "days";
  return `Will remind on ${remindOn} (${safeDays} ${dayWord} before ${targetRenewalDate} renewal)`;
}

/**
 * Deterministic positive 32-bit notification identifier for an entry ID
 * (Android AlarmManager requires integer IDs inside signed 32-bit range).
 */
export function reminderNotificationId(entryId: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < entryId.length; i++) {
    hash ^= entryId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return 100_000 + ((hash >>> 0) % 900_000_000);
}

export function formatReminderCountdown(daysUntilRenewal: number): string {
  if (daysUntilRenewal > 1) return `Renews in ${daysUntilRenewal} days`;
  if (daysUntilRenewal === 1) return "Renews tomorrow";
  if (daysUntilRenewal === 0) return "Renews today";
  const ago = Math.abs(daysUntilRenewal);
  return `Renewed ${ago} ${ago === 1 ? "day" : "days"} ago`;
}

export function formatReminderNotificationCopy(
  r: CancelReminderView,
  currency: string,
  wholeUnitsOnly: boolean,
): { title: string; body: string } {
  const label = r.subtitle ? `${r.name} · ${r.subtitle}` : r.name;
  const countdown = `${formatReminderCountdown(r.daysUntilRenewal)} (${r.renewalDate})`;
  const amount = fmtMoney(r.amountMinor, currency, wholeUnitsOnly);
  const body = r.note ? `${countdown} · ${amount} — ${r.note}` : `${countdown} · ${amount}`;
  return {
    title: `Cancel Reminder: ${label}`,
    body,
  };
}
