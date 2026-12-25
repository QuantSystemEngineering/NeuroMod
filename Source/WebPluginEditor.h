#pragma once

#include <JuceHeader.h>
#include "PluginProcessor.h"
#include "Export/OfflineRenderer.h"
#include <thread>
#include <atomic>
#include <unordered_map>
#include <mutex>
#include <algorithm>
#include <cmath>

namespace DSGNRG::UI
{

/**
 * Modern WebView-based Plugin Editor for NeuroMod DNB MIDI Composer.
 * Embeds the React 8-track DNB console and arrangement grid directly inside the VST3 window.
 * Facilitates bidirectional JSON-RPC communication between C++ DSP and the React web frontend.
 */
#if JUCE_WEB_BROWSER
class CustomWebBrowserComponent : public juce::WebBrowserComponent
{
public:
    using juce::WebBrowserComponent::WebBrowserComponent;

    bool pageAboutToLoad(const juce::String& newURL) override
    {
#ifdef DSGNRG_DEBUG_LOG
        auto logDir = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
            .getChildFile("DSGNRG");
        if (!logDir.exists())
            logDir.createDirectory();
        juce::File f = logDir.getChildFile("standalone_debug.log");
        f.appendText("CustomWebBrowserComponent::pageAboutToLoad: " + newURL + "\n");
#else
        juce::ignoreUnused(newURL);
#endif
        return true;
    }

    void pageFinishedLoading(const juce::String& url) override
    {
#ifdef DSGNRG_DEBUG_LOG
        auto logDir = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
            .getChildFile("DSGNRG");
        if (!logDir.exists())
            logDir.createDirectory();
        juce::File f = logDir.getChildFile("standalone_debug.log");
        f.appendText("CustomWebBrowserComponent::pageFinishedLoading: " + url + "\n");
#else
        juce::ignoreUnused(url);
#endif
    }

    bool pageLoadHadNetworkError(const juce::String& errorInfo) override
    {
#ifdef DSGNRG_DEBUG_LOG
        auto logDir = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
            .getChildFile("DSGNRG");
        if (!logDir.exists())
            logDir.createDirectory();
        juce::File f = logDir.getChildFile("standalone_debug.log");
        f.appendText("CustomWebBrowserComponent::pageLoadHadNetworkError: " + errorInfo + "\n");
#else
        juce::ignoreUnused(errorInfo);
#endif
        return false; // Prevent navigation to error page loop
    }

    void windowCloseRequest() override
    {
#ifdef DSGNRG_DEBUG_LOG
        auto logDir = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
            .getChildFile("DSGNRG");
        if (!logDir.exists())
            logDir.createDirectory();
        juce::File f = logDir.getChildFile("standalone_debug.log");
        f.appendText("CustomWebBrowserComponent::windowCloseRequest ignored!\n");
#endif
    }

    void newWindowAttemptingToLoad(const juce::String& newURL) override
    {
#ifdef DSGNRG_DEBUG_LOG
        auto logDir = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
            .getChildFile("DSGNRG");
        if (!logDir.exists())
            logDir.createDirectory();
        juce::File f = logDir.getChildFile("standalone_debug.log");
        f.appendText("CustomWebBrowserComponent::newWindowAttemptingToLoad: " + newURL + "\n");
#else
        juce::ignoreUnused(newURL);
#endif
    }
};
#endif

class WebPluginEditor : public juce::AudioProcessorEditor,
                        private juce::Timer
{
public:
    explicit WebPluginEditor(DSGNRGAudioProcessor& p)
        : AudioProcessorEditor(&p), audioProcessor(p)
    {
        setSize(1200, 800);
        setResizable(true, true);
        setResizeLimits(900, 600, 2560, 1600);

#if JUCE_WEB_BROWSER
        // Configure options for native webview component
        auto userDataDir = juce::File::getSpecialLocation(juce::File::tempDirectory)
                               .getChildFile("DSGNRG_WebView2_UserData");
        userDataDir.createDirectory();

        auto exeDir = juce::File::getSpecialLocation(juce::File::currentExecutableFile).getParentDirectory();
        auto loaderDll = exeDir.getChildFile("WebView2Loader.dll");

        auto winOptions = juce::WebBrowserComponent::Options::WinWebView2()
                              .withUserDataFolder(userDataDir)
                              .withBackgroundColour(juce::Colour(0xff09090b)); // Dark theme: prevent white flash/canvas

        if (loaderDll.existsAsFile())
            winOptions = winOptions.withDLLLocation(loaderDll);

        browserOptions = browserOptions.withBackend(juce::WebBrowserComponent::Options::Backend::webview2)
                                       .withWinWebView2Options(winOptions)
                                       .withKeepPageLoadedWhenBrowserIsHidden()
                                       .withNativeIntegrationEnabled();

#ifdef DSGNRG_DEBUG_LOG
        // 0. React -> C++: Native log bridge via withEventListener and withUserScript
        browserOptions = browserOptions.withEventListener("jsLog", [](const juce::var& v)
        {
            juce::File debugLog("G:/ANITGRAVITY_PROJECTS/DSGNRG_DNB_MIDI_VST3/standalone_debug.log");
            debugLog.appendText("[WebUI] " + v.toString() + "\n");
        });

        browserOptions = browserOptions.withUserScript(R"js(
            (function() {
                const sendToCpp = function(lvl, args) {
                    try {
                        const str = '[' + lvl + '] ' + Array.from(args).map(a => {
                            if (a instanceof Error) return a.stack || a.message;
                            if (typeof a === 'object') {
                                try { return JSON.stringify(a); } catch(_) { return String(a); }
                            }
                            return String(a);
                        }).join(' ');
                        if (window.__JUCE__ && window.__JUCE__.backend && typeof window.__JUCE__.backend.emitEvent === 'function') {
                            window.__JUCE__.backend.emitEvent('jsLog', str);
                        }
                    } catch(_) {}
                };

                const origLog = console.log;
                const origErr = console.error;
                const origWarn = console.warn;

                console.log = function() { origLog.apply(console, arguments); sendToCpp('INFO', arguments); };
                console.error = function() { origErr.apply(console, arguments); sendToCpp('ERROR', arguments); };
                console.warn = function() { origWarn.apply(console, arguments); sendToCpp('WARN', arguments); };

                window.addEventListener('error', function(e) {
                    sendToCpp('FATAL ERROR', [e.message, e.filename + ':' + e.lineno]);
                });
                window.addEventListener('unhandledrejection', function(e) {
                    sendToCpp('UNHANDLED REJECTION', [e.reason]);
                });

                sendToCpp('BOOT', ['UserScript initialized successfully. DOM readyState:', document.readyState]);
            })();
        )js");
#endif

        // 1. C++ -> React: Parameter queries (returns all APVTS parameters)
        browserOptions = browserOptions.withNativeFunction("getPluginParameters", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::DynamicObject::Ptr obj = new juce::DynamicObject();
            for (auto* param : audioProcessor.getParameters())
            {
                if (auto* paramWithId = dynamic_cast<juce::AudioProcessorParameterWithID*>(param))
                {
                    if (auto* rawVal = audioProcessor.getAPVTS().getRawParameterValue(paramWithId->paramID))
                    {
                        obj->setProperty(paramWithId->paramID, static_cast<double>(rawVal->load(std::memory_order_relaxed)));
                    }
                    else if (auto* rangedParam = dynamic_cast<juce::RangedAudioParameter*>(param))
                    {
                        obj->setProperty(paramWithId->paramID, static_cast<double>(rangedParam->convertFrom0to1(rangedParam->getValue())));
                    }
                    else
                    {
                        obj->setProperty(paramWithId->paramID, static_cast<double>(param->getValue()));
                    }
                }
            }
            completion(juce::var(obj.get()));
        });

        // 1b. C++ -> React: On-demand TelemetryFifo query
        browserOptions = browserOptions.withNativeFunction("requestTelemetry", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            DSGNRG::Audio::TelemetryFrame frame;
            if (audioProcessor.getTelemetryFifo().popLatestFrame(frame))
                lastTelemetryFrame = frame;

            completion(buildTelemetryVar(lastTelemetryFrame));
        });

