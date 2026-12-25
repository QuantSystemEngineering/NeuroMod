#pragma once

#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <tracktion_engine/tracktion_engine.h>
#include "../RuntimeDiagnosticsLogger.h"
#include "../../DSP/ModulationMatrix.h"
#include "../../DSP/ChaoticAttractorBank.h"

namespace NeuroModV3::Core
{

namespace te = tracktion;

/**
 * Lock-free 64-slot SPSC ring buffer for Hardware MIDI Learn (CC + Note-On).
 * Audio/MIDI thread pushes; Message thread drains to WebView2 without ever blocking.
 */
struct MidiLearnEvent
{
    uint8_t isCC{1};
    uint8_t channel{1};
    uint8_t number{0}; // CC number or MIDI note
    uint8_t value{0};  // 0..127
};

class MidiLearnRingBuffer
{
public:
    static constexpr int kCapacity = 64;

    bool push(bool isCC, int channel, int number, int value) noexcept
    {
        int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
        fifo.prepareToWrite(1, start1, size1, start2, size2);
        if (size1 <= 0)
            return false;
        auto& e = buffer[static_cast<size_t>(start1)];
        e.isCC = isCC ? 1 : 0;
        e.channel = static_cast<uint8_t>(std::clamp(channel, 1, 16));
        e.number = static_cast<uint8_t>(std::clamp(number, 0, 127));
        e.value = static_cast<uint8_t>(std::clamp(value, 0, 127));
        fifo.finishedWrite(1);
        return true;
    }

    bool pop(MidiLearnEvent& out) noexcept
    {
        int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
        fifo.prepareToRead(1, start1, size1, start2, size2);
        if (size1 <= 0)
            return false;
        out = buffer[static_cast<size_t>(start1)];
        fifo.finishedRead(1);
        return true;
    }

private:
    juce::AbstractFifo fifo{ kCapacity };
    std::array<MidiLearnEvent, kCapacity> buffer{};
};

/**
 * Zero-UI Living Modulation, Chaotic Attractor, Telemetry & Hardware MIDI Learn host for NeuroMod v3.
 * Strictly free of <juce_gui_basics/juce_gui_basics.h>.
 */
class NeuroModV3ModulationHost
{
public:
    static NeuroModV3ModulationHost& getInstance() noexcept
    {
        static NeuroModV3ModulationHost instance;
        return instance;
    }

    void prepare(double sr, int blockSize) noexcept
    {
        const double safeSr = (sr > 8000.0) ? sr : 44100.0;
        sampleRate.store(safeSr, std::memory_order_relaxed);
        modMatrix.prepare(safeSr, std::max(64, blockSize));
        chaosBank.prepare(safeSr);
    }

    // Lock-free Master Bus Resampling (Records live MIDI/Synth playback straight to an Audio Track WAV)
    bool beginResampleCapture(const juce::File& destWavFile, int targetAudioTrackIdx, double startBeat, int takeNum = 1)
    {
        stopResampleCapture();
        const double sr = sampleRate.load(std::memory_order_relaxed);
        destWavFile.getParentDirectory().createDirectory();
        if (destWavFile.existsAsFile())
            destWavFile.deleteFile();

        auto stream = std::unique_ptr<juce::FileOutputStream>(destWavFile.createOutputStream());
        if (!stream || !stream->openedOk())
            return false;

        juce::WavAudioFormat wavFmt;
        auto* rawWriter = wavFmt.createWriterFor(stream.get(), sr > 8000.0 ? sr : 44100.0, 2, 24, {}, 0);
        if (rawWriter == nullptr)
            return false;
        stream.release(); // writer takes ownership

        {
            const std::lock_guard<std::mutex> lock(resampleWriterMutex);
            resampleWriter.reset(rawWriter);
            resampleFile = destWavFile;
            resampleTargetAudioTrack = std::max(0, targetAudioTrackIdx);
            resampleStartBeat = std::max(0.0, startBeat);
            resampleFramesWritten = 0;
            resampleTakeNumber = std::max(1, takeNum);
            liveRecPeaks.clear();
            liveRecPeaks.reserve(1024);
            liveBinAccumPeak = 0.0f;
            liveBinAccumSamples = 0;
            liveBinSizeSamples = std::max(256, static_cast<int>((sr > 8000.0 ? sr : 44100.0) * 0.025)); // ~25ms/bin
            liveInputPeakDb = -96.0f;
            liveClipped = false;
        }
        captureFifo.reset();
        resampleActive.store(true, std::memory_order_release);
        return true;
    }

