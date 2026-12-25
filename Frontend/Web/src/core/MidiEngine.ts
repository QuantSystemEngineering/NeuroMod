/**
 * RAIDEN ALIEN DNB DAW - Core MIDI Engine
 * Comprehensive MIDI routing, sequencing, and component interaction system
 */

import * as Tone from 'tone';
import { dnbSampler } from '../audio/DnbSamplerEngine';
import { AudioEffectsEngine } from '../audio/AudioEffectsEngine';
import { soundSynthesizer } from '../audio/DnbSoundSynthesizer';
import { audioContextManager } from '../audio/AudioContextManager';
import { JuceBridge } from '../services/JuceBridge';
import { DebugLogger } from '../services/DebugLogger';
import { telemetryService } from '../services/TelemetryService';
import { installAudioKillSwitch, muteAllOutput, unmuteAllOutput } from '../audio/AudioKillSwitch';
import { TransportService } from './services/TransportService';
import { TrackBusRoutingService } from './services/TrackBusRoutingService';

// ============================================================================
// MIDI DATA STRUCTURES
// ============================================================================

export interface MidiNote {
  note: number;
  velocity: number;
  start: number;
  duration: number;
  track: number;
  channel: number;
  id: string;
  selected?: boolean;
  muted?: boolean;
  probability?: number; // 0..100 trigger chance %
  // STD-001: MPE & MIDI 2.0 per-note expression
  mpePitchBend?: number; // semitones (-48..+48)
  mpeTimbre?: number;    // CC74 slide (0..1)
  mpePressure?: number;  // per-note aftertouch / pressure (0..1)
}

export interface MidiTrack {
  id: string;
  name: string;
  channel: number;
  notes: MidiNote[];
  color: string;
  muted: boolean;
  solo: boolean;
  volume: number;
  pan: number;
  instrument?: string;
  instrumentEnabled?: boolean;
  midiInputChannel?: number;
  midiOutputChannel?: number;
  effects?: MidiEffect[];
  automation?: AutomationLane[];
  recordEnabled?: boolean;
  monitorEnabled?: boolean;
}

export interface MidiEffect {
  id: string;
  type: 'reverb' | 'delay' | 'filter' | 'distortion' | 'chorus' | 'compressor';
  enabled: boolean;
  parameters: Record<string, number>;
}

export interface AutomationLane {
  parameter: string;
  points: { id?: string; time: number; value: number; curve?: number }[];
  enabled?: boolean;
  label?: string;
  favorite?: boolean;
  visible?: boolean;
  height?: number;
  defaultValue?: number;
  minDisplay?: number;
  maxDisplay?: number;
  unit?: string;
}

// ============================================================================
// MIDI ENGINE CORE
// ============================================================================

export interface TransportState {
  isPlaying: boolean;
  isRecording: boolean;
  currentTime: number;
  position: number;
  loopStart: number;
  loopEnd: number;
  loopEnabled: boolean;
  bpm: number;
  timeSignature: [number, number];
  swing: number;
  metronomeEnabled: boolean;
  punchInEnabled: boolean;
  punchOutEnabled: boolean;
}

export type MidiEventType =
  | 'note-on'
  | 'note-off'
  | 'noteAdded'
  | 'noteUpdated'
  | 'noteRemoved'
  | 'trackAdded'
  | 'trackUpdated'
  | 'trackRemoved'
  | 'transport-change'
  | 'track-change'
  | 'selection-change'
  | 'recording-change'
  | 'time-change'
  | 'focus-change'
  | 'viewport-sync'
  | 'selection-sync'
  | 'broadcast-action'
  | 'data-change'
  | 'tracks-loaded';

export interface MidiEvent {
  type: MidiEventType;
  timestamp: number;
  data: any;
  source: string;
}

export class MidiEngine {
  private tracks: MidiTrack[] = [];
  private transport: TransportState;
  private listeners: Map<string, Set<(event: MidiEvent) => void>> = new Map();
  private instruments: Map<string, any> = new Map();
  private trackGains: Map<string, Tone.Gain> = new Map();
  private trackMeters: Map<string, Tone.Meter> = new Map();
  private trackPanners: Map<string, Tone.Panner> = new Map();
  private subgroupVolumes: Record<string, number> = {
    drum_bus: 0.9,
    bass_bus: 0.9,
    synth_bus: 0.85,
    master: 0.95
  };
  private masterVolumeLevel: number = 0.95;
  private trackBusRouting: Map<string, string> = new Map();
  private auxVolumes: Record<string, number> = {
    aux_1: 0.8,
    aux_2: 0.75,
    aux_3: 0.7,
    aux_4: 0.85
  };
  private effectsEngine: AudioEffectsEngine = new AudioEffectsEngine();
  private masterGain: Tone.Gain | null = null;
  private metronome: Tone.Player | null = null;
  private recordingNotes: Map<string, MidiNote> = new Map();
  private midiRouting: Map<number, number[]> = new Map();
  private trackSends: Map<string, Map<string, number>> = new Map();
  private scheduledEventIds: Map<string, number[]> = new Map();
  private dirtyTrackIds: Set<string> = new Set();
  private batchDepth = 0;
  private clockRepeatId: number | null = null;
  private transportService: TransportService = new TransportService({ bpm: 174 });
  private busRoutingService: TrackBusRoutingService = new TrackBusRoutingService();
  private audioInitPromise: Promise<void> | null = null;
  private audioInitialized = false;

  public getTransportService(): TransportService {
    return this.transportService;
  }

  public getBusRoutingService(): TrackBusRoutingService {
    return this.busRoutingService;
  }

  constructor() {
    this.transport = {
      isPlaying: false,
      isRecording: false,
      currentTime: 0,
      position: 0,
      loopStart: 0,
      loopEnd: 16,
      loopEnabled: true,
      bpm: 174,
      timeSignature: [4, 4],
      swing: 0,
      metronomeEnabled: false,
      punchInEnabled: false,
      punchOutEnabled: false
    };
    // Don't create audio nodes in constructor - defer until initializeAudio()
  }

  private syncTransportPosition(time: number): void {
    this.transport.currentTime = time;
    this.transport.position = time;
  }

