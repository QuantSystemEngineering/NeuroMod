/**
 * RAIDEN ALIEN DNB DAW - DNB Multi-Mode Sampler Engine & Kit Architecture
 * 
 * Features:
 * 1. Central Zero-Copy Sample Buffer Cache Pool (Shared PCM memory).
 * 2. Three Specialized Operational Modes:
 *    - 'oneshot': Fixed pitch trigger with transient pitch envelope (+/- 24st) & choke groups (Kick, Snare, FX).
 *    - 'slice': Transient chop mode mapping break slices across keys C1..D#2 (Ch 12 Breaks).
 *    - 'chromatic': Repitched multi-sample playback across full octave keyboard with loop points.
 * 3. Procedural Synthetic Fallback Generator:
 *    Generates authentic, high-impact punchy kicks (808 sine pitch-drop), layered snappy snares (noise + tuned body),
 *    closed/open hats, and chopped break slices entirely in WebAudio without requiring external network WAV files.
 * 4. Factory DNB Drum Kits (Neurofunk Heavyweight, Liquid Soul, 1996 Jungle Amen).
 */

import * as Tone from 'tone';
import { audioContextManager } from './AudioContextManager';
import { JuceBridge } from '../services/JuceBridge';
import { DebugLogger } from '../services/DebugLogger';

export type SamplerMode = 'oneshot' | 'slice' | 'chromatic';

export interface SamplerVoiceParams {
  sampleId: string;
  name: string;
  mode: SamplerMode;
  rootNote: number; // e.g. 36 (C1)
  pitchTune: number; // semitones (-24 to +24)
  pitchEnvAmount: number; // transient punch (-24 to +24 semitones)
  pitchEnvDecay: number; // seconds (0.01 - 0.5s)
  startOffset: number; // 0.0 - 1.0 (sample start position)
  endOffset: number; // 0.0 - 1.0 (sample end position)
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  volume: number; // 0 - 1.0
  pan: number; // -1 to +1
  chokeGroup?: number; // e.g. 1 for hi-hats
  reverse: boolean;
  sliceCount?: number; // for slice mode
}

export interface DnbDrumKit {
  id: string;
  name: string;
  genre: 'neuro' | 'liquid' | 'jungle';
  description: string;
  voices: Record<number, SamplerVoiceParams>; // Mapped by channel: 10=Kick, 11=Snare, 12=Breaks, 1=Sub, etc.
}

export class DnbSamplerEngine {
  private static instance: DnbSamplerEngine;

  // Central Zero-Copy PCM AudioBuffer Pool & Cached Reversed Buffers
  private bufferPool: Map<string, AudioBuffer> = new Map();
  private reversedBufferCache: Map<AudioBuffer, Map<string, AudioBuffer>> = new Map();
  private static readonly MAX_ACTIVE_VOICES = 32;

  // Active Kit State
  private currentKitId: string = 'neuro_heavyweight';
  private trackVoiceConfigs: Map<number, SamplerVoiceParams> = new Map();

  // Active playing WebAudio nodes for choke group & polyphony cap management
  private activeChokeNodes: Map<number, AudioBufferSourceNode[]> = new Map();
  // All active playing buffer source nodes & gain nodes for click-free fade-out on stop/pause
  private allActiveSources: Set<AudioBufferSourceNode> = new Set();
  private activeSourceGains: Map<AudioBufferSourceNode, GainNode> = new Map();
  private activeVoiceQueue: AudioBufferSourceNode[] = [];

  // Master Gain & Output
  private masterOutput: Tone.Gain | null = null;
  private isBuffersInitialized: boolean = false;

  private constructor() {
    this.loadKit('neuro_heavyweight');
  }

  public static getInstance(): DnbSamplerEngine {
    if (!DnbSamplerEngine.instance) {
      DnbSamplerEngine.instance = new DnbSamplerEngine();
    }
    return DnbSamplerEngine.instance;
  }

  private ensureAudioInitialized(): void {
    audioContextManager.ensureConfigured();
    if (!this.masterOutput) {
      this.masterOutput = new Tone.Gain(0.9).toDestination();
    }
    if (!this.isBuffersInitialized) {
      this.initializeDefaultBuffers();
      this.isBuffersInitialized = true;
    }
  }

  // ============================================================================
  // PROCEDURAL HIGH-QUALITY DNB SAMPLE SYNTHESIZER (Fallback Buffer Generator)
  // ============================================================================

