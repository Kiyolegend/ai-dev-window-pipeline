@echo off
setlocal enabledelayedexpansion
title AI Dev Pipeline v3 — Developer Setup

echo.
echo  ╔══════════════════════════════════════════════════╗
echo  ║    AI Dev Pipeline v3 — Developer Onboarding    ║
echo  ║    One-click full dev environment setup         ║
echo  ╚══════════════════════════════════════════════════╝
echo.
echo  This will:
echo    1. Check all prerequisites
echo    2. Install ALL dependencies (dev + prod)
echo    3. Verify environment configuration
echo    4. Run database initialisation
echo    5. Build the project
echo    6. Run the test suite
echo.
echo  Continue? (Y/N)
set /p confirm="> "
if /i "%confirm%" neq "Y" (echo  Cancelled. & pause & exit /b 0)

:: ── Step 1: Prerequisites ─────────────────────────────────────────────────
echo.
echo [1/6] Checking prerequisites...

node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  ERROR: Node.js not found.
    echo  Download: https://nodejs.org (LTS)
    pause & exit /b 1
)
for /f "tokens=*" %%v in ('node --version') do echo  OK - Node.js %%v

npm --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  ERROR: npm not found.
    pause & exit /b 1
)
for /f "tokens=*" %%v in ('npm --version') do echo  OK - npm %%v

psql --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  WARN: psql not in PATH. PostgreSQL may not be running.
) else (
    for /f "tokens=*" %%v in ('psql --version') do echo  OK - %%v
)

:: ── Step 2: Environment file ──────────────────────────────────────────────
echo.
echo [2/6] Environment configuration...
if not exist .env (
    copy .env.example .env >nul
    echo  Created .env — opening in Notepad to configure...
    echo.
    echo  Set at minimum:
    echo    DATABASE_URL  — your PostgreSQL connection string
    echo    OPENAI_API_KEY — your AI provider key
    echo.
    echo  Press any key to open .env...
    pause >nul
    notepad .env
    echo  Press any key after saving .env to continue...
    pause >nul
) else (
    echo  OK - .env already exists
)

:: Validate DATABASE_URL is set
findstr /v "^#" .env | findstr "DATABASE_URL=" >nul 2>&1
if %errorlevel% neq 0 (
    echo  ERROR: DATABASE_URL not found in .env
    pause & exit /b 1
)
echo  OK - DATABASE_URL found

:: ── Step 3: Install backend deps (dev + prod) ─────────────────────────────
echo.
echo [3/6] Installing backend dependencies (dev + prod)...
call npm install
if %errorlevel% neq 0 (
    echo  ERROR: npm install failed.
    pause & exit /b 1
)
echo  OK - Backend dependencies installed

:: ── Step 4: Install frontend deps ────────────────────────────────────────
echo.
echo [4/6] Installing frontend dependencies...
call npm install --prefix frontend
if %errorlevel% neq 0 (
    echo  ERROR: Frontend npm install failed.
    pause & exit /b 1
)
echo  OK - Frontend dependencies installed

:: ── Step 5: Build ────────────────────────────────────────────────────────
echo.
echo [5/6] Building backend and frontend...
call node build.mjs
if %errorlevel% neq 0 (
    echo  ERROR: Build failed. Run verify.bat to see TypeScript errors.
    pause & exit /b 1
)
echo  OK - Build complete

:: ── Step 6: Test suite ────────────────────────────────────────────────────
echo.
echo [6/6] Running test suite...
call npm test -- --runInBand
if %errorlevel% neq 0 (
    echo.
    echo  WARN: Some tests failed. Check output above.
    echo  The app can still run, but review failures before development.
) else (
    echo  OK - All tests passed
)

:: ── Done ──────────────────────────────────────────────────────────────────
echo.
echo  ╔══════════════════════════════════════════════════╗
echo  ║      Developer Setup Complete!                  ║
echo  ║                                                 ║
echo  ║  Your workflow:                                 ║
echo  ║    dev.bat      — hot-reload dev server        ║
echo  ║    build.bat    — compile changes               ║
echo  ║    verify.bat   — typecheck + lint + tests      ║
echo  ║    rebuild.bat  — full clean rebuild            ║
echo  ║    clean.bat    — wipe all build artefacts      ║
echo  ║    start.bat    — run production build          ║
echo  ║    stop.bat     — stop the server               ║
echo  ╚══════════════════════════════════════════════════╝
echo.
pause
