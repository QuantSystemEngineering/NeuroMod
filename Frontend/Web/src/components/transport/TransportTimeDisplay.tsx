import React from 'react';
import { usePlayheadBeats } from '../../services/PlayheadStore';

export const TransportTimeDisplay: React.FC<{ tempo: number }> = React.memo(({ tempo }) => {
  const currentBeats = usePlayheadBeats();
  const safeTempo = tempo > 0 ? tempo : 174;
  const totalSeconds = (currentBeats / safeTempo) * 60;
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  const ms = Math.floor((totalSeconds % 1) * 100);

  return (
    <div className="flex items-center space-x-2 px-2.5 py-0.5 bg-[#09080e] rounded-lg border border-purple-900/60 font-mono shadow-inner select-none">
      <div className="flex items-center space-x-1 text-xs">
        <span className="text-gray-500 text-[10px] font-bold">BAR:</span>
        <span className="font-extrabold text-emerald-400 min-w-[50px] tracking-wide">
          {String(Math.floor(currentBeats / 4) + 1).padStart(3, '0')}.
          {String(Math.floor(currentBeats % 4) + 1)}.
          {String(Math.floor((currentBeats * 4) % 4) + 1)}
        </span>
      </div>

      <div className="h-3.5 w-px bg-purple-900/50" />

      <div className="flex items-center space-x-1 text-xs">
        <span className="text-gray-500 text-[10px] font-bold">TIME:</span>
        <span className="font-bold text-purple-300 min-w-[52px]">
          {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}.{String(ms).padStart(2, '0')}
        </span>
      </div>
    </div>
  );
});

TransportTimeDisplay.displayName = 'TransportTimeDisplay';
