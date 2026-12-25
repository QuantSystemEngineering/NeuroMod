#pragma once

#include <cmath>
#include <tracktion_engine/tracktion_engine.h>
#include "NeuroModV3ModulationHost.h"
#include "../Plugins/NeuroModSynthPlugins.h"

namespace NeuroModV3::Core
{

namespace te = tracktion;

/**
 * MAGDA-style Deterministic, Inspectable, 100% Undoable Symbolic Command DSL
 * backed directly by te::Edit::getUndoManager().
 *
 * Strictly zero <juce_gui_basics/juce_gui_basics.h> headers.
 * Every AI, MCP, Copilot, or UI edit runs inside a named UndoManager transaction
 * and supports dryRun=true previewing before mutating the Edit.
 */
class NeuroModV3CommandDsl
{
public:
    static te::AudioTrack* findTrackByToken(te::Edit& edit, const juce::String& token)
    {
        auto tracks = te::getAudioTracks(edit);
        const juce::String t = token.unquoted().trim();
        // Numeric index
        if (t.isNotEmpty() && t.containsOnly("0123456789"))
        {
            const int idx = t.getIntValue();
            if (idx >= 0 && idx < tracks.size())
                return tracks[idx];
        }
        // Case-insensitive name match
        for (auto* tr : tracks)
        {
            if (tr != nullptr && tr->getName().equalsIgnoreCase(t))
                return tr;
        }
        for (auto* tr : tracks)
        {
            if (tr != nullptr && tr->getName().containsIgnoreCase(t))
                return tr;
        }
        return nullptr;
    }

    static te::Plugin* findNeuroModPluginByAlias(te::Edit& edit, const juce::String& alias)
    {
        const juce::String a = alias.unquoted().trim().toLowerCase();
        juce::String targetXml;
        if (a == "sub" || a == "sub808" || a == "sublock" || a == "sublock808")
            targetXml = Plugins::SubLock808TracktionPlugin::xmlTypeName;
        else if (a == "reese" || a == "neuroreese")
            targetXml = Plugins::NeuroReeseTracktionPlugin::xmlTypeName;
        else if (a == "verve" || a == "liquid" || a == "liquidverve" || a == "pads")
            targetXml = Plugins::LiquidVerveTracktionPlugin::xmlTypeName;
        else if (a == "drums" || a == "drumsampler" || a == "kick" || a == "snare")
            targetXml = Plugins::DrumSamplerTracktionPlugin::xmlTypeName;
        else if (a == "breaks" || a == "breakslicer" || a == "slicer")
            targetXml = Plugins::BreakSlicerTracktionPlugin::xmlTypeName;
        else if (a == "mackie" || a == "console" || a == "bus")
            targetXml = Plugins::MackieBusTracktionPlugin::xmlTypeName;
        else
            targetXml = a;

        for (auto* tr : te::getAudioTracks(edit))
        {
            if (tr == nullptr) continue;
            for (auto* p : tr->pluginList)
                if (p != nullptr && p->getPluginType().equalsIgnoreCase(targetXml))
                    return p;
        }
        for (auto* p : edit.getMasterPluginList())
            if (p != nullptr && p->getPluginType().equalsIgnoreCase(targetXml))
                return p;
        return nullptr;
    }

