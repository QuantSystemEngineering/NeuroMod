import React, { useState, useRef, useMemo, useCallback, useEffect, useSyncExternalStore } from 'react';
import { MidiTrack, MidiNote, midiEngine } from '../core/MidiEngine';
import { computeStandardMidiRange, MIDI_OCTAVE_MIN, MIDI_OCTAVE_MAX } from '../core/MidiPitchRange';
import { JuceBridge } from '../services/JuceBridge';
import { contextMenuService } from '../services/ContextMenuService';
import {
  MousePointer,
  Edit3,
  Trash2,
  Scissors,
  ArrowUpDown,
  Copy,
  Volume2,
  Sparkles,
  X,
  Sliders,
  Zap,
  Lock,
  Unlock,
  Music,
  Plus,
  Compass,
  Layers,
  Activity
} from 'lucide-react';
import { HarmonicContainer, SymbolicHarmonicEngine, ScaleMode, ChordQuality } from '../core/SymbolicHarmonicEngine';
import { DnbEngine, BREAK_DNA_PROFILES } from '../core/DnbEngine';
import { NoteEventFunctions } from '../core/NoteEventFunctions';
import { ChordEditorPopover } from './ChordEditorPopover';
import { ModSource, ModDestination } from '../types/ModulationMatrixTypes';
import { MasterTempoWidget } from './transport/MasterTempoWidget';
import { TrackGenerationModal, TrackGenConfig } from './TrackGenerationModal';
import { PlayheadCursor } from './transport/PlayheadCursor';
import { playheadStore } from '../services/PlayheadStore';

interface MidiEditorViewProps {
  tracks: MidiTrack[];
  activeTrackIndex?: number;
  bpm: number;
  onTempoChange?: (newTempo: number) => void;
  currentTime?: number;
  onTrackUpdate: (trackIndex: number, updates: Partial<MidiTrack>) => void;
  harmonicContainers?: HarmonicContainer[];
  onUpdateHarmonicContainers?: (containers: HarmonicContainer[]) => void;
  onClose?: () => void;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

interface DragInteractionState {
  mode: 'none' | 'move' | 'resize-end' | 'select-box' | 'velocity-ramp' | 'expression-draw';
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  deltaBeats?: number;
  deltaPitch?: number;
  deltaResizeBeats?: number;
  targetNoteId?: string;
  initialNotes?: Map<string, { start: number; pitch: number; duration: number }>;
  initialVelocities?: Map<string, number>;
  lastAuditionedPitch?: number;
}

function usePlayheadBar(currentTimeOverride: number, enabled: boolean): number {
  const storeBar = useSyncExternalStore(
    playheadStore.subscribe,
    () => (enabled ? Math.floor(playheadStore.getBeats() / 4) : -1),
    () => -1
  );
  if (!enabled) return -1;
  return currentTimeOverride > 0 ? Math.floor(currentTimeOverride / 4) : storeBar;
}

export const MidiEditorView: React.FC<MidiEditorViewProps> = ({
  tracks,
  activeTrackIndex: initialTrackIndex = 0,
  bpm,
  onTempoChange,
  currentTime = 0,
  onTrackUpdate,
  harmonicContainers = [],
  onUpdateHarmonicContainers,
  onClose
}) => {
  const [selectedTrackIndex, setSelectedTrackIndex] = useState<number>(initialTrackIndex);

  // Sync selected track when activeTrackIndex prop changes
  useEffect(() => {
    if (initialTrackIndex !== undefined && initialTrackIndex >= 0 && initialTrackIndex < tracks.length) {
      setSelectedTrackIndex(initialTrackIndex);
      setSelectedNoteIds(new Set());
    }
  }, [initialTrackIndex, tracks.length]);

  const [octaveOffset, setOctaveOffset] = useState<number>(2); // C2 - B5 default
  const [visibleOctaves, setVisibleOctaves] = useState<number>(4); // User-selectable 1..10 octaves
  const [lockOctaveRange, setLockOctaveRange] = useState<boolean>(false);
  const [snapQuantize, setSnapQuantize] = useState<number>(0.25); // 16th notes (in beats)
  const [tool, setTool] = useState<'select' | 'pencil' | 'knife' | 'erase' | 'pan'>('select');
  const [showGhostNotes, setShowGhostNotes] = useState<boolean>(true);
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());

  // Auto-center octave range whenever selected track changes (unless user locked their chosen range)
  useEffect(() => {
    if (lockOctaveRange) return;
    const trk = tracks[selectedTrackIndex];
    if (trk && trk.notes && trk.notes.length > 0) {
      const pitches = trk.notes.map(n => n.note);
      const minP = Math.min(...pitches);
      const maxP = Math.max(...pitches);
      const centerP = Math.floor((minP + maxP) / 2);
      const centerOct = Math.floor(centerP / 12) - 1;
      const maxStart = Math.max(MIDI_OCTAVE_MIN, MIDI_OCTAVE_MAX - Math.min(10, visibleOctaves) + 1);
      const targetOctave = Math.max(MIDI_OCTAVE_MIN, Math.min(maxStart, centerOct - Math.floor(visibleOctaves / 2)));
      setOctaveOffset(targetOctave);
    }
  }, [selectedTrackIndex, tracks, visibleOctaves, lockOctaveRange]);

  // UX-P8-003: Active Loop Region synchronized bidirectionally with MidiArrangeView2 & midiEngine
  const [loopState, setLoopState] = useState(() => {
    const ts = midiEngine.getTransportState();
    return {
      enabled: ts.loopEnabled,
      start: ts.loopStart ?? 0,
      end: ts.loopEnd ?? 16,
    };
  });

  useEffect(() => {
    const unsub = midiEngine.subscribe('transport-change', (e: { data?: { loopEnabled?: boolean; loopStart?: number; loopEnd?: number } }) => {
      if (e?.data) {
        setLoopState({
          enabled: Boolean(e.data.loopEnabled),
          start: e.data.loopStart ?? 0,
          end: e.data.loopEnd ?? 16,
        });
      }
    });
    return () => unsub();
  }, []);

  // Scale & Key Snapping Overlay State
  const [activeScaleKey, setActiveScaleKey] = useState<number>(5); // Default F (5)
  const [activeScaleMode, setActiveScaleMode] = useState<ScaleMode>('dorian');
  const [snapToScale, setSnapToScale] = useState<boolean>(false);
  const [lockOutOfScale, setLockOutOfScale] = useState<boolean>(false);
  const [foldMode, setFoldMode] = useState<'off' | 'scale' | 'used'>('off');
  const [stepInputEnabled, setStepInputEnabled] = useState<boolean>(false);
  const [stepCursorBeat, setStepCursorBeat] = useState<number>(0);
  const [diatonicTranspose, setDiatonicTranspose] = useState<boolean>(true);
  const [editingChordId, setEditingChordId] = useState<string | null>(null);
  const [showAssetGenerator, setShowAssetGenerator] = useState<boolean>(false);

  // Expression Drawer State (Velocity, CC11 Sub Duck, CC74 Cutoff, Matrix Macros 1..4)
  const [showExpressionLane, setShowExpressionLane] = useState<boolean>(true);
  const [activeExpressionType, setActiveExpressionType] = useState<
    'velocity' | 'cc74-cutoff' | 'cc11-subduck' | 'macro1' | 'macro2'
  >('velocity');

  // Auto-sync activeScale from active Harmonic Container (only re-renders on bar boundaries)
  const activeBar = usePlayheadBar(currentTime, harmonicContainers.length > 0);
  const activeContainer = useMemo(() => {
    if (harmonicContainers.length === 0) return null;
    const bar = activeBar >= 0 ? activeBar : 0;
    return harmonicContainers.find(c => bar >= c.startBar && bar < c.startBar + c.lengthBars)
      || harmonicContainers[0];
  }, [activeBar, harmonicContainers]);

  useEffect(() => {
    if (activeContainer) {
      setActiveScaleKey(activeContainer.rootKey);
      setActiveScaleMode(activeContainer.scaleMode);
    }
  }, [activeContainer]);

  const scaleIntervals = useMemo(() => {
    return (SymbolicHarmonicEngine as any)['SCALE_INTERVALS']?.[activeScaleMode] || [0, 2, 3, 5, 7, 9, 10];
  }, [activeScaleMode]);

  const activeChordFormula = useMemo(() => {
    if (!activeContainer) return [0, 3, 7, 10]; // default m7
    return (SymbolicHarmonicEngine as any)['CHORD_FORMULAS']?.[activeContainer.chordQuality] || [0, 3, 7, 10];
  }, [activeContainer]);

  const isPitchInScale = useCallback((pitch: number) => {
    const semitoneFromKey = (pitch - activeScaleKey + 120) % 12;
    return scaleIntervals.includes(semitoneFromKey);
  }, [activeScaleKey, scaleIntervals]);

  const isPitchInChord = useCallback((pitch: number) => {
    const semitoneFromKey = (pitch - activeScaleKey + 120) % 12;
    return activeChordFormula.includes(semitoneFromKey);
  }, [activeScaleKey, activeChordFormula]);

  const isRootPitch = useCallback((pitch: number) => {
    return (pitch % 12) === (activeScaleKey % 12);
  }, [activeScaleKey]);

  // Determine tension/avoid degree
  const getPitchTensionType = useCallback((pitch: number): 'root' | 'chord' | 'scale' | 'dissonant' => {
    if (isRootPitch(pitch)) return 'root';
    if (isPitchInChord(pitch)) return 'chord';
    if (isPitchInScale(pitch)) return 'scale';
    return 'dissonant';
  }, [isRootPitch, isPitchInChord, isPitchInScale]);

  const [dragState, setDragState] = useState<DragInteractionState>({
    mode: 'none',
    startX: 0,
    startY: 0,
    currentX: 0,
    currentY: 0
  });

  const matrixRef = useRef<HTMLDivElement>(null);
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const pianoKeysRef = useRef<HTMLDivElement>(null);
  const velocityLaneRef = useRef<HTMLDivElement>(null);
  const gridPanRef = useRef<{ startX: number; startY: number; scrollLeft: number; scrollTop: number } | null>(null);
  const [timelineScrollBeat, setTimelineScrollBeat] = useState<number>(0);

  const currentTrack = tracks[selectedTrackIndex] || tracks[0];
  const notes = currentTrack?.notes || [];

  // UX-P8-001: Strictly clamped Standard MIDI 0..127 (C-1..G9) pitch range
  const midiRange = useMemo(
    () => computeStandardMidiRange(octaveOffset, visibleOctaves, visibleOctaves >= 11),
    [octaveOffset, visibleOctaves]
  );
  const startMidiNote = midiRange.startMidi;
  const endMidiNote = midiRange.endMidi;

  // Visible pitch rows (supports Ableton/Bitwig-style Fold to Scale & Fold to Used Notes)
  const visiblePitches = useMemo<number[]>(() => {
    const fullRange: number[] = [];
    for (let p = endMidiNote; p >= startMidiNote; p--) {
      fullRange.push(p);
    }
    if (foldMode === 'scale') {
      const scaled = fullRange.filter((p) => isPitchInScale(p));
      return scaled.length > 0 ? scaled : fullRange;
    }
    if (foldMode === 'used') {
      const usedSet = new Set<number>(notes.map((n) => n.note));
      const used = Array.from(usedSet).sort((a, b) => b - a);
      return used.length > 0 ? used : fullRange;
    }
    return fullRange;
  }, [endMidiNote, startMidiNote, foldMode, isPitchInScale, notes]);

  const pitchToRowIndex = useMemo(() => {
    const map = new Map<number, number>();
    visiblePitches.forEach((p, idx) => map.set(p, idx));
    return map;
  }, [visiblePitches]);

  // UX-P7-003: Dynamic Horizontal & Vertical Zoom + Expandable Timeline
  const [keyHeight, setKeyHeight] = useState<number>(18);
  const [pixelsPerBeat, setPixelsPerBeat] = useState<number>(64);
  const [totalBeats, setTotalBeats] = useState<number>(512);

