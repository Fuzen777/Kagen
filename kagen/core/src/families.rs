//! Families group categories under one color. A category without one uses its icon's, which only the interface knows
//! (`iconDefaults.ts`), so deleting a family only has to move the categories that name it.

use crate::merge::record_tombstone;
use crate::model::{CategoryFamily, KagenData, TombstoneEntity};
use std::collections::HashSet;

/// Where categories go when their family is deleted. It always exists.
pub const UNSORTED: &str = "unsorted";

pub fn default_families(updated_at: u64) -> Vec<CategoryFamily> {
    [
        ("money_in", "Money In", "#1da65a"),
        ("essentials", "Essentials", "#3b82f6"),
        ("lifestyle", "Lifestyle", "#a855f7"),
        (UNSORTED, "Unsorted", "#7a7a7a"),
    ]
    .into_iter()
    .zip(0..)
    .map(|((id, name, color), sort_order)| CategoryFamily {
        id: id.to_owned(),
        name: name.to_owned(),
        color: color.to_owned(),
        sort_order,
        updated_at,
    })
    .collect()
}

/// Adds `family`, or replaces the one with its ID. Unsorted stays last.
pub fn upsert_family(
    data: &mut KagenData,
    mut family: CategoryFamily,
    now_ms: u64,
) -> Result<(), String> {
    family.name = family.name.trim().to_owned();
    if family.name.is_empty() {
        return Err("A family needs a name.".to_owned());
    }
    family.updated_at = now_ms;
    if let Some(existing) = data.families.iter_mut().find(|f| f.id == family.id) {
        *existing = family;
    } else {
        family.sort_order = data
            .families
            .iter()
            .map(|f| f.sort_order + 1)
            .max()
            .unwrap_or(0);
        data.families.push(family);
    }
    sort_families(&mut data.families);
    Ok(())
}

/// Deletes a family and moves the categories that name it to Unsorted.
pub fn delete_family(data: &mut KagenData, family_id: &str, now_ms: u64) -> Result<(), String> {
    if family_id == UNSORTED {
        return Err("Unsorted can't be deleted: it holds what has no other family.".to_owned());
    }
    let before = data.families.len();
    data.families.retain(|family| family.id != family_id);
    if data.families.len() == before {
        return Err("This family no longer exists.".to_owned());
    }
    for category in &mut data.categories {
        if category.family_id.as_deref() == Some(family_id) {
            category.family_id = Some(UNSORTED.to_owned());
            category.updated_at = now_ms;
        }
    }
    record_tombstone(data, TombstoneEntity::Family, family_id.to_owned(), now_ms);
    Ok(())
}

/// Brings back the first families, and every category's own default. Entries and categories' own colors stay.
pub fn reset_families(data: &mut KagenData, now_ms: u64) {
    let fresh = default_families(now_ms);
    let kept: HashSet<&str> = fresh.iter().map(|family| family.id.as_str()).collect();
    let removed: Vec<String> = data
        .families
        .iter()
        .filter(|family| !kept.contains(family.id.as_str()))
        .map(|family| family.id.clone())
        .collect();
    for id in removed {
        record_tombstone(data, TombstoneEntity::Family, id, now_ms);
    }
    data.families = fresh;
    for category in &mut data.categories {
        if category.family_id.take().is_some() {
            category.updated_at = now_ms;
        }
    }
}

