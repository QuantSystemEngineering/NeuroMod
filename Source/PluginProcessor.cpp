#include "PluginProcessor.h"
#include "PluginEditor.h"
#include "DSP/FastDspMath.h"

const std::string DSGNRGAudioProcessor::COMPOSER_MODULE_ID = "composer";
const std::string DSGNRGAudioProcessor::AI_MODULE_ID       = "ai";
const std::string DSGNRGAudioProcessor::REAPER_MODULE_ID   = "reaper";
const std::string DSGNRGAudioProcessor::UI_MODULE_ID       = "ui";

juce::AudioProcessorValueTreeState::ParameterLayout DSGNRGAudioProcessor::createParameterLayout()
{
    std::vector<std::unique_ptr<juce::RangedAudioParameter>> params;

    // --- Legacy / Transport Composition Parameters (Preserved) ---
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "tempo", 1 }, "Tempo (BPM)",
        juce::NormalisableRange<float>(120.0f, 185.0f, 0.1f), 174.0f));

    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "complexity", 1 }, "DNB Complexity",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.75f));

    params.push_back(std::make_unique<juce::AudioParameterChoice>(
        juce::ParameterID { "genre", 1 }, "Sub-Genre",
        juce::StringArray { "Neurofunk", "Liquid", "Jump Up", "Jungle", "Halftime" }, 0));

    params.push_back(std::make_unique<juce::AudioParameterChoice>(
        juce::ParameterID { "rootKey", 1 }, "Root Key",
        juce::StringArray { "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B" }, 5)); // Default F (44Hz sweet spot)

    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "swing", 1 }, "Amen Swing DNA",
        juce::NormalisableRange<float>(50.0f, 75.0f, 0.5f), 54.0f));

    params.push_back(std::make_unique<juce::AudioParameterBool>(
        juce::ParameterID { "syncReaper", 1 }, "Sync Reaper DAW", false));

    // --- 1. NeuroReese Bass Synth (12 Parameters) ---
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_cutoff", 1 }, "Reese Filter Cutoff",
        juce::NormalisableRange<float>(40.0f, 16000.0f, 0.1f, 0.25f), 850.0f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_res", 1 }, "Reese Resonance",
        juce::NormalisableRange<float>(0.5f, 10.0f, 0.05f), 3.5f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_detune", 1 }, "Reese Detune",
        juce::NormalisableRange<float>(0.0f, 100.0f, 0.1f), 18.0f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_spread", 1 }, "Reese Stereo Spread",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.75f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_sub_level", 1 }, "Reese Sub Level",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.50f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_drive", 1 }, "Reese Saturation Drive",
        juce::NormalisableRange<float>(1.0f, 10.0f, 0.05f, 0.5f), 2.4f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_morph", 1 }, "Reese Formant Morph",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.50f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_octave", 1 }, "Reese Octave Shift",
        juce::NormalisableRange<float>(-2.0f, 2.0f, 1.0f), 0.0f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_attack", 1 }, "Reese Attack",
        juce::NormalisableRange<float>(0.001f, 1.0f, 0.001f, 0.30f), 0.008f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_decay", 1 }, "Reese Decay",
        juce::NormalisableRange<float>(0.01f, 3.0f, 0.01f, 0.35f), 0.45f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_sustain", 1 }, "Reese Sustain",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.85f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_release", 1 }, "Reese Release",
        juce::NormalisableRange<float>(0.01f, 3.0f, 0.01f, 0.35f), 0.12f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_xover_low", 1 }, "Reese Crossover Low Hz",
        juce::NormalisableRange<float>(30.0f, 400.0f, 0.5f, 0.45f), 120.0f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_xover_high", 1 }, "Reese Crossover High Hz",
        juce::NormalisableRange<float>(500.0f, 12000.0f, 1.0f, 0.35f), 2200.0f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_fold_drive", 1 }, "Reese Wavefolder Drive",
        juce::NormalisableRange<float>(0.0f, 10.0f, 0.05f), 2.4f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_fold_morph", 1 }, "Reese Wavefolder Morph",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.65f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_fold_bias", 1 }, "Reese Wavefolder Bias",
        juce::NormalisableRange<float>(-1.0f, 1.0f, 0.01f), 0.0f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_formant_x", 1 }, "Reese Formant Vowel X",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.5f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_formant_y", 1 }, "Reese Formant Vowel Y",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.5f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "reese_formant_res", 1 }, "Reese Formant Resonance",
        juce::NormalisableRange<float>(0.5f, 15.0f, 0.05f), 3.5f));

    // --- 2. SubLock 808 Sub Synth (8 Parameters) ---
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "sub808_decay", 1 }, "808 Sub Decay",
        juce::NormalisableRange<float>(0.05f, 4.0f, 0.01f, 0.40f), 0.85f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "sub808_pitch_decay", 1 }, "808 Pitch Decay",
        juce::NormalisableRange<float>(0.005f, 0.5f, 0.001f, 0.30f), 0.045f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "sub808_drive", 1 }, "808 Harmonic Drive",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.25f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "sub808_glide", 1 }, "808 Glide Time",
        juce::NormalisableRange<float>(0.0f, 0.5f, 0.001f, 0.35f), 0.03f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "sub808_snap", 1 }, "808 Transient Snap",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.35f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "sub808_punch", 1 }, "808 Pitch Drop Punch",
        juce::NormalisableRange<float>(0.0f, 48.0f, 0.1f), 24.0f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "sub808_sub_level", 1 }, "808 Master Sub Level",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 1.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "sub808_tune", 1 }, "808 Tuning",
        juce::NormalisableRange<float>(-12.0f, 12.0f, 0.1f), 0.0f));

    // --- 3. Liquid Verve Synth (8 Parameters) ---
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "verve_wt_pos", 1 }, "Verve Wavetable Position",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "verve_cutoff", 1 }, "Verve Ladder Cutoff",
        juce::NormalisableRange<float>(20.0f, 20000.0f, 0.1f, 0.25f), 2200.0f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "verve_resonance", 1 }, "Verve Ladder Resonance",
        juce::NormalisableRange<float>(0.0f, 4.0f, 0.01f), 2.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "verve_warp", 1 }, "Verve Spectral Warp",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "verve_lfo_rate", 1 }, "Verve Modulation Rate",
        juce::NormalisableRange<float>(0.05f, 20.0f, 0.01f, 0.40f), 0.80f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "verve_lfo_depth", 1 }, "Verve Modulation Depth",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.45f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "verve_attack", 1 }, "Verve Attack Time",
        juce::NormalisableRange<float>(0.005f, 2.0f, 0.001f, 0.35f), 0.08f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "verve_release", 1 }, "Verve Release Time",
        juce::NormalisableRange<float>(0.01f, 5.0f, 0.01f, 0.40f), 0.35f));

    // --- 4. Master / Filter / Macros (4 Parameters) ---
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "master_cutoff", 1 }, "Master Lowpass Cutoff",
        juce::NormalisableRange<float>(20.0f, 20000.0f, 0.1f, 0.25f), 20000.0f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "master_resonance", 1 }, "Master Lowpass Resonance",
        juce::NormalisableRange<float>(0.1f, 5.0f, 0.05f), 0.707f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "macro_1", 1 }, "Macro 1 (Drop Energy)",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.00f));
    params.push_back(std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID { "macro_2", 1 }, "Macro 2 (Atmosphere)",
        juce::NormalisableRange<float>(0.0f, 1.0f, 0.01f), 0.00f));

    return { params.begin(), params.end() };
}

static void writeDebug(const juce::String& text)
{
#ifdef DSGNRG_DEBUG_LOG
    auto logDir = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
        .getChildFile("DSGNRG");
    if (!logDir.exists())
        logDir.createDirectory();
    juce::File f = logDir.getChildFile("standalone_debug.log");
    f.appendText(text + "\n");
#else
    juce::ignoreUnused(text);
#endif
}

DSGNRGAudioProcessor::DSGNRGAudioProcessor(bool headlessOfflineClone)
    : AudioProcessor(BusesProperties()
        .withOutput("Master Out", juce::AudioChannelSet::stereo(), true)
        .withOutput("Kick Out", juce::AudioChannelSet::stereo(), false)
        .withOutput("Snare Out", juce::AudioChannelSet::stereo(), false)
        .withOutput("Breaks Out", juce::AudioChannelSet::stereo(), false)
        .withOutput("Sub Bass Out", juce::AudioChannelSet::stereo(), false)
        .withOutput("Reese Bass Out", juce::AudioChannelSet::stereo(), false)
        .withOutput("Pads Out", juce::AudioChannelSet::stereo(), false)
        .withOutput("Leads FX Out", juce::AudioChannelSet::stereo(), false)),
      moduleManager(DSGNRG::Core::ModuleManager::getInstance()),
      apvts(*this, nullptr, "Parameters", createParameterLayout()),
      isOfflineClone(headlessOfflineClone)
{
    scratchMidi.ensureSize(8192);
    filteredMidiScratch.ensureSize(8192);
    if (juce::SystemStats::getEnvironmentVariable("NEUROMOD_HEADLESS", "") == "1")
        headlessUiMode.store(true, std::memory_order_relaxed);
    if (!isOfflineClone)
    {
        writeDebug("DSGNRGAudioProcessor constructor entered.");
        initializeModules();
        writeDebug("DSGNRGAudioProcessor constructor finished.");
    }
}

DSGNRGAudioProcessor::~DSGNRGAudioProcessor()
{
    joinOfflineRenderThread();
    if (!isOfflineClone)
    {
        writeDebug("DSGNRGAudioProcessor destructor called.");
        moduleManager.shutdownAllModules();
        moduleManager.unregisterModule("composer");
        moduleManager.unregisterModule("ai");
        moduleManager.unregisterModule("reaper");
        moduleManager.unregisterModule("ui");
    }
}

void DSGNRGAudioProcessor::initializeModules()
{
    try
    {
        writeDebug("Registering ComposerModule...");
        moduleManager.registerModule(std::make_unique<DSGNRG::Modules::ComposerModule>());

        writeDebug("Registering AIModule...");
        moduleManager.registerModule(std::make_unique<DSGNRG::Modules::AIModule>());

        writeDebug("Registering ReaperModule...");
        moduleManager.registerModule(std::make_unique<DSGNRG::Modules::ReaperModule>());

#if !(defined(DSGNRG_HEADLESS) && DSGNRG_HEADLESS)
        writeDebug("Registering UIModule...");
        moduleManager.registerModule(std::make_unique<DSGNRG::Modules::UIModule>());
#endif

        writeDebug("Calling initializeAllModules()...");
        moduleManager.initializeAllModules();
        writeDebug("All modules initialized successfully.");
    }
    catch (const std::exception& e)
    {
        writeDebug("Exception in initializeModules: " + juce::String(e.what()));
    }
    catch (...)
    {
        writeDebug("Unknown exception in initializeModules");
    }
}

const juce::String DSGNRGAudioProcessor::getName() const
{
#ifdef JucePlugin_Name
    return JucePlugin_Name;
#else
    return "NeuroMod";
#endif
}

bool DSGNRGAudioProcessor::acceptsMidi() const
{
    return true;
}

bool DSGNRGAudioProcessor::producesMidi() const
{
    return true;
}

bool DSGNRGAudioProcessor::isMidiEffect() const
{
    return false;
}

double DSGNRGAudioProcessor::getTailLengthSeconds() const
{
    return 0.0;
}

int DSGNRGAudioProcessor::getNumPrograms()
{
    return 1;
}

