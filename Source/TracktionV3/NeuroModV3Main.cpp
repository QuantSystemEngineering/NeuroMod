#include <JuceHeader.h>
#include <tracktion_engine/tracktion_engine.h>
#include "Plugins/NeuroModSynthPlugins.h"
#include "Core/NeuroModV3ModulationHost.h"
#include "Core/NeuroModV3CommandDsl.h"
#include "NeuroModV3McpBridge.h"
#include "RuntimeDiagnosticsLogger.h"
#include "../Core/ProjectWorkspaceManager.h"
#include <optional>
#ifdef _WIN32
 #ifndef NOMINMAX
  #define NOMINMAX
 #endif
 #ifndef WIN32_LEAN_AND_MEAN
  #define WIN32_LEAN_AND_MEAN
 #endif
 #include <objbase.h>
#endif

namespace te = tracktion;

static bool safeFindPluginTypesForFile(juce::AudioPluginFormat& fmt,
                                       juce::OwnedArray<juce::PluginDescription>& outDescs,
                                       const juce::String& filePath)
{
#ifdef _MSC_VER
    __try
    {
        fmt.findAllTypesForFile(outDescs, filePath);
        return true;
    }
    __except (EXCEPTION_EXECUTE_HANDLER)
    {
        return false;
    }
#else
    try
    {
        fmt.findAllTypesForFile(outDescs, filePath);
        return true;
    }
    catch (...)
    {
        return false;
    }
#endif
}

/**
 * Floating native VST3 / LV2 Plugin Editor Window for Tracktion Engine.
 * Tracktion Engine's default te::UIBehaviour::createPluginWindow() returns nullptr,
 * so this UIBehaviour subclass creates real always-on-top JUCE DocumentWindows.
 */
class NeuroModPluginEditorWindow : public juce::DocumentWindow
{
public:
    NeuroModPluginEditorWindow(te::Plugin& plugIn, te::PluginWindowState& stateIn, std::unique_ptr<juce::Component> editor)
        : juce::DocumentWindow(plugIn.getName(), juce::Colour(0xff10131e), juce::DocumentWindow::closeButton | juce::DocumentWindow::minimiseButton),
          windowState(stateIn)
    {
        setUsingNativeTitleBar(true);
        setResizable(true, false);
        setAlwaysOnTop(true);
        if (editor != nullptr)
        {
            if (editor->getWidth() < 120 || editor->getHeight() < 80)
                editor->setSize(std::max(480, editor->getWidth()), std::max(320, editor->getHeight()));
            setContentOwned(editor.release(), true);
        }
        else
        {
            setSize(480, 320);
        }

        const int safeW = std::max(320, getWidth());
        const int safeH = std::max(200, getHeight());
        if (windowState.lastWindowBounds.has_value() && !windowState.lastWindowBounds->isEmpty()
            && windowState.lastWindowBounds->getWidth() >= 120 && windowState.lastWindowBounds->getHeight() >= 80)
            setBounds(*windowState.lastWindowBounds);
        else
            centreWithSize(safeW, safeH);

        setVisible(true);
        toFront(true);
    }

    ~NeuroModPluginEditorWindow() override
    {
        windowState.lastWindowBounds = getBounds();
    }

    void closeButtonPressed() override
    {
        auto* ws = &windowState;
        juce::MessageManager::callAsync([ws]() {
            if (ws != nullptr)
                ws->closeWindowExplicitly();
        });
    }

private:
    te::PluginWindowState& windowState;
};

static juce::AudioProcessorEditor* safeCreatePluginEditor(juce::AudioPluginInstance* inst)
{
    if (inst == nullptr) return nullptr;
#ifdef _MSC_VER
    __try
    {
        return inst->createEditorIfNeeded();
    }
    __except (EXCEPTION_EXECUTE_HANDLER)
    {
        return nullptr;
    }
#else
    try { return inst->createEditorIfNeeded(); }
    catch (...) { return nullptr; }
#endif
}

static NeuroModPluginEditorWindow* createPluginEditorWindowImpl(te::Plugin* plug, te::PluginWindowState* pws, juce::Component* rawEditor)
{
    return new NeuroModPluginEditorWindow(*plug, *pws, std::unique_ptr<juce::Component>(rawEditor));
}

static NeuroModPluginEditorWindow* safeCreatePluginEditorWindow(te::Plugin* plug, te::PluginWindowState* pws, juce::Component* rawEditor)
{
    if (plug == nullptr || pws == nullptr || rawEditor == nullptr) return nullptr;
#ifdef _MSC_VER
    __try
    {
        return createPluginEditorWindowImpl(plug, pws, rawEditor);
    }
    __except (EXCEPTION_EXECUTE_HANDLER)
    {
        return nullptr;
    }
#else
    try { return createPluginEditorWindowImpl(plug, pws, rawEditor); }
    catch (...) { return nullptr; }
#endif
}

#ifdef _WIN32
#include <windows.h>
static LONG WINAPI neuroModUnhandledExceptionFilter(EXCEPTION_POINTERS* ep)
{
    const DWORD code = (ep && ep->ExceptionRecord) ? ep->ExceptionRecord->ExceptionCode : 0;
    const void* addr = (ep && ep->ExceptionRecord) ? ep->ExceptionRecord->ExceptionAddress : nullptr;
    const DWORD tid = GetCurrentThreadId();
    char buf[256];
    std::snprintf(buf, sizeof(buf),
                  "[FATAL] [CrashFilter] Unhandled SEH exception 0x%08lX at %p on thread %lu",
                  static_cast<unsigned long>(code), addr, static_cast<unsigned long>(tid));
    NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("FATAL", "CrashFilter", buf);
    return EXCEPTION_CONTINUE_SEARCH;
}
#endif

struct PreflightPlayHead : public juce::AudioPlayHead
{
    juce::Optional<PositionInfo> getPosition() const override
    {
        PositionInfo info;
        info.setBpm(174.0);
        info.setTimeSignature(TimeSignature{ 4, 4 });
        info.setIsPlaying(false);
        info.setIsRecording(false);
        info.setTimeInSamples(0);
        info.setTimeInSeconds(0.0);
        info.setPpqPosition(0.0);
        info.setPpqPositionOfLastBarStart(0.0);
        return info;
    }
};

static bool preflightVst3Impl(juce::AudioPluginFormatManager* fm, const juce::PluginDescription* desc, double sr, int blockSize)
{
    juce::String err;
    auto inst = fm->createPluginInstance(*desc, sr, blockSize, err);
    if (inst == nullptr)
        return false;
    PreflightPlayHead dummyPlayHead;
    inst->setNonRealtime(false);
    inst->setPlayHead(&dummyPlayHead);
    inst->prepareToPlay(sr, blockSize);
    const int numCh = std::max(2, std::max(inst->getTotalNumInputChannels(), inst->getTotalNumOutputChannels()));
    juce::AudioBuffer<float> buf(numCh, std::max(64, blockSize));
    buf.clear();
    juce::MidiBuffer midi;
    inst->processBlock(buf, midi);
    inst->setPlayHead(nullptr);
    inst->releaseResources();
    return true;
}

static bool safePreflightVst3(juce::AudioPluginFormatManager* fm, const juce::PluginDescription* desc, double sr, int blockSize, bool* outCrashed)
{
    if (outCrashed != nullptr) *outCrashed = false;
    if (fm == nullptr || desc == nullptr) return false;
#ifdef _MSC_VER
    __try
    {
        return preflightVst3Impl(fm, desc, sr, blockSize);
    }
    __except (EXCEPTION_EXECUTE_HANDLER)
    {
        if (outCrashed != nullptr) *outCrashed = true;
        return false;
    }
#else
    try { return preflightVst3Impl(fm, desc, sr, blockSize); }
    catch (...)
    {
        if (outCrashed != nullptr) *outCrashed = true;
        return false;
    }
#endif
}

static te::Plugin* createExternalPluginImpl(te::Edit* edit, const juce::PluginDescription* desc)
{
    auto ptr = edit->getPluginCache().createNewPlugin(te::ExternalPlugin::xmlTypeName, *desc);
    if (ptr != nullptr)
        ptr->incReferenceCount();
    return ptr.get();
}

static te::Plugin* safeCreateExternalPluginRaw(te::Edit* edit, const juce::PluginDescription* desc)
{
    if (edit == nullptr || desc == nullptr) return nullptr;
#ifdef _MSC_VER
    __try
    {
        return createExternalPluginImpl(edit, desc);
    }
    __except (EXCEPTION_EXECUTE_HANDLER)
    {
        return nullptr;
    }
#else
    try { return createExternalPluginImpl(edit, desc); }
    catch (...) { return nullptr; }
#endif
}

static int findSafePluginInsertIndex(te::AudioTrack& track)
{
    auto plugs = track.pluginList.getPlugins();
    for (int i = 0; i < plugs.size(); ++i)
    {
        auto* p = plugs[i].get();
        if (dynamic_cast<te::VolumeAndPanPlugin*>(p) != nullptr
            || dynamic_cast<te::AuxSendPlugin*>(p) != nullptr
            || dynamic_cast<te::LevelMeterPlugin*>(p) != nullptr)
            return i;
    }
    return plugs.size();
}

class NeuroModUIBehaviour : public te::UIBehaviour
{
public:
    std::unique_ptr<juce::Component> createPluginWindow(te::PluginWindowState& pws) override
    {
        if (auto* state = dynamic_cast<te::Plugin::WindowState*>(&pws))
        {
            auto& plug = state->plugin;
            if (auto* ext = dynamic_cast<te::ExternalPlugin*>(&plug))
            {
                if (auto* inst = ext->getAudioPluginInstance())
                {
                    if (auto* rawEd = safeCreatePluginEditor(inst))
                    {
                        if (auto* win = safeCreatePluginEditorWindow(&plug, &pws, rawEd))
                            return std::unique_ptr<juce::Component>(win);
                        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
                            "WARN", "VST3", "Native editor crashed on HWND attach for " + plug.getName() + " — falling back to Generic Editor");
                    }
                    // Fallback to safe JUCE GenericAudioProcessorEditor so user can still control all parameters
                    auto* genericEd = new juce::GenericAudioProcessorEditor(*inst);
                    if (auto* win = safeCreatePluginEditorWindow(&plug, &pws, genericEd))
                        return std::unique_ptr<juce::Component>(win);
                }
            }
        }
        return nullptr;
    }
};

/**
 * NeuroMod v3 Standalone DAW — Powered by Tracktion Engine + React/WebView2 UI
 * Uses te::Edit (juce::ValueTree) as the Single Source of Truth, pushing debounced
 * JSON snapshots to React via emitEventIfBrowserIsVisible("tracktionEditChanged", ...).
 */
