#pragma once

#include <JuceHeader.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

namespace DSGNRG::Engine
{

enum class FadeCurveType
{
    Linear = 0,
    EqualPowerCos = 1,
    Logarithmic = 2
};

struct CueMarker
{
    std::string label;
    int64_t sampleOffset{0};
};

/**
 * Immutable audio clip payload shared between message thread and RT audio snapshots.
 */
struct AudioClip
{
    std::string id;
    std::string name;
    std::string filePath;
    int trackIndex{0};
    int64_t startSample{0};
    int64_t sourceOffsetSamples{0};
    int64_t lengthSamples{0};
    float gain{1.0f};
    float playbackRate{1.0f};     // 0.25x .. 4.0x time-stretch / speed
    float pitchSemitones{0.0f};   // -24 .. +24 semitones
    bool warpEnabled{false};      // True = pitch-independent OLA time-stretch
    int fadeInSamples{256};
    int fadeOutSamples{256};
    FadeCurveType fadeCurve{FadeCurveType::EqualPowerCos};
    bool muted{false};
    bool reversed{false};
    double sampleRate{44100.0};
    std::shared_ptr<juce::AudioBuffer<float>> buffer;
    std::vector<float> peakOverview; // 64 normalized peak bins for UI waveform rendering
    std::vector<CueMarker> cuePoints;
};

/**
 * Phase 5.3: Wait-Free Native Audio Track & Timeline Clip Engine.
 * - Imports WAV/AIFF/FLAC/OGG/MP3 via juce::AudioFormatManager on the message thread.
 * - Publishes immutable triple-buffered snapshots for zero-lock, zero-alloc RT playback.
 * - Supports sample-accurate clip placement, gain, linear fade-in/fade-out, and mute.
 */
class AudioTrackEngine
{
public:
    static constexpr int kMaxAudioTracks = 16;

    AudioTrackEngine()
    {
        formatManager.registerBasicFormats();
        // Ensure MP3 & Windows Media formats are always registered when compiled in
#if defined(JUCE_USE_MP3AUDIOFORMAT) && JUCE_USE_MP3AUDIOFORMAT
        bool hasMp3 = false;
        for (int i = 0; i < formatManager.getNumKnownFormats(); ++i)
        {
            if (auto* f = formatManager.getKnownFormat(i))
            {
                if (f->getFileExtensions().contains(".mp3", true))
                {
                    hasMp3 = true;
                    break;
                }
            }
        }
        if (!hasMp3)
            formatManager.registerFormat(new juce::MP3AudioFormat(), false);
#endif
        for (auto& m : trackMonoMode)
            m.store(false, std::memory_order_relaxed);
        for (auto& m : trackMuted)
            m.store(false, std::memory_order_relaxed);
        for (auto& s : trackSolo)
            s.store(false, std::memory_order_relaxed);
        for (auto& g : trackGain)
            g.store(1.0f, std::memory_order_relaxed);
        for (auto& p : trackPan)
            p.store(0.0f, std::memory_order_relaxed);
        for (auto& ph : trackPhaseInvert)
            ph.store(false, std::memory_order_relaxed);
    }

    void setTrackMono(int trackIndex, bool isMono) noexcept
    {
        if (trackIndex >= 0 && trackIndex < kMaxAudioTracks)
            trackMonoMode[static_cast<size_t>(trackIndex)].store(isMono, std::memory_order_relaxed);
    }

    bool isTrackMono(int trackIndex) const noexcept
    {
        if (trackIndex >= 0 && trackIndex < kMaxAudioTracks)
            return trackMonoMode[static_cast<size_t>(trackIndex)].load(std::memory_order_relaxed);
        return false;
    }

