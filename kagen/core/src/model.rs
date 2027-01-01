use crate::accounts::{checking_id, default_accounts, is_checking, is_first_savings, savings_id};
use crate::date::LocalDate;
use crate::families::default_families;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Raise this with every change to what is stored: an app with a lower number then refuses the budget instead of saving
/// it without what it doesn't know. `storage` converts older budgets.
pub const SCHEMA_VERSION: u32 = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EntryKind {
    Expense,
    Income,
    /// Money moves from the entry's account to another one. The older names are from when savings was the only one.
    #[serde(alias = "savings_deposit")]
    TransferOut,
    /// Money moves from another account to the entry's.
    #[serde(alias = "savings_withdrawal")]
    TransferIn,
}

impl EntryKind {
    pub fn is_transfer(self) -> bool {
        matches!(self, Self::TransferOut | Self::TransferIn)
    }

    /// What it adds to the entry's own account. A transfer does the opposite to the other one.
    pub fn own_effect(self, amount_minor: i64) -> i64 {
        match self {
            Self::Income | Self::TransferIn => amount_minor,
            Self::Expense | Self::TransferOut => -amount_minor,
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
    Family,
    Account,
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
    #[serde(default = "savings_id", skip_serializing_if = "is_first_savings")]
    pub account_id: String,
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
    /// Whether categories take their family's color. Their own is kept either way.
    #[serde(default = "default_true")]
    pub colors_by_family: bool,
    /// The account new entries go to.
    #[serde(default = "checking_id")]
    pub main_account_id: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AccountKind {
    Everyday,
    Savings,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub name: String,
    pub kind: AccountKind,
    /// Whether its money counts in Safe to Spend.
    pub included: bool,
    /// How far below zero it may go. Checking's is in the settings.
    #[serde(default)]
    pub overdraft_minor: i64,
    pub sort_order: u32,
    #[serde(default, skip_serializing_if = "is_false")]
    pub archived: bool,
    pub updated_at: u64,
}

fn default_true() -> bool {
    true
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
            colors_by_family: true,
            main_account_id: checking_id(),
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
    /// The starting balance someone set for accounts other than Checking.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub other_balances: BTreeMap<String, i64>,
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

fn is_false(v: &bool) -> bool {
    !*v
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PauseRange {
    pub from: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
}

impl PauseRange {
    /// The first day that counts again, unless the pause has no end.
    pub fn resumes_on(&self) -> Option<String> {
        let to = LocalDate::parse(self.to.as_deref()?).ok()?;
        Some(to.next_day().format_iso())
    }
}

/// Importing a backup or deleting a category gives entries a new `updated_at`, which sync needs, though nobody edited
/// them. This keeps the time of the last real edit. It only counts while `updated_at` still equals `at`, so any later edit
/// takes over by itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkChange {
    pub at: u64,
    pub last_edit: u64,
}

fn last_edit(updated_at: u64, bulk_change: Option<BulkChange>) -> u64 {
    match bulk_change {
        Some(bulk) if bulk.at == updated_at => bulk.last_edit,
        _ => updated_at,
    }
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
    #[serde(default = "checking_id", skip_serializing_if = "is_checking")]
    pub account_id: String,
    /// The other side of a transfer.
    #[serde(default = "savings_id", skip_serializing_if = "is_first_savings")]
    pub transfer_account_id: String,
    pub category_id: String,
    pub amount_minor: i64,
    pub date: String,
    pub frequency_months: Option<u32>,
    pub end_date: Option<String>,
    pub total_months: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cancel_reminder: Option<CancelReminder>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub paused: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pause_ranges: Vec<PauseRange>,
    /// Payments due from this day on wait until someone confirms them. Turning that on for a rule starts today, so what is
    /// past never becomes overdue. A one-time entry waits whatever its date.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub confirm_from: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bulk_change: Option<BulkChange>,
    pub updated_at: u64,
}

impl Entry {
    pub fn last_edit(&self) -> u64 {
        last_edit(self.updated_at, self.bulk_change)
    }

    /// For a change to many entries at once, which nobody made to this one in particular.
    pub fn stamp_in_bulk(&mut self, ts: u64) {
        self.bulk_change = Some(BulkChange {
            at: ts,
            last_edit: self.last_edit(),
        });
        self.updated_at = ts;
    }

    pub fn is_open_paused(&self) -> bool {
        if self.schedule == EntrySchedule::OneTime {
            self.paused
        } else {
            self.pause_ranges.iter().any(|r| r.to.is_none())
        }
    }

    pub fn open_pause_from(&self) -> Option<&str> {
        self.pause_ranges
            .iter()
            .filter(|r| r.to.is_none())
            .map(|r| r.from.as_str())
            .max()
    }

    /// The pause with no end, or else the dated one that is running on that day or comes next.
    pub fn current_pause(&self, today_str: &str) -> Option<&PauseRange> {
        self.pause_ranges
            .iter()
            .find(|r| r.to.is_none())
            .or_else(|| {
                self.pause_ranges
                    .iter()
                    .filter(|r| r.to.as_deref().is_some_and(|to| to >= today_str))
                    .min_by(|a, b| a.from.cmp(&b.from))
            })
    }

    pub fn matching_pause_range(&self, date_str: &str) -> Option<&PauseRange> {
        self.pause_ranges.iter().find(|r| {
            date_str >= r.from.as_str() && r.to.as_deref().is_none_or(|to| date_str <= to)
        })
    }

    pub fn is_date_in_pause_range(&self, date_str: &str) -> bool {
        self.matching_pause_range(date_str).is_some()
    }

    /// Estimates extra calendar months needed to expand an instalment rule past closed pause windows.
    pub fn closed_pause_extra_months(&self) -> i32 {
        let mut extra = 0i32;
        for r in &self.pause_ranges {
            if let Some(ref to_str) = r.to
                && let (Ok(from), Ok(to)) = (LocalDate::parse(&r.from), LocalDate::parse(to_str))
            {
                let days = from.days_until(to).max(0) as i32;
                extra = extra.saturating_add(days / 28 + 2);
            }
        }
        extra
    }
}

fn default_series_version() -> u32 {
    1
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodOverride {
    pub id: String,
    pub entry_id: String,
    /// The day its payment is due on by the rule, wherever periods start. Only missing together with `period_id`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub due_date: Option<String>,
    /// The period it was saved under until version 8. Only left on one that matches no payment, which changes nothing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub period_id: Option<String>,
    pub skipped: bool,
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    pub category_id: Option<String>,
    pub amount_minor: Option<i64>,
    pub date: Option<String>,
    /// Whether this payment was confirmed, or has to be although its entry doesn't ask for it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub confirmed: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bulk_change: Option<BulkChange>,
    pub updated_at: u64,
}

impl PeriodOverride {
    /// Whether nothing is left that sets this payment apart from its rule.
    pub fn is_empty(&self) -> bool {
        !self.skipped
            && self.name.is_none()
            && self.subtitle.is_none()
            && self.category_id.is_none()
            && self.amount_minor.is_none()
            && self.date.is_none()
            && self.confirmed.is_none()
    }

    pub fn last_edit(&self) -> u64 {
        last_edit(self.updated_at, self.bulk_change)
    }

    pub fn stamp_in_bulk(&mut self, ts: u64) {
        self.bulk_change = Some(BulkChange {
            at: ts,
            last_edit: self.last_edit(),
        });
        self.updated_at = ts;
    }

    pub fn make_id(entry_id: &str, due_date: &str) -> String {
        format!("{entry_id}@{due_date}")
    }

    /// The ID it had until version 8.
    pub fn period_based_id(entry_id: &str, period_id: &str) -> String {
        format!("{entry_id}::{period_id}")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CategoryType {
    Expense,
    Income,
    Savings,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: String,
    pub name: String,
    pub icon: String,
    #[serde(default)]
    pub color: Option<String>,
    /// Absent until a family is picked: the icon's default one counts then.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub family_id: Option<String>,
    /// What picking this category makes of a new entry. Absent until it is set: the icon's default one counts then.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_type: Option<CategoryType>,
    pub sort_order: u32,
    pub archived: bool,
    pub updated_at: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryFamily {
    pub id: String,
    pub name: String,
    pub color: String,
    pub sort_order: u32,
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
    #[serde(default, skip_serializing_if = "is_false")]
    pub start_paused: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub require_confirmation: bool,
    /// The account its entries go to, when it isn't the main one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transfer_account_id: Option<String>,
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
    #[serde(default)]
    pub insights_exclude_no_income: bool,
    #[serde(default)]
    pub insights_exclude_no_expenses: bool,
    pub insights_min_entries: u32,
    pub insights_start_period: String,
    #[serde(default = "default_insights_period_range")]
    pub insights_period_range: String,
    pub balance_prompt_dismissed_period: Option<String>,
    pub entries_group_by_category: bool,
    pub entries_sort: String,
}

fn default_insights_period_range() -> String {
    "12".to_string()
}

impl Default for UiState {
    fn default() -> Self {
        Self {
            insights_exclude_empty: false,
            insights_exclude_no_income: false,
            insights_exclude_no_expenses: false,
            insights_min_entries: 0,
            insights_start_period: String::new(),
            insights_period_range: default_insights_period_range(),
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
    #[serde(default = "seed_families")]
    pub families: Vec<CategoryFamily>,
    #[serde(default)]
    pub templates: Vec<Template>,
    #[serde(default)]
    pub savings_adjustments: Vec<SavingsAdjustment>,
    #[serde(default = "seed_accounts")]
    pub accounts: Vec<Account>,
    #[serde(default)]
    pub tombstones: Vec<Tombstone>,
    #[serde(default)]
    pub ui_state: UiState,
    #[serde(default)]
    pub ui_state_timestamps: BTreeMap<String, u64>,
}

fn seed_accounts() -> Vec<Account> {
    default_accounts(0)
}

fn seed_families() -> Vec<CategoryFamily> {
    default_families(0)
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
            families: default_families(0),
            templates: Vec::new(),
            savings_adjustments: Vec::new(),
            accounts: default_accounts(0),
            tombstones: Vec::new(),
            ui_state: UiState::default(),
            ui_state_timestamps: BTreeMap::new(),
        }
    }
}

pub fn default_category_color(id: &str) -> Option<&'static str> {
    match id {
        "income" => Some("#1da65a"),
        "housing" => Some("#3b82f6"),
        "utilities" => Some("#c97a16"),
        "subscriptions" => Some("#8b6df0"),
        "groceries" => Some("#6c9e24"),
        "transport" => Some("#1e96d4"),
        "dining" => Some("#e06526"),
        "health" => Some("#e0457b"),
        "games" => Some("#a855f7"),
        "clothing" => Some("#d152a8"),
        "gifts" => Some("#e04f4f"),
        "savings" => Some("#b5891e"),
        "other" => Some("#7a7a7a"),
        _ => None,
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
            family_id: None,
            default_type: None,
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
        family_id: None,
        default_type: None,
        sort_order: next_sort,
        archived: false,
        updated_at,
    });
}
