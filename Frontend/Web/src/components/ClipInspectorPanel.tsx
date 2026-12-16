import React from 'react';
import { ArrangerClip, applyClipSeedVariation } from '../types/ArrangerClipTypes';
import { DnbEngine } from '../core/DnbEngine';
import {
  Sliders,
  Repeat,
  Volume2,
  Music,
  EyeOff,
  Eye,
  Scissors,
  Layers,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  Trash2,
  Dices,
  X
} from 'lucide-react';

interface ClipInspectorPanelProps {
  clip: ArrangerClip | null;
  bpm: number;
  currentTime?: number;
  onUpdateClip: (clipId: string, updates: Partial<ArrangerClip>) => void;
  onOpenMidiEditor?: (trackIndex: number, clipId?: string) => void;
  onSplitClip?: (clipId: string, splitBeat: number) => void;
  onCropStart?: (clipId: string, startBeat: number) => void;
  onCropEnd?: (clipId: string, endBeat: number) => void;
  onFadeInToTime?: (clipId: string, beat: number) => void;
  onFadeOutFromTime?: (clipId: string, beat: number) => void;
  onConsolidate?: (clipId: string) => void;
  onQuickSlice?: (clipId: string) => void;
  onScaleClip?: (clipId: string, factor: number) => void;
  onDoubleContent?: (clipId: string) => void;
  onMakeLegato?: (clipId: string) => void;
  onReverseClip?: (clipId: string) => void;
  onBounceClip?: (clipId: string) => void;
  onSaveToLibrary?: (clipId: string) => void;
  onSelectTake?: (clipId: string, takeIndex: number) => void;
  onExtractHarmony?: (clipId: string) => void;
  onDuplicate?: (clipId: string) => void;
  onDeleteClip?: (clipId: string) => void;
  onClose?: () => void;
}

