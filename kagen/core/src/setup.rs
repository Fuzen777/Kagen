//! What the setup wizard changes. A first launch and running it again later differ in one way: later, nothing is ever
//! taken away, and what is chosen counts as an edit made now.

use crate::merge::{max_data_timestamp, next_timestamp};
use crate::model::{Category, CurrencyFormat, KagenData, NumberFormat, default_categories};
use crate::periods::{
    StartDayScope, ensure_period_record, period_for_date, update_default_start_day_with_scope,
};
use serde::Deserialize;

/// The app relies on these, so the wizard never offers to leave them out.
const ALWAYS_KEPT: [&str; 3] = ["income", "savings", "other"];

/// Each part is absent when its step was skipped.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupChoices {
    pub currency: Option<String>,
    pub currency_format: Option<CurrencyFormat>,
    pub number_format: Option<NumberFormat>,
    pub start_day: Option<u8>,
    pub starting_balance_minor: Option<i64>,
    pub categories: Option<Vec<SetupCategory>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SetupCategory {
    pub id: String,
    pub name: String,
    pub icon: String,
}

/// Whether this budget holds anything someone chose or entered. A new install that connects to Google Drive may find the
/// empty one another new install left there.
pub fn has_content(data: &KagenData) -> bool {
    !(data.entries.is_empty()
        && data.templates.is_empty()
        && data.savings_adjustments.is_empty()
        && data.periods.is_empty()
        && data.settings_timestamps.is_empty()
        && data.tombstones.is_empty())
}

/// Whether nothing was changed since the first launch. Such a budget gives way to one found on Google Drive instead of
/// being merged into it, where its starting balance would look like an adjustment.
pub fn is_untouched(data: &KagenData) -> bool {
    /// Edits are dated in milliseconds, far above this. First choices are in seconds, far below.
    const FIRST_EDIT: u64 = 100_000_000_000;
    data.entries.is_empty()
        && data.templates.is_empty()
        && data.savings_adjustments.is_empty()
        && max_data_timestamp(data) < FIRST_EDIT
}

pub fn apply_setup(
    data: &mut KagenData,
    choices: SetupChoices,
    today_str: &str,
    now_ms: u64,
    first_launch: bool,
) -> Result<(), String> {
    // Google Drive brought back a budget just before the wizard ended: it already has its own choices.
    if first_launch && !is_untouched(data) {
        return Ok(());
    }
    // First choices are only a start: dated in seconds, they are older than any real edit. If this device is connected
    // later to a budget that already exists, that budget wins.
    let ts = if first_launch {
        now_ms / 1000
    } else {
        next_timestamp(data, now_ms)
    };
    let stamps = &mut data.settings_timestamps;
    if let Some(currency) = choices.currency {
        data.settings.currency = currency.trim().to_uppercase();
        stamps.insert("currency".into(), ts);
    }
    if let Some(format) = choices.currency_format {
        data.settings.currency_format = format;
        stamps.insert("currencyFormat".into(), ts);
    }
    if let Some(format) = choices.number_format {
        data.settings.number_format = format;
        stamps.insert("numberFormat".into(), ts);
    }
    if let Some(day) = choices.start_day
        && day != data.settings.default_start_day
    {
        update_default_start_day_with_scope(
            data,
            today_str,
            day,
            StartDayScope::CurrentAndFuture,
            ts,
        )?;
    }
    if let Some(balance) = choices.starting_balance_minor {
        let period = period_for_date(today_str, data)?;
        let record = ensure_period_record(data, &period.id, ts)?;
        record.starting_balance_minor = Some(balance);
        record.starting_balance_confirmed = true;
        record.updated_at = ts;
    }
    if let Some(chosen) = choices.categories {
        if first_launch {
            start_with_categories(data, chosen, ts);
        } else {
            add_categories(data, chosen, ts);
        }
    }
    Ok(())
}

/// Unticked categories are left out without a deletion record, so they stay in a budget this one is merged with later.
fn start_with_categories(data: &mut KagenData, chosen: Vec<SetupCategory>, ts: u64) {
    let seeds = default_categories(ts);
    let kept = |id: &str| seeds.iter().find(|seed| seed.id == id).cloned();
    let mut categories: Vec<Category> = kept("income").into_iter().collect();
    for choice in chosen {
        if !categories.iter().any(|c| c.id == choice.id)
            && !ALWAYS_KEPT.contains(&choice.id.as_str())
        {
            categories.push(kept(&choice.id).unwrap_or_else(|| new_category(choice, ts)));
        }
    }
    categories.extend(["savings", "other"].into_iter().filter_map(kept));
    for (category, order) in categories.iter_mut().zip(0..) {
        category.sort_order = order;
    }
    data.categories = categories;
}

fn add_categories(data: &mut KagenData, chosen: Vec<SetupCategory>, ts: u64) {
    for choice in chosen {
        if let Some(existing) = data.categories.iter_mut().find(|c| c.id == choice.id) {
            if existing.archived {
                existing.archived = false;
                existing.updated_at = ts;
            }
            continue;
        }
        let order = data
            .categories
            .iter()
            .map(|c| c.sort_order + 1)
            .max()
            .unwrap_or(0);
        let seed = default_categories(ts)
            .into_iter()
            .find(|c| c.id == choice.id);
        let mut added = seed.unwrap_or_else(|| new_category(choice, ts));
        added.sort_order = order;
        data.categories.push(added);
    }
}

