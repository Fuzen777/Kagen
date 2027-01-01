//! Stopping a subscription, or moving it to another plan. What was already paid always stays, also when it was paid early.

use crate::date::LocalDate;
use crate::merge::record_tombstone;
use crate::model::{Entry, EntrySchedule, KagenData, TombstoneEntity};
use crate::payments::{PaymentBook, check_payment, payments_through};
use crate::periods::{next_series_version, period_for_date};
use crate::projections::{OccurrenceView, resolve_period_occurrences};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// The last payment of a rule, and the first one that won't be charged.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LastPayment {
    pub date: String,
    pub not_charged: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StopOptions {
    /// The version of the rule that is running, which is what stops.
    pub entry_id: String,
    pub after_this: LastPayment,
    pub after_next: LastPayment,
}

/// The version of this rule that has none after it.
pub fn latest_version<'a>(data: &'a KagenData, entry_id: &str) -> Option<&'a Entry> {
    let mut entry = data.entries.iter().find(|e| e.id == entry_id)?;
    let mut seen = HashSet::new();
    while seen.insert(entry.id.as_str())
        && let Some(next) = data
            .entries
            .iter()
            .find(|e| e.previous_entry_id.as_deref() == Some(entry.id.as_str()))
    {
        entry = next;
    }
    Some(entry)
}

fn running_rule<'a>(data: &'a KagenData, entry_id: &str) -> Result<&'a Entry, String> {
    let entry =
        latest_version(data, entry_id).ok_or_else(|| format!("Entry '{entry_id}' not found"))?;
    if entry.schedule != EntrySchedule::Recurring {
        return Err("Only recurring entries can be stopped.".to_string());
    }
    Ok(entry)
}

/// The first due date after `date`, wherever the rule ends.
pub(crate) fn next_due_after(entry: &Entry, date: LocalDate) -> Option<LocalDate> {
    let anchor = LocalDate::parse(&entry.date).ok()?;
    let step = entry.frequency_months.unwrap_or(1).max(1) as i32;
    let months = (date.year - anchor.year) * 12 + i32::from(date.month) - i32::from(anchor.month);
    let first = (months / step - 1).max(0);
    (first..first + 4)
        .map(|index| anchor.add_months_clamped(index * step))
        .find(|due| *due > date)
}

/// The last due date up to `date`.
fn last_due_until(entry: &Entry, date: LocalDate) -> Option<LocalDate> {
    let anchor = LocalDate::parse(&entry.date).ok()?;
    let step = entry.frequency_months.unwrap_or(1).max(1) as i32;
    let next = next_due_after(entry, date)?;
    let months = (next.year - anchor.year) * 12 + i32::from(next.month) - i32::from(anchor.month);
    (months >= step).then(|| anchor.add_months_clamped(months - step))
}

/// The latest due date whose money has already moved, which may be one that was paid early.
fn last_made(data: &KagenData, entry: &Entry, today_str: &str) -> Option<LocalDate> {
    let today = LocalDate::parse(today_str).ok()?;
    let book = PaymentBook::new(data, today_str);
    payments_through(entry, data, &book, today)
        .iter()
        .filter(|p| !p.raw.paused && p.confirmation.is_none())
        .filter_map(|p| LocalDate::parse(&p.raw.date).ok())
        .max()
}

fn ending_with(entry: &Entry, last: LocalDate) -> Result<LastPayment, String> {
    let not_charged = next_due_after(entry, last).ok_or("This entry has no next payment.")?;
    Ok(LastPayment {
        date: last.format_iso(),
        not_charged: not_charged.format_iso(),
    })
}

/// What stopping can keep, seen from the payment someone picked. From an older one, the payments made since still count.
pub fn stop_options(
    data: &KagenData,
    entry_id: &str,
    due_date: &str,
    today_str: &str,
) -> Result<StopOptions, String> {
    let entry = running_rule(data, entry_id)?;
    let picked = LocalDate::parse(due_date)
        .ok()
        .filter(|_| check_payment(data, &entry.id, due_date).is_ok());
    let this = picked
        .max(last_made(data, entry, today_str))
        .or_else(|| LocalDate::parse(&entry.date).ok())
        .ok_or("This entry has no payment.")?;
    let after_this = ending_with(entry, this)?;
    let next = LocalDate::parse(&after_this.not_charged)?;
    Ok(StopOptions {
        entry_id: entry.id.clone(),
        after_next: ending_with(entry, next)?,
        after_this,
    })
}

