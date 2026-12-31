@echo off
rem Copies the daily Kagen's budget into Kagen Dev, never the other way. The Google sign-in stays behind.
setlocal
rem Until the daily app is updated past 0.4, its budget is in the older file. Kagen Dev only reads that one while it has
rem no newer file, so Dev's own is set aside.
set "BUDGET=kagen-budget.json"
if not exist "D:\Apps\Fuzen\Kagen\data\%BUDGET%" if not exist "%APPDATA%\com.fuzen.kagen\%BUDGET%" set "BUDGET=kagen-data.json"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\..\Copy-Data-To-Dev.ps1" -AppName "Kagen" -Identifier "com.fuzen.kagen" -Files "%BUDGET%"
if errorlevel 1 exit /b 1
if "%BUDGET%"=="kagen-data.json" powershell.exe -NoProfile -Command "$budget = Join-Path $env:APPDATA 'com.fuzen.kagen.dev\kagen-budget.json'; if (Test-Path -LiteralPath $budget) { Rename-Item -LiteralPath $budget -NewName ('kagen-budget.before-copy-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.json') -ErrorAction Stop; Write-Host 'Set aside the budget Dev had.' }"
exit /b %errorlevel%
