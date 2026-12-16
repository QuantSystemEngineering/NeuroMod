# Handoff Report: Phase 1 C++ Threading Safety & UI Note Triggering

## 1. Observation

### 1.1 File Locations and Inclusion Structure
- **WebPluginEditor.h location**: Located at `Source/WebPluginEditor.h` (note: not `Source/UI/WebPluginEditor.h`).
- **Inclusion into Audio Engine**: `Source/PluginProcessor.cpp` includes `WebPluginEditor.h` directly at line 360 inside `DSGNRGAudioProcessor::createEditor()`:
  ```cpp
  // Source/PluginProcessor.cpp:360-372
  #include "WebPluginEditor.h"

  juce::AudioProcessorEditor* DSGNRGAudioProcessor::createEditor()
  {
      writeDebug("createEditor() called.");
  #if JUCE_WEB_BROWSER
      try
      {
          writeDebug("Attempting to construct DSGNRG::UI::WebPluginEditor...");
          auto* editor = new DSGNRG::UI::WebPluginEditor(*this);
  ```

### 1.2 Current `triggerNativeNote` Implementation in `WebPluginEditor.h`
Observed verbatim at `Source/WebPluginEditor.h:219–244`:
```cpp
// 5. React -> C++: Realtime Native Note Trigger (Direct into C++ DSP Synths)
browserOptions = browserOptions.withNativeFunction("triggerNativeNote", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
{
    if (args.size() >= 3)
    {
        int channel = static_cast<int>(args[0]);
        int midiNote = static_cast<int>(args[1]);
        float velocity = static_cast<float>(args[2]);

        if (channel == 2) // Mid Bass -> Neuro Reese
        {
            audioProcessor.getNeuroReeseSynth().noteOn(channel, midiNote, velocity);
        }
        else if (channel == 1) // Sub Bass -> SubLock 808
        {
            audioProcessor.getSubLockSynth().noteOn(channel, midiNote, velocity);
        }
        else if (channel == 3 || channel == 4) // Pad / Lead -> Liquid Verve
        {
            audioProcessor.getLiquidVerveSynth().noteOn(channel, midiNote, velocity);
        }
        completion(juce::var(true));
        return;
    }
    completion(juce::var(false));
});
```

### 1.3 Missing `triggerNativeNoteOff`
- In `Source/WebPluginEditor.h`, lines 1–435 contain **zero occurrences** of `"triggerNativeNoteOff"`.
- In `Frontend/Web/src/core/MidiEngine.ts:720–724`:
  ```ts
  Tone.Transport.schedule((time) => {
    if (typeof window !== 'undefined' && (window as any).__juce?.triggerNativeNote) {
      try {
        (window as any).__juce.triggerNativeNote(channel, note.note, note.velocity / 127);
      } catch (_) {}
    }
  ```
  The frontend only schedules a NoteOn message and does not dispatch a NoteOff message across the bridge.
- In `Source/Modules/Synth/LiquidVerveVoice.h:17`, `LiquidVerveParams::sustain = 0.7f` (non-zero sustain).
- In `Source/Modules/Synth/NeuroReeseVoice.h:17`, `NeuroReeseParams` sustain is held in ADSR until `adsr.noteOff()` is called. Without NoteOff, voices sustain indefinitely until cut off by voice stealing.

### 1.4 JUCE `Synthesiser` Locking Mechanism and Thread Contention
Inspected verbatim in `JUCE/modules/juce_audio_basics/synthesisers/juce_Synthesiser.cpp`:
- `Synthesiser::processNextBlock` (called from real-time audio thread):
  ```cpp
  // JUCE/modules/juce_audio_basics/synthesisers/juce_Synthesiser.cpp:193-202
  const ScopedLock sl (lock);

  for (; numSamples > 0; ++midiIterator)
  {
      if (midiIterator == midiData.cend())
      {
          if (targetChannels > 0)
              renderVoices (outputAudio, startSample, numSamples);

          return;
      }
  ```
- `Synthesiser::renderVoices` (called under `lock`):
  ```cpp
  // JUCE/modules/juce_audio_basics/synthesisers/juce_Synthesiser.cpp:254-258
  void Synthesiser::renderVoices (AudioBuffer<float>& buffer, int startSample, int numSamples)
  {
      for (auto* voice : voices)
          voice->renderNextBlock (buffer, startSample, numSamples);
  }
  ```
