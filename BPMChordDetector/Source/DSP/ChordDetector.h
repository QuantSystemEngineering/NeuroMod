/*
  ==============================================================================

    Chord Detector - BSD/MIT-compliant pitch tracking and chord recognition
    
    DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License
    
    Uses YIN algorithm for pitch tracking and chroma vector analysis
    for chord template matching.

  ==============================================================================
*/

#pragma once

#include <JuceHeader.h>
#include <array>
#include <vector>
#include <map>

//==============================================================================
/**
 * Real-time chord detector using pitch tracking and template matching.
 * 
 * Algorithm overview:
 * 1. YIN algorithm for fundamental frequency estimation
 * 2. Chroma vector calculation from harmonic content
 * 3. Chord template matching using correlation
 * 4. Confidence estimation based on match quality
 * 
 * All algorithms are original implementations based on published research.
 */
class ChordDetector
{
public:
    ChordDetector();
    ~ChordDetector();

    //==============================================================================
    void prepare(double sampleRate, int maxBlockSize);
    void reset();
    
    /**
     * Process audio samples and return detected chord name.
     * @param samples Pointer to audio samples (mono)
     * @param numSamples Number of samples to process
     * @return Detected chord name, or "No Chord" if no reliable chord detected
     */
    juce::String processSamples(const float* samples, int numSamples);
    
    /**
     * Get confidence level of current chord detection (0.0 to 1.0)
     */
    float getConfidence() const noexcept { return currentConfidence; }
    
    /**
     * Get the current chord without processing new samples
     */
    juce::String getCurrentChord() const { return currentChordName; }

    //==============================================================================
    // Configuration parameters
    void setSensitivity(float sensitivity); // 0.0 to 1.0
    void setPitchRange(float minFreq, float maxFreq);

private:
    //==============================================================================
    // Audio analysis parameters
    double sampleRate { 44100.0 };
    int blockSize { 512 };
    
    // YIN algorithm parameters
    static constexpr int yinBufferSize = 2048;
    static constexpr int yinHalfBufferSize = yinBufferSize / 2;
    static constexpr float yinThreshold = 0.15f;
    
    // Chroma analysis parameters
    static constexpr int chromaBins = 12; // 12 semitones
    static constexpr int harmonicsToConsider = 6;
    
    // Circular buffer for audio input
    juce::AudioBuffer<float> inputBuffer;
    int inputBufferWritePosition { 0 };
    
    // YIN algorithm buffers
    std::array<float, yinBufferSize> yinBuffer;
    std::array<float, yinHalfBufferSize> differenceFunction;
    std::array<float, yinHalfBufferSize> cumulativeDifference;
    
    // Chroma analysis
    struct ChromaAnalyzer
    {
        std::array<float, chromaBins> chromaVector;
        std::array<float, chromaBins> smoothedChroma;
        float chromaSmoothingFactor { 0.3f };
        
        void reset()
        {
            std::fill(chromaVector.begin(), chromaVector.end(), 0.0f);
            std::fill(smoothedChroma.begin(), smoothedChroma.end(), 0.0f);
        }
    } chromaAnalyzer;
    
    // Chord templates (major, minor, diminished, augmented, etc.)
    struct ChordTemplate
    {
        juce::String name;
        std::array<float, chromaBins> pattern;
        float weight; // Importance/likelihood of this chord
        
        ChordTemplate(const juce::String& chordName, const std::vector<int>& notes, float w = 1.0f)
            : name(chordName), weight(w)
        {
            std::fill(pattern.begin(), pattern.end(), 0.0f);
            for (int note : notes)
            {
                if (note >= 0 && note < chromaBins)
                    pattern[note] = 1.0f;
            }
        }
    };
    
    std::vector<ChordTemplate> chordTemplates;
    
    // State variables
    float currentPitch { 0.0f };
    juce::String currentChordName { "No Chord" };
    float currentConfidence { 0.0f };
    int frameCounter { 0 };
    
    // Configuration
    float sensitivity { 0.75f };
    float minFrequency { 80.0f };  // Lowest guitar string (E2)
    float maxFrequency { 2000.0f }; // Upper harmonics
    
    //==============================================================================
    // Core processing methods
    float performYINAnalysis();
    void calculateDifferenceFunction();
    void calculateCumulativeDifference();
    int findAbsoluteMinimum() const;
    float parabolicInterpolation(int minIndex) const;
    
    void updateChromaVector(float fundamentalFreq);
    juce::String matchChordTemplate() const;
    float calculateTemplateCorrelation(const ChordTemplate& chordTemplate) const;
    
    // Utility methods
    void initializeChordTemplates();
    float frequencyToChroma(float frequency) const;
    void smoothChromaVector();
    
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(ChordDetector)
};