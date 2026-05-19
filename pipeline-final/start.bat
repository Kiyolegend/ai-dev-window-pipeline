@echo off
setlocal enabledelayedexpansion
title AI Dev Pipeline v3

echo.
echo  ╔══════════════════════════════════════════════╗
echo  ║       AI Dev Pipeline v3 — Starting         ║
echo  ╚══════════════════════════════════════════════╝
echo.

:: ── Load .env ────────────────────────────────────────────────────────────
if not exist .env (
    echo  ERROR: .env file not found. Run setup.bat first.
    pause & exit /b 1
)

echo [INFO] Loading environment from .env...
for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
    set "line=%%A"
    :: Skip comments and blank lines
    if "!line:~0,1!" neq "#" if "!line!" neq "" (
        set "%%A=%%B"
    )
)

:: ── Validate required env vars ───────────────────────────────────────────
if "%DATABASE_URL%"=="" (
    echo  ERROR: DATABASE_URL is not set in .env
    pause & exit /b 1
)

:: ── Validate dist/ exists ────────────────────────────────────────────────
if not exist dist\index.mjs (
    echo  ERROR: dist\index.mjs not found.
    echo  The compiled app is missing.
    pause & exit /b 1
)

:: ── Set defaults ─────────────────────────────────────────────────────────
if "%PORT%"=="" set PORT=3000
if "%NODE_ENV%"=="" set NODE_ENV=production
if "%LOG_LEVEL%"=="" set LOG_LEVEL=info

echo.
echo  Starting server on http://localhost:%PORT%
echo  Press Ctrl+C to stop.
echo.

node dist\index.mjs
if %errorlevel% neq 0 (
    echo.
    echo  ERROR: Server exited with code %errorlevel%
    echo  Check the output above for error details.
    pause
)
