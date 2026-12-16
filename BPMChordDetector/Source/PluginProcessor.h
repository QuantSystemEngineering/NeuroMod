/*
  ==============================================================================

  DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License
    
  Spectral BPM detection plugin focused on DJ-grade tempo tracking.

  ==============================================================================
*/

#pragma once

#include <JuceHeader.h>
#include <memory>

#include "DSP/BPMDetector.h"

//==============================================================================
/**
 * Main audio processor class for the simplified BPM detector plugin.
 *
 * Features:
 * - Real-time BPM estimation using an energy-based onset tracker
 * - Minimal state exposed to the UI (BPM, confidence, sensitivity)
 * - Thread-safe parameter access for UI interactions
 */
class BPMChordDetectorProcessor : public juce::AudioProcessor
{
public:
    //==============================================================================
    BPMChordDetectorProcessor();
    ~BPMChordDetectorProcessor() override;

    //==============================================================================
    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override;

   #ifndef JucePlugin_PreferredChannelConfigurations
    bool isBusesLayoutSupported (const BusesLayout& layouts) const override;
   #endif

    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    //==============================================================================
    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override;

    //==============================================================================
    const juce::String getName() const override;

    bool acceptsMidi() const override;
    bool producesMidi() const override;
    bool isMidiEffect() const override;
    double getTailLengthSeconds() const override;

    //==============================================================================
    int getNumPrograms() override;
    int getCurrentProgram() override;
    void setCurrentProgram (int index) override;
    const juce::String getProgramName (int index) override;
    void changeProgramName (int index, const juce::String& newName) override;

    //==============================================================================
    void getStateInformation (juce::MemoryBlock& destData) override;
    void setStateInformation (const void* data, int sizeInBytes) override;

    //==============================================================================
    // Public interface for UI
    float getCurrentBPM() const noexcept { return currentBPM.load(); }
    float getConfidenceLevel() const noexcept { return confidenceLevel.load(); }

    // Analysis Control
    bool isAnalysisEnabled() const noexcept { return analysisEnabled.load(); }
    void setAnalysisEnabled(bool enabled);
    void resetAnalysisState();

    // Sensitivity Control
    float getSensitivity() const noexcept { return sensitivity.load(); }
    void setSensitivity(float newSensitivity);

    // BPM and Beat Markers
    const std::vector<int>& getBeatMarkers() const { return beatMarkers; }

    //==============================================================================
    void provideWaveformData(juce::AudioBuffer<float>& buffer);
    void provideBeatMarkers(const std::vector<int>& markers);

    // Synchronize with host tempo
    void syncWithHostTempo(bool enable);

    // Set BPM value
    void setBPM(float bpm);

    // Set filter type
    enum class FilterType { LowPass, HighPass, BandPass };
    void setFilterType(FilterType type);

    // Check if a beat is detected
    bool isBeatDetected() const;

    // Retrieve waveform data
    juce::AudioBuffer<float> getWaveform() const;
    const juce::AudioBuffer<float>& getWaveformBuffer() const noexcept { return waveformBuffer; }

private:
    //==============================================================================
    // DSP Components
    std::unique_ptr<BPMDetector> bpmDetector;
    
    // Thread-safe state variables
    std::atomic<float> currentBPM { 0.0f };
    std::atomic<float> confidenceLevel { 0.0f };
    std::atomic<bool> analysisEnabled { true };
    std::atomic<float> sensitivity { 0.75f };
    juce::AudioBuffer<float> monoAnalysisBuffer;
    juce::AudioBuffer<float> waveformBuffer;
    std::vector<int> beatMarkers;
    
    // Audio analysis parameters
    double sampleRate { 44100.0 };
    int blockSize { 512 };

    //==============================================================================
    void clearAnalysisOutputs();

    //==============================================================================
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (BPMChordDetectorProcessor)
};