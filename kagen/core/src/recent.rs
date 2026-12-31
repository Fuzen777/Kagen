//! The entries someone added or edited last, for quick access from Overview.

use crate::date::LocalDate;
use crate::model::{Entry, KagenData, PeriodOverride};
use crate::periods::{expand_entry_occurrences, period_by_id, period_for_date};
use crate::projections::{OccurrenceView, compute_recurring_rules, occurrence_view, override_map};
use crate::reminders::compute_reminders;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// An entry added or edited lately, as the payment that change is about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentChange {
    #[serde(flatten)]
    pub occurrence: OccurrenceView,
    pub changed_at: u64,
}

/// More than anyone scrolls through for something they have just changed.
const RECENT_LIMIT: usize = 40;

/// What was added or edited last, from every period, newest first. All versions of a rule count as one.
pub fn compute_recent(data: &KagenData, today_str: &str) -> Result<Vec<RecentChange>, String> {
    let by_id: HashMap<&str, &Entry> = data.entries.iter().map(|e| (e.id.as_str(), e)).collect();
    let whole = data.entries.iter().map(|e| (e.last_edit(), e, None));
    let one_period = data.period_overrides.iter().filter_map(|o| {
        let entry = by_id.get(o.entry_id.as_str())?;
        Some((o.last_edit(), *entry, Some(o.period_id.as_str())))
    });

    let mut latest: HashMap<&str, (u64, &Entry, Option<&str>)> = HashMap::new();
    for change in whole.chain(one_period) {
        // Changed at the same time, the newest version of a rule stands for it, and the rule itself before one period.
        let rank = |c: &(u64, &Entry, Option<&str>)| (c.0, c.1.series_version, c.2.is_none());
        latest
            .entry(change.1.series_id.as_str())
            .and_modify(|kept| {
                if rank(&change) > rank(kept) {
                    *kept = change;
                }
            })
            .or_insert(change);
    }
    let mut latest: Vec<_> = latest.into_values().collect();
    latest.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.id.cmp(&b.1.id)));
    latest.truncate(RECENT_LIMIT);

    let overrides = override_map(data);
    let reminders: HashMap<String, bool> = compute_reminders(data, today_str)?
        .into_iter()
        .map(|r| (r.entry_id, r.is_due))
        .collect();
    let mut rules: HashMap<String, OccurrenceView> = compute_recurring_rules(data, today_str)?
        .into_iter()
        .map(|rule| (rule.entry_id, rule.anchor_occurrence))
        .collect();

    let mut recent = Vec::new();
    for (changed_at, entry, period_id) in latest {
        let in_period = |id: &str| {
            let end = LocalDate::parse(&period_by_id(id, data).ok()?.end).ok()?;
            let raw = expand_entry_occurrences(entry, data, end)
                .into_iter()
                .find(|raw| raw.period_id == id)?;
            let ov = overrides
                .get(PeriodOverride::make_id(&entry.id, id).as_str())
                .copied();
            Some(occurrence_view(
                &raw,
                ov,
                reminders.get(&entry.id).copied(),
                today_str,
            ))
        };
        let occurrence = period_id
            .and_then(in_period)
            .or_else(|| rules.remove(&entry.id))
            .or_else(|| in_period(&period_for_date(&entry.date, data).ok()?.id));
        if let Some(occurrence) = occurrence {
            recent.push(RecentChange {
                occurrence,
                changed_at,
            });
        }
    }
    Ok(recent)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::merge::build_import_data;
    use crate::model::{EntryKind, EntrySchedule};
    use crate::periods::{
        delete_category_and_reassign, edit_entry_forward, pause_entry, set_entry_override,
    };

    const TODAY: &str = "2027-01-20";

    fn entry(name: &str, schedule: EntrySchedule, date: &str, updated_at: u64) -> Entry {
        Entry {
            id: format!("{name}-1"),
            series_id: name.into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule,
            name: name.into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "groceries".into(),
            amount_minor: 10_000,
            date: date.into(),
            frequency_months: Some(1),
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at,
        }
    }

    fn budget() -> KagenData {
        let mut data = KagenData::empty();
        data.entries = vec![
            entry("bread", EntrySchedule::OneTime, "2026-03-10", 300),
            entry("rent", EntrySchedule::Recurring, "2026-10-06", 100),
            entry("coat", EntrySchedule::OneTime, "2027-02-10", 200),
        ];
        data
    }

    /// Name, period and time of each row.
    fn rows(data: &KagenData) -> Vec<(String, String, u64)> {
        compute_recent(data, TODAY)
            .unwrap()
            .into_iter()
            .map(|r| (r.occurrence.name, r.occurrence.period_id, r.changed_at))
            .collect()
    }

    fn row(name: &str, period: &str, at: u64) -> (String, String, u64) {
        (name.into(), period.into(), at)
    }

    #[test]
    fn lists_every_period_with_the_newest_change_first() {
        assert_eq!(
            rows(&budget()),
            [
                row("bread", "2026-03-01", 300),
                row("coat", "2027-02-01", 200),
                row("rent", "2027-02-01", 100),
            ]
        );
    }

    #[test]
    fn a_rule_shows_once_whatever_was_changed() {
        let mut data = budget();
        let patch = serde_json::from_str(r#"{"amountMinor":12000}"#).unwrap();
        edit_entry_forward(&mut data, "rent-1", "2027-01-01", patch, String::new(), 400).unwrap();
        let recent = compute_recent(&data, TODAY).unwrap();
        assert_eq!(recent.len(), 3);
        assert_eq!(recent[0].occurrence.entry_id, "rent-2");
        assert_eq!(recent[0].occurrence.amount_minor, 12_000);

        // A change to one period opens that period.
        let patch = serde_json::from_str(r#"{"name":"rent in november"}"#).unwrap();
        set_entry_override(&mut data, "rent-1", "2026-11-01", patch, 500).unwrap();
        assert_eq!(rows(&data)[0], row("rent in november", "2026-11-01", 500));
        assert_eq!(rows(&data).len(), 3);
    }

    #[test]
    fn pausing_counts() {
        let mut data = budget();
        pause_entry(&mut data, "coat-1", "2027-02-10", None, 600).unwrap();
        let recent = compute_recent(&data, TODAY).unwrap();
        assert_eq!(recent[0].occurrence.entry_id, "coat-1");
        assert!(recent[0].occurrence.paused);
    }

    #[test]
    fn changes_to_many_entries_at_once_do_not_count() {
        let mut data = budget();
        let before = rows(&data);
        delete_category_and_reassign(&mut data, "groceries", 700).unwrap();
        assert_eq!(rows(&data), before);

        let mut data = build_import_data(&KagenData::empty(), data, 800);
        assert!(data.entries.iter().all(|e| e.updated_at == 800));
        assert_eq!(rows(&data), before);

        // A later edit counts again.
        pause_entry(&mut data, "coat-1", "2027-02-10", None, 900).unwrap();
        assert_eq!(rows(&data)[0], row("coat", "2027-02-01", 900));
    }
}
