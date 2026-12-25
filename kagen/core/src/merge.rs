use crate::model::{KagenData, Tombstone, TombstoneEntity};
use std::collections::{BTreeMap, HashMap};

/// 65 days (~2 periods) before pruning deleted entry/override tombstones.
const TOMBSTONE_TTL_MS: u64 = 65 * 24 * 60 * 60 * 1000;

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
    field!("insightsMinEntries", insights_min_entries);
    field!("insightsStartPeriod", insights_start_period);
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
    periods.sort_by(|a, b| a.start.cmp(&b.start));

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

    let mut templates = merge_lww_map(
        &local.templates,
        &remote.templates,
        TombstoneEntity::Template,
        &tomb_map,
        |t| &t.id,
        |t| t.updated_at,
    );
    templates.sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.id.cmp(&b.id)));

    let mut tombstones: Vec<Tombstone> = tomb_map
        .into_values()
        .filter(|t| match t.entity {
            TombstoneEntity::Entry | TombstoneEntity::PeriodOverride => {
                now_ms.saturating_sub(t.deleted_at) <= TOMBSTONE_TTL_MS
            }
            TombstoneEntity::Category | TombstoneEntity::Template | TombstoneEntity::Period => true,
        })
        .collect();
    tombstones.sort_by(|a, b| a.id.cmp(&b.id));

    KagenData {
        schema_version: local.schema_version.max(remote.schema_version),
        settings,
        settings_timestamps,
        periods,
        entries,
        period_overrides,
        categories,
        templates,
        tombstones,
        ui_state,
        ui_state_timestamps,
    }
}