export const ClipInspectorPanel: React.FC<ClipInspectorPanelProps> = ({
  clip,
  bpm,
  currentTime = 0,
  onUpdateClip,
  onOpenMidiEditor,
  onSplitClip,
  onCropStart,
  onCropEnd,
  onFadeInToTime,
  onFadeOutFromTime,
  onConsolidate,
  onQuickSlice,
  onScaleClip,
  onDoubleContent,
  onMakeLegato,
  onReverseClip,
  onBounceClip,
  onSaveToLibrary,
  onSelectTake,
  onExtractHarmony,
  onDuplicate,
  onDeleteClip,
  onClose
}) => {
  if (!clip) {
    return (
      <div className="w-64 smokey-panel border-l border-white/10 p-4 flex flex-col items-center justify-center text-center text-gray-400 font-mono text-xs shadow-2xl">
        <Sliders className="w-8 h-8 text-gray-500 mb-2" />
        <span>No Clip Selected</span>
        <span className="text-[10px] text-gray-500 mt-1">
          Click any clip header on the timeline to inspect its parameters.
        </span>
      </div>
    );
  }

  const startBar = Math.floor(clip.start / 4) + 1;
  const startBeat = Math.floor(clip.start % 4) + 1;
  const lengthBars = (clip.duration / 4).toFixed(1);

  return (
    <div className="w-72 smokey-panel border-l border-white/10 p-4 flex flex-col justify-between font-sans text-xs text-gray-200 shadow-[0_20px_50px_rgba(0,0,0,0.92)] z-30">
      <div className="space-y-4 overflow-y-auto custom-scrollbar pr-1">
        {/* Header Bar */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center space-x-2 min-w-0">
            <div
              className="w-3.5 h-3.5 rounded-full flex-shrink-0 shadow-md"
              style={{ backgroundColor: clip.color }}
            />
            <span className="font-bold text-gray-100 truncate text-sm">
              {clip.name}
            </span>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="p-1 rounded text-gray-400 hover:text-gray-200 hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Name and Color Picker */}
        <div>
          <label className="text-[10px] uppercase font-bold text-gray-400 block mb-1">
            Clip Name
          </label>
          <input
            type="text"
            value={clip.name}
            onChange={e => onUpdateClip(clip.id, { name: e.target.value })}
            className="w-full smokey-well border border-white/10 rounded px-2.5 py-1 text-xs text-cyan-300 font-mono focus:border-cyan-400 outline-none"
          />
        </div>

        {/* Signature & Seed Section */}
        <div className="grid grid-cols-2 gap-2 smokey-well p-2.5 rounded-xl border border-white/10 font-mono">
          <div>
            <label className="text-[9px] uppercase font-bold text-gray-400 block mb-1">Signature</label>
            <select
              value={clip.timeSignature || '4/4'}
              onChange={e => onUpdateClip(clip.id, { timeSignature: e.target.value })}
              className="w-full bg-[#11131d] border border-white/10 rounded px-2 py-1 text-[11px] text-purple-200 outline-none"
            >
              {['4/4', '3/4', '6/8', '5/4', '7/8'].map(sig => (
                <option key={sig} value={sig}>{sig}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[9px] uppercase font-bold text-gray-400 block mb-1">Seed</label>
            <div className="flex items-center space-x-1">
              <input
                type="number"
                value={clip.seed ?? 1024}
                onChange={e => onUpdateClip(clip.id, { seed: Number(e.target.value) || 1 })}
                className="w-full min-w-0 bg-[#11131d] border border-white/10 rounded px-1.5 py-1 text-[11px] text-amber-300 outline-none"
              />
              <button
                onClick={() => {
                  const nextSeed = Math.floor(1000 + Math.random() * 9000);
                  const varied = applyClipSeedVariation(clip, nextSeed);
                  onUpdateClip(clip.id, { seed: varied.seed, notes: varied.notes });
                }}
                className="p-1 rounded bg-amber-950/70 hover:bg-amber-800/70 text-amber-300 border border-amber-700/50 flex-shrink-0"
                title="Re-Seed Clip Velocity & Variation"
              >
                <Dices className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Time (Position, Length & Offset) Section */}
        <div className="p-2.5 smokey-well rounded-xl border border-white/10 font-mono space-y-2">
          <div className="flex items-center justify-between text-[10px] uppercase font-bold text-gray-400">
            <span>Time Section</span>
            <span className="text-emerald-400">{startBar}.{startBeat}.1 • {lengthBars} Bars</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[10px]">
            <div>
              <label className="text-[9px] text-gray-400 block mb-0.5">Start (b)</label>
              <input
                type="number"
                min="0"
                step="0.25"
                value={Number(clip.start.toFixed(2))}
                onChange={e => onUpdateClip(clip.id, { start: Math.max(0, Number(e.target.value)) })}
                className="w-full bg-[#11131d] border border-white/10 rounded px-1.5 py-1 text-emerald-300"
              />
            </div>
            <div>
              <label className="text-[9px] text-gray-400 block mb-0.5">Length (b)</label>
              <input
                type="number"
                min="0.25"
                step="0.25"
                value={Number(clip.duration.toFixed(2))}
                onChange={e => onUpdateClip(clip.id, { duration: Math.max(0.25, Number(e.target.value)) })}
                className="w-full bg-[#11131d] border border-white/10 rounded px-1.5 py-1 text-cyan-300"
              />
            </div>
            <div>
              <label className="text-[9px] text-gray-400 block mb-0.5">Offset (b)</label>
              <input
                type="number"
                step="0.25"
                value={Number((clip.contentOffset || 0).toFixed(2))}
                onChange={e => onUpdateClip(clip.id, { contentOffset: Number(e.target.value) })}
                className="w-full bg-[#11131d] border border-white/10 rounded px-1.5 py-1 text-purple-300"
              />
            </div>
          </div>
        </div>

        {/* Loop Section (Bitwig Loop Brace) */}
        <div className="p-3 smokey-well border border-white/10 rounded-xl space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <Repeat className={`w-3.5 h-3.5 ${clip.loopEnabled ? 'text-cyan-400' : 'text-gray-500'}`} />
              <span className="text-xs font-bold text-gray-200">Loop Section</span>
            </div>
            <input
              type="checkbox"
              checked={clip.loopEnabled}
              onChange={e => onUpdateClip(clip.id, { loopEnabled: e.target.checked })}
              className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
            />
          </div>

          {clip.loopEnabled && (
            <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
              <div>
                <label className="text-[10px] text-gray-400 block mb-0.5">Loop Start</label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={clip.loopStart}
                  onChange={e => onUpdateClip(clip.id, { loopStart: Math.max(0, Number(e.target.value)) })}
                  className="w-full bg-[#11131d] border border-white/10 rounded px-2 py-1 text-cyan-300"
                />
              </div>
              <div>
                <label className="text-[10px] text-gray-400 block mb-0.5">Loop Length</label>
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={clip.loopLength}
                  onChange={e => onUpdateClip(clip.id, { loopLength: Math.max(0.5, Number(e.target.value)) })}
                  className="w-full bg-[#11131d] border border-white/10 rounded px-2 py-1 text-cyan-300"
                />
              </div>
            </div>
          )}
        </div>

        {/* Fade Section */}
        <div className="p-3 smokey-well border border-white/10 rounded-xl space-y-2 font-mono">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase text-gray-300">
            <span>Fade Section</span>
            <span className="text-cyan-300">{((clip.fadeIn || 0) + (clip.fadeOut || 0)).toFixed(1)}b total</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div>
              <div className="flex justify-between text-gray-400 mb-0.5">
                <span>Fade In</span>
                <span className="text-cyan-300">{(clip.fadeIn || 0).toFixed(2)}b</span>
              </div>
              <input
                type="range"
                min="0"
                max={Math.max(0.25, clip.duration / 2)}
                step="0.25"
                value={clip.fadeIn || 0}
                onChange={e => onUpdateClip(clip.id, { fadeIn: Number(e.target.value) })}
                className="w-full h-1.5 bg-gray-700 accent-cyan-400 rounded cursor-pointer"
              />
            </div>
            <div>
              <div className="flex justify-between text-gray-400 mb-0.5">
                <span>Fade Out</span>
                <span className="text-cyan-300">{(clip.fadeOut || 0).toFixed(2)}b</span>
              </div>
              <input
                type="range"
                min="0"
                max={Math.max(0.25, clip.duration / 2)}
                step="0.25"
                value={clip.fadeOut || 0}
                onChange={e => onUpdateClip(clip.id, { fadeOut: Number(e.target.value) })}
                className="w-full h-1.5 bg-gray-700 accent-cyan-400 rounded cursor-pointer"
              />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-[10px] text-gray-400 mb-0.5">
              <span>Slope Curve</span>
              <span className="text-purple-300">{(clip.fadeCurve ?? 0).toFixed(2)}</span>
            </div>
            <input
              type="range"
              min="-1"
              max="1"
              step="0.05"
              value={clip.fadeCurve ?? 0}
              onChange={e => onUpdateClip(clip.id, { fadeCurve: Number(e.target.value) })}
              className="w-full h-1.5 bg-gray-700 accent-purple-400 rounded cursor-pointer"
            />
          </div>
        </div>

        {/* Expressions: Transposition, Velocity & Shuffle Section */}
        <div className="space-y-3 p-3 smokey-well border border-white/10 rounded-xl">
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="flex items-center space-x-1.5 text-gray-300">
                <Music className="w-3.5 h-3.5 text-purple-400" />
                <span>Transpose</span>
              </span>
              <span className="font-mono text-purple-300 font-bold">
                {clip.transpose > 0 ? `+${clip.transpose}` : clip.transpose} st
              </span>
            </div>
            <input
              type="range"
              min="-24"
              max="24"
              step="1"
              value={clip.transpose}
              onChange={e => onUpdateClip(clip.id, { transpose: Number(e.target.value) })}
              className="w-full h-1.5 bg-gray-700 accent-purple-400 rounded cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="flex items-center space-x-1.5 text-gray-300">
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Velocity Scale</span>
              </span>
              <span className="font-mono text-emerald-300 font-bold">
                {Math.round(clip.velocityScale * 100)}%
              </span>
            </div>
            <input
              type="range"
              min="0.2"
              max="1.8"
              step="0.05"
              value={clip.velocityScale}
              onChange={e => onUpdateClip(clip.id, { velocityScale: Number(e.target.value) })}
              className="w-full h-1.5 bg-gray-700 accent-emerald-400 rounded cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-gray-300">Shuffle</span>
              <span className="font-mono text-amber-300 font-bold">
                {Math.round((clip.shuffle || 0) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={clip.shuffle || 0}
              onChange={e => onUpdateClip(clip.id, { shuffle: Number(e.target.value) })}
              className="w-full h-1.5 bg-gray-700 accent-amber-400 rounded cursor-pointer"
            />
          </div>
        </div>

        {/* Mute Toggle & Edit in MIDI Editor Button */}
        <div className="flex space-x-1.5">
          <button
            onClick={() => onUpdateClip(clip.id, { muted: !clip.muted })}
            className={`flex-1 py-2 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center justify-center space-x-1.5 transition ${
              clip.muted
                ? 'bg-red-950/80 text-red-300 border border-red-700'
                : 'bg-gray-800 hover:bg-gray-700 text-gray-300'
            }`}
          >
            {clip.muted ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{clip.muted ? 'Muted' : 'Audible'}</span>
          </button>

          {onOpenMidiEditor && (
            <button
              onClick={() => onOpenMidiEditor(Number(clip.trackId) || 0, clip.id)}
              className="px-3 py-2 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center justify-center space-x-1.5 bg-gradient-to-r from-cyan-900 to-blue-900 hover:from-cyan-800 hover:to-blue-800 text-cyan-200 border border-cyan-500/50 shadow-md shadow-cyan-950/60 transition"
              title="Open full interactive MIDI Editor for this clip"
            >
              <Edit3 className="w-3.5 h-3.5 text-cyan-400" />
              <span>Edit Notes</span>
            </button>
          )}
        </div>

        {/* Synfire G3 Symbolic Harmony Follower Card */}
        <div className="p-2.5 rounded-lg bg-[#140e26] border border-purple-500/40 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-purple-300 flex items-center space-x-1.5">
              <span>🎼</span>
              <span>Synfire Harmony Follower</span>
            </span>
            <button
              onClick={() => onUpdateClip(clip.id, { followHarmony: !clip.followHarmony })}
              className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase transition ${
                clip.followHarmony
                  ? 'bg-purple-600 text-white shadow-sm shadow-purple-500/50'
                  : 'bg-gray-800 text-gray-400 hover:text-white'
              }`}
            >
              {clip.followHarmony ? 'Active' : 'Bypass'}
            </button>
          </div>

          {clip.followHarmony && (
            <div className="space-y-2 pt-1 border-t border-purple-900/40">
              <div className="space-y-1">
                <label className="text-[9px] uppercase font-bold text-gray-400 block">Interpretation Mode</label>
                <select
                  value={clip.harmonyMode || (clip.figureId ? 'prototype' : 'chord-tones')}
                  onChange={(e) => onUpdateClip(clip.id, { harmonyMode: e.target.value as any })}
                  className="w-full bg-[#0a0814] border border-purple-700/50 rounded px-2 py-1 text-[10px] text-purple-200 outline-none font-mono"
                >
                  <option value="chord-tones">Chord Tones (Snap to Triad/7th)</option>
                  <option value="scale-mode">Scale Mode (Conform to Mode)</option>
                  <option value="bass-root">Bass Root (Low Octave Lock)</option>
                  {clip.figureId && <option value="prototype">NeuroMod Figure Prototype</option>}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[9px] uppercase font-bold text-gray-400 block">Voice Leading</label>
                <select
                  value={clip.interpretationRules?.voiceLeading || 'smooth'}
                  onChange={(e) => onUpdateClip(clip.id, {
                    interpretationRules: {
                      ...(clip.interpretationRules || {}),
                      voiceLeading: e.target.value as any
                    }
                  })}
                  className="w-full bg-[#0a0814] border border-purple-700/50 rounded px-2 py-1 text-[10px] text-purple-200 outline-none font-mono"
                >
                  <option value="smooth">Smooth (Minimize jumps)</option>
                  <option value="fixed-register">Fixed Register Clamp</option>
                  <option value="parallel">Parallel Transposition</option>
                </select>
              </div>

              {onExtractHarmony && (
                <button
                  onClick={() => onExtractHarmony(clip.id)}
                  className="w-full py-1.5 rounded bg-purple-950/70 hover:bg-purple-900/90 text-purple-200 text-[10px] font-mono border border-purple-800/50 flex items-center justify-center space-x-1.5 transition"
                  title="Extract chord progression from this clip's notes into the Master Harmonic Lane"
                >
                  <span>✨</span>
                  <span>Extract Chords to Master Lane</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* DNB Groove DNA & Swing Card */}
        <div className="smokey-well border border-cyan-900/40 rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <span className="text-sm">🥁</span>
              <span className="font-mono font-bold text-xs text-cyan-300">DNB Groove DNA</span>
            </div>
            <button
              onClick={() => {
                const groove = (clip as any).grooveDNA || 'Amen';
                const swing = (clip as any).grooveAmount ?? 0.8;
                const groovedNotes = DnbEngine.applyGrooveToNotes(clip.notes, groove, swing);
                onUpdateClip(clip.id, { notes: groovedNotes });
              }}
              className="px-2 py-0.5 rounded text-[9px] font-bold uppercase bg-cyan-950 hover:bg-cyan-900 text-cyan-300 border border-cyan-800/60 transition"
              title="Apply selected Groove DNA micro-timing to clip notes"
            >
              Apply DNA
            </button>
          </div>

          <div className="space-y-2 pt-1 border-t border-cyan-900/30">
            <div className="space-y-1">
              <label className="text-[9px] uppercase font-bold text-gray-400 block">Breakbeat Profile</label>
              <select
                value={(clip as any).grooveDNA || 'Amen'}
                onChange={(e) => onUpdateClip(clip.id, { grooveDNA: e.target.value } as any)}
                className="w-full bg-[#10121c] border border-cyan-700/50 rounded px-2 py-1 text-[10px] text-cyan-200 outline-none font-mono"
              >
                <option value="Amen">Amen Break (Classic 16th Shuffle)</option>
                <option value="Think">Think Break (Syncopated Funk)</option>
                <option value="TightenUp">Tighten Up (Clean Tight Pocket)</option>
                <option value="FunkyDrummer">Funky Drummer (Lazy Ghost Push)</option>
                <option value="Straight">Straight (Strict Machine Grid)</option>
              </select>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between items-center text-[9px] font-mono">
                <span className="text-gray-400 uppercase font-bold">DNA Amount:</span>
                <span className="text-cyan-300 font-bold">{Math.round(((clip as any).grooveAmount ?? 0.8) * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(((clip as any).grooveAmount ?? 0.8) * 100)}
                onChange={(e) => onUpdateClip(clip.id, { grooveAmount: Number(e.target.value) / 100 } as any)}
                className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-gray-800 rounded-lg"
              />
            </div>
          </div>
        </div>

        {/* Folded Take Lanes Switcher (shown after Fold to Takes...) */}
        {clip.takes && clip.takes.length > 1 && (
          <div className="p-2.5 smokey-well border border-purple-500/40 rounded-xl space-y-2 font-mono">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase text-purple-300">
              <span>Folded Take Lanes ({clip.takes.length})</span>
              <span className="text-cyan-300">Active: Take {(clip.activeTakeIndex ?? 0) + 1}</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {clip.takes.map((t, tIdx) => (
                <button
                  key={t.id}
                  onClick={() => onSelectTake && onSelectTake(clip.id, tIdx)}
                  className={`py-1 px-1.5 rounded text-[10px] border transition ${
                    (clip.activeTakeIndex ?? 0) === tIdx
                      ? 'bg-purple-600 text-white border-purple-400 font-bold'
                      : 'bg-[#11131d] text-gray-300 border-white/10 hover:border-purple-400/50'
                  }`}
                >
                  T{tIdx + 1}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Bitwig Precise Structural Operations */}
        <div className="pt-2 border-t border-gray-850 space-y-2">
          <label className="text-[10px] uppercase font-bold text-gray-400 block">
            Precise Clip Actions
          </label>
          <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
            <button
              onClick={() => onSplitClip && onSplitClip(clip.id, currentTime)}
              className="px-2 py-1.5 bg-gray-900 hover:bg-cyan-950 text-cyan-300 border border-gray-800 hover:border-cyan-500/50 rounded flex items-center justify-center space-x-1"
              title="Split clip at playhead position (Ctrl+E)"
            >
              <Scissors className="w-3 h-3 text-cyan-400" />
              <span>Split (Ctrl+E)</span>
            </button>
            <button
              onClick={() => onConsolidate && onConsolidate(clip.id)}
              className="px-2 py-1.5 bg-gray-900 hover:bg-purple-950 text-purple-300 border border-gray-800 hover:border-purple-500/50 rounded flex items-center justify-center space-x-1"
              title="Consolidate clip notes & loops (Ctrl+J)"
            >
              <Layers className="w-3 h-3 text-purple-400" />
              <span>Consolidate (Ctrl+J)</span>
            </button>
            {onDoubleContent && (
              <button
                onClick={() => onDoubleContent(clip.id)}
                className="px-2 py-1.5 bg-gray-900 hover:bg-emerald-950 text-emerald-300 border border-gray-800 hover:border-emerald-500/50 rounded flex items-center justify-center space-x-1"
                title="Double clip length and duplicate contained notes"
              >
                <span>2x Double Content</span>
              </button>
            )}
            {onMakeLegato && (
              <button
                onClick={() => onMakeLegato(clip.id)}
                className="px-2 py-1.5 bg-gray-900 hover:bg-cyan-950 text-cyan-200 border border-gray-800 hover:border-cyan-500/50 rounded flex items-center justify-center space-x-1"
                title="Extend/trim note lengths so events meet seamlessly (Make Legato)"
              >
                <span>Make Legato</span>
              </button>
            )}
            {onReverseClip && (
              <button
                onClick={() => onReverseClip(clip.id)}
                className="px-2 py-1.5 bg-gray-900 hover:bg-purple-950 text-purple-200 border border-gray-800 hover:border-purple-500/50 rounded flex items-center justify-center space-x-1"
                title="Flip note positions & order backwards inside clip"
              >
                <span>⇄ Reverse Content</span>
              </button>
            )}
            {onBounceClip && (
              <button
                onClick={() => onBounceClip(clip.id)}
                className="px-2 py-1.5 bg-gray-900 hover:bg-amber-950 text-amber-200 border border-gray-800 hover:border-amber-500/50 rounded flex items-center justify-center space-x-1"
                title="Bounce clip in place, baking loops, fades, and transposition"
              >
                <span>⚡ Bounce In Place</span>
              </button>
            )}
            <button
              onClick={() => onScaleClip && onScaleClip(clip.id, 0.5)}
              className="px-2 py-1.5 bg-gray-900 hover:bg-blue-950 text-blue-300 border border-gray-800 hover:border-blue-500/50 rounded flex items-center justify-center space-x-1"
              title="Scale clip content to 50% (2x playback speed)"
            >
              <span>Scale 50% (2x)</span>
            </button>
            <button
              onClick={() => onScaleClip && onScaleClip(clip.id, 2.0)}
              className="px-2 py-1.5 bg-gray-900 hover:bg-blue-950 text-blue-300 border border-gray-800 hover:border-blue-500/50 rounded flex items-center justify-center space-x-1"
              title="Scale clip content to 200% (½x playback speed)"
            >
              <span>Scale 200% (½x)</span>
            </button>
            {onQuickSlice && (
              <button
                onClick={() => onQuickSlice(clip.id)}
                className="col-span-2 px-2 py-1.5 bg-gray-900 hover:bg-amber-950 text-amber-300 border border-gray-800 hover:border-amber-500/50 rounded flex items-center justify-center space-x-1"
                title="Quick Slice clip on active beat grid"
              >
                <Scissors className="w-3 h-3 text-amber-400" />
                <span>Quick Slice on Grid</span>
              </button>
            )}
            <button
              onClick={() => onCropStart && onCropStart(clip.id, currentTime)}
              className="px-2 py-1.5 bg-gray-900 hover:bg-emerald-950 text-emerald-300 border border-gray-800 hover:border-emerald-500/50 rounded flex items-center justify-center space-x-1"
              title="Crop clip start to current playhead (Shift+8)"
            >
              <ChevronLeft className="w-3 h-3 text-emerald-400" />
              <span>Crop Start</span>
            </button>
            <button
              onClick={() => onCropEnd && onCropEnd(clip.id, currentTime)}
              className="px-2 py-1.5 bg-gray-900 hover:bg-emerald-950 text-emerald-300 border border-gray-800 hover:border-emerald-500/50 rounded flex items-center justify-center space-x-1"
              title="Crop clip end to current playhead (Shift+9)"
            >
              <ChevronRight className="w-3 h-3 text-emerald-400" />
              <span>Crop End</span>
            </button>
            <button
              onClick={() => onFadeInToTime && onFadeInToTime(clip.id, currentTime)}
              className="px-2 py-1.5 bg-gray-900 hover:bg-cyan-950 text-cyan-200 border border-gray-800 hover:border-cyan-500/50 rounded flex items-center justify-center space-x-1"
              title="Set Fade In end to cursor/playhead (Shift+7)"
            >
              <span>Fade In (⇧7)</span>
            </button>
            <button
              onClick={() => onFadeOutFromTime && onFadeOutFromTime(clip.id, currentTime)}
              className="px-2 py-1.5 bg-gray-900 hover:bg-cyan-950 text-cyan-200 border border-gray-800 hover:border-cyan-500/50 rounded flex items-center justify-center space-x-1"
              title="Set Fade Out start from cursor/playhead (Shift+0)"
            >
              <span>Fade Out (⇧0)</span>
            </button>
            {onSaveToLibrary && (
              <button
                onClick={() => onSaveToLibrary(clip.id)}
                className="col-span-2 px-2 py-1.5 bg-emerald-950/60 hover:bg-emerald-900/80 text-emerald-200 border border-emerald-700/50 rounded flex items-center justify-center space-x-1"
                title="Save this Arranger Clip to the Browser Library Vault"
              >
                <span>💾 Save Clip to Library</span>
              </button>
            )}
            {onDuplicate && (
              <button
                onClick={() => onDuplicate(clip.id)}
                className="px-2 py-1.5 bg-gray-900 hover:bg-blue-950 text-blue-300 border border-gray-800 hover:border-blue-500/50 rounded flex items-center justify-center space-x-1"
                title="Duplicate clip after end (Ctrl+D)"
              >
                <Copy className="w-3 h-3 text-blue-400" />
                <span>Duplicate</span>
              </button>
            )}
            {onDeleteClip && (
              <button
                onClick={() => onDeleteClip(clip.id)}
                className={`px-2 py-1.5 bg-red-950/60 hover:bg-red-900/80 text-red-300 border border-red-800/60 hover:border-red-500/70 rounded flex items-center justify-center space-x-1 ${onDuplicate ? '' : 'col-span-2'}`}
                title="Delete selected clip (Del / Backspace)"
              >
                <Trash2 className="w-3 h-3 text-red-400" />
                <span>Delete Clip</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="pt-3 border-t border-gray-800 text-[10px] text-gray-500 font-mono flex justify-between">
        <span>Channel: Ch{clip.channel}</span>
        <span>{clip.notes.length} Notes</span>
      </div>
    </div>
  );
};

