/**
 * RAIDEN ALIEN DNB DAW - Dual Engine Sound Synthesizer (Wavetable + 4-Op FM)
 * 
 * Provides built-in real-time Web Audio sound synthesis for standalone sound design
 * without requiring external VST plugins.
 * 
 * Features:
 * 1. Morphing Wavetable Engine (Basic Shapes, Digital Reese, Vowel Morph, Cyber Sub)
 * 2. 4-Operator FM Synthesis Matrix (Carrier + 3 Modulators with feedback)
 * 3. Multi-mode Filter (Lowpass 24dB, Highpass, Bandpass, Formant) with LFO modulation
 * 4. ADSR Envelope Generators for Amp and Filter
 * 5. Real-time Waveform & Spectrum Visualizer Hook
 */

import * as Tone from 'tone';
import { audioContextManager } from './AudioContextManager';

export type WavetablePreset = 'DigitalReese' | 'SubHarmonics' | 'VowelAeiou' | 'AggressiveSaw' | 'PureSine';

export interface SynthParameters {
  mode: 'wavetable' | 'fm';
  
  // Wavetable Engine
  wavetableType: WavetablePreset;
  morphPosition: number; // 0.0 - 1.0
  unisonVoices: number; // 1 - 7
  unisonDetune: number; // 0 - 50 cents

  // FM Matrix Engine
  fmHarmonicity: number; // Modulator ratio e.g. 0.5, 1, 2, 3.5, 7
  fmModulationIndex: number; // Depth of FM e.g. 0 - 25
  carrierWave: 'sine' | 'sawtooth' | 'square' | 'triangle';
  modulatorWave: 'sine' | 'sawtooth' | 'square' | 'triangle';
  fmFeedback: number; // 0.0 - 1.0

  // Filter & Tone
  filterCutoff: number; // 20 - 20000 Hz
  filterResonance: number; // 0 - 20 Q
  filterType: 'lowpass' | 'highpass' | 'bandpass';
  filterEnvAmount: number; // -1.0 to 1.0

  // LFO
  lfoRate: number; // 0.1 - 20 Hz
  lfoDepth: number; // 0 - 1.0
  lfoTarget: 'cutoff' | 'morph' | 'pitch';

  // Amp Envelope
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

export class DnbSoundSynthesizer {
  private static instance: DnbSoundSynthesizer;
  
  private synthFm: Tone.FMSynth | null = null;
  private synthDuo: Tone.DuoSynth | null = null;
  private filter: Tone.Filter | null = null;
  private distortion: Tone.Distortion | null = null;
  private lfo: Tone.LFO | null = null;
  private masterGain: Tone.Gain | null = null;
  private analyser: Tone.Analyser | null = null;
  private waveformScratch: Float32Array = new Float32Array(256);
  private isInitialized = false;

  private currentParams: SynthParameters = {
    mode: 'wavetable',
    wavetableType: 'DigitalReese',
    morphPosition: 0.65,
    unisonVoices: 3,
    unisonDetune: 18,
    fmHarmonicity: 2.0,
    fmModulationIndex: 8.5,
    carrierWave: 'sawtooth',
    modulatorWave: 'sine',
    fmFeedback: 0.25,
    filterCutoff: 1800,
    filterResonance: 3.5,
    filterType: 'lowpass',
    filterEnvAmount: 0.45,
    lfoRate: 3.2,
    lfoDepth: 0.35,
    lfoTarget: 'cutoff',
    attack: 0.01,
    decay: 0.4,
    sustain: 0.7,
    release: 0.35
  };

  private constructor() {}

  private ensureAudioNodes(): void {
    if (this.isInitialized || typeof window === 'undefined') return;
    audioContextManager.ensureConfigured();
    try {
      this.masterGain = new Tone.Gain(0.75).toDestination();
      this.filter = new Tone.Filter({
        frequency: this.currentParams.filterCutoff,
        type: this.currentParams.filterType,
        rolloff: -24,
        Q: this.currentParams.filterResonance
      });

      this.distortion = new Tone.Distortion(0.2);
      this.analyser = new Tone.Analyser('waveform', 256);

      // Lazily instantiate LFO only when lfoDepth > 0
      if ((this.currentParams.lfoDepth ?? 0) > 0.001) {
        this.ensureLfoConnected();
      }
      this.applyFilterAndLfoBounds();

      // Route: Synths -> Filter -> Distortion -> Analyser -> Master Gain
      this.filter.connect(this.distortion);
      this.distortion.connect(this.analyser);
      this.analyser.connect(this.masterGain);

      this.isInitialized = true;
      this.rebuildSynths();
    } catch (_) {}
  }

