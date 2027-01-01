export type EntryKind =
  | "expense"
  | "income"
  | "transfer_out"
  | "transfer_in";
export type EntrySchedule = "one_time" | "recurring" | "instalment";
export type PeriodStatus = "past" | "current" | "future";
export type StartDayScope = "current_and_future" | "all_periods" | "next_period_onward";
export type NudgePeriodMode = "shift_full_period" | "one_off_start_only";
export type TombstoneEntity =
  | "entry"
  | "period_override"
  | "category"
  | "template"
  | "period"
  | "savings_adjustment";

export type SavingsAdjustmentMode = "checkpoint" | "delta";
export type SavingsEventKind = "deposit" | "withdrawal" | "adjustment";

export interface SavingsAdjustment {
  id: string;
  /** The first savings account when left out. */
  accountId?: string;
  date: string;
  mode: SavingsAdjustmentMode;
  amountMinor: number;
  note?: string | null;
  updatedAt: number;
}

export interface SavingsHistoryItem {
  id: string;
  eventKind: SavingsEventKind;
  date: string;
  name: string;
  subtitle?: string | null;
  deltaMinor: number;
  balanceBeforeMinor: number;
  balanceAfterMinor: number;
  projected: boolean;
  causesNegative: boolean;
  occurrence?: OccurrenceView | null;
  adjustment?: SavingsAdjustment | null;
}

export interface SavingsCurvePoint {
  date: string;
  balanceMinor: number;
  isToday: boolean;
  hasAdjustment: boolean;
  preAdjustmentBalanceMinor?: number | null;
  adjustmentDeltaMinor: number;
}

export interface SavingsSummaryView {
  projectedBalanceMinor: number;
  asOfTodayMinor: number;
  upcomingNetMinor: number;
  totalDepositsMinor: number;
  totalWithdrawalsMinor: number;
  totalAdjustmentsNetMinor: number;
  hasInconsistency: boolean;
  minBalanceMinor: number;
  earliestDipDate?: string | null;
  negativeDayCount: number;
  horizonEndDate: string;
  curve: SavingsCurvePoint[];
  history: SavingsHistoryItem[];
}

export type CurrencyFormat =
  | "symbol_space_before"
  | "symbol_narrow_space_before"
  | "symbol_before"
  | "symbol_after"
  | "symbol_narrow_space_after"
  | "symbol_space_after";
export type NumberFormat = "comma_dot" | "space_comma" | "dot_comma";
export type SavingsDirection = "deposit" | "withdraw";

export interface Settings {
  defaultStartDay: number;
  currency: string;
  allowedOverdraftMinor: number;
  renewalsCount: number;
  renewalsMinFrequency: number;
  wholeUnitsOnly: boolean;
  currencyFormat?: CurrencyFormat;
  numberFormat?: NumberFormat;
  defaultSavingsDirection?: SavingsDirection;
  colorsByFamily: boolean;
  /** The account new entries go to. */
  mainAccountId: string;
}

export interface PeriodRecord {
  id: string;
  start: string;
  end: string;
  startingBalanceMinor: number | null;
  startingBalanceConfirmed: boolean;
  /** The starting balance someone set for accounts other than Checking. */
  otherBalances?: Record<string, number>;
  updatedAt: number;
}

export interface CancelReminder {
  targetRenewalDate?: string | null;
  leadDays?: number | null;
  remindOnDate?: string | null;
  snoozedUntil?: string | null;
  note?: string | null;
}

export interface CancelReminderView {
  entryId: string;
  seriesId: string;
  name: string;
  subtitle?: string | null;
  categoryId: string;
  kind: EntryKind;
  amountMinor: number;
  frequencyMonths: number;
  renewalDate: string;
  scheduledRemindDate: string;
  effectiveRemindDate: string;
  leadDays?: number | null;
  snoozedUntil?: string | null;
  note?: string | null;
  isDue: boolean;
  daysUntilRenewal: number;
  daysUntilRemind: number;
}

export type SnoozeMode =
  | { type: "days"; days: number }
  | { type: "next_renewal" };

export interface ReminderOsStatus {
  platform: string;
  backgroundSupported: boolean;
  taskRegistered: boolean;
  activeCount: number;
  dueCount: number;
  detail: string;
}

export interface PauseRange {
  from: string;
  to?: string | null;
}

