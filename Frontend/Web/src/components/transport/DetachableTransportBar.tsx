import React, { useEffect, useState } from 'react';
import { Play, Pause, Square, RotateCcw, Repeat } from 'lucide-react';
import { midiEngine } from '../../core/MidiEngine';
import { TransportTimeDisplay } from './TransportTimeDisplay';
import { DetachableModalFrame } from '../windows/DetachableModalFrame';

interface DetachableTransportBarProps {
  isOpen: boolean;
  onClose: () => void;
  isPlaying: boolean;
  tempo: number;
  onTempoChange: (nextBpm: number) => void;
  onLog?: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

/**
 * UX-P8-005: Detachable, Floating & 2nd-Monitor OS Transport Bar
 * Stays 100% synchronized with midiEngine transport & loop state while floating
 * over the DAW or popped out onto a secondary monitor.
 */
export const DetachableTransportBar: React.FC<DetachableTransportBarProps> = ({
  isOpen,
  onClose,
  isPlaying,
  tempo,
  onTempoChange,
  onLog,
}) => {
  const [loopState, setLoopState] = useState(() => {
    const ts = midiEngine.getTransportState();
    return {
      enabled: ts.loopEnabled,
      start: ts.loopStart ?? 0,
      end: ts.loopEnd ?? 16,
    };
  });

  useEffect(() => {
    const unsub = midiEngine.subscribe('transport-change', (e: { data?: { loopEnabled?: boolean; loopStart?: number; loopEnd?: number } }) => {
      if (e?.data) {
        setLoopState({
          enabled: Boolean(e.data.loopEnabled),
          start: e.data.loopStart ?? 0,
          end: e.data.loopEnd ?? 16,
        });
      }
    });
    return () => unsub();
  }, []);

  return (
    <DetachableModalFrame
      id="detached-transport"
      title="NeuroMod Transport Bar"
      icon="⏯️"
      isOpen={isOpen}
      onClose={onClose}
      defaultWidth={640}
      defaultHeight={116}
      zIndex={9800}
      initialMode="floating"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 bg-[#090a12] text-slate-100 font-mono text-xs h-full">
        {/* Core Playback Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              midiEngine.setTime(0);
              onLog?.('⏪ Rewound to Bar 1.1');
            }}
            className="p-2 rounded-lg bg-slate-900 hover:bg-purple-950 text-slate-300 hover:text-purple-200 border border-slate-700"
            title="Rewind to Start (Return)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (isPlaying) {
                midiEngine.pause();
                onLog?.('⏸️ Playback Paused');
              } else {
                midiEngine.play();
                onLog?.(`▶️ Playback Started (${tempo} BPM)`);
              }
            }}
            className={`px-3.5 py-1.5 rounded-lg font-black uppercase tracking-wider flex items-center gap-1.5 ${
              isPlaying
                ? 'bg-amber-500 hover:bg-amber-400 text-black'
                : 'bg-emerald-500 hover:bg-emerald-400 text-black'
            }`}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{isPlaying ? 'PAUSE' : 'PLAY'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              midiEngine.stop();
              onLog?.('⏹️ Playback Stopped');
            }}
            className="p-2 rounded-lg bg-slate-900 hover:bg-rose-950 text-slate-300 hover:text-rose-200 border border-slate-700"
            title="Stop Playback"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>

          <button
            type="button"
            onClick={() => midiEngine.setLoop(!loopState.enabled)}
            className={`px-2.5 py-1.5 rounded-lg border font-bold flex items-center gap-1 ${
              loopState.enabled
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
            title="Toggle Loop Playback"
          >
            <Repeat className="w-3.5 h-3.5" />
            <span>
              L {Math.floor(loopState.start / 4) + 1}–{Math.max(Math.floor(loopState.start / 4) + 1, Math.ceil(loopState.end / 4))}
            </span>
          </button>
        </div>

        {/* BPM & Live Position Readout */}
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1">
            <span className="text-[10px] text-slate-400">BPM</span>
            <input
              type="number"
              min={60}
              max={240}
              value={Math.round(tempo)}
              onChange={(e) => {
                const v = Math.max(60, Math.min(240, Number(e.target.value) || 174));
                onTempoChange(v);
              }}
              className="w-12 bg-transparent text-cyan-300 font-bold text-right outline-none"
            />
          </label>

          <TransportTimeDisplay tempo={tempo} />
        </div>
      </div>
    </DetachableModalFrame>
  );
};
