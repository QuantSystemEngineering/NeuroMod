/**
 * DSGNRG DNB DAW & VST3 - Phase 3 Modulation Matrix Types
 * Matches Source/DSP/ModulationMatrix.h
 */

export enum ModSource {
  None = 0,
  LFO1 = 1,
  LFO2 = 2,
  LFO3 = 3,
  LFO4 = 4,
  MSEG1 = 5,
  MSEG2 = 6,
  EnvFollower1 = 7,
  EnvFollower2 = 8,
  Macro1 = 9,
  Macro2 = 10,
  Macro3 = 11,
  Macro4 = 12,
  Macro5 = 13,
  Macro6 = 14,
  Macro7 = 15,
  Macro8 = 16,
  // INNOV-006: Harmony-Driven & Audio-Reactive Modulation Sources
  HarmonicTension = 17,
  ArrangementEnergy = 18,
  AudioTrackEnv = 19,
  // GDAW-001: Chaotic Attractors & Audio-Rate Modulation Sources
  ChaosLorenz = 20,
  ChaosRossler = 21,
  ChaosHenon = 22,
  AudioRateSub = 23,
  AudioRateReese = 24
}

export interface ChaosStateDto {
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
}

export enum ModDestination {
  None = 0,
  ReeseCutoff = 1,
  ReeseResonance = 2,
  ReeseDetune = 3,
  ReeseDrive = 4,
  ReeseSubLevel = 5,
  Sub808PitchDecay = 6,
  Sub808Drive = 7,
  Sub808Glide = 8,
  VerveWavetablePos = 9,
  VerveFilterCutoff = 10,
  DrumPitch = 11,
  MasterFilterCutoff = 12,
  MasterDistortion = 13
}

export interface ModSlotDto {
  index: number;
  source: ModSource;
  destination: ModDestination;
  amount: number; // -1.0 to +1.0
  enabled: boolean;
}

export interface SourceMeta {
  id: ModSource;
  name: string;
  category: 'None' | 'LFO' | 'MSEG' | 'Envelope' | 'Macro' | 'Harmony' | 'Chaos' | 'AudioRate';
  color: string;
}

export interface DestinationMeta {
  id: ModDestination;
  name: string;
  targetGroup: 'None' | 'Reese' | '808' | 'Verve' | 'Drums' | 'Master';
  unit: string;
}