  const handleStartGridPan = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const scroller = gridScrollRef.current;
    if (!scroller) return;
    e.preventDefault();
    gridPanRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: scroller.scrollLeft,
      scrollTop: scroller.scrollTop,
    };

    const onMove = (ev: MouseEvent) => {
      if (!gridPanRef.current || !gridScrollRef.current) return;
      const dx = ev.clientX - gridPanRef.current.startX;
      const dy = ev.clientY - gridPanRef.current.startY;
      gridScrollRef.current.scrollLeft = Math.max(0, gridPanRef.current.scrollLeft - dx);
      gridScrollRef.current.scrollTop = Math.max(0, gridPanRef.current.scrollTop - dy);
    };
    const onUp = () => {
      gridPanRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, []);

  const handleGridWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      setPixelsPerBeat((prev) => Math.max(24, Math.min(180, Math.round(prev * factor))));
    } else if (e.altKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 2 : -2;
      setKeyHeight((prev) => Math.max(12, Math.min(40, prev + delta)));
    }
  }, []);

  const handleAuditionKey = useCallback((pitch: number) => {
    // Strictly silence dissonant keys when Scale Lock (Drop) is active in MIDI Editor
    if (lockOutOfScale && !isPitchInScale(pitch)) {
      return;
    }
    try {
      const bridge = JuceBridge.getInstance();
      if (bridge.isNative()) {
        void bridge.triggerNativeNote(currentTrack?.channel || 1, pitch, 0.85);
        setTimeout(() => {
          void bridge.triggerNativeNoteOff(currentTrack?.channel || 1, pitch);
        }, 180);
      }
    } catch (_) {}
  }, [currentTrack, lockOutOfScale, isPitchInScale]);

  // Pixel to Time & Pitch helpers
  const pixelToBeat = useCallback((px: number) => {
    return Math.max(0, px / pixelsPerBeat);
  }, [pixelsPerBeat]);

  const snapBeat = useCallback((b: number) => {
    return Math.max(0, Math.round(b / snapQuantize) * snapQuantize);
  }, [snapQuantize]);

  const yToPitch = useCallback((py: number) => {
    const keyIndex = Math.max(0, Math.min(visiblePitches.length - 1, Math.floor(py / keyHeight)));
    return visiblePitches[keyIndex] ?? (endMidiNote - keyIndex);
  }, [visiblePitches, endMidiNote, keyHeight]);

  // Clamp a pitch to active scale if snapToScale is enabled
  const quantizePitchToScale = useCallback((pitch: number) => {
    if (!snapToScale) return pitch;
    if (isPitchInScale(pitch)) return pitch;

    let bestPitch = pitch;
    let minDistance = 99;
    for (let d = -6; d <= 6; d++) {
      const candidate = pitch + d;
      if (candidate >= 0 && candidate <= 127 && isPitchInScale(candidate)) {
        if (Math.abs(d) < minDistance) {
          minDistance = Math.abs(d);
          bestPitch = candidate;
        }
      }
    }
    return bestPitch;
  }, [snapToScale, isPitchInScale]);

  // Transpose a pitch diatonically along the active scale mode (by scale degrees)
  const transposePitchDiatonically = useCallback((pitch: number, scaleSteps: number) => {
    let current = pitch;
    const direction = scaleSteps >= 0 ? 1 : -1;
    let remaining = Math.abs(scaleSteps);

    while (remaining > 0 && current >= 0 && current <= 127) {
      current += direction;
      if (isPitchInScale(current)) {
        remaining--;
      }
    }
    return Math.max(0, Math.min(127, current));
  }, [isPitchInScale]);

  // Note actions
  const handleNoteDelete = useCallback((noteId: string) => {
    const updated = notes.filter(n => n.id !== noteId);
    onTrackUpdate(selectedTrackIndex, { notes: updated });
    setSelectedNoteIds(prev => {
      const next = new Set(prev);
      next.delete(noteId);
      return next;
    });
  }, [notes, onTrackUpdate, selectedTrackIndex]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedNoteIds.size === 0) return;
    const updated = notes.filter(n => !selectedNoteIds.has(n.id));
    onTrackUpdate(selectedTrackIndex, { notes: updated });
    setSelectedNoteIds(new Set());
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex]);

  const handleDuplicateSelected = useCallback(() => {
    if (selectedNoteIds.size === 0) return;
    const selectedNotes = notes.filter(n => selectedNoteIds.has(n.id));
    if (selectedNotes.length === 0) return;

    const minStart = Math.min(...selectedNotes.map(n => n.start));
    const maxEnd = Math.max(...selectedNotes.map(n => n.start + n.duration));
    const offsetBeats = Math.max(snapQuantize * 4, Math.ceil((maxEnd - minStart) / snapQuantize) * snapQuantize);

    const newClones: MidiNote[] = selectedNotes.map(n => ({
      ...n,
      id: `clone_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      start: n.start + offsetBeats
    }));

    onTrackUpdate(selectedTrackIndex, { notes: [...notes, ...newClones] });
    setSelectedNoteIds(new Set(newClones.map(c => c.id)));
  }, [notes, selectedNoteIds, snapQuantize, onTrackUpdate, selectedTrackIndex]);

  // MIDI-PRO-003: Ratchet / Subdivide Chopper (splits selected notes into N equal hits with subtle velocity ramp)
  const handleRatchetSelected = useCallback((divisions: 2 | 3 | 4 | 8 = 4) => {
    if (selectedNoteIds.size === 0) return;
    const nextNotes: MidiNote[] = [];
    const nextSelected = new Set<string>();

    notes.forEach((n) => {
      if (!selectedNoteIds.has(n.id)) {
        nextNotes.push(n);
        return;
      }
      const subDur = Math.max(0.03125, n.duration / divisions);
      for (let i = 0; i < divisions; i++) {
        const ramp = 0.8 + (0.2 * i) / Math.max(1, divisions - 1);
        const id = `ratch_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`;
        nextNotes.push({
          ...n,
          id,
          start: Number((n.start + i * subDur).toFixed(4)),
          duration: Number((subDur * 0.92).toFixed(4)),
          velocity: Math.max(20, Math.min(127, Math.round(n.velocity * ramp)))
        });
        nextSelected.add(id);
      }
    });

    onTrackUpdate(selectedTrackIndex, { notes: nextNotes });
    setSelectedNoteIds(nextSelected);
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex]);

  // MIDI-PRO-004: Note Strum / Flam (Alt+S) — fans simultaneous chord notes ascending with velocity tilt
  const handleStrumSelected = useCallback(() => {
    if (selectedNoteIds.size < 2) return;
    const strumStepBeats = 0.04; // ~14ms at 174 BPM
    const selected = notes.filter((n) => selectedNoteIds.has(n.id));
    const groups = new Map<number, MidiNote[]>();
    selected.forEach((n) => {
      const bucket = Math.round(n.start * 50); // 0.02-beat chord window
      const arr = groups.get(bucket) || [];
      arr.push(n);
      groups.set(bucket, arr);
    });

    const edits = new Map<string, { start: number; duration: number; velocity: number }>();
    groups.forEach((chord) => {
      if (chord.length < 2) return;
      chord.sort((a, b) => a.note - b.note);
      chord.forEach((n, idx) => {
        const shift = idx * strumStepBeats;
        const newDur = Math.max(0.0625, n.duration - shift);
        const velBoost = Math.round((idx / Math.max(1, chord.length - 1)) * 12);
        edits.set(n.id, {
          start: Number((n.start + shift).toFixed(4)),
          duration: Number(newDur.toFixed(4)),
          velocity: Math.min(127, n.velocity + velBoost)
        });
      });
    });

    if (edits.size === 0) return;
    const updated = notes.map((n) => {
      const ed = edits.get(n.id);
      return ed ? { ...n, ...ed } : n;
    });
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex]);

  // MIDI-PRO-005: Pitch Invert (mirrors selected notes vertically around their midpoint)
  const handleInvertSelected = useCallback(() => {
    const targetSet = selectedNoteIds.size > 0 ? selectedNoteIds : new Set(notes.map((n) => n.id));
    const targetNotes = notes.filter((n) => targetSet.has(n.id));
    if (targetNotes.length < 2) return;

    const minP = Math.min(...targetNotes.map((n) => n.note));
    const maxP = Math.max(...targetNotes.map((n) => n.note));
    const axis = minP + maxP;

    const updated = notes.map((n) => {
      if (!targetSet.has(n.id)) return n;
      let inv = Math.max(0, Math.min(127, axis - n.note));
      if (snapToScale) {
        inv = quantizePitchToScale(inv);
      }
      return { ...n, note: inv };
    });
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, snapToScale, quantizePitchToScale, onTrackUpdate, selectedTrackIndex]);

  // MIDI-PRO-006: Non-destructive Note Mute toggle (0 key)
  const handleToggleMuteSelected = useCallback(() => {
    if (selectedNoteIds.size === 0) return;
    const selected = notes.filter((n) => selectedNoteIds.has(n.id));
    const allMuted = selected.every((n) => Boolean(n.muted));
    const updated = notes.map((n) =>
      selectedNoteIds.has(n.id) ? { ...n, muted: !allMuted } : n
    );
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex]);

  // Mute/Unmute all notes in the current clip that fall on a dissonant (out-of-scale) key
  const dissonantNotes = useMemo(
    () => notes.filter((n) => !isPitchInScale(n.note)),
    [notes, isPitchInScale]
  );
  const allDissonantMuted = useMemo(
    () => dissonantNotes.length > 0 && dissonantNotes.every((n) => Boolean(n.muted)),
    [dissonantNotes]
  );
  const handleToggleMuteDissonant = useCallback(() => {
    if (dissonantNotes.length === 0) return;
    const targetMuted = !allDissonantMuted;
    const updated = notes.map((n) =>
      !isPitchInScale(n.note) ? { ...n, muted: targetMuted } : n
    );
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [dissonantNotes, allDissonantMuted, notes, isPitchInScale, onTrackUpdate, selectedTrackIndex]);

  // MIDI-PRO-007: Per-Note Probability / Chance % (10..100)
  const selectedProbability = useMemo(() => {
    if (selectedNoteIds.size === 0) return 100;
    const first = notes.find((n) => selectedNoteIds.has(n.id));
    return typeof first?.probability === 'number' ? first.probability : 100;
  }, [notes, selectedNoteIds]);

  const handleSetSelectedProbability = useCallback((prob: number) => {
    if (selectedNoteIds.size === 0) return;
    const clamped = Math.max(5, Math.min(100, Math.round(prob)));
    const updated = notes.map((n) =>
      selectedNoteIds.has(n.id) ? { ...n, probability: clamped } : n
    );
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex]);

  const handleTransposeSelected = useCallback((steps: number, isOctave: boolean = false) => {
    const targetSet = selectedNoteIds.size > 0 ? selectedNoteIds : new Set(notes.map(n => n.id));
    const updated = notes.map(n => {
      if (targetSet.has(n.id)) {
        let newPitch: number;
        if (isOctave) {
          newPitch = Math.max(0, Math.min(127, n.note + (steps >= 0 ? 12 : -12)));
        } else if (diatonicTranspose) {
          newPitch = transposePitchDiatonically(n.note, steps);
        } else {
          newPitch = Math.max(0, Math.min(127, n.note + steps));
          if (snapToScale) {
            newPitch = quantizePitchToScale(newPitch);
          }
        }

        return {
          ...n,
          note: newPitch
        };
      }
      return n;
    });
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex, diatonicTranspose, transposePitchDiatonically, snapToScale, quantizePitchToScale]);

  const handleQuantizeSelected = useCallback(() => {
    const targetSet = selectedNoteIds.size > 0 ? selectedNoteIds : new Set(notes.map(n => n.id));
    const updated = notes.map(n => {
      if (targetSet.has(n.id)) {
        return {
          ...n,
          start: Math.round(n.start / snapQuantize) * snapQuantize
        };
      }
      return n;
    });
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, snapQuantize, onTrackUpdate, selectedTrackIndex]);

  // Apply DNB Groove DNA to selected notes (Shift + Q)
  const handleGrooveQuantizeSelected = useCallback((grooveName: 'Amen' | 'Think' | 'TightenUp' = 'Amen') => {
    const targetSet = selectedNoteIds.size > 0 ? selectedNoteIds : new Set(notes.map(n => n.id));
    const targetNotes = notes.filter(n => targetSet.has(n.id));
    const grooved = DnbEngine.applyGrooveToNotes(targetNotes, grooveName, 0.85);

    const groovedMap = new Map(grooved.map(g => [g.id, g]));
    const updated = notes.map(n => groovedMap.get(n.id) || n);
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex]);

  // Humanize selected notes velocities
  const handleHumanizeSelected = useCallback(() => {
    const targetSet = selectedNoteIds.size > 0 ? selectedNoteIds : new Set(notes.map(n => n.id));
    const updated = notes.map(n => {
      if (targetSet.has(n.id)) {
        const jitter = Math.round((Math.random() * 20) - 10);
        return {
          ...n,
          velocity: Math.max(1, Math.min(127, (n.velocity || 100) + jitter))
        };
      }
      return n;
    });
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex]);

  // Chord Voicing Stamper: Add Diatonic Interval (e.g. 3rd, 5th, 7th) to selected notes
  const handleStampInterval = useCallback((intervalDegree: 3 | 5 | 7 | 9) => {
    const targetNotes = notes.filter(n => selectedNoteIds.has(n.id));
    if (targetNotes.length === 0) return;

    // Scale steps to jump: 3rd = 2 steps, 5th = 4 steps, 7th = 6 steps, 9th = 8 steps
    const steps = intervalDegree === 3 ? 2 : intervalDegree === 5 ? 4 : intervalDegree === 7 ? 6 : 8;

    const stampedNotes: MidiNote[] = targetNotes.map(n => {
      const upperPitch = transposePitchDiatonically(n.note, steps);
      return {
        id: `stamp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        note: upperPitch,
        velocity: Math.max(1, Math.min(127, Math.round((n.velocity || 100) * 0.95))),
        start: n.start,
        duration: n.duration,
        track: selectedTrackIndex,
        channel: currentTrack?.channel || (selectedTrackIndex + 1)
      };
    });

    onTrackUpdate(selectedTrackIndex, { notes: [...notes, ...stampedNotes] });
    // Extend selection to include newly stamped voices
    setSelectedNoteIds(prev => new Set([...prev, ...stampedNotes.map(s => s.id)]));
  }, [notes, selectedNoteIds, transposePitchDiatonically, selectedTrackIndex, currentTrack, onTrackUpdate]);

  // Bitwig Note Event Functions (Chapter 11.3)
  const handleMakeLegato = useCallback(() => {
    const updated = NoteEventFunctions.makeLegato(notes, selectedNoteIds);
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex]);

  const handleScaleContent = useCallback((factor: number) => {
    const updated = NoteEventFunctions.scaleContent(notes, selectedNoteIds, factor);
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex]);

  const handleScaleEach = useCallback((factor: number) => {
    const updated = NoteEventFunctions.scaleEach(notes, selectedNoteIds, factor);
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex]);

  const handleReversePattern = useCallback(() => {
    const updated = NoteEventFunctions.reversePattern(notes, selectedNoteIds);
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, onTrackUpdate, selectedTrackIndex]);

  const handleQuickSlice = useCallback(() => {
    const updated = NoteEventFunctions.quickSlice(notes, selectedNoteIds, snapQuantize);
    onTrackUpdate(selectedTrackIndex, { notes: updated });
  }, [notes, selectedNoteIds, snapQuantize, onTrackUpdate, selectedTrackIndex]);

  // Keyboard Shortcuts (Standard Bitwig Chapter 11.2)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleTransposeSelected(1, e.shiftKey);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleTransposeSelected(-1, e.shiftKey);
      } else if (e.ctrlKey && e.key === 'ArrowLeft') {
        // Bitwig 11.2.1: Make notes shorter by grid value
        e.preventDefault();
        const targetSet = selectedNoteIds.size > 0 ? selectedNoteIds : new Set();
        const delta = e.shiftKey ? snapQuantize / 4 : snapQuantize;
        const updated = notes.map(n => targetSet.has(n.id) ? { ...n, duration: Math.max(0.0625, n.duration - delta) } : n);
        onTrackUpdate(selectedTrackIndex, { notes: updated });
      } else if (e.ctrlKey && e.key === 'ArrowRight') {
        // Bitwig 11.2.1: Make notes longer by grid value
        e.preventDefault();
        const targetSet = selectedNoteIds.size > 0 ? selectedNoteIds : new Set();
        const delta = e.shiftKey ? snapQuantize / 4 : snapQuantize;
        const updated = notes.map(n => targetSet.has(n.id) ? { ...n, duration: n.duration + delta } : n);
        onTrackUpdate(selectedTrackIndex, { notes: updated });
      } else if (e.altKey && e.key === 'ArrowLeft') {
        // Bitwig 11.2.1: Select previous note event
        e.preventDefault();
        const sorted = [...notes].sort((a, b) => a.start - b.start);
        if (sorted.length === 0) return;
        const currentFirstId = Array.from(selectedNoteIds)[0];
        const idx = sorted.findIndex(n => n.id === currentFirstId);
        const prevIdx = idx > 0 ? idx - 1 : sorted.length - 1;
        if (e.shiftKey) {
          setSelectedNoteIds(prev => new Set([...prev, sorted[prevIdx].id]));
        } else {
          setSelectedNoteIds(new Set([sorted[prevIdx].id]));
        }
      } else if (e.altKey && e.key === 'ArrowRight') {
        // Bitwig 11.2.1: Select next note event
        e.preventDefault();
        const sorted = [...notes].sort((a, b) => a.start - b.start);
        if (sorted.length === 0) return;
        const currentLastId = Array.from(selectedNoteIds)[selectedNoteIds.size - 1];
        const idx = sorted.findIndex(n => n.id === currentLastId);
        const nextIdx = idx >= 0 && idx < sorted.length - 1 ? idx + 1 : 0;
        if (e.shiftKey) {
          setSelectedNoteIds(prev => new Set([...prev, sorted[nextIdx].id]));
        } else {
          setSelectedNoteIds(new Set([sorted[nextIdx].id]));
        }
      } else if (e.key === 'ArrowLeft') {
        // Move notes left by grid
        e.preventDefault();
        const targetSet = selectedNoteIds.size > 0 ? selectedNoteIds : new Set();
        const delta = e.shiftKey ? snapQuantize / 4 : snapQuantize;
        const updated = notes.map(n => targetSet.has(n.id) ? { ...n, start: Math.max(0, n.start - delta) } : n);
        onTrackUpdate(selectedTrackIndex, { notes: updated });
      } else if (e.key === 'ArrowRight') {
        // Move notes right by grid
        e.preventDefault();
        const targetSet = selectedNoteIds.size > 0 ? selectedNoteIds : new Set();
        const delta = e.shiftKey ? snapQuantize / 4 : snapQuantize;
        const updated = notes.map(n => targetSet.has(n.id) ? { ...n, start: n.start + delta } : n);
        onTrackUpdate(selectedTrackIndex, { notes: updated });
      } else if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) {
        // Bitwig 11.3: Make Legato
        e.preventDefault();
        handleMakeLegato();
      } else if (e.ctrlKey && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        setSelectedNoteIds(new Set(notes.map(n => n.id)));
      } else if (e.ctrlKey && (e.key === 'd' || e.key === 'D')) {
        e.preventDefault();
        handleDuplicateSelected();
      } else if (e.shiftKey && (e.key === 'q' || e.key === 'Q')) {
        e.preventDefault();
        handleGrooveQuantizeSelected('Amen');
      } else if (e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        handleQuantizeSelected();
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        handleHumanizeSelected();
      } else if (e.ctrlKey && (e.key === 'u' || e.key === 'U')) {
        // MIDI-PRO-003: Ratchet / Chopper 4x
        e.preventDefault();
        handleRatchetSelected(4);
      } else if (e.altKey && (e.key === 's' || e.key === 'S')) {
        // MIDI-PRO-004: Strum chord selection
        e.preventDefault();
        handleStrumSelected();
      } else if (e.altKey && (e.key === 'i' || e.key === 'I')) {
        // MIDI-PRO-005: Invert pitch selection
        e.preventDefault();
        handleInvertSelected();
      } else if (e.key === '0') {
        // MIDI-PRO-006: Toggle mute on selected notes
        e.preventDefault();
        handleToggleMuteSelected();
      } else if (stepInputEnabled && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // MIDI-PRO-008: Step-Input MIDI keyboard entry (QWERTY piano A..K)
        const qwertySemitones: Record<string, number> = {
          a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12
        };
        const lower = e.key.toLowerCase();
        if (lower in qwertySemitones) {
          e.preventDefault();
          let pitch = Math.max(0, Math.min(127, (octaveOffset + 1) * 12 + qwertySemitones[lower]));
          if (lockOutOfScale && !isPitchInScale(pitch)) return;
          if (snapToScale) pitch = quantizePitchToScale(pitch);
          handleAuditionKey(pitch);
          const stepNote: MidiNote = {
            id: `step_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            note: pitch,
            velocity: 104,
            start: stepCursorBeat,
            duration: snapQuantize,
            track: selectedTrackIndex,
            channel: currentTrack?.channel || (selectedTrackIndex + 1)
          };
          onTrackUpdate(selectedTrackIndex, { notes: [...notes, stepNote] });
          setSelectedNoteIds(new Set([stepNote.id]));
          setStepCursorBeat((prev) => Number((prev + snapQuantize).toFixed(4)));
          return;
        }
        if (e.key === '.') {
          // Insert rest
          e.preventDefault();
          setStepCursorBeat((prev) => Number((prev + snapQuantize).toFixed(4)));
          return;
        }
      } else if (e.key === '1') {
        setTool('select');
      } else if (e.key === '2' || e.key === '3') {
        setTool('pencil');
      } else if (e.key === '4') {
        setTool('erase');
      } else if (e.key === '5') {
        setTool('knife');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleDeleteSelected, handleTransposeSelected, handleDuplicateSelected, handleQuantizeSelected, handleGrooveQuantizeSelected, handleHumanizeSelected, handleMakeLegato, handleRatchetSelected, handleStrumSelected, handleInvertSelected, handleToggleMuteSelected, stepInputEnabled, stepCursorBeat, octaveOffset, lockOutOfScale, isPitchInScale, snapToScale, quantizePitchToScale, handleAuditionKey, currentTrack, notes, selectedNoteIds, snapQuantize, selectedTrackIndex, onTrackUpdate]);

  // Note Mouse Down: Initiates Move, Right-Edge Resize, Erase, or Knife Slice
  const handleNoteMouseDown = (note: MidiNote, e: React.MouseEvent) => {
    e.stopPropagation();

    if (tool === 'erase') {
      handleNoteDelete(note.id);
      return;
    }

    if (tool === 'knife') {
      // Bitwig Knife Slice: Click on note to slice at mouse X position
      if (!matrixRef.current) return;
      const rect = matrixRef.current.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickBeat = pixelToBeat(clickX);
      const splitBeat = snapBeat(clickBeat);

      const slices = NoteEventFunctions.sliceNoteAt(note, splitBeat);
      if (slices) {
        const updated = notes.flatMap(n => n.id === note.id ? slices : [n]);
        onTrackUpdate(selectedTrackIndex, { notes: updated });
        setSelectedNoteIds(new Set([slices[0].id, slices[1].id]));
      }
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const clickXRel = e.clientX - rect.left;
    const isRightEdge = clickXRel >= rect.width - 7;

    let targetIds = new Set(selectedNoteIds);
    if (e.shiftKey) {
      if (targetIds.has(note.id)) {
        targetIds.delete(note.id);
      } else {
        targetIds.add(note.id);
      }
    } else if (!targetIds.has(note.id)) {
      targetIds = new Set([note.id]);
    }
    setSelectedNoteIds(targetIds);

    const initialMap = new Map<string, { start: number; pitch: number; duration: number }>();
    notes.forEach(n => {
      if (targetIds.has(n.id)) {
        initialMap.set(n.id, { start: n.start, pitch: n.note, duration: n.duration });
      }
    });

    handleAuditionKey(note.note);

    setDragState({
      mode: isRightEdge ? 'resize-end' : 'move',
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      targetNoteId: note.id,
      initialNotes: initialMap,
      lastAuditionedPitch: note.note
    });
  };

  // Grid Canvas Mouse Down: Draw Note, Quick Draw, or Box Selection
  const handleGridMouseDown = (e: React.MouseEvent) => {
    if (!matrixRef.current) return;
    const rect = matrixRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    const clickBeat = pixelToBeat(clickX);
    const snappedBeat = snapBeat(clickBeat);
    let pitch = yToPitch(clickY);

    if (lockOutOfScale && !isPitchInScale(pitch)) {
      return;
    }

    if (snapToScale) {
      pitch = quantizePitchToScale(pitch);
    }

    // Bitwig Quick Draw Mode (11.1): Holding Alt allows horizontal painting of notes on grid
    if (e.altKey || tool === 'pencil') {
      handleAuditionKey(pitch);

      const newNote: MidiNote = {
        id: `note_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        note: pitch,
        velocity: 100,
        start: snappedBeat,
        duration: snapQuantize,
        track: selectedTrackIndex,
        channel: currentTrack?.channel || (selectedTrackIndex + 1)
      };

      onTrackUpdate(selectedTrackIndex, { notes: [...notes, newNote] });
      setSelectedNoteIds(new Set([newNote.id]));

      const initialMap = new Map<string, { start: number; pitch: number; duration: number }>();
      initialMap.set(newNote.id, { start: newNote.start, pitch: newNote.note, duration: newNote.duration });

      setDragState({
        mode: e.altKey ? 'move' : 'resize-end',
        startX: e.clientX,
        startY: e.clientY,
        currentX: e.clientX,
        currentY: e.clientY,
        targetNoteId: newNote.id,
        initialNotes: initialMap
      });
      return;
    }

    if (!e.shiftKey) {
      setSelectedNoteIds(new Set());
    }

    setDragState({
      mode: 'select-box',
      startX: clickX,
      startY: clickY,
      currentX: clickX,
      currentY: clickY
    });
  };

  // Expression Lane Mouse Down
  const handleVelocityLaneMouseDown = (e: React.MouseEvent) => {
    if (!velocityLaneRef.current) return;
    const rect = velocityLaneRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    const targetSet = selectedNoteIds.size > 0 ? selectedNoteIds : new Set(notes.map(n => n.id));
    const initVels = new Map<string, number>();
    notes.forEach(n => {
      if (targetSet.has(n.id)) {
        initVels.set(n.id, n.velocity || 100);
      }
    });

    setDragState({
      mode: 'velocity-ramp',
      startX: clickX,
      startY: clickY,
      currentX: clickX,
      currentY: clickY,
      initialVelocities: initVels
    });
  };

  const dragStateRef = useRef(dragState);
  dragStateRef.current = dragState;
  const isDraggingActive = dragState.mode !== 'none';
  const dragDepsRef = useRef({
    notes,
    onTrackUpdate,
    selectedTrackIndex,
    pixelsPerBeat,
    keyHeight,
    snapBeat,
    pixelToBeat,
    yToPitch,
    handleAuditionKey,
    snapQuantize,
    snapToScale,
    quantizePitchToScale,
    selectedNoteIds,
  });
  dragDepsRef.current = {
    notes,
    onTrackUpdate,
    selectedTrackIndex,
    pixelsPerBeat,
    keyHeight,
    snapBeat,
    pixelToBeat,
    yToPitch,
    handleAuditionKey,
    snapQuantize,
    snapToScale,
    quantizePitchToScale,
    selectedNoteIds,
  };

  // Global Mouse Move and Mouse Up Listeners with requestAnimationFrame throttling
  useEffect(() => {
    if (!isDraggingActive) return;
    let animFrameId: number | null = null;
    let latestClientX = dragStateRef.current.currentX;
    let latestClientY = dragStateRef.current.currentY;

    const handleMouseMove = (e: MouseEvent) => {
      latestClientX = e.clientX;
      latestClientY = e.clientY;
      if (animFrameId !== null) return;

      animFrameId = requestAnimationFrame(() => {
        animFrameId = null;
        const curDrag = dragStateRef.current;
        const {
          notes: curNotes,
          pixelsPerBeat: ppb,
          keyHeight: kh,
          snapBeat: sb,
          pixelToBeat: p2b,
          yToPitch: y2p,
          handleAuditionKey: auditionKey,
          snapToScale: sts,
          quantizePitchToScale: qpts,
        } = dragDepsRef.current;

        if (curDrag.mode === 'move' && curDrag.initialNotes) {
          const deltaPxX = latestClientX - curDrag.startX;
          const deltaPxY = latestClientY - curDrag.startY;

          const deltaBeats = deltaPxX / ppb;
          const snappedDeltaBeats = sb(deltaBeats);
          const deltaKeyRows = Math.round(deltaPxY / kh);
          const deltaPitch = -deltaKeyRows;

          if (curDrag.targetNoteId) {
            const init = curDrag.initialNotes.get(curDrag.targetNoteId);
            if (init) {
              let candidatePitch = Math.max(0, Math.min(127, init.pitch + deltaPitch));
              if (sts) {
                candidatePitch = qpts(candidatePitch);
              }
              if (candidatePitch !== curDrag.lastAuditionedPitch) {
                auditionKey(candidatePitch);
                setDragState(prev => ({
                  ...prev,
                  currentX: latestClientX,
                  currentY: latestClientY,
                  deltaBeats: snappedDeltaBeats,
                  deltaPitch,
                  lastAuditionedPitch: candidatePitch
                }));
                return;
              }
            }
          }

          setDragState(prev => ({
            ...prev,
            currentX: latestClientX,
            currentY: latestClientY,
            deltaBeats: snappedDeltaBeats,
            deltaPitch
          }));
        } else if (curDrag.mode === 'resize-end' && curDrag.initialNotes) {
          const deltaPxX = latestClientX - curDrag.startX;
          const deltaBeats = deltaPxX / ppb;

          setDragState(prev => ({
            ...prev,
            currentX: latestClientX,
            currentY: latestClientY,
            deltaResizeBeats: deltaBeats
          }));
        } else if (curDrag.mode === 'select-box') {
          if (!matrixRef.current) return;
          const rect = matrixRef.current.getBoundingClientRect();
          const curX = latestClientX - rect.left;
          const curY = latestClientY - rect.top;

          setDragState(prev => ({ ...prev, currentX: curX, currentY: curY }));

          const minX = Math.min(curDrag.startX, curX);
          const maxX = Math.max(curDrag.startX, curX);
          const minY = Math.min(curDrag.startY, curY);
          const maxY = Math.max(curDrag.startY, curY);

          const minBeat = p2b(minX);
          const maxBeat = p2b(maxX);
          const topPitch = y2p(minY);
          const bottomPitch = y2p(maxY);

          const insideIds = new Set<string>();
          curNotes.forEach(n => {
            const noteEnd = n.start + n.duration;
            const timeOverlaps = n.start < maxBeat && noteEnd > minBeat;
            const pitchOverlaps = n.note <= topPitch && n.note >= bottomPitch;
            if (timeOverlaps && pitchOverlaps) {
              insideIds.add(n.id);
            }
          });

          setSelectedNoteIds(insideIds);
        } else if (curDrag.mode === 'velocity-ramp' && velocityLaneRef.current) {
          const rect = velocityLaneRef.current.getBoundingClientRect();
          const curX = Math.max(0, latestClientX - rect.left);
          const curY = Math.max(0, Math.min(rect.height, latestClientY - rect.top));

          setDragState(prev => ({ ...prev, currentX: curX, currentY: curY }));
        }
      });
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (animFrameId !== null) {
        cancelAnimationFrame(animFrameId);
      }

      const curDrag = dragStateRef.current;
      const {
        notes: curNotes,
        onTrackUpdate: updateTrack,
        selectedTrackIndex: trackIdx,
        pixelsPerBeat: ppb,
        keyHeight: kh,
        snapBeat: sb,
        snapQuantize: sq,
        snapToScale: sts,
        quantizePitchToScale: qpts,
        selectedNoteIds: selIds,
      } = dragDepsRef.current;

      if (curDrag.mode === 'move' && curDrag.initialNotes) {
        const deltaPxX = e.clientX - curDrag.startX;
        const deltaPxY = e.clientY - curDrag.startY;
        const deltaBeats = deltaPxX / ppb;
        const snappedDeltaBeats = sb(deltaBeats);
        const deltaKeyRows = Math.round(deltaPxY / kh);
        const deltaPitch = -deltaKeyRows;

        if (snappedDeltaBeats !== 0 || deltaPitch !== 0) {
          const updatedNotes = curNotes.map(n => {
            const init = curDrag.initialNotes?.get(n.id);
            if (!init) return n;

            const newStart = Math.max(0, sb(init.start + snappedDeltaBeats));
            let newPitch = Math.max(0, Math.min(127, init.pitch + deltaPitch));
            if (sts) {
              newPitch = qpts(newPitch);
            }

            return {
              ...n,
              start: newStart,
              note: newPitch
            };
          });
          updateTrack(trackIdx, { notes: updatedNotes });
        }
      } else if (curDrag.mode === 'resize-end' && curDrag.initialNotes) {
        const deltaPxX = e.clientX - curDrag.startX;
        const deltaBeats = deltaPxX / ppb;

        const updatedNotes = curNotes.map(n => {
          const init = curDrag.initialNotes?.get(n.id);
          if (!init) return n;

          const newDur = Math.max(sq, sb(init.duration + deltaBeats));
          return {
            ...n,
            duration: newDur
          };
        });
        updateTrack(trackIdx, { notes: updatedNotes });
      } else if (curDrag.mode === 'velocity-ramp' && velocityLaneRef.current) {
        const rect = velocityLaneRef.current.getBoundingClientRect();
        const curY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        const velHeight = 52;
        const startVel = Math.max(1, Math.min(127, Math.round(((rect.height - curDrag.startY) / velHeight) * 127)));
        const endVel = Math.max(1, Math.min(127, Math.round(((rect.height - curY) / velHeight) * 127)));

        const targetSet = selIds.size > 0 ? selIds : new Set(curNotes.map(n => n.id));
        const targetNotes = curNotes.filter(n => targetSet.has(n.id)).sort((a, b) => a.start - b.start);

        if (targetNotes.length > 0) {
          const earliest = targetNotes[0].start;
          const latest = targetNotes[targetNotes.length - 1].start;
          const timeSpan = Math.max(0.001, latest - earliest);

          const updated = curNotes.map(n => {
            if (targetSet.has(n.id)) {
              const alpha = Math.max(0, Math.min(1, (n.start - earliest) / timeSpan));
              const interpolatedVal = Math.round(startVel + (endVel - startVel) * alpha);
              return {
                ...n,
                velocity: Math.max(1, Math.min(127, interpolatedVal))
              };
            }
            return n;
          });
          updateTrack(trackIdx, { notes: updated });
        }
      }

      setDragState({
        mode: 'none',
        startX: 0,
        startY: 0,
        currentX: 0,
        currentY: 0
      });
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      if (animFrameId !== null) {
        cancelAnimationFrame(animFrameId);
      }
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingActive]);

  return (
    <div className="flex flex-col h-full bg-[#0a0914] text-gray-200 select-none overflow-hidden border border-cyan-950/60 rounded-xl shadow-2xl">
      
      {/* Active Harmonic Master Banner */}
      {activeContainer && (
        <div className="bg-gradient-to-r from-purple-950/80 via-[#130f2b] to-cyan-950/80 border-b border-purple-800/40 px-3 py-1.5 flex items-center justify-between text-xs font-mono">
          <div className="flex items-center space-x-2">
            <span className="text-purple-400 font-bold flex items-center space-x-1">
              <Compass className="w-3.5 h-3.5 text-purple-400 animate-spin-slow" />
              <span>HARMONIC MASTER:</span>
            </span>
            <span className="text-white font-bold bg-purple-900/60 px-2 py-0.5 rounded border border-purple-600/50">
              {activeContainer.name}
            </span>
            <span className="text-gray-400 text-[10px]">
              (Bars {activeContainer.startBar + 1}–{activeContainer.startBar + activeContainer.lengthBars} • {activeContainer.scaleMode})
            </span>
          </div>

          <div className="flex items-center space-x-2">
            {/* Chord Voicing Stamper */}
            <div className="flex items-center space-x-1 bg-black/40 px-1.5 py-0.5 rounded border border-purple-900/40">
              <span className="text-[10px] text-gray-400 font-bold">+Voice:</span>
              <button
                onClick={() => handleStampInterval(3)}
                disabled={selectedNoteIds.size === 0}
                className="px-1.5 py-0.5 rounded text-[10px] bg-purple-950 hover:bg-purple-900 text-purple-200 border border-purple-800/50 disabled:opacity-40"
                title="Stamp diatonic 3rd above selection"
              >
                +3rd
              </button>
              <button
                onClick={() => handleStampInterval(5)}
                disabled={selectedNoteIds.size === 0}
                className="px-1.5 py-0.5 rounded text-[10px] bg-purple-950 hover:bg-purple-900 text-purple-200 border border-purple-800/50 disabled:opacity-40"
                title="Stamp diatonic 5th above selection"
              >
                +5th
              </button>
              <button
                onClick={() => handleStampInterval(7)}
                disabled={selectedNoteIds.size === 0}
                className="px-1.5 py-0.5 rounded text-[10px] bg-purple-950 hover:bg-purple-900 text-purple-200 border border-purple-800/50 disabled:opacity-40"
                title="Stamp diatonic 7th above selection"
              >
                +7th
              </button>
              <button
                onClick={() => handleStampInterval(9)}
                disabled={selectedNoteIds.size === 0}
                className="px-1.5 py-0.5 rounded text-[10px] bg-purple-950 hover:bg-purple-900 text-purple-200 border border-purple-800/50 disabled:opacity-40"
                title="Stamp diatonic 9th above selection"
              >
                +9th
              </button>
            </div>

            <button
              onClick={() => setEditingChordId(activeContainer.id)}
              className="px-2 py-0.5 bg-cyan-950/80 hover:bg-cyan-900 text-cyan-300 border border-cyan-800/60 rounded text-[10px] font-bold"
            >
              Edit Chord
            </button>
          </div>
        </div>
      )}

      {/* Top Inspector & Toolbar */}
      <div className="flex items-center justify-between p-2.5 bg-[#0f0e20] border-b border-cyan-900/40">
        <div className="flex items-center space-x-2.5">
          <span className="text-xs font-bold font-mono text-cyan-300 flex items-center space-x-1.5">
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse shadow-sm shadow-cyan-400" />
            <span>MIDI:</span>
          </span>

          {/* Track Selector */}
          <select
            value={selectedTrackIndex}
            onChange={(e) => {
              setSelectedTrackIndex(Number(e.target.value));
              setSelectedNoteIds(new Set());
            }}
            className="bg-[#18162e] border border-cyan-700/50 rounded px-2 py-1 text-xs font-mono font-bold text-cyan-200 outline-none"
          >
            {tracks.map((t, idx) => (
              <option key={t.id || idx} value={idx}>
                {t.name} (Ch {t.channel}) - {t.notes?.length || 0} notes
              </option>
            ))}
          </select>

          {/* UX-P7-003: Shown Piano Roll Octaves Picker + H/V Zoom + Movable Grid Pan */}
          <div className="flex flex-wrap items-center gap-1.5 bg-black/40 px-2 py-0.5 rounded border border-gray-800 text-xs font-mono">
            <span className="text-gray-400 text-[10px]">Oct:</span>
            <button
              onClick={() => {
                setLockOctaveRange(true);
                setOctaveOffset(p => Math.max(MIDI_OCTAVE_MIN, p - 1));
              }}
              className="px-1.5 py-0.5 hover:bg-cyan-900/50 text-cyan-300 rounded font-bold"
              title="Shift piano roll down 1 octave (down to C-1 = MIDI 0)"
            >
              -
            </button>
            <span className="text-cyan-200 font-bold px-0.5" title={`MIDI ${startMidiNote}–${endMidiNote}`}>
              {midiRange.label}
            </span>
            <button
              onClick={() => {
                setLockOctaveRange(true);
                const maxStart = Math.max(MIDI_OCTAVE_MIN, MIDI_OCTAVE_MAX - Math.min(10, visibleOctaves) + 1);
                setOctaveOffset(p => Math.min(maxStart, p + 1));
              }}
              className="px-1.5 py-0.5 hover:bg-cyan-900/50 text-cyan-300 rounded font-bold"
              title="Shift piano roll up 1 octave (up to G9 = MIDI 127)"
            >
              +
            </button>
            <select
              value={visibleOctaves}
              onChange={(e) => {
                const nextSpan = Number(e.target.value);
                setLockOctaveRange(true);
                setVisibleOctaves(nextSpan);
                if (nextSpan >= 11) {
                  setOctaveOffset(MIDI_OCTAVE_MIN);
                } else {
                  const maxStart = Math.max(MIDI_OCTAVE_MIN, MIDI_OCTAVE_MAX - nextSpan + 1);
                  setOctaveOffset((prev) => Math.max(MIDI_OCTAVE_MIN, Math.min(prev, maxStart)));
                }
              }}
              title="Choose number of piano roll octaves shown (Standard MIDI 0–127 = C-1 to G9)"
              className="bg-[#121024] border border-cyan-800/60 rounded px-1 py-0.5 text-[10px] text-cyan-200 outline-none"
            >
              {[1, 2, 3, 4, 6, 8, 11].map((octs) => (
                <option key={octs} value={octs}>
                  {octs >= 11 ? 'All 128 (C-1–G9)' : `${octs} Oct`}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setLockOctaveRange((v) => !v)}
              title={lockOctaveRange ? 'Octave range locked (click to auto-center on track switch)' : 'Auto-center on track switch'}
              className={`px-1 py-0.5 rounded text-[10px] ${
                lockOctaveRange ? 'bg-cyan-600/30 text-cyan-200' : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              {lockOctaveRange ? '🔒' : '🔓'}
            </button>

            <span className="text-gray-700">|</span>

            {/* Horizontal Zoom (H-Zoom) */}
            <span className="text-gray-400 text-[10px]" title="Horizontal Zoom (or Ctrl+Wheel)">H:</span>
            <button
              type="button"
              onClick={() => setPixelsPerBeat((p) => Math.max(24, p - 12))}
              className="px-1 hover:bg-cyan-900/50 text-cyan-300 rounded font-bold"
              title="Horizontal Zoom Out"
            >
              −
            </button>
            <input
              type="range"
              min={24}
              max={180}
              step={4}
              value={pixelsPerBeat}
              onChange={(e) => setPixelsPerBeat(Number(e.target.value))}
              className="w-12 accent-cyan-400"
              title={`Horizontal Zoom: ${pixelsPerBeat}px/beat (Ctrl+Wheel)`}
            />
            <button
              type="button"
              onClick={() => setPixelsPerBeat((p) => Math.min(180, p + 12))}
              className="px-1 hover:bg-cyan-900/50 text-cyan-300 rounded font-bold"
              title="Horizontal Zoom In"
            >
              +
            </button>

            {/* Vertical Zoom (V-Zoom) */}
            <span className="text-gray-400 text-[10px]" title="Vertical Zoom (or Alt+Wheel)">V:</span>
            <button
              type="button"
              onClick={() => setKeyHeight((h) => Math.max(12, h - 2))}
              className="px-1 hover:bg-purple-900/50 text-purple-300 rounded font-bold"
              title="Vertical Zoom Out"
            >
              −
            </button>
            <input
              type="range"
              min={12}
              max={40}
              step={1}
              value={keyHeight}
              onChange={(e) => setKeyHeight(Number(e.target.value))}
              className="w-10 accent-purple-400"
              title={`Vertical Zoom: ${keyHeight}px/row (Alt+Wheel)`}
            />
            <button
              type="button"
              onClick={() => setKeyHeight((h) => Math.min(40, h + 2))}
              className="px-1 hover:bg-purple-900/50 text-purple-300 rounded font-bold"
              title="Vertical Zoom In"
            >
              +
            </button>

            {/* Movable Grid Pan Tool + Timeline Scrub */}
            <button
              type="button"
              onClick={() => setTool((t) => (t === 'pan' ? 'select' : 'pan'))}
              title="Hand Pan Tool — drag anywhere on grid to move timeline & pitch (or Middle-Click Drag)"
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                tool === 'pan'
                  ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200'
                  : 'bg-gray-900 border-gray-700 text-gray-300 hover:border-emerald-500/50'
              }`}
            >
              ✋ Pan
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(32, totalBeats - 16)}
              step={1}
              value={Math.min(timelineScrollBeat, Math.max(32, totalBeats - 16))}
              onChange={(e) => {
                const beat = Number(e.target.value);
                setTimelineScrollBeat(beat);
                if (gridScrollRef.current) {
                  gridScrollRef.current.scrollLeft = beat * pixelsPerBeat;
                }
              }}
              title={`Move Grid Timeline (Bar ${Math.floor(timelineScrollBeat / 4) + 1})`}
              className="w-16 accent-emerald-400"
            />
            <span className="text-[10px] text-emerald-300 font-bold">
              B{Math.floor(timelineScrollBeat / 4) + 1}
            </span>

            {/* UX-P8-003: Synced Loop Indicator & Toggle */}
            <button
              type="button"
              onClick={() => midiEngine.setLoop(!loopState.enabled)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition ${
                loopState.enabled
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                  : 'bg-gray-900 border-gray-700 text-gray-400 hover:text-gray-200'
              }`}
              title={`Active Loop synced with Arrange: Bar ${Math.floor(loopState.start / 4) + 1}–${Math.max(Math.floor(loopState.start / 4) + 1, Math.ceil(loopState.end / 4))}`}
            >
              🔁 L:{Math.floor(loopState.start / 4) + 1}–{Math.max(Math.floor(loopState.start / 4) + 1, Math.ceil(loopState.end / 4))}
            </button>
          </div>

          {/* Master Tempo Widget in MIDI Editor */}
          <MasterTempoWidget
            tempo={bpm}
            onTempoChange={onTempoChange}
            compact={true}
          />

          {/* Diatonic Transpose vs Chromatic Toggle */}
          <button
            onClick={() => setDiatonicTranspose(p => !p)}
            className={`px-2 py-1 rounded text-[10px] font-mono border transition ${
              diatonicTranspose
                ? 'bg-purple-900/80 text-purple-200 border-purple-600 font-bold'
                : 'bg-gray-800 text-gray-400 border-gray-700'
            }`}
            title="Diatonic transposition moves notes by in-key scale steps rather than raw semitones"
          >
            {diatonicTranspose ? '🎵 Diatonic' : '🎹 Chromatic'}
          </button>

          {/* Transpose Quick Tools */}
          <div className="flex items-center space-x-1">
            <button
              onClick={() => handleTransposeSelected(-1)}
              className="px-1.5 py-1 rounded bg-purple-950/60 hover:bg-purple-900 text-purple-200 text-[10px] font-mono border border-purple-800/40"
              title="Down 1 Step (Down Arrow)"
            >
              -1
            </button>
            <button
              onClick={() => handleTransposeSelected(1)}
              className="px-1.5 py-1 rounded bg-purple-950/60 hover:bg-purple-900 text-purple-200 text-[10px] font-mono border border-purple-800/40"
              title="Up 1 Step (Up Arrow)"
            >
              +1
            </button>
            <button
              onClick={() => handleTransposeSelected(-12, true)}
              className="px-1.5 py-1 rounded bg-purple-950/60 hover:bg-purple-900 text-purple-200 text-[10px] font-mono border border-purple-800/40"
              title="Down 1 Octave (Shift+Down)"
            >
              -12
            </button>
            <button
              onClick={() => handleTransposeSelected(12, true)}
              className="px-1.5 py-1 rounded bg-purple-950/60 hover:bg-purple-900 text-purple-200 text-[10px] font-mono border border-purple-800/40"
              title="Up 1 Octave (Shift+Up)"
            >
              +12
            </button>
          </div>

          {/* Scale-Lock Diatonic Filter (Blocks & Shadows Out-of-Key Input) */}
          <button
            onClick={() => setLockOutOfScale((v) => !v)}
            className={`px-2 py-1 rounded text-[10px] font-bold border transition ${
              lockOutOfScale
                ? 'bg-emerald-600/90 text-slate-950 border-emerald-400 shadow-sm shadow-emerald-500/40'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
            }`}
            title="Lock Out-of-Key Notes: silences and prevents placing/auditioning dissonant notes outside the active scale"
          >
            {lockOutOfScale ? '🔒 Key Locked' : '🔓 Lock Key'}
          </button>

          {/* MIDI-PRO-001: Fold to Scale / Fold to Used Notes */}
          <button
            onClick={() =>
              setFoldMode((m) => (m === 'off' ? 'scale' : m === 'scale' ? 'used' : 'off'))
            }
            className={`px-2 py-1 rounded text-[10px] font-mono font-bold border transition ${
              foldMode === 'scale'
                ? 'bg-purple-600/90 text-white border-purple-400 shadow-sm'
                : foldMode === 'used'
                ? 'bg-cyan-600/90 text-black border-cyan-300 shadow-sm'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
            }`}
            title="Cycle Fold Mode: Off (Chromatic) → Fold to Scale (Hide Dissonant Rows) → Fold to Used Notes"
          >
            {foldMode === 'off' ? '🪗 Fold: Off' : foldMode === 'scale' ? '🪗 Fold: Scale' : '🪗 Fold: Used'}
          </button>

          {/* Mute / Unmute All Dissonant (Out-of-Scale) Notes in Clip */}
          <button
            onClick={handleToggleMuteDissonant}
            disabled={dissonantNotes.length === 0}
            className={`px-2 py-1 rounded text-[10px] font-mono font-bold border transition disabled:opacity-40 ${
              allDissonantMuted
                ? 'bg-amber-600/90 text-black border-amber-300 shadow-sm'
                : 'bg-slate-900 hover:bg-slate-800 text-amber-200 border-amber-700/60'
            }`}
            title={
              dissonantNotes.length === 0
                ? 'No dissonant (out-of-scale) notes in this clip'
                : allDissonantMuted
                ? `Unmute ${dissonantNotes.length} dissonant note(s) in this clip`
                : `Mute all ${dissonantNotes.length} dissonant (out-of-scale) note(s) in this clip`
            }
          >
            {allDissonantMuted
              ? `🔊 Dissonant Muted (${dissonantNotes.length})`
              : `🔇 Mute Dissonant (${dissonantNotes.length})`}
          </button>

          {/* NeuroMod Note Event Functions Suite (11.3 + MIDI-PRO) */}
          <div className="flex items-center space-x-1 pl-1 border-l border-cyan-900/40">
            <button
              onClick={handleMakeLegato}
              disabled={selectedNoteIds.size === 0}
              className="px-2 py-1 rounded bg-teal-950/70 hover:bg-teal-900 text-teal-200 text-[10px] font-mono border border-teal-800/40 disabled:opacity-40"
              title="Make Legato (Ctrl+L): Extends selected notes to the start of the next note"
            >
              🔗 Legato (⌃L)
            </button>
            <button
              onClick={() => handleScaleContent(0.5)}
              disabled={selectedNoteIds.size === 0}
              className="px-1.5 py-1 rounded bg-blue-950/70 hover:bg-blue-900 text-blue-200 text-[10px] font-mono border border-blue-800/40 disabled:opacity-40"
              title="Scale 50%: Double-time 2x playback speed"
            >
              2x
            </button>
            <button
              onClick={() => handleScaleContent(2.0)}
              disabled={selectedNoteIds.size === 0}
              className="px-1.5 py-1 rounded bg-blue-950/70 hover:bg-blue-900 text-blue-200 text-[10px] font-mono border border-blue-800/40 disabled:opacity-40"
              title="Scale 200%: Half-time 0.5x playback speed"
            >
              ½x
            </button>
            <button
              onClick={handleReversePattern}
              disabled={selectedNoteIds.size <= 1}
              className="px-1.5 py-1 rounded bg-indigo-950/70 hover:bg-indigo-900 text-indigo-200 text-[10px] font-mono border border-indigo-800/40 disabled:opacity-40"
              title="Reverse Pattern: Inverts chronological note sequence"
            >
              ⇄ Rev
            </button>
            <button
              onClick={handleInvertSelected}
              disabled={selectedNoteIds.size <= 1}
              className="px-1.5 py-1 rounded bg-indigo-950/70 hover:bg-indigo-900 text-indigo-200 text-[10px] font-mono border border-indigo-800/40 disabled:opacity-40"
              title="Invert Pitch (Alt+I): Mirrors selected notes vertically around midpoint"
            >
              ⇅ Inv
            </button>
            <button
              onClick={handleStrumSelected}
              disabled={selectedNoteIds.size < 2}
              className="px-1.5 py-1 rounded bg-fuchsia-950/70 hover:bg-fuchsia-900 text-fuchsia-200 text-[10px] font-mono border border-fuchsia-800/40 disabled:opacity-40"
              title="Strum Chords (Alt+S): Fans simultaneous notes ascending with velocity tilt"
            >
              🎸 Strum
            </button>
            <button
              onClick={() => handleRatchetSelected(3)}
              disabled={selectedNoteIds.size === 0}
              className="px-1.5 py-1 rounded bg-amber-950/70 hover:bg-amber-900 text-amber-200 text-[10px] font-mono border border-amber-800/40 disabled:opacity-40"
              title="Ratchet Triplet (3x): Splits selected notes into triplet rolls"
            >
              ×3
            </button>
            <button
              onClick={() => handleRatchetSelected(4)}
              disabled={selectedNoteIds.size === 0}
              className="px-1.5 py-1 rounded bg-amber-950/70 hover:bg-amber-900 text-amber-200 text-[10px] font-mono border border-amber-800/40 disabled:opacity-40"
              title="Ratchet Chopper 4x (Ctrl+U): Splits selected notes into 4 equal roll hits"
            >
              ⚡×4
            </button>
            <button
              onClick={handleToggleMuteSelected}
              disabled={selectedNoteIds.size === 0}
              className="px-1.5 py-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 text-[10px] font-mono border border-slate-700 disabled:opacity-40"
              title="Mute / Unmute Selected Notes (0)"
            >
              🔇 Mute
            </button>
            {/* MIDI-PRO-007: Per-Note Probability / Chance % */}
            <div
              className={`flex items-center space-x-1 px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-[10px] font-mono ${
                selectedNoteIds.size === 0 ? 'opacity-40' : ''
              }`}
              title="Per-Note Trigger Probability / Chance % (selected notes)"
            >
              <span className="text-amber-300">🎲</span>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={selectedProbability}
                disabled={selectedNoteIds.size === 0}
                onChange={(e) => handleSetSelectedProbability(Number(e.target.value))}
                className="w-12 accent-amber-400 cursor-pointer"
              />
              <span className="text-amber-200 w-7 text-right">{selectedProbability}%</span>
            </div>
            {/* MIDI-PRO-008: Step-Input MIDI Mode */}
            <button
              onClick={() => {
                setStepInputEnabled((v) => {
                  if (!v) setStepCursorBeat(Math.max(0, snapBeat(currentTime)));
                  return !v;
                });
              }}
              className={`px-2 py-1 rounded text-[10px] font-mono font-bold border transition ${
                stepInputEnabled
                  ? 'bg-fuchsia-600 text-white border-fuchsia-300 shadow-sm shadow-fuchsia-500/40'
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
              }`}
              title="Step-Input MIDI Mode: press QWERTY piano keys (A-K) to step-enter notes, '.' for rest"
            >
              {stepInputEnabled ? `🎹 Step @${stepCursorBeat.toFixed(1)}b` : '🎹 Step In'}
            </button>
            <button
              onClick={handleQuickSlice}
              disabled={selectedNoteIds.size === 0}
              className="px-1.5 py-1 rounded bg-yellow-950/70 hover:bg-yellow-900 text-yellow-200 text-[10px] font-mono border border-yellow-800/40 disabled:opacity-40"
              title="Quick Slice: Chops selected notes across the active snap grid"
            >
              ✂ Slice
            </button>
          </div>

          {/* Groove Quantize (DNB Swing DNA) */}
          <button
            onClick={() => handleGrooveQuantizeSelected('Amen')}
            disabled={selectedNoteIds.size === 0}
            className="px-2 py-1 rounded bg-amber-950/70 hover:bg-amber-900 text-amber-200 text-[10px] font-mono border border-amber-800/40 disabled:opacity-40"
            title="Apply Amen Break swing DNA to selection (Shift+Q)"
          >
            🥁 Amen Groove (⇧Q)
          </button>

          {/* Musical Asset Pattern Generator Launch */}
          <button
            onClick={() => setShowAssetGenerator(true)}
            className="px-2 py-1 rounded bg-gradient-to-r from-cyan-900/80 to-purple-900/80 hover:from-cyan-700 hover:to-purple-700 text-cyan-200 text-[10px] font-mono font-bold border border-cyan-600/60 shadow-sm"
            title="Open Musical Asset & MIDI Pattern Synthesizer Studio for active track"
          >
            ✨ Asset Gen
          </button>

          {/* Duplicate, Quantize & Humanize */}
          <button
            onClick={handleDuplicateSelected}
            disabled={selectedNoteIds.size === 0}
            className="px-2 py-1 rounded bg-cyan-950/70 hover:bg-cyan-900 text-cyan-200 text-[10px] font-mono border border-cyan-800/40 disabled:opacity-40"
            title="Duplicate selected notes (Ctrl+D)"
          >
            📋 Dupl
          </button>
          <button
            onClick={handleQuantizeSelected}
            className="px-2 py-1 rounded bg-emerald-950/70 hover:bg-emerald-900 text-emerald-200 text-[10px] font-mono border border-emerald-800/40"
            title="Quantize selected notes to snap grid (Q)"
          >
            📐 Q
          </button>
          <button
            onClick={handleHumanizeSelected}
            className="px-2 py-1 rounded bg-pink-950/70 hover:bg-pink-900 text-pink-200 text-[10px] font-mono border border-pink-800/40"
            title="Humanize velocities +/-10% (H)"
          >
            🎲 H
          </button>
        </div>

        {/* Right Tools: Snap Quantize, Tool, Close */}
        <div className="flex items-center space-x-2 text-xs font-mono">
          <div className="flex items-center space-x-1 bg-black/40 px-2 py-1 rounded border border-gray-800">
            <span className="text-gray-400 text-[10px]">Snap:</span>
            <select
              value={snapQuantize}
              onChange={(e) => setSnapQuantize(Number(e.target.value))}
              className="bg-transparent text-cyan-300 text-xs outline-none cursor-pointer"
            >
              <option value={1.0} className="bg-gray-900">1/4 Beat (1/1)</option>
              <option value={0.5} className="bg-gray-900">1/8 Beat (1/2)</option>
              <option value={0.25} className="bg-gray-900">1/16 Beat (1/4)</option>
              <option value={0.125} className="bg-gray-900">1/32 Beat (1/8)</option>
            </select>
          </div>

          {/* Tool Picker */}
          <div className="flex space-x-1 bg-[#151328] p-0.5 rounded border border-gray-800">
            <button
              onClick={() => setTool('select')}
              className={`px-2 py-1 rounded text-[11px] flex items-center space-x-1 ${
                tool === 'select' ? 'bg-cyan-500 text-black font-bold shadow' : 'text-gray-400 hover:text-cyan-300'
              }`}
              title="Pointer Tool (1): Select, move, and resize notes"
            >
              <MousePointer className="w-3 h-3" />
            </button>
            <button
              onClick={() => setTool('pencil')}
              className={`px-2 py-1 rounded text-[11px] flex items-center space-x-1 ${
                tool === 'pencil' ? 'bg-cyan-500 text-black font-bold shadow' : 'text-gray-400 hover:text-cyan-300'
              }`}
              title="Pen Tool (3): Click to draw notes. Hold Alt to Quick Draw continuous stream"
            >
              <Edit3 className="w-3 h-3" />
            </button>
            <button
              onClick={() => setTool('knife')}
              className={`px-2 py-1 rounded text-[11px] flex items-center space-x-1 ${
                tool === 'knife' ? 'bg-yellow-500 text-black font-bold shadow' : 'text-gray-400 hover:text-yellow-300'
              }`}
              title="Knife / Split Tool (5): Click note to slice at beat position"
            >
              <Scissors className="w-3 h-3" />
            </button>
            <button
              onClick={() => setTool('erase')}
              className={`px-2 py-1 rounded text-[11px] flex items-center space-x-1 ${
                tool === 'erase' ? 'bg-red-600 text-white font-bold shadow' : 'text-gray-400 hover:text-red-300'
              }`}
              title="Erase Tool (4): Click notes to delete them"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>

          {/* Expression Lane Toggle */}
          <button
            onClick={() => setShowExpressionLane(p => !p)}
            className={`px-2 py-1 rounded text-xs font-mono border transition-all ${
              showExpressionLane ? 'bg-cyan-950/80 text-cyan-300 border-cyan-700 shadow-sm' : 'bg-gray-900 text-gray-500 border-gray-800'
            }`}
            title="Toggle Velocity & Modulation Expression Lane"
          >
            📊 Mod
          </button>

          {/* Ghost Notes Toggle */}
          <button
            onClick={() => setShowGhostNotes(p => !p)}
            className={`px-2 py-1 rounded text-xs font-mono border ${
              showGhostNotes ? 'bg-indigo-950/80 text-indigo-300 border-indigo-700' : 'bg-gray-900 text-gray-500 border-gray-800'
            }`}
            title="Toggle Ghost Notes from Other Tracks"
          >
            👻
          </button>

          {onClose && (
            <button
              onClick={onClose}
              className="p-1 rounded text-gray-400 hover:text-white hover:bg-gray-800 transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main Pitch & Note Matrix Viewport */}
      <div className="flex-1 flex overflow-hidden min-h-0 relative">
        {/* Left Vertical Piano Keys */}
        <div
          ref={pianoKeysRef}
          className="w-16 bg-[#0a0815] border-r border-cyan-900/30 flex-shrink-0 flex flex-col overflow-hidden pointer-events-auto"
        >
          {visiblePitches.map((pitch) => {
            const noteName = NOTE_NAMES[pitch % 12];
            const isBlack = noteName.includes('#');
            const tension = getPitchTensionType(pitch);

            return (
              <div
                key={pitch}
                onClick={() => handleAuditionKey(pitch)}
                className={`flex items-center justify-between px-1.5 text-[9px] font-mono cursor-pointer border-b flex-shrink-0 ${
                  tension === 'root'
                    ? 'bg-[#183626] text-emerald-300 font-bold border-emerald-500/60 hover:bg-emerald-800'
                    : tension === 'chord'
                    ? 'bg-[#102438] text-cyan-200 font-bold border-cyan-800/60 hover:bg-cyan-800'
                    : tension === 'scale'
                    ? (isBlack ? 'bg-[#1f1936] text-purple-200 border-purple-900/40 hover:bg-purple-900' : 'bg-[#292247] text-purple-100 border-purple-900/50 hover:bg-purple-800')
                    : 'bg-black text-red-400 font-bold border-red-900/60 hover:bg-red-950/60'
                }`}
                style={{ height: keyHeight }}
                title={`Note ${noteName}${Math.floor(pitch / 12) - 1} (${pitch}) [${tension.toUpperCase()}]`}
              >
                <span>{noteName}{Math.floor(pitch / 12) - 1}</span>
                {tension === 'root' ? (
                  <span className="text-[8px] text-emerald-400">●</span>
                ) : tension === 'chord' ? (
                  <span className="text-[7px] text-cyan-400">▲</span>
                ) : tension === 'scale' ? (
                  <span className="text-[7px] text-purple-400">◆</span>
                ) : (
                  <span className="text-[8px] text-red-500">✕</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Scrollable Note Matrix Canvas / Grid (UX-P7-003: Ctrl/Alt Wheel Zoom + Hand/Middle-Click Pan) */}
        <div
          ref={gridScrollRef}
          className="flex-1 overflow-auto custom-scrollbar relative"
          onWheel={handleGridWheel}
          onMouseDown={(e) => {
            if (e.button === 1 || tool === 'pan') {
              handleStartGridPan(e);
            }
          }}
          onScroll={(e) => {
            const target = e.currentTarget;
            setTimelineScrollBeat(Math.round(target.scrollLeft / Math.max(1, pixelsPerBeat)));
            if (pianoKeysRef.current) {
              pianoKeysRef.current.scrollTop = target.scrollTop;
            }
            if (velocityLaneRef.current) {
              velocityLaneRef.current.scrollLeft = target.scrollLeft;
            }
            if (target.scrollLeft + target.clientWidth > totalBeats * pixelsPerBeat - 600) {
              setTotalBeats(prev => prev + 256);
            }
          }}
        >
          {/* Note Matrix Background Rows */}
          <div
            ref={matrixRef}
            className={`relative ${
              tool === 'pan'
                ? 'cursor-grab active:cursor-grabbing'
                : tool === 'pencil'
                ? 'cursor-crosshair'
                : tool === 'erase'
                ? 'cursor-not-allowed'
                : 'cursor-default'
            }`}
            onMouseDown={(e) => {
              if (e.button === 1 || tool === 'pan') return;
              handleGridMouseDown(e);
            }}
            style={{
              width: totalBeats * pixelsPerBeat,
              height: visiblePitches.length * keyHeight,
              backgroundImage: `repeating-linear-gradient(to right, rgba(6,182,212,0.35) 0px, rgba(6,182,212,0.35) 1px, transparent 1px, transparent ${pixelsPerBeat * 4}px), repeating-linear-gradient(to right, rgba(255,255,255,0.05) 0px, rgba(255,255,255,0.05) 1px, transparent 1px, transparent ${pixelsPerBeat}px)`,
            }}
          >
            {/* Horizontal pitch row guidelines */}
            {visiblePitches.map((pitch, idx) => {
              const tension = getPitchTensionType(pitch);

              return (
                <div
                  key={pitch}
                  className={`absolute left-0 right-0 border-b border-black/30 pointer-events-none ${
                    tension === 'root'
                      ? 'bg-emerald-950/25'
                      : tension === 'chord'
                      ? 'bg-cyan-950/25'
                      : tension === 'scale'
                      ? 'bg-purple-950/20'
                      : 'bg-[#040308]/95'
                  }`}
                  style={{
                    top: idx * keyHeight,
                    height: keyHeight
                  }}
                />
              );
            })}

            {/* Bar labels along top (CSS background renders beat & bar grid lines) */}
            {Array.from({ length: Math.ceil(totalBeats / 4) }, (_, bar) => (
              <div
                key={`bar-${bar}`}
                className="absolute top-0 pointer-events-none"
                style={{ left: bar * 4 * pixelsPerBeat }}
              >
                <span className="text-[9px] font-mono text-cyan-500/80 pl-1 select-none">Bar {bar + 1}</span>
              </div>
            ))}

            {/* UX-P8-003: Synced Active Loop Selection Overlay & Draggable Handles (Synced with Arrange) */}
            {loopState.end > loopState.start && (
              <div
                className={`absolute top-0 bottom-0 pointer-events-none z-10 border-x ${
                  loopState.enabled
                    ? 'bg-emerald-400/10 border-emerald-400/70'
                    : 'bg-slate-400/5 border-slate-500/35 border-dashed'
                }`}
                style={{
                  left: loopState.start * pixelsPerBeat,
                  width: Math.max(8, (loopState.end - loopState.start) * pixelsPerBeat),
                }}
              >
                {/* Top draggable loop brace bar */}
                <div
                  className={`pointer-events-auto h-3.5 w-full flex items-center justify-between px-1 text-[8px] font-mono font-bold select-none ${
                    loopState.enabled
                      ? 'bg-emerald-500/40 text-emerald-100 border-b border-emerald-400/70'
                      : 'bg-slate-700/40 text-slate-300 border-b border-slate-500/40'
                  }`}
                  title="Active Loop Region (synced with MIDI Arrange) — drag edges to resize"
                >
                  <div
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      const startX = e.clientX;
                      const origStart = loopState.start;
                      const onMove = (ev: MouseEvent) => {
                        const deltaBeats = Math.round((ev.clientX - startX) / pixelsPerBeat);
                        const nextStart = Math.max(0, Math.min(loopState.end - 1, origStart + deltaBeats));
                        midiEngine.setLoopRegion(nextStart, loopState.end);
                      };
                      const onUp = () => {
                        window.removeEventListener('mousemove', onMove);
                        window.removeEventListener('mouseup', onUp);
                      };
                      window.addEventListener('mousemove', onMove);
                      window.addEventListener('mouseup', onUp);
                    }}
                    className="w-2.5 h-full cursor-ew-resize bg-emerald-300/70 hover:bg-emerald-200 rounded-l"
                    title="Drag loop start"
                  />
                  <span className="truncate px-1">
                    {loopState.enabled ? '🔁 LOOP' : 'LOOP (OFF)'} {Math.floor(loopState.start / 4) + 1}–{Math.ceil(loopState.end / 4)}
                  </span>
                  <div
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      const startX = e.clientX;
                      const origEnd = loopState.end;
                      const onMove = (ev: MouseEvent) => {
                        const deltaBeats = Math.round((ev.clientX - startX) / pixelsPerBeat);
                        const nextEnd = Math.max(loopState.start + 1, origEnd + deltaBeats);
                        midiEngine.setLoopRegion(loopState.start, nextEnd);
                      };
                      const onUp = () => {
                        window.removeEventListener('mousemove', onMove);
                        window.removeEventListener('mouseup', onUp);
                      };
                      window.addEventListener('mousemove', onMove);
                      window.addEventListener('mouseup', onUp);
                    }}
                    className="w-2.5 h-full cursor-ew-resize bg-emerald-300/70 hover:bg-emerald-200 rounded-r"
                    title="Drag loop end"
                  />
                </div>
              </div>
            )}

            {/* Playhead Marker (isolated GPU layer) */}
            <PlayheadCursor
              pixelsPerBeat={pixelsPerBeat}
              currentTimeOverride={currentTime}
              className="absolute top-0 bottom-0 w-0.5 bg-yellow-400 shadow-sm shadow-yellow-400 pointer-events-none z-30"
            />

            {/* MIDI-PRO-008: Step-Input Cursor Indicator */}
            {stepInputEnabled && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-fuchsia-400 shadow-[0_0_8px_rgba(232,121,249,0.9)] pointer-events-none z-30"
                style={{ left: stepCursorBeat * pixelsPerBeat }}
              />
            )}

            {/* Ghost Notes from other tracks (MIDI-PRO-008: click ghost note to jump & edit its track) */}
            {showGhostNotes && tracks.map((trk, tIdx) => {
              if (tIdx === selectedTrackIndex || !trk.notes) return null;
              return trk.notes.map(gn => {
                const rowIdx = pitchToRowIndex.get(gn.note);
                if (rowIdx === undefined) return null;
                const top = rowIdx * keyHeight;
                const left = gn.start * pixelsPerBeat;
                const width = Math.max(4, gn.duration * pixelsPerBeat);

                return (
                  <div
                    key={`ghost_${trk.id}_${gn.id}`}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setSelectedTrackIndex(tIdx);
                      setSelectedNoteIds(new Set([gn.id]));
                    }}
                    className="absolute rounded bg-indigo-500/20 hover:bg-indigo-400/40 border border-indigo-400/35 hover:border-indigo-300 cursor-pointer z-10 transition-colors"
                    style={{
                      left,
                      top: top + 1,
                      width,
                      height: keyHeight - 2
                    }}
                    title={`Ghost Note (${trk.name}) — click to switch & edit`}
                  />
                );
              });
            })}

            {/* Active Track MIDI Notes with Harmonic Tension Color Coding */}
            {notes.map(note => {
              const isDraggingNote = dragState.mode === 'move' && selectedNoteIds.has(note.id);
              const isResizingNote = dragState.mode === 'resize-end' && (dragState.targetNoteId === note.id || selectedNoteIds.has(note.id));

              // Compute transient position/duration during drag without re-rendering parent tree
              let effectivePitch = note.note;
              let effectiveStart = note.start;
              let effectiveDuration = note.duration;

              if (isDraggingNote) {
                effectiveStart = Math.max(0, snapBeat(note.start + (dragState.deltaBeats || 0)));
                let p = Math.max(0, Math.min(127, note.note + (dragState.deltaPitch || 0)));
                if (snapToScale) {
                  p = quantizePitchToScale(p);
                }
                effectivePitch = p;
              } else if (isResizingNote) {
                effectiveDuration = Math.max(snapQuantize, snapBeat(note.duration + (dragState.deltaResizeBeats || 0)));
              }

              const rowIdx = pitchToRowIndex.get(effectivePitch);
              if (rowIdx === undefined) return null;
              const top = rowIdx * keyHeight;
              const left = effectiveStart * pixelsPerBeat;
              const width = Math.max(6, effectiveDuration * pixelsPerBeat);
              const isSelected = selectedNoteIds.has(note.id);
              const tension = getPitchTensionType(effectivePitch);
              const isMutedNote = Boolean(note.muted);

              return (
                <div
                  key={note.id}
                  onMouseDown={(e) => handleNoteMouseDown(note, e)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!selectedNoteIds.has(note.id)) {
                      setSelectedNoteIds(new Set([note.id]));
                    }
                    contextMenuService.open(e.clientX, e.clientY, [
                      { label: 'Make Legato', icon: '🔗', shortcut: 'Ctrl+L', onClick: () => handleMakeLegato() },
                      { label: 'Ratchet ×4 Roll', icon: '⚡', shortcut: 'Ctrl+U', onClick: () => handleRatchetSelected(4) },
                      { label: 'Ratchet ×3 Triplet', icon: '🥁', onClick: () => handleRatchetSelected(3) },
                      { label: 'Strum Chord', icon: '🎸', shortcut: 'Alt+S', onClick: () => handleStrumSelected() },
                      { label: 'Invert Pitch', icon: '⇅', shortcut: 'Alt+I', onClick: () => handleInvertSelected() },
                      { label: 'Duplicate', icon: '📋', shortcut: 'Ctrl+D', dividerBefore: true, onClick: () => handleDuplicateSelected() },
                      { label: note.muted ? 'Unmute Note(s)' : 'Mute Note(s)', icon: '🔇', shortcut: '0', onClick: () => handleToggleMuteSelected() },
                      { label: 'Delete Note(s)', icon: '🗑️', shortcut: 'Del', danger: true, dividerBefore: true, onClick: () => handleDeleteSelected() },
                    ], `🎵 ${NOTE_NAMES[effectivePitch % 12]}${Math.floor(effectivePitch / 12) - 1} Note`);
                  }}
                  className={`absolute rounded flex items-center justify-between text-[9px] font-mono cursor-move select-none z-20 group ${
                    isMutedNote ? 'opacity-35 border-dashed line-through ' : ''
                  }${
                    isSelected
                      ? 'bg-yellow-400 text-black font-bold ring-2 ring-white shadow-lg shadow-yellow-400/30'
                      : tension === 'root'
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-400 text-black font-bold border border-emerald-300 shadow-sm'
                      : tension === 'chord'
                      ? 'bg-gradient-to-r from-cyan-500 to-blue-500 text-black font-bold border border-cyan-300 shadow-sm'
                      : tension === 'scale'
                      ? 'bg-gradient-to-r from-purple-500 to-indigo-400 text-white border border-purple-300/50 shadow-sm'
                      : 'bg-black text-red-500 font-bold border-2 border-red-600 shadow-lg shadow-red-950/90'
                  }`}
                  style={{
                    left,
                    top: top + 1,
                    width,
                    height: keyHeight - 2,
                    willChange: isDraggingNote || isResizingNote ? 'left, top, width' : 'auto'
                  }}
                  title={`${NOTE_NAMES[effectivePitch % 12]}${Math.floor(effectivePitch / 12) - 1} | Vel: ${note.velocity} | Chance: ${note.probability ?? 100}% | Start: ${effectiveStart.toFixed(2)}b | [${tension.toUpperCase()}]`}
                >
                  {typeof note.probability === 'number' && note.probability < 100 && width >= 24 && (
                    <span className="px-1 text-[8px] font-bold bg-black/50 text-amber-300 rounded ml-0.5 pointer-events-none">
                      {note.probability}%
                    </span>
                  )}
                  <span className="truncate pl-1">{NOTE_NAMES[effectivePitch % 12]}</span>
                  <span className="text-[8px] opacity-70 pr-1">{note.velocity}</span>

                  {/* Right Edge Resize Handle */}
                  <div
                    className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize hover:bg-white/40 flex items-center justify-center rounded-r"
                    title="Drag to resize note length"
                  >
                    <div className="w-0.5 h-2 bg-black/40 group-hover:bg-black/70 rounded" />
                  </div>
                </div>
              );
            })}

            {/* Marquee Selection Rectangle Box */}
            {dragState.mode === 'select-box' && (
              <div
                className="absolute border border-cyan-400 bg-cyan-500/20 pointer-events-none z-40 rounded"
                style={{
                  left: Math.min(dragState.startX, dragState.currentX),
                  top: Math.min(dragState.startY, dragState.currentY),
                  width: Math.abs(dragState.currentX - dragState.startX),
                  height: Math.abs(dragState.currentY - dragState.startY)
                }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Dedicated Bottom Expression & Modulation Drawer (Properly positioned below pitch roll, never overlapping) */}
      {showExpressionLane && (
        <div className="h-28 bg-[#06050c] border-t-2 border-cyan-900/60 flex flex-col flex-shrink-0 select-none shadow-inner z-20">
          {/* Expression Header Strip */}
          <div className="px-3 py-1 bg-[#0d0b1a] border-b border-cyan-950/80 flex items-center justify-between text-[10px] font-mono">
            <div className="flex items-center space-x-2">
              <span className="font-bold text-cyan-400">📊 EXPRESSION / MODULATION:</span>
              <select
                value={activeExpressionType}
                onChange={(e) => setActiveExpressionType(e.target.value as any)}
                className="bg-[#151226] border border-cyan-800/60 rounded px-2 py-0.5 text-[10px] font-mono text-cyan-300 outline-none cursor-pointer hover:border-cyan-500"
              >
                <option value="velocity">Velocity (1..127)</option>
                <option value="cc74-cutoff">CC74 (Reese Filter Cutoff)</option>
                <option value="cc11-subduck">CC11 (Sub Bass Ducking)</option>
                <option value="macro1">Matrix Macro 1 (Vowel Filter)</option>
                <option value="macro2">Matrix Macro 2 (Drive Saturation)</option>
              </select>
              <span className="text-gray-500 text-[9px] hidden sm:inline">Drag across lane to paint linear curves</span>
            </div>

            <button
              onClick={() => setShowExpressionLane(false)}
              className="px-1.5 py-0.5 text-gray-400 hover:text-white rounded hover:bg-gray-800"
              title="Close Expression Drawer"
            >
              ✕
            </button>
          </div>

          {/* Stalks & Ramp Canvas Area */}
          <div className="flex-1 flex overflow-hidden relative">
            {/* Left Offset Alignment spacer matching the 64px (w-16) Piano Keys */}
            <div className="w-16 bg-[#0a0815] border-r border-cyan-900/30 flex-shrink-0 flex items-center justify-center text-[9px] font-mono text-gray-500 select-none">
              <span>{activeExpressionType === 'velocity' ? 'VEL' : 'MOD'}</span>
            </div>

            {/* Scrollable Modulation Stalks Area (Horizontal sync with grid) */}
            <div
              ref={velocityLaneRef}
              onMouseDown={handleVelocityLaneMouseDown}
              className="flex-1 overflow-x-auto overflow-y-hidden custom-scrollbar relative cursor-crosshair bg-[#05040a]"
            >
              {/* Ramp guide line when dragging */}
              {dragState.mode === 'velocity-ramp' && (
                <div className="absolute inset-0 pointer-events-none z-30">
                  <svg className="w-full h-full">
                    <line
                      x1={dragState.startX}
                      y1={dragState.startY}
                      x2={dragState.currentX}
                      y2={dragState.currentY}
                      stroke="#ec4899"
                      strokeWidth="2"
                      strokeDasharray="4 2"
                    />
                  </svg>
                </div>
              )}

              {/* Background Beat Guidelines (CSS repeating gradient) */}
              <div
                className="relative h-full"
                style={{
                  width: totalBeats * pixelsPerBeat,
                  backgroundImage: `repeating-linear-gradient(to right, rgba(6,182,212,0.2) 0px, rgba(6,182,212,0.2) 1px, transparent 1px, transparent ${pixelsPerBeat * 4}px), repeating-linear-gradient(to right, rgba(255,255,255,0.02) 0px, rgba(255,255,255,0.02) 1px, transparent 1px, transparent ${pixelsPerBeat}px)`,
                }}
              >

                {/* Playhead Marker (isolated GPU layer) */}
                <PlayheadCursor
                  pixelsPerBeat={pixelsPerBeat}
                  currentTimeOverride={currentTime}
                  className="absolute top-0 bottom-0 w-0.5 bg-yellow-400 pointer-events-none z-30"
                />

                {/* Velocity / Modulation Stalks */}
                {notes.map(note => {
                  const left = note.start * pixelsPerBeat;
                  const velHeight = (note.velocity / 127) * 58;
                  const isSelected = selectedNoteIds.has(note.id);
                  return (
                    <div
                      key={`vel_${note.id}`}
                      className="absolute bottom-1 flex flex-col items-center cursor-pointer group z-20"
                      style={{ left: left + 2 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.parentElement?.getBoundingClientRect();
                        if (rect) {
                          const newVel = Math.max(1, Math.min(127, Math.round(((rect.bottom - e.clientY) / 58) * 127)));
                          const updated = notes.map(n => n.id === note.id ? { ...n, velocity: newVel } : n);
                          onTrackUpdate(selectedTrackIndex, { notes: updated });
                        }
                      }}
                    >
                      <div
                        className={`w-1.5 rounded-t transition-all ${
                          isSelected ? 'bg-yellow-300 ring-1 ring-yellow-400 shadow-md shadow-yellow-400/50' : 'bg-cyan-400 group-hover:bg-white'
                        }`}
                        style={{ height: Math.max(4, velHeight) }}
                      />
                      <div className="w-2.5 h-1 bg-cyan-600 rounded-b mt-0.5" />
                      <span className="text-[7px] font-mono text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity absolute -top-3">
                        {note.velocity}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Popover Chord Editor */}
      {editingChordId && activeContainer && (
        <ChordEditorPopover
          container={activeContainer}
          onUpdate={(containerId, updates) => {
            if (onUpdateHarmonicContainers) {
              const updated = harmonicContainers.map(c => c.id === containerId ? { ...c, ...updates } : c);
              onUpdateHarmonicContainers(updated);
            }
          }}
          onClose={() => setEditingChordId(null)}
        />
      )}

      {/* Musical Asset Generator Studio Modal */}
      {showAssetGenerator && currentTrack && (
        <TrackGenerationModal
          track={currentTrack}
          trackIndex={selectedTrackIndex}
          currentTime={currentTime}
          harmonicContainers={harmonicContainers}
          isOpen={showAssetGenerator}
          onClose={() => setShowAssetGenerator(false)}
          onGenerate={(config: TrackGenConfig, generatedNotes: MidiNote[]) => {
            const channel = currentTrack.channel || selectedTrackIndex + 1;
            const stampedNotes: MidiNote[] = generatedNotes.map(n => ({
              ...n,
              track: selectedTrackIndex,
              channel
            }));

            let updatedNotes: MidiNote[];
            if (config.destination === 'replace-track') {
              updatedNotes = stampedNotes;
            } else if (config.destination === 'append-track') {
              const maxEnd = notes.length > 0 ? Math.max(...notes.map(n => n.start + n.duration)) : 0;
              updatedNotes = [
                ...notes,
                ...stampedNotes.map(n => ({
                  ...n,
                  id: `app_${n.id}`,
                  start: n.start + maxEnd
                }))
              ];
            } else {
              // Insert at playhead (generatePreviewNotes already applies startBeatOffset = currentTime)
              updatedNotes = [...notes, ...stampedNotes];
            }

            onTrackUpdate(selectedTrackIndex, { notes: updatedNotes });
            setSelectedNoteIds(new Set(stampedNotes.map(n => n.id)));

            try {
              const bridge = JuceBridge.getInstance();
              if (bridge.isNative()) {
                const payload = tracks.map((t, idx) => ({
                  channel: t.channel || idx + 1,
                  notes: (idx === selectedTrackIndex ? updatedNotes : t.notes || []).map(n => ({
                    pitch: n.note,
                    velocity: n.velocity ?? 100,
                    startStep: (n.start || 0) * 4,
                    lengthSteps: Math.max(1, (n.duration || 1) * 4)
                  }))
                }));
                void bridge.syncArrangeGridToNative(payload);
              }
            } catch (_) {}
          }}
        />
      )}
    </div>
  );
};
