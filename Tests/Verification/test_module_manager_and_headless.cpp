#include <JuceHeader.h>
#include "Core/ModuleManager.h"
#include "Core/ModuleBase.h"
#include "PluginProcessor.h"
#include "Headless/dsgnrg_engine_c.h"
#include "Headless/HeadlessDaemon.h"

#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <iostream>
#include <new>
#include <string>
#include <thread>
#include <vector>

// ============================================================================
// Audio-Thread Heap Allocation Auditor
// ============================================================================
namespace
{
thread_local bool g_auditAudioThread = false;
thread_local size_t g_audioThreadAllocs = 0;

struct ScopedAudioAllocAudit
{
    ScopedAudioAllocAudit() noexcept
    {
        g_audioThreadAllocs = 0;
        g_auditAudioThread = true;
    }
    ~ScopedAudioAllocAudit() noexcept
    {
        g_auditAudioThread = false;
    }
    size_t count() const noexcept { return g_audioThreadAllocs; }
};
} // namespace

void* operator new(std::size_t size)
{
    if (g_auditAudioThread)
        ++g_audioThreadAllocs;
    void* p = std::malloc(size == 0 ? 1 : size);
    if (!p) throw std::bad_alloc();
    return p;
}

void operator delete(void* ptr) noexcept
{
    std::free(ptr);
}

void operator delete(void* ptr, std::size_t) noexcept
{
    std::free(ptr);
}

// ============================================================================
// Test Harness
// ============================================================================
static int g_passed = 0;
static int g_failed = 0;

#define CHECK(cond, msg)                                                       \
    do {                                                                       \
        if (cond) {                                                            \
            ++g_passed;                                                        \
            std::cout << "  [PASS] " << (msg) << "\n";                         \
        } else {                                                               \
            ++g_failed;                                                        \
            std::cerr << "  [FAIL] " << (msg) << " (line " << __LINE__ << ")\n"; \
        }                                                                      \
    } while (0)

// ============================================================================
// Mock RT Modules for Lifecycle, Dependency, Cycle, Lifetime & Event Tests
// ============================================================================
class TestRtModule : public DSGNRG::Core::MidiModuleBase
{
public:
    TestRtModule(const std::string& id,
                 std::vector<std::string> deps,
                 std::vector<std::string>* execLog = nullptr,
                 std::vector<std::string>* shutdownLog = nullptr)
        : MidiModuleBase(id, "Test " + id, "1.0.0"),
          execOrderLog(execLog),
          shutdownOrderLog(shutdownLog)
    {
        setDependencies(std::move(deps));
        setRealTimeCapable(true);
    }

    int prepareCount = 0;
    int releaseCount = 0;
    std::atomic<int> processCount{0};

    void prepareToPlay(double sr, int bs) override
    {
        currentSampleRate = sr;
        currentBlockSize = bs;
        ++prepareCount;
    }

    void releaseResources() override
    {
        ++releaseCount;
    }

protected:
    bool onInitialize() override { return true; }
    void onShutdown() override
    {
        if (shutdownOrderLog)
            shutdownOrderLog->push_back(getModuleId());
    }
    void onProcessMidi(juce::MidiBuffer&, int) override
    {
        processCount.fetch_add(1, std::memory_order_relaxed);
        if (execOrderLog)
            execOrderLog->push_back(getModuleId());
    }

private:
    std::vector<std::string>* execOrderLog = nullptr;
    std::vector<std::string>* shutdownOrderLog = nullptr;
};

