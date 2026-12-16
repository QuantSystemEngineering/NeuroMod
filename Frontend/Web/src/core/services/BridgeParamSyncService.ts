/**
 * Focused Parameter Alias & Bridge Sync Service (WEB-ARCH-001).
 * Centralizes UI-to-APVTS parameter alias resolution and range clamping so both
 * frontend services and C++ WebPluginEditor stay in strict contract parity.
 */

export interface ParamRangeSpec {
  apvtsId: string;
  min: number;
  max: number;
  defaultValue: number;
}

export const UI_TO_APVTS_ALIAS_MAP: Record<string, string> = {
  cutoff: 'reese_cutoff',
  drive: 'reese_drive',
  pan: 'reese_spread',
  crossoverLowHz: 'reese_xover_low',
  crossoverHighHz: 'reese_xover_high',
  chebyshevDrive: 'reese_fold_drive',
  chebyshevMorph: 'reese_fold_morph',
  chebyshevBias: 'reese_fold_bias',
  formantX: 'reese_formant_x',
  formantY: 'reese_formant_y',
  formantResonance: 'reese_formant_res',
};

export const CORE_PARAM_RANGES: Record<string, ParamRangeSpec> = {
  tempo: { apvtsId: 'tempo', min: 120, max: 185, defaultValue: 174 },
  complexity: { apvtsId: 'complexity', min: 0, max: 1, defaultValue: 0.75 },
  swing: { apvtsId: 'swing', min: 50, max: 75, defaultValue: 54 },
  reese_cutoff: { apvtsId: 'reese_cutoff', min: 40, max: 16000, defaultValue: 850 },
  reese_res: { apvtsId: 'reese_res', min: 0.5, max: 10, defaultValue: 3.5 },
  reese_drive: { apvtsId: 'reese_drive', min: 1, max: 10, defaultValue: 2.4 },
  reese_spread: { apvtsId: 'reese_spread', min: 0, max: 1, defaultValue: 0.75 },
  reese_xover_low: { apvtsId: 'reese_xover_low', min: 30, max: 400, defaultValue: 120 },
  reese_xover_high: { apvtsId: 'reese_xover_high', min: 500, max: 12000, defaultValue: 2200 },
  reese_fold_drive: { apvtsId: 'reese_fold_drive', min: 0, max: 10, defaultValue: 2.4 },
  reese_fold_morph: { apvtsId: 'reese_fold_morph', min: 0, max: 1, defaultValue: 0.65 },
  reese_fold_bias: { apvtsId: 'reese_fold_bias', min: -1, max: 1, defaultValue: 0 },
  reese_formant_x: { apvtsId: 'reese_formant_x', min: 0, max: 1, defaultValue: 0.5 },
  reese_formant_y: { apvtsId: 'reese_formant_y', min: 0, max: 1, defaultValue: 0.5 },
  reese_formant_res: { apvtsId: 'reese_formant_res', min: 0.5, max: 15, defaultValue: 3.5 },
  master_cutoff: { apvtsId: 'master_cutoff', min: 20, max: 20000, defaultValue: 20000 },
  master_resonance: { apvtsId: 'master_resonance', min: 0.1, max: 5, defaultValue: 0.707 },
  macro_1: { apvtsId: 'macro_1', min: 0, max: 1, defaultValue: 0 },
  macro_2: { apvtsId: 'macro_2', min: 0, max: 1, defaultValue: 0 },
};

export function resolveApvtsParamId(uiParamId: string): string {
  return UI_TO_APVTS_ALIAS_MAP[uiParamId] ?? uiParamId;
}

export function clampParamValue(uiParamId: string, value: number, normalized = false): number {
  if (!Number.isFinite(value)) {
    const spec = CORE_PARAM_RANGES[resolveApvtsParamId(uiParamId)];
    return normalized ? 0 : (spec?.defaultValue ?? 0);
  }
  if (normalized) {
    return Math.max(0, Math.min(1, value));
  }
  const spec = CORE_PARAM_RANGES[resolveApvtsParamId(uiParamId)];
  if (!spec) return value;
  return Math.max(spec.min, Math.min(spec.max, value));
}
