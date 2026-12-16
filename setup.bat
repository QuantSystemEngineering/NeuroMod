@echo off
echo 🏗️ DSGNRG DNB MIDI Composer - Project Setup
echo.

REM Check if Node.js is installed
node --version >nul 2>&1
if errorlevel 1 (
    echo ❌ Node.js is not installed or not in PATH
    echo Please install Node.js from https://nodejs.org/
    pause
    exit /b 1
)

echo ✅ Node.js detected: 
node --version
echo.

REM Install root dependencies
echo 📦 Installing root dependencies...
npm install

REM Navigate to frontend and install dependencies
echo 📦 Installing frontend dependencies...
cd Frontend\Web
npm install

echo.
echo ✅ Setup complete!
echo.
echo 🚀 To start development server, run:
echo    npm run dev (from root directory)
echo    OR
echo    Double-click dev-start.bat
echo.

pause