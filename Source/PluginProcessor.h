#pragma once

#include <JuceHeader.h>
#include "Core/ModuleManager.h"
#include "Core/LockFreeMidiQueue.h"
#include "Modules/Composition/ComposerModule.h"
#include "Modules/AI/AIModule.h"
#include "Modules/DAW/ReaperModule.h"
#include "Modules/UI/UIModule.h"

#include "Modules/Synth/NeuroReeseVoice.h"
#include "Modules/Synth/SubLock808Voice.h"
#include "Modules/Synth/LiquidVerveVoice.h"
#include "Modules/Synth/DrumSamplerVoice.h"
#include "Modules/Synth/BreakSlicerPro.h"
#include "Core/TransportController.h"
#include "Audio/TelemetryFifo.h"
#include "DSP/ModulationMatrix.h"
#include "DSP/ChaoticAttractorBank.h"
#include "Core/RtAssertions.h"
#include "Core/ProjectDocument.h"
#include "Core/LockFreeEventBus.h"
#include "DSP/SpectralBreakSlicer.h"
#include "Core/PluginHostManager.h"
#include "Core/AutomationTimelineEngine.h"
#include "Core/AudioTrackEngine.h"
#include "DSP/LiveLooperEngine.h"
#include "Core/RecordingEngine.h"
#include "DSP/ChannelStripEq.h"
#include "DSP/AuxBusProcessor.h"
#include <algorithm>
#include <thread>

struct APVTSParamPointers
{
    // Legacy (6)
    std::atomic<float>* tempo = nullptr;
    std::atomic<float>* complexity = nullptr;
    std::atomic<float>* genre = nullptr;
    std::atomic<float>* rootKey = nullptr;
    std::atomic<float>* swing = nullptr;
    std::atomic<float>* syncReaper = nullptr;

    // Reese (20: 12 Base + 8 M1 Creative DSP)
    std::atomic<float>* reese_cutoff = nullptr;
    std::atomic<float>* reese_res = nullptr;
    std::atomic<float>* reese_detune = nullptr;
    std::atomic<float>* reese_spread = nullptr;
    std::atomic<float>* reese_sub_level = nullptr;
    std::atomic<float>* reese_drive = nullptr;
    std::atomic<float>* reese_morph = nullptr;
    std::atomic<float>* reese_octave = nullptr;
    std::atomic<float>* reese_attack = nullptr;
    std::atomic<float>* reese_decay = nullptr;
    std::atomic<float>* reese_sustain = nullptr;
    std::atomic<float>* reese_release = nullptr;
    std::atomic<float>* reese_xover_low = nullptr;
    std::atomic<float>* reese_xover_high = nullptr;
    std::atomic<float>* reese_fold_drive = nullptr;
    std::atomic<float>* reese_fold_morph = nullptr;
    std::atomic<float>* reese_fold_bias = nullptr;
    std::atomic<float>* reese_formant_x = nullptr;
    std::atomic<float>* reese_formant_y = nullptr;
    std::atomic<float>* reese_formant_res = nullptr;

    // 808 Sub (8)
    std::atomic<float>* sub808_decay = nullptr;
    std::atomic<float>* sub808_pitch_decay = nullptr;
    std::atomic<float>* sub808_drive = nullptr;
    std::atomic<float>* sub808_glide = nullptr;
    std::atomic<float>* sub808_snap = nullptr;
    std::atomic<float>* sub808_punch = nullptr;
    std::atomic<float>* sub808_sub_level = nullptr;
    std::atomic<float>* sub808_tune = nullptr;

    // Verve (8)
    std::atomic<float>* verve_wt_pos = nullptr;
    std::atomic<float>* verve_cutoff = nullptr;
    std::atomic<float>* verve_resonance = nullptr;
    std::atomic<float>* verve_warp = nullptr;
    std::atomic<float>* verve_lfo_rate = nullptr;
    std::atomic<float>* verve_lfo_depth = nullptr;
    std::atomic<float>* verve_attack = nullptr;
    std::atomic<float>* verve_release = nullptr;