    void drainResampleCaptureToDisk()
    {
        const int avail = captureFifo.getNumReady();
        if (avail <= 0)
            return;

        const std::lock_guard<std::mutex> lock(resampleWriterMutex);
        if (!resampleWriter)
        {
            captureFifo.reset();
            return;
        }

        int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
        captureFifo.prepareToRead(avail, start1, size1, start2, size2);
        auto writeSlice = [&](int start, int count) {
            if (count <= 0) return;
            const float* pL = captureRingL.data() + start;
            const float* pR = captureRingR.data() + start;
            const float* chans[2] = { pL, pR };
            resampleWriter->writeFromFloatArrays(chans, 2, count);
            resampleFramesWritten += count;

            float blockMax = 0.0f;
            for (int i = 0; i < count; ++i)
            {
                const float pk = std::max(std::abs(pL[i]), std::abs(pR[i]));
                blockMax = std::max(blockMax, pk);
                liveBinAccumPeak = std::max(liveBinAccumPeak, pk);
                if (++liveBinAccumSamples >= liveBinSizeSamples)
                {
                    if (liveRecPeaks.size() < 2400)
                        liveRecPeaks.push_back(std::clamp(liveBinAccumPeak, 0.0f, 1.0f));
                    liveBinAccumPeak = 0.0f;
                    liveBinAccumSamples = 0;
                }
            }
            liveInputPeakDb = (blockMax > 1.0e-5f) ? (20.0f * std::log10(blockMax)) : -96.0f;
            if (blockMax >= 0.99f)
                liveClipped = true;
        };
        writeSlice(start1, size1);
        writeSlice(start2, size2);
        captureFifo.finishedRead(size1 + size2);
    }

    struct ResampleResult
    {
        bool valid{false};
        juce::File file;
        int targetAudioTrack{0};
        double startBeat{0.0};
        int64_t framesWritten{0};
        int takeNumber{1};
    };

    ResampleResult stopResampleCapture()
    {
        ResampleResult res;
        const bool wasActive = resampleActive.exchange(false, std::memory_order_acq_rel);
        if (!wasActive)
            return res;

        drainResampleCaptureToDisk();
        const std::lock_guard<std::mutex> lock(resampleWriterMutex);
        if (resampleWriter)
        {
            resampleWriter->flush();
            resampleWriter.reset();
        }
        res.file = resampleFile;
        res.targetAudioTrack = resampleTargetAudioTrack;
        res.startBeat = resampleStartBeat;
        res.framesWritten = resampleFramesWritten;
        res.takeNumber = resampleTakeNumber;
        res.valid = (resampleFramesWritten > 512 && resampleFile.existsAsFile());
        return res;
    }

    bool isResampleCapturing() const noexcept { return resampleActive.load(std::memory_order_acquire); }
    void setLoopRecordMode(const juce::String& mode)
    {
        const std::lock_guard<std::mutex> lock(resampleWriterMutex);
        if (mode == "overdub" || mode == "replace" || mode == "takes")
            loopRecordMode = mode;
    }
    juce::String getLoopRecordMode()
    {
        const std::lock_guard<std::mutex> lock(resampleWriterMutex);
        return loopRecordMode;
    }
    void setRecordSourceMode(const juce::String& src)
    {
        const std::lock_guard<std::mutex> lock(resampleWriterMutex);
        if (src == "auto" || src == "resample" || src == "hardware")
            recordSourceMode = src;
    }
    juce::String getRecordSourceMode()
    {
        const std::lock_guard<std::mutex> lock(resampleWriterMutex);
        return recordSourceMode;
    }

