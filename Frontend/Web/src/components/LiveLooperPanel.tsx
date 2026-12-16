import React, { useState, useEffect, useCallback } from 'react';
import { JuceBridge } from '../services/JuceBridge';

interface LooperSlotState {
  index: number;
  state: number; // 0=Empty, 1=Rec, 2=Play, 3=Overdub, 4=Stopped
  lengthSamples: number;
  playheadNorm: number;
  volume: number;
  rate: number;
  reversed: boolean;
  muted: boolean;
}

const DEFAULT_SLOTS: LooperSlotState[] = Array.from({ length: 8 }, (_, index) => ({
  index,
  state: 0,
  lengthSamples: 0,
  playheadNorm: 0,
  volume: 0.85,
  rate: 1.0,
  reversed: false,
  muted: false,
}));

const STATE_LABELS: Record<number, { label: string; color: string }> = {
  0: { label: 'EMPTY', color: 'text-gray-500 border-white/10 bg-[#0d1019]' },
  1: { label: '● REC', color: 'text-red-300 border-red-500 bg-red-950/60 animate-pulse' },
  2: { label: '▶ PLAY', color: 'text-emerald-300 border-emerald-500 bg-emerald-950/50' },
  3: { label: '◉ OVD', color: 'text-amber-300 border-amber-500 bg-amber-950/50' },
  4: { label: '■ STOP', color: 'text-sky-300 border-sky-500/50 bg-sky-950/40' },
};

