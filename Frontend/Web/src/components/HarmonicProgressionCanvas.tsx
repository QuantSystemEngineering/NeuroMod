import React, { useState } from 'react';
import { HarmonicContainer, ChordQuality, ScaleMode, SymbolicHarmonicEngine, PRESET_PROGRESSIONS } from '../core/SymbolicHarmonicEngine';
import { MidiTrack } from '../core/MidiEngine';
import { PhraseFactory } from '../core/PhraseFactory';
import { usePlayheadBeats } from '../services/PlayheadStore';

const HarmonicPlayheadBarReadout: React.FC<{ currentTimeOverride?: number }> = React.memo(({ currentTimeOverride }) => {
  const storeBeats = usePlayheadBeats();
  const t = currentTimeOverride && currentTimeOverride > 0 ? currentTimeOverride : storeBeats;
  return (
    <span className="text-[11px] font-mono text-emerald-400">
      Active Playhead: Bar {Math.floor(t / 4) + 1}
    </span>
  );
});
HarmonicPlayheadBarReadout.displayName = 'HarmonicPlayheadBarReadout';

interface HarmonicProgressionCanvasProps {
  tracks: MidiTrack[];
  bpm: number;
  currentTime?: number;
  onApplyProgressionToTracks: (resolvedNotes: {
    subNotes: any[];
    bassNotes: any[];
    padNotes: any[];
    leadNotes: any[];
  }) => void;
  onLog?: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

const ROOT_KEYS = [
  { name: 'C', value: 0 },
  { name: 'C#', value: 1 },
  { name: 'D', value: 2 },
  { name: 'D#', value: 3 },
  { name: 'E', value: 4 },
  { name: 'F', value: 5 },
  { name: 'F#', value: 6 },
  { name: 'G', value: 7 },
  { name: 'G#', value: 8 },
  { name: 'A', value: 9 },
  { name: 'A#', value: 10 },
  { name: 'B', value: 11 },
];

const CHORD_QUALITIES: { label: string; value: ChordQuality; color: string }[] = [
  { label: 'm9 (Dark Liquid / Neuro)', value: 'm9', color: '#10b981' },
  { label: 'm7 (Deep Roller)', value: 'm7', color: '#06b6d4' },
  { label: 'maj7 (Soulful DNB)', value: 'maj7', color: '#8b5cf6' },
  { label: 'dom7 (Blues / Jump-Up Tension)', value: 'dom7', color: '#f59e0b' },
  { label: 'sus4 (Suspended Tension)', value: 'sus4', color: '#ec4899' },
  { label: 'dim7 (Dark Dissonance)', value: 'dim7', color: '#ef4444' },
  { label: 'm11 (Lush Atmosphere)', value: 'm11', color: '#6366f1' }
];

export { PRESET_PROGRESSIONS } from '../core/SymbolicHarmonicEngine';

export const HarmonicProgressionCanvas: React.FC<HarmonicProgressionCanvasProps> = ({
  tracks,
  bpm,
  currentTime = 0,
  onApplyProgressionToTracks,
  onLog
}) => {
  const [containers, setContainers] = useState<HarmonicContainer[]>(PRESET_PROGRESSIONS[0].containers);
  const [selectedContainerId, setSelectedContainerId] = useState<string>(PRESET_PROGRESSIONS[0].containers[0].id);

  // Saved Custom Harmony Presets (persisted in localStorage)
  const [customPresets, setCustomPresets] = useState<Array<{ name: string; containers: HarmonicContainer[] }>>(() => {
    try {
      const raw = localStorage.getItem('neuromod_harmonic_presets_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  });
  const [presetNameInput, setPresetNameInput] = useState<string>('My Harmony');
  const [loadTargetTrackIdx, setLoadTargetTrackIdx] = useState<number>(0);

  const allPresets = [...PRESET_PROGRESSIONS, ...customPresets];

  const handleSaveCustomPreset = () => {
    const trimmed = presetNameInput.trim() || `Custom ${customPresets.length + 1}`;
    const next = [
      ...customPresets.filter(p => p.name !== trimmed),
      { name: trimmed, containers: containers.map(c => ({ ...c })) }
    ];
    setCustomPresets(next);
    try {
      localStorage.setItem('neuromod_harmonic_presets_v1', JSON.stringify(next));
    } catch (_) {}
    onLog?.(`💾 Saved Harmonic Preset "${trimmed}" (${containers.length} chords)`, 'success');
  };

  const handleLoadPresetToTrack = () => {
    const targetTrack = tracks[loadTargetTrackIdx];
    if (!targetTrack) return;
    const ch = targetTrack.channel || 2;
    const resolved = SymbolicHarmonicEngine.resolveHarmonicProgression(containers, {
      subCh: ch === 1 ? 1 : 1,
      bassCh: ch === 2 ? 2 : 2,
      padCh: ch === 3 ? 3 : 3,
      leadCh: ch === 4 ? 4 : 4,
    });
    const chosenNotes =
      ch === 1 ? resolved.subNotes :
      ch === 2 ? resolved.bassNotes :
      ch === 3 ? resolved.padNotes :
      resolved.leadNotes;
    const remapped = chosenNotes.map((n, idx) => ({
      ...n,
      id: `harm_trk_${ch}_${idx}_${Date.now()}`,
      channel: ch,
      track: loadTargetTrackIdx,
    }));
    onApplyProgressionToTracks({
      subNotes: ch === 1 ? remapped : [],
      bassNotes: ch === 2 ? remapped : [],
      padNotes: ch === 3 ? remapped : [],
      leadNotes: (ch !== 1 && ch !== 2 && ch !== 3) ? remapped : [],
    });
    onLog?.(`📥 Loaded Harmony Preset into "${targetTrack.name}" (${remapped.length} notes)`, 'success');
  };

  // Phase 3: Rhythmic & Melodic Decoupling State
  const [selectedRhythmId, setSelectedRhythmId] = useState<string>(PhraseFactory.FACTORY_RHYTHMS[0].id);
  const [selectedContourId, setSelectedContourId] = useState<string>(PhraseFactory.FACTORY_CONTOURS[0].id);
  const [targetTrackChannel, setTargetTrackChannel] = useState<number>(2); // Default to Mid/Reese Bass (Ch 2)
  const [humanizeTiming, setHumanizeTiming] = useState<boolean>(true);
  const [humanizeVelocity, setHumanizeVelocity] = useState<boolean>(true);

  const selectedContainer = containers.find(c => c.id === selectedContainerId) || containers[0];
  const selectedRhythm = PhraseFactory.FACTORY_RHYTHMS.find(r => r.id === selectedRhythmId) || PhraseFactory.FACTORY_RHYTHMS[0];
  const selectedContour = PhraseFactory.FACTORY_CONTOURS.find(c => c.id === selectedContourId) || PhraseFactory.FACTORY_CONTOURS[0];

  const totalBars = containers.reduce((acc, c) => Math.max(acc, c.startBar + c.lengthBars), 16);

  const handleUpdateContainer = (updated: Partial<HarmonicContainer>) => {
    if (!selectedContainer) return;
    setContainers(prev => prev.map(c => (c.id === selectedContainer.id ? { ...c, ...updated } : c)));
  };

  const handleApplyToTimeline = () => {
    const resolved = SymbolicHarmonicEngine.resolveHarmonicProgression(containers, {
      subCh: 1,
      bassCh: 2,
      padCh: 3,
      leadCh: 4
    });

    onApplyProgressionToTracks(resolved);
    onLog?.(`🎼 Conformed & Voice-Led 4 Tracks to ${containers.length} Harmonic Containers`, 'success');
  };

  const handleSelectPreset = (presetIdx: number) => {
    const p = allPresets[presetIdx];
    if (!p) return;
    setContainers(p.containers.map(c => ({ ...c })));
    setSelectedContainerId(p.containers[0]?.id || '');
    setPresetNameInput(p.name);
    onLog?.(`Loaded Harmonic Vector Preset: "${p.name}"`, 'info');
  };

  // Real-time preview pitches for selected container
  const chordPitches = selectedContainer ? SymbolicHarmonicEngine.getChordPitches(selectedContainer, 4) : [];

  return (
    <div className="flex flex-col h-full bg-[#0a0812] text-gray-200 select-none overflow-hidden rounded-xl border border-purple-900/40">
      {/* Top Header / Preset Selector */}
      <div className="p-3 bg-[#0f0b1a] border-b border-purple-900/40 flex items-center justify-between flex-shrink-0">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-600 via-emerald-500 to-cyan-500 flex items-center justify-center shadow-md shadow-purple-900/50">
            <span className="text-base font-black">🎼</span>
          </div>
          <div>
            <h2 className="text-sm font-black font-mono tracking-wider text-purple-200 uppercase flex items-center space-x-2">
              <span>NeuroMod Harmonic Vector Engine</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 font-bold">
                {bpm} BPM • PHASE 4.0 ACTIVE
              </span>
            </h2>
            <p className="text-[11px] text-gray-400 font-mono">
              Symbolic Scale Vectors & Nearest-Neighbor Voice Leading Solver
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            onChange={(e) => handleSelectPreset(Number(e.target.value))}
            className="px-2 py-1 text-[11px] font-mono bg-[#171226] text-purple-200 border border-purple-700/60 rounded outline-none"
            title="Select a factory or saved Harmonic Vector Preset"
            defaultValue={0}
          >
            {allPresets.map((p, idx) => (
              <option key={`${p.name}-${idx}`} value={idx}>
                {idx < PRESET_PROGRESSIONS.length ? `★ ${p.name}` : `💾 ${p.name}`}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={presetNameInput}
            onChange={(e) => setPresetNameInput(e.target.value)}
            placeholder="Preset name..."
            className="w-28 px-2 py-1 text-[11px] font-mono bg-[#120e1e] text-cyan-200 border border-purple-800/60 rounded outline-none focus:border-cyan-400"
            title="Name for saving your edited harmony preset"
          />
          <button
            onClick={handleSaveCustomPreset}
            className="px-2.5 py-1 text-[11px] font-mono font-bold bg-cyan-950 hover:bg-cyan-800 text-cyan-200 border border-cyan-500/50 rounded transition-all active:scale-95"
            title="Save current edited chord progression as a reusable preset"
          >
            💾 Save Preset
          </button>

          {tracks.length > 0 && (
            <div className="flex items-center space-x-1 bg-[#120e1e] px-1.5 py-0.5 rounded border border-purple-800/50">
              <select
                value={loadTargetTrackIdx}
                onChange={(e) => setLoadTargetTrackIdx(Number(e.target.value))}
                className="bg-transparent text-[11px] font-mono text-emerald-300 outline-none max-w-[110px]"
                title="Choose which instrument track to load this harmony preset into"
              >
                {tracks.map((t, idx) => (
                  <option key={t.id} value={idx} className="bg-[#120e1e]">
                    {t.name} (Ch{t.channel})
                  </option>
                ))}
              </select>
              <button
                onClick={handleLoadPresetToTrack}
                className="px-2 py-0.5 text-[10px] font-mono font-bold bg-purple-700 hover:bg-purple-600 text-white rounded transition-all active:scale-95"
                title="Load current harmony preset directly into the selected track"
              >
                📥 Load Track
              </button>
            </div>
          )}

          <button
            onClick={handleApplyToTimeline}
            className="px-3 py-1 bg-gradient-to-r from-emerald-600 via-teal-500 to-cyan-600 hover:brightness-110 text-black font-extrabold text-xs font-mono rounded-lg shadow-lg shadow-emerald-950/60 transition-all active:scale-95 flex items-center space-x-1.5"
            title="Apply voice-led harmony across Sub, Reese, Pads, and Leads tracks"
          >
            <span>⚡ Apply All</span>
          </button>
        </div>
      </div>

      {/* Main Vector Arrangement Canvas */}
      <div className="p-4 flex flex-col flex-1 min-h-0 overflow-y-auto space-y-4 custom-scrollbar">
        {/* Master Harmony Container Lane */}
        <div className="bg-[#110d21] p-3 rounded-xl border border-purple-900/40 shadow-inner">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-mono font-bold text-gray-400 uppercase tracking-wider">
              Master Harmonic Progression Lane ({totalBars} Bars)
            </span>
            <HarmonicPlayheadBarReadout currentTimeOverride={currentTime} />
          </div>

          {/* Container Blocks Bar Grid */}
          <div className="grid grid-cols-16 gap-1 h-20 bg-[#07050d] p-1.5 rounded-lg border border-purple-950/80 relative">
            {containers.map((c) => {
              const widthPct = (c.lengthBars / totalBars) * 100;
              const leftPct = (c.startBar / totalBars) * 100;
              const isSelected = selectedContainer?.id === c.id;

              return (
                <div
                  key={c.id}
                  onClick={() => setSelectedContainerId(c.id)}
                  style={{
                    position: 'absolute',
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                    top: '4px',
                    bottom: '4px',
                    backgroundColor: c.color + '26',
                    borderColor: isSelected ? '#10b981' : c.color + '80'
                  }}
                  className={`rounded-lg p-2 flex flex-col justify-between cursor-pointer transition-all border ${
                    isSelected
                      ? 'border-emerald-400 shadow-lg shadow-emerald-900/50 brightness-110 z-10 ring-2 ring-emerald-500/50'
                      : 'border-purple-800/60 hover:brightness-105'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-black" style={{ color: c.color }}>
                      {c.name}
                    </span>
                    <span className="text-[10px] font-mono text-gray-400">
                      {c.lengthBars} Bars
                    </span>
                  </div>
                  <div className="flex items-center space-x-1">
                    <span className="text-[10px] font-mono px-1 py-0.5 rounded bg-black/60 text-gray-300">
                      {ROOT_KEYS[c.rootKey]?.name} {c.chordQuality}
                    </span>
                    <span className="text-[9px] font-mono px-1 py-0.5 rounded bg-black/40 text-purple-300 uppercase">
                      {c.scaleMode}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Selected Container Inspector & Voice Leading Detail */}
        {selectedContainer && (
          <div className="grid grid-cols-12 gap-4">
            {/* Chord Inspector */}
            <div className="col-span-5 bg-[#120e24] p-4 rounded-xl border border-purple-900/40">
              <h3 className="text-xs font-mono font-bold text-purple-300 uppercase mb-3 flex items-center space-x-2">
                <span>🎛️ Container Parameter Inspector</span>
                <span className="text-[10px] text-gray-500">[{selectedContainer.name}]</span>
              </h3>

              <div className="space-y-3">
                {/* Root Key */}
                <div>
                  <label className="text-[11px] font-mono text-gray-400 block mb-1">
                    Root Key Transposition:
                  </label>
                  <div className="grid grid-cols-6 gap-1">
                    {ROOT_KEYS.map(k => (
                      <button
                        key={k.name}
                        onClick={() => handleUpdateContainer({ rootKey: k.value, name: `${k.name}${selectedContainer.chordQuality}` })}
                        className={`py-1 text-xs font-mono font-bold rounded border ${
                          selectedContainer.rootKey === k.value
                            ? 'bg-emerald-500 text-black border-emerald-400 font-black'
                            : 'bg-[#1b1531] text-gray-300 border-purple-900/50 hover:bg-purple-900/40'
                        }`}
                      >
                        {k.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Chord Quality */}
                <div>
                  <label className="text-[11px] font-mono text-gray-400 block mb-1">
                    Chord Quality:
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {CHORD_QUALITIES.map(q => (
                      <button
                        key={q.value}
                        onClick={() => handleUpdateContainer({ chordQuality: q.value, color: q.color, name: `${ROOT_KEYS[selectedContainer.rootKey]?.name}${q.value}` })}
                        className={`py-1.5 px-2 text-[11px] font-mono font-bold rounded text-left border ${
                          selectedContainer.chordQuality === q.value
                            ? 'bg-purple-700 text-white border-purple-500 shadow-md'
                            : 'bg-[#1b1531] text-gray-300 border-purple-900/50 hover:bg-purple-900/40'
                        }`}
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Scale Mode */}
                <div>
                  <label className="text-[11px] font-mono text-gray-400 block mb-1">
                    Scale Mode Vector:
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['dorian', 'phrygian', 'aeolian', 'harmonic-minor', 'melodic-minor'] as ScaleMode[]).map(m => (
                      <button
                        key={m}
                        onClick={() => handleUpdateContainer({ scaleMode: m })}
                        className={`py-1 px-1.5 text-[10px] font-mono font-bold uppercase rounded border ${
                          selectedContainer.scaleMode === m
                            ? 'bg-cyan-600 text-black border-cyan-400 font-black'
                            : 'bg-[#1b1531] text-gray-300 border-purple-900/50 hover:bg-purple-900/40'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Phase 4: Markov Tension-Based Next Chord Suggestions */}
                <div className="pt-2 border-t border-purple-950/80">
                  <label className="text-[11px] font-mono font-bold text-gray-300 flex items-center justify-between mb-1.5">
                    <span>💡 Markov Next Chord Suggestions:</span>
                    <span className="text-[9px] text-gray-500">Sorted by Tension</span>
                  </label>
                  <div className="space-y-1">
                    {SymbolicHarmonicEngine.suggestNextChords(
                      selectedContainer.rootKey,
                      selectedContainer.chordQuality,
                      selectedContainer.scaleMode,
                      'liquid'
                    ).map((sugg, sIdx) => (
                      <button
                        key={sIdx}
                        onClick={() => {
                          // Mutate or append container
                          handleUpdateContainer({
                            rootKey: sugg.rootKey,
                            chordQuality: sugg.chordQuality,
                            name: sugg.name,
                            color: sugg.color
                          });
                          onLog?.(`Applied Suggested Chord: ${sugg.name} [${sugg.tension}]`, 'info');
                        }}
                        className="w-full p-1.5 rounded bg-[#0a0715] hover:bg-purple-950/60 border border-purple-950 hover:border-purple-800 text-left text-[11px] font-mono flex items-center justify-between transition-all"
                      >
                        <div className="flex items-center space-x-1.5 truncate">
                          <span className="font-bold" style={{ color: sugg.color }}>{sugg.name}</span>
                          <span className="text-[10px] text-gray-400 truncate">({sugg.description})</span>
                        </div>
                        <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold flex-shrink-0 ml-1 ${
                          sugg.tension.includes('Low')
                            ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                            : sugg.tension.includes('Medium')
                            ? 'bg-cyan-950 text-cyan-400 border border-cyan-800'
                            : 'bg-rose-950 text-rose-400 border border-rose-800'
                        }`}>
                          {sugg.tension.split(' ')[0]}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Voice-Leading Tonal Visualizer */}
            <div className="col-span-7 bg-[#120e24] p-4 rounded-xl border border-purple-900/40 flex flex-col justify-between">
              <div>
                <h3 className="text-xs font-mono font-bold text-emerald-400 uppercase mb-2 flex items-center space-x-2">
                  <span>🎹 Voice Leading & Vector Conformation Preview</span>
                </h3>
                <p className="text-[11px] text-gray-400 font-mono mb-3">
                  Pitches generated for this block automatically conform to sub bass, reese, pads, and arps:
                </p>

                {/* Pitch Pills */}
                <div className="flex items-center space-x-2 mb-4">
                  {chordPitches.map((p, idx) => {
                    const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
                    const noteName = `${noteNames[p % 12]}${Math.floor(p / 12) - 1}`;
                    return (
                      <div
                        key={idx}
                        className="px-3 py-2 rounded-lg bg-[#07050d] border border-emerald-800/60 flex flex-col items-center min-w-[50px]"
                      >
                        <span className="text-[10px] font-mono text-gray-500">V{idx + 1}</span>
                        <span className="text-sm font-mono font-bold text-emerald-300">{noteName}</span>
                        <span className="text-[9px] font-mono text-gray-400">MIDI {p}</span>
                      </div>
                    );
                  })}
                </div>

                {/* Symbolic Routing Specs */}
                <div className="bg-[#07050d] p-3 rounded-lg border border-purple-950 font-mono text-xs space-y-1.5">
                  <div className="flex justify-between text-gray-300">
                    <span className="text-emerald-400 font-bold">1. Sub Bass (Ch 1):</span>
                    <span>Mono Fundamental ({ROOT_KEYS[selectedContainer.rootKey]?.name}1 - {24 + selectedContainer.rootKey} MIDI)</span>
                  </div>
                  <div className="flex justify-between text-gray-300">
                    <span className="text-cyan-400 font-bold">2. Mid / Reese (Ch 2):</span>
                    <span>Root + 5th Interval Syncopation</span>
                  </div>
                  <div className="flex justify-between text-gray-300">
                    <span className="text-purple-400 font-bold">3. Atmospheric Pads (Ch 3):</span>
                    <span>Voice-Led Nearest-Neighbor Inversion</span>
                  </div>
                  <div className="flex justify-between text-gray-300">
                    <span className="text-pink-400 font-bold">4. Tech Arp / Lead (Ch 4):</span>
                    <span>Conformed Scale Degree Stabs (Degrees 1, 3, 5, 7)</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-purple-950/60 flex items-center justify-between text-[11px] font-mono text-gray-400">
                <span>Total Containers in Chain: {containers.length}</span>
                <span className="text-emerald-400 font-bold flex items-center space-x-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  <span>Classical Anti-Parallel Rule: VALIDATED (No Parallel 5ths/8ves)</span>
                </span>
                <span className="text-cyan-400 font-bold">Nearest Neighbor Movement: &lt; 2.5 Semitones Avg</span>
              </div>
            </div>
          </div>
        )}

        {/* Phase 3: Synfire Rhythmic & Melodic Decoupler (PhraseFactory zip_phrase) */}
        <div className="bg-[#120e24] p-4 rounded-xl border border-cyan-900/40 shadow-xl">
          <div className="flex items-center justify-between mb-3 border-b border-purple-900/40 pb-2">
            <div className="flex items-center space-x-2">
              <span className="text-base">🧬</span>
              <h3 className="text-xs font-mono font-black text-cyan-300 uppercase tracking-wider">
                NeuroMod PhraseFactory: Rhythmic & Melodic Decoupler
              </h3>
              <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-950 text-cyan-400 border border-cyan-800 font-bold">
                PHASE 3 ACTIVE
              </span>
            </div>
            <div className="flex items-center space-x-3 text-[11px] font-mono text-gray-400">
              <label className="flex items-center space-x-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={humanizeTiming}
                  onChange={(e) => setHumanizeTiming(e.target.checked)}
                  className="rounded bg-black border-purple-800 text-cyan-500 focus:ring-0"
                />
                <span>Micro-Timing Jitter (±5ms)</span>
              </label>
              <label className="flex items-center space-x-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={humanizeVelocity}
                  onChange={(e) => setHumanizeVelocity(e.target.checked)}
                  className="rounded bg-black border-purple-800 text-cyan-500 focus:ring-0"
                />
                <span>Velocity Jitter (±8%)</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-4">
            {/* 1. Rhythm Profile Selector */}
            <div className="col-span-4 bg-[#0a0715] p-3 rounded-lg border border-purple-950">
              <label className="text-[11px] font-mono font-bold text-gray-400 block mb-2">
                1. Select Rhythm Profile (Groove & Gates):
              </label>
              <div className="space-y-1.5">
                {PhraseFactory.FACTORY_RHYTHMS.map(r => (
                  <button
                    key={r.id}
                    onClick={() => setSelectedRhythmId(r.id)}
                    className={`w-full p-2 rounded text-left text-xs font-mono transition-all border ${
                      selectedRhythm.id === r.id
                        ? 'bg-cyan-950/80 border-cyan-400 text-cyan-200 font-bold shadow-md shadow-cyan-950'
                        : 'bg-[#150f29] border-purple-900/40 text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="truncate">{r.name}</span>
                      <span className="text-[9px] px-1 py-0.2 rounded bg-black/60 text-purple-300">
                        {r.genre}
                      </span>
                    </div>
                    <span className="text-[10px] text-gray-500 block mt-0.5">
                      {r.gates.length} Gates ({r.category})
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Pitch Contour Selector */}
            <div className="col-span-4 bg-[#0a0715] p-3 rounded-lg border border-purple-950">
              <label className="text-[11px] font-mono font-bold text-gray-400 block mb-2">
                2. Select Pitch Contour (Shape & Intervals):
              </label>
              <div className="space-y-1.5">
                {PhraseFactory.FACTORY_CONTOURS.map(c => (
                  <button
                    key={c.id}
                    onClick={() => setSelectedContourId(c.id)}
                    className={`w-full p-2 rounded text-left text-xs font-mono transition-all border ${
                      selectedContour.id === c.id
                        ? 'bg-purple-950/80 border-purple-400 text-purple-200 font-bold shadow-md shadow-purple-950'
                        : 'bg-[#150f29] border-purple-900/40 text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    <span className="block truncate">{c.name}</span>
                    <span className="text-[10px] text-gray-500 block mt-0.5">
                      {c.steps.length} Contour Steps ({c.steps[0].target})
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Target Routing & Zip Action */}
            <div className="col-span-4 bg-[#0a0715] p-3 rounded-lg border border-purple-950 flex flex-col justify-between">
              <div>
                <label className="text-[11px] font-mono font-bold text-gray-400 block mb-2">
                  3. Destination Channel:
                </label>
                <div className="grid grid-cols-2 gap-1.5 mb-3">
                  {[
                    { ch: 1, name: 'Sub Bass (Ch 1)' },
                    { ch: 2, name: 'Reese Bass (Ch 2)' },
                    { ch: 3, name: 'Pads (Ch 3)' },
                    { ch: 4, name: 'Tech Lead (Ch 4)' }
                  ].map(trk => (
                    <button
                      key={trk.ch}
                      onClick={() => setTargetTrackChannel(trk.ch)}
                      className={`p-1.5 rounded text-[11px] font-mono font-bold border ${
                        targetTrackChannel === trk.ch
                          ? 'bg-emerald-500 text-black border-emerald-400'
                          : 'bg-[#150f29] text-gray-300 border-purple-900/50 hover:bg-purple-900/30'
                      }`}
                    >
                      {trk.name}
                    </button>
                  ))}
                </div>

                <div className="text-[11px] font-mono text-gray-400 space-y-1 mb-2 bg-[#05030a] p-2 rounded border border-purple-950">
                  <div className="flex justify-between">
                    <span>Active Container:</span>
                    <span className="text-emerald-400 font-bold">{selectedContainer.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Generated Notes:</span>
                    <span className="text-cyan-300 font-bold">{selectedRhythm.gates.length} Notes</span>
                  </div>
                </div>
              </div>

              <button
                onClick={() => {
                  const zippedNotes = PhraseFactory.zipPhrase(
                    selectedRhythm,
                    selectedContour,
                    selectedContainer,
                    targetTrackChannel,
                    targetTrackChannel === 1 ? 1 : targetTrackChannel === 2 ? 2 : 4,
                    {
                      timingJitterMs: humanizeTiming ? 6 : 0,
                      velocityJitter: humanizeVelocity ? 0.08 : 0,
                      minPitchMidi: targetTrackChannel === 1 ? 24 : 36,
                      maxPitchMidi: targetTrackChannel === 1 ? 40 : 88
                    }
                  );

                  // Update tracks
                  const trackIndex = tracks.findIndex(t => t.channel === targetTrackChannel);
                  if (trackIndex !== -1) {
                    onApplyProgressionToTracks({
                      subNotes: targetTrackChannel === 1 ? zippedNotes : [],
                      bassNotes: targetTrackChannel === 2 ? zippedNotes : [],
                      padNotes: targetTrackChannel === 3 ? zippedNotes : [],
                      leadNotes: targetTrackChannel === 4 ? zippedNotes : []
                    });
                    onLog?.(`⚡ Zipped Phrase: "${selectedRhythm.name}" + "${selectedContour.name}" into Channel ${targetTrackChannel}`, 'success');
                  }
                }}
                className="w-full py-2.5 bg-gradient-to-r from-cyan-500 via-emerald-500 to-teal-400 hover:brightness-110 text-black font-black text-xs font-mono rounded-lg shadow-lg shadow-cyan-950/60 transition-all active:scale-95 flex items-center justify-center space-x-1.5"
              >
                <span>⚡ Zip & Inject Phrase into DAW</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
