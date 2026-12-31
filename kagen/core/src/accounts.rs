//! Accounts of one budget, each with its own balance. Two are always there. Checking has the entries without an account,
//! its overdraft limit is the one in the settings, and its starting balances are the ones of the periods. Savings is where
//! transfers without another account go.

use crate::merge::record_tombstone;
use crate::model::{Account, AccountKind, KagenData, PeriodRecord, TombstoneEntity};
use std::collections::{BTreeMap, HashSet};

pub const CHECKING: &str = "checking";
/// What was the Savings pool before there were accounts.
pub const FIRST_SAVINGS: &str = "savings";

pub fn checking_id() -> String {
    CHECKING.to_string()
}

pub fn is_checking(id: &str) -> bool {
    id == CHECKING
}

pub fn savings_id() -> String {
    FIRST_SAVINGS.to_string()
}

pub fn is_first_savings(id: &str) -> bool {
    id == FIRST_SAVINGS
}

pub fn default_accounts(updated_at: u64) -> Vec<Account> {
    let account = |id: String, name: &str, kind, included, sort_order| Account {
        id,
        name: name.to_string(),
        kind,
        included,
        overdraft_minor: 0,
        sort_order,
        archived: false,
        updated_at,
    };
    vec![
        account(checking_id(), "Checking", AccountKind::Everyday, true, 0),
        account(savings_id(), "Savings", AccountKind::Savings, false, 1),
    ]
}

pub fn sort_accounts(accounts: &mut [Account]) {
    accounts.sort_by(|a, b| {
        a.sort_order
            .cmp(&b.sort_order)
            .then_with(|| a.id.cmp(&b.id))
    });
}

/// Puts back an account the app relies on, and moves what belonged to one deleted on another device to Checking. Every
/// device does the same, so nothing needs a new timestamp.
pub fn repair_accounts(data: &mut KagenData) {
    for seed in default_accounts(0) {
        if !data.accounts.iter().any(|a| a.id == seed.id) {
            data.accounts.push(seed);
        }
    }
    sort_accounts(&mut data.accounts);
    let known: HashSet<&str> = data.accounts.iter().map(|a| a.id.as_str()).collect();
    for entry in &mut data.entries {
        if !known.contains(entry.account_id.as_str()) {
            entry.account_id = checking_id();
        }
        if !known.contains(entry.transfer_account_id.as_str()) {
            entry.transfer_account_id = savings_id();
        }
    }
    for adjustment in &mut data.savings_adjustments {
        if !known.contains(adjustment.account_id.as_str()) {
            adjustment.account_id = savings_id();
        }
    }
    for template in &mut data.templates {
        if template
            .account_id
            .as_deref()
            .is_some_and(|id| !known.contains(id))
        {
            template.account_id = None;
        }
        if template
            .transfer_account_id
            .as_deref()
            .is_some_and(|id| !known.contains(id))
        {
            template.transfer_account_id = None;
        }
    }
}

/// The account new entries go to.
pub fn main_account_id(data: &KagenData) -> &str {
    let usable = |a: &&Account| !a.archived && a.kind == AccountKind::Everyday;
    data.accounts
        .iter()
        .filter(usable)
        .find(|a| a.id == data.settings.main_account_id)
        .or_else(|| data.accounts.iter().find(usable))
        .map_or(CHECKING, |a| a.id.as_str())
}

/// How far below zero an everyday account may go.
pub fn overdraft_limit(data: &KagenData, account: &Account) -> i64 {
    if is_checking(&account.id) {
        data.settings.allowed_overdraft_minor
    } else {
        account.overdraft_minor
    }
}

impl PeriodRecord {
    pub fn starting_balance_of(&self, account_id: &str) -> Option<i64> {
        if is_checking(account_id) {
            self.starting_balance_minor
        } else {
            self.other_balances.get(account_id).copied()
        }
    }

    pub fn set_starting_balance_of(&mut self, account_id: &str, balance: Option<i64>) {
        if is_checking(account_id) {
            self.starting_balance_minor = balance;
        } else if let Some(balance) = balance {
            self.other_balances.insert(account_id.to_string(), balance);
        } else {
            self.other_balances.remove(account_id);
        }
    }

    pub fn balances(&self) -> StartingBalances {
        StartingBalances {
            checking: self.starting_balance_minor,
            others: self.other_balances.clone(),
            confirmed: self.starting_balance_confirmed,
        }
    }
}

