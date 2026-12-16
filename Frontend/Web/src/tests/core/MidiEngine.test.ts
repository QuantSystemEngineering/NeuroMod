/**
 * MidiEngine Test Suite
 * Tests core MIDI functionality including note operations, track management, and audio synthesis
 */

import { describe, it, expect } from 'vitest';
import { midiEngine, MidiNote, MidiTrack, MidiEvent } from '../../core/MidiEngine';
import { NeuralMlPipeline } from '../../modules/ai/NeuralMlPipeline';
import { DnbEngine } from '../../core/DnbEngine';
import { CommandHistory } from '../../core/CommandHistory';

// Test data
const testNote: MidiNote = {
  id: 'test-note-1',
  note: 60, // C4
  velocity: 100,
  start: 0,
  duration: 1000,
  track: 0,
  channel: 0
};

const testTrack: MidiTrack = {
  id: 'test-track-1',
  name: 'Test Track',
  channel: 0,
  notes: [testNote],
  color: '#ff0000',
  muted: false,
  solo: false,
  volume: 100,
  pan: 0
};

// Test runner function
function runTest(name: string, testFn: () => void | Promise<void>): void {
  console.group(`🧪 ${name}`);
  try {
    const result = testFn();
    if (result instanceof Promise) {
      result
        .then(() => console.log('✅ PASSED'))
        .catch((error) => console.error('❌ FAILED:', error))
        .finally(() => console.groupEnd());
    } else {
      console.log('✅ PASSED');
      console.groupEnd();
    }
  } catch (error) {
    console.error('❌ FAILED:', error);
    console.groupEnd();
  }
}

// MIDI Engine Tests
export function runMidiEngineTests(): void {
  console.log('🎵 Starting MidiEngine Tests');

  runTest('Engine Initialization', () => {
    const tracks = midiEngine.getTracks();
    console.log('Initial tracks:', tracks.length);
    if (tracks.length === 0) throw new Error('Engine should initialize with default tracks');
  });

  runTest('Add Note', () => {
    midiEngine.addNote(testNote);
    const tracks = midiEngine.getTracks();
    const noteExists = tracks.some(track => 
      track.notes.some(note => note.id === testNote.id)
    );
    console.log('Note added successfully:', noteExists);
    if (!noteExists) throw new Error('Note was not added to any track');
  });

  runTest('Update Note', () => {
    const updatedNote = { ...testNote, velocity: 127 };
    midiEngine.updateNote(testNote.id, updatedNote);
    const tracks = midiEngine.getTracks();
    const note = tracks[testNote.track]?.notes.find(n => n.id === testNote.id);
    console.log('Updated note velocity:', note?.velocity);
    if (note?.velocity !== 127) throw new Error('Note velocity was not updated');
  });

  runTest('Remove Note', () => {
    midiEngine.removeNote(testNote.id);
    const tracks = midiEngine.getTracks();
    const noteExists = tracks.some(track => 
      track.notes.some(note => note.id === testNote.id)
    );
    console.log('Note removed successfully:', !noteExists);
    if (noteExists) throw new Error('Note was not removed');
  });

  runTest('Load Tracks', () => {
    const testTracks = [testTrack];
    midiEngine.loadTracks(testTracks);
    const tracks = midiEngine.getTracks();
    console.log('Tracks loaded:', tracks.length);
    if (tracks.length !== testTracks.length) throw new Error('Tracks were not loaded correctly');
  });

  runTest('Event System', () => {
    let eventReceived = false;
    const unsubscribe = midiEngine.subscribe('noteAdded', (event: MidiEvent) => {
      console.log('Event received:', event.type, event.data);
      eventReceived = true;
    });

    midiEngine.addNote({ ...testNote, id: 'event-test-note' });
    
    setTimeout(() => {
      unsubscribe();
      console.log('Event system working:', eventReceived);
      if (!eventReceived) throw new Error('Event was not received');
    }, 100);
  });

  runTest('Audio Synthesis', async () => {
    await midiEngine.initializeAudio();
    const isInitialized = midiEngine.isAudioInitialized();
    console.log('Audio initialized:', isInitialized);
    if (!isInitialized) throw new Error('Audio synthesis was not initialized');
  });

  runTest('Transport Controls', () => {
    midiEngine.play();
    const state1 = midiEngine.getTransportState();
    console.log('Play state:', state1.isPlaying);
    
    midiEngine.pause();
    const state2 = midiEngine.getTransportState();
    console.log('Pause state:', state2.isPlaying);
    
    midiEngine.stop();
    const state3 = midiEngine.getTransportState();
    console.log('Stop state:', state3.isPlaying, 'Position:', state3.position);
    
    if (state1.isPlaying !== true || state2.isPlaying !== false || state3.position !== 0) {
      throw new Error('Transport controls not working correctly');
    }
  });

  console.log('🎵 MidiEngine Tests Complete');
}

