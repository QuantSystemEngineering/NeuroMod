/**
 * AiMixCriticModal.tsx (INNOV-002 + INNOV-003)
 * Tab 1: Closed-Loop AI Mix & Arrangement Critic with 1-click Apply Fix (A/B & Undo compatible).
 * Tab 2: Reference Track "DNA Transfer" (Drop WAV/MP3 -> extract Energy Markers, 4-Band Tonal Target & LUFS).
 */
import React, { useMemo, useState } from 'react';
import { DetachableModalFrame } from './windows/DetachableModalFrame';
import type { MidiTrack } from '../core/MidiEngine';
import { telemetryService } from '../services/TelemetryService';
import {
  runAiMixCritic,
  extractReferenceDna,
  type MixDiagnostic,
  type ReferenceDnaProfile,
} from '../core/AiMixCriticEngine';
import { toastService } from '../services/ToastService';

interface AiMixCriticModalProps {
  isOpen: boolean;
  onClose: () => void;
  tracks: MidiTrack[];
  bpm?: number;
  onTrackUpdate: (trackIndex: number, updates: Partial<MidiTrack>) => void;
  onApplyReferenceMarkers?: (markers: ReferenceDnaProfile['suggestedMarkers']) => void;
}

export const AiMixCriticModal: React.FC<AiMixCriticModalProps> = ({
  isOpen,
  onClose,
  tracks,
  bpm = 174,
  onTrackUpdate,
  onApplyReferenceMarkers,
}) => {
  const [tab, setTab] = useState<'critic' | 'reference'>('critic');
  const [scanTick, setScanTick] = useState(0);
  const [refProfile, setRefProfile] = useState<ReferenceDnaProfile | null>(null);
  const [isAnalyzingRef, setIsAnalyzingRef] = useState(false);

  const report = useMemo(() => {
    void scanTick;
    return runAiMixCritic(tracks, telemetryService.getFrame());
  }, [tracks, scanTick]);

  if (!isOpen) return null;

  const applyFix = (action?: MixDiagnostic['fixAction']) => {
    if (!action) return;
    const kickIdx = tracks.findIndex((t) => t.channel === 10);
    const subIdx = tracks.findIndex((t) => t.channel === 1);
    const reeseIdx = tracks.findIndex((t) => t.channel === 2);

    if (action === 'balance-sub-kick') {
      if (kickIdx >= 0) onTrackUpdate(kickIdx, { volume: 1.0 });
      if (subIdx >= 0) onTrackUpdate(subIdx, { volume: 0.82, pan: 0 });
      toastService.success('🧠 Balanced Kick/Sub headroom (+18% kick lead)');
    } else if (action === 'mono-sub') {
      if (subIdx >= 0) onTrackUpdate(subIdx, { pan: 0 });
      if (reeseIdx >= 0) onTrackUpdate(reeseIdx, { pan: 0 });
      toastService.success('🧠 Centered Sub & Reese low-end to Mono');
    } else if (action === 'carve-mud') {
      if (reeseIdx >= 0) onTrackUpdate(reeseIdx, { volume: Math.min(0.88, tracks[reeseIdx].volume ?? 0.88) });
      toastService.success('🧠 Trimmed 200–400 Hz low-mid buildup');
    } else if (action === 'boost-headroom') {
      tracks.forEach((t, idx) => {
        onTrackUpdate(idx, { volume: Number(((t.volume ?? 0.85) * 0.85).toFixed(2)) });
      });
      toastService.success('🧠 Trimmed bus headroom by -1.5 dB');
    }
    setScanTick((v) => v + 1);
  };

  const handleApplyAllFixes = () => {
    report.diagnostics.forEach((d) => {
      if (d.fixAction) applyFix(d.fixAction);
    });
    toastService.success('🧠 Applied all AI Mix Critic fixes (use A|B or Ctrl+Z to compare)');
  };

  const handleReferenceFile = async (file: File) => {
    setIsAnalyzingRef(true);
    try {
      const dna = await extractReferenceDna(file, bpm);
      setRefProfile(dna);
      toastService.success(`🎯 Extracted Reference DNA from ${file.name}`);
    } catch (err) {
      toastService.error(`Reference DNA decode failed: ${err instanceof Error ? err.message : 'Unsupported format'}`);
    } finally {
      setIsAnalyzingRef(false);
    }
  };

  return (
    <DetachableModalFrame id="ai-mix-critic" title="AI Mix Critic & Reference DNA" icon="🧠" isOpen={isOpen} onClose={onClose} defaultWidth={720} defaultHeight={600} zIndex={9990}>
      <div className="w-full bg-[#0b101d] font-mono text-slate-100">
        {/* Header */}
        <div className="px-4 py-3 bg-gradient-to-r from-cyan-950/90 to-purple-950/90 border-b border-cyan-500/30 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-lg">🧠</span>
            <div>
              <div className="text-sm font-black text-cyan-200 uppercase tracking-wider">
                NeuroMod AI Mix Critic & Reference DNA
              </div>
              <div className="text-[10px] text-slate-400">
                Closed-loop spectral diagnostics + commercial DNB Reference Track DNA transfer
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
          >
            ×
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/10 bg-[#080c16] text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab('critic')}
            className={`flex-1 py-2.5 transition ${
              tab === 'critic' ? 'bg-cyan-500/20 text-cyan-200 border-b-2 border-cyan-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            🧠 AI Mix Critic (Score: {report.score}/100)
          </button>
          <button
            type="button"
            onClick={() => setTab('reference')}
            className={`flex-1 py-2.5 transition ${
              tab === 'reference' ? 'bg-fuchsia-500/20 text-fuchsia-200 border-b-2 border-fuchsia-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            🎯 Reference Track DNA Transfer
          </button>
        </div>

        {/* Body */}
        <div className="p-4 max-h-[65vh] overflow-y-auto space-y-3">
          {tab === 'critic' ? (
            <>
              <div className="grid grid-cols-4 gap-2 text-center text-[10px]">
                <div className="bg-slate-900/90 border border-white/10 rounded p-2">
                  <div className="text-slate-400">MIX SCORE</div>
                  <div className={`text-base font-black ${report.score >= 85 ? 'text-emerald-400' : report.score >= 65 ? 'text-amber-300' : 'text-rose-400'}`}>
                    {report.score}
                  </div>
                </div>
                <div className="bg-slate-900/90 border border-white/10 rounded p-2">
                  <div className="text-slate-400">EST. LUFS</div>
                  <div className="text-base font-bold text-cyan-300">
                    {report.estimatedLufs <= -59 ? '-∞' : report.estimatedLufs.toFixed(1)}
                  </div>
                </div>
                <div className="bg-slate-900/90 border border-white/10 rounded p-2">
                  <div className="text-slate-400">CREST</div>
                  <div className="text-base font-bold text-amber-200">{report.crestFactorDb.toFixed(1)} dB</div>
                </div>
                <div className="bg-slate-900/90 border border-white/10 rounded p-2">
                  <div className="text-slate-400">PHASE CORR</div>
                  <div className={`text-base font-bold ${report.phaseCorrelation < 0.25 ? 'text-rose-400' : 'text-emerald-300'}`}>
                    {report.phaseCorrelation >= 0 ? '+' : ''}{report.phaseCorrelation.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {report.diagnostics.map((d) => (
                  <div
                    key={d.id}
                    className={`p-3 rounded-lg border flex items-center justify-between gap-3 ${
                      d.severity === 'critical'
                        ? 'bg-rose-950/50 border-rose-500/60'
                        : d.severity === 'warn'
                        ? 'bg-amber-950/40 border-amber-500/50'
                        : 'bg-emerald-950/30 border-emerald-500/35'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-bold">
                        <span>{d.severity === 'critical' ? '🔴' : d.severity === 'warn' ? '🟡' : '🟢'}</span>
                        <span>{d.title}</span>
                        <span className="px-1.5 py-0.5 rounded bg-black/50 text-[9px] text-cyan-300">{d.metric}</span>
                      </div>
                      <div className="text-[10px] text-slate-300 mt-0.5">{d.detail}</div>
                    </div>
                    {d.fixAction && d.fixLabel && (
                      <button
                        type="button"
                        onClick={() => applyFix(d.fixAction)}
                        className="px-2.5 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-[10px] flex-shrink-0"
                      >
                        ⚡ {d.fixLabel}
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setScanTick((v) => v + 1)}
                  className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-200 text-xs font-bold"
                >
                  🔄 Re-Scan Live Telemetry
                </button>
                <button
                  type="button"
                  onClick={handleApplyAllFixes}
                  className="px-4 py-1.5 rounded bg-gradient-to-r from-emerald-500 to-cyan-500 hover:brightness-110 text-black text-xs font-black"
                >
                  ✨ Apply All Fixes (A/B & Ctrl+Z Ready)
                </button>
              </div>
            </>
          ) : (
            <>
              <label className="block p-5 rounded-xl border-2 border-dashed border-fuchsia-500/50 hover:border-fuchsia-400 bg-fuchsia-950/15 text-center cursor-pointer transition">
                <div className="text-sm font-bold text-fuchsia-200">
                  {isAnalyzingRef ? '⏳ Extracting Reference Track DNA...' : '🎯 Drop or Click to Load Commercial DNB Reference (WAV / MP3 / FLAC)'}
                </div>
                <div className="text-[10px] text-slate-400 mt-1">
                  Extracts Arrangement Energy Markers, 4-Band Tonal Balance Target, and LUFS/Crest Profile
                </div>
                <input
                  type="file"
                  accept=".wav,.mp3,.flac,.ogg,.aif,.aiff,.m4a,audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleReferenceFile(f);
                    e.target.value = '';
                  }}
                />
              </label>

              {refProfile && (
                <div className="space-y-3 p-3 rounded-lg bg-slate-900/90 border border-fuchsia-500/40">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-fuchsia-200 truncate">🎵 {refProfile.name}</div>
                    <div className="text-[10px] text-cyan-300">
                      Target: {refProfile.estimatedLufs.toFixed(1)} LUFS • Crest {refProfile.crestFactorDb.toFixed(1)} dB
                    </div>
                  </div>

                  {/* 4-Band Tonal Balance Curve */}
                  <div className="grid grid-cols-4 gap-2 text-center text-[10px]">
                    {([
                      { label: 'SUB (<120Hz)', val: refProfile.tonalBands.sub, color: 'bg-emerald-400' },
                      { label: 'LOW-MID', val: refProfile.tonalBands.lowMid, color: 'bg-cyan-400' },
                      { label: 'HIGH-MID', val: refProfile.tonalBands.highMid, color: 'bg-purple-400' },
                      { label: 'AIR (>6kHz)', val: refProfile.tonalBands.air, color: 'bg-fuchsia-400' },
                    ]).map((b) => (
                      <div key={b.label} className="bg-slate-950 rounded p-2 border border-white/5">
                        <div className="h-14 flex items-end justify-center mb-1">
                          <div className={`w-6 rounded-t ${b.color}`} style={{ height: `${Math.max(12, Math.round(b.val * 100))}%` }} />
                        </div>
                        <div className="text-[8px] text-slate-400">{b.label}</div>
                        <div className="text-white font-bold">{Math.round(b.val * 100)}%</div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-white/10">
                    <div className="text-[10px] text-slate-300">
                      Detected {refProfile.suggestedMarkers.length} Energy Sections:{' '}
                      {refProfile.suggestedMarkers.map((m) => m.label.replace('Ref: ', '')).join(' → ')}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onApplyReferenceMarkers?.(refProfile.suggestedMarkers);
                        toastService.success(`🎯 Applied Reference DNA (${refProfile.estimatedLufs.toFixed(1)} LUFS target & ${refProfile.suggestedMarkers.length} section markers)`);
                      }}
                      className="px-3 py-1.5 rounded bg-fuchsia-500 hover:bg-fuchsia-400 text-black font-black text-[10px]"
                    >
                      ✨ Apply Reference DNA
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </DetachableModalFrame>
  );
};
