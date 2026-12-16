#pragma once

#include <JuceHeader.h>
#include <array>
#include <atomic>

namespace DSGNRG::DSP
{

/**
 * Lock-free Single-Producer Single-Consumer (SPSC) Ring Buffer
 * for passing MIDI events from worker threads to the realtime audio thread.
 */
class LockFreeMidiQueue
{
public:
    static constexpr size_t QUEUE_CAPACITY = 2048;

    struct QueuedEvent
    {
        int sampleOffset = 0;
        uint8_t data[4] = { 0 };
        uint8_t size = 0;
    };

    LockFreeMidiQueue()
        : fifo(static_cast<int>(QUEUE_CAPACITY))
    {
    }

    /**
     * Producer: Call from non-realtime worker or GUI thread to queue a MIDI event.
     * Never blocks, thread-safe with pop().
     */
    bool push(const juce::MidiMessage& msg, int sampleOffset)
    {
        if (msg.getRawDataSize() > 4)
            return false; // Fits short MIDI 1.0 messages (Note On/Off, CC, PitchBend)

        int start1, size1, start2, size2;
        fifo.prepareToWrite(1, start1, size1, start2, size2);

        if (size1 + size2 < 1)
            return false; // Queue full

        auto writeIndex = start1;
        events[writeIndex].sampleOffset = sampleOffset;
        events[writeIndex].size = static_cast<uint8_t>(msg.getRawDataSize());
        std::memcpy(events[writeIndex].data, msg.getRawData(), events[writeIndex].size);

        fifo.finishedWrite(1);
        return true;
    }

    /**
     * Consumer: Call ONLY from processBlock() realtime audio thread.
     * Zero memory allocation, lock-free extraction.
     */
    void drainInto(juce::MidiBuffer& destBuffer, int numSamples)
    {
        int start1, size1, start2, size2;
        int numAvailable = fifo.getNumReady();
        if (numAvailable <= 0)
            return;

        fifo.prepareToRead(numAvailable, start1, size1, start2, size2);

        auto copyEvents = [&](int startIdx, int count)
        {
            for (int i = 0; i < count; ++i)
            {
                const auto& item = events[startIdx + i];
                int samplePos = juce::jlimit(0, numSamples - 1, item.sampleOffset);
                destBuffer.addEvent(item.data, item.size, samplePos);
            }
        };

        if (size1 > 0)
            copyEvents(start1, size1);
        if (size2 > 0)
            copyEvents(start2, size2);

        fifo.finishedRead(size1 + size2);
    }

    /**
     * Discards all queued events directly on the audio thread without touching a MidiBuffer.
     */
    void discardAll() noexcept
    {
        const int numAvailable = fifo.getNumReady();
        if (numAvailable > 0)
            fifo.finishedRead(numAvailable);
    }

    void reset()
    {
        fifo.reset();
    }

private:
    alignas(64) juce::AbstractFifo fifo;
    alignas(64) std::array<QueuedEvent, QUEUE_CAPACITY> events;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(LockFreeMidiQueue)
};

} // namespace DSGNRG::DSP
