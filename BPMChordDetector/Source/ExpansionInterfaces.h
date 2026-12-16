/*
  ==============================================================================

    Future Expansion Interfaces
    
    DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License
    
    This file defines interfaces for future plugin expansions:
    - MIDI output capabilities
    - DAW transport synchronization
    - Chord progression history
    - Advanced analysis features

  ==============================================================================
*/

#pragma once

#include <JuceHeader.h>
#include <vector>
#include <memory>
#include <functional>

namespace ExpansionInterfaces
{

//==============================================================================
/**
 * Interface for MIDI output functionality
 * Future implementation will allow sending detected chords as MIDI notes
 */
class IMidiOutputHandler
{
public:
    virtual ~IMidiOutputHandler() = default;
    
    // MIDI output configuration
    virtual void setMidiOutputEnabled(bool enabled) = 0;
    virtual bool isMidiOutputEnabled() const = 0;
    
    // Chord-to-MIDI conversion settings
    virtual void setChordVoicing(int voicing) = 0; // 0=root position, 1=first inversion, etc.
    virtual void setOctave(int octave) = 0;        // MIDI octave (C4 = 60)
    virtual void setVelocity(int velocity) = 0;    // MIDI velocity 1-127
    
    // Send detected chord as MIDI notes
    virtual void sendChordAsMidi(const juce::String& chordName, float confidence) = 0;
    
    // MIDI note management
    virtual void stopAllMidiNotes() = 0;
    virtual void sustainCurrentChord(bool sustain) = 0;
};

//==============================================================================
/**
 * Interface for DAW synchronization features
 * Future implementation will sync BPM detection with host transport
 */
class IDAWSyncHandler
{
public:
    virtual ~IDAWSyncHandler() = default;
    
    // Transport sync configuration
    virtual void setTransportSyncEnabled(bool enabled) = 0;
    virtual bool isTransportSyncEnabled() const = 0;
    
    // BPM sync with host
    virtual void syncBPMWithHost(bool sync) = 0;
    virtual bool isBPMSyncedWithHost() const = 0;
    
    // Transport state callbacks
    virtual void onTransportStarted() = 0;
    virtual void onTransportStopped() = 0;
    virtual void onTransportPositionChanged(double positionInSeconds) = 0;
    
    // Quantization settings
    virtual void setQuantization(int subdivision) = 0; // 1=quarter, 2=eighth, 4=sixteenth
    virtual int getQuantization() const = 0;
    
    // Send tempo changes to host (if supported)
    virtual void suggestTempoToHost(float bpm, float confidence) = 0;
};

//==============================================================================
/**
 * Interface for chord progression analysis and history
 * Future implementation will track and analyze chord sequences
 */
class IChordProgressionAnalyzer
{
public:
    struct ChordEvent
    {
        juce::String chordName;
        double timestamp;
        float confidence;
        double durationSeconds;
    };
    
    using ChordProgression = std::vector<ChordEvent>;
    using ProgressionCallback = std::function<void(const ChordProgression&)>;
    
    virtual ~IChordProgressionAnalyzer() = default;
    
    // History management
    virtual void setHistoryEnabled(bool enabled) = 0;
    virtual bool isHistoryEnabled() const = 0;
    virtual void clearHistory() = 0;
    
    // Progression tracking
    virtual void addChordToHistory(const juce::String& chord, float confidence) = 0;
    virtual ChordProgression getRecentProgression(int numChords) const = 0;
    virtual ChordProgression getProgressionInTimeRange(double startTime, double endTime) const = 0;
    
    // Analysis features
    virtual juce::String detectKey(const ChordProgression& progression) const = 0;
    virtual juce::StringArray suggestNextChords(const ChordProgression& progression) const = 0;
    virtual float calculateProgressionComplexity(const ChordProgression& progression) const = 0;
    
