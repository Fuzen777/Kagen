use chrono::{SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::time::Duration;

pub const ANDROID_MANIFEST_URL: &str =
    "https://github.com/Fuzen777/Kagen/releases/latest/download/android-latest.json";
pub const KAGEN_RELEASES_URL: &str = "https://github.com/Fuzen777/Kagen/releases";
const ALLOWED_URL_PREFIX: &str = "https://github.com/Fuzen777/Kagen/releases/";

#[derive(Debug, Clone, Deserialize)]
pub struct AndroidReleaseManifest {
    pub version: String,
    #[serde(rename = "pub_date")]
    pub pub_date: Option<String>,
    pub notes: Option<String>,
    pub abi: Option<String>,
    #[serde(rename = "apkFileName")]
    pub apk_file_name: Option<String>,
    pub url: String,
    #[serde(rename = "releaseUrl")]
    pub release_url: Option<String>,
    #[serde(rename = "sizeBytes")]
    pub size_bytes: Option<u64>,
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AndroidUpdateCheckResult {
    pub current_version: String,
    pub checked_at: String,
    pub update_available: bool,
    pub latest_version: Option<String>,
    pub release_date: Option<String>,
    pub notes: Option<String>,
    pub abi: Option<String>,
    pub apk_file_name: Option<String>,
    pub download_url: Option<String>,
    pub release_url: Option<String>,
    pub size_bytes: Option<u64>,
    pub sha256: Option<String>,
}

fn normalize_version(raw: &str) -> &str {
    raw.trim()
        .strip_prefix('v')
        .or_else(|| raw.trim().strip_prefix('V'))
        .unwrap_or_else(|| raw.trim())
}

fn split_semver(raw: &str) -> (Vec<u64>, Option<&str>) {
    let trimmed = normalize_version(raw);
    let without_build = trimmed.split('+').next().unwrap_or(trimmed);
    let (core, prerelease) = match without_build.split_once('-') {
        Some((c, pre)) => (c, Some(pre)),
        None => (without_build, None),
    };
    let nums = core
        .split('.')
        .map(|part| part.parse::<u64>().unwrap_or(0))
        .collect::<Vec<_>>();
    (nums, prerelease)
}

pub fn compare_semver(left: &str, right: &str) -> Ordering {
    let (left_nums, left_pre) = split_semver(left);
    let (right_nums, right_pre) = split_semver(right);
    let max_len = left_nums.len().max(right_nums.len()).max(3);
    for idx in 0..max_len {
        let a = left_nums.get(idx).copied().unwrap_or(0);
        let b = right_nums.get(idx).copied().unwrap_or(0);
        match a.cmp(&b) {
            Ordering::Equal => continue,
            other => return other,
        }
    }
    match (left_pre, right_pre) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(a), Some(b)) => a.cmp(b),
    }
}

pub fn extract_release_date(pub_date: Option<&str>) -> Option<String> {
    let raw = pub_date?.trim();
    if raw.is_empty() {
        return None;
    }
    if raw.len() >= 10 {
        let prefix = &raw[..10];
        let bytes = prefix.as_bytes();
        if bytes[4] == b'-'
            && bytes[7] == b'-'
            && prefix.chars().enumerate().all(|(i, c)| {
                if i == 4 || i == 7 {
                    c == '-'
                } else {
                    c.is_ascii_digit()
                }
            })
        {
            return Some(prefix.to_string());
        }
    }
    Some(raw.to_string())
}

pub fn validate_release_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if !trimmed.starts_with(ALLOWED_URL_PREFIX) {
        return Err(format!("Unexpected release URL: {trimmed}"));
    }
    Ok(trimmed.to_string())
}

pub fn evaluate_android_manifest(
    current_version: &str,
    manifest: AndroidReleaseManifest,
    checked_at: String,
) -> Result<AndroidUpdateCheckResult, String> {
    let download_url = validate_release_url(&manifest.url)?;
    let release_url = match manifest.release_url.as_deref() {
        Some(raw) if !raw.trim().is_empty() => validate_release_url(raw)?,
        _ => KAGEN_RELEASES_URL.to_string(),
    };
    let latest_version = normalize_version(&manifest.version).to_string();
    let update_available = compare_semver(&latest_version, current_version).is_gt();

    Ok(AndroidUpdateCheckResult {
        current_version: normalize_version(current_version).to_string(),
        checked_at,
        update_available,
        latest_version: Some(latest_version),
        release_date: extract_release_date(manifest.pub_date.as_deref()),
        notes: manifest.notes.filter(|n| !n.trim().is_empty()),
        abi: manifest.abi,
        apk_file_name: manifest.apk_file_name,
        download_url: Some(download_url),
        release_url: Some(release_url),
        size_bytes: manifest.size_bytes,
        sha256: manifest.sha256,
    })
}

fn empty_up_to_date(current_version: &str, checked_at: String) -> AndroidUpdateCheckResult {
    AndroidUpdateCheckResult {
        current_version: normalize_version(current_version).to_string(),
        checked_at,
        update_available: false,
        latest_version: None,
        release_date: None,
        notes: None,
        abi: None,
        apk_file_name: None,
        download_url: None,
        release_url: Some(KAGEN_RELEASES_URL.to_string()),
        size_bytes: None,
        sha256: None,
    }
}

