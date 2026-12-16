---
name: vst3-host-and-pdc
description: Per-track VST3 plugin hosting, out-of-process crash-safe scanning, Plugin Delay Compensation (PDC), and XML state chunk persistence in NeuroMod.
---

# NeuroMod VST3 Hosting & PDC Skill

## Architecture
- **Host Manager**: `Source/Core/PluginHostManager.h`
- **Out-of-Process Scanner**: `Source/Host/PluginScannerMain.cpp` -> `NeuroModPluginScanner.exe`
- **Processor Routing**: `Source/PluginProcessor.cpp`
  - Per-track processing runs before master summing via `hostManager.processTrackPlugins(trackIdx, trackBuf, midiMessages)` for tracks `0..6` (`kickBuf`, `snareBuf`, `breaksBuf`, `subBuf`, `reeseBuf`, `padsBuf`, `leadsBuf`).
  - Master-bus / unassigned plugins (`trackIndex < 0 || trackIndex >= 7`) run on `masterBuf` via `hostManager.processMasterPlugins(masterBuf, midiMessages)`.

## Key Invariants
1. **Zero-Allocation RT Execution**: `processPluginsFiltered()` uses wait-free triple-buffered snapshots (`rtSnapshots[3]`) and caps channel count at `31` (`< 32` JUCE inline array threshold).
2. **Plugin Delay Compensation (PDC)**: Call `hostManager.getTrackLatencySamples(trackIdx)` for per-track latency and `hostManager.getTotalLatencySamples()` (max parallel track latency + master chain latency) to update `AudioProcessor::setLatencySamples(...)`.
3. **State Persistence**: `getStateInformation()` calls `hostManager.exportHostedStatesToValueTree()` (base64-encoded VST3 binary chunks) and `setStateInformation()` restores them via `hostManager.importHostedStatesFromValueTree(...)`.
