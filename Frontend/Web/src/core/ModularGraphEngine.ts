/**
 * DSGNRG DNB DAW & VST3 - Modular Graph Engine
 * Synchronizes the live Eagle-Eye node-and-cable patchbay with:
 * - C++ 64-slot ModulationMatrix via JuceBridge
 * - 8-Track MidiEngine routing, subgroups, and AUX FX sends
 * - Synths (SubLock808, NeuroReese M1, LiquidVerve), DrumSampler, and SpectralBreakSlicer
 */

import {
  ModularNode,
  ModularPort,
  ModularCable,
  ModularGraphSnapshot,
  PortKind
} from '../types/ModularGraphTypes';
import { ModSource, ModDestination, ModSlotDto } from '../types/ModulationMatrixTypes';
import { midiEngine } from './MidiEngine';
import { JuceBridge } from '../services/JuceBridge';

export type LayoutPreset = 'signal-flow' | 'radial-eagle';

export class ModularGraphEngine {
  private static instance: ModularGraphEngine;
  private nodes: ModularNode[] = [];
  private cables: ModularCable[] = [];
  private listeners: Set<(snapshot: ModularGraphSnapshot) => void> = new Set();

  private constructor() {
    this.initDefaultTopology();
  }

  public static getInstance(): ModularGraphEngine {
    if (!ModularGraphEngine.instance) {
      ModularGraphEngine.instance = new ModularGraphEngine();
    }
    return ModularGraphEngine.instance;
  }

  public subscribe(listener: (snapshot: ModularGraphSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => cb(snap));
  }

  public getSnapshot(): ModularGraphSnapshot {
    return {
      nodes: this.nodes.map((n) => ({
        ...n,
        ports: n.ports.map((p) => ({ ...p })),
        metrics: n.metrics ? { ...n.metrics } : undefined
      })),
      cables: this.cables.map((c) => ({ ...c }))
    };
  }

  private makePort(
    nodeId: string,
    suffix: string,
    name: string,
    kind: PortKind,
    direction: 'input' | 'output',
    extra?: Partial<ModularPort>
  ): ModularPort {
    return {
      id: `${nodeId}:${suffix}`,
      nodeId,
      name,
      kind,
      direction,
      ...extra
    };
  }

