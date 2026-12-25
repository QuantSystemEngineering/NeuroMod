cmake_minimum_required(VERSION 3.22)

project(DSGNRG_DNB_MIDI_COMPOSER VERSION 2.0.0)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED TRUE)

# Build options for modular architecture
option(BUILD_MODULES_SEPARATELY "Build modules as separate libraries" OFF)
option(ENABLE_TESTING "Enable module testing" ON)
option(ENABLE_HOT_RELOAD "Enable hot reload for development" OFF)
option(BUILD_FRONTEND "Build React frontend" ON)

# JUCE setup
set(JUCE_WEBVIEW2_PACKAGE_LOCATION "${CMAKE_CURRENT_SOURCE_DIR}/build/packages" CACHE PATH "Path to WebView2 package")
find_package(PkgConfig REQUIRED)
add_subdirectory(JUCE)

# Define module directories
set(CORE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/Source/Core")
set(MODULES_DIR "${CMAKE_CURRENT_SOURCE_DIR}/Source/Modules")
set(LEGACY_DIR "${CMAKE_CURRENT_SOURCE_DIR}/Source")

option(DSGNRG_ENABLE_AVX2 "Enable AVX2 SIMD instructions in Release builds" ON)

add_library(dsgnrg_dsp_flags INTERFACE)
if(MSVC)
    target_compile_options(dsgnrg_dsp_flags INTERFACE
        $<$<OR:$<CONFIG:Release>,$<CONFIG:RelWithDebInfo>>:/O2 /Oi /Ot /Ob3 /Gy /Gw /GF /GL /fp:fast /MP>
        $<$<AND:$<OR:$<CONFIG:Release>,$<CONFIG:RelWithDebInfo>>,$<BOOL:${DSGNRG_ENABLE_AVX2}>>:/arch:AVX2>
    )
    target_link_options(dsgnrg_dsp_flags INTERFACE
        $<$<OR:$<CONFIG:Release>,$<CONFIG:RelWithDebInfo>>:/LTCG /OPT:REF /OPT:ICF>
    )
    target_compile_definitions(dsgnrg_dsp_flags INTERFACE
        $<$<CONFIG:Debug>:DSGNRG_DEBUG_LOG=1>
    )
else()
    target_compile_options(dsgnrg_dsp_flags INTERFACE
        $<$<OR:$<CONFIG:Release>,$<CONFIG:RelWithDebInfo>>:-O3 -ffast-math>
        $<$<AND:$<OR:$<CONFIG:Release>,$<CONFIG:RelWithDebInfo>>,$<BOOL:${DSGNRG_ENABLE_AVX2}>>:-mavx2 -mfma>
    )
    target_compile_definitions(dsgnrg_dsp_flags INTERFACE
        $<$<CONFIG:Debug>:DSGNRG_DEBUG_LOG=1>
    )
endif()

# Core modular system library (required by all modules)
add_library(DSGNRGCore STATIC
    ${CORE_DIR}/IModule.h
    ${CORE_DIR}/ModuleManager.h
    ${CORE_DIR}/ModuleManager.cpp
    ${CORE_DIR}/ModuleBase.h
    ${CORE_DIR}/ModuleBase.cpp
    ${CORE_DIR}/ConfigManager.h
)

target_include_directories(DSGNRGCore PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}/Source
    ${CMAKE_CURRENT_SOURCE_DIR}/Source/JuceLibraryCode
    ${CORE_DIR}
)

target_link_libraries(DSGNRGCore PUBLIC
    dsgnrg_dsp_flags
    juce::juce_core
    juce::juce_events
    juce::juce_data_structures
    juce::juce_audio_basics
    juce::juce_audio_processors
    juce::juce_dsp
    juce::juce_osc
)

target_compile_definitions(DSGNRGCore PUBLIC
    JUCE_PLUGINHOST_VST3=1
    JUCE_PLUGINHOST_AU=1
    JUCE_PLUGINHOST_LV2=1
    JUCE_USE_MP3AUDIOFORMAT=1
    $<$<BOOL:${WIN32}>:JUCE_USE_WINDOWS_MEDIA_FORMAT=1>
)

