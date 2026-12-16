import React, { useState } from 'react';
import { setSampleDragData } from '../services/DragDropService';

export interface WorkingSetItem {
  id: string;
  name: string;
  category: 'break' | 'drum' | 'bass' | 'pad' | 'fx';
  bpm?: number;
  rating: number;
  filePath?: string;
}

interface WorkingSetTrayProps {
  items: WorkingSetItem[];
  onAudition: (item: WorkingSetItem) => void;
  onRate: (id: string, rating: number) => void;
  onRemove: (id: string) => void;
  onCommitToTrack: (item: WorkingSetItem) => void;
}

/**
 * Phase 6.2 (inspired by gersonkurz/jucyaudio Working Sets):
 * Non-destructive shortlist crate for rapid A/B auditioning and rating of DNB breaks & samples.
 */
export const WorkingSetTray: React.FC<WorkingSetTrayProps> = ({
  items,
  onAudition,
  onRate,
  onRemove,
  onCommitToTrack,
}) => {
  const [minStars, setMinStars] = useState<number>(0);
  const filtered = items.filter((i) => i.rating >= minStars);

  return (
    <div className="bg-[#0b0d14] border border-white/10 rounded-lg p-2.5 text-xs font-mono space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-bold text-gray-200 uppercase tracking-wider">
          📦 Working Set Crate ({filtered.length})
        </span>
        <div className="flex items-center gap-1">
          {[0, 3, 4, 5].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setMinStars(s)}
              className={`px-1.5 py-0.5 rounded text-[10px] ${
                minStars === s ? 'bg-amber-500 text-slate-950 font-bold' : 'bg-slate-900 text-slate-400'
              }`}
            >
              {s === 0 ? 'All' : `${s}★+`}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="text-[11px] text-slate-500 py-2 text-center">
          Pin candidate breaks or samples here for rapid A/B auditioning.
        </div>
      ) : (
        <div className="space-y-1 max-h-40 overflow-y-auto">
          {filtered.map((item) => (
            <div
              key={item.id}
              draggable
              onDragStart={(e) => {
                setSampleDragData(e.dataTransfer, {
                  id: item.id,
                  name: item.name,
                  filePath: item.filePath,
                  category: item.category,
                  bpm: item.bpm,
                  kind: 'sample',
                });
              }}
              className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#121622] border border-white/10 hover:border-cyan-400/50 cursor-grab active:cursor-grabbing"
              title="Drag onto an Arrange track or click ▶ to audition"
            >
              <button
                type="button"
                onClick={() => onAudition(item)}
                className="text-left truncate flex-1 hover:text-cyan-300"
                title="Audition sample"
              >
                ▶ {item.name} {item.bpm ? <span className="text-slate-500">({Math.round(item.bpm)} BPM)</span> : null}
              </button>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => onRate(item.id, star)}
                    className={`text-[10px] ${star <= item.rating ? 'text-amber-400' : 'text-slate-600'}`}
                  >
                    ★
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onCommitToTrack(item)}
                  className="px-1.5 py-0.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-bold"
                >
                  + Track
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(item.id)}
                  className="text-rose-400 hover:text-rose-200 px-1"
                >
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
