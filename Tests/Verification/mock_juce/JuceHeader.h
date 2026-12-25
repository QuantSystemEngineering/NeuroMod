#pragma once
#define DSGNRG_JUCE_HEADER_INCLUDED 1

#include <memory>
#include <vector>
#include <array>
#include <cmath>
#include <cstdint>
#include <algorithm>
#include <cassert>
#include <unordered_map>
#include <functional>
#include <string>
#include <sstream>
#include <atomic>

namespace juce
{

using uint8 = uint8_t;

template <typename... Args>
inline void ignoreUnused(Args&&...) noexcept {}

template <typename T>
inline T jlimit(T minVal, T maxVal, T val) noexcept
{
    return std::max(minVal, std::min(maxVal, val));
}

template <typename T>
struct MathConstants
{
    static constexpr T pi = static_cast<T>(3.14159265358979323846);
    static constexpr T twoPi = static_cast<T>(6.28318530717958647692);
};
template <typename T> constexpr T MathConstants<T>::pi;
template <typename T> constexpr T MathConstants<T>::twoPi;

template <typename FloatType>
class AudioBuffer
{
public:
    AudioBuffer() : channels(0), samples(0) {}

    AudioBuffer(int numChannels, int numSamples)
        : channels(numChannels), samples(numSamples),
          storage(numChannels, std::vector<FloatType>(numSamples, FloatType(0)))
    {
        updatePointers();
    }

    AudioBuffer(const AudioBuffer& other)
        : channels(other.channels), samples(other.samples),
          storage(other.storage)
    {
        updatePointers();
    }

    AudioBuffer& operator=(const AudioBuffer& other)
    {
        if (this != &other)
        {
            channels = other.channels;
            samples = other.samples;
            storage = other.storage;
            updatePointers();
        }
        return *this;
    }

    int getNumChannels() const noexcept { return channels; }
    int getNumSamples() const noexcept { return samples; }

    const FloatType* const* getArrayOfReadPointers() const noexcept { return readPointers.data(); }
    FloatType* const* getArrayOfWritePointers() noexcept { return writePointers.data(); }

    const FloatType* getReadPointer(int channel) const noexcept { return storage[channel].data(); }
    const FloatType* getReadPointer(int channel, int sampleIndex) const noexcept { return storage[channel].data() + sampleIndex; }
    FloatType* getWritePointer(int channel) noexcept { return storage[channel].data(); }
    FloatType* getWritePointer(int channel, int sampleIndex) noexcept { return storage[channel].data() + sampleIndex; }

    void clear() noexcept
    {
        for (auto& ch : storage)
            std::fill(ch.begin(), ch.end(), FloatType(0));
    }

    void addFrom(int destChannel, int destStartSample, const AudioBuffer& src,
                 int srcChannel, int srcStartSample, int numSamplesToAdd, FloatType gain = FloatType(1))
    {
        assert(destChannel >= 0 && destChannel < channels);
        assert(srcChannel >= 0 && srcChannel < src.channels);
        assert(destStartSample + numSamplesToAdd <= samples);
        assert(srcStartSample + numSamplesToAdd <= src.samples);

        for (int i = 0; i < numSamplesToAdd; ++i)
        {
            storage[destChannel][destStartSample + i] +=
                src.storage[srcChannel][srcStartSample + i] * gain;
        }
    }

    void addSample(int destChannel, int destSample, FloatType valueToAdd) noexcept
    {
        if (destChannel >= 0 && destChannel < channels && destSample >= 0 && destSample < samples)
            storage[destChannel][destSample] += valueToAdd;
    }

private:
    void updatePointers()
    {
        readPointers.resize(channels);
        writePointers.resize(channels);
        for (int c = 0; c < channels; ++c)
        {
            readPointers[c] = storage[c].data();
            writePointers[c] = storage[c].data();
        }
    }

    int channels{0};
    int samples{0};
    std::vector<std::vector<FloatType>> storage;
    std::vector<const FloatType*> readPointers;
    std::vector<FloatType*> writePointers;
};

class ADSR
{
public:
    struct Parameters
    {
        float attack{0.001f};
        float decay{0.35f};
        float sustain{0.0f};
        float release{0.05f};
    };