    // Event callbacks
    virtual void setProgressionCallback(ProgressionCallback callback) = 0;
    virtual void onProgressionDetected(const ChordProgression& progression) = 0;
};

//==============================================================================
/**
 * Interface for advanced analysis features
 * Future implementation will provide enhanced music theory analysis
 */
class IAdvancedAnalyzer
{
public:
    struct AnalysisResult
    {
        juce::String detectedKey;
        juce::String timeSignature;
        float rhythmicComplexity;
        float harmonicComplexity;
        juce::StringArray scaleNotes;
        juce::String mode; // major, minor, dorian, etc.
    };
    
    virtual ~IAdvancedAnalyzer() = default;
    
    // Key detection
    virtual void setKeyDetectionEnabled(bool enabled) = 0;
    virtual bool isKeyDetectionEnabled() const = 0;
    virtual juce::String getCurrentKey() const = 0;
    virtual float getKeyConfidence() const = 0;
    
    // Time signature detection
    virtual void setTimeSigDetectionEnabled(bool enabled) = 0;
    virtual bool isTimeSigDetectionEnabled() const = 0;
    virtual juce::String getCurrentTimeSignature() const = 0;
    
    // Scale/mode analysis
    virtual juce::StringArray getScaleNotes(const juce::String& key) const = 0;
    virtual juce::String detectMode(const juce::StringArray& notes) const = 0;
    
    // Complexity metrics
    virtual float calculateRhythmicComplexity() const = 0;
    virtual float calculateHarmonicComplexity() const = 0;
    
    // Full analysis
    virtual AnalysisResult performFullAnalysis() const = 0;
};

//==============================================================================
/**
 * Main expansion interface that coordinates all future features
 * This is the primary interface for enabling/disabling expansions
 */
class IExpansionCoordinator
{
public:
    virtual ~IExpansionCoordinator() = default;
    
    // Expansion module management
    virtual void registerMidiHandler(std::unique_ptr<IMidiOutputHandler> handler) = 0;
    virtual void registerDAWSync(std::unique_ptr<IDAWSyncHandler> handler) = 0;
    virtual void registerProgressionAnalyzer(std::unique_ptr<IChordProgressionAnalyzer> analyzer) = 0;
    virtual void registerAdvancedAnalyzer(std::unique_ptr<IAdvancedAnalyzer> analyzer) = 0;
    
    // Module access
    virtual IMidiOutputHandler* getMidiHandler() const = 0;
    virtual IDAWSyncHandler* getDAWSync() const = 0;
    virtual IChordProgressionAnalyzer* getProgressionAnalyzer() const = 0;
    virtual IAdvancedAnalyzer* getAdvancedAnalyzer() const = 0;
    
    // Global expansion settings
    virtual void setExpansionEnabled(const juce::String& expansionName, bool enabled) = 0;
    virtual bool isExpansionEnabled(const juce::String& expansionName) const = 0;
    virtual juce::StringArray getAvailableExpansions() const = 0;
    virtual juce::StringArray getEnabledExpansions() const = 0;
    
    // Configuration persistence
    virtual void saveExpansionConfig() = 0;
    virtual void loadExpansionConfig() = 0;
};

//==============================================================================
/**
 * Factory class for creating expansion implementations
 * Future versions will instantiate concrete implementations
 */
class ExpansionFactory
{
public:
    // Create null implementations for interface compatibility
    static std::unique_ptr<IMidiOutputHandler> createNullMidiHandler();
    static std::unique_ptr<IDAWSyncHandler> createNullDAWSync();
    static std::unique_ptr<IChordProgressionAnalyzer> createNullProgressionAnalyzer();
    static std::unique_ptr<IAdvancedAnalyzer> createNullAdvancedAnalyzer();
    static std::unique_ptr<IExpansionCoordinator> createExpansionCoordinator();
    
    // Future: Create full implementations
    // static std::unique_ptr<IMidiOutputHandler> createMidiHandler();
    // static std::unique_ptr<IDAWSyncHandler> createDAWSync();
    // etc.
    
private:
    ExpansionFactory() = default;
};

} // namespace ExpansionInterfaces