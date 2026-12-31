import { invoke } from "@tauri-apps/api/core";
import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link";
import { openUrl } from "@tauri-apps/plugin-opener";
import { createOAuthLinkClaimer, subscribeToOAuthLinks } from "./oauthCallbacks.ts";
import type {
  Account,
  AndroidUpdateCheckResult,
  CancelReminder,
  Category,
  CategoryFamily,
  DashboardPayload,
  DataLocationInfo,
  EarlyPayment,
  EntriesHistoryView,
  Entry,
  EntryPatch,
  InsightsView,
  KagenData,
  LastPayment,
  NudgePeriodMode,
  OccurrenceView,
  OverridePatch,
  RecurringRuleView,
  ReminderOsStatus,
  SavingsAdjustment,
  SavingsSummaryView,
  SettingsPatch,
  SetupChoices,
  SnoozeMode,
  SpikeInfo,
  StopOptions,
  StartDayScope,
  SyncMetaStatus,
  SyncResult,
  Template,
  UiStatePatch,
} from "./types.ts";

interface PreparedAndroidOAuth {
  auth_url: string;
  redirect_uri: string;
}

// Shared by every subscription, so subscribing again never replays a handled link.
const claimOAuthLink = createOAuthLinkClaimer(
  typeof localStorage === "undefined" ? undefined : localStorage,
);

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export const kagenAdapter = {
  openExternal(url: string): Promise<void> {
    return openUrl(url);
  },

  getRuntimeInfo(): Promise<SpikeInfo> {
    return invoke<SpikeInfo>("get_spike_info");
  },

  paintWindow(solid: boolean, dark: boolean): Promise<void> {
    return invoke<void>("paint_window", { solid, dark });
  },

  async signIn(platform: SpikeInfo["platform"]): Promise<SpikeInfo | "pending_android"> {
    if (platform === "desktop") {
      return invoke<SpikeInfo>("start_desktop_oauth");
    }
    const prepared = await invoke<PreparedAndroidOAuth>("prepare_android_oauth");
    await openUrl(prepared.auth_url);
    return "pending_android";
  },

  completeAndroidOAuth(callbackUrl: string): Promise<SpikeInfo> {
    return invoke<SpikeInfo>("complete_android_oauth", { callbackUrl });
  },

  refreshToken(): Promise<SpikeInfo> {
    return invoke<SpikeInfo>("refresh_google_token");
  },

  clearLocalSession(): Promise<SpikeInfo> {
    return invoke<SpikeInfo>("clear_local_session");
  },

  subscribeOAuthCallbacks(onCallbackUrl: (url: string) => void): Promise<() => void> {
    return subscribeToOAuthLinks({ getCurrent, onOpenUrl }, claimOAuthLink, onCallbackUrl);
  },

  loadData(): Promise<KagenData> {
    return invoke<KagenData>("load_kagen_data");
  },

  hasBudget(): Promise<boolean> {
    return invoke<boolean>("has_budget");
  },

  completeSetup(
    choices: SetupChoices,
    todayStr: string,
    firstLaunch: boolean,
  ): Promise<KagenData> {
    return invoke<KagenData>("complete_setup", { choices, todayStr, firstLaunch });
  },

  saveData(data: KagenData): Promise<KagenData> {
    return invoke<KagenData>("save_kagen_data", { data });
  },

  computeDashboard(
    data: KagenData,
    periodId: string,
    todayStr: string,
  ): Promise<DashboardPayload> {
    return invoke<DashboardPayload>("compute_dashboard", { data, periodId, todayStr });
  },

  computeInsights(data: KagenData, todayStr: string, count?: number): Promise<InsightsView> {
    return invoke<InsightsView>("compute_insights_view", {
      data,
      todayStr,
      count: count ?? null,
    });
  },

  /** The first savings account when none is given. */
  computeSavings(
    data: KagenData,
    todayStr: string,
    accountId: string | null = null,
  ): Promise<SavingsSummaryView> {
    return invoke<SavingsSummaryView>("compute_savings_view", { data, todayStr, accountId });
  },

  computeRecurringRules(data: KagenData, todayStr: string): Promise<RecurringRuleView[]> {
    return invoke<RecurringRuleView[]>("compute_recurring_rules_view", { data, todayStr });
  },

  computeEntriesHistory(
    data: KagenData,
    todayStr: string,
    includeFuture = false,
  ): Promise<EntriesHistoryView> {
    return invoke<EntriesHistoryView>("compute_entries_history_view", {
      data,
      todayStr,
      includeFuture,
    });
  },

  upsertSavingsAdjustment(adjustment: SavingsAdjustment): Promise<KagenData> {
    return invoke<KagenData>("upsert_savings_adjustment", { adjustment });
  },

  deleteSavingsAdjustment(adjustmentId: string): Promise<KagenData> {
    return invoke<KagenData>("delete_savings_adjustment", { adjustmentId });
  },

  upsertEntry(entry: Entry): Promise<KagenData> {
    return invoke<KagenData>("upsert_entry", { entry });
  },

  deleteEntry(entryId: string): Promise<KagenData> {
    return invoke<KagenData>("delete_entry", { entryId });
  },

  deleteSeries(seriesId: string): Promise<KagenData> {
    return invoke<KagenData>("delete_series", { seriesId });
  },

  /** When this period starts, and the `following` ones after it. */
  listPeriodStarts(data: KagenData, periodId: string, following: number): Promise<string[]> {
    return invoke<string[]>("list_period_starts", { data, periodId, following });
  },

  previewEarlyPayment(
    data: KagenData,
    entryId: string,
    periodId: string,
    payDate: string,
  ): Promise<EarlyPayment> {
    return invoke<EarlyPayment>("preview_early_payment", { data, entryId, periodId, payDate });
  },

  /** With `shiftFollowing`, the next payments are due on that day of the month too. */
  payEarly(
    entryId: string,
    periodId: string,
    payDate: string,
    shiftFollowing: boolean,
  ): Promise<KagenData> {
    return invoke<KagenData>("pay_early_cmd", { entryId, periodId, payDate, shiftFollowing });
  },

  confirmPayment(
    entryId: string,
    periodId: string,
    paidOn: string,
    amountMinor: number | null = null,
  ): Promise<KagenData> {
    return invoke<KagenData>("confirm_payment_cmd", { entryId, periodId, paidOn, amountMinor });
  },

  /** The payment waits for confirmation, and is expected on `until`. */
  expectPaymentLate(entryId: string, periodId: string, until: string): Promise<KagenData> {
    return invoke<KagenData>("expect_payment_late_cmd", { entryId, periodId, until });
  },

  computeStopOptions(
    data: KagenData,
    entryId: string,
    periodId: string,
    todayStr: string,
  ): Promise<StopOptions> {
    return invoke<StopOptions>("compute_stop_options", { data, entryId, periodId, todayStr });
  },

  /** Stops a rule after its last payment due by `until`. Payments already made always stay. */
  stopEntry(
    entryId: string,
    until: string,
    todayStr: string,
  ): Promise<{ data: KagenData; ending: LastPayment }> {
    return invoke("stop_entry_cmd", { entryId, until, todayStr });
  },

  keepRenewing(entryId: string): Promise<KagenData> {
    return invoke<KagenData>("keep_renewing_cmd", { entryId });
  },

  /** The payments of the old and new plans in the period the new one starts in. */
  previewPlanChange(
    data: KagenData,
    replaced: readonly string[],
    plan: Entry,
    todayStr: string,
  ): Promise<OccurrenceView[]> {
    return invoke<OccurrenceView[]>("preview_plan_change", { data, replaced, plan, todayStr });
  },

  changePlan(
    replaced: readonly string[],
    plan: Entry,
    todayStr: string,
  ): Promise<{ data: KagenData; addedId: string }> {
    return invoke("change_plan_cmd", { replaced, plan, todayStr });
  },

  /** Puts entries back as they were, and takes away the plan that was added. */
  undoPlanChange(previous: readonly Entry[], addedId: string | null): Promise<KagenData> {
    return invoke<KagenData>("undo_plan_change_cmd", { previous, addedId });
  },

  /** A rule counts again from `resumeOn`, or only once it is resumed when that is left out. */
  pauseEntry(
    entryId: string,
    fromPeriodOrDate: string,
    resumeOn: string | null = null,
  ): Promise<KagenData> {
    return invoke<KagenData>("pause_entry_cmd", { entryId, fromPeriodOrDate, resumeOn });
  },

  resumeEntry(
    entryId: string,
    resumePeriodOrDate: string,
    moveOneTimeToDate?: string | null,
    /** A period of the pause to end, when the rule may have several. */
    pausedIn: string | null = null,
  ): Promise<KagenData> {
    return invoke<KagenData>("resume_entry_cmd", {
      entryId,
      resumePeriodOrDate,
      moveOneTimeToDate: moveOneTimeToDate ?? null,
      pausedIn,
    });
  },

  applyEntryOverride(
    entryId: string,
    periodId: string,
    patch: OverridePatch,
  ): Promise<KagenData> {
    return invoke<KagenData>("apply_entry_override", { entryId, periodId, patch });
  },

  removeEntryOverride(entryId: string, periodId: string): Promise<KagenData> {
    return invoke<KagenData>("remove_entry_override", { entryId, periodId });
  },

  applyEditForward(
    entryId: string,
    fromPeriodId: string,
    patch: EntryPatch,
  ): Promise<KagenData> {
    return invoke<KagenData>("apply_edit_forward", { entryId, fromPeriodId, patch });
  },

  applySeriesDetails(
    seriesId: string,
    name: string | null,
    categoryId: string | null,
  ): Promise<KagenData> {
    return invoke<KagenData>("apply_series_details", { seriesId, name, categoryId });
  },

  applyDefaultStartDay(
    todayStr: string,
    newStartDay: number,
    scope: StartDayScope = "current_and_future",
  ): Promise<KagenData> {
    return invoke<KagenData>("apply_default_start_day", { todayStr, newStartDay, scope });
  },

  applyNudgePeriodStart(
    periodId: string,
    newStartStr: string,
    mode: NudgePeriodMode = "shift_full_period",
  ): Promise<KagenData> {
    return invoke<KagenData>("apply_nudge_period_start", { periodId, newStartStr, mode });
  },

  applyPeriodStartingBalance(
    periodId: string,
    startingBalanceMinor: number | null,
    confirmed: boolean,
    /** Checking when left out. */
    accountId: string | null = null,
  ): Promise<KagenData> {
    return invoke<KagenData>("apply_period_starting_balance", {
      periodId,
      startingBalanceMinor,
      confirmed,
      accountId,
    });
  },

  upsertAccount(account: Account): Promise<KagenData> {
    return invoke<KagenData>("upsert_account_cmd", { account });
  },

  deleteAccount(accountId: string): Promise<KagenData> {
    return invoke<KagenData>("delete_account_cmd", { accountId });
  },

  reorderAccounts(ids: readonly string[]): Promise<KagenData> {
    return invoke<KagenData>("reorder_accounts_cmd", { ids });
  },

  upsertCategory(category: Category): Promise<KagenData> {
    return invoke<KagenData>("upsert_category", { category });
  },

  reorderCategories(orderedIds: string[]): Promise<KagenData> {
    return invoke<KagenData>("reorder_categories", { orderedIds });
  },

  deleteCategory(categoryId: string): Promise<KagenData> {
    return invoke<KagenData>("delete_category", { categoryId });
  },

  upsertFamily(family: CategoryFamily): Promise<KagenData> {
    return invoke<KagenData>("upsert_family", { family });
  },

  deleteFamily(familyId: string): Promise<KagenData> {
    return invoke<KagenData>("delete_family", { familyId });
  },

  resetFamilies(): Promise<KagenData> {
    return invoke<KagenData>("reset_families");
  },

  upsertTemplate(template: Template): Promise<KagenData> {
    return invoke<KagenData>("upsert_template", { template });
  },

  deleteTemplate(templateId: string): Promise<KagenData> {
    return invoke<KagenData>("delete_template", { templateId });
  },

  saveSettingsPatch(patch: SettingsPatch): Promise<KagenData> {
    return invoke<KagenData>("save_settings_patch", { patch });
  },

  saveUiStatePatch(patch: UiStatePatch): Promise<KagenData> {
    return invoke<KagenData>("save_ui_state_patch", { patch });
  },

  getSyncMeta(): Promise<SyncMetaStatus> {
    return invoke<SyncMetaStatus>("get_sync_meta");
  },

  syncDrive(): Promise<SyncResult> {
    return invoke<SyncResult>("sync_drive_data");
  },

  exportBackupJson(): Promise<string> {
    return invoke<string>("export_backup_json");
  },

  importBackupJson(jsonStr: string): Promise<KagenData> {
    return invoke<KagenData>("import_backup_json", { jsonStr });
  },

  resetAllData(): Promise<KagenData> {
    return invoke<KagenData>("reset_all_data");
  },

  setCancelReminder(
    entryId: string,
    reminder: CancelReminder | null,
  ): Promise<KagenData> {
    return invoke<KagenData>("set_cancel_reminder", { entryId, reminder });
  },

  markSubscriptionCancelled(
    entryId: string,
    renewalDate: string,
  ): Promise<KagenData> {
    return invoke<KagenData>("mark_subscription_cancelled", {
      entryId,
      renewalDate,
    });
  },

  snoozeCancelReminder(
    entryId: string,
    mode: SnoozeMode,
    todayStr: string,
  ): Promise<KagenData> {
    return invoke<KagenData>("snooze_cancel_reminder", {
      entryId,
      mode,
      todayStr,
    });
  },

  dismissCancelReminder(entryId: string): Promise<KagenData> {
    return invoke<KagenData>("dismiss_cancel_reminder", { entryId });
  },

  syncReminderNotifications(
    enabled: boolean,
    todayStr: string,
  ): Promise<ReminderOsStatus> {
    return invoke<ReminderOsStatus>("sync_reminder_notifications", {
      enabled,
      todayStr,
    });
  },

  getReminderNotificationStatus(
    enabled: boolean,
    todayStr: string,
  ): Promise<ReminderOsStatus> {
    return invoke<ReminderOsStatus>("get_reminder_notification_status", {
      enabled,
      todayStr,
    });
  },

  sendTestReminderNotification(): Promise<string> {
    return invoke<string>("send_test_reminder_notification");
  },

  getDataLocationInfo(): Promise<DataLocationInfo | null> {
    return invoke<DataLocationInfo | null>("get_data_location_info");
  },

  openDataFolder(): Promise<void> {
    return invoke<void>("open_data_folder");
  },

  moveDataLocation(toLocal: boolean): Promise<void> {
    return invoke<void>("move_data_location", { toLocal });
  },

  checkAndroidUpdate(): Promise<AndroidUpdateCheckResult> {
    return invoke<AndroidUpdateCheckResult>("check_android_update");
  },
};