/// What someone said each account had when a period started. It moves along when the period's dates change.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct StartingBalances {
    pub checking: Option<i64>,
    pub others: BTreeMap<String, i64>,
    pub confirmed: bool,
}

impl StartingBalances {
    pub fn is_empty(&self) -> bool {
        self.checking.is_none() && self.others.is_empty() && !self.confirmed
    }

    /// Adds these to a period that may have some already. These win.
    pub fn apply_to(self, record: &mut PeriodRecord) {
        if self.checking.is_some() {
            record.starting_balance_minor = self.checking;
        }
        record.other_balances.extend(self.others);
        record.starting_balance_confirmed |= self.confirmed;
    }
}

/// Whether anything would be lost with this account.
pub fn is_account_used(data: &KagenData, account_id: &str) -> bool {
    data.entries.iter().any(|e| {
        e.account_id == account_id || (e.kind.is_transfer() && e.transfer_account_id == account_id)
    }) || data
        .savings_adjustments
        .iter()
        .any(|a| a.account_id == account_id)
        || data
            .periods
            .iter()
            .any(|p| p.starting_balance_of(account_id).is_some())
}

/// Adds an account, or changes one.
pub fn upsert_account(
    data: &mut KagenData,
    mut account: Account,
    now_ms: u64,
) -> Result<(), String> {
    account.name = account.name.trim().to_string();
    if account.name.is_empty() {
        return Err("Enter a name for this account.".to_string());
    }
    if account.archived && main_account_id(data) == account.id {
        return Err("Pick another main account before archiving this one.".to_string());
    }
    account.updated_at = now_ms;
    if is_checking(&account.id) && data.settings.allowed_overdraft_minor != account.overdraft_minor
    {
        data.settings.allowed_overdraft_minor = account.overdraft_minor;
        data.settings_timestamps
            .insert("allowedOverdraftMinor".to_string(), now_ms);
    }
    if let Some(existing) = data.accounts.iter_mut().find(|a| a.id == account.id) {
        // What an account is never changes: its entries were counted that way.
        account.kind = existing.kind;
        *existing = account;
    } else {
        account.sort_order = data
            .accounts
            .iter()
            .map(|a| a.sort_order + 1)
            .max()
            .unwrap_or(0);
        data.accounts.push(account);
    }
    sort_accounts(&mut data.accounts);
    Ok(())
}

pub fn delete_account(data: &mut KagenData, account_id: &str, now_ms: u64) -> Result<(), String> {
    if default_accounts(0).iter().any(|a| a.id == account_id) {
        return Err("This account can't be deleted. Archive it instead.".to_string());
    }
    if main_account_id(data) == account_id {
        return Err("Pick another main account before deleting this one.".to_string());
    }
    if is_account_used(data, account_id) {
        return Err("This account has entries. Archive it, so past balances stay.".to_string());
    }
    let count = data.accounts.len();
    data.accounts.retain(|a| a.id != account_id);
    if data.accounts.len() < count {
        record_tombstone(
            data,
            TombstoneEntity::Account,
            account_id.to_string(),
            now_ms,
        );
    }
    Ok(())
}

