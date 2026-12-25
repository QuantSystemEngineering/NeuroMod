import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MidiEngine, MidiTrack } from '../core/MidiEngine';
import { computeStandardMidiRange, MIDI_OCTAVE_MIN, MIDI_OCTAVE_MAX } from '../core/MidiPitchRange';
import {
  NOTE_NAMES,
  SCALE_LABELS,
  ScaleLockMidiFilter,
  ScaleLockMode,
  ScaleType,
  getPitchClassColor,
  globalScaleLockFilter,
  isBlackKey,
  midiNoteToName,
} from '../core/ScaleLockMidiFilter';
import {
  BUILTIN_LESSONS,
  MIDI_TO_QWERTY,
  QWERTY_TO_MIDI,
  TrainerLesson,
  TrainerNote,
  TrainerOrientation,
  TrainerPracticeMode,
  buildLessonFromTrack,
  getCurrentChordLabel,
  getPendingNotesAtBeat,
  trainerNotesToMidiNotes,
} from '../core/MidiTrainerEngine';
import { JuceBridge } from '../services/JuceBridge';
import { DnbSoundSynthesizer } from '../audio/DnbSoundSynthesizer';

interface MidiChordTrainerViewProps {
  tracks: MidiTrack[];
  activeTrackId?: string;
  bpm: number;
  midiEngine: MidiEngine;
  onCommitNotesToTrack?: (trackId: string, notes: ReturnType<typeof trainerNotesToMidiNotes>, mode: 'append' | 'replace') => void;
  onLog?: (msg: string) => void;
}

// UX-P7-004: Chord templates for interactive chord selection & consonant/dissonant pitch-class filtering
const CHORD_INTERVALS: Record<string, number[]> = {
  auto: [],
  maj: [0, 4, 7],
  min: [0, 3, 7],
  min7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  min9: [0, 3, 7, 10, 2],
  dom7: [0, 4, 7, 10],
  sus4: [0, 5, 7],
};

