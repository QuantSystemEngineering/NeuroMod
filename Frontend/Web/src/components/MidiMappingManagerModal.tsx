import React, { useEffect, useMemo, useState } from 'react';
import {
  MidiCurveType,
  MidiControlMode,
  MidiMapping,
  midiLearnService,
} from '../services/MidiLearnService';
import { DetachableModalFrame } from './windows/DetachableModalFrame';
import { toastService } from '../services/ToastService';

interface MidiMappingManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * MIDI-LEARN-003: Detachable Global MIDI Mapping Manager
 * Inspect, shape (Min/Max/Invert/Curve/Mode), test with a virtual CC fader,
 * and import/export open .nmmidi.json hardware controller presets.
 */
export const MidiMappingManagerModal: React.FC<MidiMappingManagerModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [mappings, setMappings] = useState<MidiMapping[]>(() => midiLearnService.getMappings());
  const [armed, setArmed] = useState<{ targetId: string; label: string; module: string } | null>(null);
  const [mapMode, setMapMode] = useState<boolean>(() => midiLearnService.isMapMode());
  const [search, setSearch] = useState<string>('');
  const [simCc, setSimCc] = useState<number>(74);
  const [simVal, setSimVal] = useState<number>(64);

  useEffect(() => {
    return midiLearnService.subscribe((nextMappings, nextArmed, nextMapMode) => {
      setMappings(nextMappings);
      setArmed(nextArmed);
      setMapMode(nextMapMode);
    });
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return mappings;
    return mappings.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        m.module.toLowerCase().includes(q) ||
        m.targetId.toLowerCase().includes(q) ||
        `cc${m.cc}`.includes(q)
    );
  }, [mappings, search]);

  const handleExport = () => {
    try {
      const json = midiLearnService.exportMappingsJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'neuromod-controller-map.nmmidi.json';
      a.click();
      URL.revokeObjectURL(url);
      toastService.success(`Exported ${mappings.length} MIDI mappings (.nmmidi.json)`);
    } catch {
      toastService.error('Failed to export MIDI mappings');
    }
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const count = midiLearnService.importMappingsJson(String(reader.result || ''));
        toastService.success(`Imported ${count} MIDI mappings from ${file.name}`);
      } catch {
        toastService.error('Invalid .nmmidi.json controller map');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <DetachableModalFrame
      id="midi-mapping-manager"
      title={`MIDI Learn & Controller Mappings (${mappings.length})`}
      icon="🎹"
      isOpen={isOpen}
      onClose={onClose}
      defaultWidth={860}
      defaultHeight={580}
      zIndex={9750}
    >
      <div className="p-4 bg-[#090a12] text-slate-100 font-mono text-xs space-y-3 h-full flex flex-col">
        {/* Top Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => midiLearnService.toggleMapMode()}
              className={`px-3 py-1 rounded border font-bold transition ${
                mapMode
                  ? 'bg-fuchsia-600 border-fuchsia-300 text-white shadow-[0_0_12px_rgba(217,70,239,0.5)]'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-fuchsia-500/60'
              }`}
            >
              {mapMode ? '🎹 MIDI MAP MODE: ON (Ctrl+M)' : '🎹 Enable MIDI Map Mode (Ctrl+M)'}
            </button>
            {armed && (
              <span className="px-2 py-1 rounded bg-amber-500/20 border border-amber-400 text-amber-200 animate-pulse">
                ARMED: {armed.label} — Twist knob or press pad
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              placeholder="Filter module, CC, label..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-slate-200 w-44 outline-none focus:border-cyan-500"
            />
            <button
              type="button"
              onClick={handleExport}
              className="px-2 py-1 rounded bg-cyan-950/70 hover:bg-cyan-900 border border-cyan-600/50 text-cyan-200 font-bold"
            >
              Export .nmmidi.json
            </button>
            <label className="px-2 py-1 rounded bg-purple-950/70 hover:bg-purple-900 border border-purple-600/50 text-purple-200 font-bold cursor-pointer">
              Import
              <input type="file" accept=".json,.nmmidi.json" onChange={handleImport} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => midiLearnService.clearAllMappings()}
              className="px-2 py-1 rounded bg-rose-950/70 hover:bg-rose-900 border border-rose-600/50 text-rose-200 font-bold"
            >
              Clear All
            </button>
          </div>
        </div>

        {/* Virtual CC / Note Simulator Strip (for testing or learning without physical hardware) */}
        <div className="flex flex-wrap items-center gap-3 px-3 py-2 rounded-lg bg-[#0f111f] border border-cyan-500/25">
          <span className="text-cyan-300 font-bold">🎛️ Virtual CC Test Fader:</span>
          <label className="flex items-center gap-1">
            <span className="text-slate-400">CC#</span>
            <input
              type="number"
              min={0}
              max={127}
              value={simCc}
              onChange={(e) => setSimCc(Math.max(0, Math.min(127, Number(e.target.value) || 0)))}
              className="w-12 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-cyan-200"
            />
          </label>
          <input
            type="range"
            min={0}
            max={127}
            value={simVal}
            onChange={(e) => {
              const v = Number(e.target.value);
              setSimVal(v);
              midiLearnService.handleIncomingMidi('cc', 0, simCc, v / 127);
            }}
            className="flex-1 min-w-[140px] accent-cyan-400"
          />
          <span className="w-8 text-right text-cyan-200">{simVal}</span>
          <button
            type="button"
            onClick={() => midiLearnService.handleIncomingMidi('note', 0, simCc, 1.0)}
            className="px-2 py-0.5 rounded bg-emerald-950 border border-emerald-500/50 text-emerald-200 font-bold"
            title="Send virtual MIDI Note-On to learn/trigger button toggles"
          >
            Trigger Note {simCc}
          </button>
        </div>

        {/* Mappings Table */}
        <div className="flex-1 min-h-0 overflow-auto border border-slate-800 rounded-lg">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-slate-400 space-y-2">
              <div className="text-sm font-bold text-slate-300">No MIDI mappings yet</div>
              <div className="text-[11px]">
                Press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300">Ctrl+M</kbd> (or Right-Click any knob/slider/button across Instruments, Mixer, Modulation Matrix, or Transport) and twist a hardware knob!
              </div>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[11px]">
              <thead className="bg-slate-900/90 text-slate-400 sticky top-0">
                <tr>
                  <th className="p-2">Module</th>
                  <th className="p-2">Parameter</th>
                  <th className="p-2">Source</th>
                  <th className="p-2">Min %</th>
                  <th className="p-2">Max %</th>
                  <th className="p-2">Curve</th>
                  <th className="p-2">Mode</th>
                  <th className="p-2">Inv</th>
                  <th className="p-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filtered.map((m) => (
                  <tr key={m.targetId} className="hover:bg-slate-900/50">
                    <td className="p-2 text-purple-300 font-bold">{m.module}</td>
                    <td className="p-2 text-slate-100">{m.label}</td>
                    <td className="p-2 text-emerald-300 font-bold">
                      {m.kind === 'note' ? `Note ${m.cc}` : `CC ${m.cc}`} (Ch {m.channel + 1})
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={Math.round(m.min * 100)}
                        onChange={(e) =>
                          midiLearnService.updateMapping(m.targetId, {
                            min: Math.max(0, Math.min(1, Number(e.target.value) / 100)),
                          })
                        }
                        className="w-12 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-cyan-200"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={Math.round(m.max * 100)}
                        onChange={(e) =>
                          midiLearnService.updateMapping(m.targetId, {
                            max: Math.max(0, Math.min(1, Number(e.target.value) / 100)),
                          })
                        }
                        className="w-12 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-cyan-200"
                      />
                    </td>
                    <td className="p-2">
                      <select
                        value={m.curve}
                        onChange={(e) =>
                          midiLearnService.updateMapping(m.targetId, {
                            curve: e.target.value as MidiCurveType,
                          })
                        }
                        className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-slate-200"
                      >
                        <option value="linear">Linear</option>
                        <option value="log">Log</option>
                        <option value="exp">Exp</option>
                      </select>
                    </td>
                    <td className="p-2">
                      <select
                        value={m.mode}
                        onChange={(e) =>
                          midiLearnService.updateMapping(m.targetId, {
                            mode: e.target.value as MidiControlMode,
                          })
                        }
                        className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-slate-200"
                      >
                        <option value="continuous">Continuous</option>
                        <option value="toggle">Toggle</option>
                        <option value="momentary">Momentary</option>
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        type="checkbox"
                        checked={m.invert}
                        onChange={(e) =>
                          midiLearnService.updateMapping(m.targetId, { invert: e.target.checked })
                        }
                        className="accent-cyan-400"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        onClick={() => midiLearnService.removeMapping(m.targetId)}
                        className="px-1.5 py-0.5 rounded bg-rose-950/70 hover:bg-rose-800 text-rose-200"
                        title="Remove mapping"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </DetachableModalFrame>
  );
};
