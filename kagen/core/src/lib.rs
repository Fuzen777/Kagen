pub mod accounts;
pub mod date;
pub mod families;
pub mod merge;
pub mod model;
pub mod money;
pub mod oauth;
pub mod payments;
pub mod periods;
pub mod plans;
pub mod projections;
pub mod recent;
pub mod reminders;
pub mod savings;
pub mod setup;
pub mod storage;

pub use oauth::{
    OAuthCallbackResult, OAuthParseError, build_google_auth_url, derive_android_redirect_uri,
    parse_oauth_callback,
};

use serde::{Deserialize, Serialize};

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

#[cfg(test)]
mod integration_tests {
    use crate::date::LocalDate;
    use crate::merge::{build_import_data, build_reset_data, merge_data, next_timestamp};
    use crate::model::{
        Entry, EntryKind, EntrySchedule, KagenData, Template, Tombstone, TombstoneEntity,
    };
    use crate::payments::by_period::set_entry_override;
    use crate::periods::{
        EntryPatch, NudgePeriodMode, OverridePatch, StartDayScope, edit_entry_forward,
        expand_entry_occurrences, next_series_version, nudge_period_start_with_mode,
        period_for_date, shift_period, short_series_id, update_default_start_day,
        update_default_start_day_with_scope,
    };
    use crate::projections::{compute_insights, compute_period_summary, compute_radar};

    fn make_recurring(id: &str, name: &str, amount_minor: i64, date: &str, freq: u32) -> Entry {
        Entry {
            id: id.into(),
            series_id: format!("series-{id}"),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Recurring,
            name: name.into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "utilities".into(),
            amount_minor,
            date: date.into(),
            frequency_months: Some(freq),
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 100,
        }
    }

    #[test]
    fn edit_forward_preserves_history_for_rent_increase() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 5;
        data.entries
            .push(make_recurring("rent", "Rent", 85_000, "2026-01-06", 1));

        let feb = period_for_date("2026-02-10", &data).unwrap();
        let mar = shift_period(&feb.id, 1, &data).unwrap();

        let successor = edit_entry_forward(
            &mut data,
            "rent",
            &mar.id,
            EntryPatch {
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: Some(92_000),
                date: None,
                frequency_months: None,
                end_date: None,
                total_months: None,
                cancel_reminder: None,
                confirm_from: None,
                account_id: None,
                transfer_account_id: None,
            },
            "rent-2026-03".into(),
            500,
        )
        .unwrap();

        assert_eq!(successor.series_id, "series-rent");
        assert_eq!(successor.amount_minor, 92_000);
        assert_eq!(successor.date, "2026-03-06");