    void setTrackParams(int trackIndex, bool muted, bool solo, float gain, float pan, bool phaseInvert) noexcept
    {
        if (trackIndex < 0 || trackIndex >= kMaxAudioTracks)
            return;
        const size_t idx = static_cast<size_t>(trackIndex);
        trackMuted[idx].store(muted, std::memory_order_relaxed);
        trackSolo[idx].store(solo, std::memory_order_relaxed);
        trackGain[idx].store(std::max(0.0f, std::min(2.0f, gain)), std::memory_order_relaxed);
        trackPan[idx].store(std::max(-1.0f, std::min(1.0f, pan)), std::memory_order_relaxed);
        trackPhaseInvert[idx].store(phaseInvert, std::memory_order_relaxed);
    }

    bool isTrackMuted(int trackIndex) const noexcept
    {
        return (trackIndex >= 0 && trackIndex < kMaxAudioTracks)
            ? trackMuted[static_cast<size_t>(trackIndex)].load(std::memory_order_relaxed)
            : false;
    }

    bool isTrackSolo(int trackIndex) const noexcept
    {
        return (trackIndex >= 0 && trackIndex < kMaxAudioTracks)
            ? trackSolo[static_cast<size_t>(trackIndex)].load(std::memory_order_relaxed)
            : false;
    }

    float getTrackGain(int trackIndex) const noexcept
    {
        return (trackIndex >= 0 && trackIndex < kMaxAudioTracks)
            ? trackGain[static_cast<size_t>(trackIndex)].load(std::memory_order_relaxed)
            : 1.0f;
    }

    float getTrackPan(int trackIndex) const noexcept
    {
        return (trackIndex >= 0 && trackIndex < kMaxAudioTracks)
            ? trackPan[static_cast<size_t>(trackIndex)].load(std::memory_order_relaxed)
            : 0.0f;
    }

    bool isTrackPhaseInverted(int trackIndex) const noexcept
    {
        return (trackIndex >= 0 && trackIndex < kMaxAudioTracks)
            ? trackPhaseInvert[static_cast<size_t>(trackIndex)].load(std::memory_order_relaxed)
            : false;
    }

    /**
     * Message-thread: Imports an audio file from in-memory bytes (e.g. WebView2 drag-and-drop).
     */
    std::string importAudioMemory(const void* data,
                                  size_t sizeBytes,
                                  const std::string& name,
                                  int trackIndex,
                                  int64_t startSample,
                                  std::string& outError)
    {
        if (data == nullptr || sizeBytes == 0)
        {
            outError = "Empty audio buffer.";
            return {};
        }

        auto stream = std::make_unique<juce::MemoryInputStream>(data, sizeBytes, true);
        std::unique_ptr<juce::AudioFormatReader> reader(formatManager.createReaderFor(std::move(stream)));
        juce::File tempDecodeFile;
        if (reader == nullptr)
        {
            // Fallback for formats (e.g. MP3/M4A via WindowsMediaAudioFormat) that require a file extension/seekable file
            juce::String ext = juce::File(name).getFileExtension();
            if (ext.isEmpty()) ext = ".mp3";
            tempDecodeFile = juce::File::createTempFile(ext);
            if (tempDecodeFile.replaceWithData(data, sizeBytes))
                reader.reset(formatManager.createReaderFor(tempDecodeFile));
        }

        if (reader == nullptr)
        {
            if (tempDecodeFile.existsAsFile())
                tempDecodeFile.deleteFile();
            outError = "Unsupported audio format: " + name
                + " (supported: " + formatManager.getWildcardForAllFormats().toStdString() + ")";
            return {};
        }

        const int numCh = std::max(1, std::min(2, static_cast<int>(reader->numChannels)));
        const int64_t totalLen = std::min<int64_t>(reader->lengthInSamples, static_cast<int64_t>(reader->sampleRate * 600.0));
        if (totalLen <= 0)
        {
            reader.reset();
            if (tempDecodeFile.existsAsFile())
                tempDecodeFile.deleteFile();
            outError = "Audio file contains zero samples.";
            return {};
        }

        const double decodedSampleRate = reader->sampleRate > 0.0 ? reader->sampleRate : 44100.0;
        auto buf = std::make_shared<juce::AudioBuffer<float>>(numCh, static_cast<int>(totalLen));
        reader->read(buf.get(), 0, static_cast<int>(totalLen), 0, true, numCh > 1);
        reader.reset();
        if (tempDecodeFile.existsAsFile())
            tempDecodeFile.deleteFile();

        return addBufferClip(name,
                             "",
                             trackIndex,
                             startSample,
                             decodedSampleRate,
                             std::move(buf));
    }

