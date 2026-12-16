#include <iostream>
#include <vector>
#include <cassert>
#include <cmath>
#include <algorithm>
#include <atomic>
#include <cstdlib>

// Operator new tracking to verify zero allocations
static std::atomic<size_t> g_allocCount{0};
static thread_local bool t_isTracking = false;

void* operator new(size_t size) {
    if (t_isTracking) {
        g_allocCount.fetch_add(1, std::memory_order_relaxed);
    }
    void* p = std::malloc(size);
    if (!p) throw std::bad_alloc();
    return p;
}

void operator delete(void* p) noexcept {
    std::free(p);
}

void operator delete(void* p, size_t) noexcept {
    std::free(p);
}

template<typename T>
T jlimit(T lowerLimit, T upperLimit, T valueToConstrain) noexcept {
    return std::max(lowerLimit, std::min(upperLimit, valueToConstrain));
}

// Emulate MidiMessage for note lifecycle testing
struct TestMidiMessage {
    int channel{1};
    int noteNumber{0};
    float velocity{0.0f};
    bool isNoteOn{false};
    bool isNoteOff{false};

    static TestMidiMessage noteOn(int ch, int note, float vel) {
        TestMidiMessage msg;
        msg.channel = ch;
        msg.noteNumber = note;
        msg.velocity = vel;
        msg.isNoteOn = true;
        msg.isNoteOff = false;
        return msg;
    }

    static TestMidiMessage noteOff(int ch, int note, float vel) {
        TestMidiMessage msg;
        msg.channel = ch;
        msg.noteNumber = note;
        msg.velocity = vel;
        msg.isNoteOn = false;
        msg.isNoteOff = true;
        return msg;
    }
};

// Emulate LockFreeMidiQueue SPSC buffer
template<size_t Capacity = 2048>
class TestLockFreeMidiQueue {
public:
    struct Item {
        TestMidiMessage msg;
        int sampleOffset;
    };

    TestLockFreeMidiQueue() : readIndex(0), writeIndex(0) {}

    bool push(const TestMidiMessage& msg, int sampleOffset) noexcept {
        size_t currentWrite = writeIndex.load(std::memory_order_relaxed);
        size_t nextWrite = (currentWrite + 1) % Capacity;
        if (nextWrite == readIndex.load(std::memory_order_acquire)) {
            return false; // Queue full
        }
        buffer[currentWrite] = { msg, sampleOffset };
        writeIndex.store(nextWrite, std::memory_order_release);
        return true;
    }

    bool pop(TestMidiMessage& msg, int& sampleOffset) noexcept {
        size_t currentRead = readIndex.load(std::memory_order_relaxed);
        if (currentRead == writeIndex.load(std::memory_order_acquire)) {
            return false; // Queue empty
        }
        auto& item = buffer[currentRead];
        msg = item.msg;
        sampleOffset = item.sampleOffset;
        readIndex.store((currentRead + 1) % Capacity, std::memory_order_release);
        return true;
    }

    size_t getNumReady() const noexcept {
        size_t w = writeIndex.load(std::memory_order_relaxed);
        size_t r = readIndex.load(std::memory_order_relaxed);
        return (w >= r) ? (w - r) : (Capacity - (r - w));
    }

private:
    Item buffer[Capacity];
    std::atomic<size_t> readIndex;
    std::atomic<size_t> writeIndex;
};

// Simulation of WebPluginEditor handleNoteOn with raw pointer / count
bool handleNoteOnRaw(const float* args, size_t count, TestLockFreeMidiQueue<2048>& queue, TestMidiMessage& outMsg) {
    if (count >= 3) {
        int channel = jlimit(1, 16, static_cast<int>(args[0]));
        int midiNote = jlimit(0, 127, static_cast<int>(args[1]));
        float velocity = args[2];
        if (velocity > 1.0f) velocity /= 127.0f;
        velocity = jlimit(0.0f, 1.0f, velocity);

        outMsg = TestMidiMessage::noteOn(channel, midiNote, velocity);
        return queue.push(outMsg, 0);
    }
    return false;
}

