/**
 * Single authoritative owner of the Web Audio / Tone.js AudioContext.
 * Eliminates duplicate AudioContext creation, autoplay gesture races,
 * and concurrent Tone.start() calls across MidiEngine, DnbSamplerEngine,
 * DnbSoundSynthesizer, AudioEffectsEngine, MidiContext, and UI components.
 */

import * as Tone from 'tone';
import { installAudioKillSwitch } from './AudioKillSwitch';
import { DebugLogger } from '../services/DebugLogger';

export interface AudioContextConfig {
  latencyHint: AudioContextLatencyCategory;
  lookAhead: number;
  updateInterval: number;
}

const DEFAULT_CONFIG: AudioContextConfig = {
  latencyHint: 'interactive',
  lookAhead: 0.015,
  updateInterval: 0.01,
};

export class AudioContextManager {
  private static instance: AudioContextManager | null = null;

  private configured = false;
  private startPromise: Promise<AudioContext | null> | null = null;
  private fallbackRawContext: AudioContext | null = null;
  private stateListeners = new Set<(state: AudioContextState) => void>();

  private constructor() {}

  public static getInstance(): AudioContextManager {
    if (!AudioContextManager.instance) {
      AudioContextManager.instance = new AudioContextManager();
    }
    return AudioContextManager.instance;
  }

  /**
   * Ensures Tone.js has a single interactive AudioContext configured (synchronously, without starting audio).
   * Safe to call in headless/SSR/Vitest environments where window.AudioContext does not exist.
   */
  public ensureConfigured(config: Partial<AudioContextConfig> = {}): AudioContext | null {
    if (typeof window === 'undefined') {
      return null;
    }

    const merged: AudioContextConfig = { ...DEFAULT_CONFIG, ...config };

    if (!this.configured) {
      const hasAudioCtx =
        typeof (window as any).AudioContext !== 'undefined' ||
        typeof (window as any).webkitAudioContext !== 'undefined';

      if (hasAudioCtx && typeof Tone.setContext === 'function') {
        try {
          const existingRaw = this.tryGetToneRawContext();
          if (!existingRaw || existingRaw.state !== 'running') {
            Tone.setContext(
              new Tone.Context({
                latencyHint: merged.latencyHint,
                lookAhead: merged.lookAhead,
                updateInterval: merged.updateInterval,
              })
            );
          }
        } catch (err) {
          DebugLogger.warn('AudioContextManager', 'Tone.setContext deferred:', err);
        }
      }

      installAudioKillSwitch();
      this.configured = true;
    }

    return this.getRawContext();
  }

  /**
   * Idempotently unlocks and resumes the single shared AudioContext.
   * Coalesces concurrent calls (e.g. rapid user clicks / play + audition) into one promise.
   */
  public async ensureRunning(): Promise<AudioContext | null> {
    if (typeof window === 'undefined') {
      return null;
    }

    const raw = this.ensureConfigured();
    if (raw && raw.state === 'running') {
      return raw;
    }

    if (this.startPromise) {
      return this.startPromise;
    }

    this.startPromise = (async () => {
      try {
        if (typeof Tone.start === 'function') {
          await Tone.start();
        }
        const ctx = this.getRawContext();
        if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          await ctx.resume();
        }
        if (ctx) {
          this.notifyState(ctx.state);
        }
        return ctx;
      } catch (err) {
        DebugLogger.warn('AudioContextManager', 'AudioContext unlock deferred:', err);
        throw err;
      } finally {
        this.startPromise = null;
      }
    })();

    return this.startPromise;
  }

  /**
   * Returns the single raw Web Audio AudioContext (from Tone.js, or lazy fallback if needed).
   */
  public getRawContext(): AudioContext | null {
    const toneRaw = this.tryGetToneRawContext();
    if (toneRaw) {
      return toneRaw;
    }
    if (this.fallbackRawContext) {
      return this.fallbackRawContext;
    }
    if (typeof window !== 'undefined') {
      const Ctor = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (typeof Ctor === 'function') {
        try {
          this.fallbackRawContext = new Ctor();
          return this.fallbackRawContext;
        } catch (_) {
          return null;
        }
      }
    }
    return null;
  }

  public getSampleRate(): number {
    const ctx = this.getRawContext();
    return ctx && typeof ctx.sampleRate === 'number' && ctx.sampleRate > 0
      ? ctx.sampleRate
      : 44100;
  }

  public getState(): AudioContextState {
    const ctx = this.getRawContext();
    return ctx ? ctx.state : 'suspended';
  }

  public isRunning(): boolean {
    return this.getState() === 'running';
  }

  public isConfigured(): boolean {
    return this.configured;
  }

  public async suspend(): Promise<void> {
    const ctx = this.getRawContext();
    if (ctx && ctx.state === 'running' && typeof ctx.suspend === 'function') {
      await ctx.suspend();
      this.notifyState(ctx.state);
    }
  }

  public onStateChange(listener: (state: AudioContextState) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  /** Test-only reset helper */
  public static resetForTests(): void {
    AudioContextManager.instance = null;
  }

  private tryGetToneRawContext(): AudioContext | null {
    try {
      const toneCtx = typeof Tone.getContext === 'function' ? Tone.getContext() : (Tone as any).context;
      const raw = (toneCtx as any)?.rawContext ?? toneCtx;
      if (raw && typeof raw.sampleRate === 'number') {
        return raw as AudioContext;
      }
    } catch (_) {}
    return null;
  }

  private notifyState(state: AudioContextState): void {
    this.stateListeners.forEach((cb) => {
      try {
        cb(state);
      } catch (_) {}
    });
  }
}

export const audioContextManager = AudioContextManager.getInstance();
