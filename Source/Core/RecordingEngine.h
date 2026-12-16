#pragma once

#include <JuceHeader.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <memory>
#include <vector>

namespace DSGNRG::Engine
{

struct RecordedMidiEvent
{
    int64_t samplePosition{0};
    uint8_t status{0};
    uint8_t data1{0};
    uint8_t data2{0};
};

/**
 * Phase 5.4: Lock-Free Recording & Metronome Engine.
 * - Captures live MIDI input into a lock-free SPSC ring buffer (zero audio-thread allocations).
 * - Captures live stereo Audio input into a lock-free SPSC ring buffer for commit into AudioTrackEngine.
 * - Synthesizes a sample-accurate Metronome / Click track (1200 Hz downbeat, 800 Hz beat) with count-in.
 */
class RecordingEngine
{
public:
    static constexpr int kMidiRingCapacity = 4096;
    static constexpr int kAudioRingCapacity = 131072; // ~3 seconds at 44.1kHz before drain

    RecordingEngine()
        : midiFifo(kMidiRingCapacity),
          audioFifo(kAudioRingCapacity)
    {
        midiRing.resize(kMidiRingCapacity);
        audioRingL.assign(kAudioRingCapacity, 0.0f);
        audioRingR.assign(kAudioRingCapacity, 0.0f);
    }

    void setRecordArmed(bool armed) noexcept { recordArmed.store(armed, std::memory_order_release); }
    bool isRecordArmed() const noexcept { return recordArmed.load(std::memory_order_acquire); }

    void setMetronomeEnabled(bool enabled) noexcept { metronomeEnabled.store(enabled, std::memory_order_release); }
    bool isMetronomeEnabled() const noexcept { return metronomeEnabled.load(std::memory_order_acquire); }

    void setCountInBars(int bars) noexcept { countInBars.store(juce::jlimit(0, 4, bars), std::memory_order_release); }
    int getCountInBars() const noexcept { return countInBars.load(std::memory_order_acquire); }

    bool isRecording() const noexcept { return recordingActive.load(std::memory_order_acquire); }
    int64_t getRecordStartSample() const noexcept { return recordStartSample.load(std::memory_order_acquire); }

    void startRecording(int64_t currentPlayheadSample) noexcept
    {
        midiFifo.reset();
        audioFifo.reset();
        recordStartSample.store(std::max<int64_t>(0, currentPlayheadSample), std::memory_order_release);
        recordedAudioSamples.store(0, std::memory_order_release);
        recordedMidiCount.store(0, std::memory_order_release);
        recordingActive.store(true, std::memory_order_release);
    }

    void stopRecording() noexcept
    {
        recordingActive.store(false, std::memory_order_release);
    }

    /**
     * Real-Time Audio Thread (Zero Locks, Zero Allocations):
     * Captures incoming MIDI note/CC events while recording is active.
     */
    void captureMidiOnAudioThread(int64_t blockStartSample, const juce::MidiBuffer& midiMessages) noexcept
    {
        if (!recordingActive.load(std::memory_order_acquire))
            return;

        for (const auto meta : midiMessages)
        {
            const auto msg = meta.getMessage();
            const int rawSize = msg.getRawDataSize();
            if (rawSize < 2 || rawSize > 3)
                continue;

            int s1 = 0, n1 = 0, s2 = 0, n2 = 0;
            midiFifo.prepareToWrite(1, s1, n1, s2, n2);
            if (n1 == 1)
            {
                const auto* raw = msg.getRawData();
                midiRing[static_cast<size_t>(s1)] = {
                    blockStartSample + meta.samplePosition,
                    raw[0],
                    raw[1],
                    (rawSize == 3) ? raw[2] : static_cast<uint8_t>(0)
                };
                midiFifo.finishedWrite(1);
                recordedMidiCount.fetch_add(1, std::memory_order_relaxed);
            }
        }
    }

    /**
     * Real-Time Audio Thread (Zero Locks, Zero Allocations):
     * Captures incoming audio samples into the lock-free stereo ring buffer.
     */
    void captureAudioOnAudioThread(const juce::AudioBuffer<float>& inputBuffer, int numSamples) noexcept
    {
        if (!recordingActive.load(std::memory_order_acquire) || numSamples <= 0 || inputBuffer.getNumChannels() <= 0)
            return;

        int s1 = 0, n1 = 0, s2 = 0, n2 = 0;
        audioFifo.prepareToWrite(numSamples, s1, n1, s2, n2);
        const int totalWritable = n1 + n2;
        if (totalWritable <= 0)
            return;

        const float* inL = inputBuffer.getReadPointer(0);
        const float* inR = (inputBuffer.getNumChannels() > 1) ? inputBuffer.getReadPointer(1) : inL;

        if (n1 > 0)
        {
            std::copy_n(inL, n1, audioRingL.data() + s1);
            std::copy_n(inR, n1, audioRingR.data() + s1);
        }
        if (n2 > 0)
        {
            std::copy_n(inL + n1, n2, audioRingL.data() + s2);
            std::copy_n(inR + n1, n2, audioRingR.data() + s2);
        }

        audioFifo.finishedWrite(totalWritable);
        recordedAudioSamples.fetch_add(totalWritable, std::memory_order_relaxed);
    }

