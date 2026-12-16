cmake_minimum_required(VERSION 3.15)

# Project definition
project(BPMChordDetector VERSION 1.0.0)

# Set C++ standard
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Set JUCE_DIR to the directory containing JUCE modules
set(JUCE_DIR "${CMAKE_SOURCE_DIR}/../JUCE")

# Add JUCE_DIR to CMAKE_PREFIX_PATH
list(APPEND CMAKE_PREFIX_PATH "${JUCE_DIR}")

# Ensure JUCE modules are included
if(NOT EXISTS "${JUCE_DIR}/modules")
    message(FATAL_ERROR "JUCE modules not found in ${JUCE_DIR}/modules. Please verify the JUCE_DIR path.")
endif()

# Add JUCE as a subdirectory with a binary directory
add_subdirectory("${JUCE_DIR}" "${CMAKE_BINARY_DIR}/JUCE")

# Define our plugin
juce_add_plugin(BPMChordDetector
    # VERSION ...                         # Set this if the plugin version is different to the project version
    # ICON_BIG ...                        # ICON_* arguments specify a path to an image file to use as an icon for the Standalone
    # ICON_SMALL ...
    COMPANY_NAME "DSGNRG/NeuroMod"        # Company name
    IS_SYNTH FALSE                        # Is this a synth or an effect?
    NEEDS_MIDI_INPUT FALSE                # Does the plugin need midi input?
    NEEDS_MIDI_OUTPUT FALSE               # Does the plugin need midi output?
    IS_MIDI_EFFECT FALSE                  # Is this plugin a MIDI effect?
    EDITOR_WANTS_KEYBOARD_FOCUS FALSE     # Does the editor need keyboard focus?
    COPY_PLUGIN_AFTER_BUILD FALSE         # Avoid automatic install to system folders to prevent permission issues
    PLUGIN_MANUFACTURER_CODE Dsng         # A four-character manufacturer id with at least one upper-case character
    PLUGIN_CODE SpBD                      # A unique four-character plugin id with exactly one upper-case character
    FORMATS VST3 Standalone               # Keep a minimal build footprint
    PRODUCT_NAME "Spectral BPM Detector"    # The name of the final executable
)

# Generate JUCE header
juce_generate_juce_header(BPMChordDetector)

# Embed UI assets (logo, etc.)
juce_add_binary_data(SpectralBPMAssets
    SOURCES
    Assets/neuromod_logo.png
)

# Create lightweight DSP library
add_library(BPMChordDetectorDSP STATIC
    Source/DSP/BPMDetector.cpp
)

target_link_libraries(BPMChordDetectorDSP
    PRIVATE
        juce::juce_core
        juce::juce_audio_basics
        juce::juce_dsp
    PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_lto_flags
        juce::juce_recommended_warning_flags
)

# Use the main plugin's generated header directory
add_dependencies(BPMChordDetectorDSP BPMChordDetector)

target_include_directories(BPMChordDetectorDSP
    PUBLIC
        Source
        Source/DSP
    PRIVATE
        ${CMAKE_CURRENT_BINARY_DIR}/BPMChordDetector_artefacts/JuceLibraryCode
        ${CMAKE_CURRENT_BINARY_DIR}
)

# Define source files for main plugin
target_sources(BPMChordDetector
    PRIVATE
        Source/PluginProcessor.cpp
        Source/UI/PluginEditor.cpp
    Source/UI/WaveformVisualizer.cpp
)

# Compiler definitions
target_compile_definitions(BPMChordDetector
    PUBLIC
        # JUCE_WEB_BROWSER and JUCE_USE_CURL would be on by default, but you might not need them.
        JUCE_WEB_BROWSER=0  # If you remove this, add `NEEDS_WEB_BROWSER TRUE` to the `juce_add_plugin` call
        JUCE_USE_CURL=0     # If you remove this, add `NEEDS_CURL TRUE` to the `juce_add_plugin` call
        JUCE_VST3_CAN_REPLACE_VST2=0
        
        # Disable JUCE splash screen for commercial use
        JUCE_DISPLAY_SPLASH_SCREEN=0
        
        # Plugin specific defines
    JucePlugin_Name="Spectral BPM Detector"
    JucePlugin_Desc="Spectral BPM detection"
        JucePlugin_Manufacturer="DSGNRG/NeuroMod"
        JucePlugin_ManufacturerWebsite="https://dsgnrg.com"
        JucePlugin_ManufacturerEmail="info@dsgnrg.com"
        JucePlugin_ManufacturerCode=0x44736e67  # 'Dsng'
        JucePlugin_PluginCode=0x53704244        # 'SpBD'
        JucePlugin_IsSynth=0
        JucePlugin_WantsMidiInput=0
        JucePlugin_ProducesMidiOutput=0
        JucePlugin_IsMidiEffect=0
        JucePlugin_EditorRequiresKeyboardFocus=0
        JucePlugin_Version=1.0.0
        JucePlugin_VersionCode=0x10000
        JucePlugin_VersionString="1.0.0"
)

