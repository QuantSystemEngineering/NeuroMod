import { useSyncExternalStore } from 'react';
import { DebugLogger } from './DebugLogger';

type Listener = () => void;

const EMPTY_LOGS: string[] = [];

class LogStore {
  private logs: string[] = EMPTY_LOGS;
  private listeners = new Set<Listener>();

  public addLog(message: string, type: 'info' | 'error' | 'success' = 'info'): void {
    const timestamp = new Date().toLocaleTimeString();
    const entry = `[${timestamp}] ${message}`;
    this.logs = [...this.logs.slice(-9), entry];
    if (type === 'error') {
      DebugLogger.error('LogStore', message);
    } else {
      DebugLogger.info('LogStore', `[${type.toUpperCase()}]`, message);
    }
    this.notify();
  }

  public clear(): void {
    if (this.logs.length === 0) return;
    this.logs = EMPTY_LOGS;
    this.notify();
  }

  public getLogs = (): string[] => this.logs;

  public getLatest = (): string =>
    this.logs.length > 0 ? this.logs[this.logs.length - 1] : '⚡ NeuroMod Engine Ready';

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

export const logStore = new LogStore();

export function useLogEntries(): string[] {
  return useSyncExternalStore(logStore.subscribe, logStore.getLogs, logStore.getLogs);
}

export function useLatestLog(): string {
  return useSyncExternalStore(logStore.subscribe, logStore.getLatest, logStore.getLatest);
}