int DSGNRGAudioProcessor::getCurrentProgram()
{
    return 0;
}

void DSGNRGAudioProcessor::setCurrentProgram(int index)
{
    juce::ignoreUnused(index);
}

const juce::String DSGNRGAudioProcessor::getProgramName(int index)
{
    juce::ignoreUnused(index);
    return {};
}

void DSGNRGAudioProcessor::changeProgramName(int index, const juce::String& newName)
{
    juce::ignoreUnused(index, newName);
}

bool DSGNRGAudioProcessor::isBusesLayoutSupported(const BusesLayout& layouts) const
{
    // 1. Synth instrument: reject any active input buses
    for (const auto& bus : layouts.inputBuses)
    {
        if (!bus.isDisabled())
            return false;
    }

    // 2. Main output (Bus 0) must be stereo or mono
    const auto& mainOut = layouts.getMainOutputChannelSet();
    if (mainOut != juce::AudioChannelSet::stereo() && mainOut != juce::AudioChannelSet::mono())
        return false;

    // 3. Auxiliary output buses (Buses 1 through 7): each must be stereo or disabled
    for (int i = 1; i < layouts.outputBuses.size(); ++i)
    {
        const auto& bus = layouts.outputBuses.getReference(i);
        if (!bus.isDisabled() && bus != juce::AudioChannelSet::stereo())
            return false;
    }

    return true;
}

void DSGNRGAudioProcessor::prepareToPlay(double sampleRate, int samplesPerBlock)
{
    midiQueue.reset();
    telemetryFifo.reset();
    eventBus.reset();
    paramPointers.init(apvts);
    modMatrix.prepare(sampleRate, samplesPerBlock);
    breakSlicer.prepare(sampleRate);

    const bool formatChanged =
        (std::abs(preparedSampleRate - sampleRate) > 0.1) ||
        (preparedBlockSize != samplesPerBlock) ||
        (synthReese.getNumVoices() != kNumReeseVoices) ||
        (synthSub.getNumVoices() != kNumSubVoices) ||
        (synthPad.getNumVoices() != kNumPadVoices);

    if (formatChanged)
    {
        juce::dsp::ProcessSpec stereoSpec;
        stereoSpec.sampleRate = sampleRate;
        stereoSpec.maximumBlockSize = static_cast<juce::uint32>(samplesPerBlock);
        stereoSpec.numChannels = 2;

        juce::dsp::ProcessSpec monoSpec = stereoSpec;
        monoSpec.numChannels = 1;

        // 1. Setup NeuroReese Synthesiser (4 Stereo Voices)
        synthReese.clearVoices();
        synthReese.clearSounds();
        synthReese.addSound(new DSGNRG::Synth::NeuroReeseSound());
        for (int i = 0; i < kNumReeseVoices; ++i)
        {
            auto* voice = new DSGNRG::Synth::NeuroReeseVoice();
            voice->prepare(stereoSpec);
            cachedReeseVoices[static_cast<size_t>(i)] = voice;
            synthReese.addVoice(voice);
        }

        // 2. Setup SubLock 808 Sub-Bass Synthesiser (2 Mono Voices)
        synthSub.clearVoices();
        synthSub.clearSounds();
        synthSub.addSound(new DSGNRG::Synth::SubLock808Sound());
        for (int i = 0; i < kNumSubVoices; ++i)
        {
            auto* subVoice = new DSGNRG::Synth::SubLock808Voice();
            subVoice->prepare(monoSpec);
            cachedSubVoices[static_cast<size_t>(i)] = subVoice;
            synthSub.addVoice(subVoice);
        }

        // 3. Setup LiquidVerve Polyphonic Pad/Lead Synthesiser (8 Mono Voices)
        synthPad.clearVoices();
        synthPad.clearSounds();
        synthPad.addSound(new DSGNRG::Synth::LiquidVerveSound());
        for (int i = 0; i < kNumPadVoices; ++i)
        {
            auto* padVoice = new DSGNRG::Synth::LiquidVerveVoice();
            padVoice->prepare(monoSpec);
            cachedVerveVoices[static_cast<size_t>(i)] = padVoice;
            synthPad.addVoice(padVoice);
        }

        // 4. Setup Native Drum Sampler (16 Voices, Choke Groups, Micro-Fades, Multi-Bus Stems)
        synthDrums.setCurrentPlaybackSampleRate(sampleRate);
        initDefaultDrumSounds();

        // 5. Setup Stereo Master Filter
        masterFilter.prepare(stereoSpec);
        masterFilter.setType(juce::dsp::StateVariableTPTFilterType::lowpass);
        masterFilter.setCutoffFrequency(20000.0f);
        masterFilter.setResonance(0.707f);
        smoothedMasterCutoff.reset(sampleRate, 0.015);
        smoothedMasterCutoff.setCurrentAndTargetValue(20000.0f);
        lastMasterResonance = 0.707f;
        synthParamsInitialized = false;

        preparedSampleRate = sampleRate;
        preparedBlockSize = samplesPerBlock;
    }
    else
    {
        synthReese.allNotesOff(0, false);
        synthSub.allNotesOff(0, false);
        synthPad.allNotesOff(0, false);
        synthDrums.allNotesOff(0, false);
    }

    synthReese.setCurrentPlaybackSampleRate(sampleRate);
    synthSub.setCurrentPlaybackSampleRate(sampleRate);
    synthPad.setCurrentPlaybackSampleRate(sampleRate);
    synthDrums.setCurrentPlaybackSampleRate(sampleRate);
    transportController.prepare(sampleRate);
    lfoPhases = { 0.0f, 0.0f, 0.0f, 0.0f };
    envFollowerState = 0.0f;
    sequenceReadCursor = 0;
    prevArrangePosSec = -1.0;
    transportFadeState = TransportFadeState::Idle;
    transportFadeGain = 1.0f;
    transportFadeStep = 0.0f;
    liveLooper.prepareToPlay(sampleRate);
    lastBlockWasPlaying = false;
    panicRequested.store(false, std::memory_order_relaxed);
    fadeInRequested.store(false, std::memory_order_relaxed);

    if (!isOfflineClone)
    {
        if (auto* composer = getComposerModule())
            composer->prepareToPlay(sampleRate, samplesPerBlock);

        if (auto* reaper = getReaperModule())
            reaper->prepareToPlay(sampleRate, samplesPerBlock);
    }

    hostManager.prepareLoadedPlugins(sampleRate, samplesPerBlock);

    // Prepare 8-track standalone/audio-track scratch buses, Channel Strip EQs, Aux Return FX & smoothers
    const int safeBlock = std::max(512, samplesPerBlock);
    for (size_t i = 0; i < 8; ++i)
    {
        standaloneTrackBuffers[i].setSize(2, safeBlock, false, true, true);
        standaloneTrackBuffers[i].clear();
        trackChannelEqs[i].prepare(sampleRate);
        smoothedTrackGainL[i].reset(sampleRate, 0.010);
        smoothedTrackGainR[i].reset(sampleRate, 0.010);
        const float initVol = trackVolumeGains[i].load(std::memory_order_relaxed);
        smoothedTrackGainL[i].setCurrentAndTargetValue(initVol);
        smoothedTrackGainR[i].setCurrentAndTargetValue(initVol);
    }
    auxBusProcessor.prepare(sampleRate, safeBlock);
    smoothedMasterGain.reset(sampleRate, 0.010);
    smoothedMasterGain.setCurrentAndTargetValue(masterVolumeGain.load(std::memory_order_relaxed));
}

void DSGNRGAudioProcessor::releaseResources()
{
    midiQueue.reset();
    telemetryFifo.reset();
    eventBus.reset();
    modMatrix.reset();
    breakSlicer.reset();
    synthReese.allNotesOff(0, false);
    synthSub.allNotesOff(0, false);
    synthPad.allNotesOff(0, false);
    synthDrums.allNotesOff(0, false);
}

void DSGNRGAudioProcessor::clearArrangeSequence()
{
    sequenceSlots[sequenceWriterSlot].clear();
    const uint8_t newMid = static_cast<uint8_t>((sequenceWriterSlot & 0x03u) | 0x04u);
    const uint8_t prev = sequenceMiddleAndDirty.exchange(newMid, std::memory_order_acq_rel);
    sequenceWriterSlot = static_cast<uint8_t>(prev & 0x03u);
}

void DSGNRGAudioProcessor::syncArrangeSequence(const juce::var& tracksData)
{
    auto& targetSeq = sequenceSlots[sequenceWriterSlot];
    targetSeq.clear();

    if (auto* trackArray = tracksData.getArray())
    {
        double sampleRate = getSampleRate();
        if (sampleRate <= 0.0) sampleRate = 44100.0;

        float bpm = apvts.getRawParameterValue("tempo")->load();
        if (bpm <= 0.0f) bpm = 174.0f;

        const double samplesPerBeat = (sampleRate * 60.0) / bpm;
        const double samplesPer16th = samplesPerBeat / 4.0;

        for (const auto& trackVar : *trackArray)
        {
            if (auto* trackObj = trackVar.getDynamicObject())
            {
                int channel = static_cast<int>(trackObj->getProperty("channel"));
                if (channel < 1 || channel > 16) channel = 1;

                if (auto* notesArray = trackObj->getProperty("notes").getArray())
                {
                    targetSeq.reserve(targetSeq.size() + static_cast<size_t>(notesArray->size()) * 2u);
                    for (const auto& noteVar : *notesArray)
                    {
                        if (auto* noteObj = noteVar.getDynamicObject())
                        {
                            const int midiNote = static_cast<int>(noteObj->getProperty("pitch"));
                            float vel = static_cast<float>(noteObj->getProperty("velocity"));
                            if (vel <= 0.0f) vel = 0.8f;
                            const int velocity = juce::jlimit(1, 127, static_cast<int>(vel * 127.0f));

                            const double startStep = static_cast<double>(noteObj->getProperty("startStep"));
                            double lengthSteps = static_cast<double>(noteObj->getProperty("lengthSteps"));
                            if (lengthSteps <= 0.0) lengthSteps = 1.0;

                            const double startSample = startStep * samplesPer16th;
                            const double endSample = (startStep + lengthSteps) * samplesPer16th;

                            targetSeq.push_back({ startSample, juce::MidiMessage::noteOn(channel, midiNote, static_cast<juce::uint8>(velocity)) });
                            targetSeq.push_back({ endSample,   juce::MidiMessage::noteOff(channel, midiNote) });
                        }
                    }
                }
            }
        }
    }

    std::sort(targetSeq.begin(), targetSeq.end(), [](const FlatMidiEvent& a, const FlatMidiEvent& b)
    {
        return a.samplePos < b.samplePos;
    });

    const uint8_t newMid = static_cast<uint8_t>((sequenceWriterSlot & 0x03u) | 0x04u);
    const uint8_t prev = sequenceMiddleAndDirty.exchange(newMid, std::memory_order_acq_rel);
    sequenceWriterSlot = static_cast<uint8_t>(prev & 0x03u);
}

void DSGNRGAudioProcessor::copyTimelineDataTo(DSGNRGAudioProcessor& dest)
{
    uint8_t mid = sequenceMiddleAndDirty.load(std::memory_order_acquire);
    const uint8_t srcSlot = (mid & 0x04u) ? static_cast<uint8_t>(mid & 0x03u) : sequenceReaderSlot;
    dest.sequenceSlots[dest.sequenceWriterSlot] = sequenceSlots[srcSlot];
    const uint8_t newMid = static_cast<uint8_t>((dest.sequenceWriterSlot & 0x03u) | 0x04u);
    const uint8_t prev = dest.sequenceMiddleAndDirty.exchange(newMid, std::memory_order_acq_rel);
    dest.sequenceWriterSlot = static_cast<uint8_t>(prev & 0x03u);

    automationEngine.copySnapshotTo(dest.automationEngine, dest.apvts);
    for (size_t i = 0; i < DSGNRG::DSP::ModulationMatrix::kMaxSlots; ++i)
        dest.modMatrix.setSlot(i, modMatrix.getSlot(i));
}

void DSGNRGAudioProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiMessages)
{
    juce::ScopedNoDenormals noDenormals;
    NEUROMOD_ASSERT_AUDIO_THREAD();
    const auto& activeRoutingShadow = routingShadowSlot.acquireForAudioThread();
    juce::ignoreUnused(activeRoutingShadow);
    const int numSamples = buffer.getNumSamples();
    double sampleRate = getSampleRate();
    if (sampleRate <= 0.0) sampleRate = 44100.0;

    // 1. Capture live audio input for RecordingEngine BEFORE clearing output buses (if input bus active)
    if (recordingEngine.isRecording() && getBusCount(true) > 0)
    {
        auto inBuf = getBusBuffer(buffer, true, 0);
        if (inBuf.getNumChannels() > 0 && numSamples > 0)
            recordingEngine.captureAudioOnAudioThread(inBuf, numSamples);
    }

    // 1a. Clear only enabled output buses safely
    for (int b = 0; b < getBusCount(false); ++b)
    {
        if (auto* bus = getBus(false, b))
        {
            if (bus->isEnabled())
            {
                auto busBuf = bus->getBusBuffer(buffer);
                if (busBuf.getNumChannels() > 0)
                    busBuf.clear();
            }
        }
    }

    // 1b. Panic / Stop request: initiate smooth 6ms anti-click fade-out before voice kill
    if (panicRequested.exchange(false, std::memory_order_acq_rel))
    {
        if (transportFadeGain > 1.0e-5f)
        {
            transportFadeState = TransportFadeState::FadingOut;
            const int fadeSamples = std::max(64, static_cast<int>(0.006 * sampleRate));
            transportFadeStep = transportFadeGain / static_cast<float>(fadeSamples);
        }
        else
        {
            killAllVoicesOnAudioThread(midiMessages, numSamples);
            transportFadeState = TransportFadeState::Idle;
            transportFadeGain = 1.0f;
            transportFadeStep = 0.0f;
        }
    }

    // 2. Extract Master Buffer (Bus 0)
    auto masterBuf = getBusBuffer(buffer, false, 0);

    // Safe bus buffer helper: falls back to pre-allocated RT scratch buffer in Standalone / stereo-only hosts
    // so every track ALWAYS gets discrete Per-Track VST3/LV2, EQ, Volume, Pan, Mute/Solo, Aux Sends & Metering.
    auto getSafeBusBuffer = [this, &buffer, numSamples](int busIndex) -> juce::AudioBuffer<float> {
        if (busIndex >= 0 && busIndex < getBusCount(false))
        {
            if (auto* bus = getBus(false, busIndex))
            {
                if (bus->isEnabled())
                {
                    auto bBuf = getBusBuffer(buffer, false, busIndex);
                    if (bBuf.getNumChannels() > 0)
                        return bBuf;
                }
            }
        }
        const int trackIdx = busIndex - 1;
        if (trackIdx >= 0 && trackIdx < 8 && numSamples <= standaloneTrackBuffers[static_cast<size_t>(trackIdx)].getNumSamples())
        {
            auto& scratch = standaloneTrackBuffers[static_cast<size_t>(trackIdx)];
            scratch.clear(0, numSamples);
            return juce::AudioBuffer<float>(scratch.getArrayOfWritePointers(), 2, numSamples);
        }
        return juce::AudioBuffer<float>();
    };

    auto kickBuf   = getSafeBusBuffer(1);
    auto snareBuf  = getSafeBusBuffer(2);
    auto breaksBuf = getSafeBusBuffer(3);
    auto subBuf    = getSafeBusBuffer(4);
    auto reeseBuf  = getSafeBusBuffer(5);
    auto padsBuf   = getSafeBusBuffer(6);
    auto leadsBuf  = getSafeBusBuffer(7);
    auto audioTrkBuf = getSafeBusBuffer(8);

    // Setup Drum Stem Routing Context
    drumBusRouting.kickBuf   = (kickBuf.getNumChannels() >= 2)   ? &kickBuf   : nullptr;
    drumBusRouting.snareBuf  = (snareBuf.getNumChannels() >= 2)  ? &snareBuf  : nullptr;
    drumBusRouting.breaksBuf = (breaksBuf.getNumChannels() >= 2) ? &breaksBuf : nullptr;
    drumBusRouting.masterBuf = (masterBuf.getNumChannels() >= 2) ? &masterBuf : nullptr;

    // 3. Playhead & Transport Synchronization (Sample-Accurate Sub-Slices)
    // AUDIO-FIX-002: Never let host transport override Standalone playback
    if (wrapperType != wrapperType_Standalone && useHostTransport.load(std::memory_order_relaxed))
    {
        if (auto* playHead = getPlayHead())
        {
            if (auto positionInfo = playHead->getPosition())
            {
                if (auto bpm = positionInfo->getBpm())
                {
                    cachedHostBpm.store(*bpm, std::memory_order_relaxed);
                    transportController.setBpm(*bpm);
                }

                const bool hostIsPlaying = positionInfo->getIsPlaying();
                cachedHostPlaying.store(hostIsPlaying, std::memory_order_relaxed);
                if (auto timeInSamples = positionInfo->getTimeInSamples())
                {
                    cachedHostSamplePos.store(*timeInSamples, std::memory_order_relaxed);
                    if (hostIsPlaying)
                        transportController.setHostPositionDirect(*timeInSamples);
                }

                if (hostIsPlaying)
                    transportController.play();
                else
                    transportController.pause();
            }
        }
    }

    std::array<DSGNRG::Engine::PlayheadSlice, 2> slices;
    const int sliceCount = transportController.advanceBlockSlices(numSamples, slices);

    const bool isNowPlaying = transportController.isPlaying();
    const bool wantsFadeIn = fadeInRequested.exchange(false, std::memory_order_acq_rel)
                          || (!lastBlockWasPlaying && isNowPlaying);
    if (wantsFadeIn && isNowPlaying)
    {
        // AUDIO-FIX-001: Immediately cancel any in-flight FadingOut on rapid Pause -> Play
        // so killAllVoicesOnAudioThread() never wipes newly resumed playback.
        const int fadeSamples = std::max(64, static_cast<int>(0.004 * sampleRate));
        if (transportFadeState == TransportFadeState::FadingOut)
        {
            transportFadeState = TransportFadeState::FadingIn;
            transportFadeStep = std::max(1.0e-4f, (1.0f - transportFadeGain) / static_cast<float>(fadeSamples));
        }
        else
        {
            transportFadeState = TransportFadeState::FadingIn;
            transportFadeGain = 0.0f;
            transportFadeStep = 1.0f / static_cast<float>(fadeSamples);
        }
    }
    lastBlockWasPlaying = isNowPlaying;

    uint8_t midSeq = sequenceMiddleAndDirty.load(std::memory_order_acquire);
    if (midSeq & 0x04u)
    {
        const uint8_t swapped = sequenceMiddleAndDirty.exchange(
            static_cast<uint8_t>(sequenceReaderSlot & 0x03u), std::memory_order_acq_rel);
        sequenceReaderSlot = static_cast<uint8_t>(swapped & 0x03u);
        sequenceReadCursor = 0;
        prevArrangePosSec = -1.0;
    }

    if (sliceCount > 0 && transportFadeState != TransportFadeState::FadingOut)
    {
        currentPlayheadPositionSamples.store(slices[0].startSample, std::memory_order_relaxed);
        const auto& activeSeq = sequenceSlots[sequenceReaderSlot];
        if (!activeSeq.empty())
        {
            for (int s = 0; s < sliceCount; ++s)
            {
                const auto& slice = slices[s];
                if (slice.numSamples <= 0) continue;

                const double startS = static_cast<double>(slice.startSample);
                const double endS = static_cast<double>(slice.endSample);

                if (prevArrangePosSec < 0.0 || startS < prevArrangePosSec || std::abs(startS - prevArrangePosSec) > 1.0)
                {
                    // On loop wrap-around (startS < prevArrangePosSec), release any held notes right before beat 1
                    // so monophonic/legato synths retrigger cleanly on Pass 2+.
                    if (prevArrangePosSec >= 0.0 && startS < prevArrangePosSec)
                    {
                        const int wrapOffset = juce::jlimit(0, numSamples - 1, slice.bufferOffset);
                        for (int ch = 1; ch <= 12; ++ch)
                            midiMessages.addEvent(juce::MidiMessage::allNotesOff(ch), wrapOffset);
                    }
                    auto it = std::lower_bound(activeSeq.begin(), activeSeq.end(), startS,
                        [](const FlatMidiEvent& ev, double target) { return ev.samplePos < target; });
                    sequenceReadCursor = static_cast<size_t>(std::distance(activeSeq.begin(), it));
                }

                const size_t seqLen = activeSeq.size();
                while (sequenceReadCursor < seqLen && activeSeq[sequenceReadCursor].samplePos < endS)
                {
                    const auto& ev = activeSeq[sequenceReadCursor];
                    if (ev.samplePos >= startS)
                    {
                        const int sampleOffset = slice.bufferOffset + static_cast<int>(ev.samplePos - startS);
                        midiMessages.addEvent(ev.message, juce::jlimit(0, numSamples - 1, sampleOffset));
                    }
                    ++sequenceReadCursor;
                }
                prevArrangePosSec = endS;
            }
        }
    }

    // 4. Real-Time Lock-Free MIDI Extraction (Zero Heap Allocations)
    if (transportFadeState != TransportFadeState::FadingOut)
        midiQueue.drainInto(midiMessages, numSamples);

    // 4a. Capture live MIDI input when RecordingEngine is active
    if (recordingEngine.isRecording())
        recordingEngine.captureMidiOnAudioThread(transportController.getSamplePosition(), midiMessages);

    // 4b. Filter incoming MIDI against Track Mute / Solo bitmasks (Zero heap alloc)
    const uint16_t muteMask = channelMuteMask.load(std::memory_order_relaxed);
    const uint16_t soloMask = channelSoloMask.load(std::memory_order_relaxed);
    if (muteMask != 0 || soloMask != 0)
    {
        filteredMidiScratch.clear();
        for (const auto metadata : midiMessages)
        {
            const auto msg = metadata.getMessage();
            const int ch = msg.getChannel();
            if (ch >= 1 && ch <= 16)
            {
                const uint16_t bit = static_cast<uint16_t>(1u << (ch - 1));
                if ((muteMask & bit) != 0)
                    continue;
                if (soloMask != 0 && (soloMask & bit) == 0)
                    continue;
            }
            filteredMidiScratch.addEvent(msg, metadata.samplePosition);
        }
        midiMessages.swapWith(filteredMidiScratch);
    }

    // 4c. Lock-Free Real-Time Automation Evaluator (Track + Composite Clip Layers)
    automationEngine.processBlock(
        transportController.getPositionBeats(),
        transportController.isPlaying(),
        midiMessages,
        [this](int trackIdx, int slotIdx, int paramIdx, float normVal)
        {
            hostManager.setPluginParameterRT(trackIdx, slotIdx, paramIdx, normVal);
        });

    // 5. Inspect Channel 10 Note 36 (Kick) for instant sub ducking and scan for Channel 12 Break Slicer events
    bool hasChannel12Events = false;
    for (const auto metadata : midiMessages)
    {
        const auto msg = metadata.getMessage();
        const int ch = msg.getChannel();
        // MIDI-LEARN-002: Capture hardware/host CC & Note-On into lock-free ring buffer (zero-alloc)
        if (msg.isController())
        {
            pushMidiLearnEventRT(0,
                                 static_cast<uint8_t>(std::max(0, ch - 1)),
                                 static_cast<uint8_t>(msg.getControllerNumber() & 0x7F),
                                 static_cast<uint8_t>(msg.getControllerValue() & 0x7F));
        }
        else if (msg.isNoteOn() && msg.getVelocity() > 0)
        {
            pushMidiLearnEventRT(1,
                                 static_cast<uint8_t>(std::max(0, ch - 1)),
                                 static_cast<uint8_t>(msg.getNoteNumber() & 0x7F),
                                 static_cast<uint8_t>(msg.getVelocity() & 0x7F));
        }

        if (ch == 10 && msg.isNoteOn() && msg.getNoteNumber() == 36)
        {
            for (auto* voice : cachedSubVoices)
                if (voice != nullptr) voice->triggerKickSidechain();
        }
        else if (ch == 12)
        {
            hasChannel12Events = true;
        }
    }

    // 5b. Phase 3: Drain Realtime Event Bus & Update Macro / LFO Modulation Sources
    if (paramPointers.macro_1)
        modMatrix.setSourceValue(DSGNRG::DSP::ModSource::Macro1, paramPointers.macro_1->load(std::memory_order_relaxed));
    if (paramPointers.macro_2)
        modMatrix.setSourceValue(DSGNRG::DSP::ModSource::Macro2, paramPointers.macro_2->load(std::memory_order_relaxed));

    // Advance internal tempo-synced LFOs (LFO1: 1/4, LFO2: 1/2, LFO3: 1/8, LFO4: 2-bar)
    {
        const float currentBpm = paramPointers.tempo ? paramPointers.tempo->load(std::memory_order_relaxed) : 174.0f;
        const float beatsPerSec = std::max(1.0f, currentBpm / 60.0f);
        const float lfoRatesHz[4] = {
            beatsPerSec * 1.0f,
            beatsPerSec * 0.5f,
            beatsPerSec * 2.0f,
            beatsPerSec * 0.125f
        };
        const float blockDurSec = static_cast<float>(numSamples) / static_cast<float>(sampleRate);
        for (int i = 0; i < 4; ++i)
        {
            lfoPhases[i] += lfoRatesHz[i] * blockDurSec;
            lfoPhases[i] -= std::floor(lfoPhases[i]);
            const float lfoVal = NeuroMod::DSP::FastMath::sinPhase01(lfoPhases[i]);
            modMatrix.setSourceValue(
                static_cast<DSGNRG::DSP::ModSource>(static_cast<int>(DSGNRG::DSP::ModSource::LFO1) + i),
                lfoVal);
        }
        modMatrix.setSourceValue(DSGNRG::DSP::ModSource::EnvFollower1, envFollowerState);

        // GDAW-001: Advance Chaotic Attractor Bank (Lorenz / Rössler / Hénon)
        chaosBank.processBlock(numSamples, sampleRate);
        modMatrix.setSourceValue(DSGNRG::DSP::ModSource::ChaosLorenz, chaosBank.getLorenzValue());
        modMatrix.setSourceValue(DSGNRG::DSP::ModSource::ChaosRossler, chaosBank.getRosslerValue());
        modMatrix.setSourceValue(DSGNRG::DSP::ModSource::ChaosHenon, chaosBank.getHenonValue());
    }

    DSGNRG::Core::RealtimeEvent busEv;
    while (eventBus.pop(busEv))
    {
        if (busEv.type == DSGNRG::Core::RealtimeEventType::CV)
        {
            if (busEv.targetId < static_cast<uint16_t>(DSGNRG::DSP::ModSource::Count))
                modMatrix.setSourceValue(static_cast<DSGNRG::DSP::ModSource>(busEv.targetId), busEv.payload.cv.value);
        }
        else if (busEv.type == DSGNRG::Core::RealtimeEventType::Trigger)
        {
            if (busEv.targetId == 36)
            {
                for (auto* voice : cachedSubVoices)
                    if (voice != nullptr) voice->triggerKickSidechain();
            }
        }
    }

    // 5c. Phase 3: Compute Sub-Block Linear Interpolation
    modMatrix.processSubBlock(numSamples);

    // 5d. Phase 3: Propagate APVTS Parameters & Modulations into Cached Synth Voices (Zero dynamic_cast)
    if (paramPointers.reese_cutoff)
    {
        DSGNRG::Synth::NeuroReeseParams rParams;
        rParams.cutoffHz = paramPointers.reese_cutoff->load(std::memory_order_relaxed);
        rParams.resonance = paramPointers.reese_res ? paramPointers.reese_res->load(std::memory_order_relaxed) : 3.5f;
        rParams.detuneCents = paramPointers.reese_detune ? paramPointers.reese_detune->load(std::memory_order_relaxed) : 18.0f;
        rParams.spread = paramPointers.reese_spread ? paramPointers.reese_spread->load(std::memory_order_relaxed) : 0.75f;
        rParams.subMix = paramPointers.reese_sub_level ? paramPointers.reese_sub_level->load(std::memory_order_relaxed) : 0.5f;
        rParams.drive = paramPointers.reese_drive ? paramPointers.reese_drive->load(std::memory_order_relaxed) : 2.4f;
        rParams.morph = paramPointers.reese_morph ? paramPointers.reese_morph->load(std::memory_order_relaxed) : 0.5f;
        rParams.octave = paramPointers.reese_octave ? paramPointers.reese_octave->load(std::memory_order_relaxed) : 0.0f;
        rParams.attack = paramPointers.reese_attack ? paramPointers.reese_attack->load(std::memory_order_relaxed) : 0.008f;
        rParams.decay = paramPointers.reese_decay ? paramPointers.reese_decay->load(std::memory_order_relaxed) : 0.45f;
        rParams.sustain = paramPointers.reese_sustain ? paramPointers.reese_sustain->load(std::memory_order_relaxed) : 0.85f;
        rParams.release = paramPointers.reese_release ? paramPointers.reese_release->load(std::memory_order_relaxed) : 0.12f;

        rParams.enableCrossoverMatrix = true;
        rParams.enableFormantPad = true;
        rParams.crossoverLowHz = paramPointers.reese_xover_low
            ? paramPointers.reese_xover_low->load(std::memory_order_relaxed) : 120.0f;
        rParams.crossoverHighHz = paramPointers.reese_xover_high
            ? paramPointers.reese_xover_high->load(std::memory_order_relaxed) : 2200.0f;
        rParams.foldDrive = paramPointers.reese_fold_drive
            ? paramPointers.reese_fold_drive->load(std::memory_order_relaxed) : rParams.drive;
        rParams.foldMorph = paramPointers.reese_fold_morph
            ? paramPointers.reese_fold_morph->load(std::memory_order_relaxed)
            : std::clamp((rParams.drive - 1.0f) / 9.0f, 0.0f, 1.0f);
        rParams.foldBias = paramPointers.reese_fold_bias
            ? paramPointers.reese_fold_bias->load(std::memory_order_relaxed) : 0.0f;
        rParams.formantX = paramPointers.reese_formant_x
            ? paramPointers.reese_formant_x->load(std::memory_order_relaxed) : rParams.morph;
        rParams.formantY = paramPointers.reese_formant_y
            ? paramPointers.reese_formant_y->load(std::memory_order_relaxed) : 0.5f;
        const float formantResVal = paramPointers.reese_formant_res
            ? paramPointers.reese_formant_res->load(std::memory_order_relaxed) : 3.5f;
        rParams.formantResonanceBoost = std::clamp(formantResVal / 3.5f, 0.25f, 4.0f);

        const float modCutoff = modMatrix.getModulation(DSGNRG::DSP::ModDestination::ReeseCutoff);
        const float modRes = modMatrix.getModulation(DSGNRG::DSP::ModDestination::ReeseResonance);
        const float modDetune = modMatrix.getModulation(DSGNRG::DSP::ModDestination::ReeseDetune);
        const float modDrive = modMatrix.getModulation(DSGNRG::DSP::ModDestination::ReeseDrive);
        const float modSub = modMatrix.getModulation(DSGNRG::DSP::ModDestination::ReeseSubLevel);
        const float modFoldDrive = modDrive;
        const float modFoldMorph = modDrive * 0.5f;
        const float modFormantX = modCutoff * 0.5f;
        const float modFormantY = modRes * 0.5f;

        for (auto* voice : cachedReeseVoices)
        {
            if (voice != nullptr)
            {
                voice->setParameters(rParams);
                voice->setModulation(modCutoff, modRes, modDetune, modDrive, modSub,
                                     modFoldDrive, modFoldMorph, modFormantX, modFormantY);
            }
        }
    }

    if (paramPointers.sub808_decay)
    {
        DSGNRG::Synth::SubLock808Params sParams;
        sParams.decaySec = paramPointers.sub808_decay->load(std::memory_order_relaxed);
        sParams.pitchDecaySec = paramPointers.sub808_pitch_decay ? paramPointers.sub808_pitch_decay->load(std::memory_order_relaxed) : 0.045f;
        sParams.harmonicDrive = paramPointers.sub808_drive ? paramPointers.sub808_drive->load(std::memory_order_relaxed) : 0.25f;
        sParams.glideSec = paramPointers.sub808_glide ? paramPointers.sub808_glide->load(std::memory_order_relaxed) : 0.03f;
        sParams.snap = paramPointers.sub808_snap ? paramPointers.sub808_snap->load(std::memory_order_relaxed) : 0.35f;
        sParams.punchSemi = paramPointers.sub808_punch ? paramPointers.sub808_punch->load(std::memory_order_relaxed) : 24.0f;
        sParams.subLevel = paramPointers.sub808_sub_level ? paramPointers.sub808_sub_level->load(std::memory_order_relaxed) : 1.0f;
        sParams.tuneSemi = paramPointers.sub808_tune ? paramPointers.sub808_tune->load(std::memory_order_relaxed) : 0.0f;

        const float modPitchDecay = modMatrix.getModulation(DSGNRG::DSP::ModDestination::Sub808PitchDecay);
        const float modDrive = modMatrix.getModulation(DSGNRG::DSP::ModDestination::Sub808Drive);
        const float modGlide = modMatrix.getModulation(DSGNRG::DSP::ModDestination::Sub808Glide);

        for (auto* voice : cachedSubVoices)
        {
            if (voice != nullptr)
            {
                voice->setParameters(sParams);
                voice->setModulation(modPitchDecay, modDrive, modGlide);
            }
        }
    }

    if (paramPointers.verve_wt_pos)
    {
        DSGNRG::Synth::LiquidVerveParams vParams;
        vParams.wtPos = paramPointers.verve_wt_pos->load(std::memory_order_relaxed);
        vParams.cutoffHz = paramPointers.verve_cutoff ? paramPointers.verve_cutoff->load(std::memory_order_relaxed) : 2200.0f;
        vParams.resonance = paramPointers.verve_resonance ? paramPointers.verve_resonance->load(std::memory_order_relaxed) : 2.0f;
        vParams.warp = paramPointers.verve_warp ? paramPointers.verve_warp->load(std::memory_order_relaxed) : 0.0f;
        vParams.chorusRateHz = paramPointers.verve_lfo_rate ? paramPointers.verve_lfo_rate->load(std::memory_order_relaxed) : 0.8f;
        vParams.chorusDepth = paramPointers.verve_lfo_depth ? paramPointers.verve_lfo_depth->load(std::memory_order_relaxed) : 0.45f;
        vParams.attackSec = paramPointers.verve_attack ? paramPointers.verve_attack->load(std::memory_order_relaxed) : 0.08f;
        vParams.releaseSec = paramPointers.verve_release ? paramPointers.verve_release->load(std::memory_order_relaxed) : 0.35f;

        const float modWtPos = modMatrix.getModulation(DSGNRG::DSP::ModDestination::VerveWavetablePos);
        const float modCutoff = modMatrix.getModulation(DSGNRG::DSP::ModDestination::VerveFilterCutoff);

        for (auto* voice : cachedVerveVoices)
        {
            if (voice != nullptr)
            {
                voice->setParameters(vParams);
                voice->setModulation(modWtPos, modCutoff);
            }
        }
    }

    // Drum pitch modulation
    const float modDrumPitch = modMatrix.getModulation(DSGNRG::DSP::ModDestination::DrumPitch);
    synthDrums.setPitchModulation(modDrumPitch);

    // 6. Voice Rendering with Automatic Stereo Fallback
    auto renderToBusOrMaster = [&](juce::Synthesiser& synth, juce::AudioBuffer<float>& busBuf) {
        if (busBuf.getNumChannels() >= 2)
            synth.renderNextBlock(busBuf, midiMessages, 0, numSamples);
        else if (masterBuf.getNumChannels() >= 2)
            synth.renderNextBlock(masterBuf, midiMessages, 0, numSamples);
    };

    renderToBusOrMaster(synthSub, subBuf);     // Channel 1 -> Sub Bass Out (or Master)
    renderToBusOrMaster(synthReese, reeseBuf); // Channel 2 -> Reese Out (or Master)
    renderToBusOrMaster(synthPad, padsBuf);    // Channel 3/4 -> Pads Out (or Master)

    // GDAW-001: Feed audio-rate modulation taps from Sub & Reese buses into ModulationMatrix
    if (subBuf.getNumChannels() > 0)
        modMatrix.pushAudioRateTap(DSGNRG::DSP::ModSource::AudioRateSub, subBuf.getReadPointer(0), numSamples);
    if (reeseBuf.getNumChannels() > 0)
        modMatrix.pushAudioRateTap(DSGNRG::DSP::ModSource::AudioRateReese, reeseBuf.getReadPointer(0), numSamples);

    // Render Native Drum Sampler directly to drumBusRouting buffers (Bus 1 kick, Bus 2 snare, Bus 3 breaks, fallback masterBuf)
    synthDrums.renderNextBlock(masterBuf, midiMessages, 0, numSamples);

    // Milestone 2: Render Spectral Break Slicer with sample-accurate Ch 12 sub-block splitting
    juce::AudioBuffer<float>* breakDestBuffer = (drumBusRouting.breaksBuf != nullptr)
        ? drumBusRouting.breaksBuf : drumBusRouting.masterBuf;
    if (breakDestBuffer != nullptr && breakDestBuffer->getNumChannels() > 0)
    {
        float* const* breakPtrs = breakDestBuffer->getArrayOfWritePointers();
        const int breakCh = breakDestBuffer->getNumChannels();
        if (!hasChannel12Events)
        {
            breakSlicer.renderNextBlock(breakPtrs, breakCh, 0, numSamples);
        }
        else
        {
            int breakCursor = 0;
            for (const auto metadata : midiMessages)
            {
                const auto msg = metadata.getMessage();
                if (msg.getChannel() != 12)
                    continue;

                const int samplePos = juce::jlimit(breakCursor, numSamples, metadata.samplePosition);
                if (samplePos > breakCursor)
                {
                    breakSlicer.renderNextBlock(breakPtrs, breakCh, breakCursor, samplePos - breakCursor);
                    breakCursor = samplePos;
                }
                if (msg.isNoteOn())
                    breakSlicer.noteOn(12, msg.getNoteNumber(), msg.getFloatVelocity());
                else if (msg.isNoteOff())
                    breakSlicer.noteOff(12, msg.getNoteNumber());
            }
            if (breakCursor < numSamples)
                breakSlicer.renderNextBlock(breakPtrs, breakCh, breakCursor, numSamples - breakCursor);
        }
    }

    // 6b. Phase 5.2: Process per-track hosted VST3/LV2 plugins on discrete track buses before Channel Strip & Master summing
    hostManager.updateTransportState(
        transportController.getBpm(),
        transportController.isPlaying(),
        transportController.getSamplePosition(),
        sampleRate);

    // Render Native Audio Track Clips into discrete Track 7 (audioTrkBuf) so Audio Tracks get EQ/Vol/Pan/Sends too
    if (audioTrkBuf.getNumChannels() > 0 && numSamples > 0 && isNowPlaying)
    {
        const int64_t playSample = (sliceCount > 0) ? slices[0].startSample : transportController.getSamplePosition();
        audioTrackEngine.renderBlock(playSample, audioTrkBuf);
    }

    juce::AudioBuffer<float>* trackBuses[8] = {
        &kickBuf, &snareBuf, &breaksBuf, &subBuf, &reeseBuf, &padsBuf, &leadsBuf, &audioTrkBuf
    };
    static constexpr int kTrackMidiChannels[8] = { 10, 11, 12, 1, 2, 3, 4, 5 };

    for (int t = 0; t < 8; ++t)
    {
        auto* tb = trackBuses[t];
        if (tb->getNumChannels() > 0 && numSamples > 0)
        {
            hostManager.processTrackPlugins(t, *tb, midiMessages);
            trackChannelEqs[static_cast<size_t>(t)].processBlock(*tb, numSamples);
        }
    }

    // 7. Aux Send / Return Graph (PRO-DAW-006) + Track Fader / Pan / Mute-Solo + Master Summing
    auxBusProcessor.computeSidechainEnvelope(kickBuf, snareBuf, numSamples);
    auxBusProcessor.clearAuxInputs(numSamples);

    const uint16_t muteBits = channelMuteMask.load(std::memory_order_relaxed);
    const uint16_t soloBits = channelSoloMask.load(std::memory_order_relaxed);
    const bool sendToMaster = masterSendEnabled.load(std::memory_order_relaxed);

    for (int t = 0; t < 8; ++t)
    {
        auto& tb = *trackBuses[t];
        if (tb.getNumChannels() < 2 || numSamples <= 0)
            continue;

        const size_t ti = static_cast<size_t>(t);
        const bool isPreFader = trackPreFader[ti].load(std::memory_order_relaxed);

        // Pre-fader Aux 1..3 tap
        if (isPreFader)
        {
            for (int a = 0; a < 3; ++a)
            {
                const float sendAmt = trackAuxSends[ti][static_cast<size_t>(a)].load(std::memory_order_relaxed);
                if (sendAmt > 1.0e-4f)
                    auxBusProcessor.addSend(a, tb, numSamples, sendAmt);
            }
        }

        // Mute / Solo audio-level gating
        const uint16_t chBit = static_cast<uint16_t>(1u << (kTrackMidiChannels[t] - 1));
        const bool isSilenced = ((muteBits & chBit) != 0) || (soloBits != 0 && (soloBits & chBit) == 0);

        // Constant-power stereo pan law (pan = -1..+1 -> theta = 0..pi/2, scaled by sqrt(2) so center = 1.0 unity)
        const float vol = isSilenced ? 0.0f : trackVolumeGains[ti].load(std::memory_order_relaxed);
        const float pan = trackPanValues[ti].load(std::memory_order_relaxed);
        const float theta = (pan + 1.0f) * 0.25f * juce::MathConstants<float>::pi;
        constexpr float kSqrt2 = 1.41421356f;
        const float targetGainL = vol * std::cos(theta) * kSqrt2;
        const float targetGainR = vol * std::sin(theta) * kSqrt2;

        smoothedTrackGainL[ti].setTargetValue(targetGainL);
        smoothedTrackGainR[ti].setTargetValue(targetGainR);

        float* chL = tb.getWritePointer(0);
        float* chR = tb.getWritePointer(1);
        for (int i = 0; i < numSamples; ++i)
        {
            chL[i] *= smoothedTrackGainL[ti].getNextValue();
            chR[i] *= smoothedTrackGainR[ti].getNextValue();
        }

        // AUX 4: Kick/Snare Dynamic Sidechain Ducking
        const float scSend = trackAuxSends[ti][3].load(std::memory_order_relaxed);
        if (scSend > 1.0e-4f && !isSilenced)
            auxBusProcessor.applySidechainDucking(tb, numSamples, scSend);

        // Post-fader Aux 1..3 tap
        if (!isPreFader && !isSilenced)
        {
            for (int a = 0; a < 3; ++a)
            {
                const float sendAmt = trackAuxSends[ti][static_cast<size_t>(a)].load(std::memory_order_relaxed);
                if (sendAmt > 1.0e-4f)
                    auxBusProcessor.addSend(a, tb, numSamples, sendAmt);
            }
        }

        // Update discrete per-track peak meter
        const float trkPeak = std::max(tb.getMagnitude(0, 0, numSamples), tb.getMagnitude(1, 0, numSamples));
        telemetryFifo.updateTrackPeak(t, trkPeak);

        if (sendToMaster && masterBuf.getNumChannels() >= 2)
        {
            masterBuf.addFrom(0, 0, tb, 0, 0, numSamples, 1.0f);
            masterBuf.addFrom(1, 0, tb, 1, 0, numSamples, 1.0f);
        }
    }

    // Sum AUX 1 (Crush), AUX 2 (Reverb), AUX 3 (Ping-Pong 1/8D Delay) wet returns into Master
    if (sendToMaster && masterBuf.getNumChannels() >= 2 && numSamples > 0)
        auxBusProcessor.processAndSumToMaster(masterBuf, numSamples, transportController.getBpm());

    // 7a. Process master-bus / unassigned hosted 3rd-party VST3/LV2 plugins
    if (masterBuf.getNumChannels() > 0 && numSamples > 0)
        hostManager.processMasterPlugins(masterBuf, midiMessages);

    // 7a2. Metronome Click (Audio Tracks already mixed via track 7 above)
    if (masterBuf.getNumChannels() > 0 && numSamples > 0 && isNowPlaying)
    {
        const int64_t playSample = (sliceCount > 0) ? slices[0].startSample : transportController.getSamplePosition();
        recordingEngine.renderMetronomeOnAudioThread(playSample, sampleRate, transportController.getBpm(), masterBuf);
    }

    // 7a3. 8-Slot Stereo Live Looper & 30s Retro-Grab Engine
    if (masterBuf.getNumChannels() > 0 && numSamples > 0)
    {
        liveLooper.processBlock(masterBuf);
    }

    // 7b. Master Filter & Master Saturation / Envelope Follower Update
    if (masterBuf.getNumChannels() > 0 && numSamples > 0)
    {
        const float baseMasterCutoff = paramPointers.master_cutoff
            ? paramPointers.master_cutoff->load(std::memory_order_relaxed) : 20000.0f;
        const float baseMasterRes = paramPointers.master_resonance
            ? paramPointers.master_resonance->load(std::memory_order_relaxed) : 0.707f;
        const float modMasterCutoff = modMatrix.getModulation(DSGNRG::DSP::ModDestination::MasterFilterCutoff);
        const float modMasterDist = modMatrix.getModulation(DSGNRG::DSP::ModDestination::MasterDistortion);

        const float effMasterCutoff = juce::jlimit(20.0f, 20000.0f, baseMasterCutoff * std::exp2f(modMasterCutoff * 4.0f));
        const float effMasterRes = juce::jlimit(0.1f, 5.0f, baseMasterRes);

        smoothedMasterCutoff.setTargetValue(effMasterCutoff);
        if (std::abs(effMasterRes - lastMasterResonance) > 1.0e-4f)
        {
            lastMasterResonance = effMasterRes;
            masterFilter.setResonance(effMasterRes);
        }

        const bool filterActive = (effMasterCutoff < 19900.0f) || smoothedMasterCutoff.isSmoothing() || (std::abs(effMasterRes - 0.707f) > 0.05f);
        const float driveGain = 1.0f + std::max(0.0f, modMasterDist) * 2.5f;
        const bool distActive = (driveGain > 1.005f);

        float blockPeak = 0.0f;
        const int numCh = std::min(2, masterBuf.getNumChannels());

        if (!filterActive && !distActive)
        {
            for (int ch = 0; ch < numCh; ++ch)
            {
                const float* data = masterBuf.getReadPointer(ch);
                for (int i = 0; i < numSamples; ++i)
                    blockPeak = std::max(blockPeak, std::abs(data[i]));
            }
        }
        else
        {
            float* const ch0 = masterBuf.getWritePointer(0);
            float* const ch1 = (numCh > 1) ? masterBuf.getWritePointer(1) : nullptr;
            constexpr int kMasterCtrlStride = 32;
            for (int pos = 0; pos < numSamples; pos += kMasterCtrlStride)
            {
                const int endPos = std::min(pos + kMasterCtrlStride, numSamples);
                const int stepLen = endPos - pos;
                if (filterActive)
                {
                    masterFilter.setCutoffFrequency(smoothedMasterCutoff.getNextValue());
                    if (stepLen > 1)
                        smoothedMasterCutoff.skip(stepLen - 1);
                }

                for (int i = pos; i < endPos; ++i)
                {
                    float s0 = ch0[i];
                    if (filterActive) s0 = masterFilter.processSample(0, s0);
                    if (distActive)   s0 = NeuroMod::DSP::FastMath::fastTanh(s0 * driveGain);
                    ch0[i] = s0;
                    blockPeak = std::max(blockPeak, std::abs(s0));

                    if (ch1 != nullptr)
                    {
                        float s1 = ch1[i];
                        if (filterActive) s1 = masterFilter.processSample(1, s1);
                        if (distActive)   s1 = NeuroMod::DSP::FastMath::fastTanh(s1 * driveGain);
                        ch1[i] = s1;
                        blockPeak = std::max(blockPeak, std::abs(s1));
                    }
                }
            }
        }

        const float envCoeff = std::exp(-static_cast<float>(numSamples) / (0.025f * static_cast<float>(sampleRate)));
        envFollowerState = envCoeff * envFollowerState + (1.0f - envCoeff) * std::min(1.0f, blockPeak);
    }

    // 7c. Master Transport Anti-Click Micro-Fade Envelope (Play Fade-In / Stop Fade-Out)
    if (transportFadeState != TransportFadeState::Idle && numSamples > 0)
    {
        juce::AudioBuffer<float>* activeBuses[] = {
            &masterBuf, &kickBuf, &snareBuf, &breaksBuf, &subBuf, &reeseBuf, &padsBuf, &leadsBuf
        };

        const float startGain = transportFadeGain;
        const bool fadingOut = (transportFadeState == TransportFadeState::FadingOut);
        const float step = fadingOut ? -transportFadeStep : transportFadeStep;

        for (auto* busPtr : activeBuses)
        {
            const int chCount = busPtr->getNumChannels();
            if (chCount <= 0) continue;
            for (int ch = 0; ch < chCount; ++ch)
            {
                float* samples = busPtr->getWritePointer(ch);
                float g = startGain;
                for (int i = 0; i < numSamples; ++i)
                {
                    g = std::clamp(g + step, 0.0f, 1.0f);
                    samples[i] *= g;
                }
            }
        }

        transportFadeGain = std::clamp(startGain + step * static_cast<float>(numSamples), 0.0f, 1.0f);

        if (fadingOut && transportFadeGain <= 1.0e-6f)
        {
            killAllVoicesOnAudioThread(midiMessages, numSamples);
            transportFadeState = TransportFadeState::Idle;
            transportFadeGain = 1.0f;
            transportFadeStep = 0.0f;
            lastBlockWasPlaying = false;
        }
        else if (!fadingOut && transportFadeGain >= 1.0f - 1.0e-6f)
        {
            transportFadeState = TransportFadeState::Idle;
            transportFadeGain = 1.0f;
            transportFadeStep = 0.0f;
        }
    }

    // 7d. Master Volume Gain (smoothed) & Monitor MONO Sum
    if (masterBuf.getNumChannels() > 0 && numSamples > 0)
    {
        smoothedMasterGain.setTargetValue(masterVolumeGain.load(std::memory_order_relaxed));
        const bool monoSum = masterMonitorMono.load(std::memory_order_relaxed);
        float* mL = masterBuf.getWritePointer(0);
        float* mR = (masterBuf.getNumChannels() > 1) ? masterBuf.getWritePointer(1) : nullptr;
        for (int i = 0; i < numSamples; ++i)
        {
            const float mg = smoothedMasterGain.getNextValue();
            float l = mL[i] * mg;
            float r = (mR != nullptr) ? (mR[i] * mg) : l;
            if (monoSum)
            {
                const float mono = 0.5f * (l + r);
                l = mono;
                r = mono;
            }
            mL[i] = l;
            if (mR != nullptr) mR[i] = r;
        }
    }

    // 8. Stream Audio Telemetry Frame
    telemetryFifo.pushAudioBlock(masterBuf, kickBuf, subBuf, reeseBuf, 0, numSamples,
                                 static_cast<float>(currentPlayheadPositionSamples.load(std::memory_order_relaxed)));

    // 9. Clear drum bus routing context to prevent dangling pointers to stack buffers
    drumBusRouting.kickBuf = nullptr;
    drumBusRouting.snareBuf = nullptr;
    drumBusRouting.breaksBuf = nullptr;
    drumBusRouting.masterBuf = nullptr;
}

