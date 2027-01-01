//! When money actually moves. A payment can be given another date than the one it is due on, and counts in the period of
//! that date. It is still known by the day it is due on, so editing, skipping and resetting find it, wherever periods
//! start.

use crate::date::LocalDate;
use crate::merge::record_tombstone;
use crate::model::{
    Entry, EntrySchedule, KagenData, PeriodOverride, TombstoneEntity, normalize_optional_text,
};
use crate::periods::{
    EntryPatch, OverridePatch, PeriodBounds, RawOccurrence, entry_index, expand_entry_occurrences,
    period_by_id, period_for_date, set_entry_override, split_rule,
};
use crate::projections::{OccurrenceView, resolve_period_occurrences};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

/// A payment nobody has confirmed yet, although it asks for it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Confirmation {
    Unconfirmed,
    /// The day it was due on is over.
    Overdue,
}

/// `date` is the day the payment is due on, or was put off to.
pub(crate) fn confirmation_of(
    raw: &RawOccurrence<'_>,
    ov: Option<&PeriodOverride>,
    date: &str,
    today_str: &str,
) -> Option<Confirmation> {
    let entry = raw.entry;
    let is_waiting = match ov.and_then(|o| o.confirmed) {
        Some(confirmed) => !confirmed,
        None => entry.confirm_from.as_deref().is_some_and(|from| {
            entry.schedule == EntrySchedule::OneTime || raw.date.as_str() >= from
        }),
    };
    if !is_waiting || raw.paused || ov.is_some_and(|o| o.skipped) || entry.kind.is_transfer() {
        return None;
    }
    Some(if date < today_str {
        Confirmation::Overdue
    } else {
        Confirmation::Unconfirmed
    })
}

/// What was changed for single payments, looked up by the entry and the day they are due on, and what day it is.
pub(crate) struct PaymentBook<'a> {
    by_id: HashMap<&'a str, &'a PeriodOverride>,
    dated: HashMap<&'a str, Vec<&'a PeriodOverride>>,
    today: String,
    current_period: Option<PeriodBounds>,
}

impl<'a> PaymentBook<'a> {
    pub fn new(data: &'a KagenData, today_str: &str) -> Self {
        let mut dated: HashMap<&str, Vec<&PeriodOverride>> = HashMap::new();
        for ov in data
            .period_overrides
            .iter()
            .filter(|o| moved_to(o).is_some())
        {
            dated.entry(ov.entry_id.as_str()).or_default().push(ov);
        }
        Self {
            by_id: data
                .period_overrides
                .iter()
                .map(|o| (o.id.as_str(), o))
                .collect(),
            dated,
            today: today_str.to_string(),
            current_period: period_for_date(today_str, data).ok(),
        }
    }

    pub fn get(&self, entry_id: &str, due_date: &str) -> Option<&'a PeriodOverride> {
        self.by_id
            .get(PeriodOverride::make_id(entry_id, due_date).as_str())
            .copied()
    }
}

fn due_on(ov: &PeriodOverride) -> Option<LocalDate> {
    LocalDate::parse(ov.due_date.as_deref()?).ok()
}

/// The date someone gave this payment, if it is a real one.
fn moved_to(ov: &PeriodOverride) -> Option<LocalDate> {
    LocalDate::parse(ov.date.as_deref()?).ok()
}

/// A payment, with what was changed for it alone.
pub(crate) struct Payment<'a> {
    pub raw: RawOccurrence<'a>,
    pub ov: Option<&'a PeriodOverride>,
    /// The day the money moves, or should have.
    pub date: LocalDate,
    pub confirmation: Option<Confirmation>,
    /// The period it counts in.
    pub period_id: String,
}

/// Every payment of `entry` dated until `up_to`, including those due later but paid early.
pub(crate) fn payments_through<'a>(
    entry: &'a Entry,
    data: &'a KagenData,
    book: &PaymentBook<'a>,
    up_to: LocalDate,
) -> Vec<Payment<'a>> {
    let mut horizon = up_to;
    for ov in book.dated.get(entry.id.as_str()).into_iter().flatten() {
        if moved_to(ov).is_some_and(|date| date <= up_to)
            && let Some(due) = due_on(ov)
        {
            horizon = horizon.max(due);
        }
    }
    let mut payments = Vec::new();
    for raw in expand_entry_occurrences(entry, data, horizon) {
        let ov = book.get(&entry.id, &raw.date);
        let moved = ov.and_then(moved_to);
        let Some(date) = moved.or_else(|| LocalDate::parse(&raw.date).ok()) else {
            continue;
        };
        if date > up_to {
            continue;
        }
        let iso = date.format_iso();
        let confirmation = confirmation_of(&raw, ov, &iso, &book.today);
        // What is still owed when its period ends follows into the current one until it is dealt with.
        let carried = book
            .current_period
            .as_ref()
            .filter(|current| confirmation == Some(Confirmation::Overdue) && iso < current.start);
        let period_id = match carried {
            Some(current) => current.id.clone(),
            None if moved.is_some() => match period_for_date(&iso, data) {
                Ok(period) => period.id,
                Err(_) => continue,
            },
            None => raw.period_id.clone(),
        };
        payments.push(Payment {
            raw,
            ov,
            date,
            confirmation,
            period_id,
        });
    }
    payments
}

/// Payments whose day has passed without anyone confirming them, oldest first.
pub fn compute_overdue(data: &KagenData, today_str: &str) -> Result<Vec<OccurrenceView>, String> {
    let current = period_for_date(today_str, data)?;
    let mut rows = resolve_period_occurrences(data, &current, today_str);
    rows.retain(|row| row.confirmation == Some(Confirmation::Overdue));
    Ok(rows)
}

/// Records that the money moved on `paid_on`, and how much when it differs.
pub fn confirm_payment(
    data: &mut KagenData,
    entry_id: &str,
    due: &str,
    paid_on: &str,
    amount_minor: Option<i64>,
    now_ms: u64,
) -> Result<(), String> {
    LocalDate::parse(paid_on)?;
    let entry = find_entry(data, entry_id)?;
    if entry.schedule == EntrySchedule::OneTime {
        entry.date = paid_on.to_string();
        entry.amount_minor = amount_minor.unwrap_or(entry.amount_minor);
        entry.confirm_from = None;
        entry.updated_at = now_ms;
        return Ok(());
    }
    let usual_amount = entry.amount_minor;
    check_payment(data, entry_id, due)?;
    let patch = OverridePatch {
        date: Some((paid_on != due).then(|| paid_on.to_string())),
        amount_minor: amount_minor.map(|amount| (amount != usual_amount).then_some(amount)),
        confirmed: Some(Some(true)),
        ..OverridePatch::default()
    };
    set_entry_override(data, entry_id, due, patch, now_ms)?;
    Ok(())
}

/// Makes a single payment wait for confirmation, put off to `until` when that is given.
pub fn expect_payment_late(
    data: &mut KagenData,
    entry_id: &str,
    due: &str,
    until: Option<&str>,
    now_ms: u64,
) -> Result<(), String> {
    if let Some(date) = until {
        LocalDate::parse(date)?;
    }
    let entry = find_entry(data, entry_id)?;
    if entry.kind.is_transfer() {
        return Err("Transfers don't need confirmation.".to_string());
    }
    if entry.schedule == EntrySchedule::OneTime {
        if let Some(date) = until {
            entry.date = date.to_string();
        }
        entry.confirm_from = Some(entry.date.clone());
        entry.updated_at = now_ms;
        return Ok(());
    }
    check_payment(data, entry_id, due)?;
    let patch = OverridePatch {
        date: until.map(|date| (date != due).then(|| date.to_string())),
        confirmed: Some(Some(false)),
        ..OverridePatch::default()
    };
    set_entry_override(data, entry_id, due, patch, now_ms)?;
    Ok(())
}

fn find_entry<'a>(data: &'a mut KagenData, entry_id: &str) -> Result<&'a mut Entry, String> {
    data.entries
        .iter_mut()
        .find(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))
}

