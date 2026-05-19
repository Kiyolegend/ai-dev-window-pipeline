@echo off
cd /d "%~dp0"
powershell -ExecutionPolicy Bypass -NoProfile -File "%~dp0launch.ps1"
echo.
echo  Press any key to close.
pause >nul