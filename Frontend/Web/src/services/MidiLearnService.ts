/**
 * MidiLearnService.ts (STD-003 & MIDI-LEARN-001: Universal Hardware MIDI Controller Mapping)
 * Supports Web MIDI API + native JUCE lock-free CC & Note-On events, Global MIDI Map Mode (Ctrl+M),
 * per-mapping Min/Max/Invert/Curve/Toggle shaping, and open .nmmidi.json preset import/export.
 */
import { JuceBridge } from './JuceBridge';
import { toastService } from './ToastService';

export type MidiMessageKind = 'cc' | 'note';
export type MidiCurveType = 'linear' | 'log' | 'exp';
export type MidiControlMode = 'continuous' | 'toggle' | 'momentary';

export interface MidiMapping {
  targetId: string;
  label: string;
  module: string;
  kind: MidiMessageKind;
  channel: number; // 0..15 (-1 = omni)
  cc: number;      // 0..127 (CC number or MIDI Note number)
  min: number;     // 0..1 output minimum
  max: number;     // 0..1 output maximum
  invert: boolean;
  curve: MidiCurveType;
  mode: MidiControlMode;
}

export interface RegisterTargetOptions {
  label?: string;
  module?: string;
  mode?: MidiControlMode;
}

type ValueCallback = (norm01: number) => void;
type LearnListener = (
  mappings: MidiMapping[],
  armedTarget: { targetId: string; label: string; module: string } | null,
  mapMode: boolean
) => void;

const STORAGE_KEY = 'neuromod_midi_learn_v2';
const LEGACY_STORAGE_KEY = 'neuromod_midi_learn_v1';

export function applyMappingCurve(norm01: number, mapping: Pick<MidiMapping, 'min' | 'max' | 'invert' | 'curve'>): number {
  let v = Math.max(0, Math.min(1, norm01));
  if (mapping.invert) v = 1 - v;
  if (mapping.curve === 'log') {
    v = Math.sqrt(v);
  } else if (mapping.curve === 'exp') {
    v = v * v;
  }
  const min = Math.max(0, Math.min(1, mapping.min));
  const max = Math.max(0, Math.min(1, mapping.max));
  return min + v * (max - min);
}

class MidiLearnService {
  private mappings: MidiMapping[] = [];
  private callbacks = new Map<string, ValueCallback>();
  private toggleStates = new Map<string, boolean>();
  private armed: { targetId: string; label: string; module: string; mode: MidiControlMode; cb: ValueCallback } | null = null;
  private mapMode = false;
  private listeners = new Set<LearnListener>();
  private initialized = false;

  constructor() {
    this.loadFromStorage();
  }

  private normalizeMapping(raw: Partial<MidiMapping>): MidiMapping | null {
    if (!raw || typeof raw.targetId !== 'string' || typeof raw.cc !== 'number') return null;
    return {
      targetId: raw.targetId,
      label: typeof raw.label === 'string' ? raw.label : raw.targetId,
      module: typeof raw.module === 'string' ? raw.module : 'General',
      kind: raw.kind === 'note' ? 'note' : 'cc',
      channel: typeof raw.channel === 'number' ? raw.channel : 0,
      cc: Math.max(0, Math.min(127, Math.round(raw.cc))),
      min: typeof raw.min === 'number' ? Math.max(0, Math.min(1, raw.min)) : 0,
      max: typeof raw.max === 'number' ? Math.max(0, Math.min(1, raw.max)) : 1,
      invert: Boolean(raw.invert),
      curve: raw.curve === 'log' || raw.curve === 'exp' ? raw.curve : 'linear',
      mode: raw.mode === 'toggle' || raw.mode === 'momentary' ? raw.mode : 'continuous',
    };
  }

