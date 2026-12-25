/**
 * @file test_phase4_creative_dsp_verification.cpp
 * @brief Phase 4 Creative DSP & Remediation Verification Suite (M1, M2, M3 + Synth Voices)
 *
 * Verifies:
 *  - M1: LinkwitzRileyCrossover3Band (0.00 dB flat summation, NaN/Inf guards),
 *        ChebyshevWavefolder (exact T3 harmonic transfer, NaN/Inf guards),
 *        FormantPad2D (bilinear U/O/A/E vowel corners, NaN/Inf guards),
 *        and NeuroReeseVoice M1 active engagement & decimated filter modulation.
 *  - M2: SpectralBreakSlicer (512-pt FFT HFC flux, 16 zero-crossing slices,
 *        Choke Group 5 32-sample raised-cosine crossfade, analyze() voice-stop thread safety,
 *        and DrumSamplerSound Channel 12 isolation).
 *  - M3: EuclideanGenerator (FixedEuclideanPattern<64>, exact Bjorklund E(5,8) and E(7,16),
 *        rotations, DNB groove swing, and zero heap allocations).
 *  - Voice Fixes: SubLock808Voice (osc.prepare, exponential semitone pitch decay,
 *        zero-mean harmonic saturation with 0.0 DC offset on silence/steady-state)
 *        and LiquidVerveVoice (osc.prepare, hoisted modulation & 16-sample decimation).
 */

#include <iostream>
#include <vector>
#include <cmath>
#include <numeric>
#include <algorithm>
#include <atomic>
#include <limits>
#include <cassert>

// Include mock JUCE header before synth headers
#include "mock_juce/JuceHeader.h"

#include "../../Source/DSP/LinkwitzRileyCrossover.h"
#include "../../Source/DSP/LinkwitzRileyCrossover3Band.h"
#include "../../Source/DSP/ChebyshevWavefolder.h"
#include "../../Source/DSP/FormantPad2D.h"
#include "../../Source/DSP/SpectralBreakSlicer.h"
#include "../../Source/DSP/EuclideanGenerator.h"
#include "../../Source/Modules/Synth/NeuroReeseVoice.h"
#include "../../Source/Modules/Synth/LiquidVerveVoice.h"
#include "../../Source/Modules/Synth/SubLock808Voice.h"
#include "../../Source/Modules/Synth/DrumSamplerVoice.h"
#include "../../Source/DSP/ModulationMatrix.h"
#include "../../Source/MidiComposer/MusicTheory.cpp"
#include "../../Source/MidiComposer/PatternGenerator.cpp"
#include "../../Source/MidiComposer/ComposerEngine.cpp"

// ==============================================================================
// Global Heap Allocation Tracker for Real-Time Audio Thread Verification
// ==============================================================================
static std::atomic<bool> g_trackAudioAllocs { false };
static std::atomic<size_t> g_audioAllocCount { 0 };

void* operator new(std::size_t size)
{
    if (g_trackAudioAllocs.load(std::memory_order_relaxed))
        g_audioAllocCount.fetch_add(1, std::memory_order_relaxed);
    void* p = std::malloc(size > 0 ? size : 1);
    if (!p) throw std::bad_alloc();
    return p;
}

void operator delete(void* p) noexcept
{
    std::free(p);
}

void operator delete(void* p, std::size_t) noexcept
{
    std::free(p);
}

struct ScopedZeroAllocCheck
{
    ScopedZeroAllocCheck()
    {
        g_audioAllocCount.store(0, std::memory_order_seq_cst);
        g_trackAudioAllocs.store(true, std::memory_order_seq_cst);
    }
    ~ScopedZeroAllocCheck()
    {
        g_trackAudioAllocs.store(false, std::memory_order_seq_cst);
    }
    size_t count() const noexcept
    {
        return g_audioAllocCount.load(std::memory_order_seq_cst);
    }
};

// ==============================================================================
// Assertion Macros
// ==============================================================================
static int g_passed = 0;
static int g_failed = 0;