    /**
     * Message-thread: Imports an audio file from disk and inserts it as a timeline clip.
     */
    std::string importAudioFile(const juce::File& file,
                                int trackIndex,
                                int64_t startSample,
                                std::string& outError)
    {
        if (!file.existsAsFile())
        {
            outError = "Audio file does not exist: " + file.getFullPathName().toStdString();
            return {};
        }

        std::unique_ptr<juce::AudioFormatReader> reader(formatManager.createReaderFor(file));
        if (reader == nullptr)
        {
            outError = "Unsupported audio format: " + file.getFileName().toStdString();
            return {};
        }

        const int numCh = std::max(1, std::min(2, static_cast<int>(reader->numChannels)));
        const int64_t totalLen = std::min<int64_t>(reader->lengthInSamples, static_cast<int64_t>(reader->sampleRate * 600.0));
        if (totalLen <= 0)
        {
            outError = "Audio file contains zero samples.";
            return {};
        }

        auto buf = std::make_shared<juce::AudioBuffer<float>>(numCh, static_cast<int>(totalLen));
        reader->read(buf.get(), 0, static_cast<int>(totalLen), 0, true, numCh > 1);

        return addBufferClip(file.getFileNameWithoutExtension().toStdString(),
                             file.getFullPathName().toStdString(),
                             trackIndex,
                             startSample,
                             reader->sampleRate,
                             std::move(buf));
    }

    bool setClipReversed(const std::string& clipId, bool reversed)
    {
        const juce::ScopedLock sl(lock);
        for (auto& c : clips)
        {
            if (c && c->id == clipId)
            {
                auto updated = std::make_shared<AudioClip>(*c);
                updated->reversed = reversed;
                c = std::move(updated);
                publishSnapshotLocked();
                return true;
            }
        }
        return false;
    }

    std::string duplicateClip(const std::string& clipId, int64_t newStartSample)
    {
        const juce::ScopedLock sl(lock);
        for (const auto& c : clips)
        {
            if (c && c->id == clipId)
            {
                auto dup = std::make_shared<AudioClip>(*c);
                dup->id = "aclip_" + std::to_string(++nextClipId);
                dup->startSample = std::max<int64_t>(0, newStartSample);
                const std::string newId = dup->id;
                clips.push_back(std::move(dup));
                publishSnapshotLocked();
                return newId;
            }
        }
        return {};
    }

    /**
     * Message-thread: Adds an in-memory stereo/mono buffer as an AudioClip (used by RecordingEngine & tests).
     */
    std::string addBufferClip(const std::string& name,
                              const std::string& filePath,
                              int trackIndex,
                              int64_t startSample,
                              double sampleRate,
                              std::shared_ptr<juce::AudioBuffer<float>> buffer)
    {
        if (!buffer || buffer->getNumSamples() <= 0)
            return {};

        auto clip = std::make_shared<AudioClip>();
        clip->id = "aclip_" + std::to_string(++nextClipId);
        clip->name = name;
        clip->filePath = filePath;
        clip->trackIndex = std::max(0, trackIndex);
        clip->startSample = std::max<int64_t>(0, startSample);
        clip->sourceOffsetSamples = 0;
        clip->lengthSamples = buffer->getNumSamples();
        clip->gain = 1.0f;
        clip->fadeInSamples = std::min(256, buffer->getNumSamples() / 4);
        clip->fadeOutSamples = std::min(256, buffer->getNumSamples() / 4);
        clip->muted = false;
        clip->sampleRate = (sampleRate > 0.0) ? sampleRate : 44100.0;
        clip->peakOverview = computePeakOverview(*buffer, 64);
        clip->buffer = std::move(buffer);

        {
            const juce::ScopedLock sl(lock);
            clips.push_back(clip);
            publishSnapshotLocked();
        }
        return clip->id;
    }

