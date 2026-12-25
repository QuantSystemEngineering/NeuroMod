#pragma once

#include <JuceHeader.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <vector>
#include "VintageHardwareColoration.h"

namespace DSGNRG::DSP
{

/**
 * Zero-allocation, lock-free 4-Bus Stereo Aux Return FX & Sidechain Processor (PRO-DAW-006).
 *
 *  - AUX 0 (AUX 1 CRUSH):     Parallel Drum Crush / Asymmetric Tape Saturation + Warmth LPF
 *  - AUX 1 (AUX 2 REVERB):    Lush Stereo Shimmer Reverb (juce::dsp::Reverb)
 *  - AUX 2 (AUX 3 DELAY):     Tempo-Synced 1/8D Ping-Pong Stereo Delay with High-Cut Damping
 *  - AUX 3 (AUX 4 SIDECHAIN): Kick/Snare Envelope Follower Dynamic Ducking
 */
class AuxBusProcessor
{
public:
    static constexpr int kNumAuxBuses = 4;
    static constexpr int kMaxDelaySamples = 192000; // 2.0s @ 96kHz

    AuxBusProcessor()
    {
        for (int i = 0; i < kNumAuxBuses; ++i)
        {
            returnGain[static_cast<size_t>(i)].store(0.8f, std::memory_order_relaxed);
            muted[static_cast<size_t>(i)].store(false, std::memory_order_relaxed);
            solo[static_cast<size_t>(i)].store(false, std::memory_order_relaxed);
        }
        fxParam[0].store(72.0f, std::memory_order_relaxed); // Crush Drive (0..100)
        fxParam[1].store(3.8f, std::memory_order_relaxed);  // Reverb Decay (0.5..8.0s)
        fxParam[2].store(48.0f, std::memory_order_relaxed); // Delay Feedback (0..90%)
        fxParam[3].store(85.0f, std::memory_order_relaxed); // Sidechain Depth (0..100%)
    }

    void prepare(double sr, int maxBlockSize)
    {
        sampleRate = (sr > 0.0) ? sr : 44100.0;
        const int blockCap = std::max(256, maxBlockSize);

        for (auto& buf : auxBuffers)
            buf.setSize(2, blockCap, false, true, true);

        sidechainEnvBuf.assign(static_cast<size_t>(blockCap), 0.0f);
        delayLineL.assign(static_cast<size_t>(kMaxDelaySamples), 0.0f);
        delayLineR.assign(static_cast<size_t>(kMaxDelaySamples), 0.0f);

        juce::dsp::ProcessSpec spec{};
        spec.sampleRate = sampleRate;
        spec.maximumBlockSize = static_cast<juce::uint32>(blockCap);
        spec.numChannels = 2;
        reverb.prepare(spec);
        updateReverbParams(fxParam[1].load(std::memory_order_relaxed));
        mackieConsoleStage.prepare(sampleRate);

        reset();
    }

    void reset() noexcept
    {
        for (auto& buf : auxBuffers)
            buf.clear();
        std::fill(delayLineL.begin(), delayLineL.end(), 0.0f);
        std::fill(delayLineR.begin(), delayLineR.end(), 0.0f);
        delayWritePos = 0;
        crushLpL = crushLpR = 0.0f;
        delayLpL = delayLpR = 0.0f;
        sidechainEnv = 0.0f;
        reverb.reset();
        mackieConsoleStage.reset();
    }

    void setAuxReturnState(int auxIdx, float volume, bool isMuted, bool isSolo, float paramVal) noexcept
    {
        if (auxIdx < 0 || auxIdx >= kNumAuxBuses)
            return;
        const auto idx = static_cast<size_t>(auxIdx);
        returnGain[idx].store(juce::jlimit(0.0f, 2.0f, volume), std::memory_order_relaxed);
        muted[idx].store(isMuted, std::memory_order_relaxed);
        solo[idx].store(isSolo, std::memory_order_relaxed);
        fxParam[idx].store(paramVal, std::memory_order_relaxed);
    }

    void clearAuxInputs(int numSamples) noexcept
    {
        const int n = std::min(numSamples, auxBuffers[0].getNumSamples());
        for (int a = 0; a < 3; ++a)
            auxBuffers[static_cast<size_t>(a)].clear(0, n);
    }

