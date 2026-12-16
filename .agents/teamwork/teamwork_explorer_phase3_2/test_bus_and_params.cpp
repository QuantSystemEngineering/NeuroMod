#include <iostream>
#include <atomic>
#include <array>
#include <cstddef>
#include <cstdint>
#include <type_traits>
#include <thread>
#include <chrono>
#include <cassert>
#include <vector>
#include <string>
#include <unordered_set>
#include <cmath>

// Audio Thread Allocation Tracker
static std::atomic<size_t> g_audioThreadAllocCount{0};
static thread_local bool t_isAudioThread = false;

void* operator new(size_t size) {
    if (t_isAudioThread) {
        g_audioThreadAllocCount.fetch_add(1, std::memory_order_relaxed);
    }
    void* p = std::malloc(size);
    if (!p) throw std::bad_alloc();
    return p;
}

void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, size_t) noexcept { std::free(p); }

struct AudioThreadScope {
    AudioThreadScope() { t_isAudioThread = true; }
    ~AudioThreadScope() { t_isAudioThread = false; }
};

namespace DSGNRG::Core {

enum class RealtimeEventType : uint8_t
{
    None = 0,
    CV,
    Midi,
    Parameter,
    Trigger,
    Gate
};

struct alignas(16) RealtimeEvent
{
    RealtimeEventType type = RealtimeEventType::None;
    uint8_t channel = 0;
    uint16_t targetId = 0;
    int32_t sampleOffset = 0;

    union Payload
    {
        struct {
            float value;
            float aux;
        } cv;

        struct {
            uint8_t status;
            uint8_t data1;
            uint8_t data2;
            uint8_t reserved;
            float detuneFloat;
        } midi;

        struct {
            float value;
            uint32_t tag;
        } param;

        struct {
            float intensity;
            uint32_t chokeGroup;
        } trigger;

        uint8_t raw[16];
    } payload{};

    static constexpr RealtimeEvent makeCV(uint16_t targetId, float value, int32_t sampleOffset = 0) noexcept
    {
        RealtimeEvent ev{};
        ev.type = RealtimeEventType::CV;
        ev.targetId = targetId;
        ev.sampleOffset = sampleOffset;
        ev.payload.cv.value = value;
        ev.payload.cv.aux = 0.0f;
        return ev;
    }

    static constexpr RealtimeEvent makeMidi(uint8_t status, uint8_t data1, uint8_t data2, uint8_t channel = 1, int32_t sampleOffset = 0) noexcept
    {
        RealtimeEvent ev{};
        ev.type = RealtimeEventType::Midi;
        ev.channel = channel;
        ev.sampleOffset = sampleOffset;
        ev.payload.midi.status = status;
        ev.payload.midi.data1 = data1;
        ev.payload.midi.data2 = data2;
        return ev;
    }

    static constexpr RealtimeEvent makeTrigger(uint16_t targetId, float intensity = 1.0f, uint32_t chokeGroup = 0, int32_t sampleOffset = 0) noexcept
    {
        RealtimeEvent ev{};
        ev.type = RealtimeEventType::Trigger;
        ev.targetId = targetId;
        ev.sampleOffset = sampleOffset;
        ev.payload.trigger.intensity = intensity;
        ev.payload.trigger.chokeGroup = chokeGroup;
        return ev;
    }
};

static_assert(std::is_trivially_copyable<RealtimeEvent>::value, "RealtimeEvent must be trivially copyable");
static_assert(sizeof(RealtimeEvent) <= 32, "RealtimeEvent size <= 32 bytes");

template <typename T = RealtimeEvent, size_t Capacity = 1024>
class LockFreeEventBus
{
    static_assert((Capacity & (Capacity - 1)) == 0, "Capacity must be power of two");
    static_assert(Capacity >= 2, "Capacity must be >= 2");
    static_assert(std::is_trivially_copyable<T>::value, "T must be trivially copyable");

public:
    LockFreeEventBus() noexcept : head_(0), tail_(0) {}
    ~LockFreeEventBus() = default;

