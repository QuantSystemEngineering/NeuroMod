/**
 * Focused Transport Service extracted from MidiEngine (WEB-ARCH-001).
 * Owns pure musical timing conversions, BPM/loop clamping, and typed state snapshots.
 */

export interface TransportSnapshot {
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

export class TransportService {
  private state: TransportSnapshot;

  constructor(initial?: Partial<TransportSnapshot>) {
    this.state = {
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
      punchOutEnabled: false,
      ...initial,
    };
  }

  public getState(): TransportSnapshot {
    return { ...this.state, timeSignature: [...this.state.timeSignature] as [number, number] };
  }

  public setBpm(bpm: number): number {
    const clamped = Number.isFinite(bpm) ? Math.max(20, Math.min(999, bpm)) : this.state.bpm;
    this.state.bpm = clamped;
    return clamped;
  }

  public setPositionBeats(beats: number): number {
    const safe = Number.isFinite(beats) ? Math.max(0, beats) : 0;
    this.state.currentTime = safe;
    this.state.position = safe;
    return safe;
  }

  public setPlaying(playing: boolean): void {
    this.state.isPlaying = playing;
  }

  public setRecording(recording: boolean): void {
    this.state.isRecording = recording;
  }

  public setLoop(startBeats: number, endBeats: number, enabled?: boolean): void {
    const s = Math.max(0, Number.isFinite(startBeats) ? startBeats : 0);
    const e = Math.max(s + 0.25, Number.isFinite(endBeats) ? endBeats : s + 16);
    this.state.loopStart = s;
    this.state.loopEnd = e;
    if (typeof enabled === 'boolean') {
      this.state.loopEnabled = enabled;
    }
  }

  public beatsToSeconds(beats: number, bpm = this.state.bpm): number {
    const safeBpm = Math.max(20, bpm);
    return (beats / safeBpm) * 60;
  }

  public secondsToBeats(seconds: number, bpm = this.state.bpm): number {
    const safeBpm = Math.max(20, bpm);
    return (seconds * safeBpm) / 60;
  }

  public beatsToBarBeat(beats: number): { bar: number; beat: number; sixteenth: number } {
    const safe = Math.max(0, Number.isFinite(beats) ? beats : 0);
    const beatsPerBar = Math.max(1, this.state.timeSignature[0]);
    const bar = Math.floor(safe / beatsPerBar) + 1;
    const rem = safe % beatsPerBar;
    const beat = Math.floor(rem) + 1;
    const sixteenth = Math.floor((rem - Math.floor(rem)) * 4) + 1;
    return { bar, beat, sixteenth };
  }
}
