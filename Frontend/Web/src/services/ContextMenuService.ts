/**
 * Global Contextual Right-Click Menu Service (UX-PRO-001)
 * Provides a single native-feel context menu across Arranger, MIDI Editor, and Mixer.
 */

export interface ContextMenuItem {
  label: string;
  icon?: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onClick: () => void;
}

export interface ContextMenuState {
  open: boolean;
  x: number;
  y: number;
  title?: string;
  items: ContextMenuItem[];
}

type ContextMenuListener = (state: ContextMenuState) => void;

const CLOSED_STATE: ContextMenuState = { open: false, x: 0, y: 0, items: [] };

class ContextMenuService {
  private state: ContextMenuState = CLOSED_STATE;
  private listeners = new Set<ContextMenuListener>();

  private emit(): void {
    const snap = { ...this.state };
    this.listeners.forEach((fn) => fn(snap));
  }

  public subscribe(listener: ContextMenuListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  public open(x: number, y: number, items: ContextMenuItem[], title?: string): void {
    this.state = { open: true, x, y, title, items };
    this.emit();
  }

  public close(): void {
    if (!this.state.open) return;
    this.state = CLOSED_STATE;
    this.emit();
  }
}

export const contextMenuService = new ContextMenuService();
