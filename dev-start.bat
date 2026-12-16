@echo off
echo 🚀 DSGNRG DNB MIDI Composer - Development Server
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

REM Check if we're in the right directory
if not exist "Frontend\Web" (
    echo ❌ Frontend\Web directory not found
    echo Please run this script from the DSGNRG_DNB_MIDI_COMPOSER root directory
    pause
    exit /b 1
)

echo.
echo 📁 Current directory: %CD%
echo 📦 Installing dependencies...

REM Install root dependencies if needed
if not exist "node_modules" (
    npm install
)

REM Install frontend dependencies
cd Frontend\Web
if not exist "node_modules" (
    echo 📦 Installing frontend dependencies...
    npm install
)

echo.
echo 🎵 Starting development server...
echo 🌐 Server will be available at: http://localhost:5173
echo.
echo ℹ️  To stop the server, press Ctrl+C
echo.

npm run dev

pause