import React, { useRef } from 'react';
import { playheadStore, usePlayheadBeats } from '../../services/PlayheadStore';
import { midiEngine } from '../../core/MidiEngine';

interface PlayheadCursorProps {
  pixelsPerBeat: number;
  offsetPx?: number;
  className?: string;
  currentTimeOverride?: number;
  snapToGrid?: boolean;
  snapBeats?: number;
}

/**
 * Isolated GPU-composited playhead line (always on top at z-[90]) with a draggable
 * top scrubber handle so users can grab and move the playhead freely along the timeline.
 */
export const PlayheadCursor: React.FC<PlayheadCursorProps> = React.memo(({
  pixelsPerBeat,
  offsetPx = 0,
  className = 'absolute top-0 bottom-0 w-0.5 bg-yellow-400 pointer-events-none z-[90]',
  currentTimeOverride,
  snapToGrid = true,
  snapBeats = 0.25,
}) => {
  const storeBeats = usePlayheadBeats();
  const beats = currentTimeOverride && currentTimeOverride > 0 ? currentTimeOverride : storeBeats;
  const x = offsetPx + beats * pixelsPerBeat;
  const draggingRef = useRef(false);

  const handleScrubStart = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    draggingRef.current = true;
    const startX = e.clientX;
    const startBeats = beats;
    const safePpb = Math.max(4, pixelsPerBeat);

    const onMove = (ev: MouseEvent) => {
      if (!draggingRef.current) return;
      const deltaBeats = (ev.clientX - startX) / safePpb;
      const rawBeat = Math.max(0, startBeats + deltaBeats);
      const effectiveSnap = !ev.altKey && snapToGrid && snapBeats > 0 ? snapBeats : 0;
      const nextBeat = effectiveSnap > 0 ? Math.round(rawBeat / effectiveSnap) * effectiveSnap : rawBeat;
      playheadStore.setBeats(nextBeat);
      midiEngine.setTime(nextBeat);
    };

    const onUp = () => {
      draggingRef.current = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      className={`${className} nm-playhead-line !z-[90]`}
      style={{
        left: 0,
        transform: `translate3d(${x}px, 0, 0)`,
        willChange: 'transform',
      }}
    >
      {/* Full-Height Draggable Hit Strip — grab anywhere along the playhead line to move it */}
      <div
        onMouseDown={handleScrubStart}
        className="pointer-events-auto cursor-ew-resize absolute top-0 bottom-0 -left-[6px] w-[14px] hover:bg-yellow-400/20 transition-colors"
        title="Drag anywhere along the playhead line to scrub position"
      />
      {/* Draggable Top Playhead Scrubber Cap */}
      <div
        onMouseDown={handleScrubStart}
        className="pointer-events-auto cursor-ew-resize absolute -top-1 -left-[7px] w-4 h-4 flex items-center justify-center group"
        title="Drag to scrub playhead position"
      >
        <div className="w-3 h-3 bg-yellow-400 group-hover:bg-cyan-300 border border-slate-950 shadow-md rotate-45 rounded-[2px] transition-colors" />
      </div>
    </div>
  );
});

PlayheadCursor.displayName = 'PlayheadCursor';
