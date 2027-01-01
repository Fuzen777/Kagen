use crate::budget_file::{
    BUDGET_FILE, OLD_BUDGET_FILE, find_budget, keep_older_format, read_budget,
};
use kagen_core::accounts::{
    CHECKING, FIRST_SAVINGS, delete_account, reorder_accounts, savings_id, upsert_account,
};
use kagen_core::date::LocalDate;
use kagen_core::families::{
    delete_family as core_delete_family, reset_families as core_reset_families,
    upsert_family as core_upsert_family,
};
use kagen_core::merge::{
    build_import_data, build_reset_data, max_data_timestamp, merge_data, next_timestamp,
    record_tombstone,
};
use kagen_core::model::{
    Account, CancelReminder, Category, CategoryFamily, CurrencyFormat, Entry, EntrySchedule,
    KagenData, NumberFormat, SavingsAdjustment, SavingsDirection, Template, TombstoneEntity,
    normalize_cancel_reminder, normalize_optional_text,
};
use kagen_core::payments::{
    EarlyPayment, compute_overdue, confirm_payment, expect_payment_late, pay_early,
    preview_early_payment as core_preview_early_payment, tie_changes_to_payments,
};
use kagen_core::periods::{
    EntryPatch, NudgePeriodMode, OverridePatch, StartDayScope, clear_entry_override,
    delete_category_and_reassign, edit_entry_forward, edit_series_details, ensure_period_record,
    next_series_version, nudge_period_start_with_mode, pause_entry, period_by_id, period_for_date,
    period_starts, resume_entry, set_entry_override, shift_period, short_series_id,
    update_default_start_day_with_scope,
};
use kagen_core::plans::{
    LastPayment, StopOptions, change_plan, keep_renewing, preview_change_plan, stop_entry,
    stop_options, undo_plan_change,
};
use kagen_core::projections::{
    AccountPeriodView, EntriesHistoryView, InsightsView, OccurrenceView, PeriodSummary, RadarView,
    RecurringRuleView, compute_entries_history, compute_insights, compute_insights_for_ui_state,
    compute_overdue_paused, compute_period_summary, compute_radar, compute_recurring_rules,
};
use kagen_core::reminders::{
    SnoozeMode, dismiss_cancel_reminder as core_dismiss_cancel_reminder,
    mark_subscription_cancelled as core_mark_subscription_cancelled,
    set_cancel_reminder as core_set_cancel_reminder,
    snooze_cancel_reminder as core_snooze_cancel_reminder,
};
use kagen_core::savings::{SavingsSummaryView, compute_savings};
use kagen_core::setup::{SetupChoices, apply_setup, has_content, is_untouched};
use kagen_core::storage::{parse_budget, serialize_budget};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

const SYNC_META_FILE_NAME: &str = "kagen-sync-meta.json";
const BACKUP_FILE_NAME: &str = "kagen-budget.backup.json";
const DRIVE_FILES: DriveFiles = drive_files(crate::IS_DEV_BUILD);

struct DriveFiles {
    budget: &'static str,
    /// What Kagen 0.4 and older sync. It is only read, to start the new file from, and never changed or deleted.
    old_budget: &'static str,
}

/// Kagen Dev never reads or writes the daily app's budget on Google Drive.
const fn drive_files(is_dev_build: bool) -> DriveFiles {
    if is_dev_build {
        DriveFiles {
            budget: "kagen-dev-budget.json",
            old_budget: "kagen-dev-data.json",
        }
    } else {
        DriveFiles {
            budget: BUDGET_FILE,
            old_budget: OLD_BUDGET_FILE,
        }
    }
}

const DRIVE_API: &str = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3";

/// Serializes all local JSON mutations and guarantees at most one Google Drive sync runs at a time.
#[derive(Default)]
pub struct StoreState {
    local_lock: Arc<std::sync::Mutex<()>>,
    local_revision: AtomicU64,
    sync_lock: tokio::sync::Mutex<()>,
    sync_in_flight: Arc<AtomicBool>,
}

struct SyncBusyGuard(Arc<AtomicBool>);

