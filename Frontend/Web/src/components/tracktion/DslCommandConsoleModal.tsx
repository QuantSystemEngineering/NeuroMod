import React, { useState, useEffect, useCallback } from 'react';
import { JuceBridge } from '../../services/JuceBridge';
import { DetachableModalFrame } from '../windows/DetachableModalFrame';

interface DslCommandConsoleModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLog?: (msg: string, type?: 'info' | 'error' | 'success') => void;
}

const DSL_RECIPES: Array<{ label: string; desc: string; script: string }> = [
  {
    label: '174 BPM Neurofunk Setup',
    desc: 'Set 174 BPM, 4-bar loop, carve Reese & glue Master Mackie bus',
    script: [
      '# NeuroMod v3 — 174 BPM Neurofunk Starter',
      'transport bpm=174 loop=0..16',
      'track "NeuroReese" vol=-2.0 pan=0.0',
      'synth reese set cutoff=1850 drive=0.65 resonance=4.2',
      'synth mackie set drive=0.45 mix=0.30',
    ].join('\n'),
  },
  {
    label: 'Source Direct S950 Break',
    desc: '12-bit Akai S950 coloration + Phase Camouflage HPF on Breaks',
    script: [
      '# Source Direct 1995 Hardware Breakbeat Chain',
      'break vintage s950 rate=22050 cutoff=9600 res=0.35',
      'break camo hpf=115 mono=0.45',
      'break slice 4 trim=0 decay=0.22 pitch=-1.5',
    ].join('\n'),
  },
  {
    label: 'Living Lorenz Chaos -> Reese',
    desc: 'Route Lorenz chaotic attractor to NeuroReese filter cutoff',
    script: [
      '# Living Neuromodular Patch (Lorenz -> Reese Cutoff)',
      'chaos rate=1.8 amount=0.72 frozen=0',
      'mod route chaos_lorenz -> reese.cutoff amount=0.42 slot=0',
      'mod route chaos_rossler -> reese.drive amount=0.25 slot=1',
    ].join('\n'),
  },
  {
    label: 'SubLock 808 Punch',
    desc: 'Tighten SubLock 808 pitch drop and harmonic drive',
    script: [
      '# Clean Club-Ready SubLock 808',
      'track "SubLock 808" vol=-1.5 pan=0.0',
      'synth sub set decay=0.95 drive=0.30 glide=0.025 punch=24',
    ].join('\n'),
  },
];

