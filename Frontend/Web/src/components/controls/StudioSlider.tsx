import React from 'react';
import { MidiLearnable } from './MidiLearnable';
import { uiHintService } from '../../services/UiHintService';

export interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  formatValue?: (v: number) => string;
  accent?: 'emerald' | 'cyan' | 'purple' | 'amber' | 'rose' | 'blue';
  hint?: string;
  midiTargetId?: string;
  midiModule?: string;
  badge?: React.ReactNode;
  onChange: (nextVal: number) => void;
  onRelease?: () => void;
}

const ACCENT_MAP: Record<NonNullable<StudioSliderProps['accent']>, { bar: string; pill: string; border: string }> = {
  emerald: { bar: 'accent-emerald-400', pill: 'text-emerald-300', border: 'border-emerald-500/25 hover:border-emerald-400/50' },
  cyan: { bar: 'accent-cyan-400', pill: 'text-cyan-300', border: 'border-cyan-500/25 hover:border-cyan-400/50' },
  purple: { bar: 'accent-purple-400', pill: 'text-purple-300', border: 'border-purple-500/25 hover:border-purple-400/50' },
  amber: { bar: 'accent-amber-400', pill: 'text-amber-300', border: 'border-amber-500/25 hover:border-amber-400/50' },
  rose: { bar: 'accent-rose-400', pill: 'text-rose-300', border: 'border-rose-500/25 hover:border-rose-400/50' },
  blue: { bar: 'accent-blue-400', pill: 'text-blue-300', border: 'border-blue-500/25 hover:border-blue-400/50' },
};

/**
 * UX-P10-001: Unified Tactile Studio Parameter Slider
 * - Crisp label + monospace numeric readout pill
 * - Double-click resets cleanly to defaultValue
 * - Built-in MidiLearnable support (Ctrl+M / Right-click learn)
 * - Emits live contextual help into StudioHintBar on hover
 */
export const StudioSlider: React.FC<StudioSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue,
  unit = '',
  formatValue,
  accent = 'cyan',
  hint,
  midiTargetId,
  midiModule = 'Instruments',
  badge,
  onChange,
  onRelease,
}) => {
  const styles = ACCENT_MAP[accent];
  const display = formatValue
    ? formatValue(value)
    : `${Number.isInteger(step) ? Math.round(value) : value.toFixed(step < 0.1 ? 2 : 1)}${unit ? ` ${unit}` : ''}`;

  const handleReset = () => {
    if (defaultValue !== undefined) {
      onChange(defaultValue);
    }
  };

  const inner = (
    <div
      onMouseEnter={() =>
        uiHintService.setHint({
          title: label,
          description: hint || `Adjust ${label} (${display}). Double-click to reset, Right-click for MIDI Learn.`,
          shortcut: defaultValue !== undefined ? 'Double-Click Reset • Right-Click MIDI Learn' : 'Right-Click MIDI Learn',
        })
      }
      onMouseLeave={() => uiHintService.clearHint()}
      onDoubleClick={handleReset}
      className={`bg-[#0d101b] px-2.5 py-2 rounded-lg border ${styles.border} transition-colors select-none`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-[11px] font-medium text-slate-300 truncate flex items-center">
          {label}
          {badge}
        </span>
        <span className={`text-[11px] font-mono font-bold ${styles.pill} bg-black/50 px-1.5 py-0.2 rounded`}>
          {display}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        onMouseUp={onRelease}
        onTouchEnd={onRelease}
        className={`nm-slider w-full ${styles.bar} cursor-pointer`}
      />
    </div>
  );

  if (midiTargetId) {
    return (
      <MidiLearnable
        targetId={midiTargetId}
        label={label}
        module={midiModule}
        onMidiValue={(norm01) => {
          const raw = min + norm01 * (max - min);
          const snapped = step > 0 ? Math.round(raw / step) * step : raw;
          onChange(Math.max(min, Math.min(max, Number(snapped.toFixed(4)))));
        }}
      >
        {inner}
      </MidiLearnable>
    );
  }

  return inner;
};
