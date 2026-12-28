@echo off
rem Builds Kagen Dev and installs it over USB beside the daily app. Pass -Live for live reload.
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Dev-Android.ps1" %*
exit /b %errorlevel%
