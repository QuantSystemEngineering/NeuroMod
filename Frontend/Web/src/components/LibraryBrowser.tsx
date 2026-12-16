import React, { useState, useMemo } from 'react';
import { libraryVault, LibraryItemMetadata, AssetType, SubgenreTag } from '../core/LibraryVault';
import { dnbSampler } from '../audio/DnbSamplerEngine';
import { soundSynthesizer } from '../audio/DnbSoundSynthesizer';
import { previewAuditionService } from '../audio/PreviewAuditionService';
import { setSampleDragData } from '../services/DragDropService';
import { Search, Filter, Star, Play, Check, Layers, Disc, Sparkles, Music, Tag, ArrowRight } from 'lucide-react';

interface LibraryBrowserProps {
  onLoadMidiPattern?: (channel: number, notes: any[]) => void;
  onLog: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

export const LibraryBrowser: React.FC<LibraryBrowserProps> = ({ onLoadMidiPattern, onLog }) => {
  const [selectedType, setSelectedType] = useState<AssetType | 'all'>('all');
  const [selectedSubgenre, setSelectedSubgenre] = useState<SubgenreTag | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);

  // Items queried based on filters
  const items = useMemo(() => {
    return libraryVault.queryItems({
      type: selectedType,
      subgenre: selectedSubgenre,
      search: searchQuery,
      favoritesOnly
    });
  }, [selectedType, selectedSubgenre, searchQuery, favoritesOnly]);

  const activeItem = useMemo(() => {
    return items.find(i => i.id === activeItemId) || items[0] || null;
  }, [items, activeItemId]);

