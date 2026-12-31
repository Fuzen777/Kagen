use crate::date::{LocalDate, clamped_date};
use crate::merge::record_tombstone;
use crate::model::{
    CancelReminder, Entry, EntrySchedule, KagenData, PauseRange, PeriodOverride, PeriodRecord,
    TombstoneEntity, default_categories, normalize_cancel_reminder, normalize_optional_text,
};
use crate::payments::{due_date_in, hand_over_payments, is_paid_before};
use serde::{Deserialize, Serialize};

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
    let rec = PeriodRecord {
        id: bounds.id.clone(),
        start: bounds.start,
        end: bounds.end,
        starting_balance_minor: None,
        starting_balance_confirmed: false,
        updated_at: now_ms,
    };
    data.periods.push(rec);
    let idx = data.periods.len() - 1;
    Ok(&mut data.periods[idx])
}

/// Nudges one period's start date safely and keeps its predecessor's end aligned.
///
/// - `ShiftFullPeriod`: moves `start` to `new_start` AND recalculates `end` to `next month (day - 1)`
///   (clamped against any stored following period).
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
    starting_balance_minor: Option<i64>,
    starting_balance_confirmed: bool,
    now_ms: u64,
) {
    if starting_balance_minor.is_none() && !starting_balance_confirmed {
        return;
    }
    if let Some(existing) = data.periods.iter_mut().find(|p| p.id == target.id) {
        existing.start = target.start.clone();
        existing.end = target.end.clone();
        if starting_balance_minor.is_some() {
            existing.starting_balance_minor = starting_balance_minor;
        }
        existing.starting_balance_confirmed |= starting_balance_confirmed;
        existing.updated_at = now_ms;
    } else {
        data.periods.push(PeriodRecord {
            id: target.id.clone(),
            start: target.start.clone(),
            end: target.end.clone(),
            starting_balance_minor,
            starting_balance_confirmed,
            updated_at: now_ms,
        });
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
                    tombstones_to_add.push(rec.id);
                }
                if rec.starting_balance_minor.is_some() || rec.starting_balance_confirmed {
                    migrated.push((
                        target,
                        rec.starting_balance_minor,
                        rec.starting_balance_confirmed,
                        rec.updated_at,
                    ));
                }
            }

            // Apply older records first so the newest override wins if two map to the same target.
            migrated.sort_by_key(|m| m.3);
            for (target, start_bal, confirmed, _) in migrated {
                upsert_migrated_record(data, &target, start_bal, confirmed, now_ms);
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
            let mut carried_to_current: Option<(Option<i64>, bool)> = None;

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
                    if rec.starting_balance_minor.is_some() || rec.starting_balance_confirmed {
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
                        if rec.starting_balance_minor.is_some() || rec.starting_balance_confirmed {
                            carried_to_current =
                                Some((rec.starting_balance_minor, rec.starting_balance_confirmed));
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
                    tombstones_to_add.push(rec.id);
                }
                if rec.starting_balance_minor.is_some() || rec.starting_balance_confirmed {
                    upsert_migrated_record(
                        data,
                        &target,
                        rec.starting_balance_minor,
                        rec.starting_balance_confirmed,
                        now_ms,
                    );
                }
            }

            if let Some((start_bal, confirmed)) = carried_to_current {
                upsert_migrated_record(data, &new_current, start_bal, confirmed, now_ms);
            }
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

/// Applies a per-period override or skip without touching past or future periods.
pub fn set_entry_override(
    data: &mut KagenData,
    entry_id: &str,
    period_id: &str,
    patch: OverridePatch,
    now_ms: u64,
) -> Result<PeriodOverride, String> {
    let base_has_subtitle = data
        .entries
        .iter()
        .find(|e| e.id == entry_id)
        .ok_or_else(|| format!("Entry '{entry_id}' not found"))?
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
    let id = PeriodOverride::make_id(entry_id, period_id);
    if let Some(existing) = data.period_overrides.iter_mut().find(|o| o.id == id) {
        if let Some(skipped) = patch.skipped {
            existing.skipped = skipped;
        }
        if let Some(name) = patch.name {
            existing.name = name;
        }
        if let Some(sub) = patch.subtitle {
            existing.subtitle = resolve_override_subtitle(sub);
        }
        if let Some(cat) = patch.category_id {
            existing.category_id = cat;
        }
        if let Some(amt) = patch.amount_minor {
            existing.amount_minor = amt;
        }
        if let Some(date) = patch.date {
            existing.date = date;
        }
        if let Some(confirmed) = patch.confirmed {
            existing.confirmed = confirmed;
        }
        existing.updated_at = now_ms;
        return Ok(existing.clone());
    }

    let created = PeriodOverride {
        id,
        entry_id: entry_id.to_string(),
        period_id: period_id.to_string(),
        skipped: patch.skipped.unwrap_or(false),
        name: patch.name.flatten(),
        subtitle: patch.subtitle.and_then(resolve_override_subtitle),
        category_id: patch.category_id.flatten(),
        amount_minor: patch.amount_minor.flatten(),
        date: patch.date.flatten(),
        confirmed: patch.confirmed.flatten(),
        bulk_change: None,
        updated_at: now_ms,
    };
    data.period_overrides.push(created.clone());
    Ok(created)
}

/// Removes a per-period override (recording a tombstone so sync deletes it remotely too).
pub fn clear_entry_override(data: &mut KagenData, entry_id: &str, period_id: &str, now_ms: u64) {
    let id = PeriodOverride::make_id(entry_id, period_id);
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
        target.updated_at = now_ms;
        return Ok(target.clone());
    }

    split_rule(
        data,
        old_idx,
        from_start,
        next_start_date,
        patch,
        new_entry_id,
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
            .frequency_months
            .is_none_or(|v| v.max(1) == rule.frequency_months.unwrap_or(1).max(1))
        && patch
            .date
            .as_ref()
            .is_none_or(|v| due_date_in(data, &rule.id, from_period_id).is_ok_and(|due| due == *v))
}

/// Ends a rule the day before `split_on` and continues it with a linked one whose first payment is on `first_date`.
pub(crate) fn split_rule(
    data: &mut KagenData,
    old_idx: usize,
    split_on: LocalDate,
    first_date: LocalDate,
    patch: EntryPatch,
    new_entry_id: String,
    now_ms: u64,
) -> Result<Entry, String> {
    let old_snapshot = data.entries[old_idx].clone();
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
    let (old_reminder, successor_reminder) = if old_snapshot.kind.is_savings() {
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
    let old_id = data.entries[old_idx].id.clone();
    data.entries.push(successor.clone());
    hand_over_payments(data, &old_id, &successor.id, &split_iso, now_ms);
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
    let pause_for = |date: &str, period_id: &str| {
        entry
            .matching_pause_range(date)
            .filter(|range| !is_paid_before(data, &entry.id, period_id, &range.from))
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
                    if let Some(range) = pause_for(&ds, &p.id) {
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
                    if let Some(range) = pause_for(&ds, &p.id) {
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
