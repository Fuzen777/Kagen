# Kagen

A paycheck-to-paycheck budgeting app for everyday month-to-month living, built with **Tauri 2**, a pure OS-free Rust core (`kagen-core`), and React 19 + TypeScript + Tailwind CSS v4 + `@fuzen/ui`.

## Structure

- `kagen/core/` (`kagen-core`) — pure, OS-free Rust domain logic (WASM-ready): exact minor-unit money math, clamped local `YYYY-MM-DD` date math, schema v1, period engine, occurrences, per-period overrides & skips, **Edit Forward** splitting, balance curve with interpolated zero-crossings, category deltas, Radar, Insights, accounts and transfers, and two-way merge engine.
- `kagen/src-tauri/` — Tauri 2 shell for Windows and Android: atomic local `kagen-budget.json` storage, two-way Google Drive `appDataFolder` sync (`kagen-budget.json`, isolated from legacy `Budget App`), OAuth (desktop loopback + Android deep-link + silent refresh via `rustls-tls`), import/export, and desktop-only `tauri-plugin-fuzen-title-bar` + `tauri-plugin-fuzen-backdrop` + `tauri-plugin-fuzen-updater` (pinned to `Fuzen-Kit` tags).
- `kagen/src/` — React 19 + TypeScript + Tailwind v4 UI consuming `@fuzen/ui` and `lucide-react` through `src/adapter.ts`.

## Key Architectural Rules

1. **Money math uses integer minor units (`i64`)** inside `kagen-core` — never floating point for totals or balances. One minor unit is a **thousandth**, whatever the currency (12.50 € is `12_500`). How many decimals show comes from `currency_decimals` in `money.rs`, repeated in `moneyUnits.ts`.
2. **Dates are local `YYYY-MM-DD` strings** with clamped month-end arithmetic (`Jan 31 + 1m → Feb 28/29`).
3. **History stays immutable by default**: recurring edits prompt **This Period Only** (override, which belongs to the payment due on that day and not to its period, so moving periods never loses it), **From This Period Onward** (Edit Forward: ends old rule the day before the period and inserts a linked successor rule sharing `series_id`), or **All Periods (Details Only)**.
4. **Drive isolation**: Kagen writes only `kagen-budget.json` in `appDataFolder` and never touches legacy `budget-data.json`. `kagen-data.json`, from Kagen 0.4 and older, is only read, to start the new file from, and never changed or deleted. **Kagen Dev** uses `kagen-dev-budget.json` and `kagen-dev-data.json` instead, so a dev build never touches the real budget.
5. **Raise `SCHEMA_VERSION` whenever what is stored changes**, even by one optional field. An app that knows a lower number refuses the budget instead of saving it without what it doesn't know. All reading and writing goes through `storage.rs`, which also converts older budgets.
6. **Kagen Dev is a separate app** (`com.fuzen.kagen.dev`), on Windows and Android. Every debug build is Dev, and so is an optimized one compiled with `FUZEN_CHANNEL=dev`. Ask `IS_DEV_BUILD`, never `debug_assertions`, before touching data, Drive, the scheduled reminder check or updates. All Dev copies on a PC share `%APPDATA%\com.fuzen.kagen.dev`, and Dev never updates itself or starts on its own.
7. **No native `title=` attributes** (ESLint enforced); always use `data-tooltip` with the `@fuzen/ui` tooltip host.

## Commands (inside `kagen/`)

```bash
cargo test --workspace
npm run check
npm run build
npm run tauri dev -- --config src-tauri/tauri.dev.conf.json
npx tauri android build --apk --debug --target aarch64
```

## Versioning and Releases

