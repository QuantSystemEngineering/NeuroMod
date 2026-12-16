import * as Tone from 'tone';

/**
 * Global output gate. Every Tone.js source in the app (MidiEngine, DnbSampler, DnbSoundSynthesizer,
 * MidiPlayer, previews) ends in Tone.getDestination(), so ramping it down over 10ms on stop/pause
 * and ramping back up over 8ms on start cuts ADSR release tails & delay/reverb recirculation cleanly
 * without any 0-sample step-discontinuity clicks.
 */
let installed = false;
let pendingMuteTimer: ReturnType<typeof setTimeout> | null = null;
let targetVolumeDb = 0;

function clearPendingMuteTimer(): void {
  if (pendingMuteTimer !== null) {
    clearTimeout(pendingMuteTimer);
    pendingMuteTimer = null;
  }
}

export function muteAllOutput(fadeSeconds = 0.010, destOverride?: any): void {
  clearPendingMuteTimer();
  try {
    const dest = destOverride ?? (Tone.getDestination() as any);
    if (!dest) return;

    if (dest.volume && typeof dest.volume.rampTo === 'function') {
      if (!dest.mute && Number.isFinite(dest.volume.value) && dest.volume.value > -50) {
        targetVolumeDb = dest.volume.value;
      }
      dest.volume.rampTo(-60, fadeSeconds);
      pendingMuteTimer = setTimeout(() => {
        pendingMuteTimer = null;
        try {
          dest.mute = true;
        } catch (_) {}
      }, Math.ceil(fadeSeconds * 1000) + 4);
    } else {
      dest.mute = true;
    }
  } catch (_) {}
}

export function unmuteAllOutput(fadeSeconds = 0.008, destOverride?: any): void {
  clearPendingMuteTimer();
  try {
    const dest = destOverride ?? (Tone.getDestination() as any);
    if (!dest) return;

    if (dest.volume && typeof dest.volume.rampTo === 'function') {
      if (dest.mute) {
        dest.volume.value = -60;
        dest.mute = false;
      }
      dest.volume.rampTo(targetVolumeDb, fadeSeconds);
    } else {
      dest.mute = false;
    }
  } catch (_) {}
}

/** Smoothly gates on Transport stop/pause and fades back in on start, for every component using the Transport. */
export function installAudioKillSwitch(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  try {
    const transport = Tone.getTransport();
    transport.on('stop', () => muteAllOutput(0.010));
    transport.on('pause', () => muteAllOutput(0.010));
    transport.on('start', () => unmuteAllOutput(0.008));
  } catch (_) {
    installed = false;
  }
}
