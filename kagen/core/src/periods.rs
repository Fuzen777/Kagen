use crate::accounts::StartingBalances;
use crate::date::{LocalDate, clamped_date};
use crate::merge::record_tombstone;
use crate::model::{
    CancelReminder, Entry, EntrySchedule, KagenData, PauseRange, PeriodOverride, PeriodRecord,
    TombstoneEntity, default_categories, normalize_cancel_reminder, normalize_optional_text,
};
use crate::payments::{
    due_date_in, hand_over_changes, is_paid_before, is_rule_date, keep_only_changes,
};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodBounds {
    pub id: String,
    pub start: String,
    pub end: String,
    pub stored: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StartDayScope {
    #[default]
    CurrentAndFuture,
    AllPeriods,
    NextPeriodOnward,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NudgePeriodMode {
    #[default]
    ShiftFullPeriod,
    OneOffStartOnly,
}

/// Computes the inclusive period end date for a period starting on `start` (`N → next month N - 1`).
pub fn period_end_for_start(start: LocalDate) -> LocalDate {
    let next_month = start.add_months_clamped(1);
    let next_start = clamped_date(next_month.year, next_month.month, start.day);
    next_start.prev_day()
}

fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryPatch {
    pub name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub subtitle: Option<Option<String>>,
    pub category_id: Option<String>,
    pub amount_minor: Option<i64>,
    pub date: Option<String>,
    pub frequency_months: Option<u32>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub end_date: Option<Option<String>>,
    pub total_months: Option<u32>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub cancel_reminder: Option<Option<CancelReminder>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub confirm_from: Option<Option<String>>,
    pub account_id: Option<String>,
    pub transfer_account_id: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverridePatch {
    pub skipped: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub name: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub subtitle: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub category_id: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub amount_minor: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub date: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub confirmed: Option<Option<bool>>,
}

/// Computes the default dynamic period containing `date` using `default_start_day` (clamped).
pub fn default_period_for_date(date: LocalDate, default_start_day: u8) -> PeriodBounds {
    let this_month_start = clamped_date(date.year, date.month, default_start_day);
    let start = if date >= this_month_start {
        this_month_start
    } else {
        let prev = date.add_months_clamped(-1);
        clamped_date(prev.year, prev.month, default_start_day)
    };
    let next_month = start.add_months_clamped(1);
    let next_start = clamped_date(next_month.year, next_month.month, default_start_day);
    let end = next_start.prev_day();
    PeriodBounds {
        id: start.format_iso(),
        start: start.format_iso(),
        end: end.format_iso(),
        stored: false,
    }
}

/// Resolves the period containing `date_str`, honoring any stored period record first so
/// changing `default_start_day` later never corrupts historical boundaries.
pub fn period_for_date(date_str: &str, data: &KagenData) -> Result<PeriodBounds, String> {
    let date = LocalDate::parse(date_str)?;
    if let Some(rec) = data
        .periods
        .iter()
        .find(|p| date_str >= p.start.as_str() && date_str <= p.end.as_str())
    {
        return Ok(PeriodBounds {
            id: rec.id.clone(),
            start: rec.start.clone(),
            end: rec.end.clone(),
            stored: true,
        });
    }

    let candidate = default_period_for_date(date, data.settings.default_start_day);
    // Avoid overlapping any stored historical period boundary.
    let mut start = LocalDate::parse(&candidate.start)?;
    let mut end = LocalDate::parse(&candidate.end)?;

    for rec in &data.periods {
        let r_start = LocalDate::parse(&rec.start)?;
        let r_end = LocalDate::parse(&rec.end)?;
        if r_end < date && r_end >= start {
            start = r_end.next_day();
        }
        if r_start > date && r_start <= end {
            end = r_start.prev_day();
        }
    }

    if end < start {
        end = start;
    }

    Ok(PeriodBounds {
        id: start.format_iso(),
        start: start.format_iso(),
        end: end.format_iso(),
        stored: false,
    })
}

/// Resolves bounds for a period ID (preferring stored records).
pub fn period_by_id(period_id: &str, data: &KagenData) -> Result<PeriodBounds, String> {
    if let Some(rec) = data.periods.iter().find(|p| p.id == period_id) {
        return Ok(PeriodBounds {
            id: rec.id.clone(),
            start: rec.start.clone(),
            end: rec.end.clone(),
            stored: true,
        });
    }
    period_for_date(period_id, data)
}

/// Steps from `period_id` by `delta` periods (`-1` = previous, `+1` = next).
pub fn shift_period(period_id: &str, delta: i32, data: &KagenData) -> Result<PeriodBounds, String> {
    let mut current = period_by_id(period_id, data)?;
    if delta == 0 {
        return Ok(current);
    }
    let steps = delta.unsigned_abs();
    for _ in 0..steps {
        let target = if delta < 0 {
            LocalDate::parse(&current.start)?.prev_day()
        } else {
            LocalDate::parse(&current.end)?.next_day()
        };
        current = period_for_date(&target.format_iso(), data)?;
    }
    Ok(current)
}

/// Ensures a `PeriodRecord` exists in `data.periods` (freezing its boundaries).
pub fn ensure_period_record<'a>(
    data: &'a mut KagenData,
    period_id: &str,
    now_ms: u64,
) -> Result<&'a mut PeriodRecord, String> {
    if let Some(pos) = data.periods.iter().position(|p| p.id == period_id) {
        return Ok(&mut data.periods[pos]);
    }
    let bounds = period_by_id(period_id, data)?;
    // The ID may be the old start of a period that is part of another one by now. Never save two under one ID.
    if let Some(pos) = data.periods.iter().position(|p| p.id == bounds.id) {
        return Ok(&mut data.periods[pos]);
    }
    data.periods.push(empty_record(&bounds, now_ms));
    let idx = data.periods.len() - 1;
    Ok(&mut data.periods[idx])
}

/// Gives every period an ID of its own. Until 0.4.26, moving the start of a period that was never saved to a later day
/// saved it under the previous one's ID, which made it unreachable. The later of the two takes its start as ID, which is
/// what a device that lost it in a sync computes for it. What was changed in it before it was moved comes along.
/// Timestamps stay as they are, so every device repairs it the same way.
pub fn repair_periods(data: &mut KagenData) {
    let mut ids = HashSet::new();
    if data.periods.iter().all(|p| ids.insert(p.id.clone())) {
        return;
    }
    data.periods
        .sort_by(|a, b| (&a.start, &a.end, a.updated_at).cmp(&(&b.start, &b.end, b.updated_at)));
    let mut kept: Vec<PeriodRecord> = Vec::new();
    for mut period in std::mem::take(&mut data.periods) {
        if let Some(first) = kept.iter().find(|p| p.id == period.id) {
            let from = first.id.clone().max(first.start.clone());
            let until = period.start.clone();
            if ids.contains(&until) {
                continue;
            }
            period.id = until.clone();
            // It was known by the day it started on before it was moved, which the previous period reaches over now.
            rename_period(data, &until, |id| {
                id > from.as_str() && id < until.as_str() && !ids.contains(id)
            });
        }
        kept.push(period);
    }
    data.periods = kept;
    end_before_the_next(&mut data.periods);
}

/// Moves what was changed for single payments of the periods that `is_old` names to the period `id`.
fn rename_period(data: &mut KagenData, id: &str, is_old: impl Fn(&str) -> bool) {
    let taken: HashSet<String> = data.period_overrides.iter().map(|o| o.id.clone()).collect();
    let mut renamed = Vec::new();
    for ov in &mut data.period_overrides {
        let new_id = PeriodOverride::period_based_id(&ov.entry_id, id);
        if ov.period_id.as_deref().is_some_and(&is_old) && !taken.contains(&new_id) {
            renamed.push((std::mem::replace(&mut ov.id, new_id), ov.updated_at));
            ov.period_id = Some(id.to_string());
        }
    }
    for (old_id, updated_at) in renamed {
        record_tombstone(data, TombstoneEntity::PeriodOverride, old_id, updated_at);
    }
}

/// A period never reaches into the next saved one, as it could after two devices each moved or saved one.
pub(crate) fn end_before_the_next(periods: &mut [PeriodRecord]) {
    periods.sort_by(|a, b| a.start.cmp(&b.start));
    for index in 1..periods.len() {
        let next = periods[index].start.clone();
        let period = &mut periods[index - 1];
        if period.start < next
            && period.end >= next
            && let Ok(next) = LocalDate::parse(&next)
        {
            period.end = next.prev_day().format_iso();
        }
    }
}

/// Nudges one period's start date safely and keeps its predecessor's end aligned.
///
/// - `ShiftFullPeriod`: moves `start` to `new_start` AND recalculates `end` to `next month (day - 1)`
///   (clamped against any stored following period). Moved to an earlier day, it keeps its `end`, or a few days would be
///   left over as a period of their own.
/// - `OneOffStartOnly`: moves only `start` (and shifts the predecessor's `end`) while preserving
///   this period's existing `end`.
pub fn nudge_period_start_with_mode(
    data: &mut KagenData,
    period_id: &str,
    new_start_str: &str,
    mode: NudgePeriodMode,
    now_ms: u64,
) -> Result<PeriodRecord, String> {
    let new_start = LocalDate::parse(new_start_str)?;
    let bounds = period_by_id(period_id, data)?;
    let old_start = LocalDate::parse(&bounds.start)?;
    let old_end = LocalDate::parse(&bounds.end)?;

    let prev_bounds = shift_period(period_id, -1, data).ok();
    if let Some(ref prev) = prev_bounds {
        let prev_start = LocalDate::parse(&prev.start)?;
        if new_start <= prev_start {
            return Err("Period start date must be after the previous period's start".to_string());
        }
    }

    let new_end = match mode {
        NudgePeriodMode::OneOffStartOnly => {
            if new_start > old_end {
                return Err("Period start date cannot be after its end date".to_string());
            }
            old_end
        }
        NudgePeriodMode::ShiftFullPeriod if new_start < old_start => old_end,
        NudgePeriodMode::ShiftFullPeriod => {
            let mut desired_end = period_end_for_start(new_start);
            let prev_id = prev_bounds.as_ref().map(|p| p.id.as_str());
            let next_locked_start = data
                .periods
                .iter()
                .filter(|p| p.id != bounds.id && prev_id != Some(p.id.as_str()))
                .filter_map(|p| LocalDate::parse(&p.start).ok())
                .filter(|s| *s > old_start)
                .min();
            if let Some(next_start) = next_locked_start {
                desired_end = desired_end.min(next_start.prev_day());
            }
            if new_start > desired_end {
                return Err(
                    "Period start date collides with the following locked period".to_string(),
                );
            }
            desired_end
        }
    };

    // Saved first: once the previous period reaches over its old start, it can't be found by it anymore.
    ensure_period_record(data, &bounds.id, now_ms)?;
    if let Some(prev) = prev_bounds {
        let prev_rec = ensure_period_record(data, &prev.id, now_ms)?;
        prev_rec.end = new_start.prev_day().format_iso();
        prev_rec.updated_at = now_ms;
    }

    let rec = ensure_period_record(data, &bounds.id, now_ms)?;
    rec.start = new_start.format_iso();
    rec.end = new_end.format_iso();
    rec.updated_at = now_ms;
    Ok(rec.clone())
}

/// Default `nudge_period_start` using `ShiftFullPeriod`.
pub fn nudge_period_start(
    data: &mut KagenData,
    period_id: &str,
    new_start_str: &str,
    now_ms: u64,
) -> Result<PeriodRecord, String> {
    nudge_period_start_with_mode(
        data,
        period_id,
        new_start_str,
        NudgePeriodMode::ShiftFullPeriod,
        now_ms,
    )
}

fn period_midpoint(rec: &PeriodRecord) -> Option<LocalDate> {
    let start = LocalDate::parse(&rec.start).ok()?;
    let end = LocalDate::parse(&rec.end).ok()?;
    let half = start.days_until(end).max(0) / 2;
    Some(start.add_days(half))
}

fn upsert_migrated_record(
    data: &mut KagenData,
    target: &PeriodBounds,
    balances: StartingBalances,
    now_ms: u64,
) {
    if balances.is_empty() {
        return;
    }
    let index = data
        .periods
        .iter()
        .position(|p| p.id == target.id)
        .unwrap_or_else(|| {
            data.periods.push(empty_record(target, now_ms));
            data.periods.len() - 1
        });
    let record = &mut data.periods[index];
    record.start = target.start.clone();
    record.end = target.end.clone();
    record.updated_at = now_ms;
    balances.apply_to(record);
}

fn empty_record(bounds: &PeriodBounds, now_ms: u64) -> PeriodRecord {
    PeriodRecord {
        id: bounds.id.clone(),
        start: bounds.start.clone(),
        end: bounds.end.clone(),
        starting_balance_minor: None,
        starting_balance_confirmed: false,
        other_balances: Default::default(),
        updated_at: now_ms,
    }
}

/// Updates `default_start_day` using the chosen scope mode.
/// Intentionally does not early-return when `default_start_day == new_start_day` so users can
/// re-apply to repair an already-stuck current period record.
pub fn update_default_start_day_with_scope(
    data: &mut KagenData,
    today_str: &str,
    new_start_day: u8,
    scope: StartDayScope,
    now_ms: u64,
) -> Result<(), String> {
    if !(1..=28).contains(&new_start_day) {
        return Err("Default start day must be between 1 and 28".to_string());
    }
    let today = LocalDate::parse(today_str)?;
    let new_current = default_period_for_date(today, new_start_day);

    match scope {
        StartDayScope::AllPeriods => {
            let old_records = std::mem::take(&mut data.periods);
            let mut tombstones_to_add = Vec::new();
            let mut migrated = Vec::new();

            for rec in old_records {
                let anchor = period_midpoint(&rec)
                    .or_else(|| LocalDate::parse(&rec.start).ok())
                    .unwrap_or(today);
                let target = default_period_for_date(anchor, new_start_day);
                if rec.id != target.id {
                    tombstones_to_add.push(rec.id.clone());
                }
                if !rec.balances().is_empty() {
                    migrated.push((target, rec.balances(), rec.updated_at));
                }
            }

            // Apply older records first so the newest override wins if two map to the same target.
            migrated.sort_by_key(|m| m.2);
            for (target, balances, _) in migrated {
                upsert_migrated_record(data, &target, balances, now_ms);
            }
            for id in tombstones_to_add {
                record_tombstone(data, TombstoneEntity::Period, id, now_ms);
            }

            data.settings.default_start_day = new_start_day;
            data.settings_timestamps
                .insert("defaultStartDay".to_string(), now_ms);
        }
        StartDayScope::NextPeriodOnward => {
            let current = period_for_date(today_str, data)?;
            let mut to_freeze: Vec<String> = vec![current.id];
            for entry in &data.entries {
                if let Ok(p) = period_for_date(&entry.date, data)
                    && !to_freeze.contains(&p.id)
                {
                    to_freeze.push(p.id);
                }
            }
            for pid in to_freeze {
                let _ = ensure_period_record(data, &pid, now_ms)?;
            }

            data.settings.default_start_day = new_start_day;
            data.settings_timestamps
                .insert("defaultStartDay".to_string(), now_ms);
        }
        StartDayScope::CurrentAndFuture => {
            // Freeze strictly past periods that already contain entries.
            let mut past_to_freeze: Vec<String> = Vec::new();
            for entry in &data.entries {
                if let Ok(p) = period_for_date(&entry.date, data)
                    && p.end.as_str() < new_current.start.as_str()
                    && !past_to_freeze.contains(&p.id)
                {
                    past_to_freeze.push(p.id);
                }
            }
            for pid in past_to_freeze {
                let _ = ensure_period_record(data, &pid, now_ms)?;
            }

            // Realign or remove stored records affecting the current or future periods while
            // preserving any starting-balance override/confirmation.
            let old_records = std::mem::take(&mut data.periods);
            let mut tombstones_to_add = Vec::new();
            let mut carried_to_current = StartingBalances::default();

            for mut rec in old_records {
                if rec.end.as_str() < new_current.start.as_str() {
                    data.periods.push(rec);
                    continue;
                }

                if rec.id == new_current.id {
                    // Repair stuck current-period record bounds in place.
                    rec.start = new_current.start.clone();
                    rec.end = new_current.end.clone();
                    rec.updated_at = now_ms;
                    if !rec.balances().is_empty() {
                        data.periods.push(rec);
                    } else {
                        tombstones_to_add.push(rec.id);
                    }
                    continue;
                }

                // Old record spans across `new_current.start`: keep a clipped stub only if it has
                // entries before `new_current.start`; otherwise migrate override to `new_current`.
                if rec.start.as_str() < new_current.start.as_str() {
                    let has_pre_entry = data.entries.iter().any(|e| {
                        e.date.as_str() >= rec.start.as_str()
                            && e.date.as_str() < new_current.start.as_str()
                    });
                    if has_pre_entry {
                        if let Ok(new_start_date) = LocalDate::parse(&new_current.start) {
                            rec.end = new_start_date.prev_day().format_iso();
                            rec.updated_at = now_ms;
                            data.periods.push(rec);
                        }
                    } else {
                        if !rec.balances().is_empty() {
                            carried_to_current = rec.balances();
                        }
                        tombstones_to_add.push(rec.id);
                    }
                    continue;
                }

                // Future stored record: drop redundant bounds, migrating overrides onto new target.
                let anchor = period_midpoint(&rec)
                    .or_else(|| LocalDate::parse(&rec.start).ok())
                    .unwrap_or(today);
                let target = default_period_for_date(anchor, new_start_day);
                if rec.id != target.id {
                    tombstones_to_add.push(rec.id.clone());
                }
                upsert_migrated_record(data, &target, rec.balances(), now_ms);
            }

            upsert_migrated_record(data, &new_current, carried_to_current, now_ms);
            for id in tombstones_to_add {
                record_tombstone(data, TombstoneEntity::Period, id, now_ms);
            }

            data.settings.default_start_day = new_start_day;
            data.settings_timestamps
                .insert("defaultStartDay".to_string(), now_ms);
        }
    }

    Ok(())
}

/// Default `update_default_start_day` using `CurrentAndFuture`.
pub fn update_default_start_day(
    data: &mut KagenData,
    today_str: &str,
    new_start_day: u8,
    now_ms: u64,
) -> Result<(), String> {
    update_default_start_day_with_scope(
        data,
        today_str,
        new_start_day,
        StartDayScope::CurrentAndFuture,
        now_ms,
    )
}

/// Skips or changes the payment due on this day, without touching the ones before or after it.
pub fn set_entry_override(
    data: &mut KagenData,
    entry_id: &str,
    due_date: &str,
    patch: OverridePatch,
    now_ms: u64,
) -> Result<PeriodOverride, String> {
    let rule = data
        .entries
        .iter()
        .find(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))?;
    if !is_rule_date(rule, due_date) {
        return Err("This payment no longer exists.".to_string());
    }
    let base_has_subtitle = rule
        .subtitle
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty());
    let resolve_override_subtitle = |sub_opt: Option<String>| -> Option<String> {
        match normalize_optional_text(sub_opt) {
            Some(trimmed) => Some(trimmed),
            None if base_has_subtitle => Some(String::new()),
            None => None,
        }
    };
    let id = PeriodOverride::make_id(entry_id, due_date);
    let stored = data.period_overrides.iter().position(|o| o.id == id);
    let mut changed = match stored {
        Some(index) => data.period_overrides[index].clone(),
        None => PeriodOverride {
            id: id.clone(),
            entry_id: entry_id.to_string(),
            due_date: Some(due_date.to_string()),
            period_id: None,
            skipped: false,
            name: None,
            subtitle: None,
            category_id: None,
            amount_minor: None,
            date: None,
            confirmed: None,
            bulk_change: None,
            updated_at: now_ms,
        },
    };
    if let Some(skipped) = patch.skipped {
        changed.skipped = skipped;
    }
    if let Some(name) = patch.name {
        changed.name = name;
    }
    if let Some(sub) = patch.subtitle {
        changed.subtitle = resolve_override_subtitle(sub);
    }
    if let Some(cat) = patch.category_id {
        changed.category_id = cat;
    }
    if let Some(amt) = patch.amount_minor {
        changed.amount_minor = amt;
    }
    if let Some(date) = patch.date {
        changed.date = date;
    }
    if let Some(confirmed) = patch.confirmed {
        changed.confirmed = confirmed;
    }
    changed.updated_at = now_ms;
    // The window sends every field, changed or not.
    keep_only_changes(&mut changed, rule);

    match (stored, changed.is_empty()) {
        (Some(_), true) => clear_entry_override(data, entry_id, due_date, now_ms),
        (Some(index), false) => data.period_overrides[index] = changed.clone(),
        (None, true) => {}
        (None, false) => data.period_overrides.push(changed.clone()),
    }
    Ok(changed)
}