bool DSGNRGAudioProcessor::hasEditor() const
{
    if (headlessUiMode.load(std::memory_order_relaxed))
        return false;
#if defined(DSGNRG_HEADLESS) && DSGNRG_HEADLESS
    return false;
#elif JUCE_MODULE_AVAILABLE_juce_gui_basics
    return true;
#else
    return false;
#endif
}

#if !(defined(DSGNRG_HEADLESS) && DSGNRG_HEADLESS) && JUCE_MODULE_AVAILABLE_juce_gui_basics
#include "WebPluginEditor.h"
#endif

juce::AudioProcessorEditor* DSGNRGAudioProcessor::createEditor()
{
    if (headlessUiMode.load(std::memory_order_relaxed))
        return nullptr;
#if defined(DSGNRG_HEADLESS) && DSGNRG_HEADLESS
    return nullptr;
#elif JUCE_MODULE_AVAILABLE_juce_gui_basics
    writeDebug("createEditor() called.");
#if JUCE_WEB_BROWSER
    try
    {
        writeDebug("Attempting to construct DSGNRG::UI::WebPluginEditor...");
        auto* editor = new DSGNRG::UI::WebPluginEditor(*this);
        writeDebug("WebPluginEditor constructed successfully.");
        return editor;
    }
    catch (const std::exception& e)
    {
        writeDebug("Exception constructing WebPluginEditor: " + juce::String(e.what()));
        return new DSGNRGAudioProcessorEditor(*this);
    }
    catch (...)
    {
        writeDebug("Unknown exception constructing WebPluginEditor, falling back to DSGNRGAudioProcessorEditor.");
        return new DSGNRGAudioProcessorEditor(*this);
    }
#else
    return new DSGNRGAudioProcessorEditor(*this);
#endif
#else
    return nullptr;
#endif
}

