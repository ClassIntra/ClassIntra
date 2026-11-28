@echo off
chcp 65001 >nul 2>&1
title ClassIntra Production (PM2)

echo ========================================
echo   ClassIntra 生产启动（PM2）
echo ========================================
echo.

cd /d "%~dp0"

echo [1/4] 检查前端构建...
if not exist client\dist\index.html (
    echo   未找到 client\dist\index.html，请先执行 build.bat
    pause
    exit /b 1
)
echo   构建产物 OK

echo [2/4] 检查数据库...
if not exist server\database mkdir server\database
if not exist server\database\classintra.db (
    echo   数据库不存在，正在初始化...
    cd server
    node src/utils/init-db.js
    if errorlevel 1 (
        echo   数据库初始化失败
        pause
        exit /b 1
    )
    cd ..
)
echo   数据库 OK

echo [3/4] 启动 / 重载 PM2 进程...
call pm2 startOrReload ecosystem.config.js --update-env
if errorlevel 1 (
    echo   PM2 启动失败
    pause
    exit /b 1
)
call pm2 save

echo [4/4] 健康检查...
call node scripts\health-probe.mjs
if errorlevel 1 (
    echo   ⚠ 健康检查未通过，请查看 logs\health-probe.log
) else (
    echo   健康检查通过
)

echo.
echo   HTTP:       http://localhost:9001
echo   HTTPS:      https://localhost:9443
echo   WebSocket:  ws://localhost:10001
echo   Relay:      ws://localhost:10011
echo.
echo   常用命令：
echo     pm2 list                查看进程
echo     pm2 logs classintra-server  查看日志
echo     node scripts\backup-db.mjs --with-config  备份
echo.
pause
