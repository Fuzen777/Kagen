import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  BookmarkPlus,
  ChevronRight,
  Copy,
  CircleCheck,
  PauseCircle,
  PiggyBank,
  PlayCircle,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import type {
  Account,
  CancelReminder,
  Category,
  Entry,
  EntryKind,
  EntryPatch,
  EntrySchedule,
  OccurrenceView,
  OverridePatch,
  SavingsDirection,
  SavingsSummaryView,
  Template,
} from "../types.ts";
import { categoryType, firstExpenseCategoryId, typeToEntryKind } from "../categoryTypes.ts";
import {
  baseCashflowKind,
  entryKindToggleLabel,
  estimateSavingsAfterWithdrawal,
  isTransferKind,
  toEntryKind,
} from "../savingsHelpers.ts";
import {
  computeUpcomingRenewals,
  formatReminderPreview,
} from "../reminderHelpers.ts";
import type { EntryDraft } from "../entryDraft.ts";
import type { EntryModalDraftSnapshot, ShortWindow } from "../modalRecovery.ts";
import {
  buildRecentVariantsForTitle,
  buildTitleSuggestions,
  inferAutoCategory,
  type EntrySuggestion,
} from "../entrySuggestions.ts";
import {
  CHECKING_ID,
  FIRST_SAVINGS_ID,
  accountName,
  hasAccountChoice,
  transferLabel,
  transferSides,
} from "../accounts.ts";
import { exactMoneyTooltip, fmtMoney, minorToInput, readAmountField, todayIso } from "../format.ts";
import { CategoryIcon, resolveCategoryColor } from "../icons.tsx";
import { entryLabel } from "../notificationTargets.ts";
import { canResume, isRulePaused } from "../pauseHelpers.ts";
import {
  endsFromDate,
  findRunningPlans,
  replacesText,
  resolveEnds,
  type Ends,
} from "../planHelpers.ts";
import {
  canPayEarly,
  canPayLate,
  confirmFrom,
  confirmLabel,
  earlyLabel,
  lateLabel,
} from "../paymentHelpers.ts";
import { determineTemplateFocusTarget, templateDisplayLabel } from "../templateHelpers.ts";
import {
  applyLeadingSignShortcut,
  resolveFallbackExpenseCategoryId,
  resolveIncomeCategoryId,
} from "../leadingSign.ts";
import { AccountPicker, type AccountChoice } from "./AccountPicker.tsx";
import { AmountInput } from "./AmountInput.tsx";
import { EndsField } from "./EndsField.tsx";
import { OptionToggle } from "./OptionToggle.tsx";
import { PlanPreview } from "./PlanPreview.tsx";

export type EditScope = "this_period" | "forward" | "all_details";

type Field =
  | "template"
  | "scope"
  | "type"
  | "title"
  | "subtitle"
  | "variants"
  | "amount"
  | "date"
  | "frequency"
  | "ends"
  | "reminder"
  | "instalments"
  | "category"
  | "account"
  | "confirmation"
  | "paused";

const SHORT_FIELDS: Record<ShortWindow, readonly Field[]> = {
  change_plan: ["subtitle", "amount", "date", "ends"],
  this_period: ["amount", "date"],
  forward: ["amount", "date"],
  reminder: ["reminder"],
  duplicate: ["title", "subtitle", "amount", "date"],
  delete: [],
};

/** What More Options never adds, because it makes no sense for the action. */
const NEVER_SHOWN: Partial<Record<ShortWindow, readonly Field[]>> = {
  change_plan: ["template", "type", "variants", "paused"],
};

interface Props {
  open: boolean;
  currency: string;
  wholeUnitsOnly?: boolean;
  activePeriodId: string;
  activePeriodLabel: string;
  categories: Category[];
  templates: Template[];
  historyEntries?: Entry[];
  accounts: readonly Account[];
  mainAccountId: string;
  /** The savings account transfers use until another one is picked. */
  savingsAccountId?: string;
  savingsByAccount?: Readonly<Record<string, SavingsSummaryView>>;
  editingOccurrence: OccurrenceView | null;
  editingBaseEntry: Entry | null;
  seriesEntries: Entry[];
  initialTemplate?: Template | null;
  initialDraft?: EntryDraft | null;
  defaultKind?: EntryKind;
  /** What a Savings entry starts as: a deposit, unless Settings says otherwise. */
  savingsDirection?: SavingsDirection;
  initialScope?: EditScope;
  focusAmount?: boolean;
  initialConfirmDelete?: boolean;
  initialOpenReminder?: boolean;
  /** Opens with only what one action needs, and the rest behind More Options. */
  shortWindow?: ShortWindow | null;
  /** The subscription a new plan takes over from. */
  changingPlan?: Entry | null;
  previewPlan?: (plan: Entry) => Promise<OccurrenceView[]>;
  recoveredDraft?: EntryModalDraftSnapshot | null;
  onDraftChange?: (draft: EntryModalDraftSnapshot) => void;
  onClose: () => void;
  onDuplicateCurrent?: () => void;
  onSaveCurrentAsTemplate?: () => void;
  /** `replaced` lists the subscriptions the new entry takes over from. */
  onCreate: (entry: Entry, replaced: string[]) => Promise<void>;
  onUpdateOneTime: (entry: Entry) => Promise<void>;
  onApplyScopeEdit: (
    scope: EditScope,
    occurrence: OccurrenceView,
    overridePatch: OverridePatch,
    forwardPatch: EntryPatch,
    detailsOnly: { name: string; categoryId: string },
  ) => Promise<void>;
  onToggleSkip: (occurrence: OccurrenceView, skipped: boolean) => Promise<void>;
  onPayEarly?: (occurrence: OccurrenceView) => void;
  onPayLate?: (occurrence: OccurrenceView) => void;
  onConfirmOnDate?: (occurrence: OccurrenceView) => void;
  onPauseRule?: (occurrence: OccurrenceView) => Promise<void>;
  onPausePeriod?: (occurrence: OccurrenceView) => Promise<void>;
  onResumeRule?: (occurrence: OccurrenceView) => Promise<void>;
  onClearOverride: (occurrence: OccurrenceView) => Promise<void>;
  onDelete: (entryId: string) => Promise<void>;
  onDeleteSeries: (seriesId: string) => Promise<void>;
  onSelectHistoryVersion: (entry: Entry) => void;
}