  public initDefaultTopology(): void {
    this.nodes = [
      // ======================================================================
      // COLUMN 1: MIDI, AI, EUCLIDEAN & HARMONIC GENERATORS (x = 40)
      // ======================================================================
      {
        id: 'gen-neural-ai',
        title: 'Neural ML Pipeline',
        subtitle: '16-Bar Drum / Bass / Modal AI',
        icon: '🧠',
        category: 'generator',
        x: 40,
        y: 40,
        width: 235,
        height: 138,
        accentColor: '#a855f7',
        linkedPanelId: 'ai-assist',
        metrics: { badgeText: 'LSTM + Markov' },
        ports: [
          this.makePort('gen-neural-ai', 'midi-drums', 'AI Drums (Ch 10/11)', 'midi', 'output', { channel: 10 }),
          this.makePort('gen-neural-ai', 'midi-bass', 'AI Bassline (Ch 1/2)', 'midi', 'output', { channel: 2 }),
          this.makePort('gen-neural-ai', 'midi-chords', 'Modal Chords (Ch 3)', 'midi', 'output', { channel: 3 })
        ]
      },
      {
        id: 'gen-euclidean',
        title: 'Euclidean & Groove DNA',
        subtitle: 'Bjorklund E(k,n) Polyrhythm',
        icon: '🌀',
        category: 'generator',
        x: 40,
        y: 205,
        width: 235,
        height: 138,
        accentColor: '#06b6d4',
        linkedPanelId: 'futuristic',
        metrics: { badgeText: 'E(5,8) • E(7,16)' },
        ports: [
          this.makePort('gen-euclidean', 'midi-break', 'Amen Slices (Ch 12)', 'midi', 'output', { channel: 12 }),
          this.makePort('gen-euclidean', 'midi-reese', 'Reese Morph (Ch 2)', 'midi', 'output', { channel: 2 }),
          this.makePort('gen-euclidean', 'midi-sublock', 'SubLock Gate (Ch 1)', 'midi', 'output', { channel: 1 })
        ]
      },
      {
        id: 'gen-harmony',
        title: 'NeuroMod Harmony Engine',
        subtitle: 'Voice-Led Minor / Phrygian',
        icon: '🎼',
        category: 'generator',
        x: 40,
        y: 370,
        width: 235,
        height: 128,
        accentColor: '#10b981',
        linkedPanelId: 'harmony',
        metrics: { badgeText: 'F Minor (44Hz)' },
        ports: [
          this.makePort('gen-harmony', 'midi-pad', 'Pad Voicings (Ch 3)', 'midi', 'output', { channel: 3 }),
          this.makePort('gen-harmony', 'midi-arp', 'Arp / Lead (Ch 4)', 'midi', 'output', { channel: 4 })
        ]
      },
      {
        id: 'gen-arrange-tracker',
        title: 'Arrange & Hex Tracker',
        subtitle: '8-Channel Master Sequencer',
        icon: '🎹',
        category: 'generator',
        x: 40,
        y: 525,
        width: 235,
        height: 220,
        accentColor: '#3b82f6',
        linkedPanelId: 'arrange',
        metrics: { badgeText: '174 BPM • 8 Trk' },
        ports: [
          this.makePort('gen-arrange-tracker', 'in-ai', 'AI / Pattern In', 'midi', 'input'),
          this.makePort('gen-arrange-tracker', 'in-euc', 'Euclidean In', 'midi', 'input'),
          this.makePort('gen-arrange-tracker', 'in-har', 'Harmony In', 'midi', 'input'),
          this.makePort('gen-arrange-tracker', 'out-ch10', 'Ch 10/11 Kick+Snare', 'midi', 'output', { channel: 10 }),
          this.makePort('gen-arrange-tracker', 'out-ch12', 'Ch 12 Break Slicer', 'midi', 'output', { channel: 12 }),
          this.makePort('gen-arrange-tracker', 'out-ch1', 'Ch 1 SubLock 808', 'midi', 'output', { channel: 1 }),
          this.makePort('gen-arrange-tracker', 'out-ch2', 'Ch 2 NeuroReese', 'midi', 'output', { channel: 2 }),
          this.makePort('gen-arrange-tracker', 'out-ch3', 'Ch 3 Liquid Verve', 'midi', 'output', { channel: 3 }),
          this.makePort('gen-arrange-tracker', 'out-ch4', 'Ch 4/5 Lead & FX', 'midi', 'output', { channel: 4 })
        ]
      },

      // ======================================================================
      // COLUMN 2: 64-SLOT MODULATION MATRIX & MACROS (x = 345)
      // ======================================================================
      {
        id: 'mod-lfo-mseg',
        title: 'Tempo LFOs & MSEG',
        subtitle: 'LFO 1..4 (1/4..2Bar) + MSEG',
        icon: '🌊',
        category: 'modulation',
        x: 345,
        y: 40,
        width: 235,
        height: 165,
        accentColor: '#c084fc',
        linkedPanelId: 'matrix',
        metrics: { badgeText: '64-Slot Matrix' },
        ports: [
          this.makePort('mod-lfo-mseg', 'src-lfo1', 'LFO 1 (1/4 Wobble)', 'mod', 'output', { modSource: ModSource.LFO1 }),
          this.makePort('mod-lfo-mseg', 'src-lfo2', 'LFO 2 (1/2 Sweep)', 'mod', 'output', { modSource: ModSource.LFO2 }),
          this.makePort('mod-lfo-mseg', 'src-lfo3', 'LFO 3 (1/8 Fast)', 'mod', 'output', { modSource: ModSource.LFO3 }),
          this.makePort('mod-lfo-mseg', 'src-mseg1', 'MSEG 1 (Ramp)', 'mod', 'output', { modSource: ModSource.MSEG1 })
        ]
      },
      {
        id: 'mod-macros-env',
        title: 'Macros & Env Follower',
        subtitle: 'XY Scenes + Peak Follower',
        icon: '🎛️',
        category: 'modulation',
        x: 345,
        y: 230,
        width: 235,
        height: 165,
        accentColor: '#e879f9',
        linkedPanelId: 'workspace',
        metrics: { badgeText: '4 XY Scenes' },
        ports: [
          this.makePort('mod-macros-env', 'src-macro1', 'Macro 1 (Drop Energy)', 'mod', 'output', { modSource: ModSource.Macro1 }),
          this.makePort('mod-macros-env', 'src-macro2', 'Macro 2 (Atmosphere)', 'mod', 'output', { modSource: ModSource.Macro2 }),
          this.makePort('mod-macros-env', 'src-macro3', 'Macro 3 (Dirt/Drive)', 'mod', 'output', { modSource: ModSource.Macro3 }),
          this.makePort('mod-macros-env', 'src-env1', 'Env Follower (Kick)', 'mod', 'output', { modSource: ModSource.EnvFollower1 })
        ]
      },

      // ======================================================================
      // COLUMN 3: DSP SYNTH VOICES & SAMPLERS (x = 650)
      // ======================================================================
      {
        id: 'voice-drum-sampler',
        title: 'Drum Sampler Engine',
        subtitle: 'Ch 10 Kick • Ch 11 Snare/Hats',
        icon: '🥁',
        category: 'voice',
        x: 650,
        y: 30,
        width: 260,
        height: 145,
        accentColor: '#ef4444',
        linkedPanelId: 'sampler',
        channel: 10,
        metrics: { rmsKey: 'kick', badgeText: '16 Voices • Choke' },
        ports: [
          this.makePort('voice-drum-sampler', 'in-midi', 'MIDI In (Ch 10/11)', 'midi', 'input', { channel: 10 }),
          this.makePort('voice-drum-sampler', 'mod-pitch', 'Drum Pitch Tune', 'mod', 'input', { modDest: ModDestination.DrumPitch }),
          this.makePort('voice-drum-sampler', 'out-audio', 'Kick/Snare Stems', 'audio', 'output', { busId: 'drum_bus' }),
          this.makePort('voice-drum-sampler', 'out-aux', 'Drum AUX Send', 'aux', 'output')
        ]
      },
      {
        id: 'voice-break-slicer',
        title: 'Spectral Break Slicer',
        subtitle: 'Ch 12 Amen Recycler (36..51)',
        icon: '🔪',
        category: 'voice',
        x: 650,
        y: 195,
        width: 260,
        height: 135,
        accentColor: '#eab308',
        linkedPanelId: 'sampler',
        channel: 12,
        metrics: { badgeText: '16 Zero-X Slices' },
        ports: [
          this.makePort('voice-break-slicer', 'in-midi', 'Slices MIDI (Ch 12)', 'midi', 'input', { channel: 12 }),
          this.makePort('voice-break-slicer', 'out-audio', 'Breaks Stem (Bus 3)', 'audio', 'output', { busId: 'drum_bus' }),
          this.makePort('voice-break-slicer', 'out-aux', 'Break AUX Send', 'aux', 'output')
        ]
      },
      {
        id: 'voice-sublock-808',
        title: 'SubLock 808 Bass',
        subtitle: 'Ch 1 Fundamental + Pitch Env',
        icon: '🔊',
        category: 'voice',
        x: 650,
        y: 350,
        width: 260,
        height: 155,
        accentColor: '#3b82f6',
        linkedPanelId: 'synth',
        channel: 1,
        metrics: { rmsKey: 'sub', badgeText: '40-55Hz Locked' },
        ports: [
          this.makePort('voice-sublock-808', 'in-midi', 'MIDI In (Ch 1)', 'midi', 'input', { channel: 1 }),
          this.makePort('voice-sublock-808', 'mod-pdecay', '808 Pitch Decay', 'mod', 'input', { modDest: ModDestination.Sub808PitchDecay }),
          this.makePort('voice-sublock-808', 'mod-drive', '808 Harm Drive', 'mod', 'input', { modDest: ModDestination.Sub808Drive }),
          this.makePort('voice-sublock-808', 'out-audio', 'Sub Audio (Bus 4)', 'audio', 'output', { busId: 'bass_bus' })
        ]
      },
      {
        id: 'voice-neuro-reese',
        title: 'NeuroReese 3-Band M1',
        subtitle: 'Ch 2 LR4 + Chebyshev + Formant',
        icon: '⚡',
        category: 'voice',
        x: 650,
        y: 525,
        width: 260,
        height: 185,
        accentColor: '#6366f1',
        linkedPanelId: 'synth',
        channel: 2,
        metrics: { rmsKey: 'reese', badgeText: 'LR4 + T3 + Vowel' },
        ports: [
          this.makePort('voice-neuro-reese', 'in-midi', 'MIDI In (Ch 2)', 'midi', 'input', { channel: 2 }),
          this.makePort('voice-neuro-reese', 'mod-cutoff', 'Reese Cutoff (Hz)', 'mod', 'input', { modDest: ModDestination.ReeseCutoff }),
          this.makePort('voice-neuro-reese', 'mod-drive', 'Wavefolder Drive', 'mod', 'input', { modDest: ModDestination.ReeseDrive }),
          this.makePort('voice-neuro-reese', 'mod-detune', 'Unison Detune', 'mod', 'input', { modDest: ModDestination.ReeseDetune }),
          this.makePort('voice-neuro-reese', 'out-audio', 'Reese Stem (Bus 5)', 'audio', 'output', { busId: 'bass_bus' }),
          this.makePort('voice-neuro-reese', 'out-aux', 'Reese AUX Send', 'aux', 'output')
        ]
      },
      {
        id: 'voice-liquid-verve',
        title: 'Liquid Verve & Leads',
        subtitle: 'Ch 3 Poly Pad • Ch 4 Arp/FX',
        icon: '🌊',
        category: 'voice',
        x: 650,
        y: 730,
        width: 260,
        height: 155,
        accentColor: '#10b981',
        linkedPanelId: 'synth',
        channel: 3,
        metrics: { badgeText: 'Chorus + SVF' },
        ports: [
          this.makePort('voice-liquid-verve', 'in-midi-pad', 'Pad MIDI (Ch 3)', 'midi', 'input', { channel: 3 }),
          this.makePort('voice-liquid-verve', 'in-midi-lead', 'Lead MIDI (Ch 4/5)', 'midi', 'input', { channel: 4 }),
          this.makePort('voice-liquid-verve', 'mod-cutoff', 'Verve Filter Cutoff', 'mod', 'input', { modDest: ModDestination.VerveFilterCutoff }),
          this.makePort('voice-liquid-verve', 'out-audio', 'Synths Stem (Bus 6/7)', 'audio', 'output', { busId: 'synth_bus' }),
          this.makePort('voice-liquid-verve', 'out-aux', 'Synth AUX Send', 'aux', 'output')
        ]
      },

      // ======================================================================
      // COLUMN 4: SUBGROUP BUSES & AUX SEND FX RACK (x = 985)
      // ======================================================================
      {
        id: 'bus-drums',
        title: 'Drums Subgroup Bus',
        subtitle: 'Kick + Snare + Amen Glue',
        icon: '🎚️',
        category: 'fx-bus',
        x: 985,
        y: 60,
        width: 235,
        height: 125,
        accentColor: '#f97316',
        linkedPanelId: 'mixer',
        metrics: { rmsKey: 'kick', badgeText: 'Subgroup 1' },
        ports: [
          this.makePort('bus-drums', 'in-drums', 'Drum Voices In', 'audio', 'input', { busId: 'drum_bus' }),
          this.makePort('bus-drums', 'in-breaks', 'Break Slicer In', 'audio', 'input', { busId: 'drum_bus' }),
          this.makePort('bus-drums', 'out-master', 'Drums -> Master', 'audio', 'output', { busId: 'master' })
        ]
      },
      {
        id: 'bus-bass',
        title: 'Bass Subgroup Bus',
        subtitle: 'SubLock 808 + NeuroReese Sum',
        icon: '🎚️',
        category: 'fx-bus',
        x: 985,
        y: 225,
        width: 235,
        height: 125,
        accentColor: '#6366f1',
        linkedPanelId: 'mixer',
        metrics: { rmsKey: 'reese', badgeText: 'Subgroup 2' },
        ports: [
          this.makePort('bus-bass', 'in-sub', 'SubLock 808 In', 'audio', 'input', { busId: 'bass_bus' }),
          this.makePort('bus-bass', 'in-reese', 'NeuroReese In', 'audio', 'input', { busId: 'bass_bus' }),
          this.makePort('bus-bass', 'out-master', 'Bass -> Master', 'audio', 'output', { busId: 'master' })
        ]
      },
      {
        id: 'bus-synths',
        title: 'Synths Subgroup Bus',
        subtitle: 'Liquid Pads + Leads + FX',
        icon: '🎚️',
        category: 'fx-bus',
        x: 985,
        y: 390,
        width: 235,
        height: 115,
        accentColor: '#14b8a6',
        linkedPanelId: 'mixer',
        metrics: { badgeText: 'Subgroup 3' },
        ports: [
          this.makePort('bus-synths', 'in-synths', 'Pads & Leads In', 'audio', 'input', { busId: 'synth_bus' }),
          this.makePort('bus-synths', 'out-master', 'Synths -> Master', 'audio', 'output', { busId: 'master' })
        ]
      },
      {
        id: 'fx-aux-rack',
        title: 'AUX FX Send Rack',
        subtitle: 'Reverb • Delay • Chorus • Dist',
        icon: '✨',
        category: 'fx-bus',
        x: 985,
        y: 545,
        width: 235,
        height: 165,
        accentColor: '#f59e0b',
        linkedPanelId: 'mixer',
        metrics: { badgeText: '4 Stereo Returns' },
        ports: [
          this.makePort('fx-aux-rack', 'in-reverb', 'AUX 1 Hall Reverb', 'aux', 'input', { auxType: 'reverb' }),
          this.makePort('fx-aux-rack', 'in-delay', 'AUX 2 Ping-Pong Delay', 'aux', 'input', { auxType: 'delay' }),
          this.makePort('fx-aux-rack', 'in-chorus', 'AUX 3 Wide Chorus', 'aux', 'input', { auxType: 'chorus' }),
          this.makePort('fx-aux-rack', 'in-dist', 'AUX 4 Tube Drive', 'aux', 'input', { auxType: 'distortion' }),
          this.makePort('fx-aux-rack', 'out-master', 'FX Return -> Master', 'audio', 'output', { busId: 'master' })
        ]
      },

      // ======================================================================
      // COLUMN 5: MASTER BUS, TELEMETRY & REAPER BRIDGE (x = 1295)
      // ======================================================================
      {
        id: 'master-bus',
        title: 'Master Filter & Clipper',
        subtitle: 'SVF Filter + Soft-Clip + 60Hz FIFO',
        icon: '🔥',
        category: 'master',
        x: 1295,
        y: 190,
        width: 255,
        height: 215,
        accentColor: '#10b981',
        linkedPanelId: 'workspace',
        metrics: { rmsKey: 'master', badgeText: '24-Bit Stereo' },
        ports: [
          this.makePort('master-bus', 'in-drums', 'Drums Bus In', 'audio', 'input', { busId: 'master' }),
          this.makePort('master-bus', 'in-bass', 'Bass Bus In', 'audio', 'input', { busId: 'master' }),
          this.makePort('master-bus', 'in-synths', 'Synths Bus In', 'audio', 'input', { busId: 'master' }),
          this.makePort('master-bus', 'in-aux', 'AUX Return In', 'audio', 'input', { busId: 'master' }),
          this.makePort('master-bus', 'mod-cutoff', 'Master Filter Cutoff', 'mod', 'input', { modDest: ModDestination.MasterFilterCutoff }),
          this.makePort('master-bus', 'mod-dist', 'Master Distortion', 'mod', 'input', { modDest: ModDestination.MasterDistortion }),
          this.makePort('master-bus', 'out-reaper', 'Master Stem Out', 'sync', 'output')
        ]
      },
      {
        id: 'reaper-daw-bridge',
        title: 'Reaper DAW & SMF Export',
        subtitle: 'Multi-Stem Audio + MIDI Sync',
        icon: '🔗',
        category: 'master',
        x: 1295,
        y: 455,
        width: 255,
        height: 120,
        accentColor: '#ec4899',
        linkedPanelId: 'reaper',
        metrics: { badgeText: 'OSC / ReaScript' },
        ports: [
          this.makePort('reaper-daw-bridge', 'in-master', 'Master Bus In', 'sync', 'input')
        ]
      }
    ];

    this.cables = [
      // Generator -> Sequencer / Voices (Cyan MIDI cables)
      {
        id: 'cable-ai-seq',
        fromNodeId: 'gen-neural-ai',
        fromPortId: 'gen-neural-ai:midi-drums',
        toNodeId: 'gen-arrange-tracker',
        toPortId: 'gen-arrange-tracker:in-ai',
        kind: 'midi',
        weight: 1.0,
        enabled: true,
        label: 'Neural Patterns'
      },
      {
        id: 'cable-euc-seq',
        fromNodeId: 'gen-euclidean',
        fromPortId: 'gen-euclidean:midi-break',
        toNodeId: 'gen-arrange-tracker',
        toPortId: 'gen-arrange-tracker:in-euc',
        kind: 'midi',
        weight: 1.0,
        enabled: true,
        label: 'E(5,8) Polyrhythm'
      },
      {
        id: 'cable-har-seq',
        fromNodeId: 'gen-harmony',
        fromPortId: 'gen-harmony:midi-pad',
        toNodeId: 'gen-arrange-tracker',
        toPortId: 'gen-arrange-tracker:in-har',
        kind: 'midi',
        weight: 1.0,
        enabled: true,
        label: 'Voice-Led Chords'
      },
      // Arrange Sequencer -> 5 DSP Voice Engines
      {
        id: 'cable-seq-drums',
        fromNodeId: 'gen-arrange-tracker',
        fromPortId: 'gen-arrange-tracker:out-ch10',
        toNodeId: 'voice-drum-sampler',
        toPortId: 'voice-drum-sampler:in-midi',
        kind: 'midi',
        weight: 1.0,
        enabled: true,
        label: 'Ch 10/11'
      },
      {
        id: 'cable-seq-breaks',
        fromNodeId: 'gen-arrange-tracker',
        fromPortId: 'gen-arrange-tracker:out-ch12',
        toNodeId: 'voice-break-slicer',
        toPortId: 'voice-break-slicer:in-midi',
        kind: 'midi',
        weight: 1.0,
        enabled: true,
        label: 'Ch 12 Slices'
      },
      {
        id: 'cable-seq-sub808',
        fromNodeId: 'gen-arrange-tracker',
        fromPortId: 'gen-arrange-tracker:out-ch1',
        toNodeId: 'voice-sublock-808',
        toPortId: 'voice-sublock-808:in-midi',
        kind: 'midi',
        weight: 1.0,
        enabled: true,
        label: 'Ch 1 Sub'
      },
      {
        id: 'cable-seq-reese',
        fromNodeId: 'gen-arrange-tracker',
        fromPortId: 'gen-arrange-tracker:out-ch2',
        toNodeId: 'voice-neuro-reese',
        toPortId: 'voice-neuro-reese:in-midi',
        kind: 'midi',
        weight: 1.0,
        enabled: true,
        label: 'Ch 2 Reese'
      },
      {
        id: 'cable-seq-verve',
        fromNodeId: 'gen-arrange-tracker',
        fromPortId: 'gen-arrange-tracker:out-ch3',
        toNodeId: 'voice-liquid-verve',
        toPortId: 'voice-liquid-verve:in-midi-pad',
        kind: 'midi',
        weight: 1.0,
        enabled: true,
        label: 'Ch 3 Pads'
      },
      {
        id: 'cable-seq-lead',
        fromNodeId: 'gen-arrange-tracker',
        fromPortId: 'gen-arrange-tracker:out-ch4',
        toNodeId: 'voice-liquid-verve',
        toPortId: 'voice-liquid-verve:in-midi-lead',
        kind: 'midi',
        weight: 1.0,
        enabled: true,
        label: 'Ch 4/5 Lead'
      },

      // Default Modulation Matrix Cables (Purple Mod cables)
      {
        id: 'cable-mod-slot-0',
        fromNodeId: 'mod-lfo-mseg',
        fromPortId: 'mod-lfo-mseg:src-lfo1',
        toNodeId: 'voice-neuro-reese',
        toPortId: 'voice-neuro-reese:mod-cutoff',
        kind: 'mod',
        weight: 0.65,
        bipolar: true,
        enabled: true,
        modSlotIndex: 0,
        label: 'Slot #1 (+65%)'
      },
      {
        id: 'cable-mod-slot-1',
        fromNodeId: 'mod-macros-env',
        fromPortId: 'mod-macros-env:src-macro1',
        toNodeId: 'voice-neuro-reese',
        toPortId: 'voice-neuro-reese:mod-drive',
        kind: 'mod',
        weight: 0.45,
        bipolar: true,
        enabled: true,
        modSlotIndex: 1,
        label: 'Slot #2 (+45%)'
      },
      {
        id: 'cable-mod-slot-2',
        fromNodeId: 'mod-lfo-mseg',
        fromPortId: 'mod-lfo-mseg:src-mseg1',
        toNodeId: 'voice-sublock-808',
        toPortId: 'voice-sublock-808:mod-pdecay',
        kind: 'mod',
        weight: 0.80,
        bipolar: true,
        enabled: true,
        modSlotIndex: 2,
        label: 'Slot #3 (+80%)'
      },
      {
        id: 'cable-mod-slot-3',
        fromNodeId: 'mod-macros-env',
        fromPortId: 'mod-macros-env:src-env1',
        toNodeId: 'master-bus',
        toPortId: 'master-bus:mod-cutoff',
        kind: 'mod',
        weight: 0.35,
        bipolar: true,
        enabled: true,
        modSlotIndex: 3,
        label: 'Slot #4 (+35%)'
      },

      // Audio Stem Routing: Voices -> Subgroup Buses (Emerald Audio cables)
      {
        id: 'cable-audio-drums-bus',
        fromNodeId: 'voice-drum-sampler',
        fromPortId: 'voice-drum-sampler:out-audio',
        toNodeId: 'bus-drums',
        toPortId: 'bus-drums:in-drums',
        kind: 'audio',
        weight: 0.95,
        enabled: true,
        label: 'Bus 1/2'
      },
      {
        id: 'cable-audio-breaks-bus',
        fromNodeId: 'voice-break-slicer',
        fromPortId: 'voice-break-slicer:out-audio',
        toNodeId: 'bus-drums',
        toPortId: 'bus-drums:in-breaks',
        kind: 'audio',
        weight: 0.90,
        enabled: true,
        label: 'Bus 3'
      },
      {
        id: 'cable-audio-sub-bus',
        fromNodeId: 'voice-sublock-808',
        fromPortId: 'voice-sublock-808:out-audio',
        toNodeId: 'bus-bass',
        toPortId: 'bus-bass:in-sub',
        kind: 'audio',
        weight: 1.0,
        enabled: true,
        label: 'Bus 4'
      },
      {
        id: 'cable-audio-reese-bus',
        fromNodeId: 'voice-neuro-reese',
        fromPortId: 'voice-neuro-reese:out-audio',
        toNodeId: 'bus-bass',
        toPortId: 'bus-bass:in-reese',
        kind: 'audio',
        weight: 0.88,
        enabled: true,
        label: 'Bus 5'
      },
      {
        id: 'cable-audio-synths-bus',
        fromNodeId: 'voice-liquid-verve',
        fromPortId: 'voice-liquid-verve:out-audio',
        toNodeId: 'bus-synths',
        toPortId: 'bus-synths:in-synths',
        kind: 'audio',
        weight: 0.85,
        enabled: true,
        label: 'Bus 6/7'
      },

      // AUX Sends (Amber AUX cables)
      {
        id: 'cable-aux-reese-dist',
        fromNodeId: 'voice-neuro-reese',
        fromPortId: 'voice-neuro-reese:out-aux',
        toNodeId: 'fx-aux-rack',
        toPortId: 'fx-aux-rack:in-dist',
        kind: 'aux',
        weight: 0.40,
        enabled: true,
        label: 'AUX Dist 40%'
      },
      {
        id: 'cable-aux-verve-reverb',
        fromNodeId: 'voice-liquid-verve',
        fromPortId: 'voice-liquid-verve:out-aux',
        toNodeId: 'fx-aux-rack',
        toPortId: 'fx-aux-rack:in-reverb',
        kind: 'aux',
        weight: 0.55,
        enabled: true,
        label: 'AUX Rev 55%'
      },
      {
        id: 'cable-aux-breaks-delay',
        fromNodeId: 'voice-break-slicer',
        fromPortId: 'voice-break-slicer:out-aux',
        toNodeId: 'fx-aux-rack',
        toPortId: 'fx-aux-rack:in-delay',
        kind: 'aux',
        weight: 0.30,
        enabled: true,
        label: 'AUX Dly 30%'
      },

      // Subgroups + AUX -> Master Bus -> Reaper Bridge
      {
        id: 'cable-sub-drums-master',
        fromNodeId: 'bus-drums',
        fromPortId: 'bus-drums:out-master',
        toNodeId: 'master-bus',
        toPortId: 'master-bus:in-drums',
        kind: 'audio',
        weight: 0.95,
        enabled: true,
        label: 'Drums Stem'
      },
      {
        id: 'cable-sub-bass-master',
        fromNodeId: 'bus-bass',
        fromPortId: 'bus-bass:out-master',
        toNodeId: 'master-bus',
        toPortId: 'master-bus:in-bass',
        kind: 'audio',
        weight: 0.95,
        enabled: true,
        label: 'Bass Stem'
      },
      {
        id: 'cable-sub-synths-master',
        fromNodeId: 'bus-synths',
        fromPortId: 'bus-synths:out-master',
        toNodeId: 'master-bus',
        toPortId: 'master-bus:in-synths',
        kind: 'audio',
        weight: 0.85,
        enabled: true,
        label: 'Synths Stem'
      },
      {
        id: 'cable-aux-return-master',
        fromNodeId: 'fx-aux-rack',
        fromPortId: 'fx-aux-rack:out-master',
        toNodeId: 'master-bus',
        toPortId: 'master-bus:in-aux',
        kind: 'audio',
        weight: 0.75,
        enabled: true,
        label: 'FX Return'
      },
      {
        id: 'cable-master-reaper',
        fromNodeId: 'master-bus',
        fromPortId: 'master-bus:out-reaper',
        toNodeId: 'reaper-daw-bridge',
        toPortId: 'reaper-daw-bridge:in-master',
        kind: 'sync',
        weight: 1.0,
        enabled: true,
        label: 'Reaper Link'
      }
    ];

    this.notify();
  }

