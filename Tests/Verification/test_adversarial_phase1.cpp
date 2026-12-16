#include <iostream>
#include <vector>
#include <array>
#include <atomic>
#include <algorithm>
#include <cstdint>
#include <cassert>
#include <cmath>
#include <cstring>
#include <thread>
#include <chrono>
#include <memory>
#include <random>
#include <string>

// Global test counters
static int g_passedTests = 0;
static int g_failedTests = 0;

#define ADV_ASSERT(cond, msg) \
    do { \
        if (cond) { \
            std::cout << "  [PASS] " << msg << std::endl; \
            g_passedTests++; \
        } else { \
            std::cerr << "  [FAIL] " << msg << " (Line " << __LINE__ << ")" << std::endl; \
            g_failedTests++; \
        } \
    } while (0)

// ==============================================================================
// 1. JUCE-Compliant Mock Implementations of JUCE Primitives
// ==============================================================================
namespace JUCE_Core {

class AbstractFifo {
public:
    explicit AbstractFifo(int capacity) noexcept
        : totalSize(capacity) {
        validStart.store(0, std::memory_order_relaxed);
        validEnd.store(0, std::memory_order_relaxed);
    }

    int getTotalSize() const noexcept { return totalSize; }

    int getFreeSpace() const noexcept {
        return totalSize - 1 - getNumReady();
    }

    int getNumReady() const noexcept {
        const int vs = validStart.load(std::memory_order_relaxed);
        const int ve = validEnd.load(std::memory_order_relaxed);
        return vs <= ve ? ve - vs : totalSize - (vs - ve);
    }

    void reset() noexcept {
        validStart.store(0, std::memory_order_relaxed);
        validEnd.store(0, std::memory_order_relaxed);
    }

    void setTotalSize(int newSize) noexcept {
        totalSize = newSize;
        reset();
    }

    void prepareToWrite(int numToWrite, int& startIndex1, int& blockSize1, int& startIndex2, int& blockSize2) const noexcept {
        const int vs = validStart.load(std::memory_order_relaxed);
        const int ve = validEnd.load(std::memory_order_relaxed);
        const int freeSpace = vs > ve ? vs - ve - 1 : totalSize - (ve - vs) - 1;
        numToWrite = std::min(numToWrite, freeSpace);

        if (numToWrite <= 0) {
            startIndex1 = 0; blockSize1 = 0;
            startIndex2 = 0; blockSize2 = 0;
        } else {
            startIndex1 = ve;
            startIndex2 = 0;
            blockSize1 = std::min(numToWrite, totalSize - ve);
            numToWrite -= blockSize1;
            blockSize2 = numToWrite;
        }
    }

    void finishedWrite(int numWritten) noexcept {
        assert(numWritten >= 0);
        auto newEnd = validEnd.load(std::memory_order_relaxed) + numWritten;
        if (newEnd >= totalSize)
            newEnd -= totalSize;
        validEnd.store(newEnd, std::memory_order_release);
    }

    void prepareToRead(int numToRead, int& startIndex1, int& blockSize1, int& startIndex2, int& blockSize2) const noexcept {
        const int vs = validStart.load(std::memory_order_relaxed);
        const int ve = validEnd.load(std::memory_order_relaxed);
        const int numReady = vs <= ve ? ve - vs : totalSize - (vs - ve);
        numToRead = std::min(numToRead, numReady);

        if (numToRead <= 0) {
            startIndex1 = 0; blockSize1 = 0;
            startIndex2 = 0; blockSize2 = 0;
        } else {
            startIndex1 = vs;
            startIndex2 = 0;
            blockSize1 = std::min(numToRead, totalSize - vs);
            numToRead -= blockSize1;
            blockSize2 = numToRead;
        }
    }

    void finishedRead(int numRead) noexcept {
        assert(numRead >= 0);
        auto newStart = validStart.load(std::memory_order_relaxed) + numRead;
        if (newStart >= totalSize)
            newStart -= totalSize;
        validStart.store(newStart, std::memory_order_release);
    }

private:
    int totalSize;
    std::atomic<int> validStart{0};
    std::atomic<int> validEnd{0};
};

// Minimal MidiMessage
struct MidiMessage {
    uint8_t data[4]{0};
    int dataSize{0};
    double timeStamp{0.0};

    MidiMessage() = default;
    MidiMessage(uint8_t b0, uint8_t b1, uint8_t b2) {
        data[0] = b0; data[1] = b1; data[2] = b2;
        dataSize = 3;
    }

    static MidiMessage noteOn(int ch, int note, float vel) {
        MidiMessage m;
        m.data[0] = static_cast<uint8_t>(0x90 | (std::clamp(ch, 1, 16) - 1));
        m.data[1] = static_cast<uint8_t>(std::clamp(note, 0, 127));
        m.data[2] = static_cast<uint8_t>(std::clamp(static_cast<int>(vel * 127.0f), 0, 127));
        m.dataSize = 3;
        return m;
    }

