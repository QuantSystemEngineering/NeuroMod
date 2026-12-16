/**
 * StemCopilotEngine.ts (INNOV-007: Generative "Stem Co-Pilot" Prompt Macros)
 * Deterministically translates scoped natural-language DNB structural commands
 * (e.g. "turn bars 17-32 into a halftime switch-up with foghorn bass and amen stutters")
 * into synchronized multi-track MIDI assets via MusicalAssetGeneratorEngine.
 */
import {
  MusicalAssetGeneratorEngine,
  type PatternArchetype,
  type GrooveDNAName,
  type ComplexityLevel,
} from './MusicalAssetGeneratorEngine';
import type { MidiNote, MidiTrack } from './MidiEngine';
import type { HarmonicContainer } from './SymbolicHarmonicEngine';

export interface StemCopilotPlan {
  summary: string;
  startBar: number;
  bars: number;
  genre: string;
  archetype: PatternArchetype;
  bassArchetype: PatternArchetype;
  drumArchetype: PatternArchetype;
  grooveDNA: GrooveDNAName;
  complexity: ComplexityLevel;
  energy: number;
}

export function parseStemCopilotPrompt(prompt: string, defaultStartBar: number = 0): StemCopilotPlan {
  const lower = prompt.toLowerCase();

  // Parse bar range like "bars 17-32" or "bar 9 to 16"
  let startBar = Math.max(0, defaultStartBar);
  let bars = 8;
  const rangeMatch = lower.match(/bars?\s+(\d+)\s*(?:-|to|–)\s*(\d+)/);
  if (rangeMatch) {
    const b1 = Math.max(1, parseInt(rangeMatch[1], 10));
    const b2 = Math.max(b1, parseInt(rangeMatch[2], 10));
    startBar = b1 - 1;
    bars = Math.min(32, Math.max(1, b2 - b1 + 1));
  } else {
    const lenMatch = lower.match(/(\d+)\s*bars?/);
    if (lenMatch) bars = Math.min(32, Math.max(1, parseInt(lenMatch[1], 10)));
  }

  // Genre inference
  let genre = 'neurofunk';
  if (/liquid|soul|chill|melodic|breakdown/.test(lower)) genre = 'liquid-dnb';
  else if (/jump|wobble|party/.test(lower)) genre = 'jump-up';
  else if (/jungle|amen|chop|breakcore|ragga/.test(lower)) genre = 'jungle';
  else if (/tech|minimal|autonomic/.test(lower)) genre = 'techstep';

  // Archetype inference
  let archetype: PatternArchetype = 'rolling';
  let bassArchetype: PatternArchetype = 'call-response';
  let drumArchetype: PatternArchetype = 'stepper-2step';

  if (/halftime|half-time|87/.test(lower)) {
    archetype = 'halftime-stomp';
    bassArchetype = 'halftime-stomp';
    drumArchetype = 'halftime-stomp';
  }
  if (/foghorn|drone/.test(lower)) bassArchetype = 'foghorn-drone';
  else if (/wobble|triplet/.test(lower)) bassArchetype = 'wobble-triplets';
  else if (/reese|swell/.test(lower)) bassArchetype = 'reese-swells';
  else if (/acid|303/.test(lower)) bassArchetype = 'acid-303';
  else if (/sub\s*bounce/.test(lower)) bassArchetype = 'sub-bounce';

  if (/amen|chop|stutter|glitch/.test(lower)) drumArchetype = 'amen-chopper';
  else if (/buildup|riser|build/.test(lower)) drumArchetype = 'buildup-riser';
  else if (/minimal|autonomic|sparse/.test(lower)) drumArchetype = 'minimal-micro';
  else if (/poly|euclidean/.test(lower)) drumArchetype = 'polyrhythm-3-4';

  if (/broken\s*chord|piano|breakdown/.test(lower)) archetype = 'broken-chords';
  else if (/ambient|drift|pad/.test(lower)) archetype = 'ambient-drift';
  else if (/arp|cascade/.test(lower)) archetype = 'arp-cascade';
  else if (/ostinato|pulse/.test(lower)) archetype = 'ostinato-pulse';
  else if (/counterpoint/.test(lower)) archetype = 'counterpoint-duo';

  const grooveDNA: GrooveDNAName = /think/.test(lower)
    ? 'Think'
    : /tighten/.test(lower)
    ? 'TightenUp'
    : /straight|minimal/.test(lower)
    ? 'Straight'
    : 'Amen';

  const complexity: ComplexityLevel = /insane|chaos|chop|glitch/.test(lower)
    ? 'insane'
    : /simple|minimal|sparse|breakdown/.test(lower)
    ? 'low'
    : /complex|heavy|neuro|drop/.test(lower)
    ? 'high'
    : 'medium';

  const energy = /breakdown|ambient|chill|minimal/.test(lower)
    ? 48
    : /drop|heavy|insane|wobble|neuro/.test(lower)
    ? 92
    : 75;

  return {
    summary: `Bars ${startBar + 1}–${startBar + bars} • ${genre} • Drums:${drumArchetype} • Bass:${bassArchetype}`,
    startBar,
    bars,
    genre,
    archetype,
    bassArchetype,
    drumArchetype,
    grooveDNA,
    complexity,
    energy,
  };
}

export function executeStemCopilotMacro(
  prompt: string,
  tracks: Array<{ channel: number; notes?: MidiNote[] }>,
  harmonicContainers: HarmonicContainer[],
  defaultStartBar: number = 0
): { plan: StemCopilotPlan; updatedTrackNotes: MidiNote[][] } {
  const plan = parseStemCopilotPrompt(prompt, defaultStartBar);
  const startBeat = plan.startBar * 4;
  const endBeat = startBeat + plan.bars * 4;
  const baseSeed = MusicalAssetGeneratorEngine.createRandomSeed();

  const updatedTrackNotes = tracks.map((trk, idx) => {
    const ch = trk.channel || idx + 1;
    const isDrum = ch === 10 || ch === 11 || ch === 12;
    const isBass = ch === 1 || ch === 2;
    const chosenArchetype = isDrum ? plan.drumArchetype : isBass ? plan.bassArchetype : plan.archetype;

    const generated = MusicalAssetGeneratorEngine.generateMusicalAsset({
      channel: ch,
      trackIndex: idx,
      bars: plan.bars,
      genre: plan.genre,
      key: harmonicContainers[0]?.rootKey ?? 2,
      scaleMode: harmonicContainers[0]?.scaleMode,
      energy: plan.energy,
      complexity: plan.complexity,
      grooveDNA: plan.grooveDNA,
      humanizeVelocity: 12,
      followHarmony: !isDrum,
      harmonicContainers,
      octaveOffset: 0,
      startBeatOffset: startBeat,
      rhythmSeed: baseSeed + idx * 137,
      pitchSeed: baseSeed + idx * 311,
      archetype: chosenArchetype,
      turnaroundFills: true,
    });

    const keptOutside = (trk.notes || []).filter((n) => n.start < startBeat || n.start >= endBeat);
    return [...keptOutside, ...generated.notes];
  });

  return { plan, updatedTrackNotes };
}
