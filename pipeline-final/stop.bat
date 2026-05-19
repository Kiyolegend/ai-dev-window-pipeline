@echo off
title AI Dev Pipeline v3 — Stop
echo.
echo  Stopping AI Dev Pipeline v3...
echo.

:: Kill any node process running our app
taskkill /f /fi "WINDOWTITLE eq AI Dev Pipeline v3" /im node.exe >nul 2>&1

:: Also try by image name if title match fails
for /f "tokens=2" %%P in ('tasklist /fi "IMAGENAME eq node.exe" /fo csv /nh 2^>nul') do (
    taskkill /f /pid %%~P >nul 2>&1
)

echo  Done. All Node.js processes stopped.
echo.
pause
