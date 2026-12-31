//! When money actually moves. A payment can be given another date than the one it is due on, and counts in the period of
//! that date. It is still known by the period it is due in, so editing, skipping and resetting find it.

use crate::date::LocalDate;
use crate::merge::record_tombstone;
use crate::model::{Entry, EntrySchedule, KagenData, PeriodOverride, TombstoneEntity};
use crate::periods::{
    EntryPatch, OverridePatch, PeriodBounds, RawOccurrence, expand_entry_occurrences, period_by_id,
    period_for_date, set_entry_override, split_rule,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// The changes made to single payments, looked up by the entry and the period they are due in.
pub(crate) struct Overrides<'a> {
    by_id: HashMap<&'a str, &'a PeriodOverride>,
    dated: HashMap<&'a str, Vec<&'a PeriodOverride>>,
}

impl<'a> Overrides<'a> {
    pub fn new(data: &'a KagenData) -> Self {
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
        }
    }

    pub fn get(&self, entry_id: &str, period_id: &str) -> Option<&'a PeriodOverride> {
        self.by_id
            .get(PeriodOverride::make_id(entry_id, period_id).as_str())
            .copied()
    }
}

/// The date someone gave this payment, if it is a real one.
fn moved_to(ov: &PeriodOverride) -> Option<LocalDate> {
    LocalDate::parse(ov.date.as_deref()?).ok()
}

/// A payment, with what was changed for it alone.
pub(crate) struct Payment<'a> {
    pub raw: RawOccurrence<'a>,
    pub ov: Option<&'a PeriodOverride>,
    /// The day the money moves.
    pub date: LocalDate,
    pub is_moved: bool,
}

/// Every payment of `entry` made by `up_to`, including those due later but paid early.
pub(crate) fn payments_through<'a>(
    entry: &'a Entry,
    data: &'a KagenData,
    overrides: &Overrides<'a>,
    up_to: LocalDate,
) -> Vec<Payment<'a>> {
    let mut horizon = up_to;
    for ov in overrides.dated.get(entry.id.as_str()).into_iter().flatten() {
        if moved_to(ov).is_some_and(|date| date <= up_to)
            && let Ok(due_in) = period_by_id(&ov.period_id, data)
            && let Ok(end) = LocalDate::parse(&due_in.end)
        {
            horizon = horizon.max(end);
        }
    }
    expand_entry_occurrences(entry, data, horizon)
        .into_iter()
        .filter_map(|raw| {
            let ov = overrides.get(&entry.id, &raw.period_id);
            let moved = ov.and_then(moved_to);
            let date = moved.or_else(|| LocalDate::parse(&raw.date).ok())?;
            Some(Payment {
                raw,
                ov,
                date,
                is_moved: moved.is_some(),
            })
        })
        .filter(|payment| payment.date <= up_to)
        .collect()
}

impl Payment<'_> {
    /// The period this payment counts in.
    pub fn period_id(&self, data: &KagenData) -> Result<String, String> {
        if self.is_moved {
            Ok(period_for_date(&self.date.format_iso(), data)?.id)
        } else {
            Ok(self.raw.period_id.clone())
        }
    }

    pub fn counts_in(&self, bounds: &PeriodBounds) -> bool {
        if self.is_moved {
            let date = self.date.format_iso();
            date >= bounds.start && date <= bounds.end
        } else {
            self.raw.period_id == bounds.id
        }
    }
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

/// Whether a payment due in this period was made before `date`, so a pause starting then comes too late for it.
pub(crate) fn is_paid_before(
    data: &KagenData,
    entry_id: &str,
    period_id: &str,
    date: &str,
) -> bool {
    data.period_overrides.iter().any(|ov| {
        ov.entry_id == entry_id
            && ov.period_id == period_id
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
    period_id: &str,
    pay_date: &str,
) -> Result<EarlyPayment, String> {
    let entry = data
        .entries
        .iter()
        .find(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))?;
    let pay = LocalDate::parse(pay_date)?;
    let end = LocalDate::parse(&period_by_id(period_id, data)?.end)?;
    let due = expand_entry_occurrences(entry, data, end)
        .into_iter()
        .find(|raw| raw.period_id == period_id && !raw.paused)
        .ok_or("This payment no longer exists.")?
        .date;
    let due = LocalDate::parse(&due)?;
    if pay >= due {
        return Err(format!("Pick a date before {}.", due.format_iso()));
    }
    let next = next_due(entry, data, due);
    let counts_in = period_for_date(pay_date, data)?;
    Ok(EarlyPayment {
        due_date: due.format_iso(),
        changes_period: counts_in.id != period_id,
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
    period_id: &str,
    pay_date: &str,
    shift_following: bool,
    now_ms: u64,
) -> Result<(), String> {
    let preview = preview_early_payment(data, entry_id, period_id, pay_date)?;
    let idx = data
        .entries
        .iter()
        .position(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))?;
    if data.entries[idx].schedule == EntrySchedule::OneTime {
        data.entries[idx].date = pay_date.to_string();
        data.entries[idx].updated_at = now_ms;
        return Ok(());
    }

    if shift_following
        && let (Some(next), Some(shifted)) = (&preview.next_due, &preview.next_due_if_shifted)
    {
        let split_on = LocalDate::parse(&preview.due_date)?.next_day();
        let first = LocalDate::parse(shifted)?;
        let successor = split_rule(
            data,
            idx,
            split_on,
            first,
            EntryPatch::default(),
            String::new(),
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
        ..OverridePatch::default()
    };
    set_entry_override(data, entry_id, period_id, patch, now_ms)?;
    Ok(())
}

/// Hands payments that were given another date over to the version of the rule they now belong to. In the period the new
/// version starts from, only the date is kept, since the rest was just edited.
pub(crate) fn hand_over_moved_payments(
    data: &mut KagenData,
    from_entry: &str,
    to_entry: &str,
    split_on: &str,
    now_ms: u64,
) {
    let starts_in = period_for_date(split_on, data).map(|p| p.id).ok();
    let moved: Vec<PeriodOverride> = data
        .period_overrides
        .iter()
        .filter(|ov| ov.entry_id == from_entry)
        .filter(|ov| {
            moved_to(ov).is_some()
                && period_by_id(&ov.period_id, data)
                    .is_ok_and(|due_in| due_in.start.as_str() >= split_on)
        })
        .cloned()
        .collect();
    for mut ov in moved {
        data.period_overrides.retain(|o| o.id != ov.id);
        record_tombstone(data, TombstoneEntity::PeriodOverride, ov.id, now_ms);
        if Some(&ov.period_id) == starts_in.as_ref() {
            ov.skipped = false;
            ov.name = None;
            ov.subtitle = None;
            ov.category_id = None;
            ov.amount_minor = None;
        }
        ov.id = PeriodOverride::make_id(to_entry, &ov.period_id);
        ov.entry_id = to_entry.to_string();
        ov.updated_at = now_ms;
        data.period_overrides.push(ov);
    }
}

#[cfg(test)]
mod tests {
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
            category_id: "other".into(),
            amount_minor: 10_000,
            date: date.into(),
            frequency_months,
            end_date: None,
            total_months,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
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
        data.entries[2].kind = EntryKind::SavingsDeposit;
        data.entries[2].category_id = "savings".into();
        assert_eq!(compute_savings(&data, TODAY).unwrap().as_of_today_minor, 0);
        // January's, due after the period the savings are worked out for.
        pay_early(&mut data, "pot-1", "2027-01-05", "2026-12-27", false, 10).unwrap();
        assert_eq!(
            compute_savings(&data, TODAY).unwrap().as_of_today_minor,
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
}