/// Fails when the rule has no payment due on this day, or only a paused one.
pub(crate) fn check_payment(data: &KagenData, entry_id: &str, due: &str) -> Result<(), String> {
    let entry = data
        .entries
        .iter()
        .find(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))?;
    expand_entry_occurrences(entry, data, LocalDate::parse(due)?)
        .iter()
        .any(|raw| raw.date == due && !raw.paused)
        .then_some(())
        .ok_or_else(|| "This payment no longer exists.".to_string())
}

/// When the payment of this period is due by the rule.
pub(crate) fn due_date_in(
    data: &KagenData,
    entry_id: &str,
    period_id: &str,
) -> Result<String, String> {
    let entry = data
        .entries
        .iter()
        .find(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))?;
    let end = LocalDate::parse(&period_by_id(period_id, data)?.end)?;
    expand_entry_occurrences(entry, data, end)
        .into_iter()
        .find(|raw| raw.period_id == period_id && !raw.paused)
        .map(|raw| raw.date)
        .ok_or_else(|| "This payment no longer exists.".to_string())
}

/// The first day any money moves.
pub(crate) fn earliest_payment_date(data: &KagenData) -> Option<LocalDate> {
    let entries = data
        .entries
        .iter()
        .filter_map(|e| LocalDate::parse(&e.date).ok());
    entries
        .chain(data.period_overrides.iter().filter_map(moved_to))
        .min()
}

/// Whether the payment due on this day was made before `date`, so a pause starting then comes too late for it.
pub(crate) fn is_paid_before(data: &KagenData, entry_id: &str, due: &str, date: &str) -> bool {
    data.period_overrides.iter().any(|ov| {
        ov.entry_id == entry_id
            && ov.due_date.as_deref() == Some(due)
            && moved_to(ov).is_some_and(|moved| moved.format_iso().as_str() < date)
    })
}

/// What paying early would do, shown before it is confirmed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EarlyPayment {
    pub due_date: String,
    /// The period the payment will count in.
    pub counts_in: PeriodBounds,
    pub changes_period: bool,
    /// When the next payment is due now, and when it would be if the following ones move too. Absent after the last one.
    pub next_due: Option<String>,
    pub next_due_if_shifted: Option<String>,
}

pub fn preview_early_payment(
    data: &KagenData,
    entry_id: &str,
    due_date: &str,
    pay_date: &str,
) -> Result<EarlyPayment, String> {
    let entry = data
        .entries
        .iter()
        .find(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))?;
    let pay = LocalDate::parse(pay_date)?;
    check_payment(data, entry_id, due_date)?;
    let due = LocalDate::parse(due_date)?;
    if pay >= due {
        return Err(format!("Pick a date before {}.", due.format_iso()));
    }
    let next = next_due(entry, data, due);
    let counts_in = period_for_date(pay_date, data)?;
    Ok(EarlyPayment {
        due_date: due.format_iso(),
        changes_period: counts_in.id != period_for_date(due_date, data)?.id,
        counts_in,
        next_due: next.map(LocalDate::format_iso),
        next_due_if_shifted: next.map(|next| shift_due(pay, due, next).format_iso()),
    })
}

fn next_due(entry: &Entry, data: &KagenData, after: LocalDate) -> Option<LocalDate> {
    if entry.schedule == EntrySchedule::OneTime {
        return None;
    }
    let step = entry.frequency_months.unwrap_or(1).max(1) as i32;
    // The next one is one step away, unless a pause comes first.
    [step, step + 12, 240].into_iter().find_map(|months| {
        expand_entry_occurrences(entry, data, after.add_months_clamped(months))
            .iter()
            .filter(|raw| !raw.paused)
            .filter_map(|raw| LocalDate::parse(&raw.date).ok())
            .find(|date| *date > after)
    })
}

/// Moves the next due date to the day this payment was made on. Whole months between paying and being due don't count,
/// so the schedule keeps its length: paying Jan 27 on Dec 28 only changes the 27th into the 28th. Three days of slack
/// make up for months of different lengths.
fn shift_due(pay: LocalDate, due: LocalDate, next: LocalDate) -> LocalDate {
    let mut whole_months = 0;
    while pay.add_months_clamped(whole_months + 1) <= due.add_days(3) {
        whole_months += 1;
    }
    let month_of = |d: LocalDate| d.year * 12 + i32::from(d.month);
    pay.add_months_clamped(whole_months + month_of(next) - month_of(due))
}

/// Records a payment as made on `pay_date`, before it is due. With `shift_following`, the next ones are due on that day
/// of the month from then on.
pub fn pay_early(
    data: &mut KagenData,
    entry_id: &str,
    due_date: &str,
    pay_date: &str,
    shift_following: bool,
    now_ms: u64,
) -> Result<(), String> {
    let preview = preview_early_payment(data, entry_id, due_date, pay_date)?;
    let entry = find_entry(data, entry_id)?;
    if entry.schedule == EntrySchedule::OneTime {
        entry.date = pay_date.to_string();
        entry.confirm_from = None;
        entry.updated_at = now_ms;
        return Ok(());
    }

    if shift_following
        && let (Some(next), Some(shifted)) = (&preview.next_due, &preview.next_due_if_shifted)
    {
        let split_on = LocalDate::parse(&preview.due_date)?.next_day();
        let first = LocalDate::parse(shifted)?;
        let idx = entry_index(data, entry_id)?;
        let successor = split_rule(
            data,
            idx,
            split_on,
            first,
            EntryPatch::default(),
            String::new(),
            None,
            now_ms,
        )?;
        // A reminder set for the next payment follows it to its new day.
        if let Some(entry) = data.entries.iter_mut().find(|e| e.id == successor.id)
            && let Some(reminder) = entry.cancel_reminder.as_mut()
            && reminder.target_renewal_date.as_ref() == Some(next)
        {
            reminder.target_renewal_date = Some(shifted.clone());
        }
    }
    let patch = OverridePatch {
        date: Some(Some(pay_date.to_string())),
        confirmed: Some(Some(true)),
        ..OverridePatch::default()
    };
    set_entry_override(data, entry_id, due_date, patch, now_ms)?;
    Ok(())
}

/// The days `rule` has a payment on in this stretch, paused or not.
fn rule_dates(rule: &Entry, from: LocalDate, until: LocalDate) -> Vec<LocalDate> {
    let Ok(anchor) = LocalDate::parse(&rule.date) else {
        return Vec::new();
    };
    let end = rule
        .end_date
        .as_deref()
        .and_then(|end| LocalDate::parse(end).ok());
    let until = end.map_or(until, |end| end.min(until));
    let in_reach = |date: &LocalDate| *date >= from && *date <= until;
    if rule.schedule == EntrySchedule::OneTime {
        return Some(anchor).filter(in_reach).into_iter().collect();
    }
    let step = rule.frequency_months.unwrap_or(1).max(1) as i32;
    let months_to = |date: LocalDate| {
        (date.year - anchor.year) * 12 + i32::from(date.month) - i32::from(anchor.month)
    };
    (months_to(from).max(0)..=months_to(until))
        .filter(|months| months % step == 0)
        .map(|months| anchor.add_months_clamped(months))
        .filter(in_reach)
        .collect()
}

/// The days `rule` has a payment on in this period.
fn rule_dates_in(rule: &Entry, period: &PeriodBounds) -> Vec<String> {
    match (
        LocalDate::parse(&period.start),
        LocalDate::parse(&period.end),
    ) {
        (Ok(start), Ok(end)) => rule_dates(rule, start, end)
            .into_iter()
            .map(LocalDate::format_iso)
            .collect(),
        _ => Vec::new(),
    }
}

pub(crate) fn is_rule_date(rule: &Entry, date: &str) -> bool {
    LocalDate::parse(date).is_ok_and(|date| !rule_dates(rule, date, date).is_empty())
}

