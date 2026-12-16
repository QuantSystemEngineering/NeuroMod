import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ModularCable,
  ModularGraphSnapshot,
  ModularNode,
  ModularPort,
  PortKind,
  WindowablePanelId
} from '../../types/ModularGraphTypes';
import { modularGraphEngine, LayoutPreset } from '../../core/ModularGraphEngine';
import { useWindowManager } from '../windows/WindowManagerContext';
import { CanvasAudioMeter } from '../visualizers/CanvasAudioMeter';
import { telemetryService } from '../../services/TelemetryService';
import { JuceBridge } from '../../services/JuceBridge';
import {
  ZoomIn,
  ZoomOut,
  Maximize,
  Sparkles,
  Layers,
  ExternalLink,
  Volume2,
  VolumeX,
  Trash2,
  Play
} from 'lucide-react';

interface ModularPatchbayViewProps {
  isPlaying: boolean;
  bpm: number;
  onSelectMainTab?: (tab: any) => void;
  onLog?: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

const CABLE_COLORS: Record<PortKind, { stroke: string; glow: string; badgeBg: string; label: string }> = {
  midi: {
    stroke: '#06b6d4',
    glow: 'rgba(6, 182, 212, 0.55)',
    badgeBg: '#083344',
    label: 'MIDI / Gate'
  },
  mod: {
    stroke: '#c084fc',
    glow: 'rgba(192, 132, 252, 0.55)',
    badgeBg: '#3b0764',
    label: 'Modulation (CV)'
  },
  audio: {
    stroke: '#10b981',
    glow: 'rgba(16, 185, 129, 0.55)',
    badgeBg: '#064e3b',
    label: 'Audio Stem'
  },
  aux: {
    stroke: '#f59e0b',
    glow: 'rgba(245, 158, 11, 0.55)',
    badgeBg: '#451a03',
    label: 'AUX FX Send'
  },
  sync: {
    stroke: '#ec4899',
    glow: 'rgba(236, 72, 153, 0.55)',
    badgeBg: '#500724',
    label: 'DAW Bridge Sync'
  }
};

const WORLD_WIDTH = 1620;
const WORLD_HEIGHT = 930;

/**
 * Compute exact port jack coordinates in world space
 */
function getPortCoordinates(node: ModularNode, port: ModularPort): { x: number; y: number } {
  const inputs = node.ports.filter((p) => p.direction === 'input');
  const outputs = node.ports.filter((p) => p.direction === 'output');

  const headerOffset = 58;
  const rowSpacing = 22;

  if (port.direction === 'input') {
    const idx = Math.max(0, inputs.findIndex((p) => p.id === port.id));
    return {
      x: node.x,
      y: node.y + headerOffset + idx * rowSpacing
    };
  } else {
    const idx = Math.max(0, outputs.findIndex((p) => p.id === port.id));
    return {
      x: node.x + node.width,
      y: node.y + headerOffset + idx * rowSpacing
    };
  }
}

/**
 * Build a smooth cubic Bezier + slight catenary sag path between two jacks
 */
function buildCablePath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.abs(x2 - x1);
  const tension = Math.max(65, dx * 0.45);
  const sag = Math.min(35, dx * 0.06);
  const cx1 = x1 + tension;
  const cy1 = y1 + sag;
  const cx2 = x2 - tension;
  const cy2 = y2 + sag;
  return `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
}

export const ModularPatchbayView: React.FC<ModularPatchbayViewProps> = ({
  isPlaying,
  bpm,
  onSelectMainTab,
  onLog
}) => {
  const [graph, setGraph] = useState<ModularGraphSnapshot>(() => modularGraphEngine.getSnapshot());
  const [zoom, setZoom] = useState<number>(0.86);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 12, y: 8 });
  const [selectedCableId, setSelectedCableId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('voice-neuro-reese');
  const [filterKind, setFilterKind] = useState<PortKind | 'all'>('all');
  const [showMinimap, setShowMinimap] = useState<boolean>(true);

  // Active cable drag state for patching new cables between jacks
  const [draggingCable, setDraggingCable] = useState<{
    fromPort: ModularPort;
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const { openFloatingWindow, openPopoutWindow } = useWindowManager();

  // Subscribe to ModularGraphEngine updates and sync with native ModMatrix on mount
  useEffect(() => {
    const unsub = modularGraphEngine.subscribe((snap) => {
      setGraph(snap);
    });
    void modularGraphEngine.syncWithNativeModMatrix();
    return () => unsub();
  }, []);

  const nodeMap = useMemo(() => {
    const map = new Map<string, ModularNode>();
    graph.nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [graph.nodes]);

  const selectedCable = useMemo(
    () => graph.cables.find((c) => c.id === selectedCableId) || null,
    [graph.cables, selectedCableId]
  );

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === selectedNodeId) || null,
    [graph.nodes, selectedNodeId]
  );

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom
    };
  };

  // Panning the canvas background
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-node-card], [data-port-jack], [data-cable-badge]')) {
      return;
    }
    setSelectedCableId(null);

    const startX = e.clientX;
    const startY = e.clientY;
    const origPan = { ...pan };

    const onMove = (ev: MouseEvent) => {
      setPan({
        x: origPan.x + (ev.clientX - startX),
        y: origPan.y + (ev.clientY - startY)
      });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Dragging a node card
  const handleNodeDragStart = (node: ModularNode) => (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, input, [data-port-jack]')) return;
    e.stopPropagation();
    setSelectedNodeId(node.id);

    const startX = e.clientX;
    const startY = e.clientY;
    const origX = node.x;
    const origY = node.y;

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      modularGraphEngine.moveNode(
        node.id,
        Math.max(10, Math.min(WORLD_WIDTH - node.width - 10, origX + dx)),
        Math.max(10, Math.min(WORLD_HEIGHT - node.height - 10, origY + dy))
      );
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Dragging a new patch cable from any connector jack
  const handlePortMouseDown = (node: ModularNode, port: ModularPort) => (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const coords = getPortCoordinates(node, port);
    setDraggingCable({
      fromPort: port,
      startX: coords.x,
      startY: coords.y,
      currX: coords.x,
      currY: coords.y
    });

    const onMove = (ev: MouseEvent) => {
      const pt = screenToWorld(ev.clientX, ev.clientY);
      setDraggingCable((prev) => (prev ? { ...prev, currX: pt.x, currY: pt.y } : null));
    };

    const onUp = (ev: MouseEvent) => {
      const targetEl = (ev.target as HTMLElement)?.closest('[data-port-id]') as HTMLElement | null;
      const toPortId = targetEl?.getAttribute('data-port-id');
      if (toPortId && toPortId !== port.id) {
        const created = modularGraphEngine.connectPorts(port.id, toPortId, 0.65);
        if (created) {
          setSelectedCableId(created.id);
          onLog?.(`🔌 Patched cable: ${port.name} → ${created.label || toPortId}`, 'success');
        } else {
          onLog?.(`⚠️ Incompatible connector ports (${port.name})`, 'error');
        }
      }
      setDraggingCable(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleFitEagleEye = () => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) {
      setZoom(0.82);
      setPan({ x: 14, y: 10 });
      return;
    }
    const scaleX = (rect.width - 32) / WORLD_WIDTH;
    const scaleY = (rect.height - 32) / WORLD_HEIGHT;
    const nextZoom = Math.max(0.45, Math.min(1.15, Math.min(scaleX, scaleY)));
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({ x: 16, y: 12 });
  };

  const handleAuditionNode = (node: ModularNode) => {
    const ch = node.channel ?? 2;
    const note = ch === 1 ? 29 : ch === 2 ? 41 : ch === 10 || ch === 12 ? 36 : ch === 11 ? 38 : 65;
    void JuceBridge.getInstance().triggerNativeNote(ch, note, 0.9);
    setTimeout(() => {
      void JuceBridge.getInstance().triggerNativeNoteOff(ch, note);
    }, 320);
    onLog?.(`🔊 Auditioned ${node.title} (Ch ${ch}, MIDI ${note})`, 'info');
  };

  const handleOpenNodeWindow = (panelId?: WindowablePanelId, mode: 'floating' | 'popout' = 'floating') => {
    if (!panelId) return;
    if (mode === 'popout') {
      openPopoutWindow(panelId);
      onLog?.(`🪟 Popped out ${panelId.toUpperCase()} into an OS multi-monitor window`, 'info');
    } else {
      openFloatingWindow(panelId);
      onLog?.(`⧉ Detached ${panelId.toUpperCase()} as a floating window`, 'info');
    }
  };

  const visibleCables = useMemo(() => {
    if (filterKind === 'all') return graph.cables;
    return graph.cables.filter((c) => c.kind === filterKind);
  }, [graph.cables, filterKind]);

  return (
    <div
      data-testid="modular-patchbay-view"
      className="flex flex-col h-full w-full min-h-[600px] bg-[#06050b] rounded-xl border border-purple-900/40 overflow-hidden select-none relative"
    >
      {/* Top Patchbay Control & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0d0b16] border-b border-purple-900/50 z-20">
        <div className="flex items-center space-x-2">
          <span className="text-xs font-mono font-extrabold uppercase tracking-wider text-cyan-300 flex items-center space-x-1.5">
            <span>🕸️ Eagle-Eye Modular Signal & Cable Matrix</span>
          </span>
          <span className="px-2 py-0.5 text-[10px] font-mono bg-purple-950/80 text-purple-300 border border-purple-800/50 rounded">
            {graph.nodes.length} Modules • {graph.cables.length} Active Patch Cables
          </span>
        </div>

        {/* Cable Signal Filter Pills */}
        <div className="flex items-center space-x-1 bg-[#06050a] p-1 rounded-lg border border-purple-950">
          <button
            onClick={() => setFilterKind('all')}
            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-all ${
              filterKind === 'all'
                ? 'bg-purple-600 text-white'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            All Cables ({graph.cables.length})
          </button>
          {(Object.keys(CABLE_COLORS) as PortKind[]).map((kind) => {
            const meta = CABLE_COLORS[kind];
            const count = graph.cables.filter((c) => c.kind === kind).length;
            return (
              <button
                key={kind}
                onClick={() => setFilterKind(kind)}
                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold flex items-center space-x-1 transition-all ${
                  filterKind === kind ? 'bg-zinc-800 text-white ring-1 ring-cyan-400' : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full inline-block"
                  style={{ backgroundColor: meta.stroke }}
                />
                <span>{meta.label} ({count})</span>
              </button>
            );
          })}
        </div>

        {/* Zoom, Layout & Quick Multi-Window Presets */}
        <div className="flex items-center space-x-1.5">
          <button
            onClick={() => {
              modularGraphEngine.applyLayoutPreset('signal-flow');
              handleFitEagleEye();
            }}
            className="px-2 py-1 rounded bg-[#151221] hover:bg-purple-950 text-purple-200 border border-purple-800/40 text-[10px] font-mono font-bold flex items-center space-x-1"
            title="Organize modules into Left-to-Right Signal Flow Columns"
          >
            <Layers className="w-3 h-3 text-cyan-400" />
            <span>Signal Flow Layout</span>
          </button>

          <button
            onClick={handleFitEagleEye}
            className="px-2 py-1 rounded bg-[#151221] hover:bg-emerald-950 text-emerald-300 border border-emerald-800/40 text-[10px] font-mono font-bold flex items-center space-x-1"
            title="Fit entire modular pipeline into Eagle-Eye viewport"
          >
            <Maximize className="w-3 h-3" />
            <span>Fit Eagle-Eye</span>
          </button>

          <div className="flex items-center bg-[#12101b] rounded border border-purple-900/40">
            <button
              onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))}
              className="p-1 text-gray-300 hover:text-white"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 text-[10px] font-mono text-cyan-300">
              {Math.round(zoom * 100)}%
            </span>
            <button
              onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.1).toFixed(2))))}
              className="p-1 text-gray-300 hover:text-white"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Selected Cable Inspector Strip (when a cable is clicked) */}
      {selectedCable && (
        <div
          data-cable-badge="true"
          className="flex items-center justify-between px-4 py-1.5 bg-[#161229] border-b border-cyan-500/40 text-xs font-mono z-20"
        >
          <div className="flex items-center space-x-3">
            <span
              className="px-2 py-0.5 rounded font-bold text-[10px] uppercase"
              style={{
                backgroundColor: CABLE_COLORS[selectedCable.kind].badgeBg,
                color: CABLE_COLORS[selectedCable.kind].stroke
              }}
            >
              {CABLE_COLORS[selectedCable.kind].label} Cable
            </span>
            <span className="text-gray-200 font-bold">
              {selectedCable.fromPortId} ➔ {selectedCable.toPortId}
            </span>
            {selectedCable.label && (
              <span className="text-cyan-300">({selectedCable.label})</span>
            )}
          </div>

          <div className="flex items-center space-x-4">
            <div className="flex items-center space-x-2">
              <span className="text-[11px] text-gray-400">
                {selectedCable.bipolar ? 'Mod Depth (-100%..+100%)' : 'Signal Gain / Send'}
              </span>
              <input
                type="range"
                min={selectedCable.bipolar ? -1 : 0}
                max={selectedCable.bipolar ? 1 : 1}
                step="0.02"
                value={selectedCable.weight}
                onChange={(e) =>
                  modularGraphEngine.updateCableWeight(selectedCable.id, Number(e.target.value))
                }
                className="w-28 h-1.5 accent-cyan-400 cursor-pointer"
              />
              <span className="text-cyan-300 font-bold w-12 text-right">
                {Math.round(selectedCable.weight * 100)}%
              </span>
            </div>

            <button
              onClick={() => {
                modularGraphEngine.disconnectCable(selectedCable.id);
                setSelectedCableId(null);
                onLog?.(`🔌 Disconnected patch cable ${selectedCable.id}`, 'info');
              }}
              className="px-2.5 py-0.5 rounded bg-red-950 hover:bg-red-800 text-red-200 border border-red-700/50 text-[11px] flex items-center space-x-1"
            >
              <Trash2 className="w-3 h-3" />
              <span>Unpatch Cable</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Interactive Zoom/Pan Patchbay Viewport */}
      <div
        ref={viewportRef}
        onMouseDown={handleCanvasMouseDown}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.08 : -0.08;
            setZoom((z) => Math.max(0.45, Math.min(1.6, Number((z + delta).toFixed(2)))));
          }
        }}
        className="flex-1 relative overflow-hidden cursor-grab active:cursor-grabbing"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(139, 92, 246, 0.16) 1px, transparent 0)',
          backgroundSize: `${24 * zoom}px ${24 * zoom}px`
        }}
      >
        {/* Scaled World Plane */}
        <div
          style={{
            width: WORLD_WIDTH,
            height: WORLD_HEIGHT,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
            position: 'absolute',
            left: 0,
            top: 0
          }}
        >
          {/* Pipeline Stage Column Headers */}
          <div className="pointer-events-none absolute inset-0">
            {[
              { x: 40, w: 235, label: 'STAGE 1 • MIDI / AI / EUCLIDEAN GENERATORS', color: '#06b6d4' },
              { x: 345, w: 235, label: 'STAGE 2 • 64-SLOT MODULATION & MACROS', color: '#c084fc' },
              { x: 650, w: 260, label: 'STAGE 3 • DSP SYNTH VOICES & SAMPLERS', color: '#10b981' },
              { x: 985, w: 235, label: 'STAGE 4 • SUBGROUP BUSES & AUX FX', color: '#f59e0b' },
              { x: 1295, w: 255, label: 'STAGE 5 • MASTER DSP & REAPER BRIDGE', color: '#ec4899' }
            ].map((col, idx) => (
              <div
                key={idx}
                style={{ left: col.x, top: 4, width: col.w }}
                className="absolute text-[9px] font-mono font-extrabold tracking-widest uppercase px-2 py-0.5 rounded bg-[#0e0c18]/80 border border-white/5 text-center"
              >
                <span style={{ color: col.color }}>{col.label}</span>
              </div>
            ))}
          </div>

          {/* SVG Patch Cables Layer */}
          <svg
            width={WORLD_WIDTH}
            height={WORLD_HEIGHT}
            className="absolute inset-0 pointer-events-none overflow-visible"
            style={{ zIndex: 15 }}
          >
            <defs>
              <filter id="cable-glow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
            </defs>

            {visibleCables.map((cable) => {
              const fromNode = nodeMap.get(cable.fromNodeId);
              const toNode = nodeMap.get(cable.toNodeId);
              if (!fromNode || !toNode) return null;

              const fromPort = fromNode.ports.find((p) => p.id === cable.fromPortId);
              const toPort = toNode.ports.find((p) => p.id === cable.toPortId);
              if (!fromPort || !toPort) return null;

              const p1 = getPortCoordinates(fromNode, fromPort);
              const p2 = getPortCoordinates(toNode, toPort);
              const d = buildCablePath(p1.x, p1.y, p2.x, p2.y);
              const meta = CABLE_COLORS[cable.kind];
              const isSelected = cable.id === selectedCableId;
              const isNodeHighlighted =
                selectedNodeId === cable.fromNodeId || selectedNodeId === cable.toNodeId;

              const midX = (p1.x + p2.x) * 0.5;
              const midY = (p1.y + p2.y) * 0.5 + Math.min(20, Math.abs(p2.x - p1.x) * 0.04);

              return (
                <g key={cable.id} className="pointer-events-auto cursor-pointer">
                  {/* Invisible thick hit-target path for easy clicking */}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedCableId(cable.id);
                    }}
                  />

                  {/* Outer ambient cable glow */}
                  <path
                    d={d}
                    fill="none"
                    stroke={meta.stroke}
                    strokeWidth={isSelected ? 6 : isNodeHighlighted ? 4.5 : 3}
                    strokeOpacity={isSelected ? 0.45 : isNodeHighlighted ? 0.3 : 0.16}
                    filter="url(#cable-glow)"
                  />

                  {/* Core physical patch cable */}
                  <path
                    d={d}
                    fill="none"
                    stroke={meta.stroke}
                    strokeWidth={isSelected ? 3.2 : 2.1}
                    strokeOpacity={cable.enabled ? 0.88 : 0.3}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedCableId(cable.id);
                    }}
                  />

                  {/* Animated Signal Flow Pulses along the cable (CSS GPU animation, 0 React re-renders) */}
                  {cable.enabled && (
                    <path
                      d={d}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={isSelected ? 2.4 : 1.6}
                      strokeDasharray="6 26"
                      strokeOpacity={isPlaying ? 0.9 : 0.45}
                      className="pointer-events-none neuromod-cable-pulse"
                      style={{ animationDuration: isPlaying ? '0.6s' : '1.8s' }}
                    />
                  )}

                  {/* Midpoint Cable Label Pill */}
                  {(isSelected || isNodeHighlighted) && cable.label && (
                    <g
                      transform={`translate(${midX}, ${midY})`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCableId(cable.id);
                      }}
                    >
                      <rect
                        x={-48}
                        y={-9}
                        width={96}
                        height={18}
                        rx={6}
                        fill="#090812"
                        stroke={meta.stroke}
                        strokeWidth={1}
                      />
                      <text
                        x={0}
                        y={3}
                        textAnchor="middle"
                        fill={meta.stroke}
                        fontSize={9}
                        fontFamily="monospace"
                        fontWeight="bold"
                      >
                        {cable.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Live Elastic Preview Cable when dragging from a jack */}
            {draggingCable && (
              <path
                d={buildCablePath(
                  draggingCable.startX,
                  draggingCable.startY,
                  draggingCable.currX,
                  draggingCable.currY
                )}
                fill="none"
                stroke={CABLE_COLORS[draggingCable.fromPort.kind].stroke}
                strokeWidth={3}
                strokeDasharray="5 5"
              />
            )}
          </svg>

          {/* Modular Node Cards Layer */}
          {graph.nodes.map((node) => {
            const inputs = node.ports.filter((p) => p.direction === 'input');
            const outputs = node.ports.filter((p) => p.direction === 'output');
            const isSelected = node.id === selectedNodeId;
            const maxRows = Math.max(inputs.length, outputs.length);

            return (
              <div
                key={node.id}
                data-node-card="true"
                data-testid={`modular-node-${node.id}`}
                onMouseDown={handleNodeDragStart(node)}
                onDoubleClick={() => handleOpenNodeWindow(node.linkedPanelId, 'floating')}
                style={{
                  left: node.x,
                  top: node.y,
                  width: node.width,
                  minHeight: node.height,
                  zIndex: isSelected ? 12 : 10,
                  borderColor: isSelected ? node.accentColor : 'rgba(139, 92, 246, 0.28)',
                  boxShadow: isSelected
                    ? `0 0 24px ${node.accentColor}33, 0 12px 30px rgba(0,0,0,0.85)`
                    : '0 8px 24px rgba(0,0,0,0.75)'
                }}
                className={`absolute rounded-xl bg-[#0c0b14]/95 backdrop-blur-md border transition-shadow ${
                  node.bypassed ? 'opacity-50 grayscale' : ''
                }`}
              >
                {/* Node Header */}
                <div
                  style={{
                    borderBottomColor: `${node.accentColor}44`,
                    background: `linear-gradient(90deg, ${node.accentColor}22 0%, rgba(15,13,26,0.95) 100%)`
                  }}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-t-xl border-b cursor-move"
                >
                  <div className="flex items-center space-x-1.5 min-w-0">
                    <span className="text-sm flex-shrink-0">{node.icon}</span>
                    <div className="truncate">
                      <div className="text-[11px] font-mono font-extrabold text-white truncate leading-tight">
                        {node.title}
                      </div>
                      <div className="text-[9px] font-mono text-gray-400 truncate">
                        {node.subtitle}
                      </div>
                    </div>
                  </div>

                  {/* Node Header Quick Buttons: Audition, Bypass, Float Window, Popout */}
                  <div className="flex items-center space-x-1 flex-shrink-0">
                    {node.channel !== undefined && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleAuditionNode(node);
                        }}
                        className="p-1 rounded bg-[#181528] hover:bg-emerald-950 text-emerald-400 border border-emerald-700/40"
                        title={`Audition ${node.title} (Ch ${node.channel})`}
                      >
                        <Play className="w-2.5 h-2.5 fill-current" />
                      </button>
                    )}

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        modularGraphEngine.toggleNodeBypass(node.id);
                      }}
                      className={`p-1 rounded border ${
                        node.bypassed
                          ? 'bg-red-950 text-red-300 border-red-700/50'
                          : 'bg-[#181528] text-gray-300 hover:text-white border-purple-800/40'
                      }`}
                      title={node.bypassed ? 'Enable Module' : 'Bypass / Mute Module'}
                    >
                      {node.bypassed ? (
                        <VolumeX className="w-2.5 h-2.5" />
                      ) : (
                        <Volume2 className="w-2.5 h-2.5" />
                      )}
                    </button>

                    {node.linkedPanelId && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenNodeWindow(node.linkedPanelId, 'floating');
                        }}
                        className="px-1.5 py-0.5 rounded bg-purple-950/90 hover:bg-purple-800 text-cyan-300 border border-cyan-500/40 text-[9px] font-mono font-bold flex items-center space-x-0.5"
                        title="Open module in a Detachable Floating Window"
                      >
                        <ExternalLink className="w-2.5 h-2.5" />
                        <span>Float</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Connector Jacks Matrix (Inputs on Left, Outputs on Right) */}
                <div className="relative py-2 px-1" style={{ minHeight: maxRows * 22 + 10 }}>
                  {inputs.map((port, idx) => {
                    const color = CABLE_COLORS[port.kind].stroke;
                    return (
                      <div
                        key={port.id}
                        style={{ top: 10 + idx * 22 }}
                        className="absolute left-0 flex items-center space-x-1.5"
                      >
                        {/* Metallic Connector Socket Jack */}
                        <div
                          data-port-jack="true"
                          data-port-id={port.id}
                          onMouseDown={handlePortMouseDown(node, port)}
                          style={{
                            borderColor: color,
                            boxShadow: `0 0 8px ${color}`
                          }}
                          className="w-3.5 h-3.5 -ml-2 rounded-full bg-[#06050a] border-2 cursor-crosshair hover:scale-125 transition-transform flex items-center justify-center"
                          title={`Input Jack: ${port.name} (${CABLE_COLORS[port.kind].label}) — Drag to patch`}
                        >
                          <div
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                        </div>
                        <span className="text-[9px] font-mono text-gray-300 truncate max-w-[105px]">
                          {port.name}
                        </span>
                      </div>
                    );
                  })}

                  {outputs.map((port, idx) => {
                    const color = CABLE_COLORS[port.kind].stroke;
                    return (
                      <div
                        key={port.id}
                        style={{ top: 10 + idx * 22 }}
                        className="absolute right-0 flex items-center space-x-1.5"
                      >
                        <span className="text-[9px] font-mono text-gray-300 truncate max-w-[105px] text-right">
                          {port.name}
                        </span>
                        {/* Metallic Connector Socket Jack */}
                        <div
                          data-port-jack="true"
                          data-port-id={port.id}
                          onMouseDown={handlePortMouseDown(node, port)}
                          style={{
                            borderColor: color,
                            boxShadow: `0 0 8px ${color}`
                          }}
                          className="w-3.5 h-3.5 -mr-2 rounded-full bg-[#06050a] border-2 cursor-crosshair hover:scale-125 transition-transform flex items-center justify-center"
                          title={`Output Jack: ${port.name} (${CABLE_COLORS[port.kind].label}) — Drag to patch`}
                        >
                          <div
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Node Footer Telemetry & Status Strip */}
                <div className="px-2.5 py-1.5 bg-[#07060d]/90 border-t border-purple-950/60 rounded-b-xl flex items-center justify-between">
                  <div className="flex items-center space-x-1.5">
                    {node.metrics?.badgeText && (
                      <span
                        style={{ color: node.accentColor }}
                        className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/5"
                      >
                        {node.metrics.badgeText}
                      </span>
                    )}
                    {node.linkedPanelId && onSelectMainTab && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectMainTab(node.linkedPanelId);
                        }}
                        className="text-[9px] font-mono text-gray-400 hover:text-cyan-300 underline"
                      >
                        Open Tab
                      </button>
                    )}
                  </div>

                  {node.metrics?.rmsKey && (
                    <div className="flex items-center space-x-1">
                      <span className="text-[8px] font-mono uppercase text-gray-500">
                        {node.metrics.rmsKey}
                      </span>
                      <CanvasAudioMeter
                        channel={node.metrics.rmsKey}
                        width={54}
                        height={10}
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom-Left Interactive Legend & Instructions */}
        <div className="absolute left-3 bottom-3 bg-[#0b0a14]/90 backdrop-blur-md border border-purple-900/50 rounded-lg px-3 py-2 text-[10px] font-mono text-gray-300 flex items-center space-x-4 pointer-events-none">
          <span>🖱️ <b>Drag Jack → Jack</b>: Patch Cable</span>
          <span>🖱️ <b>Click Cable</b>: Adjust Depth / Unpatch</span>
          <span>🖱️ <b>Double-Click Module</b>: Detach Floating Window</span>
          <span>⚙️ <b>{bpm} BPM</b></span>
        </div>

        {/* Bottom-Right Eagle-Eye Minimap Radar */}
        {showMinimap && (
          <div className="absolute right-3 bottom-3 w-48 h-28 bg-[#090812]/90 backdrop-blur-md border border-purple-800/60 rounded-lg p-1.5 shadow-xl">
            <div className="flex items-center justify-between text-[8px] font-mono text-purple-300 uppercase mb-1">
              <span>🛰️ Eagle-Eye Radar</span>
              <button
                onClick={() => setShowMinimap(false)}
                className="text-gray-400 hover:text-white"
              >
                ×
              </button>
            </div>
            <div className="relative w-full h-20 bg-[#050409] rounded overflow-hidden border border-purple-950">
              {graph.nodes.map((n) => (
                <div
                  key={n.id}
                  onClick={() => setSelectedNodeId(n.id)}
                  style={{
                    left: `${(n.x / WORLD_WIDTH) * 100}%`,
                    top: `${(n.y / WORLD_HEIGHT) * 100}%`,
                    width: `${Math.max(4, (n.width / WORLD_WIDTH) * 100)}%`,
                    height: `${Math.max(5, (n.height / WORLD_HEIGHT) * 100)}%`,
                    backgroundColor: n.accentColor,
                    opacity: n.id === selectedNodeId ? 1 : 0.65
                  }}
                  className="absolute rounded-[1px] cursor-pointer"
                  title={n.title}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ModularPatchbayView;

