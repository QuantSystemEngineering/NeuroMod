import { midiEngine, type MidiTrack } from './MidiEngine';
import { ArrangerClip } from '../types/ArrangerClipTypes';
import { ClipAutomationLayer } from '../types/AutomationTypes';
import { automationFocusBus, evaluateCompositeAutomationAtBeat } from './AutomationEngine';
import { JuceBridge } from '../services/JuceBridge';
import { playheadStore } from '../services/PlayheadStore';

interface RuntimeSnapshot {
  tracks: MidiTrack[];
  clips: ArrangerClip[];
  activeTrackIndex: number;
}

/**
 * Standalone, non-React real-time automation evaluator driven by playheadStore updates.
 * Prevents 30-60Hz transport ticks from re-rendering the root App component tree.
 */
class AutomationRuntime {
  private snapshot: RuntimeSnapshot = { tracks: [], clips: [], activeTrackIndex: 0 };
  private unsubPlayhead: (() => void) | null = null;
  private isStarted = false;
  private lastEvaluatedBeat = -1;
  private hasActiveAutomation = false;

  public start(): void {
    if (this.isStarted) return;
    this.isStarted = true;
    this.unsubPlayhead = playheadStore.subscribe(() => {
      this.onPlayheadTick();
    });
  }

  public stop(): void {
    if (this.unsubPlayhead) {
      this.unsubPlayhead();
      this.unsubPlayhead = null;
    }
    this.isStarted = false;
  }

  public setSnapshot(next: Partial<RuntimeSnapshot>): void {
    if (next.tracks !== undefined) this.snapshot.tracks = next.tracks;
    if (next.clips !== undefined) this.snapshot.clips = next.clips;
    if (next.activeTrackIndex !== undefined) this.snapshot.activeTrackIndex = next.activeTrackIndex;
    this.hasActiveAutomation =
      this.snapshot.tracks.some((t) =>
        (t.automation || []).some((l) => l.enabled !== false && l.points.length > 0)
      ) ||
      this.snapshot.clips.some((c) =>
        (c.automationLayers || []).some((cl) => cl.enabled !== false && cl.points.length > 0)
      );
  }

  public evaluateAtBeat(beat: number): void {
    const currentTracks = this.snapshot.tracks.length > 0 ? this.snapshot.tracks : midiEngine.getTracks();
    const activeTrk = currentTracks[this.snapshot.activeTrackIndex] || currentTracks[0];

    if (automationFocusBus.isRecordingArmed()) {
      automationFocusBus.tickRecording(activeTrk?.id, (tId, param) => {
        const t = currentTracks.find((tr) => tr.id === tId);
        if (!t) return undefined;
        if (param === 'volume') return t.volume;
        if (param === 'pan') return (t.pan + 1) * 0.5;
        if (param === 'mute') return t.muted ? 1 : 0;
        return undefined;
      });
    }

    const clips = this.snapshot.clips;
    const bridge = JuceBridge.getInstance();

    for (let ti = 0; ti < currentTracks.length; ti++) {
      const track = currentTracks[ti];
      const adaptedClips = clips
        .filter((c) => c.trackId === track.id || c.channel === track.channel)
        .map((c) => ({
          id: c.id,
          trackId: c.trackId,
          startBeat: c.start,
          endBeat: c.start + c.duration,
          contentOffset: c.contentOffset ?? 0,
          automationLayers: c.automationLayers as ClipAutomationLayer[] | undefined,
        }));

      const laneParams = new Set<string>([
        ...(track.automation || []).filter((l) => l.enabled !== false && l.points.length > 0).map((l) => l.parameter),
        ...adaptedClips.flatMap((c) =>
          (c.automationLayers || []).filter((cl) => cl.enabled !== false && cl.points.length > 0).map((cl) => cl.parameter)
        ),
      ]);

      laneParams.forEach((param) => {
        const lane = track.automation?.find((l) => l.parameter === param);
        const manualBase =
          param === 'volume' ? track.volume :
          param === 'pan' ? (track.pan + 1) * 0.5 :
          param === 'mute' ? (track.muted ? 1 : 0) :
          (lane?.defaultValue ?? 0.5);

        const res = evaluateCompositeAutomationAtBeat({
          trackLane: lane,
          activeClips: adaptedClips,
          parameter: param,
          beat,
          manualBaseValue: manualBase,
          isOverridden: automationFocusBus.isOverridden(track.id, param),
        });

        if (res.isAutomated && !res.isOverridden) {
          midiEngine.applyLiveAutomationValue(track.id, param, res.effective);
          if (
            param.startsWith('reese_') ||
            param.startsWith('sub808_') ||
            param.startsWith('verve_') ||
            param.startsWith('master_') ||
            param.startsWith('macro_')
          ) {
            bridge.queueParameter(param, res.effective, true);
          }
        }
      });
    }
  }

  private onPlayheadTick(): void {
    if (!playheadStore.getIsPlaying()) return;
    if (!this.hasActiveAutomation && !automationFocusBus.isRecordingArmed()) return;
    const beat = playheadStore.getBeats();
    if (Math.abs(beat - this.lastEvaluatedBeat) < 1e-5) return;
    this.lastEvaluatedBeat = beat;
    this.evaluateAtBeat(beat);
  }
}

export const automationRuntime = new AutomationRuntime();