export interface Account {
  id: string;
  name: string;
  kind: "everyday" | "savings";
  /** Whether its money counts in Safe to Spend. */
  included: boolean;
  /** How far below zero it may go. Checking's is in the settings. */
  overdraftMinor: number;
  sortOrder: number;
  archived?: boolean;
  updatedAt: number;
}

/** An account over one period. */
export interface AccountPeriodView {
  accountId: string;
  startingBalanceMinor: number;
  suggestedStartingBalanceMinor: number;
  startingBalanceOverridden: boolean;
  asOfTodayMinor: number;
  /** Once everything planned in the period is paid. */
  endingBalanceMinor: number;
  overdraftLimitMinor: number;
  included: boolean;
}

export interface Entry {
  id: string;
  seriesId: string;
  previousEntryId?: string | null;
  seriesVersion?: number;
  instalmentOffset?: number;
  kind: EntryKind;
  schedule: EntrySchedule;
  name: string;
  subtitle?: string | null;
  /** Checking when left out. */
  accountId?: string;
  /** The other side of a transfer. The first savings account when left out. */
  transferAccountId?: string;
  categoryId: string;
  amountMinor: number;
  date: string;
  frequencyMonths: number | null;
  endDate: string | null;
  totalMonths: number | null;
  cancelReminder?: CancelReminder | null;
  paused?: boolean;
  pauseRanges?: PauseRange[];
  /** Payments due from this day on wait for confirmation. */
  confirmFrom?: string | null;
  /** Set by Kagen when it changes many entries at once, so they don't look edited by hand. */
  bulkChange?: { at: number; lastEdit: number };
  updatedAt: number;
}

export interface PeriodOverride {
  id: string;
  entryId: string;
  /** The day its payment is due on by the rule. Missing on an old one that matches no payment. */
  dueDate?: string;
  skipped: boolean;
  name: string | null;
  subtitle?: string | null;
  categoryId: string | null;
  amountMinor: number | null;
  date: string | null;
  updatedAt: number;
}

export type CategoryType = "expense" | "income" | "savings";

export interface Category {
  id: string;
  name: string;
  icon: string;
  color?: string | null;
  /** Absent until a family is picked: the icon's default one counts then. */
  familyId?: string | null;
  /** Absent until it is set: the icon's default type counts then. */
  defaultType?: CategoryType | null;
  sortOrder: number;
  archived: boolean;
  updatedAt: number;
}

export interface CategoryFamily {
  id: string;
  name: string;
  color: string;
  sortOrder: number;
  updatedAt: number;
}

export interface Template {
  id: string;
  label?: string | null;
  kind: EntryKind;
  schedule: EntrySchedule;
  name: string;
  subtitle?: string | null;
  categoryId: string;
  amountMinor: number | null;
  frequencyMonths: number | null;
  totalMonths: number | null;
  startPaused?: boolean;
  requireConfirmation?: boolean;
  /** The account its entries go to, when it isn't the main one. */
  accountId?: string | null;
  transferAccountId?: string | null;
  updatedAt: number;
}

export interface Tombstone {
  id: string;
  entity: TombstoneEntity;
  deletedAt: number;
}

export type InsightsPeriodRange = "6" | "12" | "24" | "all";

export interface UiState {
  insightsExcludeEmpty: boolean;
  insightsExcludeNoIncome?: boolean;
  insightsExcludeNoExpenses?: boolean;
  insightsMinEntries: number;
  insightsStartPeriod: string;
  insightsPeriodRange?: InsightsPeriodRange;
  balancePromptDismissedPeriod: string | null;
  entriesGroupByCategory: boolean;
  entriesSort: string;
}

export interface KagenData {
  schemaVersion: number;
  settings: Settings;
  settingsTimestamps: Record<string, number>;
  periods: PeriodRecord[];
  entries: Entry[];
  periodOverrides: PeriodOverride[];
  categories: Category[];
  families: CategoryFamily[];
  templates: Template[];
  accounts: Account[];
  savingsAdjustments: SavingsAdjustment[];
  tombstones: Tombstone[];
  uiState: UiState;
  uiStateTimestamps: Record<string, number>;
}