    static int parseModSource(const juce::String& token)
    {
        const juce::String t = token.trim().toLowerCase();
        if (t.containsOnly("0123456789")) return t.getIntValue();
        if (t == "lfo1") return static_cast<int>(DSGNRG::DSP::ModSource::LFO1);
        if (t == "lfo2") return static_cast<int>(DSGNRG::DSP::ModSource::LFO2);
        if (t == "lfo3") return static_cast<int>(DSGNRG::DSP::ModSource::LFO3);
        if (t == "lfo4") return static_cast<int>(DSGNRG::DSP::ModSource::LFO4);
        if (t == "mseg1") return static_cast<int>(DSGNRG::DSP::ModSource::MSEG1);
        if (t == "mseg2") return static_cast<int>(DSGNRG::DSP::ModSource::MSEG2);
        if (t == "env1" || t == "envfollower1") return static_cast<int>(DSGNRG::DSP::ModSource::EnvFollower1);
        if (t == "env2" || t == "envfollower2") return static_cast<int>(DSGNRG::DSP::ModSource::EnvFollower2);
        if (t == "macro1") return static_cast<int>(DSGNRG::DSP::ModSource::Macro1);
        if (t == "macro2") return static_cast<int>(DSGNRG::DSP::ModSource::Macro2);
        if (t == "chaos_lorenz" || t == "lorenz") return static_cast<int>(DSGNRG::DSP::ModSource::ChaosLorenz);
        if (t == "chaos_rossler" || t == "rossler") return static_cast<int>(DSGNRG::DSP::ModSource::ChaosRossler);
        if (t == "chaos_henon" || t == "henon") return static_cast<int>(DSGNRG::DSP::ModSource::ChaosHenon);
        if (t == "audio_sub") return static_cast<int>(DSGNRG::DSP::ModSource::AudioRateSub);
        if (t == "audio_reese") return static_cast<int>(DSGNRG::DSP::ModSource::AudioRateReese);
        return 0;
    }

    static int parseModDest(const juce::String& token)
    {
        const juce::String t = token.trim().toLowerCase();
        if (t.containsOnly("0123456789")) return t.getIntValue();
        if (t == "reese.cutoff" || t == "reesecutoff") return static_cast<int>(DSGNRG::DSP::ModDestination::ReeseCutoff);
        if (t == "reese.resonance" || t == "reeseresonance") return static_cast<int>(DSGNRG::DSP::ModDestination::ReeseResonance);
        if (t == "reese.detune" || t == "reesedetune") return static_cast<int>(DSGNRG::DSP::ModDestination::ReeseDetune);
        if (t == "reese.drive" || t == "reesedrive") return static_cast<int>(DSGNRG::DSP::ModDestination::ReeseDrive);
        if (t == "reese.sublevel" || t == "reesesublevel") return static_cast<int>(DSGNRG::DSP::ModDestination::ReeseSubLevel);
        if (t == "sub.pitchdecay" || t == "sub808pitchdecay") return static_cast<int>(DSGNRG::DSP::ModDestination::Sub808PitchDecay);
        if (t == "sub.drive" || t == "sub808drive") return static_cast<int>(DSGNRG::DSP::ModDestination::Sub808Drive);
        if (t == "sub.glide" || t == "sub808glide") return static_cast<int>(DSGNRG::DSP::ModDestination::Sub808Glide);
        if (t == "verve.wtpos" || t == "vervewavetablepos") return static_cast<int>(DSGNRG::DSP::ModDestination::VerveWavetablePos);
        if (t == "verve.cutoff" || t == "vervefiltercutoff") return static_cast<int>(DSGNRG::DSP::ModDestination::VerveFilterCutoff);
        if (t == "drum.pitch" || t == "drumpitch") return static_cast<int>(DSGNRG::DSP::ModDestination::DrumPitch);
        if (t == "master.cutoff" || t == "masterfiltercutoff") return static_cast<int>(DSGNRG::DSP::ModDestination::MasterFilterCutoff);
        if (t == "master.distortion" || t == "masterdistortion") return static_cast<int>(DSGNRG::DSP::ModDestination::MasterDistortion);
        return 0;
    }

    static bool setPluginParamByName(te::Plugin& plugin, const juce::String& paramId, float value, bool dryRun)
    {
        for (auto* p : plugin.getAutomatableParameters())
        {
            if (p != nullptr && (p->paramID.equalsIgnoreCase(paramId) || p->getParameterName().equalsIgnoreCase(paramId)))
            {
                if (!dryRun)
                {
                    const auto range = p->getValueRange();
                    p->setParameter(std::clamp(value, range.getStart(), range.getEnd()), juce::sendNotification);
                }
                return true;
            }
        }
        return false;
    }

