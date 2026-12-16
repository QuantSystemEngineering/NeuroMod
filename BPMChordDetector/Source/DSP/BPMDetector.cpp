/*
  ==============================================================================

    Spectral BPM Detector Implementation

  ==============================================================================
*/

#include "BPMDetector.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <numeric>

namespace
{
    constexpr int minimumHistoryFramesRequired (int maxLagFrames)
    {
        return juce::jmax (maxLagFrames * 2, maxLagFrames + 8);
    }
}

void BPMDetector::prepare (double newSampleRate, int maxBlockSize)
{
    sampleRate = juce::jmax (1.0, newSampleRate);

    fifoCapacity = juce::jmax (fftSize * 2, maxBlockSize + fftSize);
    circularBuffer.assign (static_cast<size_t> (fifoCapacity), 0.0f);
    fifoWriteIndex = 0;
    fifoCount = 0;
    samplesSinceFrame = 0;

    fftBuffer.allocate (fftSize * 2, true);
    window.allocate (fftSize, true);
    magnitudeBuffer.allocate (fftSize / 2, true);
    previousMagnitude.allocate (fftSize / 2, true);

    for (int i = 0; i < fftSize; ++i)
        window[i] = static_cast<float> (0.5 - 0.5 * std::cos (juce::MathConstants<double>::twoPi * i / (fftSize - 1)));

    std::fill (previousMagnitude.getData(), previousMagnitude.getData() + (fftSize / 2), 0.0f);

    onsetHistory.assign (historySize, 0.0f);
    historyWriteIndex = 0;
    framesStored = 0;

    framesPerSecond = static_cast<float> (sampleRate / hopSize);

    minLagFrames = juce::jmax (1, static_cast<int> (std::round (framesPerSecond * 60.0f / maxSupportedBpm)));
    maxLagFrames = juce::jmax (minLagFrames + 1, static_cast<int> (std::round (framesPerSecond * 60.0f / minSupportedBpm)));
    maxLagFrames = juce::jmin (maxLagFrames, analysisWindowFrames - 1);

    fluxMean = 0.0f;
    fluxVariance = 0.0f;
    lastDetectedLag = 0;
    bpmSmoothing = juce::jmap (sensitivity, 0.0f, 1.0f, 0.35f, 0.12f);

    reset();
}

void BPMDetector::reset()
{
    fifoWriteIndex = 0;
    fifoCount = 0;
    samplesSinceFrame = 0;
    if (! circularBuffer.empty())
        std::fill (circularBuffer.begin(), circularBuffer.end(), 0.0f);

    if (previousMagnitude.getData() != nullptr)
        std::fill (previousMagnitude.getData(), previousMagnitude.getData() + (fftSize / 2), 0.0f);

    if (! onsetHistory.empty())
        std::fill (onsetHistory.begin(), onsetHistory.end(), 0.0f);

    historyWriteIndex = 0;
    framesStored = 0;
    currentBPM = 0.0f;
    currentConfidence = 0.0f;
    fluxMean = 0.0f;
    fluxVariance = 0.0f;
    lastDetectedLag = 0;
}

float BPMDetector::processSamples (const float* samples, int numSamples)
{
    if (samples == nullptr || numSamples <= 0)
        return currentBPM;

    for (int i = 0; i < numSamples; ++i)
    {
        const float sample = samples[i];

        if (fifoCapacity > 0)
        {
            circularBuffer[static_cast<size_t> (fifoWriteIndex)] = sample;
            fifoWriteIndex = (fifoWriteIndex + 1) % fifoCapacity;
            if (fifoCount < fifoCapacity)
                ++fifoCount;
        }

        if (++samplesSinceFrame >= hopSize)
        {
            samplesSinceFrame -= hopSize;
            processFrame();
        }
    }

    return currentBPM;
}

void BPMDetector::setSensitivity (float newSensitivity)
{
    sensitivity = juce::jlimit (0.0f, 1.0f, newSensitivity);
    bpmSmoothing = juce::jmap (sensitivity, 0.0f, 1.0f, 0.35f, 0.12f);
}

void BPMDetector::processFrame()
{
    if (fifoCount < fftSize || fifoCapacity <= 0)
        return;

    float* fftData = fftBuffer.getData();
    const int bufferSize = fifoCapacity;
    int readPos = fifoWriteIndex - fftSize;
    if (readPos < 0)
        readPos += bufferSize;

    for (int i = 0; i < fftSize; ++i)
    {
        const int bufferIndex = (readPos + i) % bufferSize;
        fftData[i] = circularBuffer[static_cast<size_t> (bufferIndex)] * window[i];
    }

    std::fill (fftData + fftSize, fftData + (2 * fftSize), 0.0f);

    fft.performRealOnlyForwardTransform (fftData);

    float flux = 0.0f;
    for (int bin = 0; bin < fftSize / 2; ++bin)
    {
        const float real = fftData[2 * bin];
        const float imag = fftData[2 * bin + 1];
        const float magnitude = std::sqrt (real * real + imag * imag);

        const float diff = juce::jmax (0.0f, magnitude - previousMagnitude[bin]);
        flux += diff;
        magnitudeBuffer[bin] = magnitude;
    }

    std::memcpy (previousMagnitude.getData(), magnitudeBuffer.getData(), sizeof (float) * static_cast<size_t> (fftSize / 2));

    fluxMean += fluxAveraging * (flux - fluxMean);
    const float delta = flux - fluxMean;
    fluxVariance = juce::jmax (0.0f, fluxVariance + fluxAveraging * ((delta * delta) - fluxVariance));

    const float stdDev = std::sqrt (fluxVariance);
    const float thresholdOffset = juce::jmap (sensitivity, 0.0f, 1.0f, 1.0f, -0.6f);
    const float threshold = fluxMean + thresholdOffset * stdDev;

    float onsetStrength = juce::jmax (0.0f, flux - threshold);
    onsetStrength = std::pow (onsetStrength, 1.2f);

    storeOnset (onsetStrength);
    computeTempoEstimate();
}

