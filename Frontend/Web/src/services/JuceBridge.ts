/**
 * Authoritative JUCE 8 WebBrowserComponent Native IPC Bridge Adapter
 * Conforms strictly to JUCE 8 WebBrowserComponent protocol:
 * - Emits integer resultId via '__juce__invoke' matching C++ int64
 * - Listens for '__juce__complete' via window.__JUCE__.backend.addEventListener
 * - Supports custom push events (e.g. 'telemetry', 'jsLog')
 * - 5000ms timeout rejection guard against leaked pending promises
 * - Full simulation fallback for standalone browser development (npm run dev)
 */

import { ModSlotDto, ModSource, ModDestination } from '../types/ModulationMatrixTypes';
import {
  HostedPluginParameterDescriptor,
  NativeAutomationSyncPayload,
} from '../types/AutomationTypes';
import { DebugLogger } from './DebugLogger';

export interface DawTransportState {
  isPlaying: boolean;
  bpm: number;
  samplePosition: number;
  currentBar: number;
  currentBeat: number;
}

export interface RenderStemOptions {
  outputDirectory?: string;
  filenamePrefix?: string;
  sampleRate?: number;
  bitDepth?: number;
  renderDiscreteStems?: boolean;
  applyLimiter?: boolean;
}

export interface RenderStemResult {
  success: boolean;
  errorMessage?: string;
  renderDurationSeconds: number;
  audioDurationSeconds: number;
  realTimeSpeedRatio: number;
  totalSamplesRendered: number;
  generatedFiles: string[];
}

export interface PluginParameters {
  tempo: number;
  complexity: number;
  swing: number;
  [key: string]: number;
}

export interface TelemetryFrame {
  peakMasterL: number;
  peakMasterR: number;
  rmsMasterL: number;
  rmsMasterR: number;
  peakBuses: number[];
  fftBins: number[];
  playheadPos?: number;
}

export interface VstPluginInfo {
  name: string;
  manufacturer: string;
  category: string;
  format?: string;
  identifier: string;
  fileOrIdentifier?: string;
  isInstrument: boolean;
}

export interface LoadedVstSlot {
  trackIndex: number;
  slotIndex: number;
  midiChannel?: number;
  identifier: string;
  name: string;
  manufacturer: string;
  format?: string;
  isInstrument: boolean;
  bypassed: boolean;
}

export interface VstScanProgress {
  scanning: boolean;
  currentIndex: number;
  totalFiles: number;
  foundCount: number;
  failedCount: number;
  currentFile: string;
  cancelled: boolean;
  completed: boolean;
}

export interface TracktionClipInfo {
  id: string;
  name: string;
  startBeat: number;
  lengthBeats: number;
  type: 'audio' | 'midi';
  autoTempo?: boolean;
  speedRatio?: number;
  pitchChange?: number;
}

export interface TracktionPluginInfo {
  index: number;
  id: string;
  name: string;
  type: string;
  enabled: boolean;
}

export interface TracktionPluginParamInfo {
  id: string;
  name: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  label: string;
}

export interface TracktionTrackInfo {
  index: number;
  id: string;
  name: string;
  muted: boolean;
  solo: boolean;
  frozen: boolean;
  volumeDb: number;
  pan: number;
  peakL?: number;
  peakR?: number;
  plugins: TracktionPluginInfo[];
  clips: TracktionClipInfo[];
}

export interface TracktionEditSnapshot {
  version: string;
  backend: string;
  bpm: number;
  isPlaying: boolean;
  looping: boolean;
  playheadBeats: number;
  canUndo: boolean;
  canRedo: boolean;
  sessionPath: string;
  tracks: TracktionTrackInfo[];
}

export interface LoadPluginResult {
  success: boolean;
  cancelled?: boolean;
  error?: string;
  trackIndex?: number;
  slotIndex?: number;
  plugin?: LoadedVstSlot;
  plugins?: VstPluginInfo[];
}

export interface BrowseFolderResult {
  success: boolean;
  cancelled?: boolean;
  path?: string;
  scanPaths?: string[];
}

export interface BreakSampleInfoDto {
  filePath: string;
  formatName: string;
  sourceSampleRate: number;
  numChannels: number;
  numSamples: number;
  durationSeconds: number;
  estimatedBpm: number;
  loadedFromFile: boolean;
  supportedWildcard?: string;
}

export interface LoadBreakResult {
  success: boolean;
  cancelled?: boolean;
  error?: string;
  info?: BreakSampleInfoDto;
}

interface PendingPromise {
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
  timer: any;
  functionName: string;
}

export class JuceBridge {
  private static instance: JuceBridge;
  private lastPromiseId: number = 0;
  private promises: Map<number, PendingPromise> = new Map();
  private isNativeAvailable: boolean = false;
  private completionToken: any = null;
  private multiplexedListeners: Map<string, Set<(data: any) => void>> = new Map();
  private backendEventTokens: Map<string, any> = new Map();
  private simIntervals: Map<string, number> = new Map();
  private queuedParams: Map<string, { paramId: string; value: number; normalized: boolean }> = new Map();
  private paramFlushScheduled: boolean = false;
  private mockState: {
    transport: DawTransportState;
    parameters: PluginParameters;
    maximized: boolean;
    modSlots: ModSlotDto[];
    loadedPlugins: LoadedVstSlot[];
    customScanPaths: string[];
  } = {
    transport: { isPlaying: false, bpm: 174, samplePosition: 0, currentBar: 1, currentBeat: 1 },
    parameters: { tempo: 174, complexity: 0.5, swing: 0.0 },
    maximized: false,
    modSlots: Array.from({ length: 64 }, (_, i) => ({
      index: i,
      source: i === 0 ? ModSource.LFO1 : i === 1 ? ModSource.Macro1 : i === 2 ? ModSource.MSEG1 : ModSource.None,
      destination: i === 0 ? ModDestination.ReeseCutoff : i === 1 ? ModDestination.ReeseDrive : i === 2 ? ModDestination.Sub808PitchDecay : ModDestination.None,
      amount: i === 0 ? 0.65 : i === 1 ? 0.45 : i === 2 ? 0.8 : 0.0,
      enabled: true
    })),
    loadedPlugins: [],
    customScanPaths: []
  };

  private constructor() {
    this.detectEnvironment();
    this.setupEventListeners();
  }

  public static getInstance(): JuceBridge {
    if (!JuceBridge.instance) {
      JuceBridge.instance = new JuceBridge();
    }
    return JuceBridge.instance;
  }

  public isNative(): boolean {
    return this.isNativeAvailable;
  }

  private detectEnvironment(): void {
    if (typeof window === 'undefined') {
      this.isNativeAvailable = false;
      return;
    }

    const juceBackend = (window as any).__JUCE__?.backend;
    this.isNativeAvailable = typeof juceBackend?.addEventListener === 'function' &&
                             typeof juceBackend?.emitEvent === 'function';

    if (this.isNativeAvailable) {
      DebugLogger.info('JuceBridge', 'Native JUCE 8 WebBrowser backend detected.');
    } else {
      DebugLogger.info('JuceBridge', 'Standalone web browser detected: running in simulation mode.');
    }
  }

  private setupEventListeners(): void {
    if (typeof window === 'undefined') return;

    // 1. Native JUCE 8 Backend Event Listener
    if (this.isNativeAvailable) {
      const backend = (window as any).__JUCE__.backend;
      this.completionToken = backend.addEventListener(
        '__juce__complete',
        (eventData: { promiseId: number; result: any }) => {
          this.handleCompletion(eventData);
        }
      );
    }

    // 2. DOM CustomEvent fallback (for test harnesses or synthetic polyfills)
    window.addEventListener('__juce__complete', ((event: CustomEvent) => {
      this.handleCompletion(event.detail);
    }) as EventListener);
  }

