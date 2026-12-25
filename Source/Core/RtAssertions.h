#pragma once

#include <JuceHeader.h>
#include <array>
#include <atomic>
#include <cstdint>
#include <memory>

namespace DSGNRG::Core
{

/**
 * ARCH-P12-002: Debug Real-Time Thread Boundary Assertions.
 * Catches accidental Message Thread <-> Audio Thread crossings in Debug builds
 * without false-firing in headless offline CTest/CLI renders where no MessageManager runs.
 */
inline void assertNotMessageThreadInRt() noexcept
{
#if JUCE_DEBUG
    if (auto* mm = juce::MessageManager::getInstanceWithoutCreating())
    {
        jassert(!mm->isThisTheMessageThread());
    }
#endif
}

inline void assertMessageThreadInUi() noexcept
{
#if JUCE_DEBUG
    if (auto* mm = juce::MessageManager::getInstanceWithoutCreating())
    {
        jassert(mm->isThisTheMessageThread());
    }
#endif
}

#define NEUROMOD_ASSERT_AUDIO_THREAD()   ::DSGNRG::Core::assertNotMessageThreadInRt()
#define NEUROMOD_ASSERT_MESSAGE_THREAD() ::DSGNRG::Core::assertMessageThreadInUi()

/**
 * ARCH-P12-002: Lock-Free "Shadow Copy" Triple-Buffer Snapshot Slot.
 *
 * Threading Contract:
 *  - Producer (Message / Background Thread): Builds an immutable T snapshot and calls
 *    publish(T&&). Old snapshots are overwritten/destroyed strictly on the producer thread.
 *  - Consumer (Real-Time Audio Thread): Calls getActiveForAudioThread() at the top of
 *    processBlock(). Zero locks, zero heap allocations, zero frees on the audio thread!
 */
template <typename SnapshotT>
class ShadowCopySlot
{
public:
    ShadowCopySlot() noexcept = default;

    /** Producer thread (Message/Background): publishes a brand-new immutable snapshot. */
    void publish(SnapshotT nextSnapshot)
    {
        slots[writerSlot] = std::move(nextSnapshot);
        writerSlot = middleAndDirty.exchange(
            static_cast<uint8_t>(writerSlot | 0x80u),
            std::memory_order_acq_rel) & 0x03u;
    }

    /** Consumer thread (RT Audio Thread): wait-free swap to latest snapshot if dirty. */
    const SnapshotT& acquireForAudioThread() noexcept
    {
        const uint8_t mid = middleAndDirty.load(std::memory_order_acquire);
        if ((mid & 0x80u) != 0u)
        {
            const uint8_t swapped = middleAndDirty.exchange(
                static_cast<uint8_t>(readerSlot & 0x03u),
                std::memory_order_acq_rel);
            readerSlot = static_cast<uint8_t>(swapped & 0x03u);
        }
        return slots[readerSlot];
    }

    /** Consumer thread (RT Audio Thread): read current snapshot without swapping. */
    const SnapshotT& current() const noexcept
    {
        return slots[readerSlot];
    }

private:
    std::array<SnapshotT, 3> slots{};
    alignas(64) std::atomic<uint8_t> middleAndDirty{ 1u };
    uint8_t writerSlot{ 2u };
    uint8_t readerSlot{ 0u };
};

} // namespace DSGNRG::Core
