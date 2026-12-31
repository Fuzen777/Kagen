#[cfg(target_os = "windows")]
use kagen_core::model::KagenData;
use kagen_core::model::{CurrencyFormat, NumberFormat};
use kagen_core::money::{currency_decimals, rounded_parts};
use kagen_core::reminders::{CancelReminderView, compute_reminders};
use serde::Serialize;
use std::collections::BTreeMap;
#[cfg(target_os = "windows")]
use std::collections::HashSet;
use std::fs;
use std::path::Path;
#[cfg(target_os = "windows")]
use std::path::PathBuf;
#[cfg(target_os = "windows")]
use tauri::Manager;
use tauri::{AppHandle, State};

use crate::store::StoreState;

const NOTIFIED_LEDGER_FILE: &str = "kagen-reminder-notified.json";
#[cfg(target_os = "windows")]
const WINDOWS_TASK_NAME: &str = r"\Kagen\SubscriptionReminders";
#[cfg(target_os = "windows")]
const WINDOWS_AUMID: &str = crate::data_location::APP_IDENTIFIER;
#[cfg(target_os = "windows")]
const TOAST_ICON: &[u8] = if crate::IS_DEV_BUILD {
    include_bytes!("../icons/dev/128x128.png")
} else {
    include_bytes!("../icons/128x128.png")
};
/// Kagen Dev never starts on its own, so it never registers the background check.
#[cfg(target_os = "windows")]
const DEV_REMINDER_DETAIL: &str = "Kagen Dev only sends reminders while it is open. The daily app keeps its own background check.";
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderOsStatus {
    pub platform: String,
    pub background_supported: bool,
    pub task_registered: bool,
    pub active_count: usize,
    pub due_count: usize,
    pub detail: String,
}

#[allow(dead_code)]
pub fn xml_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

#[allow(dead_code)]
/// The task belongs to one user: without administrator rights, Windows refuses one that starts when anyone signs in.
pub fn build_windows_task_xml(exe_path: &str, user_sid: &str) -> String {
    let escaped_exe = xml_escape(exe_path);
    let escaped_sid = xml_escape(user_sid);
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Kagen subscription cancellation reminder check</Description>
  </RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>2026-01-01T09:00:00</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay>
        <DaysInterval>1</DaysInterval>
      </ScheduleByDay>
    </CalendarTrigger>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>{escaped_sid}</UserId>
      <Delay>PT1M</Delay>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>{escaped_sid}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT5M</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{escaped_exe}</Command>
      <Arguments>--check-reminders</Arguments>
    </Exec>
  </Actions>
</Task>
"#
    )
}

#[allow(dead_code)]
pub fn reminder_dedup_key(r: &CancelReminderView) -> String {
    format!("{}|{}", r.effective_remind_date, r.renewal_date)
}

#[allow(dead_code)]
fn resolve_currency_symbol(currency: &str) -> String {
    let code = currency.trim().to_uppercase();
    match code.as_str() {
        "EUR" => "€".to_string(),
        "USD" | "CAD" | "AUD" | "NZD" => "$".to_string(),
        "GBP" => "£".to_string(),
        "JPY" | "CNY" => "¥".to_string(),
        "KRW" => "₩".to_string(),
        "CHF" => "CHF".to_string(),
        "PLN" => "zł".to_string(),
        other => other.to_string(),
    }
}

#[allow(dead_code)]
fn group_thousands(digits: &str, sep: &str) -> String {
    let len = digits.len();
    if len <= 3 {
        return digits.to_string();
    }
    let mut out = String::with_capacity(len + len / 3 * sep.len());
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (len - i).is_multiple_of(3) {
            out.push_str(sep);
        }
        out.push(ch);
    }
    out
}

