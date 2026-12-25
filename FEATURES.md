# Kagen Features

## Core Budgeting

- **Paycheck Periods**: Default start day with stored period history so changing your payday later never corrupts past periods, plus optional per-period start-date nudges.
- **Starting Balance Check-In**: Defaults to the prior period's ending balance with a confirm/adjust banner at the start of a new period without rewriting past periods.
- **Safe to Spend & As of Today**: Leads with Safe to Spend (full period including upcoming fixed bills) and shows As of Today secondary, color-coded against your allowed overdraft limit.
- **Unified Entries**: `Expense` and `Income` across `One-Time`, `Recurring` (every N months, optional end date), and `Instalment` (fixed number of monthly payments).
- **Per-Period Overrides & Skips**: Skip/pause or tweak a single period's amount, date, name, or category without changing past or future periods.
- **Edit Forward**: Update a recurring entry from the selected period onward (ideal for rent, water, gas, or subscriptions whose prices change over time) while preserving exact historical amounts.
- **Templates**: Reusable entry presets selectable inside Quick-Add and managed from Settings.
- **Custom Categories**: Add, edit, reorder, and archive categories using a curated monochrome Lucide icon picker.

## Views & Insights

- **Overview**: Check-in banner, Safe to Spend hero with interactive SVG balance curve (interpolated zero-crossings), Category Breakdown (`%` share + delta vs prior period), and Radar segmented card (`Upcoming` / `Renewals` / `Instalments`).
- **Entries**: Search, filter chips (`All`, `Expenses`, `Income`, `Recurring`, plus category filter), sorting (`Date`, `Amount`, `Name`), optional Group by Category toggle, and override/skipped badges.
- **Insights**: 12-period Income-vs-Expense dual-line SVG chart with hover tooltip, period averages, and filter toggles.

## Sync & Data Safety

- **Local-First Atomic Storage**: Writes `kagen-data.json` safely via temp file + rename.
- **Google Drive Sync**: Two-way background merge via Google Drive `appDataFolder` (`kagen-data.json`, isolated from legacy `Budget App`), supporting Windows loopback OAuth and Android deep-link OAuth with silent token refresh.
- **Manual Backup**: JSON export and validated import (with automatic pre-import backup snapshot) plus Reset Data confirmation.
