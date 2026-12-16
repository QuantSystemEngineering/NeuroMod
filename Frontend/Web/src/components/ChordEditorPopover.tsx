import React from 'react';
import { HarmonicContainer, ChordQuality, ScaleMode } from '../core/SymbolicHarmonicEngine';
import { X, Check, Sparkles, Music } from 'lucide-react';

interface ChordEditorPopoverProps {
  container: HarmonicContainer | null;
  onUpdate: (containerId: string, updates: Partial<HarmonicContainer>) => void;
  onClose: () => void;
}

const ROOT_KEYS = [
  { name: 'C', value: 0 },
  { name: 'C#', value: 1 },
  { name: 'D', value: 2 },
  { name: 'D#', value: 3 },
  { name: 'E', value: 4 },
  { name: 'F', value: 5 },
  { name: 'F#', value: 6 },
  { name: 'G', value: 7 },
  { name: 'G#', value: 8 },
  { name: 'A', value: 9 },
  { name: 'A#', value: 10 },
  { name: 'B', value: 11 },
];

const QUALITIES: { label: string; value: ChordQuality; color: string }[] = [
  { label: 'm9 (Dark Liquid / Neuro)', value: 'm9', color: '#10b981' },
  { label: 'm7 (Deep Roller)', value: 'm7', color: '#06b6d4' },
  { label: 'maj7 (Soulful DNB)', value: 'maj7', color: '#8b5cf6' },
  { label: 'dom7 (Blues / Tension)', value: 'dom7', color: '#f59e0b' },
  { label: 'sus4 (Suspended Tension)', value: 'sus4', color: '#ec4899' },
  { label: 'dim7 (Dark Dissonance)', value: 'dim7', color: '#ef4444' },
  { label: 'm11 (Lush Atmosphere)', value: 'm11', color: '#6366f1' }
];

const SCALES: { label: string; value: ScaleMode }[] = [
  { label: 'Dorian (Soulful Liquid)', value: 'dorian' },
  { label: 'Phrygian (Dark Neuro Menace)', value: 'phrygian' },
  { label: 'Aeolian (Natural Minor)', value: 'aeolian' },
  { label: 'Harmonic Minor (Aggressive Tech)', value: 'harmonic-minor' },
  { label: 'Melodic Minor (Jazz Fusion)', value: 'melodic-minor' }
];

export const ChordEditorPopover: React.FC<ChordEditorPopoverProps> = ({
  container,
  onUpdate,
  onClose
}) => {
  if (!container) return null;

  const currentRootName = ROOT_KEYS.find(k => k.value === container.rootKey)?.name || 'C';

  const handleRootChange = (newRoot: number) => {
    const rootName = ROOT_KEYS.find(k => k.value === newRoot)?.name || 'C';
    onUpdate(container.id, {
      rootKey: newRoot,
      name: `${rootName}${container.chordQuality}`
    });
  };

  const handleQualityChange = (newQuality: ChordQuality, newColor: string) => {
    onUpdate(container.id, {
      chordQuality: newQuality,
      color: newColor,
      name: `${currentRootName}${newQuality}`
    });
  };

  const handleScaleChange = (newScale: ScaleMode) => {
    onUpdate(container.id, {
      scaleMode: newScale
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#0e0c18] border border-cyan-500/50 rounded-2xl p-5 w-[420px] shadow-2xl space-y-4 font-sans text-xs text-gray-200 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-gray-800">
          <div className="flex items-center space-x-2">
            <span className="w-3 h-3 rounded-full" style={{ backgroundColor: container.color }} />
            <span className="font-mono font-bold text-sm text-white">
              Edit Harmony: {container.name}
            </span>
            <span className="text-[10px] font-mono text-cyan-400">
              (Bars {container.startBar + 1}-{container.startBar + container.lengthBars})
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-gray-400 hover:text-white hover:bg-gray-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Root Key Grid */}
        <div className="space-y-1.5">
          <label className="text-[10px] uppercase font-bold text-gray-400 block font-mono">
            Root Key
          </label>
          <div className="grid grid-cols-6 gap-1.5 font-mono text-xs">
            {ROOT_KEYS.map(k => (
              <button
                key={k.name}
                onClick={() => handleRootChange(k.value)}
                className={`py-1.5 rounded transition font-bold ${
                  container.rootKey === k.value
                    ? 'bg-cyan-500 text-black shadow-lg shadow-cyan-950'
                    : 'bg-gray-900 text-gray-300 hover:bg-gray-800 hover:text-cyan-300 border border-gray-800'
                }`}
              >
                {k.name}
              </button>
            ))}
          </div>
        </div>

        {/* Chord Quality */}
        <div className="space-y-1.5">
          <label className="text-[10px] uppercase font-bold text-gray-400 block font-mono">
            Chord Quality
          </label>
          <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
            {QUALITIES.map(q => (
              <button
                key={q.value}
                onClick={() => handleQualityChange(q.value, q.color)}
                className={`px-2.5 py-1.5 rounded text-left transition border truncate flex items-center justify-between ${
                  container.chordQuality === q.value
                    ? 'border-white font-bold text-white shadow-md'
                    : 'bg-gray-900/60 border-gray-800 text-gray-400 hover:text-white hover:border-gray-700'
                }`}
                style={{
                  backgroundColor: container.chordQuality === q.value ? `${q.color}40` : undefined,
                  borderColor: container.chordQuality === q.value ? q.color : undefined
                }}
              >
                <span className="truncate">{q.label}</span>
                {container.chordQuality === q.value && <Check className="w-3 h-3 flex-shrink-0 ml-1 text-white" />}
              </button>
            ))}
          </div>
        </div>

        {/* Scale Mode */}
        <div className="space-y-1.5">
          <label className="text-[10px] uppercase font-bold text-gray-400 block font-mono">
            Scale Mode (Synfire Pitch Vector Space)
          </label>
          <select
            value={container.scaleMode}
            onChange={(e) => handleScaleChange(e.target.value as ScaleMode)}
            className="w-full bg-gray-900 border border-gray-800 rounded px-2.5 py-1.5 text-xs text-purple-300 font-mono outline-none focus:border-purple-400"
          >
            {SCALES.map(s => (
              <option key={s.value} value={s.value} className="bg-gray-950 text-gray-200">
                {s.label}
              </option>
            ))}
          </select>
        </div>

        {/* Live Re-Harmonization Notification */}
        <div className="p-2.5 rounded-xl bg-purple-950/40 border border-purple-800/40 text-[10px] text-purple-300 flex items-center space-x-2">
          <Sparkles className="w-4 h-4 text-purple-400 flex-shrink-0" />
          <span>
            Synfire Real-time Ripple: Any Figure-linked clips on track lanes intersecting this chord will automatically re-voice instantly!
          </span>
        </div>

        {/* Footer Done */}
        <button
          onClick={onClose}
          className="w-full py-2 bg-gradient-to-r from-cyan-600 to-purple-600 hover:from-cyan-500 hover:to-purple-500 text-white font-bold rounded-xl transition shadow-lg text-xs"
        >
          Apply & Re-Harmonize
        </button>
      </div>
    </div>
  );
};