- Hybrid dev/release workflow via `.release.json` and the shared `/release` skill (`publish: "github-workflow"` via `.github/workflows/release.yml`, publishing signed dual-target `windows-x86_64` setup program (Fuzen-Kit's `fuzen-installer`, described by `installer.json` and packed by `Scripts\Build-Installer.ps1`) + `windows-x86_64-portable` ZIP with one combined `latest.json`).
- Normal dev commits bump the patch version in `kagen/package.json`, `kagen/package-lock.json`, `kagen/Cargo.toml`, and `kagen/Cargo.lock` without editing `CHANGELOG.md` or tagging.
- `Scripts\Check.cmd` runs `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `npm run check`, and prunes old builds of our own crates (`Prune-Build.ps1`, copied from Tsundoku's, which knows both of Cargo's build layouts; the daily Cap Build Folders task runs it too).
- `Scripts\Kagen - Build-Portable.cmd` builds the release Windows app and updates/launches `D:\Apps\Fuzen\Kagen\Kagen.exe` via `..\Publish-Portable.ps1`.
- `Scripts\Kagen Dev - Build-Portable.cmd` builds the optimized Dev version into `D:\Dev\Apps\Kagen Dev\` and opens it, leaving the daily app alone. `Scripts\Kagen Dev - Build-Installer.cmd` packs it into its own setup program, and `Scripts\Kagen Dev - Copy-Real-Data.cmd` copies the daily budget (never the sign-in) into it.
- `Scripts\Dev.cmd` runs Kagen Dev with live reload. After changing the app icon, redraw Dev's with Fuzen-Kit's `scripts/dev-icon.mjs` (see its README) into `kagen/src-tauri/icons/dev/` and `kagen/public/icon-dev.svg`.
- `Scripts\Build-Android.cmd` builds, zipaligns, signs, and verifies the ARM64 Android release APK into `D:\Apps\Fuzen\Kagen\` using `%USERPROFILE%\.android\kagen-release.jks` and `%USERPROFILE%\.android\kagen-release.env` (kept strictly outside git; pass `-Install` to install via `adb`).
- `Scripts\Dev-Android.cmd` builds **Kagen Dev** (`com.fuzen.kagen.dev`, debug) and installs it over USB beside the daily app, which it never touches. `-Live` runs it with live reload through the USB cable; `-Device <serial>` picks a phone.

@AGENTS.md

<!-- koma:start -->
## Issue Tracking (Koma)

- Prefer the `koma` MCP server when connected (`koma_prime` and `koma_ready_tasks`), and fall back to the CLI (`koma prime` or `koma ready --json`) otherwise.
- Log implementation notes as agent comments (`koma_update_task` with `comment`, or `koma_add_comment` with `author_type: "agent"`) instead of overwriting descriptions.
- Structure agent comments for quick scanning: lead with a plain-English `> [!abstract] TL;DR` callout (1–2 sentences, no file paths or code symbols), follow with short plain-English bullets, tuck file paths, symbols and commands inside a collapsed `> [!note]- Technical Details` callout, and end with a single-line status strip (`> [!tip] **Now:** ...` for ready/done, `> [!info] **Now:** ...` for review, `> [!warning] **Now:** ...` for blocked/partial). Preserve `**Pass**` and `**Deferred**` first-line headings when applicable.
- Sign comments and check runs with your model name, not your harness name (`Gemini`, not `Antigravity`). Include the version only if your system prompt or environment states it (`Claude Opus 5.6`); otherwise use the family name alone (`Claude`). Never guess a version.
- Record your reasoning effort with each comment (`comment_reasoning_effort` on `koma_update_task`, `reasoning_effort` on `koma_add_comment`) only when your environment or system prompt states it. In Claude Code, run `echo $CLAUDE_EFFORT` in the Bash tool (the `koma` CLI reads it by itself there). Leave it out when unknown; never guess.
- Move verified work into `review` unless `AGENTS.md` asks to move directly to `done`.
- Change tasks, comments, checks, and releases only through Koma (MCP or CLI); `koma.db` is the sole source of truth (never create or edit legacy `.tasks/` files).
- Before committing, check all staged files (code, docs, and attachments) for secrets and identifying information (local user paths such as `C:\Users\<name>\...`, emails, real names, private URLs) and replace with repo-relative paths or placeholders.
- **Track all work in Koma**, including work outside /koma-grill and /koma-work. Before you change any files, search for an existing task and use it. If there is none and the work is clear enough to start, create the task without asking. If it isn't clear enough, create it in Triage with what is known, then ask only for what's missing. Creating a task is not approval to write code. Questions and read-only lookups don't need a task.
- **Choose where to ask grill questions.** Once /koma-grill or /koma-cycle has ordered its queue, count the questions for the whole queue. If there are 1 to 3 and each is quick to answer, ask them in chat as cards. Otherwise, read the koma-grill-page skill and put them all on one Fuzen-Lab page. If I ask for the page or the chat, that always wins.
- **Check the title of every task you grill.** If an agent couldn't tell what the task is about from the title alone, rewrite it. Name the feature and the change or problem, in one short line. If the old title held details the new one drops, keep them in the description. Report each rename as "old title → new title".
- After a koma-work session, build and open the app's **Dev version** (`Publish-Portable.ps1 -Dev`, or the app's own `<App> Dev - Build-Portable.cmd`). The daily app is only rebuilt when I ask for it, or on a release. An app with no Dev version yet still gets Build-Portable.
<!-- koma:end -->
