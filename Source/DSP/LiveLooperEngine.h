#pragma once

#include <JuceHeader.h>
#include "../Core/AudioTrackEngine.h"
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <memory>
#include <string>

namespace DSGNRG::DSP
{

/**
 * Lock-Free, Zero-Alloc 8-Slot Stereo Live Looper & 30-Second Retrospective Audio Capture ("Retro-Grab").
 * - Pre-allocates all 8 loop buffers (up to 16 seconds stereo each) and a 30-second stereo retro ring buffer in prepareToPlay().
 * - Zero heap allocations and zero locks in processBlock().
 * - Supports Record, Overdub, Play, Stop, Clear, Reverse, Half-Speed (0.5x), Double-Speed (2.0x), Mute, Volume,
 *   Retro-Grab (1/2/4/8 bars), and Bounce-to-AudioTrackEngine.
 */
class LiveLooperEngine
{
public:
    static constexpr int kNumSlots = 8;
    static constexpr double kMaxSlotSeconds = 16.0;
    static constexpr double kRetroSeconds = 30.0;

    enum class SlotState : int
    {
        Empty = 0,
        Recording = 1,
        Playing = 2,
        Overdubbing = 3,
        Stopped = 4
    };

    struct SlotInfo
    {
        int index{0};
        int state{0};
        int lengthSamples{0};
        float playheadNorm{0.0f};
        float volume{0.85f};
        float rate{1.0f};
        bool reversed{false};
        bool muted{false};
    };

    void prepareToPlay(double newSampleRate)
    {
        sampleRate = (newSampleRate > 8000.0) ? newSampleRate : 44100.0;
        const int maxSlotLen = static_cast<int>(sampleRate * kMaxSlotSeconds);
        const int retroLen = static_cast<int>(sampleRate * kRetroSeconds);

        for (auto& slot : slots)
        {
            slot.buffer.setSize(2, maxSlotLen, false, true, true);
            slot.lengthSamples.store(0, std::memory_order_relaxed);
            slot.playPos = 0.0;
            slot.recPos = 0;
            slot.state.store(static_cast<int>(SlotState::Empty), std::memory_order_relaxed);
            slot.volume.store(0.85f, std::memory_order_relaxed);
            slot.rate.store(1.0f, std::memory_order_relaxed);
            slot.reversed.store(false, std::memory_order_relaxed);
            slot.muted.store(false, std::memory_order_relaxed);
        }

        retroBuffer.setSize(2, retroLen, false, true, true);
        retroWritePos.store(0, std::memory_order_relaxed);
        retroCapacity = retroLen;
        prepared.store(true, std::memory_order_release);
    }

