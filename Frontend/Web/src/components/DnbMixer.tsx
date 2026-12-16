/**
 * RAIDEN ALIEN DNB DAW - NeuroMod Mix View & VST3 Plugin Console
 */

import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react';
import {
  Sliders,
  Radio,
  Sparkles,
  Plug,
  Power,
  ExternalLink,
  X,
  ChevronRight,
  ChevronDown,
  Headphones,
  Volume2,
  Play
} from 'lucide-react';
import { midiEngine, type MidiTrack } from '../core/MidiEngine';
import { CommandHistory } from '../core/CommandHistory';
import { audioTrackStore, type AudioTrackDef } from '../services/AudioTrackStore';
import { mixerStateStore } from '../services/MixerStateStore';
import { contextMenuService } from '../services/ContextMenuService';
import { midiLearnService } from '../services/MidiLearnService';
import { channelStripTemplateService } from '../services/ChannelStripTemplateService';
import { toastService } from '../services/ToastService';
import { DnbEngine } from '../core/DnbEngine';
import { JuceBridge, type LoadedVstSlot, type VstPluginInfo } from '../services/JuceBridge';
import { getPluginDragData, hasNeuroModPayload, MIME_NEUROMOD_PLUGIN } from '../services/DragDropService';
import { CanvasAudioMeter, type MeterChannel } from './visualizers/CanvasAudioMeter';
import { automationFocusBus, clamp01 } from '../core/AutomationEngine';
import { TrackGenerationModal } from './TrackGenerationModal';
import { ChannelEqThumbnail, ChannelEqModal, DEFAULT_CHANNEL_EQ, type ChannelEqSettings } from './ChannelEqThumbnail';
import { MasterLoudnessMeter } from './MasterLoudnessMeter';

const AutoMixMasterModal = lazy(() => import('./AutoMixMasterModal').then(m => ({ default: m.AutoMixMasterModal })));
const AiMixCriticModal = lazy(() => import('./AiMixCriticModal').then(m => ({ default: m.AiMixCriticModal })));
const VstPluginBrowserModal = lazy(() => import('./VstPluginBrowserModal').then(m => ({ default: m.VstPluginBrowserModal })));
import {
  type CrossfaderAssign,
  type MixViewToggles,
  DEFAULT_MIX_VIEW_TOGGLES,
  computeCrossfaderGain,
  linearToDbString,
  disableUnusedTrackSends
} from '../types/MixViewTypes';

export interface AuxBus {
  id: string;
  name: string;
  color: string;
  volume: number;
  muted: boolean;
  solo: boolean;
  fxType: string;
  fxParam: string;
  fxParamValue: number;
}

export interface ChannelRouting {
  trackId: string;
  outputBus: 'master' | 'drum_bus' | 'bass_bus' | 'synth_bus' | string;
  sends: {
    aux1: number;
    aux2: number;
    aux3: number;
    aux4: number;
  };
  sendsEnabled: {
    aux1: boolean;
    aux2: boolean;
    aux3: boolean;
    aux4: boolean;
  };
  preFader: boolean;
  phaseInvert: boolean;
}

export interface DnbMixerProps {
  tracks: MidiTrack[];
  onTrackUpdate: (trackIndex: number, updates: Partial<MidiTrack>) => void;
  isPlaying?: boolean;
  onOpenSynthEditor?: (track: MidiTrack, trackIndex: number) => void;
}

function channelToNativeTrackIndex(channel: number, fallbackIndex: number): number {
  switch (channel) {
    case 10: return 0; // Kick
    case 11: return 1; // Snare
    case 12: return 2; // Breaks
    case 1:  return 3; // Sub Bass
    case 2:  return 4; // Reese Bass
    case 3:  return 5; // Pads
    case 4:  return 6; // Leads / FX
    default: return Math.max(0, Math.min(7, fallbackIndex));
  }
}

interface MixerChannelStripProps {
  track: MidiTrack;
  index: number;
  routing: ChannelRouting;
  trackVstSlots: LoadedVstSlot[];
  viewToggles: MixViewToggles;
  isRecordArmed: boolean;
  isFoldedOpen: boolean;
  xfAssign: CrossfaderAssign;
  globalCrossfader: number;
  peakHoldVal: number | undefined;
  remotes: [number, number, number];
  activeLauncherSlot: number | null;
  commentText: string;
  exclusiveSolo: boolean;
  isPlaying: boolean;
  isVcaLinked: boolean;
  onToggleVcaLink: (trackId: string) => void;
  onToggleFold: (trackId: string) => void;
  onOpenGenModal: (trackIndex: number) => void;
  onTrackUpdate: (trackIndex: number, updates: Partial<MidiTrack>) => void;
  onToggleLauncherSlot: (trackId: string, slotIdx: number, isCurrentlyActive: boolean) => void;
  onUpdateRemote: (trackId: string, rIdx: number, val: number) => void;
  onOpenVstBrowser: (trackIndex: number, slotIndex: number) => void;
  onOpenSynthEditor?: (track: MidiTrack, trackIndex: number) => void;
  onTogglePluginBypass: (slot: LoadedVstSlot) => void;
  onOpenPluginWindow: (slot: LoadedVstSlot) => void;
  onUnloadPlugin: (slot: LoadedVstSlot) => void;
  onSwapPluginSlots: (trackIndex: number, fromSlot: number, toSlot: number) => void;
  onUpdateSend: (trackId: string, auxKey: keyof ChannelRouting['sends'], value: number) => void;
  onUpdateRouting: (trackId: string, updates: Partial<ChannelRouting>) => void;
  onToggleRecordArm: (trackId: string) => void;
  onToggleSolo: (index: number, track: MidiTrack) => void;
  onToggleExclusiveSolo: () => void;
  onToggleMute: (index: number, track: MidiTrack) => void;
  onResetAllPeakHolds: () => void;
  onPeakHoldUpdate: (trackId: string, valDb: number) => void;
  onCrossfaderChange: (trackId: string, assign: CrossfaderAssign) => void;
  onCommentChange: (trackId: string, comment: string) => void;
}