#[allow(dead_code)]
fn format_minor_simple(
    amount_minor: i64,
    currency: &str,
    whole_units_only: bool,
    currency_format: CurrencyFormat,
    number_format: NumberFormat,
) -> String {
    let (thousands_sep, decimal_sep) = match number_format {
        NumberFormat::CommaDot => (",", "."),
        NumberFormat::SpaceComma => ("\u{202F}", ","),
        NumberFormat::DotComma => (".", ","),
    };
    let decimals = if whole_units_only {
        0
    } else {
        currency_decimals(currency)
    };
    let (units, fraction) = rounded_parts(amount_minor, decimals);
    let mut number_str = group_thousands(&units.to_string(), thousands_sep);
    if decimals > 0 {
        number_str += &format!("{decimal_sep}{fraction:0width$}", width = decimals as usize);
    }
    let is_negative = amount_minor < 0 && (units, fraction) != (0, 0);
    let symbol = resolve_currency_symbol(currency);
    let formatted = match currency_format {
        CurrencyFormat::SymbolSpaceBefore => format!("{symbol}\u{00A0}{number_str}"),
        CurrencyFormat::SymbolNarrowSpaceBefore => format!("{symbol}\u{202F}{number_str}"),
        CurrencyFormat::SymbolBefore => format!("{symbol}{number_str}"),
        CurrencyFormat::SymbolAfter => format!("{number_str}{symbol}"),
        CurrencyFormat::SymbolNarrowSpaceAfter => format!("{number_str}\u{202F}{symbol}"),
        CurrencyFormat::SymbolSpaceAfter => format!("{number_str}\u{00A0}{symbol}"),
    };
    if is_negative {
        format!("-{formatted}")
    } else {
        formatted
    }
}

#[allow(dead_code)]
pub fn format_reminder_toast_copy(
    r: &CancelReminderView,
    currency: &str,
    whole_units_only: bool,
    currency_format: CurrencyFormat,
    number_format: NumberFormat,
) -> (String, String) {
    let label = match r.subtitle.as_deref() {
        Some(sub) if !sub.trim().is_empty() => format!("{} · {}", r.name, sub.trim()),
        _ => r.name.clone(),
    };
    let title = format!("Cancel Reminder: {label}");
    let countdown = if r.days_until_renewal > 1 {
        format!(
            "Renews in {} days ({})",
            r.days_until_renewal, r.renewal_date
        )
    } else if r.days_until_renewal == 1 {
        format!("Renews tomorrow ({})", r.renewal_date)
    } else if r.days_until_renewal == 0 {
        format!("Renews today ({})", r.renewal_date)
    } else {
        format!(
            "Renewed {} day{} ago ({})",
            -r.days_until_renewal,
            if r.days_until_renewal == -1 { "" } else { "s" },
            r.renewal_date
        )
    };
    let amount = format_minor_simple(
        r.amount_minor,
        currency,
        whole_units_only,
        currency_format,
        number_format,
    );
    let body = match r.note.as_deref() {
        Some(note) if !note.trim().is_empty() => {
            format!("{countdown} · {amount} — {}", note.trim())
        }
        _ => format!("{countdown} · {amount}"),
    };
    (title, body)
}

#[allow(dead_code)]
fn read_ledger(data_dir: &Path) -> BTreeMap<String, String> {
    let path = data_dir.join(NOTIFIED_LEDGER_FILE);
    let Ok(raw) = fs::read_to_string(path) else {
        return BTreeMap::new();
    };
    serde_json::from_str::<BTreeMap<String, String>>(&raw).unwrap_or_default()
}

#[allow(dead_code)]
fn write_ledger(data_dir: &Path, ledger: &BTreeMap<String, String>) {
    let _ = fs::create_dir_all(data_dir);
    let path = data_dir.join(NOTIFIED_LEDGER_FILE);
    if let Ok(bytes) = serde_json::to_vec_pretty(ledger) {
        let _ = fs::write(path, bytes);
    }
}

#[cfg(target_os = "windows")]
fn encode_utf16le_with_bom(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(2 + text.len() * 2);
    out.extend_from_slice(&0xFEFFu16.to_le_bytes());
    for unit in text.encode_utf16() {
        out.extend_from_slice(&unit.to_le_bytes());
    }
    out
}

