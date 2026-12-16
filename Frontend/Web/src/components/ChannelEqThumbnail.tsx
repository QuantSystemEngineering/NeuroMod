import React, { useEffect, useRef, useState } from 'react';
import { telemetryService } from '../services/TelemetryService';

export interface ChannelEqSettings {
  enabled: boolean;
  phaseInvert: boolean;
  hpfEnabled: boolean;
  hpfFreq: number;
  lowFreq: number;
  lowGainDb: number;
  midFreq: number;
  midGainDb: number;
  midQ: number;
  highFreq: number;
  highGainDb: number;
}

export const DEFAULT_CHANNEL_EQ: ChannelEqSettings = {
  enabled: true,
  phaseInvert: false,
  hpfEnabled: false,
  hpfFreq: 35,
  lowFreq: 100,
  lowGainDb: 0,
  midFreq: 1000,
  midGainDb: 0,
  midQ: 1.2,
  highFreq: 8000,
  highGainDb: 0,
};

export const LOGIC_EQ_PRESETS: Record<string, Partial<ChannelEqSettings>> = {
  Flat: { hpfEnabled: false, lowGainDb: 0, midGainDb: 0, highGainDb: 0 },
  'Sub Clean': { hpfEnabled: true, hpfFreq: 28, lowFreq: 60, lowGainDb: 2.5, midFreq: 450, midGainDb: -4, highGainDb: -8 },
  'Kick Punch': { hpfEnabled: true, hpfFreq: 32, lowFreq: 65, lowGainDb: 3.5, midFreq: 320, midGainDb: -3.5, highFreq: 4500, highGainDb: 2.5 },
  'Reese Scoop': { hpfEnabled: true, hpfFreq: 95, lowFreq: 160, lowGainDb: 2.0, midFreq: 850, midGainDb: 3.5, midQ: 1.4, highFreq: 6500, highGainDb: 2.0 },
  'Air Shelf': { hpfEnabled: true, hpfFreq: 120, lowGainDb: -2.0, midGainDb: 0, highFreq: 9000, highGainDb: 4.5 },
};

/** Evaluates approximate dB magnitude response at frequency f (Hz) for Logic-style EQ curve rendering. */
export function evaluateEqResponseDb(eq: ChannelEqSettings, freqHz: number): number {
  if (!eq.enabled) return 0;
  let db = 0;
  if (eq.hpfEnabled && freqHz < eq.hpfFreq * 2.5) {
    const ratio = Math.max(0.05, freqHz / Math.max(20, eq.hpfFreq));
    if (ratio < 1) db -= 12 * Math.log2(1 / ratio);
  }
  // Low shelf
  const lowSlope = 1 / (1 + Math.pow(freqHz / Math.max(40, eq.lowFreq), 2));
  db += eq.lowGainDb * lowSlope;
  // Mid bell (Gaussian in log-freq)
  const octDist = Math.log2(freqHz / Math.max(200, eq.midFreq));
  const bw = 1.1 / Math.max(0.3, eq.midQ);
  db += eq.midGainDb * Math.exp(-(octDist * octDist) / (2 * bw * bw));
  // High shelf
  const highSlope = 1 / (1 + Math.pow(Math.max(2000, eq.highFreq) / Math.max(20, freqHz), 2));
  db += eq.highGainDb * highSlope;
  return Math.max(-18, Math.min(18, db));
}