bool handleNoteOffRaw(const float* args, size_t count, TestLockFreeMidiQueue<2048>& queue, TestMidiMessage& outMsg) {
    if (count >= 2) {
        int channel = jlimit(1, 16, static_cast<int>(args[0]));
        int midiNote = jlimit(0, 127, static_cast<int>(args[1]));
        float velocity = 0.0f;
        if (count >= 3) {
            velocity = args[2];
            if (velocity > 1.0f) velocity /= 127.0f;
            velocity = jlimit(0.0f, 1.0f, velocity);
        }

        outMsg = TestMidiMessage::noteOff(channel, midiNote, velocity);
        return queue.push(outMsg, 0);
    }
    return false;
}

// Simulation of WebPluginEditor handleNoteOn
bool handleNoteOnLogic(const std::vector<float>& args, TestLockFreeMidiQueue<2048>& queue, TestMidiMessage& outMsg) {
    return handleNoteOnRaw(args.data(), args.size(), queue, outMsg);
}

// Simulation of WebPluginEditor handleNoteOff
bool handleNoteOffLogic(const std::vector<float>& args, TestLockFreeMidiQueue<2048>& queue, TestMidiMessage& outMsg) {
    return handleNoteOffRaw(args.data(), args.size(), queue, outMsg);
}

