import { JuceBridge } from './JuceBridge';
import { canvasScheduler } from './CanvasScheduler';
import * as Tone from 'tone';

export interface TelemetryFrame {
  peakMasterL: number; peakMasterR: number;
  rmsMasterL: number; rmsMasterR: number;
  peakKick: number; peakSub: number; peakReese: number;
  playheadPos: number;
  trackPeaks: Float32Array;   // 8 discrete mixer buses (0..7)
  spectrumBins: Float32Array; // 512 bins, 0..1 (dB normalized)
  waveformL: Float32Array;    // 512 samples, -1..1
  waveformR: Float32Array;
}

export interface IncomingTelemetryFrame extends Omit<Partial<TelemetryFrame>, 'trackPeaks' | 'spectrumBins' | 'waveformL' | 'waveformR'> {
  trackPeaks?: Float32Array | number[];
  spectrumBins?: Float32Array | number[];
  fftBins?: Float32Array | number[];
  peakBuses?: Float32Array | number[];
  waveformL?: Float32Array | number[];
  waveformR?: Float32Array | number[];
}

export const SPECTRUM_BINS = 512;

const makeFrame = (): TelemetryFrame => ({
  peakMasterL: 0, peakMasterR: 0, rmsMasterL: 0, rmsMasterR: 0,
  peakKick: 0, peakSub: 0, peakReese: 0, playheadPos: 0,
  trackPeaks: new Float32Array(8),
  spectrumBins: new Float32Array(SPECTRUM_BINS),
  waveformL: new Float32Array(SPECTRUM_BINS),
  waveformR: new Float32Array(SPECTRUM_BINS),
});

function copyIntoFloat32(dest: Float32Array, src: Float32Array | number[]): void {
  const srcLen = src.length;
  if (srcLen === 0) return;

  // Support compact 64-bin log-spaced spectrum arrays by expanding into 512-bin buffer
  if (dest.length === SPECTRUM_BINS && srcLen < SPECTRUM_BINS && srcLen > 0) {
    const logMax = Math.log(SPECTRUM_BINS + 1);
    let prevIdx = 0;
    for (let b = 0; b < srcLen; b++) {
      const t = (b + 1) / srcLen;
      let endIdx = Math.round(Math.exp(t * logMax) - 1);
      if (endIdx <= prevIdx) endIdx = prevIdx + 1;
      if (b === srcLen - 1 || endIdx > SPECTRUM_BINS) endIdx = SPECTRUM_BINS;
      const val = Number(src[b]) || 0;
      for (let i = prevIdx; i < endIdx; i++) {
        dest[i] = val;
      }
      prevIdx = endIdx;
    }
    return;
  }

  const len = Math.min(dest.length, srcLen);
  if (src instanceof Float32Array) {
    dest.set(src.subarray(0, len));
  } else if (Array.isArray(src)) {
    for (let i = 0; i < len; i++) {
      dest[i] = Number(src[i]) || 0;
    }
  }
}

/** Mutable, preallocated telemetry store. Ref-counted loop avoids idle CPU burn. */
export class TelemetryService {
  private frame: TelemetryFrame = makeFrame();
  private phase = 0;
  private isAutoRunning = false;
  private lastFrameTime = 0;
  private activeConsumers = 0;
  private unsubScheduler: (() => void) | null = null;
  private unsubBridge: (() => void) | null = null;
  private webAudioMeter: Tone.Meter | null = null;
  private webAudioFft: Tone.FFT | null = null;
  private webAudioWaveform: Tone.Waveform | null = null;

  constructor() {
    // Lazy ref-counted start via acquire() / startGlobalLoop(); keeps headless tests zero-overhead
  }

  public getFrame(): TelemetryFrame {
    return this.frame;
  }

  public acquire(): () => void {
    this.activeConsumers += 1;
    if (this.activeConsumers === 1) {
      this.startGlobalLoop();
    }
    return () => this.release();
  }

  public release(): void {
    this.activeConsumers = Math.max(0, this.activeConsumers - 1);
    if (this.activeConsumers === 0) {
      this.stopGlobalLoop();
    }
  }

  public stopGlobalLoop(): void {
    if (this.unsubScheduler) {
      this.unsubScheduler();
      this.unsubScheduler = null;
    }
    if (this.unsubBridge) {
      this.unsubBridge();
      this.unsubBridge = null;
    }
    this.isAutoRunning = false;
  }