#[cfg(target_os = "windows")]
fn ensure_windows_aumid(data_dir: &Path) {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    let _ = fs::create_dir_all(data_dir);
    let icon_path = data_dir.join("kagen-toast-icon.png");
    if !icon_path.exists() {
        let _ = fs::write(&icon_path, TOAST_ICON);
    }

    let key = format!(r"HKCU\Software\Classes\AppUserModelId\{WINDOWS_AUMID}");
    let _ = Command::new("reg.exe")
        .args([
            "add",
            &key,
            "/v",
            "DisplayName",
            "/t",
            "REG_SZ",
            "/d",
            crate::APP_NAME,
            "/f",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let icon_str = icon_path.to_string_lossy().to_string();
    let _ = Command::new("reg.exe")
        .args([
            "add", &key, "/v", "IconUri", "/t", "REG_SZ", "/d", &icon_str, "/f",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}

#[cfg(target_os = "windows")]
fn send_windows_toast(data_dir: &Path, title: &str, body: &str) -> Result<(), String> {
    use tauri_winrt_notification::Toast;

    ensure_windows_aumid(data_dir);
    let primary = Toast::new(WINDOWS_AUMID).title(title).text1(body).show();
    if primary.is_ok() {
        return Ok(());
    }
    Toast::new(Toast::POWERSHELL_APP_ID)
        .title(title)
        .text1(body)
        .show()
        .map_err(|err| format!("Failed to display Windows notification: {err}"))
}

#[cfg(target_os = "windows")]
fn is_windows_task_registered() -> bool {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    if crate::IS_DEV_BUILD {
        return false;
    }

    Command::new("schtasks.exe")
        .args(["/Query", "/TN", WINDOWS_TASK_NAME])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

/// Finds the security identifier in the output of `whoami /user /fo csv /nh`, such as `"pc\name","S-1-5-21-1-2-3-1001"`.
#[cfg(target_os = "windows")]
fn parse_user_sid(whoami_csv: &str) -> Option<String> {
    let (_, sid) = whoami_csv.trim().rsplit_once(",\"")?;
    let sid = sid.trim_end_matches('"');
    let digits_and_dashes = sid.strip_prefix("S-1-")?;
    digits_and_dashes
        .chars()
        .all(|letter| letter.is_ascii_digit() || letter == '-')
        .then(|| sid.to_owned())
}

#[cfg(target_os = "windows")]
fn current_user_sid() -> Result<String, String> {
    use std::os::windows::process::CommandExt;

    let output = std::process::Command::new("whoami.exe")
        .args(["/user", "/fo", "csv", "/nh"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|err| format!("Failed to run whoami.exe: {err}"))?;
    parse_user_sid(&String::from_utf8_lossy(&output.stdout))
        .ok_or_else(|| "Failed to identify the current Windows user".to_owned())
}

#[cfg(target_os = "windows")]
fn sync_windows_task(enabled: bool, active_count: usize) -> Result<bool, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    if crate::IS_DEV_BUILD {
        return Ok(false);
    }
    if !enabled || active_count == 0 {
        let _ = Command::new("schtasks.exe")
            .args(["/Delete", "/TN", WINDOWS_TASK_NAME, "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        return Ok(false);
    }

    let exe_path = std::env::current_exe()
        .map_err(|err| format!("Failed to locate Kagen executable: {err}"))?;
    let exe_str = exe_path.to_string_lossy().to_string();
    let xml = build_windows_task_xml(&exe_str, &current_user_sid()?);
    let xml_bytes = encode_utf16le_with_bom(&xml);
    let tmp_path = std::env::temp_dir().join(format!(
        "kagen-reminders-{}.xml",
        uuid::Uuid::new_v4().simple()
    ));
    fs::write(&tmp_path, xml_bytes)
        .map_err(|err| format!("Failed to write temporary task XML: {err}"))?;

    let tmp_str = tmp_path.to_string_lossy().to_string();
    let output = Command::new("schtasks.exe")
        .args(["/Create", "/TN", WINDOWS_TASK_NAME, "/XML", &tmp_str, "/F"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let _ = fs::remove_file(&tmp_path);

    let output = output.map_err(|err| format!("Failed to run schtasks.exe: {err}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        return Err(format!("Task Scheduler registration failed: {detail}"));
    }
    Ok(true)
}

#[cfg(target_os = "windows")]
fn check_and_fire_due_windows_toasts(
    data_dir: &Path,
    data: &KagenData,
    today_str: &str,
) -> Result<usize, String> {
    let reminders = compute_reminders(data, today_str)?;
    let live_ids: HashSet<String> = reminders.iter().map(|r| r.entry_id.clone()).collect();
    let mut ledger = read_ledger(data_dir);
    let before_len = ledger.len();
    ledger.retain(|id, _| live_ids.contains(id));

    let mut sent = 0usize;
    for r in reminders.iter().filter(|r| r.is_due) {
        let key = reminder_dedup_key(r);
        if ledger.get(&r.entry_id).is_some_and(|prev| prev == &key) {
            continue;
        }
        let (title, body) = format_reminder_toast_copy(
            r,
            &data.settings.currency,
            data.settings.whole_units_only,
            data.settings.currency_format,
            data.settings.number_format,
        );
        if send_windows_toast(data_dir, &title, &body).is_ok() {
            ledger.insert(r.entry_id.clone(), key);
            sent += 1;
        }
    }

    if sent > 0 || ledger.len() != before_len {
        write_ledger(data_dir, &ledger);
    }
    Ok(sent)
}

/// Runs headless reminder checks when invoked by Windows Task Scheduler (`--check-reminders`),
/// returning `Some(exit_code)` so `main.rs` exits immediately without opening WebView2.
#[cfg(target_os = "windows")]
pub fn maybe_run_headless_check() -> Option<i32> {
    let args: Vec<String> = std::env::args().collect();
    if !args.iter().any(|a| a == "--check-reminders") {
        return None;
    }

    let mut custom_dir: Option<PathBuf> = None;
    let mut idx = 0;
    while idx < args.len() {
        if args[idx] == "--data-dir" && idx + 1 < args.len() {
            custom_dir = Some(PathBuf::from(&args[idx + 1]));
            idx += 2;
        } else {
            idx += 1;
        }
    }

    let Some(data_dir) = custom_dir.or_else(crate::data_location::resolve_headless_data_dir) else {
        return Some(0);
    };
    let Ok(Some(data)) = crate::budget_file::read_budget(&data_dir) else {
        return Some(0);
    };
    let today_str = chrono::Local::now().format("%Y-%m-%d").to_string();
    let _ = check_and_fire_due_windows_toasts(&data_dir, &data, &today_str);
    Some(0)
}

#[cfg(not(target_os = "windows"))]
pub fn maybe_run_headless_check() -> Option<i32> {
    None
}

/// Undoes what Kagen registered in Windows when its uninstaller runs it with `--before-uninstall`, returning
/// `Some(exit_code)` so `main.rs` exits without opening a window. Another copy's reminders are left alone.
#[cfg(target_os = "windows")]
pub fn maybe_clean_up_before_uninstall() -> Option<i32> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    if !std::env::args().any(|arg| arg == "--before-uninstall") {
        return None;
    }
    let schtasks = |arguments: &[&str]| {
        Command::new("schtasks.exe")
            .args(arguments)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
    };
    let Ok(exe_path) = std::env::current_exe() else {
        return Some(1);
    };
    let task = match schtasks(&["/Query", "/TN", WINDOWS_TASK_NAME, "/XML"]) {
        Ok(output) if output.status.success() => decode_task_xml(&output.stdout),
        _ => return Some(0),
    };
    if !task_runs(&task, &exe_path.to_string_lossy()) {
        return Some(0);
    }
    let deleted = schtasks(&["/Delete", "/TN", WINDOWS_TASK_NAME, "/F"])
        .is_ok_and(|output| output.status.success());
    Some(i32::from(!deleted))
}

#[cfg(not(target_os = "windows"))]
pub fn maybe_clean_up_before_uninstall() -> Option<i32> {
    None
}

/// `schtasks` writes its XML as UTF-16 or in the console's code page, depending on where the output goes.
#[cfg(target_os = "windows")]
fn decode_task_xml(bytes: &[u8]) -> String {
    match bytes.strip_prefix(&[0xFF, 0xFE]) {
        Some(utf16) => {
            let units: Vec<u16> = utf16
                .as_chunks::<2>()
                .0
                .iter()
                .map(|pair| u16::from_le_bytes(*pair))
                .collect();
            String::from_utf16_lossy(&units)
        }
        None => String::from_utf8_lossy(bytes).into_owned(),
    }
}

/// Whether a scheduled task's XML starts the program at `exe_path`. Letters outside ASCII may have been lost to the
/// console's code page, so they match anything.
#[cfg(target_os = "windows")]
fn task_runs(task_xml: &str, exe_path: &str) -> bool {
    let Some(command) = task_xml
        .split_once("<Command>")
        .and_then(|(_, rest)| rest.split_once("</Command>"))
        .map(|(command, _)| command.trim().trim_matches('"').replace("&amp;", "&"))
    else {
        return false;
    };
    let plain = |path: &str| -> String {
        path.chars()
            .filter(char::is_ascii)
            .map(|letter| letter.to_ascii_lowercase())
            .collect()
    };
    // What a lost letter became ("?" or a stray ASCII letter) isn't in the real path.
    if exe_path.is_ascii() {
        plain(&command) == plain(exe_path)
    } else {
        plain(&command).replace('?', "") == plain(exe_path)
    }
}

#[cfg(target_os = "windows")]
fn resolve_app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|err| format!("Failed to resolve app data directory: {err}"))
}

#[tauri::command]
pub fn sync_reminder_notifications(
    app: AppHandle,
    store: State<'_, StoreState>,
    enabled: bool,
    today_str: String,
) -> Result<ReminderOsStatus, String> {
    let data = store.load_snapshot_data(&app)?;
    let reminders = compute_reminders(&data, &today_str)?;
    let active_count = reminders.len();
    let due_count = reminders.iter().filter(|r| r.is_due).count();

    #[cfg(target_os = "windows")]
    {
        let task_registered = sync_windows_task(enabled, active_count)?;
        if enabled && due_count > 0 {
            let data_dir = resolve_app_data_dir(&app)?;
            let _ = check_and_fire_due_windows_toasts(&data_dir, &data, &today_str);
        }
        let detail = if !enabled {
            "Background Windows notifications are turned off on this PC.".to_string()
        } else if active_count == 0 {
            "No active cancel reminders — background check is idle.".to_string()
        } else if crate::IS_DEV_BUILD {
            DEV_REMINDER_DETAIL.to_string()
        } else if task_registered {
            "Registered in Windows Task Scheduler (daily 09:00 and at sign-in).".to_string()
        } else {
            "Task Scheduler registration is inactive.".to_string()
        };
        Ok(ReminderOsStatus {
            platform: "windows".to_string(),
            background_supported: true,
            task_registered,
            active_count,
            due_count,
            detail,
        })
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (&app, enabled);
        let platform = if cfg!(target_os = "android") {
            "android"
        } else {
            "other"
        };
        Ok(ReminderOsStatus {
            platform: platform.to_string(),
            background_supported: cfg!(target_os = "android"),
            task_registered: enabled && active_count > 0,
            active_count,
            due_count,
            detail: if cfg!(target_os = "android") {
                "Scheduled via native Android notifications.".to_string()
            } else {
                "Background OS notifications are supported on Windows and Android.".to_string()
            },
        })
    }
}

#[tauri::command]
pub fn get_reminder_notification_status(
    app: AppHandle,
    store: State<'_, StoreState>,
    enabled: bool,
    today_str: String,
) -> Result<ReminderOsStatus, String> {
    let data = store.load_snapshot_data(&app)?;
    let reminders = compute_reminders(&data, &today_str)?;
    let active_count = reminders.len();
    let due_count = reminders.iter().filter(|r| r.is_due).count();

    #[cfg(target_os = "windows")]
    {
        let task_registered = is_windows_task_registered();
        let detail = if !enabled {
            "Background Windows notifications are turned off on this PC.".to_string()
        } else if active_count == 0 {
            "No active cancel reminders — background check is idle.".to_string()
        } else if crate::IS_DEV_BUILD {
            DEV_REMINDER_DETAIL.to_string()
        } else if task_registered {
            "Registered in Windows Task Scheduler (daily 09:00 and at sign-in).".to_string()
        } else {
            "Task Scheduler entry is not registered yet.".to_string()
        };
        Ok(ReminderOsStatus {
            platform: "windows".to_string(),
            background_supported: true,
            task_registered,
            active_count,
            due_count,
            detail,
        })
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (&app, enabled);
        let platform = if cfg!(target_os = "android") {
            "android"
        } else {
            "other"
        };
        Ok(ReminderOsStatus {
            platform: platform.to_string(),
            background_supported: cfg!(target_os = "android"),
            task_registered: enabled && active_count > 0,
            active_count,
            due_count,
            detail: if cfg!(target_os = "android") {
                "Scheduled via native Android notifications.".to_string()
            } else {
                "Background OS notifications are supported on Windows and Android.".to_string()
            },
        })
    }
}

#[tauri::command]
pub fn send_test_reminder_notification(app: AppHandle) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let data_dir = resolve_app_data_dir(&app)?;
        send_windows_toast(
            &data_dir,
            "Kagen Cancel Reminder Test",
            "Windows notifications are working — reminders will arrive even when Kagen is closed.",
        )?;
        Ok("Sent a test notification to Windows.".to_string())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Ok(
            "Use the mobile notification plugin to send a test notification on Android."
                .to_string(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kagen_core::model::EntryKind;

    const TEST_SID: &str = "S-1-5-21-1-2-3-1001";

    #[test]
    fn xml_escape_escapes_special_chars() {
        assert_eq!(
            xml_escape(r#"C:\Apps\A&B <"Test"> '1'"#),
            "C:\\Apps\\A&amp;B &lt;&quot;Test&quot;&gt; &apos;1&apos;"
        );
    }

    #[test]
    fn build_windows_task_xml_escapes_exe_and_sets_check_arg() {
        let xml = build_windows_task_xml(r#"D:\Apps\R&D\Kagen.exe"#, TEST_SID);
        assert!(xml.contains("encoding=\"UTF-16\""));
        assert!(xml.contains("<Command>D:\\Apps\\R&amp;D\\Kagen.exe</Command>"));
        assert!(xml.contains("<Arguments>--check-reminders</Arguments>"));
        assert!(xml.contains("<StartWhenAvailable>true</StartWhenAvailable>"));
        assert!(xml.contains("<Hidden>true</Hidden>"));
    }

    #[test]
    fn windows_task_is_limited_to_one_user() {
        let xml = build_windows_task_xml(r"D:\Apps\Kagen.exe", TEST_SID);
        let user = format!("<UserId>{TEST_SID}</UserId>");
        let within = |tag: &str| {
            let (before_end, _) = xml.split_once(&format!("</{tag}>")).unwrap();
            before_end.rsplit_once(&format!("<{tag}")).unwrap().1
        };
        // Either one alone still gets "Access is denied" from Task Scheduler.
        assert!(within("LogonTrigger").contains(&user));
        assert!(within("Principal").contains(&user));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn reads_the_user_sid_from_whoami() {
        let csv = format!("\"some-pc\\zo\u{FFFD}, jr\",\"{TEST_SID}\"\r\n");
        assert_eq!(parse_user_sid(&csv).as_deref(), Some(TEST_SID));
        assert_eq!(parse_user_sid("ERROR: Access is denied."), None);
        assert_eq!(parse_user_sid("\"pc\\user\",\"S-1-5-21-<x/>\""), None);
        assert!(current_user_sid().unwrap().starts_with("S-1-"));
    }

    #[test]
    fn formats_reminder_toast_copy_and_dedup_key() {
        let view = CancelReminderView {
            entry_id: "g1-1".into(),
            series_id: "g1".into(),
            name: "Google One".into(),
            subtitle: Some("Ultra".into()),
            category_id: "subscriptions".into(),
            kind: EntryKind::Expense,
            amount_minor: 100_000,
            frequency_months: 1,
            renewal_date: "2027-03-18".into(),
            scheduled_remind_date: "2027-03-13".into(),
            effective_remind_date: "2027-03-13".into(),
            lead_days: Some(5),
            snoozed_until: None,
            note: Some("Downgrade to Pro".into()),
            is_due: true,
            days_until_renewal: 3,
            days_until_remind: 0,
        };
        assert_eq!(reminder_dedup_key(&view), "2027-03-13|2027-03-18");
        let (title, body) = format_reminder_toast_copy(
            &view,
            "EUR",
            false,
            CurrencyFormat::SymbolBefore,
            NumberFormat::CommaDot,
        );
        assert_eq!(title, "Cancel Reminder: Google One · Ultra");
        assert_eq!(
            body,
            "Renews in 3 days (2027-03-18) · €100.00 — Downgrade to Pro"
        );
        let (_, body_fr) = format_reminder_toast_copy(
            &view,
            "EUR",
            false,
            CurrencyFormat::SymbolSpaceAfter,
            NumberFormat::SpaceComma,
        );
        assert_eq!(
            body_fr,
            "Renews in 3 days (2027-03-18) · 100,00\u{00A0}€ — Downgrade to Pro"
        );
        let mut big = view.clone();
        big.amount_minor = 1_234_560;
        let (_, body_thin) = format_reminder_toast_copy(
            &big,
            "EUR",
            false,
            CurrencyFormat::SymbolNarrowSpaceAfter,
            NumberFormat::SpaceComma,
        );
        assert_eq!(
            body_thin,
            "Renews in 3 days (2027-03-18) · 1\u{202F}234,56\u{202F}€ — Downgrade to Pro"
        );
        let (_, body_thin_before) = format_reminder_toast_copy(
            &big,
            "EUR",
            false,
            CurrencyFormat::SymbolNarrowSpaceBefore,
            NumberFormat::SpaceComma,
        );
        assert_eq!(
            body_thin_before,
            "Renews in 3 days (2027-03-18) · €\u{202F}1\u{202F}234,56 — Downgrade to Pro"
        );
    }

    #[test]
    fn writes_amounts_with_the_decimals_of_their_currency() {
        let write = |minor, currency, whole| {
            format_minor_simple(
                minor,
                currency,
                whole,
                CurrencyFormat::SymbolBefore,
                NumberFormat::CommaDot,
            )
        };
        assert_eq!(write(1_234_000, "JPY", false), "¥1,234");
        assert_eq!(write(12_500, "JPY", false), "¥13");
        assert_eq!(write(1_234_567, "KWD", false), "KWD1,234.567");
        assert_eq!(write(-1_005, "KWD", false), "-KWD1.005");
        assert_eq!(write(12_490, "EUR", true), "€12");
        assert_eq!(write(-200, "EUR", true), "€0");
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn uninstalling_only_removes_this_copys_reminder_task() {
        let own = r"C:\Users\Someone\AppData\Local\Kagen\Kagen.exe";
        let xml = decode_task_xml(&encode_utf16le_with_bom(&build_windows_task_xml(
            own, TEST_SID,
        )));
        assert!(task_runs(&xml, &own.to_uppercase()));
        assert!(!task_runs(&xml, r"D:\Apps\Kagen\Kagen.exe"));
        assert!(!task_runs("<Task></Task>", own));

        let accented = r"C:\Users\Zoé & Co\Kagen.exe";
        let xml = build_windows_task_xml(accented, TEST_SID);
        assert!(task_runs(&decode_task_xml(xml.as_bytes()), accented));
        assert!(task_runs(&xml.replace('é', "?"), accented));
    }
}
