import { invoke } from "@tauri-apps/api/core";
import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  Category,
  DashboardPayload,
  Entry,
  EntryPatch,
  InsightsView,
  KagenData,
  NudgePeriodMode,
  OverridePatch,
  SettingsPatch,
  SpikeInfo,
  StartDayScope,
  SyncResult,
  Template,
  UiStatePatch,
} from "./types.ts";

interface PreparedAndroidOAuth {
  auth_url: string;
  redirect_uri: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export const kagenAdapter = {
  getRuntimeInfo(): Promise<SpikeInfo> {
    return invoke<SpikeInfo>("get_spike_info");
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

  async subscribeOAuthCallbacks(onCallbackUrl: (url: string) => void): Promise<() => void> {
    const seen = new Set<string>();
    const dispatch = (urls: string[] | null | undefined) => {
      if (!urls) return;
      for (const url of urls) {
        if (!url.includes("/oauth2redirect") || seen.has(url)) continue;
        seen.add(url);
        onCallbackUrl(url);
      }
    };

    try {
      const initialUrls = await getCurrent();
      dispatch(initialUrls);
    } catch {
      // Desktop startup does not use deep-link intents.
    }

    return onOpenUrl((urls) => dispatch(urls));
  },

  loadData(): Promise<KagenData> {
    return invoke<KagenData>("load_kagen_data");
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

  computeInsights(data: KagenData, todayStr: string, count = 12): Promise<InsightsView> {
    return invoke<InsightsView>("compute_insights_view", { data, todayStr, count });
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
  ): Promise<KagenData> {
    return invoke<KagenData>("apply_period_starting_balance", {
      periodId,
      startingBalanceMinor,
      confirmed,
    });
  },

  upsertCategory(category: Category): Promise<KagenData> {
    return invoke<KagenData>("upsert_category", { category });
  },

  reorderCategories(orderedIds: string[]): Promise<KagenData> {
    return invoke<KagenData>("reorder_categories", { orderedIds });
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
};
