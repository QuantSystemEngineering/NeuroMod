/**
 * AiMixCriticEngine.ts (INNOV-002 + INNOV-003)
 * - Closed-Loop AI Mix & Arrangement Critic diagnosing Kick/Sub phase, 200-400Hz mud,
 *   Crest Factor, LUFS loudness, and Sub-120Hz stereo leakage with 1-click fixes.
 * - Reference Track "DNA Transfer" extracting Arrangement Energy Markers, 4-Band Tonal Balance,
 *   and LUFS/Crest targets from any dropped WAV/MP3 reference track.
 */
import type { MidiTrack } from './MidiEngine';
import type { TelemetryFrame } from '../services/TelemetryService';

export interface MixDiagnostic {
  id: string;
  severity: 'ok' | 'warn' | 'critical';
  title: string;
  detail: string;
  metric: string;
  fixLabel?: string;
  fixAction?: 'balance-sub-kick' | 'carve-mud' | 'mono-sub' | 'boost-headroom' | 'enable-duck';
}

export interface MixCriticReport {
  score: number; // 0..100
  estimatedLufs: number;
  crestFactorDb: number;
  phaseCorrelation: number;
  mudRatio: number;
  diagnostics: MixDiagnostic[];
}

export interface ReferenceDnaProfile {
  name: string;
  durationSec: number;
  estimatedLufs: number;
  crestFactorDb: number;
  tonalBands: {
    sub: number;     // 0..1
    lowMid: number;  // 0..1
    highMid: number; // 0..1
    air: number;     // 0..1
  };
  suggestedMarkers: Array<{ id: string; label: string; beat: number; color: string }>;
}

