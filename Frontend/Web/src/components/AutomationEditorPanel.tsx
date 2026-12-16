import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Crosshair,
  Layers,
  MousePointer,
  PenTool,
  Plus,
  Repeat,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ArrangerClip } from '../types/ArrangerClipTypes';
import {
  AutomationEditorMode,
  AutomationLane,
  AutomationOperator,
  AutomationPoint,
  AutomationTimeSelection,
  AutomationTool,
  ClipAutomationLayer,
  HostedPluginParameterDescriptor,
} from '../types/AutomationTypes';
import {
  automationFocusBus,
  buildSignalFlowCatalog,
  clamp,
  evaluateAutomationPoints,
  evaluateCompositeAutomationAtBeat,
  formatBeatPosition,
  getNeutralOperatorValue,
  getParameterDescriptor,
  makeAutomationPointId,
  simplifyAutomationPoints,
  splitAutomationAtSelection,
  transformAutomationInRange,
} from '../core/AutomationEngine';
import { AutomationLaneCanvas } from './AutomationLaneCanvas';

export interface AutomationTrackLike {
  id: string;
  name: string;
  channel: number;
  color: string;
  volume: number;
  pan: number;
  muted: boolean;
  notes: Array<{ start: number; duration: number; note?: number; pitch?: number }>;
  automation?: AutomationLane[];
}

interface AutomationEditorPanelProps {
  tracks: AutomationTrackLike[];
  activeTrackIndex: number;
  clips: ArrangerClip[];
  selectedClipId?: string | null;
  onSelectClip?: (clipId: string | null) => void;
  onSelectTrack?: (trackIndex: number) => void;
  onTrackUpdate: (trackIndex: number, updates: any) => void;
  onClipsChange: (nextClips: ArrangerClip[]) => void;
  currentBeat?: number;
  automationFollow: boolean;
  onToggleAutomationFollow?: () => void;
  hostedPluginParamsByTrack?: Record<string, HostedPluginParameterDescriptor[]>;
  onOpenAddMidiModal?: (trackIndex: number) => void;
  onSaveMidiModalParamRef?: (cb: (param: string, label: string) => void) => void;
  compact?: boolean;
}

const EMPTY_PLUGIN_PARAMS: Record<string, HostedPluginParameterDescriptor[]> = {};