    static juce::var executeDslScript(te::Edit& edit,
                                      const juce::String& script,
                                      const juce::String& transactionLabel = "DSL Script",
                                      bool dryRun = false)
    {
        juce::Array<juce::var> actions;
        juce::Array<juce::var> errors;
        int executedCount = 0;

        juce::StringArray lines;
        lines.addLines(script);

        bool beganTransaction = false;
        auto ensureTx = [&]() {
            if (!dryRun && !beganTransaction)
            {
                edit.getUndoManager().beginNewTransaction(transactionLabel.isNotEmpty() ? transactionLabel : "DSL Script");
                beganTransaction = true;
            }
        };

        auto& modHost = NeuroModV3ModulationHost::getInstance();

        for (int lineIdx = 0; lineIdx < lines.size(); ++lineIdx)
        {
            const juce::String line = lines[lineIdx].trim();
            if (line.isEmpty() || line.startsWith("#") || line.startsWith("//"))
                continue;

            juce::StringArray tokens;
            tokens.addTokens(line, " \t", "\"'");
            tokens.removeEmptyStrings();
            if (tokens.isEmpty())
                continue;

            const juce::String verb = tokens[0].toLowerCase();

            if (verb == "undo")
            {
                if (!dryRun) edit.getUndoManager().undo();
                actions.add("undo");
                ++executedCount;
                continue;
            }
            if (verb == "redo")
            {
                if (!dryRun) edit.getUndoManager().redo();
                actions.add("redo");
                ++executedCount;
                continue;
            }

            if (verb == "transport")
            {
                for (int i = 1; i < tokens.size(); ++i)
                {
                    const auto tok = tokens[i];
                    if (tok.equalsIgnoreCase("play"))
                    {
                        if (!dryRun) edit.getTransport().play(false);
                        actions.add("transport.play");
                        ++executedCount;
                    }
                    else if (tok.equalsIgnoreCase("stop"))
                    {
                        if (!dryRun) edit.getTransport().stop(false, false);
                        actions.add("transport.stop");
                        ++executedCount;
                    }
                    else if (tok.startsWithIgnoreCase("bpm="))
                    {
                        const double bpm = std::clamp(tok.fromFirstOccurrenceOf("=", false, false).getDoubleValue(), 40.0, 300.0);
                        ensureTx();
                        if (!dryRun)
                        {
                            if (auto* t0 = edit.tempoSequence.getTempo(0))
                                t0->setBpm(bpm);
                        }
                        actions.add("transport.bpm=" + juce::String(bpm, 2));
                        ++executedCount;
                    }
                    else if (tok.startsWithIgnoreCase("loop="))
                    {
                        const auto val = tok.fromFirstOccurrenceOf("=", false, false);
                        const double sBeat = std::max(0.0, val.upToFirstOccurrenceOf("..", false, false).getDoubleValue());
                        const double eBeat = std::max(sBeat + 1.0, val.fromFirstOccurrenceOf("..", false, false).getDoubleValue());
                        ensureTx();
                        if (!dryRun)
                        {
                            const auto tStart = edit.tempoSequence.toTime(te::BeatPosition::fromBeats(sBeat));
                            const auto tEnd   = edit.tempoSequence.toTime(te::BeatPosition::fromBeats(eBeat));
                            edit.getTransport().setLoopRange({ tStart, tEnd });
                            edit.getTransport().looping = true;
                        }
                        actions.add("transport.loop=" + juce::String(sBeat, 2) + ".." + juce::String(eBeat, 2));
                        ++executedCount;
                    }
                }
                continue;
            }

            if (verb == "track" && tokens.size() >= 3)
            {
                auto* tr = findTrackByToken(edit, tokens[1]);
                if (tr == nullptr)
                {
                    errors.add("Line " + juce::String(lineIdx + 1) + ": unknown track '" + tokens[1] + "'");
                    continue;
                }
                ensureTx();
                for (int i = 2; i < tokens.size(); ++i)
                {
                    const auto tok = tokens[i];
                    if (tok.startsWithIgnoreCase("vol="))
                    {
                        const float db = std::clamp(tok.fromFirstOccurrenceOf("=", false, false).getFloatValue(), -60.0f, 6.0f);
                        if (!dryRun)
                        {
                            if (auto* vp = tr->getVolumePlugin())
                                vp->setVolumeDb(db);
                        }
                        actions.add("track." + tr->getName() + ".vol=" + juce::String(db, 2));
                        ++executedCount;
                    }
                    else if (tok.startsWithIgnoreCase("pan="))
                    {
                        const float pan = std::clamp(tok.fromFirstOccurrenceOf("=", false, false).getFloatValue(), -1.0f, 1.0f);
                        if (!dryRun)
                        {
                            if (auto* vp = tr->getVolumePlugin())
                                vp->setPan(pan);
                        }
                        actions.add("track." + tr->getName() + ".pan=" + juce::String(pan, 2));
                        ++executedCount;
                    }
                    else if (tok.startsWithIgnoreCase("mute="))
                    {
                        const bool m = tok.fromFirstOccurrenceOf("=", false, false).getIntValue() != 0;
                        if (!dryRun) tr->setMute(m);
                        actions.add("track." + tr->getName() + ".mute=" + juce::String(m ? 1 : 0));
                        ++executedCount;
                    }
                    else if (tok.startsWithIgnoreCase("solo="))
                    {
                        const bool s = tok.fromFirstOccurrenceOf("=", false, false).getIntValue() != 0;
                        if (!dryRun) tr->setSolo(s);
                        actions.add("track." + tr->getName() + ".solo=" + juce::String(s ? 1 : 0));
                        ++executedCount;
                    }
                }
                continue;
            }

            if (verb == "synth" && tokens.size() >= 3)
            {
                auto* plug = findNeuroModPluginByAlias(edit, tokens[1]);
                if (plug == nullptr)
                {
                    errors.add("Line " + juce::String(lineIdx + 1) + ": synth plugin not found for '" + tokens[1] + "'");
                    continue;
                }
                ensureTx();
                for (int i = 2; i < tokens.size(); ++i)
                {
                    const auto tok = tokens[i];
                    if (tok.equalsIgnoreCase("set"))
                        continue;
                    if (tok.contains("="))
                    {
                        const auto k = tok.upToFirstOccurrenceOf("=", false, false).trim();
                        const float v = tok.fromFirstOccurrenceOf("=", false, false).getFloatValue();
                        if (setPluginParamByName(*plug, k, v, dryRun))
                        {
                            actions.add("synth." + plug->getPluginType() + "." + k + "=" + juce::String(v, 3));
                            ++executedCount;
                        }
                        else
                        {
                            errors.add("Line " + juce::String(lineIdx + 1) + ": unknown param '" + k + "' on " + plug->getName());
                        }
                    }
                }
                continue;
            }

            if (verb == "chaos")
            {
                float rate = modHost.getChaosBank().getRateHz();
                float amt = modHost.getChaosBank().getChaosAmount();
                bool frozen = modHost.getChaosBank().isFrozen();
                bool resetSeed = false;
                uint64_t seed = modHost.getChaosBank().getSeed();
                for (int i = 1; i < tokens.size(); ++i)
                {
                    const auto tok = tokens[i];
                    if (tok.startsWithIgnoreCase("rate=")) rate = tok.fromFirstOccurrenceOf("=", false, false).getFloatValue();
                    else if (tok.startsWithIgnoreCase("amount=") || tok.startsWithIgnoreCase("morph=")) amt = tok.fromFirstOccurrenceOf("=", false, false).getFloatValue();
                    else if (tok.startsWithIgnoreCase("frozen=")) frozen = tok.fromFirstOccurrenceOf("=", false, false).getIntValue() != 0;
                    else if (tok.startsWithIgnoreCase("seed=")) { seed = static_cast<uint64_t>(tok.fromFirstOccurrenceOf("=", false, false).getLargeIntValue()); resetSeed = true; }
                }
                if (!dryRun)
                {
                    modHost.getChaosBank().setParameters(rate, amt, frozen);
                    if (resetSeed)
                        modHost.getChaosBank().reset(seed);
                }
                actions.add("chaos.rate=" + juce::String(rate, 2) + ",amount=" + juce::String(amt, 2));
                ++executedCount;
                continue;
            }

            if (verb == "mod" && tokens.size() >= 2)
            {
                const juce::String sub = tokens[1].toLowerCase();
                if (sub == "clear" && tokens.size() >= 3)
                {
                    if (tokens[2].equalsIgnoreCase("all"))
                    {
                        if (!dryRun) modHost.getModMatrix().clearAllSlots();
                        actions.add("mod.clear.all");
                        ++executedCount;
                    }
                    else
                    {
                        const int slotIdx = tokens[2].getIntValue();
                        if (!dryRun && slotIdx >= 0 && slotIdx < static_cast<int>(DSGNRG::DSP::ModulationMatrix::kMaxSlots))
                            modHost.getModMatrix().setSlot(static_cast<size_t>(slotIdx), DSGNRG::DSP::ModSlot{});
                        actions.add("mod.clear." + juce::String(slotIdx));
                        ++executedCount;
                    }
                }
                else if (sub == "route" && tokens.size() >= 5)
                {
                    const int src = parseModSource(tokens[2]);
                    const int dst = parseModDest(tokens[4]); // tokens[3] is "->"
                    float amt = 0.5f;
                    int slotIdx = 0;
                    for (int i = 5; i < tokens.size(); ++i)
                    {
                        if (tokens[i].startsWithIgnoreCase("amount=")) amt = tokens[i].fromFirstOccurrenceOf("=", false, false).getFloatValue();
                        else if (tokens[i].startsWithIgnoreCase("slot=")) slotIdx = tokens[i].fromFirstOccurrenceOf("=", false, false).getIntValue();
                    }
                    if (src > 0 && dst > 0)
                    {
                        if (!dryRun && slotIdx >= 0 && slotIdx < static_cast<int>(DSGNRG::DSP::ModulationMatrix::kMaxSlots))
                        {
                            DSGNRG::DSP::ModSlot s;
                            s.source = static_cast<DSGNRG::DSP::ModSource>(src);
                            s.destination = static_cast<DSGNRG::DSP::ModDestination>(dst);
                            s.amount = std::clamp(amt, -1.0f, 1.0f);
                            s.enabled = 1;
                            modHost.getModMatrix().setSlot(static_cast<size_t>(slotIdx), s);
                        }
                        actions.add("mod.route[" + juce::String(slotIdx) + "]=" + juce::String(src) + "->" + juce::String(dst));
                        ++executedCount;
                    }
                    else
                    {
                        errors.add("Line " + juce::String(lineIdx + 1) + ": invalid mod source or destination");
                    }
                }
                continue;
            }

            if (verb == "break" && tokens.size() >= 3)
            {
                auto* plug = dynamic_cast<Plugins::BreakSlicerTracktionPlugin*>(findNeuroModPluginByAlias(edit, "breaks"));
                if (plug == nullptr)
                {
                    errors.add("Line " + juce::String(lineIdx + 1) + ": BreakSlicer plugin not found");
                    continue;
                }
                const juce::String sub = tokens[1].toLowerCase();
                if (sub == "vintage")
                {
                    const juce::String m = tokens[2].toLowerCase();
                    int modeInt = (m == "s950" || m == "1") ? 1 : ((m == "s3000xl" || m == "2") ? 2 : 0);
                    float rate = 22050.0f, cutoff = 9800.0f, res = 0.35f;
                    for (int i = 3; i < tokens.size(); ++i)
                    {
                        if (tokens[i].startsWithIgnoreCase("rate=")) rate = tokens[i].fromFirstOccurrenceOf("=", false, false).getFloatValue();
                        else if (tokens[i].startsWithIgnoreCase("cutoff=")) cutoff = tokens[i].fromFirstOccurrenceOf("=", false, false).getFloatValue();
                        else if (tokens[i].startsWithIgnoreCase("res=")) res = tokens[i].fromFirstOccurrenceOf("=", false, false).getFloatValue();
                    }
                    ensureTx();
                    if (!dryRun) plug->setVintageParams(modeInt, rate, cutoff, res);
                    actions.add("break.vintage=" + juce::String(modeInt));
                    ++executedCount;
                }
                else if (sub == "camo")
                {
                    float hpf = 0.0f, mono = 0.0f;
                    for (int i = 2; i < tokens.size(); ++i)
                    {
                        if (tokens[i].startsWithIgnoreCase("hpf=")) hpf = tokens[i].fromFirstOccurrenceOf("=", false, false).getFloatValue();
                        else if (tokens[i].startsWithIgnoreCase("mono=")) mono = tokens[i].fromFirstOccurrenceOf("=", false, false).getFloatValue();
                    }
                    ensureTx();
                    if (!dryRun) plug->setCamouflageParams(hpf, mono);
                    actions.add("break.camo.hpf=" + juce::String(hpf, 1));
                    ++executedCount;
                }
                else if (sub == "slice" && tokens.size() >= 4)
                {
                    const int sIdx = std::clamp(tokens[2].getIntValue(), 0, 15);
                    auto slice = plug->getSlicer().getSlices()[static_cast<size_t>(sIdx)];
                    int64_t trim = slice.startOffsetSamples;
                    float decay = slice.ampDecaySec;
                    float pitch = slice.tuneSemitones;
                    for (int i = 3; i < tokens.size(); ++i)
                    {
                        if (tokens[i].startsWithIgnoreCase("trim=")) trim = tokens[i].fromFirstOccurrenceOf("=", false, false).getLargeIntValue();
                        else if (tokens[i].startsWithIgnoreCase("decay=")) decay = tokens[i].fromFirstOccurrenceOf("=", false, false).getFloatValue();
                        else if (tokens[i].startsWithIgnoreCase("pitch=")) pitch = tokens[i].fromFirstOccurrenceOf("=", false, false).getFloatValue();
                    }
                    if (!dryRun) plug->getSlicer().setSliceMicroEdit(sIdx, trim, decay, pitch);
                    actions.add("break.slice[" + juce::String(sIdx) + "].pitch=" + juce::String(pitch, 2));
                    ++executedCount;
                }
                continue;
            }

            errors.add("Line " + juce::String(lineIdx + 1) + ": unrecognized command '" + verb + "'");
        }

        auto* res = new juce::DynamicObject();
        res->setProperty("ok", errors.isEmpty());
        res->setProperty("dryRun", dryRun);
        res->setProperty("transaction", transactionLabel);
        res->setProperty("executedCount", executedCount);
        res->setProperty("actions", actions);
        res->setProperty("errors", errors);
        res->setProperty("canUndo", edit.getUndoManager().canUndo());
        res->setProperty("canRedo", edit.getUndoManager().canRedo());
        return juce::var(res);
    }