  private handleCompletion(data: { promiseId: number; result: any } | undefined): void {
    if (!data || typeof data.promiseId !== 'number') return;
    const { promiseId, result } = data;

    if (this.promises.has(promiseId)) {
      const pending = this.promises.get(promiseId)!;
      window.clearTimeout(pending.timer);
      this.promises.delete(promiseId);
      pending.resolve(result);
    }
  }

  /**
   * Invoke a registered native function with integer resultId and 5000ms timeout guard
   */
  public async invoke<T = any>(functionName: string, ...args: any[]): Promise<T> {
    if (!this.isNativeAvailable) {
      return this.simulateNativeCall<T>(functionName, args);
    }

    return new Promise<T>((resolve, reject) => {
      const promiseId = this.lastPromiseId++;

      // Timeout guard against hung or unhandled native calls (extended for long-running disk/DSP/dialog ops)
      const timeoutMs =
        functionName === 'scanVstPlugins' ? 300000 :
        functionName === 'scanPlugins' ? 300000 :
        functionName === 'browseAndLoadPlugin' ? 300000 :
        functionName === 'browseScanFolder' ? 300000 :
        functionName === 'browseProjectFolder' ? 300000 :
        functionName === 'saveProjectAs' ? 300000 :
        functionName === 'browseAndImportAudioClip' ? 300000 :
        functionName === 'getAudioClips' ? 25000 :
        functionName === 'getAvailablePlugins' ? 25000 :
        functionName === 'getLoadedPlugins' ? 15000 :
        functionName === 'loadPlugin' ? 30000 :
        functionName === 'bounceTarget' ? 180000 :
        functionName === 'exportAllTracksStems' ? 300000 :
        functionName === 'renderStems' ? 180000 :
        5000;

      const timer = window.setTimeout(() => {
        if (this.promises.has(promiseId)) {
          this.promises.delete(promiseId);
          reject(new Error(`[JuceBridge] Timeout waiting for native response: ${functionName} (resultId: ${promiseId})`));
        }
      }, timeoutMs);

      this.promises.set(promiseId, { resolve, reject, timer, functionName });

      try {
        (window as any).__JUCE__.backend.emitEvent('__juce__invoke', {
          name: functionName,
          params: args,
          resultId: promiseId
        });
      } catch (err) {
        window.clearTimeout(timer);
        this.promises.delete(promiseId);
        reject(err);
      }
    });
  }

  /**
   * Fire-and-forget IPC emission without allocating Promises or timeout timers.
   */
  public emitNative(eventName: string, payload: any): void {
    if (!this.isNativeAvailable || typeof window === 'undefined') return;
    try {
      (window as any).__JUCE__?.backend?.emitEvent?.(eventName, payload);
    } catch (_) {}
  }