    void setSampleRate(double newSampleRate) noexcept
    {
        sr = (newSampleRate > 0.0) ? newSampleRate : 44100.0;
    }

    void setParameters(const Parameters& newParams) noexcept
    {
        params = newParams;
    }

    void noteOn() noexcept
    {
        active = true;
        currentVal = 1.0f;
    }

    void noteOff() noexcept
    {
        active = false;
        currentVal = 0.0f;
    }

    void reset() noexcept
    {
        active = false;
        currentVal = 0.0f;
    }

    bool isActive() const noexcept { return active; }

    float getNextSample() noexcept
    {
        if (!active) return 0.0f;
        const float decayStep = 1.0f / (params.decay * static_cast<float>(sr) + 1.0f);
        currentVal -= decayStep;
        if (currentVal <= 0.0f)
        {
            currentVal = 0.0f;
            active = false;
        }
        return currentVal;
    }

private:
    double sr{44100.0};
    Parameters params;
    bool active{false};
    float currentVal{0.0f};
};

class CriticalSection {};

struct ScopedLock
{
    explicit ScopedLock(const CriticalSection&) noexcept {}
};

class SynthesiserSound
{
public:
    virtual ~SynthesiserSound() = default;
    virtual bool appliesToNote(int midiNoteNumber) = 0;
    virtual bool appliesToChannel(int midiChannel) = 0;
};

class SynthesiserVoice
{
public:
    virtual ~SynthesiserVoice() = default;
    virtual bool canPlaySound(SynthesiserSound* sound) = 0;
    virtual void startNote(int midiNoteNumber, float velocity, SynthesiserSound* sound, int currentPitchWheelPosition) = 0;
    virtual void stopNote(float velocity, bool allowTailOff) = 0;
    virtual void pitchWheelMoved(int newPitchWheelValue) = 0;
    virtual void controllerMoved(int controllerNumber, int newControllerValue) = 0;
    virtual void aftertouchChanged(int /*newAftertouchValue*/) {}
    virtual void renderNextBlock(AudioBuffer<float>& outputBuffer, int startSample, int numSamples) = 0;

    void setCurrentPlaybackSampleRate(double newRate) noexcept { currentSampleRate = newRate; }
    double getSampleRate() const noexcept { return currentSampleRate; }

    virtual bool isVoiceActive() const { return currentlyPlayingNote >= 0; }
    virtual void clearCurrentNote() noexcept { currentlyPlayingNote = -1; currentPlayingMidiChannel = 0; }
    int getCurrentlyPlayingNote() const noexcept { return currentlyPlayingNote; }
    int getCurrentlyPlayingChannel() const noexcept { return currentPlayingMidiChannel; }
    void markVoiceActive() noexcept { currentlyPlayingNote = 1; }

protected:
    double currentSampleRate{44100.0};
    int currentlyPlayingNote{-1};
    int currentPlayingMidiChannel{0};
};

class MidiMessage
{
public:
    MidiMessage() = default;

    static MidiMessage noteOn(int channel, int noteNumber, uint8 velocity) noexcept
    {
        MidiMessage m;
        m.channel = channel;
        m.note = noteNumber;
        m.vel = static_cast<float>(velocity) / 127.0f;
        m.noteOnFlag = true;
        return m;
    }

    static MidiMessage noteOff(int channel, int noteNumber) noexcept
    {
        MidiMessage m;
        m.channel = channel;
        m.note = noteNumber;
        m.vel = 0.0f;
        m.noteOnFlag = false;
        return m;
    }

    static double getMidiNoteInHertz(int noteNumber, double frequencyOfA = 440.0) noexcept
    {
        return frequencyOfA * std::pow(2.0, (noteNumber - 69) / 12.0);
    }

