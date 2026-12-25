#pragma once

#include <JuceHeader.h>
#include <array>
#include <cstdint>

namespace DSGNRG::Core
{

/**
 * ARCH-P12-001: Immutable RT Audio Routing & Mixer Snapshot compiled off the audio thread
 * from ProjectDocument (Layer 1) and swapped into processBlock() via ShadowCopySlot (Layer 2).
 */
struct RoutingShadowSnapshot
{
    uint16_t muteMask = 0;
    uint16_t soloMask = 0;
    float masterGain = 1.0f;
    bool monoMonitor = false;
    bool transportPlaying = false;
    double bpm = 174.0;
    bool loopEnabled = false;
    double loopStartBeats = 0.0;
    double loopEndBeats = 16.0;
    std::array<float, 8> trackVolumes{ 0.85f, 0.85f, 0.85f, 0.85f, 0.85f, 0.85f, 0.85f, 0.85f };
    std::array<float, 8> trackPans{ 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f };
};

/**
 * ARCH-P12-001: Layer 1 — Pure Headless Project Document (Single Source of Truth).
 *
 * Strictly ZERO GUI headers (<juce_gui_basics> is never included here).
 * Holds the authoritative DAW state inside a juce::ValueTree backed by juce::UndoManager:
 *  - Transport (playing, bpm, loopEnabled, loopStartBeats, loopEndBeats, positionBeats)
 *  - Routing   (masterGain, monoMonitor)
 *  - Tracks    (8 discrete channels: id, name, channel, mute, solo, volume, pan, notes)
 *
 * UI (Layer 3) mutates state strictly via dispatchCommand(type, payload).
 * Headless Audio Engine (Layer 2) listens via ValueTree::Listener and compiles Shadow Copies.
 */
class ProjectDocument
{
public:
    static inline const juce::Identifier ID_PROJECT   { "NeuroModProject" };
    static inline const juce::Identifier ID_TRANSPORT { "Transport" };
    static inline const juce::Identifier ID_ROUTING   { "Routing" };
    static inline const juce::Identifier ID_TRACKS    { "Tracks" };
    static inline const juce::Identifier ID_TRACK     { "Track" };
    static inline const juce::Identifier ID_NOTE      { "Note" };

    ProjectDocument()
        : root(ID_PROJECT)
    {
        initializeDefaultTree();
    }

    juce::ValueTree& getRoot() noexcept { return root; }
    const juce::ValueTree& getRoot() const noexcept { return root; }
    juce::UndoManager& getUndoManager() noexcept { return undoManager; }

    void addListener(juce::ValueTree::Listener* l)    { root.addListener(l); }
    void removeListener(juce::ValueTree::Listener* l) { root.removeListener(l); }

    bool undo() { return undoManager.undo(); }
    bool redo() { return undoManager.redo(); }
    bool canUndo() const { return undoManager.canUndo(); }
    bool canRedo() const { return undoManager.canRedo(); }