#[tauri::command]
pub async fn check_android_update() -> Result<AndroidUpdateCheckResult, String> {
    let current_version = env!("CARGO_PKG_VERSION");
    let checked_at = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(format!("Kagen/{current_version}"))
        .build()
        .map_err(|err| format!("Failed to build update client: {err}"))?;

    let response = client
        .get(ANDROID_MANIFEST_URL)
        .send()
        .await
        .map_err(|err| format!("Failed to reach GitHub Releases: {err}"))?;

    let status = response.status();
    if status == reqwest::StatusCode::NOT_FOUND {
        return Ok(empty_up_to_date(current_version, checked_at));
    }
    if !status.is_success() {
        return Err(format!("GitHub Releases returned HTTP {status}."));
    }

    let manifest = response
        .json::<AndroidReleaseManifest>()
        .await
        .map_err(|err| format!("Failed to read Android release manifest: {err}"))?;

    evaluate_android_manifest(current_version, manifest, checked_at)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_values_accurately() {
        assert_eq!(compare_semver("0.3.0", "0.2.0"), Ordering::Greater);
        assert_eq!(compare_semver("0.10.0", "0.2.0"), Ordering::Greater);
        assert_eq!(compare_semver("v0.2.0", "0.2.0"), Ordering::Equal);
        assert_eq!(compare_semver("0.2.1", "0.2.0"), Ordering::Greater);
        assert_eq!(compare_semver("1.0.0", "0.9.9"), Ordering::Greater);
        assert_eq!(compare_semver("0.2.0", "0.2.0-beta.1"), Ordering::Greater);
        assert_eq!(compare_semver("0.1.9", "0.2.0"), Ordering::Less);
    }

    #[test]
    fn parses_release_workflow_manifest_shape() {
        let json = serde_json::json!({
            "schemaVersion": 1,
            "version": "0.3.0",
            "pub_date": "2026-12-27T08:30:00Z",
            "notes": "### Features\n- **Android Updates** - Check for new APKs.",
            "abi": "arm64-v8a",
            "apkFileName": "Kagen-0.3.0-arm64.apk",
            "url": "https://github.com/Fuzen777/Kagen/releases/download/v0.3.0/Kagen-0.3.0-arm64.apk",
            "releaseUrl": "https://github.com/Fuzen777/Kagen/releases/tag/v0.3.0",
            "sizeBytes": 12345678,
            "sha256": "abcdef"
        })
        .to_string();
        let manifest: AndroidReleaseManifest = serde_json::from_str(&json).unwrap();
        let result =
            evaluate_android_manifest("0.2.1", manifest, "2026-12-27T09:00:00Z".into()).unwrap();

        assert!(result.update_available);
        assert_eq!(result.latest_version.as_deref(), Some("0.3.0"));
        assert_eq!(result.release_date.as_deref(), Some("2026-12-27"));
        assert_eq!(result.size_bytes, Some(12345678));
        assert_eq!(result.abi.as_deref(), Some("arm64-v8a"));
    }

    #[test]
    fn marks_equal_and_older_versions_up_to_date() {
        let manifest = AndroidReleaseManifest {
            version: "v0.2.1".into(),
            pub_date: Some("2026-12-27T08:00:00Z".into()),
            notes: Some("Notes".into()),
            abi: Some("arm64-v8a".into()),
            apk_file_name: Some("Kagen-0.2.1-arm64.apk".into()),
            url: "https://github.com/Fuzen777/Kagen/releases/download/v0.2.1/Kagen-0.2.1-arm64.apk"
                .into(),
            release_url: None,
            size_bytes: Some(100),
            sha256: None,
        };
        let equal =
            evaluate_android_manifest("0.2.1", manifest.clone(), "2026-12-27T09:00:00Z".into())
                .unwrap();
        assert!(!equal.update_available);
        assert_eq!(equal.release_url.as_deref(), Some(KAGEN_RELEASES_URL));

        let older =
            evaluate_android_manifest("0.3.0", manifest, "2026-12-27T09:00:00Z".into()).unwrap();
        assert!(!older.update_available);
    }

    #[test]
    fn rejects_unexpected_download_urls() {
        let bad = AndroidReleaseManifest {
            version: "0.9.0".into(),
            pub_date: None,
            notes: None,
            abi: None,
            apk_file_name: None,
            url: "https://evil.example.com/Kagen.apk".into(),
            release_url: None,
            size_bytes: None,
            sha256: None,
        };
        assert!(evaluate_android_manifest("0.2.1", bad, "2026-12-27T09:00:00Z".into()).is_err());

        let http_only = AndroidReleaseManifest {
            version: "0.9.0".into(),
            pub_date: None,
            notes: None,
            abi: None,
            apk_file_name: None,
            url: "http://github.com/Fuzen777/Kagen/releases/download/v0.9.0/Kagen.apk".into(),
            release_url: None,
            size_bytes: None,
            sha256: None,
        };
        assert!(
            evaluate_android_manifest("0.2.1", http_only, "2026-12-27T09:00:00Z".into()).is_err()
        );
    }
}
