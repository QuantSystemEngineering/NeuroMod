#include <JuceHeader.h>

#include "../Source/DSP/BPMDetector.h"

namespace
{
    juce::AudioBuffer<float> createClickTrack(double sampleRate, float bpm, double seconds)
    {
        const int totalSamples = static_cast<int>(seconds * sampleRate);
        juce::AudioBuffer<float> buffer(1, totalSamples);
        buffer.clear();

        const int samplesPerBeat = std::max(1, static_cast<int>(sampleRate * 60.0 / bpm));
        const int pulseLength = std::max(1, static_cast<int>(0.01 * sampleRate));

        auto* data = buffer.getWritePointer(0);
        for (int beat = 0; beat < totalSamples; beat += samplesPerBeat)
        {
            const int burstEnd = std::min(totalSamples, beat + pulseLength);
            for (int s = beat; s < burstEnd; ++s)
            {
                const float env = 1.0f - static_cast<float>(s - beat) / static_cast<float>(pulseLength);
                data[s] += env;
            }
        }

        return buffer;
    }
}

class SimpleBPMDetectorTest final : public juce::UnitTest
{
public:
    SimpleBPMDetectorTest() : juce::UnitTest("SimpleBPMDetector", "DSP") {}

    void runTest() override
    {
        beginTest("Locks onto a steady click track");

        constexpr double sampleRate = 48000.0;
        constexpr int blockSize = 256;
        constexpr float targetBpm = 170.0f;

        auto buffer = createClickTrack(sampleRate, targetBpm, 10.0);
        BPMDetector detector;
        detector.prepare(sampleRate, blockSize);
        detector.setSensitivity(0.6f);

        auto* data = buffer.getReadPointer(0);
        for (int pos = 0; pos < buffer.getNumSamples(); pos += blockSize)
        {
            const int remaining = buffer.getNumSamples() - pos;
            const int chunk = std::min(blockSize, remaining);
            detector.processSamples(data + pos, chunk);
        }

        expectWithinAbsoluteError(detector.getCurrentBPM(), targetBpm, 3.0f);
        expectGreaterThan(detector.getConfidence(), 0.4f);

        beginTest("Confidence drops for white noise");

        juce::Random rng;
        juce::AudioBuffer<float> noise(1, static_cast<int>(sampleRate * 6.0));
        for (int i = 0; i < noise.getNumSamples(); ++i)
            noise.setSample(0, i, rng.nextFloat() * 2.0f - 1.0f);

        detector.reset();
        auto* noiseData = noise.getReadPointer(0);
        for (int pos = 0; pos < noise.getNumSamples(); pos += blockSize)
        {
            const int remaining = noise.getNumSamples() - pos;
            const int chunk = std::min(blockSize, remaining);
            detector.processSamples(noiseData + pos, chunk);
        }

        expectLessThan(detector.getConfidence(), 0.2f);
    }
};

static SimpleBPMDetectorTest simpleBpmTest;

int main()
{
    juce::ScopedJuceInitialiser_GUI init;
    juce::UnitTestRunner runner;
    runner.runAllTests();
    return 0;
}