  private loadFromStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.mappings = parsed
            .map((m) => this.normalizeMapping(m))
            .filter((m): m is MidiMapping => m !== null);
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  private saveToStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.mappings));
    } catch {
      // ignore storage errors
    }
  }

  private emit(): void {
    const snap = [...this.mappings];
    const armedInfo = this.armed
      ? { targetId: this.armed.targetId, label: this.armed.label, module: this.armed.module }
      : null;
    this.listeners.forEach((fn) => fn(snap, armedInfo, this.mapMode));
  }

  public init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    // 1. Web MIDI API hardware inputs (CC 0xB0 + Note-On 0x90)
    const nav = navigator as unknown as { requestMIDIAccess?: () => Promise<any> };
    if (typeof nav.requestMIDIAccess === 'function') {
      void nav
        .requestMIDIAccess()
        .then((access) => {
          const bindInput = (input: any) => {
            input.onmidimessage = (msg: { data: Uint8Array }) => {
              if (!msg.data || msg.data.length < 3) return;
              const status = msg.data[0];
              const type = status & 0xf0;
              const channel = status & 0x0f;
              const d1 = msg.data[1] & 0x7f;
              const d2 = msg.data[2] & 0x7f;
              if (type === 0xb0) {
                this.handleIncomingMidi('cc', channel, d1, d2 / 127);
              } else if (type === 0x90 && d2 > 0) {
                this.handleIncomingMidi('note', channel, d1, d2 / 127);
              }
            };
          };
          access.inputs.forEach(bindInput);
          access.onstatechange = () => access.inputs.forEach(bindInput);
        })
        .catch(() => {});
    }

    // 2. Native JUCE lock-free MIDI CC & Note bridge events
    try {
      const bridge = JuceBridge.getInstance();
      bridge.on('midiCC', (ev: { channel?: number; cc?: number; value?: number }) => {
        if (typeof ev?.cc === 'number' && typeof ev?.value === 'number') {
          const norm = ev.value > 1 ? ev.value / 127 : ev.value;
          this.handleIncomingMidi('cc', ev.channel ?? 0, ev.cc, Math.max(0, Math.min(1, norm)));
        }
      });
      bridge.on('midiNote', (ev: { channel?: number; note?: number; velocity?: number }) => {
        if (typeof ev?.note === 'number') {
          const vel = typeof ev.velocity === 'number' ? (ev.velocity > 1 ? ev.velocity / 127 : ev.velocity) : 1;
          if (vel > 0) {
            this.handleIncomingMidi('note', ev.channel ?? 0, ev.note, Math.max(0, Math.min(1, vel)));
          }
        }
      });
    } catch {
      // ignore
    }
  }

  public subscribe(fn: LearnListener): () => void {
    this.init();
    this.listeners.add(fn);
    const armedInfo = this.armed
      ? { targetId: this.armed.targetId, label: this.armed.label, module: this.armed.module }
      : null;
    fn([...this.mappings], armedInfo, this.mapMode);
    return () => {
      this.listeners.delete(fn);
    };
  }

  public isMapMode(): boolean {
    return this.mapMode;
  }

  public setMapMode(active: boolean): void {
    this.init();
    this.mapMode = active;
    if (!active) this.armed = null;
    this.emit();
  }

  public toggleMapMode(): boolean {
    this.setMapMode(!this.mapMode);
    return this.mapMode;
  }

  public registerTarget(targetId: string, cb: ValueCallback): void {
    this.callbacks.set(targetId, cb);
  }

  public unregisterTarget(targetId: string): void {
    this.callbacks.delete(targetId);
  }

  public armLearn(
    targetId: string,
    label: string,
    cb: ValueCallback,
    opts?: RegisterTargetOptions
  ): void {
    this.init();
    this.callbacks.set(targetId, cb);
    this.armed = {
      targetId,
      label,
      module: opts?.module ?? 'General',
      mode: opts?.mode ?? 'continuous',
      cb,
    };
    this.emit();
    toastService.info(`🎹 MIDI Learn armed for "${label}" — twist any CC knob or press a MIDI pad`, 5000);
  }

  public cancelLearn(): void {
    if (!this.armed) return;
    this.armed = null;
    this.emit();
  }

  public updateMapping(targetId: string, patch: Partial<Omit<MidiMapping, 'targetId'>>): void {
    this.mappings = this.mappings.map((m) =>
      m.targetId === targetId ? { ...m, ...patch } : m
    );
    this.saveToStorage();
    this.emit();
  }

  public removeMapping(targetId: string): void {
    this.mappings = this.mappings.filter((m) => m.targetId !== targetId);
    this.saveToStorage();
    this.emit();
  }

  public clearAllMappings(): void {
    this.mappings = [];
    this.armed = null;
    this.saveToStorage();
    this.emit();
  }

  public getMappingForTarget(targetId: string): MidiMapping | undefined {
    return this.mappings.find((m) => m.targetId === targetId);
  }

  /** Backward-compatible CC entry point */
  public handleIncomingCC(channel: number, cc: number, norm01: number): void {
    this.handleIncomingMidi('cc', channel, cc, norm01);
  }

  public handleIncomingMidi(kind: MidiMessageKind, channel: number, num: number, norm01: number): void {
    const clampedNum = Math.max(0, Math.min(127, Math.round(num)));
    const clampedVal = Math.max(0, Math.min(1, norm01));

    if (this.armed) {
      const { targetId, label, module, mode } = this.armed;
      const newMapping: MidiMapping = {
        targetId,
        label,
        module,
        kind,
        channel,
        cc: clampedNum,
        min: 0,
        max: 1,
        invert: false,
        curve: 'linear',
        mode: kind === 'note' && mode === 'continuous' ? 'toggle' : mode,
      };
      this.mappings = [
        ...this.mappings.filter((m) => m.targetId !== targetId),
        newMapping,
      ];
      this.armed = null;
      this.saveToStorage();
      this.emit();
      const tag = kind === 'note' ? `Note ${clampedNum}` : `CC ${clampedNum}`;
      toastService.success(`🎹 Bound ${tag} (Ch ${channel + 1}) → ${label}`);
    }

    for (const m of this.mappings) {
      if (m.kind === kind && m.cc === clampedNum && (m.channel === -1 || m.channel === channel)) {
        const cb = this.callbacks.get(m.targetId);
        if (!cb) continue;

        if (m.mode === 'toggle') {
          if (clampedVal >= 0.5) {
            const nextOn = !(this.toggleStates.get(m.targetId) ?? false);
            this.toggleStates.set(m.targetId, nextOn);
            cb(nextOn ? m.max : m.min);
          }
        } else if (m.mode === 'momentary') {
          cb(clampedVal >= 0.5 ? m.max : m.min);
        } else {
          cb(applyMappingCurve(clampedVal, m));
        }
      }
    }
  }

  public exportMappingsJson(): string {
    return JSON.stringify(
      {
        schema: 'neuromod-midi-map-v1',
        exportedAt: new Date().toISOString(),
        mappings: this.mappings,
      },
      null,
      2
    );
  }

  public importMappingsJson(jsonStr: string): number {
    const parsed = JSON.parse(jsonStr);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.mappings) ? parsed.mappings : [];
    const valid = list
      .map((m: Partial<MidiMapping>) => this.normalizeMapping(m))
      .filter((m: MidiMapping | null): m is MidiMapping => m !== null);
    this.mappings = valid;
    this.saveToStorage();
    this.emit();
    return valid.length;
  }

  public getMappings(): MidiMapping[] {
    return [...this.mappings];
  }
}

export const midiLearnService = new MidiLearnService();
