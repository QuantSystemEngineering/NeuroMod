#pragma once

#include <atomic>
#include <array>
#include <cstddef>
#include <cstdint>
#include <type_traits>
#include <utility>

namespace DSGNRG::Core {

enum class RealtimeEventType : uint8_t
{
    None = 0,
    CV,             ///< Continuous control voltage / modulation value [-1.0f .. +1.0f]
    Midi,           ///< Short MIDI 1.0 message (Note On/Off, CC, PitchBend)
    Parameter,      ///< Direct parameter automation value update
    Trigger,        ///< Transient pulse (e.g. Kick sidechain ducking, envelope re-trigger)
    Gate            ///< Binary gate on/off state
};

struct alignas(16) RealtimeEvent
{
    RealtimeEventType type = RealtimeEventType::None;
    uint8_t channel = 0;        ///< MIDI channel (1-16) or module sub-bus index
    uint16_t targetId = 0;      ///< Target Parameter ID hash, ModDestination enum, or voice index
    int32_t sampleOffset = 0;   ///< Sample offset within the current audio processing block

    union Payload
    {
        struct {
            float value;        ///< Primary CV value [-1.0f .. +1.0f] or [0.0f .. 1.0f]
            float aux;          ///< Auxiliary CV / secondary parameter value
        } cv;

        struct {
            uint8_t status;     ///< MIDI Status byte (0x90 Note On, 0x80 Note Off, 0xB0 CC)
            uint8_t data1;      ///< Note number or CC controller number
            uint8_t data2;      ///< Velocity or CC value
            uint8_t reserved;
            float detuneFloat;  ///< High-precision microtonal detune or pitch bend
        } midi;

        struct {
            float value;
            uint32_t tag;
        } param;

        struct {
            float intensity;    ///< Trigger strength / velocity [0.0f .. 1.0f]
            uint32_t chokeGroup;///< Drum choke group or voice mask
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

static_assert(std::is_trivially_copyable<RealtimeEvent>::value, "RealtimeEvent must be trivially copyable for real-time safety");
static_assert(sizeof(RealtimeEvent) <= 32, "RealtimeEvent size must not exceed 32 bytes to ensure cache locality");

/**
 * High-performance Single-Producer Single-Consumer (SPSC) Lock-Free Event Bus.
 * Pure C++17, zero heap allocations, zero blocking dependencies.
 */
template <typename T = RealtimeEvent, size_t Capacity = 1024>
class LockFreeEventBus
{
    static_assert((Capacity & (Capacity - 1)) == 0, "Capacity must be a power of two");
    static_assert(Capacity >= 2, "Capacity must be at least 2");
    static_assert(std::is_trivially_copyable<T>::value, "T must be trivially copyable");

public:
    LockFreeEventBus() noexcept : head_(0), tail_(0) {}
    ~LockFreeEventBus() = default;

    LockFreeEventBus(const LockFreeEventBus&) = delete;
    LockFreeEventBus& operator=(const LockFreeEventBus&) = delete;
    LockFreeEventBus(LockFreeEventBus&&) = delete;
    LockFreeEventBus& operator=(LockFreeEventBus&&) = delete;

    /**
     * Pushes an item into the bus. Thread-safe for single producer.
     * Returns false if bus is full.
     */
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

    /**
     * Pops an item from the bus. Thread-safe for single consumer.
     * Returns false if bus is empty.
     */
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
