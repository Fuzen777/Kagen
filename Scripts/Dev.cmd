@echo off
rem Starts Kagen Dev on Windows, beside the daily Kagen and with its own data: the UI reloads live, and Rust changes rebuild and restart the app.
cd /d "%~dp0..\kagen" || exit /b 1
call npm run tauri dev -- --config src-tauri/tauri.dev.conf.json
