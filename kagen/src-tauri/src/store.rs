use kagen_core::merge::merge_data;
use kagen_core::model::{
    Category, Entry, KagenData, PeriodRecord, Template, Tombstone, TombstoneEntity,
};
use kagen_core::periods::{
    EntryPatch, OverridePatch, clear_entry_override, edit_entry_forward, edit_series_details,
    ensure_period_record, next_series_version, nudge_period_start, period_by_id,
    set_entry_override, shift_period, short_series_id, update_default_start_day,
};
use kagen_core::projections::{
    InsightsView, PeriodSummary, RadarView, compute_insights, compute_period_summary, compute_radar,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::AppHandle;
use tauri::Manager;
use uuid::Uuid;

const DATA_FILE_NAME: &str = "kagen-data.json";
const BACKUP_FILE_NAME: &str = "kagen-data.backup.json";
const DRIVE_FILE_NAME: &str = "kagen-data.json";
const DRIVE_API: &str = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardPayload {
    pub summary: PeriodSummary,
    pub radar: RadarView,
    pub prev_period_id: String,
    pub next_period_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncResult {
    pub data: KagenData,
    pub synced_at_ms: u64,
    pub created_remote: bool,
}

#[derive(Debug, Deserialize)]
struct DriveListResp {
    files: Option<Vec<DriveFileId>>,
}

#[derive(Debug, Deserialize)]
struct DriveFileId {
    id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub currency: Option<String>,
    pub allowed_overdraft_minor: Option<i64>,
    pub renewals_count: Option<usize>,
    pub renewals_min_frequency: Option<u32>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiStatePatch {
    pub insights_exclude_empty: Option<bool>,
    pub insights_min_entries: Option<u32>,
    pub insights_start_period: Option<String>,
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

fn atomic_write_json(path: &PathBuf, value: &KagenData) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    let bytes = serde_json::to_vec_pretty(value)
        .map_err(|err| format!("Failed to serialize Kagen data: {err}"))?;
    let mut file =
        fs::File::create(&tmp).map_err(|err| format!("Failed to create temp data file: {err}"))?;
    file.write_all(&bytes)
        .map_err(|err| format!("Failed to write temp data file: {err}"))?;
    file.sync_all()
        .map_err(|err| format!("Failed to flush temp data file: {err}"))?;
    drop(file);
    fs::rename(&tmp, path).map_err(|err| format!("Failed to finalize data file: {err}"))?;
    Ok(())
}

fn read_local(app: &AppHandle) -> Result<KagenData, String> {
    let path = data_dir(app)?.join(DATA_FILE_NAME);
    if !path.exists() {
        return Ok(KagenData::empty());
    }
    let raw =
        fs::read_to_string(&path).map_err(|err| format!("Failed to read local data: {err}"))?;
    let data = serde_json::from_str::<KagenData>(&raw)
        .map_err(|err| format!("Local kagen-data.json is invalid: {err}"))?;
    Ok(data)
}

fn write_local(app: &AppHandle, data: &KagenData) -> Result<(), String> {
    let path = data_dir(app)?.join(DATA_FILE_NAME);
    atomic_write_json(&path, data)
}

fn snapshot_backup(app: &AppHandle) -> Result<(), String> {
    let dir = data_dir(app)?;
    let src = dir.join(DATA_FILE_NAME);
    if src.exists() {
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

async fn find_drive_file_id(
    client: &reqwest::Client,
    token: &str,
) -> Result<Option<String>, String> {
    let res = client
        .get(format!("{DRIVE_API}/files"))
        .query(&[
            ("spaces", "appDataFolder"),
            ("q", &format!("name='{DRIVE_FILE_NAME}'")),
            ("fields", "files(id)"),
            ("pageSize", "10"),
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
    Ok(list
        .files
        .and_then(|mut f| f.drain(..).next())
        .map(|f| f.id))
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
    serde_json::from_str::<KagenData>(&raw)
        .map_err(|err| format!("Remote kagen-data.json is invalid: {err}"))
}

async fn upload_drive_data(
    client: &reqwest::Client,
    token: &str,
    existing_id: Option<&str>,
    data: &KagenData,
) -> Result<(), String> {
    let json = serde_json::to_string(data)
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
        return Ok(());
    }

    // Create new multipart file strictly named `kagen-data.json` inside `appDataFolder`.
    let boundary = format!("kagen-boundary-{}", Uuid::new_v4());
    let metadata = serde_json::json!({
        "name": DRIVE_FILE_NAME,
        "parents": ["appDataFolder"],
    })
    .to_string();
    let body = format!(
        "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{metadata}\r\n--{boundary}\r\nContent-Type: application/json\r\n\r\n{json}\r\n--{boundary}--\r\n"
    );

    let res = client
        .post(format!("{DRIVE_UPLOAD}/files"))
        .query(&[("uploadType", "multipart")])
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
    Ok(())
}

// ── Tauri Commands ───────────────────────────────────────────────────────────

#[tauri::command]
pub fn load_kagen_data(app: AppHandle) -> Result<KagenData, String> {
    read_local(&app)
}

#[tauri::command]
pub fn save_kagen_data(app: AppHandle, data: KagenData) -> Result<KagenData, String> {
    write_local(&app, &data)?;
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
    let prev = shift_period(&bounds.id, -1, &data)?;
    let next = shift_period(&bounds.id, 1, &data)?;
    Ok(DashboardPayload {
        summary,
        radar,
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
    compute_insights(&data, &today_str, count.unwrap_or(12))
}

#[tauri::command]
pub fn upsert_entry(app: AppHandle, mut entry: Entry) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    let ts = now_ms();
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
            let (ver, next_id) = next_series_version(&data, &entry.series_id);
            entry.series_version = ver;
            entry.id = next_id;
        }
    } else if entry.series_id.trim().is_empty() {
        entry.series_id = entry.id.clone();
    }
    entry.series_version = entry.series_version.max(1);
    entry.updated_at = ts;

    if let Some(pos) = data.entries.iter().position(|e| e.id == entry.id) {
        data.entries[pos] = entry;
    } else {
        data.entries.push(entry);
    }
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn delete_entry(app: AppHandle, entry_id: String) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    let ts = now_ms();
    if let Some(pos) = data.entries.iter().position(|e| e.id == entry_id) {
        data.entries.remove(pos);
        data.tombstones.push(Tombstone {
            id: entry_id,
            entity: TombstoneEntity::Entry,
            deleted_at: ts,
        });
        write_local(&app, &data)?;
    }
    Ok(data)
}

#[tauri::command]
pub fn delete_series(app: AppHandle, series_id: String) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    let ts = now_ms();
    let mut removed_ids = Vec::new();
    data.entries.retain(|entry| {
        if entry.series_id == series_id {
            removed_ids.push(entry.id.clone());
            false
        } else {
            true
        }
    });
    if !removed_ids.is_empty() {
        for id in removed_ids {
            data.tombstones.push(Tombstone {
                id,
                entity: TombstoneEntity::Entry,
                deleted_at: ts,
            });
        }
        write_local(&app, &data)?;
    }
    Ok(data)
}

#[tauri::command]
pub fn apply_entry_override(
    app: AppHandle,
    entry_id: String,
    period_id: String,
    patch: OverridePatch,
) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    set_entry_override(&mut data, &entry_id, &period_id, patch, now_ms())?;
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn remove_entry_override(
    app: AppHandle,
    entry_id: String,
    period_id: String,
) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    clear_entry_override(&mut data, &entry_id, &period_id, now_ms());
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn apply_edit_forward(
    app: AppHandle,
    entry_id: String,
    from_period_id: String,
    patch: EntryPatch,
) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    edit_entry_forward(
        &mut data,
        &entry_id,
        &from_period_id,
        patch,
        String::new(),
        now_ms(),
    )?;
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn apply_series_details(
    app: AppHandle,
    series_id: String,
    name: Option<String>,
    category_id: Option<String>,
) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    edit_series_details(&mut data, &series_id, name, category_id, now_ms());
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn apply_default_start_day(
    app: AppHandle,
    today_str: String,
    new_start_day: u8,
) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    update_default_start_day(&mut data, &today_str, new_start_day, now_ms())?;
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn apply_nudge_period_start(
    app: AppHandle,
    period_id: String,
    new_start_str: String,
) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    nudge_period_start(&mut data, &period_id, &new_start_str, now_ms())?;
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn apply_period_starting_balance(
    app: AppHandle,
    period_id: String,
    starting_balance_minor: Option<i64>,
    confirmed: bool,
) -> Result<PeriodRecord, String> {
    let mut data = read_local(&app)?;
    let ts = now_ms();
    let rec = ensure_period_record(&mut data, &period_id, ts)?;
    rec.starting_balance_minor = starting_balance_minor;
    rec.starting_balance_confirmed = confirmed;
    rec.updated_at = ts;
    let out = rec.clone();
    write_local(&app, &data)?;
    Ok(out)
}

#[tauri::command]
pub fn upsert_category(app: AppHandle, mut category: Category) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    if category.id.trim().is_empty() {
        category.id = Uuid::new_v4().to_string();
    }
    category.updated_at = now_ms();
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
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn reorder_categories(app: AppHandle, ordered_ids: Vec<String>) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    let ts = now_ms();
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
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn upsert_template(app: AppHandle, mut template: Template) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    if template.id.trim().is_empty() {
        template.id = Uuid::new_v4().to_string();
    }
    template.updated_at = now_ms();
    if let Some(pos) = data.templates.iter().position(|t| t.id == template.id) {
        data.templates[pos] = template;
    } else {
        data.templates.push(template);
    }
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn delete_template(app: AppHandle, template_id: String) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    let ts = now_ms();
    if let Some(pos) = data.templates.iter().position(|t| t.id == template_id) {
        data.templates.remove(pos);
        data.tombstones.push(Tombstone {
            id: template_id,
            entity: TombstoneEntity::Template,
            deleted_at: ts,
        });
        write_local(&app, &data)?;
    }
    Ok(data)
}

#[tauri::command]
pub fn save_settings_patch(app: AppHandle, patch: SettingsPatch) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    let ts = now_ms();
    if let Some(currency) = patch.currency {
        data.settings.currency = currency.trim().to_uppercase();
        data.settings_timestamps.insert("currency".into(), ts);
    }
    if let Some(overdraft) = patch.allowed_overdraft_minor {
        data.settings.allowed_overdraft_minor = overdraft;
        data.settings_timestamps
            .insert("allowedOverdraftMinor".into(), ts);
    }
    if let Some(count) = patch.renewals_count {
        data.settings.renewals_count = count.clamp(1, 30);
        data.settings_timestamps.insert("renewalsCount".into(), ts);
    }
    if let Some(freq) = patch.renewals_min_frequency {
        data.settings.renewals_min_frequency = freq.clamp(2, 24);
        data.settings_timestamps
            .insert("renewalsMinFrequency".into(), ts);
    }
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn save_ui_state_patch(app: AppHandle, patch: UiStatePatch) -> Result<KagenData, String> {
    let mut data = read_local(&app)?;
    let ts = now_ms();
    if let Some(v) = patch.insights_exclude_empty {
        data.ui_state.insights_exclude_empty = v;
        data.ui_state_timestamps
            .insert("insightsExcludeEmpty".into(), ts);
    }
    if let Some(v) = patch.insights_min_entries {
        data.ui_state.insights_min_entries = v;
        data.ui_state_timestamps
            .insert("insightsMinEntries".into(), ts);
    }
    if let Some(v) = patch.insights_start_period {
        data.ui_state.insights_start_period = v;
        data.ui_state_timestamps
            .insert("insightsStartPeriod".into(), ts);
    }
    if let Some(v) = patch.balance_prompt_dismissed_period {
        data.ui_state.balance_prompt_dismissed_period = v;
        data.ui_state_timestamps
            .insert("balancePromptDismissedPeriod".into(), ts);
    }
    if let Some(v) = patch.entries_group_by_category {
        data.ui_state.entries_group_by_category = v;
        data.ui_state_timestamps
            .insert("entriesGroupByCategory".into(), ts);
    }
    if let Some(v) = patch.entries_sort {
        data.ui_state.entries_sort = v;
        data.ui_state_timestamps.insert("entriesSort".into(), ts);
    }
    write_local(&app, &data)?;
    Ok(data)
}

#[tauri::command]
pub async fn sync_drive_data(app: AppHandle) -> Result<SyncResult, String> {
    let token = crate::oauth::valid_access_token(&app).await?;
    let local = read_local(&app)?;
    let client = drive_http()?;
    let file_id = find_drive_file_id(&client, &token).await?;
    let ts = now_ms();

    let (merged, created_remote) = match file_id {
        Some(ref id) => {
            let remote = download_drive_data(&client, &token, id).await?;
            (merge_data(&local, &remote, ts), false)
        }
        None => (local, true),
    };

    write_local(&app, &merged)?;
    upload_drive_data(&client, &token, file_id.as_deref(), &merged).await?;

    Ok(SyncResult {
        data: merged,
        synced_at_ms: ts,
        created_remote,
    })
}

#[tauri::command]
pub fn export_backup_json(app: AppHandle) -> Result<String, String> {
    let data = read_local(&app)?;
    serde_json::to_string_pretty(&data)
        .map_err(|err| format!("Failed to serialize backup JSON: {err}"))
}

#[tauri::command]
pub fn import_backup_json(app: AppHandle, json_str: String) -> Result<KagenData, String> {
    let parsed = serde_json::from_str::<KagenData>(&json_str)
        .map_err(|err| format!("Invalid Kagen backup JSON: {err}"))?;
    snapshot_backup(&app)?;
    write_local(&app, &parsed)?;
    Ok(parsed)
}

#[tauri::command]
pub fn reset_all_data(app: AppHandle) -> Result<KagenData, String> {
    snapshot_backup(&app)?;
    let fresh = KagenData::empty();
    write_local(&app, &fresh)?;
    Ok(fresh)
}
