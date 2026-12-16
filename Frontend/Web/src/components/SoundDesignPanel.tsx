import React, { useState, useEffect, useRef } from 'react';
import { soundSynthesizer, SynthParameters, WavetablePreset } from '../audio/DnbSoundSynthesizer';
import { JuceBridge } from '../services/JuceBridge';
import { automationFocusBus, clamp01 } from '../core/AutomationEngine';
import { AutomationLane } from '../types/AutomationTypes';

interface SoundDesignPanelProps {
  onLog: (msg: string, type?: 'info' | 'error' | 'success') => void;
  activeTrackId?: string;
  activeTrackAutomation?: AutomationLane[];
  isPlaying?: boolean;
}

export const SoundDesignPanel: React.FC<SoundDesignPanelProps> = ({
  onLog,
  activeTrackId = 'synth_rack',
  activeTrackAutomation = [],
  isPlaying = false,
}) => {
  const [params, setParams] = useState<SynthParameters>(soundSynthesizer.getParameters());
  const [activeOctave, setActiveOctave] = useState<number>(2);
  const [, setBusTick] = useState<number>(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    return automationFocusBus.subscribe(() => setBusTick(v => v + 1));
  }, []);

  // Animation frame loop for oscilloscope visualizer
  useEffect(() => {
    let animId: number;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const render = () => {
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
        const v = (data[i] + 1) / 2; // Normalize -1..1 to 0..1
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
  }, [params.mode]);

  const isParamAutomated = (nativeKey: string) =>
    activeTrackAutomation.some(l => l.parameter === nativeKey && l.points.length > 0 && l.enabled !== false);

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

  const updateParam = (key: keyof SynthParameters, val: any) => {
    const updated = { ...params, [key]: val };
    setParams(updated);
    soundSynthesizer.setParameters({ [key]: val });

    const nativeParamMap: Partial<Record<keyof SynthParameters, string>> = {
      filterCutoff: 'reese_cutoff',
      filterResonance: 'reese_res',
      morphPosition: 'reese_morph',
      unisonDetune: 'reese_detune',
      attack: 'reese_attack',
      decay: 'reese_decay',
      sustain: 'reese_sustain',
      release: 'reese_release'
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
      const normVal = normalizeMap[nativeKey] ?? clamp01(val);
      automationFocusBus.notifyParameterTouched({
        trackId: activeTrackId,
        parameter: nativeKey,
        value: normVal,
        isAutomated: isParamAutomated(nativeKey),
        isPlaying,
      });
      void JuceBridge.getInstance().setParameter(nativeKey, normVal);
    }
  };

  const handleTestNote = (noteLetter: string) => {
    const fullNote = `${noteLetter}${activeOctave}`;
    soundSynthesizer.triggerPreviewNote(fullNote, '8n', 0.9);

    const semitoneMap: Record<string, number> = {
      'C': 0, 'C#': 1, 'D': 2, 'D#': 3, 'E': 4, 'F': 5,
      'F#': 6, 'G': 7, 'G#': 8, 'A': 9, 'A#': 10, 'B': 11
    };
    const midiPitch = (activeOctave + 1) * 12 + (semitoneMap[noteLetter] ?? 0);
    const bridge = JuceBridge.getInstance();
    void bridge.triggerNativeNote(2, midiPitch, 0.9);
    setTimeout(() => {
      void bridge.triggerNativeNoteOff(2, midiPitch);
    }, 350);

    onLog(`🔊 Synthesizer Triggered: ${fullNote} (MIDI ${midiPitch}) [${params.mode.toUpperCase()}]`);
  };

  return (
    <div className="bg-[#09080e]/95 border border-emerald-900/40 rounded-xl p-5 shadow-2xl backdrop-blur-md space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-emerald-900/30 pb-3">
        <div className="flex items-center space-x-3">
          <div className="w-3 h-3 rounded-full bg-emerald-400 shadow-[0_0_10px_#10b981] animate-pulse" />
          <div>
            <h2 className="text-sm font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-purple-300 to-emerald-200">
              BUILT-IN SOUND SYNTHESIS ENGINE (PHASE 3)
            </h2>
            <p className="text-[11px] text-gray-400">Morphing Wavetable & 4-Op FM Preview Matrix</p>
          </div>
        </div>

        {/* Engine Mode Switcher */}
        <div className="flex items-center space-x-2 bg-black/60 p-1 rounded-lg border border-purple-900/40">
          <button
            onClick={() => updateParam('mode', 'wavetable')}
            className={`px-3 py-1 rounded text-xs font-bold font-mono transition-all ${
              params.mode === 'wavetable'
                ? 'bg-emerald-600 text-black shadow-[0_0_10px_#10b981]'
                : 'text-gray-400 hover:text-emerald-300'
            }`}
          >
            🌊 Morph Wavetable
          </button>
          <button
            onClick={() => updateParam('mode', 'fm')}
            className={`px-3 py-1 rounded text-xs font-bold font-mono transition-all ${
              params.mode === 'fm'
                ? 'bg-purple-600 text-white shadow-[0_0_10px_#a855f7]'
                : 'text-gray-400 hover:text-purple-300'
            }`}
          >
            ⚡ 4-Op FM Matrix
          </button>
        </div>
      </div>

      {/* Oscilloscope Visualizer Canvas */}
      <div className="bg-black/80 rounded-lg p-2 border border-gray-800 shadow-inner flex flex-col items-center">
        <canvas
          ref={canvasRef}
          width={600}
          height={90}
          className="w-full h-24 rounded bg-[#050408]"
        />
        <div className="flex justify-between w-full text-[10px] text-gray-500 font-mono pt-1 px-1">
          <span>OSCILLOSCOPE TELEMETRY</span>
          <span>{params.mode === 'wavetable' ? `WT: ${params.wavetableType}` : `FM RATIO: ${params.fmHarmonicity}x`}</span>
          <span>CUTOFF: {Math.round(params.filterCutoff)} Hz</span>
        </div>
      </div>

      {/* Synth Engine Controls */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        {params.mode === 'wavetable' ? (
          <>
            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">Wavetable Preset</span>
              <select
                value={params.wavetableType}
                onChange={(e) => updateParam('wavetableType', e.target.value as WavetablePreset)}
                className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-emerald-300"
              >
                <option value="DigitalReese">Digital Reese (Sub-Saw)</option>
                <option value="SubHarmonics">Sub Harmonics (Pure Sub)</option>
                <option value="VowelAeiou">Vowel Formant (Neuro)</option>
                <option value="AggressiveSaw">Aggressive Saw</option>
                <option value="PureSine">Pure 40Hz Sine</option>
              </select>
            </div>

            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">Morph Position: {Math.round(params.morphPosition * 100)}%</span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={params.morphPosition}
                onChange={(e) => updateParam('morphPosition', parseFloat(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>

            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">Unison Voices: {params.unisonVoices}</span>
              <input
                type="range"
                min="1"
                max="7"
                value={params.unisonVoices}
                onChange={(e) => updateParam('unisonVoices', parseInt(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>

            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">
                Unison Detune: {params.unisonDetune}ct
                {renderAutoDot('reese_detune')}
              </span>
              <input
                type="range"
                min="0"
                max="50"
                value={params.unisonDetune}
                onChange={(e) => updateParam('unisonDetune', parseInt(e.target.value))}
                onMouseUp={() => automationFocusBus.notifyParameterReleased(activeTrackId, 'reese_detune')}
                className="w-full accent-emerald-500"
              />
            </div>
          </>
        ) : (
          <>
            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">Modulator Harmonicity: {params.fmHarmonicity}x</span>
              <input
                type="range"
                min="0.5"
                max="8"
                step="0.5"
                value={params.fmHarmonicity}
                onChange={(e) => updateParam('fmHarmonicity', parseFloat(e.target.value))}
                className="w-full accent-purple-500"
              />
            </div>

            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">Modulation Index: {params.fmModulationIndex}</span>
              <input
                type="range"
                min="0"
                max="25"
                step="0.5"
                value={params.fmModulationIndex}
                onChange={(e) => updateParam('fmModulationIndex', parseFloat(e.target.value))}
                className="w-full accent-purple-500"
              />
            </div>

            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">Carrier Waveform</span>
              <select
                value={params.carrierWave}
                onChange={(e) => updateParam('carrierWave', e.target.value as any)}
                className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-purple-300"
              >
                <option value="sawtooth">Sawtooth</option>
                <option value="sine">Sine</option>
                <option value="square">Square</option>
                <option value="triangle">Triangle</option>
              </select>
            </div>

            <div className="bg-black/50 p-2.5 rounded border border-gray-800">
              <span className="text-gray-400 block mb-1">Modulator Waveform</span>
              <select
                value={params.modulatorWave}
                onChange={(e) => updateParam('modulatorWave', e.target.value as any)}
                className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-purple-300"
              >
                <option value="sine">Sine</option>
                <option value="square">Square</option>
                <option value="sawtooth">Sawtooth</option>
                <option value="triangle">Triangle</option>
              </select>
            </div>
          </>
        )}

        {/* Global Filter & LFO controls */}
        <div className="bg-black/50 p-2.5 rounded border border-gray-800">
          <span className="text-gray-400 block mb-1">
            Cutoff: {Math.round(params.filterCutoff)} Hz
            {renderAutoDot('reese_cutoff')}
          </span>
          <input
            type="range"
            min="60"
            max="12000"
            step="20"
            value={params.filterCutoff}
            onChange={(e) => updateParam('filterCutoff', parseFloat(e.target.value))}
            onMouseUp={() => automationFocusBus.notifyParameterReleased(activeTrackId, 'reese_cutoff')}
            className={`w-full ${automationFocusBus.isOverridden(activeTrackId, 'reese_cutoff') ? 'accent-emerald-400 ring-1 ring-emerald-400/50 rounded' : 'accent-emerald-500'}`}
          />
        </div>

        <div className="bg-black/50 p-2.5 rounded border border-gray-800">
          <span className="text-gray-400 block mb-1">
            Resonance (Q): {params.filterResonance.toFixed(1)}
            {renderAutoDot('reese_res')}
          </span>
          <input
            type="range"
            min="0.5"
            max="15"
            step="0.5"
            value={params.filterResonance}
            onChange={(e) => updateParam('filterResonance', parseFloat(e.target.value))}
            onMouseUp={() => automationFocusBus.notifyParameterReleased(activeTrackId, 'reese_res')}
            className="w-full accent-emerald-500"
          />
        </div>

        <div className="bg-black/50 p-2.5 rounded border border-gray-800">
          <span className="text-gray-400 block mb-1">LFO Neuro Wobble: {params.lfoRate} Hz</span>
          <input
            type="range"
            min="0.2"
            max="12"
            step="0.2"
            value={params.lfoRate}
            onChange={(e) => updateParam('lfoRate', parseFloat(e.target.value))}
            className="w-full accent-purple-500"
          />
        </div>

        <div className="bg-black/50 p-2.5 rounded border border-gray-800">
          <span className="text-gray-400 block mb-1">
            Amp Release: {params.release}s
            {renderAutoDot('reese_release')}
          </span>
          <input
            type="range"
            min="0.05"
            max="1.5"
            step="0.05"
            value={params.release}
            onChange={(e) => updateParam('release', parseFloat(e.target.value))}
            onMouseUp={() => automationFocusBus.notifyParameterReleased(activeTrackId, 'reese_release')}
            className="w-full accent-purple-500"
          />
        </div>
      </div>

      {/* Interactive Micro Piano Roll Preview Strip */}
      <div className="bg-black/70 p-3 rounded-lg border border-purple-900/30 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center space-x-2">
          <span className="text-xs font-mono text-gray-400">Octave:</span>
          {[1, 2, 3, 4].map((oct) => (
            <button
              key={oct}
              onClick={() => setActiveOctave(oct)}
              className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
                activeOctave === oct
                  ? 'bg-purple-600 text-white shadow-[0_0_8px_#a855f7]'
                  : 'bg-zinc-900 text-gray-400 border border-zinc-800'
              }`}
            >
              C{oct}
            </button>
          ))}
        </div>

        {/* 12-Tone Interactive Trigger Keys */}
        <div className="flex items-center space-x-1">
          {['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((k) => {
            const isSharp = k.includes('#');
            return (
              <button
                key={k}
                onMouseDown={() => handleTestNote(k)}
                className={`text-[10px] font-mono font-bold rounded py-2 px-2 transition-all ${
                  isSharp
                    ? 'bg-[#181424] text-purple-300 border border-purple-900/60 hover:bg-purple-900/80'
                    : 'bg-zinc-800 text-gray-100 border border-zinc-700 hover:bg-zinc-700'
                } active:scale-95 active:shadow-[0_0_10px_#10b981]`}
              >
                {k}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