    /**
     * Message Thread: Drains all captured MIDI events since recording started.
     */
    std::vector<RecordedMidiEvent> drainRecordedMidi()
    {
        std::vector<RecordedMidiEvent> out;
        const int ready = midiFifo.getNumReady();
        if (ready <= 0)
            return out;

        out.reserve(static_cast<size_t>(ready));
        int s1 = 0, n1 = 0, s2 = 0, n2 = 0;
        midiFifo.prepareToRead(ready, s1, n1, s2, n2);
        for (int i = 0; i < n1; ++i)
            out.push_back(midiRing[static_cast<size_t>(s1 + i)]);
        for (int i = 0; i < n2; ++i)
            out.push_back(midiRing[static_cast<size_t>(s2 + i)]);
        midiFifo.finishedRead(n1 + n2);
        return out;
    }

    /**
     * Message Thread: Drains captured stereo audio into a newly allocated juce::AudioBuffer<float>.
     */
    std::shared_ptr<juce::AudioBuffer<float>> drainRecordedAudio()
    {
        const int ready = audioFifo.getNumReady();
        if (ready <= 0)
            return nullptr;

        auto buf = std::make_shared<juce::AudioBuffer<float>>(2, ready);
        int s1 = 0, n1 = 0, s2 = 0, n2 = 0;
        audioFifo.prepareToRead(ready, s1, n1, s2, n2);
        if (n1 > 0)
        {
            std::copy_n(audioRingL.data() + s1, n1, buf->getWritePointer(0));
            std::copy_n(audioRingR.data() + s1, n1, buf->getWritePointer(1));
        }
        if (n2 > 0)
        {
            std::copy_n(audioRingL.data() + s2, n2, buf->getWritePointer(0) + n1);
            std::copy_n(audioRingR.data() + s2, n2, buf->getWritePointer(1) + n1);
        }
        audioFifo.finishedRead(n1 + n2);
        return buf;
    }

    /**
     * Real-Time Audio Thread (Zero Locks, Zero Allocations):
     * Renders a crisp sample-accurate metronome click on beat boundaries when enabled.
     */
    void renderMetronomeOnAudioThread(int64_t playheadSample,
                                      double sampleRate,
                                      double bpm,
                                      juce::AudioBuffer<float>& destBuffer) noexcept
    {
        if (!metronomeEnabled.load(std::memory_order_acquire))
            return;

        const int numSamples = destBuffer.getNumSamples();
        const int numCh = destBuffer.getNumChannels();
        if (numSamples <= 0 || numCh <= 0 || sampleRate <= 0.0 || bpm <= 0.0)
            return;

        const double samplesPerBeat = (sampleRate * 60.0) / bpm;
        if (samplesPerBeat < 1.0)
            return;

        constexpr double kClickDurationSec = 0.020; // 20ms woody click
        const int clickSamples = std::max(32, static_cast<int>(kClickDurationSec * sampleRate));
        float* dstL = destBuffer.getWritePointer(0);
        float* dstR = (numCh > 1) ? destBuffer.getWritePointer(1) : nullptr;

        for (int i = 0; i < numSamples; ++i)
        {
            const int64_t pos = playheadSample + i;
            if (pos < 0)
                continue;

            const int64_t beatIndex = static_cast<int64_t>(static_cast<double>(pos) / samplesPerBeat);
            const int64_t beatStartSample = static_cast<int64_t>(std::llround(static_cast<double>(beatIndex) * samplesPerBeat));
            const int64_t offsetInBeat = pos - beatStartSample;

            if (offsetInBeat >= 0 && offsetInBeat < clickSamples)
            {
                const bool isDownbeat = (beatIndex % 4) == 0;
                const double freq = isDownbeat ? 1200.0 : 800.0;
                const float t = static_cast<float>(offsetInBeat) / static_cast<float>(sampleRate);
                const float env = std::exp(-t * 180.0f) * (isDownbeat ? 0.35f : 0.22f);
                const float sample = std::sin(static_cast<float>(2.0 * juce::MathConstants<double>::pi * freq) * t) * env;
                dstL[i] += sample;
                if (dstR != nullptr)
                    dstR[i] += sample;
            }
        }
    }

    int64_t getRecordedAudioSamples() const noexcept { return recordedAudioSamples.load(std::memory_order_relaxed); }
    int64_t getRecordedMidiCount() const noexcept { return recordedMidiCount.load(std::memory_order_relaxed); }

private:
    std::atomic<bool> recordArmed{false};
    std::atomic<bool> metronomeEnabled{false};
    std::atomic<bool> recordingActive{false};
    std::atomic<int> countInBars{1};
    std::atomic<int64_t> recordStartSample{0};
    std::atomic<int64_t> recordedAudioSamples{0};
    std::atomic<int64_t> recordedMidiCount{0};

    juce::AbstractFifo midiFifo;
    std::vector<RecordedMidiEvent> midiRing;

    juce::AbstractFifo audioFifo;
    std::vector<float> audioRingL;
    std::vector<float> audioRingR;
};

} // namespace DSGNRG::Engine
