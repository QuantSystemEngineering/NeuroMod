import React, { useState, useEffect, useMemo } from 'react';
import { Search, Command, X, Keyboard } from 'lucide-react';
import { DetachableModalFrame } from './windows/DetachableModalFrame';

export interface CommandPaletteAction {
  id: string;
  label: string;
  category: 'Transport' | 'View' | 'Dock' | 'VST & Audio' | 'Export';
  shortcut?: string;
  run: () => void;
}

interface CommandPaletteModalProps {
  isOpen: boolean;
  initialShowShortcuts?: boolean;
  actions: CommandPaletteAction[];
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: 'Space', desc: 'Play / Pause Transport' },
  { keys: 'Ctrl + K', desc: 'Open Global Command Palette' },
  { keys: 'Shift + ?', desc: 'Toggle Keyboard Shortcut HUD' },
  { keys: 'Alt + 1', desc: 'Bottom Dock: Piano Roll' },
  { keys: 'Alt + 2', desc: 'Bottom Dock: Mixer' },
  { keys: 'Alt + 3', desc: 'Bottom Dock: Tracktion Engine Deck' },
  { keys: 'Alt + 4', desc: 'Bottom Dock: 8-Slot Live Looper' },
  { keys: 'Alt + I', desc: 'Toggle Left Track Inspector' },
  { keys: 'Ctrl + Z / Y', desc: 'Undo / Redo' },
];

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  initialShowShortcuts = false,
  actions,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [showShortcuts, setShowShortcuts] = useState(initialShowShortcuts);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIdx(0);
      setShowShortcuts(initialShowShortcuts);
    }
  }, [isOpen, initialShowShortcuts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.category.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!isOpen) return null;

  return (
    <DetachableModalFrame
      id="command-palette"
      title={showShortcuts ? 'Keyboard Shortcut HUD' : 'Command Palette (Ctrl+K)'}
      icon="⌘"
      isOpen={isOpen}
      onClose={onClose}
      defaultWidth={580}
      defaultHeight={460}
      zIndex={9850}
    >
      <div className="w-full h-full bg-[#0e111a] overflow-hidden font-mono text-xs text-gray-200 flex flex-col">
        <div className="px-3.5 py-2.5 bg-[#121622] border-b border-white/10 flex items-center gap-2">
          {showShortcuts ? (
            <Keyboard className="w-4 h-4 text-cyan-400 flex-shrink-0" />
          ) : (
            <Search className="w-4 h-4 text-cyan-400 flex-shrink-0" />
          )}
          {showShortcuts ? (
            <span className="flex-1 font-bold text-cyan-200 uppercase tracking-wider">
              Keyboard Shortcut HUD
            </span>
          ) : (
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') onClose();
                else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSelectedIdx((i) => Math.max(0, i - 1));
                } else if (e.key === 'Enter' && filtered[selectedIdx]) {
                  e.preventDefault();
                  filtered[selectedIdx].run();
                  onClose();
                }
              }}
              placeholder="Type a command (e.g., Stems, VST, Mixer, Looper, Audio I/O)..."
              className="flex-1 bg-transparent outline-none text-white placeholder-gray-500 text-xs"
            />
          )}
          <button
            type="button"
            onClick={() => setShowShortcuts((v) => !v)}
            className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-gray-300 flex items-center gap-1"
            title="Switch between Command Palette and Shortcut HUD"
          >
            <Command className="w-3 h-3" />
            <span>{showShortcuts ? 'Commands' : 'Shortcuts'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white"
            aria-label="Close Command Palette"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {showShortcuts ? (
          <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[55vh] overflow-y-auto">
            {SHORTCUTS.map((s) => (
              <div
                key={s.keys}
                className="flex items-center justify-between px-2.5 py-2 rounded bg-[#141824] border border-white/10"
              >
                <span className="text-gray-300 text-[11px]">{s.desc}</span>
                <kbd className="px-1.5 py-0.5 rounded bg-black/60 border border-white/15 text-[10px] text-cyan-300 font-bold">
                  {s.keys}
                </kbd>
              </div>
            ))}
          </div>
        ) : (
          <div className="max-h-[55vh] overflow-y-auto py-1.5">
            {filtered.length === 0 ? (
              <div className="px-4 py-6 text-center text-gray-500">No matching commands.</div>
            ) : (
              filtered.map((action, idx) => (
                <button
                  key={action.id}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => {
                    action.run();
                    onClose();
                  }}
                  className={`w-full px-4 py-2 flex items-center justify-between text-left transition ${
                    idx === selectedIdx
                      ? 'bg-cyan-500/15 text-white border-l-2 border-cyan-400'
                      : 'text-gray-300 hover:bg-white/5 border-l-2 border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-white/5 text-gray-400 border border-white/10">
                      {action.category}
                    </span>
                    <span className="font-medium">{action.label}</span>
                  </div>
                  {action.shortcut && (
                    <kbd className="px-1.5 py-0.5 rounded bg-black/50 border border-white/10 text-[10px] text-gray-400">
                      {action.shortcut}
                    </kbd>
                  )}
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </DetachableModalFrame>
  );
};
