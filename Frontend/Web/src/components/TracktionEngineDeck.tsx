import React, { useState, useEffect, useCallback } from 'react';
import {
  JuceBridge,
  type TracktionEditSnapshot,
  type TracktionTrackInfo,
  type TracktionClipInfo,
  type TracktionPluginParamInfo,
} from '../services/JuceBridge';
import { DslCommandConsoleModal } from './tracktion/DslCommandConsoleModal';

interface TracktionEngineDeckProps {
  onLog?: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

const PREVIEW_SNAPSHOT: TracktionEditSnapshot = {
  version: '3.0.0',
  backend: 'Preview (Launch NeuroMod v3.exe for live Tracktion Engine)',
  bpm: 174,
  isPlaying: false,
  looping: false,
  playheadBeats: 0,
  canUndo: false,
  canRedo: false,
  sessionPath: 'NeuroMod_v3_Session.tracktionedit',
  tracks: [
    { index: 0, id: 't0', name: 'Kick', muted: false, solo: false, frozen: false, volumeDb: 0, pan: 0, peakL: 0, peakR: 0, plugins: [{ index: 0, id: 'p0', name: 'NeuroMod DrumSampler', type: 'neuromod_drumsampler', enabled: true }], clips: [] },
    { index: 1, id: 't1', name: 'Snare', muted: false, solo: false, frozen: false, volumeDb: 0, pan: 0, peakL: 0, peakR: 0, plugins: [{ index: 0, id: 'p1', name: 'NeuroMod DrumSampler', type: 'neuromod_drumsampler', enabled: true }], clips: [] },
    { index: 2, id: 't2', name: 'Breaks', muted: false, solo: false, frozen: false, volumeDb: 0, pan: 0, peakL: 0, peakR: 0, plugins: [{ index: 0, id: 'p2', name: 'NeuroMod BreakSlicer Pro', type: 'neuromod_breakslicer', enabled: true }], clips: [{ id: 'c-amen', name: 'Amen_174.wav', startBeat: 0, lengthBeats: 8, type: 'audio', autoTempo: true, speedRatio: 1.0, pitchChange: 0 }] },
    { index: 3, id: 't3', name: 'SubLock 808', muted: false, solo: false, frozen: false, volumeDb: 0, pan: 0, peakL: 0, peakR: 0, plugins: [{ index: 0, id: 'p3', name: 'NeuroMod SubLock 808', type: 'neuromod_sublock808', enabled: true }], clips: [] },
    { index: 4, id: 't4', name: 'NeuroReese', muted: false, solo: false, frozen: false, volumeDb: 0, pan: 0, peakL: 0, peakR: 0, plugins: [{ index: 0, id: 'p4', name: 'NeuroMod NeuroReese', type: 'neuromod_neuroreese', enabled: true }], clips: [] },
    { index: 5, id: 't5', name: 'Liquid Pads', muted: false, solo: false, frozen: false, volumeDb: 0, pan: 0, peakL: 0, peakR: 0, plugins: [{ index: 0, id: 'p5', name: 'NeuroMod LiquidVerve', type: 'neuromod_liquidverve', enabled: true }], clips: [] },
    { index: 6, id: 't6', name: 'Tech Leads', muted: false, solo: false, frozen: false, volumeDb: 0, pan: 0, peakL: 0, peakR: 0, plugins: [{ index: 0, id: 'p6', name: 'NeuroMod LiquidVerve', type: 'neuromod_liquidverve', enabled: true }], clips: [] },
    { index: 7, id: 't7', name: 'Audio 1', muted: false, solo: false, frozen: false, volumeDb: 0, pan: 0, peakL: 0, peakR: 0, plugins: [], clips: [] },
  ],
};

const TE_PLUGIN_CATALOG = [
  { type: 'neuromod_sublock808', label: '🔊 NeuroMod SubLock 808' },
  { type: 'neuromod_neuroreese', label: '⚡ NeuroMod NeuroReese' },
  { type: 'neuromod_liquidverve', label: '🎹 NeuroMod LiquidVerve' },
  { type: 'neuromod_drumsampler', label: '🥁 NeuroMod DrumSampler' },
  { type: 'neuromod_breakslicer', label: '🔪 NeuroMod BreakSlicer Pro (S950/Camo)' },
  { type: 'neuromod_mackie_bus', label: '🔥 NeuroMod Mackie Bus Overdrive' },
  { type: 'neuromod_livelooper', label: '🔁 NeuroMod Live Looper' },
  { type: 'neuromod_channeleq', label: '🎚️ NeuroMod Channel EQ' },
  { type: 'neuromod_telemetry_tap', label: '📊 NeuroMod Chaos & Telemetry Tap' },
  { type: '4bandeq', label: '🎚️ TE 4-Band EQ' },
  { type: 'comp', label: '🗜️ TE Compressor' },
  { type: 'reverb', label: '🌊 TE Reverb' },
  { type: 'delay', label: '⏱️ TE Delay' },
  { type: 'chorus', label: '✨ TE Chorus' },
  { type: 'phaser', label: '🌀 TE Phaser' },
  { type: 'lowpass', label: '🎛️ TE Low-Pass Filter' },
  { type: 'airwindows_totape6', label: '📼 Airwindows ToTape6' },
  { type: 'airwindows_purestdrive', label: '🔥 Airwindows PurestDrive' },
  { type: 'airwindows_galactic', label: '🌌 Airwindows Galactic Reverb' },
  { type: 'airwindows_mackity', label: '⚡ Airwindows Mackity Drive' },
];

const MOCK_AUTO_GUI_PARAMS: Record<string, TracktionPluginParamInfo[]> = {
  neuromod_sublock808: [
    { id: 'decay', name: 'Decay', value: 0.85, min: 0.05, max: 4.0, defaultValue: 0.85, label: '0.85 s' },
    { id: 'drive', name: 'Drive', value: 0.25, min: 0, max: 1, defaultValue: 0.25, label: '25%' },
    { id: 'glide', name: 'Glide', value: 0.03, min: 0, max: 0.25, defaultValue: 0.03, label: '30 ms' },
  ],
  neuromod_neuroreese: [
    { id: 'cutoff', name: 'Cutoff Hz', value: 1200, min: 60, max: 16000, defaultValue: 1200, label: '1200 Hz' },
    { id: 'detune', name: 'Detune', value: 0.35, min: 0, max: 1, defaultValue: 0.35, label: '35%' },
    { id: 'drive', name: 'Drive', value: 0.4, min: 0, max: 1, defaultValue: 0.4, label: '40%' },
  ],
  neuromod_breakslicer: [
    { id: 'camoHpfHz', name: 'Camouflage HPF Hz', value: 110, min: 0, max: 450, defaultValue: 0, label: '110 Hz' },
    { id: 'camoMonoFold', name: 'Camouflage Mono Fold', value: 0.35, min: 0, max: 1, defaultValue: 0, label: '35%' },
    { id: 'vintageMode', name: 'Vintage Sampler (0=Off,1=S950,2=S3000XL)', value: 1, min: 0, max: 2, defaultValue: 0, label: 'S950' },
  ],
  neuromod_mackie_bus: [
    { id: 'drive', name: 'Console Drive', value: 0.35, min: 0, max: 1, defaultValue: 0.3, label: '35%' },
    { id: 'mix', name: 'Wet Mix', value: 0.25, min: 0, max: 1, defaultValue: 0, label: '25%' },
  ],
};

function dbToLinearGain(db: number): number {
  if (db <= -60) return 0;
  return Math.min(2.0, Math.max(0, Math.pow(10, db / 20)));
}

function linearGainToDb(gain: number): number {
  if (gain <= 0.0001) return -60;
  return Math.max(-60, Math.min(6, 20 * Math.log10(gain)));
}

export const TracktionEngineDeck: React.FC<TracktionEngineDeckProps> = ({ onLog }) => {
  const [snapshot, setSnapshot] = useState<TracktionEditSnapshot | null>(null);
  const [isLiveTracktion, setIsLiveTracktion] = useState<boolean>(false);
  const [testBenchMode, setTestBenchMode] = useState<boolean>(false);
  const [mockSnap, setMockSnap] = useState<TracktionEditSnapshot>(PREVIEW_SNAPSHOT);
  const [editingTrackIdx, setEditingTrackIdx] = useState<number | null>(null);
  const [draftTrackName, setDraftTrackName] = useState<string>('');
  const [draggedPlugin, setDraggedPlugin] = useState<{ trackIdx: number; pluginIdx: number } | null>(null);
  const [autoGuiTarget, setAutoGuiTarget] = useState<{ trackIdx: number; pluginIdx: number; pluginName: string; pluginType: string } | null>(null);
  const [autoGuiParams, setAutoGuiParams] = useState<TracktionPluginParamInfo[]>([]);
  const [mcpStatus, setMcpStatus] = useState<{ running: boolean; port: number; writesEnabled: boolean } | null>(null);
  const [lastMcpSummary, setLastMcpSummary] = useState<string>('');
  const [dslOpen, setDslOpen] = useState<boolean>(false);
  const [tempoBeatDraft, setTempoBeatDraft] = useState<string>('16');
  const [tempoBpmDraft, setTempoBpmDraft] = useState<string>('174');

  const jb = JuceBridge.getInstance();
  const isInteractive = isLiveTracktion || testBenchMode;

  const refreshSnapshot = useCallback(async () => {
    const snap = await jb.getTracktionEditSnapshot();
    if (snap && snap.backend === 'Tracktion Engine') {
      setSnapshot(snap);
      setIsLiveTracktion(true);
    }
  }, [jb]);

  useEffect(() => {
    void refreshSnapshot();
    void jb.getMcpBridgeStatus().then((st) => {
      if (st && typeof st.port === 'number') setMcpStatus(st);
    });
    const unsub = jb.on('tracktionEditChanged', (data: TracktionEditSnapshot) => {
      if (data && Array.isArray(data.tracks)) {
        setSnapshot(data);
        setIsLiveTracktion(true);
      }
    });
    const unsubMcp = jb.on('mcpActivity', (ev: { method?: string; summary?: string }) => {
      if (ev?.summary) {
        setLastMcpSummary(ev.summary);
        onLog?.(`🤖 MCP (${ev.method || 'v3'}): ${ev.summary}`, 'info');
      }
      void refreshSnapshot();
    });
    return () => {
      unsub();
      unsubMcp();
    };
  }, [jb, refreshSnapshot, onLog]);

  // Decoupled UI Test Bench playhead & simulated peak meter loop
  useEffect(() => {
    if (!testBenchMode || !mockSnap.isPlaying) return;
    const id = setInterval(() => {
      setMockSnap((prev) => ({
        ...prev,
        playheadBeats: (prev.playheadBeats + (prev.bpm / 60) * 0.08) % 32,
        tracks: prev.tracks.map((t) => ({
          ...t,
          peakL: t.muted ? 0 : Math.min(1, Math.max(0.08, Math.random() * 0.85 * dbToLinearGain(t.volumeDb))),
          peakR: t.muted ? 0 : Math.min(1, Math.max(0.08, Math.random() * 0.85 * dbToLinearGain(t.volumeDb))),
        })),
      }));
    }, 80);
    return () => clearInterval(id);
  }, [testBenchMode, mockSnap.isPlaying]);

  const activeSnap = isLiveTracktion && snapshot ? snapshot : mockSnap;

  const openAutoGui = async (trackIdx: number, pluginIdx: number, pluginName: string, pluginType: string) => {
    setAutoGuiTarget({ trackIdx, pluginIdx, pluginName, pluginType });
    if (isLiveTracktion) {
      const params = await jb.getTracktionPluginParams(trackIdx, pluginIdx);
      setAutoGuiParams(Array.isArray(params) ? params : []);
    } else {
      setAutoGuiParams(
        MOCK_AUTO_GUI_PARAMS[pluginType] ?? [
          { id: 'mix', name: 'Dry/Wet Mix', value: 0.5, min: 0, max: 1, defaultValue: 0.5, label: '50%' },
          { id: 'gain', name: 'Output Gain', value: 0, min: -18, max: 18, defaultValue: 0, label: '0.0 dB' },
        ]
      );
    }
  };

  const handleAutoGuiParamChange = (paramId: string, val: number) => {
    setAutoGuiParams((prev) =>
      prev.map((p) => (p.id === paramId ? { ...p, value: val, label: val.toFixed(2) } : p))
    );
    if (isLiveTracktion && autoGuiTarget) {
      void jb.setTracktionPluginParam(autoGuiTarget.trackIdx, autoGuiTarget.pluginIdx, paramId, val);
    }
  };

  const handleTogglePlay = () => {
    if (isLiveTracktion) {
      void jb.invoke('setTransport', activeSnap.isPlaying ? 'stop' : 'play');
    } else if (testBenchMode) {
      setMockSnap((prev) => ({
        ...prev,
        isPlaying: !prev.isPlaying,
        tracks: prev.isPlaying ? prev.tracks.map((t) => ({ ...t, peakL: 0, peakR: 0 })) : prev.tracks,
      }));
    }
  };

  const handleSeekPlayhead = (beats: number) => {
    if (isLiveTracktion) {
      void jb.setTracktionPlayhead(beats);
    } else if (testBenchMode) {
      setMockSnap((prev) => ({ ...prev, playheadBeats: beats }));
    }
  };

  const handleCycleSpeed = (trackIdx: number, clip: TracktionClipInfo) => {
    const speeds = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];
    const cur = clip.speedRatio ?? 1.0;
    const next = speeds[(speeds.findIndex((s) => Math.abs(s - cur) < 0.05) + 1) % speeds.length];
    if (isLiveTracktion) {
      void jb.setTracktionClipWarp(trackIdx, clip.id, Boolean(clip.autoTempo), next, clip.pitchChange ?? 0);
    } else if (testBenchMode) {
      setMockSnap((prev) => ({
        ...prev,
        tracks: prev.tracks.map((t) =>
          t.index === trackIdx
            ? { ...t, clips: t.clips.map((c) => (c.id === clip.id ? { ...c, speedRatio: next } : c)) }
            : t
        ),
      }));
    }
  };

