import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  ModSource,
  ModDestination,
  ModSlotDto,
  MOD_SOURCES,
  MOD_DESTINATIONS
} from '../types/ModulationMatrixTypes';
import { JuceBridge } from '../services/JuceBridge';
import { MidiLearnable } from './controls/MidiLearnable';

interface ModulationMatrixTabProps {
  onLog?: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

type Bank = 'A' | 'B' | 'C' | 'D' | 'All';
type ViewMode = 'list' | 'grid';

export const ModulationMatrixTab: React.FC<ModulationMatrixTabProps> = ({ onLog }) => {
  const [slots, setSlots] = useState<ModSlotDto[]>(() =>
    Array.from({ length: 64 }, (_, i) => ({
      index: i,
      source: i === 0 ? ModSource.LFO1 : i === 1 ? ModSource.Macro1 : i === 2 ? ModSource.MSEG1 : ModSource.None,
      destination: i === 0 ? ModDestination.ReeseCutoff : i === 1 ? ModDestination.ReeseDrive : i === 2 ? ModDestination.Sub808PitchDecay : ModDestination.None,
      amount: i === 0 ? 0.65 : i === 1 ? 0.45 : i === 2 ? 0.8 : 0.0,
      enabled: true
    }))
  );

  const [activeBank, setActiveBank] = useState<Bank>('A');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // GDAW-001: Chaotic Attractor Bank & Live Phase Scope state
  const [chaosRateHz, setChaosRateHz] = useState<number>(1.8);
  const [chaosAmount, setChaosAmount] = useState<number>(0.75);
  const [chaosFrozen, setChaosFrozen] = useState<boolean>(false);
  const [chaosSeed, setChaosSeed] = useState<number>(1740174);
  const chaosCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chaosTrailRef = useRef<Array<{ x: number; y: number; r: number; h: number }>>([]);

  // Throttle timer map for high-frequency slider scrub
  const throttleTimers = useRef<Map<number, number>>(new Map());
  const onLogRef = useRef(onLog);
  onLogRef.current = onLog;

  // Load initial matrix state from JUCE bridge (mount-only to prevent parent log callback loops)
  useEffect(() => {
    let mounted = true;
    JuceBridge.getInstance()
      .getModMatrixState()
      .then((loadedSlots) => {
        if (mounted && loadedSlots && loadedSlots.length === 64) {
          setSlots(loadedSlots);
          onLogRef.current?.('Loaded 64 Modulation Matrix slots from native DSP', 'info');
        }
      })
      .catch((err) => {
        console.warn('[ModMatrixTab] Failed loading native matrix state:', err);
      });

    return () => {
      mounted = false;
      // Clear any pending timers
      throttleTimers.current.forEach((t) => window.clearTimeout(t));
      throttleTimers.current.clear();
    };
  }, []);

  // GDAW-001: Poll chaotic attractor state & render 2D phase-portrait + trace scope
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      // PERF-P11-001/002: Skip IPC polling when backgrounded or frozen
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const st = await JuceBridge.getInstance().getChaosState();
        if (!alive || !st) return;
        setChaosSeed(st.seed);
        const trail = chaosTrailRef.current;
        trail.push({ x: st.lorenz, y: st.lorenzY, r: st.rossler, h: st.henon });
        if (trail.length > 64) trail.shift();

        const canvas = chaosCanvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const w = canvas.width;
            const h = canvas.height;
            ctx.fillStyle = '#090910';
            ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = 'rgba(255,255,255,0.06)';
            ctx.beginPath();
            ctx.moveTo(0, h / 2);
            ctx.lineTo(w, h / 2);
            ctx.stroke();

            // Lorenz trace (rose)
            ctx.strokeStyle = '#fb7185';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            trail.forEach((pt, i) => {
              const px = (i / 63) * w;
              const py = h / 2 - pt.x * (h * 0.42);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            ctx.stroke();

            // Rössler trace (cyan)
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            trail.forEach((pt, i) => {
              const px = (i / 63) * w;
              const py = h / 2 - pt.r * (h * 0.42);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            ctx.stroke();

            // Hénon stepped dots (amber)
            ctx.fillStyle = '#fb923c';
            trail.forEach((pt, i) => {
              if (i % 4 === 0) {
                const px = (i / 63) * w;
                const py = h / 2 - pt.h * (h * 0.42);
                ctx.fillRect(px - 1, py - 1, 2.5, 2.5);
              }
            });
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    };
    const id = window.setInterval(poll, 80);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  const updateChaos = useCallback(
    (rate: number, amt: number, frz: boolean, reseed: boolean = false) => {
      setChaosRateHz(rate);
      setChaosAmount(amt);
      setChaosFrozen(frz);
      JuceBridge.getInstance()
        .setChaosParams(rate, amt, frz, reseed)
        .catch(() => {});
      if (reseed) {
        onLogRef.current?.('Re-seeded Chaotic Attractor Bank (Lorenz / Rössler / Hénon)', 'info');
      }
    },
    []
  );

  // Dispatch slot mutation to JUCE bridge (with optional throttling)
  const dispatchSlotUpdate = useCallback((slot: ModSlotDto, immediate: boolean = false) => {
    const bridge = JuceBridge.getInstance();

    const send = () => {
      bridge
        .setModSlot(slot.index, slot.source, slot.destination, slot.amount, slot.enabled)
        .catch((err) => console.error('[ModMatrixTab] Error setting mod slot:', err));
    };

    if (immediate) {
      const existing = throttleTimers.current.get(slot.index);
      if (existing) {
        window.clearTimeout(existing);
        throttleTimers.current.delete(slot.index);
      }
      send();
    } else {
      if (!throttleTimers.current.has(slot.index)) {
        send(); // Send immediately on first touch
        const timer = window.setTimeout(() => {
          throttleTimers.current.delete(slot.index);
        }, 20); // 50 Hz max dispatch rate
        throttleTimers.current.set(slot.index, timer);
      }
    }
  }, []);

  // Update a single slot
  const handleUpdateSlot = useCallback(
    (index: number, updates: Partial<ModSlotDto>, immediate: boolean = false) => {
      setSlots((prev) => {
        const next = [...prev];
        const updated: ModSlotDto = {
          ...next[index],
          ...updates,
          amount: updates.amount !== undefined ? Math.max(-1.0, Math.min(1.0, updates.amount)) : next[index].amount
        };
        next[index] = updated;
        dispatchSlotUpdate(updated, immediate);
        return next;
      });
    },
    [dispatchSlotUpdate]
  );

  // Clear a slot
  const handleClearSlot = useCallback(
    (index: number) => {
      handleUpdateSlot(
        index,
        {
          source: ModSource.None,
          destination: ModDestination.None,
          amount: 0.0,
          enabled: true
        },
        true
      );
      if (onLog) onLog(`Cleared modulation slot #${index + 1}`, 'info');
    },
    [handleUpdateSlot, onLog]
  );

  // Invert slot depth
  const handleInvertSlot = useCallback(
    (index: number) => {
      setSlots((prev) => {
        const slot = prev[index];
        const next = [...prev];
        const updated: ModSlotDto = { ...slot, amount: -slot.amount };
        next[index] = updated;
        dispatchSlotUpdate(updated, true);
        return next;
      });
    },
    [dispatchSlotUpdate]
  );

  // Reset entire matrix
  const handleResetMatrix = useCallback(() => {
    if (window.confirm('Reset all 64 modulation matrix routes?')) {
      JuceBridge.getInstance()
        .resetModMatrix()
        .then(() => {
          setSlots(
            Array.from({ length: 64 }, (_, i) => ({
              index: i,
              source: ModSource.None,
              destination: ModDestination.None,
              amount: 0.0,
              enabled: true
            }))
          );
          if (onLog) onLog('Modulation Matrix completely reset', 'success');
        })
        .catch((err) => console.error('[ModMatrixTab] Reset error:', err));
    }
  }, [onLog]);

  // Active slots count
  const activeCount = useMemo(() => {
    return slots.filter(
      (s) => s.enabled && s.source !== ModSource.None && s.destination !== ModDestination.None
    ).length;
  }, [slots]);

  // Filter slots for the current Bank
  const visibleSlots = useMemo(() => {
    let list: ModSlotDto[] = [];
    if (activeBank === 'A') list = slots.slice(0, 16);
    else if (activeBank === 'B') list = slots.slice(16, 32);
    else if (activeBank === 'C') list = slots.slice(32, 48);
    else if (activeBank === 'D') list = slots.slice(48, 64);
    else list = slots;

    if (!searchTerm.trim()) return list;

    const term = searchTerm.toLowerCase();
    return list.filter((s) => {
      const srcName = MOD_SOURCES.find((m) => m.id === s.source)?.name.toLowerCase() || '';
      const dstName = MOD_DESTINATIONS.find((d) => d.id === s.destination)?.name.toLowerCase() || '';
      return srcName.includes(term) || dstName.includes(term) || `slot ${s.index + 1}`.includes(term);
    });
  }, [slots, activeBank, searchTerm]);

  return (
    <div className="flex flex-col h-full bg-[#030305] text-gray-200 p-4 font-mono select-none overflow-hidden">
      {/* Top Header & Master Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-purple-900/30">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-cyan-950/60 border border-cyan-500/40 text-cyan-400 font-bold shadow-lg shadow-cyan-950/50">
            ⚡
          </div>
          <div>
            <h2 className="text-base font-bold tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-purple-400 to-pink-400">
              64-SLOT DYNAMIC MODULATION MATRIX
            </h2>
            <div className="flex items-center gap-2 text-xs text-gray-400">
              <span>Sub-Block Linear Interpolation (32-sample anti-zipper)</span>
              <span>•</span>
              <span className="text-cyan-400 font-semibold">{activeCount} / 64 Active</span>
            </div>
          </div>
        </div>

        {/* GDAW-001: Chaotic Attractor & Audio-Rate Live Scope Strip */}
        <div className="flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-lg bg-[#0b0b14] border border-rose-500/25 text-[11px]">
          <div className="flex items-center gap-1.5">
            <span className="text-rose-400 font-bold">🦋 CHAOS BANK</span>
            <span className="text-gray-500 font-mono">#{chaosSeed}</span>
          </div>
          <MidiLearnable
            targetId="chaos_rate_hz"
            label="Chaos Bank Rate (Hz)"
            module="Modulation"
            onMidiValue={(n) => updateChaos(Number((0.1 + n * 19.9).toFixed(1)), chaosAmount, chaosFrozen)}
          >
          <label className="flex items-center gap-1 text-gray-300">
            <span>Rate</span>
            <input
              type="range"
              min={0.1}
              max={20}
              step={0.1}
              value={chaosRateHz}
              onChange={(e) => updateChaos(parseFloat(e.target.value), chaosAmount, chaosFrozen)}
              className="w-16 accent-rose-400"
            />
            <span className="w-10 text-right text-rose-300">{chaosRateHz.toFixed(1)}Hz</span>
          </label>
          </MidiLearnable>
          <MidiLearnable
            targetId="chaos_amount"
            label="Chaos Bank Amount"
            module="Modulation"
            onMidiValue={(n) => updateChaos(chaosRateHz, Number(n.toFixed(2)), chaosFrozen)}
          >
          <label className="flex items-center gap-1 text-gray-300">
            <span>Chaos</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={chaosAmount}
              onChange={(e) => updateChaos(chaosRateHz, parseFloat(e.target.value), chaosFrozen)}
              className="w-14 accent-pink-400"
            />
            <span className="w-8 text-right text-pink-300">{Math.round(chaosAmount * 100)}%</span>
          </label>
          </MidiLearnable>
          <MidiLearnable
            targetId="chaos_freeze"
            label="Chaos Bank Freeze"
            module="Modulation"
            mode="toggle"
            onMidiValue={(n) => updateChaos(chaosRateHz, chaosAmount, n >= 0.5)}
          >
          <button
            type="button"
            onClick={() => updateChaos(chaosRateHz, chaosAmount, !chaosFrozen)}
            className={`px-2 py-0.5 rounded border text-[10px] font-bold transition ${
              chaosFrozen
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'bg-gray-900 border-gray-700 text-gray-300 hover:border-cyan-500/50'
            }`}
            title="Freeze chaotic attractor state (Manifesto Seed-Freeze)"
          >
            {chaosFrozen ? '❄️ FROZEN' : '❄️ Freeze'}
          </button>
          </MidiLearnable>
          <button
            type="button"
            onClick={() => updateChaos(chaosRateHz, chaosAmount, chaosFrozen, true)}
            className="px-2 py-0.5 rounded border border-rose-500/40 bg-rose-950/40 text-rose-200 hover:bg-rose-900/50 text-[10px] font-bold"
            title="Re-seed Lorenz / Rössler / Hénon initial state"
          >
            🎲 Seed
          </button>
          <canvas
            ref={chaosCanvasRef}
            width={120}
            height={28}
            className="rounded border border-gray-800 bg-[#090910]"
            title="Live Lorenz (rose), Rössler (cyan), Hénon (orange) scope"
          />

          {/* UX-P10-004: 1-Click Living Modulation Quick-Patch Recipes */}
          <div className="flex flex-wrap items-center gap-1 pl-2 border-l border-rose-500/25">
            {[
              { label: '+ Lorenz → Reese Cut', src: ModSource.ChaosLorenz, dst: ModDestination.ReeseCutoff, amt: 0.45 },
              { label: '+ Rössler → Verve Cut', src: ModSource.ChaosRossler, dst: ModDestination.VerveFilterCutoff, amt: 0.5 },
              { label: '+ Audio Sub → Reese Drive', src: ModSource.AudioRateSub, dst: ModDestination.ReeseDrive, amt: 0.4 },
            ].map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => {
                  const emptyIdx = slots.findIndex((s) => s.source === ModSource.None || s.destination === ModDestination.None);
                  const targetIdx = emptyIdx >= 0 ? emptyIdx : 0;
                  handleUpdateSlot(targetIdx, { source: q.src, destination: q.dst, amount: q.amt, enabled: true }, true);
                  onLogRef.current?.(`Quick-Patched Slot #${targetIdx + 1}: ${q.label}`, 'success');
                }}
                className="px-1.5 py-0.5 rounded bg-rose-950/50 hover:bg-rose-900/60 border border-rose-500/30 text-rose-200 text-[10px] font-semibold transition"
                title="Wire this living modulation route into the next available matrix slot"
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>

        {/* Bank & View Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Bank Switcher */}
          <div className="flex items-center bg-[#07060c] p-1 rounded-lg border border-purple-900/40">
            {(['A', 'B', 'C', 'D', 'All'] as Bank[]).map((bank) => (
              <button
                key={bank}
                onClick={() => setActiveBank(bank)}
                className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                  activeBank === bank
                    ? 'bg-purple-600 text-white shadow-md shadow-purple-900/40'
                    : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
                }`}
              >
                {bank === 'All' ? 'All (64)' : `Bank ${bank} (${bank === 'A' ? '1-16' : bank === 'B' ? '17-32' : bank === 'C' ? '33-48' : '49-64'})`}
              </button>
            ))}
          </div>

          {/* View Mode Toggle */}
          <div className="flex items-center bg-[#07060c] p-1 rounded-lg border border-purple-900/40">
            <button
              onClick={() => setViewMode('list')}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                viewMode === 'list'
                  ? 'bg-cyan-600 text-white shadow-md shadow-cyan-900/40'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
              }`}
            >
              Slot Cards
            </button>
            <button
              onClick={() => setViewMode('grid')}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                viewMode === 'grid'
                  ? 'bg-cyan-600 text-white shadow-md shadow-cyan-900/40'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
              }`}
            >
              Crossbar Grid
            </button>
          </div>

          {/* Search Filter */}
          <input
            type="text"
            placeholder="Search slots..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="px-2.5 py-1 text-xs bg-[#0b0a13] border border-purple-900/40 rounded-lg text-gray-200 focus:outline-none focus:border-cyan-500 w-32"
          />

          {/* Reset Button */}
          <button
            onClick={handleResetMatrix}
            className="px-3 py-1 text-xs font-semibold rounded-lg bg-red-950/40 border border-red-800/40 text-red-400 hover:bg-red-900/50 hover:text-red-200 transition-colors"
          >
            Reset All
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto mt-4 pr-1 custom-scrollbar">
        {viewMode === 'list' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {visibleSlots.map((slot) => {
              const isAssigned =
                slot.source !== ModSource.None && slot.destination !== ModDestination.None;
              const sourceMeta = MOD_SOURCES.find((m) => m.id === slot.source) || MOD_SOURCES[0];
              const destMeta =
                MOD_DESTINATIONS.find((d) => d.id === slot.destination) || MOD_DESTINATIONS[0];

              // Depth percentages
              const percent = Math.round(slot.amount * 100);
              const isPos = slot.amount > 0;
              const isNeg = slot.amount < 0;

              return (
                <div
                  key={slot.index}
                  className={`flex flex-col p-3 rounded-xl border transition-all ${
                    !slot.enabled
                      ? 'bg-[#06050a]/60 border-gray-800/40 opacity-50'
                      : isAssigned
                      ? 'bg-[#0a0814] border-purple-800/40 shadow-lg shadow-purple-950/20'
                      : 'bg-[#06050b] border-purple-950/30 hover:border-purple-800/30'
                  }`}
                >
                  {/* Slot Header */}
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-purple-900/20">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-950/80 border border-purple-700/40 text-purple-300">
                        #{String(slot.index + 1).padStart(2, '0')}
                      </span>
                      <span className="text-[11px] font-medium text-gray-400">
                        {isAssigned ? (
                          <span className="text-gray-300">
                            {sourceMeta.category} → {destMeta.targetGroup}
                          </span>
                        ) : (
                          <span className="text-gray-600">Unassigned</span>
                        )}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      {/* Active/Bypass Toggle */}
                      <button
                        onClick={() => handleUpdateSlot(slot.index, { enabled: !slot.enabled }, true)}
                        className={`text-[10px] px-1.5 py-0.5 rounded font-semibold transition-colors ${
                          slot.enabled
                            ? 'bg-emerald-950/80 border border-emerald-600/40 text-emerald-400'
                            : 'bg-yellow-950/80 border border-yellow-600/40 text-yellow-400'
                        }`}
                        title={slot.enabled ? 'Click to bypass slot' : 'Click to enable slot'}
                      >
                        {slot.enabled ? 'ACTIVE' : 'BYP'}
                      </button>

                      {/* Clear Button */}
                      <button
                        onClick={() => handleClearSlot(slot.index)}
                        className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-white/5 hover:bg-red-950/50 hover:text-red-300 text-gray-500 transition-colors"
                        title="Clear this slot"
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  {/* Routing Selectors */}
                  <div className="flex flex-col gap-2 mb-3">
                    {/* Source Dropdown */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] uppercase tracking-wider text-gray-500 flex justify-between">
                        <span>Source</span>
                        <span className={sourceMeta.color}>{sourceMeta.category}</span>
                      </label>
                      <select
                        value={slot.source}
                        onChange={(e) =>
                          handleUpdateSlot(slot.index, { source: Number(e.target.value) }, true)
                        }
                        className="w-full text-xs bg-[#0f0d1c] border border-purple-900/40 rounded px-2 py-1 text-gray-200 focus:outline-none focus:border-cyan-500 truncate"
                      >
                        {MOD_SOURCES.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Destination Dropdown */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] uppercase tracking-wider text-gray-500 flex justify-between">
                        <span>Destination</span>
                        <span className="text-purple-400">{destMeta.targetGroup}</span>
                      </label>
                      <select
                        value={slot.destination}
                        onChange={(e) =>
                          handleUpdateSlot(slot.index, { destination: Number(e.target.value) }, true)
                        }
                        className="w-full text-xs bg-[#0f0d1c] border border-purple-900/40 rounded px-2 py-1 text-gray-200 focus:outline-none focus:border-cyan-500 truncate"
                      >
                        {MOD_DESTINATIONS.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Bipolar Depth Slider Stage */}
                  <div className="flex flex-col gap-1.5 mt-auto pt-2 border-t border-purple-900/20">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[10px] text-gray-500 uppercase tracking-wider">Depth</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleInvertSlot(slot.index)}
                          className="text-[9px] px-1 py-0.2 rounded bg-white/5 hover:bg-purple-900/40 text-purple-300 border border-purple-800/30"
                          title="Invert polarity (+/-)"
                        >
                          Inv
                        </button>
                        <button
                          onClick={() => handleUpdateSlot(slot.index, { amount: 0.0 }, true)}
                          className="text-[9px] px-1 py-0.2 rounded bg-white/5 hover:bg-gray-800 text-gray-400"
                          title="Zero depth"
                        >
                          0%
                        </button>
                        <span
                          className={`font-bold px-1.5 py-0.5 rounded text-[11px] min-w-[50px] text-right ${
                            isPos
                              ? 'text-cyan-400 bg-cyan-950/60 border border-cyan-800/40'
                              : isNeg
                              ? 'text-pink-400 bg-pink-950/60 border border-pink-800/40'
                              : 'text-gray-400 bg-gray-900/60'
                          }`}
                        >
                          {percent > 0 ? `+${percent}%` : `${percent}%`}
                        </span>
                      </div>
                    </div>

                    {/* Dual-Polarity Visual Slider Track */}
                    <div className="relative flex items-center h-5 w-full bg-[#050409] rounded-md border border-purple-950/40 px-1 overflow-hidden">
                      {/* Center zero line indicator */}
                      <div className="absolute left-1/2 top-0 bottom-0 w-0.5 bg-gray-700/80 z-10" />

                      {/* Positive fill bar: extends from 50% to right in cyan */}
                      {isPos && (
                        <div
                          className="absolute left-1/2 top-1 bottom-1 bg-gradient-to-r from-cyan-600 to-cyan-400 rounded-r shadow-sm shadow-cyan-500/50"
                          style={{ width: `${Math.min(50, slot.amount * 50)}%` }}
                        />
                      )}

                      {/* Negative fill bar: extends from 50% to left in magenta/pink */}
                      {isNeg && (
                        <div
                          className="absolute top-1 bottom-1 bg-gradient-to-l from-pink-600 to-pink-400 rounded-l shadow-sm shadow-pink-500/50"
                          style={{
                            right: '50%',
                            width: `${Math.min(50, Math.abs(slot.amount) * 50)}%`
                          }}
                        />
                      )}

                      {/* Interactive HTML Range Input overlay */}
                      <input
                        type="range"
                        min="-1.0"
                        max="1.0"
                        step="0.01"
                        value={slot.amount}
                        onChange={(e) =>
                          handleUpdateSlot(slot.index, { amount: parseFloat(e.target.value) }, false)
                        }
                        onPointerUp={(e) =>
                          handleUpdateSlot(
                            slot.index,
                            { amount: parseFloat((e.target as HTMLInputElement).value) },
                            true
                          )
                        }
                        className="relative z-20 w-full h-full opacity-0 cursor-ew-resize"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Crossbar Matrix Grid View (17 Sources x 14 Destinations) */
          <div className="overflow-x-auto pb-4">
            <div className="inline-block min-w-full align-middle">
              <table className="border-collapse text-[11px] w-full bg-[#06050b] rounded-xl overflow-hidden border border-purple-900/30">
                <thead>
                  <tr className="bg-[#0b0a16] border-b border-purple-900/40 text-gray-400">
                    <th className="p-2 text-left sticky left-0 bg-[#0b0a16] z-20 min-w-[140px]">
                      Source \ Dest
                    </th>
                    {MOD_DESTINATIONS.filter((d) => d.id !== ModDestination.None).map((dest) => (
                      <th
                        key={dest.id}
                        className="p-2 text-center font-semibold text-purple-300 min-w-[90px] border-l border-purple-900/20"
                      >
                        <div>{dest.name}</div>
                        <div className="text-[9px] text-gray-500 font-normal">
                          {dest.targetGroup}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {MOD_SOURCES.filter((s) => s.id !== ModSource.None).map((src) => (
                    <tr
                      key={src.id}
                      className="border-b border-purple-900/10 hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="p-2 font-medium sticky left-0 bg-[#080710] z-10 border-r border-purple-900/30">
                        <span className={src.color}>{src.name}</span>
                      </td>
                      {MOD_DESTINATIONS.filter((d) => d.id !== ModDestination.None).map((dest) => {
                        const route = slots.find(
                          (s) => s.source === src.id && s.destination === dest.id
                        );
                        const isAssigned = !!route;
                        const pct = route ? Math.round(route.amount * 100) : 0;

                        return (
                          <td
                            key={dest.id}
                            className="p-1 text-center border-l border-purple-900/20"
                          >
                            {isAssigned ? (
                              <button
                                onClick={() => handleInvertSlot(route.index)}
                                className={`w-full py-1 px-1 rounded text-[10px] font-bold border transition-transform active:scale-95 ${
                                  !route.enabled
                                    ? 'bg-gray-800 text-gray-400 border-gray-700'
                                    : route.amount > 0
                                    ? 'bg-cyan-950/80 border-cyan-500/50 text-cyan-300 shadow-sm shadow-cyan-900/40'
                                    : route.amount < 0
                                    ? 'bg-pink-950/80 border-pink-500/50 text-pink-300 shadow-sm shadow-pink-900/40'
                                    : 'bg-purple-950/40 border-purple-800/40 text-purple-300'
                                }`}
                                title={`Slot #${route.index + 1}: Click to invert polarity`}
                              >
                                {pct > 0 ? `+${pct}%` : `${pct}%`}
                              </button>
                            ) : (
                              <button
                                onClick={() => {
                                  // Find first empty slot and assign
                                  const emptyIdx = slots.findIndex(
                                    (s) =>
                                      s.source === ModSource.None &&
                                      s.destination === ModDestination.None
                                  );
                                  if (emptyIdx >= 0) {
                                    handleUpdateSlot(
                                      emptyIdx,
                                      {
                                        source: src.id,
                                        destination: dest.id,
                                        amount: 0.5,
                                        enabled: true
                                      },
                                      true
                                    );
                                  } else {
                                    alert('All 64 slots are full! Clear a slot first.');
                                  }
                                }}
                                className="w-full py-1 text-gray-700 hover:text-cyan-400 hover:bg-cyan-950/30 rounded text-[10px] transition-colors"
                                title="Click to route"
                              >
                                +
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