export interface OccurrenceView {
  entryId: string;
  seriesId: string;
  seriesVersion: number;
  periodId: string;
  kind: EntryKind;
  schedule: EntrySchedule;
  name: string;
  subtitle?: string | null;
  /** Checking when left out. */
  accountId?: string;
  /** The other side of a transfer. The first savings account when left out. */
  transferAccountId?: string;
  categoryId: string;
  amountMinor: number;
  date: string;
  baseDate: string;
  frequencyMonths: number | null;
  instalmentIndex: number | null;
  totalMonths: number | null;
  skipped: boolean;
  paused?: boolean;
  /** The first day that counts again, when its pause has an end. */
  resumesOn?: string;
  /** When it was due, for a payment that was given another date. */
  dueDate?: string;
  /** Set while it waits for someone to confirm it. */
  confirmation?: "unconfirmed" | "overdue";
  confirmed?: boolean;
  /** Its rule ends before the next payment. */
  isLast?: boolean;
  overridden: boolean;
  projected: boolean;
  hasEndDate: boolean;
  hasCancelReminder?: boolean;
  cancelReminderDue?: boolean;
  savingsPoolNegative?: boolean;
  finalPeriodId?: string | null;
}

export interface BalancePoint {
  date: string;
  dayIndex: number;
  balanceMinor: number;
  isToday: boolean;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  name: string;
  icon: string;
  amountMinor: number;
  sharePct: number;
  deltaPct: number | null;
}

export interface PeriodSummary {
  periodId: string;
  start: string;
  end: string;
  label: string;
  status: PeriodStatus;
  startingBalanceMinor: number;
  suggestedStartingBalanceMinor: number;
  startingBalanceAdjustmentMinor: number;
  firstEntryDayIndex: number | null;
  startingBalanceOverridden: boolean;
  startingBalanceConfirmed: boolean;
  totalIncomeMinor: number;
  totalPlannedExpensesMinor: number;
  totalSavingsDepositsMinor: number;
  totalSavingsWithdrawalsMinor: number;
  netSavingsMinor: number;
  /** What balance adjustments add to the savings accounts that are included. */
  adjustmentsMinor: number;
  savingsPoolAsOfPeriodMinor: number;
  savingsPoolNegative: boolean;
  savingsPoolEarliestDipDate?: string | null;
  safeToSpendMinor: number;
  asOfTodayMinor: number;
  overdraftLimitMinor: number;
  accounts: AccountPeriodView[];
  entries: OccurrenceView[];
  balanceCurve: BalancePoint[];
  categories: CategoryBreakdownItem[];
}

export interface RadarView {
  upcoming: OccurrenceView[];
  renewals: OccurrenceView[];
  endingInstalments: OccurrenceView[];
  reminders: CancelReminderView[];
  recent: RecentChange[];
}

/** The last payment of a rule, and the first one that won't be charged. */
export interface LastPayment {
  date: string;
  notCharged: string;
}

export interface StopOptions {
  /** The version of the rule that is running, which is what stops. */
  entryId: string;
  afterThis: LastPayment;
  afterNext: LastPayment;
}

/** What paying early would do, shown before it is confirmed. */
export interface EarlyPayment {
  dueDate: string;
  /** The period the payment will count in. */
  countsIn: { id: string; start: string; end: string };
  changesPeriod: boolean;
  /** When the next payment is due now, and when it would be if the following ones move too. */
  nextDue: string | null;
  nextDueIfShifted: string | null;
}

/** An entry added or edited lately, as the payment that change is about. */
export interface RecentChange extends OccurrenceView {
  changedAt: number;
}

export interface DashboardPayload {
  summary: PeriodSummary;
  radar: RadarView;
  overduePaused: OccurrenceView[];
  /** Payments whose day has passed without being confirmed. */
  overdueUnconfirmed: OccurrenceView[];
  /** Every account over the period of today, whichever one is shown. */
  accountsToday: AccountPeriodView[];
  currentPeriodEnd: string;
  prevPeriodId: string;
  nextPeriodId: string;
}

export interface InsightsPoint {
  periodId: string;
  label: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  entryCount: number;
}

export interface InsightsView {
  points: InsightsPoint[];
  avgIncomeMinor: number;
  avgExpenseMinor: number;
  avgNetMinor: number;
  totalIncomeMinor: number;
  totalExpenseMinor: number;
  totalNetMinor: number;
}