  private initWebAudioTaps(): void {
    if (this.webAudioMeter || typeof window === 'undefined') return;
    try {
      if (Tone.getDestination()) {
        this.webAudioMeter = new Tone.Meter({ normalRange: true, smoothing: 0.8 });
        // Use dB range (-100..0 dB) so EQ spectrum maps cleanly from -72 dB .. 0 dB
        this.webAudioFft = new Tone.FFT({ size: SPECTRUM_BINS, normalRange: false });
        this.webAudioWaveform = new Tone.Waveform({ size: SPECTRUM_BINS });
        Tone.getDestination().connect(this.webAudioMeter);
        Tone.getDestination().connect(this.webAudioFft);
        Tone.getDestination().connect(this.webAudioWaveform);
      }
    } catch (_) {}
  }

  public startGlobalLoop(): void {
    if (this.isAutoRunning || typeof window === 'undefined') return;
    this.isAutoRunning = true;

    // Listen to JUCE native bridge telemetry event via multiplexed JuceBridge singleton
    try {
      const bridge = JuceBridge.getInstance();
      this.unsubBridge = bridge.on('telemetry', (frame: IncomingTelemetryFrame) => {
        this.lastFrameTime = performance.now();
        this.pushFrame(frame);
      });
      // OPT-004: Zero-alloc binary Float32 telemetry frame listener (320-byte packed frame)
      bridge.on('telemetry_bin', (payload: ArrayBuffer | Float32Array | number[]) => {
        this.lastFrameTime = performance.now();
        this.pushBinaryFrame(payload);
      });
    } catch (_) {}

    this.unsubScheduler = canvasScheduler.register(
      'telemetry-service',
      (t: number) => {
        const nativeFresh = t - this.lastFrameTime <= 250;
        this.measureWebAudioOrSimulate(t / 1000, nativeFresh);
      },
      30
    );
  }

  private measureWebAudioOrSimulate(tSeconds: number, nativeFresh = false): void {
    this.initWebAudioTaps();

    let measuredLevel = 0;
    if (this.webAudioMeter) {
      try {
        const val = this.webAudioMeter.getValue();
        measuredLevel = Array.isArray(val) ? Math.max(...val) : Number(val) || 0;
      } catch (_) {}
    }

    const f = this.frame;
    const isPlaying = Tone.Transport?.state === 'started';

    if (measuredLevel > 0.005) {
      // Real WebAudio sound is actively playing
      const peak = Math.min(1.0, measuredLevel * 1.4);
      const rms = Math.min(1.0, measuredLevel * 0.95);
      f.peakMasterL = Math.max(nativeFresh ? f.peakMasterL : 0, peak);
      f.peakMasterR = Math.max(nativeFresh ? f.peakMasterR : 0, peak * 0.96);
      f.rmsMasterL = Math.max(nativeFresh ? f.rmsMasterL : 0, rms);
      f.rmsMasterR = Math.max(nativeFresh ? f.rmsMasterR : 0, rms * 0.96);

      // Extract real FFT spectrum (dB -> normalized 0..1 over -72 dB .. 0 dB)
      if (this.webAudioFft) {
        try {
          const fftValues = this.webAudioFft.getValue();
          for (let i = 0; i < SPECTRUM_BINS; i++) {
            const db = Number(fftValues[i]);
            f.spectrumBins[i] = Number.isFinite(db) ? Math.max(0, Math.min(1, (db + 72) / 72)) : 0;
          }
        } catch (_) {}
      }

      // Extract real waveform if available
      if (this.webAudioWaveform) {
        try {
          const wave = this.webAudioWaveform.getValue();
          for (let i = 0; i < SPECTRUM_BINS; i++) {
            f.waveformL[i] = wave[i] || 0;
            f.waveformR[i] = wave[i] || 0;
          }
        } catch (_) {}
      }

      // Bus meters derive dynamically from spectral distribution & peak
      const lowBin = f.spectrumBins[4] || peak * 0.85;
      const midBin = f.spectrumBins[32] || peak * 0.7;
      f.peakKick = Math.min(1.0, lowBin * 1.1);
      f.peakSub = Math.min(1.0, lowBin * 0.9);
      f.peakReese = Math.min(1.0, midBin * 1.05);

      if (isPlaying) {
        f.playheadPos = (Tone.Transport.seconds * 2) % 16;
      }
    } else if (nativeFresh) {
      // Native engine is the only active source this frame; keep its values untouched.
    } else {
      // Transport stopped and silence: smooth decay to 0 and skip heavy loops once silent (OPT-004)
      if (f.peakMasterL < 0.0005 && f.peakMasterR < 0.0005 && !isPlaying) {
        f.peakMasterL = 0;
        f.peakMasterR = 0;
        f.rmsMasterL = 0;
        f.rmsMasterR = 0;
        return;
      }
      f.peakMasterL *= 0.82;
      f.peakMasterR *= 0.82;
      f.rmsMasterL *= 0.82;
      f.rmsMasterR *= 0.82;
      f.peakKick *= 0.78;
      f.peakSub *= 0.78;
      f.peakReese *= 0.78;
      for (let t = 0; t < 8; t++) {
        f.trackPeaks[t] *= 0.78;
        if (f.trackPeaks[t] < 1e-4) f.trackPeaks[t] = 0;
      }
      if (f.peakMasterL < 1e-4) f.peakMasterL = 0;
      if (f.peakMasterR < 1e-4) f.peakMasterR = 0;
      if (f.rmsMasterL < 1e-4) f.rmsMasterL = 0;
      if (f.rmsMasterR < 1e-4) f.rmsMasterR = 0;
      if (f.peakKick < 1e-4) f.peakKick = 0;
      if (f.peakSub < 1e-4) f.peakSub = 0;
      if (f.peakReese < 1e-4) f.peakReese = 0;

      for (let i = 0; i < SPECTRUM_BINS; i++) {
        const s = f.spectrumBins[i] * 0.8;
        f.spectrumBins[i] = s < 1e-4 ? 0 : s;
        const wl = f.waveformL[i] * 0.8;
        f.waveformL[i] = Math.abs(wl) < 1e-4 ? 0 : wl;
        const wr = f.waveformR[i] * 0.8;
        f.waveformR[i] = Math.abs(wr) < 1e-4 ? 0 : wr;
      }
    }
  }

