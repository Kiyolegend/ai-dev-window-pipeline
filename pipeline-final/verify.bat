@echo off
setlocal enabledelayedexpansion
title AI Dev Pipeline v3 — Verify

echo.
echo  ╔══════════════════════════════════════════════╗
echo  ║      AI Dev Pipeline v3 — Verify            ║
echo  ║      typecheck + lint + tests               ║
echo  ╚══════════════════════════════════════════════╝
echo.

set PASS=0
set FAIL=0

:: ── 1. TypeScript check ────────────────────────────────────────────────────
echo [1/3] TypeScript typecheck...
call npx tsc --noEmit >nul 2>&1
if %errorlevel% equ 0 (
    echo  PASS - TypeScript
    set /a PASS+=1
) else (
    echo  FAIL - TypeScript has errors. Run: npx tsc --noEmit
    set /a FAIL+=1
)

:: ── 2. ESLint (if configured) ─────────────────────────────────────────────
echo.
echo [2/3] ESLint...
if exist .eslintrc.json (
    call npx eslint src --ext .ts --max-warnings=0 >nul 2>&1
    if %errorlevel% equ 0 (
        echo  PASS - ESLint
        set /a PASS+=1
    ) else (
        echo  FAIL - ESLint has warnings or errors. Run: npx eslint src
        set /a FAIL+=1
    )
) else (
    echo  SKIP - No .eslintrc.json found
    set /a PASS+=1
)

:: ── 3. Tests ──────────────────────────────────────────────────────────────
echo.
echo [3/3] Tests (unit + system + edge)...
call npm test -- --runInBand >verify-output.tmp 2>&1
if %errorlevel% equ 0 (
    echo  PASS - All tests passed
    set /a PASS+=1
) else (
    echo  FAIL - Some tests failed. See verify-output.tmp for details.
    set /a FAIL+=1
)

:: ── Summary ───────────────────────────────────────────────────────────────
echo.
echo  ════════════════════════════════════════════
echo  Results: %PASS% passed, %FAIL% failed
if %FAIL% equ 0 (
    echo  STATUS: ALL CHECKS PASSED — safe to deploy
) else (
    echo  STATUS: CHECKS FAILED — do not deploy
)
echo  ════════════════════════════════════════════
echo.
if exist verify-output.tmp del verify-output.tmp
pause