    /**
     * Single unidirectional UI -> Document command dispatcher.
     * Every mutation is recorded in juce::UndoManager (except ephemeral transport play/pause).
     */
    bool dispatchCommand(const juce::String& type, const juce::var& payload)
    {
        auto transport = root.getChildWithName(ID_TRANSPORT);
        auto routing   = root.getChildWithName(ID_ROUTING);
        auto tracks    = root.getChildWithName(ID_TRACKS);

        if (type == "transport.play")
        {
            if (payload.hasProperty("bpm"))
                transport.setProperty("bpm", juce::jlimit(40.0, 260.0, static_cast<double>(payload["bpm"])), nullptr);
            if (payload.hasProperty("positionBeats"))
                transport.setProperty("positionBeats", std::max(0.0, static_cast<double>(payload["positionBeats"])), nullptr);
            transport.setProperty("playing", true, nullptr);
            return true;
        }
        if (type == "transport.pause")
        {
            if (payload.hasProperty("positionBeats"))
                transport.setProperty("positionBeats", std::max(0.0, static_cast<double>(payload["positionBeats"])), nullptr);
            transport.setProperty("playing", false, nullptr);
            return true;
        }
        if (type == "transport.stop")
        {
            transport.setProperty("playing", false, nullptr);
            transport.setProperty("positionBeats", 0.0, nullptr);
            return true;
        }
        if (type == "transport.setBpm")
        {
            const double bpm = juce::jlimit(40.0, 260.0, static_cast<double>(payload["bpm"]));
            undoManager.beginNewTransaction("Set BPM");
            transport.setProperty("bpm", bpm, &undoManager);
            return true;
        }
        if (type == "transport.setLoop")
        {
            undoManager.beginNewTransaction("Set Loop");
            if (payload.hasProperty("enabled"))
                transport.setProperty("loopEnabled", static_cast<bool>(payload["enabled"]), &undoManager);
            if (payload.hasProperty("startBeats"))
                transport.setProperty("loopStartBeats", std::max(0.0, static_cast<double>(payload["startBeats"])), &undoManager);
            if (payload.hasProperty("endBeats"))
                transport.setProperty("loopEndBeats", std::max(1.0, static_cast<double>(payload["endBeats"])), &undoManager);
            return true;
        }
        if (type == "routing.setMaster")
        {
            undoManager.beginNewTransaction("Master Routing");
            if (payload.hasProperty("masterGain"))
                routing.setProperty("masterGain", juce::jlimit(0.0, 2.0, static_cast<double>(payload["masterGain"])), &undoManager);
            if (payload.hasProperty("monoMonitor"))
                routing.setProperty("monoMonitor", static_cast<bool>(payload["monoMonitor"]), &undoManager);
            return true;
        }
        if (type == "track.setParams")
        {
            const int idx = static_cast<int>(payload["trackIndex"]);
            if (idx < 0 || idx >= tracks.getNumChildren())
                return false;
            auto trk = tracks.getChild(idx);
            undoManager.beginNewTransaction("Edit Track Params");
            if (payload.hasProperty("mute"))
                trk.setProperty("mute", static_cast<bool>(payload["mute"]), &undoManager);
            if (payload.hasProperty("solo"))
                trk.setProperty("solo", static_cast<bool>(payload["solo"]), &undoManager);
            if (payload.hasProperty("volume"))
                trk.setProperty("volume", juce::jlimit(0.0, 1.5, static_cast<double>(payload["volume"])), &undoManager);
            if (payload.hasProperty("pan"))
                trk.setProperty("pan", juce::jlimit(-1.0, 1.0, static_cast<double>(payload["pan"])), &undoManager);
            return true;
        }
        if (type == "track.setNotes")
        {
            const int idx = static_cast<int>(payload["trackIndex"]);
            if (idx < 0 || idx >= tracks.getNumChildren())
                return false;
            auto trk = tracks.getChild(idx);
            undoManager.beginNewTransaction("Edit Track Notes");
            trk.removeAllChildren(&undoManager);
            if (auto* arr = payload["notes"].getArray())
            {
                for (const auto& n : *arr)
                {
                    juce::ValueTree noteNode(ID_NOTE);
                    noteNode.setProperty("pitch", juce::jlimit(0, 127, static_cast<int>(n["note"])), nullptr);
                    noteNode.setProperty("start", std::max(0.0, static_cast<double>(n["start"])), nullptr);
                    noteNode.setProperty("duration", std::max(0.05, static_cast<double>(n["duration"])), nullptr);
                    noteNode.setProperty("velocity", juce::jlimit(1, 127, static_cast<int>(n["velocity"])), nullptr);
                    trk.addChild(noteNode, -1, &undoManager);
                }
            }
            return true;
        }

        return false;
    }

    /** Compiles an immutable Layer 2 RoutingShadowSnapshot on the Message/Background thread. */
    RoutingShadowSnapshot compileRoutingSnapshot() const
    {
        RoutingShadowSnapshot snap;
        const auto transport = root.getChildWithName(ID_TRANSPORT);
        const auto routing   = root.getChildWithName(ID_ROUTING);
        const auto tracks    = root.getChildWithName(ID_TRACKS);

        snap.transportPlaying = static_cast<bool>(transport.getProperty("playing", false));
        snap.bpm              = static_cast<double>(transport.getProperty("bpm", 174.0));
        snap.loopEnabled      = static_cast<bool>(transport.getProperty("loopEnabled", false));
        snap.loopStartBeats   = static_cast<double>(transport.getProperty("loopStartBeats", 0.0));
        snap.loopEndBeats     = static_cast<double>(transport.getProperty("loopEndBeats", 16.0));
        snap.masterGain       = static_cast<float>(static_cast<double>(routing.getProperty("masterGain", 1.0)));
        snap.monoMonitor      = static_cast<bool>(routing.getProperty("monoMonitor", false));

        uint16_t muteMask = 0;
        uint16_t soloMask = 0;
        const int count = std::min(8, tracks.getNumChildren());
        for (int i = 0; i < count; ++i)
        {
            const auto trk = tracks.getChild(i);
            const int ch = static_cast<int>(trk.getProperty("channel", i + 1));
            const bool isMuted = static_cast<bool>(trk.getProperty("mute", false));
            const bool isSolo  = static_cast<bool>(trk.getProperty("solo", false));
            if (ch >= 1 && ch <= 16)
            {
                const uint16_t bit = static_cast<uint16_t>(1u << (ch - 1));
                if (isMuted) muteMask |= bit;
                if (isSolo)  soloMask |= bit;
            }
            snap.trackVolumes[static_cast<size_t>(i)] = static_cast<float>(static_cast<double>(trk.getProperty("volume", 0.85)));
            snap.trackPans[static_cast<size_t>(i)]    = static_cast<float>(static_cast<double>(trk.getProperty("pan", 0.0)));
        }
        snap.muteMask = muteMask;
        snap.soloMask = soloMask;
        return snap;
    }