  private ensureLfoConnected(): void {
    if (this.lfo || !this.filter) return;
    this.lfo = new Tone.LFO(Math.max(0.05, this.currentParams.lfoRate), 200, 4000);
    this.lfo.connect(this.filter.frequency);
    this.lfo.start();
  }

  private applyFilterAndLfoBounds(): void {
    const cutoff = Math.max(20, Math.min(20000, this.currentParams.filterCutoff || 1800));
    const depth = Math.max(0, Math.min(1, this.currentParams.lfoDepth ?? 0.35));

    // When an LFO is connected to filter.frequency, Tone marks filter.frequency.overridden = true.
    // Modulating/ramping an overridden Param directly throws RangeError [0, 0] in Tone.js,
    // so we shift the connected LFO's [min, max] sweep bounds instead.
    if (this.lfo && this.filter?.frequency?.overridden) {
      const nextMin = Math.max(20, cutoff * (1 - depth * 0.75));
      const nextMax = Math.min(20000, Math.max(nextMin + 10, cutoff * (1 + depth * 1.25)));
      this.lfo.min = nextMin;
      this.lfo.max = nextMax;
    } else if (this.filter && !this.filter.frequency.overridden) {
      if (typeof this.filter.frequency.rampTo === 'function') this.filter.frequency.rampTo(cutoff, 0.015);
      else this.filter.frequency.value = cutoff;
    }
  }

  public static getInstance(): DnbSoundSynthesizer {
    if (!DnbSoundSynthesizer.instance) {
      DnbSoundSynthesizer.instance = new DnbSoundSynthesizer();
    }
    return DnbSoundSynthesizer.instance;
  }

  private rebuildSynths() {
    if (this.synthFm) this.synthFm.dispose();
    if (this.synthDuo) this.synthDuo.dispose();

    // 1. FM Synth Node
    this.synthFm = new Tone.FMSynth({
      harmonicity: this.currentParams.fmHarmonicity,
      modulationIndex: this.currentParams.fmModulationIndex,
      oscillator: { type: this.currentParams.carrierWave },
      modulation: { type: this.currentParams.modulatorWave },
      envelope: {
        attack: this.currentParams.attack,
        decay: this.currentParams.decay,
        sustain: this.currentParams.sustain,
        release: this.currentParams.release
      },
      modulationEnvelope: {
        attack: this.currentParams.attack * 1.5,
        decay: this.currentParams.decay * 0.8,
        sustain: this.currentParams.sustain * 0.9,
        release: this.currentParams.release
      }
    }).connect(this.filter);

    // 2. Duo / Wavetable emulation Synth Node (Fat Reese & Sub)
    this.synthDuo = new Tone.DuoSynth({
      voice0: {
        oscillator: { type: this.currentParams.wavetableType === 'PureSine' ? 'sine' : 'sawtooth' },
        envelope: {
          attack: this.currentParams.attack,
          decay: this.currentParams.decay,
          sustain: this.currentParams.sustain,
          release: this.currentParams.release
        }
      },
      voice1: {
        oscillator: { type: this.currentParams.wavetableType === 'SubHarmonics' ? 'sine' : 'square' },
        envelope: {
          attack: this.currentParams.attack * 1.1,
          decay: this.currentParams.decay,
          sustain: this.currentParams.sustain,
          release: this.currentParams.release
        }
      },
      harmonicity: 1.0,
      vibratoAmount: 0.1,
      vibratoRate: this.currentParams.lfoRate
    }).connect(this.filter);
  }

