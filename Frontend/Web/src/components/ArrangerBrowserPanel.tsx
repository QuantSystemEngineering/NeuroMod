import React, { useState, useMemo } from 'react';
import { libraryVault, LibraryItemMetadata, AssetType, SubgenreTag } from '../core/LibraryVault';
import { previewAuditionService } from '../audio/PreviewAuditionService';
import {
  FolderOpen,
  Search,
  Music,
  Disc,
  Layers,
  Sparkles,
  Play,
  Star,
  GripVertical,
  Plus,
  X
} from 'lucide-react';

interface ArrangerBrowserPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onDragStartClip?: (item: LibraryItemMetadata, e: React.DragEvent) => void;
  onInsertClipAtPlayhead?: (item: LibraryItemMetadata) => void;
}

export const ArrangerBrowserPanel: React.FC<ArrangerBrowserPanelProps> = ({
  isOpen,
  onClose,
  onDragStartClip,
  onInsertClipAtPlayhead
}) => {
  const [selectedType, setSelectedType] = useState<AssetType | 'all'>('all');
  const [selectedSubgenre, setSelectedSubgenre] = useState<SubgenreTag | 'all'>('all');
  const [favoritesOnly, setFavoritesOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewingId, setPreviewingId] = useState<string | null>(null);

  const items = useMemo(() => {
    return libraryVault.queryItems({
      type: selectedType,
      subgenre: selectedSubgenre,
      search: searchQuery,
      favoritesOnly
    });
  }, [selectedType, selectedSubgenre, searchQuery, favoritesOnly]);

  if (!isOpen) return null;

  const handleAudition = (item: LibraryItemMetadata) => {
    if (previewingId === item.id) {
      previewAuditionService.stop();
      setPreviewingId(null);
      return;
    }
    setPreviewingId(item.id);
    previewAuditionService.audition(item, () => setPreviewingId(null));
  };

  return (
    <div className="w-80 bg-[#09080f]/95 border-l border-purple-900/40 flex flex-col justify-between font-sans text-xs text-gray-200 shadow-2xl z-30 select-none">
      {/* Header */}
      <div className="px-4 py-3 bg-[#0d0a17] border-b border-purple-900/40 flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <FolderOpen className="w-4 h-4 text-cyan-400" />
          <span className="font-bold text-gray-100 text-sm">Browser Panel</span>
          <span className="text-[10px] font-mono text-purple-400 bg-purple-950 px-1.5 py-0.5 rounded border border-purple-800/60">
            Bitwig Style
          </span>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded text-gray-400 hover:text-gray-200 hover:bg-gray-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Bitwig Hybrid Parent Source ("Samples + Clips") & Clickable Sub-Sources */}
      <div className="p-3 space-y-2.5 border-b border-white/10">
        <div className="bg-gradient-to-r from-purple-900/80 via-indigo-950/80 to-[#111320] border border-purple-500/50 rounded-xl p-2.5 shadow-lg">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-mono font-extrabold text-purple-200 flex items-center space-x-1.5">
              <Layers className="w-3.5 h-3.5 text-purple-300" />
              <span>Samples + Clips</span>
            </span>
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-purple-950/80 text-purple-300 border border-purple-700/60">
              Timeline Ready
            </span>
          </div>
          <p className="text-[10px] text-purple-200/75 leading-snug mb-2">
            Unified timeline library. Isolate a source below or drag onto any track / empty track space:
          </p>

          {/* Clickable Parent & Child Source Icons */}
          <div className="grid grid-cols-4 gap-1 font-mono text-[9px]">
            {[
              { id: 'all', label: 'All', Icon: Layers, activeClass: 'bg-purple-600 text-white border-purple-300' },
              { id: 'midi-pattern', label: 'Note Clips', Icon: Music, activeClass: 'bg-blue-600 text-white border-blue-300' },
              { id: 'sample-kit', label: 'Drum Kits', Icon: Disc, activeClass: 'bg-amber-600 text-black border-amber-300' },
              { id: 'synth-preset', label: 'Synths', Icon: Sparkles, activeClass: 'bg-emerald-600 text-black border-emerald-300' }
            ].map(src => (
              <button
                key={src.id}
                onClick={() => setSelectedType(src.id as any)}
                className={`px-1.5 py-1.5 rounded-lg border flex flex-col items-center justify-center space-y-0.5 transition-all ${
                  selectedType === src.id
                    ? `${src.activeClass} font-bold shadow-md`
                    : 'bg-[#10121c]/80 text-gray-300 border-white/10 hover:border-purple-400/50'
                }`}
                title={`Isolate ${src.label}`}
              >
                <src.Icon className="w-3.5 h-3.5" />
                <span className="truncate max-w-full">{src.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Search + Favorites Toggle */}
        <div className="flex items-center space-x-1.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2" />
            <input
              type="text"
              placeholder="Search clips, breaks, presets..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full smokey-well border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-cyan-200 outline-none focus:border-cyan-400"
            />
          </div>
          <button
            onClick={() => setFavoritesOnly(prev => !prev)}
            className={`px-2 py-1.5 rounded-lg border transition-all ${
              favoritesOnly
                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                : 'smokey-well border-white/10 text-gray-400 hover:text-amber-300'
            }`}
            title="Show Favorites Only"
          >
            <Star className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Subgenre Filter Pills */}
        <div className="flex flex-wrap gap-1 font-mono text-[9px]">
          {(['all', 'neurofunk', 'liquid', 'jump-up', 'jungle', 'halftime'] as const).map(sg => (
            <button
              key={sg}
              onClick={() => setSelectedSubgenre(sg)}
              className={`px-1.5 py-0.5 rounded capitalize transition ${
                selectedSubgenre === sg
                  ? 'bg-cyan-600 text-black font-bold'
                  : 'bg-[#121420] text-gray-400 hover:text-cyan-300 border border-white/5'
              }`}
            >
              {sg}
            </button>
          ))}
        </div>
      </div>

      {/* Item List (Drag Sources & Playhead Insert) */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5 custom-scrollbar">
        <div className="text-[10px] font-mono text-gray-400 uppercase px-2 py-1">
          Drag onto track / between tracks, or Insert:
        </div>
        {items.map(item => (
          <div
            key={item.id}
            draggable
            onDragStart={e => {
              e.dataTransfer.setData('application/json', JSON.stringify(item));
              if (onDragStartClip) onDragStartClip(item, e);
            }}
            className="flex items-center justify-between p-2 rounded-xl smokey-well hover:bg-[#171928] border border-white/10 hover:border-cyan-500/50 cursor-grab active:cursor-grabbing transition group"
          >
            <div className="flex items-center space-x-2 min-w-0">
              <GripVertical className="w-3.5 h-3.5 text-gray-500 group-hover:text-cyan-400 flex-shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-gray-200 truncate flex items-center space-x-1.5">
                  <span className="truncate">{item.name}</span>
                  {item.bpm && (
                    <span className="text-[9px] font-mono text-cyan-400">
                      {item.bpm}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-gray-400 capitalize truncate">
                  {item.subgenre.replace('-', ' ')} • {item.type}
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-1 flex-shrink-0">
              {onInsertClipAtPlayhead && (item.type === 'midi-pattern' || item.type === 'midi-groove') && (
                <button
                  onClick={e => {
                    e.stopPropagation();
                    onInsertClipAtPlayhead(item);
                  }}
                  className="p-1 rounded bg-cyan-950/70 hover:bg-cyan-600 text-cyan-300 hover:text-black border border-cyan-700/40 transition"
                  title="Insert Clip at Playhead on Active Track"
                >
                  <Plus className="w-3 h-3" />
                </button>
              )}
              <button
                onClick={e => {
                  e.stopPropagation();
                  handleAudition(item);
                }}
                className="p-1 rounded bg-[#181b2a] hover:bg-purple-900/60 text-gray-300 hover:text-purple-300"
                title="Audition"
              >
                <Play className={`w-3 h-3 ${previewingId === item.id ? 'text-emerald-400' : ''}`} />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Footer hint */}
      <div className="p-3 bg-[#0d0a17] border-t border-purple-900/40 text-[10px] text-gray-500 font-mono flex items-center justify-between">
        <span>{items.length} items available</span>
        <span className="text-cyan-400">Drag & Drop Ready</span>
      </div>
    </div>
  );
};

