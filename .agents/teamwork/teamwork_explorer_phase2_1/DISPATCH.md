## 2026-11-07T15:47:00Z
You are Explorer 1 (teamwork_explorer) on the Phase 2 implementation team.

## Objective
Investigate the codebase and design the native C++ Drum Sampler (`DrumSamplerVoice.h` / `DrumSamplerSound.h`) and its integration into `DSGNRGAudioProcessor` (`Source/PluginProcessor.h` / `Source/PluginProcessor.cpp`):
1. Analyze existing synth voice implementations (`Source/Modules/Synth/NeuroReeseVoice.h`, `SubLock808Voice.h`, `LiquidVerveVoice.h`) and how they interface with `juce::SynthesiserVoice` and `juce::SynthesiserSound`.
2. Inspect how MIDI events are drained and routed in `DSGNRGAudioProcessor::processBlock` (note channel discrimination, `appliesToChannel(10)`).
3. Design `DrumSamplerVoice`:
   - Real-time safe drum playback on MIDI Ch 10 to eliminate the webview-only Tone.js drum disconnect.
   - Non-owning raw buffer pointers to pre-allocated sample memory (`const float* const* channelData`, `numChannels`, `numSamples`). Zero heap allocations on the audio thread.
   - 4 discrete choke groups: Kick (Group 1), Snare (Group 2), Closed Hat (Group 3), Open Hat (Group 4). Specifically, triggering a Closed Hat must immediately choke an active Open Hat with a fast micro-fade (e.g. 1-2 ms / ~64 samples) to prevent audio clicks.
   - Velocity-layered sample triggering and root-pitch / pitch envelope support.
4. Design the multi-bus routing integration in `PluginProcessor.cpp`:
   - Route drum voices to `kickBuf`, `snareBuf`, and `breaksBuf` (hats/cymbals/percussion) multi-bus stems.
   - Ensure safe buffer extraction with `getSafeBusBuffer` and `renderToBusOrMaster` with zero master doubling.
5. Identify required unit test cases in `Tests/Verification/test_engine_refinements.cpp` to verify zero-allocation, choke groups, and pitch envelope.

## Mandatory Inputs & Rules
- You MUST read `ORIGINAL_REQUEST.md` at: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\ORIGINAL_REQUEST.md` before starting.
- Master proposal: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\DAW_ARCHITECTURAL_AUDIT_AND_PROPOSAL.md`
- Project & Scope: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\PROJECT.md` and `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\orchestrator_phase2\SCOPE.md`
- Domain skill: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md`
- Working directory: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3`
- State folder: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_phase2_1` (Write all reports here)
- You are read-only: do NOT modify source code files.
- Deliverable: write `analysis.md` and `handoff.md` in your state folder.
- When complete, notify orchestrator via `send_message(Recipient="e2b8635b-866f-4e32-8800-15f6265d347d", Message="...")`.
