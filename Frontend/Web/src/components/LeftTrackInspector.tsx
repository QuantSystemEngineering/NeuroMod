import React, { useEffect, useState } from 'react';
import { JuceBridge, type LoadedVstSlot } from '../services/JuceBridge';
import {
  ChannelEqModal,
  ChannelEqThumbnail,
  DEFAULT_CHANNEL_EQ,
  type ChannelEqSettings,
} from './ChannelEqThumbnail';

export interface InspectorTrackSummary {
  index: number;
  id: string;
  name: string;
  channel?: number;
  volume: number; // 0..1.5
  pan: number; // -1..1
  muted: boolean;
  solo: boolean;
}

export interface InspectorClipSummary {
  id: string;
  name: string;
  gain?: number;
  warp?: boolean;
  fadeInMs?: number;
  fadeOutMs?: number;
}

interface LeftTrackInspectorProps {
  track: InspectorTrackSummary | null;
  selectedClip?: InspectorClipSummary | null;
  onVolumeChange: (trackIdx: number, vol: number) => void;
  onPanChange: (trackIdx: number, pan: number) => void;
  onToggleMute: (trackIdx: number) => void;
  onToggleSolo: (trackIdx: number) => void;
  onOpenVstLoader: (trackIdx: number) => void;
  onClipUpdate?: (clipId: string, updates: Partial<InspectorClipSummary>) => void;
  onClose: () => void;
}

function mapChannelToNativeTrackIndex(channel: number | undefined, fallbackIndex: number): number {
  switch (channel) {
    case 10: return 0;
    case 11: return 1;
    case 12: return 2;
    case 1:  return 3;
    case 2:  return 4;
    case 3:  return 5;
    case 4:  return 6;
    default: return Math.max(0, Math.min(7, fallbackIndex));
  }
}

/**
 * Collapsible 260px Logic/Studio One-style Left Context Inspector.
 * Keeps selected Track Volume/Pan, Mute/Solo, 4-Band Channel EQ Modal, 4 Aux Sends,
 * Loaded Plugin Chain, and Selected Clip Gain/Warp/Fade controls in one unified panel.
 */