void DSGNRGAudioProcessor::getStateInformation(juce::MemoryBlock& destData)
{
    auto state = apvts.copyState();

    // Serialize Modulation Matrix configuration
    juce::ValueTree matrixTree("ModulationMatrix");
    for (size_t i = 0; i < DSGNRG::DSP::ModulationMatrix::kMaxSlots; ++i)
    {
        const auto slot = modMatrix.getSlot(i);
        if (slot.source != DSGNRG::DSP::ModSource::None || slot.destination != DSGNRG::DSP::ModDestination::None)
        {
            juce::ValueTree slotTree("Slot");
            slotTree.setProperty("index", static_cast<int>(i), nullptr);
            slotTree.setProperty("source", static_cast<int>(slot.source), nullptr);
            slotTree.setProperty("destination", static_cast<int>(slot.destination), nullptr);
            slotTree.setProperty("amount", static_cast<double>(slot.amount), nullptr);
            slotTree.setProperty("enabled", slot.enabled != 0, nullptr);
            matrixTree.addChild(slotTree, -1, nullptr);
        }
    }
    state.addChild(matrixTree, -1, nullptr);

    // Serialize Hosted VST3 Plugin States (Phase 5.2)
    auto hostedTree = hostManager.exportHostedStatesToValueTree();
    if (hostedTree.getNumChildren() > 0)
        state.addChild(hostedTree, -1, nullptr);

    std::unique_ptr<juce::XmlElement> xml(state.createXml());
    copyXmlToBinary(*xml, destData);
}

