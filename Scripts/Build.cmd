@echo off
rem Builds the release Kagen desktop app and its setup program in the configured Cargo target directory.
cd /d "%~dp0..\kagen" || exit /b 1
call npm run tauri build -- --no-bundle || exit /b 1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Build-Installer.ps1"
