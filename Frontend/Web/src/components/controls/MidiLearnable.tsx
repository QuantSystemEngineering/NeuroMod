import React, { useEffect, useRef, useState } from 'react';
import {
  MidiControlMode,
  MidiMapping,
  midiLearnService,
} from '../../services/MidiLearnService';

interface MidiLearnableProps {
  targetId: string;
  label: string;
  module: string;
  mode?: MidiControlMode;
  onMidiValue: (norm01: number) => void;
  className?: string;
  children: React.ReactNode;
}

/**
 * MIDI-LEARN-001: Universal Ableton-style MIDI Learn wrapper.
 *  - Registers callback with midiLearnService so mapped CC/Notes drive the parameter live
 *  - In Global MIDI Map Mode (Ctrl+M): highlights control, clicks arm MIDI Learn, shows CC##/N## badge
 *  - Outside Map Mode: Right-Click arms MIDI Learn (Shift+Right-Click clears mapping)
 */
export const MidiLearnable: React.FC<MidiLearnableProps> = ({
  targetId,
  label,
  module,
  mode = 'continuous',
  onMidiValue,
  className = '',
  children,
}) => {
  const cbRef = useRef(onMidiValue);
  cbRef.current = onMidiValue;

  const [mapMode, setMapMode] = useState<boolean>(() => midiLearnService.isMapMode());
  const [mapping, setMapping] = useState<MidiMapping | undefined>(() =>
    midiLearnService.getMappingForTarget(targetId)
  );
  const [isArmed, setIsArmed] = useState<boolean>(false);

  useEffect(() => {
    const stableCb = (norm01: number) => cbRef.current(norm01);
    midiLearnService.registerTarget(targetId, stableCb);
    const unsub = midiLearnService.subscribe((all, armed, isMap) => {
      setMapMode(isMap);
      setMapping(all.find((m) => m.targetId === targetId));
      setIsArmed(armed?.targetId === targetId);
    });
    return () => {
      unsub();
      midiLearnService.unregisterTarget(targetId);
    };
  }, [targetId]);

  const handleArm = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey && mapping) {
      midiLearnService.removeMapping(targetId);
      return;
    }
    midiLearnService.armLearn(targetId, label, (norm01) => cbRef.current(norm01), {
      label,
      module,
      mode,
    });
  };

  const badgeText = isArmed
    ? 'ARMED…'
    : mapping
    ? `${mapping.kind === 'note' ? 'N' : 'CC'}${mapping.cc}`
    : null;

  return (
    <div
      className={`relative ${className} ${
        mapMode
          ? isArmed
            ? 'ring-2 ring-amber-400 bg-amber-500/15 rounded transition-all'
            : mapping
            ? 'ring-1 ring-emerald-400/80 bg-emerald-500/10 rounded transition-all'
            : 'ring-1 ring-fuchsia-500/60 bg-fuchsia-500/10 rounded hover:ring-cyan-400 transition-all'
          : ''
      }`}
      onContextMenu={(e) => {
        if (!e.ctrlKey) {
          handleArm(e);
        }
      }}
    >
      {children}

      {/* Interactive overlay in Global MIDI Map Mode (Ctrl+M) */}
      {mapMode && (
        <button
          type="button"
          onClick={handleArm}
          title={
            mapping
              ? `Mapped to ${mapping.kind === 'note' ? 'Note' : 'CC'} ${mapping.cc} (Ch ${mapping.channel + 1}) — Click to remap, Shift+Click to clear`
              : `Click to MIDI Learn "${label}"`
          }
          className="absolute inset-0 z-20 cursor-pointer flex items-start justify-end p-0.5 bg-transparent"
        >
          <span
            className={`px-1 py-0.2 rounded text-[8px] font-mono font-black leading-tight shadow ${
              isArmed
                ? 'bg-amber-400 text-black animate-pulse'
                : mapping
                ? 'bg-emerald-500 text-black'
                : 'bg-fuchsia-600/90 text-white'
            }`}
          >
            {badgeText ?? 'MAP'}
          </span>
        </button>
      )}

      {/* Subtle always-on badge when mapped outside Map Mode */}
      {!mapMode && badgeText && (
        <span
          className="pointer-events-none absolute -top-1.5 -right-1 z-10 px-1 rounded bg-emerald-950/90 border border-emerald-500/60 text-emerald-300 text-[8px] font-mono font-bold leading-tight"
          title={`MIDI Mapped: ${badgeText} (Right-click to remap, Shift+Right-click to clear)`}
        >
          {badgeText}
        </span>
      )}
    </div>
  );
};
