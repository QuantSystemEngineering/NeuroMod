#pragma once

#include <JuceHeader.h>
#include "../../DSP/SpectralBreakSlicer.h"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <memory>
#include <mutex>
#include <string>

namespace DSGNRG::Synth
{

/**
 * Metadata describing the currently loaded BreakSlicer Pro audio sample.
 */
struct BreakSampleInfo
{
    std::string filePath;
    std::string formatName;
    double sourceSampleRate = 44100.0;
    int numChannels = 0;
    int64_t numSamples = 0;
    double durationSeconds = 0.0;
    double estimatedBpm = 174.0;
    bool loadedFromFile = false;
};

/**
 * BreakSlicer Pro native C++ AudioFormatManager loader & streaming chunk reader.
 *
 * Threading Contract:
 * - All disk/memory decoding and FFT transient analysis runs off the audio thread.
 * - Hands decoded PCM buffers to `SpectralBreakSlicer::analyze(...)`, which swaps
 *   the new 16-slice BreakAsset into the audio thread via wait-free triple buffering
 *   with zero audio-thread locks or allocations.
 */
class BreakSlicerProLoader
{
public:
    static constexpr int64_t kMaxBreakSamples = 96000 * 60; // Up to 60s @ 96kHz
    static constexpr int kStreamChunkSamples = 65536;

    BreakSlicerProLoader()
    {
        formatManager.registerBasicFormats();
    }

    /**
     * Streams an audio file (WAV, AIFF, FLAC, OGG, MP3 where supported by JUCE)
     * using juce::AudioFormatManager and slices it into 16 zero-crossing chromatic slices.
     */
    bool loadFromFile(const juce::File& file,
                      DSGNRG::DSP::SpectralBreakSlicer& slicer,
                      juce::String& errorOut)
    {
        if (!file.existsAsFile())
        {
            errorOut = "Audio file does not exist: " + file.getFullPathName();
            return false;
        }

        std::unique_ptr<juce::AudioFormatReader> reader(formatManager.createReaderFor(file));
        if (!reader)
        {
            errorOut = "Unsupported or unreadable audio format: " + file.getFileName();
            return false;
        }

        return decodeAndAnalyze(*reader, file.getFullPathName().toStdString(), true, slicer, errorOut);
    }

    /**
     * Decodes an in-memory audio container (e.g. WAV/AIFF/FLAC bytes uploaded via IPC)
     * using juce::AudioFormatManager and slices it into 16 chromatic slices.
     */
    bool loadFromMemory(const void* data,
                        size_t sizeBytes,
                        const juce::String& virtualName,
                        DSGNRG::DSP::SpectralBreakSlicer& slicer,
                        juce::String& errorOut)
    {
        if (data == nullptr || sizeBytes == 0)
        {
            errorOut = "Empty audio memory buffer";
            return false;
        }

        auto stream = std::make_unique<juce::MemoryInputStream>(data, sizeBytes, false);
        std::unique_ptr<juce::AudioFormatReader> reader(formatManager.createReaderFor(std::move(stream)));
        if (!reader)
        {
            errorOut = "Unsupported in-memory audio format: " + virtualName;
            return false;
        }

        return decodeAndAnalyze(*reader, virtualName.toStdString(), true, slicer, errorOut);
    }

    juce::String getSupportedWildcard() const
    {
        const auto wc = formatManager.getWildcardForAllFormats();
        return wc.isNotEmpty() ? wc : "*.wav;*.aiff;*.flac;*.ogg;*.mp3";
    }

    int getNumRegisteredFormats() const
    {
        return formatManager.getNumKnownFormats();
    }

    BreakSampleInfo getLoadedInfo() const
    {
        std::lock_guard<std::mutex> lock(infoMutex);
        return loadedInfo;
    }