    LockFreeEventBus(const LockFreeEventBus&) = delete;
    LockFreeEventBus& operator=(const LockFreeEventBus&) = delete;
    LockFreeEventBus(LockFreeEventBus&&) = delete;
    LockFreeEventBus& operator=(LockFreeEventBus&&) = delete;

    bool push(const T& item) noexcept
    {
        const size_t currentHead = head_.load(std::memory_order_relaxed);
        const size_t currentTail = tail_.load(std::memory_order_acquire);

        if (currentHead - currentTail >= Capacity)
            return false;

        buffer_[currentHead & kMask] = item;
        head_.store(currentHead + 1, std::memory_order_release);
        return true;
    }

    bool pop(T& item) noexcept
    {
        const size_t currentTail = tail_.load(std::memory_order_relaxed);
        const size_t currentHead = head_.load(std::memory_order_acquire);

        if (currentHead == currentTail)
            return false;

        item = buffer_[currentTail & kMask];
        tail_.store(currentTail + 1, std::memory_order_release);
        return true;
    }

    template <typename Fn>
    size_t drain(Fn&& consumer, size_t maxEvents = Capacity) noexcept
    {
        size_t count = 0;
        T item;
        while (count < maxEvents && pop(item))
        {
            consumer(item);
            ++count;
        }
        return count;
    }

    bool isEmpty() const noexcept
    {
        return head_.load(std::memory_order_relaxed) == tail_.load(std::memory_order_relaxed);
    }

    size_t size() const noexcept
    {
        const size_t h = head_.load(std::memory_order_relaxed);
        const size_t t = tail_.load(std::memory_order_relaxed);
        return (h >= t) ? (h - t) : 0;
    }

    constexpr size_t capacity() const noexcept { return Capacity; }

    void reset() noexcept
    {
        head_.store(0, std::memory_order_relaxed);
        tail_.store(0, std::memory_order_relaxed);
    }

private:
    static constexpr size_t kMask = Capacity - 1;
    std::array<T, Capacity> buffer_{};
    alignas(64) std::atomic<size_t> head_{0};
    alignas(64) std::atomic<size_t> tail_{0};
};

} // namespace DSGNRG::Core

// Parameter Schema Verification Structure
struct ParameterSpec
{
    const char* id;
    const char* name;
    const char* group;
    float minVal;
    float maxVal;
    float defaultVal;
    float step;
    float skew;
    const char* unit;
};