  private trackMeters: Map<string, Tone.Meter> = new Map();

  /** Registers a post-fader meter for a mixer track (real signal level, not a spectrum guess). */
  registerTrackMeter(trackId: string, meter: Tone.Meter): void {
    this.trackMeters.set(trackId, meter);
  }

  unregisterTrackMeter(trackId: string): void {
    this.trackMeters.delete(trackId);
  }

  /** Returns the current post-fader level 0..1 for a track, or -1 when no meter is registered. */
  getTrackLevel(trackId: string): number {
    const m = this.trackMeters.get(trackId);
    if (!m) return -1;
    try {
      if (Tone.getDestination().mute) return 0;
      const v = m.getValue();
      const lvl = Array.isArray(v) ? Math.max(...(v as number[])) : Number(v) || 0;
      return Math.max(0, Math.min(1, lvl * 1.4));
    } catch (_) {
      return 0;
    }
  }

  getCurrentFrame(): TelemetryFrame { return this.frame; }

  /** Copies incoming data into the preallocated frame (no new arrays). */
  pushFrame(src: IncomingTelemetryFrame): void {
    const f = this.frame;
    for (const k of ['peakMasterL','peakMasterR','rmsMasterL','rmsMasterR','peakKick','peakSub','peakReese','playheadPos'] as const) {
      if (typeof src[k] === 'number') f[k] = src[k] as number;
    }

    if (src.peakBuses && src.peakBuses.length > 0) {
      if (typeof src.peakKick !== 'number' && src.peakBuses.length > 1) f.peakKick = Number(src.peakBuses[1]) || 0;
      if (typeof src.peakSub !== 'number' && src.peakBuses.length > 4) f.peakSub = Number(src.peakBuses[4]) || 0;
      if (typeof src.peakReese !== 'number' && src.peakBuses.length > 5) f.peakReese = Number(src.peakBuses[5]) || 0;
    }

    if (src.trackPeaks && src.trackPeaks.length > 0) {
      const len = Math.min(8, src.trackPeaks.length);
      for (let t = 0; t < len; t++) {
        f.trackPeaks[t] = Number(src.trackPeaks[t]) || 0;
      }
    } else if (src.peakBuses && src.peakBuses.length > 0) {
      const len = Math.min(8, src.peakBuses.length);
      for (let t = 0; t < len; t++) {
        f.trackPeaks[t] = Number(src.peakBuses[t]) || 0;
      }
    }

    const bins = src.spectrumBins ?? src.fftBins;
    if (bins) copyIntoFloat32(f.spectrumBins, bins);

    if (src.waveformL && src.waveformL.length > 0) {
      if (src.waveformL.length < SPECTRUM_BINS) {
        // Linearly stretch compact 128-sample native waveform across 512-sample display buffer
        const srcLen = src.waveformL.length;
        for (let i = 0; i < SPECTRUM_BINS; i++) {
          const pos = (i / (SPECTRUM_BINS - 1)) * (srcLen - 1);
          const lo = Math.floor(pos);
          const hi = Math.min(srcLen - 1, lo + 1);
          const frac = pos - lo;
          f.waveformL[i] = (Number(src.waveformL[lo]) || 0) * (1 - frac) + (Number(src.waveformL[hi]) || 0) * frac;
        }
      } else {
        copyIntoFloat32(f.waveformL, src.waveformL);
      }
    }
    if (src.waveformR && src.waveformR.length > 0) {
      copyIntoFloat32(f.waveformR, src.waveformR);
    } else if (src.waveformL && src.waveformL.length > 0) {
      f.waveformR.set(f.waveformL);
    }

    // If native C++ frame omits waveformL/waveformR, synthesize a smooth stereo trace
    if (!src.waveformL || !src.waveformR) {
      this.phase = (this.phase + 0.18) % (Math.PI * 2);
      const ampL = Math.max(0.02, Math.min(1, f.peakMasterL));
      const ampR = Math.max(0.02, Math.min(1, f.peakMasterR));
      const harm = f.spectrumBins[4] || 0.2;
      for (let i = 0; i < SPECTRUM_BINS; i++) {
        const theta = i * 0.12 + this.phase;
        if (!src.waveformL) {
          f.waveformL[i] = (Math.sin(theta) * 0.75 + Math.sin(theta * 3) * 0.25 * harm) * ampL;
        }
        if (!src.waveformR) {
          f.waveformR[i] = (Math.sin(theta + 0.6) * 0.75 + Math.cos(theta * 3) * 0.25 * harm) * ampR;
        }
      }
    }
  }