void BPMDetector::storeOnset (float strength)
{
    onsetHistory[static_cast<size_t> (historyWriteIndex)] = strength;
    historyWriteIndex = (historyWriteIndex + 1) % historySize;
    if (framesStored < historySize)
        ++framesStored;
}

void BPMDetector::computeTempoEstimate()
{
    const int availableFrames = framesStored;
    if (availableFrames < minimumHistoryFramesRequired (maxLagFrames))
    {
        currentConfidence *= 0.95f;
        return;
    }

    const int framesToUse = juce::jmin (availableFrames, analysisWindowFrames);
    float energy = 0.0f;
    for (int i = 0; i < framesToUse; ++i)
    {
        const float v = getHistoryValue (i);
        energy += v * v;
    }

    if (energy <= 1.0e-6f)
    {
        currentConfidence *= 0.92f;
        return;
    }

    float bestScore = 0.0f;
    int bestLag = lastDetectedLag > 0 ? lastDetectedLag : minLagFrames;
    bool found = false;

    for (int lag = minLagFrames; lag <= maxLagFrames; ++lag)
    {
        if (lag >= framesToUse)
            break;

        const int limit = framesToUse - lag;
        if (limit <= 0)
            continue;

        auto accumulateCorrelation = [&](int multiple, float weight) -> float
        {
            const int offset = lag * multiple;
            if (offset >= framesToUse)
                return 0.0f;

            float partial = 0.0f;
            const int innerLimit = framesToUse - offset;
            for (int i = 0; i < innerLimit; ++i)
                partial += getHistoryValue (i) * getHistoryValue (i + offset);

            return partial * weight;
        };

        float score = 0.0f;
        score += accumulateCorrelation (1, 1.0f);
        score += accumulateCorrelation (2, 0.5f);
        score += accumulateCorrelation (4, 0.25f);

        if (lastDetectedLag > 0)
        {
            const float lagDiff = static_cast<float> (std::abs (lag - lastDetectedLag));
            const float coherence = 1.0f / (1.0f + 0.12f * lagDiff * lagDiff);
            score *= coherence;
        }

        if (score > bestScore)
        {
            bestScore = score;
            bestLag = lag;
            found = true;
        }
    }

    if (! found || bestScore <= 0.0f)
    {
        currentConfidence *= 0.9f;
        return;
    }

    lastDetectedLag = bestLag;
    const float candidateBpm = framesPerSecond * 60.0f / static_cast<float> (bestLag);

    if (currentBPM <= 0.0f)
        currentBPM = candidateBpm;
    else
        currentBPM = juce::jlimit (minSupportedBpm, maxSupportedBpm,
                                   currentBPM + bpmSmoothing * (candidateBpm - currentBPM));

    const float normalised = juce::jlimit (0.0f, 1.0f, bestScore / (energy + 1.0e-6f));
    currentConfidence = juce::jlimit (0.0f, 1.0f,
                                      (1.0f - confidenceSmoothing) * currentConfidence
                                      + confidenceSmoothing * normalised);
}

float BPMDetector::getHistoryValue (int relativeIndex) const
{
    if (relativeIndex < 0 || relativeIndex >= framesStored)
        return 0.0f;

    int index = historyWriteIndex - 1 - relativeIndex;
    while (index < 0)
        index += historySize;

    return onsetHistory[static_cast<size_t> (index)];
}

void BPMDetector::toggleBeatLight() {
    beatLightState = !beatLightState;
    // Logic to visually indicate beat light state
}

void BPMDetector::syncWithHostTempo(float hostTempo) {
    if (hostTempo > minSupportedBpm && hostTempo < maxSupportedBpm) {
        currentBPM = hostTempo;
    }
}

void BPMDetector::updateConfidence()
{
    // Calculate confidence based on onset strength and tempo stability
    float onsetSum = std::accumulate(onsetHistory.begin(), onsetHistory.end(), 0.0f);
    float onsetMean = onsetSum / static_cast<float>(onsetHistory.size());

    float varianceSum = 0.0f;
    for (float onset : onsetHistory)
        varianceSum += std::pow(onset - onsetMean, 2.0f);

    float onsetVariance = varianceSum / static_cast<float>(onsetHistory.size());
    currentConfidence = juce::jmap(onsetVariance, 0.0f, 1.0f, 0.0f, 1.0f);
}

void BPMDetector::captureWaveform(const float* samples, int numSamples) {
    if (samples == nullptr || numSamples <= 0)
        return;

    for (int i = 0; i < numSamples; ++i) {
        waveformBuffer.push_back(samples[i]);
        if (waveformBuffer.size() > maxWaveformSize) {
            waveformBuffer.pop_front();
        }
    }
}

const std::deque<float>& BPMDetector::getWaveform() const {
    return waveformBuffer;
}

const std::vector<int>& BPMDetector::getBeatMarkers() const {
    return beatMarkers;
}

void BPMDetector::markBeat(int sampleIndex) {
    beatMarkers.push_back(sampleIndex);
    if (beatMarkers.size() > maxBeatMarkers) {
        beatMarkers.erase(beatMarkers.begin());
    }
}