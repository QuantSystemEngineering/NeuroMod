import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import { playheadStore } from '../services/PlayheadStore';
import { midiEngine, type MidiTrack } from '../core/MidiEngine';
import { dnbSampler } from '../audio/DnbSamplerEngine';
import { JuceBridge } from '../services/JuceBridge';
import { AutomationEditorPanel } from '../components/AutomationEditorPanel';
import { ModulationMatrixTab } from '../components/ModulationMatrixTab';
import type { ArrangerClip } from '../types/ArrangerClipTypes';

function createMockAudioBuffer(channels: number, length: number, sampleRate = 44100): AudioBuffer {
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: channels,
    getChannelData: (ch: number) => data[ch],
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

describe('NeuroMod Performance & Low-Latency Pipeline Suite', () => {
  const originalWindow = (globalThis as any).window;

  beforeEach(() => {
    playheadStore.setPlayhead(0, false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = originalWindow;
    }
    (JuceBridge as any).instance = undefined;
  });

  it('1. playheadStore deduplicates identical beat/playing updates and notifies active subscribers only', () => {
    const listener = vi.fn();
    const unsub = playheadStore.subscribe(listener);

    playheadStore.setPlayhead(4.25, true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(playheadStore.getBeats()).toBe(4.25);
    expect(playheadStore.getIsPlaying()).toBe(true);

    // Repeating exact same beat & playing state must not fire subscribers
    playheadStore.setPlayhead(4.25, true);
    playheadStore.setIsPlaying(true);
    expect(listener).toHaveBeenCalledTimes(1);

    // Advancing beat fires once
    playheadStore.setBeats(8.5);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(playheadStore.getBeats()).toBe(8.5);

    unsub();
    playheadStore.setPlayhead(0, false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('2. MidiEngine incremental updateTrack mutates non-note properties without clearing getClockRepeatId', () => {
    const trackId = midiEngine.addTrack({
      name: 'NeuroSub',
      channel: 1,
      color: '#10b981',
      instrument: 'sub-808',
    });

    // Simulate an active clock repeat ID held while transport is running
    (midiEngine as any).clockRepeatId = 777;
    const beforeId = midiEngine.getClockRepeatId();
    expect(beforeId).toBe(777);

    midiEngine.updateTrack(trackId, { volume: 0.62, pan: -0.25, muted: true });
    expect(midiEngine.getClockRepeatId()).toBe(777);

    const updated = midiEngine.getTrack(trackId);
    expect(updated?.volume).toBeCloseTo(0.62, 4);
    expect(updated?.pan).toBeCloseTo(-0.25, 4);
    expect(updated?.muted).toBe(true);

    (midiEngine as any).clockRepeatId = null;
    midiEngine.removeTrack(trackId);
  });

  it('3. DnbSamplerEngine.getOrCreateReversedBuffer caches reversed slices by source buffer & range', () => {
    const mockCtx = {
      sampleRate: 44100,
      createBuffer: (ch: number, len: number, sr: number) => createMockAudioBuffer(ch, len, sr),
    };
    (dnbSampler as any).audioContext = mockCtx;

    const src = createMockAudioBuffer(2, 8, 44100);
    const ch0 = src.getChannelData(0);
    const ch1 = src.getChannelData(1);
    for (let i = 0; i < 8; i++) {
      ch0[i] = i + 1;
      ch1[i] = (i + 1) * 10;
    }

    const revA = dnbSampler.getOrCreateReversedBuffer(src, 0, 8);
    const revB = dnbSampler.getOrCreateReversedBuffer(src, 0, 8);

    // Exact WeakMap cache hit on repeated call
    expect(revA).toBe(revB);
    expect(Array.from(revA.getChannelData(0))).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    expect(Array.from(revA.getChannelData(1))).toEqual([80, 70, 60, 50, 40, 30, 20, 10]);

    // Distinct slice range produces distinct cached buffer
    const subRev = dnbSampler.getOrCreateReversedBuffer(src, 2, 4);
    expect(subRev).not.toBe(revA);
    expect(Array.from(subRev.getChannelData(0))).toEqual([6, 5, 4, 3]);
  });

  it('4. JuceBridge multiplexes .on("telemetry") listeners and coalesces queueParameter into setPluginParametersBatch', () => {
    let backendHandler: ((data: any) => void) | null = null;
    const rafQueue: FrameRequestCallback[] = [];
    const addEventListener = vi.fn((evt: string, cb: (data: any) => void) => {
      if (evt === 'telemetry') {
        backendHandler = cb;
        return 101;
      }
      return 1;
    });
    const removeEventListener = vi.fn();
    const emitEvent = vi.fn();

    (globalThis as any).window = {
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      requestAnimationFrame: vi.fn((cb: FrameRequestCallback) => {
        rafQueue.push(cb);
        return rafQueue.length;
      }),
      addEventListener: vi.fn(),
      __JUCE__: {
        backend: {
          addEventListener,
          removeEventListener,
          emitEvent,
        },
      },
    };

    (JuceBridge as any).instance = undefined;
    const bridge = JuceBridge.getInstance();

    const sub1 = vi.fn();
    const sub2 = vi.fn();
    const sub3 = vi.fn();
    const off1 = bridge.on('telemetry', sub1);
    const off2 = bridge.on('telemetry', sub2);
    const off3 = bridge.on('telemetry', sub3);

    // Only one native listener registered for 'telemetry' across 3 subscribers
    expect(addEventListener.mock.calls.filter(([name]) => name === 'telemetry').length).toBe(1);

    const frame = { peakMasterL: 0.72, rmsMasterL: 0.44 };
    backendHandler?.(frame);
    expect(sub1).toHaveBeenCalledWith(frame);
    expect(sub2).toHaveBeenCalledWith(frame);
    expect(sub3).toHaveBeenCalledWith(frame);

    off1();
    off2();
    expect(removeEventListener).not.toHaveBeenCalled();
    off3();
    expect(removeEventListener).toHaveBeenCalledWith(101);

    // queueParameter coalesces updates per frame into one setPluginParametersBatch call
    bridge.queueParameter('reese_cutoff', 0.25, true);
    bridge.queueParameter('reese_cutoff', 0.85, true);
    bridge.queueParameter('sub808_level', 0.5, true);

    const invokeCallsBefore = emitEvent.mock.calls.filter(([evt]) => evt === '__juce__invoke').length;
    expect(invokeCallsBefore).toBe(0);
    expect(rafQueue.length).toBe(1);

    rafQueue[0](16.6);
    const batchInvokes = emitEvent.mock.calls.filter(
      ([evt, payload]) => evt === '__juce__invoke' && payload?.name === 'setPluginParametersBatch'
    );
    expect(batchInvokes.length).toBe(1);
    expect(batchInvokes[0][1].params[0]).toEqual([
      { paramId: 'reese_cutoff', value: 0.85, normalized: true },
      { paramId: 'sub808_level', value: 0.5, normalized: true },
    ]);
  });

  it('5. AutomationEditorPanel renders safely for both empty tracks=[] and populated tracks without conditional hooks', () => {
    const emptyHtml = renderToStaticMarkup(
      React.createElement(AutomationEditorPanel, {
        tracks: [],
        activeTrackIndex: 0,
        clips: [],
        automationFollow: true,
        onTrackUpdate: vi.fn(),
        onClipsChange: vi.fn(),
      })
    );
    expect(emptyHtml).toContain('NeuroMod Automation Editor');

    const track: MidiTrack = {
      id: 'trk-auto-1',
      name: 'Neuro Reese',
      channel: 2,
      notes: [{ id: 'n1', note: 36, velocity: 100, start: 0, duration: 2, track: 0, channel: 2 }],
      color: '#10b981',
      muted: false,
      solo: false,
      volume: 0.85,
      pan: 0,
      automation: [
        {
          parameter: 'reese_cutoff',
          label: 'Reese Filter Cutoff',
          enabled: true,
          points: [
            { id: 'p1', time: 0, value: 0.25, curve: 0 },
            { id: 'p2', time: 4, value: 0.9, curve: 0 },
          ],
        },
      ],
    };
    const clip: ArrangerClip = {
      id: 'clip-1',
      trackId: 'trk-auto-1',
      channel: 2,
      name: 'Reese Phrase',
      color: '#10b981',
      start: 0,
      duration: 8,
      notes: [],
      loopEnabled: false,
      loopStart: 0,
      loopLength: 8,
      contentOffset: 0,
      transpose: 0,
      velocityScale: 1,
      muted: false,
    };

    const populatedHtml = renderToStaticMarkup(
      React.createElement(AutomationEditorPanel, {
        tracks: [track],
        activeTrackIndex: 0,
        clips: [clip],
        automationFollow: true,
        onTrackUpdate: vi.fn(),
        onClipsChange: vi.fn(),
      })
    );
    expect(populatedHtml).toContain('NeuroMod Automation');

    // Structural guard: ensure no React hook appears after the component early-return guard
    const panelPath = path.resolve(__dirname, '../components/AutomationEditorPanel.tsx');
    const source = fs.readFileSync(panelPath, 'utf8');
    const earlyIdx = source.indexOf('if (!activeTrack) {');
    expect(earlyIdx).toBeGreaterThan(-1);
    const tail = source.slice(earlyIdx);
    expect(tail).not.toMatch(/\buse(State|Effect|Memo|Callback|Ref|Id)\s*\(/);
  });

  it('6. ModulationMatrixTab stabilizes onLog via ref and keeps mount-only matrix fetch deps=[]', () => {
    const getModMatrixSpy = vi
      .spyOn(JuceBridge.getInstance(), 'getModMatrixState')
      .mockResolvedValue([]);

    const logA = vi.fn();
    const logB = vi.fn();

    const htmlA = renderToStaticMarkup(React.createElement(ModulationMatrixTab, { onLog: logA }));
    const htmlB = renderToStaticMarkup(React.createElement(ModulationMatrixTab, { onLog: logB }));
    expect(htmlA).toContain('64-SLOT DYNAMIC MODULATION MATRIX');
    expect(htmlB).toContain('64-SLOT DYNAMIC MODULATION MATRIX');
    expect(getModMatrixSpy).toHaveBeenCalledTimes(0);

    // Structural guard: verify onLogRef pattern and mount-only [] dependency array on getModMatrixState effect
    const modPath = path.resolve(__dirname, '../components/ModulationMatrixTab.tsx');
    const modSource = fs.readFileSync(modPath, 'utf8');
    expect(modSource).toContain('onLogRef.current = onLog');
    const effectMatch = modSource.match(/getModMatrixState\(\)[\s\S]*?\},\s*\[(.*?)\]\);/);
    expect(effectMatch).not.toBeNull();
    expect(effectMatch?.[1].trim()).toBe('');
  });
});