pub fn sort_families(families: &mut [CategoryFamily]) {
    families.sort_by(|a, b| {
        (a.id == UNSORTED, a.sort_order, &a.id).cmp(&(b.id == UNSORTED, b.sort_order, &b.id))
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::merge::{build_import_data, build_reset_data, merge_data};

    fn ids(data: &KagenData) -> Vec<&str> {
        data.families.iter().map(|f| f.id.as_str()).collect()
    }

    fn family(id: &str, name: &str) -> CategoryFamily {
        CategoryFamily {
            id: id.into(),
            name: name.into(),
            color: "#e04f4f".into(),
            sort_order: 0,
            updated_at: 0,
        }
    }

    fn set_family(data: &mut KagenData, category: &str, family: Option<&str>, ts: u64) {
        let category = data.categories.iter_mut().find(|c| c.id == category);
        let category = category.unwrap();
        category.family_id = family.map(str::to_owned);
        category.updated_at = ts;
    }

    fn family_of<'a>(data: &'a KagenData, category: &str) -> Option<&'a str> {
        let category = data.categories.iter().find(|c| c.id == category).unwrap();
        category.family_id.as_deref()
    }

    #[test]
    fn a_budget_from_before_families_gets_them_and_colors_by_family() {
        let data = crate::storage::parse_budget(r#"{"schemaVersion":"2","entries":[]}"#).unwrap();
        assert_eq!(
            ids(&data),
            ["money_in", "essentials", "lifestyle", UNSORTED]
        );
        assert!(data.settings.colors_by_family);
        assert_eq!(family_of(&data, "savings"), None);
    }

    #[test]
    fn adds_renames_and_deletes_a_family() {
        let mut data = KagenData::empty();
        upsert_family(&mut data, family("pets", "  Pets "), 10).unwrap();
        assert_eq!(
            ids(&data),
            ["money_in", "essentials", "lifestyle", "pets", UNSORTED]
        );
        assert_eq!(data.families[3].name, "Pets");
        assert!(upsert_family(&mut data, family("blank", " "), 11).is_err());

        let mut essentials = data.families[1].clone();
        essentials.name = "Must-Haves".into();
        upsert_family(&mut data, essentials, 12).unwrap();
        assert_eq!(data.families[1].name, "Must-Haves");

        set_family(&mut data, "games", Some("pets"), 13);
        delete_family(&mut data, "pets", 14).unwrap();
        assert_eq!(family_of(&data, "games"), Some(UNSORTED));
        assert_eq!(family_of(&data, "dining"), None);
        assert!(delete_family(&mut data, "pets", 15).is_err());
        assert!(delete_family(&mut data, UNSORTED, 15).is_err());
    }

    #[test]
    fn reset_brings_back_the_first_families_and_leaves_colors_alone() {
        let mut data = KagenData::empty();
        upsert_family(&mut data, family("pets", "Pets"), 10).unwrap();
        delete_family(&mut data, "lifestyle", 11).unwrap();
        set_family(&mut data, "games", Some("pets"), 12);
        data.categories[0].color = Some("#123456".into());
        data.categories[0].updated_at = 13;
        let colors: Vec<_> = data.categories.iter().map(|c| c.color.clone()).collect();

        reset_families(&mut data, 20);
        assert_eq!(data.families, default_families(20));
        assert!(data.categories.iter().all(|c| c.family_id.is_none()));
        let after: Vec<_> = data.categories.iter().map(|c| c.color.clone()).collect();
        assert_eq!(after, colors);

        // The reset reaches a device that still has the other families.
        let mut other = KagenData::empty();
        upsert_family(&mut other, family("pets", "Pets"), 10).unwrap();
        let merged = merge_data(&other, &data, 30);
        assert_eq!(merged.families, default_families(20));
        assert_eq!(merged, merge_data(&data, &other, 30));
    }

    #[test]
    fn changes_sync_between_devices() {
        let mut pc = KagenData::empty();
        delete_family(&mut pc, "lifestyle", 10).unwrap();
        pc.settings.colors_by_family = false;
        pc.settings_timestamps.insert("colorsByFamily".into(), 11);
        let mut phone = KagenData::empty();
        upsert_family(&mut phone, family("pets", "Pets"), 12).unwrap();
        set_family(&mut phone, "games", Some("pets"), 13);

        let merged = merge_data(&pc, &phone, 20);
        assert_eq!(ids(&merged), ["money_in", "essentials", "pets", UNSORTED]);
        assert!(!merged.settings.colors_by_family);
        assert_eq!(family_of(&merged, "games"), Some("pets"));
        assert_eq!(merged, merge_data(&phone, &pc, 20));
    }

    #[test]
    fn resetting_and_importing_a_budget_carry_families_along() {
        let mut data = KagenData::empty();
        upsert_family(&mut data, family("pets", "Pets"), 10).unwrap();
        let fresh = build_reset_data(&data, 20);
        assert_eq!(ids(&fresh).len(), 4);
        assert_eq!(merge_data(&data, &fresh, 30).families, fresh.families);

        let imported = build_import_data(&data, KagenData::empty(), 20);
        assert_eq!(merge_data(&data, &imported, 30).families.len(), 4);
    }
}