# Composition Module
add_library(CompositionModule STATIC
    ${MODULES_DIR}/Composition/ComposerModule.h
    ${MODULES_DIR}/Composition/ComposerModule.cpp
    ${LEGACY_DIR}/MidiComposer/ComposerEngine.cpp
    ${LEGACY_DIR}/MidiComposer/ComposerEngine.h
    ${LEGACY_DIR}/MidiComposer/MusicTheory.cpp
    ${LEGACY_DIR}/MidiComposer/MusicTheory.h
    ${LEGACY_DIR}/MidiComposer/PatternGenerator.cpp
    ${LEGACY_DIR}/MidiComposer/PatternGenerator.h
)

target_link_libraries(CompositionModule PUBLIC
    DSGNRGCore
    juce::juce_audio_processors
)

# AI Module
add_library(AIModule STATIC
    ${MODULES_DIR}/AI/AIModule.h
    ${MODULES_DIR}/AI/AIModule.cpp
    ${LEGACY_DIR}/AI/PythonBridge.cpp
    ${LEGACY_DIR}/AI/PythonBridge.h
)

target_link_libraries(AIModule PUBLIC
    DSGNRGCore
    juce::juce_audio_processors
)

# Reaper Module
add_library(ReaperModule STATIC
    ${MODULES_DIR}/DAW/ReaperModule.h
    ${MODULES_DIR}/DAW/ReaperModule.cpp
    ${LEGACY_DIR}/ReaperIntegration/ReaperInterface.cpp
    ${LEGACY_DIR}/ReaperIntegration/ReaperInterface.h
)

target_link_libraries(ReaperModule PUBLIC
    DSGNRGCore
    juce::juce_audio_devices
    juce::juce_audio_processors
)

# UI Module
add_library(UIModule STATIC
    ${MODULES_DIR}/UI/UIModule.h
    ${MODULES_DIR}/UI/UIModule.cpp
    ${LEGACY_DIR}/PluginEditor.cpp
    ${LEGACY_DIR}/PluginEditor.h
)

target_link_libraries(UIModule PUBLIC
    DSGNRGCore
    juce::juce_gui_basics
    juce::juce_gui_extra
)

# Utilities
add_library(DSGNRGUtils STATIC
    ${LEGACY_DIR}/Utils/MidiUtilities.cpp
    ${LEGACY_DIR}/Utils/MidiUtilities.h
)

target_link_libraries(DSGNRGUtils PUBLIC
    dsgnrg_dsp_flags
    juce::juce_audio_basics
    juce::juce_core
)

target_include_directories(DSGNRGUtils PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}/Source/JuceLibraryCode
)

# Main plugin with modular architecture
juce_add_plugin(DSGNRGMidiComposer
    COMPANY_NAME "DSGNRG"
    PLUGIN_MANUFACTURER_CODE Dsgn
    PLUGIN_CODE Dnb2
    FORMATS VST3 AU Standalone
    PRODUCT_NAME "NeuroMod"
    IS_SYNTH TRUE
    NEEDS_MIDI_INPUT TRUE
    NEEDS_MIDI_OUTPUT TRUE
    IS_MIDI_EFFECT FALSE
    EDITOR_WANTS_KEYBOARD_FOCUS TRUE
    NEEDS_WEBVIEW2 TRUE
    COPY_PLUGIN_AFTER_BUILD FALSE
)

# Main plugin sources (now just the modular processor)
target_sources(DSGNRGMidiComposer
    PRIVATE
        Source/PluginProcessor.cpp
        Source/PluginProcessor.h
        Source/Export/OfflineRenderer.cpp
        Source/Export/OfflineRenderer.h
)