    bool isNoteOn() const noexcept { return noteOnFlag && vel > 0.0f; }
    bool isNoteOff() const noexcept { return !noteOnFlag || vel <= 0.0f; }
    int getChannel() const noexcept { return channel; }
    int getNoteNumber() const noexcept { return note; }
    float getFloatVelocity() const noexcept { return vel; }
    double getTimeStamp() const noexcept { return timestamp; }
    void setTimeStamp(double t) noexcept { timestamp = t; }

private:
    int channel{10};
    int note{36};
    float vel{1.0f};
    bool noteOnFlag{true};
    double timestamp{0.0};
};

class MidiBuffer
{
public:
    MidiBuffer() = default;
    void clear() noexcept { messages.clear(); }
    void addEvent(const MidiMessage& m, int samplePosition)
    {
        messages.push_back({ m, samplePosition });
    }
    int getNumEvents() const noexcept { return static_cast<int>(messages.size()); }

    struct EventEntry
    {
        MidiMessage message;
        int samplePosition;
        MidiMessage getMessage() const noexcept { return message; }
    };
    const std::vector<EventEntry>& getEvents() const noexcept { return messages; }
    std::vector<EventEntry>::const_iterator begin() const noexcept { return messages.begin(); }
    std::vector<EventEntry>::const_iterator end() const noexcept { return messages.end(); }
    void swapWith(MidiBuffer& other) noexcept { messages.swap(other.messages); }

private:
    std::vector<EventEntry> messages;
};

template <typename ObjectType>
class ReferenceCountedArray
{
public:
    void add(ObjectType* obj) { ptrs.push_back(obj); holder.push_back(std::shared_ptr<ObjectType>(obj)); }
    void clear() { ptrs.clear(); holder.clear(); }
    int size() const noexcept { return static_cast<int>(ptrs.size()); }
    ObjectType* operator[](int index) const noexcept { return ptrs[index]; }
    ObjectType** begin() noexcept { return ptrs.data(); }
    ObjectType** end() noexcept { return ptrs.data() + ptrs.size(); }
    ObjectType* const* begin() const noexcept { return ptrs.data(); }
    ObjectType* const* end() const noexcept { return ptrs.data() + ptrs.size(); }

private:
    std::vector<ObjectType*> ptrs;
    std::vector<std::shared_ptr<ObjectType>> holder;
};

class Synthesiser
{
public:
    virtual ~Synthesiser()
    {
        clearVoices();
        clearSounds();
    }

    void setCurrentPlaybackSampleRate(double newRate)
    {
        sampleRate = newRate;
        for (auto* v : voices)
            v->setCurrentPlaybackSampleRate(newRate);
    }

    void addVoice(SynthesiserVoice* voice)
    {
        voice->setCurrentPlaybackSampleRate(sampleRate);
        voices.push_back(voice);
    }

    void addSound(SynthesiserSound* sound)
    {
        sounds.add(sound);
    }

    void clearVoices()
    {
        for (auto* v : voices) delete v;
        voices.clear();
    }

    void clearSounds()
    {
        sounds.clear();
    }

    int getNumVoices() const noexcept { return static_cast<int>(voices.size()); }
    SynthesiserVoice* getVoice(int index) const noexcept { return voices[index]; }

    virtual void handleMidiEvent(const MidiMessage& m)
    {
        if (m.isNoteOn())
            noteOn(m.getChannel(), m.getNoteNumber(), m.getFloatVelocity());
        else if (m.isNoteOff())
            noteOff(m.getChannel(), m.getNoteNumber(), 0.0f, true);
    }

    virtual void noteOn(int midiChannel, int midiNoteNumber, float velocity)
    {
        for (auto* voice : voices)
        {
            if (!voice->isVoiceActive())
            {
                for (auto* s : sounds)
                {
                    if (s->appliesToNote(midiNoteNumber) && s->appliesToChannel(midiChannel))
                    {
                        startVoice(voice, s, midiChannel, midiNoteNumber, velocity);
                        return;
                    }
                }
            }
        }
        if (auto* stolen = findVoiceToSteal(sounds.size() > 0 ? sounds[0] : nullptr, midiChannel, midiNoteNumber))
        {
            for (auto* s : sounds)
            {
                if (s->appliesToNote(midiNoteNumber) && s->appliesToChannel(midiChannel))
                {
                    startVoice(stolen, s, midiChannel, midiNoteNumber, velocity);
                    return;
                }
            }
        }
    }

