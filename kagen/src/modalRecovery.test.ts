import { describe, expect, it } from "vitest";
import {
  MODAL_RECOVERY_STORAGE_KEY,
  MODAL_RECOVERY_VERSION,
  clearModalRecoverySnapshot,
  parseModalRecoverySnapshot,
  readModalRecoverySnapshot,
  writeModalRecoverySnapshot,
  type EntryModalDraftSnapshot,
  type ModalRecoverySnapshot,
} from "./modalRecovery.ts";

function makeMemoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  };
}

const sampleEntryDraft: EntryModalDraftSnapshot = {
  baseKind: "expense",
  isSavings: false,
  schedule: "recurring",
  scope: "forward",
  name: "Spotify",
  subtitle: "Family",
  amount: "17.99",
  date: "2026-12-15",
  categoryId: "subscriptions",
  frequencyMonths: "1",
  endDate: "",
  totalMonths: "4",
  reminderEnabled: true,
  reminderPanelOpen: true,
  reminderMode: "before_renewal",
  reminderLeadDays: "5",
  reminderTargetRenewal: "2027-01-15",
  reminderCustomDate: "",
  reminderNote: "Check price",
};

describe("modalRecovery", () => {
  it("round-trips entry create/edit, savings adjustment, and template snapshots", () => {
    const store = makeMemoryStorage();
    const cases: ModalRecoverySnapshot[] = [
      {
        version: MODAL_RECOVERY_VERSION,
        savedAt: 1000,
        view: "entries",
        periodId: "2026-12-01",
        modal: "entry",
        mode: "create",
        draft: sampleEntryDraft,
      },
      {
        version: MODAL_RECOVERY_VERSION,
        savedAt: 1001,
        view: "overview",
        periodId: "2026-12-01",
        modal: "entry",
        mode: "edit",
        editingTarget: {
          entryId: "abc12345-1",
          periodId: "2026-12-01",
          date: "2026-12-15",
        },
        draft: sampleEntryDraft,
      },
      {
        version: MODAL_RECOVERY_VERSION,
        savedAt: 1002,
        view: "accounts",
        periodId: "2026-12-01",
        modal: "savings_adjustment",
        mode: "edit",
        editingAdjustmentId: "adj-1",
        draft: {
          mode: "checkpoint",
          date: "2026-12-20",
          amount: "1500",
          note: "Bank statement",
        },
      },
      {
        version: MODAL_RECOVERY_VERSION,
        savedAt: 1003,
        view: "templates",
        periodId: "2026-12-01",
        modal: "template",
        mode: "edit",
        editingTemplateId: "tpl-9",
        draft: {
          label: "PayPal 4x",
          baseKind: "expense",
          isSavings: false,
          schedule: "instalment",
          name: "",
          subtitle: "",
          amount: "",
          categoryId: "other",
          frequencyMonths: "",
          totalMonths: "4",
        },
      },
    ];

    for (const snap of cases) {
      writeModalRecoverySnapshot(snap, store);
      expect(readModalRecoverySnapshot(store)).toEqual(snap);
    }

    clearModalRecoverySnapshot(store);
    expect(readModalRecoverySnapshot(store)).toBeNull();
  });

  it("clears malformed JSON, wrong versions, missing edit targets, and invalid enums", () => {
    const store = makeMemoryStorage();

    store.setItem(MODAL_RECOVERY_STORAGE_KEY, "{not valid json");
    expect(readModalRecoverySnapshot(store)).toBeNull();
    expect(store.data.has(MODAL_RECOVERY_STORAGE_KEY)).toBe(false);

    // Wrong version
    store.setItem(
      MODAL_RECOVERY_STORAGE_KEY,
      JSON.stringify({
        version: 99,
        savedAt: 1,
        view: "overview",
        periodId: "2026-12-01",
        modal: "entry",
        mode: "create",
        draft: sampleEntryDraft,
      }),
    );
    expect(readModalRecoverySnapshot(store)).toBeNull();
    expect(store.data.has(MODAL_RECOVERY_STORAGE_KEY)).toBe(false);

    // Missing editingTarget on entry edit
    expect(
      parseModalRecoverySnapshot(
        JSON.stringify({
          version: 1,
          savedAt: 1,
          view: "overview",
          periodId: "2026-12-01",
          modal: "entry",
          mode: "edit",
          draft: sampleEntryDraft,
        }),
      ),
    ).toBeNull();

    // Missing editingAdjustmentId on adjustment edit
    expect(
      parseModalRecoverySnapshot(
        JSON.stringify({
          version: 1,
          savedAt: 1,
          view: "accounts",
          periodId: "2026-12-01",
          modal: "savings_adjustment",
          mode: "edit",
          draft: { mode: "delta", date: "2026-12-20", amount: "10", note: "" },
        }),
      ),
    ).toBeNull();

    // Invalid view enum
    expect(
      parseModalRecoverySnapshot(
        JSON.stringify({
          version: 1,
          savedAt: 1,
          view: "unknown",
          periodId: "2026-12-01",
          modal: "entry",
          mode: "create",
          draft: sampleEntryDraft,
        }),
      ),
    ).toBeNull();

    // Invalid draft enum
    expect(
      parseModalRecoverySnapshot(
        JSON.stringify({
          version: 1,
          savedAt: 1,
          view: "entries",
          periodId: "2026-12-01",
          modal: "entry",
          mode: "create",
          draft: { ...sampleEntryDraft, schedule: "weekly" },
        }),
      ),
    ).toBeNull();
  });
});