# Link all modules to main plugin
target_link_libraries(DSGNRGMidiComposer
    PUBLIC
        DSGNRGCore
        CompositionModule
        AIModule
        ReaperModule
        UIModule
        DSGNRGUtils
    PRIVATE
        juce::juce_audio_basics
        juce::juce_audio_devices
        juce::juce_audio_formats
        juce::juce_audio_plugin_client
        juce::juce_audio_processors
        juce::juce_audio_utils
        juce::juce_dsp
        juce::juce_core
        juce::juce_data_structures
        juce::juce_events
        juce::juce_graphics
        juce::juce_gui_basics
        juce::juce_gui_extra
    PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_lto_flags
        juce::juce_recommended_warning_flags
)

# Include directories for modular system
target_include_directories(DSGNRGMidiComposer
    PRIVATE
        Source
        Source/Core
        Source/Modules
        Source/MidiComposer
        Source/ReaperIntegration  
        Source/AI
        Source/Utils
        Source/Export
        Source/Headless
        ${CMAKE_CURRENT_SOURCE_DIR}/build/packages/Microsoft.Web.WebView2/build/native/include
)

# ==============================================================================
# Headless Core Audio Engine Static Library (dsgnrg_engine)
# Zero GUI dependencies, zero WebView2 dependencies, zero Python runtime links
# ==============================================================================
add_library(dsgnrg_engine STATIC
    Source/PluginProcessor.cpp
    Source/PluginProcessor.h
    Source/Export/OfflineRenderer.cpp
    Source/Export/OfflineRenderer.h
    Source/Headless/dsgnrg_engine_c.cpp
    Source/Headless/dsgnrg_engine_c.h
    Source/Headless/HeadlessDaemon.cpp
    Source/Headless/HeadlessDaemon.h
)

target_include_directories(dsgnrg_engine PUBLIC
    Source
    Source/Core
    Source/Modules
    Source/MidiComposer
    Source/ReaperIntegration
    Source/AI
    Source/Utils
    Source/Export
    Source/Headless
    Source/JuceLibraryCode
)

target_link_libraries(dsgnrg_engine PUBLIC
    DSGNRGCore
    CompositionModule
    AIModule
    ReaperModule
    DSGNRGUtils
    juce::juce_core
    juce::juce_events
    juce::juce_data_structures
    juce::juce_audio_basics
    juce::juce_audio_processors
    juce::juce_audio_formats
    juce::juce_dsp
    juce::juce_osc
)

target_compile_definitions(dsgnrg_engine PUBLIC
    DSGNRG_HEADLESS=1
    DSGNRG_STATIC_LIB=1
    JUCE_WEB_BROWSER=0
    JUCE_USE_CURL=0
    JUCE_USE_MP3AUDIOFORMAT=1
    $<$<BOOL:${WIN32}>:JUCE_USE_WINDOWS_MEDIA_FORMAT=1>
)

# ==============================================================================
# Standalone CLI Executable (dsgnrg-cli)
# ==============================================================================
add_executable(dsgnrg-cli
    Source/Headless/CliMain.cpp
)

target_link_libraries(dsgnrg-cli PRIVATE
    dsgnrg_engine
    juce::juce_core
    juce::juce_events
    juce::juce_audio_basics
    juce::juce_audio_processors
    juce::juce_audio_formats
    juce::juce_dsp
)

target_include_directories(dsgnrg-cli PRIVATE
    Source
    Source/Headless
    Source/JuceLibraryCode
)

target_compile_definitions(dsgnrg-cli PRIVATE
    DSGNRG_STATIC_LIB=1
)

# ==============================================================================
# Isolated Out-of-Process Plugin Scanner & Self-Test Utility
# ==============================================================================
add_executable(NeuroModPluginScanner
    Source/Host/PluginScannerMain.cpp
)

target_include_directories(NeuroModPluginScanner PRIVATE
    Source
    Source/Core
)

target_link_libraries(NeuroModPluginScanner PRIVATE
    dsgnrg_dsp_flags
    juce::juce_core
    juce::juce_events
    juce::juce_data_structures
    juce::juce_audio_basics
    juce::juce_audio_formats
    juce::juce_audio_processors
    juce::juce_graphics
    juce::juce_gui_basics
)