/// Ties every change for a single payment to the day that payment is due on. That is where they are, except for those
/// saved by period until version 8, and those whose rule got another day since, here or on another device: they go to the
/// payment in the same period. Of two for one payment, the newer one stays. One that matches no payment is left alone and
/// changes nothing.
///
/// Timestamps stay as they are, so every device comes to the same result.
pub fn tie_changes_to_payments(data: &mut KagenData) {
    let rules: HashMap<&str, &Entry> = data.entries.iter().map(|e| (e.id.as_str(), e)).collect();
    let is_tied = |ov: &PeriodOverride| {
        let rule = rules.get(ov.entry_id.as_str());
        ov.due_date
            .as_deref()
            .is_some_and(|due| rule.is_none_or(|rule| is_rule_date(rule, due)))
    };
    let (tied, mut loose): (Vec<_>, Vec<_>) =
        data.period_overrides.iter().partition(|o| is_tied(o));
    if loose.is_empty() {
        return;
    }
    // Whatever order they are saved in, each device gives the same days to the same ones.
    loose.sort_by(|a, b| a.id.cmp(&b.id));
    let mut saved_at: HashMap<String, u64> =
        tied.iter().map(|o| (o.id.clone(), o.updated_at)).collect();
    let mut placed: HashMap<String, (String, PeriodOverride)> = HashMap::new();
    for ov in loose {
        let Some(rule) = rules.get(ov.entry_id.as_str()) else {
            continue;
        };
        for due in days_meant_by(ov, rule, data) {
            let id = PeriodOverride::make_id(&ov.entry_id, &due);
            if saved_at.get(&id).is_some_and(|at| *at >= ov.updated_at) {
                continue;
            }
            saved_at.insert(id.clone(), ov.updated_at);
            let moved = PeriodOverride {
                id: id.clone(),
                due_date: Some(due),
                period_id: None,
                ..ov.clone()
            };
            placed.insert(id, (ov.id.clone(), moved));
        }
    }

    let mut moves: HashMap<String, Vec<PeriodOverride>> = HashMap::new();
    let replaced: HashSet<String> = placed.keys().cloned().collect();
    for (_, (from, moved)) in placed {
        moves.entry(from).or_default().push(moved);
    }
    for ov in std::mem::take(&mut data.period_overrides) {
        if let Some(mut moved) = moves.remove(&ov.id) {
            moved.sort_by(|a, b| a.id.cmp(&b.id));
            data.period_overrides.extend(moved);
            record_tombstone(data, TombstoneEntity::PeriodOverride, ov.id, ov.updated_at);
        } else if !replaced.contains(&ov.id) {
            data.period_overrides.push(ov);
        }
    }
}

/// The payments of `rule` a change was made for, when it isn't tied to one of its days: each one of the period it was
/// saved under, or the closest one in the same period as the day it was tied to.
fn days_meant_by(ov: &PeriodOverride, rule: &Entry, data: &KagenData) -> Vec<String> {
    if let Some(due) = &ov.due_date {
        let (Ok(period), Some(day)) = (period_for_date(due, data), due_on(ov)) else {
            return Vec::new();
        };
        let distance = |date: &String| {
            LocalDate::parse(date).map_or(i64::MAX, |date| day.days_until(date).abs())
        };
        return rule_dates_in(rule, &period)
            .into_iter()
            .min_by_key(distance)
            .into_iter()
            .collect();
    }
    match ov
        .period_id
        .as_deref()
        .map(|id| (id, period_by_id(id, data)))
    {
        Some((id, Ok(period))) if period.id == id => rule_dates_in(rule, &period),
        _ => Vec::new(),
    }
}

/// The same for what was reset until version 8, or another device that hasn't heard of it would bring it back.
pub(crate) fn tie_resets_to_payments(data: &mut KagenData) {
    let mut resets = Vec::new();
    for tombstone in &data.tombstones {
        if tombstone.entity == TombstoneEntity::PeriodOverride
            && let Some((entry_id, period_id)) = tombstone.id.split_once("::")
            && let Some(rule) = data.entries.iter().find(|e| e.id == entry_id)
            && let Ok(period) = period_by_id(period_id, data)
            && period.id == period_id
        {
            for due in rule_dates_in(rule, &period) {
                resets.push((
                    PeriodOverride::make_id(entry_id, &due),
                    tombstone.deleted_at,
                ));
            }
        }
    }
    for (id, deleted_at) in resets {
        record_tombstone(data, TombstoneEntity::PeriodOverride, id, deleted_at);
    }
}

/// Forgets what is the same as the rule's own, so a later change of the rule reaches this payment too. A payment that
/// was made or put off keeps its day.
pub(crate) fn keep_only_changes(ov: &mut PeriodOverride, rule: &Entry) {
    if ov.name.as_ref() == Some(&rule.name) {
        ov.name = None;
    }
    if ov.subtitle.is_some()
        && normalize_optional_text(ov.subtitle.clone())
            == normalize_optional_text(rule.subtitle.clone())
    {
        ov.subtitle = None;
    }
    if ov.category_id.as_ref() == Some(&rule.category_id) {
        ov.category_id = None;
    }
    if ov.amount_minor == Some(rule.amount_minor) {
        ov.amount_minor = None;
    }
    if ov.confirmed.is_none() && ov.date == ov.due_date {
        ov.date = None;
    }
}

/// Brings what was changed for single payments of `old` over to the rule they now belong to, for those due on `from` or
/// later. `to` is its new version, or the same rule when it was changed in place. `edited_in` is the period someone edited
/// the rule from: the edit wins there, and only a payment that was made or put off stays one.
pub(crate) fn hand_over_changes(
    data: &mut KagenData,
    old: &Entry,
    to: &str,
    from: &str,
    edited_in: Option<&PeriodBounds>,
    now_ms: u64,
) {
    let handed: Vec<(String, PeriodOverride)> = data
        .period_overrides
        .iter()
        .filter(|ov| ov.entry_id == old.id)
        .filter_map(|ov| Some((ov, ov.due_date.as_deref().filter(|due| *due >= from)?)))
        .map(|(ov, due)| {
            let mut kept = ov.clone();
            if edited_in.is_some_and(|p| p.start.as_str() <= due && due <= p.end.as_str()) {
                kept.skipped = false;
                kept.name = None;
                kept.subtitle = None;
                kept.category_id = None;
                kept.amount_minor = None;
                kept.date = kept.date.filter(|_| ov.confirmed.is_some());
            } else {
                keep_only_changes(&mut kept, old);
            }
            kept.id = PeriodOverride::make_id(to, due);
            kept.entry_id = to.to_string();
            (ov.id.clone(), kept)
        })
        .collect();
    for (id, mut kept) in handed {
        let Some(index) = data.period_overrides.iter().position(|ov| ov.id == id) else {
            continue;
        };
        if data.period_overrides[index] == kept {
            continue;
        }
        data.period_overrides.remove(index);
        if kept.id != id || kept.is_empty() {
            record_tombstone(data, TombstoneEntity::PeriodOverride, id, now_ms);
        }
        if !kept.is_empty() {
            kept.stamp_in_bulk(now_ms);
            data.period_overrides.push(kept);
        }
    }
    // The rule may have another day now.
    tie_changes_to_payments(data);
}

/// The same actions for tests that are about periods with one payment each, which name it by its period.
#[cfg(test)]
pub(crate) mod by_period {
    use super::*;

    fn due(data: &KagenData, entry_id: &str, period_id: &str) -> String {
        let rule = data.entries.iter().find(|e| e.id == entry_id);
        let period = period_by_id(period_id, data).unwrap();
        rule.and_then(|rule| rule_dates_in(rule, &period).into_iter().next())
            .unwrap_or_else(|| period_id.to_string())
    }

    pub fn set_entry_override(
        data: &mut KagenData,
        entry_id: &str,
        period_id: &str,
        patch: OverridePatch,
        now_ms: u64,
    ) -> Result<PeriodOverride, String> {
        let due = due(data, entry_id, period_id);
        super::set_entry_override(data, entry_id, &due, patch, now_ms)
    }