/// Stops a rule after the last payment due by `until`. Its end is the day before the first payment that isn't charged.
pub fn stop_entry(
    data: &mut KagenData,
    entry_id: &str,
    until: &str,
    today_str: &str,
    now_ms: u64,
) -> Result<LastPayment, String> {
    let entry = running_rule(data, entry_id)?;
    let until = LocalDate::parse(until)?.max(
        last_made(data, entry, today_str).unwrap_or(LocalDate::parse(&entry.date)?.prev_day()),
    );
    let last = last_due_until(entry, until)
        .ok_or_else(|| format!("Pick {} or a later date.", entry.date))?;
    let ending = ending_with(entry, last)?;
    let id = entry.id.clone();
    if let Some(entry) = data.entries.iter_mut().find(|e| e.id == id) {
        entry.end_date = Some(
            LocalDate::parse(&ending.not_charged)?
                .prev_day()
                .format_iso(),
        );
        entry.cancel_reminder = None;
        entry.updated_at = now_ms;
    }
    Ok(ending)
}

pub fn keep_renewing(data: &mut KagenData, entry_id: &str, now_ms: u64) -> Result<(), String> {
    let id = running_rule(data, entry_id)?.id.clone();
    if let Some(entry) = data.entries.iter_mut().find(|e| e.id == id) {
        entry.end_date = None;
        entry.updated_at = now_ms;
    }
    Ok(())
}

/// Starts `plan` on its date in place of the rules it replaces, which end the day before. It is linked to the first of
/// them, so Rule History shows both.
pub fn change_plan(
    data: &mut KagenData,
    replaced: &[String],
    mut plan: Entry,
    today_str: &str,
    now_ms: u64,
) -> Result<Entry, String> {
    let starts_on = LocalDate::parse(&plan.date)?;
    let mut ends = Vec::new();
    for id in replaced {
        let old = running_rule(data, id)?;
        if starts_on <= LocalDate::parse(&old.date)? {
            return Err(format!(
                "{} only starts on {}. Pick a later date.",
                old.name, old.date
            ));
        }
        // A payment of the old plan due later, but already made, isn't taken back.
        let made = last_made(data, old, today_str).filter(|due| {
            *due >= starts_on
                && payment_date(data, old, *due, today_str).is_some_and(|date| date < starts_on)
        });
        let end = made.unwrap_or(starts_on.prev_day()).format_iso();
        let end = old.end_date.clone().filter(|set| *set < end).unwrap_or(end);
        ends.push((old.id.clone(), end));
    }
    let Some((first, _)) = ends.first() else {
        return Err("Pick the plan to replace.".to_string());
    };
    let series_id = data
        .entries
        .iter()
        .find(|e| e.id == *first)
        .map(|e| e.series_id.clone())
        .ok_or("The plan to replace no longer exists.")?;
    let (version, id) = next_series_version(data, &series_id);
    plan.id = id;
    plan.series_id = series_id;
    plan.previous_entry_id = Some(first.clone());
    plan.series_version = version;
    plan.instalment_offset = 0;
    plan.bulk_change = None;
    plan.updated_at = now_ms;

    for (id, end) in ends {
        if let Some(old) = data.entries.iter_mut().find(|e| e.id == id) {
            old.end_date = Some(end);
            old.cancel_reminder = None;
            old.updated_at = now_ms;
        }
    }
    data.entries.push(plan.clone());
    Ok(plan)
}

/// When the payment due on `due` was made.
fn payment_date(
    data: &KagenData,
    entry: &Entry,
    due: LocalDate,
    today_str: &str,
) -> Option<LocalDate> {
    let book = PaymentBook::new(data, today_str);
    let due = due.format_iso();
    payments_through(entry, data, &book, LocalDate::parse(today_str).ok()?)
        .into_iter()
        .find(|p| p.raw.date == due)
        .map(|p| p.date)
}

/// The payments of both plans in the period the new one starts in, before anything is saved.
pub fn preview_change_plan(
    data: &KagenData,
    replaced: &[String],
    plan: Entry,
    today_str: &str,
) -> Result<Vec<OccurrenceView>, String> {
    let mut after = data.clone();
    let plan = change_plan(&mut after, replaced, plan, today_str, 0)?;
    let period = period_for_date(&plan.date, &after)?;
    let mut rows = resolve_period_occurrences(&after, &period, today_str);
    rows.retain(|row| row.series_id == plan.series_id || replaced.contains(&row.entry_id));
    Ok(rows)
}

