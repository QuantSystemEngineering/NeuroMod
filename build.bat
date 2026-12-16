@echo off
echo Building DSGNRG DNB MIDI Composer...

REM Check if JUCE is available
if not exist "JUCE" (
    echo JUCE framework not found. Please clone JUCE:
    echo git clone https://github.com/juce-framework/JUCE.git
    pause
    exit /b 1
)

REM Create build directory
if not exist "build" mkdir build
cd build

REM Configure with CMake
echo Configuring with CMake...
cmake .. -DCMAKE_BUILD_TYPE=Release -DCMAKE_GENERATOR_PLATFORM=x64

REM Build the project
echo Building project...
cmake --build . --config Release

REM Check if build succeeded
if %ERRORLEVEL% neq 0 (
    echo Build failed!
    pause
    exit /b 1
)

echo Build completed successfully!
echo VST3 plugin should be in: build/DSGNRGMidiComposer_artefacts/Release/VST3/
echo Standalone app should be in: build/DSGNRGMidiComposer_artefacts/Release/Standalone/

pause