  /**
   * Synchronize modulation cables with the C++ 64-slot ModulationMatrix
   */
  public async syncWithNativeModMatrix(): Promise<void> {
    try {
      const slots: ModSlotDto[] = await JuceBridge.getInstance().getModMatrixState();
      if (!slots || !Array.isArray(slots)) return;

      const activeSlots = slots.filter(
        (s) => s.source !== ModSource.None && s.destination !== ModDestination.None && Math.abs(s.amount) > 0.001
      );

      if (activeSlots.length === 0) return;

      // Retain non-mod cables and rebuild mod cables from active slots when matching ports exist
      const nonModCables = this.cables.filter((c) => c.kind !== 'mod');
      const newModCables: ModularCable[] = [];

      activeSlots.forEach((slot) => {
        const srcPort = this.findPortByModSource(slot.source);
        const dstPort = this.findPortByModDest(slot.destination);
        if (srcPort && dstPort) {
          const pct = Math.round(slot.amount * 100);
          newModCables.push({
            id: `cable-mod-slot-${slot.index}`,
            fromNodeId: srcPort.nodeId,
            fromPortId: srcPort.id,
            toNodeId: dstPort.nodeId,
            toPortId: dstPort.id,
            kind: 'mod',
            weight: slot.amount,
            bipolar: true,
            enabled: slot.enabled,
            modSlotIndex: slot.index,
            label: `Slot #${slot.index + 1} (${pct >= 0 ? '+' : ''}${pct}%)`
          });
        }
      });

      if (newModCables.length > 0) {
        this.cables = [...nonModCables, ...newModCables];
        this.notify();
      }
    } catch (_) {
      // Fallback to default mod cables
    }
  }

