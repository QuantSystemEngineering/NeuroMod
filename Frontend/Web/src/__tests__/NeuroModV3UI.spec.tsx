import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TracktionEngineDeck } from '../components/TracktionEngineDeck';
import { LiveLooperPanel } from '../components/LiveLooperPanel';
import {
  ChannelEqThumbnail,
  DEFAULT_CHANNEL_EQ,
  LOGIC_EQ_PRESETS,
  evaluateEqResponseDb,
} from '../components/ChannelEqThumbnail';
import { WorkingSetTray, type WorkingSetItem } from '../components/WorkingSetTray';
import { MagentaAiPanel } from '../components/MagentaAiPanel';
import { TrackPluginChainStrip } from '../components/TrackPluginChainStrip';
import { CommandPaletteModal } from '../components/CommandPaletteModal';
import { LeftTrackInspector } from '../components/LeftTrackInspector';
import { JuceBridge } from '../services/JuceBridge';

describe('NeuroMod v3 UI & Bridge Verification Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. TracktionEngineDeck (te::Edit Mirror)', () => {
    it('renders preview mode with all 8 default DNB tracks and transport controls', () => {
      const html = renderToStaticMarkup(React.createElement(TracktionEngineDeck));

      expect(html).toContain('Tracktion Engine te::Edit Mirror');
      expect(html).toContain('PREVIEW MODE');
      expect(html).toContain('Play TE');
      expect(html).toContain('Rec');
      expect(html).toContain('Audio I/O');
      expect(html).toContain('Bounce WAV');
      expect(html).toContain('Undo');
      expect(html).toContain('Redo');
      expect(html).toContain('Open .tracktionedit');
      expect(html).toContain('Save .tracktionedit');
      expect(html).toContain('Test Bench');
      expect(html).toContain('TIMELINE');
      expect(html).toContain('+ Track');

      // All 8 default DNB tracks
      for (const name of ['Kick', 'Snare', 'Breaks', 'SubLock 808', 'NeuroReese', 'Liquid Pads', 'Tech Leads', 'Audio 1']) {
        expect(html).toContain(name);
      }
    });

    it('includes NeuroMod custom synths, Tracktion FX, and Airwindows FX in plugin catalog', () => {
      const html = renderToStaticMarkup(React.createElement(TracktionEngineDeck));
      expect(html).toContain('neuromod_sublock808');
      expect(html).toContain('neuromod_neuroreese');
      expect(html).toContain('neuromod_liquidverve');
      expect(html).toContain('neuromod_drumsampler');
      expect(html).toContain('neuromod_livelooper');
      expect(html).toContain('4bandeq');
      expect(html).toContain('airwindows_totape6');
      expect(html).toContain('airwindows_galactic');
    });

    it('exposes all required Tracktion v3 RPC methods on JuceBridge', () => {
      const jb = JuceBridge.getInstance();
      const requiredMethods = [
        'getTracktionEditSnapshot',
        'addTracktionAudioTrack',
        'freezeTrack',
        'setTracktionTrackMute',
        'setTracktionTrackSolo',
        'setTracktionTrackPan',
        'addTracktionFx',
        'toggleTracktionPluginBypass',
        'removeTracktionPlugin',
        'openTracktionPluginWindow',
        'browseAndLoadTracktionVst3',
        'openTracktionAudioSettings',
        'tracktionRecord',
        'renderTracktionMasterWav',
        'setTracktionClipWarp',
        'browseAndImportTracktionAudio',
        'tracktionUndo',
        'tracktionRedo',
        'saveTracktionEdit',
        'loadTracktionEdit',
        'renameTracktionTrack',
        'setTracktionPlayhead',
        'getTracktionPluginParams',
        'setTracktionPluginParam',
        'moveTracktionPlugin',
        'deleteTracktionClip',
      ] as const;

      for (const method of requiredMethods) {
        expect(typeof jb[method]).toBe('function');
      }
    });
  });

  describe('2. LiveLooperPanel (8-Slot Stereo Looper & Retro-Grab)', () => {
    it('renders 8 loop slots, 30s history badge, Chromatic mode, RND ALL, and Retro-Grab bar buttons', () => {
      const html = renderToStaticMarkup(React.createElement(LiveLooperPanel));
      expect(html).toContain('8-Slot Stereo Live Looper');
      expect(html).toContain('30s History Active');
      expect(html).toContain('Loop Mode');
      expect(html).toContain('RND ALL');
      expect(html).toContain('EMPTY');

      // Retro-Grab bar options
      for (const bars of ['1 Bar', '2 Bars', '4 Bars', '8 Bars']) {
        expect(html).toContain(bars);
      }
    });

    it('exposes looper RPC methods on JuceBridge', () => {
      const jb = JuceBridge.getInstance();
      expect(typeof jb.looperGetState).toBe('function');
      expect(typeof jb.looperSetSlotAction).toBe('function');
      expect(typeof jb.looperSetSlotVolume).toBe('function');
      expect(typeof jb.looperRetroGrab).toBe('function');
      expect(typeof jb.looperBounceToTrack).toBe('function');
    });
  });

  describe('3. ChannelEqThumbnail & DSP Curve Evaluation', () => {
    it('returns 0 dB for flat or bypassed EQ', () => {
      expect(evaluateEqResponseDb(DEFAULT_CHANNEL_EQ, 1000)).toBeCloseTo(0, 3);
      expect(evaluateEqResponseDb({ ...DEFAULT_CHANNEL_EQ, enabled: false, lowGainDb: 12 }, 80)).toBe(0);
    });

    it('attenuates sub-frequencies when HPF is enabled and boosts/cuts shelves & mid bell accurately', () => {
      const hpfEq = { ...DEFAULT_CHANNEL_EQ, hpfEnabled: true, hpfFreq: 120 };
      expect(evaluateEqResponseDb(hpfEq, 30)).toBeLessThan(-10);

      const midBoostEq = { ...DEFAULT_CHANNEL_EQ, midFreq: 1000, midGainDb: 6, midQ: 1.5 };
      expect(evaluateEqResponseDb(midBoostEq, 1000)).toBeCloseTo(6, 1);

      const clampedEq = { ...DEFAULT_CHANNEL_EQ, lowGainDb: 18, midFreq: 100, midGainDb: 18 };
      expect(evaluateEqResponseDb(clampedEq, 60)).toBeLessThanOrEqual(18);
    });

    it('validates all LOGIC_EQ_PRESETS and renders ChannelEqThumbnail', () => {
      expect(Object.keys(LOGIC_EQ_PRESETS)).toEqual(
        expect.arrayContaining(['Flat', 'Sub Clean', 'Kick Punch', 'Reese Scoop', 'Air Shelf'])
      );
      const html = renderToStaticMarkup(
        React.createElement(ChannelEqThumbnail, {
          eq: DEFAULT_CHANNEL_EQ,
          onClick: () => {},
        })
      );
      expect(html).toContain('canvas');
    });
  });

  describe('4. WorkingSetTray (jucyaudio Shortlist Crate)', () => {
    const sampleItems: WorkingSetItem[] = [
      { id: 'w1', name: 'Amen_174_Raw.wav', category: 'break', bpm: 174, rating: 5 },
      { id: 'w2', name: 'Reese_Neuro_F1.wav', category: 'bass', bpm: 174, rating: 3 },
    ];

    it('renders empty state when no items are pinned', () => {
      const html = renderToStaticMarkup(
        React.createElement(WorkingSetTray, {
          items: [],
          onAudition: () => {},
          onRate: () => {},
          onRemove: () => {},
          onCommitToTrack: () => {},
        })
      );
      expect(html).toContain('Working Set Crate (0)');
      expect(html).toContain('Pin candidate breaks or samples here');
    });

    it('renders populated crate with BPM, star filters, and + Track action', () => {
      const html = renderToStaticMarkup(
        React.createElement(WorkingSetTray, {
          items: sampleItems,
          onAudition: () => {},
          onRate: () => {},
          onRemove: () => {},
          onCommitToTrack: () => {},
        })
      );
      expect(html).toContain('Working Set Crate (2)');
      expect(html).toContain('Amen_174_Raw.wav');
      expect(html).toContain('174 BPM');
      expect(html).toContain('+ Track');
      expect(html).toContain('4★+');
    });
  });

  describe('5. MagentaAiPanel & TrackPluginChainStrip Smoke Render', () => {
    it('renders MagentaAiPanel without throwing', () => {
      const html = renderToStaticMarkup(
        React.createElement(MagentaAiPanel, {
          bpm: 174,
        })
      );
      expect(html.length).toBeGreaterThan(50);
    });

    it('renders TrackPluginChainStrip without throwing', () => {
      const html = renderToStaticMarkup(
        React.createElement(TrackPluginChainStrip, {
          trackIndex: 0,
          slots: [{ trackIndex: 0, slotIndex: 0, name: 'Pro-Q 3', bypassed: false }],
          onAddPlugin: () => {},
          onOpenEditor: () => {},
          onToggleBypass: () => {},
          onRemovePlugin: () => {},
        })
      );
      expect(html).toContain('Pro-Q 3');
    });

    it('renders CommandPaletteModal and LeftTrackInspector', () => {
      const paletteHtml = renderToStaticMarkup(
        React.createElement(CommandPaletteModal, {
          isOpen: true,
          actions: [{ id: 'a1', label: 'Export Multi-Track Stems', category: 'Export', run: () => {} }],
          onClose: () => {},
        })
      );
      expect(paletteHtml).toContain('Export Multi-Track Stems');

      const inspectorHtml = renderToStaticMarkup(
        React.createElement(LeftTrackInspector, {
          track: { index: 3, id: 't3', name: 'SubLock 808', volume: 1.0, pan: 0, muted: false, solo: false },
          onVolumeChange: () => {},
          onPanChange: () => {},
          onToggleMute: () => {},
          onToggleSolo: () => {},
          onOpenVstLoader: () => {},
          onClose: () => {},
        })
      );
      expect(inspectorHtml).toContain('SubLock 808');
      expect(inspectorHtml).toContain('Aux Sends');
      expect(inspectorHtml).toContain('Channel EQ');
    });
  });
});
