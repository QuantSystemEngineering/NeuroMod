import React, { useState } from 'react';
import { DetachableModalFrame } from './windows/DetachableModalFrame';
import { AiOrchestratorEngine, OrchestrationConfig, OrchestrationResult } from '../core/AiOrchestratorEngine';
import { MidiTrack } from '../core/MidiEngine';
import { ScaleMode } from '../core/SymbolicHarmonicEngine';

interface AiOrchestratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  tracks: MidiTrack[];
  onApplyOrchestration: (result: OrchestrationResult) => void;
  onLog?: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

const GENRE_PROFILES = [
  {
    id: 'neurofunk' as const,
    name: 'Neurofunk Tech Odyssey',
    bpm: 175,
    rootKey: 2, // D
    scaleMode: 'phrygian' as ScaleMode,
    color: '#ef4444',
    icon: '⚡',
    description: 'Heavyweight modulated Reese basslines, Phrygian tension, sharp 2-step breakbeats, and dark cinematic impacts.'
  },
  {
    id: 'liquid' as const,
    name: 'Liquid Soul Roller',
    bpm: 174,
    rootKey: 5, // F
    scaleMode: 'dorian' as ScaleMode,
    color: '#10b981',
    icon: '🌊',
    description: 'Lush Dorian 9th jazz chords, warm rolling Rhodes pads, syncopated 16th lead cascades, and deep sub bass.'
  },
  {
    id: 'jungle' as const,
    name: '1996 Intelligent Jungle',
    bpm: 172,
    rootKey: 9, // A
    scaleMode: 'aeolian' as ScaleMode,
    color: '#06b6d4',
    icon: '🌴',
    description: 'Vintage chopped breakbeats, nostalgic atmospheric pads, raw sub bass roller, and classic dub stabs.'
  },
  {
    id: 'jumpup' as const,
    name: 'Jump-Up Laser Chaos',
    bpm: 176,
    rootKey: 0, // C
    scaleMode: 'dorian' as ScaleMode,
    color: '#f59e0b',
    icon: '🚀',
    description: 'Aggressive screech leads, triplet laser stabs, bouncy energetic drums, and relentless club drive.'
  },
  {
    id: 'breakcore' as const,
    name: 'Breakcore Glitch Assault',
    bpm: 210,
    rootKey: 2,
    scaleMode: 'harmonic-minor' as ScaleMode,
    color: '#dc2626',
    icon: '🌪️',
    description: 'Speedcore 1/64th micro-slicing, chaotic Amen stutter, abrasive distortion, and industrial sub.'
  },
  {
    id: 'house' as const,
    name: 'Classic 909 Chicago House',
    bpm: 126,
    rootKey: 0,
    scaleMode: 'aeolian' as ScaleMode,
    color: '#3b82f6',
    icon: '🏠',
    description: 'Solid 4x4 909 kick, snappy claps, swung 16th hats, organ bassline, and uplifting piano stabs.'
  },
  {
    id: 'deep-house' as const,
    name: 'Deep House & Melodic Warmth',
    bpm: 123,
    rootKey: 7,
    scaleMode: 'dorian' as ScaleMode,
    color: '#8b5cf6',
    icon: '🍸',
    description: 'Warm analog chords, subtle shakers, round FM sub bass, and dreamy tape-saturated atmospheres.'
  },
  {
    id: 'tech-house' as const,
    name: 'Tech House Club Groover',
    bpm: 128,
    rootKey: 4,
    scaleMode: 'aeolian' as ScaleMode,
    color: '#10b981',
    icon: '🕺',
    description: 'Tight clicky kick, bouncy pitched tom fills, rolling syncopated sub bass, and crisp vocal chops.'
  },
  {
    id: 'minimal-techno' as const,
    name: 'Berlin Minimal Techno',
    bpm: 130,
    rootKey: 1,
    scaleMode: 'aeolian' as ScaleMode,
    color: '#4b5563',
    icon: '🏢',
    description: 'Deep resonant kick rumble, metallic hats, hypnotic modular sequence, and industrial warehouse reverb.'
  },
  {
    id: 'trance' as const,
    name: 'Uplifting Trance 138',
    bpm: 138,
    rootKey: 9,
    scaleMode: 'aeolian' as ScaleMode,
    color: '#a855f7',
    icon: '✨',
    description: 'Fast rolling driving bassline (16th notes), massive detuned supersaws, and euphoric breakdown.'
  },
  {
    id: 'techno-trance' as const,
    name: 'Hard Techno-Trance (Acid Peak)',
    bpm: 145,
    rootKey: 2,
    scaleMode: 'phrygian' as ScaleMode,
    color: '#ef4444',
    icon: '⚡',
    description: 'Distorted 909 kick, screamin 303 acid line with resonance modulation, and peak-time rave energy.'
  },
  {
    id: 'trap' as const,
    name: 'Trap 808 Banger & Glides',
    bpm: 140,
    rootKey: 1,
    scaleMode: 'phrygian' as ScaleMode,
    color: '#f97316',
    icon: '🔥',
    description: 'Booming 808 glides, rapid 1/32 and 1/64 hi-hat rolls with pitch automation, and dark street bells.'
  },
  {
    id: 'hiphop' as const,
    name: '90s Boom Bap Street Hip-Hop',
    bpm: 92,
    rootKey: 9,
    scaleMode: 'aeolian' as ScaleMode,
    color: '#eab308',
    icon: '🎤',
    description: 'Unquantized swinging kick & fat snare, vinyl crackle, sampled jazz bassline, and raw street atmosphere.'
  },
  {
    id: 'future-bass' as const,
    name: 'Future Bass Super Chords',
    bpm: 150,
    rootKey: 3,
    scaleMode: 'dorian' as ScaleMode,
    color: '#ec4899',
    icon: '🦄',
    description: 'LFO sidechain-wobbling 7th and 9th supersaws, snappy pitched snares, and melodic 808 bass.'
  },
  {
    id: 'jazz' as const,
    name: 'Nu-Jazz & Broken Beat Fusion',
    bpm: 120,
    rootKey: 5,
    scaleMode: 'dorian' as ScaleMode,
    color: '#6366f1',
    icon: '🎷',
    description: 'Complex ii-V-I jazz changes, 11th and 13th extensions, acoustic upright bass, and Rhodes piano.'
  }
];

