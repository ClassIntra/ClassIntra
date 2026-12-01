@echo off
rem wwnet0 traffic budget watchdog (called by Task Scheduler)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0ci-wwnet-budget.ps1" -Apply
exit /b %ERRORLEVEL%
