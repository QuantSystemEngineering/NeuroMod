/**
 * NeuroMod Automation Engine
 * Implements track curve math, composite clip evaluation (Absolute -> Additive -> Multiplicative),
 * polymetric clip timing, RDP curve simplification, precise segment/point editing transforms,
 * Parameter Follow focus bus, and Touch/Latch/Write recording state management.
 */

import {
  AutomationFocusTarget,
  AutomationLane,
  AutomationOperator,
  AutomationPoint,
  AutomationRecordingMode,
  ClipAutomationLayer,
  EvaluatedParameterResult,
  HostedPluginParameterDescriptor,
  MidiLaneSpec,
  ParameterCatalogEntry,
} from '../types/AutomationTypes';

// ============================================================================
// NUMERIC & CURVE MATH
// ============================================================================

export function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function clamp01(val: number): number {
  return clamp(val, 0, 1);
}

export function makeAutomationPointId(): string {
  return `pt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function sortAutomationPoints(points: AutomationPoint[]): AutomationPoint[] {
  return [...points].sort((a, b) => a.time - b.time);
}

/**
 * Computes normalized interpolation factor f(t) in [0, 1] for progress t in [0, 1]
 * with segment curvature tension `curve` in [-1, 1].
 * - curve == 0: Linear (t)
 * - curve > 0: Logarithmic / fast initial transition (1 - (1 - t)^p)
 * - curve < 0: Exponential / slow initial transition (t^p)
 */
export function applySegmentCurve(tNorm: number, curve = 0): number {
  const t = clamp01(tNorm);
  const c = clamp(curve, -1, 1);
  if (Math.abs(c) < 1e-4) return t;

  // Smooth perceptual exponent from 1 up to 6
  const exponent = Math.pow(6, Math.abs(c));
  if (c > 0) {
    return 1 - Math.pow(1 - t, exponent);
  }
  return Math.pow(t, exponent);
}

/**
 * Evaluates a sorted or unsorted list of AutomationPoints at `beat`.
 * Returns `fallbackValue` when `points` is empty.
 */
export function evaluateAutomationPoints(
  points: AutomationPoint[] | undefined,
  beat: number,
  fallbackValue = 0.5
): number {
  if (!points || points.length === 0) return fallbackValue;

  const sorted = sortAutomationPoints(points);
  if (beat <= sorted[0].time) return sorted[0].value;
  if (beat >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const p1 = sorted[i];
    const p2 = sorted[i + 1];
    if (beat >= p1.time && beat <= p2.time) {
      const span = p2.time - p1.time;
      if (span <= 1e-6) {
        return p2.value;
      }
      const tNorm = (beat - p1.time) / span;
      const shaped = applySegmentCurve(tNorm, p1.curve ?? 0);
      return p1.value + (p2.value - p1.value) * shaped;
    }
  }

  return sorted[sorted.length - 1].value;
}

/**
 * Default neutral value for an operator when computing layer math.
 */
export function getNeutralOperatorValue(operator: AutomationOperator, baseFallback = 0.5): number {
  if (operator === 'additive') return 0;
  if (operator === 'multiplicative') return 1;
  return baseFallback;
}

/**
 * Clamps point value cleanly according to operator domain:
 * - absolute / multiplicative: [0, 1]
 * - additive: [-0.5, +0.5]
 */
export function clampOperatorValue(value: number, operator: AutomationOperator): number {
  if (operator === 'additive') return clamp(value, -0.5, 0.5);
  return clamp01(value);
}

/**
 * Maps stored operator value to vertical normalized canvas position [0, 1] (0 = bottom, 1 = top).
 */
export function operatorValueToCanvasNorm(value: number, operator: AutomationOperator): number {
  if (operator === 'additive') {
    return clamp01(value + 0.5);
  }
  return clamp01(value);
}

/**
 * Maps canvas vertical position [0, 1] back to stored operator value.
 */
export function canvasNormToOperatorValue(normY: number, operator: AutomationOperator): number {
  const n = clamp01(normY);
  if (operator === 'additive') {
    return clamp(n - 0.5, -0.5, 0.5);
  }
  return n;
}

/**
 * Resolves the clip-layer-local beat coordinate given beat within the clip instance
 * and optional polymetric Free Running / Custom Loop settings.
 */
export function resolveClipLayerLocalBeat(
  beatWithinClip: number,
  clipContentOffset: number,
  layer: Pick<ClipAutomationLayer, 'freeRunning' | 'startOffset' | 'customLoop' | 'loopStart' | 'loopLength'>
): number {
  const offset = layer.freeRunning
    ? (layer.startOffset ?? 0)
    : (clipContentOffset ?? 0);

  const rawBeat = beatWithinClip + offset;

  if (layer.customLoop && (layer.loopLength ?? 0) > 1e-4) {
    const loopStart = Math.max(0, layer.loopStart ?? 0);
    const loopLength = layer.loopLength!;
    const rel = rawBeat - loopStart;
    const mod = ((rel % loopLength) + loopLength) % loopLength;
    return loopStart + mod;
  }

  return Math.max(0, rawBeat);
}

export interface ClipTimingAdapter {
  id: string;
  trackId: string;
  startBeat: number;
  endBeat: number;
  contentOffset?: number;
  automationLayers?: ClipAutomationLayer[];
}

/**
 * Evaluates a track's composite parameter at a given timeline beat by merging:
 * 1. Track-level Absolute lane (if enabled & has points) else `manualBaseValue`
 * 2. Active Clip Absolute layers at `beat` (overrides baseline while clip spans `beat`)
 * 3. Active Clip Additive layers (`±0.5`, summed and clamped to `[0, 1]`)
 * 4. Active Clip Multiplicative layers (`0..1`, multiplied sequentially and clamped to `[0, 1]`)
 */
export function evaluateCompositeAutomationAtBeat(params: {
  trackLane?: AutomationLane;
  activeClips: ClipTimingAdapter[];
  parameter: string;
  beat: number;
  manualBaseValue?: number;
  isOverridden?: boolean;
}): EvaluatedParameterResult {
  const {
    trackLane,
    activeClips,
    parameter,
    beat,
    manualBaseValue = 0.5,
    isOverridden = false,
  } = params;

  const trackHasPoints = !!(trackLane && trackLane.enabled !== false && trackLane.points.length > 0);
  let baseline = trackHasPoints
    ? evaluateAutomationPoints(trackLane!.points, beat, manualBaseValue)
    : manualBaseValue;

  const matchingClipLayers: Array<{ clip: ClipTimingAdapter; layer: ClipAutomationLayer }> = [];
  for (const clip of activeClips) {
    if (beat < clip.startBeat || beat >= clip.endBeat) continue;
    if (!clip.automationLayers || clip.automationLayers.length === 0) continue;
    for (const layer of clip.automationLayers) {
      if (layer.enabled === false || layer.parameter !== parameter) continue;
      if (!layer.points || layer.points.length === 0) continue;
      matchingClipLayers.push({ clip, layer });
    }
  }

  // Hierarchy Step 1: Clip Absolute overrides Track Absolute / manual base
  for (const { clip, layer } of matchingClipLayers) {
    if (layer.operator === 'absolute') {
      const localBeat = resolveClipLayerLocalBeat(
        beat - clip.startBeat,
        clip.contentOffset ?? 0,
        layer
      );
      baseline = clamp01(evaluateAutomationPoints(layer.points, localBeat, baseline));
    }
  }

  let effective = baseline;
  let hasClipModulation = false;

  // Hierarchy Step 2: Additive layers (±50%)
  for (const { clip, layer } of matchingClipLayers) {
    if (layer.operator === 'additive') {
      const localBeat = resolveClipLayerLocalBeat(
        beat - clip.startBeat,
        clip.contentOffset ?? 0,
        layer
      );
      const addOffset = clamp(evaluateAutomationPoints(layer.points, localBeat, 0), -0.5, 0.5);
      effective = clamp01(effective + addOffset);
      hasClipModulation = true;
    }
  }

  // Hierarchy Step 3: Multiplicative layers (0%–100%)
  for (const { clip, layer } of matchingClipLayers) {
    if (layer.operator === 'multiplicative') {
      const localBeat = resolveClipLayerLocalBeat(
        beat - clip.startBeat,
        clip.contentOffset ?? 0,
        layer
      );
      const multScale = clamp01(evaluateAutomationPoints(layer.points, localBeat, 1));
      effective = clamp01(effective * multScale);
      hasClipModulation = true;
    }
  }

  const isAutomated = trackHasPoints || matchingClipLayers.length > 0;
  return {
    baseline: clamp01(baseline),
    effective: isOverridden ? clamp01(manualBaseValue) : clamp01(effective),
    hasClipModulation,
    isAutomated,
    isOverridden,
  };
}

// ============================================================================
// RULER & DISPLAY FORMATTING (1.1.1.00 Bars.Beats.Sixteenths.Ticks)
// ============================================================================

/**
 * Formats beat count as clip-relative Bars.Beats.Sixteenths.Ticks (1.1.1.00).
 */
export function formatBeatPosition(beatOffset: number, beatsPerBar = 4, oneBased = true): string {
  const safe = Math.max(0, beatOffset);
  const totalTicks = Math.round(safe * 100);
  const ticksPerBeat = 100;
  const ticksPerSixteenth = 25;

  const totalBeats = Math.floor(totalTicks / ticksPerBeat);
  const bar = Math.floor(totalBeats / beatsPerBar) + (oneBased ? 1 : 0);
  const beatInBar = (totalBeats % beatsPerBar) + 1;
  const remAfterBeat = totalTicks % ticksPerBeat;
  const sixteenth = Math.floor(remAfterBeat / ticksPerSixteenth) + 1;
  const subTick = Math.round((remAfterBeat % ticksPerSixteenth) * (100 / ticksPerSixteenth));

  const pad2 = (n: number) => String(Math.min(99, Math.max(0, n))).padStart(2, '0');
  return `${bar}.${beatInBar}.${sixteenth}.${pad2(subTick)}`;
}

export function formatAutomationValue(
  value: number,
  operator: AutomationOperator = 'absolute',
  entry?: Partial<ParameterCatalogEntry>
): string {
  if (operator === 'additive') {
    const pct = Math.round(clamp(value, -0.5, 0.5) * 100);
    return `${pct >= 0 ? '+' : ''}${pct}%`;
  }
  if (operator === 'multiplicative') {
    const pct = Math.round(clamp01(value) * 100);
    return `${pct}% (×)`;
  }

  if (entry && entry.minDisplay !== undefined && entry.maxDisplay !== undefined) {
    const scaled = entry.minDisplay + clamp01(value) * (entry.maxDisplay - entry.minDisplay);
    const decimals = Math.abs(entry.maxDisplay - entry.minDisplay) <= 10 ? 2 : 1;
    const unit = entry.unit ? ` ${entry.unit}` : '';
    return `${scaled.toFixed(decimals)}${unit}`;
  }

  return `${Math.round(clamp01(value) * 100)}%`;
}

// ============================================================================
// PRECISE EDITING & CURVE OPTIMIZATION HELPERS
// ============================================================================

function perpendicularDistance(
  p: AutomationPoint,
  a: AutomationPoint,
  b: AutomationPoint,
  timeWeight = 0.25
): number {
  const ax = a.time * timeWeight;
  const ay = a.value;
  const bx = b.time * timeWeight;
  const by = b.value;
  const px = p.time * timeWeight;
  const py = p.value;

  const dx = bx - ax;
  const dy = by - ay;
  const magSq = dx * dx + dy * dy;
  if (magSq < 1e-10) {
    return Math.hypot(px - ax, py - ay);
  }
  const u = clamp01(((px - ax) * dx + (py - ay) * dy) / magSq);
  const cx = ax + u * dx;
  const cy = ay + u * dy;
  return Math.hypot(px - cx, py - cy);
}

/**
 * Ramer-Douglas-Peucker simplification for freehand Pen drawing and Automation Recording stop.
 * Preserves sharp corners and endpoints while thinning dense redundant points.
 */
export function simplifyAutomationPoints(
  points: AutomationPoint[],
  epsilon = 0.012
): AutomationPoint[] {
  const sorted = sortAutomationPoints(points);
  if (sorted.length <= 2) return sorted;

  const rdp = (pts: AutomationPoint[]): AutomationPoint[] => {
    if (pts.length <= 2) return pts;
    const first = pts[0];
    const last = pts[pts.length - 1];
    let maxDist = -1;
    let index = -1;

    for (let i = 1; i < pts.length - 1; i++) {
      const dist = perpendicularDistance(pts[i], first, last);
      if (dist > maxDist) {
        maxDist = dist;
        index = i;
      }
    }

    if (maxDist > epsilon && index > 0) {
      const left = rdp(pts.slice(0, index + 1));
      const right = rdp(pts.slice(index));
      return [...left.slice(0, -1), ...right];
    }
    return [first, last];
  };

  return rdp(sorted);
}

/**
 * Inserts a point at `beat` along the existing curve (evaluating current curve value if `explicitValue` omitted).
 */
export function insertAutomationPoint(
  points: AutomationPoint[],
  beat: number,
  explicitValue?: number,
  operator: AutomationOperator = 'absolute',
  fallbackValue = 0.5
): AutomationPoint[] {
  const sorted = sortAutomationPoints(points);
  const value = explicitValue !== undefined
    ? clampOperatorValue(explicitValue, operator)
    : clampOperatorValue(evaluateAutomationPoints(sorted, beat, fallbackValue), operator);

  const nearbyIdx = sorted.findIndex((p) => Math.abs(p.time - beat) < 0.01);
  if (nearbyIdx >= 0) {
    const next = [...sorted];
    next[nearbyIdx] = { ...next[nearbyIdx], time: beat, value };
    return next;
  }

  const next = [
    ...sorted,
    { id: makeAutomationPointId(), time: Math.max(0, beat), value, curve: 0 },
  ];
  return sortAutomationPoints(next);
}

/**
 * Moves a horizontal segment `[segIndex, segIndex + 1]` vertically (`Ctrl+drag` on curve segment).
 */
export function moveSegmentVertically(
  points: AutomationPoint[],
  segmentStartIndex: number,
  deltaValue: number,
  operator: AutomationOperator = 'absolute'
): AutomationPoint[] {
  const sorted = sortAutomationPoints(points);
  if (segmentStartIndex < 0 || segmentStartIndex >= sorted.length - 1) return sorted;

  const next = [...sorted];
  next[segmentStartIndex] = {
    ...next[segmentStartIndex],
    value: clampOperatorValue(next[segmentStartIndex].value + deltaValue, operator),
  };
  next[segmentStartIndex + 1] = {
    ...next[segmentStartIndex + 1],
    value: clampOperatorValue(next[segmentStartIndex + 1].value + deltaValue, operator),
  };
  return next;
}

/**
 * Symmetrically curves both adjacent segments around a point (`Alt+drag` on point: S-curve shaping).
 */
export function adjustPointSymmetricalCurves(
  points: AutomationPoint[],
  pointIndex: number,
  deltaCurve: number
): AutomationPoint[] {
  const sorted = sortAutomationPoints(points);
  if (pointIndex < 0 || pointIndex >= sorted.length) return sorted;

  const next = [...sorted];
  if (pointIndex > 0) {
    next[pointIndex - 1] = {
      ...next[pointIndex - 1],
      curve: clamp((next[pointIndex - 1].curve ?? 0) - deltaCurve, -1, 1),
    };
  }
  if (pointIndex < next.length - 1) {
    next[pointIndex] = {
      ...next[pointIndex],
      curve: clamp((next[pointIndex].curve ?? 0) + deltaCurve, -1, 1),
    };
  }
  return next;
}

/**
 * Splits / brackets a time selection `[startBeat, endBeat]` cleanly (`Ctrl+E`).
 * Creates boundary anchor points at `startBeat` and `endBeat` preserving exact curve height.
 */
export function splitAutomationAtSelection(
  points: AutomationPoint[],
  startBeat: number,
  endBeat: number,
  operator: AutomationOperator = 'absolute',
  fallbackValue = 0.5
): AutomationPoint[] {
  const lo = Math.max(0, Math.min(startBeat, endBeat));
  const hi = Math.max(lo, Math.max(startBeat, endBeat));

  let updated = insertAutomationPoint(points, lo, undefined, operator, fallbackValue);
  if (hi - lo > 0.01) {
    updated = insertAutomationPoint(updated, hi, undefined, operator, fallbackValue);
  }
  return updated;
}

/**
 * Proportionally time-stretches points inside `[oldStart, oldEnd]` to `[newStart, newEnd]` (`Alt+drag` selection edge).
 */
export function scaleAutomationTimeSelection(
  points: AutomationPoint[],
  oldStart: number,
  oldEnd: number,
  newStart: number,
  newEnd: number
): AutomationPoint[] {
  const oldSpan = oldEnd - oldStart;
  const newSpan = Math.max(0.0625, newEnd - newStart);
  if (oldSpan <= 1e-5) return sortAutomationPoints(points);

  const epsilon = 1e-4;
  const next = points.map((pt) => {
    if (pt.time >= oldStart - epsilon && pt.time <= oldEnd + epsilon) {
      const ratio = clamp01((pt.time - oldStart) / oldSpan);
      return {
        ...pt,
        time: Math.max(0, newStart + ratio * newSpan),
      };
    }
    return pt;
  });

  return sortAutomationPoints(next);
}

/**
 * Remaps/shifts points owned by a clip window `[oldStart, oldEnd)` to `newStart`,
 * optionally cloning (`copy`) or scaling (`scaleRatio`) while preserving `curve` and `id`.
 */
export function transformAutomationInRange(
  points: AutomationPoint[],
  oldStart: number,
  oldEnd: number,
  newStart: number,
  options: { copy?: boolean; scaleRatio?: number } = {}
): AutomationPoint[] {
  const { copy = false, scaleRatio = 1 } = options;
  const oldSpan = Math.max(0, oldEnd - oldStart);
  const newEnd = newStart + oldSpan * scaleRatio;

  const inside: AutomationPoint[] = [];
  const untouched: AutomationPoint[] = [];

  for (const pt of points) {
    if (pt.time >= oldStart - 0.001 && pt.time <= oldEnd + 0.001) {
      const mappedTime = Math.max(0, newStart + (pt.time - oldStart) * scaleRatio);
      inside.push({
        ...pt,
        id: copy ? makeAutomationPointId() : (pt.id || makeAutomationPointId()),
        time: mappedTime,
      });
      if (copy) {
        untouched.push(pt);
      }
    } else if (!copy) {
      if (!(pt.time >= newStart && pt.time <= newEnd)) {
        untouched.push(pt);
      }
    } else {
      untouched.push(pt);
    }
  }

  return sortAutomationPoints([...untouched, ...inside]);
}

// ============================================================================
// SIGNAL-FLOW PARAMETER CATALOG (Automated -> MIDI -> Synths -> VST3 -> Mixer)
// ============================================================================

const STANDARD_CC_NAMES: Record<number, string> = {
  1: 'Mod Wheel',
  2: 'Breath',
  4: 'Foot',
  5: 'Portamento Time',
  7: 'Channel Volume',
  10: 'Pan',
  11: 'Expression',
  64: 'Sustain Pedal',
  71: 'Filter Resonance',
  74: 'Filter Cutoff',
  91: 'Reverb Send',
  93: 'Chorus Send',
};

export function formatMidiParameterId(spec: MidiLaneSpec): string {
  const ch = clamp(Math.round(spec.channel), 1, 16);
  if (spec.kind === 'pitch_bend') return `midi:ch${ch}:pitch_bend`;
  if (spec.kind === 'ch_pressure') return `midi:ch${ch}:ch_pressure`;
  const cc = clamp(Math.round(spec.ccNumber ?? 1), 0, 127);
  return `midi:ch${ch}:cc:${cc}`;
}

export function formatMidiParameterLabel(parameter: string): string | null {
  const pb = /^midi:ch(\d+):pitch_bend$/.exec(parameter);
  if (pb) return `Ch ${pb[1]} Pitch Bend`;

  const cp = /^midi:ch(\d+):ch_pressure$/.exec(parameter);
  if (cp) return `Ch ${cp[1]} Ch. Pressure`;

  const cc = /^midi:ch(\d+):cc:(\d+)$/.exec(parameter);
  if (cc) {
    const ccNum = parseInt(cc[2], 10);
    const name = STANDARD_CC_NAMES[ccNum];
    return name ? `Ch ${cc[1]} CC ${ccNum} (${name})` : `Ch ${cc[1]} CC ${ccNum}`;
  }
  return null;
}

const NATIVE_SYNTH_PARAMETERS: ParameterCatalogEntry[] = [
  // Reese Engine
  { parameter: 'reese_cutoff', label: 'Reese Cutoff', shortLabel: 'Cutoff', category: 'synth', groupName: 'NeuroMod Reese', defaultValue: 0.55, minDisplay: 20, maxDisplay: 18000, unit: 'Hz' },
  { parameter: 'reese_res', label: 'Reese Resonance', shortLabel: 'Reso', category: 'synth', groupName: 'NeuroMod Reese', defaultValue: 0.35, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'reese_morph', label: 'Reese Morph / Notch', shortLabel: 'Morph', category: 'synth', groupName: 'NeuroMod Reese', defaultValue: 0.25, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'reese_detune', label: 'Reese Detune', shortLabel: 'Detune', category: 'synth', groupName: 'NeuroMod Reese', defaultValue: 0.4, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'reese_drive', label: 'Reese Drive', shortLabel: 'Drive', category: 'synth', groupName: 'NeuroMod Reese', defaultValue: 0.3, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'reese_spread', label: 'Reese Stereo Spread', shortLabel: 'Spread', category: 'synth', groupName: 'NeuroMod Reese', defaultValue: 0.5, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'reese_sub_level', label: 'Reese Sub Level', shortLabel: 'Sub Lvl', category: 'synth', groupName: 'NeuroMod Reese', defaultValue: 0.5, minDisplay: 0, maxDisplay: 100, unit: '%' },
  // 808 Sub Engine
  { parameter: 'sub808_decay', label: '808 Sub Decay', shortLabel: '808 Decay', category: 'synth', groupName: 'NeuroMod 808 Sub', defaultValue: 0.45, minDisplay: 50, maxDisplay: 2500, unit: 'ms' },
  { parameter: 'sub808_pitch_decay', label: '808 Pitch Envelope', shortLabel: '808 Pitch', category: 'synth', groupName: 'NeuroMod 808 Sub', defaultValue: 0.3, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'sub808_drive', label: '808 Saturation Drive', shortLabel: '808 Drive', category: 'synth', groupName: 'NeuroMod 808 Sub', defaultValue: 0.25, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'sub808_glide', label: '808 Portamento Glide', shortLabel: '808 Glide', category: 'synth', groupName: 'NeuroMod 808 Sub', defaultValue: 0.15, minDisplay: 0, maxDisplay: 500, unit: 'ms' },
  // Verve Wavetable Engine
  { parameter: 'verve_wt_pos', label: 'Verve Wavetable Pos', shortLabel: 'WT Pos', category: 'synth', groupName: 'NeuroMod Verve', defaultValue: 0.35, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'verve_cutoff', label: 'Verve Filter Cutoff', shortLabel: 'V.Cutoff', category: 'synth', groupName: 'NeuroMod Verve', defaultValue: 0.7, minDisplay: 20, maxDisplay: 18000, unit: 'Hz' },
  { parameter: 'verve_resonance', label: 'Verve Resonance', shortLabel: 'V.Reso', category: 'synth', groupName: 'NeuroMod Verve', defaultValue: 0.2, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'verve_warp', label: 'Verve Warp Amount', shortLabel: 'V.Warp', category: 'synth', groupName: 'NeuroMod Verve', defaultValue: 0.25, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'verve_lfo_rate', label: 'Verve LFO Rate', shortLabel: 'V.LFO Hz', category: 'synth', groupName: 'NeuroMod Verve', defaultValue: 0.35, minDisplay: 0.1, maxDisplay: 24, unit: 'Hz' },
  { parameter: 'verve_lfo_depth', label: 'Verve LFO Depth', shortLabel: 'V.LFO Amt', category: 'synth', groupName: 'NeuroMod Verve', defaultValue: 0.3, minDisplay: 0, maxDisplay: 100, unit: '%' },
  // Master & Macros
  { parameter: 'master_cutoff', label: 'Master Filter Cutoff', shortLabel: 'M.Cutoff', category: 'synth', groupName: 'NeuroMod Master FX', defaultValue: 1.0, minDisplay: 20, maxDisplay: 20000, unit: 'Hz' },
  { parameter: 'master_resonance', label: 'Master Filter Resonance', shortLabel: 'M.Reso', category: 'synth', groupName: 'NeuroMod Master FX', defaultValue: 0.1, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'macro_1', label: 'NeuroMod Macro 1', shortLabel: 'Macro 1', category: 'synth', groupName: 'NeuroMod Master FX', defaultValue: 0.5, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'macro_2', label: 'NeuroMod Macro 2', shortLabel: 'Macro 2', category: 'synth', groupName: 'NeuroMod Master FX', defaultValue: 0.5, minDisplay: 0, maxDisplay: 100, unit: '%' },
];

const MIXER_PARAMETERS: ParameterCatalogEntry[] = [
  { parameter: 'volume', label: 'Track Volume', shortLabel: 'Volume', category: 'mixer', groupName: 'Track Mixer', defaultValue: 0.78, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'pan', label: 'Track Pan', shortLabel: 'Pan', category: 'mixer', groupName: 'Track Mixer', defaultValue: 0.5, minDisplay: -50, maxDisplay: 50, unit: '', isBipolar: true },
  { parameter: 'mute', label: 'Track Mute', shortLabel: 'Mute', category: 'mixer', groupName: 'Track Mixer', defaultValue: 0, minDisplay: 0, maxDisplay: 1, unit: '' },
  { parameter: 'send:reverb', label: 'Reverb Aux Send', shortLabel: 'Send Rev', category: 'mixer', groupName: 'Track Mixer', defaultValue: 0.15, minDisplay: 0, maxDisplay: 100, unit: '%' },
  { parameter: 'send:delay', label: 'Delay Aux Send', shortLabel: 'Send Dly', category: 'mixer', groupName: 'Track Mixer', defaultValue: 0.1, minDisplay: 0, maxDisplay: 100, unit: '%' },
];

/**
 * Builds the Chooser dropdown list in true signal-flow order:
 * 1. Automated (lanes on this track that already hold points or are starred)
 * 2. MIDI (existing MIDI lanes on track + defaults like Ch 1 Pitch Bend, Ch 1 CC 1/74)
 * 3. NeuroMod Native Synths & Devices
 * 4. Hosted VST3 Plugin Parameters (for plugins slotted on this track)
 * 5. Track Mixer (Volume, Pan, Mute, Sends)
 */
export function buildSignalFlowCatalog(options: {
  existingLanes?: AutomationLane[];
  hostedPluginParams?: HostedPluginParameterDescriptor[];
  midiChannel?: number;
}): ParameterCatalogEntry[] {
  const { existingLanes = [], hostedPluginParams = [], midiChannel = 1 } = options;
  const result: ParameterCatalogEntry[] = [];
  const seen = new Set<string>();

  const lookupMeta = (param: string): ParameterCatalogEntry | undefined =>
    NATIVE_SYNTH_PARAMETERS.find((p) => p.parameter === param) ||
    MIXER_PARAMETERS.find((p) => p.parameter === param);

  // 1. Automated parameters first
  for (const lane of existingLanes) {
    if ((lane.points && lane.points.length > 0) || lane.favorite) {
      const known = lookupMeta(lane.parameter);
      const midiLabel = formatMidiParameterLabel(lane.parameter);
      result.push({
        parameter: lane.parameter,
        label: lane.label || known?.label || midiLabel || lane.parameter,
        shortLabel: known?.shortLabel || lane.label || midiLabel || lane.parameter,
        category: 'automated',
        groupName: 'Automated',
        defaultValue: lane.defaultValue ?? known?.defaultValue ?? 0.5,
        minDisplay: lane.minDisplay ?? known?.minDisplay,
        maxDisplay: lane.maxDisplay ?? known?.maxDisplay,
        unit: lane.unit ?? known?.unit,
      });
      seen.add(lane.parameter);
    }
  }

  // 2. MIDI lanes
  const midiCandidates = [
    ...existingLanes
      .filter((l) => l.parameter.startsWith('midi:'))
      .map((l) => l.parameter),
    `midi:ch${midiChannel}:pitch_bend`,
    `midi:ch${midiChannel}:cc:1`,
    `midi:ch${midiChannel}:cc:74`,
    `midi:ch${midiChannel}:ch_pressure`,
  ];
  for (const param of midiCandidates) {
    if (seen.has(param)) continue;
    const label = formatMidiParameterLabel(param) || param;
    result.push({
      parameter: param,
      label,
      shortLabel: label.replace(/^Ch \d+ /, ''),
      category: 'midi',
      groupName: 'MIDI Messages',
      defaultValue: param.endsWith(':pitch_bend') ? 0.5 : 0,
      minDisplay: param.endsWith(':pitch_bend') ? -100 : 0,
      maxDisplay: param.endsWith(':pitch_bend') ? 100 : 127,
      unit: param.endsWith(':pitch_bend') ? '%' : '',
    });
    seen.add(param);
  }

  // 3. Native Synth & Devices
  for (const entry of NATIVE_SYNTH_PARAMETERS) {
    if (!seen.has(entry.parameter)) {
      result.push(entry);
      seen.add(entry.parameter);
    }
  }

  // 4. Hosted VST3 Parameters
  for (const vp of hostedPluginParams) {
    if (!vp.isAutomatable) continue;
    const paramId = `vst:${vp.slotIndex}:${vp.paramIndex}`;
    if (seen.has(paramId)) continue;
    result.push({
      parameter: paramId,
      label: `${vp.pluginName}: ${vp.name}`,
      shortLabel: vp.name,
      category: 'vst3',
      groupName: `VST3: ${vp.pluginName}`,
      defaultValue: vp.defaultValue,
      minDisplay: 0,
      maxDisplay: 100,
      unit: vp.label || '%',
      slotIndex: vp.slotIndex,
      paramIndex: vp.paramIndex,
    });
    seen.add(paramId);
  }

  // 5. Track Mixer
  for (const entry of MIXER_PARAMETERS) {
    if (!seen.has(entry.parameter)) {
      result.push(entry);
      seen.add(entry.parameter);
    }
  }

  return result;
}

export function getParameterDescriptor(
  parameter: string,
  catalog?: ParameterCatalogEntry[]
): ParameterCatalogEntry {
  const fromCatalog = catalog?.find((c) => c.parameter === parameter);
  if (fromCatalog) return fromCatalog;

  const known = NATIVE_SYNTH_PARAMETERS.find((p) => p.parameter === parameter)
    || MIXER_PARAMETERS.find((p) => p.parameter === parameter);
  if (known) return known;

  const midiLabel = formatMidiParameterLabel(parameter);
  if (midiLabel) {
    return {
      parameter,
      label: midiLabel,
      shortLabel: midiLabel,
      category: 'midi',
      groupName: 'MIDI Messages',
      defaultValue: parameter.endsWith(':pitch_bend') ? 0.5 : 0,
      minDisplay: parameter.endsWith(':pitch_bend') ? -100 : 0,
      maxDisplay: parameter.endsWith(':pitch_bend') ? 100 : 127,
      unit: parameter.endsWith(':pitch_bend') ? '%' : '',
    };
  }

  return {
    parameter,
    label: parameter,
    shortLabel: parameter,
    category: parameter.startsWith('vst:') ? 'vst3' : 'synth',
    groupName: 'Parameter',
    defaultValue: 0.5,
    minDisplay: 0,
    maxDisplay: 100,
    unit: '%',
  };
}

// ============================================================================
// PARAMETER FOLLOW, RECORDING MODES & MANUAL OVERRIDE FOCUS BUS
// ============================================================================

export type AutomationBusListener = () => void;

class NeuroModAutomationFocusBus {
  private lastTouched: AutomationFocusTarget | null = null;
  private activeParamByTrack = new Map<string, string>();
  private pinnedByTrack = new Map<string, boolean>();
  private recordingMode: AutomationRecordingMode = 'latch';
  private recordingArmed = false;
  /** Key: `${trackId}::${parameter}` */
  private overriddenParams = new Set<string>();
  /** Currently touched controls for Touch/Latch live write tracking. */
  private heldControls = new Map<string, { trackId: string; parameter: string; lastValue: number }>();
  /** Latched targets written during current transport run. */
  private latchedControls = new Map<string, { trackId: string; parameter: string; lastValue: number }>();
  /** Raw recorded keys requiring post-stop RDP optimization. */
  private dirtyRecordedKeys = new Set<string>();

  private listeners = new Set<AutomationBusListener>();
  private recordCallbacks = new Set<(trackId: string, parameter: string, value: number) => void>();
  private optimizeCallbacks = new Set<(trackId: string, parameter: string) => void>();

  public subscribe(fn: AutomationBusListener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  public onRecordPoint(fn: (trackId: string, parameter: string, value: number) => void): () => void {
    this.recordCallbacks.add(fn);
    return () => { this.recordCallbacks.delete(fn); };
  }

  public onOptimizeLane(fn: (trackId: string, parameter: string) => void): () => void {
    this.optimizeCallbacks.add(fn);
    return () => { this.optimizeCallbacks.delete(fn); };
  }

  private emit(): void {
    this.listeners.forEach((fn) => {
      try { fn(); } catch (err) { console.error('[NeuroModAutomationBus]', err); }
    });
  }

  public getLastTouched(): AutomationFocusTarget | null {
    return this.lastTouched;
  }

  public getTrackActiveParameter(trackId: string, fallback = 'volume'): string {
    return this.activeParamByTrack.get(trackId) ?? fallback;
  }

  public setTrackActiveParameter(trackId: string, parameter: string, label?: string): void {
    this.activeParamByTrack.set(trackId, parameter);
    this.lastTouched = {
      trackId,
      parameter,
      label: label || getParameterDescriptor(parameter).label,
      timestamp: Date.now(),
    };
    this.emit();
  }

  public isTrackPinned(trackId: string): boolean {
    return this.pinnedByTrack.get(trackId) ?? false;
  }

  public setTrackPinned(trackId: string, pinned: boolean): void {
    this.pinnedByTrack.set(trackId, pinned);
    this.emit();
  }

  public getRecordingMode(): AutomationRecordingMode {
    return this.recordingMode;
  }

  public setRecordingMode(mode: AutomationRecordingMode): void {
    this.recordingMode = mode;
    this.emit();
  }

  public isRecordingArmed(): boolean {
    return this.recordingArmed;
  }

  public setRecordingArmed(armed: boolean): void {
    this.recordingArmed = armed;
    if (!armed) {
      this.flushStopOptimization();
      this.latchedControls.clear();
    }
    this.emit();
  }

  public makeKey(trackId: string, parameter: string): string {
    return `${trackId}::${parameter}`;
  }

  public isOverridden(trackId: string, parameter: string): boolean {
    return this.overriddenParams.has(this.makeKey(trackId, parameter));
  }

  public hasAnyOverridden(): boolean {
    return this.overriddenParams.size > 0;
  }

  public getOverriddenCount(): number {
    return this.overriddenParams.size;
  }

  /**
   * Called by knobs/sliders/faders when touched or dragged.
   * 1. Parameter Follow: focuses Joker lane unless pinned.
   * 2. If `isAutomated` and NOT currently automation-recording, marks control Overridden (green indicator + Restore button).
   * 3. If `recordingArmed` and `isPlaying`, emits live write sample according to Touch/Latch/Write rules.
   */
  public notifyParameterTouched(params: {
    trackId: string;
    parameter: string;
    label?: string;
    value: number;
    isAutomated?: boolean;
    isPlaying?: boolean;
  }): void {
    const { trackId, parameter, label, value, isAutomated = false, isPlaying = false } = params;
    const key = this.makeKey(trackId, parameter);

    this.lastTouched = {
      trackId,
      parameter,
      label: label || getParameterDescriptor(parameter).label,
      timestamp: Date.now(),
    };

    if (!this.isTrackPinned(trackId)) {
      this.activeParamByTrack.set(trackId, parameter);
    }

    const normVal = clamp01(value);
    this.heldControls.set(key, { trackId, parameter, lastValue: normVal });

    if (this.recordingArmed && isPlaying) {
      this.overriddenParams.delete(key);
      this.dirtyRecordedKeys.add(key);
      if (this.recordingMode === 'latch' || this.recordingMode === 'write') {
        this.latchedControls.set(key, { trackId, parameter, lastValue: normVal });
      }
      this.recordCallbacks.forEach((cb) => cb(trackId, parameter, normVal));
    } else if (isAutomated) {
      this.overriddenParams.add(key);
    }

    this.emit();
  }

  public notifyParameterReleased(trackId: string, parameter: string): void {
    const key = this.makeKey(trackId, parameter);
    this.heldControls.delete(key);
    this.emit();
  }

  /**
   * Called each transport tick while playing & automation recording armed
   * so Touch (for held controls), Latch (for touched+held), and Write (all latched/active)
   * write continuous points cleanly.
   */
  public tickRecording(
    currentTrackId?: string,
    getCurrentValue?: (trackId: string, parameter: string) => number | undefined
  ): void {
    if (!this.recordingArmed) return;

    if (this.recordingMode === 'touch') {
      this.heldControls.forEach(({ trackId, parameter, lastValue }, key) => {
        this.dirtyRecordedKeys.add(key);
        const liveVal = getCurrentValue?.(trackId, parameter) ?? lastValue;
        this.recordCallbacks.forEach((cb) => cb(trackId, parameter, clamp01(liveVal)));
      });
    } else if (this.recordingMode === 'latch') {
      const merged = new Map([...this.latchedControls, ...this.heldControls]);
      merged.forEach(({ trackId, parameter, lastValue }, key) => {
        this.dirtyRecordedKeys.add(key);
        const liveVal = getCurrentValue?.(trackId, parameter) ?? lastValue;
        this.recordCallbacks.forEach((cb) => cb(trackId, parameter, clamp01(liveVal)));
      });
    } else if (this.recordingMode === 'write') {
      const merged = new Map([...this.latchedControls, ...this.heldControls]);
      if (currentTrackId) {
        const activeParam = this.getTrackActiveParameter(currentTrackId);
        const activeKey = this.makeKey(currentTrackId, activeParam);
        if (!merged.has(activeKey)) {
          const val = getCurrentValue?.(currentTrackId, activeParam) ?? 0.5;
          merged.set(activeKey, { trackId: currentTrackId, parameter: activeParam, lastValue: val });
        }
      }
      merged.forEach(({ trackId, parameter, lastValue }, key) => {
        this.dirtyRecordedKeys.add(key);
        const liveVal = getCurrentValue?.(trackId, parameter) ?? lastValue;
        this.recordCallbacks.forEach((cb) => cb(trackId, parameter, clamp01(liveVal)));
      });
    }
  }

  /**
   * Called when transport stops: runs RDP optimization on recorded lanes,
   * disarms Automation Record, and clears held/latched recording state.
   */
  public handleTransportStopped(): void {
    const wasArmed = this.recordingArmed;
    this.flushStopOptimization();
    this.recordingArmed = false;
    this.heldControls.clear();
    this.latchedControls.clear();
    if (wasArmed) {
      this.emit();
    }
  }

  private flushStopOptimization(): void {
    this.dirtyRecordedKeys.forEach((key) => {
      const idx = key.indexOf('::');
      if (idx > 0) {
        const trackId = key.slice(0, idx);
        const parameter = key.slice(idx + 2);
        this.optimizeCallbacks.forEach((cb) => cb(trackId, parameter));
      }
    });
    this.dirtyRecordedKeys.clear();
  }

  /**
   * Restores automated control for all manually overridden parameters (or a specific one).
   */
  public restoreAutomationControl(trackId?: string, parameter?: string): void {
    if (trackId && parameter) {
      this.overriddenParams.delete(this.makeKey(trackId, parameter));
    } else {
      this.overriddenParams.clear();
    }
    this.emit();
  }
}

export const automationFocusBus = new NeuroModAutomationFocusBus();