fn new_category(choice: SetupCategory, ts: u64) -> Category {
    Category {
        id: choice.id,
        name: choice.name,
        icon: choice.icon,
        color: None,
        family_id: None,
        default_type: None,
        sort_order: 0,
        archived: false,
        updated_at: ts,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::merge::merge_data;
    use crate::projections::compute_period_summary;

    const NOW: u64 = 1_800_000_000_000;
    const TODAY: &str = "2027-01-20";

    fn category(id: &str, name: &str, icon: &str) -> SetupCategory {
        SetupCategory {
            id: id.into(),
            name: name.into(),
            icon: icon.into(),
        }
    }

    fn all_choices() -> SetupChoices {
        SetupChoices {
            currency: Some("usd".into()),
            currency_format: Some(CurrencyFormat::SymbolAfter),
            number_format: Some(NumberFormat::SpaceComma),
            start_day: Some(5),
            starting_balance_minor: Some(1_250_000),
            categories: Some(vec![
                category("groceries", "Groceries", "shopping-cart"),
                category("pets", "Pets", "paw-print"),
                category("housing", "Housing", "home"),
            ]),
        }
    }

    fn ids(data: &KagenData) -> Vec<&str> {
        data.categories.iter().map(|c| c.id.as_str()).collect()
    }

    #[test]
    fn a_first_launch_starts_with_what_was_chosen() {
        let mut data = KagenData::empty();
        assert!(!has_content(&data));
        apply_setup(&mut data, all_choices(), TODAY, NOW, true).unwrap();
        assert!(has_content(&data));

        assert_eq!(data.settings.currency, "USD");
        assert_eq!(data.settings.number_format, NumberFormat::SpaceComma);
        assert_eq!(
            ids(&data),
            ["income", "groceries", "pets", "housing", "savings", "other"]
        );
        let orders: Vec<u32> = data.categories.iter().map(|c| c.sort_order).collect();
        assert_eq!(orders, [0, 1, 2, 3, 4, 5]);
        assert!(data.tombstones.is_empty());

        let summary = compute_period_summary(&data, "2027-01-05", TODAY).unwrap();
        assert_eq!(summary.start, "2027-01-05");
        assert_eq!(summary.starting_balance_minor, 1_250_000);
        assert!(summary.starting_balance_confirmed);
    }

    #[test]
    fn a_budget_that_arrived_meanwhile_is_left_alone() {
        let mut data = KagenData::empty();
        apply_setup(&mut data, all_choices(), TODAY, NOW, false).unwrap();
        let before = serde_json::to_value(&data).unwrap();
        let choices = SetupChoices {
            currency: Some("JPY".into()),
            ..all_choices()
        };
        apply_setup(&mut data, choices, TODAY, NOW + 1, true).unwrap();
        assert_eq!(serde_json::to_value(&data).unwrap(), before);
    }

    #[test]
    fn skipped_steps_change_nothing() {
        let mut data = KagenData::empty();
        apply_setup(&mut data, SetupChoices::default(), TODAY, NOW, true).unwrap();
        assert_eq!(data, KagenData::empty());
        let bad = SetupChoices {
            start_day: Some(31),
            ..SetupChoices::default()
        };
        assert!(apply_setup(&mut data, bad, TODAY, NOW, true).is_err());
    }

    #[test]
    fn a_budget_that_already_exists_wins_over_a_first_setup() {
        // The other device's budget is older than this setup, but its choices are real edits.
        let edited = NOW - 90 * 24 * 60 * 60 * 1000;
        let mut existing = KagenData::empty();
        existing.settings.currency = "GBP".into();
        existing
            .settings_timestamps
            .insert("currency".into(), edited);
        let games = existing.categories.iter_mut().find(|c| c.id == "games");
        let games = games.unwrap();
        games.name = "Board Games".into();
        games.updated_at = edited;

        let mut fresh = KagenData::empty();
        apply_setup(&mut fresh, all_choices(), TODAY, NOW, true).unwrap();
        assert!(max_data_timestamp(&fresh) < edited);
        assert!(is_untouched(&fresh) && is_untouched(&KagenData::empty()));
        assert!(!is_untouched(&existing));
        let merged = merge_data(&fresh, &existing, NOW);
        assert_eq!(merged.settings.currency, "GBP");
        let games = merged.categories.iter().find(|c| c.id == "games");
        assert_eq!(games.unwrap().name, "Board Games");
        assert!(ids(&merged).contains(&"pets"));
        assert_eq!(merged, merge_data(&existing, &fresh, NOW));
    }

    #[test]
    fn running_it_again_adds_and_never_removes() {
        let mut data = KagenData::empty();
        data.categories.retain(|c| c.id != "housing");
        let groceries = data.categories.iter_mut().find(|c| c.id == "groceries");
        groceries.unwrap().archived = true;
        let before = ids(&data).len();

        apply_setup(&mut data, all_choices(), TODAY, NOW, false).unwrap();
        assert_eq!(ids(&data).len(), before + 2);
        assert!(data.categories.iter().all(|c| !c.archived));
        assert_eq!(ids(&data)[before..], ["pets", "housing"]);
        assert_eq!(data.settings_timestamps["currency"], NOW);
        assert!(data.tombstones.is_empty());
    }
}
