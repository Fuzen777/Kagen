use crate::date::LocalDate;
use crate::model::{
    Entry, EntrySchedule, KagenData, SavingsAdjustment, SavingsAdjustmentMode,
    normalize_optional_text,
};
use crate::payments::{PaymentBook, payments_through};
use crate::periods::period_for_date;
use crate::projections::{OccurrenceView, occurrence_view};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SavingsEventKind {
    Deposit,
    Withdrawal,
    Adjustment,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavingsHistoryItem {
    pub id: String,
    pub event_kind: SavingsEventKind,
    pub date: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    pub delta_minor: i64,
    pub balance_before_minor: i64,
    pub balance_after_minor: i64,
    pub projected: bool,
    pub causes_negative: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub occurrence: Option<OccurrenceView>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adjustment: Option<SavingsAdjustment>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavingsCurvePoint {
    pub date: String,
    pub balance_minor: i64,
    pub is_today: bool,
    pub has_adjustment: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pre_adjustment_balance_minor: Option<i64>,
    pub adjustment_delta_minor: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavingsSummaryView {
    pub projected_balance_minor: i64,
    pub as_of_today_minor: i64,
    pub upcoming_net_minor: i64,
    pub total_deposits_minor: i64,
    pub total_withdrawals_minor: i64,
    pub total_adjustments_net_minor: i64,
    pub has_inconsistency: bool,
    pub min_balance_minor: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub earliest_dip_date: Option<String>,
    pub negative_day_count: usize,
    pub horizon_end_date: String,
    pub curve: Vec<SavingsCurvePoint>,
    pub history: Vec<SavingsHistoryItem>,
}

pub(crate) struct SavingsTimeline {
    pub summary: SavingsSummaryView,
    pub daily_balances: BTreeMap<String, i64>,
    pub negative_withdrawals: HashSet<(String, String, String)>,
}

impl SavingsTimeline {
    pub fn balance_as_of(&self, date: &str) -> i64 {
        self.daily_balances
            .range(..=date.to_string())
            .next_back()
            .map(|(_, &bal)| bal)
            .unwrap_or(0)
    }

    pub fn has_negative_in_range(&self, start: &str, end: &str) -> bool {
        self.daily_balances
            .range(start.to_string()..=end.to_string())
            .any(|(_, &bal)| bal < 0)
    }
}

#[derive(Default)]
struct DayBucket {
    deposits: Vec<OccurrenceView>,
    delta_adjustments: Vec<SavingsAdjustment>,
    withdrawals: Vec<OccurrenceView>,
    checkpoint_adjustments: Vec<SavingsAdjustment>,
}

/// How a savings account grows, day by day. Everything that moves its money counts: transfers either way, but also an
/// expense or income put on the account itself, such as interest.
pub(crate) fn build_savings_timeline(
    data: &KagenData,
    account_id: &str,
    today_str: &str,
    min_horizon_end: Option<&str>,
) -> Result<SavingsTimeline, String> {
    let today = LocalDate::parse(today_str)?;
    let cur_period = period_for_date(today_str, data)?;
    let mut horizon_end = LocalDate::parse(&cur_period.end)?.max(today);

    if let Some(min_str) = min_horizon_end
        && let Ok(min_date) = LocalDate::parse(min_str)
    {
        horizon_end = horizon_end.max(min_date);
    }

    let entries: Vec<&Entry> = data
        .entries
        .iter()
        .filter(|e| {
            e.account_id == account_id
                || (e.kind.is_transfer() && e.transfer_account_id == account_id)
        })
        .collect();
    let entry_ids: HashSet<&str> = entries.iter().map(|e| e.id.as_str()).collect();

    for entry in &entries {
        if entry.schedule == EntrySchedule::OneTime
            && !entry.paused
            && let Ok(d) = LocalDate::parse(&entry.date)
        {
            horizon_end = horizon_end.max(d);
        }
    }

    for ov in &data.period_overrides {
        if entry_ids.contains(ov.entry_id.as_str())
            && let Some(ref date_str) = ov.date
            && let Ok(d) = LocalDate::parse(date_str)
        {
            horizon_end = horizon_end.max(d);
        }
    }

    let adjustments: Vec<&SavingsAdjustment> = data
        .savings_adjustments
        .iter()
        .filter(|a| a.account_id == account_id)
        .collect();
    for adj in &adjustments {
        if let Ok(d) = LocalDate::parse(&adj.date) {
            horizon_end = horizon_end.max(d);
        }
    }

    let book = PaymentBook::new(data, today_str);

    let mut buckets: BTreeMap<String, DayBucket> = BTreeMap::new();

    for entry in entries {
        if entry.schedule == EntrySchedule::OneTime && entry.paused {
            continue;
        }
        for payment in payments_through(entry, data, &book, horizon_end) {
            let occ = occurrence_view(&payment.raw, payment.ov, None, today_str);
            let effect = occ.effect_on(account_id);
            if !occ.counts() || effect == 0 {
                continue;
            }
            let bucket = buckets.entry(occ.date.clone()).or_default();
            if effect > 0 {
                bucket.deposits.push(occ);
            } else {
                bucket.withdrawals.push(occ);
            }
        }
    }

    for adj in adjustments {
        if LocalDate::parse(&adj.date).is_err() {
            continue;
        }
        let bucket = buckets.entry(adj.date.clone()).or_default();
        match adj.mode {
            SavingsAdjustmentMode::Delta => bucket.delta_adjustments.push(adj.clone()),
            SavingsAdjustmentMode::Checkpoint => bucket.checkpoint_adjustments.push(adj.clone()),
        }
    }

    let mut running = 0i64;
    let mut total_deposits_minor = 0i64;
    let mut total_withdrawals_minor = 0i64;
    let mut total_adjustments_net_minor = 0i64;
    let mut min_balance_minor = 0i64;
    let mut earliest_dip_date: Option<String> = None;
    let mut negative_day_count = 0usize;

    let mut daily_balances: BTreeMap<String, i64> = BTreeMap::new();
    let mut day_adj_deltas: HashMap<String, i64> = HashMap::new();
    let mut negative_withdrawals: HashSet<(String, String, String)> = HashSet::new();
    let mut history: Vec<SavingsHistoryItem> = Vec::new();

    for (date, mut bucket) in buckets {
        bucket.deposits.sort_by(|a, b| {
            a.entry_id
                .cmp(&b.entry_id)
                .then(a.period_id.cmp(&b.period_id))
        });
        bucket
            .delta_adjustments
            .sort_by(|a, b| a.updated_at.cmp(&b.updated_at).then(a.id.cmp(&b.id)));
        bucket.withdrawals.sort_by(|a, b| {
            a.entry_id
                .cmp(&b.entry_id)
                .then(a.period_id.cmp(&b.period_id))
        });
        bucket
            .checkpoint_adjustments
            .sort_by(|a, b| a.updated_at.cmp(&b.updated_at).then(a.id.cmp(&b.id)));

        let mut day_adj_delta = 0i64;
        let mut day_withdrawal_indices: Vec<usize> = Vec::new();
        let projected = date.as_str() > today_str;

        // 1. Deposits
        for occ in bucket.deposits {
            let before = running;
            let delta = occ.amount_minor;
            running += delta;
            total_deposits_minor += delta;
            history.push(SavingsHistoryItem {
                id: format!("dep::{}::{}::{}", occ.entry_id, occ.period_id, occ.date),
                event_kind: SavingsEventKind::Deposit,
                date: occ.date.clone(),
                name: occ.name.clone(),
                subtitle: occ.subtitle.clone(),
                delta_minor: delta,
                balance_before_minor: before,
                balance_after_minor: running,
                projected,
                causes_negative: false,
                occurrence: Some(occ),
                adjustment: None,
            });
        }

        // 2. Delta adjustments
        for adj in bucket.delta_adjustments {
            let before = running;
            let delta = adj.amount_minor;
            running += delta;
            total_adjustments_net_minor += delta;
            day_adj_delta += delta;
            let note = normalize_optional_text(adj.note.clone());
            history.push(SavingsHistoryItem {
                id: format!("adj::{}", adj.id),
                event_kind: SavingsEventKind::Adjustment,
                date: adj.date.clone(),
                name: "Savings Adjustment".to_string(),
                subtitle: note,
                delta_minor: delta,
                balance_before_minor: before,
                balance_after_minor: running,
                projected,
                causes_negative: false,
                occurrence: None,
                adjustment: Some(adj),
            });
        }

        // 3. Withdrawals
        for occ in bucket.withdrawals {
            let before = running;
            let delta = -occ.amount_minor;
            running += delta;
            total_withdrawals_minor += occ.amount_minor;
            let idx = history.len();
            day_withdrawal_indices.push(idx);
            history.push(SavingsHistoryItem {
                id: format!("wdr::{}::{}::{}", occ.entry_id, occ.period_id, occ.date),
                event_kind: SavingsEventKind::Withdrawal,
                date: occ.date.clone(),
                name: occ.name.clone(),
                subtitle: occ.subtitle.clone(),
                delta_minor: delta,
                balance_before_minor: before,
                balance_after_minor: running,
                projected,
                causes_negative: false,
                occurrence: Some(occ),
                adjustment: None,
            });
        }

        // 4. Checkpoint adjustments
        for adj in bucket.checkpoint_adjustments {
            let before = running;
            let delta = adj.amount_minor - running;
            running = adj.amount_minor;
            total_adjustments_net_minor += delta;
            day_adj_delta += delta;
            let note = normalize_optional_text(adj.note.clone());
            history.push(SavingsHistoryItem {
                id: format!("adj::{}", adj.id),
                event_kind: SavingsEventKind::Adjustment,
                date: adj.date.clone(),
                name: "Savings Adjustment".to_string(),
                subtitle: note,
                delta_minor: delta,
                balance_before_minor: before,
                balance_after_minor: running,
                projected,
                causes_negative: false,
                occurrence: None,
                adjustment: Some(adj),
            });
        }

        daily_balances.insert(date.clone(), running);
        if day_adj_delta != 0 {
            day_adj_deltas.insert(date.clone(), day_adj_delta);
        }

        if running < 0 {
            negative_day_count += 1;
            if earliest_dip_date.is_none() {
                earliest_dip_date = Some(date.clone());
            }
            if running < min_balance_minor {
                min_balance_minor = running;
            }
            for idx in day_withdrawal_indices {
                let item = &mut history[idx];
                item.causes_negative = true;
                if let Some(ref mut occ) = item.occurrence {
                    occ.savings_pool_negative = true;
                    negative_withdrawals.insert((
                        occ.entry_id.clone(),
                        occ.period_id.clone(),
                        occ.date.clone(),
                    ));
                }
            }
        }
    }

    let horizon_end_date = horizon_end.format_iso();
    let mut curve: Vec<SavingsCurvePoint> = Vec::new();
    if !daily_balances.is_empty() {
        let mut curve_dates: BTreeSet<LocalDate> = BTreeSet::new();
        for d_str in daily_balances.keys() {
            if let Ok(d) = LocalDate::parse(d_str) {
                curve_dates.insert(d);
            }
        }
        curve_dates.insert(today);
        curve_dates.insert(horizon_end);

        let mut prev_date: Option<LocalDate> = None;
        let mut prev_bal = 0i64;
        for d in curve_dates {
            let d_str = d.format_iso();
            if let Some(pd) = prev_date
                && pd.days_until(d) >= 2
            {
                let flat_date = d.prev_day();
                curve.push(SavingsCurvePoint {
                    date: flat_date.format_iso(),
                    balance_minor: prev_bal,
                    is_today: flat_date == today,
                    has_adjustment: false,
                    pre_adjustment_balance_minor: None,
                    adjustment_delta_minor: 0,
                });
            }

            let bal = daily_balances.get(&d_str).copied().unwrap_or(prev_bal);
            let adj_delta = day_adj_deltas.get(&d_str).copied().unwrap_or(0);
            let has_adj = adj_delta != 0;
            curve.push(SavingsCurvePoint {
                date: d_str,
                balance_minor: bal,
                is_today: d == today,
                has_adjustment: has_adj,
                pre_adjustment_balance_minor: if has_adj { Some(bal - adj_delta) } else { None },
                adjustment_delta_minor: adj_delta,
            });
            prev_date = Some(d);
            prev_bal = bal;
        }

        if curve.len() == 1
            && let Ok(only_date) = LocalDate::parse(&curve[0].date)
        {
            let before = only_date.prev_day();
            curve.insert(
                0,
                SavingsCurvePoint {
                    date: before.format_iso(),
                    balance_minor: 0,
                    is_today: before == today,
                    has_adjustment: false,
                    pre_adjustment_balance_minor: None,
                    adjustment_delta_minor: 0,
                },
            );
        }
    }

    let as_of_today_minor = daily_balances
        .range(..=today_str.to_string())
        .next_back()
        .map(|(_, &bal)| bal)
        .unwrap_or(0);
    let projected_balance_minor = running;
    let upcoming_net_minor = projected_balance_minor - as_of_today_minor;
    let has_inconsistency =
        projected_balance_minor < 0 || as_of_today_minor < 0 || earliest_dip_date.is_some();

    history.reverse();

    Ok(SavingsTimeline {
        summary: SavingsSummaryView {
            projected_balance_minor,
            as_of_today_minor,
            upcoming_net_minor,
            total_deposits_minor,
            total_withdrawals_minor,
            total_adjustments_net_minor,
            has_inconsistency,
            min_balance_minor,
            earliest_dip_date,
            negative_day_count,
            horizon_end_date,
            curve,
            history,
        },
        daily_balances,
        negative_withdrawals,
    })
}

pub fn compute_savings(
    data: &KagenData,
    account_id: &str,
    today_str: &str,
) -> Result<SavingsSummaryView, String> {
    build_savings_timeline(data, account_id, today_str, None).map(|t| t.summary)
}
