import React from 'react';
import { uiHintService } from '../../services/UiHintService';

interface ArrangerZoomPanBarProps {
  zoom: number;
  trackHeight: number;
  isPanMode: boolean;
  scrollX: number;
  gridWidth: number;
  effectiveDuration: number;
  onZoomChange: (nextZoom: number) => void;
  onTrackHeightChange: (nextHeight: number) => void;
  onTogglePanMode: () => void;
  onScrubBar: (barIndex: number) => void;
}

/**
 * REFACTOR-P11-002: Extracted memoized Arranger H/V Zoom, Hand Pan & Timeline Scrub Bar
 * Isolates zoom/pan toolbar rendering from the 8,600-line MidiArrangeView2 monolith.
 */
export const ArrangerZoomPanBar: React.FC<ArrangerZoomPanBarProps> = React.memo(
  ({
    zoom,
    trackHeight,
    isPanMode,
    scrollX,
    gridWidth,
    effectiveDuration,
    onZoomChange,
    onTrackHeightChange,
    onTogglePanMode,
    onScrubBar,
  }) => {
    const currentBarIdx = Math.max(0, Math.round(scrollX / Math.max(1, gridWidth * zoom)));
    const maxBarIdx = Math.max(16, Math.ceil(effectiveDuration / 4) - 4);

    return (
      <div
        className="flex flex-wrap items-center gap-1.5 bg-black/40 px-2 py-1 rounded-lg border border-white/10 text-[11px] font-mono"
        onMouseEnter={() =>
          uiHintService.setHint({
            title: 'Arranger Zoom & Pan',
            description: 'Scale timeline horizontally (Ctrl+Wheel) or tracks vertically (Alt+Wheel), or drag with Hand Pan / Middle-Click.',
            shortcut: 'Ctrl+Wheel H-Zoom • Alt+Wheel V-Zoom • Middle-Drag Pan',
          })
        }
        onMouseLeave={() => uiHintService.clearHint()}
      >
        <span className="text-gray-400" title="Horizontal Zoom (Ctrl+Wheel)">H:</span>
        <button
          type="button"
          onClick={() => onZoomChange(Math.max(0.15, Number((zoom * 0.78).toFixed(2))))}
          className="px-1.5 py-0.5 bg-dnb-primary/20 text-dnb-primary rounded hover:bg-dnb-primary/30 font-bold"
          title="Horizontal Zoom Out"
        >
          −
        </button>
        <input
          type="range"
          min={0.15}
          max={4}
          step={0.05}
          value={zoom}
          onChange={(e) => onZoomChange(parseFloat(e.target.value))}
          className="nm-slider w-14 accent-cyan-400"
          title={`Horizontal Scale: ${Math.round(zoom * 100)}% (Ctrl+Wheel)`}
        />
        <button
          type="button"
          onClick={() => onZoomChange(Math.min(4, Number((zoom * 1.25).toFixed(2))))}
          className="px-1.5 py-0.5 bg-dnb-primary/20 text-dnb-primary rounded hover:bg-dnb-primary/30 font-bold"
          title="Horizontal Zoom In"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => onZoomChange(0.35)}
          className="px-1.5 py-0.5 bg-dnb-primary/20 text-dnb-primary rounded hover:bg-dnb-primary/30"
          title="Fit Song Overview"
        >
          Fit
        </button>
        <button
          type="button"
          onClick={() => {
            onZoomChange(1);
            onTrackHeightChange(84);
          }}
          className="px-1.5 py-0.5 bg-dnb-primary/20 text-dnb-primary rounded hover:bg-dnb-primary/30"
          title="Reset H/V Scale to 1:1"
        >
          1:1
        </button>

        <span className="text-gray-700">|</span>

        <span className="text-gray-400" title="Vertical Track Height Scale (Alt+Wheel)">V:</span>
        <button
          type="button"
          onClick={() => onTrackHeightChange(Math.max(44, trackHeight - 12))}
          className="px-1.5 py-0.5 bg-purple-500/20 text-purple-300 rounded hover:bg-purple-500/30 font-bold"
          title="Vertical Zoom Out"
        >
          −
        </button>
        <input
          type="range"
          min={44}
          max={160}
          step={4}
          value={trackHeight}
          onChange={(e) => onTrackHeightChange(Number(e.target.value))}
          className="nm-slider w-12 accent-purple-400"
          title={`Vertical Scale: ${trackHeight}px/track (Alt+Wheel)`}
        />
        <button
          type="button"
          onClick={() => onTrackHeightChange(Math.min(160, trackHeight + 12))}
          className="px-1.5 py-0.5 bg-purple-500/20 text-purple-300 rounded hover:bg-purple-500/30 font-bold"
          title="Vertical Zoom In"
        >
          +
        </button>

        <span className="text-gray-700">|</span>

        <button
          type="button"
          onClick={onTogglePanMode}
          className={`px-2 py-0.5 rounded border font-bold transition ${
            isPanMode
              ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200'
              : 'bg-gray-900 border-gray-700 text-gray-300 hover:border-emerald-500/50'
          }`}
          title="Hand Pan Tool — drag anywhere on timeline to move bars/tracks (or Middle-Click Drag)"
        >
          ✋ Pan
        </button>
        <input
          type="range"
          min={0}
          max={maxBarIdx}
          step={1}
          value={Math.min(currentBarIdx, maxBarIdx)}
          onChange={(e) => onScrubBar(Number(e.target.value))}
          title="Scrub / Move Arrange Timeline Bar"
          className="nm-slider w-16 accent-emerald-400"
        />
        <span className="text-emerald-300 font-bold">B{currentBarIdx + 1}</span>
      </div>
    );
  }
);