export const MidiChordTrainerView: React.FC<MidiChordTrainerViewProps> = ({
  tracks,
  activeTrackId,
  bpm,
  midiEngine,
  onCommitNotesToTrack,
  onLog,
}) => {
  const [orientation, setOrientation] = useState<TrainerOrientation>('vertical');
  const [practiceMode, setPracticeMode] = useState<TrainerPracticeMode>('wait');
  const [selectedLessonId, setSelectedLessonId] = useState<string>(BUILTIN_LESSONS[0].id);
  const [targetTrackId, setTargetTrackId] = useState<string>(activeTrackId || tracks[5]?.id || tracks[0]?.id || '');

  // Scale-lock state synced with globalScaleLockFilter
  const [rootKey, setRootKey] = useState<number>(0); // C
  const [scaleType, setScaleType] = useState<ScaleType>('major');
  const [lockMode, setLockMode] = useState<ScaleLockMode>('lock-drop');

  // UX-P7-004: Dynamic Octave Range + Chord Dissonant Notes ON/OFF toggle
  const [startOctave, setStartOctave] = useState<number>(4); // C4 default
  const [octavesShown, setOctavesShown] = useState<number>(2); // 1..4 octaves
  const [selectedChordQuality, setSelectedChordQuality] = useState<string>('auto');
  const [allowDissonantNotes, setAllowDissonantNotes] = useState<boolean>(true);

  const midiRange = useMemo(
    () => computeStandardMidiRange(startOctave, octavesShown),
    [startOctave, octavesShown]
  );
  const minMidi = midiRange.startMidi;
  const maxMidi = midiRange.endMidi;
  const allKeys = useMemo(
    () => Array.from({ length: maxMidi - minMidi + 1 }, (_, i) => minMidi + i),
    [minMidi, maxMidi]
  );
  const whiteKeys = useMemo(() => allKeys.filter((n) => !isBlackKey(n)), [allKeys]);
  const octaveRangeRef = useRef({ minMidi, maxMidi, allKeys });
  octaveRangeRef.current = { minMidi, maxMidi, allKeys };

  // Playback & practice telemetry
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [tempoSpeedPct, setTempoSpeedPct] = useState<number>(85);
  const [synthAudioEnabled, setSynthAudioEnabled] = useState<boolean>(true);
  const [isRecordingCompose, setIsRecordingCompose] = useState<boolean>(false);

  const [currentBeat, setCurrentBeat] = useState<number>(0);
  const [notesPlayedCount, setNotesPlayedCount] = useState<number>(0);
  const [streak, setStreak] = useState<number>(0);
  const [blockedCount, setBlockedCount] = useState<number>(0);
  const [activePressedKeys, setActivePressedKeys] = useState<Set<number>>(new Set());
  const [misfireRipples, setMisfireRipples] = useState<Record<number, number>>({});
  const [recordedNotes, setRecordedNotes] = useState<TrainerNote[]>([]);
  const [midiDeviceStatus, setMidiDeviceStatus] = useState<string>('QWERTY + Mouse');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const currentBeatRef = useRef<number>(0);
  const playedIdsRef = useRef<Set<string>>(new Set());
  const autoPlayedIdsRef = useRef<Set<string>>(new Set());
  const activePressedRef = useRef<Set<number>>(new Set());
  const recordStartTimeRef = useRef<number>(0);
  const scaleFilterRef = useRef<ScaleLockMidiFilter>(globalScaleLockFilter);

  // Build available lessons (built-in + live NeuroMod project tracks with notes)
  const allLessons: TrainerLesson[] = useMemo(() => {
    const trackLessons = tracks
      .filter((t) => t.notes.length > 0 && t.channel !== 10 && t.channel !== 11 && t.channel !== 12)
      .map((t) => buildLessonFromTrack(t, bpm, rootKey, scaleType));
    return [...BUILTIN_LESSONS, ...trackLessons];
  }, [tracks, bpm, rootKey, scaleType]);

  const activeLesson: TrainerLesson = useMemo(() => {
    return allLessons.find((l) => l.id === selectedLessonId) || BUILTIN_LESSONS[0];
  }, [allLessons, selectedLessonId]);

  // Keep targetTrackId synced when tracks update
  useEffect(() => {
    if (activeTrackId) {
      setTargetTrackId(activeTrackId);
    } else if (!targetTrackId && tracks.length > 0) {
      setTargetTrackId(tracks[5]?.id || tracks[0].id);
    }
  }, [activeTrackId, targetTrackId, tracks]);

  // Sync ScaleLockMidiFilter context whenever Root / Scale / Mode changes
  useEffect(() => {
    scaleFilterRef.current.setContext({ root: rootKey, scaleType, mode: lockMode });
  }, [rootKey, scaleType, lockMode]);

  // Sync root/scale automatically when choosing a built-in lesson
  const handleSelectLesson = useCallback((lessonId: string) => {
    setSelectedLessonId(lessonId);
    const found = BUILTIN_LESSONS.find((l) => l.id === lessonId);
    if (found) {
      setRootKey(found.root);
      setScaleType(found.scaleType);
    }
    currentBeatRef.current = 0;
    playedIdsRef.current.clear();
    autoPlayedIdsRef.current.clear();
    setCurrentBeat(0);
    setNotesPlayedCount(0);
    setStreak(0);
    setIsPlaying(false);
  }, []);

  const triggerMisfireAnimation = useCallback((midiNote: number) => {
    setBlockedCount((c) => c + 1);
    setMisfireRipples((prev) => ({ ...prev, [midiNote]: Date.now() }));
    window.setTimeout(() => {
      setMisfireRipples((prev) => {
        const next = { ...prev };
        delete next[midiNote];
        return next;
      });
    }, 360);
  }, []);

  useEffect(() => {
    scaleFilterRef.current.setMisfireHandler(triggerMisfireAnimation);
    return () => scaleFilterRef.current.setMisfireHandler(undefined);
  }, [triggerMisfireAnimation]);

  // Trigger audio output (native C++ JUCE synth or WebAudio fallback)
  const playSynthVoice = useCallback(
    (midiNote: number, velocity: number) => {
      if (!synthAudioEnabled) return;
      const targetTrack = tracks.find((t) => t.id === targetTrackId);
      const ch = targetTrack?.channel ?? 3;
      const velNorm = Math.max(0.1, Math.min(1.0, velocity / 127));
      const bridge = JuceBridge.getInstance();
      if (bridge.isNative()) {
        void bridge.triggerNativeNote(ch, midiNote, velNorm);
        window.setTimeout(() => {
          void bridge.triggerNativeNoteOff(ch, midiNote);
        }, 260);
      } else {
        const synth = DnbSoundSynthesizer.getInstance();
        synth.triggerAttack(midiNoteToName(midiNote), velNorm);
        window.setTimeout(() => {
          synth.triggerRelease();
        }, 260);
      }
    },
    [synthAudioEnabled, tracks, targetTrackId]
  );

  // Active target notes currently crossing the hit-line
  const hitLineNotes = useMemo(() => {
    const set = new Set<number>();
    for (const n of activeLesson.notes) {
      if (currentBeat >= n.startBeat - 0.12 && currentBeat <= n.startBeat + n.durationBeats) {
        set.add(n.midi);
      }
    }
    return set;
  }, [activeLesson.notes, currentBeat]);

  // UX-P7-004: Active chord pitch classes (from explicit selected chord or live hit-line chord)
  const activeChordPitchClasses = useMemo(() => {
    const pcs = new Set<number>();
    if (selectedChordQuality !== 'auto' && CHORD_INTERVALS[selectedChordQuality]) {
      for (const iv of CHORD_INTERVALS[selectedChordQuality]) {
        pcs.add((rootKey + iv) % 12);
      }
      return pcs;
    }
    hitLineNotes.forEach((m) => pcs.add(((m % 12) + 12) % 12));
    return pcs;
  }, [selectedChordQuality, rootKey, hitLineNotes]);

  const isNoteDissonantToChord = useCallback(
    (midi: number): boolean => {
      if (activeChordPitchClasses.size === 0) return false;
      return !activeChordPitchClasses.has(((midi % 12) + 12) % 12);
    },
    [activeChordPitchClasses]
  );

  // Unified real-time MIDI input handler (Mouse, QWERTY, and Hardware WebMIDI)
  const handleMidiNoteOn = useCallback(
    (rawMidiNote: number, velocity: number = 104) => {
      // UX-P7-004: Block dissonant notes outside active chord when Dissonant Notes is OFF
      if (!allowDissonantNotes && isNoteDissonantToChord(rawMidiNote)) {
        triggerMisfireAnimation(rawMidiNote);
        return;
      }

      const result = scaleFilterRef.current.processNoteOn(rawMidiNote, velocity, playSynthVoice);
      if (!result.allowed || result.outputNote === null) {
        // Strictly silenced dissonant note; ripple already triggered by misfireHandler
        return;
      }

      const resolvedNote = result.outputNote;
      activePressedRef.current.add(resolvedNote);
      setActivePressedKeys(new Set(activePressedRef.current));

      // Record note into live composition buffer if composing/recording
      if (isRecordingCompose) {
        const elapsedSec = Math.max(0, (performance.now() - recordStartTimeRef.current) / 1000);
        const effBpm = (activeLesson.bpm || bpm) * (tempoSpeedPct / 100);
        const beatPos = practiceMode === 'free-compose'
          ? Math.round((elapsedSec * (effBpm / 60)) * 4) / 4
          : Math.round(currentBeatRef.current * 4) / 4;
        setRecordedNotes((prev) => [
          ...prev,
          {
            id: `rec_${Date.now()}_${prev.length}`,
            midi: resolvedNote,
            startBeat: beatPos,
            durationBeats: 0.75,
            velocity,
          },
        ]);
      }

      // Check Wait-for-Note hit match
      if (practiceMode === 'wait') {
        const pending = getPendingNotesAtBeat(activeLesson.notes, currentBeatRef.current, playedIdsRef.current);
        const match = pending.find((n) => n.midi === resolvedNote);
        if (match) {
          playedIdsRef.current.add(match.id);
          setNotesPlayedCount((c) => c + 1);
          setStreak((s) => s + 1);
        }
      }
    },
    [playSynthVoice, isRecordingCompose, activeLesson, bpm, tempoSpeedPct, practiceMode, allowDissonantNotes, isNoteDissonantToChord, triggerMisfireAnimation]
  );

  const handleMidiNoteOff = useCallback((rawMidiNote: number) => {
    const resolved = scaleFilterRef.current.getContext().mode === 'snap-nearest'
      ? scaleFilterRef.current.snapToNearestScaleNote(rawMidiNote)
      : rawMidiNote;
    activePressedRef.current.delete(resolved);
    activePressedRef.current.delete(rawMidiNote);
    setActivePressedKeys(new Set(activePressedRef.current));
  }, []);

  // QWERTY Keyboard Listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const baseMidi = QWERTY_TO_MIDI[e.key.toLowerCase()];
      if (baseMidi !== undefined) {
        const shiftedMidi = Math.max(0, Math.min(127, baseMidi + (startOctave - 4) * 12));
        e.preventDefault();
        handleMidiNoteOn(shiftedMidi, 108);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const baseMidi = QWERTY_TO_MIDI[e.key.toLowerCase()];
      if (baseMidi !== undefined) {
        const shiftedMidi = Math.max(0, Math.min(127, baseMidi + (startOctave - 4) * 12));
        handleMidiNoteOff(shiftedMidi);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleMidiNoteOn, handleMidiNoteOff]);

  // Hardware WebMIDI Input Listener (routed through ScaleLockMidiFilter before audio)
  useEffect(() => {
    const nav = navigator as Navigator & { requestMIDIAccess?: () => Promise<any> };
    if (typeof nav.requestMIDIAccess !== 'function') return;
    let midiAccess: any = null;
    let cancelled = false;

    nav.requestMIDIAccess()
      .then((access: any) => {
        if (cancelled) return;
        midiAccess = access;
        const inputs = Array.from(access.inputs.values());
        if (inputs.length > 0) {
          setMidiDeviceStatus(`MIDI Connected (${inputs.length})`);
        }
        inputs.forEach((input: any) => {
          input.onmidimessage = (msg: { data: Uint8Array }) => {
            const [status, note, velocity] = msg.data;
            const cmd = status & 0xf0;
            if (cmd === 0x90 && velocity > 0) {
              handleMidiNoteOn(note, velocity);
            } else if (cmd === 0x80 || (cmd === 0x90 && velocity === 0)) {
              handleMidiNoteOff(note);
            }
          };
        });
      })
      .catch(() => {
        /* WebMIDI unavailable or permission denied */
      });

    return () => {
      cancelled = true;
      if (midiAccess) {
        Array.from(midiAccess.inputs.values()).forEach((input: any) => {
          input.onmidimessage = null;
        });
      }
    };
  }, [handleMidiNoteOn, handleMidiNoteOff]);

  // 60 FPS Animation & Practice Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const drawFrame = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      const totalBeats = activeLesson.totalBars * 4;
      const effBpm = (activeLesson.bpm || bpm) * (tempoSpeedPct / 100);
      const beatsPerSec = effBpm / 60;

      if (isPlaying && practiceMode !== 'free-compose') {
        if (practiceMode === 'wait') {
          const pending = getPendingNotesAtBeat(activeLesson.notes, currentBeatRef.current, playedIdsRef.current);
          if (pending.length === 0) {
            currentBeatRef.current += dtSec * beatsPerSec;
          }
        } else {
          // Auto Demo mode
          currentBeatRef.current += dtSec * beatsPerSec;
          for (const n of activeLesson.notes) {
            if (!autoPlayedIdsRef.current.has(n.id) && currentBeatRef.current >= n.startBeat) {
              autoPlayedIdsRef.current.add(n.id);
              const res = scaleFilterRef.current.processNoteOn(n.midi, n.velocity, playSynthVoice);
              if (res.allowed) {
                setNotesPlayedCount((c) => c + 1);
                setStreak((s) => s + 1);
              }
            }
          }
        }

        if (currentBeatRef.current >= totalBeats) {
          currentBeatRef.current = 0;
          playedIdsRef.current.clear();
          autoPlayedIdsRef.current.clear();
        }
        setCurrentBeat(currentBeatRef.current);
      }

      // Render Canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.fillStyle = '#070b14';
          ctx.fillRect(0, 0, w, h);

          const beatsVisible = 6;
          const beatNow = currentBeatRef.current;
          const hitLinePos = orientation === 'horizontal' ? 110 : h - 22;
          const filter = scaleFilterRef.current;
          const ctxScale = filter.getContext();
          const { minMidi: cMinMidi, maxMidi: cMaxMidi, allKeys: cAllKeys } = octaveRangeRef.current;

          if (orientation === 'horizontal') {
            const laneH = h / cAllKeys.length;
            // Background lane rows (shadow out-of-scale rows)
            for (let i = 0; i < cAllKeys.length; i++) {
              const midi = cMaxMidi - i;
              const y = i * laneH;
              const inScale = ctxScale.mode === 'off' || filter.isNoteInScale(midi);
              ctx.fillStyle = inScale
                ? (isBlackKey(midi) ? 'rgba(15, 23, 42, 0.7)' : 'rgba(30, 41, 59, 0.35)')
                : 'rgba(2, 6, 23, 0.85)';
              ctx.fillRect(0, y, w, laneH - 1);
            }

            // Bar lines
            const pxPerBeat = (w - hitLinePos) / beatsVisible;
            for (let b = 0; b <= activeLesson.totalBars * 4; b += 4) {
              const x = hitLinePos + (b - beatNow) * pxPerBeat;
              if (x >= hitLinePos - 20 && x <= w + 20) {
                ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(x, 0);
                ctx.lineTo(x, h);
                ctx.stroke();
                ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
                ctx.font = 'bold 11px monospace';
                ctx.fillText(`Bar ${Math.floor(b / 4) + 1}`, x + 6, 14);
              }
            }

            // Notes streaming right -> left
            for (const n of activeLesson.notes) {
              if (n.midi < cMinMidi || n.midi > cMaxMidi) continue;
              const x = hitLinePos + (n.startBeat - beatNow) * pxPerBeat;
              const nw = Math.max(20, n.durationBeats * pxPerBeat - 4);
              if (x + nw < 0 || x > w) continue;

              const rowIdx = cMaxMidi - n.midi;
              const y = rowIdx * laneH + 1;
              const inScale = ctxScale.mode === 'off' || filter.isNoteInScale(n.midi);
              const isHit = beatNow >= n.startBeat - 0.1 && beatNow <= n.startBeat + n.durationBeats;

              ctx.save();
              ctx.globalAlpha = inScale ? (playedIdsRef.current.has(n.id) ? 0.45 : 0.95) : 0.25;
              ctx.fillStyle = inScale ? getPitchClassColor(n.midi) : '#475569';
              ctx.beginPath();
              ctx.roundRect(x, y, nw, Math.max(8, laneH - 2), 4);
              ctx.fill();
              if (isHit && inScale) {
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.stroke();
              }
              ctx.fillStyle = '#050811';
              ctx.font = 'bold 10px monospace';
              ctx.fillText(midiNoteToName(n.midi), x + 5, y + Math.min(laneH - 3, 12));

              if (n.chordLabel) {
                ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
                ctx.beginPath();
                ctx.roundRect(x, Math.max(18, y - 20), 68, 17, 6);
                ctx.fill();
                ctx.fillStyle = '#38bdf8';
                ctx.font = 'bold 10px sans-serif';
                ctx.fillText(n.chordLabel, x + 6, Math.max(30, y - 8));
              }
              ctx.restore();
            }

            // Glowing vertical hit-line
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 3;
            ctx.shadowColor = '#38bdf8';
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.moveTo(hitLinePos, 0);
            ctx.lineTo(hitLinePos, h);
            ctx.stroke();
            ctx.shadowBlur = 0;
          } else {
            // Vertical falling-notes layout (top -> bottom onto configurable octave keyboard)
            const pxPerBeat = hitLinePos / beatsVisible;
            const keyColW = w / cAllKeys.length;

            // Vertical columns (shadow out-of-scale columns)
            for (let i = 0; i < cAllKeys.length; i++) {
              const midi = cMinMidi + i;
              const x = i * keyColW;
              const inScale = ctxScale.mode === 'off' || filter.isNoteInScale(midi);
              ctx.fillStyle = inScale
                ? (isBlackKey(midi) ? 'rgba(15, 23, 42, 0.7)' : 'rgba(30, 41, 59, 0.28)')
                : 'rgba(2, 6, 23, 0.88)';
              ctx.fillRect(x, 0, keyColW - 1, h);
            }

            // Horizontal Bar lines
            for (let b = 0; b <= activeLesson.totalBars * 4; b += 4) {
              const y = hitLinePos - (b - beatNow) * pxPerBeat;
              if (y >= -10 && y <= hitLinePos + 10) {
                ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(0, y);
                ctx.lineTo(w, y);
                ctx.stroke();
                ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
                ctx.font = 'bold 11px monospace';
                ctx.fillText(`Bar ${Math.floor(b / 4) + 1}`, 8, y - 4);
              }
            }

            // Falling note bars
            for (const n of activeLesson.notes) {
              if (n.midi < cMinMidi || n.midi > cMaxMidi) continue;
              const colIdx = n.midi - cMinMidi;
              const x = colIdx * keyColW + 2;
              const nh = Math.max(18, n.durationBeats * pxPerBeat - 4);
              const yBottom = hitLinePos - (n.startBeat - beatNow) * pxPerBeat;
              const yTop = yBottom - nh;
              if (yBottom < 0 || yTop > h) continue;

              const inScale = ctxScale.mode === 'off' || filter.isNoteInScale(n.midi);
              const isHit = beatNow >= n.startBeat - 0.1 && beatNow <= n.startBeat + n.durationBeats;

              ctx.save();
              ctx.globalAlpha = inScale ? (playedIdsRef.current.has(n.id) ? 0.45 : 0.95) : 0.25;
              ctx.fillStyle = inScale ? getPitchClassColor(n.midi) : '#475569';
              ctx.beginPath();
              ctx.roundRect(x, yTop, Math.max(14, keyColW - 4), nh, 5);
              ctx.fill();
              if (isHit && inScale) {
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.stroke();
              }
              ctx.fillStyle = '#050811';
              ctx.font = 'bold 10px monospace';
              ctx.fillText(midiNoteToName(n.midi), x + 3, yBottom - 5);

              if (n.chordLabel) {
                ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
                ctx.beginPath();
                ctx.roundRect(x, Math.max(6, yTop - 20), 68, 17, 6);
                ctx.fill();
                ctx.fillStyle = '#38bdf8';
                ctx.font = 'bold 10px sans-serif';
                ctx.fillText(n.chordLabel, x + 6, Math.max(18, yTop - 8));
              }
              ctx.restore();
            }

            // Glowing horizontal hit-line
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 3;
            ctx.shadowColor = '#38bdf8';
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.moveTo(0, hitLinePos);
            ctx.lineTo(w, hitLinePos);
            ctx.stroke();
            ctx.shadowBlur = 0;
          }
        }
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [activeLesson, bpm, isPlaying, orientation, practiceMode, tempoSpeedPct, playSynthVoice]);

  const handleRestart = () => {
    currentBeatRef.current = 0;
    playedIdsRef.current.clear();
    autoPlayedIdsRef.current.clear();
    setCurrentBeat(0);
    setNotesPlayedCount(0);
    setStreak(0);
    setBlockedCount(0);
  };

  const handleToggleRecordCompose = () => {
    if (!isRecordingCompose) {
      recordStartTimeRef.current = performance.now();
      setRecordedNotes([]);
      setIsRecordingCompose(true);
      onLog?.('🔴 Scale-Locked Live Compose Recording started (dissonant keys locked)');
    } else {
      setIsRecordingCompose(false);
      onLog?.(`⏹️ Captured ${recordedNotes.length} scale-locked notes — click "Commit to Track" to add to Arranger`);
    }
  };

  const handleCommitToTrack = (source: 'recorded' | 'lesson', mode: 'append' | 'replace') => {
    const target = tracks.find((t) => t.id === targetTrackId) || tracks[0];
    if (!target) return;
    const srcNotes = source === 'recorded' ? recordedNotes : activeLesson.notes;
    if (srcNotes.length === 0) return;

    const trackIdx = Math.max(0, tracks.findIndex((t) => t.id === target.id));
    const converted = trainerNotesToMidiNotes(srcNotes, trackIdx, target.channel);

    if (onCommitNotesToTrack) {
      onCommitNotesToTrack(target.id, converted, mode);
    } else {
      const merged = mode === 'replace' ? converted : [...target.notes, ...converted];
      midiEngine.setTrackNotes(target.id, merged);
    }
    onLog?.(`🎹 Committed ${converted.length} notes to "${target.name}" (${mode})`);
  };

  const currentChord = useMemo(() => getCurrentChordLabel(activeLesson.notes, currentBeat), [activeLesson.notes, currentBeat]);

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 rounded-xl border border-cyan-500/20 overflow-hidden select-none">
      {/* Top HUD & Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-900/90 border-b border-slate-800">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-sm font-black tracking-wider text-cyan-400 uppercase">
            🎮 NeuroMod Chord Trainer &amp; Scale-Lock Composer
          </span>

          {/* Orientation Toggle */}
          <div className="flex rounded-lg bg-slate-950 p-0.5 border border-slate-700 text-xs">
            <button
              onClick={() => setOrientation('horizontal')}
              className={`px-2.5 py-1 rounded font-semibold transition ${
                orientation === 'horizontal' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Horizontal
            </button>
            <button
              onClick={() => setOrientation('vertical')}
              className={`px-2.5 py-1 rounded font-semibold transition ${
                orientation === 'vertical' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Vertical
            </button>
          </div>

          {/* Practice / Compose Mode */}
          <div className="flex rounded-lg bg-slate-950 p-0.5 border border-slate-700 text-xs">
            {([
              { id: 'wait', label: 'Wait for Note' },
              { id: 'auto-demo', label: 'Auto Demo' },
              { id: 'free-compose', label: 'Free Compose' },
            ] as const).map((m) => (
              <button
                key={m.id}
                onClick={() => setPracticeMode(m.id)}
                className={`px-2.5 py-1 rounded font-semibold transition ${
                  practiceMode === m.id ? 'bg-purple-500 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Live Telemetry HUD */}
        <div className="flex items-center gap-4 text-xs font-mono">
          <div className="bg-slate-950 px-3 py-1.5 rounded border border-cyan-500/30">
            <span className="text-slate-400 mr-1.5">CHORD:</span>
            <span className="text-cyan-300 font-bold">{currentChord}</span>
          </div>
          <div className="bg-slate-950 px-3 py-1.5 rounded border border-slate-700">
            <span className="text-slate-400 mr-1.5">NOTES:</span>
            <span className="text-emerald-400 font-bold">
              {notesPlayedCount}/{activeLesson.notes.length}
            </span>
          </div>
          <div className="bg-slate-950 px-3 py-1.5 rounded border border-slate-700">
            <span className="text-slate-400 mr-1.5">STREAK:</span>
            <span className="text-amber-400 font-bold">{streak}</span>
          </div>
          <div className="bg-slate-950 px-3 py-1.5 rounded border border-rose-500/30" title="Dissonant out-of-key presses blocked silently">
            <span className="text-slate-400 mr-1.5">LOCKED:</span>
            <span className="text-rose-400 font-bold">{blockedCount}</span>
          </div>
          <span className="text-[11px] text-slate-400">{midiDeviceStatus}</span>
        </div>
      </div>

      {/* Second Row: Scale Lock, Lesson, Speed, and Production Commit Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-slate-900/60 border-b border-slate-800 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Lesson / Track Source */}
          <label className="flex items-center gap-1.5">
            <span className="text-slate-400 font-semibold">Lesson / Track:</span>
            <select
              value={selectedLessonId}
              onChange={(e) => handleSelectLesson(e.target.value)}
              className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
            >
              {allLessons.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>

          {/* Root Key */}
          <label className="flex items-center gap-1">
            <span className="text-slate-400 font-semibold">Key:</span>
            <select
              value={rootKey}
              onChange={(e) => setRootKey(Number(e.target.value))}
              className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-cyan-300 font-bold"
            >
              {NOTE_NAMES.map((name, idx) => (
                <option key={name} value={idx}>
                  {name}
                </option>
              ))}
            </select>
          </label>

          {/* Scale Type */}
          <select
            value={scaleType}
            onChange={(e) => setScaleType(e.target.value as ScaleType)}
            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-purple-300 font-semibold"
          >
            {(Object.keys(SCALE_LABELS) as ScaleType[]).map((st) => (
              <option key={st} value={st}>
                {SCALE_LABELS[st]}
              </option>
            ))}
          </select>

          {/* Diatonic Lock Mode */}
          <select
            value={lockMode}
            onChange={(e) => setLockMode(e.target.value as ScaleLockMode)}
            className={`border rounded px-2 py-1 font-bold ${
              lockMode === 'lock-drop'
                ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300'
                : lockMode === 'snap-nearest'
                  ? 'bg-amber-950/70 border-amber-500/50 text-amber-300'
                  : 'bg-slate-950 border-slate-700 text-slate-400'
            }`}
            title="Lock & Shadow silences dissonant keys completely; Snap auto-corrects to closest in-key note"
          >
            <option value="lock-drop">🔒 Lock &amp; Shadow (No Wrong Notes)</option>
            <option value="snap-nearest">🧲 Snap to Nearest Scale Note</option>
            <option value="off">🔓 Chromatic (Unlocked)</option>
          </select>

          {/* UX-P7-004: Octave Range Selector & Chord Dissonant Notes ON/OFF Toggle */}
          <div className="flex items-center gap-1 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] font-mono">
            <span className="text-slate-400">Oct:</span>
            <button
              type="button"
              onClick={() => setStartOctave((o) => Math.max(MIDI_OCTAVE_MIN, o - 1))}
              className="px-1 text-cyan-300 hover:bg-cyan-900/40 rounded font-bold"
              title="Lower starting octave (down to C-1 = MIDI 0)"
            >
              −
            </button>
            <span className="text-cyan-200 font-bold" title={`MIDI ${minMidi}–${maxMidi}`}>
              {midiRange.label}
            </span>
            <button
              type="button"
              onClick={() => setStartOctave((o) => Math.min(Math.max(MIDI_OCTAVE_MIN, MIDI_OCTAVE_MAX - octavesShown + 1), o + 1))}
              className="px-1 text-cyan-300 hover:bg-cyan-900/40 rounded font-bold"
              title="Raise starting octave (up to G9 = MIDI 127)"
            >
              +
            </button>
            <select
              value={octavesShown}
              onChange={(e) => {
                const span = Number(e.target.value);
                setOctavesShown(span);
                setStartOctave((o) => Math.min(o, Math.max(1, 8 - span)));
              }}
              className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[10px] text-cyan-200"
              title="Number of octaves shown on keyboard"
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>{n} Oct</option>
              ))}
            </select>
          </div>

          <select
            value={selectedChordQuality}
            onChange={(e) => setSelectedChordQuality(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-amber-300 font-semibold"
            title="Select a chord to filter/highlight chord tones vs dissonant notes"
          >
            <option value="auto">Chord: Auto (Lesson)</option>
            <option value="maj">Chord: {NOTE_NAMES[rootKey]} Major</option>
            <option value="min">Chord: {NOTE_NAMES[rootKey]} Minor</option>
            <option value="min7">Chord: {NOTE_NAMES[rootKey]}m7</option>
            <option value="maj7">Chord: {NOTE_NAMES[rootKey]}maj7</option>
            <option value="min9">Chord: {NOTE_NAMES[rootKey]}m9</option>
            <option value="dom7">Chord: {NOTE_NAMES[rootKey]}7</option>
            <option value="sus4">Chord: {NOTE_NAMES[rootKey]}sus4</option>
          </select>

          <button
            type="button"
            onClick={() => setAllowDissonantNotes((v) => !v)}
            className={`px-2 py-1 rounded border text-xs font-mono font-bold transition ${
              allowDissonantNotes
                ? 'bg-amber-950/60 border-amber-500/50 text-amber-200'
                : 'bg-emerald-950/70 border-emerald-500/60 text-emerald-200'
            }`}
            title="Turn ON/OFF dissonant notes outside the currently selected chord"
          >
            {allowDissonantNotes ? '⚡ Dissonant Notes: ON' : '🛡️ Dissonant Notes: OFF'}
          </button>

          {/* Tempo Speed */}
          <label className="flex items-center gap-1.5 ml-1">
            <span className="text-slate-400">Speed: {tempoSpeedPct}%</span>
            <input
              type="range"
              min={25}
              max={150}
              step={5}
              value={tempoSpeedPct}
              onChange={(e) => setTempoSpeedPct(Number(e.target.value))}
              className="w-20 accent-cyan-400"
            />
          </label>

          {/* Synth Audio Toggle */}
          <label className="flex items-center gap-1.5 cursor-pointer ml-1">
            <input
              type="checkbox"
              checked={synthAudioEnabled}
              onChange={(e) => setSynthAudioEnabled(e.target.checked)}
              className="accent-cyan-400"
            />
            <span className="text-slate-300">Synth Audio</span>
          </label>
        </div>

        {/* Production / Composing Commit Cluster */}
        <div className="flex items-center gap-2">
          <select
            value={targetTrackId}
            onChange={(e) => setTargetTrackId(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200"
            title="Target Arranger/Piano Roll track for committing notes"
          >
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                Target: {t.name}
              </option>
            ))}
          </select>

          <button
            onClick={handleToggleRecordCompose}
            className={`px-2.5 py-1 rounded font-bold transition ${
              isRecordingCompose
                ? 'bg-rose-600 text-white animate-pulse'
                : 'bg-slate-800 hover:bg-rose-900/60 text-rose-300 border border-rose-500/40'
            }`}
            title="Record your scale-locked performance to commit into the Arranger track"
          >
            {isRecordingCompose ? `⏹ Stop Rec (${recordedNotes.length})` : '● Rec Phrase'}
          </button>

          {recordedNotes.length > 0 && (
            <button
              onClick={() => handleCommitToTrack('recorded', 'append')}
              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
              title="Append recorded scale-locked notes to target track"
            >
              ➕ Commit Rec ({recordedNotes.length})
            </button>
          )}

          <button
            onClick={() => handleCommitToTrack('lesson', 'replace')}
            className="px-2.5 py-1 rounded bg-cyan-600/80 hover:bg-cyan-500 text-white font-bold"
            title="Send current lesson chords & melody directly to target track for MIDI editing"
          >
            📥 Send Lesson to Track
          </button>

          <button
            onClick={() => setIsPlaying((p) => !p)}
            className="px-3 py-1 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black"
          >
            {isPlaying ? '⏸ Pause' : '▶ Play'}
          </button>

          <button
            onClick={handleRestart}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
          >
            ↺ Restart
          </button>
        </div>
      </div>

      {/* Main Canvas Roll */}
      <div className="relative flex-1 min-h-[240px] bg-slate-950">
        <canvas ref={canvasRef} width={1160} height={320} className="w-full h-full block" />
      </div>

      {/* Interactive Color-Coded Piano Keyboard (Configurable Octaves) with Shadowed Locked & Dissonant Keys */}
      <div className="relative h-36 bg-slate-950 border-t border-slate-800 px-3 py-2">
        <div className="relative flex h-full w-full">
          {whiteKeys.map((midi) => {
            const inScale = lockMode === 'off' || scaleFilterRef.current.isNoteInScale(midi);
            const chordDissonant = isNoteDissonantToChord(midi);
            const isAllowed = inScale && (allowDissonantNotes || !chordDissonant);
            const isPressed = activePressedKeys.has(midi);
            const isTarget = (hitLineNotes.has(midi) || (selectedChordQuality !== 'auto' && !chordDissonant)) && isAllowed;
            const isRippling = Boolean(misfireRipples[midi]);
            const pitchColor = getPitchClassColor(midi);

            return (
              <button
                key={midi}
                type="button"
                onMouseDown={() => handleMidiNoteOn(midi, 108)}
                onMouseUp={() => handleMidiNoteOff(midi)}
                onMouseLeave={() => handleMidiNoteOff(midi)}
                style={
                  isAllowed && (isPressed || isTarget)
                    ? { backgroundColor: pitchColor, color: '#050811' }
                    : undefined
                }
                className={`relative flex-1 h-full border border-slate-700 rounded-b-md flex flex-col items-center justify-end pb-1.5 transition-all duration-100 ${
                  !isAllowed
                    ? `bg-slate-900 text-slate-600 opacity-30 grayscale cursor-not-allowed ${
                        isRippling ? 'ring-2 ring-rose-500/80 opacity-50 scale-[0.98]' : ''
                      }`
                    : isPressed || isTarget
                      ? 'shadow-lg shadow-cyan-500/30 font-black'
                      : 'bg-slate-100 hover:bg-white text-slate-900'
                }`}
                title={
                  !inScale
                    ? `${midiNoteToName(midi)} (Locked — Out of Scale)`
                    : chordDissonant && !allowDissonantNotes
                      ? `${midiNoteToName(midi)} (Dissonant to Chord — OFF)`
                      : chordDissonant
                        ? `${midiNoteToName(midi)} (Dissonant Tension — ON)`
                        : `${midiNoteToName(midi)} (Chord/Scale Tone)`
                }
              >
                {/* Pitch-class color dot */}
                <span
                  className="w-2.5 h-2.5 rounded-full mb-1"
                  style={{ backgroundColor: isAllowed ? pitchColor : '#475569' }}
                />
                <span className="text-[10px] font-bold leading-none">{midiNoteToName(midi)}</span>
                {MIDI_TO_QWERTY[midi - (startOctave - 4) * 12] && (
                  <span className="text-[9px] font-mono opacity-60 mt-0.5">{MIDI_TO_QWERTY[midi - (startOctave - 4) * 12]}</span>
                )}
                {!isAllowed && isRippling && (
                  <span className="absolute inset-0 rounded-b-md border-2 border-rose-400 animate-ping pointer-events-none" />
                )}
              </button>
            );
          })}

          {/* Black Keys Overlay */}
          {allKeys.filter((n) => isBlackKey(n)).map((midi) => {
            const whiteBefore = whiteKeys.filter((w) => w < midi).length;
            const leftPct = (whiteBefore / whiteKeys.length) * 100;
            const widthPct = (0.64 / whiteKeys.length) * 100;

            const inScale = lockMode === 'off' || scaleFilterRef.current.isNoteInScale(midi);
            const chordDissonant = isNoteDissonantToChord(midi);
            const isAllowed = inScale && (allowDissonantNotes || !chordDissonant);
            const isPressed = activePressedKeys.has(midi);
            const isTarget = (hitLineNotes.has(midi) || (selectedChordQuality !== 'auto' && !chordDissonant)) && isAllowed;
            const isRippling = Boolean(misfireRipples[midi]);
            const pitchColor = getPitchClassColor(midi);

            return (
              <button
                key={midi}
                type="button"
                onMouseDown={(e) => {
                  e.stopPropagation();
                  handleMidiNoteOn(midi, 108);
                }}
                onMouseUp={(e) => {
                  e.stopPropagation();
                  handleMidiNoteOff(midi);
                }}
                onMouseLeave={() => handleMidiNoteOff(midi)}
                style={{
                  left: `${leftPct - widthPct / 2}%`,
                  width: `${widthPct}%`,
                  ...(isAllowed && (isPressed || isTarget)
                    ? { backgroundColor: pitchColor, color: '#050811' }
                    : {}),
                }}
                className={`absolute top-0 h-[60%] z-10 rounded-b-md border border-slate-950 flex flex-col items-center justify-end pb-1 transition-all duration-100 ${
                  !isAllowed
                    ? `bg-slate-950 text-slate-600 opacity-30 grayscale cursor-not-allowed ${
                        isRippling ? 'ring-2 ring-rose-500/80 opacity-50 scale-[0.97]' : ''
                      }`
                    : isPressed || isTarget
                      ? 'shadow-lg font-black'
                      : 'bg-slate-900 hover:bg-slate-800 text-slate-200'
                }`}
                title={
                  !inScale
                    ? `${midiNoteToName(midi)} (Locked — Out of Scale)`
                    : chordDissonant && !allowDissonantNotes
                      ? `${midiNoteToName(midi)} (Dissonant to Chord — OFF)`
                      : `${midiNoteToName(midi)} (In Scale)`
                }
              >
                <span
                  className="w-2 h-2 rounded-full mb-0.5"
                  style={{ backgroundColor: inScale ? pitchColor : '#334155' }}
                />
                {MIDI_TO_QWERTY[midi] && (
                  <span className="text-[8px] font-mono opacity-75">{MIDI_TO_QWERTY[midi]}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