        let feb_summary = compute_period_summary(&data, &feb.id, "2026-03-10").unwrap();
        let mar_summary = compute_period_summary(&data, &mar.id, "2026-03-10").unwrap();
        assert_eq!(feb_summary.total_planned_expenses_minor, 85_000);
        assert_eq!(mar_summary.total_planned_expenses_minor, 92_000);
    }

    #[test]
    fn per_period_override_and_skip_do_not_mutate_neighbors() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        data.entries
            .push(make_recurring("water", "Water", 4_000, "2026-01-10", 1));

        set_entry_override(
            &mut data,
            "water",
            "2026-02-01",
            OverridePatch {
                skipped: Some(false),
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: Some(Some(6_500)),
                date: None,
                confirmed: None,
            },
            200,
        )
        .unwrap();

        set_entry_override(
            &mut data,
            "water",
            "2026-03-01",
            OverridePatch {
                skipped: Some(true),
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: None,
                date: None,
                confirmed: None,
            },
            250,
        )
        .unwrap();

        let jan = compute_period_summary(&data, "2026-01-01", "2026-03-15").unwrap();
        let feb = compute_period_summary(&data, "2026-02-01", "2026-03-15").unwrap();
        let mar = compute_period_summary(&data, "2026-03-01", "2026-03-15").unwrap();
        let apr = compute_period_summary(&data, "2026-04-01", "2026-03-15").unwrap();

        assert_eq!(jan.total_planned_expenses_minor, 4_000);
        assert_eq!(feb.total_planned_expenses_minor, 6_500);
        assert_eq!(mar.total_planned_expenses_minor, 0);
        assert_eq!(apr.total_planned_expenses_minor, 4_000);
    }

    #[test]
    fn payday_change_preserves_frozen_past_period() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 5;
        data.entries.push(Entry {
            id: "shop".into(),
            series_id: "shop".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Lidl".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "groceries".into(),
            amount_minor: 5_000,
            date: "2026-02-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 100,
        });

        update_default_start_day(&mut data, "2026-03-20", 15, 300).unwrap();

        let feb_p = period_for_date("2026-02-10", &data).unwrap();
        assert_eq!(feb_p.start, "2026-02-05");
        assert_eq!(feb_p.end, "2026-03-04");
        assert!(feb_p.stored);

        let future_p = period_for_date("2026-06-20", &data).unwrap();
        assert_eq!(future_p.start, "2026-06-15");
    }

    #[test]
    fn safe_to_spend_vs_as_of_today_and_radar() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 5;
        data.entries.push(Entry {
            id: "sal".into(),
            series_id: "sal".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Income,
            schedule: EntrySchedule::Recurring,
            name: "Salary".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "income".into(),
            amount_minor: 200_000,
            date: "2026-03-05".into(),
            frequency_months: Some(1),
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        data.entries
            .push(make_recurring("rail", "Rail Pass", 7_900, "2026-03-25", 1));
        data.entries.push(make_recurring(
            "ins",
            "Car Insurance",
            14_200,
            "2026-04-11",
            3,
        ));
        data.entries.push(Entry {
            id: "wash".into(),
            series_id: "wash".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Instalment,
            name: "Washing Machine".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "housing".into(),
            amount_minor: 9_500,
            date: "2026-01-19".into(),
            frequency_months: None,
            end_date: None,
            total_months: Some(4),
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });

        let summary = compute_period_summary(&data, "2026-03-05", "2026-03-10").unwrap();
        // Prior two Washing Machine payments (Jan 1/4, Feb 2/4) carry forward as -19_000.
        assert_eq!(summary.suggested_starting_balance_minor, -19_000);
        assert_eq!(summary.as_of_today_minor, 181_000);
        assert_eq!(summary.safe_to_spend_minor, 181_000 - 7_900 - 9_500);

        let radar = compute_radar(&data, "2026-03-05", "2026-03-10").unwrap();
        assert_eq!(radar.upcoming.len(), 2);
        assert_eq!(radar.renewals.len(), 1);
        assert_eq!(radar.renewals[0].name, "Car Insurance");
        assert_eq!(radar.ending_instalments.len(), 1);
        assert_eq!(radar.ending_instalments[0].instalment_index, Some(3));
        assert_eq!(
            radar.ending_instalments[0].final_period_id.as_deref(),
            Some("2026-04-05")
        );

        let insights = compute_insights(&data, "2026-03-10", 3).unwrap();
        assert_eq!(insights.points.len(), 3);
    }

    #[test]
    fn radar_instalments_report_true_final_period_and_skip_split_predecessors() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;

        // Ended earlier inside the current period (2026-03-01 .. 2026-03-31).
        data.entries.push(Entry {
            id: "ended-this".into(),
            series_id: "ended-this".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Instalment,
            name: "Laptop".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "other".into(),
            amount_minor: 5_000,
            date: "2026-01-03".into(),
            frequency_months: None,
            end_date: None,
            total_months: Some(3),
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });

        // Ends next period (2026-04-01 .. 2026-04-30).
        data.entries.push(Entry {
            id: "ended-next".into(),
            series_id: "ended-next".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Instalment,
            name: "Phone".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "other".into(),
            amount_minor: 4_000,
            date: "2026-02-15".into(),
            frequency_months: None,
            end_date: None,
            total_months: Some(3),
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });

        // Long 24-month ongoing instalment (must NOT truncate at 13 months).
        data.entries.push(Entry {
            id: "long-24".into(),
            series_id: "long-24".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Instalment,
            name: "Car Loan".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "transport".into(),
            amount_minor: 20_000,
            date: "2026-03-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: Some(24),
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });

        // Split instalment series: predecessor must be skipped, successor kept.
        data.entries.push(Entry {
            id: "split-1".into(),
            series_id: "split".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Instalment,
            name: "Couch".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "housing".into(),
            amount_minor: 10_000,
            date: "2026-01-12".into(),
            frequency_months: None,
            end_date: Some("2026-02-28".into()),
            total_months: Some(6),
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        data.entries.push(Entry {
            id: "split-2".into(),
            series_id: "split".into(),
            previous_entry_id: Some("split-1".into()),
            series_version: 2,
            instalment_offset: 2,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Instalment,
            name: "Couch".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "housing".into(),
            amount_minor: 10_500,
            date: "2026-03-12".into(),
            frequency_months: None,
            end_date: None,
            total_months: Some(4),
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 20,
        });

        let radar = compute_radar(&data, "2026-03-01", "2026-03-20").unwrap();
        let by_id = |id: &str| {
            radar
                .ending_instalments
                .iter()
                .find(|item| item.entry_id == id)
        };
        assert_eq!(radar.ending_instalments.len(), 4);
        assert!(by_id("split-1").is_none());
        assert_eq!(
            by_id("ended-this").and_then(|i| i.final_period_id.as_deref()),
            Some("2026-03-01")
        );
        assert_eq!(
            by_id("ended-next").and_then(|i| i.final_period_id.as_deref()),
            Some("2026-04-01")
        );
        assert_eq!(
            by_id("long-24").and_then(|i| i.final_period_id.as_deref()),
            Some("2028-02-01")
        );
        assert_eq!(
            by_id("split-2").and_then(|i| i.final_period_id.as_deref()),
            Some("2026-06-01")
        );
    }

    #[test]
    fn merge_keeps_old_live_entries_and_honors_newer_tombstone() {
        let mut local = KagenData::empty();
        local
            .entries
            .push(make_recurring("old", "Old Bill", 1_000, "2024-01-01", 1));
        local
            .entries
            .push(make_recurring("del", "Deleted", 2_000, "2026-03-01", 1));

        let mut remote = KagenData::empty();
        remote.tombstones.push(Tombstone {
            id: "del".into(),
            entity: TombstoneEntity::Entry,
            deleted_at: 999,
        });
        remote.settings.currency = "USD".into();
        remote.settings_timestamps.insert("currency".into(), 500);

        let merged_ab = merge_data(&local, &remote, 1_000);
        let merged_ba = merge_data(&remote, &local, 1_000);

        assert_eq!(merged_ab.entries.len(), 1);
        assert_eq!(merged_ab.entries[0].id, "old");
        assert_eq!(merged_ab.settings.currency, "USD");
        assert_eq!(merged_ab, merged_ba);
    }

    #[test]
    fn entry_patch_distinguishes_omitted_null_and_value_end_date() {
        let omitted: EntryPatch = serde_json::from_str(r#"{"name":"Rent"}"#).unwrap();
        assert_eq!(omitted.end_date, None);

        let cleared: EntryPatch = serde_json::from_str(r#"{"endDate":null}"#).unwrap();
        assert_eq!(cleared.end_date, Some(None));

        let set: EntryPatch = serde_json::from_str(r#"{"endDate":"2026-12-31"}"#).unwrap();
        assert_eq!(set.end_date, Some(Some("2026-12-31".to_string())));
    }

    #[test]
    fn edit_forward_on_instalment_keeps_only_remaining_count() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        data.entries.push(Entry {
            id: "wash".into(),
            series_id: "series-wash".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Instalment,
            name: "Washing Machine".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "housing".into(),
            amount_minor: 9_500,
            date: "2026-01-15".into(),
            frequency_months: None,
            end_date: None,
            total_months: Some(4),
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 100,
        });

        let successor = edit_entry_forward(
            &mut data,
            "wash",
            "2026-03-01",
            EntryPatch {
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: Some(10_000),
                date: None,
                frequency_months: None,
                end_date: None,
                total_months: Some(4),
                cancel_reminder: None,
                confirm_from: None,
                account_id: None,
                transfer_account_id: None,
            },
            "wash-2026-03".into(),
            500,
        )
        .unwrap();

        assert_eq!(successor.total_months, Some(2));
        let jan = compute_period_summary(&data, "2026-01-01", "2026-03-10").unwrap();
        let feb = compute_period_summary(&data, "2026-02-01", "2026-03-10").unwrap();
        let mar = compute_period_summary(&data, "2026-03-01", "2026-03-10").unwrap();
        let apr = compute_period_summary(&data, "2026-04-01", "2026-03-10").unwrap();
        let may = compute_period_summary(&data, "2026-05-01", "2026-03-10").unwrap();

        assert_eq!(jan.total_planned_expenses_minor, 9_500);
        assert_eq!(feb.total_planned_expenses_minor, 9_500);
        assert_eq!(mar.total_planned_expenses_minor, 10_000);
        assert_eq!(apr.total_planned_expenses_minor, 10_000);
        assert_eq!(may.total_planned_expenses_minor, 0);
        assert_eq!(successor.instalment_offset, 2);
        assert_eq!(successor.previous_entry_id.as_deref(), Some("wash"));
        assert_eq!(successor.series_version, 2);
        assert_eq!(mar.entries[0].instalment_index, Some(3));
        assert_eq!(mar.entries[0].total_months, Some(4));
        assert_eq!(apr.entries[0].instalment_index, Some(4));
        assert_eq!(apr.entries[0].total_months, Some(4));
    }

    #[test]
    fn edit_forward_generates_shared_prefix_versions_and_avoids_tombstone_collisions() {
        let base = short_series_id("A8F2C10E-9999-4444-8888-000000000000");
        assert_eq!(base, "a8f2c10e");

        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        data.entries.push(Entry {
            id: format!("{base}-1"),
            series_id: base.clone(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Recurring,
            name: "Rent".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "housing".into(),
            amount_minor: 85_000,
            date: "2026-01-05".into(),
            frequency_months: Some(1),
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 100,
        });

        let v2 = edit_entry_forward(
            &mut data,
            "a8f2c10e-1",
            "2026-02-01",
            EntryPatch {
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: Some(89_000),
                date: None,
                frequency_months: None,
                end_date: None,
                total_months: None,
                cancel_reminder: None,
                confirm_from: None,
                account_id: None,
                transfer_account_id: None,
            },
            String::new(),
            200,
        )
        .unwrap();
        assert_eq!(v2.id, "a8f2c10e-2");
        assert_eq!(v2.previous_entry_id.as_deref(), Some("a8f2c10e-1"));
        assert_eq!(v2.series_version, 2);

        // Remove v2 with a tombstone and verify next split becomes -3 (no collision).
        data.entries.retain(|e| e.id != "a8f2c10e-2");
        data.tombstones.push(Tombstone {
            id: "a8f2c10e-2".into(),
            entity: TombstoneEntity::Entry,
            deleted_at: 250,
        });
        assert_eq!(
            next_series_version(&data, &base),
            (3, "a8f2c10e-3".to_string())
        );

        let v3 = edit_entry_forward(
            &mut data,
            "a8f2c10e-1",
            "2026-03-01",
            EntryPatch {
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: Some(92_000),
                date: None,
                frequency_months: None,
                end_date: None,
                total_months: None,
                cancel_reminder: None,
                confirm_from: None,
                account_id: None,
                transfer_account_id: None,
            },
            String::new(),
            300,
        )
        .unwrap();
        assert_eq!(v3.id, "a8f2c10e-3");
        assert_eq!(v3.series_version, 3);
        assert_eq!(v3.previous_entry_id.as_deref(), Some("a8f2c10e-1"));
    }

    #[test]
    fn legacy_entry_json_defaults_series_link_fields() {
        let legacy = r#"{
            "id": "legacy-id",
            "seriesId": "legacy-series",
            "kind": "expense",
            "schedule": "recurring",
            "name": "Internet",
            "categoryId": "utilities",
            "amountMinor": 3500,
            "date": "2026-01-10",
            "frequencyMonths": 1,
            "endDate": null,
            "totalMonths": null,
            "updatedAt": 100
        }"#;
        let parsed: Entry = serde_json::from_str(legacy).unwrap();
        assert_eq!(parsed.previous_entry_id, None);
        assert_eq!(parsed.series_version, 1);
        assert_eq!(parsed.instalment_offset, 0);
    }

    #[test]
    fn monotonic_timestamp_beats_ahead_remote_clock() {
        let mut local = KagenData::empty();
        // Simulate having previously pulled a remote entry whose clock is 100s ahead.
        let mut remote_entry = make_recurring("rent-1", "Rent", 85_000, "2026-01-05", 1);
        remote_entry.updated_at = 2_000_000;
        local.entries.push(remote_entry.clone());

        let mut remote = KagenData::empty();
        remote.entries.push(remote_entry);

        // Local wall clock is behind the remote device (1_900_000 < 2_000_000).
        let edit_ts = next_timestamp(&local, 1_900_000);
        assert_eq!(edit_ts, 2_000_001);
        local.entries[0].amount_minor = 90_000;
        local.entries[0].updated_at = edit_ts;

        let merged = merge_data(&local, &remote, 1_900_000);
        assert_eq!(merged.entries[0].amount_minor, 90_000);
        assert_eq!(merged.entries[0].updated_at, 2_000_001);
    }

    #[test]
    fn reset_data_propagates_tombstones_across_sync() {
        let mut old = KagenData::empty();
        old.settings.currency = "USD".into();
        old.settings_timestamps.insert("currency".into(), 500);
        old.entries
            .push(make_recurring("rent-1", "Rent", 85_000, "2026-01-05", 1));
        old.templates.push(Template {
            id: "tpl-1".into(),
            label: None,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Coffee".into(),
            subtitle: None,
            category_id: "dining".into(),
            amount_minor: Some(450),
            frequency_months: None,
            total_months: None,
            start_paused: false,
            require_confirmation: false,
            account_id: None,
            transfer_account_id: None,
            updated_at: 400,
        });

        let reset = build_reset_data(&old, 100);
        let merged = merge_data(&reset, &old, 600);
        assert!(merged.entries.is_empty());
        assert!(merged.templates.is_empty());
        assert_eq!(merged.settings.currency, "EUR");
    }

    #[test]
    fn import_backup_supersedes_newer_remote_state() {
        let mut current = KagenData::empty();
        let mut newer = make_recurring("new-1", "New Sub", 1_500, "2026-03-01", 1);
        newer.updated_at = 9_000;
        current.entries.push(newer);
        current.settings.currency = "GBP".into();
        current.settings_timestamps.insert("currency".into(), 9_000);

        let mut older_backup = KagenData::empty();
        let mut kept = make_recurring("old-1", "Rent", 80_000, "2026-01-05", 1);
        kept.updated_at = 100;
        older_backup.entries.push(kept);
        older_backup.settings.currency = "EUR".into();
        older_backup
            .settings_timestamps
            .insert("currency".into(), 100);

        let imported = build_import_data(&current, older_backup, 500);
        let merged = merge_data(&imported, &current, 9_500);
        assert_eq!(merged.entries.len(), 1);
        assert_eq!(merged.entries[0].id, "old-1");
        assert_eq!(merged.settings.currency, "EUR");
    }

    #[test]
    fn mid_sync_local_edit_survives_fresh_reread_merge() {
        let mut remote = KagenData::empty();
        let mut remote_a = make_recurring("a-1", "Rent", 90_000, "2026-01-05", 1);
        remote_a.updated_at = 500;
        let mut remote_b = make_recurring("b-1", "Phone", 2_500, "2026-01-12", 1);
        remote_b.updated_at = 600;
        remote.entries.push(remote_a);
        remote.entries.push(remote_b);

        // Local user edited Rent while Drive download was in flight.
        let mut fresh_local = KagenData::empty();
        let mut local_a = make_recurring("a-1", "Rent", 95_000, "2026-01-05", 1);
        local_a.updated_at = 700;
        fresh_local.entries.push(local_a);

        let merged = merge_data(&fresh_local, &remote, 700);
        let rent = merged.entries.iter().find(|e| e.id == "a-1").unwrap();
        let phone = merged.entries.iter().find(|e| e.id == "b-1").unwrap();
        assert_eq!(rent.amount_minor, 95_000);
        assert_eq!(phone.amount_minor, 2_500);
    }

    #[test]
    fn converting_one_time_entry_in_place_expands_occurrences() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        let base = Entry {
            id: "abcd1234-1".into(),
            series_id: "abcd1234".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Gym".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "health".into(),
            amount_minor: 3_500,
            date: "2026-01-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 100,
        };

        let horizon = LocalDate::parse("2026-06-30").unwrap();
        assert_eq!(expand_entry_occurrences(&base, &data, horizon).len(), 1);

        let mut as_recurring = base.clone();
        as_recurring.schedule = EntrySchedule::Recurring;
        as_recurring.frequency_months = Some(1);
        let rec_occ = expand_entry_occurrences(&as_recurring, &data, horizon);
        assert_eq!(rec_occ.len(), 6);
        assert_eq!(rec_occ[0].entry.id, "abcd1234-1");
        assert_eq!(rec_occ[0].entry.series_id, "abcd1234");
        assert_eq!(rec_occ[0].date, "2026-01-10");
        assert_eq!(rec_occ[5].date, "2026-06-10");

        let mut as_instalment = base;
        as_instalment.schedule = EntrySchedule::Instalment;
        as_instalment.total_months = Some(4);
        let inst_occ = expand_entry_occurrences(&as_instalment, &data, horizon);
        assert_eq!(inst_occ.len(), 4);
        assert_eq!(inst_occ[0].instalment_index, Some(1));
        assert_eq!(inst_occ[3].instalment_index, Some(4));
        assert_eq!(inst_occ[3].date, "2026-04-10");
    }

    #[test]
    fn whole_units_only_defaults_false_and_merges_lww() {
        let legacy_json = r#"{
            "defaultStartDay": 1,
            "currency": "EUR",
            "allowedOverdraftMinor": 0,
            "renewalsCount": 6,
            "renewalsMinFrequency": 2
        }"#;
        let parsed: crate::model::Settings = serde_json::from_str(legacy_json).unwrap();
        assert!(!parsed.whole_units_only);

        let mut local = KagenData::empty();
        local.settings.whole_units_only = false;
        local
            .settings_timestamps
            .insert("wholeUnitsOnly".into(), 100);

        let mut remote = KagenData::empty();
        remote.settings.whole_units_only = true;
        remote
            .settings_timestamps
            .insert("wholeUnitsOnly".into(), 200);

        let merged = merge_data(&local, &remote, 300);
        assert!(merged.settings.whole_units_only);
        assert_eq!(merged.settings_timestamps.get("wholeUnitsOnly"), Some(&200));
    }

    #[test]
    fn category_color_defaults_clearing_and_summary_propagation() {
        let legacy_cat = r#"{
            "id": "groceries",
            "name": "Groceries",
            "icon": "shopping-cart",
            "sortOrder": 4,
            "archived": false,
            "updatedAt": 100
        }"#;
        let parsed: crate::model::Category = serde_json::from_str(legacy_cat).unwrap();
        assert_eq!(parsed.color, None);
        assert_eq!(
            (parsed.family_id.clone(), parsed.default_type),
            (None, None)
        );
        let typed = crate::model::Category {
            default_type: Some(crate::model::CategoryType::Income),
            ..parsed
        };
        let stored = serde_json::to_string(&typed).unwrap();
        assert!(stored.contains(r#""defaultType":"income""#));
        assert_eq!(
            serde_json::from_str::<crate::model::Category>(&stored).unwrap(),
            typed
        );

        let mut local = KagenData::empty();
        if let Some(cat) = local.categories.iter_mut().find(|c| c.id == "groceries") {
            cat.color = Some(String::new());
            cat.updated_at = 500;
        }
        let remote = KagenData::empty();
        let merged = merge_data(&local, &remote, 600);
        let merged_cat = merged
            .categories
            .iter()
            .find(|c| c.id == "groceries")
            .unwrap();
        assert_eq!(merged_cat.color.as_deref(), Some(""));

        let mut summary_data = merged;
        summary_data.entries.push(Entry {
            id: "shop-1".into(),
            series_id: "shop".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Lidl".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "groceries".into(),
            amount_minor: 4_500,
            date: "2026-03-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 700,
        });
        summary_data.entries.push(Entry {
            id: "rent-1".into(),
            series_id: "rent".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Rent".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "housing".into(),
            amount_minor: 80_000,
            date: "2026-03-05".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 700,
        });

        let summary = compute_period_summary(&summary_data, "2026-03-01", "2026-03-15").unwrap();
        let housing = summary
            .categories
            .iter()
            .find(|c| c.category_id == "housing")
            .unwrap();
        let groceries = summary
            .categories
            .iter()
            .find(|c| c.category_id == "groceries")
            .unwrap();
        assert_eq!(
            (housing.name.as_str(), housing.icon.as_str()),
            ("Housing", "home")
        );
        assert_eq!(groceries.name, "Groceries");
    }

    #[test]
    fn manual_starting_balance_adjustment_excluded_from_totals_and_insights() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        data.entries.push(Entry {
            id: "jan-inc".into(),
            series_id: "jan-inc".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Income,
            schedule: EntrySchedule::OneTime,
            name: "Pay".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "income".into(),
            amount_minor: 50_000,
            date: "2026-01-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 100,
        });
        data.entries.push(Entry {
            id: "feb-exp".into(),
            series_id: "feb-exp".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Groceries".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "groceries".into(),
            amount_minor: 10_000,
            date: "2026-02-06".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 110,
        });

        // Manually override Feb starting balance from carried-over €500 to €800 (+€300 adjustment).
        let rec = crate::periods::ensure_period_record(&mut data, "2026-02-01", 200).unwrap();
        rec.starting_balance_minor = Some(80_000);
        rec.starting_balance_confirmed = true;

        let feb = compute_period_summary(&data, "2026-02-01", "2026-02-15").unwrap();
        assert_eq!(feb.suggested_starting_balance_minor, 50_000);
        assert_eq!(feb.starting_balance_minor, 80_000);
        assert_eq!(feb.starting_balance_adjustment_minor, 30_000);
        assert!(feb.starting_balance_overridden);
        assert_eq!(feb.first_entry_day_index, Some(5));
        assert_eq!(feb.total_income_minor, 0);
        assert_eq!(feb.total_planned_expenses_minor, 10_000);
        assert_eq!(feb.safe_to_spend_minor, 70_000);

        let insights = compute_insights(&data, "2026-02-15", 2).unwrap();
        assert_eq!(insights.total_income_minor, 50_000);
        assert_eq!(insights.total_expense_minor, 10_000);

        // Clearing override returns to carried-over €500 with zero adjustment.
        let rec_clear = crate::periods::ensure_period_record(&mut data, "2026-02-01", 300).unwrap();
        rec_clear.starting_balance_minor = None;
        let feb_auto = compute_period_summary(&data, "2026-02-01", "2026-02-15").unwrap();
        assert!(!feb_auto.starting_balance_overridden);
        assert_eq!(feb_auto.starting_balance_adjustment_minor, 0);
        assert_eq!(feb_auto.starting_balance_minor, 50_000);
    }

    #[test]
    fn start_day_current_and_future_repairs_stuck_period_and_spans_next_month() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 5;
        // Simulate a stuck period left at Dec 5 – Dec 31 by the old bug, with a manual override.
        data.periods.push(crate::model::PeriodRecord {
            id: "2026-12-05".into(),
            start: "2026-12-05".into(),
            end: "2026-12-31".into(),
            starting_balance_minor: Some(75_000),
            starting_balance_confirmed: true,
            other_balances: Default::default(),
            updated_at: 100,
        });

        // Re-applying the SAME day (5) must still repair the stuck record to Dec 5 – Jan 4.
        update_default_start_day_with_scope(
            &mut data,
            "2026-12-20",
            5,
            StartDayScope::CurrentAndFuture,
            200,
        )
        .unwrap();

        let cur = period_for_date("2026-12-20", &data).unwrap();
        assert_eq!(cur.start, "2026-12-05");
        assert_eq!(cur.end, "2027-01-04");
        let rec = data.periods.iter().find(|p| p.id == "2026-12-05").unwrap();
        assert_eq!(rec.starting_balance_minor, Some(75_000));
        assert!(rec.starting_balance_confirmed);

        // Changing day 1 -> 5 with no pre-entry keeps current period cleanly Dec 5 – Jan 4.
        let mut fresh = KagenData::empty();
        fresh.settings.default_start_day = 1;
        fresh.periods.push(crate::model::PeriodRecord {
            id: "2026-12-01".into(),
            start: "2026-12-01".into(),
            end: "2026-12-31".into(),
            starting_balance_minor: Some(40_000),
            starting_balance_confirmed: true,
            other_balances: Default::default(),
            updated_at: 100,
        });
        update_default_start_day_with_scope(
            &mut fresh,
            "2026-12-20",
            5,
            StartDayScope::CurrentAndFuture,
            300,
        )
        .unwrap();
        let cur2 = period_for_date("2026-12-20", &fresh).unwrap();
        assert_eq!(cur2.start, "2026-12-05");
        assert_eq!(cur2.end, "2027-01-04");
        let migrated = fresh.periods.iter().find(|p| p.id == "2026-12-05").unwrap();
        assert_eq!(migrated.starting_balance_minor, Some(40_000));
        assert!(
            fresh
                .tombstones
                .iter()
                .any(|t| t.entity == TombstoneEntity::Period && t.id == "2026-12-01")
        );
    }

    #[test]
    fn start_day_all_periods_retcons_past_and_migrates_overrides() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        data.periods.push(crate::model::PeriodRecord {
            id: "2026-11-01".into(),
            start: "2026-11-01".into(),
            end: "2026-11-30".into(),
            starting_balance_minor: Some(120_000),
            starting_balance_confirmed: true,
            other_balances: Default::default(),
            updated_at: 100,
        });

        update_default_start_day_with_scope(
            &mut data,
            "2026-12-20",
            5,
            StartDayScope::AllPeriods,
            250,
        )
        .unwrap();

        let nov = period_for_date("2026-11-20", &data).unwrap();
        assert_eq!(nov.start, "2026-11-05");
        assert_eq!(nov.end, "2026-12-04");
        let migrated = data.periods.iter().find(|p| p.id == "2026-11-05").unwrap();
        assert_eq!(migrated.starting_balance_minor, Some(120_000));
        assert!(
            data.tombstones
                .iter()
                .any(|t| t.entity == TombstoneEntity::Period && t.id == "2026-11-01")
        );
    }

    #[test]
    fn start_day_next_period_onward_freezes_current_period() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;

        update_default_start_day_with_scope(
            &mut data,
            "2026-12-20",
            5,
            StartDayScope::NextPeriodOnward,
            250,
        )
        .unwrap();

        let cur = period_for_date("2026-12-20", &data).unwrap();
        assert_eq!(cur.start, "2026-12-01");
        assert_eq!(cur.end, "2026-12-31");
        assert!(cur.stored);

        let after_next = period_for_date("2027-01-10", &data).unwrap();
        assert_eq!(after_next.start, "2027-01-05");
        assert_eq!(after_next.end, "2027-02-04");
    }

    #[test]
    fn nudge_period_start_modes_shift_full_vs_one_off() {
        let mut shift_data = KagenData::empty();
        shift_data.settings.default_start_day = 1;
        let shifted = nudge_period_start_with_mode(
            &mut shift_data,
            "2026-12-01",
            "2026-12-05",
            NudgePeriodMode::ShiftFullPeriod,
            200,
        )
        .unwrap();
        assert_eq!(shifted.start, "2026-12-05");
        assert_eq!(shifted.end, "2027-01-04");
        let prev = period_for_date("2026-11-20", &shift_data).unwrap();
        assert_eq!(prev.end, "2026-12-04");

        let mut one_off_data = KagenData::empty();
        one_off_data.settings.default_start_day = 1;
        let one_off = nudge_period_start_with_mode(
            &mut one_off_data,
            "2026-12-01",
            "2026-12-05",
            NudgePeriodMode::OneOffStartOnly,
            200,
        )
        .unwrap();
        assert_eq!(one_off.start, "2026-12-05");
        assert_eq!(one_off.end, "2026-12-31");
        let prev_one_off = period_for_date("2026-11-20", &one_off_data).unwrap();
        assert_eq!(prev_one_off.end, "2026-12-04");
    }

    #[test]
    fn template_schedule_defaults_roundtrip_and_merge() {
        let mut local = KagenData::empty();
        local.templates.push(Template {
            id: "tpl-inst-6".into(),
            label: None,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Instalment,
            name: "Laptop Split".into(),
            subtitle: None,
            category_id: "other".into(),
            amount_minor: Some(20_000),
            frequency_months: None,
            total_months: Some(6),
            start_paused: false,
            require_confirmation: false,
            account_id: None,
            transfer_account_id: None,
            updated_at: 200,
        });
        local.templates.push(Template {
            id: "tpl-inst-none".into(),
            label: None,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Instalment,
            name: "PayPal Split".into(),
            subtitle: None,
            category_id: "other".into(),
            amount_minor: Some(5_000),
            frequency_months: None,
            total_months: None,
            start_paused: false,
            require_confirmation: false,
            account_id: None,
            transfer_account_id: None,
            updated_at: 200,
        });
        local.templates.push(Template {
            id: "tpl-rec-3".into(),
            label: None,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Recurring,
            name: "Car Insurance".into(),
            subtitle: None,
            category_id: "transport".into(),
            amount_minor: Some(14_200),
            frequency_months: Some(3),
            total_months: None,
            start_paused: false,
            require_confirmation: false,
            account_id: None,
            transfer_account_id: None,
            updated_at: 200,
        });

        let json = serde_json::to_string(&local).unwrap();
        let parsed: KagenData = serde_json::from_str(&json).unwrap();
        let remote = KagenData::empty();
        let merged = merge_data(&parsed, &remote, 300);

        let inst_6 = merged
            .templates
            .iter()
            .find(|t| t.id == "tpl-inst-6")
            .unwrap();
        assert_eq!(inst_6.total_months, Some(6));
        let inst_none = merged
            .templates
            .iter()
            .find(|t| t.id == "tpl-inst-none")
            .unwrap();
        assert_eq!(inst_none.total_months, None);
        let rec_3 = merged
            .templates
            .iter()
            .find(|t| t.id == "tpl-rec-3")
            .unwrap();
        assert_eq!(rec_3.frequency_months, Some(3));
    }

    #[test]
    fn subtitle_persists_across_edit_forward_override_and_series_details() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        let mut sub = make_recurring("g1-1", "Google One", 2_000, "2026-01-06", 1);
        sub.series_id = "g1".into();
        sub.subtitle = Some("Pro".into());
        data.entries.push(sub);

        let v2 = edit_entry_forward(
            &mut data,
            "g1-1",
            "2026-02-01",
            EntryPatch {
                name: None,
                subtitle: Some(Some("Ultra".into())),
                category_id: None,
                amount_minor: Some(10_000),
                date: None,
                frequency_months: None,
                end_date: None,
                total_months: None,
                cancel_reminder: None,
                confirm_from: None,
                account_id: None,
                transfer_account_id: None,
            },
            String::new(),
            200,
        )
        .unwrap();
        assert_eq!(v2.subtitle.as_deref(), Some("Ultra"));

        let jan = compute_period_summary(&data, "2026-01-01", "2026-03-10").unwrap();
        let feb = compute_period_summary(&data, "2026-02-01", "2026-03-10").unwrap();
        assert_eq!(jan.entries[0].subtitle.as_deref(), Some("Pro"));
        assert_eq!(feb.entries[0].subtitle.as_deref(), Some("Ultra"));

        // Per-period override replaces subtitle for March and clears it for April.
        set_entry_override(
            &mut data,
            &v2.id,
            "2026-03-01",
            OverridePatch {
                skipped: None,
                name: None,
                subtitle: Some(Some("Prorata".into())),
                category_id: None,
                amount_minor: Some(Some(1_000)),
                date: None,
                confirmed: None,
            },
            300,
        )
        .unwrap();
        set_entry_override(
            &mut data,
            &v2.id,
            "2026-04-01",
            OverridePatch {
                skipped: None,
                name: None,
                subtitle: Some(None),
                category_id: None,
                amount_minor: None,
                date: None,
                confirmed: None,
            },
            350,
        )
        .unwrap();

        let mar = compute_period_summary(&data, "2026-03-01", "2026-05-10").unwrap();
        let apr = compute_period_summary(&data, "2026-04-01", "2026-05-10").unwrap();
        let may = compute_period_summary(&data, "2026-05-01", "2026-05-10").unwrap();
        assert_eq!(mar.entries[0].subtitle.as_deref(), Some("Prorata"));
        assert_eq!(apr.entries[0].subtitle, None);
        assert_eq!(may.entries[0].subtitle.as_deref(), Some("Ultra"));

        // Details Only renames Title across versions without wiping per-version subtitles.
        crate::periods::edit_series_details(&mut data, "g1", Some("Google AI".into()), None, 400);
        let jan2 = compute_period_summary(&data, "2026-01-01", "2026-05-10").unwrap();
        let feb2 = compute_period_summary(&data, "2026-02-01", "2026-05-10").unwrap();
        assert_eq!(jan2.entries[0].name, "Google AI");
        assert_eq!(jan2.entries[0].subtitle.as_deref(), Some("Pro"));
        assert_eq!(feb2.entries[0].name, "Google AI");
        assert_eq!(feb2.entries[0].subtitle.as_deref(), Some("Ultra"));
    }

    #[test]
    fn template_empty_fields_and_legacy_amount_roundtrip() {
        let legacy_json = r#"{
            "id": "legacy-tpl",
            "kind": "expense",
            "schedule": "one_time",
            "name": "Lidl",
            "categoryId": "groceries",
            "amountMinor": 4500,
            "frequencyMonths": null,
            "totalMonths": null,
            "updatedAt": 100
        }"#;
        let legacy: Template = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(legacy.label, None);
        assert_eq!(legacy.amount_minor, Some(4500));

        let blank_json = r#"{
            "id": "blank-tpl",
            "label": "PayPal 4x",
            "kind": "expense",
            "schedule": "instalment",
            "amountMinor": null,
            "frequencyMonths": null,
            "totalMonths": 4,
            "updatedAt": 200
        }"#;
        let blank: Template = serde_json::from_str(blank_json).unwrap();
        assert_eq!(blank.label.as_deref(), Some("PayPal 4x"));
        assert_eq!(blank.name, "");
        assert_eq!(blank.category_id, "");
        assert_eq!(blank.amount_minor, None);
        assert_eq!(blank.total_months, Some(4));

        let zero_json = r#"{
            "id": "zero-tpl",
            "kind": "expense",
            "schedule": "one_time",
            "name": "Zero",
            "categoryId": "other",
            "amountMinor": 0,
            "frequencyMonths": null,
            "totalMonths": null,
            "updatedAt": 300
        }"#;
        let zero: Template = serde_json::from_str(zero_json).unwrap();
        assert_eq!(zero.amount_minor, None);
    }

    #[test]
    fn cancel_reminder_relative_and_custom_date_computation_and_due_state() {
        let mut data = KagenData::empty();
        let mut rel = make_recurring("sub-rel", "Google One", 10_000, "2026-12-18", 1);
        rel.subtitle = Some("Ultra".into());
        rel.cancel_reminder = Some(crate::model::CancelReminder {
            target_renewal_date: Some("2027-03-18".into()),
            lead_days: Some(5),
            remind_on_date: None,
            snoozed_until: None,
            note: Some("Downgrade to Pro".into()),
        });
        data.entries.push(rel);

        let mut custom = make_recurring("sub-custom", "Adobe CC", 6_749, "2026-12-10", 1);
        custom.cancel_reminder = Some(crate::model::CancelReminder {
            target_renewal_date: None,
            lead_days: None,
            remind_on_date: Some("2027-03-10".into()),
            snoozed_until: None,
            note: None,
        });
        data.entries.push(custom);

        let reminders = crate::reminders::compute_reminders(&data, "2027-03-12").unwrap();
        assert_eq!(reminders.len(), 2);
        // Custom reminder (2027-03-10) is due first.
        assert_eq!(reminders[0].entry_id, "sub-custom");
        assert!(reminders[0].is_due);
        assert_eq!(reminders[0].renewal_date, "2027-03-10");
        // Relative reminder (2027-03-13) is not due yet.
        assert_eq!(reminders[1].entry_id, "sub-rel");
        assert!(!reminders[1].is_due);
        assert_eq!(reminders[1].scheduled_remind_date, "2027-03-13");
        assert_eq!(reminders[1].days_until_renewal, 6);
        assert_eq!(reminders[1].days_until_remind, 1);

        let radar = compute_radar(&data, "2027-03-01", "2027-03-12").unwrap();
        assert_eq!(radar.reminders.len(), 2);
        let summary = compute_period_summary(&data, "2027-03-01", "2027-03-12").unwrap();
        let adobe_occ = summary
            .entries
            .iter()
            .find(|e| e.entry_id == "sub-custom")
            .unwrap();
        assert!(adobe_occ.has_cancel_reminder);
        assert!(adobe_occ.cancel_reminder_due);
    }

    #[test]
    fn cancel_reminder_mark_cancelled_sets_end_date_and_preserves_history() {
        let mut data = KagenData::empty();
        let mut sub = make_recurring("netflix", "Netflix", 1_599, "2027-01-15", 1);
        sub.cancel_reminder = Some(crate::model::CancelReminder {
            target_renewal_date: Some("2027-03-15".into()),
            lead_days: Some(3),
            remind_on_date: None,
            snoozed_until: None,
            note: None,
        });
        data.entries.push(sub);

        let updated =
            crate::reminders::mark_subscription_cancelled(&mut data, "netflix", "2027-03-15", 500)
                .unwrap();
        assert_eq!(updated.end_date.as_deref(), Some("2027-03-14"));
        assert_eq!(updated.cancel_reminder, None);

        let feb = compute_period_summary(&data, "2027-02-01", "2027-03-12").unwrap();
        let mar = compute_period_summary(&data, "2027-03-01", "2027-03-12").unwrap();
        assert_eq!(feb.total_planned_expenses_minor, 1_599);
        assert_eq!(mar.total_planned_expenses_minor, 0);
        assert!(
            crate::reminders::compute_reminders(&data, "2027-03-12")
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn cancel_reminder_snooze_days_and_next_renewal_and_dismiss() {
        let mut data = KagenData::empty();
        let mut sub = make_recurring("gym", "Gym", 3_000, "2027-01-18", 1);
        sub.cancel_reminder = Some(crate::model::CancelReminder {
            target_renewal_date: Some("2027-03-18".into()),
            lead_days: Some(5),
            remind_on_date: None,
            snoozed_until: None,
            note: None,
        });
        data.entries.push(sub);

        crate::reminders::snooze_cancel_reminder(
            &mut data,
            "gym",
            crate::reminders::SnoozeMode::Days { days: 2 },
            "2027-03-15",
            200,
        )
        .unwrap();
        let snoozed = crate::reminders::compute_reminders(&data, "2027-03-15").unwrap();
        assert!(!snoozed[0].is_due);
        assert_eq!(snoozed[0].effective_remind_date, "2027-03-17");

        crate::reminders::snooze_cancel_reminder(
            &mut data,
            "gym",
            crate::reminders::SnoozeMode::NextRenewal,
            "2027-03-15",
            300,
        )
        .unwrap();
        let next_ren = crate::reminders::compute_reminders(&data, "2027-03-15").unwrap();
        assert_eq!(next_ren[0].renewal_date, "2027-04-18");
        assert_eq!(next_ren[0].effective_remind_date, "2027-04-13");
        assert!(!next_ren[0].is_due);

        crate::reminders::dismiss_cancel_reminder(&mut data, "gym", 400).unwrap();
        assert!(
            crate::reminders::compute_reminders(&data, "2027-04-15")
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn cancel_reminder_carries_forward_on_edit_forward_only_when_after_split() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        let mut sub = make_recurring("cloud-1", "Cloud", 2_000, "2027-01-10", 1);
        sub.series_id = "cloud".into();
        sub.cancel_reminder = Some(crate::model::CancelReminder {
            target_renewal_date: Some("2027-04-10".into()),
            lead_days: Some(3),
            remind_on_date: None,
            snoozed_until: None,
            note: Some("Check promo".into()),
        });
        data.entries.push(sub);

        let v2 = edit_entry_forward(
            &mut data,
            "cloud-1",
            "2027-03-01",
            EntryPatch {
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: Some(3_000),
                date: None,
                frequency_months: None,
                end_date: None,
                total_months: None,
                cancel_reminder: None,
                confirm_from: None,
                account_id: None,
                transfer_account_id: None,
            },
            String::new(),
            500,
        )
        .unwrap();
        assert!(
            data.entries
                .iter()
                .find(|e| e.id == "cloud-1")
                .unwrap()
                .cancel_reminder
                .is_none()
        );
        assert_eq!(
            v2.cancel_reminder
                .as_ref()
                .and_then(|r| r.target_renewal_date.as_deref()),
            Some("2027-04-10")
        );

        // Splitting at May (after April reminder) leaves the April reminder on v2.
        let v3 = edit_entry_forward(
            &mut data,
            &v2.id,
            "2027-05-01",
            EntryPatch {
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: Some(3_500),
                date: None,
                frequency_months: None,
                end_date: None,
                total_months: None,
                cancel_reminder: None,
                confirm_from: None,
                account_id: None,
                transfer_account_id: None,
            },
            String::new(),
            600,
        )
        .unwrap();
        assert!(
            data.entries
                .iter()
                .find(|e| e.id == v2.id)
                .unwrap()
                .cancel_reminder
                .is_some()
        );
        assert!(v3.cancel_reminder.is_none());
    }

    #[test]
    fn cancel_reminder_legacy_json_defaults_none_and_merges_lww() {
        let legacy = r#"{
            "id": "legacy-rem",
            "seriesId": "legacy-rem",
            "kind": "expense",
            "schedule": "recurring",
            "name": "Music",
            "categoryId": "subscriptions",
            "amountMinor": 1099,
            "date": "2027-01-01",
            "frequencyMonths": 1,
            "endDate": null,
            "totalMonths": null,
            "updatedAt": 100
        }"#;
        let parsed: Entry = serde_json::from_str(legacy).unwrap();
        assert_eq!(parsed.cancel_reminder, None);

        let mut local = KagenData::empty();
        local.entries.push(parsed.clone());
        let mut remote = KagenData::empty();
        let mut updated = parsed;
        updated.cancel_reminder = Some(crate::model::CancelReminder {
            target_renewal_date: Some("2027-03-01".into()),
            lead_days: Some(7),
            remind_on_date: None,
            snoozed_until: None,
            note: Some("Compare plan".into()),
        });
        updated.updated_at = 250;
        remote.entries.push(updated);

        let merged = merge_data(&local, &remote, 300);
        assert_eq!(
            merged.entries[0]
                .cancel_reminder
                .as_ref()
                .and_then(|r| r.lead_days),
            Some(7)
        );
    }

    #[test]
    fn delete_category_reassigns_entries_overrides_templates_and_records_tombstone() {
        let mut data = KagenData::empty();
        let mut entry = make_recurring("sub-1", "Arcade", 999, "2027-01-05", 1);
        entry.category_id = "games".into();
        data.entries.push(entry);
        // Filed under Games in one period only.
        data.entries
            .push(make_recurring("sub-2", "Magazine", 500, "2027-01-05", 1));

        set_entry_override(
            &mut data,
            "sub-2",
            "2027-02-01",
            OverridePatch {
                skipped: None,
                name: None,
                subtitle: None,
                category_id: Some(Some("games".into())),
                amount_minor: None,
                date: None,
                confirmed: None,
            },
            150,
        )
        .unwrap();

        data.templates.push(Template {
            id: "tpl-game".into(),
            label: None,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Steam".into(),
            subtitle: None,
            category_id: "games".into(),
            amount_minor: Some(2_000),
            frequency_months: None,
            total_months: None,
            start_paused: false,
            require_confirmation: false,
            account_id: None,
            transfer_account_id: None,
            updated_at: 150,
        });

        let remote_before_delete = data.clone();
        let summary =
            crate::periods::delete_category_and_reassign(&mut data, "games", 500).unwrap();
        assert_eq!(summary.reassigned_entries, 1);
        assert_eq!(summary.reassigned_overrides, 1);
        assert_eq!(summary.reassigned_templates, 1);
        assert!(!data.categories.iter().any(|c| c.id == "games"));
        assert_eq!(data.entries[0].category_id, "other");
        assert_eq!(
            data.period_overrides[0].category_id.as_deref(),
            Some("other")
        );
        assert_eq!(data.templates[0].category_id, "other");
        assert!(
            data.tombstones
                .iter()
                .any(|t| t.entity == TombstoneEntity::Category && t.id == "games")
        );

        let merged = merge_data(&data, &remote_before_delete, 600);
        assert!(!merged.categories.iter().any(|c| c.id == "games"));
        assert_eq!(merged.entries[0].category_id, "other");
        assert_eq!(merged.templates[0].category_id, "other");
    }

    #[test]
    fn delete_category_protects_income_other_and_last_active() {
        let mut data = KagenData::empty();
        assert!(crate::periods::delete_category_and_reassign(&mut data, "income", 100).is_err());
        assert!(crate::periods::delete_category_and_reassign(&mut data, "other", 100).is_err());

        // Archive every category except one custom active category.
        for cat in &mut data.categories {
            cat.archived = true;
        }
        data.categories.push(crate::model::Category {
            id: "solo".into(),
            name: "Solo".into(),
            icon: "sparkles".into(),
            color: None,
            family_id: None,
            default_type: None,
            sort_order: 99,
            archived: false,
            updated_at: 100,
        });
        assert!(crate::periods::delete_category_and_reassign(&mut data, "solo", 200).is_err());
    }

    #[test]
    fn default_savings_direction_defaults_deposit_and_merges_lww() {
        let legacy_json = r#"{
            "defaultStartDay": 1,
            "currency": "EUR",
            "allowedOverdraftMinor": 0,
            "renewalsCount": 6,
            "renewalsMinFrequency": 2
        }"#;
        let parsed: crate::model::Settings = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(
            parsed.default_savings_direction,
            crate::model::SavingsDirection::Deposit
        );

        let mut local = KagenData::empty();
        local.settings.default_savings_direction = crate::model::SavingsDirection::Deposit;
        local
            .settings_timestamps
            .insert("defaultSavingsDirection".into(), 100);

        let mut remote = KagenData::empty();
        remote.settings.default_savings_direction = crate::model::SavingsDirection::Withdraw;
        remote
            .settings_timestamps
            .insert("defaultSavingsDirection".into(), 200);

        let merged = merge_data(&local, &remote, 300);
        assert_eq!(
            merged.settings.default_savings_direction,
            crate::model::SavingsDirection::Withdraw
        );
        assert_eq!(
            merged.settings_timestamps.get("defaultSavingsDirection"),
            Some(&200)
        );
    }

    #[test]
    fn currency_and_number_format_default_and_merge_lww() {
        let legacy_json = r#"{
            "defaultStartDay": 1,
            "currency": "EUR",
            "allowedOverdraftMinor": 0,
            "renewalsCount": 6,
            "renewalsMinFrequency": 2
        }"#;
        let parsed: crate::model::Settings = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(
            parsed.currency_format,
            crate::model::CurrencyFormat::SymbolBefore
        );
        assert_eq!(parsed.number_format, crate::model::NumberFormat::CommaDot);

        let mut local = KagenData::empty();
        local.settings.currency_format = crate::model::CurrencyFormat::SymbolBefore;
        local
            .settings_timestamps
            .insert("currencyFormat".into(), 100);
        local.settings.number_format = crate::model::NumberFormat::CommaDot;
        local.settings_timestamps.insert("numberFormat".into(), 300);

        let mut remote = KagenData::empty();
        remote.settings.currency_format = crate::model::CurrencyFormat::SymbolSpaceAfter;
        remote
            .settings_timestamps
            .insert("currencyFormat".into(), 200);
        remote.settings.number_format = crate::model::NumberFormat::SpaceComma;
        remote
            .settings_timestamps
            .insert("numberFormat".into(), 150);

        let merged = merge_data(&local, &remote, 400);
        assert_eq!(
            merged.settings.currency_format,
            crate::model::CurrencyFormat::SymbolSpaceAfter
        );
        assert_eq!(
            merged.settings.number_format,
            crate::model::NumberFormat::CommaDot
        );

        let thin_json = serde_json::json!({
            "defaultStartDay": 1,
            "currency": "EUR",
            "allowedOverdraftMinor": 0,
            "renewalsCount": 6,
            "renewalsMinFrequency": 2,
            "currencyFormat": "symbol_narrow_space_after",
            "numberFormat": "space_comma"
        });
        let thin_parsed: crate::model::Settings = serde_json::from_value(thin_json).unwrap();
        assert_eq!(
            thin_parsed.currency_format,
            crate::model::CurrencyFormat::SymbolNarrowSpaceAfter
        );
        let thin_before_json = serde_json::json!({
            "defaultStartDay": 1,
            "currency": "EUR",
            "allowedOverdraftMinor": 0,
            "renewalsCount": 6,
            "renewalsMinFrequency": 2,
            "currencyFormat": "symbol_narrow_space_before"
        });
        let thin_before_parsed: crate::model::Settings =
            serde_json::from_value(thin_before_json).unwrap();
        assert_eq!(
            thin_before_parsed.currency_format,
            crate::model::CurrencyFormat::SymbolNarrowSpaceBefore
        );
        local.settings.currency_format = crate::model::CurrencyFormat::SymbolNarrowSpaceBefore;
        local
            .settings_timestamps
            .insert("currencyFormat".into(), 500);
        let merged_thin = merge_data(&local, &remote, 600);
        assert_eq!(
            merged_thin.settings.currency_format,
            crate::model::CurrencyFormat::SymbolNarrowSpaceBefore
        );
    }

    #[test]
    fn savings_transfers_affect_checking_without_mixing_analytics() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        data.entries.push(Entry {
            id: "sal-1".into(),
            series_id: "sal".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Income,
            schedule: EntrySchedule::OneTime,
            name: "Salary".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "income".into(),
            amount_minor: 200_000,
            date: "2026-03-02".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        data.entries.push(Entry {
            id: "rent-1".into(),
            series_id: "rent".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Rent".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "housing".into(),
            amount_minor: 80_000,
            date: "2026-03-03".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        data.entries.push(Entry {
            id: "sav-dep-1".into(),
            series_id: "sav-dep".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::TransferOut,
            schedule: EntrySchedule::OneTime,
            name: "Emergency Fund".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "savings".into(),
            amount_minor: 30_000,
            date: "2026-03-05".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 20,
        });
        data.entries.push(Entry {
            id: "sav-wdr-1".into(),
            series_id: "sav-wdr".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::TransferIn,
            schedule: EntrySchedule::OneTime,
            name: "Car Repair Draw".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "savings".into(),
            amount_minor: 10_000,
            date: "2026-03-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 25,
        });

        let summary = compute_period_summary(&data, "2026-03-01", "2026-03-06").unwrap();
        // Real income/expenses strictly exclude savings transfers.
        assert_eq!(summary.total_income_minor, 200_000);
        assert_eq!(summary.total_planned_expenses_minor, 80_000);
        assert_eq!(summary.total_savings_deposits_minor, 30_000);
        assert_eq!(summary.total_savings_withdrawals_minor, 10_000);
        assert_eq!(summary.net_savings_minor, 20_000);
        // Checking Safe to Spend & As of Today include transfers.
        assert_eq!(summary.as_of_today_minor, 90_000);
        assert_eq!(summary.safe_to_spend_minor, 100_000);
        // Savings pool as of period end is +20_000 and healthy.
        assert_eq!(summary.savings_pool_as_of_period_minor, 20_000);
        assert!(!summary.savings_pool_negative);
        // Category breakdown excludes savings transfers.
        assert_eq!(summary.categories.len(), 1);
        assert_eq!(summary.categories[0].category_id, "housing");
        // Insights exclude savings transfers and count only real entries.
        let insights = compute_insights(&data, "2026-03-06", 1).unwrap();
        assert_eq!(insights.total_income_minor, 200_000);
        assert_eq!(insights.total_expense_minor, 80_000);
        assert_eq!(insights.points[0].entry_count, 2);
        // Next period carry-over reflects checking balance including transfers.
        let apr = compute_period_summary(&data, "2026-04-01", "2026-03-06").unwrap();
        assert_eq!(apr.suggested_starting_balance_minor, 100_000);
        // Checking balance curve on Mar 5 reflects deposit (-30k) and Mar 10 reflects withdrawal (+10k).
        let mar5 = summary
            .balance_curve
            .iter()
            .find(|p| p.date == "2026-03-05")
            .unwrap();
        let mar10 = summary
            .balance_curve
            .iter()
            .find(|p| p.date == "2026-03-10")
            .unwrap();
        assert_eq!(mar5.balance_minor, 90_000);
        assert_eq!(mar10.balance_minor, 100_000);
    }

    #[test]
    fn recurring_and_instalment_savings_support_edit_forward_and_overrides() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        data.entries.push(Entry {
            id: "save-rec-1".into(),
            series_id: "save-rec".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::TransferOut,
            schedule: EntrySchedule::Recurring,
            name: "Monthly Save".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "savings".into(),
            amount_minor: 20_000,
            date: "2026-01-05".into(),
            frequency_months: Some(1),
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 100,
        });
        data.entries.push(Entry {
            id: "save-inst-1".into(),
            series_id: "save-inst".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::TransferOut,
            schedule: EntrySchedule::Instalment,
            name: "Bonus Split".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "savings".into(),
            amount_minor: 10_000,
            date: "2026-01-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: Some(2),
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 100,
        });

        edit_entry_forward(
            &mut data,
            "save-rec-1",
            "2026-03-01",
            EntryPatch {
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: Some(30_000),
                date: None,
                frequency_months: None,
                end_date: None,
                total_months: None,
                cancel_reminder: None,
                confirm_from: None,
                account_id: None,
                transfer_account_id: None,
            },
            String::new(),
            200,
        )
        .unwrap();

        set_entry_override(
            &mut data,
            "save-rec-1",
            "2026-02-01",
            OverridePatch {
                skipped: Some(true),
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: None,
                date: None,
                confirmed: None,
            },
            250,
        )
        .unwrap();

        // Jan: 20k + 10k = 30k; Feb: 0 (skipped) + 10k = 10k; Mar: 30k = 30k => total 70k.
        let savings =
            crate::savings::compute_savings(&data, crate::accounts::FIRST_SAVINGS, "2026-03-20")
                .unwrap();
        assert_eq!(savings.projected_balance_minor, 70_000);
        assert_eq!(savings.total_deposits_minor, 70_000);

        let feb = compute_period_summary(&data, "2026-02-01", "2026-03-20").unwrap();
        assert_eq!(feb.total_savings_deposits_minor, 10_000);
        assert_eq!(feb.savings_pool_as_of_period_minor, 40_000);
        assert_eq!(feb.safe_to_spend_minor, -40_000);
    }

    #[test]
    fn savings_timeline_flags_mid_period_negative_dip_and_carries_forward() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        data.entries.push(Entry {
            id: "w-1".into(),
            series_id: "w".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::TransferIn,
            schedule: EntrySchedule::OneTime,
            name: "Too Early Draw".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "savings".into(),
            amount_minor: 50_000,
            date: "2026-03-05".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        data.entries.push(Entry {
            id: "d-1".into(),
            series_id: "d".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::TransferOut,
            schedule: EntrySchedule::OneTime,
            name: "Later Deposit".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "savings".into(),
            amount_minor: 80_000,
            date: "2026-03-20".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });

        let savings =
            crate::savings::compute_savings(&data, crate::accounts::FIRST_SAVINGS, "2026-03-25")
                .unwrap();
        assert!(savings.has_inconsistency);
        assert_eq!(savings.earliest_dip_date.as_deref(), Some("2026-03-05"));
        assert_eq!(savings.min_balance_minor, -50_000);
        // Never clamps to 0; carries -50k into Mar 20 deposit -> +30k.
        assert_eq!(savings.projected_balance_minor, 30_000);
        let bad_item = savings
            .history
            .iter()
            .find(|h| h.occurrence.as_ref().is_some_and(|o| o.entry_id == "w-1"))
            .unwrap();
        assert!(bad_item.causes_negative);

        let mar = compute_period_summary(&data, "2026-03-01", "2026-03-25").unwrap();
        assert!(mar.savings_pool_negative);
        assert_eq!(mar.savings_pool_as_of_period_minor, 30_000);
        assert_eq!(
            mar.savings_pool_earliest_dip_date.as_deref(),
            Some("2026-03-05")
        );
        let occ = mar.entries.iter().find(|e| e.entry_id == "w-1").unwrap();
        assert!(occ.savings_pool_negative);
    }

    #[test]
    fn savings_checkpoint_stays_pinned_on_backfill_and_delta_stays_isolated() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        data.savings_adjustments
            .push(crate::model::SavingsAdjustment {
                id: "chk-1".into(),
                account_id: crate::accounts::savings_id(),
                date: "2026-03-10".into(),
                mode: crate::model::SavingsAdjustmentMode::Checkpoint,
                amount_minor: 100_000,
                note: Some("Statement balance".into()),
                updated_at: 100,
            });
        data.savings_adjustments
            .push(crate::model::SavingsAdjustment {
                id: "del-1".into(),
                account_id: crate::accounts::savings_id(),
                date: "2026-03-15".into(),
                mode: crate::model::SavingsAdjustmentMode::Delta,
                amount_minor: 2_500,
                note: Some("Bank interest".into()),
                updated_at: 110,
            });

        let before =
            crate::savings::compute_savings(&data, crate::accounts::FIRST_SAVINGS, "2026-03-20")
                .unwrap();
        assert_eq!(before.projected_balance_minor, 102_500);
        assert_eq!(before.total_adjustments_net_minor, 102_500);

        // Backfilling a 40k deposit before the checkpoint keeps Mar 10 pinned at 100k.
        data.entries.push(Entry {
            id: "bf-1".into(),
            series_id: "bf".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::TransferOut,
            schedule: EntrySchedule::OneTime,
            name: "Backfilled Deposit".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "savings".into(),
            amount_minor: 40_000,
            date: "2026-03-02".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 120,
        });

        let after =
            crate::savings::compute_savings(&data, crate::accounts::FIRST_SAVINGS, "2026-03-20")
                .unwrap();
        assert_eq!(after.projected_balance_minor, 102_500);
        assert_eq!(after.total_adjustments_net_minor, 62_500);
        let chk_item = after
            .history
            .iter()
            .find(|h| h.adjustment.as_ref().is_some_and(|a| a.id == "chk-1"))
            .unwrap();
        assert_eq!(chk_item.balance_before_minor, 40_000);
        assert_eq!(chk_item.delta_minor, 60_000);
        assert_eq!(chk_item.balance_after_minor, 100_000);

        // Adjustments never affect checking Safe to Spend, Insights, or period Entries.
        let mar = compute_period_summary(&data, "2026-03-01", "2026-03-20").unwrap();
        assert_eq!(mar.entries.len(), 1);
        assert_eq!(mar.safe_to_spend_minor, -40_000);
        let insights = compute_insights(&data, "2026-03-20", 1).unwrap();
        assert_eq!(insights.total_income_minor, 0);
        assert_eq!(insights.total_expense_minor, 0);
    }

    #[test]
    fn savings_adjustments_merge_tombstone_reset_import_and_legacy_defaults() {
        let legacy_json = r#"{"schemaVersion":1,"categories":[{"id":"income","name":"Income","icon":"wallet","sortOrder":0,"archived":false,"updatedAt":10}]}"#;
        let mut legacy: KagenData = serde_json::from_str(legacy_json).unwrap();
        assert!(legacy.savings_adjustments.is_empty());
        crate::model::ensure_savings_category(&mut legacy, 0);
        assert!(legacy.categories.iter().any(|c| c.id == "savings"));
        assert_eq!(crate::merge::max_data_timestamp(&legacy), 10);

        let mut local = KagenData::empty();
        local
            .savings_adjustments
            .push(crate::model::SavingsAdjustment {
                id: "a1".into(),
                account_id: crate::accounts::savings_id(),
                date: "2026-03-01".into(),
                mode: crate::model::SavingsAdjustmentMode::Checkpoint,
                amount_minor: 50_000,
                note: None,
                updated_at: 100,
            });
        local
            .savings_adjustments
            .push(crate::model::SavingsAdjustment {
                id: "a2".into(),
                account_id: crate::accounts::savings_id(),
                date: "2026-03-05".into(),
                mode: crate::model::SavingsAdjustmentMode::Delta,
                amount_minor: 1_000,
                note: None,
                updated_at: 100,
            });

        let mut remote = local.clone();
        remote.savings_adjustments[0].amount_minor = 75_000;
        remote.savings_adjustments[0].updated_at = 250;
        remote.savings_adjustments.retain(|a| a.id != "a2");
        crate::merge::record_tombstone(
            &mut remote,
            TombstoneEntity::SavingsAdjustment,
            "a2".into(),
            300,
        );

        let merged = merge_data(&local, &remote, 400);
        assert_eq!(merged.savings_adjustments.len(), 1);
        assert_eq!(merged.savings_adjustments[0].id, "a1");
        assert_eq!(merged.savings_adjustments[0].amount_minor, 75_000);

        let reset = build_reset_data(&merged, 500);
        let after_reset = merge_data(&reset, &merged, 600);
        assert!(after_reset.savings_adjustments.is_empty());

        let imported = build_import_data(&merged, KagenData::empty(), 700);
        let after_import = merge_data(&imported, &merged, 800);
        assert!(after_import.savings_adjustments.is_empty());
        assert!(after_import.categories.iter().any(|c| c.id == "savings"));
    }

    #[test]
    fn savings_category_is_protected_and_reminders_rejected_on_savings() {
        let mut data = KagenData::empty();
        assert!(crate::periods::delete_category_and_reassign(&mut data, "savings", 100).is_err());

        data.entries.push(Entry {
            id: "sav-rem-1".into(),
            series_id: "sav-rem".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::TransferOut,
            schedule: EntrySchedule::Recurring,
            name: "Auto Save".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "savings".into(),
            amount_minor: 20_000,
            date: "2026-03-01".into(),
            frequency_months: Some(1),
            end_date: None,
            total_months: None,
            cancel_reminder: Some(crate::model::CancelReminder {
                target_renewal_date: Some("2026-04-01".into()),
                lead_days: Some(3),
                remind_on_date: None,
                snoozed_until: None,
                note: None,
            }),
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 100,
        });

        assert!(
            crate::reminders::compute_reminders(&data, "2026-03-30")
                .unwrap()
                .is_empty()
        );
        assert!(
            crate::reminders::set_cancel_reminder(
                &mut data,
                "sav-rem-1",
                Some(crate::model::CancelReminder {
                    target_renewal_date: Some("2026-05-01".into()),
                    lead_days: Some(3),
                    remind_on_date: None,
                    snoozed_until: None,
                    note: None,
                }),
                200,
            )
            .is_err()
        );
    }

    #[test]
    fn insights_filters_legacy_defaults_lww_merge_and_all_range() {
        let legacy_ui_json = r#"{
            "insightsExcludeEmpty": false,
            "insightsMinEntries": 0,
            "insightsStartPeriod": "",
            "balancePromptDismissedPeriod": null,
            "entriesGroupByCategory": false,
            "entriesSort": "date"
        }"#;
        let parsed: crate::model::UiState = serde_json::from_str(legacy_ui_json).unwrap();
        assert!(!parsed.insights_exclude_no_income);
        assert!(!parsed.insights_exclude_no_expenses);
        assert_eq!(parsed.insights_period_range, "12");

        let mut local = KagenData::empty();
        local.ui_state.insights_exclude_no_income = true;
        local
            .ui_state_timestamps
            .insert("insightsExcludeNoIncome".into(), 100);
        let mut remote = KagenData::empty();
        remote.ui_state.insights_exclude_no_expenses = true;
        remote.ui_state.insights_period_range = "all".into();
        remote
            .ui_state_timestamps
            .insert("insightsExcludeNoExpenses".into(), 200);
        remote
            .ui_state_timestamps
            .insert("insightsPeriodRange".into(), 200);
        let merged = merge_data(&local, &remote, 300);
        assert!(merged.ui_state.insights_exclude_no_income);
        assert!(merged.ui_state.insights_exclude_no_expenses);
        assert_eq!(merged.ui_state.insights_period_range, "all");

        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;
        // Earliest entry 30 months ago (tests "all" scanning past old 24-period cap).
        data.entries.push(Entry {
            id: "old-inc".into(),
            series_id: "old-inc".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Income,
            schedule: EntrySchedule::OneTime,
            name: "Old Pay".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "income".into(),
            amount_minor: 100_000,
            date: "2023-10-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        // Period 2026-01: income only.
        data.entries.push(Entry {
            id: "jan-inc".into(),
            series_id: "jan-inc".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Income,
            schedule: EntrySchedule::OneTime,
            name: "Pay".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "income".into(),
            amount_minor: 50_000,
            date: "2026-01-05".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        // Period 2026-02: expense only (+ savings deposit must not count as income).
        data.entries.push(Entry {
            id: "feb-exp".into(),
            series_id: "feb-exp".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Rent".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "housing".into(),
            amount_minor: 40_000,
            date: "2026-02-05".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        data.entries.push(Entry {
            id: "feb-sav".into(),
            series_id: "feb-sav".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::TransferIn,
            schedule: EntrySchedule::OneTime,
            name: "Draw".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "savings".into(),
            amount_minor: 10_000,
            date: "2026-02-06".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        // Period 2026-03: both income and expense.
        data.entries.push(Entry {
            id: "mar-inc".into(),
            series_id: "mar-inc".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Income,
            schedule: EntrySchedule::OneTime,
            name: "Pay".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "income".into(),
            amount_minor: 80_000,
            date: "2026-03-05".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        data.entries.push(Entry {
            id: "mar-exp".into(),
            series_id: "mar-exp".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Groceries".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "groceries".into(),
            amount_minor: 20_000,
            date: "2026-03-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });

        data.ui_state.insights_period_range = "all".into();
        let all_view =
            crate::projections::compute_insights_for_ui_state(&data, "2026-03-20").unwrap();
        assert_eq!(all_view.points.len(), 30);
        assert_eq!(all_view.points[0].period_id, "2023-10-01");

        data.ui_state.insights_period_range = "6".into();
        let six_view =
            crate::projections::compute_insights_for_ui_state(&data, "2026-03-20").unwrap();
        assert_eq!(six_view.points.len(), 6);

        data.ui_state.insights_start_period = "2026-01-15".into();
        let start_filtered =
            crate::projections::compute_insights_for_ui_state(&data, "2026-03-20").unwrap();
        assert_eq!(
            start_filtered
                .points
                .iter()
                .map(|p| p.period_id.as_str())
                .collect::<Vec<_>>(),
            vec!["2026-01-01", "2026-02-01", "2026-03-01"]
        );

        data.ui_state.insights_exclude_no_income = true;
        let with_income =
            crate::projections::compute_insights_for_ui_state(&data, "2026-03-20").unwrap();
        assert_eq!(
            with_income
                .points
                .iter()
                .map(|p| p.period_id.as_str())
                .collect::<Vec<_>>(),
            vec!["2026-01-01", "2026-03-01"]
        );

        data.ui_state.insights_exclude_no_expenses = true;
        let both = crate::projections::compute_insights_for_ui_state(&data, "2026-03-20").unwrap();
        assert_eq!(
            both.points
                .iter()
                .map(|p| p.period_id.as_str())
                .collect::<Vec<_>>(),
            vec!["2026-03-01"]
        );
    }

    #[test]
    fn recurring_rules_view_lists_active_non_monthly_instalments_and_hides_superseded_until_ended()
    {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;

        data.entries
            .push(make_recurring("monthly", "Rent", 90_000, "2026-01-05", 1));
        data.entries.push(make_recurring(
            "annual",
            "Car Insurance",
            48_000,
            "2025-09-20",
            12,
        ));
        data.entries.push(Entry {
            id: "inst-1".into(),
            series_id: "inst".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Instalment,
            name: "Bike".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "transport".into(),
            amount_minor: 10_000,
            date: "2026-01-12".into(),
            frequency_months: None,
            end_date: None,
            total_months: Some(4),
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        // Split series: predecessor must be marked ended/has_successor.
        data.entries.push(Entry {
            id: "split-1".into(),
            series_id: "split".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Recurring,
            name: "Internet".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "utilities".into(),
            amount_minor: 3_000,
            date: "2025-11-10".into(),
            frequency_months: Some(1),
            end_date: Some("2026-02-28".into()),
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        data.entries.push(Entry {
            id: "split-2".into(),
            series_id: "split".into(),
            previous_entry_id: Some("split-1".into()),
            series_version: 2,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Recurring,
            name: "Internet".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "utilities".into(),
            amount_minor: 3_500,
            date: "2026-03-10".into(),
            frequency_months: Some(1),
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 20,
        });
        // Past ended rule.
        let mut ended_rule = make_recurring("old-sub", "Old Sub", 1_000, "2025-01-01", 1);
        ended_rule.end_date = Some("2025-12-31".into());
        data.entries.push(ended_rule);

        let rules = crate::projections::compute_recurring_rules(&data, "2026-03-15").unwrap();
        let active_ids: Vec<&str> = rules
            .iter()
            .filter(|r| !r.ended)
            .map(|r| r.entry_id.as_str())
            .collect();
        // Sorted by next due date: Rent (Apr 5), Internet v2 (Apr 10), Bike (Apr 12), Car Insurance (Sep 20).
        assert_eq!(active_ids, vec!["monthly", "split-2", "inst-1", "annual"]);

        let bike = rules.iter().find(|r| r.entry_id == "inst-1").unwrap();
        assert_eq!(bike.paid_instalments, Some(3));
        assert_eq!(bike.total_months, Some(4));
        assert_eq!(bike.next_due_date.as_deref(), Some("2026-04-12"));

        let split_old = rules.iter().find(|r| r.entry_id == "split-1").unwrap();
        assert!(split_old.ended);
        assert!(split_old.has_successor);

        let old_sub = rules.iter().find(|r| r.entry_id == "old-sub").unwrap();
        assert!(old_sub.ended);
        assert!(!old_sub.has_successor);
        assert_eq!(old_sub.anchor_occurrence.entry_id, "old-sub");
    }

    #[test]
    fn entries_history_groups_past_and_optional_future_newest_first() {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;

        data.entries
            .push(make_recurring("rent", "Rent", 80_000, "2026-01-05", 1));
        data.entries.push(Entry {
            id: "pay-1".into(),
            series_id: "pay".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Income,
            schedule: EntrySchedule::Recurring,
            name: "Salary".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "income".into(),
            amount_minor: 200_000,
            date: "2026-01-25".into(),
            frequency_months: Some(1),
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        data.entries.push(Entry {
            id: "sav-1".into(),
            series_id: "sav".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::TransferOut,
            schedule: EntrySchedule::OneTime,
            name: "Emergency Fund".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "savings".into(),
            amount_minor: 30_000,
            date: "2026-02-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });

        // Skip rent in February and override amount in January.
        set_entry_override(
            &mut data,
            "rent",
            "2026-02-01",
            OverridePatch {
                skipped: Some(true),
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: None,
                date: None,
                confirmed: None,
            },
            20,
        )
        .unwrap();
        set_entry_override(
            &mut data,
            "rent",
            "2026-01-01",
            OverridePatch {
                skipped: None,
                name: None,
                subtitle: None,
                category_id: None,
                amount_minor: Some(Some(75_000)),
                date: None,
                confirmed: None,
            },
            20,
        )
        .unwrap();

        let past_only =
            crate::projections::compute_entries_history(&data, "2026-03-15", false).unwrap();
        assert_eq!(
            past_only
                .periods
                .iter()
                .map(|p| p.period_id.as_str())
                .collect::<Vec<_>>(),
            vec!["2026-03-01", "2026-02-01", "2026-01-01"]
        );
        // February skips rent and excludes savings deposit from real income/expense.
        let feb = &past_only.periods[1];
        assert_eq!(feb.income_minor, 200_000);
        assert_eq!(feb.expense_minor, 0);
        assert_eq!(feb.net_minor, 200_000);
        // January honors override 75_000.
        let jan = &past_only.periods[2];
        assert_eq!(jan.expense_minor, 75_000);
        assert_eq!(jan.net_minor, 125_000);

        let with_future =
            crate::projections::compute_entries_history(&data, "2026-03-15", true).unwrap();
        assert_eq!(with_future.periods.len(), 15);
        assert_eq!(with_future.periods[0].period_id, "2027-03-01");
        assert_eq!(
            with_future.periods[0].status,
            crate::projections::PeriodStatus::Future
        );
    }

    #[test]
    fn pause_resume_one_time_overdue_recurring_and_instalment_shift() {
        // Legacy JSON defaults.
        let legacy_tpl = r#"{
            "id": "tpl-old",
            "kind": "expense",
            "schedule": "one_time",
            "name": "Coffee",
            "categoryId": "dining",
            "frequencyMonths": null,
            "totalMonths": null,
            "updatedAt": 100
        }"#;
        let parsed_tpl: Template = serde_json::from_str(legacy_tpl).unwrap();
        assert!(!parsed_tpl.start_paused);

        let mut data = KagenData::empty();
        data.settings.default_start_day = 1;

        // 1. Paused one-time expense dated in the past (overdue) and one today (not overdue).
        data.entries.push(Entry {
            id: "ot-overdue".into(),
            series_id: "ot-overdue".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Dentist".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "health".into(),
            amount_minor: 15_000,
            date: "2026-02-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: true,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        data.entries.push(Entry {
            id: "ot-today".into(),
            series_id: "ot-today".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::OneTime,
            name: "Tickets".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "other".into(),
            amount_minor: 5_000,
            date: "2026-03-15".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: true,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        // Paused one-time savings deposit must be excluded from Savings pool.
        data.entries.push(Entry {
            id: "sav-paused".into(),
            series_id: "sav-paused".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::TransferOut,
            schedule: EntrySchedule::OneTime,
            name: "Vault".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "savings".into(),
            amount_minor: 50_000,
            date: "2026-03-10".into(),
            frequency_months: None,
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: true,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });

        let feb = compute_period_summary(&data, "2026-02-01", "2026-03-15").unwrap();
        assert_eq!(feb.total_planned_expenses_minor, 0);
        assert!(feb.categories.is_empty());
        assert_eq!(feb.entries.len(), 1);
        assert!(feb.entries[0].paused);

        let mar = compute_period_summary(&data, "2026-03-01", "2026-03-15").unwrap();
        assert_eq!(mar.total_planned_expenses_minor, 0);
        assert_eq!(mar.savings_pool_as_of_period_minor, 0);

        let overdue = crate::projections::compute_overdue_paused(&data, "2026-03-15").unwrap();
        assert_eq!(
            overdue
                .iter()
                .map(|o| o.entry_id.as_str())
                .collect::<Vec<_>>(),
            vec!["ot-overdue", "sav-paused"]
        );

        // Resume Today moves ot-overdue to 2026-03-15 and removes it from the overdue queue.
        crate::periods::resume_entry(
            &mut data,
            "ot-overdue",
            "2026-03-01",
            Some("2026-03-15"),
            None,
            20,
        )
        .unwrap();
        let overdue_after =
            crate::projections::compute_overdue_paused(&data, "2026-03-15").unwrap();
        assert_eq!(
            overdue_after
                .iter()
                .map(|o| o.entry_id.as_str())
                .collect::<Vec<_>>(),
            vec!["sav-paused"]
        );
        let mar_after = compute_period_summary(&data, "2026-03-01", "2026-03-15").unwrap();
        assert_eq!(mar_after.total_planned_expenses_minor, 15_000);

        // 2. Recurring pause/resume with cancel reminder suppression.
        let mut sub = make_recurring("sub-1", "Streaming", 1_500, "2026-01-10", 1);
        sub.cancel_reminder = Some(crate::model::CancelReminder {
            target_renewal_date: Some("2026-04-10".into()),
            lead_days: Some(3),
            remind_on_date: None,
            snoozed_until: None,
            note: None,
        });
        data.entries.push(sub);
        crate::periods::pause_entry(&mut data, "sub-1", "2026-03-01", None, 30).unwrap();

        let mar_sub = compute_period_summary(&data, "2026-03-01", "2026-03-15").unwrap();
        let mar_row = mar_sub
            .entries
            .iter()
            .find(|e| e.entry_id == "sub-1")
            .expect("dimmed placeholder in pause-start period");
        assert!(mar_row.paused);
        assert_eq!(mar_sub.total_planned_expenses_minor, 15_000);

        let apr_sub = compute_period_summary(&data, "2026-04-01", "2026-03-15").unwrap();
        assert!(!apr_sub.entries.iter().any(|e| e.entry_id == "sub-1"));
        assert!(
            crate::reminders::compute_reminders(&data, "2026-04-08")
                .unwrap()
                .is_empty()
        );
        let rules = crate::projections::compute_recurring_rules(&data, "2026-03-15").unwrap();
        let rule_row = rules.iter().find(|r| r.entry_id == "sub-1").unwrap();
        assert!(rule_row.paused);
        assert!(!rule_row.ended);

        // Resume in May: March & April stay excluded, May+ and reminder resume cleanly.
        crate::periods::resume_entry(&mut data, "sub-1", "2026-05-01", None, None, 40).unwrap();
        for period in ["2026-03-01", "2026-04-01"] {
            let paused = compute_period_summary(&data, period, "2026-05-05").unwrap();
            let row = paused.entries.iter().find(|e| e.entry_id == "sub-1");
            assert!(row.is_some_and(|e| e.paused && e.resumes_on.as_deref() == Some("2026-05-01")));
            assert_eq!(
                paused.total_planned_expenses_minor,
                15_000 * i64::from(period == "2026-03-01")
            );
        }
        let may_resumed = compute_period_summary(&data, "2026-05-01", "2026-05-05").unwrap();
        assert!(
            may_resumed
                .entries
                .iter()
                .any(|e| e.entry_id == "sub-1" && !e.paused)
        );

        // 3. Instalment pause & resume shifts remaining unpaid payments forward.
        data.entries.push(Entry {
            id: "inst-shift".into(),
            series_id: "inst-shift".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Instalment,
            name: "PC".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "other".into(),
            amount_minor: 20_000,
            date: "2026-01-12".into(),
            frequency_months: None,
            end_date: None,
            total_months: Some(4),
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 10,
        });
        // Paid Jan (1/4) & Feb (2/4), paused Mar & Apr, resumed May → May (3/4) & Jun (4/4).
        crate::periods::pause_entry(&mut data, "inst-shift", "2026-03-01", None, 50).unwrap();
        crate::periods::resume_entry(&mut data, "inst-shift", "2026-05-01", None, None, 60)
            .unwrap();

        let inst = data.entries.iter().find(|e| e.id == "inst-shift").unwrap();
        let occs = expand_entry_occurrences(inst, &data, LocalDate::parse("2026-12-31").unwrap());
        let dates_and_idx: Vec<(&str, Option<u32>)> = occs
            .iter()
            .filter(|o| !o.paused)
            .map(|o| (o.date.as_str(), o.instalment_index))
            .collect();
        assert_eq!(
            dates_and_idx,
            vec![
                ("2026-01-12", Some(1)),
                ("2026-02-12", Some(2)),
                ("2026-05-12", Some(3)),
                ("2026-06-12", Some(4)),
            ]
        );
        let radar = compute_radar(&data, "2026-05-01", "2026-05-05").unwrap();
        let pc_radar = radar
            .ending_instalments
            .iter()
            .find(|i| i.entry_id == "inst-shift")
            .unwrap();
        assert_eq!(pc_radar.final_period_id.as_deref(), Some("2026-06-01"));
    }
}