  const handleCyclePitch = (trackIdx: number, clip: TracktionClipInfo) => {
    const cur = Math.round(clip.pitchChange ?? 0);
    const next = cur >= 12 ? -12 : cur + 2;
    if (isLiveTracktion) {
      void jb.setTracktionClipWarp(trackIdx, clip.id, Boolean(clip.autoTempo), clip.speedRatio ?? 1.0, next);
    } else if (testBenchMode) {
      setMockSnap((prev) => ({
        ...prev,
        tracks: prev.tracks.map((t) =>
          t.index === trackIdx
            ? { ...t, clips: t.clips.map((c) => (c.id === clip.id ? { ...c, pitchChange: next } : c)) }
            : t
        ),
      }));
    }
  };

  const handleMovePlugin = (trackIdx: number, fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    if (isLiveTracktion) {
      void jb.moveTracktionPlugin(trackIdx, fromIdx, toIdx);
    } else if (testBenchMode) {
      setMockSnap((prev) => ({
        ...prev,
        tracks: prev.tracks.map((t) => {
          if (t.index !== trackIdx) return t;
          const next = [...t.plugins];
          const [moved] = next.splice(fromIdx, 1);
          next.splice(toIdx, 0, moved);
          return { ...t, plugins: next.map((p, idx) => ({ ...p, index: idx })) };
        }),
      }));
    }
  };

