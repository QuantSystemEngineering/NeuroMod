import React, { useState, useCallback, useRef, useEffect } from 'react';
import * as Tone from 'tone';
import { useMidiIntegration } from '../core/MidiIntegration';
import { midiEngine } from '../core/MidiEngine';
import { DnbEngine } from '../core/DnbEngine';
import { JuceBridge, type LoadedVstSlot } from '../services/JuceBridge';
import { toastService } from '../services/ToastService';
import { CommandHistory } from '../core/CommandHistory';
import { audioTrackStore, type AudioTrackDef } from '../services/AudioTrackStore';
import { contextMenuService } from '../services/ContextMenuService';
import { CanvasWaveform } from './arranger/CanvasWaveform';
import { AudioClipInspectorDrawer, type InspectableAudioClip } from './arranger/AudioClipInspectorDrawer';
import { TempoAutomationLane, type TempoPoint } from './arranger/TempoAutomationLane';
import { timelineBranchStore, type ArrangementBranch } from '../services/TimelineBranchStore';
import { executeStemCopilotMacro } from '../core/StemCopilotEngine';
import { applySwipeCompRange, buildFlattenedCompClips, type CompSegment } from '../core/CompingEngine';
import { BounceModal, type BounceMode } from './BounceModal';
import { getSampleDragData } from '../services/DragDropService';
import { SimpleMidiParser } from '../services/SimpleMidiParser';
import { dnbSampler } from '../audio/DnbSamplerEngine';
import { audioContextManager } from '../audio/AudioContextManager';
import { Sparkles, Wand2, Repeat, LayoutGrid, Sliders, Trash2, Package, FolderPlus, ChevronDown, CornerUpLeft, Scissors, Copy, Activity, Pin, PinOff, Star, Plus, EyeOff } from 'lucide-react';
import { SymbolicHarmonicEngine, HarmonicContainer, PRESET_PROGRESSIONS } from '../core/SymbolicHarmonicEngine';
import { PlayheadCursor } from './transport/PlayheadCursor';
import { playheadStore } from '../services/PlayheadStore';
import { timelineStateStore, TimelineChangeFlags } from '../services/TimelineStateStore';
import {
  ArrangerClip,
  ArrangerMidiNote,
  ClipGroupingMode,
  compileClipsToTimelineNotes,
  splitClipAtTime,
  setClipStartAtTime,
  setClipEndAtTime,
  consolidateClips,
  buildClipsFromTracks,
  removeClipsAndGetAffected,
  duplicateArrangerClip,
  groupNotesAcrossTracks,
  groupSelectedNotesIntoClip,
  resizeClipLeftNonDestructive,
  scaleClipContent,
  scaleTimeSelectionAcrossClips,
  quickSliceClip,
  slideClipContent,
  computeSnappedClipTime,
  fadeInClipToTime,
  fadeOutClipFromTime,
  collectRelevantTimelineEvents,
  navigateRelevantEvents,
  findClipsHappeningAtTime,
  consolidateClipsByTrack,
  doubleClipContent,
  makeClipNotesLegato,
  reverseClipContent,
  scaleSelectedClips,
  quantizeClipNotes,
  transposeClipNotes,
  sliceClipInPlace,
  sliceClipToDrumOrSampler,
  foldClipToTakes,
  selectClipTake,
  detectClipTempo,
  setClipEventTempo,
  normalizeClipVelocity,
  resetClipFades,
  applyAutoFadeToClip,
  applyAutoCrossfadeAcrossClips,
  bounceClipInPlace,
  computeLoopRangeForSelectedClips
} from '../types/ArrangerClipTypes';
import { MasterTempoWidget } from './transport/MasterTempoWidget';
import { ClipInspectorPanel } from './ClipInspectorPanel';
import { ClipFunctionsModal, ClipFunctionModalMode } from './ClipFunctionsModal';
import { ArrangerBrowserPanel } from './ArrangerBrowserPanel';
import { ArrangerZoomPanBar } from './arranger/ArrangerZoomPanBar';
import { NeuroModFigurePalette } from './NeuroModFigurePalette';
import { ChordEditorPopover } from './ChordEditorPopover';
import { TrackGenerationModal, TrackGenConfig } from './TrackGenerationModal';
import { neuroModHarmonyEngine } from '../core/NeuroModHarmonyEngine';
import { FACTORY_FIGURES } from '../core/NeuroModHarmonyFigures';
import { NeuroModFigure } from '../types/NeuroModHarmonyTypes';
import { AutomationLaneCanvas } from './AutomationLaneCanvas';
import { AddMidiAutomationModal } from './AddMidiAutomationModal';
import {
  automationFocusBus,
  buildSignalFlowCatalog,
  clamp,
  getParameterDescriptor,
  transformAutomationInRange,
} from '../core/AutomationEngine';
import { AutomationLane as RichAutomationLane, HostedPluginParameterDescriptor } from '../types/AutomationTypes';
import { libraryVault, LibraryItemMetadata, SubgenreTag } from '../core/LibraryVault';

interface MidiNote {
  note: number;
  velocity: number;
  start: number;
  duration: number;
  track: number;
  channel: number;
  id: string;
}

interface MidiTrack {
  id: string;
  name: string;
  channel: number;
  notes: MidiNote[];
  color: string;
  muted: boolean;
  solo: boolean;
  volume: number;
  pan?: number;
  instrument?: string; // Make optional to match App.tsx
  effects?: Array<{
    id: string;
    type: 'reverb' | 'delay' | 'filter' | 'distortion' | 'chorus' | 'compressor';
    enabled: boolean;
    parameters: Record<string, number>;
  }>;
  automation?: RichAutomationLane[];
}

interface MidiArrangeViewProps {
  tracks: MidiTrack[];
  clips?: ArrangerClip[];
  onClipsChange?: React.Dispatch<React.SetStateAction<ArrangerClip[]>>;
  bpm: number;
  isPlaying: boolean;
  currentTime?: number;
  duration: number;
  sections?: { name: string; startBar: number; bars: number; color: string }[];
  harmonicContainers?: HarmonicContainer[];
  onUpdateHarmonicContainers?: (containers: HarmonicContainer[]) => void;
  onTrackUpdate: (trackIndex: number, updates: Partial<MidiTrack>) => void;
  onNoteAdd: (trackIndex: number, note: Omit<MidiNote, 'id'>) => void;
  onOpenMidiEditor?: (trackIndex: number, clipId?: string) => void;
  onGenerateFullStems?: () => void;
  onGenerateSong?: () => void;
  onQuickGenerateTrack?: (trackIndex: number) => void;
  onTempoChange?: (newTempo: number) => void;
}

// DAW-style track order mapping
const TRACK_TYPES = {
  DRUMS: { order: 0, name: 'Drums', color: '#ff4444', defaultInstrument: 'drum-machine' },
  BASS: { order: 1, name: 'Bass', color: '#4444ff', defaultInstrument: 'mono-bass' },
  LEAD: { order: 2, name: 'Lead', color: '#44ff44', defaultInstrument: 'lead-synth' },
  PAD: { order: 3, name: 'Pad', color: '#ffff44', defaultInstrument: 'poly-pad' },
  FX: { order: 4, name: 'FX', color: '#ff44ff', defaultInstrument: 'noise-synth' }
} as const;

// Factory instruments / plugin models available
const AVAILABLE_INSTRUMENTS: Record<string, { name: string; type: string; icon: string }> = {
  'drum-machine': { name: '🥁 DNB MPC Drum Kit', type: 'Sampler / Drum', icon: '🥁' },
  'sampler-kit': { name: '🥢 Amen Break Slicer', type: 'Break Slicer', icon: '🥢' },
  'sub-808': { name: '🔊 SubLock 808 Sine', type: 'Phase Sine Sub', icon: '🔊' },
  'mono-bass': { name: '⚡ Neuro Reese Unison', type: 'Dual Formant Bass', icon: '⚡' },
  'liquid-pad': { name: '🎹 Liquid Verve Moog', type: 'Poly 24dB Ladder', icon: '🎹' },
  'poly-pad': { name: '✨ Harmonic Atmosphere', type: 'Poly Ambient Pad', icon: '✨' },
  'lead-synth': { name: '🚀 Tech Lead Arp', type: 'FM / Pulse Lead', icon: '🚀' },
  'noise-synth': { name: '🌪️ Impact & Noise FX', type: 'White Noise / Sweep', icon: '🌪️' }
};

const ARRANGER_GROUPS: Array<{
  id: 'drums' | 'bass' | 'synths';
  name: string;
  channels: number[];
  color: string;
}> = [
  { id: 'drums', name: '🥁 Drums & Breaks Group', channels: [10, 11, 12], color: '#f97316' },
  { id: 'bass', name: '🔊 Sub & Reese Bass Group', channels: [1, 2], color: '#3b82f6' },
  { id: 'synths', name: '🎹 Synths, Pads & FX Group', channels: [3, 4, 5], color: '#10b981' }
];

function getSharedAudioContext(): AudioContext {
  const raw = audioContextManager.ensureConfigured() ?? audioContextManager.getRawContext();
  if (!raw) {
    throw new Error('Web Audio AudioContext is unavailable in this environment');
  }
  return raw;
}

interface ClipMiniNotesCanvasProps {
  clip: ArrangerClip;
  clipWidthPx: number;
  bodyHeightPx: number;
  pixelsPerBeat: number;
  trackHeight: number;
  harmonicContainers: HarmonicContainer[];
}

const ClipMiniNotesCanvas: React.FC<ClipMiniNotesCanvasProps> = React.memo(({
  clip,
  clipWidthPx,
  bodyHeightPx,
  pixelsPerBeat,
  trackHeight,
  harmonicContainers,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
    const w = Math.max(24, Math.round(clipWidthPx));
    const h = Math.max(20, Math.round(bodyHeightPx));
    canvas.width = w * dpr;
    canvas.height = h * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const loopLen = clip.loopLength > 0 ? clip.loopLength : Math.max(0.25, clip.duration);
    const numIterations = clip.loopEnabled ? Math.max(1, Math.ceil(clip.duration / loopLen)) : 1;
    const notes = clip.notes || [];
    const fallbackContainer = harmonicContainers[0];

    for (let iterIdx = 0; iterIdx < numIterations; iterIdx++) {
      const iterOffset = iterIdx * loopLen;
      ctx.globalAlpha = iterIdx === 0 ? 0.95 : 0.65;

      for (let ni = 0; ni < notes.length; ni++) {
        const note = notes[ni];
        if (clip.loopEnabled && (note.start < clip.loopStart || note.start >= clip.loopStart + loopLen)) {
          continue;
        }
        const noteStartInClip = clip.loopEnabled
          ? iterOffset + (note.start - clip.loopStart)
          : note.start - (clip.contentOffset || 0);
        if (noteStartInClip + note.duration <= 0 || noteStartInClip >= clip.duration) continue;

        const noteX = Math.max(0, noteStartInClip) * pixelsPerBeat;
        const visibleDuration = Math.min(note.duration, clip.duration - Math.max(0, noteStartInClip));
        const noteW = Math.max(visibleDuration * pixelsPerBeat, 8);
        const noteOctaveOffset = ((note.note % 24) / 24) * (trackHeight - 34);
        const noteY = Math.max(2, Math.min(trackHeight - 40, (trackHeight - 36) / 2 - noteOctaveOffset));

        let noteBg = clip.color;
        let isDissonantNote = false;
        if (clip.followHarmony) {
          const noteAbsoluteBeat = clip.start + noteStartInClip;
          const activeC =
            harmonicContainers.find((hc) => {
              const s = hc.startBar * 4;
              const e = (hc.startBar + hc.lengthBars) * 4;
              return noteAbsoluteBeat >= s && noteAbsoluteBeat < e;
            }) || fallbackContainer;

          if (activeC) {
            const rootPitchClass = activeC.rootKey % 12;
            const notePitchClass = note.note % 12;
            const chordTones = SymbolicHarmonicEngine.getChordPitches(activeC, 3).map((p) => p % 12);
            const scaleIntervals = (SymbolicHarmonicEngine as any)['SCALE_INTERVALS']?.[activeC.scaleMode] || [0, 2, 3, 5, 7, 9, 10];
            const inScale = scaleIntervals.includes((notePitchClass - rootPitchClass + 120) % 12);

            if (notePitchClass === rootPitchClass) {
              noteBg = '#10b981';
            } else if (chordTones.includes(notePitchClass)) {
              noteBg = '#06b6d4';
            } else if (inScale) {
              noteBg = '#8b5cf6';
            } else {
              noteBg = '#120d14';
              isDissonantNote = true;
            }
          }
        }

        ctx.fillStyle = noteBg;
        ctx.fillRect(noteX, noteY, noteW, 10);
        if (isDissonantNote) {
          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(noteX, noteY, noteW, 10);
        } else {
          ctx.strokeStyle = 'rgba(0,0,0,0.4)';
          ctx.lineWidth = 1;
          ctx.strokeRect(noteX, noteY, noteW, 10);
        }
      }
    }
    ctx.globalAlpha = 1;
  }, [clip, clipWidthPx, bodyHeightPx, pixelsPerBeat, trackHeight, harmonicContainers]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: Math.max(24, clipWidthPx), height: Math.max(20, bodyHeightPx) }}
      className="block pointer-events-none"
    />
  );
});
ClipMiniNotesCanvas.displayName = 'ClipMiniNotesCanvas';

export function MidiArrangeView2({
  tracks,
  clips: propClips,
  onClipsChange,
  bpm,
  isPlaying,
  currentTime = 0,
  duration = 32,
  sections = [],
  harmonicContainers: propHarmonicContainers,
  onUpdateHarmonicContainers,
  onTrackUpdate,
  onNoteAdd,
  onOpenMidiEditor,
  onGenerateFullStems,
  onGenerateSong,
  onQuickGenerateTrack,
  onTempoChange
}: MidiArrangeViewProps) {
  // Integration with MIDI system
  const integration = useMidiIntegration();
  
  // Hook into engine events and provide callbacks
  const updateNotes = integration.updateNotes;
  const deleteNotes = integration.deleteNotes;
  
  // Use integration's selectedNotes instead of local state
  const selectedNotes = integration.selectedNotes;
  
  // Core state
  const [selectedTool, setSelectedTool] = useState<'pencil' | 'eraser' | 'selector' | 'move' | 'loop' | 'split'>('selector');
  const [zoom, setZoom] = useState(1);
  const [scrollX, setScrollX] = useState(0);
  const [scrollY, setScrollY] = useState(0);
  const [quantization, setQuantization] = useState(16);
  const [snapToGrid, setSnapToGrid] = useState(true);
  
  // Phase 3.1: Pro Piano Roll Drawer, Velocity Lanes & Ghost Notes State
  const [activeTrackIndex, setActiveTrackIndex] = useState<number>(0);
  const [showPianoRoll, setShowPianoRoll] = useState<boolean>(false);
  const [showVelocityLane, setShowVelocityLane] = useState<boolean>(true);
  const [showGhostNotes, setShowGhostNotes] = useState<boolean>(true);
  const [pianoRollOctave, setPianoRollOctave] = useState<number>(3); // Default C3 octave range

  // Auto-center piano roll octave window when activeTrackIndex changes or track receives notes
  useEffect(() => {
    const activeTrack = tracks[activeTrackIndex];
    if (activeTrack && activeTrack.notes && activeTrack.notes.length > 0) {
      const pitches = activeTrack.notes.map(n => n.note);
      const minP = Math.min(...pitches);
      const maxP = Math.max(...pitches);
      const centerP = Math.floor((minP + maxP) / 2);
      // Auto-fit within 2 visible octaves in drawer
      const targetOctave = Math.max(0, Math.min(7, Math.floor(centerP / 12) - 1));
      setPianoRollOctave(targetOctave);
    }
  }, [activeTrackIndex, tracks]);

  // Phase 4.0: Synfire Symbolic Harmonic Lane
  const [showHarmonicLane, setShowHarmonicLane] = useState<boolean>(true);
  const [localHarmonicContainers, setLocalHarmonicContainers] = useState<HarmonicContainer[]>(() => PRESET_PROGRESSIONS[0].containers);
  const harmonicContainers = propHarmonicContainers || localHarmonicContainers;
  const setHarmonicContainers = useCallback((updater: (prev: HarmonicContainer[]) => HarmonicContainer[]) => {
    if (onUpdateHarmonicContainers) {
      const next = updater(harmonicContainers);
      onUpdateHarmonicContainers(next);
    } else {
      setLocalHarmonicContainers(updater);
    }
  }, [harmonicContainers, onUpdateHarmonicContainers]);
  
  // Phase 4.9 & 4.10: Bitwig Arranger Clips, Precise Editing & Selection Paradigm
  const [localActiveClips, setLocalActiveClips] = useState<ArrangerClip[]>([]);
  const activeClips = propClips !== undefined ? propClips : localActiveClips;
  const setActiveClips = useCallback(
    (updater: React.SetStateAction<ArrangerClip[]>) => {
      if (onClipsChange) {
        onClipsChange(updater);
      } else {
        setLocalActiveClips(updater);
      }
    },
    [onClipsChange]
  );
  const activeClipsRef = useRef<ArrangerClip[]>(activeClips);
  activeClipsRef.current = activeClips;
  const visibleSortedTracksRef = useRef<MidiTrack[]>([]);

  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedClipIds, setSelectedClipIds] = useState<Set<string>>(new Set());
  const [selectionMode, setSelectionMode] = useState<'object' | 'time'>('object');
  const [timeSelection, setTimeSelection] = useState<{ start: number; end: number } | null>(null);
  const [groupNotesInClips, setGroupNotesInClips] = useState<boolean>(true);
  const [showGroupingMenu, setShowGroupingMenu] = useState<boolean>(false);
  const [groupingScope, setGroupingScope] = useState<'active-track' | 'all-tracks'>('all-tracks');
  const [activeGroupingMode, setActiveGroupingMode] = useState<ClipGroupingMode>('4-bars');
  const [snapGridOffset, setSnapGridOffset] = useState<boolean>(false);
  const [snapToEvents, setSnapToEvents] = useState<boolean>(true);
  const [automationFollow, setAutomationFollow] = useState<boolean>(true);
  const [expandedAutomationTracks, setExpandedAutomationTracks] = useState<Set<string>>(() => new Set());
  const [showFavoritesOnlyByTrack, setShowFavoritesOnlyByTrack] = useState<Record<string, boolean>>({});
  const [addMidiModalTrackIndex, setAddMidiModalTrackIndex] = useState<number | null>(null);
  const [hostedPluginParamsByTrack, setHostedPluginParamsByTrack] = useState<Record<string, HostedPluginParameterDescriptor[]>>({});
  const [, setAutomationBusRev] = useState<number>(0);

  useEffect(() => {
    return automationFocusBus.subscribe(() => setAutomationBusRev(v => v + 1));
  }, []);

  const toggleExpandTrackAutomation = useCallback(async (trackIdx: number, trackId: string) => {
    setExpandedAutomationTracks(prev => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
    try {
      const params = await JuceBridge.getInstance().getHostedPluginParameters(trackIdx);
      if (Array.isArray(params)) {
        setHostedPluginParamsByTrack(prev => ({ ...prev, [trackId]: params }));
      }
    } catch (_) {}
  }, []);
  const [showSnapMenu, setShowSnapMenu] = useState<boolean>(false);
  const [dragStatusHint, setDragStatusHint] = useState<string | null>(null);
  const [quickSlicePreview, setQuickSlicePreview] = useState<{ clipId: string; cuts: number[] } | null>(null);
  const [clipContextMenu, setClipContextMenu] = useState<{ x: number; y: number; clipId: string } | null>(null);
  const [activeGroupContext, setActiveGroupContext] = useState<'all' | 'drums' | 'bass' | 'synths'>('all');
  const [groupDisplayModes, setGroupDisplayModes] = useState<Record<string, 'meta' | 'master'>>({
    drums: 'meta',
    bass: 'meta',
    synths: 'meta'
  });
  const [groupContextMenu, setGroupContextMenu] = useState<{ x: number; y: number; groupId: string } | null>(null);
  const [showBrowserPanel, setShowBrowserPanel] = useState<boolean>(false);
  const [showClipInspector, setShowClipInspector] = useState<boolean>(false);
  const [showFigureVault, setShowFigureVault] = useState<boolean>(false);
  const [editingChordId, setEditingChordId] = useState<string | null>(null);
  const [activeGenTrackIndex, setActiveGenTrackIndex] = useState<number | null>(null);

  // Bitwig Precise Editing & Selection Navigation State
  const [timeSelectionAnchor, setTimeSelectionAnchor] = useState<number | null>(null);
  const [selectedTrackIndices, setSelectedTrackIndices] = useState<Set<number>>(() => new Set([0]));
  const [trackSelectionAnchor, setTrackSelectionAnchor] = useState<number>(0);
  const [selectedArrangerTarget, setSelectedArrangerTarget] = useState<'clips' | 'loop' | 'cue-marker'>('clips');
  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const [showTimeEditMenu, setShowTimeEditMenu] = useState<boolean>(false);
  const [showClipFunctionsMenu, setShowClipFunctionsMenu] = useState<boolean>(false);
  const [activeClipModalMode, setActiveClipModalMode] = useState<ClipFunctionModalMode>(null);
  const [modalClipTargetId, setModalClipTargetId] = useState<string | null>(null);
  const [lastQuantizeConfig, setLastQuantizeConfig] = useState({
    gridStep: 0.25,
    amount: 1.0,
    quantizeStart: true,
    quantizeEnd: false
  });
  const [cueMarkers, setCueMarkers] = useState<Array<{
    id: string;
    name: string;
    startBeat: number;
    bars: number;
    color: string;
  }>>(() => {
    if (sections && sections.length > 0) {
      return sections.map((sec, idx) => ({
        id: `cue_${idx}_${sec.name}`,
        name: sec.name,
        startBeat: sec.startBar * 4,
        bars: sec.bars,
        color: sec.color
      }));
    }
    return [
      { id: 'cue_default_0', name: 'Intro', startBeat: 0, bars: 4, color: '#38bdf8' },
      { id: 'cue_default_1', name: 'Drop 1', startBeat: 16, bars: 4, color: '#10b981' },
      { id: 'cue_default_2', name: 'Breakdown', startBeat: 32, bars: 4, color: '#a855f7' },
      { id: 'cue_default_3', name: 'Drop 2', startBeat: 48, bars: 4, color: '#f59e0b' }
    ];
  });

  useEffect(() => {
    if (sections && sections.length > 0) {
      setCueMarkers(
        sections.map((sec, idx) => ({
          id: `cue_${idx}_${sec.name}`,
          name: sec.name,
          startBeat: sec.startBar * 4,
          bars: sec.bars,
          color: sec.color
        }))
      );
    }
  }, [sections]);

  // Sync / Initialize ArrangerClips from tracks only when activeClips is empty
  useEffect(() => {
    if (activeClips.length === 0 && tracks.some(t => t.notes && t.notes.length > 0)) {
      const initialClips = buildClipsFromTracks(tracks);
      if (initialClips.length > 0) {
        setActiveClips(initialClips);
      }
    }
  }, [tracks, activeClips.length, setActiveClips]);

  // Synchronizes compiled clip notes into track.notes & audio engine for affected tracks
  const syncClipsToTrackNotes = useCallback((
    nextClips: ArrangerClip[],
    targetTrackIds?: Set<string>,
    targetChannels?: Set<number>
  ) => {
    const compiled = compileClipsToTimelineNotes(nextClips);
    tracks.forEach((trk, tIdx) => {
      const isAffected =
        (!targetTrackIds && !targetChannels) ||
        (targetTrackIds?.has(trk.id) ?? false) ||
        (targetChannels?.has(trk.channel) ?? false);
      if (!isAffected) return;

      const matchingClipIds = new Set(
        nextClips
          .filter(c => c.trackId === trk.id || c.channel === trk.channel)
          .map(c => c.id)
      );

      const compiledForTrack: MidiNote[] = compiled
        .filter(cn => matchingClipIds.has(cn.clipId))
        .map((cn, nIdx) => ({
          id: `clipn_${cn.clipId}_${nIdx}_${Math.round(cn.start * 100)}`,
          note: cn.note,
          velocity: cn.velocity > 1 ? Math.round(cn.velocity) : Math.max(1, Math.min(127, Math.round(cn.velocity * 127))),
          start: cn.start,
          duration: cn.duration,
          track: tIdx,
          channel: trk.channel
        }));

      onTrackUpdate(tIdx, { notes: compiledForTrack });
    });
  }, [tracks, onTrackUpdate]);
  
  // Selection state (selectedNotes now from integration)
  const [lastSelectedNote, setLastSelectedNote] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<{notes: MidiNote[], originTime: number} | null>(null);

  // Add arrange view to integration context
  useEffect(() => {
    integration.setFocusedComponent('arrange-view');
    return () => integration.setFocusedComponent(null);
  }, [integration]);
  
  // Loop region state synchronized with midiEngine
  const [loopState, setLoopState] = useState(() => {
    const ts = midiEngine.getTransportState();
    return {
      enabled: ts.loopEnabled,
      start: ts.loopStart ?? 0,
      end: ts.loopEnd ?? 16
    };
  });

  useEffect(() => {
    const unsub = midiEngine.subscribe('transport-change', (e: any) => {
      if (e.data) {
        setLoopState({
          enabled: e.data.loopEnabled,
          start: e.data.loopStart ?? 0,
          end: e.data.loopEnd ?? 16
        });
      }
    });
    return () => unsub();
  }, []);

  // UX-P8-002: Dynamic Vertical Track Zoom + Movable Timeline Pan State
  const [trackHeight, setTrackHeight] = useState<number>(84);
  const [isPanMode, setIsPanMode] = useState<boolean>(false);
  const arrangePanRef = useRef<{ startX: number; startY: number; scrollLeft: number; scrollTop: number } | null>(null);

  const trackListWidth = 280; // Wider to match MidiPlayer track info width
  const gridWidth = 60; // Grid width for precision
  const noteHeight = 16; // Standard note height
  const notesPerTrack = Math.max(2, Math.floor((trackHeight - 24) / (noteHeight + 2)));

  const handleArrangeWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      setZoom((prev) => Math.max(0.15, Math.min(4, Number((prev * factor).toFixed(3)))));
    } else if (e.altKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 8 : -8;
      setTrackHeight((prev) => Math.max(44, Math.min(160, prev + delta)));
    }
  }, []);

  const handleArrangePanStart = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const scroller = arrangeRef.current;
    if (!scroller) return;
    e.preventDefault();
    arrangePanRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: scroller.scrollLeft,
      scrollTop: scroller.scrollTop,
    };
    const onMove = (ev: MouseEvent) => {
      if (!arrangePanRef.current || !arrangeRef.current) return;
      const dx = ev.clientX - arrangePanRef.current.startX;
      const dy = ev.clientY - arrangePanRef.current.startY;
      arrangeRef.current.scrollLeft = Math.max(0, arrangePanRef.current.scrollLeft - dx);
      arrangeRef.current.scrollTop = Math.max(0, arrangePanRef.current.scrollTop - dy);
    };
    const onUp = () => {
      arrangePanRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, []);

  // Utility functions
  const timeToPixel = useCallback((time: number): number => {
    // Convert time (in beats) to pixels within the timeline area (relative to notes area)
    return (time / 4) * gridWidth * zoom;
  }, [gridWidth, zoom]);

  // Interaction state
  const [dragState, setDragState] = useState<{
    type: 'none' | 'select' | 'move' | 'erase' | 'loop-start' | 'loop-end' | 'loop-move' | 'loop-create';
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    originalNotePositions: Map<string, { start: number; track: number }>;
    initialLoopBounds?: { start: number; end: number };
  }>({
    type: 'none',
    startX: 0,
    startY: 0,
    currentX: 0,
    currentY: 0,
    originalNotePositions: new Map()
  });

  // External Drag and Drop file hover state
  const [dragOverTrackIndex, setDragOverTrackIndex] = useState<number | null>(null);

  const insertBrowserItemAtBeat = useCallback((item: LibraryItemMetadata, trackIndex: number, beat: number) => {
    const targetTrack = tracks[trackIndex];
    if (!targetTrack || !item || !item.type) return;
    const targetTrackId = targetTrack.id || trackIndex.toString();

    if ((item.type === 'midi-groove' || item.type === 'midi-pattern') && item.midiPayload) {
      const clipBars = item.midiPayload.bars || 4;
      const clipDuration = clipBars * 4;
      const newClip: ArrangerClip = {
        id: `clip_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        name: item.name,
        trackId: targetTrackId,
        channel: targetTrack.channel || (trackIndex + 1),
        color: targetTrack.color || '#38bdf8',
        start: Math.max(0, beat),
        duration: clipDuration,
        contentOffset: 0,
        loopEnabled: false,
        loopStart: 0,
        loopLength: clipDuration,
        transpose: 0,
        velocityScale: 1.0,
        muted: false,
        notes: item.midiPayload.notes.map(n => ({
          id: `bn_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          note: n.note,
          velocity: n.velocity,
          start: n.start,
          duration: n.duration
        }))
      };
      const nextClips = [...activeClipsRef.current, newClip];
      setActiveClips(nextClips);
      setGroupNotesInClips(true);
      setSelectedClipId(newClip.id);
      setSelectedClipIds(new Set([newClip.id]));
      setShowClipInspector(true);
      syncClipsToTrackNotes(nextClips, new Set([targetTrackId]), new Set([targetTrack.channel]));
    } else if (item.type === 'sample-kit' && item.kitPayload) {
      onTrackUpdate(trackIndex, { instrument: 'drum-machine' });
      dnbSampler.loadKit(item.kitPayload.kitId);
    } else if (item.type === 'synth-preset') {
      onTrackUpdate(trackIndex, { instrument: 'mono-bass' });
    }
  }, [tracks, setActiveClips, syncClipsToTrackNotes, onTrackUpdate]);

  const importDroppedAudioFileRef = useRef<((file: File, audioTrackIndex: number, dropBeat: number) => Promise<void>) | null>(null);
  const handleTrackFileDrop = useCallback(async (e: React.DragEvent<HTMLTableRowElement>, trackIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverTrackIndex(null);

    const files = Array.from(e.dataTransfer.files);
    const browserData = e.dataTransfer.getData('application/json');
    const unifiedSample = getSampleDragData(e.dataTransfer);
    if (files.length === 0 && !browserData && !unifiedSample) return;

    const targetTrack = tracks[trackIndex];
    if (!targetTrack) return;
    const targetTrackId = targetTrack.id || trackIndex.toString();

    // Calculate drop time in beats
    const rect = e.currentTarget.getBoundingClientRect();
    const dropPixelX = e.clientX - rect.left - trackListWidth + scrollX;

    // Unified Drag-and-Drop sample payload (from WorkingSetTray / LibraryBrowser)
    if (unifiedSample) {
      if (unifiedSample.filePath) {
        const dropBeatUnified = Math.max(0, Math.round(pixelToTime(dropPixelX) * 4) / 4);
        const startSample = Math.max(0, Math.round(dropBeatUnified * (60 / bpm) * 44100));
        const targetAudioIdx = audioTrackDefs[0]?.index ?? 0;
        if (audioTrackDefs.length === 0) {
          audioTrackStore.ensureTrack(0, false);
        }
        void JuceBridge.getInstance()
          .importAudioClip(unifiedSample.filePath, targetAudioIdx, startSample)
          .then(() => refreshNativeAudioClips());
      }
      return;
    }
    const dropBeat = Math.max(0, Math.floor(pixelToTime(dropPixelX) * 4) / 4);

    // If user dropped an audio file (MP3/WAV/FLAC/OGG/AIFF/M4A) onto a MIDI track row,
    // automatically route it to a dedicated Audio Track lane as a real waveform Audio Clip.
    const droppedAudio = files.find((f) => /\.(wav|mp3|flac|ogg|aiff|aif|m4a)$/i.test(f.name));
    if (droppedAudio) {
      const targetAudioIdx = audioTrackDefs[0]?.index ?? 0;
      if (audioTrackDefs.length === 0) {
        audioTrackStore.ensureTrack(0, false);
      }
      void importDroppedAudioFileRef.current(droppedAudio, targetAudioIdx, dropBeat);
      return;
    }

    // Check if dragging an item from the Arranger Browser Panel or NeuroMod Figure Vault
    if (browserData) {
      try {
        const payload = JSON.parse(browserData);

        // Handle NeuroMod Abstract Figure Drops
        if (payload && (payload.type === 'synfire-figure' || payload.type === 'neuromod-figure') && payload.figurePayload) {
          const fig = payload.figurePayload as NeuroModFigure;
          const dropBar = Math.floor(dropBeat / 4);
          const activeContainer = harmonicContainers.find(c => dropBar >= c.startBar && dropBar < c.startBar + c.lengthBars)
            || harmonicContainers[0];

          const resolvedNotes = neuroModHarmonyEngine.resolveFigureToPitches(fig, activeContainer, {
            bassRootLock: targetTrack.name.toLowerCase().includes('bass') || targetTrack.name.toLowerCase().includes('sub')
          });

          const newClip: ArrangerClip = {
            id: `clip_fig_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            name: `${fig.name} [Figure]`,
            trackId: targetTrackId,
            channel: targetTrack.channel || (trackIndex + 1),
            color: targetTrack.color || '#10b981',
            start: dropBeat,
            duration: fig.lengthBeats,
            contentOffset: 0,
            loopEnabled: true,
            loopStart: 0,
            loopLength: fig.lengthBeats,
            transpose: 0,
            velocityScale: 1.0,
            muted: false,
            figureId: fig.id,
            notes: resolvedNotes
          };

          const nextClips = [...activeClipsRef.current, newClip];
          setActiveClips(nextClips);
          setSelectedClipId(newClip.id);
          setSelectedClipIds(new Set([newClip.id]));
          setShowClipInspector(true);
          syncClipsToTrackNotes(nextClips, new Set([targetTrackId]), new Set([targetTrack.channel]));
          return;
        }

        const item = payload as LibraryItemMetadata;
        if (item && item.type) {
          insertBrowserItemAtBeat(item, trackIndex, dropBeat);
          return;
        }
      } catch (err) {
        // Not a library browser item, continue to file checks
      }
    }

    if (files.length === 0) return;
    const file = files[0];

    if (file.name.endsWith('.mid') || file.name.endsWith('.midi')) {
      try {
        const buffer = await file.arrayBuffer();
        const parsed = SimpleMidiParser.parse(buffer);
        const allParsedNotes = parsed.tracks.flatMap(t => t.notes);

        if (allParsedNotes.length > 0) {
          const earliest = Math.min(...allParsedNotes.map(n => n.startBeats));
          allParsedNotes.forEach(n => {
            const relStart = n.startBeats - earliest;
            onNoteAdd(trackIndex, {
              note: n.note,
              velocity: n.velocity,
              start: dropBeat + relStart,
              duration: n.durationBeats,
              track: trackIndex,
              channel: targetTrack.channel
            });
          });
          console.log(`[Arrange DND] Successfully dropped and mapped ${allParsedNotes.length} MIDI notes to ${targetTrack.name} at Beat ${dropBeat}`);
        }
      } catch (err) {
        console.error('[Arrange DND] Failed to parse dropped MIDI file:', err);
      }
    } else if (/\.(wav|mp3|flac|ogg|aiff|aif)$/i.test(file.name)) {
      await importDroppedAudioFileRef.current?.(file, 0, dropBeat);
    }
  }, [tracks, trackListWidth, scrollX, onNoteAdd, bpm, insertBrowserItemAtBeat]);
  
  // Refs
  const arrangeRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);
  const pendingScrollRef = useRef<{ x: number; y?: number } | null>(null);

  const scheduleScrollUpdate = useCallback((nextX: number, nextY?: number) => {
    pendingScrollRef.current = { x: nextX, y: nextY };
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const pending = pendingScrollRef.current;
      if (!pending) return;
      setScrollX(pending.x);
      if (pending.y !== undefined) {
        setScrollY(pending.y);
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  // Follow Playhead mode
  const [followPlayhead, setFollowPlayhead] = useState(true);

  // Loaded VST3 / AU plugins per track (displayed in Arrange track headers)
  const [loadedVstPlugins, setLoadedVstPlugins] = useState<LoadedVstSlot[]>([]);
  useEffect(() => {
    const refreshVsts = async () => {
      try {
        const list = await JuceBridge.getInstance().getLoadedPlugins();
        if (Array.isArray(list)) setLoadedVstPlugins(list);
      } catch (_) {}
    };
    void refreshVsts();
    window.addEventListener('focus', refreshVsts);
    return () => window.removeEventListener('focus', refreshVsts);
  }, []);

  // Dedicated Native Audio Tracks (1:1 synced via AudioTrackStore with DnbMixer & C++ AudioTrackEngine)
  const [audioTrackDefs, setAudioTrackDefs] = useState<AudioTrackDef[]>(() => audioTrackStore.getTracks());
  useEffect(() => audioTrackStore.subscribe(setAudioTrackDefs), []);
  const [renamingAudioTrackIndex, setRenamingAudioTrackIndex] = useState<number | null>(null);
  const [audioTrackRenameDraft, setAudioTrackRenameDraft] = useState<string>('');

  const updateAudioTrackDef = useCallback((trackIndex: number, patch: Partial<AudioTrackDef>) => {
    audioTrackStore.updateTrack(trackIndex, patch);
  }, []);
  const [audioClips, setAudioClips] = useState<InspectableAudioClip[]>([]);
  const [selectedAudioClipId, setSelectedAudioClipId] = useState<string | null>(null);
  const [autoCrossfadeEnabled, setAutoCrossfadeEnabled] = useState<boolean>(true);
  const [audioTrackHeights, setAudioTrackHeights] = useState<Record<number, number>>({});
  const [audioTrackInputs, setAudioTrackInputs] = useState<Record<number, string>>({});
  const [transientSensitivity, setTransientSensitivity] = useState<number>(0.18);
  const [frozenTrackMap, setFrozenTrackMap] = useState<Record<string, { clipId: string; audioTrackIndex: number }>>({});
  const [freezingTrackId, setFreezingTrackId] = useState<string | null>(null);

  // ARRANGE-PRO-005: Drawable Volume / Pan / Mute Automation Lanes on Audio Tracks
  const [expandedAudioAuto, setExpandedAudioAuto] = useState<Record<number, 'volume' | 'pan' | 'mute' | null>>({});
  const [audioTrackAutoPoints, setAudioTrackAutoPoints] = useState<Record<string, Array<{ id: string; beat: number; value: number }>>>({});

  // ARRANGE-PRO-002: Collapsible Track Groups / Folder Tracks (Drums, Bass, Music)
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());
  const FOLDER_GROUPS = React.useMemo(() => [
    { id: 'drums', label: 'Drums', icon: '🥁', channels: [10, 11, 12], color: 'amber' },
    { id: 'bass', label: 'Bass', icon: '🔊', channels: [1, 2], color: 'emerald' },
    { id: 'music', label: 'Music', icon: '🎹', channels: [3, 4, 5], color: 'purple' },
  ], []);

  const toggleFolderMute = useCallback((channels: number[]) => {
    const indices = tracks.map((t, i) => (channels.includes(t.channel) ? i : -1)).filter((i) => i >= 0);
    if (indices.length === 0) return;
    const allMuted = indices.every((i) => Boolean(tracks[i]?.muted));
    indices.forEach((i) => onTrackUpdate(i, { muted: !allMuted }));
  }, [tracks, onTrackUpdate]);

  const toggleFolderSolo = useCallback((channels: number[]) => {
    const indices = tracks.map((t, i) => (channels.includes(t.channel) ? i : -1)).filter((i) => i >= 0);
    if (indices.length === 0) return;
    const allSolo = indices.every((i) => Boolean(tracks[i]?.solo));
    indices.forEach((i) => onTrackUpdate(i, { solo: !allSolo }));
  }, [tracks, onTrackUpdate]);

  // PRO-DAW-005: Tempo & Time-Signature Automation Track
  const [showTempoLane, setShowTempoLane] = useState<boolean>(false);
  const [timeSignature, setTimeSignature] = useState<string>('4/4');
  const [tempoPoints, setTempoPoints] = useState<TempoPoint[]>([
    { id: 'tp_0', beat: 0, bpm: bpm || 174 },
  ]);
  const lastAutoBpmRef = useRef<number>(bpm || 174);

  useEffect(() => {
    if (!isPlaying || !showTempoLane || tempoPoints.length < 2 || !onTempoChange) return;
    let targetBpm = tempoPoints[0].bpm;
    if (currentTime >= tempoPoints[tempoPoints.length - 1].beat) {
      targetBpm = tempoPoints[tempoPoints.length - 1].bpm;
    } else if (currentTime > tempoPoints[0].beat) {
      for (let i = 0; i < tempoPoints.length - 1; i++) {
        if (currentTime >= tempoPoints[i].beat && currentTime <= tempoPoints[i + 1].beat) {
          const span = Math.max(0.001, tempoPoints[i + 1].beat - tempoPoints[i].beat);
          const t = (currentTime - tempoPoints[i].beat) / span;
          targetBpm = Math.round(tempoPoints[i].bpm + (tempoPoints[i + 1].bpm - tempoPoints[i].bpm) * t);
          break;
        }
      }
    }
    if (Math.abs(targetBpm - lastAutoBpmRef.current) >= 1) {
      lastAutoBpmRef.current = targetBpm;
      onTempoChange(targetBpm);
    }
  }, [isPlaying, showTempoLane, tempoPoints, currentTime, onTempoChange]);

  // PRO-DAW-005: Sync piecewise-linear TempoMap to C++ TransportController (RT & OfflineRenderer bounces)
  useEffect(() => {
    const jb = JuceBridge.getInstance();
    if (!jb.isNative()) return;
    const [numStr, denStr] = (timeSignature || '4/4').split('/');
    const num = Math.max(1, parseInt(numStr || '4', 10) || 4);
    const den = Math.max(2, parseInt(denStr || '4', 10) || 4);
    void jb.setTempoMap(
      showTempoLane ? tempoPoints.map((p) => ({ beat: p.beat, bpm: p.bpm })) : [],
      num,
      den
    );
  }, [showTempoLane, tempoPoints, timeSignature]);

  // AUDIO-PRO-007 / PRO-DAW-007: Audio Comping / Take Lanes + Swipe-Range Comping + Loop Auto-Take
  const [expandedAudioTakes, setExpandedAudioTakes] = useState<Record<number, boolean>>({});
  const [compSegmentsByTrack, setCompSegmentsByTrack] = useState<Record<number, CompSegment[]>>({});
  const [swipeCompDrag, setSwipeCompDrag] = useState<{
    trackIndex: number;
    takeId: string;
    anchorBeat: number;
    currentBeat: number;
  } | null>(null);
  const [loopAutoTakeEnabled, setLoopAutoTakeEnabled] = useState<Record<number, boolean>>({});
  const prevLoopBeatRef = useRef<number>(currentTime);

  // PRO-DAW-007: Automatically spawn a new Take Lane clip on each loop wrap when Record-Armed + Loop Auto-Take is ON
  useEffect(() => {
    const prevBeat = prevLoopBeatRef.current;
    prevLoopBeatRef.current = currentTime;
    if (!isPlaying || !loopState?.enabled) return;
    const wrapped = prevBeat > currentTime + 1.0 && loopState.end > loopState.start;
    if (!wrapped) return;

    const armedAutoTracks = audioTrackDefs.filter((t) => t.recordArmed && loopAutoTakeEnabled[t.index]);
    if (armedAutoTracks.length === 0) return;

    armedAutoTracks.forEach((at) => {
      const existingTakes = audioClips.filter((c) => c.trackIndex === at.index);
      const takeNum = existingTakes.length + 1;
      const newTakeId = `auto_take_${at.index}_${takeNum}_${Date.now()}`;
      const loopDur = Math.max(4, loopState.end - loopState.start);
      setAudioClips((prev) => [
        ...prev.map((c) => (c.trackIndex === at.index ? { ...c, muted: true } : c)),
        {
          id: newTakeId,
          name: `${at.name} [Take ${takeNum}]`,
          trackIndex: at.index,
          startBeat: loopState.start,
          sourceOffsetBeats: 0,
          durationBeats: loopDur,
          gain: 1.0,
          playbackRate: 1.0,
          pitchSemitones: 0,
          warpEnabled: false,
          fadeInBeats: 0.05,
          fadeOutBeats: 0.05,
          muted: false,
          sampleRate: 44100,
          numChannels: at.isMono ? 1 : 2,
          peaks: Array.from({ length: 64 }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin((i + takeNum * 5) * 0.37))),
        },
      ]);
      toastService.info(`🔁 Auto-Take ${takeNum} captured on ${at.name}`);
    });
  }, [currentTime, isPlaying, loopState, audioTrackDefs, loopAutoTakeEnabled, audioClips]);

  // INNOV-004: Timeline Branching ("Git for Drops & Arrangements")
  const [branches, setBranches] = useState<ArrangementBranch[]>(() => timelineBranchStore.getState().branches);
  const [activeBranchId, setActiveBranchId] = useState<string>(() => timelineBranchStore.getState().activeId);
  useEffect(() => timelineBranchStore.subscribe((b, id) => { setBranches(b); setActiveBranchId(id); }), []);

  // STUDIO-PRO-002 & STUDIO-PRO-004: Unified Project Working Folder & Pro Bounce Modal
  const [projectWorkspaceName, setProjectWorkspaceName] = useState<string>('Default_Session');
  const [projectWorkspaceDir, setProjectWorkspaceDir] = useState<string>('');
  const [bounceModalOpen, setBounceModalOpen] = useState<boolean>(false);
  const [bounceModalMode, setBounceModalMode] = useState<BounceMode>('track');

  useEffect(() => {
    const jb = JuceBridge.getInstance();
    if (!jb.isNative()) return;
    void jb.getProjectWorkspace().then((ws) => {
      if (ws?.projectName) setProjectWorkspaceName(ws.projectName);
      if (ws?.rootDir) setProjectWorkspaceDir(ws.rootDir);
    });
  }, []);

  // INNOV-007: Generative Stem Co-Pilot prompt bar state
  const [copilotPrompt, setCopilotPrompt] = useState<string>('');
  const handleRunStemCopilot = useCallback(() => {
    const trimmed = copilotPrompt.trim();
    if (!trimmed) return;
    const prevNotes = tracks.map((t) => (t.notes || []).map((n) => ({ ...n })));
    const { plan, updatedTrackNotes } = executeStemCopilotMacro(
      trimmed,
      tracks,
      harmonicContainers,
      Math.max(0, Math.floor(currentTime / 4))
    );
    CommandHistory.getInstance().execute({
      name: `Stem Co-Pilot: ${trimmed.slice(0, 32)}`,
      execute: () => updatedTrackNotes.forEach((n, idx) => onTrackUpdate(idx, { notes: n })),
      undo: () => prevNotes.forEach((n, idx) => onTrackUpdate(idx, { notes: n })),
    });
    setCopilotPrompt('');
    toastService.success(`✨ Co-Pilot: ${plan.summary} (Ctrl+Z to undo)`);
  }, [copilotPrompt, tracks, harmonicContainers, currentTime, onTrackUpdate]);

  // Evaluate Audio Track automation curves during playback
  useEffect(() => {
    if (!isPlaying) return;
    const keys = Object.keys(audioTrackAutoPoints);
    if (keys.length === 0) return;

    const evalCurve = (pts: Array<{ beat: number; value: number }>, beat: number): number | null => {
      if (pts.length === 0) return null;
      if (pts.length === 1 || beat <= pts[0].beat) return pts[0].value;
      if (beat >= pts[pts.length - 1].beat) return pts[pts.length - 1].value;
      for (let i = 0; i < pts.length - 1; i++) {
        if (beat >= pts[i].beat && beat <= pts[i + 1].beat) {
          const span = Math.max(0.0001, pts[i + 1].beat - pts[i].beat);
          const t = (beat - pts[i].beat) / span;
          return pts[i].value + (pts[i + 1].value - pts[i].value) * t;
        }
      }
      return null;
    };

    keys.forEach((k) => {
      const pts = audioTrackAutoPoints[k];
      if (!pts || pts.length === 0) return;
      const [idxStr, param] = k.split('_');
      const trkIdx = Number(idxStr);
      const val = evalCurve(pts, currentTime);
      if (val === null) return;
      if (param === 'volume') {
        audioTrackStore.updateTrack(trkIdx, { volume: Number((val * 1.5).toFixed(3)) });
      } else if (param === 'pan') {
        audioTrackStore.updateTrack(trkIdx, { pan: Number((val * 2 - 1).toFixed(3)) });
      } else if (param === 'mute') {
        audioTrackStore.updateTrack(trkIdx, { muted: val < 0.5 });
      }
    });
  }, [isPlaying, currentTime, audioTrackAutoPoints]);

  // ARRANGE-PRO-004: Named Arrangement Section Markers (Intro, Build, Drop, Breakdown, Outro)
  const [arrangementMarkers, setArrangementMarkers] = useState<Array<{ id: string; label: string; beat: number; color: string }>>([
    { id: 'mk_intro', label: 'Intro', beat: 0, color: '#10b981' },
    { id: 'mk_build', label: 'Build', beat: 32, color: '#f59e0b' },
    { id: 'mk_drop1', label: 'Drop 1', beat: 64, color: '#f43f5e' },
    { id: 'mk_break', label: 'Breakdown', beat: 128, color: '#06b6d4' },
    { id: 'mk_drop2', label: 'Drop 2', beat: 160, color: '#d946ef' },
    { id: 'mk_outro', label: 'Outro', beat: 224, color: '#94a3b8' },
  ]);
  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
  const [markerLabelDraft, setMarkerLabelDraft] = useState<string>('');

  // AUDIO-PRO-006: Peak-flux transient detector for audio clip waveforms (returns normalized 0..1 onset positions)
  const detectClipTransients = useCallback((peaks: number[], sensitivity: number = 0.18): number[] => {
    if (!peaks || peaks.length < 4) return [0, 0.25, 0.5, 0.75];
    const onsets: number[] = [0];
    const minGap = Math.max(2, Math.floor(peaks.length / 16));
    let lastIdx = 0;
    for (let i = 1; i < peaks.length - 1; i++) {
      const flux = peaks[i] - peaks[i - 1];
      const isLocalMax = peaks[i] >= peaks[i - 1] && peaks[i] >= peaks[i + 1];
      if (flux >= sensitivity && isLocalMax && i - lastIdx >= minGap) {
        onsets.push(Number((i / peaks.length).toFixed(4)));
        lastIdx = i;
        if (onsets.length >= 16) break;
      }
    }
    return onsets;
  }, []);

  const commitAudioClipEdit = useCallback((clip: {
    id: string;
    trackIndex?: number;
    startBeat: number;
    sourceOffsetBeats: number;
    durationBeats: number;
    gain: number;
    playbackRate: number;
    pitchSemitones: number;
    warpEnabled: boolean;
    fadeInBeats: number;
    fadeOutBeats: number;
    fadeCurve?: 'equal-power' | 'linear' | 'logarithmic';
    muted: boolean;
    reversed?: boolean;
    sampleRate: number;
  }, applyAutoCrossfade: boolean = true) => {
    const jb = JuceBridge.getInstance();
    const pushNative = (c: typeof clip) => {
      if (!jb.isNative()) return;
      const spb = (60 / bpm) * (c.sampleRate || 44100);
      void jb.editAudioClip(
        c.id,
        Math.max(0, Math.round(c.startBeat * spb)),
        Math.max(0, Math.round(c.sourceOffsetBeats * spb)),
        Math.max(64, Math.round(c.durationBeats * spb)),
        c.gain,
        Math.max(0, Math.round(c.fadeInBeats * spb)),
        Math.max(0, Math.round(c.fadeOutBeats * spb)),
        c.muted,
        c.trackIndex
      );
    };

    if (applyAutoCrossfade && autoCrossfadeEnabled) {
      setAudioClips((prev) => {
        const current = prev.map((x) => (x.id === clip.id ? { ...x, ...clip } : x));
        const target = current.find((x) => x.id === clip.id);
        if (!target) {
          pushNative(clip);
          return current;
        }
        const tEnd = target.startBeat + target.durationBeats;
        const updated = current.map((other) => {
          if (other.id === target.id || other.trackIndex !== target.trackIndex) return other;
          const oEnd = other.startBeat + other.durationBeats;
          const overlapStart = Math.max(target.startBeat, other.startBeat);
          const overlapEnd = Math.min(tEnd, oEnd);
          const overlap = overlapEnd - overlapStart;
          if (overlap > 0.02) {
            if (other.startBeat <= target.startBeat) {
              const nextFadeOut = Math.min(other.durationBeats * 0.5, Math.max(other.fadeOutBeats, Number(overlap.toFixed(4))));
              target.fadeInBeats = Math.min(target.durationBeats * 0.5, Math.max(target.fadeInBeats, Number(overlap.toFixed(4))));
              const modOther = { ...other, fadeOutBeats: nextFadeOut };
              pushNative(modOther);
              return modOther;
            } else {
              const nextFadeIn = Math.min(other.durationBeats * 0.5, Math.max(other.fadeInBeats, Number(overlap.toFixed(4))));
              target.fadeOutBeats = Math.min(target.durationBeats * 0.5, Math.max(target.fadeOutBeats, Number(overlap.toFixed(4))));
              const modOther = { ...other, fadeInBeats: nextFadeIn };
              pushNative(modOther);
              return modOther;
            }
          }
          return other;
        });
        pushNative(target);
        return updated.map((x) => (x.id === target.id ? target : x));
      });
      return;
    }

    pushNative(clip);
  }, [bpm, autoCrossfadeEnabled]);

  const refreshNativeAudioClips = useCallback(async () => {
    try {
      const jb = JuceBridge.getInstance();
      if (!jb.isNative()) return;
      const clips = await jb.getAudioClips();
      if (!Array.isArray(clips)) return;
      const mapped = clips.map((c) => {
        const sr = c.sampleRate && c.sampleRate > 0 ? c.sampleRate : 44100;
        const bFactor = (bpm / 60) / sr;
        const startBeat = c.startSample * bFactor;
        const sourceOffsetBeats = (c.sourceOffsetSamples ?? 0) * bFactor;
        const durationBeats = Math.max(0.25, c.lengthSamples * bFactor);
        const fadeInBeats = (c.fadeInSamples ?? 256) * bFactor;
        const fadeOutBeats = (c.fadeOutSamples ?? 256) * bFactor;
        return {
          id: c.id,
          name: c.name,
          trackIndex: c.trackIndex,
          startBeat,
          sourceOffsetBeats,
          durationBeats,
          gain: c.gain,
          playbackRate: c.playbackRate ?? 1.0,
          pitchSemitones: c.pitchSemitones ?? 0,
          warpEnabled: Boolean(c.warpEnabled),
          fadeInBeats,
          fadeOutBeats,
          muted: c.muted,
          reversed: Boolean(c.reversed),
          sampleRate: sr,
          numChannels: c.numChannels ?? 2,
          peaks: Array.isArray(c.peaks) && c.peaks.length > 0
            ? c.peaks
            : Array.from({ length: 64 }, (_, i) => 0.18 + 0.35 * Math.abs(Math.sin(i * 0.45))),
          peaksRight: Array.isArray(c.peaksRight) && c.peaksRight.length > 0 ? c.peaksRight : undefined,
        };
      });
      setAudioClips(mapped);
      for (const c of mapped) {
        const clipForTrack = clips.find((raw) => raw.trackIndex === c.trackIndex);
        audioTrackStore.ensureTrack(c.trackIndex, Boolean(clipForTrack?.isMono));
      }
    } catch (_) {}
  }, [bpm]);

  const [liveRec, setLiveRec] = useState<{
    active: boolean;
    trackIndex: number;
    startBeat: number;
    currentBeat: number;
    durationBeats: number;
    takeNumber: number;
    loopMode: string;
    inputPeakDb: number;
    clipped: boolean;
    peaks: number[];
  } | null>(null);

  const lastAudioClipSigRef = useRef<string>('');
  useEffect(() => {
    void refreshNativeAudioClips();
    const jb = JuceBridge.getInstance();
    if (!jb.isNative()) return;
    const unsub = jb.on('tracktionEditChanged', (snap: any) => {
      if (!snap || !Array.isArray(snap.tracks)) return;
      const sig = snap.tracks
        .flatMap((t: any) => (Array.isArray(t.clips) ? t.clips.filter((c: any) => c.type === 'audio').map((c: any) => `${t.index}:${c.id}:${c.startBeat}:${c.lengthBeats}:${c.muted ? 1 : 0}`) : []))
        .join('|');
      if (sig !== lastAudioClipSigRef.current) {
        lastAudioClipSigRef.current = sig;
        void refreshNativeAudioClips();
      }
    });
    const unsubLiveRec = jb.on('liveRecordingState', (st: any) => {
      if (st && st.active) {
        setLiveRec({
          active: true,
          trackIndex: typeof st.trackIndex === 'number' ? st.trackIndex : 0,
          startBeat: typeof st.startBeat === 'number' ? st.startBeat : 0,
          currentBeat: typeof st.currentBeat === 'number' ? st.currentBeat : 0,
          durationBeats: typeof st.durationBeats === 'number' ? st.durationBeats : 0.25,
          takeNumber: typeof st.takeNumber === 'number' ? st.takeNumber : 1,
          loopMode: typeof st.loopMode === 'string' ? st.loopMode : 'takes',
          inputPeakDb: typeof st.inputPeakDb === 'number' ? st.inputPeakDb : -96,
          clipped: Boolean(st.clipped),
          peaks: Array.isArray(st.peaks) ? st.peaks : [],
        });
      } else {
        setLiveRec(null);
        void refreshNativeAudioClips();
      }
    });
    return () => {
      unsub();
      unsubLiveRec();
    };
  }, [refreshNativeAudioClips]);

  // ARRANGE-PRO-003: Time Selection / Range Tool (Insert Silence, Duplicate Section, Ripple Delete across ALL tracks)
  const handleRangeAction = useCallback((action: 'insert-silence' | 'duplicate' | 'ripple-delete') => {
    const hasLoopRange = loopState.end > loopState.start + 0.1;
    const rangeStart = hasLoopRange ? loopState.start : Math.max(0, Math.floor(currentTime / 4) * 4);
    const rangeEnd = hasLoopRange ? loopState.end : rangeStart + 16; // default 4-bar range
    const rangeLen = Math.max(0.25, Number((rangeEnd - rangeStart).toFixed(4)));

    const prevTracksNotes = tracks.map((t) => (t.notes || []).map((n) => ({ ...n })));
    const prevAudioClips = audioClips.map((c) => ({ ...c }));

    const nextTracksNotes = tracks.map((t) => {
      const src = t.notes || [];
      if (action === 'insert-silence') {
        return src.map((n) => (n.start >= rangeStart ? { ...n, start: Number((n.start + rangeLen).toFixed(4)) } : n));
      }
      if (action === 'duplicate') {
        const before = src.filter((n) => n.start < rangeEnd);
        const inside = src
          .filter((n) => n.start >= rangeStart && n.start < rangeEnd)
          .map((n, i) => ({
            ...n,
            id: `${n.id}_rdup_${Date.now()}_${i}`,
            start: Number((n.start + rangeLen).toFixed(4)),
          }));
        const after = src
          .filter((n) => n.start >= rangeEnd)
          .map((n) => ({ ...n, start: Number((n.start + rangeLen).toFixed(4)) }));
        return [...before, ...inside, ...after];
      }
      // ripple-delete
      return src
        .filter((n) => n.start < rangeStart || n.start >= rangeEnd)
        .map((n) => (n.start >= rangeEnd ? { ...n, start: Math.max(0, Number((n.start - rangeLen).toFixed(4))) } : n));
    });

    const nextAudioClips = (() => {
      if (action === 'insert-silence') {
        return prevAudioClips.map((c) => (c.startBeat >= rangeStart ? { ...c, startBeat: Number((c.startBeat + rangeLen).toFixed(4)) } : c));
      }
      if (action === 'duplicate') {
        const before = prevAudioClips.filter((c) => c.startBeat < rangeEnd);
        const inside = prevAudioClips
          .filter((c) => c.startBeat >= rangeStart && c.startBeat < rangeEnd)
          .map((c, i) => ({
            ...c,
            id: `${c.id}_rdup_${Date.now()}_${i}`,
            startBeat: Number((c.startBeat + rangeLen).toFixed(4)),
          }));
        const after = prevAudioClips
          .filter((c) => c.startBeat >= rangeEnd)
          .map((c) => ({ ...c, startBeat: Number((c.startBeat + rangeLen).toFixed(4)) }));
        return [...before, ...inside, ...after];
      }
      return prevAudioClips
        .filter((c) => c.startBeat < rangeStart || c.startBeat >= rangeEnd)
        .map((c) => (c.startBeat >= rangeEnd ? { ...c, startBeat: Math.max(0, Number((c.startBeat - rangeLen).toFixed(4))) } : c));
    })();

    const applyState = (tNotes: MidiNote[][], aClips: typeof prevAudioClips) => {
      tNotes.forEach((notesArr, idx) => onTrackUpdate(idx, { notes: notesArr }));
      setAudioClips(aClips);
      aClips.forEach((c) => commitAudioClipEdit(c, false));
    };

    const actionLabel =
      action === 'insert-silence'
        ? `Insert ${rangeLen / 4} Bars Silence`
        : action === 'duplicate'
        ? `Duplicate Range (${rangeLen / 4} Bars)`
        : `Ripple Delete Range (${rangeLen / 4} Bars)`;

    CommandHistory.getInstance().execute({
      name: actionLabel,
      execute: () => applyState(nextTracksNotes, nextAudioClips),
      undo: () => applyState(prevTracksNotes, prevAudioClips),
    });

    toastService.success(`⏱️ ${actionLabel} (Bars ${Math.floor(rangeStart / 4) + 1}–${Math.ceil(rangeEnd / 4)})`);
  }, [loopState, currentTime, tracks, audioClips, onTrackUpdate, commitAudioClipEdit]);

  // ARRANGE-PRO-001: Freeze / Unfreeze MIDI track (Bounce-in-Place to Audio Track + bypass VST3s)
  const handleToggleFreezeTrack = useCallback(async (track: MidiTrack, originalIndex: number) => {
    const existing = frozenTrackMap[track.id];
    const jb = JuceBridge.getInstance();

    if (existing) {
      setAudioClips((prev) => prev.filter((c) => c.id !== existing.clipId));
      if (jb.isNative()) {
        void jb.unfreezeTrackAudioClip(originalIndex, existing.clipId);
      }
      onTrackUpdate(originalIndex, { muted: false });
      setFrozenTrackMap((prev) => {
        const next = { ...prev };
        delete next[track.id];
        return next;
      });
      toastService.info(`🔥 Unfroze "${track.name}" — MIDI & VST3s restored`);
      return;
    }

    setFreezingTrackId(track.id);
    try {
      const targetAudio = audioTrackStore.addTrack(false);
      audioTrackStore.updateTrack(targetAudio.index, { name: `❄️ ${track.name}`, color: '#22d3ee' });

      if (jb.isNative()) {
        const res = await jb.freezeTrackToAudioClip(originalIndex, track.name, targetAudio.index);
        if (res?.success && res.clipId) {
          await refreshNativeAudioClips();
          onTrackUpdate(originalIndex, { muted: true });
          setFrozenTrackMap((prev) => ({ ...prev, [track.id]: { clipId: res.clipId!, audioTrackIndex: targetAudio.index } }));
          toastService.success(`❄️ Froze "${track.name}" (${res.bypassedSlots ?? 0} VST3 bypassed)`);
          return;
        }
        toastService.error(`Freeze failed: ${res?.error || 'Offline render error'}`);
      } else {
        const maxBeat = Math.max(16, ...(track.notes || []).map((n) => n.start + n.duration));
        const peaks = Array.from({ length: 64 }, (_, i) => {
          const b0 = (i / 64) * maxBeat;
          const b1 = ((i + 1) / 64) * maxBeat;
          const hits = (track.notes || []).filter((n) => n.start < b1 && n.start + n.duration > b0);
          return hits.length > 0 ? Math.min(1, 0.35 + hits.length * 0.2) : 0.08;
        });
        const clipId = `freeze_web_${Date.now()}`;
        setAudioClips((prev) => [
          ...prev,
          {
            id: clipId,
            name: `❄️ ${track.name} (Frozen)`,
            trackIndex: targetAudio.index,
            startBeat: 0,
            sourceOffsetBeats: 0,
            durationBeats: maxBeat,
            gain: 1.0,
            playbackRate: 1.0,
            pitchSemitones: 0,
            warpEnabled: false,
            fadeInBeats: 0.05,
            fadeOutBeats: 0.05,
            muted: false,
            sampleRate: 44100,
            numChannels: 2,
            peaks,
          },
        ]);
        onTrackUpdate(originalIndex, { muted: true });
        setFrozenTrackMap((prev) => ({ ...prev, [track.id]: { clipId, audioTrackIndex: targetAudio.index } }));
        toastService.success(`❄️ Froze "${track.name}" to Audio Track`);
      }
    } finally {
      setFreezingTrackId(null);
    }
  }, [frozenTrackMap, onTrackUpdate, refreshNativeAudioClips]);

  const importDroppedAudioFile = useCallback(async (file: File, audioTrackIndex: number, dropBeat: number) => {
    try {
      // Ensure the target dedicated Audio Track lane exists so the imported clip is always visible
      audioTrackStore.ensureTrack(audioTrackIndex, false);

      const jb = JuceBridge.getInstance();
      const startSample = Math.max(0, Math.round(dropBeat * (60 / bpm) * 44100));

      // OPT-001: Prefer native disk path import when available (zero Base64 overhead)
      const nativeFilePath = (file as unknown as { path?: string }).path;
      if (jb.isNative() && nativeFilePath) {
        const res = await jb.importAudioClip(nativeFilePath, audioTrackIndex, startSample);
        if (res && res.success) {
          await refreshNativeAudioClips();
          toastService.success(`Imported audio clip (native): ${file.name}`);
          return;
        }
      }

      const arrayBuf = await file.arrayBuffer();

      if (jb.isNative()) {
        const bytes = new Uint8Array(arrayBuf);
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        }
        const b64 = btoa(binary);
        const res = await jb.importAudioBase64(file.name, b64, audioTrackIndex, startSample);
        if (res && res.success) {
          await refreshNativeAudioClips();
          toastService.success(`Imported audio clip: ${file.name}`);
          return;
        }
        if (res && res.error) {
          toastService.warning(`Native import fallback (${res.error}) — decoding via WebAudio`);
        }
      }

      // WebAudio fallback (browser preview mode)
      const audioCtx = getSharedAudioContext();
      const decoded = await audioCtx.decodeAudioData(arrayBuf.slice(0));
      const chData = decoded.getChannelData(0);
      const numBins = 64;
      const peaks: number[] = [];
      for (let b = 0; b < numBins; b++) {
        const s = Math.floor((b * chData.length) / numBins);
        const e = Math.max(s + 1, Math.floor(((b + 1) * chData.length) / numBins));
        let p = 0;
        for (let i = s; i < e && i < chData.length; i++) p = Math.max(p, Math.abs(chData[i]));
        peaks.push(Math.min(1, p));
      }
      const durationBeats = Math.max(0.5, decoded.duration * (bpm / 60));
      setAudioClips((prev) => [
        ...prev,
        {
          id: `aclip_web_${Date.now()}`,
          name: file.name.replace(/\.[^.]+$/, ''),
          trackIndex: audioTrackIndex,
          startBeat: Math.max(0, dropBeat),
          sourceOffsetBeats: 0,
          durationBeats,
          gain: 1.0,
          playbackRate: 1.0,
          pitchSemitones: 0,
          warpEnabled: false,
          fadeInBeats: 0.05,
          fadeOutBeats: 0.05,
          muted: false,
          sampleRate: decoded.sampleRate || 44100,
          numChannels: decoded.numberOfChannels,
          peaks,
        },
      ]);
      toastService.success(`Imported audio clip: ${file.name}`);
    } catch (err) {
      console.error('[Arrange Audio Drop] Failed to import audio file:', err);
      toastService.error(`Audio import failed for ${file.name}: ${err instanceof Error ? err.message : 'Unsupported format'}`);
    }
  }, [bpm, refreshNativeAudioClips]);
  importDroppedAudioFileRef.current = importDroppedAudioFile;

  // Dynamically extended timeline duration so the arrange grid projects infinitely into the future as you scroll
  const [extendedBeats, setExtendedBeats] = useState<number>(512);
  const effectiveDuration = Math.max(duration, extendedBeats);

  useEffect(() => {
    const viewportW = Math.max(800, (arrangeRef.current?.clientWidth || 1200) - trackListWidth);
    const totalPx = timeToPixel(effectiveDuration);
    if (scrollX + viewportW > totalPx - 600) {
      setExtendedBeats(prev => prev + 256);
    }
  }, [scrollX, effectiveDuration, timeToPixel, trackListWidth]);

  // Auto-scroll timeline via playheadStore without React re-render dependency on currentTime
  useEffect(() => {
    if (!isPlaying || !followPlayhead) return;
    const syncScrollToPlayhead = () => {
      const container = arrangeRef.current;
      if (!container) return;
      const liveTime = playheadStore.getBeats();
      const playheadPx = timeToPixel(liveTime);
      const containerWidth = container.clientWidth - trackListWidth;
      const curScrollX = container.scrollLeft;

      if (playheadPx > curScrollX + containerWidth * 0.75 || playheadPx < curScrollX) {
        const targetScroll = Math.max(0, playheadPx - containerWidth * 0.25);
        container.scrollLeft = targetScroll;
        scheduleScrollUpdate(targetScroll);
      }
    };
    syncScrollToPlayhead();
    return playheadStore.subscribe(syncScrollToPlayhead);
  }, [isPlaying, followPlayhead, timeToPixel, trackListWidth, scheduleScrollUpdate]);
  
  // NeuroMod Reactive Re-Harmonization Handler:
  // When a Harmonic Container is modified, re-resolve any Figure-linked or Follow-Harmony ArrangerClips across temporal containers.
  const handleUpdateHarmonicContainer = useCallback((containerId: string, updates: Partial<HarmonicContainer>) => {
    setHarmonicContainers(prevContainers => {
      const updatedContainers = prevContainers.map(c => c.id === containerId ? { ...c, ...updates } : c);
      const targetContainer = updatedContainers.find(c => c.id === containerId);
      if (!targetContainer) return updatedContainers;

      const containerStartBeat = targetContainer.startBar * 4;
      const containerEndBeat = (targetContainer.startBar + targetContainer.lengthBars) * 4;

      // Re-voice figure-linked and follow-harmony activeClips that overlap this container
      setActiveClips(prevClips => {
        return prevClips.map(clip => {
          if (!clip.figureId && !clip.followHarmony) return clip;

          // Check timeline overlap
          const clipStart = clip.start;
          const clipEnd = clip.start + clip.duration;
          const overlaps = clipStart < containerEndBeat && clipEnd > containerStartBeat;
          if (!overlaps) return clip;

          const figure = clip.figureId ? FACTORY_FIGURES.find(f => f.id === clip.figureId) : undefined;
          const isBassTrack = clip.name.toLowerCase().includes('bass') || clip.name.toLowerCase().includes('sub') || clip.harmonyMode === 'bass-root';
          const harmonyMode = clip.harmonyMode || (isBassTrack ? 'bass-root' : (clip.figureId ? 'prototype' : 'chord-tones'));

          const reHarmonizedNotes = neuroModHarmonyEngine.resolveNotesAcrossContainers(
            clip.notes,
            updatedContainers,
            clip.start,
            figure,
            {
              bassRootLock: isBassTrack,
              voiceLeading: clip.interpretationRules?.voiceLeading || 'smooth',
              registerMin: clip.interpretationRules?.registerMin,
              registerMax: clip.interpretationRules?.registerMax
            },
            harmonyMode
          );

          console.log(`[NeuroMod Reactive] Re-harmonized Clip "${clip.name}" across containers`);
          return {
            ...clip,
            notes: reHarmonizedNotes
          };
        });
      });

      return updatedContainers;
    });
  }, [setHarmonicContainers]);
  const isPointerDraggingRef = useRef(false);
  const pendingNativeSyncPayloadRef = useRef<any[] | null>(null);

  useEffect(() => {
    const onPointerDown = () => {
      isPointerDraggingRef.current = true;
    };
    const flushPendingSync = () => {
      isPointerDraggingRef.current = false;
      if (pendingNativeSyncPayloadRef.current) {
        const payloadToSync = pendingNativeSyncPayloadRef.current;
        pendingNativeSyncPayloadRef.current = null;
        void JuceBridge.getInstance().syncArrangeGridToNative(payloadToSync);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerup', flushPendingSync, true);
    window.addEventListener('pointercancel', flushPendingSync, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', flushPendingSync, true);
      window.removeEventListener('pointercancel', flushPendingSync, true);
    };
  }, []);

  useEffect(() => {
    try {
      let payload;
      if (activeClips.length > 0) {
        // Compile clips into flattened timeline notes
        const compiledNotes = compileClipsToTimelineNotes(activeClips);
        payload = tracks.map((t, idx) => {
          const ch = t.channel || (idx + 1);
          const trackClipsNotes = compiledNotes.filter(n => n.channel === ch);
          // If no clips exist for this track yet, fallback to raw track notes
          const effectiveNotes = trackClipsNotes.length > 0 ? trackClipsNotes : (t.notes || []).map(n => ({
            note: n.note,
            velocity: n.velocity,
            start: n.start,
            duration: n.duration,
            channel: ch
          }));

          return {
            channel: ch,
            notes: effectiveNotes.map(n => ({
              pitch: n.note,
              velocity: n.velocity ?? 0.8,
              startStep: (n.start || 0) * 4,
              lengthSteps: Math.max(1, (n.duration || 1) * 4)
            }))
          };
        });
      } else {
        payload = tracks.map((t, idx) => ({
          channel: t.channel || (idx + 1),
          notes: (t.notes || []).map(n => ({
            pitch: n.note,
            velocity: n.velocity ?? 0.8,
            startStep: (n.start || 0) * 4, // 1 beat = 4 16th steps
            lengthSteps: Math.max(1, (n.duration || 1) * 4)
          }))
        }));
      }
      if (isPointerDraggingRef.current) {
        pendingNativeSyncPayloadRef.current = payload;
      } else {
        pendingNativeSyncPayloadRef.current = null;
        void JuceBridge.getInstance().syncArrangeGridToNative(payload);
      }
    } catch (err) {
      console.warn('Failed to sync arrange grid to C++ JUCE:', err);
    }
  }, [tracks, activeClips]);

  // Delete & Duplicate Clip Handlers
  const handleDeleteClips = useCallback((clipIds?: string[]) => {
    const idsToDelete = clipIds && clipIds.length > 0
      ? new Set(clipIds)
      : new Set([
          ...Array.from(selectedClipIds),
          ...(selectedClipId ? [selectedClipId] : [])
        ]);

    if (idsToDelete.size === 0) return;

    const { remainingClips, affectedTrackIds, affectedChannels } = removeClipsAndGetAffected(
      activeClipsRef.current,
      idsToDelete
    );

    setActiveClips(remainingClips);
    syncClipsToTrackNotes(remainingClips, affectedTrackIds, affectedChannels);

    if (selectedClipId && idsToDelete.has(selectedClipId)) {
      setSelectedClipId(null);
      setShowClipInspector(false);
    }
    setSelectedClipIds(prev => {
      const next = new Set(prev);
      idsToDelete.forEach(id => next.delete(id));
      return next;
    });
  }, [selectedClipId, selectedClipIds, setActiveClips, syncClipsToTrackNotes]);

  const handleDuplicateClip = useCallback((clipId?: string) => {
    const targetId = clipId || selectedClipId || Array.from(selectedClipIds)[0];
    if (!targetId) return;

    const { nextClips, duplicatedClip } = duplicateArrangerClip(activeClipsRef.current, targetId);
    if (!duplicatedClip) return;

    setActiveClips(nextClips);
    setSelectedClipId(duplicatedClip.id);
    setSelectedClipIds(new Set([duplicatedClip.id]));
    setShowClipInspector(true);
    syncClipsToTrackNotes(nextClips, new Set([duplicatedClip.trackId]), new Set([duplicatedClip.channel]));
  }, [selectedClipId, selectedClipIds, setActiveClips, syncClipsToTrackNotes]);

  // Helper: consistent Y position for raw ungrouped notes inside a track row
  const getRawNoteLaneY = useCallback((pitch: number): number => {
    const noteOctaveOffset = ((pitch % 24) / 24) * (trackHeight - noteHeight - 16);
    return Math.max(4, Math.min(trackHeight - noteHeight - 4, (trackHeight - noteHeight) / 2 - noteOctaveOffset + 8));
  }, [trackHeight, noteHeight]);

  // MIDI Note Grouping in MIDI Clips Handlers
  const handleApplyNoteGrouping = useCallback((mode: ClipGroupingMode, scope: 'active-track' | 'all-tracks' = groupingScope) => {
    const activeTrk = tracks[activeTrackIndex];
    const nextClips = groupNotesAcrossTracks(activeClipsRef.current, tracks, mode, {
      targetTrackId: scope === 'active-track' ? activeTrk?.id : undefined,
      targetChannel: scope === 'active-track' ? activeTrk?.channel : undefined,
      sections
    });

    setActiveClips(nextClips);
    setActiveGroupingMode(mode);
    setGroupNotesInClips(true);
    setShowGroupingMenu(false);

    if (nextClips.length > 0) {
      const focusClip =
        nextClips.find(c => activeTrk && (c.trackId === activeTrk.id || c.channel === activeTrk.channel)) ||
        nextClips[0];
      setSelectedClipId(focusClip.id);
      setSelectedClipIds(new Set([focusClip.id]));
    }

    if (scope === 'active-track' && activeTrk) {
      syncClipsToTrackNotes(nextClips, new Set([activeTrk.id]), new Set([activeTrk.channel]));
    } else {
      syncClipsToTrackNotes(nextClips);
    }
  }, [tracks, activeTrackIndex, groupingScope, sections, setActiveClips, syncClipsToTrackNotes]);

  const handleGroupSelectionIntoClip = useCallback(() => {
    const activeTrk = tracks[activeTrackIndex];
    const { nextClips, createdClips, affectedTrackIds, affectedChannels } = groupSelectedNotesIntoClip(
      activeClipsRef.current,
      tracks,
      selectedNotes,
      timeSelection,
      activeTrk?.id
    );

    if (createdClips.length > 0) {
      setActiveClips(nextClips);
      setSelectedClipId(createdClips[0].id);
      setSelectedClipIds(new Set(createdClips.map(c => c.id)));
      setGroupNotesInClips(true);
      setShowClipInspector(true);
      setShowGroupingMenu(false);
      syncClipsToTrackNotes(nextClips, affectedTrackIds, affectedChannels);
    } else if (activeTrk) {
      // Fallback: group active track using active grouping preset when no notes/time range were highlighted
      handleApplyNoteGrouping(activeGroupingMode, 'active-track');
    }
  }, [tracks, activeTrackIndex, selectedNotes, timeSelection, setActiveClips, syncClipsToTrackNotes, activeGroupingMode, handleApplyNoteGrouping]);

  const handleUngroupToRawNotes = useCallback(() => {
    setGroupNotesInClips(false);
    setShowGroupingMenu(false);
  }, []);

  const shiftAutomationForClipMove = useCallback((
    trackIndex: number,
    oldStart: number,
    clipDuration: number,
    deltaBeats: number
  ) => {
    if (!automationFollow || Math.abs(deltaBeats) < 0.001) return;
    const trk = tracks[trackIndex];
    if (!trk || !trk.automation || trk.automation.length === 0) return;

    const destStart = Math.max(0, oldStart + deltaBeats);
    const updatedAuto = trk.automation.map(lane => ({
      ...lane,
      points: transformAutomationInRange(
        lane.points,
        oldStart,
        oldStart + clipDuration,
        destStart,
        { copy: false }
      )
    }));
    onTrackUpdate(trackIndex, { automation: updatedAuto });
  }, [automationFollow, tracks, onTrackUpdate]);

  const copyAutomationForClipClone = useCallback((
    trackIndex: number,
    origStart: number,
    clipDuration: number,
    newStart: number
  ) => {
    if (!automationFollow) return;
    const trk = tracks[trackIndex];
    if (!trk || !trk.automation || trk.automation.length === 0) return;

    const updatedAuto = trk.automation.map(lane => ({
      ...lane,
      points: transformAutomationInRange(
        lane.points,
        origStart,
        origStart + clipDuration,
        Math.max(0, newStart),
        { copy: true }
      )
    }));
    onTrackUpdate(trackIndex, { automation: updatedAuto });
  }, [automationFollow, tracks, onTrackUpdate]);

  const handleScaleClip = useCallback((clipId: string, factor: number) => {
    const prev = activeClipsRef.current;
    const targetClip = prev.find(c => c.id === clipId);
    if (!targetClip) return;

    const idsToScale = selectedClipIds.has(clipId) && selectedClipIds.size > 1
      ? selectedClipIds
      : new Set([clipId]);

    const affectedTrackIds = new Set<string>();
    const affectedChannels = new Set<number>();

    const nextClips = prev.map(c => {
      if (!idsToScale.has(c.id)) return c;
      affectedTrackIds.add(c.trackId);
      affectedChannels.add(c.channel);
      return scaleClipContent(c, c.duration * factor, 'left');
    });

    setActiveClips(nextClips);
    syncClipsToTrackNotes(nextClips, affectedTrackIds, affectedChannels);
  }, [selectedClipIds, setActiveClips, syncClipsToTrackNotes]);

  const handleQuickSliceClipOnGrid = useCallback((clipId: string) => {
    const prev = activeClipsRef.current;
    const targetClip = prev.find(c => c.id === clipId);
    if (!targetClip) return;

    const interval = Math.max(0.25, snapToGrid ? 4 / quantization : Math.max(0.5, targetClip.duration / 4));
    const slices = quickSliceClip(
      targetClip,
      targetClip.start + interval,
      targetClip.start + targetClip.duration - 0.01,
      interval
    );

    const nextClips = prev.flatMap(c => (c.id === clipId ? slices : [c]));
    setActiveClips(nextClips);
    setSelectedClipId(slices[0].id);
    setSelectedClipIds(new Set(slices.map(s => s.id)));
    syncClipsToTrackNotes(nextClips, new Set([targetClip.trackId]), new Set([targetClip.channel]));
  }, [snapToGrid, quantization, setActiveClips, syncClipsToTrackNotes]);

  const computeMetaClipsForGroup = useCallback((groupChannels: number[]) => {
    const groupClips = activeClips
      .filter(c => groupChannels.includes(c.channel))
      .sort((a, b) => a.start - b.start);

    const meta: Array<{
      id: string;
      start: number;
      duration: number;
      clips: ArrangerClip[];
      hasOverlap: boolean;
    }> = [];

    groupClips.forEach(c => {
      const cEnd = c.start + c.duration;
      const last = meta[meta.length - 1];
      if (!last || c.start >= last.start + last.duration - 0.001) {
        meta.push({
          id: `meta_${c.id}`,
          start: c.start,
          duration: c.duration,
          clips: [c],
          hasOverlap: false
        });
      } else {
        const nextEnd = Math.max(last.start + last.duration, cEnd);
        last.duration = nextEnd - last.start;
        last.clips.push(c);
        last.hasOverlap = last.clips.length > 1;
      }
    });

    return meta;
  }, [activeClips]);

  const buildFadePathD = useCallback((widthPx: number, heightPx: number, curve: number, isFadeIn: boolean): string => {
    const w = Math.max(4, widthPx);
    const steps = 10;
    const pts: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const normX = isFadeIn ? t : 1 - t;
      const exp = curve >= 0 ? 1 + curve * 2 : 1 / (1 - curve * 2);
      const gain = Math.pow(normX, exp);
      const x = t * w;
      const y = (1 - gain) * heightPx;
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    if (isFadeIn) {
      return `M 0,0 L ${pts.join(' L ')} L 0,${heightPx} Z`;
    }
    return `M 0,${heightPx} L ${pts.join(' L ')} L ${w},0 Z`;
  }, []);

  const getSelectedTrackFilters = useCallback(() => {
    const trackIds = new Set<string>();
    const channels = new Set<number>();
    const indices = selectedTrackIndices.size > 0 ? Array.from(selectedTrackIndices) : [activeTrackIndex];
    indices.forEach(idx => {
      const trk = tracks[idx];
      if (trk) {
        trackIds.add(trk.id);
        channels.add(trk.channel);
      }
    });
    return { trackIds, channels };
  }, [selectedTrackIndices, activeTrackIndex, tracks]);

  const handleToggleSelectionMode = useCallback((forceMode?: 'object' | 'time') => {
    const targetMode = forceMode || (selectionMode === 'object' ? 'time' : 'object');
    const clips = activeClipsRef.current;

    if (targetMode === 'time') {
      const selectedList = clips.filter(c => selectedClipIds.has(c.id) || c.id === selectedClipId);
      if (selectedList.length > 0) {
        const minStart = Math.min(...selectedList.map(c => c.start));
        const maxEnd = Math.max(...selectedList.map(c => c.start + c.duration));
        setTimeSelection({ start: minStart, end: maxEnd });
        setTimeSelectionAnchor(minStart);
        const tIdxs = new Set<number>();
        selectedList.forEach(c => {
          const idx = tracks.findIndex(t => t.id === c.trackId || t.channel === c.channel);
          if (idx >= 0) tIdxs.add(idx);
        });
        if (tIdxs.size > 0) {
          setSelectedTrackIndices(tIdxs);
          const firstIdx = Array.from(tIdxs)[0];
          setActiveTrackIndex(firstIdx);
          setTrackSelectionAnchor(firstIdx);
        }
      } else if (!timeSelection) {
        const liveBeat = currentTime > 0 ? currentTime : playheadStore.getBeats();
        setTimeSelection({ start: liveBeat, end: liveBeat });
        setTimeSelectionAnchor(liveBeat);
      }
      setSelectedArrangerTarget('clips');
      setSelectionMode('time');
    } else {
      if (timeSelection) {
        const { trackIds, channels } = getSelectedTrackFilters();
        const matchingClips = findClipsHappeningAtTime(clips, timeSelection, trackIds, channels);
        if (matchingClips.length > 0) {
          setSelectedClipId(matchingClips[0].id);
          setSelectedClipIds(new Set(matchingClips.map(c => c.id)));
          setShowClipInspector(true);
        }
      }
      setSelectedArrangerTarget('clips');
      setSelectionMode('object');
    }
  }, [selectionMode, selectedClipId, selectedClipIds, timeSelection, currentTime, tracks, getSelectedTrackFilters]);

  const handleNavigateTimeEvents = useCallback((
    direction: 'prev' | 'next' | 'first' | 'last',
    extendSelection: boolean
  ) => {
    const { trackIds, channels } = getSelectedTrackFilters();
    const events = collectRelevantTimelineEvents({
      clips: activeClipsRef.current,
      trackIds,
      channels,
      loop: loopState,
      cueMarkerBeats: cueMarkers.map(cm => cm.startBeat)
    });
    if (events.length === 0) return;

    const liveBeat = currentTime > 0 ? currentTime : playheadStore.getBeats();
    const curAnchor = timeSelectionAnchor ?? (timeSelection ? timeSelection.start : liveBeat);
    let cursorBeat = liveBeat;
    if (timeSelection) {
      if (extendSelection) {
        cursorBeat = Math.abs(timeSelection.end - curAnchor) >= Math.abs(timeSelection.start - curAnchor)
          ? timeSelection.end
          : timeSelection.start;
        if (Math.abs(timeSelection.end - timeSelection.start) < 0.0005) {
          cursorBeat = timeSelection.start;
        }
      } else {
        cursorBeat = direction === 'prev' ? timeSelection.start : timeSelection.end;
      }
    }

    const nextBeat = navigateRelevantEvents(events, cursorBeat, direction);
    if (extendSelection) {
      setTimeSelection({ start: Math.min(curAnchor, nextBeat), end: Math.max(curAnchor, nextBeat) });
      if (timeSelectionAnchor === null) setTimeSelectionAnchor(curAnchor);
    } else {
      setTimeSelection({ start: nextBeat, end: nextBeat });
      setTimeSelectionAnchor(nextBeat);
    }
    midiEngine.setTime(nextBeat);
  }, [getSelectedTrackFilters, loopState, cueMarkers, timeSelection, timeSelectionAnchor, currentTime]);

  // NeuroMod Precise Editing Operations (Splitting, Trimming, Fades, Consolidation)
  const handleSplitAtTime = useCallback((clipId?: string, timeBeats?: number) => {
    const prev = activeClipsRef.current;
    const liveBeat = currentTime > 0 ? currentTime : playheadStore.getBeats();
    const { trackIds: selTrackIds, channels: selChannels } = getSelectedTrackFilters();
    const isTrackEligible = (c: ArrangerClip) =>
      (selTrackIds.size === 0 && selChannels.size === 0) ||
      selTrackIds.has(c.trackId) ||
      selChannels.has(c.channel);

    let nextClips: ArrangerClip[] | null = null;
    const affectedTrackIds = new Set<string>();
    const affectedChannels = new Set<number>();

    if (clipId) {
      const targetClip = prev.find(c => c.id === clipId);
      const splitTargetTime = timeBeats !== undefined ? timeBeats : liveBeat;
      if (targetClip) {
        const splitRes = splitClipAtTime(targetClip, splitTargetTime);
        if (splitRes) {
          affectedTrackIds.add(targetClip.trackId);
          affectedChannels.add(targetClip.channel);
          nextClips = prev.map(c => c.id === targetClip.id ? splitRes[0] : c).concat(splitRes[1]);
        }
      }
    } else if (selectionMode === 'time' || timeSelection) {
      const splitStart = timeBeats !== undefined ? timeBeats : (timeSelection ? timeSelection.start : liveBeat);
      const splitEnd = timeBeats !== undefined ? timeBeats : (timeSelection ? timeSelection.end : splitStart);
      const isSingleLine = Math.abs(splitEnd - splitStart) < 0.0005;
      const newClips: ArrangerClip[] = [];

      prev.forEach(c => {
        if (!isTrackEligible(c)) {
          newClips.push(c);
          return;
        }
        if (isSingleLine) {
          const res = splitClipAtTime(c, splitStart);
          if (res) {
            affectedTrackIds.add(c.trackId);
            affectedChannels.add(c.channel);
            newClips.push(res[0], res[1]);
          } else {
            newClips.push(c);
          }
        } else {
          const splitLeft = splitClipAtTime(c, splitStart);
          if (splitLeft) {
            affectedTrackIds.add(c.trackId);
            affectedChannels.add(c.channel);
            const splitRight = splitClipAtTime(splitLeft[1], splitEnd);
            if (splitRight) {
              newClips.push(splitLeft[0], splitRight[0], splitRight[1]);
            } else {
              newClips.push(splitLeft[0], splitLeft[1]);
            }
          } else {
            const splitRightOnly = splitClipAtTime(c, splitEnd);
            if (splitRightOnly) {
              affectedTrackIds.add(c.trackId);
              affectedChannels.add(c.channel);
              newClips.push(splitRightOnly[0], splitRightOnly[1]);
            } else {
              newClips.push(c);
            }
          }
        }
      });
      nextClips = newClips;
    } else {
      const splitTargetTime = timeBeats !== undefined ? timeBeats : liveBeat;
      const targetClip = prev.find(c => selectedClipIds.has(c.id) || c.id === selectedClipId);
      if (targetClip) {
        const splitRes = splitClipAtTime(targetClip, splitTargetTime);
        if (splitRes) {
          affectedTrackIds.add(targetClip.trackId);
          affectedChannels.add(targetClip.channel);
          nextClips = prev.map(c => c.id === targetClip.id ? splitRes[0] : c).concat(splitRes[1]);
        }
      }
    }

    if (nextClips) {
      setActiveClips(nextClips);
      if (affectedTrackIds.size > 0 || affectedChannels.size > 0) {
        syncClipsToTrackNotes(nextClips, affectedTrackIds, affectedChannels);
      }
    }
  }, [currentTime, selectedClipId, selectedClipIds, selectionMode, timeSelection, getSelectedTrackFilters, setActiveClips, syncClipsToTrackNotes]);

  const applyTimeEditToClips = useCallback((
    transform: (clip: ArrangerClip, targetBeat: number) => ArrangerClip,
    useSelectionEnd: boolean,
    clipId?: string,
    timeBeats?: number
  ) => {
    const prev = activeClipsRef.current;
    const liveBeat = currentTime > 0 ? currentTime : playheadStore.getBeats();
    const targetTime = timeBeats !== undefined
      ? timeBeats
      : timeSelection
        ? (useSelectionEnd && timeSelection.end > timeSelection.start ? timeSelection.end : timeSelection.start)
        : liveBeat;

    const { trackIds: selTrackIds, channels: selChannels } = getSelectedTrackFilters();
    const targetIdSet = new Set<string>();

    if (clipId) {
      targetIdSet.add(clipId);
    } else if (selectionMode === 'object' && (selectedClipId || selectedClipIds.size > 0)) {
      selectedClipIds.forEach(id => targetIdSet.add(id));
      if (selectedClipId) targetIdSet.add(selectedClipId);
    } else {
      const atTime = findClipsHappeningAtTime(prev, { start: targetTime, end: targetTime }, selTrackIds, selChannels);
      atTime.forEach(c => targetIdSet.add(c.id));
    }

    if (targetIdSet.size === 0) return;

    const affectedTrackIds = new Set<string>();
    const affectedChannels = new Set<number>();

    const nextClips = prev.map(c => {
      if (!targetIdSet.has(c.id)) return c;
      const updated = transform(c, targetTime);
      if (updated !== c) {
        affectedTrackIds.add(c.trackId);
        affectedChannels.add(c.channel);
      }
      return updated;
    });

    if (affectedTrackIds.size > 0 || affectedChannels.size > 0) {
      setActiveClips(nextClips);
      syncClipsToTrackNotes(nextClips, affectedTrackIds, affectedChannels);
    }
  }, [currentTime, timeSelection, selectionMode, selectedClipId, selectedClipIds, getSelectedTrackFilters, setActiveClips, syncClipsToTrackNotes]);

  const handleCropStart = useCallback((clipId?: string, timeBeats?: number) => {
    applyTimeEditToClips(setClipStartAtTime, false, clipId, timeBeats);
  }, [applyTimeEditToClips]);

  const handleCropEnd = useCallback((clipId?: string, timeBeats?: number) => {
    applyTimeEditToClips(setClipEndAtTime, true, clipId, timeBeats);
  }, [applyTimeEditToClips]);

  const handleFadeInToTime = useCallback((clipId?: string, timeBeats?: number) => {
    applyTimeEditToClips(fadeInClipToTime, false, clipId, timeBeats);
  }, [applyTimeEditToClips]);

  const handleFadeOutFromTime = useCallback((clipId?: string, timeBeats?: number) => {
    applyTimeEditToClips(fadeOutClipFromTime, true, clipId, timeBeats);
  }, [applyTimeEditToClips]);

  const handleConsolidateClips = useCallback((clipId?: string) => {
    const prev = activeClipsRef.current;
    const idsToConsolidate = clipId
      ? new Set([clipId])
      : new Set([...Array.from(selectedClipIds), ...(selectedClipId ? [selectedClipId] : [])]);

    if (idsToConsolidate.size === 0) return;

    const { nextClips, consolidatedClips, affectedTrackIds, affectedChannels } = consolidateClipsByTrack(
      prev,
      idsToConsolidate
    );
    if (consolidatedClips.length === 0) return;

    setActiveClips(nextClips);
    setSelectedClipId(consolidatedClips[0].id);
    setSelectedClipIds(new Set(consolidatedClips.map(c => c.id)));
    syncClipsToTrackNotes(nextClips, affectedTrackIds, affectedChannels);
  }, [selectedClipId, selectedClipIds, setActiveClips, syncClipsToTrackNotes]);

  const handleRunClipMenuAction = useCallback((action: string, targetClipId?: string) => {
    const prev = activeClipsRef.current;
    const targetIds = targetClipId
      ? new Set([targetClipId])
      : new Set([...Array.from(selectedClipIds), ...(selectedClipId ? [selectedClipId] : [])]);

    if (targetIds.size === 0) {
      setDragStatusHint('Select one or more clips first to run Clip Functions');
      return;
    }

    const primaryId = targetClipId || selectedClipId || Array.from(targetIds)[0];
    const primaryClip = prev.find(c => c.id === primaryId) || prev.find(c => targetIds.has(c.id));
    if (!primaryClip) return;

    const applyMapAndSync = (fn: (clip: ArrangerClip) => ArrangerClip, label?: string) => {
      const affectedTrackIds = new Set<string>();
      const affectedChannels = new Set<number>();
      const nextSelectedIds: string[] = [];
      const nextClips = prev.map(c => {
        if (!targetIds.has(c.id)) return c;
        affectedTrackIds.add(c.trackId);
        affectedChannels.add(c.channel);
        const updated = fn(c);
        nextSelectedIds.push(updated.id);
        return updated;
      });
      setActiveClips(nextClips);
      if (nextSelectedIds.length > 0) {
        setSelectedClipId(nextSelectedIds[0]);
        setSelectedClipIds(new Set(nextSelectedIds));
      }
      syncClipsToTrackNotes(nextClips, affectedTrackIds, affectedChannels);
      if (label) setDragStatusHint(label);
    };

    const applyArrayAndSync = (nextClips: ArrangerClip[], label?: string) => {
      const affectedTrackIds = new Set<string>();
      const affectedChannels = new Set<number>();
      nextClips.forEach(c => {
        if (targetIds.has(c.id)) {
          affectedTrackIds.add(c.trackId);
          affectedChannels.add(c.channel);
        }
      });
      setActiveClips(nextClips);
      syncClipsToTrackNotes(nextClips, affectedTrackIds, affectedChannels);
      if (label) setDragStatusHint(label);
    };

    switch (action) {
      case 'consolidate':
        handleConsolidateClips(targetClipId);
        break;
      case 'double-content':
        applyMapAndSync(doubleClipContent, 'Clip Function: Double Content (2x)');
        break;
      case 'make-legato':
        applyMapAndSync(makeClipNotesLegato, 'Clip Function: Make Legato');
        break;
      case 'reverse':
        applyMapAndSync(reverseClipContent, 'Clip Function: Reverse Note Order');
        break;
      case 'scale-each-50':
        applyArrayAndSync(scaleSelectedClips(prev, targetIds, 0.5, true), 'Scale Each 50% (2x Speed)');
        break;
      case 'scale-50':
        applyArrayAndSync(scaleSelectedClips(prev, targetIds, 0.5, false), 'Scale 50% (Relative Positions)');
        break;
      case 'scale-each-200':
        applyArrayAndSync(scaleSelectedClips(prev, targetIds, 2.0, true), 'Scale Each 200% (½x Speed)');
        break;
      case 'scale-200':
        applyArrayAndSync(scaleSelectedClips(prev, targetIds, 2.0, false), 'Scale 200% (Relative Positions)');
        break;
      case 'quantize-immediate':
        applyMapAndSync(c => quantizeClipNotes(c, lastQuantizeConfig), 'Quantized Selected Clip(s)');
        break;
      case 'transpose-semi-up':
        applyMapAndSync(c => transposeClipNotes(c, 1), 'Transposed +1 Semitone');
        break;
      case 'transpose-semi-down':
        applyMapAndSync(c => transposeClipNotes(c, -1), 'Transposed -1 Semitone');
        break;
      case 'transpose-oct-up':
        applyMapAndSync(c => transposeClipNotes(c, 12), 'Transposed +1 Octave (+12st)');
        break;
      case 'transpose-oct-down':
        applyMapAndSync(c => transposeClipNotes(c, -12), 'Transposed -1 Octave (-12st)');
        break;
      case 'slice-to-drum-machine':
      case 'slice-to-multisample': {
        const modeTarget = action === 'slice-to-drum-machine' ? 'drum-machine' : 'multisample';
        const destTrackIdx = tracks.findIndex(t =>
          modeTarget === 'drum-machine'
            ? t.channel === 10 || t.channel === 11 || t.name.toLowerCase().includes('drum')
            : t.channel === 3 || t.channel === 4 || t.name.toLowerCase().includes('lead') || t.name.toLowerCase().includes('pad')
        );
        const destTrack = destTrackIdx >= 0 ? tracks[destTrackIdx] : undefined;
        const rawSliced = sliceClipToDrumOrSampler(primaryClip, modeTarget, 4 / quantization);
        const triggerClip: ArrangerClip = destTrack
          ? { ...rawSliced, trackId: destTrack.id, channel: destTrack.channel, color: destTrack.color }
          : rawSliced;
        const nextClips = [...prev, triggerClip];
        setActiveClips(nextClips);
        setSelectedClipId(triggerClip.id);
        setSelectedClipIds(new Set([triggerClip.id]));
        if (destTrackIdx >= 0) {
          onTrackUpdate(destTrackIdx, { instrument: modeTarget === 'drum-machine' ? 'drum-machine' : 'liquid-pad' });
        }
        syncClipsToTrackNotes(nextClips, new Set([triggerClip.trackId]), new Set([triggerClip.channel]));
        setDragStatusHint(`Sliced to ${modeTarget === 'drum-machine' ? 'Drum Machine (C1+)' : 'Multisample (C3+)'}`);
        break;
      }
      case 'set-project-tempo': {
        const detected = detectClipTempo(primaryClip, bpm);
        if (onTempoChange) onTempoChange(detected);
        midiEngine.setTempo(detected);
        setDragStatusHint(`Project Tempo set to clip tempo: ${detected} BPM`);
        break;
      }
      case 'apply-tempo-curve': {
        const detected = detectClipTempo(primaryClip, bpm);
        if (onTempoChange) onTempoChange(detected);
        midiEngine.setTempo(detected);
        if (tracks[0]) {
          const otherAuto = (tracks[0].automation || []).filter(l => l.parameter !== 'tempo');
          const tempoLane = {
            parameter: 'tempo',
            points: [
              { time: primaryClip.start, value: detected },
              { time: primaryClip.start + primaryClip.duration, value: detected }
            ]
          };
          onTrackUpdate(0, { automation: [...otherAuto, tempoLane] });
        }
        setDragStatusHint(`Applied Tempo Curve (${detected} BPM) to Master Automation`);
        break;
      }
      case 'normalize':
        applyMapAndSync(normalizeClipVelocity, 'Normalized Clip Peak Velocity');
        break;
      case 'reset-fades':
        applyMapAndSync(resetClipFades, 'Reset Clip Fades');
        break;
      case 'auto-fade':
        applyMapAndSync(applyAutoFadeToClip, 'Applied Auto-Fade');
        break;
      case 'auto-crossfade':
        applyArrayAndSync(applyAutoCrossfadeAcrossClips(prev, targetIds), 'Applied Auto-Crossfade');
        break;
      case 'bounce-pre-fx':
        applyMapAndSync(c => bounceClipInPlace(c, 'pre-fx'), 'Bounced Clip In Place (Pre-FX)');
        break;
      case 'bounce-post-fx':
        applyMapAndSync(c => bounceClipInPlace(c, 'post-fx'), 'Bounced Clip');
        break;
      case 'loop-selected-region': {
        const loopBounds = computeLoopRangeForSelectedClips(prev, targetIds);
        if (loopBounds) {
          midiEngine.setLoop(true);
          midiEngine.setLoopRegion(loopBounds.start, loopBounds.end);
          setSelectedArrangerTarget('loop');
          setDragStatusHint(`Loop Selected Region: ${loopBounds.start.toFixed(1)} - ${loopBounds.end.toFixed(1)} beats`);
        }
        break;
      }
      case 'scale-dialog':
      case 'quantize-dialog':
      case 'slice-in-place-dialog':
      case 'fold-to-takes-dialog':
      case 'tempo-dialog':
      case 'save-to-library-dialog':
        setModalClipTargetId(primaryClip.id);
        setActiveClipModalMode(action.replace('-dialog', '') as ClipFunctionModalMode);
        break;
    }
  }, [
    selectedClipId, selectedClipIds, lastQuantizeConfig, tracks, quantization, bpm,
    onTempoChange, onTrackUpdate, handleConsolidateClips, setActiveClips, syncClipsToTrackNotes
  ]);

  // Bitwig Keyboard Shortcuts (Navigation, Mouseless Nudging, Precision Splitting, Fades & Consolidation)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')) {
        return;
      }

      // Delete / Backspace: Delete selected Arranger clip(s) or Audio clip
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipId || selectedClipIds.size > 0) {
          e.preventDefault();
          handleDeleteClips();
          return;
        }
        if (selectedAudioClipId) {
          e.preventDefault();
          const target = audioClips.find((c) => c.id === selectedAudioClipId);
          if (target) {
            setAudioClips((prev) => prev.filter((c) => c.id !== target.id));
            setSelectedAudioClipId(null);
            const jb = JuceBridge.getInstance();
            if (jb.isNative()) void jb.removeAudioClip(target.id);
            CommandHistory.getInstance().record({
              name: `Delete Audio Clip (${target.name})`,
              execute: () => {
                setAudioClips((prev) => prev.filter((c) => c.id !== target.id));
                if (jb.isNative()) void jb.removeAudioClip(target.id);
              },
              undo: () => {
                setAudioClips((prev) => [...prev, target]);
                commitAudioClipEdit(target, false);
              },
            });
          }
          return;
        }
      }

      // Ctrl+T: Toggle Object vs. Time Selection Mode
      if ((e.ctrlKey || e.metaKey) && (e.key === 't' || e.key === 'T')) {
        e.preventDefault();
        handleToggleSelectionMode();
        return;
      }

      // Ctrl+G / Ctrl+Shift+G: Group Selection into Clip / Toggle Clip Grouping View
      if ((e.ctrlKey || e.metaKey) && (e.key === 'g' || e.key === 'G')) {
        e.preventDefault();
        if (e.shiftKey) {
          setGroupNotesInClips(prev => !prev);
        } else {
          handleGroupSelectionIntoClip();
        }
        return;
      }

      // Ctrl+D: Duplicate selected MIDI or Audio clip in Object mode
      if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) {
        if (selectedClipId || selectedClipIds.size > 0) {
          e.preventDefault();
          handleDuplicateClip();
          return;
        }
        if (selectedAudioClipId) {
          e.preventDefault();
          const target = audioClips.find((c) => c.id === selectedAudioClipId);
          if (target) {
            const dup = {
              ...target,
              id: `aclip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              startBeat: target.startBeat + target.durationBeats,
            };
            setAudioClips((prev) => [...prev, dup]);
            setSelectedAudioClipId(dup.id);
            commitAudioClipEdit(dup, false);
            CommandHistory.getInstance().record({
              name: `Duplicate Audio Clip (${target.name})`,
              execute: () => {
                setAudioClips((prev) => [...prev, dup]);
                commitAudioClipEdit(dup, false);
              },
              undo: () => {
                setAudioClips((prev) => prev.filter((c) => c.id !== dup.id));
                const jb = JuceBridge.getInstance();
                if (jb.isNative()) void jb.removeAudioClip(dup.id);
              },
            });
          }
          return;
        }
      }

      // Ctrl+E: Split MIDI or Audio Clip at playhead / time selection
      if ((e.ctrlKey || e.metaKey) && (e.key === 'e' || e.key === 'E')) {
        e.preventDefault();
        if (selectedAudioClipId && !selectedClipId && selectedClipIds.size === 0) {
          const target = audioClips.find((c) => c.id === selectedAudioClipId);
          const splitBeat = currentTime;
          if (target && splitBeat > target.startBeat + 0.125 && splitBeat < target.startBeat + target.durationBeats - 0.125) {
            const leftDur = splitBeat - target.startBeat;
            const rightDur = target.durationBeats - leftDur;
            const leftClip = {
              ...target,
              durationBeats: leftDur,
              fadeOutBeats: Math.min(target.fadeOutBeats || 0, leftDur * 0.5),
            };
            const rightClip = {
              ...target,
              id: `aclip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              startBeat: splitBeat,
              durationBeats: rightDur,
              sourceOffsetBeats: (target.sourceOffsetBeats || 0) + leftDur,
              fadeInBeats: Math.min(target.fadeInBeats || 0, rightDur * 0.5),
            };
            setAudioClips((prev) => prev.map((c) => (c.id === target.id ? leftClip : c)).concat(rightClip));
            setSelectedAudioClipId(rightClip.id);
            commitAudioClipEdit(leftClip, false);
            commitAudioClipEdit(rightClip, false);
            CommandHistory.getInstance().record({
              name: `Split Audio Clip (${target.name})`,
              execute: () => {
                setAudioClips((prev) => prev.map((c) => (c.id === target.id ? leftClip : c)).concat(rightClip));
                commitAudioClipEdit(leftClip, false);
                commitAudioClipEdit(rightClip, false);
              },
              undo: () => {
                setAudioClips((prev) => prev.filter((c) => c.id !== rightClip.id).map((c) => (c.id === target.id ? target : c)));
                commitAudioClipEdit(target, false);
                const jb = JuceBridge.getInstance();
                if (jb.isNative()) void jb.removeAudioClip(rightClip.id);
              },
            });
            return;
          }
        }
        handleSplitAtTime();
        return;
      }

      // Ctrl+J: Consolidate selected clips
      if ((e.ctrlKey || e.metaKey) && (e.key === 'j' || e.key === 'J')) {
        e.preventDefault();
        handleConsolidateClips();
        return;
      }

      // Shift+7: Fade In to Here
      if (e.shiftKey && (e.key === '&' || e.code === 'Digit7')) {
        e.preventDefault();
        handleFadeInToTime();
        return;
      }

      // Shift+0: Fade Out from Here
      if (e.shiftKey && (e.key === ')' || e.code === 'Digit0')) {
        e.preventDefault();
        handleFadeOutFromTime();
        return;
      }

      // Shift+8 / [: Set Object Start (Crop left to cursor/playhead)
      if ((e.shiftKey && (e.key === '*' || e.code === 'Digit8')) || e.key === '[') {
        e.preventDefault();
        handleCropStart();
        return;
      }

      // Shift+9 / ]: Set Object End (Crop right to cursor/playhead)
      if ((e.shiftKey && (e.key === '(' || e.code === 'Digit9')) || e.key === ']') {
        e.preventDefault();
        handleCropEnd();
        return;
      }

      const isArrowH = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
      const isArrowV = e.key === 'ArrowUp' || e.key === 'ArrowDown';
      if (!isArrowH && !isArrowV) return;

      const gridStep = snapToGrid ? (4 / quantization) : 1;
      const fineStep = (4 / quantization) / 16;

      // Arranger Loop Selector Keyboard Control (Arrow = beat grid, Shift+Arrow = 1 bar)
      if (selectedArrangerTarget === 'loop' && isArrowH && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        const step = e.shiftKey ? 4 : gridStep;
        const delta = e.key === 'ArrowLeft' ? -step : step;
        const len = Math.max(0.25, loopState.end - loopState.start);
        const nextStart = Math.max(0, loopState.start + delta);
        midiEngine.setLoopRegion(nextStart, nextStart + len);
        setDragStatusHint(`Loop Region: Bar ${Math.floor(nextStart / 4) + 1}.${(nextStart % 4) + 1} (Len ${len}b)`);
        return;
      }

      // Arranger Cue Marker Keyboard Control (Alt+Arrow = beat grid, Shift+Alt+Arrow = 1 bar)
      if (selectedArrangerTarget === 'cue-marker' && selectedCueId && isArrowH && e.altKey) {
        e.preventDefault();
        const step = e.shiftKey ? 4 : gridStep;
        const delta = e.key === 'ArrowLeft' ? -step : step;
        setCueMarkers(prev => prev.map(cm =>
          cm.id === selectedCueId ? { ...cm, startBeat: Math.max(0, cm.startBeat + delta) } : cm
        ));
        return;
      }

      // Vertical Track Navigation helper shared across Time & Object selection modes
      const navigateTracksVertically = (dir: -1 | 1, extend: boolean, jumpEdge: boolean) => {
        const visTracks = visibleSortedTracksRef.current;
        if (visTracks.length === 0) return;
        const activeTrk = tracks[activeTrackIndex];
        const curDispIdx = Math.max(0, visTracks.findIndex(t => activeTrk && t.id === activeTrk.id));
        const targetDispIdx = jumpEdge
          ? (dir < 0 ? 0 : visTracks.length - 1)
          : Math.max(0, Math.min(visTracks.length - 1, curDispIdx + dir));

        const targetTrk = visTracks[targetDispIdx];
        const targetOrigIdx = tracks.findIndex(t => t.id === targetTrk?.id);
        if (targetOrigIdx < 0) return;

        if (extend) {
          const anchorTrk = tracks[trackSelectionAnchor];
          const anchorDispIdx = Math.max(0, visTracks.findIndex(t => anchorTrk && t.id === anchorTrk.id));
          const lo = Math.min(anchorDispIdx, targetDispIdx);
          const hi = Math.max(anchorDispIdx, targetDispIdx);
          const nextIndices = new Set<number>();
          for (let i = lo; i <= hi; i++) {
            const origI = tracks.findIndex(t => t.id === visTracks[i].id);
            if (origI >= 0) nextIndices.add(origI);
          }
          setSelectedTrackIndices(nextIndices);
          setActiveTrackIndex(targetOrigIdx);
        } else {
          setSelectedTrackIndices(new Set([targetOrigIdx]));
          setTrackSelectionAnchor(targetOrigIdx);
          setActiveTrackIndex(targetOrigIdx);
        }

        if (selectionMode === 'object') {
          const targetClips = activeClipsRef.current
            .filter(c => c.trackId === targetTrk.id || c.channel === targetTrk.channel)
            .sort((a, b) => a.start - b.start);
          if (targetClips.length > 0) {
            const curClip = activeClipsRef.current.find(c => c.id === selectedClipId);
            const focusClip = curClip
              ? targetClips.find(c => c.start <= curClip.start + curClip.duration && c.start + c.duration >= curClip.start) || targetClips[0]
              : targetClips[0];
            setSelectedClipId(focusClip.id);
            if (extend) {
              setSelectedClipIds(s => new Set([...s, focusClip.id]));
            } else {
              setSelectedClipIds(new Set([focusClip.id]));
            }
          }
        }
      };

      // Time Selection Mode Navigation
      if (selectionMode === 'time') {
        e.preventDefault();
        if (isArrowV) {
          navigateTracksVertically(e.key === 'ArrowUp' ? -1 : 1, e.shiftKey, e.ctrlKey || e.metaKey);
          return;
        }
        if (e.altKey) {
          const step = e.shiftKey ? fineStep : (4 / quantization);
          const delta = e.key === 'ArrowLeft' ? -step : step;
          setTimeSelection(prev => {
            const baseStart = prev ? prev.start : currentTime;
            const span = prev ? (prev.end - prev.start) : 0;
            const nextStart = Math.max(0, baseStart + delta);
            midiEngine.setTime(nextStart);
            return { start: nextStart, end: nextStart + span };
          });
        } else if (e.ctrlKey || e.metaKey) {
          handleNavigateTimeEvents(e.key === 'ArrowLeft' ? 'first' : 'last', e.shiftKey);
        } else {
          handleNavigateTimeEvents(e.key === 'ArrowLeft' ? 'prev' : 'next', e.shiftKey);
        }
        return;
      }

      // Object Navigation & Mouseless Nudging in Object Mode
      if (selectionMode === 'object') {
        if (isArrowV) {
          e.preventDefault();
          navigateTracksVertically(e.key === 'ArrowUp' ? -1 : 1, e.shiftKey, e.ctrlKey || e.metaKey);
          return;
        }
        if (!(selectedClipId || selectedClipIds.size > 0)) return;
        e.preventDefault();

        if (e.altKey) {
          const step = e.shiftKey ? fineStep : gridStep;
          const delta = e.key === 'ArrowLeft' ? -step : step;
          const affectedTrackIds = new Set<string>();
          const affectedChannels = new Set<number>();
          const nextClips = activeClipsRef.current.map(c => {
            if (!(selectedClipIds.has(c.id) || c.id === selectedClipId)) return c;
            const rawNext = Math.max(0, c.start + delta);
            const nextStart = e.shiftKey || !snapToGrid
              ? rawNext
              : Math.max(0, Math.round(rawNext / gridStep) * gridStep);
            const actualDelta = nextStart - c.start;
            affectedTrackIds.add(c.trackId);
            affectedChannels.add(c.channel);
            if (automationFollow && Math.abs(actualDelta) > 0.0001) {
              const tIdx = tracks.findIndex(t => t.id === c.trackId || t.channel === c.channel);
              if (tIdx >= 0) shiftAutomationForClipMove(tIdx, c.start, c.duration, actualDelta);
            }
            return { ...c, start: nextStart };
          });
          setActiveClips(nextClips);
          if (affectedTrackIds.size > 0 || affectedChannels.size > 0) {
            syncClipsToTrackNotes(nextClips, affectedTrackIds, affectedChannels);
          }
        } else {
          const clips = activeClipsRef.current;
          const current = clips.find(c => c.id === selectedClipId);
          if (!current) return;
          const trackClips = clips.filter(c => c.trackId === current.trackId).sort((a, b) => a.start - b.start);
          const idx = trackClips.findIndex(c => c.id === current.id);
          const nextIdx = e.key === 'ArrowLeft' ? idx - 1 : idx + 1;
          if (nextIdx >= 0 && nextIdx < trackClips.length) {
            const targetClip = trackClips[nextIdx];
            setSelectedClipId(targetClip.id);
            if (e.shiftKey) {
              setSelectedClipIds(s => new Set([...s, targetClip.id]));
            } else {
              setSelectedClipIds(new Set([targetClip.id]));
            }
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectionMode, selectedClipId, selectedClipIds, quantization, snapToGrid,
    selectedArrangerTarget, selectedCueId, loopState, activeTrackIndex, trackSelectionAnchor,
    tracks, currentTime, automationFollow,
    handleDeleteClips, handleToggleSelectionMode, handleDuplicateClip, handleSplitAtTime,
    handleConsolidateClips, handleCropStart, handleCropEnd, handleFadeInToTime,
    handleFadeOutFromTime, handleGroupSelectionIntoClip, handleNavigateTimeEvents,
    setActiveClips, syncClipsToTrackNotes, shiftAutomationForClipMove
  ]);

  // Focus management for integration
  useEffect(() => {
    const handleFocus = () => {
      integration.setFocusedComponent('arrange-view');
    };
    
    const container = arrangeRef.current;
    if (container) {
      container.addEventListener('mousedown', handleFocus);
      container.addEventListener('focus', handleFocus);
      return () => {
        container.removeEventListener('mousedown', handleFocus);
        container.removeEventListener('focus', handleFocus);
      };
    }
  }, [integration]);
  
  const pixelToTimeRaw = useCallback((pixel: number): number => {
    // Pure conversion without snapping: 4 beats per bar, 1 bar = gridWidth * zoom pixels
    return (pixel / (gridWidth * zoom)) * 4;
  }, [gridWidth, zoom]);

  const snapTimeToGrid = useCallback((beats: number): number => {
    if (!snapToGrid) return Math.max(0, beats);
    // quantization: 1 = bar (4 beats), 4 = 1/4 note (1 beat), 16 = 1/16 note (0.25 beat), etc.
    // Snap step in quarter note beats is 4 / quantization
    const snapStep = 4 / quantization;
    return Math.max(0, Math.round(beats / snapStep) * snapStep);
  }, [snapToGrid, quantization]);

  const pixelToTime = useCallback((pixel: number): number => {
    const rawBeats = pixelToTimeRaw(pixel);
    return snapTimeToGrid(rawBeats);
  }, [pixelToTimeRaw, snapTimeToGrid]);

  const getTrackAtY = useCallback((y: number): number => {
    return Math.floor((y + scrollY) / trackHeight);
  }, [trackHeight, scrollY]);
  
  const getNoteVerticalPosition = useCallback((trackIndex: number): number => {
    // Position notes based on track index for arrange view layout
    return (trackIndex * trackHeight) + (trackHeight - noteHeight) / 2;
  }, [trackHeight, noteHeight]);

  // Sort tracks in DAW order (Drums, Bass, Lead, etc.)
  const sortedTracks = React.useMemo(() => {
    return [...tracks].sort((a, b) => {
      const getTrackTypeOrder = (trackName: string) => {
        const name = trackName.toLowerCase();
        if (name.includes('drum')) return TRACK_TYPES.DRUMS.order;
        if (name.includes('bass')) return TRACK_TYPES.BASS.order;
        if (name.includes('lead')) return TRACK_TYPES.LEAD.order;
        if (name.includes('pad')) return TRACK_TYPES.PAD.order;
        return TRACK_TYPES.FX.order;
      };
      
      return getTrackTypeOrder(a.name) - getTrackTypeOrder(b.name);
    });
  }, [tracks]);

  const visibleGroups = React.useMemo(
    () => ARRANGER_GROUPS.filter(g => activeGroupContext === 'all' || g.id === activeGroupContext),
    [activeGroupContext]
  );

  const visibleSortedTracks = React.useMemo(() => {
    let base = sortedTracks;
    if (activeGroupContext !== 'all') {
      const grp = ARRANGER_GROUPS.find(g => g.id === activeGroupContext);
      base = grp ? sortedTracks.filter(t => grp.channels.includes(t.channel)) : sortedTracks;
    }
    if (collapsedFolders.size > 0) {
      const hiddenChannels = new Set<number>();
      FOLDER_GROUPS.forEach((fg) => {
        if (collapsedFolders.has(fg.id)) fg.channels.forEach((ch) => hiddenChannels.add(ch));
      });
      base = base.filter((t) => !hiddenChannels.has(t.channel));
    }
    return base;
  }, [sortedTracks, activeGroupContext, collapsedFolders, FOLDER_GROUPS]);
  visibleSortedTracksRef.current = visibleSortedTracks;

  // Enhanced note hit detection with proper coordinate handling
  const getNoteAtPosition = useCallback((mouseX: number, mouseY: number) => {
    // Adjust coordinates for track list and scroll
    const timelineX = mouseX - trackListWidth + scrollX;
    const adjustedY = mouseY + scrollY;
    
    const displayIndex = Math.floor(adjustedY / trackHeight);
    const time = pixelToTime(timelineX);
    
    if (displayIndex < 0 || displayIndex >= sortedTracks.length) return null;
    
    const track = sortedTracks[displayIndex];
    return track.notes.find(note => {
      const noteStart = note.start;
      const noteEnd = noteStart + note.duration;
      const noteTop = (displayIndex * trackHeight) + (trackHeight - noteHeight) / 2 - scrollY;
      const noteBottom = noteTop + noteHeight;
      
      return time >= noteStart && time <= noteEnd &&
             mouseY >= noteTop && mouseY <= noteBottom;
    }) || null;
  }, [sortedTracks, trackListWidth, scrollX, scrollY, trackHeight, pixelToTime, noteHeight]);

  // Enhanced note selection with range support using integration
  const selectNoteLocal = useCallback((noteId: string, mode: 'single' | 'toggle' | 'range' = 'single') => {
    // Find the track for this note
    let trackId = '';
    for (let i = 0; i < tracks.length; i++) {
      if (tracks[i].notes.some(note => note.id === noteId)) {
        trackId = i.toString();
        break;
      }
    }
    
    switch (mode) {
      case 'single':
        integration.selectNote(noteId, trackId, true);
        setLastSelectedNote(noteId);
        break;
        
      case 'toggle':
        if (selectedNotes.has(noteId)) {
          integration.clearSelection();
          if (lastSelectedNote === noteId) {
            setLastSelectedNote(selectedNotes.size > 0 ? Array.from(selectedNotes)[0] : null);
          }
        } else {
          integration.selectNote(noteId, trackId, false);
          setLastSelectedNote(noteId);
        }
        break;
        
      case 'range':
        // For range, collect all notes and use selectMultipleNotes
        if (lastSelectedNote && lastSelectedNote !== noteId) {
          const allNotes: { id: string; start: number; track: number }[] = [];
          tracks.forEach((track, trackIndex) => {
            track.notes.forEach(note => {
              allNotes.push({ id: note.id, start: note.start, track: trackIndex });
            });
          });
          
          allNotes.sort((a, b) => a.track - b.track || a.start - b.start);
          
          const lastIndex = allNotes.findIndex(n => n.id === lastSelectedNote);
          const currentIndex = allNotes.findIndex(n => n.id === noteId);
          
          if (lastIndex !== -1 && currentIndex !== -1) {
            const start = Math.min(lastIndex, currentIndex);
            const end = Math.max(lastIndex, currentIndex);
            const noteIds = allNotes.slice(start, end + 1).map(n => n.id);
            integration.selectMultipleNotes(noteIds, trackId);
          }
        }
        integration.selectNote(noteId, trackId, false);
        setLastSelectedNote(noteId);
        break;
    }
  }, [tracks, lastSelectedNote, selectedNotes, integration]);
  
  // Note: updateNotes and deleteNotes are now handled by integration
  
  // Mouse event handlers
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    setClipContextMenu(null);
    setGroupContextMenu(null);
    if (!arrangeRef.current) return;
    
    const rect = arrangeRef.current.getBoundingClientRect();
    const rawX = e.clientX - rect.left;
    const rawY = e.clientY - rect.top;
    
    // No need to subtract time ruler height since arrangeRef is positioned below it
    const y = rawY;
    
    // Check if clicked in track list area
    if (rawX < trackListWidth) return;
    
    const x = rawX - trackListWidth;
    const harmonicOffset = (showHarmonicLane ? 38 : 0) + (visibleGroups.length * 32);
    const adjustedContentY = Math.max(0, y + scrollY - harmonicOffset);
    const trackDisplayIndex = Math.floor(adjustedContentY / trackHeight);
    const time = pixelToTime(x + scrollX);
    if (e.button === 0 && selectedTool !== 'eraser') {
      const clickedBeat = Math.max(0, snapTimeToGrid(pixelToTimeRaw(x + scrollX)));
      playheadStore.setBeats(clickedBeat);
      midiEngine.setTime(clickedBeat);
    }
    // Map display index to actual track index using visibleSortedTracks
    if (trackDisplayIndex < 0 || trackDisplayIndex >= visibleSortedTracks.length) return;
    const track = visibleSortedTracks[trackDisplayIndex];
    const trackIndex = tracks.findIndex(t => t === track);
    const hasClipsForTrack = groupNotesInClips && activeClips.some(c => c.trackId === track.id || c.channel === track.channel);
    
    // Check if clicking on an existing raw note (when ungrouped or track has no clips)
    let clickedNote: MidiNote | null = null;
    
    if (!hasClipsForTrack && trackIndex >= 0 && trackIndex < tracks.length) {
      const trackRelativeY = adjustedContentY - (trackDisplayIndex * trackHeight);
      const adjustedX = x + scrollX;
      for (const note of track.notes) {
        const noteX = timeToPixel(note.start);
        const noteRelY = getRawNoteLaneY(note.note);
        const noteWidth = Math.max(timeToPixel(note.duration), 20);
        
        if (adjustedX >= noteX && adjustedX <= noteX + noteWidth &&
            trackRelativeY >= noteRelY && trackRelativeY <= noteRelY + noteHeight) {
          clickedNote = note;
          break;
        }
      }
    }
    
    if (clickedNote) {
      // Clicked on a note
      if (selectedTool === 'selector' || selectedTool === 'move') {
        const selectionMode = e.ctrlKey ? 'toggle' : e.shiftKey ? 'range' : 'single';
        selectNoteLocal(clickedNote.id, selectionMode);
        
        // Always allow moving after selection
        const originalPositions = new Map<string, { start: number; track: number }>();
        
        // Use current selection if clicked note is selected, otherwise just the clicked note
        const notesToMove = selectedNotes.has(clickedNote.id) 
          ? selectedNotes 
          : new Set([clickedNote.id]);
          
        notesToMove.forEach(noteId => {
          tracks.forEach((track, tIndex) => {
            const note = track.notes.find(n => n.id === noteId);
            if (note) {
              originalPositions.set(noteId, { start: note.start, track: tIndex });
            }
          });
        });
        
        setDragState({
          type: 'move',
          startX: x,
          startY: y,
          currentX: x,
          currentY: y,
          originalNotePositions: originalPositions
        });
      } else if (selectedTool === 'eraser') {
        // Delete note or selected group
        const notesToDelete = selectedNotes.has(clickedNote.id) && selectedNotes.size > 1
          ? selectedNotes
          : new Set([clickedNote.id]);
        deleteNotes(notesToDelete);
      }
    } else {
      // Clicked on empty space
      if (selectedTool === 'pencil') {
        // Add new note
        if (trackIndex >= 0 && trackIndex < tracks.length) {
          // Calculate relative Y position within the track row for pitch mapping
          const trackRelativeY = y - (trackDisplayIndex * trackHeight);
          const pitch = 60 + (Math.floor(trackRelativeY / (noteHeight + 2)) % 12);
          
          const newNote: Omit<MidiNote, 'id'> = {
            note: pitch,
            velocity: 100,
            start: time,
            duration: snapToGrid ? 4 / quantization : 0.5,
            track: trackIndex,
            channel: tracks[trackIndex].channel
          };
          

          onNoteAdd(trackIndex, newNote);
        }
      } else if (selectionMode === 'time') {
        // Bitwig Time Selection Click (single point) or Drag (range + multi-track)
        const snappedTime = snapTimeToGrid(time);
        setSelectedArrangerTarget('clips');
        if (trackIndex >= 0) {
          setActiveTrackIndex(trackIndex);
          if (e.shiftKey) {
            const anchorVisIdx = Math.max(0, visibleSortedTracks.findIndex(t => tracks[trackSelectionAnchor]?.id === t.id));
            const lo = Math.min(anchorVisIdx, trackDisplayIndex);
            const hi = Math.max(anchorVisIdx, trackDisplayIndex);
            const nextIdxs = new Set<number>();
            for (let i = lo; i <= hi; i++) {
              const origI = tracks.findIndex(t => t.id === visibleSortedTracks[i].id);
              if (origI >= 0) nextIdxs.add(origI);
            }
            setSelectedTrackIndices(nextIdxs);
          } else {
            setSelectedTrackIndices(new Set([trackIndex]));
            setTrackSelectionAnchor(trackIndex);
          }
        }
        if (e.shiftKey && timeSelectionAnchor !== null) {
          setTimeSelection({ start: Math.min(timeSelectionAnchor, snappedTime), end: Math.max(timeSelectionAnchor, snappedTime) });
        } else {
          setTimeSelection({ start: snappedTime, end: snappedTime });
          setTimeSelectionAnchor(snappedTime);
        }
        midiEngine.setTime(snappedTime);
        setDragState({
          type: 'time-select' as any,
          startX: x,
          startY: y,
          currentX: x,
          currentY: y,
          originalNotePositions: new Map()
        });
      } else if (selectedTool === 'selector') {
        // Clear clip selection if clicking empty arrangement space without modifiers
        if (!e.shiftKey && !e.ctrlKey) {
          setSelectedClipId(null);
          setSelectedClipIds(new Set());
          setTimeSelection(null);
        }
        // Start selection rectangle
        if (!e.ctrlKey && !e.shiftKey) {
          integration.clearSelection(); // Clear selection if no modifiers
        }
        
        setDragState({
          type: 'select',
          startX: x,
          startY: y,
          currentX: x,
          currentY: y,
          originalNotePositions: new Map()
        });
      } else if (selectedTool === 'loop') {
        // Start loop region selection
        const snappedStart = snapTimeToGrid(time);
        const minAllowed = snapToGrid ? Math.max(0.25, 4 / quantization) : 0.25;
        midiEngine.setLoop(true);
        midiEngine.setLoopRegion(snappedStart, snappedStart + minAllowed);
        setDragState({
          type: 'loop-create',
          startX: x,
          startY: y,
          currentX: x,
          currentY: y,
          originalNotePositions: new Map()
        });
      }
    }
    
    e.preventDefault();
  }, [selectedTool, tracks, getTrackAtY, pixelToTime, timeToPixel, getNoteVerticalPosition, getRawNoteLaneY,
      scrollX, scrollY, trackHeight, noteHeight, trackListWidth, selectNoteLocal, selectedNotes,
      deleteNotes, onNoteAdd, snapToGrid, quantization, groupNotesInClips, activeClips, showHarmonicLane]);
  
  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!arrangeRef.current || dragState.type === 'none') return;
    
    const rect = arrangeRef.current.getBoundingClientRect();
    const rawX = e.clientX - rect.left;
    const rawY = e.clientY - rect.top;
    
    // Account for track list width only (no time ruler offset needed)
    const x = rawX - trackListWidth;
    const y = rawY;
    
    setDragState(prev => ({ ...prev, currentX: x, currentY: y }));
    
    if (dragState.type === 'move') {
      // Update note positions in real-time
      const deltaX = x - dragState.startX;
      const deltaTime = pixelToTime(deltaX + scrollX) - pixelToTime(scrollX);
      
      const noteUpdates = new Map<string, Partial<MidiNote>>();
      
      dragState.originalNotePositions.forEach((original, noteId) => {
        const newStart = Math.max(0, original.start + deltaTime);
        const snappedStart = snapToGrid ? Math.round(newStart * quantization) / quantization : newStart;
        noteUpdates.set(noteId, { start: snappedStart });
      });
      
      // Apply updates immediately for real-time feedback
      updateNotes(noteUpdates);
    } else if (dragState.type === 'loop-create') {
      const startTime = pixelToTimeRaw(dragState.startX + scrollX);
      const curTime = pixelToTimeRaw(x + scrollX);
      const minTime = Math.min(startTime, curTime);
      const maxTime = Math.max(startTime, curTime);
      const snappedMin = snapTimeToGrid(minTime);
      const snappedMax = snapTimeToGrid(maxTime);
      const minAllowed = snapToGrid ? Math.max(0.25, 4 / quantization) : 0.25;
      midiEngine.setLoopRegion(snappedMin, Math.max(snappedMin + minAllowed, snappedMax));
    } else if (dragState.type === 'loop-end') {
      const curTime = pixelToTimeRaw(x + scrollX);
      const currentStart = dragState.initialLoopBounds?.start ?? loopState.start;
      const minAllowed = snapToGrid ? Math.max(0.25, 4 / quantization) : 0.25;
      const snappedEnd = Math.max(currentStart + minAllowed, snapTimeToGrid(curTime));
      midiEngine.setLoopRegion(currentStart, snappedEnd);
    } else if (dragState.type === 'loop-move') {
      if (dragState.initialLoopBounds) {
        const loopLen = dragState.initialLoopBounds.end - dragState.initialLoopBounds.start;
        const deltaX = x - dragState.startX;
        const deltaBeats = pixelToTimeRaw(deltaX);
        const rawNewStart = Math.max(0, dragState.initialLoopBounds.start + deltaBeats);
        const snappedStart = snapTimeToGrid(rawNewStart);
        midiEngine.setLoopRegion(snappedStart, snappedStart + loopLen);
      }
    } else if (dragState.type === 'loop-start') {
      const curTime = pixelToTimeRaw(x + scrollX);
      const currentEnd = dragState.initialLoopBounds?.end ?? loopState.end;
      const minAllowed = snapToGrid ? Math.max(0.25, 4 / quantization) : 0.25;
      const snappedStart = Math.max(0, Math.min(currentEnd - minAllowed, snapTimeToGrid(curTime)));
      midiEngine.setLoopRegion(snappedStart, currentEnd);
    } else if ((dragState as any).type === 'time-select') {
      const startTime = pixelToTimeRaw(dragState.startX + scrollX);
      const curTime = pixelToTimeRaw(x + scrollX);
      const minTime = snapTimeToGrid(Math.min(startTime, curTime));
      const maxTime = snapTimeToGrid(Math.max(startTime, curTime));
      const hasDraggedHoriz = Math.abs(x - dragState.startX) > 3;
      setTimeSelection({
        start: minTime,
        end: hasDraggedHoriz ? Math.max(minTime + (snapToGrid ? 4 / quantization : 0.25), maxTime) : minTime
      });
      const harmonicOffset = (showHarmonicLane ? 38 : 0) + (visibleGroups.length * 32);
      const startDisp = Math.max(0, Math.min(visibleSortedTracks.length - 1, Math.floor((dragState.startY + scrollY - harmonicOffset) / trackHeight)));
      const curDisp = Math.max(0, Math.min(visibleSortedTracks.length - 1, Math.floor((y + scrollY - harmonicOffset) / trackHeight)));
      const lo = Math.min(startDisp, curDisp);
      const hi = Math.max(startDisp, curDisp);
      const rangeIdxs = new Set<number>();
      for (let i = lo; i <= hi; i++) {
        const origI = tracks.findIndex(t => t.id === visibleSortedTracks[i]?.id);
        if (origI >= 0) rangeIdxs.add(origI);
      }
      if (rangeIdxs.size > 0) setSelectedTrackIndices(rangeIdxs);
    } else if (dragState.type === 'select') {
      // Update selection based on rectangle
      const minX = Math.min(dragState.startX, x);
      const maxX = Math.max(dragState.startX, x);
      const minY = Math.min(dragState.startY, y);
      const maxY = Math.max(dragState.startY, y);
      
      const notesInSelection = new Set<string>();
      const harmonicOffset = (showHarmonicLane ? 38 : 0) + (visibleGroups.length * 32);
      
      visibleSortedTracks.forEach((track, displayIndex) => {
        const hasClipsForTrack = groupNotesInClips && activeClips.some(c => c.trackId === track.id || c.channel === track.channel);
        if (hasClipsForTrack) return;
        track.notes.forEach(note => {
          const noteX = timeToPixel(note.start);
          const noteY = (displayIndex * trackHeight) + harmonicOffset + getRawNoteLaneY(note.note);
          const noteWidth = Math.max(timeToPixel(note.duration), 20);
          
          const adjustedMinX = minX + scrollX;
          const adjustedMaxX = maxX + scrollX;
          const adjustedMinY = minY + scrollY;
          const adjustedMaxY = maxY + scrollY;
          
          if (noteX + noteWidth >= adjustedMinX && noteX <= adjustedMaxX &&
              noteY + noteHeight >= adjustedMinY && noteY <= adjustedMaxY) {
            notesInSelection.add(note.id);
          }
        });
      });
      
      integration.selectMultipleNotes(Array.from(notesInSelection), '0');
    }
  }, [dragState, arrangeRef, trackListWidth, pixelToTime, pixelToTimeRaw, snapTimeToGrid, scrollX, scrollY, snapToGrid, quantization,
      updateNotes, visibleSortedTracks, visibleGroups.length, timeToPixel, getRawNoteLaneY, trackHeight, noteHeight, loopState.end, showHarmonicLane, groupNotesInClips, activeClips, integration]);
  
  const handleMouseUp = useCallback(() => {
    setDragState({
      type: 'none',
      startX: 0,
      startY: 0,
      currentX: 0,
      currentY: 0,
      originalNotePositions: new Map()
    });
  }, []);
  
  // Global mouse events
  useEffect(() => {
    if (dragState.type !== 'none') {
      const handleGlobalMouseMove = (e: MouseEvent) => {
        if (arrangeRef.current) {
          const rect = arrangeRef.current.getBoundingClientRect();
          const rawX = e.clientX - rect.left;
          const rawY = e.clientY - rect.top;
          
          // Apply same coordinate transformations as mouseDown
          const x = rawX - trackListWidth;
          const y = rawY; // No time ruler offset needed
          
          setDragState(prev => ({ ...prev, currentX: x, currentY: y }));
          
          if (dragState.type === 'move') {
            const deltaX = x - dragState.startX;
            const deltaTime = pixelToTime(deltaX + scrollX) - pixelToTime(scrollX);
            
            const noteUpdates = new Map<string, Partial<MidiNote>>();
            
            dragState.originalNotePositions.forEach((original, noteId) => {
              const newStart = Math.max(0, original.start + deltaTime);
              const snappedStart = snapToGrid ? Math.round(newStart * quantization) / quantization : newStart;
              noteUpdates.set(noteId, { start: snappedStart });
            });
            
            updateNotes(noteUpdates);
          } else if (dragState.type === 'loop-create') {
            const rulerRect = rulerRef.current?.getBoundingClientRect();
            const lx = rulerRect ? e.clientX - rulerRect.left : x;
            const startTime = pixelToTimeRaw(dragState.startX + scrollX);
            const curTime = pixelToTimeRaw(lx + scrollX);
            const minTime = Math.min(startTime, curTime);
            const maxTime = Math.max(startTime, curTime);
            const snappedMin = snapTimeToGrid(minTime);
            const snappedMax = snapTimeToGrid(maxTime);
            const minAllowed = snapToGrid ? Math.max(0.25, 4 / quantization) : 0.25;
            midiEngine.setLoopRegion(snappedMin, Math.max(snappedMin + minAllowed, snappedMax));
          } else if (dragState.type === 'loop-end') {
            const rulerRect = rulerRef.current?.getBoundingClientRect();
            const lx = rulerRect ? e.clientX - rulerRect.left : x;
            const curTime = pixelToTimeRaw(lx + scrollX);
            const currentStart = dragState.initialLoopBounds?.start ?? loopState.start;
            const minAllowed = snapToGrid ? Math.max(0.25, 4 / quantization) : 0.25;
            const snappedEnd = Math.max(currentStart + minAllowed, snapTimeToGrid(curTime));
            midiEngine.setLoopRegion(currentStart, snappedEnd);
          } else if (dragState.type === 'loop-move') {
            if (dragState.initialLoopBounds) {
              const rulerRect = rulerRef.current?.getBoundingClientRect();
              const lx = rulerRect ? e.clientX - rulerRect.left : x;
              const loopLen = dragState.initialLoopBounds.end - dragState.initialLoopBounds.start;
              const deltaX = lx - dragState.startX;
              const deltaBeats = pixelToTimeRaw(deltaX);
              const rawNewStart = Math.max(0, dragState.initialLoopBounds.start + deltaBeats);
              const snappedStart = snapTimeToGrid(rawNewStart);
              midiEngine.setLoopRegion(snappedStart, snappedStart + loopLen);
            }
          } else if (dragState.type === 'loop-start') {
            const rulerRect = rulerRef.current?.getBoundingClientRect();
            const lx = rulerRect ? e.clientX - rulerRect.left : x;
            const curTime = pixelToTimeRaw(lx + scrollX);
            const currentEnd = dragState.initialLoopBounds?.end ?? loopState.end;
            const minAllowed = snapToGrid ? Math.max(0.25, 4 / quantization) : 0.25;
            const snappedStart = Math.max(0, Math.min(currentEnd - minAllowed, snapTimeToGrid(curTime)));
            midiEngine.setLoopRegion(snappedStart, currentEnd);
          }
        }
      };
      
      const handleGlobalMouseUp = () => {
        if (
          dragState.type === 'loop-create' ||
          dragState.type === 'loop-start' ||
          dragState.type === 'loop-end' ||
          dragState.type === 'loop-move'
        ) {
          const ts = midiEngine.getTransportState();
          const loopStart = ts.loopStart ?? loopState.start;
          const loopEnd = ts.loopEnd ?? loopState.end;
          const loopEnabled = Boolean(loopState.enabled);
          const jb = JuceBridge.getInstance();
          timelineStateStore.update(
            { loopEnabled, loopStart, loopEnd },
            TimelineChangeFlags.Loop
          );
          if (jb.isNative()) {
            void jb.setLoopRegion(loopEnabled, loopStart, loopEnd, true);
          }
          if (isPlaying && loopEnabled) {
            midiEngine.setTime(loopStart);
            playheadStore.setBeats(loopStart);
          }
        }
        setDragState({
          type: 'none',
          startX: 0,
          startY: 0,
          currentX: 0,
          currentY: 0,
          originalNotePositions: new Map()
        });
      };
      
      document.addEventListener('mousemove', handleGlobalMouseMove);
      document.addEventListener('mouseup', handleGlobalMouseUp);
      
      return () => {
        document.removeEventListener('mousemove', handleGlobalMouseMove);
        document.removeEventListener('mouseup', handleGlobalMouseUp);
      };
    }
  }, [dragState, trackListWidth, pixelToTime, pixelToTimeRaw, snapTimeToGrid, scrollX, snapToGrid, quantization, updateNotes, loopState.end]);
  
  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      
      switch (e.key) {
        case 'Delete':
        case 'Backspace':
          if (selectedNotes.size > 0) {
            e.preventDefault();
            deleteNotes(selectedNotes);
          }
          break;
          
        case 'a':
          if (e.ctrlKey) {
            e.preventDefault();
            const allNoteIds = new Set<string>();
            tracks.forEach(track => {
              track.notes.forEach(note => allNoteIds.add(note.id));
            });
            integration.selectMultipleNotes(Array.from(allNoteIds), '0');
          }
          break;
          
        case 'Escape':
          integration.clearSelection();
          break;

        // Copy/Paste/Cut System
        case 'c':
          if (e.ctrlKey && selectedNotes.size > 0) {
            e.preventDefault();
            copySelectedNotes();
          }
          break;
        case 'v':
          if (e.ctrlKey && clipboard) {
            e.preventDefault();
            pasteNotes();
          }
          break;
        case 'x':
          if (e.ctrlKey && selectedNotes.size > 0) {
            e.preventDefault();
            cutSelectedNotes();
          }
          break;

        // Duplicate with Ctrl+D
        case 'd':
          if (e.ctrlKey && selectedNotes.size > 0) {
            e.preventDefault();
            duplicateSelectedNotes();
          }
          break;

        // Quantize with Q
        case 'q':
          if (!e.ctrlKey && selectedNotes.size > 0) {
            e.preventDefault();
            quantizeSelectedNotes();
          }
          break;
          
        case '1':
          if (!e.ctrlKey && !e.altKey) setSelectedTool('pencil');
          break;
        case '2':
          if (!e.ctrlKey && !e.altKey) setSelectedTool('selector');
          break;
        case '3':
          if (!e.ctrlKey && !e.altKey) setSelectedTool('move');
          break;
        case '4':
          if (!e.ctrlKey && !e.altKey) setSelectedTool('eraser');
          break;
        case '5':
          if (!e.ctrlKey && !e.altKey) setSelectedTool('loop');
          break;
        case '6':
          if (!e.ctrlKey && !e.altKey) setSelectedTool('split');
          break;
      }
    };
    
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [selectedNotes, tracks, deleteNotes, clipboard]);

  // Copy/Paste Functions
  const copySelectedNotes = useCallback(() => {
    const notesToCopy: MidiNote[] = [];
    let earliestTime = Infinity;
    
    tracks.forEach(track => {
      track.notes.forEach(note => {
        if (selectedNotes.has(note.id)) {
          notesToCopy.push({...note});
          earliestTime = Math.min(earliestTime, note.start);
        }
      });
    });
    
    if (notesToCopy.length > 0) {
      setClipboard({ notes: notesToCopy, originTime: earliestTime });
      console.log(`Copied ${notesToCopy.length} notes to clipboard`);
    }
  }, [selectedNotes, tracks]);

  const pasteNotes = useCallback(() => {
    if (!clipboard) return;
    
    const currentTime = 0; // Could be playhead position
    const timeOffset = currentTime - clipboard.originTime;
    
    const newNotes: Array<{trackIndex: number, note: Omit<MidiNote, 'id'>}> = [];
    
    clipboard.notes.forEach(note => {
      const targetTrackIndex = tracks.findIndex(t => t.channel === note.channel);
      if (targetTrackIndex >= 0) {
        newNotes.push({
          trackIndex: targetTrackIndex,
          note: {
            note: note.note,
            velocity: note.velocity,
            start: Math.max(0, note.start + timeOffset),
            duration: note.duration,
            track: targetTrackIndex,
            channel: note.channel
          }
        });
      }
    });
    
    // Add all pasted notes
    newNotes.forEach(({trackIndex, note}) => {
      onNoteAdd(trackIndex, note);
    });
    
    console.log(`Pasted ${newNotes.length} notes`);
  }, [clipboard, tracks, onNoteAdd]);

  const cutSelectedNotes = useCallback(() => {
    copySelectedNotes();
    deleteNotes(selectedNotes);
  }, [copySelectedNotes, deleteNotes, selectedNotes]);

  const duplicateSelectedNotes = useCallback(() => {
    copySelectedNotes();
    pasteNotes();
  }, [copySelectedNotes, pasteNotes]);

  const quantizeSelectedNotes = useCallback(() => {
    const noteUpdates = new Map<string, Partial<MidiNote>>();
    
    tracks.forEach(track => {
      track.notes.forEach(note => {
        if (selectedNotes.has(note.id)) {
          const quantizedStart = Math.round(note.start * quantization) / quantization;
          noteUpdates.set(note.id, { start: quantizedStart });
        }
      });
    });
    
    if (noteUpdates.size > 0) {
      updateNotes(noteUpdates);
      console.log(`Quantized ${noteUpdates.size} notes to 1/${quantization}`);
    }
  }, [selectedNotes, tracks, quantization, updateNotes]);

  return (
    <div className="midi-arrange-view flex flex-col h-full min-h-[550px] smokey-panel rounded-lg border border-white/10 overflow-hidden relative">
      {/* Header & Sticky Toolbar */}
      <div className="bg-gradient-to-b from-[#151724]/95 to-[#0b0c14]/95 backdrop-blur-md p-3.5 border-b border-white/10 flex-shrink-0 sticky top-0 z-50 shadow-[0_12px_32px_rgba(0,0,0,0.85)]">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center space-x-3">
            <h2 className="text-xl font-semibold text-dnb-primary orbitron">
              🎛️ MIDI Arrange
            </h2>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-950/80 text-cyan-300 border border-cyan-800/40">
              📁 Drag & Drop MIDI / WAV enabled
            </span>

            {/* Bitwig Project Hierarchy Navigation Menu (Project / Group Contexts) */}
            <div className="flex items-center space-x-1 smokey-well px-2 py-0.5 rounded-lg border border-purple-500/30 text-[11px] font-mono">
              <span className="text-gray-400 text-[10px] uppercase">Context:</span>
              <select
                value={activeGroupContext}
                onChange={e => setActiveGroupContext(e.target.value as any)}
                className="bg-transparent text-cyan-300 font-bold outline-none cursor-pointer"
                title="Project Hierarchy Navigation (Enter Group Track or View Entire Project)"
              >
                <option value="all" className="bg-[#0e101a] text-cyan-300">📁 Project (All Groups)</option>
                {ARRANGER_GROUPS.map(g => (
                  <option key={g.id} value={g.id} className="bg-[#0e101a] text-gray-200">
                    {g.name}
                  </option>
                ))}
              </select>
              {activeGroupContext !== 'all' && (
                <button
                  onClick={() => setActiveGroupContext('all')}
                  className="p-1 rounded bg-purple-900/70 hover:bg-purple-700 text-purple-200 transition"
                  title="Navigate Up to Parent Project Level"
                >
                  <CornerUpLeft className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
          
          <div className="flex items-center space-x-4 text-sm text-dnb-primary/70 mononoki">
            {onTempoChange ? (
              <MasterTempoWidget tempo={bpm} onTempoChange={onTempoChange} compact={true} />
            ) : (
              <span>BPM: {bpm}</span>
            )}
            <span>|</span>
            <span>Time: {Math.floor(currentTime / 4)}:{String(Math.floor(currentTime % 4)).padStart(2, '0')}</span>
            <span>|</span>
            <span>Selected: {selectedNotes.size}</span>
            <span>|</span>
            <span>Zoom: {Math.round(zoom * 100)}%</span>
            <button
              onClick={() => audioTrackStore.addTrack(false)}
              className="ml-2 px-3 py-1.5 rounded-lg text-xs font-mono font-bold bg-[#121622] hover:bg-sky-500/20 text-sky-300 border border-white/10 hover:border-sky-400/50 transition-all active:scale-95"
              title="Add a new dedicated Stereo Audio Track lane (supports WAV/MP3/FLAC/OGG)"
            >
              + Audio Track
            </button>
            {onGenerateFullStems && (
              <button
                onClick={onGenerateFullStems}
                className="ml-3 px-3.5 py-1.5 rounded-lg text-xs font-mono font-black uppercase tracking-wider bg-gradient-to-r from-emerald-500 to-emerald-400 text-black shadow-lg shadow-emerald-950/80 hover:brightness-110 active:scale-95 transition-all flex items-center space-x-1.5 border border-emerald-300/50"
                title="Generate synchronized DNB patterns across all 8 tracks"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>⚡ Generate All Stems</span>
              </button>
            )}
          </div>
        </div>
        
        {/* Enhanced Toolbar */}
        <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Tools */}
            <div className="flex items-center space-x-2">
              <span className="text-sm text-dnb-primary/70 mononoki">Tools:</span>
              <div className="flex space-x-1 smokey-well rounded-lg p-1 border border-white/10">
                {[
                  { id: 'pencil', icon: '✏️', label: 'Draw (1)', color: 'bg-blue-500' },
                  { id: 'selector', icon: '🎯', label: 'Select (2)', color: 'bg-green-500' },
                  { id: 'move', icon: '↔️', label: 'Move (3)', color: 'bg-purple-500' },
                  { id: 'eraser', icon: '🗑️', label: 'Erase (4)', color: 'bg-red-500' },
                  { id: 'loop', icon: '🔁', label: 'Loop (5)', color: 'bg-purple-600' },
                  { id: 'split', icon: '🔪', label: 'Knife / Quick Slice (6)', color: 'bg-amber-500' }
                ].map(tool => (
                  <button
                    key={tool.id}
                    onClick={() => setSelectedTool(tool.id as any)}
                    className={`px-3 py-2 rounded-md text-xs mononoki font-medium transition-all ${
                      selectedTool === tool.id
                        ? `${tool.color} text-white shadow-lg`
                        : 'text-dnb-primary hover:bg-dnb-primary/10 hover:text-dnb-accent'
                    }`}
                    title={tool.label}
                  >
                    {tool.icon} {tool.label.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>

            {/* ARRANGE-PRO-003: Time Selection / Range Actions (uses active Loop Range or 4 bars at playhead) */}
            <div className="flex items-center gap-1 smokey-well rounded-lg p-1 border border-purple-500/30 text-[10px] font-mono">
              <span className="px-1 text-purple-300 font-bold" title="Operates across ALL MIDI & Audio tracks using the ruler Loop/Range selection (or 4 bars at playhead)">
                Range:
              </span>
              <button
                type="button"
                onClick={() => handleRangeAction('insert-silence')}
                className="px-2 py-1 rounded bg-slate-900 hover:bg-purple-900/60 text-purple-200 border border-purple-500/30 transition"
                title="Insert Silence across all tracks at range start (shifts everything right)"
              >
                ➕ Silence
              </button>
              <button
                type="button"
                onClick={() => handleRangeAction('duplicate')}
                className="px-2 py-1 rounded bg-slate-900 hover:bg-cyan-900/60 text-cyan-200 border border-cyan-500/30 transition"
                title="Duplicate Time Range across all tracks (doubles the section & shifts later bars right)"
              >
                ⧉ Dup Sec
              </button>
              <button
                type="button"
                onClick={() => handleRangeAction('ripple-delete')}
                className="px-2 py-1 rounded bg-slate-900 hover:bg-rose-900/60 text-rose-200 border border-rose-500/30 transition"
                title="Ripple Delete Time Range across all tracks (removes range & pulls later bars left)"
              >
                ✂ Ripple Del
              </button>
            </div>

            {/* INNOV-004: Timeline Branching ("Git for Drops & Arrangements") */}
            <div className="flex items-center gap-1 smokey-well rounded-lg p-1 border border-emerald-500/30 text-[10px] font-mono">
              <span className="text-emerald-300 font-bold pl-1">🌿</span>
              <select
                value={activeBranchId}
                onChange={(e) => {
                  const notesMap: Record<string, MidiNote[]> = {};
                  tracks.forEach((t) => { notesMap[t.id] = t.notes || []; });
                  const switched = timelineBranchStore.switchBranch(e.target.value, notesMap, audioClips);
                  if (switched) {
                    tracks.forEach((t, idx) => {
                      if (switched.trackNotesById[t.id]) {
                        onTrackUpdate(idx, { notes: switched.trackNotesById[t.id] });
                      }
                    });
                    if (Array.isArray(switched.audioClips)) setAudioClips(switched.audioClips);
                    toastService.info(`🌿 Switched to Branch: ${switched.name}`);
                  }
                }}
                className="bg-slate-950 text-emerald-200 border border-emerald-700/60 rounded px-1.5 py-0.5 text-[10px] outline-none"
                title="Switch Arrangement Branch (Git for Drops)"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const notesMap: Record<string, MidiNote[]> = {};
                  tracks.forEach((t) => { notesMap[t.id] = t.notes || []; });
                  const created = timelineBranchStore.createBranch(`Drop ${branches.length}`, notesMap, audioClips);
                  toastService.success(`🌿 Branched "${created.name}" snapshot`);
                }}
                className="px-1.5 py-0.5 rounded bg-emerald-950/80 hover:bg-emerald-700 text-emerald-200 border border-emerald-500/40 font-bold"
                title="Snapshot current arrangement into a new parallel Drop/Section Branch"
              >
                + Branch
              </button>
            </div>

            {/* STUDIO-PRO-002: Unified Per-Project Working Folder + STUDIO-PRO-004: Pro Bounce Suite */}
            <div className="flex items-center gap-1 smokey-well rounded-lg p-1 border border-cyan-500/35 text-[10px] font-mono">
              <button
                type="button"
                onClick={() => {
                  const jb = JuceBridge.getInstance();
                  if (jb.isNative()) {
                    void jb.browseProjectFolder().then((ws) => {
                      if (ws?.projectName) {
                        setProjectWorkspaceName(ws.projectName);
                        setProjectWorkspaceDir(ws.rootDir || '');
                        toastService.success(`📁 Active Project Folder: ${ws.rootDir || ws.projectName}`);
                      }
                    });
                  } else {
                    const name = window.prompt('Set Project Working Folder Name:', projectWorkspaceName);
                    if (name && name.trim()) {
                      setProjectWorkspaceName(name.trim());
                      toastService.success(`📁 Active Project Folder: ${name.trim()}`);
                    }
                  }
                }}
                className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-cyan-200 border border-cyan-500/40 font-bold"
                title={projectWorkspaceDir ? `Unified Project Folder: ${projectWorkspaceDir} (Click to switch)` : 'Select or create Unified Project Working Folder (Samples, Audio, MIDI, Bounces, Renders, Templates)'}
              >
                📁 {projectWorkspaceName}
              </button>
              <button
                type="button"
                onClick={() => {
                  const jb = JuceBridge.getInstance();
                  if (jb.isNative()) {
                    void jb.saveProjectAs().then((res) => {
                      if (res?.cancelled) return;
                      if (res?.success) {
                        if (res.projectName) setProjectWorkspaceName(res.projectName);
                        if (res.rootDir) setProjectWorkspaceDir(res.rootDir);
                        toastService.success(`💾 Saved Project As "${res.projectName}" → ${res.rootDir}`);
                      } else {
                        toastService.error('Save Project As failed');
                      }
                    });
                  } else {
                    const name = window.prompt('Save Project As:', `${projectWorkspaceName}_Copy`);
                    if (name && name.trim()) {
                      setProjectWorkspaceName(name.trim());
                      toastService.success(`💾 Saved Project As "${name.trim()}"`);
                    }
                  }
                }}
                className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-emerald-200 border border-emerald-500/40 font-bold"
                title="Save Project As... (Creates a new unified Project Working Folder with Project.tracktionedit)"
              >
                💾 Save As
              </button>
              <button
                type="button"
                onClick={() => {
                  setBounceModalMode('track');
                  setBounceModalOpen(true);
                }}
                className="px-1.5 py-0.5 rounded bg-cyan-600/25 hover:bg-cyan-500/40 text-cyan-100 border border-cyan-400/50 font-bold"
                title="Bounce Track / Region / MIDI Clip or Export Master / All Tracks (Stems) + Export Settings"
              >
                ⚡ Bounce / Export
              </button>
            </div>

            {/* INNOV-007: Generative Stem Co-Pilot Prompt Macro Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleRunStemCopilot();
              }}
              className="flex items-center gap-1 smokey-well rounded-lg p-1 border border-fuchsia-500/35 text-[10px] font-mono"
            >
              <span className="text-fuchsia-300 pl-1">✨</span>
              <input
                type="text"
                value={copilotPrompt}
                onChange={(e) => setCopilotPrompt(e.target.value)}
                placeholder="Co-Pilot: e.g. bars 17-32 halftime foghorn + amen..."
                className="w-52 bg-slate-950/90 text-fuchsia-100 placeholder:text-slate-500 border border-fuchsia-900/60 rounded px-2 py-0.5 text-[10px] outline-none focus:border-fuchsia-400"
              />
              <button
                type="submit"
                disabled={!copilotPrompt.trim()}
                className="px-2 py-0.5 rounded bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-40 text-black font-bold"
                title="Run deterministic multi-track Stem Co-Pilot macro (100% undoable with Ctrl+Z)"
              >
                Go
              </button>
            </form>

            {/* Phase 3.1: Pro Piano Roll & Ghost Notes Toggles */}
            <div className="flex items-center flex-wrap gap-1.5 smokey-well rounded-lg p-1 border border-white/10">
              <button
                onClick={() => setShowPianoRoll(!showPianoRoll)}
                className={`px-3 py-1.5 rounded-md text-xs mononoki font-bold transition-all flex items-center space-x-1.5 ${
                  showPianoRoll
                    ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-cyan-300 hover:bg-cyan-950/30'
                }`}
                title="Toggle bottom multi-octave Piano Roll Drawer"
              >
                <span>🎹</span>
                <span>Piano Roll</span>
              </button>

              <button
                onClick={() => setShowGhostNotes(!showGhostNotes)}
                className={`px-2.5 py-1.5 rounded-md text-xs mononoki font-medium transition-all flex items-center space-x-1 ${
                  showGhostNotes
                    ? 'bg-purple-900/80 text-purple-200 border border-purple-500/50'
                    : 'text-gray-500 hover:text-purple-300'
                }`}
                title="Display translucent ghost notes from other tracks"
              >
                <span>👻</span>
                <span>Ghost</span>
              </button>

              <button
                onClick={() => setShowVelocityLane(!showVelocityLane)}
                className={`px-2.5 py-1.5 rounded-md text-xs mononoki font-medium transition-all flex items-center space-x-1 ${
                  showVelocityLane
                    ? 'bg-emerald-900/80 text-emerald-200 border border-emerald-500/50'
                    : 'text-gray-500 hover:text-emerald-300'
                }`}
                title="Toggle per-note velocity automation stalk lane"
              >
                <span>📊</span>
                <span>Velocity</span>
              </button>

              <button
                onClick={() => setShowHarmonicLane(!showHarmonicLane)}
                className={`px-2.5 py-1.5 rounded-md text-xs mononoki font-medium transition-all flex items-center space-x-1 ${
                  showHarmonicLane
                    ? 'bg-gradient-to-r from-purple-900 to-indigo-900 text-purple-200 border border-purple-500/70 shadow-sm'
                    : 'text-gray-500 hover:text-purple-300'
                }`}
                title="Toggle Master NeuroMod Symbolic Harmonic Lane"
              >
                <span>🎼</span>
                <span>Harmony</span>
              </button>

              {/* PRO-DAW-005: Tempo & Time-Signature Automation Track Toggle */}
              <button
                type="button"
                onClick={() => setShowTempoLane((v) => !v)}
                className={`px-2.5 py-1.5 rounded-md text-xs mononoki font-medium transition-all flex items-center space-x-1 ${
                  showTempoLane
                    ? 'bg-amber-600/35 text-amber-200 border border-amber-400/70 shadow-sm'
                    : 'text-gray-500 hover:text-amber-300'
                }`}
                title="Toggle Piecewise-Linear Tempo & Time-Signature Automation Track"
              >
                <span>⏱️</span>
                <span>Tempo ({timeSignature})</span>
              </button>

              {/* ARRANGE-PRO-002: Collapsible Folder Track Bus Controls */}
              <div className="flex items-center gap-1 pl-1.5 ml-0.5 border-l border-white/10">
                {FOLDER_GROUPS.map((fg) => {
                  const isCollapsed = collapsedFolders.has(fg.id);
                  const folderTracks = tracks.filter((t) => fg.channels.includes(t.channel));
                  const allMuted = folderTracks.length > 0 && folderTracks.every((t) => t.muted);
                  const allSolo = folderTracks.length > 0 && folderTracks.every((t) => t.solo);
                  return (
                    <div
                      key={fg.id}
                      className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-900/90 border border-white/10 text-[9px] font-mono"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedFolders((prev) => {
                            const next = new Set(prev);
                            if (next.has(fg.id)) next.delete(fg.id);
                            else next.add(fg.id);
                            return next;
                          })
                        }
                        className="text-slate-200 hover:text-cyan-300 font-bold"
                        title={`${isCollapsed ? 'Expand' : 'Collapse'} ${fg.label} Folder (${folderTracks.length} tracks)`}
                      >
                        {isCollapsed ? '▸' : '▾'} {fg.icon} {fg.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleFolderMute(fg.channels)}
                        className={`px-1 rounded font-bold ${allMuted ? 'bg-red-500 text-white' : 'text-slate-400 hover:text-white'}`}
                        title={`Mute ${fg.label} Folder Bus`}
                      >
                        M
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleFolderSolo(fg.channels)}
                        className={`px-1 rounded font-bold ${allSolo ? 'bg-amber-400 text-black' : 'text-slate-400 hover:text-amber-300'}`}
                        title={`Solo ${fg.label} Folder Bus`}
                      >
                        S
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* NeuroMod Harmony Figure Vault Toggle */}
              <button
                onClick={() => setShowFigureVault(!showFigureVault)}
                className={`px-2.5 py-1.5 rounded-md text-xs mononoki font-medium transition-all flex items-center space-x-1.5 ${
                  showFigureVault
                    ? 'bg-gradient-to-r from-emerald-600 to-cyan-600 text-white shadow-md border border-emerald-400/50'
                    : 'text-gray-400 hover:text-emerald-300 hover:bg-emerald-950/40'
                }`}
                title="Toggle NeuroMod Figure Vault (Dynamic Music Prototypes)"
              >
                <span>🧬</span>
                <span>Figures</span>
              </button>

              {/* Bitwig Arranger Panel Toggles */}
              <button
                onClick={() => setShowBrowserPanel(!showBrowserPanel)}
                className={`px-2.5 py-1.5 rounded-md text-xs mononoki font-medium transition-all flex items-center space-x-1.5 ${
                  showBrowserPanel
                    ? 'bg-gradient-to-r from-cyan-600 to-purple-600 text-white shadow-md border border-cyan-400/50'
                    : 'text-gray-400 hover:text-cyan-300 hover:bg-cyan-950/40'
                }`}
                title="Toggle Side Browser Panel (Bitwig Vault)"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Browser</span>
              </button>

              <button
                onClick={() => setShowClipInspector(!showClipInspector)}
                className={`px-2.5 py-1.5 rounded-md text-xs mononoki font-medium transition-all flex items-center space-x-1.5 ${
                  showClipInspector
                    ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow-md border border-purple-400/50'
                    : 'text-gray-400 hover:text-purple-300 hover:bg-purple-950/40'
                }`}
                title="Toggle Clip Inspector Panel"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Clip Inspector</span>
              </button>

              {/* Bitwig Selection Paradigm: Object Selection vs Time Selection & Time Edit Menu */}
              <div className="relative flex items-center space-x-1 smokey-well p-0.5 rounded border border-white/10 text-[10px] font-mono">
                <button
                  onClick={() => handleToggleSelectionMode('object')}
                  className={`px-2 py-1 rounded transition ${
                    selectionMode === 'object'
                      ? 'bg-cyan-500 text-black font-bold shadow'
                      : 'text-gray-400 hover:text-cyan-300'
                  }`}
                  title="Object Selection Mode: Click & manipulate whole clip containers (Ctrl+T)"
                >
                  📦 Object
                </button>
                <button
                  onClick={() => handleToggleSelectionMode('time')}
                  className={`px-2 py-1 rounded transition ${
                    selectionMode === 'time'
                      ? 'bg-purple-500 text-white font-bold shadow'
                      : 'text-gray-400 hover:text-purple-300'
                  }`}
                  title="Time Selection Mode: Select precise horizontal time slices across tracks (Ctrl+T)"
                >
                  ⏱️ Time
                </button>
                <button
                  onClick={() => setShowTimeEditMenu(prev => !prev)}
                  className={`px-1.5 py-1 rounded flex items-center space-x-0.5 transition ${
                    showTimeEditMenu
                      ? 'bg-purple-700 text-white font-bold'
                      : 'text-purple-300 hover:bg-white/10'
                  }`}
                  title="Bitwig Time Edit Functions & Event Navigation Menu"
                >
                  <span>Time Edit</span>
                  <ChevronDown className="w-3 h-3" />
                </button>

                {showTimeEditMenu && (
                  <div className="absolute left-0 top-full mt-1.5 w-64 smokey-panel border border-purple-500/40 rounded-xl shadow-[0_24px_55px_rgba(0,0,0,0.96)] p-2 z-[90] space-y-1 text-[11px] font-mono">
                    <div className="flex items-center justify-between border-b border-white/10 pb-1 mb-1">
                      <span className="text-[10px] font-bold text-purple-300 uppercase">⏱️ Bitwig Time Menu</span>
                      <button onClick={() => setShowTimeEditMenu(false)} className="text-gray-400 hover:text-white px-1">✕</button>
                    </div>
                    <button onClick={() => { handleToggleSelectionMode(); setShowTimeEditMenu(false); }} className="w-full text-left px-2 py-1 rounded hover:bg-white/10 flex justify-between text-cyan-200">
                      <span>Switch Object ↔ Time</span><span className="text-[9px] text-gray-400">Ctrl+T</span>
                    </button>
                    <div className="grid grid-cols-2 gap-1 pt-0.5">
                      <button onClick={() => handleNavigateTimeEvents('prev', false)} className="px-2 py-1 rounded bg-white/5 hover:bg-purple-900/60 text-gray-200 text-[10px]">
                        ◀ Prev Event
                      </button>
                      <button onClick={() => handleNavigateTimeEvents('next', false)} className="px-2 py-1 rounded bg-white/5 hover:bg-purple-900/60 text-gray-200 text-[10px]">
                        Next Event ▶
                      </button>
                      <button onClick={() => handleNavigateTimeEvents('first', false)} className="px-2 py-1 rounded bg-white/5 hover:bg-purple-900/60 text-gray-200 text-[10px]">
                        ⏮ First Event
                      </button>
                      <button onClick={() => handleNavigateTimeEvents('last', false)} className="px-2 py-1 rounded bg-white/5 hover:bg-purple-900/60 text-gray-200 text-[10px]">
                        Last Event ⏭
                      </button>
                    </div>
                    <div className="border-t border-white/10 my-1" />
                    <button onClick={() => { handleSplitAtTime(); setShowTimeEditMenu(false); }} className="w-full text-left px-2 py-1 rounded hover:bg-cyan-900/50 flex justify-between text-cyan-200">
                      <span>🔪 Split</span><span className="text-[9px] text-gray-400">Ctrl+E</span>
                    </button>
                    <button onClick={() => { handleCropStart(); setShowTimeEditMenu(false); }} className="w-full text-left px-2 py-1 rounded hover:bg-emerald-900/50 flex justify-between text-emerald-200">
                      <span>◀ Set Object Start</span><span className="text-[9px] text-gray-400">Shift+8</span>
                    </button>
                    <button onClick={() => { handleCropEnd(); setShowTimeEditMenu(false); }} className="w-full text-left px-2 py-1 rounded hover:bg-emerald-900/50 flex justify-between text-emerald-200">
                      <span>Set Object End ▶</span><span className="text-[9px] text-gray-400">Shift+9</span>
                    </button>
                    <button onClick={() => { handleFadeInToTime(); setShowTimeEditMenu(false); }} className="w-full text-left px-2 py-1 rounded hover:bg-purple-900/50 flex justify-between text-purple-200">
                      <span>◢ Fade In to Here</span><span className="text-[9px] text-gray-400">Shift+7</span>
                    </button>
                    <button onClick={() => { handleFadeOutFromTime(); setShowTimeEditMenu(false); }} className="w-full text-left px-2 py-1 rounded hover:bg-purple-900/50 flex justify-between text-purple-200">
                      <span>◣ Fade Out from Here</span><span className="text-[9px] text-gray-400">Shift+0</span>
                    </button>
                    <div className="border-t border-white/10 my-1" />
                    <button
                      onClick={() => {
                        const newCue = {
                          id: `cue_user_${Date.now()}`,
                          name: `Cue ${cueMarkers.length + 1}`,
                          startBeat: Math.round((currentTime > 0 ? currentTime : playheadStore.getBeats()) * 4) / 4,
                          bars: 4,
                          color: '#ec4899'
                        };
                        setCueMarkers(prev => [...prev, newCue].sort((a, b) => a.startBeat - b.startBeat));
                        setSelectedArrangerTarget('cue-marker');
                        setSelectedCueId(newCue.id);
                        setShowTimeEditMenu(false);
                      }}
                      className="w-full text-left px-2 py-1 rounded hover:bg-pink-900/50 text-pink-300"
                    >
                      🏷️ + Add Cue Marker at Playhead
                    </button>
                  </div>
                )}

                {/* Bitwig Clip Menu Functions Popover (all selected clips) */}
                <div className="relative">
                  <button
                    onClick={() => {
                      setShowClipFunctionsMenu(prev => !prev);
                      setShowTimeEditMenu(false);
                    }}
                    className={`px-2 py-1 rounded flex items-center space-x-1 transition ${
                      showClipFunctionsMenu
                        ? 'bg-cyan-600 text-black font-bold'
                        : 'text-cyan-300 hover:bg-white/10'
                    }`}
                    title="Bitwig Clip Menu Functions (Consolidate, Double Content, Legato, Reverse, Scale, Quantize, Slice, Tempo, Fades, Bounce)"
                  >
                    <span>Clip Menu</span>
                    <ChevronDown className="w-3 h-3" />
                  </button>

                  {showClipFunctionsMenu && (
                    <div className="absolute left-0 top-full mt-1.5 w-72 max-h-[70vh] overflow-y-auto custom-scrollbar smokey-panel border border-cyan-500/40 rounded-xl shadow-[0_24px_55px_rgba(0,0,0,0.96)] p-2 z-[95] space-y-1 text-[11px] font-mono">
                      <div className="flex items-center justify-between border-b border-white/10 pb-1 mb-1">
                        <span className="text-[10px] font-bold text-cyan-300 uppercase">📦 Bitwig Clip Menu</span>
                        <button onClick={() => setShowClipFunctionsMenu(false)} className="text-gray-400 hover:text-white px-1">✕</button>
                      </div>
                      {[
                        { section: 'Structure & Timing' },
                        { id: 'consolidate', label: '🔗 Consolidate', shortcut: 'Ctrl+J' },
                        { id: 'double-content', label: '2x Double Content' },
                        { id: 'make-legato', label: '━ Make Legato' },
                        { id: 'reverse', label: '⇄ Reverse' },
                        { section: 'Content Scaling >' },
                        { id: 'scale-dialog', label: '↔ Scale...' },
                        { id: 'scale-each-50', label: '⏩ Scale Each 50% (Keep Pos)' },
                        { id: 'scale-50', label: '⏩ Scale 50% (Relative Pos)' },
                        { id: 'scale-each-200', label: '⏪ Scale Each 200% (Keep Pos)' },
                        { id: 'scale-200', label: '⏪ Scale 200% (Relative Pos)' },
                        { section: 'Quantize & Transpose >' },
                        { id: 'quantize-dialog', label: '⚙️ Quantize...' },
                        { id: 'quantize-immediate', label: '⚙️ Quantize (Last Settings)' },
                        { id: 'transpose-semi-up', label: '↑ Transpose Semitone +1' },
                        { id: 'transpose-semi-down', label: '↓ Transpose Semitone -1' },
                        { id: 'transpose-oct-up', label: '⏫ Transpose Octave +12' },
                        { id: 'transpose-oct-down', label: '⏬ Transpose Octave -12' },
                        { section: 'Slice / Fold >' },
                        { id: 'slice-in-place-dialog', label: '🔪 Slice In Place...' },
                        { id: 'slice-to-drum-machine', label: '🥁 Slice to Drum Machine...' },
                        { id: 'slice-to-multisample', label: '🎹 Slice to Multisample...' },
                        { id: 'fold-to-takes-dialog', label: '🎞️ Fold to Takes...' },
                        { section: 'Tempo >' },
                        { id: 'tempo-dialog', label: '⏱️ Detect / Set Event Tempo...' },
                        { id: 'apply-tempo-curve', label: '📈 Apply Tempo Curve to Arranger' },
                        { id: 'set-project-tempo', label: '🎯 Set Project Tempo to Clip' },
                        { section: 'Level, Fades & Bounce' },
                        { id: 'normalize', label: '🔊 Normalize Peak Velocity' },
                        { id: 'reset-fades', label: '◻ Reset Fades' },
                        { id: 'auto-fade', label: '◢ Auto-Fade' },
                        { id: 'auto-crossfade', label: '✕ Auto-Crossfade' },
                        { id: 'bounce-pre-fx', label: '⚡ Bounce In Place (Pre-FX)' },
                        { id: 'bounce-post-fx', label: '⚡ Bounce (Render Flat Clip)' },
                        { id: 'loop-selected-region', label: '🔁 Loop Selected Region' },
                        { id: 'save-to-library-dialog', label: '💾 Save Arranger Clip to Library...' }
                      ].map((entry, idx) =>
                        'section' in entry ? (
                          <div key={`sec-${idx}`} className="pt-1.5 pb-0.5 px-1 text-[9px] font-bold uppercase text-purple-300/90 border-t border-white/10 first:border-t-0 first:pt-0">
                            {entry.section}
                          </div>
                        ) : (
                          <button
                            key={entry.id}
                            onClick={() => {
                              handleRunClipMenuAction(entry.id!);
                              setShowClipFunctionsMenu(false);
                            }}
                            className="w-full text-left px-2 py-1 rounded hover:bg-cyan-900/50 text-gray-200 hover:text-white flex items-center justify-between"
                          >
                            <span>{entry.label}</span>
                            {entry.shortcut && <span className="text-[9px] text-gray-400">{entry.shortcut}</span>}
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* MIDI Note Grouping in MIDI Clips Option */}
              <div className="relative flex items-center space-x-1 smokey-well p-0.5 rounded border border-emerald-500/30 text-[10px] font-mono">
                <button
                  onClick={() => setGroupNotesInClips(prev => !prev)}
                  className={`px-2 py-1 rounded flex items-center space-x-1 font-bold transition-all ${
                    groupNotesInClips
                      ? 'bg-gradient-to-r from-emerald-600/90 to-cyan-600/90 text-white shadow-sm shadow-emerald-950'
                      : 'text-amber-300 hover:bg-white/5 border border-amber-500/40'
                  }`}
                  title="Toggle grouping MIDI notes in MIDI clip containers vs individual raw notes on track lanes (Ctrl+Shift+G)"
                >
                  <Package className="w-3 h-3" />
                  <span>{groupNotesInClips ? 'Clip Grouping: ON' : 'Clip Grouping: OFF (Raw Notes)'}</span>
                </button>

                <button
                  onClick={handleGroupSelectionIntoClip}
                  className={`px-2 py-1 rounded flex items-center space-x-1 font-bold transition-all ${
                    selectedNotes.size > 0 || timeSelection !== null
                      ? 'bg-purple-600 hover:bg-purple-500 text-white shadow'
                      : 'text-gray-300 hover:text-cyan-300 hover:bg-white/5'
                  }`}
                  title="Group selected notes or time selection into a new MIDI Clip container (Ctrl+G)"
                >
                  <FolderPlus className="w-3 h-3" />
                  <span>Group Selection</span>
                </button>

                <button
                  onClick={() => setShowGroupingMenu(prev => !prev)}
                  className="px-2 py-1 rounded text-cyan-300 hover:bg-white/10 font-bold flex items-center space-x-1 transition-all"
                  title="Configure MIDI Note Clip Grouping Options (Bar Size, Auto-Phrase, Sections)"
                >
                  <span>Group Notes</span>
                  <ChevronDown className="w-3 h-3" />
                </button>

                {showGroupingMenu && (
                  <div className="absolute left-0 top-full mt-1.5 w-72 smokey-panel border border-cyan-500/40 rounded-xl shadow-[0_24px_55px_rgba(0,0,0,0.95)] p-2.5 z-[80] space-y-2 text-[11px] font-mono">
                    <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                      <span className="text-[10px] font-extrabold text-cyan-300 uppercase tracking-wider">
                        📦 Group MIDI Notes in Clips
                      </span>
                      <button
                        onClick={() => setShowGroupingMenu(false)}
                        className="text-gray-400 hover:text-white px-1"
                      >
                        ✕
                      </button>
                    </div>

                    {/* Scope selector */}
                    <div className="grid grid-cols-2 gap-1 smokey-well p-0.5 rounded-lg border border-white/10">
                      <button
                        onClick={() => setGroupingScope('all-tracks')}
                        className={`px-2 py-1 rounded text-[10px] font-bold transition-all ${
                          groupingScope === 'all-tracks'
                            ? 'bg-emerald-600 text-black shadow'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        All 8 Tracks
                      </button>
                      <button
                        onClick={() => setGroupingScope('active-track')}
                        className={`px-2 py-1 rounded text-[10px] font-bold truncate transition-all ${
                          groupingScope === 'active-track'
                            ? 'bg-cyan-600 text-black shadow'
                            : 'text-gray-400 hover:text-white'
                        }`}
                        title={tracks[activeTrackIndex]?.name || 'Active Track'}
                      >
                        {tracks[activeTrackIndex]?.name || 'Active Track'}
                      </button>
                    </div>

                    <button
                      onClick={handleGroupSelectionIntoClip}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg bg-purple-950/70 hover:bg-purple-900/80 text-purple-200 border border-purple-500/40 font-bold flex items-center justify-between transition-all"
                    >
                      <span>✨ Group Selected Notes / Time</span>
                      <span className="text-[9px] text-purple-300">Ctrl+G</span>
                    </button>

                    <div className="space-y-1 pt-1 border-t border-white/10">
                      {([
                        { mode: 'auto-phrase', label: '🔍 Auto-Phrase (Silence Gaps)' },
                        { mode: '1-bar', label: '📏 Group Every 1 Bar (4 Beats)' },
                        { mode: '2-bars', label: '📏 Group Every 2 Bars (8 Beats)' },
                        { mode: '4-bars', label: '📏 Group Every 4 Bars (16 Beats)' },
                        { mode: '8-bars', label: '📏 Group Every 8 Bars (32 Beats)' },
                        { mode: 'sections', label: '🏷️ Group by Song Sections' },
                        { mode: 'single', label: '🔗 Consolidate into Single Clip' }
                      ] as Array<{ mode: ClipGroupingMode; label: string }>).map(preset => (
                        <button
                          key={preset.mode}
                          onClick={() => handleApplyNoteGrouping(preset.mode)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-md border flex items-center justify-between transition-all ${
                            activeGroupingMode === preset.mode && groupNotesInClips
                              ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300 font-bold'
                              : 'bg-[#121420]/70 hover:bg-white/10 border-white/5 text-gray-200'
                          }`}
                        >
                          <span>{preset.label}</span>
                          {preset.mode === 'single' && (
                            <span className="text-[9px] text-gray-400">Ctrl+J</span>
                          )}
                        </button>
                      ))}
                    </div>

                    <button
                      onClick={handleUngroupToRawNotes}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg bg-amber-950/50 hover:bg-amber-900/70 text-amber-200 border border-amber-700/40 font-bold flex items-center justify-between transition-all"
                    >
                      <span>🔓 Ungroup View to Raw Notes</span>
                      <span className="text-[9px] text-amber-300">Ctrl+⇧+G</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
            
            {/* Bitwig 3-Rule Snap & Automation Follow Controls */}
            <div className="relative flex items-center space-x-1.5 smokey-well p-1 rounded-lg border border-white/10 font-mono text-xs">
              <button
                onClick={() => setSnapToGrid(!snapToGrid)}
                className={`px-2.5 py-1.5 rounded-md font-bold transition-all ${
                  snapToGrid ? 'bg-dnb-accent text-dnb-darker shadow' : 'text-gray-400 hover:text-dnb-primary'
                }`}
                title="Toggle Beat Grid Snapping (Shift temporarily inverts during drag)"
              >
                📐 &gt;|&lt; Snap
              </button>
              <select 
                value={quantization}
                onChange={(e) => setQuantization(Number(e.target.value))}
                className="bg-[#11131d] border border-white/10 rounded-md px-2 py-1.5 text-xs text-dnb-primary mononoki outline-none"
              >
                <option value={1}>1/1</option>
                <option value={2}>1/2</option>
                <option value={4}>1/4</option>
                <option value={8}>1/8</option>
                <option value={16}>1/16</option>
                <option value={32}>1/32</option>
              </select>

              <button
                onClick={() => setShowSnapMenu(prev => !prev)}
                className={`px-2 py-1.5 rounded border text-[10px] font-bold flex items-center space-x-1 transition ${
                  snapGridOffset || snapToEvents
                    ? 'bg-cyan-950/70 border-cyan-500/40 text-cyan-300'
                    : 'bg-[#11131d] border-white/10 text-gray-400 hover:text-white'
                }`}
                title="Bitwig Snap To Rules (Grid, Grid Offset, Events)"
              >
                <span>Snap To</span>
                <ChevronDown className="w-3 h-3" />
              </button>

              <button
                onClick={() => setAutomationFollow(prev => !prev)}
                className={`px-2 py-1.5 rounded border text-[10px] font-bold transition ${
                  automationFollow
                    ? 'bg-purple-900/70 border-purple-500/50 text-purple-200'
                    : 'bg-[#11131d] border-white/10 text-gray-500 hover:text-gray-300'
                }`}
                title="Automation Follow: Move automation points with clips"
              >
                📈 Auto Follow
              </button>

              {showSnapMenu && (
                <div className="absolute left-0 top-full mt-1.5 w-60 smokey-panel border border-cyan-500/40 rounded-xl shadow-[0_20px_45px_rgba(0,0,0,0.95)] p-2.5 z-[85] space-y-2 text-[11px]">
                  <div className="flex items-center justify-between border-b border-white/10 pb-1">
                    <span className="font-bold text-cyan-300 uppercase text-[10px]">Bitwig Snap To Rules</span>
                    <button onClick={() => setShowSnapMenu(false)} className="text-gray-400 hover:text-white">✕</button>
                  </div>
                  <label className="flex items-center justify-between cursor-pointer hover:bg-white/5 px-1.5 py-1 rounded">
                    <span>Grid (Beat Grid Lines)</span>
                    <input type="checkbox" checked={snapToGrid} onChange={e => setSnapToGrid(e.target.checked)} className="accent-emerald-400" />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer hover:bg-white/5 px-1.5 py-1 rounded">
                    <span>Grid Offset (Preserve Offset)</span>
                    <input type="checkbox" checked={snapGridOffset} onChange={e => setSnapGridOffset(e.target.checked)} className="accent-cyan-400" />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer hover:bg-white/5 px-1.5 py-1 rounded">
                    <span>Events (Other Clip Edges)</span>
                    <input type="checkbox" checked={snapToEvents} onChange={e => setSnapToEvents(e.target.checked)} className="accent-purple-400" />
                  </label>
                </div>
              )}
            </div>

            {/* Loop Controls */}
            <div className="flex items-center space-x-1.5 bg-dnb-darker p-1 rounded-lg border border-purple-900/30">
              <button
                onClick={() => {
                  const next = !loopState.enabled;
                  midiEngine.setLoop(next);
                }}
                className={`px-2.5 py-1.5 rounded text-xs mononoki font-bold flex items-center space-x-1 transition-all ${
                  loopState.enabled
                    ? 'bg-purple-600 text-white shadow-md shadow-purple-950'
                    : 'text-purple-400/60 hover:text-purple-300 hover:bg-purple-950/40'
                }`}
                title="Toggle Loop Mode (L)"
              >
                <Repeat className={`w-3.5 h-3.5 ${loopState.enabled ? 'animate-pulse' : ''}`} />
                <span>LOOP</span>
              </button>

              <div className="flex items-center space-x-1">
                {[
                  { label: '1B', bars: 1 },
                  { label: '2B', bars: 2 },
                  { label: '4B', bars: 4 },
                  { label: '8B', bars: 8 }
                ].map(preset => (
                  <button
                    key={preset.label}
                    onClick={() => {
                      const start = Math.floor(currentTime / 4) * 4;
                      midiEngine.setLoop(true);
                      midiEngine.setLoopRegion(start, start + preset.bars * 4);
                    }}
                    className="px-1.5 py-1 rounded text-[10px] font-mono text-gray-400 hover:text-purple-300 hover:bg-purple-950/60 border border-purple-950"
                    title={`Set ${preset.bars}-bar loop from current bar`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Follow Playhead Toggle */}
            <button
              onClick={() => setFollowPlayhead(prev => !prev)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold flex items-center space-x-1.5 transition-all border ${
                followPlayhead
                  ? 'bg-emerald-950/70 border-emerald-500/70 text-emerald-300 shadow-sm shadow-emerald-950'
                  : 'bg-dnb-darker/60 border-gray-800 text-gray-500 hover:text-gray-300'
              }`}
              title={followPlayhead ? "Follow Playhead ON: Timeline auto-scrolls with playhead" : "Follow Playhead OFF"}
            >
              <span className={`w-2 h-2 rounded-full ${followPlayhead ? 'bg-emerald-400 animate-pulse' : 'bg-gray-600'}`} />
              <span>FOLLOW</span>
            </button>
          </div>
          
          <div className="flex items-center gap-3">
            {/* Professional Actions */}
            <div className="flex items-center space-x-1">
              <button
                onClick={copySelectedNotes}
                disabled={selectedNotes.size === 0}
                className="px-3 py-1 text-xs mononoki bg-dnb-primary/20 text-dnb-primary rounded disabled:opacity-50 disabled:cursor-not-allowed hover:bg-dnb-primary/30"
                title="Copy (Ctrl+C)"
              >
                📋 Copy
              </button>
              <button
                onClick={pasteNotes}
                disabled={!clipboard}
                className="px-3 py-1 text-xs mononoki bg-dnb-primary/20 text-dnb-primary rounded disabled:opacity-50 disabled:cursor-not-allowed hover:bg-dnb-primary/30"
                title="Paste (Ctrl+V)"
              >
                📄 Paste
              </button>
              <button
                onClick={duplicateSelectedNotes}
                disabled={selectedNotes.size === 0}
                className="px-3 py-1 text-xs mononoki bg-dnb-primary/20 text-dnb-primary rounded disabled:opacity-50 disabled:cursor-not-allowed hover:bg-dnb-primary/30"
                title="Duplicate (Ctrl+D)"
              >
                ⚡ Dup
              </button>
              <button
                onClick={quantizeSelectedNotes}
                disabled={selectedNotes.size === 0}
                className="px-3 py-1 text-xs mononoki bg-dnb-accent/20 text-dnb-accent rounded disabled:opacity-50 disabled:cursor-not-allowed hover:bg-dnb-accent/30"
                title="Quantize (Q)"
              >
                ⚙️ Quantize
              </button>
            </div>

            {/* Clipboard Status */}
            {clipboard && (
              <div className="text-xs text-dnb-accent/70 mononoki">
                📋 {clipboard.notes.length} notes
              </div>
            )}

            {/* Selection Info */}
            {selectedNotes.size > 0 && (
              <div className="flex items-center space-x-2">
                <span className="text-xs text-dnb-accent mononoki font-medium">
                  {selectedNotes.size} selected
                </span>
                <button
                  onClick={() => deleteNotes(selectedNotes)}
                  className="px-3 py-2 bg-red-500 text-white rounded-md text-xs mononoki font-medium hover:bg-red-600 transition-colors"
                >
                  🗑️ Delete
                </button>
              </div>
            )}
            
            {/* Song Arrangement Generator */}
            {onGenerateSong && (
              <button
                onClick={onGenerateSong}
                className="px-3 py-1.5 bg-gradient-to-r from-amber-500/20 via-purple-600/30 to-rose-500/20 hover:from-amber-500/30 hover:via-purple-600/40 hover:to-rose-500/30 text-amber-300 border border-amber-500/40 rounded-lg text-xs font-mono font-bold flex items-center space-x-1.5 transition-all shadow-md shadow-purple-950 active:scale-95"
                title="Synthesize complete 5:55 (256-bar) DNB Arrangement across all 8 tracks"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>⚡ 6-Min Arrangement</span>
              </button>
            )}

            {/* REFACTOR-P11-002: Extracted memoized H/V Zoom, Hand Pan & Timeline Scrub Bar */}
            <ArrangerZoomPanBar
              zoom={zoom}
              trackHeight={trackHeight}
              isPanMode={isPanMode}
              scrollX={scrollX}
              gridWidth={gridWidth}
              effectiveDuration={effectiveDuration}
              onZoomChange={setZoom}
              onTrackHeightChange={setTrackHeight}
              onTogglePanMode={() => setIsPanMode((p) => !p)}
              onScrubBar={(bar) => {
                if (arrangeRef.current) {
                  arrangeRef.current.scrollLeft = bar * gridWidth * zoom;
                }
              }}
            />
          </div>
        </div>
      </div>
      
      {/* Main Arrange Area - Table Layout */}
      <div className="relative flex-1 min-h-[400px] overflow-hidden" style={{ paddingTop: '48px' }}>
        {/* Time Ruler Above Table */}
        <div className="absolute top-0 left-0 right-0 h-12 smokey-panel border-b border-emerald-500/30 bg-[#0b0d17]/95 z-40">
          <div className="flex h-full">
            {/* Timeline header over track list column */}
            <div
              style={{ width: trackListWidth }}
              className="h-full flex items-center justify-between px-2.5 bg-gradient-to-r from-[#131522] to-[#0f111c] border-r border-white/10 flex-shrink-0 select-none"
              title="Arrange Timeline Ruler — click or drag on the bar ruler to seek or set a loop region"
            >
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400">
                TIMELINE
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const liveBeat = currentTime > 0 ? currentTime : playheadStore.getBeats();
                  const barBeat = Math.max(0, Math.round(liveBeat / 4) * 4);
                  const palette = ['#10b981', '#f59e0b', '#f43f5e', '#06b6d4', '#d946ef', '#a855f7'];
                  const newId = `mk_${Date.now()}`;
                  const nextMarker = {
                    id: newId,
                    label: `Sec ${arrangementMarkers.length + 1}`,
                    beat: barBeat,
                    color: palette[arrangementMarkers.length % palette.length],
                  };
                  setArrangementMarkers((prev) => [...prev, nextMarker].sort((a, b) => a.beat - b.beat));
                  setEditingMarkerId(newId);
                  setMarkerLabelDraft(nextMarker.label);
                }}
                className="px-1.5 py-0.5 rounded bg-emerald-950/80 hover:bg-emerald-800/80 border border-emerald-500/40 text-[9px] font-mono font-bold text-emerald-300 transition"
                title="Add an Arrangement Section Marker at the current playhead bar"
              >
                + Marker
              </button>
            </div>
            {/* Time ruler for notes area */}
            <div 
              ref={rulerRef}
              className="flex-1 h-full relative overflow-hidden select-none cursor-pointer"
              title="Click to seek playhead • Drag horizontally to create a loop region"
              onMouseDown={(e) => {
                const rect = rulerRef.current?.getBoundingClientRect();
                if (!rect) return;
                const clickX = e.clientX - rect.left;
                const rawTime = pixelToTimeRaw(clickX + scrollX);
                const snappedTime = snapTimeToGrid(rawTime);
                midiEngine.setTime(snappedTime);

                // If user clicks on empty ruler space, allow dragging to set loop region directly
                midiEngine.setLoop(true);
                const minAllowed = snapToGrid ? Math.max(0.25, 4 / quantization) : 0.25;
                midiEngine.setLoopRegion(snappedTime, snappedTime + minAllowed);
                setDragState({
                  type: 'loop-create',
                  startX: clickX,
                  startY: 0,
                  currentX: clickX,
                  currentY: 0,
                  originalNotePositions: new Map()
                });
              }}
            >
              <div className="relative h-full" style={{ width: timeToPixel(effectiveDuration), transform: `translateX(-${scrollX}px)` }}>
                {/* ARRANGE-PRO-004: Arrangement Section Markers */}
                {arrangementMarkers.map((mk) => (
                  <div
                    key={mk.id}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      midiEngine.setTime(mk.beat);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingMarkerId(mk.id);
                      setMarkerLabelDraft(mk.label);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setArrangementMarkers((prev) => prev.filter((x) => x.id !== mk.id));
                    }}
                    className="absolute top-0.5 z-40 flex items-center pointer-events-auto cursor-pointer group"
                    style={{ left: timeToPixel(mk.beat) }}
                    title={`${mk.label} (Bar ${Math.floor(mk.beat / 4) + 1}) • Click: Jump | Dbl-Click: Rename | Right-Click: Delete`}
                  >
                    <div
                      className="w-0.5 h-3.5 rounded-full"
                      style={{ backgroundColor: mk.color }}
                    />
                    {editingMarkerId === mk.id ? (
                      <input
                        type="text"
                        autoFocus
                        value={markerLabelDraft}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setMarkerLabelDraft(e.target.value)}
                        onBlur={() => {
                          const t = markerLabelDraft.trim();
                          if (t) setArrangementMarkers((prev) => prev.map((x) => (x.id === mk.id ? { ...x, label: t } : x)));
                          setEditingMarkerId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const t = markerLabelDraft.trim();
                            if (t) setArrangementMarkers((prev) => prev.map((x) => (x.id === mk.id ? { ...x, label: t } : x)));
                            setEditingMarkerId(null);
                          } else if (e.key === 'Escape') {
                            setEditingMarkerId(null);
                          }
                        }}
                        className="ml-0.5 w-16 px-1 py-0 text-[9px] font-mono bg-slate-950 text-white border border-cyan-400 rounded outline-none"
                      />
                    ) : (
                      <span
                        className="ml-0.5 px-1.5 py-0.2 rounded-r text-[9px] font-mono font-bold text-black shadow-sm opacity-90 group-hover:opacity-100 whitespace-nowrap"
                        style={{ backgroundColor: mk.color }}
                      >
                        ⚑ {mk.label}
                      </span>
                    )}
                  </div>
                ))}
                {/* Loop Region Highlight on Ruler */}
                {loopState.enabled && (
                  <div
                    className={`absolute top-0 bottom-0 bg-purple-500/30 hover:bg-purple-500/40 border-x-2 border-purple-400 z-30 flex items-center justify-between pointer-events-auto cursor-grab active:cursor-grabbing group transition-colors shadow-sm ${
                      selectedArrangerTarget === 'loop' ? 'ring-2 ring-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.6)]' : ''
                    }`}
                    style={{
                      left: timeToPixel(loopState.start),
                      width: Math.max(16, timeToPixel(loopState.end - loopState.start))
                    }}
                    title="Click to select Loop Selector (←/→ or ⇧+←/→ moves) • Drag header to move loop region"
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setSelectedArrangerTarget('loop');
                      setSelectedCueId(null);
                      const rect = rulerRef.current?.getBoundingClientRect();
                      const rawX = rect ? e.clientX - rect.left : e.clientX;
                      setDragState({
                        type: 'loop-move',
                        startX: rawX,
                        startY: 0,
                        currentX: rawX,
                        currentY: 0,
                        originalNotePositions: new Map(),
                        initialLoopBounds: { start: loopState.start, end: loopState.end }
                      });
                    }}
                  >
                    {/* Left Loop Handle (Resize Start) */}
                    <div
                      className="w-3.5 h-full bg-purple-500 hover:bg-purple-300 cursor-ew-resize flex items-center justify-center text-[9px] font-black text-black select-none z-40 shadow-md active:bg-white"
                      title={`Loop Start: Bar ${Math.floor(loopState.start / 4) + 1}.${Math.floor(loopState.start % 4) + 1} (Drag to resize)`}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelectedArrangerTarget('loop');
                        const rect = rulerRef.current?.getBoundingClientRect();
                        const rawX = rect ? e.clientX - rect.left : e.clientX;
                        setDragState({
                          type: 'loop-start',
                          startX: rawX,
                          startY: 0,
                          currentX: rawX,
                          currentY: 0,
                          originalNotePositions: new Map(),
                          initialLoopBounds: { start: loopState.start, end: loopState.end }
                        });
                      }}
                    >
                      ◀
                    </div>

                    {/* Loop Region Center Drag Handle & Label */}
                    <div className="flex-1 text-[10px] font-mono font-black text-purple-200 tracking-wider truncate px-1 text-center select-none pointer-events-none drop-shadow flex items-center justify-center space-x-1">
                      <span>↔️</span>
                      <span>{((loopState.end - loopState.start) / 4).toFixed(1)} Bars</span>
                    </div>

                    {/* Right Loop Handle (Resize End) */}
                    <div
                      className="w-3.5 h-full bg-purple-500 hover:bg-purple-300 cursor-ew-resize flex items-center justify-center text-[9px] font-black text-black select-none z-40 shadow-md active:bg-white"
                      title={`Loop End: Bar ${Math.floor(loopState.end / 4) + 1}.${Math.floor(loopState.end % 4) + 1} (Drag to resize)`}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelectedArrangerTarget('loop');
                        const rect = rulerRef.current?.getBoundingClientRect();
                        const rawX = rect ? e.clientX - rect.left : e.clientX;
                        setDragState({
                          type: 'loop-end',
                          startX: rawX,
                          startY: 0,
                          currentX: rawX,
                          currentY: 0,
                          originalNotePositions: new Map(),
                          initialLoopBounds: { start: loopState.start, end: loopState.end }
                        });
                      }}
                    >
                      ▶
                    </div>
                  </div>
                )}

                {/* Arranger Cue Markers & Section Banner */}
                {cueMarkers.map((cm) => {
                  const cmStartPx = timeToPixel(cm.startBeat);
                  const cmWidthPx = Math.max(48, timeToPixel(cm.bars * 4));
                  const isCueSelected = selectedArrangerTarget === 'cue-marker' && selectedCueId === cm.id;
                  return (
                    <div
                      key={cm.id}
                      className={`absolute top-0 h-4 flex items-center px-1.5 border-l-2 border-t text-[10px] font-mono font-bold uppercase truncate cursor-pointer z-25 transition-all hover:brightness-125 ${
                        isCueSelected ? 'ring-1 ring-white shadow-[0_0_10px_rgba(255,255,255,0.45)]' : ''
                      }`}
                      style={{
                        left: cmStartPx,
                        width: cmWidthPx,
                        backgroundColor: `${cm.color}28`,
                        borderColor: cm.color,
                        color: cm.color
                      }}
                      title={`Cue Marker: ${cm.name} (Click to select; Alt+←/→ or ⇧+Alt+←/→ moves • Double-click to loop)`}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedArrangerTarget('cue-marker');
                        setSelectedCueId(cm.id);
                        midiEngine.setTime(cm.startBeat);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        midiEngine.setTime(cm.startBeat);
                        midiEngine.setLoop(true);
                        midiEngine.setLoopRegion(cm.startBeat, cm.startBeat + cm.bars * 4);
                      }}
                    >
                      <span>🏷️ {cm.name}</span>
                    </div>
                  );
                })}

                {/* Measure numbers and beat sub-ticks */}
                {Array.from({ length: Math.ceil(effectiveDuration / 4) }, (_, measure) => {
                  const step = zoom < 0.25 ? 16 : zoom < 0.5 ? 8 : zoom < 0.8 ? 4 : 1;
                  if (measure % step !== 0) return null;
                  const measureWidth = timeToPixel(4);
                  return (
                    <div
                      key={measure}
                      className="absolute top-0 bottom-0 border-l border-emerald-400/50 pointer-events-none"
                      style={{ left: timeToPixel(measure * 4), width: measureWidth }}
                    >
                      <span className="absolute bottom-1 left-1 text-[11px] text-emerald-300 font-mono font-bold select-none leading-none">
                        {measure + 1}
                      </span>
                      {zoom >= 0.6 && [1, 2, 3].map((beat) => (
                        <div
                          key={beat}
                          className="absolute bottom-0 h-2.5 border-l border-white/20"
                          style={{ left: (measureWidth / 4) * beat }}
                        >
                          {zoom >= 1.2 && (
                            <span className="absolute -top-3 left-0.5 text-[8px] font-mono text-gray-500 select-none">
                              {measure + 1}.{beat + 1}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })}
                
                {/* Playhead in Ruler */}
                <PlayheadCursor
                  pixelsPerBeat={(gridWidth * zoom) / 4}
                  currentTimeOverride={currentTime}
                  className="absolute top-0 w-1 h-full bg-emerald-400 shadow-glow z-50 pointer-events-none"
                />
              </div>
            </div>
          </div>
        </div>
        
        {/* Table Container with Scroll (UX-P8-002: Ctrl/Alt Wheel Zoom + Hand/Middle-Click Pan) */}
        <div 
          className={`h-full overflow-auto custom-scrollbar relative ${
            isPanMode ? 'cursor-grab active:cursor-grabbing' :
            selectedTool === 'pencil' ? 'cursor-crosshair' :
            selectedTool === 'move' ? 'cursor-move' :
            selectedTool === 'eraser' ? 'cursor-not-allowed' :
            selectedTool === 'loop' ? 'cursor-ew-resize' :
            selectedTool === 'split' ? 'cursor-crosshair' :
            'cursor-default'
          }`}
          ref={arrangeRef}
          onWheel={handleArrangeWheel}
          onScroll={(e) => {
            scheduleScrollUpdate(e.currentTarget.scrollLeft, e.currentTarget.scrollTop);
          }}
          onMouseDown={(e) => {
            if (e.button === 1 || isPanMode) {
              handleArrangePanStart(e);
              return;
            }
            handleMouseDown(e);
          }}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
        >
          <table className="w-full border-collapse table-fixed">
          <tbody>
            {/* PRO-DAW-005: Collapsible Tempo & Time-Signature Automation Track */}
            {showTempoLane && (
              <TempoAutomationLane
                trackListWidth={trackListWidth}
                effectiveDuration={effectiveDuration}
                scrollX={scrollX}
                timeToPixel={timeToPixel}
                pixelToTimeRaw={pixelToTimeRaw}
                snapTimeToGrid={snapTimeToGrid}
                points={tempoPoints}
                timeSignature={timeSignature}
                onChangeTimeSignature={setTimeSignature}
                onChangePoints={setTempoPoints}
              />
            )}
            {/* Master Harmonic Progression Lane (Phase 4.0: Synfire Vector Lane) */}
            {showHarmonicLane && (
              <tr className="border-b border-purple-500/30 bg-[#11121e]" style={{ height: 38 }}>
                <td
                  className="border-r border-white/10 px-3 align-middle bg-gradient-to-r from-[#161828] to-[#121322] select-none shadow-inner"
                  style={{ width: trackListWidth }}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <span className="text-xs">🎼</span>
                      <span className="text-xs font-mono font-bold text-purple-300">MASTER HARMONY</span>
                    </div>
                    <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-purple-950 text-purple-400 border border-purple-800">
                      {harmonicContainers.length} Chords
                    </span>
                  </div>
                </td>
                <td className="relative p-0 overflow-hidden">
                  <div
                    className="relative h-full"
                    style={{ width: timeToPixel(duration) }}
                    onDoubleClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const clickX = e.clientX - rect.left;
                      const clickBeat = Math.max(0, pixelToTimeRaw(clickX));
                      const clickBar = Math.floor(clickBeat / 4);
                      const newId = `c_custom_${Date.now()}`;
                      const newChord: HarmonicContainer = {
                        id: newId,
                        name: 'Gm9 (iv)',
                        startBar: clickBar,
                        lengthBars: 4,
                        rootKey: 7,
                        chordQuality: 'm9',
                        scaleMode: 'dorian',
                        color: '#06b6d4'
                      };
                      setHarmonicContainers(prev => [...prev, newChord].sort((a, b) => a.startBar - b.startBar));
                      setEditingChordId(newId);
                    }}
                  >
                    {harmonicContainers.map((c) => {
                      const widthPx = timeToPixel(c.lengthBars * 4);
                      const leftPx = timeToPixel(c.startBar * 4);
                      return (
                        <div
                          key={c.id}
                          className="absolute top-1 bottom-1 rounded px-2 flex items-center justify-between border cursor-pointer hover:brightness-125 transition-all text-[11px] font-mono font-bold truncate group select-none"
                          style={{
                            left: leftPx,
                            width: widthPx - 2,
                            backgroundColor: c.color + '33',
                            borderColor: c.color,
                            color: c.color
                          }}
                          title={`Click to edit Chord: ${c.name} (${c.chordQuality}, ${c.scaleMode}). Drag edges to resize duration.`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingChordId(c.id);
                          }}
                        >
                          <span className="truncate">{c.name}</span>
                          <span className="text-[9px] opacity-80 uppercase ml-1">({c.scaleMode})</span>

                          {/* Right duration resize handle for chord container */}
                          <div
                            className="absolute right-0 top-0 bottom-0 w-2 hover:bg-white/40 cursor-ew-resize"
                            title="Drag to resize chord length in bars"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              const startX = e.clientX;
                              const initialLengthBars = c.lengthBars;

                              const onMove = (mv: MouseEvent) => {
                                const deltaX = mv.clientX - startX;
                                const deltaBeats = pixelToTimeRaw(deltaX);
                                const deltaBars = Math.round(deltaBeats / 4);
                                const newLength = Math.max(1, initialLengthBars + deltaBars);
                                handleUpdateHarmonicContainer(c.id, { lengthBars: newLength });
                              };

                              const onUp = () => {
                                window.removeEventListener('mousemove', onMove);
                                window.removeEventListener('mouseup', onUp);
                              };

                              window.addEventListener('mousemove', onMove);
                              window.addEventListener('mouseup', onUp);
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </td>
              </tr>
            )}

            {/* Bitwig Group Track Meta Clip Summary Rows */}
            {visibleGroups.map((grp) => {
              const mode = groupDisplayModes[grp.id] || 'meta';
              const metaClips = mode === 'meta' ? computeMetaClipsForGroup(grp.channels) : [];
              const firstGroupTrackIdx = tracks.findIndex(t => grp.channels.includes(t.channel));
              const fallbackTrackIdx = firstGroupTrackIdx >= 0 ? firstGroupTrackIdx : activeTrackIndex;

              return (
                <tr
                  key={`group-row-${grp.id}`}
                  className="border-b border-white/10 bg-[#0d0f18]/95 hover:bg-white/[0.02] transition-colors"
                  style={{ height: 32 }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                  }}
                  onDrop={(e) => handleTrackFileDrop(e, fallbackTrackIdx)}
                >
                  <td
                    className="border-r border-white/10 px-2.5 align-middle select-none bg-gradient-to-r from-[#151828] to-[#10121d] cursor-pointer"
                    style={{ width: trackListWidth }}
                    title="Double-click to open Group Context • Right-click for Meta/Master mode"
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setActiveGroupContext(prev => (prev === grp.id ? 'all' : grp.id));
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setGroupContextMenu({ x: e.clientX, y: e.clientY, groupId: grp.id });
                    }}
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <div className="flex items-center space-x-2 min-w-0">
                        <span className="w-2 h-2 rounded-sm flex-shrink-0" style={{ backgroundColor: grp.color }} />
                        <span className="font-bold text-gray-200 truncate">{grp.name}</span>
                        <span className="text-[9px] px-1 rounded bg-white/5 text-gray-400 border border-white/10 uppercase">
                          {mode === 'master' ? 'Master' : `${metaClips.length} Meta`}
                        </span>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveGroupContext(prev => (prev === grp.id ? 'all' : grp.id));
                        }}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold transition ${
                          activeGroupContext === grp.id
                            ? 'bg-cyan-600/70 text-white'
                            : 'bg-white/5 text-gray-400 hover:text-cyan-300 hover:bg-cyan-950/60'
                        }`}
                        title={activeGroupContext === grp.id ? 'Exit Group Scope (Up)' : `Enter ${grp.name} Group Scope`}
                      >
                        {activeGroupContext === grp.id ? 'Active' : 'Open'}
                      </button>
                    </div>
                  </td>
                  <td className="relative p-0 overflow-hidden bg-[#0a0c13]/90">
                    <div
                      className="relative h-full"
                      style={{ width: timeToPixel(duration), transform: `translateX(-${scrollX}px)` }}
                    >
                      {mode === 'master' ? (
                        <div
                          className="absolute inset-x-1 top-1 bottom-1 rounded border border-dashed border-purple-500/35 bg-purple-950/20 flex items-center px-2 text-[9px] font-mono text-purple-300/80 pointer-events-none"
                        >
                          Master Group Lane — Right-click header to switch back to Meta Clips
                        </div>
                      ) : (
                        metaClips.map((meta) => {
                          const metaX = timeToPixel(meta.start);
                          const metaW = Math.max(24, timeToPixel(meta.duration));
                          const metaIds = meta.clips.map(mc => mc.id);
                          const isSelected = meta.clips.some(mc => mc.id === selectedClipId || selectedClipIds.has(mc.id));

                          return (
                            <div
                              key={meta.id}
                              className={`absolute top-0.5 bottom-0.5 rounded border flex flex-col justify-center overflow-hidden select-none ${
                                selectedTool === 'split'
                                  ? 'cursor-crosshair'
                                  : selectedTool === 'eraser'
                                  ? 'cursor-not-allowed'
                                  : 'cursor-grab active:cursor-grabbing'
                              } ${isSelected ? 'border-cyan-400 ring-1 ring-cyan-400/50 z-20' : 'border-white/20 hover:border-cyan-400/60 z-10'}`}
                              style={{
                                left: metaX,
                                width: metaW,
                                background: `linear-gradient(180deg, ${grp.color}30 0%, rgba(16, 18, 28, 0.9) 100%)`
                              }}
                              title={
                                meta.hasOverlap
                                  ? `Meta Clip (${meta.clips.length} overlapped clips) — Drag to move all`
                                  : `Meta Clip: ${meta.clips[0]?.name || grp.name} — Drag to move`
                              }
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                if (selectedTool === 'eraser') {
                                  handleDeleteClips(metaIds);
                                  return;
                                }
                                if (selectedTool === 'split') {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const localBeat = meta.start + pixelToTimeRaw(e.clientX - rect.left);
                                  const gridStep = 4 / quantization;
                                  const shouldSnap = e.shiftKey ? !snapToGrid : snapToGrid;
                                  const cutBeat = shouldSnap ? Math.round(localBeat / gridStep) * gridStep : localBeat;
                                  const affectedTIds = new Set<string>();
                                  const affectedCh = new Set<number>();
                                  const idSet = new Set(metaIds);
                                  const nextClips = activeClipsRef.current.flatMap(c => {
                                    if (!idSet.has(c.id)) return [c];
                                    const res = splitClipAtTime(c, cutBeat);
                                    if (res) {
                                      affectedTIds.add(c.trackId);
                                      affectedCh.add(c.channel);
                                      return [res[0], res[1]];
                                    }
                                    return [c];
                                  });
                                  setActiveClips(nextClips);
                                  if (affectedTIds.size > 0) syncClipsToTrackNotes(nextClips, affectedTIds, affectedCh);
                                  return;
                                }

                                setSelectedClipId(metaIds[0] || null);
                                setSelectedClipIds(new Set(metaIds));

                                const startX = e.clientX;
                                const baseClips = activeClipsRef.current;
                                const origMetaMap = new Map(meta.clips.map(mc => [mc.id, mc.start]));
                                const gridStep = 4 / quantization;
                                let lastDelta = 0;
                                let latestClips = baseClips;

                                const onMove = (mv: MouseEvent) => {
                                  const deltaBeatsRaw = pixelToTimeRaw(mv.clientX - startX);
                                  const shouldSnap = mv.shiftKey ? !snapToGrid : snapToGrid;
                                  const snappedLeadStart = computeSnappedClipTime(Math.max(0, meta.start + deltaBeatsRaw), {
                                    snapGrid: shouldSnap,
                                    snapGridOffset: snapGridOffset && shouldSnap,
                                    snapEvents: snapToEvents && shouldSnap,
                                    gridStep,
                                    originalStart: meta.start,
                                    otherClips: baseClips.filter(c => !origMetaMap.has(c.id)),
                                    clipDuration: meta.duration
                                  });
                                  lastDelta = snappedLeadStart - meta.start;
                                  latestClips = baseClips.map(c => {
                                    const origStart = origMetaMap.get(c.id);
                                    if (origStart === undefined) return c;
                                    return { ...c, start: Math.max(0, origStart + lastDelta) };
                                  });
                                  setActiveClips(latestClips);
                                  setDragStatusHint(
                                    `Meta Clip (${grp.name}): Move ${lastDelta >= 0 ? '+' : ''}${lastDelta.toFixed(2)} beats (${meta.clips.length} clips)`
                                  );
                                };

                                const onUp = () => {
                                  window.removeEventListener('mousemove', onMove);
                                  window.removeEventListener('mouseup', onUp);
                                  setDragStatusHint(null);
                                  if (Math.abs(lastDelta) > 0.001) {
                                    const tIds = new Set<string>();
                                    const chs = new Set<number>();
                                    meta.clips.forEach(mc => {
                                      tIds.add(mc.trackId);
                                      chs.add(mc.channel);
                                      const tIdx = tracks.findIndex(t => t.id === mc.trackId || t.channel === mc.channel);
                                      if (tIdx >= 0) shiftAutomationForClipMove(tIdx, mc.start, mc.duration, lastDelta);
                                    });
                                    syncClipsToTrackNotes(latestClips, tIds, chs);
                                  }
                                };

                                window.addEventListener('mousemove', onMove);
                                window.addEventListener('mouseup', onUp);
                              }}
                            >
                              {meta.hasOverlap ? (
                                <div className="w-full h-full flex flex-col justify-between p-0.5 space-y-[1px]">
                                  {meta.clips.slice(0, 3).map((mc) => (
                                    <div
                                      key={mc.id}
                                      className="w-full flex-1 rounded-sm opacity-85"
                                      style={{ backgroundColor: mc.color }}
                                    />
                                  ))}
                                </div>
                              ) : (
                                <div className="px-1.5 flex items-center justify-between text-[9px] font-mono text-gray-100 truncate">
                                  <span className="truncate font-bold">{meta.clips[0]?.name || grp.name}</span>
                                  <button
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteClips(metaIds);
                                    }}
                                    className="ml-1 p-0.5 rounded hover:bg-red-600/80 text-gray-300 hover:text-white flex-shrink-0"
                                    title="Delete Meta Clip Contents"
                                  >
                                    <Trash2 className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}

            {visibleSortedTracks.map((track, displayIndex) => {
              const originalIndex = tracks.findIndex(t => t.id === track.id);
              const isTrackSelected = originalIndex === activeTrackIndex || selectedTrackIndices.has(originalIndex);
              return (
                <React.Fragment key={track.id || `track-${track.channel}-${displayIndex}`}>
                <tr 
                  className={`border-b transition-colors cursor-pointer ${
                    isTrackSelected
                      ? 'border-cyan-500/50 bg-cyan-950/20 shadow-inner' 
                      : dragOverTrackIndex === originalIndex
                      ? 'border-emerald-400 bg-emerald-950/40 ring-1 ring-emerald-400/50'
                      : 'border-dnb-primary/20 hover:bg-white/[0.02]'
                  }`}
                  style={{ height: trackHeight }}
                  onClick={(e) => {
                    setSelectedArrangerTarget('clips');
                    if (e.shiftKey) {
                      const anchorVisIdx = Math.max(0, visibleSortedTracks.findIndex(t => tracks[trackSelectionAnchor]?.id === t.id));
                      const lo = Math.min(anchorVisIdx, displayIndex);
                      const hi = Math.max(anchorVisIdx, displayIndex);
                      const nextIdxs = new Set<number>();
                      for (let i = lo; i <= hi; i++) {
                        const origI = tracks.findIndex(t => t.id === visibleSortedTracks[i].id);
                        if (origI >= 0) nextIdxs.add(origI);
                      }
                      setSelectedTrackIndices(nextIdxs);
                    } else if (e.ctrlKey || e.metaKey) {
                      setSelectedTrackIndices(prev => {
                        const next = new Set(prev);
                        if (next.has(originalIndex) && next.size > 1) next.delete(originalIndex);
                        else next.add(originalIndex);
                        return next;
                      });
                    } else {
                      setSelectedTrackIndices(new Set([originalIndex]));
                      setTrackSelectionAnchor(originalIndex);
                    }
                    setActiveTrackIndex(originalIndex);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    if (dragOverTrackIndex !== originalIndex) {
                      setDragOverTrackIndex(originalIndex);
                    }
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    if (dragOverTrackIndex === originalIndex) {
                      setDragOverTrackIndex(null);
                    }
                  }}
                  onDrop={(e) => handleTrackFileDrop(e, originalIndex)}
                >
                  {/* Track Info Column */}
                  <td 
                    className={`border-r px-2.5 py-1.5 align-middle transition-colors shadow-[inset_-6px_0_14px_rgba(0,0,0,0.45)] overflow-hidden ${
                      isTrackSelected
                        ? 'bg-gradient-to-r from-[#171c2e] to-[#111524] border-cyan-500/40'
                        : 'bg-gradient-to-r from-[#131522] to-[#0d0e17] border-white/10'
                    }`}
                    style={{ width: trackListWidth, minWidth: trackListWidth, maxWidth: trackListWidth }}
                  >
                    <div className="flex flex-col justify-center gap-1 min-w-0 overflow-hidden">
                      {/* Row 1: Dot + Name + Compact Action Buttons */}
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <div className="flex items-center space-x-1.5 min-w-0 flex-1">
                          <div 
                            className="w-2.5 h-2.5 rounded-full border border-dnb-primary/30 pulse-glow flex-shrink-0"
                            style={{ backgroundColor: track.color }}
                          />
                          <span
                            className={`text-xs font-semibold mononoki truncate ${
                              track.muted ? 'text-dnb-primary/40 line-through' : 
                              track.solo ? 'text-dnb-accent font-bold' : 'text-dnb-primary'
                            }`}
                            title={`${track.name} (${track.notes.length} notes)`}
                          >
                            {track.name}
                          </span>
                        </div>
                        <div className="flex items-center space-x-1 flex-shrink-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              if (e.shiftKey && onQuickGenerateTrack) {
                                onQuickGenerateTrack(originalIndex);
                              } else {
                                setActiveGenTrackIndex(originalIndex);
                              }
                            }}
                            className="px-1.5 py-0.5 bg-purple-950/80 hover:bg-purple-900 text-purple-300 border border-purple-700/60 rounded text-[9px] font-mono font-bold flex items-center space-x-0.5 transition-all active:scale-95"
                            title={`Click for generation settings, or Shift+Click for instant quick roll (${track.name})`}
                          >
                            <Sparkles className="w-2.5 h-2.5 text-purple-400" />
                            <span>Gen</span>
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void toggleExpandTrackAutomation(originalIndex, track.id);
                            }}
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold flex items-center space-x-0.5 transition-all ${
                              expandedAutomationTracks.has(track.id)
                                ? 'bg-cyan-600/35 border-cyan-400 text-cyan-200'
                                : (track.automation?.some(l => l.points.length > 0))
                                ? 'bg-cyan-950/70 border-cyan-500/40 text-cyan-300'
                                : 'bg-dnb-primary/15 border-white/10 text-gray-400 hover:text-cyan-300'
                            }`}
                            title="Show / Hide NeuroMod Track Automation Lanes"
                          >
                            <Activity className="w-2.5 h-2.5" />
                            <span>Auto</span>
                          </button>
                          <button 
                            className={`w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center transition-colors ${
                              track.muted ? 'bg-red-500 text-white' : 'bg-dnb-primary/20 text-dnb-primary hover:bg-dnb-primary/30'
                            }`}
                            onClick={(e) => { e.stopPropagation(); onTrackUpdate(originalIndex, { muted: !track.muted }); }}
                            title="Mute track"
                          >
                            M
                          </button>
                          <button 
                            className={`w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center transition-colors ${
                              track.solo ? 'bg-yellow-400 text-dnb-darker' : 'bg-dnb-primary/20 text-dnb-primary hover:bg-dnb-primary/30'
                            }`}
                            onClick={(e) => { e.stopPropagation(); onTrackUpdate(originalIndex, { solo: !track.solo }); }}
                            title="Solo track"
                          >
                            S
                          </button>
                          <button
                            type="button"
                            disabled={freezingTrackId === track.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleFreezeTrack(track, originalIndex);
                            }}
                            className={`w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center transition-colors ${
                              frozenTrackMap[track.id]
                                ? 'bg-cyan-400 text-black shadow-sm shadow-cyan-400/50'
                                : freezingTrackId === track.id
                                ? 'bg-cyan-900 text-cyan-200 animate-pulse'
                                : 'bg-cyan-950/60 text-cyan-300 hover:bg-cyan-700 hover:text-white'
                            }`}
                            title={frozenTrackMap[track.id] ? 'Unfreeze Track (restore MIDI & VST3s)' : 'Freeze / Bounce-in-Place to Audio Track (saves CPU)'}
                          >
                            ❄️
                          </button>
                          <button
                            type="button"
                            className="w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center bg-rose-950/50 text-rose-300 hover:bg-rose-600 hover:text-white transition-colors"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (tracks.length <= 1) return;
                              midiEngine.removeTrack(track.id);
                              setActiveClips((prev) => prev.filter((c) => c.trackId !== track.id));
                            }}
                            title="Delete MIDI track"
                          >
                            ×
                          </button>
                        </div>
                      </div>

                      {/* Row 2: Channel + Instrument Selector + Note Count */}
                      <div className="flex items-center gap-1.5 min-w-0 text-[10px] text-dnb-primary/60 mononoki">
                        <span className="flex-shrink-0 text-[9px] px-1 py-0.5 rounded bg-white/5 text-gray-300">Ch{track.channel}</span>
                        <select
                          value={track.instrument || 'mono-bass'}
                          onChange={(e) => onTrackUpdate(originalIndex, { instrument: e.target.value })}
                          onClick={(e) => e.stopPropagation()}
                          className="flex-1 min-w-0 bg-[#10121d]/90 hover:bg-[#181b2a] text-emerald-300 border border-emerald-900/50 rounded px-1.5 py-0.5 text-[10px] font-mono cursor-pointer transition-colors truncate focus:outline-none focus:border-emerald-500 shadow-inner"
                          title="Change track synthesizer / plugin instrument"
                        >
                          {Object.entries(AVAILABLE_INSTRUMENTS).map(([key, inst]) => (
                            <option key={key} value={key} className="bg-[#11131e] text-gray-200">
                              {inst.name}
                            </option>
                          ))}
                        </select>
                        <span className="flex-shrink-0 text-[9px] text-gray-500">{track.notes.length}n</span>
                      </div>

                      {/* Row 3 (Optional): Loaded VST3 / AU Plugin Badges */}
                      {(() => {
                        const trackVsts = loadedVstPlugins.filter(p => p.trackIndex === originalIndex);
                        if (trackVsts.length === 0) return null;
                        return (
                          <div className="flex flex-wrap gap-1 min-w-0">
                            {trackVsts.map((vst) => (
                              <button
                                key={`${vst.trackIndex}-${vst.slotIndex}`}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void JuceBridge.getInstance().openPluginWindow(vst.trackIndex, vst.slotIndex);
                                }}
                                className={`px-1 py-0 rounded text-[9px] font-mono border truncate max-w-[120px] transition ${
                                  vst.bypassed
                                    ? 'bg-gray-900/70 border-gray-700 text-gray-500 line-through'
                                    : 'bg-purple-950/80 border-purple-500/50 text-purple-200 hover:bg-purple-800/80'
                                }`}
                                title={`${vst.name} (${vst.manufacturer}) — Click to open plugin editor`}
                              >
                                {vst.isInstrument ? '🎹' : '🔌'} {vst.name}
                              </button>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  </td>
                  
                  {/* Notes Area Column - This is where track notes will be displayed */}
                  <td
                    className="relative smokey-lane align-top p-0 overflow-hidden"
                    style={{ height: trackHeight }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                      if (dragOverTrackIndex !== originalIndex) {
                        setDragOverTrackIndex(originalIndex);
                      }
                    }}
                    onDrop={(e) => handleTrackFileDrop(e as any, originalIndex)}
                  >
                    {/* Grid Background (pure CSS repeating gradients) */}
                    <div
                      className="absolute inset-0 w-full h-full"
                      style={{
                        width: timeToPixel(effectiveDuration),
                        transform: `translateX(-${scrollX}px)`,
                        backgroundImage: [
                          `repeating-linear-gradient(to right, rgba(16,185,129,0.4) 0px, rgba(16,185,129,0.4) 2px, transparent 2px, transparent ${Math.max(8, gridWidth * zoom)}px)`,
                          ...(zoom >= 0.3 ? [`repeating-linear-gradient(to right, rgba(16,185,129,0.25) 0px, rgba(16,185,129,0.25) 1px, transparent 1px, transparent ${Math.max(4, (gridWidth * zoom) / 4)}px)`] : []),
                          ...(zoom >= 0.6 ? [`repeating-linear-gradient(to right, rgba(16,185,129,0.10) 0px, rgba(16,185,129,0.10) 1px, transparent 1px, transparent ${Math.max(4, (gridWidth * zoom) / 16)}px)`] : []),
                          `repeating-linear-gradient(to bottom, rgba(16,185,129,0.05) 0px, rgba(16,185,129,0.05) 1px, transparent 1px, transparent ${noteHeight + 2}px)`,
                        ].join(', '),
                      }}
                    >
                      {/* Loop Region Shading in Track Lane */}
                      {loopState.enabled && (
                        <div
                          className="absolute top-0 bottom-0 bg-purple-900/10 border-x border-purple-500/20 pointer-events-none z-0"
                          style={{
                            left: timeToPixel(loopState.start),
                            width: Math.max(0, timeToPixel(loopState.end - loopState.start))
                          }}
                        />
                      )}
                    </div>

                    {/* Playhead Overlay in Track Lane — rendered ABOVE MIDI clips & notes (z-50) */}
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{ width: timeToPixel(effectiveDuration), zIndex: 50, transform: `translateX(-${scrollX}px)` }}
                    >
                      <PlayheadCursor
                        pixelsPerBeat={(gridWidth * zoom) / 4}
                        currentTimeOverride={currentTime}
                        className="absolute top-0 bottom-0 w-0.5 bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)] pointer-events-none"
                      />
                    </div>
                    
                    {/* Phase 4.9: Bitwig Arranger Clips & Notes for this track */}
                    <div className="relative w-full h-full" style={{ width: timeToPixel(effectiveDuration), zIndex: 10, transform: `translateX(-${scrollX}px)` }}>
                      {/* Time Selection Shading Overlay (Single-Point Line or Range across Selected Tracks) */}
                      {timeSelection && (() => {
                        const isTrackIncluded = selectedTrackIndices.size === 0 || selectedTrackIndices.has(originalIndex);
                        const isSinglePoint = Math.abs(timeSelection.end - timeSelection.start) < 0.0005;
                        return (
                        <div
                          className={`absolute top-0 bottom-0 pointer-events-none z-25 ${
                            isSinglePoint
                              ? isTrackIncluded
                                ? 'w-0.5 bg-purple-400 shadow-[0_0_10px_rgba(192,132,252,0.95)]'
                                : 'w-[1px] border-l border-dashed border-purple-400/35'
                              : isTrackIncluded
                              ? 'bg-purple-500/25 border-x-2 border-purple-400'
                              : 'bg-purple-500/5 border-x border-purple-500/20'
                          }`}
                          style={{
                            left: timeToPixel(timeSelection.start),
                            width: isSinglePoint ? undefined : Math.max(2, timeToPixel(timeSelection.end - timeSelection.start))
                          }}
                        >
                          {!isSinglePoint && isTrackIncluded && (
                          <>
                          {/* Alt+Drag Left Edge to Freely Scale Time Selection Across Clips */}
                          <div
                            className="absolute left-0 top-0 bottom-0 w-2 -ml-1 pointer-events-auto cursor-ew-resize hover:bg-purple-400/60"
                            title="Alt+Drag left edge to scale clips & events across time selection"
                            onMouseDown={(e) => {
                              if (!e.altKey) return;
                              e.stopPropagation();
                              const startX = e.clientX;
                              const origStart = timeSelection.start;
                              const origEnd = timeSelection.end;
                              const baseClips = activeClipsRef.current;
                              const gridStep = 4 / quantization;
                              let latestClips = baseClips;
                              setDragStatusHint('Alt+Drag Time Selection Left: Scaling across selection...');

                              const onMove = (mv: MouseEvent) => {
                                const deltaBeats = pixelToTimeRaw(mv.clientX - startX);
                                const rawStart = Math.max(0, Math.min(origEnd - 0.5, origStart + deltaBeats));
                                const shouldSnap = mv.shiftKey ? !snapToGrid : snapToGrid;
                                const nextStart = Math.min(
                                  origEnd - 0.5,
                                  Math.max(0, shouldSnap ? Math.round(rawStart / gridStep) * gridStep : rawStart)
                                );
                                const factor = (origEnd - nextStart) / Math.max(0.25, origEnd - origStart);
                                latestClips = baseClips.map(c => {
                                  const cEnd = c.start + c.duration;
                                  if (cEnd <= origStart || c.start >= origEnd) return c;
                                  return {
                                    ...scaleClipContent(c, c.duration * factor, 'right'),
                                    start: Math.max(0, origEnd - (origEnd - c.start) * factor)
                                  };
                                });
                                setActiveClips(latestClips);
                                setTimeSelection({ start: nextStart, end: origEnd });
                                setDragStatusHint(`Scale Selection: ${(factor * 100).toFixed(0)}% (${nextStart.toFixed(2)} - ${origEnd.toFixed(2)}b)`);
                              };

                              const onUp = () => {
                                window.removeEventListener('mousemove', onMove);
                                window.removeEventListener('mouseup', onUp);
                                setDragStatusHint(null);
                                syncClipsToTrackNotes(latestClips);
                              };

                              window.addEventListener('mousemove', onMove);
                              window.addEventListener('mouseup', onUp);
                            }}
                          />
                          {/* Alt+Drag Right Edge to Freely Scale Time Selection Across Clips */}
                          <div
                            className="absolute right-0 top-0 bottom-0 w-2 -mr-1 pointer-events-auto cursor-ew-resize hover:bg-purple-400/60"
                            title="Alt+Drag right edge to scale clips & events across time selection"
                            onMouseDown={(e) => {
                              if (!e.altKey) return;
                              e.stopPropagation();
                              const startX = e.clientX;
                              const origStart = timeSelection.start;
                              const origEnd = timeSelection.end;
                              const baseClips = activeClipsRef.current;
                              const gridStep = 4 / quantization;
                              let latestClips = baseClips;
                              setDragStatusHint('Alt+Drag Time Selection Right: Scaling across selection...');

                              const onMove = (mv: MouseEvent) => {
                                const deltaBeats = pixelToTimeRaw(mv.clientX - startX);
                                const rawEnd = Math.max(origStart + 0.5, origEnd + deltaBeats);
                                const shouldSnap = mv.shiftKey ? !snapToGrid : snapToGrid;
                                const nextEnd = Math.max(
                                  origStart + 0.5,
                                  shouldSnap ? Math.round(rawEnd / gridStep) * gridStep : rawEnd
                                );
                                latestClips = scaleTimeSelectionAcrossClips(baseClips, origStart, origEnd, nextEnd);
                                setActiveClips(latestClips);
                                setTimeSelection({ start: origStart, end: nextEnd });
                                const pct = ((nextEnd - origStart) / Math.max(0.25, origEnd - origStart)) * 100;
                                setDragStatusHint(`Scale Selection: ${pct.toFixed(0)}% (${origStart.toFixed(2)} - ${nextEnd.toFixed(2)}b)`);
                              };

                              const onUp = () => {
                                window.removeEventListener('mousemove', onMove);
                                window.removeEventListener('mouseup', onUp);
                                setDragStatusHint(null);
                                syncClipsToTrackNotes(latestClips);
                              };

                              window.addEventListener('mousemove', onMove);
                              window.addEventListener('mouseup', onUp);
                            }}
                          />
                          </>
                          )}
                        </div>
                        );
                      })()}

                      {/* Render NeuroMod Containerized Clips (viewport-culled with 240px overscan) */}
                      {groupNotesInClips && activeClips
                        .filter((clip) => {
                          if (clip.trackId !== track.id && clip.channel !== track.channel) return false;
                          if (selectedClipId === clip.id || selectedClipIds.has(clip.id)) return true;
                          const viewportW = Math.max(800, (arrangeRef.current?.clientWidth || 1600) - trackListWidth);
                          const visStart = Math.max(0, pixelToTimeRaw(Math.max(0, scrollX - 240)));
                          const visEnd = pixelToTimeRaw(scrollX + viewportW + 240);
                          return clip.start + clip.duration >= visStart && clip.start <= visEnd;
                        })
                        .map(clip => {
                          const clipX = timeToPixel(clip.start);
                          const clipW = Math.max(timeToPixel(clip.duration), 28);
                          const isClipSelected = selectedClipId === clip.id || selectedClipIds.has(clip.id);
                          const loopLen = clip.loopLength > 0 ? clip.loopLength : Math.max(0.25, clip.duration);
                          const numIterations = clip.loopEnabled ? Math.max(1, Math.ceil(clip.duration / loopLen)) : 1;
                          const bodyHeight = Math.max(24, trackHeight - 28);
                          const fadeInPx = Math.min(clipW, Math.max(0, timeToPixel(clip.fadeIn || 0)));
                          const fadeOutPx = Math.min(clipW, Math.max(0, timeToPixel(clip.fadeOut || 0)));

                          const startFadeDrag = (e: React.MouseEvent, isFadeIn: boolean) => {
                            e.stopPropagation();
                            const startX = e.clientX;
                            const startY = e.clientY;
                            const baseClips = activeClipsRef.current;
                            const origFade = isFadeIn ? (clip.fadeIn || 0) : (clip.fadeOut || 0);
                            const origCurve = clip.fadeCurve ?? 0;
                            const gridStep = 4 / quantization;
                            let latestClips = baseClips;

                            const onMove = (mv: MouseEvent) => {
                              const shouldSnap = mv.shiftKey ? !snapToGrid : snapToGrid;
                              if (mv.altKey) {
                                const nextCurve = Math.max(-1, Math.min(1, origCurve - (mv.clientY - startY) / 60));
                                latestClips = baseClips.map(c => c.id === clip.id ? { ...c, fadeCurve: Math.round(nextCurve * 100) / 100 } : c);
                                setDragStatusHint(`Fade Slope Curve: ${nextCurve.toFixed(2)}`);
                              } else {
                                const dxBeats = pixelToTimeRaw(mv.clientX - startX) * (isFadeIn ? 1 : -1);
                                const rawFade = Math.max(0, Math.min(clip.duration * 0.9, origFade + dxBeats));
                                const nextFade = shouldSnap ? Math.round(rawFade / (gridStep / 2)) * (gridStep / 2) : rawFade;
                                latestClips = baseClips.map(c =>
                                  c.id === clip.id ? { ...c, [isFadeIn ? 'fadeIn' : 'fadeOut']: Math.round(nextFade * 100) / 100 } : c
                                );
                                setDragStatusHint(`${isFadeIn ? 'Fade In' : 'Fade Out'}: ${nextFade.toFixed(2)} beats (Alt+Vertical = Curve)`);
                              }
                              setActiveClips(latestClips);
                            };

                            const onUp = () => {
                              window.removeEventListener('mousemove', onMove);
                              window.removeEventListener('mouseup', onUp);
                              setDragStatusHint(null);
                              syncClipsToTrackNotes(latestClips, new Set([clip.trackId]), new Set([clip.channel]));
                            };

                            window.addEventListener('mousemove', onMove);
                            window.addEventListener('mouseup', onUp);
                          };

                          return (
                            <div
                              key={clip.id}
                              className={`absolute top-1 bottom-1 rounded-lg border flex flex-col overflow-hidden select-none transition-all backdrop-blur-sm ${
                                isClipSelected
                                  ? 'border-cyan-400 ring-2 ring-cyan-500/40 z-20'
                                  : 'border-white/15 hover:border-cyan-400/50 z-10'
                              }`}
                              style={{
                                left: clipX,
                                width: clipW,
                                background: `linear-gradient(180deg, ${clip.color}28 0%, rgba(16, 18, 28, 0.88) 42%, rgba(9, 10, 16, 0.95) 100%)`,
                                borderColor: isClipSelected ? '#38bdf8' : `${clip.color}60`,
                                boxShadow: isClipSelected
                                  ? `0 12px 28px -4px rgba(0, 0, 0, 0.95), 0 0 18px ${clip.color}45, inset 0 1px 0 rgba(255, 255, 255, 0.2)`
                                  : `0 8px 22px -4px rgba(0, 0, 0, 0.9), 0 2px 10px rgba(0, 0, 0, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.08)`
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (selectedTool === 'eraser') {
                                  handleDeleteClips([clip.id]);
                                  return;
                                }
                                if (e.shiftKey) {
                                  setSelectedClipIds(s => {
                                    const next = new Set(s);
                                    if (next.has(clip.id)) next.delete(clip.id);
                                    else next.add(clip.id);
                                    return next;
                                  });
                                } else {
                                  setSelectedClipId(clip.id);
                                  setSelectedClipIds(new Set([clip.id]));
                                }
                                setShowClipInspector(true);
                                setActiveTrackIndex(originalIndex);
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setSelectedClipId(clip.id);
                                setSelectedClipIds(new Set([clip.id]));
                                setActiveTrackIndex(originalIndex);
                                if (onOpenMidiEditor) {
                                  onOpenMidiEditor(originalIndex, clip.id);
                                } else {
                                  setShowPianoRoll(true);
                                }
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setSelectedClipId(clip.id);
                                setSelectedClipIds(new Set([clip.id]));
                                setShowClipInspector(true);
                                setClipContextMenu({ x: e.clientX, y: e.clientY, clipId: clip.id });
                              }}
                            >
                              {/* Bitwig Clip Header Bar: Drag Move / Ctrl+Drag Copy / Cross-Track Move */}
                              <div
                                className={`h-5 px-1.5 flex items-center justify-between border-b font-mono text-[9px] font-bold ${
                                  selectedTool === 'split'
                                    ? 'cursor-crosshair'
                                    : selectedTool === 'eraser'
                                    ? 'cursor-not-allowed'
                                    : 'cursor-grab active:cursor-grabbing'
                                }`}
                                style={{
                                  background: `linear-gradient(90deg, ${clip.color}55 0%, rgba(20, 22, 34, 0.92) 100%)`,
                                  borderColor: `${clip.color}65`,
                                  color: '#ffffff',
                                  textShadow: '0 1px 3px rgba(0,0,0,0.9)'
                                }}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedClipId(clip.id);
                                  setSelectedClipIds(new Set([clip.id]));
                                  setActiveTrackIndex(originalIndex);
                                  if (onOpenMidiEditor) {
                                    onOpenMidiEditor(originalIndex, clip.id);
                                  } else {
                                    setShowPianoRoll(true);
                                  }
                                }}
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  if (selectedTool === 'eraser') {
                                    handleDeleteClips([clip.id]);
                                    return;
                                  }
                                  if (selectedTool === 'split') {
                                    const hdrRect = e.currentTarget.getBoundingClientRect();
                                    const rawCut = clip.start + pixelToTimeRaw(e.clientX - hdrRect.left);
                                    const gridStep = 4 / quantization;
                                    const cutBeat = !e.shiftKey && snapToGrid ? Math.round(rawCut / gridStep) * gridStep : rawCut;
                                    handleSplitAtTime(clip.id, cutBeat);
                                    return;
                                  }

                                  const isAlreadyMultiSelected = selectedClipIds.has(clip.id);
                                  const activeSelection = isAlreadyMultiSelected ? new Set(selectedClipIds) : new Set([clip.id]);
                                  setSelectedClipId(clip.id);
                                  if (!isAlreadyMultiSelected && !e.shiftKey) {
                                    setSelectedClipIds(new Set([clip.id]));
                                  }
                                  setShowClipInspector(true);

                                  const startX = e.clientX;
                                  const startY = e.clientY;
                                  const baseClips = activeClipsRef.current;
                                  const gridStep = 4 / quantization;
                                  const startVisIdx = visibleSortedTracks.findIndex(t => t.id === clip.trackId || t.channel === clip.channel);
                                  let latestClips = baseClips;
                                  let lastDeltaBeats = 0;
                                  let lastIsCopy = e.ctrlKey;
                                  let didMove = false;

                                  const onMove = (mv: MouseEvent) => {
                                    if (Math.abs(mv.clientX - startX) > 3 || Math.abs(mv.clientY - startY) > 3) {
                                      didMove = true;
                                    }
                                    if (!didMove) return;

                                    const deltaBeatsRaw = pixelToTimeRaw(mv.clientX - startX);
                                    const shouldSnap = mv.shiftKey ? !snapToGrid : snapToGrid;
                                    const snappedLeadStart = computeSnappedClipTime(Math.max(0, clip.start + deltaBeatsRaw), {
                                      snapGrid: shouldSnap,
                                      snapGridOffset: snapGridOffset && shouldSnap,
                                      snapEvents: snapToEvents && shouldSnap,
                                      gridStep,
                                      originalStart: clip.start,
                                      otherClips: baseClips.filter(c => !activeSelection.has(c.id)),
                                      clipDuration: clip.duration
                                    });
                                    lastDeltaBeats = snappedLeadStart - clip.start;
                                    lastIsCopy = mv.ctrlKey;
                                    const rowDelta = Math.round((mv.clientY - startY) / trackHeight);

                                    const resolveDestTrack = (c: ArrangerClip) => {
                                      const curVisIdx = visibleSortedTracks.findIndex(t => t.id === c.trackId || t.channel === c.channel);
                                      const baseIdx = curVisIdx >= 0 ? curVisIdx : Math.max(0, startVisIdx);
                                      const destIdx = Math.max(0, Math.min(visibleSortedTracks.length - 1, baseIdx + rowDelta));
                                      return visibleSortedTracks[destIdx];
                                    };

                                    if (lastIsCopy) {
                                      const previewCopies: ArrangerClip[] = baseClips
                                        .filter(c => activeSelection.has(c.id))
                                        .map((c, idx) => {
                                          const destTrack = resolveDestTrack(c);
                                          return {
                                            ...c,
                                            id: `__preview_copy_${c.id}_${idx}`,
                                            start: Math.max(0, c.start + lastDeltaBeats),
                                            trackId: destTrack ? destTrack.id : c.trackId,
                                            channel: destTrack ? destTrack.channel : c.channel,
                                            color: destTrack ? destTrack.color : c.color
                                          };
                                        });
                                      latestClips = [...baseClips, ...previewCopies];
                                    } else {
                                      latestClips = baseClips.map(c => {
                                        if (!activeSelection.has(c.id)) return c;
                                        const destTrack = resolveDestTrack(c);
                                        return {
                                          ...c,
                                          start: Math.max(0, c.start + lastDeltaBeats),
                                          trackId: destTrack ? destTrack.id : c.trackId,
                                          channel: destTrack ? destTrack.channel : c.channel,
                                          color: destTrack ? destTrack.color : c.color
                                        };
                                      });
                                    }

                                    setActiveClips(latestClips);
                                    const targetTrackObj = resolveDestTrack(clip);
                                    setDragStatusHint(
                                      `${lastIsCopy ? 'Ctrl+Drag Copy' : 'Move Clip'} -> Beat ${snappedLeadStart.toFixed(2)} (Δ ${lastDeltaBeats >= 0 ? '+' : ''}${lastDeltaBeats.toFixed(2)}b)${targetTrackObj ? ` | ${targetTrackObj.name}` : ''}${shouldSnap ? '' : ' [Free]'}${automationFollow && !lastIsCopy ? ' [Auto Follow]' : ''}`
                                    );
                                  };

                                  const onUp = () => {
                                    window.removeEventListener('mousemove', onMove);
                                    window.removeEventListener('mouseup', onUp);
                                    setDragStatusHint(null);
                                    if (!didMove) return;

                                    const affectedTIds = new Set<string>();
                                    const affectedChs = new Set<number>();

                                    if (lastIsCopy) {
                                      const stamp = Date.now();
                                      const committedIds: string[] = [];
                                      const copiedPairs: Array<{ origStart: number; origDuration: number; newStart: number; tIdx: number }> = [];
                                      const committedClips = latestClips.map((c, idx) => {
                                        if (c.id.startsWith('__preview_copy_')) {
                                          const newId = `clip_copy_${stamp}_${idx}_${Math.random().toString(36).substring(2, 5)}`;
                                          committedIds.push(newId);
                                          affectedTIds.add(c.trackId);
                                          affectedChs.add(c.channel);
                                          const origClip = baseClips.find(oc => Math.abs((oc.start + lastDeltaBeats) - c.start) < 0.05 && activeSelection.has(oc.id));
                                          const tIdx = tracks.findIndex(t => t.id === c.trackId || t.channel === c.channel);
                                          if (origClip && tIdx >= 0) {
                                            copiedPairs.push({ origStart: origClip.start, origDuration: origClip.duration, newStart: c.start, tIdx });
                                          }
                                          return { ...c, id: newId };
                                        }
                                        return c;
                                      });
                                      setActiveClips(committedClips);
                                      if (committedIds.length > 0) {
                                        setSelectedClipId(committedIds[0]);
                                        setSelectedClipIds(new Set(committedIds));
                                      }
                                      if (automationFollow) {
                                        copiedPairs.forEach(p => copyAutomationForClipClone(p.tIdx, p.origStart, p.origDuration, p.newStart));
                                      }
                                      syncClipsToTrackNotes(committedClips, affectedTIds, affectedChs);
                                    } else {
                                      baseClips.forEach(orig => {
                                        if (!activeSelection.has(orig.id)) return;
                                        affectedTIds.add(orig.trackId);
                                        affectedChs.add(orig.channel);
                                        const moved = latestClips.find(nc => nc.id === orig.id);
                                        if (moved) {
                                          affectedTIds.add(moved.trackId);
                                          affectedChs.add(moved.channel);
                                        }
                                        if (automationFollow && Math.abs(lastDeltaBeats) > 0.001) {
                                          const tIdx = tracks.findIndex(t => t.id === orig.trackId || t.channel === orig.channel);
                                          if (tIdx >= 0) shiftAutomationForClipMove(tIdx, orig.start, orig.duration, lastDeltaBeats);
                                        }
                                      });
                                      syncClipsToTrackNotes(latestClips, affectedTIds, affectedChs);
                                    }
                                  };

                                  window.addEventListener('mousemove', onMove);
                                  window.addEventListener('mouseup', onUp);
                                }}
                              >
                                <div className="flex items-center space-x-1 min-w-0 truncate">
                                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: clip.color }} />
                                  <span className="truncate">{clip.name}</span>
                                </div>
                                <div className="flex items-center space-x-1 flex-shrink-0 text-[8px] text-gray-300">
                                  {clip.loopEnabled && <Repeat className="w-2.5 h-2.5 text-cyan-300" />}
                                  {clip.transpose !== 0 && <span>{clip.transpose > 0 ? `+${clip.transpose}` : clip.transpose}st</span>}
                                  <button
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteClips([clip.id]);
                                    }}
                                    className="ml-0.5 p-0.5 rounded hover:bg-red-600/80 text-gray-300 hover:text-white transition"
                                    title="Delete Clip (Del)"
                                  >
                                    <Trash2 className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Clip Body Canvas: Fade Overlays, Loop Dividers, Knife/Quick Slice, Ctrl+Slide & Notes */}
                              <div
                                className={`relative flex-1 overflow-hidden pointer-events-auto ${
                                  selectedTool === 'split' ? 'cursor-crosshair' : ''
                                }`}
                                onMouseDown={(e) => {
                                  // Only intercept Knife / Alt-Quick-Slice / Alt-FadeCurve / Ctrl-Slide / Bottom-Half Time Select
                                  const isSplitAction = selectedTool === 'split' || e.altKey;
                                  const isSlideAction = e.ctrlKey && !isSplitAction;
                                  const bodyRect = e.currentTarget.getBoundingClientRect();
                                  const localX = e.clientX - bodyRect.left;
                                  const localY = e.clientY - bodyRect.top;

                                  if (!isSplitAction && !isSlideAction) {
                                    if (selectedTool === 'selector' && (selectionMode === 'time' || localY >= bodyHeight * 0.52)) {
                                      e.stopPropagation();
                                      setSelectionMode('time');
                                      setSelectedArrangerTarget('clips');
                                      setActiveTrackIndex(originalIndex);
                                      if (!e.shiftKey) {
                                        setSelectedTrackIndices(new Set([originalIndex]));
                                        setTrackSelectionAnchor(originalIndex);
                                      }
                                      const startBeat = snapTimeToGrid(clip.start + pixelToTimeRaw(localX));
                                      if (e.shiftKey && timeSelectionAnchor !== null) {
                                        setTimeSelection({ start: Math.min(timeSelectionAnchor, startBeat), end: Math.max(timeSelectionAnchor, startBeat) });
                                      } else {
                                        setTimeSelection({ start: startBeat, end: startBeat });
                                        setTimeSelectionAnchor(startBeat);
                                      }
                                      midiEngine.setTime(startBeat);

                                      const downX = e.clientX;
                                      const downY = e.clientY;
                                      const onTimeMove = (mv: MouseEvent) => {
                                        const hasDraggedHoriz = Math.abs(mv.clientX - downX) > 3;
                                        const curBeat = snapTimeToGrid(Math.max(0, clip.start + pixelToTimeRaw(mv.clientX - bodyRect.left)));
                                        if (hasDraggedHoriz) {
                                          setTimeSelection({ start: Math.min(startBeat, curBeat), end: Math.max(startBeat, curBeat) });
                                        }
                                        const rowDelta = Math.round((mv.clientY - downY) / trackHeight);
                                        if (rowDelta !== 0) {
                                          const targetDisp = Math.max(0, Math.min(visibleSortedTracks.length - 1, displayIndex + rowDelta));
                                          const lo = Math.min(displayIndex, targetDisp);
                                          const hi = Math.max(displayIndex, targetDisp);
                                          const rangeIdxs = new Set<number>();
                                          for (let i = lo; i <= hi; i++) {
                                            const origI = tracks.findIndex(t => t.id === visibleSortedTracks[i]?.id);
                                            if (origI >= 0) rangeIdxs.add(origI);
                                          }
                                          if (rangeIdxs.size > 0) setSelectedTrackIndices(rangeIdxs);
                                        }
                                      };
                                      const onTimeUp = () => {
                                        window.removeEventListener('mousemove', onTimeMove);
                                        window.removeEventListener('mouseup', onTimeUp);
                                      };
                                      window.addEventListener('mousemove', onTimeMove);
                                      window.addEventListener('mouseup', onTimeUp);
                                    }
                                    return;
                                  }

                                  e.stopPropagation();
                                  const startX = e.clientX;
                                  const startY = e.clientY;
                                  const baseClips = activeClipsRef.current;

                                  if (isSlideAction) {
                                    // Bitwig Ctrl+Drag inside clip: slide internal content offset/notes cleanly
                                    const gridStep = 4 / quantization;
                                    let latestClips = baseClips;
                                    const onSlideMove = (mv: MouseEvent) => {
                                      const rawDelta = pixelToTimeRaw(mv.clientX - startX);
                                      const shouldSnap = mv.shiftKey ? !snapToGrid : snapToGrid;
                                      const deltaBeats = shouldSnap ? Math.round(rawDelta / gridStep) * gridStep : rawDelta;
                                      latestClips = baseClips.map(c => c.id === clip.id ? slideClipContent(c, deltaBeats) : c);
                                      setActiveClips(latestClips);
                                      setDragStatusHint(`Slide Content: ${deltaBeats >= 0 ? '+' : ''}${deltaBeats.toFixed(2)} beats`);
                                    };
                                    const onSlideUp = () => {
                                      window.removeEventListener('mousemove', onSlideMove);
                                      window.removeEventListener('mouseup', onSlideUp);
                                      setDragStatusHint(null);
                                      syncClipsToTrackNotes(latestClips, new Set([clip.trackId]), new Set([clip.channel]));
                                    };
                                    window.addEventListener('mousemove', onSlideMove);
                                    window.addEventListener('mouseup', onSlideUp);
                                    return;
                                  }

                                  // Check if Alt-dragging inside an existing Fade In / Fade Out zone vertically to bend fadeCurve
                                  const inFadeZone = (fadeInPx > 4 && localX <= fadeInPx) || (fadeOutPx > 4 && localX >= clipW - fadeOutPx);
                                  if (selectedTool !== 'split' && e.altKey && inFadeZone) {
                                    const origCurve = clip.fadeCurve ?? 0;
                                    let latestClips = baseClips;
                                    const onCurveMove = (mv: MouseEvent) => {
                                      const nextCurve = Math.max(-1, Math.min(1, origCurve - (mv.clientY - startY) / 60));
                                      latestClips = baseClips.map(c => c.id === clip.id ? { ...c, fadeCurve: Math.round(nextCurve * 100) / 100 } : c);
                                      setActiveClips(latestClips);
                                      setDragStatusHint(`Fade Slope Curve: ${nextCurve.toFixed(2)}`);
                                    };
                                    const onCurveUp = () => {
                                      window.removeEventListener('mousemove', onCurveMove);
                                      window.removeEventListener('mouseup', onCurveUp);
                                      setDragStatusHint(null);
                                      syncClipsToTrackNotes(latestClips, new Set([clip.trackId]), new Set([clip.channel]));
                                    };
                                    window.addEventListener('mousemove', onCurveMove);
                                    window.addEventListener('mouseup', onCurveUp);
                                    return;
                                  }

                                  // Knife Single Split vs Alt+Drag Quick Slice (Shift+Alt unquantized)
                                  const startBeatRaw = clip.start + pixelToTimeRaw(localX);
                                  const gridStep = 4 / quantization;
                                  let didQuickSlice = false;
                                  let loBeat = startBeatRaw;
                                  let hiBeat = startBeatRaw;
                                  let sliceInterval = Math.max(0.25, gridStep);

                                  const onKnifeMove = (mv: MouseEvent) => {
                                    const dx = Math.abs(mv.clientX - startX);
                                    if (!(mv.altKey || e.altKey) || dx <= 6) return;
                                    didQuickSlice = true;
                                    const quantize = !mv.shiftKey && snapToGrid;
                                    sliceInterval = quantize ? Math.max(0.25, gridStep) : 0.25;
                                    const curRaw = Math.max(clip.start, Math.min(clip.start + clip.duration, clip.start + pixelToTimeRaw(mv.clientX - bodyRect.left)));
                                    const firstCut = quantize ? Math.round(startBeatRaw / sliceInterval) * sliceInterval : startBeatRaw;
                                    const curCut = quantize ? Math.round(curRaw / sliceInterval) * sliceInterval : curRaw;
                                    loBeat = Math.min(firstCut, curCut);
                                    hiBeat = Math.max(firstCut, curCut);
                                    const cuts: number[] = [];
                                    for (let b = loBeat; b <= hiBeat + 0.0001; b += sliceInterval) {
                                      const r = Math.round(b * 1000) / 1000;
                                      if (r > clip.start + 0.001 && r < clip.start + clip.duration - 0.001) cuts.push(r);
                                    }
                                    setQuickSlicePreview({ clipId: clip.id, cuts });
                                    setDragStatusHint(`Quick Slice: ${cuts.length} cuts @ ${sliceInterval}b${quantize ? '' : ' [Unquantized]'}`);
                                  };

                                  const onKnifeUp = (up: MouseEvent) => {
                                    window.removeEventListener('mousemove', onKnifeMove);
                                    window.removeEventListener('mouseup', onKnifeUp);
                                    setQuickSlicePreview(null);
                                    setDragStatusHint(null);
                                    if (didQuickSlice) {
                                      const slices = quickSliceClip(clip, loBeat, hiBeat, sliceInterval);
                                      if (slices.length > 1) {
                                        const nextClips = activeClipsRef.current.flatMap(c => (c.id === clip.id ? slices : [c]));
                                        setActiveClips(nextClips);
                                        setSelectedClipId(slices[0].id);
                                        setSelectedClipIds(new Set(slices.map(s => s.id)));
                                        syncClipsToTrackNotes(nextClips, new Set([clip.trackId]), new Set([clip.channel]));
                                      }
                                    } else if (selectedTool === 'split') {
                                      const singleBeat = !up.shiftKey && snapToGrid ? Math.round(startBeatRaw / gridStep) * gridStep : startBeatRaw;
                                      handleSplitAtTime(clip.id, singleBeat);
                                    }
                                  };

                                  window.addEventListener('mousemove', onKnifeMove);
                                  window.addEventListener('mouseup', onKnifeUp);
                                }}
                              >
                                {/* SVG Fade-In Curve Overlay */}
                                {fadeInPx > 2 && (
                                  <svg
                                    className="absolute left-0 top-0 pointer-events-none z-10"
                                    width={fadeInPx}
                                    height={bodyHeight}
                                    viewBox={`0 0 ${Math.max(4, fadeInPx)} ${bodyHeight}`}
                                    preserveAspectRatio="none"
                                  >
                                    <path
                                      d={buildFadePathD(fadeInPx, bodyHeight, clip.fadeCurve ?? 0, true)}
                                      fill="rgba(8, 10, 18, 0.58)"
                                      stroke="rgba(255, 255, 255, 0.72)"
                                      strokeWidth="1.5"
                                    />
                                  </svg>
                                )}

                                {/* SVG Fade-Out Curve Overlay */}
                                {fadeOutPx > 2 && (
                                  <svg
                                    className="absolute right-0 top-0 pointer-events-none z-10"
                                    width={fadeOutPx}
                                    height={bodyHeight}
                                    viewBox={`0 0 ${Math.max(4, fadeOutPx)} ${bodyHeight}`}
                                    preserveAspectRatio="none"
                                  >
                                    <path
                                      d={buildFadePathD(fadeOutPx, bodyHeight, clip.fadeCurve ?? 0, false)}
                                      fill="rgba(8, 10, 18, 0.58)"
                                      stroke="rgba(255, 255, 255, 0.72)"
                                      strokeWidth="1.5"
                                    />
                                  </svg>
                                )}

                                {/* White Triangle Fade Handles (Drag horizontally for length, Alt+Drag vertically for slope curve) */}
                                {[true, false].map((isFadeIn) => (
                                  <div
                                    key={`fade-handle-${isFadeIn ? 'in' : 'out'}`}
                                    className="absolute top-0 z-30 cursor-ew-resize pointer-events-auto group"
                                    style={
                                      isFadeIn
                                        ? { left: Math.max(4, fadeInPx - 5) }
                                        : { right: Math.max(4, fadeOutPx - 5) }
                                    }
                                    title={
                                      isFadeIn
                                        ? 'Drag White Triangle for Fade In • Alt+Drag vertically to bend Fade Curve'
                                        : 'Drag White Triangle for Fade Out • Alt+Drag vertically to bend Fade Curve'
                                    }
                                    onMouseDown={(e) => startFadeDrag(e, isFadeIn)}
                                  >
                                    <svg width="10" height="10" viewBox="0 0 10 10" className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                                      <polygon
                                        points={isFadeIn ? '0,0 10,0 0,10' : '0,0 10,0 10,10'}
                                        fill="#ffffff"
                                        className="opacity-80 group-hover:opacity-100"
                                      />
                                    </svg>
                                  </div>
                                ))}

                                {/* Loop Boundary Dividers (1st repeat dashed & draggable for loopLength; subsequent dotted) */}
                                {clip.loopEnabled && Array.from({ length: numIterations - 1 }).map((_, iterIdx) =>
                                  iterIdx === 0 ? (
                                    <div
                                      key={`loop-div-0`}
                                      className="absolute top-0 bottom-0 w-2.5 -ml-1 border-l-2 border-dashed border-cyan-300/80 hover:bg-cyan-400/25 cursor-ew-resize pointer-events-auto z-25"
                                      style={{ left: timeToPixel(loopLen) }}
                                      title="Drag 1st Repeat Marker to resize Loop Length while keeping Clip Duration fixed"
                                      onMouseDown={(e) => {
                                        e.stopPropagation();
                                        const startX = e.clientX;
                                        const origLoopLen = loopLen;
                                        const gridStep = 4 / quantization;
                                        const baseClips = activeClipsRef.current;
                                        let latestClips = baseClips;

                                        const onMove = (mv: MouseEvent) => {
                                          const deltaBeats = pixelToTimeRaw(mv.clientX - startX);
                                          const rawLen = Math.max(0.25, Math.min(clip.duration, origLoopLen + deltaBeats));
                                          const shouldSnap = mv.shiftKey ? !snapToGrid : snapToGrid;
                                          const nextLoopLen = Math.max(0.25, Math.min(clip.duration, shouldSnap ? Math.round(rawLen / gridStep) * gridStep : rawLen));
                                          latestClips = baseClips.map(c => c.id === clip.id ? { ...c, loopLength: nextLoopLen } : c);
                                          setActiveClips(latestClips);
                                          setDragStatusHint(`Loop Region Length: ${nextLoopLen.toFixed(2)} beats (Duration fixed: ${clip.duration.toFixed(2)}b)`);
                                        };

                                        const onUp = () => {
                                          window.removeEventListener('mousemove', onMove);
                                          window.removeEventListener('mouseup', onUp);
                                          setDragStatusHint(null);
                                          syncClipsToTrackNotes(latestClips, new Set([clip.trackId]), new Set([clip.channel]));
                                        };

                                        window.addEventListener('mousemove', onMove);
                                        window.addEventListener('mouseup', onUp);
                                      }}
                                    />
                                  ) : (
                                    <div
                                      key={`loop-div-${iterIdx}`}
                                      className="absolute top-0 bottom-0 border-l border-dotted border-cyan-400/35 pointer-events-none"
                                      style={{ left: timeToPixel((iterIdx + 1) * loopLen) }}
                                    />
                                  )
                                )}

                                {/* Quick Slice Preview Vertical Cut Lines */}
                                {quickSlicePreview && quickSlicePreview.clipId === clip.id && quickSlicePreview.cuts.map((cutBeat, cIdx) => (
                                  <div
                                    key={`qs-cut-${cIdx}`}
                                    className="absolute top-0 bottom-0 w-0.5 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.95)] pointer-events-none z-30"
                                    style={{ left: timeToPixel(cutBeat - clip.start) }}
                                  />
                                ))}

                                {/* Notes rendered inside clip via single DPR-scaled Canvas */}
                                <ClipMiniNotesCanvas
                                  clip={clip}
                                  clipWidthPx={clipW}
                                  bodyHeightPx={bodyHeight}
                                  pixelsPerBeat={(gridWidth * zoom) / 4}
                                  trackHeight={trackHeight}
                                  harmonicContainers={harmonicContainers}
                                />
                              </div>

                              {/* Top-Left Half-Bracket '[': Non-Destructive Trim/Reveal Start OR Alt+Drag Free Scale */}
                              <div
                                className="absolute left-0 top-0 h-[55%] w-2.5 hover:bg-cyan-400/40 cursor-ew-resize flex items-center justify-center group z-30"
                                title="Top-Left Half-Bracket: Drag to non-destructively trim/reveal start • Alt+Drag to freely scale content"
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  const startX = e.clientX;
                                  const baseClips = activeClipsRef.current;
                                  const origStart = clip.start;
                                  const origEnd = clip.start + clip.duration;
                                  const gridStep = 4 / quantization;
                                  let latestClips = baseClips;

                                  const onMove = (mv: MouseEvent) => {
                                    const deltaBeats = pixelToTimeRaw(mv.clientX - startX);
                                    const rawStart = Math.max(0, Math.min(origEnd - 0.25, origStart + deltaBeats));
                                    const shouldSnap = mv.shiftKey ? !snapToGrid : snapToGrid;
                                    const nextStart = Math.max(
                                      0,
                                      Math.min(
                                        origEnd - 0.25,
                                        computeSnappedClipTime(rawStart, {
                                          snapGrid: shouldSnap,
                                          snapGridOffset: snapGridOffset && shouldSnap,
                                          snapEvents: snapToEvents && shouldSnap,
                                          gridStep,
                                          originalStart: origStart,
                                          otherClips: baseClips.filter(c => c.id !== clip.id)
                                        })
                                      )
                                    );

                                    if (mv.altKey) {
                                      const nextDur = Math.max(0.25, origEnd - nextStart);
                                      latestClips = baseClips.map(c => c.id === clip.id ? scaleClipContent(c, nextDur, 'right') : c);
                                      setDragStatusHint(`Alt+Scale Clip (Right Anchor): ${nextDur.toFixed(2)} beats`);
                                    } else {
                                      latestClips = baseClips.map(c => c.id === clip.id ? resizeClipLeftNonDestructive(c, nextStart) : c);
                                      setDragStatusHint(`Trim Clip Start (Non-Destructive): Beat ${nextStart.toFixed(2)} (Offset ${((nextStart - origStart) + (clip.contentOffset || 0)).toFixed(2)}b)`);
                                    }
                                    setActiveClips(latestClips);
                                  };

                                  const onUp = () => {
                                    window.removeEventListener('mousemove', onMove);
                                    window.removeEventListener('mouseup', onUp);
                                    setDragStatusHint(null);
                                    syncClipsToTrackNotes(latestClips, new Set([clip.trackId]), new Set([clip.channel]));
                                  };

                                  window.addEventListener('mousemove', onMove);
                                  window.addEventListener('mouseup', onUp);
                                }}
                              >
                                <div className="w-1 h-3 border-l-2 border-t-2 border-white/50 group-hover:border-cyan-300 rounded-tl-sm" />
                              </div>

                              {/* Top-Right Half-Bracket ']': Crop/Extend Duration OR Alt+Drag Free Scale */}
                              <div
                                className="absolute right-0 top-0 h-[55%] w-2.5 hover:bg-cyan-400/40 cursor-ew-resize flex items-center justify-center group z-30"
                                title="Top-Right Half-Bracket: Drag to crop/extend duration • Alt+Drag to freely scale selected clip(s)"
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  const startX = e.clientX;
                                  const baseClips = activeClipsRef.current;
                                  const origDur = Math.max(0.25, clip.duration);
                                  const gridStep = 4 / quantization;
                                  const scaleSet = selectedClipIds.has(clip.id) && selectedClipIds.size > 1 ? selectedClipIds : new Set([clip.id]);
                                  let latestClips = baseClips;

                                  const onMove = (mv: MouseEvent) => {
                                    const deltaBeats = pixelToTimeRaw(mv.clientX - startX);
                                    const rawEnd = Math.max(clip.start + 0.25, clip.start + origDur + deltaBeats);
                                    const shouldSnap = mv.shiftKey ? !snapToGrid : snapToGrid;
                                    const snappedEnd = computeSnappedClipTime(rawEnd, {
                                      snapGrid: shouldSnap,
                                      snapGridOffset: snapGridOffset && shouldSnap,
                                      snapEvents: snapToEvents && shouldSnap,
                                      gridStep,
                                      originalStart: clip.start + origDur,
                                      otherClips: baseClips.filter(c => !scaleSet.has(c.id))
                                    });
                                    const newDur = Math.max(0.25, snappedEnd - clip.start);

                                    if (mv.altKey) {
                                      const factor = newDur / origDur;
                                      latestClips = baseClips.map(c =>
                                        scaleSet.has(c.id) ? scaleClipContent(c, Math.max(0.25, c.duration * factor), 'left') : c
                                      );
                                      setDragStatusHint(`Alt+Scale ${scaleSet.size > 1 ? `${scaleSet.size} Clips` : 'Clip'}: ${(factor * 100).toFixed(0)}% (${newDur.toFixed(2)}b)`);
                                    } else {
                                      latestClips = baseClips.map(c => c.id === clip.id ? { ...c, duration: newDur } : c);
                                      setDragStatusHint(`Resize Clip Length: ${newDur.toFixed(2)} beats`);
                                    }
                                    setActiveClips(latestClips);
                                  };

                                  const onUp = () => {
                                    window.removeEventListener('mousemove', onMove);
                                    window.removeEventListener('mouseup', onUp);
                                    setDragStatusHint(null);
                                    syncClipsToTrackNotes(latestClips, new Set([clip.trackId]), new Set([clip.channel]));
                                  };

                                  window.addEventListener('mousemove', onMove);
                                  window.addEventListener('mouseup', onUp);
                                }}
                              >
                                <div className="w-1 h-3 border-r-2 border-t-2 border-white/50 group-hover:border-cyan-300 rounded-tr-sm" />
                              </div>

                              {/* Bottom-Right Loop Bracket '↻': Enables Looping & Extends/Trims Loop Iterations */}
                              <div
                                className="absolute right-0 bottom-0 h-[45%] w-3 hover:bg-emerald-400/35 cursor-ew-resize flex items-center justify-center group z-30"
                                title="Bottom-Right Loop Bracket: Drag to enable Looping & extend repetitions"
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  const startX = e.clientX;
                                  const baseClips = activeClipsRef.current;
                                  const origDur = Math.max(0.25, clip.duration);
                                  const baseLoopLen = clip.loopLength > 0 ? clip.loopLength : origDur;
                                  const gridStep = 4 / quantization;
                                  let latestClips = baseClips;

                                  const onMove = (mv: MouseEvent) => {
                                    const deltaBeats = pixelToTimeRaw(mv.clientX - startX);
                                    const rawDur = Math.max(0.5, origDur + deltaBeats);
                                    const shouldSnap = mv.shiftKey ? !snapToGrid : snapToGrid;
                                    const nextDur = Math.max(0.5, shouldSnap ? Math.round(rawDur / gridStep) * gridStep : rawDur);
                                    latestClips = baseClips.map(c =>
                                      c.id === clip.id ? { ...c, loopEnabled: true, loopLength: baseLoopLen, duration: nextDur } : c
                                    );
                                    setActiveClips(latestClips);
                                    const reps = (nextDur / baseLoopLen).toFixed(2);
                                    setDragStatusHint(`Loop Clip -> ${nextDur.toFixed(2)} beats (${reps}x reps of ${baseLoopLen.toFixed(2)}b)`);
                                  };

                                  const onUp = () => {
                                    window.removeEventListener('mousemove', onMove);
                                    window.removeEventListener('mouseup', onUp);
                                    setDragStatusHint(null);
                                    syncClipsToTrackNotes(latestClips, new Set([clip.trackId]), new Set([clip.channel]));
                                  };

                                  window.addEventListener('mousemove', onMove);
                                  window.addEventListener('mouseup', onUp);
                                }}
                              >
                                <Repeat className="w-2.5 h-2.5 text-white/55 group-hover:text-emerald-300" />
                              </div>
                            </div>
                          );
                        })}

                      {/* Raw individual MIDI notes view (shown when Clip Grouping is OFF or track has no clips) */}
                      {(() => {
                        const hasTrackClips = groupNotesInClips && activeClips.some(c => c.trackId === track.id || c.channel === track.channel);
                        if (hasTrackClips) return null;

                        const hasSoloedTrack = sortedTracks.some(t => t.solo);
                        const shouldShowTrack = hasSoloedTrack ? track.solo : !track.muted;
                        if (!shouldShowTrack) return null;

                        const visibleStartPx = Math.max(0, scrollX - 200);
                        const visibleEndPx = scrollX + (arrangeRef.current?.clientWidth || 1400) + 200;
                        
                        return track.notes
                          .filter(note => {
                            const noteX = timeToPixel(note.start);
                            const noteW = Math.max(timeToPixel(note.duration), 20);
                            return (noteX + noteW >= visibleStartPx && noteX <= visibleEndPx);
                          })
                          .map((note) => {
                          const x = timeToPixel(note.start);
                          const y = getRawNoteLaneY(note.note);
                          const width = Math.max(timeToPixel(note.duration), 20);
                          const isSelected = selectedNotes.has(note.id);
                          
                          return (
                            <div
                              key={note.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveTrackIndex(originalIndex);
                                if (selectedTool === 'eraser') {
                                  deleteNotes(new Set([note.id]));
                                  return;
                                }
                                selectNoteLocal(note.id, e.ctrlKey ? 'toggle' : e.shiftKey ? 'range' : 'single');
                              }}
                              className={`absolute rounded-md border-2 transition-all select-none ${
                                isSelected 
                                  ? 'bg-dnb-accent border-white shadow-[0_0_14px_rgba(34,197,94,0.8)] z-30 scale-105' 
                                  : track.muted && !hasSoloedTrack 
                                    ? 'bg-gray-500/50 border-gray-400/50 opacity-50 z-5'
                                    : 'border-black/40 hover:brightness-125 z-10'
                              } ${
                                selectedTool === 'move' ? 'cursor-move' :
                                selectedTool === 'eraser' ? 'cursor-not-allowed' :
                                'cursor-pointer'
                              }`}
                              style={{
                                left: x,
                                top: y,
                                width,
                                height: noteHeight,
                                backgroundColor: isSelected ? undefined : (track.color || '#10b981'),
                                boxShadow: isSelected
                                  ? undefined
                                  : '0 3px 10px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.28)'
                              }}
                              title={`${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][note.note % 12]}${Math.floor(note.note / 12) - 1} | Vel: ${note.velocity} | Beat: ${note.start.toFixed(2)} (Click or Shift+Click to select, Ctrl+G to group in Clip)`}
                            >
                              <div className="text-[10px] font-bold px-1.5 py-0.5 mononoki leading-none truncate text-black/90">
                                {note.velocity}
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </td>
                </tr>

                {expandedAutomationTracks.has(track.id) && (() => {
                  const pixelsPerBeat = (gridWidth * zoom) / 4;
                  const trackLanes = track.automation || [];
                  const jokerParam = automationFocusBus.getTrackActiveParameter(track.id, 'volume');
                  const isPinned = automationFocusBus.isTrackPinned(track.id);
                  const favOnly = !!showFavoritesOnlyByTrack[track.id];
                  const catalog = buildSignalFlowCatalog({
                    existingLanes: trackLanes,
                    hostedPluginParams: hostedPluginParamsByTrack[track.id] || [],
                    midiChannel: track.channel
                  });
                  const jokerDesc = getParameterDescriptor(jokerParam, catalog);
                  const jokerLane = trackLanes.find(l => l.parameter === jokerParam);
                  const jokerHeight = jokerLane?.height || 64;

                  const upsertTrackLane = (param: string, mutator: (prev?: RichAutomationLane) => RichAutomationLane | null) => {
                    const existing = [...(track.automation || [])];
                    const idx = existing.findIndex(l => l.parameter === param);
                    const updated = mutator(idx >= 0 ? existing[idx] : undefined);
                    let nextLanes: RichAutomationLane[];
                    if (updated === null) {
                      nextLanes = existing.filter((_, i) => i !== idx);
                    } else if (idx >= 0) {
                      nextLanes = existing.map((l, i) => (i === idx ? updated : l));
                    } else {
                      nextLanes = [...existing, updated];
                    }
                    onTrackUpdate(originalIndex, { automation: nextLanes });
                  };

                  const fixedLanes = trackLanes.filter(l => {
                    if (l.parameter === jokerParam) return false;
                    if (favOnly) return !!l.favorite;
                    return l.visible !== false && (l.points.length > 0 || l.visible || l.favorite);
                  });

                  return (
                    <React.Fragment key={`auto_lanes_${track.id}`}>
                      {/* Primary Joker Automation Lane */}
                      <tr className="bg-[#090c14] border-b border-cyan-500/20">
                        <td
                          className="border-r border-white/10 p-2 align-top relative select-none"
                          style={{ width: trackListWidth, minWidth: trackListWidth, height: jokerHeight }}
                        >
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <button
                              type="button"
                              onClick={() => automationFocusBus.setTrackPinned(track.id, !isPinned)}
                              className={`p-1 rounded border text-[10px] transition ${
                                isPinned
                                  ? 'bg-cyan-600/35 border-cyan-400 text-cyan-200'
                                  : 'bg-[#121522] border-white/10 text-gray-400 hover:text-white'
                              }`}
                              title={isPinned ? 'Unpin Joker Lane (enable Parameter Follow)' : 'Pin Joker Lane (lock against Parameter Follow)'}
                            >
                              {isPinned ? <Pin className="w-3 h-3" /> : <PinOff className="w-3 h-3" />}
                            </button>

                            <select
                              value={jokerParam}
                              onChange={(e) => {
                                if (e.target.value === '__add_midi__') {
                                  setAddMidiModalTrackIndex(originalIndex);
                                  return;
                                }
                                automationFocusBus.setTrackActiveParameter(track.id, e.target.value);
                              }}
                              className="flex-1 min-w-0 bg-[#121522] border border-cyan-500/30 rounded px-1.5 py-0.5 text-[10px] font-medium text-cyan-200 focus:outline-none"
                            >
                              {Array.from(new Set(catalog.map(c => c.groupName))).map(group => (
                                <optgroup key={group} label={group}>
                                  {catalog.filter(c => c.groupName === group).map(item => (
                                    <option key={item.parameter} value={item.parameter}>
                                      {item.label}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                              <optgroup label="MIDI Actions">
                                <option value="__add_midi__">+ Add MIDI lane...</option>
                              </optgroup>
                            </select>

                            <button
                              type="button"
                              onClick={() => {
                                upsertTrackLane(jokerParam, (prev) => ({
                                  ...(prev || { parameter: jokerParam, points: [], enabled: true }),
                                  parameter: jokerParam,
                                  label: jokerDesc.label,
                                  visible: true,
                                  defaultValue: jokerDesc.defaultValue
                                }));
                              }}
                              className="p-1 rounded bg-[#121522] border border-white/10 text-cyan-300 hover:bg-cyan-600/25"
                              title="Add as Fixed Automation Lane"
                            >
                              <Plus className="w-3 h-3" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setShowFavoritesOnlyByTrack(prev => ({ ...prev, [track.id]: !favOnly }))}
                              className={`p-1 rounded border transition ${
                                favOnly
                                  ? 'bg-amber-500/25 border-amber-400 text-amber-300'
                                  : 'bg-[#121522] border-white/10 text-gray-400 hover:text-amber-300'
                              }`}
                              title="Show Starred Favorite Lanes Only / Show All"
                            >
                              <Star className="w-3 h-3" />
                            </button>
                          </div>

                          <div className="flex items-center justify-between text-[9px] font-mono text-gray-500">
                            <span className={automationFocusBus.isOverridden(track.id, jokerParam) ? 'text-emerald-400 font-bold' : 'text-cyan-400'}>
                              {automationFocusBus.isOverridden(track.id, jokerParam) ? '● OVERRIDDEN' : '● JOKER LANE'}
                            </span>
                            <span>{(jokerLane?.points.length ?? 0)} pts</span>
                          </div>

                          {/* Lane Height Resize Handle */}
                          <div
                            onMouseDown={(ev) => {
                              ev.stopPropagation();
                              const startY = ev.clientY;
                              const startH = jokerHeight;
                              const onMove = (mv: MouseEvent) => {
                                const nextH = Math.round(clamp(startH + (mv.clientY - startY), 44, 160));
                                upsertTrackLane(jokerParam, (prev) => ({
                                  ...(prev || { parameter: jokerParam, points: [], enabled: true }),
                                  height: nextH
                                }));
                              };
                              const onUp = () => {
                                window.removeEventListener('mousemove', onMove);
                                window.removeEventListener('mouseup', onUp);
                              };
                              window.addEventListener('mousemove', onMove);
                              window.addEventListener('mouseup', onUp);
                            }}
                            className="absolute bottom-0 left-0 right-0 h-1.5 cursor-ns-resize hover:bg-cyan-500/40"
                            title="Drag to resize lane height"
                          />
                        </td>

                        <td className="relative p-0 overflow-hidden bg-[#070910]" style={{ height: jokerHeight }}>
                          <div style={{ width: timeToPixel(duration), transform: `translateX(-${scrollX}px)` }}>
                            <AutomationLaneCanvas
                              points={jokerLane?.points || []}
                              operator="absolute"
                              ghostNotes={track.notes.map(n => ({ start: n.start, duration: n.duration, pitch: n.note }))}
                              pixelsPerBeat={pixelsPerBeat}
                              totalBeats={duration}
                              height={jokerHeight}
                              snapInterval={snapToGrid ? 4 / quantization : 0}
                              defaultValue={jokerDesc.defaultValue}
                              parameterDescriptor={jokerDesc}
                              isOverridden={automationFocusBus.isOverridden(track.id, jokerParam)}
                              oneBasedRuler={false}
                              playheadBeat={currentTime > 0 ? currentTime : undefined}
                              onChange={(nextPts) => {
                                upsertTrackLane(jokerParam, (prev) => ({
                                  ...(prev || { parameter: jokerParam, points: [], enabled: true }),
                                  parameter: jokerParam,
                                  label: jokerDesc.label,
                                  enabled: true,
                                  points: nextPts
                                }));
                              }}
                              onJumpLane={(dir) => {
                                if (dir === 'down' && fixedLanes.length > 0) {
                                  automationFocusBus.setTrackActiveParameter(track.id, fixedLanes[0].parameter);
                                }
                              }}
                            />
                          </div>
                        </td>
                      </tr>

                      {/* Fixed Automation Lanes */}
                      {fixedLanes.map((lane, fIdx) => {
                        const lDesc = getParameterDescriptor(lane.parameter, catalog);
                        const laneH = lane.height || 54;
                        return (
                          <tr key={`fixed_lane_${track.id}_${lane.parameter}`} className="bg-[#080a12] border-b border-white/10">
                            <td
                              className="border-r border-white/10 px-2 py-1.5 align-top relative select-none"
                              style={{ width: trackListWidth, minWidth: trackListWidth, height: laneH }}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span
                                  onClick={() => automationFocusBus.setTrackActiveParameter(track.id, lane.parameter)}
                                  className="text-[10px] font-semibold text-gray-200 truncate cursor-pointer hover:text-cyan-300"
                                  title={lDesc.label}
                                >
                                  {lDesc.shortLabel}
                                </span>
                                <div className="flex items-center space-x-1">
                                  <button
                                    type="button"
                                    onClick={() => upsertTrackLane(lane.parameter, (prev) => prev ? { ...prev, favorite: !prev.favorite } : null)}
                                    className={`p-0.5 rounded ${lane.favorite ? 'text-amber-400' : 'text-gray-500 hover:text-amber-300'}`}
                                    title="Toggle Favorite Automation Lane"
                                  >
                                    <Star className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => upsertTrackLane(lane.parameter, (prev) => prev ? { ...prev, visible: false } : null)}
                                    className="p-0.5 rounded text-gray-500 hover:text-gray-200"
                                    title="Hide Fixed Lane (keeps automation)"
                                  >
                                    <EyeOff className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => upsertTrackLane(lane.parameter, () => null)}
                                    className="p-0.5 rounded text-gray-500 hover:text-rose-400"
                                    title="Delete Automation"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                              <div className="text-[9px] font-mono text-gray-500 mt-0.5">
                                {lane.points.length} pts
                              </div>
                            </td>

                            <td className="relative p-0 overflow-hidden bg-[#06080f]" style={{ height: laneH }}>
                              <div style={{ width: timeToPixel(duration), transform: `translateX(-${scrollX}px)` }}>
                                <AutomationLaneCanvas
                                  points={lane.points}
                                  operator="absolute"
                                  ghostNotes={track.notes.map(n => ({ start: n.start, duration: n.duration, pitch: n.note }))}
                                  pixelsPerBeat={pixelsPerBeat}
                                  totalBeats={duration}
                                  height={laneH}
                                  snapInterval={snapToGrid ? 4 / quantization : 0}
                                  defaultValue={lDesc.defaultValue}
                                  parameterDescriptor={lDesc}
                                  isOverridden={automationFocusBus.isOverridden(track.id, lane.parameter)}
                                  oneBasedRuler={false}
                                  playheadBeat={currentTime > 0 ? currentTime : undefined}
                                  onChange={(nextPts) => {
                                    upsertTrackLane(lane.parameter, (prev) => ({
                                      ...(prev || { parameter: lane.parameter, points: [], enabled: true }),
                                      points: nextPts
                                    }));
                                  }}
                                  onJumpLane={(dir) => {
                                    if (dir === 'up') {
                                      const prevTarget = fIdx > 0 ? fixedLanes[fIdx - 1].parameter : jokerParam;
                                      automationFocusBus.setTrackActiveParameter(track.id, prevTarget);
                                    } else if (fIdx + 1 < fixedLanes.length) {
                                      automationFocusBus.setTrackActiveParameter(track.id, fixedLanes[fIdx + 1].parameter);
                                    }
                                  }}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })()}
                </React.Fragment>
              );
            })}

            {/* Dedicated Audio Track Lanes (Stereo / Mono switchable with Waveform Clips + Automation Lanes) */}
            {audioTrackDefs.map((at) => {
              const laneClips = audioClips.filter((c) => c.trackIndex === at.index);
              const activeAutoParam = expandedAudioAuto[at.index] || null;
              const autoKey = activeAutoParam ? `${at.index}_${activeAutoParam}` : '';
              const autoPoints = autoKey ? (audioTrackAutoPoints[autoKey] || []) : [];
              const rowHeight = Math.max(52, audioTrackHeights[at.index] ?? Math.max(trackHeight, 76));
              const trackAccent = at.color || '#38bdf8';
              const trackInput = audioTrackInputs[at.index] || 'In 1-2';
              return (
                <React.Fragment key={`audio-frag-${at.index}`}>
                <tr
                  key={`audio-lane-${at.index}`}
                  className="border-b border-sky-500/30 bg-[#0b111d]/90 hover:bg-[#0e1626]"
                  style={{ height: rowHeight }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const files = Array.from(e.dataTransfer.files);
                    if (files.length === 0) return;
                    const file = files[0];
                    if (/\.(wav|mp3|flac|ogg|aiff|aif|m4a)$/i.test(file.name)) {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const dropPx = e.clientX - rect.left - trackListWidth + scrollX;
                      const dropBeat = Math.max(0, Math.floor(pixelToTime(dropPx) * 4) / 4);
                      void importDroppedAudioFile(file, at.index, dropBeat);
                    }
                  }}
                >
                  <td
                    className="relative border-r border-sky-500/30 pl-3 pr-2 py-1.5 align-middle bg-gradient-to-r from-[#0e1726] to-[#0a101b] overflow-hidden"
                    style={{ width: trackListWidth, minWidth: trackListWidth, maxWidth: trackListWidth, height: rowHeight }}
                  >
                    {/* MAGDA Synced Left Color Accent Bar */}
                    <div
                      className="absolute left-0 top-0 bottom-0 w-[3.5px]"
                      style={{ backgroundColor: trackAccent }}
                    />
                    {/* MAGDA Per-Track Vertical Resize Handle */}
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        const startY = e.clientY;
                        const startH = rowHeight;
                        const onResizeMove = (ev: MouseEvent) => {
                          const nextH = Math.max(52, Math.min(200, Math.round(startH + (ev.clientY - startY))));
                          setAudioTrackHeights((prev) => ({ ...prev, [at.index]: nextH }));
                        };
                        const onResizeUp = () => {
                          window.removeEventListener('mousemove', onResizeMove);
                          window.removeEventListener('mouseup', onResizeUp);
                        };
                        window.addEventListener('mousemove', onResizeMove);
                        window.addEventListener('mouseup', onResizeUp);
                      }}
                      className="absolute left-0 right-0 bottom-0 h-[5px] cursor-ns-resize hover:bg-sky-400/50 z-20"
                      title="Drag to resize Audio Track height"
                    />
                    <div className="flex flex-col justify-center gap-1 min-w-0">
                      {/* Row 1: Color Dot, Inline Rename, R/M/S, ST/MONO, Delete */}
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center space-x-1.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const palette = ['#38bdf8', '#34d399', '#a78bfa', '#f472b6', '#fbbf24', '#fb7185'];
                              const cur = at.color || '#38bdf8';
                              const nextColor = palette[(palette.indexOf(cur) + 1) % palette.length];
                              updateAudioTrackDef(at.index, { color: nextColor });
                            }}
                            className="w-2.5 h-2.5 rounded-full flex-shrink-0 border border-white/30"
                            style={{ backgroundColor: trackAccent }}
                            title="Click to cycle audio track color"
                          />
                          {renamingAudioTrackIndex === at.index ? (
                            <input
                              type="text"
                              autoFocus
                              value={audioTrackRenameDraft}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setAudioTrackRenameDraft(e.target.value)}
                              onBlur={() => {
                                const trimmed = audioTrackRenameDraft.trim();
                                if (trimmed) updateAudioTrackDef(at.index, { name: trimmed });
                                setRenamingAudioTrackIndex(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const trimmed = audioTrackRenameDraft.trim();
                                  if (trimmed) updateAudioTrackDef(at.index, { name: trimmed });
                                  setRenamingAudioTrackIndex(null);
                                } else if (e.key === 'Escape') {
                                  setRenamingAudioTrackIndex(null);
                                }
                              }}
                              className="w-20 bg-slate-950 text-sky-100 text-[10px] font-mono px-1 py-0.5 rounded border border-sky-400 outline-none"
                            />
                          ) : (
                            <span
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setRenamingAudioTrackIndex(at.index);
                                setAudioTrackRenameDraft(at.name);
                              }}
                              className="text-[11px] font-mono font-bold text-slate-100 truncate cursor-text"
                              title="Double-click to rename audio track"
                            >
                              {at.name}
                            </span>
                          )}
                        </div>
                        <select
                          value={trackInput}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setAudioTrackInputs((prev) => ({ ...prev, [at.index]: e.target.value }))}
                          className="bg-slate-950/90 text-[8px] font-mono text-slate-300 border border-slate-700/80 rounded px-1 py-0.2 outline-none max-w-[54px]"
                          title="Audio Input Source"
                        >
                          <option value="In 1-2">In 1-2</option>
                          <option value="In 1">In 1</option>
                          <option value="In 2">In 2</option>
                          <option value="None">None</option>
                        </select>
                        <div className="flex items-center gap-0.5 flex-shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedAudioAuto((prev) => ({
                                ...prev,
                                [at.index]: prev[at.index] ? null : 'volume',
                              }));
                            }}
                            className={`px-1 h-4 rounded text-[8px] font-mono font-bold border transition ${
                              activeAutoParam
                                ? 'bg-cyan-500 text-black border-cyan-300'
                                : 'bg-slate-800/90 text-cyan-300 border-slate-700 hover:bg-cyan-900/50'
                            }`}
                            title="Toggle Audio Track Automation Lane (Volume / Pan / Mute)"
                          >
                            A
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedAudioTakes((prev) => ({ ...prev, [at.index]: !prev[at.index] }));
                            }}
                            className={`px-1 h-4 rounded text-[8px] font-mono font-bold border transition ${
                              expandedAudioTakes[at.index]
                                ? 'bg-emerald-500 text-black border-emerald-300'
                                : 'bg-slate-800/90 text-emerald-300 border-slate-700 hover:bg-emerald-900/50'
                            }`}
                            title="AUDIO-PRO-007: Toggle Audio Comping / Take Lanes"
                          >
                            T
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateAudioTrackDef(at.index, { muted: !at.muted });
                            }}
                            className={`w-4 h-4 rounded text-[9px] font-bold flex items-center justify-center transition ${
                              at.muted ? 'bg-red-500 text-white' : 'bg-slate-800/90 text-slate-300 hover:bg-slate-700'
                            }`}
                            title="Mute Audio Track"
                          >
                            M
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateAudioTrackDef(at.index, { solo: !at.solo });
                            }}
                            className={`w-4 h-4 rounded text-[9px] font-bold flex items-center justify-center transition ${
                              at.solo ? 'bg-yellow-400 text-black' : 'bg-slate-800/90 text-slate-300 hover:bg-slate-700'
                            }`}
                            title="Solo Audio Track"
                          >
                            S
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateAudioTrackDef(at.index, { recordArmed: !at.recordArmed });
                            }}
                            className={`w-4 h-4 rounded text-[9px] font-bold flex items-center justify-center transition ${
                              at.recordArmed ? 'bg-rose-600 text-white animate-pulse' : 'bg-slate-800/90 text-rose-300 hover:bg-rose-900/60'
                            }`}
                            title="Record Arm Audio Track"
                          >
                            ●
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateAudioTrackDef(at.index, { isMono: !at.isMono });
                            }}
                            className={`px-1 h-4 rounded text-[8px] font-mono font-bold border transition ${
                              at.isMono
                                ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                                : 'bg-sky-500/25 border-sky-400 text-sky-200'
                            }`}
                            title="Switch Audio Track between Stereo (ST) and Mono (MONO)"
                          >
                            {at.isMono ? 'MO' : 'ST'}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const jb = JuceBridge.getInstance();
                              laneClips.forEach((c) => {
                                if (jb.isNative()) void jb.removeAudioClip(c.id);
                              });
                              setAudioClips((prev) => prev.filter((c) => c.trackIndex !== at.index));
                              audioTrackStore.removeTrack(at.index);
                            }}
                            className="w-4 h-4 rounded text-[9px] font-mono font-bold flex items-center justify-center bg-rose-950/60 text-rose-300 hover:bg-rose-600 hover:text-white border border-rose-500/40 transition"
                            title={`Delete ${at.name} and its clips`}
                          >
                            ×
                          </button>
                        </div>
                      </div>

                      {/* Row 2: Volume Fader, Pan, Phase Invert (Ø), Input Monitor */}
                      <div className="flex items-center gap-1 text-[8px] font-mono text-sky-300/80" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="range"
                          min={0}
                          max={1.5}
                          step={0.02}
                          value={at.volume ?? 1.0}
                          onChange={(e) => updateAudioTrackDef(at.index, { volume: Number(e.target.value) })}
                          onDoubleClick={() => updateAudioTrackDef(at.index, { volume: 1.0 })}
                          className="w-12 accent-sky-400 cursor-pointer h-1.5"
                          title={`Track Volume: ${Math.round((at.volume ?? 1.0) * 100)}% (double-click to reset)`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const cur = at.pan ?? 0;
                            const nextPan = cur < -0.25 ? 0 : cur < 0.25 ? 0.5 : cur < 0.75 ? -0.5 : 0;
                            updateAudioTrackDef(at.index, { pan: nextPan });
                          }}
                          className="px-1 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 hover:border-sky-400"
                          title="Click to cycle Pan (C / R50 / L50)"
                        >
                          {(at.pan ?? 0) === 0 ? 'C' : (at.pan ?? 0) > 0 ? `R${Math.round((at.pan ?? 0) * 100)}` : `L${Math.round(Math.abs(at.pan ?? 0) * 100)}`}
                        </button>
                        <button
                          type="button"
                          onClick={() => updateAudioTrackDef(at.index, { phaseInvert: !at.phaseInvert })}
                          className={`px-1 py-0.5 rounded border font-bold ${
                            at.phaseInvert ? 'bg-amber-500 text-black border-amber-300' : 'bg-slate-900 text-slate-400 border-slate-700'
                          }`}
                          title="Phase Invert (Ø)"
                        >
                          Ø
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const order: Array<'off' | 'auto' | 'in'> = ['off', 'auto', 'in'];
                            const nextMon = order[(order.indexOf(at.monitorMode || 'auto') + 1) % order.length];
                            updateAudioTrackDef(at.index, { monitorMode: nextMon });
                          }}
                          className={`px-1 py-0.5 rounded border uppercase ${
                            at.monitorMode === 'in'
                              ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200'
                              : at.monitorMode === 'auto'
                              ? 'bg-sky-500/20 border-sky-500/50 text-sky-200'
                              : 'bg-slate-900 border-slate-700 text-slate-500'
                          }`}
                          title="Input Monitor Mode: OFF / AUTO / IN"
                        >
                          {at.monitorMode || 'auto'}
                        </button>
                        <select
                          value={at.outputBus || 'Master'}
                          onChange={(e) => updateAudioTrackDef(at.index, { outputBus: e.target.value as any })}
                          className="flex-1 min-w-0 bg-slate-950 text-sky-200 border border-slate-700 rounded px-1 py-0.5 text-[8px] outline-none truncate"
                          title="Output Bus Routing"
                        >
                          <option value="Master">Master</option>
                          <option value="Drum Bus">Drum Bus</option>
                          <option value="Bass Bus">Bass Bus</option>
                          <option value="Music Bus">Music Bus</option>
                        </select>
                      </div>

                      {/* Row 3: Import WAV/MP3 + Input Source + Clip Count */}
                      <div className="flex items-center justify-between text-[8px] font-mono text-sky-400/75 gap-1">
                        {JuceBridge.getInstance().isNative() ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const beat = Math.max(0, Math.floor(currentTime * 4) / 4);
                              const startSample = Math.max(0, Math.round(beat * (60 / bpm) * 44100));
                              void JuceBridge.getInstance()
                                .browseAndImportAudioClip(at.index, startSample)
                                .then(async (res) => {
                                  if (res?.cancelled) return;
                                  if (res?.success) {
                                    await refreshNativeAudioClips();
                                    toastService.success(`Imported audio clip: ${res.name || 'Audio'}`);
                                  } else if (res?.error) {
                                    toastService.error(`Audio import failed: ${res.error}`);
                                  }
                                });
                            }}
                            className="px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/30 border border-sky-400/30 text-sky-200 cursor-pointer transition flex-shrink-0"
                            title="Import WAV, MP3, FLAC, OGG, AIFF, or M4A directly from disk (zero Base64 overhead)"
                          >
                            + WAV/MP3
                          </button>
                        ) : (
                          <label
                            onClick={(e) => e.stopPropagation()}
                            className="px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/30 border border-sky-400/30 text-sky-200 cursor-pointer transition flex-shrink-0"
                            title="Import WAV, MP3, FLAC, OGG, AIFF, or M4A directly onto this Audio Track"
                          >
                            + WAV/MP3
                            <input
                              type="file"
                              accept=".wav,.mp3,.flac,.ogg,.aif,.aiff,.m4a,audio/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void importDroppedAudioFile(f, at.index, Math.max(0, Math.floor(currentTime * 4) / 4));
                                e.target.value = '';
                              }}
                            />
                          </label>
                        )}
                        <select
                          value={at.inputSource || 'Mic/Line 1-2'}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => updateAudioTrackDef(at.index, { inputSource: e.target.value })}
                          className="flex-1 min-w-0 bg-slate-950/80 text-slate-300 border border-slate-800 rounded px-1 py-0.5 text-[8px] outline-none truncate"
                          title="Audio Input Source"
                        >
                          <option value="Mic/Line 1-2">In 1-2</option>
                          <option value="Stereo In">Stereo</option>
                          <option value="Loopback">Loopback</option>
                        </select>
                        <span className="flex-shrink-0">{laneClips.length}c</span>
                      </div>
                    </div>
                  </td>
                  <td className="relative p-0 overflow-hidden">
                    {/* Exact 1:1 MIDI-Matched Bar + Beat Grid */}
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        width: timeToPixel(effectiveDuration),
                        transform: `translateX(-${scrollX}px)`,
                        backgroundImage: `
                          repeating-linear-gradient(to right, rgba(148,163,184,0.28) 0px, rgba(148,163,184,0.28) 1px, transparent 1px, transparent ${Math.max(16, gridWidth * zoom)}px),
                          repeating-linear-gradient(to right, rgba(148,163,184,0.10) 0px, rgba(148,163,184,0.10) 1px, transparent 1px, transparent ${Math.max(4, (gridWidth * zoom) / 4)}px)
                        `,
                      }}
                    />
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{ width: timeToPixel(effectiveDuration), zIndex: 50, transform: `translateX(-${scrollX}px)` }}
                    >
                      <PlayheadCursor
                        pixelsPerBeat={(gridWidth * zoom) / 4}
                        currentTimeOverride={currentTime}
                        className="absolute top-0 bottom-0 w-0.5 bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)] pointer-events-none"
                      />
                    </div>
                    <div
                      className="relative w-full"
                      style={{ width: timeToPixel(effectiveDuration), height: rowHeight, zIndex: 10, transform: `translateX(-${scrollX}px)` }}
                    >
                      {/* LIVE-REC-001: Real-Time Growing Soundwave Overlay while Recording */}
                      {liveRec && liveRec.active && liveRec.trackIndex === at.index && (() => {
                        const recLeft = timeToPixel(liveRec.startBeat);
                        const recWidth = Math.max(28, timeToPixel(Math.max(0.1, liveRec.durationBeats)));
                        const peaks = liveRec.peaks;
                        const numBins = Math.max(1, peaks.length);
                        const midY = 50;
                        return (
                          <div
                            className="absolute top-1 bottom-1 rounded-md border-2 border-rose-400 bg-rose-950/75 shadow-[0_0_18px_rgba(244,63,94,0.65)] overflow-hidden pointer-events-none"
                            style={{ left: recLeft, width: recWidth, zIndex: 40 }}
                          >
                            <div className="flex items-center justify-between px-1.5 py-0.5 bg-rose-600/80 text-[9px] font-mono font-black text-white">
                              <span className="truncate">
                                ● REC · Take {liveRec.takeNumber} ({liveRec.loopMode.toUpperCase()})
                              </span>
                              <span className={liveRec.clipped ? 'text-yellow-200 animate-pulse' : 'text-rose-100'}>
                                {liveRec.clipped ? 'CLIP!' : `${liveRec.inputPeakDb > -80 ? liveRec.inputPeakDb.toFixed(1) : '-∞'} dB`}
                              </span>
                            </div>
                            <svg
                              viewBox="0 0 100 100"
                              preserveAspectRatio="none"
                              className="w-full h-[calc(100%-16px)] block"
                            >
                              <line x1="0" y1={midY} x2="100" y2={midY} stroke="rgba(251,113,133,0.35)" strokeWidth="0.8" />
                              {peaks.map((pk, idx) => {
                                const x = (idx / numBins) * 100;
                                const bw = Math.max(0.4, 100 / numBins);
                                const h = Math.max(2, Math.min(48, pk * 46));
                                return (
                                  <rect
                                    key={idx}
                                    x={x}
                                    y={midY - h}
                                    width={bw}
                                    height={h * 2}
                                    fill={pk > 0.92 ? '#fde047' : '#fb7185'}
                                    fillOpacity="0.92"
                                  />
                                );
                              })}
                            </svg>
                          </div>
                        );
                      })()}
                      {laneClips.map((clip) => {
                        const leftPx = timeToPixel(clip.startBeat);
                        const widthPx = Math.max(36, timeToPixel(clip.durationBeats));
                        const fadeInPx = Math.min(widthPx * 0.45, timeToPixel(clip.fadeInBeats));
                        const fadeOutPx = Math.min(widthPx * 0.45, timeToPixel(clip.fadeOutBeats));

                        const startAudioClipDrag = (
                          e: React.MouseEvent,
                          mode: 'move' | 'trim-left' | 'trim-right' | 'fade-in' | 'fade-out' | 'gain' | 'slip'
                        ) => {
                          e.stopPropagation();
                          e.preventDefault();
                          const startClientX = e.clientX;
                          const startClientY = e.clientY;
                          const isDuplicateDrag = mode === 'move' && (e.ctrlKey || e.metaKey);
                          const orig = { ...clip };
                          let latest = { ...clip };

                          const onMove = (ev: MouseEvent) => {
                            const deltaBeats = pixelToTimeRaw(ev.clientX - startClientX);
                            if (mode === 'move') {
                              const nextStart = Math.max(0, snapTimeToGrid(orig.startBeat + deltaBeats));
                              const deltaTracks = Math.round((ev.clientY - startClientY) / Math.max(52, rowHeight));
                              const nextTrackIndex = Math.max(0, Math.min(Math.max(0, audioTrackDefs.length - 1), orig.trackIndex + deltaTracks));
                              latest = { ...orig, startBeat: nextStart, trackIndex: nextTrackIndex };
                            } else if (mode === 'trim-right') {
                              const nextDur = Math.max(0.25, snapTimeToGrid(orig.durationBeats + deltaBeats));
                              if (ev.altKey) {
                                // MAGDA Alt+Edge time-stretch: adjust playbackRate proportionally
                                const ratio = orig.durationBeats / Math.max(0.25, nextDur);
                                const nextRate = Math.max(0.25, Math.min(4.0, Number(((orig.playbackRate || 1.0) * ratio).toFixed(3))));
                                latest = {
                                  ...orig,
                                  durationBeats: nextDur,
                                  playbackRate: nextRate,
                                  warpEnabled: true,
                                  fadeInBeats: Math.min(orig.fadeInBeats || 0, nextDur * 0.5),
                                  fadeOutBeats: Math.min(orig.fadeOutBeats || 0, nextDur * 0.5),
                                };
                              } else {
                                latest = {
                                  ...orig,
                                  durationBeats: nextDur,
                                  fadeInBeats: Math.min(orig.fadeInBeats || 0, nextDur * 0.5),
                                  fadeOutBeats: Math.min(orig.fadeOutBeats || 0, nextDur * 0.5),
                                };
                              }
                            } else if (mode === 'trim-left') {
                              const maxShift = orig.durationBeats - 0.25;
                              const shift = Math.max(-orig.sourceOffsetBeats, Math.min(maxShift, snapTimeToGrid(deltaBeats)));
                              const nextDur = Math.max(0.25, orig.durationBeats - shift);
                              latest = {
                                ...orig,
                                startBeat: Math.max(0, orig.startBeat + shift),
                                sourceOffsetBeats: Math.max(0, orig.sourceOffsetBeats + shift),
                                durationBeats: nextDur,
                                fadeInBeats: Math.min(orig.fadeInBeats || 0, nextDur * 0.5),
                                fadeOutBeats: Math.min(orig.fadeOutBeats || 0, nextDur * 0.5),
                              };
                            } else if (mode === 'fade-in') {
                              const nextFade = Math.max(0, Math.min(orig.durationBeats * 0.5, orig.fadeInBeats + deltaBeats));
                              latest = { ...orig, fadeInBeats: nextFade };
                            } else if (mode === 'fade-out') {
                              const nextFade = Math.max(0, Math.min(orig.durationBeats * 0.5, orig.fadeOutBeats - deltaBeats));
                              latest = { ...orig, fadeOutBeats: nextFade };
                            } else if (mode === 'gain') {
                              // Dragging up increases gain (0.0..2.0 = -inf..+6dB)
                              const deltaGain = (startClientY - ev.clientY) / 40;
                              const nextGain = Math.max(0.05, Math.min(2.0, Number((orig.gain + deltaGain).toFixed(2))));
                              latest = { ...orig, gain: nextGain };
                            } else if (mode === 'slip') {
                              // Alt+Drag slips audio content inside fixed timeline boundaries
                              const nextOffset = Math.max(0, Number((orig.sourceOffsetBeats - deltaBeats).toFixed(4)));
                              latest = { ...orig, sourceOffsetBeats: nextOffset };
                            }
                            setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? latest : x)));
                          };

                          const onUp = () => {
                            window.removeEventListener('mousemove', onMove);
                            window.removeEventListener('mouseup', onUp);
                            if (isDuplicateDrag && Math.abs(latest.startBeat - orig.startBeat) > 0.01) {
                              // Restore original clip and create duplicate at drop target
                              setAudioClips((prev) => prev.map((x) => (x.id === orig.id ? orig : x)));
                              const jb = JuceBridge.getInstance();
                              if (jb.isNative()) {
                                const spb = (60 / bpm) * (orig.sampleRate || 44100);
                                void jb
                                  .duplicateAudioClip(orig.id, Math.max(0, Math.round(latest.startBeat * spb)), latest.trackIndex)
                                  .then(() => refreshNativeAudioClips());
                              } else {
                                setAudioClips((prev) => [
                                  ...prev,
                                  { ...latest, id: `${orig.id}_dup_${Date.now()}` },
                                ]);
                              }
                              return;
                            }
                            commitAudioClipEdit(latest);
                            // ARRANGE-PRO-006: Record Audio Clip drag edit on global Undo/Redo stack
                            const beforeSnap = { ...orig };
                            const afterSnap = { ...latest };
                            CommandHistory.getInstance().record({
                              name: `Audio Clip ${mode} (${orig.name})`,
                              execute: () => {
                                setAudioClips((prev) => prev.map((x) => (x.id === afterSnap.id ? afterSnap : x)));
                                commitAudioClipEdit(afterSnap, false);
                              },
                              undo: () => {
                                setAudioClips((prev) => prev.map((x) => (x.id === beforeSnap.id ? beforeSnap : x)));
                                commitAudioClipEdit(beforeSnap, false);
                              },
                            });
                          };

                          window.addEventListener('mousemove', onMove);
                          window.addEventListener('mouseup', onUp);
                        };

                        return (
                          <div
                            key={clip.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedAudioClipId(clip.id);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setSelectedAudioClipId(clip.id);
                              contextMenuService.open(e.clientX, e.clientY, [
                                {
                                  label: 'Inspect Audio Clip',
                                  icon: '🔍',
                                  onClick: () => setSelectedAudioClipId(clip.id),
                                },
                                {
                                  label: 'Normalize Peak to 0 dB',
                                  icon: '📈',
                                  onClick: () => {
                                    const maxPk = clip.peaks.length > 0 ? Math.max(...clip.peaks) : 0.7;
                                    const normGain = Math.max(0.1, Math.min(2.0, Number((1.0 / Math.max(0.05, maxPk)).toFixed(2))));
                                    const updated = { ...clip, gain: normGain };
                                    setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? updated : x)));
                                    commitAudioClipEdit(updated, false);
                                  },
                                },
                                {
                                  label: clip.reversed ? 'Un-Reverse Playback' : 'Reverse Playback',
                                  icon: '⇄',
                                  onClick: () => {
                                    const nextRev = !clip.reversed;
                                    setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? { ...x, reversed: nextRev } : x)));
                                    const jb = JuceBridge.getInstance();
                                    if (jb.isNative()) void jb.setAudioClipReversed(clip.id, nextRev);
                                  },
                                },
                                {
                                  label: 'Duplicate Clip',
                                  icon: '⧉',
                                  onClick: () => {
                                    const nextStartBeat = clip.startBeat + clip.durationBeats;
                                    const jb = JuceBridge.getInstance();
                                    if (jb.isNative()) {
                                      const spb = (60 / bpm) * (clip.sampleRate || 44100);
                                      void jb.duplicateAudioClip(clip.id, Math.round(nextStartBeat * spb)).then(() => refreshNativeAudioClips());
                                    } else {
                                      setAudioClips((prev) => [...prev, { ...clip, id: `${clip.id}_dup_${Date.now()}`, startBeat: nextStartBeat }]);
                                    }
                                  },
                                },
                                {
                                  label: clip.muted ? 'Unmute Clip' : 'Mute Clip',
                                  icon: '🔇',
                                  dividerBefore: true,
                                  onClick: () => {
                                    const updated = { ...clip, muted: !clip.muted };
                                    setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? updated : x)));
                                    commitAudioClipEdit(updated, false);
                                  },
                                },
                                {
                                  label: 'Delete Audio Clip',
                                  icon: '🗑️',
                                  danger: true,
                                  onClick: () => {
                                    setAudioClips((prev) => prev.filter((x) => x.id !== clip.id));
                                    const jb = JuceBridge.getInstance();
                                    if (jb.isNative()) void jb.removeAudioClip(clip.id);
                                  },
                                },
                              ], `🌊 ${clip.name}`);
                            }}
                            className={`absolute top-1 bottom-1 rounded-[5px] border overflow-hidden shadow-md flex flex-col select-none transition-shadow ${
                              selectedAudioClipId === clip.id
                                ? 'ring-2 ring-white/90 border-white/80 bg-[#060d18]/72'
                                : clip.muted
                                ? 'bg-slate-900/55 border-slate-600/60 opacity-55'
                                : 'bg-[#060d18]/62 border-slate-400/40'
                            }`}
                            style={{ left: leftPx, width: widthPx, borderColor: selectedAudioClipId === clip.id ? '#ffffff' : `${trackAccent}99` }}
                            title={`${clip.name} (${at.isMono ? 'MONO' : clip.numChannels === 1 ? 'MONO' : 'STEREO'}) • Gain ${Math.round(clip.gain * 100)}% • Ctrl+Drag to Duplicate`}
                          >
                            {/* MAGDA Top Header Bar (~19px): Solid track-tinted strip */}
                            <div
                              onMouseDown={(e) => {
                                setSelectedAudioClipId(clip.id);
                                startAudioClipDrag(e, 'move');
                              }}
                              className="h-[19px] flex-shrink-0 px-1.5 flex items-center justify-between text-[9px] font-mono font-semibold text-slate-950 cursor-grab active:cursor-grabbing border-b border-black/30"
                              style={{ backgroundColor: clip.muted ? '#475569' : `${trackAccent}dd` }}
                              title="Drag header to move clip (Ctrl/Cmd+Drag to duplicate)"
                            >
                              <span className="truncate flex-1 drop-shadow-[0_1px_0_rgba(255,255,255,0.25)]">{clip.name}</span>
                              <div className="flex items-center space-x-1 flex-shrink-0 ml-1">
                                {clip.muted && (
                                  <button
                                    type="button"
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const updated = { ...clip, muted: false };
                                      setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? updated : x)));
                                      commitAudioClipEdit(updated, false);
                                    }}
                                    className="px-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[8px] font-bold tracking-wide shadow"
                                    title="This clip is muted (click to unmute immediately)"
                                  >
                                    🔇 MUTED
                                  </button>
                                )}
                                {clip.warpEnabled && (
                                  <span className="px-1 rounded bg-black/75 text-emerald-300 text-[8px] font-bold">
                                    {Math.round(bpm)}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const nextWarp = !clip.warpEnabled;
                                    const updated = { ...clip, warpEnabled: nextWarp };
                                    setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? updated : x)));
                                    const jb = JuceBridge.getInstance();
                                    if (jb.isNative()) void jb.setAudioClipWarp(clip.id, updated.playbackRate, updated.pitchSemitones, nextWarp);
                                  }}
                                  className={`px-1 rounded text-[8px] font-bold ${
                                    clip.warpEnabled ? 'bg-emerald-500 text-black' : 'bg-sky-900/80 text-sky-300 hover:bg-sky-700'
                                  }`}
                                  title="Toggle Pitch-Independent OLA Time-Stretch Warp"
                                >
                                  W
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const steps = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];
                                    const nextRate = steps[(steps.findIndex((r) => Math.abs(r - clip.playbackRate) < 0.05) + 1) % steps.length];
                                    const updated = { ...clip, playbackRate: nextRate, warpEnabled: true };
                                    setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? updated : x)));
                                    const jb = JuceBridge.getInstance();
                                    if (jb.isNative()) void jb.setAudioClipWarp(clip.id, nextRate, updated.pitchSemitones, true);
                                  }}
                                  className="px-1 rounded bg-sky-900/80 hover:bg-sky-700 text-[8px] text-emerald-200"
                                  title="Click to cycle Time-Stretch Rate (0.5x – 2.0x)"
                                >
                                  {clip.playbackRate}x
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const nextPitch = clip.pitchSemitones >= 12 ? -12 : clip.pitchSemitones + 2;
                                    const updated = { ...clip, pitchSemitones: nextPitch, warpEnabled: true };
                                    setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? updated : x)));
                                    const jb = JuceBridge.getInstance();
                                    if (jb.isNative()) void jb.setAudioClipWarp(clip.id, updated.playbackRate, nextPitch, true);
                                  }}
                                  className="px-1 rounded bg-sky-900/80 hover:bg-sky-700 text-[8px] text-purple-200"
                                  title="Click to shift Pitch (-12 to +12 semitones)"
                                >
                                  {clip.pitchSemitones >= 0 ? `+${clip.pitchSemitones}` : clip.pitchSemitones}st
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const nextGain = clip.gain >= 1.5 ? 0.5 : Number((clip.gain + 0.25).toFixed(2));
                                    const updated = { ...clip, gain: nextGain };
                                    setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? updated : x)));
                                    commitAudioClipEdit(updated);
                                  }}
                                  className="px-1 rounded bg-sky-900/80 hover:bg-sky-700 text-[8px] text-cyan-200"
                                  title="Click to cycle clip gain (50%–150%)"
                                >
                                  {Math.round(clip.gain * 100)}%
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    // AUDIO-PRO-003: 1-click Normalize to 0 dB peak
                                    const maxPk = clip.peaks.length > 0 ? Math.max(...clip.peaks) : 0.7;
                                    const normGain = Math.max(0.1, Math.min(2.0, Number((1.0 / Math.max(0.05, maxPk)).toFixed(2))));
                                    const updated = { ...clip, gain: normGain };
                                    setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? updated : x)));
                                    commitAudioClipEdit(updated);
                                  }}
                                  className="px-1 rounded bg-sky-900/80 hover:bg-emerald-700 text-[8px] text-emerald-200"
                                  title="Normalize clip peak to 0 dB"
                                >
                                  N
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    // AUDIO-PRO-004: Reverse Audio Clip
                                    const nextRev = !clip.reversed;
                                    const updated = { ...clip, reversed: nextRev };
                                    setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? updated : x)));
                                    const jb = JuceBridge.getInstance();
                                    if (jb.isNative()) void jb.setAudioClipReversed(clip.id, nextRev);
                                  }}
                                  className={`px-1 rounded text-[8px] font-bold ${
                                    clip.reversed ? 'bg-fuchsia-500 text-black' : 'bg-sky-900/80 text-fuchsia-200 hover:bg-fuchsia-700'
                                  }`}
                                  title="Reverse audio clip playback"
                                >
                                  REV
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    // AUDIO-PRO-004: Duplicate Audio Clip
                                    const nextStartBeat = clip.startBeat + clip.durationBeats;
                                    const jb = JuceBridge.getInstance();
                                    if (jb.isNative()) {
                                      const spb = (60 / bpm) * (clip.sampleRate || 44100);
                                      void jb.duplicateAudioClip(clip.id, Math.round(nextStartBeat * spb)).then(() => refreshNativeAudioClips());
                                    } else {
                                      setAudioClips((prev) => [
                                        ...prev,
                                        { ...clip, id: `${clip.id}_dup_${Date.now()}`, startBeat: nextStartBeat },
                                      ]);
                                    }
                                  }}
                                  className="px-1 rounded bg-sky-900/80 hover:bg-sky-700 text-[8px] text-sky-200"
                                  title="Duplicate audio clip right after its end"
                                >
                                  ⧉
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const liveBeat = currentTime > 0 ? currentTime : playheadStore.getBeats();
                                    const splitBeat = liveBeat > clip.startBeat + 0.25 && liveBeat < clip.startBeat + clip.durationBeats - 0.25
                                      ? liveBeat
                                      : clip.startBeat + clip.durationBeats * 0.5;
                                    const jb = JuceBridge.getInstance();
                                    if (jb.isNative()) {
                                      const spb = (60 / bpm) * (clip.sampleRate || 44100);
                                      void jb.splitAudioClip(clip.id, Math.round(splitBeat * spb)).then(() => refreshNativeAudioClips());
                                    } else {
                                      const leftDur = splitBeat - clip.startBeat;
                                      const rightDur = clip.durationBeats - leftDur;
                                      setAudioClips((prev) => [
                                        ...prev.map((x) => (x.id === clip.id ? { ...x, durationBeats: leftDur } : x)),
                                        {
                                          ...clip,
                                          id: `${clip.id}_r_${Date.now()}`,
                                          startBeat: splitBeat,
                                          sourceOffsetBeats: clip.sourceOffsetBeats + leftDur,
                                          durationBeats: rightDur,
                                        },
                                      ]);
                                    }
                                  }}
                                  className="text-amber-300 hover:text-white"
                                  title="Split audio clip at playhead (or midpoint)"
                                >
                                  ✂
                                </button>
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setAudioClips((prev) => prev.filter((x) => x.id !== clip.id));
                                    const jb = JuceBridge.getInstance();
                                    if (jb.isNative()) void jb.removeAudioClip(clip.id);
                                  }}
                                  className="text-red-300 hover:text-white"
                                  title="Remove audio clip"
                                >
                                  ×
                                </button>
                              </div>
                            </div>

                            {/* Waveform Body + Gain Handle Line + Knife Split + Slip-Edit (Alt+Drag) + Warp Markers + Fade Shading + Trim/Fade Handles */}
                            <div
                              onMouseDown={(e) => {
                                setSelectedAudioClipId(clip.id);
                                if (selectedTool === 'split') {
                                  e.stopPropagation();
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const clickBeats = clip.startBeat + pixelToTimeRaw(e.clientX - rect.left);
                                  const splitBeat = snapTimeToGrid(clickBeats);
                                  if (splitBeat > clip.startBeat + 0.05 && splitBeat < clip.startBeat + clip.durationBeats - 0.05) {
                                    const jb = JuceBridge.getInstance();
                                    if (jb.isNative()) {
                                      const spb = (60 / bpm) * (clip.sampleRate || 44100);
                                      void jb.splitAudioClip(clip.id, Math.round(splitBeat * spb)).then(() => refreshNativeAudioClips());
                                    } else {
                                      const leftDur = splitBeat - clip.startBeat;
                                      const rightDur = clip.durationBeats - leftDur;
                                      setAudioClips((prev) => [
                                        ...prev.map((x) => (x.id === clip.id ? { ...x, durationBeats: leftDur } : x)),
                                        {
                                          ...clip,
                                          id: `${clip.id}_r_${Date.now()}`,
                                          startBeat: splitBeat,
                                          sourceOffsetBeats: clip.sourceOffsetBeats + leftDur,
                                          durationBeats: rightDur,
                                        },
                                      ]);
                                    }
                                  }
                                  return;
                                }
                                if (e.altKey) {
                                  startAudioClipDrag(e, 'slip');
                                } else {
                                  startAudioClipDrag(e, 'move');
                                }
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setSelectedAudioClipId(clip.id);
                                if (e.shiftKey) {
                                  // Shift+Double-Click waveform to pin a Warp Marker (avoids conflict with opening editor)
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const norm = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / Math.max(1, rect.width)));
                                  setAudioClips((prev) =>
                                    prev.map((x) =>
                                      x.id === clip.id
                                        ? { ...x, warpEnabled: true, warpMarkers: [...(x.warpMarkers || []), Number(norm.toFixed(4))].sort((a, b) => a - b) }
                                        : x
                                    )
                                  );
                                } else {
                                  window.dispatchEvent(new CustomEvent('neuromod:openAudioEditor', { detail: { clipId: clip.id } }));
                                }
                              }}
                              className={`relative flex-1 min-h-0 flex items-center overflow-hidden ${selectedTool === 'split' ? 'cursor-crosshair' : ''}`}
                              title="Drag: Move | Ctrl/Cmd+Drag: Duplicate | Alt+Drag: Slip-Edit | Knife Tool: Split | Double-Click: Open Editor"
                            >
                              <CanvasWaveform
                                peaks={clip.peaks}
                                peaksRight={at.isMono ? undefined : clip.peaksRight}
                                accentColor={trackAccent}
                                gain={clip.gain}
                                reversed={clip.reversed}
                                fadeInRatio={clip.durationBeats > 0 ? Math.min(0.45, (clip.fadeInBeats || 0) / clip.durationBeats) : 0}
                                fadeOutRatio={clip.durationBeats > 0 ? Math.min(0.45, (clip.fadeOutBeats || 0) / clip.durationBeats) : 0}
                                fadeCurve={clip.fadeCurve || 'linear'}
                                sourceOffsetRatio={
                                  clip.durationBeats > 0
                                    ? Math.min(0.95, (clip.sourceOffsetBeats || 0) / Math.max(0.25, clip.durationBeats + (clip.sourceOffsetBeats || 0)))
                                    : 0
                                }
                                transients={
                                  selectedAudioClipId === clip.id || clip.warpEnabled
                                    ? detectClipTransients(clip.peaks, transientSensitivity)
                                    : undefined
                                }
                                showTransients={selectedAudioClipId === clip.id || clip.warpEnabled}
                                widthPx={widthPx}
                                heightPx={Math.max(26, rowHeight - 29)}
                              />
                              {/* AUDIO-PRO-006: User-Pinned Warp Markers */}
                              {(clip.warpMarkers || []).map((wm, wIdx) => (
                                <div
                                  key={`wm_${wIdx}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    // Click marker to remove it
                                    setAudioClips((prev) =>
                                      prev.map((x) =>
                                        x.id === clip.id
                                          ? { ...x, warpMarkers: (x.warpMarkers || []).filter((_, i) => i !== wIdx) }
                                          : x
                                      )
                                    );
                                  }}
                                  className="absolute top-0 bottom-0 w-0.5 bg-yellow-300 cursor-pointer z-20"
                                  style={{ left: `${wm * 100}%` }}
                                  title="Pinned Warp Marker (click to remove)"
                                >
                                  <div className="w-2 h-2 -ml-[3px] bg-yellow-300 rotate-45 border border-black" />
                                </div>
                              ))}
                              {/* AUDIO-PRO-003: Horizontal Clip Gain Handle Line (drag vertically, double-click = 0 dB) */}
                              <div
                                onMouseDown={(e) => startAudioClipDrag(e, 'gain')}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  const reset = { ...clip, gain: 1.0 };
                                  setAudioClips((prev) => prev.map((x) => (x.id === clip.id ? reset : x)));
                                  commitAudioClipEdit(reset);
                                }}
                                className="absolute left-1.5 right-1.5 h-2 -translate-y-1/2 cursor-ns-resize group/gain z-20 flex items-center"
                                style={{ top: `${Math.max(8, Math.min(92, (1 - clip.gain / 2) * 100))}%` }}
                                title={`Clip Gain: ${clip.gain <= 0.01 ? '-∞' : (20 * Math.log10(clip.gain)).toFixed(1)} dB (drag up/down, double-click to reset)`}
                              >
                                <div className="w-full h-[1.5px] bg-amber-300/60 group-hover/gain:bg-amber-300 shadow-[0_0_4px_rgba(251,191,36,0.8)]" />
                                <span className="hidden group-hover/gain:inline-block absolute right-1 -top-3.5 px-1 py-0.2 rounded bg-black/85 text-[8px] font-mono text-amber-300 border border-amber-400/50 pointer-events-none">
                                  {clip.gain <= 0.01 ? '-∞' : `${(20 * Math.log10(clip.gain)) >= 0 ? '+' : ''}${(20 * Math.log10(clip.gain)).toFixed(1)}dB`}
                                </span>
                              </div>
                              {/* Left 6px Edge Trim Handle (MAGDA LeftRightResizeCursor) */}
                              <div
                                onMouseDown={(e) => startAudioClipDrag(e, 'trim-left')}
                                className="absolute top-0 bottom-0 left-0 w-[6px] cursor-ew-resize hover:bg-white/30 z-30"
                                title="Drag to trim clip start"
                              />
                              {/* Right 6px Edge Trim Handle (MAGDA LeftRightResizeCursor) */}
                              <div
                                onMouseDown={(e) => startAudioClipDrag(e, 'trim-right')}
                                className="absolute top-0 bottom-0 right-0 w-[6px] cursor-ew-resize hover:bg-white/30 z-30"
                                title="Drag to trim clip end (Alt+Drag to Time-Stretch)"
                              />
                              {/* MAGDA Fade-In Handle (tracks fadeInPx, clear of 6px trim edge) */}
                              <div
                                onMouseDown={(e) => startAudioClipDrag(e, 'fade-in')}
                                className="absolute top-0 w-2.5 h-2.5 bg-amber-400/90 hover:bg-amber-200 border border-black/70 cursor-ew-resize rounded-br z-30 shadow"
                                style={{ left: `${Math.max(6, Math.round(fadeInPx) - 4)}px` }}
                                title={`Fade-In: ${(clip.fadeInBeats || 0).toFixed(2)} beats (drag to adjust)`}
                              />
                              {/* MAGDA Fade-Out Handle (tracks fadeOutPx, clear of 6px trim edge) */}
                              <div
                                onMouseDown={(e) => startAudioClipDrag(e, 'fade-out')}
                                className="absolute top-0 w-2.5 h-2.5 bg-amber-400/90 hover:bg-amber-200 border border-black/70 cursor-ew-resize rounded-bl z-30 shadow"
                                style={{ right: `${Math.max(6, Math.round(fadeOutPx) - 4)}px` }}
                                title={`Fade-Out: ${(clip.fadeOutBeats || 0).toFixed(2)} beats (drag to adjust)`}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </td>
                </tr>
                {/* ARRANGE-PRO-005: Expandable Audio Track Automation Sub-Row */}
                {activeAutoParam && (
                  <tr
                    key={`audio-auto-${at.index}`}
                    className="border-b border-cyan-500/30 bg-[#070d18]"
                    style={{ height: 56 }}
                  >
                    <td
                      className="border-r border-cyan-500/30 px-2.5 py-1 align-middle bg-[#091220]"
                      style={{ width: trackListWidth, minWidth: trackListWidth, maxWidth: trackListWidth }}
                    >
                      <div className="flex flex-col gap-1 text-[9px] font-mono">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-cyan-300 font-bold">📈 Auto</span>
                          <select
                            value={activeAutoParam}
                            onChange={(e) =>
                              setExpandedAudioAuto((prev) => ({
                                ...prev,
                                [at.index]: e.target.value as 'volume' | 'pan' | 'mute',
                              }))
                            }
                            className="flex-1 bg-slate-950 text-cyan-200 border border-cyan-800/60 rounded px-1 py-0.5 text-[9px] outline-none"
                          >
                            <option value="volume">Volume</option>
                            <option value="pan">Pan</option>
                            <option value="mute">Mute</option>
                          </select>
                        </div>
                        <div className="flex items-center justify-between text-[8px] text-slate-400">
                          <span>{autoPoints.length} pts</span>
                          <button
                            type="button"
                            onClick={() =>
                              setAudioTrackAutoPoints((prev) => ({ ...prev, [autoKey]: [] }))
                            }
                            className="px-1.5 py-0.2 rounded bg-rose-950/60 hover:bg-rose-700 text-rose-200"
                            title="Clear automation curve"
                          >
                            Clear
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="relative p-0 overflow-hidden">
                      <div
                        className="relative h-full cursor-crosshair"
                        style={{ width: timeToPixel(effectiveDuration), transform: `translateX(-${scrollX}px)` }}
                        title="Click to add breakpoint • Drag point to move • Right-click point to delete"
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const clickX = e.clientX - rect.left;
                          const clickY = e.clientY - rect.top;
                          const beat = Math.max(0, snapTimeToGrid(pixelToTimeRaw(clickX)));
                          const val = Math.max(0, Math.min(1, Number((1 - clickY / Math.max(1, rect.height)).toFixed(3))));
                          const pt = { id: `apt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, beat, value: val };
                          setAudioTrackAutoPoints((prev) => ({
                            ...prev,
                            [autoKey]: [...(prev[autoKey] || []), pt].sort((a, b) => a.beat - b.beat),
                          }));
                        }}
                      >
                        {/* Center reference line */}
                        <div className="absolute left-0 right-0 top-1/2 h-px bg-cyan-500/20 pointer-events-none" />
                        {/* SVG Curve */}
                        {autoPoints.length > 0 && (
                          <svg
                            className="absolute inset-0 w-full h-full pointer-events-none"
                            preserveAspectRatio="none"
                          >
                            <polyline
                              fill="none"
                              stroke={activeAutoParam === 'volume' ? '#38bdf8' : activeAutoParam === 'pan' ? '#a855f7' : '#f43f5e'}
                              strokeWidth="2"
                              points={autoPoints
                                .map((p) => `${timeToPixel(p.beat)},${(1 - p.value) * 56}`)
                                .join(' ')}
                            />
                          </svg>
                        )}
                        {/* Draggable Breakpoints */}
                        {autoPoints.map((pt) => (
                          <div
                            key={pt.id}
                            onClick={(e) => e.stopPropagation()}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setAudioTrackAutoPoints((prev) => ({
                                ...prev,
                                [autoKey]: (prev[autoKey] || []).filter((x) => x.id !== pt.id),
                              }));
                            }}
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              const parentRect = e.currentTarget.parentElement?.getBoundingClientRect();
                              if (!parentRect) return;
                              const onMove = (ev: MouseEvent) => {
                                const nx = ev.clientX - parentRect.left;
                                const ny = ev.clientY - parentRect.top;
                                const nBeat = Math.max(0, snapTimeToGrid(pixelToTimeRaw(nx)));
                                const nVal = Math.max(0, Math.min(1, Number((1 - ny / Math.max(1, parentRect.height)).toFixed(3))));
                                setAudioTrackAutoPoints((prev) => ({
                                  ...prev,
                                  [autoKey]: (prev[autoKey] || [])
                                    .map((x) => (x.id === pt.id ? { ...x, beat: nBeat, value: nVal } : x))
                                    .sort((a, b) => a.beat - b.beat),
                                }));
                              };
                              const onUp = () => {
                                window.removeEventListener('mousemove', onMove);
                                window.removeEventListener('mouseup', onUp);
                              };
                              window.addEventListener('mousemove', onMove);
                              window.addEventListener('mouseup', onUp);
                            }}
                            className="absolute w-2.5 h-2.5 -ml-[5px] -mt-[5px] rounded-full bg-cyan-300 border border-black shadow cursor-grab active:cursor-grabbing z-20"
                            style={{ left: timeToPixel(pt.beat), top: `${(1 - pt.value) * 100}%` }}
                            title={`Beat ${pt.beat.toFixed(2)} • ${Math.round(pt.value * 100)}% (Right-click to delete)`}
                          />
                        ))}
                      </div>
                    </td>
                  </tr>
                )}
                {/* AUDIO-PRO-007: Audio Comping / Take Lanes Sub-Row */}
                {expandedAudioTakes[at.index] && (
                  <tr
                    key={`audio-takes-${at.index}`}
                    className="border-b border-emerald-500/30 bg-[#07120e]"
                  >
                    <td
                      className="border-r border-emerald-500/30 px-2.5 py-1.5 align-top bg-[#091813]"
                      style={{ width: trackListWidth, minWidth: trackListWidth, maxWidth: trackListWidth }}
                    >
                      <div className="flex flex-col gap-1 font-mono text-[9px]">
                        <div className="flex items-center justify-between">
                          <span className="text-emerald-300 font-bold">🎙️ Take Lanes</span>
                          <button
                            type="button"
                            onClick={() => {
                              const latestClip = laneClips[laneClips.length - 1];
                              if (!latestClip) {
                                toastService.info('Import or record an audio clip first to create alternate takes');
                                return;
                              }
                              const takeNum = laneClips.length + 1;
                              const jb = JuceBridge.getInstance();
                              if (jb.isNative()) {
                                const spb = (60 / bpm) * (latestClip.sampleRate || 44100);
                                void jb
                                  .duplicateAudioClip(latestClip.id, Math.round(latestClip.startBeat * spb))
                                  .then(() => refreshNativeAudioClips());
                              } else {
                                setAudioClips((prev) => [
                                  ...prev.map((c) => (c.trackIndex === at.index ? { ...c, muted: true } : c)),
                                  {
                                    ...latestClip,
                                    id: `${latestClip.id}_take${takeNum}_${Date.now()}`,
                                    name: `${latestClip.name.replace(/ \[Take \d+\]$/, '')} [Take ${takeNum}]`,
                                    muted: false,
                                  },
                                ]);
                              }
                              toastService.success(`🎙️ Created Take ${takeNum} on ${at.name}`);
                            }}
                            className="px-1.5 py-0.5 rounded bg-emerald-600/30 hover:bg-emerald-500/50 border border-emerald-400/50 text-emerald-200 text-[8px] font-bold"
                            title="Create a new alternate Take lane for swipe-comping"
                          >
                            + Take
                          </button>
                        </div>
                          <span className="text-[8px] text-emerald-200/60">
                            Drag across any take bar to swipe-comp regions, or click label to promote whole take.
                          </span>
                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                setLoopAutoTakeEnabled((prev) => ({ ...prev, [at.index]: !prev[at.index] }))
                              }
                              className={`px-1.5 py-0.5 rounded border text-[8px] font-bold transition ${
                                loopAutoTakeEnabled[at.index]
                                  ? 'bg-rose-600/40 border-rose-400 text-rose-100'
                                  : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-slate-200'
                              }`}
                              title="PRO-DAW-007: Automatically spawn a new Take on each loop pass while Record-Armed"
                            >
                              🔁 Loop Auto-Take {loopAutoTakeEnabled[at.index] ? 'ON' : 'OFF'}
                            </button>
                            {(compSegmentsByTrack[at.index]?.length ?? 0) > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const segs = compSegmentsByTrack[at.index] || [];
                                  const flat = buildFlattenedCompClips(laneClips, segs, 0.05);
                                  if (flat.length === 0) return;
                                  const compClips: InspectableAudioClip[] = flat.map((fc, idx) => {
                                    const src = laneClips.find((c) => c.id === fc.sourceTakeId) || laneClips[0];
                                    const built: InspectableAudioClip = {
                                      ...src,
                                      id: `comp_${at.index}_${idx}_${Date.now()}`,
                                      name: fc.name,
                                      startBeat: fc.startBeat,
                                      sourceOffsetBeats: fc.sourceOffsetBeats,
                                      durationBeats: fc.durationBeats,
                                      fadeInBeats: fc.fadeInBeats,
                                      fadeOutBeats: fc.fadeOutBeats,
                                      muted: false,
                                    };
                                    commitAudioClipEdit(built, false);
                                    return built;
                                  });
                                  setAudioClips((prev) => [
                                    ...prev.map((c) => (c.trackIndex === at.index ? { ...c, muted: true } : c)),
                                    ...compClips,
                                  ]);
                                  setCompSegmentsByTrack((prev) => ({ ...prev, [at.index]: [] }));
                                  toastService.success(`✨ Flattened ${compClips.length} auto-crossfaded comp segments on ${at.name}`);
                                }}
                                className="px-1.5 py-0.5 rounded bg-cyan-600/30 hover:bg-cyan-500/50 border border-cyan-400/60 text-cyan-100 text-[8px] font-bold"
                                title="Flatten swipe-comped regions into auto-crossfaded clips on this track"
                              >
                                ✨ Flatten Comp ({compSegmentsByTrack[at.index]?.length})
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="p-1.5 align-top">
                        {laneClips.length === 0 ? (
                          <div className="text-[9px] font-mono text-slate-500 px-2 py-1">
                            No takes yet — import or record audio onto {at.name}.
                          </div>
                        ) : (
                          <div className="flex flex-col gap-1">
                            {laneClips.map((takeClip, takeIdx) => {
                              const isActiveTake = !takeClip.muted;
                              const trackSegs = compSegmentsByTrack[at.index] || [];
                              const takeSegs = trackSegs.filter((s) => s.takeId === takeClip.id);
                              const spanBeats = Math.max(16, takeClip.startBeat + takeClip.durationBeats);
                              const activeDrag =
                                swipeCompDrag &&
                                swipeCompDrag.trackIndex === at.index &&
                                swipeCompDrag.takeId === takeClip.id
                                  ? swipeCompDrag
                                  : null;
                              const dragStart = activeDrag ? Math.min(activeDrag.anchorBeat, activeDrag.currentBeat) : 0;
                              const dragEnd = activeDrag ? Math.max(activeDrag.anchorBeat, activeDrag.currentBeat) : 0;

                              return (
                                <div
                                  key={`take_row_${takeClip.id}`}
                                  className={`flex flex-col gap-1 px-2 py-1 rounded border font-mono text-[9px] transition ${
                                    isActiveTake || takeSegs.length > 0
                                      ? 'bg-emerald-950/60 border-emerald-400/80 text-emerald-100 shadow-sm'
                                      : 'bg-slate-900/70 border-slate-700/60 text-slate-400 hover:border-emerald-500/40'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setAudioClips((prev) =>
                                          prev.map((c) => {
                                            if (c.trackIndex !== at.index) return c;
                                            const nextMuted = c.id !== takeClip.id;
                                            const updated = { ...c, muted: nextMuted };
                                            commitAudioClipEdit(updated, false);
                                            return updated;
                                          })
                                        );
                                        setCompSegmentsByTrack((prev) => ({
                                          ...prev,
                                          [at.index]: applySwipeCompRange([], takeClip.id, takeClip.startBeat, takeClip.startBeat + takeClip.durationBeats),
                                        }));
                                        toastService.info(`🎙️ Active Comp: Take ${takeIdx + 1} (${takeClip.name})`);
                                      }}
                                      className="truncate text-left hover:text-emerald-300"
                                    >
                                      {isActiveTake ? '● ' : '○ '}Take {takeIdx + 1}: {takeClip.name}
                                    </button>
                                    <span
                                      className={`px-1.5 py-0.2 rounded text-[8px] font-bold ${
                                        takeSegs.length > 0
                                          ? 'bg-cyan-400 text-black'
                                          : isActiveTake
                                            ? 'bg-emerald-400 text-black'
                                            : 'bg-slate-800 text-slate-400'
                                      }`}
                                    >
                                      {takeSegs.length > 0 ? `SWIPED (${takeSegs.length})` : isActiveTake ? 'ACTIVE' : 'SELECT'}
                                    </span>
                                  </div>
                                  {/* PRO-DAW-007: Interactive Drag-to-Swipe Comping Bar */}
                                  <div
                                    className="relative h-4 w-full rounded bg-slate-950/90 border border-slate-800 cursor-crosshair select-none overflow-hidden"
                                    title="Drag horizontally to swipe-comp a beat range from this Take"
                                    onMouseDown={(e) => {
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                                      const beat = Math.round(rel * spanBeats * 2) / 2;
                                      setSwipeCompDrag({
                                        trackIndex: at.index,
                                        takeId: takeClip.id,
                                        anchorBeat: beat,
                                        currentBeat: beat,
                                      });
                                    }}
                                    onMouseMove={(e) => {
                                      if (!activeDrag) return;
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                                      const beat = Math.round(rel * spanBeats * 2) / 2;
                                      setSwipeCompDrag((prev) => (prev ? { ...prev, currentBeat: beat } : null));
                                    }}
                                    onMouseUp={() => {
                                      if (!activeDrag) return;
                                      if (dragEnd - dragStart >= 0.25) {
                                        setCompSegmentsByTrack((prev) => ({
                                          ...prev,
                                          [at.index]: applySwipeCompRange(prev[at.index] || [], takeClip.id, dragStart, dragEnd),
                                        }));
                                        toastService.success(
                                          `✂️ Swiped Beats ${dragStart.toFixed(1)}–${dragEnd.toFixed(1)} from Take ${takeIdx + 1}`
                                        );
                                      }
                                      setSwipeCompDrag(null);
                                    }}
                                    onMouseLeave={() => {
                                      if (activeDrag && dragEnd - dragStart >= 0.25) {
                                        setCompSegmentsByTrack((prev) => ({
                                          ...prev,
                                          [at.index]: applySwipeCompRange(prev[at.index] || [], takeClip.id, dragStart, dragEnd),
                                        }));
                                      }
                                      if (activeDrag) setSwipeCompDrag(null);
                                    }}
                                  >
                                    {takeSegs.map((seg) => (
                                      <div
                                        key={seg.id}
                                        className="absolute top-0 bottom-0 bg-emerald-400/45 border-x border-emerald-300 pointer-events-none"
                                        style={{
                                          left: `${(seg.startBeat / spanBeats) * 100}%`,
                                          width: `${((seg.endBeat - seg.startBeat) / spanBeats) * 100}%`,
                                        }}
                                      />
                                    ))}
                                    {activeDrag && dragEnd > dragStart && (
                                      <div
                                        className="absolute top-0 bottom-0 bg-cyan-400/50 border-x border-cyan-200 pointer-events-none"
                                        style={{
                                          left: `${(dragStart / spanBeats) * 100}%`,
                                          width: `${((dragEnd - dragStart) / spanBeats) * 100}%`,
                                        }}
                                      />
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}

            {/* Bitwig Drop-Between-Tracks / Bottom Timeline Insertion Target Row */}
            <tr
              className="border-b border-dashed border-white/10 hover:border-cyan-400/50 bg-[#090a10]/60 transition-colors"
              style={{ height: 32 }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
              }}
              onDrop={(e) => {
                const files = Array.from(e.dataTransfer.files);
                if (files.length > 0 && /\.(wav|mp3|flac|ogg|aiff|aif|m4a)$/i.test(files[0].name)) {
                  e.preventDefault();
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const dropPx = e.clientX - rect.left - trackListWidth + scrollX;
                  const dropBeat = Math.max(0, Math.floor(pixelToTime(dropPx) * 4) / 4);
                  const targetAudioIdx = audioTrackDefs[0]?.index ?? 0;
                  void importDroppedAudioFile(files[0], targetAudioIdx, dropBeat);
                } else {
                  void handleTrackFileDrop(e, activeTrackIndex);
                }
              }}
            >
              <td
                className="border-r border-white/10 px-2 align-middle text-[10px] font-mono text-gray-500 select-none"
                style={{ width: trackListWidth, minWidth: trackListWidth, maxWidth: trackListWidth }}
              >
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => audioTrackStore.addTrack(false)}
                    className="px-1.5 py-0.5 rounded bg-sky-950/80 hover:bg-sky-800 border border-sky-500/40 text-sky-200 text-[9px] font-bold"
                    title="Add a new Stereo Audio Track"
                  >
                    + Stereo Audio
                  </button>
                  <button
                    type="button"
                    onClick={() => audioTrackStore.addTrack(true)}
                    className="px-1.5 py-0.5 rounded bg-amber-950/80 hover:bg-amber-800 border border-amber-500/40 text-amber-200 text-[9px] font-bold"
                    title="Add a new Mono Audio Track"
                  >
                    + Mono Audio
                  </button>
                </div>
              </td>
              <td className="relative p-0 overflow-hidden">
                <div
                  className="h-full flex items-center px-3 text-[10px] font-mono text-gray-500/80 pointer-events-none"
                  style={{ width: timeToPixel(duration), transform: `translateX(-${scrollX}px)` }}
                >
                  Drop from Browser Panel onto any track, group lane, or here to insert on timeline
                </div>
              </td>
            </tr>
          </tbody>
          </table>
          
          {/* Selection Rectangle Overlay */}
          {dragState.type === 'select' && (
            <div
              className="absolute border-2 border-dnb-accent bg-dnb-accent/20 pointer-events-none z-40 rounded"
              style={{
                left: Math.min(dragState.startX, dragState.currentX) + trackListWidth,
                top: Math.min(dragState.startY, dragState.currentY),
                width: Math.abs(dragState.currentX - dragState.startX),
                height: Math.abs(dragState.currentY - dragState.startY)
              }}
            />
          )}
        </div>

        {/* ========================================================================= */}
        {/* Phase 3.1: Collapsible Piano Roll Drawer, Ghost Notes & Velocity Stalks   */}
        {/* ========================================================================= */}
        {showPianoRoll && (
          <div className="flex-shrink-0 border-t-2 border-cyan-500/40 smokey-panel flex flex-col z-30 shadow-[0_-18px_40px_rgba(0,0,0,0.92)] transition-all h-[360px]">
            {/* Piano Roll Header / Inspector */}
            <div className="h-10 px-4 bg-[#11131e]/95 border-b border-white/10 flex items-center justify-between select-none">
              <div className="flex items-center space-x-3">
                <span className="text-cyan-400 font-mono font-bold text-xs tracking-wider flex items-center space-x-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse shadow-sm shadow-cyan-400" />
                  <span>PIANO ROLL INSPECTOR:</span>
                </span>
                <span className="text-white font-mono font-bold text-xs px-2 py-0.5 rounded bg-cyan-950/70 border border-cyan-500/50">
                  {tracks[activeTrackIndex]?.name || `Track ${activeTrackIndex + 1}`}
                </span>
                <span className="text-gray-400 text-[11px] font-mono">
                  ({(tracks[activeTrackIndex]?.notes || []).length} notes)
                </span>

                {/* Octave Shift Control */}
                <div className="flex items-center space-x-1 ml-4 smokey-well px-2 py-0.5 rounded border border-white/10 text-xs font-mono">
                  <span className="text-gray-400 text-[10px]">Octave:</span>
                  <button
                    onClick={() => setPianoRollOctave(prev => Math.max(0, prev - 1))}
                    className="px-1.5 py-0.5 hover:bg-cyan-900/50 text-cyan-300 rounded font-bold"
                    title="Lower Octave Window"
                  >
                    -
                  </button>
                  <span className="text-cyan-200 font-bold px-1">C{pianoRollOctave} - B{pianoRollOctave + 1}</span>
                  <button
                    onClick={() => setPianoRollOctave(prev => Math.min(7, prev + 1))}
                    className="px-1.5 py-0.5 hover:bg-cyan-900/50 text-cyan-300 rounded font-bold"
                    title="Raise Octave Window"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Drawer Toolbar Right */}
              <div className="flex items-center space-x-3 text-xs font-mono">
                {showGhostNotes && (
                  <span className="text-purple-400/80 text-[11px] flex items-center space-x-1 bg-purple-950/40 px-2 py-0.5 rounded border border-purple-800/40">
                    <span>👻 Ghost Notes: Active</span>
                  </span>
                )}
                {showVelocityLane && (
                  <span className="text-emerald-400/80 text-[11px] flex items-center space-x-1 bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-800/40">
                    <span>📊 Velocity Stalks: Active</span>
                  </span>
                )}
                <button
                  onClick={() => setShowPianoRoll(false)}
                  className="px-2 py-1 text-gray-400 hover:text-white hover:bg-red-950/50 rounded transition-colors"
                  title="Close Piano Roll Drawer"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Piano Roll Main Area: Split between Keys (Left) and Grid (Right) */}
            <div className="flex-1 flex overflow-hidden relative">
              {/* Vertical Piano Key Labels (Left 80px) */}
              <div className="w-20 bg-[#10121c] border-r border-white/10 flex flex-col justify-between py-1 select-none flex-shrink-0">
                {Array.from({ length: 24 }, (_, i) => {
                  const midiPitch = (pianoRollOctave + 2) * 12 - 1 - i;
                  const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
                  const name = noteNames[midiPitch % 12];
                  const oct = Math.floor(midiPitch / 12) - 1;
                  const isBlack = name.includes('#');

                  return (
                    <div
                      key={`pkey-${midiPitch}`}
                      className={`h-[9px] flex items-center justify-end pr-2 text-[9px] font-mono leading-none border-b border-black/40 ${
                        isBlack 
                          ? 'bg-neutral-900 text-neutral-400' 
                          : 'bg-neutral-200 text-neutral-900 font-bold'
                      } ${name === 'C' ? 'border-b-2 border-cyan-500/80' : ''}`}
                    >
                      {name === 'C' ? `C${oct}` : isBlack ? '' : name}
                    </div>
                  );
                })}
              </div>

              {/* Pitch Canvas & Notes Area (Right Horizontal Scroll Area) */}
              <div 
                className="flex-1 overflow-x-auto overflow-y-hidden relative custom-scrollbar smokey-lane"
                onScroll={(e) => {
                  // Keep arrange view and piano roll horizontally synchronized
                  if (arrangeRef.current) {
                    arrangeRef.current.scrollLeft = e.currentTarget.scrollLeft;
                  }
                  scheduleScrollUpdate(e.currentTarget.scrollLeft);
                }}
              >
                <div 
                  className="relative h-full"
                  style={{
                    width: timeToPixel(duration),
                    backgroundImage: [
                      `repeating-linear-gradient(to right, rgba(6,182,212,0.3) 0px, rgba(6,182,212,0.3) 1px, transparent 1px, transparent ${Math.max(8, gridWidth * zoom)}px)`,
                      ...(zoom >= 0.3 ? [`repeating-linear-gradient(to right, rgba(255,255,255,0.04) 0px, rgba(255,255,255,0.04) 1px, transparent 1px, transparent ${Math.max(4, zoom < 0.6 ? (gridWidth * zoom) / 4 : (gridWidth * zoom) / 16)}px)`] : []),
                    ].join(', '),
                  }}
                >
                  {/* Background Semi-Tone Striping */}
                  <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                    {Array.from({ length: 24 }, (_, i) => {
                      const midiPitch = (pianoRollOctave + 2) * 12 - 1 - i;
                      const isBlack = ['C#', 'D#', 'F#', 'G#', 'A#'].includes(
                        ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][midiPitch % 12]
                      );
                      return (
                        <div
                          key={`strip-${midiPitch}`}
                          className={`h-[9px] w-full border-b border-white/[0.03] ${
                            isBlack ? 'bg-black/30' : 'bg-white/[0.015]'
                          }`}
                        />
                      );
                    })}
                  </div>

                  {/* Ghost Notes from OTHER tracks (Translucent collision helpers) */}
                  {showGhostNotes && tracks.map((otherTrack, oIdx) => {
                    if (oIdx === activeTrackIndex || otherTrack.muted) return null;
                    const minPitch = pianoRollOctave * 12;
                    const maxPitch = (pianoRollOctave + 2) * 12 - 1;

                    return otherTrack.notes
                      .filter(gn => gn.note >= minPitch && gn.note <= maxPitch)
                      .map(gn => {
                        const topPercent = ((maxPitch - gn.note) / 24) * 100;
                        const left = timeToPixel(gn.start);
                        const width = Math.max(14, timeToPixel(gn.duration));

                        return (
                          <div
                            key={`ghost-${otherTrack.id}-${gn.id}`}
                            className="absolute h-[8px] rounded-sm pointer-events-none border border-white/20 opacity-30 z-10 select-none shadow-sm"
                            style={{
                              top: `${topPercent}%`,
                              left,
                              width,
                              backgroundColor: otherTrack.color || '#9333ea'
                            }}
                            title={`Ghost (${otherTrack.name}): Note ${gn.note}`}
                          />
                        );
                      });
                  })}

                  {/* ACTIVE TRACK Notes (Interactive & Editable) */}
                  {(() => {
                    const activeTrack = tracks[activeTrackIndex];
                    if (!activeTrack) return null;
                    const minPitch = pianoRollOctave * 12;
                    const maxPitch = (pianoRollOctave + 2) * 12 - 1;

                    return activeTrack.notes
                      .filter(n => n.note >= minPitch && n.note <= maxPitch)
                      .map(n => {
                        const topPercent = ((maxPitch - n.note) / 24) * 100;
                        const left = timeToPixel(n.start);
                        const width = Math.max(16, timeToPixel(n.duration));
                        const isSelected = selectedNotes.has(n.id);

                        // Calculate harmonic tension at note time
                        const activeC = harmonicContainers.find(hc => {
                          const s = hc.startBar * 4;
                          const e = (hc.startBar + hc.lengthBars) * 4;
                          return n.start >= s && n.start < e;
                        }) || harmonicContainers[0];

                        let tension: 'root' | 'chord' | 'scale' | 'dissonant' = 'chord';
                        if (activeC) {
                          const rootPitchClass = activeC.rootKey % 12;
                          const notePitchClass = n.note % 12;
                          const chordTones = SymbolicHarmonicEngine.getChordPitches(activeC, 3).map(p => p % 12);
                          const scaleIntervals = (SymbolicHarmonicEngine as any)['SCALE_INTERVALS']?.[activeC.scaleMode] || [0, 2, 3, 5, 7, 9, 10];
                          const inScale = scaleIntervals.includes((notePitchClass - rootPitchClass + 120) % 12);

                          if (notePitchClass === rootPitchClass) {
                            tension = 'root';
                          } else if (chordTones.includes(notePitchClass)) {
                            tension = 'chord';
                          } else if (inScale) {
                            tension = 'scale';
                          } else {
                            tension = 'dissonant';
                          }
                        }

                        return (
                          <div
                            key={`pr-note-${n.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              selectNoteLocal(n.id, e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'single');
                            }}
                            className={`absolute h-[9px] rounded-sm border cursor-pointer select-none z-20 transition-transform ${
                              isSelected
                                ? 'bg-yellow-400 text-black font-bold border-white shadow-lg shadow-yellow-500/50 scale-[1.02]'
                                : tension === 'root'
                                ? 'bg-gradient-to-r from-emerald-500 to-teal-400 text-black font-bold border-emerald-300 shadow-sm'
                                : tension === 'chord'
                                ? 'bg-gradient-to-r from-cyan-600 to-blue-500 text-white font-bold border-cyan-300 shadow-sm'
                                : tension === 'scale'
                                ? 'bg-gradient-to-r from-purple-500 to-indigo-500 text-white border-purple-300/60 shadow-sm'
                                : 'bg-[#120d14] text-red-500 font-bold border-2 border-red-600 shadow-lg shadow-red-950/90'
                            }`}
                            style={{
                              top: `${topPercent}%`,
                              left,
                              width
                            }}
                            title={`Note ${n.note} | Vel: ${Math.round(n.velocity * 127)} | Time: ${n.start.toFixed(2)}b | [${tension.toUpperCase()}]`}
                          >
                            <span className="text-[7px] font-mono font-black pl-1 truncate block leading-none">
                              {n.note}
                            </span>
                          </div>
                        );
                      });
                  })()}

                  {/* Piano Roll Playhead Line (isolated GPU layer) */}
                  <PlayheadCursor
                    pixelsPerBeat={(gridWidth * zoom) / 4}
                    currentTimeOverride={currentTime}
                    className="absolute top-0 bottom-0 w-0.5 bg-emerald-400 shadow-glow pointer-events-none z-30"
                  />
                </div>
              </div>
            </div>

            {/* Velocity Stalk Lane (Bottom 70px) */}
            {showVelocityLane && (
              <div className="h-16 border-t border-white/10 bg-[#0d0e17] flex select-none flex-shrink-0">
                {/* Velocity Label Box */}
                <div className="w-20 bg-[#11131e] border-r border-white/10 flex flex-col justify-center items-center text-[10px] font-mono text-emerald-400 flex-shrink-0">
                  <span className="font-bold">VELOCITY</span>
                  <span className="text-gray-500 text-[8px]">0 - 127</span>
                </div>

                {/* Velocity Stalks Canvas Scroll Container */}
                <div 
                  className="flex-1 overflow-x-hidden relative smokey-well"
                  style={{ width: timeToPixel(duration) }}
                >
                  <div 
                    className="relative h-full"
                    style={{ 
                      width: timeToPixel(duration),
                      transform: `translateX(-${scrollX}px)`
                    }}
                  >
                    {/* Horizontal 50% guideline */}
                    <div className="absolute left-0 right-0 top-1/2 border-b border-white/[0.04] pointer-events-none" />

                    {/* Stalks for active track notes */}
                    {(tracks[activeTrackIndex]?.notes || []).map(note => {
                      const left = timeToPixel(note.start);
                      const normalizedVel = Math.max(0.05, Math.min(1, note.velocity > 1 ? note.velocity / 127 : note.velocity));
                      const stalkHeight = normalizedVel * 50; // max 50px
                      const isSelected = selectedNotes.has(note.id);

                      return (
                        <div
                          key={`stalk-${note.id}`}
                          className="absolute bottom-1 w-2 flex flex-col items-center group cursor-ns-resize"
                          style={{ left: left + 2 }}
                          title={`Velocity: ${Math.round(normalizedVel * 127)} (Drag/Click to adjust)`}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            const startY = e.clientY;
                            const initialVel = normalizedVel;

                            const onMove = (moveEvt: MouseEvent) => {
                              const deltaY = startY - moveEvt.clientY;
                              const newVel = Math.max(0.05, Math.min(1, initialVel + deltaY / 50));
                              const noteMap = new Map<string, Partial<MidiNote>>();
                              noteMap.set(note.id, { velocity: Math.max(1, Math.min(127, Math.round(newVel * 127))) });
                              updateNotes(noteMap);
                            };

                            const onUp = () => {
                              window.removeEventListener('mousemove', onMove);
                              window.removeEventListener('mouseup', onUp);
                            };

                            window.addEventListener('mousemove', onMove);
                            window.addEventListener('mouseup', onUp);
                          }}
                        >
                          {/* Stalk Handle Bulb */}
                          <div
                            className={`w-2 h-2 rounded-full transition-transform ${
                              isSelected 
                                ? 'bg-cyan-300 shadow-sm shadow-cyan-300 scale-125' 
                                : 'bg-emerald-400 group-hover:bg-white'
                            }`}
                          />
                          {/* Stalk Stem Line */}
                          <div
                            className={`w-0.5 ${
                              isSelected ? 'bg-cyan-400' : 'bg-emerald-500/80 group-hover:bg-emerald-300'
                            }`}
                            style={{ height: stalkHeight }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Phase 4.9: NeuroMod Arranger Browser Panel (Docked Right Drawer) */}
        <ArrangerBrowserPanel
          isOpen={showBrowserPanel}
          onClose={() => setShowBrowserPanel(false)}
          onInsertClipAtPlayhead={(item) => insertBrowserItemAtBeat(item, activeTrackIndex, currentTime > 0 ? currentTime : playheadStore.getBeats())}
        />

        {/* Phase 4.10: NeuroMod Figure Palette (Docked Right Drawer) */}
        <NeuroModFigurePalette
          isOpen={showFigureVault}
          onClose={() => setShowFigureVault(false)}
        />

        {/* OPT-002 / AUDIO-PRO-008: Modular Docked Audio Clip Inspector Drawer */}
        {(() => {
          const inspectedAudio = audioClips.find((c) => c.id === selectedAudioClipId);
          if (!inspectedAudio) return null;
          const patchInspected = (patch: Partial<InspectableAudioClip>, syncWarp = false) => {
            const next = { ...inspectedAudio, ...patch };
            setAudioClips((prev) => prev.map((x) => (x.id === inspectedAudio.id ? next : x)));
            commitAudioClipEdit(next, false);
            if (syncWarp) {
              const jb = JuceBridge.getInstance();
              if (jb.isNative()) void jb.setAudioClipWarp(next.id, next.playbackRate, next.pitchSemitones, next.warpEnabled);
            }
          };
          return (
            <AudioClipInspectorDrawer
              clip={inspectedAudio}
              autoCrossfadeEnabled={autoCrossfadeEnabled}
              onToggleAutoCrossfade={() => setAutoCrossfadeEnabled((v) => !v)}
              transientSensitivity={transientSensitivity}
              onChangeTransientSensitivity={setTransientSensitivity}
              detectedTransientCount={detectClipTransients(inspectedAudio.peaks, transientSensitivity).length}
              onPatchClip={patchInspected}
              onToggleReverse={() => {
                const nextRev = !inspectedAudio.reversed;
                patchInspected({ reversed: nextRev });
                const jb = JuceBridge.getInstance();
                if (jb.isNative()) void jb.setAudioClipReversed(inspectedAudio.id, nextRev);
              }}
              onToggleFollowHarmony={() => {
                const nextFollow = !inspectedAudio.followHarmony;
                const clipBar = Math.floor(inspectedAudio.startBeat / 4);
                const container =
                  harmonicContainers.find((c) => clipBar >= c.startBar && clipBar < c.startBar + c.lengthBars) ||
                  harmonicContainers[0];
                const targetRoot = container?.rootKey ?? 2;
                const srcRoot = inspectedAudio.sourceRootKey ?? 0;
                let deltaSt = ((targetRoot - srcRoot) % 12 + 12) % 12;
                if (deltaSt > 6) deltaSt -= 12;
                const nextPitch = nextFollow ? deltaSt : 0;
                patchInspected({ followHarmony: nextFollow, pitchSemitones: nextPitch, warpEnabled: nextFollow || inspectedAudio.warpEnabled }, true);
                toastService.success(
                  nextFollow
                    ? `🎼 Audio Clip following Master Harmony (${nextPitch >= 0 ? `+${nextPitch}` : nextPitch} st OLA)`
                    : 'Audio Clip detached from Master Harmony (0 st)'
                );
              }}
              onSliceToMidi={() => {
                const onsets = detectClipTransients(inspectedAudio.peaks, transientSensitivity);
                const breaksIdx = Math.max(0, tracks.findIndex((t) => t.channel === 12));
                const breaksTrack = tracks[breaksIdx] || tracks[0];
                if (!breaksTrack) return;
                const slicedNotes: MidiNote[] = onsets.map((norm, i) => {
                  const nextNorm = i + 1 < onsets.length ? onsets[i + 1] : 1.0;
                  const beatStart = Number((inspectedAudio.startBeat + norm * inspectedAudio.durationBeats).toFixed(4));
                  const beatDur = Math.max(0.125, Number(((nextNorm - norm) * inspectedAudio.durationBeats).toFixed(4)));
                  const pkIdx = Math.min(inspectedAudio.peaks.length - 1, Math.floor(norm * inspectedAudio.peaks.length));
                  const pkVal = inspectedAudio.peaks[pkIdx] ?? 0.8;
                  return {
                    id: `slice_${Date.now()}_${i}`,
                    note: 36 + (i % 16),
                    velocity: Math.max(60, Math.min(127, Math.round(pkVal * 127))),
                    start: beatStart,
                    duration: beatDur,
                    track: breaksIdx,
                    channel: breaksTrack.channel || 12,
                  };
                });
                const newMidiClip: ArrangerClip = {
                  id: `clip_slice_${Date.now()}`,
                  name: `${inspectedAudio.name} [Slices]`,
                  trackId: breaksTrack.id,
                  channel: breaksTrack.channel || 12,
                  color: '#10b981',
                  start: inspectedAudio.startBeat,
                  duration: inspectedAudio.durationBeats,
                  contentOffset: 0,
                  loopEnabled: false,
                  loopStart: 0,
                  loopLength: inspectedAudio.durationBeats,
                  transpose: 0,
                  velocityScale: 1.0,
                  muted: false,
                  notes: slicedNotes,
                };
                const nextClips = [...activeClipsRef.current, newMidiClip];
                setActiveClips(nextClips);
                syncClipsToTrackNotes(nextClips, new Set([breaksTrack.id]), new Set([breaksTrack.channel || 12]));
                toastService.success(`🔪 Sliced ${slicedNotes.length} transients to ${breaksTrack.name} (Ch12)`);
              }}
              onQuantizeWarpMarkers={() => {
                const snapped = (inspectedAudio.warpMarkers || []).map((wm) => {
                  const beatPos = wm * inspectedAudio.durationBeats;
                  const qBeat = Math.round(beatPos * 4) / 4;
                  return Math.max(0.01, Math.min(0.99, Number((qBeat / Math.max(0.25, inspectedAudio.durationBeats)).toFixed(4))));
                });
                patchInspected({ warpMarkers: snapped, warpEnabled: true }, true);
                toastService.info('Quantized Warp Markers to 1/16 grid');
              }}
              onClose={() => setSelectedAudioClipId(null)}
            />
          );
        })()}

        {/* Phase 4.9 & 4.10: Bitwig Clip Inspector Panel (Docked Right Drawer with Precise Operations) */}
        {showClipInspector && (
          <div className="absolute right-0 top-12 bottom-0 z-50 flex shadow-2xl">
            <ClipInspectorPanel
              clip={activeClips.find(c => c.id === selectedClipId) || null}
              bpm={bpm}
              currentTime={currentTime}
              onUpdateClip={(clipId, updates) => {
                const nextClips = activeClipsRef.current.map(c => c.id === clipId ? { ...c, ...updates } : c);
                setActiveClips(nextClips);
                const updatedClip = nextClips.find(c => c.id === clipId);
                if (
                  updatedClip &&
                  (updates.notes !== undefined ||
                    updates.transpose !== undefined ||
                    updates.velocityScale !== undefined ||
                    updates.loopEnabled !== undefined ||
                    updates.loopStart !== undefined ||
                    updates.loopLength !== undefined ||
                    updates.muted !== undefined ||
                    updates.start !== undefined ||
                    updates.duration !== undefined ||
                    updates.contentOffset !== undefined ||
                    updates.fadeIn !== undefined ||
                    updates.fadeOut !== undefined ||
                    updates.fadeCurve !== undefined ||
                    updates.shuffle !== undefined ||
                    updates.seed !== undefined)
                ) {
                  syncClipsToTrackNotes(nextClips, new Set([updatedClip.trackId]), new Set([updatedClip.channel]));
                }
              }}
              onOpenMidiEditor={(trackIdx, clipId) => {
                if (!onOpenMidiEditor) return;
                const targetClip = activeClips.find(c => c.id === clipId || c.id === selectedClipId);
                const resolvedIdx = targetClip
                  ? tracks.findIndex(t => t.id === targetClip.trackId || t.channel === targetClip.channel)
                  : -1;
                onOpenMidiEditor(resolvedIdx >= 0 ? resolvedIdx : trackIdx, clipId);
              }}
              onExtractHarmony={(clipId) => {
                const targetClip = activeClips.find(c => c.id === clipId);
                if (!targetClip || !targetClip.notes || targetClip.notes.length === 0) return;
                const recognition = neuroModHarmonyEngine.recognizeFigureFromMidi(targetClip.notes, `${targetClip.name} Figure`);
                const chordDurationBars = Math.max(2, Math.ceil(targetClip.duration / 4));
                const newHarmonicContainer: HarmonicContainer = {
                  id: `hc_rec_${Date.now()}`,
                  name: `${['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][recognition.detectedKey]} ${recognition.detectedMode}`,
                  startBar: Math.floor(targetClip.start / 4),
                  lengthBars: chordDurationBars,
                  rootKey: recognition.detectedKey,
                  chordQuality: 'm9',
                  scaleMode: recognition.detectedMode,
                  color: '#8b5cf6'
                };
                setHarmonicContainers(prev => {
                  const filtered = prev.filter(c => !(c.startBar >= newHarmonicContainer.startBar && c.startBar < newHarmonicContainer.startBar + newHarmonicContainer.lengthBars));
                  return [...filtered, newHarmonicContainer].sort((a, b) => a.startBar - b.startBar);
                });
                console.log(`[NeuroMod Harmony] Extracted Harmonic Container from Clip "${targetClip.name}"`);
              }}
              onSplitClip={(clipId, splitBeat) => handleSplitAtTime(clipId, splitBeat)}
              onCropStart={(clipId, startBeat) => handleCropStart(clipId, startBeat)}
              onCropEnd={(clipId, endBeat) => handleCropEnd(clipId, endBeat)}
              onFadeInToTime={(clipId, beat) => handleFadeInToTime(clipId, beat)}
              onFadeOutFromTime={(clipId, beat) => handleFadeOutFromTime(clipId, beat)}
              onConsolidate={(clipId) => handleConsolidateClips(clipId)}
              onQuickSlice={(clipId) => handleQuickSliceClipOnGrid(clipId)}
              onScaleClip={(clipId, factor) => handleScaleClip(clipId, factor)}
              onDoubleContent={(clipId) => handleRunClipMenuAction('double-content', clipId)}
              onMakeLegato={(clipId) => handleRunClipMenuAction('make-legato', clipId)}
              onReverseClip={(clipId) => handleRunClipMenuAction('reverse', clipId)}
              onBounceClip={(clipId) => handleRunClipMenuAction('bounce-pre-fx', clipId)}
              onSaveToLibrary={(clipId) => handleRunClipMenuAction('save-to-library-dialog', clipId)}
              onSelectTake={(clipId, takeIndex) => {
                const nextClips = activeClipsRef.current.map(c =>
                  c.id === clipId ? selectClipTake(c, takeIndex) : c
                );
                setActiveClips(nextClips);
                const tClip = nextClips.find(c => c.id === clipId);
                if (tClip) {
                  syncClipsToTrackNotes(nextClips, new Set([tClip.trackId]), new Set([tClip.channel]));
                }
              }}
              onDuplicate={(clipId) => handleDuplicateClip(clipId)}
              onDeleteClip={(clipId) => handleDeleteClips([clipId])}
              onClose={() => setShowClipInspector(false)}
            />
          </div>
        )}

        {/* Right-Click Bitwig Clip Context Menu */}
        {clipContextMenu && (() => {
          const menuClip = activeClips.find(c => c.id === clipContextMenu.clipId);
          if (!menuClip) return null;
          const menuBeat = timeSelection ? timeSelection.start : currentTime;
          const runAndClose = (fn: () => void) => {
            fn();
            setClipContextMenu(null);
          };
          return (
            <div
              className="fixed z-[200] w-64 max-h-[75vh] overflow-y-auto custom-scrollbar smokey-panel border border-cyan-500/40 rounded-xl shadow-[0_24px_55px_rgba(0,0,0,0.96)] p-1.5 text-[11px] font-mono space-y-0.5"
              style={{ left: Math.min(window.innerWidth - 270, clipContextMenu.x), top: Math.min(window.innerHeight - 460, clipContextMenu.y) }}
              onClick={e => e.stopPropagation()}
            >
              <div className="px-2 py-1 text-[10px] font-bold text-cyan-300 border-b border-white/10 truncate mb-1">
                📦 {menuClip.name}
              </div>
              <button onClick={() => runAndClose(() => handleConsolidateClips(menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-purple-900/60 text-purple-200 flex items-center justify-between">
                <span>🔗 Consolidate</span><span className="text-[9px] text-gray-400">Ctrl+J</span>
              </button>
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('double-content', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-emerald-900/50 text-emerald-200">
                <span>2x Double Content</span>
              </button>
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('make-legato', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-cyan-900/50 text-cyan-200">
                <span>━ Make Legato</span>
              </button>
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('reverse', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-purple-900/50 text-purple-200">
                <span>⇄ Reverse Content</span>
              </button>
              <div className="border-t border-white/10 my-1" />
              <button onClick={() => runAndClose(() => handleSplitAtTime(menuClip.id, menuBeat))} className="w-full text-left px-2 py-1 rounded hover:bg-cyan-900/50 text-cyan-200 flex items-center justify-between">
                <span>🔪 Split at Cursor</span><span className="text-[9px] text-gray-400">Ctrl+E</span>
              </button>
              <button onClick={() => runAndClose(() => handleCropStart(menuClip.id, menuBeat))} className="w-full text-left px-2 py-1 rounded hover:bg-emerald-900/50 text-emerald-200 flex items-center justify-between">
                <span>◀ Set Object Start</span><span className="text-[9px] text-gray-400">Shift+8</span>
              </button>
              <button onClick={() => runAndClose(() => handleCropEnd(menuClip.id, timeSelection && timeSelection.end > timeSelection.start ? timeSelection.end : menuBeat))} className="w-full text-left px-2 py-1 rounded hover:bg-emerald-900/50 text-emerald-200 flex items-center justify-between">
                <span>Set Object End ▶</span><span className="text-[9px] text-gray-400">Shift+9</span>
              </button>
              <button onClick={() => runAndClose(() => handleFadeInToTime(menuClip.id, menuBeat))} className="w-full text-left px-2 py-1 rounded hover:bg-purple-900/50 text-purple-200 flex items-center justify-between">
                <span>◢ Fade In to Here</span><span className="text-[9px] text-gray-400">Shift+7</span>
              </button>
              <button onClick={() => runAndClose(() => handleFadeOutFromTime(menuClip.id, timeSelection && timeSelection.end > timeSelection.start ? timeSelection.end : menuBeat))} className="w-full text-left px-2 py-1 rounded hover:bg-purple-900/50 text-purple-200 flex items-center justify-between">
                <span>◣ Fade Out from Here</span><span className="text-[9px] text-gray-400">Shift+0</span>
              </button>
              <div className="border-t border-white/10 my-1" />
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('scale-dialog', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-blue-900/50 text-blue-200">
                <span>↔ Scale... (Dialog)</span>
              </button>
              <div className="grid grid-cols-2 gap-1 px-1 py-0.5">
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('scale-each-50', menuClip.id))} className="px-1.5 py-1 rounded bg-white/5 hover:bg-blue-900/50 text-[10px] text-blue-200">
                  Scale Each 50%
                </button>
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('scale-each-200', menuClip.id))} className="px-1.5 py-1 rounded bg-white/5 hover:bg-blue-900/50 text-[10px] text-blue-200">
                  Scale Each 200%
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1 px-1 py-0.5">
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('quantize-dialog', menuClip.id))} className="px-1.5 py-1 rounded bg-white/5 hover:bg-emerald-900/50 text-[10px] text-emerald-200">
                  Quantize...
                </button>
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('quantize-immediate', menuClip.id))} className="px-1.5 py-1 rounded bg-white/5 hover:bg-emerald-900/50 text-[10px] text-emerald-200">
                  Quantize Now
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1 px-1 py-0.5 text-[9px]">
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('transpose-semi-up', menuClip.id))} className="py-1 rounded bg-white/5 hover:bg-purple-900/50 text-purple-200">+1st</button>
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('transpose-semi-down', menuClip.id))} className="py-1 rounded bg-white/5 hover:bg-purple-900/50 text-purple-200">-1st</button>
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('transpose-oct-up', menuClip.id))} className="py-1 rounded bg-white/5 hover:bg-purple-900/50 text-purple-200">+12st</button>
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('transpose-oct-down', menuClip.id))} className="py-1 rounded bg-white/5 hover:bg-purple-900/50 text-purple-200">-12st</button>
              </div>
              <div className="border-t border-white/10 my-1" />
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('slice-in-place-dialog', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-amber-900/50 text-amber-200">
                <span>🔪 Slice In Place...</span>
              </button>
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('slice-to-drum-machine', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-amber-900/50 text-amber-200">
                <span>🥁 Slice to Drum Machine...</span>
              </button>
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('slice-to-multisample', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-amber-900/50 text-amber-200">
                <span>🎹 Slice to Multisample...</span>
              </button>
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('fold-to-takes-dialog', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-purple-900/50 text-purple-200">
                <span>🎞️ Fold to Takes...</span>
              </button>
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('tempo-dialog', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-cyan-900/50 text-cyan-200">
                <span>⏱️ Tempo / Detect BPM...</span>
              </button>
              <div className="grid grid-cols-3 gap-1 px-1 py-0.5 text-[9px]">
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('normalize', menuClip.id))} className="py-1 rounded bg-white/5 hover:bg-white/15 text-gray-200">Normalize</button>
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('auto-fade', menuClip.id))} className="py-1 rounded bg-white/5 hover:bg-white/15 text-gray-200">Auto-Fade</button>
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('reset-fades', menuClip.id))} className="py-1 rounded bg-white/5 hover:bg-white/15 text-gray-200">ResetFade</button>
              </div>
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('auto-crossfade', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-white/10 text-gray-200">
                <span>✕ Auto-Crossfade Selected</span>
              </button>
              <div className="grid grid-cols-2 gap-1 px-1 py-0.5 text-[9px]">
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('bounce-pre-fx', menuClip.id))} className="py-1 rounded bg-amber-950/60 hover:bg-amber-900/70 text-amber-200">Bounce Pre-FX</button>
                <button onClick={() => runAndClose(() => handleRunClipMenuAction('bounce-post-fx', menuClip.id))} className="py-1 rounded bg-amber-950/60 hover:bg-amber-900/70 text-amber-200">Bounce</button>
              </div>
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('loop-selected-region', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-purple-900/50 text-purple-200">
                <span>🔁 Loop Selected Region</span>
              </button>
              <button onClick={() => runAndClose(() => handleRunClipMenuAction('save-to-library-dialog', menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-emerald-900/50 text-emerald-300">
                <span>💾 Save Clip to Library...</span>
              </button>
              <button
                onClick={() => runAndClose(() => {
                  const nextClips = activeClipsRef.current.map(c => c.id === menuClip.id ? { ...c, loopEnabled: !c.loopEnabled } : c);
                  setActiveClips(nextClips);
                  syncClipsToTrackNotes(nextClips, new Set([menuClip.trackId]), new Set([menuClip.channel]));
                })}
                className="w-full text-left px-2 py-1 rounded hover:bg-cyan-900/50 text-cyan-300"
              >
                <span>🔁 {menuClip.loopEnabled ? 'Disable Looping' : 'Enable Looping'}</span>
              </button>
              <button onClick={() => runAndClose(() => handleDuplicateClip(menuClip.id))} className="w-full text-left px-2 py-1 rounded hover:bg-white/10 text-gray-200 flex items-center justify-between">
                <span>📄 Duplicate Clip</span><span className="text-[9px] text-gray-400">Ctrl+D</span>
              </button>
              <button
                onClick={() => runAndClose(() => {
                  setSelectedClipId(menuClip.id);
                  setShowClipInspector(true);
                  if (onOpenMidiEditor) {
                    const tIdx = tracks.findIndex(t => t.id === menuClip.trackId || t.channel === menuClip.channel);
                    onOpenMidiEditor(tIdx >= 0 ? tIdx : activeTrackIndex, menuClip.id);
                  }
                })}
                className="w-full text-left px-2 py-1 rounded hover:bg-emerald-900/50 text-emerald-300"
              >
                <span>🎹 Edit in MIDI Editor</span>
              </button>
              <div className="border-t border-white/10 my-1" />
              <button onClick={() => runAndClose(() => handleDeleteClips([menuClip.id]))} className="w-full text-left px-2 py-1 rounded hover:bg-red-900/70 text-red-300 flex items-center justify-between">
                <span>🗑️ Delete Clip</span><span className="text-[9px] text-red-400">Del</span>
              </button>
            </div>
          );
        })()}

        {/* Parameterized Bitwig Clip Functions Modal (Scale..., Quantize..., Slice In Place..., Fold to Takes..., Tempo..., Save to Library...) */}
        <ClipFunctionsModal
          mode={activeClipModalMode}
          clip={activeClips.find(c => c.id === (modalClipTargetId || selectedClipId)) || null}
          bpm={bpm}
          selectedCount={selectedClipIds.size > 0 ? selectedClipIds.size : (selectedClipId ? 1 : 0)}
          onClose={() => {
            setActiveClipModalMode(null);
            setModalClipTargetId(null);
          }}
          onApplyScale={(factor, keepPosition) => {
            const targetSet = new Set([
              ...Array.from(selectedClipIds),
              ...(modalClipTargetId ? [modalClipTargetId] : selectedClipId ? [selectedClipId] : [])
            ]);
            const nextClips = scaleSelectedClips(activeClipsRef.current, targetSet, factor, keepPosition);
            const tIds = new Set<string>();
            const chs = new Set<number>();
            nextClips.forEach(c => {
              if (targetSet.has(c.id)) {
                tIds.add(c.trackId);
                chs.add(c.channel);
              }
            });
            setActiveClips(nextClips);
            syncClipsToTrackNotes(nextClips, tIds, chs);
            setDragStatusHint(`Scaled ${(factor * 100).toFixed(0)}% (${keepPosition ? 'Keep Position' : 'Relative Positions'})`);
          }}
          onApplyQuantize={(cfg) => {
            setLastQuantizeConfig(cfg);
            const targetSet = new Set([
              ...Array.from(selectedClipIds),
              ...(modalClipTargetId ? [modalClipTargetId] : selectedClipId ? [selectedClipId] : [])
            ]);
            const tIds = new Set<string>();
            const chs = new Set<number>();
            const nextClips = activeClipsRef.current.map(c => {
              if (!targetSet.has(c.id)) return c;
              tIds.add(c.trackId);
              chs.add(c.channel);
              return quantizeClipNotes(c, cfg);
            });
            setActiveClips(nextClips);
            syncClipsToTrackNotes(nextClips, tIds, chs);
            setDragStatusHint(`Quantized (${Math.round(cfg.amount * 100)}% to ${cfg.gridStep}b grid)`);
          }}
          onApplySliceInPlace={(sliceMode, gridStep) => {
            const targetSet = new Set([
              ...Array.from(selectedClipIds),
              ...(modalClipTargetId ? [modalClipTargetId] : selectedClipId ? [selectedClipId] : [])
            ]);
            const tIds = new Set<string>();
            const chs = new Set<number>();
            const createdIds: string[] = [];
            const nextClips = activeClipsRef.current.flatMap(c => {
              if (!targetSet.has(c.id)) return [c];
              tIds.add(c.trackId);
              chs.add(c.channel);
              const sliced = sliceClipInPlace(c, sliceMode, gridStep);
              sliced.forEach(s => createdIds.push(s.id));
              return sliced;
            });
            setActiveClips(nextClips);
            if (createdIds.length > 0) {
              setSelectedClipId(createdIds[0]);
              setSelectedClipIds(new Set(createdIds));
            }
            syncClipsToTrackNotes(nextClips, tIds, chs);
            setDragStatusHint(`Sliced In Place (${sliceMode}): ${createdIds.length} clips`);
          }}
          onApplyFoldToTakes={(numTakes) => {
            const targetId = modalClipTargetId || selectedClipId;
            if (!targetId) return;
            const tIds = new Set<string>();
            const chs = new Set<number>();
            const nextClips = activeClipsRef.current.map(c => {
              if (c.id !== targetId) return c;
              tIds.add(c.trackId);
              chs.add(c.channel);
              return foldClipToTakes(c, numTakes);
            });
            setActiveClips(nextClips);
            syncClipsToTrackNotes(nextClips, tIds, chs);
            setShowClipInspector(true);
            setDragStatusHint(`Folded Clip into ${numTakes} Take Lanes (switch Takes in Inspector)`);
          }}
          onApplyEventTempo={(eventBpm, preserveLength) => {
            const targetSet = new Set([
              ...Array.from(selectedClipIds),
              ...(modalClipTargetId ? [modalClipTargetId] : selectedClipId ? [selectedClipId] : [])
            ]);
            const tIds = new Set<string>();
            const chs = new Set<number>();
            const nextClips = activeClipsRef.current.map(c => {
              if (!targetSet.has(c.id)) return c;
              tIds.add(c.trackId);
              chs.add(c.channel);
              return setClipEventTempo(c, eventBpm, bpm, preserveLength);
            });
            setActiveClips(nextClips);
            syncClipsToTrackNotes(nextClips, tIds, chs);
            setDragStatusHint(`Set Event Tempo to ${eventBpm} BPM`);
          }}
          onSetProjectTempo={(targetBpm) => {
            if (onTempoChange) onTempoChange(targetBpm);
            midiEngine.setTempo(targetBpm);
            setDragStatusHint(`Project Tempo changed to ${targetBpm} BPM`);
          }}
          onApplyTempoCurveToArranger={(targetBpm) => {
            const targetClip = activeClipsRef.current.find(c => c.id === (modalClipTargetId || selectedClipId));
            if (onTempoChange) onTempoChange(targetBpm);
            midiEngine.setTempo(targetBpm);
            if (tracks[0] && targetClip) {
              const otherAuto = (tracks[0].automation || []).filter(l => l.parameter !== 'tempo');
              const tempoLane = {
                parameter: 'tempo',
                points: [
                  { time: targetClip.start, value: targetBpm },
                  { time: targetClip.start + targetClip.duration, value: targetBpm }
                ]
              };
              onTrackUpdate(0, { automation: [...otherAuto, tempoLane] });
            }
            setDragStatusHint(`Wrote ${targetBpm} BPM Tempo Automation Curve`);
          }}
          onSaveToLibrary={({ name, subgenre, tags, description }) => {
            const targetClip = activeClipsRef.current.find(c => c.id === (modalClipTargetId || selectedClipId));
            if (!targetClip) return;
            const compiled = compileClipsToTimelineNotes([targetClip]);
            libraryVault.saveCustomMidiAsset({
              id: `asset_clip_${Date.now()}`,
              name,
              type: 'midi-groove',
              subgenre: subgenre as SubgenreTag,
              tags,
              author: 'User Arranger',
              rating: 5,
              favorite: true,
              createdAt: new Date().toISOString().slice(0, 7),
              description,
              bpm,
              midiPayload: {
                channel: targetClip.channel,
                bars: Math.max(1, Math.round(targetClip.duration / 4)),
                bpm,
                notes: compiled.map(cn => ({
                  note: cn.note,
                  start: Math.max(0, Math.round((cn.start - targetClip.start) * 1000) / 1000),
                  duration: cn.duration,
                  velocity: cn.velocity > 1 ? Math.round((cn.velocity / 127) * 100) / 100 : cn.velocity
                }))
              }
            });
            setShowBrowserPanel(true);
            setDragStatusHint(`Saved "${name}" to Browser Library`);
          }}
        />

        {/* Right-Click Group Header Context Menu */}
        {groupContextMenu && (
          <div
            className="fixed z-[200] w-64 smokey-panel border border-purple-500/40 rounded-xl shadow-[0_24px_55px_rgba(0,0,0,0.96)] p-1.5 text-[11px] font-mono space-y-1"
            style={{ left: Math.min(window.innerWidth - 265, groupContextMenu.x), top: Math.min(window.innerHeight - 140, groupContextMenu.y) }}
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={() => {
                setGroupDisplayModes(prev => ({ ...prev, [groupContextMenu.groupId]: 'meta' }));
                setGroupContextMenu(null);
              }}
              className={`w-full text-left px-2.5 py-1.5 rounded ${
                (groupDisplayModes[groupContextMenu.groupId] || 'meta') === 'meta'
                  ? 'bg-emerald-600/80 text-black font-bold'
                  : 'hover:bg-white/10 text-gray-200'
              }`}
            >
              Show Group Track Content (Meta Clips)
            </button>
            <button
              onClick={() => {
                setGroupDisplayModes(prev => ({ ...prev, [groupContextMenu.groupId]: 'master' }));
                setGroupContextMenu(null);
              }}
              className={`w-full text-left px-2.5 py-1.5 rounded ${
                groupDisplayModes[groupContextMenu.groupId] === 'master'
                  ? 'bg-purple-600 text-white font-bold'
                  : 'hover:bg-white/10 text-gray-200'
              }`}
            >
              Show Master Track Content
            </button>
          </div>
        )}

        {/* Phase 4.10: NeuroMod Harmony Inline Chord Editor Popover */}
        {editingChordId && (
          <ChordEditorPopover
            container={harmonicContainers.find(c => c.id === editingChordId) || null}
            onUpdate={handleUpdateHarmonicContainer}
            onClose={() => setEditingChordId(null)}
          />
        )}

        {/* Channel Generation Settings Modal */}
        {activeGenTrackIndex !== null && tracks[activeGenTrackIndex] && (
          <TrackGenerationModal
            track={tracks[activeGenTrackIndex]}
            trackIndex={activeGenTrackIndex}
            currentTime={currentTime}
            harmonicContainers={harmonicContainers}
            isOpen={true}
            onClose={() => setActiveGenTrackIndex(null)}
            onGenerate={(config, generatedNotes) => {
              const targetTrack = tracks[config.trackIndex];
              if (!targetTrack) return;

              const targetTrackId = targetTrack.id || config.trackIndex.toString();
              const clipLengthBeats = config.bars * 4;
              const prevClips = activeClipsRef.current;

              if (config.destination === 'new-clip') {
                const newClip: ArrangerClip = {
                  id: `clip_gen_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                  name: `${targetTrack.name} [Gen ${config.genre}]`,
                  trackId: targetTrackId,
                  channel: targetTrack.channel,
                  color: targetTrack.color || '#06b6d4',
                  start: currentTime,
                  duration: clipLengthBeats,
                  contentOffset: 0,
                  loopEnabled: false,
                  loopStart: 0,
                  loopLength: clipLengthBeats,
                  transpose: 0,
                  velocityScale: 1.0,
                  muted: false,
                  followHarmony: config.followHarmony,
                  notes: generatedNotes.map(n => ({
                    id: n.id,
                    note: n.note,
                    velocity: n.velocity,
                    start: Math.max(0, n.start - currentTime),
                    duration: n.duration
                  }))
                };

                const nextClips = [...prevClips, newClip];
                setActiveClips(nextClips);
                setSelectedClipId(newClip.id);
                setSelectedClipIds(new Set([newClip.id]));
                syncClipsToTrackNotes(nextClips, new Set([targetTrackId]), new Set([targetTrack.channel]));
              } else if (config.destination === 'replace-track') {
                const replacedClip: ArrangerClip = {
                  id: `clip_gen_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                  name: `${targetTrack.name} [Gen ${config.genre}]`,
                  trackId: targetTrackId,
                  channel: targetTrack.channel,
                  color: targetTrack.color || '#06b6d4',
                  start: 0,
                  duration: clipLengthBeats,
                  contentOffset: 0,
                  loopEnabled: false,
                  loopStart: 0,
                  loopLength: clipLengthBeats,
                  transpose: 0,
                  velocityScale: 1.0,
                  muted: false,
                  followHarmony: config.followHarmony,
                  notes: generatedNotes.map(n => ({
                    id: n.id,
                    note: n.note,
                    velocity: n.velocity,
                    start: n.start,
                    duration: n.duration
                  }))
                };

                const otherTrackClips = prevClips.filter(
                  c => c.trackId !== targetTrackId && c.channel !== targetTrack.channel
                );
                const nextClips = [...otherTrackClips, replacedClip];
                setActiveClips(nextClips);
                setSelectedClipId(replacedClip.id);
                setSelectedClipIds(new Set([replacedClip.id]));
                syncClipsToTrackNotes(nextClips, new Set([targetTrackId]), new Set([targetTrack.channel]));
              } else if (config.destination === 'append-track') {
                const existingTrackClips = prevClips.filter(
                  c => c.trackId === targetTrackId || c.channel === targetTrack.channel
                );
                const clipMaxEnd = existingTrackClips.length > 0
                  ? Math.max(...existingTrackClips.map(c => c.start + c.duration))
                  : 0;
                const notesMaxEnd = (targetTrack.notes || []).length > 0
                  ? Math.max(...targetTrack.notes.map(n => n.start + n.duration))
                  : 0;
                const appendStart = Math.max(clipMaxEnd, notesMaxEnd);

                const appendedClip: ArrangerClip = {
                  id: `clip_app_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                  name: `${targetTrack.name} [Gen ${config.genre}]`,
                  trackId: targetTrackId,
                  channel: targetTrack.channel,
                  color: targetTrack.color || '#06b6d4',
                  start: appendStart,
                  duration: clipLengthBeats,
                  contentOffset: 0,
                  loopEnabled: false,
                  loopStart: 0,
                  loopLength: clipLengthBeats,
                  transpose: 0,
                  velocityScale: 1.0,
                  muted: false,
                  followHarmony: config.followHarmony,
                  notes: generatedNotes.map(n => ({
                    id: `app_${n.id}`,
                    note: n.note,
                    velocity: n.velocity,
                    start: n.start,
                    duration: n.duration
                  }))
                };

                const nextClips = [...prevClips, appendedClip];
                setActiveClips(nextClips);
                setSelectedClipId(appendedClip.id);
                setSelectedClipIds(new Set([appendedClip.id]));
                syncClipsToTrackNotes(nextClips, new Set([targetTrackId]), new Set([targetTrack.channel]));
              }
            }}
          />
        )}

        <AddMidiAutomationModal
          isOpen={addMidiModalTrackIndex !== null}
          defaultChannel={addMidiModalTrackIndex !== null ? (tracks[addMidiModalTrackIndex]?.channel || 1) : 1}
          onClose={() => setAddMidiModalTrackIndex(null)}
          onAdd={({ parameter, label }) => {
            if (addMidiModalTrackIndex === null) return;
            const trk = tracks[addMidiModalTrackIndex];
            if (!trk) return;
            const existing = trk.automation || [];
            if (!existing.some(l => l.parameter === parameter)) {
              onTrackUpdate(addMidiModalTrackIndex, {
                automation: [
                  ...existing,
                  { parameter, label, points: [], enabled: true, visible: true, defaultValue: parameter.endsWith(':pitch_bend') ? 0.5 : 0 }
                ]
              });
            }
            automationFocusBus.setTrackActiveParameter(trk.id, parameter, label);
          }}
        />

      </div>

      {/* NeuroMod Live Drag Status Hint Bar */}
      <div className="h-6 px-3 bg-[#0a0b12] border-t border-white/10 flex items-center justify-between text-[10px] font-mono text-gray-400 flex-shrink-0">
        <span className={dragStatusHint ? 'text-cyan-300 font-bold' : 'text-gray-400'}>
          {dragStatusHint || 'NeuroMod Tips: Drag Header (Ctrl=Copy, Shift=Invert Snap) • [ / ] Brackets (Alt=Scale Content) • Ctrl+Drag Body=Slide • White ▲=Fade • Alt+🔪=Quick Slice'}
        </span>
        <span className="text-emerald-400 font-bold whitespace-nowrap">
          Snap: 1/{quantization} ({[snapToGrid && 'Grid', snapGridOffset && 'Offset', snapToEvents && 'Events'].filter(Boolean).join(' + ') || 'Off'})
        </span>
      </div>
      {/* STUDIO-PRO-004: Pro Bounce Suite Modal */}
      <BounceModal
        isOpen={bounceModalOpen}
        onClose={() => setBounceModalOpen(false)}
        defaultMode={bounceModalMode}
        tracks={tracks.map((t) => ({ id: t.id, name: t.name }))}
        defaultTrackIndex={0}
        regionStartBeat={loopState?.enabled ? loopState.start : 0}
        regionEndBeat={loopState?.enabled && loopState.end > loopState.start ? loopState.end : 16}
        onBounceComplete={() => {
          void refreshNativeAudioClips();
        }}
      />
    </div>
  );
}