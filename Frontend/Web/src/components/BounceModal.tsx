/**
 * BounceModal.tsx (STUDIO-PRO-004: Pro Bounce Suite)
 * Supports bouncing Track, Selected Time Region, Selected MIDI Clip in Place, or Master Mix
 * as 16/24/32-bit WAV directly into <ProjectRoot>/Bounces/ or <ProjectRoot>/Renders/.
 */
import React, { useState } from 'react';
import { DetachableModalFrame } from './windows/DetachableModalFrame';
import { X, Disc3, Layers, Scissors, Music } from 'lucide-react';
import { JuceBridge } from '../services/JuceBridge';
import { toastService } from '../services/ToastService';

export type BounceMode = 'track' | 'region' | 'midiClip' | 'master' | 'allStems';

export interface BounceModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultMode?: BounceMode;
  tracks: Array<{ id: string; name: string }>;
  defaultTrackIndex?: number;
  regionStartBeat?: number;
  regionEndBeat?: number;
  selectedClipName?: string;
  onBounceComplete?: (res: { outputPath?: string; clipId?: string; mode: BounceMode }) => void;
}

export const BounceModal: React.FC<BounceModalProps> = ({
  isOpen,
  onClose,
  defaultMode = 'track',
  tracks,
  defaultTrackIndex = 0,
  regionStartBeat = 0,
  regionEndBeat = 16,
  selectedClipName,
  onBounceComplete,
}) => {
  const [mode, setMode] = useState<BounceMode>(defaultMode);
  const [trackIndex, setTrackIndex] = useState<number>(defaultTrackIndex);
  const [startBeat, setStartBeat] = useState<number>(regionStartBeat);
  const [endBeat, setEndBeat] = useState<number>(Math.max(regionStartBeat + 4, regionEndBeat));
  const [sampleRate, setSampleRate] = useState<44100 | 48000 | 96000>(44100);
  const [bitDepth, setBitDepth] = useState<16 | 24 | 32>(24);
  const [tailSeconds, setTailSeconds] = useState<number>(1.5);
  const [applyLimiter, setApplyLimiter] = useState<boolean>(true);
  const [importToNewTrack, setImportToNewTrack] = useState<boolean>(defaultMode !== 'master');
  const [muteSource, setMuteSource] = useState<boolean>(false);
  const [bouncing, setBouncing] = useState<boolean>(false);

  if (!isOpen) return null;

  const handleRunBounce = async () => {
    setBouncing(true);
    try {
      const jb = JuceBridge.getInstance();
      if (mode === 'allStems') {
        const stemRes = await jb.exportAllTracksStems({
          startBeat,
          endBeat,
          sampleRate,
          bitDepth,
          tailSeconds,
          applyLimiter,
        });
        if (stemRes?.success) {
          toastService.success(`📦 Exported ${stemRes.count ?? 0} track stems → ${stemRes.outputDir || 'Project Renders/Stems'}`);
          onBounceComplete?.({ outputPath: stemRes.outputDir, mode });
          onClose();
        } else {
          toastService.error(`Export All Tracks failed: ${stemRes?.error || 'No tracks with clips'}`);
        }
        return;
      }

      const targetName =
        mode === 'master'
          ? 'Master_Mix'
          : mode === 'region'
          ? `Region_Bar${Math.floor(startBeat / 4) + 1}-${Math.ceil(endBeat / 4)}`
          : mode === 'midiClip' && selectedClipName
          ? selectedClipName
          : tracks[trackIndex]?.name || `Track_${trackIndex + 1}`;

      const res = await jb.bounceTarget({
        mode,
        trackIndex,
        startBeat,
        endBeat,
        clipName: targetName,
        bitDepth,
        tailSeconds,
        importToNewTrack: mode === 'master' ? false : importToNewTrack,
        muteSource: mode === 'master' ? false : muteSource,
      });

      if (res?.success) {
        toastService.success(
          `⚡ Bounced ${mode} → ${res.outputPath || 'Project Bounces/'}${res.clipId ? ' (imported to Audio Track)' : ''}`
        );
        onBounceComplete?.({ outputPath: res.outputPath, clipId: res.clipId, mode });
        onClose();
      } else {
        toastService.error(`Bounce failed: ${res?.error || 'Native renderer unavailable'}`);
      }
    } catch (err: any) {
      toastService.error(`Bounce error: ${err?.message || err}`);
    } finally {
      setBouncing(false);
    }
  };

  return (
    <DetachableModalFrame id="bounce-suite" title="Pro Bounce Suite (24-bit WAV)" icon="💿" isOpen={isOpen} onClose={onClose} defaultWidth={580} defaultHeight={540} zIndex={9600}>
      <div className="w-full h-full bg-slate-950 font-mono text-xs text-slate-200">
        <div className="flex items-center justify-between px-4 py-3 bg-slate-900/90 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Disc3 className="w-4 h-4 text-cyan-400" />
            <span className="font-bold text-sm text-cyan-200">Pro Bounce Suite (24-bit WAV)</span>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* Mode Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            {(
              [
                { id: 'track', label: 'Bounce Trk', icon: Layers },
                { id: 'region', label: 'Region', icon: Scissors },
                { id: 'midiClip', label: 'MIDI Clip', icon: Music },
                { id: 'master', label: 'Export Mst', icon: Disc3 },
                { id: 'allStems', label: 'All Tracks', icon: Layers },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMode(id);
                  if (id === 'master' || id === 'allStems') setImportToNewTrack(false);
                }}
                className={`flex flex-col items-center gap-1 py-2 px-2 rounded-lg border transition ${
                  mode === id
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-bold'
                    : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:border-slate-600'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* Track Picker */}
          {(mode === 'track' || mode === 'midiClip') && (
            <div className="flex items-center justify-between gap-3">
              <label className="text-slate-400">Target Track</label>
              <select
                value={trackIndex}
                onChange={(e) => setTrackIndex(Number(e.target.value))}
                className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
              >
                {tracks.map((t, idx) => (
                  <option key={t.id} value={idx}>
                    {idx + 1}. {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Beat Range */}
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Start Beat (Bar {Math.floor(startBeat / 4) + 1})</span>
              <input
                type="number"
                min={0}
                step={4}
                value={startBeat}
                onChange={(e) => setStartBeat(Math.max(0, Number(e.target.value)))}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">End Beat (Bar {Math.ceil(endBeat / 4)})</span>
              <input
                type="number"
                min={startBeat + 1}
                step={4}
                value={endBeat}
                onChange={(e) => setEndBeat(Math.max(startBeat + 1, Number(e.target.value)))}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
              />
            </label>
          </div>

          {/* Export Settings: Sample Rate, Bit Depth & Tail */}
          <div className="grid grid-cols-3 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Sample Rate</span>
              <select
                value={sampleRate}
                onChange={(e) => setSampleRate(Number(e.target.value) as 44100 | 48000 | 96000)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
              >
                <option value={44100}>44.1 kHz</option>
                <option value={48000}>48.0 kHz</option>
                <option value={96000}>96.0 kHz</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Bit Depth</span>
              <select
                value={bitDepth}
                onChange={(e) => setBitDepth(Number(e.target.value) as 16 | 24 | 32)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
              >
                <option value={16}>16-bit PCM</option>
                <option value={24}>24-bit WAV</option>
                <option value={32}>32-bit Float</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">FX Tail ({tailSeconds.toFixed(1)}s)</span>
              <input
                type="range"
                min={0}
                max={4}
                step={0.5}
                value={tailSeconds}
                onChange={(e) => setTailSeconds(Number(e.target.value))}
                className="accent-cyan-400 mt-1.5"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 cursor-pointer text-[11px]">
            <input
              type="checkbox"
              checked={applyLimiter}
              onChange={(e) => setApplyLimiter(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>Apply Master True-Peak Limiter (-0.1 dBFS)</span>
          </label>

          {/* Post-Bounce Options */}
          {mode !== 'master' && mode !== 'allStems' && (
            <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={importToNewTrack}
                  onChange={(e) => setImportToNewTrack(e.target.checked)}
                  className="accent-cyan-400"
                />
                <span>Import bounced WAV onto a new Audio Track aligned at beat {startBeat}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={muteSource}
                  onChange={(e) => setMuteSource(e.target.checked)}
                  className="accent-cyan-400"
                />
                <span>Mute source track after bounce</span>
              </label>
            </div>
          )}

          <div className="text-[10px] text-slate-400 bg-slate-900/60 border border-slate-800 rounded px-2.5 py-1.5">
            Output folder: <span className="text-cyan-300">{mode === 'master' ? '<ProjectRoot>/Renders/' : '<ProjectRoot>/Bounces/'}</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 bg-slate-900/80 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={bouncing}
            onClick={() => void handleRunBounce()}
            className="px-4 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-black font-bold transition"
          >
            {bouncing ? 'Bouncing...' : `⚡ Bounce ${mode === 'midiClip' ? 'MIDI Clip' : mode.toUpperCase()}`}
          </button>
        </div>
      </div>
    </DetachableModalFrame>
  );
};