# Link JUCE libraries
target_link_libraries(BPMChordDetector
    PRIVATE
        SpectralBPMAssets
        BPMChordDetectorDSP
        juce::juce_audio_basics
        juce::juce_audio_devices
        juce::juce_audio_plugin_client
        juce::juce_audio_processors
    juce::juce_audio_utils
        juce::juce_core
        juce::juce_data_structures
        juce::juce_dsp
        juce::juce_events
        juce::juce_graphics
        juce::juce_gui_basics
        juce::juce_gui_extra
    PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_lto_flags
        juce::juce_recommended_warning_flags
)

# Platform-specific settings
if(APPLE)
    # macOS specific settings
    set_target_properties(BPMChordDetector PROPERTIES
        XCODE_ATTRIBUTE_CLANG_ENABLE_OBJC_ARC YES
        XCODE_ATTRIBUTE_CLANG_LINK_OBJC_RUNTIME NO
        XCODE_ATTRIBUTE_GCC_C_LANGUAGE_STANDARD c99
        XCODE_ATTRIBUTE_GCC_C_LANGUAGE_STANDARD c++17
    )
    
    # Code signing (optional - set your team ID)
    # set_target_properties(BPMChordDetector PROPERTIES
    #     XCODE_ATTRIBUTE_CODE_SIGN_IDENTITY "Developer ID Application: Your Name"
    #     XCODE_ATTRIBUTE_DEVELOPMENT_TEAM "YOUR_TEAM_ID"
    # )
    
elseif(WIN32)
    # Windows specific settings
    target_compile_definitions(BPMChordDetector PRIVATE
        WIN32_LEAN_AND_MEAN
        NOMINMAX
        _CRT_SECURE_NO_WARNINGS
    )
    
    # Set Windows target version
    if(CMAKE_SYSTEM_VERSION)
        set_target_properties(BPMChordDetector PROPERTIES
            VS_WINDOWS_TARGET_PLATFORM_MIN_VERSION ${CMAKE_SYSTEM_VERSION}
        )
    endif()
    
    # Enable multiprocessor compilation
    target_compile_options(BPMChordDetector PRIVATE /MP)
    
elseif(UNIX)
    # Linux specific settings
    target_compile_options(BPMChordDetector PRIVATE
        -Wall -Wextra -Wpedantic
        -Wno-unused-parameter
        -fPIC
    )
    
    # Link required system libraries
    target_link_libraries(BPMChordDetector PRIVATE
        dl
        pthread
        rt
    )
    
    find_package(PkgConfig REQUIRED)
    pkg_check_modules(WEBKIT webkit2gtk-4.0)
    pkg_check_modules(GTK gtk+-3.0)
    
    if(WEBKIT_FOUND)
        target_compile_definitions(BPMChordDetector PRIVATE JUCE_WEB_BROWSER=1)
        target_include_directories(BPMChordDetector PRIVATE ${WEBKIT_INCLUDE_DIRS})
        target_link_libraries(BPMChordDetector PRIVATE ${WEBKIT_LIBRARIES})
    endif()
    
    if(GTK_FOUND)
        target_include_directories(BPMChordDetector PRIVATE ${GTK_INCLUDE_DIRS})
        target_link_libraries(BPMChordDetector PRIVATE ${GTK_LIBRARIES})
    endif()
endif()

# Set output directories
set_target_properties(BPMChordDetector PROPERTIES
    ARCHIVE_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/lib"
    LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/lib"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin"
)

# Optional console tests for the BPM detector DSP core
option(BPM_CHORD_DETECTOR_BUILD_TESTS "Build BPM detector unit tests" ON)

