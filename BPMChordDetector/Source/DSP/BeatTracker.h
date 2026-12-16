/*
  ============================================================================== 

    Beat Tracker - Adaptive beat grid tracking for tempo estimation

    DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod

    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#pragma once

#include <JuceHeader.h>
#include <deque>
#include <vector>

/**
 * Maintains a beat-aligned tempo hypothesis using onset events.
 *
 * The tracker keeps a small pool of tempo hypotheses updated by incoming
 * onset events. Each hypothesis models tempo (BPM) and beat phase. Scores are
 * updated when onsets align with the predicted beat grid and decayed otherwise.
 * The strongest hypothesis exposes the current tempo and confidence values.
 */
class BeatTracker
{
public:
    BeatTracker() = default;
    ~BeatTracker() = default;

    void prepare(double sampleRateIn);
    void reset();

    struct OnsetEvent
    {
        double timeSeconds { 0.0 };
        float strength { 0.0f };
    };

    void addOnset(double timeSeconds, float strength);

    float getTempoBpm() const noexcept { return currentTempoBpm; }
    float getConfidence() const noexcept { return currentConfidence; }
    double getLastBeatTime() const noexcept { return lastBeatTime; }
    bool hasTempo() const noexcept { return currentTempoBpm > 0.0f && currentConfidence > 0.1f; }

private:
    struct TempoHypothesis
    {
        float tempoBpm { 0.0f };
        double anchorTime { 0.0 };
        double lastUpdateTime { 0.0 };
        double lastBeatTime { 0.0 };
        float score { 0.0f };
        int consecutiveHits { 0 };
        int missedBeats { 0 };
    };

    void spawnHypotheses(const OnsetEvent& newOnset);
    void addHypothesisCandidate(float tempo, double anchorTime, const OnsetEvent& driveOnset, float weight);
    void updateHypotheses(const OnsetEvent& newOnset);
    void pruneHypotheses(double currentTime);
    void selectBestHypothesis();

    float clampTempo(float bpm) const noexcept
    {
        return juce::jlimit(minTempoBpm, maxTempoBpm, bpm);
    }

    double sampleRate { 44100.0 };
    float minTempoBpm { 60.0f };
    float maxTempoBpm { 200.0f };
    float phaseToleranceSeconds { 0.1f };
    float scoreDecay { 0.94f };
    float missPenalty { 0.85f };
    float spawnScore { 0.35f };
    float maxScore { 2.0f };

    std::deque<OnsetEvent> recentOnsets;
    static constexpr size_t maxRecentOnsets = 64;
    static constexpr double maxOnsetAgeSeconds = 12.0;

    std::vector<TempoHypothesis> hypotheses;
    static constexpr size_t maxHypotheses = 12;

    float currentTempoBpm { 0.0f };
    float currentConfidence { 0.0f };
    double lastBeatTime { 0.0 };
};