    juce::var getLiveRecordingStateJson(double currentBeat)
    {
        const bool active = isResampleCapturing();
        auto* o = new juce::DynamicObject();
        o->setProperty("active", active);
        if (!active)
            return juce::var(o);

        const std::lock_guard<std::mutex> lock(resampleWriterMutex);
        const double durBeats = std::max(0.05, currentBeat - resampleStartBeat);
        o->setProperty("trackIndex", resampleTargetAudioTrack);
        o->setProperty("startBeat", resampleStartBeat);
        o->setProperty("currentBeat", currentBeat);
        o->setProperty("durationBeats", durBeats);
        o->setProperty("takeNumber", resampleTakeNumber);
        o->setProperty("loopMode", loopRecordMode);
        o->setProperty("sourceMode", recordSourceMode);
        o->setProperty("inputPeakDb", liveInputPeakDb);
        o->setProperty("clipped", liveClipped);

        // Downsample liveRecPeaks to at most 256 bins for ultra-fast JSON push
        juce::Array<juce::var> peaksArr;
        const size_t n = liveRecPeaks.size();
        if (n <= 256)
        {
            for (float v : liveRecPeaks) peaksArr.add(v);
        }
        else
        {
            const double step = static_cast<double>(n) / 256.0;
            for (int b = 0; b < 256; ++b)
            {
                const size_t sIdx = static_cast<size_t>(b * step);
                const size_t eIdx = std::min(n, static_cast<size_t>((b + 1) * step));
                float pk = 0.0f;
                for (size_t k = sIdx; k < eIdx; ++k) pk = std::max(pk, liveRecPeaks[k]);
                peaksArr.add(pk);
            }
        }
        o->setProperty("peaks", peaksArr);
        return juce::var(o);
    }

    DSGNRG::DSP::ModulationMatrix& getModMatrix() noexcept { return modMatrix; }
    DSGNRG::DSP::ChaoticAttractorBank& getChaosBank() noexcept { return chaosBank; }
    MidiLearnRingBuffer& getMidiLearnBuffer() noexcept { return midiLearnBuffer; }

