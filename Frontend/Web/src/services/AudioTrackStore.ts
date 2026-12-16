/**
 * Shared Reactive Audio Track Store (MIXER-PRO-001 + AUDIO-PRO-002)
 * Keeps Dedicated Audio Tracks 1:1 synced between MidiArrangeView2, DnbMixer, and C++ AudioTrackEngine.
 */
import { JuceBridge } from './JuceBridge';

export interface AudioTrackDef {
  index: number;
  name: string;
  isMono: boolean;
  muted: boolean;
  solo: boolean;
  recordArmed: boolean;
  monitorMode: 'off' | 'auto' | 'in';
  inputSource: string;
  outputBus: 'Master' | 'Drum Bus' | 'Bass Bus' | 'Music Bus';
  volume: number;
  pan: number;
  phaseInvert: boolean;
  color: string;
  sends: {
    aux1: number;
    aux2: number;
    aux3: number;
    aux4: number;
  };
}

const DEFAULT_AUDIO_COLORS = ['#38bdf8', '#34d399', '#a78bfa', '#f472b6', '#fbbf24', '#fb7185'];

export function createDefaultAudioTrack(index: number, isMono: boolean = false): AudioTrackDef {
  return {
    index,
    name: `Audio ${index + 1}`,
    isMono,
    muted: false,
    solo: false,
    recordArmed: false,
    monitorMode: 'auto',
    inputSource: 'Mic/Line 1-2',
    outputBus: 'Master',
    volume: 1.0,
    pan: 0.0,
    phaseInvert: false,
    color: DEFAULT_AUDIO_COLORS[index % DEFAULT_AUDIO_COLORS.length],
    sends: { aux1: 0, aux2: 0, aux3: 0, aux4: 0 },
  };
}

type AudioTrackListener = (tracks: AudioTrackDef[]) => void;

class AudioTrackStore {
  private tracks: AudioTrackDef[] = [createDefaultAudioTrack(0, false)];
  private listeners = new Set<AudioTrackListener>();

  private emit(): void {
    const snap = [...this.tracks];
    this.listeners.forEach((fn) => fn(snap));
  }

  public getTracks(): AudioTrackDef[] {
    return [...this.tracks];
  }

  public subscribe(listener: AudioTrackListener): () => void {
    this.listeners.add(listener);
    listener([...this.tracks]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public addTrack(isMono: boolean = false): AudioTrackDef {
    const nextIdx = this.tracks.reduce((m, t) => Math.max(m, t.index), -1) + 1;
    const created = createDefaultAudioTrack(nextIdx, isMono);
    this.tracks = [...this.tracks, created];
    const jb = JuceBridge.getInstance();
    if (jb.isNative()) {
      void jb.setAudioTrackParams(nextIdx, created.muted, created.solo, created.volume, created.pan, created.phaseInvert);
      if (isMono) {
        void jb.setAudioTrackMono(nextIdx, true);
      }
    }
    this.emit();
    return created;
  }

  public ensureTrack(index: number, isMono: boolean = false): void {
    if (this.tracks.some((t) => t.index === index)) return;
    this.tracks = [...this.tracks, createDefaultAudioTrack(index, isMono)].sort((a, b) => a.index - b.index);
    this.emit();
  }

  public removeTrack(index: number): void {
    const next = this.tracks.filter((t) => t.index !== index);
    if (next.length !== this.tracks.length) {
      this.tracks = next;
      const jb = JuceBridge.getInstance();
      if (jb.isNative()) {
        void jb.invoke('removeAudioTrack', index);
      }
      this.emit();
    }
  }

  public updateTrack(index: number, patch: Partial<AudioTrackDef>): void {
    let changed = false;
    this.tracks = this.tracks.map((t) => {
      if (t.index !== index) return t;
      changed = true;
      const next: AudioTrackDef = {
        ...t,
        ...patch,
        sends: patch.sends ? { ...t.sends, ...patch.sends } : t.sends,
      };
      const jb = JuceBridge.getInstance();
      if (jb.isNative()) {
        if (patch.isMono !== undefined) {
          void jb.setAudioTrackMono(index, next.isMono);
        }
        if (
          patch.muted !== undefined ||
          patch.solo !== undefined ||
          patch.volume !== undefined ||
          patch.pan !== undefined ||
          patch.phaseInvert !== undefined
        ) {
          void jb.setAudioTrackParams(index, next.muted, next.solo, next.volume, next.pan, next.phaseInvert);
        }
        if (patch.recordArmed !== undefined) {
          void jb.setRecordArmed(next.recordArmed);
        }
      }
      return next;
    });
    if (changed) this.emit();
  }
}

export const audioTrackStore = new AudioTrackStore();
