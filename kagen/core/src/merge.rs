use crate::accounts::{default_accounts, repair_accounts};
use crate::families::{default_families, sort_families};
use crate::model::{
    KagenData, Tombstone, TombstoneEntity, default_categories, ensure_savings_category,
};
use crate::payments::tie_changes_to_payments;
use crate::periods::end_before_the_next;
use std::collections::{BTreeMap, HashMap, HashSet};

/// 65 days (~2 periods) before pruning deleted entry/override tombstones.
const TOMBSTONE_TTL_MS: u64 = 65 * 24 * 60 * 60 * 1000;

const SETTINGS_KEYS: [&str; 11] = [
    "defaultStartDay",
    "currency",
    "allowedOverdraftMinor",
    "renewalsCount",
    "renewalsMinFrequency",
    "wholeUnitsOnly",
    "currencyFormat",
    "numberFormat",
    "defaultSavingsDirection",
    "colorsByFamily",
    "mainAccountId",
];

const UI_STATE_KEYS: [&str; 9] = [
    "insightsExcludeEmpty",
    "insightsExcludeNoIncome",
    "insightsExcludeNoExpenses",
    "insightsMinEntries",
    "insightsStartPeriod",
    "insightsPeriodRange",
    "balancePromptDismissedPeriod",
    "entriesGroupByCategory",
    "entriesSort",
];

/// Returns the highest timestamp recorded anywhere in `data`.
pub fn max_data_timestamp(data: &KagenData) -> u64 {
    let mut max_ts = 0u64;
    for &ts in data.settings_timestamps.values() {
        max_ts = max_ts.max(ts);
    }
    for &ts in data.ui_state_timestamps.values() {
        max_ts = max_ts.max(ts);
    }
    for p in &data.periods {
        max_ts = max_ts.max(p.updated_at);
    }
    for e in &data.entries {
        max_ts = max_ts.max(e.updated_at);
    }
    for o in &data.period_overrides {
        max_ts = max_ts.max(o.updated_at);
    }
    for c in &data.categories {
        max_ts = max_ts.max(c.updated_at);
    }
    for f in &data.families {
        max_ts = max_ts.max(f.updated_at);
    }
    for t in &data.templates {
        max_ts = max_ts.max(t.updated_at);
    }
    for a in &data.savings_adjustments {
        max_ts = max_ts.max(a.updated_at);
    }
    for a in &data.accounts {
        max_ts = max_ts.max(a.updated_at);
    }
    for tomb in &data.tombstones {
        max_ts = max_ts.max(tomb.deleted_at);
    }
    max_ts
}

/// Computes a causal monotonic timestamp guaranteed to exceed any timestamp already known
/// locally or pulled from a remote device (even when device wall clocks are skewed).
pub fn next_timestamp(data: &KagenData, wall_now_ms: u64) -> u64 {
    wall_now_ms.max(max_data_timestamp(data).saturating_add(1))
}

/// Inserts or advances a tombstone for `(entity, id)` without creating duplicates.
pub fn record_tombstone(
    data: &mut KagenData,
    entity: TombstoneEntity,
    id: String,
    deleted_at: u64,
) {
    if let Some(existing) = data
        .tombstones
        .iter_mut()
        .find(|t| t.entity == entity && t.id == id)
    {
        existing.deleted_at = existing.deleted_at.max(deleted_at);
    } else {
        data.tombstones.push(Tombstone {
            id,
            entity,
            deleted_at,
        });
    }
}

/// Builds a fresh empty dataset whose tombstones and field timestamps supersede `previous`
/// so resetting local data propagates cleanly across Google Drive sync instead of being
/// resurrected by older remote entries.
pub fn build_reset_data(previous: &KagenData, wall_now_ms: u64) -> KagenData {
    let ts = next_timestamp(previous, wall_now_ms);
    let mut fresh = KagenData::empty();
    fresh.categories = default_categories(ts);
    fresh.families = default_families(ts);
    fresh.accounts = default_accounts(ts);
    for key in SETTINGS_KEYS {
        fresh.settings_timestamps.insert(key.to_string(), ts);
    }
    for key in UI_STATE_KEYS {
        fresh.ui_state_timestamps.insert(key.to_string(), ts);
    }

    let default_cat_ids: HashSet<String> = fresh.categories.iter().map(|c| c.id.clone()).collect();
    fresh.tombstones = previous.tombstones.clone();

    for e in &previous.entries {
        record_tombstone(&mut fresh, TombstoneEntity::Entry, e.id.clone(), ts);
    }
    for o in &previous.period_overrides {
        record_tombstone(
            &mut fresh,
            TombstoneEntity::PeriodOverride,
            o.id.clone(),
            ts,
        );
    }
    for t in &previous.templates {
        record_tombstone(&mut fresh, TombstoneEntity::Template, t.id.clone(), ts);
    }
    for a in &previous.savings_adjustments {
        record_tombstone(
            &mut fresh,
            TombstoneEntity::SavingsAdjustment,
            a.id.clone(),
            ts,
        );
    }
    for p in &previous.periods {
        record_tombstone(&mut fresh, TombstoneEntity::Period, p.id.clone(), ts);
    }
    for c in &previous.categories {
        if !default_cat_ids.contains(&c.id) {
            record_tombstone(&mut fresh, TombstoneEntity::Category, c.id.clone(), ts);
        }
    }
    for f in &previous.families {
        if !fresh.families.iter().any(|kept| kept.id == f.id) {
            record_tombstone(&mut fresh, TombstoneEntity::Family, f.id.clone(), ts);
        }
    }

    for a in &previous.accounts {
        if !fresh.accounts.iter().any(|kept| kept.id == a.id) {
            record_tombstone(&mut fresh, TombstoneEntity::Account, a.id.clone(), ts);
        }
    }

    fresh.tombstones.sort_by(|a, b| a.id.cmp(&b.id));
    fresh
}