class NeuroModV3MainComponent : public juce::Component,
                                private juce::ValueTree::Listener,
                                private juce::Timer
{
public:
    NeuroModV3MainComponent()
        : engine("NeuroMod v3", std::make_unique<NeuroModUIBehaviour>(), nullptr)
    {
        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().initialise();
#ifdef _WIN32
        SetUnhandledExceptionFilter(neuroModUnhandledExceptionFilter);
#endif
        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("INFO", "Startup", "Initializing NeuroMod v3 (Tracktion Engine)");
        NeuroModV3::Plugins::registerNeuroModPlugins(engine);
        NeuroModV3::Core::registerModulationTelemetryPlugin(engine);
        juce::addDefaultFormatsToManager(engine.getPluginManager().pluginFormatManager);

        // Explicitly register MP3 & Windows Media audio readers so MP3/M4A clips decode & render peaks reliably
        auto& afm = engine.getAudioFileFormatManager().readFormatManager;
#if JUCE_USE_MP3AUDIOFORMAT
        afm.registerFormat(new juce::MP3AudioFormat(), false);
#endif
#if JUCE_USE_WINDOWS_MEDIA_FORMAT && JUCE_WINDOWS
        afm.registerFormat(new juce::WindowsMediaAudioFormat(), false);
#endif

        sessionFile = workspace.getTracktionEditFile();
        edit = te::createEmptyEdit(engine, sessionFile);
        edit->ensureNumberOfAudioTracks(8);
        edit->tempoSequence.getTempos()[0]->setBpm(174.0);

        // Name default DNB tracks & insert NeuroMod custom synths onto bass tracks
        const char* defaultNames[8] = { "Kick", "Snare", "Breaks", "SubLock 808", "NeuroReese", "Liquid Pads", "Tech Leads", "Audio 1" };
        auto initialTracks = te::getAudioTracks(*edit);
        for (int i = 0; i < initialTracks.size() && i < 8; ++i)
            initialTracks[i]->setName(defaultNames[i]);

        if (initialTracks.size() > 0)
            initialTracks[0]->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::DrumSamplerTracktionPlugin::xmlTypeName, {}), 0, nullptr);
        if (initialTracks.size() > 1)
            initialTracks[1]->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::DrumSamplerTracktionPlugin::xmlTypeName, {}), 0, nullptr);
        if (initialTracks.size() > 2)
            initialTracks[2]->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::BreakSlicerTracktionPlugin::xmlTypeName, {}), 0, nullptr);
        if (initialTracks.size() > 3)
            initialTracks[3]->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::SubLock808TracktionPlugin::xmlTypeName, {}), 0, nullptr);
        if (initialTracks.size() > 4)
            initialTracks[4]->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::NeuroReeseTracktionPlugin::xmlTypeName, {}), 0, nullptr);
        if (initialTracks.size() > 5)
            initialTracks[5]->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::LiquidVerveTracktionPlugin::xmlTypeName, {}), 0, nullptr);
        if (initialTracks.size() > 6)
            initialTracks[6]->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::LiquidVerveTracktionPlugin::xmlTypeName, {}), 0, nullptr);
        // Insert per-track NeuroMod 4-Band Channel EQ + pre-wired Aux Sends (0..3 at -100 dB) onto every default track
        for (int i = 0; i < initialTracks.size() && i < 8; ++i)
        {
            auto* tr = initialTracks[i];
            int eqPos = tr->pluginList.size();
            auto existingPlugs = tr->pluginList.getPlugins();
            for (int p = 0; p < existingPlugs.size(); ++p)
            {
                if (dynamic_cast<te::VolumeAndPanPlugin*>(existingPlugs[p].get()) != nullptr)
                {
                    eqPos = p;
                    break;
                }
            }
            tr->pluginList.insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::ChannelStripEqTracktionPlugin::xmlTypeName, {}), eqPos, nullptr);

            // Pre-wire post-fader AuxSendPlugins (buses 0..3, silent -100 dB) before LevelMeterPlugin
            for (int b = 0; b < 4; ++b)
            {
                if (auto sendCreated = edit->getPluginCache().createNewPlugin(te::AuxSendPlugin::xmlTypeName, {}))
                {
                    if (auto* sp = dynamic_cast<te::AuxSendPlugin*>(sendCreated.get()))
                    {
                        sp->busNumber = b;
                        sp->setGainDb(-100.0f);
                    }
                    int sendPos = tr->pluginList.size();
                    auto plugsNow = tr->pluginList.getPlugins();
                    for (int p = 0; p < plugsNow.size(); ++p)
                    {
                        if (dynamic_cast<te::LevelMeterPlugin*>(plugsNow[p].get()) != nullptr)
                        {
                            sendPos = p;
                            break;
                        }
                    }
                    tr->pluginList.insertPlugin(sendCreated, sendPos, nullptr);
                }
            }
        }
        // Pre-create all 4 Aux Return bus tracks (Crush, Reverb, Delay, Glue) before allocating playback context
        for (int b = 0; b < 4; ++b)
            ensureAuxReturnBus(b);

        edit->getMasterPluginList().insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::LiveLooperTracktionPlugin::xmlTypeName, {}), 0, nullptr);
        edit->getMasterPluginList().insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::MackieBusTracktionPlugin::xmlTypeName, {}), edit->getMasterPluginList().size(), nullptr);
        edit->getMasterPluginList().insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::MasterAntiClickLimiterPlugin::xmlTypeName, {}), edit->getMasterPluginList().size(), nullptr);
        edit->getMasterPluginList().insertPlugin(edit->getPluginCache().createNewPlugin(NeuroModV3::Core::NeuroModTelemetryTapPlugin::xmlTypeName, {}), edit->getMasterPluginList().size(), nullptr);

        // Load previously scanned VST3 plugin cache if present
        knownPluginsCacheFile = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
            .getChildFile("DSGNRG_NeuroMod_v3").getChildFile("KnownPlugins.xml");
        knownPluginsCacheFile.getParentDirectory().createDirectory();
        if (knownPluginsCacheFile.existsAsFile())
        {
            if (auto xml = juce::parseXML(knownPluginsCacheFile))
                engine.getPluginManager().knownPluginList.recreateFromXml(*xml);
        }

        // Allocate Tracktion Engine audio playback context so transport play produces audio immediately
        edit->getTransport().ensureContextAllocated();
        edit->state.addListener(this);

        const auto distDir = juce::File::getSpecialLocation(juce::File::currentExecutableFile)
            .getParentDirectory().getChildFile("dist");

        auto getMimeType = [](const juce::String& path) -> juce::String {
            if (path.endsWithIgnoreCase(".html")) return "text/html";
            if (path.endsWithIgnoreCase(".js") || path.endsWithIgnoreCase(".mjs")) return "application/javascript";
            if (path.endsWithIgnoreCase(".css"))  return "text/css";
            if (path.endsWithIgnoreCase(".svg"))  return "image/svg+xml";
            if (path.endsWithIgnoreCase(".png"))  return "image/png";
            if (path.endsWithIgnoreCase(".json")) return "application/json";
            if (path.endsWithIgnoreCase(".wasm")) return "application/wasm";
            if (path.endsWithIgnoreCase(".woff2")) return "font/woff2";
            return "application/octet-stream";
        };

        auto options = juce::WebBrowserComponent::Options{}
            .withBackend(juce::WebBrowserComponent::Options::Backend::webview2)
            .withNativeIntegrationEnabled()
            .withResourceProvider([distDir, getMimeType](const juce::String& url) -> std::optional<juce::WebBrowserComponent::Resource>
            {
                auto relPath = url.fromFirstOccurrenceOf("/", false, false);
                if (relPath.isEmpty() || relPath == "/")
                    relPath = "index.html";
                if (relPath.contains("?"))
                    relPath = relPath.upToFirstOccurrenceOf("?", false, false);

                auto file = distDir.getChildFile(relPath);
                if (!file.existsAsFile())
                    file = distDir.getChildFile("index.html");

                juce::MemoryBlock mb;
                if (file.loadFileAsData(mb))
                {
                    std::vector<std::byte> bytes(mb.getSize());
                    std::memcpy(bytes.data(), mb.getData(), mb.getSize());
                    return juce::WebBrowserComponent::Resource{ std::move(bytes), getMimeType(file.getFileName()) };
                }
                return std::nullopt;
            })
            .withNativeFunction("getEngineInfo", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto* info = new juce::DynamicObject();
                info->setProperty("version", juce::String(ProjectInfo::versionString));
                info->setProperty("productName", juce::String(ProjectInfo::projectName));
                info->setProperty("backend", "Tracktion Engine");
                info->setProperty("trackCount", te::getAudioTracks(*edit).size());
                info->setProperty("bpm", edit->tempoSequence.getTempos()[0]->getBpm());
                info->setProperty("canUndo", edit->getUndoManager().canUndo());
                info->setProperty("canRedo", edit->getUndoManager().canRedo());
                completion(juce::var(info));
            })
            .withNativeFunction("getTracktionEditSnapshot", [this](const juce::Array<juce::var>&, auto completion)
            {
                completion(buildEditSnapshot());
            })
            .withNativeFunction("addTracktionAudioTrack", [this](const juce::Array<juce::var>&, auto completion)
            {
                const int curCount = te::getAudioTracks(*edit).size();
                edit->ensureNumberOfAudioTracks(curCount + 1);
                auto tracks = te::getAudioTracks(*edit);
                if (tracks.size() > curCount)
                    tracks[curCount]->setName("Track " + juce::String(curCount + 1));
                markDirty();
                completion(buildEditSnapshot());
            })
            .withNativeFunction("setTransport", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto& transport = edit->getTransport();
                transport.ensureContextAllocated();
                if (args.size() >= 1)
                {
                    const auto cmd = args[0].toString();
                    if (cmd == "play")  { startSmoothPlay(); }
                    if (cmd == "stop")  { stopSmoothly(); }
                    if (cmd == "bpm" && args.size() >= 2)
                        edit->tempoSequence.getTempos()[0]->setBpm(static_cast<double>(args[1]));
                    if (cmd == "loop" && args.size() >= 2)
                        transport.looping = static_cast<bool>(args[1]);
                }
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("setTransportState", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto& transport = edit->getTransport();
                transport.ensureContextAllocated();
                if (args.size() >= 2)
                {
                    const double bpmVal = static_cast<double>(args[1]);
                    if (bpmVal >= 40.0 && bpmVal <= 300.0)
                        edit->tempoSequence.getTempos()[0]->setBpm(bpmVal);
                }
                std::optional<double> seekBeats;
                if (args.size() >= 3)
                    seekBeats = std::max(0.0, static_cast<double>(args[2]));

                if (args.size() >= 1)
                {
                    const bool shouldPlay = static_cast<bool>(args[0]);
                    if (shouldPlay)
                    {
                        startSmoothPlay(seekBeats);
                    }
                    else
                    {
                        stopSmoothly(seekBeats);
                    }
                }
                else if (seekBeats.has_value())
                {
                    const double bpmVal = edit->tempoSequence.getTempos()[0]->getBpm();
                    transport.setPosition(te::TimePosition::fromSeconds(*seekBeats * (60.0 / bpmVal)));
                }
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("getAvailablePlugins", [this](const juce::Array<juce::var>&, auto completion)
            {
                juce::Array<juce::var> arr;
                juce::Array<juce::PluginDescription> typesCopy;
                {
                    const juce::ScopedLock kl(knownPluginsLock);
                    typesCopy = engine.getPluginManager().knownPluginList.getTypes();
                }
                for (const auto& desc : typesCopy)
                {
                    auto* obj = new juce::DynamicObject();
                    obj->setProperty("name", desc.name);
                    obj->setProperty("manufacturer", desc.manufacturerName);
                    obj->setProperty("category", desc.category);
                    obj->setProperty("format", desc.pluginFormatName);
                    obj->setProperty("identifier", desc.createIdentifierString());
                    obj->setProperty("fileOrIdentifier", desc.fileOrIdentifier);
                    obj->setProperty("isInstrument", desc.isInstrument);
                    arr.add(juce::var(obj));
                }
                completion(juce::var(arr));
            })
            .withNativeFunction("getLoadedPlugins", [this](const juce::Array<juce::var>&, auto completion)
            {
                juce::Array<juce::var> arr;
                auto tracks = getUserAudioTracks();
                for (int tIdx = 0; tIdx < tracks.size(); ++tIdx)
                {
                    auto plugins = tracks[tIdx]->pluginList.getPlugins();
                    for (int sIdx = 0; sIdx < plugins.size(); ++sIdx)
                    {
                        auto plug = plugins[sIdx];
                        if (plug == nullptr) continue;
                        if (auto* ext = dynamic_cast<te::ExternalPlugin*>(plug.get()))
                        {
                            auto* obj = new juce::DynamicObject();
                            obj->setProperty("trackIndex", tIdx);
                            obj->setProperty("slotIndex", sIdx);
                            obj->setProperty("id", ext->itemID.toString());
                            obj->setProperty("identifier", ext->desc.createIdentifierString());
                            obj->setProperty("name", ext->getName());
                            obj->setProperty("manufacturer", ext->desc.manufacturerName);
                            obj->setProperty("format", ext->desc.pluginFormatName);
                            obj->setProperty("isInstrument", ext->desc.isInstrument);
                            obj->setProperty("bypassed", !ext->isEnabled());
                            arr.add(juce::var(obj));
                        }
                    }
                }
                completion(juce::var(arr));
            })
            .withNativeFunction("getPluginScanPaths", [this](const juce::Array<juce::var>&, auto completion)
            {
                juce::Array<juce::var> arr;
                for (const auto& p : pluginScanPaths)
                    arr.add(p);
                completion(juce::var(arr));
            })
            .withNativeFunction("getScanPaths", [this](const juce::Array<juce::var>&, auto completion)
            {
                juce::Array<juce::var> arr;
                for (const auto& p : pluginScanPaths)
                    arr.add(p);
                completion(juce::var(arr));
            })
            .withNativeFunction("addCustomScanPath", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 1)
                {
                    const auto p = args[0].toString().trim();
                    if (p.isNotEmpty() && !pluginScanPaths.contains(p))
                        pluginScanPaths.add(p);
                }
                completion(juce::var(true));
            })
            .withNativeFunction("removeCustomScanPath", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 1)
                    pluginScanPaths.removeString(args[0].toString());
                completion(juce::var(true));
            })
            .withNativeFunction("browseScanFolder", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
                fileChooser = std::make_unique<juce::FileChooser>("Select VST3 Plugin Folder", juce::File("C:\\Program Files\\Common Files\\VST3"));
                fileChooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectDirectories,
                    [this, sharedCompletion](const juce::FileChooser& fc)
                    {
                        auto* res = new juce::DynamicObject();
                        const auto dir = fc.getResult();
                        if (dir.isDirectory())
                        {
                            const auto path = dir.getFullPathName();
                            if (!pluginScanPaths.contains(path))
                                pluginScanPaths.add(path);
                            res->setProperty("success", true);
                            res->setProperty("cancelled", false);
                            res->setProperty("path", path);
                        }
                        else
                        {
                            res->setProperty("success", false);
                            res->setProperty("cancelled", true);
                        }
                        juce::Array<juce::var> arr;
                        for (const auto& p : pluginScanPaths) arr.add(p);
                        res->setProperty("scanPaths", arr);
                        (*sharedCompletion)(juce::var(res));
                    });
            })
            .withNativeFunction("scanVstPlugins", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const bool forceRescan = args.size() >= 1 && static_cast<bool>(args[0]);
                startBackgroundPluginScan(forceRescan);
                auto* res = new juce::DynamicObject();
                res->setProperty("success", true);
                res->setProperty("scanning", true);
                res->setProperty("foundCount", engine.getPluginManager().knownPluginList.getNumTypes());
                completion(juce::var(res));
            })
            .withNativeFunction("cancelVstScan", [this](const juce::Array<juce::var>&, auto completion)
            {
                scanCancelled.store(true, std::memory_order_release);
                completion(juce::var(true));
            })
            .withNativeFunction("getBlacklistedPlugins", [this](const juce::Array<juce::var>&, auto completion)
            {
                juce::Array<juce::var> arr;
                for (const auto& b : engine.getPluginManager().knownPluginList.getBlacklistedFiles())
                    arr.add(b);
                completion(juce::var(arr));
            })
            .withNativeFunction("clearPluginBlacklist", [this](const juce::Array<juce::var>&, auto completion)
            {
                engine.getPluginManager().knownPluginList.clearBlacklistedFiles();
                completion(juce::var(true));
            })
            .withNativeFunction("closePluginWindow", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int tIdx = static_cast<int>(args[0]);
                    const int sIdx = static_cast<int>(args[1]);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (sIdx >= 0 && sIdx < plugins.size() && plugins[sIdx] != nullptr)
                        {
                            plugins[sIdx]->hideWindowForShutdown();
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setPluginAlwaysOnTop", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 3)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int tIdx = static_cast<int>(args[0]);
                    const int sIdx = static_cast<int>(args[1]);
                    const bool pinned = static_cast<bool>(args[2]);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (sIdx >= 0 && sIdx < plugins.size() && plugins[sIdx] != nullptr)
                        {
                            if (auto* ws = plugins[sIdx]->windowState.get())
                            {
                                if (auto* comp = ws->pluginWindow.get())
                                {
                                    comp->setAlwaysOnTop(pinned);
                                    if (pinned) comp->toFront(true);
                                }
                            }
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(true));
            })
            .withNativeFunction("getSupportedFormats", [this](const juce::Array<juce::var>&, auto completion)
            {
                juce::Array<juce::var> arr;
                for (auto* fmt : engine.getPluginManager().pluginFormatManager.getFormats())
                    arr.add(fmt->getName());
                if (arr.isEmpty()) arr.add("VST3");
                completion(juce::var(arr));
            })
            .withNativeFunction("getPluginScanProgress", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto* obj = new juce::DynamicObject();
                obj->setProperty("scanning", scanActive.load(std::memory_order_acquire));
                obj->setProperty("currentIndex", scanCurrentIdx.load(std::memory_order_acquire));
                obj->setProperty("totalFiles", scanTotalFiles.load(std::memory_order_acquire));
                obj->setProperty("foundCount", engine.getPluginManager().knownPluginList.getNumTypes());
                obj->setProperty("failedCount", scanFailedCount.load(std::memory_order_acquire));
                {
                    const juce::ScopedLock sl(scanMutex);
                    obj->setProperty("currentFile", scanCurrentFile);
                }
                obj->setProperty("cancelled", scanCancelled.load(std::memory_order_acquire));
                obj->setProperty("completed", !scanActive.load(std::memory_order_acquire));
                completion(juce::var(obj));
            })
            .withNativeFunction("addPluginScanPath", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 1)
                {
                    const auto p = args[0].toString();
                    if (p.isNotEmpty() && !pluginScanPaths.contains(p))
                        pluginScanPaths.add(p);
                }
                completion(juce::var(true));
            })
            .withNativeFunction("removePluginScanPath", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 1)
                    pluginScanPaths.removeString(args[0].toString());
                completion(juce::var(true));
            })
            .withNativeFunction("browseAndAddPluginScanPath", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
                fileChooser = std::make_unique<juce::FileChooser>("Select VST3 Plugin Folder", juce::File("C:\\Program Files\\Common Files\\VST3"));
                fileChooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectDirectories,
                    [this, sharedCompletion](const juce::FileChooser& fc)
                    {
                        auto* res = new juce::DynamicObject();
                        const auto dir = fc.getResult();
                        if (dir.isDirectory())
                        {
                            const auto path = dir.getFullPathName();
                            if (!pluginScanPaths.contains(path))
                                pluginScanPaths.add(path);
                            res->setProperty("success", true);
                            res->setProperty("cancelled", false);
                            res->setProperty("path", path);
                        }
                        else
                        {
                            res->setProperty("success", false);
                            res->setProperty("cancelled", true);
                        }
                        juce::Array<juce::var> arr;
                        for (const auto& p : pluginScanPaths) arr.add(p);
                        res->setProperty("scanPaths", arr);
                        (*sharedCompletion)(juce::var(res));
                    });
            })
            .withNativeFunction("cancelPluginScan", [this](const juce::Array<juce::var>&, auto completion)
            {
                scanCancelled.store(true, std::memory_order_release);
                completion(juce::var(true));
            })
            .withNativeFunction("scanPlugins", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const bool force = args.size() >= 1 ? static_cast<bool>(args[0]) : false;
                startBackgroundPluginScan(force);
                auto* res = new juce::DynamicObject();
                res->setProperty("scanning", true);
                {
                    const juce::ScopedLock kl(knownPluginsLock);
                    res->setProperty("foundCount", engine.getPluginManager().knownPluginList.getNumTypes());
                }
                completion(juce::var(res));
            })
            .withNativeFunction("browseAndLoadPlugin", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const int trackIdx = args.size() >= 1 ? static_cast<int>(args[0]) : 0;
                auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
                fileChooser = std::make_unique<juce::FileChooser>("Load VST3 Plugin", juce::File("C:\\Program Files\\Common Files\\VST3"), "*.vst3");
                fileChooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles | juce::FileBrowserComponent::canSelectDirectories,
                    [this, trackIdx, sharedCompletion](const juce::FileChooser& fc)
                    {
                        const auto f = fc.getResult();
                        auto* res = new juce::DynamicObject();
                        auto tracks = getUserAudioTracks();
                        if (f.exists() && trackIdx >= 0 && trackIdx < tracks.size())
                        {
                            auto& pm = engine.getPluginManager();
                            juce::OwnedArray<juce::PluginDescription> descs;
                            const bool isVst3File = f.hasFileExtension(".vst3");
                            const bool isLv2File  = f.hasFileExtension(".lv2");
                            for (auto* fmt : pm.pluginFormatManager.getFormats())
                            {
                                if (isVst3File && !fmt->getName().containsIgnoreCase("VST3")) continue;
                                if (isLv2File  && !fmt->getName().containsIgnoreCase("LV2")) continue;
                                fmt->findAllTypesForFile(descs, f.getFullPathName());
                            }
                            if (descs.size() > 0)
                            {
                                {
                                    const juce::ScopedLock kl(knownPluginsLock);
                                    pm.knownPluginList.addType(*descs[0]);
                                }
                                bool crashedInPreflight = false;
                                if (!safePreflightVst3(&pm.pluginFormatManager, descs[0], 44100.0, 512, &crashedInPreflight))
                                {
                                    const juce::String msg = descs[0]->name + (crashedInPreflight
                                        ? " crashed inside its VST3 processor (0xc0000005) during pre-flight and was blocked to prevent NeuroMod from closing."
                                        : " failed to initialize.");
                                    NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("ERROR", "VST3", msg);
                                    res->setProperty("success", false);
                                    res->setProperty("error", msg);
                                    res->setProperty("cancelled", false);
                                    (*sharedCompletion)(juce::var(res));
                                    return;
                                }
                                if (auto* rawPlug = safeCreateExternalPluginRaw(edit.get(), descs[0]))
                                {
                                    te::Plugin::Ptr plug(rawPlug);
                                    rawPlug->decReferenceCount();
                                    const int insertPos = findSafePluginInsertIndex(*tracks[trackIdx]);
                                    tracks[trackIdx]->pluginList.insertPlugin(plug, insertPos, nullptr);
                                    edit->getTransport().ensureContextAllocated();
                                    const auto plugId = plug->itemID;
                                    juce::Component::SafePointer<NeuroModV3MainComponent> safeThis(this);
                                    juce::Timer::callAfterDelay(350, [safeThis, plugId]() {
                                        if (safeThis == nullptr || safeThis->edit == nullptr) return;
                                        if (auto found = te::findPluginForID(*safeThis->edit, plugId))
                                            safeThis->showPluginOnTop(found.get());
                                    });
                                    res->setProperty("success", true);
                                    res->setProperty("name", descs[0]->name);
                                    res->setProperty("cancelled", false);
                                    markDirty();
                                    (*sharedCompletion)(juce::var(res));
                                    return;
                                }
                            }
                        }
                        res->setProperty("success", false);
                        res->setProperty("cancelled", !f.exists());
                        (*sharedCompletion)(juce::var(res));
                    });
            })
            .withNativeFunction("unloadPlugin", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = getUserAudioTracks();
                    const int tIdx = static_cast<int>(args[0]);
                    const int sIdx = static_cast<int>(args[1]);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (sIdx >= 0 && sIdx < plugins.size() && plugins[sIdx] != nullptr)
                        {
                            auto plug = plugins[sIdx];
                            // Guard protected internal Tracktion routing/metering plugins
                            if (dynamic_cast<te::VolumeAndPanPlugin*>(plug.get()) != nullptr
                                || dynamic_cast<te::LevelMeterPlugin*>(plug.get()) != nullptr
                                || dynamic_cast<te::AuxSendPlugin*>(plug.get()) != nullptr
                                || dynamic_cast<te::AuxReturnPlugin*>(plug.get()) != nullptr)
                            {
                                completion(juce::var(false));
                                return;
                            }
                            if (plug->windowState != nullptr)
                                plug->windowState->closeWindowExplicitly();
                            plug->deleteFromParent();
                            markDirty();
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setPluginBypass", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 3)
                {
                    auto tracks = getUserAudioTracks();
                    const int tIdx = static_cast<int>(args[0]);
                    const int sIdx = static_cast<int>(args[1]);
                    const bool bypassed = static_cast<bool>(args[2]);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (sIdx >= 0 && sIdx < plugins.size() && plugins[sIdx] != nullptr)
                        {
                            plugins[sIdx]->setEnabled(!bypassed);
                            markDirty();
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setLoopRegion", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto& transport = edit->getTransport();
                if (args.size() >= 3)
                {
                    const bool enabled = static_cast<bool>(args[0]);
                    const double startBeat = static_cast<double>(args[1]);
                    const double endBeat = static_cast<double>(args[2]);
                    const double bpmVal = edit->tempoSequence.getTempos()[0]->getBpm();
                    const double secPerBeat = 60.0 / bpmVal;
                    const auto loopStartPos = te::TimePosition::fromSeconds(std::max(0.0, startBeat * secPerBeat));
                    const auto loopEndPos = te::TimePosition::fromSeconds(std::max(0.25, endBeat * secPerBeat));
                    transport.setLoopRange({ loopStartPos, loopEndPos });
                    transport.looping = enabled;
                    const bool seekToLoopStart = args.size() >= 4 && static_cast<bool>(args[3]);
                    bool snapped = false;
                    if (enabled && transport.isPlaying())
                    {
                        const auto curPos = transport.getPosition();
                        if (seekToLoopStart || curPos < loopStartPos || curPos >= loopEndPos)
                        {
                            transport.setPosition(loopStartPos);
                            snapped = true;
                        }
                    }
                    NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
                        "INFO", "Loop",
                        "setLoopRegion enabled=" + juce::String(enabled ? 1 : 0)
                            + " [" + juce::String(startBeat, 2) + ".." + juce::String(endBeat, 2) + "]"
                            + (snapped ? " (snapped playhead to loop start)" : ""));
                    markDirty();
                }
                completion(juce::var(true));
            })
            .withNativeFunction("loadPlugin", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                if (args.size() >= 3)
                {
                    const int trackIdx = static_cast<int>(args[0]);
                    const juce::String identifier = args[2].toString();
                    auto tracks = getUserAudioTracks();
                    if (trackIdx >= 0 && trackIdx < tracks.size())
                    {
                        juce::Array<juce::PluginDescription> typesCopy;
                        {
                            const juce::ScopedLock kl(knownPluginsLock);
                            typesCopy = engine.getPluginManager().knownPluginList.getTypes();
                        }
                        for (const auto& desc : typesCopy)
                        {
                            if (desc.createIdentifierString() == identifier || desc.fileOrIdentifier == identifier)
                            {
                                const int64_t t0 = juce::Time::currentTimeMillis();
                                NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
                                    "INFO", "VST3",
                                    "loadPlugin start: '" + desc.name + "' (" + desc.pluginFormatName
                                        + ") in=" + juce::String(desc.numInputChannels)
                                        + " out=" + juce::String(desc.numOutputChannels)
                                        + " track=" + juce::String(trackIdx)
                                        + " path=" + desc.fileOrIdentifier);
                                bool crashedInPreflight = false;
                                if (!safePreflightVst3(&engine.getPluginManager().pluginFormatManager, &desc, 44100.0, 512, &crashedInPreflight))
                                {
                                    const juce::String msg = desc.name + (crashedInPreflight
                                        ? " crashed inside its VST3 processor (0xc0000005) during pre-flight and was blocked to prevent NeuroMod from closing."
                                        : " failed to initialize.");
                                    NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("ERROR", "VST3", msg);
                                    res->setProperty("success", false);
                                    res->setProperty("error", msg);
                                    completion(juce::var(res));
                                    return;
                                }
                                NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
                                    "INFO", "VST3",
                                    "preflight PASSED for '" + desc.name + "' in "
                                        + juce::String(juce::Time::currentTimeMillis() - t0) + " ms");
                                if (auto* rawPlug = safeCreateExternalPluginRaw(edit.get(), &desc))
                                {
                                    te::Plugin::Ptr plug(rawPlug);
                                    rawPlug->decReferenceCount();
                                    const bool autoOpen = args.size() < 5 || static_cast<bool>(args[4]);
                                    const int insertPos = findSafePluginInsertIndex(*tracks[trackIdx]);
                                    tracks[trackIdx]->pluginList.insertPlugin(plug, insertPos, nullptr);
                                    edit->getTransport().ensureContextAllocated();
                                    if (autoOpen)
                                    {
                                        // Defer editor creation 350ms so Tracktion finishes graph rebuild, prepareToPlay & bus negotiation
                                        const auto plugId = plug->itemID;
                                        juce::Component::SafePointer<NeuroModV3MainComponent> safeThis(this);
                                        juce::Timer::callAfterDelay(350, [safeThis, plugId]() {
                                            if (safeThis == nullptr || safeThis->edit == nullptr) return;
                                            if (auto found = te::findPluginForID(*safeThis->edit, plugId))
                                                safeThis->showPluginOnTop(found.get());
                                        });
                                    }
                                    markDirty();
                                    res->setProperty("success", true);
                                    res->setProperty("name", desc.name);
                                    res->setProperty("trackIndex", trackIdx);
                                    res->setProperty("slotIndex", insertPos);
                                    completion(juce::var(res));
                                    return;
                                }
                            }
                        }
                    }
                }
                res->setProperty("success", false);
                completion(juce::var(res));
            })
            .withNativeFunction("openPluginWindow", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int tIdx = static_cast<int>(args[0]);
                    const int sIdx = static_cast<int>(args[1]);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (sIdx >= 0 && sIdx < plugins.size() && plugins[sIdx] != nullptr)
                        {
                            showPluginOnTop(plugins[sIdx]);
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setTrackVolume", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    const int idx = static_cast<int>(args[0]);
                    const float gain = static_cast<float>(static_cast<double>(args[1]));
                    auto tracks = getUserAudioTracks();
                    if (idx >= 0 && idx < tracks.size())
                    {
                        if (auto* vol = tracks[idx]->getVolumePlugin())
                        {
                            const float db = juce::Decibels::gainToDecibels(std::max(0.0001f, gain));
                            vol->setVolumeDb(db);
                            NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
                                "INFO", "UI->DSP",
                                "Track " + juce::String(idx) + " (" + tracks[idx]->getName() + ") volumeDb=" + juce::String(db, 1));
                        }
                    }
                }
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("setTracktionTrackMute", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int idx = static_cast<int>(args[0]);
                    if (idx >= 0 && idx < tracks.size())
                        tracks[idx]->setMute(static_cast<bool>(args[1]));
                }
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("setTrackMute", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int idx = static_cast<int>(args[0]);
                    if (idx >= 0 && idx < tracks.size())
                        tracks[idx]->setMute(static_cast<bool>(args[1]));
                }
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("setTrackPan", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int idx = static_cast<int>(args[0]);
                    if (idx >= 0 && idx < tracks.size())
                    {
                        if (auto* vol = tracks[idx]->getVolumePlugin())
                            vol->setPan(juce::jlimit(-1.0f, 1.0f, static_cast<float>(static_cast<double>(args[1]))));
                    }
                }
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("setTrackPreFader", [this](const juce::Array<juce::var>& args, auto completion)
            {
                // Tracktion AuxSendPlugin supports pre/post via position relative to VolumeAndPanPlugin
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int idx = static_cast<int>(args[0]);
                    const bool pre = static_cast<bool>(args[1]);
                    if (idx >= 0 && idx < tracks.size())
                    {
                        for (auto* p : tracks[idx]->pluginList.getPlugins())
                        {
                            if (auto* sp = dynamic_cast<te::AuxSendPlugin*>(p))
                            {
                                const int targetPos = pre ? 0 : tracks[idx]->pluginList.size();
                                tracks[idx]->pluginList.insertPlugin(sp, targetPos, nullptr);
                            }
                        }
                        markDirty();
                    }
                }
                completion(juce::var(true));
            })
            .withNativeFunction("setAuxReturnState", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    const int busNum = juce::jlimit(0, 3, static_cast<int>(args[0]));
                    const float vol = juce::jlimit(0.0f, 1.5f, static_cast<float>(static_cast<double>(args[1])));
                    const bool muted = args.size() >= 3 ? static_cast<bool>(args[2]) : false;
                    ensureAuxReturnBus(busNum);
                    for (auto* tr : te::getAudioTracks(*edit))
                    {
                        for (auto* p : tr->pluginList.getPlugins())
                        {
                            if (auto* ret = dynamic_cast<te::AuxReturnPlugin*>(p); ret != nullptr && ret->busNumber == busNum)
                            {
                                if (auto* vp = tr->getVolumePlugin())
                                    vp->setVolumeDb(juce::Decibels::gainToDecibels(std::max(0.0001f, vol)));
                                tr->setMute(muted);
                                markDirty();
                                completion(juce::var(true));
                                return;
                            }
                        }
                    }
                }
                completion(juce::var(true));
            })
            .withNativeFunction("setMasterMonitorMono", [this](const juce::Array<juce::var>& args, auto completion)
            {
                // Store mono monitor state (safe no-op if master volume plugin doesn't expose mono directly)
                masterMonitorMono = args.size() >= 1 ? static_cast<bool>(args[0]) : false;
                completion(juce::var(masterMonitorMono));
            })
            .withNativeFunction("swapPluginSlots", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 3)
                {
                    const int tIdx = static_cast<int>(args[0]);
                    const int fromSlot = static_cast<int>(args[1]);
                    const int toSlot = static_cast<int>(args[2]);
                    auto tracks = te::getAudioTracks(*edit);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (fromSlot >= 0 && fromSlot < plugins.size() && toSlot >= 0 && toSlot < plugins.size())
                        {
                            if (auto p = plugins[fromSlot])
                                tracks[tIdx]->pluginList.insertPlugin(p, toSlot, nullptr);
                            markDirty();
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setAudioClipReversed", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const juce::String clipId = args.size() >= 1 ? args[0].toString() : "";
                const bool rev = args.size() >= 2 ? static_cast<bool>(args[1]) : false;
                for (auto* tr : te::getAudioTracks(*edit))
                    for (auto* c : tr->getClips())
                        if (auto* wc = dynamic_cast<te::WaveAudioClip*>(c); wc != nullptr && wc->itemID.toString() == clipId)
                        {
                            wc->setIsReversed(rev);
                            markDirty();
                            completion(juce::var(true));
                            return;
                        }
                completion(juce::var(false));
            })
            .withNativeFunction("setAudioClipWarp", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const juce::String clipId = args.size() >= 1 ? args[0].toString() : "";
                const bool warp = args.size() >= 2 ? static_cast<bool>(args[1]) : false;
                const double rate = args.size() >= 3 ? std::clamp(static_cast<double>(args[2]), 0.25, 4.0) : 1.0;
                const float pitch = args.size() >= 4 ? static_cast<float>(std::clamp(static_cast<double>(args[3]), -24.0, 24.0)) : 0.0f;
                for (auto* tr : te::getAudioTracks(*edit))
                    for (auto* c : tr->getClips())
                        if (auto* wc = dynamic_cast<te::WaveAudioClip*>(c); wc != nullptr && wc->itemID.toString() == clipId)
                        {
                            wc->setAutoTempo(warp);
                            wc->setSpeedRatio(rate);
                            wc->setPitchChange(pitch);
                            markDirty();
                            completion(juce::var(true));
                            return;
                        }
                completion(juce::var(false));
            })
            .withNativeFunction("freezeTrackToAudioClip", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                const int tIdx = args.size() >= 1 ? static_cast<int>(args[0]) : 0;
                auto tracks = te::getAudioTracks(*edit);
                if (tIdx >= 0 && tIdx < tracks.size())
                {
                    [[maybe_unused]] auto fr = tracks[tIdx]->setFrozen(true, te::AudioTrack::individualFreeze);
                    res->setProperty("success", true);
                    res->setProperty("clipId", "frozen_" + juce::String(tIdx));
                    markDirty();
                }
                else res->setProperty("success", false);
                completion(juce::var(res));
            })
            .withNativeFunction("unfreezeTrackAudioClip", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                const int tIdx = args.size() >= 1 ? static_cast<int>(args[0]) : 0;
                auto tracks = te::getAudioTracks(*edit);
                if (tIdx >= 0 && tIdx < tracks.size())
                {
                    [[maybe_unused]] auto fr = tracks[tIdx]->setFrozen(false, te::AudioTrack::individualFreeze);
                    res->setProperty("success", true);
                    markDirty();
                }
                else res->setProperty("success", false);
                completion(juce::var(res));
            })
            .withNativeFunction("setTempoMap", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 1 && args[0].isArray())
                {
                    if (auto* arr = args[0].getArray(); arr != nullptr && arr->size() > 0)
                    {
                        for (int i = 0; i < arr->size(); ++i)
                        {
                            if (auto* o = (*arr)[i].getDynamicObject())
                            {
                                const double beat = std::max(0.0, static_cast<double>(o->getProperty("beat")));
                                const double bpmVal = std::clamp(static_cast<double>(o->getProperty("bpm")), 40.0, 300.0);
                                if (i == 0) edit->tempoSequence.getTempos()[0]->setBpm(bpmVal);
                                else if (auto ts = edit->tempoSequence.insertTempo(edit->tempoSequence.toTime(te::BeatPosition::fromBeats(beat))))
                                    ts->setBpm(bpmVal);
                            }
                        }
                        markDirty();
                    }
                }
                completion(juce::var(true));
            })
            .withNativeFunction("getHostedPluginParameters", [this](const juce::Array<juce::var>& args, auto completion)
            {
                juce::Array<juce::var> out;
                const int targetTrack = args.size() >= 1 ? static_cast<int>(args[0]) : -1;
                auto tracks = te::getAudioTracks(*edit);
                for (int t = 0; t < tracks.size(); ++t)
                {
                    if (targetTrack >= 0 && t != targetTrack) continue;
                    auto plugins = tracks[t]->pluginList.getPlugins();
                    for (int s = 0; s < plugins.size(); ++s)
                    {
                        for (auto* ap : plugins[s]->getAutomatableParameters())
                        {
                            auto* po = new juce::DynamicObject();
                            po->setProperty("trackIndex", t);
                            po->setProperty("slotIndex", s);
                            po->setProperty("pluginName", plugins[s]->getName());
                            po->setProperty("paramId", ap->paramID);
                            po->setProperty("name", ap->getParameterName());
                            po->setProperty("currentValue", ap->getCurrentValue());
                            out.add(juce::var(po));
                        }
                    }
                }
                completion(juce::var(out));
            })
            .withNativeFunction("importAudioBase64", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                res->setProperty("success", false);
                if (args.size() >= 3)
                {
                    const juce::String fileName = args[0].toString();
                    const juce::String b64 = args[1].toString();
                    const int audioTrackIdx = std::max(0, static_cast<int>(args[2]));
                    juce::MemoryOutputStream mos;
                    if (juce::Base64::convertFromBase64(mos, b64))
                    {
                        const juce::File outFile = workspace.getAudioDir().getNonexistentChildFile(
                            juce::File::createLegalFileName(juce::File(fileName).getFileNameWithoutExtension()),
                            juce::File(fileName).getFileExtension().isEmpty() ? ".wav" : juce::File(fileName).getFileExtension());
                        if (outFile.replaceWithData(mos.getData(), mos.getDataSize()))
                        {
                            const int teIdx = 7 + audioTrackIdx;
                            if (te::getAudioTracks(*edit).size() <= teIdx)
                                edit->ensureNumberOfAudioTracks(teIdx + 1);
                            auto* destTrack = te::getAudioTracks(*edit)[teIdx];
                            te::AudioFile af(engine, outFile);
                            const auto len = te::TimeDuration::fromSeconds(std::max(0.25, af.getLength()));
                            if (auto clip = destTrack->insertWaveClip(outFile.getFileNameWithoutExtension(), outFile, { { te::TimePosition::fromSeconds(0.0), len }, {} }, false))
                            {
                                res->setProperty("success", true);
                                res->setProperty("clipId", clip->itemID.toString());
                                markDirty();
                            }
                        }
                    }
                }
                completion(juce::var(res));
            })
            .withNativeFunction("setMetronomeEnabled", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const bool en = args.size() >= 1 ? static_cast<bool>(args[0]) : false;
                edit->clickTrackEnabled = en;
                markDirty();
                completion(juce::var(en));
            })
            .withNativeFunction("setRecordArmed", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const bool armed = args.size() >= 1 ? static_cast<bool>(args[0]) : false;
                const int audioTrackIdx = args.size() >= 2 ? static_cast<int>(args[1]) : 0;
                juce::String devName, err;
                const bool ok = armAudioTrackForRecording(audioTrackIdx, armed, devName, err);
                auto* res = new juce::DynamicObject();
                res->setProperty("armed", armed && ok);
                res->setProperty("success", ok);
                res->setProperty("device", devName);
                if (err.isNotEmpty()) res->setProperty("error", err);
                markDirty();
                completion(juce::var(res));
            })
            .withNativeFunction("setLoopRecordMode", [](const juce::Array<juce::var>& args, auto completion)
            {
                const juce::String mode = args.size() >= 1 ? args[0].toString() : "takes";
                NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().setLoopRecordMode(mode);
                NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("INFO", "Recording", "Loop record mode -> " + mode);
                completion(juce::var(true));
            })
            .withNativeFunction("setRecordSource", [](const juce::Array<juce::var>& args, auto completion)
            {
                const juce::String src = args.size() >= 1 ? args[0].toString() : "auto";
                NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().setRecordSourceMode(src);
                NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("INFO", "Recording", "Record source -> " + src);
                completion(juce::var(true));
            })
            .withNativeFunction("startRecording", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const int audioTrackIdx = args.size() >= 1 ? static_cast<int>(args[0]) : 0;
                auto& modHost = NeuroModV3::Core::NeuroModV3ModulationHost::getInstance();
                const juce::String srcMode = modHost.getRecordSourceMode();
                juce::String devName, err;
                const bool tryHw = (srcMode != "resample");
                const bool hwArmed = tryHw ? armAudioTrackForRecording(audioTrackIdx, true, devName, err) : false;
                ++transportOpGen;
                if (auto* ml = findMasterLimiter())
                    ml->beginFadeIn();

                bool ok = false;
                if (hwArmed && srcMode != "resample")
                {
                    edit->getTransport().record(false);
                    ok = true;
                    NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
                        "INFO", "Recording", "Hardware audio recording started on Audio Track " + juce::String(audioTrackIdx + 1) + " via " + devName);
                }
                else if (srcMode != "hardware")
                {
                    // Internal Master Bus Resampling: records live MIDI/Synth playback straight to Audio Track WAV!
                    sessionRecordedClipIds.clear();
                    const double startBeat = edit->tempoSequence.toBeats(edit->getTransport().getPosition()).inBeats();
                    prevRecBeat = startBeat;
                    const auto recFile = workspace.getAudioDir().getChildFile(
                        "Resample_T" + juce::String(audioTrackIdx + 1) + "_Take1_" + juce::String(juce::Time::currentTimeMillis()) + ".wav");
                    ok = modHost.beginResampleCapture(recFile, audioTrackIdx, startBeat, 1);
                    if (ok)
                    {
                        devName = "Internal Master Resample";
                        startSmoothPlay();
                        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
                            "INFO", "Recording",
                            "Internal Master Resample started (mode=" + modHost.getLoopRecordMode() + ") -> " + recFile.getFileName()
                                + " (Audio Track " + juce::String(audioTrackIdx + 1) + " @ beat " + juce::String(startBeat, 2) + ")");
                    }
                    else
                    {
                        err = "Failed to open resample WAV file: " + recFile.getFullPathName();
                        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("ERROR", "Recording", err);
                    }
                }
                else
                {
                    NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("ERROR", "Recording", err);
                }
                markDirty();
                auto* res = new juce::DynamicObject();
                res->setProperty("success", ok);
                res->setProperty("device", devName);
                if (!ok && err.isNotEmpty()) res->setProperty("error", err);
                completion(juce::var(res));
            })
            .withNativeFunction("stopRecording", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto cap = NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().stopResampleCapture();
                stopSmoothly();
                const juce::String insertedClipId = cap.valid ? finalizeRecordedClipToTrack(cap) : juce::String();
                if (webView != nullptr)
                {
                    auto* doneObj = new juce::DynamicObject();
                    doneObj->setProperty("active", false);
                    webView->emitEventIfBrowserIsVisible("liveRecordingState", juce::var(doneObj));
                }
                wasResampleCapturing = false;
                markDirty();
                auto* res = new juce::DynamicObject();
                res->setProperty("success", true);
                res->setProperty("clipId", insertedClipId);
                res->setProperty("resampled", cap.valid);
                completion(juce::var(res));
            })
            .withNativeFunction("setPluginParameter", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    const juce::String paramId = args[0].toString();
                    const float val = static_cast<float>(static_cast<double>(args[1]));
                    for (auto* tr : te::getAudioTracks(*edit))
                        for (auto* p : tr->pluginList.getPlugins())
                            if (auto ap = p->getAutomatableParameterByID(paramId))
                            {
                                ap->setParameter(val, juce::sendNotificationSync);
                                completion(juce::var(true));
                                return;
                            }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("syncAutomationToNative", [this](const juce::Array<juce::var>&, auto completion)
            {
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("toggleMaximizeWindow", [this](const juce::Array<juce::var>&, auto completion)
            {
                if (auto* top = getTopLevelComponent())
                    if (auto* dw = dynamic_cast<juce::DocumentWindow*>(top))
                        dw->setFullScreen(!dw->isFullScreen());
                completion(juce::var(true));
            })
            .withNativeFunction("isWindowMaximized", [this](const juce::Array<juce::var>&, auto completion)
            {
                bool maxed = false;
                if (auto* top = getTopLevelComponent())
                    if (auto* dw = dynamic_cast<juce::DocumentWindow*>(top))
                        maxed = dw->isFullScreen();
                completion(juce::var(maxed));
            })
            .withNativeFunction("setTracktionTrackSolo", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int idx = static_cast<int>(args[0]);
                    if (idx >= 0 && idx < tracks.size())
                        tracks[idx]->setSolo(static_cast<bool>(args[1]));
                }
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("setTracktionTrackPan", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int idx = static_cast<int>(args[0]);
                    if (idx >= 0 && idx < tracks.size())
                    {
                        if (auto* vol = tracks[idx]->getVolumePlugin())
                            vol->setPan(juce::jlimit(-1.0f, 1.0f, static_cast<float>(static_cast<double>(args[1]))));
                    }
                }
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("setMasterVolume", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 1)
                {
                    const float gain = static_cast<float>(static_cast<double>(args[0]));
                    if (auto vol = edit->getMasterVolumePlugin())
                        vol->setVolumeDb(juce::Decibels::gainToDecibels(std::max(0.0001f, gain)));
                }
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("syncArrangeGridToNative", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 1)
                {
                    if (auto* arr = args[0].getArray())
                    {
                        auto tracks = te::getAudioTracks(*edit);
                        auto channelToTeTrack = [](int ch, int fallbackIdx) -> int {
                            switch (ch)
                            {
                                case 10: return 0; // Kick
                                case 11: return 1; // Snare
                                case 12: return 2; // Breaks
                                case 1:  return 3; // SubLock 808
                                case 2:  return 4; // NeuroReese
                                case 3:  return 5; // Liquid Pads
                                case 4:  return 6; // Tech Leads
                                default: return std::clamp(fallbackIdx, 0, 6);
                            }
                        };
                        for (int i = 0; i < arr->size(); ++i)
                        {
                            auto* tObj = (*arr)[i].getDynamicObject();
                            if (!tObj) continue;
                            auto* notesArr = tObj->getProperty("notes").getArray();
                            if (!notesArr) continue;

                            const int ch = tObj->hasProperty("channel") ? static_cast<int>(tObj->getProperty("channel")) : 0;
                            const int targetIdx = channelToTeTrack(ch, i);
                            if (targetIdx < 0 || targetIdx >= tracks.size()) continue;
                            auto* track = tracks[targetIdx];
                            for (int c = track->getClips().size() - 1; c >= 0; --c)
                            {
                                if (auto* mc = dynamic_cast<te::MidiClip*>(track->getClips()[c]))
                                    mc->removeFromParent();
                            }

                            if (notesArr->size() > 0)
                            {
                                double maxEndBeat = 32.0;
                                for (const auto& nVar : *notesArr)
                                {
                                    if (auto* nObj = nVar.getDynamicObject())
                                    {
                                        const double sb = nObj->hasProperty("startStep")
                                            ? (static_cast<double>(nObj->getProperty("startStep")) / 4.0)
                                            : (nObj->hasProperty("startBeat")
                                                ? static_cast<double>(nObj->getProperty("startBeat"))
                                                : static_cast<double>(nObj->getProperty("start")));
                                        const double lb = nObj->hasProperty("lengthSteps")
                                            ? std::max(0.0625, static_cast<double>(nObj->getProperty("lengthSteps")) / 4.0)
                                            : (nObj->hasProperty("lengthBeats")
                                                ? std::max(0.0625, static_cast<double>(nObj->getProperty("lengthBeats")))
                                                : std::max(0.0625, static_cast<double>(nObj->getProperty("duration"))));
                                        maxEndBeat = std::max(maxEndBeat, sb + lb + 4.0);
                                    }
                                }
                                const auto clipEndTime = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(maxEndBeat));
                                auto clip = track->insertMIDIClip({ te::TimePosition::fromSeconds(0.0), clipEndTime }, nullptr);
                                if (clip != nullptr)
                                {
                                    auto& seq = clip->getSequence();
                                    int addedNotes = 0;
                                    for (const auto& nVar : *notesArr)
                                    {
                                        if (auto* nObj = nVar.getDynamicObject())
                                        {
                                            const int pitch = nObj->hasProperty("pitch")
                                                ? static_cast<int>(nObj->getProperty("pitch"))
                                                : (nObj->hasProperty("note") ? static_cast<int>(nObj->getProperty("note")) : -1);
                                            if (pitch < 0 || pitch > 127)
                                                continue;
                                            const double vel = nObj->hasProperty("velocity")
                                                ? static_cast<double>(nObj->getProperty("velocity"))
                                                : 100.0;
                                            const double startBeat = nObj->hasProperty("startStep")
                                                ? (static_cast<double>(nObj->getProperty("startStep")) / 4.0)
                                                : (nObj->hasProperty("startBeat")
                                                    ? static_cast<double>(nObj->getProperty("startBeat"))
                                                    : static_cast<double>(nObj->getProperty("start")));
                                            const double lenBeats = nObj->hasProperty("lengthSteps")
                                                ? std::max(0.0625, static_cast<double>(nObj->getProperty("lengthSteps")) / 4.0)
                                                : (nObj->hasProperty("lengthBeats")
                                                    ? std::max(0.0625, static_cast<double>(nObj->getProperty("lengthBeats")))
                                                    : std::max(0.0625, static_cast<double>(nObj->getProperty("duration"))));
                                            seq.addNote(
                                                pitch,
                                                te::BeatPosition::fromBeats(std::max(0.0, startBeat)),
                                                te::BeatDuration::fromBeats(lenBeats),
                                                std::clamp(static_cast<int>(vel <= 1.0 ? vel * 127.0 : vel), 1, 127),
                                                0,
                                                nullptr);
                                            ++addedNotes;
                                        }
                                    }
                                    NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
                                        "INFO", "MIDI-Sync",
                                        "Track[" + juce::String(targetIdx) + "] ch=" + juce::String(ch)
                                            + " synced " + juce::String(addedNotes) + " notes (len=" + juce::String(maxEndBeat, 1) + " beats)");
                                }
                            }
                        }
                    }
                }
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("freezeTrack", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    const int idx = static_cast<int>(args[0]);
                    const bool frozen = static_cast<bool>(args[1]);
                    auto tracks = te::getAudioTracks(*edit);
                    if (idx >= 0 && idx < tracks.size())
                    {
                        [[maybe_unused]] auto r = tracks[idx]->setFrozen(frozen, te::AudioTrack::individualFreeze);
                        markDirty();
                        completion(juce::var(true));
                        return;
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("addTracktionFx", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    const int idx = static_cast<int>(args[0]);
                    const juce::String fxType = args[1].toString();
                    auto tracks = te::getAudioTracks(*edit);
                    if (idx >= 0 && idx < tracks.size())
                    {
                        auto plugin = edit->getPluginCache().createNewPlugin(fxType, {});
                        if (plugin != nullptr)
                        {
                            tracks[idx]->pluginList.insertPlugin(plugin, tracks[idx]->pluginList.size(), nullptr);
                            markDirty();
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("toggleTracktionPluginBypass", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int tIdx = static_cast<int>(args[0]);
                    const int pIdx = static_cast<int>(args[1]);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (pIdx >= 0 && pIdx < plugins.size())
                        {
                            plugins[pIdx]->setEnabled(!plugins[pIdx]->isEnabled());
                            markDirty();
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("removeTracktionPlugin", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int tIdx = static_cast<int>(args[0]);
                    const int pIdx = static_cast<int>(args[1]);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (pIdx >= 0 && pIdx < plugins.size())
                        {
                            plugins[pIdx]->deleteFromParent();
                            markDirty();
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("openTracktionPluginWindow", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = getUserAudioTracks();
                    const int tIdx = static_cast<int>(args[0]);
                    const int pIdx = static_cast<int>(args[1]);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (pIdx >= 0 && pIdx < plugins.size() && plugins[pIdx] != nullptr)
                        {
                            showPluginOnTop(plugins[pIdx]);
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("browseAndLoadTracktionVst3", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const int trackIdx = args.size() >= 1 ? static_cast<int>(args[0]) : 0;
                auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
                fileChooser = std::make_unique<juce::FileChooser>("Load 3rd-Party VST3 Plugin into Tracktion Engine", juce::File("C:\\Program Files\\Common Files\\VST3"), "*.vst3");
                fileChooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles | juce::FileBrowserComponent::canSelectDirectories,
                    [this, trackIdx, sharedCompletion](const juce::FileChooser& fc)
                    {
                        const auto f = fc.getResult();
                        auto* res = new juce::DynamicObject();
                        auto tracks = getUserAudioTracks();
                        if (f.exists() && trackIdx >= 0 && trackIdx < tracks.size())
                        {
                            auto& pm = engine.getPluginManager();
                            juce::OwnedArray<juce::PluginDescription> descs;
                            const bool isVst3File = f.hasFileExtension(".vst3");
                            const bool isLv2File  = f.hasFileExtension(".lv2");
                            for (auto* fmt : pm.pluginFormatManager.getFormats())
                            {
                                if (isVst3File && !fmt->getName().containsIgnoreCase("VST3")) continue;
                                if (isLv2File  && !fmt->getName().containsIgnoreCase("LV2")) continue;
                                fmt->findAllTypesForFile(descs, f.getFullPathName());
                            }

                            if (descs.size() > 0)
                            {
                                {
                                    const juce::ScopedLock kl(knownPluginsLock);
                                    pm.knownPluginList.addType(*descs[0]);
                                }
                                bool crashedInPreflight = false;
                                if (!safePreflightVst3(&pm.pluginFormatManager, descs[0], 44100.0, 512, &crashedInPreflight))
                                {
                                    const juce::String msg = descs[0]->name + (crashedInPreflight
                                        ? " crashed inside its VST3 processor (0xc0000005) during pre-flight and was blocked to prevent NeuroMod from closing."
                                        : " failed to initialize.");
                                    NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("ERROR", "VST3", msg);
                                    res->setProperty("success", false);
                                    res->setProperty("error", msg);
                                    res->setProperty("cancelled", false);
                                    (*sharedCompletion)(juce::var(res));
                                    return;
                                }
                                if (auto* rawPlug = safeCreateExternalPluginRaw(edit.get(), descs[0]))
                                {
                                    te::Plugin::Ptr plug(rawPlug);
                                    rawPlug->decReferenceCount();
                                    const int insertPos = findSafePluginInsertIndex(*tracks[trackIdx]);
                                    tracks[trackIdx]->pluginList.insertPlugin(plug, insertPos, nullptr);
                                    edit->getTransport().ensureContextAllocated();
                                    const auto plugId = plug->itemID;
                                    juce::Component::SafePointer<NeuroModV3MainComponent> safeThis(this);
                                    juce::Timer::callAfterDelay(350, [safeThis, plugId]() {
                                        if (safeThis == nullptr || safeThis->edit == nullptr) return;
                                        if (auto found = te::findPluginForID(*safeThis->edit, plugId))
                                            safeThis->showPluginOnTop(found.get());
                                    });
                                    res->setProperty("success", true);
                                    res->setProperty("name", descs[0]->name);
                                    markDirty();
                                    (*sharedCompletion)(juce::var(res));
                                    return;
                                }
                            }
                        }
                        res->setProperty("success", false);
                        (*sharedCompletion)(juce::var(res));
                    });
            })
            .withNativeFunction("openTracktionAudioSettings", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto& dm = engine.getDeviceManager().deviceManager;
                auto selector = std::make_unique<juce::AudioDeviceSelectorComponent>(dm, 0, 2, 0, 2, true, true, true, false);
                selector->setSize(520, 420);
                juce::DialogWindow::LaunchOptions opts;
                opts.content.setOwned(selector.release());
                opts.dialogTitle = "NeuroMod v3 — Audio & MIDI Hardware Settings";
                opts.dialogBackgroundColour = juce::Colour(0xff101320);
                opts.escapeKeyTriggersCloseButton = true;
                opts.useNativeTitleBar = true;
                opts.resizable = false;
                opts.launchAsync();
                completion(juce::var(true));
            })
            .withNativeFunction("tracktionRecord", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const bool startRec = args.size() >= 1 ? static_cast<bool>(args[0]) : true;
                const int audioTrackIdx = args.size() >= 2 ? static_cast<int>(args[1]) : 0;
                if (startRec)
                {
                    juce::String devName, err;
                    const bool armedOk = armAudioTrackForRecording(audioTrackIdx, true, devName, err);
                    ++transportOpGen;
                    if (auto* ml = findMasterLimiter())
                        ml->beginFadeIn();
                    if (armedOk)
                        edit->getTransport().record(false);
                    else
                        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("ERROR", "Recording", err);
                    markDirty();
                    completion(juce::var(armedOk));
                    return;
                }
                stopSmoothly();
                markDirty();
                completion(juce::var(true));
            })
            .withNativeFunction("renderTracktionMasterWav", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto outFile = juce::File::getSpecialLocation(juce::File::userDocumentsDirectory)
                    .getChildFile("NeuroMod_v3_Master.wav");
                auto& transport = edit->getTransport();
                auto range = transport.looping.get()
                    ? transport.getLoopRange()
                    : te::TimeRange(te::TimePosition::fromSeconds(0.0),
                                    te::TimePosition::fromSeconds(std::max(16.0, edit->getLength().inSeconds())));
                const bool ok = te::Renderer::renderToFile("Rendering NeuroMod v3 Master", outFile, *edit, range, {}, true, true);
                auto* res = new juce::DynamicObject();
                res->setProperty("success", ok);
                res->setProperty("path", outFile.getFullPathName());
                completion(juce::var(res));
            })
            .withNativeFunction("renderTracktionStems", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto stemsDir = juce::File::getSpecialLocation(juce::File::userDocumentsDirectory)
                    .getChildFile("NeuroMod_v3_Stems");
                stemsDir.createDirectory();
                auto& transport = edit->getTransport();
                auto range = transport.looping.get()
                    ? transport.getLoopRange()
                    : te::TimeRange(te::TimePosition::fromSeconds(0.0),
                                    te::TimePosition::fromSeconds(std::max(16.0, edit->getLength().inSeconds())));

                int exported = 0;
                auto tracks = te::getAudioTracks(*edit);
                for (int i = 0; i < tracks.size(); ++i)
                {
                    auto* t = tracks[i];
                    if (t == nullptr || t->isMuted(false)) continue;
                    juce::BigInteger mask;
                    mask.setBit(t->getIndexInEditTrackList());
                    auto stemFile = stemsDir.getChildFile(
                        juce::String(i + 1) + "_" + juce::File::createLegalFileName(t->getName()) + ".wav");
                    if (te::Renderer::renderToFile("Rendering Stem: " + t->getName(), stemFile, *edit, range, mask, true, true))
                        ++exported;
                }
                auto* res = new juce::DynamicObject();
                res->setProperty("success", exported > 0);
                res->setProperty("count", exported);
                res->setProperty("dir", stemsDir.getFullPathName());
                completion(juce::var(res));
            })
            .withNativeFunction("setTrackChannelEq", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    const int idx = static_cast<int>(args[0]);
                    auto tracks = te::getAudioTracks(*edit);
                    if (idx >= 0 && idx < tracks.size())
                    {
                        if (auto* eqObj = args[1].getDynamicObject())
                        {
                            NeuroModV3::Plugins::ChannelStripEqTracktionPlugin* eqPlug = nullptr;
                            for (auto* plug : tracks[idx]->pluginList.getPlugins())
                            {
                                if (auto* found = dynamic_cast<NeuroModV3::Plugins::ChannelStripEqTracktionPlugin*>(plug))
                                {
                                    eqPlug = found;
                                    break;
                                }
                            }
                            if (eqPlug == nullptr)
                            {
                                if (auto created = edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::ChannelStripEqTracktionPlugin::xmlTypeName, {}))
                                {
                                    tracks[idx]->pluginList.insertPlugin(created, tracks[idx]->pluginList.size(), nullptr);
                                    eqPlug = dynamic_cast<NeuroModV3::Plugins::ChannelStripEqTracktionPlugin*>(created.get());
                                }
                            }
                            if (eqPlug != nullptr)
                            {
                                auto& eq = eqPlug->getEq();
                                eq.setEnabled(static_cast<bool>(eqObj->getProperty("enabled")));
                                eq.setPhaseInvert(static_cast<bool>(eqObj->getProperty("phaseInvert")));
                                eq.setHpf(static_cast<bool>(eqObj->getProperty("hpfEnabled")),
                                          static_cast<float>(static_cast<double>(eqObj->getProperty("hpfFreq"))));
                                eq.setLowShelf(static_cast<float>(static_cast<double>(eqObj->getProperty("lowFreq"))),
                                               static_cast<float>(static_cast<double>(eqObj->getProperty("lowGainDb"))));
                                eq.setMidBell(static_cast<float>(static_cast<double>(eqObj->getProperty("midFreq"))),
                                              static_cast<float>(static_cast<double>(eqObj->getProperty("midGainDb"))),
                                              static_cast<float>(static_cast<double>(eqObj->getProperty("midQ"))));
                                eq.setHighShelf(static_cast<float>(static_cast<double>(eqObj->getProperty("highFreq"))),
                                                static_cast<float>(static_cast<double>(eqObj->getProperty("highGainDb"))));
                                completion(juce::var(true));
                                return;
                            }
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setTrackAuxSend", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 3)
                {
                    const int tIdx = static_cast<int>(args[0]);
                    const int busNum = juce::jlimit(0, 3, static_cast<int>(args[1]));
                    const float gain = juce::jlimit(0.0f, 1.5f, static_cast<float>(static_cast<double>(args[2])));
                    auto tracks = getUserAudioTracks();
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        bool graphChanged = false;
                        te::AuxSendPlugin* sendPlug = nullptr;
                        for (auto* p : tracks[tIdx]->pluginList.getPlugins())
                        {
                            if (auto* sp = dynamic_cast<te::AuxSendPlugin*>(p))
                            {
                                if (sp->busNumber == busNum) { sendPlug = sp; break; }
                            }
                        }
                        if (sendPlug == nullptr && gain > 0.001f)
                        {
                            if (auto created = edit->getPluginCache().createNewPlugin(te::AuxSendPlugin::xmlTypeName, {}))
                            {
                                sendPlug = dynamic_cast<te::AuxSendPlugin*>(created.get());
                                if (sendPlug != nullptr)
                                    sendPlug->busNumber = busNum;
                                // Insert post-fader (right before LevelMeterPlugin if present)
                                auto plugins = tracks[tIdx]->pluginList.getPlugins();
                                int insertPos = plugins.size();
                                for (int i = 0; i < plugins.size(); ++i)
                                {
                                    if (dynamic_cast<te::LevelMeterPlugin*>(plugins[i].get()) != nullptr)
                                    {
                                        insertPos = i;
                                        break;
                                    }
                                }
                                tracks[tIdx]->pluginList.insertPlugin(created, insertPos, nullptr);
                                graphChanged = true;
                            }
                        }
                        if (sendPlug != nullptr)
                        {
                            // Ensure a matching Aux Return bus track with real Tracktion FX exists for busNum (0..3)
                            if (ensureAuxReturnBus(busNum))
                                graphChanged = true;
                            const float gainDb = (gain <= 0.001f)
                                ? -100.0f
                                : juce::Decibels::gainToDecibels(gain);
                            sendPlug->setGainDb(gainDb);
                            if (graphChanged)
                            {
                                const bool wasPlaying = edit->getTransport().isPlaying();
                                const auto pos = edit->getTransport().getPosition();
                                edit->getTransport().freePlaybackContext();
                                edit->getTransport().ensureContextAllocated();
                                if (wasPlaying)
                                {
                                    edit->getTransport().setPosition(pos);
                                    edit->getTransport().play(false);
                                }
                            }
                            markDirty();
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setTrackRemote", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 3)
                {
                    const int tIdx = static_cast<int>(args[0]);
                    const int rIdx = static_cast<int>(args[1]);
                    const float val01 = juce::jlimit(0.0f, 1.0f, static_cast<float>(static_cast<double>(args[2])));
                    auto tracks = te::getAudioTracks(*edit);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        bool applied = false;
                        for (auto* p : tracks[tIdx]->pluginList.getPlugins())
                        {
                            if (auto* reese = dynamic_cast<NeuroModV3::Plugins::NeuroReeseTracktionPlugin*>(p))
                            {
                                const char* pid = (rIdx == 0) ? "cutoff" : (rIdx == 1) ? "drive" : "detune";
                                if (auto ap = reese->getAutomatableParameterByID(pid))
                                {
                                    const float mapped = (rIdx == 0) ? (80.0f + val01 * 12000.0f) : val01;
                                    ap->setParameter(mapped, juce::sendNotificationSync);
                                    applied = true;
                                }
                            }
                            else if (auto* sub = dynamic_cast<NeuroModV3::Plugins::SubLock808TracktionPlugin*>(p))
                            {
                                const char* pid = (rIdx == 0) ? "decay" : (rIdx == 1) ? "drive" : "glide";
                                if (auto ap = sub->getAutomatableParameterByID(pid))
                                {
                                    const float mapped = (rIdx == 0) ? (0.1f + val01 * 2.5f) : (rIdx == 2 ? val01 * 0.2f : val01);
                                    ap->setParameter(mapped, juce::sendNotificationSync);
                                    applied = true;
                                }
                            }
                        }
                        if (!applied)
                        {
                            // Fallback macro for Drums / Pads / Audio tracks: R1=High Shelf, R2=Mid Bite, R3=Aux Reverb
                            for (auto* p : tracks[tIdx]->pluginList.getPlugins())
                            {
                                if (auto* eqPlug = dynamic_cast<NeuroModV3::Plugins::ChannelStripEqTracktionPlugin*>(p))
                                {
                                    if (rIdx == 0) eqPlug->getEq().setHighShelf(5000.0f, (val01 - 0.5f) * 16.0f);
                                    else if (rIdx == 1) eqPlug->getEq().setMidBell(1200.0f, (val01 - 0.5f) * 14.0f, 1.2f);
                                    else eqPlug->getEq().setLowShelf(100.0f, (val01 - 0.5f) * 12.0f);
                                    applied = true;
                                    break;
                                }
                            }
                        }
                        completion(juce::var(applied));
                        return;
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("updateAudioTrackParams", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2 && args[1].isObject())
                {
                    const int audioIdx = std::max(0, static_cast<int>(args[0]));
                    const int teIdx = 7 + audioIdx;
                    ensureUserAudioTrackCount(teIdx + 1);
                    auto tracks = getUserAudioTracks();
                    auto* tr = tracks[teIdx];
                    auto* o = args[1].getDynamicObject();
                    if (auto* vp = tr->getVolumePlugin())
                    {
                        if (o->hasProperty("volume"))
                            vp->setVolumeDb(juce::Decibels::gainToDecibels(std::max(0.0001f, static_cast<float>(static_cast<double>(o->getProperty("volume"))))));
                        if (o->hasProperty("pan"))
                            vp->setPan(juce::jlimit(-1.0f, 1.0f, static_cast<float>(static_cast<double>(o->getProperty("pan")))));
                    }
                    if (o->hasProperty("muted")) tr->setMute(static_cast<bool>(o->getProperty("muted")));
                    if (o->hasProperty("solo"))  tr->setSolo(static_cast<bool>(o->getProperty("solo")));
                    if (o->hasProperty("phaseInvert"))
                    {
                        for (auto* p : tr->pluginList.getPlugins())
                            if (auto* eqPlug = dynamic_cast<NeuroModV3::Plugins::ChannelStripEqTracktionPlugin*>(p))
                                eqPlug->getEq().setPhaseInvert(static_cast<bool>(o->getProperty("phaseInvert")));
                    }
                    markDirty();
                    completion(juce::var(true));
                    return;
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setAudioTrackParams", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 5)
                {
                    const int audioIdx = std::max(0, static_cast<int>(args[0]));
                    const bool muted = static_cast<bool>(args[1]);
                    const bool solo = static_cast<bool>(args[2]);
                    const float volume = static_cast<float>(static_cast<double>(args[3]));
                    const float pan = juce::jlimit(-1.0f, 1.0f, static_cast<float>(static_cast<double>(args[4])));
                    const bool phaseInvert = args.size() >= 6 ? static_cast<bool>(args[5]) : false;

                    const int teIdx = 7 + audioIdx;
                    ensureUserAudioTrackCount(teIdx + 1);
                    auto tracks = getUserAudioTracks();
                    auto* tr = tracks[teIdx];
                    if (auto* vp = tr->getVolumePlugin())
                    {
                        vp->setVolumeDb(juce::Decibels::gainToDecibels(std::max(0.0001f, volume)));
                        vp->setPan(pan);
                    }
                    tr->setMute(muted);
                    tr->setSolo(solo);

                    NeuroModV3::Plugins::ChannelStripEqTracktionPlugin* eqPlug = nullptr;
                    for (auto* p : tr->pluginList.getPlugins())
                        if (auto* eq = dynamic_cast<NeuroModV3::Plugins::ChannelStripEqTracktionPlugin*>(p))
                            eqPlug = eq;
                    if (eqPlug == nullptr)
                    {
                        if (auto created = edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::ChannelStripEqTracktionPlugin::xmlTypeName, {}))
                        {
                            tr->pluginList.insertPlugin(created, 0, nullptr);
                            eqPlug = dynamic_cast<NeuroModV3::Plugins::ChannelStripEqTracktionPlugin*>(created.get());
                        }
                    }
                    if (eqPlug != nullptr)
                        eqPlug->getEq().setPhaseInvert(phaseInvert);

                    markDirty();
                    completion(juce::var(true));
                    return;
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setAudioTrackMono", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    const int audioIdx = std::max(0, static_cast<int>(args[0]));
                    const bool isMono = static_cast<bool>(args[1]);
                    const int teIdx = 7 + audioIdx;
                    ensureUserAudioTrackCount(teIdx + 1);
                    auto tracks = getUserAudioTracks();
                    auto* tr = tracks[teIdx];

                    NeuroModV3::Plugins::ChannelStripEqTracktionPlugin* eqPlug = nullptr;
                    for (auto* p : tr->pluginList.getPlugins())
                        if (auto* eq = dynamic_cast<NeuroModV3::Plugins::ChannelStripEqTracktionPlugin*>(p))
                            eqPlug = eq;
                    if (eqPlug == nullptr)
                    {
                        if (auto created = edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::ChannelStripEqTracktionPlugin::xmlTypeName, {}))
                        {
                            tr->pluginList.insertPlugin(created, 0, nullptr);
                            eqPlug = dynamic_cast<NeuroModV3::Plugins::ChannelStripEqTracktionPlugin*>(created.get());
                        }
                    }
                    if (eqPlug != nullptr)
                        eqPlug->getEq().setMono(isMono);

                    markDirty();
                    completion(juce::var(true));
                    return;
                }
                completion(juce::var(false));
            })
            .withNativeFunction("removeAudioTrack", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 1)
                {
                    const int audioIdx = std::max(0, static_cast<int>(args[0]));
                    const int teIdx = 7 + audioIdx;
                    auto tracks = getUserAudioTracks();
                    if (teIdx < tracks.size())
                    {
                        auto* tr = tracks[teIdx];
                        for (int i = tr->getClips().size() - 1; i >= 0; --i)
                            if (auto* clip = tr->getClips()[i])
                                clip->removeFromParent();
                        tr->setMute(true);
                        if (teIdx == tracks.size() - 1)
                            edit->deleteTrack(tr);
                        markDirty();
                        completion(juce::var(true));
                        return;
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setTracktionAutomationPoint", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 5)
                {
                    const int tIdx = static_cast<int>(args[0]);
                    const int pIdx = static_cast<int>(args[1]);
                    const juce::String paramId = args[2].toString();
                    const double beat = std::max(0.0, static_cast<double>(args[3]));
                    const float val = static_cast<float>(static_cast<double>(args[4]));
                    auto tracks = te::getAudioTracks(*edit);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (pIdx >= 0 && pIdx < plugins.size() && plugins[pIdx] != nullptr)
                        {
                            if (auto param = plugins[pIdx]->getAutomatableParameterByID(paramId))
                            {
                                const double bpmVal = edit->tempoSequence.getTempos()[0]->getBpm();
                                param->getCurve().addPoint(
                                    te::TimePosition::fromSeconds(beat * (60.0 / bpmVal)),
                                    val,
                                    0.0f,
                                    &edit->getUndoManager());
                                markDirty();
                                completion(juce::var(true));
                                return;
                            }
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("addTracktionTempoChange", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    const double beat = std::max(0.0, static_cast<double>(args[0]));
                    const double bpmVal = std::clamp(static_cast<double>(args[1]), 40.0, 300.0);
                    if (auto ts = edit->tempoSequence.insertTempo(edit->tempoSequence.toTime(te::BeatPosition::fromBeats(beat))))
                    {
                        ts->setBpm(bpmVal);
                        markDirty();
                        completion(juce::var(true));
                        return;
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setTracktionClipWarp", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 5)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int tIdx = static_cast<int>(args[0]);
                    const juce::String clipId = args[1].toString();
                    const bool autoTempo = static_cast<bool>(args[2]);
                    const double speedRatio = static_cast<double>(args[3]);
                    const float pitchSemi = static_cast<float>(static_cast<double>(args[4]));
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        for (auto* c : tracks[tIdx]->getClips())
                        {
                            if (auto* wc = dynamic_cast<te::WaveAudioClip*>(c))
                            {
                                if (wc->itemID.toString() == clipId)
                                {
                                    wc->setTimeStretchMode(te::TimeStretcher::defaultMode);
                                    wc->setAutoTempo(autoTempo);
                                    wc->setSpeedRatio(juce::jlimit(0.25, 4.0, speedRatio));
                                    wc->setPitchChange(juce::jlimit(-24.0f, 24.0f, pitchSemi));
                                    markDirty();
                                    completion(juce::var(true));
                                    return;
                                }
                            }
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("browseAndImportTracktionAudio", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const int trackIdx = args.size() >= 1 ? static_cast<int>(args[0]) : 7;
                auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
                fileChooser = std::make_unique<juce::FileChooser>("Import Audio Clip into Tracktion Engine", juce::File{}, "*.wav;*.mp3;*.flac;*.aiff;*.ogg");
                fileChooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
                    [this, trackIdx, sharedCompletion](const juce::FileChooser& fc)
                    {
                        const auto f = fc.getResult();
                        auto* res = new juce::DynamicObject();
                        auto tracks = te::getAudioTracks(*edit);
                        if (f.existsAsFile() && trackIdx >= 0 && trackIdx < tracks.size())
                        {
                            te::AudioFile audioFile(engine, f);
                            const auto len = te::TimeDuration::fromSeconds(std::max(0.25, audioFile.getLength()));
                            auto clip = tracks[trackIdx]->insertWaveClip(f.getFileNameWithoutExtension(), f, { { te::TimePosition::fromSeconds(0.0), len }, {} }, false);
                            res->setProperty("success", clip != nullptr);
                            if (clip != nullptr)
                                res->setProperty("clipId", clip->itemID.toString());
                            markDirty();
                        }
                        else
                        {
                            res->setProperty("success", false);
                        }
                        (*sharedCompletion)(juce::var(res));
                    });
            })
            .withNativeFunction("tracktionUndo", [this](const juce::Array<juce::var>&, auto completion)
            {
                const bool ok = edit->getUndoManager().undo();
                markDirty();
                completion(juce::var(ok));
            })
            .withNativeFunction("tracktionRedo", [this](const juce::Array<juce::var>&, auto completion)
            {
                const bool ok = edit->getUndoManager().redo();
                markDirty();
                completion(juce::var(ok));
            })
            // ===== P6–P12 Full Parity RPCs & MAGDA-Style Undoable Symbolic Command DSL =====
            .withNativeFunction("getModMatrixState", [](const juce::Array<juce::var>&, auto completion)
            {
                completion(NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().getModMatrixStateJson());
            })
            .withNativeFunction("setModSlot", [](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 4)
                {
                    const int idx = static_cast<int>(args[0]);
                    DSGNRG::DSP::ModSlot s;
                    s.source = static_cast<DSGNRG::DSP::ModSource>(static_cast<int>(args[1]));
                    s.destination = static_cast<DSGNRG::DSP::ModDestination>(static_cast<int>(args[2]));
                    s.amount = static_cast<float>(static_cast<double>(args[3]));
                    s.enabled = (args.size() >= 5) ? (static_cast<bool>(args[4]) ? 1 : 0) : 1;
                    if (idx >= 0 && idx < static_cast<int>(DSGNRG::DSP::ModulationMatrix::kMaxSlots))
                        NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().getModMatrix().setSlot(static_cast<size_t>(idx), s);
                }
                completion(juce::var(true));
            })
            .withNativeFunction("clearModSlot", [](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 1)
                {
                    const int idx = static_cast<int>(args[0]);
                    if (idx >= 0 && idx < static_cast<int>(DSGNRG::DSP::ModulationMatrix::kMaxSlots))
                        NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().getModMatrix().setSlot(static_cast<size_t>(idx), DSGNRG::DSP::ModSlot{});
                }
                completion(juce::var(true));
            })
            .withNativeFunction("resetModMatrix", [](const juce::Array<juce::var>&, auto completion)
            {
                NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().getModMatrix().clearAllSlots();
                completion(juce::var(true));
            })
            .withNativeFunction("getChaosState", [](const juce::Array<juce::var>&, auto completion)
            {
                completion(NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().getChaosStateJson());
            })
            .withNativeFunction("setChaosParams", [](const juce::Array<juce::var>& args, auto completion)
            {
                auto& bank = NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().getChaosBank();
                float rate = bank.getRateHz();
                float amount = bank.getChaosAmount();
                bool frozen = bank.isFrozen();
                if (args.size() >= 1 && args[0].isObject())
                {
                    auto* o = args[0].getDynamicObject();
                    if (o->hasProperty("rateHz")) rate = static_cast<float>(static_cast<double>(o->getProperty("rateHz")));
                    if (o->hasProperty("chaosAmount")) amount = static_cast<float>(static_cast<double>(o->getProperty("chaosAmount")));
                    if (o->hasProperty("frozen")) frozen = static_cast<bool>(o->getProperty("frozen"));
                    bank.setParameters(rate, amount, frozen);
                    if (o->hasProperty("seed"))
                        bank.reset(static_cast<uint64_t>(static_cast<juce::int64>(o->getProperty("seed"))));
                }
                else if (args.size() >= 2)
                {
                    rate = static_cast<float>(static_cast<double>(args[0]));
                    amount = static_cast<float>(static_cast<double>(args[1]));
                    if (args.size() >= 3) frozen = static_cast<bool>(args[2]);
                    bank.setParameters(rate, amount, frozen);
                }
                completion(NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().getChaosStateJson());
            })
            .withNativeFunction("getBreakSlices", [this](const juce::Array<juce::var>&, auto completion)
            {
                juce::Array<juce::var> arr;
                if (auto* bs = dynamic_cast<NeuroModV3::Plugins::BreakSlicerTracktionPlugin*>(
                        NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "breaks")))
                {
                    for (const auto& s : bs->getSlicer().getSlices())
                    {
                        auto* o = new juce::DynamicObject();
                        o->setProperty("index", s.index);
                        o->setProperty("midiNote", s.midiNote);
                        o->setProperty("startSample", static_cast<juce::int64>(s.startSample));
                        o->setProperty("endSample", static_cast<juce::int64>(s.endSample));
                        o->setProperty("lengthSamples", static_cast<juce::int64>(s.lengthSamples));
                        o->setProperty("peakEnergy", s.peakEnergy);
                        o->setProperty("isReverse", s.isReverse);
                        o->setProperty("pitchEnvAmount", s.pitchEnvAmount);
                        o->setProperty("pitchEnvDecaySec", s.pitchEnvDecaySec);
                        o->setProperty("gain", s.gain);
                        o->setProperty("pan", s.pan);
                        o->setProperty("startOffsetSamples", static_cast<juce::int64>(s.startOffsetSamples));
                        o->setProperty("ampDecaySec", s.ampDecaySec);
                        o->setProperty("tuneSemitones", s.tuneSemitones);
                        arr.add(juce::var(o));
                    }
                }
                completion(juce::var(arr));
            })
            .withNativeFunction("getBreakSlicerInfo", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto* o = new juce::DynamicObject();
                if (auto* bs = dynamic_cast<NeuroModV3::Plugins::BreakSlicerTracktionPlugin*>(
                        NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "breaks")))
                {
                    o->setProperty("analyzed", bs->getSlicer().isAnalyzed());
                    o->setProperty("totalSamples", static_cast<juce::int64>(bs->getSlicer().getTotalSamples()));
                    o->setProperty("sampleName", bs->getLoadedSampleName());
                    o->setProperty("vintageMode", static_cast<int>(bs->getSlicer().getVintageSamplerMode()));
                }
                completion(juce::var(o));
            })
            .withNativeFunction("loadBreakSampleFile", [this](const juce::Array<juce::var>& args, auto completion)
            {
                bool ok = false;
                if (args.size() >= 1)
                {
                    const juce::File f(args[0].toString());
                    if (f.existsAsFile())
                    {
                        if (auto reader = std::unique_ptr<juce::AudioFormatReader>(
                                engine.getAudioFileFormatManager().readFormatManager.createReaderFor(f)))
                        {
                            const int nSamples = static_cast<int>(std::min<juce::int64>(reader->lengthInSamples, static_cast<juce::int64>(reader->sampleRate * 30.0)));
                            juce::AudioBuffer<float> buf(static_cast<int>(std::min<unsigned int>(2, reader->numChannels)), nSamples);
                            reader->read(&buf, 0, nSamples, 0, true, true);
                            if (auto* bs = dynamic_cast<NeuroModV3::Plugins::BreakSlicerTracktionPlugin*>(
                                    NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "breaks")))
                            {
                                ok = bs->loadBreakFromBuffer(buf, reader->sampleRate, f.getFileName());
                            }
                        }
                    }
                }
                completion(juce::var(ok));
            })
            .withNativeFunction("browseAndLoadBreakSample", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
                fileChooser = std::make_unique<juce::FileChooser>(
                    "Load Breakbeat Sample (WAV / FLAC / MP3)",
                    juce::File::getSpecialLocation(juce::File::userMusicDirectory),
                    "*.wav;*.flac;*.mp3;*.aif;*.aiff");
                fileChooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
                    [this, sharedCompletion](const juce::FileChooser& fc)
                    {
                        bool ok = false;
                        const auto f = fc.getResult();
                        if (f.existsAsFile())
                        {
                            if (auto reader = std::unique_ptr<juce::AudioFormatReader>(
                                    engine.getAudioFileFormatManager().readFormatManager.createReaderFor(f)))
                            {
                                const int nSamples = static_cast<int>(std::min<juce::int64>(reader->lengthInSamples, static_cast<juce::int64>(reader->sampleRate * 30.0)));
                                juce::AudioBuffer<float> buf(static_cast<int>(std::min<unsigned int>(2, reader->numChannels)), nSamples);
                                reader->read(&buf, 0, nSamples, 0, true, true);
                                if (auto* bs = dynamic_cast<NeuroModV3::Plugins::BreakSlicerTracktionPlugin*>(
                                        NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "breaks")))
                                {
                                    ok = bs->loadBreakFromBuffer(buf, reader->sampleRate, f.getFileName());
                                }
                            }
                        }
                        (*sharedCompletion)(juce::var(ok));
                    });
            })
            .withNativeFunction("setBreakSliceParams", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (auto* bs = dynamic_cast<NeuroModV3::Plugins::BreakSlicerTracktionPlugin*>(
                        NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "breaks")))
                {
                    if (args.size() >= 6)
                    {
                        const int idx = static_cast<int>(args[0]);
                        bs->getSlicer().setSliceReverse(idx, static_cast<bool>(args[1]));
                        bs->getSlicer().setSlicePitchEnv(idx, static_cast<float>(static_cast<double>(args[2])), static_cast<float>(static_cast<double>(args[3])));
                        bs->getSlicer().setSliceGainPan(idx, static_cast<float>(static_cast<double>(args[4])), static_cast<float>(static_cast<double>(args[5])));
                    }
                }
                completion(juce::var(true));
            })
            .withNativeFunction("setBreakSliceMicroEdit", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (auto* bs = dynamic_cast<NeuroModV3::Plugins::BreakSlicerTracktionPlugin*>(
                        NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "breaks")))
                {
                    if (args.size() >= 4)
                    {
                        bs->getSlicer().setSliceMicroEdit(
                            static_cast<int>(args[0]),
                            static_cast<int64_t>(static_cast<juce::int64>(args[1])),
                            static_cast<float>(static_cast<double>(args[2])),
                            static_cast<float>(static_cast<double>(args[3])));
                    }
                }
                completion(juce::var(true));
            })
            .withNativeFunction("setBreakCamouflageParams", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (auto* bs = dynamic_cast<NeuroModV3::Plugins::BreakSlicerTracktionPlugin*>(
                        NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "breaks")))
                {
                    if (args.size() >= 2)
                        bs->setCamouflageParams(static_cast<float>(static_cast<double>(args[0])), static_cast<float>(static_cast<double>(args[1])));
                }
                completion(juce::var(true));
            })
            .withNativeFunction("setVintageSamplerMode", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (auto* bs = dynamic_cast<NeuroModV3::Plugins::BreakSlicerTracktionPlugin*>(
                        NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "breaks")))
                {
                    const int mode = args.size() >= 1 ? static_cast<int>(args[0]) : 0;
                    const float rate = args.size() >= 2 ? static_cast<float>(static_cast<double>(args[1])) : 22050.0f;
                    const float cutoff = args.size() >= 3 ? static_cast<float>(static_cast<double>(args[2])) : 9800.0f;
                    const float res = args.size() >= 4 ? static_cast<float>(static_cast<double>(args[3])) : 0.35f;
                    bs->setVintageParams(mode, rate, cutoff, res);
                }
                completion(juce::var(true));
            })
            .withNativeFunction("getPluginParameters", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto* out = new juce::DynamicObject();
                const char* aliases[] = { "sub", "reese", "verve", "drums", "breaks", "mackie" };
                for (const char* alias : aliases)
                {
                    if (auto* p = NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, alias))
                    {
                        for (auto* ap : p->getAutomatableParameters())
                        {
                            if (ap != nullptr)
                                out->setProperty(juce::String(alias) + "_" + ap->paramID, ap->getCurrentValue());
                        }
                    }
                }
                completion(juce::var(out));
            })
            .withNativeFunction("setPluginParametersBatch", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 1 && args[0].isObject())
                {
                    edit->getUndoManager().beginNewTransaction("Set Synth Parameters");
                    auto* o = args[0].getDynamicObject();
                    for (const auto& kv : o->getProperties())
                    {
                        const juce::String key = kv.name.toString();
                        const float val = static_cast<float>(static_cast<double>(kv.value));
                        const juce::String prefix = key.upToFirstOccurrenceOf("_", false, false);
                        const juce::String paramId = key.fromFirstOccurrenceOf("_", false, false);
                        if (auto* plug = NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, prefix))
                            NeuroModV3::Core::NeuroModV3CommandDsl::setPluginParamByName(*plug, paramId, val, false);
                    }
                }
                completion(juce::var(true));
            })
            .withNativeFunction("setHostedPluginParameter", [this](const juce::Array<juce::var>& args, auto completion)
            {
                bool ok = false;
                if (args.size() >= 3)
                {
                    const int trackIdx = static_cast<int>(args[0]);
                    const int slotIdx = static_cast<int>(args[1]);
                    const int paramIdx = static_cast<int>(args[2]);
                    const float val = args.size() >= 4 ? static_cast<float>(static_cast<double>(args[3])) : 0.0f;
                    auto tracks = getUserAudioTracks();
                    if (trackIdx >= 0 && trackIdx < tracks.size())
                    {
                        auto plugs = tracks[trackIdx]->pluginList.getPlugins();
                        if (slotIdx >= 0 && slotIdx < plugs.size() && plugs[slotIdx] != nullptr)
                        {
                            auto params = plugs[slotIdx]->getAutomatableParameters();
                            if (paramIdx >= 0 && paramIdx < params.size() && params[paramIdx] != nullptr)
                            {
                                params[paramIdx]->setNormalisedParameter(std::clamp(val, 0.0f, 1.0f), juce::sendNotification);
                                ok = true;
                            }
                        }
                    }
                }
                completion(juce::var(ok));
            })
            .withNativeFunction("triggerNativeNoteOn", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const int ch = args.size() >= 1 ? static_cast<int>(args[0]) : 1;
                const int note = args.size() >= 2 ? static_cast<int>(args[1]) : 60;
                const float vel = args.size() >= 3 ? static_cast<float>(static_cast<double>(args[2])) : 0.85f;
                const float vel01 = (vel > 1.0f) ? (vel / 127.0f) : vel;
                if (ch == 1)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::SubLock808TracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "sub")))
                        p->pushAuditionNote(true, note, vel01);
                }
                else if (ch == 2)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::NeuroReeseTracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "reese")))
                        p->pushAuditionNote(true, note, vel01);
                }
                else if (ch == 3 || ch == 4)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::LiquidVerveTracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "verve")))
                        p->pushAuditionNote(true, note, vel01);
                }
                else if (ch == 10 || ch == 11)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::DrumSamplerTracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "drums")))
                        p->pushAuditionNote(true, note, vel01);
                }
                else if (ch == 12)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::BreakSlicerTracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "breaks")))
                        p->pushAuditionNote(true, note, vel01);
                }
                completion(juce::var(true));
            })
            .withNativeFunction("triggerNativeNoteOff", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const int ch = args.size() >= 1 ? static_cast<int>(args[0]) : 1;
                const int note = args.size() >= 2 ? static_cast<int>(args[1]) : 60;
                if (ch == 1)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::SubLock808TracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "sub")))
                        p->pushAuditionNote(false, note, 0.0f);
                }
                else if (ch == 2)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::NeuroReeseTracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "reese")))
                        p->pushAuditionNote(false, note, 0.0f);
                }
                else if (ch == 3 || ch == 4)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::LiquidVerveTracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "verve")))
                        p->pushAuditionNote(false, note, 0.0f);
                }
                completion(juce::var(true));
            })
            .withNativeFunction("triggerNativeNote", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const int ch = args.size() >= 1 ? static_cast<int>(args[0]) : 1;
                const int note = args.size() >= 2 ? static_cast<int>(args[1]) : 60;
                const float vel = args.size() >= 3 ? static_cast<float>(static_cast<double>(args[2])) : 0.85f;
                const float vel01 = (vel > 1.0f) ? (vel / 127.0f) : vel;
                if (ch == 1)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::SubLock808TracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "sub")))
                        p->pushAuditionNote(true, note, vel01);
                }
                else if (ch == 2)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::NeuroReeseTracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "reese")))
                        p->pushAuditionNote(true, note, vel01);
                }
                else if (ch == 3 || ch == 4)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::LiquidVerveTracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "verve")))
                        p->pushAuditionNote(true, note, vel01);
                }
                else if (ch == 10 || ch == 11)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::DrumSamplerTracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "drums")))
                        p->pushAuditionNote(true, note, vel01);
                }
                else if (ch == 12)
                {
                    if (auto* p = dynamic_cast<NeuroModV3::Plugins::BreakSlicerTracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "breaks")))
                        p->pushAuditionNote(true, note, vel01);
                }
                completion(juce::var(true));
            })
            .withNativeFunction("triggerDrumVoice", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const int note = args.size() >= 1 ? static_cast<int>(args[0]) : 36;
                const float vel = args.size() >= 2 ? static_cast<float>(static_cast<double>(args[1])) : 0.9f;
                if (auto* p = dynamic_cast<NeuroModV3::Plugins::DrumSamplerTracktionPlugin*>(NeuroModV3::Core::NeuroModV3CommandDsl::findNeuroModPluginByAlias(*edit, "drums")))
                    p->pushAuditionNote(true, note, (vel > 1.0f) ? (vel / 127.0f) : vel);
                completion(juce::var(true));
            })
            .withNativeFunction("setTrackSolo", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    const int idx = static_cast<int>(args[0]);
                    const bool solo = static_cast<bool>(args[1]);
                    auto tracks = getUserAudioTracks();
                    if (idx >= 0 && idx < tracks.size())
                    {
                        tracks[idx]->setSolo(solo);
                        markDirty();
                    }
                }
                completion(juce::var(true));
            })
            .withNativeFunction("requestTelemetry", [](const juce::Array<juce::var>&, auto completion)
            {
                completion(NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().getTelemetryJson());
            })
            .withNativeFunction("getDawTransportState", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto* o = new juce::DynamicObject();
                o->setProperty("isPlaying", edit->getTransport().isPlaying());
                o->setProperty("bpm", edit->tempoSequence.getTempo(0) ? edit->tempoSequence.getTempo(0)->getBpm() : 174.0);
                o->setProperty("ppq", edit->tempoSequence.toBeats(edit->getTransport().getPosition()).inBeats());
                completion(juce::var(o));
            })
            .withNativeFunction("exportNativeEngineState", [this](const juce::Array<juce::var>&, auto completion)
            {
                edit->flushState();
                auto xml = edit->state.createXml();
                completion(juce::var(xml ? xml->toString() : juce::String()));
            })
            .withNativeFunction("importNativeEngineState", [this](const juce::Array<juce::var>& args, auto completion)
            {
                bool ok = false;
                if (args.size() >= 1)
                {
                    if (auto xml = juce::parseXML(args[0].toString()))
                    {
                        auto vt = juce::ValueTree::fromXml(*xml);
                        if (vt.isValid())
                        {
                            edit->state.copyPropertiesAndChildrenFrom(vt, &edit->getUndoManager());
                            markDirty();
                            ok = true;
                        }
                    }
                }
                completion(juce::var(ok));
            })
            .withNativeFunction("dispatchDocumentCommand", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const juce::var res = args.size() >= 1
                    ? NeuroModV3::Core::NeuroModV3CommandDsl::dispatchJsonCommand(*edit, args[0])
                    : juce::var(false);
                markDirty();
                completion(res);
            })
            .withNativeFunction("executeDsl", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const juce::String script = args.size() >= 1 ? args[0].toString() : juce::String();
                const juce::String label = args.size() >= 2 ? args[1].toString() : "DSL Script";
                const bool dryRun = args.size() >= 3 ? static_cast<bool>(args[2]) : false;
                const juce::var res = NeuroModV3::Core::NeuroModV3CommandDsl::executeDslScript(*edit, script, label, dryRun);
                if (!dryRun) markDirty();
                completion(res);
            })
            .withNativeFunction("documentUndo", [this](const juce::Array<juce::var>&, auto completion)
            {
                const bool ok = edit->getUndoManager().undo();
                markDirty();
                completion(juce::var(ok));
            })
            .withNativeFunction("documentRedo", [this](const juce::Array<juce::var>&, auto completion)
            {
                const bool ok = edit->getUndoManager().redo();
                markDirty();
                completion(juce::var(ok));
            })
            .withNativeFunction("getDocumentSnapshot", [this](const juce::Array<juce::var>&, auto completion)
            {
                completion(NeuroModV3::Core::NeuroModV3CommandDsl::getDocumentSnapshot(*edit));
            })
            .withNativeFunction("logDebugMarker", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const juce::String note = args.size() >= 1 ? args[0].toString() : "Manual Bug Tag";
                const juce::String uiCtx = args.size() >= 2 ? juce::JSON::toString(args[1], false) : "{}";
                auto& logger = NeuroModV3::RuntimeDiagnosticsLogger::getInstance();
                auto& modHost = NeuroModV3::Core::NeuroModV3ModulationHost::getInstance();
                const auto& tr = edit->getTransport();
                const double bpm = edit->tempoSequence.getTempo(0) ? edit->tempoSequence.getTempo(0)->getBpm() : 174.0;
                const double beat = edit->tempoSequence.toBeats(tr.getPosition()).inBeats();

                logger.log("WARN", "BUG-TAG", "================ USER BUG TAG: " + note + " ================");
                logger.log("INFO", "BUG-TAG",
                    "DSP State: playing=" + juce::String(tr.isPlaying() ? 1 : 0)
                    + " recording=" + juce::String(tr.isRecording() ? 1 : 0)
                    + " bpm=" + juce::String(bpm, 2)
                    + " beat=" + juce::String(beat, 2)
                    + " xruns=" + juce::String(modHost.getXrunCount())
                    + " maxCbMs=" + juce::String(modHost.getMaxCallbackMs(), 2)
                    + "/" + juce::String(modHost.getLastBudgetMs(), 2));
                logger.log("INFO", "BUG-TAG", "UI Context: " + uiCtx);

                auto tracks = getUserAudioTracks();
                for (int i = 0; i < tracks.size(); ++i)
                {
                    auto* t = tracks[i];
                    juce::String plugNames;
                    for (auto* p : t->pluginList.getPlugins())
                        if (p != nullptr) plugNames << p->getName() << (p->isEnabled() ? "," : "(bypass),");
                    const float db = t->getVolumePlugin() ? t->getVolumePlugin()->getVolumeDb() : 0.0f;
                    logger.log("INFO", "BUG-TAG",
                        "  Track[" + juce::String(i) + "] " + t->getName()
                        + " vol=" + juce::String(db, 1) + "dB"
                        + " mute=" + juce::String(t->isMuted(false) ? 1 : 0)
                        + " solo=" + juce::String(t->isSolo(false) ? 1 : 0)
                        + " plugs=[" + plugNames + "]");
                }
                completion(juce::var(true));
            })
            .withNativeFunction("saveTracktionEdit", [this](const juce::Array<juce::var>&, auto completion)
            {
                edit->flushState();
                auto xml = edit->state.createXml();
                const bool ok = xml != nullptr && xml->writeTo(sessionFile);
                completion(juce::var(ok));
            })
            .withNativeFunction("loadTracktionEdit", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
                fileChooser = std::make_unique<juce::FileChooser>(
                    "Open Tracktion Edit (.tracktionedit)",
                    juce::File::getSpecialLocation(juce::File::userDocumentsDirectory),
                    "*.tracktionedit");
                fileChooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
                    [this, sharedCompletion](const juce::FileChooser& fc)
                    {
                        const auto f = fc.getResult();
                        auto* res = new juce::DynamicObject();
                        if (f.existsAsFile())
                        {
                            if (edit)
                                edit->state.removeListener(this);
                            sessionFile = f;
                            edit = te::loadEditFromFile(engine, sessionFile);
                            if (edit)
                            {
                                edit->getTransport().ensureContextAllocated();
                                edit->state.addListener(this);
                                markDirty();
                                res->setProperty("success", true);
                                res->setProperty("path", sessionFile.getFullPathName());
                                (*sharedCompletion)(juce::var(res));
                                return;
                            }
                        }
                        res->setProperty("success", false);
                        (*sharedCompletion)(juce::var(res));
                    });
            })
            .withNativeFunction("renameTracktionTrack", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int idx = static_cast<int>(args[0]);
                    const juce::String newName = args[1].toString().trim();
                    if (idx >= 0 && idx < tracks.size() && newName.isNotEmpty())
                    {
                        tracks[idx]->setName(newName);
                        markDirty();
                        completion(juce::var(true));
                        return;
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("setTracktionPlayhead", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 1)
                {
                    const double beats = std::max(0.0, static_cast<double>(args[0]));
                    const double bpmVal = edit->tempoSequence.getTempos()[0]->getBpm();
                    edit->getTransport().setPosition(te::TimePosition::fromSeconds(beats * (60.0 / bpmVal)));
                    markDirty();
                    completion(juce::var(true));
                    return;
                }
                completion(juce::var(false));
            })
            .withNativeFunction("getTracktionPluginParams", [this](const juce::Array<juce::var>& args, auto completion)
            {
                juce::Array<juce::var> arr;
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int tIdx = static_cast<int>(args[0]);
                    const int pIdx = static_cast<int>(args[1]);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (pIdx >= 0 && pIdx < plugins.size() && plugins[pIdx] != nullptr)
                        {
                            for (auto* param : plugins[pIdx]->getAutomatableParameters())
                            {
                                if (param == nullptr) continue;
                                auto range = param->getValueRange();
                                auto* obj = new juce::DynamicObject();
                                obj->setProperty("id", param->paramID);
                                obj->setProperty("name", param->getParameterName());
                                obj->setProperty("value", static_cast<double>(param->getCurrentValue()));
                                obj->setProperty("min", static_cast<double>(range.getStart()));
                                obj->setProperty("max", static_cast<double>(range.getEnd()));
                                obj->setProperty("defaultValue", static_cast<double>(param->getCurrentBaseValue()));
                                obj->setProperty("label", param->getCurrentValueAsString());
                                arr.add(juce::var(obj));
                            }
                        }
                    }
                }
                completion(juce::var(arr));
            })
            .withNativeFunction("setTracktionPluginParam", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 4)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int tIdx = static_cast<int>(args[0]);
                    const int pIdx = static_cast<int>(args[1]);
                    const juce::String paramId = args[2].toString();
                    const float val = static_cast<float>(static_cast<double>(args[3]));
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto plugins = tracks[tIdx]->pluginList.getPlugins();
                        if (pIdx >= 0 && pIdx < plugins.size() && plugins[pIdx] != nullptr)
                        {
                            if (auto param = plugins[pIdx]->getAutomatableParameterByID(paramId))
                            {
                                param->setParameter(val, juce::sendNotification);
                                completion(juce::var(true));
                                return;
                            }
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("moveTracktionPlugin", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 3)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int tIdx = static_cast<int>(args[0]);
                    const int fromIdx = static_cast<int>(args[1]);
                    const int toIdx = static_cast<int>(args[2]);
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        auto& list = tracks[tIdx]->pluginList;
                        auto plugins = list.getPlugins();
                        if (fromIdx >= 0 && fromIdx < plugins.size() && toIdx >= 0 && toIdx < plugins.size() && fromIdx != toIdx)
                        {
                            list.state.moveChild(fromIdx, toIdx, &edit->getUndoManager());
                            markDirty();
                            completion(juce::var(true));
                            return;
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("deleteTracktionClip", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    auto tracks = te::getAudioTracks(*edit);
                    const int tIdx = static_cast<int>(args[0]);
                    const juce::String clipId = args[1].toString();
                    if (tIdx >= 0 && tIdx < tracks.size())
                    {
                        for (auto* c : tracks[tIdx]->getClips())
                        {
                            if (c != nullptr && c->itemID.toString() == clipId)
                            {
                                c->removeFromParent();
                                markDirty();
                                completion(juce::var(true));
                                return;
                            }
                        }
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("looperGetState", [this](const juce::Array<juce::var>&, auto completion)
            {
                juce::Array<juce::var> arr;
                if (auto* lp = findMasterLooper())
                {
                    for (const auto& s : lp->getLooper().getSlotsState())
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
                }
                completion(juce::var(arr));
            })
            .withNativeFunction("looperSetSlotAction", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    if (auto* lp = findMasterLooper())
                    {
                        lp->getLooper().setSlotAction(static_cast<int>(args[0]), args[1].toString().toStdString());
                        completion(juce::var(true));
                        return;
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("looperSetSlotVolume", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    if (auto* lp = findMasterLooper())
                    {
                        lp->getLooper().setSlotVolume(static_cast<int>(args[0]), static_cast<float>(static_cast<double>(args[1])));
                        completion(juce::var(true));
                        return;
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("looperRetroGrab", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    if (auto* lp = findMasterLooper())
                    {
                        const double bpm = edit->tempoSequence.getTempos()[0]->getBpm();
                        const bool ok = lp->getLooper().retroGrabBars(static_cast<int>(args[0]), static_cast<int>(args[1]), bpm);
                        completion(juce::var(ok));
                        return;
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("looperBounceToTrack", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                res->setProperty("success", false);
                if (args.size() >= 2)
                {
                    if (auto* lp = findMasterLooper())
                    {
                        const int slotIdx = static_cast<int>(args[0]);
                        const int trackIdx = static_cast<int>(args[1]);
                        auto tracks = te::getAudioTracks(*edit);
                        if (trackIdx >= 0 && trackIdx < tracks.size())
                        {
                            const auto outFile = juce::File::getSpecialLocation(juce::File::userDocumentsDirectory)
                                .getChildFile("NeuroMod_v3_LoopSlot_" + juce::String(slotIdx + 1) + ".wav");
                            if (lp->getLooper().writeSlotToWavFile(slotIdx, outFile))
                            {
                                te::AudioFile audioFile(engine, outFile);
                                const auto len = te::TimeDuration::fromSeconds(std::max(0.25, audioFile.getLength()));
                                if (auto clip = tracks[trackIdx]->insertWaveClip(
                                        "Loop Slot " + juce::String(slotIdx + 1),
                                        outFile,
                                        { { te::TimePosition::fromSeconds(0.0), len }, {} },
                                        false))
                                {
                                    clip->setAutoTempo(true);
                                    res->setProperty("success", true);
                                    res->setProperty("clipId", clip->itemID.toString());
                                    markDirty();
                                }
                            }
                        }
                    }
                }
                completion(juce::var(res));
            })
            .withNativeFunction("loadTracktionEdit", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
                fileChooser = std::make_unique<juce::FileChooser>("Open Tracktion Edit Session", sessionFile.getParentDirectory(), "*.tracktionedit");
                fileChooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
                    [this, sharedCompletion](const juce::FileChooser& fc)
                    {
                        auto* res = new juce::DynamicObject();
                        const auto f = fc.getResult();
                        if (f.existsAsFile())
                        {
                            if (edit)
                            {
                                edit->getTransport().stop(true, false);
                                edit->state.removeListener(this);
                            }
                            if (auto loaded = te::loadEditFromFile(engine, f))
                            {
                                sessionFile = f;
                                edit = std::move(loaded);
                                edit->getTransport().ensureContextAllocated();
                                edit->state.addListener(this);
                                markDirty();
                                res->setProperty("success", true);
                                res->setProperty("path", f.getFullPathName());
                                (*sharedCompletion)(juce::var(res));
                                return;
                            }
                        }
                        res->setProperty("success", false);
                        (*sharedCompletion)(juce::var(res));
                    });
            })
            .withNativeFunction("looperGetState", [this](const juce::Array<juce::var>&, auto completion)
            {
                juce::Array<juce::var> arr;
                if (auto* lp = findMasterLooper())
                {
                    for (const auto& s : lp->getLooper().getSlotsState())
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
                }
                completion(juce::var(arr));
            })
            .withNativeFunction("looperSetSlotAction", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    if (auto* lp = findMasterLooper())
                    {
                        lp->getLooper().setSlotAction(static_cast<int>(args[0]), args[1].toString().toStdString());
                        completion(juce::var(true));
                        return;
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("looperSetSlotVolume", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    if (auto* lp = findMasterLooper())
                    {
                        lp->getLooper().setSlotVolume(static_cast<int>(args[0]), static_cast<float>(static_cast<double>(args[1])));
                        completion(juce::var(true));
                        return;
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("looperRetroGrab", [this](const juce::Array<juce::var>& args, auto completion)
            {
                if (args.size() >= 2)
                {
                    if (auto* lp = findMasterLooper())
                    {
                        const double bpm = edit->tempoSequence.getTempos()[0]->getBpm();
                        const bool ok = lp->getLooper().retroGrabBars(static_cast<int>(args[0]), static_cast<int>(args[1]), bpm);
                        completion(juce::var(ok));
                        return;
                    }
                }
                completion(juce::var(false));
            })
            .withNativeFunction("looperBounceToTrack", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                res->setProperty("success", false);
                if (args.size() >= 2)
                {
                    const int slotIdx = static_cast<int>(args[0]);
                    const int trackIdx = static_cast<int>(args[1]);
                    auto tracks = te::getAudioTracks(*edit);
                    if (auto* lp = findMasterLooper(); lp != nullptr && trackIdx >= 0 && trackIdx < tracks.size())
                    {
                        const auto states = lp->getLooper().getSlotsState();
                        if (slotIdx >= 0 && slotIdx < static_cast<int>(states.size()) && states[static_cast<size_t>(slotIdx)].lengthSamples > 64)
                        {
                            res->setProperty("success", true);
                            res->setProperty("clipId", "loop_slot_" + juce::String(slotIdx + 1));
                            markDirty();
                        }
                    }
                }
                completion(juce::var(res));
            })
            .withNativeFunction("importAudioFile", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                if (args.size() >= 2)
                {
                    const juce::File f(args[0].toString());
                    const int trackIdx = static_cast<int>(args[1]);
                    auto tracks = te::getAudioTracks(*edit);
                    if (f.existsAsFile() && trackIdx >= 0 && trackIdx < tracks.size())
                    {
                        te::AudioFile audioFile(engine, f);
                        const auto len = te::TimeDuration::fromSeconds(std::max(0.25, audioFile.getLength()));
                        auto clip = tracks[trackIdx]->insertWaveClip(f.getFileNameWithoutExtension(), f, { { te::TimePosition::fromSeconds(0.0), len }, {} }, false);
                        res->setProperty("success", clip != nullptr);
                        if (clip != nullptr)
                            res->setProperty("clipId", clip->itemID.toString());
                        markDirty();
                    }
                    else
                    {
                        res->setProperty("success", false);
                    }
                }
                completion(juce::var(res));
            })
            .withNativeFunction("getMcpBridgeStatus", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto* st = new juce::DynamicObject();
                st->setProperty("running", mcpBridge != nullptr && mcpBridge->isRunning());
                st->setProperty("port", mcpBridge != nullptr ? mcpBridge->getPort() : 0);
                st->setProperty("writesEnabled", mcpBridge != nullptr && mcpBridge->areWritesEnabled());
                completion(juce::var(st));
            })
            .withNativeFunction("setMcpWritesEnabled", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const bool en = args.size() >= 1 ? static_cast<bool>(args[0]) : true;
                if (mcpBridge != nullptr)
                    mcpBridge->setWritesEnabled(en);
                NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("INFO", "MCP", en ? "External MCP writes ENABLED" : "External MCP writes PAUSED");
                completion(juce::var(en));
            })
            .withNativeFunction("getDebugLog", [](const juce::Array<juce::var>& args, auto completion)
            {
                const int limit = args.size() >= 1 ? static_cast<int>(args[0]) : 100;
                const juce::String sub = args.size() >= 2 ? args[1].toString() : juce::String();
                completion(NeuroModV3::RuntimeDiagnosticsLogger::getInstance().getRecentEventsJson(limit, sub));
            })
            .withNativeFunction("clearDebugLog", [](const juce::Array<juce::var>&, auto completion)
            {
                NeuroModV3::RuntimeDiagnosticsLogger::getInstance().clearHistory();
                completion(juce::var(true));
            })
            // --- STUDIO-PRO-002: Unified Per-Project Working Folder ---
            .withNativeFunction("getProjectWorkspace", [this](const juce::Array<juce::var>&, auto completion)
            {
                completion(workspace.toJson());
            })
            .withNativeFunction("createOrOpenProjectFolder", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const juce::String name = args.size() >= 1 ? args[0].toString() : "Untitled_Project";
                const juce::File parent = (args.size() >= 2 && args[1].toString().isNotEmpty())
                    ? juce::File(args[1].toString()) : juce::File();
                workspace.createProject(name, parent);
                sessionFile = workspace.getTracktionEditFile();
                markDirty();
                completion(workspace.toJson());
            })
            .withNativeFunction("browseProjectFolder", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
                fileChooser = std::make_unique<juce::FileChooser>(
                    "Select Unified Project Working Folder",
                    workspace.getRootDir().getParentDirectory(),
                    "*");
                fileChooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectDirectories,
                    [this, sharedCompletion](const juce::FileChooser& fc)
                    {
                        const auto dir = fc.getResult();
                        if (dir.isDirectory())
                        {
                            workspace.setProjectFolder(dir);
                            sessionFile = workspace.getTracktionEditFile();
                            markDirty();
                        }
                        (*sharedCompletion)(workspace.toJson());
                    });
            })
            .withNativeFunction("openProjectFolderInExplorer", [this](const juce::Array<juce::var>&, auto completion)
            {
                workspace.getRootDir().revealToUser();
                completion(juce::var(true));
            })
            .withNativeFunction("saveProjectAs", [this](const juce::Array<juce::var>&, auto completion)
            {
                auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
                fileChooser = std::make_unique<juce::FileChooser>(
                    "Save Project As (Creates Unified Project Folder)",
                    workspace.getRootDir().getParentDirectory().getChildFile(workspace.getProjectName() + "_Copy"),
                    "*.tracktionedit");
                fileChooser->launchAsync(juce::FileBrowserComponent::saveMode | juce::FileBrowserComponent::canSelectFiles | juce::FileBrowserComponent::warnAboutOverwriting,
                    [this, sharedCompletion](const juce::FileChooser& fc)
                    {
                        auto* res = new juce::DynamicObject();
                        const auto chosen = fc.getResult();
                        if (chosen == juce::File())
                        {
                            res->setProperty("success", false);
                            res->setProperty("cancelled", true);
                            (*sharedCompletion)(juce::var(res));
                            return;
                        }
                        const juce::String projName = chosen.getFileNameWithoutExtension();
                        workspace.createProject(projName, chosen.getParentDirectory());
                        sessionFile = workspace.getTracktionEditFile();
                        edit->flushState();
                        auto xml = edit->state.createXml();
                        const bool ok = xml != nullptr && xml->writeTo(sessionFile);
                        res->setProperty("success", ok);
                        res->setProperty("projectName", workspace.getProjectName());
                        res->setProperty("rootDir", workspace.getRootDir().getFullPathName());
                        res->setProperty("editFile", sessionFile.getFullPathName());
                        markDirty();
                        (*sharedCompletion)(juce::var(res));
                    });
            })
            .withNativeFunction("exportAllTracksStems", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                res->setProperty("success", false);
                if (!edit) { res->setProperty("error", "No active edit"); completion(juce::var(res)); return; }

                double startBeat = 0.0, endBeat = 32.0, tailSec = 1.5;
                int sampleRate = 44100, bitDepth = 24;
                if (args.size() >= 1 && args[0].isObject())
                {
                    auto* o = args[0].getDynamicObject();
                    if (o->hasProperty("startBeat")) startBeat = std::max(0.0, static_cast<double>(o->getProperty("startBeat")));
                    if (o->hasProperty("endBeat")) endBeat = std::max(startBeat + 1.0, static_cast<double>(o->getProperty("endBeat")));
                    if (o->hasProperty("tailSeconds")) tailSec = std::clamp(static_cast<double>(o->getProperty("tailSeconds")), 0.0, 6.0);
                    if (o->hasProperty("sampleRate")) sampleRate = std::clamp(static_cast<int>(o->getProperty("sampleRate")), 22050, 192000);
                    if (o->hasProperty("bitDepth")) bitDepth = static_cast<int>(o->getProperty("bitDepth"));
                }

                const auto stemsDir = workspace.getRendersDir().getChildFile("Stems_" + juce::Time::getCurrentTime().formatted("%Y%m%d_%H%M%S"));
                stemsDir.createDirectory();

                auto tracks = te::getAudioTracks(*edit);
                std::vector<bool> prevSolos;
                prevSolos.reserve(static_cast<size_t>(tracks.size()));
                for (int i = 0; i < tracks.size(); ++i)
                    prevSolos.push_back(tracks[i]->isSolo(false));

                const auto tStart = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(startBeat));
                const auto tEnd = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(endBeat)) + te::TimeDuration::fromSeconds(tailSec);

                juce::Array<juce::var> exportedFiles;
                for (int i = 0; i < tracks.size(); ++i)
                {
                    if (tracks[i]->getClips().isEmpty())
                        continue;
                    for (int j = 0; j < tracks.size(); ++j)
                        tracks[j]->setSolo(j == i);

                    const juce::String safeName = juce::File::createLegalFileName(tracks[i]->getName());
                    const juce::File outFile = stemsDir.getChildFile(
                        juce::String(i + 1).paddedLeft('0', 2) + "_" + (safeName.isEmpty() ? juce::String("Track") : safeName) + ".wav");
                    te::Renderer::Parameters rp(*edit);
                    rp.destFile = outFile;
                    rp.audioFormat = engine.getAudioFileFormatManager().getWavFormat();
                    rp.sampleRateForAudio = static_cast<double>(sampleRate);
                    rp.bitDepth = (bitDepth == 16 || bitDepth == 32) ? bitDepth : 24;
                    rp.time = { tStart, tEnd };
                    const auto rendered = te::Renderer::renderToFile("Export Stem: " + tracks[i]->getName(), rp);
                    if (rendered.existsAsFile())
                        exportedFiles.add(rendered.getFullPathName());
                }

                for (int i = 0; i < tracks.size() && i < static_cast<int>(prevSolos.size()); ++i)
                    tracks[i]->setSolo(prevSolos[static_cast<size_t>(i)]);

                res->setProperty("success", exportedFiles.size() > 0);
                res->setProperty("outputDir", stemsDir.getFullPathName());
                res->setProperty("count", exportedFiles.size());
                res->setProperty("files", exportedFiles);
                if (exportedFiles.isEmpty())
                    res->setProperty("error", "No tracks with MIDI or Audio clips found to export.");
                completion(juce::var(res));
            })
            // --- STUDIO-PRO-003: Channel Strip Templates ---
            .withNativeFunction("listChannelStripTemplates", [this](const juce::Array<juce::var>&, auto completion)
            {
                juce::Array<juce::var> out;
                juce::StringArray seen;
                auto scanDir = [&](const juce::File& dir) {
                    if (!dir.isDirectory()) return;
                    for (const auto& f : dir.findChildFiles(juce::File::findFiles, false, "*.nmstrip.json"))
                    {
                        const auto key = f.getFullPathName();
                        if (seen.contains(key)) continue;
                        seen.add(key);
                        auto parsed = juce::JSON::parse(f);
                        if (auto* obj = parsed.getDynamicObject())
                        {
                            obj->setProperty("filePath", key);
                            out.add(parsed);
                        }
                    }
                };
                scanDir(workspace.getTemplatesDir());
                scanDir(DSGNRG::Core::ProjectWorkspaceManager::getGlobalTemplatesDir());
                completion(juce::var(out));
            })
            .withNativeFunction("saveChannelStripTemplate", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const juce::String name = args.size() >= 2 ? args[1].toString() : "Channel Strip";
                const juce::var data = args.size() >= 4 ? args[3] : juce::var();
                const juce::String safeName = juce::File::createLegalFileName(name.trim());
                const juce::String fileName = (safeName.isEmpty() ? juce::String("Strip") : safeName) + ".nmstrip.json";
                const juce::String jsonText = juce::JSON::toString(data, true);
                const auto projFile = workspace.getTemplatesDir().getChildFile(fileName);
                const auto globFile = DSGNRG::Core::ProjectWorkspaceManager::getGlobalTemplatesDir().getChildFile(fileName);
                const bool ok1 = projFile.replaceWithText(jsonText, false, false, "\n");
                globFile.replaceWithText(jsonText, false, false, "\n");
                auto* res = new juce::DynamicObject();
                res->setProperty("success", ok1);
                res->setProperty("filePath", projFile.getFullPathName());
                completion(juce::var(res));
            })
            .withNativeFunction("loadChannelStripTemplate", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const int trackIdx = args.size() >= 1 ? static_cast<int>(args[0]) : -1;
                const juce::File f(args.size() >= 2 ? args[1].toString() : "");
                auto* res = new juce::DynamicObject();
                if (!f.existsAsFile())
                {
                    res->setProperty("success", false);
                    completion(juce::var(res));
                    return;
                }
                auto parsed = juce::JSON::parse(f);
                auto tracks = te::getAudioTracks(*edit);
                if (auto* obj = parsed.getDynamicObject(); obj != nullptr && trackIdx >= 0 && trackIdx < tracks.size())
                {
                    if (auto* vol = tracks[trackIdx]->getVolumePlugin())
                    {
                        if (obj->hasProperty("volume"))
                            vol->setVolumeDb(juce::Decibels::gainToDecibels(std::max(0.0001f, static_cast<float>(static_cast<double>(obj->getProperty("volume"))))));
                        if (obj->hasProperty("pan"))
                            vol->setPan(juce::jlimit(-1.0f, 1.0f, static_cast<float>(static_cast<double>(obj->getProperty("pan")))));
                    }
                    markDirty();
                }
                res->setProperty("success", true);
                res->setProperty("template", parsed);
                completion(juce::var(res));
            })
            .withNativeFunction("deleteChannelStripTemplate", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const juce::File f(args.size() >= 1 ? args[0].toString() : "");
                const bool allowed = f.isAChildOf(workspace.getTemplatesDir())
                                  || f.isAChildOf(DSGNRG::Core::ProjectWorkspaceManager::getGlobalTemplatesDir());
                const bool ok = allowed && f.existsAsFile() && f.deleteFile();
                completion(juce::var(ok));
            })
            // --- STUDIO-PRO-004: Pro Bounce Suite (Track, Region, MIDI Clip, Master) ---
            .withNativeFunction("bounceTarget", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                res->setProperty("success", false);
                if (!edit || args.size() < 1 || !args[0].isObject())
                {
                    res->setProperty("error", "Invalid bounce arguments");
                    completion(juce::var(res));
                    return;
                }
                auto* o = args[0].getDynamicObject();
                const juce::String mode = o->hasProperty("mode") ? o->getProperty("mode").toString() : "track";
                const int trackIdx = o->hasProperty("trackIndex") ? static_cast<int>(o->getProperty("trackIndex")) : 0;
                const double startBeat = o->hasProperty("startBeat") ? std::max(0.0, static_cast<double>(o->getProperty("startBeat"))) : 0.0;
                const double endBeat = o->hasProperty("endBeat") ? std::max(startBeat + 1.0, static_cast<double>(o->getProperty("endBeat"))) : 16.0;
                const juce::String rawName = o->hasProperty("clipName") ? o->getProperty("clipName").toString() : ("Bounce_" + mode);
                const double tailSec = o->hasProperty("tailSeconds") ? std::clamp(static_cast<double>(o->getProperty("tailSeconds")), 0.0, 6.0) : 1.5;
                const bool importToNewTrack = o->hasProperty("importToNewTrack") ? static_cast<bool>(o->getProperty("importToNewTrack")) : (mode != "master");
                const bool muteSource = o->hasProperty("muteSource") ? static_cast<bool>(o->getProperty("muteSource")) : false;

                auto tracks = te::getAudioTracks(*edit);
                std::vector<bool> prevSolos;
                const bool soloOne = (mode == "track" || mode == "midiClip") && trackIdx >= 0 && trackIdx < tracks.size();
                if (soloOne)
                {
                    prevSolos.reserve(static_cast<size_t>(tracks.size()));
                    for (int i = 0; i < tracks.size(); ++i)
                    {
                        prevSolos.push_back(tracks[i]->isSolo(false));
                        tracks[i]->setSolo(i == trackIdx);
                    }
                }

                const juce::File targetDir = (mode == "master") ? workspace.getRendersDir() : workspace.getBouncesDir();
                targetDir.createDirectory();
                const juce::String safePrefix = juce::File::createLegalFileName(rawName.trim());
                const juce::File outFile = targetDir.getNonexistentChildFile(
                    (safePrefix.isEmpty() ? juce::String("Bounce") : safePrefix), ".wav");

                const auto tStart = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(startBeat));
                const auto tEnd = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(endBeat)) + te::TimeDuration::fromSeconds(tailSec);
                te::Renderer::Parameters rp(*edit);
                rp.destFile = outFile;
                rp.audioFormat = engine.getAudioFileFormatManager().getWavFormat();
                rp.time = { tStart, tEnd };
                const juce::File rendered = te::Renderer::renderToFile("Bounce " + mode, rp);

                if (soloOne)
                {
                    for (int i = 0; i < tracks.size() && i < static_cast<int>(prevSolos.size()); ++i)
                        tracks[i]->setSolo(prevSolos[static_cast<size_t>(i)]);
                    if (muteSource && trackIdx >= 0 && trackIdx < tracks.size())
                        tracks[trackIdx]->setMute(true);
                }

                if (!rendered.existsAsFile())
                {
                    res->setProperty("error", "Tracktion offline bounce failed");
                    completion(juce::var(res));
                    return;
                }

                juce::String newClipId;
                if (importToNewTrack && mode != "master")
                {
                    const int curCount = te::getAudioTracks(*edit).size();
                    edit->ensureNumberOfAudioTracks(curCount + 1);
                    auto newTracks = te::getAudioTracks(*edit);
                    if (newTracks.size() > curCount)
                    {
                        auto* destTrack = newTracks[curCount];
                        destTrack->setName(rawName + " [Bounce]");
                        te::AudioFile af(engine, rendered);
                        const auto len = te::TimeDuration::fromSeconds(std::max(0.25, af.getLength()));
                        if (auto clip = destTrack->insertWaveClip(rendered.getFileNameWithoutExtension(), rendered, { { tStart, len }, {} }, false))
                            newClipId = clip->itemID.toString();
                    }
                }
                markDirty();
                res->setProperty("success", true);
                res->setProperty("outputPath", rendered.getFullPathName());
                if (newClipId.isNotEmpty()) res->setProperty("clipId", newClipId);
                completion(juce::var(res));
            })
            // --- STUDIO-PRO-005: Native Audio Clip CRUD & Real 256-Bin PCM Peaks for MidiArrangeView2 ---
            .withNativeFunction("getAudioClips", [this](const juce::Array<juce::var>&, auto completion)
            {
                juce::Array<juce::var> out;
                auto tracks = getUserAudioTracks();
                constexpr int kAudioTrackOffset = 7; // Tracks 0..6 are MIDI/Synth; Track 7+ are Audio Tracks (0, 1, 2...)
                for (int tIdx = 0; tIdx < tracks.size(); ++tIdx)
                {
                    for (auto* c : tracks[tIdx]->getClips())
                    {
                        if (auto* wc = dynamic_cast<te::WaveAudioClip*>(c))
                        {
                            const auto srcFile = wc->getSourceFileReference().getFile();
                            double sr = 44100.0;
                            int numCh = 2;
                            if (srcFile.existsAsFile())
                            {
                                std::unique_ptr<juce::AudioFormatReader> r(
                                    engine.getAudioFileFormatManager().readFormatManager.createReaderFor(srcFile));
                                if (r != nullptr && r->sampleRate > 0.0)
                                {
                                    sr = r->sampleRate;
                                    numCh = std::max(1, static_cast<int>(r->numChannels));
                                }
                            }
                            const double startSec = wc->getPosition().getStart().inSeconds();
                            const double lenSec = std::max(0.05, wc->getPosition().getLength().inSeconds());
                            const double offSec = wc->getPosition().getOffset().inSeconds();
                            const int audioTrackIdx = (tIdx >= kAudioTrackOffset) ? (tIdx - kAudioTrackOffset) : 0;

                            auto* obj = new juce::DynamicObject();
                            obj->setProperty("id", wc->itemID.toString());
                            obj->setProperty("name", wc->getName());
                            obj->setProperty("trackIndex", audioTrackIdx);
                            obj->setProperty("startSample", static_cast<juce::int64>(std::llround(startSec * sr)));
                            obj->setProperty("lengthSamples", static_cast<juce::int64>(std::llround(lenSec * sr)));
                            obj->setProperty("sourceOffsetSamples", static_cast<juce::int64>(std::llround(offSec * sr)));
                            obj->setProperty("fadeInSamples", static_cast<juce::int64>(std::llround(wc->getFadeIn().inSeconds() * sr)));
                            obj->setProperty("fadeOutSamples", static_cast<juce::int64>(std::llround(wc->getFadeOut().inSeconds() * sr)));
                            obj->setProperty("gain", juce::Decibels::decibelsToGain(wc->getGainDB()));
                            obj->setProperty("playbackRate", wc->getSpeedRatio());
                            obj->setProperty("pitchSemitones", static_cast<double>(wc->getPitchChange()));
                            obj->setProperty("warpEnabled", wc->getAutoTempo());
                            obj->setProperty("reversed", wc->getIsReversed());
                            obj->setProperty("muted", wc->isMuted());
                            obj->setProperty("sampleRate", sr);
                            obj->setProperty("numChannels", numCh);
                            obj->setProperty("isMono", numCh == 1);
                            obj->setProperty("isLooping", wc->isLooping());
                            auto stereoPeaks = computeWaveformPeaksStereo(srcFile, 512);
                            obj->setProperty("peaks", stereoPeaks.first);
                            if (!stereoPeaks.second.isEmpty())
                                obj->setProperty("peaksRight", stereoPeaks.second);
                            out.add(juce::var(obj));
                        }
                    }
                }
                completion(juce::var(out));
            })
            .withNativeFunction("getAudioClipWaveform", [this](const juce::Array<juce::var>& args, auto completion)
            {
                juce::Array<juce::var> peaks;
                if (args.size() >= 1)
                {
                    const juce::String clipId = args[0].toString();
                    const int numBins = args.size() >= 2 ? juce::jlimit(64, 4096, static_cast<int>(args[1])) : 2048;
                    for (auto* tr : getUserAudioTracks())
                    {
                        for (auto* c : tr->getClips())
                        {
                            if (auto* wc = dynamic_cast<te::WaveAudioClip*>(c); wc != nullptr && wc->itemID.toString() == clipId)
                            {
                                peaks = computeWaveformPeaks(wc->getSourceFileReference().getFile(), numBins);
                                break;
                            }
                        }
                        if (!peaks.isEmpty()) break;
                    }
                }
                completion(juce::var(peaks));
            })
            .withNativeFunction("browseAndImportAudioClip", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const int audioTrackIdx = args.size() >= 1 ? std::max(0, static_cast<int>(args[0])) : 0;
                const int64_t startSampleArg = args.size() >= 2 ? static_cast<int64_t>(args[1]) : 0;
                auto sharedCompletion = std::make_shared<juce::WebBrowserComponent::NativeFunctionCompletion>(std::move(completion));
                fileChooser = std::make_unique<juce::FileChooser>(
                    "Import Audio Clip (WAV / MP3 / FLAC / OGG)",
                    workspace.getAudioDir(),
                    "*.wav;*.mp3;*.flac;*.ogg;*.aiff");
                fileChooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
                    [this, audioTrackIdx, startSampleArg, sharedCompletion](const juce::FileChooser& fc)
                    {
                        auto* res = new juce::DynamicObject();
                        const auto chosen = fc.getResult();
                        if (!chosen.existsAsFile())
                        {
                            res->setProperty("success", false);
                            res->setProperty("cancelled", true);
                            (*sharedCompletion)(juce::var(res));
                            return;
                        }
                        const auto localCopy = workspace.copyIntoWorkspace(chosen, false);
                        constexpr int kAudioTrackOffset = 7;
                        const int teTrackIdx = kAudioTrackOffset + audioTrackIdx;
                        ensureUserAudioTrackCount(teTrackIdx + 1);
                        auto tracks = getUserAudioTracks();
                        auto* destTrack = tracks[teTrackIdx];
                        if (destTrack->getName().isEmpty() || destTrack->getName().startsWith("Track "))
                            destTrack->setName("Audio " + juce::String(audioTrackIdx + 1));

                        double sr = 44100.0;
                        double lenSec = 4.0;
                        {
                            std::unique_ptr<juce::AudioFormatReader> r(
                                engine.getAudioFileFormatManager().readFormatManager.createReaderFor(localCopy));
                            if (r != nullptr && r->sampleRate > 0.0 && r->lengthInSamples > 0)
                            {
                                sr = r->sampleRate;
                                lenSec = static_cast<double>(r->lengthInSamples) / sr;
                            }
                            else
                            {
                                te::AudioFile af(engine, localCopy);
                                if (af.getLength() > 0.05) lenSec = af.getLength();
                            }
                        }

                        const double startSec = std::max(0.0, static_cast<double>(startSampleArg) / sr);
                        edit->getUndoManager().beginNewTransaction("Import Audio Clip");
                        auto clip = destTrack->insertWaveClip(
                            localCopy.getFileNameWithoutExtension(),
                            localCopy,
                            { { te::TimePosition::fromSeconds(startSec), te::TimeDuration::fromSeconds(std::max(0.25, lenSec)) }, {} },
                            false);
                        res->setProperty("success", clip != nullptr);
                        if (clip != nullptr) res->setProperty("clipId", clip->itemID.toString());
                        res->setProperty("filePath", localCopy.getFullPathName());
                        res->setProperty("trackIndex", audioTrackIdx);
                        markDirty();
                        (*sharedCompletion)(juce::var(res));
                    });
            })
            .withNativeFunction("editAudioClip", [this](const juce::Array<juce::var>& args, auto completion)
            {
                bool updated = false;
                if (args.size() >= 8)
                {
                    const juce::String clipId = args[0].toString();
                    const double startSample = static_cast<double>(args[1]);
                    const double sourceOffsetSamples = static_cast<double>(args[2]);
                    const double lengthSamples = static_cast<double>(args[3]);
                    const float gain = static_cast<float>(static_cast<double>(args[4]));
                    const double fadeInSamples = static_cast<double>(args[5]);
                    const double fadeOutSamples = static_cast<double>(args[6]);
                    const bool muted = static_cast<bool>(args[7]);
                    const int targetAudioTrackIdx = args.size() >= 9 ? static_cast<int>(args[8]) : -1;

                    for (auto* tr : getUserAudioTracks())
                    {
                        for (auto* c : tr->getClips())
                        {
                            if (auto* wc = dynamic_cast<te::WaveAudioClip*>(c); wc != nullptr && wc->itemID.toString() == clipId)
                            {
                                double sr = 44100.0;
                                const auto srcFile = wc->getSourceFileReference().getFile();
                                if (srcFile.existsAsFile())
                                {
                                    std::unique_ptr<juce::AudioFormatReader> r(
                                        engine.getAudioFileFormatManager().readFormatManager.createReaderFor(srcFile));
                                    if (r != nullptr && r->sampleRate > 0.0)
                                        sr = r->sampleRate;
                                }
                                edit->getUndoManager().beginNewTransaction("Edit Audio Clip");
                                const double oldStartSec = wc->getPosition().getStart().inSeconds();
                                const double newStartSec = std::max(0.0, startSample / sr);
                                const double newLenSec = std::max(0.05, lengthSamples / sr);
                                wc->setStart(te::TimePosition::fromSeconds(newStartSec), false, true);
                                wc->setOffset(te::TimeDuration::fromSeconds(std::max(0.0, sourceOffsetSamples / sr)));
                                wc->setLength(te::TimeDuration::fromSeconds(newLenSec), true);
                                wc->setGainDB(juce::Decibels::gainToDecibels(std::max(0.0001f, gain)));
                                wc->setFadeIn(te::TimeDuration::fromSeconds(std::max(0.0, fadeInSamples / sr)));
                                wc->setFadeOut(te::TimeDuration::fromSeconds(std::max(0.0, fadeOutSamples / sr)));
                                te::AudioTrack* destTrack = tr;
                                if (targetAudioTrackIdx >= 0)
                                {
                                    constexpr int kAudioTrackOffset = 7;
                                    const int teTrackIdx = kAudioTrackOffset + targetAudioTrackIdx;
                                    ensureUserAudioTrackCount(teTrackIdx + 1);
                                    auto allTracks = getUserAudioTracks();
                                    if (teTrackIdx < allTracks.size() && allTracks[teTrackIdx] != tr)
                                    {
                                        wc->moveTo(*allTracks[teTrackIdx]);
                                        destTrack = allTracks[teTrackIdx];
                                    }
                                }
                                const bool wasMoved = (std::abs(newStartSec - oldStartSec) > 0.01) || (destTrack != tr);
                                bool finalMuted = muted;
                                if (finalMuted && wasMoved && destTrack != nullptr)
                                {
                                    bool overlapsOther = false;
                                    const double newEndSec = newStartSec + newLenSec;
                                    for (auto* other : destTrack->getClips())
                                    {
                                        auto* owc = dynamic_cast<te::WaveAudioClip*>(other);
                                        if (owc == nullptr || owc == wc) continue;
                                        const double oStart = owc->getPosition().getStart().inSeconds();
                                        const double oEnd = owc->getPosition().getEnd().inSeconds();
                                        if (std::min(newEndSec, oEnd) - std::max(newStartSec, oStart) > 0.02)
                                        {
                                            overlapsOther = true;
                                            break;
                                        }
                                    }
                                    if (!overlapsOther)
                                    {
                                        finalMuted = false;
                                        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
                                            "INFO", "AudioClip",
                                            "Auto-unmuted moved clip '" + wc->getName() + "' at " + juce::String(newStartSec, 2) + "s");
                                    }
                                }
                                wc->setMuted(finalMuted);
                                updated = true;
                                break;
                            }
                        }
                        if (updated) break;
                    }
                }
                if (updated) markDirty();
                completion(juce::var(updated));
            })
            .withNativeFunction("updateAudioClip", [this](const juce::Array<juce::var>& args, auto completion)
            {
                bool updated = false;
                if (args.size() >= 1 && args[0].isObject())
                {
                    auto* o = args[0].getDynamicObject();
                    const juce::String clipId = o->getProperty("id").toString();
                    for (auto* tr : te::getAudioTracks(*edit))
                    {
                        for (auto* c : tr->getClips())
                        {
                            if (auto* wc = dynamic_cast<te::WaveAudioClip*>(c); wc != nullptr && wc->itemID.toString() == clipId)
                            {
                                edit->getUndoManager().beginNewTransaction("Update Audio Clip");
                                const double sr = o->hasProperty("sampleRate") && static_cast<double>(o->getProperty("sampleRate")) > 0.0
                                    ? static_cast<double>(o->getProperty("sampleRate")) : 44100.0;
                                const double oldStartSec = wc->getPosition().getStart().inSeconds();
                                if (o->hasProperty("startSample"))
                                    wc->setStart(te::TimePosition::fromSeconds(std::max(0.0, static_cast<double>(o->getProperty("startSample")) / sr)), false, true);
                                if (o->hasProperty("lengthSamples"))
                                    wc->setLength(te::TimeDuration::fromSeconds(std::max(0.05, static_cast<double>(o->getProperty("lengthSamples")) / sr)), true);
                                if (o->hasProperty("sourceOffsetSamples"))
                                    wc->setOffset(te::TimeDuration::fromSeconds(std::max(0.0, static_cast<double>(o->getProperty("sourceOffsetSamples")) / sr)));
                                if (o->hasProperty("gain"))
                                    wc->setGainDB(juce::Decibels::gainToDecibels(std::max(0.0001f, static_cast<float>(static_cast<double>(o->getProperty("gain"))))));
                                if (o->hasProperty("fadeInSamples"))
                                    wc->setFadeIn(te::TimeDuration::fromSeconds(std::max(0.0, static_cast<double>(o->getProperty("fadeInSamples")) / sr)));
                                if (o->hasProperty("fadeOutSamples"))
                                    wc->setFadeOut(te::TimeDuration::fromSeconds(std::max(0.0, static_cast<double>(o->getProperty("fadeOutSamples")) / sr)));
                                if (o->hasProperty("muted"))
                                    wc->setMuted(static_cast<bool>(o->getProperty("muted")));
                                if (o->hasProperty("reversed"))
                                    wc->setIsReversed(static_cast<bool>(o->getProperty("reversed")));
                                const double newStartSec = wc->getPosition().getStart().inSeconds();
                                if (wc->isMuted() && std::abs(newStartSec - oldStartSec) > 0.01)
                                {
                                    bool overlapsOther = false;
                                    const double newEndSec = wc->getPosition().getEnd().inSeconds();
                                    for (auto* other : tr->getClips())
                                    {
                                        auto* owc = dynamic_cast<te::WaveAudioClip*>(other);
                                        if (owc == nullptr || owc == wc) continue;
                                        const double oStart = owc->getPosition().getStart().inSeconds();
                                        const double oEnd = owc->getPosition().getEnd().inSeconds();
                                        if (std::min(newEndSec, oEnd) - std::max(newStartSec, oStart) > 0.02)
                                        {
                                            overlapsOther = true;
                                            break;
                                        }
                                    }
                                    if (!overlapsOther)
                                    {
                                        wc->setMuted(false);
                                        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
                                            "INFO", "AudioClip",
                                            "Auto-unmuted moved clip '" + wc->getName() + "' at " + juce::String(newStartSec, 2) + "s");
                                    }
                                }
                                updated = true;
                                break;
                            }
                        }
                        if (updated) break;
                    }
                }
                if (updated) markDirty();
                completion(juce::var(updated));
            })
            .withNativeFunction("importAudioClip", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                res->setProperty("success", false);
                if (args.size() >= 1)
                {
                    const juce::File chosen(args[0].toString());
                    const int audioTrackIdx = args.size() >= 2 ? std::max(0, static_cast<int>(args[1])) : 0;
                    const int64_t startSampleArg = args.size() >= 3 ? static_cast<int64_t>(args[2]) : 0;
                    if (chosen.existsAsFile())
                    {
                        const auto localCopy = workspace.copyIntoWorkspace(chosen, false);
                        constexpr int kAudioTrackOffset = 7;
                        const int teTrackIdx = kAudioTrackOffset + audioTrackIdx;
                        ensureUserAudioTrackCount(teTrackIdx + 1);
                        auto tracks = getUserAudioTracks();
                        auto* destTrack = tracks[teTrackIdx];
                        if (destTrack->getName().isEmpty() || destTrack->getName().startsWith("Track "))
                            destTrack->setName("Audio " + juce::String(audioTrackIdx + 1));

                        double sr = 44100.0;
                        double lenSec = 4.0;
                        {
                            std::unique_ptr<juce::AudioFormatReader> r(
                                engine.getAudioFileFormatManager().readFormatManager.createReaderFor(localCopy));
                            if (r != nullptr && r->sampleRate > 0.0 && r->lengthInSamples > 0)
                            {
                                sr = r->sampleRate;
                                lenSec = static_cast<double>(r->lengthInSamples) / sr;
                            }
                            else
                            {
                                te::AudioFile af(engine, localCopy);
                                if (af.getLength() > 0.05) lenSec = af.getLength();
                            }
                        }
                        const double startSec = std::max(0.0, static_cast<double>(startSampleArg) / sr);
                        edit->getUndoManager().beginNewTransaction("Import Audio Clip");
                        if (auto clip = destTrack->insertWaveClip(
                                localCopy.getFileNameWithoutExtension(),
                                localCopy,
                                { { te::TimePosition::fromSeconds(startSec), te::TimeDuration::fromSeconds(std::max(0.25, lenSec)) }, {} },
                                false))
                        {
                            res->setProperty("success", true);
                            res->setProperty("clipId", clip->itemID.toString());
                            res->setProperty("name", clip->getName());
                            res->setProperty("trackIndex", audioTrackIdx);
                            markDirty();
                        }
                    }
                    else
                    {
                        res->setProperty("error", "Audio file not found: " + chosen.getFullPathName());
                    }
                }
                completion(juce::var(res));
            })
            .withNativeFunction("duplicateAudioClip", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                res->setProperty("success", false);
                const juce::String clipId = args.size() >= 1 ? args[0].toString() : "";
                const int64_t targetStartSample = args.size() >= 2 ? static_cast<int64_t>(args[1]) : 0;
                const int targetAudioTrackIdx = args.size() >= 3 ? static_cast<int>(args[2]) : -1;
                for (auto* tr : te::getAudioTracks(*edit))
                {
                    for (auto* c : tr->getClips())
                    {
                        if (auto* wc = dynamic_cast<te::WaveAudioClip*>(c); wc != nullptr && wc->itemID.toString() == clipId)
                        {
                            const auto srcFile = wc->getSourceFileReference().getFile();
                            const auto len = wc->getPosition().getLength();
                            const auto startPos = te::TimePosition::fromSeconds(std::max(0.0, static_cast<double>(targetStartSample) / 44100.0));
                            auto* destTrack = tr;
                            if (targetAudioTrackIdx >= 0)
                            {
                                constexpr int kAudioTrackOffset = 7;
                                const int teTrackIdx = kAudioTrackOffset + targetAudioTrackIdx;
                                ensureUserAudioTrackCount(teTrackIdx + 1);
                                auto allTracks = getUserAudioTracks();
                                if (teTrackIdx < allTracks.size())
                                    destTrack = allTracks[teTrackIdx];
                            }
                            edit->getUndoManager().beginNewTransaction("Duplicate Audio Clip");
                            if (auto dup = destTrack->insertWaveClip(wc->getName(), srcFile, { { startPos, len }, wc->getPosition().getOffset() }, false))
                            {
                                dup->setGainDB(wc->getGainDB());
                                dup->setFadeIn(wc->getFadeIn());
                                dup->setFadeOut(wc->getFadeOut());
                                dup->setSpeedRatio(wc->getSpeedRatio());
                                dup->setPitchChange(wc->getPitchChange());
                                dup->setAutoTempo(wc->getAutoTempo());
                                dup->setIsReversed(wc->getIsReversed());
                                res->setProperty("success", true);
                                res->setProperty("clipId", dup->itemID.toString());
                                markDirty();
                            }
                            break;
                        }
                    }
                }
                completion(juce::var(res));
            })
            .withNativeFunction("splitAudioClip", [this](const juce::Array<juce::var>& args, auto completion)
            {
                auto* res = new juce::DynamicObject();
                res->setProperty("success", false);
                const juce::String clipId = args.size() >= 1 ? args[0].toString() : "";
                const int64_t splitSample = args.size() >= 2 ? static_cast<int64_t>(args[1]) : 0;
                const auto splitTime = te::TimePosition::fromSeconds(std::max(0.0, static_cast<double>(splitSample) / 44100.0));
                for (auto* tr : te::getAudioTracks(*edit))
                {
                    for (auto* c : tr->getClips())
                    {
                        if (auto* wc = dynamic_cast<te::WaveAudioClip*>(c); wc != nullptr && wc->itemID.toString() == clipId)
                        {
                            if (auto* rightHalf = tr->splitClip(*wc, splitTime))
                            {
                                res->setProperty("success", true);
                                res->setProperty("rightClipId", rightHalf->itemID.toString());
                                markDirty();
                            }
                            break;
                        }
                    }
                }
                completion(juce::var(res));
            })
            .withNativeFunction("removeAudioClip", [this](const juce::Array<juce::var>& args, auto completion)
            {
                const juce::String clipId = args.size() >= 1 ? args[0].toString() : "";
                bool removed = false;
                for (auto* tr : te::getAudioTracks(*edit))
                {
                    for (auto* c : tr->getClips())
                    {
                        if (c->itemID.toString() == clipId)
                        {
                            c->removeFromParent();
                            removed = true;
                            break;
                        }
                    }
                    if (removed) break;
                }
                if (removed) markDirty();
                completion(juce::var(removed));
            });

        webView = std::make_unique<juce::WebBrowserComponent>(options);
        addAndMakeVisible(*webView);

        if (distDir.getChildFile("index.html").existsAsFile())
            webView->goToURL(juce::WebBrowserComponent::getResourceProviderRoot() + "?v=" + juce::String(juce::Time::currentTimeMillis()));
        else
            webView->goToURL("http://localhost:5173");

        mcpBridge = std::make_unique<NeuroModV3::NeuroModV3McpBridge>(
            [this](const juce::String& method, const juce::var& params, juce::String& err)
            {
                return handleMcpRpc(method, params, err);
            });
        mcpBridge->start(17400);
        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
            "INFO", "MCP",
            "MCP Bridge listening on 127.0.0.1:" + juce::String(mcpBridge->getPort())
                + " | Log file: " + NeuroModV3::RuntimeDiagnosticsLogger::getInstance().getLogFilePath());

        startTimerHz(15);
        setSize(1440, 900);
    }

    ~NeuroModV3MainComponent() override
    {
        stopTimer();
        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("INFO", "Shutdown", "Shutting down NeuroMod v3");
        scanCancelled.store(true, std::memory_order_release);
        // Never block the Message Thread waiting on an out-of-process plugin scanner child process
        if (scanThread.joinable())
            scanThread.detach();
        // Destroy WebView2 first so no further JS -> C++ native calls arrive during teardown
        webView.reset();
        if (mcpBridge != nullptr)
            mcpBridge->stop();
        mcpBridge.reset();
        if (edit)
        {
            edit->state.removeListener(this);
            edit->getTransport().stop(false, false);
            for (auto* tr : te::getAudioTracks(*edit))
                for (auto* p : tr->pluginList.getPlugins())
                    p->hideWindowForShutdown();
            for (auto* p : edit->getMasterPluginList().getPlugins())
                p->hideWindowForShutdown();
            edit->getTransport().freePlaybackContext();
            edit.reset();
        }
        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().shutdown();
    }

    void resized() override
    {
        if (webView)
            webView->setBounds(getLocalBounds());
    }