const MixerChannelStrip: React.FC<MixerChannelStripProps> = React.memo(({
  track,
  index,
  routing,
  trackVstSlots,
  viewToggles,
  isRecordArmed,
  isFoldedOpen,
  xfAssign,
  globalCrossfader,
  peakHoldVal,
  remotes,
  activeLauncherSlot,
  commentText,
  exclusiveSolo,
  isPlaying,
  isVcaLinked,
  onToggleVcaLink,
  onToggleFold,
  onOpenGenModal,
  onTrackUpdate,
  onToggleLauncherSlot,
  onUpdateRemote,
  onOpenVstBrowser,
  onOpenSynthEditor,
  onTogglePluginBypass,
  onOpenPluginWindow,
  onUnloadPlugin,
  onSwapPluginSlots,
  onUpdateSend,
  onUpdateRouting,
  onToggleRecordArm,
  onToggleSolo,
  onToggleExclusiveSolo,
  onToggleMute,
  onResetAllPeakHolds,
  onPeakHoldUpdate,
  onCrossfaderChange,
  onCommentChange,
}) => {
  const [trackEq, setTrackEq] = useState<ChannelEqSettings>(() => mixerStateStore.getTrackEq(track.id));
  const [showEqModal, setShowEqModal] = useState<boolean>(false);
  const [isPreFader, setIsPreFader] = useState<boolean>(false);
  const [isInputMonitored, setIsInputMonitored] = useState<boolean>(false);
  const [isFrozen, setIsFrozen] = useState<boolean>(false);
  const [isPluginDragOver, setIsPluginDragOver] = useState<boolean>(false);

  const nativeIdx = channelToNativeTrackIndex(track.channel, index);

  useEffect(() => {
    return mixerStateStore.subscribe((snap) => {
      const next = snap.trackEq[track.id];
      if (next) setTrackEq(next);
    });
  }, [track.id]);

  const handleUpdateEq = (nextEq: ChannelEqSettings) => {
    setTrackEq(nextEq);
    mixerStateStore.setTrackEq(track.id, nextEq);
    const jb = JuceBridge.getInstance();
    if (jb.isNative()) {
      void jb.setTrackChannelEq(nativeIdx, nextEq);
    }
  };

  const isContainerTrack = track.name.toLowerCase().includes('drum') || track.name.toLowerCase().includes('break') || track.channel === 10;
  const xfGain = computeCrossfaderGain(xfAssign, globalCrossfader);
  const effectiveGain = (track.volume ?? 0.85) * xfGain;
  const peakDb = peakHoldVal ?? (effectiveGain > 0 ? Number((20 * Math.log10(Math.max(0.01, effectiveGain * 0.92))).toFixed(1)) : -60);
  // Dedicated 8-channel discrete track meters (zero cross-channel bleed)
  const meterChannel: MeterChannel = (
    track.channel === 10 ? 'kick' :
    track.channel === 11 ? 'snare' :
    track.channel === 12 ? 'breaks' :
    track.channel === 1 ? 'sub' :
    track.channel === 2 ? 'reese' :
    track.channel === 3 ? 'pads' :
    track.channel === 4 ? 'leads' :
    'audio'
  );
  const isPanAuto = (track.automation || []).some(l => l.parameter === 'pan' && l.points.length > 0 && l.enabled !== false);
  const isPanOver = automationFocusBus.isOverridden(track.id, 'pan');
  const isVolAuto = (track.automation || []).some(l => l.parameter === 'volume' && l.points.length > 0 && l.enabled !== false);
  const isVolOver = automationFocusBus.isOverridden(track.id, 'volume');

  return (
    <React.Fragment>
      <div
        onDragOver={(e) => {
          if (hasNeuroModPayload(e.dataTransfer, MIME_NEUROMOD_PLUGIN)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            if (!isPluginDragOver) setIsPluginDragOver(true);
          }
        }}
        onDragLeave={() => {
          if (isPluginDragOver) setIsPluginDragOver(false);
        }}
        onDrop={(e) => {
          setIsPluginDragOver(false);
          const plugin = getPluginDragData(e.dataTransfer);
          if (!plugin) return;
          e.preventDefault();
          const occupied = new Set(trackVstSlots.map((s) => s.slotIndex));
          let freeSlot = 0;
          while (occupied.has(freeSlot) && freeSlot < 7) freeSlot += 1;
          void JuceBridge.getInstance().loadPlugin(nativeIdx, freeSlot, plugin.identifier, track.channel, true);
        }}
        className={`w-44 flex flex-col bg-[#0b0d14] rounded-lg border overflow-hidden shadow-xl transition-colors ${
          isPluginDragOver ? 'border-cyan-400 ring-2 ring-cyan-400/50' : 'border-white/10'
        }`}
      >
        {/* 1. Track Header (Always Visible — Right-Click for Channel Context Menu) */}
        <div
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            contextMenuService.open(e.clientX, e.clientY, [
              {
                label: 'Reset Volume (0.0 dB)',
                icon: '🔊',
                onClick: () => onTrackUpdate(index, { volume: 1.0 }),
              },
              {
                label: 'Reset Pan (Center)',
                icon: '⚖️',
                onClick: () => onTrackUpdate(index, { pan: 0 }),
              },
              {
                label: 'MIDI Learn Volume',
                icon: '🎛️',
                dividerBefore: true,
                onClick: () =>
                  midiLearnService.armLearn(
                    `mixer_vol_${track.id}`,
                    `${track.name} Volume`,
                    (v) => onTrackUpdate(index, { volume: Number((v * 1.25).toFixed(2)) })
                  ),
              },
              {
                label: 'MIDI Learn Pan',
                icon: '🎛️',
                onClick: () =>
                  midiLearnService.armLearn(
                    `mixer_pan_${track.id}`,
                    `${track.name} Pan`,
                    (v) => onTrackUpdate(index, { pan: Number(((v * 2) - 1).toFixed(2)) })
                  ),
              },
              {
                label: 'Clear MIDI Learn',
                icon: '❌',
                onClick: () => {
                  midiLearnService.removeMapping(`mixer_vol_${track.id}`);
                  midiLearnService.removeMapping(`mixer_pan_${track.id}`);
                },
              },
              {
                label: isVcaLinked ? 'Unlink from VCA Group' : 'Link to VCA Group',
                icon: '🔗',
                onClick: () => onToggleVcaLink(track.id),
              },
              {
                label: track.muted ? 'Unmute Channel' : 'Mute Channel',
                icon: '🔇',
                dividerBefore: true,
                onClick: () => onToggleMute(index, track),
              },
              {
                label: track.solo ? 'Unsolo Channel' : 'Solo Channel',
                icon: '🎧',
                onClick: () => onToggleSolo(index, track),
              },
              {
                label: 'Open Pattern Generator',
                icon: '✨',
                dividerBefore: true,
                onClick: () => onOpenGenModal(index),
              },
              {
                label: 'Insert VST3 / LV2 Plugin...',
                icon: '🔌',
                onClick: () => {
                  const used = new Set(trackVstSlots.map((s) => s.slotIndex));
                  let free = 0;
                  while (used.has(free) && free < 7) free++;
                  onOpenVstBrowser(index, free);
                },
              },
              {
                label: 'Save Channel Strip Template...',
                icon: '💾',
                dividerBefore: true,
                onClick: () => {
                  const defaultName = `${track.name} Strip`;
                  const name = window.prompt('Save Channel Strip Template name:', defaultName);
                  if (!name || !name.trim()) return;
                  void channelStripTemplateService
                    .saveTemplate(
                      {
                        name: name.trim(),
                        category: 'Custom',
                        volume: track.volume,
                        pan: track.pan,
                        phaseInvert: routing.phaseInvert,
                        eq: trackEq,
                        auxSends: routing.sends,
                        plugins: trackVstSlots.map((s) => ({
                          type: s.format || 'VST3',
                          name: s.name,
                          identifier: s.identifier,
                          bypassed: s.bypassed,
                        })),
                      },
                      channelToNativeTrackIndex(track.channel, index)
                    )
                    .then((saved) => toastService.success(`💾 Saved Channel Strip Template "${saved.name}"`));
                },
              },
              {
                label: 'Load Channel Strip Template...',
                icon: '📂',
                onClick: () => {
                  void channelStripTemplateService.listTemplates().then((list) => {
                    if (list.length === 0) {
                      toastService.info('No Channel Strip Templates saved yet');
                      return;
                    }
                    contextMenuService.open(
                      e.clientX + 12,
                      e.clientY + 12,
                      list.slice(0, 14).map((tpl) => ({
                        label: `${tpl.name} (${tpl.category})`,
                        icon: '🎚️',
                        onClick: () => {
                          onTrackUpdate(index, { volume: tpl.volume, pan: tpl.pan });
                          if (tpl.eq) handleUpdateEq(tpl.eq);
                          if (tpl.auxSends) {
                            onUpdateRouting(track.id, { sends: tpl.auxSends });
                          }
                          if (tpl.filePath && JuceBridge.getInstance().isNative()) {
                            void JuceBridge.getInstance().loadChannelStripTemplate(
                              channelToNativeTrackIndex(track.channel, index),
                              tpl.filePath
                            );
                          }
                          toastService.success(`📂 Loaded Channel Strip Template "${tpl.name}" → ${track.name}`);
                        },
                      }))
                    );
                  });
                },
              },
            ], `🎚️ ${track.name} (Ch${track.channel})`);
          }}
          className="px-2.5 py-2 border-b border-white/10"
          style={
            viewToggles.fillHeaderBackgrounds
              ? { background: `linear-gradient(180deg, ${track.color}42 0%, rgba(16,18,28,0.95) 100%)` }
              : { borderTop: `3px solid ${track.color}`, background: '#121420' }
          }
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-1.5 min-w-0">
              {isContainerTrack && (
                <button
                  onClick={() => onToggleFold(track.id)}
                  className="p-0.5 rounded hover:bg-white/15 text-gray-200"
                  title="Track Fold: Expand Drum/Container sub-layers"
                >
                  {isFoldedOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                </button>
              )}
              <span className="text-xs font-bold truncate text-white" title={track.name}>
                {track.name}
              </span>
            </div>
            <div className="flex items-center space-x-1 flex-shrink-0">
              <button
                type="button"
                onClick={() => onToggleVcaLink(track.id)}
                className={`px-1 py-0.5 rounded text-[8px] font-mono font-bold border transition ${
                  isVcaLinked
                    ? 'bg-cyan-500 text-black border-cyan-200 shadow-sm'
                    : 'bg-slate-900/80 text-slate-400 border-slate-700 hover:text-cyan-300'
                }`}
                title="MIXER-PRO-003: Link this channel to the VCA Fader Group (moving any linked fader moves all linked faders proportionally)"
              >
                VCA
              </button>
              <button
                onClick={(e) => {
                  if (e.shiftKey) {
                    const newNotes = DnbEngine.generateSingleTrackGroove(track.channel, 4, 'liquid-dnb', 2);
                    track.notes.forEach(n => midiEngine.removeNote(track.id, n.id));
                    newNotes.forEach(n => midiEngine.addNote(track.id, { ...n, track: index, channel: track.channel }));
                    onTrackUpdate(index, { notes: [...newNotes] });
                  } else {
                    onOpenGenModal(index);
                  }
                }}
                className="p-0.5 rounded bg-purple-950/70 hover:bg-purple-800 text-emerald-300"
                title="Generate pattern (Shift+Click = Instant roll)"
              >
                <Sparkles className="w-3 h-3" />
              </button>
              <span className="text-[9px] font-mono text-gray-300">Ch{track.channel}</span>
            </div>
          </div>
        </div>

        <div className="p-2 flex-1 flex flex-col space-y-2">
          {/* 2. Clip Launcher Panel (Mutually Exclusive with Big Meters) */}
          {viewToggles.clipLauncher && (
            <div className="space-y-1 bg-[#0a0c14] p-1.5 rounded border border-white/10">
              <div className="text-[9px] font-mono uppercase text-gray-400">Clip Launcher</div>
              {[0, 1, 2, 3].map((slotIdx) => {
                const isPlayingSlot = activeLauncherSlot === slotIdx;
                return (
                  <button
                    key={slotIdx}
                    onClick={() => onToggleLauncherSlot(track.id, slotIdx, isPlayingSlot)}
                    className={`w-full px-1.5 py-1 rounded text-[10px] font-mono flex items-center justify-between border transition ${
                      isPlayingSlot
                        ? 'bg-emerald-600/80 text-black font-bold border-emerald-400'
                        : 'bg-[#141724] text-gray-300 border-white/5 hover:border-cyan-400/50'
                    }`}
                  >
                    <span className="flex items-center space-x-1">
                      <Play className="w-2.5 h-2.5" />
                      <span>Scene {slotIdx + 1}</span>
                    </span>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: track.color }} />
                  </button>
                );
              })}
            </div>
          )}

          {/* 3. Big Meters Section (Only when Clip Launcher is disabled) */}
          {/* Logic Pro-Style Inline Channel EQ Thumbnail + REAPER Pre/Post, Phase, Arm, Input Bar */}
          <div className="bg-[#0a0c14] p-1.5 rounded border border-white/10 space-y-1.5 font-mono">
            <ChannelEqThumbnail eq={trackEq} onClick={() => setShowEqModal(true)} />
            <div className="grid grid-cols-4 gap-1 text-[9px] font-bold">
              <button
                type="button"
                onClick={() => setIsPreFader((v) => !v)}
                className={`py-0.5 rounded border transition ${
                  isPreFader
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-cyan-300'
                }`}
                title="Toggle Pre-Fader vs Post-Fader Send & Meter Tap (REAPER style)"
              >
                {isPreFader ? 'PRE' : 'POST'}
              </button>
              <button
                type="button"
                onClick={() => handleUpdateEq({ ...trackEq, phaseInvert: !trackEq.phaseInvert })}
                className={`py-0.5 rounded border transition ${
                  trackEq.phaseInvert
                    ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-amber-200'
                }`}
                title="Invert Track Phase (Ø)"
              >
                Ø
              </button>
              <button
                type="button"
                onClick={() => onToggleRecordArm(track.id)}
                className={`py-0.5 rounded border transition ${
                  isRecordArmed
                    ? 'bg-rose-600 border-rose-400 text-white shadow-sm shadow-rose-600/60'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-rose-300'
                }`}
                title="Arm Track for Recording (REAPER 'ar')"
              >
                ar
              </button>
              <button
                type="button"
                onClick={() => setIsInputMonitored((v) => !v)}
                className={`py-0.5 rounded border transition ${
                  isInputMonitored
                    ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-emerald-200'
                }`}
                title="Toggle Live Input Monitoring (REAPER 'in')"
              >
                in
              </button>
            </div>
          </div>

          {showEqModal && (
            <ChannelEqModal
              trackName={track.name}
              eq={trackEq}
              onChange={handleUpdateEq}
              onClose={() => setShowEqModal(false)}
            />
          )}

          {/* 4. Track Remotes Section */}
          {viewToggles.trackRemotes && (
            <div className="bg-[#0a0c14] p-1.5 rounded border border-white/10 space-y-1 font-mono text-[9px]">
              <div className="text-gray-400 uppercase font-bold">Track Remotes</div>
              {(['Cutoff', 'Drive', 'Width'] as const).map((label, rIdx) => (
                <div key={label} className="flex items-center justify-between space-x-1">
                  <span className="text-cyan-300 w-10 truncate">{label}</span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={remotes[rIdx]}
                    onChange={(e) => onUpdateRemote(track.id, rIdx, parseFloat(e.target.value))}
                    className="flex-1 h-1 bg-gray-700 accent-cyan-400 rounded cursor-pointer"
                    title={`${label} Remote Macro (${Math.round(remotes[rIdx] * 100)}%) — adjusts track ${label.toLowerCase()} character`}
                  />
                  <span className="text-gray-400 w-6 text-right">{Math.round(remotes[rIdx] * 100)}</span>
                </div>
              ))}
            </div>
          )}

          {/* 5. Devices & Native VST3 Plugin Chain Section */}
          {viewToggles.devices && (
            <div className="bg-[#0a0c14] p-1.5 rounded border border-cyan-900/40 space-y-1.5 font-mono">
              <div className="flex items-center justify-between text-[9px]">
                <span className="text-cyan-300 font-bold uppercase">Devices &amp; VST3</span>
                <div className="flex items-center space-x-1">
                  {onOpenSynthEditor && (
                    <button
                      onClick={() => onOpenSynthEditor(track, index)}
                      className="px-1.5 py-0.5 rounded bg-emerald-950 hover:bg-emerald-800 text-emerald-200 border border-emerald-500/40 font-bold"
                      title="Open Sound Design / Synth Parameter Editor for this track's instrument"
                    >
                      🎛️ Edit
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const usedSlots = new Set(trackVstSlots.map(s => s.slotIndex));
                      const nextFree = [0, 1, 2, 3, 4, 5, 6, 7].find(i => !usedSlots.has(i)) ?? 0;
                      onOpenVstBrowser(index, nextFree);
                    }}
                    className="px-1.5 py-0.5 rounded bg-cyan-950 hover:bg-cyan-800 text-cyan-200 border border-cyan-500/40 font-bold"
                    title="Load a VST3/AU plugin onto this track"
                  >
                    + VST3
                  </button>
                </div>
              </div>

              <div className="flex items-center space-x-1">
                <button
                  type="button"
                  onClick={() => onTrackUpdate(index, { instrumentEnabled: track.instrumentEnabled === false })}
                  className={`p-1 rounded border transition flex-shrink-0 ${
                    track.instrumentEnabled !== false
                      ? 'bg-emerald-600/30 border-emerald-400 text-emerald-300'
                      : 'bg-gray-900 border-gray-700 text-gray-500'
                  }`}
                  title={track.instrumentEnabled !== false ? 'Built-in Instrument ON (Click to turn OFF)' : 'Built-in Instrument OFF (Click to turn ON)'}
                >
                  <Power className="w-3 h-3" />
                </button>
                <select
                  value={track.instrument || 'mono-bass'}
                  onChange={(e) => onTrackUpdate(index, { instrument: e.target.value })}
                  className={`flex-1 min-w-0 bg-[#121420] border border-white/10 rounded text-[10px] px-1.5 py-0.5 outline-none ${
                    track.instrumentEnabled !== false ? 'text-emerald-300' : 'text-gray-500 line-through opacity-60'
                  }`}
                  title="Select built-in instrument synth or sampler for this track"
                >
                <option value="drum-machine">🥁 DNB MPC Drum Kit</option>
                <option value="sampler-kit">🥢 Amen Break Slicer</option>
                <option value="sub-808">🔊 SubLock 808 Sine</option>
                <option value="mono-bass">⚡ Neuro Reese Unison</option>
                <option value="liquid-pad">🎹 Liquid Verve Moog</option>
                <option value="poly-pad">✨ Harmonic Atmosphere</option>
                <option value="lead-synth">🚀 Tech Lead Arp</option>
                <option value="noise-synth">🌪️ Impact &amp; Noise FX</option>
              </select>
              </div>

              {/* Tracktion Engine: Freeze Track & Built-in FX Quick Insert */}
              <div className="flex items-center space-x-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    const nextFrozen = !isFrozen;
                    setIsFrozen(nextFrozen);
                    const jb = JuceBridge.getInstance();
                    if (jb.isNative()) void jb.freezeTrack(index, nextFrozen);
                  }}
                  className={`px-1.5 py-0.5 rounded border text-[9px] font-bold transition flex-shrink-0 ${
                    isFrozen
                      ? 'bg-sky-500 text-black border-sky-300'
                      : 'bg-[#121420] text-sky-300 border-sky-800/60 hover:bg-sky-950'
                  }`}
                  title="Freeze / Unfreeze track in Tracktion Engine to save CPU"
                >
                  ❄️ {isFrozen ? 'Frozen' : 'Freeze'}
                </button>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const fx = e.target.value;
                    if (!fx) return;
                    const jb = JuceBridge.getInstance();
                    if (jb.isNative()) void jb.addTracktionFx(index, fx);
                    e.target.value = '';
                  }}
                  className="flex-1 min-w-0 bg-[#121420] border border-purple-800/50 rounded text-[9px] px-1 py-0.5 text-purple-200 outline-none"
                  title="Insert a native Tracktion Engine built-in FX plugin on this track"
                >
                  <option value="">+ TE FX...</option>
                  <option value="4bandeq">4-Band EQ</option>
                  <option value="comp">Compressor</option>
                  <option value="reverb">Reverb</option>
                  <option value="delay">Delay</option>
                  <option value="chorus">Chorus</option>
                  <option value="phaser">Phaser</option>
                  <option value="lowpass">Low-Pass Filter</option>
                </select>
              </div>

              {trackVstSlots.length > 0 && (
                <div className="space-y-1">
                  {trackVstSlots.map((slot) => (
                    <div
                      key={`${slot.trackIndex}-${slot.slotIndex}`}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/x-neuromod-fx-slot', JSON.stringify({
                          trackIndex: slot.trackIndex,
                          slotIndex: slot.slotIndex,
                        }));
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        if (e.dataTransfer.types.includes('application/x-neuromod-fx-slot')) {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                        }
                      }}
                      onDrop={(e) => {
                        const raw = e.dataTransfer.getData('application/x-neuromod-fx-slot');
                        if (!raw) return;
                        e.preventDefault();
                        e.stopPropagation();
                        try {
                          const src = JSON.parse(raw) as { trackIndex: number; slotIndex: number };
                          if (src.trackIndex === slot.trackIndex && src.slotIndex !== slot.slotIndex) {
                            onSwapPluginSlots(slot.trackIndex, src.slotIndex, slot.slotIndex);
                          }
                        } catch (_) {}
                      }}
                      className={`px-1.5 py-1 rounded border flex items-center justify-between text-[9px] cursor-grab active:cursor-grabbing ${
                        slot.bypassed
                          ? 'bg-gray-900/60 border-gray-700 text-gray-500 line-through'
                          : 'bg-purple-950/50 border-purple-500/40 text-purple-200 hover:border-cyan-400/70'
                      }`}
                      title={`${slot.name} (Slot ${slot.slotIndex + 1}) — Drag to reorder FX chain`}
                    >
                      <span
                        onDoubleClick={() => onOpenPluginWindow(slot)}
                        className="truncate flex-1 pr-1 cursor-pointer hover:text-cyan-200 select-none"
                        title={`Double-click to open ${slot.name} editor window`}
                      >
                        <span className="text-slate-500 mr-1">⋮</span>
                        {slot.isInstrument ? '🎹' : '🔌'} {slot.name}
                      </span>
                      <div className="flex items-center space-x-0.5 flex-shrink-0">
                        <button
                          onClick={() => onTogglePluginBypass(slot)}
                          className={`p-0.5 rounded ${slot.bypassed ? 'text-gray-500' : 'text-emerald-400 hover:bg-white/10'}`}
                          title={slot.bypassed ? 'Enable Plugin' : 'Bypass Plugin'}
                        >
                          <Power className="w-2.5 h-2.5" />
                        </button>
                        <button
                          onClick={() => onOpenPluginWindow(slot)}
                          className="p-0.5 rounded text-cyan-300 hover:bg-white/10"
                          title="Open Native VST3 Editor Window"
                        >
                          <ExternalLink className="w-2.5 h-2.5" />
                        </button>
                        <button
                          onClick={() => {
                            const jb = JuceBridge.getInstance();
                            if (jb.isNative()) void jb.setPluginAlwaysOnTop(slot.trackIndex, slot.slotIndex, true);
                          }}
                          className="p-0.5 rounded text-amber-300 hover:bg-white/10 text-[9px]"
                          title="Pin Native VST3 Window Always-on-Top"
                        >
                          📌
                        </button>
                        <button
                          onClick={() => onUnloadPlugin(slot)}
                          className="p-0.5 rounded text-red-400 hover:bg-red-950"
                          title="Unload Plugin"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 6. Sends Section (Auto-activates on adjustment) */}
          {viewToggles.sends && (
            <div className="bg-[#0a0c14] p-1.5 rounded border border-white/10 space-y-1 font-mono text-[9px]">
              <div className="flex items-center justify-between text-gray-400 uppercase font-bold">
                <span>Sends</span>
                <button
                  onClick={() => onUpdateRouting(track.id, { preFader: !routing.preFader })}
                  className="text-cyan-400 hover:underline"
                  title="Toggle Pre / Post Fader Sends"
                >
                  {routing.preFader ? 'PRE' : 'POST'}
                </button>
              </div>
              {([
                { key: 'aux1', label: '1 CRUSH', accent: 'accent-red-500', text: 'text-red-400' },
                { key: 'aux2', label: '2 REV', accent: 'accent-cyan-400', text: 'text-cyan-400' },
                { key: 'aux3', label: '3 DLY', accent: 'accent-emerald-400', text: 'text-emerald-400' },
                { key: 'aux4', label: '4 SC', accent: 'accent-amber-400', text: 'text-amber-400' }
              ] as const).map((s) => {
                const isEnabled = routing.sendsEnabled?.[s.key] ?? routing.sends[s.key] > 0;
                return (
                  <div key={s.key} className={`flex items-center space-x-1 ${isEnabled ? '' : 'opacity-45'}`}>
                    <span className={`${s.text} w-11 truncate`}>{s.label}</span>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.01"
                      value={routing.sends[s.key]}
                      onChange={(e) => onUpdateSend(track.id, s.key, parseFloat(e.target.value))}
                      className={`flex-1 h-1 bg-gray-700 ${s.accent} rounded cursor-pointer`}
                      title={`Aux Send ${s.label} (${Math.round(routing.sends[s.key] * 100)}%) — routes signal to ${s.label} FX return bus`}
                    />
                    <span className="text-gray-400 w-5 text-right">{Math.round(routing.sends[s.key] * 100)}</span>
                  </div>
                );
              })}
            </div>
          )}

          {/* 7. Track I/O Section */}
          {viewToggles.trackIO && (
            <div className="bg-[#0a0c14] p-1.5 rounded border border-white/10 font-mono text-[9px] space-y-1">
              <div className="text-gray-400 uppercase font-bold">Track I/O</div>
              <select
                value={routing.outputBus}
                onChange={(e) => onUpdateRouting(track.id, { outputBus: e.target.value })}
                className="w-full bg-[#121420] border border-cyan-900/50 rounded text-[10px] px-1 py-0.5 text-cyan-300 outline-none"
                title="Route this track's audio output to Master, a Subgroup Bus, or a discrete VST3 Multi-Out"
              >
                <optgroup label="Internal Busses">
                  <option value="master">Master Out (1-2)</option>
                  <option value="drum_bus">🥁 Drum Bus</option>
                  <option value="bass_bus">🔊 Bass Bus</option>
                  <option value="synth_bus">🎹 Synth Bus</option>
                </optgroup>
                <optgroup label="Discrete VST3 Multi-Outs">
                  <option value="out_kick">Kick Out (3-4)</option>
                  <option value="out_snare">Snare Out (5-6)</option>
                  <option value="out_breaks">Breaks Out (7-8)</option>
                  <option value="out_sub">Sub Out (9-10)</option>
                  <option value="out_reese">Reese Out (11-12)</option>
                </optgroup>
              </select>
            </div>
          )}

          {/* 8. Channel Strip Section (Always Visible) */}
          <div className="bg-[#0a0c14] p-2 rounded border border-white/10 space-y-2 font-mono mt-auto">
            {/* Record Arm, Solo, Mute */}
            <div className="grid grid-cols-3 gap-1 text-[10px] font-bold">
              <button
                onClick={() => onToggleRecordArm(track.id)}
                className={`py-1 rounded border transition ${
                  isRecordArmed
                    ? 'bg-red-600 text-white border-red-400 shadow'
                    : 'bg-[#141724] text-gray-400 border-white/10 hover:text-red-300'
                }`}
                title="Record Arm"
              >
                R
              </button>
              <button
                onClick={() => onToggleSolo(index, track)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onToggleExclusiveSolo();
                }}
                className={`py-1 rounded border transition ${
                  track.solo
                    ? 'bg-amber-400 text-black border-amber-200 shadow'
                    : 'bg-[#141724] text-gray-400 border-white/10 hover:text-amber-300'
                }`}
                title={`Solo (Right-click to toggle Exclusive Solo: ${exclusiveSolo ? 'ON' : 'OFF'})`}
              >
                S
              </button>
              <button
                onClick={() => onToggleMute(index, track)}
                className={`py-1 rounded border transition ${
                  track.muted
                    ? 'bg-red-900/90 text-red-200 border-red-500'
                    : 'bg-[#141724] text-gray-400 border-white/10 hover:text-white'
                }`}
                title="Mute"
              >
                M
              </button>
            </div>

            {/* Bipolar Stereo Pan Control (Aligned + Center Tick + Double-Click Reset) */}
            <div className="space-y-1 text-[9px]">
              <div className="flex items-center justify-between">
                <span className="text-gray-400 flex items-center">
                  PAN
                  {(isPanAuto || isPanOver) && (
                    <span
                      className={`inline-block w-1.5 h-1.5 rounded-full ml-1 ${isPanOver ? 'bg-emerald-400' : 'bg-cyan-400'}`}
                      title={isPanOver ? 'Pan Automation Overridden' : 'Pan Automated'}
                    />
                  )}
                </span>
                <span
                  data-testid={`pan-readout-${track.id}`}
                  className="text-purple-300 font-bold tabular-nums"
                >
                  {Math.abs(track.pan ?? 0) < 0.02
                    ? 'C'
                    : (track.pan ?? 0) < 0
                    ? `L${Math.round(Math.abs(track.pan ?? 0) * 100)}`
                    : `R${Math.round((track.pan ?? 0) * 100)}`}
                </span>
              </div>
              <div className="relative flex items-center w-full min-w-0 py-0.5">
                <div className="pointer-events-none absolute left-1/2 top-0 bottom-0 w-px bg-white/25 -translate-x-1/2" />
                <input
                  type="range"
                  min="-1"
                  max="1"
                  step="0.02"
                  value={track.pan ?? 0}
                  data-testid={`pan-slider-${track.id}`}
                  onChange={(e) => {
                    const nextPan = parseFloat(e.target.value);
                    onTrackUpdate(index, { pan: nextPan });
                    const jb = JuceBridge.getInstance();
                    void jb.setTrackPan(nativeIdx, nextPan);
                    const normPan = clamp01((nextPan + 1) * 0.5);
                    jb.queueParameter(`track_${track.channel}_pan`, normPan, true);
                    automationFocusBus.notifyParameterTouched({
                      trackId: track.id,
                      parameter: 'pan',
                      label: 'Track Pan',
                      value: normPan,
                      isAutomated: isPanAuto,
                      isPlaying,
                    });
                  }}
                  onDoubleClick={() => {
                    onTrackUpdate(index, { pan: 0 });
                    const jb = JuceBridge.getInstance();
                    void jb.setTrackPan(nativeIdx, 0);
                    jb.queueParameter(`track_${track.channel}_pan`, 0.5, true);
                  }}
                  onMouseUp={() => automationFocusBus.notifyParameterReleased(track.id, 'pan')}
                  className={`w-full min-w-0 h-1.5 bg-gray-800 rounded cursor-pointer appearance-auto ${isPanOver ? 'accent-emerald-400 ring-1 ring-emerald-400/50' : isPanAuto ? 'accent-cyan-400' : 'accent-purple-400'}`}
                  title={`Track Stereo Pan (Double-click to center) — ${Math.abs(track.pan ?? 0) < 0.02 ? 'Center' : (track.pan ?? 0) < 0 ? `Left ${Math.round(Math.abs(track.pan ?? 0) * 100)}%` : `Right ${Math.round((track.pan ?? 0) * 100)}%`}`}
                />
              </div>
            </div>

            {/* Peak Hold & Volume Readout */}
            <div className="flex items-center justify-between text-[9px]">
              <button
                onClick={onResetAllPeakHolds}
                className="px-1.5 py-0.5 rounded bg-black/60 border border-white/10 text-amber-300 hover:border-amber-400"
                title={`Peak Hold: ${peakDb.toFixed(1)} dB | RMS: ${(peakDb - 4.2).toFixed(1)} dB (Click to reset all peak holds)`}
              >
                PK {peakDb > -59 ? `${peakDb.toFixed(1)}` : '-∞'}
              </button>
              <span className="flex items-center text-emerald-300 font-bold">
                {(isVolAuto || isVolOver) && (
                  <span
                    className={`inline-block w-1.5 h-1.5 rounded-full mr-1 ${isVolOver ? 'bg-emerald-400' : 'bg-cyan-400'}`}
                    title={isVolOver ? 'Volume Automation Overridden' : 'Volume Automated'}
                  />
                )}
                {linearToDbString(effectiveGain)}
              </span>
            </div>

            {/* Vertical Volume Fader + Calibrated dB Scale + Stereo/Mono Meter (REAPER / Logic Style) */}
            <div className="flex items-stretch justify-center gap-2 py-1.5 bg-[#070910] rounded border border-white/10">
              <div className="flex flex-col items-center justify-center">
                <input
                  type="range"
                  min="0"
                  max="1.25"
                  step="0.01"
                  value={track.volume ?? 0.85}
                  style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    onTrackUpdate(index, { volume: val });
                    const jb = JuceBridge.getInstance();
                    if (jb.isNative()) {
                      const nativeIdx = channelToNativeTrackIndex(track.channel, index);
                      const busGain = routing.outputBus !== 'master' ? midiEngine.getSubgroupVolume(routing.outputBus) : 1.0;
                      void jb.setTrackVolume(nativeIdx, val * xfGain * busGain);
                    }
                    jb.queueParameter(`track_${track.channel}_volume`, clamp01(val), true);
                    automationFocusBus.notifyParameterTouched({
                      trackId: track.id,
                      parameter: 'volume',
                      label: 'Track Volume',
                      value: clamp01(val),
                      isAutomated: isVolAuto,
                      isPlaying,
                    });
                    onPeakHoldUpdate(track.id, val > 0 ? Number((20 * Math.log10(val)).toFixed(1)) : -60);
                  }}
                  onMouseUp={() => automationFocusBus.notifyParameterReleased(track.id, 'volume')}
                  className={`nm-vertical-fader h-32 w-6 cursor-pointer ${isVolOver ? 'ring-1 ring-emerald-400/60' : isVolAuto ? 'ring-1 ring-cyan-400/40' : ''}`}
                  title={`Volume Fader (${linearToDbString(effectiveGain)})`}
                />
              </div>

              {/* Calibrated dB Scale */}
              <div className="flex flex-col justify-between text-[8px] font-mono text-slate-500 py-0.5 select-none">
                <span>+6</span>
                <span className="text-slate-300">0</span>
                <span>-6</span>
                <span>-18</span>
                <span>-36</span>
                <span>-∞</span>
              </div>

              {/* Vertical Stereo / Mono Level Meter right next to Fader */}
              <div className="flex items-center">
                <CanvasAudioMeter width={28} height={128} channel={meterChannel} />
              </div>
            </div>
          </div>

          {/* 9. Crossfader Track Mix Selector (A / ◇ / B) */}
          {viewToggles.crossfader && (
            <div className="grid grid-cols-3 gap-1 font-mono text-[10px] font-bold">
              {([
                { id: 'A', label: 'A', active: 'bg-cyan-500 text-black' },
                { id: 'both', label: '◇', active: 'bg-gray-200 text-black' },
                { id: 'B', label: 'B', active: 'bg-amber-500 text-black' }
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => onCrossfaderChange(track.id, opt.id)}
                  className={`py-0.5 rounded border border-white/10 transition ${
                    xfAssign === opt.id ? opt.active : 'bg-[#0a0c14] text-gray-400 hover:text-white'
                  }`}
                  title={`Assign ${track.name} to Crossfader ${opt.id === 'both' ? 'Both (Unaffected)' : opt.id}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* 10. Comments Section */}
          {viewToggles.comments && (
            <textarea
              rows={2}
              value={commentText}
              onChange={(e) => onCommentChange(track.id, e.target.value)}
              placeholder="Track mixing notes..."
              className="w-full bg-[#0a0c14] border border-white/10 rounded p-1.5 text-[10px] font-mono text-gray-300 outline-none focus:border-cyan-400 resize-none"
            />
          )}
        </div>
      </div>

      {/* Unfolded Drum/Container Sub-Layer Mini Strips */}
      {isContainerTrack && isFoldedOpen && (
        <div className="flex space-x-1.5 bg-[#0a0c14]/90 p-1.5 rounded-lg border border-dashed border-orange-500/40">
          {['Kick Layer', 'Snare Layer', 'Hats Layer'].map((layerName) => (
            <div key={layerName} className="w-24 bg-[#121521] rounded border border-white/10 p-1.5 flex flex-col justify-between font-mono text-[9px]">
              <div className="text-orange-300 font-bold truncate border-b border-white/10 pb-1">{layerName}</div>
              <div className="my-2 flex justify-center">
                <CanvasAudioMeter width={20} height={56} channel="kick" />
              </div>
              <div className="text-center text-gray-400">0.0 dB</div>
            </div>
          ))}
        </div>
      )}
    </React.Fragment>
  );
});
MixerChannelStrip.displayName = 'MixerChannelStrip';

export const DnbMixer: React.FC<DnbMixerProps> = ({ tracks, onTrackUpdate, isPlaying = false, onOpenSynthEditor }) => {
  const [activeTab, setActiveTab] = useState<'strips' | 'matrix' | 'busses'>('strips');
  const [showAutoMixModal, setShowAutoMixModal] = useState<boolean>(false);
  const [showMixCriticModal, setShowMixCriticModal] = useState<boolean>(false);

  // MIXER-PRO-001 + AUDIO-PRO-002: 1:1 Synced Dedicated Audio Track Channel Strips
  const [storeAudioTracks, setStoreAudioTracks] = useState<AudioTrackDef[]>(() => audioTrackStore.getTracks());
  useEffect(() => audioTrackStore.subscribe(setStoreAudioTracks), []);

  // MIXER-PRO-002: Pre/Post-Fader Metering Mode
  const [masterMeterMode, setMasterMeterMode] = useState<'pre' | 'post'>('post');

  // MIXER-PRO-003: VCA / Linked Faders Group
  const [vcaLinkedIds, setVcaLinkedIds] = useState<Set<string>>(() => new Set());
  const handleToggleVcaLink = useCallback((trackId: string) => {
    setVcaLinkedIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  }, []);

  const handleLinkedTrackUpdate = useCallback((trackIndex: number, updates: Partial<MidiTrack>) => {
    const sourceTrack = tracks[trackIndex];
    const prevSnapshot = sourceTrack
      ? { volume: sourceTrack.volume ?? 0.85, pan: sourceTrack.pan ?? 0, muted: Boolean(sourceTrack.muted), solo: Boolean(sourceTrack.solo) }
      : null;

    onTrackUpdate(trackIndex, updates);

    if (sourceTrack && prevSnapshot && (updates.volume !== undefined || updates.pan !== undefined || updates.muted !== undefined || updates.solo !== undefined)) {
      const nextPatch = { ...updates };
      const fieldTag = updates.volume !== undefined ? 'volume' : updates.pan !== undefined ? 'pan' : updates.muted !== undefined ? 'mute' : 'solo';
      CommandHistory.getInstance().record({
        name: `Mixer ${sourceTrack.name} ${fieldTag}`,
        coalesceKey: `mixer_${sourceTrack.id}_${fieldTag}`,
        execute: () => onTrackUpdate(trackIndex, nextPatch),
        undo: () => onTrackUpdate(trackIndex, prevSnapshot),
      });
    }

    if (
      updates.volume !== undefined &&
      sourceTrack &&
      vcaLinkedIds.has(sourceTrack.id) &&
      vcaLinkedIds.size > 1
    ) {
      const delta = updates.volume - (sourceTrack.volume ?? 0.85);
      const jb = JuceBridge.getInstance();
      tracks.forEach((t, idx) => {
        if (idx === trackIndex || !vcaLinkedIds.has(t.id)) return;
        const nextVol = Math.max(0, Math.min(1.25, Number(((t.volume ?? 0.85) + delta).toFixed(3))));
        onTrackUpdate(idx, { volume: nextVol });
        if (jb.isNative()) {
          const nativeIdx = channelToNativeTrackIndex(t.channel, idx);
          void jb.setTrackVolume(nativeIdx, nextVol);
        }
      });
    }
  }, [tracks, onTrackUpdate, vcaLinkedIds]);

  // MIXER-PRO-006: A/B Mix Compare Snapshot State
  type MixSnap = Array<{ id: string; volume: number; pan: number; muted: boolean; solo: boolean }>;
  const [mixSlot, setMixSlot] = useState<'A' | 'B'>('A');
  const mixSnapshotsRef = useRef<{ A: MixSnap | null; B: MixSnap | null }>({ A: null, B: null });

  const captureCurrentMix = useCallback((): MixSnap => {
    return tracks.map((t) => ({
      id: t.id,
      volume: t.volume ?? 0.85,
      pan: t.pan ?? 0,
      muted: Boolean(t.muted),
      solo: Boolean(t.solo),
    }));
  }, [tracks]);

  const applyMixSnapshot = useCallback((snap: MixSnap) => {
    const jb = JuceBridge.getInstance();
    snap.forEach((s) => {
      const idx = tracks.findIndex((t) => t.id === s.id);
      if (idx === -1) return;
      onTrackUpdate(idx, { volume: s.volume, pan: s.pan, muted: s.muted, solo: s.solo });
      if (jb.isNative()) {
        const nativeIdx = channelToNativeTrackIndex(tracks[idx].channel, idx);
        void jb.setTrackVolume(nativeIdx, s.volume);
        void jb.setTrackPan(nativeIdx, s.pan);
        void jb.setTrackMute(tracks[idx].channel, s.muted);
      }
    });
  }, [tracks, onTrackUpdate]);

  const handleSwitchMixSlot = useCallback((target: 'A' | 'B') => {
    if (target === mixSlot) return;
    mixSnapshotsRef.current[mixSlot] = captureCurrentMix();
    const targetSnap = mixSnapshotsRef.current[target];
    if (targetSnap) {
      applyMixSnapshot(targetSnap);
    } else {
      mixSnapshotsRef.current[target] = captureCurrentMix();
    }
    setMixSlot(target);
  }, [mixSlot, captureCurrentMix, applyMixSnapshot]);

  const handleCopyMixAtoB = useCallback(() => {
    const cur = captureCurrentMix();
    mixSnapshotsRef.current[mixSlot === 'A' ? 'B' : 'A'] = cur;
  }, [mixSlot, captureCurrentMix]);
  const [activeGenTrackIndex, setActiveGenTrackIndex] = useState<number | null>(null);
  const [, setAutoBusTick] = useState<number>(0);

  useEffect(() => {
    return automationFocusBus.subscribe(() => setAutoBusTick(v => v + 1));
  }, []);

  // NeuroMod Mix View: Bottom-Left View Toggles
  const [viewToggles, setViewToggles] = useState<MixViewToggles>(DEFAULT_MIX_VIEW_TOGGLES);

  // NeuroMod Mix View Per-Track State (synced with persistent MixerStateStore)
  const [mixerSnap, setMixerSnap] = useState(() => mixerStateStore.getSnapshot());
  useEffect(() => mixerStateStore.subscribe(setMixerSnap), []);
  const recordArmed = mixerSnap.recordArmed;
  const trackRemotes = mixerSnap.trackRemotes;
  const routings = mixerSnap.routings;

  const [exclusiveSolo, setExclusiveSolo] = useState<boolean>(true);
  const [foldedTracks, setFoldedTracks] = useState<Record<string, boolean>>({});
  const [trackCrossfader, setTrackCrossfader] = useState<Record<string, CrossfaderAssign>>({});
  const [globalCrossfader, setGlobalCrossfader] = useState<number>(0); // -1 (A) .. 0 (Center) .. +1 (B)
  const [trackComments, setTrackComments] = useState<Record<string, string>>({});
  const [peakHoldDb, setPeakHoldDb] = useState<Record<string, number>>({});
  const [activeLauncherClip, setActiveLauncherClip] = useState<Record<string, number | null>>({});

  // Output Monitoring Panel (Master Strip)
  const [monitorDim, setMonitorDim] = useState<boolean>(false);
  const [monitorMono, setMonitorMono] = useState<boolean>(false);
  const [cueLevel, setCueLevel] = useState<number>(0.8);

  // Native VST3 Plugin Hosting State
  const [loadedPlugins, setLoadedPlugins] = useState<LoadedVstSlot[]>([]);
  const [vstBrowserTarget, setVstBrowserTarget] = useState<{ trackIndex: number; slotIndex: number } | null>(null);
  const [vstWindowError, setVstWindowError] = useState<string | null>(null);

  // Native Audio Tracks (from AudioTrackEngine) so ALL Audio & MIDI tracks appear in the Mixer
  const [audioTrackStrips, setAudioTrackStrips] = useState<Array<{
    trackIndex: number;
    name: string;
    clipCount: number;
    volume: number;
    muted: boolean;
    solo: boolean;
    isMono: boolean;
  }>>([]);

  const bridge = JuceBridge.getInstance();

  const refreshLoadedPlugins = useCallback(async () => {
    try {
      const list = await bridge.getLoadedPlugins();
      if (Array.isArray(list)) setLoadedPlugins(list);
    } catch (_) {}
    try {
      const clips = await bridge.getAudioClips();
      if (Array.isArray(clips) && clips.length > 0) {
        const byTrack = new Map<number, { name: string; count: number; gain: number; isMono: boolean }>();
        clips.forEach((c) => {
          const idx = typeof c.trackIndex === 'number' ? c.trackIndex : 0;
          const prev = byTrack.get(idx);
          if (!prev) {
            byTrack.set(idx, { name: c.name || `Audio Track ${idx + 1}`, count: 1, gain: typeof c.gain === 'number' ? c.gain : 0.85, isMono: Boolean(c.isMono) });
          } else {
            prev.count += 1;
          }
        });
        setAudioTrackStrips(
          Array.from(byTrack.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([trackIndex, info]) => ({
              trackIndex,
              name: info.name,
              clipCount: info.count,
              volume: info.gain,
              muted: false,
              solo: false,
              isMono: info.isMono,
            }))
        );
      }
    } catch (_) {}
  }, [bridge]);

  useEffect(() => {
    void refreshLoadedPlugins();
  }, [refreshLoadedPlugins]);

  // 4 Dedicated DNB AUX Return Busses
  const [auxBusses, setAuxBusses] = useState<AuxBus[]>([
    { id: 'aux_1', name: 'AUX 1 CRUSH', color: '#ef4444', volume: 0.8, muted: false, solo: false, fxType: 'Tape Saturation / Clipper', fxParam: 'Drive', fxParamValue: 72 },
    { id: 'aux_2', name: 'AUX 2 REVERB', color: '#38bdf8', volume: 0.75, muted: false, solo: false, fxType: 'Lush Shimmer Reverb', fxParam: 'Decay (s)', fxParamValue: 3.8 },
    { id: 'aux_3', name: 'AUX 3 DELAY', color: '#10b981', volume: 0.7, muted: false, solo: false, fxType: 'Ping-Pong 1/8D Delay', fxParam: 'Feedback', fxParamValue: 48 },
    { id: 'aux_4', name: 'AUX 4 SIDECHAIN', color: '#f59e0b', volume: 0.85, muted: false, solo: false, fxType: 'Kick/Snare Duck Scrape', fxParam: 'Dip Depth (dB)', fxParamValue: 85 }
  ]);

  // Master & Subgroup Busses
  const [subgroups, setSubgroups] = useState({
    drum_bus: { volume: 0.9, muted: false, solo: false, name: 'DRUM BUS', color: '#ff4444' },
    bass_bus: { volume: 0.9, muted: false, solo: false, name: 'BASS BUS', color: '#6366f1' },
    synth_bus: { volume: 0.85, muted: false, solo: false, name: 'SYNTH BUS', color: '#10b981' },
    master: { volume: 0.95, muted: false, solo: false, name: 'MASTER OUT', color: '#f59e0b' }
  });

  useEffect(() => {
    mixerStateStore.ensureTracks(tracks.map((t) => ({ id: t.id, channel: t.channel })));
  }, [tracks]);

  const toggleViewSection = (key: keyof MixViewToggles) => {
    setViewToggles(prev => {
      const nextVal = !prev[key];
      const next = { ...prev, [key]: nextVal };
      // Bitwig spec: Big Meters and Clip Launcher are mutually exclusive in Mixer Panel
      if (key === 'clipLauncher' && nextVal) next.bigMeters = false;
      if (key === 'bigMeters' && nextVal) next.clipLauncher = false;
      return next;
    });
  };

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const exclusiveSoloRef = useRef(exclusiveSolo);
  exclusiveSoloRef.current = exclusiveSolo;

  const updateRouting = useCallback((trackId: string, updates: Partial<ChannelRouting>) => {
    if (updates.outputBus) {
      midiEngine.setTrackBusRouting(trackId, updates.outputBus);
    }
    const trkIdx = tracksRef.current.findIndex(t => t.id === trackId);
    if (trkIdx >= 0) {
      const nativeIdx = channelToNativeTrackIndex(tracksRef.current[trkIdx].channel, trkIdx);
      if (typeof updates.preFader === 'boolean') {
        void bridge.setTrackPreFader(nativeIdx, updates.preFader);
      }
      if (typeof updates.phaseInvert === 'boolean') {
        void bridge.setTrackChannelEq(nativeIdx, { ...DEFAULT_CHANNEL_EQ, phaseInvert: updates.phaseInvert });
      }
    }
    mixerStateStore.updateRouting(trackId, updates, trkIdx >= 0 ? tracksRef.current[trkIdx].channel : undefined);
  }, [bridge]);

  const updateSend = useCallback((trackId: string, auxKey: keyof ChannelRouting['sends'], value: number) => {
    midiEngine.setTrackAuxSend(trackId, auxKey, value);
    const trkIdx = tracksRef.current.findIndex(t => t.id === trackId);
    if (trkIdx >= 0) {
      const nativeIdx = channelToNativeTrackIndex(tracksRef.current[trkIdx].channel, trkIdx);
      const auxIdx = auxKey === 'aux1' ? 0 : auxKey === 'aux2' ? 1 : auxKey === 'aux3' ? 2 : 3;
      void bridge.setTrackAuxSend(nativeIdx, auxIdx, value);
    }
    mixerStateStore.updateSend(trackId, auxKey, value, trkIdx >= 0 ? tracksRef.current[trkIdx].channel : undefined);
  }, [bridge]);

  const handleDisableAllUnusedSends = useCallback(() => {
    mixerStateStore.disableAllUnusedSends();
  }, []);

  const handleResetAllPeakHolds = useCallback(() => {
    setPeakHoldDb({});
  }, []);

  const handleToggleSolo = useCallback((index: number, track: MidiTrack) => {
    const nextSolo = !track.solo;
    if (exclusiveSoloRef.current && nextSolo) {
      tracksRef.current.forEach((t, i) => {
        if (i !== index && t.solo) {
          onTrackUpdate(i, { solo: false });
          void bridge.invoke('setTrackSolo', t.channel, false);
        }
      });
    }
    onTrackUpdate(index, { solo: nextSolo });
    void bridge.invoke('setTrackSolo', track.channel, nextSolo);
  }, [onTrackUpdate, bridge]);

  const handleToggleMute = useCallback((index: number, track: MidiTrack) => {
    const nextMuted = !track.muted;
    onTrackUpdate(index, { muted: nextMuted });
    void bridge.invoke('setTrackMute', track.channel, nextMuted);
  }, [onTrackUpdate, bridge]);

  const handlePluginLoaded = useCallback((_trackIndex: number, _slotIndex: number, _plugin: VstPluginInfo) => {
    void refreshLoadedPlugins();
  }, [refreshLoadedPlugins]);

  const handleTogglePluginBypass = useCallback(async (slot: LoadedVstSlot) => {
    await bridge.setPluginBypass(slot.trackIndex, slot.slotIndex, !slot.bypassed);
    void refreshLoadedPlugins();
  }, [bridge, refreshLoadedPlugins]);

  const handleUnloadPlugin = useCallback(async (slot: LoadedVstSlot) => {
    await bridge.unloadPlugin(slot.trackIndex, slot.slotIndex);
    void refreshLoadedPlugins();
  }, [bridge, refreshLoadedPlugins]);

  const handleSwapPluginSlots = useCallback((trackIndex: number, fromSlot: number, toSlot: number) => {
    setLoadedPlugins((prev) =>
      prev.map((p) => {
        if (p.trackIndex !== trackIndex) return p;
        if (p.slotIndex === fromSlot) return { ...p, slotIndex: toSlot };
        if (p.slotIndex === toSlot) return { ...p, slotIndex: fromSlot };
        return p;
      })
    );
    if (bridge.isNative()) {
      void bridge.swapPluginSlots(trackIndex, fromSlot, toSlot);
    }
  }, [bridge]);

  const handleOpenPluginWindow = useCallback(async (slot: LoadedVstSlot) => {
    setVstWindowError(null);
    try {
      const ok = await bridge.openPluginWindow(slot.trackIndex, slot.slotIndex);
      if (!ok) {
        setVstWindowError(`Could not open native editor window for ${slot.name}.`);
      }
    } catch (err: any) {
      setVstWindowError(err?.message || `Error opening editor for ${slot.name}.`);
    }
  }, [bridge]);

  const handleToggleFold = useCallback((trackId: string) => {
    setFoldedTracks(prev => ({ ...prev, [trackId]: !prev[trackId] }));
  }, []);

  const handleToggleLauncherSlot = useCallback((trackId: string, slotIdx: number, isCurrentlyActive: boolean) => {
    setActiveLauncherClip(prev => ({ ...prev, [trackId]: isCurrentlyActive ? null : slotIdx }));
  }, []);

  const handleUpdateRemote = useCallback((trackId: string, rIdx: number, val: number) => {
    mixerStateStore.setRemote(trackId, rIdx, val);
    const trkIdx = tracksRef.current.findIndex(t => t.id === trackId);
    if (trkIdx >= 0 && bridge.isNative()) {
      const nativeIdx = channelToNativeTrackIndex(tracksRef.current[trkIdx].channel, trkIdx);
      void bridge.setTrackRemote(nativeIdx, rIdx, val);
    }
  }, [bridge]);

  const handleOpenVstBrowser = useCallback((trackIndex: number, slotIndex: number) => {
    setVstBrowserTarget({ trackIndex, slotIndex });
  }, []);

  const handleToggleRecordArm = useCallback((trackId: string) => {
    mixerStateStore.toggleRecordArm(trackId);
  }, []);

  const handleToggleExclusiveSolo = useCallback(() => {
    setExclusiveSolo(prev => !prev);
  }, []);

  const handlePeakHoldUpdate = useCallback((trackId: string, valDb: number) => {
    setPeakHoldDb(prev => ({
      ...prev,
      [trackId]: Math.max(prev[trackId] ?? -60, valDb)
    }));
  }, []);

  const handleCrossfaderChange = useCallback((trackId: string, assign: CrossfaderAssign) => {
    setTrackCrossfader(prev => ({ ...prev, [trackId]: assign }));
  }, []);

  const handleCommentChange = useCallback((trackId: string, comment: string) => {
    setTrackComments(prev => ({ ...prev, [trackId]: comment }));
  }, []);

  const effectiveMasterGain = subgroups.master.volume * (monitorDim ? 0.1 : 1.0);

  return (
    <div className="flex flex-col h-full bg-[#07060a]/95 text-gray-200 rounded-xl border border-purple-900/40 shadow-2xl overflow-hidden font-sans">
      {/* Top Console Bar */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-[#0c0a13]/95 border-b border-purple-900/40 flex-shrink-0">
        <div className="flex items-center space-x-3">
          <Sliders className="w-5 h-5 text-emerald-400" />
          <h2 className="text-sm font-black tracking-wider text-emerald-300 uppercase">
            Mix View &amp; VST3 Console
          </h2>
          <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-400 border border-emerald-800/60 font-mono font-bold">
            {tracks.length} Ch • {loadedPlugins.length} VST3 Active
          </span>
        </div>

        {/* Actions & View Tabs */}
        <div className="flex items-center space-x-2">
          <button
            onClick={() => {
              const usedSlots = new Set(loadedPlugins.filter(p => p.trackIndex === 0).map(s => s.slotIndex));
              const nextFree = [0, 1, 2, 3, 4, 5, 6, 7].find(i => !usedSlots.has(i)) ?? 0;
              setVstBrowserTarget({ trackIndex: 0, slotIndex: nextFree });
            }}
            className="px-2.5 py-1 rounded bg-cyan-950/80 hover:bg-cyan-900 border border-cyan-500/50 text-cyan-300 text-xs font-mono font-bold flex items-center space-x-1.5 transition"
            title="Scan and load 3rd-party VST3 / AU plugins onto any track"
          >
            <Plug className="w-3.5 h-3.5" />
            <span>VST3 Plugins</span>
          </button>

          <button
            onClick={handleDisableAllUnusedSends}
            className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 text-[11px] font-mono transition"
            title="NeuroMod Mix View: Disable All Unused Sends (0% sends)"
          >
            Disable Unused Sends
          </button>

          {/* MIXER-PRO-006: A/B Mix Compare Controls */}
          <div className="flex items-center space-x-0.5 bg-[#040307] p-0.5 rounded border border-cyan-900/50 text-[10px] font-mono">
            <button
              type="button"
              onClick={() => handleSwitchMixSlot('A')}
              className={`px-2 py-0.5 rounded font-bold transition ${
                mixSlot === 'A' ? 'bg-cyan-500 text-black shadow' : 'text-gray-400 hover:text-cyan-200'
              }`}
              title="Mix Snapshot A"
            >
              A
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMixSlot('B')}
              className={`px-2 py-0.5 rounded font-bold transition ${
                mixSlot === 'B' ? 'bg-amber-400 text-black shadow' : 'text-gray-400 hover:text-amber-200'
              }`}
              title="Mix Snapshot B (A/B Mix Compare)"
            >
              B
            </button>
            <button
              type="button"
              onClick={handleCopyMixAtoB}
              className="px-1.5 py-0.5 rounded text-slate-400 hover:text-white hover:bg-white/10"
              title={`Copy current Mix ${mixSlot} into Mix ${mixSlot === 'A' ? 'B' : 'A'}`}
            >
              {mixSlot === 'A' ? 'A→B' : 'B→A'}
            </button>
          </div>

          {vcaLinkedIds.size > 0 && (
            <button
              type="button"
              onClick={() => setVcaLinkedIds(new Set())}
              className="px-2 py-1 rounded bg-cyan-950/70 hover:bg-cyan-900 border border-cyan-500/50 text-cyan-200 text-[10px] font-mono font-bold transition"
              title="Clear all VCA linked faders"
            >
              🔗 VCA ({vcaLinkedIds.size}) ×
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowMixCriticModal(true)}
            className="px-2.5 py-1 rounded bg-gradient-to-r from-cyan-950 to-fuchsia-950 hover:from-cyan-900 hover:to-fuchsia-900 border border-cyan-500/50 text-cyan-200 text-xs font-mono font-bold flex items-center space-x-1 transition"
            title="INNOV-002 & INNOV-003: Closed-Loop AI Mix Critic & Reference Track DNA Transfer"
          >
            <span>🧠</span>
            <span>Mix Critic</span>
          </button>

          <button
            onClick={() => setShowAutoMixModal(true)}
            className="px-2.5 py-1 rounded bg-gradient-to-r from-purple-950 to-indigo-950 hover:from-purple-900 hover:to-indigo-900 border border-purple-500/50 text-purple-300 text-xs font-mono font-bold flex items-center space-x-1.5 transition"
            title="AI Autonomous Mixing & True-Peak Mastering"
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
            <span>AI Master</span>
          </button>

          <div className="flex space-x-1 bg-[#040307] p-1 rounded-lg border border-purple-900/40">
            {([
              { id: 'strips', label: '🎚️ Mix View' },
              { id: 'matrix', label: '🔀 Routing' },
              { id: 'busses', label: '🎛️ Busses' }
            ] as const).map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`px-2.5 py-1 rounded text-xs font-mono font-bold transition ${
                  activeTab === t.id
                    ? 'bg-emerald-600 text-black shadow'
                    : 'text-gray-400 hover:text-emerald-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Console Content */}
      <div className="flex-1 overflow-x-auto overflow-y-auto p-3 custom-scrollbar">
        {vstWindowError && (
          <div className="mb-2 px-3 py-1.5 rounded bg-red-950/80 border border-red-500/50 text-red-200 text-xs font-mono flex items-center justify-between">
            <span>⚠️ {vstWindowError}</span>
            <button onClick={() => setVstWindowError(null)} className="text-red-300 hover:text-white ml-3">Dismiss</button>
          </div>
        )}
        {activeTab === 'strips' && (
          <div className="flex space-x-2.5 min-w-max pb-2 items-stretch">
            {/* Track Channel Strips (Memoized per track) */}
            {tracks.map((track, index) => {
              const routing = routings[track.id] || {
                trackId: track.id,
                outputBus: 'master',
                sends: { aux1: 0, aux2: 0, aux3: 0, aux4: 0 },
                sendsEnabled: { aux1: false, aux2: false, aux3: false, aux4: false },
                preFader: false,
                phaseInvert: false
              };
              const trackVstSlots = loadedPlugins.filter(p => p.trackIndex === index).sort((a, b) => a.slotIndex - b.slotIndex);
              const isFoldedOpen = Boolean(foldedTracks[track.id]);
              const xfAssign: CrossfaderAssign = trackCrossfader[track.id] || 'both';
              const remotes = trackRemotes[track.id] || [0.75, 0.35, 0.5];

              return (
                <MixerChannelStrip
                  key={track.id}
                  track={track}
                  index={index}
                  routing={routing}
                  trackVstSlots={trackVstSlots}
                  viewToggles={viewToggles}
                  isRecordArmed={Boolean(recordArmed[track.id])}
                  isFoldedOpen={isFoldedOpen}
                  xfAssign={xfAssign}
                  globalCrossfader={globalCrossfader}
                  peakHoldVal={peakHoldDb[track.id]}
                  remotes={remotes}
                  activeLauncherSlot={activeLauncherClip[track.id] ?? null}
                  commentText={trackComments[track.id] || ''}
                  exclusiveSolo={exclusiveSolo}
                  isPlaying={isPlaying}
                  isVcaLinked={vcaLinkedIds.has(track.id)}
                  onToggleVcaLink={handleToggleVcaLink}
                  onToggleFold={handleToggleFold}
                  onOpenGenModal={setActiveGenTrackIndex}
                  onTrackUpdate={handleLinkedTrackUpdate}
                  onToggleLauncherSlot={handleToggleLauncherSlot}
                  onUpdateRemote={handleUpdateRemote}
                  onOpenVstBrowser={handleOpenVstBrowser}
                  onOpenSynthEditor={onOpenSynthEditor}
                  onTogglePluginBypass={handleTogglePluginBypass}
                  onOpenPluginWindow={handleOpenPluginWindow}
                  onUnloadPlugin={handleUnloadPlugin}
                  onSwapPluginSlots={handleSwapPluginSlots}
                  onUpdateSend={updateSend}
                  onUpdateRouting={updateRouting}
                  onToggleRecordArm={handleToggleRecordArm}
                  onToggleSolo={handleToggleSolo}
                  onToggleExclusiveSolo={handleToggleExclusiveSolo}
                  onToggleMute={handleToggleMute}
                  onResetAllPeakHolds={handleResetAllPeakHolds}
                  onPeakHoldUpdate={handlePeakHoldUpdate}
                  onCrossfaderChange={handleCrossfaderChange}
                  onCommentChange={handleCommentChange}
                />
              );
            })}

            {/* MIXER-PRO-001 + AUDIO-PRO-002: Dedicated Audio Track Channel Strips (1:1 synced with AudioTrackStore) */}
            {storeAudioTracks.map((at) => {
              const clipInfo = audioTrackStrips.find((s) => s.trackIndex === at.index);
              const audioBusVsts = loadedPlugins.filter((p) => p.trackIndex === 7).sort((a, b) => a.slotIndex - b.slotIndex);
              return (
                <div
                  key={`audio-track-${at.index}`}
                  className="w-44 flex flex-col bg-[#0c1320]/95 rounded-lg border border-sky-500/45 overflow-hidden shadow-xl font-mono"
                >
                  <div
                    className="px-2.5 py-2 border-b border-white/10 flex items-center justify-between gap-1"
                    style={{ borderTop: `3px solid ${at.color || '#38bdf8'}`, background: 'rgba(56,189,248,0.14)' }}
                  >
                    <span className="text-xs font-bold truncate text-sky-100" title={`Audio Track: ${at.name}`}>
                      🌊 {at.name}
                    </span>
                    <span className="text-[9px] text-sky-300 bg-sky-950/80 px-1 rounded flex-shrink-0">
                      AUD {at.index + 1}
                    </span>
                  </div>
                  <div className="p-2 flex-1 flex flex-col justify-between space-y-2 text-[9px]">
                    {/* Clip Count + ST/MONO + Phase Invert */}
                    <div className="flex items-center justify-between text-sky-300/80 bg-[#0a0c14] px-1.5 py-1 rounded border border-sky-900/50 gap-1">
                      <span>{clipInfo?.clipCount ?? 0}c</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => audioTrackStore.updateTrack(at.index, { phaseInvert: !at.phaseInvert })}
                          className={`px-1 py-0.5 rounded text-[8px] font-bold border ${
                            at.phaseInvert ? 'bg-amber-400 text-black border-amber-200' : 'bg-slate-900 text-slate-400 border-slate-700'
                          }`}
                          title="Phase Invert (Ø)"
                        >
                          Ø
                        </button>
                        <button
                          type="button"
                          onClick={() => audioTrackStore.updateTrack(at.index, { isMono: !at.isMono })}
                          className={`px-1.5 py-0.5 rounded text-[8px] font-bold border transition ${
                            at.isMono
                              ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                              : 'bg-sky-500/25 border-sky-400 text-sky-200'
                          }`}
                          title="Toggle Stereo / Mono"
                        >
                          {at.isMono ? 'MONO' : 'ST'}
                        </button>
                      </div>
                    </div>

                    {/* AUDIO-PRO-002: Insert FX Chain Slot (routed through PluginHostManager w/ PDC) */}
                    <div className="bg-[#080b12] p-1.5 rounded border border-sky-900/40 space-y-1">
                      <div className="flex items-center justify-between text-[8px] text-sky-300/80">
                        <span className="font-bold">INSERT FX (PDC)</span>
                        <button
                          type="button"
                          onClick={() => handleOpenVstBrowser(7, Math.min(7, audioBusVsts.length))}
                          className="px-1 rounded bg-sky-900/70 hover:bg-sky-700 text-sky-100"
                          title="Add VST3/LV2 Insert FX to Audio Bus"
                        >
                          + FX
                        </button>
                      </div>
                      {audioBusVsts.slice(0, 2).map((slot) => (
                        <div key={slot.slotIndex} className="flex items-center justify-between text-[8px] bg-slate-900/80 px-1 py-0.5 rounded">
                          <span className="truncate text-cyan-200">{slot.name}</span>
                          <button
                            type="button"
                            onClick={() => handleTogglePluginBypass(slot)}
                            className={`px-1 rounded ${slot.bypassed ? 'text-slate-500' : 'text-emerald-300'}`}
                          >
                            {slot.bypassed ? 'OFF' : 'ON'}
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* AUDIO-PRO-002: 4 Aux Sends (Crush / Reverb / Delay / Sidechain) */}
                    <div className="bg-[#080b12] p-1.5 rounded border border-sky-900/40 space-y-1">
                      <div className="text-[8px] text-sky-300/80 font-bold">AUX SENDS</div>
                      {([
                        { key: 'aux1', idx: 0, label: 'Crush' },
                        { key: 'aux2', idx: 1, label: 'Verb' },
                        { key: 'aux3', idx: 2, label: 'Delay' },
                        { key: 'aux4', idx: 3, label: 'Duck' },
                      ] as const).map((aux) => (
                        <div key={aux.key} className="flex items-center gap-1 text-[8px]">
                          <span className="w-7 text-slate-400">{aux.label}</span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.02}
                            value={at.sends[aux.key]}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              audioTrackStore.updateTrack(at.index, { sends: { ...at.sends, [aux.key]: val } });
                              if (bridge.isNative()) void bridge.setTrackAuxSend(7, aux.idx, val);
                            }}
                            className="flex-1 accent-sky-400 h-1 cursor-pointer"
                          />
                          <span className="w-6 text-right text-sky-200">{Math.round(at.sends[aux.key] * 100)}</span>
                        </div>
                      ))}
                    </div>

                    {/* Output Bus Selector */}
                    <select
                      value={at.outputBus}
                      onChange={(e) => audioTrackStore.updateTrack(at.index, { outputBus: e.target.value as AudioTrackDef['outputBus'] })}
                      className="w-full bg-[#090d16] text-sky-200 border border-sky-900/60 rounded px-1.5 py-0.5 text-[9px] outline-none"
                      title="Audio Track Output Bus"
                    >
                      <option value="Master">Out: Master</option>
                      <option value="Drum Bus">Out: Drum Bus</option>
                      <option value="Bass Bus">Out: Bass Bus</option>
                      <option value="Music Bus">Out: Music Bus</option>
                    </select>

                    {/* Record Arm / Solo / Mute */}
                    <div className="grid grid-cols-3 gap-1 text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={() => audioTrackStore.updateTrack(at.index, { recordArmed: !at.recordArmed })}
                        className={`py-1 rounded border transition ${
                          at.recordArmed ? 'bg-rose-600 text-white border-rose-300' : 'bg-[#141724] text-rose-300 border-white/10'
                        }`}
                        title="Record Arm"
                      >
                        ●
                      </button>
                      <button
                        type="button"
                        onClick={() => audioTrackStore.updateTrack(at.index, { solo: !at.solo })}
                        className={`py-1 rounded border transition ${
                          at.solo ? 'bg-amber-400 text-black border-amber-200' : 'bg-[#141724] text-gray-400 border-white/10 hover:text-amber-300'
                        }`}
                        title="Solo Audio Track"
                      >
                        S
                      </button>
                      <button
                        type="button"
                        onClick={() => audioTrackStore.updateTrack(at.index, { muted: !at.muted })}
                        className={`py-1 rounded border transition ${
                          at.muted ? 'bg-red-900/90 text-red-200 border-red-500' : 'bg-[#141724] text-gray-400 border-white/10 hover:text-white'
                        }`}
                        title="Mute Audio Track"
                      >
                        M
                      </button>
                    </div>

                    {/* Pan + Level Readout */}
                    <div className="flex items-center justify-between text-sky-300 font-bold">
                      <input
                        type="range"
                        min={-1}
                        max={1}
                        step={0.05}
                        value={at.pan}
                        onChange={(e) => audioTrackStore.updateTrack(at.index, { pan: Number(e.target.value) })}
                        onDoubleClick={() => audioTrackStore.updateTrack(at.index, { pan: 0 })}
                        className="w-16 accent-cyan-400 h-1 cursor-pointer"
                        title={`Pan: ${at.pan === 0 ? 'Center' : at.pan > 0 ? `R${Math.round(at.pan * 100)}` : `L${Math.round(Math.abs(at.pan) * 100)}`}`}
                      />
                      <span>{linearToDbString(at.muted ? 0 : at.volume)}</span>
                    </div>

                    {/* Vertical Volume Fader + Calibrated dB Scale + Meter */}
                    <div className="flex items-stretch justify-center gap-2 py-1.5 bg-[#070910] rounded border border-white/10">
                      <div className="flex flex-col items-center justify-center">
                        <input
                          type="range"
                          min="0"
                          max="1.5"
                          step="0.01"
                          value={at.volume}
                          style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                          onChange={(e) => audioTrackStore.updateTrack(at.index, { volume: parseFloat(e.target.value) })}
                          onDoubleClick={() => audioTrackStore.updateTrack(at.index, { volume: 1.0 })}
                          className="nm-vertical-fader h-32 w-6 cursor-pointer"
                          title={`Audio Track Volume Fader (${linearToDbString(at.volume)} — double-click to reset)`}
                        />
                      </div>
                      <div className="flex flex-col justify-between text-[8px] font-mono text-slate-500 py-0.5 select-none">
                        <span>+6</span>
                        <span className="text-slate-300">0</span>
                        <span>-6</span>
                        <span>-18</span>
                        <span>-36</span>
                        <span>-∞</span>
                      </div>
                      <div className="flex items-center">
                        <CanvasAudioMeter width={24} height={128} channel="audio" />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Inline FX Return Tracks (when Show FX Tracks toggle is ON) */}
            {viewToggles.showFxTracks && auxBusses.map((aux, auxIdx) => {
              const pushAuxState = (next: AuxBus) => {
                setAuxBusses(prev => prev.map(b => b.id === aux.id ? next : b));
                void bridge.setAuxReturnState(auxIdx, next.volume, next.muted, next.solo, next.fxParamValue);
              };
              return (
              <div
                key={aux.id}
                className="w-40 flex flex-col bg-[#0d101b]/95 rounded-lg border border-purple-500/30 overflow-hidden shadow-xl font-mono"
              >
                <div
                  className="px-2 py-2 border-b border-white/10 text-[10px] font-bold text-white truncate"
                  style={{ borderTop: `3px solid ${aux.color}`, background: `${aux.color}22` }}
                >
                  FX: {aux.name}
                </div>
                <div className="p-2 flex-1 flex flex-col justify-between space-y-2 text-[9px]">
                  <div className="text-gray-400 truncate" title={aux.fxType}>{aux.fxType}</div>
                  {/* FX Parameter Control (Drive / Decay / Feedback / Dip Depth) */}
                  <div className="space-y-0.5 bg-[#070910] p-1.5 rounded border border-white/10">
                    <div className="flex justify-between text-[8px] text-purple-300">
                      <span>{aux.fxParam}</span>
                      <span>{auxIdx === 1 ? `${aux.fxParamValue.toFixed(1)}s` : `${Math.round(aux.fxParamValue)}%`}</span>
                    </div>
                    <input
                      type="range"
                      min={auxIdx === 1 ? '0.5' : '0'}
                      max={auxIdx === 1 ? '8' : '100'}
                      step={auxIdx === 1 ? '0.1' : '1'}
                      value={aux.fxParamValue}
                      onChange={(e) => pushAuxState({ ...aux, fxParamValue: parseFloat(e.target.value) })}
                      className="w-full min-w-0 h-1 bg-gray-700 accent-purple-400 rounded cursor-pointer"
                      title={`${aux.name} ${aux.fxParam}`}
                    />
                  </div>
                  {/* Mute / Solo for AUX Return */}
                  <div className="grid grid-cols-2 gap-1 text-[9px] font-bold">
                    <button
                      onClick={() => pushAuxState({ ...aux, solo: !aux.solo })}
                      className={`py-0.5 rounded border transition ${
                        aux.solo ? 'bg-amber-400 text-black border-amber-200' : 'bg-[#141724] text-gray-400 border-white/10 hover:text-amber-300'
                      }`}
                    >
                      S
                    </button>
                    <button
                      onClick={() => pushAuxState({ ...aux, muted: !aux.muted })}
                      className={`py-0.5 rounded border transition ${
                        aux.muted ? 'bg-red-900/90 text-red-200 border-red-500' : 'bg-[#141724] text-gray-400 border-white/10 hover:text-white'
                      }`}
                    >
                      M
                    </button>
                  </div>
                  <div className="flex justify-between text-cyan-300">
                    <span>Return</span>
                    <span>{linearToDbString(aux.muted ? 0 : aux.volume)}</span>
                  </div>
                  <div className="flex items-stretch justify-center gap-2 py-1.5 bg-[#070910] rounded border border-white/10">
                    <div className="flex flex-col items-center justify-center">
                      <input
                        type="range"
                        min="0"
                        max="1.2"
                        step="0.01"
                        value={aux.volume}
                        style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                        onChange={(e) => pushAuxState({ ...aux, volume: parseFloat(e.target.value) })}
                        className="nm-vertical-fader h-28 w-6 cursor-pointer"
                        title={`${aux.name} Return Fader (${linearToDbString(aux.volume)})`}
                      />
                    </div>
                    <div className="flex flex-col justify-between text-[8px] font-mono text-slate-500 py-0.5 select-none">
                      <span>+6</span>
                      <span className="text-slate-300">0</span>
                      <span>-12</span>
                      <span>-36</span>
                      <span>-∞</span>
                    </div>
                    <div className="flex items-center">
                      <CanvasAudioMeter width={22} height={112} channel="master" />
                    </div>
                  </div>
                </div>
              </div>
              );
            })}

            {/* Master Track & Output Monitoring Panel (Always Docked Right) */}
            <div className="w-52 flex flex-col bg-gradient-to-b from-[#171324] to-[#0a0b12] rounded-lg border-2 border-amber-500/50 overflow-hidden shadow-2xl font-mono">
              <div className="px-3 py-2 bg-amber-500/20 border-b border-amber-500/40 flex items-center justify-between">
                <span className="text-xs font-black text-amber-300 uppercase">👑 MASTER</span>
                <span className="text-[10px] text-amber-200 font-bold">{linearToDbString(effectiveMasterGain)}</span>
              </div>

              <div className="p-2.5 flex-1 flex flex-col justify-between space-y-2.5">
                {/* MIXER-PRO-002: Master LUFS / True-Peak / Stereo Correlation Meter */}
                <MasterLoudnessMeter
                  masterGain={effectiveMasterGain}
                  meterMode={masterMeterMode}
                  onToggleMeterMode={() => setMasterMeterMode((m) => (m === 'post' ? 'pre' : 'post'))}
                />

                {/* Master Volume Fader */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-gray-300">
                    <span className="flex items-center space-x-1"><Volume2 className="w-3 h-3 text-amber-400" /><span>Master Out</span></span>
                    <span className="text-amber-300 font-bold">{Math.round(subgroups.master.volume * 100)}%</span>
                  </div>
                  <div className="flex items-center justify-center gap-3 py-1.5 bg-[#070910] rounded border border-amber-500/20">
                    <input
                      type="range"
                      min="0"
                      max="1.2"
                      step="0.01"
                      value={subgroups.master.volume}
                      style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        const effMaster = val * (monitorDim ? 0.1 : 1.0);
                        midiEngine.setMasterVolume(effMaster);
                        const jb = JuceBridge.getInstance();
                        if (jb.isNative()) void jb.setMasterVolume(effMaster);
                        setSubgroups(prev => ({ ...prev, master: { ...prev.master, volume: val } }));
                      }}
                      className="nm-vertical-fader h-32 w-6 cursor-pointer"
                      title="Master Out Fader"
                    />
                    <div className="flex flex-col justify-between h-32 text-[8px] font-mono text-slate-500 py-0.5 select-none">
                      <span>+6</span>
                      <span className="text-amber-300">0</span>
                      <span>-6</span>
                      <span>-18</span>
                      <span>-36</span>
                      <span>-∞</span>
                    </div>
                    <CanvasAudioMeter width={32} height={128} channel="master" />
                  </div>
                </div>

                {/* Global Crossfader (Bitwig Mix View Master Crossfader) */}
                {viewToggles.crossfader && (
                  <div className="bg-[#0c0e18] p-2 rounded border border-white/10 space-y-1">
                    <div className="flex justify-between text-[9px] font-bold">
                      <span className="text-cyan-400">A</span>
                      <span className="text-gray-300">CROSSFADER</span>
                      <span className="text-amber-400">B</span>
                    </div>
                    <input
                      type="range"
                      min="-1"
                      max="1"
                      step="0.02"
                      value={globalCrossfader}
                      onChange={(e) => {
                        const nextXf = parseFloat(e.target.value);
                        setGlobalCrossfader(nextXf);
                        tracks.forEach((t, idx) => {
                          const xf = computeCrossfaderGain(trackCrossfader[t.id] || 'both', nextXf);
                          const nativeIdx = channelToNativeTrackIndex(t.channel, idx);
                          void bridge.setTrackVolume(nativeIdx, (t.volume ?? 0.85) * xf);
                        });
                      }}
                      onDoubleClick={() => {
                        setGlobalCrossfader(0);
                        tracks.forEach((t, idx) => {
                          const nativeIdx = channelToNativeTrackIndex(t.channel, idx);
                          void bridge.setTrackVolume(nativeIdx, t.volume ?? 0.85);
                        });
                      }}
                      className="w-full h-1.5 bg-gray-700 accent-cyan-400 rounded cursor-pointer"
                      title="Global Crossfader (Double-click to center)"
                    />
                  </div>
                )}

                {/* Output Monitoring Panel */}
                <div className="bg-[#0c0e18] p-2 rounded border border-white/10 space-y-2 text-[10px]">
                  <div className="flex items-center space-x-1 text-gray-400 font-bold uppercase text-[9px]">
                    <Headphones className="w-3 h-3 text-cyan-400" />
                    <span>Output Monitoring</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 font-bold">
                    <button
                      onClick={() => {
                        const nextDim = !monitorDim;
                        setMonitorDim(nextDim);
                        const effMaster = subgroups.master.volume * (nextDim ? 0.1 : 1.0);
                        midiEngine.setMasterVolume(effMaster);
                        const jb = JuceBridge.getInstance();
                        if (jb.isNative()) void jb.setMasterVolume(effMaster);
                      }}
                      className={`py-1 rounded border transition ${
                        monitorDim ? 'bg-amber-500 text-black border-amber-300' : 'bg-[#141724] text-gray-300 border-white/10'
                      }`}
                      title="Dim Master Output by -20 dB for quiet monitoring"
                    >
                      DIM -20dB
                    </button>
                    <button
                      onClick={() => {
                        const nextMono = !monitorMono;
                        setMonitorMono(nextMono);
                        void bridge.setMasterMonitorMono(nextMono);
                      }}
                      className={`py-1 rounded border transition ${
                        monitorMono ? 'bg-cyan-500 text-black border-cyan-300' : 'bg-[#141724] text-gray-300 border-white/10'
                      }`}
                      title="Sum Master Output to Mono to check phase compatibility"
                    >
                      MONO
                    </button>
                  </div>
                  <div className="flex items-center space-x-1.5 text-[9px]">
                    <span className="text-gray-400">CUE</span>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.01"
                      value={cueLevel}
                      onChange={(e) => setCueLevel(parseFloat(e.target.value))}
                      className="flex-1 h-1 bg-gray-700 accent-purple-400 rounded cursor-pointer"
                      title={`Headphone Cue / Preview Level (${Math.round(cueLevel * 100)}%)`}
                    />
                    <span className="text-purple-300 w-7 text-right">{Math.round(cueLevel * 100)}%</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Cross-Point Audio Routing Matrix */}
        {activeTab === 'matrix' && (
          <div className="bg-gray-800/80 p-4 rounded-xl border border-gray-700">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-cyan-300 uppercase tracking-wider flex items-center space-x-2">
                <Radio className="w-4 h-4 text-cyan-400" />
                <span>Cross-Point Audio Routing Matrix</span>
              </h3>
              <span className="text-xs text-gray-400">Click node to route channel output bus</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-gray-700 text-gray-400">
                    <th className="p-2 font-mono">Source Channel</th>
                    <th className="p-2 text-center text-red-400">🥁 Drum Bus</th>
                    <th className="p-2 text-center text-indigo-400">🔊 Bass Bus</th>
                    <th className="p-2 text-center text-emerald-400">🎹 Synth Bus</th>
                    <th className="p-2 text-center text-amber-400">👑 Master Direct</th>
                    <th className="p-2 text-center">Phase Invert</th>
                  </tr>
                </thead>
                <tbody>
                  {tracks.map((track) => {
                    const routing = routings[track.id] || {
                      trackId: track.id,
                      outputBus: 'master',
                      sends: { aux1: 0, aux2: 0, aux3: 0, aux4: 0 },
                      sendsEnabled: { aux1: false, aux2: false, aux3: false, aux4: false },
                      preFader: false,
                      phaseInvert: false
                    };
                    return (
                      <tr key={track.id} className="border-b border-gray-750 hover:bg-gray-750/50">
                        <td className="p-2 font-medium flex items-center space-x-2">
                          <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: track.color }} />
                          <span className="text-gray-200">{track.name}</span>
                          <span className="text-[10px] text-gray-500 font-mono">Ch{track.channel}</span>
                        </td>
                        {(['drum_bus', 'bass_bus', 'synth_bus', 'master'] as const).map((busKey) => (
                          <td key={busKey} className="p-2 text-center">
                            <button
                              onClick={() => updateRouting(track.id, { outputBus: busKey })}
                              className={`w-6 h-6 rounded-full border transition-all ${
                                routing.outputBus === busKey
                                  ? 'bg-cyan-500 border-cyan-200 shadow-md scale-110'
                                  : 'bg-gray-900 border-gray-700 hover:border-gray-500'
                              }`}
                            />
                          </td>
                        ))}
                        <td className="p-2 text-center font-mono">
                          <button
                            onClick={() => updateRouting(track.id, { phaseInvert: !routing.phaseInvert })}
                            className={`px-2 py-0.5 rounded text-xs ${
                              routing.phaseInvert ? 'bg-cyan-600 text-white font-bold' : 'bg-gray-900 text-gray-500'
                            }`}
                          >
                            {routing.phaseInvert ? '180° INV' : '0° NORM'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 3: Subgroup Busses & Master Console */}
        {activeTab === 'busses' && (
          <div className="grid grid-cols-4 gap-4">
            {Object.entries(subgroups).map(([key, bus]) => {
              const effBusVal = key === 'master' ? bus.volume * (monitorDim ? 0.1 : 1.0) : bus.volume;
              return (
                <div
                  key={key}
                  className="bg-gray-800/90 p-4 rounded-xl border border-gray-700 shadow-lg flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between pb-2 border-b border-gray-700 mb-3">
                      <span className="font-bold text-sm text-cyan-300 tracking-wide">{bus.name}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-gray-900 text-gray-400">
                        {key === 'master' ? 'MASTER' : 'SUBGROUP'}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs text-gray-300 mb-2 font-mono">
                      <span>{linearToDbString(effBusVal)}</span>
                      <span className="text-cyan-400 font-bold">{Math.round(bus.volume * 100)}%</span>
                    </div>
                  </div>
                  <div className="flex items-stretch justify-center gap-3 py-3 bg-[#070910] rounded-lg border border-gray-800">
                    <div className="flex flex-col items-center justify-center">
                      <input
                        type="range"
                        min="0"
                        max="1.2"
                        step="0.01"
                        value={bus.volume}
                        style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          const jb = JuceBridge.getInstance();
                          if (key === 'master') {
                            const effMaster = val * (monitorDim ? 0.1 : 1.0);
                            midiEngine.setMasterVolume(effMaster);
                            if (jb.isNative()) void jb.setMasterVolume(effMaster);
                          } else {
                            midiEngine.setSubgroupVolume(key, val);
                            if (jb.isNative()) {
                              tracks.forEach((t, idx) => {
                                const trkRouting = routings[t.id]?.outputBus;
                                if (trkRouting === key) {
                                  const xf = computeCrossfaderGain(trackCrossfader[t.id] || 'both', globalCrossfader);
                                  const nativeIdx = channelToNativeTrackIndex(t.channel, idx);
                                  void jb.setTrackVolume(nativeIdx, (t.volume ?? 0.85) * xf * val);
                                }
                              });
                            }
                          }
                          setSubgroups(prev => ({ ...prev, [key]: { ...prev[key as keyof typeof subgroups], volume: val } }));
                        }}
                        className="nm-vertical-fader h-32 w-6 cursor-pointer"
                        title={`${bus.name} Volume Fader (${linearToDbString(effBusVal)})`}
                      />
                    </div>
                    <div className="flex flex-col justify-between h-32 text-[8px] font-mono text-slate-500 py-0.5 select-none">
                      <span>+6</span>
                      <span className="text-slate-300">0</span>
                      <span>-6</span>
                      <span>-18</span>
                      <span>-36</span>
                      <span>-∞</span>
                    </div>
                    <div className="flex items-center">
                      <CanvasAudioMeter
                        width={28}
                        height={128}
                        channel={(key === 'drum_bus' ? 'kick' : key === 'bass_bus' ? 'sub' : key === 'synth_bus' ? 'reese' : 'master') as MeterChannel}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bitwig Bottom-Left Mixer View Toggles Bar */}
      <div className="px-4 py-2 bg-[#0a0b12] border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono flex-shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-gray-500 uppercase font-bold mr-1">View Toggles:</span>
          {([
            { key: 'clipLauncher', label: 'Clip Launcher' },
            { key: 'bigMeters', label: 'Big Meters' },
            { key: 'trackRemotes', label: 'Remotes' },
            { key: 'devices', label: 'Devices / VST3' },
            { key: 'sends', label: 'Sends' },
            { key: 'trackIO', label: 'Track I/O' },
            { key: 'crossfader', label: 'Crossfader' },
            { key: 'comments', label: 'Comments' },
            { key: 'showFxTracks', label: 'FX Tracks' },
            { key: 'fillHeaderBackgrounds', label: 'Header Fill' }
          ] as Array<{ key: keyof MixViewToggles; label: string }>).map((item) => (
            <button
              key={item.key}
              onClick={() => toggleViewSection(item.key)}
              className={`px-2 py-0.5 rounded border transition ${
                viewToggles[item.key]
                  ? 'bg-cyan-950/80 border-cyan-500/60 text-cyan-200 font-bold'
                  : 'bg-[#121420] border-white/10 text-gray-500 hover:text-gray-300'
              }`}
              title={`Show or hide ${item.label} section on mixer channel strips`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="text-gray-500">
          Right-click <span className="text-amber-300">S</span> for Exclusive Solo ({exclusiveSolo ? 'ON' : 'OFF'})
        </span>
      </div>

      {/* Native VST3 Plugin Browser Modal */}
      {vstBrowserTarget && (
        <Suspense fallback={null}>
          <VstPluginBrowserModal
            isOpen={true}
            trackIndex={vstBrowserTarget.trackIndex}
            trackName={tracks[vstBrowserTarget.trackIndex]?.name || `Track ${vstBrowserTarget.trackIndex + 1}`}
            tracks={tracks.map(t => ({ id: t.id, name: t.name, channel: t.channel }))}
            loadedPlugins={loadedPlugins}
            initialSlotIndex={vstBrowserTarget.slotIndex}
            onClose={() => setVstBrowserTarget(null)}
            onPluginLoaded={handlePluginLoaded}
          />
        </Suspense>
      )}

      {/* INNOV-002 & INNOV-003: Closed-Loop AI Mix Critic & Reference DNA Modal */}
      {showMixCriticModal && (
        <Suspense fallback={null}>
          <AiMixCriticModal
            isOpen={showMixCriticModal}
            onClose={() => setShowMixCriticModal(false)}
            tracks={tracks}
            onTrackUpdate={handleLinkedTrackUpdate}
          />
        </Suspense>
      )}

      {/* Auto Mix & Master Modal */}
      {showAutoMixModal && (
        <Suspense fallback={null}>
          <AutoMixMasterModal
            isOpen={showAutoMixModal}
            onClose={() => setShowAutoMixModal(false)}
            tracks={tracks}
            onTrackUpdate={onTrackUpdate}
          />
        </Suspense>
      )}

      {/* Track Generation Settings Modal */}
      {activeGenTrackIndex !== null && tracks[activeGenTrackIndex] && (
        <TrackGenerationModal
          track={tracks[activeGenTrackIndex]}
          trackIndex={activeGenTrackIndex}
          currentTime={0}
          isOpen={true}
          onClose={() => setActiveGenTrackIndex(null)}
          onGenerate={(config, generatedNotes) => {
            const targetTrack = tracks[config.trackIndex];
            if (!targetTrack) return;
            if (config.destination === 'append-track') {
              const existing = targetTrack.notes || [];
              const maxEnd = existing.length > 0 ? Math.max(...existing.map(n => n.start + n.duration)) : 0;
              const shifted = generatedNotes.map(n => ({ ...n, id: `mix_app_${n.id}`, start: n.start + maxEnd }));
              shifted.forEach(n => midiEngine.addNote(targetTrack.id, { ...n, track: config.trackIndex, channel: targetTrack.channel }));
              onTrackUpdate(config.trackIndex, { notes: [...existing, ...shifted] });
            } else {
              targetTrack.notes.forEach(n => midiEngine.removeNote(targetTrack.id, n.id));
              generatedNotes.forEach(n => midiEngine.addNote(targetTrack.id, { ...n, track: config.trackIndex, channel: targetTrack.channel }));
              onTrackUpdate(config.trackIndex, { notes: [...generatedNotes] });
            }
          }}
        />
      )}
    </div>
  );
};