    bool updateClip(const std::string& clipId, int64_t startSample, float gain, bool muted)
    {
        const juce::ScopedLock sl(lock);
        for (auto& c : clips)
        {
            if (c && c->id == clipId)
            {
                auto copy = std::make_shared<AudioClip>(*c);
                copy->startSample = std::max<int64_t>(0, startSample);
                copy->gain = juce::jlimit(0.0f, 4.0f, gain);
                copy->muted = muted;
                c = std::move(copy);
                publishSnapshotLocked();
                return true;
            }
        }
        return false;
    }

    bool editClip(const std::string& clipId,
                  int64_t startSample,
                  int64_t sourceOffsetSamples,
                  int64_t lengthSamples,
                  float gain,
                  int fadeInSamples,
                  int fadeOutSamples,
                  bool muted)
    {
        const juce::ScopedLock sl(lock);
        for (auto& c : clips)
        {
            if (c && c->id == clipId && c->buffer)
            {
                auto copy = std::make_shared<AudioClip>(*c);
                const int64_t bufLen = static_cast<int64_t>(c->buffer->getNumSamples());
                copy->startSample = std::max<int64_t>(0, startSample);
                copy->sourceOffsetSamples = std::clamp<int64_t>(sourceOffsetSamples, 0, std::max<int64_t>(0, bufLen - 64));
                const int64_t maxLen = std::max<int64_t>(64, bufLen - copy->sourceOffsetSamples);
                copy->lengthSamples = std::clamp<int64_t>(lengthSamples, 64, maxLen);
                copy->gain = juce::jlimit(0.0f, 4.0f, gain);
                const int maxFade = static_cast<int>(std::min<int64_t>(copy->lengthSamples / 2, 441000));
                copy->fadeInSamples = std::clamp(fadeInSamples, 0, maxFade);
                copy->fadeOutSamples = std::clamp(fadeOutSamples, 0, maxFade);
                copy->muted = muted;
                c = std::move(copy);
                publishSnapshotLocked();
                return true;
            }
        }
        return false;
    }

    bool setClipWarp(const std::string& clipId, float playbackRate, float pitchSemitones, bool warpEnabled)
    {
        const juce::ScopedLock sl(lock);
        for (auto& c : clips)
        {
            if (c && c->id == clipId)
            {
                auto copy = std::make_shared<AudioClip>(*c);
                copy->playbackRate = juce::jlimit(0.25f, 4.0f, playbackRate);
                copy->pitchSemitones = juce::jlimit(-24.0f, 24.0f, pitchSemitones);
                copy->warpEnabled = warpEnabled;
                c = std::move(copy);
                publishSnapshotLocked();
                return true;
            }
        }
        return false;
    }

    std::string splitClipAtSample(const std::string& clipId, int64_t splitSample)
    {
        const juce::ScopedLock sl(lock);
        for (size_t i = 0; i < clips.size(); ++i)
        {
            auto& c = clips[i];
            if (c && c->id == clipId && c->buffer)
            {
                const int64_t clipEnd = c->startSample + c->lengthSamples;
                if (splitSample <= c->startSample + 256 || splitSample >= clipEnd - 256)
                    return {};

                const int64_t leftLen = splitSample - c->startSample;
                const int64_t rightLen = clipEnd - splitSample;

                auto leftCopy = std::make_shared<AudioClip>(*c);
                leftCopy->lengthSamples = leftLen;
                leftCopy->fadeOutSamples = std::min(leftCopy->fadeOutSamples, static_cast<int>(leftLen / 2));

                auto rightCopy = std::make_shared<AudioClip>(*c);
                rightCopy->id = "aclip_" + std::to_string(++nextClipId);
                rightCopy->startSample = splitSample;
                rightCopy->sourceOffsetSamples = c->sourceOffsetSamples + leftLen;
                rightCopy->lengthSamples = rightLen;
                rightCopy->fadeInSamples = std::min(rightCopy->fadeInSamples, static_cast<int>(rightLen / 2));

                c = std::move(leftCopy);
                const std::string newId = rightCopy->id;
                clips.push_back(std::move(rightCopy));
                publishSnapshotLocked();
                return newId;
            }
        }
        return {};
    }