/// Takes back what was changed for the payment due on this day (recording a tombstone so sync removes it elsewhere too).
pub fn clear_entry_override(data: &mut KagenData, entry_id: &str, due_date: &str, now_ms: u64) {
    let id = PeriodOverride::make_id(entry_id, due_date);
    if let Some(pos) = data.period_overrides.iter().position(|o| o.id == id) {
        data.period_overrides.remove(pos);
        record_tombstone(data, TombstoneEntity::PeriodOverride, id, now_ms);
    }
}

/// Derives a compact 8-character lowercase hex base ID for a new entry series.
pub fn short_series_id(seed_hex: &str) -> String {
    let cleaned: String = seed_hex
        .chars()
        .filter(|c| *c != '-')
        .map(|c| c.to_ascii_lowercase())
        .take(8)
        .collect();
    if cleaned.is_empty() {
        "entry001".to_string()
    } else {
        cleaned
    }
}

/// Computes the next `(series_version, entry_id)` for `series_id`, checking both live entries
/// and `Entry` tombstones so deleting a version never collides on a subsequent Edit Forward.
pub fn next_series_version(data: &KagenData, series_id: &str) -> (u32, String) {
    let prefix = format!("{series_id}-");
    let mut max_ver = 0u32;

    for entry in &data.entries {
        if entry.series_id == series_id {
            max_ver = max_ver.max(entry.series_version.max(1));
        }
        if let Some(rest) = entry.id.strip_prefix(&prefix)
            && let Ok(n) = rest.parse::<u32>()
        {
            max_ver = max_ver.max(n);
        }
    }

    for tomb in &data.tombstones {
        if tomb.entity == TombstoneEntity::Entry
            && let Some(rest) = tomb.id.strip_prefix(&prefix)
            && let Ok(n) = rest.parse::<u32>()
        {
            max_ver = max_ver.max(n);
        }
    }

    let next_ver = max_ver + 1;
    (next_ver, format!("{series_id}-{next_ver}"))
}

