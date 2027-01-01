//! How a budget is written to a file, on this device and on Google Drive.
//!
//! Versions up to 0.4 drop anything they don't know and save the rest, so they would damage a newer budget. Two things
//! keep them away from it: budgets now live in a file of their own, and that file's `schemaVersion` is text. Those
//! versions expect a number there and refuse the file, also when it is imported by hand.

use crate::accounts::repair_accounts;
use crate::model::{KagenData, SCHEMA_VERSION, ensure_savings_category};
use crate::payments::{tie_changes_to_payments, tie_resets_to_payments};
use crate::periods::repair_periods;
use serde_json::Value;

/// The first version whose one-period changes belong to a payment. Before it, they belonged to a period, and were lost
/// when that period got another start.
const TIED_TO_PAYMENTS_SINCE: u32 = 8;

/// The first version that counts thousandths. Before it, every amount was in hundredths.
const THOUSANDTHS_SINCE: u32 = 2;

pub const NEWER_VERSION: &str =
    "This budget was saved by a newer version of Kagen. Update Kagen on this device to use it.";

fn version_of(stored: &Value) -> Result<u32, String> {
    let number = match stored.get("schemaVersion") {
        None => Some(1),
        Some(Value::Number(number)) => number.as_u64().and_then(|n| u32::try_from(n).ok()),
        Some(Value::String(text)) => text.parse().ok(),
        Some(_) => None,
    };
    number.ok_or_else(|| "Its version is unreadable.".to_owned())
}

/// The version of a budget that this one would convert, or `None` when it is up to date or can't be read.
pub fn older_version(raw: &str) -> Option<u32> {
    let stored: Value = serde_json::from_str(raw).ok()?;
    version_of(&stored).ok().filter(|v| *v < SCHEMA_VERSION)
}

/// Reads a budget written by this version or an older one, converting it when needed.
pub fn parse_budget(raw: &str) -> Result<KagenData, String> {
    let mut stored: Value = serde_json::from_str(raw).map_err(|err| err.to_string())?;
    let version = version_of(&stored)?;
    let fields = stored
        .as_object_mut()
        .filter(|fields| fields.contains_key("entries"))
        .ok_or("It isn't a Kagen budget.")?;
    if version > SCHEMA_VERSION {
        return Err(NEWER_VERSION.to_owned());
    }

    fields.insert("schemaVersion".to_owned(), SCHEMA_VERSION.into());
    let mut data: KagenData = serde_json::from_value(stored).map_err(|err| err.to_string())?;
    if version < THOUSANDTHS_SINCE {
        hundredths_to_thousandths(&mut data);
    }
    ensure_savings_category(&mut data, 0);
    repair_accounts(&mut data);
    repair_periods(&mut data);
    if version < TIED_TO_PAYMENTS_SINCE {
        tie_resets_to_payments(&mut data);
    }
    tie_changes_to_payments(&mut data);
    Ok(data)
}

pub fn serialize_budget(data: &KagenData, pretty: bool) -> Result<String, String> {
    let mut stored = serde_json::to_value(data).map_err(|err| err.to_string())?;
    stored["schemaVersion"] = SCHEMA_VERSION.to_string().into();
    if pretty {
        serde_json::to_string_pretty(&stored)
    } else {
        serde_json::to_string(&stored)
    }
    .map_err(|err| err.to_string())
}

