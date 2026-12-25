/**
 * UiHintService.ts (UX-P10-002: Ableton-Style Live Contextual Info & Shortcut Hint Bar)
 * Lightweight pub-sub service so hovering any studio control, slider, or module
 * immediately displays a clear plain-English explanation + keyboard shortcut in the bottom bar.
 */

export interface UiHint {
  title: string;
  description: string;
  shortcut?: string;
}

type HintListener = (hint: UiHint | null) => void;

class UiHintService {
  private currentHint: UiHint | null = null;
  private listeners = new Set<HintListener>();

  public subscribe(fn: HintListener): () => void {
    this.listeners.add(fn);
    fn(this.currentHint);
    return () => {
      this.listeners.delete(fn);
    };
  }

  public setHint(hint: UiHint | null): void {
    this.currentHint = hint;
    this.listeners.forEach((fn) => fn(this.currentHint));
  }

  public clearHint(): void {
    if (this.currentHint === null) return;
    this.currentHint = null;
    this.listeners.forEach((fn) => fn(null));
  }

  public getHint(): UiHint | null {
    return this.currentHint;
  }
}

export const uiHintService = new UiHintService();
