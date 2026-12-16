import { describe, it, expect } from 'vitest';
import { TelemetryService, SPECTRUM_BINS } from '../services/TelemetryService';

describe('TelemetryService', () => {
  it('returns the same preallocated frame (no allocation per read)', () => {
    const s = new TelemetryService();
    expect(s.getCurrentFrame()).toBe(s.getCurrentFrame());
    expect(s.getCurrentFrame().spectrumBins.length).toBe(512);
  });
  it('pushFrame copies values in place', () => {
    const s = new TelemetryService();
    const bins = s.getCurrentFrame().spectrumBins;
    const src = new Float32Array(SPECTRUM_BINS).fill(0.5);
    s.pushFrame({ peakMasterL: 0.9, spectrumBins: src });
    expect(s.getCurrentFrame().peakMasterL).toBe(0.9);
    expect(s.getCurrentFrame().spectrumBins).toBe(bins);
    expect(bins[100]).toBeCloseTo(0.5);
  });
  it('simulate keeps values in range', () => {
    const s = new TelemetryService(); s.simulate(1.23);
    const f = s.getCurrentFrame();
    expect(f.peakMasterL).toBeLessThanOrEqual(1);
    expect(Math.max(...f.spectrumBins)).toBeLessThanOrEqual(1);
  });
});
