import * as Tone from 'tone';
import { LibraryItemMetadata } from '../core/LibraryVault';
import { JuceBridge } from '../services/JuceBridge';
import { dnbSampler } from './DnbSamplerEngine';
import { soundSynthesizer } from './DnbSoundSynthesizer';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function midiToNoteName(midi: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  return `${NOTE_NAMES[clamped % 12]}${Math.floor(clamped / 12) - 1}`;
}

function inferSynthChannel(item: LibraryItemMetadata): number {
  const text = `${item.name} ${item.tags.join(' ')} ${item.description}`.toLowerCase();
  if (text.includes('sub') || text.includes('808')) return 1;
  if (text.includes('pad') || text.includes('liquid') || text.includes('atmos') || text.includes('chord')) return 3;
  if (text.includes('lead') || text.includes('arp') || text.includes('pluck')) return 4;
  if (text.includes('break') || text.includes('amen') || text.includes('chop')) return 12;
  if (text.includes('snare')) return 11;
  if (text.includes('kick') || text.includes('drum') || text.includes('kit')) return 10;
  return 2; // Default: NeuroReese Bass
}

class PreviewAuditionService {
  private activeTimers: ReturnType<typeof setTimeout>[] = [];
  private activeNativeNotes: Array<{ channel: number; note: number }> = [];

  public stop(): void {
    this.activeTimers.forEach((t) => clearTimeout(t));
    this.activeTimers = [];

    const bridge = JuceBridge.getInstance();
    if (bridge.isNative() && this.activeNativeNotes.length > 0) {
      this.activeNativeNotes.forEach(({ channel, note }) => {
        void bridge.triggerNativeNoteOff(channel, note, 0);
      });
    }
    this.activeNativeNotes = [];
  }

  private schedule(fn: () => void, delayMs: number): void {
    const id = setTimeout(fn, Math.max(0, delayMs));
    this.activeTimers.push(id);
  }

  private playNativeNote(channel: number, note: number, velocity: number, delayMs: number, durationMs: number): void {
    const bridge = JuceBridge.getInstance();
    const clampedNote = Math.max(0, Math.min(127, Math.round(note)));
    const velNorm = velocity > 1 ? Math.max(0.05, Math.min(1, velocity / 127)) : Math.max(0.05, Math.min(1, velocity));

    this.schedule(() => {
      void bridge.triggerNativeNote(channel, clampedNote, velNorm);
      this.activeNativeNotes.push({ channel, note: clampedNote });
    }, delayMs);

    this.schedule(() => {
      void bridge.triggerNativeNoteOff(channel, clampedNote, 0);
      this.activeNativeNotes = this.activeNativeNotes.filter(
        (n) => !(n.channel === channel && n.note === clampedNote)
      );
    }, delayMs + Math.max(60, durationMs));
  }

  public audition(item: LibraryItemMetadata, onComplete?: () => void): void {
    this.stop();

    const bridge = JuceBridge.getInstance();
    const isNative = bridge.isNative();

    if (!isNative) {
      void Tone.start().catch(() => {});
    }

    let totalDurationMs = 900;

    if (item.type === 'sample-kit') {
      if (item.kitPayload) {
        dnbSampler.loadKit(item.kitPayload.kitId);
      }
      // Classic 4-hit DNB kit preview: Kick -> Hat -> Snare -> Kick
      const hits = [
        { ch: 10, note: 36, vel: 118, delay: 0, dur: 180 },
        { ch: 10, note: 42, vel: 95, delay: 170, dur: 110 },
        { ch: 11, note: 38, vel: 120, delay: 340, dur: 200 },
        { ch: 10, note: 36, vel: 112, delay: 520, dur: 200 },
      ];
      hits.forEach((h) => {
        if (isNative) {
          this.playNativeNote(h.ch, h.note, h.vel, h.delay, h.dur);
        } else {
          this.schedule(() => dnbSampler.triggerNote(h.ch, h.note, h.vel, h.dur / 1000), h.delay);
        }
      });
      totalDurationMs = 820;
    } else if (item.type === 'synth-preset') {
      if (item.synthPayload) {
        soundSynthesizer.setParameters(item.synthPayload);
      }
      const ch = inferSynthChannel(item);
      const notes = ch === 3
        ? [50, 53, 57, 60] // Dm7 chord for pads
        : ch === 1
        ? [38, 38, 41]     // Deep D1 -> F1 sub hits
        : [38, 41, 45];    // D2 -> F2 -> A2 reese/lead phrase

      notes.forEach((midi, idx) => {
        const delay = ch === 3 ? idx * 35 : idx * 210;
        const dur = ch === 3 ? 750 : 185;
        if (isNative) {
          this.playNativeNote(ch, midi, 0.9, delay, dur);
        } else {
          this.schedule(() => {
            soundSynthesizer.triggerPreviewNote(midiToNoteName(midi), ch === 3 ? '2n' : '8n', 0.9);
          }, delay);
        }
      });
      totalDurationMs = ch === 3 ? 900 : 750;
    } else if ((item.type === 'midi-pattern' || item.type === 'midi-groove') && item.midiPayload && item.midiPayload.notes.length > 0) {
      const ch = item.midiPayload.channel || inferSynthChannel(item);
      const msPerBeat = 60000 / 172; // Crisp 172 BPM DNB preview tempo
      const previewNotes = [...item.midiPayload.notes]
        .sort((a, b) => (a.start ?? 0) - (b.start ?? 0))
        .slice(0, 16);
      const minStart = previewNotes[0]?.start ?? 0;
      let maxEndMs = 600;

      previewNotes.forEach((n, idx) => {
        const startMs = typeof n.start === 'number'
          ? Math.min(2200, (n.start - minStart) * msPerBeat)
          : idx * 140;
        const durMs = Math.max(80, Math.min(600, (n.duration || 0.25) * msPerBeat));
        const velNorm = n.velocity > 1 ? n.velocity / 127 : (n.velocity || 0.85);
        const vel127 = n.velocity > 1 ? n.velocity : Math.round((n.velocity || 0.85) * 127);

        if (isNative) {
          this.playNativeNote(ch, n.note, velNorm, startMs, durMs);
        } else {
          this.schedule(() => {
            if (ch === 10 || ch === 11 || ch === 12) {
              dnbSampler.triggerNote(ch, n.note, vel127, durMs / 1000);
            } else {
              soundSynthesizer.triggerPreviewNote(midiToNoteName(n.note), '16n', velNorm);
            }
          }, startMs);
        }
        maxEndMs = Math.max(maxEndMs, startMs + durMs + 100);
      });
      totalDurationMs = Math.min(2600, maxEndMs);
    } else {
      // Fallback for any other library asset
      const ch = inferSynthChannel(item);
      if (isNative) {
        this.playNativeNote(ch, 50, 0.85, 0, 320);
      } else {
        soundSynthesizer.triggerPreviewNote('D3', '8n', 0.85);
      }
      totalDurationMs = 500;
    }

    if (onComplete) {
      this.schedule(onComplete, totalDurationMs);
    }
  }
}

export const previewAuditionService = new PreviewAuditionService();