if (BPM_CHORD_DETECTOR_BUILD_TESTS)
    juce_add_console_app(BPMChordDetectorTests
        COMPANY_NAME "DSGNRG/NeuroMod"
        PRODUCT_NAME "BPM Detector Tests"
    )

    target_sources(BPMChordDetectorTests
        PRIVATE
            Tests/BPMDetectorTest.cpp
    )

    target_include_directories(BPMChordDetectorTests
        PRIVATE
            ${CMAKE_CURRENT_SOURCE_DIR}/Source
            ${CMAKE_CURRENT_SOURCE_DIR}/Source/DSP
            ${CMAKE_CURRENT_BINARY_DIR}/BPMChordDetector_artefacts/JuceLibraryCode
            ${CMAKE_CURRENT_BINARY_DIR}
    )

    target_compile_definitions(BPMChordDetectorTests
        PRIVATE
            JUCE_UNIT_TESTS=1
            JucePlugin_Name="Spectral BPM Detector"
            JucePlugin_Desc="Spectral BPM detection"
            JucePlugin_Manufacturer="DSGNRG/NeuroMod"
            JucePlugin_ManufacturerWebsite="https://dsgnrg.com"
            JucePlugin_ManufacturerEmail="info@dsgnrg.com"
            JucePlugin_ManufacturerCode=0x44736e67
            JucePlugin_PluginCode=0x53704244
            JucePlugin_IsSynth=0
            JucePlugin_WantsMidiInput=0
            JucePlugin_ProducesMidiOutput=0
            JucePlugin_IsMidiEffect=0
            JucePlugin_EditorRequiresKeyboardFocus=0
    )

    target_link_libraries(BPMChordDetectorTests
        PRIVATE
            SpectralBPMAssets
            BPMChordDetectorDSP
            juce::juce_core
            juce::juce_audio_basics
            juce::juce_dsp
            juce::juce_events
            juce::juce_gui_basics
    )
endif()

# Create convenient build scripts
if(WIN32)
    # Create batch file for easy building on Windows
    file(WRITE "${CMAKE_SOURCE_DIR}/build_windows.bat"
        "@echo off\n"
    "echo Building Spectral BPM Detector for Windows...\n"
        "cmake -S . -B build -G \"Visual Studio 16 2019\" -A x64\n"
        "cmake --build build --config Release\n"
        "echo Build complete! Plugin is in build/BPMChordDetector_artefacts/Release/VST3/\n"
        "pause\n"
    )
elseif(APPLE)
    # Create shell script for easy building on macOS
    file(WRITE "${CMAKE_SOURCE_DIR}/build_macos.sh"
        "#!/bin/bash\n"
        "echo \"Building BPM Chord Detector for macOS...\"\n"
        "cmake -S . -B build -G Xcode\n"
        "cmake --build build --config Release\n"
        "echo \"Build complete! Plugin is in build/BPMChordDetector_artefacts/Release/VST3/\"\n"
    )
    execute_process(COMMAND chmod +x "${CMAKE_SOURCE_DIR}/build_macos.sh")
endif()

# Print configuration summary
message(STATUS "")
message(STATUS "Spectral BPM Detector Configuration:")
message(STATUS "  Version: ${PROJECT_VERSION}")
message(STATUS "  JUCE Root: ${JUCE_DIR}")
message(STATUS "  Build Type: ${CMAKE_BUILD_TYPE}")
message(STATUS "  Platform: ${CMAKE_SYSTEM_NAME}")
message(STATUS "  C++ Standard: ${CMAKE_CXX_STANDARD}")
message(STATUS "")
message(STATUS "Plugin Formats:")
message(STATUS "  VST3: Yes")
message(STATUS "  AU: ${APPLE}")
message(STATUS "  Standalone: Yes")
message(STATUS "")
if(WIN32)
    message(STATUS "After building, copy the VST3 from:")
    message(STATUS "  build/BPMChordDetector_artefacts/Release/VST3/")
    message(STATUS "To your system VST3 folder:")
    message(STATUS "  %COMMONPROGRAMFILES%\\VST3\\")
elseif(APPLE)
    message(STATUS "After building, copy the VST3 from:")
    message(STATUS "  build/BPMChordDetector_artefacts/Release/VST3/")
    message(STATUS "To your system VST3 folder:")
    message(STATUS "  /Library/Audio/Plug-Ins/VST3/")
endif()
message(STATUS "")