target_compile_definitions(NeuroModPluginScanner PRIVATE
    JUCE_STANDALONE_APPLICATION=1
    JUCE_WEB_BROWSER=0
    JUCE_USE_CURL=0
    JUCE_PLUGINHOST_VST3=1
    JUCE_PLUGINHOST_AU=1
    JUCE_PLUGINHOST_LV2=1
    JUCE_DISPLAY_SPLASH_SCREEN=0
    JUCE_REPORT_APP_USAGE=0
)

# Compiler definitions with modular features
target_compile_definitions(DSGNRGMidiComposer
    PUBLIC
        JUCE_WEB_BROWSER=1
        JUCE_USE_WIN_WEBVIEW2=1
        JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1
        JUCE_USE_CURL=0
        JUCE_VST3_CAN_REPLACE_VST2=0
        JUCE_PLUGINHOST_VST3=1
        JUCE_PLUGINHOST_AU=1
        JUCE_PLUGINHOST_LV2=1
        JUCE_USE_MP3AUDIOFORMAT=1
        $<$<BOOL:${WIN32}>:JUCE_USE_WINDOWS_MEDIA_FORMAT=1>
        JUCE_DISPLAY_SPLASH_SCREEN=0
        JUCE_REPORT_APP_USAGE=0
        DSGNRG_VERSION_MAJOR=${PROJECT_VERSION_MAJOR}
        DSGNRG_VERSION_MINOR=${PROJECT_VERSION_MINOR}
        DSGNRG_VERSION_PATCH=${PROJECT_VERSION_PATCH}
        DSGNRG_MODULAR_ARCHITECTURE=1
)

# Optional Legacy VST2 (.dll / .vst) Plugin Hosting when Steinberg VST2 SDK is supplied
set(VST2_SDK_PATH "" CACHE PATH "Optional path to Steinberg VST2 SDK (containing pluginterfaces/vst2.x/aeffectx.h)")
if(VST2_SDK_PATH AND EXISTS "${VST2_SDK_PATH}/pluginterfaces/vst2.x/aeffectx.h")
    message(STATUS "Enabling Legacy VST2 Plugin Hosting using SDK: ${VST2_SDK_PATH}")
    juce_set_vst2_sdk_path("${VST2_SDK_PATH}")
    target_compile_definitions(DSGNRGCore PUBLIC JUCE_PLUGINHOST_VST=1)
    target_compile_definitions(DSGNRGMidiComposer PUBLIC JUCE_PLUGINHOST_VST=1)
    target_compile_definitions(NeuroModPluginScanner PRIVATE JUCE_PLUGINHOST_VST=1)
endif()

add_dependencies(DSGNRGMidiComposer NeuroModPluginScanner)

if(TARGET DSGNRGMidiComposer_Standalone)
    add_custom_command(TARGET DSGNRGMidiComposer_Standalone POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
            "$<TARGET_FILE:NeuroModPluginScanner>"
            "$<TARGET_FILE_DIR:DSGNRGMidiComposer_Standalone>/$<TARGET_FILE_NAME:NeuroModPluginScanner>"
        COMMENT "Copying NeuroModPluginScanner next to Standalone executable"
    )
endif()

if(TARGET DSGNRGMidiComposer_VST3)
    add_custom_command(TARGET DSGNRGMidiComposer_VST3 POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
            "$<TARGET_FILE:NeuroModPluginScanner>"
            "$<TARGET_FILE_DIR:DSGNRGMidiComposer_VST3>/$<TARGET_FILE_NAME:NeuroModPluginScanner>"
        COMMENT "Copying NeuroModPluginScanner next to VST3 binary"
    )
endif()

# Development features
if(ENABLE_HOT_RELOAD)
    target_compile_definitions(DSGNRGMidiComposer PRIVATE DSGNRG_ENABLE_HOT_RELOAD=1)
endif()

