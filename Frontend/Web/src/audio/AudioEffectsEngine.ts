import * as Tone from 'tone';
import { audioContextManager } from './AudioContextManager';
import { DebugLogger } from '../services/DebugLogger';

export type CompatibleInstrument =
  | Tone.PolySynth
  | Tone.MonoSynth
  | Tone.Synth
  | Tone.NoiseSynth
  | Tone.MembraneSynth
  | Tone.FMSynth
  | Tone.PluckSynth;

export interface AudioEffect {
  id: string;
  type: 'reverb' | 'delay' | 'filter' | 'distortion' | 'chorus' | 'compressor' | 'eq' | 'bitcrusher';
  enabled: boolean;
  parameters: Record<string, number>;
  wetness?: number;
}

export class AudioEffectsEngine {
  private effectChains: Map<string, Tone.ToneAudioNode[]> = new Map();
  private effectInstances: Map<string, Tone.ToneAudioNode> = new Map();

  constructor() {
    DebugLogger.debug('AudioEffectsEngine', 'Audio Effects Engine initialized');
  }

  // Create effect instance based on type and parameters
  createEffect(effect: AudioEffect): Tone.ToneAudioNode | null {
    audioContextManager.ensureConfigured();
    try {
      switch (effect.type) {
        case 'reverb':
          return this.createReverb(effect.parameters);

        case 'delay':
          return this.createDelay(effect.parameters);

        case 'filter':
          return this.createFilter(effect.parameters);

        case 'distortion':
          return this.createDistortion(effect.parameters);

        case 'chorus':
          return this.createChorus(effect.parameters);

        case 'compressor':
          return this.createCompressor(effect.parameters);

        case 'eq':
          return this.createEQ(effect.parameters);

        case 'bitcrusher':
          return this.createBitcrusher(effect.parameters);

        default:
          console.warn(`Unknown effect type: ${effect.type}`);
          return null;
      }
    } catch (error) {
      console.error(`Failed to create ${effect.type} effect:`, error);
      return null;
    }
  }

  // Reverb Effect
  private createReverb(params: Record<string, number>): Tone.Reverb {
    const reverb = new Tone.Reverb({
      decay: params.decay || 1.5,
      wet: params.wet || 0.3,
      preDelay: params.preDelay || 0.01
    });
    return reverb;
  }

  // Delay Effect
  private createDelay(params: Record<string, number>): Tone.FeedbackDelay {
    const delay = new Tone.FeedbackDelay({
      delayTime: params.time || 0.25,
      feedback: params.feedback || 0.3,
      wet: params.wet || 0.2,
      maxDelay: params.maxDelay || 1
    });
    return delay;
  }

  // Filter Effect
  private createFilter(params: Record<string, number>): Tone.Filter {
    const filterTypes = ['lowpass', 'highpass', 'bandpass', 'notch'] as const;
    const filter = new Tone.Filter({
      frequency: params.frequency || 1000,
      Q: params.resonance || 1,
      type: (filterTypes[Math.floor(params.type || 0)] || 'lowpass') as any,
      rolloff: -12
    });
    return filter;
  }

  // Distortion Effect
  private createDistortion(params: Record<string, number>): Tone.Distortion {
    const distortion = new Tone.Distortion({
      distortion: params.amount || 0.4,
      oversample: (params.oversample > 0.5 ? '4x' : 'none') as any,
      wet: params.wet || 1
    });
    return distortion;
  }

  // Chorus Effect
  private createChorus(params: Record<string, number>): Tone.Chorus {
    const chorus = new Tone.Chorus({
      frequency: params.rate || 1.5,
      delayTime: params.delay || 2.5,
      depth: params.depth || 0.5,
      type: 'sine',
      spread: 180,
      wet: params.wet || 0.3
    });
    chorus.start();
    return chorus;
  }

  // Compressor Effect
  private createCompressor(params: Record<string, number>): Tone.Compressor {
    const compressor = new Tone.Compressor({
      threshold: params.threshold || -24,
      ratio: params.ratio || 4,
      attack: params.attack || 0.003,
      release: params.release || 0.1,
      knee: params.knee || 30
    });
    return compressor;
  }

  // EQ Effect (3-band)
  private createEQ(params: Record<string, number>): Tone.EQ3 {
    const eq = new Tone.EQ3({
      low: params.low || 0,
      mid: params.mid || 0,
      high: params.high || 0,
      lowFrequency: params.lowFreq || 400,
      highFrequency: params.highFreq || 2500
    });
    return eq;
  }