describe('MidiEngine Core Suite', () => {
  it('manages tracks, notes, events, and transport state', () => {
    midiEngine.loadTracks([testTrack]);
    expect(midiEngine.getTracks().length).toBe(1);

    let addedEvent: MidiEvent | null = null;
    const unsub = midiEngine.subscribe('noteAdded', (evt) => {
      addedEvent = evt;
    });

    const newNoteId = midiEngine.addNote({ ...testNote, id: 'vitest-note-1' });
    expect(newNoteId).toBe('vitest-note-1');
    expect(addedEvent).not.toBeNull();
    unsub();

    midiEngine.updateNote('vitest-note-1', { velocity: 120 });
    const updated = midiEngine.getTracks()[0].notes.find((n) => n.id === 'vitest-note-1');
    expect(updated?.velocity).toBe(120);

    midiEngine.removeNote('vitest-note-1');
    const afterRemove = midiEngine.getTracks()[0].notes.find((n) => n.id === 'vitest-note-1');
    expect(afterRemove).toBeUndefined();

    midiEngine.setBPM(174);
    expect(midiEngine.getTransportState().bpm).toBe(174);
  });

  it('supports stereo pan, subgroup bus volume, master volume, and AUX sends', () => {
    midiEngine.loadTracks([testTrack]);
    const track = midiEngine.getTracks()[0];

    midiEngine.updateTrack(track.id, { pan: -0.75 });
    expect(midiEngine.getTracks()[0].pan).toBe(-0.75);

    midiEngine.setSubgroupVolume('drum_bus', 0.82);
    expect(midiEngine.getSubgroupVolume('drum_bus')).toBe(0.82);

    midiEngine.setMasterVolume(0.88);
    expect(midiEngine.getMasterVolume()).toBe(0.88);

    midiEngine.setTrackAuxSend(track.id, 'aux1', 0.65);
    expect(midiEngine.getTrackAuxSend(track.id, 'aux1')).toBe(0.65);
  });

  it('integrates NeuralMlPipeline drum roll, neural bassline, and modal chords', async () => {
    const pipeline = NeuralMlPipeline.getInstance();
    const loaded = await pipeline.loadModels();
    expect(loaded).toBe(true);
    expect(pipeline.isLoaded()).toBe(true);

    const drumRoll = pipeline.generate16BarDrumRoll(4, 0.85);
    expect(drumRoll.length).toBeGreaterThan(0);

    const bassline = pipeline.generateNeuralBassline({
      bars: 4,
      temperature: 0.9,
      subgenre: 'neurofunk',
      rootKey: 2
    });
    expect(bassline.length).toBeGreaterThan(0);

    const chords = pipeline.predictModalChords(2, 4, 'liquid');
    expect(chords.length).toBe(20); // 4 bars * 5 voices
  });

  it('integrates EuclideanEngine polyrhythms into DnbEngine.generateBreakMutator and SMF round-trip', () => {
    const mutatorNotes = DnbEngine.generateBreakMutator(
      {
        grooveDNA: 'Amen',
        funkEntropy: 0.5,
        humanizeVelocity: 12,
        autoFillIntervalBars: 4,
        polyrhythmicBursts: true
      },
      4,
      0
    );
    expect(mutatorNotes.length).toBeGreaterThan(0);
    // Verify chromatic break slices 36..51 on Channel 12
    const sliceNotes = mutatorNotes.filter(
      (n) => n.channel === 12 && n.note >= 36 && n.note <= 51
    );
    expect(sliceNotes.length).toBeGreaterThan(0);

    // Verify SMF export and import round-trip
    const smfBytes = DnbEngine.exportTracksToStandardMidi(
      [
        {
          ...testTrack,
          channel: 12,
          notes: sliceNotes.slice(0, 8)
        }
      ],
      174
    );
    const parsed = DnbEngine.parseStandardMidiBuffer(smfBytes.buffer as ArrayBuffer);
    expect(parsed.bpm).toBe(174);
    expect(parsed.channelNotes[12]?.length).toBe(8);
  });

  it('executes undo and redo operations via CommandHistory', () => {
    const history = CommandHistory.getInstance();
    history.clear();
    expect(history.canUndo()).toBe(false);

    let counter = 0;
    history.execute({
      name: 'Increment Counter',
      execute: () => {
        counter += 1;
      },
      undo: () => {
        counter -= 1;
      }
    });

    expect(counter).toBe(1);
    expect(history.canUndo()).toBe(true);

    history.undo();
    expect(counter).toBe(0);
    expect(history.canRedo()).toBe(true);

    history.redo();
    expect(counter).toBe(1);
  });
});
