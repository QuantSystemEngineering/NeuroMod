#pragma once

#include <JuceHeader.h>
#include <array>
#include <algorithm>
#include <atomic>
#include <cmath>

namespace DSGNRG::Audio
{

/**
 * @brief Thread-safe telemetry snapshot representing instantaneous audio metrics
 * and spectral distribution for the UI visualizer.
 */
struct alignas(16) TelemetryFrame
{
    float peakMasterL = 0.0f;
    float peakMasterR = 0.0f;
    float rmsMasterL  = 0.0f;
    float rmsMasterR  = 0.0f;
    float peakKick    = 0.0f;
    float peakSub     = 0.0f;
    float peakReese   = 0.0f;
    float playheadPos = 0.0f;
    std::array<float, 8> trackPeaks{};
    std::array<float, 128> waveformMono{};
    std::array<float, 512> spectrumBins{};
};

/**
 * @brief Lock-free SPSC telemetry bridge with UI-thread offloaded 1024-pt FFT.
 *
 * Audio-thread guarantee:
 *  - Zero FFT / SpinLock / alloca on audio thread
 *  - Single fused sample traversal for peaks, RMS, and mono ring copy
 *  - 16 KB SPSC mono audio ring + lock-free max-hold peak atomics
 *  - Preserves pushFrame()/popLatestFrame() compatibility for tests & IPC
 */
class TelemetryFifo
{
public:
    static constexpr int CAPACITY = 128;
    static constexpr int FFT_ORDER = 10;             // 2^10 = 1024 points
    static constexpr int FFT_SIZE = 1 << FFT_ORDER;  // 1024 points
    static constexpr int NUM_BINS = FFT_SIZE / 2;    // 512 bins
    static constexpr int MONO_RING_CAPACITY = 4096;  // 16 KB L1/L2 friendly ring

    TelemetryFifo()
        : directFifo(CAPACITY),
          monoRingFifo(MONO_RING_CAPACITY),
          forwardFFT(FFT_ORDER)
    {
        for (int i = 0; i < FFT_SIZE; ++i)
        {
            hannWindow[static_cast<size_t>(i)] =
                0.5f * (1.0f - std::cos(2.0f * juce::MathConstants<float>::pi
                                        * static_cast<float>(i) / static_cast<float>(FFT_SIZE - 1)));
        }
        fftInputBuffer.fill(0.0f);
        fftWorkBuffer.fill(0.0f);
        monoRing.fill(0.0f);
    }

    void reset() noexcept
    {
        directFifo.reset();
        monoRingFifo.reset();
        fftInputPos = 0;
        fftInputBuffer.fill(0.0f);
        fftWorkBuffer.fill(0.0f);
        monoRing.fill(0.0f);
        peakHoldMasterL.store(0.0f, std::memory_order_relaxed);
        peakHoldMasterR.store(0.0f, std::memory_order_relaxed);
        latestRmsL.store(0.0f, std::memory_order_relaxed);
        latestRmsR.store(0.0f, std::memory_order_relaxed);
        peakHoldKick.store(0.0f, std::memory_order_relaxed);
        peakHoldSub.store(0.0f, std::memory_order_relaxed);
        peakHoldReese.store(0.0f, std::memory_order_relaxed);
        for (auto& tp : peakHoldTracks)
            tp.store(0.0f, std::memory_order_relaxed);
        latestPlayhead.store(0.0f, std::memory_order_relaxed);
        audioStatsReady.store(false, std::memory_order_release);
    }

    void updateTrackPeak(int trackIdx, float peak) noexcept
    {
        if (trackIdx >= 0 && trackIdx < 8 && consumerActive.load(std::memory_order_relaxed))
            updateMaxAtomic(peakHoldTracks[static_cast<size_t>(trackIdx)], peak);
    }

    void setConsumerActive(bool active) noexcept
    {
        consumerActive.store(active, std::memory_order_release);
    }