pub fn reorder_accounts(data: &mut KagenData, ids: &[String], now_ms: u64) {
    for (order, id) in (0..).zip(ids) {
        if let Some(account) = data.accounts.iter_mut().find(|a| a.id == *id)
            && account.sort_order != order
        {
            account.sort_order = order;
            account.updated_at = now_ms;
        }
    }
    sort_accounts(&mut data.accounts);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::merge::{build_import_data, build_reset_data, merge_data};
    use crate::model::{Entry, EntryKind, EntrySchedule, SavingsAdjustment, SavingsAdjustmentMode};
    use crate::periods::{
        StartDayScope, ensure_period_record, update_default_start_day_with_scope,
    };
    use crate::projections::{PeriodSummary, compute_insights, compute_period_summary};
    use crate::savings::compute_savings;
    use crate::storage::{parse_budget, serialize_budget};

    const TODAY: &str = "2027-01-20";

    fn account(id: &str, included: bool) -> Account {
        Account {
            id: id.into(),
            name: id.into(),
            kind: AccountKind::Everyday,
            included,
            overdraft_minor: 5_000,
            sort_order: 1,
            archived: false,
            updated_at: 5,
        }
    }

    fn entry(id: &str, account_id: &str, kind: EntryKind, amount_minor: i64, date: &str) -> Entry {
        Entry {
            id: id.into(),
            series_id: id.into(),
            previous_entry_id: None,
            series_version: 1,
            instalment_offset: 0,
            kind,
            schedule: EntrySchedule::Recurring,
            name: id.into(),
            subtitle: None,
            account_id: account_id.into(),
            transfer_account_id: crate::accounts::savings_id(),
            category_id: "other".into(),
            amount_minor,
            date: date.into(),
            frequency_months: Some(1),
            end_date: None,
            total_months: None,
            cancel_reminder: None,
            paused: false,
            pause_ranges: Vec::new(),
            confirm_from: None,
            bulk_change: None,
            updated_at: 5,
        }
    }

    /// A salary and rent on Checking, and food on a joint account that `included` puts in Safe to Spend.
    fn budget(included: bool) -> KagenData {
        let mut data = KagenData::empty();
        data.settings.allowed_overdraft_minor = 20_000;
        data.accounts.push(account("joint", included));
        data.entries = vec![
            entry("salary", CHECKING, EntryKind::Income, 100_000, "2026-11-02"),
            entry("rent", CHECKING, EntryKind::Expense, 60_000, "2026-11-05"),
            entry("food", "joint", EntryKind::Expense, 10_000, "2026-11-25"),
        ];
        let november = ensure_period_record(&mut data, "2026-11-01", 5).unwrap();
        november.set_starting_balance_of(CHECKING, Some(1_000));
        november.set_starting_balance_of("joint", Some(50_000));
        data
    }

    fn january(data: &KagenData) -> PeriodSummary {
        compute_period_summary(data, "2027-01-01", TODAY).unwrap()
    }

    /// Start, today and end of each account.
    fn balances(data: &KagenData) -> Vec<(String, i64, i64, i64)> {
        january(data)
            .accounts
            .into_iter()
            .filter(|a| a.account_id != FIRST_SAVINGS)
            .map(|a| {
                (
                    a.account_id,
                    a.starting_balance_minor,
                    a.as_of_today_minor,
                    a.ending_balance_minor,
                )
            })
            .collect()
    }

    #[test]
    fn each_account_keeps_its_own_balance() {
        let expected = [
            (CHECKING.to_string(), 81_000, 121_000, 121_000),
            ("joint".to_string(), 30_000, 30_000, 20_000),
        ];
        assert_eq!(balances(&budget(true)), expected);
        assert_eq!(balances(&budget(false)), expected);
    }

    #[test]
    fn safe_to_spend_adds_up_the_included_accounts() {
        let both = january(&budget(true));
        assert_eq!(both.starting_balance_minor, 111_000);
        assert_eq!(both.as_of_today_minor, 151_000);
        assert_eq!(both.safe_to_spend_minor, 141_000);
        assert_eq!(both.total_planned_expenses_minor, 70_000);
        assert_eq!(both.overdraft_limit_minor, 25_000);
        assert_eq!(both.balance_curve.last().unwrap().balance_minor, 141_000);

        let one = january(&budget(false));
        assert_eq!(one.starting_balance_minor, 81_000);
        assert_eq!(one.safe_to_spend_minor, 121_000);
        assert_eq!(one.total_planned_expenses_minor, 60_000);
        assert_eq!(one.overdraft_limit_minor, 20_000);
        assert_eq!(one.balance_curve.last().unwrap().balance_minor, 121_000);

        // Categories, the list and Insights cover every account either way.
        for summary in [&both, &one] {
            assert_eq!(summary.entries.len(), 3);
            assert_eq!(summary.categories[0].amount_minor, 70_000);
        }
        for data in [budget(true), budget(false)] {
            let insights = compute_insights(&data, TODAY, 1).unwrap();
            assert_eq!(insights.points[0].expense_minor, 70_000);
        }
    }

    #[test]
    fn a_starting_balance_is_set_for_one_account() {
        let mut data = budget(true);
        ensure_period_record(&mut data, "2027-01-01", 6)
            .unwrap()
            .set_starting_balance_of("joint", Some(0));
        let summary = january(&data);
        assert_eq!(balances(&data)[1].1, 0);
        assert_eq!(balances(&data)[0].1, 81_000);
        assert!(summary.starting_balance_overridden);
        assert_eq!(summary.starting_balance_adjustment_minor, -30_000);
        assert!(!summary.accounts[0].starting_balance_overridden);
    }

    #[test]
    fn what_a_new_account_opens_with_is_no_gap() {
        let mut data = budget(true);
        upsert_account(&mut data, account("cash", true), 6).unwrap();
        ensure_period_record(&mut data, "2027-01-01", 6)
            .unwrap()
            .set_starting_balance_of("cash", Some(50_000));
        let summary = january(&data);
        assert_eq!(summary.starting_balance_minor, 161_000);
        assert_eq!(summary.starting_balance_adjustment_minor, 0);
        // The same in a later period is one.
        ensure_period_record(&mut data, "2027-02-01", 7)
            .unwrap()
            .set_starting_balance_of("cash", Some(40_000));
        let february = compute_period_summary(&data, "2027-02-01", TODAY).unwrap();
        assert_eq!(february.starting_balance_adjustment_minor, -10_000);
    }

    #[test]
    fn starting_balances_follow_their_period() {
        for scope in [StartDayScope::AllPeriods, StartDayScope::CurrentAndFuture] {
            let mut data = budget(true);
            data.periods.clear();
            data.entries.clear();
            ensure_period_record(&mut data, "2027-01-01", 6)
                .unwrap()
                .set_starting_balance_of("joint", Some(7_000));
            update_default_start_day_with_scope(&mut data, TODAY, 5, scope, 7).unwrap();
            let period = data
                .periods
                .iter()
                .find(|p| p.start == "2027-01-05")
                .unwrap();
            assert_eq!(
                period.starting_balance_of("joint"),
                Some(7_000),
                "{scope:?}"
            );
        }
    }

    #[test]
    fn budgets_from_before_accounts_get_checking() {
        let mut stored = serde_json::to_value(budget(false)).unwrap();
        stored["schemaVersion"] = "6".into();
        stored.as_object_mut().unwrap().remove("accounts");
        stored["entries"][2]
            .as_object_mut()
            .unwrap()
            .remove("accountId");
        let data = parse_budget(&stored.to_string()).unwrap();
        assert_eq!(data.accounts, default_accounts(0));
        assert!(data.entries.iter().all(|e| e.account_id == CHECKING));
        assert_eq!(main_account_id(&data), CHECKING);
        // Checking is left out of entries, so a budget with one account stays as small as it was.
        assert!(
            !serialize_budget(&data, false)
                .unwrap()
                .contains("accountId\":")
        );
    }

    #[test]
    fn accounts_sync_like_everything_else() {
        let mut phone = budget(true);
        let mut pc = phone.clone();
        let mut renamed = account("joint", false);
        renamed.name = " House ".into();
        upsert_account(&mut phone, renamed, 50).unwrap();
        upsert_account(&mut pc, account("cash", true), 60).unwrap();
        let merged = merge_data(&phone, &pc, 100);
        let names: Vec<&str> = merged.accounts.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, ["Checking", "House", "Savings", "cash"]);
        assert_eq!(merge_data(&pc, &phone, 100).accounts, merged.accounts);

        // Deleted on one device while the other one adds an entry to it: the entry goes to Checking.
        let mut phone = merged.clone();
        delete_account(&mut phone, "cash", 110).unwrap();
        let mut pc = merged.clone();
        pc.entries
            .push(entry("taxi", "cash", EntryKind::Expense, 500, "2027-01-10"));
        let merged = merge_data(&phone, &pc, 120);
        assert!(!merged.accounts.iter().any(|a| a.id == "cash"));
        let taxi = merged.entries.iter().find(|e| e.id == "taxi").unwrap();
        assert_eq!(taxi.account_id, CHECKING);

        let reset = build_reset_data(&merged, 200);
        assert_eq!(merge_data(&merged, &reset, 210).accounts.len(), 2);
        let imported = build_import_data(&reset, budget(true), 300);
        assert_eq!(merge_data(&reset, &imported, 310).accounts.len(), 3);
    }

    #[test]
    fn accounts_in_use_are_kept() {
        let mut data = budget(true);
        assert!(delete_account(&mut data, "joint", 10).is_err());
        assert!(delete_account(&mut data, CHECKING, 10).is_err());
        data.settings.main_account_id = "joint".into();
        let mut archived = account("joint", true);
        archived.archived = true;
        assert!(upsert_account(&mut data, archived.clone(), 10).is_err());
        data.settings.main_account_id = CHECKING.into();
        upsert_account(&mut data, archived, 10).unwrap();
        // It still counts, so past balances don't change.
        assert_eq!(january(&data).safe_to_spend_minor, 141_000);

        let mut blank = account("new", true);
        blank.name = "  ".into();
        assert!(upsert_account(&mut data, blank, 11).is_err());
        upsert_account(&mut data, account("new", true), 12).unwrap();
        reorder_accounts(
            &mut data,
            &["new".into(), CHECKING.into(), "joint".into()],
            13,
        );
        assert_eq!(data.accounts[0].id, "new");
        delete_account(&mut data, "new", 14).unwrap();
        assert_eq!(data.accounts.len(), 3);
    }

    #[test]
    fn the_overdraft_limit_in_settings_is_checkings() {
        let mut data = budget(true);
        let mut checking = data.accounts[0].clone();
        checking.overdraft_minor = 30_000;
        upsert_account(&mut data, checking, 10).unwrap();
        assert_eq!(data.settings.allowed_overdraft_minor, 30_000);
        assert_eq!(january(&data).overdraft_limit_minor, 35_000);
    }

    fn transfer(id: &str, from: &str, to: &str, amount_minor: i64, date: &str) -> Entry {
        Entry {
            schedule: EntrySchedule::OneTime,
            transfer_account_id: to.into(),
            ..entry(id, from, EntryKind::TransferOut, amount_minor, date)
        }
    }

    fn savings(id: &str, included: bool) -> Account {
        Account {
            kind: AccountKind::Savings,
            ..account(id, included)
        }
    }

    fn end_of(data: &KagenData, account_id: &str) -> i64 {
        let summary = january(data);
        let view = summary.accounts.iter().find(|a| a.account_id == account_id);
        view.unwrap().ending_balance_minor
    }

    #[test]
    fn transfers_only_move_money() {
        let mut data = budget(true);
        data.entries
            .push(transfer("top up", CHECKING, "joint", 40_000, "2027-01-10"));
        let summary = january(&data);
        assert_eq!(end_of(&data, CHECKING), 81_000);
        assert_eq!(end_of(&data, "joint"), 60_000);
        // Between two included accounts, nothing changes in total.
        assert_eq!(summary.safe_to_spend_minor, 141_000);
        assert_eq!(summary.total_planned_expenses_minor, 70_000);
        assert_eq!(summary.total_savings_deposits_minor, 0);
        assert_eq!(summary.categories.len(), 1);

        // To one that isn't, it leaves Safe to Spend, but is still no expense.
        let mut data = budget(false);
        data.entries
            .push(transfer("top up", CHECKING, "joint", 40_000, "2027-01-10"));
        let summary = january(&data);
        assert_eq!(summary.safe_to_spend_minor, 81_000);
        assert_eq!(summary.total_savings_deposits_minor, 40_000);
        assert_eq!(summary.total_planned_expenses_minor, 60_000);
        let insights = compute_insights(&data, TODAY, 1).unwrap();
        assert_eq!(insights.points[0].expense_minor, 70_000);
    }

    #[test]
    fn several_savings_accounts_each_have_their_history() {
        let mut data = budget(false);
        data.accounts.push(savings("trip", false));
        data.entries
            .push(transfer("a", CHECKING, FIRST_SAVINGS, 9_000, "2026-12-10"));
        data.entries
            .push(transfer("b", CHECKING, "trip", 5_000, "2027-01-10"));
        data.entries
            .push(transfer("c", FIRST_SAVINGS, "trip", 2_000, "2027-01-12"));
        data.entries.push(entry(
            "interest",
            "trip",
            EntryKind::Income,
            100,
            "2027-01-15",
        ));
        let of = |id: &str| compute_savings(&data, id, TODAY).unwrap();
        assert_eq!(of(FIRST_SAVINGS).as_of_today_minor, 7_000);
        assert_eq!(of("trip").as_of_today_minor, 7_100);
        assert_eq!(of("trip").history.len(), 3);
        assert_eq!(
            (
                of(FIRST_SAVINGS).history.len(),
                of("trip").total_withdrawals_minor
            ),
            (2, 0)
        );
        let summary = january(&data);
        assert_eq!(summary.savings_pool_as_of_period_minor, 14_100);
        assert_eq!(summary.net_savings_minor, 5_100);
        assert_eq!(summary.safe_to_spend_minor, 121_000 - 14_000);
    }

    #[test]
    fn only_the_account_that_dips_warns() {
        let mut data = budget(false);
        data.accounts.push(savings("trip", false));
        data.entries
            .push(transfer("a", CHECKING, FIRST_SAVINGS, 9_000, "2026-12-10"));
        data.entries
            .push(transfer("b", "trip", CHECKING, 5_000, "2027-01-10"));
        assert!(
            !compute_savings(&data, FIRST_SAVINGS, TODAY)
                .unwrap()
                .has_inconsistency
        );
        assert!(
            compute_savings(&data, "trip", TODAY)
                .unwrap()
                .has_inconsistency
        );
        let summary = january(&data);
        assert!(summary.savings_pool_negative);
        let flagged: Vec<&str> = summary
            .entries
            .iter()
            .filter(|e| e.savings_pool_negative)
            .map(|e| e.name.as_str())
            .collect();
        assert_eq!(flagged, ["b"]);
    }

    #[test]
    fn a_savings_account_can_count_in_safe_to_spend() {
        let mut data = budget(false);
        data.accounts
            .iter_mut()
            .find(|a| a.id == FIRST_SAVINGS)
            .unwrap()
            .included = true;
        data.entries
            .push(transfer("a", CHECKING, FIRST_SAVINGS, 9_000, "2026-12-10"));
        data.entries
            .push(transfer("b", CHECKING, FIRST_SAVINGS, 4_000, "2027-01-10"));
        data.savings_adjustments.push(SavingsAdjustment {
            id: "adj".into(),
            account_id: savings_id(),
            date: "2027-01-15".into(),
            mode: SavingsAdjustmentMode::Checkpoint,
            amount_minor: 13_500,
            note: None,
            updated_at: 5,
        });
        let summary = january(&data);
        // Moving money into it changes nothing, and correcting its balance does.
        assert_eq!(summary.starting_balance_minor, 81_000);
        assert_eq!(summary.adjustments_minor, 500);
        assert_eq!(summary.safe_to_spend_minor, 121_500);
        assert_eq!(summary.as_of_today_minor, 121_500);
        assert_eq!(summary.total_savings_deposits_minor, 0);
        let on = |day: &str| {
            let point = summary.balance_curve.iter().find(|p| p.date == day);
            point.unwrap().balance_minor
        };
        assert_eq!(
            (on("2027-01-01"), on("2027-01-10"), on("2027-01-31")),
            (81_000, 121_000, 121_500)
        );
    }

    #[test]
    fn the_savings_pool_becomes_an_account() {
        let mut data = budget(false);
        data.entries
            .push(transfer("in", CHECKING, FIRST_SAVINGS, 9_000, "2026-12-10"));
        data.entries.push(Entry {
            schedule: EntrySchedule::OneTime,
            ..entry("out", CHECKING, EntryKind::TransferIn, 2_000, "2027-01-10")
        });
        let stored = serialize_budget(&data, false).unwrap();
        // What the version before wrote, with its names and without accounts.
        let before = stored
            .replace("transfer_out", "savings_deposit")
            .replace("transfer_in", "savings_withdrawal")
            .replace("\"schemaVersion\":\"7\"", "\"schemaVersion\":\"6\"");
        assert_ne!(before, stored);
        assert!(!before.contains("transferAccountId"));
        let read = parse_budget(&before).unwrap();
        assert_eq!(read.entries, data.entries);
        assert_eq!(
            compute_savings(&read, FIRST_SAVINGS, TODAY)
                .unwrap()
                .as_of_today_minor,
            7_000
        );
    }

    #[test]
    fn what_a_deleted_savings_account_had_goes_to_the_first_one() {
        let mut data = budget(false);
        data.accounts.push(savings("trip", false));
        data.entries
            .push(transfer("b", CHECKING, "trip", 5_000, "2027-01-10"));
        assert!(delete_account(&mut data, "trip", 10).is_err());
        data.accounts.retain(|a| a.id != "trip");
        repair_accounts(&mut data);
        assert_eq!(
            compute_savings(&data, FIRST_SAVINGS, TODAY)
                .unwrap()
                .as_of_today_minor,
            5_000
        );
    }
}
