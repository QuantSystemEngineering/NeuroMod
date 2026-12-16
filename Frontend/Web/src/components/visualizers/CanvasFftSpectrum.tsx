import React from 'react';
import { useCanvasLoop } from './useCanvasLoop';
import { SPECTRUM_BINS } from '../../services/TelemetryService';

export const CanvasFftSpectrum: React.FC<{ width?: number; height?: number }> = ({ width = 512, height = 140 }) => {
  const ref = useCanvasLoop((ctx, w, h, f) => {
    ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, w, h);
    const bw = w / SPECTRUM_BINS;
    ctx.fillStyle = '#818cf8';
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      const v = Math.min(1, Math.max(0, f.spectrumBins[i]));
      ctx.fillRect(i * bw, h - v * h, Math.max(1, bw - 0.5), v * h);
    }
  });
  return <canvas ref={ref} width={width} height={height} data-testid="canvas-fft-spectrum" />;
};
export default CanvasFftSpectrum;
