#pragma once

#include <atomic>
#include <array>
#include <cstdint>
#include <algorithm>
#include <cmath>

namespace DSGNRG::Engine
{

enum class TransportState
{
    Stopped,
    Playing,
    Paused
};

/**
 * Descriptor for a contiguous sub-segment of an audio processing block.
 * When an audio block wraps around a loop boundary, the block is decomposed into two
 * discrete slices to preserve timeline events with sample accuracy.
 */
struct PlayheadSlice
{
    int64_t startSample{0};   // Absolute timeline sample index of slice start
    int64_t endSample{0};     // Absolute timeline sample index of slice end (exclusive)
    int bufferOffset{0};      // Offset in samples into the audio/MIDI block buffer
    int numSamples{0};        // Duration of slice in samples
};

/**
 * PRO-DAW-005: Piecewise-linear TempoMap breakpoint & lock-free RT snapshot.
 */
struct TempoPoint
{
    double beat{0.0};
    double bpm{174.0};
};

struct TempoMapSnapshot
{
    static constexpr int kMaxPoints = 64;
    std::array<TempoPoint, kMaxPoints> points{};
    int count{0};
    int numerator{4};
    int denominator{4};
};

/**
 * Autonomous, sample-accurate transport clock for headless and hosted DAW execution.
 * Provides lock-free atomic seeking, sample-accurate loop-wrapping sub-slice decomposition,
 * and tempo/position tracking.
 */
class TransportController
{
public:
    TransportController() = default;
    ~TransportController() = default;

    TransportController(const TransportController&) = delete;
    TransportController& operator=(const TransportController&) = delete;

    /**
     * Prepares the transport for playback at the specified sample rate.
     */
    void prepare(double newSampleRate) noexcept
    {
        sampleRate = (newSampleRate > 0.0) ? newSampleRate : 44100.0;
        updateTimingConstants();
    }

    /**
     * Resets the transport to initial stopped state.
     */
    void reset() noexcept
    {
        stop();
        currentSamplePosition.store(0, std::memory_order_release);
        pendingSeekSample.store(-1, std::memory_order_release);
        setLoopRange(0, 0, false);
    }

    // --- Transport State Control ---

    void play() noexcept
    {
        state.store(TransportState::Playing, std::memory_order_release);
    }

    void pause() noexcept
    {
        state.store(TransportState::Paused, std::memory_order_release);
    }

    void stop() noexcept
    {
        state.store(TransportState::Stopped, std::memory_order_release);
        currentSamplePosition.store(0, std::memory_order_release);
        pendingSeekSample.store(-1, std::memory_order_release);
    }

    bool isPlaying() const noexcept
    {
        return state.load(std::memory_order_relaxed) == TransportState::Playing;
    }

    bool isPaused() const noexcept
    {
        return state.load(std::memory_order_relaxed) == TransportState::Paused;
    }

    bool isStopped() const noexcept
    {
        return state.load(std::memory_order_relaxed) == TransportState::Stopped;
    }

    TransportState getState() const noexcept
    {
        return state.load(std::memory_order_relaxed);
    }

    // --- Tempo & Timing ---

    void setBpm(double newBpm) noexcept
    {
        const double clampedBpm = std::clamp(newBpm, 20.0, 999.0);
        const double prevBpm = bpm.load(std::memory_order_relaxed);
        if (std::abs(clampedBpm - prevBpm) < 1e-5 && samplesPerQuarterNote.load(std::memory_order_relaxed) > 0.0)
            return;
        bpm.store(clampedBpm, std::memory_order_relaxed);
        updateTimingConstants();
    }

    double getBpm() const noexcept
    {
        return bpm.load(std::memory_order_relaxed);
    }

    double getSampleRate() const noexcept
    {
        return sampleRate;
    }

    double getSamplesPerQuarterNote() const noexcept
    {
        return samplesPerQuarterNote.load(std::memory_order_relaxed);
    }

    // --- PRO-DAW-005: Lock-Free Piecewise-Linear TempoMap ---