  /**
   * Generates procedural studio-grade DNB drums directly into AudioBuffers
   */
  private initializeDefaultBuffers(): void {
    const rawContext = audioContextManager.getRawContext();
    const sampleRate = rawContext?.sampleRate || 44100;

    // Generate essential core drums synchronously for instant first-click response
    this.bufferPool.set('synth_neuro_kick', this.createSyntheticKick(sampleRate, 0.35, 240, 46));
    this.bufferPool.set('synth_neuro_snare', this.createSyntheticSnare(sampleRate, 0.3, 196, 0.7));
    this.bufferPool.set('synth_hihat_closed', this.createSyntheticHiHat(sampleRate, 0.08, false));

    // Chunk secondary sample synthesis asynchronously so startup never stalls main thread
    const tasks: Array<() => void> = [
      () => { if (!this.bufferPool.has('synth_liquid_kick')) this.bufferPool.set('synth_liquid_kick', this.createSyntheticKick(sampleRate, 0.4, 170, 52)); },
      () => { if (!this.bufferPool.has('synth_liquid_snare')) this.bufferPool.set('synth_liquid_snare', this.createSyntheticSnare(sampleRate, 0.25, 230, 0.4)); },
      () => { if (!this.bufferPool.has('synth_hihat_open')) this.bufferPool.set('synth_hihat_open', this.createSyntheticHiHat(sampleRate, 0.38, true)); },
      () => { if (!this.bufferPool.has('synth_amen_loop')) this.bufferPool.set('synth_amen_loop', this.createSyntheticBreakbeat(sampleRate, 1.38)); },
      () => { if (!this.bufferPool.has('synth_sub_sine')) this.bufferPool.set('synth_sub_sine', this.createSyntheticSub(sampleRate, 1.2, 46.25)); },
      () => { if (!this.bufferPool.has('synth_reese_stab')) this.bufferPool.set('synth_reese_stab', this.createSyntheticReeseStab(sampleRate, 1.5, 73.42)); },
      () => { if (!this.bufferPool.has('synth_fx_riser')) this.bufferPool.set('synth_fx_riser', this.createSyntheticFx(sampleRate, 2.0)); },
    ];
    let idx = 0;
    const scheduleNext = () => {
      if (idx >= tasks.length) return;
      const runBatch = () => {
        const end = Math.min(tasks.length, idx + 2);
        while (idx < end) {
          tasks[idx++]();
        }
        if (idx < tasks.length) scheduleNext();
      };
      if (typeof window !== 'undefined' && typeof (window as any).requestIdleCallback === 'function') {
        (window as any).requestIdleCallback(runBatch, { timeout: 60 });
      } else {
        setTimeout(runBatch, 0);
      }
    };
    scheduleNext();
  }

  private ensureSampleBufferSync(sampleId: string): AudioBuffer | undefined {
    const existing = this.bufferPool.get(sampleId);
    if (existing) return existing;
    const rawContext = audioContextManager.getRawContext();
    if (!rawContext || typeof rawContext.createBuffer !== 'function') return undefined;
    const sr = rawContext.sampleRate || 44100;
    let buf: AudioBuffer | undefined;
    if (sampleId === 'synth_liquid_kick') buf = this.createSyntheticKick(sr, 0.4, 170, 52);
    else if (sampleId === 'synth_liquid_snare') buf = this.createSyntheticSnare(sr, 0.25, 230, 0.4);
    else if (sampleId === 'synth_hihat_open') buf = this.createSyntheticHiHat(sr, 0.38, true);
    else if (sampleId === 'synth_amen_loop') buf = this.createSyntheticBreakbeat(sr, 1.38);
    else if (sampleId === 'synth_sub_sine') buf = this.createSyntheticSub(sr, 1.2, 46.25);
    else if (sampleId === 'synth_reese_stab') buf = this.createSyntheticReeseStab(sr, 1.5, 73.42);
    else if (sampleId === 'synth_fx_riser') buf = this.createSyntheticFx(sr, 2.0);
    if (buf) this.bufferPool.set(sampleId, buf);
    return buf;
  }