/// **Edit Forward**: preserves historical amounts for all periods prior to `from_period_id`
/// by ending the existing rule the day before `from_period`'s start and creating a linked
/// successor rule sharing `series_id` starting in `from_period`.
pub fn edit_entry_forward(
    data: &mut KagenData,
    entry_id: &str,
    from_period_id: &str,
    patch: EntryPatch,
    new_entry_id: String,
    now_ms: u64,
) -> Result<Entry, String> {
    let bounds = period_by_id(from_period_id, data)?;
    let from_start = LocalDate::parse(&bounds.start)?;
    let old_idx = data
        .entries
        .iter()
        .position(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))?;

    let old_snapshot = data.entries[old_idx].clone();
    if old_snapshot.schedule == EntrySchedule::OneTime {
        return Err("Edit Forward applies only to recurring or instalment rules".to_string());
    }

    let old_anchor = LocalDate::parse(&old_snapshot.date)?;
    if keeps_its_payments(data, &old_snapshot, from_period_id, &patch) {
        let target = &mut data.entries[old_idx];
        if let Some(end_date) = patch.end_date {
            target.end_date = end_date;
        }
        if let Some(reminder) = patch.cancel_reminder {
            target.cancel_reminder = reminder.and_then(normalize_cancel_reminder);
        }
        target.updated_at = now_ms;
        return Ok(target.clone());
    }

    // Determine successor start date inside `from_period` (clamped to the old anchor day when not specified).
    let next_start_date = if let Some(ref custom_date) = patch.date {
        LocalDate::parse(custom_date)?
    } else {
        let candidate = clamped_date(from_start.year, from_start.month, old_anchor.day);
        if candidate < from_start {
            let next_m = from_start.add_months_clamped(1);
            clamped_date(next_m.year, next_m.month, old_anchor.day)
        } else {
            candidate
        }
    };

    // If the old rule hasn't even begun before `from_period`, update it in place instead of splitting.
    if old_anchor >= from_start {
        let target = &mut data.entries[old_idx];
        if let Some(name) = patch.name {
            target.name = name;
        }
        if let Some(sub) = patch.subtitle {
            target.subtitle = normalize_optional_text(sub);
        }
        if let Some(cat) = patch.category_id {
            target.category_id = cat;
        }
        if let Some(amt) = patch.amount_minor {
            target.amount_minor = amt;
        }
        if let Some(freq) = patch.frequency_months {
            target.frequency_months = Some(freq.max(1));
        }
        if let Some(end_opt) = patch.end_date {
            target.end_date = end_opt;
        }
        if let Some(total) = patch.total_months {
            target.total_months = Some(total.saturating_sub(target.instalment_offset).max(1));
        }
        if let Some(rem) = patch.cancel_reminder {
            target.cancel_reminder = rem.and_then(normalize_cancel_reminder);
        }
        if let Some(d) = patch.date {
            target.date = d;
        }
        if let Some(from) = patch.confirm_from {
            target.confirm_from = from;
        }
        if let Some(account) = patch.account_id {
            target.account_id = account;
        }
        if let Some(account) = patch.transfer_account_id {
            target.transfer_account_id = account;
        }
        target.updated_at = now_ms;
        let changed = target.clone();
        hand_over_changes(
            data,
            &old_snapshot,
            &changed.id,
            &bounds.start,
            Some(&bounds),
            now_ms,
        );
        return Ok(changed);
    }

    split_rule(
        data,
        old_idx,
        from_start,
        next_start_date,
        patch,
        new_entry_id,
        Some(&bounds),
        now_ms,
    )
}

/// Whether only the end or the reminder of a recurring rule changes. Its payments then stay as they are, so it needs no
/// new version.
fn keeps_its_payments(
    data: &KagenData,
    rule: &Entry,
    from_period_id: &str,
    patch: &EntryPatch,
) -> bool {
    let end_changes = patch.end_date.as_ref().is_some_and(|v| *v != rule.end_date);
    let reminder_changes = patch
        .cancel_reminder
        .as_ref()
        .is_some_and(|v| v.clone().and_then(normalize_cancel_reminder) != rule.cancel_reminder);
    rule.schedule == EntrySchedule::Recurring
        && (end_changes || reminder_changes)
        && patch.name.as_ref().is_none_or(|v| *v == rule.name)
        && patch
            .subtitle
            .as_ref()
            .is_none_or(|v| normalize_optional_text(v.clone()) == rule.subtitle)
        && patch
            .category_id
            .as_ref()
            .is_none_or(|v| *v == rule.category_id)
        && patch.amount_minor.is_none_or(|v| v == rule.amount_minor)
        && patch.confirm_from.is_none()
        && patch
            .account_id
            .as_ref()
            .is_none_or(|v| *v == rule.account_id)
        && patch
            .transfer_account_id
            .as_ref()
            .is_none_or(|v| *v == rule.transfer_account_id)
        && patch
            .frequency_months
            .is_none_or(|v| v.max(1) == rule.frequency_months.unwrap_or(1).max(1))
        && patch
            .date
            .as_ref()
            .is_none_or(|v| due_date_in(data, &rule.id, from_period_id).is_ok_and(|due| due == *v))
}

