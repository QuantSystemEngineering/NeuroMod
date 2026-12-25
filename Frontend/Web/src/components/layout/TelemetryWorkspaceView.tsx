import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { DockedWorkspace } from './DockedWorkspace';
import { DeviceInspector } from './DeviceInspector';
import { LibraryBrowser } from '../LibraryBrowser';
const ModulationMatrixTab = lazy(() => import('../ModulationMatrixTab').then((m) => ({ default: m.ModulationMatrixTab })));
import { CanvasAudioMeter } from '../visualizers/CanvasAudioMeter';
import { CanvasOscilloscope } from '../visualizers/CanvasOscilloscope';
import { CanvasStereoMeter } from '../visualizers/CanvasStereoMeter';
import { CanvasFftSpectrum } from '../visualizers/CanvasFftSpectrum';
import { RotaryKnob } from '../controls/RotaryKnob';
import { PerformanceMacroScenes } from '../scenes/PerformanceMacroScenes';
import { ParamSnapshot } from '../controls/sceneMorph';
import { JuceBridge } from '../../services/JuceBridge';
import { telemetryService } from '../../services/TelemetryService';
import { soundSynthesizer } from '../../audio/DnbSoundSynthesizer';
import { DetachableModalFrame } from '../windows/DetachableModalFrame';

type LogFn = (msg: string, type?: 'info' | 'error' | 'success') => void;

const SCENES: [ParamSnapshot, ParamSnapshot, ParamSnapshot, ParamSnapshot] = [
  { cutoff: 200, drive: 0.1, pan: -0.5 },
  { cutoff: 2000, drive: 0.4, pan: 0 },
  { cutoff: 800, drive: 0.8, pan: 0.3 },
  { cutoff: 12000, drive: 1.0, pan: 0.8 },
];

const DISCRETE_BUSES = [
  { id: 0, label: 'Kick', ch: 'Ch 10', color: '#ef4444' },
  { id: 1, label: 'Snare', ch: 'Ch 11', color: '#f97316' },
  { id: 2, label: 'Breaks', ch: 'Ch 12', color: '#eab308' },
  { id: 3, label: 'Sub', ch: 'Ch 1', color: '#3b82f6' },
  { id: 4, label: 'Reese', ch: 'Ch 2', color: '#8b5cf6' },
  { id: 5, label: 'Pads', ch: 'Ch 3', color: '#06b6d4' },
  { id: 6, label: 'Leads', ch: 'Ch 4', color: '#ec4899' },
  { id: 7, label: 'Master', ch: 'Bus 0', color: '#10b981' },
];