    /**
     * Real-Time Audio Thread (Zero Locks, Zero Allocations):
     * 1. Continuously records incoming stereo audio into the 30s Retro-Grab ring buffer.
     * 2. Processes Recording / Overdubbing / Playback for all 8 stereo loop slots and sums into buffer.
     */
    void processBlock(juce::AudioBuffer<float>& buffer) noexcept
    {
        if (!prepared.load(std::memory_order_acquire) || retroCapacity <= 0)
            return;

        const int numSamples = buffer.getNumSamples();
        const int numCh = buffer.getNumChannels();
        if (numSamples <= 0 || numCh <= 0)
            return;

        const float* inL = buffer.getReadPointer(0);
        const float* inR = (numCh > 1) ? buffer.getReadPointer(1) : inL;
        float* outL = buffer.getWritePointer(0);
        float* outR = (numCh > 1) ? buffer.getWritePointer(1) : nullptr;

        // 1. Write incoming audio to 30-second Retro-Grab circular buffer
        float* retroL = retroBuffer.getWritePointer(0);
        float* retroR = retroBuffer.getWritePointer(1);
        int rPos = retroWritePos.load(std::memory_order_relaxed);
        for (int i = 0; i < numSamples; ++i)
        {
            retroL[rPos] = inL[i];
            retroR[rPos] = inR[i];
            if (++rPos >= retroCapacity) rPos = 0;
        }
        retroWritePos.store(rPos, std::memory_order_release);

        // 2. Process all 8 Looper Slots
        for (auto& slot : slots)
        {
            const int st = slot.state.load(std::memory_order_acquire);
            const int cap = slot.buffer.getNumSamples();
            if (cap <= 0 || st == static_cast<int>(SlotState::Empty) || st == static_cast<int>(SlotState::Stopped))
                continue;

            float* sL = slot.buffer.getWritePointer(0);
            float* sR = slot.buffer.getWritePointer(1);

            if (st == static_cast<int>(SlotState::Recording))
            {
                if (slot.resetRecPosRequested.exchange(false, std::memory_order_acq_rel))
                    slot.recPos = 0;

                for (int i = 0; i < numSamples; ++i)
                {
                    if (slot.recPos < cap)
                    {
                        sL[slot.recPos] = inL[i];
                        sR[slot.recPos] = inR[i];
                        ++slot.recPos;
                    }
                    else
                    {
                        slot.lengthSamples.store(cap, std::memory_order_release);
                        slot.playPos = 0.0;
                        slot.state.store(static_cast<int>(SlotState::Playing), std::memory_order_release);
                        break;
                    }
                }
                slot.lengthSamples.store(slot.recPos, std::memory_order_release);
            }
            else if (st == static_cast<int>(SlotState::Playing) || st == static_cast<int>(SlotState::Overdubbing))
            {
                if (slot.resetPlayPosRequested.exchange(false, std::memory_order_acq_rel))
                    slot.playPos = 0.0;

                const int len = slot.lengthSamples.load(std::memory_order_acquire);
                if (len <= 64)
                    continue;

                const bool isOverdub = (st == static_cast<int>(SlotState::Overdubbing));
                const bool isMuted = slot.muted.load(std::memory_order_relaxed);
                const bool isRev = slot.reversed.load(std::memory_order_relaxed);
                const float targetVol = isMuted ? 0.0f : slot.volume.load(std::memory_order_relaxed);
                const double step = static_cast<double>(slot.rate.load(std::memory_order_relaxed)) * (isRev ? -1.0 : 1.0);
                constexpr float kRampStep = 1.0f / 64.0f;

                for (int i = 0; i < numSamples; ++i)
                {
                    // 64-sample anti-click gain smoothing
                    const float diff = targetVol - slot.smoothedGain;
                    if (std::abs(diff) <= kRampStep)
                        slot.smoothedGain = targetVol;
                    else
                        slot.smoothedGain += (diff > 0.0f ? kRampStep : -kRampStep);

                    int idx0 = static_cast<int>(std::floor(slot.playPos));
                    const float frac = static_cast<float>(slot.playPos - static_cast<double>(idx0));
                    if (idx0 < 0) idx0 += len;
                    if (idx0 >= len) idx0 %= len;
                    const int idx1 = (idx0 + 1 < len) ? (idx0 + 1) : 0;

                    const float playL = sL[idx0] + (sL[idx1] - sL[idx0]) * frac;
                    const float playR = sR[idx0] + (sR[idx1] - sR[idx0]) * frac;

                    if (isOverdub)
                    {
                        sL[idx0] = std::clamp(sL[idx0] + inL[i], -1.5f, 1.5f);
                        sR[idx0] = std::clamp(sR[idx0] + inR[i], -1.5f, 1.5f);
                    }

                    if (slot.smoothedGain > 1.0e-4f)
                    {
                        outL[i] += playL * slot.smoothedGain;
                        if (outR != nullptr) outR[i] += playR * slot.smoothedGain;
                    }

                    slot.playPos += step;
                    while (slot.playPos >= static_cast<double>(len)) slot.playPos -= static_cast<double>(len);
                    while (slot.playPos < 0.0) slot.playPos += static_cast<double>(len);
                }
                slot.playheadNorm.store(static_cast<float>(slot.playPos / static_cast<double>(len)), std::memory_order_relaxed);
            }
        }
    }