export const LeftTrackInspector: React.FC<LeftTrackInspectorProps> = ({
  track,
  selectedClip = null,
  onVolumeChange,
  onPanChange,
  onToggleMute,
  onToggleSolo,
  onOpenVstLoader,
  onClipUpdate,
  onClose,
}) => {
  const [eq, setEq] = useState<ChannelEqSettings>(DEFAULT_CHANNEL_EQ);
  const [showEqModal, setShowEqModal] = useState(false);
  const [auxSends, setAuxSends] = useState<[number, number, number, number]>([0, 0, 0, 0]);
  const [loadedPlugins, setLoadedPlugins] = useState<LoadedVstSlot[]>([]);
  const [clipGain, setClipGain] = useState<number>(selectedClip?.gain ?? 1.0);
  const [clipWarp, setClipWarp] = useState<boolean>(selectedClip?.warp ?? false);
  const [clipFadeIn, setClipFadeIn] = useState<number>(selectedClip?.fadeInMs ?? 5);
  const [clipFadeOut, setClipFadeOut] = useState<number>(selectedClip?.fadeOutMs ?? 10);
  const jb = JuceBridge.getInstance();

  const nativeIdx = track ? mapChannelToNativeTrackIndex(track.channel, track.index) : 0;

  useEffect(() => {
    if (!track) return;
    let active = true;
    void jb.getLoadedPlugins().then((list) => {
      if (active && Array.isArray(list)) {
        setLoadedPlugins(list.filter((s) => s.trackIndex === nativeIdx));
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [track, nativeIdx, jb]);

  if (!track) return null;

  const volDb = track.volume <= 0.0001 ? -60 : 20 * Math.log10(track.volume);

  const handleEqChange = (next: ChannelEqSettings) => {
    setEq(next);
    void jb.setTrackChannelEq(nativeIdx, next);
  };

  const handleAuxChange = (busNum: number, val: number) => {
    setAuxSends((prev) => {
      const next: [number, number, number, number] = [...prev] as [number, number, number, number];
      next[busNum] = val;
      return next;
    });
    void jb.setTrackAuxSend(nativeIdx, busNum, val);
  };

  return (
    <aside className="w-[260px] flex-shrink-0 bg-[#0b0d14] border-r border-white/10 flex flex-col font-mono text-xs text-gray-200 overflow-y-auto custom-scrollbar">
      <div className="px-3 py-2.5 bg-[#121622] border-b border-white/10 flex items-center justify-between">
        <div className="truncate">
          <div className="text-[9px] uppercase tracking-wider text-gray-400">Track Inspector</div>
          <div className="text-xs font-bold text-white truncate">
            {track.index + 1}. {track.name}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white text-[10px]"
          title="Collapse Inspector (Alt+I)"
        >
          ✕
        </button>
      </div>

      <div className="p-3 space-y-3">
        {/* Mute / Solo / VST */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onToggleMute(track.index)}
            className={`flex-1 py-1 rounded border text-[10px] font-bold transition ${
              track.muted
                ? 'bg-rose-600 text-white border-rose-400'
                : 'bg-[#121622] text-gray-300 border-white/10 hover:border-white/25'
            }`}
          >
            MUTE
          </button>
          <button
            type="button"
            onClick={() => onToggleSolo(track.index)}
            className={`flex-1 py-1 rounded border text-[10px] font-bold transition ${
              track.solo
                ? 'bg-amber-400 text-black border-amber-200'
                : 'bg-[#121622] text-gray-300 border-white/10 hover:border-white/25'
            }`}
          >
            SOLO
          </button>
          <button
            type="button"
            onClick={() => onOpenVstLoader(track.index)}
            className="flex-1 py-1 rounded border text-[10px] font-bold bg-[#121622] hover:bg-cyan-500/20 border-white/10 hover:border-cyan-400/50 text-cyan-200 transition"
          >
            + VST3
          </button>
        </div>

        {/* Volume & Pan */}
        <div className="bg-[#121622] p-2.5 rounded-lg border border-white/10 space-y-2 text-[10px]">
          <div className="flex items-center justify-between">
            <span className="text-gray-400">VOLUME</span>
            <span className="text-emerald-300 font-bold">{volDb.toFixed(1)} dB</span>
          </div>
          <input
            type="range"
            min="0"
            max="1.5"
            step="0.01"
            value={track.volume}
            onChange={(e) => onVolumeChange(track.index, parseFloat(e.target.value))}
            onDoubleClick={() => onVolumeChange(track.index, 1.0)}
            className="w-full min-w-0 h-1 bg-slate-700 accent-emerald-400 rounded cursor-pointer"
            title="Double-click to reset to 0.0 dB"
          />

          <div className="flex items-center justify-between pt-1">
            <span className="text-gray-400">PAN</span>
            <span className="text-cyan-300 font-bold">
              {Math.abs(track.pan) < 0.02 ? 'C' : track.pan < 0 ? `L${Math.round(-track.pan * 100)}` : `R${Math.round(track.pan * 100)}`}
            </span>
          </div>
          <div className="relative flex items-center w-full min-w-0">
            <div className="pointer-events-none absolute left-1/2 top-0 bottom-0 w-px bg-white/25 -translate-x-1/2" />
            <input
              type="range"
              min="-1"
              max="1"
              step="0.02"
              value={track.pan}
              onChange={(e) => onPanChange(track.index, parseFloat(e.target.value))}
              onDoubleClick={() => onPanChange(track.index, 0)}
              className="w-full min-w-0 h-1 bg-slate-700 accent-cyan-400 rounded cursor-pointer"
              title="Double-click to center"
            />
          </div>
        </div>

        {/* Channel Strip EQ (Opens full ChannelEqModal on click) */}
        <div className="bg-[#121622] p-2.5 rounded-lg border border-white/10 space-y-1.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-gray-400 uppercase font-bold">Channel EQ</span>
            <button
              type="button"
              onClick={() => handleEqChange({ ...eq, hpfEnabled: !eq.hpfEnabled })}
              className={`px-1.5 py-0.5 rounded text-[9px] border ${
                eq.hpfEnabled ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200' : 'bg-black/30 border-white/10 text-gray-400'
              }`}
            >
              HPF {eq.hpfEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
          <ChannelEqThumbnail eq={eq} onClick={() => setShowEqModal(true)} />
        </div>

        {/* 4 Real C++ Aux Sends */}
        <div className="bg-[#121622] p-2.5 rounded-lg border border-white/10 space-y-2 text-[10px]">
          <div className="text-gray-400 uppercase font-bold">Aux Sends (1–4)</div>
          {([
            { idx: 0, label: '1 CRUSH', accent: 'accent-rose-400' },
            { idx: 1, label: '2 REVERB', accent: 'accent-cyan-400' },
            { idx: 2, label: '3 DELAY', accent: 'accent-emerald-400' },
            { idx: 3, label: '4 SIDECHAIN', accent: 'accent-amber-400' },
          ] as const).map((aux) => (
            <div key={aux.idx} className="space-y-0.5">
              <div className="flex justify-between text-[9px]">
                <span className="text-gray-300">{aux.label}</span>
                <span className="text-gray-400">{Math.round(auxSends[aux.idx] * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                value={auxSends[aux.idx]}
                onChange={(e) => handleAuxChange(aux.idx, parseFloat(e.target.value))}
                onDoubleClick={() => handleAuxChange(aux.idx, 0)}
                className={`w-full min-w-0 h-1 bg-slate-700 ${aux.accent} rounded cursor-pointer`}
              />
            </div>
          ))}
        </div>

        {/* Inline Plugin Chain */}
        <div className="bg-[#121622] p-2.5 rounded-lg border border-white/10 space-y-1.5 text-[10px]">
          <div className="flex items-center justify-between">
            <span className="text-gray-400 uppercase font-bold">Plugin Chain</span>
            <button
              type="button"
              onClick={() => onOpenVstLoader(track.index)}
              className="text-[9px] text-cyan-300 hover:underline"
            >
              + Add
            </button>
          </div>
          {loadedPlugins.length === 0 ? (
            <div className="text-[9px] text-gray-500 py-1">No VST3/LV2 inserts loaded.</div>
          ) : (
            <div className="space-y-1">
              {loadedPlugins.map((slot) => (
                <div
                  key={`${slot.trackIndex}-${slot.slotIndex}`}
                  className="flex items-center justify-between px-1.5 py-1 rounded bg-black/30 border border-white/10 text-[9px]"
                >
                  <span className={`truncate pr-1 ${slot.bypassed ? 'line-through text-gray-500' : 'text-gray-200'}`}>
                    S{slot.slotIndex + 1} {slot.name}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void jb.openPluginWindow(slot.trackIndex, slot.slotIndex)}
                      className="px-1 rounded bg-white/5 hover:bg-cyan-500/20 text-cyan-300"
                      title="Open Plugin UI"
                    >
                      UI
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void jb.setPluginBypass(slot.trackIndex, slot.slotIndex, !slot.bypassed);
                        setLoadedPlugins((prev) =>
                          prev.map((p) => (p.slotIndex === slot.slotIndex ? { ...p, bypassed: !p.bypassed } : p))
                        );
                      }}
                      className={`px-1 rounded ${slot.bypassed ? 'text-gray-500' : 'text-emerald-400'}`}
                      title="Bypass"
                    >
                      ⏻
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Selected Clip Properties (Gain / Warp / Fade) */}
        <div className="bg-[#121622] p-2.5 rounded-lg border border-white/10 space-y-2 text-[10px]">
          <div className="flex items-center justify-between">
            <span className="text-gray-400 uppercase font-bold">Clip Properties</span>
            <button
              type="button"
              onClick={() => {
                const next = !clipWarp;
                setClipWarp(next);
                if (selectedClip && onClipUpdate) onClipUpdate(selectedClip.id, { warp: next });
              }}
              className={`px-1.5 py-0.5 rounded text-[9px] border ${
                clipWarp ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200' : 'bg-black/30 border-white/10 text-gray-400'
              }`}
            >
              Warp {clipWarp ? 'ON' : 'OFF'}
            </button>
          </div>
          <div className="text-[9px] text-gray-400 truncate">
            {selectedClip ? selectedClip.name : `${track.name} Active Region`}
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[9px]">
              <span className="text-gray-400">Clip Gain</span>
              <span className="text-gray-200">{Math.round(clipGain * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="2"
              step="0.02"
              value={clipGain}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                setClipGain(v);
                if (selectedClip && onClipUpdate) onClipUpdate(selectedClip.id, { gain: v });
              }}
              onDoubleClick={() => setClipGain(1.0)}
              className="w-full min-w-0 h-1 bg-slate-700 accent-cyan-400 rounded cursor-pointer"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[9px]">
            <label className="space-y-0.5">
              <span className="text-gray-400 block">Fade In ({clipFadeIn}ms)</span>
              <input
                type="range"
                min="0"
                max="200"
                step="5"
                value={clipFadeIn}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setClipFadeIn(v);
                  if (selectedClip && onClipUpdate) onClipUpdate(selectedClip.id, { fadeInMs: v });
                }}
                className="w-full min-w-0 h-1 bg-slate-700 accent-cyan-400 rounded cursor-pointer"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-gray-400 block">Fade Out ({clipFadeOut}ms)</span>
              <input
                type="range"
                min="0"
                max="200"
                step="5"
                value={clipFadeOut}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setClipFadeOut(v);
                  if (selectedClip && onClipUpdate) onClipUpdate(selectedClip.id, { fadeOutMs: v });
                }}
                className="w-full min-w-0 h-1 bg-slate-700 accent-cyan-400 rounded cursor-pointer"
              />
            </label>
          </div>
        </div>
      </div>

      {showEqModal && (
        <ChannelEqModal
          trackName={track.name}
          eq={eq}
          onChange={handleEqChange}
          onClose={() => setShowEqModal(false)}
        />
      )}
    </aside>
  );
};
