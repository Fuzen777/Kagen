import type { Ends } from "./planHelpers.ts";
import type {
  EntrySchedule,
  SavingsAdjustmentMode,
} from "./types.ts";

export const MODAL_RECOVERY_STORAGE_KEY = "kagen-modal-recovery-v1";
export const MODAL_RECOVERY_VERSION = 1;

export type RecoveryViewId =
  | "overview"
  | "entries"
  | "accounts"
  | "insights"
  | "templates"
  | "settings";

export type RecoveryEditScope = "this_period" | "forward" | "all_details";

/** A window opened for one action. It starts with only what that action needs. */
export type ShortWindow =
  | "change_plan"
  | "this_period"
  | "forward"
  | "reminder"
  | "duplicate"
  | "delete";

export interface EntryModalDraftSnapshot {
  baseKind: "expense" | "income";
  isSavings: boolean;
  schedule: EntrySchedule;
  scope: RecoveryEditScope;
  name: string;
  subtitle: string;
  amount: string;
  date: string;
  categoryId: string;
  frequencyMonths: string;
  endDate: string;
  totalMonths: string;
  reminderEnabled: boolean;
  reminderPanelOpen: boolean;
  reminderMode: "before_renewal" | "custom_date";
  reminderLeadDays: string;
  reminderTargetRenewal: string;
  reminderCustomDate: string;
  reminderNote: string;
  paused?: boolean;
  requireConfirmation?: boolean;
  ends?: Ends;
  /** Subscriptions the new entry replaces. */
  replaced?: string[];
  shortWindow?: ShortWindow;
  moreOpen?: boolean;
  /** The subscription a new plan takes over from. */
  changingPlanId?: string;
  accountId?: string;
  transferAccountId?: string;
}

export interface EntryEditingTarget {
  entryId: string;
  periodId: string;
  date: string;
}

export interface SavingsAdjustmentModalDraftSnapshot {
  mode: SavingsAdjustmentMode;
  date: string;
  amount: string;
  note: string;
  accountId?: string;
}

export interface TemplateModalDraftSnapshot {
  label: string;
  baseKind: "expense" | "income";
  isSavings: boolean;
  schedule: EntrySchedule;
  name: string;
  subtitle: string;
  amount: string;
  categoryId: string;
  frequencyMonths: string;
  totalMonths: string;
  startPaused?: boolean;
  requireConfirmation?: boolean;
  /** The main account when null. */
  accountId?: string | null;
  transferAccountId?: string;
}

interface SnapshotBase {
  version: typeof MODAL_RECOVERY_VERSION;
  savedAt: number;
  view: RecoveryViewId;
  periodId: string;
}