  private findPortByModSource(source: ModSource): ModularPort | undefined {
    for (const n of this.nodes) {
      for (const p of n.ports) {
        if (p.direction === 'output' && p.modSource === source) return p;
      }
    }
    return undefined;
  }

  private findPortByModDest(dest: ModDestination): ModularPort | undefined {
    for (const n of this.nodes) {
      for (const p of n.ports) {
        if (p.direction === 'input' && p.modDest === dest) return p;
      }
    }
    return undefined;
  }

  public findPort(portId: string): ModularPort | undefined {
    for (const n of this.nodes) {
      const found = n.ports.find((p) => p.id === portId);
      if (found) return found;
    }
    return undefined;
  }

  public moveNode(nodeId: string, x: number, y: number): void {
    const node = this.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    node.x = Math.round(x);
    node.y = Math.round(y);
    this.notify();
  }

  public toggleNodeBypass(nodeId: string): void {
    const node = this.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    node.bypassed = !node.bypassed;

    // Propagate mute/bypass to underlying MidiEngine track or subgroup bus
    if (node.channel !== undefined) {
      const trk = midiEngine.getTracks().find((t) => t.channel === node.channel);
      if (trk) {
        midiEngine.updateTrack(trk.id, { muted: Boolean(node.bypassed) });
      }
    } else if (node.id === 'bus-drums') {
      midiEngine.setSubgroupVolume('drum_bus', node.bypassed ? 0 : 0.9);
    } else if (node.id === 'bus-bass') {
      midiEngine.setSubgroupVolume('bass_bus', node.bypassed ? 0 : 0.9);
    } else if (node.id === 'bus-synths') {
      midiEngine.setSubgroupVolume('synth_bus', node.bypassed ? 0 : 0.85);
    }
    this.notify();
  }

