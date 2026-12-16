import React, { useState } from 'react';
import {
  DnbEngine,
  ReeseMorphParams,
  BreakMutatorParams,
  SubLockParams,
  LiquidWeaverParams,
  TensionGridState,
  ArrangementSection
} from '../core/DnbEngine';
import { MidiEngine, MidiNote } from '../core/MidiEngine';
import { JuceBridge } from '../services/JuceBridge';

interface FuturisticDnbPanelProps {
  midiEngine: MidiEngine;
  onLog: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

export const FuturisticDnbPanel: React.FC<FuturisticDnbPanelProps> = ({
  midiEngine,
  onLog
}) => {
  // Active Tab
  const [activeTab, setActiveTab] = useState<
    'reese' | 'break' | 'euclidean' | 'sublock' | 'liquid' | 'tension' | 'stems'
  >('reese');

  // Euclidean Polyrhythm State
  const [euclideanParams, setEuclideanParams] = useState<{
    hits: number;
    steps: number;
    rotation: number;
    grooveDNA: 'Amen' | 'Think' | 'TightenUp' | 'FunkyDrummer' | 'Straight';
    targetChannel: number;
  }>({
    hits: 5,
    steps: 16,
    rotation: 0,
    grooveDNA: 'Amen',
    targetChannel: 12
  });

  const syncEngineToNative = () => {
    try {
      const tracks = midiEngine.getTracks();
      const payload = tracks.map((t, idx) => ({
        channel: t.channel || (idx + 1),
        notes: (t.notes || []).map(n => ({
          pitch: n.note,
          velocity: n.velocity ?? 0.8,
          startStep: (n.start || 0) * 4,
          lengthSteps: Math.max(1, (n.duration || 1) * 4)
        }))
      }));
      void JuceBridge.getInstance().syncArrangeGridToNative(payload);
    } catch (_) {}
  };

  // ReeseMorph State
  const [reeseParams, setReeseParams] = useState<ReeseMorphParams>({
    rootPitch: 38, // D2
    vowelFormant: 'O',
    filterCutoff: 68,
    drive: 84,
    chorusDepth: 60,
    stutterDivision: '1/32T',
    glideTension: 1.2
  });

  // BreakMutator State
  const [breakParams, setBreakParams] = useState<BreakMutatorParams>({
    grooveDNA: 'Amen',
    funkEntropy: 0.65,
    humanizeVelocity: 18,
    autoFillIntervalBars: 8,
    polyrhythmicBursts: true
  });

  // SubLock State
  const [subLockParams, setSubLockParams] = useState<SubLockParams>({
    enabled: true,
    duckDepthCC11: 95,
    releaseTime16ths: 1.0,
    curveShape: 'exponential',
    enforceHarmonicRange: true
  });

  // LiquidWeaver State
  const [liquidParams, setLiquidParams] = useState<LiquidWeaverParams>({
    scaleMode: 'Dorian',
    rootKey: 2, // D
    chordComplexity: '9ths',
    arpCascadePattern: 'SyncopatedRoller',
    density: 0.75
  });

  // TensionGrid State
  const [tensionState, setTensionState] = useState<TensionGridState>({
    section: 'Drop1',
    energyMacro: 82,
    barsPerSection: 16,
    isHalftime: false,
    barPosition: 1
  });

  // ⚡ Reese Generator Trigger
  const handleGenerateReese = () => {
    try {
      const tracks = midiEngine.getTracks();
      // Track 4 = Mid Bass (Channel 2)
      const midBassTrack = tracks.find(t => t.name.toLowerCase().includes('mid bass') || t.channel === 2) || tracks[4];
      if (!midBassTrack) {
        onLog('⚠️ Mid Bass track not found in console', 'error');
        return;
      }

      const { notes, pitchBends, ccEvents } = DnbEngine.generateReeseMorph(reeseParams, 4, 0);

      // Clear existing notes on track and inject new morph
      midBassTrack.notes.forEach(n => midiEngine.removeNote(midBassTrack.id, n.id));
      notes.forEach(n => midiEngine.addNote(midBassTrack.id, { ...n, track: 4, channel: midBassTrack.channel }));

      const vowelMap: Record<string, number> = { A: 0.1, E: 0.35, I: 0.55, O: 0.75, U: 0.95 };
      const bridge = JuceBridge.getInstance();
      void bridge.setParameter('reese_cutoff', reeseParams.filterCutoff / 127);
      void bridge.setParameter('reese_drive', reeseParams.drive / 127);
      void bridge.setParameter('reese_morph', vowelMap[reeseParams.vowelFormant] ?? 0.5);
      syncEngineToNative();

      onLog(
        `⚡ ReeseMorph Injected: ${notes.length} notes, ${pitchBends.length} pitch vectors, ${ccEvents.length} CC points (Vowel: ${reeseParams.vowelFormant}, Stutter: ${reeseParams.stutterDivision})`,
        'success'
      );
    } catch (e) {
      onLog(`❌ ReeseMorph error: ${e}`, 'error');
    }
  };

  // 🥁 BreakMutator Trigger
  const handleGenerateBreak = () => {
    try {
      const tracks = midiEngine.getTracks();
      const breakTrack = tracks.find(t => t.name.toLowerCase().includes('break') || t.channel === 12) || tracks[2];
      if (!breakTrack) {
        onLog('⚠️ Breaks track not found', 'error');
        return;
      }

      const notes = DnbEngine.generateBreakMutator(breakParams, 4, 0);
      breakTrack.notes.forEach(n => midiEngine.removeNote(breakTrack.id, n.id));
      notes.forEach(n => midiEngine.addNote(breakTrack.id, { ...n, track: 2, channel: breakTrack.channel }));
      syncEngineToNative();

      onLog(
        `🥁 BreakMutator Shuffled: ${notes.length} slices, DNA: ${breakParams.grooveDNA}, Entropy: ${Math.round(breakParams.funkEntropy * 100)}%`,
        'success'
      );
    } catch (e) {
      onLog(`❌ BreakMutator error: ${e}`, 'error');
    }
  };

  // 🌀 Euclidean Polyrhythm Trigger
  const handleGenerateEuclidean = () => {
    try {
      const tracks = midiEngine.getTracks();
      const targetTrack =
        tracks.find(t => t.channel === euclideanParams.targetChannel) ||
        tracks[0];
      if (!targetTrack) {
        onLog('⚠️ Target track not found for Euclidean injection', 'error');
        return;
      }

      const patternSteps = DnbEngine.generateEuclideanPattern(
        euclideanParams.hits,
        euclideanParams.steps,
        euclideanParams.rotation,
        euclideanParams.grooveDNA,
        1.0,
        112
      );

      targetTrack.notes.forEach(n => midiEngine.removeNote(targetTrack.id, n.id));

      const trackIdx = tracks.indexOf(targetTrack);
      const bars = 4;
      let addedCount = 0;

      for (let bar = 0; bar < bars; bar++) {
        const barOffset = bar * 4;
        patternSteps.forEach((stepObj, sIdx) => {
          if (!stepObj.active) return;
          let pitch = 36;
          if (euclideanParams.targetChannel === 10) pitch = 36;
          else if (euclideanParams.targetChannel === 11) pitch = 38;
          else if (euclideanParams.targetChannel === 12) pitch = 36 + ((sIdx + bar * 3) % 16);
          else if (euclideanParams.targetChannel === 2) pitch = reeseParams.rootPitch + ((sIdx % 3 === 0) ? 0 : 7);

          const beatTime = barOffset + (stepObj.timeBeats % 4);
          midiEngine.addNote(targetTrack.id, {
            id: `euc_${euclideanParams.targetChannel}_${bar}_${sIdx}_${Date.now()}`,
            note: pitch,
            velocity: stepObj.velocity,
            start: beatTime,
            duration: 0.22,
            track: trackIdx >= 0 ? trackIdx : 0,
            channel: targetTrack.channel
          });
          addedCount++;
        });
      }

      syncEngineToNative();
      onLog(
        `🌀 Euclidean E(${euclideanParams.hits}, ${euclideanParams.steps}) rot=${euclideanParams.rotation} [${euclideanParams.grooveDNA}] injected (${addedCount} hits on Ch ${euclideanParams.targetChannel})!`,
        'success'
      );
    } catch (e) {
      onLog(`❌ Euclidean generator error: ${e}`, 'error');
    }
  };

  // 🌊 SubLock Trigger
  const handleApplySubLock = () => {
    try {
      const tracks = midiEngine.getTracks();
      const kickTrack = tracks.find(t => t.name.toLowerCase().includes('kick') || t.channel === 10) || tracks[0];
      const subTrack = tracks.find(t => t.name.toLowerCase().includes('sub') || t.channel === 1) || tracks[3];

      if (!kickTrack || !subTrack) {
        onLog('⚠️ Kick or Sub track missing for SubLock routing', 'error');
        return;
      }

      // Generate or retrieve kick notes
      let kickNotes = kickTrack.notes;
      if (kickNotes.length === 0) {
        // Create standard DNB kick pattern if empty (1 & 11)
        for (let b = 0; b < 4; b++) {
          kickNotes.push(
            { id: `k1_${b}`, note: 36, velocity: 120, start: b * 4, duration: 0.25, track: 0, channel: 10 },
            { id: `k2_${b}`, note: 36, velocity: 115, start: b * 4 + 2.5, duration: 0.25, track: 0, channel: 10 }
          );
        }
      }

      // Ensure some sub notes exist
      let subNotes = subTrack.notes;
      if (subNotes.length === 0) {
        for (let b = 0; b < 4; b++) {
          subNotes.push({
            id: `sub_${b}`,
            note: 31, // G0 (approx 49Hz)
            velocity: 110,
            start: b * 4,
            duration: 3.8,
            track: 3,
            channel: 1
          });
        }
      }

      const { adjustedSubNotes, sidechainCC11 } = DnbEngine.generateSubLockDucking(
        kickNotes,
        subNotes,
        subLockParams
      );

      // Re-insert adjusted notes
      subTrack.notes.forEach(n => midiEngine.removeNote(subTrack.id, n.id));
      adjustedSubNotes.forEach(n => midiEngine.addNote(subTrack.id, n));
      syncEngineToNative();

      onLog(
        `🌊 SubLock Engaged: Clamped frequencies to 40-55Hz, generated ${sidechainCC11.length} CC11 sample-accurate duck points (Curve: ${subLockParams.curveShape})`,
        'success'
      );
    } catch (e) {
      onLog(`❌ SubLock error: ${e}`, 'error');
    }
  };

  // 🌌 LiquidWeaver Trigger
  const handleGenerateLiquid = () => {
    try {
      const tracks = midiEngine.getTracks();
      const padTrack = tracks.find(t => t.name.toLowerCase().includes('pad') || t.channel === 3) || tracks[5];
      const leadTrack = tracks.find(t => t.name.toLowerCase().includes('lead') || t.channel === 4) || tracks[6];

      const { chords, arps } = DnbEngine.generateLiquidWeaver(liquidParams, 4, 0);

      if (padTrack) {
        padTrack.notes.forEach(n => midiEngine.removeNote(padTrack.id, n.id));
        chords.forEach(n => midiEngine.addNote(padTrack.id, { ...n, track: 5, channel: padTrack.channel }));
      }

      if (leadTrack) {
        leadTrack.notes.forEach(n => midiEngine.removeNote(leadTrack.id, n.id));
        arps.forEach(n => midiEngine.addNote(leadTrack.id, { ...n, track: 6, channel: leadTrack.channel }));
      }

      syncEngineToNative();

      onLog(
        `🌌 LiquidWeaver Woven: Mode ${liquidParams.scaleMode}, ${chords.length} pad voices, ${arps.length} cascading roller arps`,
        'success'
      );
    } catch (e) {
      onLog(`❌ LiquidWeaver error: ${e}`, 'error');
    }
  };

  // 📐 TensionGrid Energy Change
  const handleEnergyChange = (newEnergy: number) => {
    setTensionState(prev => ({ ...prev, energyMacro: newEnergy }));
    const profile = DnbEngine.applyTensionGridArrangement(
      newEnergy,
      tensionState.section,
      tensionState.isHalftime
    );
    onLog(
      `📐 TensionGrid Macro: ${newEnergy}% [${tensionState.section}] -> Kick Dens: ${Math.round(profile.kickDensity * 100)}%, Reese Drive: +${profile.reeseDriveBoost}dB, Snare Rolls: ${profile.snareRollFrequency ? `1/${profile.snareRollFrequency}` : 'Off'}`
    );
  };

  // 🎛️ StemDrag MIDI Export Trigger
  const handleDownloadMidiStems = () => {
    try {
      const tracks = midiEngine.getTracks();
      const midiData = DnbEngine.exportTracksToStandardMidi(tracks, 174);
      const blob = new Blob([midiData.buffer as ArrayBuffer], { type: 'audio/midi' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `DSGNRG_DNB_STEMS_${tensionState.section.toUpperCase()}_174BPM.mid`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onLog('🎛️ StemDrag: Multi-track Type-1 MIDI file downloaded successfully! Drag directly into Reaper/Ableton', 'success');
    } catch (e) {
      onLog(`❌ StemDrag export error: ${e}`, 'error');
    }
  };

  // Collapsible panel state
  const [isCollapsed, setIsCollapsed] = useState(false);

  return (
    <div className="bg-[#09080e]/90 border border-purple-900/40 rounded-xl p-4 shadow-[0_8px_32px_rgba(0,0,0,0.8)] backdrop-blur-md transition-all">
      {/* Header */}
      <div className={`flex items-center justify-between ${isCollapsed ? '' : 'border-b border-purple-900/30 pb-3 mb-4'}`}>
        <div className="flex items-center space-x-3">
          <div className="w-3 h-3 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_10px_#10b981]" />
          <h2 className="text-sm font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-purple-300 to-emerald-200">
            FUTURISTIC DNB GROOVE & MODULAR MATRIX
          </h2>
          <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-purple-950/60 text-purple-300 border border-purple-800/50 font-mono font-bold">
            Phase 2
          </span>
        </div>
        
        <div className="flex items-center space-x-2">
          <button
            onClick={() => setIsCollapsed(prev => !prev)}
            className="px-2.5 py-1 text-xs font-mono font-bold rounded bg-[#13101c] hover:bg-purple-950 text-purple-300 border border-purple-800/60 transition-all flex items-center space-x-1"
            title={isCollapsed ? "Expand DNB Matrix Panel" : "Collapse DNB Matrix Panel"}
          >
            <span>{isCollapsed ? '▼ Expand Module' : '▲ Minimize Module'}</span>
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <>
          {/* Tabs */}
          <div className="flex flex-wrap gap-2 mb-4">
        {[
          { id: 'reese', label: '⚡ ReeseMorph', color: 'border-purple-500 text-purple-300' },
          { id: 'break', label: '🥁 BreakMutator', color: 'border-emerald-500 text-emerald-300' },
          { id: 'euclidean', label: '🌀 Euclidean Polyrhythm', color: 'border-teal-500 text-teal-300' },
          { id: 'sublock', label: '🌊 SubLock', color: 'border-cyan-500 text-cyan-300' },
          { id: 'liquid', label: '🌌 LiquidWeaver', color: 'border-violet-500 text-violet-300' },
          { id: 'tension', label: '📐 TensionGrid', color: 'border-pink-500 text-pink-300' },
          { id: 'stems', label: '🎛️ StemDrag', color: 'border-amber-500 text-amber-300' }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${
              activeTab === tab.id
                ? `${tab.color} bg-purple-950/70 shadow-[0_0_12px_rgba(168,85,247,0.4)]`
                : 'border-gray-800 text-gray-400 hover:text-gray-200 hover:border-gray-700 bg-black/40'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content Area */}
      <div className="bg-[#050408]/80 border border-gray-900 rounded-lg p-4">
        {/* 1. ReeseMorph */}
        {activeTab === 'reese' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-purple-400">⚡ ReeseMorph Engine</h3>
                <p className="text-xs text-gray-400">Continuous Pitch Bend Trajectories & Formant CC Matrices</p>
              </div>
              <button
                onClick={handleGenerateReese}
                className="px-4 py-1.5 rounded-lg text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_15px_#a855f7] transition-all"
              >
                Infiltrate Mid-Bass
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Vowel Formant</span>
                <select
                  value={reeseParams.vowelFormant}
                  onChange={e => setReeseParams({ ...reeseParams, vowelFormant: e.target.value as any })}
                  className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-purple-300"
                >
                  {['A', 'E', 'I', 'O', 'U'].map(v => (
                    <option key={v} value={v}>Vowel [{v}]</option>
                  ))}
                </select>
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Stutter Slicing</span>
                <select
                  value={reeseParams.stutterDivision}
                  onChange={e => setReeseParams({ ...reeseParams, stutterDivision: e.target.value as any })}
                  className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-purple-300"
                >
                  <option value="None">None (Sustained)</option>
                  <option value="1/32T">1/32T Triplet Roll</option>
                  <option value="1/64">1/64 Tech Drill</option>
                </select>
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Glide Tension: {reeseParams.glideTension.toFixed(1)}x</span>
                <input
                  type="range"
                  min="0.2"
                  max="2.5"
                  step="0.1"
                  value={reeseParams.glideTension}
                  onChange={e => setReeseParams({ ...reeseParams, glideTension: parseFloat(e.target.value) })}
                  className="w-full accent-purple-500"
                />
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Distortion Drive: {reeseParams.drive}</span>
                <input
                  type="range"
                  min="0"
                  max="127"
                  value={reeseParams.drive}
                  onChange={e => setReeseParams({ ...reeseParams, drive: parseInt(e.target.value) })}
                  className="w-full accent-purple-500"
                />
              </div>
            </div>
          </div>
        )}

        {/* 2. BreakMutator */}
        {activeTab === 'break' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-emerald-400">🥁 BreakMutator & Groove DNA</h3>
                <p className="text-xs text-gray-400">Iconic Break Timing Offsets & Procedural Funk Entropy</p>
              </div>
              <button
                onClick={handleGenerateBreak}
                className="px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-[0_0_15px_#10b981] transition-all"
              >
                Mutate Break Track
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Break DNA</span>
                <select
                  value={breakParams.grooveDNA}
                  onChange={e => setBreakParams({ ...breakParams, grooveDNA: e.target.value as any })}
                  className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-emerald-300"
                >
                  <option value="Amen">Amen Brother (56% Swing)</option>
                  <option value="Think">Think (Lynne Collins)</option>
                  <option value="TightenUp">Tighten Up (Kool & Gang)</option>
                  <option value="FunkyDrummer">Funky Drummer (Clyde)</option>
                  <option value="Straight">Straight 16th Grid</option>
                </select>
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">
                  Funk Entropy: {Math.round(breakParams.funkEntropy * 100)}%
                </span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={breakParams.funkEntropy}
                  onChange={e => setBreakParams({ ...breakParams, funkEntropy: parseFloat(e.target.value) })}
                  className="w-full accent-emerald-500"
                />
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Auto-Fill Interval</span>
                <select
                  value={breakParams.autoFillIntervalBars}
                  onChange={e => setBreakParams({ ...breakParams, autoFillIntervalBars: parseInt(e.target.value) as any })}
                  className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-emerald-300"
                >
                  <option value="8">Every 8 Bars</option>
                  <option value="16">Every 16 Bars</option>
                  <option value="32">Every 32 Bars</option>
                </select>
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800 flex items-center justify-between">
                <div>
                  <span className="text-gray-400 block">Polyrhythmic Rolls</span>
                  <span className="text-[10px] text-gray-500">Triplet bursts</span>
                </div>
                <input
                  type="checkbox"
                  checked={breakParams.polyrhythmicBursts}
                  onChange={e => setBreakParams({ ...breakParams, polyrhythmicBursts: e.target.checked })}
                  className="w-4 h-4 accent-emerald-500 rounded"
                />
              </div>
            </div>
          </div>
        )}

        {/* 2.5 Euclidean Polyrhythm */}
        {activeTab === 'euclidean' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-teal-400">🌀 Euclidean Polyrhythm Engine</h3>
                <p className="text-xs text-gray-400">Bjorklund Division Algorithm + Micro-Timing Break Groove DNA</p>
              </div>
              <button
                onClick={handleGenerateEuclidean}
                className="px-4 py-1.5 rounded-lg text-xs font-bold bg-teal-600 hover:bg-teal-500 text-white shadow-[0_0_15px_#14b8a6] transition-all"
              >
                Inject Euclidean Polyrhythm
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Hits (Pulses): {euclideanParams.hits}</span>
                <input
                  type="range"
                  min="1"
                  max="16"
                  value={euclideanParams.hits}
                  onChange={e => setEuclideanParams({ ...euclideanParams, hits: parseInt(e.target.value) })}
                  className="w-full accent-teal-500"
                />
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Steps (Cycle): {euclideanParams.steps}</span>
                <input
                  type="range"
                  min="4"
                  max="32"
                  value={euclideanParams.steps}
                  onChange={e => setEuclideanParams({ ...euclideanParams, steps: parseInt(e.target.value) })}
                  className="w-full accent-teal-500"
                />
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Phase Rotation: {euclideanParams.rotation}</span>
                <input
                  type="range"
                  min="0"
                  max="15"
                  value={euclideanParams.rotation}
                  onChange={e => setEuclideanParams({ ...euclideanParams, rotation: parseInt(e.target.value) })}
                  className="w-full accent-teal-500"
                />
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Groove DNA</span>
                <select
                  value={euclideanParams.grooveDNA}
                  onChange={e => setEuclideanParams({ ...euclideanParams, grooveDNA: e.target.value as any })}
                  className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-teal-300"
                >
                  <option value="Amen">Amen</option>
                  <option value="Think">Think</option>
                  <option value="TightenUp">TightenUp</option>
                  <option value="FunkyDrummer">FunkyDrummer</option>
                  <option value="Straight">Straight</option>
                </select>
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Target Channel</span>
                <select
                  value={euclideanParams.targetChannel}
                  onChange={e => setEuclideanParams({ ...euclideanParams, targetChannel: parseInt(e.target.value) })}
                  className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-teal-300"
                >
                  <option value={10}>Ch 10 Kick</option>
                  <option value={11}>Ch 11 Snare</option>
                  <option value={12}>Ch 12 Break Slicer</option>
                  <option value={2}>Ch 2 Reese</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* 3. SubLock */}
        {activeTab === 'sublock' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-cyan-400">🌊 SubLock Coordinator</h3>
                <p className="text-xs text-gray-400">Kick-to-Sub Phase Coordination & 40-55Hz Fundamental Series</p>
              </div>
              <button
                onClick={handleApplySubLock}
                className="px-4 py-1.5 rounded-lg text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white shadow-[0_0_15px_#06b6d4] transition-all"
              >
                Engage SubLock Sidechain
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Duck Depth (CC11): {subLockParams.duckDepthCC11}</span>
                <input
                  type="range"
                  min="20"
                  max="127"
                  value={subLockParams.duckDepthCC11}
                  onChange={e => setSubLockParams({ ...subLockParams, duckDepthCC11: parseInt(e.target.value) })}
                  className="w-full accent-cyan-500"
                />
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Release Time: {subLockParams.releaseTime16ths} 16ths</span>
                <input
                  type="range"
                  min="0.5"
                  max="3.0"
                  step="0.25"
                  value={subLockParams.releaseTime16ths}
                  onChange={e => setSubLockParams({ ...subLockParams, releaseTime16ths: parseFloat(e.target.value) })}
                  className="w-full accent-cyan-500"
                />
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Ducking Curve</span>
                <select
                  value={subLockParams.curveShape}
                  onChange={e => setSubLockParams({ ...subLockParams, curveShape: e.target.value as any })}
                  className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-cyan-300"
                >
                  <option value="exponential">Exponential (Snappy)</option>
                  <option value="logarithmic">Logarithmic (Smooth)</option>
                  <option value="linear">Linear</option>
                </select>
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800 flex items-center justify-between">
                <div>
                  <span className="text-gray-400 block">40-55Hz Lock</span>
                  <span className="text-[10px] text-gray-500">Monophonic clamp</span>
                </div>
                <input
                  type="checkbox"
                  checked={subLockParams.enforceHarmonicRange}
                  onChange={e => setSubLockParams({ ...subLockParams, enforceHarmonicRange: e.target.checked })}
                  className="w-4 h-4 accent-cyan-500 rounded"
                />
              </div>
            </div>
          </div>
        )}

        {/* 4. LiquidWeaver */}
        {activeTab === 'liquid' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-violet-400">🌌 LiquidWeaver Voicing Engine</h3>
                <p className="text-xs text-gray-400">Modal Voice Leading & Syncopated Cascading Arpeggiations</p>
              </div>
              <button
                onClick={handleGenerateLiquid}
                className="px-4 py-1.5 rounded-lg text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white shadow-[0_0_15px_#8b5cf6] transition-all"
              >
                Weave Liquid Harmony
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Modal Preset</span>
                <select
                  value={liquidParams.scaleMode}
                  onChange={e => setLiquidParams({ ...liquidParams, scaleMode: e.target.value as any })}
                  className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-violet-300"
                >
                  <option value="Dorian">Dorian (Deep Liquid)</option>
                  <option value="Aeolian">Aeolian (Melancholic)</option>
                  <option value="PhrygianDominant">Phrygian Dominant (Dark)</option>
                  <option value="MelodicMinor">Melodic Minor (Jazzy)</option>
                </select>
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Chord Extension</span>
                <select
                  value={liquidParams.chordComplexity}
                  onChange={e => setLiquidParams({ ...liquidParams, chordComplexity: e.target.value as any })}
                  className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-violet-300"
                >
                  <option value="7ths">7th Chords</option>
                  <option value="9ths">9th Chords</option>
                  <option value="11ths">11th Chords</option>
                </select>
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Arp Cascader</span>
                <select
                  value={liquidParams.arpCascadePattern}
                  onChange={e => setLiquidParams({ ...liquidParams, arpCascadePattern: e.target.value as any })}
                  className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-violet-300"
                >
                  <option value="SyncopatedRoller">Syncopated Roller</option>
                  <option value="Up">Ascending Waterfall</option>
                  <option value="Down">Descending</option>
                  <option value="Converge">Converging</option>
                </select>
              </div>

              <div className="bg-black/50 p-2.5 rounded border border-gray-800">
                <span className="text-gray-400 block mb-1">Arp Density: {Math.round(liquidParams.density * 100)}%</span>
                <input
                  type="range"
                  min="0.2"
                  max="1.0"
                  step="0.05"
                  value={liquidParams.density}
                  onChange={e => setLiquidParams({ ...liquidParams, density: parseFloat(e.target.value) })}
                  className="w-full accent-violet-500"
                />
              </div>
            </div>
          </div>
        )}

        {/* 5. TensionGrid */}
        {activeTab === 'tension' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-pink-400">📐 TensionGrid Arrangement & Energy</h3>
                <p className="text-xs text-gray-400">State Machine & Dynamic 0-100% Macro Energy Curve</p>
              </div>
              <button
                onClick={() => setTensionState(p => ({ ...p, isHalftime: !p.isHalftime }))}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${
                  tensionState.isHalftime
                    ? 'bg-pink-900/60 border-pink-500 text-pink-200'
                    : 'bg-black/40 border-gray-700 text-gray-400'
                }`}
              >
                Halftime Switch-Up: {tensionState.isHalftime ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* Macro Energy Slider */}
            <div className="bg-black/50 p-4 rounded-lg border border-purple-900/40">
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs font-bold text-gray-300">MACRO ENERGY CURVE</span>
                <span className="text-xs font-mono font-bold text-pink-400">{tensionState.energyMacro}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={tensionState.energyMacro}
                onChange={e => handleEnergyChange(parseInt(e.target.value))}
                className="w-full h-2.5 bg-gray-900 rounded-lg appearance-none cursor-pointer accent-pink-500 shadow-[0_0_10px_#ec4899]"
              />
              <div className="flex justify-between text-[10px] text-gray-500 mt-1 font-mono">
                <span>0% Chill Atmosphere</span>
                <span>50% Rolling Groove</span>
                <span>100% Maximum Peak Carnage</span>
              </div>
            </div>

            {/* Section State Machine */}
            <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
              {(['Intro', 'Build', 'Drop1', 'Roller', 'Breakdown', 'Drop2'] as ArrangementSection[]).map(sec => (
                <button
                  key={sec}
                  onClick={() => {
                    setTensionState(p => ({ ...p, section: sec }));
                    handleEnergyChange(sec.includes('Drop') ? 90 : sec === 'Build' ? 75 : sec === 'Roller' ? 80 : 30);
                  }}
                  className={`py-2 px-1 text-center rounded border text-xs font-mono font-bold transition-all ${
                    tensionState.section === sec
                      ? 'border-pink-500 bg-pink-950/60 text-white shadow-[0_0_10px_rgba(236,72,153,0.4)]'
                      : 'border-gray-800 bg-black/40 text-gray-400 hover:border-gray-700'
                  }`}
                >
                  {sec}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 6. StemDrag */}
        {activeTab === 'stems' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-amber-400">🎛️ StemDrag Multi-Track Bridge</h3>
                <p className="text-xs text-gray-400">Zero-Friction SMF Type-1 MIDI Stem Generation for DAW Drag-and-Drop</p>
              </div>
              <button
                onClick={handleDownloadMidiStems}
                className="px-5 py-2 rounded-lg text-xs font-black bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black shadow-[0_0_20px_#f59e0b] transition-all flex items-center space-x-2"
              >
                <span>💾 Export .MID Stems</span>
              </button>
            </div>

            <div className="bg-black/60 p-4 rounded-lg border border-amber-900/30 text-xs space-y-2">
              <div className="flex items-center space-x-2 text-amber-300 font-bold">
                <span>📁</span>
                <span>Active 8-Track Multi-Stem Breakdown:</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px] text-gray-400 font-mono">
                <div className="p-2 bg-black/40 border border-gray-800 rounded">Ch 10: Kick Direct</div>
                <div className="p-2 bg-black/40 border border-gray-800 rounded">Ch 11: Snare Direct</div>
                <div className="p-2 bg-black/40 border border-gray-800 rounded">Ch 12: Amen/Breaks</div>
                <div className="p-2 bg-black/40 border border-gray-800 rounded">Ch 1: Sub Bass (40-55Hz)</div>
                <div className="p-2 bg-black/40 border border-gray-800 rounded">Ch 2: Reese Morph</div>
                <div className="p-2 bg-black/40 border border-gray-800 rounded">Ch 3: Liquid Pad</div>
                <div className="p-2 bg-black/40 border border-gray-800 rounded">Ch 4: Roller Lead</div>
                <div className="p-2 bg-black/40 border border-gray-800 rounded">Ch 5: FX & Sweeps</div>
              </div>
              <p className="text-[11px] text-gray-500 pt-1">
                Tip: Standard MIDI Type 1 file retains precise 174 BPM sync, note lengths, velocities, and individual channel mappings.
              </p>
            </div>
          </div>
        )}
      </div>
    </>
  )}
</div>
);
};
