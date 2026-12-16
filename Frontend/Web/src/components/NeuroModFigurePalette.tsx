import React, { useState } from 'react';
import { NeuroModFigure } from '../types/NeuroModHarmonyTypes';
import { getAllFigures } from '../core/NeuroModHarmonyFigures';
import {
  Sparkles,
  Music,
  Sliders,
  Play,
  GripVertical,
  X,
  Layers,
  ChevronRight,
  Compass
} from 'lucide-react';

interface NeuroModFigurePaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onDragStartFigure?: (figure: NeuroModFigure, e: React.DragEvent) => void;
  onApplyFigureToTrack?: (figure: NeuroModFigure, trackIndex: number) => void;
}

export const NeuroModFigurePalette: React.FC<NeuroModFigurePaletteProps> = ({
  isOpen,
  onClose,
  onDragStartFigure,
  onApplyFigureToTrack
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  if (!isOpen) return null;

  const filteredFigures = getAllFigures().filter(fig => {
    const matchesCat = selectedCategory === 'all' || fig.category === selectedCategory;
    const matchesSearch = fig.name.toLowerCase().includes(search.toLowerCase()) ||
                          fig.tags.some(t => t.toLowerCase().includes(search.toLowerCase()));
    return matchesCat && matchesSearch;
  });

  return (
    <div className="w-80 bg-gray-950/95 border-l border-cyan-900/40 flex flex-col justify-between font-sans text-xs text-gray-200 shadow-2xl z-40">
      <div className="flex flex-col h-full">
        {/* Header */}
        <div className="p-3 border-b border-cyan-900/30 bg-[#0c0a1a] flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Compass className="w-4 h-4 text-cyan-400 animate-spin-slow" />
            <span className="font-bold text-white text-xs tracking-wider">
              NEUROMOD FIGURE VAULT
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-gray-400 hover:text-white hover:bg-gray-800"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Subtitle description */}
        <div className="px-3 py-2 bg-purple-950/30 border-b border-purple-900/30 text-[10px] text-purple-300">
          Music Prototypes: Figures adapt dynamically to any chord progression without pitch destruction.
        </div>

        {/* Category Filters */}
        <div className="flex p-2 space-x-1 border-b border-gray-850 overflow-x-auto text-[10px] font-mono">
          {[
            { id: 'all', label: 'All' },
            { id: 'bass-riff', label: 'Bass' },
            { id: 'arpeggio', label: 'Arp' },
            { id: 'pad-voicing', label: 'Pads' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setSelectedCategory(tab.id)}
              className={`px-2 py-1 rounded transition ${
                selectedCategory === tab.id
                  ? 'bg-cyan-600 text-white font-bold'
                  : 'bg-gray-900 text-gray-400 hover:text-cyan-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Figures List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-2 custom-scrollbar">
          {filteredFigures.map(fig => (
            <div
              key={fig.id}
              draggable
              onDragStart={e => {
                e.dataTransfer.setData('application/json', JSON.stringify({
                  type: 'synfire-figure',
                  figurePayload: fig
                }));
                if (onDragStartFigure) onDragStartFigure(fig, e);
              }}
              className="p-2.5 rounded-xl bg-gray-900/80 hover:bg-gray-850 border border-gray-800/80 hover:border-cyan-500/60 cursor-grab active:cursor-grabbing transition group flex flex-col space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2 min-w-0">
                  <GripVertical className="w-3.5 h-3.5 text-gray-600 group-hover:text-cyan-400 flex-shrink-0" />
                  <span className="font-bold text-gray-100 text-xs truncate">
                    {fig.name}
                  </span>
                </div>
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-950/80 text-cyan-300 border border-cyan-800/50">
                  {fig.lengthBeats / 4} Bars
                </span>
              </div>

              <div className="flex items-center justify-between text-[10px] text-gray-400">
                <span className="capitalize">{fig.category.replace('-', ' ')} • {fig.subgenre}</span>
                <span>{fig.notes.length} Relative Events</span>
              </div>

              {/* Tags */}
              <div className="flex flex-wrap gap-1 pt-1">
                {fig.tags.map(t => (
                  <span
                    key={t}
                    className="text-[8px] px-1 rounded bg-black/40 text-gray-500"
                  >
                    #{t}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Footer Hint */}
        <div className="p-2.5 bg-[#0a0814] border-t border-purple-900/30 text-[9px] text-gray-400 font-mono flex items-center justify-between">
          <span>{filteredFigures.length} Figures Available</span>
          <span className="text-cyan-400 font-bold">Drag onto Tracks</span>
        </div>
      </div>
    </div>
  );
};

// Backward-compatibility alias
export const SynfireFigurePalette = NeuroModFigurePalette;