  /**
   * Coalesces high-frequency parameter changes into one batched native call per animation frame.
   */
  public queueParameter(paramId: string, value: number, normalized: boolean = false): void {
    this.queuedParams.set(paramId, { paramId, value, normalized });
    if (this.paramFlushScheduled) return;
    this.paramFlushScheduled = true;

    const flush = () => {
      this.paramFlushScheduled = false;
      if (this.queuedParams.size === 0) return;
      const batch = Array.from(this.queuedParams.values());
      this.queuedParams.clear();
      void this.invoke<boolean>('setPluginParametersBatch', batch);
    };

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(flush);
    } else {
      setTimeout(flush, 0);
    }
  }

  /**
   * Multiplexed native backend event subscription: attaches at most ONE backend listener per eventName.
   */
  public on(eventName: string, callback: (data: any) => void): () => void {
    if (typeof window === 'undefined') return () => {};

    let listeners = this.multiplexedListeners.get(eventName);
    if (!listeners) {
      listeners = new Set();
      this.multiplexedListeners.set(eventName, listeners);
    }
    listeners.add(callback);

    if (this.isNativeAvailable && typeof (window as any).__JUCE__?.backend?.addEventListener === 'function') {
      if (!this.backendEventTokens.has(eventName)) {
        const token = (window as any).__JUCE__.backend.addEventListener(eventName, (data: any) => {
          const subs = this.multiplexedListeners.get(eventName);
          if (!subs) return;
          subs.forEach((cb) => {
            try { cb(data); } catch (_) {}
          });
        });
        this.backendEventTokens.set(eventName, token);
      }

      return () => {
        const subs = this.multiplexedListeners.get(eventName);
        if (!subs) return;
        subs.delete(callback);
        if (subs.size === 0) {
          this.multiplexedListeners.delete(eventName);
          const token = this.backendEventTokens.get(eventName);
          if (token !== undefined) {
            this.backendEventTokens.delete(eventName);
            if (typeof (window as any).__JUCE__?.backend?.removeEventListener === 'function') {
              (window as any).__JUCE__.backend.removeEventListener(token);
            }
          }
        }
      };
    }

    // Browser simulation fallback for telemetry (shared single interval)
    if (eventName === 'telemetry') {
      if (!this.simIntervals.has(eventName)) {
        const interval = window.setInterval(() => {
          const subs = this.multiplexedListeners.get('telemetry');
          if (!subs || subs.size === 0) return;
          const simPayload = {
            peakMasterL: Math.random() * 0.15,
            peakMasterR: Math.random() * 0.15,
            rmsMasterL: 0.05,
            rmsMasterR: 0.05,
            peakBuses: [0, 0, 0, 0, 0, 0, 0, 0],
            fftBins: new Array(512).fill(0),
            playheadPos: 0,
          };
          subs.forEach((cb) => {
            try { cb(simPayload); } catch (_) {}
          });
        }, 50);
        this.simIntervals.set(eventName, interval);
      }

      return () => {
        const subs = this.multiplexedListeners.get(eventName);
        if (!subs) return;
        subs.delete(callback);
        if (subs.size === 0) {
          this.multiplexedListeners.delete(eventName);
          const iv = this.simIntervals.get(eventName);
          if (iv !== undefined) {
            window.clearInterval(iv);
            this.simIntervals.delete(eventName);
          }
        }
      };
    }

    return () => {
      this.multiplexedListeners.get(eventName)?.delete(callback);
    };
  }

  // --- High-Level Native Function Wrappers ---

  public async triggerNativeNote(channel: number, midiNote: number, velocity: number): Promise<boolean> {
    return this.invoke<boolean>('triggerNativeNote', channel, midiNote, velocity);
  }

  public async triggerNativeNoteOff(channel: number, midiNote: number, velocity?: number): Promise<boolean> {
    if (typeof velocity === 'number') {
      return this.invoke<boolean>('triggerNativeNoteOff', channel, midiNote, velocity);
    }
    return this.invoke<boolean>('triggerNativeNoteOff', channel, midiNote);
  }

  public async setParameter(paramId: string, value: number): Promise<boolean> {
    return this.invoke<boolean>('setPluginParameter', paramId, value);
  }

  public async beginParameterGesture(paramId: string): Promise<boolean> {
    return this.invoke<boolean>('beginParameterGesture', paramId);
  }

  public async endParameterGesture(paramId: string): Promise<boolean> {
    return this.invoke<boolean>('endParameterGesture', paramId);
  }

  public async getPluginParameters(): Promise<PluginParameters> {
    return this.invoke<PluginParameters>('getPluginParameters');
  }

  public async getDawTransportState(): Promise<DawTransportState> {
    return this.invoke<DawTransportState>('getDawTransportState');
  }

  public async syncTimeline(tracksData: any): Promise<boolean> {
    return this.invoke<boolean>('syncArrangeGridToNative', tracksData);
  }

  public async syncArrangeGridToNative(tracksData: any): Promise<boolean> {
    return this.invoke<boolean>('syncArrangeGridToNative', tracksData);
  }

  public async toggleMaximizeWindow(): Promise<boolean> {
    return this.invoke<boolean>('toggleMaximizeWindow');
  }

  public async isWindowMaximized(): Promise<boolean> {
    return this.invoke<boolean>('isWindowMaximized');
  }

  public async connectReaper(): Promise<boolean> {
    return this.invoke<boolean>('connectReaper');
  }

  public async triggerComposition(): Promise<boolean> {
    return this.invoke<boolean>('triggerComposition');
  }

  public async setTransportState(isPlaying: boolean, bpm: number, beats: number): Promise<boolean> {
    return this.invoke<boolean>('setTransportState', isPlaying, bpm, beats);
  }

  public async getAudioClipWaveform(clipId: string, numBins = 2048): Promise<number[]> {
    const res = await this.invoke<number[]>('getAudioClipWaveform', clipId, numBins);
    return Array.isArray(res) ? res : [];
  }

  public async setLoopRegion(enabled: boolean, startBeats: number, endBeats: number, seekToLoopStart = false): Promise<boolean> {
    return this.invoke<boolean>('setLoopRegion', enabled, startBeats, endBeats, seekToLoopStart);
  }

  public async setPluginAlwaysOnTop(trackIndex: number, slotIndex: number, pinned: boolean): Promise<boolean> {
    return this.invoke<boolean>('setPluginAlwaysOnTop', trackIndex, slotIndex, pinned);
  }

  public async setTrackVolume(trackIndex: number, gain: number): Promise<boolean> {
    return this.invoke<boolean>('setTrackVolume', trackIndex, gain);
  }

  public async setTrackPan(trackIndex: number, pan: number): Promise<boolean> {
    return this.invoke<boolean>('setTrackPan', trackIndex, pan);
  }

  public async setTrackPreFader(trackIndex: number, preFader: boolean): Promise<boolean> {
    return this.invoke<boolean>('setTrackPreFader', trackIndex, preFader);
  }

  public async setAuxReturnState(
    auxIndex: number,
    volume: number,
    muted: boolean,
    solo: boolean,
    fxParamValue: number
  ): Promise<boolean> {
    return this.invoke<boolean>('setAuxReturnState', auxIndex, volume, muted, solo, fxParamValue);
  }

  public async setMasterVolume(gain: number): Promise<boolean> {
    return this.invoke<boolean>('setMasterVolume', gain);
  }

  public async setMasterMonitorMono(isMono: boolean): Promise<boolean> {
    return this.invoke<boolean>('setMasterMonitorMono', isMono);
  }

  public async getAiModuleState(): Promise<{
    enabled: boolean;
    humanizeAmount: number;
    harmonizeCh3: boolean;
    transformedNotesCount: number;
  }> {
    return this.invoke('getAiModuleState');
  }

  public async setAiModuleConfig(
    enabled: boolean,
    humanizeAmount: number,
    harmonizeCh3: boolean
  ): Promise<boolean> {
    return this.invoke<boolean>('setAiModuleConfig', enabled, humanizeAmount, harmonizeCh3);
  }

  public async setTrackChannelEq(
    trackIndex: number,
    eq: {
      enabled: boolean;
      phaseInvert?: boolean;
      hpfEnabled: boolean;
      hpfFreq: number;
      lowFreq: number;
      lowGainDb: number;
      midFreq: number;
      midGainDb: number;
      midQ: number;
      highFreq: number;
      highGainDb: number;
    }
  ): Promise<boolean> {
    return this.invoke<boolean>('setTrackChannelEq', trackIndex, eq);
  }

  public async setRecordArmed(armed: boolean): Promise<boolean> {
    return this.invoke<boolean>('setRecordArmed', armed);
  }

  public async setMetronomeEnabled(enabled: boolean): Promise<boolean> {
    return this.invoke<boolean>('setMetronomeEnabled', enabled);
  }

  public async startRecording(): Promise<boolean> {
    return this.invoke<boolean>('startRecording');
  }

  public async stopRecording(): Promise<{ success?: boolean; audioClipId?: string; midiEventCount?: number }> {
    return this.invoke<{ success?: boolean; audioClipId?: string; midiEventCount?: number }>('stopRecording');
  }

  public async importAudioClip(filePath: string, trackIndex: number = 0, startSample: number = 0): Promise<{ success?: boolean; clipId?: string; error?: string }> {
    return this.invoke<{ success?: boolean; clipId?: string; error?: string }>('importAudioClip', filePath, trackIndex, startSample);
  }

  public async browseAndImportAudioClip(trackIndex: number = 0, startSample: number = 0): Promise<{ success?: boolean; clipId?: string; name?: string; filePath?: string; cancelled?: boolean; error?: string }> {
    return this.invoke('browseAndImportAudioClip', trackIndex, startSample);
  }

  public async freezeTrackToAudioClip(trackIndex: number, trackName: string, targetAudioTrackIndex: number): Promise<{ success?: boolean; clipId?: string; audioTrackIndex?: number; bypassedSlots?: number; error?: string }> {
    return this.invoke('freezeTrackToAudioClip', trackIndex, trackName, targetAudioTrackIndex);
  }

  public async unfreezeTrackAudioClip(trackIndex: number, clipId: string): Promise<{ success?: boolean; restoredSlots?: number }> {
    return this.invoke('unfreezeTrackAudioClip', trackIndex, clipId);
  }

  public async setTempoMap(points: Array<{ beat: number; bpm: number }>, numerator: number = 4, denominator: number = 4): Promise<boolean> {
    return this.invoke<boolean>('setTempoMap', points, numerator, denominator);
  }

  public async getMcpBridgeStatus(): Promise<{ running: boolean; port: number; writesEnabled: boolean } | null> {
    return this.invoke<{ running: boolean; port: number; writesEnabled: boolean }>('getMcpBridgeStatus').catch(() => null);
  }

  public async setMcpWritesEnabled(enabled: boolean): Promise<boolean> {
    return this.invoke<boolean>('setMcpWritesEnabled', enabled).catch(() => false);
  }

  // --- STUDIO-PRO-002: Unified Per-Project Working Folder ---
  public async getProjectWorkspace(): Promise<{
    projectName: string;
    rootDir: string;
    editFile: string;
    samplesDir: string;
    audioDir: string;
    midiDir: string;
    bouncesDir: string;
    rendersDir: string;
    templatesDir: string;
  } | null> {
    return this.invoke('getProjectWorkspace').catch(() => null);
  }

  public async createOrOpenProjectFolder(projectName: string, parentDir: string = ''): Promise<any> {
    return this.invoke('createOrOpenProjectFolder', projectName, parentDir);
  }

  public async browseProjectFolder(): Promise<any> {
    return this.invoke('browseProjectFolder');
  }

  public async openProjectFolderInExplorer(): Promise<boolean> {
    return this.invoke<boolean>('openProjectFolderInExplorer').catch(() => false);
  }

  public async saveProjectAs(): Promise<{ success?: boolean; cancelled?: boolean; projectName?: string; rootDir?: string; editFile?: string }> {
    return this.invoke('saveProjectAs');
  }

  public async exportAllTracksStems(opts: {
    startBeat?: number;
    endBeat?: number;
    sampleRate?: number;
    bitDepth?: number;
    tailSeconds?: number;
    applyLimiter?: boolean;
  }): Promise<{ success?: boolean; outputDir?: string; count?: number; files?: string[]; error?: string }> {
    return this.invoke('exportAllTracksStems', opts);
  }

  // --- STUDIO-PRO-003: Channel Strip Templates ---
  public async listChannelStripTemplates(): Promise<any[]> {
    return this.invoke<any[]>('listChannelStripTemplates').catch(() => []);
  }

  public async saveChannelStripTemplate(trackIndex: number, name: string, category: string, templateData: any): Promise<{ success?: boolean; filePath?: string }> {
    return this.invoke('saveChannelStripTemplate', trackIndex, name, category, templateData);
  }

  public async loadChannelStripTemplate(trackIndex: number, filePath: string): Promise<{ success?: boolean; template?: any }> {
    return this.invoke('loadChannelStripTemplate', trackIndex, filePath);
  }

  public async deleteChannelStripTemplate(filePath: string): Promise<boolean> {
    return this.invoke<boolean>('deleteChannelStripTemplate', filePath).catch(() => false);
  }

  // --- STUDIO-PRO-004: Pro Bounce Suite (Track, Region, MIDI Clip, Master) ---
  public async bounceTarget(opts: {
    mode: 'track' | 'region' | 'midiClip' | 'master';
    trackIndex?: number;
    startBeat?: number;
    endBeat?: number;
    clipName?: string;
    bitDepth?: number;
    tailSeconds?: number;
    importToNewTrack?: boolean;
    muteSource?: boolean;
  }): Promise<{ success?: boolean; outputPath?: string; clipId?: string; error?: string }> {
    return this.invoke('bounceTarget', opts);
  }

  public async getAudioClips(): Promise<Array<{ id: string; name: string; trackIndex: number; startSample: number; sourceOffsetSamples?: number; lengthSamples: number; gain: number; playbackRate?: number; pitchSemitones?: number; warpEnabled?: boolean; fadeInSamples?: number; fadeOutSamples?: number; muted: boolean; reversed?: boolean; sampleRate?: number; numChannels?: number; isMono?: boolean; isLooping?: boolean; peaks: number[]; peaksRight?: number[] }>> {
    return this.invoke('getAudioClips');
  }

  public async editAudioClip(
    clipId: string,
    startSample: number,
    sourceOffsetSamples: number,
    lengthSamples: number,
    gain: number,
    fadeInSamples: number,
    fadeOutSamples: number,
    muted: boolean,
    trackIndex?: number
  ): Promise<boolean> {
    if (typeof trackIndex === 'number') {
      return this.invoke<boolean>(
        'editAudioClip',
        clipId,
        startSample,
        sourceOffsetSamples,
        lengthSamples,
        gain,
        fadeInSamples,
        fadeOutSamples,
        muted,
        trackIndex
      );
    }
    return this.invoke<boolean>(
      'editAudioClip',
      clipId,
      startSample,
      sourceOffsetSamples,
      lengthSamples,
      gain,
      fadeInSamples,
      fadeOutSamples,
      muted
    );
  }

  public async splitAudioClip(clipId: string, splitSample: number): Promise<{ success: boolean; newClipId?: string }> {
    return this.invoke('splitAudioClip', clipId, splitSample);
  }

  public async setAudioClipWarp(clipId: string, playbackRate: number, pitchSemitones: number, warpEnabled: boolean): Promise<boolean> {
    return this.invoke<boolean>('setAudioClipWarp', clipId, playbackRate, pitchSemitones, warpEnabled);
  }

  public async exportNativeEngineState(): Promise<{
    vstStateXml?: string;
    audioTrackMono?: boolean[];
    audioClips?: Array<Record<string, any>>;
  }> {
    return this.invoke('exportNativeEngineState');
  }

  public async importNativeEngineState(state: {
    vstStateXml?: string;
    audioTrackMono?: boolean[];
    audioClips?: Array<Record<string, any>>;
  }): Promise<{ success: boolean; restoredVsts?: number; restoredClips?: number }> {
    return this.invoke('importNativeEngineState', state);
  }

  // 8-Slot Stereo Live Looper & Retro-Grab
  public async looperGetState(): Promise<Array<{
    index: number;
    state: number;
    lengthSamples: number;
    playheadNorm: number;
    volume: number;
    rate: number;
    reversed: boolean;
    muted: boolean;
  }>> {
    return this.invoke('looperGetState');
  }

  public async looperSetSlotAction(slotIndex: number, action: 'record' | 'overdub' | 'play' | 'stop' | 'clear' | 'reverse' | 'half' | 'double' | 'normal' | 'mute'): Promise<boolean> {
    return this.invoke<boolean>('looperSetSlotAction', slotIndex, action);
  }

  public async looperSetSlotVolume(slotIndex: number, volume: number): Promise<boolean> {
    return this.invoke<boolean>('looperSetSlotVolume', slotIndex, volume);
  }

  public async looperRetroGrab(slotIndex: number, bars: number): Promise<boolean> {
    return this.invoke<boolean>('looperRetroGrab', slotIndex, bars);
  }

  public async looperBounceToTrack(slotIndex: number, audioTrackIndex: number = 0): Promise<{ success: boolean; clipId?: string }> {
    return this.invoke('looperBounceToTrack', slotIndex, audioTrackIndex);
  }

  // NeuroMod v3 Tracktion Engine Bindings
  public async getEngineInfo(): Promise<{ version?: string; backend?: string; trackCount?: number; bpm?: number; canUndo?: boolean; canRedo?: boolean } | null> {
    try {
      return await this.invoke('getEngineInfo');
    } catch {
      return null;
    }
  }

  public async freezeTrack(trackIndex: number, frozen: boolean): Promise<boolean> {
    return this.invoke<boolean>('freezeTrack', trackIndex, frozen);
  }

  public async addTracktionFx(trackIndex: number, fxType: string): Promise<boolean> {
    return this.invoke<boolean>('addTracktionFx', trackIndex, fxType);
  }

  public async tracktionUndo(): Promise<boolean> {
    return this.invoke<boolean>('tracktionUndo');
  }

  public async tracktionRedo(): Promise<boolean> {
    return this.invoke<boolean>('tracktionRedo');
  }

  public async saveTracktionEdit(): Promise<boolean> {
    return this.invoke<boolean>('saveTracktionEdit');
  }

  public async loadTracktionEdit(): Promise<{ success: boolean; path?: string }> {
    return this.invoke('loadTracktionEdit');
  }

  public async renameTracktionTrack(trackIndex: number, name: string): Promise<boolean> {
    return this.invoke<boolean>('renameTracktionTrack', trackIndex, name);
  }

  public async setTracktionPlayhead(beats: number): Promise<boolean> {
    return this.invoke<boolean>('setTracktionPlayhead', beats);
  }

  public async getTracktionPluginParams(trackIndex: number, pluginIndex: number): Promise<TracktionPluginParamInfo[]> {
    return this.invoke<TracktionPluginParamInfo[]>('getTracktionPluginParams', trackIndex, pluginIndex);
  }

  public async setTracktionPluginParam(trackIndex: number, pluginIndex: number, paramId: string, value: number): Promise<boolean> {
    return this.invoke<boolean>('setTracktionPluginParam', trackIndex, pluginIndex, paramId, value);
  }

  public async moveTracktionPlugin(trackIndex: number, fromIndex: number, toIndex: number): Promise<boolean> {
    return this.invoke<boolean>('moveTracktionPlugin', trackIndex, fromIndex, toIndex);
  }

  public async deleteTracktionClip(trackIndex: number, clipId: string): Promise<boolean> {
    return this.invoke<boolean>('deleteTracktionClip', trackIndex, clipId);
  }

  public async renderTracktionStems(): Promise<{ success: boolean; count?: number; dir?: string }> {
    return this.invoke('renderTracktionStems');
  }

  public async setTrackAuxSend(trackIndex: number, busNum: number, gain: number): Promise<boolean> {
    return this.invoke<boolean>('setTrackAuxSend', trackIndex, busNum, gain);
  }

  public async setTrackRemote(trackIndex: number, remoteIndex: number, value: number): Promise<boolean> {
    return this.invoke<boolean>('setTrackRemote', trackIndex, remoteIndex, value).catch(() => false);
  }

  public async setTracktionAutomationPoint(trackIndex: number, pluginIndex: number, paramId: string, beat: number, value: number): Promise<boolean> {
    return this.invoke<boolean>('setTracktionAutomationPoint', trackIndex, pluginIndex, paramId, beat, value);
  }

  public async addTracktionTempoChange(beat: number, bpm: number): Promise<boolean> {
    return this.invoke<boolean>('addTracktionTempoChange', beat, bpm);
  }

  public async getTracktionEditSnapshot(): Promise<TracktionEditSnapshot | null> {
    try {
      return await this.invoke<TracktionEditSnapshot>('getTracktionEditSnapshot');
    } catch {
      return null;
    }
  }

  public async addTracktionAudioTrack(): Promise<TracktionEditSnapshot | null> {
    return this.invoke<TracktionEditSnapshot>('addTracktionAudioTrack');
  }

  public async setTracktionTrackMute(trackIndex: number, muted: boolean): Promise<boolean> {
    return this.invoke<boolean>('setTracktionTrackMute', trackIndex, muted);
  }

  public async setTracktionTrackSolo(trackIndex: number, solo: boolean): Promise<boolean> {
    return this.invoke<boolean>('setTracktionTrackSolo', trackIndex, solo);
  }

  public async setTracktionTrackPan(trackIndex: number, pan: number): Promise<boolean> {
    return this.invoke<boolean>('setTracktionTrackPan', trackIndex, pan);
  }

  public async toggleTracktionPluginBypass(trackIndex: number, pluginIndex: number): Promise<boolean> {
    return this.invoke<boolean>('toggleTracktionPluginBypass', trackIndex, pluginIndex);
  }

  public async removeTracktionPlugin(trackIndex: number, pluginIndex: number): Promise<boolean> {
    return this.invoke<boolean>('removeTracktionPlugin', trackIndex, pluginIndex);
  }

  public async setTracktionClipWarp(
    trackIndex: number,
    clipId: string,
    autoTempo: boolean,
    speedRatio: number,
    pitchSemitones: number
  ): Promise<boolean> {
    return this.invoke<boolean>('setTracktionClipWarp', trackIndex, clipId, autoTempo, speedRatio, pitchSemitones);
  }

  public async browseAndImportTracktionAudio(trackIndex: number): Promise<{ success: boolean; clipId?: string }> {
    return this.invoke('browseAndImportTracktionAudio', trackIndex);
  }

  public async openTracktionPluginWindow(trackIndex: number, pluginIndex: number): Promise<boolean> {
    return this.invoke<boolean>('openTracktionPluginWindow', trackIndex, pluginIndex);
  }

  public async browseAndLoadTracktionVst3(trackIndex: number): Promise<{ success: boolean; name?: string }> {
    return this.invoke('browseAndLoadTracktionVst3', trackIndex);
  }

  public async openTracktionAudioSettings(): Promise<boolean> {
    return this.invoke<boolean>('openTracktionAudioSettings');
  }

  public async tracktionRecord(start: boolean): Promise<boolean> {
    return this.invoke<boolean>('tracktionRecord', start);
  }

  public async renderTracktionMasterWav(): Promise<{ success: boolean; path?: string }> {
    return this.invoke('renderTracktionMasterWav');
  }

  public async executeDsl(
    script: string,
    label: string = 'DSL Script',
    dryRun: boolean = false
  ): Promise<{
    ok: boolean;
    dryRun?: boolean;
    transaction?: string;
    executedCount?: number;
    actions?: string[];
    errors?: string[];
    canUndo?: boolean;
    canRedo?: boolean;
  }> {
    return this.invoke('executeDsl', script, label, dryRun);
  }

  public async getPluginScanProgress(): Promise<{
    scanning?: boolean;
    currentPlugin?: string;
    progress?: number;
    foundCount?: number;
  }> {
    return this.invoke('getPluginScanProgress').catch(() => ({ scanning: false, progress: 0, foundCount: 0 }));
  }

  public async logDebugMarker(note: string, uiContext: Record<string, unknown> = {}): Promise<boolean> {
    return this.invoke<boolean>('logDebugMarker', note, uiContext).catch(() => false);
  }

  public async setLoopRecordMode(mode: 'takes' | 'overdub' | 'replace'): Promise<boolean> {
    return this.invoke<boolean>('setLoopRecordMode', mode).catch(() => false);
  }

  public async setRecordSource(source: 'auto' | 'resample' | 'hardware'): Promise<boolean> {
    return this.invoke<boolean>('setRecordSource', source).catch(() => false);
  }

  public async setAudioTrackMono(trackIndex: number, isMono: boolean): Promise<boolean> {
    return this.invoke<boolean>('setAudioTrackMono', trackIndex, isMono);
  }

  public async setAudioTrackParams(
    trackIndex: number,
    muted: boolean,
    solo: boolean,
    gain: number,
    pan: number,
    phaseInvert: boolean
  ): Promise<boolean> {
    return this.invoke<boolean>('setAudioTrackParams', trackIndex, muted, solo, gain, pan, phaseInvert);
  }

  public async importAudioBase64(name: string, base64Data: string, trackIndex: number = 0, startSample: number = 0): Promise<{ success: boolean; clipId?: string; error?: string }> {
    return this.invoke('importAudioBase64', name, base64Data, trackIndex, startSample);
  }

  public async removeAudioClip(clipId: string): Promise<boolean> {
    return this.invoke<boolean>('removeAudioClip', clipId);
  }

  public async setAudioClipReversed(clipId: string, reversed: boolean): Promise<boolean> {
    return this.invoke<boolean>('setAudioClipReversed', clipId, reversed);
  }

  public async duplicateAudioClip(clipId: string, newStartSample: number, targetTrackIndex?: number): Promise<{ success: boolean; clipId?: string; newClipId?: string }> {
    if (typeof targetTrackIndex === 'number') {
      return this.invoke('duplicateAudioClip', clipId, newStartSample, targetTrackIndex);
    }
    return this.invoke('duplicateAudioClip', clipId, newStartSample);
  }

  public async setTrackMute(channel: number, muted: boolean): Promise<boolean> {
    return this.invoke<boolean>('setTrackMute', channel, muted);
  }

  public async setTrackSolo(channel: number, solo: boolean): Promise<boolean> {
    return this.invoke<boolean>('setTrackSolo', channel, solo);
  }

  public async requestTelemetry(): Promise<TelemetryFrame> {
    return this.invoke<TelemetryFrame>('requestTelemetry');
  }

  // --- Phase 5: Native VST3 Hosting IPC ---

  public async scanVstPlugins(forceRescan: boolean = false): Promise<any> {
    return this.invoke('scanVstPlugins', forceRescan);
  }

  public async cancelVstScan(): Promise<boolean> {
    return this.invoke<boolean>('cancelVstScan');
  }

  public async clearPluginBlacklist(): Promise<boolean> {
    return this.invoke<boolean>('clearPluginBlacklist');
  }

  public async getBlacklistedPlugins(): Promise<string[]> {
    return this.invoke<string[]>('getBlacklistedPlugins');
  }

  public async getAvailablePlugins(): Promise<VstPluginInfo[]> {
    return this.invoke<VstPluginInfo[]>('getAvailablePlugins');
  }

  public async loadPlugin(
    trackIndex: number,
    slotIndex: number,
    identifier: string,
    midiChannel: number = 0,
    autoOpenEditor: boolean = true
  ): Promise<LoadPluginResult | boolean> {
    return this.invoke<LoadPluginResult | boolean>('loadPlugin', trackIndex, slotIndex, identifier, midiChannel, autoOpenEditor);
  }

  public async browseAndLoadPlugin(
    trackIndex: number,
    slotIndex: number,
    midiChannel: number = 0,
    autoOpenEditor: boolean = true
  ): Promise<LoadPluginResult> {
    return this.invoke<LoadPluginResult>('browseAndLoadPlugin', trackIndex, slotIndex, midiChannel, autoOpenEditor);
  }

  public async browseScanFolder(): Promise<BrowseFolderResult> {
    return this.invoke<BrowseFolderResult>('browseScanFolder');
  }

  public async openPluginWindow(trackIndex: number, slotIndex: number): Promise<boolean> {
    return this.invoke<boolean>('openPluginWindow', trackIndex, slotIndex);
  }

  public async closePluginWindow(trackIndex: number, slotIndex: number): Promise<boolean> {
    return this.invoke<boolean>('closePluginWindow', trackIndex, slotIndex);
  }

  public async unloadPlugin(trackIndex: number, slotIndex: number): Promise<boolean> {
    return this.invoke<boolean>('unloadPlugin', trackIndex, slotIndex);
  }

  public async swapPluginSlots(trackIndex: number, fromSlot: number, toSlot: number): Promise<boolean> {
    return this.invoke<boolean>('swapPluginSlots', trackIndex, fromSlot, toSlot);
  }

  public async setPluginBypass(trackIndex: number, slotIndex: number, bypassed: boolean): Promise<boolean> {
    return this.invoke<boolean>('setPluginBypass', trackIndex, slotIndex, bypassed);
  }

  public async getLoadedPlugins(): Promise<LoadedVstSlot[]> {
    return this.invoke<LoadedVstSlot[]>('getLoadedPlugins');
  }

  public async getSupportedFormats(): Promise<string[]> {
    return this.invoke<string[]>('getSupportedFormats');
  }

  public async getScanPaths(): Promise<string[]> {
    return this.invoke<string[]>('getScanPaths');
  }

  public async addCustomScanPath(path: string): Promise<boolean> {
    return this.invoke<boolean>('addCustomScanPath', path);
  }

  public async removeCustomScanPath(path: string): Promise<boolean> {
    return this.invoke<boolean>('removeCustomScanPath', path);
  }

  // --- Phase 3: Modulation Matrix IPC Bindings ---

  public async setModSlot(slotIndex: number, source: number, destination: number, amount: number, enabled: boolean): Promise<boolean> {
    return this.invoke<boolean>('setModSlot', slotIndex, source, destination, amount, enabled);
  }

  public async getModMatrixState(): Promise<ModSlotDto[]> {
    return this.invoke<ModSlotDto[]>('getModMatrixState');
  }

  public async clearModSlot(slotIndex: number): Promise<boolean> {
    return this.invoke<boolean>('clearModSlot', slotIndex);
  }

  public async resetModMatrix(): Promise<boolean> {
    return this.invoke<boolean>('resetModMatrix');
  }

  // --- GDAW-001: Chaotic Attractor Bank & Audio-Rate Telemetry ---
  public async setChaosParams(
    rateHz: number,
    chaosAmount: number,
    frozen: boolean,
    reseed: boolean = false,
    seed?: number
  ): Promise<boolean> {
    const params = seed !== undefined
      ? [rateHz, chaosAmount, frozen, reseed, seed]
      : [rateHz, chaosAmount, frozen, reseed];
    return this.invoke<boolean>('setChaosParams', ...params);
  }

  public async getChaosState(): Promise<{
    rateHz: number;
    chaosAmount: number;
    frozen: boolean;
    seed: number;
    lorenz: number;
    lorenzY: number;
    rossler: number;
    henon: number;
    audioSub: number;
    audioReese: number;
  }> {
    return this.invoke('getChaosState');
  }

  // --- GDAW-003 & GDAW-004: Source Direct Breakbeat Micro-Editor, Phase Camouflage & Akai Vintage Sampler ---
  public async setBreakSliceParams(
    sliceIndex: number,
    isReverse: boolean,
    pitchEnvAmount: number,
    pitchEnvDecaySec: number,
    gain: number,
    pan: number
  ): Promise<boolean> {
    return this.invoke<boolean>(
      'setBreakSliceParams',
      sliceIndex,
      isReverse,
      pitchEnvAmount,
      pitchEnvDecaySec,
      gain,
      pan
    );
  }

  public async setBreakSliceMicroEdit(
    sliceIndex: number,
    startOffsetSamples: number,
    ampDecaySec: number,
    tuneSemitones: number
  ): Promise<boolean> {
    return this.invoke<boolean>('setBreakSliceMicroEdit', sliceIndex, startOffsetSamples, ampDecaySec, tuneSemitones);
  }

  public async setBreakCamouflageParams(hpfHz: number, monoFold: number): Promise<boolean> {
    return this.invoke<boolean>('setBreakCamouflageParams', hpfHz, monoFold);
  }

  public async setVintageSamplerMode(
    mode: 0 | 1 | 2,
    rateHz: number = 22050,
    cutoffHz: number = 9800,
    resonance: number = 0.35
  ): Promise<boolean> {
    return this.invoke<boolean>('setVintageSamplerMode', mode, rateHz, cutoffHz, resonance);
  }

  // --- ARCH-P12-001/003: Layer 1 ProjectDocument Unidirectional Command Bridge ---
  public async dispatchDocumentCommand(
    type: string,
    payload: Record<string, unknown> = {}
  ): Promise<{ ok: boolean; snapshot?: any }> {
    return this.invoke('dispatchDocumentCommand', type, payload);
  }

  public async getDocumentSnapshot(): Promise<any> {
    return this.invoke('getDocumentSnapshot');
  }

  public async documentUndo(): Promise<any> {
    return this.invoke('documentUndo');
  }

  public async documentRedo(): Promise<any> {
    return this.invoke('documentRedo');
  }

  // --- Phase 4.7: Offline Stem & Master WAV Rendering ---

  public async renderStems(options: RenderStemOptions = {}): Promise<RenderStemResult> {
    if (!this.isNative()) {
      // Standalone browser simulation fallback
      return new Promise(resolve => {
        setTimeout(() => {
          resolve({
            success: true,
            errorMessage: '',
            renderDurationSeconds: 1.25,
            audioDurationSeconds: 44.1,
            realTimeSpeedRatio: 35.2,
            totalSamplesRendered: 1944810,
            generatedFiles: [
              'session_Master.wav',
              'session_Kick.wav',
              'session_Snare.wav',
              'session_Breaks.wav',
              'session_Sub_Bass.wav',
              'session_Reese.wav',
              'session_Pads.wav',
              'session_Leads_FX.wav'
            ]
          });
        }, 1200);
      });
    }
    return this.invoke<RenderStemResult>('renderStems', options);
  }

  public async cancelRender(): Promise<boolean> {
    return this.invoke<boolean>('cancelRender');
  }

  public async openExportsFolder(path?: string): Promise<boolean> {
    return this.invoke<boolean>('openExportsFolder', path || '');
  }

  // --- Phase 6: NeuroMod Real-Time Automation & Hosted VST3 Parameter IPC ---

  public async syncAutomationToNative(payload: NativeAutomationSyncPayload): Promise<boolean> {
    return this.invoke<boolean>('syncAutomationToNative', payload);
  }

  public async getHostedPluginParameters(trackIndex = -1): Promise<HostedPluginParameterDescriptor[]> {
    return this.invoke<HostedPluginParameterDescriptor[]>('getHostedPluginParameters', trackIndex);
  }

  public async setHostedPluginParameter(
    trackIndex: number,
    slotIndex: number,
    paramIndex: number,
    normalizedValue: number
  ): Promise<boolean> {
    return this.invoke<boolean>(
      'setHostedPluginParameter',
      trackIndex,
      slotIndex,
      paramIndex,
      normalizedValue
    );
  }

  public async getBreakSlicerInfo(): Promise<BreakSampleInfoDto> {
    return this.invoke<BreakSampleInfoDto>('getBreakSlicerInfo');
  }

  public async loadBreakSampleFile(filepath: string): Promise<LoadBreakResult> {
    return this.invoke<LoadBreakResult>('loadBreakSampleFile', filepath);
  }

  public async browseAndLoadBreakSample(): Promise<LoadBreakResult> {
    return this.invoke<LoadBreakResult>('browseAndLoadBreakSample');
  }

  public logToNative(message: string): void {
    if (this.isNativeAvailable) {
      (window as any).__JUCE__.backend.emitEvent('jsLog', message);
    } else {
      // In browser, already logged to standard console
    }
  }

  // --- Browser Simulation Fallbacks ---

  private simulateNativeCall<T>(functionName: string, args: any[]): Promise<T> {
    switch (functionName) {
      case 'getPluginParameters':
        return Promise.resolve({ ...this.mockState.parameters } as unknown as T);
      case 'setPluginParameter':
        if (args.length >= 2) this.mockState.parameters[args[0]] = args[1];
        return Promise.resolve(true as unknown as T);
      case 'setPluginParametersBatch':
        if (Array.isArray(args[0])) {
          for (const item of args[0]) {
            if (item && typeof item.paramId === 'string') {
              this.mockState.parameters[item.paramId] = item.value;
            }
          }
        }
        return Promise.resolve(true as unknown as T);
      case 'beginParameterGesture':
      case 'endParameterGesture':
      case 'setTrackVolume':
      case 'setTrackPan':
      case 'setTrackChannelEq':
      case 'setTrackAuxSend':
      case 'setTrackPreFader':
      case 'setAuxReturnState':
      case 'setMasterVolume':
      case 'setMasterMonitorMono':
      case 'setAiModuleConfig':
        return Promise.resolve(true as unknown as T);
      case 'getAiModuleState':
        return Promise.resolve({
          enabled: false,
          humanizeAmount: 0.35,
          harmonizeCh3: true,
          transformedNotesCount: 0,
        } as unknown as T);
      case 'getDawTransportState':
        return Promise.resolve({ ...this.mockState.transport } as unknown as T);
      case 'triggerNativeNote':
        DebugLogger.debug('JuceBridge Sim', `NoteOn ch=${args[0]} note=${args[1]} vel=${args[2]}`);
        return Promise.resolve(true as unknown as T);
      case 'triggerNativeNoteOff':
        DebugLogger.debug('JuceBridge Sim', `NoteOff ch=${args[0]} note=${args[1]}`);
        return Promise.resolve(true as unknown as T);
      case 'syncArrangeGridToNative':
        DebugLogger.debug('JuceBridge Sim', `Sync timeline (${args[0]?.length || 0} tracks)`);
        return Promise.resolve(true as unknown as T);
      case 'toggleMaximizeWindow':
        this.mockState.maximized = !this.mockState.maximized;
        return Promise.resolve(true as unknown as T);
      case 'isWindowMaximized':
        return Promise.resolve(this.mockState.maximized as unknown as T);
      case 'connectReaper':
        DebugLogger.debug('JuceBridge Sim', 'connectReaper simulated');
        return Promise.resolve(true as unknown as T);
      case 'triggerComposition':
        DebugLogger.debug('JuceBridge Sim', 'triggerComposition simulated');
        return Promise.resolve(true as unknown as T);
      case 'requestTelemetry':
        return Promise.resolve({
          peakMasterL: 0.1,
          peakMasterR: 0.1,
          rmsMasterL: 0.05,
          rmsMasterR: 0.05,
          peakBuses: [0, 0, 0, 0, 0, 0, 0, 0],
          fftBins: new Array(512).fill(0),
          playheadPos: 0
        } as unknown as T);
      case 'setModSlot':
        if (args.length >= 5) {
          const idx = args[0];
          if (idx >= 0 && idx < 64) {
            this.mockState.modSlots[idx] = {
              index: idx,
              source: args[1],
              destination: args[2],
              amount: args[3],
              enabled: args[4]
            };
          }
        }
        return Promise.resolve(true as unknown as T);
      case 'getModMatrixState':
        return Promise.resolve([...this.mockState.modSlots] as unknown as T);
      case 'clearModSlot':
        if (args.length >= 1) {
          const idx = args[0];
          if (idx >= 0 && idx < 64) {
            this.mockState.modSlots[idx] = {
              index: idx,
              source: ModSource.None,
              destination: ModDestination.None,
              amount: 0.0,
              enabled: true
            };
          }
        }
        return Promise.resolve(true as unknown as T);
      case 'resetModMatrix':
        this.mockState.modSlots = Array.from({ length: 64 }, (_, i) => ({
          index: i,
          source: ModSource.None,
          destination: ModDestination.None,
          amount: 0.0,
          enabled: true
        }));
        return Promise.resolve(true as unknown as T);
      case 'setChaosParams': {
        const [rateHz, chaosAmount, frozen, reseed, seed] = args as [number, number, boolean, boolean?, number?];
        const st = (this.mockState as Record<string, unknown>).chaosState as
          | { rateHz: number; chaosAmount: number; frozen: boolean; seed: number }
          | undefined;
        const nextSeed = reseed ? (seed ?? Math.floor(Date.now() % 1_000_000)) : (st?.seed ?? 1740174);
        (this.mockState as Record<string, unknown>).chaosState = {
          rateHz: Math.max(0.05, Math.min(25, rateHz ?? 1.8)),
          chaosAmount: Math.max(0, Math.min(1, chaosAmount ?? 0.75)),
          frozen: Boolean(frozen),
          seed: nextSeed
        };
        return Promise.resolve(true as unknown as T);
      }
      case 'getChaosState': {
        const st = ((this.mockState as Record<string, unknown>).chaosState as
          | { rateHz: number; chaosAmount: number; frozen: boolean; seed: number }
          | undefined) ?? { rateHz: 1.8, chaosAmount: 0.75, frozen: false, seed: 1740174 };
        const t = st.frozen ? 0 : (Date.now() * 0.001 * st.rateHz);
        return Promise.resolve({
          ...st,
          lorenz: Math.sin(t * 1.13) * Math.cos(t * 0.47 * (0.5 + st.chaosAmount)),
          lorenzY: Math.cos(t * 0.89) * Math.sin(t * 0.61),
          rossler: Math.sin(t * 1.7 + 0.4 * Math.sin(t * 0.5)),
          henon: Math.max(-1, Math.min(1, Math.sin(Math.floor(t * 4) * 12.9898) * st.chaosAmount)),
          audioSub: 0,
          audioReese: 0
        } as unknown as T);
      }
      case 'setBreakSliceParams':
      case 'setBreakSliceMicroEdit':
      case 'setBreakCamouflageParams':
      case 'setVintageSamplerMode':
        return Promise.resolve(true as unknown as T);
      case 'dispatchDocumentCommand':
        return Promise.resolve({ ok: true } as unknown as T);
      case 'getDocumentSnapshot':
      case 'documentUndo':
      case 'documentRedo':
        return Promise.resolve(null as unknown as T);
      case 'scanVstPlugins':
        return Promise.resolve({
          count: 4,
          failedCount: 0,
          blacklistedCount: 0,
          cancelled: false,
          plugins: [
            { name: 'Serum', manufacturer: 'Xfer Records', category: 'Synth', format: 'VST3', isInstrument: true, identifier: 'xfer_serum' },
            { name: 'Vital', manufacturer: 'Matt Tytel', category: 'Synth', format: 'VST3', isInstrument: true, identifier: 'vital_audio' },
            { name: 'FabFilter Saturn 2', manufacturer: 'FabFilter', category: 'Distortion', format: 'VST3', isInstrument: false, identifier: 'ff_saturn2' },
            { name: 'Pro-Q 3', manufacturer: 'FabFilter', category: 'EQ', format: 'VST3', isInstrument: false, identifier: 'ff_proq3' }
          ]
        } as unknown as T);
      case 'cancelVstScan':
        return Promise.resolve(true as unknown as T);
      case 'clearPluginBlacklist':
        return Promise.resolve(true as unknown as T);
      case 'getBlacklistedPlugins':
        return Promise.resolve([] as unknown as T);
      case 'browseAndLoadPlugin': {
        const [trackIndex, slotIndex, midiChannel] = args;
        const slot: LoadedVstSlot = {
          trackIndex: Number(trackIndex) || 0,
          slotIndex: Number(slotIndex) || 0,
          midiChannel: Number(midiChannel) || 0,
          identifier: 'browsed_vst3_plugin',
          name: 'Custom Browsed VST3',
          manufacturer: '3rd Party',
          format: 'VST3',
          isInstrument: slotIndex === 0,
          bypassed: false
        };
        this.mockState.loadedPlugins = [
          ...this.mockState.loadedPlugins.filter(s => !(s.trackIndex === slot.trackIndex && s.slotIndex === slot.slotIndex)),
          slot
        ];
        return Promise.resolve({
          success: true,
          cancelled: false,
          error: '',
          trackIndex: slot.trackIndex,
          slotIndex: slot.slotIndex,
          plugin: slot
        } as unknown as T);
      }
      case 'browseScanFolder': {
        const chosen = 'C:/Program Files/Common Files/VST3';
        if (!this.mockState.customScanPaths.includes(chosen)) {
          this.mockState.customScanPaths.push(chosen);
        }
        return Promise.resolve({
          success: true,
          cancelled: false,
          path: chosen,
          scanPaths: [chosen, ...this.mockState.customScanPaths]
        } as unknown as T);
      }
      case 'getAvailablePlugins':
        return Promise.resolve([
          { name: 'Serum', manufacturer: 'Xfer Records', category: 'Synth', format: 'VST3', isInstrument: true, identifier: 'xfer_serum' },
          { name: 'Vital', manufacturer: 'Matt Tytel', category: 'Synth', format: 'VST3', isInstrument: true, identifier: 'vital_audio' },
          { name: 'FabFilter Saturn 2', manufacturer: 'FabFilter', format: 'VST3', category: 'Distortion', isInstrument: false, identifier: 'ff_saturn2' },
          { name: 'Pro-Q 3', manufacturer: 'FabFilter', category: 'EQ', format: 'VST3', isInstrument: false, identifier: 'ff_proq3' }
        ] as unknown as T);
      case 'loadPlugin': {
        const [trackIndex, slotIndex, identifier, midiChannel] = args;
        const catalog: VstPluginInfo[] = [
          { name: 'Serum', manufacturer: 'Xfer Records', category: 'Synth', format: 'VST3', isInstrument: true, identifier: 'xfer_serum' },
          { name: 'Vital', manufacturer: 'Matt Tytel', category: 'Synth', format: 'VST3', isInstrument: true, identifier: 'vital_audio' },
          { name: 'FabFilter Saturn 2', manufacturer: 'FabFilter', category: 'Distortion', format: 'VST3', isInstrument: false, identifier: 'ff_saturn2' },
          { name: 'Pro-Q 3', manufacturer: 'FabFilter', category: 'EQ', format: 'VST3', isInstrument: false, identifier: 'ff_proq3' }
        ];
        const found = catalog.find(p => p.identifier === identifier) || {
          name: String(identifier || 'VST3 Plugin'),
          manufacturer: '3rd Party',
          category: 'Plugin',
          format: 'VST3',
          isInstrument: slotIndex === 0,
          identifier: String(identifier || 'vst_custom')
        };
        const slot: LoadedVstSlot = {
          trackIndex: Number(trackIndex) || 0,
          slotIndex: Number(slotIndex) || 0,
          midiChannel: Number(midiChannel) || 0,
          identifier: found.identifier,
          name: found.name,
          manufacturer: found.manufacturer,
          format: found.format || 'VST3',
          isInstrument: found.isInstrument,
          bypassed: false
        };
        this.mockState.loadedPlugins = [
          ...this.mockState.loadedPlugins.filter(s => !(s.trackIndex === slot.trackIndex && s.slotIndex === slot.slotIndex)),
          slot
        ];
        DebugLogger.debug('JuceBridge Sim', `Loaded plugin ${slot.name} onto Track ${slot.trackIndex} Slot ${slot.slotIndex}`);
        return Promise.resolve({ success: true, plugin: slot, ...slot } as unknown as T);
      }
      case 'unloadPlugin': {
        const [trackIndex, slotIndex] = args;
        this.mockState.loadedPlugins = this.mockState.loadedPlugins.filter(
          s => !(s.trackIndex === Number(trackIndex) && s.slotIndex === Number(slotIndex))
        );
        return Promise.resolve(true as unknown as T);
      }
      case 'setPluginBypass': {
        const [trackIndex, slotIndex, bypassed] = args;
        this.mockState.loadedPlugins = this.mockState.loadedPlugins.map(s =>
          s.trackIndex === Number(trackIndex) && s.slotIndex === Number(slotIndex)
            ? { ...s, bypassed: Boolean(bypassed) }
            : s
        );
        return Promise.resolve(true as unknown as T);
      }
      case 'getLoadedPlugins':
        return Promise.resolve([...this.mockState.loadedPlugins] as unknown as T);
      case 'getSupportedFormats':
        return Promise.resolve(['VST3', 'LV2'] as unknown as T);
      case 'getScanPaths':
        return Promise.resolve([
          'C:/Program Files/Common Files/VST3',
          'C:/Program Files/Common Files/LV2',
          ...this.mockState.customScanPaths
        ] as unknown as T);
      case 'addCustomScanPath': {
        const p = String(args[0] || '').trim();
        if (p && !this.mockState.customScanPaths.includes(p)) {
          this.mockState.customScanPaths.push(p);
        }
        return Promise.resolve(Boolean(p) as unknown as T);
      }
      case 'removeCustomScanPath': {
        const p = String(args[0] || '').trim();
        this.mockState.customScanPaths = this.mockState.customScanPaths.filter(x => x !== p);
        return Promise.resolve(true as unknown as T);
      }
      case 'openPluginWindow':
        DebugLogger.debug('JuceBridge Sim', `Opened Plugin GUI Track ${args[0]} Slot ${args[1]}`);
        return Promise.resolve(true as unknown as T);
      case 'closePluginWindow':
        DebugLogger.debug('JuceBridge Sim', `Closed Plugin GUI Track ${args[0]} Slot ${args[1]}`);
        return Promise.resolve(true as unknown as T);
      case 'getBreakSlicerInfo':
        return Promise.resolve({
          filePath: '<builtin:amen-synth>',
          formatName: 'Internal Procedural PCM',
          sourceSampleRate: 44100,
          numChannels: 2,
          numSamples: 121655,
          durationSeconds: 2.7586,
          estimatedBpm: 174,
          loadedFromFile: false,
          supportedWildcard: '*.wav;*.aiff;*.flac;*.ogg;*.mp3',
        } as unknown as T);
      case 'loadBreakSampleFile':
      case 'browseAndLoadBreakSample':
        return Promise.resolve({
          success: true,
          cancelled: false,
          info: {
            filePath: String(args[0] || '<sim:amen.wav>'),
            formatName: 'WAV file',
            sourceSampleRate: 44100,
            numChannels: 2,
            numSamples: 121655,
            durationSeconds: 2.7586,
            estimatedBpm: 174,
            loadedFromFile: true,
          },
        } as unknown as T);
      case 'syncAutomationToNative':
        return Promise.resolve(true as unknown as T);
      case 'getHostedPluginParameters': {
        const trackIndex = Number(args[0] ?? -1);
        const matchingSlots = this.mockState.loadedPlugins.filter(
          s => trackIndex < 0 || s.trackIndex === trackIndex
        );
        const simParams: HostedPluginParameterDescriptor[] = matchingSlots.flatMap((slot) => [
          {
            trackIndex: slot.trackIndex,
            slotIndex: slot.slotIndex,
            pluginName: slot.name,
            paramIndex: 0,
            paramId: `vst:${slot.slotIndex}:0`,
            name: 'Cutoff',
            label: 'Hz',
            defaultValue: 0.65,
            currentValue: 0.65,
            isAutomatable: true,
          },
          {
            trackIndex: slot.trackIndex,
            slotIndex: slot.slotIndex,
            pluginName: slot.name,
            paramIndex: 1,
            paramId: `vst:${slot.slotIndex}:1`,
            name: 'Resonance',
            label: '%',
            defaultValue: 0.25,
            currentValue: 0.25,
            isAutomatable: true,
          },
          {
            trackIndex: slot.trackIndex,
            slotIndex: slot.slotIndex,
            pluginName: slot.name,
            paramIndex: 2,
            paramId: `vst:${slot.slotIndex}:2`,
            name: 'Mix / Drive',
            label: '%',
            defaultValue: 0.5,
            currentValue: 0.5,
            isAutomatable: true,
          },
        ]);
        return Promise.resolve(simParams as unknown as T);
      }
      case 'setHostedPluginParameter':
        return Promise.resolve(true as unknown as T);
      default:
        return Promise.resolve(true as unknown as T);
    }
  }
}