    pub fn confirm_payment(
        data: &mut KagenData,
        entry_id: &str,
        period_id: &str,
        paid_on: &str,
        amount_minor: Option<i64>,
        now_ms: u64,
    ) -> Result<(), String> {
        let due = due(data, entry_id, period_id);
        super::confirm_payment(data, entry_id, &due, paid_on, amount_minor, now_ms)
    }

    pub fn expect_payment_late(
        data: &mut KagenData,
        entry_id: &str,
        period_id: &str,
        until: Option<&str>,
        now_ms: u64,
    ) -> Result<(), String> {
        let due = due(data, entry_id, period_id);
        super::expect_payment_late(data, entry_id, &due, until, now_ms)
    }

    pub fn preview_early_payment(
        data: &KagenData,
        entry_id: &str,
        period_id: &str,
        pay_date: &str,
    ) -> Result<EarlyPayment, String> {
        super::preview_early_payment(data, entry_id, &due(data, entry_id, period_id), pay_date)
    }

    pub fn pay_early(
        data: &mut KagenData,
        entry_id: &str,
        period_id: &str,
        pay_date: &str,
        shift_following: bool,
        now_ms: u64,
    ) -> Result<(), String> {
        let due = due(data, entry_id, period_id);
        super::pay_early(data, entry_id, &due, pay_date, shift_following, now_ms)
    }

    pub fn stop_options(
        data: &KagenData,
        entry_id: &str,
        period_id: &str,
        today_str: &str,
    ) -> Result<crate::plans::StopOptions, String> {
        crate::plans::stop_options(data, entry_id, &due(data, entry_id, period_id), today_str)
    }
}

#[cfg(test)]
mod tests {
    use super::by_period::{
        confirm_payment, expect_payment_late, pay_early, preview_early_payment, set_entry_override,
    };
    use super::*;
    use crate::model::{CancelReminder, EntryKind};
    use crate::periods::{edit_entry_forward, pause_entry, shift_period};
    use crate::projections::{
        compute_entries_history, compute_insights, compute_period_summary, compute_radar,
        compute_recurring_rules,
    };
    use crate::savings::compute_savings;

    const TODAY: &str = "2026-12-28";

    /// Periods start on the 5th. A four-month plan from November 27, and a yearly bill due on March 2.
    fn budget() -> KagenData {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 5;
        data.entries = vec![
            entry(
                "plan",
                EntrySchedule::Instalment,
                "2026-11-27",
                None,
                Some(4),
            ),
            entry(
                "bill",
                EntrySchedule::Recurring,
                "2026-03-02",
                Some(12),
                None,
            ),
        ];
        data
    }

