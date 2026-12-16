#pragma once

#include <juce_audio_processors/juce_audio_processors.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <mutex>
#include <string>
#include <vector>

namespace NeuroMod
{

/**
 * Wait-free, triple-buffered real-time automation evaluator for NeuroMod.
 * Evaluates Track Absolute lanes and Clip Absolute -> Additive (±50%) -> Multiplicative (0–100%)
 * layers including Free Running offsets and Custom Loop polymetric bounds.
 *
 * Audio thread guarantees:
 *  - Zero heap allocations
 *  - Zero mutex locks / zero seq_cst fences
 *  - Wait-free single-atomic 3-slot snapshot swap (ABA-free)
 *  - O(log N) curve lookup with precomputed curve exponents
 */
class AutomationTimelineEngine
{
public:
    enum class OperatorType
    {
        Absolute = 0,
        Additive,
        Multiplicative
    };

    enum class TargetKind
    {
        Unknown = 0,
        ApvtsFloat,
        MidiCC,
        MidiPitchBend,
        MidiChannelPressure,
        HostedVstParam
    };

    struct AutoPoint
    {
        double time = 0.0;
        float value = 0.5f;
        float curve = 0.0f;
        float curveExponent = 1.0f; // Precomputed std::pow(6.0f, std::abs(curve)) at parse time
    };

    struct TrackLane
    {
        int trackIndex = 0;
        juce::String parameter;
        bool enabled = true;
        std::vector<AutoPoint> points;
    };

    struct ClipLayer
    {
        int trackIndex = 0;
        double clipStartBeat = 0.0;
        double clipEndBeat = 4.0;
        double contentOffset = 0.0;
        juce::String parameter;
        OperatorType op = OperatorType::Absolute;
        bool freeRunning = false;
        double startOffset = 0.0;
        bool customLoop = false;
        double loopStart = 0.0;
        double loopLength = 4.0;
        bool enabled = true;
        std::vector<AutoPoint> points;
    };

    struct TargetGroup
    {
        TargetKind kind = TargetKind::Unknown;
        int trackIndex = 0;
        juce::String parameter;

        // Pre-resolved APVTS target
        juce::RangedAudioParameter* apvtsParam = nullptr;
        std::atomic<float>* rawApvtsPtr = nullptr;
        float manualBaseNorm = 0.5f;

        // Pre-resolved MIDI target
        int midiChannel = 1;
        int ccNumber = 1;

        // Pre-resolved Hosted VST3 target
        int vstSlotIndex = -1;
        int vstParamIndex = -1;

        // Indices into Snapshot::trackLanes and pre-partitioned Snapshot::clipLayers
        int trackLaneIndex = -1;
        std::vector<int> absLayerIndices;
        std::vector<int> addLayerIndices;
        std::vector<int> multLayerIndices;

        // Change detection on audio thread for sparse MIDI/VST emissions
        float lastEmittedValue = -999.0f;
    };

    struct Snapshot
    {
        std::vector<TrackLane> trackLanes;
        std::vector<ClipLayer> clipLayers;
        std::vector<TargetGroup> groups;
    };

    AutomationTimelineEngine() = default;

    static float applySegmentCurve(double tNorm, float curve) noexcept
    {
        const float t = juce::jlimit(0.0f, 1.0f, static_cast<float>(tNorm));
        const float c = juce::jlimit(-1.0f, 1.0f, curve);
        if (std::abs(c) < 1e-4f)
            return t;

        const float exponent = std::pow(6.0f, std::abs(c));
        return applySegmentCurvePrecomputed(t, c, exponent);
    }

    static inline float applySegmentCurvePrecomputed(float t, float curve, float exponent) noexcept
    {
        if (std::abs(curve) < 1e-4f)
            return t;
        if (curve > 0.0f)
            return 1.0f - std::pow(1.0f - t, exponent);
        return std::pow(t, exponent);
    }

    /**
     * O(log N) binary-search point evaluation with precomputed curve exponents.
     */
    static float evaluatePoints(const std::vector<AutoPoint>& points, double beat, float fallback) noexcept
    {
        if (points.empty())
            return fallback;
        if (beat <= points.front().time)
            return points.front().value;
        if (beat >= points.back().time)
            return points.back().value;

        auto it = std::upper_bound(points.begin(), points.end(), beat,
            [](double b, const AutoPoint& pt) noexcept { return b < pt.time; });

        if (it == points.end())
            return points.back().value;
        if (it == points.begin())
            return points.front().value;

        const auto& p1 = *(it - 1);
        const auto& p2 = *it;
        const double span = p2.time - p1.time;
        if (span <= 1e-6)
            return p2.value;

        const float tNorm = juce::jlimit(0.0f, 1.0f, static_cast<float>((beat - p1.time) / span));
        const float shaped = applySegmentCurvePrecomputed(tNorm, p1.curve, p1.curveExponent);
        return p1.value + (p2.value - p1.value) * shaped;
    }

