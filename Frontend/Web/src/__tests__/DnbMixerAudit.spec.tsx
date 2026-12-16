import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DnbMixer } from '../components/DnbMixer';
import { ChannelEqModal, DEFAULT_CHANNEL_EQ } from '../components/ChannelEqThumbnail';
import { VstPluginBrowserModal } from '../components/VstPluginBrowserModal';
import { LeftTrackInspector } from '../components/LeftTrackInspector';
import { WorkingSetTray } from '../components/WorkingSetTray';
import {
  MIME_NEUROMOD_PLUGIN,
  MIME_NEUROMOD_SAMPLE,
  getPluginDragData,
  getSampleDragData,
  setPluginDragData,
  setSampleDragData,
} from '../services/DragDropService';
import { JuceBridge } from '../services/JuceBridge';
import { telemetryService } from '../services/TelemetryService';
import type { MidiTrack } from '../core/MidiEngine';

const sampleTracks: MidiTrack[] = [
  { id: 'trk-kick', name: 'Kick', channel: 10, color: '#ef4444', volume: 0.9, pan: 0, muted: false, solo: false, notes: [] },
  { id: 'trk-sub', name: 'Sub 808', channel: 1, color: '#6366f1', volume: 0.85, pan: 0, muted: false, solo: false, notes: [] },
  { id: 'trk-reese', name: 'Reese Bass', channel: 2, color: '#a855f7', volume: 0.8, pan: 0.25, muted: false, solo: false, notes: [] },
];