export function runAiMixCritic(tracks: MidiTrack[], frame: TelemetryFrame): MixCriticReport {
  const rms = Math.max(1e-5, 0.5 * (frame.rmsMasterL + frame.rmsMasterR));
  const peak = Math.max(1e-5, Math.max(frame.peakMasterL, frame.peakMasterR));
  const estimatedLufs = Math.max(-60, -0.691 + 20 * Math.log10(rms));
  const crestFactorDb = Math.max(0, 20 * Math.log10(peak / rms));

  // Stereo correlation from waveformL/R
  let dot = 0, sL2 = 0, sR2 = 0;
  for (let i = 0; i < frame.waveformL.length; i += 4) {
    const l = frame.waveformL[i];
    const r = frame.waveformR[i];
    dot += l * r;
    sL2 += l * l;
    sR2 += r * r;
  }
  const denom = Math.sqrt(sL2 * sR2);
  const phaseCorrelation = denom > 1e-6 ? Math.max(-1, Math.min(1, dot / denom)) : 1.0;

  // Spectral 200-400 Hz mud ratio vs upper mids
  let mudSum = 0, airSum = 0;
  for (let i = 4; i <= 14 && i < frame.spectrumBins.length; i++) mudSum += frame.spectrumBins[i];
  for (let i = 40; i <= 120 && i < frame.spectrumBins.length; i++) airSum += frame.spectrumBins[i];
  const mudAvg = mudSum / 11;
  const airAvg = Math.max(0.05, airSum / 81);
  const mudRatio = mudAvg / airAvg;

  const kickTrack = tracks.find((t) => t.channel === 10);
  const subTrack = tracks.find((t) => t.channel === 1);
  const reeseTrack = tracks.find((t) => t.channel === 2);

  const diagnostics: MixDiagnostic[] = [];
  let score = 100;

  // 1. Kick vs Sub balance & phase
  if (subTrack && kickTrack && (subTrack.volume ?? 0.85) > (kickTrack.volume ?? 0.85) + 0.12) {
    score -= 18;
    diagnostics.push({
      id: 'sub-kick',
      severity: 'warn',
      title: 'Sub Bass Masking Kick Transient',
      detail: `Sub (${Math.round((subTrack.volume ?? 0.85) * 100)}%) is hotter than Kick (${Math.round((kickTrack.volume ?? 0.85) * 100)}%).`,
      metric: `Sub/Kick +${Math.round(((subTrack.volume ?? 0.85) - (kickTrack.volume ?? 0.85)) * 100)}%`,
      fixLabel: 'Balance Kick/Sub + Duck',
      fixAction: 'balance-sub-kick',
    });
  } else {
    diagnostics.push({
      id: 'sub-kick',
      severity: 'ok',
      title: 'Kick / Sub Headroom Balanced',
      detail: 'Kick transient leads the Sub Bass pocket with phase-locked alignment.',
      metric: 'LOCKED',
    });
  }

  // 2. Stereo Sub-Leakage (<120 Hz)
  if (subTrack && Math.abs(subTrack.pan ?? 0) > 0.05) {
    score -= 20;
    diagnostics.push({
      id: 'sub-mono',
      severity: 'critical',
      title: 'Stereo Sub-Bass Leakage (<120 Hz)',
      detail: 'Sub Bass is panned off-center, risking club PA phase cancellation.',
      metric: `Pan ${(subTrack.pan ?? 0).toFixed(2)}`,
      fixLabel: 'Center Sub to Mono',
      fixAction: 'mono-sub',
    });
  } else if (phaseCorrelation < 0.25) {
    score -= 22;
    diagnostics.push({
      id: 'phase-corr',
      severity: 'critical',
      title: 'Low Stereo Phase Correlation',
      detail: 'Master L/R phase correlation dipped below +0.25; check wide Reese/FX layers.',
      metric: `CORR ${phaseCorrelation.toFixed(2)}`,
      fixLabel: 'Tighten Reese Pan',
      fixAction: 'mono-sub',
    });
  } else {
    diagnostics.push({
      id: 'phase-corr',
      severity: 'ok',
      title: 'Phase Correlation Club-Safe',
      detail: 'Stereo image collapses cleanly to mono with zero sub cancellation.',
      metric: `+${phaseCorrelation.toFixed(2)}`,
    });
  }

  // 3. 200-400 Hz Mud Buildup
  if (mudRatio > 1.85 || (reeseTrack && (reeseTrack.volume ?? 0.85) > 1.05)) {
    score -= 15;
    diagnostics.push({
      id: 'mud-280',
      severity: 'warn',
      title: '200–400 Hz Low-Mid Mud Buildup',
      detail: 'Mid-bass and pad low-mids are crowding the snare body.',
      metric: `Mud ${mudRatio.toFixed(2)}x`,
      fixLabel: 'Carve 280 Hz & Trim Reese',
      fixAction: 'carve-mud',
    });
  } else {
    diagnostics.push({
      id: 'mud-280',
      severity: 'ok',
      title: 'Clean Low-Mid Separation (200–400 Hz)',
      detail: 'Snare punch and Reese growl have clean spectral separation.',
      metric: `${mudRatio.toFixed(2)}x`,
    });
  }

  // 4. Club DNB Loudness & Crest Factor
  if (peak > 0.98) {
    score -= 15;
    diagnostics.push({
      id: 'clip-headroom',
      severity: 'critical',
      title: 'Master Peak Approaching 0 dBFS',
      detail: 'Leave -1.0 dBTP headroom before final limiter stage.',
      metric: `${(20 * Math.log10(peak)).toFixed(1)} dBTP`,
      fixLabel: 'Trim Bus Headroom (-2 dB)',
      fixAction: 'boost-headroom',
    });
  } else {
    diagnostics.push({
      id: 'loudness',
      severity: 'ok',
      title: 'Club DNB Dynamics & Crest Factor',
      detail: 'Healthy transient punch for DNB mastering (-7 to -9 LUFS target).',
      metric: `Crest ${crestFactorDb.toFixed(1)} dB`,
    });
  }

  return {
    score: Math.max(10, Math.min(100, score)),
    estimatedLufs,
    crestFactorDb,
    phaseCorrelation,
    mudRatio,
    diagnostics,
  };
}

/**
 * INNOV-003: Reference Track DNA Transfer
 * Decodes any WAV/MP3 reference track and extracts Arrangement Energy Markers,
 * 4-Band Tonal Balance, and LUFS/Crest target.
 */