- `Synthesiser::noteOn` (called by UI thread):
  ```cpp
  // JUCE/modules/juce_audio_basics/synthesisers/juce_Synthesiser.cpp:307-327
  void Synthesiser::noteOn (const int midiChannel,
                            const int midiNoteNumber,
                            const float velocity)
  {
      const ScopedLock sl (lock);

      for (auto* sound : sounds)
      {
          if (sound->appliesToNote (midiNoteNumber) && sound->appliesToChannel (midiChannel))
          {
              for (auto* voice : voices)
                  if (voice->getCurrentlyPlayingNote() == midiNoteNumber && voice->isPlayingChannel (midiChannel))
                      stopVoice (voice, 1.0f, true);

              startVoice (findFreeVoice (sound, midiChannel, midiNoteNumber, shouldStealNotes),
                          sound, midiChannel, midiNoteNumber, velocity);
          }
      }
  }
  ```

### 1.5 `LockFreeMidiQueue` Class Definition and API
Observed verbatim at `Source/Core/LockFreeMidiQueue.h:14–96`:
```cpp
namespace DSGNRG::DSP
{
class LockFreeMidiQueue
{
public:
    static constexpr size_t QUEUE_CAPACITY = 2048;

    struct QueuedEvent
    {
        int sampleOffset = 0;
        uint8_t data[4] = { 0 };
        uint8_t size = 0;
    };

    LockFreeMidiQueue()
        : fifo(static_cast<int>(QUEUE_CAPACITY))
    {
    }

    bool push(const juce::MidiMessage& msg, int sampleOffset)
    {
        if (msg.getRawDataSize() > 4)
            return false; // Fits short MIDI 1.0 messages (Note On/Off, CC, PitchBend)

        int start1, size1, start2, size2;
        fifo.prepareToWrite(1, start1, size1, start2, size2);

        if (size1 + size2 < 1)
            return false; // Queue full

        auto writeIndex = start1;
        events[writeIndex].sampleOffset = sampleOffset;
        events[writeIndex].size = static_cast<uint8_t>(msg.getRawDataSize());
        std::memcpy(events[writeIndex].data, msg.getRawData(), events[writeIndex].size);

        fifo.finishedWrite(1);
        return true;
    }

    void drainInto(juce::MidiBuffer& destBuffer, int numSamples)
    {
        int start1, size1, start2, size2;
        int numAvailable = fifo.getNumReady();
        if (numAvailable <= 0)
            return;

        fifo.prepareToRead(numAvailable, start1, size1, start2, size2);

        auto copyEvents = [&](int startIdx, int count)
        {
            for (int i = 0; i < count; ++i)
            {
                const auto& item = events[startIdx + i];
                int samplePos = juce::jlimit(0, numSamples - 1, item.sampleOffset);
                destBuffer.addEvent(item.data, item.size, samplePos);
            }
        };

        if (size1 > 0)
            copyEvents(start1, size1);
        if (size2 > 0)
            copyEvents(start2, size2);

        fifo.finishedRead(size1 + size2);
    }

    void reset()
    {
        fifo.reset();
    }

private:
    juce::AbstractFifo fifo;
    std::array<QueuedEvent, QUEUE_CAPACITY> events;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(LockFreeMidiQueue)
};
}
```

### 1.6 `DSGNRGAudioProcessor` Existing Queue Integration
Observed in `Source/PluginProcessor.h` and `Source/PluginProcessor.cpp`:
- `Source/PluginProcessor.h:69`:
  ```cpp
  DSGNRG::DSP::LockFreeMidiQueue& getLockFreeMidiQueue() { return midiQueue; }
  ```
- `Source/PluginProcessor.h:82`:
  ```cpp
  DSGNRG::DSP::LockFreeMidiQueue midiQueue;
  ```
- `Source/PluginProcessor.cpp:169` & `218`:
  `midiQueue.reset();` called in `prepareToPlay()` and `releaseResources()`.
- `Source/PluginProcessor.cpp:344`:
  ```cpp
  // 3. Real-Time Lock-Free MIDI Extraction (Zero Heap Allocations)
  midiQueue.drainInto(midiMessages, numSamples);

  // 4. Render Native C++ DSP Synthesizers
  // NeuroReese Mid-Bass
  synthReese.renderNextBlock(buffer, midiMessages, 0, numSamples);
  // SubLock 808 Sub-Bass
  synthSub.renderNextBlock(buffer, midiMessages, 0, numSamples);
  // LiquidVerve Polyphonic Pads & Leads
  synthPad.renderNextBlock(buffer, midiMessages, 0, numSamples);
  ```

