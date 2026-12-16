/**
 * Diff-based keyboard shortcut persistence modeled after MAGDA's KeyMappingStore
 * (g:/magda-core/magda/daw/ui/state/KeyMappingStore.hpp).
 * Stores only user overrides relative to code-defined defaults so new defaults
 * automatically appear on upgrade without clobbering custom bindings.
 */
export type DawCommandId =
  | 'transport.togglePlay'
  | 'dock.pianoRoll'
  | 'dock.mixer'
  | 'dock.tracktion'
  | 'dock.looper'
  | 'edit.selectAll'
  | 'edit.delete'
  | 'edit.undo'
  | 'edit.redo';

export const DEFAULT_KEY_BINDINGS: Record<DawCommandId, string> = {
  'transport.togglePlay': 'Space',
  'dock.pianoRoll': 'Alt+1',
  'dock.mixer': 'Alt+2',
  'dock.tracktion': 'Alt+3',
  'dock.looper': 'Alt+4',
  'edit.selectAll': 'Ctrl+A',
  'edit.delete': 'Delete',
  'edit.undo': 'Ctrl+Z',
  'edit.redo': 'Ctrl+Y',
};

const STORAGE_KEY = 'neuromod.keyMappingOverrides.v1';

class KeyMappingStore {
  private overrides: Partial<Record<DawCommandId, string>> = {};

  constructor() {
    this.restore();
  }

  public restore(): void {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (!raw) {
        this.overrides = {};
        return;
      }
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        this.overrides = parsed as Partial<Record<DawCommandId, string>>;
      }
    } catch (_) {
      this.overrides = {};
    }
  }

  public getBinding(command: DawCommandId): string {
    return this.overrides[command] ?? DEFAULT_KEY_BINDINGS[command];
  }

  public setOverride(command: DawCommandId, combo: string): void {
    if (combo === DEFAULT_KEY_BINDINGS[command]) {
      delete this.overrides[command];
    } else {
      this.overrides[command] = combo;
    }
    this.persist();
  }

  public resetToDefaults(): void {
    this.overrides = {};
    this.persist();
  }

  public getOverrides(): Readonly<Partial<Record<DawCommandId, string>>> {
    return this.overrides;
  }

  private persist(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      if (Object.keys(this.overrides).length === 0) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.overrides));
      }
    } catch (_) {}
  }
}

export const keyMappingStore = new KeyMappingStore();
