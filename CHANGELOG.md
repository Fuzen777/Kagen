# Changelog

## 0.3.0 - 2026-12-27

### Features

- **Android Releases & In-App Update Checks** - Kagen now publishes signed ARM64 Android APKs on GitHub Releases and checks for updates on Android, showing a gold-dotted **Download** icon in the header, live status and **Check Now** inside **Settings → About**, and a bottom sheet with release notes and a **Download APK** button. <!-- icon: smartphone -->
- **What's New on Android** - **Settings → About** on Android now includes **What's New** and the **Show What's New After Updating** toggle so you can read release notes right inside the mobile app after updating. <!-- icon: sparkles -->
- **Touch-Drag Chart Scrubbing** - Drag horizontally across the **Overview** balance curve, **Savings** growth curve, or **Insights** chart to inspect points smoothly; the indicator line and values follow your finger while the tooltip stays clear in the opposite corner and remains pinned until you tap outside the chart. <!-- icon: trending-up -->
- **Savings Deposit & Withdraw Defaults** - Checking **Transfer into Savings Pool** in **Add Entry**, **Edit Entry**, or **Template Editor** now switches the type toggle to **Deposit** / **Withdraw**, and opening **Add Entry** from **Savings** pre-checks it using your synced **Default New Entry on Savings Tab** setting. <!-- icon: database -->

### Improved

- **Mobile Top Header & Bottom Navigation** - Moved the mobile **+** (**Add Entry**) button into the top header so the bottom bar gives all four views equal room, and restored clean stacked navigation on phones with top tabs on landscape and tablet screens. <!-- icon: layout-grid -->
- **Android Theme-Matched System Bars** - Android's status bar and navigation bar now switch automatically between dark and light styles to match your active **Appearance** theme. <!-- icon: palette -->
- **Android Landscape View** - Rotating to landscape on Android now auto-hides the system navigation bar (swipe from the edge to reveal it), starts the sidebar collapsed, and keeps every sidebar item scrollable within safe screen edges. <!-- icon: layout-grid -->

### Fixed

- **Android App Icon** - Replaced the legacy chart icon on Android with Kagen's gold balance-scale icon on a dark adaptive background. <!-- icon: smartphone -->

## 0.2.0 - 2026-12-27

### Features

- **Keep Data Beside App** - **Settings → About** now includes a **Keep Data Beside App** switcher on Windows with an **Open Folder** shortcut so you can move your budget data between Windows AppData and a local folder beside the app with a clean restart. <!-- icon: folder -->

### Improved

- **About Card & Update Recovery** - **Settings → About** now shows your version, install type, and update status inline beside **What's New** and **Check Now**, checks for updates faster, and offers **Switch to Portable** or **Repair Install** if Windows loses track of an installed copy. <!-- icon: refresh-cw -->
- **Automatic De-Elevation on Windows** - Launching Kagen from an administrator shell or process now restarts at standard user permissions automatically so file permissions, drag-and-drop, and updates behave normally. <!-- icon: shield -->

### Fixed

- **Grouped Category Order** - Entries grouped by category now follow your custom category sort order from Settings instead of sorting alphabetically. <!-- icon: list-ordered -->

## 0.1.0 - 2026-12-26

First public release of Kagen: a paycheck-to-paycheck budgeting app for everyday month-to-month living on Windows and Android.

### Features

- **Paycheck Periods & Safe to Spend** - Track each budget cycle from your paycheck day to the day before the next month's paycheck, leading with **Safe to Spend** (factoring in upcoming bills and savings transfers) alongside **As of Today**, an interactive balance curve, and direct starting balance check-ins or manual overrides. <!-- icon: trending-up -->
- **Unified Entries, Edit Forward & Smart Input** - Add one-time, recurring, and fixed-instalment expenses or income with optional subtitles, per-period overrides or skips, **Edit Forward** history splitting, smart title and variant suggestions with auto-category, right-click entry actions, and amount fields supporting inline math expressions and hover/caret stepping. <!-- icon: list-ordered -->
- **Savings Pool, Transfers & Adjustments** - Route transfers into or out of a dedicated cumulative **Savings** pool without distorting your checking totals, Category Breakdown, or **Insights**, complete with a multi-period growth curve, dated balance checkpoints or delta adjustments, and clear negative-pool warnings. <!-- icon: database -->
- **Subscription Cancel Reminders** - Schedule cancel reminders on recurring entries (anchored days before an upcoming renewal or on a custom date) with quick actions on **Overview**, a **Radar** reminders view, and background OS notifications on Windows and Android even while Kagen is closed. <!-- icon: bell -->
- **Templates & Custom Categories** - Save reusable templates (including partial templates with optional blank fields) in a dedicated **Templates** tab, and organize categories with drag-and-drop reordering, inline renaming, visual icons, custom colors, and safe deletion that reassigns items to **Other**. <!-- icon: layout-grid -->
- **Insights, Formatting & Themes** - Review 12-period income-versus-expense trends in **Insights**, customize currency symbol placement, number separators, and **Whole Units Only** display in **Settings**, and switch between **Auto**, **Dark**, and **Light** themes inside a split title bar and collapsible sidebar. <!-- icon: palette -->
- **Google Drive Sync & Local Backups** - Keep your budget stored atomically on disk and synced across devices through private Google Drive app data with persistent sync-status indicators, plus one-click JSON backup export and import. <!-- icon: folder-sync -->
- **In-App Updates & What's New** - Check for, download, and install signed Windows installer or portable updates from **Settings → About** with four automatic update modes and an in-app **What's New** changelog dialog. <!-- icon: download -->
