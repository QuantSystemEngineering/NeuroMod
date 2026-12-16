@echo off
title DSGNRG DNB MIDI Composer - Frontend Web Server
chcp 65001 >nul
cls

echo ============================================================
echo   🎵 DSGNRG DNB MIDI Composer - Standalone Frontend Launcher
echo ============================================================
echo.

:: 1. Verify Node.js is installed and available
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed or not found in system PATH.
    echo Please install Node.js from: https://nodejs.org/
    echo.
    pause
    exit /b 1
)

:: 2. Resolve project directories reliably regardless of launch location
set "PROJECT_ROOT=%~dp0"
set "FRONTEND_DIR=%PROJECT_ROOT%Frontend\Web"

if not exist "%FRONTEND_DIR%" (
    echo [ERROR] Frontend directory not found at: "%FRONTEND_DIR%"
    echo Please ensure this script is located in the project root.
    echo.
    pause
    exit /b 1
)

echo [OK] Node.js detected:
node -v
npm -v
echo.

:: 3. Check for node_modules and install if missing
cd /d "%FRONTEND_DIR%"
if not exist "node_modules\" (
    echo [INFO] First time launch detected. Installing frontend dependencies...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to install dependencies. Check your internet connection.
        pause
        exit /b 1
    )
    echo [OK] Dependencies installed successfully.
    echo.
)

:: 4. Launch the Vite dev server and auto-open the browser
echo [INFO] Starting Vite development server...
echo [INFO] URL: http://localhost:3000
echo.
echo ------------------------------------------------------------
echo  Press Ctrl+C in this terminal window to stop the server.
echo ------------------------------------------------------------
echo.

:: Automatically open default browser after a brief 2-second delay in background
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"

:: Start Vite dev server
call npm run dev

pause
