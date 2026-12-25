#pragma once

#include <JuceHeader.h>
#include <array>
#include <atomic>
#include <cstdio>
#include <cstdlib>
#include <deque>
#include <fstream>
#include <mutex>

namespace NeuroModV3
{

enum class RtEventType : uint16_t
{
    MidiNoteOn = 1,
    MidiNoteOff = 2,
    TransportStart = 3,
    TransportStop = 4,
    SynthActive = 5,
    AudioUnderrun = 6
};

/**
 * Fixed-size POD struct pushed from the RT audio thread into a lock-free SPSC ring buffer.
 * Zero heap allocations, zero locks.
 */
struct RtTraceEvent
{
    int64_t timestampMs{0};
    RtEventType type{RtEventType::MidiNoteOn};
    int16_t channel{0};
    int16_t data1{0};   // e.g. MIDI note number
    int16_t data2{0};   // e.g. velocity or plugin tag
    float value{0.0f};  // e.g. peak level
};

struct DiagnosticLogEntry
{
    uint64_t seq{0};
    int64_t timestampMs{0};
    juce::String level;
    juce::String subsystem;
    juce::String message;
};

/**
 * RuntimeDiagnosticsLogger — Live flight recorder + rolling FileLogger for NeuroMod v3.
 *
 * - Audio thread: calls pushRtEvent() (lock-free, zero-alloc juce::AbstractFifo).
 * - Message/MCP threads: calls log() (writes to rolling %APPDATA%/NeuroMod v3/logs/session.log
 *   + OutputDebugString/DBG + 500-entry circular flight-recorder buffer).
 * - Timer (15 Hz on Message Thread): calls drainRtEvents() to flush RT events to log & disk.
 */
class RuntimeDiagnosticsLogger
{
public:
    static constexpr int kRtRingCapacity = 2048;
    static constexpr size_t kMaxHistory = 500;

    static RuntimeDiagnosticsLogger& getInstance()
    {
        static RuntimeDiagnosticsLogger instance;
        return instance;
    }

    void initialise()
    {
        const std::lock_guard<std::mutex> lock(logMutex);
        if (fileLogger != nullptr)
            return;

        auto logDir = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
                          .getChildFile("NeuroMod v3")
                          .getChildFile("logs");
        logDir.createDirectory();
        logFile = logDir.getChildFile("session.log");
        fileLogger = std::make_unique<juce::FileLogger>(
            logFile,
            "=== NeuroMod v3 Runtime Diagnostics Session ===",
            4 * 1024 * 1024);

        // Workspace daw_debug.log mirror for live Antigravity agent monitoring
        juce::String mirrorPath;
        if (const char* envPath = std::getenv("NEUROMOD_RUNTIME_LOG"))
            mirrorPath = juce::String::fromUTF8(envPath).trim();
        else
            mirrorPath = juce::File::getCurrentWorkingDirectory().getChildFile("daw_debug.log").getFullPathName();

        if (mirrorPath.isNotEmpty())
        {
            runtimeLogFile = juce::File(mirrorPath);
            runtimeLogStream.open(runtimeLogFile.getFullPathName().toStdString(), std::ios::out | std::ios::app);
            if (runtimeLogStream.is_open())
            {
                runtimeLogStream << "\n=== NeuroMod v3 Live Runtime Log Started ("
                                 << juce::Time::getCurrentTime().toString(true, true, true, true).toStdString()
                                 << ") ===\n";
                runtimeLogStream.flush();
            }
        }
    }

    void shutdown()
    {
        drainRtEvents();
        const std::lock_guard<std::mutex> lock(logMutex);
        if (runtimeLogStream.is_open())
        {
            runtimeLogStream.flush();
            runtimeLogStream.close();
        }
        fileLogger.reset();
    }

    juce::String getLogFilePath() const
    {
        const std::lock_guard<std::mutex> lock(logMutex);
        return logFile.getFullPathName();
    }

    /**
     * 100% Real-Time Audio Thread Safe (Wait-Free MPSC): zero heap allocations, zero blocking locks.
     */
    void pushRtEvent(RtEventType type, int16_t channel, int16_t data1, int16_t data2, float value = 0.0f) noexcept
    {
        if (rtWriteFlag.test_and_set(std::memory_order_acquire))
        {
            rtDroppedCount.fetch_add(1, std::memory_order_relaxed);
            return;
        }
        int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
        rtFifo.prepareToWrite(1, start1, size1, start2, size2);
        if (size1 > 0)
        {
            auto& slot = rtRing[static_cast<size_t>(start1)];
            slot.timestampMs = juce::Time::currentTimeMillis();
            slot.type = type;
            slot.channel = channel;
            slot.data1 = data1;
            slot.data2 = data2;
            slot.value = value;
            rtFifo.finishedWrite(1);
        }
        else
        {
            rtDroppedCount.fetch_add(1, std::memory_order_relaxed);
        }
        rtWriteFlag.clear(std::memory_order_release);
    }