    // Master / Macros (4)
    std::atomic<float>* master_cutoff = nullptr;
    std::atomic<float>* master_resonance = nullptr;
    std::atomic<float>* macro_1 = nullptr;
    std::atomic<float>* macro_2 = nullptr;

    void init(juce::AudioProcessorValueTreeState& treeState)
    {
        tempo = treeState.getRawParameterValue("tempo");
        complexity = treeState.getRawParameterValue("complexity");
        genre = treeState.getRawParameterValue("genre");
        rootKey = treeState.getRawParameterValue("rootKey");
        swing = treeState.getRawParameterValue("swing");
        syncReaper = treeState.getRawParameterValue("syncReaper");

        reese_cutoff = treeState.getRawParameterValue("reese_cutoff");
        reese_res = treeState.getRawParameterValue("reese_res");
        reese_detune = treeState.getRawParameterValue("reese_detune");
        reese_spread = treeState.getRawParameterValue("reese_spread");
        reese_sub_level = treeState.getRawParameterValue("reese_sub_level");
        reese_drive = treeState.getRawParameterValue("reese_drive");
        reese_morph = treeState.getRawParameterValue("reese_morph");
        reese_octave = treeState.getRawParameterValue("reese_octave");
        reese_attack = treeState.getRawParameterValue("reese_attack");
        reese_decay = treeState.getRawParameterValue("reese_decay");
        reese_sustain = treeState.getRawParameterValue("reese_sustain");
        reese_release = treeState.getRawParameterValue("reese_release");
        reese_xover_low = treeState.getRawParameterValue("reese_xover_low");
        reese_xover_high = treeState.getRawParameterValue("reese_xover_high");
        reese_fold_drive = treeState.getRawParameterValue("reese_fold_drive");
        reese_fold_morph = treeState.getRawParameterValue("reese_fold_morph");
        reese_fold_bias = treeState.getRawParameterValue("reese_fold_bias");
        reese_formant_x = treeState.getRawParameterValue("reese_formant_x");
        reese_formant_y = treeState.getRawParameterValue("reese_formant_y");
        reese_formant_res = treeState.getRawParameterValue("reese_formant_res");

        sub808_decay = treeState.getRawParameterValue("sub808_decay");
        sub808_pitch_decay = treeState.getRawParameterValue("sub808_pitch_decay");
        sub808_drive = treeState.getRawParameterValue("sub808_drive");
        sub808_glide = treeState.getRawParameterValue("sub808_glide");
        sub808_snap = treeState.getRawParameterValue("sub808_snap");
        sub808_punch = treeState.getRawParameterValue("sub808_punch");
        sub808_sub_level = treeState.getRawParameterValue("sub808_sub_level");
        sub808_tune = treeState.getRawParameterValue("sub808_tune");

        verve_wt_pos = treeState.getRawParameterValue("verve_wt_pos");
        verve_cutoff = treeState.getRawParameterValue("verve_cutoff");
        verve_resonance = treeState.getRawParameterValue("verve_resonance");
        verve_warp = treeState.getRawParameterValue("verve_warp");
        verve_lfo_rate = treeState.getRawParameterValue("verve_lfo_rate");
        verve_lfo_depth = treeState.getRawParameterValue("verve_lfo_depth");
        verve_attack = treeState.getRawParameterValue("verve_attack");
        verve_release = treeState.getRawParameterValue("verve_release");

        master_cutoff = treeState.getRawParameterValue("master_cutoff");
        master_resonance = treeState.getRawParameterValue("master_resonance");
        macro_1 = treeState.getRawParameterValue("macro_1");
        macro_2 = treeState.getRawParameterValue("macro_2");
    }
};

