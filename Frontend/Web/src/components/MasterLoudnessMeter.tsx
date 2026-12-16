/**
 * MasterLoudnessMeter.tsx (MIXER-PRO-002)
 * Real-time Short-Term & Integrated LUFS, True-Peak (dBTP), Stereo Phase Correlation (-1..+1),
 * and Pre/Post-Fader metering readout driven by telemetryService.getFrame().
 */
import React, { useEffect, useRef, useState } from 'react';
import { telemetryService } from '../services/TelemetryService';

interface MasterLoudnessMeterProps {
  masterGain: number;
  meterMode: 'pre' | 'post';
  onToggleMeterMode: () => void;
}

export const MasterLoudnessMeter: React.FC<MasterLoudnessMeterProps> = ({
  masterGain,
  meterMode,
  onToggleMeterMode,
}) => {
  const [shortTermLufs, setShortTermLufs] = useState<number>(-60);
  const [integratedLufs, setIntegratedLufs] = useState<number>(-60);
  const [truePeakDb, setTruePeakDb] = useState<number>(-60);
  const [correlation, setCorrelation] = useState<number>(1.0);

  const shortWindowRef = useRef<number[]>([]);
  const intSumRef = useRef<number>(0);
  const intCountRef = useRef<number>(0);
  const peakHoldRef = useRef<number>(-60);

  const resetMeters = () => {
    shortWindowRef.current = [];
    intSumRef.current = 0;
    intCountRef.current = 0;
    peakHoldRef.current = -60;
    setShortTermLufs(-60);
    setIntegratedLufs(-60);
    setTruePeakDb(-60);
  };

  useEffect(() => {
    const release = telemetryService.acquire();
    const timer = window.setInterval(() => {
      const f = telemetryService.getFrame();
      const gainScale = meterMode === 'post' ? Math.max(0, masterGain) : 1.0;
      const rmsL = f.rmsMasterL * gainScale;
      const rmsR = f.rmsMasterR * gainScale;
      const pk = Math.max(f.peakMasterL, f.peakMasterR) * gainScale;

      const meanSq = 0.5 * (rmsL * rmsL + rmsR * rmsR);
      if (meanSq > 1e-7) {
        shortWindowRef.current.push(meanSq);
        if (shortWindowRef.current.length > 30) shortWindowRef.current.shift(); // ~3s window @ 10Hz
        const avgShort = shortWindowRef.current.reduce((a, b) => a + b, 0) / shortWindowRef.current.length;
        setShortTermLufs(Math.max(-60, -0.691 + 10 * Math.log10(Math.max(1e-7, avgShort))));

        intSumRef.current += meanSq;
        intCountRef.current += 1;
        const avgInt = intSumRef.current / intCountRef.current;
        setIntegratedLufs(Math.max(-60, -0.691 + 10 * Math.log10(Math.max(1e-7, avgInt))));
      } else {
        setShortTermLufs((prev) => Math.max(-60, prev - 2.5));
      }

      const pkDb = pk > 1e-5 ? 20 * Math.log10(pk) : -60;
      if (pkDb > peakHoldRef.current) {
        peakHoldRef.current = pkDb;
      }
      setTruePeakDb(peakHoldRef.current);

      // Stereo phase correlation (-1..+1) from waveformL & waveformR
      const wL = f.waveformL;
      const wR = f.waveformR;
      let dot = 0;
      let sumL2 = 0;
      let sumR2 = 0;
      const step = 4;
      for (let i = 0; i < wL.length; i += step) {
        const l = wL[i];
        const r = wR[i];
        dot += l * r;
        sumL2 += l * l;
        sumR2 += r * r;
      }
      const denom = Math.sqrt(sumL2 * sumR2);
      if (denom > 1e-6) {
        setCorrelation(Math.max(-1, Math.min(1, dot / denom)));
      }
    }, 100);

    return () => {
      window.clearInterval(timer);
      release();
    };
  }, [masterGain, meterMode]);

  const isClip = truePeakDb >= -0.1;
  const corrPct = ((correlation + 1) / 2) * 100;
  const corrColor = correlation >= 0.35 ? 'bg-emerald-400' : correlation >= 0 ? 'bg-amber-400' : 'bg-rose-500';
  const lufsColor =
    shortTermLufs > -5.5
      ? 'text-amber-300'
      : shortTermLufs >= -11
      ? 'text-emerald-300'
      : 'text-sky-300';

  return (
    <div className="bg-[#070910] rounded border border-amber-500/30 p-1.5 space-y-1.5 text-[9px] font-mono">
      <div className="flex items-center justify-between">
        <span className="text-[8px] font-bold text-amber-300/90 uppercase tracking-wider">Loudness & Phase</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleMeterMode}
            className={`px-1 py-0.2 rounded text-[8px] font-bold border ${
              meterMode === 'pre'
                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                : 'bg-amber-500/20 border-amber-400/50 text-amber-200'
            }`}
            title="Toggle Pre-Fader vs Post-Fader Metering"
          >
            {meterMode.toUpperCase()}
          </button>
          <button
            type="button"
            onClick={resetMeters}
            className="px-1 py-0.2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[8px]"
            title="Reset Integrated LUFS & True-Peak Hold"
          >
            RST
          </button>
        </div>
      </div>

      {/* LUFS & True-Peak Grid */}
      <div className="grid grid-cols-3 gap-1 text-center">
        <div className="bg-slate-950/90 rounded py-0.5 border border-white/5">
          <div className="text-[7px] text-slate-400">ST LUFS</div>
          <div className={`font-bold ${lufsColor}`}>
            {shortTermLufs <= -59 ? '-∞' : shortTermLufs.toFixed(1)}
          </div>
        </div>
        <div className="bg-slate-950/90 rounded py-0.5 border border-white/5">
          <div className="text-[7px] text-slate-400">INT LUFS</div>
          <div className="font-bold text-cyan-200">
            {integratedLufs <= -59 ? '-∞' : integratedLufs.toFixed(1)}
          </div>
        </div>
        <button
          type="button"
          onClick={resetMeters}
          className={`rounded py-0.5 border text-center ${
            isClip
              ? 'bg-rose-600/80 border-rose-300 text-white animate-pulse'
              : 'bg-slate-950/90 border-white/5 text-amber-200'
          }`}
          title="True-Peak Hold (dBTP) — click to reset"
        >
          <div className="text-[7px] opacity-80">{isClip ? 'CLIP!' : 'dBTP'}</div>
          <div className="font-bold">
            {truePeakDb <= -59 ? '-∞' : truePeakDb.toFixed(1)}
          </div>
        </button>
      </div>

      {/* Stereo Phase Correlation Bar (-1 .. 0 .. +1) */}
      <div className="space-y-0.5">
        <div className="flex justify-between text-[7px] text-slate-400">
          <span>-1</span>
          <span className={correlation < 0 ? 'text-rose-400 font-bold' : 'text-emerald-300'}>
            CORR {correlation >= 0 ? '+' : ''}{correlation.toFixed(2)}
          </span>
          <span>+1</span>
        </div>
        <div className="relative h-1.5 bg-slate-900 rounded-full overflow-hidden border border-white/10">
          <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/30" />
          <div
            className={`absolute top-0 bottom-0 w-2 -ml-1 rounded-full transition-all duration-75 ${corrColor}`}
            style={{ left: `${Math.max(4, Math.min(96, corrPct))}%` }}
          />
        </div>
      </div>
    </div>
  );
};