    /**
     * Called once per audio block from NeuroModTelemetryTapPlugin (zero-alloc, zero-lock).
     */
    void processAudioBlock(const juce::AudioBuffer<float>& buffer, int startSample, int numSamples, double sr) noexcept
    {
        if (numSamples <= 0)
            return;

        chaosBank.processBlock(numSamples, sr);

        // Feed chaos attractors into ModulationMatrix Sources 20..22
        modMatrix.setSourceValue(DSGNRG::DSP::ModSource::ChaosLorenz, chaosBank.getLorenzValue());
        modMatrix.setSourceValue(DSGNRG::DSP::ModSource::ChaosRossler, chaosBank.getRosslerValue());
        modMatrix.setSourceValue(DSGNRG::DSP::ModSource::ChaosHenon, chaosBank.getHenonValue());
        modMatrix.processSubBlock(static_cast<size_t>(numSamples));

        // Compute Master Peak / RMS / LUFS approximation
        const int numCh = buffer.getNumChannels();
        if (numCh <= 0)
            return;

        float peakL = 0.0f, peakR = 0.0f;
        double sumSqL = 0.0, sumSqR = 0.0;
        const float* chL = buffer.getReadPointer(0) + startSample;
        const float* chR = (numCh > 1) ? (buffer.getReadPointer(1) + startSample) : chL;

        // Zero-alloc lock-free Master Resampling capture (copies stereo master bus to SPSC ring)
        if (resampleActive.load(std::memory_order_acquire))
        {
            int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
            captureFifo.prepareToWrite(numSamples, start1, size1, start2, size2);
            if (size1 > 0)
            {
                std::memcpy(captureRingL.data() + start1, chL, static_cast<size_t>(size1) * sizeof(float));
                std::memcpy(captureRingR.data() + start1, chR, static_cast<size_t>(size1) * sizeof(float));
            }
            if (size2 > 0)
            {
                std::memcpy(captureRingL.data() + start2, chL + size1, static_cast<size_t>(size2) * sizeof(float));
                std::memcpy(captureRingR.data() + start2, chR + size1, static_cast<size_t>(size2) * sizeof(float));
            }
            captureFifo.finishedWrite(size1 + size2);
        }

        for (int i = 0; i < numSamples; ++i)
        {
            const float l = std::isfinite(chL[i]) ? chL[i] : 0.0f;
            const float r = std::isfinite(chR[i]) ? chR[i] : 0.0f;
            peakL = std::max(peakL, std::abs(l));
            peakR = std::max(peakR, std::abs(r));
            sumSqL += static_cast<double>(l) * static_cast<double>(l);
            sumSqR += static_cast<double>(r) * static_cast<double>(r);
        }

        const float rmsL = static_cast<float>(std::sqrt(sumSqL / static_cast<double>(numSamples)));
        const float rmsR = static_cast<float>(std::sqrt(sumSqR / static_cast<double>(numSamples)));
        const float maxPeak = std::max(peakL, peakR);
        const float meanSq = static_cast<float>(0.5 * (sumSqL + sumSqR) / static_cast<double>(numSamples));

        // Exponentially smoothed momentary LUFS (-0.691 + 10*log10(meanSq))
        const float prevMeanSq = smoothedMeanSq.load(std::memory_order_relaxed);
        const float alpha = 0.12f;
        const float nextMeanSq = prevMeanSq + alpha * (meanSq - prevMeanSq);
        smoothedMeanSq.store(nextMeanSq, std::memory_order_relaxed);

        const float lufs = (nextMeanSq > 1.0e-10f)
            ? (-0.691f + 10.0f * std::log10(nextMeanSq))
            : -70.0f;
        const float truePeakDb = (maxPeak > 1.0e-6f)
            ? (20.0f * std::log10(maxPeak))
            : -96.0f;

        masterPeakL.store(peakL, std::memory_order_relaxed);
        masterPeakR.store(peakR, std::memory_order_relaxed);
        masterRmsL.store(rmsL, std::memory_order_relaxed);
        masterRmsR.store(rmsR, std::memory_order_relaxed);
        momentaryLufs.store(lufs, std::memory_order_relaxed);
        truePeakDbtp.store(truePeakDb, std::memory_order_relaxed);
    }

    // Message-thread JSON builders
    juce::var getChaosStateJson() const
    {
        auto* obj = new juce::DynamicObject();
        obj->setProperty("rateHz", chaosBank.getRateHz());
        obj->setProperty("chaosAmount", chaosBank.getChaosAmount());
        obj->setProperty("frozen", chaosBank.isFrozen());
        obj->setProperty("seed", static_cast<juce::int64>(chaosBank.getSeed()));
        obj->setProperty("lorenz", chaosBank.getLorenzValue());
        obj->setProperty("lorenzY", chaosBank.getLorenzYValue());
        obj->setProperty("rossler", chaosBank.getRosslerValue());
        obj->setProperty("henon", chaosBank.getHenonValue());
        obj->setProperty("audioSub", std::clamp(masterRmsL.load(std::memory_order_relaxed), -1.0f, 1.0f));
        obj->setProperty("audioReese", std::clamp(masterRmsR.load(std::memory_order_relaxed), -1.0f, 1.0f));
        return juce::var(obj);
    }

    juce::var getModMatrixStateJson() const
    {
        juce::Array<juce::var> slotsArr;
        for (size_t i = 0; i < DSGNRG::DSP::ModulationMatrix::kMaxSlots; ++i)
        {
            const auto slot = modMatrix.getSlot(i);
            if (slot.source == DSGNRG::DSP::ModSource::None || slot.destination == DSGNRG::DSP::ModDestination::None)
                continue;
            auto* sObj = new juce::DynamicObject();
            sObj->setProperty("index", static_cast<int>(i));
            sObj->setProperty("source", static_cast<int>(slot.source));
            sObj->setProperty("destination", static_cast<int>(slot.destination));
            sObj->setProperty("amount", slot.amount);
            sObj->setProperty("enabled", slot.enabled != 0);
            slotsArr.add(juce::var(sObj));
        }
        auto* root = new juce::DynamicObject();
        root->setProperty("slots", slotsArr);
        root->setProperty("chaos", getChaosStateJson());
        return juce::var(root);
    }