  public async initializeAudio(): Promise<void> {
    if (this.audioInitialized && this.masterGain) {
      return;
    }
    if (this.audioInitPromise) {
      return this.audioInitPromise;
    }

    this.audioInitPromise = this.doInitializeAudio();
    try {
      await this.audioInitPromise;
      this.audioInitialized = true;
    } catch (error) {
      this.audioInitPromise = null;
      throw error;
    }
  }

  private async doInitializeAudio(): Promise<void> {
    try {
      await audioContextManager.ensureRunning();

      installAudioKillSwitch();
      this.masterGain = new Tone.Gain(0.7);
      this.masterGain.toDestination();
      this.initializeDefaultInstruments();
      this.tracks.forEach(t => this.createInstrumentForTrack(t));
      this.setupMetronome();
    } catch (error) {
      DebugLogger.warn('MidiEngine', 'Audio initialization deferred:', error);
      this.masterGain = null;
      this.audioInitialized = false;
      throw error;
    }
  }

  public isAudioInitialized(): boolean {
    return this.audioInitialized && this.masterGain !== null;
  }

  private ensureAudioGraph(): boolean {
    if (this.masterGain) {
      return true;
    }

    if (typeof window === 'undefined' && typeof document === 'undefined') {
      return false;
    }

    void this.initializeAudio();
    return this.masterGain !== null;
  }