### 1.7 Voice Channel Filtering Anomaly
Observed across the synthesizer sound definitions:
- `Source/Modules/Synth/NeuroReeseVoice.h:196`:
  ```cpp
  class NeuroReeseSound : public juce::SynthesiserSound
  {
  public:
      bool appliesToNote(int /*midiNoteNumber*/) override { return true; }
      bool appliesToChannel(int /*midiChannel*/) override { return true; } // Returns true unconditionally!
  };
  ```
- `Source/Modules/Synth/SubLock808Voice.h:182`:
  ```cpp
  class SubLock808Sound : public juce::SynthesiserSound
  {
  public:
      bool appliesToNote(int /*midiNoteNumber*/) override { return true; }
      bool appliesToChannel(int /*midiChannel*/) override { return true; } // Returns true unconditionally!
  };
  ```
- `Source/Modules/Synth/LiquidVerveVoice.h:169`:
  ```cpp
  class LiquidVerveSound : public juce::SynthesiserSound
  {
  public:
      bool appliesToNote(int /*midiNoteNumber*/) override { return true; }
      bool appliesToChannel(int /*midiChannel*/) override { return true; } // Returns true unconditionally!
  };
  ```

---

## 2. Logic Chain

### 2.1 The Priority Inversion Race Condition
1. `juce::WebBrowserComponent::Options::withNativeFunction` executes its registered callbacks on the **JUCE Message / UI Thread** (Observation 1.2).
2. Concurrently, the host DAW invokes `DSGNRGAudioProcessor::processBlock` on the **Real-Time Audio DSP Thread** with high priority (MMCSS / Pro Audio) under hard real-time latency deadlines (1–5ms) (Observation 1.6).
3. Both `Synthesiser::noteOn` (invoked by UI) and `Synthesiser::renderNextBlock` -> `processNextBlock` (invoked by Audio Thread) acquire `const ScopedLock sl (lock);` on the identical `juce::CriticalSection lock;` instance within `juce::Synthesiser` (Observation 1.4).
4. When the UI thread calls `synth.noteOn()`, it acquires `lock`. If the real-time audio thread enters `processNextBlock()` at this moment, the audio thread is forced to block until the UI thread completes voice searching, note allocation, voice stealing, and releases the mutex.
5. Because the UI thread is subject to OS UI scheduling jitter, Chromium IPC messaging delays, and Windows message pump latency, the audio thread can easily miss its buffer deadline. In DAW hosts (Reaper, Ableton, Cubase, Bitwig), this causes audible audio dropouts (pops/clicks), CPU overload flags, or watchdog thread termination.
6. Furthermore, if `stopVoice` or `startVoice` alters voice ADSR or oscillator parameters during active voice sample calculations, unsynchronized data races corrupt the DSP internal state, risking NaN values or crashes.

### 2.2 SPSC Lock-Free Resolution via `LockFreeMidiQueue`
1. `LockFreeMidiQueue` provides a single-producer single-consumer (SPSC) ring buffer backed by `juce::AbstractFifo` and pre-allocated fixed memory `std::array<QueuedEvent, 2048>` (Observation 1.5).
2. The UI thread calls `push(msg, 0)`:
   - Does zero heap allocations.
   - Acquires zero mutexes or locks (uses lock-free atomic index exchange in `juce::AbstractFifo`).
   - Executes in nanoseconds without blocking the audio thread or being blocked by it.
3. The audio thread in `processBlock()` calls `midiQueue.drainInto(midiMessages, numSamples);` (Observation 1.6).
   - Extracts all queued MIDI events lock-free directly into `midiMessages`.
   - Injects the notes into `Synthesiser::renderNextBlock` entirely on the audio thread.
4. Because all calls to `Synthesiser::renderNextBlock` and its internal `handleMidiEvent` / `noteOn` now occur solely within the audio thread, lock contention across threads is 100% eliminated, and priority inversion is permanently resolved.

### 2.3 Hanging Notes Mechanism and Resolution
1. Currently, neither `WebPluginEditor.h` nor `MidiEngine.ts` implements or registers `triggerNativeNoteOff` (Observation 1.3).
2. `LiquidVerveVoice` and `NeuroReeseVoice` employ sustaining envelopes (`adsrAmp.sustain = 0.7f` / `0.8f`). Once a NoteOn is triggered, the voice stays at the sustain level forever until voice stealing abruptly truncates it.
3. Implementing `triggerNativeNoteOff(channel, midiNote, [velocity])` in `WebPluginEditor.h` and pushing `juce::MidiMessage::noteOff(channel, midiNote, velocity)` into `LockFreeMidiQueue` allows the audio thread to feed the NoteOff event into `Synthesiser::renderNextBlock`.
4. The synthesizer calls `voice->stopNote(velocity, true)`, which invokes `adsr.noteOff()`, transitioning the ADSR envelope into its release phase and allowing the note to decay and terminate cleanly without hanging.