    void setSyntheticInfo(int64_t numSamples, double sampleRate, int numChannels, double bpm = 174.0)
    {
        std::lock_guard<std::mutex> lock(infoMutex);
        loadedInfo.filePath = "<builtin:amen-synth>";
        loadedInfo.formatName = "Internal Procedural PCM";
        loadedInfo.sourceSampleRate = sampleRate > 0.0 ? sampleRate : 44100.0;
        loadedInfo.numChannels = numChannels;
        loadedInfo.numSamples = numSamples;
        loadedInfo.durationSeconds = (loadedInfo.sourceSampleRate > 0.0)
            ? static_cast<double>(numSamples) / loadedInfo.sourceSampleRate : 0.0;
        loadedInfo.estimatedBpm = bpm;
        loadedInfo.loadedFromFile = false;
    }

private:
    static double estimateDnbLoopBpm(double durationSeconds) noexcept
    {
        if (durationSeconds <= 0.1)
            return 174.0;

        // Evaluate standard 1, 2, 4, and 8 bar loop durations and pick closest to DNB tempo sweet spot (174 BPM)
        static constexpr int kCandidateBars[] = { 1, 2, 4, 8 };
        double bestBpm = 174.0;
        double bestScore = 1.0e9;

        for (int bars : kCandidateBars)
        {
            const double bpm = (static_cast<double>(bars) * 4.0 * 60.0) / durationSeconds;
            if (bpm >= 80.0 && bpm <= 220.0)
            {
                const double score = std::abs(bpm - 174.0);
                if (score < bestScore)
                {
                    bestScore = score;
                    bestBpm = bpm;
                }
            }
        }
        return bestBpm;
    }

    bool decodeAndAnalyze(juce::AudioFormatReader& reader,
                          const std::string& sourceLabel,
                          bool fromFile,
                          DSGNRG::DSP::SpectralBreakSlicer& slicer,
                          juce::String& errorOut)
    {
        const double sr = reader.sampleRate > 0.0 ? reader.sampleRate : 44100.0;
        const int srcChannels = static_cast<int>(reader.numChannels);
        const int outChannels = std::clamp(srcChannels, 1, 2);
        const int64_t totalLength = std::min<int64_t>(reader.lengthInSamples, kMaxBreakSamples);

        if (totalLength < 1024 || srcChannels <= 0)
        {
            errorOut = "Audio file is too short (< 1024 samples) or has 0 channels";
            return false;
        }

        juce::AudioBuffer<float> decoded(outChannels, static_cast<int>(totalLength));
        decoded.clear();

        // Stream in bounded chunks so large files decode smoothly with low transient scratch memory
        int64_t offset = 0;
        while (offset < totalLength)
        {
            const int chunk = static_cast<int>(std::min<int64_t>(kStreamChunkSamples, totalLength - offset));
            const bool readOk = reader.read(&decoded,
                                            static_cast<int>(offset),
                                            chunk,
                                            offset,
                                            true,
                                            outChannels > 1);
            if (!readOk)
            {
                errorOut = "Failed while streaming audio chunk at sample offset " + juce::String(offset);
                return false;
            }
            offset += chunk;
        }

        const bool analyzed = slicer.analyze(decoded.getArrayOfReadPointers(),
                                             outChannels,
                                             totalLength,
                                             sr);
        if (!analyzed)
        {
            errorOut = "SpectralBreakSlicer transient analysis failed";
            return false;
        }

        const double durSec = static_cast<double>(totalLength) / sr;
        {
            std::lock_guard<std::mutex> lock(infoMutex);
            loadedInfo.filePath = sourceLabel;
            loadedInfo.formatName = reader.getFormatName().toStdString();
            loadedInfo.sourceSampleRate = sr;
            loadedInfo.numChannels = outChannels;
            loadedInfo.numSamples = totalLength;
            loadedInfo.durationSeconds = durSec;
            loadedInfo.estimatedBpm = estimateDnbLoopBpm(durSec);
            loadedInfo.loadedFromFile = fromFile;
        }

        errorOut.clear();
        return true;
    }

    juce::AudioFormatManager formatManager;
    mutable std::mutex infoMutex;
    BreakSampleInfo loadedInfo;
};

} // namespace DSGNRG::Synth