export type ModalRecoverySnapshot =
  | (SnapshotBase & {
      modal: "entry";
      mode: "create";
      draft: EntryModalDraftSnapshot;
    })
  | (SnapshotBase & {
      modal: "entry";
      mode: "edit";
      editingTarget: EntryEditingTarget;
      draft: EntryModalDraftSnapshot;
    })
  | (SnapshotBase & {
      modal: "savings_adjustment";
      mode: "create";
      draft: SavingsAdjustmentModalDraftSnapshot;
    })
  | (SnapshotBase & {
      modal: "savings_adjustment";
      mode: "edit";
      editingAdjustmentId: string;
      draft: SavingsAdjustmentModalDraftSnapshot;
    })
  | (SnapshotBase & {
      modal: "template";
      mode: "create";
      draft: TemplateModalDraftSnapshot;
    })
  | (SnapshotBase & {
      modal: "template";
      mode: "edit";
      editingTemplateId: string;
      draft: TemplateModalDraftSnapshot;
    });

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const VALID_VIEWS = new Set<string>([
  "overview",
  "entries",
  "accounts",
  "insights",
  "templates",
  "settings",
]);
const VALID_BASE_KINDS = new Set<string>(["expense", "income"]);
const VALID_SCHEDULES = new Set<string>(["one_time", "recurring", "instalment"]);
const VALID_SHORT_WINDOWS: ReadonlySet<string> = new Set<ShortWindow>([
  "change_plan",
  "this_period",
  "forward",
  "reminder",
  "duplicate",
  "delete",
]);
const VALID_SCOPES = new Set<string>(["this_period", "forward", "all_details"]);
const VALID_REMINDER_MODES = new Set<string>(["before_renewal", "custom_date"]);
const VALID_ADJ_MODES = new Set<string>(["checkpoint", "delta"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isValidEntryDraft(value: unknown): value is EntryModalDraftSnapshot {
  if (!isRecord(value)) return false;
  return (
    isString(value.baseKind) &&
    VALID_BASE_KINDS.has(value.baseKind) &&
    isBoolean(value.isSavings) &&
    isString(value.schedule) &&
    VALID_SCHEDULES.has(value.schedule) &&
    isString(value.scope) &&
    VALID_SCOPES.has(value.scope) &&
    isString(value.name) &&
    isString(value.subtitle) &&
    isString(value.amount) &&
    isString(value.date) &&
    isString(value.categoryId) &&
    isString(value.frequencyMonths) &&
    isString(value.endDate) &&
    isString(value.totalMonths) &&
    isBoolean(value.reminderEnabled) &&
    isBoolean(value.reminderPanelOpen) &&
    isString(value.reminderMode) &&
    VALID_REMINDER_MODES.has(value.reminderMode) &&
    isString(value.reminderLeadDays) &&
    isString(value.reminderTargetRenewal) &&
    isString(value.reminderCustomDate) &&
    isString(value.reminderNote) &&
    (value.paused === undefined || isBoolean(value.paused)) &&
    (value.requireConfirmation === undefined || isBoolean(value.requireConfirmation)) &&
    (value.ends === undefined || isValidEnds(value.ends)) &&
    (value.replaced === undefined ||
      (Array.isArray(value.replaced) && value.replaced.every(isString))) &&
    (value.shortWindow === undefined ||
      (isString(value.shortWindow) && VALID_SHORT_WINDOWS.has(value.shortWindow))) &&
    (value.moreOpen === undefined || isBoolean(value.moreOpen)) &&
    (value.changingPlanId === undefined || isString(value.changingPlanId)) &&
    (value.accountId === undefined || isString(value.accountId)) &&
    (value.transferAccountId === undefined || isString(value.transferAccountId))
  );
}

function isValidEnds(value: unknown): value is Ends {
  return (
    isRecord(value) &&
    (value.mode === "never" || value.mode === "after" || value.mode === "on_date") &&
    isString(value.count) &&
    isString(value.date)
  );
}

function isValidAdjustmentDraft(
  value: unknown,
): value is SavingsAdjustmentModalDraftSnapshot {
  if (!isRecord(value)) return false;
  return (
    isString(value.mode) &&
    VALID_ADJ_MODES.has(value.mode) &&
    isString(value.date) &&
    isString(value.amount) &&
    isString(value.note) &&
    (value.accountId === undefined || isString(value.accountId))
  );
}

function isValidTemplateDraft(value: unknown): value is TemplateModalDraftSnapshot {
  if (!isRecord(value)) return false;
  return (
    isString(value.label) &&
    isString(value.baseKind) &&
    VALID_BASE_KINDS.has(value.baseKind) &&
    isBoolean(value.isSavings) &&
    isString(value.schedule) &&
    VALID_SCHEDULES.has(value.schedule) &&
    isString(value.name) &&
    isString(value.subtitle) &&
    isString(value.amount) &&
    isString(value.categoryId) &&
    isString(value.frequencyMonths) &&
    isString(value.totalMonths) &&
    (value.startPaused === undefined || isBoolean(value.startPaused)) &&
    (value.requireConfirmation === undefined || isBoolean(value.requireConfirmation)) &&
    (value.accountId === undefined || value.accountId === null || isString(value.accountId)) &&
    (value.transferAccountId === undefined || isString(value.transferAccountId))
  );
}

export function parseModalRecoverySnapshot(
  raw: string | null,
): ModalRecoverySnapshot | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.version !== MODAL_RECOVERY_VERSION) return null;
  if (typeof parsed.savedAt !== "number" || !Number.isFinite(parsed.savedAt)) {
    return null;
  }
  if (!isString(parsed.view) || !VALID_VIEWS.has(parsed.view)) return null;
  if (!isNonEmptyString(parsed.periodId)) return null;

  const base: SnapshotBase = {
    version: MODAL_RECOVERY_VERSION,
    savedAt: parsed.savedAt,
    view: parsed.view as RecoveryViewId,
    periodId: parsed.periodId,
  };

  if (parsed.modal === "entry") {
    if (!isValidEntryDraft(parsed.draft)) return null;
    if (parsed.mode === "create") {
      return { ...base, modal: "entry", mode: "create", draft: parsed.draft };
    }
    if (parsed.mode === "edit") {
      if (!isRecord(parsed.editingTarget)) return null;
      const { entryId, periodId, date } = parsed.editingTarget;
      if (!isNonEmptyString(entryId) || !isNonEmptyString(periodId) || !isNonEmptyString(date)) {
        return null;
      }
      return {
        ...base,
        modal: "entry",
        mode: "edit",
        editingTarget: { entryId, periodId, date },
        draft: parsed.draft,
      };
    }
    return null;
  }

  if (parsed.modal === "savings_adjustment") {
    if (!isValidAdjustmentDraft(parsed.draft)) return null;
    if (parsed.mode === "create") {
      return {
        ...base,
        modal: "savings_adjustment",
        mode: "create",
        draft: parsed.draft,
      };
    }
    if (parsed.mode === "edit" && isNonEmptyString(parsed.editingAdjustmentId)) {
      return {
        ...base,
        modal: "savings_adjustment",
        mode: "edit",
        editingAdjustmentId: parsed.editingAdjustmentId,
        draft: parsed.draft,
      };
    }
    return null;
  }

  if (parsed.modal === "template") {
    if (!isValidTemplateDraft(parsed.draft)) return null;
    if (parsed.mode === "create") {
      return { ...base, modal: "template", mode: "create", draft: parsed.draft };
    }
    if (parsed.mode === "edit" && isNonEmptyString(parsed.editingTemplateId)) {
      return {
        ...base,
        modal: "template",
        mode: "edit",
        editingTemplateId: parsed.editingTemplateId,
        draft: parsed.draft,
      };
    }
    return null;
  }

  return null;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readModalRecoverySnapshot(
  storage?: StorageLike | null,
): ModalRecoverySnapshot | null {
  const store = storage !== undefined ? storage : defaultStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(MODAL_RECOVERY_STORAGE_KEY);
    if (!raw) return null;
    const snapshot = parseModalRecoverySnapshot(raw);
    if (!snapshot) {
      store.removeItem(MODAL_RECOVERY_STORAGE_KEY);
      return null;
    }
    return snapshot;
  } catch {
    return null;
  }
}

export function writeModalRecoverySnapshot(
  snapshot: ModalRecoverySnapshot,
  storage?: StorageLike | null,
): void {
  const store = storage !== undefined ? storage : defaultStorage();
  if (!store) return;
  try {
    store.setItem(MODAL_RECOVERY_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota/privacy failures.
  }
}

export function clearModalRecoverySnapshot(
  storage?: StorageLike | null,
): void {
  const store = storage !== undefined ? storage : defaultStorage();
  if (!store) return;
  try {
    store.removeItem(MODAL_RECOVERY_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}