export interface RecurringRuleView {
  entryId: string;
  seriesId: string;
  seriesVersion: number;
  kind: EntryKind;
  schedule: EntrySchedule;
  name: string;
  subtitle?: string | null;
  accountId?: string;
  /** The other side of a transfer. The first savings account when left out. */
  transferAccountId?: string;
  categoryId: string;
  amountMinor: number;
  baseDate: string;
  frequencyMonths: number | null;
  endDate: string | null;
  totalMonths: number | null;
  paidInstalments: number | null;
  nextDueDate: string | null;
  latestDate: string | null;
  ended: boolean;
  paused?: boolean;
  /** When the pause started, or will start if the rule isn't paused yet. */
  pausedSince?: string | null;
  resumesOn?: string;
  hasSuccessor: boolean;
  hasCancelReminder: boolean;
  cancelReminderDue: boolean;
  anchorOccurrence: OccurrenceView;
}

export interface HistoryPeriodGroup {
  periodId: string;
  start: string;
  end: string;
  label: string;
  status: PeriodStatus;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  entries: OccurrenceView[];
}

export interface EntriesHistoryView {
  periods: HistoryPeriodGroup[];
  totalOccurrences: number;
}

export interface SpikeInfo {
  app_name: string;
  core_version: string;
  platform: "desktop" | "android" | "ios";
  /** True in Kagen Dev, which runs beside the daily app with its own data. */
  is_dev_build: boolean;
  oauth_configured: boolean;
  android_redirect_uri: string;
  signed_in: boolean;
  user_email: string | null;
  user_name: string | null;
  has_refresh_token: boolean;
  token_expires_at_ms: number | null;
}

export interface DataLocationInfo {
  installStatus: "installed" | "portable" | "orphanedInstall" | "other";
  dataLocation: "local" | "appdata";
  dataFolder: string;
  otherDataFolder: string;
  canUseLocalData: boolean;
}

export interface AndroidUpdateCheckResult {
  currentVersion: string;
  checkedAt: string;
  updateAvailable: boolean;
  latestVersion: string | null;
  releaseDate: string | null;
  notes: string | null;
  abi: string | null;
  apkFileName: string | null;
  downloadUrl: string | null;
  releaseUrl: string | null;
  sizeBytes: number | null;
  sha256: string | null;
}

export interface SyncMetaStatus {
  lastSyncedDataTs: number;
  lastSyncedAtMs: number | null;
  currentDataTs: number;
  hasPendingChanges: boolean;
}

export interface SetupCategory {
  id: string;
  name: string;
  icon: string;
}

/** What the setup wizard saves. A skipped step leaves its part out. */
export interface SetupChoices {
  currency?: string;
  currencyFormat?: CurrencyFormat;
  numberFormat?: NumberFormat;
  startDay?: number;
  startingBalanceMinor?: number;
  categories?: SetupCategory[];
}

export interface SyncResult {
  data: KagenData;
  syncedAtMs: number;
  createdRemote: boolean;
  /** Google Drive already had a budget with something in it. */
  foundBudget: boolean;
  localRevision: number;
  changedLocal: boolean;
  hasPendingChanges: boolean;
}

export interface EntryPatch {
  name?: string | null;
  subtitle?: string | null;
  categoryId?: string | null;
  amountMinor?: number | null;
  date?: string | null;
  frequencyMonths?: number | null;
  endDate?: string | null;
  totalMonths?: number | null;
  cancelReminder?: CancelReminder | null;
  confirmFrom?: string | null;
  accountId?: string;
  transferAccountId?: string;
}

export interface OverridePatch {
  skipped?: boolean;
  name?: string | null;
  subtitle?: string | null;
  categoryId?: string | null;
  amountMinor?: number | null;
  date?: string | null;
}

export interface SettingsPatch {
  currency?: string;
  allowedOverdraftMinor?: number;
  renewalsCount?: number;
  renewalsMinFrequency?: number;
  wholeUnitsOnly?: boolean;
  currencyFormat?: CurrencyFormat;
  numberFormat?: NumberFormat;
  defaultSavingsDirection?: SavingsDirection;
  colorsByFamily?: boolean;
  mainAccountId?: string;
}

export interface UiStatePatch {
  insightsExcludeEmpty?: boolean;
  insightsExcludeNoIncome?: boolean;
  insightsExcludeNoExpenses?: boolean;
  insightsMinEntries?: number;
  insightsStartPeriod?: string;
  insightsPeriodRange?: InsightsPeriodRange;
  balancePromptDismissedPeriod?: string | null;
  entriesGroupByCategory?: boolean;
  entriesSort?: string;
}
