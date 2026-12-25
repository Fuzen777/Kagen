use serde::{Deserialize, Serialize};
use std::fmt;
use url::Url;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppInfo {
    pub name: String,
    pub core_version: String,
}

impl AppInfo {
    pub fn current() -> Self {
        Self {
            name: "Kagen".to_string(),
            core_version: env!("CARGO_PKG_VERSION").to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OAuthCallbackResult {
    pub code: String,
    pub state: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OAuthParseError {
    InvalidUrl(String),
    ProviderError(String),
    MissingCode,
    StateMismatch,
}

impl fmt::Display for OAuthParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidUrl(msg) => write!(f, "Invalid OAuth callback URL: {msg}"),
            Self::ProviderError(err) => write!(f, "OAuth provider returned an error: {err}"),
            Self::MissingCode => write!(f, "OAuth callback URL did not include an authorization code"),
            Self::StateMismatch => write!(f, "OAuth state mismatch; try signing in again"),
        }
    }
}

impl std::error::Error for OAuthParseError {}

/// Derives Google's reversed client-ID redirect URI for native Android OAuth.
pub fn derive_android_redirect_uri(client_id: &str) -> Result<String, String> {
    let prefix = client_id
        .strip_suffix(".apps.googleusercontent.com")
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "OAuth client ID must end with .apps.googleusercontent.com".to_string())?;
    Ok(format!("com.googleusercontent.apps.{prefix}:/oauth2redirect"))
}

/// Builds the Google OAuth 2.0 authorization URL without any platform dependencies.
pub fn build_google_auth_url(
    client_id: &str,
    redirect_uri: &str,
    scope: &str,
    state: &str,
) -> Result<String, String> {
    let mut url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth")
        .map_err(|err| format!("Failed to parse Google auth base URL: {err}"))?;
    url.query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", scope)
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent")
        .append_pair("state", state);
    Ok(url.to_string())
}

/// Parses an OAuth callback URL (loopback HTTP or custom scheme) and validates optional state.
pub fn parse_oauth_callback(
    raw_url: &str,
    expected_state: Option<&str>,
) -> Result<OAuthCallbackResult, OAuthParseError> {
    let parsed = Url::parse(raw_url).map_err(|err| OAuthParseError::InvalidUrl(err.to_string()))?;

    let mut code: Option<String> = None;
    let mut error: Option<String> = None;
    let mut state: Option<String> = None;

    for (key, value) in parsed.query_pairs() {
        match key.as_ref() {
            "code" if !value.is_empty() => code = Some(value.into_owned()),
            "error" if !value.is_empty() => error = Some(value.into_owned()),
            "state" if !value.is_empty() => state = Some(value.into_owned()),
            _ => {}
        }
    }

    if let Some(provider_error) = error {
        return Err(OAuthParseError::ProviderError(provider_error));
    }

    if let Some(expected) = expected_state
        && state.as_deref() != Some(expected)
    {
        return Err(OAuthParseError::StateMismatch);
    }

    let code = code.ok_or(OAuthParseError::MissingCode)?;
    Ok(OAuthCallbackResult { code, state })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_desktop_loopback_callback() {
        let url = "http://127.0.0.1:45123/callback?code=abc123&state=xyz789&scope=email";
        let result = parse_oauth_callback(url, Some("xyz789")).expect("should parse callback");
        assert_eq!(result.code, "abc123");
        assert_eq!(result.state.as_deref(), Some("xyz789"));
    }

    #[test]
    fn parses_android_custom_scheme_callback() {
        let url = "com.googleusercontent.apps.12345-abc:/oauth2redirect?state=s1&code=tok%2F42";
        let result = parse_oauth_callback(url, Some("s1")).expect("should parse custom scheme");
        assert_eq!(result.code, "tok/42");
        assert_eq!(result.state.as_deref(), Some("s1"));
    }

    #[test]
    fn rejects_provider_error() {
        let url = "http://127.0.0.1:45123/callback?error=access_denied&state=s1";
        let err = parse_oauth_callback(url, Some("s1")).unwrap_err();
        assert_eq!(err, OAuthParseError::ProviderError("access_denied".into()));
    }

    #[test]
    fn rejects_missing_code() {
        let url = "http://127.0.0.1:45123/callback?state=s1";
        let err = parse_oauth_callback(url, Some("s1")).unwrap_err();
        assert_eq!(err, OAuthParseError::MissingCode);
    }

    #[test]
    fn rejects_state_mismatch() {
        let url = "com.googleusercontent.apps.12345-abc:/oauth2redirect?code=abc&state=wrong";
        let err = parse_oauth_callback(url, Some("expected")).unwrap_err();
        assert_eq!(err, OAuthParseError::StateMismatch);
    }

    #[test]
    fn rejects_invalid_url() {
        let err = parse_oauth_callback("not a url", None).unwrap_err();
        assert!(matches!(err, OAuthParseError::InvalidUrl(_)));
    }

    #[test]
    fn derives_android_redirect_uri() {
        let uri = derive_android_redirect_uri("232884637534-abc.apps.googleusercontent.com")
            .expect("should derive redirect URI");
        assert_eq!(uri, "com.googleusercontent.apps.232884637534-abc:/oauth2redirect");
    }

    #[test]
    fn builds_google_auth_url_with_expected_params() {
        let url = build_google_auth_url(
            "client-id",
            "http://127.0.0.1:9999/callback",
            "https://www.googleapis.com/auth/drive.appdata email",
            "state-123",
        )
        .expect("should build URL");
        let parsed = Url::parse(&url).expect("should be valid URL");
        assert_eq!(parsed.host_str(), Some("accounts.google.com"));
        let pairs: Vec<(String, String)> = parsed.query_pairs().into_owned().collect();
        assert!(pairs.contains(&("client_id".into(), "client-id".into())));
        assert!(pairs.contains(&("response_type".into(), "code".into())));
        assert!(pairs.contains(&("access_type".into(), "offline".into())));
        assert!(pairs.contains(&("prompt".into(), "consent".into())));
        assert!(pairs.contains(&("state".into(), "state-123".into())));
    }
}
