import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { DetachableModalFrame } from './windows/DetachableModalFrame';
import { MidiLearnable } from './controls/MidiLearnable';
import { MidiTrack, MidiNote } from '../core/MidiEngine';
import { HarmonicContainer, SymbolicHarmonicEngine, ScaleMode } from '../core/SymbolicHarmonicEngine';
import { DnbEngine, BREAK_DNA_PROFILES } from '../core/DnbEngine';
import {
  MusicalAssetGeneratorEngine,
  PatternArchetype,
  GrooveDNAName,
  ComplexityLevel
} from '../core/MusicalAssetGeneratorEngine';
import { mutateNotesDeterministically } from '../core/SeededPrng';
import { libraryVault, SubgenreTag } from '../core/LibraryVault';
import { neuroModHarmonyEngine } from '../core/NeuroModHarmonyEngine';
import { registerCustomFigure } from '../core/NeuroModHarmonyFigures';
import { dnbSampler } from '../audio/DnbSamplerEngine';
import { soundSynthesizer } from '../audio/DnbSoundSynthesizer';
import { JuceBridge } from '../services/JuceBridge';
import {
  Sparkles,
  X,
  Play,
  Square,
  Music,
  RefreshCw,
  Dices,
  Download,
  Save,
  Compass,
  Repeat
} from 'lucide-react';

export interface TrackGenConfig {
  trackIndex: number;
  bars: number;
  destination: 'new-clip' | 'replace-track' | 'append-track';
  genre: string;
  grooveDNA: GrooveDNAName;
  complexity: ComplexityLevel;
  energy: number; // 10 to 100
  humanizeVelocity: number; // 0 to 30
  followHarmony: boolean;
  octaveOffset: number;
  archetype?: PatternArchetype;
  rhythmSeed?: number;
  pitchSeed?: number;
  dnaCode?: string;
}

interface TrackGenerationModalProps {
  track: (Omit<MidiTrack, 'pan'> & { pan?: number }) | null;
  trackIndex: number;
  currentTime: number;
  harmonicContainers?: HarmonicContainer[];
  isOpen: boolean;
  onClose: () => void;
  onGenerate: (config: TrackGenConfig, notes: MidiNote[]) => void;
}

