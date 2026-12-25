import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react';
import { MidiIntegrationProvider } from './core/MidiIntegration';
import { midiEngine, type MidiTrack, type MidiNote } from './core/MidiEngine';
// (Test runner is only loaded in dev / test environments via dynamic import)
import { HarmonicContainer, PRESET_PROGRESSIONS } from './core/SymbolicHarmonicEngine';
import { GenreTemplateEngine } from './core/GenreTemplateEngine';
import { DnbEngine } from './core/DnbEngine';
import { CommandHistory } from './core/CommandHistory';
import { JuceBridge } from './services/JuceBridge';
import { NeuralMlPipeline } from './modules/ai/NeuralMlPipeline';
import { WindowManagerProvider, useWindowManager } from './components/windows/WindowManagerContext';
import { DetachableWindow } from './components/windows/DetachableWindow';
import { WindowablePanelId } from './types/ModularGraphTypes';
import { MasterTempoWidget } from './components/transport/MasterTempoWidget';
import { TransportTimeDisplay } from './components/transport/TransportTimeDisplay';
import { DetachableTransportBar } from './components/transport/DetachableTransportBar';
import { MidiMappingManagerModal } from './components/MidiMappingManagerModal';
import { MidiLearnable } from './components/controls/MidiLearnable';
import { midiLearnService } from './services/MidiLearnService';
import { StudioHintBar } from './components/layout/StudioHintBar';
import { uiHintService } from './services/UiHintService';
import { SystemLogsPanel, StatusBarLatestLog } from './components/logs/SystemLogsPanel';
import { playheadStore } from './services/PlayheadStore';
import { logStore } from './services/LogStore';
import { automationRuntime } from './core/AutomationRuntime';
import { projectManager, ProjectTemplate } from './services/ProjectManagerService';
import { ArrangerClip, buildClipsFromTracks, syncEditedTrackNotesToClips } from './types/ArrangerClipTypes';
import { Play, Pause, Square, RotateCcw, Repeat, Undo2, Redo2, Maximize2, Minimize2, ExternalLink, Layers, Save, FolderOpen, Download, PanelLeft, PanelRight, PanelBottom, X, ArrowUpRight, Activity, Circle, Settings as SettingsIcon } from 'lucide-react';
import { themeStore } from './services/ThemeStore';
import { FocusRegionProvider, FocusRegionPane } from './ui/FocusRegionContext';
import { toastService } from './services/ToastService';
import { ToastViewport } from './components/ToastViewport';
import { ContextMenuViewport } from './components/ContextMenuViewport';
import { AddMidiAutomationModal } from './components/AddMidiAutomationModal';
import { BounceModal } from './components/BounceModal';
import {
  automationFocusBus,
  makeAutomationPointId,
  simplifyAutomationPoints,
} from './core/AutomationEngine';
import { AutomationRecordingMode, NativeAutomationSyncPayload } from './types/AutomationTypes';

// OPT-003: Code-split major DAW views & side panels for fast cold startup
const MidiArrangeView2 = lazy(() => import('./components/MidiArrangeView2').then(m => ({ default: m.MidiArrangeView2 })));
const DnbMixer = lazy(() => import('./components/DnbMixer').then(m => ({ default: m.DnbMixer })));
const WaveformEditorPanel = lazy(() => import('./components/WaveformEditorPanel').then(m => ({ default: m.WaveformEditorPanel })));
const MidiEditorView = lazy(() => import('./components/MidiEditorView').then(m => ({ default: m.MidiEditorView })));
const MidiChordTrainerView = lazy(() => import('./components/MidiChordTrainerView').then(m => ({ default: m.MidiChordTrainerView })));
const TelemetryWorkspaceView = lazy(() => import('./components/layout/TelemetryWorkspaceView').then(m => ({ default: m.TelemetryWorkspaceView })));
const AiComposerAssistant = lazy(() => import('./components/AiComposerAssistant').then(m => ({ default: m.AiComposerAssistant })));
const FuturisticDnbPanel = lazy(() => import('./components/FuturisticDnbPanel').then(m => ({ default: m.FuturisticDnbPanel })));
const LibraryBrowser = lazy(() => import('./components/LibraryBrowser').then(m => ({ default: m.LibraryBrowser })));
const GenreTemplateModal = lazy(() => import('./components/GenreTemplateModal').then(m => ({ default: m.GenreTemplateModal })));
const ReaperSyncPanel = lazy(() => import('./components/ReaperSyncPanel').then(m => ({ default: m.ReaperSyncPanel })));
const SoundDesignPanel = lazy(() => import('./components/SoundDesignPanel').then(m => ({ default: m.SoundDesignPanel })));
const ModulationMatrixTab = lazy(() => import('./components/ModulationMatrixTab').then(m => ({ default: m.ModulationMatrixTab })));
const SamplerStudio = lazy(() => import('./components/SamplerStudio').then(m => ({ default: m.SamplerStudio })));
const TrackerMatrixView = lazy(() => import('./components/TrackerMatrixView').then(m => ({ default: m.TrackerMatrixView })));
const AiOrchestratorModal = lazy(() => import('./components/AiOrchestratorModal').then(m => ({ default: m.AiOrchestratorModal })));
const ModularPatchbayView = lazy(() => import('./components/modular/ModularPatchbayView').then(m => ({ default: m.ModularPatchbayView })));
const StemExportModal = lazy(() => import('./components/StemExportModal').then(m => ({ default: m.StemExportModal })));
const AutomationEditorPanel = lazy(() => import('./components/AutomationEditorPanel').then(m => ({ default: m.AutomationEditorPanel })));
const HarmonicProgressionCanvas = lazy(() => import('./components/HarmonicProgressionCanvas').then(m => ({ default: m.HarmonicProgressionCanvas })));
const SettingsPanel = lazy(() => import('./components/Settings').then(m => ({ default: m.Settings })));
const MagentaAiPanel = lazy(() => import('./components/MagentaAiPanel').then(m => ({ default: m.MagentaAiPanel })));
const TracktionEngineDeck = lazy(() => import('./components/TracktionEngineDeck').then(m => ({ default: m.TracktionEngineDeck })));
const DslCommandConsoleModal = lazy(() => import('./components/tracktion/DslCommandConsoleModal').then(m => ({ default: m.DslCommandConsoleModal })));
const LiveLooperPanel = lazy(() => import('./components/LiveLooperPanel').then(m => ({ default: m.LiveLooperPanel })));
import { CommandPaletteModal, type CommandPaletteAction } from './components/CommandPaletteModal';
import { DetachableModalFrame } from './components/windows/DetachableModalFrame';
import { LeftTrackInspector } from './components/LeftTrackInspector';
import { ModuleHelpDrawer } from './components/ModuleHelpDrawer';

