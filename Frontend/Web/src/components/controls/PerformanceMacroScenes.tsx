import React, { useRef } from 'react';
import { ParamSnapshot, morphScenes } from './sceneMorph';

export interface PerformanceMacroScenesProps {
  scenes: [ParamSnapshot, ParamSnapshot, ParamSnapshot, ParamSnapshot];
  onMorph: (params: ParamSnapshot, x: number, y: number) => void;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export const PerformanceMacroScenes: React.FC<PerformanceMacroScenesProps> = ({ scenes, onMorph }) => {
  const dot = useRef<HTMLDivElement>(null);
  const active = useRef(false);
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!active.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const w = r.width || 180;
    const h = r.height || 180;
    const x = clamp01((e.clientX - r.left) / w);
    const y = clamp01(1 - (e.clientY - r.top) / h);
    if (dot.current) {
      dot.current.style.left = `${x * 100}%`;
      dot.current.style.top = `${(1 - y) * 100}%`;
    }
    onMorph(morphScenes(scenes, x, y), x, y);
  };
  return (
    <div
      data-testid="macro-pad"
      style={{ position: 'relative', width: 180, height: 180, background: '#111', border: '1px solid #333', touchAction: 'none' }}
      onPointerDown={(e) => {
        try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch (_) {}
        active.current = true;
        move(e);
      }}
      onPointerMove={move}
      onPointerUp={() => { active.current = false; }}
      onPointerCancel={() => { active.current = false; }}
    >
      {['C', 'D', 'A', 'B'].map((l, i) => (
        <span key={l} style={{ position: 'absolute', color: '#666', fontSize: 11, [i < 2 ? 'top' : 'bottom']: 4, [i % 2 ? 'right' : 'left']: 6 }}>{l}</span>
      ))}
      <div ref={dot} style={{ position: 'absolute', left: '0%', top: '100%', width: 12, height: 12, marginLeft: -6, marginTop: -6, borderRadius: '50%', background: '#f472b6' }} />
    </div>
  );
};
export default PerformanceMacroScenes;
