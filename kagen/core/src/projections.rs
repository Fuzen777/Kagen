use crate::accounts::{CHECKING, overdraft_limit};
use crate::date::LocalDate;
use crate::model::{
    Account, AccountKind, Category, EntryKind, EntrySchedule, KagenData, PauseRange,
    PeriodOverride, normalize_optional_text,
};
use crate::payments::{
    Confirmation, PaymentBook, confirmation_of, earliest_payment_date, payments_through,
};
use crate::periods::{PeriodBounds, RawOccurrence, period_by_id, period_for_date, shift_period};
use crate::plans::{continued_rules, is_last_due};
use crate::recent::{RecentChange, compute_recent};
use crate::reminders::{CancelReminderView, compute_reminders};
use crate::savings::{SavingsTimeline, build_savings_timeline};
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
    pub account_id: String,
    /// The other side of a transfer.
    pub transfer_account_id: String,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resumes_on: Option<String>,
    /// When it was due, for a payment that was given another date.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub confirmation: Option<Confirmation>,
    /// Whether someone confirmed that the money moved.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub confirmed: bool,
    /// The rule ends before its next payment.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_last: bool,
}

impl OccurrenceView {
    /// What it adds to the balance of this account.
    pub fn effect_on(&self, account_id: &str) -> i64 {
        let own = self.kind.own_effect(self.amount_minor);
        let mut effect = 0;
        if self.account_id == account_id {
            effect += own;
        }
        if self.kind.is_transfer() && self.transfer_account_id == account_id {
            effect -= own;
        }
        effect
    }