    /**
     * Publishes a sorted piecewise-linear TempoMap + time signature (message/control thread).
     * Zero allocations; wait-free snapshot swap for the audio thread & OfflineRenderer.
     */
    void setTempoMap(const TempoPoint* pts, int numPoints, int timeSigNum = 4, int timeSigDen = 4) noexcept
    {
        auto& dst = tempoBuffers[tempoWriterSlot];
        const int clampedCount = std::clamp(numPoints, 0, TempoMapSnapshot::kMaxPoints);
        dst.count = clampedCount;
        dst.numerator = std::clamp(timeSigNum, 1, 16);
        dst.denominator = (timeSigDen == 2 || timeSigDen == 4 || timeSigDen == 8 || timeSigDen == 16) ? timeSigDen : 4;
        for (int i = 0; i < clampedCount; ++i)
        {
            dst.points[static_cast<size_t>(i)].beat = std::max(0.0, pts[i].beat);
            dst.points[static_cast<size_t>(i)].bpm = std::clamp(pts[i].bpm, 20.0, 999.0);
        }
        if (clampedCount > 1)
        {
            std::sort(dst.points.begin(), dst.points.begin() + clampedCount,
                [](const TempoPoint& a, const TempoPoint& b) { return a.beat < b.beat; });
        }
        const uint8_t prev = tempoMiddleAndDirty.exchange(
            static_cast<uint8_t>(tempoWriterSlot | 0x80), std::memory_order_acq_rel);
        tempoWriterSlot = prev & 0x7F;
    }

    void clearTempoMap() noexcept
    {
        setTempoMap(nullptr, 0, 4, 4);
    }

    /**
     * Copies the latest published TempoMap into another TransportController (e.g. OfflineRenderer clone).
     */
    void copyTempoMapTo(TransportController& dest) const noexcept
    {
        const uint8_t idx = tempoMiddleAndDirty.load(std::memory_order_acquire) & 0x7F;
        const auto& snap = tempoBuffers[idx];
        if (snap.count > 0)
            dest.setTempoMap(snap.points.data(), snap.count, snap.numerator, snap.denominator);
        else
            dest.clearTempoMap();
    }

    double evaluateTempoAtBeat(const TempoMapSnapshot& map, double beat) const noexcept
    {
        if (map.count <= 0)
            return getBpm();
        if (map.count == 1 || beat <= map.points[0].beat)
            return map.points[0].bpm;
        const int last = map.count - 1;
        if (beat >= map.points[static_cast<size_t>(last)].beat)
            return map.points[static_cast<size_t>(last)].bpm;

        for (int i = 0; i < last; ++i)
        {
            const auto& p0 = map.points[static_cast<size_t>(i)];
            const auto& p1 = map.points[static_cast<size_t>(i + 1)];
            if (beat >= p0.beat && beat <= p1.beat)
            {
                const double span = p1.beat - p0.beat;
                if (span <= 1e-9)
                    return p1.bpm;
                const double t = (beat - p0.beat) / span;
                return p0.bpm + (p1.bpm - p0.bpm) * t;
            }
        }
        return map.points[static_cast<size_t>(last)].bpm;
    }

    double getBpmAtBeat(double beat) noexcept
    {
        if (tempoMiddleAndDirty.load(std::memory_order_acquire) & 0x80)
            tempoReaderSlot = tempoMiddleAndDirty.exchange(tempoReaderSlot, std::memory_order_acq_rel) & 0x7F;
        return evaluateTempoAtBeat(tempoBuffers[tempoReaderSlot], beat);
    }

    // --- Playhead Positioning & Atomic Seeking ---

    /**
     * Queues an atomic seek to target sample position.
     * The seek is drained at the beginning of the next audio block boundary.
     */
    void setPositionSamples(int64_t targetSample) noexcept
    {
        pendingSeekSample.store(std::max<int64_t>(0, targetSample), std::memory_order_release);
    }

    /**
     * Audio-thread direct sync (e.g. from host DAW playhead) avoiding unnecessary RMW exchange.
     */
    void setHostPositionDirect(int64_t targetSample) noexcept
    {
        currentSamplePosition.store(std::max<int64_t>(0, targetSample), std::memory_order_relaxed);
    }

    /**
     * Queues an atomic seek in quarter-note beats.
     */
    void setPositionBeats(double beats) noexcept
    {
        const double spqn = samplesPerQuarterNote.load(std::memory_order_relaxed);
        const int64_t sample = static_cast<int64_t>(std::round(std::max(0.0, beats) * spqn));
        setPositionSamples(sample);
    }

    int64_t getSamplePosition() const noexcept
    {
        return currentSamplePosition.load(std::memory_order_relaxed);
    }