        // 2. React -> C++: Parameter mutation from web UI (with DeviceInspector alias resolution)
        browserOptions = browserOptions.withNativeFunction("setPluginParameter", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                const bool isNormalized = (args.size() >= 3) ? static_cast<bool>(args[2]) : false;
                const bool ok = applyPluginParameter(args[0].toString(), static_cast<float>(args[1]), isNormalized);
                completion(juce::var(ok));
                return;
            }
            completion(juce::var(false));
        });

        // 2b. React -> C++: Batched RAF parameter updates
        browserOptions = browserOptions.withNativeFunction("setPluginParametersBatch", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            int appliedCount = 0;
            if (args.size() >= 1)
            {
                if (auto* items = args[0].getArray())
                {
                    for (const auto& itemVar : *items)
                    {
                        if (auto* obj = itemVar.getDynamicObject())
                        {
                            const juce::String pId = obj->getProperty("paramId").toString();
                            const float val = static_cast<float>(obj->getProperty("value"));
                            const bool isNorm = static_cast<bool>(obj->getProperty("normalized"));
                            if (applyPluginParameter(pId, val, isNorm))
                                ++appliedCount;
                        }
                    }
                }
            }
            completion(juce::var(appliedCount > 0));
        });

        // 2c. React -> C++: DAW Automation Parameter Gesture Hooks (begin/end)
        browserOptions = browserOptions.withNativeFunction("beginParameterGesture", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
            {
                const juce::String pId = resolveParameterId(args[0].toString());
                if (auto* param = audioProcessor.getAPVTS().getParameter(pId))
                {
                    param->beginChangeGesture();
                    completion(juce::var(true));
                    return;
                }
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("endParameterGesture", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
            {
                const juce::String pId = resolveParameterId(args[0].toString());
                if (auto* param = audioProcessor.getAPVTS().getParameter(pId))
                {
                    param->endChangeGesture();
                    completion(juce::var(true));
                    return;
                }
            }
            completion(juce::var(false));
        });

        // 3. React -> C++: Trigger composition
        browserOptions = browserOptions.withNativeFunction("triggerComposition", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            audioProcessor.triggerComposition();
            completion(juce::var(true));
        });

        // 4. React -> C++: DAW Connect
        browserOptions = browserOptions.withNativeFunction("connectReaper", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            audioProcessor.sendToReaper();
            completion(juce::var(true));
        });

        // 4b. React -> C++: Window Maximize / Restore Toggle
        browserOptions = browserOptions.withNativeFunction("toggleMaximizeWindow", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::Component::SafePointer<WebPluginEditor> safeThis(this);
            juce::MessageManager::callAsync([safeThis]()
            {
                if (safeThis == nullptr)
                    return;
                if (auto* topComp = safeThis->getTopLevelComponent())
                {
                    if (auto* dw = dynamic_cast<juce::DocumentWindow*>(topComp))
                    {
                        dw->setTitleBarButtonsRequired(juce::DocumentWindow::allButtons, false);
                        dw->setFullScreen(!dw->isFullScreen());
                    }
                    else if (auto* peer = topComp->getPeer())
                    {
                        peer->setFullScreen(!peer->isFullScreen());
                    }
                }
            });
            completion(juce::var(true));
        });

        browserOptions = browserOptions.withNativeFunction("isWindowMaximized", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            bool isMax = false;
            if (auto* topComp = getTopLevelComponent())
            {
                if (auto* dw = dynamic_cast<juce::DocumentWindow*>(topComp))
                    isMax = dw->isFullScreen();
                else if (auto* peer = topComp->getPeer())
                    isMax = peer->isFullScreen();
            }
            completion(juce::var(isMax));
        });

        // 5. React -> C++: Realtime Native Note On (Thread-Safe Lock-Free Enqueue)
        auto handleNoteOn = [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 3)
            {
                int channel = juce::jlimit(1, 16, static_cast<int>(args[0]));
                int midiNote = juce::jlimit(0, 127, static_cast<int>(args[1]));
                float velocity = static_cast<float>(args[2]);
                if (velocity > 1.0f) velocity /= 127.0f; // Handle both 0.0-1.0 and 0-127 formats
                velocity = juce::jlimit(0.0f, 1.0f, velocity);

                auto msg = juce::MidiMessage::noteOn(channel, midiNote, velocity);
                bool queued = audioProcessor.getLockFreeMidiQueue().push(msg, 0);
                completion(juce::var(queued));
                return;
            }
            completion(juce::var(false));
        };

        // Register both triggerNativeNote and triggerNativeNoteOn for backward/forward compatibility
        browserOptions = browserOptions.withNativeFunction("triggerNativeNote", handleNoteOn);
        browserOptions = browserOptions.withNativeFunction("triggerNativeNoteOn", handleNoteOn);

        // 5b. React -> C++: Realtime Native Note Off (Prevents Hanging Sustained Voices)
        browserOptions = browserOptions.withNativeFunction("triggerNativeNoteOff", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                int channel = juce::jlimit(1, 16, static_cast<int>(args[0]));
                int midiNote = juce::jlimit(0, 127, static_cast<int>(args[1]));
                float velocity = 0.0f;
                if (args.size() >= 3)
                {
                    velocity = static_cast<float>(args[2]);
                    if (velocity > 1.0f) velocity /= 127.0f;
                    velocity = juce::jlimit(0.0f, 1.0f, velocity);
                }

                auto msg = juce::MidiMessage::noteOff(channel, midiNote, velocity);
                bool queued = audioProcessor.getLockFreeMidiQueue().push(msg, 0);
                completion(juce::var(queued));
                return;
            }
            completion(juce::var(false));
        });

        // 6. React -> C++: Sync 8-track arrange grid into native timeline sequence
        browserOptions = browserOptions.withNativeFunction("syncArrangeGridToNative", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
            {
                audioProcessor.syncArrangeSequence(args[0]);
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        // 7. C++ -> React: Query Host DAW Playhead Transport State (Lock-free cached atomics, zero UI-thread getPlayHead())
        browserOptions = browserOptions.withNativeFunction("getDawTransportState", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::DynamicObject::Ptr obj = new juce::DynamicObject();
            bool isPlaying = false;
            double bpm = audioProcessor.getAPVTS().getRawParameterValue("tempo")->load();
            int64_t samplePos = audioProcessor.getCurrentPlayheadSample();
            double sampleRate = audioProcessor.getSampleRate();
            if (sampleRate <= 0.0) sampleRate = 44100.0;

            if (audioProcessor.isUsingHostTransport())
            {
                double hostBpm = 0.0;
                int64_t hostSample = 0;
                bool hostPlaying = false;
                audioProcessor.getCachedHostTransport(hostPlaying, hostBpm, hostSample);
                isPlaying = hostPlaying;
                if (hostBpm > 0.0) bpm = hostBpm;
                if (hostSample > 0 || hostPlaying) samplePos = hostSample;
            }
            else
            {
                const auto& tc = audioProcessor.getTransportController();
                isPlaying = tc.isPlaying();
                const double tcBpm = tc.getBpm();
                if (tcBpm > 0.0) bpm = tcBpm;
            }

            double beats = (samplePos / sampleRate) * (bpm / 60.0);
            int currentBar = static_cast<int>(beats / 4.0) + 1;
            int currentBeat = static_cast<int>(std::fmod(beats, 4.0)) + 1;

            obj->setProperty("isPlaying", isPlaying);
            obj->setProperty("bpm", bpm);
            obj->setProperty("samplePosition", static_cast<double>(samplePos));
            obj->setProperty("currentBar", currentBar);
            obj->setProperty("currentBeat", currentBeat);

            completion(juce::var(obj.get()));
        });

        // 8. Phase 3: Modulation Matrix Native Bindings
        browserOptions = browserOptions.withNativeFunction("setModSlot", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 5)
            {
                int index = juce::jlimit(0, 63, static_cast<int>(args[0]));
                int source = static_cast<int>(args[1]);
                int dest = static_cast<int>(args[2]);
                float amount = static_cast<float>(args[3]);
                bool enabled = static_cast<bool>(args[4]);

                audioProcessor.getModulationMatrix().setSlot(
                    static_cast<size_t>(index),
                    static_cast<DSGNRG::DSP::ModSource>(source),
                    static_cast<DSGNRG::DSP::ModDestination>(dest),
                    amount, enabled);
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("getModMatrixState", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::Array<juce::var> slotsArray;
            for (size_t i = 0; i < DSGNRG::DSP::ModulationMatrix::kMaxSlots; ++i)
            {
                const auto slot = audioProcessor.getModulationMatrix().getSlot(i);
                juce::DynamicObject::Ptr slotObj = new juce::DynamicObject();
                slotObj->setProperty("index", static_cast<int>(i));
                slotObj->setProperty("source", static_cast<int>(slot.source));
                slotObj->setProperty("destination", static_cast<int>(slot.destination));
                slotObj->setProperty("amount", static_cast<double>(slot.amount));
                slotObj->setProperty("enabled", slot.enabled != 0);
                slotsArray.add(juce::var(slotObj.get()));
            }
            completion(juce::var(slotsArray));
        });

        browserOptions = browserOptions.withNativeFunction("clearModSlot", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
            {
                int index = juce::jlimit(0, 63, static_cast<int>(args[0]));
                audioProcessor.getModulationMatrix().clearSlot(static_cast<size_t>(index));
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("resetModMatrix", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            audioProcessor.getModulationMatrix().clearAllSlots();
            completion(juce::var(true));
        });

        // GDAW-001: Chaotic Attractor Bank Native Bindings
        browserOptions = browserOptions.withNativeFunction("setChaosParams", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 3)
            {
                const float rateHz = static_cast<float>(args[0]);
                const float chaosAmt = static_cast<float>(args[1]);
                const bool frozen = static_cast<bool>(args[2]);
                audioProcessor.getChaosBank().setParameters(rateHz, chaosAmt, frozen);
                if (args.size() >= 4 && static_cast<bool>(args[3]))
                {
                    const uint64_t newSeed = args.size() >= 5
                        ? static_cast<uint64_t>(static_cast<int64_t>(args[4]))
                        : static_cast<uint64_t>(juce::Time::getHighResolutionTicks());
                    audioProcessor.getChaosBank().reset(newSeed);
                }
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("getChaosState", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            const auto& cb = audioProcessor.getChaosBank();
            const auto& mm = audioProcessor.getModulationMatrix();
            juce::DynamicObject::Ptr obj = new juce::DynamicObject();
            obj->setProperty("rateHz", static_cast<double>(cb.getRateHz()));
            obj->setProperty("chaosAmount", static_cast<double>(cb.getChaosAmount()));
            obj->setProperty("frozen", cb.isFrozen());
            obj->setProperty("seed", static_cast<juce::int64>(cb.getSeed()));
            obj->setProperty("lorenz", static_cast<double>(cb.getLorenzValue()));
            obj->setProperty("lorenzY", static_cast<double>(cb.getLorenzYValue()));
            obj->setProperty("rossler", static_cast<double>(cb.getRosslerValue()));
            obj->setProperty("henon", static_cast<double>(cb.getHenonValue()));
            obj->setProperty("audioSub", static_cast<double>(mm.getSourceValue(DSGNRG::DSP::ModSource::AudioRateSub)));
            obj->setProperty("audioReese", static_cast<double>(mm.getSourceValue(DSGNRG::DSP::ModSource::AudioRateReese)));
            completion(juce::var(obj.get()));
        });

        // 9. Phase 4 / M2: SpectralBreakSlicer & DrumSynthesiser Native Bindings
        browserOptions = browserOptions.withNativeFunction("getBreakSlices", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::Array<juce::var> slicesArr;
            const auto& slices = audioProcessor.getBreakSlicer().getSlices();
            for (const auto& s : slices)
            {
                juce::DynamicObject::Ptr sObj = new juce::DynamicObject();
                sObj->setProperty("index", s.index);
                sObj->setProperty("midiNote", s.midiNote);
                sObj->setProperty("startSample", static_cast<double>(s.startSample));
                sObj->setProperty("endSample", static_cast<double>(s.endSample));
                sObj->setProperty("lengthSamples", static_cast<double>(s.lengthSamples));
                sObj->setProperty("peakEnergy", static_cast<double>(s.peakEnergy));
                sObj->setProperty("isReverse", s.isReverse);
                sObj->setProperty("pitchEnvAmount", static_cast<double>(s.pitchEnvAmount));
                sObj->setProperty("pitchEnvDecaySec", static_cast<double>(s.pitchEnvDecaySec));
                sObj->setProperty("gain", static_cast<double>(s.gain));
                sObj->setProperty("pan", static_cast<double>(s.pan));
                sObj->setProperty("startOffsetSamples", static_cast<double>(s.startOffsetSamples));
                sObj->setProperty("ampDecaySec", static_cast<double>(s.ampDecaySec));
                sObj->setProperty("tuneSemitones", static_cast<double>(s.tuneSemitones));
                slicesArr.add(juce::var(sObj.get()));
            }
            completion(juce::var(slicesArr));
        });

        browserOptions = browserOptions.withNativeFunction("setBreakSliceParams", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 6)
            {
                int sliceIdx = juce::jlimit(0, 15, static_cast<int>(args[0]));
                bool isRev = static_cast<bool>(args[1]);
                float pitchAmt = static_cast<float>(args[2]);
                float pitchDecay = static_cast<float>(args[3]);
                float gain = static_cast<float>(args[4]);
                float pan = static_cast<float>(args[5]);

                auto& slicer = audioProcessor.getBreakSlicer();
                slicer.setSliceReverse(sliceIdx, isRev);
                slicer.setSlicePitchEnv(sliceIdx, pitchAmt, pitchDecay);
                slicer.setSliceGainPan(sliceIdx, gain, pan);
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        // GDAW-003: Source Direct Breakbeat Micro-Editor & Phase Camouflage Bindings
        browserOptions = browserOptions.withNativeFunction("setBreakSliceMicroEdit", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 4)
            {
                const int sliceIdx = juce::jlimit(0, 15, static_cast<int>(args[0]));
                const int64_t startOffset = static_cast<int64_t>(std::max(0.0, static_cast<double>(args[1])));
                const float ampDecaySec = static_cast<float>(args[2]);
                const float tuneSemi = static_cast<float>(args[3]);
                audioProcessor.getBreakSlicer().setSliceMicroEdit(sliceIdx, startOffset, ampDecaySec, tuneSemi);
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("setBreakCamouflageParams", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                const float hpfHz = static_cast<float>(args[0]);
                const float monoFold = static_cast<float>(args[1]);
                audioProcessor.getBreakSlicer().setPhaseCamouflage(hpfHz, monoFold);
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        // GDAW-004: Vintage Akai S950 / S3000XL Sampler Coloration Binding
        browserOptions = browserOptions.withNativeFunction("setVintageSamplerMode", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
            {
                const int modeInt = juce::jlimit(0, 2, static_cast<int>(args[0]));
                const float rateHz = args.size() >= 2 ? static_cast<float>(args[1]) : 22050.0f;
                const float cutoffHz = args.size() >= 3 ? static_cast<float>(args[2]) : 9800.0f;
                const float resonance = args.size() >= 4 ? static_cast<float>(args[3]) : 0.35f;
                audioProcessor.getBreakSlicer().setVintageSamplerMode(
                    static_cast<DSGNRG::DSP::VintageSamplerMode>(modeInt),
                    rateHz, cutoffHz, resonance);
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("triggerDrumVoice", handleNoteOn);

        // 9b. Phase 2.5: BreakSlicer Pro Native C++ AudioFormatManager Loader IPC
        auto buildBreakInfoVar = [this](const DSGNRG::Synth::BreakSampleInfo& info) -> juce::var
        {
            juce::DynamicObject::Ptr obj = new juce::DynamicObject();
            obj->setProperty("filePath", juce::String(info.filePath));
            obj->setProperty("formatName", juce::String(info.formatName));
            obj->setProperty("sourceSampleRate", info.sourceSampleRate);
            obj->setProperty("numChannels", info.numChannels);
            obj->setProperty("numSamples", static_cast<double>(info.numSamples));
            obj->setProperty("durationSeconds", info.durationSeconds);
            obj->setProperty("estimatedBpm", info.estimatedBpm);
            obj->setProperty("loadedFromFile", info.loadedFromFile);
            obj->setProperty("supportedWildcard", audioProcessor.getBreakSlicerLoader().getSupportedWildcard());
            return juce::var(obj.get());
        };

        browserOptions = browserOptions.withNativeFunction("getBreakSlicerInfo", [this, buildBreakInfoVar](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            completion(buildBreakInfoVar(audioProcessor.getBreakSampleInfo()));
        });

        browserOptions = browserOptions.withNativeFunction("loadBreakSampleFile", [this, buildBreakInfoVar](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::DynamicObject::Ptr res = new juce::DynamicObject();
            if (args.size() < 1 || args[0].toString().isEmpty())
            {
                res->setProperty("success", false);
                res->setProperty("error", "Missing audio file path");
                completion(juce::var(res.get()));
                return;
            }

            juce::String errMsg;
            const bool ok = audioProcessor.loadBreakSampleFile(juce::File(args[0].toString()), errMsg);
            res->setProperty("success", ok);
            res->setProperty("cancelled", false);
            res->setProperty("error", errMsg);
            if (ok)
                res->setProperty("info", buildBreakInfoVar(audioProcessor.getBreakSampleInfo()));
            completion(juce::var(res.get()));
        });

        browserOptions = browserOptions.withNativeFunction("browseAndLoadBreakSample", [this, buildBreakInfoVar](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            auto initialDir = juce::File::getSpecialLocation(juce::File::userMusicDirectory);
            const auto wildcard = audioProcessor.getBreakSlicerLoader().getSupportedWildcard();

            activeFileChooser = std::make_unique<juce::FileChooser>(
                "Select Breakbeat / Loop Audio File (WAV, AIFF, FLAC, OGG, MP3)",
                initialDir,
                wildcard,
                true);

            juce::Component::SafePointer<WebPluginEditor> safeThis(this);
            auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));

            activeFileChooser->launchAsync(
                juce::FileBrowserComponent::openMode
                    | juce::FileBrowserComponent::canSelectFiles
                    | juce::FileBrowserComponent::canSelectDirectories,
                [safeThis, sharedCompletion, buildBreakInfoVar](const juce::FileChooser& chooser)
                {
                    if (safeThis == nullptr)
                        return;

                    juce::DynamicObject::Ptr res = new juce::DynamicObject();
                    const auto chosenFile = chooser.getResult();
                    if (chosenFile == juce::File())
                    {
                        res->setProperty("success", false);
                        res->setProperty("cancelled", true);
                        res->setProperty("error", "");
                        (*sharedCompletion)(juce::var(res.get()));
                        return;
                    }

                    juce::String errMsg;
                    const bool ok = safeThis->audioProcessor.loadBreakSampleFile(chosenFile, errMsg);
                    res->setProperty("success", ok);
                    res->setProperty("cancelled", false);
                    res->setProperty("error", errMsg);
                    if (ok)
                        res->setProperty("info", buildBreakInfoVar(safeThis->audioProcessor.getBreakSampleInfo()));
                    (*sharedCompletion)(juce::var(res.get()));
                });
        });

        auto buildPluginInfoVar = [](const DSGNRG::Host::PluginInfo& p) -> juce::var
        {
            juce::DynamicObject::Ptr obj = new juce::DynamicObject();
            obj->setProperty("name", juce::String(p.name));
            obj->setProperty("manufacturer", juce::String(p.manufacturer));
            obj->setProperty("category", juce::String(p.category));
            obj->setProperty("format", juce::String(p.format));
            obj->setProperty("identifier", juce::String(p.identifier));
            obj->setProperty("fileOrIdentifier", juce::String(p.fileOrIdentifier));
            obj->setProperty("isInstrument", p.isInstrument);
            return juce::var(obj.get());
        };

        auto buildHostedSlotVar = [](const DSGNRG::Host::HostedPluginSummary& s) -> juce::var
        {
            juce::DynamicObject::Ptr obj = new juce::DynamicObject();
            obj->setProperty("trackIndex", s.trackIndex);
            obj->setProperty("slotIndex", s.slotIndex);
            obj->setProperty("midiChannel", s.midiChannel);
            obj->setProperty("identifier", juce::String(s.identifier));
            obj->setProperty("name", juce::String(s.name));
            obj->setProperty("manufacturer", juce::String(s.manufacturer));
            obj->setProperty("format", juce::String(s.format));
            obj->setProperty("isInstrument", s.isInstrument);
            obj->setProperty("bypassed", s.bypassed);
            return juce::var(obj.get());
        };

        // 6c. VST3 / LV2 / VST2 Host Native Bindings: Out-of-Process Scan, Browse, List & Load Plugins
        browserOptions = browserOptions.withNativeFunction("scanVstPlugins", [this, buildPluginInfoVar](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::Component::SafePointer<WebPluginEditor> safeThis(this);
            auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
            const bool forceRescan = args.size() >= 1 && static_cast<bool>(args[0]);
            auto* host = &audioProcessor.getPluginHostManager();

            const bool started = host->startAsyncScan(
                forceRescan,
                [safeThis](const DSGNRG::Host::ScanProgress& prog)
                {
                    juce::MessageManager::callAsync([safeThis, prog]()
                    {
                        if (safeThis == nullptr || safeThis->webView == nullptr)
                            return;

                        juce::DynamicObject::Ptr pObj = new juce::DynamicObject();
                        pObj->setProperty("scanning", prog.scanning);
                        pObj->setProperty("currentIndex", prog.currentIndex);
                        pObj->setProperty("totalFiles", prog.totalFiles);
                        pObj->setProperty("foundCount", prog.foundCount);
                        pObj->setProperty("failedCount", prog.failedCount);
                        pObj->setProperty("currentFile", juce::String(prog.currentFile));
                        pObj->setProperty("cancelled", prog.cancelled);
                        pObj->setProperty("completed", prog.completed);
                        safeThis->webView->emitEventIfBrowserIsVisible("vstScanProgress", juce::var(pObj.get()));
                    });
                },
                [safeThis, sharedCompletion, buildPluginInfoVar](const DSGNRG::Host::ScanSummary& summary)
                {
                    juce::MessageManager::callAsync([safeThis, sharedCompletion, summary, buildPluginInfoVar]()
                    {
                        if (safeThis == nullptr) return;
                        juce::Array<juce::var> arr;
                        for (const auto& p : summary.plugins)
                            arr.add(buildPluginInfoVar(p));

                        juce::DynamicObject::Ptr resObj = new juce::DynamicObject();
                        resObj->setProperty("count", summary.foundCount);
                        resObj->setProperty("failedCount", summary.failedCount);
                        resObj->setProperty("blacklistedCount", summary.blacklistedCount);
                        resObj->setProperty("cancelled", summary.cancelled);
                        resObj->setProperty("plugins", arr);
                        (*sharedCompletion)(juce::var(resObj.get()));
                    });
                });

            if (!started)
            {
                juce::Array<juce::var> arr;
                for (const auto& p : host->getAvailablePlugins())
                    arr.add(buildPluginInfoVar(p));

                juce::DynamicObject::Ptr resObj = new juce::DynamicObject();
                resObj->setProperty("count", arr.size());
                resObj->setProperty("failedCount", 0);
                resObj->setProperty("blacklistedCount", static_cast<int>(host->getBlacklistedPlugins().size()));
                resObj->setProperty("cancelled", false);
                resObj->setProperty("alreadyScanning", true);
                resObj->setProperty("plugins", arr);
                (*sharedCompletion)(juce::var(resObj.get()));
            }
        });

        browserOptions = browserOptions.withNativeFunction("cancelVstScan", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            audioProcessor.getPluginHostManager().cancelScan();
            completion(juce::var(true));
        });

        browserOptions = browserOptions.withNativeFunction("clearPluginBlacklist", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            completion(juce::var(audioProcessor.getPluginHostManager().clearBlacklist()));
        });

        browserOptions = browserOptions.withNativeFunction("getBlacklistedPlugins", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::Array<juce::var> arr;
            for (const auto& b : audioProcessor.getPluginHostManager().getBlacklistedPlugins())
                arr.add(juce::String(b));
            completion(juce::var(arr));
        });

        browserOptions = browserOptions.withNativeFunction("getAvailablePlugins", [this, buildPluginInfoVar](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            auto plugins = audioProcessor.getPluginHostManager().getAvailablePlugins();
            juce::Array<juce::var> arr;
            for (const auto& p : plugins)
                arr.add(buildPluginInfoVar(p));
            completion(juce::var(arr));
        });

        browserOptions = browserOptions.withNativeFunction("loadPlugin", [this, buildHostedSlotVar](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::DynamicObject::Ptr result = new juce::DynamicObject();
            if (args.size() < 3)
            {
                result->setProperty("success", false);
                result->setProperty("error", "Missing arguments (trackIndex, slotIndex, identifier)");
                completion(juce::var(result.get()));
                return;
            }
            const int trackIdx = static_cast<int>(args[0]);
            const int slotIdx = static_cast<int>(args[1]);
            const std::string identifier = args[2].toString().toStdString();
            const int midiChannel = args.size() >= 4 ? static_cast<int>(args[3]) : 0;
            const bool autoOpenEditor = args.size() >= 5 ? static_cast<bool>(args[4]) : true;

            double sr = audioProcessor.getSampleRate();
            if (sr <= 0.0) sr = 44100.0;
            int bs = audioProcessor.getBlockSize();
            if (bs <= 0) bs = 512;

            DSGNRG::Host::HostedPluginSummary loadedSummary;
            juce::String errMsg;
            const bool ok = audioProcessor.getPluginHostManager().loadPluginToSlot(
                trackIdx, slotIdx, midiChannel, identifier, sr, bs, loadedSummary, errMsg);

            if (ok && autoOpenEditor)
                audioProcessor.getPluginHostManager().openPluginWindowForSlot(trackIdx, slotIdx);

            result->setProperty("success", ok);
            result->setProperty("error", errMsg);
            result->setProperty("trackIndex", trackIdx);
            result->setProperty("slotIndex", slotIdx);
            if (ok)
                result->setProperty("plugin", buildHostedSlotVar(loadedSummary));
            completion(juce::var(result.get()));
        });

        browserOptions = browserOptions.withNativeFunction("browseAndLoadPlugin", [this, buildPluginInfoVar, buildHostedSlotVar](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            const int trackIdx = args.size() >= 1 ? static_cast<int>(args[0]) : 0;
            const int slotIdx = args.size() >= 2 ? static_cast<int>(args[1]) : 0;
            const int midiChannel = args.size() >= 3 ? static_cast<int>(args[2]) : 0;
            const bool autoOpenEditor = args.size() >= 4 ? static_cast<bool>(args[3]) : true;

            juce::File initialDir("C:/Program Files/Common Files/VST3");
            if (!initialDir.isDirectory())
                initialDir = juce::File::getSpecialLocation(juce::File::userHomeDirectory);

            activeFileChooser = std::make_unique<juce::FileChooser>(
                "Select 64-bit VST3 / LV2 / VST2 Plugin",
                initialDir,
                "*.vst3;*.lv2;*.dll",
                true);

            juce::Component::SafePointer<WebPluginEditor> safeThis(this);
            auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));

            activeFileChooser->launchAsync(
                juce::FileBrowserComponent::openMode
                    | juce::FileBrowserComponent::canSelectFiles
                    | juce::FileBrowserComponent::canSelectDirectories,
                [safeThis, sharedCompletion, trackIdx, slotIdx, midiChannel, autoOpenEditor, buildPluginInfoVar, buildHostedSlotVar](const juce::FileChooser& chooser)
                {
                    if (safeThis == nullptr)
                        return;

                    juce::DynamicObject::Ptr result = new juce::DynamicObject();
                    const auto chosenFile = chooser.getResult();
                    if (chosenFile == juce::File())
                    {
                        result->setProperty("success", false);
                        result->setProperty("cancelled", true);
                        result->setProperty("error", "");
                        (*sharedCompletion)(juce::var(result.get()));
                        return;
                    }

                    double sr = safeThis->audioProcessor.getSampleRate();
                    if (sr <= 0.0) sr = 44100.0;
                    int bs = safeThis->audioProcessor.getBlockSize();
                    if (bs <= 0) bs = 512;

                    DSGNRG::Host::HostedPluginSummary loadedSummary;
                    juce::String errMsg;
                    auto& host = safeThis->audioProcessor.getPluginHostManager();
                    const bool ok = host.loadPluginFromFile(
                        trackIdx, slotIdx, midiChannel,
                        chosenFile.getFullPathName().toStdString(),
                        sr, bs, loadedSummary, errMsg);

                    if (ok && autoOpenEditor)
                        host.openPluginWindowForSlot(trackIdx, slotIdx);

                    result->setProperty("success", ok);
                    result->setProperty("cancelled", false);
                    result->setProperty("error", errMsg);
                    result->setProperty("trackIndex", trackIdx);
                    result->setProperty("slotIndex", slotIdx);
                    if (ok)
                    {
                        result->setProperty("plugin", buildHostedSlotVar(loadedSummary));
                        juce::Array<juce::var> avail;
                        for (const auto& p : host.getAvailablePlugins())
                            avail.add(buildPluginInfoVar(p));
                        result->setProperty("plugins", avail);
                    }
                    (*sharedCompletion)(juce::var(result.get()));
                });
        });

        browserOptions = browserOptions.withNativeFunction("browseScanFolder", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::File initialDir("C:/Program Files/Common Files/VST3");
            if (!initialDir.isDirectory())
                initialDir = juce::File::getSpecialLocation(juce::File::userHomeDirectory);

            activeFileChooser = std::make_unique<juce::FileChooser>(
                "Select Custom Plugin Scan Folder",
                initialDir,
                "",
                true);

            juce::Component::SafePointer<WebPluginEditor> safeThis(this);
            auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));

            activeFileChooser->launchAsync(
                juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectDirectories,
                [safeThis, sharedCompletion](const juce::FileChooser& chooser)
                {
                    if (safeThis == nullptr)
                        return;

                    juce::DynamicObject::Ptr result = new juce::DynamicObject();
                    const auto chosenDir = chooser.getResult();
                    if (!chosenDir.isDirectory())
                    {
                        result->setProperty("success", false);
                        result->setProperty("cancelled", true);
                        (*sharedCompletion)(juce::var(result.get()));
                        return;
                    }

                    auto& host = safeThis->audioProcessor.getPluginHostManager();
                    const auto normPath = chosenDir.getFullPathName().replaceCharacter('\\', '/').toStdString();
                    const bool ok = host.addCustomScanPath(normPath);

                    juce::Array<juce::var> pathsArr;
                    for (const auto& p : host.getScanPaths())
                        pathsArr.add(juce::String(p));

                    result->setProperty("success", ok);
                    result->setProperty("cancelled", false);
                    result->setProperty("path", juce::String(normPath));
                    result->setProperty("scanPaths", pathsArr);
                    (*sharedCompletion)(juce::var(result.get()));
                });
        });

        browserOptions = browserOptions.withNativeFunction("unloadPlugin", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                const bool ok = audioProcessor.getPluginHostManager().unloadPluginFromSlot(static_cast<int>(args[0]), static_cast<int>(args[1]));
                completion(juce::var(ok));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("swapPluginSlots", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 3)
            {
                const bool ok = audioProcessor.getPluginHostManager().swapPluginSlots(
                    static_cast<int>(args[0]), static_cast<int>(args[1]), static_cast<int>(args[2]));
                completion(juce::var(ok));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("setPluginBypass", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 3)
            {
                const bool ok = audioProcessor.getPluginHostManager().setPluginBypass(
                    static_cast<int>(args[0]), static_cast<int>(args[1]), static_cast<bool>(args[2]));
                completion(juce::var(ok));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("openPluginWindow", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                const bool ok = audioProcessor.getPluginHostManager().openPluginWindowForSlot(static_cast<int>(args[0]), static_cast<int>(args[1]));
                completion(juce::var(ok));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("closePluginWindow", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                const bool ok = audioProcessor.getPluginHostManager().closePluginWindowForSlot(static_cast<int>(args[0]), static_cast<int>(args[1]));
                completion(juce::var(ok));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("getLoadedPlugins", [this, buildHostedSlotVar](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            auto loaded = audioProcessor.getPluginHostManager().getLoadedPlugins();
            juce::Array<juce::var> arr;
            for (const auto& s : loaded)
                arr.add(buildHostedSlotVar(s));
            completion(juce::var(arr));
        });

        browserOptions = browserOptions.withNativeFunction("getSupportedFormats", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::Array<juce::var> arr;
            for (const auto& f : audioProcessor.getPluginHostManager().getSupportedFormats())
                arr.add(juce::String(f));
            completion(juce::var(arr));
        });

        browserOptions = browserOptions.withNativeFunction("getScanPaths", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::Array<juce::var> arr;
            for (const auto& p : audioProcessor.getPluginHostManager().getScanPaths())
                arr.add(juce::String(p));
            completion(juce::var(arr));
        });

        browserOptions = browserOptions.withNativeFunction("addCustomScanPath", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
            {
                completion(juce::var(audioProcessor.getPluginHostManager().addCustomScanPath(args[0].toString().toStdString())));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("removeCustomScanPath", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
            {
                completion(juce::var(audioProcessor.getPluginHostManager().removeCustomScanPath(args[0].toString().toStdString())));
                return;
            }
            completion(juce::var(false));
        });

        // 6b. Transport Control Native Binding: Play / Pause / Stop / Seek from UI
        browserOptions = browserOptions.withNativeFunction("setTransportState", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
            {
                bool isPlaying = static_cast<bool>(args[0]);
                if (args.size() >= 2 && static_cast<double>(args[1]) > 0.0)
                {
                    audioProcessor.getTransportController().setBpm(static_cast<double>(args[1]));
                }
                if (args.size() >= 3)
                {
                    double beats = static_cast<double>(args[2]);
                    double sampleRate = audioProcessor.getSampleRate();
                    if (sampleRate <= 0.0) sampleRate = 44100.0;
                    double bpm = audioProcessor.getTransportController().getBpm();
                    int64_t targetSample = static_cast<int64_t>((beats / (bpm / 60.0)) * sampleRate);
                    audioProcessor.getTransportController().setPositionSamples(targetSample);
                }

                if (isPlaying)
                {
                    audioProcessor.setUseHostTransport(false);
                    audioProcessor.requestTransportFadeIn();
                    audioProcessor.getTransportController().play();
                }
                else
                {
                    audioProcessor.getTransportController().pause();
                    audioProcessor.stopAllVoices();
                }
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        // 6b2. Loop Region Native Binding: Sync UI Loop Start/End/Enabled to C++ TransportController
        browserOptions = browserOptions.withNativeFunction("setLoopRegion", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 3)
            {
                const bool enabled = static_cast<bool>(args[0]);
                const double startBeats = static_cast<double>(args[1]);
                const double endBeats = static_cast<double>(args[2]);
                audioProcessor.getTransportController().setLoopRangeBeats(startBeats, endBeats, enabled);
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        // ARCH-P12-001/002: Unidirectional ProjectDocument (Layer 1) JSON-RPC Bridge
        browserOptions = browserOptions.withNativeFunction("dispatchDocumentCommand", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
            {
                const juce::String type = args[0].toString();
                const juce::var payload = args.size() >= 2 ? args[1] : juce::var();
                const bool ok = audioProcessor.dispatchDocumentCommand(type, payload);
                juce::DynamicObject::Ptr res = new juce::DynamicObject();
                res->setProperty("ok", ok);
                res->setProperty("snapshot", audioProcessor.getProjectDocument().toJsonVar());
                completion(juce::var(res.get()));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("getDocumentSnapshot", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            completion(audioProcessor.getProjectDocument().toJsonVar());
        });

        browserOptions = browserOptions.withNativeFunction("documentUndo", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            audioProcessor.undoDocument();
            completion(audioProcessor.getProjectDocument().toJsonVar());
        });

        browserOptions = browserOptions.withNativeFunction("documentRedo", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            audioProcessor.redoDocument();
            completion(audioProcessor.getProjectDocument().toJsonVar());
        });

        // 6c2. Phase 5.3 & 5.4: Native Audio Track Import & Recording Transport IPC
        browserOptions = browserOptions.withNativeFunction("importAudioClip", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            auto* res = new juce::DynamicObject();
            if (args.size() >= 1)
            {
                const juce::File f(args[0].toString());
                const int trackIdx = (args.size() >= 2) ? static_cast<int>(args[1]) : 0;
                const int64_t startSample = (args.size() >= 3) ? static_cast<int64_t>(args[2]) : 0;
                std::string err;
                const std::string clipId = audioProcessor.getAudioTrackEngine().importAudioFile(f, trackIdx, startSample, err);
                res->setProperty("success", !clipId.empty());
                res->setProperty("clipId", juce::String(clipId));
                res->setProperty("error", juce::String(err));
            }
            else
            {
                res->setProperty("success", false);
                res->setProperty("error", "Missing file path argument");
            }
            completion(juce::var(res));
        });

        // OPT-001: Native OS file picker -> direct disk import (zero Base64 IPC overhead or 3x JS RAM spikes)
        browserOptions = browserOptions.withNativeFunction("browseAndImportAudioClip", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            const int trackIdx = (args.size() >= 1) ? static_cast<int>(args[0]) : 0;
            const int64_t startSample = (args.size() >= 2) ? static_cast<int64_t>(static_cast<double>(args[1])) : 0;

            juce::File initialDir = juce::File::getSpecialLocation(juce::File::userMusicDirectory);
            if (!initialDir.isDirectory())
                initialDir = juce::File::getSpecialLocation(juce::File::userHomeDirectory);

            activeFileChooser = std::make_unique<juce::FileChooser>(
                "Import Audio Clip (WAV / MP3 / FLAC / OGG / AIFF / M4A)",
                initialDir,
                "*.wav;*.mp3;*.flac;*.ogg;*.aif;*.aiff;*.m4a",
                true);

            juce::Component::SafePointer<WebPluginEditor> safeThis(this);
            auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));

            activeFileChooser->launchAsync(
                juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
                [safeThis, sharedCompletion, trackIdx, startSample](const juce::FileChooser& chooser)
                {
                    if (safeThis == nullptr)
                        return;

                    juce::DynamicObject::Ptr result = new juce::DynamicObject();
                    const auto chosenFile = chooser.getResult();
                    if (!chosenFile.existsAsFile())
                    {
                        result->setProperty("success", false);
                        result->setProperty("cancelled", true);
                        (*sharedCompletion)(juce::var(result.get()));
                        return;
                    }

                    std::string err;
                    const std::string clipId = safeThis->audioProcessor.getAudioTrackEngine().importAudioFile(
                        chosenFile, trackIdx, startSample, err);
                    result->setProperty("success", !clipId.empty());
                    result->setProperty("clipId", juce::String(clipId));
                    result->setProperty("name", chosenFile.getFileName());
                    result->setProperty("filePath", chosenFile.getFullPathName().replaceCharacter('\\', '/'));
                    result->setProperty("error", juce::String(err));
                    (*sharedCompletion)(juce::var(result.get()));
                });
        });

        browserOptions = browserOptions.withNativeFunction("getAudioClips", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::Array<juce::var> arr;
            for (const auto& c : audioProcessor.getAudioTrackEngine().getClipsSnapshot())
            {
                if (!c) continue;
                auto* obj = new juce::DynamicObject();
                obj->setProperty("id", juce::String(c->id));
                obj->setProperty("name", juce::String(c->name));
                obj->setProperty("trackIndex", c->trackIndex);
                obj->setProperty("startSample", static_cast<double>(c->startSample));
                obj->setProperty("sourceOffsetSamples", static_cast<double>(c->sourceOffsetSamples));
                obj->setProperty("lengthSamples", static_cast<double>(c->lengthSamples));
                obj->setProperty("gain", static_cast<double>(c->gain));
                obj->setProperty("playbackRate", static_cast<double>(c->playbackRate));
                obj->setProperty("pitchSemitones", static_cast<double>(c->pitchSemitones));
                obj->setProperty("warpEnabled", c->warpEnabled);
                obj->setProperty("fadeInSamples", c->fadeInSamples);
                obj->setProperty("fadeOutSamples", c->fadeOutSamples);
                obj->setProperty("muted", c->muted);
                obj->setProperty("reversed", c->reversed);
                obj->setProperty("sampleRate", c->sampleRate);
                obj->setProperty("numChannels", c->buffer ? c->buffer->getNumChannels() : 2);
                obj->setProperty("isMono", audioProcessor.getAudioTrackEngine().isTrackMono(c->trackIndex));
                juce::Array<juce::var> peaks;
                for (float p : c->peakOverview) peaks.add(static_cast<double>(p));
                obj->setProperty("peaks", peaks);
                arr.add(juce::var(obj));
            }
            completion(juce::var(arr));
        });

        browserOptions = browserOptions.withNativeFunction("setAudioTrackMono", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                const int trackIdx = static_cast<int>(args[0]);
                const bool isMono = static_cast<bool>(args[1]);
                audioProcessor.getAudioTrackEngine().setTrackMono(trackIdx, isMono);
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("setAudioTrackParams", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 6)
            {
                const int trackIdx = static_cast<int>(args[0]);
                const bool muted = static_cast<bool>(args[1]);
                const bool solo = static_cast<bool>(args[2]);
                const float gain = static_cast<float>(static_cast<double>(args[3]));
                const float pan = static_cast<float>(static_cast<double>(args[4]));
                const bool phaseInvert = static_cast<bool>(args[5]);
                audioProcessor.getAudioTrackEngine().setTrackParams(trackIdx, muted, solo, gain, pan, phaseInvert);
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("editAudioClip", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 8)
            {
                const bool ok = audioProcessor.getAudioTrackEngine().editClip(
                    args[0].toString().toStdString(),
                    static_cast<int64_t>(static_cast<double>(args[1])),
                    static_cast<int64_t>(static_cast<double>(args[2])),
                    static_cast<int64_t>(static_cast<double>(args[3])),
                    static_cast<float>(static_cast<double>(args[4])),
                    static_cast<int>(args[5]),
                    static_cast<int>(args[6]),
                    static_cast<bool>(args[7]));
                completion(juce::var(ok));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("splitAudioClip", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            auto* res = new juce::DynamicObject();
            if (args.size() >= 2)
            {
                const std::string newId = audioProcessor.getAudioTrackEngine().splitClipAtSample(
                    args[0].toString().toStdString(),
                    static_cast<int64_t>(static_cast<double>(args[1])));
                res->setProperty("success", !newId.empty());
                res->setProperty("newClipId", juce::String(newId));
            }
            else
            {
                res->setProperty("success", false);
            }
            completion(juce::var(res));
        });

        browserOptions = browserOptions.withNativeFunction("setAudioClipWarp", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 4)
            {
                const bool ok = audioProcessor.getAudioTrackEngine().setClipWarp(
                    args[0].toString().toStdString(),
                    static_cast<float>(static_cast<double>(args[1])),
                    static_cast<float>(static_cast<double>(args[2])),
                    static_cast<bool>(args[3]));
                completion(juce::var(ok));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("exportNativeEngineState", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            auto* res = new juce::DynamicObject();
            const auto vstTree = audioProcessor.getPluginHostManager().exportHostedStatesToValueTree();
            res->setProperty("vstStateXml", vstTree.toXmlString());

            juce::Array<juce::var> monoArr;
            for (int i = 0; i < DSGNRG::Engine::AudioTrackEngine::kMaxAudioTracks; ++i)
                monoArr.add(audioProcessor.getAudioTrackEngine().isTrackMono(i));
            res->setProperty("audioTrackMono", monoArr);

            juce::Array<juce::var> clipsArr;
            for (const auto& c : audioProcessor.getAudioTrackEngine().getClipsSnapshot())
            {
                if (!c) continue;
                auto* obj = new juce::DynamicObject();
                obj->setProperty("name", juce::String(c->name));
                obj->setProperty("filePath", juce::String(c->filePath));
                obj->setProperty("trackIndex", c->trackIndex);
                obj->setProperty("startSample", static_cast<double>(c->startSample));
                obj->setProperty("sourceOffsetSamples", static_cast<double>(c->sourceOffsetSamples));
                obj->setProperty("lengthSamples", static_cast<double>(c->lengthSamples));
                obj->setProperty("gain", static_cast<double>(c->gain));
                obj->setProperty("playbackRate", static_cast<double>(c->playbackRate));
                obj->setProperty("pitchSemitones", static_cast<double>(c->pitchSemitones));
                obj->setProperty("warpEnabled", c->warpEnabled);
                obj->setProperty("fadeInSamples", c->fadeInSamples);
                obj->setProperty("fadeOutSamples", c->fadeOutSamples);
                obj->setProperty("muted", c->muted);
                clipsArr.add(juce::var(obj));
            }
            res->setProperty("audioClips", clipsArr);
            completion(juce::var(res));
        });

        browserOptions = browserOptions.withNativeFunction("importNativeEngineState", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            auto* res = new juce::DynamicObject();
            int restoredVsts = 0;
            int restoredClips = 0;
            if (args.size() >= 1)
            {
                if (auto* obj = args[0].getDynamicObject())
                {
                    if (obj->hasProperty("vstStateXml"))
                    {
                        const juce::String xmlStr = obj->getProperty("vstStateXml").toString();
                        if (auto xml = juce::parseXML(xmlStr))
                        {
                            const auto tree = juce::ValueTree::fromXml(*xml);
                            restoredVsts = audioProcessor.getPluginHostManager().importHostedStatesFromValueTree(
                                tree, audioProcessor.getSampleRate() > 0.0 ? audioProcessor.getSampleRate() : 44100.0, 512);
                        }
                    }

                    if (auto* monoArr = obj->getProperty("audioTrackMono").getArray())
                    {
                        for (int i = 0; i < monoArr->size(); ++i)
                            audioProcessor.getAudioTrackEngine().setTrackMono(i, static_cast<bool>((*monoArr)[i]));
                    }

                    if (auto* clipsArr = obj->getProperty("audioClips").getArray())
                    {
                        audioProcessor.getAudioTrackEngine().clearAll();
                        for (const auto& item : *clipsArr)
                        {
                            if (auto* cObj = item.getDynamicObject())
                            {
                                const juce::File f(cObj->getProperty("filePath").toString());
                                if (f.existsAsFile())
                                {
                                    std::string err;
                                    const int trk = static_cast<int>(cObj->getProperty("trackIndex"));
                                    const int64_t startSamp = static_cast<int64_t>(static_cast<double>(cObj->getProperty("startSample")));
                                    const std::string cid = audioProcessor.getAudioTrackEngine().importAudioFile(f, trk, startSamp, err);
                                    if (!cid.empty())
                                    {
                                        audioProcessor.getAudioTrackEngine().editClip(
                                            cid,
                                            startSamp,
                                            static_cast<int64_t>(static_cast<double>(cObj->getProperty("sourceOffsetSamples"))),
                                            static_cast<int64_t>(static_cast<double>(cObj->getProperty("lengthSamples"))),
                                            static_cast<float>(static_cast<double>(cObj->getProperty("gain"))),
                                            static_cast<int>(cObj->getProperty("fadeInSamples")),
                                            static_cast<int>(cObj->getProperty("fadeOutSamples")),
                                            static_cast<bool>(cObj->getProperty("muted")));
                                        ++restoredClips;
                                    }
                                }
                            }
                        }
                    }
                }
            }
            res->setProperty("success", true);
            res->setProperty("restoredVsts", restoredVsts);
            res->setProperty("restoredClips", restoredClips);
            completion(juce::var(res));
        });

        // 8-Slot Live Looper & Retro-Grab Native Bindings
        browserOptions = browserOptions.withNativeFunction("looperGetState", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::Array<juce::var> arr;
            for (const auto& s : audioProcessor.getLiveLooper().getSlotsState())
            {
                auto* obj = new juce::DynamicObject();
                obj->setProperty("index", s.index);
                obj->setProperty("state", s.state);
                obj->setProperty("lengthSamples", s.lengthSamples);
                obj->setProperty("playheadNorm", static_cast<double>(s.playheadNorm));
                obj->setProperty("volume", static_cast<double>(s.volume));
                obj->setProperty("rate", static_cast<double>(s.rate));
                obj->setProperty("reversed", s.reversed);
                obj->setProperty("muted", s.muted);
                arr.add(juce::var(obj));
            }
            completion(juce::var(arr));
        });

        browserOptions = browserOptions.withNativeFunction("looperSetSlotAction", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                audioProcessor.getLiveLooper().setSlotAction(static_cast<int>(args[0]), args[1].toString().toStdString());
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("looperSetSlotVolume", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                audioProcessor.getLiveLooper().setSlotVolume(static_cast<int>(args[0]), static_cast<float>(static_cast<double>(args[1])));
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("looperRetroGrab", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                const bool ok = audioProcessor.getLiveLooper().retroGrabBars(
                    static_cast<int>(args[0]),
                    static_cast<int>(args[1]),
                    audioProcessor.getTransportController().getBpm());
                completion(juce::var(ok));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("looperBounceToTrack", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            auto* res = new juce::DynamicObject();
            if (args.size() >= 2)
            {
                const std::string cid = audioProcessor.getLiveLooper().bounceSlotToAudioTrack(
                    static_cast<int>(args[0]),
                    audioProcessor.getAudioTrackEngine(),
                    static_cast<int>(args[1]),
                    audioProcessor.getTransportController().getSamplePosition());
                res->setProperty("success", !cid.empty());
                res->setProperty("clipId", juce::String(cid));
            }
            else
            {
                res->setProperty("success", false);
            }
            completion(juce::var(res));
        });

        browserOptions = browserOptions.withNativeFunction("importAudioBase64", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            auto* res = new juce::DynamicObject();
            if (args.size() >= 2)
            {
                const std::string name = args[0].toString().toStdString();
                const juce::String b64 = args[1].toString();
                const int trackIdx = (args.size() >= 3) ? static_cast<int>(args[2]) : 0;
                const int64_t startSample = (args.size() >= 4) ? static_cast<int64_t>(static_cast<double>(args[3])) : 0;

                juce::MemoryOutputStream decoded;
                if (juce::Base64::convertFromBase64(decoded, b64) && decoded.getDataSize() > 0)
                {
                    std::string err;
                    const std::string clipId = audioProcessor.getAudioTrackEngine().importAudioMemory(
                        decoded.getData(), decoded.getDataSize(), name, trackIdx, startSample, err);
                    res->setProperty("success", !clipId.empty());
                    res->setProperty("clipId", juce::String(clipId));
                    res->setProperty("error", juce::String(err));
                }
                else
                {
                    res->setProperty("success", false);
                    res->setProperty("error", "Base64 decode failed");
                }
            }
            else
            {
                res->setProperty("success", false);
                res->setProperty("error", "Missing name/base64 arguments");
            }
            completion(juce::var(res));
        });

        browserOptions = browserOptions.withNativeFunction("removeAudioClip", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            const bool ok = (args.size() >= 1) && audioProcessor.getAudioTrackEngine().removeClip(args[0].toString().toStdString());
            completion(juce::var(ok));
        });

        browserOptions = browserOptions.withNativeFunction("setAudioClipReversed", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            const bool ok = (args.size() >= 2) && audioProcessor.getAudioTrackEngine().setClipReversed(
                args[0].toString().toStdString(), static_cast<bool>(args[1]));
            completion(juce::var(ok));
        });

        browserOptions = browserOptions.withNativeFunction("duplicateAudioClip", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            auto* res = new juce::DynamicObject();
            if (args.size() >= 2)
            {
                const std::string newId = audioProcessor.getAudioTrackEngine().duplicateClip(
                    args[0].toString().toStdString(), static_cast<int64_t>(static_cast<double>(args[1])));
                res->setProperty("success", !newId.empty());
                res->setProperty("newClipId", juce::String(newId));
            }
            else
            {
                res->setProperty("success", false);
            }
            completion(juce::var(res));
        });

        browserOptions = browserOptions.withNativeFunction("setRecordArmed", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
                audioProcessor.getRecordingEngine().setRecordArmed(static_cast<bool>(args[0]));
            completion(juce::var(audioProcessor.getRecordingEngine().isRecordArmed()));
        });

        browserOptions = browserOptions.withNativeFunction("setMetronomeEnabled", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
                audioProcessor.getRecordingEngine().setMetronomeEnabled(static_cast<bool>(args[0]));
            completion(juce::var(audioProcessor.getRecordingEngine().isMetronomeEnabled()));
        });

        browserOptions = browserOptions.withNativeFunction("startRecording", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            const int64_t pos = audioProcessor.getTransportController().getSamplePosition();
            audioProcessor.getRecordingEngine().startRecording(pos);
            audioProcessor.setUseHostTransport(false);
            audioProcessor.requestTransportFadeIn();
            audioProcessor.getTransportController().play();
            completion(juce::var(true));
        });

        browserOptions = browserOptions.withNativeFunction("stopRecording", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            auto& rec = audioProcessor.getRecordingEngine();
            const int64_t startSample = rec.getRecordStartSample();
            rec.stopRecording();
            audioProcessor.getTransportController().pause();
            audioProcessor.stopAllVoices();

            auto recordedAudio = rec.drainRecordedAudio();
            auto recordedMidi = rec.drainRecordedMidi();
            std::string clipId;
            if (recordedAudio != nullptr && recordedAudio->getNumSamples() > 0)
            {
                const double sr = (audioProcessor.getSampleRate() > 0.0) ? audioProcessor.getSampleRate() : 44100.0;
                clipId = audioProcessor.getAudioTrackEngine().addBufferClip("Recorded Take", "", 0, startSample, sr, std::move(recordedAudio));
            }
            auto* res = new juce::DynamicObject();
            res->setProperty("success", true);
            res->setProperty("audioClipId", juce::String(clipId));
            res->setProperty("midiEventCount", static_cast<int>(recordedMidi.size()));
            completion(juce::var(res));
        });

        // 6d. Channel Mute & Solo Native Bindings from UI Mixer
        browserOptions = browserOptions.withNativeFunction("setTrackMute", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                int channel = static_cast<int>(args[0]);
                bool muted = static_cast<bool>(args[1]);
                audioProcessor.setChannelMute(channel, muted);
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("setTrackSolo", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                int channel = static_cast<int>(args[0]);
                bool solo = static_cast<bool>(args[1]);
                audioProcessor.setChannelSolo(channel, solo);
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        // 6d2. Full Native Mixer Console RPCs (Volume, Pan, Channel EQ, Aux Sends/Returns, Master, Monitor MONO)
        browserOptions = browserOptions.withNativeFunction("setTrackVolume", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                audioProcessor.setTrackVolumeGain(static_cast<int>(args[0]), static_cast<float>(args[1]));
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("setTrackPan", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                audioProcessor.setTrackPan(static_cast<int>(args[0]), static_cast<float>(args[1]));
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("setTrackChannelEq", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2 && args[1].isObject())
            {
                const int trackIdx = static_cast<int>(args[0]);
                auto& eq = audioProcessor.getTrackChannelEq(trackIdx);
                const auto& o = args[1];
                if (o.hasProperty("enabled"))     eq.setEnabled(static_cast<bool>(o["enabled"]));
                if (o.hasProperty("phaseInvert")) eq.setPhaseInvert(static_cast<bool>(o["phaseInvert"]));
                if (o.hasProperty("hpfEnabled") || o.hasProperty("hpfFreq"))
                    eq.setHpf(static_cast<bool>(o["hpfEnabled"]), static_cast<float>(o["hpfFreq"]));
                if (o.hasProperty("lowFreq") || o.hasProperty("lowGainDb"))
                    eq.setLowShelf(static_cast<float>(o["lowFreq"]), static_cast<float>(o["lowGainDb"]));
                if (o.hasProperty("midFreq") || o.hasProperty("midGainDb") || o.hasProperty("midQ"))
                    eq.setMidBell(static_cast<float>(o["midFreq"]), static_cast<float>(o["midGainDb"]),
                                  o.hasProperty("midQ") ? static_cast<float>(o["midQ"]) : 1.2f);
                if (o.hasProperty("highFreq") || o.hasProperty("highGainDb"))
                    eq.setHighShelf(static_cast<float>(o["highFreq"]), static_cast<float>(o["highGainDb"]));
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("setTrackAuxSend", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 3)
            {
                audioProcessor.setTrackAuxSend(static_cast<int>(args[0]), static_cast<int>(args[1]), static_cast<float>(args[2]));
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("setTrackPreFader", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                audioProcessor.setTrackPreFader(static_cast<int>(args[0]), static_cast<bool>(args[1]));
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("setAuxReturnState", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 5)
            {
                audioProcessor.setAuxReturnState(
                    static_cast<int>(args[0]),
                    static_cast<float>(args[1]),
                    static_cast<bool>(args[2]),
                    static_cast<bool>(args[3]),
                    static_cast<float>(args[4]));
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("setMasterVolume", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
            {
                audioProcessor.setMasterVolumeGain(static_cast<float>(args[0]));
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        browserOptions = browserOptions.withNativeFunction("setMasterMonitorMono", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
            {
                audioProcessor.setMasterMonitorMono(static_cast<bool>(args[0]));
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        // 6d3. Native C++ RT AI Engine (AIModule) State & Config RPCs
        browserOptions = browserOptions.withNativeFunction("getAiModuleState", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::DynamicObject::Ptr obj = new juce::DynamicObject();
            if (auto* ai = audioProcessor.getAIModule())
            {
                obj->setProperty("enabled", ai->isRealTimeEnabled());
                obj->setProperty("humanizeAmount", static_cast<double>(ai->getHumanizeAmount()));
                obj->setProperty("harmonizeCh3", ai->isHarmonizeCh3Enabled());
                obj->setProperty("transformedNotesCount", static_cast<juce::int64>(ai->getTransformedNotesCount()));
            }
            else
            {
                obj->setProperty("enabled", false);
                obj->setProperty("humanizeAmount", 0.35);
                obj->setProperty("harmonizeCh3", true);
                obj->setProperty("transformedNotesCount", 0);
            }
            completion(juce::var(obj.get()));
        });

        browserOptions = browserOptions.withNativeFunction("setAiModuleConfig", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (auto* ai = audioProcessor.getAIModule())
            {
                if (args.size() >= 1) ai->enableRealTimeEnhancement(static_cast<bool>(args[0]));
                if (args.size() >= 2) ai->setHumanizeAmount(static_cast<float>(args[1]));
                if (args.size() >= 3) ai->setHarmonizeCh3(static_cast<bool>(args[2]));
                completion(juce::var(true));
                return;
            }
            completion(juce::var(false));
        });

        // 6e. Phase 4.7: Offline Stem & Master WAV Rendering
        // ARRANGE-PRO-001: Track Freeze / Bounce-in-Place (OfflineRenderer -> AudioTrackEngine + VST3 bypass)
        browserOptions = browserOptions.withNativeFunction("freezeTrackToAudioClip", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            const int trackIdx = (args.size() >= 1) ? static_cast<int>(args[0]) : 0;
            const juce::String trackName = (args.size() >= 2) ? args[1].toString() : ("Track " + juce::String(trackIdx + 1));
            const int targetAudioTrackIdx = (args.size() >= 3) ? static_cast<int>(args[2]) : 0;

            auto* res = new juce::DynamicObject();
            juce::File freezeDir = juce::File::getSpecialLocation(juce::File::tempDirectory).getChildFile("NeuroModFreeze");
            freezeDir.createDirectory();

            DSGNRG::Export::RenderConfig cfg;
            cfg.outputDirectory = freezeDir.getFullPathName().toStdString();
            cfg.filenamePrefix = ("freeze_t" + juce::String(trackIdx) + "_" + juce::String(juce::Time::currentTimeMillis())).toStdString();
            cfg.sampleRate = audioProcessor.getSampleRate() > 0.0 ? audioProcessor.getSampleRate() : 44100.0;
            cfg.bitDepth = 24;
            cfg.renderDiscreteStems = true;
            cfg.applyLimiter = false;
            cfg.tailSeconds = 1.0;

            std::atomic<bool> localCancel{false};
            const auto renderRes = DSGNRG::Export::OfflineRenderer::render(audioProcessor, cfg, &localCancel, nullptr);
            if (!renderRes.success || renderRes.generatedFiles.empty())
            {
                res->setProperty("success", false);
                res->setProperty("error", juce::String(renderRes.errorMessage.empty() ? "Offline freeze render failed" : renderRes.errorMessage));
                completion(juce::var(res));
                return;
            }

            // Pick discrete stem corresponding to trackIdx (generatedFiles[0] is Master, [1..N] are stems)
            const size_t stemPick = (static_cast<size_t>(trackIdx + 1) < renderRes.generatedFiles.size())
                ? static_cast<size_t>(trackIdx + 1)
                : 0u;
            const juce::File stemFile(renderRes.generatedFiles[stemPick]);

            std::string importErr;
            const std::string clipId = audioProcessor.getAudioTrackEngine().importAudioFile(
                stemFile, targetAudioTrackIdx, 0, importErr);

            // PRO-DAW-004: Snapshot per-slot bypass states and bypass hosted VST3/LV2 slots on the frozen track
            const int bypassedCount = audioProcessor.getPluginHostManager().freezeTrackPlugins(trackIdx);

            res->setProperty("success", !clipId.empty());
            res->setProperty("clipId", juce::String(clipId));
            res->setProperty("audioTrackIndex", targetAudioTrackIdx);
            res->setProperty("bypassedSlots", bypassedCount);
            res->setProperty("name", "❄️ " + trackName + " (Frozen)");
            res->setProperty("error", juce::String(importErr));
            completion(juce::var(res));
        });

        // PRO-DAW-004: Unfreeze track — remove frozen clip and restore exact pre-freeze per-slot bypass states
        browserOptions = browserOptions.withNativeFunction("unfreezeTrackAudioClip", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            const int trackIdx = (args.size() >= 1) ? static_cast<int>(args[0]) : 0;
            const juce::String clipId = (args.size() >= 2) ? args[1].toString() : juce::String();
            if (clipId.isNotEmpty())
                audioProcessor.getAudioTrackEngine().removeClip(clipId.toStdString());
            const int restoredCount = audioProcessor.getPluginHostManager().unfreezeTrackPlugins(trackIdx);
            auto* res = new juce::DynamicObject();
            res->setProperty("success", true);
            res->setProperty("restoredSlots", restoredCount);
            completion(juce::var(res));
        });

        // PRO-DAW-005: Sync piecewise-linear TempoMap + time signature to C++ TransportController (RT & OfflineRenderer)
        browserOptions = browserOptions.withNativeFunction("setTempoMap", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            std::vector<DSGNRG::Engine::TempoPoint> pts;
            if (args.size() >= 1 && args[0].isArray())
            {
                if (auto* arr = args[0].getArray())
                {
                    pts.reserve(static_cast<size_t>(arr->size()));
                    for (const auto& item : *arr)
                    {
                        if (auto* obj = item.getDynamicObject())
                        {
                            DSGNRG::Engine::TempoPoint tp;
                            tp.beat = static_cast<double>(obj->getProperty("beat"));
                            tp.bpm = static_cast<double>(obj->getProperty("bpm"));
                            pts.push_back(tp);
                        }
                    }
                }
            }
            const int num = (args.size() >= 2) ? static_cast<int>(args[1]) : 4;
            const int den = (args.size() >= 3) ? static_cast<int>(args[2]) : 4;
            audioProcessor.getTransportController().setTempoMap(
                pts.empty() ? nullptr : pts.data(), static_cast<int>(pts.size()), num, den);
            completion(juce::var(true));
        });

        browserOptions = browserOptions.withNativeFunction("renderStems", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (renderInProgress.load())
            {
                juce::DynamicObject::Ptr errObj = new juce::DynamicObject();
                errObj->setProperty("success", false);
                errObj->setProperty("errorMessage", "A render is already in progress.");
                completion(juce::var(errObj.get()));
                return;
            }

            DSGNRG::Export::RenderConfig config;
            if (args.size() >= 1 && args[0].isObject())
            {
                auto* obj = args[0].getDynamicObject();
                if (obj->hasProperty("outputDirectory"))
                    config.outputDirectory = obj->getProperty("outputDirectory").toString().toStdString();
                if (obj->hasProperty("filenamePrefix"))
                    config.filenamePrefix = obj->getProperty("filenamePrefix").toString().toStdString();
                if (obj->hasProperty("sampleRate"))
                    config.sampleRate = static_cast<double>(obj->getProperty("sampleRate"));
                if (obj->hasProperty("bitDepth"))
                    config.bitDepth = static_cast<int>(obj->getProperty("bitDepth"));
                if (obj->hasProperty("renderDiscreteStems"))
                    config.renderDiscreteStems = static_cast<bool>(obj->getProperty("renderDiscreteStems"));
                if (obj->hasProperty("applyLimiter"))
                    config.applyLimiter = static_cast<bool>(obj->getProperty("applyLimiter"));
            }

            if (config.outputDirectory.empty())
            {
                auto userMusicDir = juce::File::getSpecialLocation(juce::File::userMusicDirectory)
                    .getChildFile("NeuroMod_Exports");
                if (!userMusicDir.exists())
                    userMusicDir.createDirectory();
                config.outputDirectory = userMusicDir.getFullPathName().toStdString();
            }

            renderCancelToken.store(false);
            renderInProgress.store(true);
            if (renderThread.joinable())
                renderThread.join();

            juce::Component::SafePointer<WebPluginEditor> safeThis(this);

            // Execute render on joinable background thread with SafePointer guards
            renderThread = std::thread([this, safeThis, config, completion]()
            {
                auto progressCallback = [safeThis](float progress, const std::string& status)
                {
                    juce::MessageManager::callAsync([safeThis, progress, status]()
                    {
                        if (safeThis != nullptr && safeThis->webView != nullptr)
                        {
                            juce::DynamicObject::Ptr pObj = new juce::DynamicObject();
                            pObj->setProperty("progress", progress);
                            pObj->setProperty("status", juce::String(status));
                            safeThis->webView->emitEventIfBrowserIsVisible("renderProgress", juce::var(pObj.get()));
                        }
                    });
                };

                auto result = DSGNRG::Export::OfflineRenderer::render(audioProcessor, config, &renderCancelToken, progressCallback);
                renderInProgress.store(false);

                juce::MessageManager::callAsync([safeThis, result, completion]()
                {
                    if (safeThis == nullptr)
                        return;

                    juce::DynamicObject::Ptr resObj = new juce::DynamicObject();
                    resObj->setProperty("success", result.success);
                    resObj->setProperty("errorMessage", juce::String(result.errorMessage));
                    resObj->setProperty("renderDurationSeconds", result.renderDurationSeconds);
                    resObj->setProperty("audioDurationSeconds", result.audioDurationSeconds);
                    resObj->setProperty("realTimeSpeedRatio", result.realTimeSpeedRatio);
                    resObj->setProperty("totalSamplesRendered", static_cast<double>(result.totalSamplesRendered));

                    juce::Array<juce::var> filesArr;
                    for (const auto& f : result.generatedFiles)
                        filesArr.add(juce::String(f));
                    resObj->setProperty("generatedFiles", filesArr);

                    completion(juce::var(resObj.get()));

                    if (safeThis->webView != nullptr)
                        safeThis->webView->emitEventIfBrowserIsVisible("renderComplete", juce::var(resObj.get()));
                });
            });
        });

        browserOptions = browserOptions.withNativeFunction("cancelRender", [this](const juce::Array<juce::var>&, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            renderCancelToken.store(true);
            completion(juce::var(true));
        });

        browserOptions = browserOptions.withNativeFunction("openExportsFolder", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            juce::File targetDir;
            if (args.size() >= 1 && !args[0].toString().isEmpty())
                targetDir = juce::File(args[0].toString());
            else
                targetDir = juce::File::getSpecialLocation(juce::File::userMusicDirectory).getChildFile("NeuroMod_Exports");

            if (!targetDir.exists())
                targetDir.createDirectory();

            targetDir.startAsProcess();
            completion(juce::var(true));
        });

        // --- NeuroMod Automation Timeline & Hosted Plugin Parameter IPC ---
        browserOptions = browserOptions.withNativeFunction("syncAutomationToNative", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 1)
                audioProcessor.syncAutomationFromJson(args[0]);
            completion(juce::var(true));
        });

        browserOptions = browserOptions.withNativeFunction("getHostedPluginParameters", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            const int trackIdx = args.size() >= 1 ? static_cast<int>(args[0]) : -1;
            const auto params = audioProcessor.getPluginHostManager().getPluginParameters(trackIdx);
            juce::Array<juce::var> out;
            for (const auto& p : params)
            {
                juce::DynamicObject::Ptr obj = new juce::DynamicObject();
                obj->setProperty("trackIndex", p.trackIndex);
                obj->setProperty("slotIndex", p.slotIndex);
                obj->setProperty("pluginName", juce::String(p.pluginName));
                obj->setProperty("paramIndex", p.paramIndex);
                obj->setProperty("paramId", juce::String(p.paramId));
                obj->setProperty("name", juce::String(p.name));
                obj->setProperty("label", juce::String(p.label));
                obj->setProperty("defaultValue", p.defaultValue);
                obj->setProperty("currentValue", p.currentValue);
                obj->setProperty("isAutomatable", p.isAutomatable);
                out.add(juce::var(obj.get()));
            }
            completion(juce::var(out));
        });

        browserOptions = browserOptions.withNativeFunction("setHostedPluginParameter", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            const int trackIdx = args.size() >= 1 ? static_cast<int>(args[0]) : 0;
            const int slotIdx = args.size() >= 2 ? static_cast<int>(args[1]) : 0;
            const int paramIdx = args.size() >= 3 ? static_cast<int>(args[2]) : 0;
            const float normVal = args.size() >= 4 ? static_cast<float>(static_cast<double>(args[3])) : 0.5f;
            const bool ok = audioProcessor.getPluginHostManager().setPluginParameter(trackIdx, slotIdx, paramIdx, normVal);
            completion(juce::var(ok));
        });

        // 7. Local Asset Resource Provider: Serves dist/ through https://juce.backend/ with in-memory cache
        browserOptions = browserOptions.withResourceProvider([this](const juce::String& url) -> std::optional<juce::WebBrowserComponent::Resource>
        {
#ifdef DSGNRG_DEBUG_LOG
            juce::File debugLog("G:/ANITGRAVITY_PROJECTS/DSGNRG_DNB_MIDI_VST3/standalone_debug.log");
#endif
            // Strip query params or hash first so "/?v=<ts>" resolves cleanly to "index.html"
            juce::String path = url;
            if (path.containsChar('?'))
                path = path.upToFirstOccurrenceOf("?", false, false);
            if (path.containsChar('#'))
                path = path.upToFirstOccurrenceOf("#", false, false);
            if (path.startsWithChar('/'))
                path = path.substring(1);
            if (path.isEmpty() || path == "/")
                path = "index.html";

            const std::string cacheKey = path.toStdString();
            {
                std::lock_guard<std::mutex> lock(resourceCacheMutex);
                auto it = resourceCache.find(cacheKey);
                if (it != resourceCache.end())
                    return juce::WebBrowserComponent::Resource { it->second.first, it->second.second };
            }

            auto exeDir = juce::File::getSpecialLocation(juce::File::currentExecutableFile).getParentDirectory();
            juce::File targetFile;

#if defined(_DEBUG) || defined(DSGNRG_DEBUG_LOG)
            // In Debug builds, prefer live workspace Frontend/Web/dist/ first so npm run build is immediately visible
            {
                auto searchDir = exeDir;
                for (int depth = 0; depth < 6 && !targetFile.existsAsFile(); ++depth)
                {
                    auto candidate = searchDir.getChildFile("Frontend").getChildFile("Web").getChildFile("dist").getChildFile(path);
                    if (candidate.existsAsFile())
                        targetFile = candidate;
                    searchDir = searchDir.getParentDirectory();
                }
            }
            if (!targetFile.existsAsFile())
                targetFile = exeDir.getChildFile("dist").getChildFile(path);
#else
            targetFile = exeDir.getChildFile("dist").getChildFile(path);
            if (!targetFile.existsAsFile())
            {
                auto searchDir = exeDir;
                for (int depth = 0; depth < 6 && !targetFile.existsAsFile(); ++depth)
                {
                    auto candidate = searchDir.getChildFile("Frontend").getChildFile("Web").getChildFile("dist").getChildFile(path);
                    if (candidate.existsAsFile())
                        targetFile = candidate;
                    searchDir = searchDir.getParentDirectory();
                }
            }
#endif

            if (!targetFile.existsAsFile())
            {
#ifdef DSGNRG_DEBUG_LOG
                debugLog.appendText("ResourceProvider: 404 for url: " + url + " (resolved: " + targetFile.getFullPathName() + ")\n");
#endif
                return std::nullopt;
            }

            juce::MemoryBlock mb;
            if (!targetFile.loadFileAsData(mb))
            {
#ifdef DSGNRG_DEBUG_LOG
                debugLog.appendText("ResourceProvider: failed to read file: " + targetFile.getFullPathName() + "\n");
#endif
                return std::nullopt;
            }

            // Determine MIME type
            juce::String mime = "application/octet-stream";
            auto ext = targetFile.getFileExtension().toLowerCase();
            if (ext == ".html" || ext == ".htm") mime = "text/html";
            else if (ext == ".js" || ext == ".mjs") mime = "text/javascript";
            else if (ext == ".css") mime = "text/css";
            else if (ext == ".json" || ext == ".map") mime = "application/json";
            else if (ext == ".svg") mime = "image/svg+xml";
            else if (ext == ".png") mime = "image/png";
            else if (ext == ".jpg" || ext == ".jpeg") mime = "image/jpeg";
            else if (ext == ".woff2") mime = "font/woff2";
            else if (ext == ".woff") mime = "font/woff";
            else if (ext == ".ttf") mime = "font/ttf";
            else if (ext == ".wav") mime = "audio/wav";
            else if (ext == ".mp3") mime = "audio/mpeg";

            std::vector<std::byte> data(mb.getSize());
            if (mb.getSize() > 0)
                std::memcpy(data.data(), mb.getData(), mb.getSize());

            {
                std::lock_guard<std::mutex> lock(resourceCacheMutex);
                resourceCache.emplace(cacheKey, std::make_pair(data, mime));
            }

#ifdef DSGNRG_DEBUG_LOG
            debugLog.appendText("ResourceProvider: 200 for " + url + " (" + mime + ", " + juce::String(mb.getSize()) + " bytes)\n");
#endif
            return juce::WebBrowserComponent::Resource { std::move(data), mime };
        });

        startTimerHz(30);
        audioProcessor.getTelemetryFifo().setConsumerActive(true);
#endif
    }

    ~WebPluginEditor() override
    {
        stopTimer();
        audioProcessor.getTelemetryFifo().setConsumerActive(false);
        renderCancelToken.store(true);
        if (renderThread.joinable())
            renderThread.join();
        audioProcessor.getPluginHostManager().cancelScan();
        activeFileChooser.reset();
#ifdef DSGNRG_DEBUG_LOG
        juce::File f("G:/ANITGRAVITY_PROJECTS/DSGNRG_DNB_MIDI_VST3/standalone_debug.log");
        f.appendText("WebPluginEditor destructor called.\n");
#endif
    }

    void parentHierarchyChanged() override
    {
#if JUCE_WEB_BROWSER
        if (auto* topComp = getTopLevelComponent())
        {
            if (auto* dw = dynamic_cast<juce::DocumentWindow*>(topComp))
            {
                dw->setTitleBarButtonsRequired(juce::DocumentWindow::allButtons, false);
            }
        }

        if (webView == nullptr && getPeer() != nullptr)
        {
            initWebView();
        }
        else if (webView != nullptr)
        {
            webView->setBounds(getLocalBounds());
        }
#endif
    }

    void paint(juce::Graphics& g) override
    {
        g.fillAll(juce::Colour(0xff09090b)); // Dark modern aesthetic
        g.setColour(juce::Colours::cyan.withAlpha(0.7f));
        g.setFont(18.0f);
        g.drawText("NEUROMOD - AI Modular DNB & Electronic DAW...", getLocalBounds(), juce::Justification::centred, true);
    }

    void resized() override
    {
#if JUCE_WEB_BROWSER
        if (webView != nullptr)
            webView->setBounds(getLocalBounds());
#endif
    }