    fn entry(
        name: &str,
        schedule: EntrySchedule,
        date: &str,
        frequency_months: Option<u32>,
        total_months: Option<u32>,
    ) -> Entry {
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
            category_id: "other".into(),
            amount_minor: 10_000,
            date: date.into(),
            frequency_months,
            end_date: None,
            total_months,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 1,
        }
    }

    /// Date, instalment and due date of the plan's payments, one group per period from November on.
    fn plan(data: &KagenData) -> Vec<String> {
        let mut period = "2026-11-05".to_string();
        let mut out = Vec::new();
        for _ in 0..5 {
            let summary = compute_period_summary(data, &period, TODAY).unwrap();
            let rows: Vec<String> = summary
                .entries
                .iter()
                .filter(|e| e.name == "plan")
                .map(|e| {
                    let due = e.due_date.as_deref().map(|d| format!(" due {}", &d[5..]));
                    let mark = if e.paused { " paused" } else { "" };
                    format!(
                        "{} #{}{}{mark}",
                        &e.date[5..],
                        e.instalment_index.unwrap(),
                        due.unwrap_or_default()
                    )
                })
                .collect();
            out.push(rows.join(", "));
            period = shift_period(&period, 1, data).unwrap().id;
        }
        out
    }

    #[test]
    fn a_payment_counts_where_its_money_moves() {
        let mut data = budget();
        pay_early(&mut data, "plan-1", "2027-01-05", TODAY, false, 10).unwrap();
        assert_eq!(
            plan(&data),
            [
                "11-27 #1",
                "12-27 #2, 12-28 #3 due 01-27",
                "",
                "02-27 #4",
                ""
            ]
        );

        let december = compute_period_summary(&data, "2026-12-05", TODAY).unwrap();
        assert_eq!(december.total_planned_expenses_minor, 20_000);
        // The yearly bill and November are already paid.
        assert_eq!(december.safe_to_spend_minor, -40_000);
        assert_eq!(december.as_of_today_minor, -40_000);
        assert_eq!(
            december.balance_curve.last().unwrap().balance_minor,
            -40_000
        );
        assert_eq!(december.categories[0].amount_minor, 20_000);

        // January starts from there, and has nothing of its own.
        let january = compute_period_summary(&data, "2027-01-05", TODAY).unwrap();
        assert_eq!(january.starting_balance_minor, -40_000);
        assert_eq!(january.total_planned_expenses_minor, 0);

        let insights = compute_insights(&data, TODAY, 2).unwrap();
        assert_eq!(insights.points.last().unwrap().expense_minor, 20_000);
        let history = compute_entries_history(&data, TODAY, true).unwrap();
        let of = |id: &str| history.periods.iter().find(|p| p.period_id == id);
        assert_eq!(of("2026-12-05").unwrap().expense_minor, 20_000);
        assert!(of("2027-01-05").is_none());
    }

    #[test]
    fn a_late_payment_counts_in_the_next_period() {
        let mut data = budget();
        let late = OverridePatch {
            date: Some(Some("2027-01-08".into())),
            ..OverridePatch::default()
        };
        set_entry_override(&mut data, "plan-1", "2026-12-05", late, 10).unwrap();
        assert_eq!(
            plan(&data),
            [
                "11-27 #1",
                "",
                "01-08 #2 due 12-27, 01-27 #3",
                "02-27 #4",
                ""
            ]
        );
    }

    #[test]
    fn rules_and_radar_follow_the_money() {
        let mut data = budget();
        pay_early(&mut data, "plan-1", "2027-01-05", TODAY, false, 10).unwrap();
        let rules = compute_recurring_rules(&data, TODAY).unwrap();
        let rule = rules.iter().find(|r| r.name == "plan").unwrap();
        assert_eq!(rule.paid_instalments, Some(3));

        // The last one as well: the plan ends in December.
        pay_early(&mut data, "plan-1", "2027-02-05", TODAY, false, 11).unwrap();
        let radar = compute_radar(&data, "2026-12-05", TODAY).unwrap();
        let last = &radar.ending_instalments[0];
        assert_eq!(last.final_period_id.as_deref(), Some("2026-12-05"));
        let radar = compute_radar(&data, "2027-01-05", TODAY).unwrap();
        assert!(radar.ending_instalments.is_empty());

        // A renewal paid early makes room for the next one.
        assert_eq!(radar.renewals[0].date, "2027-03-02");
        pay_early(&mut data, "bill-1", "2027-02-05", "2026-12-20", false, 12).unwrap();
        assert!(
            compute_radar(&data, "2026-12-05", TODAY)
                .unwrap()
                .renewals
                .is_empty()
        );
    }

    #[test]
    fn following_payments_can_move_to_the_same_day() {
        let mut data = budget();
        // Due on the 27th, paid on January 8.
        let preview = preview_early_payment(&data, "plan-1", "2027-01-05", "2027-01-08").unwrap();
        assert!(!preview.changes_period);
        assert_eq!(preview.next_due.as_deref(), Some("2027-02-27"));
        assert_eq!(preview.next_due_if_shifted.as_deref(), Some("2027-02-08"));

        pay_early(&mut data, "plan-1", "2027-01-05", "2027-01-08", true, 10).unwrap();
        assert_eq!(
            plan(&data),
            ["11-27 #1", "12-27 #2", "01-08 #3 due 01-27", "02-08 #4", ""]
        );
        let total: u32 = data
            .entries
            .iter()
            .filter_map(|e| e.total_months)
            .max()
            .unwrap();
        assert_eq!(total, 4);
    }

    #[test]
    fn the_schedule_keeps_its_length() {
        let shifted = |pay: &str, due: &str, next: &str| {
            let date = |s: &str| LocalDate::parse(s).unwrap();
            shift_due(date(pay), date(due), date(next)).format_iso()
        };
        assert_eq!(
            shifted("2027-01-08", "2027-01-27", "2027-02-27"),
            "2027-02-08"
        );
        assert_eq!(
            shifted("2027-01-03", "2027-01-27", "2027-02-27"),
            "2027-02-03"
        );
        // A month early or more: only the day changes.
        assert_eq!(
            shifted("2026-12-28", "2027-01-27", "2027-02-27"),
            "2027-02-28"
        );
        assert_eq!(
            shifted("2026-12-20", "2027-01-27", "2027-02-27"),
            "2027-02-20"
        );
        // Across the end of a month, still five days early.
        assert_eq!(
            shifted("2026-12-28", "2027-01-02", "2027-02-02"),
            "2027-01-28"
        );
        // Every three months, and short months.
        assert_eq!(
            shifted("2027-01-08", "2027-01-27", "2027-04-27"),
            "2027-04-08"
        );
        assert_eq!(
            shifted("2027-01-30", "2027-01-31", "2027-02-28"),
            "2027-02-28"
        );
    }

    #[test]
    fn a_shift_can_move_the_next_payment_into_the_same_period() {
        // Paid on January 3, in the period before. The next one, on February 3, then belongs to January's.
        let mut data = budget();
        pay_early(&mut data, "plan-1", "2027-01-05", "2027-01-03", true, 10).unwrap();
        assert_eq!(
            plan(&data),
            [
                "11-27 #1",
                "12-27 #2, 01-03 #3 due 01-27",
                "02-03 #4",
                "",
                ""
            ]
        );
    }

    #[test]
    fn the_last_payment_has_nothing_to_shift() {
        let mut data = budget();
        let preview = preview_early_payment(&data, "plan-1", "2027-02-05", "2027-01-20").unwrap();
        assert_eq!(preview.next_due, None);
        assert!(preview.changes_period);
        assert_eq!(preview.counts_in.id, "2027-01-05");
        pay_early(&mut data, "plan-1", "2027-02-05", "2027-01-20", true, 10).unwrap();
        assert_eq!(data.entries.len(), 2);

        let late = preview_early_payment(&data, "plan-1", "2027-02-05", "2027-02-27");
        assert!(late.is_err());
    }

    #[test]
    fn a_reminder_follows_the_payment_it_was_set_for() {
        let mut data = budget();
        data.entries.push(entry(
            "sub",
            EntrySchedule::Recurring,
            "2026-11-20",
            Some(1),
            None,
        ));
        data.entries[2].cancel_reminder = Some(CancelReminder {
            target_renewal_date: Some("2027-02-20".into()),
            lead_days: Some(3),
            remind_on_date: None,
            snoozed_until: None,
            note: None,
        });
        pay_early(&mut data, "sub-1", "2027-01-05", "2027-01-10", true, 10).unwrap();
        assert!(data.entries[2].cancel_reminder.is_none());
        let reminder = data.entries[3].cancel_reminder.as_ref().unwrap();
        assert_eq!(reminder.target_renewal_date.as_deref(), Some("2027-02-10"));
    }

    #[test]
    fn a_payment_already_made_survives_later_changes() {
        // Pausing from the period it was due in.
        let mut data = budget();
        pay_early(&mut data, "plan-1", "2027-01-05", TODAY, false, 10).unwrap();
        pause_entry(&mut data, "plan-1", "2027-01-05", Some("2027-03-05"), 11).unwrap();
        assert_eq!(
            plan(&data),
            [
                "11-27 #1",
                "12-27 #2, 12-28 #3 due 01-27",
                "",
                "02-27 #4 paused",
                "03-27 #4"
            ]
        );

        // Editing the rule from that period on: it isn't counted twice, and takes the new amount.
        let mut data = budget();
        pay_early(&mut data, "plan-1", "2027-01-05", TODAY, false, 10).unwrap();
        let patch = EntryPatch {
            amount_minor: Some(12_000),
            ..EntryPatch::default()
        };
        edit_entry_forward(&mut data, "plan-1", "2027-01-05", patch, String::new(), 12).unwrap();
        assert_eq!(
            plan(&data),
            [
                "11-27 #1",
                "12-27 #2, 12-28 #3 due 01-27",
                "",
                "02-27 #4",
                ""
            ]
        );
        let december = compute_period_summary(&data, "2026-12-05", TODAY).unwrap();
        assert_eq!(december.total_planned_expenses_minor, 22_000);
        assert_eq!(data.tombstones.len(), 1);
    }

    #[test]
    fn savings_transfers_move_too() {
        let mut data = budget();
        data.entries.push(entry(
            "pot",
            EntrySchedule::Recurring,
            "2026-12-30",
            Some(1),
            None,
        ));
        data.entries[2].kind = EntryKind::TransferOut;
        data.entries[2].category_id = "savings".into();
        assert_eq!(
            compute_savings(&data, crate::accounts::FIRST_SAVINGS, TODAY)
                .unwrap()
                .as_of_today_minor,
            0
        );
        // January's, due after the period the savings are worked out for.
        pay_early(&mut data, "pot-1", "2027-01-05", "2026-12-27", false, 10).unwrap();
        assert_eq!(
            compute_savings(&data, crate::accounts::FIRST_SAVINGS, TODAY)
                .unwrap()
                .as_of_today_minor,
            10_000
        );
    }

    #[test]
    fn one_time_entries_just_change_their_date() {
        let mut data = budget();
        data.entries.push(entry(
            "coat",
            EntrySchedule::OneTime,
            "2027-01-10",
            None,
            None,
        ));
        pay_early(&mut data, "coat-1", "2027-01-05", TODAY, true, 10).unwrap();
        assert_eq!(data.entries[2].date, TODAY);
        assert!(data.period_overrides.is_empty());
    }

    /// Rent on the 8th and a salary on the 6th, both waiting for confirmation from December on.
    fn waiting() -> KagenData {
        let mut data = KagenData::empty();
        data.settings.default_start_day = 5;
        let mut rent = entry(
            "rent",
            EntrySchedule::Recurring,
            "2026-10-08",
            Some(1),
            None,
        );
        rent.confirm_from = Some("2026-12-05".into());
        let mut salary = entry(
            "salary",
            EntrySchedule::Recurring,
            "2026-12-06",
            Some(1),
            None,
        );
        salary.kind = EntryKind::Income;
        salary.amount_minor = 50_000;
        salary.confirm_from = Some("2026-12-05".into());
        data.entries = vec![rent, salary];
        data
    }

    /// Safe to Spend, As of Today and where the curve ends.
    fn totals(data: &KagenData, period: &str, today: &str) -> (i64, i64, i64) {
        let summary = compute_period_summary(data, period, today).unwrap();
        let end = summary.balance_curve.last().unwrap().balance_minor;
        (summary.safe_to_spend_minor, summary.as_of_today_minor, end)
    }

    /// Name, date and state of the rows of a period.
    fn states(data: &KagenData, period: &str, today: &str) -> Vec<String> {
        compute_period_summary(data, period, today)
            .unwrap()
            .entries
            .iter()
            .map(|e| match e.confirmation {
                Some(state) => format!("{} {} {state:?}", e.name, &e.date[5..]),
                None if e.confirmed => format!("{} {} confirmed", e.name, &e.date[5..]),
                None => format!("{} {}", e.name, &e.date[5..]),
            })
            .collect()
    }

    #[test]
    fn turning_it_on_leaves_the_past_alone() {
        // October and November were assumed paid, and stay so.
        assert_eq!(
            states(&waiting(), "2026-11-05", "2026-12-06"),
            ["rent 11-08"]
        );
        assert_eq!(totals(&waiting(), "2026-11-05", "2026-12-06").0, -20_000);
    }

    #[test]
    fn an_unconfirmed_bill_is_set_aside_until_it_is_paid() {
        let mut data = waiting();
        data.entries.remove(1);
        // Before, on and after its day: never in As of Today, always in Safe to Spend.
        for (today, state) in [
            ("2026-12-06", "Unconfirmed"),
            ("2026-12-08", "Unconfirmed"),
            ("2026-12-09", "Overdue"),
            ("2027-01-04", "Overdue"),
        ] {
            assert_eq!(
                states(&data, "2026-12-05", today),
                [format!("rent 12-08 {state}")]
            );
            assert_eq!(
                totals(&data, "2026-12-05", today),
                (-30_000, -20_000, -30_000),
                "{today}"
            );
        }
        let curve = compute_period_summary(&data, "2026-12-05", "2026-12-20")
            .unwrap()
            .balance_curve;
        let on = |day: &str| curve.iter().find(|p| p.date == day).unwrap().balance_minor;
        assert_eq!((on("2026-12-20"), on("2026-12-21")), (-20_000, -30_000));

        confirm_payment(&mut data, "rent-1", "2026-12-05", "2026-12-10", None, 9).unwrap();
        assert_eq!(
            states(&data, "2026-12-05", "2026-12-20"),
            ["rent 12-10 confirmed"]
        );
        assert_eq!(
            totals(&data, "2026-12-05", "2026-12-20"),
            (-30_000, -30_000, -30_000)
        );
    }

    #[test]
    fn late_income_never_looks_safe_to_spend() {
        let mut data = waiting();
        data.entries.remove(0);
        // Expected, then missing, then there.
        assert_eq!(
            totals(&data, "2026-12-05", "2026-12-06"),
            (50_000, 0, 50_000)
        );
        assert_eq!(totals(&data, "2026-12-05", "2026-12-07"), (0, 0, 0));
        confirm_payment(
            &mut data,
            "salary-1",
            "2026-12-05",
            "2026-12-09",
            Some(48_000),
            9,
        )
        .unwrap();
        assert_eq!(
            totals(&data, "2026-12-05", "2026-12-10"),
            (48_000, 48_000, 48_000)
        );
        // The usual amount again: nothing is changed for this one.
        confirm_payment(
            &mut data,
            "salary-1",
            "2026-12-05",
            "2026-12-06",
            Some(50_000),
            10,
        )
        .unwrap();
        let ov = &data.period_overrides[0];
        assert_eq!((ov.amount_minor, ov.date.as_deref()), (None, None));
    }

    #[test]
    fn what_is_still_owed_follows_into_the_current_period() {
        let mut data = waiting();
        let today = "2027-01-07";
        assert!(states(&data, "2026-12-05", today).is_empty());
        assert_eq!(
            states(&data, "2027-01-05", today),
            [
                "salary 12-06 Overdue",
                "rent 12-08 Overdue",
                "salary 01-06 Overdue",
                "rent 01-08 Unconfirmed"
            ]
        );
        // January starts from what the bank has, with both rents set aside and no salary.
        let january = compute_period_summary(&data, "2027-01-05", today).unwrap();
        assert_eq!(january.starting_balance_minor, -20_000);
        assert_eq!(
            totals(&data, "2027-01-05", today),
            (-40_000, -20_000, -40_000)
        );
        let overdue = compute_overdue(&data, today).unwrap();
        assert_eq!(overdue.len(), 3);
        assert_eq!(overdue[1].period_id, "2026-12-05");

        // It turns out December's rent was paid on December 30: it goes back there.
        confirm_payment(&mut data, "rent-1", "2026-12-05", "2026-12-30", None, 9).unwrap();
        assert_eq!(states(&data, "2026-12-05", today), ["rent 12-30 confirmed"]);
        let january = compute_period_summary(&data, "2027-01-05", today).unwrap();
        assert_eq!(january.starting_balance_minor, -30_000);
        assert_eq!(january.safe_to_spend_minor, -40_000);
    }

    #[test]
    fn skipping_or_pausing_settles_it() {
        let today = "2027-01-07";
        let mut data = waiting();
        data.entries.remove(1);
        let skip = OverridePatch {
            skipped: Some(true),
            ..OverridePatch::default()
        };
        set_entry_override(&mut data, "rent-1", "2026-12-05", skip, 9).unwrap();
        assert!(compute_overdue(&data, today).unwrap().is_empty());
        assert_eq!(states(&data, "2026-12-05", today), ["rent 12-08"]);

        let mut data = waiting();
        data.entries.remove(1);
        pause_entry(&mut data, "rent-1", "2026-12-05", Some("2027-01-05"), 9).unwrap();
        assert!(compute_overdue(&data, today).unwrap().is_empty());
    }

    #[test]
    fn a_single_payment_can_be_put_off() {
        let mut data = budget();
        // Due December 27, and put off to January 8, in the next period.
        expect_payment_late(&mut data, "plan-1", "2026-12-05", Some("2027-01-08"), 9).unwrap();
        assert_eq!(
            states(&data, "2027-01-05", TODAY),
            ["plan 01-08 Unconfirmed", "plan 01-27"]
        );
        assert_eq!(
            states(&data, "2027-01-05", "2027-01-09")[0],
            "plan 01-08 Overdue"
        );

        // Without a date, it is overdue as soon as its own day is over.
        expect_payment_late(&mut data, "plan-1", "2027-01-05", None, 10).unwrap();
        assert_eq!(
            states(&data, "2027-01-05", "2027-01-27")[1],
            "plan 01-27 Unconfirmed"
        );
        assert_eq!(
            states(&data, "2027-01-05", "2027-01-28")[1],
            "plan 01-27 Overdue"
        );
        let rules = compute_recurring_rules(&data, "2027-01-28").unwrap();
        let rule = rules.iter().find(|r| r.name == "plan").unwrap();
        assert_eq!(rule.paid_instalments, Some(1));

        data.entries[0].kind = EntryKind::TransferOut;
        assert!(expect_payment_late(&mut data, "plan-1", "2027-02-05", None, 11).is_err());
    }

    #[test]
    fn one_time_entries_wait_whatever_their_date() {
        let mut data = KagenData::empty();
        data.entries = vec![entry(
            "coat",
            EntrySchedule::OneTime,
            "2026-12-10",
            None,
            None,
        )];
        expect_payment_late(&mut data, "coat-1", "2026-12-01", Some("2027-01-15"), 9).unwrap();
        assert_eq!(data.entries[0].date, "2027-01-15");
        data.entries[0].date = "2026-12-20".into();
        assert_eq!(compute_overdue(&data, "2027-01-07").unwrap().len(), 1);
        confirm_payment(
            &mut data,
            "coat-1",
            "2027-01-01",
            "2027-01-07",
            Some(9_000),
            10,
        )
        .unwrap();
        assert_eq!(data.entries[0].amount_minor, 9_000);
        assert_eq!(states(&data, "2027-01-01", "2027-01-07"), ["coat 01-07"]);
    }

    #[test]
    fn a_new_version_of_the_rule_keeps_what_was_confirmed() {
        let mut data = waiting();
        data.entries.remove(1);
        confirm_payment(&mut data, "rent-1", "2026-12-05", "2026-12-08", None, 9).unwrap();
        let patch = EntryPatch {
            amount_minor: Some(12_000),
            ..EntryPatch::default()
        };
        edit_entry_forward(&mut data, "rent-1", "2026-12-05", patch, String::new(), 10).unwrap();
        assert_eq!(
            states(&data, "2026-12-05", "2026-12-20"),
            ["rent 12-08 confirmed"]
        );
        assert_eq!(
            states(&data, "2027-01-05", "2027-01-06"),
            ["rent 01-08 Unconfirmed"]
        );
        assert_eq!(totals(&data, "2026-12-05", "2026-12-20").1, -32_000);
    }

    #[test]
    fn paying_early_confirms() {
        let mut data = waiting();
        data.entries.remove(1);
        pay_early(&mut data, "rent-1", "2027-01-05", "2026-12-20", false, 9).unwrap();
        assert_eq!(
            states(&data, "2026-12-05", "2026-12-20"),
            ["rent 12-08 Overdue", "rent 12-20 confirmed"]
        );
    }
}