export const DslCommandConsoleModal: React.FC<DslCommandConsoleModalProps> = ({
  isOpen,
  onClose,
  onLog,
}) => {
  const [script, setScript] = useState<string>(DSL_RECIPES[0].script);
  const [txLabel, setTxLabel] = useState<string>('DSL Studio Edit');
  const [busy, setBusy] = useState<boolean>(false);
  const [result, setResult] = useState<{
    ok: boolean;
    dryRun?: boolean;
    transaction?: string;
    executedCount?: number;
    actions?: string[];
    errors?: string[];
    canUndo?: boolean;
    canRedo?: boolean;
  } | null>(null);
  const [undoMeta, setUndoMeta] = useState<{
    canUndo: boolean;
    canRedo: boolean;
    undoDesc: string;
    redoDesc: string;
    bpm: number;
  }>({ canUndo: false, canRedo: false, undoDesc: '', redoDesc: '', bpm: 174 });
  const [mcpStatus, setMcpStatus] = useState<{ running: boolean; port: number; writesEnabled: boolean } | null>(null);

  const jb = JuceBridge.getInstance();

  const refreshDocMeta = useCallback(async () => {
    try {
      const snap = await jb.getDocumentSnapshot();
      if (snap && typeof snap === 'object') {
        const s = snap as Record<string, unknown>;
        setUndoMeta({
          canUndo: Boolean(s.canUndo),
          canRedo: Boolean(s.canRedo),
          undoDesc: typeof s.undoDescription === 'string' ? s.undoDescription : '',
          redoDesc: typeof s.redoDescription === 'string' ? s.redoDescription : '',
          bpm: typeof s.bpm === 'number' ? s.bpm : 174,
        });
      }
      const mcp = await jb.getMcpBridgeStatus();
      if (mcp && typeof mcp.port === 'number') setMcpStatus(mcp);
    } catch {
      // ignore in web preview
    }
  }, [jb]);

  useEffect(() => {
    if (isOpen) void refreshDocMeta();
  }, [isOpen, refreshDocMeta]);

  const runDsl = async (dryRun: boolean) => {
    setBusy(true);
    try {
      const res = await jb.executeDsl(script, txLabel || 'DSL Edit', dryRun);
      setResult(res);
      if (res?.ok) {
        onLog?.(
          dryRun
            ? `🔍 DSL Dry-Run OK (${res.executedCount ?? 0} actions validated)`
            : `⚡ DSL Executed: ${res.executedCount ?? 0} actions in 1 Undo step ("${txLabel}")`,
          'success'
        );
      } else {
        onLog?.(`⚠️ DSL reported ${(res?.errors ?? []).length} error(s)`, 'error');
      }
      await refreshDocMeta();
    } catch (e) {
      setResult({ ok: false, dryRun, errors: [e instanceof Error ? e.message : String(e)] });
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    await jb.documentUndo();
    onLog?.('↩️ Tracktion Edit Undo', 'info');
    await refreshDocMeta();
  };

  const handleRedo = async () => {
    await jb.documentRedo();
    onLog?.('↪️ Tracktion Edit Redo', 'info');
    await refreshDocMeta();
  };

  return (
    <DetachableModalFrame
      id="tracktion-dsl-console"
      title="MAGDA-Style Symbolic Command DSL & Undo Inspector"
      icon="⌘"
      isOpen={isOpen}
      onClose={onClose}
      defaultWidth={840}
      defaultHeight={620}
    >
      <div className="flex flex-col gap-3 p-4 bg-[#080912] text-slate-100 font-mono text-xs h-full">
        {/* Top Engine & Undo Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0f1222] border border-cyan-500/30">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-bold">
              te::Edit UndoManager
            </span>
            <span className="text-slate-400">BPM: <strong className="text-cyan-300">{undoMeta.bpm.toFixed(1)}</strong></span>
            {mcpStatus && (
              <button
                type="button"
                onClick={() => {
                  const next = !mcpStatus.writesEnabled;
                  void jb.setMcpWritesEnabled(next).then(() => setMcpStatus((prev) => prev ? { ...prev, writesEnabled: next } : prev));
                }}
                className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                  mcpStatus.writesEnabled
                    ? 'bg-cyan-950/70 border-cyan-500/40 text-cyan-200'
                    : 'bg-amber-950/70 border-amber-500/40 text-amber-200'
                }`}
                title="Toggle Code Mode MCP AI write access on 127.0.0.1"
              >
                🤖 MCP :{mcpStatus.port} {mcpStatus.writesEnabled ? 'WRITES ON' : 'PAUSED'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!undoMeta.canUndo}
              onClick={() => void handleUndo()}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-600 text-slate-200 font-bold"
              title={undoMeta.undoDesc ? `Undo: ${undoMeta.undoDesc}` : 'Undo'}
            >
              ↩ Undo {undoMeta.undoDesc ? `(${undoMeta.undoDesc})` : ''}
            </button>
            <button
              type="button"
              disabled={!undoMeta.canRedo}
              onClick={() => void handleRedo()}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-600 text-slate-200 font-bold"
              title={undoMeta.redoDesc ? `Redo: ${undoMeta.redoDesc}` : 'Redo'}
            >
              ↪ Redo
            </button>
          </div>
        </div>

        {/* Starter Recipes */}
        <div className="flex flex-wrap gap-1.5">
          {DSL_RECIPES.map((r) => (
            <button
              key={r.label}
              type="button"
              onClick={() => {
                setScript(r.script);
                setTxLabel(r.label);
                setResult(null);
              }}
              title={r.desc}
              className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-cyan-950/60 border border-slate-700 hover:border-cyan-500/50 text-[11px] text-cyan-200 transition-colors"
            >
              ✦ {r.label}
            </button>
          ))}
        </div>

        {/* Transaction Label + Script Editor */}
        <div className="flex items-center gap-2">
          <label className="text-[10px] uppercase text-slate-400 font-bold">Undo Label:</label>
          <input
            type="text"
            value={txLabel}
            onChange={(e) => setTxLabel(e.target.value)}
            className="flex-1 px-2.5 py-1 rounded bg-[#0c0e1a] border border-slate-700 text-slate-100 focus:outline-none focus:border-cyan-400"
            placeholder="Transaction name shown in Ctrl+Z history..."
          />
        </div>

        <textarea
          value={script}
          onChange={(e) => setScript(e.target.value)}
          rows={9}
          spellCheck={false}
          className="w-full p-3 rounded-lg bg-[#05060c] border border-slate-700 focus:border-cyan-400 focus:outline-none text-emerald-300 font-mono text-xs leading-relaxed resize-y"
          placeholder="transport bpm=174 loop=0..16&#10;synth reese set cutoff=1800 drive=0.6"
        />

        {/* Actions */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-slate-400">
            Verbs: <code className="text-cyan-300">transport</code> · <code className="text-cyan-300">track</code> · <code className="text-cyan-300">synth</code> · <code className="text-cyan-300">mod</code> · <code className="text-cyan-300">chaos</code> · <code className="text-cyan-300">break</code> · <code className="text-cyan-300">undo/redo</code>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void runDsl(true)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-amber-500/50 text-amber-200 font-bold"
            >
              🔍 Dry Run (Preview)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void runDsl(false)}
              className="px-4 py-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-black font-black shadow-md"
            >
              ⚡ Execute Atomic Transaction
            </button>
          </div>
        </div>

        {/* Inspectable Diff / Result Output */}
        {result && (
          <div
            className={`p-3 rounded-lg border text-[11px] max-h-40 overflow-y-auto ${
              result.ok
                ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-950/30 border-rose-500/40 text-rose-200'
            }`}
          >
            <div className="font-bold mb-1">
              {result.dryRun ? '🔍 DRY-RUN PREVIEW' : result.ok ? '✅ EXECUTED' : '❌ ERRORS'} —{' '}
              {result.executedCount ?? 0} action(s)
            </div>
            {(result.actions ?? []).map((a, i) => (
              <div key={i} className="text-cyan-200">• {a}</div>
            ))}
            {(result.errors ?? []).map((err, i) => (
              <div key={`e-${i}`} className="text-rose-300">⚠ {err}</div>
            ))}
          </div>
        )}
      </div>
    </DetachableModalFrame>
  );
};
export default DslCommandConsoleModal;