export const AiOrchestratorModal: React.FC<AiOrchestratorModalProps> = ({
  isOpen,
  onClose,
  tracks,
  onApplyOrchestration,
  onLog
}) => {
  const [selectedGenre, setSelectedGenre] = useState<typeof GENRE_PROFILES[0]['id']>('neurofunk');
  const [songLengthBars, setSongLengthBars] = useState<number>(64);
  const [energyProfile, setEnergyProfile] = useState<'chill' | 'rolling' | 'aggressive' | 'maximum'>('aggressive');
  const [isOrchestrating, setIsOrchestrating] = useState<boolean>(false);

  if (!isOpen) return null;

  const currentGenreData = GENRE_PROFILES.find(g => g.id === selectedGenre) || GENRE_PROFILES[0];

  const handleExecuteOrchestration = () => {
    setIsOrchestrating(true);
    onLog?.(`🤖 AI Orchestrator reading DAW modules and synthesizing ${currentGenreData.name}...`, 'info');

    setTimeout(() => {
      try {
        const config: OrchestrationConfig = {
          genre: selectedGenre,
          rootKey: currentGenreData.rootKey,
          scaleMode: currentGenreData.scaleMode,
          tempo: currentGenreData.bpm,
          songLengthBars,
          energyProfile
        };

        const result = AiOrchestratorEngine.orchestrateComposition(tracks, config);
        onApplyOrchestration(result);
        onLog?.(`✓ ${result.summary}`, 'success');
        setIsOrchestrating(false);
        onClose();
      } catch (err: any) {
        onLog?.(`Failed to orchestrate: ${err?.message || err}`, 'error');
        setIsOrchestrating(false);
      }
    }, 400);
  };

  return (
    <DetachableModalFrame id="ai-orchestrator" title="Master AI Music Orchestrator" icon="🤖" isOpen={isOpen} onClose={onClose} defaultWidth={880} defaultHeight={680} zIndex={9660}>
      <div className="bg-[#0b0817] w-full flex flex-col select-none">
        {/* Modal Header */}
        <div className="p-4 bg-[#120d24] border-b border-purple-900/50 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-600 via-cyan-500 to-emerald-400 flex items-center justify-center text-xl shadow-lg shadow-purple-950">
              🤖
            </div>
            <div>
              <h2 className="text-base font-black font-mono tracking-wider text-purple-200 uppercase flex items-center space-x-2">
                <span>Master AI Music Orchestrator</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-gradient-to-r from-emerald-950 to-cyan-950 text-emerald-300 border border-emerald-800 font-bold">
                  AUTONOMOUS COMPOSER
                </span>
              </h2>
              <p className="text-xs text-gray-400 font-mono">
                Coordinates Harmony, Drums, Phrases, Vault Presets & Mix Busses End-to-End
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-[#1c1533] hover:bg-purple-900/50 text-gray-400 hover:text-white flex items-center justify-center text-sm font-bold border border-purple-900/40"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-5 custom-scrollbar flex-1">
          {/* 1. Genre Selection Cards */}
          <div>
            <label className="text-xs font-mono font-bold text-gray-400 uppercase tracking-wider block mb-2.5">
              1. Select Production Genre Profile
            </label>
            <div className="grid grid-cols-2 gap-3 max-h-64 overflow-y-auto custom-scrollbar p-1">
              {GENRE_PROFILES.map((genre) => {
                const isSelected = selectedGenre === genre.id;
                return (
                  <div
                    key={genre.id}
                    onClick={() => setSelectedGenre(genre.id)}
                    className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-purple-950/40 border-purple-500 shadow-lg shadow-purple-950/60 ring-2 ring-purple-500/40'
                        : 'bg-[#100b21] border-purple-950 hover:border-purple-800/60 hover:bg-[#150f2c]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center space-x-2">
                        <span className="text-lg">{genre.icon}</span>
                        <span className="text-sm font-mono font-bold" style={{ color: genre.color }}>
                          {genre.name}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/60 text-purple-300 font-bold">
                        {genre.bpm} BPM
                      </span>
                    </div>
                    <p className="text-xs text-gray-400 font-mono leading-relaxed">
                      {genre.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Composition Scope & Energy Controls */}
          <div className="grid grid-cols-2 gap-4">
            {/* Song Length */}
            <div className="bg-[#100b21] p-3.5 rounded-xl border border-purple-950">
              <label className="text-xs font-mono font-bold text-gray-400 uppercase tracking-wider block mb-2">
                2. Composition Duration
              </label>
              <div className="grid grid-cols-4 gap-2">
                {[
                  { label: '32 Bars', bars: 32 },
                  { label: '64 Bars', bars: 64 },
                  { label: '128 Bars', bars: 128 },
                  { label: '256 Bars', bars: 256 }
                ].map(item => (
                  <button
                    key={item.bars}
                    onClick={() => setSongLengthBars(item.bars)}
                    className={`py-2 rounded-lg text-xs font-mono font-bold border transition-all ${
                      songLengthBars === item.bars
                        ? 'bg-emerald-500 text-black border-emerald-400 font-black'
                        : 'bg-[#181131] text-gray-300 border-purple-900/50 hover:bg-purple-900/40'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Dynamic Energy Profile */}
            <div className="bg-[#100b21] p-3.5 rounded-xl border border-purple-950">
              <label className="text-xs font-mono font-bold text-gray-400 uppercase tracking-wider block mb-2">
                3. Energy & Groove Drive
              </label>
              <div className="grid grid-cols-4 gap-2">
                {(['chill', 'rolling', 'aggressive', 'maximum'] as const).map(energy => (
                  <button
                    key={energy}
                    onClick={() => setEnergyProfile(energy)}
                    className={`py-2 rounded-lg text-xs font-mono font-bold uppercase border transition-all ${
                      energyProfile === energy
                        ? 'bg-cyan-500 text-black border-cyan-400 font-black'
                        : 'bg-[#181131] text-gray-300 border-purple-900/50 hover:bg-purple-900/40'
                    }`}
                  >
                    {energy}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 3. Inspection of Connected Modules */}
          <div className="bg-[#0e091d] p-3.5 rounded-xl border border-purple-950/80">
            <h4 className="text-[11px] font-mono font-bold text-gray-400 uppercase mb-2">
              DAW Modules Scheduled for Autonomous Orchestration:
            </h4>
            <div className="grid grid-cols-4 gap-2 text-[10px] font-mono">
              <div className="p-2 rounded bg-black/40 border border-purple-900/30 flex items-center space-x-1.5 text-gray-300">
                <span className="text-emerald-400">✓</span>
                <span>GenreTemplateEngine (Arrangement)</span>
              </div>
              <div className="p-2 rounded bg-black/40 border border-purple-900/30 flex items-center space-x-1.5 text-gray-300">
                <span className="text-emerald-400">✓</span>
                <span>SymbolicHarmonicEngine (Progression)</span>
              </div>
              <div className="p-2 rounded bg-black/40 border border-purple-900/30 flex items-center space-x-1.5 text-gray-300">
                <span className="text-emerald-400">✓</span>
                <span>PhraseFactory (Vector Zipping)</span>
              </div>
              <div className="p-2 rounded bg-black/40 border border-purple-900/30 flex items-center space-x-1.5 text-gray-300">
                <span className="text-emerald-400">✓</span>
                <span>8-Stem Multi-Out Mix Routing</span>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-[#120d24] border-t border-purple-900/50 flex items-center justify-between">
          <div className="text-xs font-mono text-gray-400">
            Selected: <span className="text-emerald-400 font-bold">{currentGenreData.name}</span> ({songLengthBars} Bars, {currentGenreData.bpm} BPM)
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-mono font-bold text-gray-400 hover:text-white bg-transparent hover:bg-purple-950/60"
            >
              Cancel
            </button>
            <button
              onClick={handleExecuteOrchestration}
              disabled={isOrchestrating}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 via-cyan-500 to-emerald-400 hover:brightness-110 text-black font-black text-xs font-mono shadow-lg shadow-purple-950/80 transition-all active:scale-95 flex items-center space-x-2 disabled:opacity-50"
            >
              <span>{isOrchestrating ? '⏳ Orchestrating Track...' : '⚡ Orchestrate Full Composition'}</span>
            </button>
          </div>
        </div>
      </div>
    </DetachableModalFrame>
  );
};
