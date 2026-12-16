import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { DockedWorkspace } from './DockedWorkspace';
import { DeviceInspector } from './DeviceInspector';
import { LibraryBrowser } from '../LibraryBrowser';
const ModulationMatrixTab = lazy(() => import('../ModulationMatrixTab').then(m => ({ default: m.ModulationMatrixTab })));
import { CanvasAudioMeter } from '../visualizers/CanvasAudioMeter';
import { CanvasOscilloscope } from '../visualizers/CanvasOscilloscope';
import { CanvasStereoMeter } from '../visualizers/CanvasStereoMeter';
import { CanvasFftSpectrum } from '../visualizers/CanvasFftSpectrum';
import { RotaryKnob } from '../controls/RotaryKnob';
import { PerformanceMacroScenes } from '../scenes/PerformanceMacroScenes';
import { ParamSnapshot } from '../controls/sceneMorph';
import { telemetryService } from '../../services/TelemetryService';
import { JuceBridge } from '../../services/JuceBridge';
import { soundSynthesizer } from '../../audio/DnbSoundSynthesizer';

type LogFn = (msg: string, type?: 'info' | 'error' | 'success') => void;

const SCENES: [ParamSnapshot, ParamSnapshot, ParamSnapshot, ParamSnapshot] = [
  { cutoff: 200, drive: 0.1, pan: -0.5 },
  { cutoff: 2000, drive: 0.4, pan: 0 },
  { cutoff: 800, drive: 0.8, pan: 0.3 },
  { cutoff: 12000, drive: 1.0, pan: 0.8 },
];

const MacroPerformanceStrip: React.FC = () => {
  const [params, setParams] = useState<ParamSnapshot>({ cutoff: 1000, drive: 0.3, pan: 0 });

  const applyParamUpdate = (next: ParamSnapshot) => {
    const bridge = JuceBridge.getInstance();
    if (typeof next.cutoff === 'number') {
      void bridge.setParameter('cutoff', next.cutoff);
      soundSynthesizer.setParameters({ filterCutoff: next.cutoff });
    }
    if (typeof next.drive === 'number') {
      void bridge.setParameter('drive', next.drive);
      soundSynthesizer.setParameters({ morphPosition: next.drive });
    }
    if (typeof next.pan === 'number') {
      void bridge.setParameter('pan', next.pan);
    }
  };

  const set = (k: string) => (v: number) => {
    setParams((p) => {
      const next = { ...p, [k]: v };
      applyParamUpdate({ [k]: v });
      return next;
    });
  };

  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
      <RotaryKnob
        label={`Cutoff ${Math.round(params.cutoff)}`}
        mode="log"
        min={20}
        max={20000}
        value={params.cutoff}
        onChange={set('cutoff')}
      />
      <RotaryKnob
        label={`Drive ${params.drive.toFixed(2)}`}
        mode="linear"
        min={0}
        max={1}
        value={params.drive}
        onChange={set('drive')}
      />
      <RotaryKnob
        label={`Pan ${params.pan.toFixed(2)}`}
        mode="bipolar"
        min={-1}
        max={1}
        value={params.pan}
        onChange={set('pan')}
      />
      <PerformanceMacroScenes
        scenes={SCENES}
        onMorph={(p) => {
          setParams((prev) => ({ ...prev, ...p }));
          applyParamUpdate(p);
        }}
      />
    </div>
  );
};

export const TelemetryWorkspaceView: React.FC<{ onLog: LogFn }> = ({ onLog }) => {
  // Global telemetry loop is managed automatically by TelemetryService.
  // Component can still react or render views without redundant RAF loops.

  const leftPane = useMemo(() => <LibraryBrowser onLog={onLog} />, [onLog]);
  const rightPane = useMemo(
    () => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 8 }}>
        <DeviceInspector />
        <Suspense fallback={<div className="p-4 text-xs font-mono text-cyan-300">Loading Modulation Matrix...</div>}>
          <ModulationMatrixTab onLog={onLog} />
        </Suspense>
      </div>
    ),
    [onLog],
  );

  const center = useMemo(
    () => (
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <CanvasAudioMeter />
          <CanvasStereoMeter />
          <CanvasOscilloscope />
        </div>
        <CanvasFftSpectrum />
        <MacroPerformanceStrip />
      </div>
    ),
    [],
  );

  return (
    <div style={{ height: '100%', minHeight: 600 }}>
      <DockedWorkspace left={leftPane} center={center} right={rightPane} />
    </div>
  );
};
export default TelemetryWorkspaceView;