  /**
   * Connect two ports with validation and live DSP/MIDI side effects
   */
  public connectPorts(fromPortId: string, toPortId: string, weight: number = 0.65): ModularCable | null {
    let pA = this.findPort(fromPortId);
    let pB = this.findPort(toPortId);
    if (!pA || !pB) return null;

    // Allow dragging from input to output by swapping
    if (pA.direction === 'input' && pB.direction === 'output') {
      const tmp = pA;
      pA = pB;
      pB = tmp;
    }

    if (pA.direction !== 'output' || pB.direction !== 'input') return null;
    if (pA.nodeId === pB.nodeId) return null;

    // Port compatibility check
    const compatible =
      pA.kind === pB.kind ||
      (pA.kind === 'audio' && pB.kind === 'aux') ||
      (pA.kind === 'aux' && pB.kind === 'audio');
    if (!compatible) return null;

    // Check if cable already exists
    const existing = this.cables.find(
      (c) => c.fromPortId === pA!.id && c.toPortId === pB!.id
    );
    if (existing) {
      existing.enabled = true;
      this.notify();
      return existing;
    }

    const kind: PortKind = pB.kind;
    const newCable: ModularCable = {
      id: `cable-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fromNodeId: pA.nodeId,
      fromPortId: pA.id,
      toNodeId: pB.nodeId,
      toPortId: pB.id,
      kind,
      weight,
      bipolar: kind === 'mod',
      enabled: true,
      label: this.buildCableLabel(pA, pB, kind, weight)
    };

    // Side-effect 1: Modulation Matrix route
    if (kind === 'mod' && pA.modSource && pB.modDest) {
      const usedSlots = new Set(
        this.cables.filter((c) => c.modSlotIndex !== undefined).map((c) => c.modSlotIndex!)
      );
      let slotIndex = 0;
      while (usedSlots.has(slotIndex) && slotIndex < 63) slotIndex++;
      newCable.modSlotIndex = slotIndex;
      const pct = Math.round(weight * 100);
      newCable.label = `Slot #${slotIndex + 1} (${pct >= 0 ? '+' : ''}${pct}%)`;
      void JuceBridge.getInstance().setModSlot(slotIndex, pA.modSource, pB.modDest, weight, true);
    }

    // Side-effect 2: AUX FX send route
    if (kind === 'aux' && pB.auxType) {
      const srcNode = this.nodes.find((n) => n.id === pA!.nodeId);
      if (srcNode?.channel !== undefined) {
        const trk = midiEngine.getTracks().find((t) => t.channel === srcNode.channel);
        if (trk) {
          midiEngine.setTrackAuxSend(trk.id, pB.auxType, Math.max(0, Math.min(1, weight)));
        }
      }
    }

    this.cables.push(newCable);
    this.notify();
    return newCable;
  }

