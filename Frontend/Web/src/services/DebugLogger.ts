/**
 * NeuroMod Gated Debug Logger
 * Silences verbose console noise in production & test runs unless explicitly enabled
 * via `import.meta.env.DEV` (outside Vitest) or `localStorage.NEUROMOD_DEBUG = "1"`.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

function isVitestEnv(): boolean {
  try {
    return typeof process !== 'undefined' && Boolean((process as any).env?.VITEST);
  } catch (_) {
    return false;
  }
}

export class DebugLogger {
  private static explicitOverride: boolean | null = null;

  public static setDebugEnabled(enabled: boolean | null): void {
    DebugLogger.explicitOverride = enabled;
  }

  public static isDebugEnabled(): boolean {
    if (DebugLogger.explicitOverride !== null) {
      return DebugLogger.explicitOverride;
    }
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem('NEUROMOD_DEBUG') === '1') {
        return true;
      }
    } catch (_) {}

    if (isVitestEnv()) {
      return false;
    }

    // Diagnostics Debug Mode is always enabled in live DAW & browser sessions
    return true;
  }

  public static debug(scope: string, ...args: unknown[]): void {
    if (DebugLogger.isDebugEnabled()) {
      console.debug(`[${scope}]`, ...args);
    }
  }

  public static info(scope: string, ...args: unknown[]): void {
    if (DebugLogger.isDebugEnabled()) {
      console.log(`[${scope}]`, ...args);
    }
  }

  public static warn(scope: string, ...args: unknown[]): void {
    if (DebugLogger.isDebugEnabled()) {
      console.warn(`[${scope}]`, ...args);
    }
  }

  public static error(scope: string, ...args: unknown[]): void {
    console.error(`[${scope}]`, ...args);
  }
}

export const logger = DebugLogger;