function drawEqCanvas(
  canvas: HTMLCanvasElement,
  eq: ChannelEqSettings,
  detailed: boolean,
  spectrumBins?: Float32Array | number[],
  waveform?: Float32Array | number[],
  peakHoldBins?: Float32Array,
  showWaveform = true
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, w, h);

  const minLog = Math.log10(20);
  const maxLog = Math.log10(20000);
  const nyquist = 22050;

  // Live Real-Time Log-Frequency Spectrum Analyzer overlay (aligned to 20 Hz .. 20 kHz EQ grid)
  if (spectrumBins && spectrumBins.length > 0) {
    const numBins = spectrumBins.length;
    const cols = detailed ? Math.min(w, 240) : 56;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let c = 0; c <= cols; c++) {
      const normX = c / cols;
      const x = normX * w;
      const freq = Math.pow(10, minLog + normX * (maxLog - minLog));
      const binF = Math.max(0, Math.min(numBins - 1, (freq / nyquist) * (numBins - 1)));
      const b0 = Math.floor(binF);
      const b1 = Math.min(numBins - 1, b0 + 1);
      const frac = binF - b0;
      const rawMag = (Number(spectrumBins[b0]) || 0) * (1 - frac) + (Number(spectrumBins[b1]) || 0) * frac;
      const mag = Math.max(0, Math.min(1, rawMag));
      if (peakHoldBins && c < peakHoldBins.length) {
        peakHoldBins[c] = Math.max(mag, peakHoldBins[c] * 0.965);
      }
      const y = h - mag * (h * (detailed ? 0.9 : 0.85));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, detailed ? 'rgba(16, 185, 129, 0.58)' : 'rgba(16, 185, 129, 0.42)');
    grad.addColorStop(0.55, 'rgba(56, 189, 248, 0.28)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.04)');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.78)';
    ctx.lineWidth = detailed ? 1.4 : 0.9;
    ctx.stroke();

    // Smooth Peak-Hold Spectrum Trace (detailed modal only)
    if (detailed && peakHoldBins) {
      ctx.beginPath();
      for (let c = 0; c <= cols; c++) {
        const x = (c / cols) * w;
        const y = h - Math.min(1, peakHoldBins[c] || 0) * (h * 0.9);
        if (c === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Live Time-Domain Sound Wave (Oscilloscope) overlay
  if (detailed && showWaveform && waveform && waveform.length > 0) {
    const len = waveform.length;
    ctx.beginPath();
    for (let i = 0; i < len; i += 2) {
      const x = (i / Math.max(1, len - 1)) * w;
      const sample = Math.max(-1, Math.min(1, Number(waveform[i]) || 0));
      const y = h * 0.5 - sample * (h * 0.36);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.65)';
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }

  // Zero-dB center line
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  if (detailed) {
    // Log frequency grid lines (50, 100, 500, 1k, 5k, 10k)
    [50, 100, 500, 1000, 5000, 10000].forEach((f) => {
      const x = ((Math.log10(f) - Math.log10(20)) / (Math.log10(20000) - Math.log10(20))) * w;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.font = '10px monospace';
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x + 3, h - 5);
    });
  }

  // EQ Curve fill + stroke
  ctx.beginPath();
  for (let px = 0; px <= w; px += 2) {
    const f = Math.pow(10, minLog + (px / w) * (maxLog - minLog));
    const db = evaluateEqResponseDb(eq, f);
    const y = h / 2 - (db / 18) * (h * 0.42);
    if (px === 0) ctx.moveTo(px, y);
    else ctx.lineTo(px, y);
  }
  ctx.strokeStyle = eq.enabled ? '#38bdf8' : '#475569';
  ctx.lineWidth = detailed ? 2.4 : 1.5;
  ctx.stroke();

  ctx.lineTo(w, h / 2);
  ctx.lineTo(0, h / 2);
  ctx.closePath();
  ctx.fillStyle = eq.enabled ? 'rgba(56, 189, 248, 0.18)' : 'rgba(71, 85, 105, 0.12)';
  ctx.fill();
}

export const ChannelEqThumbnail: React.FC<{
  eq: ChannelEqSettings;
  onClick: () => void;
}> = ({ eq, onClick }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (canvasRef.current) drawEqCanvas(canvasRef.current, eq, false);
  }, [eq]);

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded border border-cyan-500/30 hover:border-cyan-400 bg-slate-950 overflow-hidden transition-all group relative"
      title="Click to open Logic-style 4-Band Channel EQ"
    >
      <canvas ref={canvasRef} width={112} height={32} className="w-full h-8 block" />
      <span className="absolute top-0.5 right-1 text-[8px] font-mono font-bold text-cyan-300/80 group-hover:text-cyan-200">
        EQ
      </span>
    </button>
  );
};