/// Prepares an explicitly imported backup so its records and settings supersede current local
/// and remote state, while tombstoning anything present in `previous` but absent in `imported`.
pub fn build_import_data(
    previous: &KagenData,
    mut imported: KagenData,
    wall_now_ms: u64,
) -> KagenData {
    let ts = wall_now_ms
        .max(max_data_timestamp(previous).saturating_add(1))
        .max(max_data_timestamp(&imported).saturating_add(1));

    let imp_entries: HashSet<String> = imported.entries.iter().map(|e| e.id.clone()).collect();
    let imp_overrides: HashSet<String> = imported
        .period_overrides
        .iter()
        .map(|o| o.id.clone())
        .collect();
    let imp_templates: HashSet<String> = imported.templates.iter().map(|t| t.id.clone()).collect();
    let imp_savings_adj: HashSet<String> = imported
        .savings_adjustments
        .iter()
        .map(|a| a.id.clone())
        .collect();
    let imp_periods: HashSet<String> = imported.periods.iter().map(|p| p.id.clone()).collect();
    let imp_categories: HashSet<String> =
        imported.categories.iter().map(|c| c.id.clone()).collect();

    for tomb in &previous.tombstones {
        record_tombstone(&mut imported, tomb.entity, tomb.id.clone(), tomb.deleted_at);
    }
    for e in &previous.entries {
        if !imp_entries.contains(&e.id) {
            record_tombstone(&mut imported, TombstoneEntity::Entry, e.id.clone(), ts);
        }
    }
    for o in &previous.period_overrides {
        if !imp_overrides.contains(&o.id) {
            record_tombstone(
                &mut imported,
                TombstoneEntity::PeriodOverride,
                o.id.clone(),
                ts,
            );
        }
    }
    for t in &previous.templates {
        if !imp_templates.contains(&t.id) {
            record_tombstone(&mut imported, TombstoneEntity::Template, t.id.clone(), ts);
        }
    }
    for a in &previous.savings_adjustments {
        if !imp_savings_adj.contains(&a.id) {
            record_tombstone(
                &mut imported,
                TombstoneEntity::SavingsAdjustment,
                a.id.clone(),
                ts,
            );
        }
    }
    for p in &previous.periods {
        if !imp_periods.contains(&p.id) {
            record_tombstone(&mut imported, TombstoneEntity::Period, p.id.clone(), ts);
        }
    }
    for c in &previous.categories {
        if !imp_categories.contains(&c.id) {
            record_tombstone(&mut imported, TombstoneEntity::Category, c.id.clone(), ts);
        }
    }
    for f in &previous.families {
        if !imported.families.iter().any(|kept| kept.id == f.id) {
            record_tombstone(&mut imported, TombstoneEntity::Family, f.id.clone(), ts);
        }
    }

    for a in &previous.accounts {
        if !imported.accounts.iter().any(|kept| kept.id == a.id) {
            record_tombstone(&mut imported, TombstoneEntity::Account, a.id.clone(), ts);
        }
    }

    for a in &mut imported.accounts {
        a.updated_at = ts;
    }
    for e in &mut imported.entries {
        e.stamp_in_bulk(ts);
    }
    for o in &mut imported.period_overrides {
        o.stamp_in_bulk(ts);
    }
    for t in &mut imported.templates {
        t.updated_at = ts;
    }
    for a in &mut imported.savings_adjustments {
        a.updated_at = ts;
    }
    for p in &mut imported.periods {
        p.updated_at = ts;
    }
    for c in &mut imported.categories {
        c.updated_at = ts;
    }
    for f in &mut imported.families {
        f.updated_at = ts;
    }
    ensure_savings_category(&mut imported, ts);
    for key in SETTINGS_KEYS {
        imported.settings_timestamps.insert(key.to_string(), ts);
    }
    for key in UI_STATE_KEYS {
        imported.ui_state_timestamps.insert(key.to_string(), ts);
    }

    imported.tombstones.sort_by(|a, b| a.id.cmp(&b.id));
    imported
}

