use kagen_core::{
    AppInfo, build_google_auth_url, derive_android_redirect_uri, parse_oauth_callback,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

const CLIENT_ID: &str = env!("KAGEN_OAUTH_CLIENT_ID");
const CLIENT_SECRET: &str = env!("KAGEN_OAUTH_CLIENT_SECRET");
const SCOPE: &str = "https://www.googleapis.com/auth/drive.appdata email profile";
const TOKEN_FILE_NAME: &str = "spike-tokens.json";
const EXPIRY_BUFFER_MS: u64 = 5 * 60 * 1000;

/// True in Kagen Dev, the debug Android app installed beside the daily one (see `debugApplicationIdSuffix`).
pub const IS_ANDROID_DEV_BUILD: bool = cfg!(all(debug_assertions, target_os = "android"));

#[derive(Default)]
pub struct SpikeState {
    pending_android_state: Mutex<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredTokens {
    access_token: String,
    refresh_token: Option<String>,
    expires_at_ms: u64,
    user_email: Option<String>,
    user_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SpikeInfo {
    pub app_name: String,
    pub core_version: String,
    pub platform: String,
    pub is_dev_build: bool,
    pub oauth_configured: bool,
    pub android_redirect_uri: String,
    pub signed_in: bool,
    pub user_email: Option<String>,
    pub user_name: Option<String>,
    pub has_refresh_token: bool,
    pub token_expires_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PreparedAndroidOAuth {
    pub auth_url: String,
    pub redirect_uri: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriveFileSummary {
    pub id: String,
    pub name: String,
    pub size: Option<String>,
    #[serde(rename = "modifiedTime")]
    pub modified_time: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: u64,
}

#[derive(Debug, Deserialize)]
struct UserInfoResponse {
    email: Option<String>,
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct DriveFilesResponse {
    files: Option<Vec<DriveFileSummary>>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or(Duration::ZERO)
        .as_millis() as u64
}

fn current_platform() -> &'static str {
    if cfg!(target_os = "android") {
        "android"
    } else if cfg!(target_os = "ios") {
        "ios"
    } else {
        "desktop"
    }
}

fn token_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("Failed to resolve app data directory: {err}"))?;
    fs::create_dir_all(&dir)
        .map_err(|err| format!("Failed to create app data directory: {err}"))?;
    Ok(dir.join(TOKEN_FILE_NAME))
}

fn load_tokens(app: &AppHandle) -> Result<Option<StoredTokens>, String> {
    let path = token_file_path(app)?;
    if !path.exists() {
        return Ok(None);
    }
    let raw =
        fs::read_to_string(&path).map_err(|err| format!("Failed to read local tokens: {err}"))?;
    let tokens = serde_json::from_str::<StoredTokens>(&raw)
        .map_err(|err| format!("Failed to parse local tokens: {err}"))?;
    Ok(Some(tokens))
}

fn save_tokens(app: &AppHandle, tokens: &StoredTokens) -> Result<(), String> {
    let path = token_file_path(app)?;
    let tmp_path = path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(tokens)
        .map_err(|err| format!("Failed to serialize local tokens: {err}"))?;
    fs::write(&tmp_path, json).map_err(|err| format!("Failed to write temp tokens file: {err}"))?;
    fs::rename(&tmp_path, &path)
        .map_err(|err| format!("Failed to finalize local tokens file: {err}"))?;
    Ok(())
}

fn build_spike_info(app: &AppHandle) -> Result<SpikeInfo, String> {
    let info = AppInfo::current();
    let android_redirect_uri = derive_android_redirect_uri(CLIENT_ID).unwrap_or_default();
    let tokens = load_tokens(app)?;

    Ok(SpikeInfo {
        app_name: info.name,
        core_version: info.core_version,
        platform: current_platform().to_string(),
        is_dev_build: IS_ANDROID_DEV_BUILD,
        oauth_configured: !CLIENT_ID.is_empty() && !CLIENT_SECRET.is_empty(),
        android_redirect_uri,
        signed_in: tokens.is_some(),
        user_email: tokens.as_ref().and_then(|t| t.user_email.clone()),
        user_name: tokens.as_ref().and_then(|t| t.user_name.clone()),
        has_refresh_token: tokens
            .as_ref()
            .and_then(|t| t.refresh_token.as_ref())
            .is_some(),
        token_expires_at_ms: tokens.as_ref().map(|t| t.expires_at_ms),
    })
}

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|err| format!("Failed to build HTTP client: {err}"))
}

async fn exchange_code_for_tokens(code: &str, redirect_uri: &str) -> Result<TokenResponse, String> {
    let client = http_client()?;
    let response = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("code", code),
            ("client_id", CLIENT_ID),
            ("client_secret", CLIENT_SECRET),
            ("redirect_uri", redirect_uri),
            ("grant_type", "authorization_code"),
        ])
        .send()
        .await
        .map_err(|err| format!("Token exchange request failed: {err}"))?;

    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Token exchange failed (HTTP {status}): {body}"));
    }

    response
        .json::<TokenResponse>()
        .await
        .map_err(|err| format!("Failed to decode token response: {err}"))
}

