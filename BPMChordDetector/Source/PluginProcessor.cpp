/*
  ==============================================================================

    DSGNRG Spectral BPM Detector VST3
    Copyright (c) 2025 DSGNRG/NeuroMod
    
    Licensed under BSD-3-Clause License

  ==============================================================================
*/

#include "PluginProcessor.h"
#include "UI/PluginEditor.h"

//==============================================================================
BPMChordDetectorProcessor::BPMChordDetectorProcessor()
#ifndef JucePlugin_PreferredChannelConfigurations
     : AudioProcessor (BusesProperties()
                     #if ! JucePlugin_IsMidiEffect
                      #if ! JucePlugin_IsSynth
                       .withInput  ("Input",  juce::AudioChannelSet::stereo(), true)
                      #endif
                       .withOutput ("Output", juce::AudioChannelSet::stereo(), true)
                     #endif
                       )
#endif
{
    bpmDetector = std::make_unique<BPMDetector>();
}

BPMChordDetectorProcessor::~BPMChordDetectorProcessor()
{
}

//==============================================================================
const juce::String BPMChordDetectorProcessor::getName() const
{
    return JucePlugin_Name;
}

bool BPMChordDetectorProcessor::acceptsMidi() const
{
   #if JucePlugin_WantsMidiInput
    return true;
   #else
    return false;
   #endif
}

bool BPMChordDetectorProcessor::producesMidi() const
{
   #if JucePlugin_ProducesMidiOutput
    return true;
   #else
    return false;
   #endif
}

bool BPMChordDetectorProcessor::isMidiEffect() const
{
   #if JucePlugin_IsMidiEffect
    return true;
   #else
    return false;
   #endif
}

double BPMChordDetectorProcessor::getTailLengthSeconds() const
{
    return 0.0;
}

int BPMChordDetectorProcessor::getNumPrograms()
{
    return 1;   // NB: some hosts don't cope very well if you tell them there are 0 programs,
                // so this should be at least 1, even if you're not really implementing programs.
}

int BPMChordDetectorProcessor::getCurrentProgram()
{
    return 0;
}

void BPMChordDetectorProcessor::setCurrentProgram (int index)
{
    juce::ignoreUnused(index);
}

const juce::String BPMChordDetectorProcessor::getProgramName (int index)
{
    juce::ignoreUnused(index);
    return {};
}

void BPMChordDetectorProcessor::changeProgramName (int index, const juce::String& newName)
{
    juce::ignoreUnused(index, newName);
}

//==============================================================================
void BPMChordDetectorProcessor::prepareToPlay (double newSampleRate, int newSamplesPerBlock)
{
    sampleRate = newSampleRate;
    blockSize = newSamplesPerBlock;
    monoAnalysisBuffer.setSize(1, juce::jmax(1, newSamplesPerBlock), false, false, true);
    monoAnalysisBuffer.clear();
    if (bpmDetector)
    {
        bpmDetector->prepare(newSampleRate, newSamplesPerBlock);
        bpmDetector->setSensitivity(sensitivity.load());
    }
}

void BPMChordDetectorProcessor::releaseResources()
{
    if (bpmDetector)
        bpmDetector->reset();
}

#ifndef JucePlugin_PreferredChannelConfigurations
bool BPMChordDetectorProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
  #if JucePlugin_IsMidiEffect
    juce::ignoreUnused (layouts);
    return true;
  #else
    // This is the place where you check if the layout is supported.
    // In this template code we only support mono or stereo.
    if (layouts.getMainOutputChannelSet() != juce::AudioChannelSet::mono()
     && layouts.getMainOutputChannelSet() != juce::AudioChannelSet::stereo())
        return false;

    // This checks if the input layout matches the output layout
   #if ! JucePlugin_IsSynth
    if (layouts.getMainOutputChannelSet() != layouts.getMainInputChannelSet())
        return false;
   #endif

    return true;
  #endif
}
#endif

void BPMChordDetectorProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiMessages)
{
    juce::ScopedNoDenormals noDenormals;
    const auto totalNumInputChannels = getTotalNumInputChannels();
    const auto totalNumOutputChannels = getTotalNumOutputChannels();

    // Clear unused output channels
    for (auto i = totalNumInputChannels; i < totalNumOutputChannels; ++i)
        buffer.clear(i, 0, buffer.getNumSamples());

    if (!analysisEnabled.load())
        return;

    const int numSamples = buffer.getNumSamples();
    if (numSamples <= 0 || totalNumInputChannels <= 0)
        return;

    // Mixdown to mono
    monoAnalysisBuffer.setSize(1, numSamples, false, false, true);
    monoAnalysisBuffer.clear();

    auto* monoData = monoAnalysisBuffer.getWritePointer(0);
    for (int channel = 0; channel < totalNumInputChannels; ++channel)
    {
        const auto* channelData = buffer.getReadPointer(channel);
        juce::FloatVectorOperations::add(monoData, channelData, numSamples);
    }
    juce::FloatVectorOperations::multiply(monoData, 1.0f / totalNumInputChannels, numSamples);

    // Process BPM detection
    if (bpmDetector)
    {
        const float bpm = bpmDetector->processSamples(monoData, numSamples);
        currentBPM.store(bpm);
        confidenceLevel.store(bpmDetector->getConfidence());
    }
}

//==============================================================================
bool BPMChordDetectorProcessor::hasEditor() const
{
    return true; // (change this to false if you choose to not supply an editor)
}

juce::AudioProcessorEditor* BPMChordDetectorProcessor::createEditor()
{
#if JUCE_UNIT_TESTS
    return nullptr;
#else
    return new BPMChordDetectorEditor (*this);
#endif
}

//==============================================================================
void BPMChordDetectorProcessor::getStateInformation (juce::MemoryBlock& destData)
{
    std::unique_ptr<juce::XmlElement> xml = std::make_unique<juce::XmlElement>("BPMChordDetectorSettings");
    
    xml->setAttribute("analysisEnabled", analysisEnabled.load());
    xml->setAttribute("sensitivity", sensitivity.load());
    xml->setAttribute("currentBPM", currentBPM.load());
    
    copyXmlToBinary(*xml, destData);
}

void BPMChordDetectorProcessor::setStateInformation (const void* data, int sizeInBytes)
{
    std::unique_ptr<juce::XmlElement> xmlState = getXmlFromBinary(data, sizeInBytes);
    
    if (xmlState && xmlState->hasTagName("BPMChordDetectorSettings"))
    {
        analysisEnabled.store(xmlState->getBoolAttribute("analysisEnabled", true));
        setSensitivity(static_cast<float>(xmlState->getDoubleAttribute("sensitivity", 0.75)));
        currentBPM.store(static_cast<float>(xmlState->getDoubleAttribute("currentBPM", 0.0)));
    }
}

void BPMChordDetectorProcessor::setAnalysisEnabled(bool enabled)
{
    analysisEnabled.store(enabled);
    if (!enabled)
        clearAnalysisOutputs();
}

void BPMChordDetectorProcessor::resetAnalysisState()
{
    clearAnalysisOutputs();
    if (bpmDetector)
        bpmDetector->reset();
}

void BPMChordDetectorProcessor::setSensitivity(float newSensitivity)
{
    float clamped = juce::jlimit(0.0f, 1.0f, newSensitivity);
    sensitivity.store(clamped);
    if (bpmDetector)
        bpmDetector->setSensitivity(clamped);
}

void BPMChordDetectorProcessor::clearAnalysisOutputs()
{
    currentBPM.store(0.0f);
    confidenceLevel.store(0.0f);
}

void BPMChordDetectorProcessor::provideWaveformData(juce::AudioBuffer<float>& buffer)
{
    if (buffer.getNumSamples() > 0 && buffer.getNumChannels() > 0)
    {
        waveformBuffer.setSize(1, buffer.getNumSamples());
        waveformBuffer.copyFrom(0, 0, buffer.getReadPointer(0), buffer.getNumSamples());
    }
}

void BPMChordDetectorProcessor::provideBeatMarkers(const std::vector<int>& markers)
{
    beatMarkers = markers;
}

void BPMChordDetectorProcessor::syncWithHostTempo(bool enable)
{
    // Implementation for syncing with host tempo
    // Placeholder: Add logic to sync BPM with host
}

void BPMChordDetectorProcessor::setBPM(float bpm)
{
    currentBPM.store(bpm);
}

void BPMChordDetectorProcessor::setFilterType(FilterType type)
{
    // Implementation for setting filter type
    // Placeholder: Add logic to configure DSP filter
}

bool BPMChordDetectorProcessor::isBeatDetected() const
{
    // Implementation for beat detection
    // Placeholder: Return true if a beat is detected
    return false;
}

juce::AudioBuffer<float> BPMChordDetectorProcessor::getWaveform() const
{
    // Implementation for retrieving waveform data
    // Placeholder: Return a copy of the waveform buffer
    return waveformBuffer;
}

//==============================================================================
// This creates new instances of the plugin
juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new BPMChordDetectorProcessor();
}