private:
    static juce::String resolveParameterId(juce::String paramId)
    {
        if (paramId == "cutoff")               return "reese_cutoff";
        if (paramId == "drive")                return "reese_drive";
        if (paramId == "pan")                  return "reese_spread";
        if (paramId == "crossoverLowHz")       return "reese_xover_low";
        if (paramId == "crossoverHighHz")      return "reese_xover_high";
        if (paramId == "chebyshevDrive")       return "reese_fold_drive";
        if (paramId == "chebyshevMorph")       return "reese_fold_morph";
        if (paramId == "chebyshevBias")        return "reese_fold_bias";
        if (paramId == "formantX")             return "reese_formant_x";
        if (paramId == "formantY")             return "reese_formant_y";
        if (paramId == "formantResonance")     return "reese_formant_res";
        return paramId;
    }

    bool applyPluginParameter(juce::String paramId, float value, bool isNormalized)
    {
        paramId = resolveParameterId(std::move(paramId));

        if (auto* param = audioProcessor.getAPVTS().getParameter(paramId))
        {
            float normalizedValue = value;
            if (!isNormalized && param->isAutomatable())
                normalizedValue = param->convertTo0to1(value);
            param->setValueNotifyingHost(juce::jlimit(0.0f, 1.0f, normalizedValue));
            return true;
        }
        return false;
    }

    static juce::var buildTelemetryVar(const DSGNRG::Audio::TelemetryFrame& frame)
    {
        juce::DynamicObject::Ptr obj = new juce::DynamicObject();
        obj->setProperty("peakMasterL", static_cast<double>(frame.peakMasterL));
        obj->setProperty("peakMasterR", static_cast<double>(frame.peakMasterR));
        obj->setProperty("rmsMasterL", static_cast<double>(frame.rmsMasterL));
        obj->setProperty("rmsMasterR", static_cast<double>(frame.rmsMasterR));
        obj->setProperty("peakKick", static_cast<double>(frame.peakKick));
        obj->setProperty("peakSub", static_cast<double>(frame.peakSub));
        obj->setProperty("peakReese", static_cast<double>(frame.peakReese));
        obj->setProperty("playheadPos", frame.playheadPos);

        juce::Array<juce::var> trackPeaksArr;
        trackPeaksArr.ensureStorageAllocated(8);
        for (float tp : frame.trackPeaks)
            trackPeaksArr.add(static_cast<double>(tp));
        obj->setProperty("trackPeaks", trackPeaksArr);

        juce::Array<juce::var> waveArr;
        waveArr.ensureStorageAllocated(128);
        for (float ws : frame.waveformMono)
            waveArr.add(static_cast<double>(ws));
        obj->setProperty("waveformL", waveArr);

        // Downsample 512 FFT bins -> 64 log-spaced max-pooled bins (8x smaller IPC payload)
        constexpr int kCompactBins = 64;
        const int srcLen = static_cast<int>(frame.spectrumBins.size());
        const double logMax = std::log(static_cast<double>(srcLen + 1));
        juce::Array<juce::var> binsArray;
        binsArray.ensureStorageAllocated(kCompactBins);
        int prevIdx = 0;
        for (int b = 0; b < kCompactBins; ++b)
        {
            const double t = static_cast<double>(b + 1) / static_cast<double>(kCompactBins);
            int endIdx = static_cast<int>(std::round(std::exp(t * logMax) - 1.0));
            if (endIdx <= prevIdx) endIdx = prevIdx + 1;
            if (b == kCompactBins - 1 || endIdx > srcLen) endIdx = srcLen;
            float binMax = 0.0f;
            for (int i = prevIdx; i < endIdx; ++i)
                binMax = std::max(binMax, frame.spectrumBins[static_cast<size_t>(i)]);
            binsArray.add(static_cast<double>(binMax));
            prevIdx = endIdx;
        }
        obj->setProperty("spectrumBins", binsArray);

        return juce::var(obj.get());
    }

    void timerCallback() override
    {
#if JUCE_WEB_BROWSER
        if (webView == nullptr)
            return;

        // MIDI-LEARN-002: Drain lock-free hardware/host MIDI CC & Note events BEFORE silent-frame early return
        {
            DSGNRGAudioProcessor::MidiLearnEvent mlEv;
            int drained = 0;
            while (drained < 16 && audioProcessor.popMidiLearnEventUI(mlEv))
            {
                juce::DynamicObject::Ptr obj = new juce::DynamicObject();
                obj->setProperty("channel", static_cast<int>(mlEv.channel));
                if (mlEv.kind == 0)
                {
                    obj->setProperty("cc", static_cast<int>(mlEv.number));
                    obj->setProperty("value", static_cast<double>(mlEv.value) / 127.0);
                    webView->emitEventIfBrowserIsVisible("midiCC", juce::var(obj.get()));
                }
                else
                {
                    obj->setProperty("note", static_cast<int>(mlEv.number));
                    obj->setProperty("velocity", static_cast<double>(mlEv.value) / 127.0);
                    webView->emitEventIfBrowserIsVisible("midiNote", juce::var(obj.get()));
                }
                ++drained;
            }
        }

        DSGNRG::Audio::TelemetryFrame frame;
        if (audioProcessor.getTelemetryFifo().popLatestFrame(frame))
        {
            lastTelemetryFrame = frame;
            const float maxPeak = std::max({
                frame.peakMasterL, frame.peakMasterR,
                frame.peakKick, frame.peakSub, frame.peakReese
            });
            const bool playheadMoved = std::abs(frame.playheadPos - lastEmittedPlayheadPos) >= 0.5f;
            if (maxPeak < 1.0e-5f && !playheadMoved)
            {
                if (++silentFrameCount > 2)
                    return;
            }
            else
            {
                silentFrameCount = 0;
            }
            lastEmittedPlayheadPos = frame.playheadPos;
            webView->emitEventIfBrowserIsVisible("telemetry", buildTelemetryVar(frame));
        }

        // Poll Live MCP -> GUI Hot-Sync file every ~250ms (8 ticks @ 30Hz)
        if ((++mcpSyncPollTick % 8) == 0)
        {
            auto syncFile = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
                                .getChildFile("NeuroMod")
                                .getChildFile("mcp_live_sync.json");
            if (syncFile.existsAsFile())
            {
                const int64_t modTime = syncFile.getLastModificationTime().toMilliseconds();
                if (modTime > lastMcpSyncModMs)
                {
                    lastMcpSyncModMs = modTime;
                    const juce::var parsed = juce::JSON::parse(syncFile);
                    if (auto* obj = parsed.getDynamicObject())
                    {
                        if (obj->hasProperty("bpm"))
                            applyPluginParameter("tempo", static_cast<float>(obj->getProperty("bpm")), false);
                        if (auto* paramsObj = obj->getProperty("parameters").getDynamicObject())
                        {
                            for (const auto& kv : paramsObj->getProperties())
                                applyPluginParameter(kv.name.toString(), static_cast<float>(kv.value), false);
                        }
                        webView->emitEventIfBrowserIsVisible("mcpLiveSync", parsed);
                    }
                }
            }
        }
#endif
    }