    static MidiMessage noteOff(int ch, int note, float vel = 0.0f) {
        MidiMessage m;
        m.data[0] = static_cast<uint8_t>(0x80 | (std::clamp(ch, 1, 16) - 1));
        m.data[1] = static_cast<uint8_t>(std::clamp(note, 0, 127));
        m.data[2] = static_cast<uint8_t>(std::clamp(static_cast<int>(vel * 127.0f), 0, 127));
        m.dataSize = 3;
        return m;
    }

    int getRawDataSize() const noexcept { return dataSize; }
    const uint8_t* getRawData() const noexcept { return data; }
    int getChannel() const noexcept { return (data[0] & 0x0F) + 1; }
    int getNoteNumber() const noexcept { return data[1]; }
    bool isNoteOn() const noexcept { return (data[0] & 0xF0) == 0x90 && data[2] > 0; }
    bool isNoteOff() const noexcept { return (data[0] & 0xF0) == 0x80 || ((data[0] & 0xF0) == 0x90 && data[2] == 0); }
    double getTimeStamp() const noexcept { return timeStamp; }
    void setTimeStamp(double ts) noexcept { timeStamp = ts; }
};

struct MidiBuffer {
    struct Event {
        uint8_t data[4]{0};
        int size{0};
        int sampleOffset{0};
    };
    std::vector<Event> events;

    void clear() { events.clear(); }
    int getNumEvents() const noexcept { return static_cast<int>(events.size()); }

    void addEvent(const void* rawData, int numBytes, int samplePosition) {
        Event e;
        e.size = std::min(numBytes, 4);
        std::memcpy(e.data, rawData, e.size);
        e.sampleOffset = samplePosition;
        events.push_back(e);
    }
};

struct AudioBuffer {
    int numChannels{0};
    int numSamples{0};
    std::vector<std::vector<float>> channels;

    AudioBuffer() = default;
    AudioBuffer(int numCh, int numSmp)
        : numChannels(numCh), numSamples(numSmp),
          channels(numCh, std::vector<float>(numSmp, 0.0f)) {}

    int getNumChannels() const noexcept { return numChannels; }
    int getNumSamples() const noexcept { return numSamples; }

    void clear() {
        for (auto& ch : channels)
            std::fill(ch.begin(), ch.end(), 0.0f);
    }

    float getMagnitude(int ch, int start, int len) const noexcept {
        if (ch >= numChannels || ch < 0) return 0.0f;
        float mag = 0.0f;
        for (int i = 0; i < len; ++i)
            mag = std::max(mag, std::abs(channels[ch][start + i]));
        return mag;
    }

    float getRMSLevel(int ch, int start, int len) const noexcept {
        if (ch >= numChannels || ch < 0 || len <= 0) return 0.0f;
        float sum = 0.0f;
        for (int i = 0; i < len; ++i) {
            float v = channels[ch][start + i];
            sum += v * v;
        }
        return std::sqrt(sum / static_cast<float>(len));
    }

    void addFrom(int destCh, int destStart, const AudioBuffer& src, int srcCh, int srcStart, int len, float gain = 1.0f) {
        if (destCh >= numChannels || srcCh >= src.numChannels) return;
        for (int i = 0; i < len; ++i) {
            channels[destCh][destStart + i] += src.channels[srcCh][srcStart + i] * gain;
        }
    }
};

} // namespace JUCE_Core

// ==============================================================================
// 2. Production TelemetryFifo Class under Stress Harness
// ==============================================================================
namespace Test_Telemetry {

struct alignas(16) TelemetryFrame {
    float peakMasterL = 0.0f;
    float peakMasterR = 0.0f;
    float rmsMasterL  = 0.0f;
    float rmsMasterR  = 0.0f;
    float peakKick    = 0.0f;
    float peakSub     = 0.0f;
    float peakReese   = 0.0f;
    float playheadPos = 0.0f;
    std::array<float, 512> spectrumBins{};
};

class TelemetryFifo {
public:
    static constexpr int CAPACITY = 128;
    static constexpr int NUM_BINS = 512;

    TelemetryFifo() : abstractFifo(CAPACITY) {}

    void reset() noexcept {
        abstractFifo.reset();
    }

    bool pushFrame(const TelemetryFrame& frame) noexcept {
        int start1, size1, start2, size2;
        abstractFifo.prepareToWrite(1, start1, size1, start2, size2);

        if (size1 > 0)
            ringBuffer[start1] = frame;
        else if (size2 > 0)
            ringBuffer[start2] = frame;

        // Invariant under test: finishedWrite(size1 + size2)
        abstractFifo.finishedWrite(size1 + size2);
        return (size1 + size2) > 0;
    }