impl Drop for SyncBusyGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl StoreState {
    #[cfg_attr(any(target_os = "android", target_os = "ios"), allow(dead_code))]
    pub fn sync_in_flight_flag(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.sync_in_flight)
    }

    #[cfg_attr(any(target_os = "android", target_os = "ios"), allow(dead_code))]
    pub fn local_lock_handle(&self) -> Arc<std::sync::Mutex<()>> {
        Arc::clone(&self.local_lock)
    }

    fn lock_local(&self) -> Result<std::sync::MutexGuard<'_, ()>, String> {
        self.local_lock
            .lock()
            .map_err(|_| "Local store lock poisoned".to_string())
    }

    fn read_snapshot(&self, app: &AppHandle) -> Result<(KagenData, u64), String> {
        let _guard = self.lock_local()?;
        let data = read_local(app)?;
        let rev = self.local_revision.load(Ordering::SeqCst);
        Ok((data, rev))
    }

    pub fn load_snapshot_data(&self, app: &AppHandle) -> Result<KagenData, String> {
        let (data, _) = self.read_snapshot(app)?;
        Ok(data)
    }

    fn mutate_local<R>(
        &self,
        app: &AppHandle,
        f: impl FnOnce(&mut KagenData, u64) -> Result<(bool, R), String>,
    ) -> Result<(KagenData, u64, R), String> {
        let _guard = self.lock_local()?;
        let mut data = read_local(app)?;
        let ts = next_timestamp(&data, now_ms());
        let (dirty, out) = f(&mut data, ts)?;
        if dirty {
            // An entry may have another day now, and what was changed for its payments goes along.
            tie_changes_to_payments(&mut data);
            write_local(app, &data)?;
            let rev = self.local_revision.fetch_add(1, Ordering::SeqCst) + 1;
            Ok((data, rev, out))
        } else {
            let rev = self.local_revision.load(Ordering::SeqCst);
            Ok((data, rev, out))
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardPayload {
    pub summary: PeriodSummary,
    pub radar: RadarView,
    pub overdue_paused: Vec<OccurrenceView>,
    pub overdue_unconfirmed: Vec<OccurrenceView>,
    /// Every account over the period of today, whichever one is shown.
    pub accounts_today: Vec<AccountPeriodView>,
    pub current_period_end: String,
    pub prev_period_id: String,
    pub next_period_id: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncMeta {
    pub last_synced_data_ts: u64,
    pub last_synced_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncMetaStatus {
    pub last_synced_data_ts: u64,
    pub last_synced_at_ms: Option<u64>,
    pub current_data_ts: u64,
    pub has_pending_changes: bool,
}

pub fn compute_has_pending_changes(current_data_ts: u64, last_synced_data_ts: u64) -> bool {
    current_data_ts > last_synced_data_ts
}

fn read_sync_meta_from_dir(dir: &Path) -> SyncMeta {
    let path = dir.join(SYNC_META_FILE_NAME);
    if !path.exists() {
        return SyncMeta::default();
    }
    fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<SyncMeta>(&raw).ok())
        .unwrap_or_default()
}

fn write_sync_meta_to_dir(dir: &Path, meta: &SyncMeta) -> Result<(), String> {
    fs::create_dir_all(dir)
        .map_err(|err| format!("Failed to create sync meta directory: {err}"))?;
    let path = dir.join(SYNC_META_FILE_NAME);
    let tmp = dir.join(format!("kagen-sync-meta.{}.tmp", Uuid::new_v4().simple()));
    let bytes = serde_json::to_vec_pretty(meta)
        .map_err(|err| format!("Failed to serialize sync meta: {err}"))?;
    let write_res = (|| -> Result<(), String> {
        let mut file = fs::File::create(&tmp)
            .map_err(|err| format!("Failed to create temp sync meta file: {err}"))?;
        file.write_all(&bytes)
            .map_err(|err| format!("Failed to write temp sync meta file: {err}"))?;
        file.sync_all()
            .map_err(|err| format!("Failed to flush temp sync meta file: {err}"))?;
        drop(file);
        fs::rename(&tmp, &path)
            .map_err(|err| format!("Failed to finalize sync meta file: {err}"))?;
        Ok(())
    })();
    if write_res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    write_res
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncResult {
    pub data: KagenData,
    pub synced_at_ms: u64,
    pub created_remote: bool,
    /// Google Drive already had a budget with something in it.
    pub found_budget: bool,
    pub local_revision: u64,
    pub changed_local: bool,
    pub has_pending_changes: bool,
}

#[derive(Debug, Deserialize)]
struct DriveListResp {
    files: Option<Vec<DriveFileMeta>>,
}

#[derive(Debug, Deserialize)]
struct DriveFileMeta {
    id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub currency: Option<String>,
    pub allowed_overdraft_minor: Option<i64>,
    pub renewals_count: Option<usize>,
    pub renewals_min_frequency: Option<u32>,
    pub whole_units_only: Option<bool>,
    pub currency_format: Option<CurrencyFormat>,
    pub number_format: Option<NumberFormat>,
    pub default_savings_direction: Option<SavingsDirection>,
    pub colors_by_family: Option<bool>,
    pub main_account_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiStatePatch {
    pub insights_exclude_empty: Option<bool>,
    pub insights_exclude_no_income: Option<bool>,
    pub insights_exclude_no_expenses: Option<bool>,
    pub insights_min_entries: Option<u32>,
    pub insights_start_period: Option<String>,
    pub insights_period_range: Option<String>,
    pub balance_prompt_dismissed_period: Option<Option<String>>,
    pub entries_group_by_category: Option<bool>,
    pub entries_sort: Option<String>,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or(Duration::ZERO)
        .as_millis() as u64
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("Failed to resolve app data directory: {err}"))?;
    fs::create_dir_all(&dir)
        .map_err(|err| format!("Failed to create app data directory: {err}"))?;
    Ok(dir)
}

fn atomic_write_json(path: &Path, value: &KagenData) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Failed to resolve data file directory".to_string())?;
    let tmp = parent.join(format!("kagen-budget.{}.tmp", Uuid::new_v4().simple()));
    let text = serialize_budget(value, true)
        .map_err(|err| format!("Failed to serialize Kagen data: {err}"))?;

    let write_res = (|| -> Result<(), String> {
        let mut file = fs::File::create(&tmp)
            .map_err(|err| format!("Failed to create temp data file: {err}"))?;
        file.write_all(text.as_bytes())
            .map_err(|err| format!("Failed to write temp data file: {err}"))?;
        file.sync_all()
            .map_err(|err| format!("Failed to flush temp data file: {err}"))?;
        drop(file);
        fs::rename(&tmp, path).map_err(|err| format!("Failed to finalize data file: {err}"))?;
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    write_res
}

fn read_local(app: &AppHandle) -> Result<KagenData, String> {
    Ok(read_budget(&data_dir(app)?)?.unwrap_or_else(KagenData::empty))
}

fn write_local(app: &AppHandle, data: &KagenData) -> Result<(), String> {
    let dir = data_dir(app)?;
    keep_older_format(&dir)?;
    atomic_write_json(&dir.join(BUDGET_FILE), data)
}

fn snapshot_backup(app: &AppHandle) -> Result<(), String> {
    let dir = data_dir(app)?;
    if let Some(src) = find_budget(&dir) {
        let dst = dir.join(BACKUP_FILE_NAME);
        fs::copy(&src, &dst).map_err(|err| format!("Failed to create safety backup: {err}"))?;
    }
    Ok(())
}

fn drive_http() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|err| format!("Failed to build HTTP client: {err}"))
}

async fn list_drive_files(
    client: &reqwest::Client,
    token: &str,
    name: &str,
) -> Result<Vec<DriveFileMeta>, String> {
    let res = client
        .get(format!("{DRIVE_API}/files"))
        .query(&[
            ("spaces", "appDataFolder"),
            ("q", &format!("name='{name}' and trashed=false")),
            ("orderBy", "modifiedTime desc"),
            ("fields", "files(id,modifiedTime)"),
            ("pageSize", "50"),
        ])
        .bearer_auth(token)
        .send()
        .await
        .map_err(|err| format!("Drive lookup failed: {err}"))?;

    let status = res.status();
    if !status.is_success() {
        let body = res.text().await.unwrap_or_default();
        return Err(format!("Drive lookup failed (HTTP {status}): {body}"));
    }

    let list = res
        .json::<DriveListResp>()
        .await
        .map_err(|err| format!("Failed to parse Drive lookup response: {err}"))?;
    Ok(list.files.unwrap_or_default())
}

async fn download_drive_data(
    client: &reqwest::Client,
    token: &str,
    file_id: &str,
) -> Result<KagenData, String> {
    let res = client
        .get(format!("{DRIVE_API}/files/{file_id}"))
        .query(&[("alt", "media")])
        .bearer_auth(token)
        .send()
        .await
        .map_err(|err| format!("Drive download failed: {err}"))?;

    let status = res.status();
    if !status.is_success() {
        let body = res.text().await.unwrap_or_default();
        return Err(format!("Drive download failed (HTTP {status}): {body}"));
    }

    let raw = res
        .text()
        .await
        .map_err(|err| format!("Failed to read Drive file body: {err}"))?;
    parse_budget(&raw).map_err(|err| format!("Couldn't open the budget on Google Drive: {err}"))
}

async fn upload_drive_data(
    client: &reqwest::Client,
    token: &str,
    existing_id: Option<&str>,
    data: &KagenData,
) -> Result<String, String> {
    let json = serialize_budget(data, false)
        .map_err(|err| format!("Failed to serialize data for Drive: {err}"))?;

    if let Some(file_id) = existing_id {
        let res = client
            .patch(format!("{DRIVE_UPLOAD}/files/{file_id}"))
            .query(&[("uploadType", "media")])
            .header("Content-Type", "application/json")
            .bearer_auth(token)
            .body(json)
            .send()
            .await
            .map_err(|err| format!("Drive update failed: {err}"))?;
        let status = res.status();
        if !status.is_success() {
            let body = res.text().await.unwrap_or_default();
            return Err(format!("Drive update failed (HTTP {status}): {body}"));
        }
        return Ok(file_id.to_string());
    }

    // Create a new multipart file, strictly under the budget's own name, inside `appDataFolder`.
    let boundary = format!("kagen-boundary-{}", Uuid::new_v4());
    let metadata = serde_json::json!({
        "name": DRIVE_FILES.budget,
        "parents": ["appDataFolder"],
    })
    .to_string();
    let body = format!(
        "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{metadata}\r\n--{boundary}\r\nContent-Type: application/json\r\n\r\n{json}\r\n--{boundary}--\r\n"
    );

    let res = client
        .post(format!("{DRIVE_UPLOAD}/files"))
        .query(&[("uploadType", "multipart"), ("fields", "id")])
        .header(
            "Content-Type",
            format!("multipart/related; boundary={boundary}"),
        )
        .bearer_auth(token)
        .body(body)
        .send()
        .await
        .map_err(|err| format!("Drive create failed: {err}"))?;
    let status = res.status();
    if !status.is_success() {
        let body = res.text().await.unwrap_or_default();
        return Err(format!("Drive create failed (HTTP {status}): {body}"));
    }
    let created = res
        .json::<DriveFileMeta>()
        .await
        .map_err(|err| format!("Failed to parse Drive create response: {err}"))?;
    Ok(created.id)
}

async fn delete_drive_file(
    client: &reqwest::Client,
    token: &str,
    file_id: &str,
) -> Result<(), String> {
    let res = client
        .delete(format!("{DRIVE_API}/files/{file_id}"))
        .bearer_auth(token)
        .send()
        .await
        .map_err(|err| format!("Drive delete failed: {err}"))?;
    let status = res.status();
    if !status.is_success() && status != reqwest::StatusCode::NOT_FOUND {
        let body = res.text().await.unwrap_or_default();
        return Err(format!("Drive delete failed (HTTP {status}): {body}"));
    }
    Ok(())
}

// ── Tauri Commands ───────────────────────────────────────────────────────────

#[tauri::command]
pub fn load_kagen_data(app: AppHandle, store: State<'_, StoreState>) -> Result<KagenData, String> {
    let (data, _) = store.read_snapshot(&app)?;
    Ok(data)
}

/// Whether this device has a budget yet. The first launch is the only time it hasn't.
#[tauri::command]
pub fn has_budget(app: AppHandle) -> Result<bool, String> {
    Ok(find_budget(&data_dir(&app)?).is_some())
}

/// Saves what the setup wizard was told. Always writes the budget, even when every step was skipped, so the wizard
/// doesn't open again.
#[tauri::command]
pub fn complete_setup(
    app: AppHandle,
    store: State<'_, StoreState>,
    choices: SetupChoices,
    today_str: String,
    first_launch: bool,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, _| {
        apply_setup(data, choices, &today_str, now_ms(), first_launch)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn save_kagen_data(
    app: AppHandle,
    store: State<'_, StoreState>,
    data: KagenData,
) -> Result<KagenData, String> {
    let _guard = store.lock_local()?;
    write_local(&app, &data)?;
    store.local_revision.fetch_add(1, Ordering::SeqCst);
    Ok(data)
}

#[tauri::command]
pub fn compute_dashboard(
    data: KagenData,
    period_id: String,
    today_str: String,
) -> Result<DashboardPayload, String> {
    let bounds = period_by_id(&period_id, &data)?;
    let summary = compute_period_summary(&data, &bounds.id, &today_str)?;
    let radar = compute_radar(&data, &bounds.id, &today_str)?;
    let overdue_paused = compute_overdue_paused(&data, &today_str)?;
    let overdue_unconfirmed = compute_overdue(&data, &today_str)?;
    let current = period_for_date(&today_str, &data)?;
    let accounts_today = if current.id == bounds.id {
        summary.accounts.clone()
    } else {
        compute_period_summary(&data, &current.id, &today_str)?.accounts
    };
    let prev = shift_period(&bounds.id, -1, &data)?;
    let next = shift_period(&bounds.id, 1, &data)?;
    Ok(DashboardPayload {
        summary,
        radar,
        overdue_paused,
        overdue_unconfirmed,
        accounts_today,
        current_period_end: current.end,
        prev_period_id: prev.id,
        next_period_id: next.id,
    })
}

#[tauri::command]
pub fn compute_insights_view(
    data: KagenData,
    today_str: String,
    count: Option<usize>,
) -> Result<InsightsView, String> {
    match count {
        Some(n) => compute_insights(&data, &today_str, n),
        None => compute_insights_for_ui_state(&data, &today_str),
    }
}

#[tauri::command]
pub fn compute_savings_view(
    data: KagenData,
    today_str: String,
    account_id: Option<String>,
) -> Result<SavingsSummaryView, String> {
    let account = account_id.as_deref().unwrap_or(FIRST_SAVINGS);
    compute_savings(&data, account, &today_str)
}

#[tauri::command]
pub fn compute_recurring_rules_view(
    data: KagenData,
    today_str: String,
) -> Result<Vec<RecurringRuleView>, String> {
    compute_recurring_rules(&data, &today_str)
}

#[tauri::command]
pub fn compute_entries_history_view(
    data: KagenData,
    today_str: String,
    include_future: Option<bool>,
) -> Result<EntriesHistoryView, String> {
    compute_entries_history(&data, &today_str, include_future.unwrap_or(false))
}

#[tauri::command]
pub fn upsert_savings_adjustment(
    app: AppHandle,
    store: State<'_, StoreState>,
    mut adjustment: SavingsAdjustment,
) -> Result<KagenData, String> {
    LocalDate::parse(&adjustment.date)?;
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        if adjustment.id.trim().is_empty() {
            adjustment.id = Uuid::new_v4().to_string();
        }
        adjustment.note = normalize_optional_text(adjustment.note);
        adjustment.updated_at = ts;
        if let Some(pos) = data
            .savings_adjustments
            .iter()
            .position(|a| a.id == adjustment.id)
        {
            data.savings_adjustments[pos] = adjustment;
        } else {
            data.savings_adjustments.push(adjustment);
        }
        data.savings_adjustments.sort_by(|a, b| {
            a.date
                .cmp(&b.date)
                .then_with(|| a.updated_at.cmp(&b.updated_at))
                .then_with(|| a.id.cmp(&b.id))
        });
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn delete_savings_adjustment(
    app: AppHandle,
    store: State<'_, StoreState>,
    adjustment_id: String,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        if let Some(pos) = data
            .savings_adjustments
            .iter()
            .position(|a| a.id == adjustment_id)
        {
            data.savings_adjustments.remove(pos);
            record_tombstone(data, TombstoneEntity::SavingsAdjustment, adjustment_id, ts);
            Ok((true, ()))
        } else {
            Ok((false, ()))
        }
    })?;
    Ok(data)
}

/// Drops what doesn't apply to an entry's schedule or type, whatever the form sent.
fn tidy_entry(entry: &mut Entry, data: &KagenData) {
    entry.subtitle = normalize_optional_text(entry.subtitle.take());
    if entry.schedule == EntrySchedule::OneTime {
        entry.pause_ranges.clear();
    } else {
        entry.paused = false;
        for range in &mut entry.pause_ranges {
            if range.to.is_none()
                && range.from == entry.date
                && let Ok(bounds) = period_for_date(&range.from, data)
            {
                range.from = bounds.start;
            }
        }
    }
    if !entry.kind.is_transfer() {
        entry.transfer_account_id = savings_id();
    }
    if entry.kind.is_transfer() {
        entry.cancel_reminder = None;
        entry.confirm_from = None;
        if entry.category_id.trim().is_empty() {
            entry.category_id = "savings".to_string();
        }
    } else {
        entry.cancel_reminder = if entry.schedule == EntrySchedule::Recurring {
            entry
                .cancel_reminder
                .take()
                .and_then(normalize_cancel_reminder)
        } else {
            None
        };
    }
}

#[tauri::command]
pub fn upsert_entry(
    app: AppHandle,
    store: State<'_, StoreState>,
    mut entry: Entry,
) -> Result<KagenData, String> {
    if entry.kind.is_transfer() && entry.account_id == entry.transfer_account_id {
        return Err("Pick two different accounts for this transfer.".to_string());
    }
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        if entry.id.trim().is_empty() {
            if entry.series_id.trim().is_empty() {
                let base = loop {
                    let candidate = short_series_id(&Uuid::new_v4().to_string());
                    let exists = data
                        .entries
                        .iter()
                        .any(|e| e.series_id == candidate || e.id == format!("{candidate}-1"));
                    if !exists {
                        break candidate;
                    }
                };
                entry.series_id = base.clone();
                entry.series_version = 1;
                entry.id = format!("{base}-1");
            } else {
                let (ver, next_id) = next_series_version(data, &entry.series_id);
                entry.series_version = ver;
                entry.id = next_id;
            }
        } else if entry.series_id.trim().is_empty() {
            entry.series_id = entry.id.clone();
        }
        entry.series_version = entry.series_version.max(1);
        tidy_entry(&mut entry, data);
        entry.updated_at = ts;

        if let Some(pos) = data.entries.iter().position(|e| e.id == entry.id) {
            data.entries[pos] = entry;
        } else {
            data.entries.push(entry);
        }
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn delete_entry(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        if let Some(pos) = data.entries.iter().position(|e| e.id == entry_id) {
            data.entries.remove(pos);
            record_tombstone(data, TombstoneEntity::Entry, entry_id, ts);
            Ok((true, ()))
        } else {
            Ok((false, ()))
        }
    })?;
    Ok(data)
}

#[tauri::command]
pub fn pause_entry_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    from_period_or_date: String,
    resume_on: Option<String>,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        pause_entry(
            data,
            &entry_id,
            &from_period_or_date,
            resume_on.as_deref(),
            ts,
        )?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn list_period_starts(
    data: KagenData,
    period_id: String,
    following: usize,
) -> Result<Vec<String>, String> {
    period_starts(&data, &period_id, following)
}

#[tauri::command]
pub fn preview_early_payment(
    data: KagenData,
    entry_id: String,
    due_date: String,
    pay_date: String,
) -> Result<EarlyPayment, String> {
    core_preview_early_payment(&data, &entry_id, &due_date, &pay_date)
}

#[tauri::command]
pub fn pay_early_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    due_date: String,
    pay_date: String,
    shift_following: bool,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        pay_early(data, &entry_id, &due_date, &pay_date, shift_following, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn confirm_payment_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    due_date: String,
    paid_on: String,
    amount_minor: Option<i64>,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        confirm_payment(data, &entry_id, &due_date, &paid_on, amount_minor, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn expect_payment_late_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    due_date: String,
    until: Option<String>,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        expect_payment_late(data, &entry_id, &due_date, until.as_deref(), ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoppedEntry {
    pub data: KagenData,
    pub ending: LastPayment,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangedPlan {
    pub data: KagenData,
    pub added_id: String,
}

#[tauri::command]
pub fn compute_stop_options(
    data: KagenData,
    entry_id: String,
    due_date: String,
    today_str: String,
) -> Result<StopOptions, String> {
    stop_options(&data, &entry_id, &due_date, &today_str)
}

#[tauri::command]
pub fn stop_entry_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    until: String,
    today_str: String,
) -> Result<StoppedEntry, String> {
    let (data, _, ending) = store.mutate_local(&app, |data, ts| {
        Ok((true, stop_entry(data, &entry_id, &until, &today_str, ts)?))
    })?;
    Ok(StoppedEntry { data, ending })
}

#[tauri::command]
pub fn keep_renewing_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        keep_renewing(data, &entry_id, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn preview_plan_change(
    data: KagenData,
    replaced: Vec<String>,
    plan: Entry,
    today_str: String,
) -> Result<Vec<OccurrenceView>, String> {
    preview_change_plan(&data, &replaced, plan, &today_str)
}

#[tauri::command]
pub fn change_plan_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    replaced: Vec<String>,
    mut plan: Entry,
    today_str: String,
) -> Result<ChangedPlan, String> {
    let (data, _, added_id) = store.mutate_local(&app, |data, ts| {
        tidy_entry(&mut plan, data);
        Ok((true, change_plan(data, &replaced, plan, &today_str, ts)?.id))
    })?;
    Ok(ChangedPlan { data, added_id })
}

/// Undoes stopping or changing plan, from the entries as they were.
#[tauri::command]
pub fn undo_plan_change_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    previous: Vec<Entry>,
    added_id: Option<String>,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        undo_plan_change(data, previous, added_id.as_deref(), ts);
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn resume_entry_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    resume_period_or_date: String,
    move_one_time_to_date: Option<String>,
    paused_in: Option<String>,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        resume_entry(
            data,
            &entry_id,
            &resume_period_or_date,
            move_one_time_to_date.as_deref(),
            paused_in.as_deref(),
            ts,
        )?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn delete_series(
    app: AppHandle,
    store: State<'_, StoreState>,
    series_id: String,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        let mut removed_ids = Vec::new();
        data.entries.retain(|entry| {
            if entry.series_id == series_id {
                removed_ids.push(entry.id.clone());
                false
            } else {
                true
            }
        });
        if removed_ids.is_empty() {
            return Ok((false, ()));
        }
        for id in removed_ids {
            record_tombstone(data, TombstoneEntity::Entry, id, ts);
        }
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn apply_entry_override(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    due_date: String,
    patch: OverridePatch,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        set_entry_override(data, &entry_id, &due_date, patch, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn remove_entry_override(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    due_date: String,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        let before = data.period_overrides.len();
        clear_entry_override(data, &entry_id, &due_date, ts);
        Ok((data.period_overrides.len() != before, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn apply_edit_forward(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    from_period_id: String,
    patch: EntryPatch,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        edit_entry_forward(data, &entry_id, &from_period_id, patch, String::new(), ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn apply_series_details(
    app: AppHandle,
    store: State<'_, StoreState>,
    series_id: String,
    name: Option<String>,
    category_id: Option<String>,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        let updated = edit_series_details(data, &series_id, name, category_id, ts);
        Ok((updated > 0, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn apply_default_start_day(
    app: AppHandle,
    store: State<'_, StoreState>,
    today_str: String,
    new_start_day: u8,
    scope: Option<StartDayScope>,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        update_default_start_day_with_scope(
            data,
            &today_str,
            new_start_day,
            scope.unwrap_or_default(),
            ts,
        )?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn apply_nudge_period_start(
    app: AppHandle,
    store: State<'_, StoreState>,
    period_id: String,
    new_start_str: String,
    mode: Option<NudgePeriodMode>,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        nudge_period_start_with_mode(
            data,
            &period_id,
            &new_start_str,
            mode.unwrap_or_default(),
            ts,
        )?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn upsert_account_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    mut account: Account,
) -> Result<KagenData, String> {
    if account.id.trim().is_empty() {
        account.id = Uuid::new_v4().to_string();
    }
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        upsert_account(data, account, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn delete_account_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    account_id: String,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        delete_account(data, &account_id, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn reorder_accounts_cmd(
    app: AppHandle,
    store: State<'_, StoreState>,
    ids: Vec<String>,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        reorder_accounts(data, &ids, ts);
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn apply_period_starting_balance(
    app: AppHandle,
    store: State<'_, StoreState>,
    period_id: String,
    starting_balance_minor: Option<i64>,
    confirmed: bool,
    account_id: Option<String>,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        let rec = ensure_period_record(data, &period_id, ts)?;
        let account = account_id.as_deref().unwrap_or(CHECKING);
        rec.set_starting_balance_of(account, starting_balance_minor);
        rec.starting_balance_confirmed = confirmed;
        rec.updated_at = ts;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn upsert_category(
    app: AppHandle,
    store: State<'_, StoreState>,
    mut category: Category,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        if category.id.trim().is_empty() {
            category.id = Uuid::new_v4().to_string();
        }
        category.updated_at = ts;
        if let Some(pos) = data.categories.iter().position(|c| c.id == category.id) {
            data.categories[pos] = category;
        } else {
            data.categories.push(category);
        }
        data.categories.sort_by(|a, b| {
            a.sort_order
                .cmp(&b.sort_order)
                .then_with(|| a.id.cmp(&b.id))
        });
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn reorder_categories(
    app: AppHandle,
    store: State<'_, StoreState>,
    ordered_ids: Vec<String>,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        for (idx, id) in ordered_ids.iter().enumerate() {
            if let Some(cat) = data.categories.iter_mut().find(|c| &c.id == id) {
                cat.sort_order = idx as u32;
                cat.updated_at = ts;
            }
        }
        data.categories.sort_by(|a, b| {
            a.sort_order
                .cmp(&b.sort_order)
                .then_with(|| a.id.cmp(&b.id))
        });
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn delete_category(
    app: AppHandle,
    store: State<'_, StoreState>,
    category_id: String,
) -> Result<KagenData, String> {
    let (data, _, _) = store.mutate_local(&app, |data, ts| {
        delete_category_and_reassign(data, &category_id, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn upsert_family(
    app: AppHandle,
    store: State<'_, StoreState>,
    mut family: CategoryFamily,
) -> Result<KagenData, String> {
    if family.id.trim().is_empty() {
        family.id = Uuid::new_v4().to_string();
    }
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        core_upsert_family(data, family, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn delete_family(
    app: AppHandle,
    store: State<'_, StoreState>,
    family_id: String,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        core_delete_family(data, &family_id, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn reset_families(app: AppHandle, store: State<'_, StoreState>) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        core_reset_families(data, ts);
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn upsert_template(
    app: AppHandle,
    store: State<'_, StoreState>,
    mut template: Template,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        if template.id.trim().is_empty() {
            template.id = Uuid::new_v4().to_string();
        }
        template.label = normalize_optional_text(template.label);
        template.name = template.name.trim().to_string();
        template.subtitle = normalize_optional_text(template.subtitle);
        template.category_id = template.category_id.trim().to_string();
        template.amount_minor = template.amount_minor.filter(|&v| v > 0);
        template.updated_at = ts;
        if let Some(pos) = data.templates.iter().position(|t| t.id == template.id) {
            data.templates[pos] = template;
        } else {
            data.templates.push(template);
        }
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn delete_template(
    app: AppHandle,
    store: State<'_, StoreState>,
    template_id: String,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        if let Some(pos) = data.templates.iter().position(|t| t.id == template_id) {
            data.templates.remove(pos);
            record_tombstone(data, TombstoneEntity::Template, template_id, ts);
            Ok((true, ()))
        } else {
            Ok((false, ()))
        }
    })?;
    Ok(data)
}

#[tauri::command]
pub fn save_settings_patch(
    app: AppHandle,
    store: State<'_, StoreState>,
    patch: SettingsPatch,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        let mut dirty = false;
        if let Some(currency) = patch.currency {
            data.settings.currency = currency.trim().to_uppercase();
            data.settings_timestamps.insert("currency".into(), ts);
            dirty = true;
        }
        if let Some(overdraft) = patch.allowed_overdraft_minor {
            data.settings.allowed_overdraft_minor = overdraft;
            data.settings_timestamps
                .insert("allowedOverdraftMinor".into(), ts);
            dirty = true;
        }
        if let Some(count) = patch.renewals_count {
            data.settings.renewals_count = count.clamp(1, 30);
            data.settings_timestamps.insert("renewalsCount".into(), ts);
            dirty = true;
        }
        if let Some(freq) = patch.renewals_min_frequency {
            data.settings.renewals_min_frequency = freq.clamp(2, 24);
            data.settings_timestamps
                .insert("renewalsMinFrequency".into(), ts);
            dirty = true;
        }
        if let Some(whole_units_only) = patch.whole_units_only {
            data.settings.whole_units_only = whole_units_only;
            data.settings_timestamps.insert("wholeUnitsOnly".into(), ts);
            dirty = true;
        }
        if let Some(currency_format) = patch.currency_format {
            data.settings.currency_format = currency_format;
            data.settings_timestamps.insert("currencyFormat".into(), ts);
            dirty = true;
        }
        if let Some(number_format) = patch.number_format {
            data.settings.number_format = number_format;
            data.settings_timestamps.insert("numberFormat".into(), ts);
            dirty = true;
        }
        if let Some(direction) = patch.default_savings_direction {
            data.settings.default_savings_direction = direction;
            data.settings_timestamps
                .insert("defaultSavingsDirection".into(), ts);
            dirty = true;
        }
        if let Some(colors_by_family) = patch.colors_by_family {
            data.settings.colors_by_family = colors_by_family;
            data.settings_timestamps.insert("colorsByFamily".into(), ts);
            dirty = true;
        }
        if let Some(id) = patch.main_account_id {
            data.settings.main_account_id = id;
            data.settings_timestamps.insert("mainAccountId".into(), ts);
            dirty = true;
        }
        Ok((dirty, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn save_ui_state_patch(
    app: AppHandle,
    store: State<'_, StoreState>,
    patch: UiStatePatch,
) -> Result<KagenData, String> {
    let (data, _, ()) = store.mutate_local(&app, |data, ts| {
        let mut dirty = false;
        if let Some(v) = patch.insights_exclude_empty {
            data.ui_state.insights_exclude_empty = v;
            data.ui_state_timestamps
                .insert("insightsExcludeEmpty".into(), ts);
            dirty = true;
        }
        if let Some(v) = patch.insights_exclude_no_income {
            data.ui_state.insights_exclude_no_income = v;
            data.ui_state_timestamps
                .insert("insightsExcludeNoIncome".into(), ts);
            dirty = true;
        }
        if let Some(v) = patch.insights_exclude_no_expenses {
            data.ui_state.insights_exclude_no_expenses = v;
            data.ui_state_timestamps
                .insert("insightsExcludeNoExpenses".into(), ts);
            dirty = true;
        }
        if let Some(v) = patch.insights_min_entries {
            data.ui_state.insights_min_entries = v;
            data.ui_state_timestamps
                .insert("insightsMinEntries".into(), ts);
            dirty = true;
        }
        if let Some(v) = patch.insights_start_period {
            data.ui_state.insights_start_period = v;
            data.ui_state_timestamps
                .insert("insightsStartPeriod".into(), ts);
            dirty = true;
        }
        if let Some(v) = patch.insights_period_range {
            let normalized = match v.as_str() {
                "6" | "12" | "24" | "all" => v,
                _ => "12".to_string(),
            };
            data.ui_state.insights_period_range = normalized;
            data.ui_state_timestamps
                .insert("insightsPeriodRange".into(), ts);
            dirty = true;
        }
        if let Some(v) = patch.balance_prompt_dismissed_period {
            data.ui_state.balance_prompt_dismissed_period = v;
            data.ui_state_timestamps
                .insert("balancePromptDismissedPeriod".into(), ts);
            dirty = true;
        }
        if let Some(v) = patch.entries_group_by_category {
            data.ui_state.entries_group_by_category = v;
            data.ui_state_timestamps
                .insert("entriesGroupByCategory".into(), ts);
            dirty = true;
        }
        if let Some(v) = patch.entries_sort {
            data.ui_state.entries_sort = v;
            data.ui_state_timestamps.insert("entriesSort".into(), ts);
            dirty = true;
        }
        Ok((dirty, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn get_sync_meta(
    app: AppHandle,
    store: State<'_, StoreState>,
) -> Result<SyncMetaStatus, String> {
    let dir = data_dir(&app)?;
    let (data, _) = store.read_snapshot(&app)?;
    let meta = read_sync_meta_from_dir(&dir);
    let current_data_ts = max_data_timestamp(&data);
    Ok(SyncMetaStatus {
        last_synced_data_ts: meta.last_synced_data_ts,
        last_synced_at_ms: meta.last_synced_at_ms,
        current_data_ts,
        has_pending_changes: compute_has_pending_changes(current_data_ts, meta.last_synced_data_ts),
    })
}

#[tauri::command]
pub async fn sync_drive_data(
    app: AppHandle,
    store: State<'_, StoreState>,
) -> Result<SyncResult, String> {
    // Serialize all Drive syncs so an older overlapping request can never overwrite a newer one.
    let _sync_guard = store.sync_lock.lock().await;
    store.sync_in_flight.store(true, Ordering::SeqCst);
    let _busy_guard = SyncBusyGuard(store.sync_in_flight_flag());

    let token = crate::oauth::valid_access_token(&app).await?;
    let client = drive_http()?;
    let mut remote_files = list_drive_files(&client, &token, DRIVE_FILES.budget).await?;
    // The first sync after updating starts from what older versions left, then writes a file of its own.
    let starts_from_old_file = remote_files.is_empty();
    if starts_from_old_file {
        remote_files = list_drive_files(&client, &token, DRIVE_FILES.old_budget).await?;
    }

    let mut primary_id: Option<String> = None;
    let mut primary_remote: Option<KagenData> = None;
    let mut remote_folded: Option<KagenData> = None;
    let mut duplicate_ids: Vec<String> = Vec::new();

    // Download the newest file first. If there are duplicates, fold all of them.
    for meta in remote_files {
        let downloaded = download_drive_data(&client, &token, &meta.id).await?;
        if primary_id.is_none() {
            primary_id = Some(meta.id);
            primary_remote = Some(downloaded.clone());
            remote_folded = Some(downloaded);
        } else {
            duplicate_ids.push(meta.id);
            let ts = now_ms()
                .max(remote_folded.as_ref().map(max_data_timestamp).unwrap_or(0))
                .max(max_data_timestamp(&downloaded));
            remote_folded = Some(merge_data(remote_folded.as_ref().unwrap(), &downloaded, ts));
        }
    }

    let found_budget = remote_folded.as_ref().is_some_and(has_content);
    if starts_from_old_file {
        // Merged like any other, but never written to and never cleaned up.
        primary_id = None;
        primary_remote = None;
        duplicate_ids.clear();
    }

    let mut created_remote = false;
    let mut any_local_change = false;
    let mut last_confirmed_data_ts = 0u64;

    // Fresh-read merge loop (up to 2 passes): if a local edit lands during Drive upload,
    // immediately merge and upload the fresh local copy instead of clobbering it.
    for _ in 0..2 {
        let (merged, rev_after_merge, needs_upload) = {
            let _local_guard = store.lock_local()?;
            let local = read_local(&app)?;
            let merge_ts = now_ms()
                .max(max_data_timestamp(&local))
                .max(remote_folded.as_ref().map(max_data_timestamp).unwrap_or(0));
            let merged = match &remote_folded {
                Some(remote) if has_content(remote) && is_untouched(&local) => remote.clone(),
                Some(remote) => merge_data(&local, remote, merge_ts),
                None => local.clone(),
            };
            if merged != local {
                write_local(&app, &merged)?;
                store.local_revision.fetch_add(1, Ordering::SeqCst);
                any_local_change = true;
            }
            let rev = store.local_revision.load(Ordering::SeqCst);
            let needs_upload = primary_id.is_none()
                || !duplicate_ids.is_empty()
                || primary_remote.as_ref() != Some(&merged);
            (merged, rev, needs_upload)
        };

        if needs_upload {
            let was_new = primary_id.is_none();
            let file_id =
                upload_drive_data(&client, &token, primary_id.as_deref(), &merged).await?;
            primary_id = Some(file_id);
            if was_new {
                created_remote = true;
            }

            // Best-effort cleanup of duplicate Drive files after primary holds the folded merge.
            for dup_id in duplicate_ids.drain(..) {
                let _ = delete_drive_file(&client, &token, &dup_id).await;
            }
            primary_remote = Some(merged.clone());
            remote_folded = Some(merged.clone());
        }
        last_confirmed_data_ts = max_data_timestamp(&merged);

        if store.local_revision.load(Ordering::SeqCst) == rev_after_merge {
            break;
        }
    }

    let synced_at_ms = now_ms();
    let dir = data_dir(&app)?;
    let _ = write_sync_meta_to_dir(
        &dir,
        &SyncMeta {
            last_synced_data_ts: last_confirmed_data_ts,
            last_synced_at_ms: Some(synced_at_ms),
        },
    );

    let (final_data, final_rev) = store.read_snapshot(&app)?;
    let has_pending_changes =
        compute_has_pending_changes(max_data_timestamp(&final_data), last_confirmed_data_ts);
    Ok(SyncResult {
        data: final_data,
        synced_at_ms,
        created_remote,
        found_budget,
        local_revision: final_rev,
        changed_local: any_local_change,
        has_pending_changes,
    })
}

#[tauri::command]
pub fn export_backup_json(app: AppHandle, store: State<'_, StoreState>) -> Result<String, String> {
    let (data, _) = store.read_snapshot(&app)?;
    serialize_budget(&data, true).map_err(|err| format!("Failed to serialize backup JSON: {err}"))
}

#[tauri::command]
pub fn import_backup_json(
    app: AppHandle,
    store: State<'_, StoreState>,
    json_str: String,
) -> Result<KagenData, String> {
    let parsed =
        parse_budget(&json_str).map_err(|err| format!("Couldn't open this backup: {err}"))?;
    let _guard = store.lock_local()?;
    snapshot_backup(&app)?;
    let current = read_local(&app)?;
    let imported = build_import_data(&current, parsed, now_ms());
    write_local(&app, &imported)?;
    store.local_revision.fetch_add(1, Ordering::SeqCst);
    Ok(imported)
}

#[tauri::command]
pub fn reset_all_data(app: AppHandle, store: State<'_, StoreState>) -> Result<KagenData, String> {
    let _guard = store.lock_local()?;
    snapshot_backup(&app)?;
    let current = read_local(&app)?;
    let fresh = build_reset_data(&current, now_ms());
    write_local(&app, &fresh)?;
    store.local_revision.fetch_add(1, Ordering::SeqCst);
    Ok(fresh)
}

#[tauri::command]
pub fn set_cancel_reminder(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    reminder: Option<CancelReminder>,
) -> Result<KagenData, String> {
    let (data, _, _) = store.mutate_local(&app, |data, ts| {
        core_set_cancel_reminder(data, &entry_id, reminder, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn mark_subscription_cancelled(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    renewal_date: String,
) -> Result<KagenData, String> {
    let (data, _, _) = store.mutate_local(&app, |data, ts| {
        core_mark_subscription_cancelled(data, &entry_id, &renewal_date, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn snooze_cancel_reminder(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
    mode: SnoozeMode,
    today_str: String,
) -> Result<KagenData, String> {
    let (data, _, _) = store.mutate_local(&app, |data, ts| {
        core_snooze_cancel_reminder(data, &entry_id, mode, &today_str, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[tauri::command]
pub fn dismiss_cancel_reminder(
    app: AppHandle,
    store: State<'_, StoreState>,
    entry_id: String,
) -> Result<KagenData, String> {
    let (data, _, _) = store.mutate_local(&app, |data, ts| {
        core_dismiss_cancel_reminder(data, &entry_id, ts)?;
        Ok((true, ()))
    })?;
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compute_has_pending_changes_compares_timestamps() {
        assert!(!compute_has_pending_changes(0, 0));
        assert!(!compute_has_pending_changes(100, 100));
        assert!(!compute_has_pending_changes(90, 100));
        assert!(compute_has_pending_changes(101, 100));
        assert!(compute_has_pending_changes(50, 0));
    }

    #[test]
    fn only_the_daily_app_syncs_the_real_drive_file() {
        let names = |dev| {
            let files = drive_files(dev);
            [files.budget, files.old_budget]
        };
        assert_eq!(names(false), ["kagen-budget.json", "kagen-data.json"]);
        assert_eq!(
            names(true),
            ["kagen-dev-budget.json", "kagen-dev-data.json"]
        );
        assert_eq!(DRIVE_FILES.budget, names(crate::IS_DEV_BUILD)[0]);
    }

    #[test]
    fn sync_meta_sidecar_round_trips_and_defaults_when_missing() {
        let dir = std::env::temp_dir().join(format!("kagen-sync-meta-test-{}", Uuid::new_v4()));
        let missing = read_sync_meta_from_dir(&dir);
        assert_eq!(missing, SyncMeta::default());

        let saved = SyncMeta {
            last_synced_data_ts: 1_700_000_000_000,
            last_synced_at_ms: Some(1_700_000_005_000),
        };
        write_sync_meta_to_dir(&dir, &saved).unwrap();
        let loaded = read_sync_meta_from_dir(&dir);
        assert_eq!(loaded, saved);
        let _ = fs::remove_dir_all(&dir);
    }
}
