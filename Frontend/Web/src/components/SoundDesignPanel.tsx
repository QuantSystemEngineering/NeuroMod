import React, { useState, useEffect, useRef } from 'react';
import { soundSynthesizer, SynthParameters, WavetablePreset } from '../audio/DnbSoundSynthesizer';
import { JuceBridge } from '../services/JuceBridge';
import { automationFocusBus, clamp01 } from '../core/AutomationEngine';
import { AutomationLane } from '../types/AutomationTypes';
import { MidiLearnable } from './controls/MidiLearnable';
import { StudioSlider } from './controls/StudioSlider';
import { SUB808_PARAM_SCHEMA, LIQUID_VERVE_PARAM_SCHEMA } from '../types/InstrumentParamSchema';

interface SoundDesignPanelProps {
  onLog: (msg: string, type?: 'info' | 'error' | 'success') => void;
  activeTrackId?: string;
  activeTrackAutomation?: AutomationLane[];
  isPlaying?: boolean;
}

type InstrumentTab = 'reese' | 'sub808' | 'verve' | 'drums' | 'breakslicer';

interface SliceMicroState {
  startOffsetSamples: number;
  ampDecayMs: number;
  tuneSemitones: number;
  pitchEnvAmount: number;
  gain: number;
  pan: number;
  isReverse: boolean;
}

const DEFAULT_SLICE_STATE: SliceMicroState = {
  startOffsetSamples: 0,
  ampDecayMs: 0,
  tuneSemitones: 0,
  pitchEnvAmount: 0,
  gain: 1.0,
  pan: 0.0,
  isReverse: false,
};

/**
 * UX-P7-001: Unified Native Built-In Instrument Rack
 * Full controls & native APVTS/RPC wiring for all 5 C++ JUCE instruments:
 *  1. NeuroReeseVoice (Ch 2)
 *  2. SubLock808Voice (Ch 1)
 *  3. LiquidVerveVoice (Ch 3/4)
 *  4. DrumSamplerVoice (Ch 10/11)
 *  5. BreakSlicerPro / SpectralBreakSlicer (Ch 12 — GDAW-003 Micro-Editor + GDAW-004 Akai S950/S3000XL)
 */
