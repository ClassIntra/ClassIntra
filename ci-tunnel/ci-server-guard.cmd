@echo off
rem ClassIntra server guard launcher (ASCII only) - Windows Task Scheduler as SYSTEM
set PATH=C:\Program Files\nodejs;%PATH%
cd /d D:\NetWork\Integration\ClassIntra\ci-tunnel
"C:\Program Files\nodejs\node.exe" "D:\NetWork\Integration\ClassIntra\ci-tunnel\ci-server-guard.cjs"
