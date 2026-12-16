import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasAudioMeter } from '../components/visualizers/CanvasAudioMeter';
import { CanvasOscilloscope } from '../components/visualizers/CanvasOscilloscope';
import { CanvasStereoMeter } from '../components/visualizers/CanvasStereoMeter';
import { CanvasFftSpectrum } from '../components/visualizers/CanvasFftSpectrum';
import { telemetryService, SPECTRUM_BINS } from '../services/TelemetryService';

describe('CanvasAudioMeter & M4 Canvas Visualizers', () => {
  it('renders canvas elements with expected testids and channel attributes without throwing', () => {
    const htmlMaster = renderToStaticMarkup(React.createElement(CanvasAudioMeter, { width: 40, height: 120, channel: 'master' }));
    expect(htmlMaster).toContain('data-testid="canvas-audio-meter"');
    expect(htmlMaster).toContain('data-channel="master"');
    expect(htmlMaster).toContain('width="40"');
    expect(htmlMaster).toContain('height="120"');

    const htmlKick = renderToStaticMarkup(React.createElement(CanvasAudioMeter, { channel: 'kick' }));
    expect(htmlKick).toContain('data-channel="kick"');

    const htmlOsc = renderToStaticMarkup(React.createElement(CanvasOscilloscope));
    expect(htmlOsc).toContain('data-testid="canvas-oscilloscope"');

    const htmlStereo = renderToStaticMarkup(React.createElement(CanvasStereoMeter));
    expect(htmlStereo).toContain('data-testid="canvas-stereo-meter"');

    const htmlFft = renderToStaticMarkup(React.createElement(CanvasFftSpectrum));
    expect(htmlFft).toContain('data-testid="canvas-fft-spectrum"');
  });

  it('pushes telemetry frames (including plain number[] arrays) without reallocating or triggering React state', () => {
    const frameBefore = telemetryService.getCurrentFrame();
    const binsBefore = frameBefore.spectrumBins;
    const waveLBefore = frameBefore.waveformL;

    const renderSpy = vi.fn();
    const Wrapper: React.FC = () => {
      renderSpy();
      return React.createElement(CanvasAudioMeter, { channel: 'sub' });
    };

    renderToStaticMarkup(React.createElement(Wrapper));
    expect(renderSpy).toHaveBeenCalledTimes(1);

    // Push 100 frames using plain number[] arrays (as sent from C++ JUCE bridge)
    const plainBins = new Array(SPECTRUM_BINS).fill(0.42);
    for (let i = 0; i < 100; i++) {
      telemetryService.pushFrame({
        peakMasterL: 0.8,
        peakMasterR: 0.75,
        rmsMasterL: 0.6,
        rmsMasterR: 0.55,
        peakBuses: [0.8, 0.9, 0.5, 0.4, 0.7, 0.65, 0.3, 0.2],
        fftBins: plainBins,
      });
    }

    // Component did not re-render when telemetry frames arrived
    expect(renderSpy).toHaveBeenCalledTimes(1);

    // Preallocated buffers remain identical references
    const frameAfter = telemetryService.getCurrentFrame();
    expect(frameAfter).toBe(frameBefore);
    expect(frameAfter.spectrumBins).toBe(binsBefore);
    expect(frameAfter.waveformL).toBe(waveLBefore);
    expect(frameAfter.spectrumBins[10]).toBeCloseTo(0.42);
    expect(frameAfter.peakKick).toBeCloseTo(0.9);
    expect(frameAfter.peakSub).toBeCloseTo(0.7);
    expect(frameAfter.peakReese).toBeCloseTo(0.65);

    // Synthesized waveform trace is populated when native frame omits waveformL/R
    const hasNonZeroWave = Array.from(frameAfter.waveformL).some((v) => Math.abs(v) > 0.01);
    expect(hasNonZeroWave).toBe(true);
  });
});