    static double resolveClipLayerLocalBeat(double beatWithinClip, const ClipLayer& layer) noexcept
    {
        const double offset = layer.freeRunning ? layer.startOffset : layer.contentOffset;
        const double rawBeat = beatWithinClip + offset;
        if (layer.customLoop && layer.loopLength > 1e-4)
        {
            const double ls = std::max(0.0, layer.loopStart);
            const double len = layer.loopLength;
            const double rel = rawBeat - ls;
            double mod = std::fmod(rel, len);
            if (mod < 0.0)
                mod += len;
            return ls + mod;
        }
        return std::max(0.0, rawBeat);
    }

    /**
     * Parses JSON sync payload on the Message Thread and publishes a fresh Snapshot
     * via classic wait-free single-atomic 3-slot triple buffering.
     */
    void updateFromJsonVar(const juce::var& payloadVar, juce::AudioProcessorValueTreeState& apvts)
    {
        std::lock_guard<std::mutex> lock(writeMutex);
        lastPublishedPayload = payloadVar;

        Snapshot& snap = buffers[static_cast<size_t>(writerSlot)];
        snap.trackLanes.clear();
        snap.clipLayers.clear();
        snap.groups.clear();

        auto parsePoints = [](const juce::Array<juce::var>* ptsArr, std::vector<AutoPoint>& outPts)
        {
            if (ptsArr == nullptr) return;
            outPts.reserve(static_cast<size_t>(ptsArr->size()));
            for (const auto& ptVar : *ptsArr)
            {
                if (auto* ptObj = ptVar.getDynamicObject())
                {
                    AutoPoint pt;
                    pt.time = static_cast<double>(ptObj->getProperty("time"));
                    pt.value = static_cast<float>(static_cast<double>(ptObj->getProperty("value")));
                    const float c = ptObj->hasProperty("curve")
                        ? juce::jlimit(-1.0f, 1.0f, static_cast<float>(static_cast<double>(ptObj->getProperty("curve"))))
                        : 0.0f;
                    pt.curve = c;
                    pt.curveExponent = (std::abs(c) < 1e-4f) ? 1.0f : std::pow(6.0f, std::abs(c));
                    outPts.push_back(pt);
                }
            }
            std::sort(outPts.begin(), outPts.end(),
                [](const AutoPoint& a, const AutoPoint& b) { return a.time < b.time; });
        };

        if (auto* obj = payloadVar.getDynamicObject())
        {
            if (auto* tlArr = obj->getProperty("trackLanes").getArray())
            {
                for (const auto& laneVar : *tlArr)
                {
                    if (auto* lObj = laneVar.getDynamicObject())
                    {
                        TrackLane lane;
                        lane.trackIndex = static_cast<int>(lObj->getProperty("trackIndex"));
                        lane.parameter = lObj->getProperty("parameter").toString();
                        lane.enabled = lObj->hasProperty("enabled") ? static_cast<bool>(lObj->getProperty("enabled")) : true;
                        parsePoints(lObj->getProperty("points").getArray(), lane.points);
                        if (!lane.parameter.isEmpty())
                            snap.trackLanes.push_back(std::move(lane));
                    }
                }
            }

            if (auto* clArr = obj->getProperty("clipLayers").getArray())
            {
                for (const auto& clVar : *clArr)
                {
                    if (auto* cObj = clVar.getDynamicObject())
                    {
                        ClipLayer layer;
                        layer.trackIndex = static_cast<int>(cObj->getProperty("trackIndex"));
                        layer.clipStartBeat = static_cast<double>(cObj->getProperty("clipStartBeat"));
                        layer.clipEndBeat = static_cast<double>(cObj->getProperty("clipEndBeat"));
                        layer.contentOffset = static_cast<double>(cObj->getProperty("contentOffset"));
                        layer.parameter = cObj->getProperty("parameter").toString();
                        layer.enabled = cObj->hasProperty("enabled") ? static_cast<bool>(cObj->getProperty("enabled")) : true;
                        layer.freeRunning = static_cast<bool>(cObj->getProperty("freeRunning"));
                        layer.startOffset = static_cast<double>(cObj->getProperty("startOffset"));
                        layer.customLoop = static_cast<bool>(cObj->getProperty("customLoop"));
                        layer.loopStart = static_cast<double>(cObj->getProperty("loopStart"));
                        layer.loopLength = cObj->hasProperty("loopLength")
                            ? std::max(0.0625, static_cast<double>(cObj->getProperty("loopLength")))
                            : 4.0;

                        const juce::String opStr = cObj->getProperty("operatorType").toString().toLowerCase();
                        if (opStr == "additive")
                            layer.op = OperatorType::Additive;
                        else if (opStr == "multiplicative")
                            layer.op = OperatorType::Multiplicative;
                        else
                            layer.op = OperatorType::Absolute;

                        parsePoints(cObj->getProperty("points").getArray(), layer.points);
                        if (!layer.parameter.isEmpty())
                            snap.clipLayers.push_back(std::move(layer));
                    }
                }
            }
        }

        // Pre-group & pre-partition targets so audio thread performs zero string parsing or extra loops
        auto findOrCreateGroup = [&](int trackIdx, const juce::String& param) -> TargetGroup&
        {
            for (auto& g : snap.groups)
            {
                if (g.trackIndex == trackIdx && g.parameter == param)
                    return g;
            }
            TargetGroup g;
            g.trackIndex = trackIdx;
            g.parameter = param;

            if (param.startsWith("midi:ch"))
            {
                auto parts = juce::StringArray::fromTokens(param, ":", "");
                if (parts.size() >= 3)
                {
                    g.midiChannel = juce::jlimit(1, 16, parts[1].fromFirstOccurrenceOf("ch", false, false).getIntValue());
                    if (parts[2] == "pitch_bend")
                        g.kind = TargetKind::MidiPitchBend;
                    else if (parts[2] == "ch_pressure")
                        g.kind = TargetKind::MidiChannelPressure;
                    else if (parts[2] == "cc" && parts.size() >= 4)
                    {
                        g.kind = TargetKind::MidiCC;
                        g.ccNumber = juce::jlimit(0, 127, parts[3].getIntValue());
                    }
                }
            }
            else if (param.startsWith("vst:"))
            {
                auto parts = juce::StringArray::fromTokens(param, ":", "");
                if (parts.size() >= 3)
                {
                    g.kind = TargetKind::HostedVstParam;
                    g.vstSlotIndex = parts[1].getIntValue();
                    g.vstParamIndex = parts[2].getIntValue();
                }
            }
            else
            {
                if (auto* p = apvts.getParameter(param))
                {
                    if (auto* raw = apvts.getRawParameterValue(param))
                    {
                        g.kind = TargetKind::ApvtsFloat;
                        g.apvtsParam = p;
                        g.rawApvtsPtr = raw;
                        g.manualBaseNorm = p->getValue();
                    }
                }
            }

            snap.groups.push_back(std::move(g));
            return snap.groups.back();
        };

        for (size_t i = 0; i < snap.trackLanes.size(); ++i)
        {
            const auto& lane = snap.trackLanes[i];
            if (!lane.enabled || lane.points.empty())
                continue;
            auto& g = findOrCreateGroup(lane.trackIndex, lane.parameter);
            g.trackLaneIndex = static_cast<int>(i);
        }

        for (size_t i = 0; i < snap.clipLayers.size(); ++i)
        {
            const auto& layer = snap.clipLayers[i];
            if (!layer.enabled || layer.points.empty())
                continue;
            auto& g = findOrCreateGroup(layer.trackIndex, layer.parameter);
            const int idx = static_cast<int>(i);
            if (layer.op == OperatorType::Absolute)
                g.absLayerIndices.push_back(idx);
            else if (layer.op == OperatorType::Additive)
                g.addLayerIndices.push_back(idx);
            else
                g.multLayerIndices.push_back(idx);
        }

        writerSlot = middleAndDirty.exchange(static_cast<uint8_t>(writerSlot | 0x80), std::memory_order_acq_rel) & 0x7F;
    }