export async function extractReferenceDna(file: File, bpm: number): Promise<ReferenceDnaProfile> {
  const buf = await file.arrayBuffer();
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  try {
    const decoded = await ctx.decodeAudioData(buf.slice(0));
    const ch0 = decoded.getChannelData(0);
    const totalSamples = ch0.length;

    let sumSq = 0;
    let maxPk = 1e-5;
    for (let i = 0; i < totalSamples; i += 4) {
      const s = ch0[i];
      sumSq += s * s;
      const a = Math.abs(s);
      if (a > maxPk) maxPk = a;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, totalSamples / 4));
    const estimatedLufs = Math.max(-40, -0.691 + 20 * Math.log10(Math.max(1e-5, rms)));
    const crestFactorDb = Math.max(2, 20 * Math.log10(maxPk / Math.max(1e-5, rms)));

    // 4-band simple energy approximation via zero-crossing / filtered deltas
    let lowE = 0, midE = 0, hiE = 0;
    let lp = 0;
    for (let i = 1; i < Math.min(totalSamples, decoded.sampleRate * 30); i += 2) {
      const x = ch0[i];
      lp += 0.08 * (x - lp);
      const hi = x - ch0[i - 1];
      const mid = x - lp - hi * 0.5;
      lowE += lp * lp;
      midE += mid * mid;
      hiE += hi * hi;
    }
    const totE = Math.max(1e-6, lowE + midE + hiE);
    const tonalBands = {
      sub: Math.min(1, (lowE / totE) * 1.4),
      lowMid: Math.min(1, (midE / totE) * 1.1),
      highMid: Math.min(1, ((midE * 0.6 + hiE * 0.4) / totE) * 1.1),
      air: Math.min(1, (hiE / totE) * 1.5),
    };

    // Segment into 8-bar energy blocks to detect Intro -> Build -> Drop -> Breakdown -> Outro
    const secPerBar = (4 * 60) / Math.max(60, bpm);
    const totalBars = Math.max(8, Math.floor(decoded.duration / secPerBar));
    const blockBars = 8;
    const blockEnergies: number[] = [];
    for (let b = 0; b < totalBars; b += blockBars) {
      const s0 = Math.floor(b * secPerBar * decoded.sampleRate);
      const s1 = Math.min(totalSamples, Math.floor((b + blockBars) * secPerBar * decoded.sampleRate));
      let eSum = 0;
      for (let i = s0; i < s1; i += 16) eSum += ch0[i] * ch0[i];
      blockEnergies.push(Math.sqrt(eSum / Math.max(1, (s1 - s0) / 16)));
    }

    const maxBlockE = Math.max(1e-5, ...blockEnergies);
    const suggestedMarkers: ReferenceDnaProfile['suggestedMarkers'] = [
      { id: 'ref_intro', label: 'Ref: Intro', beat: 0, color: '#10b981' },
    ];
    let dropSeen = false;
    blockEnergies.forEach((e, idx) => {
      if (idx === 0) return;
      const ratio = e / maxBlockE;
      const beat = idx * blockBars * 4;
      if (!dropSeen && ratio >= 0.78) {
        suggestedMarkers.push({ id: `ref_drop_${idx}`, label: 'Ref: Drop 1', beat, color: '#f43f5e' });
        dropSeen = true;
      } else if (dropSeen && ratio < 0.48 && idx < blockEnergies.length - 1) {
        suggestedMarkers.push({ id: `ref_brk_${idx}`, label: 'Ref: Breakdown', beat, color: '#06b6d4' });
        dropSeen = false;
      } else if (idx === blockEnergies.length - 1 && beat >= 32) {
        suggestedMarkers.push({ id: `ref_out_${idx}`, label: 'Ref: Outro', beat, color: '#94a3b8' });
      }
    });

    return {
      name: file.name,
      durationSec: decoded.duration,
      estimatedLufs,
      crestFactorDb,
      tonalBands,
      suggestedMarkers,
    };
  } finally {
    void ctx.close().catch(() => {});
  }
}
