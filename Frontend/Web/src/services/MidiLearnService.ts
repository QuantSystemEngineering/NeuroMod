/**
 * MidiLearnService.ts (STD-003: Hardware MIDI Controller Mapping & MIDI Learn)
 * Supports Web MIDI API + native JUCE CC events, persists CC bindings in localStorage.
 */
import { JuceBridge } from './JuceBridge';
import { toastService } from './ToastService';

export interface MidiMapping {
  targetId: string;
  label: string;
  channel: number; // 0..15 (-1 = omni)
  cc: number;      // 0..127
}

type ValueCallback = (norm01: number) => void;
type LearnListener = (mappings: MidiMapping[], armedTarget: { targetId: string; label: string } | null) => void;

const STORAGE_KEY = 'neuromod_midi_learn_v1';

class MidiLearnService {
  private mappings: MidiMapping[] = [];
  private callbacks = new Map<string, ValueCallback>();
  private armed: { targetId: string; label: string; cb: ValueCallback } | null = null;
  private listeners = new Set<LearnListener>();
  private initialized = false;

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) this.mappings = parsed;
      }
    } catch (_) {}
  }

  private saveToStorage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.mappings));
    } catch (_) {}
  }

  private emit(): void {
    const snap = [...this.mappings];
    const armedInfo = this.armed ? { targetId: this.armed.targetId, label: this.armed.label } : null;
    this.listeners.forEach((fn) => fn(snap, armedInfo));
  }

  public init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    // 1. Web MIDI API hardware inputs
    const nav = navigator as unknown as { requestMIDIAccess?: () => Promise<any> };
    if (typeof nav.requestMIDIAccess === 'function') {
      void nav
        .requestMIDIAccess()
        .then((access) => {
          access.inputs.forEach((input: any) => {
            input.onmidimessage = (msg: { data: Uint8Array }) => {
              if (!msg.data || msg.data.length < 3) return;
              const status = msg.data[0];
              if ((status & 0xf0) === 0xb0) {
                const channel = status & 0x0f;
                const cc = msg.data[1] & 0x7f;
                const val = (msg.data[2] & 0x7f) / 127;
                this.handleIncomingCC(channel, cc, val);
              }
            };
          });
        })
        .catch(() => {});
    }

    // 2. Native JUCE MIDI CC bridge events
    try {
      JuceBridge.getInstance().on('midiCC', (ev: { channel?: number; cc?: number; value?: number }) => {
        if (typeof ev?.cc === 'number' && typeof ev?.value === 'number') {
          const norm = ev.value > 1 ? ev.value / 127 : ev.value;
          this.handleIncomingCC(ev.channel ?? 0, ev.cc, Math.max(0, Math.min(1, norm)));
        }
      });
    } catch (_) {}
  }

  public subscribe(fn: LearnListener): () => void {
    this.init();
    this.listeners.add(fn);
    const armedInfo = this.armed ? { targetId: this.armed.targetId, label: this.armed.label } : null;
    fn([...this.mappings], armedInfo);
    return () => {
      this.listeners.delete(fn);
    };
  }

  public registerTarget(targetId: string, cb: ValueCallback): void {
    this.callbacks.set(targetId, cb);
  }

  public armLearn(targetId: string, label: string, cb: ValueCallback): void {
    this.init();
    this.callbacks.set(targetId, cb);
    this.armed = { targetId, label, cb };
    this.emit();
    toastService.info(`🎛️ MIDI Learn armed for "${label}" — twist any hardware knob/fader`, 5000);
  }

  public cancelLearn(): void {
    if (!this.armed) return;
    this.armed = null;
    this.emit();
  }

  public removeMapping(targetId: string): void {
    this.mappings = this.mappings.filter((m) => m.targetId !== targetId);
    this.saveToStorage();
    this.emit();
  }

  public handleIncomingCC(channel: number, cc: number, norm01: number): void {
    if (this.armed) {
      const { targetId, label } = this.armed;
      this.mappings = [
        ...this.mappings.filter((m) => m.targetId !== targetId),
        { targetId, label, channel, cc },
      ];
      this.armed = null;
      this.saveToStorage();
      this.emit();
      toastService.success(`🎛️ Bound CC ${cc} (Ch ${channel + 1}) → ${label}`);
    }

    for (const m of this.mappings) {
      if (m.cc === cc && (m.channel === -1 || m.channel === channel)) {
        const cb = this.callbacks.get(m.targetId);
        if (cb) cb(norm01);
      }
    }
  }

  public getMappings(): MidiMapping[] {
    return [...this.mappings];
  }
}

export const midiLearnService = new MidiLearnService();