  private buildCableLabel(pA: ModularPort, pB: ModularPort, kind: PortKind, weight: number): string {
    const pct = Math.round(weight * 100);
    if (kind === 'mod') return `Mod (${pct >= 0 ? '+' : ''}${pct}%)`;
    if (kind === 'aux') return `AUX ${pB.auxType?.toUpperCase() || ''} ${pct}%`;
    if (kind === 'midi') return pA.channel ? `Ch ${pA.channel}` : 'MIDI';
    if (kind === 'audio') return `${pct}%`;
    return pB.name;
  }

  public updateCableWeight(cableId: string, weight: number): void {
    const cable = this.cables.find((c) => c.id === cableId);
    if (!cable) return;

    const clamped = cable.bipolar
      ? Math.max(-1, Math.min(1, weight))
      : Math.max(0, Math.min(1.25, weight));
    cable.weight = clamped;

    const pA = this.findPort(cable.fromPortId);
    const pB = this.findPort(cable.toPortId);

    if (cable.kind === 'mod' && cable.modSlotIndex !== undefined && pA?.modSource && pB?.modDest) {
      const pct = Math.round(clamped * 100);
      cable.label = `Slot #${cable.modSlotIndex + 1} (${pct >= 0 ? '+' : ''}${pct}%)`;
      void JuceBridge.getInstance().setModSlot(
        cable.modSlotIndex,
        pA.modSource,
        pB.modDest,
        clamped,
        cable.enabled
      );
    } else if (cable.kind === 'aux' && pB?.auxType) {
      const pct = Math.round(clamped * 100);
      cable.label = `AUX ${pB.auxType.toUpperCase()} ${pct}%`;
      const srcNode = this.nodes.find((n) => n.id === cable.fromNodeId);
      if (srcNode?.channel !== undefined) {
        const trk = midiEngine.getTracks().find((t) => t.channel === srcNode.channel);
        if (trk) {
          midiEngine.setTrackAuxSend(trk.id, pB.auxType, Math.max(0, Math.min(1, clamped)));
        }
      }
    } else if (cable.kind === 'audio' && pB?.busId) {
      midiEngine.setSubgroupVolume(pB.busId, clamped);
    }

    this.notify();
  }