    /// Whether it belongs in the totals. Income that didn't come on its day is left out until it does, so it never makes
    /// more look safe to spend than there is.
    pub fn counts(&self) -> bool {
        let is_late_income =
            self.kind == EntryKind::Income && self.confirmation == Some(Confirmation::Overdue);
        !self.skipped && !self.paused && !is_late_income
    }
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
    /// What savings accounts gain from entries, whichever accounts are included.
    pub net_savings_minor: i64,
    /// What balance adjustments add to the savings accounts that are included.
    pub adjustments_minor: i64,
    pub savings_pool_as_of_period_minor: i64,
    pub savings_pool_negative: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub savings_pool_earliest_dip_date: Option<String>,
    pub safe_to_spend_minor: i64,
    pub as_of_today_minor: i64,
    pub overdraft_limit_minor: i64,
    /// The balance of each account over this period, whether it counts in Safe to Spend or not.
    pub accounts: Vec<AccountPeriodView>,
    pub entries: Vec<OccurrenceView>,
    pub balance_curve: Vec<BalancePoint>,
    pub categories: Vec<CategoryBreakdownItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountPeriodView {
    pub account_id: String,
    pub starting_balance_minor: i64,
    pub suggested_starting_balance_minor: i64,
    pub starting_balance_overridden: bool,
    pub as_of_today_minor: i64,
    /// Once everything planned in the period is paid.
    pub ending_balance_minor: i64,
    pub overdraft_limit_minor: i64,
    pub included: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RadarView {
    pub upcoming: Vec<OccurrenceView>,
    pub renewals: Vec<OccurrenceView>,
    pub ending_instalments: Vec<OccurrenceView>,
    #[serde(default)]
    pub reminders: Vec<CancelReminderView>,
    #[serde(default)]
    pub recent: Vec<RecentChange>,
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

pub(crate) fn override_map(data: &KagenData) -> HashMap<&str, &PeriodOverride> {
    data.period_overrides
        .iter()
        .map(|o| (o.id.as_str(), o))
        .collect()
}

fn category_map(data: &KagenData) -> HashMap<&str, &Category> {
    data.categories.iter().map(|c| (c.id.as_str(), c)).collect()
}

/// One payment as shown in lists: the rule, with what was changed for its period only. `reminder` says whether a cancel
/// reminder exists, and whether it is due.
pub(crate) fn occurrence_view(
    raw: &RawOccurrence<'_>,
    ov: Option<&PeriodOverride>,
    reminder: Option<bool>,
    today_str: &str,
) -> OccurrenceView {
    let entry = raw.entry;
    let date = ov
        .and_then(|o| o.date.clone())
        .unwrap_or_else(|| raw.date.clone());
    let is_moved = date != raw.date;
    let confirmation = confirmation_of(raw, ov, &date, today_str);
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
            Some(raw) => normalize_optional_text(Some(raw.to_string())),
            None => normalize_optional_text(entry.subtitle.clone()),
        },
        category_id: ov
            .and_then(|o| o.category_id.clone())
            .unwrap_or_else(|| entry.category_id.clone()),
        account_id: entry.account_id.clone(),
        transfer_account_id: entry.transfer_account_id.clone(),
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
        has_cancel_reminder: reminder.is_some(),
        cancel_reminder_due: reminder.unwrap_or(false),
        savings_pool_negative: false,
        final_period_id: None,
        resumes_on: raw.resumes_on.clone(),
        due_date: is_moved.then(|| raw.date.clone()),
        confirmation,
        confirmed: ov.and_then(|o| o.confirmed) == Some(true),
        is_last: is_last_due(entry, &raw.date),
    }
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
    let book = PaymentBook::new(data, today_str);
    let reminder_map: HashMap<String, bool> = compute_reminders(data, today_str)
        .unwrap_or_default()
        .into_iter()
        .map(|r| (r.entry_id, r.is_due))
        .collect();
    let continued = continued_rules(data);
    let mut rows = Vec::new();

    for entry in &data.entries {
        for payment in payments_through(entry, data, &book, end_date) {
            if payment.period_id == bounds.id {
                let mut row = occurrence_view(
                    &payment.raw,
                    payment.ov,
                    reminder_map.get(&entry.id).copied(),
                    today_str,
                );
                row.is_last &= !continued.contains(entry.id.as_str());
                rows.push(row);
            }
        }
    }

    rows.sort_by(|a, b| a.date.cmp(&b.date).then_with(|| a.name.cmp(&b.name)));
    rows
}

fn period_real_income_expense(entries: &[OccurrenceView]) -> (i64, i64) {
    let mut income = 0i64;
    let mut expenses = 0i64;
    for e in entries {
        if !e.counts() {
            continue;
        }
        match e.kind {
            EntryKind::Income => income += e.amount_minor,
            EntryKind::Expense => expenses += e.amount_minor,
            EntryKind::TransferOut | EntryKind::TransferIn => {}
        }
    }
    (income, expenses)
}

fn period_savings_totals(entries: &[OccurrenceView]) -> (i64, i64) {
    let mut deposits = 0i64;
    let mut withdrawals = 0i64;
    for e in entries {
        if !e.counts() {
            continue;
        }
        match e.kind {
            EntryKind::TransferOut => deposits += e.amount_minor,
            EntryKind::TransferIn => withdrawals += e.amount_minor,
            EntryKind::Expense | EntryKind::Income => {}
        }
    }
    (deposits, withdrawals)
}

/// What each everyday account should start `period_id` with, from how the period before ends. Goes back at most 36 periods,
/// or to the last one where someone set every balance.
pub fn suggested_starting_balances(
    data: &KagenData,
    period_id: &str,
    today_str: &str,
) -> Result<BTreeMap<String, i64>, String> {
    let accounts: Vec<&str> = data
        .accounts
        .iter()
        .filter(|a| a.kind == AccountKind::Everyday)
        .map(|a| a.id.as_str())
        .collect();
    let mut running: BTreeMap<String, i64> =
        accounts.iter().map(|id| (id.to_string(), 0)).collect();
    let Some(earliest_entry) = earliest_payment_date(data) else {
        return Ok(running);
    };
    let set_balance = |period: &PeriodBounds, account: &str| {
        data.periods
            .iter()
            .find(|p| p.id == period.id)
            .and_then(|p| p.starting_balance_of(account))
    };

    let mut chain: Vec<PeriodBounds> = Vec::new();
    let mut to_find = accounts.clone();
    let mut cursor = shift_period(period_id, -1, data)?;
    for _ in 0..36 {
        to_find.retain(|account| set_balance(&cursor, account).is_none());
        let cursor_end = LocalDate::parse(&cursor.end)?;
        chain.push(cursor.clone());
        if to_find.is_empty() || cursor_end < earliest_entry {
            break;
        }
        cursor = shift_period(&cursor.id, -1, data)?;
    }

    for period in chain.iter().rev() {
        let entries = resolve_period_occurrences(data, period, today_str);
        for (account, balance) in &mut running {
            if let Some(set) = set_balance(period, account) {
                *balance = set;
            }
            *balance += entries
                .iter()
                .filter(|e| e.counts())
                .map(|e| e.effect_on(account))
                .sum::<i64>();
        }
    }
    Ok(running)
}

/// Whether an account was added in this period: it has nothing before it. Checking always had a before.
fn is_new_account(data: &KagenData, account_id: &str, period_start: &str) -> bool {
    account_id != CHECKING
        && !data.entries.iter().any(|e| {
            e.date.as_str() < period_start
                && (e.account_id == account_id
                    || (e.kind.is_transfer() && e.transfer_account_id == account_id))
        })
        && !data
            .periods
            .iter()
            .any(|p| p.start.as_str() < period_start && p.starting_balance_of(account_id).is_some())
}

/// The same for Checking alone.
pub fn suggested_starting_balance(
    data: &KagenData,
    period_id: &str,
    today_str: &str,
) -> Result<i64, String> {
    let balances = suggested_starting_balances(data, period_id, today_str)?;
    Ok(balances.get(CHECKING).copied().unwrap_or(0))
}

fn category_totals(entries: &[OccurrenceView]) -> BTreeMap<String, i64> {
    let mut map = BTreeMap::new();
    for e in entries {
        if !e.counts() || e.kind != EntryKind::Expense {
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
    let mut entries = resolve_period_occurrences(data, &bounds, today_str);
    let mut savings: Vec<(&Account, SavingsTimeline)> = Vec::new();
    for account in &data.accounts {
        if account.kind == AccountKind::Savings {
            let timeline = build_savings_timeline(data, &account.id, today_str, Some(&bounds.end))?;
            savings.push((account, timeline));
        }
    }
    for e in entries.iter_mut().filter(|e| e.counts()) {
        let key = (e.entry_id.clone(), e.period_id.clone(), e.date.clone());
        e.savings_pool_negative = savings
            .iter()
            .any(|(_, timeline)| timeline.negative_withdrawals.contains(&key));
    }
    // As of Today only knows what is dated by then, or everything in a past period.
    let as_of_cutoff = match status {
        PeriodStatus::Past => bounds.end.as_str(),
        PeriodStatus::Current => today_str,
        PeriodStatus::Future => "",
    };
    let suggested = suggested_starting_balances(data, &bounds.id, today_str)?;
    let day_before = LocalDate::parse(&bounds.start)?.prev_day().format_iso();
    let accounts: Vec<AccountPeriodView> = data
        .accounts
        .iter()
        .map(|account| {
            if let Some((_, timeline)) = savings.iter().find(|(a, _)| a.id == account.id) {
                let start = timeline.balance_as_of(&day_before);
                return AccountPeriodView {
                    account_id: account.id.clone(),
                    starting_balance_minor: start,
                    suggested_starting_balance_minor: start,
                    starting_balance_overridden: false,
                    as_of_today_minor: if status == PeriodStatus::Future {
                        start
                    } else {
                        timeline.balance_as_of(as_of_cutoff)
                    },
                    ending_balance_minor: timeline.balance_as_of(&bounds.end),
                    overdraft_limit_minor: 0,
                    included: account.included,
                };
            }
            let set = stored.and_then(|p| p.starting_balance_of(&account.id));
            // What a new account opens with is no gap: nothing came before it.
            let suggested = set
                .filter(|_| is_new_account(data, &account.id, &bounds.start))
                .or(suggested.get(&account.id).copied())
                .unwrap_or(0);
            let start = set.unwrap_or(suggested);
            let sum = |rows: &mut dyn Iterator<Item = &OccurrenceView>| -> i64 {
                rows.filter(|e| e.counts())
                    .map(|e| e.effect_on(&account.id))
                    .sum()
            };
            let mut made = entries
                .iter()
                .filter(|e| e.confirmation.is_none() && e.date.as_str() <= as_of_cutoff);
            AccountPeriodView {
                account_id: account.id.clone(),
                starting_balance_minor: start,
                suggested_starting_balance_minor: suggested,
                starting_balance_overridden: set.is_some(),
                as_of_today_minor: start + sum(&mut made),
                ending_balance_minor: start + sum(&mut entries.iter()),
                overdraft_limit_minor: overdraft_limit(data, account),
                included: account.included,
            }
        })
        .collect();
    let included: Vec<&AccountPeriodView> = accounts.iter().filter(|a| a.included).collect();
    let total =
        |value: fn(&AccountPeriodView) -> i64| included.iter().map(|a| value(a)).sum::<i64>();
    let effect =
        |e: &OccurrenceView| -> i64 { included.iter().map(|a| e.effect_on(&a.account_id)).sum() };
    let starting_balance_minor = total(|a| a.starting_balance_minor);
    let suggested_starting_balance_minor = total(|a| a.suggested_starting_balance_minor);
    let safe_to_spend_minor = total(|a| a.ending_balance_minor);
    let as_of_today_minor = total(|a| a.as_of_today_minor);

    // What explains the way from the starting balance to Safe to Spend, so only the accounts it covers.
    let in_view: Vec<OccurrenceView> = entries.iter().filter(|e| effect(e) != 0).cloned().collect();
    let (total_income_minor, total_planned_expenses_minor) = period_real_income_expense(&in_view);
    let (total_savings_deposits_minor, total_savings_withdrawals_minor) =
        period_savings_totals(&in_view);
    let adjustments_minor = safe_to_spend_minor
        - starting_balance_minor
        - in_view
            .iter()
            .filter(|e| e.counts())
            .map(effect)
            .sum::<i64>();

    let net_savings_minor = savings
        .iter()
        .flat_map(|(account, _)| {
            entries
                .iter()
                .filter(|e| e.counts())
                .map(|e| e.effect_on(&account.id))
        })
        .sum();
    let savings_pool_as_of_period_minor = savings
        .iter()
        .map(|(_, timeline)| timeline.balance_as_of(&bounds.end))
        .sum();
    let savings_pool_negative = savings.iter().any(|(_, timeline)| {
        timeline.has_negative_in_range(&bounds.start, &bounds.end)
            || timeline.balance_as_of(&bounds.end) < 0
    });
    let savings_pool_earliest_dip_date = savings
        .iter()
        .filter_map(|(_, timeline)| timeline.summary.earliest_dip_date.clone())
        .min();
    // Daily balance curve from period start to period end.
    let start_date = LocalDate::parse(&bounds.start)?;
    let end_date = LocalDate::parse(&bounds.end)?;
    let num_days = start_date.days_until(end_date).max(0) as usize + 1;
    // What still waits for confirmation hasn't left the account yet, so it comes off after today at the earliest.
    let earliest_wait = LocalDate::parse(today_str)?.next_day().min(end_date);
    let curve_day = |e: &OccurrenceView| {
        let day = LocalDate::parse(&e.date).ok()?;
        Some(match e.confirmation {
            Some(_) => day.max(earliest_wait),
            None => day,
        })
    };
    // Savings accounts have a balance for each day already, with their adjustments.
    let everyday_effect = |e: &OccurrenceView| -> i64 {
        effect(e)
            - savings
                .iter()
                .filter(|(account, _)| account.included)
                .map(|(account, _)| e.effect_on(&account.id))
                .sum::<i64>()
    };
    let mut by_day: HashMap<LocalDate, i64> = HashMap::new();
    for e in entries.iter().filter(|e| e.counts()) {
        if let Some(day) = curve_day(e) {
            *by_day.entry(day).or_insert(0) += everyday_effect(e);
        }
    }
    let savings_on = |day: &str| -> i64 {
        savings
            .iter()
            .filter(|(account, _)| account.included)
            .map(|(_, timeline)| timeline.balance_as_of(day))
            .sum()
    };

    let mut running = starting_balance_minor - savings_on(&day_before);
    let mut balance_curve = Vec::with_capacity(num_days);
    for i in 0..num_days {
        let d = start_date.add_days(i as i64);
        let ds = d.format_iso();
        if let Some(delta) = by_day.get(&d) {
            running += *delta;
        }
        let balance_minor = running + savings_on(&ds);
        balance_curve.push(BalancePoint {
            is_today: ds == today_str,
            date: ds,
            day_index: i as u32,
            balance_minor,
        });
    }

    let first_entry_day_index = entries
        .iter()
        .filter(|e| e.counts() && effect(e) != 0)
        .filter_map(curve_day)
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
        suggested_starting_balance_minor,
        starting_balance_adjustment_minor: starting_balance_minor
            - suggested_starting_balance_minor,
        first_entry_day_index,
        starting_balance_overridden: included.iter().any(|a| a.starting_balance_overridden),
        starting_balance_confirmed: stored.is_some_and(|p| p.starting_balance_confirmed),
        total_income_minor,
        total_planned_expenses_minor,
        total_savings_deposits_minor,
        total_savings_withdrawals_minor,
        net_savings_minor,
        adjustments_minor,
        savings_pool_as_of_period_minor,
        savings_pool_negative,
        savings_pool_earliest_dip_date,
        safe_to_spend_minor,
        as_of_today_minor,
        overdraft_limit_minor: total(|a| a.overdraft_limit_minor),
        accounts,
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
        .filter(|e| e.counts() && e.date.as_str() > today_str)
        .cloned()
        .collect();

    let today = LocalDate::parse(today_str)?;
    let horizon = today.add_months_clamped(13);
    let book = PaymentBook::new(data, today_str);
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
            let next = payments_through(entry, data, &book, horizon)
                .into_iter()
                .filter(|p| p.date >= today && !p.raw.paused && !p.ov.is_some_and(|o| o.skipped))
                .min_by_key(|p| p.date);
            if let Some(next) = next {
                renewals.push(OccurrenceView {
                    projected: true,
                    total_months: None,
                    ..occurrence_view(
                        &next.raw,
                        next.ov,
                        reminder_map.get(&entry.id).copied(),
                        today_str,
                    )
                });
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
            let mut payments = payments_through(entry, data, &book, instalment_horizon);
            payments.retain(|p| !p.raw.paused);
            payments.sort_by_key(|p| p.date);
            if let Some(last) = payments.last()
                && (last.date >= LocalDate::parse(&bounds.start)? || last.confirmation.is_some())
            {
                let next = payments
                    .iter()
                    .find(|p| p.date >= today || p.confirmation.is_some())
                    .unwrap_or(last);
                ending_instalments.push(OccurrenceView {
                    date: next.date.format_iso(),
                    projected: next.date > today,
                    total_months: Some(entry.instalment_offset + total),
                    frequency_months: None,
                    has_end_date: true,
                    final_period_id: Some(last.period_id.clone()),
                    ..occurrence_view(&next.raw, None, None, today_str)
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
        recent: compute_recent(data, today_str)?,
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
            .filter(|e| e.counts() && !e.kind.is_transfer())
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
    pub account_id: String,
    pub transfer_account_id: String,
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
    /// When the pause started, or will start if the rule isn't paused yet.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub paused_since: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resumes_on: Option<String>,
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
    let book = PaymentBook::new(data, today_str);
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
        let pause = entry.current_pause(today_str);
        let is_paused = pause.is_some_and(|p| p.to.is_none() || p.from.as_str() <= today_str);
        let paused_since = pause.map(|p| p.from.clone());
        let resumes_on = pause.and_then(PauseRange::resumes_on);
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

        let mut payments = payments_through(entry, data, &book, horizon);
        payments.sort_by_key(|p| p.date);
        let to_come = || payments.iter().filter(|p| !p.raw.paused && p.date >= today);
        let next = to_come()
            .find(|p| !p.ov.is_some_and(|ov| ov.skipped))
            .or_else(|| to_come().next());
        let latest = payments
            .iter()
            .rfind(|p| !p.raw.paused)
            .or_else(|| payments.last());
        // A rule with an end stays until that day, also when its last payment is behind or another plan follows.
        let ended = match entry.end_date.as_deref() {
            Some(end) => end < today_str,
            None => has_successor || (!is_paused && next.is_none()),
        };
        let series_total_months = if entry.schedule == EntrySchedule::Instalment {
            entry.total_months.map(|t| entry.instalment_offset + t)
        } else {
            None
        };
        let paid_instalments = if entry.schedule == EntrySchedule::Instalment {
            Some(
                entry.instalment_offset
                    + payments
                        .iter()
                        .filter(|p| !p.raw.paused && p.confirmation.is_none() && p.date <= today)
                        .count() as u32,
            )
        } else {
            None
        };

        let has_cancel_reminder = reminder_map.contains_key(&entry.id);
        let cancel_reminder_due = reminder_map.get(&entry.id).copied().unwrap_or(false);

        let anchor_occurrence = if let Some(shown) = next.or(latest) {
            OccurrenceView {
                total_months: series_total_months,
                paused: is_paused,
                resumes_on: resumes_on.clone().filter(|_| is_paused),
                final_period_id: if entry.schedule == EntrySchedule::Instalment {
                    latest.map(|p| p.period_id.clone())
                } else {
                    None
                },
                ..occurrence_view(
                    &shown.raw,
                    shown.ov,
                    reminder_map.get(&entry.id).copied(),
                    today_str,
                )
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
                account_id: entry.account_id.clone(),
                transfer_account_id: entry.transfer_account_id.clone(),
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
                resumes_on: None,
                due_date: None,
                confirmation: None,
                confirmed: false,
                is_last: false,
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
            account_id: entry.account_id.clone(),
            transfer_account_id: entry.transfer_account_id.clone(),
            amount_minor: entry.amount_minor,
            base_date: entry.date.clone(),
            frequency_months: entry.frequency_months,
            end_date: entry.end_date.clone(),
            total_months: series_total_months,
            paid_instalments,
            next_due_date: if ended || (is_paused && resumes_on.is_none()) {
                None
            } else {
                next.map(|p| p.date.format_iso())
            },
            latest_date: latest.map(|p| p.date.format_iso()),
            ended,
            paused: is_paused,
            paused_since,
            resumes_on,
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
            account_id: entry.account_id.clone(),
            transfer_account_id: entry.transfer_account_id.clone(),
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
            resumes_on: None,
            due_date: None,
            confirmation: None,
            confirmed: false,
            is_last: false,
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
    let earliest_iso = earliest_payment_date(data)
        .into_iter()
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
