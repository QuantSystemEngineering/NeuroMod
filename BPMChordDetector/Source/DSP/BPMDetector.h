/*
  ==============================================================================

  Spectral BPM Detector

  Performs multi-stage BPM estimation using spectral flux onsets
  and autocorrelation-based tempo tracking.

  ==============================================================================
*/

#pragma once

#include <JuceHeader.h>
#include <vector>
#include <deque>

/**
 * Spectral-temporal BPM detector with FFT-based onset extraction and
 * comb-weighted autocorrelation tempo tracking.
 */
class BPMDetector
{
public:
    BPMDetector() = default;
    ~BPMDetector() = default;

    void prepare(double newSampleRate, int maxBlockSize);
    void reset();

    float processSamples(const float* samples, int numSamples);

    float getCurrentBPM() const noexcept { return currentBPM; }
    float getConfidence() const noexcept { return currentConfidence; }

    void setSensitivity(float newSensitivity);

    void captureWaveform(const float* samples, int numSamples);
    const std::deque<float>& getWaveform() const;
    const std::vector<int>& getBeatMarkers() const;
    void markBeat(int sampleIndex);

private:
    void processFrame();
    void storeOnset(float strength);
  void updateConfidence();
    void computeTempoEstimate();
    float getHistoryValue(int relativeIndex) const;

    double sampleRate { 44100.0 };
    float sensitivity { 0.6f };

    static constexpr float minSupportedBpm = 40.0f;
    static constexpr float maxSupportedBpm = 220.0f;
    static constexpr int fftOrder = 11;                    // 2048 point FFT
    static constexpr int fftSize = 1 << fftOrder;
    static constexpr int hopSize = fftSize / 4;            // 512 sample hop
    static constexpr int historySize = 1024;               // frames of onset history
    static constexpr int analysisWindowFrames = 768;       // frames considered for tempo

    juce::dsp::FFT fft { fftOrder };
    juce::HeapBlock<float> fftBuffer;
    juce::HeapBlock<float> window;
    juce::HeapBlock<float> magnitudeBuffer;
    juce::HeapBlock<float> previousMagnitude;

    std::vector<float> circularBuffer;
    int fifoWriteIndex { 0 };
    int fifoCount { 0 };
    int fifoCapacity { 0 };
    int samplesSinceFrame { 0 };

    std::vector<float> onsetHistory;
    int historyWriteIndex { 0 };
    int framesStored { 0 };

    float framesPerSecond { 0.0f };
    int minLagFrames { 1 };
    int maxLagFrames { 1 };
    int lastDetectedLag { 0 };

    float currentBPM { 0.0f };
    float currentConfidence { 0.0f };

    float fluxMean { 0.0f };
    float fluxVariance { 0.0f };
    float bpmSmoothing { 0.18f };

    static constexpr float fluxAveraging = 0.04f;
    static constexpr float confidenceSmoothing = 0.25f;

    bool beatLightState = false; // Tracks beat light state

    void toggleBeatLight(); // Toggles beat light
    void syncWithHostTempo(float hostTempo); // Syncs BPM with host tempo

    std::deque<float> waveformBuffer;
    std::vector<int> beatMarkers;

    static constexpr size_t maxWaveformSize = 44100 * 10; // 10 seconds at 44.1kHz
    static constexpr size_t maxBeatMarkers = 100;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(BPMDetector)
};