describe('DnbMixer Audit, EQ Visualizer & VST Browser Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('DnbMixer renders aligned min-w-0 bipolar pan sliders, MONO button, and AUX send controls', () => {
    const html = renderToStaticMarkup(
      React.createElement(DnbMixer, { tracks: sampleTracks, onTrackUpdate: vi.fn() })
    );

    expect(html).toContain('data-testid="pan-slider-trk-sub"');
    expect(html).toContain('min-w-0');
    expect(html).toContain('data-testid="pan-readout-trk-reese"');
    expect(html).toContain('R25');
    expect(html).toContain('MONO');
    expect(html).toContain('1 CRUSH');
    expect(html).toContain('2 REV');
    expect(html).toContain('3 DLY');
    expect(html).toContain('4 SC');
  });

  it('JuceBridge exposes native mixer RPCs (setTrackPan, setTrackAuxSend, setAuxReturnState, setMasterMonitorMono)', async () => {
    const jb = JuceBridge.getInstance();
    expect(await jb.setTrackPan(3, -0.5)).toBe(true);
    expect(await jb.setTrackAuxSend(3, 1, 0.7)).toBe(true);
    expect(await jb.setTrackPreFader(3, true)).toBe(true);
    expect(await jb.setAuxReturnState(1, 0.85, false, false, 3.8)).toBe(true);
    expect(await jb.setMasterMonitorMono(true)).toBe(true);
  });

  it('TelemetryService stores 8-channel trackPeaks and upsamples 128-sample native waveformL', () => {
    telemetryService.pushFrame({
      peakMasterL: 0.8,
      peakMasterR: 0.75,
      trackPeaks: [0.9, 0.5, 0.4, 0.8, 0.7, 0.3, 0.2, 0.6],
      spectrumBins: new Float32Array(512).fill(0.65),
      waveformL: new Float32Array(128).fill(0.45),
    });

    const frame = telemetryService.getFrame();
    expect(frame.trackPeaks[0]).toBeCloseTo(0.9, 3);
    expect(frame.trackPeaks[7]).toBeCloseTo(0.6, 3);
    expect(frame.waveformL[0]).toBeCloseTo(0.45, 3);
    expect(frame.waveformL[511]).toBeCloseTo(0.45, 3);
  });

  it('ChannelEqModal renders live sound wave toggle and EQ frequency canvas', () => {
    const html = renderToStaticMarkup(
      React.createElement(ChannelEqModal, {
        trackName: 'Reese Bass',
        eq: DEFAULT_CHANNEL_EQ,
        onChange: vi.fn(),
        onClose: vi.fn(),
      })
    );

    expect(html).toContain('Channel EQ — Reese Bass');
    expect(html).toContain('Wave');
    expect(html).toContain('<canvas');
  });

  it('VstPluginBrowserModal renders 4-slot insert rack, accurate format status, and favorites filter', () => {
    const html = renderToStaticMarkup(
      React.createElement(VstPluginBrowserModal, {
        isOpen: true,
        trackIndex: 1,
        trackName: 'Sub 808',
        tracks: sampleTracks.map((t) => ({ id: t.id, name: t.name, channel: t.channel })),
        loadedPlugins: [
          {
            trackIndex: 3,
            slotIndex: 0,
            identifier: 'vst3-serum',
            name: 'SerumFX',
            manufacturer: 'Xfer',
            format: 'VST3',
            isInstrument: false,
            bypassed: false,
          },
        ],
        initialSlotIndex: 0,
        onClose: vi.fn(),
        onPluginLoaded: vi.fn(),
      })
    );

    expect(html).toContain('Insert Rack (8):');
    expect(html).toContain('S1');
    expect(html).toContain('S8');
    expect(html).toContain('SerumFX');
    expect(html).toContain('VST3 &amp; LV2 Active');
    expect(html).toContain('Favs');
  });

  it('LeftTrackInspector renders 4 Aux Sends, Plugin Chain, and Clip Properties (Gain/Warp/Fade)', () => {
    const html = renderToStaticMarkup(
      React.createElement(LeftTrackInspector, {
        track: { index: 1, id: 'trk-sub', name: 'Sub 808', channel: 1, volume: 0.85, pan: 0, muted: false, solo: false },
        selectedClip: { id: 'clip-1', name: 'Amen Loop', gain: 1.0, warp: true, fadeInMs: 5, fadeOutMs: 10 },
        onVolumeChange: vi.fn(),
        onPanChange: vi.fn(),
        onToggleMute: vi.fn(),
        onToggleSolo: vi.fn(),
        onOpenVstLoader: vi.fn(),
        onClose: vi.fn(),
      })
    );

    expect(html).toContain('Aux Sends (1–4)');
    expect(html).toContain('1 CRUSH');
    expect(html).toContain('4 SIDECHAIN');
    expect(html).toContain('Plugin Chain');
    expect(html).toContain('Clip Properties');
    expect(html).toContain('Warp ON');
    expect(html).toContain('Amen Loop');
  });

  it('DragDropService round-trips unified sample and plugin payloads & WorkingSetTray renders draggable items', () => {
    const store = new Map<string, string>();
    const mockDt = {
      effectAllowed: 'none',
      setData: (type: string, val: string) => store.set(type, val),
      getData: (type: string) => store.get(type) ?? '',
    } as unknown as DataTransfer;

    setSampleDragData(mockDt, { id: 's1', name: 'Amen.wav', filePath: 'C:/Amen.wav', bpm: 174 });
    expect(store.has(MIME_NEUROMOD_SAMPLE)).toBe(true);
    expect(getSampleDragData(mockDt)?.name).toBe('Amen.wav');

    setPluginDragData(mockDt, { identifier: 'vst3-proq', name: 'Pro-Q 3', format: 'VST3' });
    expect(store.has(MIME_NEUROMOD_PLUGIN)).toBe(true);
    expect(getPluginDragData(mockDt)?.identifier).toBe('vst3-proq');

    const trayHtml = renderToStaticMarkup(
      React.createElement(WorkingSetTray, {
        items: [{ id: 'w1', name: 'Think Break', category: 'break', bpm: 172, rating: 5 }],
        onAudition: vi.fn(),
        onRate: vi.fn(),
        onRemove: vi.fn(),
        onCommitToTrack: vi.fn(),
      })
    );
    expect(trayHtml).toContain('draggable="true"');
  });
});
