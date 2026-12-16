# DSGNRG DNB MIDI Composer - Copilot Instructions

This is a C++ JUCE framework project for creating an intelligent MIDI composition system that integrates with Reaper DAW.

## Project Architecture
- **Primary Language**: C++ with JUCE Framework
- **Plugin Format**: VST3/AU for Reaper integration  
- **AI Integration**: Python embedding for machine learning models
- **Build System**: CMake with JUCE modules
- **Target Platform**: Cross-platform (Windows, macOS, Linux)

## Key Components
- MIDI composition engine with music theory
- Real-time Reaper DAW integration
- AI-powered algorithmic composition
- Python scripting bridge for dynamic algorithms
- Professional audio plugin interface

## Development Guidelines
- Use JUCE best practices for audio plugins
- Implement real-time safe audio processing
- Follow modern C++ standards (C++17/20)
- Integrate Python for AI/ML capabilities
- Maintain low-latency performance for live use

## Project Status
✅ **Step 1: JUCE project structure created**
✅ **Step 2: Core MIDI composition engine implemented**  
✅ **Step 3: Python scripting bridge integrated**
✅ **Step 4: Reaper integration layer created**
✅ **Step 5: Professional GUI interface built**
⚠️ **Step 6: Ready for AI/ML model integration**

## Next Steps
- Install JUCE framework: `git clone https://github.com/juce-framework/JUCE.git`
- Run build script: `build.bat` (Windows) or configure CMake manually
- Load AI models in `Models/dnb_generator.py`
- Test Reaper integration via VST3 plugin