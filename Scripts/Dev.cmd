@echo off
rem Starts Kagen in development on Windows: the UI reloads live, and Rust changes rebuild and restart the app.
cd /d "%~dp0..\kagen" || exit /b 1
call npm run tauri dev
