# Kagen

A paycheck-to-paycheck budgeting app for everyday month-to-month living, built with **Tauri 2**, a pure OS-free Rust core (`kagen-core`), and React 19 + TypeScript + Tailwind CSS v4 + `@fuzen/ui`.

## Structure

- `kagen/core/` (`kagen-core`) — pure, OS-free Rust domain logic (WASM-ready): exact minor-unit money math, clamped local `YYYY-MM-DD` date math, schema v1, period engine, occurrences, per-period overrides & skips, **Edit Forward** splitting, balance curve with interpolated zero-crossings, category deltas, Radar, Insights, and two-way merge engine.
- `kagen/src-tauri/` — Tauri 2 shell for Windows and Android: atomic local `kagen-data.json` storage, two-way Google Drive `appDataFolder` sync (`kagen-data.json`, isolated from legacy `Budget App`), OAuth (desktop loopback + Android deep-link + silent refresh via `rustls-tls`), import/export, and desktop-only `tauri-plugin-fuzen-title-bar`.
- `kagen/src/` — React 19 + TypeScript + Tailwind v4 UI consuming `@fuzen/ui` and `lucide-react` through `src/adapter.ts`.

## Key Architectural Rules

1. **Money math uses integer minor units (`i64`)** inside `kagen-core` — never floating point for totals or balances.
2. **Dates are local `YYYY-MM-DD` strings** with clamped month-end arithmetic (`Jan 31 + 1m → Feb 28/29`).
3. **History stays immutable by default**: recurring edits prompt **This Period Only** (override), **From This Period Onward** (Edit Forward: ends old rule the day before the period and inserts a linked successor rule sharing `series_id`), or **All Periods (Details Only)**.
4. **Drive isolation**: Kagen reads and writes only `kagen-data.json` in `appDataFolder` and never touches legacy `budget-data.json`.
5. **No native `title=` attributes** (ESLint enforced); always use `data-tooltip` with the `@fuzen/ui` tooltip host.

## Commands (inside `kagen/`)

```bash
cargo test --workspace
npm run check
npm run build
npm run tauri dev
npx tauri android build --apk --debug --target aarch64
```
