import React, { useCallback, useEffect, useState } from 'react';
import { JuceBridge } from '../services/JuceBridge';
import { CanvasWaveform } from './arranger/CanvasWaveform';

interface NativeAudioClipItem {
  id: string;
  name: string;
  trackIndex: number;
  startSample: number;
  lengthSamples: number;
  sourceOffsetSamples?: number;
  fadeInSamples?: number;
  fadeOutSamples?: number;
  gain: number;
  playbackRate?: number;
  pitchSemitones?: number;
  warpEnabled?: boolean;
  reversed?: boolean;
  muted?: boolean;
  sampleRate: number;
  peaks?: number[];
}

interface WaveformEditorPanelProps {
  bpm: number;
}

/**
 * Dedicated Bottom-Dock Audio Clip & Waveform Editor
 * Modeled after MAGDA's WaveformGridComponent (g:/magda-core/magda/daw/ui/components/waveform/WaveformGridComponent.hpp).
 */
export const WaveformEditorPanel: React.FC<WaveformEditorPanelProps> = ({ bpm }) => {
  const [clips, setClips] = useState<NativeAudioClipItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [highResPeaks, setHighResPeaks] = useState<number[]>([]);
  const [horizontalZoom, setHorizontalZoom] = useState<number>(1.0);
  const [verticalZoom, setVerticalZoom] = useState<number>(1.0);
  const [relativeRuler, setRelativeRuler] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);

  const refreshClips = useCallback(async () => {
    const jb = JuceBridge.getInstance();
    if (!jb.isNative()) return;
    setLoading(true);
    try {
      const list = await jb.getAudioClips();
      if (Array.isArray(list)) {
        setClips(list as NativeAudioClipItem[]);
        if (list.length > 0 && (!selectedId || !list.some((c: any) => c.id === selectedId))) {
          setSelectedId((list[0] as NativeAudioClipItem).id);
        }
      }
    } catch (_) {
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    void refreshClips();
    const onOpenEditor = (ev: Event) => {
      const detail = (ev as CustomEvent<{ clipId?: string }>).detail;
      if (detail?.clipId) {
        setSelectedId(detail.clipId);
        void refreshClips();
      }
    };
    window.addEventListener('neuromod:openAudioEditor', onOpenEditor);
    const jb = JuceBridge.getInstance();
    if (!jb.isNative()) {
      return () => window.removeEventListener('neuromod:openAudioEditor', onOpenEditor);
    }
    const unsub = jb.on('tracktionEditChanged', () => {
      void refreshClips();
    });
    return () => {
      window.removeEventListener('neuromod:openAudioEditor', onOpenEditor);
      unsub();
    };
  }, [refreshClips]);

  const selectedClip = clips.find((c) => c.id === selectedId) ?? clips[0] ?? null;

  useEffect(() => {
    let cancelled = false;
    if (!selectedClip) {
      setHighResPeaks([]);
      return;
    }
    const jb = JuceBridge.getInstance();
    if (!jb.isNative()) {
      setHighResPeaks(selectedClip.peaks ?? []);
      return;
    }
    void jb.getAudioClipWaveform(selectedClip.id, 2048).then((p) => {
      if (!cancelled) {
        setHighResPeaks(p.length > 0 ? p : (selectedClip.peaks ?? []));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedClip?.id]);

  const handleImportAudio = async () => {
    const jb = JuceBridge.getInstance();
    if (!jb.isNative()) return;
    await jb.browseAndImportAudioClip(0, 0);
    await refreshClips();
  };

  const handleUpdateClip = async (patch: Partial<NativeAudioClipItem>) => {
    if (!selectedClip) return;
    const jb = JuceBridge.getInstance();
    const next = { ...selectedClip, ...patch };
    setClips((prev) => prev.map((c) => (c.id === selectedClip.id ? next : c)));
    if (jb.isNative()) {
      await jb.invoke(
        'updateAudioClip',
        selectedClip.id,
        next.trackIndex,
        next.startSample,
        next.lengthSamples,
        next.sourceOffsetSamples ?? 0,
        next.gain,
        next.fadeInSamples ?? 0,
        next.fadeOutSamples ?? 0,
        Boolean(next.muted),
        Boolean(next.reversed),
        next.playbackRate ?? 1.0,
        next.pitchSemitones ?? 0,
        Boolean(next.warpEnabled)
      );
    }
  };

  if (!selectedClip) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center gap-3 bg-[#080b12] text-gray-300 font-mono text-xs p-6">
        <div className="text-cyan-300 text-sm font-bold">Audio Clip & Waveform Editor</div>
        <div className="text-gray-400 text-center max-w-md">
          No audio clips are loaded on Audio 1 yet. Import a WAV/MP3/FLAC file to inspect its high-resolution waveform, trim, pitch-shift, reverse, or warp it.
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void handleImportAudio()}
            className="px-3 py-1.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 font-semibold transition"
          >
            + Import WAV / MP3 to Audio 1
          </button>
          <button
            onClick={() => void refreshClips()}
            className="px-2.5 py-1.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 transition"
          >
            {loading ? 'Refreshing...' : '↻ Refresh'}
          </button>
        </div>
      </div>
    );
  }

  const sr = selectedClip.sampleRate || 44100;
  const durationSec = Math.max(0.05, selectedClip.lengthSamples / sr);
  const durationBeats = durationSec * (bpm / 60);
  const startBeats = (selectedClip.startSample / sr) * (bpm / 60);
  const canvasWidth = Math.max(640, Math.round(durationBeats * 72 * horizontalZoom));
  const barCount = Math.max(1, Math.ceil(durationBeats / 4));

  return (
    <div className="h-full w-full flex flex-col bg-[#080b12] text-gray-200 font-mono text-[11px] overflow-hidden">
      {/* Top Toolbar */}
      <div className="px-3 py-1.5 bg-[#101420] border-b border-white/10 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <select
            value={selectedClip.id}
            onChange={(e) => setSelectedId(e.target.value)}
            className="bg-[#0b0e17] border border-cyan-500/40 rounded px-2 py-0.5 text-cyan-200 text-[11px]"
          >
            {clips.map((c) => (
              <option key={c.id} value={c.id}>
                Audio {c.trackIndex + 1}: {c.name}
              </option>
            ))}
          </select>
          <button
            onClick={() => void handleImportAudio()}
            className="px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200"
          >
            + Import
          </button>
          <button
            onClick={() => setRelativeRuler((r) => !r)}
            className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 border border-white/15 text-gray-300"
            title="Toggle Clip-Relative vs Timeline-Absolute Bar Ruler (MAGDA style)"
          >
            Ruler: {relativeRuler ? 'Relative' : 'Absolute'}
          </button>
        </div>

        {/* Non-destructive Clip Controls */}
        <div className="flex items-center gap-3 flex-wrap">
          <label className="flex items-center gap-1 text-gray-300">
            <span>Gain</span>
            <input
              type="range"
              min={0}
              max={2}
              step={0.02}
              value={selectedClip.gain}
              onChange={(e) => void handleUpdateClip({ gain: parseFloat(e.target.value) })}
              className="w-20 accent-cyan-400"
            />
            <span className="w-9 text-right text-cyan-300">{Math.round(selectedClip.gain * 100)}%</span>
          </label>
          <label className="flex items-center gap-1 text-gray-300">
            <span>Pitch</span>
            <input
              type="range"
              min={-12}
              max={12}
              step={1}
              value={selectedClip.pitchSemitones ?? 0}
              onChange={(e) => void handleUpdateClip({ pitchSemitones: parseInt(e.target.value, 10) })}
              className="w-16 accent-purple-400"
            />
            <span className="w-7 text-right text-purple-300">{selectedClip.pitchSemitones ?? 0}st</span>
          </label>
          <button
            onClick={() => void handleUpdateClip({ reversed: !selectedClip.reversed })}
            className={`px-2 py-0.5 rounded border ${selectedClip.reversed ? 'bg-fuchsia-500/30 border-fuchsia-400 text-fuchsia-200' : 'bg-white/5 border-white/15 text-gray-300'}`}
          >
            Rev
          </button>
          <button
            onClick={() => void handleUpdateClip({ warpEnabled: !selectedClip.warpEnabled })}
            className={`px-2 py-0.5 rounded border ${selectedClip.warpEnabled ? 'bg-amber-500/30 border-amber-400 text-amber-200' : 'bg-white/5 border-white/15 text-gray-300'}`}
          >
            Warp
          </button>
          <label className="flex items-center gap-1 text-gray-400">
            <span>H-Zoom</span>
            <input
              type="range"
              min={0.5}
              max={4}
              step={0.1}
              value={horizontalZoom}
              onChange={(e) => setHorizontalZoom(parseFloat(e.target.value))}
              className="w-16 accent-sky-400"
            />
          </label>
          <label className="flex items-center gap-1 text-gray-400">
            <span>V-Zoom</span>
            <input
              type="range"
              min={0.5}
              max={3}
              step={0.1}
              value={verticalZoom}
              onChange={(e) => setVerticalZoom(parseFloat(e.target.value))}
              className="w-16 accent-emerald-400"
            />
          </label>
        </div>
      </div>

      {/* Scrollable Ruler + High-Res Waveform Viewport */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden p-3">
        <div style={{ width: `${canvasWidth}px` }} className="flex flex-col h-full">
          {/* Bar Ruler (beat-accurate spacing) */}
          <div className="h-5 border-b border-white/15 flex items-center text-[10px] text-gray-400 select-none relative overflow-hidden">
            {Array.from({ length: barCount }, (_, i) => {
              const barNum = relativeRuler ? i + 1 : Math.floor(startBeats / 4) + i + 1;
              const barWidthPx = (4 / Math.max(0.25, durationBeats)) * canvasWidth;
              return (
                <div
                  key={i}
                  style={{ width: `${barWidthPx}px` }}
                  className="border-l border-white/15 pl-1 shrink-0"
                >
                  Bar {barNum}
                </div>
              );
            })}
          </div>
          {/* Waveform Canvas */}
          <div className="flex-1 bg-[#0b101d] border border-cyan-500/20 rounded-b overflow-hidden flex items-center">
            <CanvasWaveform
              peaks={highResPeaks.length > 0 ? highResPeaks : (selectedClip.peaks ?? [])}
              gain={selectedClip.gain}
              reversed={Boolean(selectedClip.reversed)}
              fadeInRatio={selectedClip.lengthSamples > 0 ? (selectedClip.fadeInSamples ?? 0) / selectedClip.lengthSamples : 0}
              fadeOutRatio={selectedClip.lengthSamples > 0 ? (selectedClip.fadeOutSamples ?? 0) / selectedClip.lengthSamples : 0}
              sourceOffsetRatio={selectedClip.lengthSamples > 0 ? Math.min(0.95, (selectedClip.sourceOffsetSamples ?? 0) / Math.max(1, selectedClip.lengthSamples + (selectedClip.sourceOffsetSamples ?? 0))) : 0}
              verticalZoom={verticalZoom}
              widthPx={canvasWidth}
              heightPx={180}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