/// Changes belong to a payment, wherever periods start.
#[cfg(test)]
mod tied_change_tests {
    use super::*;
    use crate::merge::merge_data;
    use crate::model::EntryKind;
    use crate::periods::{
        NudgePeriodMode, StartDayScope, nudge_period_start_with_mode, shift_period,
        update_default_start_day_with_scope,
    };
    use crate::projections::compute_period_summary;
    use crate::storage::{parse_budget, serialize_budget};
    use serde_json::{Value, json};

    const TODAY: &str = "2027-02-10";

    fn rule(name: &str, date: &str) -> Entry {
        Entry {
            id: format!("{name}-1"),
            series_id: name.into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule: EntrySchedule::Recurring,
            name: name.into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "other".into(),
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
            updated_at: 1,
        }
    }

    fn skip() -> OverridePatch {
        OverridePatch {
            skipped: Some(true),
            ..OverridePatch::default()
        }
    }

    /// One of everything that can happen to a single payment, in February and March.
    fn budget(start_day: u8) -> KagenData {
        let mut data = KagenData::empty();
        data.settings.default_start_day = start_day;
        let bills = ["skip", "edit", "early", "paid", "late"];
        data.entries = bills.map(|name| rule(name, "2026-11-20")).into();
        data.entries.push(rule("rent", "2026-11-02"));
        for name in ["paid", "late"] {
            let entry = find_entry(&mut data, &format!("{name}-1")).unwrap();
            entry.date = "2026-11-07".into();
            entry.confirm_from = Some("2027-02-01".into());
        }
        let amount = OverridePatch {
            amount_minor: Some(Some(50_000)),
            ..OverridePatch::default()
        };
        set_entry_override(&mut data, "skip-1", "2027-03-20", skip(), 5).unwrap();
        set_entry_override(&mut data, "edit-1", "2027-03-20", amount, 5).unwrap();
        pay_early(&mut data, "early-1", "2027-03-20", "2027-02-08", false, 5).unwrap();
        confirm_payment(&mut data, "paid-1", "2027-02-07", "2027-02-09", None, 5).unwrap();
        expect_payment_late(&mut data, "late-1", "2027-02-07", Some("2027-02-27"), 5).unwrap();
        data
    }

