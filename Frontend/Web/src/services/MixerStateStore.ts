/**
 * Centralized Persistent Mixer State Store (Single Source of Truth)
 *
 * Ensures Mixer EQ, Aux Sends, Output Bus Routing, Remotes (R1/R2/R3),
 * Record Arm, and Aux Return Buses survive tab switches and stay 100% synced
 * between DnbMixer, MidiArrangeView2, and the native Tracktion C++ engine.
 */

import { DEFAULT_CHANNEL_EQ, type ChannelEqSettings } from '../components/ChannelEqThumbnail';
import { disableUnusedTrackSends } from '../types/MixViewTypes';
import type { AuxBus, ChannelRouting } from '../components/DnbMixer';

export interface MixerStateSnapshot {
  trackEq: Record<string, ChannelEqSettings>;
  routings: Record<string, ChannelRouting>;
  trackRemotes: Record<string, [number, number, number]>;
  auxBuses: AuxBus[];
  recordArmed: Record<string, boolean>;
}

const DEFAULT_AUX_BUSES: AuxBus[] = [
  {
    id: 'aux1',
    name: 'AUX 1: CRUSH',
    color: '#ef4444',
    volume: 0.72,
    muted: false,
    solo: false,
    fxType: 'Parallel Comp',
    fxParam: 'Drive',
    fxParamValue: 0.65,
  },
  {
    id: 'aux2',
    name: 'AUX 2: REVERB',
    color: '#06b6d4',
    volume: 0.68,
    muted: false,
    solo: false,
    fxType: 'Hall Reverb',
    fxParam: 'Decay',
    fxParamValue: 0.55,
  },
  {
    id: 'aux3',
    name: 'AUX 3: DELAY',
    color: '#10b981',
    volume: 0.62,
    muted: false,
    solo: false,
    fxType: 'Ping-Pong',
    fxParam: 'Feedback',
    fxParamValue: 0.45,
  },
  {
    id: 'aux4',
    name: 'AUX 4: GLUE',
    color: '#f59e0b',
    volume: 0.75,
    muted: false,
    solo: false,
    fxType: 'Bus Glue',
    fxParam: 'Threshold',
    fxParamValue: 0.5,
  },
];

export function createDefaultRouting(trackId: string, channel?: number): ChannelRouting {
  const defaultBus =
    channel === 10 || channel === 11 || channel === 12
      ? 'drum_bus'
      : channel === 1 || channel === 2
      ? 'bass_bus'
      : channel === 3 || channel === 4
      ? 'synth_bus'
      : 'master';

  return {
    trackId,
    outputBus: defaultBus,
    sends: { aux1: 0, aux2: 0, aux3: 0, aux4: 0 },
    sendsEnabled: { aux1: false, aux2: false, aux3: false, aux4: false },
    preFader: false,
    phaseInvert: false,
  };
}

type MixerStateListener = (snapshot: MixerStateSnapshot) => void;

class MixerStateStore {
  private state: MixerStateSnapshot = {
    trackEq: {},
    routings: {},
    trackRemotes: {},
    auxBuses: DEFAULT_AUX_BUSES.map((b) => ({ ...b })),
    recordArmed: {},
  };

  private listeners = new Set<MixerStateListener>();

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  public getSnapshot(): MixerStateSnapshot {
    return {
      trackEq: { ...this.state.trackEq },
      routings: { ...this.state.routings },
      trackRemotes: { ...this.state.trackRemotes },
      auxBuses: this.state.auxBuses.map((b) => ({ ...b })),
      recordArmed: { ...this.state.recordArmed },
    };
  }

