import { describe, it, expect, beforeEach } from 'vitest';
import {
  adjustPointSymmetricalCurves,
  applySegmentCurve,
  automationFocusBus,
  buildSignalFlowCatalog,
  evaluateAutomationPoints,
  evaluateCompositeAutomationAtBeat,
  formatBeatPosition,
  formatMidiParameterId,
  formatMidiParameterLabel,
  insertAutomationPoint,
  moveSegmentVertically,
  resolveClipLayerLocalBeat,
  scaleAutomationTimeSelection,
  simplifyAutomationPoints,
  splitAutomationAtSelection,
  transformAutomationInRange,
} from '../core/AutomationEngine';
import { AutomationLane, AutomationPoint, ClipAutomationLayer } from '../types/AutomationTypes';
import { JuceBridge } from '../services/JuceBridge';
import { projectManager } from '../services/ProjectManagerService';

describe('NeuroMod Automation System', () => {
  beforeEach(() => {
    automationFocusBus.restoreAutomationControl();
    automationFocusBus.handleTransportStopped();
    automationFocusBus.setRecordingMode('latch');
    automationFocusBus.setTrackPinned('t1', false);
  });

  it('evaluates linear, logarithmic, and exponential segment curve tensions accurately', () => {
    const ptsLinear: AutomationPoint[] = [
      { id: 'a', time: 0, value: 0, curve: 0 },
      { id: 'b', time: 4, value: 1, curve: 0 },
    ];
    expect(evaluateAutomationPoints(ptsLinear, 2, 0.5)).toBeCloseTo(0.5, 4);
    expect(evaluateAutomationPoints(ptsLinear, -1, 0.5)).toBeCloseTo(0, 4);
    expect(evaluateAutomationPoints(ptsLinear, 8, 0.5)).toBeCloseTo(1, 4);

    // Positive curve tension rises quickly in the first half (logarithmic)
    const logVal = applySegmentCurve(0.5, 0.75);
    expect(logVal).toBeGreaterThan(0.75);

    // Negative curve tension stays low longer before rising sharply (exponential)
    const expVal = applySegmentCurve(0.5, -0.75);
    expect(expVal).toBeLessThan(0.25);
  });

  it('evaluates composite Absolute -> Additive -> Multiplicative hierarchy in order', () => {
    const trackLane: AutomationLane = {
      parameter: 'reese_cutoff',
      enabled: true,
      points: [
        { time: 0, value: 0.6, curve: 0 },
        { time: 8, value: 0.6, curve: 0 },
      ],
    };

    const clipLayers: ClipAutomationLayer[] = [
      {
        id: 'abs_1',
        parameter: 'reese_cutoff',
        operator: 'absolute',
        points: [{ time: 0, value: 0.4, curve: 0 }, { time: 4, value: 0.4, curve: 0 }],
      },
      {
        id: 'add_1',
        parameter: 'reese_cutoff',
        operator: 'additive',
        points: [{ time: 0, value: 0.25, curve: 0 }, { time: 4, value: 0.25, curve: 0 }],
      },
      {
        id: 'mult_1',
        parameter: 'reese_cutoff',
        operator: 'multiplicative',
        points: [{ time: 0, value: 0.5, curve: 0 }, { time: 4, value: 0.5, curve: 0 }],
      },
    ];

    const res = evaluateCompositeAutomationAtBeat({
      trackLane,
      activeClips: [
        {
          id: 'clip_1',
          trackId: 't1',
          startBeat: 4,
          endBeat: 8,
          contentOffset: 0,
          automationLayers: clipLayers,
        },
      ],
      parameter: 'reese_cutoff',
      beat: 5,
      manualBaseValue: 0.8,
    });

    // Clip Abs sets baseline to 0.4 -> Additive adds +0.25 -> 0.65 -> Multiplicative scales by 0.5 -> 0.325
    expect(res.baseline).toBeCloseTo(0.4, 4);
    expect(res.effective).toBeCloseTo(0.325, 4);
    expect(res.hasClipModulation).toBe(true);
    expect(res.isAutomated).toBe(true);

    // Outside the clip window, track lane governs directly
    const outsideRes = evaluateCompositeAutomationAtBeat({
      trackLane,
      activeClips: [
        {
          id: 'clip_1',
          trackId: 't1',
          startBeat: 4,
          endBeat: 8,
          contentOffset: 0,
          automationLayers: clipLayers,
        },
      ],
      parameter: 'reese_cutoff',
      beat: 1,
      manualBaseValue: 0.8,
    });
    expect(outsideRes.baseline).toBeCloseTo(0.6, 4);
    expect(outsideRes.effective).toBeCloseTo(0.6, 4);
  });

  it('supports Free Running offsets and polymetric Custom Loop bounds inside clips', () => {
    const localBeat = resolveClipLayerLocalBeat(7, 2, {
      freeRunning: true,
      startOffset: 0.5,
      customLoop: true,
      loopStart: 1,
      loopLength: 5,
    });
    // rawBeat = 7 + 0.5 = 7.5; wrapped in [1, 6): 1 + ((7.5 - 1) % 5) = 2.5
    expect(localBeat).toBeCloseTo(2.5, 4);
    expect(formatBeatPosition(0, 4, true)).toBe('1.1.1.00');
    expect(formatBeatPosition(4.5, 4, true)).toBe('2.1.3.00');
  });

  it('performs precise point editing, segment translation, S-shaping, splitting, and time-scaling', () => {
    const base: AutomationPoint[] = [
      { id: '1', time: 0, value: 0.2, curve: 0 },
      { id: '2', time: 4, value: 0.8, curve: 0 },
    ];

    const inserted = insertAutomationPoint(base, 2, undefined, 'absolute', 0.5);
    expect(inserted).toHaveLength(3);
    expect(inserted[1].value).toBeCloseTo(0.5, 4);

    const movedSeg = moveSegmentVertically(inserted, 0, 0.1, 'absolute');
    expect(movedSeg[0].value).toBeCloseTo(0.3, 4);
    expect(movedSeg[1].value).toBeCloseTo(0.6, 4);

    const sCurved = adjustPointSymmetricalCurves(inserted, 1, 0.4);
    expect(sCurved[0].curve).toBeCloseTo(-0.4, 4);
    expect(sCurved[1].curve).toBeCloseTo(0.4, 4);

    const split = splitAutomationAtSelection(base, 1, 3, 'absolute', 0.5);
    expect(split.map((p) => p.time)).toEqual([0, 1, 3, 4]);
    expect(split[1].value).toBeCloseTo(0.35, 4);
    expect(split[2].value).toBeCloseTo(0.65, 4);

    const scaled = scaleAutomationTimeSelection(split, 1, 3, 1, 5);
    expect(scaled.map((p) => p.time)).toEqual([0, 1, 4, 5]);
    expect(scaled[3].value).toBeCloseTo(0.65, 4);
  });

  it('optimizes dense freehand Pen points via RDP and preserves curves across clip moves', () => {
    const dense: AutomationPoint[] = Array.from({ length: 25 }, (_, i) => ({
      time: i * 0.25,
      value: i <= 12 ? i / 24 : 0.5 - (i - 12) / 24,
      curve: 0,
    }));
    const simplified = simplifyAutomationPoints(dense, 0.01);
    expect(simplified.length).toBeLessThan(10);
    expect(simplified[0].time).toBe(0);
    expect(simplified[simplified.length - 1].time).toBe(6);

    const curvedPts: AutomationPoint[] = [
      { id: 'p1', time: 4, value: 0.2, curve: 0.65 },
      { id: 'p2', time: 8, value: 0.9, curve: 0 },
    ];
    const copied = transformAutomationInRange(curvedPts, 4, 8, 12, { copy: true });
    expect(copied.filter((p) => Math.abs(p.time - 12) < 0.01)[0].curve).toBeCloseTo(0.65, 4);
    expect(copied).toHaveLength(4);
  });

  it('builds MIDI lane identifiers and signal-flow ordered parameter catalogs', () => {
    const ccId = formatMidiParameterId({ channel: 3, kind: 'cc', ccNumber: 74 });
    expect(ccId).toBe('midi:ch3:cc:74');
    expect(formatMidiParameterLabel(ccId)).toContain('CC 74');
    expect(formatMidiParameterId({ channel: 1, kind: 'pitch_bend' })).toBe('midi:ch1:pitch_bend');

    const catalog = buildSignalFlowCatalog({
      existingLanes: [{ parameter: 'pan', points: [{ time: 0, value: 0.5 }], favorite: true }],
      hostedPluginParams: [
        {
          trackIndex: 0,
          slotIndex: 0,
          pluginName: 'NeuroSynth VST3',
          paramIndex: 2,
          paramId: 'vst:0:2',
          name: 'Harmonic Fold',
          defaultValue: 0.3,
          currentValue: 0.3,
          isAutomatable: true,
        },
      ],
      midiChannel: 2,
    });

    const categories = catalog.map((c) => c.category);
    expect(categories.indexOf('automated')).toBeLessThan(categories.indexOf('midi'));
    expect(categories.indexOf('midi')).toBeLessThan(categories.indexOf('synth'));
    expect(categories.indexOf('synth')).toBeLessThan(categories.indexOf('vst3'));
    expect(categories.indexOf('vst3')).toBeLessThan(categories.indexOf('mixer'));
  });

  it('handles Parameter Follow, Pin locking, and Manual Override Restore', () => {
    // Parameter Follow updates active parameter unless pinned
    automationFocusBus.notifyParameterTouched({
      trackId: 't1',
      parameter: 'reese_cutoff',
      value: 0.72,
      isAutomated: true,
      isPlaying: true,
    });
    automationFocusBus.notifyParameterReleased('t1', 'reese_cutoff');
    expect(automationFocusBus.getTrackActiveParameter('t1')).toBe('reese_cutoff');
    expect(automationFocusBus.isOverridden('t1', 'reese_cutoff')).toBe(true);
    expect(automationFocusBus.hasAnyOverridden()).toBe(true);

    // Pinning prevents Joker lane from following subsequent touches
    automationFocusBus.setTrackPinned('t1', true);
    automationFocusBus.notifyParameterTouched({
      trackId: 't1',
      parameter: 'volume',
      value: 0.5,
      isAutomated: false,
      isPlaying: false,
    });
    automationFocusBus.notifyParameterReleased('t1', 'volume');
    expect(automationFocusBus.getTrackActiveParameter('t1')).toBe('reese_cutoff');

    automationFocusBus.restoreAutomationControl();
    expect(automationFocusBus.hasAnyOverridden()).toBe(false);
  });

  it('supports Touch, Latch, and Write automation recording modes with stop optimization', () => {
    const recorded: Array<{ param: string; value: number }> = [];
    let optimized = 0;
    const unsubRec = automationFocusBus.onRecordPoint((_, param, value) => recorded.push({ param, value }));
    const unsubOpt = automationFocusBus.onOptimizeLane(() => { optimized++; });

    // Touch mode: records while held, stops recording after release
    automationFocusBus.setRecordingMode('touch');
    automationFocusBus.setRecordingArmed(true);
    automationFocusBus.notifyParameterTouched({ trackId: 't2', parameter: 'pan', value: 0.3, isPlaying: true });
    automationFocusBus.notifyParameterReleased('t2', 'pan');
    const countAfterRelease = recorded.length;
    automationFocusBus.tickRecording('t2');
    expect(recorded.length).toBe(countAfterRelease);

    // Latch mode: keeps writing last touched value after release until stop
    automationFocusBus.setRecordingMode('latch');
    automationFocusBus.notifyParameterTouched({ trackId: 't2', parameter: 'volume', value: 0.88, isPlaying: true });
    automationFocusBus.notifyParameterReleased('t2', 'volume');
    automationFocusBus.tickRecording('t2');
    expect(recorded.length).toBeGreaterThan(countAfterRelease);

    automationFocusBus.handleTransportStopped();
    expect(automationFocusBus.isRecordingArmed()).toBe(false);
    expect(optimized).toBeGreaterThan(0);

    unsubRec();
    unsubOpt();
  });

  it('synchronizes automation payloads with JuceBridge simulation and serializes into .neuromod projects', async () => {
    const bridge = JuceBridge.getInstance();
    const ok = await bridge.syncAutomationToNative({
      trackLanes: [
        { trackIndex: 0, parameter: 'reese_cutoff', enabled: true, points: [{ time: 0, value: 0.4, curve: 0 }] },
      ],
      clipLayers: [],
    });
    expect(ok).toBe(true);

    const proj = projectManager.serializeProject({
      name: 'NeuroMod Auto Test',
      bpm: 174,
      key: 5,
      genre: 'neurofunk',
      tracks: [
        {
          id: 't1',
          name: 'Reese',
          channel: 2,
          color: '#22d3ee',
          instrument: 'mono-bass',
          muted: false,
          solo: false,
          volume: 0.85,
          pan: 0,
          notes: [],
          automation: [{ parameter: 'reese_cutoff', points: [{ time: 0, value: 0.25, curve: 0.4 }], favorite: true }],
        },
      ],
      clips: [{ id: 'c1', start: 0, duration: 4, automationLayers: [] }],
      automationState: { recordingMode: 'touch' },
    });

    const parsed = projectManager.parseProjectJson(JSON.stringify(proj));
    expect(parsed.tracks[0].automation?.[0].favorite).toBe(true);
    expect(parsed.automationState?.recordingMode).toBe('touch');
    expect(parsed.clips).toHaveLength(1);
  });
});
