@echo off
setlocal enabledelayedexpansion
title AI Dev Pipeline v3 — Setup

echo.
echo  ╔══════════════════════════════════════════════╗
echo  ║       AI Dev Pipeline v3 — Setup            ║
echo  ║       Semantic Memory Edition               ║
echo  ╚══════════════════════════════════════════════╝
echo.

:: ── Check Node.js ──────────────────────────────────────────────────────────
echo [1/5] Checking Node.js...
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  ERROR: Node.js not found.
    echo  Download from: https://nodejs.org  (LTS version recommended)
    pause & exit /b 1
)
for /f "tokens=*" %%v in ('node --version') do set NODE_VER=%%v
echo  OK - Node.js %NODE_VER%

:: ── Check npm ────────────────────────────────────────────────────────────
echo.
echo [2/5] Checking npm...
npm --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  ERROR: npm not found.
    pause & exit /b 1
)
for /f "tokens=*" %%v in ('npm --version') do set NPM_VER=%%v
echo  OK - npm %NPM_VER%

:: ── Check PostgreSQL ─────────────────────────────────────────────────────
echo.
echo [3/5] Checking PostgreSQL...
psql --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  WARNING: psql not found in PATH.
    echo  Download from: https://www.postgresql.org/download/windows/
    echo  The app needs PostgreSQL to run. Continue anyway? (Y/N)
    set /p cont="> "
    if /i "!cont!" neq "Y" (pause & exit /b 1)
) else (
    for /f "tokens=*" %%v in ('psql --version') do echo  OK - %%v
)

:: ── Copy .env ────────────────────────────────────────────────────────────
echo.
echo [4/5] Setting up environment file...
if not exist .env (
    copy .env.example .env >nul
    echo  Created .env from .env.example
    echo.
    echo  ┌─────────────────────────────────────────────────┐
    echo  │  IMPORTANT: Edit .env before starting!          │
    echo  │                                                 │
    echo  │  Set these required values:                     │
    echo  │    DATABASE_URL  - Your PostgreSQL URL          │
    echo  │    OPENAI_API_KEY - Your AI provider key        │
    echo  │                                                 │
    echo  │  Optional (for semantic memory):                │
    echo  │    EMBEDDING_MODEL - text-embedding-3-small     │
    echo  └─────────────────────────────────────────────────┘
    echo.
    echo  Press any key to open .env in Notepad...
    pause >nul
    notepad .env
) else (
    echo  OK - .env already exists
)

:: ── Install dependencies ─────────────────────────────────────────────────
echo.
echo [5/5] Installing dependencies (production only)...
npm install --production --silent
if %errorlevel% neq 0 (
    echo  ERROR: npm install failed.
    pause & exit /b 1
)
echo  OK - Dependencies installed

echo.
echo  ╔══════════════════════════════════════════════╗
echo  ║           Setup Complete!                   ║
echo  ║                                             ║
echo  ║   Run start.bat to launch the app           ║
echo  ╚══════════════════════════════════════════════╝
echo.
pause