const NOTE_LABELS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const formatMidiPitch = (midi: number): string => {
  const name = NOTE_LABELS[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${name}${octave}`;
};

const PRESET_STYLES = [
  { label: '⚡ Neuro Roller', genre: 'neurofunk', dna: 'Amen' as GrooveDNAName, complexity: 'high' as ComplexityLevel, energy: 85, archetype: 'call-response' as PatternArchetype },
  { label: '🌊 Liquid Soul', genre: 'liquid-dnb', dna: 'Think' as GrooveDNAName, complexity: 'medium' as ComplexityLevel, energy: 65, archetype: 'arp-cascade' as PatternArchetype },
  { label: '🌪️ Jump-Up Stabs', genre: 'jump-up', dna: 'TightenUp' as GrooveDNAName, complexity: 'high' as ComplexityLevel, energy: 95, archetype: 'stabs' as PatternArchetype },
  { label: '🥁 Amen Chopper', genre: 'jungle', dna: 'Amen' as GrooveDNAName, complexity: 'insane' as ComplexityLevel, energy: 90, archetype: 'euclidean' as PatternArchetype },
  { label: '🎯 Minimal Tech', genre: 'techstep', dna: 'Straight' as GrooveDNAName, complexity: 'low' as ComplexityLevel, energy: 50, archetype: 'rolling' as PatternArchetype },
  { label: '✨ Motif Builder', genre: 'liquid-dnb', dna: 'TightenUp' as GrooveDNAName, complexity: 'medium' as ComplexityLevel, energy: 75, archetype: 'motif-develop' as PatternArchetype }
];

const ARCHETYPE_OPTIONS: Array<{ value: PatternArchetype; label: string }> = [
  { value: 'auto', label: 'Auto (Role Smart)' },
  // Core Archetypes
  { value: 'rolling', label: 'Rolling Groove' },
  { value: 'call-response', label: 'Call & Response' },
  { value: 'stabs', label: 'Syncopated Stabs' },
  { value: 'sustained', label: 'Sustained / Morph' },
  { value: 'euclidean', label: 'Euclidean Polyrhythm' },
  { value: 'arp-cascade', label: 'Cascading Arp' },
  { value: 'motif-develop', label: "Motif Development (A-A'-B-C)" },
  // Bass & Groove-Focused
  { value: 'halftime-stomp', label: 'Bass: Half-Time Stomp (87 BPM)' },
  { value: 'foghorn-drone', label: 'Bass: Foghorn Drone + Gate' },
  { value: 'wobble-triplets', label: 'Bass: Wobble Triplets (3:4)' },
  { value: 'sub-bounce', label: 'Bass: Sub Bounce & Ghosts' },
  { value: 'reese-swells', label: 'Bass: Reese Legato Swells' },
  // Drum & Breakbeat-Focused
  { value: 'stepper-2step', label: 'Drums: Stepper 2-Step Pocket' },
  { value: 'amen-chopper', label: 'Drums: Amen Chopper & Stutters' },
  { value: 'polyrhythm-3-4', label: 'Drums: Polyrhythm 3-over-4' },
  { value: 'minimal-micro', label: 'Drums: Minimal Autonomic Micro' },
  { value: 'buildup-riser', label: 'Drums: Buildup Riser (1/4 → 1/32)' },
  // Melodic, Pad & Harmonic-Focused
  { value: 'ostinato-pulse', label: 'Melodic: Ostinato 16th Pulse' },
  { value: 'broken-chords', label: 'Melodic: Liquid Broken Chords' },
  { value: 'counterpoint-duo', label: 'Melodic: Counterpoint Duo' },
  { value: 'glitch-stutter', label: 'Melodic: Glitch Stutter & Ratchets' },
  { value: 'ambient-drift', label: 'Melodic: Ambient Drift Swells' },
  { value: 'acid-303', label: 'Melodic: Acid 303 Accent/Slide' }
];

export const TrackGenerationModal: React.FC<TrackGenerationModalProps> = ({
  track,
  trackIndex,
  currentTime,
  harmonicContainers = [],
  isOpen,
  onClose,
  onGenerate
}) => {
  const isDrums = Boolean(
    track &&
      (track.channel === 10 ||
        track.channel === 11 ||
        track.channel === 12 ||
        /kick|snare|break|hat|drum/i.test(track.name))
  );

  const isBass = Boolean(
    track &&
      (track.channel === 1 ||
        track.channel === 2 ||
        /bass|sub|reese/i.test(track.name))
  );

  const [bars, setBars] = useState<number>(4);
  const [destination, setDestination] = useState<'new-clip' | 'replace-track' | 'append-track'>('new-clip');
  const [genre, setGenre] = useState<string>('neurofunk');
  const [grooveDNA, setGrooveDNA] = useState<GrooveDNAName>('Amen');
  const [complexity, setComplexity] = useState<ComplexityLevel>('medium');
  const [energy, setEnergy] = useState<number>(80);
  const [humanizeVelocity, setHumanizeVelocity] = useState<number>(12);
  const [followHarmony, setFollowHarmony] = useState<boolean>(true);
  const [octaveOffset, setOctaveOffset] = useState<number>(0);

  // Specialized Engine Parameters
  const [archetype, setArchetype] = useState<PatternArchetype>('auto');
  const [rhythmSeed, setRhythmSeed] = useState<number>(() => MusicalAssetGeneratorEngine.createRandomSeed());
  const [pitchSeed, setPitchSeed] = useState<number>(() => MusicalAssetGeneratorEngine.createRandomSeed());
  const [seedFrozen, setSeedFrozen] = useState<boolean>(false);
  const [mutateAmount, setMutateAmount] = useState<number>(0);
  const [euclideanHits, setEuclideanHits] = useState<number>(5);
  const [euclideanSteps, setEuclideanSteps] = useState<number>(16);
  const [turnaroundFills, setTurnaroundFills] = useState<boolean>(true);
  const [isAuditioning, setIsAuditioning] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const auditionTimersRef = useRef<number[]>([]);
  const statusTimerRef = useRef<number | null>(null);
  const activeNativeNotesRef = useRef<Array<{ channel: number; note: number }>>([]);

  const stopAudition = useCallback(() => {
    auditionTimersRef.current.forEach(id => window.clearTimeout(id));
    auditionTimersRef.current = [];

    const bridge = JuceBridge.getInstance();
    if (bridge.isNative()) {
      if (activeNativeNotesRef.current.length > 0) {
        activeNativeNotesRef.current.forEach(({ channel, note }) => {
          void bridge.triggerNativeNoteOff(channel, note, 0);
        });
        activeNativeNotesRef.current = [];
      }
    } else {
      try {
        dnbSampler.stopAllVoices();
        soundSynthesizer.silence();
      } catch (_) {}
    }

    setIsAuditioning(false);
  }, []);

  // Re-initialize contextual defaults when opening on a new track
  useEffect(() => {
    if (isOpen && track) {
      setGenre(isBass ? 'neurofunk' : isDrums ? 'jungle' : 'liquid-dnb');
      setGrooveDNA(isDrums ? 'Amen' : 'Straight');
      setFollowHarmony(!isDrums);
      setArchetype('auto');
      setOctaveOffset(0);
      setStatusMessage(null);
      setRhythmSeed(MusicalAssetGeneratorEngine.createRandomSeed());
      setPitchSeed(MusicalAssetGeneratorEngine.createRandomSeed());
    }
    return () => {
      stopAudition();
      if (statusTimerRef.current !== null) {
        window.clearTimeout(statusTimerRef.current);
        statusTimerRef.current = null;
      }
    };
  }, [isOpen, track?.id, track?.channel, isBass, isDrums, stopAudition]);

  // Active Key from container at current playhead
  const activeBar = Math.floor(currentTime / 4);
  const activeContainer = useMemo(() => {
    if (harmonicContainers.length === 0) return undefined;
    return (
      harmonicContainers.find(c => activeBar >= c.startBar && activeBar < c.startBar + c.lengthBars) ||
      harmonicContainers[0]
    );
  }, [harmonicContainers, activeBar]);

  const rootKey = activeContainer?.rootKey ?? 2; // Default D
  const startBeatOffset = destination === 'new-clip' ? currentTime : 0;

  // Deterministic preview asset shared identically by Visual Preview, Audition, Save, and Apply
  const previewAsset = useMemo(() => {
    const channel = track?.channel ?? 1;
    return MusicalAssetGeneratorEngine.generateMusicalAsset({
      channel,
      trackIndex,
      bars,
      genre,
      key: rootKey,
      scaleMode: activeContainer?.scaleMode,
      energy,
      grooveDNA,
      complexity,
      humanizeVelocity,
      followHarmony,
      harmonicContainers,
      octaveOffset,
      startBeatOffset,
      rhythmSeed,
      pitchSeed,
      archetype,
      euclideanHits,
      euclideanSteps,
      turnaroundFills,
      callAndResponse: true
    });
  }, [
    track?.channel,
    trackIndex,
    bars,
    genre,
    rootKey,
    activeContainer?.scaleMode,
    energy,
    grooveDNA,
    complexity,
    humanizeVelocity,
    followHarmony,
    harmonicContainers,
    octaveOffset,
    startBeatOffset,
    rhythmSeed,
    pitchSeed,
    archetype,
    euclideanHits,
    euclideanSteps,
    turnaroundFills
  ]);

  // Early guard placed strictly AFTER all React hooks
  if (!isOpen || !track) return null;

  const showStatus = (msg: string) => {
    setStatusMessage(msg);
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setStatusMessage(null);
      statusTimerRef.current = null;
    }, 3500);
  };

  const getNoteColor = (note: MidiNote): string => {
    if (isDrums || track.channel === 10 || track.channel === 11 || track.channel === 12) {
      return '#f59e0b'; // Amber for drums/slices
    }
    const relBeat = Math.max(0, note.start - startBeatOffset);
    const absBar = Math.floor((startBeatOffset + relBeat) / 4);
    const container =
      harmonicContainers.find(c => absBar >= c.startBar && absBar < c.startBar + c.lengthBars) ||
      activeContainer;

    const rKey = container?.rootKey ?? rootKey;
    const sMode: ScaleMode = container?.scaleMode ?? previewAsset.scaleMode;
    const pc = ((note.note % 12) + 12) % 12;

    if (pc === (rKey % 12)) return '#10b981'; // Emerald: Root
    if (container) {
      const chordPCs = SymbolicHarmonicEngine.getChordPitches(container, 4).map(p => ((p % 12) + 12) % 12);
      if (chordPCs.includes(pc)) return '#06b6d4'; // Cyan: Chord Tone
    }
    const scaleIntervals = MusicalAssetGeneratorEngine.SCALE_INTERVALS[sMode] || [0, 2, 3, 5, 7, 9, 10];
    if (scaleIntervals.includes(((pc - rKey) % 12 + 12) % 12)) return '#a855f7'; // Purple: In-scale
    return '#f43f5e'; // Rose: Chromatic tension
  };

  const handleAudition = () => {
    if (isAuditioning) {
      stopAudition();
      return;
    }

    const testNotes = previewAsset.notes;
    if (testNotes.length === 0) return;

    stopAudition();
    setIsAuditioning(true);

    const bridge = JuceBridge.getInstance();
    const isNative = bridge.isNative();
    const msPerBeat = 60000 / 174; // ~344ms at canonical 174 BPM
    const auditionWindowBeats = Math.min(bars * 4, 16);
    const subset = testNotes.filter(n => n.start - startBeatOffset < auditionWindowBeats).slice(0, 32);

    let maxDelayMs = 800;
    subset.forEach(n => {
      const relStart = Math.max(0, n.start - startBeatOffset);
      const delayMs = Math.round(relStart * msPerBeat);
      const durMs = Math.max(80, Math.round((n.duration || 0.25) * msPerBeat));
      if (delayMs + durMs > maxDelayMs) {
        maxDelayMs = delayMs + durMs;
      }

      const startTimer = window.setTimeout(() => {
        try {
          const velNorm = Math.max(0.1, Math.min(1.0, (n.velocity || 100) / 127));
          if (isNative) {
            void bridge.triggerNativeNote(track.channel, n.note, velNorm);
            activeNativeNotesRef.current.push({ channel: track.channel, note: n.note });
            const offTimer = window.setTimeout(() => {
              void bridge.triggerNativeNoteOff(track.channel, n.note, 0);
              const idx = activeNativeNotesRef.current.findIndex(
                active => active.channel === track.channel && active.note === n.note
              );
              if (idx !== -1) {
                activeNativeNotesRef.current.splice(idx, 1);
              }
            }, durMs);
            auditionTimersRef.current.push(offTimer);
          } else if (isDrums || track.channel === 10 || track.channel === 11 || track.channel === 12) {
            dnbSampler.triggerNote(track.channel, n.note, n.velocity || 100, durMs / 1000);
          } else {
            soundSynthesizer.triggerPreviewNote(formatMidiPitch(n.note), '16n', velNorm);
          }
        } catch (_) {}
      }, delayMs);

      auditionTimersRef.current.push(startTimer);
    });

    const endTimer = window.setTimeout(() => {
      stopAudition();
    }, maxDelayMs + 150);
    auditionTimersRef.current.push(endTimer);
  };

  const handleSaveToVault = () => {
    const relNotes = previewAsset.notes.map(n => ({
      note: n.note,
      start: Number(Math.max(0, n.start - startBeatOffset).toFixed(4)),
      duration: n.duration,
      velocity: n.velocity
    }));

    const subgenre: SubgenreTag = genre.includes('liquid')
      ? 'liquid'
      : genre.includes('jungle')
      ? 'jungle'
      : genre.includes('jump')
      ? 'jump-up'
      : genre.includes('half')
      ? 'halftime'
      : 'neurofunk';

    libraryVault.saveCustomMidiAsset({
      id: `asset_${previewAsset.dnaCode}_${Date.now()}`,
      name: `${track.name}: ${previewAsset.name}`,
      type: 'midi-pattern',
      subgenre,
      tags: [genre, archetype, grooveDNA, `${bars}Bars`, previewAsset.dnaCode],
      author: 'NeuroMod Engine',
      rating: 5,
      favorite: false,
      createdAt: new Date().toISOString().slice(0, 7),
      description: `Synthesized ${bars}-bar ${genre} pattern (${previewAsset.stats.noteCount} notes, ${Math.round(previewAsset.stats.syncopationRatio * 100)}% syncopated). DNA: ${previewAsset.dnaCode}`,
      bpm: 174,
      midiPayload: {
        channel: track.channel,
        bars,
        bpm: 174,
        rootKey,
        scaleMode: previewAsset.scaleMode,
        dnaCode: previewAsset.dnaCode,
        rhythmSeed,
        pitchSeed,
        notes: relNotes
      }
    });

    showStatus(`Saved ${previewAsset.dnaCode} to Library Vault`);
  };

  const handleSaveAsFigure = () => {
    const relNotes = previewAsset.notes.map(n => ({
      note: n.note,
      start: Math.max(0, n.start - startBeatOffset),
      duration: n.duration,
      velocity: n.velocity
    }));

    const category = isBass
      ? 'bass-riff'
      : isDrums
      ? 'drum-groove'
      : track.channel === 3
      ? 'pad-voicing'
      : archetype === 'arp-cascade'
      ? 'arpeggio'
      : 'lead-motif';

    const recognition = neuroModHarmonyEngine.recognizeFigureFromMidi(
      relNotes,
      `${previewAsset.name}`,
      category
    );

    registerCustomFigure({
      ...recognition.figure,
      id: `fig_${previewAsset.dnaCode}_${Date.now()}`,
      subgenre: genre.includes('liquid') ? 'liquid' : genre.includes('jump') ? 'jump-up' : 'neurofunk',
      tags: Array.from(new Set([...recognition.figure.tags, archetype, grooveDNA, previewAsset.dnaCode]))
    });

    showStatus(`Extracted NeuroMod Figure ${previewAsset.dnaCode}`);
  };

  const handleExportMid = () => {
    try {
      const relNotes: MidiNote[] = previewAsset.notes.map(n => ({
        ...n,
        start: Math.max(0, n.start - startBeatOffset)
      }));
      const bytes = DnbEngine.exportTracksToStandardMidi([{ ...track, pan: track.pan ?? 0, notes: relNotes }], 174);
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/midi' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${previewAsset.dnaCode}.mid`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showStatus(`Exported ${previewAsset.dnaCode}.mid`);
    } catch (_) {
      showStatus('SMF export failed');
    }
  };

  const handleApply = () => {
    stopAudition();
    setIsAuditioning(false);
    const finalReport = mutateNotesDeterministically(previewAsset.notes, {
      seed: rhythmSeed ^ pitchSeed,
      frozen: seedFrozen,
      mutateAmount,
      isDrumTrack: isDrums
    });
    onGenerate(
      {
        trackIndex,
        bars,
        destination,
        genre,
        grooveDNA,
        complexity,
        energy,
        humanizeVelocity,
        followHarmony,
        octaveOffset,
        archetype,
        rhythmSeed,
        pitchSeed,
        dnaCode: previewAsset.dnaCode
      },
      finalReport.notes
    );
    onClose();
  };

  // Compute preview canvas coordinate bounds
  const totalBeats = bars * 4;
  const pitchMinBound = Math.max(0, (previewAsset.stats.pitchMin || 36) - 2);
  const pitchMaxBound = Math.min(127, (previewAsset.stats.pitchMax || 60) + 2);
  const pitchSpan = Math.max(12, pitchMaxBound - pitchMinBound + 1);

  return (
    <DetachableModalFrame id="track-generator" title={`Track Generator: ${track.name}`} icon="✨" isOpen={isOpen} onClose={() => { stopAudition(); setIsAuditioning(false); onClose(); }} defaultWidth={720} defaultHeight={680} zIndex={9640}>
      <div className="bg-[#0e0c1f] w-full flex flex-col text-gray-200 font-sans select-none">
        {/* Header */}
        <div className="p-4 bg-gradient-to-r from-[#171433] to-[#0d0b1d] border-b border-cyan-900/40 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div
              className="w-4 h-4 rounded-full flex-shrink-0 shadow-md shadow-cyan-500/30"
              style={{ backgroundColor: track.color || '#06b6d4' }}
            />
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-mono font-bold text-sm text-cyan-200 tracking-wide uppercase">
                  {track.name}
                </span>
                <span className="text-[10px] bg-cyan-950/80 border border-cyan-700/50 text-cyan-300 px-1.5 py-0.5 rounded font-mono font-bold">
                  CH {track.channel}
                </span>
                <span className="text-[10px] bg-purple-950/80 border border-purple-700/50 text-purple-300 px-1.5 py-0.5 rounded font-mono">
                  {isDrums ? 'DRUMS / BREAKS' : isBass ? 'BASS SYNTH' : 'HARMONIC / MELODIC'}
                </span>
              </div>
              <p className="text-[11px] text-gray-400 font-mono mt-0.5">
                NeuroMod Musical Asset Synthesizer • Deterministic Rhythm & Pitch Mutation
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              stopAudition();
              setIsAuditioning(false);
              onClose();
            }}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto max-h-[78vh] custom-scrollbar text-xs">
          {/* Interactive Mini Piano-Roll / Matrix Preview & DNA Strip */}
          <div className="bg-[#080714] rounded-xl border border-cyan-900/50 overflow-hidden shadow-inner">
            <div className="px-3 py-1.5 bg-[#121028] border-b border-cyan-900/40 flex items-center justify-between font-mono text-[10px]">
              <div className="flex items-center space-x-2">
                <span className="px-2 py-0.5 rounded bg-cyan-950 border border-cyan-600/60 text-cyan-300 font-bold tracking-wider">
                  {previewAsset.dnaCode}
                </span>
                <span className="text-gray-300 font-bold">
                  {previewAsset.stats.noteCount} notes
                </span>
                {previewAsset.stats.noteCount > 0 && (
                  <span className="text-purple-300">
                    {formatMidiPitch(previewAsset.stats.pitchMin)}–{formatMidiPitch(previewAsset.stats.pitchMax)}
                  </span>
                )}
                <span className="text-emerald-400">
                  {Math.round(previewAsset.stats.syncopationRatio * 100)}% sync
                </span>
              </div>

              <span className="text-gray-500">
                R:{String(rhythmSeed).slice(-4)} • P:{String(pitchSeed).slice(-4)}
              </span>
            </div>

            {/* Canvas Grid */}
            <div className="relative h-28 w-full bg-[#06050e] overflow-hidden">
              {/* Bar Dividers */}
              {Array.from({ length: bars }, (_, b) => (
                <div
                  key={`bar-line-${b}`}
                  className="absolute top-0 bottom-0 border-l border-cyan-500/20 pointer-events-none"
                  style={{ left: `${(b / bars) * 100}%` }}
                >
                  <span className="text-[8px] font-mono text-gray-600 pl-1 pt-0.5 block">
                    {b + 1}
                  </span>
                </div>
              ))}

              {/* Quarter Beat Dividers */}
              {bars <= 8 &&
                Array.from({ length: totalBeats }, (_, beat) =>
                  beat % 4 !== 0 ? (
                    <div
                      key={`beat-line-${beat}`}
                      className="absolute top-0 bottom-0 border-l border-white/[0.03] pointer-events-none"
                      style={{ left: `${(beat / totalBeats) * 100}%` }}
                    />
                  ) : null
                )}

              {/* Note Blocks */}
              {previewAsset.notes.map(n => {
                const relStart = n.start - startBeatOffset;
                if (relStart < 0 || relStart >= totalBeats) return null;
                const leftPct = (relStart / totalBeats) * 100;
                const widthPct = Math.max(1.1, Math.min(100 - leftPct, (n.duration / totalBeats) * 100));
                const rowIdx = pitchMaxBound - n.note;
                const topPct = Math.max(2, Math.min(90, (rowIdx / pitchSpan) * 92 + 4));
                const velOpacity = 0.45 + Math.min(1, (n.velocity || 100) / 127) * 0.55;

                return (
                  <div
                    key={n.id}
                    className="absolute rounded-[2px] border border-black/40"
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      top: `${topPct}%`,
                      height: '6px',
                      backgroundColor: getNoteColor(n),
                      opacity: velOpacity
                    }}
                    title={`${formatMidiPitch(n.note)} | Beat ${relStart.toFixed(2)} | Vel ${n.velocity}`}
                  />
                );
              })}
            </div>

            {/* Decoupled Mutation & Asset Toolbar */}
            <div className="px-3 py-2 bg-[#100e22] border-t border-cyan-900/30 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-1.5">
                <button
                  onClick={() => {
                    setRhythmSeed(MusicalAssetGeneratorEngine.createRandomSeed());
                    setPitchSeed(MusicalAssetGeneratorEngine.createRandomSeed());
                  }}
                  className="px-2.5 py-1 rounded-md font-mono text-[11px] font-bold bg-cyan-950/90 hover:bg-cyan-900 text-cyan-200 border border-cyan-700/60 flex items-center space-x-1 active:scale-95 transition"
                  title="Generate completely new Rhythm & Pitch seeds"
                >
                  <Dices className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Re-Roll All</span>
                </button>
                <button
                  onClick={() => setRhythmSeed(MusicalAssetGeneratorEngine.createRandomSeed())}
                  className="px-2.5 py-1 rounded-md font-mono text-[11px] font-bold bg-amber-950/70 hover:bg-amber-900 text-amber-200 border border-amber-700/60 flex items-center space-x-1 active:scale-95 transition"
                  title="Mutate rhythmic timing, gates & Euclidean fills while locking melodic pitch seed"
                >
                  <RefreshCw className="w-3 h-3 text-amber-300" />
                  <span>Mutate Rhythm</span>
                </button>
                <button
                  onClick={() => setPitchSeed(MusicalAssetGeneratorEngine.createRandomSeed())}
                  className="px-2.5 py-1 rounded-md font-mono text-[11px] font-bold bg-purple-950/70 hover:bg-purple-900 text-purple-200 border border-purple-700/60 flex items-center space-x-1 active:scale-95 transition"
                  title="Mutate pitch contour, chord voicings & slice notes while keeping exact timing locked"
                >
                  <Sparkles className="w-3 h-3 text-purple-300" />
                  <span>Mutate Pitch</span>
                </button>
              </div>

              <div className="flex items-center space-x-1.5">
                <button
                  onClick={handleSaveToVault}
                  className="px-2 py-1 rounded-md font-mono text-[10px] font-bold bg-[#1a1736] hover:bg-emerald-950 text-emerald-300 border border-emerald-800/50 flex items-center space-x-1 transition"
                  title="Save pattern asset to central Library Vault"
                >
                  <Save className="w-3 h-3" />
                  <span>Save Vault</span>
                </button>
                <button
                  onClick={handleSaveAsFigure}
                  className="px-2 py-1 rounded-md font-mono text-[10px] font-bold bg-[#1a1736] hover:bg-purple-950 text-purple-300 border border-purple-800/50 flex items-center space-x-1 transition"
                  title="Extract relative Harmonic Figure into NeuroMod Figure Vault"
                >
                  <Compass className="w-3 h-3" />
                  <span>Save Figure</span>
                </button>
                <button
                  onClick={handleExportMid}
                  className="px-2 py-1 rounded-md font-mono text-[10px] font-bold bg-[#1a1736] hover:bg-cyan-950 text-cyan-300 border border-cyan-800/50 flex items-center space-x-1 transition"
                  title="Download Standard MIDI File (.mid)"
                >
                  <Download className="w-3 h-3" />
                  <span>.MID</span>
                </button>
              </div>
            </div>
          </div>

          {statusMessage && (
            <div className="px-3 py-1.5 rounded-lg bg-emerald-950/70 border border-emerald-600/60 text-emerald-200 font-mono text-[11px] font-bold">
              ✓ {statusMessage}
            </div>
          )}

          {/* Quick Preset Pills */}
          <div>
            <label className="text-[10px] font-mono text-gray-400 uppercase tracking-wider block mb-1.5">
              Generation Style Presets:
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_STYLES.map(st => (
                <button
                  key={st.label}
                  onClick={() => {
                    setGenre(st.genre);
                    setGrooveDNA(st.dna);
                    setComplexity(st.complexity);
                    setEnergy(st.energy);
                    setArchetype(st.archetype);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-mono text-xs border transition ${
                    genre === st.genre && archetype === st.archetype
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-bold'
                      : 'bg-[#151228] border-gray-800 text-gray-400 hover:text-cyan-300'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* Section 1: Length, Destination & Archetype */}
          <div className="grid grid-cols-3 gap-3 bg-[#131026] p-3 rounded-xl border border-gray-800/80">
            <div>
              <label className="text-[10px] font-mono text-gray-400 uppercase block mb-1">
                Length (Bars):
              </label>
              <div className="flex space-x-1">
                {[1, 2, 4, 8, 16].map(b => (
                  <button
                    key={b}
                    onClick={() => setBars(b)}
                    className={`flex-1 py-1 rounded font-mono font-bold text-xs border transition ${
                      bars === b
                        ? 'bg-cyan-500 text-black border-cyan-400 shadow'
                        : 'bg-[#1b1735] border-gray-800 text-gray-400 hover:text-white'
                    }`}
                  >
                    {b}b
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[10px] font-mono text-gray-400 uppercase block mb-1">
                Pattern Archetype:
              </label>
              <select
                value={archetype}
                onChange={e => setArchetype(e.target.value as PatternArchetype)}
                className="w-full bg-[#1b1735] border border-cyan-800/60 rounded px-2 py-1 font-mono text-cyan-200 outline-none"
              >
                {ARCHETYPE_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[10px] font-mono text-gray-400 uppercase block mb-1">
                Destination:
              </label>
              <select
                value={destination}
                onChange={e => setDestination(e.target.value as any)}
                className="w-full bg-[#1b1735] border border-cyan-800/60 rounded px-2 py-1 font-mono text-cyan-200 outline-none"
              >
                <option value="new-clip">[+] New Clip at Playhead</option>
                <option value="replace-track">[↺] Overwrite Track</option>
                <option value="append-track">[→] Append to End</option>
              </select>
            </div>
          </div>

          {/* Section 2: Groove DNA, Complexity & Octave/Turnaround */}
          <div className="grid grid-cols-2 gap-3 bg-[#131026] p-3 rounded-xl border border-gray-800/80">
            <div>
              <label className="text-[10px] font-mono text-gray-400 uppercase block mb-1">
                Groove DNA (Micro-timing):
              </label>
              <select
                value={grooveDNA}
                onChange={e => setGrooveDNA(e.target.value as GrooveDNAName)}
                className="w-full bg-[#1b1735] border border-purple-800/60 rounded px-2.5 py-1 font-mono text-purple-200 outline-none"
              >
                {Object.keys(BREAK_DNA_PROFILES).map(dna => (
                  <option key={dna} value={dna}>
                    {dna} Micro-Timing
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[10px] font-mono text-gray-400 uppercase block mb-1">
                Complexity / Syncopation:
              </label>
              <select
                value={complexity}
                onChange={e => setComplexity(e.target.value as ComplexityLevel)}
                className="w-full bg-[#1b1735] border border-purple-800/60 rounded px-2.5 py-1 font-mono text-purple-200 outline-none capitalize"
              >
                <option value="low">Low (Sparse / Minimal)</option>
                <option value="medium">Medium (Standard DNB)</option>
                <option value="high">High (Ghost Fills / Syncopated)</option>
                <option value="insane">Insane (Amen Roller Overdrive)</option>
              </select>
            </div>

            {!isDrums && (
              <div>
                <label className="text-[10px] font-mono text-gray-400 uppercase block mb-1">
                  Octave Offset:
                </label>
                <div className="flex space-x-1">
                  {[-2, -1, 0, 1, 2].map(oct => (
                    <button
                      key={oct}
                      onClick={() => setOctaveOffset(oct)}
                      className={`flex-1 py-1 rounded font-mono font-bold text-xs border transition ${
                        octaveOffset === oct
                          ? 'bg-purple-500 text-black border-purple-400'
                          : 'bg-[#1b1735] border-gray-800 text-gray-400 hover:text-white'
                      }`}
                    >
                      {oct > 0 ? `+${oct}` : oct}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className={`flex items-center justify-between bg-[#1b1735] px-3 py-1.5 rounded border border-purple-800/40 ${isDrums ? 'col-span-2' : ''}`}>
              <div className="flex items-center space-x-2">
                <Repeat className="w-3.5 h-3.5 text-cyan-400" />
                <div>
                  <div className="font-mono font-bold text-[11px] text-cyan-200">Turnaround Fills (A-B-A-C)</div>
                  <div className="text-[9px] text-gray-400">Phrase ending stutters, rolls & pickups</div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={turnaroundFills}
                onChange={e => setTurnaroundFills(e.target.checked)}
                className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
              />
            </div>
          </div>

          {/* Euclidean Sub-Panel (Shown for Euclidean archetype or Drum/Break tracks) */}
          {(archetype === 'euclidean' || isDrums) && (
            <div className="grid grid-cols-2 gap-3 bg-[#12162b] p-3 rounded-xl border border-teal-800/50">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <span className="text-[10px] font-mono text-teal-300 uppercase">Euclidean Pulses (Hits):</span>
                  <span className="font-mono text-teal-200 font-bold">{euclideanHits}</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max={euclideanSteps}
                  value={Math.min(euclideanHits, euclideanSteps)}
                  onChange={e => setEuclideanHits(Number(e.target.value))}
                  className="w-full accent-teal-400 cursor-pointer h-1.5 bg-gray-800 rounded-lg"
                />
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <span className="text-[10px] font-mono text-teal-300 uppercase">Euclidean Cycle Steps:</span>
                  <span className="font-mono text-teal-200 font-bold">{euclideanSteps}</span>
                </div>
                <input
                  type="range"
                  min="4"
                  max="16"
                  value={euclideanSteps}
                  onChange={e => setEuclideanSteps(Number(e.target.value))}
                  className="w-full accent-teal-400 cursor-pointer h-1.5 bg-gray-800 rounded-lg"
                />
              </div>
            </div>
          )}

          {/* Section 3: Sliders (Energy & Humanize) */}
          <div className="grid grid-cols-2 gap-3 bg-[#131026] p-3 rounded-xl border border-gray-800/80">
            <div>
              <div className="flex justify-between items-center mb-1">
                <span className="text-[10px] font-mono text-gray-400 uppercase">Energy Density:</span>
                <span className="font-mono text-cyan-300 font-bold">{energy}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="100"
                value={energy}
                onChange={e => setEnergy(Number(e.target.value))}
                className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-gray-800 rounded-lg"
              />
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <span className="text-[10px] font-mono text-gray-400 uppercase">Velocity Humanize Jitter:</span>
                <span className="font-mono text-pink-300 font-bold">±{humanizeVelocity}</span>
              </div>
              <input
                type="range"
                min="0"
                max="30"
                value={humanizeVelocity}
                onChange={e => setHumanizeVelocity(Number(e.target.value))}
                className="w-full accent-pink-400 cursor-pointer h-1.5 bg-gray-800 rounded-lg"
              />
            </div>
          </div>

          {/* Section 4: Harmony Follower Toggle (Melodic / Bass) */}
          {!isDrums && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-purple-950/30 border border-purple-800/50">
              <div className="flex items-center space-x-2">
                <Music className="w-4 h-4 text-purple-400" />
                <div>
                  <div className="font-mono font-bold text-xs text-purple-200">Follow Master Harmony Lane</div>
                  <div className="text-[10px] text-gray-400">
                    Snap generated pitches across chord boundaries ({activeContainer?.name || 'Dm9'} • {harmonicContainers.length || 1} containers)
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={followHarmony}
                onChange={e => setFollowHarmony(e.target.checked)}
                className="w-4 h-4 accent-purple-500 rounded cursor-pointer"
              />
            </div>
          )}

          {/* Section 5: GDAW-002 Inspectable Generative Control Plane (Seed Freeze, Mutate & Rules) */}
          <div className="p-3 rounded-xl bg-[#0e101f] border border-cyan-500/30 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-mono">
                <span className="text-cyan-300 font-bold">🧬 GENERATIVE CONTROL PLANE</span>
                <span className="px-1.5 py-0.5 rounded bg-gray-900 border border-gray-700 text-gray-300">
                  R:{rhythmSeed} / P:{pitchSeed}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSeedFrozen(f => !f)}
                  className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold transition ${
                    seedFrozen
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-gray-900 border-gray-700 text-gray-300 hover:border-cyan-500/50'
                  }`}
                >
                  {seedFrozen ? '❄️ SEED FROZEN' : '❄️ Freeze Seed'}
                </button>
                <button
                  type="button"
                  disabled={seedFrozen}
                  onClick={() => {
                    if (seedFrozen) return;
                    setRhythmSeed(MusicalAssetGeneratorEngine.createRandomSeed());
                    setPitchSeed(MusicalAssetGeneratorEngine.createRandomSeed());
                  }}
                  className="px-2 py-0.5 rounded border border-purple-500/40 bg-purple-950/40 text-purple-200 disabled:opacity-40 font-mono text-[10px] font-bold"
                >
                  🎲 Re-Seed
                </button>
              </div>
            </div>

            <MidiLearnable
              targetId="gen_mutate_pct"
              label="Generative Mutate %"
              module="Generative"
              onMidiValue={(n) => { if (!seedFrozen) setMutateAmount(Number(n.toFixed(2))); }}
            >
            <div className="flex items-center gap-3 text-[10px] font-mono">
              <span className="text-gray-400 uppercase">Mutate %</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                disabled={seedFrozen}
                value={Math.round(mutateAmount * 100)}
                onChange={e => setMutateAmount(Number(e.target.value) / 100)}
                className="flex-1 accent-cyan-400 h-1.5 bg-gray-800 rounded-lg disabled:opacity-40"
              />
              <span className="w-10 text-right text-cyan-300 font-bold">{Math.round(mutateAmount * 100)}%</span>
            </div>
            </MidiLearnable>

            <div className="flex flex-wrap gap-1.5 text-[9px] font-mono text-gray-300">
              <span className="px-1.5 py-0.5 rounded bg-gray-900/80 border border-gray-800">
                DNA: {grooveDNA}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-gray-900/80 border border-gray-800">
                Archetype: {archetype}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-gray-900/80 border border-gray-800">
                Notes: {mutateNotesDeterministically(previewAsset.notes, {
                  seed: rhythmSeed ^ pitchSeed,
                  frozen: seedFrozen,
                  mutateAmount,
                  isDrumTrack: isDrums
                }).notes.length}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-gray-900/80 border border-gray-800">
                {seedFrozen ? 'Deterministic Lock Active' : 'Steerable Live Mutation'}
              </span>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 bg-[#0a0914] border-t border-cyan-900/40 flex items-center justify-between">
          <button
            onClick={handleAudition}
            className={`px-3.5 py-1.5 rounded-lg font-mono text-xs font-bold flex items-center space-x-1.5 border transition ${
              isAuditioning
                ? 'bg-amber-500 text-black border-amber-400 animate-pulse'
                : 'bg-gray-800 hover:bg-gray-700 text-gray-200 border-gray-700'
            }`}
          >
            {isAuditioning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isAuditioning ? 'Stop Preview' : 'Audition Pattern'}</span>
          </button>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => {
                stopAudition();
                setIsAuditioning(false);
                onClose();
              }}
              className="px-3.5 py-1.5 rounded-lg font-mono text-xs text-gray-400 hover:text-white hover:bg-gray-800 transition"
            >
              Cancel
            </button>
            <button
              onClick={handleApply}
              className="px-4 py-1.5 rounded-lg font-mono font-bold text-xs bg-gradient-to-r from-cyan-500 to-purple-600 hover:from-cyan-400 hover:to-purple-500 text-black flex items-center space-x-1.5 shadow-lg shadow-cyan-500/20 active:scale-95 transition"
            >
              <Sparkles className="w-3.5 h-3.5 text-black" />
              <span>Generate & Apply</span>
            </button>
          </div>
        </div>
      </div>
    </DetachableModalFrame>
  );
};
