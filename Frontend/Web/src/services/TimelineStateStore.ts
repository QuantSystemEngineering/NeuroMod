/**
 * Bitmask-filtered timeline state store modeled after MAGDA's TimelineController.hpp.
 * Allows UI components to subscribe only to specific change categories (Zoom, Scroll,
 * Loop, Selection) without re-rendering on high-frequency playhead ticks.
 */
export const TimelineChangeFlags = {
  None: 0,
  Zoom: 1 << 0,
  Scroll: 1 << 1,
  Playhead: 1 << 2,
  Selection: 1 << 3,
  Loop: 1 << 4,
  All: 0xffffffff,
} as const;

export type TimelineChangeFlag = number;

export interface TimelineSnapshot {
  zoomX: number;
  scrollX: number;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  selectedClipId: string | null;
  selectedTrackIndex: number | null;
}

type TimelineListener = (state: TimelineSnapshot, flags: TimelineChangeFlag) => void;

interface Subscription {
  mask: TimelineChangeFlag;
  listener: TimelineListener;
}

class TimelineStateStore {
  private state: TimelineSnapshot = {
    zoomX: 1,
    scrollX: 0,
    loopEnabled: false,
    loopStart: 0,
    loopEnd: 16,
    selectedClipId: null,
    selectedTrackIndex: null,
  };

  private subscriptions = new Set<Subscription>();

  public getState(): Readonly<TimelineSnapshot> {
    return this.state;
  }

  public update(patch: Partial<TimelineSnapshot>, flags: TimelineChangeFlag): void {
    this.state = { ...this.state, ...patch };
    this.subscriptions.forEach((sub) => {
      if ((sub.mask & flags) !== 0) {
        try {
          sub.listener(this.state, flags);
        } catch (_) {}
      }
    });
  }

  public subscribe(mask: TimelineChangeFlag, listener: TimelineListener): () => void {
    const sub: Subscription = { mask, listener };
    this.subscriptions.add(sub);
    return () => {
      this.subscriptions.delete(sub);
    };
  }
}

export const timelineStateStore = new TimelineStateStore();
