use crate::models::{AppSettings, SaveSettingsInput};
use std::path::Path;

const KEYRING_SERVICE: &str = "com.zzihan.clime";
const KEYRING_ACCOUNT: &str = "ai_provider_api_key";

pub fn load_settings(config_path: &Path) -> AppSettings {
    // Read persisted settings without synchronously decrypting OS Keychain on launch,
    // avoiding macOS Keychain ACL authorization stalls during startup or after app re-signing.
    std::fs::read_to_string(config_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<AppSettings>(&raw).ok())
        .unwrap_or_default()
}

pub fn save_settings(
    config_path: &Path,
    input: SaveSettingsInput,
) -> Result<AppSettings, String> {
    if let Some(parent) = config_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Some(key_opt) = input.api_key {
        let trimmed = key_opt.trim();
        if trimmed.is_empty() {
            let _ = delete_api_key();
        } else {
            store_api_key(trimmed)?;
        }
    }

    let settings = AppSettings {
        provider: input.provider,
        base_url: input.base_url.trim().trim_end_matches('/').to_string(),
        model: input.model.trim().to_string(),
        has_api_key: has_stored_api_key(),
        auto_snapshot_minutes: input.auto_snapshot_minutes.clamp(1, 1440),
        auto_capture_spikes: input.auto_capture_spikes,
        max_retention_days: input.max_retention_days.clamp(1, 365),
        log_max_retention_days: input.log_max_retention_days.clamp(1, 365),
        marathon_threshold_mins: input.marathon_threshold_mins.clamp(2, 120),
        theme: input.theme,
        language: input.language,
    };

    let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    std::fs::write(config_path, json).map_err(|e| e.to_string())?;
    Ok(settings)
}

pub fn get_api_key_result() -> Result<Option<String>, String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT)
        .map_err(|e| format!("OS keyring init error: {e}"))?;
    match entry.get_password() {
        Ok(pw) if !pw.trim().is_empty() => Ok(Some(pw)),
        Ok(_) => Ok(None),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("OS keyring read error: {e}")),
    }
}

pub fn get_api_key() -> Option<String> {
    get_api_key_result().ok().flatten()
}

fn has_stored_api_key() -> bool {
    get_api_key().is_some()
}

fn store_api_key(secret: &str) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT)
        .map_err(|e| format!("OS keyring unavailable: {e}"))?;
    entry
        .set_password(secret)
        .map_err(|e| format!("Failed to save key to OS keyring: {e}"))
}

fn delete_api_key() -> Result<(), String> {
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT) {
        let _ = entry.delete_credential();
    }
    Ok(())
}
