import React, { useState, useEffect } from 'react';
import { reaperBridge, ReaperTransportState } from '../core/ReaperWebSocketBridge';
import { DnbEngine } from '../core/DnbEngine';
import { MidiEngine } from '../core/MidiEngine';

interface ReaperSyncPanelProps {
  midiEngine: MidiEngine;
  onLog: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

export const ReaperSyncPanel: React.FC<ReaperSyncPanelProps> = ({ midiEngine, onLog }) => {
  const [transportState, setTransportState] = useState<ReaperTransportState>(reaperBridge.getState());
  const [serverUrl, setServerUrl] = useState('ws://127.0.0.1:8080/reaperscript');
  const [isConnecting, setIsConnecting] = useState(false);
  const [customLua, setCustomLua] = useState('reaper.ShowConsoleMsg("Hello from DSGNRG!\\n")');

  useEffect(() => {
    const unsubStatus = reaperBridge.subscribe('status-change', () => {
      setTransportState(reaperBridge.getState());
    });
    const unsubTransport = reaperBridge.subscribe('transport-update', () => {
      setTransportState(reaperBridge.getState());
    });
    const unsubTick = reaperBridge.subscribe('position-tick', (data) => {
      setTransportState(prev => ({ ...prev, playheadPositionBeats: data.beats, playheadPositionSec: data.sec }));
    });

    return () => {
      unsubStatus();
      unsubTransport();
      unsubTick();
    };
  }, []);

  const handleConnect = async () => {
    setIsConnecting(true);
    onLog(`🔌 Initiating ReaScript WebSocket bridge connection to ${serverUrl}...`);
    const success = await reaperBridge.connect(serverUrl);
    setIsConnecting(false);
    if (success) {
      onLog('✅ Connected to Reaper via bidirectional WebSocket ReaScript bridge!', 'success');
    } else {
      onLog('⚠️ Reaper WebSocket bridge offline (start dsgnrg_reaper_bridge.lua in Reaper)', 'info');
    }
  };

  const handleDisconnect = () => {
    reaperBridge.disconnect();
    onLog('🔌 Disconnected from Reaper DAW');
  };

  const handleExportStems = () => {
    try {
      const tracks = midiEngine.getTracks();
      const midiData = DnbEngine.exportTracksToStandardMidi(tracks, transportState.bpm || 174);
      const blob = new Blob([midiData.buffer as ArrayBuffer], { type: 'audio/midi' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${transportState.projectName || 'DNB_SESSION'}_MULTI_STEM.mid`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onLog(`💾 Exported all 8 stems to Multi-Track Type-1 Standard MIDI File (${transportState.bpm} BPM)`, 'success');
    } catch (e) {
      onLog(`❌ MIDI export failed: ${e}`, 'error');
    }
  };

  const handleExportSingleTrack = (trackIndex: number) => {
    try {
      const tracks = midiEngine.getTracks();
      const single = tracks[trackIndex];
      if (!single) return;
      const midiData = DnbEngine.exportTracksToStandardMidi([single], transportState.bpm || 174);
      const blob = new Blob([midiData.buffer as ArrayBuffer], { type: 'audio/midi' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `STEM_${single.name.replace(/[^a-zA-Z0-9]/g, '_')}_174BPM.mid`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onLog(`💾 Exported individual stem: ${single.name}`, 'success');
    } catch (e) {
      onLog(`❌ Single track export failed: ${e}`, 'error');
    }
  };

  return (
    <div className="bg-[#09080e]/95 border border-purple-900/40 rounded-xl p-5 shadow-2xl backdrop-blur-md space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-purple-900/30 pb-3">
        <div className="flex items-center space-x-3">
          <div
            className={`w-3 h-3 rounded-full ${
              transportState.connected
                ? 'bg-emerald-400 shadow-[0_0_10px_#10b981] animate-pulse'
                : 'bg-rose-500 shadow-[0_0_8px_#f43f5e]'
            }`}
          />
          <div>
            <h2 className="text-sm font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-purple-300 to-emerald-200">
              REAPER DAW INTEGRATION & MULTI-STEM EXPORT
            </h2>
            <p className="text-[11px] text-gray-400">Bidirectional ReaScript WebSocket Bridge & SMF Type 1 Stems</p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {transportState.connected ? (
            <button
              onClick={handleDisconnect}
              className="px-3 py-1 rounded bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800 text-xs font-mono font-bold transition-all"
            >
              Disconnect
            </button>
          ) : (
            <button
              onClick={handleConnect}
              disabled={isConnecting}
              className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-black text-xs font-mono font-black shadow-[0_0_12px_#10b981] transition-all"
            >
              {isConnecting ? 'Handshaking...' : 'Connect Reaper'}
            </button>
          )}
        </div>
      </div>

      {/* Connection & Telemetry Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <div className="bg-black/50 p-2.5 rounded border border-gray-800">
          <span className="text-gray-500 block text-[10px] uppercase font-mono">Project Name</span>
          <span className="text-purple-300 font-bold font-mono truncate block">
            {transportState.projectName || 'DNB_Session_001'}
          </span>
        </div>

        <div className="bg-black/50 p-2.5 rounded border border-gray-800">
          <span className="text-gray-500 block text-[10px] uppercase font-mono">BPM Sync</span>
          <span className="text-emerald-400 font-bold font-mono block">
            {transportState.bpm.toFixed(1)} BPM
          </span>
        </div>

        <div className="bg-black/50 p-2.5 rounded border border-gray-800">
          <span className="text-gray-500 block text-[10px] uppercase font-mono">Playhead Time</span>
          <span className="text-cyan-300 font-bold font-mono block">
            {transportState.playheadPositionSec.toFixed(2)}s ({transportState.playheadPositionBeats.toFixed(1)} QN)
          </span>
        </div>

        <div className="bg-black/50 p-2.5 rounded border border-gray-800">
          <span className="text-gray-500 block text-[10px] uppercase font-mono">ReaScript Socket</span>
          <span className={`font-bold font-mono block ${transportState.connected ? 'text-emerald-400' : 'text-gray-500'}`}>
            {transportState.connected ? 'ONLINE (Port 8080)' : 'STANDALONE / DISCONNECTED'}
          </span>
        </div>
      </div>

      {/* Remote Transport Bar */}
      <div className="bg-black/60 p-3 rounded-lg border border-purple-900/30 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center space-x-2">
          <button
            onClick={() => reaperBridge.play()}
            className={`px-3 py-1.5 rounded text-xs font-bold font-mono transition-all flex items-center space-x-1.5 ${
              transportState.isPlaying
                ? 'bg-emerald-500 text-black shadow-[0_0_12px_#10b981]'
                : 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/60 hover:bg-emerald-900'
            }`}
          >
            <span>▶</span>
            <span>Play</span>
          </button>

          <button
            onClick={() => reaperBridge.pause()}
            className={`px-3 py-1.5 rounded text-xs font-bold font-mono transition-all flex items-center space-x-1.5 ${
              transportState.isPaused
                ? 'bg-amber-500 text-black shadow-[0_0_12px_#f59e0b]'
                : 'bg-amber-950/60 text-amber-300 border border-amber-800/60 hover:bg-amber-900'
            }`}
          >
            <span>⏸</span>
            <span>Pause</span>
          </button>

          <button
            onClick={() => reaperBridge.stop()}
            className="px-3 py-1.5 rounded text-xs font-bold font-mono bg-zinc-900 text-gray-300 border border-zinc-700 hover:bg-zinc-800 transition-all flex items-center space-x-1.5"
          >
            <span>⏹</span>
            <span>Stop</span>
          </button>

          <button
            onClick={() => reaperBridge.record()}
            className={`px-3 py-1.5 rounded text-xs font-bold font-mono transition-all flex items-center space-x-1.5 ${
              transportState.isRecording
                ? 'bg-rose-600 text-white shadow-[0_0_12px_#f43f5e] animate-pulse'
                : 'bg-rose-950/60 text-rose-300 border border-rose-800/60 hover:bg-rose-900'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-rose-400" />
            <span>Record</span>
          </button>
        </div>

        {/* Global Multi-Stem Export Trigger */}
        <button
          onClick={handleExportStems}
          className="px-4 py-1.5 rounded-lg text-xs font-bold bg-gradient-to-r from-emerald-500 to-purple-600 hover:from-emerald-400 hover:to-purple-500 text-white shadow-[0_0_15px_rgba(16,185,129,0.5)] transition-all flex items-center space-x-2"
        >
          <span>📦</span>
          <span>Batch Export 8-Stem .MID</span>
        </button>
      </div>

      {/* Individual Stem Export List */}
      <div className="space-y-2">
        <span className="text-xs font-bold text-gray-300 block">INDIVIDUAL STEM EXPORT CHANNELS:</span>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {midiEngine.getTracks().map((track, idx) => (
            <div
              key={track.id}
              className="bg-black/50 border border-gray-800/80 rounded p-2 flex items-center justify-between text-xs"
            >
              <div className="truncate mr-2">
                <span className="text-[10px] text-gray-500 block font-mono">Ch {track.channel}</span>
                <span className="text-gray-200 font-medium truncate block">{track.name}</span>
              </div>
              <button
                onClick={() => handleExportSingleTrack(idx)}
                className="px-2 py-1 bg-purple-950/80 hover:bg-purple-900 border border-purple-800 text-purple-300 rounded text-[11px] font-mono transition-all"
                title={`Export ${track.name} to MIDI`}
              >
                .MID
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* ReaScript Custom Evaluation */}
      <div className="bg-black/40 p-3 rounded-lg border border-gray-900 space-y-2 text-xs">
        <div className="flex justify-between items-center">
          <span className="text-gray-400 font-mono text-[11px]">⚡ ReaScript Remote Execution</span>
          <button
            onClick={() => {
              reaperBridge.executeLuaScript(customLua);
              onLog(`⚡ Dispatched ReaScript execution: ${customLua.slice(0, 40)}...`);
            }}
            className="px-2.5 py-0.5 bg-emerald-950 hover:bg-emerald-900 text-emerald-400 border border-emerald-800 rounded text-[11px] font-mono"
          >
            Send to Reaper
          </button>
        </div>
        <input
          type="text"
          value={customLua}
          onChange={(e) => setCustomLua(e.target.value)}
          className="w-full bg-[#100e19] border border-gray-800 rounded px-2.5 py-1.5 text-purple-200 font-mono text-xs focus:border-purple-600 outline-none"
          placeholder="e.g. reaper.InsertTrackAtIndex(0, true)"
        />
      </div>
    </div>
  );
};