  private createSyntheticKick(sr: number, lengthSec: number, startFreq: number, endFreq: number): AudioBuffer {
    const ctx = audioContextManager.getRawContext() as AudioContext;
    const length = Math.floor(sr * lengthSec);
    const buffer = ctx.createBuffer(2, length, sr);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const progress = i / length;
      // Exponential pitch envelope
      const freq = endFreq + (startFreq - endFreq) * Math.exp(-progress * 18);
      phase += (2 * Math.PI * freq) / sr;

      // Amplitude envelope: snappy attack, punchy decay
      const amp = Math.exp(-progress * 7.5);

      // Add transient beater click on first 3ms
      const click = i < sr * 0.003 ? (Math.random() * 2 - 1) * 0.6 : 0;
      const val = (Math.sin(phase) + click) * amp;

      // Soft saturate
      const sat = Math.tanh(val * 1.4);
      left[i] = sat;
      right[i] = sat;
    }
    return buffer;
  }

  private createSyntheticSnare(sr: number, lengthSec: number, fundamental: number, noiseRatio: number): AudioBuffer {
    const ctx = audioContextManager.getRawContext() as AudioContext;
    const length = Math.floor(sr * lengthSec);
    const buffer = ctx.createBuffer(2, length, sr);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    let phase = 0;
    for (let i = 0; i < length; i++) {
      const progress = i / length;
      const toneFreq = fundamental * (1 + 0.6 * Math.exp(-progress * 25));
      phase += (2 * Math.PI * toneFreq) / sr;

      const toneAmp = Math.exp(-progress * 14) * (1 - noiseRatio);
      const tone = Math.sin(phase) * toneAmp;

      // White noise for snare wire rattle
      const noiseAmp = Math.exp(-progress * 8.5) * noiseRatio;
      const noiseL = (Math.random() * 2 - 1) * noiseAmp;
      const noiseR = (Math.random() * 2 - 1) * noiseAmp;

      left[i] = Math.tanh((tone + noiseL) * 1.5);
      right[i] = Math.tanh((tone + noiseR) * 1.5);
    }
    return buffer;
  }

  private createSyntheticHiHat(sr: number, lengthSec: number, isOpen: boolean): AudioBuffer {
    const ctx = audioContextManager.getRawContext() as AudioContext;
    const length = Math.floor(sr * lengthSec);
    const buffer = ctx.createBuffer(2, length, sr);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    const decayRate = isOpen ? 6.0 : 35.0;

    for (let i = 0; i < length; i++) {
      const progress = i / length;
      const amp = Math.exp(-progress * decayRate);
      // High-pass metallic noise simulation
      const noise = (Math.random() * 2 - 1) * amp * 0.8;
      left[i] = noise;
      right[i] = noise * 0.95;
    }
    return buffer;
  }

  private createSyntheticSub(sr: number, lengthSec: number, freq: number): AudioBuffer {
    const ctx = audioContextManager.getRawContext() as AudioContext;
    const length = Math.floor(sr * lengthSec);
    const buffer = ctx.createBuffer(2, length, sr);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    let phase = 0;
    for (let i = 0; i < length; i++) {
      const progress = i / length;
      phase += (2 * Math.PI * freq) / sr;
      const amp = Math.min(1.0, i / (sr * 0.005)) * Math.exp(-progress * 1.5); // 5ms attack
      // Pure sine with 2nd harmonic saturation
      const val = Math.sin(phase) + 0.15 * Math.sin(phase * 2);
      left[i] = val * amp * 0.95;
      right[i] = val * amp * 0.95;
    }
    return buffer;
  }

  private createSyntheticReeseStab(sr: number, lengthSec: number, freq: number): AudioBuffer {
    const ctx = audioContextManager.getRawContext() as AudioContext;
    const length = Math.floor(sr * lengthSec);
    const buffer = ctx.createBuffer(2, length, sr);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    const detune1 = freq * 0.988;
    const detune2 = freq * 1.012;
    let ph1 = 0, ph2 = 0;

    for (let i = 0; i < length; i++) {
      const progress = i / length;
      ph1 += (2 * Math.PI * detune1) / sr;
      ph2 += (2 * Math.PI * detune2) / sr;
      const saw1 = ((ph1 % (2 * Math.PI)) / Math.PI) - 1;
      const saw2 = ((ph2 % (2 * Math.PI)) / Math.PI) - 1;
      const amp = Math.exp(-progress * 1.8);
      const valL = Math.tanh((saw1 + saw2 * 0.5) * 1.3) * amp;
      const valR = Math.tanh((saw2 + saw1 * 0.5) * 1.3) * amp;
      left[i] = valL * 0.7;
      right[i] = valR * 0.7;
    }
    return buffer;
  }

  private createSyntheticBreakbeat(sr: number, lengthSec: number): AudioBuffer {
    const ctx = audioContextManager.getRawContext() as AudioContext;
    const length = Math.floor(sr * lengthSec);
    const buffer = ctx.createBuffer(2, length, sr);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    // Construct a classic 16-step Amen-style shuffle in buffer
    const stepLen = length / 16;
    for (let step = 0; step < 16; step++) {
      const offset = Math.floor(step * stepLen);
      const isKick = step === 0 || step === 10;
      const isSnare = step === 4 || step === 12;
      const isGhost = step === 7 || step === 14;

      for (let s = 0; s < stepLen && (offset + s) < length; s++) {
        const idx = offset + s;
        const progress = s / stepLen;
        let v = 0;
        if (isKick) {
          const kFreq = 160 * Math.exp(-progress * 15) + 48;
          v = Math.sin((2 * Math.PI * kFreq * s) / sr) * Math.exp(-progress * 8);
        } else if (isSnare) {
          const noise = (Math.random() * 2 - 1) * Math.exp(-progress * 9);
          const tone = Math.sin((2 * Math.PI * 210 * s) / sr) * Math.exp(-progress * 12);
          v = (noise * 0.7 + tone * 0.3) * 1.2;
        } else if (isGhost) {
          v = (Math.random() * 2 - 1) * Math.exp(-progress * 18) * 0.45;
        } else {
          // shuffle hi-hat
          v = (Math.random() * 2 - 1) * Math.exp(-progress * 30) * 0.25;
        }
        left[idx] += v;
        right[idx] += v * (step % 2 === 0 ? 0.9 : 1.1);
      }
    }
    return buffer;
  }

  private createSyntheticFx(sr: number, lengthSec: number): AudioBuffer {
    const ctx = audioContextManager.getRawContext() as AudioContext;
    const length = Math.floor(sr * lengthSec);
    const buffer = ctx.createBuffer(2, length, sr);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    for (let i = 0; i < length; i++) {
      const progress = i / length;
      const noise = Math.random() * 2 - 1;
      const sweep = Math.sin(2 * Math.PI * (100 + 3000 * Math.pow(progress, 2)) * (i / sr));
      const amp = Math.pow(progress, 1.5) * 0.6;
      left[i] = (noise * 0.5 + sweep * 0.5) * amp;
      right[i] = (noise * 0.5 + sweep * 0.5) * amp;
    }
    return buffer;
  }

  // ============================================================================
  // FACTORY DRUM KITS
  // ============================================================================

  public static readonly FACTORY_KITS: DnbDrumKit[] = [
    {
      id: 'neuro_heavyweight',
      name: '⚡ Neurofunk Heavyweight',
      genre: 'neuro',
      description: 'Ultra-compressed, punchy clipped kick, layered 200Hz snare, and modulated Reese stabs.',
      voices: {
        10: {
          sampleId: 'synth_neuro_kick',
          name: 'Neuro Punch Kick',
          mode: 'oneshot',
          rootNote: 36,
          pitchTune: 0,
          pitchEnvAmount: 18,
          pitchEnvDecay: 0.04,
          startOffset: 0,
          endOffset: 1.0,
          attack: 0.001,
          decay: 0.32,
          sustain: 0,
          release: 0.05,
          volume: 0.95,
          pan: 0,
          reverse: false
        },
        11: {
          sampleId: 'synth_neuro_snare',
          name: '200Hz Snap Snare',
          mode: 'oneshot',
          rootNote: 38,
          pitchTune: 0,
          pitchEnvAmount: 8,
          pitchEnvDecay: 0.02,
          startOffset: 0,
          endOffset: 1.0,
          attack: 0.001,
          decay: 0.28,
          sustain: 0,
          release: 0.05,
          volume: 0.9,
          pan: 0,
          reverse: false
        },
        12: {
          sampleId: 'synth_amen_loop',
          name: 'Amen Slicer Matrix',
          mode: 'slice',
          rootNote: 36, // C1 starts slice 0
          pitchTune: 2,
          pitchEnvAmount: 0,
          pitchEnvDecay: 0,
          startOffset: 0,
          endOffset: 1.0,
          attack: 0.001,
          decay: 0.4,
          sustain: 0.8,
          release: 0.1,
          volume: 0.85,
          pan: 0,
          reverse: false,
          sliceCount: 16
        },
        1: {
          sampleId: 'synth_sub_sine',
          name: 'Pure Sub Sine (46Hz)',
          mode: 'chromatic',
          rootNote: 24, // C1
          pitchTune: 0,
          pitchEnvAmount: 0,
          pitchEnvDecay: 0,
          startOffset: 0,
          endOffset: 1.0,
          attack: 0.005,
          decay: 0.8,
          sustain: 1.0,
          release: 0.2,
          volume: 1.0,
          pan: 0,
          reverse: false
        },
        2: {
          sampleId: 'synth_reese_stab',
          name: 'Detuned Reese Stab',
          mode: 'chromatic',
          rootNote: 38, // D2
          pitchTune: 0,
          pitchEnvAmount: 2,
          pitchEnvDecay: 0.08,
          startOffset: 0,
          endOffset: 1.0,
          attack: 0.01,
          decay: 0.6,
          sustain: 0.7,
          release: 0.25,
          volume: 0.85,
          pan: 0,
          reverse: false
        },
        5: {
          sampleId: 'synth_fx_riser',
          name: 'Noise Sweep & Crash',
          mode: 'oneshot',
          rootNote: 60,
          pitchTune: 0,
          pitchEnvAmount: 0,
          pitchEnvDecay: 0,
          startOffset: 0,
          endOffset: 1.0,
          attack: 0.01,
          decay: 1.8,
          sustain: 0,
          release: 0.4,
          volume: 0.8,
          pan: 0,
          reverse: false
        }
      }
    },
    {
      id: 'liquid_soul',
      name: '🌊 Liquid Soul & Roller',
      genre: 'liquid',
      description: 'Organic warm kick, acoustic rimshot snare, airy high-end shuffles, and deep rolling subs.',
      voices: {
        10: {
          sampleId: 'synth_liquid_kick',
          name: 'Warm Deep Kick',
          mode: 'oneshot',
          rootNote: 36,
          pitchTune: -1,
          pitchEnvAmount: 12,
          pitchEnvDecay: 0.05,
          startOffset: 0,
          endOffset: 1.0,
          attack: 0.002,
          decay: 0.38,
          sustain: 0,
          release: 0.08,
          volume: 0.9,
          pan: 0,
          reverse: false
        },
        11: {
          sampleId: 'synth_liquid_snare',
          name: 'Woody Rim Snare',
          mode: 'oneshot',
          rootNote: 38,
          pitchTune: 1,
          pitchEnvAmount: 4,
          pitchEnvDecay: 0.02,
          startOffset: 0,
          endOffset: 1.0,
          attack: 0.001,
          decay: 0.25,
          sustain: 0,
          release: 0.06,
          volume: 0.88,
          pan: 0,
          reverse: false
        },
        12: {
          sampleId: 'synth_hihat_closed',
          name: 'Roller Shuffles',
          mode: 'oneshot',
          rootNote: 42,
          pitchTune: 0,
          pitchEnvAmount: 0,
          pitchEnvDecay: 0,
          startOffset: 0,
          endOffset: 1.0,
          attack: 0.001,
          decay: 0.12,
          sustain: 0,
          release: 0.02,
          volume: 0.78,
          pan: 0.15,
          reverse: false
        },
        1: {
          sampleId: 'synth_sub_sine',
          name: 'Round Sub Bass',
          mode: 'chromatic',
          rootNote: 24,
          pitchTune: 0,
          pitchEnvAmount: 0,
          pitchEnvDecay: 0,
          startOffset: 0,
          endOffset: 1.0,
          attack: 0.01,
          decay: 0.9,
          sustain: 1.0,
          release: 0.2,
          volume: 0.95,
          pan: 0,
          reverse: false
        }
      }
    }
  ];

  // ============================================================================
  // SAMPLER TRIGGERING & PLAYBACK LOGIC
  // ============================================================================

  /**
   * Triggers a sample playback for a given channel and MIDI note
   * @param destinationNode Optional destination node (e.g. MidiEngine trackGain) to route through mixer fader/meters
   */
  public triggerNote(
    channel: number,
    midiNote: number,
    velocity: number = 100,
    durationSec: number = 0.5,
    scheduledTime?: number,
    destinationNode?: AudioNode
  ): void {
    this.ensureAudioInitialized();

    const rawContext = audioContextManager.getRawContext();
    if (!rawContext) return;
    if (rawContext.state === 'suspended') {
      void audioContextManager.ensureRunning();
    }

    const config = this.trackVoiceConfigs.get(channel);
    if (!config) return;

    const buffer = this.ensureSampleBufferSync(config.sampleId);
    if (!buffer) return;

    // Enforce max polyphony cap (32 voices) by smoothly fading out oldest active source (6ms anti-click)
    while (this.activeVoiceQueue.length >= DnbSamplerEngine.MAX_ACTIVE_VOICES) {
      const oldest = this.activeVoiceQueue.shift();
      if (oldest) {
        this.allActiveSources.delete(oldest);
        const oldGain = this.activeSourceGains.get(oldest);
        this.activeSourceGains.delete(oldest);
        const cutTime = rawContext.currentTime;
        if (oldGain) {
          try {
            oldGain.gain.cancelScheduledValues(cutTime);
            oldGain.gain.setValueAtTime(Math.max(0.0001, oldGain.gain.value), cutTime);
            oldGain.gain.linearRampToValueAtTime(0.0001, cutTime + 0.006);
            oldest.stop(cutTime + 0.008);
          } catch (_) {}
        } else {
          try { oldest.stop(cutTime + 0.006); } catch (_) {}
        }
      }
    }

    // Handle choke groups (e.g. closed hat cut off open hat) with 6ms anti-click ramp
    if (config.chokeGroup !== undefined) {
      const active = this.activeChokeNodes.get(config.chokeGroup) || [];
      const chokeTime = scheduledTime || rawContext.currentTime;
      active.forEach(node => {
        const gNode = this.activeSourceGains.get(node);
        this.activeSourceGains.delete(node);
        if (gNode) {
          try {
            gNode.gain.cancelScheduledValues(chokeTime);
            gNode.gain.setValueAtTime(Math.max(0.0001, gNode.gain.value), chokeTime);
            gNode.gain.linearRampToValueAtTime(0.0001, chokeTime + 0.006);
            node.stop(chokeTime + 0.008);
          } catch (_) {}
        } else {
          try { node.stop(chokeTime + 0.006); } catch (_) {}
        }
      });
      this.activeChokeNodes.set(config.chokeGroup, []);
    }

    const source = rawContext.createBufferSource();

    // Volume & Velocity mapping
    const gainNode = rawContext.createGain();
    const velNorm = Math.max(0.1, Math.min(1.0, velocity / 127));
    const now = (scheduledTime !== undefined && scheduledTime >= rawContext.currentTime) ? scheduledTime : rawContext.currentTime;

    // ADSR Envelope (single clean attack start without conflicting setValueAtTime)
    gainNode.gain.setValueAtTime(0.001, now);
    gainNode.gain.linearRampToValueAtTime(config.volume * velNorm, now + Math.max(0.001, config.attack));
    gainNode.gain.exponentialRampToValueAtTime(
      Math.max(0.001, config.volume * velNorm * config.sustain),
      now + config.attack + config.decay
    );

    // Pitch & Slicing calculations
    let startOffsetSec = 0;
    let playDurationSec = buffer.duration;
    let playbackBuffer = buffer;

    if (config.mode === 'slice') {
      const sliceCount = config.sliceCount || 16;
      // Slice index determined by key offset from rootNote (C1=0, C#1=1, D1=2...)
      const sliceIdx = Math.max(0, Math.min(sliceCount - 1, midiNote - config.rootNote));
      const sliceDuration = buffer.duration / sliceCount;
      startOffsetSec = sliceIdx * sliceDuration;
      playDurationSec = sliceDuration;

      // Fixed rate playback for slice chops (native break slice params are synced on config change, not triggerNote)
      const semitoneShift = config.pitchTune;
      source.playbackRate.setValueAtTime(Math.pow(2, semitoneShift / 12), now);
    } else if (config.mode === 'chromatic') {
      // Repitch based on distance from rootNote
      const semitoneShift = (midiNote - config.rootNote) + config.pitchTune;
      const rate = Math.pow(2, semitoneShift / 12);
      source.playbackRate.setValueAtTime(rate, now);
      startOffsetSec = config.startOffset * buffer.duration;
      playDurationSec = Math.min(durationSec, (config.endOffset - config.startOffset) * buffer.duration);
    } else {
      // OneShot Drum Pad Mode
      const baseShift = config.pitchTune;
      const baseRate = Math.pow(2, baseShift / 12);
      source.playbackRate.setValueAtTime(baseRate, now);

      // Transient Pitch Envelope (punch drop on kicks & snares)
      if (config.pitchEnvAmount !== 0) {
        const peakRate = Math.pow(2, (baseShift + config.pitchEnvAmount) / 12);
        source.playbackRate.setValueAtTime(peakRate, now);
        source.playbackRate.exponentialRampToValueAtTime(baseRate, now + Math.max(0.005, config.pitchEnvDecay));
      }

      startOffsetSec = config.startOffset * buffer.duration;
      playDurationSec = Math.min(durationSec, (config.endOffset - config.startOffset) * buffer.duration);
    }

    // Cached Reverse Slice / Buffer playback support (zero per-trigger allocation)
    if (config.reverse) {
      const sr = buffer.sampleRate;
      const startSample = Math.max(0, Math.floor(startOffsetSec * sr));
      const lenSamples = Math.max(1, Math.min(buffer.length - startSample, Math.floor(playDurationSec * sr)));
      const revBuf = this.getOrCreateReversedBuffer(buffer, startSample, lenSamples);
      playbackBuffer = revBuf;
      startOffsetSec = 0;
      playDurationSec = revBuf.duration;
    }

    source.buffer = playbackBuffer;

    // Route either through provided destinationNode (e.g. trackGain in MidiEngine) or fallback to masterOutput
    const targetDest: AudioNode = destinationNode || (this.masterOutput!.input as unknown as AudioNode);

    // Pan
    const panner = rawContext.createStereoPanner ? rawContext.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(config.pan, now);
      source.connect(gainNode);
      gainNode.connect(panner);
      panner.connect(targetDest);
    } else {
      source.connect(gainNode);
      gainNode.connect(targetDest);
    }

    const chokeGroup = config.chokeGroup;
    source.start(now, startOffsetSec, playDurationSec);
    this.allActiveSources.add(source);
    this.activeSourceGains.set(source, gainNode);
    this.activeVoiceQueue.push(source);
    source.onended = () => {
      this.allActiveSources.delete(source);
      this.activeSourceGains.delete(source);
      const qIdx = this.activeVoiceQueue.indexOf(source);
      if (qIdx >= 0) this.activeVoiceQueue.splice(qIdx, 1);
      if (chokeGroup !== undefined) {
        const list = this.activeChokeNodes.get(chokeGroup);
        if (list) {
          const cIdx = list.indexOf(source);
          if (cIdx >= 0) list.splice(cIdx, 1);
        }
      }
      try { source.disconnect(); } catch (_) {}
      try { gainNode.disconnect(); } catch (_) {}
      try { panner?.disconnect(); } catch (_) {}
    };

    // Track choke nodes
    if (chokeGroup !== undefined) {
      const active = this.activeChokeNodes.get(chokeGroup) || [];
      active.push(source);
      this.activeChokeNodes.set(chokeGroup, active);
    }
  }

  public getOrCreateReversedBuffer(buffer: AudioBuffer, startSample = 0, lenSamples?: number): AudioBuffer {
    const sr = buffer.sampleRate || 44100;
    const clampedStart = Math.max(0, Math.floor(startSample));
    const actualLen = Math.max(1, Math.min(buffer.length - clampedStart, Math.floor(lenSamples ?? buffer.length)));
    let byRange = this.reversedBufferCache.get(buffer);
    if (!byRange) {
      byRange = new Map();
      this.reversedBufferCache.set(buffer, byRange);
    }
    const cacheKey = `${clampedStart}:${actualLen}`;
    const cached = byRange.get(cacheKey);
    if (cached) return cached;

    const rawContext = audioContextManager.getRawContext();
    const channels: Float32Array[] = [];
    let revBuf: AudioBuffer;
    if (rawContext && typeof rawContext.createBuffer === 'function') {
      revBuf = rawContext.createBuffer(buffer.numberOfChannels, actualLen, sr);
      for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        channels.push(revBuf.getChannelData(ch));
      }
    } else {
      for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        channels.push(new Float32Array(actualLen));
      }
      revBuf = {
        numberOfChannels: buffer.numberOfChannels,
        length: actualLen,
        sampleRate: sr,
        duration: actualLen / sr,
        getChannelData: (ch: number) => channels[ch],
        copyFromChannel: () => {},
        copyToChannel: () => {},
      } as unknown as AudioBuffer;
    }

    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const srcData = buffer.getChannelData(ch);
      const dstData = channels[ch];
      for (let i = 0; i < actualLen; i++) {
        dstData[i] = srcData[clampedStart + actualLen - 1 - i];
      }
    }
    byRange.set(cacheKey, revBuf);
    return revBuf;
  }

  /**
   * Smoothly fades out (8ms) and stops all currently active sample playback nodes to prevent clicks.
   */
  public stopAllVoices(): void {
    const rawContext = audioContextManager.getRawContext();
    const now = rawContext ? rawContext.currentTime : 0;

    this.allActiveSources.forEach(source => {
      try {
        const gainNode = this.activeSourceGains.get(source);
        if (rawContext && gainNode?.gain && typeof gainNode.gain.linearRampToValueAtTime === 'function') {
          const curVal = Math.max(0.0001, gainNode.gain.value || 0.0001);
          gainNode.gain.cancelScheduledValues(now);
          gainNode.gain.setValueAtTime(curVal, now);
          gainNode.gain.linearRampToValueAtTime(0.0001, now + 0.008);
          source.stop(now + 0.010);
        } else {
          source.stop();
          source.disconnect();
        }
      } catch (_) {}
    });
    this.allActiveSources.clear();
    this.activeSourceGains.clear();
    this.activeVoiceQueue.length = 0;

    this.activeChokeNodes.forEach((nodes) => {
      nodes.forEach(node => {
        try {
          if (rawContext) {
            node.stop(now + 0.010);
          } else {
            node.stop();
            node.disconnect();
          }
        } catch (_) {}
      });
    });
    this.activeChokeNodes.clear();
  }

  // ============================================================================
  // KIT & VOICE MANAGEMENT
  // ============================================================================

  public loadKit(kitId: string): boolean {
    const kit = DnbSamplerEngine.FACTORY_KITS.find(k => k.id === kitId);
    if (!kit) return false;

    this.currentKitId = kit.id;
    this.trackVoiceConfigs.clear();

    Object.entries(kit.voices).forEach(([chStr, voice]) => {
      this.trackVoiceConfigs.set(Number(chStr), { ...voice });
    });

    DebugLogger.info('DnbSamplerEngine', `Loaded DNB Sampler Kit: ${kit.name} (${Object.keys(kit.voices).length} voices mapped)`);
    return true;
  }

  public getCurrentKitId(): string {
    return this.currentKitId;
  }

  public getVoiceConfig(channel: number): SamplerVoiceParams | undefined {
    return this.trackVoiceConfigs.get(channel);
  }

  public updateVoiceConfig(channel: number, updates: Partial<SamplerVoiceParams>): void {
    const existing = this.trackVoiceConfigs.get(channel);
    if (existing) {
      const next = { ...existing, ...updates };
      this.trackVoiceConfigs.set(channel, next);
      if (next.mode === 'slice' && (updates.reverse !== undefined || updates.pitchTune !== undefined || updates.decay !== undefined)) {
        const count = next.sliceCount || 16;
        for (let s = 0; s < count; s++) {
          void JuceBridge.getInstance().invoke('setBreakSliceParams', s, {
            pitchTune: next.pitchTune,
            reverse: next.reverse,
            decay: next.decay,
          });
        }
      }
    }
  }

  public getAvailableKits(): DnbDrumKit[] {
    return DnbSamplerEngine.FACTORY_KITS;
  }

  public getRegisteredSampleIds(): string[] {
    return Array.from(this.bufferPool.keys());
  }

  public getSampleBuffer(sampleId: string): AudioBuffer | undefined {
    this.ensureAudioInitialized();
    return this.ensureSampleBufferSync(sampleId);
  }

  public setCustomSampleBuffer(sampleId: string, buffer: AudioBuffer): void {
    const prev = this.bufferPool.get(sampleId);
    if (prev) this.reversedBufferCache.delete(prev);
    this.bufferPool.set(sampleId, buffer);
  }
}

export const dnbSampler = DnbSamplerEngine.getInstance();