const MacroPerformanceStrip: React.FC = () => {
  const [params, setParams] = useState<ParamSnapshot>({ cutoff: 1000, drive: 0.3, pan: 0 });

  const applyParamUpdate = (next: ParamSnapshot) => {
    const bridge = JuceBridge.getInstance();
    if (typeof next.cutoff === 'number') {
      void bridge.setParameter('cutoff', next.cutoff);
      soundSynthesizer.setParameters({ filterCutoff: next.cutoff });
    }
    if (typeof next.drive === 'number') {
      void bridge.setParameter('drive', next.drive);
      soundSynthesizer.setParameters({ morphPosition: next.drive });
    }
    if (typeof next.pan === 'number') {
      void bridge.setParameter('pan', next.pan);
    }
  };

  const set = (k: string) => (v: number) => {
    setParams((p) => {
      const next = { ...p, [k]: v };
      applyParamUpdate({ [k]: v });
      return next;
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-[#0c0e18] border border-slate-800/80">
      <RotaryKnob
        label={`Cutoff ${Math.round(params.cutoff)}`}
        mode="log"
        min={20}
        max={20000}
        value={params.cutoff}
        onChange={set('cutoff')}
      />
      <RotaryKnob
        label={`Drive ${params.drive.toFixed(2)}`}
        mode="linear"
        min={0}
        max={1}
        value={params.drive}
        onChange={set('drive')}
      />
      <RotaryKnob
        label={`Pan ${params.pan.toFixed(2)}`}
        mode="bipolar"
        min={-1}
        max={1}
        value={params.pan}
        onChange={set('pan')}
      />
      <PerformanceMacroScenes
        scenes={SCENES}
        onMorph={(p) => {
          setParams((prev) => ({ ...prev, ...p }));
          applyParamUpdate(p);
        }}
      />
    </div>
  );
};

/**
 * UX-P8-004: Pro Mastering & Living Modulation Telemetry Cockpit
 * Features:
 *  - Engine Status Bar (Sample Rate, Native/Web Mode, Pause Scopes, Detach / 2nd Monitor Pop-Out)
 *  - Loudness (LUFS), True-Peak (dBTP), Phase Correlation & Stereo Vectorscope
 *  - FFT Spectrum (with 40–55 Hz DNB Sub & 180 Hz Unmasking annotations) + Oscilloscope
 *  - 8-Bus Discrete Meter Bridge (Kick, Snare, Breaks, Sub, Reese, Pads, Leads, Master)
 *  - Live Chaotic Attractor & Audio-Rate Modulation Telemetry Strip (Lorenz, Rössler, Hénon, Sub/Reese Taps)
 */
export const TelemetryWorkspaceView: React.FC<{ onLog: LogFn }> = ({ onLog }) => {
  const [paused, setPaused] = useState<boolean>(false);
  const [isPopoutOpen, setIsPopoutOpen] = useState<boolean>(false);
  const [busPeaks, setBusPeaks] = useState<number[]>(() => new Array(8).fill(0));
  const [chaosReadout, setChaosReadout] = useState({
    lorenz: 0,
    rossler: 0,
    henon: 0,
    audioSub: 0,
    audioReese: 0,
    frozen: false,
  });

  useEffect(() => {
    if (paused) return;
    let alive = true;
    const poll = async () => {
      // PERF-P11-001/002: Skip polling when hidden and read 8-bus peaks from zero-alloc telemetryService
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const bridge = JuceBridge.getInstance();
        const st = await bridge.getChaosState();
        if (!alive) return;
        const safeNum = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
        const audioSub = safeNum(st?.audioSub);
        const audioReese = safeNum(st?.audioReese);
        setChaosReadout({
          lorenz: safeNum(st?.lorenz),
          rossler: safeNum(st?.rossler),
          henon: safeNum(st?.henon),
          audioSub,
          audioReese,
          frozen: Boolean(st?.frozen),
        });
        const frame = telemetryService.getFrame();
        const tp = frame.trackPeaks;
        setBusPeaks((prev) =>
          prev.map((p, idx) => {
            const livePeak = idx === 7 ? Math.max(frame.peakMasterL, frame.peakMasterR) : (tp[idx] || 0);
            const fallback = idx === 3 ? Math.abs(audioSub) : idx === 4 ? Math.abs(audioReese) : 0;
            const target = Math.min(1, Math.max(livePeak, fallback));
            return Math.max(0, Math.min(1, p * 0.55 + target * 0.45));
          })
        );
      } catch {
        // ignore transient poll errors
      }
    };
    const id = window.setInterval(poll, 100);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [paused]);

  const masterPeak = busPeaks[7] || 0;
  const estLufs = masterPeak > 0.001 ? (20 * Math.log10(masterPeak) - 3.0).toFixed(1) : '-∞';
  const estDbTp = masterPeak > 0.001 ? (20 * Math.log10(masterPeak)).toFixed(1) : '-∞';
  const isNative = JuceBridge.getInstance().isNative();

  const leftPane = useMemo(() => <LibraryBrowser onLog={onLog} />, [onLog]);
  const rightPane = useMemo(
    () => (
      <div className="flex flex-col gap-3 p-2">
        <DeviceInspector />
        <Suspense fallback={<div className="p-4 text-xs font-mono text-cyan-300">Loading Modulation Matrix...</div>}>
          <ModulationMatrixTab onLog={onLog} />
        </Suspense>
      </div>
    ),
    [onLog]
  );

  const telemetryDeck = (
    <div className="p-3 flex flex-col gap-3 bg-[#07080f] text-slate-100 font-mono">
      {/* Telemetry Cockpit Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0e101c] border border-cyan-500/30">
        <div className="flex items-center gap-2.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981] animate-pulse" />
          <span className="text-xs font-black tracking-wider uppercase text-cyan-200">
            NEUROMOD MASTERING &amp; LIVING MODULATION TELEMETRY
          </span>
          <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-emerald-300">
            {isNative ? 'JUCE 8 NATIVE RT' : 'WEBAUDIO SIM'}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-cyan-300">
            LUFS: <strong>{estLufs}</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">
            dBTP: <strong>{estDbTp}</strong>
          </span>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className={`px-2 py-0.5 rounded border font-bold ${
              paused
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-cyan-500/50'
            }`}
          >
            {paused ? '▶ Resume' : '⏸ Freeze'}
          </button>
          {!isPopoutOpen && (
            <button
              type="button"
              onClick={() => setIsPopoutOpen(true)}
              className="px-2 py-0.5 rounded border border-emerald-500/50 bg-emerald-950/60 hover:bg-emerald-900/70 text-emerald-200 font-bold"
              title="Detach Telemetry Cockpit to Floating / 2nd Monitor Window"
            >
              🗗 Detach / 2nd Monitor
            </button>
          )}
        </div>
      </div>

      {/* Mastering Scopes Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="p-2.5 rounded-xl bg-[#0c0e18] border border-slate-800/80 flex flex-col gap-1">
          <span className="text-[10px] text-slate-400 uppercase font-bold">Peak / RMS Audio Meter</span>
          <CanvasAudioMeter />
        </div>
        <div className="p-2.5 rounded-xl bg-[#0c0e18] border border-slate-800/80 flex flex-col gap-1">
          <span className="text-[10px] text-slate-400 uppercase font-bold">Stereo Vectorscope &amp; Phase</span>
          <CanvasStereoMeter />
        </div>
        <div className="p-2.5 rounded-xl bg-[#0c0e18] border border-slate-800/80 flex flex-col gap-1">
          <span className="text-[10px] text-slate-400 uppercase font-bold">Real-Time Oscilloscope</span>
          <CanvasOscilloscope />
        </div>
      </div>

      {/* FFT Spectrum + DNB Frequency Reference Badges */}
      <div className="p-2.5 rounded-xl bg-[#0c0e18] border border-slate-800/80 space-y-1.5">
        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span className="uppercase font-bold text-cyan-300">Log-Frequency FFT Spectrum</span>
          <div className="flex items-center gap-2">
            <span className="px-1.5 py-0.5 rounded bg-blue-950/60 border border-blue-500/30 text-blue-300">
              Sub Sweet-Spot: 40–55 Hz
            </span>
            <span className="px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-500/30 text-amber-300">
              AUX 4 Unmasking X-Over: 180 Hz
            </span>
          </div>
        </div>
        <CanvasFftSpectrum />
      </div>

      {/* 8-Bus Discrete Meter Bridge + Chaotic Attractor Telemetry */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="p-3 rounded-xl bg-[#0c0e18] border border-slate-800/80 space-y-2">
          <div className="text-[10px] font-bold uppercase text-emerald-300">
            8-Bus Discrete Output Meter Bridge
          </div>
          <div className="grid grid-cols-8 gap-1.5 items-end h-20">
            {DISCRETE_BUSES.map((bus, i) => {
              const pct = Math.max(6, Math.round((busPeaks[i] || 0) * 100));
              return (
                <div key={bus.id} className="flex flex-col items-center gap-1 h-full justify-end">
                  <div className="w-full flex-1 bg-slate-950 rounded border border-slate-800 flex items-end overflow-hidden p-0.5">
                    <div
                      className="w-full rounded-sm transition-all duration-75"
                      style={{ height: `${pct}%`, backgroundColor: bus.color }}
                    />
                  </div>
                  <span className="text-[9px] text-slate-300 font-bold truncate">{bus.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#0c0e18] border border-rose-500/25 space-y-2">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-bold uppercase text-rose-300">
              🦋 Living Modulation &amp; Audio-Rate Telemetry
            </span>
            <span className="text-slate-400">{chaosReadout.frozen ? '❄️ FROZEN' : '● LIVE'}</span>
          </div>
          <div className="space-y-1.5 text-[10px]">
            {[
              { label: 'Lorenz Attractor', val: chaosReadout.lorenz, color: 'bg-rose-400' },
              { label: 'Rössler Spiral', val: chaosReadout.rossler, color: 'bg-cyan-400' },
              { label: 'Hénon Map', val: chaosReadout.henon, color: 'bg-orange-400' },
              { label: 'Audio-Rate Sub Tap', val: chaosReadout.audioSub, color: 'bg-lime-400' },
              { label: 'Audio-Rate Reese Tap', val: chaosReadout.audioReese, color: 'bg-teal-400' },
            ].map((row) => {
              const safeVal = typeof row.val === 'number' && Number.isFinite(row.val) ? row.val : 0;
              const norm = Math.max(0, Math.min(100, ((safeVal + 1) / 2) * 100));
              return (
                <div key={row.label} className="flex items-center gap-2">
                  <span className="w-32 text-slate-300 truncate">{row.label}</span>
                  <div className="flex-1 h-2 bg-slate-950 rounded overflow-hidden border border-slate-800 relative">
                    <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-700" />
                    <div
                      className={`h-full ${row.color} transition-all duration-75`}
                      style={{ width: `${norm}%` }}
                    />
                  </div>
                  <span className="w-10 text-right text-slate-400">{safeVal.toFixed(2)}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <MacroPerformanceStrip />
    </div>
  );

  return (
    <div style={{ height: '100%', minHeight: 600 }}>
      <DockedWorkspace left={leftPane} center={telemetryDeck} right={rightPane} />
      <DetachableModalFrame
        id="telemetry-cockpit"
        title="Mastering & Living Modulation Telemetry Cockpit"
        icon="📊"
        isOpen={isPopoutOpen}
        onClose={() => setIsPopoutOpen(false)}
        defaultWidth={1020}
        defaultHeight={680}
        initialMode="floating"
      >
        {telemetryDeck}
      </DetachableModalFrame>
    </div>
  );
};
export default TelemetryWorkspaceView;