    /**
     * Message/Control thread structured logging. Never call from audio thread.
     */
    void log(const juce::String& level, const juce::String& subsystem, const juce::String& message)
    {
        const int64_t nowMs = juce::Time::currentTimeMillis();
        const juce::String formatted = "[" + juce::Time(nowMs).formatted("%H:%M:%S")
                                     + "." + juce::String(static_cast<int>(nowMs % 1000)).paddedLeft('0', 3)
                                     + "] [" + level + "] [" + subsystem + "] " + message;

        const std::lock_guard<std::mutex> lock(logMutex);
        DiagnosticLogEntry entry;
        entry.seq = ++nextSeq;
        entry.timestampMs = nowMs;
        entry.level = level;
        entry.subsystem = subsystem;
        entry.message = message;

        history.push_back(std::move(entry));
        while (history.size() > kMaxHistory)
            history.pop_front();

        if (fileLogger != nullptr)
            fileLogger->logMessage(formatted);

        // Unbuffered workspace runtime.log + stderr flush for live Antigravity background monitoring
        const std::string utf8 = formatted.toStdString();
        if (runtimeLogStream.is_open())
        {
            runtimeLogStream << utf8 << '\n';
            runtimeLogStream.flush();
        }
        std::fprintf(stderr, "%s\n", utf8.c_str());
        std::fflush(stderr);

        DBG(formatted);
    }

    /**
     * Drains pending RT audio/MIDI trace events onto the Message Thread and writes them to the log.
     */
    void drainRtEvents(int maxPerTick = 64)
    {
        const int ready = std::min(maxPerTick, rtFifo.getNumReady());
        if (ready <= 0)
            return;

        int start1 = 0, size1 = 0, start2 = 0, size2 = 0;
        rtFifo.prepareToRead(ready, start1, size1, start2, size2);

        auto formatOne = [this](const RtTraceEvent& ev)
        {
            juce::String msg;
            switch (ev.type)
            {
                case RtEventType::MidiNoteOn:
                    msg = "MIDI NoteOn ch=" + juce::String(ev.channel)
                        + " pitch=" + juce::String(ev.data1)
                        + " vel=" + juce::String(ev.data2)
                        + " plugin=" + juce::String(ev.value, 0);
                    break;
                case RtEventType::MidiNoteOff:
                    msg = "MIDI NoteOff ch=" + juce::String(ev.channel)
                        + " pitch=" + juce::String(ev.data1);
                    break;
                case RtEventType::TransportStart:
                    msg = "RT Transport PLAY (pluginTag=" + juce::String(ev.data2) + ")";
                    break;
                case RtEventType::TransportStop:
                    msg = "RT Transport STOP (pluginTag=" + juce::String(ev.data2) + ")";
                    break;
                case RtEventType::SynthActive:
                    msg = "Synth audio active pluginTag=" + juce::String(ev.data2)
                        + " peak=" + juce::String(ev.value, 3);
                    break;
                case RtEventType::AudioUnderrun:
                    msg = "Audio underrun detected";
                    break;
            }
            log("RT", "AudioThread", msg);
        };

        for (int i = 0; i < size1; ++i)
            formatOne(rtRing[static_cast<size_t>(start1 + i)]);
        for (int i = 0; i < size2; ++i)
            formatOne(rtRing[static_cast<size_t>(start2 + i)]);

        rtFifo.finishedRead(size1 + size2);

        const uint64_t dropped = rtDroppedCount.exchange(0, std::memory_order_relaxed);
        if (dropped > 0)
            log("WARN", "AudioThread", "Dropped " + juce::String(dropped) + " RT trace events (ring full)");
    }

    juce::var getRecentEventsJson(int limit = 100, const juce::String& subsystemFilter = {}) const
    {
        const std::lock_guard<std::mutex> lock(logMutex);
        const int clampedLimit = std::clamp(limit, 1, static_cast<int>(kMaxHistory));

        juce::Array<juce::var> eventsArr;
        int matched = 0;
        for (auto it = history.rbegin(); it != history.rend() && matched < clampedLimit; ++it)
        {
            if (subsystemFilter.isNotEmpty() && !it->subsystem.equalsIgnoreCase(subsystemFilter))
                continue;
            auto* obj = new juce::DynamicObject();
            obj->setProperty("seq", static_cast<int64_t>(it->seq));
            obj->setProperty("timestampMs", it->timestampMs);
            obj->setProperty("time", juce::Time(it->timestampMs).formatted("%H:%M:%S"));
            obj->setProperty("level", it->level);
            obj->setProperty("subsystem", it->subsystem);
            obj->setProperty("message", it->message);
            eventsArr.add(juce::var(obj));
            ++matched;
        }

        // Reverse so oldest -> newest in returned array
        for (int i = 0, j = eventsArr.size() - 1; i < j; ++i, --j)
            eventsArr.swap(i, j);

        auto* root = new juce::DynamicObject();
        root->setProperty("logFile", logFile.getFullPathName());
        root->setProperty("totalBuffered", static_cast<int>(history.size()));
        root->setProperty("events", eventsArr);
        return juce::var(root);
    }

    void clearHistory()
    {
        const std::lock_guard<std::mutex> lock(logMutex);
        history.clear();
    }

private:
    RuntimeDiagnosticsLogger() = default;
    ~RuntimeDiagnosticsLogger() = default;

    juce::AbstractFifo rtFifo{kRtRingCapacity};
    std::array<RtTraceEvent, kRtRingCapacity> rtRing{};
    std::atomic_flag rtWriteFlag = ATOMIC_FLAG_INIT;
    std::atomic<uint64_t> rtDroppedCount{0};

    mutable std::mutex logMutex;
    std::unique_ptr<juce::FileLogger> fileLogger;
    juce::File logFile;
    juce::File runtimeLogFile;
    std::ofstream runtimeLogStream;
    std::deque<DiagnosticLogEntry> history;
    uint64_t nextSeq{0};
};

} // namespace NeuroModV3