static const ParameterSpec kPhase3Parameters[32] = {
    // Reese Voice (12)
    { "reese_cutoff", "Reese Filter Cutoff", "Reese", 40.0f, 16000.0f, 850.0f, 0.1f, 0.25f, "Hz" },
    { "reese_res", "Reese Resonance", "Reese", 0.5f, 10.0f, 3.5f, 0.05f, 1.0f, "Q" },
    { "reese_detune", "Reese Detune", "Reese", 0.0f, 100.0f, 18.0f, 0.1f, 1.0f, "Cents" },
    { "reese_spread", "Reese Stereo Spread", "Reese", 0.0f, 1.0f, 0.75f, 0.01f, 1.0f, "%" },
    { "reese_sub_level", "Reese Sub Level", "Reese", 0.0f, 1.0f, 0.50f, 0.01f, 1.0f, "%" },
    { "reese_drive", "Reese Saturation Drive", "Reese", 1.0f, 10.0f, 2.4f, 0.05f, 0.5f, "" },
    { "reese_morph", "Reese Formant Morph", "Reese", 0.0f, 1.0f, 0.50f, 0.01f, 1.0f, "" },
    { "reese_octave", "Reese Octave Shift", "Reese", -2.0f, 2.0f, 0.0f, 1.0f, 1.0f, "oct" },
    { "reese_attack", "Reese Attack", "Reese", 0.001f, 1.0f, 0.008f, 0.001f, 0.3f, "s" },
    { "reese_decay", "Reese Decay", "Reese", 0.01f, 3.0f, 0.45f, 0.01f, 0.35f, "s" },
    { "reese_sustain", "Reese Sustain", "Reese", 0.0f, 1.0f, 0.85f, 0.01f, 1.0f, "" },
    { "reese_release", "Reese Release", "Reese", 0.01f, 3.0f, 0.12f, 0.01f, 0.35f, "s" },

    // 808 Sub Voice (8)
    { "sub808_decay", "808 Sub Decay", "808 Sub", 0.05f, 4.0f, 0.85f, 0.01f, 0.4f, "s" },
    { "sub808_pitch_decay", "808 Pitch Decay", "808 Sub", 0.005f, 0.5f, 0.045f, 0.001f, 0.3f, "s" },
    { "sub808_drive", "808 Harmonic Drive", "808 Sub", 0.0f, 1.0f, 0.25f, 0.01f, 1.0f, "%" },
    { "sub808_glide", "808 Glide Time", "808 Sub", 0.0f, 0.5f, 0.03f, 0.001f, 0.35f, "s" },
    { "sub808_snap", "808 Transient Snap", "808 Sub", 0.0f, 1.0f, 0.35f, 0.01f, 1.0f, "%" },
    { "sub808_punch", "808 Pitch Drop Punch", "808 Sub", 0.0f, 48.0f, 24.0f, 0.1f, 1.0f, "st" },
    { "sub808_sub_level", "808 Master Sub Level", "808 Sub", 0.0f, 1.0f, 1.00f, 0.01f, 1.0f, "%" },
    { "sub808_tune", "808 Tuning", "808 Sub", -12.0f, 12.0f, 0.0f, 0.1f, 1.0f, "st" },

    // Liquid Verve Voice (8)
    { "verve_wt_pos", "Verve Wavetable Position", "Verve", 0.0f, 1.0f, 0.0f, 0.01f, 1.0f, "" },
    { "verve_cutoff", "Verve Ladder Cutoff", "Verve", 20.0f, 20000.0f, 2200.0f, 0.1f, 0.25f, "Hz" },
    { "verve_resonance", "Verve Ladder Resonance", "Verve", 0.0f, 4.0f, 2.0f, 0.01f, 1.0f, "" },
    { "verve_warp", "Verve Spectral Warp", "Verve", 0.0f, 1.0f, 0.0f, 0.01f, 1.0f, "" },
    { "verve_lfo_rate", "Verve Modulation Rate", "Verve", 0.05f, 20.0f, 0.8f, 0.01f, 0.4f, "Hz" },
    { "verve_lfo_depth", "Verve Modulation Depth", "Verve", 0.0f, 1.0f, 0.45f, 0.01f, 1.0f, "%" },
    { "verve_attack", "Verve Attack Time", "Verve", 0.005f, 2.0f, 0.08f, 0.001f, 0.35f, "s" },
    { "verve_release", "Verve Release Time", "Verve", 0.01f, 5.0f, 0.35f, 0.01f, 0.4f, "s" },

    // Master / Macros (4)
    { "master_cutoff", "Master Lowpass Cutoff", "Master", 20.0f, 20000.0f, 20000.0f, 0.1f, 0.25f, "Hz" },
    { "master_resonance", "Master Lowpass Resonance", "Master", 0.1f, 5.0f, 0.707f, 0.05f, 1.0f, "Q" },
    { "macro_1", "Macro 1 (Drop Energy)", "Macro", 0.0f, 1.0f, 0.0f, 0.01f, 1.0f, "%" },
    { "macro_2", "Macro 2 (Atmosphere)", "Macro", 0.0f, 1.0f, 0.0f, 0.01f, 1.0f, "%" }
};