    bool removeClip(const std::string& clipId)
    {
        const juce::ScopedLock sl(lock);
        const auto oldSize = clips.size();
        clips.erase(std::remove_if(clips.begin(), clips.end(),
                                   [&](const std::shared_ptr<AudioClip>& c) { return c && c->id == clipId; }),
                    clips.end());
        if (clips.size() != oldSize)
        {
            publishSnapshotLocked();
            return true;
        }
        return false;
    }

    void clearAll()
    {
        const juce::ScopedLock sl(lock);
        clips.clear();
        publishSnapshotLocked();
    }

    std::vector<std::shared_ptr<AudioClip>> getClipsSnapshot() const
    {
        const juce::ScopedLock sl(lock);
        return clips;
    }

    /**
     * Real-Time Audio Thread (Zero Locks, Zero Allocations):
     * Mixes all unmuted audio clips overlapping [playheadSample, playheadSample + numSamples)
     * into destBuffer with sample-accurate linear fade-in/out and clip gain.
     */
    void renderBlock(int64_t playheadSample, juce::AudioBuffer<float>& destBuffer) noexcept
    {
        if (!hasClips.load(std::memory_order_acquire)
            && !(rtMiddleAndDirty.load(std::memory_order_acquire) & 0x04u))
            return;

        syncSnapshotOnAudioThread();
        const auto& activeClips = rtSnapshots[rtReaderSlot];
        if (activeClips.empty())
            return;

        const int numSamples = destBuffer.getNumSamples();
        const int destCh = destBuffer.getNumChannels();
        if (numSamples <= 0 || destCh <= 0)
            return;

        const int64_t blockEnd = playheadSample + numSamples;
        float* dstL = destBuffer.getWritePointer(0);
        float* dstR = (destCh > 1) ? destBuffer.getWritePointer(1) : nullptr;

        for (const auto& clip : activeClips)
        {
            if (!clip || clip->muted || !clip->buffer || clip->lengthSamples <= 0)
                continue;

            const int64_t clipStart = clip->startSample;
            const int64_t clipEnd = clipStart + clip->lengthSamples;
            if (clipEnd <= playheadSample || clipStart >= blockEnd)
                continue;

            const int64_t overlapStart = std::max(playheadSample, clipStart);
            const int64_t overlapEnd = std::min(blockEnd, clipEnd);
            const int destOffset = static_cast<int>(overlapStart - playheadSample);
            const int count = static_cast<int>(overlapEnd - overlapStart);
            const int64_t clipRelStart = overlapStart - clipStart;

            const auto& srcBuf = *clip->buffer;
            const int srcCh = srcBuf.getNumChannels();
            const int srcTotal = srcBuf.getNumSamples();
            const float* srcL = srcBuf.getReadPointer(0);
            const float* srcR = (srcCh > 1) ? srcBuf.getReadPointer(1) : srcL;

            const float baseGain = clip->gain;
            const int tIdx = clip->trackIndex;
            if (isTrackMuted(tIdx))
                continue;
            bool anyTrackSolo = false;
            for (int si = 0; si < kMaxAudioTracks; ++si)
            {
                if (trackSolo[static_cast<size_t>(si)].load(std::memory_order_relaxed))
                {
                    anyTrackSolo = true;
                    break;
                }
            }
            if (anyTrackSolo && !isTrackSolo(tIdx))
                continue;
            const float trkGain = getTrackGain(tIdx);
            const float trkPan = getTrackPan(tIdx);
            const float panAngle = (trkPan + 1.0f) * 0.78539816339f; // 0..pi/2
            const float panGainL = std::cos(panAngle) * 1.41421356f;
            const float panGainR = std::sin(panAngle) * 1.41421356f;
            const float phaseSign = isTrackPhaseInverted(tIdx) ? -1.0f : 1.0f;
            const bool forceMono = isTrackMono(tIdx);
            const float rate = clip->playbackRate;
            const float pitchRatio = std::pow(2.0f, clip->pitchSemitones / 12.0f);
            const bool useWarp = clip->warpEnabled || std::abs(rate - 1.0f) > 1.0e-4f || std::abs(clip->pitchSemitones) > 1.0e-3f;
            const int fadeIn = std::max(0, clip->fadeInSamples);
            const int fadeOut = std::max(0, clip->fadeOutSamples);
            const int64_t clipLen = clip->lengthSamples;

            auto readSampleInterp = [&](const float* ptr, double pos) noexcept -> float {
                if (pos < 0.0 || pos >= static_cast<double>(srcTotal - 1))
                    return 0.0f;
                const int idx0 = static_cast<int>(pos);
                const float frac = static_cast<float>(pos - static_cast<double>(idx0));
                return ptr[idx0] + (ptr[idx0 + 1] - ptr[idx0]) * frac;
            };

            for (int i = 0; i < count; ++i)
            {
                const int64_t relPos = clipRelStart + i;
                float env = baseGain;
                if (fadeIn > 0 && relPos < fadeIn)
                {
                    const float t = static_cast<float>(relPos) / static_cast<float>(fadeIn);
                    env *= (clip->fadeCurve == FadeCurveType::EqualPowerCos)
                        ? std::sin(t * 1.5707963f)
                        : t;
                }
                const int64_t remaining = clipLen - 1 - relPos;
                if (fadeOut > 0 && remaining < fadeOut)
                {
                    const float t = static_cast<float>(std::max<int64_t>(0, remaining)) / static_cast<float>(fadeOut);
                    env *= (clip->fadeCurve == FadeCurveType::EqualPowerCos)
                        ? std::sin(t * 1.5707963f)
                        : t;
                }

                float sL = 0.0f;
                float sR = 0.0f;
                const int64_t sampleRelPos = clip->reversed ? std::max<int64_t>(0, clipLen - 1 - relPos) : relPos;

                if (!useWarp)
                {
                    const int64_t srcIdx = clip->sourceOffsetSamples + sampleRelPos;
                    if (srcIdx < 0 || srcIdx >= srcTotal)
                        continue;
                    sL = srcL[srcIdx];
                    sR = srcR[srcIdx];
                }
                else if (clip->warpEnabled)
                {
                    // Zero-alloc dual-grain Hann-windowed OLA time-stretch & independent pitch-shift
                    constexpr double grainLen = 1024.0;
                    constexpr double halfGrain = 512.0;
                    const double relD = static_cast<double>(sampleRelPos);
                    const double phaseA = std::fmod(relD, grainLen) / grainLen;
                    const double phaseB = std::fmod(relD + halfGrain, grainLen) / grainLen;

                    const double winA = 0.5 * (1.0 - std::cos(6.283185307179586 * phaseA));
                    const double winB = 0.5 * (1.0 - std::cos(6.283185307179586 * phaseB));

                    const double anchorA = std::floor(relD / grainLen) * grainLen * static_cast<double>(rate);
                    const double anchorB = (std::floor((relD + halfGrain) / grainLen) * grainLen - halfGrain) * static_cast<double>(rate);

                    const double posA = static_cast<double>(clip->sourceOffsetSamples) + anchorA + (phaseA * grainLen) * static_cast<double>(pitchRatio);
                    const double posB = static_cast<double>(clip->sourceOffsetSamples) + anchorB + (phaseB * grainLen) * static_cast<double>(pitchRatio);

                    sL = static_cast<float>(winA * readSampleInterp(srcL, posA) + winB * readSampleInterp(srcL, posB));
                    sR = static_cast<float>(winA * readSampleInterp(srcR, posA) + winB * readSampleInterp(srcR, posB));
                }
                else
                {
                    // Varispeed (linked rate * pitch)
                    const double pos = static_cast<double>(clip->sourceOffsetSamples) + static_cast<double>(sampleRelPos) * static_cast<double>(rate * pitchRatio);
                    sL = readSampleInterp(srcL, pos);
                    sR = readSampleInterp(srcR, pos);
                }

                const int outIdx = destOffset + i;
                const float finalEnv = env * trkGain * phaseSign;
                if (forceMono)
                {
                    const float mono = 0.5f * (sL + sR) * finalEnv;
                    dstL[outIdx] += mono * panGainL;
                    if (dstR != nullptr)
                        dstR[outIdx] += mono * panGainR;
                }
                else
                {
                    dstL[outIdx] += sL * finalEnv * panGainL;
                    if (dstR != nullptr)
                        dstR[outIdx] += sR * finalEnv * panGainR;
                }
            }
        }
    }

private:
    static std::vector<float> computePeakOverview(const juce::AudioBuffer<float>& buf, int numBins)
    {
        std::vector<float> peaks(static_cast<size_t>(std::max(1, numBins)), 0.0f);
        const int total = buf.getNumSamples();
        const int chs = buf.getNumChannels();
        if (total <= 0 || chs <= 0)
            return peaks;

        for (int b = 0; b < numBins; ++b)
        {
            const int start = (b * total) / numBins;
            const int end = std::max(start + 1, ((b + 1) * total) / numBins);
            float p = 0.0f;
            for (int c = 0; c < chs; ++c)
            {
                const float* ptr = buf.getReadPointer(c);
                for (int i = start; i < end && i < total; ++i)
                    p = std::max(p, std::abs(ptr[i]));
            }
            peaks[static_cast<size_t>(b)] = std::min(1.0f, p);
        }
        return peaks;
    }

