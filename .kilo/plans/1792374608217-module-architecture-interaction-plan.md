# DSGNRG DNB DAW - Module Architecture & Interaction Plan

**Plan ID:** 1792374608217-module-architecture-interaction-plan  
**Location:** `G:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.kilo\plans\1792374608217-module-architecture-interaction-plan.md`

## 1. Objectives
Define the correct architectural boundaries and interaction patterns between:
- Module system (C++ Core/Modules + Web module registry)
- Generators (AI, pattern/rhythm/melody)
- Composers (arrangement, structure, MIDI generation)
- Synths/Voices (sound generation: Tone.js + sampler + C++ voices)
- Mixers/Routing (tracks, gain, sends, effects, master)
- DAW integration (Reaper bridge)
- UI/Bridge (React <-> JUCE)

Ensure real-time safety, deterministic processing order, clear ownership, testability, and minimal coupling.

## 2. Current State Assessment (Key Gaps)
- Module deps exist but `checkDependencies()` mostly returns true; enforcement weak.
- `processModules()` in C++ does `dynamic_cast` per module/block and holds locks inconsistently (partly addressed). Still RT-sensitive.
- Event bus largely stubs (ModuleBase publish/subscribe no-ops).
- Web and C++ have parallel module abstractions; unclear which is source of truth.
- Engines (MidiEngine, AudioEffectsEngine, DnbEngine, AiOrchestratorEngine) not coordinated via single AudioContext manager conceptually.
- Bridge sends raw values; parameter mapping improved but API surface incomplete.
- AI/composer/synth boundaries blurred (orchestration split across C++ and TS).

## 3. Design Principles
1. **Single responsibility** per layer (DSP in C++, UI/state in TS, bridge thin).
2. **Deterministic execution**: process in dependency order; cache order on graph change.
3. **Real-time safety** (C++ audio): no allocations, no blocking I/O, minimal locks, snapshot active set before processing.
4. **Ownership**: state lives where it’s mutated; unidirectional data flow where possible.
5. **Loose coupling via events/commands**: event bus for notifications, commands for intent.
6. **Symmetry with clarity**: mirror concepts across web/C++ only where needed; prefer delegation to one side.
7. **Testability**: injectable dependencies, side-effect-free constructors, lifecycle explicit.

## 4. Layered Architecture

### 4.1 Layers
- **Presentation (UI)**: React components (PatternEditor, Sidebar, EnhancedApp) – view/state presentation, user intent.
- **Orchestration (Web)**: Engines/orchestrators (MidiEngine, AiOrchestratorEngine, DnbEngine) – timing, sequencing, coordination, bridge calls.
- **Domain (Modules)**: C++ Modules + Web ModuleRegistry/BaseModule – feature units with lifecycle/deps/events.
- **Generation**: Generators (AI, pattern, rhythm, motif, variation) – pure/composable producers of structures/MIDI.
- **Composition**: Composers – structure/arrangement, track allocation, form, transitions.
- **Synthesis**: Synths/Voices/Sampler – sound generation (Tone.js, DnbSampler, C++ voices).
- **Routing/Mixing**: Mixer graph (tracks, buses, sends, inserts, master gain, effects chain).
- **Integration (Bridge/DAW)**: JUCE WebView bridge, ReaperInterface/ReaperModule – external sync.
- **Infrastructure**: ModuleManager, AudioContext coordination, logging, events.

### 4.2 Core Boundary Rule
- **Audio/DSP authority**: C++ plugin is authority for real-time processing and exported state when running as plugin. Web is authority for UI/editing/standalone preview.
- **Bridge is thin**: parameter/state sync, note triggers, composition requests – avoid duplicating full DSP graph in both places.
- **Source of truth**: Transport/state split – host transport in plugin mode; web transport in standalone mode (with sync).

## 5. Module System Design