    /**
     * RT-safe: Accumulates a stereo track send into AUX 0..2 buffers.
     */
    void addSend(int auxIdx, const juce::AudioBuffer<float>& src, int numSamples, float sendGain) noexcept
    {
        if (auxIdx < 0 || auxIdx >= 3 || sendGain <= 1.0e-5f || numSamples <= 0)
            return;
        auto& dest = auxBuffers[static_cast<size_t>(auxIdx)];
        const int n = std::min(numSamples, dest.getNumSamples());
        if (src.getNumChannels() >= 2 && dest.getNumChannels() >= 2)
        {
            dest.addFrom(0, 0, src, 0, 0, n, sendGain);
            dest.addFrom(1, 0, src, 1, 0, n, sendGain);
        }
        else if (src.getNumChannels() == 1 && dest.getNumChannels() >= 2)
        {
            dest.addFrom(0, 0, src, 0, 0, n, sendGain);
            dest.addFrom(1, 0, src, 0, 0, n, sendGain);
        }
    }

    /**
     * RT-safe: Computes the Kick + Snare sidechain envelope for the current block (AUX 4).
     */
    void computeSidechainEnvelope(const juce::AudioBuffer<float>& kickBuf,
                                  const juce::AudioBuffer<float>& snareBuf,
                                  int numSamples) noexcept
    {
        const int n = std::min(numSamples, static_cast<int>(sidechainEnvBuf.size()));
        if (n <= 0)
            return;

        const float* kL = (kickBuf.getNumChannels() > 0) ? kickBuf.getReadPointer(0) : nullptr;
        const float* kR = (kickBuf.getNumChannels() > 1) ? kickBuf.getReadPointer(1) : kL;
        const float* sL = (snareBuf.getNumChannels() > 0) ? snareBuf.getReadPointer(0) : nullptr;
        const float* sR = (snareBuf.getNumChannels() > 1) ? snareBuf.getReadPointer(1) : sL;

        // Fast 2ms attack, smooth 110ms release envelope follower
        const float attackCoeff = std::exp(-1.0f / (0.002f * static_cast<float>(sampleRate)));
        const float releaseCoeff = std::exp(-1.0f / (0.110f * static_cast<float>(sampleRate)));

        float env = sidechainEnv;
        for (int i = 0; i < n; ++i)
        {
            float trig = 0.0f;
            if (kL != nullptr) trig = std::max(trig, std::max(std::abs(kL[i]), std::abs(kR[i])));
            if (sL != nullptr) trig = std::max(trig, 0.75f * std::max(std::abs(sL[i]), std::abs(sR[i])));
            trig = std::min(1.0f, trig * 2.2f);
            const float coeff = (trig > env) ? attackCoeff : releaseCoeff;
            env = coeff * env + (1.0f - coeff) * trig;
            sidechainEnvBuf[static_cast<size_t>(i)] = env;
        }
        sidechainEnv = env;
    }

    /**
     * RT-safe (INNOV-005): Applies AUX 4 Spectral Unmasking sidechain ducking in-place.
     * Carves colliding sub/low-mid energy (<180 Hz) aggressively while preserving high-end presence & air.
     */
    void applySidechainDucking(juce::AudioBuffer<float>& trackBuf, int numSamples, float sendAmount) const noexcept
    {
        if (sendAmount <= 1.0e-4f || muted[3].load(std::memory_order_relaxed))
            return;

        const float retGain = returnGain[3].load(std::memory_order_relaxed);
        const float depthParam = juce::jlimit(0.0f, 1.0f, fxParam[3].load(std::memory_order_relaxed) / 100.0f);
        const float effDepth = juce::jlimit(0.0f, 0.96f, sendAmount * depthParam * std::min(1.25f, retGain));
        if (effDepth <= 1.0e-4f)
            return;

        const int n = std::min(numSamples, static_cast<int>(sidechainEnvBuf.size()));
        float* chL = (trackBuf.getNumChannels() > 0) ? trackBuf.getWritePointer(0) : nullptr;
        float* chR = (trackBuf.getNumChannels() > 1) ? trackBuf.getWritePointer(1) : nullptr;
        if (chL == nullptr)
            return;

        // Zero-alloc 1-pole crossover at ~180 Hz: duck colliding lows fully, preserve upper air
        const float lpAlpha = static_cast<float>(1.0 - std::exp(-6.283185307179586 * 180.0 / std::max(8000.0, sampleRate)));
        float lpL = 0.0f;
        float lpR = 0.0f;

        for (int i = 0; i < n; ++i)
        {
            const float env = sidechainEnvBuf[static_cast<size_t>(i)];
            const float lowDuck = std::max(0.04f, 1.0f - effDepth * env);
            const float highDuck = std::max(0.45f, 1.0f - effDepth * 0.35f * env);

            lpL += lpAlpha * (chL[i] - lpL);
            const float hiL = chL[i] - lpL;
            chL[i] = lpL * lowDuck + hiL * highDuck;

            if (chR != nullptr)
            {
                lpR += lpAlpha * (chR[i] - lpR);
                const float hiR = chR[i] - lpR;
                chR[i] = lpR * lowDuck + hiR * highDuck;
            }
        }
    }