### 2.4 Channel Discrimination Defect and Resolution
1. In `WebPluginEditor.h:228–238`, the legacy code performed manual routing:
   - Channel 2 -> `getNeuroReeseSynth().noteOn(...)`
   - Channel 1 -> `getSubLockSynth().noteOn(...)`
   - Channel 3/4 -> `getLiquidVerveSynth().noteOn(...)`
2. When notes are enqueued into `LockFreeMidiQueue`, they are drained into the unified `midiMessages` buffer in `DSGNRGAudioProcessor::processBlock()` (Observation 1.6).
3. In `processBlock()`, lines 348–352 pass the same `midiMessages` buffer to `synthReese`, `synthSub`, and `synthPad`.
4. Because `NeuroReeseSound::appliesToChannel`, `SubLock808Sound::appliesToChannel`, and `LiquidVerveSound::appliesToChannel` all return `true` unconditionally (Observation 1.7), **all three synthesizers will trigger voices simultaneously for every incoming note** unless each sound is updated to filter by channel:
   - `NeuroReeseSound::appliesToChannel(int ch)` must return `ch == 2`.
   - `SubLock808Sound::appliesToChannel(int ch)` must return `ch == 1`.
   - `LiquidVerveSound::appliesToChannel(int ch)` must return `ch == 3 || ch == 4`.

---

## 3. Caveats

1. **WebView2 Asynchronous IPC**:
   `withNativeFunction` callbacks run asynchronously relative to the web page's JavaScript execution loop. While latency is minimal (<1ms), interactive triggering has sub-buffer latency determined by host buffer size (typically 64–512 samples, or 1.4–11.6ms at 44.1kHz).
2. **Channel Mapping Invariance**:
   Channel 1 is SubLock 808, Channel 2 is Neuro Reese, Channel 3 is Liquid Verve Pad, Channel 4 is Liquid Verve Lead, Channels 10/11/12 are Drums/Breaks. If a UI track emits on another channel without an active sound, the note will be discarded by the synthesizers.
3. **Queue Full Drops**:
   If the UI floods the queue with >2048 events before `processBlock()` runs (an extreme edge case), `LockFreeMidiQueue::push` returns `false` and drops the event rather than blocking or allocating. This is the desired real-time safe behavior.

---

## 4. Conclusion

The real-time safety issue in `Source/WebPluginEditor.h` is caused by direct calls from the UI thread into `juce::Synthesiser::noteOn()`, which contends with the real-time audio thread for `juce::Synthesiser::lock`.

To resolve this with zero real-time audio hazards, zero heap allocations, and zero hanging notes, the following concrete modifications are required:

### 4.1 Proposed Implementation: `Source/WebPluginEditor.h`
Replace lines 219–244 with:

```cpp
        // 5. React -> C++: Realtime Native Note On (Thread-Safe Lock-Free Enqueue)
        auto handleNoteOn = [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 3)
            {
                int channel = juce::jlimit(1, 16, static_cast<int>(args[0]));
                int midiNote = juce::jlimit(0, 127, static_cast<int>(args[1]));
                float velocity = static_cast<float>(args[2]);
                if (velocity > 1.0f) velocity /= 127.0f; // Handle both 0.0-1.0 and 0-127 formats
                velocity = juce::jlimit(0.0f, 1.0f, velocity);

                auto msg = juce::MidiMessage::noteOn(channel, midiNote, velocity);
                bool queued = audioProcessor.getLockFreeMidiQueue().push(msg, 0);
                completion(juce::var(queued));
                return;
            }
            completion(juce::var(false));
        };

        // Register both triggerNativeNote and triggerNativeNoteOn for backward/forward compatibility
        browserOptions = browserOptions.withNativeFunction("triggerNativeNote", handleNoteOn);
        browserOptions = browserOptions.withNativeFunction("triggerNativeNoteOn", handleNoteOn);

        // 5b. React -> C++: Realtime Native Note Off (Prevents Hanging Sustained Voices)
        browserOptions = browserOptions.withNativeFunction("triggerNativeNoteOff", [this](const juce::Array<juce::var>& args, juce::WebBrowserComponent::NativeFunctionCompletion completion)
        {
            if (args.size() >= 2)
            {
                int channel = juce::jlimit(1, 16, static_cast<int>(args[0]));
                int midiNote = juce::jlimit(0, 127, static_cast<int>(args[1]));
                float velocity = 0.0f;
                if (args.size() >= 3)
                {
                    velocity = static_cast<float>(args[2]);
                    if (velocity > 1.0f) velocity /= 127.0f;
                    velocity = juce::jlimit(0.0f, 1.0f, velocity);
                }

                auto msg = juce::MidiMessage::noteOff(channel, midiNote, velocity);
                bool queued = audioProcessor.getLockFreeMidiQueue().push(msg, 0);
                completion(juce::var(queued));
                return;
            }
            completion(juce::var(false));
        });
```

