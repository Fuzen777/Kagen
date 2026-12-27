use crate::date::LocalDate;
use crate::model::{
    Category, EntryKind, EntrySchedule, KagenData, PeriodOverride, normalize_optional_text,
    resolve_category_color,
};
use crate::periods::{
    PeriodBounds, expand_entry_occurrences, period_by_id, period_for_date, shift_period,
};
use crate::reminders::{CancelReminderView, compute_reminders};
use crate::savings::build_savings_timeline;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PeriodStatus {
    Past,
    Current,
    Future,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OccurrenceView {
    pub entry_id: String,
    pub series_id: String,
    pub series_version: u32,
    pub period_id: String,
    pub kind: EntryKind,
    pub schedule: EntrySchedule,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    pub category_id: String,
    pub amount_minor: i64,
    pub date: String,
    pub base_date: String,
    pub frequency_months: Option<u32>,
    pub instalment_index: Option<u32>,
    pub total_months: Option<u32>,
    pub skipped: bool,
    #[serde(default)]
    pub paused: bool,
    pub overridden: bool,
    pub projected: bool,
    pub has_end_date: bool,
    #[serde(default)]
    pub has_cancel_reminder: bool,
    #[serde(default)]
    pub cancel_reminder_due: bool,
    #[serde(default)]
    pub savings_pool_negative: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub final_period_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BalancePoint {
    pub date: String,
    pub day_index: u32,
    pub balance_minor: i64,
    pub is_today: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryBreakdownItem {
    pub category_id: String,
    pub name: String,
    pub icon: String,
    pub color: Option<String>,
    pub amount_minor: i64,
    pub share_pct: f64,
    pub delta_pct: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodSummary {
    pub period_id: String,
    pub start: String,
    pub end: String,
    pub label: String,
    pub status: PeriodStatus,
    pub starting_balance_minor: i64,
    pub suggested_starting_balance_minor: i64,
    pub starting_balance_adjustment_minor: i64,
    pub first_entry_day_index: Option<u32>,
    pub starting_balance_overridden: bool,
    pub starting_balance_confirmed: bool,
    pub total_income_minor: i64,
    pub total_planned_expenses_minor: i64,
    pub total_savings_deposits_minor: i64,
    pub total_savings_withdrawals_minor: i64,
    pub net_savings_minor: i64,
    pub savings_pool_as_of_period_minor: i64,
    pub savings_pool_negative: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub savings_pool_earliest_dip_date: Option<String>,
    pub safe_to_spend_minor: i64,
    pub as_of_today_minor: i64,
    pub overdraft_limit_minor: i64,
    pub entries: Vec<OccurrenceView>,
    pub balance_curve: Vec<BalancePoint>,
    pub categories: Vec<CategoryBreakdownItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RadarView {
    pub upcoming: Vec<OccurrenceView>,
    pub renewals: Vec<OccurrenceView>,
    pub ending_instalments: Vec<OccurrenceView>,
    #[serde(default)]
    pub reminders: Vec<CancelReminderView>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InsightsPoint {
    pub period_id: String,
    pub label: String,
    pub income_minor: i64,
    pub expense_minor: i64,
    pub net_minor: i64,
    pub entry_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InsightsView {
    pub points: Vec<InsightsPoint>,
    pub avg_income_minor: i64,
    pub avg_expense_minor: i64,
    pub avg_net_minor: i64,
    pub total_income_minor: i64,
    pub total_expense_minor: i64,
    pub total_net_minor: i64,
}

pub fn format_period_label(bounds: &PeriodBounds) -> String {
    let s = LocalDate::parse(&bounds.start)
        .map(LocalDate::format_short)
        .unwrap_or_else(|_| bounds.start.clone());
    let e = LocalDate::parse(&bounds.end)
        .map(LocalDate::format_short)
        .unwrap_or_else(|_| bounds.end.clone());
    format!("{s} – {e}")
}

fn override_map(data: &KagenData) -> HashMap<&str, &PeriodOverride> {
    data.period_overrides
        .iter()
        .map(|o| (o.id.as_str(), o))
        .collect()
}

fn category_map(data: &KagenData) -> HashMap<&str, &Category> {
    data.categories.iter().map(|c| (c.id.as_str(), c)).collect()
}

/// Resolves all occurrences belonging to `bounds` (with per-period overrides applied).
pub fn resolve_period_occurrences(
    data: &KagenData,
    bounds: &PeriodBounds,
    today_str: &str,
) -> Vec<OccurrenceView> {
    let Ok(end_date) = LocalDate::parse(&bounds.end) else {
        return Vec::new();
    };
    let overrides = override_map(data);
    let reminder_map: HashMap<String, bool> = compute_reminders(data, today_str)
        .unwrap_or_default()
        .into_iter()
        .map(|r| (r.entry_id, r.is_due))
        .collect();
    let mut rows = Vec::new();

    for entry in &data.entries {
        for raw in expand_entry_occurrences(entry, data, end_date) {
            if raw.period_id != bounds.id {
                continue;
            }
            let ov_id = PeriodOverride::make_id(&entry.id, &bounds.id);
            let ov = overrides.get(ov_id.as_str()).copied();
            let date = ov
                .and_then(|o| o.date.clone())
                .unwrap_or_else(|| raw.date.clone());
            rows.push(OccurrenceView {
                entry_id: entry.id.clone(),
                series_id: entry.series_id.clone(),
                series_version: entry.series_version,
                period_id: bounds.id.clone(),
                kind: entry.kind,
                schedule: entry.schedule,
                name: ov
                    .and_then(|o| o.name.clone())
                    .unwrap_or_else(|| entry.name.clone()),
                subtitle: match ov.and_then(|o| o.subtitle.as_deref()) {
                    Some(raw) => normalize_optional_text(Some(raw.to_string())),
                    None => normalize_optional_text(entry.subtitle.clone()),
                },
                category_id: ov
                    .and_then(|o| o.category_id.clone())
                    .unwrap_or_else(|| entry.category_id.clone()),
                amount_minor: ov
                    .and_then(|o| o.amount_minor)
                    .unwrap_or(entry.amount_minor),
                projected: date.as_str() > today_str,
                date,
                base_date: entry.date.clone(),
                frequency_months: entry.frequency_months,
                instalment_index: raw.instalment_index,
                total_months: if entry.schedule == EntrySchedule::Instalment {
                    entry.total_months.map(|t| entry.instalment_offset + t)
                } else {
                    entry.total_months
                },
                skipped: ov.is_some_and(|o| o.skipped),
                paused: raw.paused,
                overridden: ov.is_some(),
                has_end_date: entry.end_date.is_some(),
                has_cancel_reminder: reminder_map.contains_key(&entry.id),
                cancel_reminder_due: reminder_map.get(&entry.id).copied().unwrap_or(false),
                savings_pool_negative: false,
                final_period_id: None,
            });
        }
    }

    rows.sort_by(|a, b| a.date.cmp(&b.date).then_with(|| a.name.cmp(&b.name)));
    rows
}

fn period_checking_net(entries: &[OccurrenceView]) -> i64 {
    entries
        .iter()
        .filter(|e| !e.skipped && !e.paused)
        .map(|e| e.kind.checking_delta(e.amount_minor))
        .sum()
}

fn period_real_income_expense(entries: &[OccurrenceView]) -> (i64, i64) {
    let mut income = 0i64;
    let mut expenses = 0i64;
    for e in entries {
        if e.skipped || e.paused {
            continue;
        }
        match e.kind {
            EntryKind::Income => income += e.amount_minor,
            EntryKind::Expense => expenses += e.amount_minor,
            EntryKind::SavingsDeposit | EntryKind::SavingsWithdrawal => {}
        }
    }
    (income, expenses)
}

fn period_savings_totals(entries: &[OccurrenceView]) -> (i64, i64) {
    let mut deposits = 0i64;
    let mut withdrawals = 0i64;
    for e in entries {
        if e.skipped || e.paused {
            continue;
        }
        match e.kind {
            EntryKind::SavingsDeposit => deposits += e.amount_minor,
            EntryKind::SavingsWithdrawal => withdrawals += e.amount_minor,
            EntryKind::Expense | EntryKind::Income => {}
        }
    }
    (deposits, withdrawals)
}

/// Computes the suggested starting balance for `period_id` from the preceding period's ending balance
/// (bounded safely so we only chain back across stored/occupied periods up to 36 months).
pub fn suggested_starting_balance(
    data: &KagenData,
    period_id: &str,
    today_str: &str,
) -> Result<i64, String> {
    let Ok(earliest_entry) = data
        .entries
        .iter()
        .filter_map(|e| LocalDate::parse(&e.date).ok())
        .min()
        .ok_or(())
    else {
        return Ok(0);
    };

    let mut chain: Vec<PeriodBounds> = Vec::new();
    let mut cursor = shift_period(period_id, -1, data)?;
    for _ in 0..36 {
        let has_override = data
            .periods
            .iter()
            .find(|p| p.id == cursor.id)
            .is_some_and(|p| p.starting_balance_minor.is_some());
        let cursor_end = LocalDate::parse(&cursor.end)?;
        chain.push(cursor.clone());
        if has_override || cursor_end < earliest_entry {
            break;
        }
        cursor = shift_period(&cursor.id, -1, data)?;
    }

    chain.reverse();
    let mut running = 0i64;
    for b in chain {
        if let Some(rec) = data.periods.iter().find(|p| p.id == b.id)
            && let Some(explicit) = rec.starting_balance_minor
        {
            running = explicit;
        }
        let occ = resolve_period_occurrences(data, &b, today_str);
        running += period_checking_net(&occ);
    }
    Ok(running)
}

fn category_totals(entries: &[OccurrenceView]) -> BTreeMap<String, i64> {
    let mut map = BTreeMap::new();
    for e in entries {
        if e.skipped || e.paused || e.kind != EntryKind::Expense {
            continue;
        }
        *map.entry(e.category_id.clone()).or_insert(0) += e.amount_minor;
    }
    map
}

pub fn compute_period_summary(
    data: &KagenData,
    period_id: &str,
    today_str: &str,
) -> Result<PeriodSummary, String> {
    let bounds = period_by_id(period_id, data)?;
    let status = if bounds.end.as_str() < today_str {
        PeriodStatus::Past
    } else if bounds.start.as_str() > today_str {
        PeriodStatus::Future
    } else {
        PeriodStatus::Current
    };

    let stored = data.periods.iter().find(|p| p.id == bounds.id);
    let suggested = suggested_starting_balance(data, &bounds.id, today_str)?;
    let explicit_start = stored.and_then(|p| p.starting_balance_minor);
    let starting_balance_minor = explicit_start.unwrap_or(suggested);
    let starting_balance_adjustment_minor = if explicit_start.is_some() {
        starting_balance_minor - suggested
    } else {
        0
    };
    let mut entries = resolve_period_occurrences(data, &bounds, today_str);
    let savings_timeline = build_savings_timeline(data, today_str, Some(&bounds.end))?;
    for e in &mut entries {
        if !e.skipped && !e.paused && e.kind == EntryKind::SavingsWithdrawal {
            e.savings_pool_negative = savings_timeline.negative_withdrawals.contains(&(
                e.entry_id.clone(),
                e.period_id.clone(),
                e.date.clone(),
            ));
        }
    }
    let (total_income_minor, total_planned_expenses_minor) = period_real_income_expense(&entries);
    let (total_savings_deposits_minor, total_savings_withdrawals_minor) =
        period_savings_totals(&entries);
    let net_savings_minor = total_savings_deposits_minor - total_savings_withdrawals_minor;
    let savings_pool_as_of_period_minor = savings_timeline.balance_as_of(&bounds.end);
    let savings_pool_negative = savings_timeline.has_negative_in_range(&bounds.start, &bounds.end)
        || savings_pool_as_of_period_minor < 0;
    let savings_pool_earliest_dip_date = savings_timeline.summary.earliest_dip_date;
    let safe_to_spend_minor = starting_balance_minor + total_income_minor
        - total_planned_expenses_minor
        - total_savings_deposits_minor
        + total_savings_withdrawals_minor;

    // As of Today balance includes only non-skipped entries dated <= today (or all entries for past periods).
    let as_of_cutoff = match status {
        PeriodStatus::Past => bounds.end.as_str(),
        PeriodStatus::Current => today_str,
        PeriodStatus::Future => "",
    };
    let mut as_of_today_minor = starting_balance_minor;
    if !as_of_cutoff.is_empty() {
        for e in &entries {
            if e.skipped || e.paused || e.date.as_str() > as_of_cutoff {
                continue;
            }
            as_of_today_minor += e.kind.checking_delta(e.amount_minor);
        }
    }

    // Daily balance curve from period start to period end.
    let start_date = LocalDate::parse(&bounds.start)?;
    let end_date = LocalDate::parse(&bounds.end)?;
    let num_days = start_date.days_until(end_date).max(0) as usize + 1;
    let mut by_day: HashMap<String, i64> = HashMap::new();
    for e in &entries {
        if e.skipped || e.paused {
            continue;
        }
        *by_day.entry(e.date.clone()).or_insert(0) += e.kind.checking_delta(e.amount_minor);
    }

    let mut running = starting_balance_minor;
    let mut balance_curve = Vec::with_capacity(num_days);
    for i in 0..num_days {
        let d = start_date.add_days(i as i64);
        let ds = d.format_iso();
        if let Some(delta) = by_day.get(&ds) {
            running += *delta;
        }
        balance_curve.push(BalancePoint {
            is_today: ds == today_str,
            date: ds,
            day_index: i as u32,
            balance_minor: running,
        });
    }

    let first_entry_day_index = entries
        .iter()
        .filter(|e| !e.skipped && !e.paused)
        .filter_map(|e| LocalDate::parse(&e.date).ok())
        .min()
        .and_then(|d| {
            let idx = start_date.days_until(d);
            if idx >= 0 && (idx as usize) < num_days {
                Some(idx as u32)
            } else {
                None
            }
        });

    // Category breakdown with % share and delta vs previous period.
    let prev_bounds = shift_period(&bounds.id, -1, data)?;
    let prev_entries = resolve_period_occurrences(data, &prev_bounds, today_str);
    let prev_totals = category_totals(&prev_entries);
    let cur_totals = category_totals(&entries);
    let cat_lookup = category_map(data);
    let grand_total: i64 = cur_totals.values().sum();

    let mut categories: Vec<CategoryBreakdownItem> = cur_totals
        .into_iter()
        .map(|(cat_id, amount_minor)| {
            let meta = cat_lookup.get(cat_id.as_str()).copied();
            let share_pct = if grand_total > 0 {
                (amount_minor as f64 / grand_total as f64) * 100.0
            } else {
                0.0
            };
            let delta_pct = prev_totals.get(&cat_id).and_then(|&prev| {
                if prev > 0 {
                    Some(((amount_minor - prev) as f64 / prev as f64) * 100.0)
                } else {
                    None
                }
            });
            CategoryBreakdownItem {
                name: meta
                    .map(|c| c.name.clone())
                    .unwrap_or_else(|| cat_id.clone()),
                icon: meta
                    .map(|c| c.icon.clone())
                    .unwrap_or_else(|| "sparkles".to_string()),
                color: meta.and_then(resolve_category_color),
                category_id: cat_id,
                amount_minor,
                share_pct,
                delta_pct,
            }
        })
        .collect();
    categories.sort_by_key(|a| std::cmp::Reverse(a.amount_minor));

    Ok(PeriodSummary {
        period_id: bounds.id.clone(),
        label: format_period_label(&bounds),
        start: bounds.start,
        end: bounds.end,
        status,
        starting_balance_minor,
        suggested_starting_balance_minor: suggested,
        starting_balance_adjustment_minor,
        first_entry_day_index,
        starting_balance_overridden: explicit_start.is_some(),
        starting_balance_confirmed: stored.is_some_and(|p| p.starting_balance_confirmed),
        total_income_minor,
        total_planned_expenses_minor,
        total_savings_deposits_minor,
        total_savings_withdrawals_minor,
        net_savings_minor,
        savings_pool_as_of_period_minor,
        savings_pool_negative,
        savings_pool_earliest_dip_date,
        safe_to_spend_minor,
        as_of_today_minor,
        overdraft_limit_minor: data.settings.allowed_overdraft_minor,
        entries,
        balance_curve,
        categories,
    })
}

/// Computes the Overview Radar segmented widget (Upcoming this period, Renewals, Ending Instalments).
pub fn compute_radar(
    data: &KagenData,
    period_id: &str,
    today_str: &str,
) -> Result<RadarView, String> {
    let bounds = period_by_id(period_id, data)?;
    let current_entries = resolve_period_occurrences(data, &bounds, today_str);
    let upcoming: Vec<OccurrenceView> = current_entries
        .iter()
        .filter(|e| !e.skipped && !e.paused && e.date.as_str() > today_str)
        .cloned()
        .collect();

    let today = LocalDate::parse(today_str)?;
    let horizon = today.add_months_clamped(13);
    let overrides = override_map(data);
    let reminders = compute_reminders(data, today_str)?;
    let reminder_map: HashMap<String, bool> = reminders
        .iter()
        .map(|r| (r.entry_id.clone(), r.is_due))
        .collect();
    let min_freq = data.settings.renewals_min_frequency.max(2);
    let mut renewals = Vec::new();
    let mut ending_instalments = Vec::new();

    for entry in &data.entries {
        if entry.is_open_paused() {
            continue;
        }
        if entry.schedule == EntrySchedule::Recurring
            && entry.frequency_months.unwrap_or(1) >= min_freq
        {
            for raw in expand_entry_occurrences(entry, data, horizon) {
                if raw.paused || raw.date.as_str() < today_str {
                    continue;
                }
                let ov_id = PeriodOverride::make_id(&entry.id, &raw.period_id);
                let ov = overrides.get(ov_id.as_str()).copied();
                if ov.is_some_and(|o| o.skipped) {
                    continue;
                }
                renewals.push(OccurrenceView {
                    entry_id: entry.id.clone(),
                    series_id: entry.series_id.clone(),
                    series_version: entry.series_version,
                    period_id: raw.period_id,
                    kind: entry.kind,
                    schedule: entry.schedule,
                    name: ov
                        .and_then(|o| o.name.clone())
                        .unwrap_or_else(|| entry.name.clone()),
                    subtitle: match ov.and_then(|o| o.subtitle.as_deref()) {
                        Some(raw) => normalize_optional_text(Some(raw.to_string())),
                        None => normalize_optional_text(entry.subtitle.clone()),
                    },
                    category_id: ov
                        .and_then(|o| o.category_id.clone())
                        .unwrap_or_else(|| entry.category_id.clone()),
                    amount_minor: ov
                        .and_then(|o| o.amount_minor)
                        .unwrap_or(entry.amount_minor),
                    date: raw.date.clone(),
                    base_date: entry.date.clone(),
                    frequency_months: entry.frequency_months,
                    instalment_index: None,
                    total_months: None,
                    skipped: false,
                    paused: false,
                    overridden: ov.is_some(),
                    projected: true,
                    has_end_date: entry.end_date.is_some(),
                    has_cancel_reminder: reminder_map.contains_key(&entry.id),
                    cancel_reminder_due: reminder_map.get(&entry.id).copied().unwrap_or(false),
                    savings_pool_negative: false,
                    final_period_id: None,
                });
                break;
            }
        }

        if entry.schedule == EntrySchedule::Instalment {
            let has_successor = data
                .entries
                .iter()
                .any(|other| other.previous_entry_id.as_deref() == Some(entry.id.as_str()));
            if has_successor {
                continue;
            }
            let total = entry.total_months.unwrap_or(1).max(1);
            let span_months = total as i32 + entry.closed_pause_extra_months();
            let instalment_horizon = LocalDate::parse(&entry.date)
                .map(|a| a.add_months_clamped(span_months))
                .unwrap_or(horizon)
                .max(horizon);
            let occs: Vec<_> = expand_entry_occurrences(entry, data, instalment_horizon)
                .into_iter()
                .filter(|o| !o.paused)
                .collect();
            if let Some(last) = occs.last()
                && last.date.as_str() >= bounds.start.as_str()
            {
                let next_occ = occs
                    .iter()
                    .find(|o| o.date.as_str() >= today_str)
                    .unwrap_or(last);
                ending_instalments.push(OccurrenceView {
                    entry_id: entry.id.clone(),
                    series_id: entry.series_id.clone(),
                    series_version: entry.series_version,
                    period_id: next_occ.period_id.clone(),
                    kind: entry.kind,
                    schedule: entry.schedule,
                    name: entry.name.clone(),
                    subtitle: normalize_optional_text(entry.subtitle.clone()),
                    category_id: entry.category_id.clone(),
                    amount_minor: entry.amount_minor,
                    date: next_occ.date.clone(),
                    base_date: entry.date.clone(),
                    frequency_months: None,
                    instalment_index: next_occ.instalment_index,
                    total_months: Some(entry.instalment_offset + total),
                    skipped: false,
                    paused: false,
                    overridden: false,
                    projected: next_occ.date.as_str() > today_str,
                    has_end_date: true,
                    has_cancel_reminder: false,
                    cancel_reminder_due: false,
                    savings_pool_negative: false,
                    final_period_id: Some(last.period_id.clone()),
                });
            }
        }
    }

    renewals.sort_by(|a, b| a.date.cmp(&b.date));
    renewals.truncate(data.settings.renewals_count.max(1));
    ending_instalments.sort_by(|a, b| a.date.cmp(&b.date));

    Ok(RadarView {
        upcoming,
        renewals,
        ending_instalments,
        reminders,
    })
}

const MAX_INSIGHTS_PERIODS: usize = 120;

/// Computes Income-vs-Expenses for the Insights view using `data.ui_state.insights_period_range`.
pub fn compute_insights_for_ui_state(
    data: &KagenData,
    today_str: &str,
) -> Result<InsightsView, String> {
    match data.ui_state.insights_period_range.as_str() {
        "6" => compute_insights(data, today_str, 6),
        "24" => compute_insights(data, today_str, 24),
        "all" => compute_insights(data, today_str, 0),
        _ => compute_insights(data, today_str, 12),
    }
}

/// Computes Income-vs-Expenses for the Insights view.
/// Pass `count == 0` to scan all recorded periods back to the earliest entry/period boundary
/// (capped safely at `MAX_INSIGHTS_PERIODS`).
pub fn compute_insights(
    data: &KagenData,
    today_str: &str,
    count: usize,
) -> Result<InsightsView, String> {
    let cur = period_for_date(today_str, data)?;
    let start_filter = data.ui_state.insights_start_period.as_str();
    let min_entries = data.ui_state.insights_min_entries as usize;
    let exclude_empty = data.ui_state.insights_exclude_empty;
    let exclude_no_income = data.ui_state.insights_exclude_no_income;
    let exclude_no_expenses = data.ui_state.insights_exclude_no_expenses;

    let mut bounds: Vec<PeriodBounds> = vec![cur.clone()];
    if count == 0 {
        let earliest_iso = data
            .entries
            .iter()
            .filter_map(|e| LocalDate::parse(&e.date).ok())
            .chain(
                data.periods
                    .iter()
                    .filter_map(|p| LocalDate::parse(&p.start).ok()),
            )
            .min()
            .map(LocalDate::format_iso);

        if let Some(earliest) = earliest_iso
            && earliest.as_str() < cur.start.as_str()
        {
            let mut cursor = cur;
            while bounds.len() < MAX_INSIGHTS_PERIODS && cursor.start.as_str() > earliest.as_str() {
                let prev = shift_period(&cursor.id, -1, data)?;
                if !start_filter.is_empty() && prev.end.as_str() < start_filter {
                    break;
                }
                bounds.push(prev.clone());
                cursor = prev;
            }
        }
    } else {
        let n = count.clamp(1, MAX_INSIGHTS_PERIODS);
        let mut cursor = cur;
        while bounds.len() < n {
            let prev = shift_period(&cursor.id, -1, data)?;
            bounds.push(prev.clone());
            cursor = prev;
        }
    }
    bounds.reverse();

    let mut points = Vec::new();
    for b in bounds {
        if !start_filter.is_empty() && b.end.as_str() < start_filter {
            continue;
        }
        let entries = resolve_period_occurrences(data, &b, today_str);
        let active_count = entries
            .iter()
            .filter(|e| !e.skipped && !e.paused && !e.kind.is_savings())
            .count();
        if exclude_empty && active_count == 0 {
            continue;
        }
        if active_count < min_entries {
            continue;
        }
        let (income_minor, expense_minor) = period_real_income_expense(&entries);
        if exclude_no_income && income_minor <= 0 {
            continue;
        }
        if exclude_no_expenses && expense_minor <= 0 {
            continue;
        }
        let label = LocalDate::parse(&b.start)
            .map(LocalDate::format_short)
            .unwrap_or_else(|_| b.id.clone());
        points.push(InsightsPoint {
            period_id: b.id,
            label,
            income_minor,
            expense_minor,
            net_minor: income_minor - expense_minor,
            entry_count: active_count,
        });
    }

    let total_income_minor: i64 = points.iter().map(|p| p.income_minor).sum();
    let total_expense_minor: i64 = points.iter().map(|p| p.expense_minor).sum();
    let total_net_minor = total_income_minor - total_expense_minor;
    let denom = points.len() as i64;

    Ok(InsightsView {
        avg_income_minor: if denom > 0 {
            total_income_minor / denom
        } else {
            0
        },
        avg_expense_minor: if denom > 0 {
            total_expense_minor / denom
        } else {
            0
        },
        avg_net_minor: if denom > 0 {
            total_net_minor / denom
        } else {
            0
        },
        total_income_minor,
        total_expense_minor,
        total_net_minor,
        points,
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecurringRuleView {
    pub entry_id: String,
    pub series_id: String,
    pub series_version: u32,
    pub kind: EntryKind,
    pub schedule: EntrySchedule,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    pub category_id: String,
    pub amount_minor: i64,
    pub base_date: String,
    pub frequency_months: Option<u32>,
    pub end_date: Option<String>,
    pub total_months: Option<u32>,
    pub paid_instalments: Option<u32>,
    pub next_due_date: Option<String>,
    pub latest_date: Option<String>,
    pub ended: bool,
    #[serde(default)]
    pub paused: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub paused_since: Option<String>,
    pub has_successor: bool,
    pub has_cancel_reminder: bool,
    pub cancel_reminder_due: bool,
    pub anchor_occurrence: OccurrenceView,
}

/// Lists all recurring and instalment rules (active and ended) regardless of whether an
/// occurrence falls inside the currently selected period.
pub fn compute_recurring_rules(
    data: &KagenData,
    today_str: &str,
) -> Result<Vec<RecurringRuleView>, String> {
    let today = LocalDate::parse(today_str)?;
    let overrides = override_map(data);
    let reminder_map: HashMap<String, bool> = compute_reminders(data, today_str)?
        .into_iter()
        .map(|r| (r.entry_id, r.is_due))
        .collect();
    let superseded_ids: HashSet<&str> = data
        .entries
        .iter()
        .filter_map(|e| e.previous_entry_id.as_deref())
        .collect();

    let mut rules = Vec::new();
    for entry in &data.entries {
        if entry.schedule != EntrySchedule::Recurring && entry.schedule != EntrySchedule::Instalment
        {
            continue;
        }
        let has_successor = superseded_ids.contains(entry.id.as_str());
        let is_paused = entry.is_open_paused();
        let paused_since = entry.open_pause_from().map(str::to_string);
        let horizon = match entry.schedule {
            EntrySchedule::Instalment => {
                let total = entry.total_months.unwrap_or(1).max(1);
                let span_months = total as i32 + entry.closed_pause_extra_months();
                LocalDate::parse(&entry.date)
                    .map(|a| a.add_months_clamped(span_months))
                    .unwrap_or(today)
            }
            EntrySchedule::Recurring => {
                let freq = entry.frequency_months.unwrap_or(1).max(1) as i32;
                let from_today = today.add_months_clamped(freq.max(24));
                let from_anchor = LocalDate::parse(&entry.date)
                    .map(|a| a.add_months_clamped(freq))
                    .unwrap_or(today);
                from_today.max(from_anchor)
            }
            EntrySchedule::OneTime => continue,
        };

        let raw_occs = expand_entry_occurrences(entry, data, horizon);
        let active_raws: Vec<_> = raw_occs.iter().filter(|o| !o.paused).collect();
        let next_raw = active_raws
            .iter()
            .copied()
            .find(|o| {
                o.date.as_str() >= today_str
                    && !overrides
                        .get(PeriodOverride::make_id(&entry.id, &o.period_id).as_str())
                        .is_some_and(|ov| ov.skipped)
            })
            .or_else(|| {
                active_raws
                    .iter()
                    .copied()
                    .find(|o| o.date.as_str() >= today_str)
            });
        let latest_raw = active_raws.last().copied().or_else(|| raw_occs.last());
        let ended = has_successor || (!is_paused && next_raw.is_none());
        let series_total_months = if entry.schedule == EntrySchedule::Instalment {
            entry.total_months.map(|t| entry.instalment_offset + t)
        } else {
            None
        };
        let paid_instalments = if entry.schedule == EntrySchedule::Instalment {
            Some(
                entry.instalment_offset
                    + active_raws
                        .iter()
                        .filter(|o| o.date.as_str() <= today_str)
                        .count() as u32,
            )
        } else {
            None
        };

        let has_cancel_reminder = reminder_map.contains_key(&entry.id);
        let cancel_reminder_due = reminder_map.get(&entry.id).copied().unwrap_or(false);

        let anchor_occurrence = if let Some(raw) = next_raw.or(latest_raw) {
            let ov_id = PeriodOverride::make_id(&entry.id, &raw.period_id);
            let ov = overrides.get(ov_id.as_str()).copied();
            let date = ov
                .and_then(|o| o.date.clone())
                .unwrap_or_else(|| raw.date.clone());
            OccurrenceView {
                entry_id: entry.id.clone(),
                series_id: entry.series_id.clone(),
                series_version: entry.series_version,
                period_id: raw.period_id.clone(),
                kind: entry.kind,
                schedule: entry.schedule,
                name: ov
                    .and_then(|o| o.name.clone())
                    .unwrap_or_else(|| entry.name.clone()),
                subtitle: match ov.and_then(|o| o.subtitle.as_deref()) {
                    Some(sub) => normalize_optional_text(Some(sub.to_string())),
                    None => normalize_optional_text(entry.subtitle.clone()),
                },
                category_id: ov
                    .and_then(|o| o.category_id.clone())
                    .unwrap_or_else(|| entry.category_id.clone()),
                amount_minor: ov
                    .and_then(|o| o.amount_minor)
                    .unwrap_or(entry.amount_minor),
                projected: date.as_str() > today_str,
                date,
                base_date: entry.date.clone(),
                frequency_months: entry.frequency_months,
                instalment_index: raw.instalment_index,
                total_months: series_total_months,
                skipped: ov.is_some_and(|o| o.skipped),
                paused: is_paused,
                overridden: ov.is_some(),
                has_end_date: entry.end_date.is_some(),
                has_cancel_reminder,
                cancel_reminder_due,
                savings_pool_negative: false,
                final_period_id: if entry.schedule == EntrySchedule::Instalment {
                    latest_raw.map(|l| l.period_id.clone())
                } else {
                    None
                },
            }
        } else {
            let fallback_period_id = period_for_date(&entry.date, data)
                .or_else(|_| period_for_date(today_str, data))?
                .id;
            OccurrenceView {
                entry_id: entry.id.clone(),
                series_id: entry.series_id.clone(),
                series_version: entry.series_version,
                period_id: fallback_period_id,
                kind: entry.kind,
                schedule: entry.schedule,
                name: entry.name.clone(),
                subtitle: normalize_optional_text(entry.subtitle.clone()),
                category_id: entry.category_id.clone(),
                amount_minor: entry.amount_minor,
                projected: entry.date.as_str() > today_str,
                date: entry.date.clone(),
                base_date: entry.date.clone(),
                frequency_months: entry.frequency_months,
                instalment_index: None,
                total_months: series_total_months,
                skipped: false,
                paused: is_paused,
                overridden: false,
                has_end_date: entry.end_date.is_some(),
                has_cancel_reminder,
                cancel_reminder_due,
                savings_pool_negative: false,
                final_period_id: None,
            }
        };

        rules.push(RecurringRuleView {
            entry_id: entry.id.clone(),
            series_id: entry.series_id.clone(),
            series_version: entry.series_version,
            kind: entry.kind,
            schedule: entry.schedule,
            name: entry.name.clone(),
            subtitle: normalize_optional_text(entry.subtitle.clone()),
            category_id: entry.category_id.clone(),
            amount_minor: entry.amount_minor,
            base_date: entry.date.clone(),
            frequency_months: entry.frequency_months,
            end_date: entry.end_date.clone(),
            total_months: series_total_months,
            paid_instalments,
            next_due_date: if ended || is_paused {
                None
            } else {
                next_raw.map(|o| o.date.clone())
            },
            latest_date: latest_raw.map(|o| o.date.clone()),
            ended,
            paused: is_paused,
            paused_since,
            has_successor,
            has_cancel_reminder,
            cancel_reminder_due,
            anchor_occurrence,
        });
    }

    rules.sort_by(|a, b| {
        a.ended.cmp(&b.ended).then_with(|| {
            if !a.ended {
                a.paused.cmp(&b.paused).then_with(|| {
                    if !a.paused {
                        match (&a.next_due_date, &b.next_due_date) {
                            (Some(da), Some(db)) => da.cmp(db).then_with(|| a.name.cmp(&b.name)),
                            (Some(_), None) => std::cmp::Ordering::Less,
                            (None, Some(_)) => std::cmp::Ordering::Greater,
                            (None, None) => a.name.cmp(&b.name),
                        }
                    } else {
                        a.name.cmp(&b.name)
                    }
                })
            } else {
                b.latest_date
                    .cmp(&a.latest_date)
                    .then_with(|| a.name.cmp(&b.name))
            }
        })
    });

    Ok(rules)
}

/// Lists all past-dated (`date < today`) paused one-time entries across all periods, oldest first.
pub fn compute_overdue_paused(
    data: &KagenData,
    today_str: &str,
) -> Result<Vec<OccurrenceView>, String> {
    let mut rows = Vec::new();
    for entry in &data.entries {
        if entry.schedule != EntrySchedule::OneTime
            || !entry.paused
            || entry.date.as_str() >= today_str
        {
            continue;
        }
        let period_id = period_for_date(&entry.date, data)
            .or_else(|_| period_for_date(today_str, data))?
            .id;
        rows.push(OccurrenceView {
            entry_id: entry.id.clone(),
            series_id: entry.series_id.clone(),
            series_version: entry.series_version,
            period_id,
            kind: entry.kind,
            schedule: entry.schedule,
            name: entry.name.clone(),
            subtitle: normalize_optional_text(entry.subtitle.clone()),
            category_id: entry.category_id.clone(),
            amount_minor: entry.amount_minor,
            date: entry.date.clone(),
            base_date: entry.date.clone(),
            frequency_months: None,
            instalment_index: None,
            total_months: None,
            skipped: false,
            paused: true,
            overridden: false,
            projected: false,
            has_end_date: false,
            has_cancel_reminder: false,
            cancel_reminder_due: false,
            savings_pool_negative: false,
            final_period_id: None,
        });
    }
    rows.sort_by(|a, b| a.date.cmp(&b.date).then_with(|| a.name.cmp(&b.name)));
    Ok(rows)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPeriodGroup {
    pub period_id: String,
    pub start: String,
    pub end: String,
    pub label: String,
    pub status: PeriodStatus,
    pub income_minor: i64,
    pub expense_minor: i64,
    pub net_minor: i64,
    pub entries: Vec<OccurrenceView>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntriesHistoryView {
    pub periods: Vec<HistoryPeriodGroup>,
    pub total_occurrences: usize,
}

const MAX_HISTORY_PAST_PERIODS: usize = 120;
const HISTORY_FUTURE_PERIODS: usize = 12;

/// Groups resolved entry occurrences across past periods up to the current period (newest first),
/// optionally including up to 12 future projected periods.
pub fn compute_entries_history(
    data: &KagenData,
    today_str: &str,
    include_future: bool,
) -> Result<EntriesHistoryView, String> {
    let cur = period_for_date(today_str, data)?;
    let earliest_iso = data
        .entries
        .iter()
        .filter_map(|e| LocalDate::parse(&e.date).ok())
        .chain(
            data.periods
                .iter()
                .filter_map(|p| LocalDate::parse(&p.start).ok()),
        )
        .min()
        .map(LocalDate::format_iso);

    let mut bounds: Vec<PeriodBounds> = vec![cur.clone()];
    if let Some(earliest) = earliest_iso
        && earliest.as_str() < cur.start.as_str()
    {
        let mut cursor = cur.clone();
        while bounds.len() < MAX_HISTORY_PAST_PERIODS && cursor.start.as_str() > earliest.as_str() {
            let prev = shift_period(&cursor.id, -1, data)?;
            bounds.push(prev.clone());
            cursor = prev;
        }
    }

    if include_future {
        let mut fwd = cur;
        for _ in 0..HISTORY_FUTURE_PERIODS {
            let next = shift_period(&fwd.id, 1, data)?;
            bounds.push(next.clone());
            fwd = next;
        }
    }

    bounds.sort_by(|a, b| b.start.cmp(&a.start));
    let mut seen = HashSet::new();
    let mut periods = Vec::new();
    let mut total_occurrences = 0usize;

    for b in bounds {
        if !seen.insert(b.id.clone()) {
            continue;
        }
        let mut entries = resolve_period_occurrences(data, &b, today_str);
        if entries.is_empty() {
            continue;
        }
        entries.sort_by(|a, b| b.date.cmp(&a.date).then_with(|| a.name.cmp(&b.name)));
        let (income_minor, expense_minor) = period_real_income_expense(&entries);
        let status = if b.end.as_str() < today_str {
            PeriodStatus::Past
        } else if b.start.as_str() > today_str {
            PeriodStatus::Future
        } else {
            PeriodStatus::Current
        };
        total_occurrences += entries.len();
        periods.push(HistoryPeriodGroup {
            label: format_period_label(&b),
            period_id: b.id,
            start: b.start,
            end: b.end,
            status,
            income_minor,
            expense_minor,
            net_minor: income_minor - expense_minor,
            entries,
        });
    }

    Ok(EntriesHistoryView {
        periods,
        total_occurrences,
    })
}