    /**
     * @brief Pushes lightweight audio block metrics and raw mono samples on RT thread.
     * Executes ZERO FFTs, zero SpinLocks, zero alloca, and single-pass traversal.
     */
    void pushAudioBlock(const juce::AudioBuffer<float>& masterBuf,
                        const juce::AudioBuffer<float>& kickBuf,
                        const juce::AudioBuffer<float>& subBuf,
                        const juce::AudioBuffer<float>& reeseBuf,
                        int startSample, int numSamples,
                        float playhead = 0.0f) noexcept
    {
        if (numSamples <= 0 || masterBuf.getNumChannels() <= 0)
            return;
        if (!consumerActive.load(std::memory_order_relaxed))
            return;

        const float* masterL = masterBuf.getReadPointer(0, startSample);
        const bool stereoMaster = masterBuf.getNumChannels() > 1;
        const float* masterR = stereoMaster ? masterBuf.getReadPointer(1, startSample) : masterL;

        float maxL = 0.0f;
        float maxR = 0.0f;
        float sumSqL = 0.0f;
        float sumSqR = 0.0f;

        // Write mono downmix directly into SPSC ring while computing peaks + RMS in one fused pass
        const int writeCount = std::min(numSamples, MONO_RING_CAPACITY - 1);
        const int skipOffset = numSamples - writeCount;
        int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
        const int freeSpace = monoRingFifo.getFreeSpace();
        const bool canWriteRing = (freeSpace >= writeCount);
        if (canWriteRing)
        {
            monoRingFifo.prepareToWrite(writeCount, start1, size1, start2, size2);
        }

        int ringWritten = 0;
        for (int i = 0; i < numSamples; ++i)
        {
            const float l = masterL[i];
            const float r = masterR[i];
            const float absL = std::abs(l);
            const float absR = std::abs(r);
            if (absL > maxL) maxL = absL;
            if (absR > maxR) maxR = absR;
            sumSqL += l * l;
            sumSqR += r * r;

            if (canWriteRing && i >= skipOffset)
            {
                const float mono = 0.5f * (l + r);
                if (ringWritten < size1)
                    monoRing[static_cast<size_t>(start1 + ringWritten)] = mono;
                else if (ringWritten < size1 + size2)
                    monoRing[static_cast<size_t>(start2 + (ringWritten - size1))] = mono;
                ++ringWritten;
            }
        }

        if (canWriteRing)
            monoRingFifo.finishedWrite(ringWritten);

        const float invN = 1.0f / static_cast<float>(numSamples);
        const float rmsL = std::sqrt(sumSqL * invN);
        const float rmsR = stereoMaster ? std::sqrt(sumSqR * invN) : rmsL;

        updateMaxAtomic(peakHoldMasterL, maxL);
        updateMaxAtomic(peakHoldMasterR, stereoMaster ? maxR : maxL);
        latestRmsL.store(rmsL, std::memory_order_relaxed);
        latestRmsR.store(rmsR, std::memory_order_relaxed);

        if (kickBuf.getNumChannels() > 0)
            updateMaxAtomic(peakHoldKick, kickBuf.getMagnitude(0, startSample, numSamples));
        if (subBuf.getNumChannels() > 0)
            updateMaxAtomic(peakHoldSub, subBuf.getMagnitude(0, startSample, numSamples));
        if (reeseBuf.getNumChannels() > 0)
            updateMaxAtomic(peakHoldReese, reeseBuf.getMagnitude(0, startSample, numSamples));

        latestPlayhead.store(playhead, std::memory_order_relaxed);
        audioStatsReady.store(true, std::memory_order_release);
    }

    void pushAudioBlock(const juce::AudioBuffer<float>& masterBuf,
                        int startSample, int numSamples,
                        float playhead = 0.0f) noexcept
    {
        juce::AudioBuffer<float> emptyBuf;
        pushAudioBlock(masterBuf, emptyBuf, emptyBuf, emptyBuf, startSample, numSamples, playhead);
    }

    /**
     * @brief Directly push a pre-computed TelemetryFrame (unit tests / mock harness compatibility)
     */
    bool pushFrame(const TelemetryFrame& frame) noexcept
    {
        int start1, size1, start2, size2;
        directFifo.prepareToWrite(1, start1, size1, start2, size2);

        if (size1 > 0)
            directRing[static_cast<size_t>(start1)] = frame;
        else if (size2 > 0)
            directRing[static_cast<size_t>(start2)] = frame;

        directFifo.finishedWrite(size1 + size2);
        return (size1 + size2) > 0;
    }