    virtual void noteOff(int midiChannel, int midiNoteNumber, float velocity, bool allowTailOff)
    {
        ignoreUnused(midiChannel);
        for (auto* v : voices)
        {
            if (v->isVoiceActive())
                v->stopNote(velocity, allowTailOff);
        }
    }

    virtual void allNotesOff(int midiChannel, bool allowTailOff)
    {
        ignoreUnused(midiChannel);
        for (auto* v : voices)
        {
            if (v->isVoiceActive())
                v->stopNote(0.0f, allowTailOff);
        }
    }

    virtual void renderNextBlock(AudioBuffer<float>& outputBuffer,
                                 const MidiBuffer& midiData,
                                 int startSample,
                                 int numSamples)
    {
        for (const auto& ev : midiData.getEvents())
        {
            if (ev.samplePosition >= startSample && ev.samplePosition < startSample + numSamples)
                handleMidiEvent(ev.message);
        }
        for (auto* voice : voices)
        {
            if (voice->isVoiceActive())
                voice->renderNextBlock(outputBuffer, startSample, numSamples);
        }
    }

    SynthesiserVoice* findVoiceToSteal(SynthesiserSound* sound, int midiChannel, int midiNoteNumber)
    {
        ignoreUnused(sound, midiChannel, midiNoteNumber);
        if (voices.empty()) return nullptr;
        SynthesiserVoice* v = voices[voiceStealCounter % voices.size()];
        voiceStealCounter++;
        return v;
    }

    void startVoice(SynthesiserVoice* voice, SynthesiserSound* sound, int midiChannel, int midiNoteNumber, float velocity)
    {
        ignoreUnused(midiChannel);
        if (voice != nullptr && sound != nullptr)
        {
            voice->markVoiceActive();
            voice->startNote(midiNoteNumber, velocity, sound, 0);
        }
    }

protected:
    CriticalSection lock;
    ReferenceCountedArray<SynthesiserSound> sounds;
    std::vector<SynthesiserVoice*> voices;
    double sampleRate{44100.0};
    size_t voiceStealCounter{0};
};

namespace dsp
{
    using uint32 = uint32_t;
    struct ProcessSpec
    {
        double sampleRate{44100.0};
        uint32_t maximumBlockSize{512};
        uint32_t numChannels{2};
    };

    template <typename SampleType>
    class AudioBlock
    {
    public:
        AudioBlock() = default;
        AudioBlock(SampleType* const* channelData, size_t numChannels, size_t numSamples)
            : channels(channelData), numChans(numChannels), numSamps(numSamples) {}
        SampleType* getChannelPointer(size_t ch) noexcept { return channels[ch]; }
        size_t getNumChannels() const noexcept { return numChans; }
        size_t getNumSamples() const noexcept { return numSamps; }
    private:
        SampleType* const* channels{nullptr};
        size_t numChans{0};
        size_t numSamps{0};
    };

    template <typename ContextType>
    struct ProcessContextReplacing
    {
        ProcessContextReplacing(AudioBlock<float>& block) : blockRef(block) {}
        AudioBlock<float>& getOutputBlock() noexcept { return blockRef; }
        AudioBlock<float>& blockRef;
    };

    template <typename SampleType>
    class Oscillator
    {
    public:
        void prepare(const ProcessSpec& s) noexcept
        {
            sr = (s.sampleRate > 0.0) ? static_cast<SampleType>(s.sampleRate) : static_cast<SampleType>(44100.0);
        }
        void reset() noexcept { phase = 0.0f; }
        void initialise(std::function<SampleType(SampleType)> func) { gen = func; }
        void setFrequency(SampleType freq) { frequency = freq; }
        SampleType processSample(SampleType /*input*/)
        {
            phase += frequency / sr;
            if (phase >= 1.0f) phase -= std::floor(phase);
            return gen ? gen(phase * MathConstants<SampleType>::twoPi) : 0.0f;
        }
    private:
        std::function<SampleType(SampleType)> gen;
        SampleType frequency{440.0f};
        SampleType phase{0.0f};
        SampleType sr{44100.0f};
    };