    void publishSnapshotLocked()
    {
        rtSnapshots[rtWriterSlot] = clips;
        hasClips.store(!clips.empty(), std::memory_order_release);
        const uint8_t prev = rtMiddleAndDirty.exchange(
            static_cast<uint8_t>((rtWriterSlot & 0x03u) | 0x04u), std::memory_order_acq_rel);
        rtWriterSlot = static_cast<uint8_t>(prev & 0x03u);
    }

    void syncSnapshotOnAudioThread() noexcept
    {
        const uint8_t mid = rtMiddleAndDirty.load(std::memory_order_acquire);
        if (mid & 0x04u)
        {
            const uint8_t swapped = rtMiddleAndDirty.exchange(
                static_cast<uint8_t>(rtReaderSlot & 0x03u), std::memory_order_acq_rel);
            rtReaderSlot = static_cast<uint8_t>(swapped & 0x03u);
        }
    }

    juce::AudioFormatManager formatManager;
    mutable juce::CriticalSection lock;
    std::vector<std::shared_ptr<AudioClip>> clips;
    std::atomic<uint64_t> nextClipId{0};

    std::array<std::vector<std::shared_ptr<AudioClip>>, 3> rtSnapshots;
    std::array<std::atomic<bool>, kMaxAudioTracks> trackMonoMode;
    std::array<std::atomic<bool>, kMaxAudioTracks> trackMuted;
    std::array<std::atomic<bool>, kMaxAudioTracks> trackSolo;
    std::array<std::atomic<float>, kMaxAudioTracks> trackGain;
    std::array<std::atomic<float>, kMaxAudioTracks> trackPan;
    std::array<std::atomic<bool>, kMaxAudioTracks> trackPhaseInvert;
    std::atomic<uint8_t> rtMiddleAndDirty{1u};
    std::atomic<bool> hasClips{false};
    uint8_t rtWriterSlot{2u};
    uint8_t rtReaderSlot{0u};
};

} // namespace DSGNRG::Engine
