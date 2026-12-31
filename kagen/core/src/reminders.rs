use crate::date::LocalDate;
use crate::model::{
    CancelReminder, Entry, EntryKind, EntrySchedule, KagenData, normalize_cancel_reminder,
    normalize_optional_text,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SnoozeMode {
    Days { days: u32 },
    NextRenewal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelReminderView {
    pub entry_id: String,
    pub series_id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    pub category_id: String,
    pub kind: EntryKind,
    pub amount_minor: i64,
    pub frequency_months: u32,
    pub renewal_date: String,
    pub scheduled_remind_date: String,
    pub effective_remind_date: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lead_days: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snoozed_until: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub is_due: bool,
    pub days_until_renewal: i64,
    pub days_until_remind: i64,
}

/// Returns up to `count` upcoming clamped renewal dates `>= from_date_str` for a recurring entry,
/// honoring `entry.end_date`.
pub fn upcoming_renewal_dates(entry: &Entry, from_date_str: &str, count: usize) -> Vec<String> {
    if entry.schedule != EntrySchedule::Recurring || count == 0 {
        return Vec::new();
    }
    let Ok(anchor) = LocalDate::parse(&entry.date) else {
        return Vec::new();
    };
    let Ok(from_date) = LocalDate::parse(from_date_str) else {
        return Vec::new();
    };
    let end_limit = entry
        .end_date
        .as_deref()
        .and_then(|s| LocalDate::parse(s).ok());
    let freq = entry.frequency_months.unwrap_or(1).max(1) as i32;

    let mut results = Vec::with_capacity(count);
    for step in 0..600i32 {
        let candidate = anchor.add_months_clamped(step.saturating_mul(freq));
        if let Some(end) = end_limit
            && candidate > end
        {
            break;
        }
        if candidate >= from_date {
            let candidate_iso = candidate.format_iso();
            if !entry.is_date_in_pause_range(&candidate_iso) {
                results.push(candidate_iso);
                if results.len() >= count {
                    break;
                }
            }
        }
    }
    results
}

/// Resolves `(renewal_date, scheduled_remind_date, effective_remind_date)` for an entry reminder.
/// Returns `None` if the entry is not recurring, the reminder is invalid, or the entry ends before
/// its target renewal date.
pub fn resolve_reminder_dates(
    entry: &Entry,
    rem: &CancelReminder,
    today_str: &str,
) -> Option<(String, String, String)> {
    if entry.schedule != EntrySchedule::Recurring {
        return None;
    }

    let (renewal_date, scheduled_remind_date) =
        if let Some(target_str) = rem.target_renewal_date.as_deref() {
            let target = LocalDate::parse(target_str.trim()).ok()?;
            let lead = rem.lead_days.unwrap_or(0) as i64;
            let scheduled = target.add_days(-lead).format_iso();
            (target.format_iso(), scheduled)
        } else {
            let custom_str = rem.remind_on_date.as_deref()?;
            let custom = LocalDate::parse(custom_str.trim()).ok()?;
            let custom_iso = custom.format_iso();
            let renewal = upcoming_renewal_dates(entry, &custom_iso, 1)
                .into_iter()
                .next()
                .or_else(|| {
                    upcoming_renewal_dates(entry, today_str, 1)
                        .into_iter()
                        .next()
                })
                .unwrap_or_else(|| custom_iso.clone());
            (renewal, custom_iso)
        };

    if let Some(end_str) = entry.end_date.as_deref()
        && renewal_date.as_str() > end_str
    {
        return None;
    }

    let effective_remind_date = match rem.snoozed_until.as_deref() {
        Some(snoozed)
            if LocalDate::parse(snoozed).is_ok() && snoozed > scheduled_remind_date.as_str() =>
        {
            snoozed.to_string()
        }
        _ => scheduled_remind_date.clone(),
    };

    Some((renewal_date, scheduled_remind_date, effective_remind_date))
}

/// Computes all active subscription cancel reminders sorted with due items first.
pub fn compute_reminders(
    data: &KagenData,
    today_str: &str,
) -> Result<Vec<CancelReminderView>, String> {
    let today = LocalDate::parse(today_str)?;
    let mut rows = Vec::new();

    for entry in &data.entries {
        if entry.schedule != EntrySchedule::Recurring || entry.kind.is_transfer() {
            continue;
        }
        if entry.is_open_paused() {
            continue;
        }
        let Some(ref rem) = entry.cancel_reminder else {
            continue;
        };
        let Some((renewal_date, scheduled_remind_date, effective_remind_date)) =
            resolve_reminder_dates(entry, rem, today_str)
        else {
            continue;
        };
        if entry.is_date_in_pause_range(&renewal_date) {
            continue;
        }
        let renewal = LocalDate::parse(&renewal_date)?;
        let effective = LocalDate::parse(&effective_remind_date)?;
        let is_due = effective_remind_date.as_str() <= today_str;
        rows.push(CancelReminderView {
            entry_id: entry.id.clone(),
            series_id: entry.series_id.clone(),
            name: entry.name.clone(),
            subtitle: normalize_optional_text(entry.subtitle.clone()),
            category_id: entry.category_id.clone(),
            kind: entry.kind,
            amount_minor: entry.amount_minor,
            frequency_months: entry.frequency_months.unwrap_or(1).max(1),
            renewal_date,
            scheduled_remind_date,
            effective_remind_date,
            lead_days: if rem.target_renewal_date.is_some() {
                Some(rem.lead_days.unwrap_or(0))
            } else {
                None
            },
            snoozed_until: normalize_optional_text(rem.snoozed_until.clone()),
            note: normalize_optional_text(rem.note.clone()),
            is_due,
            days_until_renewal: today.days_until(renewal),
            days_until_remind: today.days_until(effective),
        });
    }

    rows.sort_by(|a, b| {
        b.is_due
            .cmp(&a.is_due)
            .then_with(|| a.effective_remind_date.cmp(&b.effective_remind_date))
            .then_with(|| a.renewal_date.cmp(&b.renewal_date))
            .then_with(|| a.name.cmp(&b.name))
    });

    Ok(rows)
}

fn validate_reminder_dates(rem: &CancelReminder) -> Result<(), String> {
    if let Some(ref d) = rem.target_renewal_date {
        let _ = LocalDate::parse(d)?;
    }
    if let Some(ref d) = rem.remind_on_date {
        let _ = LocalDate::parse(d)?;
    }
    if let Some(ref d) = rem.snoozed_until {
        let _ = LocalDate::parse(d)?;
    }
    Ok(())
}

/// Sets or clears a cancel reminder on a recurring entry.
pub fn set_cancel_reminder(
    data: &mut KagenData,
    entry_id: &str,
    reminder: Option<CancelReminder>,
    now_ms: u64,
) -> Result<Entry, String> {
    let entry = data
        .entries
        .iter_mut()
        .find(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))?;

    if let Some(raw) = reminder {
        if entry.kind.is_transfer() {
            return Err("Cancel reminders do not apply to savings transfers".to_string());
        }
        if entry.schedule != EntrySchedule::Recurring {
            return Err("Cancel reminders apply only to recurring entries".to_string());
        }
        let normalized = normalize_cancel_reminder(raw);
        if let Some(ref valid) = normalized {
            validate_reminder_dates(valid)?;
        }
        entry.cancel_reminder = normalized;
    } else {
        entry.cancel_reminder = None;
    }
    entry.updated_at = now_ms;
    Ok(entry.clone())
}

/// Marks a recurring subscription cancelled effective the day before `renewal_date_str`
/// and clears its cancel reminder so past periods remain untouched.
pub fn mark_subscription_cancelled(
    data: &mut KagenData,
    entry_id: &str,
    renewal_date_str: &str,
    now_ms: u64,
) -> Result<Entry, String> {
    let renewal = LocalDate::parse(renewal_date_str)?;
    let entry = data
        .entries
        .iter_mut()
        .find(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))?;

    if entry.schedule != EntrySchedule::Recurring {
        return Err("Only recurring entries can be marked cancelled".to_string());
    }

    entry.end_date = Some(renewal.prev_day().format_iso());
    entry.cancel_reminder = None;
    entry.updated_at = now_ms;
    Ok(entry.clone())
}