export const SoundDesignPanel: React.FC<SoundDesignPanelProps> = ({
  onLog,
  activeTrackId = 'synth_rack',
  activeTrackAutomation = [],
  isPlaying = false,
}) => {
  const [activeInstrument, setActiveInstrument] = useState<InstrumentTab>('reese');
  const [params, setParams] = useState<SynthParameters>(soundSynthesizer.getParameters());
  const [activeOctave, setActiveOctave] = useState<number>(2);
  const [, setBusTick] = useState<number>(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // NeuroReese extended native APVTS controls
  const [reeseDrive, setReeseDrive] = useState<number>(2.4);
  const [reeseSpread, setReeseSpread] = useState<number>(0.75);
  const [reeseSubMix, setReeseSubMix] = useState<number>(0.5);

  // SubLock 808 native APVTS state (Ch 1)
  const [subTune, setSubTune] = useState<number>(0);
  const [subPitchDecay, setSubPitchDecay] = useState<number>(0.08);
  const [subPunchSemi, setSubPunchSemi] = useState<number>(24);
  const [subDrive, setSubDrive] = useState<number>(0.25);
  const [subGlide, setSubGlide] = useState<number>(0.04);
  const [subLevel, setSubLevel] = useState<number>(1.0);

  // LiquidVerve native APVTS state (Ch 3/4)
  const [verveWtPos, setVerveWtPos] = useState<number>(0.35);
  const [verveCutoff, setVerveCutoff] = useState<number>(2200);
  const [verveResonance, setVerveResonance] = useState<number>(2.0);
  const [verveWarp, setVerveWarp] = useState<number>(0.15);
  const [verveLfoRate, setVerveLfoRate] = useState<number>(0.8);
  const [verveLfoDepth, setVerveLfoDepth] = useState<number>(0.45);
  const [verveAttack, setVerveAttack] = useState<number>(0.08);
  const [verveRelease, setVerveRelease] = useState<number>(0.45);

  // DrumSampler native macro state (Ch 10/11)
  const [drumTuneSemi, setDrumTuneSemi] = useState<number>(0);
  const [drumCrushDrive, setDrumCrushDrive] = useState<number>(0.55);

  // BreakSlicer Pro (Ch 12 — GDAW-003/004) state
  const [selectedSlice, setSelectedSlice] = useState<number>(0);
  const [sliceStates, setSliceStates] = useState<SliceMicroState[]>(() =>
    Array.from({ length: 16 }, () => ({ ...DEFAULT_SLICE_STATE }))
  );
  const [camoHpfHz, setCamoHpfHz] = useState<number>(125);
  const [camoMonoFold, setCamoMonoFold] = useState<number>(0.85);
  const [vintageMode, setVintageMode] = useState<0 | 1 | 2>(1); // 0=Bypass, 1=S950, 2=S3000XL
  const [vintageRateHz, setVintageRateHz] = useState<number>(22050);
  const [vintageCutoffHz, setVintageCutoffHz] = useState<number>(9800);
  const [vintageRes, setVintageRes] = useState<number>(0.35);

  useEffect(() => {
    return automationFocusBus.subscribe(() => setBusTick((v) => v + 1));
  }, []);

  // Animation frame loop for oscilloscope visualizer (Reese tab)
  useEffect(() => {
    if (activeInstrument !== 'reese') return;
    let animId: number;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const render = () => {
      // PERF-P11-002: Skip canvas redraws when tab/window is backgrounded
      if (typeof document !== 'undefined' && document.hidden) {
        animId = requestAnimationFrame(render);
        return;
      }
      const data = soundSynthesizer.getWaveformData();
      ctx.fillStyle = '#050408';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.lineWidth = 2;
      ctx.strokeStyle = params.mode === 'fm' ? '#a855f7' : '#10b981';
      ctx.shadowColor = params.mode === 'fm' ? '#9333ea' : '#059669';
      ctx.shadowBlur = 8;

      ctx.beginPath();
      const sliceWidth = canvas.width / data.length;
      let x = 0;

      for (let i = 0; i < data.length; i++) {
        const v = (data[i] + 1) / 2;
        const y = v * canvas.height;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += sliceWidth;
      }

      ctx.lineTo(canvas.width, canvas.height / 2);
      ctx.stroke();

      animId = requestAnimationFrame(render);
    };

    render();
    return () => cancelAnimationFrame(animId);
  }, [params.mode, activeInstrument]);

  const isParamAutomated = (nativeKey: string) =>
    activeTrackAutomation.some((l) => l.parameter === nativeKey && l.points.length > 0 && l.enabled !== false);

  const renderAutoDot = (nativeKey: string) => {
    const automated = isParamAutomated(nativeKey);
    const overridden = automationFocusBus.isOverridden(activeTrackId, nativeKey);
    if (!automated && !overridden) return null;
    return (
      <span
        className={`inline-block w-1.5 h-1.5 rounded-full ml-1.5 align-middle ${
          overridden ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-cyan-400 shadow-[0_0_6px_#22d3ee]'
        }`}
        title={overridden ? 'Automation Overridden (Click Restore in header)' : 'Automated Parameter'}
      />
    );
  };

  const setNativeParam = (nativeKey: string, normVal: number) => {
    const clamped = clamp01(normVal);
    automationFocusBus.notifyParameterTouched({
      trackId: activeTrackId,
      parameter: nativeKey,
      value: clamped,
      isAutomated: isParamAutomated(nativeKey),
      isPlaying,
    });
    void JuceBridge.getInstance().setParameter(nativeKey, clamped);
  };

  const updateParam = (key: keyof SynthParameters, val: unknown) => {
    const updated = { ...params, [key]: val } as SynthParameters;
    setParams(updated);
    soundSynthesizer.setParameters({ [key]: val } as Partial<SynthParameters>);

    const nativeParamMap: Partial<Record<keyof SynthParameters, string>> = {
      filterCutoff: 'reese_cutoff',
      filterResonance: 'reese_res',
      morphPosition: 'reese_morph',
      unisonDetune: 'reese_detune',
      attack: 'reese_attack',
      decay: 'reese_decay',
      sustain: 'reese_sustain',
      release: 'reese_release',
    };

    const nativeKey = nativeParamMap[key];
    if (nativeKey && typeof val === 'number') {
      const normalizeMap: Record<string, number> = {
        reese_cutoff: clamp01((val - 60) / (12000 - 60)),
        reese_res: clamp01((val - 0.5) / 14.5),
        reese_morph: clamp01(val),
        reese_detune: clamp01(val / 50),
        reese_release: clamp01((val - 0.05) / 1.45),
      };
      setNativeParam(nativeKey, normalizeMap[nativeKey] ?? clamp01(val));
    }
  };

  const triggerAudition = (channel: number, midiPitch: number, label: string, durationMs: number = 350) => {
    const bridge = JuceBridge.getInstance();
    void bridge.triggerNativeNote(channel, midiPitch, 0.9);
    setTimeout(() => {
      void bridge.triggerNativeNoteOff(channel, midiPitch);
    }, durationMs);
    onLog(`🔊 ${label} Triggered: Ch ${channel} MIDI ${midiPitch}`);
  };

  const handleTestNote = (noteLetter: string) => {
    const fullNote = `${noteLetter}${activeOctave}`;
    soundSynthesizer.triggerPreviewNote(fullNote, '8n', 0.9);
    const semitoneMap: Record<string, number> = {
      C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5,
      'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11,
    };
    const midiPitch = (activeOctave + 1) * 12 + (semitoneMap[noteLetter] ?? 0);
    triggerAudition(2, midiPitch, `NeuroReese (${fullNote})`);
  };

  const currentSlice = sliceStates[selectedSlice] ?? DEFAULT_SLICE_STATE;

  const updateSlice = (updates: Partial<SliceMicroState>) => {
    const nextSlice = { ...currentSlice, ...updates };
    setSliceStates((prev) => {
      const copy = [...prev];
      copy[selectedSlice] = nextSlice;
      return copy;
    });
    const bridge = JuceBridge.getInstance();
    void bridge.setBreakSliceParams(
      selectedSlice,
      nextSlice.isReverse,
      nextSlice.pitchEnvAmount,
      0.035,
      nextSlice.gain,
      nextSlice.pan
    );
    void bridge.setBreakSliceMicroEdit(
      selectedSlice,
      nextSlice.startOffsetSamples,
      nextSlice.ampDecayMs / 1000,
      nextSlice.tuneSemitones
    );
  };

  const updateCamouflage = (hpf: number, mono: number) => {
    setCamoHpfHz(hpf);
    setCamoMonoFold(mono);
    void JuceBridge.getInstance().setBreakCamouflageParams(hpf, mono);
  };

  const updateVintage = (mode: 0 | 1 | 2, rate: number, cutoff: number, res: number) => {
    setVintageMode(mode);
    setVintageRateHz(rate);
    setVintageCutoffHz(cutoff);
    setVintageRes(res);
    void JuceBridge.getInstance().setVintageSamplerMode(mode, rate, cutoff, res);
  };

  const INSTRUMENT_TABS: Array<{ id: InstrumentTab; label: string; ch: string; accent: string }> = [
    { id: 'reese', label: '🔊 NeuroReese', ch: 'Ch 2', accent: 'emerald' },
    { id: 'sub808', label: '🌊 SubLock 808', ch: 'Ch 1', accent: 'blue' },
    { id: 'verve', label: '🌌 LiquidVerve', ch: 'Ch 3/4', accent: 'purple' },
    { id: 'drums', label: '🥁 DrumSampler', ch: 'Ch 10/11', accent: 'amber' },
    { id: 'breakslicer', label: '🔪 BreakSlicer Pro', ch: 'Ch 12', accent: 'rose' },
  ];

  const SIGNAL_FLOW: Record<InstrumentTab, string> = {
    reese: 'Multi-Saw Unison → 3-Band Crossover → 4× Wavefolder Drive → 2D Vowel Formant → Bus 5 (Reese)',
    sub808: 'Phase-Locked Pure Sine → Transient Pitch Punch → Harmonic Drive → Kick Sidechain Duck → Bus 4 (Sub)',
    verve: '8-Voice Poly Wavetable → Phase Warp → Moog 24dB Ladder Filter → Stereo Chorus → Bus 6/7 (Pads)',
    drums: 'Zero-Copy Drum Pool → Discrete Kick/Snare Routing → AUX 1 Mackie Overdrive → Bus 1/2',
    breakslicer: '16-Slice Zero-Cross Chop → Micro-Decay/Pitch → Phase Camouflage HPF → Akai S950/S3000 → Bus 3',
  };

  const applyStarterPatch = (patch: 'sd-amen' | 'deep-sub' | 'noir-pad' | 'neuro-reese') => {
    if (patch === 'sd-amen') {
      setActiveInstrument('breakslicer');
      updateCamouflage(130, 0.9);
      updateVintage(1, 22050, 9500, 0.35);
      updateSlice({ startOffsetSamples: 0, ampDecayMs: 140, tuneSemitones: 3.5, isReverse: false, gain: 1.1 });
      onLog('🔪 Loaded Living Patch: Source Direct Amen S950 (12-bit 22kHz + 130Hz Camouflage)', 'success');
    } else if (patch === 'deep-sub') {
      setActiveInstrument('sub808');
      setSubTune(0); setSubPunchSemi(18); setSubPitchDecay(0.065); setSubDrive(0.18); setSubGlide(0.05); setSubLevel(1.0);
      setNativeParam('sub808_punch', 18 / 48);
      setNativeParam('sub808_drive', 0.18);
      setNativeParam('sub808_glide', 0.05 / 0.4);
      onLog('🌊 Loaded Living Patch: 45Hz Phase-Locked SubLock 808', 'success');
    } else if (patch === 'noir-pad') {
      setActiveInstrument('verve');
      setVerveCutoff(1650); setVerveResonance(2.8); setVerveLfoRate(0.45); setVerveLfoDepth(0.65); setVerveAttack(0.42); setVerveRelease(1.65);
      setNativeParam('verve_cutoff', (1650 - 120) / 13880);
      setNativeParam('verve_attack', 0.42 / 1.5);
      setNativeParam('verve_release', 1.65 / 3.0);
      onLog('🌌 Loaded Living Patch: Noir Sci-Fi Dystopian Pad (JV-1080 / Orbit style)', 'success');
    } else {
      setActiveInstrument('reese');
      updateParam('filterCutoff', 1400);
      updateParam('filterResonance', 5.5);
      updateParam('morphPosition', 0.62);
      setReeseDrive(5.2);
      setNativeParam('reese_drive', (5.2 - 1) / 9);
      onLog('🔊 Loaded Living Patch: Talking Neuro Reese (4× Drive + Formant Morph)', 'success');
    }
  };

  return (
    <div className="bg-[#09080e]/95 border border-emerald-900/40 rounded-xl p-4 shadow-2xl backdrop-blur-md space-y-3.5">
      {/* Unified Built-In Instrument Rack Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-900/30 pb-3">
        <div className="flex items-center space-x-2.5">
          <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_#10b981] animate-pulse" />
          <div>
            <h2 className="text-sm font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-cyan-300 to-purple-300 uppercase">
              NEUROMOD NATIVE INSTRUMENT RACK (5 C++ ENGINES)
            </h2>
            <p className="text-[10px] text-gray-400 font-mono">
              Zero-Alloc JUCE 8 DSP • Real-Time APVTS Automation • Source Direct Hardware Craft
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 bg-black/60 p-1 rounded-lg border border-gray-800">
          {INSTRUMENT_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveInstrument(tab.id)}
              className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold transition-all ${
                activeInstrument === tab.id
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/60 shadow-[0_0_10px_rgba(16,185,129,0.25)]'
                  : 'text-gray-400 hover:text-white border border-transparent'
              }`}
            >
              {tab.label} <span className="text-[9px] opacity-60">({tab.ch})</span>
            </button>
          ))}
        </div>
      </div>

      {/* UX-P10-004: Live Signal-Flow Breadcrumb & 1-Click Living Starter Patches */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#0d101b] border border-slate-800/90 text-[11px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[10px] font-mono font-bold uppercase text-cyan-400 flex-shrink-0">Signal Flow:</span>
          <span className="text-slate-300 font-mono text-[10px] truncate">{SIGNAL_FLOW[activeInstrument]}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[10px] text-slate-500 mr-1">Starter Patches:</span>
          <button type="button" onClick={() => applyStarterPatch('neuro-reese')} className="px-2 py-0.5 rounded bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-500/30 text-emerald-200 text-[10px] font-semibold">
            Talking Reese
          </button>
          <button type="button" onClick={() => applyStarterPatch('deep-sub')} className="px-2 py-0.5 rounded bg-blue-950/60 hover:bg-blue-900/70 border border-blue-500/30 text-blue-200 text-[10px] font-semibold">
            45Hz SubLock
          </button>
          <button type="button" onClick={() => applyStarterPatch('noir-pad')} className="px-2 py-0.5 rounded bg-purple-950/60 hover:bg-purple-900/70 border border-purple-500/30 text-purple-200 text-[10px] font-semibold">
            Noir Sci-Fi Pad
          </button>
          <button type="button" onClick={() => applyStarterPatch('sd-amen')} className="px-2 py-0.5 rounded bg-amber-950/60 hover:bg-amber-900/70 border border-amber-500/30 text-amber-200 text-[10px] font-semibold">
            Source Direct S950
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: NEUROREESE VOICE (Ch 2)                                      */}
      {/* =================================================================== */}
      {activeInstrument === 'reese' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-emerald-300 font-bold">
              NeuroReeseVoice • 3-Band Crossover + 4x Oversampled Wavefolder + 2D Formant
            </span>
            <div className="flex items-center space-x-2 bg-black/60 p-1 rounded-lg border border-purple-900/40">
              <button
                onClick={() => updateParam('mode', 'wavetable')}
                className={`px-2.5 py-0.5 rounded text-[11px] font-bold font-mono ${
                  params.mode === 'wavetable' ? 'bg-emerald-600 text-black' : 'text-gray-400'
                }`}
              >
                🌊 Morph Wavetable
              </button>
              <button
                onClick={() => updateParam('mode', 'fm')}
                className={`px-2.5 py-0.5 rounded text-[11px] font-bold font-mono ${
                  params.mode === 'fm' ? 'bg-purple-600 text-white' : 'text-gray-400'
                }`}
              >
                ⚡ 4-Op FM
              </button>
            </div>
          </div>

          <div className="bg-black/80 rounded-lg p-2 border border-gray-800 shadow-inner flex flex-col items-center">
            <canvas ref={canvasRef} width={600} height={80} className="w-full h-20 rounded bg-[#050408]" />
            <div className="flex justify-between w-full text-[10px] text-gray-500 font-mono pt-1 px-1">
              <span>OSCILLOSCOPE TELEMETRY</span>
              <span>{params.mode === 'wavetable' ? `WT: ${params.wavetableType}` : `FM RATIO: ${params.fmHarmonicity}x`}</span>
              <span>CUTOFF: {Math.round(params.filterCutoff)} Hz</span>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">Wavetable Preset</span>
              <select
                value={params.wavetableType}
                onChange={(e) => updateParam('wavetableType', e.target.value as WavetablePreset)}
                className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-emerald-300"
              >
                <option value="DigitalReese">Digital Reese (Sub-Saw)</option>
                <option value="SubHarmonics">Sub Harmonics</option>
                <option value="VowelAeiou">Vowel Formant (Neuro)</option>
                <option value="AggressiveSaw">Aggressive Saw</option>
                <option value="PureSine">Pure 40Hz Sine</option>
              </select>
            </div>

            <StudioSlider
              label="Cutoff"
              value={params.filterCutoff}
              min={60}
              max={12000}
              step={20}
              defaultValue={1800}
              unit="Hz"
              accent="emerald"
              midiTargetId="inst_reese_cutoff"
              midiModule="Instruments"
              badge={renderAutoDot('reese_cutoff')}
              hint="Primary NeuroReese low-pass/formant filter cutoff frequency."
              onChange={(v) => updateParam('filterCutoff', v)}
            />

            <StudioSlider
              label="Resonance (Q)"
              value={params.filterResonance}
              min={0.5}
              max={15}
              step={0.5}
              defaultValue={3.5}
              accent="emerald"
              midiTargetId="inst_reese_res"
              midiModule="Instruments"
              badge={renderAutoDot('reese_res')}
              hint="Filter peak resonance accentuating vocal neuro talking movement."
              onChange={(v) => updateParam('filterResonance', v)}
            />

            <StudioSlider
              label="4× Saturation Drive"
              value={reeseDrive}
              min={1}
              max={10}
              step={0.1}
              defaultValue={2.4}
              unit="×"
              accent="rose"
              midiTargetId="inst_reese_drive"
              midiModule="Instruments"
              badge={renderAutoDot('reese_drive')}
              hint="4x oversampled alias-free wavefolder & tanh drive for gritty Reese harmonics."
              onChange={(v) => {
                setReeseDrive(v);
                setNativeParam('reese_drive', (v - 1) / 9);
              }}
            />

            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">
                Unison Detune: {params.unisonDetune}ct {renderAutoDot('reese_detune')}
              </span>
              <input
                type="range" min="0" max="50" value={params.unisonDetune}
                onChange={(e) => updateParam('unisonDetune', parseInt(e.target.value, 10))}
                className="w-full accent-emerald-500"
              />
            </div>

            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">Stereo Spread: {Math.round(reeseSpread * 100)}%</span>
              <input
                type="range" min="0" max="1" step="0.01" value={reeseSpread}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  setReeseSpread(v);
                  setNativeParam('reese_spread', v);
                }}
                className="w-full accent-cyan-500"
              />
            </div>

            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">Sub Osc Mix: {Math.round(reeseSubMix * 100)}%</span>
              <input
                type="range" min="0" max="1" step="0.01" value={reeseSubMix}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  setReeseSubMix(v);
                  setNativeParam('reese_sub_level', v);
                }}
                className="w-full accent-blue-500"
              />
            </div>

            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">
                Formant Morph: {Math.round(params.morphPosition * 100)}% {renderAutoDot('reese_morph')}
              </span>
              <input
                type="range" min="0" max="1" step="0.01" value={params.morphPosition}
                onChange={(e) => updateParam('morphPosition', parseFloat(e.target.value))}
                className="w-full accent-purple-500"
              />
            </div>
          </div>

          {/* Interactive Micro Piano Roll Preview Strip */}
          <div className="bg-black/70 p-2.5 rounded-lg border border-purple-900/30 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center space-x-1.5">
              <span className="text-xs font-mono text-gray-400">Oct:</span>
              {[1, 2, 3, 4].map((oct) => (
                <button
                  key={oct}
                  onClick={() => setActiveOctave(oct)}
                  className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
                    activeOctave === oct ? 'bg-purple-600 text-white' : 'bg-zinc-900 text-gray-400 border border-zinc-800'
                  }`}
                >
                  C{oct}
                </button>
              ))}
            </div>
            <div className="flex items-center space-x-1">
              {['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((k) => (
                <button
                  key={k}
                  onMouseDown={() => handleTestNote(k)}
                  className={`text-[10px] font-mono font-bold rounded py-1.5 px-2 ${
                    k.includes('#')
                      ? 'bg-[#181424] text-purple-300 border border-purple-900/60 hover:bg-purple-900/80'
                      : 'bg-zinc-800 text-gray-100 border border-zinc-700 hover:bg-zinc-700'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: SUBLOCK 808 VOICE (Ch 1)                                     */}
      {/* =================================================================== */}
      {activeInstrument === 'sub808' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-blue-300 font-bold">
              SubLock808Voice • Phase-Locked Pure Sine + Kick-Trough Ducking (40–55 Hz Sweet Spot)
            </span>
            <span className="px-2 py-0.5 rounded bg-blue-950/60 border border-blue-500/40 text-blue-200 text-[10px]">
              MONO SUB • BUS 4
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
            {SUB808_PARAM_SCHEMA.map((def) => {
              const valueMap: Record<string, number> = {
                subTune,
                subPunchSemi,
                subPitchDecay,
                subDrive,
                subGlide,
                subLevel,
              };
              const setterMap: Record<string, (v: number) => void> = {
                subTune: setSubTune,
                subPunchSemi: setSubPunchSemi,
                subPitchDecay: setSubPitchDecay,
                subDrive: setSubDrive,
                subGlide: setSubGlide,
                subLevel: setSubLevel,
              };
              const cur = valueMap[def.id] ?? def.defaultValue;
              return (
                <StudioSlider
                  key={def.id}
                  label={def.label}
                  value={cur}
                  min={def.min}
                  max={def.max}
                  step={def.step}
                  defaultValue={def.defaultValue}
                  unit={def.unit}
                  formatValue={def.formatValue}
                  accent={def.accent}
                  hint={def.hint}
                  midiTargetId={`inst_${def.nativeKey}`}
                  midiModule="Instruments"
                  onChange={(v) => {
                    setterMap[def.id]?.(v);
                    setNativeParam(def.nativeKey, (v - def.min) / Math.max(1e-6, def.max - def.min));
                  }}
                />
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 bg-black/60 p-2.5 rounded-lg border border-blue-900/30">
            <span className="text-[11px] font-mono text-gray-400">Audition DNB Sub Sweet-Spot:</span>
            {[
              { label: 'E1 (41.2Hz)', midi: 28 },
              { label: 'F1 (43.6Hz)', midi: 29 },
              { label: 'F#1 (46.2Hz)', midi: 30 },
              { label: 'G1 (49.0Hz)', midi: 31 },
              { label: 'A1 (55.0Hz)', midi: 33 },
            ].map((n) => (
              <button
                key={n.midi}
                type="button"
                onMouseDown={() => triggerAudition(1, n.midi, `SubLock 808 ${n.label}`, 600)}
                className="px-2.5 py-1 rounded bg-blue-950/70 hover:bg-blue-700/70 border border-blue-500/40 text-blue-100 text-[11px] font-mono font-bold"
              >
                {n.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: LIQUIDVERVE VOICE (Ch 3 / 4)                                 */}
      {/* =================================================================== */}
      {activeInstrument === 'verve' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-purple-300 font-bold">
              LiquidVerveVoice • 8-Voice Polyphonic Moog 24 dB Ladder Synth (JV-1080 / Orbit Dystopian Pads)
            </span>
            <span className="px-2 py-0.5 rounded bg-purple-950/60 border border-purple-500/40 text-purple-200 text-[10px]">
              POLY 8 • BUS 6/7
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            {LIQUID_VERVE_PARAM_SCHEMA.map((def) => {
              const valueMap: Record<string, number> = {
                verveWtPos,
                verveCutoff,
                verveResonance,
                verveWarp,
                verveLfoRate,
                verveLfoDepth,
                verveAttack,
                verveRelease,
              };
              const setterMap: Record<string, (v: number) => void> = {
                verveWtPos: setVerveWtPos,
                verveCutoff: setVerveCutoff,
                verveResonance: setVerveResonance,
                verveWarp: setVerveWarp,
                verveLfoRate: setVerveLfoRate,
                verveLfoDepth: setVerveLfoDepth,
                verveAttack: setVerveAttack,
                verveRelease: setVerveRelease,
              };
              const cur = valueMap[def.id] ?? def.defaultValue;
              return (
                <StudioSlider
                  key={def.id}
                  label={def.label}
                  value={cur}
                  min={def.min}
                  max={def.max}
                  step={def.step}
                  defaultValue={def.defaultValue}
                  unit={def.unit}
                  formatValue={def.formatValue}
                  accent={def.accent}
                  hint={def.hint}
                  midiTargetId={`inst_${def.nativeKey}`}
                  midiModule="Instruments"
                  onChange={(v) => {
                    setterMap[def.id]?.(v);
                    setNativeParam(def.nativeKey, (v - def.min) / Math.max(1e-6, def.max - def.min));
                  }}
                />
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 bg-black/60 p-2.5 rounded-lg border border-purple-900/30">
            <span className="text-[11px] font-mono text-gray-400">Audition Sci-Fi Pad Chords:</span>
            {[
              { label: 'Dm9 (Liquid)', notes: [50, 53, 57, 60, 64] },
              { label: 'Fm9 (Noir)', notes: [53, 56, 60, 63, 67] },
              { label: 'Phrygian Tension', notes: [50, 51, 57, 60] },
            ].map((ch) => (
              <button
                key={ch.label}
                type="button"
                onMouseDown={() => ch.notes.forEach((n) => triggerAudition(3, n, `LiquidVerve ${ch.label}`, 900))}
                className="px-2.5 py-1 rounded bg-purple-950/70 hover:bg-purple-700/70 border border-purple-500/40 text-purple-100 text-[11px] font-mono font-bold"
              >
                {ch.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: DRUMSAMPLER VOICE (Ch 10 / 11)                               */}
      {/* =================================================================== */}
      {activeInstrument === 'drums' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-amber-300 font-bold">
              DrumSamplerVoice • Discrete Kick (Bus 1) & Snare (Bus 2) + Automatic SubLock808 Ducking
            </span>
          </div>

          <div className="grid grid-cols-3 md:grid-cols-6 gap-2.5">
            {[
              { label: 'Kick (36)', ch: 10, note: 36 },
              { label: 'Snare (38)', ch: 11, note: 38 },
              { label: 'Clap (39)', ch: 11, note: 39 },
              { label: 'Closed Hat (42)', ch: 10, note: 42 },
              { label: 'Open Hat (46)', ch: 10, note: 46 },
              { label: 'Crash (49)', ch: 11, note: 49 },
            ].map((pad) => (
              <button
                key={pad.label}
                type="button"
                onMouseDown={() => triggerAudition(pad.ch, pad.note, `DrumSampler ${pad.label}`, 220)}
                className="p-3 rounded-lg bg-amber-950/30 hover:bg-amber-900/50 border border-amber-500/40 text-amber-100 font-mono text-xs font-bold active:scale-95 transition"
              >
                🥁 {pad.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-black/50 p-3 rounded border border-amber-900/40">
              <span className="text-gray-400 block mb-1">Kit Pitch Offset: {drumTuneSemi > 0 ? `+${drumTuneSemi}` : drumTuneSemi} st</span>
              <input
                type="range" min="-12" max="12" step="1" value={drumTuneSemi}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  setDrumTuneSemi(v);
                  setNativeParam('macro_1', (v + 12) / 24);
                }}
                className="w-full accent-amber-400"
              />
            </div>
            <div className="bg-black/50 p-3 rounded border border-amber-900/40">
              <span className="text-gray-400 block mb-1">Mackie Console Bus Drive: {Math.round(drumCrushDrive * 100)}%</span>
              <input
                type="range" min="0" max="1" step="0.01" value={drumCrushDrive}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  setDrumCrushDrive(v);
                  setNativeParam('macro_2', v);
                }}
                className="w-full accent-rose-400"
              />
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 5: BREAKSLICER PRO (Ch 12 — GDAW-003/004 Source Direct Craft)   */}
      {/* =================================================================== */}
      {activeInstrument === 'breakslicer' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <span className="text-rose-300 font-bold">
              BreakSlicer Pro • 16-Slice Micro-Editor, Phase Camouflage & Akai S950/S3000XL Coloration
            </span>
            <span className="px-2 py-0.5 rounded bg-rose-950/60 border border-rose-500/40 text-rose-200 text-[10px]">
              CH 12 • NOTES 36–51 • BUS 3
            </span>
          </div>

          {/* 16-Slice Chromatic Selector & Trigger Pad Strip */}
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
            {Array.from({ length: 16 }, (_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setSelectedSlice(idx);
                  triggerAudition(12, 36 + idx, `BreakSlicer Slice #${idx + 1}`, 250);
                }}
                className={`py-2 px-1 rounded font-mono text-[10px] font-bold border transition ${
                  selectedSlice === idx
                    ? 'bg-rose-500/30 border-rose-400 text-white shadow-[0_0_10px_rgba(244,63,94,0.35)]'
                    : 'bg-[#12101c] border-gray-800 text-gray-300 hover:border-rose-500/50'
                }`}
              >
                S{idx + 1} <span className="opacity-60">({36 + idx})</span>
              </button>
            ))}
          </div>

          {/* Per-Slice Micro-Editor (GDAW-003) */}
          <div className="p-3 rounded-lg bg-[#110e1a] border border-rose-500/30 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-mono font-bold text-rose-200">
                ✂️ SLICE #{selectedSlice + 1} MICRO-EDITOR (MIDI {36 + selectedSlice})
              </span>
              <label className="flex items-center gap-1.5 text-[11px] font-mono text-rose-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentSlice.isReverse}
                  onChange={(e) => updateSlice({ isReverse: e.target.checked })}
                  className="accent-rose-400"
                />
                <span>Reverse Slice</span>
              </label>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <span className="text-gray-400 block mb-1">Start Trim: {currentSlice.startOffsetSamples} smp</span>
                <input
                  type="range" min="0" max="4096" step="32" value={currentSlice.startOffsetSamples}
                  onChange={(e) => updateSlice({ startOffsetSamples: parseInt(e.target.value, 10) })}
                  className="w-full accent-rose-400"
                />
              </div>
              <div>
                <span className="text-gray-400 block mb-1">
                  Amp Decay: {currentSlice.ampDecayMs === 0 ? 'Full' : `${currentSlice.ampDecayMs} ms`}
                </span>
                <input
                  type="range" min="0" max="500" step="5" value={currentSlice.ampDecayMs}
                  onChange={(e) => updateSlice({ ampDecayMs: parseInt(e.target.value, 10) })}
                  className="w-full accent-amber-400"
                />
              </div>
              <div>
                <span className="text-gray-400 block mb-1">
                  Micro-Pitch: {currentSlice.tuneSemitones > 0 ? `+${currentSlice.tuneSemitones}` : currentSlice.tuneSemitones} st
                </span>
                <input
                  type="range" min="-12" max="12" step="0.5" value={currentSlice.tuneSemitones}
                  onChange={(e) => updateSlice({ tuneSemitones: parseFloat(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </div>
              <div>
                <span className="text-gray-400 block mb-1">Slice Gain: {Math.round(currentSlice.gain * 100)}%</span>
                <input
                  type="range" min="0" max="2" step="0.05" value={currentSlice.gain}
                  onChange={(e) => updateSlice({ gain: parseFloat(e.target.value) })}
                  className="w-full accent-emerald-400"
                />
              </div>
            </div>
          </div>

          {/* Phase Camouflage + Akai S950/S3000XL Vintage Sampler Stage (GDAW-003/004) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-[#0d121d] border border-cyan-500/30 space-y-2">
              <div className="font-mono font-bold text-cyan-300">🛡️ PHASE CAMOUFLAGE (BREAK BUS)</div>
              <MidiLearnable targetId="inst_break_camo_hpf" label="Break Phase Camouflage HPF" module="Instruments" onMidiValue={(n) => updateCamouflage(Math.round(n * 400), camoMonoFold)}>
              <div>
                <span className="text-gray-400 block mb-1">Break HPF (Clear Kick/Sub): {camoHpfHz} Hz</span>
                <input
                  type="range" min="0" max="400" step="5" value={camoHpfHz}
                  onChange={(e) => updateCamouflage(parseInt(e.target.value, 10), camoMonoFold)}
                  className="w-full accent-cyan-400"
                />
              </div>
              </MidiLearnable>
              <MidiLearnable targetId="inst_break_camo_mono" label="Break Mono Fold Punch" module="Instruments" onMidiValue={(n) => updateCamouflage(camoHpfHz, Number(n.toFixed(2)))}>
              <div>
                <span className="text-gray-400 block mb-1">Mono Fold Punch: {Math.round(camoMonoFold * 100)}%</span>
                <input
                  type="range" min="0" max="1" step="0.05" value={camoMonoFold}
                  onChange={(e) => updateCamouflage(camoHpfHz, parseFloat(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>
              </MidiLearnable>
            </div>

            <div className="p-3 rounded-lg bg-[#161019] border border-amber-500/30 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-amber-300">📼 VINTAGE SAMPLER STAGE</span>
                <div className="flex gap-1">
                  {[
                    { id: 0 as const, label: 'Bypass' },
                    { id: 1 as const, label: 'S950 12-bit' },
                    { id: 2 as const, label: 'S3000XL' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => updateVintage(m.id, vintageRateHz, vintageCutoffHz, vintageRes)}
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${
                        vintageMode === m.id
                          ? 'bg-amber-500 text-black border-amber-300'
                          : 'bg-gray-900 text-gray-300 border-gray-700'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-gray-400 block mb-1">Rate: {(vintageRateHz / 1000).toFixed(1)} kHz</span>
                  <input
                    type="range" min="8000" max="44100" step="500" value={vintageRateHz}
                    onChange={(e) => updateVintage(vintageMode, parseInt(e.target.value, 10), vintageCutoffHz, vintageRes)}
                    className="w-full accent-amber-400"
                  />
                </div>
                <div>
                  <span className="text-gray-400 block mb-1">LPF: {(vintageCutoffHz / 1000).toFixed(1)} kHz</span>
                  <input
                    type="range" min="1500" max="18000" step="200" value={vintageCutoffHz}
                    onChange={(e) => updateVintage(vintageMode, vintageRateHz, parseInt(e.target.value, 10), vintageRes)}
                    className="w-full accent-amber-400"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