export const AutomationEditorPanel: React.FC<AutomationEditorPanelProps> = ({
  tracks,
  activeTrackIndex,
  clips,
  selectedClipId,
  onSelectClip,
  onSelectTrack,
  onTrackUpdate,
  onClipsChange,
  currentBeat = 0,
  automationFollow,
  onToggleAutomationFollow,
  hostedPluginParamsByTrack = EMPTY_PLUGIN_PARAMS,
  onOpenAddMidiModal,
  compact = false,
}) => {
  const safeTrackIndex = clamp(activeTrackIndex, 0, Math.max(0, tracks.length - 1));
  const activeTrack = tracks[safeTrackIndex];

  const [mode, setMode] = useState<AutomationEditorMode>('track');
  const [tool, setTool] = useState<AutomationTool>('pointer');
  const [snapInterval, setSnapInterval] = useState<number>(0.25);
  const [pixelsPerBeat, setPixelsPerBeat] = useState<number>(28);
  const [timeSelection, setTimeSelection] = useState<AutomationTimeSelection | null>(null);
  const [, setBusRevision] = useState(0);

  const [selectedParam, setSelectedParam] = useState<string>('reese_cutoff');
  const [activeOperator, setActiveOperator] = useState<AutomationOperator>('absolute');
  const [activeLayerId, setActiveLayerId] = useState<string | null>(null);

  useEffect(() => {
    return automationFocusBus.subscribe(() => {
      setBusRevision((v) => v + 1);
      const last = automationFocusBus.getLastTouched();
      if (last && activeTrack && last.trackId === activeTrack.id) {
        setSelectedParam(last.parameter);
      }
    });
  }, [activeTrack]);

  const trackClips = useMemo(
    () =>
      activeTrack
        ? clips.filter((c) => c.trackId === activeTrack.id || c.channel === activeTrack.channel)
        : [],
    [activeTrack, clips]
  );

  const selectedClip = useMemo(() => {
    if (!selectedClipId) return trackClips[0] || null;
    return trackClips.find((c) => c.id === selectedClipId) || trackClips[0] || null;
  }, [selectedClipId, trackClips]);

  const catalog = useMemo(() => {
    if (!activeTrack) return [];
    return buildSignalFlowCatalog({
      existingLanes: activeTrack.automation || [],
      hostedPluginParams: hostedPluginParamsByTrack[activeTrack.id] || [],
      midiChannel: activeTrack.channel,
    });
  }, [activeTrack, hostedPluginParamsByTrack]);

  const groupedCatalog = useMemo(() => {
    const groups = new Map<string, typeof catalog>();
    catalog.forEach((entry) => {
      const list = groups.get(entry.groupName) || [];
      list.push(entry);
      groups.set(entry.groupName, list);
    });
    return Array.from(groups.entries());
  }, [catalog]);

  const paramDesc = useMemo(
    () => getParameterDescriptor(selectedParam, catalog),
    [catalog, selectedParam]
  );

  const currentTrackLane = useMemo(
    () => activeTrack?.automation?.find((l) => l.parameter === selectedParam),
    [activeTrack, selectedParam]
  );

  const clipLayers = useMemo(() => {
    if (!selectedClip) return [];
    return (selectedClip.automationLayers || []) as ClipAutomationLayer[];
  }, [selectedClip]);

  const activeClipLayer = useMemo(() => {
    if (activeLayerId) {
      const byId = clipLayers.find((l) => l.id === activeLayerId);
      if (byId) return byId;
    }
    return clipLayers.find(
      (l) => l.parameter === selectedParam && l.operator === activeOperator
    ) || null;
  }, [activeLayerId, activeOperator, clipLayers, selectedParam]);

  const isOverridden = activeTrack
    ? automationFocusBus.isOverridden(activeTrack.id, selectedParam)
    : false;

  const updateTrackLanePoints = (nextPoints: AutomationPoint[]) => {
    if (!activeTrack) return;
    const existing = activeTrack.automation || [];
    const idx = existing.findIndex((l) => l.parameter === selectedParam);
    const updatedLane: AutomationLane = {
      ...(idx >= 0 ? existing[idx] : { parameter: selectedParam, enabled: true, visible: true }),
      parameter: selectedParam,
      label: paramDesc.label,
      defaultValue: paramDesc.defaultValue,
      minDisplay: paramDesc.minDisplay,
      maxDisplay: paramDesc.maxDisplay,
      unit: paramDesc.unit,
      enabled: true,
      points: nextPoints,
    };

    const nextLanes =
      idx >= 0
        ? existing.map((l, i) => (i === idx ? updatedLane : l))
        : [...existing, updatedLane];
    onTrackUpdate(safeTrackIndex, { automation: nextLanes });
  };

  const upsertClipLayer = (updater: (layer: ClipAutomationLayer) => ClipAutomationLayer) => {
    if (!selectedClip) return;
    const layers = ([...(selectedClip.automationLayers || [])] as ClipAutomationLayer[]);
    const existingIdx = activeClipLayer
      ? layers.findIndex((l) => l.id === activeClipLayer.id)
      : layers.findIndex((l) => l.parameter === selectedParam && l.operator === activeOperator);

    let nextLayers: ClipAutomationLayer[];
    if (existingIdx >= 0) {
      nextLayers = layers.map((l, i) => (i === existingIdx ? updater(l) : l));
    } else {
      const created: ClipAutomationLayer = updater({
        id: `clayer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        parameter: selectedParam,
        label: paramDesc.label,
        operator: activeOperator,
        points: [],
        freeRunning: false,
        startOffset: 0,
        customLoop: false,
        loopStart: 0,
        loopLength: selectedClip.duration || 4,
        enabled: true,
      });
      nextLayers = [...layers, created];
      setActiveLayerId(created.id);
    }

    onClipsChange(
      clips.map((c) => (c.id === selectedClip.id ? { ...c, automationLayers: nextLayers } : c))
    );
  };

  const handleAddSimultaneousLayer = (op: AutomationOperator) => {
    if (!selectedClip) return;
    const neutral = getNeutralOperatorValue(op, paramDesc.defaultValue);
    const len = selectedClip.duration || 4;
    const newLayer: ClipAutomationLayer = {
      id: `clayer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      parameter: selectedParam,
      label: paramDesc.label,
      operator: op,
      points: [
        { id: makeAutomationPointId(), time: 0, value: neutral, curve: 0 },
        { id: makeAutomationPointId(), time: len, value: neutral, curve: 0 },
      ],
      freeRunning: false,
      startOffset: 0,
      customLoop: false,
      loopStart: 0,
      loopLength: len,
      enabled: true,
    };
    const nextLayers = [...((selectedClip.automationLayers || []) as ClipAutomationLayer[]), newLayer];
    onClipsChange(
      clips.map((c) => (c.id === selectedClip.id ? { ...c, automationLayers: nextLayers } : c))
    );
    setActiveOperator(op);
    setActiveLayerId(newLayer.id);
    setMode('clip');
  };

  const handleDeleteClipLayer = (layerId: string) => {
    if (!selectedClip) return;
    const nextLayers = ((selectedClip.automationLayers || []) as ClipAutomationLayer[]).filter(
      (l) => l.id !== layerId
    );
    onClipsChange(
      clips.map((c) => (c.id === selectedClip.id ? { ...c, automationLayers: nextLayers } : c))
    );
    if (activeLayerId === layerId) setActiveLayerId(null);
  };

  // Clip mode ghost curves: Track baseline & composite result sampled across clip window
  const { baselineSamples, compositeSamples } = useMemo(() => {
    if (mode !== 'clip' || !selectedClip) {
      return { baselineSamples: undefined, compositeSamples: undefined };
    }
    const dur = Math.max(1, selectedClip.duration || 4);
    const steps = 48;
    const basePts: AutomationPoint[] = [];
    const compPts: AutomationPoint[] = [];

    const adaptedClips = trackClips.map((c) => ({
      id: c.id,
      trackId: c.trackId,
      startBeat: c.start,
      endBeat: c.start + c.duration,
      contentOffset: 0,
      automationLayers: c.automationLayers as ClipAutomationLayer[] | undefined,
    }));

    for (let i = 0; i <= steps; i++) {
      const localBeat = (i / steps) * dur;
      const absBeat = selectedClip.start + localBeat;
      const trackVal = evaluateAutomationPoints(
        currentTrackLane?.points,
        absBeat,
        paramDesc.defaultValue
      );
      basePts.push({ time: localBeat, value: trackVal, curve: 0 });

      const comp = evaluateCompositeAutomationAtBeat({
        trackLane: currentTrackLane,
        activeClips: adaptedClips,
        parameter: selectedParam,
        beat: absBeat,
        manualBaseValue: paramDesc.defaultValue,
      });
      compPts.push({ time: localBeat, value: comp.effective, curve: 0 });
    }
    return { baselineSamples: basePts, compositeSamples: compPts };
  }, [currentTrackLane, mode, paramDesc.defaultValue, selectedClip, selectedParam, trackClips]);

  // Interactive Clip Alias Drag inside Track Mode Beat Ruler
  const startClipAliasDrag = (
    e: React.MouseEvent,
    clip: ArrangerClip,
    action: 'move' | 'resize-right'
  ) => {
    e.stopPropagation();
    onSelectClip?.(clip.id);
    const startX = e.clientX;
    const origStart = clip.start;
    const origDur = clip.duration;
    let latestClips = clips;
    let lastDelta = 0;

    const onMove = (mv: MouseEvent) => {
      const rawDeltaBeats = (mv.clientX - startX) / pixelsPerBeat;
      const snappedDelta = mv.shiftKey
        ? rawDeltaBeats
        : Math.round(rawDeltaBeats / snapInterval) * snapInterval;

      if (action === 'move') {
        const nextStart = Math.max(0, origStart + snappedDelta);
        lastDelta = nextStart - origStart;
        latestClips = clips.map((c) => (c.id === clip.id ? { ...c, start: nextStart } : c));
      } else {
        const nextDur = Math.max(0.25, origDur + snappedDelta);
        latestClips = clips.map((c) => (c.id === clip.id ? { ...c, duration: nextDur } : c));
      }
      onClipsChange(latestClips);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (action === 'move' && automationFollow && Math.abs(lastDelta) > 0.001 && activeTrack) {
        const nextLanes = (activeTrack.automation || []).map((lane) => ({
          ...lane,
          points: transformAutomationInRange(
            lane.points,
            origStart,
            origStart + origDur,
            origStart + lastDelta,
            { copy: false }
          ),
        }));
        onTrackUpdate(safeTrackIndex, { automation: nextLanes });
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (!activeTrack) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#0c0e17] text-xs text-gray-500">
        No active track selected for NeuroMod Automation Editor.
      </div>
    );
  }

  const totalBeats = mode === 'clip' && selectedClip
    ? Math.max(4, selectedClip.duration || 4, activeClipLayer?.customLoop ? (activeClipLayer.loopStart ?? 0) + (activeClipLayer.loopLength ?? 4) : 4)
    : Math.max(64, ...trackClips.map((c) => c.start + c.duration + 8));

  const activePoints = mode === 'clip'
    ? (activeClipLayer?.points || [])
    : (currentTrackLane?.points || []);

  const currentPlayhead = mode === 'clip' && selectedClip
    ? (currentBeat >= selectedClip.start && currentBeat <= selectedClip.start + selectedClip.duration
        ? currentBeat - selectedClip.start
        : undefined)
    : currentBeat;

  return (
    <div className="w-full h-full flex flex-col bg-[#0b0d16] text-gray-200 border-t border-white/10 overflow-hidden">
      {/* Top Control Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#121522] border-b border-white/10">
        <div className="flex items-center space-x-2">
          <Activity className="w-4 h-4 text-cyan-400" />
          <span className="text-[11px] font-bold tracking-wider uppercase text-cyan-300">
            NeuroMod Automation
          </span>

          {/* Track Switcher */}
          <select
            value={safeTrackIndex}
            onChange={(e) => onSelectTrack?.(parseInt(e.target.value, 10))}
            className="bg-[#090b12] border border-white/15 rounded px-2 py-0.5 text-[11px] text-white focus:outline-none focus:border-cyan-400"
          >
            {tracks.map((t, i) => (
              <option key={t.id} value={i}>
                {i + 1}. {t.name}
              </option>
            ))}
          </select>

          {/* Parameter Chooser in Signal-Flow Order */}
          <select
            value={selectedParam}
            onChange={(e) => {
              const val = e.target.value;
              if (val === '__add_midi__') {
                onOpenAddMidiModal?.(safeTrackIndex);
                return;
              }
              setSelectedParam(val);
              setActiveLayerId(null);
              automationFocusBus.setTrackActiveParameter(activeTrack.id, val);
            }}
            className="max-w-[230px] bg-[#090b12] border border-cyan-500/30 rounded px-2 py-0.5 text-[11px] font-medium text-cyan-200 focus:outline-none focus:border-cyan-400"
          >
            {groupedCatalog.map(([group, items]) => (
              <optgroup key={group} label={group}>
                {items.map((item) => (
                  <option key={item.parameter} value={item.parameter}>
                    {item.label}
                  </option>
                ))}
              </optgroup>
            ))}
            {onOpenAddMidiModal && (
              <optgroup label="MIDI Actions">
                <option value="__add_midi__">+ Add MIDI lane...</option>
              </optgroup>
            )}
          </select>

          {/* Mode Toggle: Track vs Clip */}
          <div className="flex rounded border border-white/15 bg-[#090b12] overflow-hidden">
            <button
              type="button"
              onClick={() => setMode('track')}
              className={`px-2 py-0.5 text-[10px] font-bold uppercase transition ${
                mode === 'track'
                  ? 'bg-cyan-600/35 text-cyan-200'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Track Mode
            </button>
            <button
              type="button"
              disabled={trackClips.length === 0}
              onClick={() => setMode('clip')}
              className={`px-2 py-0.5 text-[10px] font-bold uppercase transition ${
                mode === 'clip'
                  ? 'bg-purple-600/40 text-purple-200'
                  : 'text-gray-400 hover:text-white disabled:opacity-40'
              }`}
            >
              Clip Mode
            </button>
          </div>
        </div>

        {/* Precision Tools & Actions */}
        <div className="flex items-center space-x-1.5">
          {[
            { id: 'pointer' as const, icon: MousePointer, label: 'Pointer (DblClick add/del, Alt curve)' },
            { id: 'time-select' as const, icon: Crosshair, label: 'Time Selection (Ctrl+T, Alt+Drag edge scale)' },
            { id: 'pen' as const, icon: PenTool, label: 'Pen Freehand + Auto Curve Simplify' },
            { id: 'knife' as const, icon: Scissors, label: 'Knife (Click to drop point on curve)' },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                title={t.label}
                onClick={() => setTool(t.id)}
                className={`p-1 rounded border text-[10px] transition ${
                  tool === t.id
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                    : 'bg-[#090b12] border-white/10 text-gray-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}

          <select
            value={snapInterval}
            onChange={(e) => setSnapInterval(parseFloat(e.target.value))}
            title="Grid Snap Resolution"
            className="bg-[#090b12] border border-white/10 rounded px-1.5 py-0.5 text-[10px] text-gray-300"
          >
            <option value={0.0625}>1/64</option>
            <option value={0.125}>1/32</option>
            <option value={0.25}>1/16</option>
            <option value={0.5}>1/8</option>
            <option value={1}>1 Beat</option>
          </select>

          {timeSelection && (
            <button
              type="button"
              title="Bracket / Split Time Selection (Ctrl+E)"
              onClick={() => {
                const split = splitAutomationAtSelection(
                  activePoints,
                  timeSelection.startBeat,
                  timeSelection.endBeat,
                  mode === 'clip' ? activeOperator : 'absolute',
                  paramDesc.defaultValue
                );
                if (mode === 'clip') {
                  upsertClipLayer((l) => ({ ...l, points: split }));
                } else {
                  updateTrackLanePoints(split);
                }
              }}
              className="px-2 py-0.5 rounded bg-purple-600/30 border border-purple-400/50 text-[10px] font-semibold text-purple-200 hover:bg-purple-600/45 transition"
            >
              Bracket (Ctrl+E)
            </button>
          )}

          <button
            type="button"
            title="Simplify Dense Curve Points (RDP Optimizer)"
            onClick={() => {
              const simplified = simplifyAutomationPoints(activePoints, 0.015);
              if (mode === 'clip') {
                upsertClipLayer((l) => ({ ...l, points: simplified }));
              } else {
                updateTrackLanePoints(simplified);
              }
            }}
            className="p-1 rounded bg-[#090b12] border border-white/10 text-gray-400 hover:text-cyan-300 transition"
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>

          {onToggleAutomationFollow && (
            <button
              type="button"
              onClick={onToggleAutomationFollow}
              className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold transition ${
                automationFollow
                  ? 'bg-purple-600/30 border-purple-400/60 text-purple-200'
                  : 'bg-[#090b12] border-white/10 text-gray-500'
              }`}
            >
              Follow
            </button>
          )}

          {isOverridden && (
            <button
              type="button"
              onClick={() => automationFocusBus.restoreAutomationControl(activeTrack.id, selectedParam)}
              className="flex items-center space-x-1 px-2 py-0.5 rounded bg-emerald-600/30 border border-emerald-400 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/40 transition"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restore</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setPixelsPerBeat((z) => clamp(z * 0.8, 10, 120))}
            className="p-1 rounded bg-[#090b12] border border-white/10 text-gray-400 hover:text-white"
          >
            <ZoomOut className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setPixelsPerBeat((z) => clamp(z * 1.25, 10, 120))}
            className="p-1 rounded bg-[#090b12] border border-white/10 text-gray-400 hover:text-white"
          >
            <ZoomIn className="w-3 h-3" />
          </button>

          <button
            type="button"
            title="Clear Active Curve"
            onClick={() => {
              if (mode === 'clip') {
                upsertClipLayer((l) => ({ ...l, points: [] }));
              } else {
                updateTrackLanePoints([]);
              }
            }}
            className="p-1 rounded bg-[#090b12] border border-white/10 text-gray-400 hover:text-rose-400 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Sub-Bar: Track Clip Aliases OR Clip Operator & Polymetric Controls */}
      {mode === 'track' ? (
        <div className="relative h-8 bg-[#0e101c] border-b border-white/10 overflow-x-auto flex-shrink-0">
          <div className="relative h-full" style={{ width: totalBeats * pixelsPerBeat }}>
            {trackClips.map((clip) => (
              <div
                key={clip.id}
                onMouseDown={(e) => startClipAliasDrag(e, clip, 'move')}
                onDoubleClick={() => {
                  onSelectClip?.(clip.id);
                  setMode('clip');
                }}
                title={`${clip.name} (Drag to move with Follow, DblClick to enter Clip Mode)`}
                className={`absolute top-1 bottom-1 rounded border px-1.5 flex items-center justify-between text-[10px] font-medium cursor-grab active:cursor-grabbing ${
                  selectedClip?.id === clip.id
                    ? 'border-cyan-400 bg-cyan-950/60 text-cyan-100'
                    : 'border-white/20 bg-white/5 text-gray-300 hover:border-white/40'
                }`}
                style={{
                  left: clip.start * pixelsPerBeat,
                  width: Math.max(24, clip.duration * pixelsPerBeat),
                }}
              >
                <span className="truncate">{clip.name}</span>
                {(clip.automationLayers?.length ?? 0) > 0 && (
                  <span className="ml-1 px-1 rounded bg-purple-500/40 text-[8px] font-bold">
                    {clip.automationLayers!.length}
                  </span>
                )}
                <div
                  onMouseDown={(e) => startClipAliasDrag(e, clip, 'resize-right')}
                  className="w-1.5 h-full cursor-ew-resize hover:bg-cyan-400/60 -mr-1"
                />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#101322] border-b border-white/10 text-[10px]">
          <div className="flex items-center space-x-2">
            <Layers className="w-3.5 h-3.5 text-purple-400" />
            <select
              value={selectedClip?.id || ''}
              onChange={(e) => onSelectClip?.(e.target.value || null)}
              className="bg-[#090b12] border border-white/15 rounded px-1.5 py-0.5 text-[10px] text-purple-200"
            >
              {trackClips.map((c) => (
                <option key={c.id} value={c.id}>
                  Clip: {c.name} ({c.duration}b)
                </option>
              ))}
            </select>

            {/* Operator Modes: Absolute (A), Additive (+), Multiplicative (×) */}
            <div className="flex items-center rounded border border-white/15 bg-[#090b12] overflow-hidden">
              {(
                [
                  { op: 'absolute' as const, badge: 'A', label: 'Absolute', color: 'bg-cyan-600/40 text-cyan-200' },
                  { op: 'additive' as const, badge: '+', label: 'Additive (±50%)', color: 'bg-amber-600/40 text-amber-200' },
                  { op: 'multiplicative' as const, badge: '×', label: 'Multiplicative (0–100%)', color: 'bg-pink-600/40 text-pink-200' },
                ] as const
              ).map((item) => (
                <button
                  key={item.op}
                  type="button"
                  onClick={() => {
                    setActiveOperator(item.op);
                    setActiveLayerId(null);
                  }}
                  title={item.label}
                  className={`px-2 py-0.5 font-bold transition ${
                    activeOperator === item.op ? item.color : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {item.badge} {item.label.split(' ')[0]}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => handleAddSimultaneousLayer(activeOperator)}
              className="px-1.5 py-0.5 rounded bg-purple-600/30 border border-purple-400/50 text-purple-200 hover:bg-purple-600/50 flex items-center space-x-1"
              title="Add simultaneous clip automation layer on this operator"
            >
              <Plus className="w-3 h-3" />
              <span>Layer</span>
            </button>
          </div>

          {/* Polymetric Timing: Free Running & Custom Loop */}
          <div className="flex items-center space-x-3">
            <label className="flex items-center space-x-1 text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={!!activeClipLayer?.freeRunning}
                onChange={(e) =>
                  upsertClipLayer((l) => ({ ...l, freeRunning: e.target.checked }))
                }
                className="accent-cyan-500"
              />
              <span>Free</span>
            </label>
            {activeClipLayer?.freeRunning && (
              <label className="flex items-center space-x-1 text-gray-400">
                <span>Start:</span>
                <input
                  type="number"
                  step={0.25}
                  value={activeClipLayer.startOffset ?? 0}
                  onChange={(e) =>
                    upsertClipLayer((l) => ({
                      ...l,
                      startOffset: parseFloat(e.target.value) || 0,
                    }))
                  }
                  className="w-14 bg-[#090b12] border border-white/15 rounded px-1 py-0.5 font-mono text-cyan-300"
                />
              </label>
            )}

            <label className="flex items-center space-x-1 text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={!!activeClipLayer?.customLoop}
                onChange={(e) =>
                  upsertClipLayer((l) => ({
                    ...l,
                    customLoop: e.target.checked,
                    loopLength: l.loopLength ?? Math.max(1, selectedClip?.duration || 4),
                  }))
                }
                className="accent-purple-500"
              />
              <Repeat className="w-3 h-3 text-purple-400" />
              <span>Custom Loop</span>
            </label>

            {activeClipLayer?.customLoop && (
              <div className="flex items-center space-x-1.5 text-gray-400">
                <span>Start:</span>
                <input
                  type="number"
                  min={0}
                  step={0.25}
                  value={activeClipLayer.loopStart ?? 0}
                  onChange={(e) =>
                    upsertClipLayer((l) => ({
                      ...l,
                      loopStart: Math.max(0, parseFloat(e.target.value) || 0),
                    }))
                  }
                  className="w-12 bg-[#090b12] border border-white/15 rounded px-1 py-0.5 font-mono text-purple-300"
                />
                <span>Len:</span>
                <input
                  type="number"
                  min={0.25}
                  step={0.25}
                  value={activeClipLayer.loopLength ?? 4}
                  onChange={(e) =>
                    upsertClipLayer((l) => ({
                      ...l,
                      loopLength: Math.max(0.25, parseFloat(e.target.value) || 1),
                    }))
                  }
                  className="w-12 bg-[#090b12] border border-white/15 rounded px-1 py-0.5 font-mono text-purple-300"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Simultaneous Clip Layers Chip Bar */}
      {mode === 'clip' && clipLayers.length > 0 && (
        <div className="flex items-center gap-1.5 px-3 py-1 bg-[#0d101b] border-b border-white/5 overflow-x-auto">
          <span className="text-[9px] uppercase tracking-wider text-gray-500 mr-1">
            Clip Layers:
          </span>
          {clipLayers.map((layer) => {
            const isSel = activeClipLayer?.id === layer.id;
            const sym = layer.operator === 'additive' ? '+' : layer.operator === 'multiplicative' ? '×' : 'A';
            return (
              <div
                key={layer.id}
                onClick={() => {
                  setSelectedParam(layer.parameter);
                  setActiveOperator(layer.operator);
                  setActiveLayerId(layer.id);
                }}
                className={`flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] border cursor-pointer transition ${
                  isSel
                    ? 'bg-purple-600/30 border-purple-400 text-white'
                    : 'bg-[#090b12] border-white/10 text-gray-400 hover:text-gray-200'
                }`}
              >
                <span className="font-mono font-bold text-cyan-300">[{sym}]</span>
                <span>{getParameterDescriptor(layer.parameter, catalog).shortLabel}</span>
                {layer.customLoop && <Repeat className="w-2.5 h-2.5 text-purple-400" />}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteClipLayer(layer.id);
                  }}
                  className="ml-1 text-gray-500 hover:text-rose-400"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Ruler & Curve Canvas */}
      <div className="flex-1 min-h-0 flex flex-col overflow-x-auto bg-[#080a11]">
        {/* Clip-Relative 1.1.1.00 or Track Beat Ruler */}
        <div
          className="h-5 flex-shrink-0 border-b border-white/10 bg-[#0d1019] relative select-none"
          style={{ width: totalBeats * pixelsPerBeat }}
        >
          {Array.from({ length: Math.ceil(totalBeats) }, (_, b) => (
            <div
              key={`r_${b}`}
              className="absolute top-0 bottom-0 border-l border-white/10 pl-1 text-[9px] font-mono text-gray-500 leading-5"
              style={{ left: b * pixelsPerBeat }}
            >
              {mode === 'clip'
                ? formatBeatPosition(b, 4, true).slice(0, 5)
                : b % 4 === 0
                ? `${Math.floor(b / 4) + 1}`
                : `.${(b % 4) + 1}`}
            </div>
          ))}
        </div>

        {/* Main Editable Lane */}
        <div className="flex-1 min-h-[120px]" style={{ width: totalBeats * pixelsPerBeat }}>
          <AutomationLaneCanvas
            points={activePoints}
            operator={mode === 'clip' ? activeOperator : 'absolute'}
            baselinePoints={baselineSamples}
            compositePreviewPoints={compositeSamples}
            ghostNotes={
              mode === 'clip' && selectedClip
                ? selectedClip.notes.map((n) => ({
                    start: n.start,
                    duration: n.duration,
                    pitch: (n as any).note ?? (n as any).pitch ?? 60,
                  }))
                : activeTrack.notes.map((n) => ({
                    start: n.start,
                    duration: n.duration,
                    pitch: n.note ?? n.pitch ?? 60,
                  }))
            }
            pixelsPerBeat={pixelsPerBeat}
            totalBeats={totalBeats}
            height={compact ? 145 : 220}
            snapInterval={snapInterval}
            tool={tool}
            onToolChange={setTool}
            timeSelection={timeSelection}
            onTimeSelectionChange={setTimeSelection}
            loopRegion={
              mode === 'clip' && activeClipLayer?.customLoop
                ? {
                    start: activeClipLayer.loopStart ?? 0,
                    length: activeClipLayer.loopLength ?? 4,
                  }
                : null
            }
            isOverridden={isOverridden}
            defaultValue={paramDesc.defaultValue}
            parameterDescriptor={paramDesc}
            oneBasedRuler={mode === 'clip'}
            playheadBeat={currentBeat > 0 ? currentPlayhead : undefined}
            clipWindow={
              mode === 'clip' && selectedClip
                ? { start: selectedClip.start, duration: selectedClip.duration }
                : undefined
            }
            onChange={(nextPts, commit = true) => {
              if (!commit) return;
              if (mode === 'clip') {
                upsertClipLayer((l) => ({ ...l, points: nextPts }));
              } else {
                updateTrackLanePoints(nextPts);
              }
            }}
          />
        </div>
      </div>
    </div>
  );
};