    /**
     * RT-safe: Processes AUX 1 (Crush), AUX 2 (Reverb), AUX 3 (Ping-Pong 1/8D Delay)
     * and sums wet returns into masterBuf. Zero allocations, zero locks.
     */
    void processAndSumToMaster(juce::AudioBuffer<float>& masterBuf, int numSamples, double bpm) noexcept
    {
        if (numSamples <= 0 || masterBuf.getNumChannels() < 2)
            return;
        const int n = std::min(numSamples, auxBuffers[0].getNumSamples());

        const bool anyAuxSolo = solo[0].load(std::memory_order_relaxed)
                             || solo[1].load(std::memory_order_relaxed)
                             || solo[2].load(std::memory_order_relaxed);

        auto isAuxActive = [&](int idx) noexcept -> bool {
            if (muted[static_cast<size_t>(idx)].load(std::memory_order_relaxed))
                return false;
            if (anyAuxSolo && !solo[static_cast<size_t>(idx)].load(std::memory_order_relaxed))
                return false;
            return returnGain[static_cast<size_t>(idx)].load(std::memory_order_relaxed) > 1.0e-5f;
        };

        // 1. AUX 1: Parallel Drum Crush / GDAW-004 4x Oversampled Mackie Console Overdrive + Warmth LPF
        {
            auto& buf = auxBuffers[0];
            float* l = buf.getWritePointer(0);
            float* r = buf.getWritePointer(1);
            // PERF-P11-003: Idle-bus silence fast-path skips 4x oversampling when AUX 1 input is strictly silent
            float maxIn = std::max(std::abs(crushLpL), std::abs(crushLpR));
            for (int i = 0; i < n && maxIn <= 1.0e-7f; i += 4)
                maxIn = std::max(maxIn, std::max(std::abs(l[i]), std::abs(r[i])));

            if (maxIn > 1.0e-7f)
            {
                const float driveNorm = juce::jlimit(0.0f, 1.0f, fxParam[0].load(std::memory_order_relaxed) / 100.0f);
                mackieConsoleStage.setDrive(driveNorm);
                constexpr float lpAlpha = 0.48f; // Subtle console warmth roll-off

                for (int i = 0; i < n; ++i)
                {
                    float sL = l[i];
                    float sR = r[i];
                    mackieConsoleStage.processStereo(sL, sR);
                    crushLpL = crushLpL + lpAlpha * (sL - crushLpL);
                    crushLpR = crushLpR + lpAlpha * (sR - crushLpR);
                    l[i] = crushLpL;
                    r[i] = crushLpR;
                }
                if (isAuxActive(0))
                {
                    const float g = returnGain[0].load(std::memory_order_relaxed);
                    masterBuf.addFrom(0, 0, buf, 0, 0, n, g);
                    masterBuf.addFrom(1, 0, buf, 1, 0, n, g);
                }
            }
        }

        // 2. AUX 2: Lush Stereo Reverb
        {
            auto& buf = auxBuffers[1];
            const float decayParam = fxParam[1].load(std::memory_order_relaxed);
            if (std::abs(decayParam - lastReverbDecay) > 0.05f)
            {
                updateReverbParams(decayParam);
                lastReverbDecay = decayParam;
            }
            juce::dsp::AudioBlock<float> block(buf.getArrayOfWritePointers(), 2, static_cast<size_t>(n));
            juce::dsp::ProcessContextReplacing<float> ctx(block);
            reverb.process(ctx);

            if (isAuxActive(1))
            {
                const float g = returnGain[1].load(std::memory_order_relaxed);
                masterBuf.addFrom(0, 0, buf, 0, 0, n, g);
                masterBuf.addFrom(1, 0, buf, 1, 0, n, g);
            }
        }

        // 3. AUX 3: Tempo-Synced 1/8D Ping-Pong Stereo Delay
        {
            auto& buf = auxBuffers[2];
            float* l = buf.getWritePointer(0);
            float* r = buf.getWritePointer(1);
            const double safeBpm = juce::jlimit(40.0, 300.0, bpm);
            // Dotted 1/8th note = 0.75 beats
            const double delaySec = 0.75 * (60.0 / safeBpm);
            const int delaySamples = juce::jlimit(64, kMaxDelaySamples - 2,
                                                  static_cast<int>(std::round(delaySec * sampleRate)));
            const float feedback = juce::jlimit(0.0f, 0.88f, fxParam[2].load(std::memory_order_relaxed) / 100.0f);
            constexpr float dampAlpha = 0.35f;

            const int cap = static_cast<int>(delayLineL.size());
            if (cap > 0)
            {
                for (int i = 0; i < n; ++i)
                {
                    int readPos = delayWritePos - delaySamples;
                    if (readPos < 0) readPos += cap;

                    const float tapL = delayLineL[static_cast<size_t>(readPos)];
                    const float tapR = delayLineR[static_cast<size_t>(readPos)];

                    // High-cut feedback damping
                    delayLpL += dampAlpha * (tapL - delayLpL);
                    delayLpR += dampAlpha * (tapR - delayLpR);

                    // Ping-Pong cross-feedback: Left feeds Right, Right feeds Left
                    const float inMono = 0.5f * (l[i] + r[i]);
                    delayLineL[static_cast<size_t>(delayWritePos)] = inMono + delayLpR * feedback;
                    delayLineR[static_cast<size_t>(delayWritePos)] = delayLpL * feedback;

                    if (++delayWritePos >= cap)
                        delayWritePos = 0;

                    l[i] = tapL;
                    r[i] = tapR;
                }
            }

            if (isAuxActive(2))
            {
                const float g = returnGain[2].load(std::memory_order_relaxed);
                masterBuf.addFrom(0, 0, buf, 0, 0, n, g);
                masterBuf.addFrom(1, 0, buf, 1, 0, n, g);
            }
        }
    }

private:
    void updateReverbParams(float decaySec) noexcept
    {
        juce::dsp::Reverb::Parameters rp;
        const float norm = juce::jlimit(0.0f, 1.0f, (decaySec - 0.5f) / 7.5f);
        rp.roomSize = 0.35f + norm * 0.60f;
        rp.damping = 0.45f - norm * 0.20f;
        rp.wetLevel = 0.85f;
        rp.dryLevel = 0.0f; // Pure 100% wet aux return
        rp.width = 1.0f;
        rp.freezeMode = 0.0f;
        reverb.setParameters(rp);
    }

    double sampleRate{44100.0};
    std::array<juce::AudioBuffer<float>, 3> auxBuffers;
    std::vector<float> sidechainEnvBuf;
    std::vector<float> delayLineL;
    std::vector<float> delayLineR;
    int delayWritePos{0};

    float crushLpL{0.0f}, crushLpR{0.0f};
    float delayLpL{0.0f}, delayLpR{0.0f};
    float sidechainEnv{0.0f};
    float lastReverbDecay{-1.0f};
    juce::dsp::Reverb reverb;
    MackieConsoleOverdriveStage mackieConsoleStage;

    std::array<std::atomic<float>, kNumAuxBuses> returnGain{};
    std::array<std::atomic<bool>, kNumAuxBuses> muted{};
    std::array<std::atomic<bool>, kNumAuxBuses> solo{};
    std::array<std::atomic<float>, kNumAuxBuses> fxParam{};
};

} // namespace DSGNRG::DSP
