@echo off
setlocal enabledelayedexpansion
title AI Dev Pipeline v3 — Clean

echo.
echo  ╔══════════════════════════════════════════════╗
echo  ║      AI Dev Pipeline v3 — Clean             ║
echo  ╚══════════════════════════════════════════════╝
echo.

echo  This will delete:
echo    - dist\           (compiled output)
echo    - node_modules\   (installed packages)
echo    - frontend\dist\  (frontend build)
echo    - *.log           (log files)
echo.
echo  Are you sure? (Y/N)
set /p confirm="> "
if /i "%confirm%" neq "Y" (
    echo  Cancelled.
    pause & exit /b 0
)

echo.
echo [1/5] Removing dist\...
if exist dist rmdir /s /q dist
echo  OK

echo [2/5] Removing node_modules\...
if exist node_modules rmdir /s /q node_modules
echo  OK

echo [3/5] Removing frontend\dist\...
if exist frontend\dist rmdir /s /q frontend\dist
echo  OK

echo [4/5] Removing frontend\node_modules\...
if exist frontend\node_modules rmdir /s /q frontend\node_modules
echo  OK

echo [5/5] Removing log files...
del /q *.log 2>nul
echo  OK

echo.
echo  Clean complete. Run setup-dev.bat to reinstall everything.
echo.
pause
