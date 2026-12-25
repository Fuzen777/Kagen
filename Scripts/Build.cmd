@echo off
rem Builds the release Kagen desktop app and its Windows installer in the configured Cargo target directory.
cd /d "%~dp0..\kagen" || exit /b 1
call npm run tauri build
