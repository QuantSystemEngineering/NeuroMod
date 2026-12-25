import React, { useState, useEffect } from 'react';
import { DetachableModalFrame } from './windows/DetachableModalFrame';
import { ArrangerClip, detectClipTempo } from '../types/ArrangerClipTypes';
import { SubgenreTag } from '../core/LibraryVault';
import { X, Scissors, Sliders, Layers, Gauge, Save, Sparkles } from 'lucide-react';

export type ClipFunctionModalMode =
  | 'scale'
  | 'quantize'
  | 'slice-in-place'
  | 'fold-to-takes'
  | 'tempo'
  | 'save-to-library'
  | null;

interface ClipFunctionsModalProps {
  mode: ClipFunctionModalMode;
  clip: ArrangerClip | null;
  bpm: number;
  selectedCount: number;
  onClose: () => void;
  onApplyScale: (factor: number, keepPosition: boolean) => void;
  onApplyQuantize: (cfg: {
    gridStep: number;
    amount: number;
    quantizeStart: boolean;
    quantizeEnd: boolean;
  }) => void;
  onApplySliceInPlace: (sliceMode: 'beat-grid' | 'onsets' | 'beat-markers', gridStep: number) => void;
  onApplyFoldToTakes: (numTakes: number) => void;
  onApplyEventTempo: (eventBpm: number, preserveLength: boolean) => void;
  onSetProjectTempo: (targetBpm: number) => void;
  onApplyTempoCurveToArranger: (targetBpm: number) => void;
  onSaveToLibrary: (meta: {
    name: string;
    subgenre: SubgenreTag;
    tags: string[];
    description: string;
  }) => void;
}