    juce::var getTelemetryJson() const
    {
        auto* obj = new juce::DynamicObject();
        obj->setProperty("peakL", masterPeakL.load(std::memory_order_relaxed));
        obj->setProperty("peakR", masterPeakR.load(std::memory_order_relaxed));
        obj->setProperty("rmsL", masterRmsL.load(std::memory_order_relaxed));
        obj->setProperty("rmsR", masterRmsR.load(std::memory_order_relaxed));
        obj->setProperty("lufs", momentaryLufs.load(std::memory_order_relaxed));
        obj->setProperty("truePeakDb", truePeakDbtp.load(std::memory_order_relaxed));
        obj->setProperty("sampleRate", sampleRate.load(std::memory_order_relaxed));
        obj->setProperty("xrunCount", static_cast<juce::int64>(xrunCount.load(std::memory_order_relaxed)));
        obj->setProperty("maxCallbackMs", maxCallbackMs.load(std::memory_order_relaxed));
        obj->setProperty("budgetMs", lastBudgetMs.load(std::memory_order_relaxed));
        obj->setProperty("chaos", getChaosStateJson());
        return juce::var(obj);
    }

    void recordCallbackTiming(float execMs, float budgetMs, bool missedDeadline) noexcept
    {
        lastBudgetMs.store(budgetMs, std::memory_order_relaxed);
        const float prevMax = maxCallbackMs.load(std::memory_order_relaxed);
        if (execMs > prevMax)
            maxCallbackMs.store(execMs, std::memory_order_relaxed);
        if (missedDeadline)
            xrunCount.fetch_add(1, std::memory_order_relaxed);
    }

    uint64_t getXrunCount() const noexcept { return xrunCount.load(std::memory_order_relaxed); }
    float getMaxCallbackMs() const noexcept { return maxCallbackMs.load(std::memory_order_relaxed); }
    float getLastBudgetMs() const noexcept { return lastBudgetMs.load(std::memory_order_relaxed); }

private:
    NeuroModV3ModulationHost() = default;

    DSGNRG::DSP::ModulationMatrix modMatrix;
    DSGNRG::DSP::ChaoticAttractorBank chaosBank;
    MidiLearnRingBuffer midiLearnBuffer;

    std::atomic<double> sampleRate{44100.0};
    std::atomic<float> smoothedMeanSq{0.0f};
    std::atomic<float> masterPeakL{0.0f};
    std::atomic<float> masterPeakR{0.0f};
    std::atomic<float> masterRmsL{0.0f};
    std::atomic<float> masterRmsR{0.0f};
    std::atomic<float> momentaryLufs{-70.0f};
    std::atomic<float> truePeakDbtp{-96.0f};
    std::atomic<uint64_t> xrunCount{0};
    std::atomic<float> maxCallbackMs{0.0f};
    std::atomic<float> lastBudgetMs{11.6f};

    static constexpr int kCaptureRingCapacity = 131072; // ~3 sec @ 44.1kHz lock-free SPSC buffer
    juce::AbstractFifo captureFifo{ kCaptureRingCapacity };
    std::array<float, kCaptureRingCapacity> captureRingL{};
    std::array<float, kCaptureRingCapacity> captureRingR{};
    std::atomic<bool> resampleActive{false};
    std::mutex resampleWriterMutex;
    std::unique_ptr<juce::AudioFormatWriter> resampleWriter;
    juce::File resampleFile;
    int resampleTargetAudioTrack{0};
    double resampleStartBeat{0.0};
    int64_t resampleFramesWritten{0};
    int resampleTakeNumber{1};
    juce::String loopRecordMode{"takes"};
    juce::String recordSourceMode{"auto"};
    std::vector<float> liveRecPeaks;
    float liveBinAccumPeak{0.0f};
    int liveBinAccumSamples{0};
    int liveBinSizeSamples{1102};
    float liveInputPeakDb{-96.0f};
    bool liveClipped{false};
};

/**
 * Lightweight zero-alloc Master-bus Tracktion Plugin that drives NeuroModV3ModulationHost
 * once per audio block (Chaotic Attractor Bank + ModulationMatrix + Master LUFS/dBTP Telemetry).
 */
class NeuroModTelemetryTapPlugin : public te::Plugin
{
public:
    explicit NeuroModTelemetryTapPlugin(te::PluginCreationInfo info) : te::Plugin(info) {}
    ~NeuroModTelemetryTapPlugin() override { notifyListenersOfDeletion(); }