export function EntryModal({
  open,
  currency,
  wholeUnitsOnly = false,
  activePeriodLabel,
  categories,
  templates,
  historyEntries = [],
  accounts,
  mainAccountId,
  savingsAccountId = FIRST_SAVINGS_ID,
  savingsByAccount = {},
  editingOccurrence,
  editingBaseEntry,
  seriesEntries,
  initialTemplate = null,
  initialDraft = null,
  defaultKind = "expense",
  savingsDirection,
  initialScope,
  focusAmount = false,
  initialConfirmDelete = false,
  initialOpenReminder = false,
  shortWindow = null,
  changingPlan = null,
  previewPlan,
  recoveredDraft = null,
  onDraftChange,
  onClose,
  onDuplicateCurrent,
  onSaveCurrentAsTemplate,
  onCreate,
  onUpdateOneTime,
  onApplyScopeEdit,
  onToggleSkip,
  onPayEarly,
  onPayLate,
  onConfirmOnDate,
  onPauseRule,
  onPausePeriod,
  onResumeRule,
  onClearOverride,
  onDelete,
  onDeleteSeries,
  onSelectHistoryVersion,
}: Props) {
  const isEditing = editingOccurrence !== null;
  const isRecurring =
    editingOccurrence !== null &&
    (editingOccurrence.schedule === "recurring" ||
      editingOccurrence.schedule === "instalment");
  const hasHistory = isEditing && seriesEntries.length > 1;
  const [moreOpen, setMoreOpen] = useState(recoveredDraft?.moreOpen ?? false);
  const shows = (field: Field) =>
    !shortWindow ||
    SHORT_FIELDS[shortWindow].includes(field) ||
    (moreOpen && !NEVER_SHOWN[shortWindow]?.includes(field));
  /** Everything the full window has, once More Options is open. */
  const isFull = !shortWindow || (moreOpen && shortWindow !== "change_plan");

  const activeCategories = categories.filter((c) => !c.archived);
  const defaultCat = firstExpenseCategoryId(activeCategories);

  const initialSeriesTotalMonths =
    (editingBaseEntry?.instalmentOffset ?? 0) + (editingBaseEntry?.totalMonths ?? 4);

  const initialValidDraftCategory =
    initialDraft?.categoryId &&
    activeCategories.some((c) => c.id === initialDraft.categoryId)
      ? initialDraft.categoryId
      : defaultCat;

  const initialValidTplCategory =
    initialTemplate?.categoryId &&
    activeCategories.some((c) => c.id === initialTemplate.categoryId)
      ? initialTemplate.categoryId
      : defaultCat;

  const initialRawKind: EntryKind =
    editingOccurrence?.kind ?? initialDraft?.kind ?? initialTemplate?.kind ?? defaultKind;
  const [baseKind, setBaseKind] = useState<"expense" | "income">(
    recoveredDraft?.baseKind ?? baseCashflowKind(initialRawKind),
  );
  const [isSavings, setIsSavings] = useState<boolean>(
    recoveredDraft?.isSavings ?? isTransferKind(initialRawKind),
  );
  const kind: EntryKind = toEntryKind(baseKind, isSavings);
  const [schedule, setSchedule] = useState<EntrySchedule>(
    recoveredDraft?.schedule ??
      editingOccurrence?.schedule ??
      initialDraft?.schedule ??
      initialTemplate?.schedule ??
      "one_time",
  );
  const [scope, setScope] = useState<EditScope>(
    recoveredDraft?.scope ??
      initialScope ??
      (editingOccurrence?.overridden ? "this_period" : "forward"),
  );
  const [name, setName] = useState(
    recoveredDraft?.name ??
      editingOccurrence?.name ??
      initialDraft?.name ??
      initialTemplate?.name ??
      "",
  );
  const [subtitle, setSubtitle] = useState(
    recoveredDraft?.subtitle ??
      editingOccurrence?.subtitle ??
      initialDraft?.subtitle ??
      initialTemplate?.subtitle ??
      "",
  );
  const [amount, setAmount] = useState(
    recoveredDraft !== null
      ? recoveredDraft.amount
      : editingOccurrence
        ? minorToInput(editingOccurrence.amountMinor, wholeUnitsOnly)
        : initialDraft
          ? initialDraft.amountMinor > 0
            ? minorToInput(initialDraft.amountMinor, wholeUnitsOnly)
            : ""
          : initialTemplate?.amountMinor !== undefined &&
              initialTemplate?.amountMinor !== null &&
              initialTemplate.amountMinor > 0
            ? minorToInput(initialTemplate.amountMinor, wholeUnitsOnly)
            : "",
  );
  // The stored amount the field was last filled with, which may hold decimals that the currency doesn't show.
  const [filledAmountMinor, setFilledAmountMinor] = useState<number | null>(
    editingOccurrence?.amountMinor ?? initialDraft?.amountMinor ?? initialTemplate?.amountMinor ?? null,
  );
  const [date, setDate] = useState(
    recoveredDraft?.date ??
      (scope === "forward" ? editingOccurrence?.dueDate : undefined) ??
      editingOccurrence?.date ??
      initialDraft?.date ??
      todayIso(),
  );
  // A payment given another date keeps it to itself: the rule goes by when it is due.
  const changeScope = (next: EditScope) => {
    if (editingOccurrence?.dueDate) {
      const own = editingOccurrence.date;
      const due = editingOccurrence.dueDate;
      if (next === "forward" && date === own) setDate(due);
      if (next !== "forward" && date === due) setDate(own);
    }
    setScope(next);
  };
  const recoveredCategoryId =
    recoveredDraft !== null
      ? recoveredDraft.isSavings
        ? "savings"
        : activeCategories.some((c) => c.id === recoveredDraft.categoryId)
          ? recoveredDraft.categoryId
          : null
      : null;
  const [categoryId, setCategoryId] = useState(
    recoveredCategoryId ??
      (isTransferKind(initialRawKind)
        ? "savings"
        : (editingOccurrence?.categoryId ??
            (initialDraft ? initialValidDraftCategory : initialValidTplCategory))),
  );
  const [account, setAccount] = useState<AccountChoice>(() => {
    const source = recoveredDraft ?? editingBaseEntry ?? initialDraft ?? initialTemplate;
    return {
      accountId: source?.accountId ?? (isEditing ? CHECKING_ID : mainAccountId),
      transferAccountId:
        source?.transferAccountId ?? (isEditing ? FIRST_SAVINGS_ID : savingsAccountId),
    };
  });
  const hasChoice = hasAccountChoice(accounts);
  /** The savings account this moves money to or from, whose balance is shown beside it. */
  const sides = useMemo(
    () => transferSides({ kind, ...account, accountId: account.accountId ?? undefined }),
    [kind, account],
  );
  const poolId = savingsByAccount[sides.to] ? sides.to : sides.from;
  const pool = savingsByAccount[poolId] ?? null;
  const [frequencyMonths, setFrequencyMonths] = useState(
    recoveredDraft !== null
      ? recoveredDraft.frequencyMonths
      : editingBaseEntry?.frequencyMonths
        ? String(editingBaseEntry.frequencyMonths)
        : initialDraft?.schedule === "recurring"
          ? String(initialDraft.frequencyMonths ?? 1)
          : initialTemplate?.schedule === "recurring"
            ? initialTemplate.frequencyMonths
              ? String(initialTemplate.frequencyMonths)
              : ""
            : "1",
  );
  const [ends, setEnds] = useState<Ends>(
    recoveredDraft?.ends ??
      endsFromDate(
        recoveredDraft?.endDate ?? editingBaseEntry?.endDate ?? initialDraft?.endDate,
      ),
  );
  const editedDueDate = editingOccurrence?.dueDate ?? editingOccurrence?.date;
  // Payments fall on the days of the rule, unless its date is being changed here.
  const resolvedEnds = resolveEnds(
    ends,
    editingBaseEntry && isRecurring && date === editedDueDate ? editingBaseEntry.date : date,
    date,
    Math.max(1, Number(frequencyMonths) || 1),
  );
  const endDate = resolvedEnds.endDate ?? "";
  const [replaced, setReplaced] = useState<readonly string[]>(
    recoveredDraft?.replaced ?? [],
  );
  const [totalMonths, setTotalMonths] = useState(
    recoveredDraft !== null
      ? recoveredDraft.totalMonths
      : editingBaseEntry
        ? String(initialSeriesTotalMonths)
        : initialDraft?.schedule === "instalment"
          ? String(initialDraft.totalMonths ?? 4)
          : initialTemplate?.schedule === "instalment"
            ? initialTemplate.totalMonths
              ? String(initialTemplate.totalMonths)
              : ""
            : String(initialSeriesTotalMonths),
  );
  const existingReminder = editingBaseEntry?.cancelReminder ?? null;
  const [reminderEnabled, setReminderEnabled] = useState(
    recoveredDraft?.reminderEnabled ?? (initialOpenReminder || Boolean(existingReminder)),
  );
  const [reminderPanelOpen, setReminderPanelOpen] = useState(
    recoveredDraft?.reminderPanelOpen ?? (initialOpenReminder || Boolean(existingReminder)),
  );
  const [reminderMode, setReminderMode] = useState<"before_renewal" | "custom_date">(
    recoveredDraft?.reminderMode ??
      (existingReminder?.remindOnDate && !existingReminder?.targetRenewalDate
        ? "custom_date"
        : "before_renewal"),
  );
  const [reminderLeadDays, setReminderLeadDays] = useState(
    recoveredDraft?.reminderLeadDays ?? String(existingReminder?.leadDays ?? 5),
  );
  const [reminderTargetRenewal, setReminderTargetRenewal] = useState(
    recoveredDraft?.reminderTargetRenewal ?? (existingReminder?.targetRenewalDate ?? ""),
  );
  const [reminderCustomDate, setReminderCustomDate] = useState(
    recoveredDraft?.reminderCustomDate ?? (existingReminder?.remindOnDate ?? ""),
  );
  const [reminderNote, setReminderNote] = useState(
    recoveredDraft?.reminderNote ?? (existingReminder?.note ?? ""),
  );
  const [paused, setPaused] = useState<boolean>(
    recoveredDraft?.paused ??
      (isEditing ? Boolean(editingBaseEntry?.paused) : Boolean(initialTemplate?.startPaused)),
  );
  const [requireConfirmation, setRequireConfirmation] = useState<boolean>(
    recoveredDraft?.requireConfirmation ??
      (isEditing
        ? Boolean(editingBaseEntry?.confirmFrom)
        : Boolean(initialDraft?.requireConfirmation ?? initialTemplate?.requireConfirmation)),
  );
  const canResumeRule =
    isRecurring &&
    Boolean(
      (editingOccurrence && canResume(editingOccurrence, todayIso())) ||
        isRulePaused(editingBaseEntry?.pauseRanges, todayIso()),
    );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(initialConfirmDelete);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [showAllDropdown, setShowAllDropdown] = useState(false);
  const [showAllVariants, setShowAllVariants] = useState(false);
  const [categoryLockedByUser, setCategoryLockedByUser] = useState(
    isEditing ||
      Boolean(recoveredDraft) ||
      Boolean(initialDraft) ||
      Boolean(initialTemplate?.categoryId),
  );
  const [autoCategoryActive, setAutoCategoryActive] = useState(false);
  // Until the type is chosen by hand, it follows the category. Add Entry from the Savings tab already chose it.
  const [typeLockedByUser, setTypeLockedByUser] = useState(
    isEditing ||
      Boolean(recoveredDraft) ||
      (!initialDraft && !initialTemplate && isTransferKind(defaultKind)),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const totalMonthsRef = useRef<HTMLInputElement | null>(null);
  const frequencyMonthsRef = useRef<HTMLInputElement | null>(null);
  const incomeCatId = resolveIncomeCategoryId(categories);
  const lastExpenseCatRef = useRef<string>(
    initialRawKind === "expense" &&
      editingOccurrence &&
      editingOccurrence.categoryId !== incomeCatId &&
      editingOccurrence.categoryId !== "savings"
      ? editingOccurrence.categoryId
      : initialDraft?.kind === "expense" &&
          initialDraft.categoryId !== incomeCatId &&
          initialDraft.categoryId !== "savings"
        ? initialDraft.categoryId
        : resolveFallbackExpenseCategoryId(activeCategories, incomeCatId),
  );
  const lastNonSavingsCatRef = useRef<string>(
    !isTransferKind(initialRawKind) &&
      (editingOccurrence?.categoryId ??
        (initialDraft ? initialValidDraftCategory : initialValidTplCategory)) !== "savings"
      ? (editingOccurrence?.categoryId ??
          (initialDraft ? initialValidDraftCategory : initialValidTplCategory))
      : resolveFallbackExpenseCategoryId(activeCategories, incomeCatId),
  );

  useEffect(() => {
    if (!open || !onDraftChange) return;
    onDraftChange({
      baseKind,
      isSavings,
      schedule,
      scope,
      name,
      subtitle,
      amount,
      date,
      categoryId,
      frequencyMonths,
      endDate,
      ends,
      replaced: [...replaced],
      totalMonths,
      reminderEnabled,
      reminderPanelOpen,
      reminderMode,
      reminderLeadDays,
      reminderTargetRenewal,
      reminderCustomDate,
      reminderNote,
      paused,
      requireConfirmation,
      shortWindow: shortWindow ?? undefined,
      moreOpen,
      changingPlanId: changingPlan?.id,
      accountId: account.accountId ?? undefined,
      transferAccountId: account.transferAccountId,
    });
  }, [
    open,
    onDraftChange,
    baseKind,
    isSavings,
    schedule,
    scope,
    name,
    subtitle,
    amount,
    date,
    categoryId,
    frequencyMonths,
    endDate,
    ends,
    replaced,
    totalMonths,
    reminderEnabled,
    reminderPanelOpen,
    reminderMode,
    reminderLeadDays,
    reminderTargetRenewal,
    reminderCustomDate,
    reminderNote,
    paused,
    requireConfirmation,
    shortWindow,
    moreOpen,
    changingPlan,
    account,
  ]);

  useEffect(() => {
    if (!open || isEditing || focusAmount) return;
    if (changingPlan) {
      subtitleInputRef.current?.focus();
      return;
    }
    if (initialTemplate) {
      const target = determineTemplateFocusTarget(initialTemplate);
      window.requestAnimationFrame(() => {
        if (target === "title") nameInputRef.current?.focus();
        else if (target === "amount") amountInputRef.current?.focus();
        else if (target === "instalments") totalMonthsRef.current?.focus();
        else if (target === "frequency") frequencyMonthsRef.current?.focus();
      });
      return;
    }
    nameInputRef.current?.focus();
  }, [open, isEditing, focusAmount, initialTemplate, changingPlan]);

  const replaceable = useMemo(
    () =>
      isEditing || changingPlan || schedule !== "recurring"
        ? []
        : findRunningPlans(historyEntries, name, kind, date),
    [isEditing, changingPlan, schedule, historyEntries, name, kind, date],
  );

  const upcomingRenewals = useMemo(() => {
    if (schedule !== "recurring") return [];
    const freq = Math.max(1, Number(frequencyMonths) || 1);
    const list = computeUpcomingRenewals(
      date,
      freq,
      endDate || null,
      todayIso(),
      6,
    );
    if (reminderTargetRenewal && !list.includes(reminderTargetRenewal)) {
      return [reminderTargetRenewal, ...list];
    }
    return list;
  }, [schedule, date, frequencyMonths, endDate, reminderTargetRenewal]);

  const effectiveTargetRenewal = reminderTargetRenewal || upcomingRenewals[0] || "";

  const historyRows = useMemo(() => {
    const asc = [...seriesEntries].sort(
      (a, b) =>
        (a.seriesVersion ?? 1) - (b.seriesVersion ?? 1) || a.date.localeCompare(b.date),
    );
    const enriched = asc.map((entry, idx) => {
      const prev = idx > 0 ? asc[idx - 1] : null;
      const deltaMinor = prev ? entry.amountMinor - prev.amountMinor : null;
      return { entry, deltaMinor };
    });
    return enriched.reverse();
  }, [seriesEntries]);

  const titleSuggestions = useMemo(
    () =>
      isEditing || changingPlan
        ? []
        : buildTitleSuggestions(name, templates, historyEntries),
    [isEditing, changingPlan, name, templates, historyEntries],
  );
  const visibleSuggestions = useMemo(
    () => (showAllDropdown ? titleSuggestions : titleSuggestions.slice(0, 3)),
    [titleSuggestions, showAllDropdown],
  );
  const hiddenSuggestionCount = Math.max(0, titleSuggestions.length - visibleSuggestions.length);
  const showDropdown = !isEditing && dropdownOpen && visibleSuggestions.length > 0;

  const recentVariants = useMemo(
    () => (isEditing ? [] : buildRecentVariantsForTitle(name, historyEntries)),
    [isEditing, name, historyEntries],
  );
  const visibleVariants = useMemo(
    () => (showAllVariants ? recentVariants : recentVariants.slice(0, 3)),
    [recentVariants, showAllVariants],
  );
  const hiddenVariantCount = Math.max(0, recentVariants.length - visibleVariants.length);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showDropdown) {
          setDropdownOpen(false);
          setHighlightedIndex(-1);
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, showDropdown, onClose]);

  if (!open) return null;

  const deleteChoices = editingOccurrence && (hasHistory ? (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await onDelete(editingOccurrence.entryId);
                            onClose();
                          }}
                          className="kg-focus h-9 cursor-pointer rounded-lg bg-[var(--kg-red-soft)] px-3 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
                        >
                          This Version
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteSeries(editingOccurrence.seriesId);
                            onClose();
                          }}
                          className="kg-focus h-9 cursor-pointer rounded-lg bg-[var(--kg-red-soft)] px-3 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
                        >
                          Entire Series
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDelete(editingOccurrence.entryId);
                          onClose();
                        }}
                        className="kg-focus h-9 cursor-pointer rounded-lg bg-[var(--kg-red-soft)] px-3 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
                      >
                        Confirm Delete
                      </button>
                    ));

  const windowTitle =
    shortWindow === "change_plan"
      ? "Change Plan"
      : shortWindow === "this_period"
        ? "Edit This Period"
        : shortWindow === "forward"
          ? "Edit From This Period Onward"
          : shortWindow === "reminder"
            ? existingReminder
              ? "Edit Cancel Reminder"
              : "Set Cancel Reminder"
            : shortWindow === "delete"
              ? isRecurring
                ? "Delete Rule"
                : "Delete Entry"
              : isEditing
                ? "Edit Entry"
                : initialDraft || shortWindow === "duplicate"
                  ? "Duplicate Entry"
                  : "Add Entry";

  const typedAmount = readAmountField(amount, filledAmountMinor, wholeUnitsOnly);
  const draftAmount = typedAmount.ok ? (typedAmount.minor ?? 0) : 0;

  /** Picks a category, by hand or from the title, along with the type it stands for. */
  const pickCategory = (nextId: string) => {
    const picked = activeCategories.find((c) => c.id === nextId);
    const nextKind =
      picked && !typeLockedByUser
        ? typeToEntryKind(categoryType(picked), savingsDirection)
        : kind;
    setBaseKind(baseCashflowKind(nextKind));
    setIsSavings(isTransferKind(nextKind));
    if (isTransferKind(nextKind)) {
      setCategoryId("savings");
      setReminderEnabled(false);
      setReminderPanelOpen(false);
      return;
    }
    setCategoryId(nextId);
    if (nextId !== "savings") lastNonSavingsCatRef.current = nextId;
    if (nextKind === "expense" && nextId !== incomeCatId) lastExpenseCatRef.current = nextId;
  };

  const applyTemplate = (tplId: string) => {
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    const tplIsSavings = isTransferKind(tpl.kind);
    setBaseKind(baseCashflowKind(tpl.kind));
    setIsSavings(tplIsSavings);
    setSchedule(tpl.schedule);
    setName(tpl.name);
    setSubtitle(tpl.subtitle ?? "");
    if (tplIsSavings) {
      setCategoryId("savings");
      setReminderEnabled(false);
      setReminderPanelOpen(false);
      setCategoryLockedByUser(true);
      setAutoCategoryActive(false);
    } else if (tpl.categoryId && activeCategories.some((c) => c.id === tpl.categoryId)) {
      setCategoryId(tpl.categoryId);
      if (tpl.categoryId !== "savings") {
        lastNonSavingsCatRef.current = tpl.categoryId;
      }
      setCategoryLockedByUser(true);
      setAutoCategoryActive(false);
    }
    setFilledAmountMinor(tpl.amountMinor);
    setAmount(
      tpl.amountMinor !== null && tpl.amountMinor > 0
        ? minorToInput(tpl.amountMinor, wholeUnitsOnly)
        : "",
    );
    if (tpl.schedule === "recurring") {
      setFrequencyMonths(tpl.frequencyMonths ? String(tpl.frequencyMonths) : "");
    }
    if (tpl.schedule === "instalment") {
      setTotalMonths(tpl.totalMonths ? String(tpl.totalMonths) : "");
    }
    setPaused(Boolean(tpl.startPaused));
    setRequireConfirmation(Boolean(tpl.requireConfirmation));
    setAccount({
      accountId: tpl.accountId ?? mainAccountId,
      transferAccountId: tpl.transferAccountId ?? savingsAccountId,
    });
    const target = determineTemplateFocusTarget(tpl);
    if (target) {
      window.requestAnimationFrame(() => {
        if (target === "title") nameInputRef.current?.focus();
        else if (target === "amount") amountInputRef.current?.focus();
        else if (target === "instalments") totalMonthsRef.current?.focus();
        else if (target === "frequency") frequencyMonthsRef.current?.focus();
      });
    }
  };

  const applySuggestion = (item: EntrySuggestion) => {
    if (item.source === "template" && item.templateId) {
      setDropdownOpen(false);
      setHighlightedIndex(-1);
      setShowAllDropdown(false);
      setAutoCategoryActive(false);
      applyTemplate(item.templateId);
      return;
    }

    const itemIsSavings = isTransferKind(item.kind);
    setBaseKind(baseCashflowKind(item.kind));
    setIsSavings(itemIsSavings);
    setSchedule(item.schedule);
    setName(item.name);
    setSubtitle(item.subtitle ?? "");
    setFilledAmountMinor(item.amountMinor);
    setAmount(
      item.amountMinor !== null && item.amountMinor > 0
        ? minorToInput(item.amountMinor, wholeUnitsOnly)
        : "",
    );
    setAccount({
      accountId: item.accountId ?? CHECKING_ID,
      transferAccountId: item.transferAccountId ?? FIRST_SAVINGS_ID,
    });
    if (item.schedule === "recurring") {
      setFrequencyMonths(String(item.frequencyMonths ?? 1));
    }
    if (item.schedule === "instalment") {
      setTotalMonths(String(item.totalMonths ?? 4));
    }
    if (itemIsSavings) {
      setCategoryId("savings");
      setReminderEnabled(false);
      setReminderPanelOpen(false);
      setAutoCategoryActive(false);
    } else if (activeCategories.some((c) => c.id === item.categoryId)) {
      setCategoryId(item.categoryId);
      if (item.categoryId !== "savings") {
        lastNonSavingsCatRef.current = item.categoryId;
      }
      if (item.kind === "expense" && item.categoryId !== incomeCatId) {
        lastExpenseCatRef.current = item.categoryId;
      }
      if (!categoryLockedByUser) {
        setAutoCategoryActive(true);
      }
    }
    setDropdownOpen(false);
    setHighlightedIndex(-1);
    setShowAllDropdown(false);
  };

  const handleTitleChange = (next: string) => {
    setName(next);
    setShowAllDropdown(false);
    setShowAllVariants(false);
    setHighlightedIndex(-1);
    if (isEditing || changingPlan) return;

    const trimmed = next.trim();
    setDropdownOpen(trimmed.length > 0);
    if (!categoryLockedByUser && (!typeLockedByUser || kind === "expense")) {
      const inferred = trimmed
        ? inferAutoCategory(trimmed, historyEntries, activeCategories)
        : null;
      if (inferred) pickCategory(inferred);
      else if (autoCategoryActive) pickCategory(defaultCat);
      setAutoCategoryActive(inferred !== null);
    }
  };

  const buildNewEntry = (amountMinor: number, cancelReminder: CancelReminder | null): Entry => ({
      id: "",
      seriesId: "",
      kind,
      schedule,
      name: name.trim(),
      subtitle: subtitle.trim() || null,
      categoryId: isSavings ? "savings" : categoryId,
      accountId: account.accountId ?? mainAccountId,
      transferAccountId: account.transferAccountId,
      amountMinor,
      date,
      frequencyMonths:
        schedule === "recurring" ? Math.max(1, Number(frequencyMonths) || 1) : null,
      endDate: schedule === "recurring" && endDate ? endDate : null,
      totalMonths:
        schedule === "instalment" ? Math.max(2, Number(totalMonths) || 2) : null,
      cancelReminder,
      paused: schedule === "one_time" ? paused : false,
      pauseRanges:
        schedule !== "one_time" && paused ? [{ from: date, to: null }] : [],
      confirmFrom: confirmFrom(
        requireConfirmation && !isSavings,
        null,
        schedule,
        date,
        todayIso(),
      ),
      updatedAt: 0,
    });

  /** A problem in a field that isn't shown opens More Options, so it can be fixed. */
  const fail = (message: string, field: Field) => {
    setError(message);
    if (!shows(field)) setMoreOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (shortWindow === "delete") return;
    const trimmedName = name.trim();
    const normalizedSubtitle = subtitle.trim() || null;
    const evalRes = readAmountField(amount, filledAmountMinor, wholeUnitsOnly);
    const amountMinor = evalRes.ok && evalRes.minor !== null ? evalRes.minor : 0;

    if (!trimmedName) {
      fail("Enter a name for this entry.", "title");
      return;
    }
    if (amount.trim() && !evalRes.ok) {
      fail(evalRes.error === "Division by zero" ? "Cannot divide by zero." : "Enter a valid amount expression.", "amount");
      return;
    }
    if (amountMinor <= 0) {
      fail("Enter an amount greater than zero.", "amount");
      return;
    }
    if (schedule === "instalment" && (!isRecurring || scope === "forward")) {
      const parsedTotal = Number(totalMonths);
      if (!Number.isFinite(parsedTotal) || parsedTotal < 2) {
        fail("Enter at least 2 instalments.", "instalments");
        return;
      }
    }
    if (schedule === "recurring" && (!isRecurring || scope === "forward")) {
      const parsedFreq = Number(frequencyMonths);
      if (!Number.isFinite(parsedFreq) || parsedFreq < 1) {
        fail("Enter a frequency of at least 1 month.", "frequency");
        return;
      }
      if (resolvedEnds.error) {
        fail(resolvedEnds.error, "ends");
        return;
      }
      if (reminderEnabled) {
        if (reminderMode === "before_renewal" && !effectiveTargetRenewal) {
          fail("Choose a target renewal date for the cancel reminder.", "reminder");
          return;
        }
        if (reminderMode === "custom_date" && !reminderCustomDate.trim()) {
          fail("Choose a date for the cancel reminder.", "reminder");
          return;
        }
      }
    }

    const resolvedCategoryId = isSavings ? "savings" : categoryId;
    const builtCancelReminder: CancelReminder | null =
      !isSavings && schedule === "recurring" && reminderEnabled
        ? reminderMode === "custom_date"
          ? {
              targetRenewalDate: null,
              leadDays: null,
              remindOnDate: reminderCustomDate.trim(),
              snoozedUntil:
                existingReminder?.remindOnDate === reminderCustomDate.trim()
                  ? existingReminder.snoozedUntil ?? null
                  : null,
              note: reminderNote.trim() || null,
            }
          : {
              targetRenewalDate: effectiveTargetRenewal,
              leadDays: Math.max(0, Math.min(90, Number(reminderLeadDays) || 0)),
              remindOnDate: null,
              snoozedUntil:
                existingReminder?.targetRenewalDate === effectiveTargetRenewal &&
                (existingReminder.leadDays ?? 0) ===
                  Math.max(0, Math.min(90, Number(reminderLeadDays) || 0))
                  ? existingReminder.snoozedUntil ?? null
                  : null,
              note: reminderNote.trim() || null,
            }
        : null;

    setSaving(true);
    setError(null);
    try {
      if (!isEditing) {
        await onCreate(
          buildNewEntry(amountMinor, builtCancelReminder),
          changingPlan
            ? [changingPlan.id]
            : replaceable.map((entry) => entry.id).filter((id) => replaced.includes(id)),
        );
      } else if (isRecurring && editingOccurrence) {
        await onApplyScopeEdit(
          scope,
          editingOccurrence,
          {
            name: trimmedName,
            subtitle: normalizedSubtitle,
            categoryId: resolvedCategoryId,
            amountMinor,
            date,
          },
          {
            name: trimmedName,
            subtitle: normalizedSubtitle,
            categoryId: resolvedCategoryId,
            amountMinor,
            date,
            frequencyMonths:
              schedule === "recurring" ? Math.max(1, Number(frequencyMonths) || 1) : null,
            endDate: schedule === "recurring" ? (endDate || null) : null,
            totalMonths:
              schedule === "instalment" ? Math.max(2, Number(totalMonths) || 2) : null,
            cancelReminder: builtCancelReminder,
            accountId: account.accountId ?? mainAccountId,
            transferAccountId: account.transferAccountId,
            // Left out when it stays as it is, so the day it started from is kept.
            ...(requireConfirmation === Boolean(editingBaseEntry?.confirmFrom)
              ? {}
              : { confirmFrom: requireConfirmation ? todayIso() : null }),
          },
          { name: trimmedName, categoryId: resolvedCategoryId },
        );
      } else if (editingBaseEntry) {
        await onUpdateOneTime({
          ...editingBaseEntry,
          kind,
          schedule,
          name: trimmedName,
          subtitle: normalizedSubtitle,
          categoryId: resolvedCategoryId,
          amountMinor,
          date,
          frequencyMonths:
            schedule === "recurring" ? Math.max(1, Number(frequencyMonths) || 1) : null,
          endDate: schedule === "recurring" && endDate ? endDate : null,
          totalMonths:
            schedule === "instalment" ? Math.max(2, Number(totalMonths) || 2) : null,
          instalmentOffset: 0,
          accountId: account.accountId ?? mainAccountId,
          transferAccountId: account.transferAccountId,
          cancelReminder: builtCancelReminder,
          paused: schedule === "one_time" ? paused : false,
          pauseRanges:
            schedule !== "one_time" && paused && !editingBaseEntry.pauseRanges?.some((r) => !r.to)
              ? [...(editingBaseEntry.pauseRanges ?? []), { from: date, to: null }]
              : editingBaseEntry.pauseRanges ?? [],
          confirmFrom: confirmFrom(
            requireConfirmation && !isSavings,
            editingBaseEntry.schedule === schedule ? editingBaseEntry.confirmFrom : null,
            schedule,
            date,
            todayIso(),
          ),
        });
      }
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "var(--kg-scrim)" }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-[480px] flex-col overflow-hidden rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--kg-border)] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--kg-text-1)]">
              {windowTitle}
            </h2>
            <p className="text-xs text-[var(--kg-text-3)]">
              {changingPlan
                ? `${entryLabel(changingPlan)}, ${fmtMoney(changingPlan.amountMinor, currency, wholeUnitsOnly)} ${
                    (changingPlan.frequencyMonths ?? 1) > 1
                      ? `every ${changingPlan.frequencyMonths} months`
                      : "every month"
                  }`
                : shortWindow && editingOccurrence
                  ? entryLabel(editingOccurrence)
                  : activePeriodLabel}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {isEditing && isFull && onDuplicateCurrent && (
              <button
                type="button"
                onClick={onDuplicateCurrent}
                data-tooltip="Duplicate & Edit"
                aria-label="Duplicate & Edit"
                className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
              >
                <Copy size={15} />
              </button>
            )}
            {isEditing && isFull && onSaveCurrentAsTemplate && (
              <button
                type="button"
                onClick={onSaveCurrentAsTemplate}
                data-tooltip="Save as Template"
                aria-label="Save as Template"
                className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
              >
                <BookmarkPlus size={15} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              data-tooltip="Close"
              aria-label="Close"
              className="kg-focus flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col text-xs">
          <div className="kg-scroll min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {shortWindow === "delete" && editingOccurrence && (
            <div className="space-y-1.5 text-[var(--kg-text-2)]">
              <p className="tabular-nums text-[var(--kg-text-1)]">
                {fmtMoney(editingOccurrence.amountMinor, currency, wholeUnitsOnly)}
                {isRecurring ? "" : ` on ${editingOccurrence.date}`}
              </p>
              <p>
                {!isRecurring
                  ? "It leaves your budget and every total."
                  : `All its payments leave your budget, past ones too.${
                      schedule === "recurring" ? " To keep those, use Stop… instead." : ""
                    }`}
              </p>
            </div>
          )}

          {/* Template Picker (Add mode only) */}
          {!isEditing && shows("template") && templates.length > 0 && (
            <div className="space-y-1.5">
              <label htmlFor="kagen-tpl" className="block font-medium text-[var(--kg-text-2)]">
                Use Template
              </label>
              <select
                id="kagen-tpl"
                defaultValue={initialTemplate?.id ?? ""}
                onChange={(e) => applyTemplate(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
              >
                <option value="">Start Blank…</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {templateDisplayLabel(t, categories)}
                    {t.amountMinor !== null && t.amountMinor > 0
                      ? ` (${fmtMoney(t.amountMinor, currency, wholeUnitsOnly)})`
                      : ""}
                    {t.schedule === "instalment" && t.totalMonths
                      ? ` · ${t.totalMonths}×`
                      : t.schedule === "recurring" && t.frequencyMonths && t.frequencyMonths > 1
                      ? ` · Every ${t.frequencyMonths} mo`
                      : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Edit Scope for Recurring / Instalment Rules */}
          {isRecurring && editingOccurrence && shows("scope") && (
            <div className="space-y-2 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[var(--kg-text-1)]">Apply Changes To</span>
                  <span className="kg-mono text-[11px] text-[var(--kg-text-3)]">
                    {editingOccurrence.entryId}
                  </span>
                  {isSavings && (
                    <span
                      className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--kg-sig-soft)",
                        color: "var(--kg-sig-text)",
                      }}
                    >
                      {transferLabel(editingOccurrence)}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      await onToggleSkip(editingOccurrence, !editingOccurrence.skipped);
                      onClose();
                    }}
                    className="kg-focus h-7 cursor-pointer rounded border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-xs text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                  >
                    {editingOccurrence.skipped ? "Unskip This Period" : "Skip This Period"}
                  </button>
                  {(
                    [
                      [
                        Boolean(editingOccurrence.confirmation),
                        `${confirmLabel(editingOccurrence.kind)}…`,
                        onConfirmOnDate,
                      ],
                      [
                        canPayEarly(editingOccurrence, todayIso()),
                        `${earlyLabel(editingOccurrence.kind)}…`,
                        onPayEarly,
                      ],
                      [
                        canPayLate(editingOccurrence),
                        `${lateLabel(editingOccurrence.kind)}…`,
                        onPayLate,
                      ],
                    ] as const
                  ).map(
                    ([isOffered, label, act]) =>
                      isOffered &&
                      act && (
                        <button
                          key={label}
                          type="button"
                          onClick={() => {
                            act(editingOccurrence);
                            onClose();
                          }}
                          className="kg-focus h-7 cursor-pointer rounded border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-xs text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                        >
                          {label}
                        </button>
                      ),
                  )}
                  {editingOccurrence.schedule === "instalment" &&
                    !editingOccurrence.paused &&
                    !editingOccurrence.dueDate &&
                    !canResumeRule &&
                    onPausePeriod && (
                      <button
                        type="button"
                        data-tooltip="Leaves this payment out and moves the remaining ones back a month"
                        onClick={async () => {
                          await onPausePeriod(editingOccurrence);
                          onClose();
                        }}
                        className="kg-focus h-7 cursor-pointer rounded border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-xs text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                      >
                        Pause This Period
                      </button>
                    )}
                  {canResumeRule && onResumeRule ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await onResumeRule(editingOccurrence);
                        onClose();
                      }}
                      className="kg-focus inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-[var(--kg-amber-border)] bg-[var(--kg-amber-soft)] px-2 text-xs font-medium text-[var(--kg-amber)] hover:opacity-90"
                    >
                      <PlayCircle size={12} />
                      <span>Resume Now</span>
                    </button>
                  ) : !canResumeRule && onPauseRule ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await onPauseRule(editingOccurrence);
                        onClose();
                      }}
                      className="kg-focus inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-xs text-[var(--kg-text-2)] hover:border-[var(--kg-amber-border)] hover:text-[var(--kg-amber)]"
                    >
                      <PauseCircle size={12} />
                      <span>Pause Rule…</span>
                    </button>
                  ) : null}
                  {editingOccurrence.overridden && (
                    <button
                      type="button"
                      data-tooltip="Reset This Period Override"
                      onClick={async () => {
                        await onClearOverride(editingOccurrence);
                        onClose();
                      }}
                      className="kg-focus inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-xs text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                    >
                      <RotateCcw size={12} />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                {(
                  [
                    {
                      id: "forward",
                      title: "From This Period Onward (Edit Forward)",
                      desc: "Ends the old rule before this period and starts a new price/rule going forward.",
                    },
                    {
                      id: "this_period",
                      title: "This Period Only",
                      desc: "Saves a one-period override without changing past or future periods.",
                    },
                    {
                      id: "all_details",
                      title: "All Periods (Details Only)",
                      desc: "Fixes name or category typos across the series without altering past amounts.",
                    },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 ${
                      scope === opt.id
                        ? "border-[var(--kg-accent)] bg-[var(--kg-control)]"
                        : "border-transparent hover:bg-[var(--kg-control)]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="edit-scope"
                      checked={scope === opt.id}
                      onChange={() => changeScope(opt.id)}
                      className="mt-0.5"
                    />
                    <span>
                      <span className="block font-medium text-[var(--kg-text-1)]">
                        {opt.title}
                      </span>
                      <span className="block text-[var(--kg-text-3)]">{opt.desc}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Collapsible Rule History (Option A) */}
          {hasHistory && editingOccurrence && shows("scope") && (
            <div className="overflow-hidden rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)]">
              <button
                type="button"
                aria-expanded={historyOpen}
                onClick={() => setHistoryOpen((v) => !v)}
                className="kg-focus flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-left text-xs hover:bg-[var(--kg-control)]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <ChevronRight
                    size={14}
                    className={`shrink-0 text-[var(--kg-text-2)] transition-transform duration-150 ${
                      historyOpen ? "rotate-90" : ""
                    }`}
                  />
                  <span className="font-medium text-[var(--kg-text-1)]">Rule History</span>
                  <span className="rounded bg-[var(--kg-control)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--kg-text-2)]">
                    {seriesEntries.length} Versions
                  </span>
                  <span className="kg-mono truncate text-[var(--kg-text-3)]">
                    {editingOccurrence.seriesId}
                  </span>
                </div>
                <span className="shrink-0 text-[var(--kg-text-2)]">
                  {historyOpen ? "Hide" : "Show"}
                </span>
              </button>

              {historyOpen && (
                <div className="space-y-1.5 border-t border-[var(--kg-border-soft)] p-2.5">
                  {historyRows.map(({ entry, deltaMinor }) => {
                    const isCurrent = entry.id === editingOccurrence.entryId;
                    const deltaLabel =
                      deltaMinor === null
                        ? "Initial"
                        : deltaMinor === 0
                        ? "No change"
                        : `${deltaMinor > 0 ? "+" : "−"}${fmtMoney(Math.abs(deltaMinor), currency, wholeUnitsOnly)}`;
                    const deltaColor =
                      deltaMinor === null || deltaMinor === 0
                        ? "var(--kg-text-3)"
                        : entry.kind === "income"
                        ? deltaMinor > 0
                          ? "var(--kg-green)"
                          : "var(--kg-red)"
                        : deltaMinor > 0
                        ? "var(--kg-red)"
                        : "var(--kg-green)";

                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => onSelectHistoryVersion(entry)}
                        className={`kg-focus flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs ${
                          isCurrent
                            ? "border-[var(--kg-accent)] bg-[var(--kg-control)]"
                            : "border-transparent bg-[var(--kg-surface)] hover:bg-[var(--kg-control)]"
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="kg-mono font-medium text-[var(--kg-text-1)]">
                              {entry.id}
                            </span>
                            {entry.subtitle && (
                              <span className="truncate text-[var(--kg-text-3)]">
                                · {entry.subtitle}
                              </span>
                            )}
                            {isCurrent && (
                              <span
                                className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                                style={{
                                  backgroundColor: "var(--kg-sig-soft)",
                                  color: "var(--kg-sig-text)",
                                }}
                              >
                                Current
                              </span>
                            )}
                          </div>
                          <div className="tabular-nums text-[var(--kg-text-3)]">
                            {entry.date} – {entry.endDate ?? "Present"}
                          </div>
                        </div>

                        <div className="shrink-0 text-right tabular-nums">
                          <div className="font-semibold text-[var(--kg-text-1)]">
                            <span data-tooltip={exactMoneyTooltip(entry.amountMinor, currency, wholeUnitsOnly)}>
                              {fmtMoney(entry.amountMinor, currency, wholeUnitsOnly)}
                            </span>
                          </div>
                          <div className="text-[11px]" style={{ color: deltaColor }}>
                            {deltaLabel}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Kind & Schedule */}
          {!isRecurring && shows("type") && (
            <>
              <div className="space-y-1.5">
                <span className="block font-medium text-[var(--kg-text-2)]">Type</span>
                {/* With several accounts, From and To say which way the money goes. */}
                {!(isSavings && hasChoice) && (
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-1">
                  {(["expense", "income"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={baseKind === k}
                      onClick={() => {
                        setBaseKind(k);
                        setTypeLockedByUser(true);
                      }}
                      className={`kg-focus h-8 cursor-pointer rounded-md font-medium ${
                        baseKind === k
                          ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                          : "text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                      }`}
                    >
                      {entryKindToggleLabel(k, isSavings)}
                    </button>
                  ))}
                </div>
                )}
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2 text-xs hover:border-[var(--kg-accent)]">
                  <span className="flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={isSavings}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setTypeLockedByUser(true);
                        setIsSavings(checked);
                        if (checked) {
                          if (categoryId && categoryId !== "savings") {
                            lastNonSavingsCatRef.current = categoryId;
                          }
                          setCategoryId("savings");
                          setReminderEnabled(false);
                          setReminderPanelOpen(false);
                          setAutoCategoryActive(false);
                        } else {
                          const restore =
                            lastNonSavingsCatRef.current &&
                            lastNonSavingsCatRef.current !== "savings" &&
                            activeCategories.some((c) => c.id === lastNonSavingsCatRef.current)
                              ? lastNonSavingsCatRef.current
                              : baseKind === "income" && incomeCatId
                                ? incomeCatId
                                : resolveFallbackExpenseCategoryId(activeCategories, incomeCatId);
                          setCategoryId(restore);
                        }
                      }}
                      className="shrink-0"
                    />
                    <PiggyBank
                      size={14}
                      className="shrink-0"
                      style={{ color: isSavings ? "var(--kg-sig-text)" : "var(--kg-text-3)" }}
                    />
                    <span className="truncate font-medium text-[var(--kg-text-1)]">
                      {hasChoice
                        ? "Transfer Between Accounts"
                        : baseKind === "expense"
                          ? "Transfer into Savings"
                          : "Draw from Savings"}
                    </span>
                  </span>
                  {pool && (!hasChoice || isSavings) && (
                    <span className="shrink-0 tabular-nums text-[var(--kg-text-3)]">
                      {accountName(poolId)}:{" "}
                      <span
                        style={{
                          color: pool.asOfTodayMinor < 0 ? "var(--kg-red)" : "var(--kg-sig-text)",
                        }}
                      >
                        {fmtMoney(pool.asOfTodayMinor, currency, wholeUnitsOnly)}
                      </span>
                    </span>
                  )}
                </label>
              </div>

              <div className="space-y-1.5">
                <span className="block font-medium text-[var(--kg-text-2)]">Schedule</span>
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-1">
                  {(
                    [
                      { id: "one_time", label: "One-Time" },
                      { id: "recurring", label: "Recurring" },
                      { id: "instalment", label: "Instalment" },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={schedule === s.id}
                      onClick={() => setSchedule(s.id)}
                      className={`kg-focus h-8 cursor-pointer rounded-md font-medium ${
                        schedule === s.id
                          ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                          : "text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Title & Optional Subtitle */}
          {shows("title") && (
            <div className="relative space-y-1.5">
              <label htmlFor="entry-name" className="block font-medium text-[var(--kg-text-2)]">
                Title
              </label>
              <input
                ref={nameInputRef}
                id="entry-name"
                type="text"
                autoComplete="off"
                role={isEditing ? undefined : "combobox"}
                aria-expanded={isEditing ? undefined : showDropdown}
                aria-autocomplete={isEditing ? undefined : "list"}
                value={name}
                onChange={(e) => handleTitleChange(e.target.value)}
                onFocus={() => {
                  if (!isEditing && name.trim().length > 0 && titleSuggestions.length > 0) {
                    setDropdownOpen(true);
                  }
                }}
                onBlur={() => {
                  setDropdownOpen(false);
                  setHighlightedIndex(-1);
                }}
                onKeyDown={(e) => {
                  if (isEditing) return;
                  if (e.key === "ArrowDown" && visibleSuggestions.length > 0) {
                    e.preventDefault();
                    setDropdownOpen(true);
                    setHighlightedIndex((prev) =>
                      prev < 0 ? 0 : (prev + 1) % visibleSuggestions.length,
                    );
                  } else if (e.key === "ArrowUp" && showDropdown) {
                    e.preventDefault();
                    setHighlightedIndex((prev) =>
                      prev <= 0 ? visibleSuggestions.length - 1 : prev - 1,
                    );
                  } else if (
                    e.key === "Enter" &&
                    showDropdown &&
                    highlightedIndex >= 0 &&
                    visibleSuggestions[highlightedIndex]
                  ) {
                    e.preventDefault();
                    applySuggestion(visibleSuggestions[highlightedIndex]);
                  }
                }}
                placeholder="e.g. Google One, Apartment Rent, Lidl…"
                className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
              />

              {showDropdown && (
                <div
                  role="listbox"
                  aria-label="Entry Suggestions"
                  className="overflow-hidden rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)] shadow-xl"
                >
                  {visibleSuggestions.map((item, idx) => {
                    const catName =
                      categories.find((c) => c.id === item.categoryId)?.name ??
                      (item.source === "template" && !item.categoryId ? "Any Category" : "Other");
                    const scheduleLabel =
                      item.schedule === "one_time"
                        ? "One-Time"
                        : item.schedule === "recurring"
                          ? item.frequencyMonths && item.frequencyMonths > 1
                            ? `Every ${item.frequencyMonths} mo`
                            : "Monthly"
                          : item.totalMonths
                            ? `${item.totalMonths}× Instalment`
                            : "Instalment";
                    const primary = item.displayLabel || item.name;
                    const active = idx === highlightedIndex;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        onClick={() => applySuggestion(item)}
                        className={`kg-focus flex w-full cursor-pointer items-center justify-between gap-2 border-b border-[var(--kg-border-soft)] px-3 py-2 text-left last:border-b-0 ${
                          active ? "bg-[var(--kg-control)]" : "bg-[var(--kg-surface)] hover:bg-[var(--kg-control)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-medium text-[var(--kg-text-1)]">
                              {primary}
                            </span>
                            {item.subtitle && (
                              <span className="truncate text-[var(--kg-text-3)]">
                                · {item.subtitle}
                              </span>
                            )}
                            {item.source === "template" && (
                              <span
                                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium"
                                style={{
                                  backgroundColor: "var(--kg-sig-soft)",
                                  color: "var(--kg-sig-text)",
                                }}
                              >
                                Template
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[11px] text-[var(--kg-text-3)]">
                            {catName} · {scheduleLabel} ·{" "}
                            <span className="tabular-nums">
                              {item.source === "template" ? "Template" : item.date}
                            </span>
                          </div>
                        </div>
                        {item.amountMinor !== null && item.amountMinor > 0 && (
                          <span
                            className="shrink-0 font-semibold tabular-nums text-[var(--kg-text-1)]"
                            data-tooltip={exactMoneyTooltip(item.amountMinor, currency, wholeUnitsOnly)}
                          >
                            {fmtMoney(item.amountMinor, currency, wholeUnitsOnly)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {hiddenSuggestionCount > 0 && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setShowAllDropdown(true)}
                      className="kg-focus w-full cursor-pointer bg-[var(--kg-control)] py-1.5 text-center text-xs font-medium hover:bg-[var(--kg-active)]"
                      style={{ color: "var(--kg-sig-text)" }}
                    >
                      Show {hiddenSuggestionCount} More…
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {(!isRecurring || scope !== "all_details") && shows("subtitle") && (
            <div className="space-y-1.5">
              <label htmlFor="entry-subtitle" className="block font-medium text-[var(--kg-text-2)]">
                {changingPlan ? (
                  "New Plan"
                ) : (
                  <>
                    Subtitle <span className="font-normal text-[var(--kg-text-3)]">(Optional)</span>
                  </>
                )}
              </label>
              <input
                ref={subtitleInputRef}
                id="entry-subtitle"
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="e.g. Pro, Ultra, Prorata…"
                className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
              />
            </div>
          )}

          {!isEditing && shows("variants") && recentVariants.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[var(--kg-text-3)]">
                <span>Recent Variants</span>
                {hiddenVariantCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllVariants(true)}
                    className="kg-focus cursor-pointer underline"
                    style={{ color: "var(--kg-sig-text)" }}
                  >
                    Show {hiddenVariantCount} More
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {visibleVariants.map((variant) => (
                  <button
                    key={`chip:${variant.key}`}
                    type="button"
                    onClick={() => applySuggestion(variant)}
                    data-tooltip={
                      variant.amountMinor !== null
                        ? `${exactMoneyTooltip(variant.amountMinor, currency, wholeUnitsOnly)}${variant.date ? ` · ${variant.date}` : ""}`
                        : undefined
                    }
                    className="kg-focus cursor-pointer rounded-md border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 py-1 text-xs tabular-nums text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
                  >
                    {variant.subtitle ? `${variant.subtitle} · ` : ""}
                    {fmtMoney(variant.amountMinor ?? 0, currency, wholeUnitsOnly)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Amount & Date (hidden when editing details only) */}
          {(!isRecurring || scope !== "all_details") && shows("amount") && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="entry-amount" className="block font-medium text-[var(--kg-text-2)]">
                    Amount ({currency})
                  </label>
                  {!isRecurring && kind === "income" && (
                    <span
                      className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                      style={{ backgroundColor: "var(--kg-green-soft)", color: "var(--kg-green)" }}
                    >
                      Income
                    </span>
                  )}
                </div>
                <AmountInput
                  id="entry-amount"
                  inputRef={amountInputRef}
                  value={amount}
                  currency={currency}
                  onChange={(raw) => {
                    const res = applyLeadingSignShortcut({
                      rawValue: raw,
                      enabled: !isRecurring && !isSavings,
                      currentKind: kind,
                      currentCategoryId: categoryId,
                      lastExpenseCategoryId: lastExpenseCatRef.current,
                      categories,
                    });
                    setAmount(res.nextValue);
                    if (res.nextValue !== raw) setTypeLockedByUser(true);
                    if (res.flippedTo) {
                      setBaseKind(res.nextKind === "income" ? "income" : "expense");
                      setCategoryId(res.nextCategoryId);
                      lastExpenseCatRef.current = res.nextLastExpenseCategoryId;
                      lastNonSavingsCatRef.current = res.nextCategoryId;
                      setAutoCategoryActive(false);
                    }
                  }}
                  allowNegative={false}
                  wholeUnitsOnly={wholeUnitsOnly}
                  autoFocus={focusAmount}
                  className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="entry-date" className="block font-medium text-[var(--kg-text-2)]">
                  {changingPlan ? "Starts On" : "Date"}
                </label>
                <input
                  id="entry-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
                />
              </div>
            </div>
          )}

          {/* Doesn't stop anyone: a savings account may go below zero */}
          {(!isRecurring || scope !== "all_details") &&
            isSavings &&
            savingsByAccount[sides.from] &&
            (() => {
              const draftEval = readAmountField(amount, filledAmountMinor, wholeUnitsOnly);
              const draftMinor =
                draftEval.ok && draftEval.minor !== null && draftEval.minor > 0
                  ? draftEval.minor
                  : 0;
              if (draftMinor <= 0) return null;
              const est = estimateSavingsAfterWithdrawal(
                savingsByAccount[sides.from],
                date,
                draftMinor,
                editingOccurrence,
              );
              if (!est.goesNegative) return null;
              return (
                <div
                  className="flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
                  style={{
                    backgroundColor: "var(--kg-red-soft)",
                    borderColor: "var(--kg-red-border)",
                    color: "var(--kg-red)",
                  }}
                >
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                  <span>
                    This transfer takes {accountName(sides.from)} down to{" "}
                    <strong className="tabular-nums">
                      {fmtMoney(est.afterBalanceMinor, currency, wholeUnitsOnly)}
                    </strong>{" "}
                    on {date} (prior:{" "}
                    <span className="tabular-nums">
                      {fmtMoney(est.priorBalanceMinor, currency, wholeUnitsOnly)}
                    </span>
                    ). You can still save and adjust the balance later.
                  </span>
                </div>
              );
            })()}

          {replaceable.map((entry) => {
            const isTicked = replaced.includes(entry.id);
            return (
              <label
                key={entry.id}
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 ${
                  isTicked
                    ? "border-[var(--kg-sig-fill)] bg-[var(--kg-sig-soft)]"
                    : "border-[var(--kg-border)] hover:bg-[var(--kg-control)]"
                }`}
              >
                <input
                  type="checkbox"
                  checked={isTicked}
                  onChange={() =>
                    setReplaced(
                      isTicked ? replaced.filter((id) => id !== entry.id) : [...replaced, entry.id],
                    )
                  }
                  className="mt-0.5 shrink-0 accent-[var(--kg-sig-fill)]"
                />
                <span className="min-w-0">
                  <span
                    className={`block font-medium ${
                      isTicked ? "text-[var(--kg-sig-text)]" : "text-[var(--kg-text-1)]"
                    }`}
                  >
                    Replaces {entryLabel(entry)}
                  </span>
                  <span className="block text-[var(--kg-text-2)]">{replacesText(entry, date)}</span>
                </span>
              </label>
            );
          })}

          {/* Recurring / Instalment Extras */}
          {schedule === "recurring" && (!isRecurring || scope === "forward") && (shows("ends") || shows("reminder")) && (
            <div
              className={
                shows("frequency")
                  ? "space-y-3 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-3"
                  : ""
              }
            >
              {shows("frequency") && (
                <div className="space-y-1">
                  <label htmlFor="entry-freq" className="block text-[var(--kg-text-2)]">
                    Every N Months
                  </label>
                  <input
                    ref={frequencyMonthsRef}
                    id="entry-freq"
                    type="number"
                    min={1}
                    max={24}
                    value={frequencyMonths}
                    onChange={(e) => setFrequencyMonths(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
                  />
                </div>
              )}

              {shows("ends") && (
                <EndsField value={ends} onChange={setEnds} resolved={resolvedEnds} />
              )}

              {/* Cancel Reminder Panel (hidden for Savings transfers) */}
              {!isSavings && shows("reminder") && (
              <div className="overflow-hidden rounded-lg border border-[var(--kg-border)] bg-[var(--kg-surface)]">
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <button
                    type="button"
                    aria-expanded={reminderPanelOpen}
                    onClick={() => {
                      const nextOpen = !reminderPanelOpen;
                      setReminderPanelOpen(nextOpen);
                      if (nextOpen && !reminderEnabled) {
                        setReminderEnabled(true);
                      }
                    }}
                    className="kg-focus flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                  >
                    <Bell
                      size={13}
                      className={
                        reminderEnabled
                          ? "shrink-0 text-[var(--kg-amber)]"
                          : "shrink-0 text-[var(--kg-text-3)]"
                      }
                    />
                    <span className="truncate font-medium text-[var(--kg-text-1)]">
                      Cancel Reminder
                    </span>
                    {reminderEnabled && (
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: "var(--kg-amber-soft)",
                          color: "var(--kg-amber)",
                        }}
                      >
                        Reminder On
                      </span>
                    )}
                  </button>
                  {reminderEnabled ? (
                    <button
                      type="button"
                      onClick={() => {
                        setReminderEnabled(false);
                        setReminderPanelOpen(false);
                      }}
                      className="kg-focus cursor-pointer rounded px-2 py-1 text-[11px] text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setReminderEnabled(true);
                        setReminderPanelOpen(true);
                      }}
                      className="kg-focus cursor-pointer rounded px-2 py-1 text-[11px] font-medium text-[var(--kg-sig-text)] hover:bg-[var(--kg-control)]"
                    >
                      Add
                    </button>
                  )}
                </div>

                {reminderPanelOpen && reminderEnabled && (
                  <div className="space-y-3 border-t border-[var(--kg-border-soft)] p-3">
                    <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-1">
                      {(
                        [
                          { id: "before_renewal", label: "Before Renewal" },
                          { id: "custom_date", label: "Custom Date" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={reminderMode === opt.id}
                          onClick={() => setReminderMode(opt.id)}
                          className={`kg-focus h-8 cursor-pointer rounded-md font-medium ${
                            reminderMode === opt.id
                              ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                              : "text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {reminderMode === "before_renewal" ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <label
                              htmlFor="entry-rem-days"
                              className="block text-[var(--kg-text-2)]"
                            >
                              Days Before
                            </label>
                            <input
                              id="entry-rem-days"
                              type="number"
                              min={0}
                              max={90}
                              value={reminderLeadDays}
                              onChange={(e) => setReminderLeadDays(e.target.value)}
                              className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
                            />
                          </div>
                          <div className="space-y-1">
                            <label
                              htmlFor="entry-rem-target"
                              className="block text-[var(--kg-text-2)]"
                            >
                              Target Renewal
                            </label>
                            <select
                              id="entry-rem-target"
                              value={effectiveTargetRenewal}
                              onChange={(e) => setReminderTargetRenewal(e.target.value)}
                              className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-xs tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
                            >
                              {upcomingRenewals.map((renDate, idx) => {
                                const ord =
                                  idx === 0
                                    ? "Next"
                                    : idx === 1
                                      ? "2nd"
                                      : idx === 2
                                        ? "3rd"
                                        : `${idx + 1}th`;
                                return (
                                  <option key={renDate} value={renDate}>
                                    {ord} ({renDate})
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {[1, 3, 5, 7, 14].map((d) => {
                            const active = Number(reminderLeadDays) === d;
                            return (
                              <button
                                key={d}
                                type="button"
                                onClick={() => setReminderLeadDays(String(d))}
                                className={`kg-focus cursor-pointer rounded-md border px-2 py-1 text-xs tabular-nums ${
                                  active
                                    ? "border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                                    : "border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)]"
                                }`}
                              >
                                {d}d
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <label
                          htmlFor="entry-rem-custom-date"
                          className="block text-[var(--kg-text-2)]"
                        >
                          Remind On Date
                        </label>
                        <input
                          id="entry-rem-custom-date"
                          type="date"
                          value={reminderCustomDate}
                          onChange={(e) => setReminderCustomDate(e.target.value)}
                          className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <label htmlFor="entry-rem-note" className="block text-[var(--kg-text-2)]">
                        Note <span className="text-[var(--kg-text-3)]">(Optional)</span>
                      </label>
                      <input
                        id="entry-rem-note"
                        type="text"
                        value={reminderNote}
                        onChange={(e) => setReminderNote(e.target.value)}
                        placeholder="e.g. Downgrade back to Pro before promo ends"
                        className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-xs text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
                      />
                    </div>

                    <div
                      className="rounded-lg border px-3 py-2 text-xs font-medium tabular-nums"
                      style={{
                        borderColor: "var(--kg-amber-border)",
                        backgroundColor: "var(--kg-amber-soft)",
                        color: "var(--kg-amber)",
                      }}
                    >
                      {formatReminderPreview(
                        reminderMode,
                        effectiveTargetRenewal,
                        Number(reminderLeadDays) || 0,
                        reminderCustomDate,
                      )}
                    </div>
                  </div>
                )}
              </div>
              )}
            </div>
          )}

          {changingPlan && previewPlan && date && draftAmount > 0 && !resolvedEnds.error && (
            <PlanPreview
              plan={buildNewEntry(draftAmount, null)}
              currency={currency}
              preview={previewPlan}
            />
          )}

          {schedule === "instalment" && (!isRecurring || scope === "forward") && shows("instalments") && (
            <div className="space-y-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-3">
              <label htmlFor="entry-total-months" className="block text-[var(--kg-text-2)]">
                Number of Instalments
              </label>
              <input
                ref={totalMonthsRef}
                id="entry-total-months"
                type="number"
                min={2}
                max={60}
                value={totalMonths}
                onChange={(e) => setTotalMonths(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
              />
            </div>
          )}

          {hasChoice && (!isRecurring || scope === "forward") && shows("account") && (
            <AccountPicker accounts={accounts} kind={kind} value={account} onChange={setAccount} />
          )}

          {/* Category Picker (hidden for Savings transfers) */}
          {!isSavings && shows("category") && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--kg-text-2)]">Category</span>
              <span className="flex items-center gap-1.5 text-[var(--kg-text-3)]">
                <span>{categories.find((c) => c.id === categoryId)?.name ?? "Other"}</span>
                {autoCategoryActive && (
                  <span
                    className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--kg-sig-soft)",
                      color: "var(--kg-sig-text)",
                    }}
                  >
                    Auto
                  </span>
                )}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
              {activeCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  data-tooltip={cat.name}
                  aria-label={cat.name}
                  aria-pressed={categoryId === cat.id}
                  onClick={() => {
                    pickCategory(cat.id);
                    setCategoryLockedByUser(true);
                    setAutoCategoryActive(false);
                  }}
                  className={`kg-focus flex h-10 cursor-pointer items-center justify-center rounded-lg border ${
                    categoryId === cat.id
                      ? "border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                      : "border-[var(--kg-border)] bg-[var(--kg-control)] text-[var(--kg-text-2)] hover:text-[var(--kg-text-1)]"
                  }`}
                >
                  <CategoryIcon name={cat.icon} color={resolveCategoryColor(cat)} size={16} />
                </button>
              ))}
            </div>
          </div>
          )}

          {!isSavings && (!isRecurring || scope === "forward") && shows("confirmation") && (
            <OptionToggle
              checked={requireConfirmation}
              onChange={setRequireConfirmation}
              icon={<CircleCheck size={14} />}
              title="Require Manual Confirmation"
              description={
                kind === "income"
                  ? "Waits until you confirm it was received, and is overdue after its date."
                  : "Waits until you confirm it was paid, and is overdue after its date."
              }
            />
          )}

          {/* Pause / Start Paused Toggle (Create & One-Time Edit) */}
          {(!isEditing || !isRecurring) && shows("paused") && (
            <OptionToggle
              checked={paused}
              onChange={setPaused}
              icon={<PauseCircle size={14} />}
              title={isEditing ? "Paused" : "Start Paused"}
              description="Excluded from balances, breakdowns, curves, and Insights until resumed."
            />
          )}

          </div>

          {/* Sticky Footer */}
          <div className="shrink-0 space-y-2 border-t border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-3">
          {error && (
            <p className="rounded-lg border border-[var(--kg-red-border)] bg-[var(--kg-red-soft)] px-3 py-2 text-xs text-[var(--kg-red)]">
              {error}
            </p>
          )}

          {/* Leaving the title closes its suggestions, which would move these buttons away from under the pointer. */}
          <div
            onMouseDown={(e) => {
              if (showDropdown) e.preventDefault();
            }}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <div>
              {shortWindow && shortWindow !== "delete" && !moreOpen && (
                <button
                  type="button"
                  onClick={() => setMoreOpen(true)}
                  className="kg-focus h-9 cursor-pointer rounded-lg px-2.5 font-medium text-[var(--kg-sig-text)] hover:bg-[var(--kg-sig-soft)]"
                >
                  More Options
                </button>
              )}
              {isEditing && editingOccurrence && isFull && (
                confirmDelete ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {deleteChoices}
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="kg-focus h-9 cursor-pointer rounded-lg px-2 text-[var(--kg-text-3)] hover:text-[var(--kg-text-1)]"
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="kg-focus inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-soft)]"
                  >
                    <Trash2 size={14} />
                    <span>{hasHistory ? "Delete…" : isRecurring ? "Delete Rule" : "Delete Entry"}</span>
                  </button>
                )
              )}
            </div>

            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="kg-focus h-9 cursor-pointer rounded-lg px-3.5 text-sm font-medium text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
              >
                Cancel
              </button>
              {shortWindow === "delete" ? (
                deleteChoices
              ) : (
                <button
                  type="submit"
                  disabled={saving}
                  className="kg-focus h-9 cursor-pointer rounded-lg bg-[var(--kg-sig-fill)] px-4 text-sm font-medium text-white hover:bg-[var(--kg-sig-fill-hover)] disabled:opacity-50"
                >
                  {saving
                    ? "Saving…"
                    : changingPlan
                      ? "Change Plan"
                      : isEditing
                        ? "Save Changes"
                        : "Save Entry"}
                </button>
              )}
            </div>
          </div>
          </div>
        </form>
      </div>
    </div>
  );
}
