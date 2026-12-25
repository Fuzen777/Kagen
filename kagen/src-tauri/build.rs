use std::collections::HashMap;
use std::fs;
use std::path::Path;

fn parse_env_file(path: &Path) -> HashMap<String, String> {
    let mut values = HashMap::new();
    let Ok(contents) = fs::read_to_string(path) else {
        return values;
    };

    for raw_line in contents.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((key, value)) = line.split_once('=') {
            let trimmed_key = key.trim();
            let trimmed_value = value.trim().trim_matches('"').trim_matches('\'');
            if !trimmed_key.is_empty() {
                values.insert(trimmed_key.to_string(), trimmed_value.to_string());
            }
        }
    }

    values
}

fn load_oauth_var(name: &str, file_values: &HashMap<String, String>) -> String {
    println!("cargo:rerun-if-env-changed={name}");
    if let Ok(value) = std::env::var(name)
        && !value.trim().is_empty()
    {
        return value.trim().to_string();
    }
    if let Some(value) = file_values.get(name)
        && !value.trim().is_empty()
    {
        return value.trim().to_string();
    }
    panic!(
        "Missing {name}. Create src-tauri/.env.oauth (see .env.oauth.example) or set {name} in the environment."
    );
}

fn main() {
    let env_path = Path::new(".env.oauth");
    println!("cargo:rerun-if-changed=.env.oauth");

    let file_values = parse_env_file(env_path);
    let client_id = load_oauth_var("KAGEN_OAUTH_CLIENT_ID", &file_values);
    let client_secret = load_oauth_var("KAGEN_OAUTH_CLIENT_SECRET", &file_values);

    println!("cargo:rustc-env=KAGEN_OAUTH_CLIENT_ID={client_id}");
    println!("cargo:rustc-env=KAGEN_OAUTH_CLIENT_SECRET={client_secret}");

    tauri_build::build();
}
