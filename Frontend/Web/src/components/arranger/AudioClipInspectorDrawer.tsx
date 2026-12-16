/**
 * AudioClipInspectorDrawer.tsx (OPT-002 / AUDIO-PRO-008)
 * Modular docked right Audio Clip Inspector extracted from MidiArrangeView2.
 */
import React from 'react';

export interface InspectableAudioClip {
  id: string;
  name: string;
  trackIndex: number;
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
  followHarmony?: boolean;
  sourceRootKey?: number; // 0=C .. 11=B
  warpMarkers?: number[];
  takeGroupId?: string;
  takeIndex?: number;
  activeTake?: boolean;
  sampleRate: number;
  numChannels: number;
  peaks: number[];
  peaksRight?: number[];
}

interface AudioClipInspectorDrawerProps {
  clip: InspectableAudioClip;
  autoCrossfadeEnabled: boolean;
  onToggleAutoCrossfade: () => void;
  transientSensitivity: number;
  onChangeTransientSensitivity: (v: number) => void;
  detectedTransientCount: number;
  onPatchClip: (patch: Partial<InspectableAudioClip>, syncWarp?: boolean) => void;
  onToggleReverse: () => void;
  onToggleFollowHarmony?: () => void;
  onSliceToMidi: () => void;
  onQuantizeWarpMarkers: () => void;
  onClose: () => void;
}