    static const char* getPluginName() { return "NeuroMod Telemetry & Chaos Tap"; }
    static const char* xmlTypeName;

    juce::String getName() const override { return getPluginName(); }
    juce::String getSelectableDescription() override { return getName(); }
    juce::String getPluginType() override { return xmlTypeName; }
    BusLayout getBusses() const override { return BusLayout::singlePassThrough(); }
    bool isSynth() override { return false; }
    bool takesMidiInput() override { return true; }
    bool takesAudioInput() override { return true; }
    bool producesAudioWhenNoAudioInput() override { return false; }
    int getNumOutputChannelsGivenInputs(int numInputs) override { return std::max(2, numInputs); }

    void initialise(const te::PluginInitialisationInfo& info) override
    {
        currentSr = info.sampleRate > 8000.0 ? info.sampleRate : 44100.0;
        NeuroModV3ModulationHost::getInstance().prepare(currentSr, info.blockSizeSamples);
    }

    void deinitialise() override {}
    void reset() override {}

    void applyToBuffer(const te::PluginRenderContext& fc) override
    {
        const int64_t startTicks = juce::Time::getHighResolutionTicks();
        auto& host = NeuroModV3ModulationHost::getInstance();

        // Capture any incoming MIDI CC / Note-On for Hardware MIDI Learn
        if (fc.bufferForMidiMessages != nullptr)
        {
            for (const auto& m : *fc.bufferForMidiMessages)
            {
                if (m.isController())
                    host.getMidiLearnBuffer().push(true, m.getChannel(), m.getControllerNumber(), m.getControllerValue());
                else if (m.isNoteOn())
                    host.getMidiLearnBuffer().push(false, m.getChannel(), m.getNoteNumber(), m.getVelocity());
            }
        }

        if (fc.destBuffer != nullptr)
            host.processAudioBlock(*fc.destBuffer, fc.bufferStartSample, fc.bufferNumSamples, currentSr);

        // Lock-free RT callback deadline watchdog (zero-alloc)
        if (fc.bufferNumSamples > 0 && currentSr > 8000.0)
        {
            const int64_t endTicks = juce::Time::getHighResolutionTicks();
            const float execMs = static_cast<float>(juce::Time::highResolutionTicksToSeconds(endTicks - startTicks) * 1000.0);
            const float budgetMs = static_cast<float>((static_cast<double>(fc.bufferNumSamples) / currentSr) * 1000.0);
            const bool spike = (execMs > budgetMs * 0.85f);
            host.recordCallbackTiming(execMs, budgetMs, spike);
            if (spike)
            {
                NeuroModV3::RuntimeDiagnosticsLogger::getInstance().pushRtEvent(
                    NeuroModV3::RtEventType::AudioUnderrun,
                    0,
                    static_cast<int16_t>(fc.bufferNumSamples),
                    static_cast<int16_t>(std::round(budgetMs * 10.0f)),
                    execMs);
            }
        }
    }

private:
    double currentSr{44100.0};
};

inline const char* NeuroModTelemetryTapPlugin::xmlTypeName = "neuromod_telemetry_tap";

inline void registerModulationTelemetryPlugin(te::Engine& engine)
{
    engine.getPluginManager().createBuiltInType<NeuroModTelemetryTapPlugin>();
}

} // namespace NeuroModV3::Core