  // Bitcrusher Effect
  private createBitcrusher(params: Record<string, number>): Tone.BitCrusher {
    const bits = Math.max(1, Math.min(16, Math.floor(params.bits || 4)));
    return new Tone.BitCrusher(bits);
  }

  // Apply effects chain to a track
  applyEffectsChain(trackId: string, effects: AudioEffect[], inputNode: Tone.ToneAudioNode, outputNode: Tone.ToneAudioNode): void {
    this.removeEffectsChain(trackId);

    if (!effects || effects.length === 0) {
      inputNode.connect(outputNode);
      return;
    }

    const effectNodes: Tone.ToneAudioNode[] = [];

    effects.forEach(effect => {
      if (effect.enabled) {
        const effectNode = this.createEffect(effect);
        if (effectNode) {
          effectNodes.push(effectNode);
          this.effectInstances.set(effect.id, effectNode);
        }
      }
    });

    if (effectNodes.length === 0) {
      inputNode.connect(outputNode);
      return;
    }

    let currentNode: Tone.ToneAudioNode = inputNode;
    effectNodes.forEach((effectNode, index) => {
      currentNode.connect(effectNode);
      currentNode = effectNode;
      if (index === effectNodes.length - 1) {
        effectNode.connect(outputNode);
      }
    });
    this.effectChains.set(trackId, effectNodes);
  }

  removeEffectsChain(trackId: string): void {
    const existingChain = this.effectChains.get(trackId);
    if (existingChain) {
      existingChain.forEach(node => {
        try {
          node.disconnect();
          if ('dispose' in node && typeof node.dispose === 'function') {
            node.dispose();
          }
        } catch (error) {
          console.warn('Error disposing effect node:', error);
        }
      });
      this.effectChains.delete(trackId);
    }
  }

  updateEffectParameters(effectId: string, parameters: Record<string, number>): void {
    const effectNode = this.effectInstances.get(effectId);
    if (!effectNode) return;

    try {
      Object.entries(parameters).forEach(([param, value]) => {
        if (param in effectNode && effectNode[param as keyof typeof effectNode] !== undefined) {
          const target = effectNode[param as keyof typeof effectNode];

          if (target && typeof target === 'object' && 'rampTo' in target && typeof (target as { rampTo: unknown }).rampTo === 'function') {
            (target as { rampTo: (v: number, t: number) => void }).rampTo(value, 0.015);
          } else if (target && typeof target === 'object' && 'value' in target) {
            (target as { value: number }).value = value;
          } else if (typeof target === 'number') {
            (effectNode as any)[param] = value;
          }
        }
      });
    } catch (error) {
      console.error(`Failed to update parameters for effect ${effectId}:`, error);
    }
  }

  getDefaultParameters(effectType: string): Record<string, number> {
    const defaults: Record<string, Record<string, number>> = {
      reverb: { roomSize: 0.5, decay: 1.5, wet: 0.3, preDelay: 0.01 },
      delay: { time: 0.25, feedback: 0.3, wet: 0.2, maxDelay: 1 },
      filter: { frequency: 1000, resonance: 1, type: 0 },
      distortion: { amount: 0.4, oversample: 1, wet: 1 },
      chorus: { rate: 1.5, delay: 2.5, depth: 0.5, wet: 0.3 },
      compressor: { threshold: -24, ratio: 4, attack: 0.003, release: 0.1, knee: 30 },
      eq: { low: 0, mid: 0, high: 0, lowFreq: 400, highFreq: 2500 },
      bitcrusher: { bits: 4 }
    };

    return defaults[effectType] || {};
  }

  dispose(): void {
    this.effectChains.forEach((chain, trackId) => {
      this.removeEffectsChain(trackId);
    });

    this.effectInstances.forEach((node, effectId) => {
      try {
        node.disconnect();
        if ('dispose' in node && typeof node.dispose === 'function') {
          node.dispose();
        }
      } catch (error) {
        console.warn('Error disposing effect node:', error);
      }
    });

    this.effectChains.clear();
    this.effectInstances.clear();

    console.log('🎛️ Audio Effects Engine disposed');
  }

  /**
   * Instantly silences all active feedback loops, reverb tails, and delay buffers.
   */
  private silencedBackup: Map<any, { feedback?: number; wet?: number }> = new Map();

