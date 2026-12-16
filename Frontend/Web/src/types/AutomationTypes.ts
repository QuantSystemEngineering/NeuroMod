/**
 * NeuroMod Automation System — Core Type Definitions
 * Supports Track Lanes, Polymetric Clip Automation Layers (Absolute / Additive / Multiplicative),
 * Curve Tension, MIDI Channel/CC/PitchBend/Pressure Lanes, Recording Modes, and Parameter Follow.
 */

export type AutomationOperator = 'absolute' | 'additive' | 'multiplicative';

export type AutomationRecordingMode = 'touch' | 'latch' | 'write';

export type AutomationEditorMode = 'track' | 'clip';

export type AutomationTool = 'pointer' | 'time-select' | 'pen' | 'knife';

export type AutomationCategory = 'automated' | 'midi' | 'synth' | 'vst3' | 'mixer';

export type MidiAutomationKind = 'pitch_bend' | 'ch_pressure' | 'cc';

export interface AutomationPoint {
  id?: string;
  /** Beat position on track timeline (track lane) or clip-relative beats (clip layer). */
  time: number;
  /**
   * Normalized value:
   * - absolute: [0, 1]
   * - additive: [-0.5, 0.5] (bipolar ±50% offset)
   * - multiplicative: [0, 1] (0%–100% attenuator scale)
   */
  value: number;
  /**
   * Tension of the segment starting at this point and ending at the next point.
   * Range [-1, 1]: 0 = linear, >0 = logarithmic/fast-rise, <0 = exponential/slow-rise.
   */
  curve?: number;
}

export interface AutomationLane {
  parameter: string;
  points: AutomationPoint[];
  enabled?: boolean;
  /** Explicit human-readable label (especially helpful for MIDI CC or VST3 parameters). */
  label?: string;
  /** Starred/favorited lane: stays visible when favorite filter is toggled. */
  favorite?: boolean;
  /** Shown expanded in Track Arranger automation sub-lanes. */
  visible?: boolean;
  /** Pixel height override for this lane in Arranger (default 56px). */
  height?: number;
  /** Default/manual resting value before any points exist. */
  defaultValue?: number;
  /** Minimum display value (for formatted value readouts). */
  minDisplay?: number;
  /** Maximum display value (for formatted value readouts). */
  maxDisplay?: number;
  /** Display unit string (e.g., "Hz", "dB", "%", "st"). */
  unit?: string;
}

export interface ClipAutomationLayer {
  id: string;
  parameter: string;
  label?: string;
  operator: AutomationOperator;
  points: AutomationPoint[];
  /** Decouples automation playback position from the clip's note contentOffset. */
  freeRunning?: boolean;
  /** Starting beat offset into the layer when Free Running is enabled. */
  startOffset?: number;
  /** Enables independent loop bounds for polymetric modulation over clip length. */
  customLoop?: boolean;
  /** Loop region start in clip-relative beats (>= 0). */
  loopStart?: number;
  /** Loop region length in beats (> 0). */
  loopLength?: number;
  enabled?: boolean;
}

export interface HostedPluginParameterDescriptor {
  slotIndex: number;
  trackIndex: number;
  pluginName: string;
  paramIndex: number;
  paramId: string;
  name: string;
  label?: string;
  defaultValue: number;
  currentValue: number;
  isAutomatable: boolean;
}

export interface ParameterCatalogEntry {
  parameter: string;
  label: string;
  shortLabel: string;
  category: AutomationCategory;
  groupName: string;
  defaultValue: number;
  minDisplay?: number;
  maxDisplay?: number;
  unit?: string;
  isBipolar?: boolean;
  slotIndex?: number;
  paramIndex?: number;
}

export interface MidiLaneSpec {
  channel: number; // 1..16
  kind: MidiAutomationKind;
  ccNumber?: number; // 0..127 when kind === 'cc'
}

export interface AutomationTimeSelection {
  startBeat: number;
  endBeat: number;
}

export interface AutomationFocusTarget {
  trackId: string;
  parameter: string;
  label: string;
  timestamp: number;
}

export interface EvaluatedParameterResult {
  /** Baseline value (track absolute + clip absolute before relative modulators). */
  baseline: number;
  /** Effective composite value after Absolute -> Additive -> Multiplicative evaluation. */
  effective: number;
  /** Whether a clip-relative layer modified the baseline at the queried beat. */
  hasClipModulation: boolean;
  /** Whether any automation (track or clip) currently governs this parameter. */
  isAutomated: boolean;
  /** True when user manually grabbed control and suspended automation playback until restored. */
  isOverridden: boolean;
}

export interface NativeAutomationPointPayload {
  time: number;
  value: number;
  curve: number;
}

export interface NativeTrackAutomationLanePayload {
  trackIndex: number;
  parameter: string;
  enabled: boolean;
  points: NativeAutomationPointPayload[];
}

export interface NativeClipAutomationLayerPayload {
  id: string;
  trackIndex: number;
  clipStartBeat: number;
  clipEndBeat: number;
  contentOffset: number;
  parameter: string;
  operatorType: AutomationOperator;
  freeRunning: boolean;
  startOffset: number;
  customLoop: boolean;
  loopStart: number;
  loopLength: number;
  enabled: boolean;
  points: NativeAutomationPointPayload[];
}

export interface NativeAutomationSyncPayload {
  trackLanes: NativeTrackAutomationLanePayload[];
  clipLayers: NativeClipAutomationLayerPayload[];
}