    enum class StateVariableTPTFilterType { lowpass, highpass, bandpass };

    template <typename SampleType>
    class StateVariableTPTFilter
    {
    public:
        void prepare(const ProcessSpec& s) { sr = (s.sampleRate > 0.0) ? static_cast<SampleType>(s.sampleRate) : static_cast<SampleType>(44100.0); reset(); }
        void reset() noexcept { z1[0] = z1[1] = static_cast<SampleType>(0); }
        void setType(StateVariableTPTFilterType t) { type = t; }
        void setCutoffFrequency(SampleType f) { cutoff = f; }
        void setResonance(SampleType r) { resonance = r; }
        SampleType processSample(int channel, SampleType sample)
        {
            const int ch = (channel >= 0 && channel < 2) ? channel : 0;
            const SampleType g = std::clamp(cutoff / (sr * 0.5f), static_cast<SampleType>(0.001f), static_cast<SampleType>(0.99f));
            z1[ch] += g * (sample - z1[ch]);
            if (type == StateVariableTPTFilterType::lowpass)
                return z1[ch];
            if (type == StateVariableTPTFilterType::highpass)
                return sample - z1[ch];
            return z1[ch] * static_cast<SampleType>(0.7f);
        }
    private:
        StateVariableTPTFilterType type{StateVariableTPTFilterType::lowpass};
        SampleType cutoff{1000.0f};
        SampleType resonance{1.0f};
        SampleType sr{44100.0f};
        SampleType z1[2]{0.0f, 0.0f};
    };

    template <typename SampleType>
    class WaveShaper
    {
    public:
        std::function<SampleType(SampleType)> functionToUse;
        void prepare(const ProcessSpec&) {}
        void reset() noexcept {}
        SampleType processSample(SampleType sample)
        {
            return functionToUse ? functionToUse(sample) : sample;
        }
    };

    enum class LadderFilterMode { LPF12, LPF24, HPF12, HPF24, BPF12, BPF24 };