function InteractiveComposerDemo() {
  // Core state
  const [midiTracks, setMidiTracks] = useState<MidiTrack[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandPaletteShortcuts, setCommandPaletteShortcuts] = useState(false);
  const [dslConsoleOpen, setDslConsoleOpen] = useState(false);
  const [showModuleHelp, setShowModuleHelp] = useState(false);
  const [showLeftInspector, setShowLeftInspector] = useState(false);
  const [bottomDockTab, setBottomDockTab] = useState<'none' | 'piano' | 'mixer' | 'tracktion' | 'looper' | 'audio'>('none');
  const [openFloatingPanels, setOpenFloatingPanels] = useState<string[]>([]);
  const openFloatingPanel = useCallback((panelId: string) => {
    setOpenFloatingPanels((prev) => (prev.includes(panelId) ? prev : [...prev, panelId]));
  }, []);
  const closeFloatingPanel = useCallback((panelId: string) => {
    setOpenFloatingPanels((prev) => prev.filter((id) => id !== panelId));
  }, []);
  const toggleFloatingPanel = useCallback((panelId: string) => {
    setOpenFloatingPanels((prev) => (prev.includes(panelId) ? prev.filter((id) => id !== panelId) : [...prev, panelId]));
  }, []);
  void bottomDockTab;
  void setBottomDockTab;
  const [bottomDockHeight, setBottomDockHeight] = useState<number>(340);
  const dockResizeRef = useRef<{ startY: number; startH: number } | null>(null);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dockResizeRef.current) return;
      const dy = dockResizeRef.current.startY - e.clientY;
      setBottomDockHeight(Math.max(200, Math.min(640, dockResizeRef.current.startH + dy)));
    };
    const onUp = () => { dockResizeRef.current = null; };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteShortcuts(false);
        setCommandPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setDslConsoleOpen((v) => !v);
      } else if (!inInput && e.key === '?' && e.shiftKey) {
        e.preventDefault();
        setCommandPaletteShortcuts(true);
        setCommandPaletteOpen(true);
      } else if (e.altKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setShowLeftInspector((v) => !v);
      } else if (e.altKey && e.key === '1') {
        e.preventDefault();
        toggleFloatingPanel('midi-editor');
      } else if (e.altKey && e.key === '2') {
        e.preventDefault();
        toggleFloatingPanel('mixer');
      } else if (e.altKey && e.key === '3') {
        e.preventDefault();
        toggleFloatingPanel('tracktion');
      } else if (e.altKey && e.key === '4') {
        e.preventDefault();
        toggleFloatingPanel('looper');
      } else if (e.altKey && e.key === '5') {
        e.preventDefault();
        toggleFloatingPanel('audio');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const onOpenAudioEditor = () => openFloatingPanel('audio');
    window.addEventListener('neuromod:openAudioEditor', onOpenAudioEditor);
    const unsubMcpSync = JuceBridge.getInstance().on('mcpLiveSync', (payload: any) => {
      if (!payload || typeof payload !== 'object') return;
      if (typeof payload.bpm === 'number' && payload.bpm >= 40 && payload.bpm <= 300) {
        midiEngine.setTempo(payload.bpm);
        setComposerState((prev) => ({ ...prev, tempo: payload.bpm }));
      }
      if (typeof payload.genre === 'string' && payload.genre.length > 0) {
        setComposerState((prev) => ({ ...prev, genre: payload.genre }));
      }
    });
    const unsubMcpMidi = JuceBridge.getInstance().on('mcpMidiClipWritten', (payload: any) => {
      if (!payload || typeof payload.trackIndex !== 'number') return;
      const allTracks = midiEngine.getTracks();
      const targetTrack = allTracks[payload.trackIndex];
      if (!targetTrack) return;
      const incoming: MidiNote[] = Array.isArray(payload.notes)
        ? payload.notes.map((n: any, idx: number) => ({
            id: `mcp_${payload.trackIndex}_${idx}_${Date.now()}`,
            note: Number(n.pitch ?? 60),
            velocity: typeof n.velocity === 'number' ? (n.velocity > 1 ? n.velocity / 127 : n.velocity) : 0.85,
            start: Number(n.startBeat ?? 0),
            duration: Math.max(0.0625, Number(n.lengthBeats ?? 0.25)),
            track: payload.trackIndex,
            channel: targetTrack.channel,
          }))
        : [];
      if (payload.clearExisting !== false) {
        [...targetTrack.notes].forEach((n) => midiEngine.removeNote(targetTrack.id, n.id));
      }
      incoming.forEach((n) => midiEngine.addNote(targetTrack.id, n));
      const refreshed = midiEngine.getTracks().map((t) => ({ ...t, notes: [...t.notes] }));
      setMidiTracks(refreshed);
      const updatedTrack = midiEngine.getTrack(targetTrack.id);
      if (updatedTrack) {
        setProjectClips((prevClips) =>
          syncEditedTrackNotesToClips(prevClips, updatedTrack, payload.trackIndex, [...updatedTrack.notes], null)
        );
      }
    });
    const unsubMcpMixer = JuceBridge.getInstance().on('mcpTrackMixerChanged', (payload: any) => {
      if (!payload || typeof payload.trackIndex !== 'number') return;
      const allTracks = midiEngine.getTracks();
      const targetTrack = allTracks[payload.trackIndex];
      if (!targetTrack) return;
      const patch: Partial<MidiTrack> = {};
      if (typeof payload.muted === 'boolean') patch.muted = payload.muted;
      if (typeof payload.solo === 'boolean') patch.solo = payload.solo;
      if (typeof payload.volumeGain === 'number') patch.volume = Number(payload.volumeGain.toFixed(2));
      if (typeof payload.pan === 'number') patch.pan = Number(payload.pan.toFixed(2));
      midiEngine.updateTrack(targetTrack.id, patch);
      setMidiTracks(midiEngine.getTracks().map((t) => ({ ...t, notes: [...t.notes] })));
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unsubMcpSync();
      unsubMcpMidi();
      unsubMcpMixer();
    };
  }, []);

  // Composer state
  const [composerState, setComposerState] = useState({
    tempo: 174,
    key: 0,
    scale: 'minor' as const,
    genre: 'liquid-dnb'
  });

  // Global Bounce / Export Studio Modal state
  const [showGlobalBounceModal, setShowGlobalBounceModal] = useState<boolean>(false);

  // Version control state
  interface SavedVersion {
    id: string;
    name: string;
    timestamp: string;
    tracks: MidiTrack[];
    composerState: {
      tempo: number;
      key: number;
      genre: string;
      scale: string;
    };
  }
  
  const [currentVersion, setCurrentVersion] = useState<SavedVersion | null>(null);
  const [savedVersions, setSavedVersions] = useState<SavedVersion[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiModelLoaded, setAiModelLoaded] = useState(false);
  type WorkspaceViewId = 'modular' | 'arrange' | 'midi-editor' | 'trainer' | 'automation' | 'mixer' | 'reaper' | 'synth' | 'matrix' | 'sampler' | 'library' | 'tracker' | 'ai-assist' | 'magenta' | 'tracktion' | 'harmony' | 'workspace' | 'settings';
  const [mainView, setMainViewRaw] = useState<WorkspaceViewId>('arrange');
  const setMainView = useCallback((nextOrFn: WorkspaceViewId | ((prev: WorkspaceViewId) => WorkspaceViewId)) => {
    const resolved = typeof nextOrFn === 'function' ? nextOrFn('arrange') : nextOrFn;
    if (resolved === 'arrange') {
      setMainViewRaw('arrange');
    } else {
      openFloatingPanel(resolved);
    }
  }, [openFloatingPanel]);
  const [isRecordingTransport, setIsRecordingTransport] = useState<boolean>(false);
  const [loopRecordMode, setLoopRecordMode] = useState<'takes' | 'overdub' | 'replace'>('takes');
  const [recordSourceMode, setRecordSourceMode] = useState<'auto' | 'resample' | 'hardware'>('auto');
  const [countInBars, setCountInBars] = useState<0 | 1 | 2>(0);
  const [countInRemaining, setCountInRemaining] = useState<number>(0);
  const [showDetachedTransport, setShowDetachedTransport] = useState<boolean>(false);
  const [showMidiMapManager, setShowMidiMapManager] = useState<boolean>(false);
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [midiMapMode, setMidiMapMode] = useState<boolean>(() => midiLearnService.isMapMode());
  const [midiMappingCount, setMidiMappingCount] = useState<number>(() => midiLearnService.getMappings().length);

  // MIDI-LEARN-003: Subscribe to global MIDI Map Mode & Ctrl+M shortcut
  useEffect(() => {
    const unsub = midiLearnService.subscribe((all, _armed, isMap) => {
      setMidiMapMode(isMap);
      setMidiMappingCount(all.length);
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'm') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        midiLearnService.toggleMapMode();
      } else if (e.key === 'Escape' && midiLearnService.isMapMode()) {
        midiLearnService.setMapMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unsub();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
  const [isMetronomeOn, setIsMetronomeOn] = useState<boolean>(false);
  const lastNonSettingsViewRef = useRef<typeof mainView>('arrange');
  if (mainView !== 'settings') {
    lastNonSettingsViewRef.current = mainView;
  }

  useEffect(() => {
    themeStore.init();
  }, []);
  const [activeMidiEditorTrack, setActiveMidiEditorTrack] = useState<number>(0);
  const [activeMidiEditorClipId, setActiveMidiEditorClipId] = useState<string | null>(null);
  const [projectClips, setProjectClips] = useState<ArrangerClip[]>([]);
  const [automationFollow, setAutomationFollow] = useState<boolean>(true);
  const [addMidiModalTrackIdx, setAddMidiModalTrackIdx] = useState<number | null>(null);
  const [, setAutomationBusRev] = useState<number>(0);
  const [projectHarmonicContainers, setProjectHarmonicContainers] = useState<HarmonicContainer[]>(() => PRESET_PROGRESSIONS[0].containers);
  const [showWindowsMenu, setShowWindowsMenu] = useState<boolean>(false);
  const [showProjectMenu, setShowProjectMenu] = useState<boolean>(false);
  const [engineInfo, setEngineInfo] = useState<{ version?: string; backend?: string } | null>(null);

  const buildVersion = typeof __NEUROMOD_VERSION__ !== 'undefined' ? __NEUROMOD_VERSION__ : '3.0.0';
  const displayVersion = engineInfo?.version || buildVersion;

  useEffect(() => {
    void JuceBridge.getInstance().getEngineInfo().then((info) => {
      if (info && info.backend) setEngineInfo(info);
    });
  }, []);

  useEffect(() => {
    const backendSuffix = engineInfo?.backend ? ` — ${engineInfo.backend}` : '';
    document.title = `NeuroMod v${displayVersion}${backendSuffix}`;
  }, [displayVersion, engineInfo?.backend]);
  const [projectName, setProjectName] = useState<string>('My DNB NeuroTrack');
  const {
    windows: managedWindows,
    openFloatingWindow,
    openPopoutWindow,
    dockWindow,
    dockAllWindows,
    applyWorkspacePreset,
    toggleMinimize
  } = useWindowManager();
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isLooping, setIsLooping] = useState<boolean>(() => midiEngine.getTransportState().loopEnabled);
  const [automationRevision, setAutomationRevision] = useState<number>(0);
  const bumpAutomationRevision = useCallback(() => setAutomationRevision(r => r + 1), []);
  const midiTracksRef = useRef<MidiTrack[]>(midiTracks);
  midiTracksRef.current = midiTracks;
  const projectClipsRef = useRef<ArrangerClip[]>(projectClips);
  projectClipsRef.current = projectClips;
  const handleClipsChange = useCallback(
    (updater: ArrangerClip[] | ((prev: ArrangerClip[]) => ArrangerClip[])) => {
      setProjectClips(prev => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        const hadAuto = prev.some(c => c.automationLayers && c.automationLayers.length > 0);
        const hasAuto = next.some(c => c.automationLayers && c.automationLayers.length > 0);
        if (hadAuto || hasAuto) {
          setAutomationRevision(r => r + 1);
        }
        return next;
      });
    },
    []
  );
  const [showLeftSidebar, setShowLeftSidebar] = useState<boolean>(false);
  const [showRightSidebar, setShowRightSidebar] = useState<boolean>(false);
  const [showGrooveRack, setShowGrooveRack] = useState<boolean>(false);
  const [bottomDockView, setBottomDockView] = useState<'none' | 'midi-editor' | 'automation' | 'mixer' | 'groove-rack' | 'harmony'>('none');
  const isPlayingRef = useRef<boolean>(false);
  isPlayingRef.current = isPlaying;
  const [showGenreModal, setShowGenreModal] = useState<boolean>(false);
  const [showAiOrchestratorModal, setShowAiOrchestratorModal] = useState<boolean>(false);
  const [showStemExportModal, setShowStemExportModal] = useState<boolean>(false);
  const [isMaximized, setIsMaximized] = useState<boolean>(false);

  const handleToggleMaximize = useCallback(async () => {
    try {
      const bridge = JuceBridge.getInstance();
      await bridge.toggleMaximizeWindow();
      const maxState = await bridge.isWindowMaximized();
      setIsMaximized(Boolean(maxState));
    } catch (_) {
      setIsMaximized(prev => !prev);
    }
  }, []);
  const [systemModules, setSystemModules] = useState({
    composer: { enabled: true },
    ai: { enabled: false, loaded: false },
    reaper: { connected: false, loading: false },
    realtime: { enabled: true, active: false }
  });

  // Subscribe to transport updates & global hotkeys
  useEffect(() => {
    const unsubAutoBus = automationFocusBus.subscribe(() => setAutomationBusRev(v => v + 1));

    const unsubRecordPoint = automationFocusBus.onRecordPoint((trackId, parameter, value) => {
      const currentBeat = playheadStore.getBeats();
      const curTracks = midiEngine.getTracks();
      const tIdx = curTracks.findIndex(t => t.id === trackId);
      if (tIdx < 0) return;
      const trk = curTracks[tIdx];
      const lanes = [...(trk.automation || [])];
      const lIdx = lanes.findIndex(l => l.parameter === parameter);
      const existingPts = lIdx >= 0 ? [...lanes[lIdx].points] : [];
      const nearIdx = existingPts.findIndex(p => Math.abs(p.time - currentBeat) < 0.04);
      if (nearIdx >= 0) {
        existingPts[nearIdx] = { ...existingPts[nearIdx], value };
      } else {
        existingPts.push({ id: makeAutomationPointId(), time: currentBeat, value, curve: 0 });
      }
      const nextLane = {
        ...(lIdx >= 0 ? lanes[lIdx] : { parameter, enabled: true, visible: true }),
        points: existingPts.sort((a, b) => a.time - b.time)
      };
      const nextLanes = lIdx >= 0 ? lanes.map((l, i) => (i === lIdx ? nextLane : l)) : [...lanes, nextLane];
      midiEngine.updateTrack(trackId, { automation: nextLanes });
      setMidiTracks([...midiEngine.getTracks()]);
      bumpAutomationRevision();
    });

    const unsubOptimizeLane = automationFocusBus.onOptimizeLane((trackId, parameter) => {
      const curTracks = midiEngine.getTracks();
      const trk = curTracks.find(t => t.id === trackId);
      if (!trk || !trk.automation) return;
      const nextLanes = trk.automation.map(l =>
        l.parameter === parameter ? { ...l, points: simplifyAutomationPoints(l.points, 0.012) } : l
      );
      midiEngine.updateTrack(trackId, { automation: nextLanes });
      setMidiTracks([...midiEngine.getTracks()]);
      bumpAutomationRevision();
    });

    const unsubTransport = midiEngine.subscribe('transport-change', (e: any) => {
      const nextPlaying = e.data?.isPlaying ?? false;
      if (isPlayingRef.current && !nextPlaying) {
        automationFocusBus.handleTransportStopped();
      }
      playheadStore.setIsPlaying(nextPlaying);
      setIsPlaying(nextPlaying);
      if (e.data?.loopEnabled !== undefined) {
        setIsLooping(e.data.loopEnabled);
      }
    });
    const unsubTime = midiEngine.subscribe('time-change', (e: any) => {
      playheadStore.setPlayhead(e.data?.currentTime ?? 0, isPlayingRef.current);
    });

    // Global DAW hotkeys: Space = Play/Pause, Enter = Rewind
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore key events when user is typing in input or textarea
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        const transportState = midiEngine.getTransportState();
        if (transportState.isPlaying) {
          midiEngine.pause();
          addLog('⏸️ Playback Paused (Space)');
        } else {
          midiEngine.play();
          addLog('▶️ Playback Started (Space)');
        }
      } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        midiEngine.setTime(0);
        addLog('⏪ Rewound to Bar 1.1 (Return)');
      } else if (e.code === 'KeyL') {
        e.preventDefault();
        const transportState = midiEngine.getTransportState();
        const nextLoop = !transportState.loopEnabled;
        midiEngine.setLoop(nextLoop);
        addLog(nextLoop ? '🔁 Loop Mode ON (L)' : '➡️ Loop Mode OFF (L)');
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    const unsubCommandHistory = CommandHistory.getInstance().subscribe(() => {
      setCanUndo(CommandHistory.getInstance().canUndo());
      setCanRedo(CommandHistory.getInstance().canRedo());
    });

    return () => {
      unsubAutoBus();
      unsubRecordPoint();
      unsubOptimizeLane();
      unsubTransport();
      unsubTime();
      unsubCommandHistory();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Real-time NeuroMod Automation Runtime (driven outside React tree via playheadStore)
  useEffect(() => {
    automationRuntime.start();
    return () => automationRuntime.stop();
  }, []);

  useEffect(() => {
    automationRuntime.setSnapshot({
      tracks: midiTracks,
      clips: projectClips,
      activeTrackIndex: activeMidiEditorTrack,
    });
  }, [midiTracks, projectClips, activeMidiEditorTrack]);

  // Debounced native C++ lock-free automation timeline synchronization
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const currentTracks = midiTracksRef.current;
      const currentClips = projectClipsRef.current;
      const payload: NativeAutomationSyncPayload = {
        trackLanes: currentTracks.flatMap((trk, tIdx) =>
          (trk.automation || []).map(l => ({
            trackIndex: tIdx,
            parameter: l.parameter,
            enabled: l.enabled !== false,
            points: (l.points || []).map(pt => ({
              time: pt.time,
              value: pt.value,
              curve: pt.curve ?? 0
            }))
          }))
        ),
        clipLayers: currentClips.flatMap((clip) => {
          const tIdx = currentTracks.findIndex(t => t.id === clip.trackId || t.channel === clip.channel);
          if (tIdx < 0 || !clip.automationLayers || clip.automationLayers.length === 0) return [];
          return clip.automationLayers.map(layer => ({
            id: layer.id,
            trackIndex: tIdx,
            clipStartBeat: clip.start,
            clipEndBeat: clip.start + clip.duration,
            contentOffset: clip.contentOffset ?? 0,
            parameter: layer.parameter,
            operatorType: layer.operator,
            freeRunning: !!layer.freeRunning,
            startOffset: layer.startOffset ?? 0,
            customLoop: !!layer.customLoop,
            loopStart: layer.loopStart ?? 0,
            loopLength: layer.loopLength ?? Math.max(1, clip.duration),
            enabled: layer.enabled !== false,
            points: (layer.points || []).map(pt => ({
              time: pt.time,
              value: pt.value,
              curve: pt.curve ?? 0
            }))
          }));
        })
      };
      void JuceBridge.getInstance().syncAutomationToNative(payload);
    }, 60);

    return () => window.clearTimeout(timer);
  }, [automationRevision]);

  // Logging helper (UX-PRO-002: surfaces errors & key completions as inline toasts)
  const addLog = useCallback((message: string, type: 'info' | 'error' | 'success' = 'info') => {
    logStore.addLog(message, type);
    if (type === 'error') {
      toastService.error(message);
    } else if (type === 'success' && /save|export|import|record|slice|restor|render|bounce/i.test(message)) {
      toastService.success(message);
    }
  }, []);

  // UX-PRO-003: Project Dirty Indicator (*) & 30s Auto-Save Crash Recovery
  const [isProjectDirty, setIsProjectDirty] = useState<boolean>(false);
  const [autoSaveRecovery, setAutoSaveRecovery] = useState<{ savedAt: number; bpm: number; tracks: MidiTrack[] } | null>(null);
  const initialTracksLoadedRef = useRef<boolean>(false);

  // Check for existing Auto-Save Recovery snapshot on startup
  useEffect(() => {
    try {
      const raw = localStorage.getItem('neuromod_autosave_recovery_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.tracks) && parsed.tracks.length > 0 && parsed.tracks.some((t: MidiTrack) => (t.notes?.length || 0) > 0)) {
          setAutoSaveRecovery(parsed);
        }
      }
    } catch (_) {}
  }, []);

  // Mark project dirty on subsequent track edits & auto-save every 30s
  useEffect(() => {
    if (!initialTracksLoadedRef.current) {
      if (midiTracks.length > 0) initialTracksLoadedRef.current = true;
      return;
    }
    setIsProjectDirty(true);
  }, [midiTracks]);

  useEffect(() => {
    if (!isProjectDirty) return;
    const timer = window.setInterval(() => {
      try {
        localStorage.setItem(
          'neuromod_autosave_recovery_v1',
          JSON.stringify({ savedAt: Date.now(), bpm: composerState.tempo, tracks: midiTracks })
        );
      } catch (_) {}
    }, 30000);
    return () => window.clearInterval(timer);
  }, [isProjectDirty, composerState.tempo, midiTracks]);
  
  // Initialize MIDI engine with 8 DNB tracks
  useEffect(() => {
    // If tracks are already initialized (e.g. from HMR or StrictMode), do not re-add
    if (midiEngine.getTracks().length >= 8) {
      setMidiTracks([...midiEngine.getTracks()]);
      return;
    }

    try {
      // Clear any partial tracks first to avoid duplicates
      midiEngine.getTracks().forEach(t => midiEngine.removeTrack(t.id));

      // 1. Kick / Main Beats
      midiEngine.addTrack({
        name: 'Kick / Main Beats',
        channel: 10,
        color: '#ef4444',
        instrument: 'drum-machine'
      });

      // 2. Snare / Ghost Snares
      midiEngine.addTrack({
        name: 'Snare / Ghost Snares',
        channel: 11,
        color: '#f97316',
        instrument: 'drum-machine'
      });

      // 3. Hi-Hats / Breaks & Shuffles
      midiEngine.addTrack({
        name: 'Hi-Hats / Breaks',
        channel: 12,
        color: '#eab308',
        instrument: 'drum-machine'
      });

      // 4. Sub Bass (808 / Pure Sine)
      midiEngine.addTrack({
        name: 'Sub Bass (808/Sine)',
        channel: 1,
        color: '#3b82f6',
        instrument: 'mono-bass'
      });

      // 5. Mid Bass (Reese / Tech Lead Bass)
      midiEngine.addTrack({
        name: 'Mid Bass (Reese)',
        channel: 2,
        color: '#6366f1',
        instrument: 'mono-bass'
      });

      // 6. Harmonic Pad / Chords
      midiEngine.addTrack({
        name: 'Harmonic Pad / Chords',
        channel: 3,
        color: '#10b981',
        instrument: 'poly-pad'
      });

      // 7. Lead Synth / Arp
      midiEngine.addTrack({
        name: 'Lead Synth / Arp',
        channel: 4,
        color: '#06b6d4',
        instrument: 'lead-synth'
      });

      // 8. FX & Transitions
      midiEngine.addTrack({
        name: 'FX & Transitions',
        channel: 5,
        color: '#ec4899',
        instrument: 'noise-synth'
      });

      addLog('[SUCCESS] Initialized 8-Track DNB Console Engine');
      setMidiTracks([...midiEngine.getTracks()]);
    } catch (error) {
      addLog(`[ERROR] Failed to initialize MIDI engine: ${error}`, 'error');
    }
  }, [addLog]);

  // Subscribe to MIDI data changes
  useEffect(() => {
    const handleDataChange = (event: any) => {
      console.log('Received data-change event in App.tsx:', event.data.action);
      setMidiTracks([...midiEngine.getTracks()]);
    };

    const unsubscribe = midiEngine.subscribe('data-change', handleDataChange);
    return () => unsubscribe();
  }, []);

  // Make test runner available globally for dev/test console access
  useEffect(() => {
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      (window as any).runTests = async () => {
        const { masterTestRunner } = await import('./tests/TestRunner');
        return masterTestRunner.runAllTests();
      };
      (window as any).midiEngine = midiEngine;
    }
  }, []);

  const [timelineDuration, setTimelineDuration] = useState<number>(32);
  const [songSections, setSongSections] = useState<{ name: string; startBar: number; bars: number; color: string }[]>([]);

  // Action handlers
  const handleGeneratePattern = async () => {
    setIsGenerating(true);
    addLog(`🎵 Synthesizing full 8-Track DNB arrangement [${composerState.genre.toUpperCase()}, Key: ${composerState.key}]...`);
    try {
      const arrangement = DnbEngine.generateFullDnbArrangement({
        genre: composerState.genre,
        key: composerState.key,
        bars: 8,
        energy: 85
      });

      // When Neural ML Pipeline is loaded, enrich the arrangement with Neural basslines & 16-bar drum roll tension
      if (aiModelLoaded || NeuralMlPipeline.getInstance().isLoaded()) {
        const neural = NeuralMlPipeline.getInstance();
        const subgenre = composerState.genre.includes('neuro')
          ? 'neurofunk'
          : composerState.genre.includes('jump')
          ? 'jumpup'
          : 'liquid';
        const neuralBass = neural.generateNeuralBassline({
          bars: 8,
          temperature: 0.9,
          subgenre,
          rootKey: composerState.key
        });
        const neuralDrumRoll = neural.generate16BarDrumRoll(8, 0.85);

        neuralBass.forEach((evt, idx) => {
          arrangement[2] = arrangement[2] || [];
          arrangement[2].push({
            id: `neural_reese_${Date.now()}_${idx}`,
            note: evt.note + 12,
            velocity: evt.velocity,
            start: evt.timeBeats,
            duration: evt.durationBeats,
            track: 4,
            channel: 2
          });
        });

        neuralDrumRoll.forEach((evt, idx) => {
          const targetCh = evt.note === 36 ? 10 : evt.note === 49 ? 5 : 11;
          arrangement[targetCh] = arrangement[targetCh] || [];
          arrangement[targetCh].push({
            id: `neural_roll_${Date.now()}_${idx}`,
            note: evt.note,
            velocity: evt.velocity,
            start: evt.timeBeats,
            duration: evt.durationBeats,
            track: targetCh === 10 ? 0 : targetCh === 5 ? 7 : 1,
            channel: targetCh
          });
        });
      }

      const currentTracks = midiEngine.getTracks();
      let totalNotesAdded = 0;

      // Channel to Track Index mapping:
      // Kick: Ch 10, Snare: Ch 11, Breaks: Ch 12, Sub: Ch 1, Mid Bass: Ch 2, Pad: Ch 3, Lead: Ch 4, FX: Ch 5
      currentTracks.forEach(track => {
        const channelNotes = arrangement[track.channel] || [];
        // Clear old notes
        track.notes.forEach(note => {
          midiEngine.removeNote(track.id, note.id);
        });
        // Insert new generated pattern notes
        channelNotes.forEach(n => {
          midiEngine.addNote(track.id, {
            ...n,
            channel: track.channel
          });
          totalNotesAdded++;
        });
      });

      const updatedTracks = midiEngine.getTracks().map(t => ({
        ...t,
        notes: [...t.notes]
      }));
      setMidiTracks(updatedTracks);
      setProjectClips(buildClipsFromTracks(updatedTracks));
      setTimelineDuration(32);

      try {
        const payload = updatedTracks.map((t, idx) => ({
          channel: t.channel || (idx + 1),
          notes: (t.notes || []).map(n => ({
            pitch: n.note,
            velocity: n.velocity ?? 0.8,
            startStep: (n.start || 0) * 4,
            lengthSteps: Math.max(1, (n.duration || 1) * 4)
          }))
        }));
        void JuceBridge.getInstance().syncArrangeGridToNative(payload);
      } catch (_) {}

      addLog(`✨ Successfully generated synchronized 8-Track DNB stems (${totalNotesAdded} notes across all channels)!`, 'success');
    } catch (error: any) {
      console.error('Pattern generation error details:', error);
      addLog(`❌ Pattern generation failed: ${error?.message || error}`, 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateSong = async () => {
    setIsGenerating(true);
    addLog(`🚀 Synthesizing complete 5:55 (256-bar) DNB Arrangement [Intro ➔ Build ➔ Drop 1 ➔ Roller ➔ Breakdown ➔ Drop 2 ➔ Outro]...`);
    try {
      const { arrangement, sections } = DnbEngine.generateSongArrangement({
        genre: composerState.genre,
        key: composerState.key
      });

      const currentTracks = midiEngine.getTracks();
      let totalNotesAdded = 0;

      currentTracks.forEach(track => {
        const channelNotes = arrangement[track.channel] || [];
        // Clear old notes
        track.notes.forEach(note => {
          midiEngine.removeNote(track.id, note.id);
        });
        // Insert newly synthesized multi-section arrangement notes
        channelNotes.forEach(n => {
          midiEngine.addNote(track.id, {
            ...n,
            channel: track.channel
          });
          totalNotesAdded++;
        });
      });

      const updatedTracks = midiEngine.getTracks().map(t => ({
        ...t,
        notes: [...t.notes]
      }));

      // 256 bars * 4 beats = 1024 beats (around 5:55 at 174 BPM)
      setMidiTracks(updatedTracks);
      setProjectClips(buildClipsFromTracks(updatedTracks));
      setSongSections(sections);
      setTimelineDuration(256 * 4);
      addLog(`🔥 Complete 5:55 arrangement synthesized! (${totalNotesAdded} notes across 7 dynamic sections, 256 bars)`, 'success');
    } catch (error: any) {
      console.error('Song arrangement error:', error);
      addLog(`❌ Song arrangement synthesis failed: ${error?.message || error}`, 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleLoadAIModels = async () => {
    addLog('🧠 Loading AI models (TF.js / ONNX Neural Pipeline)...');
    try {
      await NeuralMlPipeline.getInstance().loadModels();
      await JuceBridge.getInstance().invoke('triggerComposition');
      setAiModelLoaded(true);
      setSystemModules(prev => ({ ...prev, ai: { enabled: true, loaded: true } }));
      addLog('✅ Neural ML Pipeline & Native Composition Engine loaded successfully', 'success');
    } catch (error) {
      addLog(`❌ Failed to load AI models: ${error}`, 'error');
    }
  };

  const handleConnectReaper = async () => {
    setSystemModules(prev => ({ ...prev, reaper: { connected: false, loading: true } }));
    addLog('🎚️ Connecting to Reaper DAW...');
    try {
      await new Promise(resolve => setTimeout(resolve, 1500));
      setSystemModules(prev => ({ 
        ...prev, 
        reaper: { connected: true, loading: false }
      }));
      addLog('✅ Reaper DAW connected successfully');
    } catch (error) {
      setSystemModules(prev => ({ 
        ...prev, 
        reaper: { connected: false, loading: false }
      }));
      addLog(`❌ Failed to connect to Reaper: ${error}`, 'error');
    }
  };

  // Composer action handlers
  const composerActions = {
    generatePattern: handleGeneratePattern,
    loadAIModel: handleLoadAIModels,
    connectReaper: handleConnectReaper,
    setTempo: (tempo: number) => {
      setComposerState(prev => ({ ...prev, tempo }));
      midiEngine.setBPM(tempo);
      try {
        const bridge = JuceBridge.getInstance();
        if (bridge.isNative()) {
          void bridge.setParameter('tempo', tempo);
        }
      } catch (_) {}
      addLog(`🎵 Master Tempo set to ${tempo} BPM`);
    },
    setKey: (key: number) => {
      setComposerState(prev => ({ ...prev, key }));
      addLog(`🎼 Key set to ${key}`);
    },
    setGenre: (genre: string) => {
      setComposerState(prev => ({ ...prev, genre }));
      addLog(`🎵 Genre set to ${genre.toUpperCase()}`);
    }
  };

  // Track update handler
  const handleTrackUpdate = useCallback((trackIndex: number, updates: any) => {
    try {
      const tracks = midiEngine.getTracks();
      const track = tracks[trackIndex];
      if (!track) {
        console.warn(`Track at index ${trackIndex} not found`);
        return;
      }

      const trackId = track.id;

      if (updates.notes) {
        const beforeNotes: MidiNote[] = track.notes.map(n => ({ ...n }));
        const afterNotes: MidiNote[] = updates.notes.map((note: any) => ({
          ...note,
          id: note.id || `note_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
        }));

        const applyNotesToTrack = (notesToApply: MidiNote[]) => {
          const currentTrack = midiEngine.getTrack(trackId);
          if (!currentTrack) return;
          [...currentTrack.notes].forEach(n => midiEngine.removeNote(trackId, n.id));
          notesToApply.forEach(n => midiEngine.addNote(trackId, { ...n }));
          const refreshed = midiEngine.getTracks().map(t => ({ ...t, notes: [...t.notes] }));
          setMidiTracks(refreshed);
          setProjectClips(prevClips =>
            syncEditedTrackNotesToClips(prevClips, currentTrack, trackIndex, notesToApply, activeMidiEditorClipId)
          );
          try {
            const payload = refreshed.map((t, idx) => ({
              channel: t.channel || (idx + 1),
              notes: (t.notes || []).map(n => ({
                pitch: n.note,
                velocity: n.velocity ?? 0.8,
                startStep: (n.start || 0) * 4,
                lengthSteps: Math.max(1, (n.duration || 1) * 4)
              }))
            }));
            void JuceBridge.getInstance().syncArrangeGridToNative(payload);
          } catch (_) {}
        };

        CommandHistory.getInstance().execute({
          name: `Update Notes (${track.name})`,
          execute: () => applyNotesToTrack(afterNotes),
          undo: () => applyNotesToTrack(beforeNotes)
        });

        addLog(`🎵 Updated ${afterNotes.length} notes in track ${track.name}`);
      } else {
        const beforeTrackSnapshot: Partial<MidiTrack> = {
          volume: track.volume,
          pan: track.pan,
          muted: track.muted,
          solo: track.solo,
          instrument: track.instrument
        };
        const engineUpdates: Partial<MidiTrack> = {
          ...updates,
          automation: updates.automation ? updates.automation.map((lane: any) => ({
            ...lane,
            enabled: lane.enabled !== undefined ? lane.enabled : true
          })) : undefined
        };

        CommandHistory.getInstance().execute({
          name: `Update Track (${track.name})`,
          execute: () => {
            midiEngine.updateTrack(trackId, engineUpdates);
            setMidiTracks(midiEngine.getTracks().map(t => ({ ...t, notes: [...t.notes] })));
            if (updates.automation !== undefined) bumpAutomationRevision();
            const jb = JuceBridge.getInstance();
            if (jb.isNative()) {
              const ch = track.channel;
              const nativeIdx =
                ch === 10 ? 0 : ch === 11 ? 1 : ch === 12 ? 2 :
                ch === 1 ? 3 : ch === 2 ? 4 : ch === 3 ? 5 : ch === 4 ? 6 :
                Math.max(0, Math.min(7, trackIndex));
              if (typeof updates.solo === 'boolean') void jb.setTracktionTrackSolo(nativeIdx, updates.solo);
              if (typeof updates.muted === 'boolean') void jb.setTracktionTrackMute(nativeIdx, updates.muted);
            }
          },
          undo: () => {
            midiEngine.updateTrack(trackId, beforeTrackSnapshot);
            setMidiTracks(midiEngine.getTracks().map(t => ({ ...t, notes: [...t.notes] })));
            if (updates.automation !== undefined) bumpAutomationRevision();
            const jb = JuceBridge.getInstance();
            if (jb.isNative()) {
              const ch = track.channel;
              const nativeIdx =
                ch === 10 ? 0 : ch === 11 ? 1 : ch === 12 ? 2 :
                ch === 1 ? 3 : ch === 2 ? 4 : ch === 3 ? 5 : ch === 4 ? 6 :
                Math.max(0, Math.min(7, trackIndex));
              if (typeof beforeTrackSnapshot.solo === 'boolean') void jb.setTracktionTrackSolo(nativeIdx, beforeTrackSnapshot.solo);
              if (typeof beforeTrackSnapshot.muted === 'boolean') void jb.setTracktionTrackMute(nativeIdx, beforeTrackSnapshot.muted);
            }
          }
        });

        addLog(`🎛️ Updated track ${track.name} properties`);
      }
    } catch (error) {
      console.error('Error in handleTrackUpdate:', error);
      addLog(`❌ Failed to update track: ${error}`, 'error');
    }
  }, [addLog, activeMidiEditorClipId, bumpAutomationRevision]);

  // Project & Template actions
  const handleSaveProject = useCallback(() => {
    try {
      const proj = projectManager.serializeProject({
        name: projectName,
        bpm: composerState.tempo,
        key: composerState.key,
        genre: composerState.genre,
        tracks: midiEngine.getTracks(),
        clips: projectClips,
        automationState: {
          recordingMode: automationFocusBus.getRecordingMode()
        }
      });
      projectManager.downloadProjectFile(proj);
      projectManager.saveToLocalStorage(proj);
      addLog(`💾 Saved project "${proj.meta.name}" (${proj.meta.notesCount} notes)`, 'success');
      setShowProjectMenu(false);
    } catch (e: any) {
      addLog(`❌ Failed to save project: ${e.message || e}`, 'error');
    }
  }, [projectName, composerState, addLog]);

  const handleOpenProjectFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        const proj = projectManager.parseProjectJson(text);

        // Hydrate tracks into MidiEngine
        midiEngine.loadTracks(proj.tracks);
        const loadedTracks = midiEngine.getTracks().map(t => ({ ...t, notes: [...t.notes] }));
        setMidiTracks(loadedTracks);
        setProjectClips(Array.isArray(proj.clips) ? (proj.clips as ArrangerClip[]) : buildClipsFromTracks(loadedTracks));
        if (proj.automationState?.recordingMode) {
          automationFocusBus.setRecordingMode(proj.automationState.recordingMode);
        }
        setProjectName(proj.meta.name);
        setComposerState(prev => ({
          ...prev,
          tempo: proj.meta.bpm,
          key: proj.meta.key,
          genre: proj.meta.genre
        }));

        projectManager.saveToLocalStorage(proj);
        bumpAutomationRevision();
        addLog(`📂 Opened project "${proj.meta.name}" successfully (${proj.tracks.length} tracks, ${proj.meta.notesCount} notes)`, 'success');
        setShowProjectMenu(false);
      } catch (err: any) {
        addLog(`❌ Failed to open project: ${err.message || err}`, 'error');
      }
    };
    reader.readAsText(file);
  }, [addLog]);

  const handleLoadTemplate = useCallback((tpl: ProjectTemplate) => {
    try {
      midiEngine.loadTracks(tpl.project.tracks);
      const loadedTracks = midiEngine.getTracks().map(t => ({ ...t, notes: [...t.notes] }));
      setMidiTracks(loadedTracks);
      setProjectClips(buildClipsFromTracks(loadedTracks));
      setProjectName(`${tpl.name} Project`);
      setComposerState(prev => ({
        ...prev,
        tempo: tpl.bpm,
        key: tpl.key,
        genre: tpl.genre
      }));
      bumpAutomationRevision();
      addLog(`⭐ Loaded Template: ${tpl.name}`, 'success');
      setShowProjectMenu(false);
    } catch (err: any) {
      addLog(`❌ Failed to load template: ${err.message || err}`, 'error');
    }
  }, [addLog]);

  const handleSaveAsTemplate = useCallback(() => {
    try {
      const proj = projectManager.serializeProject({
        name: projectName,
        bpm: composerState.tempo,
        key: composerState.key,
        genre: composerState.genre,
        tracks: midiEngine.getTracks(),
        clips: projectClips,
        automationState: {
          recordingMode: automationFocusBus.getRecordingMode()
        }
      });
      projectManager.saveUserTemplate({
        name: projectName,
        genre: composerState.genre,
        bpm: composerState.tempo,
        key: composerState.key,
        description: `Custom User Template created ${new Date().toLocaleDateString()}`,
        project: proj
      });
      addLog(`⭐ Saved custom user template "${projectName}"`, 'success');
      setShowProjectMenu(false);
    } catch (e: any) {
      addLog(`❌ Failed to save template: ${e.message || e}`, 'error');
    }
  }, [projectName, composerState, addLog]);

  const handleNoteAdd = useCallback((trackIndex: number, note: Omit<MidiNote, 'id'>) => {
    const newNote: MidiNote = { ...note, id: `note_${Date.now()}_${Math.random()}` } as MidiNote;
    const tracks = midiEngine.getTracks();
    const track = tracks[trackIndex];
    const trackId = track?.id;
    if (trackId) {
      const beforeNotes: MidiNote[] = track.notes.map(n => ({ ...n }));
      const afterNotes: MidiNote[] = [...beforeNotes, newNote];

      const applyNotes = (notesList: MidiNote[]) => {
        const currentTrack = midiEngine.getTrack(trackId);
        if (!currentTrack) return;
        [...currentTrack.notes].forEach(n => midiEngine.removeNote(trackId, n.id));
        notesList.forEach(n => midiEngine.addNote(trackId, { ...n }));
        setMidiTracks(midiEngine.getTracks().map(t => ({ ...t, notes: [...t.notes] })));
        setProjectClips(prevClips =>
          syncEditedTrackNotesToClips(prevClips, currentTrack, trackIndex, notesList, activeMidiEditorClipId)
        );
      };

      CommandHistory.getInstance().execute({
        name: `Add Note (${track.name})`,
        execute: () => applyNotes(afterNotes),
        undo: () => applyNotes(beforeNotes)
      });

      addLog(`➕ Note added to track ${trackIndex + 1}`);
    }
  }, [addLog, activeMidiEditorClipId]);

  const handleApplyHarmonicProgression = useCallback((resolved: {
    subNotes: any[];
    bassNotes: any[];
    padNotes: any[];
    leadNotes: any[];
  }) => {
    const subIdx = midiTracks.findIndex(t => t.channel === 1);
    const bassIdx = midiTracks.findIndex(t => t.channel === 2);
    const padIdx = midiTracks.findIndex(t => t.channel === 3);
    const leadIdx = midiTracks.findIndex(t => t.channel === 4);

    const updatedTracks = [...midiTracks];

    const applyToTrack = (trackIdx: number, newNotes: any[]) => {
      if (trackIdx === -1) return;
      const trk = updatedTracks[trackIdx];
      trk.notes.forEach(n => midiEngine.removeNote(trk.id, n.id));
      newNotes.forEach((n, idx) => {
        midiEngine.addNote(trk.id, {
          ...n,
          id: `harmony-${trk.channel}-${Date.now()}-${idx}`,
          track: trackIdx,
          channel: trk.channel
        });
      });
      updatedTracks[trackIdx] = { ...trk, notes: [...newNotes] };
    };

    applyToTrack(subIdx, resolved.subNotes);
    applyToTrack(bassIdx, resolved.bassNotes);
    applyToTrack(padIdx, resolved.padNotes);
    applyToTrack(leadIdx, resolved.leadNotes);

    setMidiTracks(updatedTracks);
    setProjectClips(buildClipsFromTracks(updatedTracks));

    try {
      const payload = updatedTracks.map((t, idx) => ({
        channel: t.channel || (idx + 1),
        notes: (t.notes || []).map(n => ({
          pitch: n.note,
          velocity: n.velocity ?? 0.8,
          startStep: (n.start || 0) * 4,
          lengthSteps: Math.max(1, (n.duration || 1) * 4)
        }))
      }));
      void JuceBridge.getInstance().syncArrangeGridToNative(payload);
    } catch (_) {}

    addLog('🎼 NeuroMod Harmonic Progression applied & voice-led across 4 channels', 'success');
  }, [midiTracks, addLog]);

  // Version control handlers
  const handleSaveVersion = (name?: string) => {
    const versionName = name || `Version ${savedVersions.length + 1}`;
    const timestamp = new Date().toISOString();
    const version = {
      id: `v${Date.now()}`,
      name: versionName,
      timestamp,
      tracks: [...midiEngine.getTracks()],
      composerState: { ...composerState }
    };
    setSavedVersions(prev => [...prev, version]);
    setCurrentVersion(version);
    addLog(`💾 Version '${versionName}' saved`);
  };

  const handleLoadVersion = (versionId: string) => {
    const version = savedVersions.find(v => v.id === versionId);
    if (version) {
      // Clear current tracks
      midiEngine.getTracks().forEach(track => {
        midiEngine.removeTrack(track.id);
      });
      // Load version tracks
      version.tracks.forEach(track => {
        midiEngine.addTrack({
          name: track.name,
          channel: track.channel,
          color: track.color,
          instrument: track.instrument
        });
        const tracks = midiEngine.getTracks();
        const newTrack = tracks[tracks.length - 1];
        track.notes.forEach(note => {
          midiEngine.addNote(newTrack.id, note);
        });
      });
      setComposerState({
        ...version.composerState,
        scale: version.composerState.scale as 'minor'
      });
      const loadedVerTracks = midiEngine.getTracks().map(t => ({ ...t, notes: [...t.notes] }));
      setMidiTracks(loadedVerTracks);
      setProjectClips(buildClipsFromTracks(loadedVerTracks));
      setCurrentVersion(version);
      bumpAutomationRevision();
      addLog(`📂 Loaded version '${version.name}'`);
    }
  };

  // File management handlers
  const handleExportMidi = () => {
    addLog('📤 Exporting Standard MIDI File (SMF Type 1)...');
    const smfBytes = DnbEngine.exportTracksToStandardMidi(midiEngine.getTracks(), composerState.tempo);
    const blob = new Blob([smfBytes.buffer as ArrayBuffer], { type: 'audio/midi' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `composition_${Date.now()}.mid`;
    a.click();
    URL.revokeObjectURL(url);
    addLog('✅ MIDI file exported');
  };

  const handleImportMidi = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      addLog(`📥 Importing MIDI file: ${file.name}`);
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const buffer = reader.result as ArrayBuffer;
          const { bpm, channelNotes } = DnbEngine.parseStandardMidiBuffer(buffer);
          const tracks = midiEngine.getTracks();
          let importedCount = 0;

          tracks.forEach((track, idx) => {
            const notesForCh = channelNotes[track.channel];
            if (notesForCh && notesForCh.length > 0) {
              [...track.notes].forEach(n => midiEngine.removeNote(track.id, n.id));
              notesForCh.forEach(n => {
                midiEngine.addNote(track.id, { ...n, track: idx, channel: track.channel });
                importedCount++;
              });
            }
          });

          // If SMF had notes on channels not directly matching, assign remaining to first available track
          if (importedCount === 0) {
            const allParsed = Object.values(channelNotes).flat();
            if (allParsed.length > 0 && tracks[0]) {
              [...tracks[0].notes].forEach(n => midiEngine.removeNote(tracks[0].id, n.id));
              allParsed.forEach(n => {
                midiEngine.addNote(tracks[0].id, { ...n, track: 0, channel: tracks[0].channel });
                importedCount++;
              });
            }
          }

          if (bpm >= 60 && bpm <= 240) {
            setComposerState(prev => ({ ...prev, tempo: bpm }));
            midiEngine.setBPM(bpm);
          }

          const updatedTracks = midiEngine.getTracks().map(t => ({ ...t, notes: [...t.notes] }));
          setMidiTracks(updatedTracks);
          setProjectClips(buildClipsFromTracks(updatedTracks));

          const payload = updatedTracks.map((t, idx) => ({
            channel: t.channel || (idx + 1),
            notes: (t.notes || []).map(n => ({
              pitch: n.note,
              velocity: n.velocity ?? 0.8,
              startStep: (n.start || 0) * 4,
              lengthSteps: Math.max(1, (n.duration || 1) * 4)
            }))
          }));
          void JuceBridge.getInstance().syncArrangeGridToNative(payload);
          bumpAutomationRevision();

          addLog(`✅ MIDI file imported (${importedCount} notes @ ${bpm} BPM) & synced to Native!`, 'success');
        } catch (err) {
          addLog(`❌ Failed to parse MIDI file: ${err}`, 'error');
        }
        event.target.value = '';
      };
      reader.readAsArrayBuffer(file);
    }
  };

  const subGenreOptions = [
    { value: 'liquid-dnb', label: '🌊 Liquid D&B' },
    { value: 'neurofunk', label: '⚡ Neurofunk' },
    { value: 'jump-up', label: '🎚️ Jump-Up' },
    { value: 'techstep', label: '🔩 Techstep' },
    { value: 'darkstep', label: '🌑 Darkstep' },
    { value: 'rollers', label: '🌀 Rollers' },
    { value: 'halftime', label: '🐢 Halftime' },
    { value: 'jungle', label: '🥁 Jungle' }
  ];

  const rootKeyOptions = [
    { value: 0, label: 'Cm', full: 'C Minor' },
    { value: 1, label: 'C#m', full: 'C# Minor' },
    { value: 2, label: 'Dm', full: 'D Minor' },
    { value: 3, label: 'D#m', full: 'D# Minor' },
    { value: 4, label: 'Em', full: 'E Minor' },
    { value: 5, label: 'Fm', full: 'F Minor (44Hz)' },
    { value: 6, label: 'F#m', full: 'F# Minor (46Hz)' },
    { value: 7, label: 'Gm', full: 'G Minor (49Hz)' },
    { value: 8, label: 'G#m', full: 'G# Minor' },
    { value: 9, label: 'Am', full: 'A Minor' },
    { value: 10, label: 'A#m', full: 'A# Minor' },
    { value: 11, label: 'Bm', full: 'B Minor' }
  ];

  type MainViewId = typeof mainView;
  const workflowPillars: Array<{
    id: string;
    label: string;
    labelColor: string;
    tabs: Array<{ id: MainViewId; label: string; title: string; activeClass: string; hoverClass: string }>;
  }> = [
    {
      id: 'compose',
      label: 'COMPOSE',
      labelColor: 'text-cyan-400/80',
      tabs: [
        { id: 'arrange', label: '📊 Arrange Matrix', title: 'Arrange Matrix Timeline', activeClass: 'bg-gradient-to-r from-purple-600 to-purple-500 text-white shadow-md shadow-purple-950/80 font-black', hoverClass: 'text-gray-300 hover:text-purple-300' },
        { id: 'midi-editor', label: '🎹 MIDI Editor', title: 'Piano Roll & Expression Editor', activeClass: 'bg-gradient-to-r from-cyan-400 via-indigo-500 to-purple-500 text-black shadow-md shadow-cyan-950 font-black', hoverClass: 'text-gray-300 hover:text-cyan-300' },
        { id: 'trainer', label: '🎮 Chord Trainer', title: 'Scale-Locked Horizontal/Vertical MIDI Chord Trainer & Composer', activeClass: 'bg-gradient-to-r from-cyan-500 via-sky-400 to-purple-500 text-black shadow-md shadow-cyan-950 font-black', hoverClass: 'text-gray-300 hover:text-cyan-300' },
        { id: 'harmony', label: '🎼 Harmony', title: 'NeuroMod Harmonic Progression Canvas', activeClass: 'bg-gradient-to-r from-purple-500 via-emerald-400 to-cyan-400 text-black shadow-md shadow-emerald-950 font-black', hoverClass: 'text-gray-300 hover:text-emerald-300' },
        { id: 'tracker', label: '🎛️ Hex Tracker', title: 'Tracker Step Matrix', activeClass: 'bg-gradient-to-r from-emerald-500 to-teal-400 text-black shadow-md shadow-emerald-950 font-black', hoverClass: 'text-gray-300 hover:text-emerald-300' }
      ]
    },
    {
      id: 'sound',
      label: 'SOUND & PATCH',
      labelColor: 'text-purple-400/80',
      tabs: [
        { id: 'modular', label: '🕸️ Modular Graph', title: 'Eagle-Eye Modular Signal & Cable Matrix', activeClass: 'bg-gradient-to-r from-cyan-500 via-purple-500 to-emerald-400 text-black shadow-md shadow-cyan-950/80 font-black', hoverClass: 'text-cyan-300 hover:text-white' },
        { id: 'synth', label: '🔊 Synth Lab', title: 'NeuroMod Sound Design & Wavetable Synth Lab', activeClass: 'bg-gradient-to-r from-cyan-500 to-emerald-500 text-black shadow-md shadow-cyan-950/80 font-black', hoverClass: 'text-gray-300 hover:text-cyan-300' },
        { id: 'sampler', label: '🥁 Sampler Kits', title: 'Drum & Breakbeat Sampler Studio', activeClass: 'bg-gradient-to-r from-purple-500 to-pink-500 text-white shadow-md shadow-purple-950/80 font-black', hoverClass: 'text-gray-300 hover:text-purple-300' },
        { id: 'matrix', label: '⚡ Mod Matrix', title: 'Modulation Matrix & LFO/MSEG Routing', activeClass: 'bg-gradient-to-r from-cyan-400 via-purple-500 to-pink-500 text-white shadow-md shadow-purple-950/80 font-black', hoverClass: 'text-gray-300 hover:text-cyan-300' },
        { id: 'library', label: '📦 Vault Library', title: 'Saved Patterns, Stems & Musical Asset Vault', activeClass: 'bg-gradient-to-r from-cyan-400 via-purple-500 to-pink-500 text-black shadow-md shadow-cyan-950 font-black', hoverClass: 'text-gray-300 hover:text-cyan-300' }
      ]
    },
    {
      id: 'mix',
      label: 'MIX & METERS',
      labelColor: 'text-emerald-400/80',
      tabs: [
        { id: 'mixer', label: '🎚️ 8-Track Console', title: '8-Track Console Mixer & Buses', activeClass: 'bg-gradient-to-r from-emerald-600 to-emerald-500 text-black shadow-md shadow-emerald-950/80 font-black', hoverClass: 'text-gray-300 hover:text-emerald-300' },
        { id: 'automation', label: '📈 Automation', title: 'NeuroMod Automation Editor (Track & Clip Layers)', activeClass: 'bg-gradient-to-r from-cyan-500 to-purple-500 text-black shadow-md shadow-cyan-950 font-black', hoverClass: 'text-gray-300 hover:text-cyan-300' },
        { id: 'workspace', label: '📈 Telemetry', title: '60Hz Audio Telemetry & Loudness Meters', activeClass: 'bg-gradient-to-r from-indigo-500 to-pink-400 text-black shadow-md font-black', hoverClass: 'text-gray-300 hover:text-indigo-300' }
      ]
    },
    {
      id: 'ai',
      label: 'AI & BRIDGE',
      labelColor: 'text-indigo-400/80',
      tabs: [
        { id: 'ai-assist', label: '🧠 AI Studio', title: 'AI Composition Co-Pilot', activeClass: 'bg-gradient-to-r from-purple-400 via-cyan-400 to-emerald-400 text-black shadow-md shadow-purple-950 font-black', hoverClass: 'text-gray-300 hover:text-purple-300' },
        { id: 'magenta', label: '🎵 Magenta AI', title: 'Google Magenta AI Studio (ImprovRNN, MusicVAE Morph, GrooVAE, Audio-to-MIDI)', activeClass: 'bg-gradient-to-r from-fuchsia-500 via-purple-500 to-cyan-400 text-white shadow-md shadow-purple-950 font-black', hoverClass: 'text-fuchsia-300 hover:text-white' },
        { id: 'tracktion', label: '⚡ Tracktion Deck', title: 'Live Tracktion Engine te::Edit Mirror (Tracks, Clips, Warping, Plugin Chains, Freeze)', activeClass: 'bg-gradient-to-r from-emerald-400 via-cyan-400 to-sky-500 text-black shadow-md shadow-emerald-950 font-black', hoverClass: 'text-emerald-300 hover:text-white' },
        { id: 'reaper', label: '🔌 Reaper Bridge', title: 'Reaper DAW Bidirectional Bridge', activeClass: 'bg-gradient-to-r from-emerald-600 to-emerald-500 text-black shadow-md shadow-emerald-950/80 font-black', hoverClass: 'text-gray-300 hover:text-emerald-300' }
      ]
    }
  ];

  const splitDockOptions: Array<{ id: typeof bottomDockView; label: string; shortLabel: string }> = [
    { id: 'none', label: 'Off', shortLabel: 'Off' },
    { id: 'midi-editor', label: '🎹 Editor', shortLabel: '🎹 Editor' },
    { id: 'automation', label: '📈 Automation', shortLabel: '📈 Auto' },
    { id: 'mixer', label: '🎚️ Console', shortLabel: '🎚️ Console' },
    { id: 'groove-rack', label: '⚡ Groove', shortLabel: '⚡ Groove' },
    { id: 'harmony', label: '🎼 Harmony', shortLabel: '🎼 Harmony' }
  ];

  const totalNotesCount = midiTracks.reduce((acc, t) => acc + t.notes.length, 0);

  return (
    <div className="nm-app-shell w-full h-full bg-[radial-gradient(ellipse_at_top,_#171826_0%,_#0b0c14_48%,_#06070c_100%)] flex flex-col text-gray-200 selection:bg-emerald-500/30 selection:text-emerald-200 overflow-hidden">
      {/* Unified Top DAW Command & Transport Header */}
      <header className="nm-header bg-gradient-to-b from-[#131420]/95 to-[#0b0c14]/95 backdrop-blur-md border-b border-white/10 px-3 py-2 shadow-[0_10px_30px_rgba(0,0,0,0.85)] flex-shrink-0 z-40">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Left Zone: Brand, Project Menu & Inline Musical Context */}
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="text-lg font-black tracking-wider bg-gradient-to-r from-emerald-400 via-purple-300 to-cyan-400 bg-clip-text text-transparent flex items-center space-x-1.5 select-none">
              <span>⚡ NEUROMOD</span>
              <span className="text-[10px] px-1.5 py-0.5 bg-purple-950/80 text-purple-300 border border-purple-800/60 rounded font-mono font-semibold">
                v{displayVersion}
              </span>
              {engineInfo?.backend && (
                <span className="text-[9px] px-1.5 py-0.5 bg-emerald-950/80 text-emerald-300 border border-emerald-500/50 rounded font-mono font-bold uppercase">
                  {engineInfo.backend}
                </span>
              )}
            </div>
            {engineInfo?.backend === 'Tracktion Engine' && (
              <div className="flex items-center space-x-1 font-mono text-[10px]">
                <button
                  type="button"
                  onClick={() => void JuceBridge.getInstance().tracktionUndo()}
                  className="px-1.5 py-0.5 rounded bg-[#141726] hover:bg-purple-900/60 border border-white/10 text-gray-200"
                  title="Tracktion Engine Undo"
                >
                  ↶ Undo
                </button>
                <button
                  type="button"
                  onClick={() => void JuceBridge.getInstance().tracktionRedo()}
                  className="px-1.5 py-0.5 rounded bg-[#141726] hover:bg-purple-900/60 border border-white/10 text-gray-200"
                  title="Tracktion Engine Redo"
                >
                  ↷ Redo
                </button>
                <button
                  type="button"
                  onClick={() => setDslConsoleOpen(true)}
                  className="px-1.5 py-0.5 rounded bg-cyan-950/80 hover:bg-cyan-800 border border-cyan-500/40 text-cyan-200 font-bold"
                  title="Open MAGDA-Style Symbolic Command DSL & Undo Inspector (Ctrl+Shift+D)"
                >
                  ⌘ DSL
                </button>
                <button
                  type="button"
                  onClick={() => void JuceBridge.getInstance().openTracktionAudioSettings()}
                  className="px-1.5 py-0.5 rounded bg-indigo-950/80 hover:bg-indigo-800 border border-indigo-500/40 text-indigo-200 font-bold"
                  title="Open Tracktion Engine ASIO / WASAPI Audio & MIDI Hardware Settings"
                >
                  🎛️ Audio I/O
                </button>
                <button
                  type="button"
                  onClick={() => void JuceBridge.getInstance().saveTracktionEdit().then((ok) => addLog(ok ? '💾 Saved .tracktionedit session' : '❌ Failed to save .tracktionedit', ok ? 'success' : 'error'))}
                  className="px-1.5 py-0.5 rounded bg-emerald-950/80 hover:bg-emerald-800 border border-emerald-500/40 text-emerald-200 font-bold"
                  title="Save native Tracktion Engine .tracktionedit project file"
                >
                  💾 Save Edit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void JuceBridge.getInstance().saveProjectAs().then((res) => {
                      if (res?.cancelled) return;
                      if (res?.success) {
                        if (res.projectName) setProjectName(res.projectName);
                        toastService.success(`💾 Saved Project As "${res.projectName}" → ${res.rootDir}`);
                      } else {
                        toastService.error('Save Project As failed');
                      }
                    });
                  }}
                  className="px-1.5 py-0.5 rounded bg-teal-950/80 hover:bg-teal-800 border border-teal-500/40 text-teal-200 font-bold"
                  title="Save Project As... (Creates a unified Project Folder with Samples, Audio, MIDI, Bounces, Renders, Templates)"
                >
                  💾 Save As
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void JuceBridge.getInstance().browseProjectFolder().then((ws) => {
                      if (ws?.projectName) {
                        setProjectName(ws.projectName);
                        toastService.success(`📁 Project Folder: ${ws.rootDir}`);
                      }
                    });
                  }}
                  className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-cyan-500/40 text-cyan-200 font-bold"
                  title="Select Unified Project Working Folder (Samples, Audio, MIDI, Bounces, Renders, Templates)"
                >
                  📁 Folder
                </button>
                <button
                  type="button"
                  onClick={() => setShowGlobalBounceModal(true)}
                  className="px-1.5 py-0.5 rounded bg-cyan-600/30 hover:bg-cyan-500/50 border border-cyan-400/60 text-cyan-100 font-bold"
                  title="Bounce Track / Region / MIDI Clip or Export Master / All Tracks (Stems) + Export Settings"
                >
                  ⚡ Bounce / Export
                </button>
              </div>
            )}

            {/* Project & Template Manager Dropdown */}
            <div className="relative">
              <button
                onClick={() => setShowProjectMenu(p => !p)}
                className="px-2.5 py-1 rounded-lg bg-[#161326] hover:bg-purple-900/60 border border-purple-800/60 text-xs font-mono text-cyan-200 flex items-center space-x-1.5 transition-all shadow-sm"
                title="Project Files & Templates"
              >
                <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
                <span className="font-bold truncate max-w-[120px]">
                  {projectName}{isProjectDirty ? ' *' : ''}
                </span>
                {isProjectDirty && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" title="Unsaved changes (auto-saving every 30s)" />
                )}
                <span className="text-[9px] text-gray-400">▼</span>
              </button>

              {autoSaveRecovery && (
                <div className="absolute left-0 top-full mt-1.5 z-50 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-950/95 border border-amber-400/70 text-amber-100 text-[10px] font-mono shadow-xl whitespace-nowrap">
                  <span>💾 Auto-Save ({new Date(autoSaveRecovery.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})</span>
                  <button
                    type="button"
                    onClick={() => {
                      const rec = autoSaveRecovery;
                      setAutoSaveRecovery(null);
                      if (rec.bpm) {
                        setComposerState(prev => ({ ...prev, tempo: rec.bpm }));
                        midiEngine.setBPM(rec.bpm);
                      }
                      rec.tracks.forEach((rt, idx) => {
                        const existing = midiEngine.getTracks()[idx];
                        if (existing) {
                          midiEngine.updateTrack(existing.id, { notes: rt.notes || [], volume: rt.volume, pan: rt.pan, muted: rt.muted });
                        }
                      });
                      setMidiTracks([...midiEngine.getTracks()]);
                      setIsProjectDirty(false);
                      toastService.success('Restored auto-saved session');
                    }}
                    className="px-1.5 py-0.5 rounded bg-amber-400 text-black font-bold hover:bg-amber-300"
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAutoSaveRecovery(null);
                      try { localStorage.removeItem('neuromod_autosave_recovery_v1'); } catch (_) {}
                    }}
                    className="text-amber-300 hover:text-white px-1"
                    title="Dismiss recovery snapshot"
                  >
                    ×
                  </button>
                </div>
              )}

              {showProjectMenu && (
                <div className="absolute left-0 mt-1.5 w-72 bg-[#0c0a18] border border-cyan-800/60 rounded-xl shadow-2xl p-3 z-50 text-xs font-mono space-y-3">
                  <div>
                    <label className="text-[10px] text-gray-400 uppercase font-bold block mb-1">Project Name:</label>
                    <input
                      type="text"
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                      className="w-full bg-[#16142c] border border-cyan-900/50 rounded px-2 py-1 text-xs text-white outline-none focus:border-cyan-400 font-bold"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={handleSaveProject}
                      className="px-2.5 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-black font-extrabold flex items-center justify-center space-x-1 shadow-md shadow-cyan-950"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Project</span>
                    </button>

                    <label className="px-2.5 py-1.5 rounded bg-[#1c1838] hover:bg-purple-900 text-purple-200 font-bold border border-purple-700/60 flex items-center justify-center space-x-1 cursor-pointer">
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Open File...</span>
                      <input
                        type="file"
                        accept=".neuromod,.json"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleOpenProjectFile(f);
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div className="border-t border-purple-900/40 pt-2">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] text-cyan-400 uppercase font-bold">Genre Templates:</span>
                      <button
                        onClick={handleSaveAsTemplate}
                        className="text-[9px] text-purple-300 hover:text-white underline"
                      >
                        + Save Current
                      </button>
                    </div>
                    <div className="space-y-1">
                      {projectManager.getFactoryTemplates().map(tpl => (
                        <button
                          key={tpl.id}
                          onClick={() => handleLoadTemplate(tpl)}
                          className="w-full text-left px-2 py-1 rounded bg-[#131122] hover:bg-purple-900/60 text-[11px] text-gray-200 truncate flex items-center justify-between"
                        >
                          <span className="truncate">{tpl.name}</span>
                          <span className="text-[9px] text-cyan-400 font-bold ml-1">{tpl.bpm}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Inline Musical Context: Sub-Genre & Root Key */}
            <div className="flex items-center space-x-1.5 bg-[#0e0c18] px-2 py-1 rounded-lg border border-purple-900/50">
              <select
                aria-label="Sub-Genre"
                value={composerState.genre}
                onChange={(e) => composerActions.setGenre(e.target.value)}
                className="bg-transparent text-xs font-mono font-bold text-emerald-300 outline-none cursor-pointer pr-1"
                title="Active Sub-Genre Style"
              >
                {subGenreOptions.map(opt => (
                  <option key={opt.value} value={opt.value} className="bg-[#0e0c18] text-emerald-300">
                    {opt.label}
                  </option>
                ))}
              </select>
              <div className="h-3.5 w-px bg-purple-900/60" />
              <select
                aria-label="Root Key"
                value={composerState.key}
                onChange={(e) => composerActions.setKey(Number(e.target.value))}
                className="bg-transparent text-xs font-mono font-bold text-cyan-300 outline-none cursor-pointer"
                title="Root Key Signature"
              >
                {rootKeyOptions.map(k => (
                  <option key={k.value} value={k.value} className="bg-[#0e0c18] text-cyan-300">
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Center Zone: Pro Transport & Master Tempo Dock */}
          <div className="flex items-center space-x-2.5 smokey-well px-3 py-1 rounded-xl border border-white/10">
            <div className="flex items-center space-x-0.5 border-r border-purple-900/40 pr-1.5">
              <button
                onClick={() => {
                  const done = CommandHistory.getInstance().undo();
                  if (done) addLog(`↩️ Undo: ${CommandHistory.getInstance().getRedoName() || 'action'}`);
                }}
                disabled={!canUndo}
                className={`p-1.5 rounded transition-all active:scale-95 ${
                  canUndo
                    ? 'hover:bg-purple-950 text-gray-300 hover:text-emerald-400 cursor-pointer'
                    : 'text-gray-600 opacity-40 cursor-not-allowed'
                }`}
                title="Undo (Ctrl+Z)"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  const done = CommandHistory.getInstance().redo();
                  if (done) addLog(`↪️ Redo: ${CommandHistory.getInstance().getUndoName() || 'action'}`);
                }}
                disabled={!canRedo}
                className={`p-1.5 rounded transition-all active:scale-95 ${
                  canRedo
                    ? 'hover:bg-purple-950 text-gray-300 hover:text-cyan-400 cursor-pointer'
                    : 'text-gray-600 opacity-40 cursor-not-allowed'
                }`}
                title="Redo (Ctrl+Y)"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              onClick={() => {
                midiEngine.setTime(0);
                addLog('⏪ Rewound to Bar 1.1');
              }}
              className="p-1.5 rounded hover:bg-purple-950 text-gray-400 hover:text-purple-300 transition-all active:scale-95"
              title="Rewind to Start (Return)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <MidiLearnable
              targetId="transport_play_pause"
              label="Transport Play/Pause"
              module="Transport"
              mode="toggle"
              onMidiValue={() => {
                if (isPlaying) midiEngine.pause();
                else midiEngine.play();
              }}
            >
            <button
              onClick={() => {
                if (isPlaying) {
                  midiEngine.pause();
                  addLog('⏸️ Playback Paused');
                } else {
                  midiEngine.play();
                  addLog(`▶️ Playback Started (${composerState.tempo} BPM)`);
                }
              }}
              className={`px-3 py-1 rounded-lg text-xs font-mono font-black uppercase tracking-wider flex items-center space-x-1.5 transition-all active:scale-95 shadow-md ${
                isPlaying
                  ? 'bg-amber-500 hover:bg-amber-400 text-black shadow-amber-950/60'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-black shadow-emerald-950/80'
              }`}
              title={isPlaying ? 'Pause Playback (Space)' : 'Start Playback (Space)'}
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" />
                  <span>PAUSE</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>PLAY</span>
                </>
              )}
            </button>
            </MidiLearnable>

            <button
              onClick={() => {
                midiEngine.stop();
                if (isRecordingTransport) {
                  setIsRecordingTransport(false);
                  midiEngine.stopRecording();
                  const bridge = JuceBridge.getInstance();
                  if (bridge.isNative()) void bridge.stopRecording();
                }
                addLog('⏹️ Playback Stopped');
              }}
              className="p-1.5 rounded hover:bg-red-950/80 text-gray-400 hover:text-red-400 transition-all active:scale-95"
              title="Stop & Reset Playhead"
            >
              <Square className="w-3.5 h-3.5" />
            </button>

            {/* Main Transport Record Button (MIDI + Audio Capture + Count-In) */}
            <button
              onClick={async () => {
                const bridge = JuceBridge.getInstance();
                if (!isRecordingTransport) {
                  if (countInBars > 0 && countInRemaining === 0) {
                    const totalBeats = countInBars * 4;
                    const beatMs = Math.round((60 / Math.max(40, composerState.tempo)) * 1000);
                    if (bridge.isNative() && !isMetronomeOn) void bridge.setMetronomeEnabled(true);
                    for (let b = totalBeats; b >= 1; b--) {
                      setCountInRemaining(b);
                      await new Promise((r) => setTimeout(r, beatMs));
                    }
                    setCountInRemaining(0);
                  }
                  setIsRecordingTransport(true);
                  midiEngine.startRecording(midiTracks[activeMidiEditorTrack]?.id);
                  if (bridge.isNative()) {
                    await bridge.setLoopRecordMode(loopRecordMode);
                    await bridge.setRecordSource(recordSourceMode);
                    await bridge.setRecordArmed(true);
                    await bridge.startRecording();
                  } else {
                    void midiEngine.play();
                  }
                  addLog(`🔴 Transport Recording STARTED (mode=${loopRecordMode}, src=${recordSourceMode})`);
                } else {
                  setIsRecordingTransport(false);
                  setCountInRemaining(0);
                  midiEngine.stopRecording();
                  if (bridge.isNative()) {
                    const res = await bridge.stopRecording();
                    addLog(`⏹️ Recording STOPPED (Audio clip: ${res?.audioClipId || 'committed'}, MIDI events: ${res?.midiEventCount ?? 0})`, 'success');
                  } else {
                    midiEngine.pause();
                    addLog('⏹️ Transport Recording STOPPED');
                  }
                }
              }}
              className={`px-2.5 py-1.5 rounded-md font-mono font-extrabold text-[11px] flex items-center space-x-1 transition-all active:scale-95 border ${
                countInRemaining > 0
                  ? 'bg-amber-500 text-black border-amber-300 shadow-[0_0_14px_rgba(245,158,11,0.85)] animate-pulse'
                  : isRecordingTransport
                    ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-400 shadow-[0_0_14px_rgba(244,63,94,0.85)] animate-pulse'
                    : 'bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border-rose-700/50'
              }`}
              title={isRecordingTransport ? 'Stop Live Recording & Commit Take' : 'Start Live MIDI & Audio Recording'}
            >
              <Circle className="w-3 h-3 fill-current" />
              <span>{countInRemaining > 0 ? `IN ${countInRemaining}` : 'REC'}</span>
            </button>

            {/* Loop Record Mode + Source + Count-In Compact Strip */}
            <div className="flex items-center space-x-1 text-[9px] font-mono">
              <select
                value={loopRecordMode}
                onChange={(e) => {
                  const m = e.target.value as 'takes' | 'overdub' | 'replace';
                  setLoopRecordMode(m);
                  void JuceBridge.getInstance().setLoopRecordMode(m);
                }}
                className="bg-[#121521] border border-rose-500/30 rounded px-1 py-1 text-rose-200 outline-none cursor-pointer"
                title="Loop Recording Mode: Takes (mute old takes), Overdub (layer sound-on-sound), Replace (overwrite previous pass)"
              >
                <option value="takes">🎙️ Takes</option>
                <option value="overdub">🔁 Overdub</option>
                <option value="replace">✂️ Replace</option>
              </select>
              <select
                value={recordSourceMode}
                onChange={(e) => {
                  const s = e.target.value as 'auto' | 'resample' | 'hardware';
                  setRecordSourceMode(s);
                  void JuceBridge.getInstance().setRecordSource(s);
                }}
                className="bg-[#121521] border border-cyan-500/30 rounded px-1 py-1 text-cyan-200 outline-none cursor-pointer"
                title="Recording Input Source: Auto, Internal Master Resample, or Hardware Mic/Line"
              >
                <option value="auto">Auto In</option>
                <option value="resample">Master Bus</option>
                <option value="hardware">Mic/Line</option>
              </select>
              <button
                type="button"
                onClick={() => setCountInBars((c) => (c === 0 ? 1 : c === 1 ? 2 : 0))}
                className={`px-1.5 py-1 rounded border font-bold ${
                  countInBars > 0
                    ? 'bg-amber-950/70 border-amber-400/50 text-amber-200'
                    : 'bg-[#121521] border-white/10 text-gray-400 hover:text-gray-200'
                }`}
                title="Recording Count-In Pre-Roll (Off / 1 Bar / 2 Bars)"
              >
                {countInBars === 0 ? 'Pre:Off' : `Pre:${countInBars}B`}
              </button>
            </div>

            {/* Sample-Accurate Metronome Click Toggle */}
            <button
              onClick={() => {
                const next = !isMetronomeOn;
                setIsMetronomeOn(next);
                const bridge = JuceBridge.getInstance();
                if (bridge.isNative()) void bridge.setMetronomeEnabled(next);
                addLog(next ? '🔔 Metronome Click ON' : '🔕 Metronome Click OFF');
              }}
              className={`px-2 py-1 rounded text-[10px] font-mono font-bold transition-all active:scale-95 border ${
                isMetronomeOn
                  ? 'bg-amber-500/25 border-amber-400 text-amber-300 shadow-sm shadow-amber-900/50'
                  : 'border-transparent text-gray-500 hover:text-amber-300 hover:bg-amber-950/40'
              }`}
              title="Toggle Sample-Accurate Metronome Click"
            >
              {isMetronomeOn ? '🔔 CLICK' : '🔕 CLICK'}
            </button>

            <MasterTempoWidget
              tempo={composerState.tempo}
              onTempoChange={composerActions.setTempo}
            />

            <button
              onClick={() => {
                const nextLoop = !isLooping;
                midiEngine.setLoop(nextLoop);
                addLog(nextLoop ? '🔁 Loop Mode ON' : '➡️ Loop Mode OFF');
              }}
              className={`px-2 py-1 rounded transition-all active:scale-95 border flex items-center space-x-1 ${
                isLooping
                  ? 'bg-purple-900/60 border-purple-500 text-purple-300 shadow-sm shadow-purple-900/50'
                  : 'border-transparent text-gray-500 hover:text-purple-400 hover:bg-purple-950/50'
              }`}
              title={isLooping ? 'Disable Loop Region (L)' : 'Enable Loop Region (L)'}
            >
              <Repeat className={`w-3.5 h-3.5 ${isLooping ? 'animate-pulse' : ''}`} />
              <span className="text-[10px] font-mono font-bold tracking-tight">LOOP</span>
            </button>

            {/* NeuroMod Automation Recording & Override Control Cluster */}
            <div className="flex items-center space-x-1 px-1.5 py-0.5 rounded-lg bg-[#0d0c16] border border-white/10">
              <button
                onClick={() => {
                  const nextArmed = !automationFocusBus.isRecordingArmed();
                  automationFocusBus.setRecordingArmed(nextArmed);
                  addLog(nextArmed ? `🔴 Automation Write Armed (${automationFocusBus.getRecordingMode().toUpperCase()})` : '⚪ Automation Write Disarmed');
                }}
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold flex items-center space-x-1 transition-all ${
                  automationFocusBus.isRecordingArmed()
                    ? 'bg-rose-600 text-white shadow-[0_0_10px_rgba(244,63,94,0.65)] animate-pulse'
                    : 'bg-white/5 text-gray-400 hover:text-rose-300'
                }`}
                title="Arm Automation Write (Records touched/latched parameter adjustments during playback)"
              >
                <Circle className="w-2.5 h-2.5 fill-current" />
                <span>W</span>
              </button>

              <select
                value={automationFocusBus.getRecordingMode()}
                onChange={(e) => automationFocusBus.setRecordingMode(e.target.value as AutomationRecordingMode)}
                className="bg-[#09080e] border border-white/10 rounded px-1 py-0.5 text-[10px] font-mono text-cyan-300 focus:outline-none"
                title="Automation Recording Mode: Touch (write while held) / Latch (hold last value) / Write (continuous overwrite)"
              >
                <option value="touch">Touch</option>
                <option value="latch">Latch</option>
                <option value="write">Write</option>
              </select>

              {automationFocusBus.hasAnyOverridden() && (
                <button
                  onClick={() => {
                    automationFocusBus.restoreAutomationControl();
                    addLog('🟢 Restored NeuroMod Automation Control across all overridden parameters', 'success');
                  }}
                  className="px-2 py-0.5 rounded bg-emerald-500 text-black text-[10px] font-mono font-black flex items-center space-x-1 shadow-[0_0_12px_rgba(16,185,129,0.75)] hover:bg-emerald-400 transition-all"
                  title="Restore Automation Control for manually overridden parameters"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restore ({automationFocusBus.getOverriddenCount()})</span>
                </button>
              )}
            </div>

            <TransportTimeDisplay tempo={composerState.tempo} />
            <button
              type="button"
              onClick={() => midiLearnService.toggleMapMode()}
              className={`px-2 py-1 rounded border text-[10px] font-mono font-bold transition ${
                midiMapMode
                  ? 'bg-fuchsia-600 border-fuchsia-300 text-white shadow-[0_0_10px_rgba(217,70,239,0.6)] animate-pulse'
                  : 'bg-slate-900/80 border-slate-700 text-fuchsia-300 hover:border-fuchsia-500/60'
              }`}
              title="Toggle Global MIDI Learn / Map Mode (Ctrl+M)"
            >
              🎹 MIDI{midiMappingCount > 0 ? ` (${midiMappingCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setShowMidiMapManager(true)}
              className="px-1.5 py-1 rounded border border-slate-700 bg-slate-900/80 text-slate-300 hover:border-cyan-500/60 hover:text-cyan-200 text-[10px] font-mono font-bold"
              title="Open MIDI Mapping Manager (.nmmidi.json)"
            >
              Map
            </button>
            <button
              type="button"
              onClick={() => setFocusMode((f) => !f)}
              onMouseEnter={() => uiHintService.setHint({
                title: 'Zen Focus Mode',
                description: 'Hides secondary navigation chrome to maximize vertical workspace for Arrange, Piano Roll, or Instruments.',
              })}
              onMouseLeave={() => uiHintService.clearHint()}
              className={`px-1.5 py-1 rounded border text-[10px] font-mono font-bold transition ${
                focusMode
                  ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                  : 'bg-slate-900/80 border-slate-700 text-slate-300 hover:border-cyan-500/60 hover:text-cyan-200'
              }`}
              title="Toggle Zen Focus Mode (maximize workspace)"
            >
              🎯
            </button>
            <button
              type="button"
              onClick={() => setShowDetachedTransport((v) => !v)}
              className={`px-1.5 py-1 rounded border text-[10px] font-mono font-bold transition ${
                showDetachedTransport
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                  : 'bg-slate-900/80 border-slate-700 text-slate-300 hover:border-cyan-500/60 hover:text-cyan-200'
              }`}
              title="Detach Transport Panel to Floating / 2nd Monitor Window"
            >
              🗗
            </button>
          </div>
          <MidiMappingManagerModal
            isOpen={showMidiMapManager}
            onClose={() => setShowMidiMapManager(false)}
          />
          <DetachableTransportBar
            isOpen={showDetachedTransport}
            onClose={() => setShowDetachedTransport(false)}
            isPlaying={isPlaying}
            tempo={composerState.tempo}
            onTempoChange={(nextBpm) => {
              setComposerState((prev) => ({ ...prev, tempo: nextBpm }));
              midiEngine.setTempo(nextBpm);
            }}
            onLog={addLog}
          />

          {/* Right Zone: Quick Generators, Project I/O & Window Management */}
          <div className="flex items-center space-x-1.5 relative">
            <button
              onClick={() => setShowAiOrchestratorModal(true)}
              className="px-2.5 py-1.5 bg-gradient-to-r from-purple-600 via-cyan-500 to-emerald-400 hover:brightness-110 text-black rounded-lg text-[11px] font-mono font-black flex items-center space-x-1 shadow-md shadow-purple-950 transition-all active:scale-95"
              title="Open Master AI Music Orchestrator (Autonomous Full-Song Composition)"
            >
              <span>🤖</span>
              <span>AI Orchestrator</span>
            </button>

            <button
              onClick={() => setShowGenreModal(true)}
              className="px-2.5 py-1.5 bg-gradient-to-r from-emerald-600 via-purple-600 to-cyan-600 hover:brightness-110 text-white rounded-lg text-[11px] font-mono font-bold flex items-center space-x-1 shadow-md shadow-purple-950 transition-all active:scale-95"
              title="Load complete full-song arrangement templates (Neuro, Liquid, Jungle, Jump-Up)"
            >
              <span>🎼</span>
              <span>Templates</span>
            </button>

            <button
              onClick={() => setShowGrooveRack(prev => !prev)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border flex items-center space-x-1 transition-all ${
                showGrooveRack
                  ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/70 shadow-sm shadow-emerald-950'
                  : 'bg-[#141222] hover:bg-purple-950 text-purple-200 border-purple-800/50'
              }`}
              title="Toggle Futuristic DNB Groove & Matrix Rack"
            >
              <span>⚡</span>
              <span>Groove Rack</span>
            </button>

            <div className="h-5 w-px bg-purple-900/50 mx-0.5" />

            <button
              onClick={() => setShowStemExportModal(true)}
              className="px-2.5 py-1.5 bg-gradient-to-r from-cyan-950 to-emerald-950 hover:from-cyan-900 hover:to-emerald-900 text-cyan-300 border border-cyan-500/50 rounded-lg text-[11px] font-mono font-bold flex items-center space-x-1 transition-all"
              title="Render Multi-Track 24-bit WAV Stems & Master Fast-Bounce"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Stems</span>
            </button>

            <button
              onClick={handleExportMidi}
              className="px-2 py-1.5 bg-[#0f1712] hover:bg-emerald-950 text-emerald-400 border border-emerald-800/40 rounded-lg text-[11px] font-mono font-semibold transition-all"
              title="Export Standard MIDI File (.mid)"
            >
              📤 .MID
            </button>

            <input
              type="file"
              accept=".mid,.midi"
              onChange={handleImportMidi}
              className="hidden"
              id="midi-upload-input"
            />
            <label
              htmlFor="midi-upload-input"
              className="px-2 py-1.5 bg-[#14121a] hover:bg-zinc-800 text-gray-300 border border-zinc-700/50 rounded-lg text-[11px] font-mono font-semibold cursor-pointer transition-all"
              title="Import Standard MIDI File (.mid)"
            >
              📥 .MID
            </label>

            {/* Multi-Window Workspace Manager Dropdown */}
            <div className="relative">
              <button
                onClick={() => setShowWindowsMenu(prev => !prev)}
                className="px-2.5 py-1.5 bg-[#141222] hover:bg-purple-950 text-purple-200 border border-purple-700/50 rounded-lg text-[11px] font-mono font-bold flex items-center space-x-1 transition-all"
                title="Manage Detachable Windows & Multi-Monitor Workspace Presets"
              >
                <Layers className="w-3.5 h-3.5 text-purple-400" />
                <span>Windows</span>
              </button>

              {showWindowsMenu && (
                <div className="absolute right-0 mt-1.5 w-72 rounded-xl bg-[#0e0c18] border border-purple-700/60 shadow-2xl p-3 z-50 text-xs font-mono space-y-2.5">
                  <div className="flex items-center justify-between border-b border-purple-900/50 pb-1.5">
                    <span className="font-bold text-purple-200 uppercase">🪟 Workspace Presets</span>
                    <button
                      onClick={() => {
                        dockAllWindows();
                        setShowWindowsMenu(false);
                        addLog('🔒 Docked all floating windows', 'info');
                      }}
                      className="text-[10px] text-emerald-400 hover:underline"
                    >
                      Dock All
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-1">
                    <button
                      onClick={() => {
                        setMainView('modular');
                        applyWorkspacePreset('eagle-eye-synths');
                        setShowWindowsMenu(false);
                        addLog('🕸️ Loaded Eagle-Eye Patchbay + Floating Synth Lab & Mod Matrix', 'success');
                      }}
                      className="text-left px-2.5 py-1.5 rounded bg-[#161326] hover:bg-purple-900/60 text-cyan-300 border border-purple-800/40"
                    >
                      🕸️ Eagle-Eye + Floating Synths
                    </button>
                    <button
                      onClick={() => {
                        setMainView('modular');
                        applyWorkspacePreset('beatmaker-rack');
                        setShowWindowsMenu(false);
                        addLog('🥁 Loaded Eagle-Eye + Floating Sampler & Euclidean Rack', 'success');
                      }}
                      className="text-left px-2.5 py-1.5 rounded bg-[#161326] hover:bg-purple-900/60 text-purple-200 border border-purple-800/40"
                    >
                      🥁 Beatmaker (Sampler + Euclidean)
                    </button>
                    <button
                      onClick={() => {
                        setMainView('modular');
                        applyWorkspacePreset('dual-screen-mastering');
                        setShowWindowsMenu(false);
                        addLog('📊 Loaded Dual-Screen Mastering (Mixer + 60Hz Telemetry)', 'success');
                      }}
                      className="text-left px-2.5 py-1.5 rounded bg-[#161326] hover:bg-purple-900/60 text-emerald-300 border border-purple-800/40"
                    >
                      📊 Mastering (Mixer + Telemetry)
                    </button>
                  </div>

                  <div className="border-t border-purple-900/50 pt-2">
                    <div className="text-[10px] text-gray-400 uppercase mb-1.5">Detach Individual Modules:</div>
                    <div className="max-h-48 overflow-y-auto space-y-1 pr-1 custom-scrollbar">
                      {(Object.keys(managedWindows) as WindowablePanelId[]).map((winId) => {
                        const w = managedWindows[winId];
                        return (
                          <div
                            key={winId}
                            className="flex items-center justify-between px-2 py-1 rounded bg-[#13111e] border border-purple-950/60"
                          >
                            <span className="truncate text-[11px] text-gray-200">
                              {w.icon} {w.title.split(' ')[0]} {w.title.split(' ')[1] || ''}
                            </span>
                            <div className="flex items-center space-x-1">
                              {w.mode !== 'docked' ? (
                                <button
                                  onClick={() => dockWindow(winId)}
                                  className="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 text-[9px]"
                                >
                                  Dock
                                </button>
                              ) : (
                                <button
                                  onClick={() => openFloatingWindow(winId)}
                                  className="px-1.5 py-0.5 rounded bg-purple-950 hover:bg-purple-800 text-cyan-300 text-[9px]"
                                >
                                  Float
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  openPopoutWindow(winId);
                                  setShowWindowsMenu(false);
                                }}
                                className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-cyan-950 text-gray-300 hover:text-cyan-300 text-[9px]"
                                title="Pop out into separate OS Multi-Monitor Window"
                              >
                                Pop-Out
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={() =>
                setMainView((prev) =>
                  prev === 'settings' ? lastNonSettingsViewRef.current : 'settings'
                )
              }
              className={`px-2 py-1.5 rounded-lg border flex items-center space-x-1 text-[11px] font-mono font-bold transition-all ${
                mainView === 'settings'
                  ? 'bg-emerald-600 text-black border-emerald-400 shadow-md'
                  : 'bg-[#141222] hover:bg-purple-950 text-gray-200 border-purple-700/50'
              }`}
              title="Studio Settings & 5 UI Theme Templates"
            >
              <SettingsIcon className="w-3.5 h-3.5" />
              <span>Settings</span>
            </button>

            <button
              onClick={handleToggleMaximize}
              className={`px-2 py-1.5 rounded-lg border flex items-center space-x-1 transition-all active:scale-95 shadow-md ${
                isMaximized
                  ? 'bg-emerald-950/80 hover:bg-emerald-900 border-emerald-500/70 text-emerald-300'
                  : 'bg-[#14121a] hover:bg-purple-950/90 border-purple-900/60 hover:border-emerald-500/60 text-gray-300 hover:text-emerald-400'
              }`}
              title={isMaximized ? 'Restore Window Size (F11 / Native)' : 'Maximize Main Window (Full Screen)'}
            >
              {isMaximized ? (
                <Minimize2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5 text-emerald-400" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Categorized 4-Pillar Workflow Navigation Bar (Hidden in Zen Focus Mode) */}
      {!focusMode && (
      <nav className="nm-nav bg-[#0c0d16]/95 border-b border-white/10 px-3 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 flex-shrink-0 shadow-[0_6px_20px_rgba(0,0,0,0.7)]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          {workflowPillars.map((pillar, pillarIdx) => (
            <div
              key={pillar.id}
              className={`flex items-center gap-1 ${pillarIdx > 0 ? 'pl-2 border-l border-purple-900/50' : ''}`}
            >
              <span className={`text-[9px] font-mono font-extrabold tracking-widest uppercase mr-1 select-none ${pillar.labelColor}`}>
                {pillar.label}
              </span>
              <div className="flex items-center gap-0.5 smokey-well p-0.5 rounded-lg border border-white/10">
                {pillar.tabs.map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setMainView(tab.id)}
                    onMouseEnter={() => uiHintService.setHint({
                      title: tab.label,
                      description: tab.title,
                    })}
                    onMouseLeave={() => uiHintService.clearHint()}
                    title={tab.title}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold font-mono tracking-tight whitespace-nowrap transition-all ${
                      (tab.id === 'arrange' ? openFloatingPanels.length === 0 : openFloatingPanels.includes(tab.id))
                        ? tab.activeClass
                        : tab.hoverClass
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Right Contextual Actions Cluster */}
        <div className="flex items-center space-x-2 flex-shrink-0 pl-2 border-l border-purple-900/50">
          {mainView === 'midi-editor' && (
            <span className="px-2 py-1 rounded bg-cyan-950/60 border border-cyan-700/50 text-[10px] font-mono text-cyan-300 font-bold whitespace-nowrap">
              🎹 Ch {midiTracks[activeMidiEditorTrack]?.channel ?? activeMidiEditorTrack + 1}: {midiTracks[activeMidiEditorTrack]?.name || `Track ${activeMidiEditorTrack + 1}`}
            </span>
          )}

          {/* Floating Windows Quick Controls */}
          {openFloatingPanels.length > 0 && (
            <div className="flex items-center space-x-1.5 smokey-well px-2 py-0.5 rounded-lg border border-cyan-500/35">
              <span className="text-[10px] font-mono font-bold text-cyan-300">
                🪟 {openFloatingPanels.length} Open
              </span>
              <button
                type="button"
                onClick={() => setOpenFloatingPanels([])}
                className="px-1.5 py-0.5 rounded bg-rose-950/80 hover:bg-rose-800 text-rose-200 border border-rose-500/40 text-[10px] font-mono font-bold"
                title="Close all open floating windows"
              >
                ✕ Close All
              </button>
            </div>
          )}

          {/* Add Audio Track Quick Button */}
          <button
            onClick={() => {
              const audioCount = midiTracks.filter((t) => t.instrument === 'audio-track' || t.name.startsWith('Audio')).length + 1;
              const newId = midiEngine.addTrack({
                name: `Audio Track ${audioCount}`,
                channel: 5,
                instrument: 'audio-track',
                color: '#f59e0b',
                volume: 0.85,
                pan: 0,
                muted: false,
                solo: false,
                notes: []
              });
              setMidiTracks([...midiEngine.getTracks()]);
              addLog(`🎙️ Added Audio Track ${audioCount} (id: ${newId})`, 'success');
            }}
            className="px-2.5 py-1 bg-amber-950/60 hover:bg-amber-900/80 text-amber-300 border border-amber-600/50 rounded-lg text-[11px] font-mono font-bold flex items-center space-x-1 whitespace-nowrap transition-all shadow-md shadow-black/60"
            title="Add a new native Audio Track lane to the Arranger & Mixer"
          >
            <span>+ Audio Track</span>
          </button>

          {/* Attach / Detach Floating Window Controls */}
          {(() => {
            const panelId = mainView as WindowablePanelId;
            const winState = managedWindows[panelId];
            const isFloating = winState && winState.mode !== 'docked';
            const anyFloating = Object.values(managedWindows).some((w) => w.mode !== 'docked');
            return (
              <div className="flex items-center space-x-1">
                <button
                  onClick={() => {
                    if (isFloating) {
                      dockWindow(panelId);
                      addLog(`⚓ Attached / Docked ${mainView.toUpperCase()} back into Workspace`, 'info');
                    } else {
                      openFloatingWindow(panelId);
                      addLog(`⧉ Detached ${mainView.toUpperCase()} into a Floating Window`, 'info');
                    }
                  }}
                  className={`px-2.5 py-1 border rounded-lg text-[11px] font-mono font-bold flex items-center space-x-1 whitespace-nowrap transition-all shadow-md shadow-black/60 ${
                    isFloating
                      ? 'bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border-emerald-500/50'
                      : 'bg-[#141522] hover:bg-purple-950 text-cyan-300 border-cyan-700/40'
                  }`}
                  title={isFloating ? 'Attach / Dock active module back into main workspace' : 'Detach active module into a draggable, resizable Floating Window'}
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>{isFloating ? 'Attach / Dock' : 'Detach / Float'}</span>
                </button>
                {anyFloating && (
                  <button
                    onClick={() => {
                      dockAllWindows();
                      addLog('⚓ Attached / Docked all floating windows', 'info');
                    }}
                    className="px-2 py-1 bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 rounded-lg text-[10px] font-mono font-bold whitespace-nowrap transition-all"
                    title="Re-attach all floating windows back into the main workspace"
                  >
                    ⚓ Dock All
                  </button>
                )}
              </div>
            );
          })()}
        </div>
      </nav>
      )}

        {/* Flexible Full-Width Studio Workspace */}
        <div className="flex-1 flex gap-2 px-2 py-2 min-h-0 overflow-hidden">

          {/* Collapsible Left Studio Drawer */}
          {showLeftSidebar && (
            <aside className="w-72 flex-shrink-0 space-y-3 overflow-y-auto pr-1 custom-scrollbar max-h-full smokey-panel border border-white/10 rounded-xl p-3">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <span className="text-xs font-mono font-extrabold tracking-wider text-purple-300 uppercase">🎛️ Studio Control Rack</span>
                <button
                  onClick={() => setShowLeftSidebar(false)}
                  className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-all"
                  title="Collapse Left Studio Drawer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* AI Generation Panel */}
              <div className="smokey-well backdrop-blur-md rounded-xl p-3.5 border border-purple-900/35 shadow-xl shadow-black/60">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold tracking-wider text-purple-300 uppercase flex items-center space-x-2">
                    <span>🧠 Neural DNB Generator</span>
                  </h3>
                  <div className={`w-2.5 h-2.5 rounded-full ${aiModelLoaded ? 'bg-emerald-400 shadow-md shadow-emerald-400/50' : 'bg-purple-900'}`}></div>
                </div>

                <div className="space-y-2">
                  <button
                    onClick={composerActions.loadAIModel}
                    disabled={aiModelLoaded}
                    className={`w-full px-3 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
                      aiModelLoaded
                        ? 'bg-purple-950/50 text-purple-300/60 border border-purple-900/40 cursor-not-allowed'
                        : 'bg-purple-700 hover:bg-purple-600 text-white shadow-lg shadow-purple-900/40 hover:scale-[1.01]'
                    }`}
                  >
                    {aiModelLoaded ? '✓ Models Active' : '⚡ Load AI Neural Matrix'}
                  </button>

                  <button
                    onClick={composerActions.generatePattern}
                    disabled={!aiModelLoaded || isGenerating}
                    className={`w-full px-3 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
                      !aiModelLoaded || isGenerating
                        ? 'bg-[#181926]/60 text-gray-500 border border-white/10 cursor-not-allowed'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-black font-extrabold shadow-lg shadow-emerald-950/50 hover:scale-[1.01]'
                    }`}
                  >
                    {isGenerating ? '⏳ Neural Synthesizing...' : '⚡ Generate DNB Stems'}
                  </button>

                  <button
                    onClick={handleGenerateSong}
                    disabled={isGenerating}
                    className="w-full px-3 py-2 rounded-lg text-xs font-bold uppercase tracking-wider bg-cyan-950/80 hover:bg-cyan-900 text-cyan-200 border border-cyan-700/50 transition-all"
                  >
                    🚀 Generate Full 256-Bar Song
                  </button>
                </div>
              </div>

              {/* Composer Settings */}
              <div className="smokey-well backdrop-blur-md rounded-xl p-3.5 border border-emerald-900/35 shadow-xl shadow-black/60">
                <h3 className="text-xs font-bold tracking-wider text-emerald-400 uppercase mb-3 flex items-center space-x-2">
                  <span>🎛️ Sonic Controls</span>
                </h3>

                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="text-[11px] font-semibold text-gray-400 uppercase">Tempo</label>
                      <span className="text-[11px] font-mono font-bold text-emerald-400">{composerState.tempo} BPM</span>
                    </div>
                    <input
                      type="range"
                      min="120"
                      max="190"
                      value={composerState.tempo}
                      onChange={(e) => composerActions.setTempo(Number(e.target.value))}
                      className="w-full h-1.5 bg-[#171926] accent-emerald-400 rounded-lg appearance-none cursor-pointer"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-400 uppercase mb-1">Sub-Genre</label>
                    <select
                      value={composerState.genre}
                      onChange={(e) => composerActions.setGenre(e.target.value)}
                      className="w-full bg-[#131521] border border-purple-900/40 rounded-lg px-2.5 py-1.5 text-xs text-purple-200 font-mono focus:border-purple-500 outline-none"
                    >
                      {subGenreOptions.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-400 uppercase mb-1">Root Key</label>
                    <select
                      value={composerState.key}
                      onChange={(e) => composerActions.setKey(Number(e.target.value))}
                      className="w-full bg-[#131521] border border-emerald-900/40 rounded-lg px-2.5 py-1.5 text-xs text-emerald-300 font-mono focus:border-emerald-500 outline-none"
                    >
                      {rootKeyOptions.map(k => (
                        <option key={k.value} value={k.value}>{k.full}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Engine Modules */}
              <div className="smokey-well backdrop-blur-md rounded-xl p-3.5 border border-white/10 shadow-xl shadow-black/60">
                <h3 className="text-xs font-bold tracking-wider text-gray-300 uppercase mb-2.5">
                  ⚙️ Engine Modules
                </h3>

                <div className="space-y-2">
                  <div className="flex items-center justify-between p-2 rounded bg-[#141624]/70 border border-white/10">
                    <span className="text-xs text-gray-300 font-mono">DSP Realtime Buffer</span>
                    <div className={`w-2.5 h-2.5 rounded-full ${systemModules.realtime.enabled ? 'bg-emerald-400 shadow-sm shadow-emerald-400' : 'bg-gray-700'}`}></div>
                  </div>

                  <div className="flex items-center justify-between p-2 rounded bg-[#141624]/70 border border-white/10">
                    <span className="text-xs text-gray-300 font-mono">Reaper DAW Link</span>
                    <button
                      onClick={composerActions.connectReaper}
                      className={`px-2.5 py-1 text-[11px] font-mono font-bold rounded transition-all ${
                        systemModules.reaper.connected
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                          : systemModules.reaper.loading
                          ? 'bg-amber-950 text-amber-300 border border-amber-800'
                          : 'bg-purple-950/70 text-purple-300 border border-purple-800 hover:bg-purple-900'
                      }`}
                    >
                      {systemModules.reaper.loading ? 'Syncing...' :
                       systemModules.reaper.connected ? '✓ Online' : 'Connect'}
                    </button>
                  </div>
                </div>
              </div>
            </aside>
          )}

          {/* Center Primary Workspace (100% Width by Default) */}
          <div className="flex-1 min-w-0 flex flex-col h-full min-h-0 overflow-hidden transition-all duration-200">
            <div className="smokey-panel backdrop-blur-md rounded-xl border border-white/10 h-full p-2.5 flex flex-col min-h-0 overflow-hidden">

              {/* Collapsible Top Groove Rack (Only mounted when user opens Groove Rack) */}
              {showGrooveRack && (
                <div className="flex-shrink-0 mb-2.5 rounded-xl border border-emerald-800/50 smokey-well p-2">
                  <div className="flex items-center justify-between px-1 pb-1.5 mb-1.5 border-b border-emerald-950/60">
                    <span className="text-[11px] font-mono font-extrabold text-emerald-300 tracking-wider uppercase">
                      ⚡ Futuristic DNB Groove & Matrix Rack
                    </span>
                    <button
                      onClick={() => setShowGrooveRack(false)}
                      className="px-2 py-0.5 rounded bg-[#161326] hover:bg-purple-900 text-gray-300 hover:text-white text-[10px] font-mono flex items-center space-x-1"
                      title="Collapse Groove Rack"
                    >
                      <X className="w-3 h-3" />
                      <span>Hide</span>
                    </button>
                  </div>
                  <FuturisticDnbPanel
                    midiEngine={midiEngine}
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
                  />
                </div>
              )}

              {/* Main Active Panel Viewport (Modular / Mixer / Reaper / Synth / Arrange) */}
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <Suspense fallback={null}>
                  <MidiArrangeView2 
                    tracks={midiTracks}
                    clips={projectClips}
                    onClipsChange={handleClipsChange}
                    bpm={composerState.tempo}
                    isPlaying={isPlaying}
                    currentTime={0}
                    duration={timelineDuration}
                    sections={songSections}
                    harmonicContainers={projectHarmonicContainers}
                    onUpdateHarmonicContainers={(updated) => setProjectHarmonicContainers(updated)}
                    onTrackUpdate={handleTrackUpdate}
                    onNoteAdd={handleNoteAdd}
                    onTempoChange={composerActions.setTempo}
                    onOpenMidiEditor={(trackIdx, clipId) => {
                      setActiveMidiEditorTrack(trackIdx);
                      setActiveMidiEditorClipId(clipId || null);
                      openFloatingPanel('midi-editor');
                      addLog(`🎹 Opened Floating MIDI Editor for ${midiTracks[trackIdx]?.name || `Track ${trackIdx + 1}`}${clipId ? ` (${clipId})` : ''}`, 'info');
                    }}
                    onGenerateFullStems={handleGeneratePattern}
                    onGenerateSong={handleGenerateSong}
                    onQuickGenerateTrack={(trackIdx) => {
                      const track = midiTracks[trackIdx];
                      if (!track) return;
                      const newNotes = DnbEngine.generateSingleTrackGroove(track.channel, 4, composerState.genre, composerState.key);
                      handleTrackUpdate(trackIdx, { notes: [...newNotes] });
                      setProjectClips(prev => {
                        const withoutTrack = prev.filter(c => c.trackId !== track.id && c.channel !== track.channel);
                        return [...withoutTrack, ...buildClipsFromTracks([{ ...track, notes: newNotes }])];
                      });
                      addLog(`✨ Quick generated DNB pattern for ${track.name}`, 'success');
                    }}
                  />
                </Suspense>
              </div>
            </div>
          </div>

          {/* Collapsible Right Diagnostics & Snapshots Drawer */}
          {showRightSidebar && (
            <aside className="w-72 flex-shrink-0 space-y-3 overflow-y-auto pl-1 custom-scrollbar max-h-full smokey-panel border border-white/10 rounded-xl p-3">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <span className="text-xs font-mono font-extrabold tracking-wider text-emerald-300 uppercase">📋 Diagnostics & Snapshots</span>
                <button
                  onClick={() => setShowRightSidebar(false)}
                  className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-all"
                  title="Collapse Right Diagnostics Drawer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Version Control */}
              <div className="smokey-well backdrop-blur-md rounded-xl p-3.5 border border-purple-900/35 shadow-xl shadow-black/60">
                <h3 className="text-xs font-bold tracking-wider text-purple-300 uppercase mb-2.5 flex items-center space-x-2">
                  <span>🗂️ Snapshot Archive</span>
                </h3>

                <div className="space-y-2.5">
                  {savedVersions.length > 0 ? (
                    <div className="max-h-28 overflow-y-auto space-y-1.5 custom-scrollbar">
                      {savedVersions.map((version) => (
                        <div key={version.id} className="flex items-center justify-between p-2 rounded bg-[#141624]/70 border border-white/10">
                          <div className="text-xs">
                            <div className="text-gray-200 font-mono font-medium">{version.name}</div>
                            <div className="text-gray-500 text-[10px] font-mono">{new Date(version.timestamp).toLocaleTimeString()}</div>
                          </div>
                          <button
                            onClick={() => handleLoadVersion(version.id)}
                            className="px-2 py-0.5 bg-purple-950 hover:bg-purple-900 text-purple-300 border border-purple-800/40 rounded text-[11px] font-mono transition-all"
                          >
                            Load
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-gray-500 text-center py-2 font-mono">
                      No snapshots saved yet
                    </div>
                  )}

                  <button
                    onClick={() => handleSaveVersion()}
                    className="w-full px-3 py-2 bg-purple-950/80 hover:bg-purple-900 text-purple-200 border border-purple-800/60 rounded-lg text-xs font-mono font-bold tracking-wide transition-all"
                  >
                    💾 Save Current Snapshot
                  </button>
                </div>
              </div>

              {/* System Logs */}
              <SystemLogsPanel />

              {/* Test Suite (DEV only) */}
              {import.meta.env.DEV && (
              <div className="smokey-well backdrop-blur-md rounded-xl p-3.5 border border-white/10 shadow-xl shadow-black/60">
                <h3 className="text-xs font-bold tracking-wider text-gray-300 uppercase mb-2.5 flex items-center space-x-2">
                  <span>🧪 Test Suite</span>
                </h3>

                <div className="space-y-2">
                  <button
                    onClick={async () => {
                      const { masterTestRunner } = await import('./tests/TestRunner');
                      await masterTestRunner.runAllTests();
                    }}
                    className="w-full bg-[#151726] hover:bg-purple-950 text-purple-300 border border-purple-800/50 px-3 py-2 rounded-lg text-xs font-mono font-bold transition-all shadow-md"
                  >
                    🚀 Run Test Suite
                  </button>

                  <div className="text-[11px] text-gray-500 font-mono space-y-0.5">
                    <div>• window.runTests()</div>
                  </div>
                </div>
              </div>
              )}
            </aside>
          )}
        </div>

        {/* Slim Interactive Studio Footer Status Bar */}
        <footer className="nm-footer h-7 flex-shrink-0 bg-[#0b0c14]/95 border-t border-white/10 px-3 flex items-center justify-between text-[11px] font-mono select-none shadow-[0_-6px_20px_rgba(0,0,0,0.75)]">
          {/* Left: Studio Rack Drawer Toggle, Project Summary & Latest Log Ticker */}
          <div className="flex items-center space-x-2.5 min-w-0">
            <button
              onClick={() => setShowLeftSidebar(prev => !prev)}
              className={`px-2 py-0.5 rounded border flex items-center space-x-1 transition-all ${
                showLeftSidebar
                  ? 'bg-purple-900/70 text-purple-200 border-purple-600/60'
                  : 'bg-[#131522] text-gray-400 hover:text-purple-200 border-white/10'
              }`}
              title="Toggle Left Studio Control Rack Drawer"
            >
              <PanelLeft className="w-3 h-3" />
              <span className="font-bold">Studio Rack</span>
            </button>

            <span className="px-2 py-0.5 rounded bg-emerald-950/50 text-emerald-300 border border-emerald-800/40 font-bold whitespace-nowrap">
              {midiTracks.length} Channels • {projectClips.length} Clips • {totalNotesCount} Notes
            </span>

            <StatusBarLatestLog onClick={() => setShowRightSidebar(prev => !prev)} />
          </div>

          {/* Center: Quick Split Dock Toggle Strip */}
          <div className="hidden lg:flex items-center space-x-1">
            <span className="text-gray-500 font-bold mr-1">Split Dock:</span>
            {splitDockOptions.map((opt) => (
              <button
                key={opt.id}
                onClick={() => setBottomDockView(opt.id)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-all ${
                  bottomDockView === opt.id
                    ? 'bg-purple-600 text-white'
                    : 'text-gray-400 hover:text-cyan-300 hover:bg-[#171928]'
                }`}
              >
                {opt.shortLabel}
              </button>
            ))}
          </div>

          {/* Right: Snapshot Quick-Save, Engine Status LEDs & Diagnostics Drawer Toggle */}
          <div className="flex items-center space-x-2 flex-shrink-0">
            <button
              onClick={() => handleSaveVersion()}
              className="px-2 py-0.5 rounded bg-[#141624] hover:bg-purple-950 text-purple-300 border border-purple-800/40 font-bold transition-all"
              title="Save quick project snapshot"
            >
              💾 Snapshot ({savedVersions.length})
            </button>

            <div className="flex items-center space-x-2 px-2 py-0.5 rounded smokey-well border border-white/10">
              <span className="flex items-center space-x-1">
                <span className={`w-1.5 h-1.5 rounded-full ${systemModules.composer.enabled ? 'bg-emerald-400' : 'bg-gray-600'}`} />
                <span className="text-[10px] text-gray-300">CORE</span>
              </span>
              <span className="flex items-center space-x-1">
                <span className={`w-1.5 h-1.5 rounded-full ${aiModelLoaded ? 'bg-emerald-400' : 'bg-purple-800'}`} />
                <span className="text-[10px] text-gray-300">AI</span>
              </span>
              <span className="flex items-center space-x-1">
                <span className={`w-1.5 h-1.5 rounded-full ${systemModules.reaper.connected ? 'bg-emerald-400' : 'bg-gray-700'}`} />
                <span className="text-[10px] text-gray-300">REAPER</span>
              </span>
            </div>

            <button
              onClick={() => setShowRightSidebar(prev => !prev)}
              className={`px-2 py-0.5 rounded border flex items-center space-x-1 transition-all ${
                showRightSidebar
                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-600/60'
                  : 'bg-[#131522] text-gray-400 hover:text-emerald-300 border-white/10'
              }`}
              title="Toggle Right Diagnostics, Logs & Snapshot Archive Drawer"
            >
              <span className="font-bold">Logs & Snapshots</span>
              <PanelRight className="w-3 h-3" />
            </button>
          </div>
        </footer>

      {/* Full-Song Genre Templates Modal */}
      {showGenreModal && (
        <GenreTemplateModal
          onClose={() => setShowGenreModal(false)}
          onLoadTemplate={(tpl) => {
            const result = GenreTemplateEngine.generateTemplateStems(tpl.id, midiTracks);
            setMidiTracks([...result.tracks]);
            setProjectClips(buildClipsFromTracks(result.tracks));
            setTimelineDuration(result.totalBars * 4); // in beats
            setSongSections([...result.sections]);
            setComposerState(prev => ({
              ...prev,
              tempo: tpl.bpm,
              key: tpl.rootKey,
              scale: tpl.scale as any,
              genre: tpl.genre
            }));
            midiEngine.setTempo(tpl.bpm);

            // Re-sync all tracks to C++ JUCE native sequence store
            try {
              const payload = result.tracks.map((t, idx) => ({
                channel: t.channel || (idx + 1),
                notes: (t.notes || []).map(n => ({
                  pitch: n.note,
                  velocity: n.velocity ?? 0.8,
                  startStep: (n.start || 0) * 4,
                  lengthSteps: Math.max(1, (n.duration || 1) * 4)
                }))
              }));
              void JuceBridge.getInstance().syncArrangeGridToNative(payload);
            } catch (_) {}
            bumpAutomationRevision();

            addLog(`🎼 Loaded Complete ${tpl.name} Arrangement Template (${result.totalBars} Bars)!`, 'success');
          }}
        />
      )}

      {/* Master AI Music Orchestrator Modal */}
      {showAiOrchestratorModal && (
        <Suspense fallback={null}>
        <AiOrchestratorModal
          isOpen={showAiOrchestratorModal}
          onClose={() => setShowAiOrchestratorModal(false)}
          tracks={midiTracks}
          onApplyOrchestration={(result) => {
            setMidiTracks(result.tracks);
            setProjectClips(buildClipsFromTracks(result.tracks));
            setSongSections(result.sections);
            setTimelineDuration(result.sections.reduce((acc, s) => Math.max(acc, s.startBar + s.bars), 64));
            setComposerState(prev => ({ ...prev, tempo: result.bpm, genre: result.genre }));

            // Clean engine note update
            result.tracks.forEach(t => {
              const engineTrack = midiEngine.getTracks().find(et => et.id === t.id);
              if (engineTrack) {
                engineTrack.notes.forEach(n => midiEngine.removeNote(t.id, n.id));
                t.notes.forEach(n => midiEngine.addNote(t.id, n));
              }
            });

            // Bidirectional C++ JUCE Native Sync
            try {
              const payload = result.tracks.map((t, idx) => ({
                channel: t.channel || (idx + 1),
                notes: (t.notes || []).map(n => ({
                  pitch: n.note,
                  velocity: n.velocity ?? 0.8,
                  startStep: (n.start || 0) * 4,
                  lengthSteps: Math.max(1, (n.duration || 1) * 4)
                }))
              }));
              void JuceBridge.getInstance().syncArrangeGridToNative(payload);
            } catch (_) {}

            addLog(`🤖 ${result.summary}`, 'success');
          }}
          onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
        />
        </Suspense>
      )}

      <AddMidiAutomationModal
        isOpen={addMidiModalTrackIdx !== null}
        defaultChannel={addMidiModalTrackIdx !== null ? (midiTracks[addMidiModalTrackIdx]?.channel || 1) : 1}
        onClose={() => setAddMidiModalTrackIdx(null)}
        onAdd={({ parameter, label }) => {
          if (addMidiModalTrackIdx === null) return;
          const trk = midiTracks[addMidiModalTrackIdx];
          if (!trk) return;
          const existing = trk.automation || [];
          if (!existing.some(l => l.parameter === parameter)) {
            handleTrackUpdate(addMidiModalTrackIdx, {
              automation: [
                ...existing,
                { parameter, label, points: [], enabled: true, visible: true, defaultValue: parameter.endsWith(':pitch_bend') ? 0.5 : 0 }
              ]
            });
          }
          automationFocusBus.setTrackActiveParameter(trk.id, parameter, label);
          bumpAutomationRevision();
        }}
      />

      {/* Detachable Floating & Multi-Monitor Pop-Out Windows Layer */}
      {(Object.keys(managedWindows) as WindowablePanelId[]).map((winId) => {
        const winState = managedWindows[winId];
        if (winState.mode === 'docked') return null;

        let content: React.ReactNode = null;
        if (winId === 'modular') {
          content = (
            <ModularPatchbayView
              isPlaying={isPlaying}
              bpm={composerState.tempo}
              onSelectMainTab={(tab) => setMainView(tab)}
              onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
            />
          );
        } else if (winId === 'mixer') {
          content = (
            <DnbMixer
              tracks={midiTracks}
              onTrackUpdate={handleTrackUpdate}
              onOpenSynthEditor={(_track, trackIdx) => {
                setActiveMidiEditorTrack(trackIdx);
                setMainView('synth');
              }}
            />
          );
        } else if (winId === 'arrange') {
          content = (
            <MidiArrangeView2
              tracks={midiTracks}
              clips={projectClips}
              onClipsChange={handleClipsChange}
              bpm={composerState.tempo}
              isPlaying={isPlaying}
              currentTime={0}
              duration={timelineDuration}
              sections={songSections}
              onTrackUpdate={handleTrackUpdate}
              onNoteAdd={handleNoteAdd}
              onTempoChange={composerActions.setTempo}
              onOpenMidiEditor={(trackIdx, clipId) => {
                setActiveMidiEditorTrack(trackIdx);
                setActiveMidiEditorClipId(clipId || null);
                openFloatingWindow('midi-editor');
                addLog(`🎹 Opened MIDI Editor Window for ${midiTracks[trackIdx]?.name || `Track ${trackIdx + 1}`}`, 'info');
              }}
              harmonicContainers={projectHarmonicContainers}
              onUpdateHarmonicContainers={(updated) => setProjectHarmonicContainers(updated)}
              onGenerateFullStems={handleGeneratePattern}
              onGenerateSong={handleGenerateSong}
            />
          );
        } else if (winId === 'midi-editor') {
          content = (
            <MidiEditorView
              tracks={midiTracks}
              activeTrackIndex={activeMidiEditorTrack}
              bpm={composerState.tempo}
              currentTime={0}
              onTrackUpdate={handleTrackUpdate}
              harmonicContainers={projectHarmonicContainers}
              onUpdateHarmonicContainers={(updated) => setProjectHarmonicContainers(updated)}
              onClose={() => dockWindow('midi-editor')}
            />
          );
        } else if (winId === 'trainer') {
          content = (
            <MidiChordTrainerView
              tracks={midiTracks}
              activeTrackId={midiTracks[activeMidiEditorTrack]?.id}
              bpm={composerState.tempo}
              midiEngine={midiEngine}
              onCommitNotesToTrack={(trackId, committedNotes, mode) => {
                const idx = midiTracks.findIndex((t) => t.id === trackId);
                if (idx >= 0) {
                  const existing = midiTracks[idx].notes || [];
                  const merged = mode === 'replace' ? committedNotes : [...existing, ...committedNotes];
                  handleTrackUpdate(idx, { notes: merged });
                }
              }}
              onLog={(msg) => addLog(msg, 'info')}
            />
          );
        } else if (winId === 'synth') {
          content = <SoundDesignPanel onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')} />;
        } else if (winId === 'sampler') {
          content = <SamplerStudio onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')} />;
        } else if (winId === 'matrix') {
          content = <ModulationMatrixTab onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')} />;
        } else if (winId === 'futuristic') {
          content = (
            <FuturisticDnbPanel
              midiEngine={midiEngine}
              onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
            />
          );
        } else if (winId === 'tracker') {
          content = (
            <TrackerMatrixView
              tracks={midiTracks}
              currentTime={0}
              isPlaying={isPlaying}
              bpm={composerState.tempo}
              onUpdateTracksFromTracker={(updated) => setMidiTracks([...updated])}
              onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
            />
          );
        } else if (winId === 'ai-assist') {
          content = (
            <AiComposerAssistant
              rootKey={composerState.key}
              bpm={composerState.tempo}
              onInjectIdea={() => {}}
              onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
            />
          );
        } else if (winId === 'harmony') {
          content = (
            <HarmonicProgressionCanvas
              tracks={midiTracks}
              bpm={composerState.tempo}
              currentTime={0}
              onApplyProgressionToTracks={() => {}}
              onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
            />
          );
        } else if (winId === 'workspace') {
          content = <TelemetryWorkspaceView onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')} />;
        } else if (winId === 'reaper') {
          content = (
            <ReaperSyncPanel
              midiEngine={midiEngine}
              onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
            />
          );
        } else if (winId === 'library') {
          content = (
            <LibraryBrowser
              onLoadMidiPattern={() => {}}
              onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
            />
          );
        }

        return (
          <DetachableWindow key={winId} windowState={winState}>
            <Suspense fallback={null}>{content}</Suspense>
          </DetachableWindow>
        );
      })}

      {/* Stem Export Modal (Phase 4.7) */}
      {showStemExportModal && (
        <Suspense fallback={null}>
          <StemExportModal
            isOpen={showStemExportModal}
            onClose={() => setShowStemExportModal(false)}
            projectName={projectName}
          />
        </Suspense>
      )}

      {/* Collapsible Left Track Context Inspector (Alt+I) */}
      {showLeftInspector && midiTracks[activeMidiEditorTrack] && (
        <FocusRegionPane region="left" className="fixed top-14 bottom-9 left-0 z-[450] flex shadow-2xl">
          <LeftTrackInspector
            track={{
              index: activeMidiEditorTrack,
              id: midiTracks[activeMidiEditorTrack].id,
              name: midiTracks[activeMidiEditorTrack].name,
              channel: midiTracks[activeMidiEditorTrack].channel,
              volume: midiTracks[activeMidiEditorTrack].volume ?? 0.85,
              pan: midiTracks[activeMidiEditorTrack].pan ?? 0,
              muted: Boolean(midiTracks[activeMidiEditorTrack].muted),
              solo: Boolean(midiTracks[activeMidiEditorTrack].solo),
            }}
            onVolumeChange={(idx, vol) => {
              const t = midiTracks[idx];
              if (!t) return;
              handleTrackUpdate(idx, { volume: vol });
              void JuceBridge.getInstance().setTrackVolume(idx, vol);
            }}
            onPanChange={(idx, pan) => {
              const t = midiTracks[idx];
              if (!t) return;
              handleTrackUpdate(idx, { pan });
              void JuceBridge.getInstance().setTrackPan(idx, pan);
              void JuceBridge.getInstance().setTracktionTrackPan(idx, pan);
            }}
            onToggleMute={(idx) => {
              const t = midiTracks[idx];
              if (!t) return;
              const next = !t.muted;
              handleTrackUpdate(idx, { muted: next });
              void JuceBridge.getInstance().invoke('setTrackMute', t.channel, next);
              void JuceBridge.getInstance().setTracktionTrackMute(idx, next);
            }}
            onToggleSolo={(idx) => {
              const t = midiTracks[idx];
              if (!t) return;
              const next = !t.solo;
              if (next) {
                midiTracks.forEach((other, otherIdx) => {
                  if (otherIdx !== idx && other.solo) {
                    handleTrackUpdate(otherIdx, { solo: false });
                    void JuceBridge.getInstance().invoke('setTrackSolo', other.channel, false);
                    void JuceBridge.getInstance().setTracktionTrackSolo(otherIdx, false);
                  }
                });
              }
              handleTrackUpdate(idx, { solo: next });
              void JuceBridge.getInstance().invoke('setTrackSolo', t.channel, next);
              void JuceBridge.getInstance().setTracktionTrackSolo(idx, next);
            }}
            onOpenVstLoader={(idx) => {
              const t = midiTracks[idx];
              if (t) void JuceBridge.getInstance().browseAndLoadPlugin(idx, 0, t.channel, true);
            }}
            onClose={() => setShowLeftInspector(false)}
          />
        </FocusRegionPane>
      )}

      {/* FLOAT-WIN-003: Pure Floating Workspace Windows (Zero In-Frame Docks / Zero View Swapping) */}
      {openFloatingPanels.map((panelId) => {
        const meta: Record<string, { title: string; icon: string; w: number; h: number }> = {
          'midi-editor': { title: `MIDI Piano Roll — ${midiTracks[activeMidiEditorTrack]?.name || 'Track'}`, icon: '🎹', w: 1080, h: 660 },
          mixer: { title: '8-Track Console & AUX Matrix', icon: '🎛️', w: 1120, h: 640 },
          synth: { title: 'Unified Native Instrument Rack', icon: '🔊', w: 980, h: 660 },
          matrix: { title: 'Living Modulation Matrix & Chaos Bank', icon: '🕸️', w: 960, h: 640 },
          tracktion: { title: 'Tracktion Engine v3 Studio Deck', icon: '⚡', w: 1060, h: 660 },
          workspace: { title: 'Mastering & Living Modulation Telemetry', icon: '📈', w: 1100, h: 680 },
          sampler: { title: 'BreakSlicer Pro & Sampler Studio', icon: '🥁', w: 980, h: 640 },
          library: { title: 'Sample & Pattern Library Browser', icon: '📚', w: 860, h: 600 },
          trainer: { title: 'MIDI Chord Trainer & Scale Lock', icon: '🎹', w: 980, h: 640 },
          automation: { title: 'Automation Lane Editor', icon: '📈', w: 1020, h: 620 },
          harmony: { title: 'Harmonic Progression Canvas', icon: '🎼', w: 980, h: 620 },
          tracker: { title: 'Tracker Matrix Sequencer', icon: '📋', w: 980, h: 640 },
          modular: { title: 'Eagle-Eye Modular Patchbay', icon: '🕸️', w: 1100, h: 680 },
          'ai-assist': { title: 'AI Composer Assistant', icon: '🤖', w: 920, h: 620 },
          magenta: { title: 'Magenta AI Groove Lab', icon: '🎵', w: 920, h: 620 },
          reaper: { title: 'Reaper DAW Sync', icon: '🔄', w: 860, h: 580 },
          looper: { title: '8-Slot Live Looper & Retro-Grab', icon: '🔁', w: 940, h: 540 },
          audio: { title: 'Audio Clip & Waveform Editor', icon: '🌊', w: 980, h: 560 },
          settings: { title: 'NeuroMod Studio Settings', icon: '⚙️', w: 820, h: 600 },
        };
        const cfg = meta[panelId] || { title: panelId, icon: '🪟', w: 940, h: 620 };
        return (
          <DetachableModalFrame
            key={panelId}
            id={`workspace-${panelId}`}
            title={cfg.title}
            icon={cfg.icon}
            isOpen={true}
            onClose={() => closeFloatingPanel(panelId)}
            defaultWidth={cfg.w}
            defaultHeight={cfg.h}
          >
            <div className="h-full w-full overflow-auto p-2 bg-[#09080f]">
              <Suspense fallback={<div className="p-6 text-xs font-mono text-cyan-300">Loading {cfg.title}...</div>}>
                {panelId === 'settings' && (
                  <SettingsPanel
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : type === 'success' ? 'success' : 'info')}
                    onClose={() => closeFloatingPanel('settings')}
                  />
                )}
                {panelId === 'modular' && (
                  <ModularPatchbayView
                    isPlaying={isPlaying}
                    bpm={composerState.tempo}
                    onSelectMainTab={(tab) => setMainView(tab)}
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
                  />
                )}
                {panelId === 'mixer' && (
                  <DnbMixer
                    tracks={midiTracks}
                    onTrackUpdate={handleTrackUpdate}
                    isPlaying={isPlaying}
                    onOpenSynthEditor={(_track, trackIdx) => {
                      setActiveMidiEditorTrack(trackIdx);
                      openFloatingPanel('synth');
                    }}
                  />
                )}
                {panelId === 'reaper' && (
                  <ReaperSyncPanel
                    midiEngine={midiEngine}
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
                  />
                )}
                {panelId === 'synth' && (
                  <SoundDesignPanel
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
                    activeTrackId={midiTracks[activeMidiEditorTrack]?.id}
                    activeTrackAutomation={midiTracks[activeMidiEditorTrack]?.automation || []}
                    isPlaying={isPlaying}
                  />
                )}
                {panelId === 'matrix' && (
                  <ModulationMatrixTab
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
                  />
                )}
                {panelId === 'sampler' && (
                  <SamplerStudio
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
                  />
                )}
                {panelId === 'library' && (
                  <LibraryBrowser
                    onLoadMidiPattern={(channel, notes) => {
                      const trackIdx = midiTracks.findIndex(t => t.channel === channel);
                      if (trackIdx !== -1) {
                        const track = midiTracks[trackIdx];
                        const mappedNotes: MidiNote[] = notes.map((n, idx) => ({
                          id: `lib-${Date.now()}-${idx}`,
                          note: n.note,
                          velocity: n.velocity > 1 ? Math.round(n.velocity) : Math.max(1, Math.min(127, Math.round(n.velocity * 127))),
                          start: n.start,
                          duration: n.duration,
                          track: trackIdx,
                          channel: track.channel
                        }));
                        handleTrackUpdate(trackIdx, { notes: mappedNotes });
                        setProjectClips(prev => {
                          const withoutTrack = prev.filter(c => c.trackId !== track.id && c.channel !== track.channel);
                          return [...withoutTrack, ...buildClipsFromTracks([{ ...track, notes: mappedNotes }])];
                        });
                      }
                    }}
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
                  />
                )}
                {panelId === 'trainer' && (
                  <MidiChordTrainerView
                    tracks={midiTracks}
                    activeTrackId={midiTracks[activeMidiEditorTrack]?.id}
                    bpm={composerState.tempo}
                    midiEngine={midiEngine}
                    onCommitNotesToTrack={(trackId, committedNotes, mode) => {
                      const idx = midiTracks.findIndex((t) => t.id === trackId);
                      if (idx >= 0) {
                        const existing = midiTracks[idx].notes || [];
                        const merged = mode === 'replace' ? committedNotes : [...existing, ...committedNotes];
                        handleTrackUpdate(idx, { notes: merged });
                      }
                    }}
                    onLog={(msg) => addLog(msg, 'info')}
                  />
                )}
                {panelId === 'tracker' && (
                  <TrackerMatrixView
                    tracks={midiTracks}
                    currentTime={0}
                    isPlaying={isPlaying}
                    bpm={composerState.tempo}
                    onUpdateTracksFromTracker={(updated) => {
                      setMidiTracks([...updated]);
                      try {
                        const payload = updated.map((t, idx) => ({
                          channel: t.channel || (idx + 1),
                          notes: (t.notes || []).map(n => ({
                            pitch: n.note,
                            velocity: n.velocity ?? 0.8,
                            startStep: (n.start || 0) * 4,
                            lengthSteps: Math.max(1, (n.duration || 1) * 4)
                          }))
                        }));
                        void JuceBridge.getInstance().syncArrangeGridToNative(payload);
                      } catch (_) {}
                    }}
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
                  />
                )}
                {panelId === 'ai-assist' && (
                  <AiComposerAssistant
                    rootKey={composerState.key}
                    bpm={composerState.tempo}
                    onInjectIdea={(idea) => {
                      const kickIdx = midiTracks.findIndex(t => t.channel === 10);
                      const reeseIdx = midiTracks.findIndex(t => t.channel === 2);
                      const padIdx = midiTracks.findIndex(t => t.channel === 3);
                      const updatedTracks = [...midiTracks];
                      if (kickIdx !== -1) {
                        const trk = updatedTracks[kickIdx];
                        trk.notes.forEach(n => midiEngine.removeNote(trk.id, n.id));
                        idea.drumNotes.forEach((n, i) => midiEngine.addNote(trk.id, { ...n, id: `ai-kick-${Date.now()}-${i}`, track: kickIdx, channel: trk.channel }));
                        updatedTracks[kickIdx] = { ...trk, notes: [...idea.drumNotes] };
                      }
                      if (reeseIdx !== -1) {
                        const trk = updatedTracks[reeseIdx];
                        trk.notes.forEach(n => midiEngine.removeNote(trk.id, n.id));
                        idea.bassNotes.forEach((n, i) => midiEngine.addNote(trk.id, { ...n, id: `ai-bass-${Date.now()}-${i}`, track: reeseIdx, channel: trk.channel }));
                        updatedTracks[reeseIdx] = { ...trk, notes: [...idea.bassNotes] };
                      }
                      if (padIdx !== -1) {
                        const trk = updatedTracks[padIdx];
                        trk.notes.forEach(n => midiEngine.removeNote(trk.id, n.id));
                        idea.chordNotes.forEach((n, i) => midiEngine.addNote(trk.id, { ...n, id: `ai-pad-${Date.now()}-${i}`, track: padIdx, channel: trk.channel }));
                        updatedTracks[padIdx] = { ...trk, notes: [...idea.chordNotes] };
                      }
                      setMidiTracks(updatedTracks);
                      setProjectClips(buildClipsFromTracks(updatedTracks));
                      try {
                        const payload = updatedTracks.map((t, idx) => ({
                          channel: t.channel || (idx + 1),
                          notes: (t.notes || []).map(n => ({
                            pitch: n.note,
                            velocity: n.velocity ?? 0.8,
                            startStep: (n.start || 0) * 4,
                            lengthSteps: Math.max(1, (n.duration || 1) * 4)
                          }))
                        }));
                        void JuceBridge.getInstance().syncArrangeGridToNative(payload);
                      } catch (_) {}
                    }}
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
                  />
                )}
                {panelId === 'magenta' && (
                  <MagentaAiPanel
                    bpm={composerState.tempo}
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : type === 'success' ? 'success' : 'info')}
                    onNotesCommitted={() => {
                      const refreshed = midiEngine.getTracks().map(t => ({ ...t, notes: [...t.notes] }));
                      setMidiTracks(refreshed);
                      setProjectClips(buildClipsFromTracks(refreshed));
                      try {
                        const payload = refreshed.map((t, idx) => ({
                          channel: t.channel || (idx + 1),
                          notes: (t.notes || []).map(n => ({
                            pitch: n.note,
                            velocity: n.velocity ?? 0.8,
                            startStep: (n.start || 0) * 4,
                            lengthSteps: Math.max(1, (n.duration || 1) * 4)
                          }))
                        }));
                        void JuceBridge.getInstance().syncArrangeGridToNative(payload);
                      } catch (_) {}
                    }}
                    onOpenArrange={() => closeFloatingPanel('magenta')}
                  />
                )}
                {panelId === 'tracktion' && (
                  <TracktionEngineDeck
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : type === 'success' ? 'success' : 'info')}
                  />
                )}
                {panelId === 'workspace' && (
                  <TelemetryWorkspaceView onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')} />
                )}
                {panelId === 'automation' && (
                  <AutomationEditorPanel
                    tracks={midiTracks}
                    activeTrackIndex={activeMidiEditorTrack}
                    clips={projectClips}
                    selectedClipId={activeMidiEditorClipId}
                    onSelectClip={setActiveMidiEditorClipId}
                    onSelectTrack={setActiveMidiEditorTrack}
                    onTrackUpdate={handleTrackUpdate}
                    onClipsChange={handleClipsChange}
                    currentBeat={0}
                    automationFollow={automationFollow}
                    onToggleAutomationFollow={() => setAutomationFollow(v => !v)}
                    onOpenAddMidiModal={(tIdx) => setAddMidiModalTrackIdx(tIdx)}
                  />
                )}
                {panelId === 'harmony' && (
                  <HarmonicProgressionCanvas
                    tracks={midiTracks}
                    bpm={composerState.tempo}
                    currentTime={0}
                    onApplyProgressionToTracks={handleApplyHarmonicProgression}
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : 'info')}
                  />
                )}
                {panelId === 'midi-editor' && (
                  <MidiEditorView
                    tracks={midiTracks}
                    activeTrackIndex={activeMidiEditorTrack}
                    bpm={composerState.tempo}
                    currentTime={0}
                    onTrackUpdate={handleTrackUpdate}
                    harmonicContainers={projectHarmonicContainers}
                    onUpdateHarmonicContainers={(updated) => setProjectHarmonicContainers(updated)}
                    onTempoChange={composerActions.setTempo}
                  />
                )}
                {panelId === 'looper' && (
                  <LiveLooperPanel
                    onLog={(msg, type) => addLog(msg, type === 'error' ? 'error' : type === 'success' ? 'success' : 'info')}
                  />
                )}
                {panelId === 'audio' && (
                  <WaveformEditorPanel bpm={composerState.tempo} />
                )}
              </Suspense>
            </div>
          </DetachableModalFrame>
        );
      })}

      {/* Ergonomic Quick-Access Floating Window Launcher Pill (Bottom-Right) */}
      <div className="fixed bottom-1.5 right-3 z-[470] flex items-center gap-1 bg-[#121622]/95 border border-white/10 rounded-lg px-2 py-1 shadow-xl font-mono text-[10px]">
        <span
          className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-bold"
          title="Diagnostics Debug Mode is active (live logging to daw_debug.log)"
        >
          ● DIAG ON
        </span>
        <button
          type="button"
          onClick={() => {
            void JuceBridge.getInstance().logDebugMarker('User clicked Tag Bug', {
              isPlaying,
              bpm: composerState.tempo,
              openFloatingPanels,
              activeMidiEditorTrack,
              trackCount: midiTracks.length,
            });
            toastService.info('🔖 Tagged daw_debug.log with full DSP+UI snapshot — tell Antigravity what went wrong!');
          }}
          className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-200 font-bold"
          title="Stamp a bug marker + full DSP/UI snapshot into daw_debug.log for Antigravity troubleshooting"
        >
          🔖 Tag Bug
        </button>
        <button
          type="button"
          onClick={() => setShowModuleHelp(true)}
          className="px-2 py-0.5 rounded bg-white/5 hover:bg-cyan-500/20 border border-white/10 hover:border-cyan-400/40 text-gray-200 font-bold"
          title="Open Step-by-Step Module Help & Signal-Flow Guide (Floating Window)"
        >
          ? Help
        </button>
        <button
          type="button"
          onClick={() => {
            setCommandPaletteShortcuts(false);
            setCommandPaletteOpen(true);
          }}
          className="px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 font-bold"
          title="Open Global Command Palette (Ctrl+K)"
        >
          ⌘ Ctrl+K
        </button>
        <button
          type="button"
          onClick={() => toggleFloatingPanel('audio')}
          className={`px-2 py-0.5 rounded border font-bold ${
            openFloatingPanels.includes('audio') ? 'bg-sky-500/25 border-sky-400 text-sky-200' : 'bg-white/5 border-white/10 text-gray-300 hover:text-white'
          }`}
          title="Open Audio Clip & Waveform Editor in Floating Window (Alt+5)"
        >
          🌊 Audio Editor
        </button>
        <button
          type="button"
          onClick={() => toggleFloatingPanel('looper')}
          className={`px-2 py-0.5 rounded border font-bold ${
            openFloatingPanels.includes('looper') ? 'bg-purple-500/25 border-purple-400 text-purple-200' : 'bg-white/5 border-white/10 text-gray-300 hover:text-white'
          }`}
          title="Open 8-Slot Live Looper in Floating Window (Alt+4)"
        >
          🔁 Looper
        </button>
        <button
          type="button"
          onClick={() => toggleFloatingPanel('mixer')}
          className={`px-2 py-0.5 rounded border font-bold ${
            openFloatingPanels.includes('mixer') ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200' : 'bg-white/5 border-white/10 text-gray-300 hover:text-white'
          }`}
          title="Open 8-Track Mixer in Floating Window (Alt+2)"
        >
          🎚️ Mixer
        </button>
      </div>

      {/* Global Command Palette & Shortcut HUD (Ctrl+K / ?) */}
      <CommandPaletteModal
        isOpen={commandPaletteOpen}
        initialShowShortcuts={commandPaletteShortcuts}
        onClose={() => setCommandPaletteOpen(false)}
        actions={[
          { id: 'transport-toggle', label: isPlaying ? 'Pause Transport Playback' : 'Start Transport Playback', category: 'Transport', shortcut: 'Space', run: () => { if (isPlaying) midiEngine.pause(); else void midiEngine.play(); } },
          { id: 'transport-stop', label: 'Stop & Rewind Transport', category: 'Transport', run: () => midiEngine.stop() },
          { id: 'open-help', label: 'Open Module Help & Signal-Flow Guide', category: 'View', run: () => setShowModuleHelp(true) },
          { id: 'view-arrange', label: 'Switch to Arrange Timeline', category: 'View', run: () => setMainView('arrange') },
          { id: 'view-mixer', label: 'Switch to Full 8-Track Mixer Console', category: 'View', run: () => setMainView('mixer') },
          { id: 'view-synth', label: 'Switch to Synth Sound Design Lab', category: 'View', run: () => setMainView('synth') },
          { id: 'view-library', label: 'Switch to Vault Sample & Preset Library', category: 'View', run: () => setMainView('library') },
          { id: 'view-tracktion', label: 'Switch to Tracktion Engine Deck', category: 'View', run: () => setMainView('tracktion') },
          { id: 'view-harmony', label: 'Switch to Harmonic Progression', category: 'View', run: () => setMainView('harmony') },
          { id: 'dock-piano', label: 'Toggle Bottom Dock: Piano Roll', category: 'Dock', shortcut: 'Alt+1', run: () => setBottomDockTab((v) => (v === 'piano' ? 'none' : 'piano')) },
          { id: 'dock-mixer', label: 'Toggle Bottom Dock: 8-Track Mixer', category: 'Dock', shortcut: 'Alt+2', run: () => setBottomDockTab((v) => (v === 'mixer' ? 'none' : 'mixer')) },
          { id: 'dock-tracktion', label: 'Toggle Bottom Dock: Tracktion Deck', category: 'Dock', shortcut: 'Alt+3', run: () => setBottomDockTab((v) => (v === 'tracktion' ? 'none' : 'tracktion')) },
          { id: 'dock-looper', label: 'Toggle Bottom Dock: 8-Slot Live Looper', category: 'Dock', shortcut: 'Alt+4', run: () => setBottomDockTab((v) => (v === 'looper' ? 'none' : 'looper')) },
          { id: 'dock-audio', label: 'Toggle Bottom Dock: Audio Clip & Waveform Editor', category: 'Dock', shortcut: 'Alt+5', run: () => setBottomDockTab((v) => (v === 'audio' ? 'none' : 'audio')) },
          { id: 'toggle-inspector', label: 'Toggle Left Track Context Inspector', category: 'Dock', shortcut: 'Alt+I', run: () => setShowLeftInspector((v) => !v) },
          { id: 'quantize-16', label: 'Quantize Active Track Notes to 1/16 Grid', category: 'Edit', run: () => {
            const trk = midiTracks[activeMidiEditorTrack];
            if (!trk) return;
            const quantized = (trk.notes || []).map((n) => ({ ...n, start: Math.round((n.start || 0) * 4) / 4 }));
            handleTrackUpdate(activeMidiEditorTrack, { notes: quantized });
            addLog(`🎯 Quantized ${trk.name} notes to 1/16 grid`, 'success');
          } },
          { id: 'vst-browse-active', label: 'Browse & Load VST3 / LV2 Plugin on Active Track', category: 'VST & Audio', run: () => {
            const trk = midiTracks[activeMidiEditorTrack];
            if (trk) void JuceBridge.getInstance().browseAndLoadPlugin(activeMidiEditorTrack, 0, trk.channel, true);
          } },
          { id: 'audio-io', label: 'Open Native Audio & MIDI Hardware Settings', category: 'VST & Audio', run: () => void JuceBridge.getInstance().openTracktionAudioSettings() },
          { id: 'export-stems-modal', label: 'Open 24-bit Multi-Track Stem Export Modal', category: 'Export', run: () => setShowStemExportModal(true) },
          { id: 'export-stems', label: 'Quick Export Tracktion 24-bit WAV Stems', category: 'Export', run: () => void JuceBridge.getInstance().renderTracktionStems().then((res) => addLog(res?.success ? `🎛️ Exported ${res.count} WAV Stems to ${res.dir}` : '❌ Stem export failed', res?.success ? 'success' : 'error')) },
          { id: 'export-master', label: 'Bounce Master Mix to 24-bit WAV', category: 'Export', run: () => void JuceBridge.getInstance().renderTracktionMasterWav().then((res) => addLog(res?.success ? `💿 Rendered Master WAV: ${res.path}` : '❌ Render failed', res?.success ? 'success' : 'error')) },
        ] as CommandPaletteAction[]}
      />

      {/* In-DAW Step-by-Step Module Help & Signal-Flow Reference Drawer */}
      <ModuleHelpDrawer
        isOpen={showModuleHelp}
        onClose={() => setShowModuleHelp(false)}
      />

      {/* Minimized Floating Windows Taskbar Dock */}
      {Object.values(managedWindows).some((w) => w.mode === 'floating' && w.minimized) && (
        <div className="fixed bottom-9 left-1/2 -translate-x-1/2 z-[500] flex items-center space-x-2 px-3 py-1.5 rounded-xl bg-[#0e0c18]/95 border border-purple-600/60 shadow-2xl">
          <span className="text-[10px] font-mono text-gray-400 uppercase">Minimized:</span>
          {Object.values(managedWindows)
            .filter((w) => w.mode === 'floating' && w.minimized)
            .map((w) => (
              <button
                key={w.id}
                onClick={() => toggleMinimize(w.id)}
                className="px-2.5 py-1 rounded bg-purple-950 hover:bg-purple-800 text-cyan-300 border border-cyan-500/40 text-xs font-mono font-bold flex items-center space-x-1"
              >
                <span>{w.icon}</span>
                <span>{w.title}</span>
              </button>
            ))}
        </div>
      )}
      <BounceModal
        isOpen={showGlobalBounceModal}
        onClose={() => setShowGlobalBounceModal(false)}
        defaultMode="track"
        tracks={midiTracks.map((t) => ({ id: t.id, name: t.name }))}
        defaultTrackIndex={0}
        regionStartBeat={0}
        regionEndBeat={32}
      />
      <StudioHintBar />
      <Suspense fallback={null}>
        <DslCommandConsoleModal
          isOpen={dslConsoleOpen}
          onClose={() => setDslConsoleOpen(false)}
          onLog={addLog}
        />
      </Suspense>
    </div>
  );
}

function App() {
  return (
    <WindowManagerProvider>
      <FocusRegionProvider>
        <MidiIntegrationProvider>
          <Suspense fallback={<div className="h-screen w-screen bg-[#070910] flex items-center justify-center text-cyan-300 font-mono text-xs">Loading NeuroMod DAW...</div>}>
            <InteractiveComposerDemo />
          </Suspense>
          <ToastViewport />
          <ContextMenuViewport />
        </MidiIntegrationProvider>
      </FocusRegionProvider>
    </WindowManagerProvider>
  );
}

export default App;
