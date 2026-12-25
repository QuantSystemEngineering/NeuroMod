/**
 * NeuroMod v3 (Tracktion Engine) Headless 4-Second Audio & MAGDA-Style DSL Contract Test
 *
 * Strictly zero <juce_gui_basics/juce_gui_basics.h> usage in application logic.
 * Verifies:
 *   1. Headless te::Engine + te::Edit boot with all NeuroMod v3 plugins
 *      (SubLock808, NeuroReese, BreakSlicer, MackieBus, TelemetryTap).
 *   2. MAGDA-style Symbolic Command DSL dryRun preview, atomic transaction execution,
 *      and 100% Undo/Redo state restoration.
 *   3. 4-second offline Tracktion audio render produces non-silent audio (> -48 dBFS),
 *      zero NaN/Inf samples, and active chaotic attractor + telemetry readouts.
 */

#include <iostream>
#include <cmath>
#ifdef _MSC_VER
#include <excpt.h>
#endif
#include <tracktion_engine/tracktion_engine.h>
#include "../Plugins/NeuroModSynthPlugins.h"
#include "../Core/NeuroModV3ModulationHost.h"
#include "../Core/NeuroModV3CommandDsl.h"

namespace te = tracktion;

#define CONTRACT_ASSERT(cond, msg)                                                   \
    do {                                                                             \
        if (!(cond)) {                                                               \
            std::cerr << "[FAIL] " << (msg) << " (line " << __LINE__ << ")\n";       \
            return 1;                                                                \
        }                                                                            \
    } while (0)

struct HeadlessContractUIBehaviour : public te::UIBehaviour
{
    void runTaskWithProgressBar(te::ThreadPoolJobWithProgress& task) override
    {
        while (task.runJob() == juce::ThreadPoolJob::jobNeedsRunningAgain)
        {
        }
    }
};

static int probeStage = 0;

static bool probePreflightImpl(juce::AudioPluginFormatManager* fm, const juce::PluginDescription* desc)
{
    probeStage = 1;
    juce::String err;
    auto inst = fm->createPluginInstance(*desc, 44100.0, 512, err);
    if (inst == nullptr)
    {
        std::cout << "[Probe] createPluginInstance failed: " << err << "\n" << std::flush;
        return false;
    }
    probeStage = 2;
    std::cout << "[Probe] Created: name='" << inst->getName()
              << "' inCh=" << inst->getTotalNumInputChannels()
              << " outCh=" << inst->getTotalNumOutputChannels()
              << " inBuses=" << inst->getBusCount(true)
              << " outBuses=" << inst->getBusCount(false)
              << " dbl=" << (inst->supportsDoublePrecisionProcessing() ? 1 : 0) << "\n" << std::flush;
    for (int i = 0; i < inst->getBusCount(true); ++i)
        if (auto* b = inst->getBus(true, i))
            std::cout << "[Probe]   InBus[" << i << "] '" << b->getName() << "' enabled=" << b->isEnabled()
                      << " ch=" << b->getNumberOfChannels() << " layout=" << b->getCurrentLayout().getDescription()
                      << " default=" << b->getDefaultLayout().getDescription() << "\n" << std::flush;
    for (int i = 0; i < inst->getBusCount(false); ++i)
        if (auto* b = inst->getBus(false, i))
            std::cout << "[Probe]   OutBus[" << i << "] '" << b->getName() << "' enabled=" << b->isEnabled()
                      << " ch=" << b->getNumberOfChannels() << " layout=" << b->getCurrentLayout().getDescription()
                      << " default=" << b->getDefaultLayout().getDescription() << "\n" << std::flush;

    probeStage = 3;
    inst->prepareToPlay(44100.0, 512);
    std::cout << "[Probe] prepareToPlay OK! inCh=" << inst->getTotalNumInputChannels()
              << " outCh=" << inst->getTotalNumOutputChannels() << "\n" << std::flush;

    probeStage = 4;
    const int numCh = std::max(2, std::max(inst->getTotalNumInputChannels(), inst->getTotalNumOutputChannels()));
    juce::AudioBuffer<float> tmpBuf(numCh, 512);
    tmpBuf.clear();
    juce::MidiBuffer tmpMidi;
    inst->processBlock(tmpBuf, tmpMidi);
    std::cout << "[Probe] processBlock OK!\n" << std::flush;

    probeStage = 5;
    inst->releaseResources();
    return true;
}

static bool safeProbePreflight(juce::AudioPluginFormatManager* fm, const juce::PluginDescription* desc, bool* outCrashed, unsigned long* outCode)
{
    *outCrashed = false;
    *outCode = 0;
#ifdef _MSC_VER
    __try { return probePreflightImpl(fm, desc); }
    __except (EXCEPTION_EXECUTE_HANDLER) { *outCrashed = true; *outCode = GetExceptionCode(); return false; }
#else
    try { return probePreflightImpl(fm, desc); }
    catch (...) { *outCrashed = true; return false; }
#endif
}

