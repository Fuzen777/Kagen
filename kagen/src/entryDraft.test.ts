import { describe, expect, it } from "vitest";
import {
  buildDuplicateDraft,
  buildTemplateDraftFromEntry,
  clampDateToPeriod,
} from "./entryDraft.ts";
import type { Entry, OccurrenceView } from "./types.ts";

const makeOcc = (overrides: Partial<OccurrenceView> = {}): OccurrenceView => ({
  entryId: "e1-1",
  seriesId: "e1",
  seriesVersion: 1,
  periodId: "2026-12-05",
  kind: "expense",
  schedule: "one_time",
  name: "Google One",
  subtitle: "Pro",
  categoryId: "subscriptions",
  amountMinor: 2000,
  date: "2026-12-10",
  baseDate: "2026-12-10",
  frequencyMonths: null,
  instalmentIndex: null,
  totalMonths: null,
  skipped: false,
  overridden: false,
  projected: false,
  hasEndDate: false,
  ...overrides,
});

describe("clampDateToPeriod", () => {
  it("keeps today when inside period and clamps when viewing past or future periods", () => {
    expect(clampDateToPeriod("2026-12-25", "2026-12-05", "2027-01-04")).toBe("2026-12-25");
    expect(clampDateToPeriod("2026-12-25", "2026-11-05", "2026-12-04")).toBe("2026-12-04");
    expect(clampDateToPeriod("2026-12-25", "2027-02-05", "2027-03-04")).toBe("2027-02-05");
  });
});

describe("buildDuplicateDraft & buildTemplateDraftFromEntry", () => {
  it("duplicates recurring and instalment entries with clamped date and full instalment count", () => {
    const recDraft = buildDuplicateDraft(
      makeOcc({ schedule: "recurring", frequencyMonths: 3, amountMinor: 10000, subtitle: "Ultra" }),
      null,
      "2026-12-25",
      "2026-11-05",
      "2026-12-04",
    );
    expect(recDraft).toEqual({
      kind: "expense",
      schedule: "recurring",
      name: "Google One",
      subtitle: "Ultra",
      categoryId: "subscriptions",
      amountMinor: 10000,
      date: "2026-12-04",
      frequencyMonths: 3,
      endDate: null,
      totalMonths: null,      requireConfirmation: false,
    });

    const baseInst: Entry = {
      id: "wash-2",
      seriesId: "wash",
      seriesVersion: 2,
      instalmentOffset: 2,
      kind: "expense",
      schedule: "instalment",
      name: "Washer",
      subtitle: null,
      categoryId: "housing",
      amountMinor: 9500,
      date: "2026-03-15",
      frequencyMonths: null,
      endDate: null,
      totalMonths: 2,
      updatedAt: 100,
    };
    const tplDraft = buildTemplateDraftFromEntry(
      makeOcc({
        entryId: "wash-2",
        schedule: "instalment",
        name: "Washer",
        subtitle: null,
        categoryId: "housing",
        amountMinor: 9500,
        totalMonths: 4,
      }),
      baseInst,
    );
    expect(tplDraft).toEqual({
      accountId: null,
      transferAccountId: null,
      label: null,
      kind: "expense",
      schedule: "instalment",
      name: "Washer",
      subtitle: null,
      categoryId: "housing",
      amountMinor: 9500,
      frequencyMonths: null,
      totalMonths: 4,
      startPaused: false,
      requireConfirmation: false,
    });
  });
});