export const ClipFunctionsModal: React.FC<ClipFunctionsModalProps> = ({
  mode,
  clip,
  bpm,
  selectedCount,
  onClose,
  onApplyScale,
  onApplyQuantize,
  onApplySliceInPlace,
  onApplyFoldToTakes,
  onApplyEventTempo,
  onSetProjectTempo,
  onApplyTempoCurveToArranger,
  onSaveToLibrary
}) => {
  // Scale...
  const [scalePercent, setScalePercent] = useState<number>(100);
  const [scaleKeepPos, setScaleKeepPos] = useState<boolean>(true);

  // Quantize...
  const [qGridStep, setQGridStep] = useState<number>(0.25);
  const [qAmountPct, setQAmountPct] = useState<number>(100);
  const [qStarts, setQStarts] = useState<boolean>(true);
  const [qEnds, setQEnds] = useState<boolean>(false);

  // Slice In Place...
  const [sliceMode, setSliceMode] = useState<'beat-grid' | 'onsets' | 'beat-markers'>('beat-grid');
  const [sliceGridStep, setSliceGridStep] = useState<number>(1);

  // Fold to Takes...
  const [numTakes, setNumTakes] = useState<number>(4);
  const [takeLengthBeats, setTakeLengthBeats] = useState<number>(4);

  // Tempo...
  const [minDetectBpm, setMinDetectBpm] = useState<number>(85);
  const [maxDetectBpm, setMaxDetectBpm] = useState<number>(195);
  const [eventBpm, setEventBpm] = useState<number>(bpm);
  const [preserveLength, setPreserveLength] = useState<boolean>(false);

  // Save to Library...
  const [libName, setLibName] = useState<string>('');
  const [libSubgenre, setLibSubgenre] = useState<SubgenreTag>('neurofunk');
  const [libTags, setLibTags] = useState<string>('Custom, ArrangerClip');
  const [libDesc, setLibDesc] = useState<string>('');

  useEffect(() => {
    if (!clip || !mode) return;
    setScalePercent(100);
    setNumTakes(4);
    setTakeLengthBeats(Math.max(0.25, Number((clip.duration / 4).toFixed(2))));
    const detected = detectClipTempo(clip, bpm, { minBpm: minDetectBpm, maxBpm: maxDetectBpm });
    setEventBpm(clip.eventTempo ?? detected);
    setLibName(clip.name);
    setLibDesc(`Saved Arranger clip (${clip.duration.toFixed(1)} beats, ${clip.notes.length} notes)`);
  }, [mode, clip, bpm]);

  if (!mode || !clip) return null;

  const updateNumTakes = (nextN: number) => {
    const clamped = Math.max(2, Math.min(16, Math.round(nextN) || 2));
    setNumTakes(clamped);
    setTakeLengthBeats(Math.max(0.25, Number((clip.duration / clamped).toFixed(2))));
  };

  const updateTakeLen = (nextLen: number) => {
    const safeLen = Math.max(0.25, nextLen || 0.25);
    const derivedTakes = Math.max(2, Math.min(16, Math.round(clip.duration / safeLen)));
    setNumTakes(derivedTakes);
    setTakeLengthBeats(Number((clip.duration / derivedTakes).toFixed(2)));
  };

  return (
    <DetachableModalFrame id="clip-functions" title="Clip Functions" icon="✂️" isOpen={true} onClose={onClose} defaultWidth={500} defaultHeight={480} zIndex={9650}>
      <div
        className="w-full smokey-panel p-5 text-xs font-mono text-gray-200 space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center space-x-2 text-cyan-300 font-bold text-sm">
            {mode === 'scale' && <Sliders className="w-4 h-4" />}
            {mode === 'quantize' && <Sparkles className="w-4 h-4 text-emerald-400" />}
            {mode === 'slice-in-place' && <Scissors className="w-4 h-4 text-amber-400" />}
            {mode === 'fold-to-takes' && <Layers className="w-4 h-4 text-purple-400" />}
            {mode === 'tempo' && <Gauge className="w-4 h-4 text-cyan-400" />}
            {mode === 'save-to-library' && <Save className="w-4 h-4 text-emerald-400" />}
            <span>
              {mode === 'scale' && `Scale Content (${selectedCount} Clip${selectedCount > 1 ? 's' : ''})`}
              {mode === 'quantize' && 'Quantize Note Events...'}
              {mode === 'slice-in-place' && 'Slice In Place...'}
              {mode === 'fold-to-takes' && 'Fold to Takes...'}
              {mode === 'tempo' && 'Clip Tempo & Time-Stretch'}
              {mode === 'save-to-library' && 'Save Arranger Clip to Library'}
            </span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'scale' && (
          <div className="space-y-3">
            <div>
              <label className="block text-[10px] text-gray-400 uppercase mb-1">Scale Amount (%)</label>
              <input
                type="number"
                min="10"
                max="800"
                step="5"
                value={scalePercent}
                onChange={e => setScalePercent(Number(e.target.value) || 100)}
                className="w-full smokey-well border border-white/10 rounded px-3 py-1.5 text-cyan-300 font-bold outline-none focus:border-cyan-400"
              />
              <div className="flex gap-1.5 mt-2">
                {[50, 75, 100, 150, 200].map(pct => (
                  <button
                    key={pct}
                    onClick={() => setScalePercent(pct)}
                    className={`flex-1 py-1 rounded border text-[10px] ${
                      scalePercent === pct
                        ? 'bg-cyan-600 text-black font-bold border-cyan-400'
                        : 'bg-[#121420] text-gray-300 border-white/10 hover:border-cyan-400/50'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center space-x-2 cursor-pointer p-2 rounded smokey-well border border-white/10">
              <input
                type="checkbox"
                checked={scaleKeepPos}
                onChange={e => setScaleKeepPos(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>Scale Each (Keep Position) — preserve start times</span>
            </label>
            <div className="flex justify-end space-x-2 pt-2">
              <button onClick={onClose} className="px-3 py-1.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-300">Cancel</button>
              <button
                onClick={() => { onApplyScale(scalePercent / 100, scaleKeepPos); onClose(); }}
                className="px-4 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 text-black font-bold"
              >
                Apply Scale
              </button>
            </div>
          </div>
        )}

        {mode === 'quantize' && (
          <div className="space-y-3">
            <div>
              <label className="block text-[10px] text-gray-400 uppercase mb-1">Quantize Grid</label>
              <select
                value={qGridStep}
                onChange={e => setQGridStep(Number(e.target.value))}
                className="w-full smokey-well border border-white/10 rounded px-3 py-1.5 text-emerald-300 outline-none"
              >
                <option value={1}>1/4 Note (1 Beat)</option>
                <option value={0.5}>1/8 Note (0.5 Beat)</option>
                <option value={0.25}>1/16 Note (0.25 Beat)</option>
                <option value={0.125}>1/32 Note (0.125 Beat)</option>
              </select>
            </div>
            <div>
              <div className="flex justify-between text-[10px] text-gray-400 uppercase mb-1">
                <span>Quantize Amount</span>
                <span className="text-emerald-300 font-bold">{qAmountPct}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={qAmountPct}
                onChange={e => setQAmountPct(Number(e.target.value))}
                className="w-full accent-emerald-400"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center space-x-2 cursor-pointer p-2 rounded smokey-well border border-white/10">
                <input type="checkbox" checked={qStarts} onChange={e => setQStarts(e.target.checked)} className="accent-emerald-400" />
                <span>Note Starts</span>
              </label>
              <label className="flex items-center space-x-2 cursor-pointer p-2 rounded smokey-well border border-white/10">
                <input type="checkbox" checked={qEnds} onChange={e => setQEnds(e.target.checked)} className="accent-emerald-400" />
                <span>Note Ends</span>
              </label>
            </div>
            <div className="flex justify-end space-x-2 pt-2">
              <button onClick={onClose} className="px-3 py-1.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-300">Cancel</button>
              <button
                onClick={() => {
                  onApplyQuantize({
                    gridStep: qGridStep,
                    amount: qAmountPct / 100,
                    quantizeStart: qStarts,
                    quantizeEnd: qEnds
                  });
                  onClose();
                }}
                className="px-4 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-black font-bold"
              >
                Quantize
              </button>
            </div>
          </div>
        )}

        {mode === 'slice-in-place' && (
          <div className="space-y-3">
            <div>
              <label className="block text-[10px] text-gray-400 uppercase mb-1">Slice Criterion</label>
              <select
                value={sliceMode}
                onChange={e => setSliceMode(e.target.value as any)}
                className="w-full smokey-well border border-white/10 rounded px-3 py-1.5 text-amber-300 outline-none"
              >
                <option value="beat-grid">On Beat Grid (Regular Interval)</option>
                <option value="onsets">At Detected Note Onsets</option>
                <option value="beat-markers">At Beat / Loop Markers</option>
              </select>
            </div>
            {sliceMode === 'beat-grid' && (
              <div>
                <label className="block text-[10px] text-gray-400 uppercase mb-1">Slice Interval</label>
                <select
                  value={sliceGridStep}
                  onChange={e => setSliceGridStep(Number(e.target.value))}
                  className="w-full smokey-well border border-white/10 rounded px-3 py-1.5 text-cyan-300 outline-none"
                >
                  <option value={4}>Every 1 Bar (4 Beats)</option>
                  <option value={2}>Every 1/2 Bar (2 Beats)</option>
                  <option value={1}>Every 1/4 Note (1 Beat)</option>
                  <option value={0.5}>Every 1/8 Note (0.5 Beat)</option>
                  <option value={0.25}>Every 1/16 Note (0.25 Beat)</option>
                </select>
              </div>
            )}
            <div className="flex justify-end space-x-2 pt-2">
              <button onClick={onClose} className="px-3 py-1.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-300">Cancel</button>
              <button
                onClick={() => { onApplySliceInPlace(sliceMode, sliceGridStep); onClose(); }}
                className="px-4 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-black font-bold"
              >
                Slice Clip(s)
              </button>
            </div>
          </div>
        )}

        {mode === 'fold-to-takes' && (
          <div className="space-y-3">
            <div className="text-[11px] text-gray-400">
              Current clip duration: <span className="text-purple-300 font-bold">{clip.duration.toFixed(2)} beats</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] text-gray-400 uppercase mb-1">Number of Takes</label>
                <input
                  type="number"
                  min="2"
                  max="16"
                  step="1"
                  value={numTakes}
                  onChange={e => updateNumTakes(Number(e.target.value))}
                  className="w-full smokey-well border border-white/10 rounded px-2.5 py-1.5 text-purple-300 font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] text-gray-400 uppercase mb-1">Take Length (Beats)</label>
                <input
                  type="number"
                  min="0.25"
                  step="0.5"
                  value={takeLengthBeats}
                  onChange={e => updateTakeLen(Number(e.target.value))}
                  className="w-full smokey-well border border-white/10 rounded px-2.5 py-1.5 text-cyan-300 font-bold"
                />
              </div>
            </div>
            <div className="flex justify-end space-x-2 pt-2">
              <button onClick={onClose} className="px-3 py-1.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-300">Cancel</button>
              <button
                onClick={() => { onApplyFoldToTakes(numTakes); onClose(); }}
                className="px-4 py-1.5 rounded bg-purple-500 hover:bg-purple-400 text-white font-bold"
              >
                Fold into {numTakes} Takes
              </button>
            </div>
          </div>
        )}

        {mode === 'tempo' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-gray-400 uppercase mb-1">Min BPM Range</label>
                <input
                  type="number"
                  value={minDetectBpm}
                  onChange={e => setMinDetectBpm(Number(e.target.value) || 60)}
                  className="w-full smokey-well border border-white/10 rounded px-2.5 py-1 text-gray-200"
                />
              </div>
              <div>
                <label className="block text-[10px] text-gray-400 uppercase mb-1">Max BPM Range</label>
                <input
                  type="number"
                  value={maxDetectBpm}
                  onChange={e => setMaxDetectBpm(Number(e.target.value) || 200)}
                  className="w-full smokey-well border border-white/10 rounded px-2.5 py-1 text-gray-200"
                />
              </div>
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-[10px] text-gray-400 uppercase mb-1">Event Tempo (BPM)</label>
                <input
                  type="number"
                  min="40"
                  max="300"
                  step="0.5"
                  value={eventBpm}
                  onChange={e => setEventBpm(Number(e.target.value) || bpm)}
                  className="w-full smokey-well border border-white/10 rounded px-3 py-1.5 text-cyan-300 font-bold"
                />
              </div>
              <button
                onClick={() => setEventBpm(detectClipTempo(clip, bpm, { minBpm: minDetectBpm, maxBpm: maxDetectBpm }))}
                className="px-3 py-1.5 rounded bg-cyan-950 hover:bg-cyan-900 border border-cyan-500/40 text-cyan-300 font-bold"
              >
                Detect Tempo
              </button>
            </div>
            <label className="flex items-center space-x-2 cursor-pointer p-2 rounded smokey-well border border-white/10">
              <input
                type="checkbox"
                checked={preserveLength}
                onChange={e => setPreserveLength(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>Preserve Clip Length (unchecked = Preserve Position/Ratio)</span>
            </label>
            <div className="grid grid-cols-1 gap-1.5 pt-1">
              <button
                onClick={() => { onApplyEventTempo(eventBpm, preserveLength); onClose(); }}
                className="w-full py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-black font-bold"
              >
                Apply Event Tempo ({eventBpm} BPM)
              </button>
              <button
                onClick={() => { onSetProjectTempo(eventBpm); onClose(); }}
                className="w-full py-1.5 rounded bg-emerald-950 hover:bg-emerald-900 border border-emerald-500/40 text-emerald-300 font-bold"
              >
                Set Project Tempo to {eventBpm} BPM
              </button>
              <button
                onClick={() => { onApplyTempoCurveToArranger(eventBpm); onClose(); }}
                className="w-full py-1.5 rounded bg-purple-950 hover:bg-purple-900 border border-purple-500/40 text-purple-300 font-bold"
              >
                Apply Tempo Curve to Arranger
              </button>
            </div>
          </div>
        )}

        {mode === 'save-to-library' && (
          <div className="space-y-3">
            <div>
              <label className="block text-[10px] text-gray-400 uppercase mb-1">Clip Asset Name</label>
              <input
                type="text"
                value={libName}
                onChange={e => setLibName(e.target.value)}
                className="w-full smokey-well border border-white/10 rounded px-3 py-1.5 text-emerald-300 font-bold outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] text-gray-400 uppercase mb-1">Subgenre Tag</label>
              <select
                value={libSubgenre}
                onChange={e => setLibSubgenre(e.target.value as SubgenreTag)}
                className="w-full smokey-well border border-white/10 rounded px-3 py-1.5 text-cyan-300 outline-none"
              >
                <option value="neurofunk">Neurofunk</option>
                <option value="liquid">Liquid</option>
                <option value="jungle">Jungle</option>
                <option value="jump-up">Jump-Up</option>
                <option value="halftime">Halftime</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-gray-400 uppercase mb-1">Tags (comma separated)</label>
              <input
                type="text"
                value={libTags}
                onChange={e => setLibTags(e.target.value)}
                className="w-full smokey-well border border-white/10 rounded px-3 py-1.5 text-gray-200 outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] text-gray-400 uppercase mb-1">Description</label>
              <textarea
                rows={2}
                value={libDesc}
                onChange={e => setLibDesc(e.target.value)}
                className="w-full smokey-well border border-white/10 rounded px-3 py-1.5 text-gray-200 outline-none"
              />
            </div>
            <div className="flex justify-end space-x-2 pt-2">
              <button onClick={onClose} className="px-3 py-1.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-300">Cancel</button>
              <button
                onClick={() => {
                  onSaveToLibrary({
                    name: libName.trim() || clip.name,
                    subgenre: libSubgenre,
                    tags: libTags.split(',').map(t => t.trim()).filter(Boolean),
                    description: libDesc.trim()
                  });
                  onClose();
                }}
                className="px-4 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-black font-bold"
              >
                Save to Browser Library
              </button>
            </div>
          </div>
        )}
      </div>
    </DetachableModalFrame>
  );
};