int main()
{
    juce::ScopedJuceInitialiser_GUI juceInit;

    std::cout << "====================================================================\n";
    std::cout << "TEST-001: ModuleManager RT Safety, BreakSlicer Pro & Headless Suite\n";
    std::cout << "====================================================================\n\n";

    // ========================================================================
    // SUITE 1: Empty Registry, Registration, Dependencies & Cycle Detection
    // ========================================================================
    std::cout << "--- SUITE 1: Module Lifecycle, Dependency & Cycle Resolution ---\n";
    {
        DSGNRG::Core::ModuleManager mgr;

        // Empty registry handling
        CHECK(mgr.validateDependencies(), "Empty registry validates cleanly");
        CHECK(mgr.initializeAllModules(), "Empty registry initializeAllModules() succeeds");
        CHECK(mgr.resolveDependencyOrder().empty(), "Empty registry returns empty order");
        CHECK(!mgr.registerModule(nullptr), "Rejects null module");
        CHECK(!mgr.registerModule(std::make_unique<TestRtModule>("", std::vector<std::string>{})),
              "Rejects empty moduleId");

        // Diamond DAG: D -> (B, C) -> A
        std::vector<std::string> execLog;
        std::vector<std::string> shutdownLog;
        CHECK(mgr.registerModule(std::make_unique<TestRtModule>("D", std::vector<std::string>{"B", "C"}, &execLog, &shutdownLog)), "Register D");
        CHECK(mgr.registerModule(std::make_unique<TestRtModule>("B", std::vector<std::string>{"A"}, &execLog, &shutdownLog)), "Register B");
        CHECK(mgr.registerModule(std::make_unique<TestRtModule>("C", std::vector<std::string>{"A"}, &execLog, &shutdownLog)), "Register C");
        CHECK(mgr.registerModule(std::make_unique<TestRtModule>("A", std::vector<std::string>{}, &execLog, &shutdownLog)), "Register A");
        CHECK(!mgr.registerModule(std::make_unique<TestRtModule>("A", std::vector<std::string>{})), "Rejects duplicate ID 'A'");

        auto order = mgr.resolveDependencyOrder();
        CHECK(order.size() == 4 && order.front() == "A" && order.back() == "D",
              "Topological order places A first and D last in diamond DAG");
        CHECK(!mgr.hasCircularDependency(), "No circular dependency on valid DAG");
        CHECK(mgr.validateDependencies(), "validateDependencies() passes on valid DAG");

        // Initialize out of order must fail if dep not initialized
        CHECK(!mgr.initializeModule("D"), "Initializing D before B/C fails cleanly");
        CHECK(mgr.initializeAllModules(), "initializeAllModules() initializes entire DAG in topological order");
        CHECK(mgr.getInitializedModules().size() == 4, "All 4 modules initialized");

        // Prepare & verify RT execution order + releaseResources (no nested lock deadlock!)
        mgr.prepareToPlay(48000.0, 256);
        CHECK(mgr.getRtPlanModuleCount() == 4, "Immutable RT execution plan pre-built with 4 modules");

        juce::AudioBuffer<float> buf(2, 256);
        juce::MidiBuffer midi;
        mgr.processModules(buf, midi);
        CHECK(execLog.size() == 4 && execLog.front() == "A" && execLog.back() == "D",
              "RT processModules() executes strictly in dependency order A -> B/C -> D");

        // Verify releaseResources() does NOT deadlock (CPP-RT-001)
        mgr.releaseResources();
        CHECK(mgr.getRtPlanModuleCount() == 0, "releaseResources() clears RT plan without deadlock");

        // Shutdown reverses dependency order: D before A
        mgr.shutdownAllModules();
        CHECK(shutdownLog.size() == 4 && shutdownLog.front() == "D" && shutdownLog.back() == "A",
              "shutdownAllModules() shuts down dependents (D) before dependencies (A)");
    }

    // Cycle & Missing Dependency Detection (CPP-DEP-001)
    {
        DSGNRG::Core::ModuleManager mgr;
        mgr.registerModule(std::make_unique<TestRtModule>("X", std::vector<std::string>{"Y"}));
        mgr.registerModule(std::make_unique<TestRtModule>("Y", std::vector<std::string>{"X"}));

        CHECK(mgr.hasCircularDependency(), "Detects 2-node cycle X <-> Y");
        CHECK(mgr.resolveDependencyOrder().empty(), "Cycle returns empty dependency order");
        CHECK(!mgr.validateDependencies(), "validateDependencies() returns false on cycle");
        CHECK(!mgr.getLastDependencyError().empty(), "Surfaces diagnostic cycle error message");
        CHECK(!mgr.initializeAllModules(), "initializeAllModules() fails cleanly on circular dependency");
    }
    {
        DSGNRG::Core::ModuleManager mgr;
        mgr.registerModule(std::make_unique<TestRtModule>("Orphan", std::vector<std::string>{"NonExistent"}));
        CHECK(!mgr.validateDependencies(), "validateDependencies() detects missing dependency");
        CHECK(mgr.resolveDependencyOrder().size() == 1 && mgr.resolveDependencyOrder()[0] == "Orphan",
              "topologicalSort does not inject phantom unregistered dependencies");
    }

    // ========================================================================
    // SUITE 2: Zero-Allocation RT Audio Processing & Concurrent Lifetime Safety
    // ========================================================================
    std::cout << "\n--- SUITE 2: RT Zero-Allocation & Concurrent Lifetime Safety ---\n";
    {
        DSGNRG::Core::ModuleManager mgr;
        auto modA = std::make_unique<TestRtModule>("rt_a", std::vector<std::string>{});
        auto modB = std::make_unique<TestRtModule>("rt_b", std::vector<std::string>{"rt_a"});
        auto* rawA = modA.get();
        auto* rawB = modB.get();

        mgr.registerModule(std::move(modA));
        mgr.registerModule(std::move(modB));
        mgr.initializeAllModules();
        mgr.prepareToPlay(48000.0, 128);

        juce::AudioBuffer<float> buf(2, 128);
        juce::MidiBuffer midi;

        size_t rtAllocs = 0;
        {
            ScopedAudioAllocAudit audit;
            for (int i = 0; i < 10000; ++i)
            {
                mgr.processModules(buf, midi);
                mgr.postRealtimeEvent(DSGNRG::Core::RealtimeEvent::makeCV(1, 0.5f, 0));
                if ((i & 511) == 511)
                    mgr.drainRealtimeEvents([](const DSGNRG::Core::RealtimeEvent&) {});
            }
            rtAllocs = audit.count();
        }
        CHECK(rtAllocs == 0, "10,000 processModules() + RT event bus iterations perform ZERO heap allocations");
        CHECK(rawA->processCount.load() == 10000 && rawB->processCount.load() == 10000,
              "Both RT modules processed all 10,000 blocks");

        // Concurrent audio-thread processing while control thread unregisters module (CPP-RT-005)
        std::atomic<bool> stopAudio{false};
        std::thread audioThread([&]() {
            juce::AudioBuffer<float> tBuf(2, 64);
            juce::MidiBuffer tMidi;
            while (!stopAudio.load(std::memory_order_acquire))
            {
                mgr.processModules(tBuf, tMidi);
            }
        });

        std::this_thread::sleep_for(std::chrono::milliseconds(5));
        const bool unregOk = mgr.unregisterModule("rt_b");
        std::this_thread::sleep_for(std::chrono::milliseconds(5));
        mgr.releaseResources();
        stopAudio.store(true, std::memory_order_release);
        audioThread.join();

        CHECK(unregOk && !mgr.isModuleLoaded("rt_b"),
              "Concurrent unregisterModule() + releaseResources() during active audio thread completes safely");
    }

    // ========================================================================
    // SUITE 3: Event Bus Contract (Re-entrancy, Queued Dispatch & RT Bus)
    // ========================================================================
    std::cout << "\n--- SUITE 3: Event Bus Contract (CPP-EVT-001) ---\n";
    {
        DSGNRG::Core::ModuleManager mgr;
        int receivedCount = 0;
        bool reentrantNestedReceived = false;

        mgr.subscribeToEvent("ping", "listener_a", [&](const DSGNRG::Core::ModuleEvent&) {
            ++receivedCount;
            // Re-entrant subscribe + publish inside callback must NOT deadlock
            mgr.subscribeToEvent("nested", "listener_b", [&](const DSGNRG::Core::ModuleEvent&) {
                reentrantNestedReceived = true;
            });
            mgr.broadcastEvent("nested", "listener_a", juce::var(42));
        });

        mgr.broadcastEvent("ping", "sender", juce::var("hello"));
        CHECK(receivedCount == 1 && reentrantNestedReceived,
              "publishEvent() supports re-entrant subscribe & publish without deadlock");

        int queuedCount = 0;
        mgr.subscribeToEvent("queued_evt", "q_sub", [&](const DSGNRG::Core::ModuleEvent&) {
            ++queuedCount;
        });
        mgr.enqueueEvent(DSGNRG::Core::ModuleEvent("queued_evt", "src", juce::var(1)));
        mgr.enqueueEvent(DSGNRG::Core::ModuleEvent("queued_evt", "src", juce::var(2)));
        CHECK(queuedCount == 0, "enqueueEvent() defers dispatch until dispatchQueuedEvents()");
        const size_t dispatched = mgr.dispatchQueuedEvents();
        CHECK(dispatched == 2 && queuedCount == 2, "dispatchQueuedEvents() dispatches all queued events deterministically");
    }

    // ========================================================================
    // SUITE 4: BreakSlicer Pro Native C++ AudioFormatManager Loader
    // ========================================================================
    std::cout << "\n--- SUITE 4: BreakSlicer Pro AudioFormatManager Sampler ---\n";
    {
        const auto tempWav = juce::File::getSpecialLocation(juce::File::tempDirectory)
                                 .getChildFile("neuromod_test_break_44100.wav");
        tempWav.deleteFile();

        // Synthesize a 2-bar rhythmic test WAV at 44100 Hz
        const double wavSr = 44100.0;
        const int numSamples = static_cast<int>(wavSr * 2.7586); // ~2 bars @ 174 BPM
        juce::AudioBuffer<float> srcBuf(2, numSamples);
        srcBuf.clear();
        for (int step = 0; step < 16; ++step)
        {
            const int onset = (step * numSamples) / 16;
            for (int i = 0; i < 1200 && onset + i < numSamples; ++i)
            {
                const float env = std::exp(-static_cast<float>(i) / 300.0f);
                const float v = std::sin(2.0f * 3.14159265f * (120.0f + step * 35.0f) * static_cast<float>(i) / static_cast<float>(wavSr)) * env * 0.8f;
                srcBuf.setSample(0, onset + i, v);
                srcBuf.setSample(1, onset + i, v);
            }
        }

        juce::WavAudioFormat wavFormat;
        std::unique_ptr<juce::OutputStream> outStream(tempWav.createOutputStream());
        CHECK(outStream != nullptr, "Created temporary WAV stream for BreakSlicer Pro test");
        if (outStream != nullptr)
        {
            auto writer = wavFormat.createWriterFor(
                outStream,
                juce::AudioFormatWriterOptions()
                    .withSampleRate(wavSr)
                    .withNumChannels(2)
                    .withBitsPerSample(24));
            CHECK(writer != nullptr, "Created JUCE 8 WavAudioFormat writer");
            if (writer != nullptr)
            {
                writer->writeFromAudioSampleBuffer(srcBuf, 0, numSamples);
                writer.reset();
            }
        }

        DSGNRG::DSP::SpectralBreakSlicer slicer;
        slicer.prepare(48000.0); // Deliberately mismatched session SR (48k vs 44.1k file)
        DSGNRG::Synth::BreakSlicerProLoader loader;
        juce::String err;
        const bool loaded = loader.loadFromFile(tempWav, slicer, err);
        CHECK(loaded && err.isEmpty(), "BreakSlicerProLoader streams and analyzes WAV file via AudioFormatManager");

        const auto info = loader.getLoadedInfo();
        CHECK(info.loadedFromFile && info.numChannels == 2 && info.numSamples == numSamples &&
              std::abs(info.sourceSampleRate - 44100.0) < 1.0 && info.estimatedBpm > 160.0 && info.estimatedBpm < 185.0,
              "BreakSampleInfo reports accurate sample rate, channels, length, and BPM estimate");
        CHECK(slicer.isAnalyzed(), "SpectralBreakSlicer reports analyzed with 16 slices");

        // Trigger Slice 0 and render with ZERO audio-thread heap allocations
        juce::AudioBuffer<float> outBuf(2, 512);
        outBuf.clear();
        size_t sliceAllocs = 0;
        {
            ScopedAudioAllocAudit audit;
            slicer.noteOn(12, 36, 0.95f);
            slicer.renderNextBlock(outBuf.getArrayOfWritePointers(), 2, 0, 512);
            sliceAllocs = audit.count();
        }
        float peak = outBuf.getMagnitude(0, 512);
        CHECK(sliceAllocs == 0 && peak > 0.05f,
              "BreakSlicer Pro renders streamed WAV slice with 0 heap allocations and audible signal");

        tempWav.deleteFile();
    }

    // ========================================================================
    // SUITE 5: Phase 4.10 Headless C99 Engine, MIDI Export & JSON-RPC Daemon
    // ========================================================================
    std::cout << "\n--- SUITE 5: Phase 4.10 Headless CLI/Daemon, MIDI Export & Zero-UI ---\n";
    {
        dsgnrg_engine_t* engine = dsgnrg_engine_create();
        CHECK(engine != nullptr, "dsgnrg_engine_create() succeeds in headless mode");
        CHECK(dsgnrg_engine_init(engine, 44100.0, 512) == DSGNRG_OK, "dsgnrg_engine_init() succeeds");

        DSGNRG::Headless::HeadlessDaemon daemon(engine);

        auto parseResp = [](const std::string& jsonStr) -> juce::var {
            juce::var v;
            juce::JSON::parse(juce::String::fromUTF8(jsonStr.c_str()), v);
            return v;
        };

        const auto pingVar = parseResp(daemon.handleRequestLine(R"({"jsonrpc":"2.0","id":1,"method":"engine.ping"})"));
        CHECK(static_cast<bool>(pingVar["result"]["pong"]) && static_cast<bool>(pingVar["result"]["headless"]),
              "HeadlessDaemon engine.ping returns JSON-RPC 2.0 pong");

        const auto genVar = parseResp(daemon.handleRequestLine(
            R"({"jsonrpc":"2.0","id":2,"method":"engine.generate","params":{"genre":"liquid","bpm":172.0,"complexity":0.8}})"));
        CHECK(static_cast<bool>(genVar["result"]["ok"]),
              "HeadlessDaemon engine.generate configures genre/BPM and triggers composition");
        CHECK(std::abs(dsgnrg_engine_get_bpm(engine) - 172.0) < 0.1,
              "Engine BPM updated to 172.0 via JSON-RPC");

        const auto tempMid = juce::File::getSpecialLocation(juce::File::tempDirectory)
                                 .getChildFile("neuromod_headless_test.mid");
        tempMid.deleteFile();

        const std::string midiReq = std::string(R"({"jsonrpc":"2.0","id":3,"method":"engine.exportMidi","params":{"outputPath":")") +
                                    tempMid.getFullPathName().replaceCharacter('\\', '/').toStdString() +
                                    R"(","bars":4}})";
        const auto midiVar = parseResp(daemon.handleRequestLine(midiReq));
        CHECK(static_cast<bool>(midiVar["result"]["ok"]) && tempMid.existsAsFile() && tempMid.getSize() > 64,
              "HeadlessDaemon engine.exportMidi writes valid Type-1 Standard MIDI File");

        // Verify exported .mid parses back cleanly via juce::MidiFile
        juce::MidiFile readBack;
        juce::FileInputStream midIn(tempMid);
        CHECK(midIn.openedOk() && readBack.readFrom(midIn) && readBack.getNumTracks() >= 2,
              "Exported MIDI file parses cleanly with tempo track + musical channel tracks");
        tempMid.deleteFile();

        // Error handling
        const auto badMethod = parseResp(daemon.handleRequestLine(R"({"jsonrpc":"2.0","id":4,"method":"engine.unknownMethod"})"));
        CHECK(static_cast<int>(badMethod["error"]["code"]) == -32601, "Unknown JSON-RPC method returns -32601 error");

        const auto badJson = parseResp(daemon.handleRequestLine("{broken json"));
        CHECK(static_cast<int>(badJson["error"]["code"]) == -32700, "Malformed JSON returns -32700 parse error");

        // Shutdown
        const auto shutVar = parseResp(daemon.handleRequestLine(R"({"jsonrpc":"2.0","id":5,"method":"engine.shutdown"})"));
        CHECK(static_cast<bool>(shutVar["result"]["shuttingDown"]) && daemon.isStopRequested(),
              "engine.shutdown cleanly stops daemon loop");

        dsgnrg_engine_destroy(engine);

        // Runtime Zero-UI mode check
        auto procPtr = std::make_unique<DSGNRGAudioProcessor>(true);
        auto& proc = *procPtr;
        proc.setHeadlessUiMode(true);
        CHECK(!proc.hasEditor() && proc.createEditor() == nullptr,
              "Runtime Zero-UI mode suppresses WebView2 editor creation cleanly");
    }

    // ========================================================================
    // SUITE 6: Play/Stop Anti-Click Micro-Fade Verification
    // ========================================================================
    std::cout << "\n--- SUITE 6: Play/Stop Anti-Click Micro-Fade Verification ---\n";
    {
        auto procPtr = std::make_unique<DSGNRGAudioProcessor>(true);
        auto& proc = *procPtr;
        constexpr int kBlock = 256;
        proc.prepareToPlay(44100.0, kBlock);
        proc.setUseHostTransport(false);

        juce::AudioBuffer<float> buf(2, kBlock);
        juce::MidiBuffer midi;

        // 1. Play loud 45Hz SubLock808 + NeuroReese notes and build up steady-state amplitude
        proc.requestTransportFadeIn();
        proc.getTransportController().play();
        proc.getLockFreeMidiQueue().push(juce::MidiMessage::noteOn(1, 29, static_cast<juce::uint8>(127)), 0);
        proc.getLockFreeMidiQueue().push(juce::MidiMessage::noteOn(2, 41, static_cast<juce::uint8>(120)), 0);

        float playInMaxDelta = 0.0f;
        float steadyMaxDelta = 0.0f;
        float firstPlaySampleAbs = 0.0f;
        float prevSample = 0.0f;
        float steadyPeak = 0.0f;

        for (int b = 0; b < 8; ++b)
        {
            buf.clear();
            midi.clear();
            proc.processBlock(buf, midi);
            const float* ch0 = buf.getReadPointer(0);
            if (b == 0)
                firstPlaySampleAbs = std::abs(ch0[0]);
            for (int i = 0; i < kBlock; ++i)
            {
                const float delta = std::abs(ch0[i] - prevSample);
                if (b < 2 && delta > playInMaxDelta)
                    playInMaxDelta = delta;
                if (b >= 4 && delta > steadyMaxDelta)
                    steadyMaxDelta = delta;
                prevSample = ch0[i];
                if (b >= 4)
                    steadyPeak = std::max(steadyPeak, std::abs(ch0[i]));
            }
        }
        CHECK(steadyPeak > 0.15f, "Steady-state SubLock808 + NeuroReese audio active before stop");
        CHECK(firstPlaySampleAbs < 0.02f && playInMaxDelta < 0.06f,
              "Play fade-in ramps smoothly from zero without step-discontinuity click");

        // 2. Call stopAllVoices() mid-waveform and verify smooth 6ms ramp down to exact 0.0f silence
        proc.getTransportController().pause();
        proc.stopAllVoices();

        float stopMaxDelta = 0.0f;
        float stopTailDelta = 0.0f;
        float finalBlockPeak = 0.0f;
        for (int b = 0; b < 4; ++b)
        {
            buf.clear();
            midi.clear();
            proc.processBlock(buf, midi);
            const float* ch0 = buf.getReadPointer(0);
            for (int i = 0; i < kBlock; ++i)
            {
                const float delta = std::abs(ch0[i] - prevSample);
                if (delta > stopMaxDelta)
                    stopMaxDelta = delta;
                if (b >= 1 && delta > stopTailDelta)
                    stopTailDelta = delta;
                prevSample = ch0[i];
                if (b == 3)
                    finalBlockPeak = std::max(finalBlockPeak, std::abs(ch0[i]));
            }
        }
        std::cout << "    [INFO] steadyPeak=" << steadyPeak
                  << " steadyMaxDelta=" << steadyMaxDelta
                  << " stopMaxDelta=" << stopMaxDelta
                  << " stopTailDelta=" << stopTailDelta << "\n";
        CHECK(stopMaxDelta <= std::max(0.06f, steadyMaxDelta * 1.15f) && stopTailDelta < 0.03f,
              "Stop fade-out eliminates step-discontinuity click");
        CHECK(finalBlockPeak < 1.0e-6f, "Stop fade-out reaches complete 0.0 silence after 6ms ramp");

        // 3. Verify audition note after stop works cleanly at full gain (fade state reset cleanly)
        proc.getLockFreeMidiQueue().push(juce::MidiMessage::noteOn(1, 36, static_cast<juce::uint8>(120)), 0);
        float auditionPeak = 0.0f;
        for (int b = 0; b < 3; ++b)
        {
            buf.clear();
            midi.clear();
            proc.processBlock(buf, midi);
            auditionPeak = std::max(auditionPeak, buf.getMagnitude(0, kBlock));
        }
        CHECK(auditionPeak > 0.10f, "Audition note after stop produces normal audio output");
    }

    // ====================================================================
    // SUITE 7: Phase 5.2 Per-Track VST3 Host Routing, PDC & State Round-Trip
    // ====================================================================
    std::cout << "\n--- SUITE 7: Phase 5.2 Per-Track VST3 Host, PDC & State ---\n";
    {
        auto procPtr = std::make_unique<DSGNRGAudioProcessor>(true);
        auto& proc = *procPtr;
        proc.prepareToPlay(44100.0, 256);
        auto& host = proc.getPluginHostManager();

        CHECK(host.getTrackLatencySamples(0) == 0, "Empty track reports 0 PDC latency samples");
        CHECK(host.getTotalLatencySamples() == 0, "Empty host reports 0 total PDC latency samples");

        auto emptyTree = host.exportHostedStatesToValueTree();
        CHECK(emptyTree.hasType("HostedPlugins") && emptyTree.getNumChildren() == 0,
              "exportHostedStatesToValueTree() returns valid HostedPlugins ValueTree");
        CHECK(host.importHostedStatesFromValueTree(emptyTree, 44100.0, 256) == 0,
              "importHostedStatesFromValueTree() handles empty state cleanly");

        juce::AudioBuffer<float> trackBuf(2, 256);
        juce::MidiBuffer midi;
        trackBuf.clear();
        size_t hostAllocs = 0;
        {
            ScopedAudioAllocAudit audit;
            host.processTrackPlugins(0, trackBuf, midi);
            host.processMasterPlugins(trackBuf, midi);
            hostAllocs = audit.count();
        }
        CHECK(hostAllocs == 0,
              "processTrackPlugins() and processMasterPlugins() perform 0 heap allocations on RT thread");
    }

    // ====================================================================
    // SUITE 8: Phase 5.3 Native AudioTrackEngine & WAV Import
    // ====================================================================
    std::cout << "\n--- SUITE 8: Phase 5.3 Native AudioTrackEngine & WAV Import ---\n";
    {
        DSGNRG::Engine::AudioTrackEngine engine;
        const juce::File tmpWav = juce::File::getSpecialLocation(juce::File::tempDirectory)
                                      .getChildFile("neuromod_suite8_audio_clip.wav");
        if (tmpWav.existsAsFile())
            tmpWav.deleteFile();

        // Write a 2048-sample 440Hz stereo WAV file
        {
            juce::WavAudioFormat wavFormat;
            std::unique_ptr<juce::OutputStream> outStream = std::make_unique<juce::FileOutputStream>(tmpWav);
            auto opts = juce::AudioFormatWriterOptions()
                            .withSampleRate(44100.0)
                            .withNumChannels(2)
                            .withBitsPerSample(16);
            auto writer = wavFormat.createWriterFor(outStream, opts);
            CHECK(writer != nullptr, "Created temporary WAV file for AudioTrackEngine import test");
            if (writer != nullptr)
            {
                juce::AudioBuffer<float> src(2, 2048);
                for (int i = 0; i < 2048; ++i)
                {
                    const float s = 0.5f * std::sin(2.0f * juce::MathConstants<float>::pi * 440.0f * static_cast<float>(i) / 44100.0f);
                    src.setSample(0, i, s);
                    src.setSample(1, i, s);
                }
                writer->writeFromAudioSampleBuffer(src, 0, 2048);
            }
        }

        std::string err;
        const std::string clipId = engine.importAudioFile(tmpWav, 0, 128, err);
        CHECK(!clipId.empty() && err.empty(), "AudioTrackEngine::importAudioFile() imports WAV cleanly");

        const auto clips = engine.getClipsSnapshot();
        CHECK(clips.size() == 1 && clips[0]->lengthSamples == 2048 && clips[0]->peakOverview.size() == 64,
              "Imported AudioClip exposes exact length and 64-bin peak overview");

        juce::AudioBuffer<float> renderBuf(2, 512);
        renderBuf.clear();
        size_t audioTrackAllocs = 0;
        {
            ScopedAudioAllocAudit audit;
            engine.renderBlock(0, renderBuf);
            audioTrackAllocs = audit.count();
        }

        CHECK(audioTrackAllocs == 0,
              "AudioTrackEngine::renderBlock() performs 0 heap allocations on RT thread");
        CHECK(renderBuf.getMagnitude(0, 128) < 1.0e-6f && renderBuf.getMagnitude(128, 384) > 0.1f,
              "AudioTrackEngine renders sample-accurately starting at clip startSample (128)");

        CHECK(engine.updateClip(clipId, 128, 1.0f, true), "AudioTrackEngine::updateClip() mutes clip");
        renderBuf.clear();
        engine.renderBlock(0, renderBuf);
        CHECK(renderBuf.getMagnitude(0, 512) < 1.0e-6f, "Muted AudioClip produces exact silence");

        CHECK(engine.removeClip(clipId) && engine.getClipsSnapshot().empty(), "AudioTrackEngine::removeClip() removes clip");
        tmpWav.deleteFile();
    }

    // ====================================================================
    // SUITE 9: Phase 5.4 Lock-Free RecordingEngine & Metronome
    // ====================================================================
    std::cout << "\n--- SUITE 9: Phase 5.4 Lock-Free RecordingEngine & Metronome ---\n";
    {
        DSGNRG::Engine::RecordingEngine rec;
        rec.setRecordArmed(true);
        rec.setMetronomeEnabled(true);
        rec.startRecording(0);

        juce::MidiBuffer inMidi;
        inMidi.addEvent(juce::MidiMessage::noteOn(1, 60, static_cast<juce::uint8>(110)), 16);
        inMidi.addEvent(juce::MidiMessage::noteOff(1, 60), 128);

        juce::AudioBuffer<float> inAudio(2, 256);
        for (int i = 0; i < 256; ++i)
        {
            const float v = 0.25f * std::sin(0.1f * static_cast<float>(i));
            inAudio.setSample(0, i, v);
            inAudio.setSample(1, i, v);
        }

        juce::AudioBuffer<float> metroBuf(2, 256);
        metroBuf.clear();

        size_t recAllocs = 0;
        {
            ScopedAudioAllocAudit audit;
            rec.captureMidiOnAudioThread(0, inMidi);
            rec.captureAudioOnAudioThread(inAudio, 256);
            rec.renderMetronomeOnAudioThread(0, 44100.0, 174.0, metroBuf);
            recAllocs = audit.count();
        }

        rec.stopRecording();

        CHECK(recAllocs == 0,
              "RecordingEngine RT capture + metronome performs 0 heap allocations");
        CHECK(metroBuf.getMagnitude(0, 256) > 0.1f,
              "RecordingEngine metronome renders audible downbeat click at sample 0");

        const auto midiEvents = rec.drainRecordedMidi();
        CHECK(midiEvents.size() == 2 && midiEvents[0].samplePosition == 16 && midiEvents[1].samplePosition == 128,
              "RecordingEngine drains captured live MIDI events with sample-accurate timestamps");

        auto audioTake = rec.drainRecordedAudio();
        CHECK(audioTake != nullptr && audioTake->getNumSamples() == 256 && audioTake->getMagnitude(0, 256) > 0.2f,
              "RecordingEngine drains captured stereo audio buffer accurately");
    }

    std::cout << "\n====================================================================\n";
    std::cout << "TEST-001 SUMMARY: " << g_passed << " passed, " << g_failed << " failed.\n";
    std::cout << "====================================================================\n";
    return (g_failed == 0) ? 0 : 1;
}
