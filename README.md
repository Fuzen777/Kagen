# Kagen (加減)

Phase 0 technical spike for **Kagen**, a paycheck-to-paycheck budgeting app built on **Tauri 2** with a pure OS-free Rust core (`kagen-core`) and a React + TypeScript + Tailwind frontend.

## Phase 0 Spike Goals

- Build cleanly for **Windows** and **Android** from one Rust workspace.
- Verify **Google OAuth** sign-in and silent token refresh on both platforms (loopback HTTP on desktop, deep-link custom scheme on Android).
- Verify strictly **read-only** Google Drive `appDataFolder` listing without modifying any existing files or revoking any existing OAuth grants.

## Local OAuth Setup

Copy `kagen/src-tauri/.env.oauth.example` to `kagen/src-tauri/.env.oauth` and fill in your Google Cloud desktop OAuth credentials (`.env.oauth` is gitignored).

## Commands

Run inside `kagen/`:

- `cargo test --workspace` — run `kagen-core` unit tests
- `npm run check` — run TypeScript, ESLint, and Vitest checks
- `npm run tauri dev` — run the desktop spike window
- `npm run tauri android init` — initialize the Android project (requires Android SDK + NDK)
- `npm run tauri android build -- --apk --debug --target aarch64` — build the ARM64 debug APK