export const ChannelEqModal: React.FC<{
  trackName: string;
  eq: ChannelEqSettings;
  onChange: (next: ChannelEqSettings) => void;
  onClose: () => void;
}> = ({ trackName, eq, onChange, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakHoldRef = useRef<Float32Array>(new Float32Array(256));
  const [showWaveform, setShowWaveform] = useState<boolean>(true);
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 180, y: 110 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Live 30 FPS Spectrum + Waveform + EQ Curve Redraw
  useEffect(() => {
    const release = telemetryService.acquire();
    let rafId = 0;
    const render = () => {
      if (canvasRef.current) {
        const frame = telemetryService.getFrame();
        drawEqCanvas(
          canvasRef.current,
          eq,
          true,
          frame.spectrumBins,
          frame.waveformL,
          peakHoldRef.current,
          showWaveform
        );
      }
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      release();
    };
  }, [eq, showWaveform]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      setPos({
        x: Math.max(8, Math.min(window.innerWidth - 320, dragRef.current.origX + dx)),
        y: Math.max(8, Math.min(window.innerHeight - 120, dragRef.current.origY + dy)),
      });
    };
    const onUp = () => { dragRef.current = null; };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const patch = (p: Partial<ChannelEqSettings>) => onChange({ ...eq, ...p });

  return (
    <div
      style={{ left: pos.x, top: pos.y }}
      className="fixed z-[12500] w-[660px] max-w-[95vw] bg-slate-950/95 backdrop-blur-md border border-cyan-500/50 rounded-xl shadow-[0_24px_70px_rgba(0,0,0,0.85)] overflow-hidden text-slate-100"
    >
      <div
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).tagName === 'BUTTON') return;
          dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
        }}
        className="flex items-center justify-between px-4 py-2.5 bg-slate-900 border-b border-slate-800 cursor-move select-none"
        title="Drag to move Channel EQ window anywhere"
      >
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-black uppercase tracking-wider text-cyan-400">
              🎛️ Channel EQ — {trackName}
            </span>
            <button
              type="button"
              onClick={() => patch({ enabled: !eq.enabled })}
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                eq.enabled ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'
              }`}
            >
              {eq.enabled ? 'ON' : 'BYPASS'}
            </button>
            <button
              type="button"
              onClick={() => patch({ phaseInvert: !eq.phaseInvert })}
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                eq.phaseInvert ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'
              }`}
              title="Phase Invert (Ø)"
            >
              Ø Phase
            </button>
            <button
              type="button"
              onClick={() => setShowWaveform((v) => !v)}
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                showWaveform ? 'bg-purple-500/80 text-slate-950' : 'bg-slate-800 text-slate-400'
              }`}
              title="Toggle live time-domain sound wave overlay"
            >
              ∿ Wave
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            {Object.keys(LOGIC_EQ_PRESETS).map((presetName) => (
              <button
                key={presetName}
                type="button"
                onClick={() => patch({ enabled: true, ...LOGIC_EQ_PRESETS[presetName] })}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-cyan-900 text-[10px] font-mono text-cyan-200"
              >
                {presetName}
              </button>
            ))}
            <button
              type="button"
              onClick={onClose}
              className="ml-2 px-2 py-0.5 rounded bg-rose-900/70 hover:bg-rose-700 text-xs font-bold"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="p-4 space-y-4">
          <canvas ref={canvasRef} width={620} height={180} className="w-full h-44 rounded-lg border border-slate-800 block" />

          <div className="grid grid-cols-4 gap-3 text-xs font-mono">
            {/* HPF */}
            <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-rose-400 font-bold">HPF</span>
                <input
                  type="checkbox"
                  checked={eq.hpfEnabled}
                  onChange={(e) => patch({ hpfEnabled: e.target.checked })}
                  className="accent-rose-400"
                />
              </div>
              <label className="block">
                <span className="text-[10px] text-slate-400">Freq: {Math.round(eq.hpfFreq)} Hz</span>
                <input
                  type="range"
                  min={20}
                  max={400}
                  value={eq.hpfFreq}
                  onChange={(e) => patch({ hpfFreq: Number(e.target.value) })}
                  className="w-full accent-rose-400"
                />
              </label>
            </div>

            {/* Low Shelf */}
            <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800 space-y-2">
              <span className="text-amber-400 font-bold block">LOW SHELF</span>
              <label className="block">
                <span className="text-[10px] text-slate-400">Freq: {Math.round(eq.lowFreq)} Hz</span>
                <input
                  type="range"
                  min={40}
                  max={300}
                  value={eq.lowFreq}
                  onChange={(e) => patch({ lowFreq: Number(e.target.value) })}
                  className="w-full accent-amber-400"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Gain: {eq.lowGainDb.toFixed(1)} dB</span>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={0.5}
                  value={eq.lowGainDb}
                  onChange={(e) => patch({ lowGainDb: Number(e.target.value) })}
                  className="w-full accent-amber-400"
                />
              </label>
            </div>

            {/* Mid Bell */}
            <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800 space-y-1.5">
              <span className="text-emerald-400 font-bold block">MID BELL</span>
              <label className="block">
                <span className="text-[10px] text-slate-400">Freq: {Math.round(eq.midFreq)} Hz</span>
                <input
                  type="range"
                  min={200}
                  max={6000}
                  step={20}
                  value={eq.midFreq}
                  onChange={(e) => patch({ midFreq: Number(e.target.value) })}
                  className="w-full accent-emerald-400"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Gain: {eq.midGainDb.toFixed(1)} dB</span>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={0.5}
                  value={eq.midGainDb}
                  onChange={(e) => patch({ midGainDb: Number(e.target.value) })}
                  className="w-full accent-emerald-400"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Q: {eq.midQ.toFixed(2)}</span>
                <input
                  type="range"
                  min={0.3}
                  max={6}
                  step={0.1}
                  value={eq.midQ}
                  onChange={(e) => patch({ midQ: Number(e.target.value) })}
                  className="w-full accent-emerald-400"
                />
              </label>
            </div>

            {/* High Shelf */}
            <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800 space-y-2">
              <span className="text-cyan-400 font-bold block">HIGH SHELF</span>
              <label className="block">
                <span className="text-[10px] text-slate-400">Freq: {Math.round(eq.highFreq)} Hz</span>
                <input
                  type="range"
                  min={2000}
                  max={16000}
                  step={100}
                  value={eq.highFreq}
                  onChange={(e) => patch({ highFreq: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Gain: {eq.highGainDb.toFixed(1)} dB</span>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={0.5}
                  value={eq.highGainDb}
                  onChange={(e) => patch({ highGainDb: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </label>
            </div>
        </div>
      </div>
    </div>
  );
};
