import { useSyncExternalStore } from 'react';

type Listener = () => void;

class PlayheadStore {
  private beats = 0;
  private isPlaying = false;
  private listeners = new Set<Listener>();

  public getBeats = (): number => this.beats;

  public getIsPlaying = (): boolean => this.isPlaying;

  public setPlayhead(beats: number, isPlaying?: boolean): void {
    const nextBeats = Number.isFinite(beats) ? Math.max(0, beats) : 0;
    const nextPlaying = isPlaying !== undefined ? isPlaying : this.isPlaying;
    if (nextBeats === this.beats && nextPlaying === this.isPlaying) {
      return;
    }
    this.beats = nextBeats;
    this.isPlaying = nextPlaying;
    this.notify();
  }

  public setBeats(beats: number): void {
    this.setPlayhead(beats);
  }

  public setIsPlaying(isPlaying: boolean): void {
    if (isPlaying === this.isPlaying) return;
    this.isPlaying = isPlaying;
    this.notify();
  }

  public subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private notify(): void {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (_) {}
    });
  }
}

export const playheadStore = new PlayheadStore();

export function usePlayheadBeats(): number {
  return useSyncExternalStore(
    playheadStore.subscribe,
    playheadStore.getBeats,
    playheadStore.getBeats
  );
}

export function usePlayheadPlaying(): boolean {
  return useSyncExternalStore(
    playheadStore.subscribe,
    playheadStore.getIsPlaying,
    playheadStore.getIsPlaying
  );
}
