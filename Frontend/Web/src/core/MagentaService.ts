/**
 * Google Magenta (@magenta/music) Lazy-Loaded AI Service for NeuroMod DAW
 * - Dynamically imports @magenta/music on first use so initial DAW boot stays fast.
 * - Provides NoteSequence <-> MidiNote bidirectional converters.
 * - Supports:
 *   1. Chord-conditioned Melody/Bass Continuation (ImprovRNN)
 *   2. Pattern Morphing / Interpolation (MusicVAE)
 *   3. Drum Groove Humanization (GrooVAE)
 *   4. Audio-to-MIDI Transcription (Onsets & Frames)
 */

import type { MidiNote } from './MidiEngine';

export interface MagentaTelemetryState {
  status: 'idle' | 'loading' | 'running' | 'ready' | 'error';
  activeModel: string | null;
  lastMessage: string;
  lastDurationMs: number;
}

export interface MagentaNoteEvent {
  pitch: number;
  startTime: number;
  endTime: number;
  velocity?: number;
  isDrum?: boolean;
  quantizedStartStep?: number;
  quantizedEndStep?: number;
}

export interface MagentaNoteSequence {
  notes: MagentaNoteEvent[];
  totalTime: number;
  tempos?: Array<{ time: number; qpm: number }>;
  quantizationInfo?: { stepsPerQuarter: number };
  totalQuantizedSteps?: number;
}

const CHECKPOINTS = {
  improvRnn: 'https://storage.googleapis.com/magentadata/js/checkpoints/music_rnn/chord_pitches_improv',
  musicVaeDrums: 'https://storage.googleapis.com/magentadata/js/checkpoints/music_vae/drums_2bar_hikl_small',
  musicVaeMel: 'https://storage.googleapis.com/magentadata/js/checkpoints/music_vae/mel_2bar_small',
  grooVae: 'https://storage.googleapis.com/magentadata/js/checkpoints/music_vae/groovae_2bar_humanize',
  onsetsFrames: 'https://storage.googleapis.com/magentadata/js/checkpoints/transcription/onsets_frames_uni',
};

function clampPitchToMagentaRange(pitch: number, minP: number = 48, maxP: number = 83): number {
  let p = Math.round(pitch);
  while (p < minP) p += 12;
  while (p > maxP) p -= 12;
  return Math.max(minP, Math.min(maxP, p));
}

/**
 * Converts NeuroMod MidiNote[] (beat-based) to Magenta NoteSequence (seconds-based + quantized steps).
 */
export function midiNotesToNoteSequence(
  notes: MidiNote[],
  bpm: number = 172,
  isDrums: boolean = false,
  stepsPerQuarter: number = 4
): MagentaNoteSequence {
  const safeBpm = Math.max(40, Math.min(300, bpm || 172));
  const secPerBeat = 60 / safeBpm;
  let maxEndSec = 0;
  let maxEndStep = 0;

  const converted: MagentaNoteEvent[] = notes.map((n) => {
    const startBeat = Math.max(0, n.start || 0);
    const durBeat = Math.max(0.125, n.duration || 0.25);
    const startTime = startBeat * secPerBeat;
    const endTime = (startBeat + durBeat) * secPerBeat;
    const qStart = Math.max(0, Math.round(startBeat * stepsPerQuarter));
    const qEnd = Math.max(qStart + 1, Math.round((startBeat + durBeat) * stepsPerQuarter));
    const vel127 = n.velocity <= 1 ? Math.round(n.velocity * 127) : Math.round(n.velocity);

    maxEndSec = Math.max(maxEndSec, endTime);
    maxEndStep = Math.max(maxEndStep, qEnd);

    return {
      pitch: Math.max(0, Math.min(127, Math.round(n.note))),
      startTime,
      endTime,
      velocity: Math.max(1, Math.min(127, vel127 || 100)),
      isDrum: isDrums,
      quantizedStartStep: qStart,
      quantizedEndStep: qEnd,
    };
  });

  return {
    notes: converted,
    totalTime: Math.max(secPerBeat * 4, maxEndSec),
    tempos: [{ time: 0, qpm: safeBpm }],
    quantizationInfo: { stepsPerQuarter },
    totalQuantizedSteps: Math.max(stepsPerQuarter * 4, maxEndStep),
  };
}

/**
 * Converts Magenta NoteSequence back to NeuroMod MidiNote[] (beat-based).
 */