void DSGNRGAudioProcessor::setStateInformation(const void* data, int sizeInBytes)
{
    std::unique_ptr<juce::XmlElement> xmlState(getXmlFromBinary(data, sizeInBytes));
    if (xmlState != nullptr && xmlState->hasTagName(apvts.state.getType()))
    {
        auto vt = juce::ValueTree::fromXml(*xmlState);
        apvts.replaceState(vt);

        // Restore Modulation Matrix slots
        auto matrixTree = vt.getChildWithName("ModulationMatrix");
        if (matrixTree.isValid())
        {
            modMatrix.reset();
            for (int i = 0; i < matrixTree.getNumChildren(); ++i)
            {
                auto slotTree = matrixTree.getChild(i);
                if (slotTree.hasType("Slot"))
                {
                    size_t idx = static_cast<size_t>(static_cast<int>(slotTree.getProperty("index", -1)));
                    int src = slotTree.getProperty("source", 0);
                    int dst = slotTree.getProperty("destination", 0);
                    float amt = static_cast<float>(slotTree.getProperty("amount", 0.0));
                    bool en = slotTree.getProperty("enabled", true);
                    if (idx < DSGNRG::DSP::ModulationMatrix::kMaxSlots)
                    {
                        modMatrix.setSlot(idx, static_cast<DSGNRG::DSP::ModSource>(src),
                                          static_cast<DSGNRG::DSP::ModDestination>(dst),
                                          amt, en);
                    }
                }
            }
        }

        // Restore Hosted VST3 Plugin States (Phase 5.2)
        auto hostedTree = vt.getChildWithName("HostedPlugins");
        if (hostedTree.isValid())
        {
            const double sr = (getSampleRate() > 0.0) ? getSampleRate() : 44100.0;
            const int bs = (getBlockSize() > 0) ? getBlockSize() : 512;
            hostManager.importHostedStatesFromValueTree(hostedTree, sr, bs);
            setLatencySamples(hostManager.getTotalLatencySamples());
        }
    }
}

