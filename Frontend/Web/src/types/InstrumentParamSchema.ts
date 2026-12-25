/**
 * InstrumentParamSchema.ts (REFACTOR-P11-001)
 * Single declarative parameter schema for NeuroMod's built-in C++ JUCE instruments.
 * Drives <StudioSlider> rendering, double-click defaults, hover hints, APVTS normalization,
 * and automatic Ctrl+M MIDI Learn bindings from one source of truth.
 */
import type { StudioSliderProps } from '../components/controls/StudioSlider';

export interface InstrumentParamDef {
  id: string;
  label: string;
  nativeKey: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit?: string;
  accent: NonNullable<StudioSliderProps['accent']>;
  hint: string;
  formatValue?: (v: number) => string;
}

export const SUB808_PARAM_SCHEMA: InstrumentParamDef[] = [
  {
    id: 'subTune',
    label: 'Fine Tune',
    nativeKey: 'sub808_tune',
    min: -12,
    max: 12,
    step: 1,
    defaultValue: 0,
    unit: 'st',
    accent: 'blue',
    hint: 'Transpose SubLock 808 fundamental pitch (+/- 12 semitones).',
    formatValue: (v) => `${v > 0 ? `+${Math.round(v)}` : Math.round(v)} st`,
  },
  {
    id: 'subPunchSemi',
    label: 'Transient Punch',
    nativeKey: 'sub808_punch',
    min: 0,
    max: 48,
    step: 1,
    defaultValue: 24,
    unit: 'st',
    accent: 'cyan',
    hint: 'Pitch-envelope attack drop in semitones for weighty 808 transient snap.',
    formatValue: (v) => `+${Math.round(v)} st`,
  },
  {
    id: 'subPitchDecay',
    label: 'Pitch Decay',
    nativeKey: 'sub808_pitch_decay',
    min: 0.01,
    max: 0.35,
    step: 0.005,
    defaultValue: 0.08,
    accent: 'cyan',
    hint: 'Exponential pitch-envelope decay time before settling on fundamental.',
    formatValue: (v) => `${Math.round(v * 1000)} ms`,
  },
  {
    id: 'subDrive',
    label: 'Harmonic Drive',
    nativeKey: 'sub808_drive',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.25,
    accent: 'rose',
    hint: 'Zero-DC harmonic saturation so pure sub translates on small speakers.',
    formatValue: (v) => `${Math.round(v * 100)}%`,
  },
  {
    id: 'subGlide',
    label: 'Portamento Glide',
    nativeKey: 'sub808_glide',
    min: 0,
    max: 0.4,
    step: 0.01,
    defaultValue: 0.04,
    accent: 'purple',
    hint: 'Monophonic pitch glide time between overlapping sub bass notes.',
    formatValue: (v) => `${Math.round(v * 1000)} ms`,
  },
  {
    id: 'subLevel',
    label: 'Sub Output Level',
    nativeKey: 'sub808_sub_level',
    min: 0,
    max: 1.2,
    step: 0.02,
    defaultValue: 1.0,
    accent: 'emerald',
    hint: 'Output level feeding discrete Bus 4 (Sub Bass Out).',
    formatValue: (v) => `${Math.round(v * 100)}%`,
  },
];

export const LIQUID_VERVE_PARAM_SCHEMA: InstrumentParamDef[] = [
  {
    id: 'verveWtPos',
    label: 'Wavetable Pos',
    nativeKey: 'verve_wt_pos',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.35,
    accent: 'purple',
    hint: 'Scans LiquidVerve polyphonic wavetable timbre.',
    formatValue: (v) => `${Math.round(v * 100)}%`,
  },
  {
    id: 'verveCutoff',
    label: 'Ladder Cutoff',
    nativeKey: 'verve_cutoff',
    min: 120,
    max: 14000,
    step: 20,
    defaultValue: 2200,
    unit: 'Hz',
    accent: 'cyan',
    hint: 'Moog 24dB/oct Ladder low-pass filter cutoff frequency.',
    formatValue: (v) => `${Math.round(v)} Hz`,
  },
  {
    id: 'verveResonance',
    label: 'Resonance',
    nativeKey: 'verve_resonance',
    min: 0.5,
    max: 10,
    step: 0.1,
    defaultValue: 2.0,
    accent: 'cyan',
    hint: 'Ladder filter resonance emphasis for atmospheric sci-fi sweeps.',
  },
  {
    id: 'verveWarp',
    label: 'Phase Warp',
    nativeKey: 'verve_warp',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.15,
    accent: 'rose',
    hint: 'Asymmetric phase distortion for glassy JV-1080 / Orbit textures.',
    formatValue: (v) => `${Math.round(v * 100)}%`,
  },
  {
    id: 'verveLfoRate',
    label: 'Chorus Rate',
    nativeKey: 'verve_lfo_rate',
    min: 0.1,
    max: 6,
    step: 0.05,
    defaultValue: 0.8,
    unit: 'Hz',
    accent: 'purple',
    hint: 'Stereo chorus / detune LFO speed.',
  },
  {
    id: 'verveLfoDepth',
    label: 'Chorus Depth',
    nativeKey: 'verve_lfo_depth',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: 0.45,
    accent: 'purple',
    hint: 'Stereo ensemble width and pitch modulation depth.',
    formatValue: (v) => `${Math.round(v * 100)}%`,
  },
  {
    id: 'verveAttack',
    label: 'Amp Attack',
    nativeKey: 'verve_attack',
    min: 0.005,
    max: 1.5,
    step: 0.01,
    defaultValue: 0.08,
    accent: 'emerald',
    hint: 'Pad fade-in attack time.',
    formatValue: (v) => `${Math.round(v * 1000)} ms`,
  },
  {
    id: 'verveRelease',
    label: 'Amp Release',
    nativeKey: 'verve_release',
    min: 0.05,
    max: 3.0,
    step: 0.05,
    defaultValue: 0.45,
    unit: 's',
    accent: 'emerald',
    hint: 'Lush tail release time into AUX 2 Dark Reverb.',
  },
];