    /**
     * Copies the latest published automation payload cleanly into an isolated offline engine.
     */
    void copySnapshotTo(AutomationTimelineEngine& dest, juce::AudioProcessorValueTreeState& destApvts)
    {
        juce::var payloadCopy;
        {
            std::lock_guard<std::mutex> lock(writeMutex);
            payloadCopy = lastPublishedPayload;
        }
        if (!payloadCopy.isVoid())
            dest.updateFromJsonVar(payloadCopy, destApvts);
    }

    /**
     * Wait-free audio-thread evaluator called once per block when playing.
     */
    template <typename VstSetter>
    void processBlock(
        double beatNow,
        bool isPlaying,
        juce::MidiBuffer& midiMessages,
        VstSetter&& applyVstParamRT) noexcept
    {
        if (!isPlaying)
            return;

        if (middleAndDirty.load(std::memory_order_acquire) & 0x80)
        {
            readerSlot = middleAndDirty.exchange(readerSlot, std::memory_order_acq_rel) & 0x7F;
        }

        Snapshot& snap = buffers[static_cast<size_t>(readerSlot)];
        if (snap.groups.empty())
            return;

        for (auto& g : snap.groups)
        {
            if (g.kind == TargetKind::Unknown)
                continue;

            bool hasAnyActive = false;
            float baseline = g.manualBaseNorm;

            if (g.trackLaneIndex >= 0)
            {
                const auto& tLane = snap.trackLanes[static_cast<size_t>(g.trackLaneIndex)];
                if (tLane.enabled && !tLane.points.empty())
                {
                    baseline = juce::jlimit(0.0f, 1.0f, evaluatePoints(tLane.points, beatNow, baseline));
                    hasAnyActive = true;
                }
            }

            // Hierarchy Step 1: Clip Absolute
            for (const int clIdx : g.absLayerIndices)
            {
                const auto& layer = snap.clipLayers[static_cast<size_t>(clIdx)];
                if (beatNow < layer.clipStartBeat || beatNow >= layer.clipEndBeat)
                    continue;
                const double localBeat = resolveClipLayerLocalBeat(beatNow - layer.clipStartBeat, layer);
                baseline = juce::jlimit(0.0f, 1.0f, evaluatePoints(layer.points, localBeat, baseline));
                hasAnyActive = true;
            }

            float effective = baseline;

            // Hierarchy Step 2: Clip Additive (±50%)
            for (const int clIdx : g.addLayerIndices)
            {
                const auto& layer = snap.clipLayers[static_cast<size_t>(clIdx)];
                if (beatNow < layer.clipStartBeat || beatNow >= layer.clipEndBeat)
                    continue;
                const double localBeat = resolveClipLayerLocalBeat(beatNow - layer.clipStartBeat, layer);
                const float offset = juce::jlimit(-0.5f, 0.5f, evaluatePoints(layer.points, localBeat, 0.0f));
                effective = juce::jlimit(0.0f, 1.0f, effective + offset);
                hasAnyActive = true;
            }

            // Hierarchy Step 3: Clip Multiplicative (0%–100%)
            for (const int clIdx : g.multLayerIndices)
            {
                const auto& layer = snap.clipLayers[static_cast<size_t>(clIdx)];
                if (beatNow < layer.clipStartBeat || beatNow >= layer.clipEndBeat)
                    continue;
                const double localBeat = resolveClipLayerLocalBeat(beatNow - layer.clipStartBeat, layer);
                const float scale = juce::jlimit(0.0f, 1.0f, evaluatePoints(layer.points, localBeat, 1.0f));
                effective = juce::jlimit(0.0f, 1.0f, effective * scale);
                hasAnyActive = true;
            }

            if (!hasAnyActive)
                continue;

            const float outNorm = juce::jlimit(0.0f, 1.0f, effective);

            if (g.kind == TargetKind::ApvtsFloat && g.apvtsParam != nullptr && g.rawApvtsPtr != nullptr)
            {
                const float denorm = g.apvtsParam->convertFrom0to1(outNorm);
                g.rawApvtsPtr->store(denorm, std::memory_order_relaxed);
            }
            else if (g.kind == TargetKind::HostedVstParam && g.vstSlotIndex >= 0 && g.vstParamIndex >= 0)
            {
                if (std::abs(outNorm - g.lastEmittedValue) > 0.001f)
                {
                    applyVstParamRT(g.trackIndex, g.vstSlotIndex, g.vstParamIndex, outNorm);
                    g.lastEmittedValue = outNorm;
                }
            }
            else if (g.kind == TargetKind::MidiCC)
            {
                if (std::abs(outNorm - g.lastEmittedValue) > 0.003f)
                {
                    const int ccVal = juce::jlimit(0, 127, static_cast<int>(std::lround(outNorm * 127.0f)));
                    midiMessages.addEvent(juce::MidiMessage::controllerEvent(g.midiChannel, g.ccNumber, ccVal), 0);
                    g.lastEmittedValue = outNorm;
                }
            }
            else if (g.kind == TargetKind::MidiPitchBend)
            {
                if (std::abs(outNorm - g.lastEmittedValue) > 0.001f)
                {
                    const int pbVal = juce::jlimit(0, 16383, static_cast<int>(std::lround(outNorm * 16383.0f)));
                    midiMessages.addEvent(juce::MidiMessage::pitchWheel(g.midiChannel, pbVal), 0);
                    g.lastEmittedValue = outNorm;
                }
            }
            else if (g.kind == TargetKind::MidiChannelPressure)
            {
                if (std::abs(outNorm - g.lastEmittedValue) > 0.003f)
                {
                    const int cpVal = juce::jlimit(0, 127, static_cast<int>(std::lround(outNorm * 127.0f)));
                    midiMessages.addEvent(juce::MidiMessage::channelPressureChange(g.midiChannel, cpVal), 0);
                    g.lastEmittedValue = outNorm;
                }
            }
        }
    }

private:
    std::array<Snapshot, 3> buffers;
    alignas(64) std::atomic<uint8_t> middleAndDirty{1};
    uint8_t writerSlot = 2;
    uint8_t readerSlot = 0;
    juce::var lastPublishedPayload;
    std::mutex writeMutex;
};

} // namespace NeuroMod