  /**
   * OPT-004: Zero-alloc packed Float32 telemetry ingest.
   * Layout: [0..7] masterL/R, rmsL/R, kick/sub/reese, playhead; [8..15] trackPeaks[8]; [16..79] spectrum64.
   */
  public pushBinaryFrame(payload: ArrayBuffer | Float32Array | number[]): void {
    const view =
      payload instanceof Float32Array
        ? payload
        : payload instanceof ArrayBuffer
        ? new Float32Array(payload)
        : payload;
    if (!view || view.length < 8) return;
    const f = this.frame;
    f.peakMasterL = Number(view[0]) || 0;
    f.peakMasterR = Number(view[1]) || 0;
    f.rmsMasterL = Number(view[2]) || 0;
    f.rmsMasterR = Number(view[3]) || 0;
    f.peakKick = Number(view[4]) || 0;
    f.peakSub = Number(view[5]) || 0;
    f.peakReese = Number(view[6]) || 0;
    f.playheadPos = Number(view[7]) || 0;
    if (view.length >= 16) {
      for (let i = 0; i < 8; i++) f.trackPeaks[i] = Number(view[8 + i]) || 0;
    }
    if (view.length >= 80) {
      copyIntoFloat32(f.spectrumBins, view instanceof Float32Array ? view.subarray(16, 80) : view.slice(16, 80));
    }
  }

  /** Demo signal used when no JUCE bridge is feeding data. */
  simulate(tSeconds: number): void {
    const f = this.frame;
    const env = 0.5 + 0.5 * Math.sin(tSeconds * 4);
    f.peakMasterL = 0.4 + 0.5 * env; f.peakMasterR = 0.4 + 0.5 * (1 - env * 0.5);
    f.rmsMasterL = f.peakMasterL * 0.7; f.rmsMasterR = f.peakMasterR * 0.7;
    f.peakKick = env; f.peakSub = 0.6 * env; f.peakReese = 0.5 + 0.4 * Math.sin(tSeconds * 1.3);
    f.playheadPos = tSeconds % 16;
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      f.spectrumBins[i] = Math.max(0, (1 - i / SPECTRUM_BINS) ** 2 * (0.6 + 0.4 * Math.sin(i * 0.1 + tSeconds * 3)));
      f.waveformL[i] = Math.sin(i * 0.12 + tSeconds * 6) * f.peakMasterL;
      f.waveformR[i] = Math.sin(i * 0.12 + tSeconds * 6 + 0.6) * f.peakMasterR;
    }
  }
}

export const telemetryService = new TelemetryService();

