# Per-Track VST3 Hosting, Out-of-Process Scanner & PDC

## 1. Out-of-Process Crash-Safe Scanner (`Source/Host/PluginScannerMain.cpp`)
- Builds as `NeuroModPluginScanner.exe` (automatically copied beside `NeuroMod.exe` and `NeuroMod.vst3`).
- Scans VST3/AU/LV2 plugins in an isolated child process with a dead-man crash file so buggy third-party plugins are blacklisted without crashing NeuroMod.

## 2. PluginHostManager (`Source/Core/PluginHostManager.h`)
- **Wait-Free RT Processing**: Uses triple-buffered snapshots (`rtSnapshots[3]`) and caps scratch views at `<= 31` channels (avoiding JUCE's 32-channel heap allocation threshold).
- **Per-Track & Master Routing**:
  - `processTrackPlugins(trackIdx, trackBuf, midiMessages)` processes tracks `0..6` (`kickBuf`..`leadsBuf`) **before** master bus summing.
  - `processMasterPlugins(masterBuf, midiMessages)` processes master-bus / unassigned plugins (`trackIndex < 0 || >= 7`) **after** master summing.
- **Plugin Delay Compensation (PDC)**:
  - `getTrackLatencySamples(trackIdx)` sums active plugin latency per track.
  - `getTotalLatencySamples()` computes `max(trackLatency[0..6]) + masterLatency` and reports it via `AudioProcessor::setLatencySamples()`.
- **State Persistence**:
  - `exportHostedStatesToValueTree()` / `importHostedStatesFromValueTree()` serialize slot metadata and base64-encoded VST3 binary state chunks inside `getStateInformation()` / `setStateInformation()`.