    double getPositionBeats() const noexcept
    {
        const double spqn = samplesPerQuarterNote.load(std::memory_order_relaxed);
        if (spqn <= 0.0) return 0.0;
        return static_cast<double>(currentSamplePosition.load(std::memory_order_relaxed)) / spqn;
    }

    // --- Loop Range Configuration (Wait-Free Triple-Buffered Snapshot) ---

    struct LoopSnapshot
    {
        int64_t startSample{0};
        int64_t endSample{0};
        bool enabled{false};
    };

    void setLoopRange(int64_t startSample, int64_t endSample, bool loopEnabled) noexcept
    {
        const int64_t validStart = std::max<int64_t>(0, startSample);
        const int64_t validEnd = std::max<int64_t>(validStart, endSample);
        const bool active = loopEnabled && (validEnd > validStart);

        loopStart.store(validStart, std::memory_order_relaxed);
        loopEnd.store(validEnd, std::memory_order_relaxed);
        loopEnabled_.store(active, std::memory_order_relaxed);

        loopBuffers[loopWriterSlot] = { validStart, validEnd, active };
        loopWriterSlot = loopMiddleAndDirty.exchange(static_cast<uint8_t>(loopWriterSlot | 0x80), std::memory_order_acq_rel) & 0x7F;
    }

    void setLoopRangeBeats(double startBeats, double endBeats, bool loopEnabled) noexcept
    {
        const double spqn = samplesPerQuarterNote.load(std::memory_order_relaxed);
        const int64_t startSample = static_cast<int64_t>(std::round(std::max(0.0, startBeats) * spqn));
        const int64_t endSample = static_cast<int64_t>(std::round(std::max(0.0, endBeats) * spqn));
        setLoopRange(startSample, endSample, loopEnabled);
    }

    bool isLooping() const noexcept
    {
        return loopEnabled_.load(std::memory_order_relaxed);
    }

    int64_t getLoopStart() const noexcept
    {
        return loopStart.load(std::memory_order_relaxed);
    }

    int64_t getLoopEnd() const noexcept
    {
        return loopEnd.load(std::memory_order_relaxed);
    }

    // --- Audio Block Advancement & Sub-Slice Decomposition ---

