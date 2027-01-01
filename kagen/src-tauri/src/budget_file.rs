//! The budget's files on this device. Kagen 0.4 and older use `kagen-data.json`, which is read once and never written
//! again: those versions can't read newer budgets, and what is left there is the copy from before the change.

use kagen_core::model::KagenData;
use kagen_core::storage::{older_version, parse_budget};
use std::fs;
use std::path::{Path, PathBuf};

pub const BUDGET_FILE: &str = "kagen-budget.json";
pub const OLD_BUDGET_FILE: &str = "kagen-data.json";

/// The file that holds the budget now, if there is one. The older one only counts until the first save.
pub fn find_budget(dir: &Path) -> Option<PathBuf> {
    [BUDGET_FILE, OLD_BUDGET_FILE]
        .iter()
        .map(|name| dir.join(name))
        .find(|path| path.is_file())
}

/// Keeps the budget as it was before the first save in a newer format, as `kagen-budget.v7.json` for one of version 7.
/// The file of Kagen 0.4 needs no copy, since it is never written again.
pub fn keep_older_format(dir: &Path) -> Result<(), String> {
    let path = dir.join(BUDGET_FILE);
    let Some(version) = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| older_version(&raw))
    else {
        return Ok(());
    };
    let copy = dir.join(format!("kagen-budget.v{version}.json"));
    if copy.exists() {
        return Ok(());
    }
    fs::copy(&path, &copy)
        .map(|_| ())
        .map_err(|err| format!("Couldn't keep a copy of your budget before converting it: {err}"))
}

/// Reads the budget in `dir`, converted when an older version wrote it. `None` means there is none yet.
pub fn read_budget(dir: &Path) -> Result<Option<KagenData>, String> {
    let Some(path) = find_budget(dir) else {
        return Ok(None);
    };
    let raw =
        fs::read_to_string(&path).map_err(|err| format!("Couldn't read your budget: {err}"))?;
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    parse_budget(&raw)
        .map(Some)
        .map_err(|err| format!("Couldn't open {name}: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use kagen_core::storage::serialize_budget;

    struct TestDir(PathBuf);

    impl TestDir {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("kagen-budget-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    const OLD: &str = r#"{"schemaVersion":1,"entries":[],"savingsAdjustments":[
        {"id":"s","date":"2027-01-10","mode":"delta","amountMinor":500,"updatedAt":1}]}"#;

    #[test]
    fn the_older_file_counts_only_until_the_first_save_and_stays_as_it_was() {
        let dir = TestDir::new();
        assert_eq!(read_budget(&dir.0).unwrap(), None);

        fs::write(dir.0.join(OLD_BUDGET_FILE), OLD).unwrap();
        let mut data = read_budget(&dir.0).unwrap().unwrap();
        assert_eq!(data.savings_adjustments[0].amount_minor, 5_000);

        data.savings_adjustments[0].amount_minor = 7_000;
        fs::write(
            dir.0.join(BUDGET_FILE),
            serialize_budget(&data, true).unwrap(),
        )
        .unwrap();
        let again = read_budget(&dir.0).unwrap().unwrap();
        assert_eq!(again.savings_adjustments[0].amount_minor, 7_000);
        assert_eq!(
            fs::read_to_string(dir.0.join(OLD_BUDGET_FILE)).unwrap(),
            OLD
        );
    }

    #[test]
    fn a_damaged_budget_is_an_error_and_never_an_empty_one() {
        let dir = TestDir::new();
        fs::write(dir.0.join(BUDGET_FILE), "{").unwrap();
        fs::write(dir.0.join(OLD_BUDGET_FILE), OLD).unwrap();
        assert!(
            read_budget(&dir.0)
                .unwrap_err()
                .starts_with("Couldn't open kagen-budget.json")
        );
    }

    #[test]
    fn a_budget_is_copied_once_before_it_is_converted() {
        let dir = TestDir::new();
        let copy = dir.0.join("kagen-budget.v7.json");
        // Nothing to keep yet, and the file of 0.4 is never written again.
        fs::write(dir.0.join(OLD_BUDGET_FILE), OLD).unwrap();
        keep_older_format(&dir.0).unwrap();
        assert!(!copy.exists());

        let older = r#"{ "schemaVersion": "7", "entries": [] }"#;
        fs::write(dir.0.join(BUDGET_FILE), older).unwrap();
        keep_older_format(&dir.0).unwrap();
        assert_eq!(fs::read_to_string(&copy).unwrap(), older);

        // A later one never replaces it, and today's format needs none.
        fs::write(dir.0.join(BUDGET_FILE), r#"{ "schemaVersion": "7" }"#).unwrap();
        keep_older_format(&dir.0).unwrap();
        assert_eq!(fs::read_to_string(&copy).unwrap(), older);
        let now = serialize_budget(&KagenData::empty(), false).unwrap();
        fs::write(dir.0.join(BUDGET_FILE), now).unwrap();
        keep_older_format(&dir.0).unwrap();
        let copies = fs::read_dir(&dir.0).unwrap().count();
        assert_eq!(copies, 3);
    }
}
