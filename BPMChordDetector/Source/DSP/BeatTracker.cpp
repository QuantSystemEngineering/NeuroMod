/*
  ============================================================================== 

    Beat Tracker Implementation

    DSGNRG BPM & Chord Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod

    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#include "BeatTracker.h"
#include <algorithm>
#include <cmath>

namespace
{
    constexpr double kMinimumIntervalSeconds = 0.3;   // 200 BPM upper bound
    constexpr double kMaximumIntervalSeconds = 1.0;   // 60 BPM lower bound
    constexpr double kInactivityPruneSeconds = 2.5;

    float normaliseStrength(float strength)
    {
        if (strength <= 0.0f)
            return 0.0f;

        constexpr float maxExpected = 4.0f;
        return juce::jlimit(0.0f, 1.0f, strength / maxExpected);
    }
}

void BeatTracker::prepare(double sampleRateIn)
{
    sampleRate = juce::jmax(1.0, sampleRateIn);
    reset();
}

void BeatTracker::reset()
{
    recentOnsets.clear();
    hypotheses.clear();
    currentTempoBpm = 0.0f;
    currentConfidence = 0.0f;
    lastBeatTime = 0.0;
}

void BeatTracker::addOnset(double timeSeconds, float strength)
{
    const float normalisedStrength = normaliseStrength(strength);
    OnsetEvent event { timeSeconds, normalisedStrength };
    recentOnsets.push_back(event);

    while (recentOnsets.size() > maxRecentOnsets)
        recentOnsets.pop_front();

    while (!recentOnsets.empty() && (event.timeSeconds - recentOnsets.front().timeSeconds) > maxOnsetAgeSeconds)
        recentOnsets.pop_front();

    spawnHypotheses(event);
    updateHypotheses(event);
    pruneHypotheses(event.timeSeconds);
    selectBestHypothesis();
}

void BeatTracker::spawnHypotheses(const OnsetEvent& newOnset)
{
    const size_t onsetCount = recentOnsets.size();
    const size_t lookback = juce::jmin<size_t>(onsetCount, 6);

    for (size_t i = 1; i <= lookback; ++i)
    {
        const auto& previous = recentOnsets[onsetCount - i - 1];
        const double interval = newOnset.timeSeconds - previous.timeSeconds;

        if (interval < kMinimumIntervalSeconds || interval > kMaximumIntervalSeconds)
            continue;

    const float weight = juce::jlimit(0.1f, 1.0f, newOnset.strength * 0.6f + previous.strength * 0.4f);
    const float baseTempo = juce::jlimit(minTempoBpm, maxTempoBpm, 60.0f / static_cast<float>(interval));

        addHypothesisCandidate(baseTempo, previous.timeSeconds, newOnset, weight);
        addHypothesisCandidate(baseTempo * 0.5f, previous.timeSeconds, newOnset, weight * 0.6f);
        addHypothesisCandidate(baseTempo * 2.0f, previous.timeSeconds, newOnset, weight * 0.6f);
    }
}

void BeatTracker::addHypothesisCandidate(float tempo, double anchorTime, const OnsetEvent& driveOnset, float weight)
{
    if (tempo <= 0.0f)
        return;

    tempo = clampTempo(tempo);
    if (tempo < minTempoBpm || tempo > maxTempoBpm)
        return;

    const double currentTime = driveOnset.timeSeconds;

    for (auto& hypothesis : hypotheses)
    {
        if (std::abs(hypothesis.tempoBpm - tempo) < 1.5f)
        {
            const float blended = juce::jlimit(minTempoBpm, maxTempoBpm,
                                               hypothesis.tempoBpm * 0.75f + tempo * 0.25f);
            hypothesis.tempoBpm = blended;
            hypothesis.lastUpdateTime = currentTime;
            hypothesis.score = juce::jlimit(0.0f, maxScore, hypothesis.score + weight * spawnScore);
            hypothesis.missedBeats = juce::jmax(0, hypothesis.missedBeats - 1);
            return;
        }
    }

    if (hypotheses.size() >= maxHypotheses)
        return;

    TempoHypothesis fresh;
    fresh.tempoBpm = tempo;
    fresh.anchorTime = anchorTime;
    fresh.lastBeatTime = currentTime;
    fresh.lastUpdateTime = currentTime;
    fresh.score = juce::jlimit(0.0f, maxScore, weight * spawnScore + 0.2f);
    fresh.consecutiveHits = 1;
    fresh.missedBeats = 0;

    hypotheses.push_back(fresh);
}

void BeatTracker::updateHypotheses(const OnsetEvent& newOnset)
{
    if (hypotheses.empty())
        return;

    const double currentTime = newOnset.timeSeconds;

    for (auto& hypothesis : hypotheses)
    {
        const double period = 60.0 / juce::jmax(1.0f, hypothesis.tempoBpm);
        const double relativeTime = currentTime - hypothesis.anchorTime;

        if (relativeTime < 0.0)
        {
            hypothesis.score *= scoreDecay;
            continue;
        }

        const double beatIndex = std::round(relativeTime / period);
        const double predictedBeatTime = hypothesis.anchorTime + beatIndex * period;
        const double offset = currentTime - predictedBeatTime;
        const double tolerance = juce::jlimit(0.03, 0.12, period * 0.25);

        if (std::abs(offset) <= tolerance)
        {
            const float phaseFit = juce::jlimit(0.0f, 1.0f, static_cast<float>(1.0 - (std::abs(offset) / tolerance)));
            const float weightedScore = phaseFit * (0.5f + 0.5f * newOnset.strength);

            hypothesis.score = juce::jlimit(0.0f, maxScore, hypothesis.score * scoreDecay + weightedScore);
            hypothesis.consecutiveHits = juce::jmin(hypothesis.consecutiveHits + 1, 32);
            hypothesis.missedBeats = juce::jmax(0, hypothesis.missedBeats - 1);
            hypothesis.lastUpdateTime = currentTime;
            hypothesis.lastBeatTime = predictedBeatTime;

            const double correction = juce::jlimit(-0.08, 0.08, offset / period);
            const double adjusted = hypothesis.tempoBpm * (1.0 - correction * 0.5);
            hypothesis.tempoBpm = juce::jlimit(minTempoBpm, maxTempoBpm, static_cast<float>(adjusted));
        }
        else
        {
            hypothesis.score *= missPenalty;
            hypothesis.missedBeats = juce::jmin(hypothesis.missedBeats + 1, 12);
        }
    }
}

void BeatTracker::pruneHypotheses(double currentTime)
{
    hypotheses.erase(std::remove_if(hypotheses.begin(), hypotheses.end(), [&](const TempoHypothesis& hyp)
    {
        if (hyp.score < 0.12f)
            return true;

        if ((currentTime - hyp.lastUpdateTime) > kInactivityPruneSeconds)
            return true;

        if (hyp.missedBeats > 6)
            return true;

        return false;
    }), hypotheses.end());
}

void BeatTracker::selectBestHypothesis()
{
    if (hypotheses.empty())
    {
        currentTempoBpm = 0.0f;
        currentConfidence = 0.0f;
        return;
    }

    auto comparator = [](const TempoHypothesis& a, const TempoHypothesis& b)
    {
        const float aScore = a.score + static_cast<float>(a.consecutiveHits) * 0.02f;
        const float bScore = b.score + static_cast<float>(b.consecutiveHits) * 0.02f;
        return aScore < bScore;
    };

    const auto best = std::max_element(hypotheses.begin(), hypotheses.end(), comparator);

    if (best == hypotheses.end() || best->score < 0.15f)
    {
        currentTempoBpm = 0.0f;
        currentConfidence = 0.0f;
        return;
    }

    const float scoreNormalised = juce::jlimit(0.0f, 1.0f, best->score / maxScore);
    currentTempoBpm = clampTempo(best->tempoBpm);
    currentConfidence = juce::jlimit(0.0f, 1.0f, scoreNormalised * 0.75f + juce::jmin(1.0f, best->consecutiveHits / 12.0f) * 0.25f);
    lastBeatTime = best->lastBeatTime;
}