### 4.2 Proposed Implementation: `Source/PluginProcessor.h`
Add `getMidiQueue()` convenience alias at line 70:
```cpp
    // Lock-Free MIDI Queue for Realtime-Safe DSP
    DSGNRG::DSP::LockFreeMidiQueue& getLockFreeMidiQueue() { return midiQueue; }
    DSGNRG::DSP::LockFreeMidiQueue& getMidiQueue() { return midiQueue; }
```

### 4.3 Proposed Implementation: Synth Voice Channel Discrimination
Update the three `SynthesiserSound` subclasses:
- In `Source/Modules/Synth/NeuroReeseVoice.h:196`:
  ```cpp
  class NeuroReeseSound : public juce::SynthesiserSound
  {
  public:
      bool appliesToNote(int /*midiNoteNumber*/) override { return true; }
      bool appliesToChannel(int midiChannel) override { return midiChannel == 2; }
  };
  ```
- In `Source/Modules/Synth/SubLock808Voice.h:182`:
  ```cpp
  class SubLock808Sound : public juce::SynthesiserSound
  {
  public:
      bool appliesToNote(int /*midiNoteNumber*/) override { return true; }
      bool appliesToChannel(int midiChannel) override { return midiChannel == 1; }
  };
  ```
- In `Source/Modules/Synth/LiquidVerveVoice.h:169`:
  ```cpp
  class LiquidVerveSound : public juce::SynthesiserSound
  {
  public:
      bool appliesToNote(int /*midiNoteNumber*/) override { return true; }
      bool appliesToChannel(int midiChannel) override { return midiChannel == 3 || midiChannel == 4; }
  };
  ```

---

## 5. Verification Method

### 5.1 Verification Checklist
1. **Thread Separation**: UI thread invokes only `LockFreeMidiQueue::push`, never `Synthesiser::noteOn` or `Synthesiser::noteOff`.
2. **Zero-Allocation**: No `new`, `malloc`, or dynamic container reallocation occurs during `push()` or `drainInto()`.
3. **Queue SPSC Integrity**: Fixed capacity 2048 correctly returns `false` on overflow without memory corruption or index desync.
4. **Note-Off Drainage**: Note-off events transition voice ADSR envelopes to idle, eliminating hanging notes.
5. **Channel Isolation**: NoteOn on Channel 1 only plays SubLock 808; Channel 2 only plays Neuro Reese; Channels 3/4 only play Liquid Verve.

### 5.2 Standalone Compilation & Test Execution
A self-contained empirical verification harness (matching the pattern in `Tests/Verification/test_engine_refinements.cpp`) can be compiled and executed using MinGW GCC:

```powershell
# Compile verification test harness
C:\msys64\mingw64\bin\g++.exe -std=c++17 -O2 -I Source -I Source/Core -I Source/JuceLibraryCode Tests/Verification/test_lockfree_midi_queue.cpp -o build/test_lockfree_midi_queue.exe

# Execute verification test harness
./build/test_lockfree_midi_queue.exe
```

Expected test cases in the test harness:
- Test 1: SPSC concurrency with 10,000 rapid NoteOn/NoteOff events pushed from worker thread and drained from simulated audio thread.
- Test 2: Buffer overflow rejection: 2049th push returns `false` while preserving all 2048 previously queued events.
- Test 3: Zero heap allocations during `push()` and `drainInto()`.
- Test 4: Velocity scaling (`0.0..1.0` vs `0..127`) produces identical raw MIDI bytes.
- Test 5: NoteOff stops sustain envelope and resets voice state to inactive.

### 5.3 Invalidation Conditions
The fix is invalidated if:
1. Any direct invocation of `Synthesiser::noteOn`, `noteOff`, or `allNotesOff` remains on the UI/MessageManager thread.
2. `LockFreeMidiQueue::push` throws an exception, allocates heap memory, or blocks on a mutex.
3. `triggerNativeNoteOff` is not registered, or fails to release the ADSR sustain state.
4. Channel filtering is omitted, resulting in all three synths firing on every channel.