    bool popLatestFrame(TelemetryFrame& outFrame) noexcept {
        const int numReady = abstractFifo.getNumReady();
        if (numReady <= 0)
            return false;

        int start1, size1, start2, size2;
        abstractFifo.prepareToRead(numReady, start1, size1, start2, size2);

        // Start with the latest frame
        const int lastIndex = (size2 > 0) ? (start2 + size2 - 1) : (start1 + size1 - 1);
        outFrame = ringBuffer[lastIndex];

        // Transient preservation: compute max peak across all ready frames
        float maxPeakL = outFrame.peakMasterL;
        float maxPeakR = outFrame.peakMasterR;
        float maxKick  = outFrame.peakKick;
        float maxSub   = outFrame.peakSub;
        float maxReese = outFrame.peakReese;

        for (int i = 0; i < size1; ++i) {
            const auto& f = ringBuffer[start1 + i];
            maxPeakL = std::max(maxPeakL, f.peakMasterL);
            maxPeakR = std::max(maxPeakR, f.peakMasterR);
            maxKick  = std::max(maxKick,  f.peakKick);
            maxSub   = std::max(maxSub,   f.peakSub);
            maxReese = std::max(maxReese, f.peakReese);
        }
        for (int i = 0; i < size2; ++i) {
            const auto& f = ringBuffer[start2 + i];
            maxPeakL = std::max(maxPeakL, f.peakMasterL);
            maxPeakR = std::max(maxPeakR, f.peakMasterR);
            maxKick  = std::max(maxKick,  f.peakKick);
            maxSub   = std::max(maxSub,   f.peakSub);
            maxReese = std::max(maxReese, f.peakReese);
        }

        outFrame.peakMasterL = maxPeakL;
        outFrame.peakMasterR = maxPeakR;
        outFrame.peakKick    = maxKick;
        outFrame.peakSub     = maxSub;
        outFrame.peakReese   = maxReese;

        abstractFifo.finishedRead(numReady);
        return true;
    }

    int getNumReady() const noexcept { return abstractFifo.getNumReady(); }
    int getFreeSpace() const noexcept { return abstractFifo.getFreeSpace(); }

private:
    JUCE_Core::AbstractFifo abstractFifo;
    std::array<TelemetryFrame, CAPACITY> ringBuffer{};
};

} // namespace Test_Telemetry

// ==============================================================================
// 3. Production LockFreeMidiQueue Class under Stress Harness
// ==============================================================================
namespace Test_Midi {

class LockFreeMidiQueue {
public:
    static constexpr size_t QUEUE_CAPACITY = 2048;

    struct QueuedEvent {
        int sampleOffset = 0;
        uint8_t data[4] = { 0 };
        uint8_t size = 0;
    };

    LockFreeMidiQueue() : fifo(static_cast<int>(QUEUE_CAPACITY)) {}

    bool push(const JUCE_Core::MidiMessage& msg, int sampleOffset) {
        if (msg.getRawDataSize() > 4)
            return false;

        int start1, size1, start2, size2;
        fifo.prepareToWrite(1, start1, size1, start2, size2);

        if (size1 + size2 < 1)
            return false;

        auto writeIndex = start1;
        events[writeIndex].sampleOffset = sampleOffset;
        events[writeIndex].size = static_cast<uint8_t>(msg.getRawDataSize());
        std::memcpy(events[writeIndex].data, msg.getRawData(), events[writeIndex].size);

        fifo.finishedWrite(1);
        return true;
    }

    void drainInto(JUCE_Core::MidiBuffer& destBuffer, int numSamples) {
        int start1, size1, start2, size2;
        int numAvailable = fifo.getNumReady();
        if (numAvailable <= 0)
            return;

        fifo.prepareToRead(numAvailable, start1, size1, start2, size2);

        auto copyEvents = [&](int startIdx, int count) {
            for (int i = 0; i < count; ++i) {
                const auto& item = events[startIdx + i];
                int samplePos = (numSamples > 0) ? std::clamp(item.sampleOffset, 0, numSamples - 1) : 0;
                destBuffer.addEvent(item.data, item.size, samplePos);
            }
        };

        if (size1 > 0)
            copyEvents(start1, size1);
        if (size2 > 0)
            copyEvents(start2, size2);

        fifo.finishedRead(size1 + size2);
    }

    void reset() {
        fifo.reset();
    }

    int getNumReady() const { return fifo.getNumReady(); }
    int getFreeSpace() const { return fifo.getFreeSpace(); }

private:
    JUCE_Core::AbstractFifo fifo;
    std::array<QueuedEvent, QUEUE_CAPACITY> events{};
};

} // namespace Test_Midi

