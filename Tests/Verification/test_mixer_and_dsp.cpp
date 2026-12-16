/**
 * @file test_mixer_and_dsp.cpp
 * @brief Deterministic C++ DSP & Mixer Verification Suite + Audible WAV Bounce Generator
 *
 * Run automated assertions:
 *   test_mixer_and_dsp.exe
 *
 * Render 14-second human-listenable audible mixer showcase WAV:
 *   test_mixer_and_dsp.exe --audible-wav build/mixer_audible_test.wav
 */

#include "PluginProcessor.h"
#include <cmath>
#include <iostream>
#include <memory>
#include <string>
#include <vector>

namespace
{

int gPass = 0;
int gFail = 0;

void check(bool cond, const char* name)
{
    if (cond)
    {
        ++gPass;
        std::cout << "  [PASS] " << name << "\n";
    }
    else
    {
        ++gFail;
        std::cerr << "  [FAIL] " << name << "\n";
    }
}

float calcRms(const juce::AudioBuffer<float>& buf, int ch, int start = 0, int count = -1)
{
    if (ch >= buf.getNumChannels()) return 0.0f;
    const int n = (count < 0) ? (buf.getNumSamples() - start) : std::min(count, buf.getNumSamples() - start);
    if (n <= 0) return 0.0f;
    const float* p = buf.getReadPointer(ch, start);
    double sumSq = 0.0;
    for (int i = 0; i < n; ++i)
        sumSq += static_cast<double>(p[i]) * static_cast<double>(p[i]);
    return static_cast<float>(std::sqrt(sumSq / static_cast<double>(n)));
}

void fillSine(juce::AudioBuffer<float>& buf, double freqHz, double sr, float amp = 0.5f, double phaseOffset = 0.0)
{
    const int n = buf.getNumSamples();
    const double inc = 2.0 * juce::MathConstants<double>::pi * freqHz / sr;
    for (int ch = 0; ch < buf.getNumChannels(); ++ch)
    {
        float* w = buf.getWritePointer(ch);
        for (int i = 0; i < n; ++i)
            w[i] = amp * static_cast<float>(std::sin(phaseOffset + inc * i));
    }
}

std::unique_ptr<DSGNRGAudioProcessor> makePreparedProcessor(double sr = 44100.0, int blockSize = 512)
{
    auto proc = std::make_unique<DSGNRGAudioProcessor>();
    proc->setHeadlessUiMode(true);
    proc->setUseHostTransport(false);
    proc->prepareToPlay(sr, blockSize);
    return proc;
}

// Injects a continuous audio clip on Audio Track (Track 7) and renders N blocks of stereo output
void renderAudioTrackTest(DSGNRGAudioProcessor& proc,
                          const std::shared_ptr<juce::AudioBuffer<float>>& clipBuf,
                          double sr,
                          int blockSize,
                          int numBlocks,
                          juce::AudioBuffer<float>& outCapture,
                          bool alsoTriggerKick = false)
{
    proc.getAudioTrackEngine().clearAll();
    proc.getAudioTrackEngine().addBufferClip("test_tone", "", 0, 0, sr, clipBuf);
    proc.getTransportController().setBpm(120.0);
    proc.getTransportController().setPositionSamples(0);
    proc.getTransportController().play();

    outCapture.setSize(2, blockSize * numBlocks);
    outCapture.clear();

    const int totalCh = std::max(2, proc.getTotalNumOutputChannels());
    juce::AudioBuffer<float> block(totalCh, blockSize);
    juce::MidiBuffer midi;

    for (int b = 0; b < numBlocks; ++b)
    {
        block.clear();
        midi.clear();
        if (alsoTriggerKick && (b == 2 || b == 12))
            midi.addEvent(juce::MidiMessage::noteOn(10, 36, 1.0f), 0);
        proc.processBlock(block, midi);
        outCapture.copyFrom(0, b * blockSize, block, 0, 0, blockSize);
        outCapture.copyFrom(1, b * blockSize, block, 1, 0, blockSize);
    }
    proc.getTransportController().stop();
}

void runMixerAutomatedTests()
{
    constexpr double sr = 44100.0;
    constexpr int blockSize = 512;

    std::cout << "=== NeuroMod Mixer & DSP Verification Suite ===\n";

    // 1. Track Volume Fader (Track 7: Audio Track)
    {
        auto clip = std::make_shared<juce::AudioBuffer<float>>(2, 44100);
        fillSine(*clip, 440.0, sr, 0.5f);

        auto proc = makePreparedProcessor(sr, blockSize);
        juce::AudioBuffer<float> outUnity, outHalf, outZero;

        proc->setTrackVolumeGain(7, 1.0f);
        renderAudioTrackTest(*proc, clip, sr, blockSize, 20, outUnity);
        const float rmsUnity = calcRms(outUnity, 0, blockSize * 10);

        proc->setTrackVolumeGain(7, 0.5f);
        renderAudioTrackTest(*proc, clip, sr, blockSize, 20, outHalf);
        const float rmsHalf = calcRms(outHalf, 0, blockSize * 10);

        proc->setTrackVolumeGain(7, 0.0f);
        renderAudioTrackTest(*proc, clip, sr, blockSize, 20, outZero);
        const float rmsZero = calcRms(outZero, 0, blockSize * 10);

        check(rmsUnity > 0.25f, "Track volume unity produces audible signal");
        check(std::abs((rmsHalf / std::max(1e-6f, rmsUnity)) - 0.5f) < 0.05f, "Track volume 0.5 reduces RMS by -6 dB");
        check(rmsZero < 1e-4f, "Track volume 0.0 produces silence");
    }

    // 2. Track Constant-Power Stereo Pan
    {
        auto clip = std::make_shared<juce::AudioBuffer<float>>(2, 44100);
        fillSine(*clip, 440.0, sr, 0.5f);

        auto proc = makePreparedProcessor(sr, blockSize);
        juce::AudioBuffer<float> outL, outR, outC;

        proc->setTrackPan(7, -1.0f);
        renderAudioTrackTest(*proc, clip, sr, blockSize, 20, outL);
        const float lWhenLeft = calcRms(outL, 0, blockSize * 10);
        const float rWhenLeft = calcRms(outL, 1, blockSize * 10);

        proc->setTrackPan(7, 1.0f);
        renderAudioTrackTest(*proc, clip, sr, blockSize, 20, outR);
        const float lWhenRight = calcRms(outR, 0, blockSize * 10);
        const float rWhenRight = calcRms(outR, 1, blockSize * 10);

        proc->setTrackPan(7, 0.0f);
        renderAudioTrackTest(*proc, clip, sr, blockSize, 20, outC);
        const float lWhenCenter = calcRms(outC, 0, blockSize * 10);
        const float rWhenCenter = calcRms(outC, 1, blockSize * 10);

        check(lWhenLeft > 0.3f && rWhenLeft < 0.01f, "Pan -1.0 routes signal hard Left");
        check(rWhenRight > 0.3f && lWhenRight < 0.01f, "Pan +1.0 routes signal hard Right");
        check(std::abs(lWhenCenter - rWhenCenter) < 0.01f && lWhenCenter > 0.25f, "Pan 0.0 balances L/R equally");
    }

    // 3. 4-Band Channel Strip EQ (HPF + Low Shelf + Phase Invert)
    {
        auto lowClip = std::make_shared<juce::AudioBuffer<float>>(2, 44100);
        fillSine(*lowClip, 60.0, sr, 0.25f);

        auto proc = makePreparedProcessor(sr, blockSize);
        juce::AudioBuffer<float> outFlat, outHpf, outBoost, outInv;

        renderAudioTrackTest(*proc, lowClip, sr, blockSize, 20, outFlat);
        const float rmsFlat = calcRms(outFlat, 0, blockSize * 10);

        proc->getTrackChannelEq(7).setHpf(true, 250.0f);
        renderAudioTrackTest(*proc, lowClip, sr, blockSize, 20, outHpf);
        const float rmsHpf = calcRms(outHpf, 0, blockSize * 10);

        proc->getTrackChannelEq(7).setHpf(false, 35.0f);
        proc->getTrackChannelEq(7).setLowShelf(120.0f, 10.0f);
        renderAudioTrackTest(*proc, lowClip, sr, blockSize, 20, outBoost);
        const float rmsBoost = calcRms(outBoost, 0, blockSize * 10);

        proc->getTrackChannelEq(7).setLowShelf(120.0f, 0.0f);
        proc->getTrackChannelEq(7).setPhaseInvert(true);
        renderAudioTrackTest(*proc, lowClip, sr, blockSize, 20, outInv);

        double dot = 0.0;
        const int start = blockSize * 10;
        const int len = blockSize * 8;
        for (int i = start; i < start + len; ++i)
            dot += static_cast<double>(outFlat.getSample(0, i)) * static_cast<double>(outInv.getSample(0, i));

        check(rmsHpf < rmsFlat * 0.25f, "Channel EQ HPF @ 250Hz attenuates 60Hz by > 12 dB");
        check(rmsBoost > rmsFlat * 2.0f, "Channel EQ Low Shelf +10 dB boosts 60Hz by > 6 dB");
        check(dot < -0.5, "Channel EQ Phase Invert (Ø) flips signal polarity");
    }

    // 4. Mute / Solo Audio-Level Gating & Monitor MONO
    {
        auto clip = std::make_shared<juce::AudioBuffer<float>>(2, 44100);
        fillSine(*clip, 440.0, sr, 0.4f);

        auto proc = makePreparedProcessor(sr, blockSize);
        juce::AudioBuffer<float> outMuted, outMono;

        // Track 7 maps to MIDI Ch 5
        proc->setChannelMute(5, true);
        renderAudioTrackTest(*proc, clip, sr, blockSize, 20, outMuted);
        check(calcRms(outMuted, 0, blockSize * 10) < 1e-4f, "Mute silences Track 7 audio output");

        proc->setChannelMute(5, false);
        proc->setTrackPan(7, -1.0f);
        proc->setMasterMonitorMono(true);
        renderAudioTrackTest(*proc, clip, sr, blockSize, 20, outMono);
        float maxDiff = 0.0f;
        for (int i = blockSize * 10; i < outMono.getNumSamples(); ++i)
            maxDiff = std::max(maxDiff, std::abs(outMono.getSample(0, i) - outMono.getSample(1, i)));
        check(maxDiff < 1e-5f && calcRms(outMono, 0, blockSize * 10) > 0.1f, "Monitor MONO sums hard-panned signal identically to L/R");
    }

    // 5. Aux Send Effects (AUX 1 Crush, AUX 2 Reverb, AUX 3 Ping-Pong Delay, AUX 4 Sidechain)
    {
        DSGNRG::DSP::AuxBusProcessor aux;
        aux.prepare(sr, blockSize);

        // AUX 2 Reverb tail & AUX 3 Ping-Pong Delay echo test
        juce::AudioBuffer<float> dryBurst(2, blockSize);
        fillSine(dryBurst, 500.0, sr, 0.8f);
        juce::AudioBuffer<float> master(2, blockSize);

        // Feed 1 block of signal into AUX 2 (Reverb) and AUX 3 (Delay @ 120 BPM -> 0.375s = 16537 samples ≈ 32 blocks)
        aux.clearAuxInputs(blockSize);
        aux.addSend(1, dryBurst, blockSize, 1.0f);
        aux.addSend(2, dryBurst, blockSize, 1.0f);
        master.clear();
        aux.processAndSumToMaster(master, blockSize, 120.0);

        // Subsequent silent blocks should carry reverb tail immediately and ping-pong delay echo at ~32 blocks
        float reverbTailPeak = 0.0f;
        float delayEchoPeak = 0.0f;
        for (int b = 1; b <= 36; ++b)
        {
            aux.clearAuxInputs(blockSize);
            master.clear();
            aux.processAndSumToMaster(master, blockSize, 120.0);
            const float pk = master.getMagnitude(0, 0, blockSize) + master.getMagnitude(1, 0, blockSize);
            if (b >= 2 && b <= 6)
                reverbTailPeak = std::max(reverbTailPeak, pk);
            if (b >= 30 && b <= 35)
                delayEchoPeak = std::max(delayEchoPeak, pk);
        }
        check(reverbTailPeak > 0.01f, "AUX 2 Reverb produces audible wet tail after dry input stops");
        check(delayEchoPeak > 0.05f, "AUX 3 Tempo 1/8D Ping-Pong Delay produces echo at dotted-eighth offset");

        // AUX 4 Sidechain Ducking test
        juce::AudioBuffer<float> kickBurst(2, blockSize);
        fillSine(kickBurst, 60.0, sr, 0.9f);
        juce::AudioBuffer<float> emptySnare(2, blockSize);
        emptySnare.clear();
        juce::AudioBuffer<float> targetSub(2, blockSize);
        fillSine(targetSub, 55.0, sr, 0.5f);
        const float preDuckRms = calcRms(targetSub, 0);

        aux.computeSidechainEnvelope(kickBurst, emptySnare, blockSize);
        aux.applySidechainDucking(targetSub, blockSize, 1.0f);
        const float postDuckRms = calcRms(targetSub, 0);
        check(postDuckRms < preDuckRms * 0.5f, "AUX 4 Sidechain ducks target track by > 6 dB on kick transient");
    }

    // 6. TelemetryFifo dB FFT Visibility & Live Waveform
    {
        DSGNRG::Audio::TelemetryFifo fifo;
        fifo.setConsumerActive(true);
        juce::AudioBuffer<float> sineBuf(2, 1024);
        fillSine(sineBuf, 1000.0, sr, 0.25f); // -12 dBFS
        fifo.pushAudioBlock(sineBuf, 0, 1024, 0.0f);

        DSGNRG::Audio::TelemetryFrame frame;
        const bool popped = fifo.popLatestFrame(frame);
        const int bin1k = static_cast<int>(std::round(1000.0 / (sr / 1024.0)));
        const float peakBinVal = std::max({
            frame.spectrumBins[static_cast<size_t>(std::max(0, bin1k - 1))],
            frame.spectrumBins[static_cast<size_t>(bin1k)],
            frame.spectrumBins[static_cast<size_t>(std::min(511, bin1k + 1))]
        });
        float waveMax = 0.0f;
        for (float s : frame.waveformMono)
            waveMax = std::max(waveMax, std::abs(s));

        check(popped && peakBinVal > 0.5f, "EQ Spectrum dB FFT bin at 1 kHz (-12 dBFS) is clearly visible (> 0.5)");
        check(waveMax > 0.2f, "TelemetryFifo populates live time-domain waveformMono (> 0.2)");
    }

    // 7. AudioTrackEngine MP3 Format Support & 8-Slot VST Host Bounds Check
    {
        DSGNRG::Engine::AudioTrackEngine ate;
        std::string err;
        ate.importAudioMemory(nullptr, 0, "empty.mp3", 0, 0, err);
        const uint8_t bogus[16] = { 0 };
        ate.importAudioMemory(bogus, sizeof(bogus), "bogus.mp3", 0, 0, err);
        check(err.find(".mp3") != std::string::npos, "AudioTrackEngine has MP3 format registered in AudioFormatManager");

        DSGNRG::Host::PluginHostManager host;
        DSGNRG::Host::HostedPluginSummary sum;
        juce::String hostErr7, hostErr8;
        host.loadPluginToSlot(0, 7, 10, "nonexistent-test-id", 44100.0, 512, sum, hostErr7);
        host.loadPluginToSlot(0, 8, 10, "nonexistent-test-id", 44100.0, 512, sum, hostErr8);
        check(hostErr7.contains("not found in scanned list"), "PluginHostManager accepts slot index 7 (8 slots per track)");
        check(hostErr8.contains("out of range"), "PluginHostManager rejects slot index 8");
    }

    // 8. Native C++ AIModule RT-Safe Atomic Controls & Note Transformation Counter
    {
        auto proc = makePreparedProcessor(sr, blockSize);
        if (auto* ai = proc->getAIModule())
        {
            ai->resetTransformedNotesCount();
            ai->enableRealTimeEnhancement(true);
            ai->setHumanizeAmount(0.5f);
            ai->setHarmonizeCh3(true);
            juce::MidiBuffer midi;
            midi.addEvent(juce::MidiMessage::noteOn(3, 60, 0.8f), 0);
            ai->processMidi(midi, blockSize);
            check(ai->getTransformedNotesCount() >= 2, "AIModule RT humanizes & adds Ch3 upper-fifth harmony");
            check(midi.getNumEvents() == 2, "AIModule emits original + harmonized fifth MIDI note");
        }
    }

    // 9. Transport Loop Wrap-Around: 2nd Play Pass Continues Producing Audio
    {
        auto clip = std::make_shared<juce::AudioBuffer<float>>(2, 22050); // 0.5s = 1 beat @ 120 BPM
        fillSine(*clip, 440.0, sr, 0.5f);

        auto proc = makePreparedProcessor(sr, blockSize);
        proc->getAudioTrackEngine().clearAll();
        proc->getAudioTrackEngine().addBufferClip("loop_tone", "", 0, 0, sr, clip);
        proc->getTransportController().setBpm(120.0);
        proc->getTransportController().setLoopRangeBeats(0.0, 1.0, true); // 1-beat loop = 22050 samples
        proc->getTransportController().setPositionSamples(0);
        proc->getTransportController().play();

        const int totalCh = std::max(2, proc->getTotalNumOutputChannels());
        juce::AudioBuffer<float> block(totalCh, blockSize);
        juce::MidiBuffer midi;
        float pass1RmsSum = 0.0f;
        float pass2RmsSum = 0.0f;

        // 1 beat = ~43 blocks; render 90 blocks (~2 full loop passes)
        for (int b = 0; b < 90; ++b)
        {
            block.clear();
            midi.clear();
            proc->processBlock(block, midi);
            const float rms = calcRms(block, 0);
            if (b >= 10 && b < 35) pass1RmsSum += rms;
            if (b >= 55 && b < 80) pass2RmsSum += rms;
        }
        proc->getTransportController().stop();
        check(pass1RmsSum > 1.0f && pass2RmsSum > 1.0f, "Loop wrap-around continues producing audio on 2nd pass");
    }

    std::cout << "\nResults: " << gPass << " passed, " << gFail << " failed.\n";
}

int renderAudibleShowcaseWav(const std::string& outPath)
{
    constexpr double sr = 44100.0;
    constexpr int blockSize = 512;
    constexpr int blocksPerSec = static_cast<int>(sr / blockSize); // ~86 blocks/sec
    constexpr int totalSeconds = 14;
    const int totalBlocks = blocksPerSec * totalSeconds;

    auto proc = makePreparedProcessor(sr, blockSize);
    auto toneClip = std::make_shared<juce::AudioBuffer<float>>(2, static_cast<int>(sr * totalSeconds));
    // Rich saw+sine chord tone so Pan, EQ, Crush, Reverb, Delay, Sidechain & Mono are unmistakably audible
    const int totalSamples = toneClip->getNumSamples();
    for (int i = 0; i < totalSamples; ++i)
    {
        const double t = static_cast<double>(i) / sr;
        const double beatPhase = std::fmod(t * 2.0, 1.0);
        const float gate = (beatPhase < 0.45) ? 1.0f : 0.05f;
        const float s = gate * 0.28f * (
            static_cast<float>(std::sin(2.0 * juce::MathConstants<double>::pi * 110.0 * t)) +
            0.5f * static_cast<float>(std::sin(2.0 * juce::MathConstants<double>::pi * 220.0 * t)) +
            0.35f * static_cast<float>(std::sin(2.0 * juce::MathConstants<double>::pi * 330.0 * t)) +
            0.2f * static_cast<float>(std::sin(2.0 * juce::MathConstants<double>::pi * 880.0 * t))
        );
        toneClip->setSample(0, i, s);
        toneClip->setSample(1, i, s);
    }

    proc->getAudioTrackEngine().addBufferClip("audible_showcase", "", 0, 0, sr, toneClip);
    proc->getTransportController().setBpm(120.0);
    proc->getTransportController().setPositionSamples(0);
    proc->getTransportController().play();

    juce::AudioBuffer<float> fullOut(2, totalBlocks * blockSize);
    fullOut.clear();
    const int totalCh = std::max(2, proc->getTotalNumOutputChannels());
    juce::AudioBuffer<float> block(totalCh, blockSize);
    juce::MidiBuffer midi;

    for (int b = 0; b < totalBlocks; ++b)
    {
        const double sec = (b * blockSize) / sr;
        midi.clear();
        block.clear();

        // Reset defaults at segment transitions
        proc->setTrackPan(7, 0.0f);
        proc->setMasterMonitorMono(false);
        proc->setTrackAuxSend(7, 0, 0.0f);
        proc->setTrackAuxSend(7, 1, 0.0f);
        proc->setTrackAuxSend(7, 2, 0.0f);
        proc->setTrackAuxSend(7, 3, 0.0f);
        proc->getTrackChannelEq(7).setHpf(false, 35.0f);
        proc->getTrackChannelEq(7).setLowShelf(100.0f, 0.0f);

        if (sec < 2.0)
        {
            // 0-2s: Pan Sweep L -> C -> R
            proc->setTrackPan(7, static_cast<float>(sec - 1.0));
        }
        else if (sec < 4.0)
        {
            // 2-4s: Channel EQ (HPF 350Hz then +10dB Low Boost)
            if (sec < 3.0) proc->getTrackChannelEq(7).setHpf(true, 350.0f);
            else proc->getTrackChannelEq(7).setLowShelf(140.0f, 10.0f);
        }
        else if (sec < 6.0)
        {
            // 4-6s: AUX 1 Parallel Drum Crush
            proc->setTrackAuxSend(7, 0, 0.9f);
        }
        else if (sec < 8.0)
        {
            // 6-8s: AUX 2 Lush Stereo Reverb
            proc->setTrackAuxSend(7, 1, 0.85f);
        }
        else if (sec < 10.0)
        {
            // 8-10s: AUX 3 Ping-Pong 1/8D Delay
            proc->setTrackAuxSend(7, 2, 0.85f);
        }
        else if (sec < 12.0)
        {
            // 10-12s: AUX 4 Kick Sidechain Pumping
            proc->setTrackAuxSend(7, 3, 1.0f);
            if ((b % 43) == 0)
                midi.addEvent(juce::MidiMessage::noteOn(10, 36, 1.0f), 0);
        }
        else
        {
            // 12-14s: Hard Left Pan -> Monitor MONO at 13s
            proc->setTrackPan(7, -1.0f);
            proc->setMasterMonitorMono(sec >= 13.0);
        }

        proc->processBlock(block, midi);
        fullOut.copyFrom(0, b * blockSize, block, 0, 0, blockSize);
        fullOut.copyFrom(1, b * blockSize, block, 1, 0, blockSize);
    }

    juce::File outFile(outPath);
    outFile.getParentDirectory().createDirectory();
    if (outFile.existsAsFile()) outFile.deleteFile();

    juce::WavAudioFormat wav;
    std::unique_ptr<juce::OutputStream> stream(outFile.createOutputStream());
    if (!stream)
    {
        std::cerr << "Failed to open output WAV: " << outPath << "\n";
        return 1;
    }
    auto writer = wav.createWriterFor(stream, juce::AudioFormatWriterOptions{}
        .withSampleRate(sr)
        .withNumChannels(2)
        .withBitsPerSample(24));
    if (!writer)
    {
        std::cerr << "Failed to create WAV writer.\n";
        return 1;
    }
    writer->writeFromAudioSampleBuffer(fullOut, 0, fullOut.getNumSamples());
    std::cout << "Rendered 14s audible mixer showcase WAV -> " << outFile.getFullPathName() << "\n";
    return 0;
}

} // namespace

int main(int argc, char* argv[])
{
    juce::ScopedJuceInitialiser_GUI juceInit;

    if (argc >= 3 && std::string(argv[1]) == "--audible-wav")
        return renderAudibleShowcaseWav(argv[2]);

    runMixerAutomatedTests();
    return (gFail == 0) ? 0 : 1;
}