    // Message-thread slot controls
    void setSlotAction(int slotIdx, const std::string& action)
    {
        if (slotIdx < 0 || slotIdx >= kNumSlots) return;
        auto& slot = slots[static_cast<size_t>(slotIdx)];

        if (action == "record")
        {
            slot.resetRecPosRequested.store(true, std::memory_order_release);
            slot.resetPlayPosRequested.store(true, std::memory_order_release);
            slot.lengthSamples.store(0, std::memory_order_release);
            slot.state.store(static_cast<int>(SlotState::Recording), std::memory_order_release);
        }
        else if (action == "play")
        {
            const int len = slot.lengthSamples.load(std::memory_order_acquire);
            if (len > 64)
            {
                slot.resetPlayPosRequested.store(true, std::memory_order_release);
                slot.state.store(static_cast<int>(SlotState::Playing), std::memory_order_release);
            }
        }
        else if (action == "overdub")
        {
            const int len = slot.lengthSamples.load(std::memory_order_acquire);
            if (len > 64)
                slot.state.store(static_cast<int>(SlotState::Overdubbing), std::memory_order_release);
        }
        else if (action == "stop")
        {
            const int len = slot.lengthSamples.load(std::memory_order_acquire);
            slot.state.store(len > 64 ? static_cast<int>(SlotState::Stopped) : static_cast<int>(SlotState::Empty),
                             std::memory_order_release);
        }
        else if (action == "clear")
        {
            slot.state.store(static_cast<int>(SlotState::Empty), std::memory_order_release);
            slot.lengthSamples.store(0, std::memory_order_release);
            slot.resetRecPosRequested.store(true, std::memory_order_release);
            slot.resetPlayPosRequested.store(true, std::memory_order_release);
            slot.playheadNorm.store(0.0f, std::memory_order_relaxed);
        }
        else if (action == "reverse")
        {
            slot.reversed.store(!slot.reversed.load(std::memory_order_relaxed), std::memory_order_relaxed);
        }
        else if (action == "half")
        {
            slot.rate.store(0.5f, std::memory_order_relaxed);
        }
        else if (action == "double")
        {
            slot.rate.store(2.0f, std::memory_order_relaxed);
        }
        else if (action == "normal")
        {
            slot.rate.store(1.0f, std::memory_order_relaxed);
        }
        else if (action == "mute")
        {
            slot.muted.store(!slot.muted.load(std::memory_order_relaxed), std::memory_order_relaxed);
        }
    }

    void setSlotVolume(int slotIdx, float vol) noexcept
    {
        if (slotIdx >= 0 && slotIdx < kNumSlots)
            slots[static_cast<size_t>(slotIdx)].volume.store(juce::jlimit(0.0f, 1.5f, vol), std::memory_order_relaxed);
    }

    /**
     * Retro-Grab: Captures the last `bars` bars from the continuous 30s retrospective ring buffer into `slotIdx` and starts playing!
     */
    bool retroGrabBars(int slotIdx, int bars, double bpm)
    {
        if (!prepared.load(std::memory_order_acquire) || slotIdx < 0 || slotIdx >= kNumSlots || retroCapacity <= 0)
            return false;

        const double safeBpm = std::clamp(bpm, 40.0, 300.0);
        const int grabBars = std::clamp(bars, 1, 8);
        const int grabSamples = std::clamp(
            static_cast<int>(std::round((60.0 / safeBpm) * 4.0 * grabBars * sampleRate)),
            256,
            std::min(retroCapacity, slots[static_cast<size_t>(slotIdx)].buffer.getNumSamples()));

        auto& slot = slots[static_cast<size_t>(slotIdx)];
        slot.state.store(static_cast<int>(SlotState::Stopped), std::memory_order_release);

        const int writeHead = retroWritePos.load(std::memory_order_acquire);
        int readStart = writeHead - grabSamples;
        if (readStart < 0) readStart += retroCapacity;

        const float* rL = retroBuffer.getReadPointer(0);
        const float* rR = retroBuffer.getReadPointer(1);
        float* dL = slot.buffer.getWritePointer(0);
        float* dR = slot.buffer.getWritePointer(1);

        for (int i = 0; i < grabSamples; ++i)
        {
            const int srcIdx = (readStart + i) % retroCapacity;
            dL[i] = rL[srcIdx];
            dR[i] = rR[srcIdx];
        }

        // Apply 128-sample anti-click crossfade at loop edges
        const int fade = std::min(128, grabSamples / 8);
        for (int i = 0; i < fade; ++i)
        {
            const float g = static_cast<float>(i) / static_cast<float>(fade);
            dL[i] *= g;
            dR[i] *= g;
            dL[grabSamples - 1 - i] *= g;
            dR[grabSamples - 1 - i] *= g;
        }

        slot.resetPlayPosRequested.store(true, std::memory_order_release);
        slot.lengthSamples.store(grabSamples, std::memory_order_release);
        slot.state.store(static_cast<int>(SlotState::Playing), std::memory_order_release);
        return true;
    }

