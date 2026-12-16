/*
  ==============================================================================

    Chord Detector Implementation
    
    DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#include "ChordDetector.h"

//==============================================================================
ChordDetector::ChordDetector()
{
    // Initialize buffers
    std::fill(yinBuffer.begin(), yinBuffer.end(), 0.0f);
    std::fill(differenceFunction.begin(), differenceFunction.end(), 0.0f);
    std::fill(cumulativeDifference.begin(), cumulativeDifference.end(), 0.0f);
    
    // Initialize chord templates
    initializeChordTemplates();
}

ChordDetector::~ChordDetector() = default;

//==============================================================================
void ChordDetector::prepare(double newSampleRate, int maxBlockSize)
{
    sampleRate = newSampleRate;
    blockSize = maxBlockSize;
    
    // Prepare input buffer
    inputBuffer.setSize(1, yinBufferSize * 2);
    inputBuffer.clear();
    inputBufferWritePosition = 0;
    
    reset();
}

void ChordDetector::reset()
{
    inputBuffer.clear();
    inputBufferWritePosition = 0;
    
    std::fill(yinBuffer.begin(), yinBuffer.end(), 0.0f);
    std::fill(differenceFunction.begin(), differenceFunction.end(), 0.0f);
    std::fill(cumulativeDifference.begin(), cumulativeDifference.end(), 0.0f);
    
    chromaAnalyzer.reset();
    
    currentPitch = 0.0f;
    currentChordName = "No Chord";
    currentConfidence = 0.0f;
    frameCounter = 0;
}

//==============================================================================
juce::String ChordDetector::processSamples(const float* samples, int numSamples)
{
    if (sampleRate <= 0.0 || numSamples <= 0)
        return currentChordName;
    
    // Add samples to input buffer
    auto* inputData = inputBuffer.getWritePointer(0);
    
    for (int i = 0; i < numSamples; ++i)
    {
        inputData[inputBufferWritePosition] = samples[i];
        inputBufferWritePosition = (inputBufferWritePosition + 1) % inputBuffer.getNumSamples();
        frameCounter++;
        
        // Process every hop (1/4 of buffer size for good time resolution)
        if (frameCounter % (yinBufferSize / 4) == 0)
        {
            // Copy data for YIN analysis
            int readPos = (inputBufferWritePosition - yinBufferSize + inputBuffer.getNumSamples()) % inputBuffer.getNumSamples();
            
            for (int j = 0; j < yinBufferSize; ++j)
            {
                yinBuffer[j] = inputData[(readPos + j) % inputBuffer.getNumSamples()];
            }
            
            // Perform pitch detection using YIN
            float detectedPitch = performYINAnalysis();
            
            if (detectedPitch > 0.0f)
            {
                currentPitch = detectedPitch;
                updateChromaVector(detectedPitch);
                
                // Smooth chroma vector for stability
                smoothChromaVector();
                
                // Match against chord templates
                juce::String detectedChord = matchChordTemplate();
                if (detectedChord != "No Chord")
                {
                    currentChordName = detectedChord;
                }
            }
        }
    }
    
    return currentChordName;
}

//==============================================================================
float ChordDetector::performYINAnalysis()
{
    // Step 1: Calculate difference function
    calculateDifferenceFunction();
    
    // Step 2: Calculate cumulative mean normalized difference function
    calculateCumulativeDifference();
    
    // Step 3: Find absolute minimum below threshold
    int minIndex = findAbsoluteMinimum();
    
    if (minIndex <= 0)
        return 0.0f; // No pitch detected
    
    // Step 4: Parabolic interpolation for better accuracy
    float interpolatedPeriod = parabolicInterpolation(minIndex);
    
    // Convert period to frequency
    float frequency = static_cast<float>(sampleRate) / interpolatedPeriod;
    
    // Validate frequency range
    if (frequency < minFrequency || frequency > maxFrequency)
        return 0.0f;
    
    return frequency;
}

void ChordDetector::calculateDifferenceFunction()
{
    for (int tau = 0; tau < yinHalfBufferSize; ++tau)
    {
        float sum = 0.0f;
        
        for (int j = 0; j < yinHalfBufferSize; ++j)
        {
            float diff = yinBuffer[j] - yinBuffer[j + tau];
            sum += diff * diff;
        }
        
        differenceFunction[tau] = sum;
    }
}

void ChordDetector::calculateCumulativeDifference()
{
    cumulativeDifference[0] = 1.0f;
    
    float runningSum = 0.0f;
    
    for (int tau = 1; tau < yinHalfBufferSize; ++tau)
    {
        runningSum += differenceFunction[tau];
        
        if (runningSum == 0.0f)
        {
            cumulativeDifference[tau] = 1.0f;
        }
        else
        {
            cumulativeDifference[tau] = differenceFunction[tau] / (runningSum / static_cast<float>(tau));
        }
    }
}

int ChordDetector::findAbsoluteMinimum() const
{
    // Find first point below threshold
    int tau = 1;
    while (tau < yinHalfBufferSize && cumulativeDifference[tau] > yinThreshold)
        tau++;
    
    if (tau >= yinHalfBufferSize)
        return 0; // No minimum found
    
    // Find absolute minimum starting from first point below threshold
    int minTau = tau;
    float minValue = cumulativeDifference[tau];
    
    while (tau < yinHalfBufferSize)
    {
        if (cumulativeDifference[tau] < minValue)
        {
            minValue = cumulativeDifference[tau];
            minTau = tau;
        }
        tau++;
    }
    
    return minTau;
}

float ChordDetector::parabolicInterpolation(int minIndex) const
{
    if (minIndex <= 0 || minIndex >= yinHalfBufferSize - 1)
        return static_cast<float>(minIndex);
    
    float y1 = cumulativeDifference[minIndex - 1];
    float y2 = cumulativeDifference[minIndex];
    float y3 = cumulativeDifference[minIndex + 1];
    
    float a = (y1 - 2.0f * y2 + y3) * 0.5f;
    float b = (y3 - y1) * 0.5f;
    
    float betterTau = static_cast<float>(minIndex);
    
    if (a != 0.0f)
    {
        betterTau -= b / (2.0f * a);
    }
    
    return betterTau;
}

//==============================================================================
void ChordDetector::updateChromaVector(float fundamentalFreq)
{
    // Reset current chroma vector
    std::fill(chromaAnalyzer.chromaVector.begin(), chromaAnalyzer.chromaVector.end(), 0.0f);
    
    // Add fundamental and harmonics to chroma vector
    for (int harmonic = 1; harmonic <= harmonicsToConsider; ++harmonic)
    {
        float frequency = fundamentalFreq * static_cast<float>(harmonic);
        
        if (frequency > maxFrequency)
            break;
        
        float chromaBin = frequencyToChroma(frequency);
        int binIndex = static_cast<int>(chromaBin) % chromaBins;
        
        // Weight decreases with harmonic number
        float weight = 1.0f / static_cast<float>(harmonic);
        chromaAnalyzer.chromaVector[binIndex] += weight;
    }
    
    // Normalize chroma vector
    float sum = 0.0f;
    for (float value : chromaAnalyzer.chromaVector)
        sum += value;
    
    if (sum > 0.0f)
    {
        for (float& value : chromaAnalyzer.chromaVector)
            value /= sum;
    }
}

void ChordDetector::smoothChromaVector()
{
    float factor = chromaAnalyzer.chromaSmoothingFactor;
    
    for (int i = 0; i < chromaBins; ++i)
    {
        chromaAnalyzer.smoothedChroma[i] = chromaAnalyzer.smoothedChroma[i] * (1.0f - factor) +
                                          chromaAnalyzer.chromaVector[i] * factor;
    }
}

juce::String ChordDetector::matchChordTemplate() const
{
    float bestCorrelation = 0.0f;
    juce::String bestChord = "No Chord";
    
    // Test all chord templates
    for (const auto& chordTemplate : chordTemplates)
    {
        float correlation = calculateTemplateCorrelation(chordTemplate);
        
        // Weight by template importance
        correlation *= chordTemplate.weight;
        
        if (correlation > bestCorrelation)
        {
            bestCorrelation = correlation;
            bestChord = chordTemplate.name;
        }
    }
    
    // Set confidence based on best correlation (const_cast needed for const method)
    const_cast<ChordDetector*>(this)->currentConfidence = juce::jlimit(0.0f, 1.0f, bestCorrelation);
    
    // Only return chord if correlation is above threshold
    float threshold = 0.3f * sensitivity; // Adjustable with sensitivity
    
    return (bestCorrelation > threshold) ? bestChord : "No Chord";
}

float ChordDetector::calculateTemplateCorrelation(const ChordTemplate& chordTemplate) const
{
    float correlation = 0.0f;
    float templateMagnitude = 0.0f;
    float chromaMagnitude = 0.0f;
    
    // Calculate dot product and magnitudes
    for (int i = 0; i < chromaBins; ++i)
    {
        correlation += chromaAnalyzer.smoothedChroma[i] * chordTemplate.pattern[i];
        templateMagnitude += chordTemplate.pattern[i] * chordTemplate.pattern[i];
        chromaMagnitude += chromaAnalyzer.smoothedChroma[i] * chromaAnalyzer.smoothedChroma[i];
    }
    
    // Normalize correlation (cosine similarity)
    float denominator = std::sqrt(templateMagnitude * chromaMagnitude);
    
    if (denominator > 0.0f)
        correlation /= denominator;
    
    return juce::jlimit(0.0f, 1.0f, correlation);
}

//==============================================================================
void ChordDetector::initializeChordTemplates()
{
    chordTemplates.clear();
    
    // Major chords
    chordTemplates.emplace_back("C", std::vector<int>{0, 4, 7}, 1.0f);      // C E G
    chordTemplates.emplace_back("C#", std::vector<int>{1, 5, 8}, 0.8f);     // C# F G#
    chordTemplates.emplace_back("D", std::vector<int>{2, 6, 9}, 1.0f);      // D F# A
    chordTemplates.emplace_back("D#", std::vector<int>{3, 7, 10}, 0.8f);    // D# G A#
    chordTemplates.emplace_back("E", std::vector<int>{4, 8, 11}, 1.0f);     // E G# B
    chordTemplates.emplace_back("F", std::vector<int>{5, 9, 0}, 1.0f);      // F A C
    chordTemplates.emplace_back("F#", std::vector<int>{6, 10, 1}, 0.8f);    // F# A# C#
    chordTemplates.emplace_back("G", std::vector<int>{7, 11, 2}, 1.0f);     // G B D
    chordTemplates.emplace_back("G#", std::vector<int>{8, 0, 3}, 0.8f);     // G# C D#
    chordTemplates.emplace_back("A", std::vector<int>{9, 1, 4}, 1.0f);      // A C# E
    chordTemplates.emplace_back("A#", std::vector<int>{10, 2, 5}, 0.8f);    // A# D F
    chordTemplates.emplace_back("B", std::vector<int>{11, 3, 6}, 1.0f);     // B D# F#
    
    // Minor chords
    chordTemplates.emplace_back("Cm", std::vector<int>{0, 3, 7}, 1.0f);     // C Eb G
    chordTemplates.emplace_back("C#m", std::vector<int>{1, 4, 8}, 0.8f);    // C# E G#
    chordTemplates.emplace_back("Dm", std::vector<int>{2, 5, 9}, 1.0f);     // D F A
    chordTemplates.emplace_back("D#m", std::vector<int>{3, 6, 10}, 0.8f);   // D# F# A#
    chordTemplates.emplace_back("Em", std::vector<int>{4, 7, 11}, 1.0f);    // E G B
    chordTemplates.emplace_back("Fm", std::vector<int>{5, 8, 0}, 1.0f);     // F Ab C
    chordTemplates.emplace_back("F#m", std::vector<int>{6, 9, 1}, 0.8f);    // F# A C#
    chordTemplates.emplace_back("Gm", std::vector<int>{7, 10, 2}, 1.0f);    // G Bb D
    chordTemplates.emplace_back("G#m", std::vector<int>{8, 11, 3}, 0.8f);   // G# B D#
    chordTemplates.emplace_back("Am", std::vector<int>{9, 0, 4}, 1.0f);     // A C E
    chordTemplates.emplace_back("A#m", std::vector<int>{10, 1, 5}, 0.8f);   // A# C# F
    chordTemplates.emplace_back("Bm", std::vector<int>{11, 2, 6}, 1.0f);    // B D F#
    
    // Some seventh chords (lower priority)
    chordTemplates.emplace_back("C7", std::vector<int>{0, 4, 7, 10}, 0.6f); // C E G Bb
    chordTemplates.emplace_back("G7", std::vector<int>{7, 11, 2, 5}, 0.6f); // G B D F
    chordTemplates.emplace_back("F7", std::vector<int>{5, 9, 0, 3}, 0.6f);  // F A C Eb
}

float ChordDetector::frequencyToChroma(float frequency) const
{
    if (frequency <= 0.0f)
        return 0.0f;
    
    // Convert frequency to MIDI note number
    float midiNote = 69.0f + 12.0f * std::log2(frequency / 440.0f);
    
    // Convert to chroma (0-11)
    float chroma = std::fmod(midiNote, 12.0f);
    
    if (chroma < 0.0f)
        chroma += 12.0f;
    
    return chroma;
}

//==============================================================================
void ChordDetector::setSensitivity(float newSensitivity)
{
    sensitivity = juce::jlimit(0.0f, 1.0f, newSensitivity);
    
    // Adjust chroma smoothing based on sensitivity
    chromaAnalyzer.chromaSmoothingFactor = 0.1f + sensitivity * 0.4f; // 0.1 to 0.5
}

void ChordDetector::setPitchRange(float minFreq, float maxFreq)
{
    minFrequency = juce::jmax(20.0f, minFreq);
    maxFrequency = juce::jmin(20000.0f, maxFreq);
}