    template <typename SampleType>
    class LadderFilter
    {
    public:
        void prepare(const ProcessSpec&) {}
        void reset() noexcept {}
        void setMode(LadderFilterMode m) { mode = m; }
        void setCutoffFrequencyHz(SampleType f) { cutoff = f; }
        void setResonance(SampleType r) { resonance = r; }
        void setDrive(SampleType d) { drive = d; }
        template <typename ProcessContext>
        void process(ProcessContext& context)
        {
            auto& block = context.getOutputBlock();
            for (size_t ch = 0; ch < block.getNumChannels(); ++ch)
            {
                auto* p = block.getChannelPointer(ch);
                for (size_t s = 0; s < block.getNumSamples(); ++s)
                    p[s] = std::tanh(p[s]);
            }
        }
    private:
        LadderFilterMode mode{LadderFilterMode::LPF24};
        SampleType cutoff{1000.0f};
        SampleType resonance{1.0f};
        SampleType drive{1.0f};
    };
} // namespace dsp

class String
{
public:
    String() = default;
    String(const char* s) : str(s ? s : "") {}
    String(const std::string& s) : str(s) {}
    bool operator==(const char* other) const { return str == other; }
    bool operator==(const String& other) const { return str == other.str; }
    bool operator!=(const char* other) const { return str != other; }
    bool operator<(const String& other) const { return str < other.str; }
    const char* toRawUTF8() const { return str.c_str(); }
    std::string toStdString() const { return str; }
private:
    std::string str;
};

class StringArray : public std::vector<String>
{
public:
    StringArray() = default;
    StringArray(std::initializer_list<const char*> list)
    {
        for (auto* item : list) push_back(String(item));
    }
};

struct ParameterID
{
    String paramID;
    int versionHint{1};
};

template <typename FloatType>
class NormalisableRange
{
public:
    NormalisableRange() = default;
    NormalisableRange(FloatType start, FloatType end, FloatType intervalValue = 0, FloatType skewFactor = 1.0f)
        : start(start), end(end), interval(intervalValue), skew(skewFactor) {}
    FloatType start{0}, end{1}, interval{0}, skew{1};
};

class RangedAudioParameter
{
public:
    virtual ~RangedAudioParameter() = default;
    virtual String getParameterID() const = 0;
    virtual float getValue() const = 0;
    virtual void setValue(float v) = 0;
};

class AudioParameterFloat : public RangedAudioParameter
{
public:
    AudioParameterFloat(const ParameterID& id, const String& name, NormalisableRange<float> range, float defVal)
        : paramID(id.paramID), paramName(name), range(range), defaultValue(defVal), currentValue(defVal) {}
    String getParameterID() const override { return paramID; }
    float getValue() const override { return currentValue.load(std::memory_order_relaxed); }
    void setValue(float v) override { currentValue.store(v, std::memory_order_relaxed); }
    std::atomic<float>* getRawValue() { return &currentValue; }
    NormalisableRange<float> getRange() const { return range; }
    float getDefaultValue() const { return defaultValue; }
private:
    String paramID;
    String paramName;
    NormalisableRange<float> range;
    float defaultValue;
    std::atomic<float> currentValue{0.0f};
};

class AudioParameterChoice : public RangedAudioParameter
{
public:
    AudioParameterChoice(const ParameterID& id, const String& name, StringArray choices, int defVal)
        : paramID(id.paramID), paramName(name), choices(choices), defaultValue(static_cast<float>(defVal)), currentValue(static_cast<float>(defVal)) {}
    String getParameterID() const override { return paramID; }
    float getValue() const override { return currentValue.load(std::memory_order_relaxed); }
    void setValue(float v) override { currentValue.store(v, std::memory_order_relaxed); }
    std::atomic<float>* getRawValue() { return &currentValue; }
private:
    String paramID;
    String paramName;
    StringArray choices;
    float defaultValue;
    std::atomic<float> currentValue{0.0f};
};

class AudioParameterBool : public RangedAudioParameter
{
public:
    AudioParameterBool(const ParameterID& id, const String& name, bool defVal)
        : paramID(id.paramID), paramName(name), defaultValue(defVal ? 1.0f : 0.0f), currentValue(defVal ? 1.0f : 0.0f) {}
    String getParameterID() const override { return paramID; }
    float getValue() const override { return currentValue.load(std::memory_order_relaxed); }
    void setValue(float v) override { currentValue.store(v, std::memory_order_relaxed); }
    std::atomic<float>* getRawValue() { return &currentValue; }
private:
    String paramID;
    String paramName;
    float defaultValue;
    std::atomic<float> currentValue{0.0f};
};

class AudioProcessorValueTreeState
{
public:
    struct ParameterLayout
    {
        std::vector<std::unique_ptr<RangedAudioParameter>> params;
        ParameterLayout(std::vector<std::unique_ptr<RangedAudioParameter>>::iterator b,
                        std::vector<std::unique_ptr<RangedAudioParameter>>::iterator e)
        {
            for (auto it = b; it != e; ++it)
                params.push_back(std::move(*it));
        }
    };

    AudioProcessorValueTreeState(ParameterLayout layout)
    {
        for (auto& p : layout.params)
        {
            paramMap[p->getParameterID().toStdString()] = p.get();
            parameters.push_back(std::move(p));
        }
    }

    std::atomic<float>* getRawParameterValue(const String& paramID)
    {
        auto it = paramMap.find(paramID.toStdString());
        if (it != paramMap.end())
        {
            if (auto* f = dynamic_cast<AudioParameterFloat*>(it->second)) return f->getRawValue();
            if (auto* c = dynamic_cast<AudioParameterChoice*>(it->second)) return c->getRawValue();
            if (auto* b = dynamic_cast<AudioParameterBool*>(it->second)) return b->getRawValue();
        }
        return nullptr;
    }

    size_t getNumParameters() const { return parameters.size(); }
    RangedAudioParameter* getParameter(size_t idx) const { return parameters[idx].get(); }

private:
    std::vector<std::unique_ptr<RangedAudioParameter>> parameters;
    std::unordered_map<std::string, RangedAudioParameter*> paramMap;
};

} // namespace juce