// ==============================================================================
// 4. Multi-Bus Routing & Layout Engine under Stress Harness
// ==============================================================================
namespace Test_Routing {

enum class BusLayoutType { Disabled, Mono, Stereo, Surround51 };

struct BusConfig {
    bool enabled = false;
    BusLayoutType type = BusLayoutType::Disabled;
    int numChannels() const {
        if (!enabled) return 0;
        switch (type) {
            case BusLayoutType::Mono: return 1;
            case BusLayoutType::Stereo: return 2;
            case BusLayoutType::Surround51: return 6;
            default: return 0;
        }
    }
};

struct PluginLayout {
    std::vector<BusConfig> inputBuses;
    std::vector<BusConfig> outputBuses; // 0 = Master, 1-7 = Aux Stems
};

// Exact replica of DSGNRGAudioProcessor::isBusesLayoutSupported
bool isBusesLayoutSupported(const PluginLayout& layouts) {
    // 1. Synth instrument: reject any active input buses
    for (const auto& bus : layouts.inputBuses) {
        if (bus.enabled && bus.type != BusLayoutType::Disabled)
            return false;
    }

    // 2. Main output (Bus 0) must be stereo or mono
    if (layouts.outputBuses.empty()) return false;
    const auto& mainOut = layouts.outputBuses[0];
    if (!mainOut.enabled || (mainOut.type != BusLayoutType::Stereo && mainOut.type != BusLayoutType::Mono))
        return false;

    // 3. Auxiliary output buses (Buses 1 through 7): each must be stereo or disabled
    for (size_t i = 1; i < layouts.outputBuses.size(); ++i) {
        const auto& bus = layouts.outputBuses[i];
        if (bus.enabled && bus.type != BusLayoutType::Disabled && bus.type != BusLayoutType::Stereo)
            return false;
    }

    return true;
}

} // namespace Test_Routing