export function noteSequenceToMidiNotes(
  seq: MagentaNoteSequence,
  trackIndex: number,
  channel: number,
  bpm: number = 172,
  beatOffset: number = 0
): MidiNote[] {
  const safeBpm = Math.max(40, Math.min(300, bpm || 172));
  const beatsPerSec = safeBpm / 60;
  const spq = seq.quantizationInfo?.stepsPerQuarter || 4;
  const stamp = Date.now();

  return (seq.notes || []).map((n, idx) => {
    const hasQuant = typeof n.quantizedStartStep === 'number' && typeof n.quantizedEndStep === 'number';
    const startBeat = hasQuant
      ? (n.quantizedStartStep as number) / spq
      : (n.startTime || 0) * beatsPerSec;
    const endBeat = hasQuant
      ? (n.quantizedEndStep as number) / spq
      : (n.endTime || (n.startTime || 0) + 0.125) * beatsPerSec;
    const duration = Math.max(0.125, endBeat - startBeat);
    const velNorm = typeof n.velocity === 'number'
      ? (n.velocity > 1 ? Math.max(0.05, Math.min(1, n.velocity / 127)) : Math.max(0.05, Math.min(1, n.velocity)))
      : 0.85;

    return {
      id: `mag_${stamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      note: Math.max(0, Math.min(127, Math.round(n.pitch))),
      velocity: velNorm,
      start: Math.max(0, beatOffset + startBeat),
      duration,
      track: trackIndex,
      channel,
    };
  });
}

class MagentaService {
  private mmModule: any = null;
  private improvRnn: any = null;
  private vaeDrums: any = null;
  private vaeMel: any = null;
  private grooVae: any = null;
  private onsetsFrames: any = null;
  private telemetry: MagentaTelemetryState = {
    status: 'idle',
    activeModel: null,
    lastMessage: 'Idle (lazy-loaded on demand)',
    lastDurationMs: 0,
  };
  private telemetryListeners = new Set<(state: MagentaTelemetryState) => void>();

  public getTelemetry(): MagentaTelemetryState {
    return { ...this.telemetry };
  }

  public subscribeTelemetry(listener: (state: MagentaTelemetryState) => void): () => void {
    this.telemetryListeners.add(listener);
    listener(this.getTelemetry());
    return () => {
      this.telemetryListeners.delete(listener);
    };
  }

  private updateTelemetry(patch: Partial<MagentaTelemetryState>): void {
    this.telemetry = { ...this.telemetry, ...patch };
    const snap = this.getTelemetry();
    this.telemetryListeners.forEach((fn) => {
      try { fn(snap); } catch { /* noop */ }
    });
  }

  private async loadModule(): Promise<any> {
    if (this.mmModule) return this.mmModule;
    const w = window as any;
    if (w.mm) {
      this.mmModule = w.mm;
      return this.mmModule;
    }
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@magenta/music@1.23.1/dist/magentamusic.min.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Failed to load @magenta/music runtime from CDN'));
      document.head.appendChild(script);
    });
    if (!w.mm) throw new Error('@magenta/music global (window.mm) not available after load');
    this.mmModule = w.mm;
    return this.mmModule;
  }

  /**
   * Chord-conditioned Melody / Bassline Continuation using ImprovRNN.
   */
  public async continueClip(params: {
    notes: MidiNote[];
    trackIndex: number;
    channel: number;
    bpm: number;
    chords?: string[];
    steps?: number;
    temperature?: number;
    onStatus?: (msg: string) => void;
  }): Promise<MidiNote[]> {
    const { notes, trackIndex, channel, bpm, chords = ['Dm', 'Bb', 'C', 'Am'], steps = 32, temperature = 1.05, onStatus } = params;
    onStatus?.('Loading Magenta ImprovRNN model...');
    const mm = await this.loadModule();

    if (!this.improvRnn) {
      this.improvRnn = new mm.MusicRNN(CHECKPOINTS.improvRnn);
      await this.improvRnn.initialize();
    }

    onStatus?.('Generating chord-conditioned continuation...');
    const isBass = channel === 1 || channel === 2;
    const normalizedSeed = notes.map((n) => ({
      ...n,
      note: clampPitchToMagentaRange(n.note, 48, 83),
    }));
    const seedSeq = midiNotesToNoteSequence(normalizedSeed, bpm, false, 4);
    const quantizedSeed = mm.sequences.quantizeNoteSequence(seedSeq, 4);
    const continued = await this.improvRnn.continueSequence(quantizedSeed, steps, temperature, chords);

    const maxSeedBeat = notes.length > 0 ? Math.max(...notes.map((n) => (n.start || 0) + (n.duration || 0.25))) : 0;
    const beatOffset = Math.ceil(maxSeedBeat / 4) * 4;
    onStatus?.('Continuation ready!');
    const out = noteSequenceToMidiNotes(continued, trackIndex, channel, bpm, beatOffset);
    return isBass ? out.map((n) => ({ ...n, note: Math.max(24, n.note - 24) })) : out;
  }

  /**
   * Smoothly morphs/interpolates between Clip A and Clip B using MusicVAE.
   */
  public async interpolateClips(params: {
    notesA: MidiNote[];
    notesB: MidiNote[];
    trackIndex: number;
    channel: number;
    bpm: number;
    isDrums?: boolean;
    numInterpolations?: number;
    temperature?: number;
    onStatus?: (msg: string) => void;
  }): Promise<MidiNote[]> {
    const { notesA, notesB, trackIndex, channel, bpm, isDrums = false, numInterpolations = 4, temperature = 0.85, onStatus } = params;
    onStatus?.(`Loading Magenta MusicVAE (${isDrums ? 'Drums' : 'Melody'})...`);
    const mm = await this.loadModule();

    let model = isDrums ? this.vaeDrums : this.vaeMel;
    if (!model) {
      model = new mm.MusicVAE(isDrums ? CHECKPOINTS.musicVaeDrums : CHECKPOINTS.musicVaeMel);
      await model.initialize();
      if (isDrums) this.vaeDrums = model;
      else this.vaeMel = model;
    }

    onStatus?.('Morphing patterns in latent space...');
    const isBass = !isDrums && (channel === 1 || channel === 2);
    const normA = isDrums ? notesA : notesA.map((n) => ({ ...n, note: clampPitchToMagentaRange(n.note, 48, 83) }));
    const normB = isDrums ? notesB : notesB.map((n) => ({ ...n, note: clampPitchToMagentaRange(n.note, 48, 83) }));
    const seqA = mm.sequences.quantizeNoteSequence(midiNotesToNoteSequence(normA, bpm, isDrums, 4), 4);
    const seqB = mm.sequences.quantizeNoteSequence(midiNotesToNoteSequence(normB, bpm, isDrums, 4), 4);
    const results: MagentaNoteSequence[] = await model.interpolate([seqA, seqB], numInterpolations, temperature);

    const combined: MidiNote[] = [];
    results.forEach((seq, idx) => {
      const chunk = noteSequenceToMidiNotes(seq, trackIndex, channel, bpm, idx * 8);
      combined.push(...(isBass ? chunk.map((n) => ({ ...n, note: Math.max(24, n.note - 24) })) : chunk));
    });
    onStatus?.('Morph complete!');
    return combined;
  }

  /**
   * Humanizes quantized drum patterns with live drummer micro-timing & velocity via GrooVAE.
   */
  public async humanizeDrums(params: {
    notes: MidiNote[];
    trackIndex: number;
    channel: number;
    bpm: number;
    temperature?: number;
    onStatus?: (msg: string) => void;
  }): Promise<MidiNote[]> {
    const { notes, trackIndex, channel, bpm, temperature = 0.75, onStatus } = params;
    onStatus?.('Loading Magenta GrooVAE Humanizer...');
    const mm = await this.loadModule();

    if (!this.grooVae) {
      this.grooVae = new mm.MusicVAE(CHECKPOINTS.grooVae);
      await this.grooVae.initialize();
    }

    onStatus?.('Applying GrooVAE micro-timing & dynamics...');
    const seedSeq = mm.sequences.quantizeNoteSequence(midiNotesToNoteSequence(notes, bpm, true, 4), 4);
    const z = await this.grooVae.encode([seedSeq]);
    const decoded: MagentaNoteSequence[] = await this.grooVae.decode(z, temperature);
    z.dispose();

    onStatus?.('GrooVAE humanization complete!');
    return decoded[0] ? noteSequenceToMidiNotes(decoded[0], trackIndex, channel, bpm, 0) : notes;
  }

  /**
   * Deterministic offline DSP onset + autocorrelation pitch estimator fallback.
   * Ensures Audio-to-MIDI works reliably offline, in WebView2 without CDN, and in CI tests.
   */
  public transcribeAudioBufferOfflineFallback(params: {
    audioBuffer: { sampleRate: number; length: number; getChannelData: (ch: number) => Float32Array };
    trackIndex: number;
    channel: number;
    bpm: number;
  }): MidiNote[] {
    const { audioBuffer, trackIndex, channel, bpm } = params;
    const sr = audioBuffer.sampleRate || 44100;
    const data = audioBuffer.getChannelData(0);
    const frameSize = Math.min(2048, Math.max(512, Math.floor(sr * 0.046)));
    const hopSize = Math.floor(frameSize / 2);
    const minLag = Math.max(12, Math.floor(sr / 1800));
    const maxLag = Math.min(frameSize - 2, Math.floor(sr / 45));
    const beatsPerSec = bpm / 60;

    const detected: Array<{ startSec: number; endSec: number; midi: number; vel: number }> = [];
    let activeNote: { startSec: number; endSec: number; midi: number; vel: number } | null = null;

    for (let pos = 0; pos + frameSize <= data.length; pos += hopSize) {
      let sumSq = 0;
      for (let i = 0; i < frameSize; i++) {
        const s = data[pos + i];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / frameSize);
      const tSec = pos / sr;

      if (rms < 0.025) {
        if (activeNote) {
          detected.push(activeNote);
          activeNote = null;
        }
        continue;
      }

      // Normalized autocorrelation pitch estimate (first-peak rule prevents octave-down subharmonic lock)
      let bestLag = -1;
      let bestCorr = 0.25;
      let passedDip = false;
      let prevCorr = 1.0;
      for (let lag = minLag; lag <= maxLag; lag++) {
        let corr = 0;
        let e1 = 0;
        let e2 = 0;
        const limit = frameSize - lag;
        for (let i = 0; i < limit; i += 2) {
          const a = data[pos + i];
          const b = data[pos + i + lag];
          corr += a * b;
          e1 += a * a;
          e2 += b * b;
        }
        const denom = Math.sqrt(e1 * e2) + 1e-9;
        const normCorr = corr / denom;
        if (normCorr < 0.0) passedDip = true;
        if (passedDip && normCorr > bestCorr) {
          bestCorr = normCorr;
          bestLag = lag;
        }
        // Stop at the first strong fundamental peak once it starts descending
        if (passedDip && bestCorr > 0.75 && normCorr < prevCorr && prevCorr >= bestCorr) {
          break;
        }
        prevCorr = normCorr;
      }

      const freq = bestLag > 0 ? sr / bestLag : 440;
      const midi = Math.max(24, Math.min(108, Math.round(69 + 12 * Math.log2(freq / 440))));
      const vel = Math.min(1.0, Math.max(0.25, rms * 2.5));

      if (activeNote && Math.abs(activeNote.midi - midi) <= 1) {
        activeNote.endSec = tSec + hopSize / sr;
        activeNote.vel = Math.max(activeNote.vel, vel);
      } else {
        if (activeNote) detected.push(activeNote);
        activeNote = { startSec: tSec, endSec: tSec + hopSize / sr, midi, vel };
      }
    }
    if (activeNote) detected.push(activeNote);

    return detected
      .filter((n) => n.endSec - n.startSec >= 0.04)
      .map((n, idx) => ({
        id: `mag_dsp_${Date.now()}_${idx}`,
        note: n.midi,
        velocity: Number(n.vel.toFixed(2)),
        start: Math.max(0, Math.round(n.startSec * beatsPerSec * 16) / 16),
        duration: Math.max(0.125, Math.round((n.endSec - n.startSec) * beatsPerSec * 16) / 16),
        track: trackIndex,
        channel,
      }));
  }

  /**
   * Audio-to-MIDI transcription using Onsets & Frames (with offline DSP autocorrelation fallback).
   */
  public async transcribeAudioBuffer(params: {
    audioBuffer: AudioBuffer;
    trackIndex: number;
    channel: number;
    bpm: number;
    onStatus?: (msg: string) => void;
  }): Promise<MidiNote[]> {
    const { audioBuffer, trackIndex, channel, bpm, onStatus } = params;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.updateTelemetry({ status: 'loading', activeModel: 'OnsetsAndFrames', lastMessage: 'Loading Magenta Onsets & Frames...' });
    onStatus?.('Loading Magenta Onsets & Frames...');

    try {
      const mm = await this.loadModule();
      if (!this.onsetsFrames) {
        this.onsetsFrames = new mm.OnsetsAndFrames(CHECKPOINTS.onsetsFrames);
        await this.onsetsFrames.initialize();
      }
      this.updateTelemetry({ status: 'running', lastMessage: 'Transcribing audio to MIDI notes...' });
      onStatus?.('Transcribing audio to MIDI notes...');
      const seq: MagentaNoteSequence = await this.onsetsFrames.transcribeFromAudioBuffer(audioBuffer);
      const notes = noteSequenceToMidiNotes(seq, trackIndex, channel, bpm, 0);
      const dt = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
      this.updateTelemetry({ status: 'ready', lastMessage: `Transcribed ${notes.length} notes via Onsets & Frames`, lastDurationMs: dt });
      onStatus?.(`Transcription complete (${notes.length} notes)!`);
      return notes;
    } catch {
      // Offline / CDN-blocked fallback: deterministic DSP onset + autocorrelation pitch transcription
      this.updateTelemetry({ status: 'running', activeModel: 'OfflineDSP-Pitch', lastMessage: 'Using offline DSP pitch-onset transcription...' });
      onStatus?.('Offline DSP Audio-to-MIDI transcription...');
      const notes = this.transcribeAudioBufferOfflineFallback({ audioBuffer, trackIndex, channel, bpm });
      const dt = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
      this.updateTelemetry({ status: 'ready', lastMessage: `Transcribed ${notes.length} notes (Offline DSP)`, lastDurationMs: dt });
      onStatus?.(`Offline DSP transcription complete (${notes.length} notes)!`);
      return notes;
    }
  }
}

export const magentaService = new MagentaService();
