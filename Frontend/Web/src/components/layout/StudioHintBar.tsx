import React, { useEffect, useState } from 'react';
import { UiHint, uiHintService } from '../../services/UiHintService';

const IDLE_SHORTCUTS: Array<{ key: string; label: string }> = [
  { key: 'Space', label: 'Play / Pause' },
  { key: 'Ctrl+M', label: 'MIDI Learn Mode' },
  { key: 'Ctrl+K', label: 'Command Palette' },
  { key: 'Ctrl / Alt + Wheel', label: 'H / V Zoom' },
  { key: 'Middle-Drag', label: 'Pan Grid' },
  { key: 'Double-Click', label: 'Reset Parameter' },
  { key: 'Ctrl+Z', label: 'Undo' },
];

/**
 * UX-P10-002: Persistent 24px Ableton-style Contextual Info & Shortcut Bar
 */
export const StudioHintBar: React.FC = () => {
  const [hint, setHint] = useState<UiHint | null>(() => uiHintService.getHint());

  useEffect(() => {
    return uiHintService.subscribe(setHint);
  }, []);

  return (
    <div
      data-testid="studio-hint-bar"
      className="h-6 px-3 bg-[#080910] border-t border-slate-800/90 flex items-center justify-between text-[11px] text-slate-300 select-none flex-shrink-0 overflow-hidden"
    >
      {hint ? (
        <div className="flex items-center gap-2 min-w-0 truncate">
          <span className="px-1.5 py-0.2 rounded bg-cyan-950/80 border border-cyan-500/40 text-cyan-300 font-semibold text-[10px] flex-shrink-0">
            {hint.title}
          </span>
          <span className="text-slate-300 truncate">{hint.description}</span>
          {hint.shortcut && (
            <span className="ml-2 px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700 text-emerald-300 font-mono text-[10px] flex-shrink-0">
              {hint.shortcut}
            </span>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-3 overflow-x-auto no-scrollbar">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex-shrink-0">
            Studio Tips:
          </span>
          {IDLE_SHORTCUTS.map((s) => (
            <span key={s.key} className="flex items-center gap-1 flex-shrink-0 text-[10px] text-slate-400">
              <kbd className="px-1 py-0.2 rounded bg-slate-900 border border-slate-700/80 text-slate-200 font-mono text-[9px]">
                {s.key}
              </kbd>
              <span>{s.label}</span>
            </span>
          ))}
        </div>
      )}

      <span className="hidden md:inline-block text-[10px] font-mono text-slate-500 flex-shrink-0 ml-3">
        NeuroMod GDAW • GPLv3 Living Instrument
      </span>
    </div>
  );
};
