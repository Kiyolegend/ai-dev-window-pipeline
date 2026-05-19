@echo off
setlocal enabledelayedexpansion
title AI Dev Pipeline v3 — Rebuild

echo.
echo  ╔══════════════════════════════════════════════╗
echo  ║      AI Dev Pipeline v3 — Full Rebuild      ║
echo  ║      clean → install → build                ║
echo  ╚══════════════════════════════════════════════╝
echo.

echo  This performs a full clean rebuild:
echo    1. Delete dist, node_modules, frontend/dist
echo    2. npm install (backend)
echo    3. npm install (frontend)
echo    4. Build backend + frontend
echo.
echo  Continue? (Y/N)
set /p confirm="> "
if /i "%confirm%" neq "Y" (
    echo  Cancelled.
    pause & exit /b 0
)

echo.
echo [1/4] Cleaning build artefacts...
if exist dist rmdir /s /q dist
if exist frontend\dist rmdir /s /q frontend\dist
echo  OK

echo.
echo [2/4] Installing backend dependencies...
call npm install
if %errorlevel% neq 0 (
    echo  ERROR: Backend npm install failed.
    pause & exit /b 1
)
echo  OK

echo.
echo [3/4] Installing frontend dependencies...
call npm install --prefix frontend
if %errorlevel% neq 0 (
    echo  ERROR: Frontend npm install failed.
    pause & exit /b 1
)
echo  OK

echo.
echo [4/4] Building backend and frontend...
call node build.mjs
if %errorlevel% neq 0 (
    echo  ERROR: Build failed. See output above.
    pause & exit /b 1
)
echo  OK

echo.
echo  ╔══════════════════════════════════════════════╗
echo  ║        Rebuild Complete!                    ║
echo  ║        Run start.bat to launch.             ║
echo  ╚══════════════════════════════════════════════╝
echo.
pause