DSGNRG::Modules::ComposerModule* DSGNRGAudioProcessor::getComposerModule()
{
    return getModule<DSGNRG::Modules::ComposerModule>(COMPOSER_MODULE_ID);
}

DSGNRG::Modules::AIModule* DSGNRGAudioProcessor::getAIModule()
{
    return getModule<DSGNRG::Modules::AIModule>(AI_MODULE_ID);
}

DSGNRG::Modules::ReaperModule* DSGNRGAudioProcessor::getReaperModule()
{
    return getModule<DSGNRG::Modules::ReaperModule>(REAPER_MODULE_ID);
}

DSGNRG::Modules::UIModule* DSGNRGAudioProcessor::getUIModule()
{
    return getModule<DSGNRG::Modules::UIModule>(UI_MODULE_ID);
}

void DSGNRGAudioProcessor::triggerComposition()
{
    if (auto* composer = getComposerModule())
    {
        const float bpm = paramPointers.tempo ? paramPointers.tempo->load(std::memory_order_relaxed) : 174.0f;
        const float comp = paramPointers.complexity ? paramPointers.complexity->load(std::memory_order_relaxed) : 0.75f;
        const int keyIdx = paramPointers.rootKey ? static_cast<int>(paramPointers.rootKey->load(std::memory_order_relaxed)) : 5;

        composer->setTempo(static_cast<double>(bpm));
        composer->setComplexity(static_cast<double>(comp));
        composer->setKey(keyIdx);
        composer->startComposition();

        // Generate 4-bar 8-channel DNB sequence and atomically swap into triple-buffered sequenceSlots
        auto generatedSeq = composer->generateMultiTrackSequence(4);
        auto& targetSeq = sequenceSlots[sequenceWriterSlot];
        targetSeq.clear();
        targetSeq.reserve(static_cast<size_t>(generatedSeq.getNumEvents()));
        for (int i = 0; i < generatedSeq.getNumEvents(); ++i)
        {
            const auto& msg = generatedSeq.getEventPointer(i)->message;
            targetSeq.push_back({ msg.getTimeStamp(), msg });
        }
        std::sort(targetSeq.begin(), targetSeq.end(), [](const FlatMidiEvent& a, const FlatMidiEvent& b)
        {
            return a.samplePos < b.samplePos;
        });
        const uint8_t newMid = static_cast<uint8_t>((sequenceWriterSlot & 0x03u) | 0x04u);
        const uint8_t prev = sequenceMiddleAndDirty.exchange(newMid, std::memory_order_acq_rel);
        sequenceWriterSlot = static_cast<uint8_t>(prev & 0x03u);

        // Enqueue immediate downbeat audition triggers so user hears instant DNB impact
        const int subNote = 24 + (keyIdx % 12);
        const int reeseNote = 36 + (keyIdx % 12);
        midiQueue.push(juce::MidiMessage::noteOn(10, 36, static_cast<juce::uint8>(118)), 0);
        midiQueue.push(juce::MidiMessage::noteOn(12, 36, static_cast<juce::uint8>(105)), 0);
        midiQueue.push(juce::MidiMessage::noteOn(1, subNote, static_cast<juce::uint8>(110)), 0);
        midiQueue.push(juce::MidiMessage::noteOn(2, reeseNote, static_cast<juce::uint8>(108)), 0);
    }
}

void DSGNRGAudioProcessor::sendToReaper()
{
    if (auto* reaper = getReaperModule())
    {
        reaper->connectToReaper();
    }
}

void DSGNRGAudioProcessor::loadAIModel(const std::string& modelPath)
{
    if (auto* ai = getAIModule())
    {
        ai->loadModel(modelPath);
    }
}

void DSGNRGAudioProcessor::initDefaultDrumSounds()
{
    synthDrums.clearVoices();
    synthDrums.clearSounds();
    defaultDrumSamples.clear();

    const double sr = getSampleRate() > 0.0 ? getSampleRate() : 44100.0;

    // 1. Kick Drum (Note 36, Choke Group 1, Bus 1)
    const int kickLen = static_cast<int>(sr * 0.25);
    auto kickBuf = std::make_shared<juce::AudioBuffer<float>>(2, kickLen);
    kickBuf->clear();
    float* kL = kickBuf->getWritePointer(0);
    float* kR = kickBuf->getWritePointer(1);
    double kickPhase = 0.0;
    for (int i = 0; i < kickLen; ++i)
    {
        const double t = static_cast<double>(i) / sr;
        const double freq = 50.0 + 130.0 * std::exp(-t * 28.0);
        kickPhase += (juce::MathConstants<double>::twoPi * freq) / sr;
        const float env = static_cast<float>(std::exp(-t * 14.0));
        const float sample = std::tanh(static_cast<float>(std::sin(kickPhase)) * 1.5f) * env;
        kL[i] = sample;
        kR[i] = sample;
    }
    defaultDrumSamples.push_back(kickBuf);
    synthDrums.addSound(new DSGNRG::Synth::DrumSamplerSound(36, kickBuf, sr, 1, 1));

    // 2. Snare Drum (Note 38, Choke Group 2, Bus 2)
    const int snareLen = static_cast<int>(sr * 0.22);
    auto snareBuf = std::make_shared<juce::AudioBuffer<float>>(2, snareLen);
    snareBuf->clear();
    float* sL = snareBuf->getWritePointer(0);
    float* sR = snareBuf->getWritePointer(1);
    double snarePhase = 0.0;
    uint32_t noiseSeed = 0x12345678;
    for (int i = 0; i < snareLen; ++i)
    {
        const double t = static_cast<double>(i) / sr;
        const double freq = 180.0 + 120.0 * std::exp(-t * 40.0);
        snarePhase += (juce::MathConstants<double>::twoPi * freq) / sr;
        const float toneEnv = static_cast<float>(std::exp(-t * 22.0));
        const float noiseEnv = static_cast<float>(std::exp(-t * 15.0));

        noiseSeed = noiseSeed * 1664525u + 1013904223u;
        const float noise = (static_cast<float>(noiseSeed) / 2147483648.0f) - 1.0f;
        const float sample = (static_cast<float>(std::sin(snarePhase)) * toneEnv * 0.45f) + (noise * noiseEnv * 0.55f);
        sL[i] = sample;
        sR[i] = sample;
    }
    defaultDrumSamples.push_back(snareBuf);
    synthDrums.addSound(new DSGNRG::Synth::DrumSamplerSound(38, snareBuf, sr, 2, 2));

    // 3. Closed Hat (Note 42, Choke Group 3, Bus 3)
    const int chHatLen = static_cast<int>(sr * 0.06);
    auto chHatBuf = std::make_shared<juce::AudioBuffer<float>>(2, chHatLen);
    chHatBuf->clear();
    float* chL = chHatBuf->getWritePointer(0);
    float* chR = chHatBuf->getWritePointer(1);
    for (int i = 0; i < chHatLen; ++i)
    {
        const double t = static_cast<double>(i) / sr;
        const float env = static_cast<float>(std::exp(-t * 70.0));
        noiseSeed = noiseSeed * 1664525u + 1013904223u;
        const float noise = (static_cast<float>(noiseSeed) / 2147483648.0f) - 1.0f;
        const float sample = noise * env * 0.7f;
        chL[i] = sample;
        chR[i] = sample;
    }
    defaultDrumSamples.push_back(chHatBuf);
    synthDrums.addSound(new DSGNRG::Synth::DrumSamplerSound(42, chHatBuf, sr, 3, 3));

    // 4. Open Hat (Note 46, Choke Group 4, Bus 3)
    const int opHatLen = static_cast<int>(sr * 0.40);
    auto opHatBuf = std::make_shared<juce::AudioBuffer<float>>(2, opHatLen);
    opHatBuf->clear();
    float* opL = opHatBuf->getWritePointer(0);
    float* opR = opHatBuf->getWritePointer(1);
    for (int i = 0; i < opHatLen; ++i)
    {
        const double t = static_cast<double>(i) / sr;
        const float env = static_cast<float>(std::exp(-t * 8.0));
        noiseSeed = noiseSeed * 1664525u + 1013904223u;
        const float noise = (static_cast<float>(noiseSeed) / 2147483648.0f) - 1.0f;
        const float sample = noise * env * 0.65f;
        opL[i] = sample;
        opR[i] = sample;
    }
    defaultDrumSamples.push_back(opHatBuf);
    synthDrums.addSound(new DSGNRG::Synth::DrumSamplerSound(46, opHatBuf, sr, 4, 3));

    // 5. Add 16 drum voices
    for (int i = 0; i < 16; ++i)
    {
        auto* voice = new DSGNRG::Synth::DrumSamplerVoice();
        voice->setRoutingContext(&drumBusRouting);
        synthDrums.addVoice(voice);
    }
    synthDrums.syncTypedCaches();

    // 6. Milestone 2: Initialize Spectral Break Slicer with 2-bar Amen Break Synthesis
    const double breakBpm = 174.0;
    const double beatSec = 60.0 / breakBpm;
    const int totalBreakSamples = static_cast<int>(sr * beatSec * 8.0); // 2 bars (8 beats)
    juce::AudioBuffer<float> amenBuffer(2, totalBreakSamples);
    amenBuffer.clear();

    float* bL = amenBuffer.getWritePointer(0);
    float* bR = amenBuffer.getWritePointer(1);

    const double stepSamples = (sr * beatSec) / 4.0; // 16th note step
    uint32_t bSeed = 0x5a17e01;

    for (int step = 0; step < 32; ++step)
    {
        const int64_t onsetSample = static_cast<int64_t>(step * stepSamples);
        if (onsetSample >= totalBreakSamples) break;

        const bool isKick = (step == 0 || step == 10 || step == 11 || step == 16 || step == 26 || step == 27);
        const bool isSnare = (step == 4 || step == 12 || step == 20 || step == 28);
        const bool isGhost = (step == 7 || step == 15 || step == 23 || step == 31);
        const bool isHat = true;

        if (isKick)
        {
            const int hitLen = std::min<int>(static_cast<int>(sr * 0.18), totalBreakSamples - static_cast<int>(onsetSample));
            double phase = 0.0;
            for (int i = 0; i < hitLen; ++i)
            {
                const double t = static_cast<double>(i) / sr;
                const double freq = 55.0 + 140.0 * std::exp(-t * 30.0);
                phase += (juce::MathConstants<double>::twoPi * freq) / sr;
                const float env = static_cast<float>(std::exp(-t * 16.0));
                const float s = std::tanh(static_cast<float>(std::sin(phase)) * 1.6f) * env * 0.85f;
                bL[onsetSample + i] += s;
                bR[onsetSample + i] += s;
            }
        }

        if (isSnare || isGhost)
        {
            const float gainScale = isSnare ? 0.80f : 0.35f;
            const int hitLen = std::min<int>(static_cast<int>(sr * (isSnare ? 0.20 : 0.10)), totalBreakSamples - static_cast<int>(onsetSample));
            double phase = 0.0;
            for (int i = 0; i < hitLen; ++i)
            {
                const double t = static_cast<double>(i) / sr;
                const double freq = 200.0 + 130.0 * std::exp(-t * 38.0);
                phase += (juce::MathConstants<double>::twoPi * freq) / sr;
                const float toneEnv = static_cast<float>(std::exp(-t * 24.0));
                const float noiseEnv = static_cast<float>(std::exp(-t * 18.0));
                bSeed = bSeed * 1664525u + 1013904223u;
                const float noise = (static_cast<float>(bSeed) / 2147483648.0f) - 1.0f;
                const float s = ((static_cast<float>(std::sin(phase)) * toneEnv * 0.45f) + (noise * noiseEnv * 0.55f)) * gainScale;
                bL[onsetSample + i] += s;
                bR[onsetSample + i] += s;
            }
        }

        if (isHat)
        {
            const int hitLen = std::min<int>(static_cast<int>(sr * 0.05), totalBreakSamples - static_cast<int>(onsetSample));
            for (int i = 0; i < hitLen; ++i)
            {
                const double t = static_cast<double>(i) / sr;
                const float env = static_cast<float>(std::exp(-t * 60.0));
                bSeed = bSeed * 1664525u + 1013904223u;
                const float noise = (static_cast<float>(bSeed) / 2147483648.0f) - 1.0f;
                const float s = noise * env * 0.30f;
                bL[onsetSample + i] += s;
                bR[onsetSample + i] += s;
            }
        }
    }

    breakSlicer.analyze(amenBuffer.getArrayOfReadPointers(), 2, totalBreakSamples, sr);
    breakSlicerLoader.setSyntheticInfo(totalBreakSamples, sr, 2, breakBpm);
}