    /** Produces a passive JSON projection for Layer 3 UI. */
    juce::var toJsonVar() const
    {
        juce::DynamicObject::Ptr out = new juce::DynamicObject();
        const auto transport = root.getChildWithName(ID_TRANSPORT);
        const auto routing   = root.getChildWithName(ID_ROUTING);
        const auto tracks    = root.getChildWithName(ID_TRACKS);

        juce::DynamicObject::Ptr tObj = new juce::DynamicObject();
        tObj->setProperty("playing", static_cast<bool>(transport.getProperty("playing", false)));
        tObj->setProperty("bpm", static_cast<double>(transport.getProperty("bpm", 174.0)));
        tObj->setProperty("loopEnabled", static_cast<bool>(transport.getProperty("loopEnabled", false)));
        tObj->setProperty("loopStartBeats", static_cast<double>(transport.getProperty("loopStartBeats", 0.0)));
        tObj->setProperty("loopEndBeats", static_cast<double>(transport.getProperty("loopEndBeats", 16.0)));
        tObj->setProperty("positionBeats", static_cast<double>(transport.getProperty("positionBeats", 0.0)));
        out->setProperty("transport", juce::var(tObj.get()));

        juce::DynamicObject::Ptr rObj = new juce::DynamicObject();
        rObj->setProperty("masterGain", static_cast<double>(routing.getProperty("masterGain", 1.0)));
        rObj->setProperty("monoMonitor", static_cast<bool>(routing.getProperty("monoMonitor", false)));
        out->setProperty("routing", juce::var(rObj.get()));

        juce::Array<juce::var> tracksArr;
        for (int i = 0; i < tracks.getNumChildren(); ++i)
        {
            const auto trk = tracks.getChild(i);
            juce::DynamicObject::Ptr trkObj = new juce::DynamicObject();
            trkObj->setProperty("index", i);
            trkObj->setProperty("name", trk.getProperty("name").toString());
            trkObj->setProperty("channel", static_cast<int>(trk.getProperty("channel", 1)));
            trkObj->setProperty("mute", static_cast<bool>(trk.getProperty("mute", false)));
            trkObj->setProperty("solo", static_cast<bool>(trk.getProperty("solo", false)));
            trkObj->setProperty("volume", static_cast<double>(trk.getProperty("volume", 0.85)));
            trkObj->setProperty("pan", static_cast<double>(trk.getProperty("pan", 0.0)));
            trkObj->setProperty("noteCount", trk.getNumChildren());
            tracksArr.add(juce::var(trkObj.get()));
        }
        out->setProperty("tracks", tracksArr);
        out->setProperty("canUndo", canUndo());
        out->setProperty("canRedo", canRedo());
        return juce::var(out.get());
    }

    juce::String toXmlString() const
    {
        if (auto xml = root.createXml())
            return xml->toString();
        return {};
    }

private:
    void initializeDefaultTree()
    {
        juce::ValueTree transport(ID_TRANSPORT);
        transport.setProperty("playing", false, nullptr);
        transport.setProperty("bpm", 174.0, nullptr);
        transport.setProperty("loopEnabled", false, nullptr);
        transport.setProperty("loopStartBeats", 0.0, nullptr);
        transport.setProperty("loopEndBeats", 16.0, nullptr);
        transport.setProperty("positionBeats", 0.0, nullptr);
        root.addChild(transport, -1, nullptr);

        juce::ValueTree routing(ID_ROUTING);
        routing.setProperty("masterGain", 1.0, nullptr);
        routing.setProperty("monoMonitor", false, nullptr);
        root.addChild(routing, -1, nullptr);

        juce::ValueTree tracks(ID_TRACKS);
        struct DefaultTrackSpec { const char* name; int channel; };
        static constexpr DefaultTrackSpec kDefaults[8] = {
            { "Kick",    10 },
            { "Snare",   11 },
            { "Breaks",  12 },
            { "Sub 808",  1 },
            { "Reese",    2 },
            { "Pads",     3 },
            { "Leads",    4 },
            { "FX",       5 }
        };
        for (int i = 0; i < 8; ++i)
        {
            juce::ValueTree trk(ID_TRACK);
            trk.setProperty("name", kDefaults[i].name, nullptr);
            trk.setProperty("channel", kDefaults[i].channel, nullptr);
            trk.setProperty("mute", false, nullptr);
            trk.setProperty("solo", false, nullptr);
            trk.setProperty("volume", 0.85, nullptr);
            trk.setProperty("pan", 0.0, nullptr);
            tracks.addChild(trk, -1, nullptr);
        }
        root.addChild(tracks, -1, nullptr);
    }

    juce::ValueTree root;
    juce::UndoManager undoManager;
};

} // namespace DSGNRG::Core
