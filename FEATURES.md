# Kagen Features

## Core Budgeting

- **Paycheck Periods**: Periods span `N → next month (N − 1)` (e.g., Dec 5 – Jan 4). In **Settings**, apply a `Default Paycheck Start Day` with three scope modes (**Current & Future**, **All Periods**, or **Next Period Onward**), including repairing already-stuck bounds. **Adjust Start…** supports **Shift Full Period** (`N → next month N − 1`) and **One-Off Start Only** (keeps the existing end date for early/late paychecks).
- **Starting Balance Check-In & Manual Adjustment**: Defaults to the prior period's ending balance with a confirm/adjust banner at the start of a new period. Click **Start** on any period (past, current, or future) to set a manual starting balance or **Reset to Auto**. When an override differs from the carried-over balance, **Entries** logs a clickable **Balance Adjustment** event row (excluded from income/expense totals and Insights) and the Overview balance curve renders a dashed amber gap and pre-first-entry segment explaining the untracked jump.
- **Safe to Spend & As of Today**: Leads with Safe to Spend (full period including upcoming fixed bills) and shows As of Today secondary, color-coded against your allowed overdraft limit.
- **Unified Entries**: `Expense` and `Income` across `One-Time`, `Recurring` (every N months, optional end date), and `Instalment` (fixed number of monthly payments). Existing one-time entries can be converted in place into recurring or instalment schedules (or switched between Expense and Income) directly from Edit Entry, and opening **Add Entry** automatically focuses the name field.
- **Per-Period Overrides & Skips**: Skip/pause or tweak a single period's amount, date, name, or category without changing past or future periods.
- **Edit Forward & Rule History**: Update a recurring or instalment entry from the selected period onward while preserving exact historical amounts. Linked versions share a short prefix (`<base>-1`, `<base>-2`, …), keep instalment numbering continuous (e.g. `3/4`, `4/4`), and appear in a collapsible **Rule History** accordion inside Edit Entry with single-version or entire-series deletion.
- **Hover- & Caret-Aware Amount Input**: Every money field supports `ArrowUp`/`ArrowDown` stepping (Unit `±1` / Decimal `±0.01`, `Shift ×10`, `Ctrl ×100`), mouse-wheel stepping both when focused and when hovered, and inline arithmetic expressions (`+`, `-`, `*`, `/`, `( )`, `×`, `÷`) with a live result preview that evaluates on blur, `=`, or save. Accepts `.` and `,` separators while keeping the cursor in the same zone, and blank or whole-number inputs step strictly on whole units without appending `.00`. In **Add Entry** and one-time **Edit Entry**, typing a leading `+` switches an expense to Income and selects the Income category (and a leading `-` switches back to Expense, restoring your prior category).
- **Whole Units Only Toggle**: Optional synced **Settings** toggle that hides decimals across all views (rounded to the nearest whole unit, with hover tooltips showing exact cents) and keeps amount inputs on whole numbers while keeping stored cents and math exact underneath.
- **Custom Right-Click Entry Menus**: Replaces the default browser right-click menu (while preserving Cut/Copy/Paste in text inputs) with shared `@fuzen/ui` entry menus across **Entries** and **Overview › Radar** (*Skip/Unskip This Period*, *Edit This Period Only…*, *Edit From This Period Onward…*, *Reset Period Override*, and *Delete*).
- **Templates**: Reusable entry presets selectable inside Quick-Add and managed from Settings, with optional custom default instalment counts and repeat intervals.
- **Custom Categories**: Add, inline-rename, drag-and-drop reorder (mouse, touch, and keyboard), and archive categories using a searchable visual icon picker (`48` curated Lucide icons via shared `@fuzen/ui`) and a shared `@fuzen/ui` color picker (curated defaults for built-in categories, custom hex/RGB/HSL, and **No Color** monochrome option). Colors apply to category icons and Overview breakdown bars while keeping row labels and amounts neutral.
- **Light, Dark & Auto Themes**: Device-local **Appearance** selector (`Auto` default, `Dark`, or `Light`) in Settings following OS preference live via `light-dark()` tokens with zero startup flash and dynamic Windows title bar border syncing.

## Views & Insights

- **Overview**: Check-in banner, Safe to Spend hero with interactive SVG balance curve (interpolated zero-crossings), Category Breakdown (`%` share + delta vs prior period), and Radar segmented card (`Upcoming` / `Renewals` / `Instalments`).
- **Entries**: Search, filter chips (`All`, `Expenses`, `Income`, `Recurring`, plus category filter), sorting (`Date`, `Amount`, `Name`), optional Group by Category toggle, and override/skipped badges.
- **Insights**: 12-period Income-vs-Expense dual-line SVG chart with hover tooltip, period averages, and filter toggles.

## Sync & Data Safety

- **Local-First Atomic Storage**: Writes `kagen-data.json` safely via temp file + rename.
- **Google Drive Sync**: Two-way background merge via Google Drive `appDataFolder` (`kagen-data.json`, isolated from legacy `Budget App`), supporting Windows loopback OAuth and Android deep-link OAuth with silent token refresh. Clicking **Connect Drive** starts sign-in immediately without detouring through Settings.
- **Manual Backup**: JSON export and validated import (with automatic pre-import backup snapshot) plus Reset Data confirmation.
