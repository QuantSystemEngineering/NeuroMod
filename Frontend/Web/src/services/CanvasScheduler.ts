type FrameCallback = (nowMs: number) => void;

interface ScheduledSubscriber {
  cb: FrameCallback;
  minIntervalMs: number;
  lastRunMs: number;
}

/**
 * Unified requestAnimationFrame coordinator for all canvas visualizers and telemetry polling.
 * Pauses automatically when 0 subscribers are active or when the page/WebView is hidden.
 */
class CanvasScheduler {
  private subscribers = new Map<string, ScheduledSubscriber>();
  private rafId: number | null = null;
  private isHidden = false;

  constructor() {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this.isHidden = Boolean(document.hidden);
      document.addEventListener('visibilitychange', () => {
        this.isHidden = Boolean(document.hidden);
        if (!this.isHidden && this.subscribers.size > 0) {
          this.ensureRunning();
        }
      });
    }
  }

  public register(id: string, cb: FrameCallback, targetFps: number = 60): () => void {
    const minIntervalMs = targetFps > 0 && targetFps < 60 ? 1000 / targetFps : 0;
    this.subscribers.set(id, { cb, minIntervalMs, lastRunMs: 0 });
    this.ensureRunning();

    return () => {
      this.subscribers.delete(id);
      if (this.subscribers.size === 0 && this.rafId !== null) {
        if (typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(this.rafId);
        }
        this.rafId = null;
      }
    };
  }

  public getSubscriberCount(): number {
    return this.subscribers.size;
  }

  private ensureRunning(): void {
    if (this.rafId !== null || this.isHidden || this.subscribers.size === 0) return;
    if (typeof requestAnimationFrame !== 'function') return;

    const tick = (nowMs: number) => {
      this.rafId = null;
      if (this.isHidden || this.subscribers.size === 0) return;

      this.subscribers.forEach((entry) => {
        if (entry.minIntervalMs <= 0 || nowMs - entry.lastRunMs >= entry.minIntervalMs) {
          entry.lastRunMs = nowMs;
          try {
            entry.cb(nowMs);
          } catch (_) {}
        }
      });

      if (!this.isHidden && this.subscribers.size > 0 && typeof requestAnimationFrame === 'function') {
        this.rafId = requestAnimationFrame(tick);
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }
}

export const canvasScheduler = new CanvasScheduler();