bool DSGNRGAudioProcessor::loadBreakSampleFile(const juce::File& file, juce::String& errorOut)
{
    return breakSlicerLoader.loadFromFile(file, breakSlicer, errorOut);
}

bool DSGNRGAudioProcessor::loadBreakSampleMemory(const void* data, size_t sizeBytes,
                                                 const juce::String& name, juce::String& errorOut)
{
    return breakSlicerLoader.loadFromMemory(data, sizeBytes, name, breakSlicer, errorOut);
}

DSGNRG::Synth::BreakSampleInfo DSGNRGAudioProcessor::getBreakSampleInfo() const
{
    return breakSlicerLoader.getLoadedInfo();
}

bool DSGNRGAudioProcessor::setGenreByName(const std::string& genreName)
{
    juce::String lower = juce::String(genreName).trim().toLowerCase();
    int genreIndex = 0;
    PatternGenerator::GenreType pgGenre = PatternGenerator::GenreType::Neurofunk;

    if (lower == "neurofunk" || lower == "neuro")
    {
        genreIndex = 0;
        pgGenre = PatternGenerator::GenreType::Neurofunk;
    }
    else if (lower == "liquid" || lower == "liquiddnb")
    {
        genreIndex = 1;
        pgGenre = PatternGenerator::GenreType::LiquidDNB;
    }
    else if (lower == "jumpup" || lower == "jump-up" || lower == "jump up")
    {
        genreIndex = 2;
        pgGenre = PatternGenerator::GenreType::DNB;
    }
    else if (lower == "jungle" || lower == "amen" || lower == "breakbeat")
    {
        genreIndex = 3;
        pgGenre = PatternGenerator::GenreType::Jungle;
    }
    else if (lower == "halftime" || lower == "half-time")
    {
        genreIndex = 4;
        pgGenre = PatternGenerator::GenreType::Breakbeat;
    }
    else
    {
        return false;
    }

    if (auto* param = apvts.getParameter("genre"))
        param->setValueNotifyingHost(param->convertTo0to1(static_cast<float>(genreIndex)));

    if (auto* composer = getComposerModule())
        composer->setGenre(pgGenre);

    return true;
}

bool DSGNRGAudioProcessor::exportArrangementToMidiFile(const juce::File& outputFile, int bars)
{
    constexpr short kTicksPerQuarterNote = 960;
    const double sr = (getSampleRate() > 0.0) ? getSampleRate() : 44100.0;
    double bpm = transportController.getBpm();
    if (bpm <= 0.0)
        bpm = paramPointers.tempo ? static_cast<double>(paramPointers.tempo->load(std::memory_order_relaxed)) : 174.0;
    if (bpm <= 0.0)
        bpm = 174.0;

    // Collect MIDI events either from active arrangement sequence or freshly generated bars
    std::vector<FlatMidiEvent> events;
    const uint8_t mid = sequenceMiddleAndDirty.load(std::memory_order_acquire);
    const uint8_t srcSlot = (mid & 0x04u) ? static_cast<uint8_t>(mid & 0x03u) : sequenceReaderSlot;
    events = sequenceSlots[srcSlot];

    if (events.empty() || bars > 0)
    {
        if (auto* composer = getComposerModule())
        {
            const int targetBars = (bars > 0) ? bars : 4;
            composer->setTempo(bpm);
            auto genSeq = composer->generateMultiTrackSequence(targetBars);
            events.clear();
            events.reserve(static_cast<size_t>(genSeq.getNumEvents()));
            for (int i = 0; i < genSeq.getNumEvents(); ++i)
            {
                const auto& msg = genSeq.getEventPointer(i)->message;
                events.push_back({ msg.getTimeStamp(), msg });
            }
        }
    }

    juce::MidiFile midiFile;
    midiFile.setTicksPerQuarterNote(kTicksPerQuarterNote);

    // Track 0: Tempo & Time Signature Meta Track
    juce::MidiMessageSequence metaTrack;
    const int microsPerQuarter = static_cast<int>(std::round(60000000.0 / bpm));
    metaTrack.addEvent(juce::MidiMessage::tempoMetaEvent(microsPerQuarter), 0.0);
    metaTrack.addEvent(juce::MidiMessage::timeSignatureMetaEvent(4, 4), 0.0);
    metaTrack.addEvent(juce::MidiMessage::textMetaEvent(3, "NeuroMod Master Tempo Track"), 0.0);
    metaTrack.updateMatchedPairs();
    midiFile.addTrack(metaTrack);

    // Separate tracks per MIDI channel (1..16)
    const double samplesPerBeat = (sr * 60.0) / bpm;
    const double ticksPerSample = static_cast<double>(kTicksPerQuarterNote) / std::max(1.0, samplesPerBeat);
    std::array<juce::MidiMessageSequence, 17> channelTracks;
    std::array<bool, 17> channelHasEvents{};

    for (const auto& ev : events)
    {
        const int ch = juce::jlimit(1, 16, ev.message.getChannel());
        juce::MidiMessage msg = ev.message;
        const double tickTime = std::max(0.0, ev.samplePos * ticksPerSample);
        msg.setTimeStamp(tickTime);
        channelTracks[static_cast<size_t>(ch)].addEvent(msg);
        channelHasEvents[static_cast<size_t>(ch)] = true;
    }

    for (int ch = 1; ch <= 16; ++ch)
    {
        if (!channelHasEvents[static_cast<size_t>(ch)])
            continue;
        auto& seq = channelTracks[static_cast<size_t>(ch)];
        seq.sort();
        seq.updateMatchedPairs();
        midiFile.addTrack(seq);
    }

    auto parentDir = outputFile.getParentDirectory();
    if (!parentDir.exists())
        parentDir.createDirectory();
    if (outputFile.existsAsFile())
        outputFile.deleteFile();

    juce::FileOutputStream outStream(outputFile);
    if (!outStream.openedOk())
        return false;

    return midiFile.writeTo(outStream, 1);
}

// ==============================================================================
// ARCH-P12-001/002: Layer 1 ProjectDocument -> Layer 2 Headless Shadow-Copy Sync
// ==============================================================================
void DSGNRGAudioProcessor::publishDocumentShadowSnapshot()
{
    const auto snap = projectDocument.compileRoutingSnapshot();
    routingShadowSlot.publish(snap);

    channelMuteMask.store(snap.muteMask, std::memory_order_relaxed);
    channelSoloMask.store(snap.soloMask, std::memory_order_relaxed);
    masterVolumeGain.store(snap.masterGain, std::memory_order_relaxed);
    masterMonitorMono.store(snap.monoMonitor, std::memory_order_relaxed);
    transportController.setBpm(snap.bpm);
    transportController.setLoopRangeBeats(snap.loopStartBeats, snap.loopEndBeats, snap.loopEnabled);

    std::vector<FlatMidiEvent> events;
    const auto tracks = projectDocument.getRoot().getChildWithName(DSGNRG::Core::ProjectDocument::ID_TRACKS);
    const double sr = getSampleRate() > 1000.0 ? getSampleRate() : 48000.0;
    const double secPerBeat = 60.0 / std::max(40.0, snap.bpm);
    for (int i = 0; i < tracks.getNumChildren(); ++i)
    {
        const auto trk = tracks.getChild(i);
        const int ch = juce::jlimit(1, 16, static_cast<int>(trk.getProperty("channel", 1)));
        for (int n = 0; n < trk.getNumChildren(); ++n)
        {
            const auto note = trk.getChild(n);
            const int pitch = juce::jlimit(0, 127, static_cast<int>(note.getProperty("pitch", 60)));
            const double startBeat = std::max(0.0, static_cast<double>(note.getProperty("start", 0.0)));
            const double durBeats = std::max(0.05, static_cast<double>(note.getProperty("duration", 0.25)));
            const juce::uint8 vel = static_cast<juce::uint8>(juce::jlimit(1, 127, static_cast<int>(note.getProperty("velocity", 100))));
            const double onSample = startBeat * secPerBeat * sr;
            const double offSample = (startBeat + durBeats) * secPerBeat * sr;
            events.push_back({ onSample, juce::MidiMessage::noteOn(ch, pitch, vel) });
            events.push_back({ offSample, juce::MidiMessage::noteOff(ch, pitch) });
        }
    }
    if (!events.empty())
    {
        std::sort(events.begin(), events.end(), [](const FlatMidiEvent& a, const FlatMidiEvent& b) {
            return a.samplePos < b.samplePos;
        });
        sequenceSlots[sequenceWriterSlot] = std::move(events);
        sequenceWriterSlot = static_cast<uint8_t>(
            sequenceMiddleAndDirty.exchange(
                static_cast<uint8_t>(sequenceWriterSlot | 0x04u),
                std::memory_order_acq_rel) & 0x03u);
    }
}

bool DSGNRGAudioProcessor::dispatchDocumentCommand(const juce::String& type, const juce::var& payload)
{
    const bool ok = projectDocument.dispatchCommand(type, payload);
    if (!ok)
        return false;

    publishDocumentShadowSnapshot();

    if (type == "transport.play")
    {
        setUseHostTransport(false);
        const auto t = projectDocument.getRoot().getChildWithName(DSGNRG::Core::ProjectDocument::ID_TRANSPORT);
        const double posBeats = static_cast<double>(t.getProperty("positionBeats", 0.0));
        const double bpm = std::max(40.0, static_cast<double>(t.getProperty("bpm", 174.0)));
        const double sr = getSampleRate() > 1000.0 ? getSampleRate() : 48000.0;
        transportController.setPositionSamples(static_cast<int64_t>((posBeats / (bpm / 60.0)) * sr));
        requestTransportFadeIn();
        transportController.play();
    }
    else if (type == "transport.pause")
    {
        transportController.pause();
        stopAllVoices();
    }
    else if (type == "transport.stop")
    {
        transportController.pause();
        transportController.setPositionSamples(0);
        stopAllVoices();
    }
    return true;
}

bool DSGNRGAudioProcessor::undoDocument()
{
    if (!projectDocument.undo())
        return false;
    publishDocumentShadowSnapshot();
    return true;
}

bool DSGNRGAudioProcessor::redoDocument()
{
    if (!projectDocument.redo())
        return false;
    publishDocumentShadowSnapshot();
    return true;
}

// This creates new instances of the plugin
juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    writeDebug("createPluginFilter() called!");
    return new DSGNRGAudioProcessor();
}