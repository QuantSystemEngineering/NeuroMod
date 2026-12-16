import React, { Suspense, lazy, useState } from 'react';
import { AiMusicBrain, ChordDefinition } from '../core/AiMusicBrain';
import { soundSynthesizer } from '../audio/DnbSoundSynthesizer';
import { NeuralMlPipeline } from '../modules/ai/NeuralMlPipeline';
import { midiEngine } from '../core/MidiEngine';
import { JuceBridge } from '../services/JuceBridge';
import { Sparkles, Bot, Music, Play, Lightbulb, Cpu } from 'lucide-react';
const MagentaAiPanel = lazy(() => import('./MagentaAiPanel').then(m => ({ default: m.MagentaAiPanel })));

interface AiComposerAssistantProps {
  rootKey: number;
  bpm: number;
  onInjectIdea: (idea: { drumNotes: any[]; bassNotes: any[]; chordNotes: any[]; genre: string }) => void;
  onLog: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

export const AiComposerAssistant: React.FC<AiComposerAssistantProps> = ({
  rootKey,
  bpm,
  onInjectIdea,
  onLog
}) => {
  const [promptText, setPromptText] = useState('Dark rolling neuro reese with 16th stutters and heavy kicks');
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeProgIndex, setActiveProgIndex] = useState(0);
  const [applySoundPreset, setApplySoundPreset] = useState(true);
  const [rtAiEnabled, setRtAiEnabled] = useState(false);
  const [rtAiHumanize, setRtAiHumanize] = useState(0.35);
  const [rtAiHarmonizeCh3, setRtAiHarmonizeCh3] = useState(true);
  const [rtAiTransformedCount, setRtAiTransformedCount] = useState(0);

  const pushRtAiConfig = (nextEn: boolean, nextHum: number, nextHarm: boolean) => {
    setRtAiEnabled(nextEn);
    setRtAiHumanize(nextHum);
    setRtAiHarmonizeCh3(nextHarm);
    void JuceBridge.getInstance().setAiModuleConfig(nextEn, nextHum, nextHarm);
  };

  React.useEffect(() => {
    let active = true;
    const poll = () => {
      void JuceBridge.getInstance().getAiModuleState().then((st) => {
        if (!active || !st) return;
        setRtAiEnabled(Boolean(st.enabled));
        setRtAiHumanize(typeof st.humanizeAmount === 'number' ? st.humanizeAmount : 0.35);
        setRtAiHarmonizeCh3(Boolean(st.harmonizeCh3));
        setRtAiTransformedCount(Number(st.transformedNotesCount) || 0);
      }).catch(() => {});
    };
    poll();
    const id = setInterval(poll, 2000);
    return () => { active = false; clearInterval(id); };
  }, []);

  const progressions = AiMusicBrain.getChordProgressions(rootKey);
  const activeProg = progressions[activeProgIndex] || progressions[0];

