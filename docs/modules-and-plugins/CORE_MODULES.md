# Core Modules & Transport Architecture

## 1. ModuleManager (`Source/Core/ModuleManager.{h,cpp}`)
- **Dependency Graph (DAG)**: 3-color DFS cycle detection (`hasCircularDependency()`, `validateDependencies()`), topological initialization, and reverse-topological shutdown.
- **RT-Safe Execution**: `processModules()` is `noexcept`, zero-lock, and zero-allocation via a wait-free triple-buffered immutable `RtExecutionPlan` containing pre-resolved `IMidiModule*` / `IAudioModule*` handles and `std::shared_ptr<IModule>` lifetime pinning + `activeAudioBlockCount` quiescence wait on unregister/shutdown.
- **Event Bus**: Embedded `LockFreeEventBus<RealtimeEvent, 1024>` (`postRealtimeEvent` / `drainRealtimeEvents`), re-entrancy-safe `publishEvent`, and deferred `enqueueEvent` / `dispatchQueuedEvents`.

## 2. Registered System Modules (`Source/Modules/`)
- **`ComposerModule`**: Wraps `ComposerEngine` & `PatternGenerator` for multi-track DNB sequence generation.
- **`AIModule`**: Manages decoupled ML/AI composition hooks without in-process `<Python.h>` GIL lockups.
- **`ReaperModule`**: Bidirectional ReaScript WebSocket bridge (`Source/ReaperIntegration/dsgnrg_reaper_bridge.lua`).
- **`UIModule`**: Coordinates UI state events and telemetry routing.

## 3. TransportController (`Source/Core/TransportController.h`)
- Sample-accurate internal & host-synced transport (`play()`, `pause()`, `stop()`, `setBpm()`, `setPositionSamples()`, `setHostPositionDirect()`).
- `advanceBlockSlices(numSamples, slices)` splits audio blocks cleanly across loop boundaries with zero jitter.