class DSGNRGAudioProcessor : public juce::AudioProcessor
{
public:
    explicit DSGNRGAudioProcessor(bool headlessOfflineClone = false);
    ~DSGNRGAudioProcessor() override;

    // AudioProcessor interface
    void prepareToPlay(double sampleRate, int samplesPerBlock) override;
    void releaseResources() override;
    void processBlock(juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
    bool isBusesLayoutSupported(const BusesLayout& layouts) const override;
    
    // Plugin info
    const juce::String getName() const override;
    bool acceptsMidi() const override;
    bool producesMidi() const override;
    bool isMidiEffect() const override;
    double getTailLengthSeconds() const override;
    
    // Program management
    int getNumPrograms() override;
    int getCurrentProgram() override;
    void setCurrentProgram(int index) override;
    const juce::String getProgramName(int index) override;
    void changeProgramName(int index, const juce::String& newName) override;
    
    // State management
    void getStateInformation(juce::MemoryBlock& destData) override;
    void setStateInformation(const void* data, int sizeInBytes) override;
    
    // Editor
    bool hasEditor() const override;
    juce::AudioProcessorEditor* createEditor() override;

    // Modular system access
    DSGNRG::Core::ModuleManager& getModuleManager() { return moduleManager; }
    
    // Module access helpers
    template<typename T> T* getModule(const std::string& moduleId);
    DSGNRG::Modules::ComposerModule* getComposerModule();
    DSGNRG::Modules::AIModule* getAIModule();
    DSGNRG::Modules::ReaperModule* getReaperModule();
    DSGNRG::Modules::UIModule* getUIModule();
    
    // Legacy compatibility methods (forwarded to modules)
    void triggerComposition();
    void sendToReaper();
    void loadAIModel(const std::string& modelPath);

    // AudioProcessorValueTreeState (APVTS) for DAW Parameter Automation
    juce::AudioProcessorValueTreeState& getAPVTS() { return apvts; }
    const juce::AudioProcessorValueTreeState& getAPVTS() const { return apvts; }
    static juce::AudioProcessorValueTreeState::ParameterLayout createParameterLayout();

    // Lock-Free MIDI Queue for Realtime-Safe DSP
    DSGNRG::DSP::LockFreeMidiQueue& getLockFreeMidiQueue() { return midiQueue; }
    DSGNRG::DSP::LockFreeMidiQueue& getMidiQueue() { return midiQueue; }
    juce::Synthesiser& getNeuroReeseSynth() { return synthReese; }
    juce::Synthesiser& getSubLockSynth() { return synthSub; }
    juce::Synthesiser& getLiquidVerveSynth() { return synthPad; }
    juce::Synthesiser& getDrumSynth() { return synthDrums; }
    DSGNRG::Synth::DrumSynthesiser& getSynthDrums() { return synthDrums; }

    // Sample-accurate TransportController (Autonomous Clock & Loop-Wrap Sub-Slices)
    DSGNRG::Engine::TransportController& getTransportController() noexcept { return transportController; }
    const DSGNRG::Engine::TransportController& getTransportController() const noexcept { return transportController; }
    void setUseHostTransport(bool useHost) noexcept { useHostTransport.store(useHost, std::memory_order_relaxed); }
    bool isUsingHostTransport() const noexcept { return useHostTransport.load(std::memory_order_relaxed); }

    // Master Send toggle to prevent +6 dB doubling in DAWs
    void setMasterSendEnabled(bool enabled) noexcept { masterSendEnabled.store(enabled, std::memory_order_relaxed); }
    bool isMasterSendEnabled() const noexcept { return masterSendEnabled.load(std::memory_order_relaxed); }

    // ARCH-P12-001/002: Layer 1 ProjectDocument (Single Source of Truth) + Layer 2 Shadow-Copy Bridge
    DSGNRG::Core::ProjectDocument& getProjectDocument() noexcept { return projectDocument; }
    const DSGNRG::Core::ProjectDocument& getProjectDocument() const noexcept { return projectDocument; }
    bool dispatchDocumentCommand(const juce::String& type, const juce::var& payload);
    bool undoDocument();
    bool redoDocument();
    void publishDocumentShadowSnapshot();

    // Audio Telemetry FIFO
    DSGNRG::Audio::TelemetryFifo& getTelemetryFifo() noexcept { return telemetryFifo; }
    const DSGNRG::Audio::TelemetryFifo& getTelemetryFifo() const noexcept { return telemetryFifo; }

    // MIDI-LEARN-002: Zero-alloc, lock-free SPSC ring buffer forwarding hardware/host MIDI CC & Note-On to UI
    struct MidiLearnEvent
    {
        uint8_t kind = 0;    // 0 = CC, 1 = NoteOn
        uint8_t channel = 0; // 0..15
        uint8_t number = 0;  // CC or Note 0..127
        uint8_t value = 0;   // 0..127
    };

    void pushMidiLearnEventRT(uint8_t kind, uint8_t ch0, uint8_t num, uint8_t val) noexcept
    {
        const uint32_t head = midiLearnHead.load(std::memory_order_relaxed);
        const uint32_t next = (head + 1u) & 63u;
        if (next == midiLearnTail.load(std::memory_order_acquire))
            return; // Full: drop non-blockingly on audio thread
        midiLearnRing[head] = { kind, ch0, num, val };
        midiLearnHead.store(next, std::memory_order_release);
    }

    bool popMidiLearnEventUI(MidiLearnEvent& out) noexcept
    {
        const uint32_t tail = midiLearnTail.load(std::memory_order_relaxed);
        if (tail == midiLearnHead.load(std::memory_order_acquire))
            return false;
        out = midiLearnRing[tail];
        midiLearnTail.store((tail + 1u) & 63u, std::memory_order_release);
        return true;
    }

    // Phase 3 & GDAW-001: Dynamic Modulation Matrix, Chaotic Attractor Bank & Lock-Free Event Bus
    DSGNRG::DSP::ModulationMatrix& getModulationMatrix() noexcept { return modMatrix; }
    const DSGNRG::DSP::ModulationMatrix& getModulationMatrix() const noexcept { return modMatrix; }
    DSGNRG::DSP::ChaoticAttractorBank& getChaosBank() noexcept { return chaosBank; }
    const DSGNRG::DSP::ChaoticAttractorBank& getChaosBank() const noexcept { return chaosBank; }
    DSGNRG::Core::LockFreeEventBus<DSGNRG::Core::RealtimeEvent, 1024>& getEventBus() noexcept { return eventBus; }
    const DSGNRG::Core::LockFreeEventBus<DSGNRG::Core::RealtimeEvent, 1024>& getEventBus() const noexcept { return eventBus; }

    // Phase 4 / M2 & Phase 2.5: Spectral Flux Break Slicer & BreakSlicer Pro AudioFormatManager Loader
    DSGNRG::DSP::SpectralBreakSlicer& getBreakSlicer() noexcept { return breakSlicer; }
    const DSGNRG::DSP::SpectralBreakSlicer& getBreakSlicer() const noexcept { return breakSlicer; }
    DSGNRG::Synth::BreakSlicerProLoader& getBreakSlicerLoader() noexcept { return breakSlicerLoader; }
    const DSGNRG::Synth::BreakSlicerProLoader& getBreakSlicerLoader() const noexcept { return breakSlicerLoader; }
    bool loadBreakSampleFile(const juce::File& file, juce::String& errorOut);
    bool loadBreakSampleMemory(const void* data, size_t sizeBytes, const juce::String& name, juce::String& errorOut);
    DSGNRG::Synth::BreakSampleInfo getBreakSampleInfo() const;

    // Phase 4.10: Headless Genre, Standard MIDI File Export & Runtime Zero-UI Mode
    bool setGenreByName(const std::string& genreName);
    bool exportArrangementToMidiFile(const juce::File& outputFile, int bars = 0);
    void setHeadlessUiMode(bool enabled) noexcept { headlessUiMode.store(enabled, std::memory_order_relaxed); }
    bool isHeadlessUiMode() const noexcept { return headlessUiMode.load(std::memory_order_relaxed); }

    // Phase 5: Native VST3 / AU 3rd-Party Plugin Host Manager
    DSGNRG::Host::PluginHostManager& getPluginHostManager() noexcept { return hostManager; }
    const DSGNRG::Host::PluginHostManager& getPluginHostManager() const noexcept { return hostManager; }

    // Phase 2.7: Native Sequence Storage & DAW Timeline Synchronization
    void syncArrangeSequence(const juce::var& tracksData);
    void clearArrangeSequence();
    int64_t getCurrentPlayheadSample() const { return currentPlayheadPositionSamples.load(std::memory_order_relaxed); }

    void setChannelMute(int channel, bool muted) noexcept
    {
        if (channel >= 1 && channel <= 16)
        {
            const uint16_t bit = static_cast<uint16_t>(1u << (channel - 1));
            if (muted) channelMuteMask.fetch_or(bit, std::memory_order_relaxed);
            else       channelMuteMask.fetch_and(static_cast<uint16_t>(~bit), std::memory_order_relaxed);
        }
    }

    bool isChannelMuted(int channel) const noexcept
    {
        if (channel >= 1 && channel <= 16)
            return (channelMuteMask.load(std::memory_order_relaxed) & (1u << (channel - 1))) != 0;
        return false;
    }

    void setChannelSolo(int channel, bool solo) noexcept
    {
        if (channel >= 1 && channel <= 16)
        {
            const uint16_t bit = static_cast<uint16_t>(1u << (channel - 1));
            if (solo) channelSoloMask.fetch_or(bit, std::memory_order_relaxed);
            else      channelSoloMask.fetch_and(static_cast<uint16_t>(~bit), std::memory_order_relaxed);
        }
    }

    bool isChannelSoloed(int channel) const noexcept
    {
        if (channel >= 1 && channel <= 16)
            return (channelSoloMask.load(std::memory_order_relaxed) & (1u << (channel - 1))) != 0;
        return false;
    }

    bool hasAnyChannelSoloed() const noexcept
    {
        return channelSoloMask.load(std::memory_order_relaxed) != 0;
    }

    /**
     * Smoothly fades out and silences all active synth voices, drum voices, break slicer,
     * and clears pending MIDI events from the lock-free queue without an audio click.
     */
    void stopAllVoices() noexcept
    {
        // Message-thread safe: only raises a flag. The audio thread performs a 6ms anti-click
        // fade-out before killing voices and flushing the MIDI queue (zero data race).
        panicRequested.store(true, std::memory_order_release);
    }

    /** Message-thread safe: requests a smooth 4ms anti-click fade-in at playback start. */
    void requestTransportFadeIn() noexcept
    {
        // AUDIO-FIX-001: Cancel any pending panic/fade-out before starting fade-in on rapid Pause -> Play
        panicRequested.store(false, std::memory_order_release);
        fadeInRequested.store(true, std::memory_order_release);
    }

    /** Audio-thread only: hard-kills every voice (no release tail) and drops pending MIDI. */
    void killAllVoicesOnAudioThread(juce::MidiBuffer& midiMessages, int numSamples) noexcept
    {
        // Discard anything queued (including late note-ons that raced with the stop).
        midiQueue.drainInto(midiMessages, numSamples);
        midiMessages.clear();

        for (int i = 0; i < synthReese.getNumVoices(); ++i)
            if (auto* v = synthReese.getVoice(i)) v->stopNote(0.0f, false);
        for (int i = 0; i < synthSub.getNumVoices(); ++i)
            if (auto* v = synthSub.getVoice(i)) v->stopNote(0.0f, false);
        for (int i = 0; i < synthPad.getNumVoices(); ++i)
            if (auto* v = synthPad.getVoice(i)) v->stopNote(0.0f, false);
        for (int i = 0; i < synthDrums.getNumVoices(); ++i)
            if (auto* v = synthDrums.getVoice(i)) v->stopNote(0.0f, false);

        synthReese.allNotesOff(0, false);
        synthSub.allNotesOff(0, false);
        synthPad.allNotesOff(0, false);
        synthDrums.allNotesOff(0, false);
        breakSlicer.allNotesOff();
        masterFilter.reset();
        midiQueue.discardAll();
        currentPlayheadPositionSamples.store(0, std::memory_order_relaxed);
    }

    NeuroMod::AutomationTimelineEngine& getAutomationEngine() { return automationEngine; }
    DSGNRG::Engine::AudioTrackEngine& getAudioTrackEngine() { return audioTrackEngine; }
    DSGNRG::DSP::LiveLooperEngine& getLiveLooper() noexcept { return liveLooper; }
    DSGNRG::Engine::RecordingEngine& getRecordingEngine() { return recordingEngine; }
    DSGNRG::DSP::ChannelStripEq& getTrackChannelEq(int idx) noexcept
    {
        return trackChannelEqs[static_cast<size_t>(juce::jlimit(0, 7, idx))];
    }

    void setTrackVolumeGain(int trackIdx, float gain) noexcept
    {
        if (trackIdx >= 0 && trackIdx < 8)
            trackVolumeGains[static_cast<size_t>(trackIdx)].store(juce::jlimit(0.0f, 2.0f, gain), std::memory_order_relaxed);
    }

    void setTrackPan(int trackIdx, float pan) noexcept
    {
        if (trackIdx >= 0 && trackIdx < 8)
            trackPanValues[static_cast<size_t>(trackIdx)].store(juce::jlimit(-1.0f, 1.0f, pan), std::memory_order_relaxed);
    }

    void setTrackAuxSend(int trackIdx, int auxIdx, float amount) noexcept
    {
        if (trackIdx >= 0 && trackIdx < 8 && auxIdx >= 0 && auxIdx < 4)
            trackAuxSends[static_cast<size_t>(trackIdx)][static_cast<size_t>(auxIdx)]
                .store(juce::jlimit(0.0f, 1.5f, amount), std::memory_order_relaxed);
    }

    void setTrackPreFader(int trackIdx, bool preFader) noexcept
    {
        if (trackIdx >= 0 && trackIdx < 8)
            trackPreFader[static_cast<size_t>(trackIdx)].store(preFader, std::memory_order_relaxed);
    }

    void setAuxReturnState(int auxIdx, float volume, bool isMuted, bool isSolo, float fxParamVal) noexcept
    {
        auxBusProcessor.setAuxReturnState(auxIdx, volume, isMuted, isSolo, fxParamVal);
    }

    void setMasterVolumeGain(float gain) noexcept
    {
        masterVolumeGain.store(juce::jlimit(0.0f, 2.0f, gain), std::memory_order_relaxed);
    }

    void setMasterMonitorMono(bool isMono) noexcept
    {
        masterMonitorMono.store(isMono, std::memory_order_relaxed);
    }

    DSGNRG::DSP::AuxBusProcessor& getAuxBusProcessor() noexcept { return auxBusProcessor; }
    void syncAutomationFromJson(const juce::var& payloadVar)
    {
        automationEngine.updateFromJsonVar(payloadVar, apvts);
    }
    void copyTimelineDataTo(DSGNRGAudioProcessor& dest);

    void getCachedHostTransport(bool& isPlaying, double& bpm, int64_t& samplePos) const noexcept
    {
        isPlaying = cachedHostPlaying.load(std::memory_order_relaxed);
        bpm = cachedHostBpm.load(std::memory_order_relaxed);
        samplePos = cachedHostSamplePos.load(std::memory_order_relaxed);
    }

    void joinOfflineRenderThread()
    {
        offlineRenderCancelRequested.store(true, std::memory_order_release);
        if (offlineRenderThread.joinable())
            offlineRenderThread.join();
    }
private:
    DSGNRG::Core::ModuleManager& moduleManager;
    juce::AudioProcessorValueTreeState apvts;
    DSGNRG::DSP::LockFreeMidiQueue midiQueue;
    juce::Synthesiser synthReese;
    juce::Synthesiser synthSub;
    juce::Synthesiser synthPad;
    DSGNRG::Synth::DrumSynthesiser synthDrums;
    DSGNRG::Synth::DrumBusRouting drumBusRouting;
    DSGNRG::Engine::TransportController transportController;
    std::atomic<bool> useHostTransport{true};
    std::atomic<bool> panicRequested{false};
    std::atomic<bool> fadeInRequested{false};
    enum class TransportFadeState : uint8_t { Idle = 0, FadingIn, FadingOut };
    TransportFadeState transportFadeState{TransportFadeState::Idle};
    float transportFadeGain{1.0f};
    float transportFadeStep{0.0f};
    bool lastBlockWasPlaying{false};
    std::vector<std::shared_ptr<juce::AudioBuffer<float>>> defaultDrumSamples;
    void initDefaultDrumSounds();

    std::atomic<uint16_t> channelMuteMask{0};
    std::atomic<uint16_t> channelSoloMask{0};
    std::atomic<bool> masterSendEnabled{true};
    DSGNRG::Audio::TelemetryFifo telemetryFifo;
    DSGNRG::Core::ProjectDocument projectDocument;
    DSGNRG::Core::ShadowCopySlot<DSGNRG::Core::RoutingShadowSnapshot> routingShadowSlot;
    std::array<MidiLearnEvent, 64> midiLearnRing{};
    std::atomic<uint32_t> midiLearnHead{0};
    std::atomic<uint32_t> midiLearnTail{0};

    // Phase 3 & GDAW-001: Modulation Matrix, Chaotic Attractor Bank, Event Bus & Cached APVTS Pointers
    DSGNRG::DSP::ModulationMatrix modMatrix;
    DSGNRG::DSP::ChaoticAttractorBank chaosBank;
    DSGNRG::Core::LockFreeEventBus<DSGNRG::Core::RealtimeEvent, 1024> eventBus;
    APVTSParamPointers paramPointers;

    // Phase 4 / M2 & Phase 2.5: Break Slicer & BreakSlicer Pro AudioFormatManager Loader
    DSGNRG::DSP::SpectralBreakSlicer breakSlicer;
    DSGNRG::Synth::BreakSlicerProLoader breakSlicerLoader;
    std::atomic<bool> headlessUiMode{false};

    // Phase 5: VST3 / AU 3rd-party Plugin Host
    DSGNRG::Host::PluginHostManager hostManager;
    NeuroMod::AutomationTimelineEngine automationEngine;

    // Master Filter & Internal LFO / Envelope Follower State
    juce::dsp::StateVariableTPTFilter<float> masterFilter;
    std::array<float, 4> lfoPhases { 0.0f, 0.0f, 0.0f, 0.0f };
    float envFollowerState = 0.0f;

    // Timeline arrangement sequence storage (Wait-Free Triple-Buffered FlatMidiEvent + O(1) cursor)
    struct FlatMidiEvent
    {
        double samplePos = 0.0;
        juce::MidiMessage message;
    };
    std::vector<FlatMidiEvent> sequenceSlots[3];
    std::atomic<uint8_t> sequenceMiddleAndDirty{0};
    uint8_t sequenceWriterSlot{1};
    uint8_t sequenceReaderSlot{2};
    size_t sequenceReadCursor{0};
    double prevArrangePosSec{-1.0};
    std::atomic<int64_t> currentPlayheadPositionSamples{0};

    // Offline clone & RT performance state
    bool isOfflineClone{false};
    double preparedSampleRate{0.0};
    int preparedBlockSize{0};
    std::atomic<bool> cachedHostPlaying{false};
    std::atomic<double> cachedHostBpm{174.0};
    std::atomic<int64_t> cachedHostSamplePos{0};

    static constexpr int kNumReeseVoices = 4;
    static constexpr int kNumSubVoices = 2;
    static constexpr int kNumPadVoices = 8;
    std::array<DSGNRG::Synth::NeuroReeseVoice*, kNumReeseVoices> cachedReeseVoices{};
    std::array<DSGNRG::Synth::SubLock808Voice*, kNumSubVoices> cachedSubVoices{};
    std::array<DSGNRG::Synth::LiquidVerveVoice*, kNumPadVoices> cachedVerveVoices{};

    juce::MidiBuffer scratchMidi;
    juce::MidiBuffer filteredMidiScratch;
    juce::SmoothedValue<float, juce::ValueSmoothingTypes::Multiplicative> smoothedMasterCutoff;
    float lastMasterResonance{-1.0f};
    DSGNRG::Synth::NeuroReeseParams lastSentReeseParams{};
    DSGNRG::Synth::SubLock808Params lastSentSubParams{};
    DSGNRG::Synth::LiquidVerveParams lastSentVerveParams{};
    bool synthParamsInitialized{false};
    std::thread offlineRenderThread;
    std::atomic<bool> offlineRenderCancelRequested{false};
    DSGNRG::Engine::AudioTrackEngine audioTrackEngine;
    DSGNRG::DSP::LiveLooperEngine liveLooper;
    DSGNRG::Engine::RecordingEngine recordingEngine;
    std::array<juce::AudioBuffer<float>, 8> standaloneTrackBuffers;
    std::array<DSGNRG::DSP::ChannelStripEq, 8> trackChannelEqs;
    DSGNRG::DSP::AuxBusProcessor auxBusProcessor;
    std::array<std::atomic<float>, 8> trackVolumeGains{ 1.0f, 1.0f, 0.9f, 1.0f, 0.85f, 0.75f, 0.8f, 1.0f };
    std::array<std::atomic<float>, 8> trackPanValues{ 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f };
    std::array<std::array<std::atomic<float>, 4>, 8> trackAuxSends{};
    std::array<std::atomic<bool>, 8> trackPreFader{};
    std::array<juce::SmoothedValue<float, juce::ValueSmoothingTypes::Linear>, 8> smoothedTrackGainL;
    std::array<juce::SmoothedValue<float, juce::ValueSmoothingTypes::Linear>, 8> smoothedTrackGainR;
    juce::SmoothedValue<float, juce::ValueSmoothingTypes::Linear> smoothedMasterGain;
    std::atomic<float> masterVolumeGain{ 1.0f };
    std::atomic<bool> masterMonitorMono{ false };
    
    // Module IDs
    static const std::string COMPOSER_MODULE_ID;
    static const std::string AI_MODULE_ID;
    static const std::string REAPER_MODULE_ID;
    static const std::string UI_MODULE_ID;
    
    // Initialization
    void initializeModules();
    void setupModuleConfiguration();
    void registerEventHandlers();
    
    // Event handlers
    void handleComposerEvent(const DSGNRG::Core::ModuleEvent& event);
    void handleAIEvent(const DSGNRG::Core::ModuleEvent& event);
    void handleReaperEvent(const DSGNRG::Core::ModuleEvent& event);
    void handleUIEvent(const DSGNRG::Core::ModuleEvent& event);
    
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(DSGNRGAudioProcessor)
};

// Template implementation
template<typename T>
T* DSGNRGAudioProcessor::getModule(const std::string& moduleId)
{
    return moduleManager.getModule<T>(moduleId);
}