  silenceAllEffects(): void {
    this.effectInstances.forEach((node) => {
      try {
        if (this.silencedBackup.has(node)) return; // already silenced, keep original values
        if (node instanceof Tone.FeedbackDelay) {
          this.silencedBackup.set(node, { feedback: node.feedback.value, wet: node.wet.value });
          if (typeof node.feedback.rampTo === 'function') node.feedback.rampTo(0, 0.012);
          else node.feedback.value = 0;
          if (typeof node.wet.rampTo === 'function') node.wet.rampTo(0, 0.012);
          else node.wet.value = 0;
        } else if (node instanceof Tone.Reverb) {
          this.silencedBackup.set(node, { wet: node.wet.value });
          if (typeof node.wet.rampTo === 'function') node.wet.rampTo(0, 0.012);
          else node.wet.value = 0;
        }
      } catch (_) {}
    });
  }

  /** Restores the feedback / wet values captured by silenceAllEffects() (call on play). */
  restoreAllEffects(): void {
    this.silencedBackup.forEach((saved, node) => {
      try {
        if (saved.feedback !== undefined) {
          if (typeof node.feedback?.rampTo === 'function') node.feedback.rampTo(saved.feedback, 0.012);
          else node.feedback.value = saved.feedback;
        }
        if (saved.wet !== undefined) {
          if (typeof node.wet?.rampTo === 'function') node.wet.rampTo(saved.wet, 0.012);
          else node.wet.value = saved.wet;
        }
      } catch (_) {}
    });
    this.silencedBackup.clear();
  }
}

export class VSTInstrumentFactory {
  private instruments: Map<string, CompatibleInstrument> = new Map();

  createInstrument(type: string, options: any = {}): CompatibleInstrument {
    let instrument: CompatibleInstrument;

    switch (type) {
      case 'basic-synth':
        instrument = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.1, decay: 0.2, sustain: 0.5, release: 0.8 },
          ...options
        });
        break;

      case 'mono-bass':
        instrument = new Tone.MonoSynth({
          oscillator: { type: 'square' },
          envelope: { attack: 0.02, decay: 0.1, sustain: 0.3, release: 1.2 },
          filter: { Q: 6, frequency: 150, rolloff: -24 },
          ...options
        });
        break;

      case 'poly-pad':
        instrument = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sine' },
          envelope: { attack: 0.8, decay: 0.5, sustain: 0.8, release: 2.0 },
          ...options
        });
        break;

      case 'fm-synth':
        instrument = new Tone.FMSynth({
          harmonicity: 3,
          modulationIndex: 10,
          detune: 0,
          oscillator: { type: 'sine' },
          envelope: { attack: 0.01, decay: 0.01, sustain: 1, release: 0.5 },
          modulation: { type: 'square' },
          modulationEnvelope: { attack: 0.5, decay: 0.0, sustain: 1, release: 0.5 },
          ...options
        });
        break;

      case 'pluck-synth':
        instrument = new Tone.PluckSynth({
          attackNoise: 1,
          dampening: 4000,
          resonance: 0.7,
          ...options
        });
        break;

      case 'noise-synth':
        instrument = new Tone.NoiseSynth({
          noise: { type: 'white' },
          envelope: { attack: 0.005, decay: 0.1, sustain: 0.0 },
          ...options
        });
        break;

      case 'vintage-organ':
        instrument = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sine' },
          envelope: { attack: 0.02, decay: 0.1, sustain: 0.9, release: 0.2 },
          ...options
        });
        break;

      case 'string-ensemble':
        instrument = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.3, decay: 0.2, sustain: 0.8, release: 1.5 },
          filter: { Q: 1, frequency: 2000, rolloff: -12 },
          ...options
        });
        break;

      case 'lead-synth':
        instrument = new Tone.MonoSynth({
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.01, decay: 0.3, sustain: 0.4, release: 0.8 },
          filter: { Q: 6, frequency: 1000, rolloff: -24 },
          ...options
        });
        break;

      case 'drum-machine':
      default:
        instrument = new Tone.NoiseSynth({
          noise: { type: 'brown' },
          envelope: { attack: 0.005, decay: 0.1, sustain: 0.0 }
        });
        break;
    }

    return instrument;
  }

  getInstrument(id: string): CompatibleInstrument | undefined {
    return this.instruments.get(id);
  }

  setInstrument(id: string, instrument: CompatibleInstrument): void {
    const oldInstrument = this.instruments.get(id);
    if (oldInstrument) {
      oldInstrument.dispose();
    }
    this.instruments.set(id, instrument);
  }

  dispose(): void {
    this.instruments.forEach(instrument => {
      try {
        instrument.dispose();
      } catch (error) {
        console.warn('Error disposing instrument:', error);
      }
    });
    this.instruments.clear();
  }
}