### 5.1 C++ (authoritative for lifecycle)
- **IModule**: id/name/version, deps, init/shutdown, RT capable, config/state.
- **ModuleBase**: common impl; `checkDependencies()` must validate registered+initialized deps (enforce real checks).
- **ModuleManager (singleton)**:
  - Registration/unregistration with validation.
  - Dependency graph: build once on changes; `resolveDependencyOrder()` cached (invalidate on register/unregister/reconfigure).
  - Initialization: validate deps + cycles before init (topo order).
  - RT processing: snapshot active module list under lock, release lock before loop; avoid `dynamic_cast` in callback – prefer capability flags (`supportsMidi()`, `supportsAudio()`) or separate lists; no per-block allocations/stats in RT (move stats off-thread).
  - Event bus: implement minimal pub/sub; queue events, dispatch outside locks/RT where possible.

### 5.2 Web (UI coordination)
- **BaseModule/ModuleRegistry/ModuleContext/hooks**: mirror lifecycle for UI coordination (enable/disable, health, config). Not DSP authority.
- **State sync**: web modules subscribe to bridge/plugin events or engine events; avoid duplicating RT state.

### 5.3 Interaction
- C++ modules process in topo order (deps first). Audio modules later consume MIDI/events produced earlier.
- Cross-cutting comms via event bus (broadcast/targeted). Commands for actions, events for state changes.
- Web orchestrators call bridge/native functions; C++ modules emit events back to UI via bridge if needed.

## 6. Component Taxonomy & Responsibilities

### 6.1 Generators
Purpose: produce structured musical material (motifs, phrases, patterns, rhythms, variations). Stateless or pure where possible.

- **AI Generator** (AIModule + AiOrchestratorEngine): high-level generation requests (melody, rhythm, variations). Current AIModule stubs – define clear contract (inputs: seed/context/constraints; outputs: MIDI-like structures). Orchestrator coordinates timing/requests to bridge or local models.
- **Pattern Generator**: step/Euclidean, roll, fill variations. Lives near composer/arranger; deterministic with seed.
- **Rhythm Generator**: break/amen, hats, rolls, groove/swing. Owns microtiming rules.
- **Motif Generator**: short ideas; feeds Composer.

Interfaces: `GenerateRequest { seed, style, constraints, length } -> GenerateResult { notes, patterns, metadata }`. Deterministic (seed), side-effect free.

### 6.2 Composers
Purpose: arrange generated material into structure (sections, transitions, drops/breaks, arrangement). Owns form and track assignment.

- **ComposerModule (C++)**: arrangement/structural decisions, may emit MIDI to processor. Current `getCurrentNotes()` stub – needs contract.
- **Composer (Web/Context)**: UI arrangement state (tracks, clips, timeline). Sync with bridge/plugin state.
- **Interaction**: Generators produce candidates; Composer selects/arranges, applies form/variation, resolves track/voice mapping. Publishes arrangement events.

### 6.3 Synths / Voices / Sampler
Purpose: sound generation and voice management.

- **C++ Voices** (`LiquidVerveVoice`, `SubLock808Voice`, `NeuroReeseVoice`): low-level synth voices (JUCE). Used in C++ audio path.
- **Tone.js Synths** (web): preview/standalone. PolySynth/MonoSynth per track/instrument type.
- **DnbSamplerEngine**: kit mapping, voice allocation, sample playback. Maps MIDI channel/track to kit elements.
- **Voice allocation**: per engine (polyphony, stealing, priority). Synths consume MIDI (note on/off, velocity, duration) from sequencer/composer.
- **Separation**: DSP synths in C++ for plugin; equivalent mapping in web for standalone preview.

### 6.4 Mixers / Routing / Effects
Purpose: signal flow, levels, panning, sends, inserts, master.

- **Track mixer**: per-track volume/pan/mute/solo, instrument routing, sends.
- **Buses/groups**: drums, bass, leads, pads, FX – define if needed.
- **Effects**: `AudioEffectsEngine` (web) manages chains (reverb/delay/filter/distortion/chorus/compressor). Plugin side has insert/effect slots via modules or processor.
- **Master**: master gain/LU, metronome, monitoring.
- **Routing rules**: MIDI routing (input->tracks), audio routing (voices->tracks->buses->master). Explicit graph; avoid ad-hoc cross-connects.