    /**
     * Advance playhead for an audio processing block using sample-accurate sub-slices.
     * When wrapping across loop boundaries, splits the block into two consecutive slices:
     *   - Slice 0: [start, loopEnd) rendered to buffer offset 0 (length = loopEnd - start)
     *   - Slice 1: [loopStart, loopStart + remaining) rendered to buffer offset samplesBeforeWrap
     *
     * This guarantees events at loopStart (Beat 1 downbeat) are dispatched with sample accuracy.
     *
     * @param numSamples Number of samples in the incoming audio block (e.g. 256, 512, 1024).
     * @param outSlices Array of size 2 filled with active slice descriptors.
     * @return Number of active slices (0 if stopped, 1 if linear, 2 if wrapped).
     */
    int advanceBlockSlices(int numSamples, std::array<PlayheadSlice, 2>& outSlices) noexcept
    {
        // 1. Drain atomic seek queue at block boundary (fast-path check avoids unconditional RMW)
        if (pendingSeekSample.load(std::memory_order_relaxed) >= 0)
        {
            const int64_t seekTarget = pendingSeekSample.exchange(-1, std::memory_order_acq_rel);
            if (seekTarget >= 0)
            {
                currentSamplePosition.store(seekTarget, std::memory_order_relaxed);
            }
        }

        // Acquire latest consistent LoopSnapshot & TempoMapSnapshot cleanly (wait-free)
        if (loopMiddleAndDirty.load(std::memory_order_acquire) & 0x80)
        {
            loopReaderSlot = loopMiddleAndDirty.exchange(loopReaderSlot, std::memory_order_acq_rel) & 0x7F;
        }
        const LoopSnapshot& loopCfg = loopBuffers[loopReaderSlot];

        if (tempoMiddleAndDirty.load(std::memory_order_acquire) & 0x80)
        {
            tempoReaderSlot = tempoMiddleAndDirty.exchange(tempoReaderSlot, std::memory_order_acq_rel) & 0x7F;
        }
        const TempoMapSnapshot& tempoMap = tempoBuffers[tempoReaderSlot];
        if (tempoMap.count >= 2)
        {
            const double curBeat = static_cast<double>(currentSamplePosition.load(std::memory_order_relaxed))
                                 / std::max(1.0, samplesPerQuarterNote.load(std::memory_order_relaxed));
            setBpm(evaluateTempoAtBeat(tempoMap, curBeat));
        }

        // 2. Stopped or Paused State: 0 slices active
        if (state.load(std::memory_order_relaxed) != TransportState::Playing)
        {
            const int64_t current = currentSamplePosition.load(std::memory_order_relaxed);
            outSlices[0] = { current, current, 0, 0 };
            outSlices[1] = { 0, 0, 0, 0 };
            return 0;
        }

        if (numSamples <= 0)
        {
            return 0;
        }

        int64_t start = currentSamplePosition.load(std::memory_order_relaxed);
        int64_t end = start + numSamples;

        // 3. Loop Wrap Handling
        if (loopCfg.enabled)
        {
            const int64_t lStart = loopCfg.startSample;
            const int64_t lEnd = loopCfg.endSample;
            const int64_t loopLen = lEnd - lStart;

            if (loopLen > 0)
            {
                // If playhead was positioned beyond loopEnd (e.g. via seek or loop resize)
                if (start >= lEnd)
                {
                    start = lStart + ((start - lStart) % loopLen);
                    end = start + numSamples;
                }

                // Check if current block reaches or crosses loopEnd
                if (end >= lEnd)
                {
                    const int samplesBeforeWrap = static_cast<int>(lEnd - start);

                    if (samplesBeforeWrap <= 0)
                    {
                        const int span = static_cast<int>(std::min<int64_t>(numSamples, loopLen));
                        const int64_t nextPos = lStart + (static_cast<int64_t>(numSamples) % loopLen);
                        outSlices[0] = { lStart, lStart + span, 0, span };
                        outSlices[1] = { 0, 0, 0, 0 };
                        currentSamplePosition.store(nextPos, std::memory_order_relaxed);
                        return 1;
                    }

                    if (samplesBeforeWrap < numSamples)
                    {
                        const int rawAfterWrap = numSamples - samplesBeforeWrap;
                        const int samplesAfterWrap = static_cast<int>(std::min<int64_t>(rawAfterWrap, loopLen));
                        const int64_t nextPos = lStart + (static_cast<int64_t>(rawAfterWrap) % loopLen);

                        // Slice 0: Pre-wrap portion up to loopEnd
                        outSlices[0] = { start, lEnd, 0, samplesBeforeWrap };

                        // Slice 1: Post-wrap portion starting from loopStart
                        outSlices[1] = { lStart, lStart + samplesAfterWrap, samplesBeforeWrap, samplesAfterWrap };

                        currentSamplePosition.store(nextPos, std::memory_order_relaxed);
                        return 2;
                    }
                }
            }
        }

        // 4. Standard Linear Advancement (No wrap)
        outSlices[0] = { start, end, 0, numSamples };
        outSlices[1] = { 0, 0, 0, 0 };
        currentSamplePosition.store(end, std::memory_order_relaxed);
        return 1;
    }

private:
    void updateTimingConstants() noexcept
    {
        const double currentBpm = bpm.load(std::memory_order_relaxed);
        if (currentBpm > 0.0 && sampleRate > 0.0)
        {
            samplesPerQuarterNote.store((60.0 / currentBpm) * sampleRate, std::memory_order_relaxed);
        }
    }

    double sampleRate{44100.0};
    std::atomic<double> samplesPerQuarterNote{15206.89655};
    std::atomic<double> bpm{174.0};
    std::atomic<TransportState> state{TransportState::Stopped};
    std::atomic<int64_t> currentSamplePosition{0};
    std::atomic<int64_t> pendingSeekSample{-1}; // Atomic seek queue
    std::atomic<int64_t> loopStart{0};
    std::atomic<int64_t> loopEnd{0};
    std::atomic<bool> loopEnabled_{false};

    std::array<LoopSnapshot, 3> loopBuffers{};
    alignas(64) std::atomic<uint8_t> loopMiddleAndDirty{1};
    uint8_t loopWriterSlot{2};
    uint8_t loopReaderSlot{0};

    std::array<TempoMapSnapshot, 3> tempoBuffers{};
    alignas(64) std::atomic<uint8_t> tempoMiddleAndDirty{1};
    uint8_t tempoWriterSlot{2};
    uint8_t tempoReaderSlot{0};
};

} // namespace DSGNRG::Engine
