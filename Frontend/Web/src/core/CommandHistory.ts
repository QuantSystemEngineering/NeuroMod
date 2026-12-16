/**
 * CommandHistory.ts
 * DSGNRG DNB MIDI VST3 - Universal Command History Engine (Undo / Redo)
 * 
 * Supports undo/redo across:
 * - Arrangement note operations (add, delete, move, quantize)
 * - AI Music Orchestration generation swaps
 * - Genre template population
 * - Parameter and macro shifts
 */

import { toastService } from '../services/ToastService';

export interface Command {
  name: string;
  execute: () => void;
  undo: () => void;
  coalesceKey?: string;
}

interface StoredCommand extends Command {
  timestamp: number;
}

export class CommandHistory {
  private static instance: CommandHistory;
  private undoStack: StoredCommand[] = [];
  private redoStack: StoredCommand[] = [];
  private maxStackSize: number = 250;
  private listeners: Array<() => void> = [];

  private constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
          return;
        }
        // Ctrl+Z or Cmd+Z
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
          e.preventDefault();
          this.undo();
        }
        // Ctrl+Y or Ctrl+Shift+Z or Cmd+Shift+Z
        else if (
          ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
          ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
        ) {
          e.preventDefault();
          this.redo();
        }
      });
    }
  }

  public static getInstance(): CommandHistory {
    if (!CommandHistory.instance) {
      CommandHistory.instance = new CommandHistory();
    }
    return CommandHistory.instance;
  }

  public execute(command: Command): void {
    command.execute();
    this.record(command);
  }

  /**
   * Records an already-applied edit onto the global undo stack (supports coalescing rapid fader/drag edits).
   */
  public record(command: Command): void {
    const now = Date.now();
    const top = this.undoStack[this.undoStack.length - 1];
    if (
      command.coalesceKey &&
      top &&
      top.coalesceKey === command.coalesceKey &&
      now - top.timestamp < 700
    ) {
      // Keep original undo(), update execute() to latest state
      top.execute = command.execute;
      top.name = command.name;
      top.timestamp = now;
      this.redoStack = [];
      this.notify();
      return;
    }

    this.undoStack.push({ ...command, timestamp: now });
    if (Number.isFinite(this.maxStackSize) && this.undoStack.length > this.maxStackSize) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.notify();
  }

  public undo(): boolean {
    if (this.undoStack.length === 0) return false;
    const command = this.undoStack.pop()!;
    command.undo();
    this.redoStack.push(command);
    this.notify();
    toastService.info(`↶ Undo: ${command.name}`, 2000);
    return true;
  }

  public redo(): boolean {
    if (this.redoStack.length === 0) return false;
    const command = this.redoStack.pop()!;
    command.execute();
    this.undoStack.push(command);
    this.notify();
    toastService.info(`↷ Redo: ${command.name}`, 2000);
    return true;
  }

  public clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.notify();
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public getUndoName(): string | null {
    if (this.undoStack.length === 0) return null;
    return this.undoStack[this.undoStack.length - 1].name;
  }

  public getRedoName(): string | null {
    if (this.redoStack.length === 0) return null;
    return this.redoStack[this.redoStack.length - 1].name;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notify(): void {
    this.listeners.forEach(cb => {
      try {
        cb();
      } catch (err) {
        console.error('CommandHistory listener error:', err);
      }
    });
  }
}