    /**
     * Writes a Looper slot directly to a 24-bit stereo WAV file (used by Tracktion v3 Bounce-to-Track).
     */
    bool writeSlotToWavFile(int slotIdx, const juce::File& targetFile) const
    {
        if (slotIdx < 0 || slotIdx >= kNumSlots) return false;
        const auto& slot = slots[static_cast<size_t>(slotIdx)];
        const int len = slot.lengthSamples.load(std::memory_order_acquire);
        if (len <= 64) return false;

        if (targetFile.existsAsFile())
            targetFile.deleteFile();
        auto stream = targetFile.createOutputStream();
        if (stream == nullptr) return false;

        juce::WavAudioFormat wav;
        std::unique_ptr<juce::AudioFormatWriter> writer(
            wav.createWriterFor(stream.get(), sampleRate, 2, 24, {}, 0));
        if (writer == nullptr) return false;
        stream.release();
        return writer->writeFromAudioSampleBuffer(slot.buffer, 0, len);
    }

    /**
     * Bounces a Looper slot directly into AudioTrackEngine as a real Arrange Audio Clip!
     */
    std::string bounceSlotToAudioTrack(int slotIdx,
                                       DSGNRG::Engine::AudioTrackEngine& audioEngine,
                                       int audioTrackIndex,
                                       int64_t startSample)
    {
        if (slotIdx < 0 || slotIdx >= kNumSlots) return {};
        auto& slot = slots[static_cast<size_t>(slotIdx)];
        const int len = slot.lengthSamples.load(std::memory_order_acquire);
        if (len <= 64) return {};

        auto copyBuf = std::make_shared<juce::AudioBuffer<float>>(2, len);
        copyBuf->copyFrom(0, 0, slot.buffer, 0, 0, len);
        copyBuf->copyFrom(1, 0, slot.buffer, 1, 0, len);

        return audioEngine.addBufferClip(
            "Loop Slot " + std::to_string(slotIdx + 1),
            "",
            audioTrackIndex,
            startSample,
            sampleRate,
            std::move(copyBuf));
    }

    std::array<SlotInfo, kNumSlots> getSlotsState() const
    {
        std::array<SlotInfo, kNumSlots> out;
        for (int i = 0; i < kNumSlots; ++i)
        {
            const auto& s = slots[static_cast<size_t>(i)];
            out[static_cast<size_t>(i)] = {
                i,
                s.state.load(std::memory_order_relaxed),
                s.lengthSamples.load(std::memory_order_relaxed),
                s.playheadNorm.load(std::memory_order_relaxed),
                s.volume.load(std::memory_order_relaxed),
                s.rate.load(std::memory_order_relaxed),
                s.reversed.load(std::memory_order_relaxed),
                s.muted.load(std::memory_order_relaxed)
            };
        }
        return out;
    }

private:
    struct LoopSlot
    {
        juce::AudioBuffer<float> buffer;
        std::atomic<int> state{0};
        std::atomic<int> lengthSamples{0};
        std::atomic<float> playheadNorm{0.0f};
        std::atomic<float> volume{0.85f};
        std::atomic<float> rate{1.0f};
        std::atomic<bool> reversed{false};
        std::atomic<bool> muted{false};
        std::atomic<bool> resetPlayPosRequested{false};
        std::atomic<bool> resetRecPosRequested{false};
        double playPos{0.0};
        int recPos{0};
        float smoothedGain{0.0f};
    };

    std::array<LoopSlot, kNumSlots> slots;
    juce::AudioBuffer<float> retroBuffer;
    std::atomic<int> retroWritePos{0};
    int retroCapacity{0};
    double sampleRate{44100.0};
    std::atomic<bool> prepared{false};
};

} // namespace DSGNRG::DSP