  // Audition single chord
  const handleAuditionChord = (chord: ChordDefinition) => {
    chord.notes.forEach((pitch, idx) => {
      const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
      const name = `${noteNames[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
      setTimeout(() => {
        soundSynthesizer.triggerPreviewNote(name, '2n', 0.85);
      }, idx * 10);
    });
    onLog(`🎹 Auditioning Chord: ${chord.name} (${chord.roman})`, 'info');
  };

  // Generate & Inject multi-track idea (+ optional C++ Synth & Mixer AUX preset wiring)
  const handleGenerateIdea = () => {
    setIsGenerating(true);
    setTimeout(() => {
      const idea = AiMusicBrain.generateIdeaFromPrompt(promptText, rootKey, 4);
      onInjectIdea(idea);
      if (applySoundPreset && idea.soundPreset) {
        const jb = JuceBridge.getInstance();
        const p = idea.soundPreset;
        void jb.setParameter('reese_cutoff', p.reeseCutoff);
        void jb.setParameter('reese_drive', p.reeseDrive);
        void jb.setParameter('reese_formant_x', p.reeseFormantX);
        void jb.setParameter('reese_formant_y', p.reeseFormantY);
        void jb.setParameter('sub_drive', p.subDrive);
        void jb.setParameter('verve_cutoff', p.verveCutoff);
        void jb.setTrackAuxSend(4, 0, p.auxSends.reeseCrush);
        void jb.setTrackAuxSend(5, 1, p.auxSends.padReverb);
        void jb.setTrackAuxSend(6, 2, p.auxSends.leadDelay);
        void jb.setTrackAuxSend(3, 3, p.auxSends.bassSidechain);
        void jb.setTrackAuxSend(4, 3, p.auxSends.bassSidechain);
      }
      setIsGenerating(false);
      onLog(`✨ ${idea.summary}`, 'success');
    }, 400);
  };

  const syncTracksToNative = () => {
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

  const handleTriggerNeuralDrumRoll = () => {
    const pipeline = NeuralMlPipeline.getInstance();
    const events = pipeline.generate16BarDrumRoll(4, 0.85);
    const tracks = midiEngine.getTracks();
    const kickTrack = tracks.find(t => t.channel === 10) || tracks[0];
    const snareTrack = tracks.find(t => t.channel === 11) || tracks[1];
    const fxTrack = tracks.find(t => t.channel === 5) || tracks[7];

    if (snareTrack) {
      snareTrack.notes.forEach(n => midiEngine.removeNote(snareTrack.id, n.id));
    }

    events.forEach((evt, idx) => {
      const targetTrack = evt.note === 36 ? kickTrack : evt.note === 49 ? fxTrack : snareTrack;
      if (targetTrack) {
        midiEngine.addNote(targetTrack.id, {
          id: `neural_roll_${Date.now()}_${idx}`,
          note: evt.note,
          velocity: evt.velocity,
          start: evt.timeBeats,
          duration: evt.durationBeats,
          track: tracks.indexOf(targetTrack),
          channel: targetTrack.channel
        });
      }
    });

    syncTracksToNative();
    onLog(`🧠 Neural ML Drum Roll Injected: ${events.length} accelerated snare/kick tension events synced to Native!`, 'success');
  };

  const handleTriggerNeuralBassline = () => {
    const pipeline = NeuralMlPipeline.getInstance();
    const events = pipeline.generateNeuralBassline({
      bars: 4,
      temperature: 0.9,
      subgenre: 'neurofunk',
      rootKey
    });
    const tracks = midiEngine.getTracks();
    const reeseTrack = tracks.find(t => t.channel === 2) || tracks[4];
    const subTrack = tracks.find(t => t.channel === 1) || tracks[3];

    if (reeseTrack) {
      reeseTrack.notes.forEach(n => midiEngine.removeNote(reeseTrack.id, n.id));
      events.forEach((evt, idx) => {
        midiEngine.addNote(reeseTrack.id, {
          id: `neural_reese_${Date.now()}_${idx}`,
          note: evt.note + 12,
          velocity: evt.velocity,
          start: evt.timeBeats,
          duration: evt.durationBeats,
          track: tracks.indexOf(reeseTrack),
          channel: reeseTrack.channel
        });
      });
    }

    if (subTrack) {
      subTrack.notes.forEach(n => midiEngine.removeNote(subTrack.id, n.id));
      events.forEach((evt, idx) => {
        midiEngine.addNote(subTrack.id, {
          id: `neural_sub_${Date.now()}_${idx}`,
          note: evt.note,
          velocity: Math.min(127, evt.velocity + 5),
          start: evt.timeBeats,
          duration: evt.durationBeats,
          track: tracks.indexOf(subTrack),
          channel: subTrack.channel
        });
      });
    }

    syncTracksToNative();
    onLog(`🧠 Neural ML Bassline Injected: ${events.length} syncopated Sub & Reese bass sequence notes synced to Native!`, 'success');
  };

  const handleTriggerModalChords = () => {
    const pipeline = NeuralMlPipeline.getInstance();
    const events = pipeline.predictModalChords(rootKey, 4, 'liquid');
    const tracks = midiEngine.getTracks();
    const padTrack = tracks.find(t => t.channel === 3) || tracks[5];

    if (padTrack) {
      padTrack.notes.forEach(n => midiEngine.removeNote(padTrack.id, n.id));
      events.forEach((evt, idx) => {
        midiEngine.addNote(padTrack.id, {
          id: `neural_chord_${Date.now()}_${idx}`,
          note: evt.note,
          velocity: evt.velocity,
          start: evt.timeBeats,
          duration: evt.durationBeats,
          track: tracks.indexOf(padTrack),
          channel: padTrack.channel
        });
      });
    }

    syncTracksToNative();
    onLog(`🧠 Neural ML Modal Chords Injected: ${events.length} voice-led pad harmonic notes synced to Native!`, 'success');
  };

  const promptChips = [
    'Dark rolling neuro reese with 16th stutters',
    'Uplifting soulful liquid 9th chords with warm bass',
    '1996 Amen break chop with heavy 808 sub drops',
    'High-energy jump-up offbeat squeak with laser bounce'
  ];

  return (
    <div className="bg-[#09080e]/95 border border-purple-900/40 rounded-xl p-5 shadow-2xl backdrop-blur-md flex flex-col space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-purple-900/30 pb-3 flex-shrink-0">
        <div className="flex items-center space-x-3">
          <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-r from-purple-400 to-cyan-400 shadow-[0_0_12px_#c084fc] animate-pulse" />
          <div>
            <h2 className="text-sm font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-purple-400 via-cyan-300 to-emerald-300 uppercase">
              AI COMPOSITION ASSISTANT & CHORD GENERATOR
            </h2>
            <p className="text-[11px] text-gray-400 font-mono">
              Natural Language Prompting • Voice-Led Chord Progressions • Multi-Track Harmony Orchestration
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          <span className="text-xs font-mono text-purple-300 bg-purple-950/80 px-2.5 py-1 rounded border border-purple-800/50">
            Root: {['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][rootKey % 12]} Minor
          </span>
          <span className="text-xs font-mono text-emerald-300 bg-emerald-950/80 px-2.5 py-1 rounded border border-emerald-800/50">
            {bpm} BPM
          </span>
        </div>
      </div>

      {/* Natural Language Prompt Box */}
      <div className="space-y-2 bg-[#05040a] rounded-xl border border-purple-900/40 p-3.5">
        <label className="text-xs font-mono font-bold text-gray-300 flex items-center space-x-1.5">
          <Bot className="w-3.5 h-3.5 text-cyan-400" />
          <span>PROMPT THE AI MUSIC BRAIN:</span>
        </label>
        <div className="flex items-center space-x-2">
          <input
            type="text"
            value={promptText}
            onChange={(e) => setPromptText(e.target.value)}
            className="flex-1 bg-[#0b0a14] border border-purple-900/50 rounded-lg px-3 py-2 text-xs text-purple-200 font-mono placeholder-gray-600 focus:outline-none focus:border-cyan-400"
            placeholder="Describe rhythm, bassline, or progression..."
          />
          <button
            onClick={handleGenerateIdea}
            disabled={isGenerating}
            className="px-4 py-2 bg-gradient-to-r from-purple-600 to-cyan-600 hover:brightness-110 text-white font-extrabold rounded-lg text-xs font-mono uppercase tracking-wider flex items-center space-x-1.5 transition-all shadow-md shadow-purple-950 active:scale-95 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
            <span>{isGenerating ? 'Synthesizing...' : 'Generate Idea'}</span>
          </button>
        </div>

        {/* Prompt Suggestion Chips */}
        <div className="flex items-center space-x-1.5 overflow-x-auto custom-scrollbar pt-1">
          <span className="text-[10px] font-mono text-gray-500 mr-1 flex-shrink-0 flex items-center space-x-0.5">
            <Lightbulb className="w-3 h-3 text-amber-400" />
            <span>Presets:</span>
          </span>
          {promptChips.map(chip => (
            <button
              key={chip}
              onClick={() => setPromptText(chip)}
              className="px-2 py-0.5 bg-[#100e1c] hover:bg-purple-900/60 border border-purple-900/30 rounded text-[10px] font-mono text-purple-300 hover:text-white transition-all whitespace-nowrap flex-shrink-0"
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {/* Harmonic Chord Progression Palette */}
      <div className="bg-[#05040a] rounded-xl border border-purple-900/40 p-4 space-y-3">
        <div className="flex items-center justify-between text-xs font-mono">
          <span className="text-emerald-400 font-bold flex items-center space-x-1.5">
            <Music className="w-3.5 h-3.5 text-emerald-400" />
            <span>HARMONIC CHORD PROGRESSION WHEEL:</span>
          </span>

          <div className="flex space-x-1">
            {progressions.map((p, idx) => (
              <button
                key={p.id}
                onClick={() => setActiveProgIndex(idx)}
                className={`px-2.5 py-0.5 rounded text-[10px] font-mono font-bold transition-all ${
                  activeProgIndex === idx
                    ? 'bg-emerald-600 text-black font-black'
                    : 'bg-black/50 text-gray-400 hover:text-gray-200 border border-gray-800'
                }`}
              >
                {p.genre.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs font-mono text-gray-400 mb-2">
            <span className="font-bold text-white">{activeProg.name}</span>
            <span className="text-[11px] text-purple-300 italic">{activeProg.mood}</span>
          </div>

          {/* Interactive Chord Cards */}
          <div className="grid grid-cols-4 gap-2.5">
            {activeProg.chords.map((chord, cIdx) => (
              <div
                key={`${chord.name}-${cIdx}`}
                onClick={() => handleAuditionChord(chord)}
                className="bg-[#0c0b16] hover:bg-[#161226] border border-purple-900/50 hover:border-emerald-500/60 rounded-lg p-3 cursor-pointer transition-all flex flex-col justify-between group active:scale-95 shadow-md"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono text-gray-500 font-bold">
                    {chord.roman}
                  </span>
                  <Play className="w-3 h-3 text-purple-400 group-hover:text-emerald-300 fill-current opacity-70 group-hover:opacity-100" />
                </div>
                <div className="my-2 text-center">
                  <span className="text-sm font-extrabold text-white font-mono group-hover:text-emerald-300 transition-colors">
                    {chord.name}
                  </span>
                </div>
                <div className="text-[9px] text-gray-500 font-mono text-center">
                  {chord.notes.length} Voices
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Neural ML Direct Stem Generators */}
      <div className="bg-[#05040a] rounded-xl border border-purple-900/40 p-4 space-y-3">
        <div className="flex items-center justify-between text-xs font-mono">
          <span className="text-purple-300 font-bold flex items-center space-x-1.5">
            <Cpu className="w-3.5 h-3.5 text-purple-400" />
            <span>NEURAL ML PIPELINE DIRECT INJECTORS (TF.JS / ONNX):</span>
          </span>
          <span className="text-[10px] text-emerald-400">8-Track & Native Bridge Sync</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <button
            onClick={handleTriggerNeuralDrumRoll}
            className="px-3 py-2.5 rounded-lg bg-[#120e24] hover:bg-purple-900/70 border border-purple-700/50 text-xs font-mono font-bold text-purple-200 hover:text-white transition-all flex items-center justify-center space-x-1.5 shadow-md active:scale-95"
          >
            <span>🥁</span>
            <span>Neural 16-Bar Drum Roll</span>
          </button>

          <button
            onClick={handleTriggerNeuralBassline}
            className="px-3 py-2.5 rounded-lg bg-[#0e1b24] hover:bg-cyan-900/70 border border-cyan-700/50 text-xs font-mono font-bold text-cyan-200 hover:text-white transition-all flex items-center justify-center space-x-1.5 shadow-md active:scale-95"
          >
            <span>🔊</span>
            <span>Neural Syncopated Bassline</span>
          </button>

          <button
            onClick={handleTriggerModalChords}
            className="px-3 py-2.5 rounded-lg bg-[#0d221a] hover:bg-emerald-900/70 border border-emerald-700/50 text-xs font-mono font-bold text-emerald-200 hover:text-white transition-all flex items-center justify-center space-x-1.5 shadow-md active:scale-95"
          >
            <span>🎹</span>
            <span>Predict Modal Chords</span>
          </button>
        </div>
      </div>

      {/* Native C++ RT AI Engine (AIModule) Controls & Preset Toggle */}
      <div className="bg-[#0b0d14] rounded-xl border border-white/10 p-4 space-y-3 font-mono text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <span className="text-emerald-300 font-bold">⚡ NATIVE C++ RT AI ENGINE (AIModule)</span>
            <span className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-cyan-300">
              {rtAiTransformedCount} notes transformed
            </span>
          </div>
          <label className="flex items-center space-x-1.5 text-[10px] text-gray-300 cursor-pointer">
            <input
              type="checkbox"
              checked={applySoundPreset}
              onChange={(e) => setApplySoundPreset(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>Apply C++ Synth &amp; AUX Preset on Prompt Generate</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center text-[11px]">
          <button
            type="button"
            onClick={() => pushRtAiConfig(!rtAiEnabled, rtAiHumanize, rtAiHarmonizeCh3)}
            className={`px-3 py-1.5 rounded-lg border font-bold transition ${
              rtAiEnabled
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                : 'bg-[#121622] border-white/10 text-gray-400 hover:text-white'
            }`}
          >
            {rtAiEnabled ? '● RT AI ACTIVE' : '○ RT AI BYPASSED'}
          </button>

          <div className="space-y-0.5">
            <div className="flex justify-between text-[10px] text-gray-400">
              <span>RT Velocity Humanize</span>
              <span className="text-cyan-300">{Math.round(rtAiHumanize * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={rtAiHumanize}
              onChange={(e) => pushRtAiConfig(rtAiEnabled, parseFloat(e.target.value), rtAiHarmonizeCh3)}
              className="w-full h-1.5 bg-slate-800 accent-cyan-400 rounded cursor-pointer"
            />
          </div>

          <label className="flex items-center space-x-2 text-[10px] text-gray-300 cursor-pointer">
            <input
              type="checkbox"
              checked={rtAiHarmonizeCh3}
              onChange={(e) => pushRtAiConfig(rtAiEnabled, rtAiHumanize, e.target.checked)}
              className="accent-purple-400"
            />
            <span>Ch 3 Pad Upper-Fifth Harmonizer</span>
          </label>
        </div>
      </div>

      {/* Google Magenta AI (Lazy-Loaded @magenta/music + Offline DSP Audio-to-MIDI) */}
      <Suspense fallback={<div className="p-3 text-xs font-mono text-purple-300">Loading Magenta AI...</div>}>
        <MagentaAiPanel bpm={bpm} onLog={onLog} />
      </Suspense>
    </div>
  );
};