export const MOD_SOURCES: SourceMeta[] = [
  { id: ModSource.None, name: 'None (Disabled)', category: 'None', color: 'text-gray-500' },
  { id: ModSource.LFO1, name: 'LFO 1 (Wobble)', category: 'LFO', color: 'text-cyan-400' },
  { id: ModSource.LFO2, name: 'LFO 2 (Complex)', category: 'LFO', color: 'text-cyan-400' },
  { id: ModSource.LFO3, name: 'LFO 3 (Fast)', category: 'LFO', color: 'text-cyan-400' },
  { id: ModSource.LFO4, name: 'LFO 4 (Drift)', category: 'LFO', color: 'text-cyan-400' },
  { id: ModSource.MSEG1, name: 'MSEG 1 (Ramp)', category: 'MSEG', color: 'text-emerald-400' },
  { id: ModSource.MSEG2, name: 'MSEG 2 (Rhythm)', category: 'MSEG', color: 'text-emerald-400' },
  { id: ModSource.EnvFollower1, name: 'Env Follower 1 (Kick)', category: 'Envelope', color: 'text-amber-400' },
  { id: ModSource.EnvFollower2, name: 'Env Follower 2 (Snare)', category: 'Envelope', color: 'text-amber-400' },
  { id: ModSource.Macro1, name: 'Macro 1 (Drop Energy)', category: 'Macro', color: 'text-purple-400' },
  { id: ModSource.Macro2, name: 'Macro 2 (Atmosphere)', category: 'Macro', color: 'text-purple-400' },
  { id: ModSource.Macro3, name: 'Macro 3 (Dirt/Drive)', category: 'Macro', color: 'text-purple-400' },
  { id: ModSource.Macro4, name: 'Macro 4 (Width)', category: 'Macro', color: 'text-purple-400' },
  { id: ModSource.Macro5, name: 'Macro 5 (Glide/Pitch)', category: 'Macro', color: 'text-purple-400' },
  { id: ModSource.Macro6, name: 'Macro 6 (Motion)', category: 'Macro', color: 'text-purple-400' },
  { id: ModSource.Macro7, name: 'Macro 7 (Filter Morph)', category: 'Macro', color: 'text-purple-400' },
  { id: ModSource.Macro8, name: 'Macro 8 (Space/Reverb)', category: 'Macro', color: 'text-purple-400' },
  { id: ModSource.HarmonicTension, name: '🎼 Harmonic Tension', category: 'Harmony', color: 'text-fuchsia-400' },
  { id: ModSource.ArrangementEnergy, name: '⚡ Arrangement Energy', category: 'Harmony', color: 'text-amber-400' },
  { id: ModSource.AudioTrackEnv, name: '🌊 Audio Track Env Follower', category: 'Harmony', color: 'text-sky-400' },
  { id: ModSource.ChaosLorenz, name: '🦋 Chaos: Lorenz Attractor', category: 'Chaos', color: 'text-rose-400' },
  { id: ModSource.ChaosRossler, name: '🌀 Chaos: Rössler Spiral', category: 'Chaos', color: 'text-pink-400' },
  { id: ModSource.ChaosHenon, name: '⚡ Chaos: Hénon Map', category: 'Chaos', color: 'text-orange-400' },
  { id: ModSource.AudioRateSub, name: '🔊 Audio-Rate: Sub Bus', category: 'AudioRate', color: 'text-lime-400' },
  { id: ModSource.AudioRateReese, name: '🧬 Audio-Rate: Reese Bus', category: 'AudioRate', color: 'text-teal-400' }
];

export const MOD_DESTINATIONS: DestinationMeta[] = [
  { id: ModDestination.None, name: 'None (Unassigned)', targetGroup: 'None', unit: '' },
  { id: ModDestination.ReeseCutoff, name: 'Reese Cutoff (Hz)', targetGroup: 'Reese', unit: 'Hz' },
  { id: ModDestination.ReeseResonance, name: 'Reese Resonance (Q)', targetGroup: 'Reese', unit: 'Q' },
  { id: ModDestination.ReeseDetune, name: 'Reese Detune (Cents)', targetGroup: 'Reese', unit: 'ct' },
  { id: ModDestination.ReeseDrive, name: 'Reese Drive', targetGroup: 'Reese', unit: 'x' },
  { id: ModDestination.ReeseSubLevel, name: 'Reese Sub Level', targetGroup: 'Reese', unit: '%' },
  { id: ModDestination.Sub808PitchDecay, name: '808 Pitch Decay', targetGroup: '808', unit: 's' },
  { id: ModDestination.Sub808Drive, name: '808 Harmonic Drive', targetGroup: '808', unit: '%' },
  { id: ModDestination.Sub808Glide, name: '808 Pitch Glide', targetGroup: '808', unit: 'st' },
  { id: ModDestination.VerveWavetablePos, name: 'Verve Wavetable Pos', targetGroup: 'Verve', unit: '%' },
  { id: ModDestination.VerveFilterCutoff, name: 'Verve Filter Cutoff', targetGroup: 'Verve', unit: 'Hz' },
  { id: ModDestination.DrumPitch, name: 'Drum Pitch Tune', targetGroup: 'Drums', unit: 'st' },
  { id: ModDestination.MasterFilterCutoff, name: 'Master Filter Cutoff', targetGroup: 'Master', unit: 'Hz' },
  { id: ModDestination.MasterDistortion, name: 'Master Distortion', targetGroup: 'Master', unit: '%' }
];