export const AudioClipInspectorDrawer: React.FC<AudioClipInspectorDrawerProps> = React.memo(({
  clip,
  autoCrossfadeEnabled,
  onToggleAutoCrossfade,
  transientSensitivity,
  onChangeTransientSensitivity,
  detectedTransientCount,
  onPatchClip,
  onToggleReverse,
  onToggleFollowHarmony,
  onSliceToMidi,
  onQuantizeWarpMarkers,
  onClose,
}) => {
  const dbText =
    clip.gain <= 0.01
      ? '-∞ dB'
      : `${20 * Math.log10(clip.gain) >= 0 ? '+' : ''}${(20 * Math.log10(clip.gain)).toFixed(1)} dB`;

  return (
    <div className="absolute right-0 top-12 bottom-0 w-72 z-50 bg-[#0b1120]/95 backdrop-blur-md border-l border-sky-500/40 shadow-2xl flex flex-col p-3 font-mono text-xs text-sky-100 overflow-y-auto">
      <div className="flex items-center justify-between pb-2 mb-3 border-b border-sky-500/30">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-sky-400 font-bold">🌊 Audio Clip Inspector</div>
          <div className="text-xs font-bold text-white truncate">{clip.name}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
        >
          ×
        </button>
      </div>

      {/* Meta Badges */}
      <div className="grid grid-cols-3 gap-1.5 mb-3 text-[10px] text-center">
        <div className="bg-slate-900/90 border border-slate-700 rounded py-1">
          <div className="text-slate-400 text-[8px]">START</div>
          <div className="text-sky-200 font-bold">{clip.startBeat.toFixed(2)}b</div>
        </div>
        <div className="bg-slate-900/90 border border-slate-700 rounded py-1">
          <div className="text-slate-400 text-[8px]">LENGTH</div>
          <div className="text-sky-200 font-bold">{clip.durationBeats.toFixed(2)}b</div>
        </div>
        <div className="bg-slate-900/90 border border-slate-700 rounded py-1">
          <div className="text-slate-400 text-[8px]">OFFSET</div>
          <div className="text-amber-200 font-bold">{clip.sourceOffsetBeats.toFixed(2)}b</div>
        </div>
      </div>

      {/* Gain & Normalize */}
      <div className="mb-3 p-2 rounded bg-slate-900/80 border border-sky-900/60">
        <div className="flex items-center justify-between mb-1 text-[10px]">
          <span className="text-sky-300 font-bold">Clip Gain</span>
          <span className="text-amber-300 font-bold">{dbText}</span>
        </div>
        <input
          type="range"
          min={0.05}
          max={2.0}
          step={0.02}
          value={clip.gain}
          onChange={(e) => onPatchClip({ gain: Number(e.target.value) })}
          className="w-full accent-amber-400 cursor-pointer"
        />
        <div className="flex items-center gap-1.5 mt-1.5">
          <button
            type="button"
            onClick={() => {
              const maxPk = clip.peaks.length > 0 ? Math.max(...clip.peaks) : 0.7;
              const normGain = Math.max(0.1, Math.min(2.0, Number((1.0 / Math.max(0.05, maxPk)).toFixed(2))));
              onPatchClip({ gain: normGain });
            }}
            className="flex-1 py-1 rounded bg-emerald-600/30 hover:bg-emerald-600/50 border border-emerald-400/50 text-emerald-200 text-[10px] font-bold"
          >
            Normalize 0 dB
          </button>
          <button
            type="button"
            onClick={() => onPatchClip({ gain: 1.0 })}
            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px]"
          >
            0 dB
          </button>
        </div>
      </div>

      {/* Time-Stretch Warp, Rate & Pitch */}
      <div className="mb-3 p-2 rounded bg-slate-900/80 border border-sky-900/60 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-sky-300 font-bold">Time-Stretch & Pitch</span>
          <button
            type="button"
            onClick={() => onPatchClip({ warpEnabled: !clip.warpEnabled }, true)}
            className={`px-2 py-0.5 rounded text-[9px] font-bold ${
              clip.warpEnabled ? 'bg-emerald-500 text-black' : 'bg-slate-800 text-slate-400'
            }`}
          >
            {clip.warpEnabled ? 'WARP ON' : 'WARP OFF'}
          </button>
        </div>
        <div>
          <div className="flex justify-between text-[9px] text-slate-400">
            <span>Rate</span>
            <span className="text-emerald-300">{clip.playbackRate.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={clip.playbackRate}
            onChange={(e) => onPatchClip({ playbackRate: Number(e.target.value), warpEnabled: true }, true)}
            className="w-full accent-emerald-400 cursor-pointer"
          />
        </div>
        <div>
          <div className="flex justify-between text-[9px] text-slate-400">
            <span>Pitch</span>
            <span className="text-purple-300">
              {clip.pitchSemitones >= 0 ? `+${clip.pitchSemitones}` : clip.pitchSemitones} st
            </span>
          </div>
          <input
            type="range"
            min={-12}
            max={12}
            step={1}
            value={clip.pitchSemitones}
            onChange={(e) => onPatchClip({ pitchSemitones: Number(e.target.value), warpEnabled: true }, true)}
            className="w-full accent-purple-400 cursor-pointer"
          />
        </div>
      </div>

      {/* Fades & Auto-Crossfade */}
      <div className="mb-3 p-2 rounded bg-slate-900/80 border border-sky-900/60 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-sky-300 font-bold">Fades & Crossfade</span>
          <button
            type="button"
            onClick={onToggleAutoCrossfade}
            className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
              autoCrossfadeEnabled ? 'bg-amber-500/30 text-amber-200 border border-amber-400/50' : 'bg-slate-800 text-slate-500'
            }`}
            title="Automatically crossfade overlapping clips on the same lane"
          >
            Auto-XFade {autoCrossfadeEnabled ? 'ON' : 'OFF'}
          </button>
        </div>
        <div>
          <div className="flex justify-between text-[9px] text-slate-400">
            <span>Fade In</span>
            <span>{clip.fadeInBeats.toFixed(2)}b</span>
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(0.25, clip.durationBeats * 0.5)}
            step={0.05}
            value={clip.fadeInBeats}
            onChange={(e) => onPatchClip({ fadeInBeats: Number(e.target.value) })}
            className="w-full accent-sky-400 cursor-pointer"
          />
        </div>
        <div>
          <div className="flex justify-between text-[9px] text-slate-400">
            <span>Fade Out</span>
            <span>{clip.fadeOutBeats.toFixed(2)}b</span>
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(0.25, clip.durationBeats * 0.5)}
            step={0.05}
            value={clip.fadeOutBeats}
            onChange={(e) => onPatchClip({ fadeOutBeats: Number(e.target.value) })}
            className="w-full accent-sky-400 cursor-pointer"
          />
        </div>
        <select
          value={clip.fadeCurve || 'equal-power'}
          onChange={(e) => onPatchClip({ fadeCurve: e.target.value as any })}
          className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[10px] text-sky-200 outline-none"
        >
          <option value="equal-power">Curve: Equal-Power (Cosine)</option>
          <option value="linear">Curve: Linear</option>
          <option value="logarithmic">Curve: Logarithmic</option>
        </select>
      </div>

      {/* Transient Detection & Slice-to-MIDI */}
      <div className="mb-3 p-2 rounded bg-slate-900/80 border border-emerald-900/60 space-y-2">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-emerald-300 font-bold">🔪 Transients & Slice</span>
          <span className="text-emerald-200">{detectedTransientCount} hits</span>
        </div>
        <div>
          <div className="flex justify-between text-[9px] text-slate-400">
            <span>Sensitivity</span>
            <span>{Math.round((1 - transientSensitivity) * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.05}
            max={0.45}
            step={0.02}
            value={transientSensitivity}
            onChange={(e) => onChangeTransientSensitivity(Number(e.target.value))}
            className="w-full accent-emerald-400 cursor-pointer"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSliceToMidi}
            className="flex-1 py-1.5 rounded bg-emerald-600/35 hover:bg-emerald-500/50 border border-emerald-400/60 text-emerald-100 text-[10px] font-bold"
            title="Slice detected audio transients into a new MIDI clip on Break Slicer (Ch 12, Notes 36-51)"
          >
            🔪 Slice to MIDI (Ch12)
          </button>
          <button
            type="button"
            onClick={onQuantizeWarpMarkers}
            className="px-2 py-1.5 rounded bg-amber-600/30 hover:bg-amber-500/40 border border-amber-400/50 text-amber-200 text-[10px] font-bold"
            title="Quantize pinned Warp Markers to 1/16 beat grid"
          >
            Q Warp
          </button>
        </div>
      </div>

      {/* Clip Action Buttons */}
      <div className="grid grid-cols-2 gap-1.5">
        {onToggleFollowHarmony && (
          <button
            type="button"
            onClick={onToggleFollowHarmony}
            className={`col-span-2 py-1.5 rounded text-[10px] font-bold border ${
              clip.followHarmony
                ? 'bg-purple-500 text-black border-purple-300 shadow-sm'
                : 'bg-purple-950/50 hover:bg-purple-900/70 text-purple-200 border-purple-500/40'
            }`}
            title="INNOV-001: Automatically OLA pitch-shift this audio clip to match the active Master Harmonic Container"
          >
            🎼 {clip.followHarmony ? 'Following Master Harmony (OLA Active)' : 'Follow Master Harmony (Audio)'}
          </button>
        )}
        <button
          type="button"
          onClick={onToggleReverse}
          className={`py-1.5 rounded text-[10px] font-bold border ${
            clip.reversed
              ? 'bg-fuchsia-500 text-black border-fuchsia-300'
              : 'bg-slate-800 hover:bg-slate-700 text-fuchsia-200 border-slate-700'
          }`}
        >
          ⇄ {clip.reversed ? 'Reversed' : 'Reverse'}
        </button>
        <button
          type="button"
          onClick={() => onPatchClip({ muted: !clip.muted })}
          className={`py-1.5 rounded text-[10px] font-bold border ${
            clip.muted
              ? 'bg-red-600 text-white border-red-400'
              : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
          }`}
        >
          🔇 {clip.muted ? 'Muted' : 'Mute Clip'}
        </button>
      </div>
    </div>
  );
});

AudioClipInspectorDrawer.displayName = 'AudioClipInspectorDrawer';