  public disconnectCable(cableId: string): void {
    const idx = this.cables.findIndex((c) => c.id === cableId);
    if (idx === -1) return;
    const cable = this.cables[idx];

    if (cable.kind === 'mod' && cable.modSlotIndex !== undefined) {
      void JuceBridge.getInstance().clearModSlot(cable.modSlotIndex);
    } else if (cable.kind === 'aux') {
      const pB = this.findPort(cable.toPortId);
      const srcNode = this.nodes.find((n) => n.id === cable.fromNodeId);
      if (pB?.auxType && srcNode?.channel !== undefined) {
        const trk = midiEngine.getTracks().find((t) => t.channel === srcNode.channel);
        if (trk) {
          midiEngine.setTrackAuxSend(trk.id, pB.auxType, 0);
        }
      }
    }

    this.cables.splice(idx, 1);
    this.notify();
  }

  public applyLayoutPreset(preset: LayoutPreset): void {
    if (preset === 'signal-flow') {
      this.initDefaultTopology();
      return;
    }

    // Radial Eagle-Eye compact layout fitting everything tightly around the voices core
    const positions: Record<string, { x: number; y: number }> = {
      'gen-neural-ai': { x: 40, y: 50 },
      'gen-euclidean': { x: 40, y: 220 },
      'gen-harmony': { x: 40, y: 390 },
      'gen-arrange-tracker': { x: 320, y: 180 },
      'mod-lfo-mseg': { x: 320, y: 450 },
      'mod-macros-env': { x: 320, y: 640 },
      'voice-drum-sampler': { x: 630, y: 40 },
      'voice-break-slicer': { x: 630, y: 205 },
      'voice-sublock-808': { x: 630, y: 360 },
      'voice-neuro-reese': { x: 630, y: 535 },
      'voice-liquid-verve': { x: 630, y: 740 },
      'bus-drums': { x: 950, y: 80 },
      'bus-bass': { x: 950, y: 245 },
      'bus-synths': { x: 950, y: 410 },
      'fx-aux-rack': { x: 950, y: 555 },
      'master-bus': { x: 1245, y: 210 },
      'reaper-daw-bridge': { x: 1245, y: 465 }
    };

    this.nodes.forEach((n) => {
      if (positions[n.id]) {
        n.x = positions[n.id].x;
        n.y = positions[n.id].y;
      }
    });
    this.notify();
  }
}

export const modularGraphEngine = ModularGraphEngine.getInstance();

