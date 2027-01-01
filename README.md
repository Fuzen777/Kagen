# Kagen (加減)

*Most budgeting apps assume your month starts on the 1st and you have a portfolio to rebalance.*
*I just want to know if I can afford groceries before payday.*

My very first app was a small Electron budget tracker I called Budget App. It got the job done, though it didn’t age well. Kagen (加減 : adding, subtracting and keeping balance) is a full rebuild from scratch for living month to month on a regular paycheck, without bank connections, investment dashboards or bloated spreadsheets.

The whole app revolves around paycheck periods instead of calendar months. Say your rent goes up mid-year, or your water bill spikes for one month : most trackers either overwrite every past month with the new figure or make you delete the rule and start over. Kagen splits changes forward so past periods keep what you actually paid, while one-off tweaks stay contained to that single period.

Open **Overview**, set your paycheck day and starting balance, and explore from there. [FEATURES.md](FEATURES.md) lists everything in detail if you want the full tour.

*Kagen is still in early development with no public release yet. So far I’ve only tested it myself on Windows 11 and Android, with no outside user reports.*

## Paycheck Periods

Pick the day of the month your paycheck lands (1 to 28) and Kagen splits your year into periods around it. Past periods with entries freeze their boundaries, so changing your payday later won’t scramble old months. If a single paycheck arrives a couple of days early or late, you can nudge that one period’s start date on its own.

At the start of a new period, a banner suggests your starting balance from where the previous period ended. Confirm it, adjust it to match your real bank balance, or dismiss it ; adjusting it never rewrites earlier periods.

## Tracking What Comes In and Goes Out

Everything goes through **Add Entry**, split by **Expense** or **Income** and by schedule :

- **One-Time** - Regular purchases and occasional income logged on a single date.
- **Recurring** - Monthly bills, salaries or multi-month renewals (every 2, 3 or 12 months), with an optional end date.
- **Instalment** - Fixed-length monthly payments (like a 4-month split on an appliance) that track which payment you’re on (`3/4`) and stop on their own.

When you edit a recurring entry or an instalment, you pick how far the change reaches :

- **From This Period Onward** - Ends the old version the day before the current period and links a new version under the same series ID. Past periods keep their old amounts, instalments keep their continuous numbering, and **Rule History** inside **Edit Entry** shows every version in order.
- **This Period Only** - Overrides the amount, date or details for one period, or skips it altogether without touching the schedule before or after.
- **All Periods (Details Only)** - Fixes a name or category typo across the whole series without changing any amounts.

Right-clicking any entry row opens a quick menu to skip the period, override just this month, edit forward or delete. In any amount field, scrolling the mouse wheel (even while just hovered) or pressing **Up**/**Down** steps units or decimals depending on where your cursor sits ; hold **Shift** for ×10 or **Ctrl** for ×100.

## Views

- **Overview** - Leads with **Safe to Spend** (what is left after every planned bill in the period) alongside **As of Today** and a daily balance curve color-coded against your allowed overdraft. Below it sit **Category Breakdown** (with period-over-period deltas) and **Radar**, switching between **Upcoming**, multi-month **Renewals** and ending **Instalments**.
- **Entries** - Full period ledger with search, type and category filters, sorting and optional grouping by category.
- **Insights** - Up to 12 paycheck periods of income vs expenses with averages, totals and filters to ignore empty or partial periods.
- **Settings** - Paycheck start day, currency, allowed overdraft, custom categories (with monochrome icons), reusable entry templates, Google Drive sync and JSON export/import.

## Sync and Backups

Your data lives locally in `kagen-data.json`. Signing in with Google turns on two-way background sync through Google Drive’s hidden `appDataFolder`. Windows and Android stay in sync without touching your regular Drive folders. Manual JSON export and import sit in **Settings**, with a local safety backup taken before any import or reset.

## Technical

### Platforms and Status

- **Windows 11** - Tested and daily-driven, published on GitHub Releases as a signed installer and portable ZIP with in-app updates. Windows 10 should work, though I haven’t tested it.
- **Android** - Published on GitHub Releases as a signed ARM64 APK (`Kagen-<version>-arm64.apk`) with Google OAuth deep-link sign-in, Drive sync, native cancel reminders, in-app update checking, and **What's New**.
- **Linux** - Supported by Tauri 2, untested so far.
- **Browser / iOS** - Not built yet. The core Rust crate (`kagen-core`) has no OS dependencies so a WebAssembly build is possible later ; iOS isn’t planned.

### Known Limitations

- Android updates download through your system browser and prompt Android's installer rather than self-installing inside the app.
- Google Drive sync requires your own Google Cloud Desktop OAuth credentials when building from source.

### Building

Requires [Rust](https://rustup.rs/), [Node.js](https://nodejs.org/), and for Android builds the Android SDK, NDK and JDK.

1. Copy `kagen/src-tauri/.env.oauth.example` to `kagen/src-tauri/.env.oauth` and fill in your Google Cloud Desktop OAuth Client ID and Secret (`.env.oauth` is gitignored).
2. Run inside `kagen/` :

```bash
npm install
npm run tauri dev -- --config src-tauri/tauri.dev.conf.json
```

Useful scripts from the repo root :

- `Scripts\Check.cmd` – run Rust formatting, Clippy, workspace tests, TypeScript, ESLint and Vitest checks
- `Scripts\Kagen - Build-Portable.cmd` – build and update the portable Windows app at `D:\Apps\Fuzen\Kagen\Kagen.exe`
- `Scripts\Kagen Dev - Build-Portable.cmd` – build **Kagen Dev**, a separate Windows app with its own name, icon, data and Drive file, and open it
- `Scripts\Kagen Dev - Build-Installer.cmd` – build and pack the setup program of **Kagen Dev**
- `Scripts\Kagen Dev - Copy-Real-Data.cmd` – copy the daily app's budget into **Kagen Dev**, without the Google sign-in
- `Scripts\Build-Android.cmd` – build, align, sign and verify the ARM64 Android release APK (pass `-Install` to install over USB)
- `Scripts\Dev-Android.cmd` – build **Kagen Dev** and install it over USB as a separate app with its own data and Drive file (pass `-Live` for live reload)

Useful checks inside `kagen/` :

- `cargo test --workspace` – run `kagen-core` unit tests
- `npm run check` – run TypeScript, ESLint and Vitest checks
- `npx tauri android build --apk --debug --target aarch64` – build the Android ARM64 debug APK

## License

Kagen is licensed under [MIT](LICENSE).
