@echo off
setlocal enabledelayedexpansion
title AI Dev Pipeline v3 — Dev Mode

echo.
echo  ╔══════════════════════════════════════════════╗
echo  ║     AI Dev Pipeline v3 — Dev Mode           ║
echo  ║     Hot reload enabled                      ║
echo  ╚══════════════════════════════════════════════╝
echo.

:: Load .env
if not exist .env (
    echo  ERROR: .env not found. Run setup.bat first.
    pause & exit /b 1
)
for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
    set "line=%%A"
    if "!line:~0,1!" neq "#" if "!line!" neq "" set "%%A=%%B"
)

if "%DATABASE_URL%"=="" (
    echo  ERROR: DATABASE_URL not set in .env
    pause & exit /b 1
)

if not exist node_modules (
    echo  node_modules not found — running npm install first...
    call npm install
    if %errorlevel% neq 0 (
        echo  ERROR: npm install failed.
        pause & exit /b 1
    )
)

if "%PORT%"=="" set PORT=3000
if "%NODE_ENV%"=="" set NODE_ENV=development
if "%LOG_LEVEL%"=="" set LOG_LEVEL=debug

echo  Starting dev server on http://localhost:%PORT%
echo  Backend: tsx watch (hot reload on file changes)
echo  Press Ctrl+C to stop.
echo.

call npx tsx watch src\index.ts
if %errorlevel% neq 0 (
    echo.
    echo  Dev server exited with error.
    pause
)
