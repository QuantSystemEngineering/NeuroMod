/**
 * EngineDocumentStore.ts (ARCH-P12-003: Layer 3 — Passive UI Projection Store)
 *
 * Enforces the 3-Layer Headless DAW boundary:
 *  - UI components dispatch unidirectional commands via engineDocumentStore.dispatch(type, payload)
 *  - Layer 1 (C++ ProjectDocument juce::ValueTree) mutates state & records Undo/Redo
 *  - Layer 2 (Headless Audio Engine) compiles an immutable Shadow Copy and swaps it lock-free
 *  - Layer 3 (React UI) renders strictly from the returned DocumentSnapshot projection
 */
import { JuceBridge } from './JuceBridge';

export interface DocumentTransportSnapshot {
  playing: boolean;
  bpm: number;
  loopEnabled: boolean;
  loopStartBeats: number;
  loopEndBeats: number;
  positionBeats: number;
}

export interface DocumentTrackSnapshot {
  index: number;
  name: string;
  channel: number;
  mute: boolean;
  solo: boolean;
  volume: number;
  pan: number;
  noteCount: number;
}

export interface DocumentSnapshot {
  transport: DocumentTransportSnapshot;
  routing: {
    masterGain: number;
    monoMonitor: boolean;
  };
  tracks: DocumentTrackSnapshot[];
  canUndo: boolean;
  canRedo: boolean;
}

type SnapshotListener = (snapshot: DocumentSnapshot) => void;

const createDefaultSnapshot = (): DocumentSnapshot => ({
  transport: {
    playing: false,
    bpm: 174,
    loopEnabled: false,
    loopStartBeats: 0,
    loopEndBeats: 16,
    positionBeats: 0,
  },
  routing: {
    masterGain: 1.0,
    monoMonitor: false,
  },
  tracks: [
    { index: 0, name: 'Kick', channel: 10, mute: false, solo: false, volume: 0.85, pan: 0, noteCount: 0 },
    { index: 1, name: 'Snare', channel: 11, mute: false, solo: false, volume: 0.85, pan: 0, noteCount: 0 },
    { index: 2, name: 'Breaks', channel: 12, mute: false, solo: false, volume: 0.85, pan: 0, noteCount: 0 },
    { index: 3, name: 'Sub 808', channel: 1, mute: false, solo: false, volume: 0.85, pan: 0, noteCount: 0 },
    { index: 4, name: 'Reese', channel: 2, mute: false, solo: false, volume: 0.85, pan: 0, noteCount: 0 },
    { index: 5, name: 'Pads', channel: 3, mute: false, solo: false, volume: 0.85, pan: 0, noteCount: 0 },
    { index: 6, name: 'Leads', channel: 4, mute: false, solo: false, volume: 0.85, pan: 0, noteCount: 0 },
    { index: 7, name: 'FX', channel: 5, mute: false, solo: false, volume: 0.85, pan: 0, noteCount: 0 },
  ],
  canUndo: false,
  canRedo: false,
});

class EngineDocumentStore {
  private snapshot: DocumentSnapshot = createDefaultSnapshot();
  private listeners = new Set<SnapshotListener>();

  public getSnapshot(): DocumentSnapshot {
    return this.snapshot;
  }

  public subscribe(fn: SnapshotListener): () => void {
    this.listeners.add(fn);
    fn(this.snapshot);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private publish(next: DocumentSnapshot): void {
    this.snapshot = next;
    this.listeners.forEach((fn) => fn(this.snapshot));
  }

  public async refresh(): Promise<DocumentSnapshot> {
    const bridge = JuceBridge.getInstance();
    if (bridge.isNative()) {
      const snap = await bridge.getDocumentSnapshot();
      if (snap) this.publish(snap);
    }
    return this.snapshot;
  }

  public async dispatch(type: string, payload: Record<string, unknown> = {}): Promise<DocumentSnapshot> {
    const bridge = JuceBridge.getInstance();
    if (bridge.isNative()) {
      const res = await bridge.dispatchDocumentCommand(type, payload);
      if (res?.snapshot) {
        this.publish(res.snapshot);
        return this.snapshot;
      }
    }

    // Browser / test simulation mirror
    const next: DocumentSnapshot = {
      ...this.snapshot,
      transport: { ...this.snapshot.transport },
      routing: { ...this.snapshot.routing },
      tracks: this.snapshot.tracks.map((t) => ({ ...t })),
    };

    if (type === 'transport.play') {
      next.transport.playing = true;
      if (typeof payload.bpm === 'number') next.transport.bpm = payload.bpm;
      if (typeof payload.positionBeats === 'number') next.transport.positionBeats = payload.positionBeats;
    } else if (type === 'transport.pause') {
      next.transport.playing = false;
    } else if (type === 'transport.stop') {
      next.transport.playing = false;
      next.transport.positionBeats = 0;
    } else if (type === 'transport.setBpm' && typeof payload.bpm === 'number') {
      next.transport.bpm = payload.bpm;
    } else if (type === 'transport.setLoop') {
      if (typeof payload.enabled === 'boolean') next.transport.loopEnabled = payload.enabled;
      if (typeof payload.startBeats === 'number') next.transport.loopStartBeats = payload.startBeats;
      if (typeof payload.endBeats === 'number') next.transport.loopEndBeats = payload.endBeats;
    } else if (type === 'track.setParams' && typeof payload.trackIndex === 'number') {
      const trk = next.tracks[payload.trackIndex];
      if (trk) {
        if (typeof payload.mute === 'boolean') trk.mute = payload.mute;
        if (typeof payload.solo === 'boolean') trk.solo = payload.solo;
        if (typeof payload.volume === 'number') trk.volume = payload.volume;
        if (typeof payload.pan === 'number') trk.pan = payload.pan;
      }
    }

    this.publish(next);
    return this.snapshot;
  }

  public async undo(): Promise<DocumentSnapshot> {
    const bridge = JuceBridge.getInstance();
    if (bridge.isNative()) {
      const snap = await bridge.documentUndo();
      if (snap) this.publish(snap);
    }
    return this.snapshot;
  }

  public async redo(): Promise<DocumentSnapshot> {
    const bridge = JuceBridge.getInstance();
    if (bridge.isNative()) {
      const snap = await bridge.documentRedo();
      if (snap) this.publish(snap);
    }
    return this.snapshot;
  }
}

export const engineDocumentStore = new EngineDocumentStore();