/// Timestamps stay as they are, so a budget converted on two devices is the same on both and merges cleanly.
fn hundredths_to_thousandths(data: &mut KagenData) {
    let convert = |amount: &mut i64| *amount = amount.saturating_mul(10);
    convert(&mut data.settings.allowed_overdraft_minor);
    data.periods
        .iter_mut()
        .filter_map(|period| period.starting_balance_minor.as_mut())
        .for_each(convert);
    data.entries
        .iter_mut()
        .for_each(|entry| convert(&mut entry.amount_minor));
    data.period_overrides
        .iter_mut()
        .filter_map(|change| change.amount_minor.as_mut())
        .for_each(convert);
    data.templates
        .iter_mut()
        .filter_map(|template| template.amount_minor.as_mut())
        .for_each(convert);
    data.savings_adjustments
        .iter_mut()
        .for_each(|adjustment| convert(&mut adjustment.amount_minor));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::merge::merge_data;
    use serde::Deserialize;
    use serde_json::json;

    /// A budget as Kagen 0.4 wrote it.
    fn version_1() -> Value {
        json!({
            "schemaVersion": 1,
            "settings": {
                "defaultStartDay": 5, "currency": "EUR", "allowedOverdraftMinor": -20_000,
                "renewalsCount": 6, "renewalsMinFrequency": 2
            },
            "settingsTimestamps": { "allowedOverdraftMinor": 40 },
            "periods": [
                { "id": "2027-01-05", "start": "2027-01-05", "end": "2027-02-04", "startingBalanceMinor": 408_156,
                  "startingBalanceConfirmed": true, "updatedAt": 50 },
                { "id": "2027-02-05", "start": "2027-02-05", "end": "2027-03-04", "startingBalanceMinor": null,
                  "startingBalanceConfirmed": false, "updatedAt": 50 }
            ],
            "entries": [
                { "id": "a-1", "seriesId": "a", "kind": "expense", "schedule": "recurring", "name": "Claude",
                  "categoryId": "subscriptions", "amountMinor": 2_000, "date": "2027-01-15", "frequencyMonths": 1,
                  "endDate": null, "totalMonths": null, "updatedAt": 60 }
            ],
            "periodOverrides": [
                { "id": "a-1::2027-01-05", "entryId": "a-1", "periodId": "2027-01-05", "skipped": false,
                  "name": null, "categoryId": null, "amountMinor": 1_050, "date": null, "updatedAt": 70 }
            ],
            "templates": [
                { "id": "t", "kind": "expense", "schedule": "one_time", "amountMinor": 6_000,
                  "frequencyMonths": null, "totalMonths": null, "updatedAt": 80 },
                { "id": "u", "kind": "expense", "schedule": "one_time",
                  "frequencyMonths": null, "totalMonths": null, "updatedAt": 80 }
            ],
            "savingsAdjustments": [
                { "id": "s", "date": "2027-01-10", "mode": "delta", "amountMinor": -555, "updatedAt": 90 }
            ]
        })
    }

    #[test]
    fn converts_every_amount_of_an_older_budget_once() {
        let data = parse_budget(&version_1().to_string()).unwrap();
        assert_eq!(data.schema_version, SCHEMA_VERSION);
        assert_eq!(data.settings.allowed_overdraft_minor, -200_000);
        assert_eq!(data.periods[0].starting_balance_minor, Some(4_081_560));
        assert_eq!(data.periods[1].starting_balance_minor, None);
        assert_eq!(data.entries[0].amount_minor, 20_000);
        assert_eq!(data.period_overrides[0].amount_minor, Some(10_500));
        assert_eq!(data.templates[0].amount_minor, Some(60_000));
        assert_eq!(data.templates[1].amount_minor, None);
        assert_eq!(data.savings_adjustments[0].amount_minor, -5_550);
        // Nothing looks newer than it was, so the conversion never wins over a real edit.
        assert_eq!(data.entries[0].updated_at, 60);
        assert_eq!(data.settings_timestamps["allowedOverdraftMinor"], 40);

        for pretty in [true, false] {
            let written = serialize_budget(&data, pretty).unwrap();
            assert_eq!(parse_budget(&written).unwrap(), data);
        }
    }

    #[test]
    fn a_budget_without_a_version_is_an_older_one() {
        let mut old = version_1();
        old.as_object_mut().unwrap().remove("schemaVersion");
        assert_eq!(
            parse_budget(&old.to_string()).unwrap().entries[0].amount_minor,
            20_000
        );
    }

    #[test]
    fn older_versions_refuse_the_new_file() {
        // What Kagen 0.4 read: every field but this one had a default, so nothing else could stop it.
        #[derive(Debug, Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Version04 {
            #[serde(default)]
            #[allow(dead_code)]
            schema_version: u32,
        }
        let written = serialize_budget(&KagenData::empty(), true).unwrap();
        assert!(serde_json::from_str::<Version04>(&written).is_err());
        assert!(serde_json::from_str::<Version04>(&version_1().to_string()).is_ok());
    }

    #[test]
    fn refuses_a_newer_budget_and_what_isnt_one() {
        let mut newer = serde_json::to_value(KagenData::empty()).unwrap();
        newer["schemaVersion"] = (SCHEMA_VERSION + 1).to_string().into();
        assert_eq!(parse_budget(&newer.to_string()).unwrap_err(), NEWER_VERSION);
        for other in [
            "{}",
            "[]",
            "null",
            "nonsense",
            r#"{"entries":[],"schemaVersion":true}"#,
        ] {
            assert!(parse_budget(other).is_err(), "{other}");
        }
    }

    #[test]
    fn two_devices_converting_on_their_own_agree() {
        let pc = parse_budget(&version_1().to_string()).unwrap();
        // The phone kept using the older version and changed the entry before it was updated.
        let mut phone_file = version_1();
        phone_file["entries"][0]["amountMinor"] = 10_000.into();
        phone_file["entries"][0]["updatedAt"] = 65.into();
        let phone = parse_budget(&phone_file.to_string()).unwrap();
        let merged = merge_data(&pc, &phone, 100);
        assert_eq!(merged.entries[0].amount_minor, 100_000);
        assert_eq!(merged, merge_data(&phone, &pc, 100));
    }
}