export const LiveLooperPanel: React.FC<{ onLog?: (msg: string, type?: string) => void }> = ({ onLog }) => {
  const [slots, setSlots] = useState<LooperSlotState[]>(DEFAULT_SLOTS);
  const [grabBars, setGrabBars] = useState<number>(2);
  const [chromaticMode, setChromaticMode] = useState<boolean>(false);
  const [snapshots, setSnapshots] = useState<Array<Array<{ volume: number; rate: number; reversed: boolean; muted: boolean }> | null>>(
    Array.from({ length: 8 }, () => null)
  );
  const [activeSnapshot, setActiveSnapshot] = useState<number | null>(null);

  const handleSaveOrRecallSnapshot = async (snapIdx: number, forceSave: boolean) => {
    const existing = snapshots[snapIdx];
    if (!existing || forceSave) {
      const captured = slots.map((s) => ({ volume: s.volume, rate: s.rate, reversed: s.reversed, muted: s.muted }));
      setSnapshots((prev) => prev.map((x, i) => (i === snapIdx ? captured : x)));
      setActiveSnapshot(snapIdx);
      onLog?.(`💾 Saved Looper Scene Snapshot ${snapIdx + 1}`, 'success');
      return;
    }
    setActiveSnapshot(snapIdx);
    const jb = JuceBridge.getInstance();
    for (let i = 0; i < existing.length && i < slots.length; i++) {
      const target = existing[i];
      if (jb.isNative()) {
        await jb.looperSetSlotVolume(i, target.volume);
        if (target.reversed !== slots[i].reversed) await jb.looperSetSlotAction(i, 'reverse');
        if (target.muted !== slots[i].muted) await jb.looperSetSlotAction(i, 'mute');
        await jb.looperSetSlotAction(i, target.rate < 0.75 ? 'half' : target.rate > 1.5 ? 'double' : 'normal');
      }
    }
    onLog?.(`🎭 Recalled Looper Scene Snapshot ${snapIdx + 1}`, 'info');
  };

  const handleRandomizeAll = async () => {
    const jb = JuceBridge.getInstance();
    const rates: Array<'half' | 'normal' | 'double'> = ['half', 'normal', 'normal', 'double'];
    for (let i = 0; i < slots.length; i++) {
      if (slots[i].lengthSamples <= 64) continue;
      if (jb.isNative()) {
        if (Math.random() < 0.35) await jb.looperSetSlotAction(i, 'reverse');
        await jb.looperSetSlotAction(i, rates[Math.floor(Math.random() * rates.length)]);
      }
    }
    onLog?.('🎲 RND ALL: Randomized active looper slot rates & reverse states!', 'success');
  };

  const pollState = useCallback(async () => {
    try {
      const jb = JuceBridge.getInstance();
      if (!jb.isNative()) return;
      const list = await jb.looperGetState();
      if (Array.isArray(list) && list.length === 8) {
        setSlots(list);
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    void pollState();
    const id = setInterval(() => void pollState(), 120);
    return () => clearInterval(id);
  }, [pollState]);

  const sendAction = async (slotIdx: number, action: 'record' | 'overdub' | 'play' | 'stop' | 'clear' | 'reverse' | 'half' | 'double' | 'normal' | 'mute') => {
    const jb = JuceBridge.getInstance();
    if (jb.isNative()) {
      await jb.looperSetSlotAction(slotIdx, action);
      void pollState();
    }
    onLog?.(`🔁 Looper Slot ${slotIdx + 1}: ${action.toUpperCase()}`, 'info');
  };

  const handleRetroGrab = async (slotIdx: number) => {
    const jb = JuceBridge.getInstance();
    if (jb.isNative()) {
      const ok = await jb.looperRetroGrab(slotIdx, grabBars);
      if (ok) {
        onLog?.(`⏪ Retro-Grabbed last ${grabBars} bar(s) into Loop Slot ${slotIdx + 1}`, 'success');
        void pollState();
      }
    }
  };

  const handleBounce = async (slotIdx: number) => {
    const jb = JuceBridge.getInstance();
    if (jb.isNative()) {
      const res = await jb.looperBounceToTrack(slotIdx, 0);
      if (res?.success) {
        onLog?.(`🌊 Bounced Loop Slot ${slotIdx + 1} to Audio Track 1 (${res.clipId})`, 'success');
      }
    }
  };

  return (
    <div className="bg-[#0b0d16] border border-cyan-500/30 rounded-xl p-3 space-y-3 font-mono">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div className="flex items-center space-x-2">
          <span className="text-sm font-black text-cyan-300 uppercase tracking-wider">
            🔁 8-Slot Stereo Live Looper &amp; Retro-Grab
          </span>
          <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700/60">
            30s History Active
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <button
            type="button"
            onClick={() => setChromaticMode((v) => !v)}
            className={`px-2 py-0.5 rounded border font-bold transition ${
              chromaticMode ? 'bg-fuchsia-500 text-black border-fuchsia-300' : 'bg-[#131726] text-fuchsia-300 border-fuchsia-700/50'
            }`}
            title="Toggle Chromatic Sampler Trigger Mode (play active looper slot pitched across MIDI keyboard)"
          >
            🎹 {chromaticMode ? 'Chromatic ON' : 'Loop Mode'}
          </button>
          <button
            type="button"
            onClick={() => void handleRandomizeAll()}
            className="px-2 py-0.5 rounded border font-bold bg-amber-950/80 hover:bg-amber-800 border-amber-500/60 text-amber-200 transition"
            title="RND ALL: Randomize rate (½x / 1x / 2x) and reverse on active looper slots"
          >
            🎲 RND ALL
          </button>
          <span className="text-gray-400 ml-1">Grab:</span>
          {[1, 2, 4, 8].map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setGrabBars(b)}
              className={`px-2 py-0.5 rounded border font-bold transition ${
                grabBars === b
                  ? 'bg-cyan-500 text-black border-cyan-300'
                  : 'bg-[#131726] text-gray-300 border-white/10 hover:border-cyan-400'
              }`}
              title={`Set Retrospective Capture length to ${b} bar(s)`}
            >
              {b} Bar{b > 1 ? 's' : ''}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#080a12] px-2.5 py-1.5 rounded-lg border border-white/10 text-[9px]">
        <span className="text-purple-300 font-bold uppercase">🎭 8 Scene Snapshots (Click = Recall • Shift+Click = Save):</span>
        <div className="flex items-center gap-1">
          {snapshots.map((snap, idx) => (
            <button
              key={idx}
              type="button"
              onClick={(e) => void handleSaveOrRecallSnapshot(idx, e.shiftKey)}
              className={`w-6 h-6 rounded border font-bold transition ${
                activeSnapshot === idx
                  ? 'bg-purple-500 text-white border-purple-200'
                  : snap
                  ? 'bg-purple-950/80 text-purple-200 border-purple-500/50 hover:bg-purple-800'
                  : 'bg-[#121522] text-gray-500 border-white/10 hover:text-gray-200'
              }`}
              title={snap ? `Scene ${idx + 1} Saved (Click to recall, Shift+Click to overwrite)` : `Scene ${idx + 1} Empty (Click to save current looper state)`}
            >
              {idx + 1}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {slots.map((slot) => {
          const meta = STATE_LABELS[slot.state] || STATE_LABELS[0];
          const hasAudio = slot.lengthSamples > 64;
          return (
            <div
              key={slot.index}
              className={`rounded-lg border p-2.5 flex flex-col justify-between space-y-2 transition ${meta.color}`}
            >
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-black text-white">SLOT {slot.index + 1}</span>
                <span className="font-bold">{meta.label}</span>
              </div>

              {/* Loop Playhead Progress Bar */}
              <div className="h-2 w-full bg-black/60 rounded overflow-hidden border border-white/10">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-75"
                  style={{ width: `${hasAudio ? Math.round(slot.playheadNorm * 100) : 0}%` }}
                />
              </div>

              {/* Transport Buttons */}
              <div className="grid grid-cols-4 gap-1 text-[9px] font-bold">
                <button
                  type="button"
                  onClick={() => void sendAction(slot.index, slot.state === 1 ? 'play' : 'record')}
                  className={`py-1 rounded border ${
                    slot.state === 1 ? 'bg-red-600 text-white border-red-300' : 'bg-[#141826] text-red-300 border-white/10 hover:border-red-400'
                  }`}
                  title="Record live audio into this loop slot (click again to close loop and play)"
                >
                  REC
                </button>
                <button
                  type="button"
                  onClick={() => void sendAction(slot.index, slot.state === 2 ? 'stop' : 'play')}
                  className="py-1 rounded border bg-[#141826] text-emerald-300 border-white/10 hover:border-emerald-400"
                  title="Play or Stop this loop slot"
                >
                  {slot.state === 2 ? 'STOP' : 'PLAY'}
                </button>
                <button
                  type="button"
                  onClick={() => void sendAction(slot.index, 'overdub')}
                  className={`py-1 rounded border ${
                    slot.state === 3 ? 'bg-amber-500 text-black border-amber-300' : 'bg-[#141826] text-amber-300 border-white/10 hover:border-amber-400'
                  }`}
                  title="Overdub live audio onto this loop"
                >
                  OVD
                </button>
                <button
                  type="button"
                  onClick={() => void sendAction(slot.index, 'clear')}
                  className="py-1 rounded border bg-[#141826] text-gray-400 border-white/10 hover:text-white"
                  title="Clear this loop slot"
                >
                  CLR
                </button>
              </div>

              {/* Speed / Reverse / Mute */}
              <div className="grid grid-cols-4 gap-1 text-[9px] font-bold">
                <button
                  type="button"
                  onClick={() => void sendAction(slot.index, 'reverse')}
                  className={`py-0.5 rounded border ${
                    slot.reversed ? 'bg-purple-500 text-white border-purple-300' : 'bg-[#121521] text-gray-400 border-white/10'
                  }`}
                  title="Reverse loop playback"
                >
                  REV
                </button>
                <button
                  type="button"
                  onClick={() => void sendAction(slot.index, slot.rate < 0.75 ? 'normal' : 'half')}
                  className={`py-0.5 rounded border ${
                    slot.rate < 0.75 ? 'bg-cyan-500 text-black border-cyan-300' : 'bg-[#121521] text-gray-400 border-white/10'
                  }`}
                  title="Half-Speed (0.5x)"
                >
                  ½×
                </button>
                <button
                  type="button"
                  onClick={() => void sendAction(slot.index, slot.rate > 1.5 ? 'normal' : 'double')}
                  className={`py-0.5 rounded border ${
                    slot.rate > 1.5 ? 'bg-cyan-500 text-black border-cyan-300' : 'bg-[#121521] text-gray-400 border-white/10'
                  }`}
                  title="Double-Speed (2.0x)"
                >
                  2×
                </button>
                <button
                  type="button"
                  onClick={() => void sendAction(slot.index, 'mute')}
                  className={`py-0.5 rounded border ${
                    slot.muted ? 'bg-red-700 text-white border-red-400' : 'bg-[#121521] text-gray-400 border-white/10'
                  }`}
                  title="Mute this loop slot"
                >
                  M
                </button>
              </div>

              {/* Volume Slider */}
              <div className="flex items-center space-x-1.5 text-[9px]">
                <span className="text-gray-400">VOL</span>
                <input
                  type="range"
                  min="0"
                  max="1.25"
                  step="0.01"
                  value={slot.volume}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setSlots((prev) => prev.map((s) => (s.index === slot.index ? { ...s, volume: v } : s)));
                    const jb = JuceBridge.getInstance();
                    if (jb.isNative()) void jb.looperSetSlotVolume(slot.index, v);
                  }}
                  className="flex-1 h-1 bg-gray-700 accent-cyan-400 rounded cursor-pointer"
                  title={`Slot ${slot.index + 1} Volume (${Math.round(slot.volume * 100)}%)`}
                />
              </div>

              {/* Retro-Grab & Bounce-to-Arrange */}
              <div className="grid grid-cols-2 gap-1 text-[9px] font-bold">
                <button
                  type="button"
                  onClick={() => void handleRetroGrab(slot.index)}
                  className="py-1 rounded bg-purple-950/80 hover:bg-purple-800 border border-purple-500/50 text-purple-200"
                  title={`Retro-Grab the last ${grabBars} bar(s) from the 30s history buffer into Slot ${slot.index + 1}`}
                >
                  ⏪ Grab {grabBars}B
                </button>
                <button
                  type="button"
                  disabled={!hasAudio}
                  onClick={() => void handleBounce(slot.index)}
                  className="py-1 rounded bg-sky-950/80 hover:bg-sky-800 disabled:opacity-40 border border-sky-500/50 text-sky-200"
                  title="Bounce this loop directly into Arrange Audio Track 1 as a waveform clip"
                >
                  🌊 To Track
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
