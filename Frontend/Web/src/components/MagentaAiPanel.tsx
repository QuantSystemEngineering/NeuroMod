import React, { useState, useRef } from 'react';
import { midiEngine } from '../core/MidiEngine';
import { magentaService } from '../core/MagentaService';
import { audioContextManager } from '../audio/AudioContextManager';
import { localOnnxSidecar, type SidecarHealth } from '../services/LocalOnnxSidecarService';

interface MagentaAiPanelProps {
  bpm?: number;
  onLog?: (msg: string, type?: 'info' | 'error' | 'success') => void;
  onNotesCommitted?: (trackIndex: number) => void;
  onOpenArrange?: () => void;
}

export const MagentaAiPanel: React.FC<MagentaAiPanelProps> = ({ bpm = 174, onLog, onNotesCommitted, onOpenArrange }) => {
  const [temperature, setTemperature] = useState<number>(1.0);
  const [status, setStatus] = useState<string>('Ready (Lazy-loads on first click)');
  const [busy, setBusy] = useState<boolean>(false);
  const [targetTrackIdx, setTargetTrackIdx] = useState<number>(0);
  const [sidecarUrl, setSidecarUrl] = useState<string>(() => localOnnxSidecar.getEndpoint());
  const [sidecarHealth, setSidecarHealth] = useState<SidecarHealth | null>(null);
  const [sidecarChecking, setSidecarChecking] = useState<boolean>(false);
  const audioInputRef = useRef<HTMLInputElement>(null);

  const pingSidecar = async () => {
    setSidecarChecking(true);
    localOnnxSidecar.setEndpoint(sidecarUrl);
    const res = await localOnnxSidecar.checkHealth(1500);
    setSidecarHealth(res);
    setSidecarChecking(false);
    onLog?.(
      res.online
        ? `🐍 Local ONNX/DDSP Sidecar online (${res.latencyMs ?? 0}ms) — models: ${res.models.join(', ')}`
        : `🐍 Local ONNX/DDSP Sidecar offline (${res.error || 'unreachable'}) — using built-in DSP fallback`,
      res.online ? 'success' : 'info'
    );
  };

  const tracks = midiEngine.getTracks();

  const getSafeTarget = () => {
    const tList = midiEngine.getTracks();
    const idx = targetTrackIdx >= 0 && targetTrackIdx < tList.length ? targetTrackIdx : 0;
    return { idx, track: tList[idx] };
  };

  const runContinue = async () => {
    const { idx, track } = getSafeTarget();
    if (!track) return;
    setBusy(true);
    try {
      const seed = track.notes.length > 0
        ? track.notes
        : [{ id: 'seed_1', note: 38, velocity: 0.85, start: 0, duration: 0.5, track: idx, channel: track.channel }];
      const continued = await magentaService.continueClip({
        notes: seed,
        trackIndex: idx,
        channel: track.channel,
        bpm,
        temperature,
        onStatus: setStatus,
      });
      continued.forEach((n) => midiEngine.addNote(track.id, n));
      onNotesCommitted?.(idx);
      setStatus(`✅ Added ${continued.length} notes to "${track.name}" — open Arrange or MIDI Editor to view & play!`);
      onLog?.(`🧠 Magenta ImprovRNN added ${continued.length} continuation notes to ${track.name}`, 'success');
    } catch (err: any) {
      setStatus(`Error: ${err?.message || 'Failed to load model'}`);
      onLog?.(`❌ Magenta Continue error: ${err?.message || err}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const runMorph = async () => {
    const { idx, track } = getSafeTarget();
    if (!track) return;
    const tList = midiEngine.getTracks();
    const otherTrack = tList.find((t, i) => i !== idx && t.notes.length > 0);
    const notesA = track.notes.length > 0
      ? track.notes
      : [{ id: 'm_a', note: 38, velocity: 0.85, start: 0, duration: 0.5, track: idx, channel: track.channel }];
    const notesB = otherTrack ? otherTrack.notes : notesA.map((n) => ({ ...n, note: Math.min(127, n.note + 7) }));
    const isDrums = track.channel === 10 || track.channel === 11 || track.channel === 12;

    setBusy(true);
    try {
      const morphed = await magentaService.interpolateClips({
        notesA,
        notesB,
        trackIndex: idx,
        channel: track.channel,
        bpm,
        isDrums,
        numInterpolations: 4,
        temperature,
        onStatus: setStatus,
      });
      morphed.forEach((n) => midiEngine.addNote(track.id, n));
      onNotesCommitted?.(idx);
      setStatus(`✅ Morphed ${morphed.length} notes onto "${track.name}" — open Arrange or MIDI Editor!`);
      onLog?.(`🔀 Magenta MusicVAE morphed ${morphed.length} notes onto ${track.name}`, 'success');
    } catch (err: any) {
      setStatus(`Error: ${err?.message || 'Failed to load MusicVAE'}`);
      onLog?.(`❌ Magenta Morph error: ${err?.message || err}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const runGrooVaeHumanize = async () => {
    const tList = midiEngine.getTracks();
    const drumIdx = tList.findIndex((t) => t.channel === 10 || t.channel === 11 || t.name.toLowerCase().includes('drum'));
    if (drumIdx < 0) {
      setStatus('No drum track found to humanize');
      return;
    }
    const target = tList[drumIdx];
    setBusy(true);
    try {
      const humanized = await magentaService.humanizeDrums({
        notes: target.notes,
        trackIndex: drumIdx,
        channel: target.channel,
        bpm,
        temperature: Math.min(1.0, temperature * 0.8),
        onStatus: setStatus,
      });
      [...target.notes].forEach((n) => midiEngine.removeNote(target.id, n.id));
      humanized.forEach((n) => midiEngine.addNote(target.id, n));
      onNotesCommitted?.(drumIdx);
      setStatus(`✅ Humanized ${humanized.length} drum hits on "${target.name}"!`);
      onLog?.(`🥁 Magenta GrooVAE humanized ${humanized.length} drum hits on ${target.name}`, 'success');
    } catch (err: any) {
      setStatus(`Error: ${err?.message || 'Failed to load GrooVAE'}`);
      onLog?.(`❌ Magenta GrooVAE error: ${err?.message || err}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAudioToMidiFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const { idx, track } = getSafeTarget();
    if (!track) return;
    setBusy(true);
    try {
      setStatus(`Decoding ${file.name}...`);
      const buf = await file.arrayBuffer();
      const audioCtx = await audioContextManager.ensureRunning();
      if (!audioCtx) throw new Error('AudioContext unavailable');
      const decoded = await audioCtx.decodeAudioData(buf);
      const notes = await magentaService.transcribeAudioBuffer({
        audioBuffer: decoded,
        trackIndex: idx,
        channel: track.channel,
        bpm,
        onStatus: setStatus,
      });
      notes.forEach((n) => midiEngine.addNote(track.id, n));
      onNotesCommitted?.(idx);
      setStatus(`✅ Transcribed ${notes.length} notes from ${file.name} onto "${track.name}"!`);
      onLog?.(`🎹 Magenta Onsets & Frames transcribed ${notes.length} notes from ${file.name} onto ${track.name}`, 'success');
    } catch (err: any) {
      setStatus(`Error: ${err?.message || 'Transcription failed'}`);
      onLog?.(`❌ Magenta Audio-to-MIDI error: ${err?.message || err}`, 'error');
    } finally {
      setBusy(false);
      if (audioInputRef.current) audioInputRef.current.value = '';
    }
  };

  return (
    <div className="bg-[#0c0a16] border border-purple-500/40 rounded-xl p-4 space-y-3 font-mono">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
        <span className="text-sm font-black text-purple-300 uppercase tracking-wider">
          🧠 Google Magenta AI Studio (ImprovRNN • MusicVAE • GrooVAE • Onsets &amp; Frames)
        </span>
        <div className="flex items-center space-x-2">
          <span className="text-[11px] px-2 py-0.5 rounded bg-cyan-950/80 border border-cyan-500/40 text-cyan-300">
            {status}
          </span>
          {onOpenArrange && (
            <button
              type="button"
              onClick={onOpenArrange}
              className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-black text-[10px] font-black transition"
              title="Jump to Arrange Matrix to see and play your generated Magenta notes"
            >
              📊 View in Arrange
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
        <div className="flex items-center space-x-2 bg-[#120f20] p-2 rounded-lg border border-white/10">
          <span className="text-gray-400">Target Track:</span>
          <select
            value={targetTrackIdx}
            onChange={(e) => setTargetTrackIdx(Number(e.target.value))}
            className="flex-1 bg-[#0b0914] border border-purple-700/60 rounded px-2 py-1 text-emerald-300 outline-none"
            title="Choose which MIDI track receives generated or transcribed Magenta notes"
          >
            {tracks.map((t, idx) => (
              <option key={t.id} value={idx}>
                {t.name} (Ch {t.channel} • {t.notes.length}n)
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center space-x-2 bg-[#120f20] p-2 rounded-lg border border-white/10">
          <span className="text-gray-400">Creativity (Temp)</span>
          <input
            type="range"
            min="0.4"
            max="1.5"
            step="0.05"
            value={temperature}
            onChange={(e) => setTemperature(parseFloat(e.target.value))}
            className="flex-1 h-1.5 bg-gray-700 accent-purple-400 rounded cursor-pointer"
            title={`Magenta Sampling Temperature (${temperature.toFixed(2)})`}
          />
          <span className="text-purple-200 w-10 text-right font-bold">{temperature.toFixed(2)}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs font-bold">
        <button
          type="button"
          disabled={busy}
          onClick={() => void runContinue()}
          className="py-2.5 px-3 rounded-lg bg-purple-950/80 hover:bg-purple-800 disabled:opacity-50 border border-purple-500/50 text-purple-100 transition"
          title="Use Magenta ImprovRNN to continue your bass/melody track with chord conditioning"
        >
          ✨ Continue (ImprovRNN)
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runMorph()}
          className="py-2.5 px-3 rounded-lg bg-fuchsia-950/80 hover:bg-fuchsia-800 disabled:opacity-50 border border-fuchsia-500/50 text-fuchsia-100 transition"
          title="Morph in latent space between target track and another track using MusicVAE"
        >
          🔀 Morph A→B (MusicVAE)
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runGrooVaeHumanize()}
          className="py-2.5 px-3 rounded-lg bg-emerald-950/80 hover:bg-emerald-800 disabled:opacity-50 border border-emerald-500/50 text-emerald-100 transition"
          title="Use Magenta GrooVAE to add live drummer micro-timing & velocity dynamics"
        >
          🥁 Humanize (GrooVAE)
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => audioInputRef.current?.click()}
          className="py-2.5 px-3 rounded-lg bg-sky-950/80 hover:bg-sky-800 disabled:opacity-50 border border-sky-500/50 text-sky-100 transition"
          title="Transcribe a WAV/MP3/OGG/FLAC audio file into MIDI notes using Magenta Onsets & Frames"
        >
          🎹 Audio→MIDI (Onsets)
        </button>
        <input
          ref={audioInputRef}
          type="file"
          accept=".wav,.mp3,.ogg,.flac"
          onChange={(e) => void handleAudioToMidiFile(e)}
          className="hidden"
        />
      </div>

      {/* MAGENTA-004: Tier 2 Local Python/ONNX Sidecar Bridge (DDSP / MT3 / Magenta RT) */}
      <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-bold text-slate-300">🐍 Tier 2 Local ONNX/DDSP Sidecar</span>
          <span
            className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
              sidecarHealth?.online
                ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                : 'bg-slate-900 text-slate-400 border-slate-700'
            }`}
          >
            {sidecarHealth?.online
              ? `ONLINE (${sidecarHealth.latencyMs ?? 0}ms)`
              : 'OFFLINE (Built-in DSP Fallback)'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={sidecarUrl}
            onChange={(e) => setSidecarUrl(e.target.value)}
            aria-label="Local ONNX Sidecar URL"
            className="bg-slate-900/90 border border-slate-700 rounded px-2 py-0.5 text-[10px] font-mono text-slate-200 w-44"
          />
          <button
            type="button"
            disabled={sidecarChecking}
            onClick={() => void pingSidecar()}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-600 text-slate-100 font-semibold transition"
          >
            {sidecarChecking ? 'Pinging...' : 'Ping Sidecar'}
          </button>
        </div>
      </div>
    </div>
  );
};
