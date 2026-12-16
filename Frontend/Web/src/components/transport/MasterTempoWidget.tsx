import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ChevronDown, Plus, Minus, Activity } from 'lucide-react';

interface MasterTempoWidgetProps {
  tempo: number;
  onTempoChange: (newTempo: number) => void;
  compact?: boolean;
}

const DNB_TEMPO_PRESETS = [
  { label: '174 BPM • Neurofunk / Mainframe', bpm: 174 },
  { label: '172 BPM • Deep / Minimal / Tech', bpm: 172 },
  { label: '175 BPM • Dancefloor / Jump Up', bpm: 175 },
  { label: '170 BPM • Liquid / Soulful', bpm: 170 },
  { label: '160 BPM • Jungle / Halftime', bpm: 160 },
  { label: '140 BPM • Dubstep / Halftime Grime', bpm: 140 },
  { label: '130 BPM • Breakbeat / Garage', bpm: 130 },
  { label: '87 BPM • Half-speed DNB Groove', bpm: 87 }
];

export const MasterTempoWidget: React.FC<MasterTempoWidgetProps> = ({
  tempo,
  onTempoChange,
  compact = false
}) => {
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [inputValue, setInputValue] = useState<string>(tempo.toString());
  const [showPresets, setShowPresets] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartY = useRef<number>(0);
  const dragStartBpm = useRef<number>(tempo);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Tap tempo state
  const tapTimes = useRef<number[]>([]);
  const tapTimeout = useRef<number | null>(null);

  useEffect(() => {
    setInputValue(tempo.toString());
  }, [tempo]);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  // Click outside to close dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowPresets(false);
      }
    };
    if (showPresets) {
      window.addEventListener('mousedown', handleClickOutside);
      return () => window.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showPresets]);

  const commitTempo = useCallback((raw: number) => {
    const clamped = Math.max(60, Math.min(240, Math.round(raw * 10) / 10));
    onTempoChange(clamped);
    setInputValue(clamped.toString());
    setIsEditing(false);
  }, [onTempoChange]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const parsed = parseFloat(inputValue);
      if (!isNaN(parsed)) {
        commitTempo(parsed);
      } else {
        setIsEditing(false);
        setInputValue(tempo.toString());
      }
    } else if (e.key === 'Escape') {
      setIsEditing(false);
      setInputValue(tempo.toString());
    }
  };

  // Mouse Drag / Scrubbing to adjust tempo
  const handleMouseDown = (e: React.MouseEvent) => {
    if (isEditing || e.button !== 0) return;
    setIsDragging(true);
    dragStartY.current = e.clientY;
    dragStartBpm.current = tempo;

    const onMouseMove = (mv: MouseEvent) => {
      const deltaY = dragStartY.current - mv.clientY;
      const step = mv.shiftKey ? 0.1 : 1.0;
      const deltaBpm = Math.round((deltaY / 3) * 10) / 10 * step;
      const nextBpm = Math.max(60, Math.min(240, Math.round((dragStartBpm.current + deltaBpm) * 10) / 10));
      onTempoChange(nextBpm);
    };

    const onMouseUp = () => {
      setIsDragging(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Tap tempo handler
  const handleTapTempo = () => {
    const now = Date.now();
    if (tapTimeout.current) {
      window.clearTimeout(tapTimeout.current);
    }

    // Reset if last tap was more than 2 seconds ago
    if (tapTimes.current.length > 0 && now - tapTimes.current[tapTimes.current.length - 1] > 2000) {
      tapTimes.current = [];
    }

    tapTimes.current.push(now);

    // Keep up to 5 taps
    if (tapTimes.current.length > 5) {
      tapTimes.current.shift();
    }

    if (tapTimes.current.length >= 2) {
      const intervals: number[] = [];
      for (let i = 1; i < tapTimes.current.length; i++) {
        intervals.push(tapTimes.current[i] - tapTimes.current[i - 1]);
      }
      const avgMs = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      if (avgMs > 0) {
        const calculatedBpm = Math.round((60000 / avgMs) * 10) / 10;
        commitTempo(calculatedBpm);
      }
    }

    tapTimeout.current = window.setTimeout(() => {
      tapTimes.current = [];
    }, 2000);
  };

  return (
    <div className="relative inline-flex items-center select-none font-mono" ref={dropdownRef}>
      {/* Tempo Box */}
      <div
        className={`flex items-center space-x-1.5 px-2.5 py-1 bg-[#09080e] rounded-lg border transition-all ${
          isDragging
            ? 'border-cyan-400 bg-cyan-950/40 shadow-md shadow-cyan-950/60 ring-1 ring-cyan-400 cursor-ns-resize'
            : 'border-purple-900/60 hover:border-purple-600 cursor-pointer shadow-inner'
        }`}
        title="Double-click to type BPM • Click & drag up/down to scrub tempo • Click arrow for DNB presets"
        onMouseDown={handleMouseDown}
        onDoubleClick={() => setIsEditing(true)}
      >
        <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">BPM:</span>

        {isEditing ? (
          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={() => {
              const parsed = parseFloat(inputValue);
              if (!isNaN(parsed)) commitTempo(parsed);
              else setIsEditing(false);
            }}
            className="w-12 bg-black text-cyan-300 font-black text-xs px-1 py-0.5 rounded border border-cyan-500 outline-none text-center"
          />
        ) : (
          <span className="text-cyan-300 font-black text-xs tracking-wide min-w-[34px] text-center">
            {tempo}
          </span>
        )}

        {/* Stepper buttons */}
        {!compact && (
          <div className="flex flex-col ml-1">
            <button
              onClick={(e) => {
                e.stopPropagation();
                commitTempo(tempo + (e.shiftKey ? 0.1 : 1));
              }}
              className="text-gray-400 hover:text-cyan-300 p-0.5 hover:bg-cyan-950/50 rounded transition-colors"
              title="Increase BPM (+1, Shift+Click for +0.1)"
            >
              <Plus className="w-2.5 h-2.5" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                commitTempo(tempo - (e.shiftKey ? 0.1 : 1));
              }}
              className="text-gray-400 hover:text-cyan-300 p-0.5 hover:bg-cyan-950/50 rounded transition-colors"
              title="Decrease BPM (-1, Shift+Click for -0.1)"
            >
              <Minus className="w-2.5 h-2.5" />
            </button>
          </div>
        )}

        {/* Dropdown toggle arrow */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            setShowPresets(p => !p);
          }}
          className="p-1 text-gray-500 hover:text-cyan-300 hover:bg-gray-800 rounded transition-colors"
          title="Select DNB tempo preset"
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>

      {/* Tap Tempo Button */}
      {!compact && (
        <button
          onClick={handleTapTempo}
          className="ml-1.5 px-2 py-1 bg-[#120f24] hover:bg-cyan-950/70 border border-purple-900/40 hover:border-cyan-500/60 rounded text-[10px] font-bold text-gray-400 hover:text-cyan-300 transition-all active:scale-95 shadow-sm"
          title="Tap Tempo: Click repeatedly to set tempo"
        >
          TAP
        </button>
      )}

      {/* DNB Landmarks Presets Dropdown */}
      {showPresets && (
        <div className="absolute top-full left-0 mt-1 w-64 bg-[#0d0b1a] border border-cyan-800/80 rounded-lg shadow-2xl p-1.5 z-50 flex flex-col space-y-1">
          <div className="text-[9px] font-bold text-gray-400 px-2 py-0.5 border-b border-gray-800 flex items-center justify-between">
            <span>DNB TEMPO PRESETS</span>
            <Activity className="w-3 h-3 text-cyan-400" />
          </div>
          {DNB_TEMPO_PRESETS.map((preset) => (
            <button
              key={preset.bpm}
              onClick={() => {
                commitTempo(preset.bpm);
                setShowPresets(false);
              }}
              className={`w-full text-left px-2 py-1.5 rounded text-xs transition-colors flex items-center justify-between ${
                tempo === preset.bpm
                  ? 'bg-cyan-950/90 text-cyan-200 font-bold border border-cyan-700/60'
                  : 'text-gray-300 hover:bg-gray-800/80 hover:text-white'
              }`}
            >
              <span>{preset.label}</span>
              <span className="text-[10px] text-gray-500 font-mono font-bold">{preset.bpm}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