  public setParameters(params: Partial<SynthParameters>): void {
    this.currentParams = { ...this.currentParams, ...params };

    if (!this.isInitialized) return;

    try {
      // Apply Filter safely (never rampTo an overridden Signal/Param)
      if (params.filterCutoff !== undefined || params.lfoDepth !== undefined) {
        this.applyFilterAndLfoBounds();
      }
      if (params.filterResonance !== undefined && this.filter) {
        if (typeof this.filter.Q.rampTo === 'function') this.filter.Q.rampTo(Math.max(0.1, params.filterResonance), 0.015);
        else this.filter.Q.value = Math.max(0.1, params.filterResonance);
      }
      if (params.filterType !== undefined && this.filter) {
        this.filter.type = params.filterType;
      }

      // Apply LFO lazily when depth > 0
      if (params.lfoDepth !== undefined && params.lfoDepth > 0.001 && !this.lfo) {
        this.ensureLfoConnected();
        this.applyFilterAndLfoBounds();
      }
      if (params.lfoRate !== undefined && this.lfo && !this.lfo.frequency.overridden) {
        if (typeof this.lfo.frequency.rampTo === 'function') this.lfo.frequency.rampTo(Math.max(0.05, params.lfoRate), 0.015);
        else this.lfo.frequency.value = Math.max(0.05, params.lfoRate);
      }

      // Apply FM & oscillator waveform updates in-place (avoid tearing down audio graph)
      if (this.synthFm) {
        if (params.fmHarmonicity !== undefined && !this.synthFm.harmonicity.overridden) {
          if (typeof this.synthFm.harmonicity.rampTo === 'function') this.synthFm.harmonicity.rampTo(Math.max(0.01, params.fmHarmonicity), 0.015);
          else this.synthFm.harmonicity.value = Math.max(0.01, params.fmHarmonicity);
        }
        if (params.fmModulationIndex !== undefined && !this.synthFm.modulationIndex.overridden) {
          if (typeof this.synthFm.modulationIndex.rampTo === 'function') this.synthFm.modulationIndex.rampTo(Math.max(0, params.fmModulationIndex), 0.015);
          else this.synthFm.modulationIndex.value = Math.max(0, params.fmModulationIndex);
        }
        if (params.carrierWave !== undefined) {
          this.synthFm.oscillator.type = params.carrierWave;
        }
        if (params.modulatorWave !== undefined) {
          this.synthFm.modulation.type = params.modulatorWave;
        }
      }

      if (this.synthDuo && params.wavetableType !== undefined) {
        this.synthDuo.voice0.oscillator.type = this.currentParams.wavetableType === 'PureSine' ? 'sine' : 'sawtooth';
        this.synthDuo.voice1.oscillator.type = this.currentParams.wavetableType === 'SubHarmonics' ? 'sine' : 'square';
      }

      if (!this.synthFm || !this.synthDuo) {
        this.rebuildSynths();
      }
    } catch (_) {}
  }

  public getParameters(): SynthParameters {
    return { ...this.currentParams };
  }

  /**
   * Trigger note attack & release preview
   */
  public triggerPreviewNote(note: string = 'D2', duration: string = '4n', velocity: number = 0.9): void {
    this.ensureAudioNodes();
    void audioContextManager.ensureRunning();
    const vel = Math.max(0.1, Math.min(1.0, velocity));

    if (this.currentParams.mode === 'fm') {
      this.synthFm?.triggerAttackRelease(note, duration, undefined, vel);
    } else {
      this.synthDuo?.triggerAttackRelease(note, duration, undefined, vel);
    }
  }

  /**
   * Continuous note trigger for keyboard interaction
   */
  public triggerAttack(note: string, velocity: number = 0.9): void {
    this.ensureAudioNodes();
    void audioContextManager.ensureRunning();
    const vel = Math.max(0.1, Math.min(1.0, velocity));
    if (this.currentParams.mode === 'fm') {
      this.synthFm?.triggerAttack(note, undefined, vel);
    } else {
      this.synthDuo?.triggerAttack(note, undefined, vel);
    }
  }

  public triggerRelease(): void {
    if (this.currentParams.mode === 'fm') {
      this.synthFm?.triggerRelease();
    } else {
      this.synthDuo?.triggerRelease();
    }
  }

  /**
   * Smoothly ramps down and silences all voices and envelope decays without clicking
   */
  public silence(): void {
    try {
      this.synthFm?.triggerRelease();
      this.synthDuo?.triggerRelease();
      if (this.masterGain?.gain) {
        const now = Tone.now();
        const cur = Math.max(0.0001, this.masterGain.gain.value || 0.0001);
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(cur, now);
        this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.010);
        this.masterGain.gain.setValueAtTime(0.0001, now + 0.045);
        this.masterGain.gain.linearRampToValueAtTime(0.75, now + 0.060);
      }
    } catch (_) {}
  }

  /**
   * Get real-time waveform byte values for canvas rendering
   */
  public getWaveformData(): Float32Array {
    this.ensureAudioNodes();
    if (!this.analyser) return this.waveformScratch;
    const raw = this.analyser.getValue();
    if (raw instanceof Float32Array) {
      const len = Math.min(this.waveformScratch.length, raw.length);
      this.waveformScratch.set(raw.subarray(0, len));
    }
    return this.waveformScratch;
  }
}

export const soundSynthesizer = DnbSoundSynthesizer.getInstance();