    /**
     * @brief Consumes latest telemetry on UI/worker thread and computes FFT off the audio thread.
     */
    bool popLatestFrame(TelemetryFrame& outFrame) noexcept
    {
        // 1. Drain explicit pushFrame entries if any exist (unit test path)
        const int numDirect = directFifo.getNumReady();
        if (numDirect > 0)
        {
            int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
            directFifo.prepareToRead(numDirect, start1, size1, start2, size2);
            if (size2 > 0)
                outFrame = directRing[static_cast<size_t>(start2 + size2 - 1)];
            else if (size1 > 0)
                outFrame = directRing[static_cast<size_t>(start1 + size1 - 1)];
            directFifo.finishedRead(size1 + size2);
            return true;
        }

        // 2. Otherwise read RT atomic scalar peaks + drain mono ring to run FFT on UI thread
        if (!audioStatsReady.exchange(false, std::memory_order_acq_rel))
            return false;

        outFrame.peakMasterL = peakHoldMasterL.exchange(0.0f, std::memory_order_relaxed);
        outFrame.peakMasterR = peakHoldMasterR.exchange(0.0f, std::memory_order_relaxed);
        outFrame.rmsMasterL = latestRmsL.load(std::memory_order_relaxed);
        outFrame.rmsMasterR = latestRmsR.load(std::memory_order_relaxed);
        outFrame.peakKick = peakHoldKick.exchange(0.0f, std::memory_order_relaxed);
        outFrame.peakSub = peakHoldSub.exchange(0.0f, std::memory_order_relaxed);
        outFrame.peakReese = peakHoldReese.exchange(0.0f, std::memory_order_relaxed);
        for (size_t i = 0; i < 8; ++i)
            outFrame.trackPeaks[i] = peakHoldTracks[i].exchange(0.0f, std::memory_order_relaxed);
        outFrame.playheadPos = latestPlayhead.load(std::memory_order_relaxed);

        const int readySamples = monoRingFifo.getNumReady();
        if (readySamples > 0)
        {
            int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
            monoRingFifo.prepareToRead(readySamples, start1, size1, start2, size2);

            for (int i = 0; i < size1; ++i)
            {
                fftInputBuffer[static_cast<size_t>(fftInputPos)] = monoRing[static_cast<size_t>(start1 + i)];
                if (++fftInputPos >= FFT_SIZE) fftInputPos = 0;
            }
            for (int i = 0; i < size2; ++i)
            {
                fftInputBuffer[static_cast<size_t>(fftInputPos)] = monoRing[static_cast<size_t>(start2 + i)];
                if (++fftInputPos >= FFT_SIZE) fftInputPos = 0;
            }
            monoRingFifo.finishedRead(size1 + size2);
        }

        if (outFrame.peakMasterL > 1e-5f || outFrame.peakMasterR > 1e-5f)
        {
            // Populate real 128-sample time-domain waveform from latest mono ring
            int waveRead = (fftInputPos - 128 + FFT_SIZE) % FFT_SIZE;
            for (int i = 0; i < 128; ++i)
            {
                outFrame.waveformMono[static_cast<size_t>(i)] = fftInputBuffer[static_cast<size_t>(waveRead)];
                if (++waveRead >= FFT_SIZE) waveRead = 0;
            }

            int readPos = fftInputPos;
            for (int i = 0; i < FFT_SIZE; ++i)
            {
                fftWorkBuffer[static_cast<size_t>(i)] =
                    fftInputBuffer[static_cast<size_t>(readPos)] * hannWindow[static_cast<size_t>(i)];
                if (++readPos >= FFT_SIZE) readPos = 0;
            }
            std::fill(fftWorkBuffer.begin() + FFT_SIZE, fftWorkBuffer.end(), 0.0f);
            forwardFFT.performFrequencyOnlyForwardTransform(fftWorkBuffer.data(), true);

            // Convert linear FFT magnitude to normalized dB scale (-72 dB .. 0 dB -> 0.0 .. 1.0)
            // Compensate for Hann window coherent gain (~0.5) by multiplying by 2 / FFT_SIZE = 1 / NUM_BINS
            constexpr float invBins = 1.0f / static_cast<float>(NUM_BINS);
            for (int i = 0; i < NUM_BINS; ++i)
            {
                const float mag = fftWorkBuffer[static_cast<size_t>(i)] * invBins;
                const float db = 20.0f * std::log10(std::max(mag, 1.0e-6f));
                outFrame.spectrumBins[static_cast<size_t>(i)] = juce::jlimit(0.0f, 1.0f, (db + 72.0f) / 72.0f);
            }
        }
        else
        {
            outFrame.spectrumBins.fill(0.0f);
            outFrame.waveformMono.fill(0.0f);
        }

        return true;
    }

private:
    static inline void updateMaxAtomic(std::atomic<float>& target, float val) noexcept
    {
        float prev = target.load(std::memory_order_relaxed);
        while (val > prev && !target.compare_exchange_weak(prev, val, std::memory_order_relaxed))
        {
        }
    }

    juce::AbstractFifo directFifo;
    std::array<TelemetryFrame, CAPACITY> directRing{};

    alignas(64) juce::AbstractFifo monoRingFifo;
    std::array<float, MONO_RING_CAPACITY> monoRing{};

    // UI-thread only FFT state (never touched on audio thread)
    juce::dsp::FFT forwardFFT;
    std::array<float, FFT_SIZE> hannWindow{};
    std::array<float, FFT_SIZE> fftInputBuffer{};
    std::array<float, FFT_SIZE * 2> fftWorkBuffer{};
    int fftInputPos = 0;

    std::atomic<bool> consumerActive{true};
    std::atomic<bool> audioStatsReady{false};
    std::atomic<float> peakHoldMasterL{0.0f};
    std::atomic<float> peakHoldMasterR{0.0f};
    std::atomic<float> latestRmsL{0.0f};
    std::atomic<float> latestRmsR{0.0f};
    std::atomic<float> peakHoldKick{0.0f};
    std::atomic<float> peakHoldSub{0.0f};
    std::atomic<float> peakHoldReese{0.0f};
    std::array<std::atomic<float>, 8> peakHoldTracks{};
    std::atomic<float> latestPlayhead{0.0f};
};

} // namespace DSGNRG::Audio