int main()
{
    std::cout << "=== DSGNRG Phase 3 Explorer 2 Empirical Validation ===" << std::endl;
    int passed = 0;

    // 1. Parameter Schema Validation
    std::unordered_set<std::string> paramIds;
    for (int i = 0; i < 32; ++i)
    {
        const auto& p = kPhase3Parameters[i];
        assert(p.minVal < p.maxVal);
        assert(p.defaultVal >= p.minVal && p.defaultVal <= p.maxVal);
        assert(paramIds.find(p.id) == paramIds.end());
        paramIds.insert(p.id);
    }
    assert(paramIds.size() == 32);
    std::cout << "[PASS] 32 Parameters Validated: Uniqueness, Bounds, and Default Ranges verified." << std::endl;
    ++passed;

    // 2. LockFreeEventBus Single Thread
    DSGNRG::Core::LockFreeEventBus<DSGNRG::Core::RealtimeEvent, 1024> bus;
    assert(bus.isEmpty());
    assert(bus.size() == 0);

    for (size_t i = 0; i < 1024; ++i)
    {
        auto ev = DSGNRG::Core::RealtimeEvent::makeCV(static_cast<uint16_t>(i), static_cast<float>(i) * 0.1f, static_cast<int32_t>(i));
        bool ok = bus.push(ev);
        assert(ok);
    }
    assert(bus.size() == 1024);
    assert(!bus.push(DSGNRG::Core::RealtimeEvent::makeCV(9999, 1.0f))); // Full

    for (size_t i = 0; i < 1024; ++i)
    {
        DSGNRG::Core::RealtimeEvent ev;
        bool ok = bus.pop(ev);
        assert(ok);
        assert(ev.targetId == i);
        assert(std::abs(ev.payload.cv.value - static_cast<float>(i) * 0.1f) < 1e-4f);
    }
    assert(bus.isEmpty());
    assert(bus.size() == 0);
    std::cout << "[PASS] Single-thread FIFO integrity, capacity bounds, and push/pop verified." << std::endl;
    ++passed;

    // 3. Audio Thread Zero Allocation Invariant
    g_audioThreadAllocCount.store(0);
    {
        AudioThreadScope scope;
        for (int i = 0; i < 500; ++i)
        {
            bus.push(DSGNRG::Core::RealtimeEvent::makeMidi(0x90, 60, 100, 1, i));
        }
        size_t drained = bus.drain([](const DSGNRG::Core::RealtimeEvent& ev) {
            (void)ev;
        });
        assert(drained == 500);
        assert(bus.isEmpty());
    }
    assert(g_audioThreadAllocCount.load() == 0);
    std::cout << "[PASS] AudioThreadScope Zero Heap Allocation verified (0 allocations)." << std::endl;
    ++passed;

    // 4. Multi-Threaded SPSC Concurrency & Throughput
    constexpr size_t kNumTestEvents = 1000000;
    std::atomic<bool> producerDone{false};
    std::atomic<size_t> eventsReceived{0};
    std::atomic<bool> dataCorrupted{false};

    auto startClock = std::chrono::high_resolution_clock::now();

    std::thread producerThread([&]() {
        for (size_t i = 0; i < kNumTestEvents; ++i)
        {
            auto ev = DSGNRG::Core::RealtimeEvent::makeTrigger(static_cast<uint16_t>(i % 65536), static_cast<float>(i), 1, 0);
            while (!bus.push(ev))
            {
                std::this_thread::yield();
            }
        }
        producerDone.store(true, std::memory_order_release);
    });

    std::thread consumerThread([&]() {
        size_t expectedSeq = 0;
        DSGNRG::Core::RealtimeEvent ev;
        while (!producerDone.load(std::memory_order_acquire) || !bus.isEmpty())
        {
            if (bus.pop(ev))
            {
                if (ev.payload.trigger.intensity != static_cast<float>(expectedSeq))
                {
                    dataCorrupted.store(true);
                }
                ++expectedSeq;
                eventsReceived.fetch_add(1, std::memory_order_relaxed);
            }
            else
            {
                std::this_thread::yield();
            }
        }
    });

    producerThread.join();
    consumerThread.join();

    auto endClock = std::chrono::high_resolution_clock::now();
    double elapsedSec = std::chrono::duration<double>(endClock - startClock).count();
    double throughputOpsPerSec = static_cast<double>(kNumTestEvents) / elapsedSec;

    assert(!dataCorrupted.load());
    assert(eventsReceived.load() == kNumTestEvents);
    std::cout << "[PASS] Multi-threaded SPSC Concurrency Stress Test: 1,000,000 events transferred without loss or reordering." << std::endl;
    std::cout << "       Elapsed: " << elapsedSec << "s, Throughput: " << (throughputOpsPerSec / 1e6) << " Million events/sec." << std::endl;
    ++passed;

    std::cout << "\nALL " << passed << " EXPLORATION VERIFICATION ASSERTIONS PASSED UNANIMOUSLY!" << std::endl;
    return 0;
}