    /// Every payment from December to June, with what was changed for it, whatever period it is in.
    fn payments(data: &KagenData) -> Vec<String> {
        let mut rows = Vec::new();
        let mut period = period_for_date("2026-12-15", data).unwrap();
        for _ in 0..9 {
            for o in resolve_period_occurrences(data, &period, TODAY) {
                let due = o.due_date.as_deref().unwrap_or(&o.date).to_string();
                let state = (o.skipped, o.confirmed, o.confirmation, o.amount_minor);
                rows.push((o.name.clone(), due, format!("{} {state:?}", o.date)));
            }
            period = shift_period(&period.id, 1, data).unwrap();
        }
        rows.retain(|(_, due, _)| ("2027-01-01".."2027-06-01").contains(&due.as_str()));
        rows.sort();
        rows.into_iter()
            .map(|(name, due, state)| format!("{name} {due}: {state}"))
            .collect()
    }

    fn balance_today(data: &KagenData) -> i64 {
        let period = period_for_date(TODAY, data).unwrap();
        compute_period_summary(data, &period.id, TODAY)
            .unwrap()
            .as_of_today_minor
    }

    fn reopened(data: &KagenData) -> KagenData {
        parse_budget(&serialize_budget(data, false).unwrap()).unwrap()
    }

    #[test]
    fn a_new_start_day_forgets_nothing() {
        let scopes = [
            StartDayScope::CurrentAndFuture,
            StartDayScope::NextPeriodOnward,
            StartDayScope::AllPeriods,
        ];
        for (from, to) in [(1, 5), (5, 1), (1, 25), (25, 8), (10, 11), (28, 2)] {
            for scope in scopes {
                let mut data = budget(from);
                let before = payments(&data);
                assert_eq!(before.iter().filter(|row| row.contains("true")).count(), 3);
                let balance = balance_today(&data);
                update_default_start_day_with_scope(&mut data, TODAY, to, scope, 10).unwrap();
                assert_eq!(payments(&data), before, "{from} to {to}, {scope:?}");
                assert_eq!(balance_today(&data), balance, "{from} to {to}, {scope:?}");
                assert_eq!(reopened(&data), data);
                // And back again.
                update_default_start_day_with_scope(&mut data, TODAY, from, scope, 11).unwrap();
                assert_eq!(payments(&data), before);
            }
        }
    }

    #[test]
    fn running_the_setup_again_forgets_nothing() {
        let mut data = budget(1);
        let (before, balance) = (payments(&data), balance_today(&data));
        let choices = crate::setup::SetupChoices {
            start_day: Some(25),
            ..Default::default()
        };
        crate::setup::apply_setup(&mut data, choices, TODAY, 1_800_000_000_000, false).unwrap();
        assert_eq!(data.settings.default_start_day, 25);
        assert_eq!(payments(&data), before);
        assert_eq!(balance_today(&data), balance);
    }

    #[test]
    fn moving_one_start_forgets_nothing_either() {
        for mode in [
            NudgePeriodMode::ShiftFullPeriod,
            NudgePeriodMode::OneOffStartOnly,
        ] {
            for start in ["2027-01-25", "2027-02-03", "2027-02-12"] {
                let mut data = budget(1);
                let (before, balance) = (payments(&data), balance_today(&data));
                nudge_period_start_with_mode(&mut data, "2027-02-01", start, mode, 10).unwrap();
                assert_eq!(payments(&data), before, "{start}, {mode:?}");
                assert_eq!(balance_today(&data), balance, "{start}, {mode:?}");
            }
        }
    }

    #[test]
    fn two_payments_in_one_period_are_told_apart() {
        let mut data = budget(1);
        nudge_period_start_with_mode(
            &mut data,
            "2027-02-01",
            "2027-02-04",
            NudgePeriodMode::ShiftFullPeriod,
            10,
        )
        .unwrap();
        let rent = |data: &KagenData| -> Vec<(String, bool, i64)> {
            let january = period_by_id("2027-01-01", data).unwrap();
            resolve_period_occurrences(data, &january, TODAY)
                .into_iter()
                .filter(|o| o.name == "rent")
                .map(|o| (o.date, o.skipped, o.amount_minor))
                .collect()
        };
        set_entry_override(&mut data, "rent-1", "2027-02-02", skip(), 11).unwrap();
        let (first, second) = ("2027-01-02".to_string(), "2027-02-02".to_string());
        assert_eq!(
            rent(&data),
            [
                (first.clone(), false, 10_000),
                (second.clone(), true, 10_000)
            ]
        );

        // Editing the rule from this period on is meant for both, and leaves the next ones alone.
        set_entry_override(&mut data, "rent-1", "2027-04-02", skip(), 12).unwrap();
        let patch = EntryPatch {
            amount_minor: Some(12_000),
            ..EntryPatch::default()
        };
        crate::periods::edit_entry_forward(
            &mut data,
            "rent-1",
            "2027-01-01",
            patch,
            String::new(),
            13,
        )
        .unwrap();
        assert_eq!(
            rent(&data),
            [(first, false, 12_000), (second, false, 12_000)]
        );
        let april = period_for_date("2027-04-02", &data).unwrap();
        let rows = resolve_period_occurrences(&data, &april, TODAY);
        assert!(rows.iter().any(|o| o.name == "rent" && o.skipped));
    }