/// Ends a rule the day before `split_on` and continues it with a linked one whose first payment is on `first_date`.
/// `edited_in` is the period someone edited it from, if that is why.
#[allow(clippy::too_many_arguments)]
pub(crate) fn split_rule(
    data: &mut KagenData,
    old_idx: usize,
    split_on: LocalDate,
    first_date: LocalDate,
    patch: EntryPatch,
    new_entry_id: String,
    edited_in: Option<&PeriodBounds>,
    now_ms: u64,
) -> Result<Entry, String> {
    let old = data.entries[old_idx].clone();
    let old_snapshot = old.clone();
    let cutoff = split_on.prev_day();
    let split_iso = split_on.format_iso();

    // Compute remaining instalments when splitting an instalment rule forward so we don't restart from 1.
    let (next_version, auto_id) = next_series_version(data, &old_snapshot.series_id);
    let resolved_id = if new_entry_id.trim().is_empty() {
        auto_id
    } else {
        new_entry_id
    };

    let (successor_total_months, successor_offset) = if old_snapshot.schedule
        == EntrySchedule::Instalment
    {
        let old_local_total = old_snapshot.total_months.unwrap_or(1).max(1);
        let old_series_total = old_snapshot.instalment_offset + old_local_total;
        let elapsed = expand_entry_occurrences(&old_snapshot, data, cutoff)
            .iter()
            .filter(|raw| !raw.paused)
            .count() as u32;
        let new_offset = old_snapshot.instalment_offset + elapsed;
        let remaining = match patch.total_months {
            Some(requested) if requested != old_series_total && requested != old_local_total => {
                requested.saturating_sub(new_offset).max(1)
            }
            _ => old_series_total.saturating_sub(new_offset).max(1),
        };
        (Some(remaining), new_offset)
    } else {
        (patch.total_months.or(old_snapshot.total_months), 0)
    };

    // Split pause windows immutably across the Edit Forward boundary.
    let cutoff_iso = cutoff.format_iso();
    let mut old_pause_ranges = Vec::new();
    let mut successor_pause_ranges = Vec::new();
    for range in &old_snapshot.pause_ranges {
        if range.from.as_str() < split_iso.as_str() {
            let capped_to = match range.to.as_deref() {
                Some(to) if to < split_iso.as_str() => Some(to.to_string()),
                _ => Some(cutoff_iso.clone()),
            };
            old_pause_ranges.push(PauseRange {
                from: range.from.clone(),
                to: capped_to,
            });
        }
        if range
            .to
            .as_deref()
            .is_none_or(|to| to >= split_iso.as_str())
        {
            let clamped_from = if range.from.as_str() < split_iso.as_str() {
                split_iso.clone()
            } else {
                range.from.clone()
            };
            successor_pause_ranges.push(PauseRange {
                from: clamped_from,
                to: range.to.clone(),
            });
        }
    }

    // Carry a pending cancel reminder forward if explicitly patched or anchored at/after split.
    let (old_reminder, successor_reminder) = if old_snapshot.kind.is_transfer() {
        (None, None)
    } else if let Some(explicit_rem) = patch.cancel_reminder {
        (None, explicit_rem.and_then(normalize_cancel_reminder))
    } else if let Some(rem) = old_snapshot.cancel_reminder {
        let anchor = rem
            .target_renewal_date
            .as_deref()
            .or(rem.remind_on_date.as_deref());
        if anchor.is_some_and(|d| d >= split_iso.as_str()) {
            (None, Some(rem))
        } else {
            (Some(rem), None)
        }
    } else {
        (None, None)
    };

    // Cap the old rule cleanly at the day before the split.
    data.entries[old_idx].end_date = Some(cutoff_iso);
    data.entries[old_idx].pause_ranges = old_pause_ranges;
    data.entries[old_idx].cancel_reminder = old_reminder;
    data.entries[old_idx].updated_at = now_ms;

    // Create the linked successor rule sharing `series_id`.
    let successor = Entry {
        id: resolved_id,
        series_id: old_snapshot.series_id.clone(),
        previous_entry_id: Some(old_snapshot.id.clone()),
        series_version: next_version,
        instalment_offset: successor_offset,
        kind: old_snapshot.kind,
        schedule: old_snapshot.schedule,
        name: patch.name.unwrap_or(old_snapshot.name),
        subtitle: match patch.subtitle {
            Some(sub) => normalize_optional_text(sub),
            None => old_snapshot.subtitle,
        },
        account_id: patch.account_id.unwrap_or(old_snapshot.account_id),
        transfer_account_id: patch
            .transfer_account_id
            .unwrap_or(old_snapshot.transfer_account_id),
        category_id: patch.category_id.unwrap_or(old_snapshot.category_id),
        amount_minor: patch.amount_minor.unwrap_or(old_snapshot.amount_minor),
        date: first_date.format_iso(),
        frequency_months: patch
            .frequency_months
            .map(|f| f.max(1))
            .or(old_snapshot.frequency_months),
        end_date: patch.end_date.unwrap_or(old_snapshot.end_date),
        total_months: successor_total_months,
        cancel_reminder: successor_reminder,
        paused: false,
        pause_ranges: successor_pause_ranges,
        confirm_from: patch.confirm_from.unwrap_or(old_snapshot.confirm_from),
        bulk_change: None,
        updated_at: now_ms,
    };
    data.entries.push(successor.clone());
    hand_over_changes(data, &old, &successor.id, &split_iso, edited_in, now_ms);
    Ok(successor)
}