  const handleDeleteClip = (trackIdx: number, clipId: string) => {
    if (isLiveTracktion) {
      void jb.deleteTracktionClip(trackIdx, clipId);
    } else if (testBenchMode) {
      setMockSnap((prev) => ({
        ...prev,
        tracks: prev.tracks.map((t) =>
          t.index === trackIdx ? { ...t, clips: t.clips.filter((c) => c.id !== clipId) } : t
        ),
      }));
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#080910] text-gray-200 rounded-xl border border-emerald-500/30 shadow-2xl overflow-hidden font-mono">
      {/* Top Tracktion Engine Bar */}
      <div className="px-4 py-2.5 bg-[#0d101c] border-b border-emerald-500/30 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center space-x-2.5">
          <span className="text-sm font-black text-emerald-300 uppercase tracking-wider">
            ⚡ Tracktion Engine te::Edit Mirror
          </span>
          <span className={`text-[10px] px-2 py-0.5 rounded border font-bold ${
            isLiveTracktion
              ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50'
              : testBenchMode
                ? 'bg-fuchsia-950/80 text-fuchsia-300 border-fuchsia-500/50'
                : 'bg-amber-950/80 text-amber-300 border-amber-500/50'
          }`}>
            {isLiveTracktion
              ? `LIVE • ${activeSnap.bpm.toFixed(1)} BPM • Beat ${(activeSnap.playheadBeats ?? 0).toFixed(2)} • ${activeSnap.tracks.length} Tracks`
              : testBenchMode
                ? `TEST BENCH • ${activeSnap.bpm.toFixed(1)} BPM • Beat ${(activeSnap.playheadBeats ?? 0).toFixed(2)}`
                : 'PREVIEW MODE'}
          </span>
          {!isLiveTracktion && (
            <button
              type="button"
              onClick={() => setTestBenchMode((v) => !v)}
              className={`text-[10px] px-2 py-0.5 rounded border font-bold transition ${
                testBenchMode
                  ? 'bg-fuchsia-600 text-white border-fuchsia-300'
                  : 'bg-[#15192a] text-fuchsia-300 border-fuchsia-600/50 hover:bg-fuchsia-950'
              }`}
              title="Toggle Decoupled UI Test Bench (interactive mock state without C++ rebuild)"
            >
              🧪 {testBenchMode ? 'Test Bench ON' : 'Test Bench'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
          <button
            type="button"
            disabled={!isInteractive}
            onClick={handleTogglePlay}
            className={`px-2.5 py-1 rounded border transition disabled:opacity-40 ${
              activeSnap.isPlaying
                ? 'bg-red-600 text-white border-red-300'
                : 'bg-emerald-600 text-black border-emerald-300'
            }`}
            title="Start or stop Tracktion Engine transport"
          >
            {activeSnap.isPlaying ? '■ Stop TE' : '▶ Play TE'}
          </button>
          <button
            type="button"
            disabled={!isLiveTracktion}
            onClick={() => void jb.tracktionRecord(!activeSnap.isPlaying)}
            className="px-2 py-1 rounded bg-red-950/80 hover:bg-red-700 border border-red-500/60 text-red-200 disabled:opacity-40"
            title="Start/Stop Live Audio & MIDI Recording in Tracktion Engine"
          >
            ● Rec
          </button>
          <button
            type="button"
            disabled={!isLiveTracktion}
            onClick={() => void jb.openTracktionAudioSettings()}
            className="px-2 py-1 rounded bg-indigo-950/80 hover:bg-indigo-800 border border-indigo-500/50 text-indigo-200 disabled:opacity-40"
            title="Open ASIO / WASAPI Audio & MIDI Hardware Settings"
          >
            🎛️ Audio I/O
          </button>
          <button
            type="button"
            onClick={() => setDslOpen(true)}
            className="px-2 py-1 rounded bg-cyan-950/80 hover:bg-cyan-800 border border-cyan-500/50 text-cyan-200 font-bold"
            title="Open MAGDA-Style Symbolic Command DSL & Undo Inspector"
          >
            ⌘ DSL Console
          </button>
          <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0c0e1a] border border-slate-700/80">
            <span className="text-[9px] text-slate-400">Tempo@Beat</span>
            <input
              type="number"
              value={tempoBeatDraft}
              onChange={(e) => setTempoBeatDraft(e.target.value)}
              className="w-10 px-1 py-0.5 bg-slate-950 border border-slate-700 rounded text-[10px] text-cyan-200 text-center"
              title="Beat position for tempo change"
            />
            <input
              type="number"
              value={tempoBpmDraft}
              onChange={(e) => setTempoBpmDraft(e.target.value)}
              className="w-12 px-1 py-0.5 bg-slate-950 border border-slate-700 rounded text-[10px] text-emerald-200 text-center"
              title="Target BPM"
            />
            <button
              type="button"
              disabled={!isLiveTracktion}
              onClick={() => {
                const b = Number(tempoBeatDraft) || 0;
                const bpm = Number(tempoBpmDraft) || 174;
                void jb.addTracktionTempoChange(b, bpm).then(() => {
                  onLog?.(`⏱️ Added Tracktion tempo point: ${bpm} BPM @ beat ${b}`, 'success');
                  void refreshSnapshot();
                });
              }}
              className="px-1.5 py-0.5 rounded bg-emerald-900/70 hover:bg-emerald-700 text-emerald-100 disabled:opacity-40"
              title="Insert tempo map change in Tracktion Edit"
            >
              +BPM
            </button>
          </div>
          <DslCommandConsoleModal
            isOpen={dslOpen}
            onClose={() => {
              setDslOpen(false);
              void refreshSnapshot();
            }}
            onLog={onLog}
          />
          <button
            type="button"
            disabled={!isLiveTracktion}
            onClick={() => void jb.renderTracktionMasterWav().then((res) => onLog?.(res?.success ? `💿 Rendered Master WAV: ${res.path}` : '❌ Render failed', res?.success ? 'success' : 'error'))}
            className="px-2 py-1 rounded bg-amber-950/80 hover:bg-amber-800 border border-amber-500/50 text-amber-200 disabled:opacity-40"
            title="Bounce Master Mix to 24-bit WAV via Tracktion te::Renderer"
          >
            💿 Bounce WAV
          </button>
          <button
            type="button"
            disabled={!isLiveTracktion}
            onClick={() => void jb.renderTracktionStems().then((res) => onLog?.(res?.success ? `🎛️ Exported ${res.count} WAV Stems to ${res.dir}` : '❌ Stem export failed', res?.success ? 'success' : 'error'))}
            className="px-2 py-1 rounded bg-orange-950/80 hover:bg-orange-800 border border-orange-500/50 text-orange-200 disabled:opacity-40"
            title="Export every unmuted track as an individual 24-bit WAV stem"
          >
            🎛️ Stems
          </button>
          <button
            type="button"
            disabled={!isLiveTracktion || !activeSnap.canUndo}
            onClick={() => void jb.tracktionUndo()}
            className="px-2 py-1 rounded bg-[#141828] hover:bg-purple-900/50 border border-white/10 text-gray-200 disabled:opacity-40"
            title="Tracktion Edit Undo"
          >
            ↶ Undo
          </button>
          <button
            type="button"
            disabled={!isLiveTracktion || !activeSnap.canRedo}
            onClick={() => void jb.tracktionRedo()}
            className="px-2 py-1 rounded bg-[#141828] hover:bg-purple-900/50 border border-white/10 text-gray-200 disabled:opacity-40"
            title="Tracktion Edit Redo"
          >
            ↷ Redo
          </button>
          <button
            type="button"
            disabled={!isLiveTracktion}
            onClick={() => void jb.loadTracktionEdit().then((res) => onLog?.(res?.success ? `📂 Loaded ${res.path}` : '❌ Failed to load Edit', res?.success ? 'success' : 'error'))}
            className="px-2 py-1 rounded bg-sky-950/80 hover:bg-sky-800 border border-sky-500/50 text-sky-200 disabled:opacity-40"
            title="Open a saved .tracktionedit session file"
          >
            📂 Open .tracktionedit
          </button>
          <button
            type="button"
            disabled={!isLiveTracktion}
            onClick={() => void jb.saveTracktionEdit().then((ok) => onLog?.(ok ? `💾 Saved ${activeSnap.sessionPath}` : '❌ Failed to save Edit', ok ? 'success' : 'error'))}
            className="px-2 py-1 rounded bg-emerald-950/80 hover:bg-emerald-800 border border-emerald-500/50 text-emerald-200 disabled:opacity-40"
            title={`Save native ValueTree XML to ${activeSnap.sessionPath}`}
          >
            💾 Save .tracktionedit
          </button>
          <button
            type="button"
            disabled={!isInteractive}
            onClick={() => {
              if (isLiveTracktion) {
                void jb.addTracktionAudioTrack().then(() => onLog?.('➕ Added new Tracktion Audio Track', 'success'));
              } else if (testBenchMode) {
                setMockSnap((prev) => ({
                  ...prev,
                  tracks: [
                    ...prev.tracks,
                    { index: prev.tracks.length, id: `t${prev.tracks.length}`, name: `Track ${prev.tracks.length + 1}`, muted: false, solo: false, frozen: false, volumeDb: 0, pan: 0, peakL: 0, peakR: 0, plugins: [], clips: [] },
                  ],
                }));
              }
            }}
            className="px-2 py-1 rounded bg-cyan-950/80 hover:bg-cyan-800 border border-cyan-500/50 text-cyan-200 disabled:opacity-40"
            title="Append a new te::AudioTrack to the live Edit"
          >
            + Track
          </button>
          {isLiveTracktion && mcpStatus?.running && (
            <button
              type="button"
              onClick={() => {
                const next = !mcpStatus.writesEnabled;
                void jb.setMcpWritesEnabled(next).then(() => {
                  setMcpStatus((prev) => (prev ? { ...prev, writesEnabled: next } : prev));
                  onLog?.(next ? '🤖 MCP Live writes RESUMED' : '🔒 MCP Live writes PAUSED (read-only)', 'info');
                });
              }}
              className={`px-2 py-1 rounded border text-[10px] font-bold transition ${
                mcpStatus.writesEnabled
                  ? 'bg-emerald-950/80 hover:bg-emerald-900 border-emerald-400/60 text-emerald-200'
                  : 'bg-amber-950/80 hover:bg-amber-900 border-amber-400/60 text-amber-200'
              }`}
              title={
                lastMcpSummary
                  ? `Last AI MCP action: ${lastMcpSummary} (Click to toggle write lock)`
                  : `Antigravity MCP Live Bridge listening on 127.0.0.1:${mcpStatus.port} (Click to toggle write lock)`
              }
            >
              {mcpStatus.writesEnabled ? `🟢 MCP :${mcpStatus.port}` : `🔒 MCP RO :${mcpStatus.port}`}
            </button>
          )}
        </div>
      </div>

      {/* Interactive Transport Timeline Scrub Bar (32 Beats / 8 Bars) */}
      <div className="px-4 py-1.5 bg-[#0a0d17] border-b border-white/10 flex items-center gap-3 text-[9px]">
        <span className="text-emerald-300 font-bold w-16">TIMELINE</span>
        <div
          className="relative flex-1 h-4 bg-[#111626] rounded border border-white/10 cursor-pointer overflow-hidden"
          title="Click anywhere to seek Tracktion Engine playhead (8-bar ruler)"
          onClick={(e) => {
            if (!isInteractive) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const norm = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            handleSeekPlayhead(Math.round(norm * 32 * 4) / 4);
          }}
        >
          {[0, 4, 8, 12, 16, 20, 24, 28].map((b) => (
            <div
              key={b}
              style={{ left: `${(b / 32) * 100}%` }}
              className="absolute top-0 bottom-0 border-l border-white/15 pl-1 text-[8px] text-gray-500 select-none"
            >
              {b / 4 + 1}
            </div>
          ))}
          <div
            style={{ left: `${((activeSnap.playheadBeats % 32) / 32) * 100}%` }}
            className="absolute top-0 bottom-0 w-0.5 bg-emerald-400 shadow-[0_0_8px_#34d399]"
          />
        </div>
        <span className="text-gray-400 w-16 text-right">{(activeSnap.playheadBeats ?? 0).toFixed(2)} b</span>
      </div>

      {!isLiveTracktion && !testBenchMode && (
        <div className="px-4 py-2 bg-amber-950/50 border-b border-amber-500/40 text-[11px] text-amber-200">
          ⚠️ Preview layout shown. Launch <code>build_v3/NeuroModV3_Tracktion_artefacts/Debug/NeuroMod v3.exe</code> or click <strong>🧪 Test Bench</strong> to test UI interactions immediately.
        </div>
      )}

      {/* Universal Auto-GUI Drawer for te::Plugin::getAutomatableParameters() */}
      {autoGuiTarget && (
        <div className="px-4 py-2.5 bg-[#101526] border-b border-cyan-500/40 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-black text-cyan-300">
              🎛️ Auto-GUI: {autoGuiTarget.pluginName} <span className="text-[10px] text-gray-400">(Track {autoGuiTarget.trackIdx + 1})</span>
            </span>
            <button
              type="button"
              onClick={() => setAutoGuiTarget(null)}
              className="text-xs px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-gray-300"
            >
              ✕ Close
            </button>
          </div>
          {autoGuiParams.length === 0 ? (
            <div className="text-[10px] text-gray-400 italic">No automatable parameters exposed by this plugin.</div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              {autoGuiParams.map((param) => (
                <div key={param.id} className="bg-[#090c14] p-2 rounded border border-white/10 space-y-1 text-[10px]">
                  <div className="flex items-center justify-between">
                    <span className="text-gray-200 font-bold truncate">{param.name}</span>
                    <span className="text-cyan-300">{param.label}</span>
                  </div>
                  <input
                    type="range"
                    min={param.min}
                    max={param.max}
                    step={(param.max - param.min) / 200 || 0.01}
                    value={param.value}
                    onChange={(e) => handleAutoGuiParamChange(param.id, parseFloat(e.target.value))}
                    onDoubleClick={() => handleAutoGuiParamChange(param.id, param.defaultValue)}
                    className="w-full h-1 bg-gray-700 accent-cyan-400 rounded cursor-pointer"
                    title={`${param.name} (Double-click to reset)`}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Track Cards Grid */}
      <div className="flex-1 overflow-y-auto p-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 custom-scrollbar">
        {activeSnap.tracks.map((track: TracktionTrackInfo) => {
          const linearVol = dbToLinearGain(track.volumeDb ?? 0);
          const peakL = Math.max(0, Math.min(1, track.peakL ?? 0));
          const peakR = Math.max(0, Math.min(1, track.peakR ?? 0));

          return (
            <div
              key={track.id}
              className="bg-[#101320] rounded-lg border border-white/10 p-3 flex flex-col justify-between space-y-2.5 shadow-lg"
            >
              {/* Track Header */}
              <div className="flex items-center justify-between gap-1 border-b border-white/10 pb-2">
                {editingTrackIdx === track.index ? (
                  <input
                    type="text"
                    autoFocus
                    value={draftTrackName}
                    onChange={(e) => setDraftTrackName(e.target.value)}
                    onBlur={() => {
                      const trimmed = draftTrackName.trim();
                      if (trimmed && trimmed !== track.name) {
                        if (isLiveTracktion) {
                          void jb.renameTracktionTrack(track.index, trimmed);
                        } else if (testBenchMode) {
                          setMockSnap((prev) => ({
                            ...prev,
                            tracks: prev.tracks.map((t) => (t.index === track.index ? { ...t, name: trimmed } : t)),
                          }));
                        }
                      }
                      setEditingTrackIdx(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const trimmed = draftTrackName.trim();
                        if (trimmed && trimmed !== track.name) {
                          if (isLiveTracktion) {
                            void jb.renameTracktionTrack(track.index, trimmed);
                          } else if (testBenchMode) {
                            setMockSnap((prev) => ({
                              ...prev,
                              tracks: prev.tracks.map((t) => (t.index === track.index ? { ...t, name: trimmed } : t)),
                            }));
                          }
                        }
                        setEditingTrackIdx(null);
                      } else if (e.key === 'Escape') {
                        setEditingTrackIdx(null);
                      }
                    }}
                    className="bg-[#0a0c14] text-xs font-bold text-emerald-200 border border-emerald-500/60 rounded px-1.5 py-0.5 w-full outline-none"
                  />
                ) : (
                  <span
                    className="text-xs font-black text-white truncate cursor-text"
                    title={`${track.name} (Double-click to rename)`}
                    onDoubleClick={() => {
                      if (!isInteractive) return;
                      setEditingTrackIdx(track.index);
                      setDraftTrackName(track.name);
                    }}
                  >
                    {track.index + 1}. {track.name}
                  </span>
                )}
                <div className="flex items-center space-x-1 text-[9px] font-bold flex-shrink-0">
                  <button
                    type="button"
                    disabled={!isInteractive}
                    onClick={() => {
                      if (isLiveTracktion) void jb.freezeTrack(track.index, !track.frozen);
                      else if (testBenchMode) setMockSnap((prev) => ({ ...prev, tracks: prev.tracks.map((t) => (t.index === track.index ? { ...t, frozen: !t.frozen } : t)) }));
                    }}
                    className={`px-1.5 py-0.5 rounded border ${
                      track.frozen ? 'bg-sky-500 text-black border-sky-300' : 'bg-[#171b2c] text-sky-300 border-sky-800/60'
                    }`}
                    title="Freeze / Unfreeze track in Tracktion Engine"
                  >
                    ❄️
                  </button>
                  <button
                    type="button"
                    disabled={!isInteractive}
                    onClick={() => {
                      if (isLiveTracktion) void jb.setTracktionTrackSolo(track.index, !track.solo);
                      else if (testBenchMode) setMockSnap((prev) => ({ ...prev, tracks: prev.tracks.map((t) => (t.index === track.index ? { ...t, solo: !t.solo } : t)) }));
                    }}
                    className={`px-1.5 py-0.5 rounded border ${
                      track.solo ? 'bg-amber-400 text-black border-amber-200' : 'bg-[#171b2c] text-gray-300 border-white/10'
                    }`}
                    title="Solo Track"
                  >
                    S
                  </button>
                  <button
                    type="button"
                    disabled={!isInteractive}
                    onClick={() => {
                      if (isLiveTracktion) void jb.setTracktionTrackMute(track.index, !track.muted);
                      else if (testBenchMode) setMockSnap((prev) => ({ ...prev, tracks: prev.tracks.map((t) => (t.index === track.index ? { ...t, muted: !t.muted } : t)) }));
                    }}
                    className={`px-1.5 py-0.5 rounded border ${
                      track.muted ? 'bg-red-600 text-white border-red-400' : 'bg-[#171b2c] text-gray-300 border-white/10'
                    }`}
                    title="Mute Track"
                  >
                    M
                  </button>
                </div>
              </div>

              {/* Live Stereo Peak Meters + Volume & Pan */}
              <div className="space-y-1.5 text-[9px] bg-[#0a0c14] p-2 rounded border border-white/5">
                <div className="space-y-0.5" title="Live Stereo Peak Meter (L/R)">
                  <div className="h-1 bg-slate-900 rounded overflow-hidden">
                    <div
                      style={{ width: `${Math.round(peakL * 100)}%` }}
                      className={`h-full transition-all duration-75 ${peakL > 0.88 ? 'bg-red-500' : peakL > 0.65 ? 'bg-amber-400' : 'bg-emerald-400'}`}
                    />
                  </div>
                  <div className="h-1 bg-slate-900 rounded overflow-hidden">
                    <div
                      style={{ width: `${Math.round(peakR * 100)}%` }}
                      className={`h-full transition-all duration-75 ${peakR > 0.88 ? 'bg-red-500' : peakR > 0.65 ? 'bg-amber-400' : 'bg-emerald-400'}`}
                    />
                  </div>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="text-gray-400 w-7">VOL</span>
                  <input
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.01"
                    disabled={!isInteractive}
                    value={linearVol}
                    onChange={(e) => {
                      const g = parseFloat(e.target.value);
                      if (isLiveTracktion) void jb.setTrackVolume(track.index, g);
                      else if (testBenchMode) setMockSnap((prev) => ({ ...prev, tracks: prev.tracks.map((t) => (t.index === track.index ? { ...t, volumeDb: linearGainToDb(g) } : t)) }));
                    }}
                    onDoubleClick={() => {
                      if (isLiveTracktion) void jb.setTrackVolume(track.index, 1.0);
                      else if (testBenchMode) setMockSnap((prev) => ({ ...prev, tracks: prev.tracks.map((t) => (t.index === track.index ? { ...t, volumeDb: 0 } : t)) }));
                    }}
                    className="flex-1 h-1 bg-gray-700 accent-emerald-400 rounded cursor-pointer"
                    title={`Track Volume (${(track.volumeDb ?? 0).toFixed(1)} dB) — Double-click to reset to 0 dB`}
                  />
                  <span className="text-emerald-300 w-12 text-right">{(track.volumeDb ?? 0).toFixed(1)}dB</span>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="text-gray-400 w-7">PAN</span>
                  <input
                    type="range"
                    min="-1"
                    max="1"
                    step="0.05"
                    disabled={!isInteractive}
                    value={track.pan ?? 0}
                    onChange={(e) => {
                      const p = parseFloat(e.target.value);
                      if (isLiveTracktion) void jb.setTracktionTrackPan(track.index, p);
                      else if (testBenchMode) setMockSnap((prev) => ({ ...prev, tracks: prev.tracks.map((t) => (t.index === track.index ? { ...t, pan: p } : t)) }));
                    }}
                    onDoubleClick={() => {
                      if (isLiveTracktion) void jb.setTracktionTrackPan(track.index, 0.0);
                      else if (testBenchMode) setMockSnap((prev) => ({ ...prev, tracks: prev.tracks.map((t) => (t.index === track.index ? { ...t, pan: 0 } : t)) }));
                    }}
                    className="flex-1 h-1 bg-gray-700 accent-purple-400 rounded cursor-pointer"
                    title="Track Pan — Double-click to center"
                  />
                  <span className="text-purple-300 w-12 text-right">{Math.round((track.pan ?? 0) * 100)}</span>
                </div>
              </div>

              {/* Live te::PluginList Chain (Drag-and-Drop Reorder + Auto-GUI) */}
              <div className="space-y-1 bg-[#0a0c14] p-2 rounded border border-white/5 text-[9px]">
                <div className="flex items-center justify-between gap-1 text-cyan-300 font-bold uppercase">
                  <span>Plugins ({track.plugins.length})</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={!isLiveTracktion}
                      onClick={() => void jb.browseAndLoadTracktionVst3(track.index).then((res) => {
                        if (res?.success) onLog?.(`🔌 Loaded VST3 "${res.name}" onto ${track.name}`, 'success');
                      })}
                      className="px-1.5 py-0.5 rounded bg-purple-950/80 hover:bg-purple-800 border border-purple-500/50 text-purple-200 disabled:opacity-40"
                      title="Browse and load a 3rd-party .vst3 plugin onto this Tracktion track"
                    >
                      + VST3
                    </button>
                    <select
                      defaultValue=""
                      disabled={!isInteractive}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        if (isLiveTracktion) {
                          void jb.addTracktionFx(track.index, val);
                        } else if (testBenchMode) {
                          const found = TE_PLUGIN_CATALOG.find((c) => c.type === val);
                          setMockSnap((prev) => ({
                            ...prev,
                            tracks: prev.tracks.map((t) =>
                              t.index === track.index
                                ? { ...t, plugins: [...t.plugins, { index: t.plugins.length, id: `p-${Date.now()}`, name: found?.label ?? val, type: val, enabled: true }] }
                                : t
                            ),
                          }));
                        }
                        e.target.value = '';
                      }}
                      className="bg-[#141826] border border-cyan-700/50 rounded px-1 py-0.5 text-[9px] text-cyan-200 outline-none max-w-[90px]"
                      title="Insert NeuroMod Synth, Tracktion FX, or Airwindows FX onto this track"
                    >
                      <option value="">+ FX...</option>
                      {TE_PLUGIN_CATALOG.map((p) => (
                        <option key={p.type} value={p.type}>{p.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
                {track.plugins.length === 0 ? (
                  <div className="text-gray-500 italic">No plugins inserted</div>
                ) : (
                  <div className="space-y-1 max-h-28 overflow-y-auto custom-scrollbar">
                    {track.plugins.map((plug) => (
                      <div
                        key={plug.id}
                        draggable={isInteractive}
                        onDragStart={() => setDraggedPlugin({ trackIdx: track.index, pluginIdx: plug.index })}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (draggedPlugin && draggedPlugin.trackIdx === track.index) {
                            handleMovePlugin(track.index, draggedPlugin.pluginIdx, plug.index);
                          }
                          setDraggedPlugin(null);
                        }}
                        className={`flex items-center justify-between px-1.5 py-0.5 rounded border cursor-grab ${
                          plug.enabled
                            ? 'bg-purple-950/40 border-purple-500/40 text-purple-100'
                            : 'bg-gray-900/50 border-gray-700 text-gray-500 line-through'
                        }`}
                        title="Drag to reorder plugin chain • Click 🎛️ for Auto-GUI sliders"
                      >
                        <button
                          type="button"
                          disabled={!isInteractive}
                          onClick={() => void openAutoGui(track.index, plug.index, plug.name, plug.type)}
                          className="truncate pr-1 text-left flex-1 hover:text-cyan-300"
                        >
                          {plug.name}
                        </button>
                        <div className="flex items-center space-x-1 flex-shrink-0">
                          <button
                            type="button"
                            disabled={!isInteractive}
                            onClick={() => void openAutoGui(track.index, plug.index, plug.name, plug.type)}
                            className="text-amber-300 hover:text-white"
                            title="Open Auto-GUI Parameter Sliders"
                          >
                            🎛️
                          </button>
                          <button
                            type="button"
                            disabled={!isLiveTracktion}
                            onClick={() => void jb.openTracktionPluginWindow(track.index, plug.index)}
                            className="text-cyan-300 hover:text-white disabled:opacity-30"
                            title="Open native plugin editor window"
                          >
                            🪟
                          </button>
                          <button
                            type="button"
                            disabled={!isInteractive}
                            onClick={() => {
                              if (isLiveTracktion) void jb.toggleTracktionPluginBypass(track.index, plug.index);
                              else if (testBenchMode) setMockSnap((prev) => ({
                                ...prev,
                                tracks: prev.tracks.map((t) =>
                                  t.index === track.index
                                    ? { ...t, plugins: t.plugins.map((p) => (p.id === plug.id ? { ...p, enabled: !p.enabled } : p)) }
                                    : t
                                ),
                              }));
                            }}
                            className="text-emerald-300 hover:text-white"
                            title="Bypass / Enable plugin"
                          >
                            ⏻
                          </button>
                          <button
                            type="button"
                            disabled={!isInteractive}
                            onClick={() => {
                              if (isLiveTracktion) void jb.removeTracktionPlugin(track.index, plug.index);
                              else if (testBenchMode) setMockSnap((prev) => ({
                                ...prev,
                                tracks: prev.tracks.map((t) =>
                                  t.index === track.index
                                    ? { ...t, plugins: t.plugins.filter((p) => p.id !== plug.id).map((p, i) => ({ ...p, index: i })) }
                                    : t
                                ),
                              }));
                            }}
                            className="text-red-400 hover:text-white"
                            title="Remove plugin"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Live te::Clip List (Audio + MIDI + SoundTouch/Elastique Warp) */}
              <div className="space-y-1 bg-[#0a0c14] p-2 rounded border border-white/5 text-[9px]">
                <div className="flex items-center justify-between text-sky-300 font-bold uppercase">
                  <span>Clips ({track.clips.length})</span>
                  <button
                    type="button"
                    disabled={!isLiveTracktion}
                    onClick={() => void jb.browseAndImportTracktionAudio(track.index).then((res) => {
                      if (res?.success) onLog?.(`🌊 Imported Audio Clip into ${track.name}`, 'success');
                    })}
                    className="px-1.5 py-0.5 rounded bg-sky-950/80 hover:bg-sky-800 border border-sky-500/50 text-sky-200 disabled:opacity-40"
                    title="Browse and import WAV/MP3/FLAC/AIFF/OGG clip into this Tracktion track"
                  >
                    + Audio
                  </button>
                </div>
                {track.clips.length === 0 ? (
                  <div className="text-gray-500 italic">No clips on track</div>
                ) : (
                  <div className="space-y-1 max-h-28 overflow-y-auto custom-scrollbar">
                    {track.clips.map((clip) => (
                      <div key={clip.id} className="p-1.5 rounded bg-[#121624] border border-sky-500/30 space-y-1">
                        <div className="flex items-center justify-between text-white gap-1">
                          <span className="truncate">{clip.type === 'audio' ? '🌊' : '🎹'} {clip.name}</span>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <span className="text-gray-400">{clip.lengthBeats.toFixed(1)}b</span>
                            <button
                              type="button"
                              disabled={!isInteractive}
                              onClick={() => handleDeleteClip(track.index, clip.id)}
                              className="text-red-400 hover:text-white px-0.5"
                              title="Delete clip from track"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                        {clip.type === 'audio' && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!isInteractive}
                              onClick={() => {
                                if (isLiveTracktion) {
                                  void jb.setTracktionClipWarp(track.index, clip.id, !clip.autoTempo, clip.speedRatio ?? 1.0, clip.pitchChange ?? 0);
                                } else if (testBenchMode) {
                                  setMockSnap((prev) => ({
                                    ...prev,
                                    tracks: prev.tracks.map((t) =>
                                      t.index === track.index
                                        ? { ...t, clips: t.clips.map((c) => (c.id === clip.id ? { ...c, autoTempo: !c.autoTempo } : c)) }
                                        : t
                                    ),
                                  }));
                                }
                              }}
                              className={`px-1 rounded border text-[8px] font-bold ${
                                clip.autoTempo ? 'bg-emerald-500 text-black border-emerald-300' : 'bg-slate-800 text-gray-300 border-white/10'
                              }`}
                              title="Toggle Tracktion Auto-Tempo Beat Sync"
                            >
                              AUTO-BPM
                            </button>
                            <button
                              type="button"
                              disabled={!isInteractive}
                              onClick={() => handleCycleSpeed(track.index, clip)}
                              onDoubleClick={() => {
                                if (isLiveTracktion) void jb.setTracktionClipWarp(track.index, clip.id, Boolean(clip.autoTempo), 1.0, clip.pitchChange ?? 0);
                                else if (testBenchMode) setMockSnap((prev) => ({ ...prev, tracks: prev.tracks.map((t) => (t.index === track.index ? { ...t, clips: t.clips.map((c) => (c.id === clip.id ? { ...c, speedRatio: 1.0 } : c)) } : t)) }));
                              }}
                              className="px-1 rounded bg-slate-800 border border-white/10 text-cyan-200 text-[8px]"
                              title="Click to cycle speed • Double-click to reset to 1.00×"
                            >
                              {(clip.speedRatio ?? 1.0).toFixed(2)}×
                            </button>
                            <button
                              type="button"
                              disabled={!isInteractive}
                              onClick={() => handleCyclePitch(track.index, clip)}
                              onDoubleClick={() => {
                                if (isLiveTracktion) void jb.setTracktionClipWarp(track.index, clip.id, Boolean(clip.autoTempo), clip.speedRatio ?? 1.0, 0);
                                else if (testBenchMode) setMockSnap((prev) => ({ ...prev, tracks: prev.tracks.map((t) => (t.index === track.index ? { ...t, clips: t.clips.map((c) => (c.id === clip.id ? { ...c, pitchChange: 0 } : c)) } : t)) }));
                              }}
                              className="px-1 rounded bg-slate-800 border border-white/10 text-purple-200 text-[8px]"
                              title="Click to cycle pitch • Double-click to reset to 0st"
                            >
                              {(clip.pitchChange ?? 0) >= 0 ? `+${Math.round(clip.pitchChange ?? 0)}` : Math.round(clip.pitchChange ?? 0)}st
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
