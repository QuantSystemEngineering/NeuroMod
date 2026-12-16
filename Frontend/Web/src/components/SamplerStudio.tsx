import React, { useState } from 'react';
import { dnbSampler, DnbDrumKit, SamplerVoiceParams } from '../audio/DnbSamplerEngine';
import { JuceBridge } from '../services/JuceBridge';
import { Disc, Layers, Play, Volume2, Sparkles, Sliders, Music, RotateCcw } from 'lucide-react';
import { LiveLooperPanel } from './LiveLooperPanel';

interface SamplerStudioProps {
  onLog: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

export const SamplerStudio: React.FC<SamplerStudioProps> = ({ onLog }) => {
  const kits = dnbSampler.getAvailableKits();
  const [selectedKitId, setSelectedKitId] = useState<string>(dnbSampler.getCurrentKitId());
  const [selectedChannel, setSelectedChannel] = useState<number>(10); // Default to Kick
  const [, setForceRender] = useState<number>(0);

  const currentVoice = dnbSampler.getVoiceConfig(selectedChannel);

  const handleSelectKit = (kitId: string) => {
    setSelectedKitId(kitId);
    dnbSampler.loadKit(kitId);
    setForceRender(v => v + 1);
    const kit = kits.find(k => k.id === kitId);
    onLog(`🎛️ Loaded Sampler Kit: ${kit?.name || kitId}`, 'success');
  };

  const handleTriggerPad = (channel: number, rootNote: number) => {
    dnbSampler.triggerNote(channel, rootNote, 115, 0.4);
    const bridge = JuceBridge.getInstance();
    void bridge.triggerNativeNote(channel, rootNote, 0.9);
    setTimeout(() => {
      void bridge.triggerNativeNoteOff(channel, rootNote);
    }, 400);
    const v = dnbSampler.getVoiceConfig(channel);
    onLog(`🥁 Pad Audition: ${v?.name || `Ch ${channel}`} (Note: ${rootNote})`);
  };

  const handleUpdateVoiceParam = (param: keyof SamplerVoiceParams, val: any) => {
    dnbSampler.updateVoiceConfig(selectedChannel, { [param]: val });
    setForceRender(v => v + 1);
  };

  // Channels overview
  const channelList = [
    { channel: 10, name: 'Kick / Direct', note: 36, color: '#ef4444' },
    { channel: 11, name: 'Snare / Ghost', note: 38, color: '#f97316' },
    { channel: 12, name: 'Breaks Slicer', note: 36, color: '#eab308' },
    { channel: 1,  name: 'Sub Bass', note: 24, color: '#3b82f6' },
    { channel: 2,  name: 'Mid Reese Stab', note: 38, color: '#6366f1' },
    { channel: 5,  name: 'FX Sweep / Impact', note: 60, color: '#ec4899' },
  ];

  return (
    <div className="bg-[#09080e]/95 border border-purple-900/40 rounded-xl p-5 shadow-2xl backdrop-blur-md space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-purple-900/30 pb-3">
        <div className="flex items-center space-x-3">
          <div className="w-3 h-3 rounded-full bg-purple-400 shadow-[0_0_10px_#a855f7] animate-pulse" />
          <div>
            <h2 className="text-sm font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-purple-400 via-emerald-300 to-purple-200 uppercase">
              DNB MULTI-MODE SAMPLER & DRUM KITS
            </h2>
            <p className="text-[11px] text-gray-400 font-mono">
              Zero-Copy Buffer Pool • OneShot / Slice / Chromatic Modes • Transient Pitch Punch
            </p>
          </div>
        </div>

        {/* Kit Selector */}
        <div className="flex items-center space-x-2">
          <span className="text-xs font-mono text-purple-300">Active Kit:</span>
          <div className="flex space-x-1.5 bg-[#050408] p-1 rounded-lg border border-purple-900/40">
            {kits.map(kit => (
              <button
                key={kit.id}
                onClick={() => handleSelectKit(kit.id)}
                className={`px-3 py-1 text-xs font-mono font-bold rounded transition-all ${
                  selectedKitId === kit.id
                    ? 'bg-purple-600 text-white shadow-md shadow-purple-950 font-black'
                    : 'text-gray-400 hover:text-purple-300'
                }`}
              >
                {kit.name}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 6 Drum Pads Trigger Matrix */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
        {channelList.map(pad => {
          const isSelected = selectedChannel === pad.channel;
          const voice = dnbSampler.getVoiceConfig(pad.channel);
          return (
            <div
              key={pad.channel}
              onClick={() => setSelectedChannel(pad.channel)}
              className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between relative group ${
                isSelected
                  ? 'bg-purple-950/60 border-purple-500 shadow-[0_0_15px_rgba(168,85,247,0.3)]'
                  : 'bg-[#0d0c14] border-gray-800 hover:border-purple-800/60'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: pad.color }}
                />
                <span className="text-[10px] font-mono text-gray-500 uppercase">Ch {pad.channel}</span>
              </div>

              <div className="space-y-0.5 mb-3">
                <div className="text-xs font-bold text-gray-200 truncate">{voice?.name || pad.name}</div>
                <div className="text-[10px] font-mono text-emerald-400 uppercase tracking-wider">
                  [{voice?.mode || 'oneshot'}]
                </div>
              </div>

              {/* Pad Audition Button */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleTriggerPad(pad.channel, pad.note);
                }}
                className="w-full py-2 rounded-lg bg-[#1a1626] hover:bg-emerald-500 hover:text-black text-purple-300 border border-purple-800/40 text-xs font-bold font-mono transition-all flex items-center justify-center space-x-1 active:scale-95 shadow-md"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>HIT</span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Selected Channel Deep Voice Inspector */}
      {currentVoice && (
        <div className="bg-[#050408]/90 border border-purple-900/30 rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-purple-900/20 pb-2">
            <div className="flex items-center space-x-2">
              <Sliders className="w-4 h-4 text-emerald-400" />
              <span className="text-xs font-bold font-mono text-gray-200 uppercase">
                Channel {selectedChannel} Voice Parameters: {currentVoice.name}
              </span>
            </div>

            {/* Mode Tag & Reverse Slice Toggle */}
            <div className="flex items-center space-x-1.5">
              <button
                onClick={() => handleUpdateVoiceParam('reverse', !currentVoice.reverse)}
                className={`px-2.5 py-1 text-[11px] font-mono font-bold rounded transition-all flex items-center space-x-1 ${
                  currentVoice.reverse
                    ? 'bg-purple-600 text-white font-black shadow-[0_0_8px_#a855f7]'
                    : 'bg-black/50 text-gray-500 hover:text-gray-300 border border-gray-800'
                }`}
                title="Reverse Slice / Sample Playback"
              >
                <RotateCcw className="w-3 h-3" />
                <span>REVERSE SLICE</span>
              </button>

              {(['oneshot', 'slice', 'chromatic'] as const).map(mode => (
                <button
                  key={mode}
                  onClick={() => handleUpdateVoiceParam('mode', mode)}
                  className={`px-2.5 py-1 text-[11px] font-mono font-bold rounded transition-all ${
                    currentVoice.mode === mode
                      ? 'bg-emerald-600 text-black font-black'
                      : 'bg-black/50 text-gray-500 hover:text-gray-300 border border-gray-800'
                  }`}
                >
                  {mode.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          {/* Sliders Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs font-mono">
            {/* Pitch Tuning */}
            <div className="space-y-1">
              <div className="flex justify-between text-gray-400">
                <span>Pitch Tune:</span>
                <span className="text-emerald-400">{currentVoice.pitchTune > 0 ? `+${currentVoice.pitchTune}` : currentVoice.pitchTune} st</span>
              </div>
              <input
                type="range"
                min="-24"
                max="24"
                step="1"
                value={currentVoice.pitchTune}
                onChange={(e) => handleUpdateVoiceParam('pitchTune', Number(e.target.value))}
                className="w-full accent-emerald-500 bg-gray-800 h-1.5 rounded cursor-pointer"
              />
            </div>

            {/* Transient Punch Envelope */}
            <div className="space-y-1">
              <div className="flex justify-between text-gray-400">
                <span>Transient Punch:</span>
                <span className="text-purple-400">+{currentVoice.pitchEnvAmount} st</span>
              </div>
              <input
                type="range"
                min="0"
                max="24"
                step="1"
                value={currentVoice.pitchEnvAmount}
                onChange={(e) => handleUpdateVoiceParam('pitchEnvAmount', Number(e.target.value))}
                className="w-full accent-purple-500 bg-gray-800 h-1.5 rounded cursor-pointer"
              />
            </div>

            {/* Attack */}
            <div className="space-y-1">
              <div className="flex justify-between text-gray-400">
                <span>Attack:</span>
                <span className="text-cyan-400">{Math.round(currentVoice.attack * 1000)}ms</span>
              </div>
              <input
                type="range"
                min="0.001"
                max="0.2"
                step="0.005"
                value={currentVoice.attack}
                onChange={(e) => handleUpdateVoiceParam('attack', Number(e.target.value))}
                className="w-full accent-cyan-500 bg-gray-800 h-1.5 rounded cursor-pointer"
              />
            </div>

            {/* Decay */}
            <div className="space-y-1">
              <div className="flex justify-between text-gray-400">
                <span>Decay:</span>
                <span className="text-amber-400">{Math.round(currentVoice.decay * 1000)}ms</span>
              </div>
              <input
                type="range"
                min="0.05"
                max="1.5"
                step="0.05"
                value={currentVoice.decay}
                onChange={(e) => handleUpdateVoiceParam('decay', Number(e.target.value))}
                className="w-full accent-amber-500 bg-gray-800 h-1.5 rounded cursor-pointer"
              />
            </div>
          </div>

          {/* Interactive Pro PCM Waveform & Transient Slice Strip */}
          <div className="bg-[#0b0d14] rounded-lg p-3 border border-white/10 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-gray-200 font-bold flex items-center space-x-1.5">
                <Music className="w-3.5 h-3.5 text-cyan-400" />
                <span>SAMPLE PCM WAVEFORM &amp; TRANSIENT SLICE STRIP</span>
              </span>
              <span className="text-gray-400 text-[11px]">
                Sample: <span className="text-emerald-400 font-bold">{currentVoice.sampleId}</span>
              </span>
            </div>

            {/* Studio-Grade Mirrored Peak + RMS Gradient PCM Display with Clickable Slices */}
            <div className="relative h-28 bg-[#070a12] rounded-md border border-white/10 overflow-hidden flex items-center justify-center">
              {(() => {
                const buf = dnbSampler.getSampleBuffer(currentVoice.sampleId);
                if (!buf) {
                  return (
                    <div className="text-xs text-gray-500 font-mono">
                      Generating synthetic high-impact PCM buffers...
                    </div>
                  );
                }

                const channelData = buf.getChannelData(0);
                const cols = 240;
                const bucketSize = Math.max(1, Math.floor(channelData.length / cols));
                const peaks: number[] = [];
                const rmsVals: number[] = [];
                for (let c = 0; c < cols; c++) {
                  const start = c * bucketSize;
                  const end = Math.min(channelData.length, start + bucketSize);
                  let pk = 0;
                  let sumSq = 0;
                  for (let i = start; i < end; i++) {
                    const v = channelData[i] || 0;
                    const av = Math.abs(v);
                    if (av > pk) pk = av;
                    sumSq += v * v;
                  }
                  peaks.push(Math.min(1, pk));
                  rmsVals.push(Math.min(1, Math.sqrt(sumSq / Math.max(1, end - start))));
                }

                const sliceCount = currentVoice.mode === 'slice' ? (currentVoice.sliceCount || 16) : 1;
                const peakTopPath = peaks.map((p, i) => `L ${(i / (cols - 1)) * 600} ${50 - p * 44}`).join(' ');
                const peakBotPath = [...peaks].reverse().map((p, ri) => `L ${((cols - 1 - ri) / (cols - 1)) * 600} ${50 + p * 44}`).join(' ');
                const rmsTopPath = rmsVals.map((r, i) => `L ${(i / (cols - 1)) * 600} ${50 - r * 42}`).join(' ');
                const rmsBotPath = [...rmsVals].reverse().map((r, ri) => `L ${((cols - 1 - ri) / (cols - 1)) * 600} ${50 + r * 42}`).join(' ');

                return (
                  <div className="w-full h-full relative flex items-center">
                    <svg className="w-full h-full" preserveAspectRatio="none" viewBox="0 0 600 100">
                      <defs>
                        <linearGradient id="nmPcmPeakGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.85" />
                          <stop offset="50%" stopColor="#818cf8" stopOpacity="0.45" />
                          <stop offset="100%" stopColor="#10b981" stopOpacity="0.85" />
                        </linearGradient>
                        <linearGradient id="nmPcmRmsGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.65" />
                          <stop offset="50%" stopColor="#34d399" stopOpacity="0.35" />
                          <stop offset="100%" stopColor="#e0f2fe" stopOpacity="0.65" />
                        </linearGradient>
                      </defs>
                      {/* Subtle dB Grid Lines */}
                      <line x1="0" y1="25" x2="600" y2="25" stroke="rgba(148,163,184,0.12)" strokeDasharray="3 3" />
                      <line x1="0" y1="50" x2="600" y2="50" stroke="rgba(148,163,184,0.28)" />
                      <line x1="0" y1="75" x2="600" y2="75" stroke="rgba(148,163,184,0.12)" strokeDasharray="3 3" />
                      {/* Filled Peak Envelope */}
                      <path d={`M 0 50 ${peakTopPath} ${peakBotPath} Z`} fill="url(#nmPcmPeakGrad)" stroke="#38bdf8" strokeWidth="0.9" />
                      {/* Inner Bright RMS Core */}
                      <path d={`M 0 50 ${rmsTopPath} ${rmsBotPath} Z`} fill="url(#nmPcmRmsGrad)" />
                    </svg>

                    {/* Clickable Transient Slice Regions & Glowing Markers */}
                    {currentVoice.mode === 'slice' && (
                      <div className="absolute inset-0 flex">
                        {Array.from({ length: sliceCount }, (_, sIdx) => {
                          const noteNum = currentVoice.rootNote + sIdx;
                          return (
                            <button
                              key={`slice-region-${sIdx}`}
                              type="button"
                              onClick={() => handleTriggerPad(selectedChannel, noteNum)}
                              className="flex-1 h-full border-r border-amber-400/55 hover:bg-cyan-400/15 transition-colors relative group focus:outline-none"
                              title={`Click to audition Slice S${sIdx + 1} (MIDI ${noteNum})`}
                            >
                              <span className="absolute top-0.5 left-0.5 text-[8px] font-mono font-bold text-amber-300/90 group-hover:text-cyan-200 bg-black/70 px-1 rounded">
                                S{sIdx + 1}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Quick Slices Audition Strip (when in slice mode) */}
            {currentVoice.mode === 'slice' && (
              <div className="flex items-center space-x-1 pt-1 overflow-x-auto custom-scrollbar">
                <span className="text-[10px] font-mono text-gray-500 mr-1 flex-shrink-0">Audition Slices:</span>
                {Array.from({ length: currentVoice.sliceCount || 16 }, (_, sIdx) => {
                  const noteNum = currentVoice.rootNote + sIdx;
                  return (
                    <button
                      key={`slice-btn-${sIdx}`}
                      onClick={() => handleTriggerPad(selectedChannel, noteNum)}
                      className="px-2 py-1 bg-[#120f20] hover:bg-purple-900/60 border border-purple-800/40 rounded text-[10px] font-mono font-bold text-purple-300 hover:text-white transition-all active:scale-90"
                      title={`Audition Slice ${sIdx + 1} (MIDI Note ${noteNum})`}
                    >
                      S{sIdx + 1}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Slicer / Breakbeat Info if in Slice Mode */}
          {currentVoice.mode === 'slice' && (
            <div className="p-3 bg-purple-950/30 border border-purple-900/40 rounded-lg text-xs font-mono space-y-2">
              <div className="flex items-center space-x-2 text-purple-300 font-bold">
                <Layers className="w-3.5 h-3.5" />
                <span>Break Slicer Matrix Activated (16 Dynamic Transient Slices):</span>
              </div>
              <p className="text-gray-400 text-[11px]">
                Slices are automatically mapped across chromatic keys starting at Root Note C1 (36).
                C1 = Beat 1 Kick Hit • D1 = Beat 2 Snare • F#1 = Shuffles • G1 = Ghost Snares.
              </p>
            </div>
          )}
        </div>
      )}

      {/* 8-Slot Stereo Live Looper & 30s Retro-Grab */}
      <LiveLooperPanel onLog={(msg, type) => onLog(msg, (type as 'info' | 'error' | 'success') || 'info')} />
    </div>
  );
};