/// Edits metadata across every rule in the same series (e.g., fixing a typo in name/category)
/// without rewriting historical amounts.
pub fn edit_series_details(
    data: &mut KagenData,
    series_id: &str,
    name: Option<String>,
    category_id: Option<String>,
    now_ms: u64,
) -> usize {
    // Changes for a single period saved before they left out what didn't change would keep the old name.
    let old: Vec<Entry> = data
        .entries
        .iter()
        .filter(|e| e.series_id == series_id)
        .cloned()
        .collect();
    for rule in &old {
        for ov in data
            .period_overrides
            .iter_mut()
            .filter(|ov| ov.entry_id == rule.id)
        {
            let same_name = name.is_some() && ov.name.as_ref() == Some(&rule.name);
            let same_category =
                category_id.is_some() && ov.category_id.as_ref() == Some(&rule.category_id);
            if same_name {
                ov.name = None;
            }
            if same_category {
                ov.category_id = None;
            }
            if same_name || same_category {
                ov.stamp_in_bulk(now_ms);
            }
        }
    }

    let mut updated = 0;
    for entry in &mut data.entries {
        if entry.series_id == series_id {
            if let Some(ref n) = name {
                entry.name = n.clone();
            }
            if let Some(ref c) = category_id {
                entry.category_id = c.clone();
            }
            entry.updated_at = now_ms;
            updated += 1;
        }
    }
    updated
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryDeleteSummary {
    pub reassigned_entries: usize,
    pub reassigned_overrides: usize,
    pub reassigned_templates: usize,
}

/// Deletes a non-protected category, reassigning all referencing entries, per-period overrides,
/// and templates to `"other"` with updated timestamps, and records a permanent category tombstone.
pub fn delete_category_and_reassign(
    data: &mut KagenData,
    category_id: &str,
    now_ms: u64,
) -> Result<CategoryDeleteSummary, String> {
    if category_id == "income" {
        return Err("Income category cannot be deleted.".to_string());
    }
    if category_id == "savings" {
        return Err("Savings category cannot be deleted.".to_string());
    }
    if category_id == "other" {
        return Err(
            "Other category cannot be deleted because deleted items are reassigned to it."
                .to_string(),
        );
    }

    let idx = data
        .categories
        .iter()
        .position(|c| c.id == category_id)
        .ok_or_else(|| format!("Category '{category_id}' not found"))?;

    let active_count = data.categories.iter().filter(|c| !c.archived).count();
    if !data.categories[idx].archived && active_count <= 1 {
        return Err("Keep at least one active category.".to_string());
    }

    if !data.categories.iter().any(|c| c.id == "other")
        && let Some(seed_other) = default_categories(now_ms)
            .into_iter()
            .find(|c| c.id == "other")
    {
        data.categories.push(seed_other);
    }

    let mut summary = CategoryDeleteSummary::default();
    for entry in &mut data.entries {
        if entry.category_id == category_id {
            entry.category_id = "other".to_string();
            entry.stamp_in_bulk(now_ms);
            summary.reassigned_entries += 1;
        }
    }
    for ov in &mut data.period_overrides {
        if ov.category_id.as_deref() == Some(category_id) {
            ov.category_id = Some("other".to_string());
            ov.stamp_in_bulk(now_ms);
            summary.reassigned_overrides += 1;
        }
    }
    for tpl in &mut data.templates {
        if tpl.category_id == category_id {
            tpl.category_id = "other".to_string();
            tpl.updated_at = now_ms;
            summary.reassigned_templates += 1;
        }
    }

    let remove_idx = data
        .categories
        .iter()
        .position(|c| c.id == category_id)
        .ok_or_else(|| format!("Category '{category_id}' not found"))?;
    data.categories.remove(remove_idx);
    record_tombstone(
        data,
        TombstoneEntity::Category,
        category_id.to_string(),
        now_ms,
    );
    Ok(summary)
}

/// Pauses a one-time entry (`paused = true`), or a rule from the start of `from_period_or_date`: until the day before
/// `resume_on`, or with no end when that is absent.
pub fn pause_entry(
    data: &mut KagenData,
    entry_id: &str,
    from_period_or_date: &str,
    resume_on: Option<&str>,
    now_ms: u64,
) -> Result<Entry, String> {
    let idx = entry_index(data, entry_id)?;
    if data.entries[idx].schedule == EntrySchedule::OneTime {
        data.entries[idx].paused = true;
        data.entries[idx].updated_at = now_ms;
        return Ok(data.entries[idx].clone());
    }
    if data.entries[idx].is_open_paused() && resume_on.is_none() {
        return Ok(data.entries[idx].clone());
    }

    let from = period_by_id(from_period_or_date, data)
        .map(|b| b.start)
        .or_else(|_| LocalDate::parse(from_period_or_date).map(LocalDate::format_iso))?;
    let to = match resume_on {
        Some(date) => {
            let resume = LocalDate::parse(date)?;
            if resume.format_iso() <= from {
                return Err("Pick a resume date after the pause starts.".to_string());
            }
            Some(resume.prev_day().format_iso())
        }
        None => None,
    };

    let entry = &mut data.entries[idx];
    let mut ranges: Vec<PauseRange> = Vec::new();
    for mut range in std::mem::take(&mut entry.pause_ranges) {
        let is_before = range.to.as_deref().is_some_and(|end| end < from.as_str());
        let is_after = to.as_deref().is_some_and(|end| range.from.as_str() > end);
        if !is_before && !is_after {
            // The new pause replaces what it overlaps, so payments count again from the date just chosen.
            if range.from >= from {
                continue;
            }
            range.to = Some(LocalDate::parse(&from)?.prev_day().format_iso());
        }
        ranges.push(range);
    }
    ranges.push(PauseRange { from, to });
    ranges.sort_by(|a, b| a.from.cmp(&b.from));
    entry.pause_ranges = ranges;
    entry.updated_at = now_ms;
    Ok(entry.clone())
}

/// Resumes a paused one-time entry (optionally moving its date), or ends a rule's pause on the day before
/// `resume_period_or_date`'s period starts. A pause that starts later than that is cancelled. `paused_in` names a period
/// of the pause to end. Without it, that is the one with no end, or else the one running now or coming next.
pub fn resume_entry(
    data: &mut KagenData,
    entry_id: &str,
    resume_period_or_date: &str,
    move_one_time_to_date: Option<&str>,
    paused_in: Option<&str>,
    now_ms: u64,
) -> Result<Entry, String> {
    let idx = entry_index(data, entry_id)?;
    if data.entries[idx].schedule == EntrySchedule::OneTime {
        if let Some(new_date) = move_one_time_to_date {
            let parsed = LocalDate::parse(new_date)?;
            data.entries[idx].date = parsed.format_iso();
        }
        data.entries[idx].paused = false;
        data.entries[idx].updated_at = now_ms;
        return Ok(data.entries[idx].clone());
    }

    let resume_period = period_by_id(resume_period_or_date, data)?;
    let named = paused_in.and_then(|id| period_by_id(id, data).ok());
    let close_before = LocalDate::parse(&resume_period.start)?
        .prev_day()
        .format_iso();

    let entry = &mut data.entries[idx];
    let ends_later = |r: &PauseRange| r.to.as_deref().is_none_or(|to| to > close_before.as_str());
    let target = named
        .and_then(|period| {
            entry.pause_ranges.iter().position(|r| {
                ends_later(r)
                    && r.from <= period.end
                    && r.to.as_deref().is_none_or(|to| to >= period.start.as_str())
            })
        })
        .or_else(|| entry.pause_ranges.iter().position(|r| r.to.is_none()))
        .or_else(|| entry.pause_ranges.iter().position(ends_later));
    if let Some(target) = target {
        if close_before < entry.pause_ranges[target].from {
            // Resumed inside the period it was paused in, or before it started.
            entry.pause_ranges.remove(target);
        } else {
            entry.pause_ranges[target].to = Some(close_before);
        }
        entry.updated_at = now_ms;
    }
    Ok(entry.clone())
}

pub(crate) fn entry_index(data: &KagenData, entry_id: &str) -> Result<usize, String> {
    data.entries
        .iter()
        .position(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))
}

/// When this period starts, and the `following` ones after it.
pub fn period_starts(
    data: &KagenData,
    period_id: &str,
    following: usize,
) -> Result<Vec<String>, String> {
    let mut period = period_by_id(period_id, data)?;
    let mut starts = vec![period.start.clone()];
    for _ in 0..following {
        period = shift_period(&period.id, 1, data)?;
        starts.push(period.start.clone());
    }
    Ok(starts)
}

/// Raw occurrence generated from a single `Entry` rule (before period overrides).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawOccurrence<'a> {
    pub entry: &'a Entry,
    pub date: String,
    pub period_id: String,
    pub instalment_index: Option<u32>,
    pub paused: bool,
    /// The first day that counts again, when the pause it falls in has an end.
    pub resumes_on: Option<String>,
}