  const handleToggleFav = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const isFav = libraryVault.toggleFavorite(id);
    onLog(`${isFav ? '⭐ Starred' : 'Unstarred'} preset in library`);
  };

  // Preview sound audition (Native JUCE + WebAudio)
  const handleAuditionItem = (item: LibraryItemMetadata) => {
    if (previewingId === item.id) {
      previewAuditionService.stop();
      setPreviewingId(null);
      return;
    }
    setPreviewingId(item.id);
    previewAuditionService.audition(item, () => setPreviewingId(null));
    onLog(`🔊 Previewing ${item.type}: ${item.name}`, 'info');
  };

  // One-Click Load to Active Engine
  const handleLoadItem = (item: LibraryItemMetadata) => {
    if (item.type === 'sample-kit' && item.kitPayload) {
      dnbSampler.loadKit(item.kitPayload.kitId);
      onLog(`✅ Loaded Kit "${item.name}" into Sampler Studio!`, 'success');
    } else if (item.type === 'synth-preset' && item.synthPayload) {
      soundSynthesizer.setParameters(item.synthPayload);
      onLog(`✅ Loaded Preset "${item.name}" into Sound Design Panel!`, 'success');
    } else if ((item.type === 'midi-pattern' || item.type === 'midi-groove') && item.midiPayload) {
      if (onLoadMidiPattern) {
        onLoadMidiPattern(item.midiPayload.channel, item.midiPayload.notes);
        onLog(`✅ Injected ${item.midiPayload.notes.length} notes from "${item.name}" into Arrange Timeline!`, 'success');
      }
    }
  };

  return (
    <div className="bg-[#09080e]/95 border border-purple-900/40 rounded-xl p-5 shadow-2xl backdrop-blur-md flex flex-col space-y-4 h-full min-h-[560px]">
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-purple-900/30 pb-3 flex-shrink-0">
        <div className="flex items-center space-x-3">
          <div className="w-3 h-3 rounded-full bg-cyan-400 shadow-[0_0_10px_#22d3ee] animate-pulse" />
          <div>
            <h2 className="text-sm font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-purple-300 to-emerald-300 uppercase">
              DSGNRG SOUND, PRESET & MIDI VAULT
            </h2>
            <p className="text-[11px] text-gray-400 font-mono">
              Centralized Categorized Repository • Kits • Synth Presets • MIDI Grooves & Stems
            </p>
          </div>
        </div>

        {/* Global Search Bar */}
        <div className="relative w-72">
          <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tags, kits, chords, reese..."
            className="w-full bg-[#05040a] border border-purple-900/50 rounded-lg pl-9 pr-3 py-1.5 text-xs text-purple-200 font-mono placeholder-gray-600 focus:outline-none focus:border-cyan-400"
          />
        </div>
      </div>

      {/* Filter Chips Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap flex-shrink-0">
        {/* Tier Tabs */}
        <div className="flex space-x-1.5 bg-[#05040a] p-1 rounded-lg border border-purple-900/30 text-xs font-mono">
          {[
            { id: 'all', label: 'All Assets', icon: Layers },
            { id: 'sample-kit', label: '🥁 Sample Kits', icon: Disc },
            { id: 'synth-preset', label: '🌊 Synth Presets', icon: Sparkles },
            { id: 'midi-pattern', label: '🎹 MIDI Patterns', icon: Music },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setSelectedType(tab.id as any)}
              className={`px-3 py-1 rounded transition-all font-bold flex items-center space-x-1.5 ${
                selectedType === tab.id
                  ? 'bg-cyan-600 text-black shadow-md shadow-cyan-950 font-black'
                  : 'text-gray-400 hover:text-cyan-300'
              }`}
            >
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Subgenre Filters */}
        <div className="flex items-center space-x-1 text-xs font-mono">
          {(['all', 'neurofunk', 'liquid', 'jungle'] as SubgenreTag[]).map(genre => (
            <button
              key={genre}
              onClick={() => setSelectedSubgenre(genre)}
              className={`px-2.5 py-1 rounded capitalize border transition-all ${
                selectedSubgenre === genre
                  ? 'bg-purple-900/80 border-purple-500 text-purple-200 font-bold'
                  : 'bg-black/40 border-gray-800 text-gray-500 hover:text-gray-300'
              }`}
            >
              {genre}
            </button>
          ))}

          {/* Favorites Filter */}
          <button
            onClick={() => setFavoritesOnly(prev => !prev)}
            className={`px-2.5 py-1 rounded border flex items-center space-x-1 transition-all ${
              favoritesOnly
                ? 'bg-amber-950/80 border-amber-500/80 text-amber-300 font-bold'
                : 'bg-black/40 border-gray-800 text-gray-500 hover:text-gray-300'
            }`}
          >
            <Star className={`w-3 h-3 ${favoritesOnly ? 'fill-amber-400 text-amber-400' : ''}`} />
            <span>Starred</span>
          </button>
        </div>
      </div>

      {/* Main Split: Browser Cards (Left) and Inspector Detail (Right) */}
      <div className="flex-1 grid grid-cols-12 gap-4 min-h-0 overflow-hidden">
        {/* Left Item Grid */}
        <div className="col-span-8 overflow-y-auto pr-1 space-y-2 custom-scrollbar">
          {items.length === 0 ? (
            <div className="p-8 text-center text-gray-500 font-mono text-xs border border-dashed border-purple-900/40 rounded-xl">
              No library items matched query "{searchQuery}".
            </div>
          ) : (
            items.map(item => {
              const isSelected = (activeItem?.id === item.id);
              return (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => {
                    setSampleDragData(e.dataTransfer, {
                      id: item.id,
                      name: item.name,
                      category: item.subgenre,
                      bpm: item.bpm,
                      kind: item.type === 'sample-kit' ? 'kit' : (item.type === 'midi-pattern' || item.type === 'midi-groove') ? 'groove' : 'synth',
                    });
                  }}
                  onClick={() => setActiveItemId(item.id)}
                  className={`p-3 rounded-lg border transition-all cursor-grab active:cursor-grabbing flex items-center justify-between group ${
                    isSelected
                      ? 'bg-gradient-to-r from-cyan-950/40 to-purple-950/30 border-cyan-500/60 shadow-lg'
                      : 'bg-[#06050b]/80 border-purple-900/20 hover:border-purple-700/50 hover:bg-[#0b0a14]'
                  }`}
                >
                  <div className="flex items-center space-x-3 min-w-0 flex-1">
                    {/* Audition Play Button */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAuditionItem(item);
                      }}
                      className="w-7 h-7 rounded-full bg-cyan-900/40 hover:bg-cyan-500 hover:text-black text-cyan-300 border border-cyan-700/50 flex items-center justify-center transition-all flex-shrink-0 active:scale-95"
                      title="Audition Preview Sound"
                    >
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center space-x-2">
                        <span className="font-bold text-xs text-white truncate font-mono">
                          {item.name}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-purple-950 text-purple-300 border border-purple-800/40">
                          {item.subgenre.toUpperCase()}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-400 font-mono truncate mt-0.5">
                        {item.description}
                      </p>
                    </div>
                  </div>

                  {/* Right Tags & Favorite */}
                  <div className="flex items-center space-x-2 ml-3 flex-shrink-0">
                    <div className="hidden sm:flex items-center space-x-1">
                      {item.tags.slice(0, 2).map(tag => (
                        <span key={tag} className="text-[9px] font-mono text-gray-500 bg-black/50 px-1.5 py-0.5 rounded border border-gray-800">
                          #{tag}
                        </span>
                      ))}
                    </div>

                    <button
                      onClick={(e) => handleToggleFav(e, item.id)}
                      className="p-1 text-gray-600 hover:text-amber-400 transition-colors"
                      title="Favorite preset"
                    >
                      <Star className={`w-3.5 h-3.5 ${item.favorite ? 'fill-amber-400 text-amber-400' : ''}`} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right Inspector & One-Click Load Card */}
        <div className="col-span-4 bg-[#05040a] rounded-lg border border-purple-900/40 p-4 flex flex-col justify-between overflow-y-auto custom-scrollbar">
          {activeItem ? (
            <div className="space-y-4">
              <div>
                <span className="text-[10px] font-mono text-cyan-400 uppercase tracking-widest block mb-1">
                  PRESET INSPECTOR
                </span>
                <h3 className="text-sm font-black text-white font-mono leading-tight">
                  {activeItem.name}
                </h3>
                <p className="text-xs text-gray-400 font-mono mt-2 leading-relaxed">
                  {activeItem.description}
                </p>
              </div>

              {/* Metadata Badges */}
              <div className="space-y-2 text-xs font-mono border-t border-b border-purple-950 py-3">
                <div className="flex justify-between text-gray-400">
                  <span>Type:</span>
                  <span className="text-purple-300 uppercase font-bold">{activeItem.type.replace('-', ' ')}</span>
                </div>
                <div className="flex justify-between text-gray-400">
                  <span>Subgenre:</span>
                  <span className="text-emerald-400 capitalize">{activeItem.subgenre}</span>
                </div>
                <div className="flex justify-between text-gray-400">
                  <span>Author:</span>
                  <span className="text-gray-300">{activeItem.author}</span>
                </div>
                {activeItem.midiPayload && (
                  <div className="flex justify-between text-gray-400">
                    <span>Notes Count:</span>
                    <span className="text-cyan-300 font-bold">{activeItem.midiPayload.notes.length} notes (Ch {activeItem.midiPayload.channel})</span>
                  </div>
                )}
              </div>

              {/* Tags Cloud */}
              <div>
                <span className="text-[10px] font-mono text-gray-500 uppercase block mb-1.5">Tags:</span>
                <div className="flex flex-wrap gap-1">
                  {activeItem.tags.map(t => (
                    <span key={t} className="text-[10px] font-mono text-purple-300 bg-purple-950/70 border border-purple-800/40 px-2 py-0.5 rounded">
                      #{t}
                    </span>
                  ))}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2 pt-2">
                <button
                  onClick={() => handleAuditionItem(activeItem)}
                  className="w-full py-2 bg-[#0e0c18] hover:bg-cyan-950/60 text-cyan-300 border border-cyan-800/40 rounded-lg text-xs font-mono font-bold flex items-center justify-center space-x-2 transition-all active:scale-95"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Audition Sound</span>
                </button>

                <button
                  onClick={() => handleLoadItem(activeItem)}
                  className="w-full py-2.5 bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-black font-extrabold rounded-lg text-xs font-mono uppercase tracking-wider flex items-center justify-center space-x-2 transition-all shadow-lg shadow-emerald-950 active:scale-95"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>
                    {activeItem.type === 'sample-kit' ? 'Load Kit to Sampler' :
                     activeItem.type === 'synth-preset' ? 'Load to Synth Lab' :
                     'Inject to Arrange Grid'}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="text-center text-gray-500 font-mono text-xs my-auto">
              Select an item to view parameters and inject into DAW.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