int main() {
    std::cout << "========================================================\n";
    std::cout << "EMPIRICAL TEST: Note Lifecycle & Parameter Clamping\n";
    std::cout << "========================================================\n";

    TestLockFreeMidiQueue<2048> queue;
    int passed = 0;
    int failed = 0;

    auto check = [&](bool condition, const std::string& desc) {
        if (condition) {
            std::cout << "[PASS] " << desc << "\n";
            passed++;
        } else {
            std::cout << "[FAIL] " << desc << "\n";
            failed++;
        }
    };

    // 1. Channel Clamping Tests
    {
        TestMidiMessage msg;
        handleNoteOnLogic({ -5.0f, 60.0f, 0.8f }, queue, msg);
        check(msg.channel == 1, "1.1: Negative channel (-5) clamped to 1");

        handleNoteOnLogic({ 0.0f, 60.0f, 0.8f }, queue, msg);
        check(msg.channel == 1, "1.2: Channel 0 clamped to 1");

        handleNoteOnLogic({ 16.0f, 60.0f, 0.8f }, queue, msg);
        check(msg.channel == 16, "1.3: Channel 16 preserved");

        handleNoteOnLogic({ 17.0f, 60.0f, 0.8f }, queue, msg);
        check(msg.channel == 16, "1.4: Channel 17 clamped to 16");

        handleNoteOnLogic({ 999.0f, 60.0f, 0.8f }, queue, msg);
        check(msg.channel == 16, "1.5: Out-of-bounds channel 999 clamped to 16");
    }

    // 2. Note Number Clamping Tests
    {
        TestMidiMessage msg;
        handleNoteOnLogic({ 1.0f, -20.0f, 0.8f }, queue, msg);
        check(msg.noteNumber == 0, "2.1: Negative note number (-20) clamped to 0");

        handleNoteOnLogic({ 1.0f, 127.0f, 0.8f }, queue, msg);
        check(msg.noteNumber == 127, "2.2: Note number 127 preserved");

        handleNoteOnLogic({ 1.0f, 128.0f, 0.8f }, queue, msg);
        check(msg.noteNumber == 127, "2.3: Note number 128 clamped to 127");

        handleNoteOnLogic({ 1.0f, 255.0f, 0.8f }, queue, msg);
        check(msg.noteNumber == 127, "2.4: Out-of-bounds note 255 clamped to 127");
    }

    // 3. Velocity Normalization and Clamping Tests
    {
        TestMidiMessage msg;
        handleNoteOnLogic({ 1.0f, 60.0f, 0.75f }, queue, msg);
        check(std::abs(msg.velocity - 0.75f) < 1e-5f, "3.1: Normalized float velocity 0.75f preserved");

        handleNoteOnLogic({ 1.0f, 60.0f, 1.0f }, queue, msg);
        check(std::abs(msg.velocity - 1.0f) < 1e-5f, "3.2: Float 1.0f preserved as max normalized");

        handleNoteOnLogic({ 1.0f, 60.0f, 127.0f }, queue, msg);
        check(std::abs(msg.velocity - 1.0f) < 1e-5f, "3.3: Raw MIDI velocity 127 normalized to 1.0f");

        handleNoteOnLogic({ 1.0f, 60.0f, 64.0f }, queue, msg);
        check(std::abs(msg.velocity - (64.0f / 127.0f)) < 1e-5f, "3.4: Raw MIDI velocity 64 normalized to ~0.504f");

        handleNoteOnLogic({ 1.0f, 60.0f, 250.0f }, queue, msg);
        check(std::abs(msg.velocity - 1.0f) < 1e-5f, "3.5: Excessive velocity 250 clamped to 1.0f");

        handleNoteOnLogic({ 1.0f, 60.0f, -0.5f }, queue, msg);
        check(std::abs(msg.velocity - 0.0f) < 1e-5f, "3.6: Negative velocity -0.5f clamped to 0.0f");
    }

    // 4. NoteOff Invariants
    {
        TestMidiMessage msg;
        handleNoteOffLogic({ 2.0f, 48.0f }, queue, msg);
        check(msg.isNoteOff && msg.channel == 2 && msg.noteNumber == 48 && msg.velocity == 0.0f,
              "4.1: NoteOff with 2 args defaults velocity to 0.0f");

        handleNoteOffLogic({ 2.0f, 48.0f, 0.45f }, queue, msg);
        check(msg.isNoteOff && std::abs(msg.velocity - 0.45f) < 1e-5f,
              "4.2: NoteOff with 3 args preserves normalized release velocity");

        handleNoteOffLogic({ 2.0f, 48.0f, 100.0f }, queue, msg);
        check(msg.isNoteOff && std::abs(msg.velocity - (100.0f / 127.0f)) < 1e-5f,
              "4.3: NoteOff with raw release velocity 100 normalizes correctly");
    }

    // 5. Incomplete Arguments & Defenses
    {
        TestMidiMessage msg;
        bool res1 = handleNoteOnLogic({ 1.0f, 60.0f }, queue, msg); // missing velocity
        check(res1 == false, "5.1: NoteOn with < 3 args safely returns false without queue insertion");

        bool res2 = handleNoteOffLogic({ 1.0f }, queue, msg); // missing note number
        check(res2 == false, "5.2: NoteOff with < 2 args safely returns false without queue insertion");
    }

    // 6. Zero Allocation Audio/UI Boundary Push
    {
        t_isTracking = true;
        g_allocCount.store(0);
        TestMidiMessage msg;
        float noteOnArgs[3] = { 1.0f, 60.0f, 0.8f };
        float noteOffArgs[3] = { 1.0f, 60.0f, 0.0f };

        for (int i = 0; i < 100; ++i) {
            noteOnArgs[1] = static_cast<float>(i);
            noteOffArgs[1] = static_cast<float>(i);
            handleNoteOnRaw(noteOnArgs, 3, queue, msg);
            handleNoteOffRaw(noteOffArgs, 3, queue, msg);
        }

        check(g_allocCount.load() == 0, "6.1: ZERO heap allocations during 200 consecutive NoteOn/NoteOff operations");
        t_isTracking = false;
    }

    // 7. Full SPSC Queue Overflow Safety
    {
        TestMidiMessage msg;
        size_t pushed = 0;
        while (handleNoteOnLogic({ 1.0f, 60.0f, 0.8f }, queue, msg)) {
            pushed++;
        }
        check(pushed > 0, "7.1: Successfully enqueued " + std::to_string(pushed) + " items until capacity");
        bool overflowAttempt = handleNoteOnLogic({ 1.0f, 60.0f, 0.8f }, queue, msg);
        check(overflowAttempt == false, "7.2: Overflow gracefully returns false without crashing");
    }

    std::cout << "\n========================================================\n";
    std::cout << "Passed: " << passed << " / " << (passed + failed) << "\n";
    std::cout << "========================================================\n";

    return (failed == 0) ? 0 : 1;
}