    #[test]
    fn a_device_that_missed_the_new_start_day_loses_nothing() {
        let mut here = budget(1);
        update_default_start_day_with_scope(
            &mut here,
            TODAY,
            5,
            StartDayScope::CurrentAndFuture,
            10,
        )
        .unwrap();
        let mut there = budget(1);
        set_entry_override(&mut there, "rent-1", "2027-04-02", skip(), 20).unwrap();
        for merged in [merge_data(&here, &there, 30), merge_data(&there, &here, 30)] {
            assert_eq!(merged.settings.default_start_day, 5);
            assert_eq!(payments(&merged), payments(&there));
            assert_eq!(reopened(&merged), merged);
        }
    }

    #[test]
    fn a_change_follows_when_another_device_gave_the_rule_a_new_day() {
        let base = budget(1);
        let mut here = base.clone();
        let entry = find_entry(&mut here, "skip-1").unwrap();
        entry.date = "2026-11-24".into();
        entry.updated_at = 10;
        tie_changes_to_payments(&mut here);
        assert!(
            payments(&here)
                .contains(&"skip 2027-03-24: 2027-03-24 (true, false, None, 10000)".to_string())
        );

        // Meanwhile, the other one skips April and takes March's skip back.
        let mut there = base;
        set_entry_override(&mut there, "skip-1", "2027-04-20", skip(), 20).unwrap();
        crate::periods::clear_entry_override(&mut there, "skip-1", "2027-03-20", 21);
        let merged = merge_data(&here, &there, 30);
        assert_eq!(merged, merge_data(&there, &here, 30));
        let skipped: Vec<String> = payments(&merged)
            .into_iter()
            .filter(|row| row.starts_with("skip") && row.contains("true"))
            .collect();
        assert!(skipped.contains(&"skip 2027-04-24: 2027-04-24 (true, false, None, 10000)".into()));
        assert_eq!(reopened(&merged), merged);

        // Of two for one payment, the newer one stays.
        let newer = OverridePatch {
            amount_minor: Some(Some(70_000)),
            ..OverridePatch::default()
        };
        let mut there = budget(1);
        set_entry_override(&mut there, "skip-1", "2027-03-20", newer, 25).unwrap();
        let merged = merge_data(&here, &there, 30);
        assert_eq!(merged, merge_data(&there, &here, 30));
        let ours = |o: &&PeriodOverride| o.entry_id == "skip-1";
        let changes: Vec<_> = merged.period_overrides.iter().filter(ours).collect();
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].due_date.as_deref(), Some("2027-03-24"));
        assert_eq!(changes[0].amount_minor, Some(70_000));
    }

    /// A budget as version 7 saved it: changes by period. February starts on the 4th, so January has two rents.
    fn version_7() -> Value {
        let mut data = budget(1);
        data.period_overrides.clear();
        nudge_period_start_with_mode(
            &mut data,
            "2027-02-01",
            "2027-02-04",
            NudgePeriodMode::ShiftFullPeriod,
            10,
        )
        .unwrap();
        let mut stored: Value =
            serde_json::from_str(&serialize_budget(&data, false).unwrap()).unwrap();
        stored["schemaVersion"] = "7".into();
        let change = |entry: &str, period: &str, more: Value| {
            let mut change = json!({
                "id": format!("{entry}-1::{period}"), "entryId": format!("{entry}-1"), "periodId": period,
                "skipped": false, "name": null, "categoryId": null, "amountMinor": null, "date": null,
                "updatedAt": 5
            });
            for (key, value) in more.as_object().unwrap() {
                change[key] = value.clone();
            }
            change
        };
        stored["periodOverrides"] = json!([
            change("rent", "2027-01-01", json!({ "skipped": true })),
            change(
                "edit",
                "2027-02-01",
                json!({ "amountMinor": 50_000, "date": "2027-02-22" })
            ),
            change(
                "paid",
                "2027-02-01",
                json!({ "confirmed": true, "date": "2027-02-09" })
            ),
            // Lost when the start day changed: no period starts on this day anymore.
            change("skip", "2027-03-15", json!({ "skipped": true })),
            change("gone", "2027-03-01", json!({ "skipped": true }))
        ]);
        stored["tombstones"] = json!([
            { "id": "skip-1::2027-04-01", "entity": "period_override", "deletedAt": 20 }
        ]);
        stored
    }

    #[test]
    fn older_changes_go_to_the_payments_they_applied_to() {
        let data = parse_budget(&version_7().to_string()).unwrap();
        let tied: Vec<(&str, Option<&str>, u64)> = data
            .period_overrides
            .iter()
            .map(|o| (o.id.as_str(), o.due_date.as_deref(), o.updated_at))
            .collect();
        assert_eq!(
            tied,
            [
                // It applied to both rents.
                ("rent-1@2027-01-02", Some("2027-01-02"), 5),
                ("rent-1@2027-02-02", Some("2027-02-02"), 5),
                ("edit-1@2027-02-20", Some("2027-02-20"), 5),
                ("paid-1@2027-02-07", Some("2027-02-07"), 5),
                // These applied to nothing, and still don't.
                ("skip-1::2027-03-15", None, 5),
                ("gone-1::2027-03-01", None, 5)
            ]
        );
        let rows = payments(&data);
        for expected in [
            "rent 2027-01-02: 2027-01-02 (true, false, None, 10000)",
            "rent 2027-02-02: 2027-02-02 (true, false, None, 10000)",
            "rent 2027-03-02: 2027-03-02 (false, false, None, 10000)",
            "edit 2027-02-20: 2027-02-22 (false, false, None, 50000)",
            "paid 2027-02-07: 2027-02-09 (false, true, None, 10000)",
            "skip 2027-03-20: 2027-03-20 (false, false, None, 10000)",
        ] {
            assert!(
                rows.contains(&expected.to_string()),
                "{expected}\n{rows:#?}"
            );
        }
        // Once is enough, here and after a sync.
        assert_eq!(reopened(&data), data);
        let other = parse_budget(&version_7().to_string()).unwrap();
        let merged = merge_data(&data, &other, 30);
        assert_eq!(merged.period_overrides.len(), data.period_overrides.len());
        assert_eq!(payments(&merged), rows);
        assert_eq!(reopened(&merged), merged);
    }

    #[test]
    fn what_was_reset_before_the_conversion_stays_reset() {
        // This device took April's skip back. The other one, not synced since, still has it.
        let here = parse_budget(&version_7().to_string()).unwrap();
        let mut stored = version_7();
        stored["tombstones"] = json!([]);
        stored["periodOverrides"].as_array_mut().unwrap().push(json!({
            "id": "skip-1::2027-04-01", "entryId": "skip-1", "periodId": "2027-04-01", "skipped": true,
            "name": null, "categoryId": null, "amountMinor": null, "date": null, "updatedAt": 5
        }));
        let there = parse_budget(&stored.to_string()).unwrap();
        let skipped = "skip 2027-04-20: 2027-04-20 (true, false, None, 10000)".to_string();
        assert!(payments(&there).contains(&skipped));
        for merged in [merge_data(&here, &there, 30), merge_data(&there, &here, 30)] {
            assert!(!payments(&merged).contains(&skipped));
        }
    }

    #[test]
    fn a_one_time_entry_keeps_its_change_within_its_period() {
        let mut data = budget(1);
        let mut once = rule("once", "2027-02-12");
        once.schedule = EntrySchedule::OneTime;
        data.entries.push(once);
        set_entry_override(&mut data, "once-1", "2027-02-12", skip(), 5).unwrap();
        find_entry(&mut data, "once-1").unwrap().date = "2027-02-18".into();
        tie_changes_to_payments(&mut data);
        let row = "once 2027-02-18: 2027-02-18 (true, false, None, 10000)".to_string();
        assert!(payments(&data).contains(&row));
    }
}
