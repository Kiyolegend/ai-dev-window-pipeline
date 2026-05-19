@echo off
setlocal enabledelayedexpansion
title AI Dev Pipeline v3 — Build

echo.
echo  ╔══════════════════════════════════════════════╗
echo  ║       AI Dev Pipeline v3 — Build            ║
echo  ╚══════════════════════════════════════════════╝
echo.

:: Check Node
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  ERROR: Node.js not found. Run setup.bat first.
    pause & exit /b 1
)

:: Check node_modules
if not exist node_modules (
    echo  ERROR: node_modules not found. Run setup-dev.bat first.
    pause & exit /b 1
)

echo [1/3] Compiling TypeScript backend...
call npx tsc --noEmit
if %errorlevel% neq 0 (
    echo.
    echo  ERROR: TypeScript errors found above. Fix them before building.
    pause & exit /b 1
)
echo  OK - TypeScript checks passed

echo.
echo [2/3] Bundling backend with esbuild...
call node build.mjs 2>&1
if %errorlevel% neq 0 (
    echo.
    echo  ERROR: Build failed. See output above.
    pause & exit /b 1
)
echo  OK - Backend bundled to dist\index.mjs

echo.
echo [3/3] Build complete.
echo.
echo  ┌─────────────────────────────────────────────┐
echo  │  dist\index.mjs        backend server       │
echo  │  dist\public\          frontend assets      │
echo  │                                             │
echo  │  Run start.bat to launch.                  │
echo  └─────────────────────────────────────────────┘
echo.
pause