fn merge_lww_map<T: Clone>(
    local: &[T],
    remote: &[T],
    entity: TombstoneEntity,
    tombstones: &HashMap<(TombstoneEntity, String), Tombstone>,
    id_fn: impl Fn(&T) -> &str,
    ts_fn: impl Fn(&T) -> u64,
) -> Vec<T> {
    let mut by_id: HashMap<String, T> = HashMap::new();
    for item in local.iter().chain(remote.iter()) {
        let id = id_fn(item).to_string();
        match by_id.get(&id) {
            None => {
                by_id.insert(id, item.clone());
            }
            Some(existing) => {
                if ts_fn(item) > ts_fn(existing) {
                    by_id.insert(id, item.clone());
                }
            }
        }
    }

    by_id
        .into_iter()
        .filter(|(id, item)| match tombstones.get(&(entity, id.clone())) {
            None => true,
            Some(tomb) => ts_fn(item) > tomb.deleted_at,
        })
        .map(|(_, item)| item)
        .collect()
}

fn merge_settings(
    local: &KagenData,
    remote: &KagenData,
) -> (crate::model::Settings, BTreeMap<String, u64>) {
    let mut merged = local.settings.clone();
    let mut ts = BTreeMap::new();

    macro_rules! field {
        ($key:expr, $field:ident) => {
            let lt = local.settings_timestamps.get($key).copied().unwrap_or(0);
            let rt = remote.settings_timestamps.get($key).copied().unwrap_or(0);
            if rt > lt {
                merged.$field = remote.settings.$field.clone();
                ts.insert($key.to_string(), rt);
            } else {
                merged.$field = local.settings.$field.clone();
                if lt > 0 {
                    ts.insert($key.to_string(), lt);
                }
            }
        };
    }

    field!("defaultStartDay", default_start_day);
    field!("currency", currency);
    field!("allowedOverdraftMinor", allowed_overdraft_minor);
    field!("renewalsCount", renewals_count);
    field!("renewalsMinFrequency", renewals_min_frequency);
    field!("wholeUnitsOnly", whole_units_only);
    field!("currencyFormat", currency_format);
    field!("numberFormat", number_format);
    field!("defaultSavingsDirection", default_savings_direction);
    field!("colorsByFamily", colors_by_family);
    field!("mainAccountId", main_account_id);

    (merged, ts)
}

fn merge_ui_state(
    local: &KagenData,
    remote: &KagenData,
) -> (crate::model::UiState, BTreeMap<String, u64>) {
    let mut merged = local.ui_state.clone();
    let mut ts = BTreeMap::new();

    macro_rules! field {
        ($key:expr, $field:ident) => {
            let lt = local.ui_state_timestamps.get($key).copied().unwrap_or(0);
            let rt = remote.ui_state_timestamps.get($key).copied().unwrap_or(0);
            if rt > lt {
                merged.$field = remote.ui_state.$field.clone();
                ts.insert($key.to_string(), rt);
            } else {
                merged.$field = local.ui_state.$field.clone();
                if lt > 0 {
                    ts.insert($key.to_string(), lt);
                }
            }
        };
    }

    field!("insightsExcludeEmpty", insights_exclude_empty);
    field!("insightsExcludeNoIncome", insights_exclude_no_income);
    field!("insightsExcludeNoExpenses", insights_exclude_no_expenses);
    field!("insightsMinEntries", insights_min_entries);
    field!("insightsStartPeriod", insights_start_period);
    field!("insightsPeriodRange", insights_period_range);
    field!(
        "balancePromptDismissedPeriod",
        balance_prompt_dismissed_period
    );
    field!("entriesGroupByCategory", entries_group_by_category);
    field!("entriesSort", entries_sort);

    (merged, ts)
}