  public subscribe(listener: MixerStateListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Ensure default routing entries exist for all provided tracks without overwriting user edits. */
  public ensureTracks(tracks: Array<{ id: string; channel?: number }>): void {
    let changed = false;
    const nextRoutings = { ...this.state.routings };
    for (const t of tracks) {
      if (!nextRoutings[t.id]) {
        nextRoutings[t.id] = createDefaultRouting(t.id, t.channel);
        changed = true;
      }
    }
    if (changed) {
      this.state = { ...this.state, routings: nextRoutings };
      this.emit();
    }
  }

  public getTrackEq(trackId: string): ChannelEqSettings {
    return this.state.trackEq[trackId] ?? DEFAULT_CHANNEL_EQ;
  }

  public setTrackEq(trackId: string, eq: ChannelEqSettings): void {
    this.state = {
      ...this.state,
      trackEq: { ...this.state.trackEq, [trackId]: { ...eq } },
    };
    this.emit();
  }

  public getRouting(trackId: string, channel?: number): ChannelRouting {
    return this.state.routings[trackId] ?? createDefaultRouting(trackId, channel);
  }

  public updateRouting(trackId: string, updates: Partial<ChannelRouting>, channel?: number): ChannelRouting {
    const cur = this.getRouting(trackId, channel);
    const next: ChannelRouting = {
      ...cur,
      ...updates,
      sends: updates.sends ? { ...cur.sends, ...updates.sends } : cur.sends,
      sendsEnabled: updates.sendsEnabled ? { ...cur.sendsEnabled, ...updates.sendsEnabled } : cur.sendsEnabled,
    };
    this.state = {
      ...this.state,
      routings: { ...this.state.routings, [trackId]: next },
    };
    this.emit();
    return next;
  }

  public updateSend(trackId: string, auxKey: keyof ChannelRouting['sends'], value: number, channel?: number): ChannelRouting {
    const cur = this.getRouting(trackId, channel);
    const clamped = Math.max(0, Math.min(1, value));
    const next: ChannelRouting = {
      ...cur,
      sends: { ...cur.sends, [auxKey]: clamped },
      sendsEnabled: { ...cur.sendsEnabled, [auxKey]: true },
    };
    this.state = {
      ...this.state,
      routings: { ...this.state.routings, [trackId]: next },
    };
    this.emit();
    return next;
  }

  public disableAllUnusedSends(): void {
    const nextRoutings: Record<string, ChannelRouting> = {};
    for (const [tid, r] of Object.entries(this.state.routings)) {
      nextRoutings[tid] = {
        ...r,
        sendsEnabled: disableUnusedTrackSends(r.sends, r.sendsEnabled) as ChannelRouting['sendsEnabled'],
      };
    }
    this.state = { ...this.state, routings: nextRoutings };
    this.emit();
  }

  public getRemotes(trackId: string): [number, number, number] {
    return this.state.trackRemotes[trackId] ?? [0.5, 0.5, 0.5];
  }

  public setRemote(trackId: string, remoteIdx: number, value: number): [number, number, number] {
    const cur = [...this.getRemotes(trackId)] as [number, number, number];
    const idx = Math.max(0, Math.min(2, remoteIdx));
    cur[idx] = Math.max(0, Math.min(1, value));
    this.state = {
      ...this.state,
      trackRemotes: { ...this.state.trackRemotes, [trackId]: cur },
    };
    this.emit();
    return cur;
  }

  public getAuxBuses(): AuxBus[] {
    return this.state.auxBuses.map((b) => ({ ...b }));
  }

  public updateAuxBus(auxId: string, updates: Partial<AuxBus>): void {
    this.state = {
      ...this.state,
      auxBuses: this.state.auxBuses.map((b) => (b.id === auxId ? { ...b, ...updates } : b)),
    };
    this.emit();
  }

  public toggleRecordArm(trackId: string): boolean {
    const nextVal = !this.state.recordArmed[trackId];
    this.state = {
      ...this.state,
      recordArmed: { ...this.state.recordArmed, [trackId]: nextVal },
    };
    this.emit();
    return nextVal;
  }

  public reset(): void {
    this.state = {
      trackEq: {},
      routings: {},
      trackRemotes: {},
      auxBuses: DEFAULT_AUX_BUSES.map((b) => ({ ...b })),
      recordArmed: {},
    };
    this.emit();
  }
}

export const mixerStateStore = new MixerStateStore();