### 6.5 DAW Integration
- **ReaperModule + ReaperInterface + Lua bridge**: project info, transport sync, recording/markers. Keep isolated behind interface; no DAW-specific leakage into core.

## 7. Data Flow & Interaction Patterns

### 7.1 High-level flows
1. **User intent (UI)** -> events/commands -> Orchestrator -> Generator/Composer.
2. **Generation**: constraints -> Generator(s) -> material (MIDI/structures) -> Composer -> arrangement.
3. **Playback**: arrangement/MIDI -> Sequencer/Transport -> Synths -> Mixer -> Output (plugin/web).
4. **Sync**: Transport events drive timing; loop/position shared (host wins in plugin).
5. **Feedback**: DSP/engine emits state events -> UI updates (throttled).

### 7.2 Timing & Threading
- **UI thread**: edits, orchestration, non-RT state.
- **Audio thread (C++)**: processModules/processAudio – RT critical.
- **Web Audio (main/worker)**: Tone.js runs on audio context (main thread in practice). Keep allocations minimal in scheduled callbacks.
- **Bridge calls**: async from web to native; native to JS via callbacks/events (batch where possible).
- **Event dispatch**: never block audio thread on UI/IO; use queues, post to message queues.

### 7.3 Communication
- **Commands** (intent): e.g. `GenerateMelody`, `ComposeSection`, `SetTrackLevel` – request/ack, may be async.
- **Events** (facts): e.g. `TransportChanged`, `NotesGenerated`, `TrackUpdated`, `ParameterChanged` – broadcast or targeted.
- **State queries**: read via snapshot (non-blocking).

### 7.4 Bridging Strategy (Web <-> JUCE)
- Expose minimal native API: param get/set (with correct normalization), composition triggers, note events, transport queries, state push.
- Web sends normalized values (0..1) where parameter is normalized; bridge maps to raw as appropriate.
- Batched updates for UI sync; throttle high-frequency events.
- Standalone mode: web engines fully own audio; plugin mode: C++ owns DSP, web is UI.

## 8. Dependency Graph & Processing Order

### 8.1 Dependency model
Define clear deps per module type:
- Core/infra (no deps on feature modules)
- IO/bridge deps minimal
- Generators → may depend on context/config, not on each other unless chained
- Composer → depends on Generators/context, produces arrangement
- Synth/voices → depend on MIDI/arrangement, no UI deps
- Mixer → depends on synth/track sources
- Effects → depend on mixer sources

Enforce real `checkDependencies()` (registered+initialized). `ModuleManager` caches `processOrder` on graph changes; validate cycles on init.

### 8.2 Processing order (audio block)
1. Event queue processing (outside heavy lock paths)
2. Generators/Composers that produce MIDI (if RT-capable) – run in topo order before synthesis
3. MIDI routing/track processing
4. Synths/voices (audio generation)
5. Effects chain (per track/bus)
6. Mixer/master

Non-RT generators run off-audio-thread (async), push results via events/commands.

## 9. Improved Interfaces (Contracts)

### 9.1 IModule enhancements
- `supportsMidi()`, `supportsAudio()` (avoid dynamic_cast in RT)
- `getCapabilities()` bitmask
- `onGraphChanged()` to invalidate cached order

### 9.2 Generator contract
```ts
interface GenerateContext { style, key, tempo, lengthBeats, complexity, seed, constraints }
interface GeneratedNote { note:number, velocity:number, start:number, dur:number, track?:number }
interface GenerateResult { notes:GeneratedNote[], patterns:any, metadata:any }
```

### 9.3 Composer contract
```ts
interface Arrangement { sections, tracks, timeline, markers }
interface ComposeContext extends GenerateContext { material }
```

### 9.5 Synth / Voice / Sampler contracts
```ts
interface VoiceId { trackId: string; voiceIndex: number }
interface NoteEvent { note:number, velocity:number, startBeats:number, durationBeats:number, channel:number, trackId:string }
interface SynthMapping { instrumentType: string, voiceClass: string, polyphony: number, stealing: 'oldest'|'newest'|'quietest' }
interface SampleKit { name:string, mappings: Array<{noteRange:[number,number], sample:string, pitchAdjust?:number}> }
```