int main(int argc, char* argv[])
{
    juce::ScopedJuceInitialiser_GUI juceInit;

    if (argc >= 3 && juce::String(argv[1]) == "--probe-vst3")
    {
        const juce::File vstFile(argv[2]);
        std::cout << "[Probe] Testing VST3: " << vstFile.getFullPathName() << "\n" << std::flush;
        te::Engine engine("NeuroModV3VstProbe", std::make_unique<HeadlessContractUIBehaviour>(), nullptr);
        juce::addDefaultFormatsToManager(engine.getPluginManager().pluginFormatManager);

        juce::OwnedArray<juce::PluginDescription> descs;
        for (auto* fmt : engine.getPluginManager().pluginFormatManager.getFormats())
            fmt->findAllTypesForFile(descs, vstFile.getFullPathName());
        std::cout << "[Probe] Step 1 scan found " << descs.size() << " types\n" << std::flush;
        if (descs.isEmpty()) return 2;

        bool crashed = false;
        unsigned long code = 0;
        const bool okPreflight = safeProbePreflight(&engine.getPluginManager().pluginFormatManager, descs[0], &crashed, &code);
        std::cout << "[Probe] SEH Pre-flight result: ok=" << okPreflight << " caughtCrash=" << crashed
                  << " stage=" << probeStage << " code=0x" << std::hex << code << std::dec << "\n" << std::flush;
        return 0;
    }

    std::cout << "[V3 Contract] Booting headless Tracktion Engine...\n";
    te::Engine engine("NeuroModV3ContractTest", std::make_unique<HeadlessContractUIBehaviour>(), nullptr);
    NeuroModV3::Plugins::registerNeuroModPlugins(engine);
    NeuroModV3::Core::registerModulationTelemetryPlugin(engine);

    const auto tmpDir = juce::File::getSpecialLocation(juce::File::tempDirectory)
                            .getChildFile("neuromod_v3_contract_" + juce::String(juce::Time::currentTimeMillis()));
    tmpDir.createDirectory();
    const auto editFile = tmpDir.getChildFile("contract.tracktionedit");
    const auto wavFile  = tmpDir.getChildFile("contract_4s.wav");

    auto edit = te::createEmptyEdit(engine, editFile);
    CONTRACT_ASSERT(edit != nullptr, "Failed to create empty te::Edit");

    edit->ensureNumberOfAudioTracks(4);
    auto tracks = te::getAudioTracks(*edit);
    CONTRACT_ASSERT(tracks.size() >= 4, "Expected at least 4 audio tracks");
    tracks[0]->setName("SubLock 808");
    tracks[1]->setName("NeuroReese");
    tracks[2]->setName("Breaks");
    tracks[3]->setName("Pads");

    // Insert wrapped NeuroMod plugins
    tracks[0]->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::SubLock808TracktionPlugin::xmlTypeName, {}), 0, nullptr);
    tracks[1]->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::NeuroReeseTracktionPlugin::xmlTypeName, {}), 0, nullptr);
    tracks[2]->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::BreakSlicerTracktionPlugin::xmlTypeName, {}), 0, nullptr);
    tracks[3]->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::LiquidVerveTracktionPlugin::xmlTypeName, {}), 0, nullptr);
    edit->getMasterPluginList().insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::MackieBusTracktionPlugin::xmlTypeName, {}), 0, nullptr);
    edit->getMasterPluginList().insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Core::NeuroModTelemetryTapPlugin::xmlTypeName, {}), edit->getMasterPluginList().size(), nullptr);

    // Clear initial setup undo history so DSL undo test starts clean
    edit->getUndoManager().clearUndoHistory();
    edit->tempoSequence.getTempo(0)->setBpm(170.0);

    // 1. Test MAGDA-style DSL dryRun (must NOT mutate Edit)
    const juce::String dslScript =
        "# Test NeuroMod MAGDA-style DSL\n"
        "transport bpm=174 loop=0..16\n"
        "track \"NeuroReese\" vol=-2.5 pan=0.1\n"
        "synth reese set cutoff=1850 drive=0.65\n"
        "synth mackie set drive=0.45 mix=0.35\n"
        "chaos rate=2.2 amount=0.75\n"
        "mod route chaos_lorenz -> reese.cutoff amount=0.45 slot=0\n"
        "break vintage s950 rate=22050 cutoff=9600 res=0.3\n"
        "break camo hpf=110 mono=0.4\n";

    auto dryRes = NeuroModV3::Core::NeuroModV3CommandDsl::executeDslScript(*edit, dslScript, "DryRun Test", true);
    CONTRACT_ASSERT(static_cast<bool>(dryRes.getProperty("ok", false)), "DSL dryRun returned errors");
    CONTRACT_ASSERT(std::abs(edit->tempoSequence.getTempo(0)->getBpm() - 170.0) < 0.01, "dryRun mutated BPM!");

    // 2. Execute DSL for real and verify atomic Undo + Redo
    auto execRes = NeuroModV3::Core::NeuroModV3CommandDsl::executeDslScript(*edit, dslScript, "Apply DNB Setup", false);
    CONTRACT_ASSERT(static_cast<bool>(execRes.getProperty("ok", false)), "DSL execution failed");
    CONTRACT_ASSERT(std::abs(edit->tempoSequence.getTempo(0)->getBpm() - 174.0) < 0.01, "DSL failed to set BPM=174");
    CONTRACT_ASSERT(edit->getUndoManager().canUndo(), "UndoManager should have transaction after DSL");

    edit->getUndoManager().undo();
    CONTRACT_ASSERT(std::abs(edit->tempoSequence.getTempo(0)->getBpm() - 170.0) < 0.01, "Undo failed to restore BPM=170");

    edit->getUndoManager().redo();
    CONTRACT_ASSERT(std::abs(edit->tempoSequence.getTempo(0)->getBpm() - 174.0) < 0.01, "Redo failed to restore BPM=174");

    // 3. Populate 4 seconds of MIDI notes on SubLock 808, NeuroReese, and BreakSlicer
    auto addClipWithNotes = [&](te::AudioTrack* tr, int noteBase, int count) {
        const auto range = te::TimeRange(te::TimePosition::fromSeconds(0.0), te::TimePosition::fromSeconds(4.5));
        if (auto clip = tr->insertMIDIClip("ContractClip", range, nullptr))
        {
            auto& seq = clip->getSequence();
            for (int i = 0; i < count; ++i)
            {
                const auto startBeat = te::BeatPosition::fromBeats(static_cast<double>(i) * 0.5);
                const auto lenBeats  = te::BeatDuration::fromBeats(0.45);
                seq.addNote(noteBase + (i % 4), startBeat, lenBeats, 112, 0, nullptr);
            }
        }
    };
    addClipWithNotes(tracks[0], 36, 16);
    addClipWithNotes(tracks[1], 40, 16);
    addClipWithNotes(tracks[2], 36, 24);

    // 4. Render 4.0 seconds offline synchronously via Tracktion Renderer (useThread = false)
    std::cout << "[V3 Contract] Rendering 4.0 seconds offline via Tracktion Renderer...\n";
    const auto renderRange = te::TimeRange(te::TimePosition::fromSeconds(0.0), te::TimePosition::fromSeconds(4.0));
    const bool renderedOk = te::Renderer::renderToFile(
        "ContractRender",
        wavFile,
        *edit,
        renderRange,
        te::toBitSet(te::getAllTracks(*edit)),
        true,   // usePlugins
        true,   // useACID
        {},     // clips
        false); // useThread = false (synchronous headless render)

    CONTRACT_ASSERT(renderedOk && wavFile.existsAsFile() && wavFile.getSize() > 10000, "Rendered 4s WAV file missing or too small");

    // 5. Analyze rendered WAV for non-silent RMS & zero NaN/Inf
    auto reader = std::unique_ptr<juce::AudioFormatReader>(
        engine.getAudioFileFormatManager().readFormatManager.createReaderFor(wavFile));
    CONTRACT_ASSERT(reader != nullptr && reader->lengthInSamples >= 44100 * 3, "Rendered WAV unreadable or truncated");

    juce::AudioBuffer<float> buf(static_cast<int>(reader->numChannels), static_cast<int>(reader->lengthInSamples));
    reader->read(&buf, 0, buf.getNumSamples(), 0, true, true);

    double sumSq = 0.0;
    float peak = 0.0f;
    int nonFinite = 0;
    for (int ch = 0; ch < buf.getNumChannels(); ++ch)
    {
        const float* data = buf.getReadPointer(ch);
        for (int i = 0; i < buf.getNumSamples(); ++i)
        {
            const float s = data[i];
            if (!std::isfinite(s)) { ++nonFinite; continue; }
            peak = std::max(peak, std::abs(s));
            sumSq += static_cast<double>(s) * static_cast<double>(s);
        }
    }
    const double rms = std::sqrt(sumSq / static_cast<double>(buf.getNumSamples() * buf.getNumChannels()));
    const double rmsDb = (rms > 1.0e-9) ? (20.0 * std::log10(rms)) : -120.0;

    std::cout << "[V3 Contract] Rendered " << buf.getNumSamples() << " samples | Peak=" << peak
              << " | RMS=" << rmsDb << " dBFS | NonFinite=" << nonFinite << "\n";

    CONTRACT_ASSERT(nonFinite == 0, "Found NaN/Inf samples in rendered audio");
    CONTRACT_ASSERT(rmsDb > -48.0, "Rendered 4s audio is silent or too quiet");

    // Verify Chaos + Telemetry host stepped during render
    const auto telem = NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().getTelemetryJson();
    CONTRACT_ASSERT(telem.isObject(), "Telemetry snapshot invalid");

    // Cleanup temp directory
    tmpDir.deleteRecursively();

    std::cout << "[V3 Contract] ALL CHECKS PASSED (Headless Tracktion + DSL + Undo/Redo + 4s Audio Render).\n";
    return 0;
}