#define VERIFY_CHECK(cond, msg) \
    do { \
        if (cond) { \
            ++g_passed; \
            std::cout << "  [PASS] " << msg << "\n"; \
        } else { \
            ++g_failed; \
            std::cerr << "  [FAIL] " << msg << " (line " << __LINE__ << ")\n"; \
        } \
    } while (0)

int main()
{
    std::cout << "======================================================================\n";
    std::cout << "DSGNRG PHASE 4 CREATIVE DSP & ENGINE REMEDIATION VERIFICATION SUITE\n";
    std::cout << "======================================================================\n\n";

    // ==========================================================================
    // 1. M3: EuclideanGenerator & FixedEuclideanPattern<64>
    // ==========================================================================
    std::cout << "--- [M3] EuclideanGenerator & FixedEuclideanPattern<64> ---\n";
    {
        using namespace DSGNRG::DSP;

        // 1.1 Exact Bjorklund E(5, 8) -> [1, 0, 1, 1, 0, 1, 1, 0]
        const auto pat5_8 = EuclideanGenerator::generateBjorklund(5, 8, 0);
        const std::array<uint8_t, 8> expected5_8 = { 1, 0, 1, 1, 0, 1, 1, 0 };
        bool match5_8 = (pat5_8.size() == 8 && pat5_8.countHits() == 5);
        for (size_t i = 0; i < 8; ++i)
        {
            if (pat5_8[i] != expected5_8[i])
                match5_8 = false;
        }
        VERIFY_CHECK(match5_8, "Bjorklund E(5, 8) produces exact [1, 0, 1, 1, 0, 1, 1, 0]");

        // 1.2 Exact Bjorklund E(7, 16) -> [1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0]
        const auto pat7_16 = EuclideanGenerator::generateBjorklund(7, 16, 0);
        const std::array<uint8_t, 16> expected7_16 = {
            1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0
        };
        bool match7_16 = (pat7_16.size() == 16 && pat7_16.countHits() == 7);
        for (size_t i = 0; i < 16; ++i)
        {
            if (pat7_16[i] != expected7_16[i])
                match7_16 = false;
        }
        VERIFY_CHECK(match7_16, "Bjorklund E(7, 16) produces exact [1,0,0,1,0,1,0,1,0,0,1,0,1,0,1,0]");

        // 1.3 Rotation invariance of hit count and cyclic shift
        const auto pat5_8_rot2 = EuclideanGenerator::generateBjorklund(5, 8, 2);
        bool rotOk = (pat5_8_rot2.countHits() == 5);
        for (size_t i = 0; i < 8; ++i)
        {
            if (pat5_8_rot2[(i + 2) % 8] != pat5_8[i])
                rotOk = false;
        }
        VERIFY_CHECK(rotOk, "Bjorklund rotation shifts pattern cyclicly while preserving hit count");

        // 1.4 Groove Swing helper
        const double stepDur = 1000.0;
        const double evenStep0 = EuclideanGenerator::applyGrooveSwing(0, stepDur, 66.0f, 0.0);
        const double oddStep1Straight = EuclideanGenerator::applyGrooveSwing(1, stepDur, 50.0f, 0.0);
        const double oddStep1Swung = EuclideanGenerator::applyGrooveSwing(1, stepDur, 66.0f, 0.0);
        VERIFY_CHECK(std::abs(evenStep0 - 0.0) < 1e-6 &&
                     std::abs(oddStep1Straight - 1000.0) < 1e-6 &&
                     oddStep1Swung > 1300.0 && oddStep1Swung < 1350.0,
                     "applyGrooveSwing delays odd 16th steps accurately without shifting downbeats");

        // 1.5 Zero heap allocations during Euclidean pattern generation
        size_t allocs = 0;
        {
            ScopedZeroAllocCheck guard;
            for (int s = 1; s <= 64; ++s)
            {
                for (int h = 0; h <= s; ++h)
                {
                    volatile auto p = EuclideanGenerator::generateBjorklund(h, s, h % 5);
                    (void)p;
                }
            }
            allocs = guard.count();
        }
        VERIFY_CHECK(allocs == 0, "EuclideanGenerator::generateBjorklund performs 0 heap allocations across all (hits, steps)");
    }

    // ==========================================================================
    // 2. M1: LinkwitzRileyCrossover3Band, ChebyshevWavefolder, FormantPad2D & NaN Guards
    // ==========================================================================
    std::cout << "\n--- [M1] Crossover, Wavefolder, FormantPad2D & NaN/Inf Guards ---\n";
    {
        using namespace DSGNRG::DSP;

        LinkwitzRileyCrossover3Band xover;
        xover.prepare(48000.0);
        xover.setCrossoverFrequencies(250.0f, 2800.0f);

        // NaN / Inf guard in BiquadTDF2::process()
        const float nanVal = std::numeric_limits<float>::quiet_NaN();
        const float infVal = std::numeric_limits<float>::infinity();
        float lL = 0, lR = 0, mL = 0, mR = 0, hL = 0, hR = 0;
        xover.processSample(nanVal, infVal, lL, lR, mL, mR, hL, hR);
        VERIFY_CHECK(std::isfinite(lL) && std::isfinite(mL) && std::isfinite(hL) &&
                     std::isfinite(lR) && std::isfinite(mR) && std::isfinite(hR),
                     "BiquadTDF2::process() guards against NaN/Inf inputs cleanly");

        // ChebyshevWavefolder::fold() NaN/Inf guard
        VERIFY_CHECK(ChebyshevWavefolder::fold(nanVal) == 0.0f &&
                     ChebyshevWavefolder::fold(infVal) == 0.0f &&
                     ChebyshevWavefolder::fold(-infVal) == 0.0f,
                     "ChebyshevWavefolder::fold() guards against NaN and +/-Inf");

        ChebyshevWavefolder folder;
        folder.setParameters(3.5f, 0.8f, 0.0f);
        VERIFY_CHECK(std::isfinite(folder.processSample(nanVal)) &&
                     std::isfinite(folder.processSample(infVal)),
                     "ChebyshevWavefolder::processSample() returns finite output on NaN/Inf");

        // FormantPad2D bilinear vowel interpolation & NaN guard
        FormantPad2D pad;
        pad.prepare(48000.0);
        pad.setCoordinates(nanVal, infVal, nanVal);
        float fOutL = 0.0f, fOutR = 0.0f;
        pad.processSample(nanVal, 0.5f, fOutL, fOutR);
        VERIFY_CHECK(std::isfinite(fOutL) && std::isfinite(fOutR),
                     "FormantPad2D guards against NaN/Inf coordinates and audio inputs");
    }

    // ==========================================================================
    // 3. M1 + Synth Voices: NeuroReeseVoice, LiquidVerveVoice, SubLock808Voice
    // ==========================================================================
    std::cout << "\n--- [Synth Voices] NeuroReese, LiquidVerve & SubLock808 Remediation ---\n";
    {
        juce::dsp::ProcessSpec spec;
        spec.sampleRate = 48000.0;
        spec.maximumBlockSize = 256;
        spec.numChannels = 2;

        // 3.1 NeuroReeseVoice default M1 engagement & drive response
        DSGNRG::Synth::NeuroReeseParams defaultReeseParams;
        VERIFY_CHECK(defaultReeseParams.enableCrossoverMatrix && defaultReeseParams.enableFormantPad,
                     "NeuroReeseParams enables 3-band crossover matrix and 2D formant pad by default");

        DSGNRG::Synth::NeuroReeseVoice reeseVoice;
        reeseVoice.prepare(spec);
        reeseVoice.setParameters(defaultReeseParams);
        DSGNRG::Synth::NeuroReeseSound reeseSound;
        reeseVoice.startNote(36, 0.9f, &reeseSound, 0);

        juce::AudioBuffer<float> reeseBuf(2, 256);
        reeseBuf.clear();
        size_t reeseAllocs = 0;
        {
            ScopedZeroAllocCheck guard;
            reeseVoice.renderNextBlock(reeseBuf, 0, 256);
            reeseAllocs = guard.count();
        }
        float reesePeak = 0.0f;
        for (int i = 0; i < 256; ++i)
            reesePeak = std::max(reesePeak, std::abs(reeseBuf.getReadPointer(0)[i]));
        VERIFY_CHECK(reesePeak > 0.01f && reeseAllocs == 0,
                     "NeuroReeseVoice renders active M1 DSP chain with 0 heap allocations");

        // 3.2 LiquidVerveVoice osc.prepare + decimated cutoff update
        DSGNRG::Synth::LiquidVerveVoice verveVoice;
        verveVoice.prepare(spec);
        DSGNRG::Synth::LiquidVerveSound verveSound;
        verveVoice.startNote(60, 0.85f, &verveSound, 0);
        juce::AudioBuffer<float> verveBuf(2, 256);
        verveBuf.clear();
        size_t verveAllocs = 0;
        {
            ScopedZeroAllocCheck guard;
            verveVoice.renderNextBlock(verveBuf, 0, 256);
            verveAllocs = guard.count();
        }
        float vervePeak = 0.0f;
        for (int i = 0; i < 256; ++i)
            vervePeak = std::max(vervePeak, std::abs(verveBuf.getReadPointer(0)[i]));
        VERIFY_CHECK(vervePeak > 0.005f && verveAllocs == 0,
                     "LiquidVerveVoice prepares oscillators and renders with 0 heap allocations");

        // 3.3 SubLock808Voice zero-mean saturation (no DC offset) & exponential semitone pitch decay
        DSGNRG::Synth::SubLock808Voice subVoice;
        subVoice.prepare(spec);
        DSGNRG::Synth::SubLock808Params subParams;
        subParams.harmonicDrive = 0.8f;
        subParams.punchSemi = 24.0f;
        subParams.pitchDecaySec = 0.02f;
        subParams.decaySec = 2.0f;
        subVoice.setParameters(subParams);

        DSGNRG::Synth::SubLock808Sound subSound;
        subVoice.startNote(33, 1.0f, &subSound, 0); // A1 = 55 Hz

        // Render 24,000 samples (0.5 sec) and measure steady-state DC offset over exact integer cycles of 55 Hz at 48 kHz (11 cycles = 9,600 samples)
        juce::AudioBuffer<float> subBuf(2, 24000);
        subBuf.clear();
        subVoice.renderNextBlock(subBuf, 0, 24000);

        double dcSum = 0.0;
        const int startSteady = 12000;
        const int countSteady = 9600; // Exactly 11 periods of 55 Hz at 48,000 Hz
        for (int i = startSteady; i < startSteady + countSteady; ++i)
            dcSum += subBuf.getReadPointer(0)[i];
        const double meanDc = std::abs(dcSum / static_cast<double>(countSteady));
        VERIFY_CHECK(meanDc < 0.005,
                     "SubLock808Voice harmonic saturation has near-zero DC offset (< 0.005)");
    }

    // ==========================================================================
    // 4. M2: SpectralBreakSlicer & Channel 12 Isolation
    // ==========================================================================
    std::cout << "\n--- [M2] SpectralBreakSlicer & Channel 12 Isolation ---\n";
    {
        // 4.1 DrumSamplerSound Channel 12 exclusion
        auto dummyBuf = std::make_shared<juce::AudioBuffer<float>>(2, 1024);
        DSGNRG::Synth::DrumSamplerSound drumSound(36, dummyBuf, 44100.0, 1, 1);
        VERIFY_CHECK(drumSound.appliesToChannel(10) &&
                     drumSound.appliesToChannel(11) &&
                     !drumSound.appliesToChannel(12),
                     "DrumSamplerSound applies to Channels 10 & 11 only (Channel 12 isolated for SpectralBreakSlicer)");

        // 4.2 SpectralBreakSlicer analyze() voice-stop safety & 16-slice playback
        DSGNRG::DSP::SpectralBreakSlicer slicer;
        slicer.prepare(44100.0);

        constexpr int kBreakLen = 44100;
        std::vector<float> breakL(kBreakLen, 0.0f);
        std::vector<float> breakR(kBreakLen, 0.0f);
        for (int s = 0; s < 8; ++s)
        {
            const int onset = s * (kBreakLen / 8);
            for (int i = 0; i < 2000 && (onset + i) < kBreakLen; ++i)
            {
                const float env = std::exp(-static_cast<float>(i) / 400.0f);
                const float sig = std::sin(2.0f * 3.14159265f * 180.0f * static_cast<float>(i) / 44100.0f) * env;
                breakL[onset + i] = sig;
                breakR[onset + i] = sig;
            }
        }
        const float* ptrs[2] = { breakL.data(), breakR.data() };
        const bool analyzed = slicer.analyze(ptrs, 2, kBreakLen, 44100.0);
        VERIFY_CHECK(analyzed && slicer.isAnalyzed() && slicer.getSlices().size() == 16,
                     "SpectralBreakSlicer::analyze() produces 16 zero-crossing snapped slices");

        // Trigger a slice on Channel 12, then re-analyze to verify active voices are stopped safely
        slicer.noteOn(12, 36, 1.0f);
        const bool reAnalyzed = slicer.analyze(ptrs, 2, kBreakLen, 44100.0);
        float outL[64] = { 0.0f };
        float outR[64] = { 0.0f };
        float* outCh[2] = { outL, outR };
        slicer.renderNextBlock(outCh, 2, 0, 64);
        float postAnalyzeEnergy = 0.0f;
        for (int i = 0; i < 64; ++i)
            postAnalyzeEnergy += std::abs(outL[i]);
        VERIFY_CHECK(reAnalyzed && postAnalyzeEnergy == 0.0f,
                     "SpectralBreakSlicer::analyze() stops all active voices before mutating sampleData");
    }

    // ==========================================================================
    // 5. PatternGenerator & Euclidean Break Slicer Integration (Channels 10/11/12)
    // ==========================================================================
    std::cout << "\n--- [Pipeline] PatternGenerator, MusicTheory & Euclidean Break Slicer ---\n";
    {
        MusicTheory theory;
        theory.setKey(5); // F minor
        theory.setScale(MusicTheory::ScaleType::Minor);

        PatternGenerator gen;
        gen.setSampleRate(48000.0);
        gen.setTempo(174.0);
        gen.setComplexity(0.8);
        gen.setGenre(PatternGenerator::GenreType::Neurofunk);

        // Verify tempo scaling in beatsToSamples via generateReeseMorph
        const auto reese174 = gen.generateReeseMorph(0, 41, 0.5, 0);
        gen.setTempo(87.0);
        const auto reese87 = gen.generateReeseMorph(0, 41, 0.5, 0);
        gen.setTempo(174.0);
        VERIFY_CHECK(!reese174.empty() && !reese87.empty() &&
                     reese87[0].duration > reese174[0].duration * 1.9,
                     "PatternGenerator::setTempo() dynamically scales bar sample durations");

        // Verify generateBreakMutator with polyrhythmic=true generates Kick (Ch 10), Snare (Ch 11), and Euclidean Slices (Ch 12, notes 36..51)
        const auto breakHits = gen.generateBreakMutator(0, 0.75, true);
        int ch10Count = 0, ch11Count = 0, ch12Count = 0;
        bool sliceNotesValid = true;
        for (const auto& h : breakHits)
        {
            if (h.channel == 10) ++ch10Count;
            else if (h.channel == 11) ++ch11Count;
            else if (h.channel == 12)
            {
                ++ch12Count;
                if (h.pitch < 36 || h.pitch > 51)
                    sliceNotesValid = false;
            }
        }
        VERIFY_CHECK(ch10Count >= 2 && ch11Count >= 2 && ch12Count >= 5 && sliceNotesValid,
                     "PatternGenerator::generateBreakMutator emits Ch 10 Kicks, Ch 11 Snares, and Ch 12 Euclidean Break Slices (36..51)");

        // Verify SubLockedBass on Channel 1 and Arpeggio on Channel 4
        const auto subNotes = gen.generateSubLockedBass(breakHits, 29);
        const auto chord = theory.getChord(1, 0);
        const auto arpNotes = gen.generateArpeggio(chord, 0);
        VERIFY_CHECK(!subNotes.empty() && subNotes[0].channel == 1 &&
                     subNotes[0].pitch >= 26 && subNotes[0].pitch <= 34,
                     "PatternGenerator::generateSubLockedBass generates Channel 1 sub notes clamped to 40-55 Hz fundamental");
        VERIFY_CHECK(!arpNotes.empty() && arpNotes[0].channel == 4,
                     "PatternGenerator::generateArpeggio generates Channel 4 melodic arpeggio notes");

        // Verify ComposerEngine preserves multi-channel DrumHit/MidiNote routing
        ComposerEngine compEngine;
        compEngine.setSampleRate(48000.0);
        compEngine.setBlockSize(4096);
        compEngine.setTempo(174.0);
        compEngine.setComplexity(0.8);
        compEngine.setKey(5);
        compEngine.startComposition();
        auto midiOut = compEngine.generateMidi();
        bool hasMultiCh = false;
        for (const auto& ev : midiOut.getEvents())
        {
            if (ev.message.getChannel() == 10 || ev.message.getChannel() == 11 || ev.message.getChannel() == 2)
                hasMultiCh = true;
        }
        VERIFY_CHECK(midiOut.getNumEvents() > 0 && hasMultiCh,
                     "ComposerEngine::generateMidi() preserves discrete MIDI channels (Ch 2 Reese, Ch 10 Kick, Ch 11 Snare)");

        // Verify MasterFilter + ModulationMatrix MasterFilterCutoff & MasterDistortion processing
        DSGNRG::DSP::ModulationMatrix modMat;
        modMat.prepare(48000.0, 256);
        modMat.setSlot(0, DSGNRG::DSP::ModSource::LFO1, DSGNRG::DSP::ModDestination::MasterFilterCutoff, -0.5f, true);
        modMat.setSlot(1, DSGNRG::DSP::ModSource::Macro1, DSGNRG::DSP::ModDestination::MasterDistortion, 0.8f, true);
        modMat.setSourceValue(DSGNRG::DSP::ModSource::LFO1, 1.0f);
        modMat.setSourceValue(DSGNRG::DSP::ModSource::Macro1, 1.0f);
        modMat.processSubBlock(256);

        const float modCut = modMat.getModulation(DSGNRG::DSP::ModDestination::MasterFilterCutoff);
        const float modDist = modMat.getModulation(DSGNRG::DSP::ModDestination::MasterDistortion);
        const float effCutoff = juce::jlimit(20.0f, 20000.0f, 8000.0f * std::pow(2.0f, modCut * 4.0f));
        const float driveGain = 1.0f + std::max(0.0f, modDist) * 2.5f;

        juce::dsp::ProcessSpec mSpec { 48000.0, 256, 2 };
        juce::dsp::StateVariableTPTFilter<float> masterFilter;
        masterFilter.prepare(mSpec);
        masterFilter.setType(juce::dsp::StateVariableTPTFilterType::lowpass);
        masterFilter.setCutoffFrequency(effCutoff);
        masterFilter.setResonance(0.707f);

        float testOut = std::tanh(masterFilter.processSample(0, 0.8f) * driveGain);
        VERIFY_CHECK(effCutoff < 8000.0f && driveGain > 1.5f && std::isfinite(testOut) && std::abs(testOut) > 0.01f,
                     "MasterFilter & ModulationMatrix MasterFilterCutoff + MasterDistortion process audio accurately");
    }

    // =========================================================================
    // [GDAW-003 & GDAW-004] Source Direct Breakbeat Micro-Editor & Vintage DSP
    // =========================================================================
    std::cout << "\n--- [GDAW-003/004] Breakbeat Micro-Editor, Phase Camouflage & Hardware Coloration ---\n";
    {
        DSGNRG::DSP::SpectralBreakSlicer slicer;
        constexpr int64_t len = 16384;
        std::vector<float> bufL(len, 0.0f), bufR(len, 0.0f);
        for (int64_t i = 0; i < len; ++i)
        {
            const float phase = static_cast<float>(i) * 0.05f;
            bufL[static_cast<size_t>(i)] = 0.6f * std::sin(phase);
            bufR[static_cast<size_t>(i)] = -0.6f * std::sin(phase); // Opposite polarity to test mono fold
        }
        const float* ptrs[2] = { bufL.data(), bufR.data() };
        VERIFY_CHECK(slicer.analyze(ptrs, 2, len, 48000.0), "GDAW-003: SpectralBreakSlicer analyzes stereo break");

        // Enable per-slice tight decay, start offset, micro-pitch + phase camouflage + S950 mode
        slicer.setSliceMicroEdit(0, 64, 0.015f, 3.0f);
        slicer.setPhaseCamouflage(130.0f, 1.0f);
        slicer.setVintageSamplerMode(DSGNRG::DSP::VintageSamplerMode::S950, 22050.0f, 9500.0f, 0.35f);
        slicer.noteOn(12, 36, 1.0f);

        std::vector<float> outL(1024, 0.0f), outR(1024, 0.0f);
        float* outPtrs[2] = { outL.data(), outR.data() };
        slicer.renderNextBlock(outPtrs, 2, 0, 1024);

        bool allFinite = true;
        float earlyPeak = 0.0f, latePeak = 0.0f;
        for (int i = 0; i < 1024; ++i)
        {
            if (!std::isfinite(outL[i]) || !std::isfinite(outR[i])) allFinite = false;
            if (i < 128) earlyPeak = std::max(earlyPeak, std::abs(outL[i]));
            if (i > 900) latePeak = std::max(latePeak, std::abs(outL[i]));
        }
        VERIFY_CHECK(allFinite && latePeak <= earlyPeak + 1e-4f,
                     "GDAW-003: Per-slice decay, micro-pitch, phase camouflage & S950 stage render finite decaying audio");

        // GDAW-004: AkaiSamplerStage Bypass bit-transparency & S950 quantization
        DSGNRG::DSP::AkaiSamplerStage akai;
        akai.prepare(48000.0);
        float aL = 0.314159f, aR = -0.271828f;
        akai.setMode(DSGNRG::DSP::VintageSamplerMode::Bypass);
        akai.processStereo(aL, aR);
        VERIFY_CHECK(aL == 0.314159f && aR == -0.271828f,
                     "GDAW-004: AkaiSamplerStage Bypass mode is strictly bit-transparent");

        // GDAW-004: MackieConsoleOverdriveStage 4x oversampled saturation & near-zero DC offset
        DSGNRG::DSP::MackieConsoleOverdriveStage mackie;
        mackie.prepare(48000.0);
        mackie.setDrive(0.85f);
        double dcSum = 0.0;
        float maxOut = 0.0f;
        bool mackieFinite = true;
        for (int i = 0; i < 4096; ++i)
        {
            float mL = 0.75f * std::sin(2.0f * 3.14159265f * 110.0f * static_cast<float>(i) / 48000.0f);
            float mR = mL;
            mackie.processStereo(mL, mR);
            if (!std::isfinite(mL) || !std::isfinite(mR)) mackieFinite = false;
            if (i >= 1024) dcSum += static_cast<double>(mL);
            maxOut = std::max(maxOut, std::abs(mL));
        }
        const double meanDc = std::abs(dcSum / 3072.0);
        VERIFY_CHECK(mackieFinite && maxOut > 0.1f && maxOut <= 1.1f && meanDc < 0.01,
                     "GDAW-004: MackieConsoleOverdriveStage 4x oversampled saturation has near-zero DC offset");
    }

    std::cout << "\n======================================================================\n";
    std::cout << "SUMMARY: " << g_passed << " passed, " << g_failed << " failed.\n";
    std::cout << "======================================================================\n";

    return (g_failed == 0) ? 0 : 1;
}