  public subscribe(eventType: MidiEventType, callback: (event: MidiEvent) => void): () => void {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set());
    }
    this.listeners.get(eventType)!.add(callback);
    return () => {
      this.listeners.get(eventType)?.delete(callback);
    };
  }

  public emit(eventType: MidiEventType, data: any, source: string = 'engine'): void {
    const event: MidiEvent = {
      type: eventType,
      timestamp: Date.now(),
      data,
      source
    };

    this.listeners.get(eventType)?.forEach(callback => {
      try {
        callback(event);
      } catch (error) {
        console.error('Error in MIDI event listener:', error);
      }
    });
  }

  public async play(): Promise<void> {
    if (this.transport.isPlaying) {
      return;
    }

    await this.initializeAudio();
    if (!this.masterGain) {
      return;
    }

    // Resume single shared AudioContext via AudioContextManager
    try {
      await audioContextManager.ensureRunning();
    } catch (_) {}

    // Re-open the output gate closed by the previous stop/pause and restore FX feedback/wet.
    try { this.effectsEngine.restoreAllEffects(); } catch (_) {}
    unmuteAllOutput();

    Tone.Transport.bpm.value = this.transport.bpm;
    this.clearAllTrackSchedules();
    Tone.Transport.cancel();
    this.scheduleAllEvents();

    if (this.clockRepeatId !== null) {
      Tone.Transport.clear(this.clockRepeatId);
      this.clockRepeatId = null;
    }

    this.clockRepeatId = Tone.Transport.scheduleRepeat(() => {
      const currentSeconds = Tone.Transport.seconds;
      const currentBeats = (currentSeconds * this.transport.bpm) / 60;
      this.syncTransportPosition(currentBeats);
      this.emit('time-change', { currentTime: currentBeats }, 'transport');
    }, '16n');

    Tone.Transport.loop = this.transport.loopEnabled;
    if (this.transport.loopEnabled) {
      Tone.Transport.loopStart = (this.transport.loopStart / this.transport.bpm) * 60;
      Tone.Transport.loopEnd = (this.transport.loopEnd / this.transport.bpm) * 60;
    }

    if (this.masterGain) {
      try {
        this.masterGain.gain.cancelScheduledValues(Tone.now());
        this.masterGain.gain.setValueAtTime(0.0001, Tone.now());
        this.masterGain.gain.rampTo(0.7, 0.012);
      } catch (_) {}
    }

    // AUDIO-FIX-003: Explicitly seek Tone.Transport to currentTime before start()
    // so Pause -> Play resumes at the exact beat without drifting or restarting at 0.
    try {
      const resumeSec = Math.max(0, (this.transport.currentTime / Math.max(1, this.transport.bpm)) * 60);
      Tone.Transport.seconds = resumeSec;
      Tone.Transport.start();
    } catch (_) {
      this.transport.isPlaying = false;
      this.emit('transport-change', { ...this.transport }, 'transport');
      return;
    }

    this.transport.isPlaying = true;
    this.emit('transport-change', { ...this.transport }, 'transport');

    // Notify native C++ engine of transport play state (flush sequence first so sequenceSlots is never empty)
    try {
      const bridge = JuceBridge.getInstance();
      if (bridge.isNative()) {
        const nativeTracks = Array.from(this.tracks.values());
        if (nativeTracks.some((t) => t.notes && t.notes.length > 0)) {
          const payload = nativeTracks.map((t, idx) => ({
            channel: t.channel || idx + 1,
            notes: (t.notes || []).map((n) => ({
              pitch: n.note,
              velocity: n.velocity ?? 100,
              startStep: (n.start || 0) * 4,
              lengthSteps: Math.max(0.25, (n.duration || 0.25) * 4),
            })),
          }));
          void bridge.syncArrangeGridToNative(payload);
        }
        void bridge.setLoopRegion(this.transport.loopEnabled, this.transport.loopStart, this.transport.loopEnd);
        void bridge.setTransportState(true, this.transport.bpm, this.transport.currentTime);
      }
    } catch (_) {}
  }

  public stop(): void {
    if (this.masterGain) {
      try {
        this.masterGain.gain.cancelScheduledValues(Tone.now());
        this.masterGain.gain.rampTo(0.0001, 0.012);
      } catch (_) {}
    }
    Tone.Transport.stop();
    if (this.clockRepeatId !== null) {
      Tone.Transport.clear(this.clockRepeatId);
      this.clockRepeatId = null;
    }
    this.clearAllTrackSchedules();
    Tone.Transport.cancel();
    Tone.Transport.seconds = 0;
    this.transport.isPlaying = false;
    this.syncTransportPosition(0);

    // Stop all WebAudio synth and sampler voices smoothly (keep AudioContext warm for instant restart)
    this.silenceAllVoices(false);

    this.emit('transport-change', { ...this.transport }, 'transport');
    this.emit('time-change', { currentTime: 0 }, 'transport');

    // Notify native C++ engine of transport stop state (single IPC call)
    try {
      const bridge = JuceBridge.getInstance();
      if (bridge.isNative()) {
        void bridge.setTransportState(false, this.transport.bpm, 0);
      }
    } catch (_) {}
  }

  public pause(): void {
    if (this.transport.isPlaying) {
      if (this.masterGain) {
        try {
          this.masterGain.gain.cancelScheduledValues(Tone.now());
          this.masterGain.gain.rampTo(0.0001, 0.012);
        } catch (_) {}
      }
      Tone.Transport.pause();
      this.transport.isPlaying = false;

      // Stop all active synth and sampler voices smoothly (keep AudioContext awake to avoid resume glitch)
      this.silenceAllVoices(false);

      this.emit('transport-change', { ...this.transport }, 'transport');

      // Notify native C++ engine of transport pause state (single IPC call)
      try {
        const bridge = JuceBridge.getInstance();
        if (bridge.isNative()) {
          void bridge.setTransportState(false, this.transport.bpm, this.transport.currentTime);
        }
      } catch (_) {}
    }
  }

  /**
   * Smoothly silences all active Tone.js instruments, PolySynths, MonoSynths, and WebAudio sampler voices
   */
  public silenceAllVoices(notifyNative = true): void {
    // Smooth gate first: ramps output cleanly to zero over 10ms without clicking.
    muteAllOutput();
    dnbSampler.stopAllVoices();

    try {
      this.effectsEngine.silenceAllEffects();
    } catch (_) {}

    try {
      soundSynthesizer.silence();
    } catch (_) {}

    this.instruments.forEach((instrument) => {
      try {
        if (instrument && typeof instrument.releaseAll === 'function') {
          instrument.releaseAll();
        } else if (instrument && typeof instrument.triggerRelease === 'function') {
          instrument.triggerRelease();
        }
        if (instrument?.envelope?.cancel) instrument.envelope.cancel();
      } catch (_) {}
    });

    // Tell the native engine to fade out and kill voices cleanly (unless caller already notifies).
    if (notifyNative) {
      try {
        const bridge = JuceBridge.getInstance();
        if (bridge.isNative()) void bridge.setTransportState(false, this.transport.bpm, this.transport.currentTime);
      } catch (_) {}
    }
  }

  public setBPM(bpm: number): void {
    try {
      if (this.audioInitialized && Tone.Transport?.bpm) {
        Tone.Transport.bpm.value = bpm;
      }
    } catch (_) {}
    this.transport.bpm = bpm;
    this.emit('transport-change', { ...this.transport }, 'transport');
  }

  public setTempo(bpm: number): void {
    this.setBPM(bpm);
  }

  public setTime(time: number): void {
    const beats = Math.max(0, time);
    try {
      if (this.audioInitialized && Tone.Transport) {
        Tone.Transport.seconds = (beats / this.transport.bpm) * 60;
      }
    } catch (_) {}
    this.syncTransportPosition(beats);
    this.emit('time-change', { currentTime: beats }, 'transport');
  }

  public setLoop(enabled: boolean): void {
    this.transport.loopEnabled = enabled;
    const outOfBounds =
      enabled &&
      this.transport.isPlaying &&
      (this.transport.currentTime < this.transport.loopStart || this.transport.currentTime >= this.transport.loopEnd);
    if (outOfBounds) {
      this.syncTransportPosition(this.transport.loopStart);
      this.emit('time-change', { currentTime: this.transport.loopStart }, 'transport');
    }
    const bridge = JuceBridge.getInstance();
    if (bridge.isNative()) {
      void bridge.setLoopRegion(this.transport.loopEnabled, this.transport.loopStart, this.transport.loopEnd, outOfBounds);
    }
    try {
      if (this.audioInitialized && Tone.Transport) {
        Tone.Transport.loop = enabled;
        if (enabled) {
          Tone.Transport.loopStart = (this.transport.loopStart / this.transport.bpm) * 60;
          Tone.Transport.loopEnd = (this.transport.loopEnd / this.transport.bpm) * 60;
          if (outOfBounds) {
            Tone.Transport.seconds = (this.transport.loopStart / this.transport.bpm) * 60;
          }
        }
      }
    } catch (_) {}
    this.emit('transport-change', { ...this.transport }, 'transport');
  }

  public setLoopRegion(startBeats: number, endBeats: number): void {
    const start = Math.max(0, Math.min(startBeats, endBeats));
    const end = Math.max(start + 0.5, Math.max(startBeats, endBeats));
    this.transport.loopStart = start;
    this.transport.loopEnd = end;
    const outOfBounds =
      this.transport.loopEnabled &&
      this.transport.isPlaying &&
      (this.transport.currentTime < start || this.transport.currentTime >= end);
    if (outOfBounds) {
      this.syncTransportPosition(start);
      this.emit('time-change', { currentTime: start }, 'transport');
    }
    const bridge = JuceBridge.getInstance();
    if (bridge.isNative()) {
      void bridge.setLoopRegion(this.transport.loopEnabled, start, end, outOfBounds);
    }

    try {
      if (this.audioInitialized && this.transport.loopEnabled && Tone.Transport) {
        Tone.Transport.loopStart = (start / this.transport.bpm) * 60;
        Tone.Transport.loopEnd = (end / this.transport.bpm) * 60;
        Tone.Transport.loop = true;
        if (outOfBounds) {
          Tone.Transport.seconds = (start / this.transport.bpm) * 60;
        }
      }
    } catch (_) {}
    this.emit('transport-change', { ...this.transport }, 'transport');
  }

  public getTransportState(): TransportState {
    return { ...this.transport };
  }

  public addTrack(track: Partial<MidiTrack> = {}): string {
    const newTrack: MidiTrack = {
      id: `track_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      name: track.name || `Track ${this.tracks.length + 1}`,
      channel: track.channel || this.tracks.length + 1,
      notes: track.notes || [],
      color: track.color || this.generateTrackColor(),
      muted: false,
      solo: false,
      volume: 0.7,
      pan: 0,
      instrument: track.instrument || 'poly-synth',
      midiInputChannel: track.channel || this.tracks.length + 1,
      midiOutputChannel: track.channel || this.tracks.length + 1,
      effects: [],
      automation: [],
      recordEnabled: false,
      monitorEnabled: false,
      ...track
    } as MidiTrack;

    this.tracks.push(newTrack);
    this.createInstrumentForTrack(newTrack);
    this.emit('track-change', { action: 'add', track: newTrack }, 'engine');
    this.emit('data-change', { action: 'add-track', trackId: newTrack.id }, 'engine');
    return newTrack.id;
  }

  public updateTrack(trackId: string, updates: Partial<MidiTrack>): void {
    const trackIndex = this.tracks.findIndex(t => t.id === trackId);
    if (trackIndex < 0) {
      return;
    }

    const oldInstrument = this.tracks[trackIndex].instrument;
    this.tracks[trackIndex] = { ...this.tracks[trackIndex], ...updates };

    if (updates.instrument && updates.instrument !== oldInstrument) {
      const instrument = this.instruments.get(trackId);
      if (instrument) {
        try { instrument.dispose(); } catch (_) {}
        this.instruments.delete(trackId);
      }
      const existingGain = this.trackGains.get(trackId);
      if (existingGain) {
        try { existingGain.dispose(); } catch (_) {}
        this.trackGains.delete(trackId);
      try { this.trackMeters.get(trackId)?.dispose(); } catch (_) {}
      this.trackMeters.delete(trackId);
      telemetryService.unregisterTrackMeter(trackId);
      }
      const existingPanner = this.trackPanners.get(trackId);
      if (existingPanner) {
        try { existingPanner.dispose(); } catch (_) {}
        this.trackPanners.delete(trackId);
      }
      this.createInstrumentForTrack(this.tracks[trackIndex]);
    } else {
      if (typeof updates.volume === 'number' || typeof updates.muted === 'boolean' || typeof updates.solo === 'boolean' || typeof updates.instrumentEnabled === 'boolean') {
        // When solo, mute, or built-in instrument power changes, re-evaluate effective gain
        this.tracks.forEach(t => this.refreshTrackGain(t));
      }
      if (typeof updates.pan === 'number') {
        const clampedPan = Math.max(-1, Math.min(1, updates.pan));
        this.tracks[trackIndex].pan = clampedPan;
        const trackPanner = this.trackPanners.get(trackId);
        if (trackPanner && trackPanner.pan) {
          trackPanner.pan.value = clampedPan;
        }
        dnbSampler.updateVoiceConfig(this.tracks[trackIndex].channel, { pan: clampedPan });
      }
    }

    // Sync mute, solo & volume to native C++ engine if available
    try {
      const bridge = JuceBridge.getInstance();
      if (bridge.isNative()) {
        const trk = this.tracks[trackIndex];
        if (typeof updates.muted === 'boolean') {
          void bridge.setTrackMute(trk.channel, updates.muted);
        }
        if (typeof updates.solo === 'boolean') {
          void bridge.setTrackSolo(trk.channel, updates.solo);
        }
        if (typeof updates.volume === 'number' || typeof updates.instrumentEnabled === 'boolean') {
          const nativeIdx = this.channelToNativeTrackIndex(trk.channel, trackIndex);
          void bridge.setTrackVolume(nativeIdx, this.computeEffectiveTrackGain(trk));
        }
      }
    } catch (_) {}

    // Incrementally reschedule only affected track(s) without wiping clockRepeatId
    if (this.transport.isPlaying) {
      if (updates.solo !== undefined) {
        this.rescheduleTransportEvents();
      } else if (updates.notes !== undefined || updates.muted !== undefined) {
        this.rescheduleTrackEvents(trackId);
      }
    }

    this.emit('track-change', { action: 'update', track: this.tracks[trackIndex], trackIndex }, 'engine');
    this.emit('data-change', { action: 'update-track', trackId }, 'engine');
  }

  public setTrackNotes(trackId: string, notes: MidiNote[]): void {
    const trackIndex = this.tracks.findIndex(t => t.id === trackId);
    if (trackIndex < 0) return;
    this.tracks[trackIndex] = { ...this.tracks[trackIndex], notes };
    if (this.transport.isPlaying) {
      this.rescheduleTrackEvents(trackId);
    }
    this.emit('track-change', { action: 'update', track: this.tracks[trackIndex], trackIndex }, 'engine');
    this.emit('data-change', { action: 'set-track-notes', trackId }, 'engine');
  }

  public batchUpdate(fn: () => void): void {
    this.batchDepth += 1;
    try {
      fn();
    } finally {
      this.batchDepth = Math.max(0, this.batchDepth - 1);
      if (this.batchDepth === 0 && this.dirtyTrackIds.size > 0) {
        const ids = Array.from(this.dirtyTrackIds);
        this.dirtyTrackIds.clear();
        if (this.transport.isPlaying) {
          ids.forEach(id => this.rescheduleTrackEvents(id));
        }
      }
    }
  }

  public getClockRepeatId(): number | null {
    return this.clockRepeatId;
  }

  /**
   * Lightweight real-time automation parameter applicator.
   * Updates Tone.js track gain/pan nodes directly during playback without rescheduling notes.
   */
  public applyLiveAutomationValue(trackId: string, parameter: string, normalizedValue: number): void {
    const track = this.tracks.find(t => t.id === trackId);
    if (!track) return;

    const clamped = Math.max(0, Math.min(1, normalizedValue));
    if (parameter === 'volume') {
      const gain = this.trackGains.get(trackId);
      if (gain && !track.muted) {
        const anySoloed = this.tracks.some(t => t.solo);
        const audible = !anySoloed || track.solo;
        try {
          gain.gain.rampTo(audible ? clamped : 0, 0.015);
        } catch (_) {
          gain.gain.value = audible ? clamped : 0;
        }
      }
    } else if (parameter === 'pan') {
      const panVal = Math.max(-1, Math.min(1, clamped * 2 - 1));
      const panner = this.trackPanners.get(trackId);
      if (panner && panner.pan) {
        panner.pan.value = panVal;
      }
      dnbSampler.updateVoiceConfig(track.channel, { pan: panVal });
    } else if (parameter === 'mute') {
      const isMuted = clamped >= 0.5;
      const gain = this.trackGains.get(trackId);
      if (gain) {
        gain.gain.value = isMuted ? 0 : track.volume;
      }
    }
  }

  public removeTrack(trackId: string): void {
    const trackIndex = this.tracks.findIndex(t => t.id === trackId);
    if (trackIndex < 0) {
      return;
    }

    const track = this.tracks[trackIndex];
    this.clearTrackSchedule(trackId);
    this.tracks.splice(trackIndex, 1);

    const instrument = this.instruments.get(trackId);
    if (instrument) {
      instrument.dispose();
      this.instruments.delete(trackId);
    }

    const trackGain = this.trackGains.get(trackId);
    if (trackGain) {
      try { trackGain.dispose(); } catch (_) {}
      this.trackGains.delete(trackId);
      try { this.trackMeters.get(trackId)?.dispose(); } catch (_) {}
      this.trackMeters.delete(trackId);
      telemetryService.unregisterTrackMeter(trackId);
    }

    const trackPanner = this.trackPanners.get(trackId);
    if (trackPanner) {
      try { trackPanner.dispose(); } catch (_) {}
      this.trackPanners.delete(trackId);
    }

    this.emit('track-change', { action: 'remove', track, trackIndex }, 'engine');
    this.emit('data-change', { action: 'remove-track', trackId }, 'engine');
  }

  public getTracks(): MidiTrack[] {
    return [...this.tracks];
  }

  public getTrackGainNode(trackId: string): Tone.Gain | undefined {
    return this.trackGains.get(trackId);
  }

  public getTrackGainInput(trackId: string): AudioNode | undefined {
    const gain = this.trackGains.get(trackId);
    return gain?.input as unknown as AudioNode | undefined;
  }

  public getTrack(trackId: string): MidiTrack | undefined {
    return this.tracks.find(t => t.id === trackId);
  }

  public loadTracks(tracks: MidiTrack[]): void {
    this.tracks = tracks.map(track => ({
      ...track,
      id: track.id || `track_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      notes: (track.notes || []).map(note => ({
        ...note,
        id: note.id || `note_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
      }))
    }));

    this.emit('tracks-loaded', { tracks: this.tracks }, 'engine');
    this.emit('data-change', { action: 'load-tracks' }, 'engine');
  }

  public addNote(note: MidiNote): string;
  public addNote(trackId: string, note: Omit<MidiNote, 'id'> | MidiNote): string;
  public addNote(trackIdOrNote: string | MidiNote, maybeNote?: Omit<MidiNote, 'id'> | MidiNote): string {
    const noteObj = typeof trackIdOrNote === 'string' ? maybeNote : trackIdOrNote;
    const trackId = typeof trackIdOrNote === 'string' ? trackIdOrNote : undefined;

    if (!noteObj) {
      return '';
    }

    const resolvedTrackId = trackId ?? this.resolveTrackIdForNote(noteObj as MidiNote);
    const resolvedTrack = this.getTrack(resolvedTrackId) ?? this.ensureTrackForNote(resolvedTrackId, noteObj as MidiNote);

    if (!resolvedTrack) {
      return '';
    }

    const newNote: MidiNote = {
      ...(noteObj as MidiNote),
      id: (noteObj as MidiNote).id || `note_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
    };

    resolvedTrack.notes.push(newNote);
    this.emit('noteAdded', { note: newNote, trackId: resolvedTrack.id }, 'engine');
    this.emit('note-on', { note: newNote, trackId: resolvedTrack.id }, 'engine');
    this.emit('data-change', { action: 'add-note', trackId: resolvedTrack.id, noteId: newNote.id }, 'engine');

    if (this.transport.isPlaying) {
      this.scheduleNote(newNote, resolvedTrack.id);
    }

    return newNote.id;
  }

  public updateNote(noteId: string, updates: Partial<MidiNote>): void;
  public updateNote(trackId: string, noteId: string, updates: Partial<MidiNote>): void;
  public updateNote(trackIdOrNoteId: string, noteIdOrUpdates: string | Partial<MidiNote>, maybeUpdates?: Partial<MidiNote>): void {
    if (typeof noteIdOrUpdates === 'string') {
      const trackId = trackIdOrNoteId;
      const noteId = noteIdOrUpdates;
      const updates = maybeUpdates || {};
      this.updateNoteInTrack(trackId, noteId, updates);
      return;
    }

    const noteId = trackIdOrNoteId;
    const updates = noteIdOrUpdates;
    const track = this.tracks.find(t => t.notes.some(n => n.id === noteId));
    if (!track) return;

    const noteIndex = track.notes.findIndex(n => n.id === noteId);
    if (noteIndex >= 0) {
      track.notes[noteIndex] = { ...track.notes[noteIndex], ...updates };
      if (this.transport.isPlaying) {
        this.rescheduleTrackEvents(track.id);
      }
      this.emit('noteUpdated', { note: track.notes[noteIndex], trackId: track.id }, 'engine');
      this.emit('note-on', { note: track.notes[noteIndex], trackId: track.id, updated: true }, 'engine');
      this.emit('data-change', { action: 'update-note', trackId: track.id, noteId }, 'engine');
    }
  }

  public removeNote(noteId: string): void;
  public removeNote(trackId: string, noteId: string): void;
  public removeNote(trackIdOrNoteId: string, maybeNoteId?: string): void {
    if (typeof maybeNoteId === 'undefined') {
      const noteId = trackIdOrNoteId;
      const track = this.tracks.find(t => t.notes.some(n => n.id === noteId));
      if (!track) return;

      const noteIndex = track.notes.findIndex(n => n.id === noteId);
      if (noteIndex >= 0) {
        const note = track.notes[noteIndex];
        track.notes.splice(noteIndex, 1);
        if (this.transport.isPlaying) {
          this.rescheduleTrackEvents(track.id);
        }
        this.emit('noteRemoved', { note, trackId: track.id }, 'engine');
        this.emit('note-off', { note, trackId: track.id }, 'engine');
        this.emit('data-change', { action: 'remove-note', trackId: track.id, noteId }, 'engine');
      }
      return;
    }

    const trackId = trackIdOrNoteId;
    const noteId = maybeNoteId;
    const track = this.getTrack(trackId);
    if (!track) return;

    const noteIndex = track.notes.findIndex(n => n.id === noteId);
    if (noteIndex >= 0) {
      const note = track.notes[noteIndex];
      track.notes.splice(noteIndex, 1);
      if (this.transport.isPlaying) {
        this.rescheduleTrackEvents(trackId);
      }
      this.emit('noteRemoved', { note, trackId }, 'engine');
      this.emit('note-off', { note, trackId }, 'engine');
      this.emit('data-change', { action: 'remove-note', trackId, noteId }, 'engine');
    }
  }

  private clearTrackSchedule(trackId: string): void {
    const ids = this.scheduledEventIds.get(trackId);
    if (!ids || ids.length === 0) return;
    for (let i = 0; i < ids.length; i++) {
      try { Tone.Transport.clear(ids[i]); } catch (_) {}
    }
    ids.length = 0;
  }

  private clearAllTrackSchedules(): void {
    this.scheduledEventIds.forEach((ids) => {
      for (let i = 0; i < ids.length; i++) {
        try { Tone.Transport.clear(ids[i]); } catch (_) {}
      }
      ids.length = 0;
    });
  }

  private scheduleTrackEvents(track: MidiTrack): void {
    this.clearTrackSchedule(track.id);
    if ((track.muted || this.isTrackSolo()) && !track.solo) {
      return;
    }
    for (let i = 0; i < track.notes.length; i++) {
      const note = track.notes[i];
      if (!note.muted) {
        this.scheduleNote(note, track.id);
      }
    }
  }

  private rescheduleTrackEvents(trackId: string): void {
    if (!this.transport.isPlaying) return;
    if (this.batchDepth > 0) {
      this.dirtyTrackIds.add(trackId);
      return;
    }
    const track = this.getTrack(trackId);
    if (!track) {
      this.clearTrackSchedule(trackId);
      return;
    }
    this.scheduleTrackEvents(track);
  }

  private rescheduleTransportEvents(): void {
    if (!this.transport.isPlaying) return;
    this.clearAllTrackSchedules();
    this.scheduleAllEvents();
  }

  private resolveTrackIdForNote(note: MidiNote): string {
    if (this.tracks.length === 0) {
      return this.addTrack({
        name: `Track ${this.tracks.length + 1}`,
        channel: note.channel,
        color: this.generateTrackColor(),
        volume: 0.7,
        pan: 0,
        instrument: 'poly-synth'
      });
    }

    const trackIndex = Math.max(0, Math.min(note.track, this.tracks.length - 1));
    return this.tracks[trackIndex]?.id ?? this.addTrack({
      name: `Track ${this.tracks.length + 1}`,
      channel: note.channel,
      color: this.generateTrackColor(),
      volume: 0.7,
      pan: 0,
      instrument: 'poly-synth'
    });
  }

  private ensureTrackForNote(trackId: string, note: MidiNote): MidiTrack | undefined {
    const existing = this.getTrack(trackId);
    if (existing) return existing;

    const createdTrackId = this.addTrack({
      id: trackId,
      name: `Track ${this.tracks.length + 1}`,
      channel: note.channel,
      color: this.generateTrackColor(),
      volume: 0.7,
      pan: 0,
      instrument: 'poly-synth'
    });

    return this.getTrack(createdTrackId);
  }

  private updateNoteInTrack(trackId: string, noteId: string, updates: Partial<MidiNote>): void {
    const track = this.getTrack(trackId);
    if (!track) return;

    const noteIndex = track.notes.findIndex(n => n.id === noteId);
    if (noteIndex >= 0) {
      track.notes[noteIndex] = { ...track.notes[noteIndex], ...updates };
      if (this.transport.isPlaying) {
        this.rescheduleTrackEvents(trackId);
      }
      this.emit('noteUpdated', { note: track.notes[noteIndex], trackId }, 'engine');
      this.emit('data-change', { action: 'update-note', trackId, noteId }, 'engine');
    }
  }

  public setMidiRouting(inputChannel: number, outputChannels: number[]): void {
    this.midiRouting.set(inputChannel, outputChannels);
  }

  public getMidiRouting(inputChannel: number): number[] {
    return this.midiRouting.get(inputChannel) || [];
  }

  public routeMidiEvent(inputChannel: number, midiData: any): void {
    const outputs = this.getMidiRouting(inputChannel);
    outputs.forEach(outputChannel => {
      const targetTrack = this.tracks.find(t => t.midiInputChannel === outputChannel);
      if (targetTrack) {
        this.processMidiInput(targetTrack.id, midiData);
      }
    });
  }

  public startRecording(trackId?: string): void {
    this.transport.isRecording = true;
    if (trackId) {
      this.updateTrack(trackId, { recordEnabled: true });
    }
    this.emit('recording-change', { isRecording: true, trackId }, 'recording');
  }

  public stopRecording(): void {
    this.transport.isRecording = false;
    this.recordingNotes.forEach(note => {
      const trackId = note.track.toString();
      this.addNote(trackId, note);
    });
    this.recordingNotes.clear();
    this.emit('recording-change', { isRecording: false }, 'recording');
  }

  private initializeDefaultInstruments(): void {
    if (!this.masterGain) {
      return;
    }

    const presets = {
      'drum-machine': () => new Tone.MembraneSynth(),
      'mono-bass': () => new Tone.MonoSynth({
        oscillator: { type: 'sawtooth' },
        filter: { frequency: 300, type: 'lowpass' }
      }),
      'lead-synth': () => new Tone.Synth({
        oscillator: { type: 'square' }
      }),
      'poly-pad': () => new Tone.PolySynth(),
      'noise-synth': () => new Tone.NoiseSynth()
    };

    Object.entries(presets).forEach(([name, factory]) => {
      const instrument = factory();
      if (this.masterGain) {
        instrument.connect(this.masterGain);
      }
      this.instruments.set(name, instrument);
    });
  }

  private createInstrumentForTrack(track: MidiTrack): void {
    if (!this.masterGain) {
      return;
    }

    const instrumentType = track.instrument || 'poly-synth';
    let instrument: any;

    switch (instrumentType) {
      case 'drum-machine':
      case 'sampler-kit':
        instrument = new Tone.MembraneSynth({
          pitchDecay: 0.05,
          octaves: 6,
          oscillator: { type: 'sine' }
        });
        break;
      case 'neuro-reese':
      case 'mono-bass':
        instrument = new Tone.MonoSynth({
          oscillator: { type: 'sawtooth' },
          filter: { frequency: 450, type: 'lowpass', Q: 3 },
          envelope: { attack: 0.01, decay: 0.2, sustain: 0.7, release: 0.2 },
          filterEnvelope: { attack: 0.02, decay: 0.25, sustain: 0.4, release: 0.2, baseFrequency: 120, octaves: 3 }
        });
        break;
      case 'sub-808':
        instrument = new Tone.MonoSynth({
          oscillator: { type: 'sine' },
          filter: { frequency: 180, type: 'lowpass' },
          envelope: { attack: 0.005, decay: 0.4, sustain: 0.8, release: 0.3 }
        });
        break;
      case 'tech-lead':
      case 'lead-synth':
        instrument = new Tone.Synth({
          oscillator: { type: 'square' },
          envelope: { attack: 0.005, decay: 0.15, sustain: 0.4, release: 0.1 }
        });
        break;
      case 'liquid-pad':
      case 'poly-pad':
        instrument = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.35, decay: 0.5, sustain: 0.8, release: 1.2 }
        });
        break;
      case 'noise-synth':
      case 'fx-riser':
        instrument = new Tone.NoiseSynth({
          noise: { type: 'white' },
          envelope: { attack: 0.1, decay: 0.8, sustain: 0.2, release: 0.5 }
        });
        break;
      default:
        instrument = new Tone.PolySynth();
    }

    const existingGain = this.trackGains.get(track.id);
    if (existingGain) {
      try { existingGain.dispose(); } catch (_) {}
    }
    const existingPanner = this.trackPanners.get(track.id);
    if (existingPanner) {
      try { existingPanner.dispose(); } catch (_) {}
    }
    const trackGain = new Tone.Gain(track.muted ? 0 : this.computeEffectiveTrackGain(track));
    const trackPanner = new Tone.Panner(Math.max(-1, Math.min(1, track.pan ?? 0)));
    instrument.connect(trackGain);
    trackGain.connect(trackPanner);
    try {
      const oldMeter = this.trackMeters.get(track.id);
      if (oldMeter) oldMeter.dispose();
      const meter = new Tone.Meter({ normalRange: true, smoothing: 0.8 });
      trackGain.connect(meter);
      this.trackMeters.set(track.id, meter);
      telemetryService.registerTrackMeter(track.id, meter);
    } catch (_) {}
    trackPanner.connect(this.masterGain);
    this.trackGains.set(track.id, trackGain);
    this.trackPanners.set(track.id, trackPanner);
    this.instruments.set(track.id, instrument);
  }

  private getDefaultBusForTrack(track: MidiTrack): string {
    if (this.trackBusRouting.has(track.id)) {
      return this.trackBusRouting.get(track.id)!;
    }
    const name = track.name.toLowerCase();
    if (name.includes('kick') || name.includes('snare') || name.includes('hat') || name.includes('break') || name.includes('drum')) {
      return 'drum_bus';
    }
    if (name.includes('sub') || name.includes('bass') || name.includes('reese')) {
      return 'bass_bus';
    }
    if (name.includes('pad') || name.includes('lead') || name.includes('synth') || name.includes('chord')) {
      return 'synth_bus';
    }
    return 'master';
  }

  private computeEffectiveTrackGain(track: MidiTrack): number {
    if (track.muted || track.instrumentEnabled === false) return 0;
    if (this.isTrackSolo() && !track.solo) return 0;
    const bus = this.getDefaultBusForTrack(track);
    const busVol = this.subgroupVolumes[bus] ?? 1.0;
    return (track.volume ?? 0.7) * busVol;
  }

  private refreshTrackGain(track: MidiTrack): void {
    const trackGain = this.trackGains.get(track.id);
    if (trackGain && trackGain.gain) {
      trackGain.gain.value = this.computeEffectiveTrackGain(track);
    }
  }

  private channelToNativeTrackIndex(channel: number, fallbackIndex: number): number {
    switch (channel) {
      case 10: return 0; // Kick
      case 11: return 1; // Snare
      case 12: return 2; // Breaks
      case 1:  return 3; // Sub Bass
      case 2:  return 4; // Reese Bass
      case 3:  return 5; // Pads
      case 4:  return 6; // Leads / FX
      default: return Math.max(0, Math.min(7, fallbackIndex));
    }
  }

  public setSubgroupVolume(bus: string, volume: number): void {
    const clamped = Math.max(0, Math.min(1.5, volume));
    this.subgroupVolumes[bus] = clamped;
    if (bus === 'master') {
      this.setMasterVolume(clamped);
    }
    this.tracks.forEach((t, idx) => {
      this.refreshTrackGain(t);
      try {
        const bridge = JuceBridge.getInstance();
        if (bridge.isNative()) {
          const nativeIdx = this.channelToNativeTrackIndex(t.channel, idx);
          void bridge.setTrackVolume(nativeIdx, this.computeEffectiveTrackGain(t));
        }
      } catch (_) {}
    });
    this.emit('data-change', { action: 'subgroup-volume', bus, volume: clamped }, 'engine');
  }

  public getSubgroupVolume(bus: string): number {
    return this.subgroupVolumes[bus] ?? 1.0;
  }

  public setMasterVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1.5, volume));
    this.masterVolumeLevel = clamped;
    this.subgroupVolumes.master = clamped;
    if (this.masterGain && this.masterGain.gain) {
      this.masterGain.gain.value = clamped;
    }
    try {
      const bridge = JuceBridge.getInstance();
      if (bridge.isNative()) {
        void bridge.setMasterVolume(clamped);
      }
    } catch (_) {}
    this.emit('data-change', { action: 'master-volume', volume: clamped }, 'engine');
  }

  public getMasterVolume(): number {
    return this.masterVolumeLevel;
  }

  public setTrackBusRouting(trackId: string, outputBus: string): void {
    this.trackBusRouting.set(trackId, outputBus);
    const track = this.getTrack(trackId);
    if (track) {
      this.refreshTrackGain(track);
    }
  }

  public setTrackAuxSend(trackId: string, auxKey: string, value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    if (!this.trackSends.has(trackId)) {
      this.trackSends.set(trackId, new Map());
    }
    this.trackSends.get(trackId)!.set(auxKey, clamped);
    this.effectsEngine.updateEffectParameters(`${trackId}_${auxKey}`, { wet: clamped });
  }

  public getTrackAuxSend(trackId: string, auxKey: string): number {
    return this.trackSends.get(trackId)?.get(auxKey) ?? 0;
  }

  public setAuxBusVolume(auxId: string, volume: number): void {
    const clamped = Math.max(0, Math.min(1.5, volume));
    this.auxVolumes[auxId] = clamped;
    this.effectsEngine.updateEffectParameters(auxId, { wet: Math.min(1, clamped) });
  }

  public getEffectsEngine(): AudioEffectsEngine {
    return this.effectsEngine;
  }

  private scheduleAllEvents(): void {
    this.tracks.forEach(track => {
      this.scheduleTrackEvents(track);
    });
  }

  private scheduleNote(note: MidiNote, trackId: string): void {
    if (!this.ensureAudioGraph()) {
      return;
    }

    const instrument = this.instruments.get(trackId);
    if (!instrument) {
      return;
    }

    // Musical tick scheduling adapts seamlessly when BPM changes mid-playback
    const ppq = typeof (Tone.Transport as any)?.PPQ === 'number' && (Tone.Transport as any).PPQ > 0
      ? (Tone.Transport as any).PPQ
      : 192;
    const startTicks = Math.max(0, Math.round(note.start * ppq));
    const scheduleExpr = `${startTicks}i`;
    const noteDuration = (note.duration / Math.max(20, this.transport.bpm)) * 60;
    const frequency = Tone.Frequency(note.note, 'midi').toFrequency();

    const track = this.getTrack(trackId);
    const channel = track ? track.channel : note.channel;
    const samplerVoice = dnbSampler.getVoiceConfig(channel);
    const vel = Math.max(0.01, Math.min(1, note.velocity > 1 ? note.velocity / 127 : note.velocity));

    const eventId = Tone.Transport.schedule((time) => {
      // Never strike notes once the transport is no longer running (late callbacks after stop)
      if (!this.transport.isPlaying) return;
      // Per-note probability / chance gate (MIDI-PRO-007)
      if (typeof note.probability === 'number' && note.probability < 100 && Math.random() * 100 > note.probability) {
        return;
      }
      // Re-verify solo/mute status at note strike
      const currentTrack = this.getTrack(trackId);
      if (currentTrack) {
        if (currentTrack.muted) return;
        if (this.isTrackSolo() && !currentTrack.solo) return;
      }

      // When running inside native JUCE (NeuroMod.exe / NeuroMod.vst3), the C++ audio thread
      // already synthesizes Channels 1 (SubLock808), 2 (NeuroReese), 3/4 (LiquidVerve),
      // 10/11 (DrumSampler), and 12 (BreakSlicerPro) sample-accurately from sequenceSlots.
      // Skipping WebAudio playback on those channels prevents dual-synth layering and timing clicks.
      const nativeHandledChannels = channel === 1 || channel === 2 || channel === 3 || channel === 4 || channel === 10 || channel === 11 || channel === 12;
      if (JuceBridge.getInstance().isNative() && nativeHandledChannels) {
        return;
      }

      if (samplerVoice) {
        const destNode = this.getTrackGainInput(trackId);
        dnbSampler.triggerNote(channel, note.note, vel * 127, noteDuration, time, destNode);
      } else if (instrument instanceof Tone.PolySynth) {
        instrument.triggerAttackRelease(frequency, noteDuration, time, vel);
      } else {
        (instrument as any).triggerAttackRelease(frequency, noteDuration, time, vel);
      }
    }, scheduleExpr);

    let trackIds = this.scheduledEventIds.get(trackId);
    if (!trackIds) {
      trackIds = [];
      this.scheduledEventIds.set(trackId, trackIds);
    }
    trackIds.push(eventId);
  }

  private isTrackSolo(): boolean {
    return this.tracks.some(track => track.solo);
  }

  private setupMetronome(): void {
    if (!this.masterGain) {
      return;
    }
    this.metronome = new Tone.Player().connect(this.masterGain);
  }

  private processMidiInput(trackId: string, midiData: any): void {
    if (!this.transport.isRecording) {
      return;
    }

    const track = this.getTrack(trackId);
    if (!track?.recordEnabled) {
      return;
    }

    const note: MidiNote = {
      note: midiData.note,
      velocity: midiData.velocity,
      start: this.transport.currentTime,
      duration: 0.25,
      track: parseInt(trackId, 10),
      channel: track.channel,
      id: `recorded_${Date.now()}`
    };

    this.recordingNotes.set(note.id, note);
  }

  private generateTrackColor(): string {
    const colors = ['#ff4444', '#4444ff', '#44ff44', '#ffff44', '#ff44ff', '#44ffff'];
    return colors[this.tracks.length % colors.length];
  }

  public dispose(): void {
    this.stop();
    this.instruments.forEach(instrument => {
      if (instrument && typeof instrument.dispose === 'function') {
        instrument.dispose();
      }
    });
    this.instruments.clear();

    this.trackGains.forEach(gain => {
      if (gain && typeof gain.dispose === 'function') {
        gain.dispose();
      }
    });
    this.trackGains.clear();

    this.trackPanners.forEach(panner => {
      if (panner && typeof panner.dispose === 'function') {
        panner.dispose();
      }
    });
    this.trackPanners.clear();

    this.effectsEngine.dispose();

    if (this.masterGain) {
      this.masterGain.dispose();
      this.masterGain = null;
    }

    this.listeners.clear();
    if (this.metronome) {
      this.metronome.dispose();
      this.metronome = null;
    }
  }
}

export const midiEngine = new MidiEngine();

export function useMidiEngine() {
  return midiEngine;
}