### 9.6 Mixer / Routing contracts
```ts
interface Bus { id:string, name:string, gain:number, pan:number, muted:boolean, solo:boolean, sends: Array<{to:string, level:number}> }
interface Track { id:string, name:string, channel:number, instrument:string, gain:number, pan:number, muted:boolean, solo:boolean, busId?:string, sends: Array<{to:string, level:number}>, effects: string[] }
interface MixerGraph { master: {gain:number}, buses: Bus[], tracks: Track[] }
```

## 10. Failure Modes, Edge Cases, Validation
- **Cycle detection**: fail fast on init with clear error.
- **RT violations**: detect/log (allocs, locks held long) in debug; guard in release.
- **Audio start race**: single AudioContext manager, lazy start on user gesture (or host-initiated in plugin).
- **Bridge disconnect**: degrade gracefully (standalone fallback).
- **Stale state**: generation counters + versioned state sync (edit buffer vs RT state).
- **Voice starvation**: polyphony + stealing policy + overflow events.
- **Transport discontinuities**: seek/loop jumps reset voices and flush events.
- **Sample rate changes**: prepareToPlay/releaseResources propagated; graph/order invalidate.
- **Parameter validation**: clamp/range/type checks; log invalid inputs non-RT.

## 11. Implementation Tasks (Ordered)
1. **C++ Core**: add capability flags (`supportsMidi()`/`supportsAudio()`/`getCapabilities()`), `onGraphChanged()`; implement real `checkDependencies()` (validate registered+initialized); cache `processOrder` (invalidate on graph change); RT-safe `processModules` (snapshot active set, release locks, consider avoiding dynamic_cast by flags).
2. **Event bus**: implement in ModuleBase/ModuleManager with queued dispatch (RT-post, non-RT process), targeted+broadcast, subscriber lifecycle.
3. **Web Audio**: create `AudioContextManager` (single source of truth); migrate MidiEngine/AudioEffectsEngine/DnbEngine/AiOrchestratorEngine to use it.
4. **Contracts**: define shared types (TS) for bridge/events; tighten `MidiEvent<T>`, parameter types.
5. **Generator/Composer boundaries**: clarify AIModule vs AiOrchestratorEngine ownership; define concrete contracts and remove stubs or feature-flag.
6. **Mixer/routing**: formalize track->bus->master graph; centralize in Mixer service (web) and align C++.
7. **Bridge**: complete parameter coverage, validation, batching; document API.
8. **Tests**: lifecycle, deps/cycles, audio init, bridge contract.
9. **Docs**: update architecture/bridge/module system.

## 12. Open Questions (to resolve)
1. **Authority split**: C++ owns RT arrangement/playback state in plugin mode; web owns edit buffer/state in standalone. Bidirectional sync with versioning (generation counters), host transport wins in plugin mode. (Addresses Q1)
2. **Generator execution thread**: non-RT/heavy generation async off-audio-thread (web/orchestrator or C++ worker). Deterministic RT-capable generators only in C++ audio path if they produce per-block output with bounded cost; otherwise async -> push results via events/commands. (Addresses Q2)
3. **Event bus scope**: global bus via ModuleManager for cross-module/system events; local per-module subscriptions allowed. RT-post from audio thread to queue; dispatch on non-RT thread. (Addresses Q3)
4. **Synth parity**: define mapping contract (instrumentType->voiceClass, polyphony, param mapping). Web preview targets functional parity for sequencing/structure; full sonic parity not required initially. (Addresses Q4)
5. **DAW sync depth**: start read-only + transport (play/stop/position/loop, tempo). Expand to bidirectional project/marker control later behind feature flag. (Addresses Q5)

## 13. Recommendation
Adopt layered architecture above: generators (pure material) -> composers (structure) -> sequencer/transport -> synths (voice) -> mixer/effects (routing) -> output. ModuleManager enforces deps and RT-safe order; web provides coordination/UI with thin bridge. This clarifies boundaries, reduces coupling, and addresses current RT/dependency gaps.

**Implementation priority:** C++ RT safety + deps, then AudioContextManager (web), then contracts/boundaries.