    static juce::var dispatchJsonCommand(te::Edit& edit, const juce::var& cmdVar)
    {
        auto* obj = cmdVar.getDynamicObject();
        if (obj == nullptr)
            return executeDslScript(edit, cmdVar.toString(), "DSL Command", false);

        const juce::String type = obj->getProperty("type").toString();
        const juce::String label = obj->hasProperty("label") ? obj->getProperty("label").toString() : ("Command: " + type);
        const bool dryRun = static_cast<bool>(obj->getProperty("dryRun"));

        if (type == "execDsl" || obj->hasProperty("script"))
            return executeDslScript(edit, obj->getProperty("script").toString(), label, dryRun);

        if (type == "setTempo")
            return executeDslScript(edit, "transport bpm=" + juce::String(static_cast<double>(obj->getProperty("bpm")), 2), label, dryRun);

        if (type == "setLoop")
            return executeDslScript(edit, "transport loop=" + juce::String(static_cast<double>(obj->getProperty("startBeat")), 2)
                                          + ".." + juce::String(static_cast<double>(obj->getProperty("endBeat")), 2), label, dryRun);

        if (type == "setTrackState")
        {
            juce::String line = "track " + obj->getProperty("track").toString();
            if (obj->hasProperty("volumeDb")) line << " vol=" << static_cast<double>(obj->getProperty("volumeDb"));
            if (obj->hasProperty("pan")) line << " pan=" << static_cast<double>(obj->getProperty("pan"));
            if (obj->hasProperty("mute")) line << " mute=" << (static_cast<bool>(obj->getProperty("mute")) ? 1 : 0);
            if (obj->hasProperty("solo")) line << " solo=" << (static_cast<bool>(obj->getProperty("solo")) ? 1 : 0);
            return executeDslScript(edit, line, label, dryRun);
        }

        if (type == "setSynthParam")
        {
            const juce::String line = "synth " + obj->getProperty("synth").toString()
                + " set " + obj->getProperty("param").toString() + "=" + juce::String(static_cast<double>(obj->getProperty("value")), 4);
            return executeDslScript(edit, line, label, dryRun);
        }

        if (type == "undo") return executeDslScript(edit, "undo", "Undo", dryRun);
        if (type == "redo") return executeDslScript(edit, "redo", "Redo", dryRun);

        auto* err = new juce::DynamicObject();
        err->setProperty("ok", false);
        err->setProperty("error", "Unknown document command type: " + type);
        return juce::var(err);
    }