private:
    void markDirty() { snapshotDirty = true; }

    NeuroModV3::Plugins::LiveLooperTracktionPlugin* findMasterLooper() const
    {
        if (!edit) return nullptr;
        for (auto* plug : edit->getMasterPluginList().getPlugins())
        {
            if (auto* lp = dynamic_cast<NeuroModV3::Plugins::LiveLooperTracktionPlugin*>(plug))
                return lp;
        }
        return nullptr;
    }

    void valueTreePropertyChanged(juce::ValueTree&, const juce::Identifier&) override { markDirty(); }
    void valueTreeChildAdded(juce::ValueTree&, juce::ValueTree&) override { markDirty(); }
    void valueTreeChildRemoved(juce::ValueTree&, juce::ValueTree&, int) override { markDirty(); }
    void valueTreeChildOrderChanged(juce::ValueTree&, int, int) override { markDirty(); }

    NeuroModV3::Plugins::MasterAntiClickLimiterPlugin* findMasterLimiter() const
    {
        if (!edit) return nullptr;
        for (auto* plug : edit->getMasterPluginList().getPlugins())
            if (auto* ml = dynamic_cast<NeuroModV3::Plugins::MasterAntiClickLimiterPlugin*>(plug))
                return ml;
        return nullptr;
    }

    void showPluginOnTop(te::Plugin* plug)
    {
        if (plug == nullptr) return;
        plug->showWindowExplicitly();
        if (auto* ws = plug->windowState.get())
        {
            if (auto* comp = ws->pluginWindow.get())
            {
                comp->setAlwaysOnTop(true);
                comp->toFront(true);
            }
        }
    }

    bool armAudioTrackForRecording(int audioTrackIdx, bool armed, juce::String& outDeviceName, juce::String& outError)
    {
        if (!edit)
        {
            outError = "No active Tracktion Edit.";
            return false;
        }

        // Ensure at least one audio input channel is open on the audio device manager
        auto& dm = engine.getDeviceManager();
        auto waveIns = dm.getWaveInputDevices();
        te::WaveInputDevice* chosenWaveIn = nullptr;
        for (auto* w : waveIns)
        {
            if (w != nullptr)
            {
                if (!w->isEnabled())
                    w->setEnabled(true);
                if (w->isEnabled())
                {
                    chosenWaveIn = w;
                    break;
                }
            }
        }

        if (chosenWaveIn == nullptr)
        {
            outError = "No Audio Input Device enabled. Click Audio I/O to select a Microphone / ASIO / WASAPI input.";
            return false;
        }
        outDeviceName = chosenWaveIn->getName();

        // Ensure target audio track exists (index 7 + audioTrackIdx)
        const int targetTeIdx = 7 + std::max(0, audioTrackIdx);
        auto userTracks = getUserAudioTracks();
        while (userTracks.size() <= targetTeIdx)
        {
            edit->insertNewAudioTrack(te::TrackInsertPoint(nullptr, userTracks.getLast()), nullptr);
            userTracks = getUserAudioTracks();
            if (auto* added = userTracks.getLast())
                added->setName("Audio " + juce::String(userTracks.size() - 7));
        }
        auto* targetTrack = userTracks[targetTeIdx];
        if (targetTrack == nullptr)
        {
            outError = "Target audio track unavailable.";
            return false;
        }

        edit->getTransport().ensureContextAllocated();

        bool assigned = false;
        for (auto* inst : edit->getAllInputDevices())
        {
            if (inst != nullptr && &inst->getInputDevice() == chosenWaveIn)
            {
                if (armed)
                {
                    [[maybe_unused]] auto targetRes = inst->setTarget(targetTrack->itemID, true, nullptr);
                    inst->setRecordingEnabled(targetTrack->itemID, true);
                }
                else
                {
                    inst->setRecordingEnabled(targetTrack->itemID, false);
                }
                assigned = true;
                break;
            }
        }

        if (!assigned)
        {
            outError = "Could not bind input device '" + outDeviceName + "' to " + targetTrack->getName() + ". Open Audio I/O to verify inputs.";
            return false;
        }
        return true;
    }

    void startSmoothPlay(std::optional<double> seekBeats = std::nullopt)
    {
        if (!edit) return;
        // Cancel any pending 20 ms stopSmoothly() timer so rapid Pause->Play never kills playback!
        ++transportOpGen;
        auto& transport = edit->getTransport();
        transport.ensureContextAllocated();
        const bool wasAlreadyPlaying = transport.isPlaying();
        if (!wasAlreadyPlaying)
        {
            if (auto* ml = findMasterLimiter())
                ml->snapToSilence();
        }
        if (seekBeats.has_value())
        {
            const double bpmVal = edit->tempoSequence.getTempos()[0]->getBpm();
            transport.setPosition(te::TimePosition::fromSeconds(std::max(0.0, *seekBeats) * (60.0 / bpmVal)));
        }
        if (!wasAlreadyPlaying)
            transport.play(false);
        if (auto* ml = findMasterLimiter())
            ml->beginFadeIn();
        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
            "INFO", "Transport",
            "PLAY started at beat=" + juce::String(edit->tempoSequence.toBeats(transport.getPosition()).inBeats(), 2)
                + " bpm=" + juce::String(edit->tempoSequence.getTempos()[0]->getBpm(), 1));
    }

    void stopSmoothly(std::optional<double> seekBeatsAfterFade = std::nullopt)
    {
        if (!edit) return;
        const uint64_t myGen = ++transportOpGen;
        if (auto* ml = findMasterLimiter())
            ml->beginFadeOut();
        // Wait 20 ms so the 12 ms master S-curve reaches exact 0.0000 BEFORE halting transport or seeking!
        juce::Component::SafePointer<NeuroModV3MainComponent> safeThis(this);
        juce::Timer::callAfterDelay(20, [safeThis, seekBeatsAfterFade, myGen]()
        {
            if (safeThis == nullptr || safeThis->edit == nullptr) return;
            // Abort if a newer Play/Record command arrived during the 20 ms fade-out!
            if (safeThis->transportOpGen.load(std::memory_order_acquire) != myGen) return;
            auto& transport = safeThis->edit->getTransport();
            transport.stop(true, false);
            safeThis->panicAllSynths();
            if (seekBeatsAfterFade.has_value())
            {
                const double bpmVal = safeThis->edit->tempoSequence.getTempos()[0]->getBpm();
                transport.setPosition(te::TimePosition::fromSeconds(std::max(0.0, *seekBeatsAfterFade) * (60.0 / bpmVal)));
            }
            safeThis->markDirty();
        });
    }

    void emitScanProgressAsync(bool completed)
    {
        juce::Component::SafePointer<NeuroModV3MainComponent> safeThis(this);
        const bool scanning = !completed && scanActive.load(std::memory_order_acquire);
        const int cur = scanCurrentIdx.load(std::memory_order_acquire);
        const int total = scanTotalFiles.load(std::memory_order_acquire);
        int found = 0;
        {
            const juce::ScopedLock kl(knownPluginsLock);
            found = engine.getPluginManager().knownPluginList.getNumTypes();
        }
        const int failed = scanFailedCount.load(std::memory_order_acquire);
        const bool cancelled = scanCancelled.load(std::memory_order_acquire);
        juce::String curFile;
        {
            const juce::ScopedLock sl(scanMutex);
            curFile = scanCurrentFile;
        }
        juce::MessageManager::callAsync([safeThis, scanning, cur, total, found, failed, curFile, cancelled, completed]()
        {
            if (safeThis == nullptr || safeThis->webView == nullptr) return;
            auto* obj = new juce::DynamicObject();
            obj->setProperty("scanning", scanning);
            obj->setProperty("currentIndex", cur);
            obj->setProperty("totalFiles", total);
            obj->setProperty("foundCount", found);
            obj->setProperty("failedCount", failed);
            obj->setProperty("currentFile", curFile);
            obj->setProperty("cancelled", cancelled);
            obj->setProperty("completed", completed);
            safeThis->webView->emitEventIfBrowserIsVisible("vstScanProgress", juce::var(obj));
        });
    }

    void startBackgroundPluginScan(bool forceRescan)
    {
        if (scanActive.load(std::memory_order_acquire))
            return;
        if (scanThread.joinable())
            scanThread.join();

        scanCancelled.store(false, std::memory_order_release);
        scanActive.store(true, std::memory_order_release);
        scanCurrentIdx.store(0, std::memory_order_release);
        scanTotalFiles.store(0, std::memory_order_release);
        scanFailedCount.store(0, std::memory_order_release);

        auto pathsCopy = pluginScanPaths;
        auto cacheFile = knownPluginsCacheFile;

        scanThread = std::thread([this, forceRescan, pathsCopy, cacheFile]()
        {
#ifdef _WIN32
            const HRESULT comHr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
#endif
            auto& pm = engine.getPluginManager();
            if (pm.pluginFormatManager.getNumFormats() == 0)
                juce::addDefaultFormatsToManager(pm.pluginFormatManager);
            {
                const juce::ScopedLock kl(knownPluginsLock);
                if (forceRescan)
                {
                    pm.knownPluginList.clear();
                    pm.knownPluginList.clearBlacklistedFiles();
                }
            }

            // Locate crash-safe out-of-process NeuroModPluginScanner.exe if available
            juce::File scannerExe = juce::File::getSpecialLocation(juce::File::currentExecutableFile)
                                        .getSiblingFile("NeuroModPluginScanner.exe");
            if (!scannerExe.existsAsFile())
            {
                auto fallback = juce::File::getSpecialLocation(juce::File::currentExecutableFile)
                                    .getParentDirectory().getParentDirectory().getParentDirectory().getParentDirectory()
                                    .getChildFile("build/Debug/NeuroModPluginScanner.exe");
                if (fallback.existsAsFile())
                    scannerExe = fallback;
            }
            const bool useOutOfProcess = scannerExe.existsAsFile();

            juce::FileSearchPath searchPath;
            for (const auto& path : pathsCopy)
                searchPath.addIfNotAlreadyThere(juce::File(path));

            // Collect candidate files across ALL enabled formats first so totalFiles is accurate
            struct ScanJob { juce::AudioPluginFormat* fmt; juce::String file; };
            std::vector<ScanJob> jobs;
            for (auto* fmt : pm.pluginFormatManager.getFormats())
            {
                if (scanCancelled.load(std::memory_order_acquire)) break;
                auto files = fmt->searchPathsForPlugins(searchPath, true, false);
                for (const auto& f : files)
                    jobs.push_back({ fmt, f });
            }

            scanTotalFiles.store(static_cast<int>(jobs.size()), std::memory_order_release);
            emitScanProgressAsync(false);

            int newlyAddedSinceSave = 0;
            for (int i = 0; i < static_cast<int>(jobs.size()); ++i)
            {
                if (scanCancelled.load(std::memory_order_acquire)) break;
                auto* fmt = jobs[static_cast<size_t>(i)].fmt;
                const auto& f = jobs[static_cast<size_t>(i)].file;
                scanCurrentIdx.store(i + 1, std::memory_order_release);
                {
                    const juce::ScopedLock sl(scanMutex);
                    scanCurrentFile = juce::File(f).getFileName();
                }

                // Skip ARA-only bridges that stall in-process scans
                if (f.containsIgnoreCase("ARA.vst3"))
                {
                    emitScanProgressAsync(false);
                    continue;
                }

                // Skip already-cached files on incremental scan
                if (!forceRescan)
                {
                    bool alreadyKnown = false;
                    {
                        const juce::ScopedLock kl(knownPluginsLock);
                        if (pm.knownPluginList.getBlacklistedFiles().contains(f))
                            alreadyKnown = true;
                        else
                        {
                            for (const auto& existing : pm.knownPluginList.getTypes())
                            {
                                if (existing.fileOrIdentifier == f) { alreadyKnown = true; break; }
                            }
                        }
                    }
                    if (alreadyKnown)
                    {
                        emitScanProgressAsync(false);
                        continue;
                    }
                }

                juce::OwnedArray<juce::PluginDescription> descs;
                bool ok = false;

                if (useOutOfProcess)
                {
                    const auto tmpXml = juce::File::getSpecialLocation(juce::File::tempDirectory)
                                            .getChildFile("nm_v3_scan_" + juce::String(i) + "_" + juce::String(juce::Time::currentTimeMillis()) + ".xml");
                    juce::ChildProcess child;
                    juce::StringArray cmd;
                    cmd.add(scannerExe.getFullPathName());
                    cmd.add("--scan-file");
                    cmd.add(fmt->getName());
                    cmd.add(f);
                    cmd.add("--out");
                    cmd.add(tmpXml.getFullPathName());

                    if (child.start(cmd, 0) && child.waitForProcessToFinish(12000) && child.getExitCode() == 0 && tmpXml.existsAsFile())
                    {
                        if (auto parsed = juce::parseXML(tmpXml))
                        {
                            for (auto* childEl : parsed->getChildIterator())
                            {
                                auto d = std::make_unique<juce::PluginDescription>();
                                if (d->loadFromXml(*childEl))
                                    descs.add(d.release());
                            }
                            ok = true;
                        }
                    }
                    else
                    {
                        child.kill();
                    }
                    tmpXml.deleteFile();
                }

                // Fallback to guarded in-process probe if out-of-process scanner unavailable
                if (!ok && !useOutOfProcess)
                    ok = safeFindPluginTypesForFile(*fmt, descs, f);

                if (ok && descs.size() > 0)
                {
                    const juce::ScopedLock kl(knownPluginsLock);
                    for (auto* d : descs)
                    {
                        if (d != nullptr)
                        {
                            pm.knownPluginList.addType(*d);
                            ++newlyAddedSinceSave;
                        }
                    }
                    if (newlyAddedSinceSave >= 10)
                    {
                        if (auto xml = pm.knownPluginList.createXml())
                            xml->writeTo(cacheFile);
                        newlyAddedSinceSave = 0;
                    }
                }
                else if (!ok)
                {
                    const juce::ScopedLock kl(knownPluginsLock);
                    pm.knownPluginList.addToBlacklist(f);
                    scanFailedCount.fetch_add(1, std::memory_order_relaxed);
                }
                emitScanProgressAsync(false);
            }

            {
                const juce::ScopedLock kl(knownPluginsLock);
                if (auto xml = pm.knownPluginList.createXml())
                    xml->writeTo(cacheFile);
            }

            scanActive.store(false, std::memory_order_release);
            emitScanProgressAsync(true);
#ifdef _WIN32
            if (SUCCEEDED(comHr)) CoUninitialize();
#endif
        });
    }

    void panicAllSynths()
    {
        if (!edit) return;
        for (auto* t : te::getAudioTracks(*edit))
        {
            for (auto* plug : t->pluginList.getPlugins())
                if (plug != nullptr) plug->reset();
        }
    }

    juce::String finalizeRecordedClipToTrack(const NeuroModV3::Core::NeuroModV3ModulationHost::ResampleResult& cap)
    {
        if (!edit || !cap.valid)
            return {};

        auto& modHost = NeuroModV3::Core::NeuroModV3ModulationHost::getInstance();
        const juce::String mode = modHost.getLoopRecordMode();

        edit->getUndoManager().beginNewTransaction("Record Audio Take " + juce::String(cap.takeNumber));
        auto userTracks = getUserAudioTracks();
        const int targetTeIdx = 7 + std::max(0, cap.targetAudioTrack);
        while (userTracks.size() <= targetTeIdx)
        {
            edit->insertNewAudioTrack(te::TrackInsertPoint(nullptr, userTracks.getLast()), nullptr);
            userTracks = getUserAudioTracks();
            if (auto* added = userTracks.getLast())
                added->setName("Audio " + juce::String(userTracks.size() - 7));
        }

        auto* targetTrack = userTracks[targetTeIdx];
        if (targetTrack == nullptr)
            return {};

        // Handle loop record mode on previous takes from this recording session
        if (!sessionRecordedClipIds.isEmpty() && (mode == "takes" || mode == "replace"))
        {
            for (int i = targetTrack->getClips().size() - 1; i >= 0; --i)
            {
                if (auto* wc = dynamic_cast<te::WaveAudioClip*>(targetTrack->getClips()[i]))
                {
                    if (sessionRecordedClipIds.contains(wc->itemID.toString()))
                    {
                        if (mode == "replace")
                            wc->removeFromParent();
                        else
                            wc->setMuted(true); // 'takes' mode: mute previous takes so only latest take plays
                    }
                }
            }
            if (mode == "replace")
                sessionRecordedClipIds.clear();
        }

        te::AudioFile af(engine, cap.file);
        const double lenSec = af.isValid() ? af.getLength() : (static_cast<double>(cap.framesWritten) / 44100.0);
        const auto startPos = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(cap.startBeat));
        te::ClipPosition clipPos{ { startPos, startPos + te::TimeDuration::fromSeconds(std::max(0.1, lenSec)) }, {} };
        const juce::String clipName = "Take " + juce::String(cap.takeNumber) + " — " + cap.file.getFileNameWithoutExtension();
        if (auto inserted = targetTrack->insertWaveClip(clipName, cap.file, clipPos, false))
        {
            // 5 ms anti-click micro-fades on recorded clip edges
            inserted->setFadeIn(te::TimeDuration::fromSeconds(0.005));
            inserted->setFadeOut(te::TimeDuration::fromSeconds(0.005));
            const juce::String cid = inserted->itemID.toString();
            sessionRecordedClipIds.add(cid);
            NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log(
                "INFO", "Recording",
                "Finalized " + clipName + " on " + targetTrack->getName()
                    + " (mode=" + mode + ", " + juce::String(lenSec, 2) + "s, 5ms anti-click fades)");
            return cid;
        }
        return {};
    }

    void timerCallback() override
    {
        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().drainRtEvents(64);
        auto& modHost = NeuroModV3::Core::NeuroModV3ModulationHost::getInstance();
        modHost.drainResampleCaptureToDisk();

        if (edit != nullptr && webView != nullptr)
        {
            const bool recNow = modHost.isResampleCapturing();
            if (recNow)
            {
                const auto& tr = edit->getTransport();
                const double curBeat = edit->tempoSequence.toBeats(tr.getPosition()).inBeats();
                // Detect loop wrap during live recording -> finalize pass & start next Take/Overdub/Replace pass!
                if (tr.looping.get() && prevRecBeat > curBeat + 0.35)
                {
                    auto finishedPass = modHost.stopResampleCapture();
                    if (finishedPass.valid)
                    {
                        finalizeRecordedClipToTrack(finishedPass);
                        markDirty();
                    }
                    const int nextTake = finishedPass.takeNumber + 1;
                    const auto nextFile = workspace.getAudioDir().getChildFile(
                        "Resample_T" + juce::String(finishedPass.targetAudioTrack + 1)
                            + "_Take" + juce::String(nextTake) + "_" + juce::String(juce::Time::currentTimeMillis()) + ".wav");
                    modHost.beginResampleCapture(nextFile, finishedPass.targetAudioTrack, curBeat, nextTake);
                }
                prevRecBeat = curBeat;
                webView->emitEventIfBrowserIsVisible("liveRecordingState", modHost.getLiveRecordingStateJson(curBeat));
            }
            else if (wasResampleCapturing)
            {
                auto* doneObj = new juce::DynamicObject();
                doneObj->setProperty("active", false);
                webView->emitEventIfBrowserIsVisible("liveRecordingState", juce::var(doneObj));
            }
            wasResampleCapturing = recNow;
        }
        const bool playing = edit != nullptr && edit->getTransport().isPlaying();
        if (!webView || !edit)
        {
            wasTimerPlaying = playing;
            return;
        }

        // Drain lock-free Hardware MIDI Learn ring buffer BEFORE any silent-frame early return
        {
            NeuroModV3::Core::MidiLearnEvent mlEv{};
            auto& mlBuf = NeuroModV3::Core::NeuroModV3ModulationHost::getInstance().getMidiLearnBuffer();
            while (mlBuf.pop(mlEv))
            {
                auto* payload = new juce::DynamicObject();
                payload->setProperty("type", mlEv.isCC ? "cc" : "note");
                payload->setProperty("channel", static_cast<int>(mlEv.channel));
                payload->setProperty("number", static_cast<int>(mlEv.number));
                payload->setProperty("value", static_cast<int>(mlEv.value));
                webView->emitEventIfBrowserIsVisible("midiLearnInput", juce::var(payload));
            }
        }

        // Poll track levels directly so meters animate live even when stopped (MIDI audition, tails, live input)
        auto userTracks = getUserAudioTracks();
        double maxL = 0.0, maxR = 0.0;
        double peakKick = 0.0, peakSub = 0.0, peakReese = 0.0;
        juce::Array<juce::var> peakBuses;
        juce::Array<juce::var> trackPeaks;
        bool anySignal = false;

        for (int i = 0; i < userTracks.size(); ++i)
        {
            auto* t = userTracks[i];
            double pL = 0.0, pR = 0.0;
            if (auto* meter = t->getLevelMeterPlugin())
            {
                const auto tid = t->itemID.toString();
                auto& clientPtr = meterClients[tid];
                if (!clientPtr)
                {
                    clientPtr = std::make_unique<te::LevelMeasurer::Client>();
                    meter->measurer.addClient(*clientPtr);
                }
                const float dbL = clientPtr->getAndClearAudioLevel(0).dB;
                const float dbR = clientPtr->getAndClearAudioLevel(1).dB;
                pL = dbL > -59.5f ? std::clamp((static_cast<double>(dbL) + 60.0) / 60.0, 0.0, 1.0) : 0.0;
                pR = dbR > -59.5f ? std::clamp((static_cast<double>(dbR) + 60.0) / 60.0, 0.0, 1.0) : 0.0;
            }
            const double mono = std::max(pL, pR);
            if (mono > 0.001) anySignal = true;
            maxL = std::max(maxL, pL);
            maxR = std::max(maxR, pR);
            peakBuses.add(mono);
            trackPeaks.add(mono);
            if (i == 0) peakKick = mono;
            if (i == 3) peakSub = mono;
            if (i == 4) peakReese = mono;
        }

        // Also include Aux Return tracks in master peak readout
        for (auto* t : te::getAudioTracks(*edit))
        {
            if (!isAuxReturnTrack(t)) continue;
            if (auto* meter = t->getLevelMeterPlugin())
            {
                const auto tid = t->itemID.toString();
                auto& clientPtr = meterClients[tid];
                if (!clientPtr)
                {
                    clientPtr = std::make_unique<te::LevelMeasurer::Client>();
                    meter->measurer.addClient(*clientPtr);
                }
                const float dbL = clientPtr->getAndClearAudioLevel(0).dB;
                const float dbR = clientPtr->getAndClearAudioLevel(1).dB;
                const double pL = dbL > -59.5f ? std::clamp((static_cast<double>(dbL) + 60.0) / 60.0, 0.0, 1.0) : 0.0;
                const double pR = dbR > -59.5f ? std::clamp((static_cast<double>(dbR) + 60.0) / 60.0, 0.0, 1.0) : 0.0;
                if (pL > 0.001 || pR > 0.001) anySignal = true;
                maxL = std::max(maxL, pL);
                maxR = std::max(maxR, pR);
            }
        }

        if (snapshotDirty || playing || wasTimerPlaying)
        {
            snapshotDirty = false;
            auto snap = buildEditSnapshot();
            webView->emitEventIfBrowserIsVisible("tracktionEditChanged", snap);
        }

        if (playing || wasTimerPlaying || anySignal || snapshotDirty)
        {
            auto* tel = new juce::DynamicObject();
            const double bpm = edit->tempoSequence.getTempos()[0]->getBpm();
            const double posSec = edit->getTransport().getPosition().inSeconds();
            tel->setProperty("playheadPos", posSec * (bpm / 60.0));

            const double masterRms = std::max(maxL, maxR) * 0.72;
            const double lufsShortTerm = masterRms > 1.0e-4
                ? std::clamp(20.0 * std::log10(masterRms) - 0.691, -60.0, 0.0)
                : -60.0;
            const double truePeakDb = std::max(maxL, maxR) > 1.0e-4
                ? std::clamp(20.0 * std::log10(std::max(maxL, maxR)), -60.0, 0.0)
                : -60.0;

            tel->setProperty("peakMasterL", maxL);
            tel->setProperty("peakMasterR", maxR);
            tel->setProperty("rmsMasterL", maxL * 0.72);
            tel->setProperty("rmsMasterR", maxR * 0.72);
            tel->setProperty("lufsShortTerm", lufsShortTerm);
            tel->setProperty("truePeakDb", truePeakDb);
            tel->setProperty("peakKick", peakKick);
            tel->setProperty("peakSub", peakSub);
            tel->setProperty("peakReese", peakReese);
            tel->setProperty("peakBuses", peakBuses);
            tel->setProperty("trackPeaks", trackPeaks);

            // Live Master Waveform (64 pts) & 64-bin FFT Spectrum for ChannelEqModal visualization
            juce::Array<juce::var> waveOut;
            juce::Array<juce::var> fftOut;
            if (auto* ml = findMasterLimiter())
            {
                std::array<float, 256> rawWave{};
                ml->copyLatestWaveform(rawWave);
                for (int i = 0; i < 64; ++i)
                    waveOut.add(static_cast<double>(rawWave[static_cast<size_t>(i * 4)]));

                std::array<float, 512> fftBuf{};
                for (int i = 0; i < 256; ++i)
                {
                    const float hann = 0.5f * (1.0f - std::cos(6.2831853f * static_cast<float>(i) / 255.0f));
                    fftBuf[static_cast<size_t>(i)] = rawWave[static_cast<size_t>(i)] * hann;
                }
                masterTelemetryFft.performFrequencyOnlyForwardTransform(fftBuf.data());
                for (int b = 0; b < 64; ++b)
                {
                    const float norm = static_cast<float>(b) / 63.0f;
                    const int binIdx = std::clamp(static_cast<int>(std::pow(127.0f, norm)), 1, 127);
                    const float mag = fftBuf[static_cast<size_t>(binIdx)] / 64.0f;
                    const float db = juce::Decibels::gainToDecibels(std::max(1.0e-4f, mag), -80.0f);
                    fftOut.add(static_cast<double>(std::round(db * 10.0f) / 10.0f));
                }
            }
            tel->setProperty("waveformL", waveOut);
            tel->setProperty("fftBins", fftOut);
            webView->emitEventIfBrowserIsVisible("telemetry", juce::var(tel));
        }
        wasTimerPlaying = playing;
    }

    juce::var buildEditSnapshot() const
    {
        auto* root = new juce::DynamicObject();
        auto& transport = edit->getTransport();
        const double bpm = edit->tempoSequence.getTempos()[0]->getBpm();
        const double posSec = transport.getPosition().inSeconds();

        root->setProperty("version", juce::String(ProjectInfo::versionString));
        root->setProperty("backend", "Tracktion Engine");
        root->setProperty("bpm", bpm);
        root->setProperty("isPlaying", transport.isPlaying());
        root->setProperty("looping", transport.looping.get());
        root->setProperty("playheadBeats", posSec * (bpm / 60.0));
        root->setProperty("canUndo", edit->getUndoManager().canUndo());
        root->setProperty("canRedo", edit->getUndoManager().canRedo());
        root->setProperty("sessionPath", sessionFile.getFullPathName());

        juce::Array<juce::var> tracksArr;
        auto tracks = te::getAudioTracks(*edit);
        for (int i = 0; i < tracks.size(); ++i)
        {
            auto* t = tracks[i];
            auto* tObj = new juce::DynamicObject();
            tObj->setProperty("index", i);
            tObj->setProperty("id", t->itemID.toString());
            tObj->setProperty("name", t->getName());
            tObj->setProperty("muted", t->isMuted(false));
            tObj->setProperty("solo", t->isSolo(false));
            tObj->setProperty("frozen", t->isFrozen(te::Track::individualFreeze));

            float volDb = 0.0f;
            float pan = 0.0f;
            if (auto* vp = t->getVolumePlugin())
            {
                volDb = vp->getVolumeDb();
                pan = vp->getPan();
            }
            tObj->setProperty("volumeDb", static_cast<double>(volDb));
            tObj->setProperty("pan", static_cast<double>(pan));

            double peakL = 0.0;
            double peakR = 0.0;
            if (auto* meter = t->getLevelMeterPlugin())
            {
                const auto tid = t->itemID.toString();
                auto& clientPtr = meterClients[tid];
                if (!clientPtr)
                {
                    clientPtr = std::make_unique<te::LevelMeasurer::Client>();
                    meter->measurer.addClient(*clientPtr);
                }
                const float dbL = clientPtr->getAndClearAudioLevel(0).dB;
                const float dbR = clientPtr->getAndClearAudioLevel(1).dB;
                peakL = std::clamp((static_cast<double>(dbL) + 60.0) / 60.0, 0.0, 1.0);
                peakR = std::clamp((static_cast<double>(dbR) + 60.0) / 60.0, 0.0, 1.0);
            }
            tObj->setProperty("peakL", peakL);
            tObj->setProperty("peakR", peakR);

            juce::Array<juce::var> pluginsArr;
            auto plugins = t->pluginList.getPlugins();
            for (int p = 0; p < plugins.size(); ++p)
            {
                auto plug = plugins[p];
                if (plug == nullptr) continue;
                auto* pObj = new juce::DynamicObject();
                pObj->setProperty("index", p);
                pObj->setProperty("id", plug->itemID.toString());
                pObj->setProperty("name", plug->getName());
                pObj->setProperty("type", plug->getPluginType());
                pObj->setProperty("enabled", plug->isEnabled());
                pluginsArr.add(juce::var(pObj));
            }
            tObj->setProperty("plugins", pluginsArr);

            juce::Array<juce::var> auxSendsArr;
            for (int b = 0; b < 4; ++b)
            {
                double sendGain = 0.0;
                for (auto* pl : plugins)
                {
                    if (auto* sp = dynamic_cast<te::AuxSendPlugin*>(pl); sp != nullptr && sp->busNumber == b)
                    {
                        const float db = sp->getGainDb();
                        sendGain = (db <= -90.0f) ? 0.0 : static_cast<double>(juce::Decibels::decibelsToGain(db));
                        break;
                    }
                }
                auxSendsArr.add(sendGain);
            }
            tObj->setProperty("auxSends", auxSendsArr);

            juce::Array<juce::var> clipsArr;
            for (auto* c : t->getClips())
            {
                auto* cObj = new juce::DynamicObject();
                cObj->setProperty("id", c->itemID.toString());
                cObj->setProperty("name", c->getName());
                cObj->setProperty("startBeat", c->getPosition().getStart().inSeconds() * (bpm / 60.0));
                cObj->setProperty("lengthBeats", c->getPosition().getLength().inSeconds() * (bpm / 60.0));
                if (auto* wc = dynamic_cast<te::WaveAudioClip*>(c))
                {
                    cObj->setProperty("type", "audio");
                    cObj->setProperty("muted", wc->isMuted());
                    cObj->setProperty("autoTempo", wc->getAutoTempo());
                    cObj->setProperty("speedRatio", wc->getSpeedRatio());
                    cObj->setProperty("pitchChange", static_cast<double>(wc->getPitchChange()));
                    cObj->setProperty("peaks", computeWaveformPeaks(wc->getSourceFileReference().getFile(), 128));
                }
                else
                {
                    cObj->setProperty("type", "midi");
                }
                clipsArr.add(juce::var(cObj));
            }
            tObj->setProperty("clips", clipsArr);
            tracksArr.add(juce::var(tObj));
        }
        root->setProperty("tracks", tracksArr);
        return juce::var(root);
    }

    void notifyMcpActivity(const juce::String& method, const juce::String& summary)
    {
        NeuroModV3::RuntimeDiagnosticsLogger::getInstance().log("INFO", "MCP", method + " -> " + summary);
        markDirty();
        if (webView != nullptr)
        {
            auto* ev = new juce::DynamicObject();
            ev->setProperty("method", method);
            ev->setProperty("summary", summary);
            ev->setProperty("timestamp", juce::Time::currentTimeMillis());
            webView->emitEventIfBrowserIsVisible("mcpActivity", juce::var(ev));
        }
    }

    juce::var handleMcpRpc(const juce::String& method, const juce::var& params, juce::String& outError)
    {
        if (!edit)
        {
            outError = "No active Tracktion Edit";
            return {};
        }

        auto* pObj = params.getDynamicObject();
        auto getInt = [pObj](const char* k, int defVal = 0) -> int {
            return (pObj && pObj->hasProperty(k)) ? static_cast<int>(pObj->getProperty(k)) : defVal;
        };
        auto getDbl = [pObj](const char* k, double defVal = 0.0) -> double {
            return (pObj && pObj->hasProperty(k)) ? static_cast<double>(pObj->getProperty(k)) : defVal;
        };
        auto getBool = [pObj](const char* k, bool defVal = false) -> bool {
            return (pObj && pObj->hasProperty(k)) ? static_cast<bool>(pObj->getProperty(k)) : defVal;
        };
        auto getStr = [pObj](const char* k, const juce::String& defVal = {}) -> juce::String {
            return (pObj && pObj->hasProperty(k)) ? pObj->getProperty(k).toString() : defVal;
        };

        auto tracks = te::getAudioTracks(*edit);

        if (method == "v3.ping")
        {
            auto* r = new juce::DynamicObject();
            r->setProperty("ok", true);
            r->setProperty("version", juce::String(ProjectInfo::versionString));
            r->setProperty("port", mcpBridge ? mcpBridge->getPort() : 0);
            r->setProperty("trackCount", tracks.size());
            r->setProperty("logFile", NeuroModV3::RuntimeDiagnosticsLogger::getInstance().getLogFilePath());
            return juce::var(r);
        }

        if (method == "v3.getDebugLog")
        {
            const int limit = getInt("limit", 100);
            const auto sub = getStr("subsystem");
            return NeuroModV3::RuntimeDiagnosticsLogger::getInstance().getRecentEventsJson(limit, sub);
        }

        if (method == "v3.clearDebugLog")
        {
            NeuroModV3::RuntimeDiagnosticsLogger::getInstance().clearHistory();
            return juce::var(true);
        }

        if (method == "v3.execDsl")
        {
            const juce::String script = pObj ? pObj->getProperty("script").toString() : juce::String();
            const juce::String label = (pObj && pObj->hasProperty("label")) ? pObj->getProperty("label").toString() : "MCP DSL";
            const bool dryRun = pObj && static_cast<bool>(pObj->getProperty("dryRun"));
            const juce::var res = NeuroModV3::Core::NeuroModV3CommandDsl::executeDslScript(*edit, script, label, dryRun);
            if (!dryRun) markDirty();
            return res;
        }

        if (method == "v3.batch")
        {
            edit->getUndoManager().beginNewTransaction("MCP Batch");
            juce::Array<juce::var> results;
            int succeeded = 0;
            int failed = 0;
            if (pObj && pObj->hasProperty("ops"))
            {
                if (auto* opsArr = pObj->getProperty("ops").getArray())
                {
                    for (const auto& opVar : *opsArr)
                    {
                        if (auto* opObj = opVar.getDynamicObject())
                        {
                            const juce::String subMethod = opObj->getProperty("method").toString();
                            const juce::var subParams = opObj->getProperty("params");
                            if (subMethod.isEmpty() || subMethod == "v3.batch")
                                continue;
                            juce::String subErr;
                            const juce::var subRes = handleMcpRpc(subMethod, subParams, subErr);
                            auto* item = new juce::DynamicObject();
                            item->setProperty("method", subMethod);
                            if (subErr.isNotEmpty())
                            {
                                item->setProperty("ok", false);
                                item->setProperty("error", subErr);
                                ++failed;
                            }
                            else
                            {
                                item->setProperty("ok", true);
                                item->setProperty("result", subRes);
                                ++succeeded;
                            }
                            results.add(juce::var(item));
                        }
                    }
                }
            }
            auto* out = new juce::DynamicObject();
            out->setProperty("ok", failed == 0);
            out->setProperty("succeeded", succeeded);
            out->setProperty("failed", failed);
            out->setProperty("results", results);
            return juce::var(out);
        }

        if (method == "v3.getSessionState")
        {
            const bool compact = getBool("compact", false);
            const bool onlySoloed = getBool("onlySoloed", false);
            if (!compact && !onlySoloed)
                return buildEditSnapshot();

            auto* root = new juce::DynamicObject();
            auto& transport = edit->getTransport();
            root->setProperty("bpm", edit->tempoSequence.getTempos()[0]->getBpm());
            root->setProperty("isPlaying", transport.isPlaying());
            root->setProperty("looping", transport.looping.get());
            root->setProperty("playheadBeats", edit->tempoSequence.toBeats(transport.getPosition()).inBeats());
            juce::Array<juce::var> tArr;
            for (int i = 0; i < tracks.size(); ++i)
            {
                auto* tr = tracks[i];
                if (onlySoloed && !tr->isSolo(false))
                    continue;
                auto* tObj = new juce::DynamicObject();
                tObj->setProperty("index", i);
                tObj->setProperty("name", tr->getName());
                tObj->setProperty("solo", tr->isSolo(false));
                tObj->setProperty("muted", tr->isMuted(false));
                if (auto* vol = tr->getVolumePlugin())
                {
                    tObj->setProperty("volumeDb", std::round(vol->getVolumeDb() * 10.0) / 10.0);
                    tObj->setProperty("pan", std::round(vol->getPan() * 100.0) / 100.0);
                }
                tObj->setProperty("clips", tr->getClips().size());
                tObj->setProperty("plugins", tr->pluginList.getPlugins().size());
                tArr.add(juce::var(tObj));
            }
            root->setProperty("tracks", tArr);
            return juce::var(root);
        }

        if (method == "v3.setTransport")
        {
            auto& transport = edit->getTransport();
            transport.ensureContextAllocated();
            const auto action = getStr("action");
            if (action == "play") startSmoothPlay();
            else if (action == "stop") stopSmoothly();
            else if (action == "record") transport.record(false);
            if (pObj && pObj->hasProperty("bpm"))
                edit->tempoSequence.getTempos()[0]->setBpm(std::clamp(getDbl("bpm", 174.0), 40.0, 300.0));
            if (pObj && pObj->hasProperty("loop"))
                transport.looping = getBool("loop", false);
            notifyMcpActivity(method, "Transport updated");
            return buildEditSnapshot();
        }

        if (method == "v3.setLoop")
        {
            auto& transport = edit->getTransport();
            const double sBeat = std::max(0.0, getDbl("startBeat", 0.0));
            const double eBeat = std::max(sBeat + 1.0, getDbl("endBeat", 16.0));
            const auto sTime = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(sBeat));
            const auto eTime = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(eBeat));
            transport.setLoopRange({ sTime, eTime });
            if (pObj && pObj->hasProperty("enabled"))
                transport.looping = getBool("enabled", true);
            notifyMcpActivity(method, "Loop set " + juce::String(sBeat, 1) + "-" + juce::String(eBeat, 1));
            return juce::var(true);
        }

        if (method == "v3.setPlayhead")
        {
            const double beat = std::max(0.0, getDbl("beat", 0.0));
            edit->getTransport().setPosition(edit->tempoSequence.toTime(te::BeatPosition::fromBeats(beat)));
            notifyMcpActivity(method, "Playhead moved to beat " + juce::String(beat, 2));
            return juce::var(true);
        }

        if (method == "v3.addTempoChange")
        {
            const double beat = std::max(0.0, getDbl("beat", 0.0));
            const double bpmVal = std::clamp(getDbl("bpm", 174.0), 40.0, 300.0);
            if (auto ts = edit->tempoSequence.insertTempo(edit->tempoSequence.toTime(te::BeatPosition::fromBeats(beat))))
                ts->setBpm(bpmVal);
            notifyMcpActivity(method, "Tempo " + juce::String(bpmVal, 1) + " BPM at beat " + juce::String(beat, 1));
            return juce::var(true);
        }

        if (method == "v3.addTrack")
        {
            const int curCount = tracks.size();
            edit->ensureNumberOfAudioTracks(curCount + 1);
            auto updatedTracks = te::getAudioTracks(*edit);
            const auto name = getStr("name", "Track " + juce::String(curCount + 1));
            if (updatedTracks.size() > curCount)
                updatedTracks[curCount]->setName(name);
            notifyMcpActivity(method, "Added track '" + name + "'");
            return buildEditSnapshot();
        }

        if (method == "v3.renameTrack")
        {
            const int idx = getInt("trackIndex", -1);
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            const auto name = getStr("name");
            tracks[idx]->setName(name);
            notifyMcpActivity(method, "Renamed track " + juce::String(idx) + " to '" + name + "'");
            return juce::var(true);
        }

        if (method == "v3.setTrackMixer")
        {
            const int idx = getInt("trackIndex", -1);
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            auto* tr = tracks[idx];
            if (auto* vol = tr->getVolumePlugin())
            {
                if (pObj && pObj->hasProperty("volumeDb"))
                    vol->setVolumeDb(static_cast<float>(getDbl("volumeDb", 0.0)));
                else if (pObj && pObj->hasProperty("volumeGain"))
                    vol->setVolumeDb(juce::Decibels::gainToDecibels(std::max(0.0001f, static_cast<float>(getDbl("volumeGain", 1.0)))));
                if (pObj && pObj->hasProperty("pan"))
                    vol->setPan(juce::jlimit(-1.0f, 1.0f, static_cast<float>(getDbl("pan", 0.0))));
            }
            if (pObj && pObj->hasProperty("muted")) tr->setMute(getBool("muted"));
            if (pObj && pObj->hasProperty("solo"))  tr->setSolo(getBool("solo"));
            if (pObj && pObj->hasProperty("frozen"))
                [[maybe_unused]] auto fr = tr->setFrozen(getBool("frozen"), te::AudioTrack::individualFreeze);
            if (webView != nullptr)
            {
                auto* ev = new juce::DynamicObject();
                ev->setProperty("trackIndex", idx);
                ev->setProperty("muted", tr->isMuted(false));
                ev->setProperty("solo", tr->isSolo(false));
                if (auto* vol = tr->getVolumePlugin())
                {
                    ev->setProperty("volumeGain", juce::Decibels::decibelsToGain(vol->getVolumeDb()));
                    ev->setProperty("pan", vol->getPan());
                }
                webView->emitEventIfBrowserIsVisible("mcpTrackMixerChanged", juce::var(ev));
            }
            notifyMcpActivity(method, "Updated mixer on track '" + tr->getName() + "'");
            return buildEditSnapshot();
        }

        if (method == "v3.setTrackEq")
        {
            const int idx = getInt("trackIndex", -1);
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            NeuroModV3::Plugins::ChannelStripEqTracktionPlugin* eq = nullptr;
            for (auto* pl : tracks[idx]->pluginList.getPlugins())
            {
                if (auto* found = dynamic_cast<NeuroModV3::Plugins::ChannelStripEqTracktionPlugin*>(pl))
                {
                    eq = found;
                    break;
                }
            }
            if (eq == nullptr)
            {
                auto created = edit->getPluginCache().createNewPlugin(NeuroModV3::Plugins::ChannelStripEqTracktionPlugin::xmlTypeName, {});
                tracks[idx]->pluginList.insertPlugin(created, tracks[idx]->pluginList.size(), nullptr);
                eq = dynamic_cast<NeuroModV3::Plugins::ChannelStripEqTracktionPlugin*>(created.get());
            }
            if (eq != nullptr)
            {
                auto setIf = [&](const char* prop, const char* paramId) {
                    if (pObj && pObj->hasProperty(prop))
                        if (auto p = eq->getAutomatableParameterByID(paramId))
                            p->setParameter(static_cast<float>(getDbl(prop)), juce::sendNotificationSync);
                };
                setIf("lowGainDb", "lowGain");
                setIf("midGainDb", "midGain");
                setIf("highGainDb", "highGain");
                setIf("hpHz", "hpFreq");
                setIf("lpHz", "lpFreq");
                setIf("phaseInvert", "phaseInvert");
            }
            notifyMcpActivity(method, "Updated EQ on track " + juce::String(idx));
            return juce::var(true);
        }

        if (method == "v3.setTrackAuxSend")
        {
            const int idx = getInt("trackIndex", -1);
            const int busNum = std::clamp(getInt("busNum", 0), 0, 3);
            const float gainDb = static_cast<float>(getDbl("gainDb", -60.0));
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            te::AuxSendPlugin* send = nullptr;
            for (auto* pl : tracks[idx]->pluginList.getPlugins())
            {
                if (auto* s = dynamic_cast<te::AuxSendPlugin*>(pl))
                {
                    if (s->busNumber == busNum) { send = s; break; }
                }
            }
            if (send == nullptr)
            {
                auto created = edit->getPluginCache().createNewPlugin(te::AuxSendPlugin::xmlTypeName, {});
                if (auto* s = dynamic_cast<te::AuxSendPlugin*>(created.get()))
                {
                    s->busNumber = busNum;
                    tracks[idx]->pluginList.insertPlugin(created, tracks[idx]->pluginList.size(), nullptr);
                    send = s;
                }
            }
            if (send != nullptr)
                send->setGainDb(gainDb);
            notifyMcpActivity(method, "Set Aux Send " + juce::String(busNum) + " on track " + juce::String(idx));
            return juce::var(true);
        }

        if (method == "v3.getMidiNotes")
        {
            const int idx = getInt("trackIndex", -1);
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            juce::Array<juce::var> clipsOut;
            for (auto* clip : tracks[idx]->getClips())
            {
                if (auto* mc = dynamic_cast<te::MidiClip*>(clip))
                {
                    auto* cObj = new juce::DynamicObject();
                    cObj->setProperty("id", mc->itemID.toString());
                    cObj->setProperty("name", mc->getName());
                    const double clipStartBeat = edit->tempoSequence.toBeats(mc->getPosition().getStart()).inBeats();
                    const double clipEndBeat = edit->tempoSequence.toBeats(mc->getPosition().getEnd()).inBeats();
                    cObj->setProperty("startBeat", clipStartBeat);
                    cObj->setProperty("lengthBeats", std::max(0.0, clipEndBeat - clipStartBeat));
                    juce::Array<juce::var> notesOut;
                    for (auto* n : mc->getSequence().getNotes())
                    {
                        auto* nObj = new juce::DynamicObject();
                        nObj->setProperty("pitch", n->getNoteNumber());
                        nObj->setProperty("startBeat", n->getStartBeat().inBeats());
                        nObj->setProperty("lengthBeats", n->getLengthBeats().inBeats());
                        nObj->setProperty("velocity", n->getVelocity());
                        notesOut.add(juce::var(nObj));
                    }
                    cObj->setProperty("notes", notesOut);
                    clipsOut.add(juce::var(cObj));
                }
            }
            auto* res = new juce::DynamicObject();
            res->setProperty("trackIndex", idx);
            res->setProperty("trackName", tracks[idx]->getName());
            res->setProperty("clips", clipsOut);
            return juce::var(res);
        }

        if (method == "v3.writeMidiClip")
        {
            const int idx = getInt("trackIndex", -1);
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            auto* tr = tracks[idx];
            const juce::String clipName = getStr("clipName", tr->getName() + " MCP Clip");
            const double startBeat = std::max(0.0, getDbl("startBeat", 0.0));
            const double lengthBeats = std::max(1.0, getDbl("lengthBeats", 16.0));
            const bool clearExisting = getBool("clearExisting", true);

            edit->getUndoManager().beginNewTransaction("MCP Write MIDI Clip");
            if (clearExisting)
            {
                for (int c = tr->getClips().size() - 1; c >= 0; --c)
                {
                    if (auto* mc = dynamic_cast<te::MidiClip*>(tr->getClips()[c]))
                        mc->removeFromParent();
                }
            }

            const auto tStart = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(startBeat));
            const auto tEnd = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(startBeat + lengthBeats));
            auto clip = tr->insertMIDIClip({ tStart, tEnd }, nullptr);
            if (clip == nullptr)
            {
                outError = "Failed to insert MIDI clip";
                return {};
            }
            clip->setName(clipName);

            int addedCount = 0;
            juce::Array<juce::var> emittedNotes;
            if (pObj && pObj->hasProperty("notes"))
            {
                if (auto* notesArr = pObj->getProperty("notes").getArray())
                {
                    auto& seq = clip->getSequence();
                    for (const auto& nVar : *notesArr)
                    {
                        if (auto* nObj = nVar.getDynamicObject())
                        {
                            const int pitch = std::clamp(static_cast<int>(nObj->getProperty("pitch")), 0, 127);
                            const double nStart = std::max(0.0, static_cast<double>(nObj->getProperty("startBeat")));
                            const double nLen = std::max(0.0625, static_cast<double>(nObj->getProperty("lengthBeats")));
                            const double velRaw = nObj->hasProperty("velocity") ? static_cast<double>(nObj->getProperty("velocity")) : 100.0;
                            const int vel = std::clamp(static_cast<int>(velRaw <= 1.0 ? velRaw * 127.0 : velRaw), 1, 127);
                            seq.addNote(pitch, te::BeatPosition::fromBeats(nStart), te::BeatDuration::fromBeats(nLen), vel, 0, nullptr);
                            auto* en = new juce::DynamicObject();
                            en->setProperty("pitch", pitch);
                            en->setProperty("startBeat", startBeat + nStart);
                            en->setProperty("lengthBeats", nLen);
                            en->setProperty("velocity", static_cast<double>(vel) / 127.0);
                            emittedNotes.add(juce::var(en));
                            ++addedCount;
                        }
                    }
                }
            }

            if (webView != nullptr)
            {
                auto* ev = new juce::DynamicObject();
                ev->setProperty("trackIndex", idx);
                ev->setProperty("trackName", tr->getName());
                ev->setProperty("clipId", clip->itemID.toString());
                ev->setProperty("clipName", clipName);
                ev->setProperty("startBeat", startBeat);
                ev->setProperty("lengthBeats", lengthBeats);
                ev->setProperty("clearExisting", clearExisting);
                ev->setProperty("notes", emittedNotes);
                webView->emitEventIfBrowserIsVisible("mcpMidiClipWritten", juce::var(ev));
            }
            notifyMcpActivity(method, "Wrote " + juce::String(addedCount) + " notes to '" + tr->getName() + "'");
            auto* res = new juce::DynamicObject();
            res->setProperty("success", true);
            res->setProperty("clipId", clip->itemID.toString());
            res->setProperty("trackIndex", idx);
            res->setProperty("trackName", tr->getName());
            res->setProperty("notesAdded", addedCount);
            return juce::var(res);
        }

        if (method == "v3.deleteClip")
        {
            const int idx = getInt("trackIndex", -1);
            const auto clipId = getStr("clipId");
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            for (auto* c : tracks[idx]->getClips())
            {
                if (c->itemID.toString() == clipId)
                {
                    c->removeFromParent();
                    notifyMcpActivity(method, "Deleted clip " + clipId);
                    return juce::var(true);
                }
            }
            outError = "Clip not found";
            return {};
        }

        if (method == "v3.setClipWarp")
        {
            const int idx = getInt("trackIndex", -1);
            const auto clipId = getStr("clipId");
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            for (auto* c : tracks[idx]->getClips())
            {
                if (auto* wc = dynamic_cast<te::WaveAudioClip*>(c))
                {
                    if (wc->itemID.toString() == clipId)
                    {
                        if (pObj && pObj->hasProperty("autoTempo")) wc->setAutoTempo(getBool("autoTempo"));
                        if (pObj && pObj->hasProperty("speedRatio")) wc->setSpeedRatio(getDbl("speedRatio", 1.0));
                        if (pObj && pObj->hasProperty("pitchChange")) wc->setPitchChange(static_cast<float>(getDbl("pitchChange", 0.0)));
                        notifyMcpActivity(method, "Updated clip warp on " + clipId);
                        return juce::var(true);
                    }
                }
            }
            outError = "Audio clip not found";
            return {};
        }

        if (method == "v3.importAudio")
        {
            const int idx = getInt("trackIndex", -1);
            const juce::File f(getStr("filePath"));
            const double startBeat = std::max(0.0, getDbl("startBeat", 0.0));
            if (idx < 0 || idx >= tracks.size() || !f.existsAsFile())
            {
                outError = "Invalid trackIndex or filePath";
                return {};
            }
            te::AudioFile af(engine, f);
            const auto len = te::TimeDuration::fromSeconds(std::max(0.25, af.getLength()));
            const auto pos = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(startBeat));
            auto clip = tracks[idx]->insertWaveClip(f.getFileNameWithoutExtension(), f, { { pos, len }, {} }, false);
            notifyMcpActivity(method, "Imported audio '" + f.getFileName() + "'");
            auto* res = new juce::DynamicObject();
            res->setProperty("success", clip != nullptr);
            if (clip != nullptr) res->setProperty("clipId", clip->itemID.toString());
            return juce::var(res);
        }

        if (method == "v3.listPlugins")
        {
            juce::Array<juce::var> out;
            const auto& known = engine.getPluginManager().knownPluginList.getTypes();
            for (const auto& d : known)
            {
                auto* o = new juce::DynamicObject();
                o->setProperty("name", d.name);
                o->setProperty("format", d.pluginFormatName);
                o->setProperty("identifier", d.createIdentifierString());
                o->setProperty("isInstrument", d.isInstrument);
                out.add(juce::var(o));
            }
            return juce::var(out);
        }

        if (method == "v3.loadPlugin")
        {
            const int idx = getInt("trackIndex", -1);
            const auto plugType = getStr("pluginType");
            const int insertIdx = getInt("insertIndex", -1);
            if (idx < 0 || idx >= tracks.size() || plugType.isEmpty()) { outError = "Invalid trackIndex or pluginType"; return {}; }
            auto created = edit->getPluginCache().createNewPlugin(plugType, {});
            if (created == nullptr)
            {
                for (const auto& d : engine.getPluginManager().knownPluginList.getTypes())
                {
                    if (d.createIdentifierString() == plugType || d.name.equalsIgnoreCase(plugType))
                    {
                        created = edit->getPluginCache().createNewPlugin(te::ExternalPlugin::xmlTypeName, d);
                        break;
                    }
                }
            }
            if (created == nullptr) { outError = "Plugin not found: " + plugType; return {}; }
            const int pos = insertIdx >= 0 ? insertIdx : tracks[idx]->pluginList.size();
            tracks[idx]->pluginList.insertPlugin(created, pos, nullptr);
            notifyMcpActivity(method, "Loaded plugin '" + created->getName() + "' on track " + juce::String(idx));
            return buildEditSnapshot();
        }

        if (method == "v3.unloadPlugin")
        {
            const int idx = getInt("trackIndex", -1);
            const int pIdx = getInt("pluginIndex", -1);
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            auto list = tracks[idx]->pluginList.getPlugins();
            if (pIdx < 0 || pIdx >= list.size()) { outError = "Invalid pluginIndex"; return {}; }
            list[pIdx]->deleteFromParent();
            notifyMcpActivity(method, "Unloaded plugin " + juce::String(pIdx) + " from track " + juce::String(idx));
            return buildEditSnapshot();
        }

        if (method == "v3.setPluginBypass")
        {
            const int idx = getInt("trackIndex", -1);
            const int pIdx = getInt("pluginIndex", -1);
            const bool bypassed = getBool("bypassed", false);
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            auto list = tracks[idx]->pluginList.getPlugins();
            if (pIdx < 0 || pIdx >= list.size()) { outError = "Invalid pluginIndex"; return {}; }
            list[pIdx]->setEnabled(!bypassed);
            notifyMcpActivity(method, "Set bypass=" + juce::String(bypassed ? "true" : "false") + " on plugin " + juce::String(pIdx));
            return juce::var(true);
        }

        if (method == "v3.movePlugin")
        {
            const int idx = getInt("trackIndex", -1);
            const int fromIdx = getInt("fromIndex", -1);
            const int toIdx = getInt("toIndex", -1);
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            auto list = tracks[idx]->pluginList.getPlugins();
            if (fromIdx < 0 || fromIdx >= list.size() || toIdx < 0 || toIdx >= list.size())
            {
                outError = "Invalid plugin indices";
                return {};
            }
            if (auto p = list[fromIdx])
                tracks[idx]->pluginList.insertPlugin(p, toIdx, nullptr);
            notifyMcpActivity(method, "Moved plugin " + juce::String(fromIdx) + " -> " + juce::String(toIdx));
            return buildEditSnapshot();
        }

        if (method == "v3.getPluginParams")
        {
            const int idx = getInt("trackIndex", -1);
            const int pIdx = getInt("pluginIndex", 0);
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            auto list = tracks[idx]->pluginList.getPlugins();
            if (pIdx < 0 || pIdx >= list.size()) { outError = "Invalid pluginIndex"; return {}; }
            juce::Array<juce::var> paramsOut;
            for (auto* ap : list[pIdx]->getAutomatableParameters())
            {
                auto* po = new juce::DynamicObject();
                po->setProperty("id", ap->paramID);
                po->setProperty("name", ap->getParameterName());
                po->setProperty("value", ap->getCurrentValue());
                po->setProperty("min", ap->valueRange.start);
                po->setProperty("max", ap->valueRange.end);
                po->setProperty("label", ap->getCurrentValueAsString());
                paramsOut.add(juce::var(po));
            }
            return juce::var(paramsOut);
        }

        if (method == "v3.setPluginParam")
        {
            const int idx = getInt("trackIndex", -1);
            const int pIdx = getInt("pluginIndex", 0);
            const auto paramId = getStr("paramId");
            const float val = static_cast<float>(getDbl("value", 0.0));
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            auto list = tracks[idx]->pluginList.getPlugins();
            if (pIdx < 0 || pIdx >= list.size()) { outError = "Invalid pluginIndex"; return {}; }
            if (auto ap = list[pIdx]->getAutomatableParameterByID(paramId))
            {
                ap->setParameter(val, juce::sendNotificationSync);
                notifyMcpActivity(method, "Set " + paramId + "=" + juce::String(val, 3));
                return juce::var(true);
            }
            outError = "Parameter not found: " + paramId;
            return {};
        }

        if (method == "v3.setAutomationPoint")
        {
            const int idx = getInt("trackIndex", -1);
            const int pIdx = getInt("pluginIndex", 0);
            const auto paramId = getStr("paramId");
            const double beat = std::max(0.0, getDbl("beat", 0.0));
            const float val = static_cast<float>(getDbl("value", 0.5));
            if (idx < 0 || idx >= tracks.size()) { outError = "Invalid trackIndex"; return {}; }
            auto list = tracks[idx]->pluginList.getPlugins();
            if (pIdx < 0 || pIdx >= list.size()) { outError = "Invalid pluginIndex"; return {}; }
            if (auto ap = list[pIdx]->getAutomatableParameterByID(paramId))
            {
                const auto t = edit->tempoSequence.toTime(te::BeatPosition::fromBeats(beat));
                ap->getCurve().addPoint(t, val, 0.0f, &edit->getUndoManager());
                notifyMcpActivity(method, "Added automation point on " + paramId);
                return juce::var(true);
            }
            outError = "Parameter not found: " + paramId;
            return {};
        }

        if (method == "v3.looperGetState")
        {
            juce::Array<juce::var> slots;
            if (auto* lp = findMasterLooper())
            {
                for (const auto& s : lp->getLooper().getSlotsState())
                {
                    auto* so = new juce::DynamicObject();
                    so->setProperty("index", s.index);
                    so->setProperty("state", s.state);
                    so->setProperty("volume", static_cast<double>(s.volume));
                    so->setProperty("lengthSamples", s.lengthSamples);
                    so->setProperty("rate", static_cast<double>(s.rate));
                    so->setProperty("reversed", s.reversed);
                    so->setProperty("muted", s.muted);
                    slots.add(juce::var(so));
                }
            }
            return juce::var(slots);
        }

        if (method == "v3.looperAction")
        {
            if (auto* lp = findMasterLooper())
            {
                lp->getLooper().setSlotAction(getInt("slotIndex", 0), getStr("action").toStdString());
                notifyMcpActivity(method, "Looper slot " + juce::String(getInt("slotIndex", 0)) + " -> " + getStr("action"));
                return juce::var(true);
            }
            outError = "Master looper not found";
            return {};
        }

        if (method == "v3.looperVolume")
        {
            if (auto* lp = findMasterLooper())
            {
                lp->getLooper().setSlotVolume(getInt("slotIndex", 0), static_cast<float>(getDbl("volume", 1.0)));
                notifyMcpActivity(method, "Looper slot volume updated");
                return juce::var(true);
            }
            outError = "Master looper not found";
            return {};
        }

        if (method == "v3.looperRetroGrab")
        {
            if (auto* lp = findMasterLooper())
            {
                const double curBpm = edit->tempoSequence.getTempos()[0]->getBpm();
                const bool ok = lp->getLooper().retroGrabBars(getInt("slotIndex", 0), getInt("bars", 4), curBpm);
                notifyMcpActivity(method, "Looper retro-grabbed " + juce::String(getInt("bars", 4)) + " bars");
                return juce::var(ok);
            }
            outError = "Master looper not found";
            return {};
        }

        if (method == "v3.undo")
        {
            const bool ok = edit->getUndoManager().undo();
            notifyMcpActivity(method, "Undo");
            return juce::var(ok);
        }

        if (method == "v3.redo")
        {
            const bool ok = edit->getUndoManager().redo();
            notifyMcpActivity(method, "Redo");
            return juce::var(ok);
        }

        if (method == "v3.saveEdit")
        {
            const auto pathStr = getStr("filePath");
            const juce::File target = pathStr.isNotEmpty() ? juce::File(pathStr) : sessionFile;
            edit->flushState();
            auto xml = edit->state.createXml();
            const bool ok = xml != nullptr && xml->writeTo(target);
            notifyMcpActivity(method, "Saved edit to " + target.getFileName());
            return juce::var(ok);
        }

        if (method == "v3.renderWav")
        {
            const auto outPath = getStr("outputPath");
            juce::File outFile = outPath.isNotEmpty()
                ? juce::File(outPath)
                : juce::File::getSpecialLocation(juce::File::userDocumentsDirectory)
                      .getChildFile("NeuroMod_v3_MCP_Render.wav");
            const double durSec = std::max(1.0, getDbl("durationSeconds", 60.0));
            te::Renderer::Parameters rp(*edit);
            rp.destFile = outFile;
            rp.audioFormat = engine.getAudioFileFormatManager().getWavFormat();
            rp.time = { te::TimePosition::fromSeconds(0.0), te::TimePosition::fromSeconds(durSec) };
            const juce::File rendered = te::Renderer::renderToFile("MCP Render", rp);
            const bool ok = rendered.existsAsFile();
            notifyMcpActivity(method, "Rendered WAV to " + outFile.getFileName());
            auto* res = new juce::DynamicObject();
            res->setProperty("success", ok);
            res->setProperty("outputPath", outFile.getFullPathName());
            return juce::var(res);
        }

        outError = "Unknown NeuroMod v3 MCP method: " + method;
        return {};
    }

    std::pair<juce::Array<juce::var>, juce::Array<juce::var>> computeWaveformPeaksStereo(const juce::File& file, int numBins = 512) const
    {
        const int bins = std::clamp(numBins, 32, 512);
        const juce::String modTag = file.existsAsFile() ? juce::String(file.getLastModificationTime().toMilliseconds()) : "0";
        const juce::String keyL = file.getFullPathName() + ":" + modTag + ":" + juce::String(bins) + ":L";
        const juce::String keyR = file.getFullPathName() + ":" + modTag + ":" + juce::String(bins) + ":R";
        {
            const juce::ScopedLock sl(peakCacheLock);
            auto itL = waveformPeakCache.find(keyL);
            if (itL != waveformPeakCache.end())
            {
                auto itR = waveformPeakCache.find(keyR);
                return { itL->second, itR != waveformPeakCache.end() ? itR->second : juce::Array<juce::var>() };
            }
        }

        juce::Array<juce::var> peaksL;
        juce::Array<juce::var> peaksR;
        if (file.existsAsFile())
        {
            std::unique_ptr<juce::AudioFormatReader> reader(
                engine.getAudioFileFormatManager().readFormatManager.createReaderFor(file));
            if (reader != nullptr && reader->lengthInSamples > 0)
            {
                const int64_t totalSamples = reader->lengthInSamples;
                const int64_t samplesPerBin = std::max<int64_t>(1, totalSamples / bins);
                const int numCh = static_cast<int>(std::min<unsigned int>(2u, reader->numChannels));
                constexpr int kBlock = 16384;
                juce::AudioBuffer<float> tmp(numCh, kBlock);
                std::vector<float> binMaxL(static_cast<size_t>(bins), 0.0f);
                std::vector<float> binMaxR(static_cast<size_t>(bins), 0.0f);

                const int64_t maxFullRead = 10 * 1000 * 1000;
                if (totalSamples <= maxFullRead)
                {
                    int64_t pos = 0;
                    while (pos < totalSamples)
                    {
                        const int toRead = static_cast<int>(std::min<int64_t>(kBlock, totalSamples - pos));
                        if (!reader->read(&tmp, 0, toRead, pos, true, numCh > 1))
                            break;
                        const int bStart = static_cast<int>(std::min<int64_t>(bins - 1, pos / samplesPerBin));
                        const int bEnd = static_cast<int>(std::min<int64_t>(bins - 1, (pos + toRead - 1) / samplesPerBin));
                        if (bStart == bEnd)
                        {
                            binMaxL[static_cast<size_t>(bStart)] = std::max(binMaxL[static_cast<size_t>(bStart)], tmp.getMagnitude(0, 0, toRead));
                            if (numCh > 1)
                                binMaxR[static_cast<size_t>(bStart)] = std::max(binMaxR[static_cast<size_t>(bStart)], tmp.getMagnitude(1, 0, toRead));
                        }
                        else
                        {
                            for (int s = 0; s < toRead; s += 4)
                            {
                                const int bIdx = static_cast<int>(std::min<int64_t>(bins - 1, (pos + s) / samplesPerBin));
                                const float vL = std::abs(tmp.getSample(0, s));
                                if (vL > binMaxL[static_cast<size_t>(bIdx)])
                                    binMaxL[static_cast<size_t>(bIdx)] = vL;
                                if (numCh > 1)
                                {
                                    const float vR = std::abs(tmp.getSample(1, s));
                                    if (vR > binMaxR[static_cast<size_t>(bIdx)])
                                        binMaxR[static_cast<size_t>(bIdx)] = vR;
                                }
                            }
                        }
                        pos += toRead;
                    }
                }
                else
                {
                    const int chunkLen = static_cast<int>(std::min<int64_t>(samplesPerBin, 2048));
                    for (int b = 0; b < bins; ++b)
                    {
                        const int64_t pos = static_cast<int64_t>(b) * samplesPerBin;
                        const int toRead = static_cast<int>(std::min<int64_t>(chunkLen, totalSamples - pos));
                        if (toRead > 0 && reader->read(&tmp, 0, toRead, pos, true, numCh > 1))
                        {
                            binMaxL[static_cast<size_t>(b)] = tmp.getMagnitude(0, 0, toRead);
                            if (numCh > 1)
                                binMaxR[static_cast<size_t>(b)] = tmp.getMagnitude(1, 0, toRead);
                        }
                    }
                }

                for (int b = 0; b < bins; ++b)
                {
                    peaksL.add(static_cast<double>(std::round(std::min(1.0f, binMaxL[static_cast<size_t>(b)]) * 1000.0f) / 1000.0f));
                    if (numCh > 1)
                        peaksR.add(static_cast<double>(std::round(std::min(1.0f, binMaxR[static_cast<size_t>(b)]) * 1000.0f) / 1000.0f));
                }
            }
        }

        if (peaksL.size() > 0)
        {
            const juce::ScopedLock sl(peakCacheLock);
            waveformPeakCache[keyL] = peaksL;
            if (peaksR.size() > 0)
                waveformPeakCache[keyR] = peaksR;
        }
        return { peaksL, peaksR };
    }

    juce::Array<juce::var> computeWaveformPeaks(const juce::File& file, int numBins = 256) const
    {
        return computeWaveformPeaksStereo(file, numBins).first;
    }

    static bool isAuxReturnTrack(const te::AudioTrack* tr)
    {
        if (tr == nullptr) return false;
        for (auto* p : tr->pluginList.getPlugins())
            if (dynamic_cast<const te::AuxReturnPlugin*>(p) != nullptr)
                return true;
        return false;
    }

    juce::Array<te::AudioTrack*> getUserAudioTracks() const
    {
        juce::Array<te::AudioTrack*> out;
        if (!edit) return out;
        for (auto* tr : te::getAudioTracks(*edit))
            if (!isAuxReturnTrack(tr))
                out.add(tr);
        return out;
    }

    void ensureUserAudioTrackCount(int requiredCount)
    {
        if (!edit) return;
        while (getUserAudioTracks().size() < requiredCount)
            edit->ensureNumberOfAudioTracks(te::getAudioTracks(*edit).size() + 1);
    }

    bool ensureAuxReturnBus(int busNum)
    {
        if (!edit || busNum < 0 || busNum > 3) return false;
        for (auto* tr : te::getAudioTracks(*edit))
        {
            for (auto* p : tr->pluginList.getPlugins())
            {
                if (auto* ret = dynamic_cast<te::AuxReturnPlugin*>(p))
                    if (ret->busNumber == busNum)
                    {
                        tr->setSoloIsolate(true);
                        return false;
                    }
            }
        }
        const int idx = te::getAudioTracks(*edit).size();
        edit->ensureNumberOfAudioTracks(idx + 1);
        auto tracks = te::getAudioTracks(*edit);
        if (idx >= tracks.size()) return false;
        auto* auxTr = tracks[idx];
        static const char* kAuxNames[4] = { "Aux 1: Crush", "Aux 2: Reverb", "Aux 3: Delay", "Aux 4: Glue" };
        const char* kAuxFx[4] = {
            te::CompressorPlugin::xmlTypeName,
            te::ReverbPlugin::xmlTypeName,
            te::DelayPlugin::xmlTypeName,
            te::CompressorPlugin::xmlTypeName
        };
        auxTr->setName(kAuxNames[busNum]);
        auxTr->setMute(false);
        auxTr->setSoloIsolate(true);
        if (auto* vp = auxTr->getVolumePlugin())
            vp->setVolumeDb(0.0f);
        if (auto retPlug = edit->getPluginCache().createNewPlugin(te::AuxReturnPlugin::xmlTypeName, {}))
        {
            if (auto* r = dynamic_cast<te::AuxReturnPlugin*>(retPlug.get()))
                r->busNumber = busNum;
            auxTr->pluginList.insertPlugin(retPlug, 0, nullptr);
        }
        if (auto fxPlug = edit->getPluginCache().createNewPlugin(kAuxFx[busNum], {}))
        {
            if (auto* rev = dynamic_cast<te::ReverbPlugin*>(fxPlug.get()))
            {
                rev->setWet(0.95f);
                rev->setDry(0.0f);
                rev->setRoomSize(0.75f);
                rev->setDamp(0.35f);
            }
            else if (auto* dly = dynamic_cast<te::DelayPlugin*>(fxPlug.get()))
            {
                dly->mixValue = 0.85f;
                dly->feedbackValue = -6.0f;
                dly->lengthMs = 345;
            }
            auxTr->pluginList.insertPlugin(fxPlug, 1, nullptr);
        }
        return true;
    }

    te::Engine engine;
    juce::dsp::FFT masterTelemetryFft{8};
    DSGNRG::Core::ProjectWorkspaceManager workspace;
    juce::File sessionFile;
    mutable juce::CriticalSection peakCacheLock;
    mutable std::unordered_map<juce::String, juce::Array<juce::var>> waveformPeakCache;
    std::unique_ptr<te::Edit> edit;
    std::unique_ptr<juce::WebBrowserComponent> webView;
    std::unique_ptr<NeuroModV3::NeuroModV3McpBridge> mcpBridge;
    std::unique_ptr<juce::FileChooser> fileChooser;
    juce::StringArray pluginScanPaths {
        "C:\\Program Files\\Common Files\\VST3",
        "C:\\Program Files\\Common Files\\LV2",
        "C:\\Program Files\\VSTPlugins",
        "C:\\Program Files\\Steinberg\\VstPlugins"
    };
    juce::File knownPluginsCacheFile;
    std::thread scanThread;
    juce::CriticalSection scanMutex;
    juce::CriticalSection knownPluginsLock;
    juce::String scanCurrentFile;
    std::atomic<bool> scanActive{false};
    std::atomic<bool> scanCancelled{false};
    std::atomic<int> scanCurrentIdx{0};
    std::atomic<int> scanTotalFiles{0};
    std::atomic<int> scanFailedCount{0};
    mutable std::unordered_map<juce::String, std::unique_ptr<te::LevelMeasurer::Client>> meterClients;
    bool snapshotDirty{false};
    bool wasTimerPlaying{false};
    std::atomic<uint64_t> transportOpGen{0};
    bool wasResampleCapturing{false};
    double prevRecBeat{0.0};
    juce::StringArray sessionRecordedClipIds;
    bool masterMonitorMono{false};
};

class NeuroModV3Application : public juce::JUCEApplication
{
public:
    const juce::String getApplicationName() override { return juce::String(ProjectInfo::projectName) + " (Tracktion Engine)"; }
    const juce::String getApplicationVersion() override { return juce::String(ProjectInfo::versionString); }

    void initialise(const juce::String&) override
    {
        mainWindow = std::make_unique<MainWindow>(getApplicationName());
    }

    void shutdown() override { mainWindow.reset(); }

private:
    class MainWindow : public juce::DocumentWindow
    {
    public:
        explicit MainWindow(const juce::String& name)
            : DocumentWindow(name, juce::Colour(0xff07060a), DocumentWindow::allButtons)
        {
            setUsingNativeTitleBar(true);
            setContentOwned(new NeuroModV3MainComponent(), true);
            setResizable(true, true);
            centreWithSize(getWidth(), getHeight());
            setVisible(true);
        }
        void closeButtonPressed() override { JUCEApplication::getInstance()->systemRequestedQuit(); }
    };

    std::unique_ptr<MainWindow> mainWindow;
};

START_JUCE_APPLICATION(NeuroModV3Application)
