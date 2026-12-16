import React, { useState, useEffect, useRef, useCallback } from 'react';
import { TrackerEngine, TrackerRow, TrackerCell } from '../core/TrackerEngine';
import { MidiTrack } from '../core/MidiEngine';
import { dnbSampler } from '../audio/DnbSamplerEngine';
import { soundSynthesizer } from '../audio/DnbSoundSynthesizer';
import { Terminal, Play, Pause, RotateCcw, ArrowRight, Zap, Check, Sliders, ChevronDown } from 'lucide-react';
import { usePlayheadBeats } from '../services/PlayheadStore';

interface TrackerMatrixViewProps {
  tracks: MidiTrack[];
  currentTime?: number; // in beats
  isPlaying: boolean;
  bpm: number;
  onUpdateTracksFromTracker: (updatedTracks: MidiTrack[]) => void;
  onLog: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

export const TrackerMatrixView: React.FC<TrackerMatrixViewProps> = ({
  tracks,
  currentTime = 0,
  isPlaying,
  bpm,
  onUpdateTracksFromTracker,
  onLog
}) => {
  const storeBeats = usePlayheadBeats();
  const effectiveTime = currentTime > 0 ? currentTime : storeBeats;
  const [pattern, setPattern] = useState<TrackerRow[]>(() => TrackerEngine.midiTracksToPattern(tracks));
  const [baseOctave, setBaseOctave] = useState<number>(3);
  const [liveSync, setLiveSync] = useState<boolean>(true);
  const [activeCursor, setActiveCursor] = useState<{ row: number; track: number; col: 'note' | 'inst' | 'vel' | 'fx' }>({
    row: 0,
    track: 0,
    col: 'note'
  });

  const matrixContainerRef = useRef<HTMLDivElement | null>(null);
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;

  // Compute active line from playhead (1 beat = 4 16th tracker lines)
  const activeLine = Math.floor(effectiveTime * 4) % TrackerEngine.LINES_PER_PATTERN;

  // Auto-scroll matrix to follow active playhead line when playing
  useEffect(() => {
    if (isPlaying && matrixContainerRef.current) {
      const rowHeight = 22; // px
      const targetScroll = Math.max(0, activeLine * rowHeight - 160);
      matrixContainerRef.current.scrollTop = targetScroll;
    }
  }, [activeLine, isPlaying]);

  // Update matrix when tracks change outside
  useEffect(() => {
    setPattern(TrackerEngine.midiTracksToPattern(tracks));
  }, [tracks]);

  // Cell edit dispatcher (with instant live sync to MIDI clips & C++ engine when liveSync is ON)
  const updateCell = useCallback((rowIdx: number, trackIdx: number, updates: Partial<TrackerCell>) => {
    setPattern(prev => {
      const next = [...prev];
      const targetRow = { ...next[rowIdx] };
      const targetTracks = [...targetRow.tracks];
      targetTracks[trackIdx] = { ...targetTracks[trackIdx], ...updates };
      targetRow.tracks = targetTracks;
      next[rowIdx] = targetRow;
      if (liveSync) {
        const updatedTracks = TrackerEngine.patternToMidiTracks(next, tracksRef.current);
        queueMicrotask(() => onUpdateTracksFromTracker(updatedTracks));
      }
      return next;
    });
  }, [liveSync, onUpdateTracksFromTracker]);

  // Sync back to arrange timeline
  const handleSyncToArranger = () => {
    const updated = TrackerEngine.patternToMidiTracks(pattern, tracks);
    onUpdateTracksFromTracker(updated);
    onLog('⚡ Tracker Pattern Synced to Arranger Matrix & C++ JUCE Engine!', 'success');
  };

  // Keyboard navigation, QWERTY piano note entry, pitch transpose & hex velocity editing
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    const { row, track } = activeCursor;

    const QWERTY_NOTE_MAP: Record<string, number> = {
      z: 0, s: 1, x: 2, d: 3, c: 4, v: 5, g: 6, b: 7, h: 8, n: 9, j: 10, m: 11,
      q: 12, '2': 13, w: 14, '3': 15, e: 16, r: 17, '5': 18, t: 19, '6': 20, y: 21, '7': 22, u: 23,
    };

    if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const curNote = pattern[row]?.tracks[track]?.note;
      if (typeof curNote === 'number') {
        const nextPitch = Math.max(12, Math.min(108, curNote + (e.key === 'ArrowUp' ? 1 : -1)));
        updateCell(row, track, { note: nextPitch });
        const trk = tracksRef.current[track];
        if (trk) {
          if (trk.channel >= 10) dnbSampler.triggerNote(trk.channel, nextPitch, 0.8);
          else {
            const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
            soundSynthesizer.triggerPreviewNote(`${names[nextPitch % 12]}${Math.floor(nextPitch / 12) - 1}`, '8n', 0.8);
          }
        }
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveCursor(prev => ({ ...prev, row: Math.max(0, prev.row - 1) }));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveCursor(prev => ({ ...prev, row: Math.min(TrackerEngine.LINES_PER_PATTERN - 1, prev.row + 1) }));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveCursor(prev => ({ ...prev, track: Math.max(0, prev.track - 1) }));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveCursor(prev => ({ ...prev, track: Math.min(TrackerEngine.NUM_TRACKS - 1, prev.track + 1) }));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      updateCell(row, track, { note: null, instrument: null, velocity: null, effect: null });
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      const semi = QWERTY_NOTE_MAP[e.key.toLowerCase()];
      if (semi !== undefined) {
        e.preventDefault();
        const midiNote = Math.max(12, Math.min(108, (baseOctave + 1) * 12 + semi));
        updateCell(row, track, { note: midiNote, instrument: track + 1, velocity: 0x64 });
        const trk = tracksRef.current[track];
        if (trk) {
          if (trk.channel >= 10) dnbSampler.triggerNote(trk.channel, midiNote, 0.8);
          else {
            const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
            soundSynthesizer.triggerPreviewNote(`${names[midiNote % 12]}${Math.floor(midiNote / 12) - 1}`, '8n', 0.8);
          }
        }
        setActiveCursor(prev => ({ ...prev, row: Math.min(TrackerEngine.LINES_PER_PATTERN - 1, prev.row + 1) }));
      }
    }
  }, [activeCursor, baseOctave, pattern, updateCell]);

  return (
    <div
      className="bg-[#07060b] border border-emerald-900/40 rounded-xl p-4 shadow-2xl flex flex-col h-full space-y-3 select-none"
      onKeyDown={handleKeyDown}
      tabIndex={0}
    >
      {/* Tracker Top Bar */}
      <div className="flex items-center justify-between border-b border-emerald-950 pb-2.5 flex-shrink-0">
        <div className="flex items-center space-x-3">
          <Terminal className="w-4 h-4 text-emerald-400 animate-pulse" />
          <div>
            <h2 className="text-xs font-black tracking-widest text-emerald-400 font-mono uppercase">
              FAST TRACKER 64-ROW HEX MATRIX (RENOISE/POLYEND MODE)
            </h2>
            <p className="text-[10px] text-gray-500 font-mono">
              Keyboard Driven • Hex Velocity • Sub-Step Micro Retrigger • 16th-Note Grid
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          <div className="flex items-center space-x-1 bg-[#121622] border border-white/10 rounded px-2 py-1 text-[10px] font-mono text-gray-300">
            <span className="text-gray-400">OCT</span>
            <button
              type="button"
              onClick={() => setBaseOctave(o => Math.max(1, o - 1))}
              className="px-1 rounded hover:bg-white/10 text-cyan-300 font-bold"
            >-</button>
            <span className="text-cyan-200 font-bold w-3 text-center">{baseOctave}</span>
            <button
              type="button"
              onClick={() => setBaseOctave(o => Math.min(7, o + 1))}
              className="px-1 rounded hover:bg-white/10 text-cyan-300 font-bold"
            >+</button>
          </div>
          <button
            type="button"
            onClick={() => setLiveSync(v => !v)}
            className={`px-2 py-1 rounded border text-[10px] font-mono font-bold transition ${
              liveSync
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                : 'bg-[#121622] border-white/10 text-gray-400'
            }`}
            title="Live-sync Tracker note edits directly to Arranger MIDI clips & C++ engine"
          >
            {liveSync ? '● LIVE CLIP SYNC' : '○ MANUAL SYNC'}
          </button>
          <button
            onClick={handleSyncToArranger}
            className="px-3 py-1.5 bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-black font-extrabold rounded text-xs font-mono uppercase tracking-wider flex items-center space-x-1.5 transition-all shadow-md shadow-emerald-950 active:scale-95"
          >
            <Check className="w-3.5 h-3.5 stroke-[3]" />
            <span>Sync To Arrange Grid</span>
          </button>
        </div>
      </div>

      {/* Main Tracker Table Header (Track Names) */}
      <div className="grid grid-cols-12 gap-1 bg-[#0b0a12] border-b border-emerald-900/40 py-1.5 px-2 text-[11px] font-mono font-bold text-gray-300 flex-shrink-0">
        <div className="col-span-1 text-emerald-400">LINE</div>
        {tracks.slice(0, 8).map((t, idx) => (
          <div key={t.id || idx} className="col-span-1 truncate" style={{ color: t.color || '#10b981' }}>
            {idx + 1}.{t.name.split(' ')[0]}
          </div>
        ))}
      </div>

      {/* Scrolling Tracker Lines Container */}
      <div
        ref={matrixContainerRef}
        className="flex-1 overflow-y-auto overflow-x-hidden font-mono text-[11px] leading-tight custom-scrollbar bg-[#050408] rounded border border-emerald-950"
      >
        {pattern.map((row, rIdx) => {
          const isPlayheadLine = (rIdx === activeLine && isPlaying);
          const isBarStart = (rIdx % 16 === 0);
          const isBeatStart = (rIdx % 4 === 0);

          return (
            <div
              key={`row-${rIdx}`}
              className={`grid grid-cols-12 gap-1 px-2 py-0.5 border-b transition-colors ${
                isPlayheadLine
                  ? 'bg-cyan-500/20 border-cyan-400 text-white font-black'
                  : isBarStart
                  ? 'bg-emerald-950/20 border-emerald-900/60 text-emerald-200'
                  : isBeatStart
                  ? 'bg-white/[0.02] border-gray-900 text-gray-300'
                  : 'border-black/30 text-gray-500 hover:bg-white/[0.01]'
              }`}
            >
              {/* Line Index (Hex 00 to 3F) */}
              <div className={`col-span-1 font-bold ${isBarStart ? 'text-emerald-400' : 'text-gray-600'}`}>
                {TrackerEngine.formatHex(rIdx)}
              </div>

              {/* 8 Track Strips */}
              {row.tracks.slice(0, 8).map((cell, tIdx) => {
                const isSelectedCell = (activeCursor.row === rIdx && activeCursor.track === tIdx);
                const hasNote = cell.note !== null;

                return (
                  <div
                    key={`c-${rIdx}-${tIdx}`}
                    onClick={() => setActiveCursor({ row: rIdx, track: tIdx, col: 'note' })}
                    className={`col-span-1 flex items-center space-x-1 px-1 rounded transition-all cursor-pointer truncate ${
                      isSelectedCell
                        ? 'bg-cyan-900/80 text-cyan-200 border border-cyan-400'
                        : hasNote
                        ? 'text-cyan-300 font-bold'
                        : 'text-gray-700'
                    }`}
                  >
                    {/* Note Column */}
                    <span className={hasNote ? 'text-white' : 'text-gray-700'}>
                      {TrackerEngine.formatNote(cell.note)}
                    </span>
                    {/* Instrument Column */}
                    <span className="text-[9px] text-gray-500">
                      {TrackerEngine.formatInstrument(cell.instrument)}
                    </span>
                    {/* Velocity Hex */}
                    <span className="text-[9px] text-emerald-500">
                      {TrackerEngine.formatHex(cell.velocity)}
                    </span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Tracker Bottom Helper Bar */}
      <div className="flex items-center justify-between text-[11px] font-mono text-gray-500 pt-1 border-t border-emerald-950 flex-shrink-0">
        <div>
          Keys: <span className="text-gray-300">Arrows</span> Navigate • <span className="text-gray-300">Del/Backspace</span> Clear Cell • <span className="text-gray-300">Space</span> Play/Pause
        </div>
        <div className="text-emerald-400 font-bold">
          BPM: {bpm} • 16th Sub-Division • 64 Lines/Pattern
        </div>
      </div>
    </div>
  );
};
