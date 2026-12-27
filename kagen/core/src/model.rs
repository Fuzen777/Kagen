use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EntryKind {
    Expense,
    Income,
    SavingsDeposit,
    SavingsWithdrawal,
}

impl EntryKind {
    pub fn is_savings(self) -> bool {
        matches!(self, Self::SavingsDeposit | Self::SavingsWithdrawal)
    }

    pub fn checking_delta(self, amount_minor: i64) -> i64 {
        match self {
            Self::Income | Self::SavingsWithdrawal => amount_minor,
            Self::Expense | Self::SavingsDeposit => -amount_minor,
        }
    }

    pub fn savings_delta(self, amount_minor: i64) -> i64 {
        match self {
            Self::SavingsDeposit => amount_minor,
            Self::SavingsWithdrawal => -amount_minor,
            Self::Expense | Self::Income => 0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EntrySchedule {
    OneTime,
    Recurring,
    Instalment,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TombstoneEntity {
    Entry,
    PeriodOverride,
    Category,
    Template,
    Period,
    SavingsAdjustment,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SavingsAdjustmentMode {
    #[default]
    Checkpoint,
    Delta,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavingsAdjustment {
    pub id: String,
    pub date: String,
    #[serde(default)]
    pub mode: SavingsAdjustmentMode,
    pub amount_minor: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CurrencyFormat {
    SymbolSpaceBefore,
    SymbolNarrowSpaceBefore,
    #[default]
    SymbolBefore,
    SymbolAfter,
    SymbolNarrowSpaceAfter,
    SymbolSpaceAfter,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NumberFormat {
    #[default]
    CommaDot,
    SpaceComma,
    DotComma,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SavingsDirection {
    #[default]
    Deposit,
    Withdraw,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub default_start_day: u8,
    pub currency: String,
    pub allowed_overdraft_minor: i64,
    pub renewals_count: usize,
    pub renewals_min_frequency: u32,
    #[serde(default)]
    pub whole_units_only: bool,
    #[serde(default)]
    pub currency_format: CurrencyFormat,
    #[serde(default)]
    pub number_format: NumberFormat,
    #[serde(default)]
    pub default_savings_direction: SavingsDirection,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            default_start_day: 1,
            currency: "EUR".to_string(),
            allowed_overdraft_minor: 0,
            renewals_count: 6,
            renewals_min_frequency: 2,
            whole_units_only: false,
            currency_format: CurrencyFormat::default(),
            number_format: NumberFormat::default(),
            default_savings_direction: SavingsDirection::default(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodRecord {
    pub id: String,
    pub start: String,
    pub end: String,
    pub starting_balance_minor: Option<i64>,
    pub starting_balance_confirmed: bool,
    pub updated_at: u64,
}

pub fn normalize_optional_text(raw: Option<String>) -> Option<String> {
    raw.and_then(|value| {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelReminder {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_renewal_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lead_days: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remind_on_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snoozed_until: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

pub fn normalize_cancel_reminder(rem: CancelReminder) -> Option<CancelReminder> {
    let target_renewal_date = normalize_optional_text(rem.target_renewal_date);
    let remind_on_date = normalize_optional_text(rem.remind_on_date);
    if target_renewal_date.is_none() && remind_on_date.is_none() {
        return None;
    }
    let lead_days = if target_renewal_date.is_some() {
        Some(rem.lead_days.unwrap_or(3))
    } else {
        None
    };
    Some(CancelReminder {
        target_renewal_date,
        lead_days,
        remind_on_date,
        snoozed_until: normalize_optional_text(rem.snoozed_until),
        note: normalize_optional_text(rem.note),
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    pub series_id: String,
    #[serde(default)]
    pub previous_entry_id: Option<String>,
    #[serde(default = "default_series_version")]
    pub series_version: u32,
    #[serde(default)]
    pub instalment_offset: u32,
    pub kind: EntryKind,
    pub schedule: EntrySchedule,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    pub category_id: String,
    pub amount_minor: i64,
    pub date: String,
    pub frequency_months: Option<u32>,
    pub end_date: Option<String>,
    pub total_months: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cancel_reminder: Option<CancelReminder>,
    pub updated_at: u64,
}

fn default_series_version() -> u32 {
    1
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodOverride {
    pub id: String,
    pub entry_id: String,
    pub period_id: String,
    pub skipped: bool,
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    pub category_id: Option<String>,
    pub amount_minor: Option<i64>,
    pub date: Option<String>,
    pub updated_at: u64,
}

impl PeriodOverride {
    pub fn make_id(entry_id: &str, period_id: &str) -> String {
        format!("{entry_id}::{period_id}")
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: String,
    pub name: String,
    pub icon: String,
    #[serde(default)]
    pub color: Option<String>,
    pub sort_order: u32,
    pub archived: bool,
    pub updated_at: u64,
}

fn deserialize_optional_amount_minor<'de, D>(deserializer: D) -> Result<Option<i64>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let opt = Option::<i64>::deserialize(deserializer)?;
    Ok(opt.filter(|&v| v > 0))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Template {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub kind: EntryKind,
    pub schedule: EntrySchedule,
    #[serde(default)]
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    #[serde(default)]
    pub category_id: String,
    #[serde(
        default,
        deserialize_with = "deserialize_optional_amount_minor",
        skip_serializing_if = "Option::is_none"
    )]
    pub amount_minor: Option<i64>,
    pub frequency_months: Option<u32>,
    pub total_months: Option<u32>,
    pub updated_at: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tombstone {
    pub id: String,
    pub entity: TombstoneEntity,
    pub deleted_at: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiState {
    pub insights_exclude_empty: bool,
    pub insights_min_entries: u32,
    pub insights_start_period: String,
    pub balance_prompt_dismissed_period: Option<String>,
    pub entries_group_by_category: bool,
    pub entries_sort: String,
}

impl Default for UiState {
    fn default() -> Self {
        Self {
            insights_exclude_empty: false,
            insights_min_entries: 0,
            insights_start_period: String::new(),
            balance_prompt_dismissed_period: None,
            entries_group_by_category: false,
            entries_sort: "date".to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KagenData {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub settings: Settings,
    #[serde(default)]
    pub settings_timestamps: BTreeMap<String, u64>,
    #[serde(default)]
    pub periods: Vec<PeriodRecord>,
    #[serde(default)]
    pub entries: Vec<Entry>,
    #[serde(default)]
    pub period_overrides: Vec<PeriodOverride>,
    #[serde(default)]
    pub categories: Vec<Category>,
    #[serde(default)]
    pub templates: Vec<Template>,
    #[serde(default)]
    pub savings_adjustments: Vec<SavingsAdjustment>,
    #[serde(default)]
    pub tombstones: Vec<Tombstone>,
    #[serde(default)]
    pub ui_state: UiState,
    #[serde(default)]
    pub ui_state_timestamps: BTreeMap<String, u64>,
}

fn default_schema_version() -> u32 {
    SCHEMA_VERSION
}

impl Default for KagenData {
    fn default() -> Self {
        Self::empty()
    }
}

impl KagenData {
    pub fn empty() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            settings: Settings::default(),
            settings_timestamps: BTreeMap::new(),
            periods: Vec::new(),
            entries: Vec::new(),
            period_overrides: Vec::new(),
            categories: default_categories(0),
            templates: Vec::new(),
            savings_adjustments: Vec::new(),
            tombstones: Vec::new(),
            ui_state: UiState::default(),
            ui_state_timestamps: BTreeMap::new(),
        }
    }
}

pub fn default_category_color(id: &str) -> Option<&'static str> {
    match id {
        "income" => Some("#22c55e"),
        "housing" => Some("#60a5fa"),
        "utilities" => Some("#eab308"),
        "subscriptions" => Some("#a78bfa"),
        "groceries" => Some("#4ade80"),
        "transport" => Some("#38bdf8"),
        "dining" => Some("#fb923c"),
        "health" => Some("#f43f5e"),
        "games" => Some("#c084fc"),
        "clothing" => Some("#f472b6"),
        "gifts" => Some("#fb7185"),
        "savings" => Some("#d97706"),
        "other" => Some("#14b8a6"),
        _ => None,
    }
}

/// Resolves a category's effective hex color:
/// - `Some("")` means the user explicitly cleared color (monochrome `None`).
/// - `Some("#rrggbb")` uses the custom color.
/// - `None` (legacy JSON) falls back to the built-in seed default for that ID.
pub fn resolve_category_color(cat: &Category) -> Option<String> {
    match cat.color.as_deref() {
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        None => default_category_color(&cat.id).map(str::to_string),
    }
}

pub fn default_categories(updated_at: u64) -> Vec<Category> {
    let seed: &[(&str, &str, &str)] = &[
        ("income", "Income", "wallet"),
        ("housing", "Housing", "home"),
        ("utilities", "Utilities", "zap"),
        ("subscriptions", "Subscriptions", "tv"),
        ("groceries", "Groceries", "shopping-cart"),
        ("transport", "Transport", "car"),
        ("dining", "Dining", "utensils"),
        ("health", "Health", "heart-pulse"),
        ("games", "Games", "gamepad-2"),
        ("clothing", "Clothing", "shirt"),
        ("gifts", "Gifts", "gift"),
        ("savings", "Savings", "piggy-bank"),
        ("other", "Other", "sparkles"),
    ];
    seed.iter()
        .enumerate()
        .map(|(i, (id, name, icon))| Category {
            id: (*id).to_string(),
            name: (*name).to_string(),
            icon: (*icon).to_string(),
            color: default_category_color(id).map(str::to_string),
            sort_order: i as u32,
            archived: false,
            updated_at,
        })
        .collect()
}

/// Ensures the protected built-in `"savings"` category exists in `data.categories`.
/// Pass `updated_at = 0` on passive loads so `max_data_timestamp` is never bumped.
pub fn ensure_savings_category(data: &mut KagenData, updated_at: u64) {
    if data.categories.iter().any(|c| c.id == "savings") {
        return;
    }
    let next_sort = data
        .categories
        .iter()
        .map(|c| c.sort_order)
        .max()
        .map(|m| m + 1)
        .unwrap_or(0);
    data.categories.push(Category {
        id: "savings".to_string(),
        name: "Savings".to_string(),
        icon: "piggy-bank".to_string(),
        color: default_category_color("savings").map(str::to_string),
        sort_order: next_sort,
        archived: false,
        updated_at,
    });
}