/// Deterministic, commutative two-way merge between local and remote `KagenData`.
///
/// Unlike legacy Budget App, live entries older than 2 periods are **never** silently dropped.
/// Only expired `Entry` and `PeriodOverride` tombstones are pruned.
pub fn merge_data(local: &KagenData, remote: &KagenData, now_ms: u64) -> KagenData {
    // Merge tombstones keeping the newest `deleted_at` per `(entity, id)`.
    let mut tomb_map: HashMap<(TombstoneEntity, String), Tombstone> = HashMap::new();
    for t in local.tombstones.iter().chain(remote.tombstones.iter()) {
        let key = (t.entity, t.id.clone());
        match tomb_map.get(&key) {
            None => {
                tomb_map.insert(key, t.clone());
            }
            Some(existing) if t.deleted_at > existing.deleted_at => {
                tomb_map.insert(key, t.clone());
            }
            _ => {}
        }
    }

    let (settings, settings_timestamps) = merge_settings(local, remote);
    let (ui_state, ui_state_timestamps) = merge_ui_state(local, remote);

    let mut periods = merge_lww_map(
        &local.periods,
        &remote.periods,
        TombstoneEntity::Period,
        &tomb_map,
        |p| &p.id,
        |p| p.updated_at,
    );
    end_before_the_next(&mut periods);

    let mut entries = merge_lww_map(
        &local.entries,
        &remote.entries,
        TombstoneEntity::Entry,
        &tomb_map,
        |e| &e.id,
        |e| e.updated_at,
    );
    entries.sort_by(|a, b| a.date.cmp(&b.date).then_with(|| a.id.cmp(&b.id)));

    let mut period_overrides = merge_lww_map(
        &local.period_overrides,
        &remote.period_overrides,
        TombstoneEntity::PeriodOverride,
        &tomb_map,
        |o| &o.id,
        |o| o.updated_at,
    );
    period_overrides.sort_by(|a, b| a.id.cmp(&b.id));

    let mut categories = merge_lww_map(
        &local.categories,
        &remote.categories,
        TombstoneEntity::Category,
        &tomb_map,
        |c| &c.id,
        |c| c.updated_at,
    );
    categories.sort_by(|a, b| {
        a.sort_order
            .cmp(&b.sort_order)
            .then_with(|| a.id.cmp(&b.id))
    });

    let mut families = merge_lww_map(
        &local.families,
        &remote.families,
        TombstoneEntity::Family,
        &tomb_map,
        |f| &f.id,
        |f| f.updated_at,
    );
    sort_families(&mut families);

    let mut templates = merge_lww_map(
        &local.templates,
        &remote.templates,
        TombstoneEntity::Template,
        &tomb_map,
        |t| &t.id,
        |t| t.updated_at,
    );
    templates.sort_by(|a, b| {
        let ka = a
            .label
            .as_deref()
            .filter(|s| !s.is_empty())
            .unwrap_or(&a.name);
        let kb = b
            .label
            .as_deref()
            .filter(|s| !s.is_empty())
            .unwrap_or(&b.name);
        ka.cmp(kb).then_with(|| a.id.cmp(&b.id))
    });

    let mut savings_adjustments = merge_lww_map(
        &local.savings_adjustments,
        &remote.savings_adjustments,
        TombstoneEntity::SavingsAdjustment,
        &tomb_map,
        |a| &a.id,
        |a| a.updated_at,
    );
    savings_adjustments.sort_by(|a, b| {
        a.date
            .cmp(&b.date)
            .then_with(|| a.updated_at.cmp(&b.updated_at))
            .then_with(|| a.id.cmp(&b.id))
    });

    let accounts = merge_lww_map(
        &local.accounts,
        &remote.accounts,
        TombstoneEntity::Account,
        &tomb_map,
        |a| &a.id,
        |a| a.updated_at,
    );

    let mut tombstones: Vec<Tombstone> = tomb_map
        .into_values()
        .filter(|t| match t.entity {
            TombstoneEntity::Entry | TombstoneEntity::PeriodOverride => {
                now_ms.saturating_sub(t.deleted_at) <= TOMBSTONE_TTL_MS
            }
            TombstoneEntity::Category
            | TombstoneEntity::Template
            | TombstoneEntity::Period
            | TombstoneEntity::SavingsAdjustment
            | TombstoneEntity::Family
            | TombstoneEntity::Account => true,
        })
        .collect();
    tombstones.sort_by(|a, b| a.id.cmp(&b.id));

    let mut merged = KagenData {
        schema_version: local.schema_version.max(remote.schema_version),
        settings,
        settings_timestamps,
        periods,
        entries,
        period_overrides,
        categories,
        families,
        templates,
        savings_adjustments,
        accounts,
        tombstones,
        ui_state,
        ui_state_timestamps,
    };
    ensure_savings_category(&mut merged, 0);
    repair_accounts(&mut merged);
    // A rule changed on one device may have another day than the one a change was made for on the other.
    tie_changes_to_payments(&mut merged);
    merged.period_overrides.sort_by(|a, b| a.id.cmp(&b.id));
    merged.tombstones.sort_by(|a, b| a.id.cmp(&b.id));
    merged
}
