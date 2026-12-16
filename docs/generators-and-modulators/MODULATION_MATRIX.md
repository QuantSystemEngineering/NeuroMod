# Modulation Matrix & Automation Timeline

## 1. Real-Time Modulation Matrix (`Source/DSP/ModulationMatrix.h`)
- **Zero-Allocation RT Design**: Fixed-capacity slot array (`kMaxSlots`) with anti-zipper smoothing.
- **Sources (`ModSource`)**: `Macro1`, `Macro2`, LFOs, Envelope Follower (`envFollowerState` tracked from master bus peak), Velocity, Keytrack.
- **Destinations (`ModDestination`)**: `MasterFilterCutoff`, `MasterDistortion`, Reese Cutoff/Morph/Drive, SubLock PitchDecay/Drive/Glide, Drum Pitch.
- **State Persistence**: Serialized/restored in `DSGNRGAudioProcessor::getStateInformation()` / `setStateInformation()` under `<ModulationMatrix>`.

## 2. Automation Timeline Engine (`Source/Core/AutomationTimelineEngine.h`)
- Evaluates track-level and composite clip-layer automation curves sample-accurately on the audio thread (`processBlock()`), dispatching normalized parameter updates to APVTS and hosted VST3 plugins via `PluginHostManager::setPluginParameterRT()`.
- **Frontend Recording Modes (`App.tsx` / `AutomationTypes.ts`)**:
  - **Touch**: Writes parameter changes while the control is held, returning to existing curve on release.
  - **Latch**: Holds the last touched value until playback stops.
  - **Write**: Continuously overwrites the automation lane during playback.
