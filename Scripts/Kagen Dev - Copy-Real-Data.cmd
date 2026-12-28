@echo off
rem Copies the daily Kagen's budget into Kagen Dev, never the other way. The Google sign-in stays behind.
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\..\Copy-Data-To-Dev.ps1" -AppName "Kagen" -Identifier "com.fuzen.kagen" -Files "kagen-data.json"
exit /b %errorlevel%
