/**
 * DSGNRG DNB DAW & VST3 - Modular Node Patcher & Eagle-Eye Pipeline Types
 * Defines nodes, input/output connector jacks, patch cables, and windowable panel IDs.
 */

import { ModSource, ModDestination } from './ModulationMatrixTypes';

export type PortKind = 'midi' | 'audio' | 'mod' | 'aux' | 'sync';
export type PortDirection = 'input' | 'output';

export type WindowablePanelId =
  | 'modular'
  | 'mixer'
  | 'arrange'
  | 'midi-editor'
  | 'trainer'
  | 'synth'
  | 'sampler'
  | 'matrix'
  | 'futuristic'
  | 'tracker'
  | 'ai-assist'
  | 'harmony'
  | 'workspace'
  | 'reaper'
  | 'library';

export type NodeCategory =
  | 'generator'
  | 'modulation'
  | 'voice'
  | 'fx-bus'
  | 'master';

export interface ModularPort {
  id: string;
  nodeId: string;
  name: string;
  kind: PortKind;
  direction: PortDirection;
  channel?: number;
  modSource?: ModSource;
  modDest?: ModDestination;
  auxType?: 'reverb' | 'delay' | 'chorus' | 'distortion';
  busId?: 'drum_bus' | 'bass_bus' | 'synth_bus' | 'master';
}

export interface ModularNode {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  category: NodeCategory;
  x: number;
  y: number;
  width: number;
  height: number;
  accentColor: string;
  linkedPanelId?: WindowablePanelId;
  channel?: number;
  bypassed?: boolean;
  collapsed?: boolean;
  ports: ModularPort[];
  metrics?: {
    rmsKey?: 'master' | 'kick' | 'sub' | 'reese';
    activeNotes?: number;
    badgeText?: string;
  };
}

export interface ModularCable {
  id: string;
  fromNodeId: string;
  fromPortId: string;
  toNodeId: string;
  toPortId: string;
  kind: PortKind;
  weight: number; // -1.0..1.0 for bipolar mod, 0.0..1.0 for gain/aux/midi
  bipolar?: boolean;
  enabled: boolean;
  modSlotIndex?: number;
  label?: string;
}

export interface ModularGraphSnapshot {
  nodes: ModularNode[];
  cables: ModularCable[];
}

