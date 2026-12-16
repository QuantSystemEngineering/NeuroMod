import React, { useState } from 'react';
import { RotaryKnob } from '../controls/RotaryKnob';
import { JuceBridge } from '../../services/JuceBridge';
import { soundSynthesizer } from '../../audio/DnbSoundSynthesizer';

export interface DeviceInspectorState {
  crossoverLowHz: number;
  crossoverHighHz: number;
  chebyshevDrive: number;
  chebyshevMorph: number;
  chebyshevBias: number;
  formantX: number;
  formantY: number;
  formantResonance: number;
}

export interface DeviceInspectorProps {
  onChange?: (state: DeviceInspectorState) => void;
}

export const DeviceInspector: React.FC<DeviceInspectorProps> = ({ onChange }) => {
  const [state, setState] = useState<DeviceInspectorState>({
    crossoverLowHz: 120,
    crossoverHighHz: 2200,
    chebyshevDrive: 0.45,
    chebyshevMorph: 0.65,
    chebyshevBias: 0.0,
    formantX: 0.5,
    formantY: 0.5,
    formantResonance: 3.5,
  });

  const update = (key: keyof DeviceInspectorState, val: number) => {
    setState((prev) => {
      const next = { ...prev, [key]: val };
      onChange?.(next);
      return next;
    });

    const bridge = JuceBridge.getInstance();
    void bridge.setParameter(key, val);

    if (key === 'crossoverHighHz') {
      soundSynthesizer.setParameters({ filterCutoff: val });
    } else if (key === 'chebyshevMorph') {
      soundSynthesizer.setParameters({ morphPosition: val });
    } else if (key === 'formantResonance') {
      soundSynthesizer.setParameters({ filterResonance: val });
    }
  };

  return (
    <div
      data-testid="device-inspector"
      style={{
        background: '#11101a',
        border: '1px solid #28243d',
        borderRadius: 8,
        padding: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        color: '#e5e7eb',
      }}
    >
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.06em', color: '#34d399', textTransform: 'uppercase' }}>
        ⚡ NeuroReese DSP Device Inspector
      </div>

      {/* 1. Linkwitz-Riley 3-Band Crossover */}
      <div style={{ background: '#0b0a12', padding: 8, borderRadius: 6, border: '1px solid #1f1d2e' }}>
        <div style={{ fontSize: 10, color: '#9ca3af', marginBottom: 6, fontWeight: 700 }}>
          LR4 3-BAND CROSSOVER (0.00 dB AP)
        </div>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          <RotaryKnob
            label={`Low ${Math.round(state.crossoverLowHz)}Hz`}
            mode="log"
            min={30}
            max={400}
            value={state.crossoverLowHz}
            onChange={(v) => update('crossoverLowHz', v)}
          />
          <RotaryKnob
            label={`High ${Math.round(state.crossoverHighHz)}Hz`}
            mode="log"
            min={500}
            max={12000}
            value={state.crossoverHighHz}
            onChange={(v) => update('crossoverHighHz', v)}
          />
        </div>
      </div>

      {/* 2. Chebyshev T3 Wavefolder */}
      <div style={{ background: '#0b0a12', padding: 8, borderRadius: 6, border: '1px solid #1f1d2e' }}>
        <div style={{ fontSize: 10, color: '#9ca3af', marginBottom: 6, fontWeight: 700 }}>
          CHEBYSHEV T3 WAVEFOLDER (4x³ - 3x)
        </div>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <RotaryKnob
            label={`Drive ${state.chebyshevDrive.toFixed(2)}`}
            mode="linear"
            min={0}
            max={1}
            value={state.chebyshevDrive}
            onChange={(v) => update('chebyshevDrive', v)}
          />
          <RotaryKnob
            label={`Morph ${state.chebyshevMorph.toFixed(2)}`}
            mode="linear"
            min={0}
            max={1}
            value={state.chebyshevMorph}
            onChange={(v) => update('chebyshevMorph', v)}
          />
          <RotaryKnob
            label={`Bias ${state.chebyshevBias.toFixed(2)}`}
            mode="bipolar"
            min={-1}
            max={1}
            value={state.chebyshevBias}
            onChange={(v) => update('chebyshevBias', v)}
          />
        </div>
      </div>

      {/* 3. Continuous 2D Formant Pad */}
      <div style={{ background: '#0b0a12', padding: 8, borderRadius: 6, border: '1px solid #1f1d2e' }}>
        <div style={{ fontSize: 10, color: '#9ca3af', marginBottom: 6, fontWeight: 700 }}>
          2D BILINEAR FORMANT FILTER (U/O/A/E)
        </div>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <RotaryKnob
            label={`Vowel X ${state.formantX.toFixed(2)}`}
            mode="linear"
            min={0}
            max={1}
            value={state.formantX}
            onChange={(v) => update('formantX', v)}
          />
          <RotaryKnob
            label={`Vowel Y ${state.formantY.toFixed(2)}`}
            mode="linear"
            min={0}
            max={1}
            value={state.formantY}
            onChange={(v) => update('formantY', v)}
          />
          <RotaryKnob
            label={`Res Q ${state.formantResonance.toFixed(1)}`}
            mode="linear"
            min={0.5}
            max={15}
            value={state.formantResonance}
            onChange={(v) => update('formantResonance', v)}
          />
        </div>
      </div>
    </div>
  );
};

export default DeviceInspector;

