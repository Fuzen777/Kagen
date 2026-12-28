@echo off
rem Builds Kagen Dev as an optimized app in D:\Apps\Fuzen\Kagen Dev and opens it. The daily Kagen keeps running, untouched.
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\..\Publish-Portable.ps1" -Project "%~dp0.." -AppName "Kagen" -Dev -Destination "%~1"
exit /b %errorlevel%
