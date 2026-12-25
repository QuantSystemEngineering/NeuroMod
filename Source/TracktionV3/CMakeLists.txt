cmake_minimum_required(VERSION 3.22)
project(NeuroModV3_Tracktion VERSION 3.0.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

get_filename_component(REPO_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../.." ABSOLUTE)
set(TE_ROOT "${REPO_ROOT}/third_party/tracktion_engine")
set(JUCE_WEBVIEW2_PACKAGE_LOCATION "${REPO_ROOT}/build/packages" CACHE PATH "Path to WebView2 package")

# Use Tracktion Engine's own pinned JUCE submodule
add_subdirectory("${TE_ROOT}/modules/juce" "${CMAKE_BINARY_DIR}/juce" EXCLUDE_FROM_ALL)
add_subdirectory("${TE_ROOT}/modules" "${CMAKE_BINARY_DIR}/tracktion_modules" EXCLUDE_FROM_ALL)

juce_add_gui_app(NeuroModV3_Tracktion
    PRODUCT_NAME "NeuroMod v3.21"
    COMPANY_NAME "DSGNRG"
    VERSION 3.21.0
    NEEDS_WEBVIEW2 TRUE
)

juce_generate_juce_header(NeuroModV3_Tracktion)

target_sources(NeuroModV3_Tracktion PRIVATE
    NeuroModV3Main.cpp
)

target_include_directories(NeuroModV3_Tracktion PRIVATE
    "${REPO_ROOT}/Source"
    "${REPO_ROOT}/build/packages/Microsoft.Web.WebView2/build/native/include"
)

target_compile_features(NeuroModV3_Tracktion PRIVATE cxx_std_20)

target_compile_definitions(NeuroModV3_Tracktion PRIVATE
    JUCE_WEB_BROWSER=1
    JUCE_USE_WIN_WEBVIEW2=1
    JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1
    JUCE_USE_CURL=0
    JUCE_VST3_CAN_REPLACE_VST2=0
    JUCE_PLUGINHOST_VST3=1
    JUCE_PLUGINHOST_LV2=1
    JUCE_USE_MP3AUDIOFORMAT=1
    $<$<BOOL:${WIN32}>:JUCE_USE_WINDOWS_MEDIA_FORMAT=1>
)

# Optional Legacy VST2 (.dll / .vst) Plugin Hosting when Steinberg VST2 SDK is supplied
set(VST2_SDK_PATH "" CACHE PATH "Optional path to Steinberg VST2 SDK (containing pluginterfaces/vst2.x/aeffectx.h)")
if(VST2_SDK_PATH AND EXISTS "${VST2_SDK_PATH}/pluginterfaces/vst2.x/aeffectx.h")
    message(STATUS "NeuroMod v3: Enabling Legacy VST2 Plugin Hosting using SDK: ${VST2_SDK_PATH}")
    juce_set_vst2_sdk_path("${VST2_SDK_PATH}")
    target_compile_definitions(NeuroModV3_Tracktion PRIVATE JUCE_PLUGINHOST_VST=1)
endif()

target_link_libraries(NeuroModV3_Tracktion PRIVATE
    tracktion::tracktion_engine
    tracktion::tracktion_graph
    juce::juce_gui_extra
    juce::juce_audio_utils
)

# Headless V3 4-Second Audio & MAGDA-Style DSL Contract Test
juce_add_console_app(test_v3_headless_contract
    PRODUCT_NAME "test_v3_headless_contract"
    COMPANY_NAME "DSGNRG"
    VERSION 3.0.0
)

juce_generate_juce_header(test_v3_headless_contract)

target_sources(test_v3_headless_contract PRIVATE
    Tests/test_v3_headless_contract.cpp
)

target_include_directories(test_v3_headless_contract PRIVATE
    "${REPO_ROOT}/Source"
)

target_compile_features(test_v3_headless_contract PRIVATE cxx_std_20)

target_compile_definitions(test_v3_headless_contract PRIVATE
    JUCE_WEB_BROWSER=0
    JUCE_USE_CURL=0
    JUCE_PLUGINHOST_VST3=1
    JUCE_PLUGINHOST_LV2=1
    JUCE_USE_MP3AUDIOFORMAT=1
    $<$<BOOL:${WIN32}>:JUCE_USE_WINDOWS_MEDIA_FORMAT=1>
)

target_link_libraries(test_v3_headless_contract PRIVATE
    tracktion::tracktion_engine
    tracktion::tracktion_graph
    juce::juce_audio_utils
)
