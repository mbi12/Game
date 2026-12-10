@echo off
setlocal
cd /d "%~dp0"

echo ============================================
echo   Doppel - AI Duplicate Cleaner
echo ============================================
echo.

rem -- find a Python launcher ---------------------------------------------
set "PY="
where py >nul 2>nul
if not errorlevel 1 set "PY=py -3"
if not defined PY (
    where python >nul 2>nul
    if not errorlevel 1 set "PY=python"
)
if not defined PY (
    echo Python was not found on this computer.
    echo.
    echo 1. Install Python 3 from https://www.python.org/downloads/
    echo 2. IMPORTANT: tick "Add python.exe to PATH" during setup
    echo 3. Run this file again
    echo.
    pause
    exit /b 1
)

rem -- first-run setup -----------------------------------------------------
if not exist ".venv\Scripts\python.exe" (
    echo Setting up Doppel, first run only - this takes a minute...
    echo.
    %PY% -m venv .venv
    if errorlevel 1 goto :fail
    ".venv\Scripts\python.exe" -m pip install --upgrade pip --quiet
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt --quiet
    if errorlevel 1 goto :fail
    echo.
    echo Setup complete.
    echo.
)

rem -- run -----------------------------------------------------------------
echo Starting Doppel. Your browser will open at http://localhost:8000
echo Keep this window open while using the app, close it to stop.
echo.
".venv\Scripts\python.exe" run.py --port 8000
pause
exit /b 0

:fail
echo.
echo Setup failed - please check the messages above.
pause
exit /b 1