#if JUCE_WEB_BROWSER
    void initWebView()
    {
#ifdef DSGNRG_DEBUG_LOG
        juce::File debugLog("G:/ANITGRAVITY_PROJECTS/DSGNRG_DNB_MIDI_VST3/standalone_debug.log");
        bool supported = juce::WebBrowserComponent::areOptionsSupported(browserOptions);
        debugLog.appendText("initWebView: areOptionsSupported=" + juce::String(supported ? "true" : "false") + "\n");
#else
        bool supported = juce::WebBrowserComponent::areOptionsSupported(browserOptions);
#endif
        if (!supported)
            return;

        try
        {
#ifdef DSGNRG_DEBUG_LOG
            debugLog.appendText("Constructing CustomWebBrowserComponent after peer attachment...\n");
#endif
            webView = std::make_unique<CustomWebBrowserComponent>(browserOptions);
            addAndMakeVisible(*webView);
            webView->setBounds(getLocalBounds());

            auto targetUrl = juce::WebBrowserComponent::getResourceProviderRoot()
                           + "?v=" + juce::String(juce::Time::currentTimeMillis());
#ifdef DSGNRG_DEBUG_LOG
            debugLog.appendText("Navigating to ResourceProvider root (cache-busted): " + targetUrl + "\n");
#endif
            webView->goToURL(targetUrl);
#ifdef DSGNRG_DEBUG_LOG
            debugLog.appendText("CustomWebBrowserComponent successfully initialized and navigated.\n");
#endif
        }
        catch (const std::exception& e)
        {
#ifdef DSGNRG_DEBUG_LOG
            debugLog.appendText("Exception constructing CustomWebBrowserComponent: " + juce::String(e.what()) + "\n");
#else
            juce::ignoreUnused(e);
#endif
        }
        catch (...)
        {
#ifdef DSGNRG_DEBUG_LOG
            debugLog.appendText("Unknown exception constructing CustomWebBrowserComponent.\n");
#endif
        }
    }
#endif

    DSGNRGAudioProcessor& audioProcessor;
    DSGNRG::Audio::TelemetryFrame lastTelemetryFrame {};
    int silentFrameCount{0};
    float lastEmittedPlayheadPos{-1.0f};
    int mcpSyncPollTick{0};
    int64_t lastMcpSyncModMs{0};
    std::atomic<bool> renderInProgress{false};
    std::atomic<bool> renderCancelToken{false};
    std::thread renderThread;
    std::unique_ptr<juce::FileChooser> activeFileChooser;
    mutable std::unordered_map<std::string, std::pair<std::vector<std::byte>, juce::String>> resourceCache;
    mutable std::mutex resourceCacheMutex;
#if JUCE_WEB_BROWSER
    juce::WebBrowserComponent::Options browserOptions;
    std::unique_ptr<CustomWebBrowserComponent> webView;
#endif

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(WebPluginEditor)
};

} // namespace DSGNRG::UI
