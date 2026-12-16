/**
 * TempoAutomationLane.tsx (PRO-DAW-005)
 * Collapsible piecewise-linear Tempo & Time-Signature Automation Track for the Arranger.
 */
import React from 'react';

export interface TempoPoint {
  id: string;
  beat: number;
  bpm: number; // 80..210
}

interface TempoAutomationLaneProps {
  trackListWidth: number;
  effectiveDuration: number;
  scrollX: number;
  timeToPixel: (beat: number) => number;
  pixelToTimeRaw: (px: number) => number;
  snapTimeToGrid: (beat: number) => number;
  points: TempoPoint[];
  timeSignature: string;
  onChangeTimeSignature: (sig: string) => void;
  onChangePoints: (next: TempoPoint[]) => void;
}

const MIN_BPM = 80;
const MAX_BPM = 210;

export const TempoAutomationLane: React.FC<TempoAutomationLaneProps> = React.memo(({
  trackListWidth,
  effectiveDuration,
  scrollX,
  timeToPixel,
  pixelToTimeRaw,
  snapTimeToGrid,
  points,
  timeSignature,
  onChangeTimeSignature,
  onChangePoints,
}) => {
  const bpmToY = (b: number) => (1 - (Math.max(MIN_BPM, Math.min(MAX_BPM, b)) - MIN_BPM) / (MAX_BPM - MIN_BPM)) * 52;
  const yToBpm = (y: number, h: number) =>
    Math.round(MIN_BPM + (1 - Math.max(0, Math.min(1, y / Math.max(1, h)))) * (MAX_BPM - MIN_BPM));

  return (
    <tr className="border-b border-amber-500/35 bg-[#120e09]" style={{ height: 52 }}>
      <td
        className="border-r border-amber-500/35 px-2.5 py-1 align-middle bg-[#18120a]"
        style={{ width: trackListWidth, minWidth: trackListWidth, maxWidth: trackListWidth }}
      >
        <div className="flex flex-col gap-1 font-mono text-[9px]">
          <div className="flex items-center justify-between gap-1">
            <span className="text-amber-300 font-bold">⏱️ Tempo</span>
            <select
              value={timeSignature}
              onChange={(e) => onChangeTimeSignature(e.target.value)}
              className="bg-slate-950 text-amber-200 border border-amber-700/60 rounded px-1 py-0.2 text-[9px] outline-none"
              title="Master Time Signature"
            >
              <option value="4/4">4/4</option>
              <option value="3/4">3/4</option>
              <option value="6/8">6/8</option>
              <option value="7/8">7/8</option>
            </select>
          </div>
          <div className="flex items-center justify-between text-[8px] text-amber-200/70">
            <span>{MIN_BPM}–{MAX_BPM} BPM</span>
            <button
              type="button"
              onClick={() => onChangePoints([{ id: 'tp_0', beat: 0, bpm: 174 }])}
              className="px-1 rounded bg-amber-950/70 hover:bg-amber-800 text-amber-200"
              title="Reset Tempo Track to flat 174 BPM"
            >
              Reset
            </button>
          </div>
        </div>
      </td>
      <td className="relative p-0 overflow-hidden">
        <div
          className="relative h-full cursor-crosshair"
          style={{ width: timeToPixel(effectiveDuration), transform: `translateX(-${scrollX}px)` }}
          title="Click to add Tempo breakpoint • Drag point to ramp BPM • Right-click to delete"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const beat = Math.max(0, snapTimeToGrid(pixelToTimeRaw(e.clientX - rect.left)));
            const nextBpm = yToBpm(e.clientY - rect.top, rect.height);
            const pt: TempoPoint = { id: `tp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, beat, bpm: nextBpm };
            onChangePoints([...points, pt].sort((a, b) => a.beat - b.beat));
          }}
        >
          <div className="absolute left-0 right-0 top-1/2 h-px bg-amber-500/20 pointer-events-none" />
          {points.length > 0 && (
            <svg className="absolute inset-0 w-full h-full pointer-events-none" preserveAspectRatio="none">
              <polyline
                fill="none"
                stroke="#fbbf24"
                strokeWidth="2"
                points={points.map((p) => `${timeToPixel(p.beat)},${bpmToY(p.bpm)}`).join(' ')}
              />
            </svg>
          )}
          {points.map((pt) => (
            <div
              key={pt.id}
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (points.length <= 1) return;
                onChangePoints(points.filter((x) => x.id !== pt.id));
              }}
              onMouseDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                const parentRect = e.currentTarget.parentElement?.getBoundingClientRect();
                if (!parentRect) return;
                const onMove = (ev: MouseEvent) => {
                  const nBeat = Math.max(0, snapTimeToGrid(pixelToTimeRaw(ev.clientX - parentRect.left)));
                  const nBpm = yToBpm(ev.clientY - parentRect.top, parentRect.height);
                  onChangePoints(
                    points
                      .map((x) => (x.id === pt.id ? { ...x, beat: nBeat, bpm: nBpm } : x))
                      .sort((a, b) => a.beat - b.beat)
                  );
                };
                const onUp = () => {
                  window.removeEventListener('mousemove', onMove);
                  window.removeEventListener('mouseup', onUp);
                };
                window.addEventListener('mousemove', onMove);
                window.addEventListener('mouseup', onUp);
              }}
              className="absolute flex items-center cursor-grab active:cursor-grabbing z-20"
              style={{ left: timeToPixel(pt.beat), top: bpmToY(pt.bpm) }}
              title={`${pt.bpm} BPM @ Beat ${pt.beat.toFixed(1)} (Right-click to delete)`}
            >
              <div className="w-2.5 h-2.5 -ml-[5px] -mt-[5px] rounded-full bg-amber-300 border border-black shadow" />
              <span className="ml-1 -mt-3 px-1 rounded bg-black/80 text-[8px] font-mono text-amber-300 pointer-events-none">
                {pt.bpm}
              </span>
            </div>
          ))}
        </div>
      </td>
    </tr>
  );
});

TempoAutomationLane.displayName = 'TempoAutomationLane';
