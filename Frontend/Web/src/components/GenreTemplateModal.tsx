import React, { useState } from 'react';
import { DetachableModalFrame } from './windows/DetachableModalFrame';
import { GenreTemplateEngine, GenreTemplate } from '../core/GenreTemplateEngine';
import { Sparkles, Layers, Sliders, Play, Check, Flame, Disc, Music, Zap, Clock } from 'lucide-react';

interface GenreTemplateModalProps {
  onLoadTemplate: (template: GenreTemplate) => void;
  onClose: () => void;
}

export const GenreTemplateModal: React.FC<GenreTemplateModalProps> = ({ onLoadTemplate, onClose }) => {
  const templates = GenreTemplateEngine.TEMPLATES;
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(templates[0].id);

  const filteredTemplates = selectedCategory === 'ALL'
    ? templates
    : templates.filter(t => t.category === selectedCategory);

  const activeTemplate = templates.find(t => t.id === selectedTemplateId) || filteredTemplates[0] || templates[0];

  return (
    <DetachableModalFrame id="genre-templates" title="Full-Song DNB Genre Templates" icon="🎼" isOpen={true} onClose={onClose} defaultWidth={900} defaultHeight={640} zIndex={9630}>
      <div className="bg-[#0b0a12] w-full p-6 flex flex-col space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-purple-950 pb-4">
          <div className="flex items-center space-x-3">
            <div className="w-3.5 h-3.5 rounded-full bg-emerald-400 shadow-[0_0_12px_#10b981] animate-pulse" />
            <div>
              <h2 className="text-base font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-purple-300 to-cyan-300 uppercase">
                FULL-SONG DNB GENRE TEMPLATES SUITE
              </h2>
              <p className="text-xs text-gray-400 font-mono">
                Full 8-Track Stems • Dynamic Arrangement Sections • Drum Kit & Mix Routing Injection
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white px-2.5 py-1 rounded hover:bg-white/10 transition-colors font-mono"
          >
            ✕
          </button>
        </div>

        {/* Category Tabs Filter */}
        <div className="flex items-center space-x-2 overflow-x-auto pb-1 custom-scrollbar">
          {(['ALL', 'DNB & Jungle', 'House & Techno', 'Trance', 'Street & Urban', 'Jazz & Bass'] as const).map(cat => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition-all border ${
                selectedCategory === cat
                  ? 'bg-gradient-to-r from-purple-600 to-emerald-500 text-black border-emerald-400 shadow-md font-black'
                  : 'bg-[#100b21] text-gray-400 border-purple-950 hover:text-white hover:bg-purple-950/40'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Templates Grid Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 max-h-56 overflow-y-auto custom-scrollbar p-1">
          {filteredTemplates.map(tpl => {
            const isSelected = (tpl.id === selectedTemplateId);
            return (
              <div
                key={tpl.id}
                onClick={() => setSelectedTemplateId(tpl.id)}
                className={`p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                  isSelected
                    ? 'bg-gradient-to-b from-purple-950/60 to-black border-emerald-500 shadow-lg shadow-emerald-950/40'
                    : 'bg-[#06050b] border-purple-950/60 hover:border-purple-800/60'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800/40 uppercase font-bold">
                      {tpl.bpm} BPM
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400 stroke-[3]" />}
                  </div>
                  <h3 className="text-xs font-bold text-white font-mono leading-tight">
                    {tpl.name}
                  </h3>
                </div>

                <div className="mt-3 pt-2 border-t border-purple-950/40 text-[10px] text-gray-500 font-mono">
                  Scale: <span className="text-emerald-400 font-bold capitalize">{tpl.scale}</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Selected Template Deep Inspector */}
        <div className="bg-[#05040a] rounded-xl border border-purple-900/40 p-4 space-y-4">
          <div>
            <span className="text-[10px] font-mono text-cyan-400 uppercase tracking-widest block mb-1">
              ARRANGEMENT STRUCTURE & MIX SPECIFICATIONS
            </span>
            <p className="text-xs text-gray-300 font-mono leading-relaxed">
              {activeTemplate.description}
            </p>
          </div>

          {/* Song Section Timeline Visualization */}
          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px] font-mono text-gray-400">
              <span className="flex items-center space-x-1">
                <Clock className="w-3.5 h-3.5 text-purple-400" />
                <span>Section Markers ({activeTemplate.sections.length} Parts):</span>
              </span>
              <span className="text-emerald-400 font-bold">
                Total Length: {activeTemplate.sections.reduce((acc, s) => acc + s.bars, 0)} Bars (~3:30 min)
              </span>
            </div>

            {/* Visual Colored Bar Strip */}
            <div className="h-7 w-full bg-black rounded-lg border border-purple-950 flex overflow-hidden">
              {activeTemplate.sections.map((s, idx) => {
                const totalBars = activeTemplate.sections.reduce((acc, cur) => acc + cur.bars, 0);
                const widthPercent = (s.bars / totalBars) * 100;
                return (
                  <div
                    key={s.name}
                    className="h-full flex items-center justify-center text-[9px] font-mono font-bold text-black border-r border-black/40 px-1 truncate hover:brightness-125 transition-all select-none"
                    style={{ width: `${widthPercent}%`, backgroundColor: s.color }}
                    title={`${s.name} (${s.bars} Bars, from Bar ${s.startBar + 1})`}
                  >
                    {s.name}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mix & Mastering Settings Preview */}
          <div className="grid grid-cols-4 gap-2 pt-1 text-xs font-mono">
            <div className="bg-black/50 p-2 rounded border border-gray-900">
              <span className="text-gray-500 block text-[10px]">Drum Bus Drive:</span>
              <span className="text-emerald-400 font-bold">{Math.round(activeTemplate.mixSettings.drumBusDrive * 100)}%</span>
            </div>
            <div className="bg-black/50 p-2 rounded border border-gray-900">
              <span className="text-gray-500 block text-[10px]">AUX 1 Crush:</span>
              <span className="text-purple-400 font-bold">{Math.round(activeTemplate.mixSettings.aux1Crush * 100)}%</span>
            </div>
            <div className="bg-black/50 p-2 rounded border border-gray-900">
              <span className="text-gray-500 block text-[10px]">AUX 2 Reverb:</span>
              <span className="text-cyan-400 font-bold">{Math.round(activeTemplate.mixSettings.aux2Reverb * 100)}%</span>
            </div>
            <div className="bg-black/50 p-2 rounded border border-gray-900">
              <span className="text-gray-500 block text-[10px]">Master Loudness:</span>
              <span className="text-amber-400 font-bold">{Math.round(activeTemplate.mixSettings.masterLoudness * 100)}%</span>
            </div>
          </div>
        </div>

        {/* Modal Bottom Actions */}
        <div className="flex items-center justify-end space-x-3 pt-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-mono text-gray-400 hover:text-white transition-colors"
          >
            Cancel
          </button>

          <button
            onClick={() => {
              onLoadTemplate(activeTemplate);
              onClose();
            }}
            className="px-6 py-2.5 bg-gradient-to-r from-emerald-600 via-purple-600 to-cyan-600 hover:brightness-110 text-white font-extrabold rounded-lg text-xs font-mono uppercase tracking-wider flex items-center space-x-2 transition-all shadow-xl shadow-purple-950 active:scale-95"
          >
            <Sparkles className="w-4 h-4 text-emerald-300" />
            <span>Generate & Load Full Template</span>
          </button>
        </div>
      </div>
    </DetachableModalFrame>
  );
};
