import React, { useState, useEffect } from 'react';
import { DetachableModalFrame } from './windows/DetachableModalFrame';
import { JuceBridge, RenderStemOptions, RenderStemResult } from '../services/JuceBridge';
import { midiEngine } from '../core/MidiEngine';
import {
  Download,
  FolderOpen,
  Settings2,
  CheckCircle2,
  AlertTriangle,
  X,
  FileAudio,
  Cpu,
  Layers,
  Sparkles,
  Loader2
} from 'lucide-react';

interface StemExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectName?: string;
}

export const StemExportModal: React.FC<StemExportModalProps> = ({
  isOpen,
  onClose,
  projectName = 'NeuroMod_Project'
}) => {
  const [filenamePrefix, setFilenamePrefix] = useState(
    projectName.toLowerCase().replace(/[^a-z0-9_-]/g, '_')
  );
  const [sampleRate, setSampleRate] = useState<number>(44100);
  const [bitDepth, setBitDepth] = useState<number>(24);
  const [renderDiscreteStems, setRenderDiscreteStems] = useState<boolean>(true);
  const [applyLimiter, setApplyLimiter] = useState<boolean>(true);

  // Render Execution State
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string>('Ready to bounce');
  const [renderResult, setRenderResult] = useState<RenderStemResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (projectName) {
      setFilenamePrefix(projectName.toLowerCase().replace(/[^a-z0-9_-]/g, '_'));
    }
  }, [projectName]);

  // Listen to IPC renderProgress events from JUCE
  useEffect(() => {
    if (!isOpen) return;

    const bridge = JuceBridge.getInstance();
    const cleanupProgress = bridge.on('renderProgress', (data: any) => {
      if (typeof data?.progress === 'number') {
        setProgress(Math.round(data.progress * 100));
      }
      if (typeof data?.status === 'string') {
        setStatusMessage(data.status);
      }
    });

    const cleanupComplete = bridge.on('renderComplete', (res: RenderStemResult) => {
      setIsRendering(false);
      setRenderResult(res);
      if (!res.success) {
        setErrorMsg(res.errorMessage || 'Rendering failed.');
      }
    });

    return () => {
      cleanupProgress();
      cleanupComplete();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleStartRender = async () => {
    setErrorMsg(null);
    setRenderResult(null);
    setIsRendering(true);
    setProgress(0);
    setStatusMessage('Syncing timeline sequence to DSP engine...');

    try {
      const bridge = JuceBridge.getInstance();

      // Ensure active sequence is synced to native timeline before bouncing
      const tracks = midiEngine.getTracks();
      const payload = tracks.map(t => ({
        channel: t.channel,
        notes: (t.notes || []).map(n => ({
          note: n.note,
          velocity: n.velocity > 1 ? n.velocity / 127 : n.velocity,
          start: n.start,
          duration: n.duration
        }))
      }));
      await bridge.syncArrangeGridToNative(payload);

      const options: RenderStemOptions = {
        filenamePrefix: filenamePrefix || 'neuromod_session',
        sampleRate,
        bitDepth,
        renderDiscreteStems,
        applyLimiter
      };

      const result = await bridge.renderStems(options);
      setRenderResult(result);
      if (!result.success) {
        setErrorMsg(result.errorMessage || 'Render failed unexpectedly.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error executing render.');
    } finally {
      setIsRendering(false);
    }
  };

  const handleCancelRender = async () => {
    try {
      await JuceBridge.getInstance().cancelRender();
      setStatusMessage('Cancelling render...');
    } catch (_) {}
  };

  const handleOpenFolder = async () => {
    try {
      await JuceBridge.getInstance().openExportsFolder();
    } catch (_) {}
  };

  return (
    <DetachableModalFrame id="stem-export" title="Multi-Track Stem Audio Renderer" icon="📦" isOpen={isOpen} onClose={onClose} defaultWidth={720} defaultHeight={600} zIndex={9610}>
      <div className="relative w-full bg-gray-900 flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-gray-950/80 border-b border-gray-800">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-cyan-950 border border-cyan-500/40 text-cyan-400">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-100 flex items-center space-x-2">
                <span>Multi-Track Stem Audio Renderer</span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-cyan-950 text-cyan-400 border border-cyan-800/60">
                  Phase 4.7
                </span>
              </h2>
              <p className="text-xs text-gray-400">
                Non-realtime fast-bounce exporter (24-bit PCM Broadcast WAV)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isRendering}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-100 hover:bg-gray-800 transition disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6">
          {/* Settings Section */}
          {!renderResult && (
            <div className="space-y-4">
              {/* Prefix Input */}
              <div>
                <label className="block text-xs font-semibold text-gray-300 uppercase tracking-wider mb-1.5">
                  Export Filename Prefix
                </label>
                <input
                  type="text"
                  disabled={isRendering}
                  value={filenamePrefix}
                  onChange={e => setFilenamePrefix(e.target.value)}
                  placeholder="session_name"
                  className="w-full px-3 py-2 bg-gray-950 border border-gray-700 rounded-lg text-sm font-mono text-cyan-300 focus:outline-none focus:border-cyan-400 transition"
                />
              </div>

              {/* Quality Grid: Sample Rate & Bit Depth */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-300 uppercase tracking-wider mb-1.5">
                    Sample Rate
                  </label>
                  <select
                    disabled={isRendering}
                    value={sampleRate}
                    onChange={e => setSampleRate(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-gray-950 border border-gray-700 rounded-lg text-xs font-mono text-gray-200 focus:outline-none focus:border-cyan-400 transition"
                  >
                    <option value={44100}>44.1 kHz (CD / Standard)</option>
                    <option value={48000}>48.0 kHz (Studio / Video)</option>
                    <option value={88200}>88.2 kHz (High-Res 2x)</option>
                    <option value={96000}>96.0 kHz (Audiophile High-Res)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-300 uppercase tracking-wider mb-1.5">
                    Bit Depth
                  </label>
                  <select
                    disabled={isRendering}
                    value={bitDepth}
                    onChange={e => setBitDepth(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-gray-950 border border-gray-700 rounded-lg text-xs font-mono text-gray-200 focus:outline-none focus:border-cyan-400 transition"
                  >
                    <option value={16}>16-bit PCM (Standard CD)</option>
                    <option value={24}>24-bit PCM (Studio Standard - Recommended)</option>
                    <option value={32}>32-bit Float (Full Dynamic Headroom)</option>
                  </select>
                </div>
              </div>

              {/* Toggles */}
              <div className="space-y-3 pt-2">
                <label className="flex items-center justify-between p-3 rounded-xl bg-gray-950/60 border border-gray-800 cursor-pointer hover:border-gray-700 transition">
                  <div className="flex items-center space-x-3">
                    <Layers className="w-4 h-4 text-cyan-400" />
                    <div>
                      <div className="text-xs font-bold text-gray-200">Export 8 Discrete Channel Stems</div>
                      <div className="text-[11px] text-gray-400">
                        Bounces Kick, Snare, Breaks, Sub, Reese, Pads, Leads, and FX as separate WAV files
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={isRendering}
                    checked={renderDiscreteStems}
                    onChange={e => setRenderDiscreteStems(e.target.checked)}
                    className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between p-3 rounded-xl bg-gray-950/60 border border-gray-800 cursor-pointer hover:border-gray-700 transition">
                  <div className="flex items-center space-x-3">
                    <Sparkles className="w-4 h-4 text-emerald-400" />
                    <div>
                      <div className="text-xs font-bold text-gray-200">Master Brickwall Ceiling Limiter</div>
                      <div className="text-[11px] text-gray-400">
                        Applies -0.1 dBFS true-peak transparent ceiling to Master Mix
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={isRendering}
                    checked={applyLimiter}
                    onChange={e => setApplyLimiter(e.target.checked)}
                    className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Progress State */}
          {isRendering && (
            <div className="p-5 rounded-xl bg-gray-950 border border-cyan-500/40 space-y-4">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="flex items-center space-x-2 text-cyan-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{statusMessage}</span>
                </span>
                <span className="font-bold text-cyan-300">{progress}%</span>
              </div>
              <div className="w-full h-3 bg-gray-800 rounded-full overflow-hidden p-0.5 border border-gray-700">
                <div
                  className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400 rounded-full transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-gray-400 font-mono">
                <span className="flex items-center space-x-1.5">
                  <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Hardware Fast-Bounce Active (~30x realtime)</span>
                </span>
                <button
                  onClick={handleCancelRender}
                  className="text-red-400 hover:text-red-300 underline cursor-pointer"
                >
                  Cancel Bounce
                </button>
              </div>
            </div>
          )}

          {/* Result Summary State */}
          {renderResult && renderResult.success && (
            <div className="p-5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 space-y-4">
              <div className="flex items-center space-x-3 text-emerald-400">
                <CheckCircle2 className="w-6 h-6 flex-shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-emerald-300">Stems Successfully Bounced!</h3>
                  <p className="text-xs text-gray-300">
                    Rendered in {renderResult.renderDurationSeconds.toFixed(2)}s (
                    {renderResult.realTimeSpeedRatio.toFixed(1)}x real-time speed).
                  </p>
                </div>
              </div>

              {/* File List */}
              <div className="max-h-40 overflow-y-auto space-y-1.5 pr-2 font-mono text-xs">
                {renderResult.generatedFiles.map((file, idx) => (
                  <div
                    key={idx}
                    className="flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-gray-900/80 border border-gray-800 text-gray-300"
                  >
                    <FileAudio className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                    <span className="truncate flex-1">{file}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Error Message */}
          {errorMsg && (
            <div className="p-4 rounded-xl bg-red-950/50 border border-red-500/40 flex items-center space-x-3 text-red-300 text-xs">
              <AlertTriangle className="w-5 h-5 flex-shrink-0 text-red-400" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between px-6 py-4 bg-gray-950/80 border-t border-gray-800">
          <button
            onClick={handleOpenFolder}
            className="flex items-center space-x-2 px-3 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-xs text-gray-200 border border-gray-700 transition"
          >
            <FolderOpen className="w-4 h-4 text-cyan-400" />
            <span>Open Exports Folder</span>
          </button>

          <div className="flex items-center space-x-3">
            <button
              onClick={onClose}
              disabled={isRendering}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-400 hover:text-gray-200 hover:bg-gray-800/60 transition disabled:opacity-50"
            >
              {renderResult ? 'Close' : 'Cancel'}
            </button>

            {!renderResult && (
              <button
                onClick={handleStartRender}
                disabled={isRendering}
                className="flex items-center space-x-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white text-xs font-bold tracking-wide shadow-lg shadow-cyan-950/50 transition disabled:opacity-50"
              >
                {isRendering ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Bouncing Stems...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Start WAV Bounce</span>
                  </>
                )}
              </button>
            )}

            {renderResult && (
              <button
                onClick={() => setRenderResult(null)}
                className="flex items-center space-x-2 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold transition"
              >
                <Settings2 className="w-4 h-4" />
                <span>Bounce Another</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </DetachableModalFrame>
  );
};