# Configuration files
configure_file(
    "${CMAKE_CURRENT_SOURCE_DIR}/config/modules.json"
    "${CMAKE_BINARY_DIR}/config/modules.json"
    COPYONLY
)

# Frontend build integration
if(BUILD_FRONTEND)
    # Find Node.js
    find_program(NPM_EXECUTABLE npm)
    if(NPM_EXECUTABLE)
        add_custom_target(frontend-build
            COMMAND ${NPM_EXECUTABLE} run build
            WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/Frontend/Web
            COMMENT "Building React frontend"
        )
        
        add_dependencies(DSGNRGMidiComposer frontend-build)
    endif()
endif()

# Testing
if(ENABLE_TESTING)
    enable_testing()

    add_executable(test_core_headless
        Tests/Verification/test_module_manager_and_headless.cpp
    )
    target_link_libraries(test_core_headless PRIVATE
        dsgnrg_engine
        DSGNRGCore
        juce::juce_core
        juce::juce_events
        juce::juce_audio_basics
        juce::juce_audio_processors
        juce::juce_audio_formats
        juce::juce_dsp
    )
    target_include_directories(test_core_headless PRIVATE
        Source
        Source/Core
        Source/Headless
        Source/JuceLibraryCode
    )
    target_compile_definitions(test_core_headless PRIVATE
        DSGNRG_STATIC_LIB=1
        DSGNRG_HEADLESS=1
    )
    add_test(NAME test_core_headless COMMAND test_core_headless)

    add_executable(test_mixer_and_dsp
        Tests/Verification/test_mixer_and_dsp.cpp
    )
    target_link_libraries(test_mixer_and_dsp PRIVATE
        dsgnrg_engine
        DSGNRGCore
        juce::juce_core
        juce::juce_events
        juce::juce_audio_basics
        juce::juce_audio_processors
        juce::juce_audio_formats
        juce::juce_dsp
    )
    target_include_directories(test_mixer_and_dsp PRIVATE
        Source
        Source/Core
        Source/DSP
        Source/Audio
        Source/Headless
        Source/JuceLibraryCode
    )
    target_compile_definitions(test_mixer_and_dsp PRIVATE
        DSGNRG_STATIC_LIB=1
        DSGNRG_HEADLESS=1
        JUCE_USE_MP3AUDIOFORMAT=1
        $<$<BOOL:${WIN32}>:JUCE_USE_WINDOWS_MEDIA_FORMAT=1>
    )
    add_test(NAME test_mixer_and_dsp COMMAND test_mixer_and_dsp)

    # ARCH-P12-004: Mandatory 4-Second Headless Audio-Contract Regression Test (Zero UI headers)
    add_executable(test_headless_audio_contract
        Tests/Verification/test_headless_audio_contract.cpp
    )
    target_link_libraries(test_headless_audio_contract PRIVATE
        dsgnrg_engine
        DSGNRGCore
        juce::juce_core
        juce::juce_events
        juce::juce_data_structures
        juce::juce_audio_basics
        juce::juce_audio_processors
        juce::juce_audio_formats
        juce::juce_dsp
    )
    target_include_directories(test_headless_audio_contract PRIVATE
        Source
        Source/Core
        Source/DSP
        Source/Audio
        Source/JuceLibraryCode
    )
    target_compile_definitions(test_headless_audio_contract PRIVATE
        DSGNRG_STATIC_LIB=1
        DSGNRG_HEADLESS=1
        JUCE_USE_MP3AUDIOFORMAT=1
        $<$<BOOL:${WIN32}>:JUCE_USE_WINDOWS_MEDIA_FORMAT=1>
    )
    add_test(NAME test_headless_audio_contract COMMAND test_headless_audio_contract)
endif()

# Development targets
if(CMAKE_BUILD_TYPE STREQUAL "Debug")
    # Development server for frontend
    if(NPM_EXECUTABLE)
        add_custom_target(dev-server
            COMMAND ${NPM_EXECUTABLE} run dev
            WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/Frontend/Web
            COMMENT "Starting development server for frontend"
        )
    endif()
endif()