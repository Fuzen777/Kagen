@echo off
rem Builds Kagen Dev and packs it into its own setup program, which installs beside the daily Kagen.
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Build-Installer.ps1" -Dev
exit /b %errorlevel%