async fn exchange_refresh_token(refresh_token: &str) -> Result<TokenResponse, String> {
    let client = http_client()?;
    let response = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("refresh_token", refresh_token),
            ("client_id", CLIENT_ID),
            ("client_secret", CLIENT_SECRET),
            ("grant_type", "refresh_token"),
        ])
        .send()
        .await
        .map_err(|err| format!("Token refresh request failed: {err}"))?;

    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Token refresh failed (HTTP {status}): {body}"));
    }

    response
        .json::<TokenResponse>()
        .await
        .map_err(|err| format!("Failed to decode refresh response: {err}"))
}

async fn fetch_user_info(access_token: &str) -> Result<UserInfoResponse, String> {
    let client = http_client()?;
    let response = client
        .get("https://www.googleapis.com/oauth2/v1/userinfo")
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|err| format!("User info request failed: {err}"))?;

    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!("User info request failed (HTTP {status}): {body}"));
    }

    response
        .json::<UserInfoResponse>()
        .await
        .map_err(|err| format!("Failed to decode user info response: {err}"))
}

async fn store_token_bundle(
    app: &AppHandle,
    token_resp: TokenResponse,
    existing_refresh_token: Option<String>,
) -> Result<StoredTokens, String> {
    let user = fetch_user_info(&token_resp.access_token).await?;
    let expires_at_ms = now_ms()
        .saturating_add(token_resp.expires_in.saturating_mul(1000))
        .saturating_sub(EXPIRY_BUFFER_MS);
    let stored = StoredTokens {
        access_token: token_resp.access_token,
        refresh_token: token_resp.refresh_token.or(existing_refresh_token),
        expires_at_ms,
        user_email: user.email,
        user_name: user.name,
    };
    save_tokens(app, &stored)?;
    Ok(stored)
}

pub async fn valid_access_token(app: &AppHandle) -> Result<String, String> {
    ensure_valid_access_token(app).await
}

async fn ensure_valid_access_token(app: &AppHandle) -> Result<String, String> {
    let tokens = load_tokens(app)?.ok_or_else(|| "Not signed in yet".to_string())?;
    if now_ms() < tokens.expires_at_ms {
        return Ok(tokens.access_token);
    }
    let refresh_token = tokens
        .refresh_token
        .clone()
        .ok_or_else(|| "Access token expired and no refresh token is stored".to_string())?;
    let refreshed = exchange_refresh_token(&refresh_token).await?;
    let updated = store_token_bundle(app, refreshed, Some(refresh_token)).await?;
    Ok(updated.access_token)
}

#[tauri::command]
pub fn get_spike_info(app: AppHandle) -> Result<SpikeInfo, String> {
    build_spike_info(&app)
}

#[cfg(not(mobile))]
#[tauri::command]
pub async fn start_desktop_oauth(app: AppHandle) -> Result<SpikeInfo, String> {
    use tauri_plugin_opener::OpenerExt;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|err| format!("Failed to bind local OAuth callback port: {err}"))?;
    let port = listener
        .local_addr()
        .map_err(|err| format!("Failed to read callback port: {err}"))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    let expected_state = Uuid::new_v4().to_string();
    let auth_url = build_google_auth_url(CLIENT_ID, &redirect_uri, SCOPE, &expected_state)?;

    app.opener()
        .open_url(auth_url, None::<&str>)
        .map_err(|err| format!("Failed to open system browser for OAuth: {err}"))?;

    let (mut stream, _) = tokio::time::timeout(Duration::from_secs(300), listener.accept())
        .await
        .map_err(|_| "Timed out waiting for Google OAuth callback (5 minutes)".to_string())?
        .map_err(|err| format!("Failed to accept OAuth callback connection: {err}"))?;

    let mut buffer = [0_u8; 8192];
    let bytes_read = stream
        .read(&mut buffer)
        .await
        .map_err(|err| format!("Failed to read OAuth callback request: {err}"))?;
    let request_text = String::from_utf8_lossy(&buffer[..bytes_read]);
    let request_target = request_text
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .ok_or_else(|| "Malformed HTTP request on OAuth callback port".to_string())?;

    let callback_url = format!("http://127.0.0.1:{port}{request_target}");
    let parse_result = parse_oauth_callback(&callback_url, Some(&expected_state));

    let body = if parse_result.is_ok() {
        "<!doctype html><html><body style=\"font-family:system-ui,sans-serif;background:#111;color:#f5f5f5;padding:2rem;\"><h2>Signed in to Kagen</h2><p>You can close this browser tab and return to the app.</p></body></html>"
    } else {
        "<!doctype html><html><body style=\"font-family:system-ui,sans-serif;background:#111;color:#f5f5f5;padding:2rem;\"><h2>Sign-in Failed</h2><p>Return to Kagen to inspect the error message.</p></body></html>"
    };
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        body.len(),
        body
    );
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;

    let callback = parse_result.map_err(|err| err.to_string())?;
    let token_resp = exchange_code_for_tokens(&callback.code, &redirect_uri).await?;
    store_token_bundle(&app, token_resp, None).await?;
    build_spike_info(&app)
}