/// Expands all occurrences of `entry` through `up_to_date` (inclusive).
pub fn expand_entry_occurrences<'a>(
    entry: &'a Entry,
    data: &KagenData,
    up_to_date: LocalDate,
) -> Vec<RawOccurrence<'a>> {
    let Ok(anchor) = LocalDate::parse(&entry.date) else {
        return Vec::new();
    };
    let explicit_end = entry
        .end_date
        .as_deref()
        .and_then(|s| LocalDate::parse(s).ok());
    let hard_limit = match explicit_end {
        Some(end) => end.min(up_to_date),
        None => up_to_date,
    };

    // A payment made before the pause started stays made.
    let pause_for = |date: &str| {
        entry
            .matching_pause_range(date)
            .filter(|range| !is_paid_before(data, &entry.id, date, &range.from))
    };

    let mut out = Vec::new();
    match entry.schedule {
        EntrySchedule::OneTime => {
            if anchor <= hard_limit
                && let Ok(p) = period_for_date(&entry.date, data)
            {
                out.push(RawOccurrence {
                    entry,
                    date: entry.date.clone(),
                    period_id: p.id,
                    instalment_index: None,
                    paused: entry.paused,
                    resumes_on: None,
                });
            }
        }
        EntrySchedule::Instalment => {
            let count = entry.total_months.unwrap_or(1).max(1);
            let mut emitted_active = 0u32;
            let mut step = 0i32;
            let max_steps = count as i32 + 240;
            while emitted_active < count && step < max_steps {
                let d = anchor.add_months_clamped(step);
                if d > hard_limit {
                    break;
                }
                let ds = d.format_iso();
                if let Ok(p) = period_for_date(&ds, data) {
                    if let Some(range) = pause_for(&ds) {
                        if range.to.is_some() {
                            out.push(RawOccurrence {
                                entry,
                                date: ds,
                                period_id: p.id,
                                instalment_index: Some(
                                    entry.instalment_offset + emitted_active + 1,
                                ),
                                paused: true,
                                resumes_on: range.resumes_on(),
                            });
                        } else {
                            let pause_start_period = period_for_date(&range.from, data).ok();
                            if pause_start_period
                                .as_ref()
                                .is_some_and(|psp| psp.id == p.id)
                            {
                                out.push(RawOccurrence {
                                    entry,
                                    date: ds,
                                    period_id: p.id,
                                    instalment_index: Some(
                                        entry.instalment_offset + emitted_active + 1,
                                    ),
                                    paused: true,
                                    resumes_on: range.resumes_on(),
                                });
                            } else if pause_start_period
                                .as_ref()
                                .is_none_or(|psp| p.start.as_str() > psp.end.as_str())
                            {
                                break;
                            }
                        }
                    } else {
                        emitted_active += 1;
                        out.push(RawOccurrence {
                            entry,
                            date: ds,
                            period_id: p.id,
                            instalment_index: Some(entry.instalment_offset + emitted_active),
                            paused: false,
                            resumes_on: None,
                        });
                    }
                }
                step += 1;
            }
        }
        EntrySchedule::Recurring => {
            let freq = entry.frequency_months.unwrap_or(1).max(1) as i32;
            let mut step = 0i32;
            loop {
                let d = anchor.add_months_clamped(step * freq);
                if d > hard_limit {
                    break;
                }
                let ds = d.format_iso();
                if let Ok(p) = period_for_date(&ds, data) {
                    if let Some(range) = pause_for(&ds) {
                        // With no end, it would fill every period to come, so only the first one shows it.
                        if range.to.is_some()
                            || period_for_date(&range.from, data)
                                .ok()
                                .is_some_and(|psp| psp.id == p.id)
                        {
                            out.push(RawOccurrence {
                                entry,
                                date: ds,
                                period_id: p.id,
                                instalment_index: None,
                                paused: true,
                                resumes_on: range.resumes_on(),
                            });
                        }
                    } else {
                        out.push(RawOccurrence {
                            entry,
                            date: ds,
                            period_id: p.id,
                            instalment_index: None,
                            paused: false,
                            resumes_on: None,
                        });
                    }
                }
                step += 1;
                if step > 1200 {
                    break;
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod pause_tests {
    use super::*;
    use crate::model::EntryKind;
    use crate::projections::{compute_period_summary, compute_recurring_rules};

    const TODAY: &str = "2027-01-20";

    fn budget(schedule: EntrySchedule) -> KagenData {
        let mut data = KagenData::empty();
        data.entries.push(Entry {
            id: "rule-1".into(),
            series_id: "rule".into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind: EntryKind::Expense,
            schedule,
            name: "Rule".into(),
            subtitle: None,
            account_id: crate::accounts::checking_id(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "other".into(),
            amount_minor: 10_000,
            date: "2026-12-10".into(),
            frequency_months: (schedule == EntrySchedule::Recurring).then_some(1),
            end_date: None,
            total_months: (schedule == EntrySchedule::Instalment).then_some(4),
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 1,
        });
        data
    }

    fn pause(data: &mut KagenData, from: &str, until: Option<&str>) {
        pause_entry(data, "rule-1", from, until, 10).unwrap();
    }

    fn resume(data: &mut KagenData, paused_in: Option<&str>) {
        resume_entry(data, "rule-1", TODAY, None, paused_in, 20).unwrap();
    }

    /// Month and instalment of each payment, with brackets around the paused ones.
    fn months(data: &KagenData) -> String {
        let end = LocalDate::parse("2027-08-31").unwrap();
        expand_entry_occurrences(&data.entries[0], data, end)
            .iter()
            .map(|o| {
                let step = o
                    .instalment_index
                    .map(|i| format!("#{i}"))
                    .unwrap_or_default();
                let month = &o.date[2..7];
                if o.paused {
                    format!("[{month}{step}]")
                } else {
                    format!("{month}{step}")
                }
            })
            .collect::<Vec<_>>()
            .join(" ")
    }

    #[test]
    fn pausing_one_period_moves_the_remaining_instalments_back() {
        let mut data = budget(EntrySchedule::Instalment);
        pause(&mut data, "2027-01-01", Some("2027-02-01"));
        assert_eq!(months(&data), "26-12#1 [27-01#2] 27-02#2 27-03#3 27-04#4");

        let january = compute_period_summary(&data, "2027-01-01", TODAY).unwrap();
        assert_eq!(january.total_planned_expenses_minor, 0);
        assert_eq!(january.entries[0].resumes_on.as_deref(), Some("2027-02-01"));

        // The next one as well: both stay visible.
        pause(&mut data, "2027-02-01", Some("2027-03-01"));
        assert_eq!(
            months(&data),
            "26-12#1 [27-01#2] [27-02#2] 27-03#2 27-04#3 27-05#4"
        );
    }

    #[test]
    fn payments_count_again_from_the_chosen_date() {
        let mut data = budget(EntrySchedule::Recurring);
        pause(&mut data, "2027-01-01", Some("2027-04-10"));
        assert_eq!(
            months(&data),
            "26-12 [27-01] [27-02] [27-03] 27-04 27-05 27-06 27-07 27-08"
        );
        pause(&mut data, "2027-01-01", Some("2027-04-11"));
        assert_eq!(
            months(&data),
            "26-12 [27-01] [27-02] [27-03] [27-04] 27-05 27-06 27-07 27-08"
        );
        assert!(pause_entry(&mut data, "rule-1", "2027-02-01", Some("2027-02-01"), 11).is_err());

        let rule = &compute_recurring_rules(&data, TODAY).unwrap()[0];
        assert!(rule.paused && !rule.ended);
        assert_eq!(rule.paused_since.as_deref(), Some("2027-01-01"));
        assert_eq!(rule.resumes_on.as_deref(), Some("2027-04-11"));
        assert_eq!(rule.next_due_date.as_deref(), Some("2027-05-10"));
    }

    #[test]
    fn a_new_pause_replaces_what_it_overlaps() {
        let mut data = budget(EntrySchedule::Recurring);
        pause(&mut data, "2027-01-01", Some("2027-05-01"));
        pause(&mut data, "2027-03-01", Some("2027-04-01"));
        assert_eq!(
            months(&data),
            "26-12 [27-01] [27-02] [27-03] 27-04 27-05 27-06 27-07 27-08"
        );
        // With no end, it also covers the dated ones after it.
        pause(&mut data, "2027-07-01", Some("2027-08-01"));
        pause(&mut data, "2027-06-01", None);
        assert_eq!(
            months(&data),
            "26-12 [27-01] [27-02] [27-03] 27-04 27-05 [27-06]"
        );
    }

    #[test]
    fn a_dated_pause_can_end_early() {
        // Started this period: cancelled.
        let mut data = budget(EntrySchedule::Recurring);
        pause(&mut data, "2027-01-01", Some("2027-04-01"));
        resume(&mut data, Some("2027-03-01"));
        assert!(data.entries[0].pause_ranges.is_empty());

        // Started earlier: this period counts again, the earlier ones stay paused.
        pause(&mut data, "2026-12-01", Some("2027-04-01"));
        resume(&mut data, None);
        assert_eq!(
            months(&data),
            "[26-12] 27-01 27-02 27-03 27-04 27-05 27-06 27-07 27-08"
        );

        // Over already: nothing to end.
        let before = data.entries[0].clone();
        resume(&mut data, Some("2026-12-01"));
        assert_eq!(data.entries[0], before);

        // Of two to come, only the one that was picked.
        pause(&mut data, "2027-03-01", Some("2027-04-01"));
        pause(&mut data, "2027-06-01", Some("2027-07-01"));
        let rule = &compute_recurring_rules(&data, TODAY).unwrap()[0];
        assert!(!rule.paused);
        assert_eq!(rule.paused_since.as_deref(), Some("2027-03-01"));
        resume(&mut data, Some("2027-06-01"));
        assert_eq!(
            months(&data),
            "[26-12] 27-01 27-02 [27-03] 27-04 27-05 27-06 27-07 27-08"
        );
    }

    #[test]
    fn periods_start_where_they_were_moved_to() {
        let mut data = KagenData::empty();
        ensure_period_record(&mut data, "2027-02-01", 5).unwrap();
        nudge_period_start_with_mode(
            &mut data,
            "2027-02-01",
            "2027-02-03",
            NudgePeriodMode::OneOffStartOnly,
            5,
        )
        .unwrap();
        assert_eq!(
            period_starts(&data, "2027-01-01", 3).unwrap(),
            ["2027-01-01", "2027-02-03", "2027-03-01", "2027-04-01"]
        );
    }
}

#[cfg(test)]
mod moved_period_tests {
    use super::*;
    use crate::merge::merge_data;
    use crate::model::EntryKind;
    use crate::payments::by_period::set_entry_override;
    use crate::projections::{compute_period_summary, resolve_period_occurrences};
    use crate::storage::{parse_budget, serialize_budget};

    const TODAY: &str = "2027-02-10";

    /// Periods start on the 1st. Rent on the 5th and a gym on the 20th of each month.
    pub(super) fn budget() -> KagenData {
        let mut data = KagenData::empty();
        data.entries = vec![rule("rent", "2026-11-05"), rule("gym", "2026-11-20")];
        data
    }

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

    pub(super) fn skip(data: &mut KagenData, entry_id: &str, period_id: &str) {
        let patch = OverridePatch {
            skipped: Some(true),
            ..OverridePatch::default()
        };
        set_entry_override(data, entry_id, period_id, patch, 5).unwrap();
    }

    fn saved(data: &KagenData) -> Vec<String> {
        let mut periods = data.periods.clone();
        periods.sort_by(|a, b| a.start.cmp(&b.start));
        let line = |p: &PeriodRecord| format!("{} {}..{}", p.id, p.start, p.end);
        periods.iter().map(line).collect()
    }

    /// The payments of the period this day is in, as the window shows them.
    fn payments(data: &KagenData, day: &str) -> Vec<String> {
        let id = period_for_date(day, data).unwrap().id;
        let period = period_by_id(&id, data).unwrap();
        assert!(period.start.as_str() <= day && day <= period.end.as_str());
        let mut rows = resolve_period_occurrences(data, &period, TODAY);
        rows.sort_by(|a, b| a.date.cmp(&b.date));
        rows.iter()
            .map(|o| format!("{}{}", o.date, if o.skipped { " skipped" } else { "" }))
            .collect()
    }

    fn reopened(data: &KagenData) -> KagenData {
        parse_budget(&serialize_budget(data, false).unwrap()).unwrap()
    }

    #[test]
    fn moving_a_start_later_keeps_both_periods() {
        for (mode, end, next) in [
            (NudgePeriodMode::ShiftFullPeriod, "2027-03-02", "2027-03-03"),
            (NudgePeriodMode::OneOffStartOnly, "2027-02-28", "2027-03-01"),
        ] {
            let mut data = budget();
            skip(&mut data, "gym-1", "2027-02-01");
            nudge_period_start_with_mode(&mut data, "2027-02-01", "2027-02-03", mode, 10).unwrap();
            assert_eq!(
                saved(&data),
                [
                    "2027-01-01 2027-01-01..2027-02-02".to_string(),
                    format!("2027-02-01 2027-02-03..{end}")
                ]
            );
            assert_eq!(payments(&data, "2027-01-10"), ["2027-01-05", "2027-01-20"]);
            assert_eq!(payments(&data, TODAY), ["2027-02-05", "2027-02-20 skipped"]);
            let after = shift_period("2027-02-01", 1, &data).unwrap();
            assert_eq!(after.start, next);
            assert_eq!(shift_period(&after.id, -1, &data).unwrap().id, "2027-02-01");

            // A starting balance goes where it was typed, for every account.
            let today = period_for_date(TODAY, &data).unwrap().id;
            let record = ensure_period_record(&mut data, &today, 11).unwrap();
            record.starting_balance_minor = Some(70_000);
            record.other_balances.insert("joint".into(), 5_000);
            let january = data.periods.iter().find(|p| p.id == "2027-01-01").unwrap();
            assert!(january.balances().is_empty());
            let february = compute_period_summary(&data, &today, TODAY).unwrap();
            assert_eq!(february.starting_balance_minor, 70_000);

            // Opening and syncing it changes nothing more.
            assert_eq!(saved(&reopened(&data)), saved(&data));
            assert_eq!(
                saved(&merge_data(&data, &reopened(&data), 20)),
                saved(&data)
            );
        }
    }

    #[test]
    fn a_day_inside_a_saved_period_never_saves_another_one() {
        let mut data = budget();
        nudge_period_start(&mut data, "2027-02-01", "2027-02-10", 10).unwrap();
        // February 5 belongs to January now.
        let record = ensure_period_record(&mut data, "2027-02-05", 11).unwrap();
        assert_eq!(record.id, "2027-01-01");
        assert_eq!(data.periods.len(), 2);
    }

    #[test]
    fn moving_a_start_earlier_leaves_no_days_over() {
        for mode in [
            NudgePeriodMode::ShiftFullPeriod,
            NudgePeriodMode::OneOffStartOnly,
        ] {
            let mut data = budget();
            nudge_period_start_with_mode(&mut data, "2027-02-01", "2027-01-28", mode, 10).unwrap();
            assert_eq!(
                saved(&data),
                [
                    "2027-01-01 2027-01-01..2027-01-27",
                    "2027-02-01 2027-01-28..2027-02-28"
                ]
            );
            assert_eq!(
                shift_period("2027-02-01", 1, &data).unwrap().id,
                "2027-03-01"
            );

            // With February saved from the 3rd, January still ends right before it.
            let mut data = budget();
            nudge_period_start(&mut data, "2027-02-01", "2027-02-03", 10).unwrap();
            nudge_period_start_with_mode(&mut data, "2027-01-01", "2026-12-28", mode, 11).unwrap();
            assert_eq!(
                saved(&data),
                [
                    "2026-12-01 2026-12-01..2026-12-27",
                    "2027-01-01 2026-12-28..2027-02-02",
                    "2027-02-01 2027-02-03..2027-03-02"
                ]
            );
            for day in ["2027-01-29", "2027-02-01"] {
                assert_eq!(period_for_date(day, &data).unwrap().id, "2027-01-01");
            }
        }
    }

    /// What Kagen 0.4.26 and older saved after moving February to the 3rd: two periods with January's ID.
    fn saved_twice() -> KagenData {
        let mut data = budget();
        skip(&mut data, "gym-1", "2027-02-01");
        let bounds = |start: &str, end: &str| PeriodBounds {
            id: "2027-01-01".into(),
            start: start.into(),
            end: end.into(),
            stored: true,
        };
        data.periods = vec![
            empty_record(&bounds("2027-01-01", "2027-02-02"), 10),
            empty_record(&bounds("2027-02-03", "2027-03-02"), 10),
        ];
        data
    }

    #[test]
    fn a_period_saved_under_anothers_id_is_repaired_when_opened() {
        let data = reopened(&saved_twice());
        assert_eq!(
            saved(&data),
            [
                "2027-01-01 2027-01-01..2027-02-02",
                "2027-02-03 2027-02-03..2027-03-02"
            ]
        );
        assert!(data.periods.iter().all(|p| p.updated_at == 10));
        assert_eq!(payments(&data, "2027-01-10"), ["2027-01-05", "2027-01-20"]);
        assert_eq!(payments(&data, TODAY), ["2027-02-05", "2027-02-20 skipped"]);
        // Once is enough, and a healthy budget isn't touched.
        assert_eq!(reopened(&data), data);
        let mut healthy = budget();
        nudge_period_start(&mut healthy, "2027-02-01", "2027-02-03", 10).unwrap();
        let before = healthy.clone();
        repair_periods(&mut healthy);
        assert_eq!(healthy, before);
    }

    #[test]
    fn devices_agree_after_a_repair_whoever_syncs_first() {
        let repaired = reopened(&saved_twice());
        // Both repaired it on their own.
        assert_eq!(
            saved(&merge_data(&repaired, &reopened(&saved_twice()), 20)),
            saved(&repaired)
        );

        // The other one lost February in a sync, like 0.4.26 does, and has the skip under its old ID. Since then it
        // saved February from the 3rd with a balance, and March.
        let mut other = budget();
        skip(&mut other, "gym-1", "2027-02-01");
        other.periods = vec![saved_twice().periods[0].clone()];
        for (start, balance) in [("2027-02-03", Some(70_000)), ("2027-03-01", None)] {
            let record = ensure_period_record(&mut other, start, 15).unwrap();
            record.starting_balance_minor = balance;
        }
        let here = merge_data(&repaired, &other, 20);
        let there = merge_data(&other, &repaired, 20);
        for data in [&here, &there] {
            assert_eq!(
                saved(data),
                [
                    "2027-01-01 2027-01-01..2027-02-02",
                    "2027-02-03 2027-02-03..2027-02-28",
                    "2027-03-01 2027-03-01..2027-03-31"
                ]
            );
            assert_eq!(data.periods[1].starting_balance_minor, Some(70_000));
            assert_eq!(payments(data, TODAY), ["2027-02-05", "2027-02-20 skipped"]);
            assert_eq!(data.period_overrides.len(), 1);
        }
        assert_eq!(merge_data(&here, &there, 30).periods, here.periods);
    }

    #[test]
    fn periods_of_two_devices_never_overlap() {
        let mut here = budget();
        nudge_period_start(&mut here, "2027-02-01", "2027-02-03", 10).unwrap();
        let mut there = budget();
        ensure_period_record(&mut there, "2027-03-01", 11).unwrap();
        for merged in [merge_data(&here, &there, 20), merge_data(&there, &here, 20)] {
            assert_eq!(
                saved(&merged)[1..],
                [
                    "2027-02-01 2027-02-03..2027-02-28",
                    "2027-03-01 2027-03-01..2027-03-31"
                ]
            );
        }
    }
}

#[cfg(test)]
mod forward_edit_tests {
    use super::moved_period_tests::{budget, skip};
    use super::*;
    use crate::merge::merge_data;
    use crate::payments::by_period::{
        confirm_payment, expect_payment_late, pay_early, set_entry_override,
    };
    use crate::payments::compute_overdue;
    use crate::projections::resolve_period_occurrences;

    const TODAY: &str = "2027-02-10";

    fn change(data: &mut KagenData, period_id: &str, patch: OverridePatch) {
        set_entry_override(data, "gym-1", period_id, patch, 5).unwrap();
    }

    /// What "This Period Only" sends: every field, changed or not.
    fn from_window(name: &str, date: &str, amount_minor: i64) -> OverridePatch {
        OverridePatch {
            name: Some(Some(name.into())),
            subtitle: Some(None),
            category_id: Some(Some("other".into())),
            amount_minor: Some(Some(amount_minor)),
            date: Some(Some(date.into())),
            ..OverridePatch::default()
        }
    }

    /// Edits the gym from this period onward, and returns its new version.
    fn edit_from(data: &mut KagenData, period_id: &str, patch: EntryPatch) -> String {
        edit_entry_forward(data, "gym-1", period_id, patch, String::new(), 10)
            .unwrap()
            .id
    }

    fn costs(amount_minor: i64) -> EntryPatch {
        EntryPatch {
            amount_minor: Some(amount_minor),
            ..EntryPatch::default()
        }
    }

    /// The gym's payments, one line per period from January to May.
    fn gym(data: &KagenData) -> Vec<String> {
        let mut lines = Vec::new();
        for month in 1..=5 {
            let period = period_by_id(&format!("2027-{month:02}-01"), data).unwrap();
            let rows = resolve_period_occurrences(data, &period, TODAY);
            let line = |o: &crate::projections::OccurrenceView| {
                let mark = if o.skipped { " skipped" } else { "" };
                format!("{} {} {}{mark}", o.name, &o.date[5..], o.amount_minor)
            };
            let ours = rows.iter().filter(|o| o.series_id == "gym");
            lines.push(ours.map(line).collect::<Vec<_>>().join(", "));
        }
        lines
    }

    #[test]
    fn later_skips_follow_the_rule() {
        let mut data = budget();
        for period in ["2027-01-01", "2027-02-01", "2027-04-01"] {
            skip(&mut data, "gym-1", period);
        }
        let before = data.clone();
        edit_from(&mut data, "2027-02-01", costs(12_000));
        let expected = [
            "gym 01-20 10000 skipped",
            "gym 02-20 12000",
            "gym 03-20 12000",
            "gym 04-20 12000 skipped",
            "gym 05-20 12000",
        ];
        assert_eq!(gym(&data), expected);
        // January's stays with the version it belongs to.
        let ids: Vec<&str> = data
            .period_overrides
            .iter()
            .map(|o| o.id.as_str())
            .collect();
        assert_eq!(ids, ["gym-1@2027-01-20", "gym-2@2027-04-20"]);

        // A second edit, and a device that hasn't seen the first one, keep it too.
        for merged in [
            merge_data(&data, &before, 20),
            merge_data(&before, &data, 20),
        ] {
            assert_eq!(gym(&merged), expected);
            assert_eq!(merged.period_overrides.len(), 2);
        }
        edit_entry_forward(
            &mut data,
            "gym-2",
            "2027-03-01",
            costs(13_000),
            String::new(),
            30,
        )
        .unwrap();
        assert_eq!(gym(&data)[3], "gym 04-20 13000 skipped");
    }

    #[test]
    fn later_edits_keep_only_what_was_changed() {
        let mut data = budget();
        change(
            &mut data,
            "2027-03-01",
            from_window("gym", "2027-03-20", 99_000),
        );
        change(
            &mut data,
            "2027-04-01",
            from_window("gym", "2027-04-22", 10_000),
        );
        change(
            &mut data,
            "2027-05-01",
            from_window("Trial", "2027-05-20", 10_000),
        );
        // As older versions saved them, with every field.
        for ov in &mut data.period_overrides {
            ov.name.get_or_insert("gym".into());
            ov.category_id.get_or_insert("other".into());
            ov.amount_minor.get_or_insert(10_000);
        }
        let patch = EntryPatch {
            name: Some("Fitness".into()),
            subtitle: Some(Some("Plus".into())),
            category_id: Some("subscriptions".into()),
            date: Some("2027-02-25".into()),
            ..costs(12_000)
        };
        let id = edit_from(&mut data, "2027-02-01", patch);
        assert_eq!(
            gym(&data),
            [
                "gym 01-20 10000",
                "Fitness 02-25 12000",
                "Fitness 03-25 99000",
                "Fitness 04-22 12000",
                "Trial 05-25 12000"
            ]
        );
        for ov in &data.period_overrides {
            assert_eq!(ov.entry_id, id);
            assert_eq!((&ov.category_id, &ov.subtitle), (&None, &None));
            // Recent still shows when they were changed, not when they were handed over.
            assert_eq!(ov.last_edit(), 5);
        }
    }

    #[test]
    fn the_period_edited_from_takes_the_new_values() {
        // Both when the rule goes back further, and when it starts in that very period.
        for since in ["2026-11-20", "2027-02-20"] {
            let mut data = budget();
            data.entries[1].date = since.into();
            change(
                &mut data,
                "2027-02-01",
                from_window("Trial", "2027-02-22", 60_000),
            );
            skip(&mut data, "gym-1", "2027-04-01");
            let patch = EntryPatch {
                date: Some("2027-02-25".into()),
                ..costs(12_000)
            };
            edit_from(&mut data, "2027-02-01", patch);
            assert_eq!(
                gym(&data)[1..4],
                [
                    "gym 02-25 12000",
                    "gym 03-25 12000",
                    "gym 04-25 12000 skipped"
                ],
                "{since}"
            );
            assert_eq!(data.period_overrides.len(), 1);
        }
    }

    #[test]
    fn payments_made_or_put_off_stay_so() {
        let mut data = budget();
        data.entries[1].confirm_from = Some("2026-11-20".into());
        for (period, day) in [
            ("2026-11-01", "2026-11-20"),
            ("2026-12-01", "2026-12-20"),
            ("2027-01-01", "2027-01-20"),
        ] {
            confirm_payment(&mut data, "gym-1", period, day, None, 5).unwrap();
        }
        confirm_payment(
            &mut data,
            "gym-1",
            "2027-02-01",
            "2027-02-08",
            Some(9_000),
            5,
        )
        .unwrap();
        expect_payment_late(&mut data, "gym-1", "2027-03-01", Some("2027-03-28"), 5).unwrap();
        skip(&mut data, "gym-1", "2027-04-01");
        edit_from(&mut data, "2027-02-01", costs(12_000));
        assert_eq!(
            gym(&data)[1..],
            [
                "gym 02-08 12000",
                "gym 03-28 12000",
                "gym 04-20 12000 skipped",
                "gym 05-20 12000"
            ]
        );
        let late = |data: &KagenData, day: &str| -> Vec<String> {
            let rows = compute_overdue(data, day).unwrap();
            rows.iter().map(|o| o.date.clone()).collect()
        };
        assert!(late(&data, TODAY).is_empty());
        // The skipped one never comes back as overdue.
        assert_eq!(late(&data, "2027-05-02"), ["2027-03-28"]);
    }

    #[test]
    fn paying_early_keeps_later_changes() {
        let mut data = budget();
        skip(&mut data, "gym-1", "2027-03-01");
        change(
            &mut data,
            "2027-04-01",
            from_window("gym", "2027-04-20", 99_000),
        );
        pay_early(&mut data, "gym-1", "2027-02-01", "2027-02-10", true, 10).unwrap();
        assert_eq!(
            gym(&data)[1..],
            [
                "gym 02-10 10000",
                "gym 03-10 10000 skipped",
                "gym 04-10 99000",
                "gym 05-10 10000"
            ]
        );

        // Due on the last day of a period, so the rule goes on right where the next one starts.
        let mut data = budget();
        data.entries[1].date = "2026-11-28".into();
        skip(&mut data, "gym-1", "2027-03-01");
        pay_early(&mut data, "gym-1", "2027-02-01", "2027-02-10", true, 10).unwrap();
        assert_eq!(gym(&data)[2], "gym 03-10 10000 skipped");
    }

    #[test]
    fn instalments_and_pauses_keep_their_count() {
        let mut data = budget();
        data.entries[1].schedule = EntrySchedule::Instalment;
        data.entries[1].frequency_months = None;
        data.entries[1].total_months = Some(6);
        skip(&mut data, "gym-1", "2027-04-01");
        pause_entry(&mut data, "gym-1", "2027-03-01", Some("2027-04-01"), 6).unwrap();
        let count = |data: &KagenData| -> Vec<(String, Option<u32>, bool, bool)> {
            (1..=5)
                .flat_map(|month| {
                    let period = period_by_id(&format!("2027-{month:02}-01"), data).unwrap();
                    resolve_period_occurrences(data, &period, TODAY)
                })
                .filter(|o| o.series_id == "gym")
                .map(|o| (o.date, o.instalment_index, o.paused, o.skipped))
                .collect()
        };
        let before = count(&data);
        assert!(before.iter().any(|row| row.2) && before.iter().any(|row| row.3));
        edit_from(&mut data, "2027-02-01", costs(12_000));
        assert_eq!(count(&data), before);
    }

    #[test]
    fn renaming_every_period_reaches_those_changed_for_themselves() {
        let mut data = budget();
        change(
            &mut data,
            "2027-03-01",
            from_window("gym", "2027-03-20", 99_000),
        );
        change(
            &mut data,
            "2027-04-01",
            from_window("Trial", "2027-04-20", 10_000),
        );
        data.period_overrides[0].name = Some("gym".into());
        edit_series_details(&mut data, "gym", Some("Fitness".into()), None, 10);
        assert_eq!(
            gym(&data)[2..],
            [
                "Fitness 03-20 99000",
                "Trial 04-20 10000",
                "Fitness 05-20 10000"
            ]
        );
    }

    #[test]
    fn saving_without_a_change_saves_nothing() {
        let mut data = budget();
        change(
            &mut data,
            "2027-03-01",
            from_window("gym", "2027-03-20", 10_000),
        );
        assert!(data.period_overrides.is_empty() && data.tombstones.is_empty());

        // Taking a skip back leaves nothing behind, on other devices either.
        skip(&mut data, "gym-1", "2027-03-01");
        let other = data.clone();
        let patch = OverridePatch {
            skipped: Some(false),
            ..OverridePatch::default()
        };
        set_entry_override(&mut data, "gym-1", "2027-03-01", patch, 8).unwrap();
        assert!(data.period_overrides.is_empty());
        assert!(merge_data(&other, &data, 20).period_overrides.is_empty());
        // And it can be skipped again.
        set_entry_override(
            &mut data,
            "gym-1",
            "2027-03-01",
            OverridePatch {
                skipped: Some(true),
                ..OverridePatch::default()
            },
            9,
        )
        .unwrap();
        assert_eq!(merge_data(&other, &data, 20).period_overrides.len(), 1);
    }
}
