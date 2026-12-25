import { describe, expect, it } from "vitest";
import {
  addDaysIso,
  addMonthsClampedIso,
  computeUpcomingRenewals,
  formatReminderNotificationCopy,
  formatReminderPreview,
  reminderNotificationId,
} from "./reminderHelpers.ts";

describe("reminderHelpers", () => {
  it("performs clamped month-end and day arithmetic", () => {
    expect(addMonthsClampedIso("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsClampedIso("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonthsClampedIso("2026-01-31", 2)).toBe("2026-03-31");
    expect(addDaysIso("2027-03-18", -5)).toBe("2027-03-13");
    expect(addDaysIso("2027-01-01", -1)).toBe("2026-12-31");
  });

  it("computes upcoming renewals honoring endDate", () => {
    expect(computeUpcomingRenewals("2026-12-18", 1, null, "2027-01-01", 4)).toEqual([
      "2027-01-18",
      "2027-02-18",
      "2027-03-18",
      "2027-04-18",
    ]);
    expect(computeUpcomingRenewals("2026-12-18", 1, "2027-02-28", "2027-01-01", 4)).toEqual([
      "2027-01-18",
      "2027-02-18",
    ]);
    expect(computeUpcomingRenewals("2026-01-31", 1, null, "2026-02-01", 3)).toEqual([
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
    ]);
  });

  it("formats preview summaries for relative and custom date modes", () => {
    expect(formatReminderPreview("before_renewal", "2027-03-18", 5, "")).toBe(
      "Will remind on 2027-03-13 (5 days before 2027-03-18 renewal)",
    );
    expect(formatReminderPreview("before_renewal", "2027-03-18", 1, "")).toBe(
      "Will remind on 2027-03-17 (1 day before 2027-03-18 renewal)",
    );
    expect(formatReminderPreview("custom_date", "", 0, "2027-03-10")).toBe(
      "Will remind on 2027-03-10 (custom date)",
    );
  });

  it("generates deterministic positive 32-bit notification IDs", () => {
    const id1 = reminderNotificationId("abc12345-1");
    const id2 = reminderNotificationId("abc12345-1");
    const id3 = reminderNotificationId("abc12345-2");
    expect(id1).toBe(id2);
    expect(id1).not.toBe(id3);
    expect(id1).toBeGreaterThanOrEqual(100_000);
    expect(id1).toBeLessThan(999_999_999);
  });

  it("formats reminder notification title and body", () => {
    const copy = formatReminderNotificationCopy(
      {
        entryId: "g1-1",
        seriesId: "g1",
        name: "Google One",
        subtitle: "Ultra",
        categoryId: "subscriptions",
        kind: "expense",
        amountMinor: 10_000,
        frequencyMonths: 1,
        renewalDate: "2027-03-18",
        scheduledRemindDate: "2027-03-13",
        effectiveRemindDate: "2027-03-13",
        leadDays: 5,
        snoozedUntil: null,
        note: "Downgrade to Pro",
        isDue: true,
        daysUntilRenewal: 3,
        daysUntilRemind: 0,
      },
      "EUR",
      false,
    );
    expect(copy.title).toBe("Cancel Reminder: Google One · Ultra");
    expect(copy.body).toContain("Renews in 3 days (2027-03-18)");
    expect(copy.body).toContain("Downgrade to Pro");
  });
});