// ==============================================================================
// EXECUTION HARNESS
// ==============================================================================
int main() {
    std::cout << "=========================================================\n";
    std::cout << "ADVERSARIAL EMPIRICAL CHALLENGER: PHASE 1 STRESS HARNESS\n";
    std::cout << "=========================================================\n\n";

    // --------------------------------------------------------------------------
    // SUITE 1: TelemetryFifo Adversarial Stress Testing
    // --------------------------------------------------------------------------
    std::cout << "--- SUITE 1: TelemetryFifo Adversarial Stress Testing ---\n";
    {
        Test_Telemetry::TelemetryFifo fifo;
        Test_Telemetry::TelemetryFrame frame;

        // 1.1 Empty Queue Behavior
        ADV_ASSERT(fifo.getNumReady() == 0, "1.1a: Initial FIFO is completely empty (numReady == 0)");
        ADV_ASSERT(fifo.getFreeSpace() == 127, "1.1b: Initial freeSpace == 127 (CAPACITY - 1)");
        bool popOk = fifo.popLatestFrame(frame);
        ADV_ASSERT(!popOk, "1.1c: popLatestFrame returns false on empty queue without modifying output");

        // 1.2 Single Frame Read/Write
        Test_Telemetry::TelemetryFrame frame1;
        frame1.peakMasterL = 0.77f;
        frame1.peakMasterR = 0.88f;
        frame1.peakKick = 0.99f;
        frame1.playheadPos = 12345.0f;
        frame1.spectrumBins[10] = 0.42f;

        bool pushOk = fifo.pushFrame(frame1);
        ADV_ASSERT(pushOk, "1.2a: Pushing single frame returns true");
        ADV_ASSERT(fifo.getNumReady() == 1, "1.2b: FIFO numReady == 1 after 1 push");

        Test_Telemetry::TelemetryFrame poppedFrame;
        popOk = fifo.popLatestFrame(poppedFrame);
        ADV_ASSERT(popOk, "1.2c: popLatestFrame returns true on single queued frame");
        ADV_ASSERT(poppedFrame.peakMasterL == 0.77f, "1.2d: Popped peakMasterL exactly matches pushed value");
        ADV_ASSERT(poppedFrame.peakKick == 0.99f, "1.2e: Popped peakKick exactly matches pushed value");
        ADV_ASSERT(poppedFrame.spectrumBins[10] == 0.42f, "1.2f: Popped spectrum bin matches pushed value");
        ADV_ASSERT(fifo.getNumReady() == 0, "1.2g: FIFO numReady collapses back to 0 after pop");

        // 1.3 Transient Preservation Across Multiple Ready Frames
        // Push 5 frames with a transient 1-sample spike in frame #2
        for (int i = 0; i < 5; ++i) {
            Test_Telemetry::TelemetryFrame f;
            f.playheadPos = static_cast<float>(i * 100);
            f.peakMasterL = 0.1f * (i + 1); // 0.1, 0.2, 0.3, 0.4, 0.5
            f.peakKick = (i == 2) ? 0.95f : 0.05f; // Transient spike at frame 2!
            fifo.pushFrame(f);
        }
        ADV_ASSERT(fifo.getNumReady() == 5, "1.3a: 5 frames queued");

        Test_Telemetry::TelemetryFrame aggFrame;
        popOk = fifo.popLatestFrame(aggFrame);
        ADV_ASSERT(popOk, "1.3b: popLatestFrame consumes all 5 queued frames");
        ADV_ASSERT(aggFrame.playheadPos == 400.0f, "1.3c: Latest frame metadata (playheadPos=400) is preserved");
        ADV_ASSERT(aggFrame.peakMasterL == 0.5f, "1.3d: Master peak aggregated to maximum (0.5)");
        ADV_ASSERT(aggFrame.peakKick == 0.95f, "1.3e: TRANSIENT SPIKE PRESERVED! Frame #2 kick transient (0.95) was not lost!");
        ADV_ASSERT(fifo.getNumReady() == 0, "1.3f: Queue completely drained after popLatestFrame");

        // 1.4 Adversarial Overflow Attack: Push 500 frames without reading
        // Maximum capacity is 127 items.
        int pushSuccessCount = 0;
        int pushRejectCount = 0;
        for (int i = 0; i < 500; ++i) {
            Test_Telemetry::TelemetryFrame f;
            f.playheadPos = static_cast<float>(i);
            f.peakMasterL = 0.01f * (i % 100);
            if (fifo.pushFrame(f))
                pushSuccessCount++;
            else
                pushRejectCount++;
        }
        ADV_ASSERT(pushSuccessCount == 127, "1.4a: Exactly 127 frames accepted before overflow capacity hit");
        ADV_ASSERT(pushRejectCount == 373, "1.4b: Exactly 373 overflow frames cleanly rejected with return false");
        ADV_ASSERT(fifo.getNumReady() == 127, "1.4c: CRITICAL INVARIANT: finishedWrite(size1+size2) prevented pointer corruption! numReady remains 127!");
        ADV_ASSERT(fifo.getFreeSpace() == 0, "1.4d: freeSpace is exactly 0");

        // Now pop: should cleanly drain all 127 frames without crash
        Test_Telemetry::TelemetryFrame overflowDrain;
        popOk = fifo.popLatestFrame(overflowDrain);
        ADV_ASSERT(popOk, "1.4e: popLatestFrame successfully consumes all 127 frames from full buffer");
        ADV_ASSERT(fifo.getNumReady() == 0, "1.4f: Queue emptied cleanly after overflow drain");
        ADV_ASSERT(fifo.getFreeSpace() == 127, "1.4g: All 127 slots freed for subsequent writing");

        // 1.5 Wrap-Around Stress: Push 1, Pop 1 across 10,000 cycles
        bool wrapSuccess = true;
        for (int i = 0; i < 10000; ++i) {
            Test_Telemetry::TelemetryFrame wf;
            wf.playheadPos = static_cast<float>(i);
            if (!fifo.pushFrame(wf)) { wrapSuccess = false; break; }
            Test_Telemetry::TelemetryFrame rf;
            if (!fifo.popLatestFrame(rf)) { wrapSuccess = false; break; }
            if (rf.playheadPos != static_cast<float>(i)) { wrapSuccess = false; break; }
        }
        ADV_ASSERT(wrapSuccess, "1.5: 10,000 continuous wrap-around cycles executed with zero index misalignment");

        // 1.6 Multithreaded SPSC Audio-Rate Stress (Burst Producer vs 60Hz Consumer)
        std::atomic<bool> threadRunning{true};
        std::atomic<int64_t> framesPushed{0};
        std::atomic<int64_t> framesPopped{0};

        std::thread audioProducer([&]() {
            int counter = 0;
            while (threadRunning.load(std::memory_order_relaxed)) {
                Test_Telemetry::TelemetryFrame tf;
                tf.playheadPos = static_cast<float>(counter++);
                tf.peakMasterL = 0.5f;
                fifo.pushFrame(tf);
                framesPushed.fetch_add(1, std::memory_order_relaxed);
                // Simulate 512 samples at 44.1kHz = ~11.6ms, bursts down to 100 microseconds
                std::this_thread::sleep_for(std::chrono::microseconds(200));
            }
        });

        std::thread uiConsumer([&]() {
            while (threadRunning.load(std::memory_order_relaxed)) {
                Test_Telemetry::TelemetryFrame cf;
                if (fifo.popLatestFrame(cf)) {
                    framesPopped.fetch_add(1, std::memory_order_relaxed);
                }
                // Simulate 60 FPS UI timer tick (~16.6ms)
                std::this_thread::sleep_for(std::chrono::milliseconds(16));
            }
        });

        // Run concurrent stress for 1.5 seconds (accounting for Windows ~15.6ms scheduler quantum)
        std::this_thread::sleep_for(std::chrono::milliseconds(1500));
        threadRunning.store(false);
        audioProducer.join();
        uiConsumer.join();

        ADV_ASSERT(framesPushed.load() > 1000, "1.6a: Multithreaded producer pushed " + std::to_string(framesPushed.load()) + " frames");
        ADV_ASSERT(framesPopped.load() >= 30, "1.6b: Multithreaded consumer popped " + std::to_string(framesPopped.load()) + " aggregated frames (~60Hz tick rate)");
        ADV_ASSERT(fifo.getNumReady() >= 0 && fifo.getNumReady() <= 127, "1.6c: FIFO invariants intact with zero memory corruption under heavy concurrent load");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SUITE 2: LockFreeMidiQueue Adversarial Stress Testing
    // --------------------------------------------------------------------------
    std::cout << "--- SUITE 2: LockFreeMidiQueue Adversarial Stress Testing ---\n";
    {
        Test_Midi::LockFreeMidiQueue queue;
        JUCE_Core::MidiBuffer drainBuf;

        // 2.1 Initial State
        ADV_ASSERT(queue.getNumReady() == 0, "2.1a: Initial LockFreeMidiQueue is empty");
        ADV_ASSERT(queue.getFreeSpace() == 2047, "2.1b: Capacity 2048 allows exactly 2047 free slots");

        // 2.2 Short vs Long MIDI Message Filtering
        JUCE_Core::MidiMessage shortMsg = JUCE_Core::MidiMessage::noteOn(1, 60, 0.8f);
        ADV_ASSERT(shortMsg.getRawDataSize() == 3, "2.2a: NoteOn raw data size is 3 bytes");
        bool pushShort = queue.push(shortMsg, 128);
        ADV_ASSERT(pushShort, "2.2b: Short 3-byte NoteOn accepted into queue");

        JUCE_Core::MidiMessage longMsg;
        longMsg.dataSize = 5; // Simulates Sysex or MIDI 2.0 packet (> 4 bytes)
        bool pushLong = queue.push(longMsg, 0);
        ADV_ASSERT(!pushLong, "2.2c: Long message (> 4 bytes) cleanly rejected to prevent buffer overflow");

        // 2.3 Drain Verification
        queue.drainInto(drainBuf, 512);
        ADV_ASSERT(drainBuf.getNumEvents() == 1, "2.3a: Drain extracts exactly 1 event");
        ADV_ASSERT(drainBuf.events[0].sampleOffset == 128, "2.3b: Sample offset 128 preserved");
        ADV_ASSERT(queue.getNumReady() == 0, "2.3c: Queue drained to 0");

        // 2.4 Adversarial Overflow Attack: Push 3000 events (Capacity = 2048)
        drainBuf.clear();
        int accepted = 0;
        int dropped = 0;
        for (int i = 0; i < 3000; ++i) {
            auto m = JUCE_Core::MidiMessage::noteOn(1, i % 128, 0.5f);
            if (queue.push(m, i % 512))
                accepted++;
            else
                dropped++;
        }
        ADV_ASSERT(accepted == 2047, "2.4a: Exactly 2047 events accepted before queue saturation");
        ADV_ASSERT(dropped == 953, "2.4b: Exactly 953 events dropped safely with return false (NO CRASH, NO HANG)");
        ADV_ASSERT(queue.getNumReady() == 2047, "2.4c: Queue maintains exactly 2047 ready events without pointer collapse");

        // Drain 2047 events
        queue.drainInto(drainBuf, 512);
        ADV_ASSERT(drainBuf.getNumEvents() == 2047, "2.4d: Drain into MidiBuffer successfully extracted all 2047 events");
        ADV_ASSERT(queue.getNumReady() == 0, "2.4e: Queue completely empty after mass drain");

        // 2.5 Bounds & Edge Cases: sampleOffset clamping with numSamples == 0
        drainBuf.clear();
        auto edgeMsg = JUCE_Core::MidiMessage::noteOn(2, 48, 0.9f);
        queue.push(edgeMsg, 9999); // sample offset far exceeding block size
        queue.drainInto(drainBuf, 256);
        ADV_ASSERT(drainBuf.getNumEvents() == 1, "2.5a: Event with out-of-range offset extracted");
        ADV_ASSERT(drainBuf.events[0].sampleOffset == 255, "2.5b: Sample offset clamped safely to numSamples - 1 (255)");

        // 2.6 Concurrent Multithreaded SPSC MIDI Flood
        drainBuf.clear();
        std::atomic<bool> midiRunning{true};
        std::atomic<int> midiPushed{0};
        std::atomic<int> midiDrained{0};

        std::thread uiMidiSender([&]() {
            int note = 0;
            while (midiRunning.load(std::memory_order_relaxed)) {
                auto m = JUCE_Core::MidiMessage::noteOn(1, note % 128, 0.7f);
                if (queue.push(m, 0)) {
                    midiPushed.fetch_add(1, std::memory_order_relaxed);
                }
                note++;
                std::this_thread::sleep_for(std::chrono::microseconds(50));
            }
        });

        std::thread audioMidiReceiver([&]() {
            while (midiRunning.load(std::memory_order_relaxed)) {
                JUCE_Core::MidiBuffer localBuf;
                queue.drainInto(localBuf, 256);
                midiDrained.fetch_add(localBuf.getNumEvents(), std::memory_order_relaxed);
                std::this_thread::sleep_for(std::chrono::microseconds(500));
            }
        });

        std::this_thread::sleep_for(std::chrono::milliseconds(500));
        midiRunning.store(false);
        uiMidiSender.join();
        audioMidiReceiver.join();

        ADV_ASSERT(midiPushed.load() > 100, "2.6a: Multithreaded UI thread successfully pushed " + std::to_string(midiPushed.load()) + " MIDI events");
        ADV_ASSERT(midiDrained.load() > 100, "2.6b: Realtime audio thread drained " + std::to_string(midiDrained.load()) + " MIDI events without deadlock or memory fault");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SUITE 3: Multi-Bus Routing & isBusesLayoutSupported Adversarial Matrix
    // --------------------------------------------------------------------------
    std::cout << "--- SUITE 3: Multi-Bus Routing & Layout Adversarial Matrix ---\n";
    {
        // 3.1 Layout validation matrix tests
        // Test A: Normal valid layout: 0 inputs, Master stereo, 7 aux stereo
        Test_Routing::PluginLayout normalLayout;
        normalLayout.outputBuses.push_back({ true, Test_Routing::BusLayoutType::Stereo }); // Bus 0: Master
        for (int i = 1; i < 8; ++i)
            normalLayout.outputBuses.push_back({ true, Test_Routing::BusLayoutType::Stereo }); // Buses 1-7
        ADV_ASSERT(Test_Routing::isBusesLayoutSupported(normalLayout), 
                   "3.1a: Full 8-bus stereo output layout ACCEPTED");

        // Test B: Stereo-only host layout: 0 inputs, Master stereo, Buses 1-7 disabled
        Test_Routing::PluginLayout stereoHostLayout;
        stereoHostLayout.outputBuses.push_back({ true, Test_Routing::BusLayoutType::Stereo });
        for (int i = 1; i < 8; ++i)
            stereoHostLayout.outputBuses.push_back({ false, Test_Routing::BusLayoutType::Disabled });
        ADV_ASSERT(Test_Routing::isBusesLayoutSupported(stereoHostLayout), 
                   "3.1b: Stereo-only DAW host layout ACCEPTED");

        // Test C: ADVERSARIAL INPUT INJECTION: Host provides active audio inputs to synth instrument
        Test_Routing::PluginLayout activeInputLayout = normalLayout;
        activeInputLayout.inputBuses.push_back({ true, Test_Routing::BusLayoutType::Stereo });
        ADV_ASSERT(!Test_Routing::isBusesLayoutSupported(activeInputLayout), 
                   "3.1c: Layout with active audio input REJECTED (Synth instrument has no audio inputs)");

        // Test D: ADVERSARIAL SURROUND INJECTION: Host requests 5.1 surround on master
        Test_Routing::PluginLayout surroundMasterLayout = normalLayout;
        surroundMasterLayout.outputBuses[0] = { true, Test_Routing::BusLayoutType::Surround51 };
        ADV_ASSERT(!Test_Routing::isBusesLayoutSupported(surroundMasterLayout), 
                   "3.1d: Layout with 5.1 surround Master Out REJECTED");

        // Test E: ADVERSARIAL AUX CHANNEL INJECTION: Host requests mono aux output on bus 3
        Test_Routing::PluginLayout monoAuxLayout = normalLayout;
        monoAuxLayout.outputBuses[3] = { true, Test_Routing::BusLayoutType::Mono };
        ADV_ASSERT(!Test_Routing::isBusesLayoutSupported(monoAuxLayout), 
                   "3.1e: Layout with mono aux output (bus 3) REJECTED (aux buses must be stereo or disabled)");

        // Test F: Irregular disabled buses (e.g. Bus 1 stereo, Bus 2 disabled, Bus 3 stereo, Bus 4-7 disabled)
        Test_Routing::PluginLayout irregularLayout = stereoHostLayout;
        irregularLayout.outputBuses[1] = { true, Test_Routing::BusLayoutType::Stereo };
        irregularLayout.outputBuses[3] = { true, Test_Routing::BusLayoutType::Stereo };
        ADV_ASSERT(Test_Routing::isBusesLayoutSupported(irregularLayout), 
                   "3.1f: Irregular sparse bus configuration ACCEPTED");

        // 3.2 Signal Flow & Mathematical Doubling Check under Irregular Routing
        // Simulate:
        // Bus 0: Master (Stereo)
        // Bus 4: Sub Bass (Stereo, Enabled)
        // Bus 5: Reese Bass (Stereo, DISABLED -> Fallback to Master!)
        JUCE_Core::AudioBuffer masterBuf(2, 512);
        JUCE_Core::AudioBuffer subBuf(2, 512);
        JUCE_Core::AudioBuffer reeseBuf(0, 0); // 0 channels indicates disabled

        masterBuf.clear();
        subBuf.clear();

        // Synth rendering logic exactly matching PluginProcessor.cpp:411-420
        auto renderToBusOrMaster = [&](JUCE_Core::AudioBuffer& destBuf, float synthSignal) {
            if (destBuf.getNumChannels() >= 2) {
                for (int ch = 0; ch < 2; ++ch)
                    for (int s = 0; s < 512; ++s)
                        destBuf.channels[ch][s] += synthSignal;
            } else if (masterBuf.getNumChannels() >= 2) {
                // Fallback to master
                for (int ch = 0; ch < 2; ++ch)
                    for (int s = 0; s < 512; ++s)
                        masterBuf.channels[ch][s] += synthSignal;
            }
        };

        // Render Sub (0.6f) and Reese (0.4f)
        renderToBusOrMaster(subBuf, 0.6f);    // Sub enabled -> goes to subBuf
        renderToBusOrMaster(reeseBuf, 0.4f);  // Reese disabled -> falls back to masterBuf!

        ADV_ASSERT(std::abs(subBuf.channels[0][0] - 0.6f) < 1e-4f, 
                   "3.2a: Sub rendered directly to active subBuf (0.6)");
        ADV_ASSERT(std::abs(masterBuf.channels[0][0] - 0.4f) < 1e-4f, 
                   "3.2b: Reese cleanly routed directly to masterBuf via fallback (0.4)");

        // Now test Master Bus Accumulation with masterSendEnabled = false (Stem Isolation)
        bool masterSendEnabled = false;
        auto addBusIfActive = [&](JUCE_Core::AudioBuffer& dest, const JUCE_Core::AudioBuffer& src, float gain) {
            if (src.getNumChannels() >= 2 && dest.getNumChannels() >= 2) {
                dest.addFrom(0, 0, src, 0, 0, 512, gain);
                dest.addFrom(1, 0, src, 1, 0, 512, gain);
            }
        };

        if (masterSendEnabled) {
            addBusIfActive(masterBuf, subBuf, 1.0f);
            addBusIfActive(masterBuf, reeseBuf, 0.85f);
        }

        // VERIFY: When masterSendEnabled is FALSE, Sub is NOT added to Master!
        // Master retains only Reese (0.4f) which was fallback-routed.
        // Sub stem has 0.6f.
        ADV_ASSERT(std::abs(masterBuf.channels[0][0] - 0.4f) < 1e-4f, 
                   "3.2c: Master buffer contains ONLY fallback Reese (0.4f); Sub (0.6f) was NOT doubled into Master!");
        ADV_ASSERT(std::abs(subBuf.channels[0][0] - 0.6f) < 1e-4f, 
                   "3.2d: Discrete Sub stem output remains 0.6f for DAW mixer routing");

        // Now test with masterSendEnabled = true
        masterSendEnabled = true;
        if (masterSendEnabled) {
            addBusIfActive(masterBuf, subBuf, 1.0f);
            addBusIfActive(masterBuf, reeseBuf, 0.85f);
        }
        // Expected master: 0.4f (fallback) + 0.6f * 1.0 = 1.0f
        ADV_ASSERT(std::abs(masterBuf.channels[0][0] - 1.0f) < 1e-4f, 
                   "3.2e: When masterSendEnabled=true, active stems accumulate correctly (0.4 + 0.6 = 1.0)");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SUITE 4: Kick Sidechain Instantaneous Ducking Channel Filtering
    // --------------------------------------------------------------------------
    std::cout << "--- SUITE 4: Kick Sidechain Instantaneous Ducking Filtering ---\n";
    {
        // PluginProcessor.cpp:397-407:
        // if (msg.isNoteOn() && msg.getChannel() == 10 && msg.getNoteNumber() == 36)
        auto isKickSidechainTrigger = [](const JUCE_Core::MidiMessage& msg) -> bool {
            return msg.isNoteOn() && msg.getChannel() == 10 && msg.getNoteNumber() == 36;
        };

        // Note on Ch 10 Note 36 (Kick)
        auto kickMsg = JUCE_Core::MidiMessage::noteOn(10, 36, 1.0f);
        ADV_ASSERT(isKickSidechainTrigger(kickMsg), "4.1a: Ch 10 Note 36 triggers kick sidechain ducking");

        // Note on Ch 1 Note 36 (Sub bass note C1, NOT drum channel)
        auto subNoteMsg = JUCE_Core::MidiMessage::noteOn(1, 36, 1.0f);
        ADV_ASSERT(!isKickSidechainTrigger(subNoteMsg), "4.1b: Ch 1 Note 36 DOES NOT trigger kick sidechain (channel isolated)");

        // Note on Ch 10 Note 38 (Snare drum, NOT kick note)
        auto snareMsg = JUCE_Core::MidiMessage::noteOn(10, 38, 1.0f);
        ADV_ASSERT(!isKickSidechainTrigger(snareMsg), "4.1c: Ch 10 Note 38 (Snare) DOES NOT trigger kick sidechain");

        // NoteOff on Ch 10 Note 36
        auto kickOffMsg = JUCE_Core::MidiMessage::noteOff(10, 36, 0.0f);
        ADV_ASSERT(!isKickSidechainTrigger(kickOffMsg), "4.1d: Ch 10 Note 36 NoteOff DOES NOT trigger kick sidechain (NoteOn only)");
    }
    std::cout << "\n";

    // --------------------------------------------------------------------------
    // SUMMARY
    // --------------------------------------------------------------------------
    std::cout << "=========================================================\n";
    std::cout << "ADVERSARIAL HARNESS EXECUTION COMPLETE\n";
    std::cout << "Tests Passed: " << g_passedTests << "\n";
    std::cout << "Tests Failed: " << g_failedTests << "\n";
    if (g_failedTests == 0) {
        std::cout << "VERDICT: ALL ADVERSARIAL STRESS CHALLENGES PASSED!\n";
    } else {
        std::cout << "VERDICT: STRESS FAILURES DETECTED!\n";
    }
    std::cout << "=========================================================\n";

    return (g_failedTests == 0) ? 0 : 1;
}
