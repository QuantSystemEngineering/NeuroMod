import React, { useState } from 'react';
import { JuceBridge } from '../services/JuceBridge';

export interface HostedSlotInfo {
  trackIndex: number;
  slotIndex: number;
  name: string;
  bypassed?: boolean;
}

interface TrackPluginChainStripProps {
  trackIndex: number;
  slots: HostedSlotInfo[];
  onAddPlugin: (trackIndex: number, slotIndex: number) => void;
  onOpenEditor: (trackIndex: number, slotIndex: number) => void;
  onToggleBypass?: (trackIndex: number, slotIndex: number, bypassed: boolean) => void;
  onRemovePlugin: (trackIndex: number, slotIndex: number) => void;
  compact?: boolean;
}

/**
 * Compact per-track serial VST3 plugin chain strip (Slots 0..3) for Mixer & Arranger tracks.
 * Supports opening plugin GUIs, toggling Always-on-Top pinning, bypass, and adding/removing slots.
 */
export const TrackPluginChainStrip: React.FC<TrackPluginChainStripProps> = ({
  trackIndex,
  slots,
  onAddPlugin,
  onOpenEditor,
  onToggleBypass,
  onRemovePlugin,
  compact = false,
}) => {
  const [pinnedSlots, setPinnedSlots] = useState<Record<number, boolean>>({});

  const nextEmptySlot = slots.length < 8 ? slots.length : undefined;

  const handleTogglePin = (slotIdx: number) => {
    const nextPinned = !(pinnedSlots[slotIdx] ?? true);
    setPinnedSlots((prev) => ({ ...prev, [slotIdx]: nextPinned }));
    const bridge = JuceBridge.getInstance();
    if (bridge.isNative()) {
      void bridge.setPluginAlwaysOnTop(trackIndex, slotIdx, nextPinned);
    }
  };

  return (
    <div className={`flex flex-col gap-1 ${compact ? 'mt-1' : 'mt-2 pt-1.5 border-t border-white/10'}`}>
      <div className="flex items-center justify-between text-[9px] font-mono uppercase tracking-wider text-slate-400">
        <span>FX / VST Chain</span>
        {nextEmptySlot !== undefined && (
          <button
            type="button"
            onClick={() => onAddPlugin(trackIndex, nextEmptySlot)}
            className="px-1.5 py-0.5 rounded bg-cyan-950/70 hover:bg-cyan-800/80 text-cyan-300 border border-cyan-600/40 font-bold"
            title={`Load VST3 plugin into Track ${trackIndex + 1} Slot ${nextEmptySlot + 1}`}
          >
            + VST
          </button>
        )}
      </div>

      {slots.length > 0 && (
        <div className="flex flex-col gap-1">
          {slots.map((slot, visualIdx) => {
            const realSlotIdx = slot.slotIndex;
            const isPinned = pinnedSlots[realSlotIdx] ?? true;
            return (
              <div
                key={`${slot.trackIndex}-${realSlotIdx}-${visualIdx}`}
                className={`flex items-center justify-between gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                  slot.bypassed
                    ? 'bg-slate-900/50 border-slate-800 text-slate-500 line-through'
                    : 'bg-purple-950/50 border-purple-500/40 text-purple-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onOpenEditor(trackIndex, realSlotIdx)}
                  className="truncate text-left flex-1 hover:text-cyan-300"
                  title={`Open ${slot.name} GUI`}
                >
                  {visualIdx + 1}. {slot.name}
                </button>
                <div className="flex items-center gap-0.5 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => handleTogglePin(realSlotIdx)}
                    className={`px-1 rounded text-[9px] ${isPinned ? 'text-amber-300' : 'text-slate-500 hover:text-slate-300'}`}
                    title={isPinned ? 'Pinned Always-on-Top (Click to unpin)' : 'Pin VST Window Always-on-Top'}
                  >
                    📌
                  </button>
                  {onToggleBypass && (
                    <button
                      type="button"
                      onClick={() => onToggleBypass(trackIndex, realSlotIdx, !slot.bypassed)}
                      className={`px-1 rounded text-[9px] ${slot.bypassed ? 'text-slate-500' : 'text-emerald-400'}`}
                      title={slot.bypassed ? 'Enable Plugin' : 'Bypass Plugin'}
                    >
                      ⏻
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemovePlugin(trackIndex, realSlotIdx)}
                    className="px-1 rounded text-[9px] text-rose-400 hover:text-rose-200"
                    title="Unload Plugin"
                  >
                    ×
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