#[cfg(mobile)]
#[tauri::command]
pub async fn start_desktop_oauth(_app: AppHandle) -> Result<SpikeInfo, String> {
    Err("Desktop loopback OAuth is not available on mobile; use Android deep-link OAuth.".into())
}

#[tauri::command]
pub fn prepare_android_oauth(state: State<'_, SpikeState>) -> Result<PreparedAndroidOAuth, String> {
    let redirect_uri = derive_android_redirect_uri(CLIENT_ID)?;
    let oauth_state = Uuid::new_v4().to_string();
    let auth_url = build_google_auth_url(CLIENT_ID, &redirect_uri, SCOPE, &oauth_state)?;

    let mut guard = state
        .pending_android_state
        .lock()
        .map_err(|_| "OAuth state lock poisoned".to_string())?;
    *guard = Some(oauth_state);

    Ok(PreparedAndroidOAuth {
        auth_url,
        redirect_uri,
    })
}

#[tauri::command]
pub async fn complete_android_oauth(
    app: AppHandle,
    state: State<'_, SpikeState>,
    callback_url: String,
) -> Result<SpikeInfo, String> {
    let expected_state = {
        let mut guard = state
            .pending_android_state
            .lock()
            .map_err(|_| "OAuth state lock poisoned".to_string())?;
        guard.take()
    }
    .ok_or_else(|| {
        "No pending Android sign-in session. Start sign-in from Kagen first.".to_string()
    })?;

    let callback = parse_oauth_callback(&callback_url, Some(&expected_state))
        .map_err(|err| err.to_string())?;
    let redirect_uri = derive_android_redirect_uri(CLIENT_ID)?;
    let token_resp = exchange_code_for_tokens(&callback.code, &redirect_uri).await?;
    store_token_bundle(&app, token_resp, None).await?;
    build_spike_info(&app)
}

#[tauri::command]
pub async fn refresh_google_token(app: AppHandle) -> Result<SpikeInfo, String> {
    let existing = load_tokens(&app)?.ok_or_else(|| "Not signed in yet".to_string())?;
    let refresh_token = existing
        .refresh_token
        .clone()
        .ok_or_else(|| "No refresh token stored. Sign in again first.".to_string())?;
    let token_resp = exchange_refresh_token(&refresh_token).await?;
    store_token_bundle(&app, token_resp, Some(refresh_token)).await?;
    build_spike_info(&app)
}

/// Strictly READ-ONLY: lists files in Google Drive's appDataFolder.
/// Never performs POST, PATCH, PUT, or DELETE requests against Drive.
#[tauri::command]
pub async fn list_drive_appdata_readonly(app: AppHandle) -> Result<Vec<DriveFileSummary>, String> {
    let access_token = ensure_valid_access_token(&app).await?;
    let client = http_client()?;
    let response = client
        .get("https://www.googleapis.com/drive/v3/files")
        .query(&[
            ("spaces", "appDataFolder"),
            ("fields", "files(id,name,size,modifiedTime)"),
            ("pageSize", "50"),
        ])
        .bearer_auth(&access_token)
        .send()
        .await
        .map_err(|err| format!("Drive read-only listing failed: {err}"))?;

    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!(
            "Drive read-only listing failed (HTTP {status}): {body}"
        ));
    }

    let payload = response
        .json::<DriveFilesResponse>()
        .await
        .map_err(|err| format!("Failed to decode Drive response: {err}"))?;
    Ok(payload.files.unwrap_or_default())
}

/// Deletes ONLY Kagen's local spike token file.
/// Never calls Google's /revoke endpoint so Budget App stays signed in.
#[tauri::command]
pub fn clear_local_session(app: AppHandle) -> Result<SpikeInfo, String> {
    let path = token_file_path(&app)?;
    if path.exists() {
        fs::remove_file(&path)
            .map_err(|err| format!("Failed to remove local token file: {err}"))?;
    }
    build_spike_info(&app)
}
