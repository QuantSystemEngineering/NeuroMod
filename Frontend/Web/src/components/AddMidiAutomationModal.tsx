import React, { useState } from 'react';
import { Sliders, X, Plus } from 'lucide-react';
import { MidiAutomationKind } from '../types/AutomationTypes';
import { formatMidiParameterId, formatMidiParameterLabel } from '../core/AutomationEngine';

interface AddMidiAutomationModalProps {
  isOpen: boolean;
  defaultChannel?: number;
  onClose: () => void;
  onAdd: (result: { parameter: string; label: string }) => void;
}

const COMMON_CC_PRESETS = [
  { cc: 1, name: 'Mod Wheel' },
  { cc: 7, name: 'Channel Volume' },
  { cc: 10, name: 'Pan' },
  { cc: 11, name: 'Expression' },
  { cc: 64, name: 'Sustain Pedal' },
  { cc: 71, name: 'Resonance' },
  { cc: 74, name: 'Filter Cutoff' },
  { cc: 91, name: 'Reverb Send' },
];

export const AddMidiAutomationModal: React.FC<AddMidiAutomationModalProps> = ({
  isOpen,
  defaultChannel = 1,
  onClose,
  onAdd,
}) => {
  const [channel, setChannel] = useState<number>(Math.max(1, Math.min(16, defaultChannel)));
  const [kind, setKind] = useState<MidiAutomationKind>('cc');
  const [ccNumber, setCcNumber] = useState<number>(74);

  if (!isOpen) return null;

  const previewParam = formatMidiParameterId({ channel, kind, ccNumber });
  const previewLabel = formatMidiParameterLabel(previewParam) || previewParam;

  const handleConfirm = () => {
    onAdd({ parameter: previewParam, label: previewLabel });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-[380px] rounded-lg border border-cyan-500/40 bg-[#121521] shadow-2xl shadow-cyan-950/50 p-4 text-gray-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center space-x-2">
            <Sliders className="w-4 h-4 text-cyan-400" />
            <h3 className="text-xs font-bold tracking-wider uppercase text-cyan-300">
              Add MIDI Automation Lane
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="mt-3 space-y-3 text-xs">
          {/* MIDI Channel */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
              MIDI Channel (1–16)
            </label>
            <div className="grid grid-cols-8 gap-1">
              {Array.from({ length: 16 }, (_, i) => i + 1).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannel(ch)}
                  className={`py-1 rounded text-[11px] font-mono font-bold border transition ${
                    channel === ch
                      ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                      : 'bg-[#0b0d14] border-white/10 text-gray-400 hover:text-white hover:border-white/25'
                  }`}
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>

          {/* Message Type */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-gray-400 mb-1.5">
              MIDI Message Type
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'cc' as const, label: 'Control Change' },
                { id: 'pitch_bend' as const, label: 'Pitch Bend' },
                { id: 'ch_pressure' as const, label: 'Ch. Pressure' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKind(opt.id)}
                  className={`py-1.5 px-2 rounded text-[11px] font-semibold border transition ${
                    kind === opt.id
                      ? 'bg-purple-600/30 border-purple-400 text-purple-200'
                      : 'bg-[#0b0d14] border-white/10 text-gray-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* CC Selector */}
          {kind === 'cc' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                  CC Number (0–127)
                </label>
                <input
                  type="number"
                  min={0}
                  max={127}
                  value={ccNumber}
                  onChange={(e) => setCcNumber(Math.max(0, Math.min(127, parseInt(e.target.value || '0', 10) || 0)))}
                  className="w-20 px-2 py-1 rounded bg-[#090b11] border border-white/15 text-right font-mono text-xs text-cyan-300 focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-1">
                {COMMON_CC_PRESETS.map((preset) => (
                  <button
                    key={preset.cc}
                    type="button"
                    onClick={() => setCcNumber(preset.cc)}
                    className={`px-2 py-1 rounded text-left text-[10px] border transition ${
                      ccNumber === preset.cc
                        ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                        : 'bg-[#0b0d14] border-white/10 text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    <span className="font-mono text-cyan-400 mr-1">CC {preset.cc}</span>
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Preview Pill */}
          <div className="p-2 rounded bg-[#090b11] border border-white/10 flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider text-gray-500">Target Lane</span>
            <span className="text-xs font-semibold text-cyan-300">{previewLabel}</span>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-end space-x-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded text-xs font-medium bg-white/5 hover:bg-white/10 text-gray-300 transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-3 py-1.5 rounded text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white flex items-center space-x-1 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Lane</span>
          </button>
        </div>
      </div>
    </div>
  );
};
