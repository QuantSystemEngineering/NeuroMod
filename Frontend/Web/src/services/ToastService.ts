/**
 * NeuroMod Inline Toast Notification Service (UX-PRO-002)
 * Lightweight singleton event bus so audio import/export/DSP feedback is never silent.
 */

export type ToastLevel = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  level: ToastLevel;
  createdAt: number;
  durationMs: number;
}

type ToastListener = (toasts: ToastItem[]) => void;

class ToastService {
  private items: ToastItem[] = [];
  private listeners = new Set<ToastListener>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  private emit(): void {
    const snapshot = [...this.items];
    this.listeners.forEach((fn) => fn(snapshot));
  }

  public subscribe(listener: ToastListener): () => void {
    this.listeners.add(listener);
    listener([...this.items]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public show(message: string, level: ToastLevel = 'info', durationMs: number = 3800): string {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const item: ToastItem = { id, message, level, createdAt: Date.now(), durationMs };
    // Keep at most 5 visible toasts at once
    this.items = [...this.items.slice(-4), item];
    this.emit();

    if (durationMs > 0) {
      const t = setTimeout(() => this.dismiss(id), durationMs);
      this.timers.set(id, t);
    }
    return id;
  }

  public dismiss(id: string): void {
    const t = this.timers.get(id);
    if (t) {
      clearTimeout(t);
      this.timers.delete(id);
    }
    const next = this.items.filter((i) => i.id !== id);
    if (next.length !== this.items.length) {
      this.items = next;
      this.emit();
    }
  }

  public info(msg: string, ms?: number): string { return this.show(msg, 'info', ms); }
  public success(msg: string, ms?: number): string { return this.show(msg, 'success', ms); }
  public warning(msg: string, ms?: number): string { return this.show(msg, 'warning', ms ?? 4800); }
  public error(msg: string, ms?: number): string { return this.show(msg, 'error', ms ?? 6000); }
}

export const toastService = new ToastService();