/// Puts entries back as they were before stopping or changing plan, and takes away the plan that was added.
pub fn undo_plan_change(
    data: &mut KagenData,
    previous: Vec<Entry>,
    added_id: Option<&str>,
    now_ms: u64,
) {
    for mut entry in previous {
        if let Some(current) = data.entries.iter_mut().find(|e| e.id == entry.id) {
            entry.updated_at = now_ms;
            *current = entry;
        }
    }
    if let Some(id) = added_id
        && let Some(index) = data.entries.iter().position(|e| e.id == id)
    {
        data.entries.remove(index);
        record_tombstone(data, TombstoneEntity::Entry, id.to_string(), now_ms);
    }
}

/// Rules that go on under a new version of the same plan, such as after a price change. Their last payment isn't the end
/// of the subscription.
pub(crate) fn continued_rules(data: &KagenData) -> HashSet<&str> {
    let plan = |e: &Entry| (e.name.clone(), e.subtitle.clone());
    data.entries
        .iter()
        .filter_map(|next| {
            let previous = next.previous_entry_id.as_deref()?;
            let old = data.entries.iter().find(|e| e.id == previous)?;
            (plan(old) == plan(next)).then_some(old.id.as_str())
        })
        .collect()
}

/// Whether the rule ends before its next payment.
pub(crate) fn is_last_due(entry: &Entry, due: &str) -> bool {
    entry.schedule == EntrySchedule::Recurring
        && entry.end_date.as_deref().is_some_and(|end| {
            LocalDate::parse(due)
                .ok()
                .and_then(|due| next_due_after(entry, due))
                .is_some_and(|next| next.format_iso().as_str() > end)
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{CancelReminder, EntryKind};
    use crate::payments::by_period::{pay_early, stop_options};
    use crate::periods::{EntryPatch, edit_entry_forward};
    use crate::projections::{compute_period_summary, compute_recurring_rules};

    /// The day Max is bought in the story this was made for.
    const TODAY: &str = "2026-12-31";

    fn plan(name: &str, amount_minor: i64, date: &str) -> Entry {
        Entry {
            id: format!("{}-1", name.to_lowercase()),
            series_id: name.to_lowercase(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Recurring,
            name: "Claude".into(),
            subtitle: Some(name.into()),
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "subscriptions".into(),
            amount_minor,
            date: date.into(),
            frequency_months: Some(1),
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 1,
        }
    }

    /// Claude Pro since `since`, with periods starting on `start_day`.
    fn budget(since: &str, start_day: u8) -> KagenData {
        let mut data = KagenData::empty();
        data.settings.default_start_day = start_day;
        data.entries = vec![plan("Pro", 20_000, since)];
        data
    }

    /// Plan and day of each payment in the period of `date`, with a star on the last one of a plan.
    fn payments(data: &KagenData, date: &str) -> Vec<String> {
        let period = period_for_date(date, data).unwrap().id;
        compute_period_summary(data, &period, TODAY)
            .unwrap()
            .entries
            .iter()
            .map(|e| {
                let mark = if e.is_last { "*" } else { "" };
                format!(
                    "{} {}{mark}",
                    e.subtitle.as_deref().unwrap_or("-"),
                    &e.date[5..]
                )
            })
            .collect()
    }

    fn rows(data: &KagenData, today: &str) -> Vec<(String, bool)> {
        compute_recurring_rules(data, today)
            .unwrap()
            .into_iter()
            .map(|r| (r.subtitle.unwrap(), r.ended))
            .collect()
    }

    #[test]
    fn pro_on_the_15th_then_max_on_the_31st() {
        for (since, start_day) in [("2026-12-15", 1), ("2026-12-15", 5), ("2026-06-15", 5)] {
            let mut data = budget(since, start_day);
            let max = plan("Max", 100_000, TODAY);
            let added = change_plan(&mut data, &["pro-1".into()], max, TODAY, 10).unwrap();
            assert_eq!((added.id.as_str(), added.series_version), ("pro-2", 2));
            assert_eq!(added.previous_entry_id.as_deref(), Some("pro-1"));
            assert_eq!(
                payments(&data, TODAY),
                ["Pro 12-15*", "Max 12-31"],
                "{since}"
            );

            // One payment of Max is enough.
            let ending = stop_entry(&mut data, "pro-2", TODAY, TODAY, 11).unwrap();
            assert_eq!(ending.not_charged, "2027-01-31");
            assert_eq!(payments(&data, TODAY), ["Pro 12-15*", "Max 12-31*"]);
            assert!(
                payments(&data, "2027-01-20")
                    .iter()
                    .all(|p| !p.contains("01-"))
            );
        }
    }

    #[test]
    fn stopping_keeps_what_was_paid() {
        let mut data = budget("2026-06-15", 5);
        data.entries[0].cancel_reminder = Some(CancelReminder {
            target_renewal_date: Some("2027-01-15".into()),
            lead_days: Some(3),
            remind_on_date: None,
            snoozed_until: None,
            note: None,
        });
        // From this period's payment.
        let options = stop_options(&data, "pro-1", "2026-12-05", TODAY).unwrap();
        assert_eq!(options.after_this.date, "2026-12-15");
        assert_eq!(options.after_this.not_charged, "2027-01-15");
        assert_eq!(options.after_next.date, "2027-01-15");
        // From an older one: the payments made since stay.
        let older = stop_options(&data, "pro-1", "2026-08-05", TODAY).unwrap();
        assert_eq!(older, options);
        // From one to come.
        let later = stop_options(&data, "pro-1", "2027-02-05", TODAY).unwrap();
        assert_eq!(later.after_this.date, "2027-02-15");

        let ending = stop_entry(&mut data, "pro-1", "2026-08-15", TODAY, 10).unwrap();
        assert_eq!(ending, options.after_this);
        assert_eq!(data.entries[0].end_date.as_deref(), Some("2027-01-14"));
        assert!(data.entries[0].cancel_reminder.is_none());
        assert_eq!(payments(&data, "2026-12-15"), ["Pro 12-15*"]);
        assert_eq!(payments(&data, "2026-11-15"), ["Pro 11-15"]);

        keep_renewing(&mut data, "pro-1", 11).unwrap();
        assert_eq!(payments(&data, "2027-01-15"), ["Pro 01-15"]);
    }

    #[test]
    fn a_date_between_two_payments_keeps_the_first() {
        let mut data = budget("2026-10-31", 1);
        let ending = stop_entry(&mut data, "pro-1", "2027-03-15", TODAY, 10).unwrap();
        assert_eq!(ending.date, "2027-02-28");
        assert_eq!(ending.not_charged, "2027-03-31");
        assert_eq!(data.entries[0].end_date.as_deref(), Some("2027-03-30"));
        assert_eq!(payments(&data, "2027-02-10"), ["Pro 02-28*"]);
        assert!(payments(&data, "2027-03-10").is_empty());
        // It can be put off again, and never ends before its first payment.
        stop_entry(&mut data, "pro-1", "2027-04-30", TODAY, 11).unwrap();
        assert_eq!(payments(&data, "2027-04-10"), ["Pro 04-30*"]);
        let mut later = budget("2027-03-10", 1);
        assert!(stop_entry(&mut later, "pro-1", "2027-02-01", TODAY, 10).is_err());
    }

    #[test]
    fn a_payment_made_early_is_not_taken_back() {
        let mut data = budget("2026-06-15", 5);
        pay_early(&mut data, "pro-1", "2027-01-05", "2026-12-28", false, 9).unwrap();
        let options = stop_options(&data, "pro-1", "2026-12-05", TODAY).unwrap();
        assert_eq!(options.after_this.date, "2027-01-15");

        let max = plan("Max", 100_000, TODAY);
        change_plan(&mut data, &["pro-1".into()], max, TODAY, 10).unwrap();
        assert_eq!(
            payments(&data, TODAY),
            ["Pro 12-15", "Pro 12-28*", "Max 12-31"]
        );
    }

    #[test]
    fn a_payment_on_the_day_of_the_change_is_replaced() {
        let mut data = budget("2026-10-31", 5);
        let max = plan("Max", 100_000, TODAY);
        let preview = preview_change_plan(&data, &["pro-1".into()], max.clone(), TODAY).unwrap();
        assert_eq!(preview.len(), 1);
        assert_eq!(preview[0].amount_minor, 100_000);
        assert_eq!(data.entries.len(), 1);
        change_plan(&mut data, &["pro-1".into()], max, TODAY, 10).unwrap();
        assert_eq!(payments(&data, TODAY), ["Max 12-31"]);
        assert_eq!(payments(&data, "2026-11-30"), ["Pro 11-30*"]);

        let mut new = budget(TODAY, 5);
        let max = plan("Max", 100_000, TODAY);
        assert!(change_plan(&mut new, &["pro-1".into()], max, TODAY, 10).is_err());
    }

    #[test]
    fn several_plans_can_be_replaced() {
        let mut data = budget("2026-06-15", 5);
        data.entries.push(plan("Team", 30_000, "2026-09-20"));
        let max = plan("Max", 100_000, TODAY);
        change_plan(
            &mut data,
            &["pro-1".into(), "team-1".into()],
            max,
            TODAY,
            10,
        )
        .unwrap();
        assert_eq!(
            payments(&data, TODAY),
            ["Pro 12-15*", "Team 12-20*", "Max 12-31"]
        );
        assert_eq!(payments(&data, "2027-01-20"), ["Max 01-31"]);
    }

    #[test]
    fn a_price_change_is_not_a_last_payment() {
        let mut data = budget("2026-06-15", 5);
        let patch = EntryPatch {
            amount_minor: Some(22_000),
            ..EntryPatch::default()
        };
        edit_entry_forward(&mut data, "pro-1", "2026-12-05", patch, String::new(), 10).unwrap();
        assert_eq!(payments(&data, "2026-11-15"), ["Pro 11-15"]);
        // Stopping from a payment of the older version stops the one that is running.
        stop_entry(&mut data, "pro-1", "2026-11-15", TODAY, 11).unwrap();
        assert_eq!(data.entries[1].end_date.as_deref(), Some("2027-01-14"));
        assert_eq!(payments(&data, TODAY), ["Pro 12-15*"]);
    }

    #[test]
    fn rules_stay_listed_until_their_end_date() {
        let mut data = budget("2026-06-15", 5);
        stop_entry(&mut data, "pro-1", "2026-12-15", TODAY, 10).unwrap();
        assert_eq!(rows(&data, "2027-01-14"), [("Pro".to_string(), false)]);
        assert_eq!(rows(&data, "2027-01-15"), [("Pro".to_string(), true)]);

        let mut data = budget("2026-06-15", 5);
        let max = plan("Max", 100_000, "2027-01-10");
        change_plan(&mut data, &["pro-1".into()], max, TODAY, 10).unwrap();
        assert!(rows(&data, TODAY).iter().all(|(_, ended)| !ended));
        assert!(rows(&data, "2027-01-10").contains(&("Pro".to_string(), true)));
    }

    #[test]
    fn changing_only_the_end_adds_no_version() {
        let mut data = budget("2026-06-15", 5);
        let patch = |amount| EntryPatch {
            name: Some("Claude".into()),
            subtitle: Some(Some("Pro".into())),
            category_id: Some("subscriptions".into()),
            amount_minor: Some(amount),
            date: Some("2026-12-15".into()),
            frequency_months: Some(1),
            end_date: Some(Some("2027-01-14".into())),
            total_months: None,
            cancel_reminder: Some(None),
            ..EntryPatch::default()
        };
        let edit = |data: &mut KagenData, amount, at| {
            edit_entry_forward(
                data,
                "pro-1",
                "2026-12-05",
                patch(amount),
                String::new(),
                at,
            )
        };
        edit(&mut data, 20_000, 10).unwrap();
        assert_eq!(data.entries.len(), 1);
        assert_eq!(payments(&data, TODAY), ["Pro 12-15*"]);
        // Nor does a reminder, on its own.
        let reminder = CancelReminder {
            target_renewal_date: Some("2027-01-15".into()),
            lead_days: Some(3),
            remind_on_date: None,
            snoozed_until: None,
            note: None,
        };
        let only_reminder = EntryPatch {
            cancel_reminder: Some(Some(reminder.clone())),
            ..patch(20_000)
        };
        edit_entry_forward(
            &mut data,
            "pro-1",
            "2026-12-05",
            only_reminder,
            String::new(),
            11,
        )
        .unwrap();
        assert_eq!(data.entries.len(), 1);
        assert_eq!(data.entries[0].cancel_reminder, Some(reminder));
        edit(&mut data, 22_000, 12).unwrap();
        assert_eq!(data.entries.len(), 2);
    }

    #[test]
    fn undo_puts_everything_back() {
        let mut data = budget("2026-06-15", 5);
        let before = data.entries.clone();
        let max = plan("Max", 100_000, TODAY);
        let added = change_plan(&mut data, &["pro-1".into()], max, TODAY, 10).unwrap();
        undo_plan_change(&mut data, before.clone(), Some(&added.id), 12);
        assert_eq!(data.entries.len(), 1);
        assert_eq!(
            (
                data.entries[0].end_date.as_ref(),
                data.entries[0].updated_at
            ),
            (None, 12)
        );
        assert_eq!(data.tombstones.len(), 1);
    }
}