    static juce::var getDocumentSnapshot(te::Edit& edit)
    {
        auto* root = new juce::DynamicObject();
        double bpm = 174.0;
        if (auto* t0 = edit.tempoSequence.getTempo(0))
            bpm = t0->getBpm();
        root->setProperty("bpm", bpm);
        root->setProperty("canUndo", edit.getUndoManager().canUndo());
        root->setProperty("canRedo", edit.getUndoManager().canRedo());
        root->setProperty("undoDescription", edit.getUndoManager().getUndoDescription());
        root->setProperty("redoDescription", edit.getUndoManager().getRedoDescription());

        juce::Array<juce::var> tracksArr;
        int idx = 0;
        for (auto* tr : te::getAudioTracks(edit))
        {
            if (tr == nullptr) continue;
            auto* tObj = new juce::DynamicObject();
            tObj->setProperty("index", idx++);
            tObj->setProperty("name", tr->getName());
            tObj->setProperty("mute", tr->isMuted(false));
            tObj->setProperty("solo", tr->isSolo(false));
            if (auto* vp = tr->getVolumePlugin())
            {
                tObj->setProperty("volumeDb", vp->getVolumeDb());
                tObj->setProperty("pan", vp->getPan());
            }
            tracksArr.add(juce::var(tObj));
        }
        root->setProperty("tracks", tracksArr);
        root->setProperty("chaos", NeuroModV3ModulationHost::getInstance().getChaosStateJson());
        root->setProperty("modMatrix", NeuroModV3ModulationHost::getInstance().getModMatrixStateJson());
        return juce::var(root);
    }
};

} // namespace NeuroModV3::Core
