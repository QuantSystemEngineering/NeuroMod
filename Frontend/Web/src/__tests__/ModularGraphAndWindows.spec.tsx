import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { modularGraphEngine } from '../core/ModularGraphEngine';
import {
  WindowManagerProvider,
  DEFAULT_WINDOWS,
  ManagedWindowState
} from '../components/windows/WindowManagerContext';
import { DetachableWindow } from '../components/windows/DetachableWindow';
import { ModularPatchbayView } from '../components/modular/ModularPatchbayView';

describe('ModularGraphEngine & Detachable Windows Suite', () => {
  beforeEach(() => {
    modularGraphEngine.initDefaultTopology();
  });

  it('1. Constructs full Eagle-Eye topology with Generators, Modulators, Voices, Subgroups, AUX FX, and Master', () => {
    const snap = modularGraphEngine.getSnapshot();
    expect(snap.nodes.length).toBeGreaterThanOrEqual(16);
    expect(snap.cables.length).toBeGreaterThanOrEqual(20);

    const categories = new Set(snap.nodes.map((n) => n.category));
    expect(categories.has('generator')).toBe(true);
    expect(categories.has('modulation')).toBe(true);
    expect(categories.has('voice')).toBe(true);
    expect(categories.has('fx-bus')).toBe(true);
    expect(categories.has('master')).toBe(true);

    // Check key voice nodes exist with proper MIDI channels
    const reeseNode = snap.nodes.find((n) => n.id === 'voice-neuro-reese');
    const subNode = snap.nodes.find((n) => n.id === 'voice-sublock-808');
    const breakNode = snap.nodes.find((n) => n.id === 'voice-break-slicer');
    expect(reeseNode?.channel).toBe(2);
    expect(subNode?.channel).toBe(1);
    expect(breakNode?.channel).toBe(12);
  });

  it('2. Connects compatible ports (Modulation LFO -> Reese Detune) and assigns a ModMatrix slot', () => {
    const initialCount = modularGraphEngine.getSnapshot().cables.length;
    const created = modularGraphEngine.connectPorts(
      'mod-lfo-mseg:src-lfo2',
      'voice-neuro-reese:mod-detune',
      0.55
    );
    expect(created).not.toBeNull();
    expect(created?.kind).toBe('mod');
    expect(created?.modSlotIndex).toBeDefined();
    expect(created?.weight).toBeCloseTo(0.55, 2);

    const afterCount = modularGraphEngine.getSnapshot().cables.length;
    expect(afterCount).toBe(initialCount + 1);

    // Updating cable weight updates label and bipolar clamping
    modularGraphEngine.updateCableWeight(created!.id, -0.75);
    const updated = modularGraphEngine
      .getSnapshot()
      .cables.find((c) => c.id === created!.id);
    expect(updated?.weight).toBeCloseTo(-0.75, 2);
    expect(updated?.label).toContain('-75%');

    // Disconnecting removes cable
    modularGraphEngine.disconnectCable(created!.id);
    expect(modularGraphEngine.getSnapshot().cables.length).toBe(initialCount);
  });

  it('3. Rejects incompatible connector port kinds (e.g., MIDI -> Audio Bus)', () => {
    const invalid = modularGraphEngine.connectPorts(
      'gen-euclidean:midi-break',
      'bus-drums:in-drums'
    );
    expect(invalid).toBeNull();
  });

  it('4. Moves nodes, toggles bypass state, and applies layout presets', () => {
    modularGraphEngine.moveNode('voice-neuro-reese', 712, 588);
    let node = modularGraphEngine
      .getSnapshot()
      .nodes.find((n) => n.id === 'voice-neuro-reese');
    expect(node?.x).toBe(712);
    expect(node?.y).toBe(588);

    expect(node?.bypassed).toBeFalsy();
    modularGraphEngine.toggleNodeBypass('voice-neuro-reese');
    node = modularGraphEngine
      .getSnapshot()
      .nodes.find((n) => n.id === 'voice-neuro-reese');
    expect(node?.bypassed).toBe(true);

    modularGraphEngine.applyLayoutPreset('radial-eagle');
    node = modularGraphEngine
      .getSnapshot()
      .nodes.find((n) => n.id === 'voice-neuro-reese');
    expect(node?.x).toBe(630);
  });

  it('5. Renders ModularPatchbayView and DetachableWindow (docked vs floating) cleanly', () => {
    const patchbayHtml = renderToStaticMarkup(
      <WindowManagerProvider>
        <ModularPatchbayView isPlaying={true} bpm={174} />
      </WindowManagerProvider>
    );
    expect(patchbayHtml).toContain('data-testid="modular-patchbay-view"');
    expect(patchbayHtml).toContain('data-testid="modular-node-voice-neuro-reese"');
    expect(patchbayHtml).toContain('data-testid="modular-node-voice-sublock-808"');
    expect(patchbayHtml).toContain('data-testid="modular-node-voice-break-slicer"');
    expect(patchbayHtml).toContain('Eagle-Eye Modular Signal &amp; Cable Matrix');

    // Docked window renders nothing in the floating layer
    const dockedHtml = renderToStaticMarkup(
      <WindowManagerProvider>
        <DetachableWindow windowState={DEFAULT_WINDOWS.synth}>
          <div>Hidden When Docked</div>
        </DetachableWindow>
      </WindowManagerProvider>
    );
    expect(dockedHtml).toBe('');

    // Floating window renders full frame, header controls, and inner content
    const floatingState: ManagedWindowState = {
      ...DEFAULT_WINDOWS.synth,
      mode: 'floating',
      x: 150,
      y: 160
    };
    const floatingHtml = renderToStaticMarkup(
      <WindowManagerProvider>
        <DetachableWindow windowState={floatingState}>
          <div data-testid="synth-inner">Synth Lab Floating Content</div>
        </DetachableWindow>
      </WindowManagerProvider>
    );
    expect(floatingHtml).toContain('data-testid="floating-window-synth"');
    expect(floatingHtml).toContain('Synth Lab Floating Content');
    expect(floatingHtml).toContain('Pop-Out');
    expect(floatingHtml).toContain('Dock');
  });
});