/// Snoozes an active cancel reminder either by N days from today or until before the next renewal.
pub fn snooze_cancel_reminder(
    data: &mut KagenData,
    entry_id: &str,
    mode: SnoozeMode,
    today_str: &str,
    now_ms: u64,
) -> Result<Entry, String> {
    let today = LocalDate::parse(today_str)?;
    let entry = data
        .entries
        .iter_mut()
        .find(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))?;

    if entry.schedule != EntrySchedule::Recurring {
        return Err("Cancel reminders apply only to recurring entries".to_string());
    }
    let Some(ref rem) = entry.cancel_reminder else {
        return Err("This entry does not have a cancel reminder".to_string());
    };

    match mode {
        SnoozeMode::Days { days } => {
            let mut next = rem.clone();
            next.snoozed_until = Some(today.add_days(days.max(1) as i64).format_iso());
            entry.cancel_reminder = Some(next);
        }
        SnoozeMode::NextRenewal => {
            let (current_renewal_str, _, _) = resolve_reminder_dates(entry, rem, today_str)
                .ok_or_else(|| "Unable to resolve current renewal date".to_string())?;
            let current_renewal = LocalDate::parse(&current_renewal_str)?;
            let next_renewal =
                upcoming_renewal_dates(entry, &current_renewal.next_day().format_iso(), 1)
                    .into_iter()
                    .next()
                    .ok_or_else(|| "No future renewal found after this date".to_string())?;

            let mut next = rem.clone();
            next.target_renewal_date = Some(next_renewal);
            next.lead_days = Some(rem.lead_days.unwrap_or(3));
            next.remind_on_date = None;
            next.snoozed_until = None;
            entry.cancel_reminder = Some(next);
        }
    }

    entry.updated_at = now_ms;
    Ok(entry.clone())
}

/// Dismisses (clears) an active cancel reminder while leaving the subscription active.
pub fn dismiss_cancel_reminder(
    data: &mut KagenData,
    entry_id: &str,
    now_ms: u64,
) -> Result<Entry, String> {
    set_cancel_reminder(data, entry_id, None, now_ms)
}
