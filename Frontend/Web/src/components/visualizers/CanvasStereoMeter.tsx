import React from 'react';
import { useCanvasLoop } from './useCanvasLoop';

/** Goniometer-style stereo field plus L/R correlation readout. */
export const CanvasStereoMeter: React.FC<{ size?: number }> = ({ size = 160 }) => {
  const ref = useCanvasLoop((ctx, w, h, f) => {
    ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#a3e635';
    let sLR = 0, sLL = 0, sRR = 0;
    for (let i = 0; i < f.waveformL.length; i++) {
      const l = f.waveformL[i], r = f.waveformR[i];
      const m = (l + r) * 0.7071, s = (l - r) * 0.7071;
      ctx.fillRect(w / 2 + s * (w / 2), h / 2 - m * (h / 2), 2, 2);
      sLR += l * r; sLL += l * l; sRR += r * r;
    }
    const corr = sLL * sRR > 1e-12 ? sLR / Math.sqrt(sLL * sRR) : 0;
    ctx.fillStyle = '#444'; ctx.fillRect(4, h - 8, w - 8, 4);
    ctx.fillStyle = corr >= 0 ? '#22c55e' : '#ef4444';
    ctx.fillRect(w / 2, h - 8, corr * (w / 2 - 4), 4);
  });
  return <canvas ref={ref} width={size} height={size} data-testid="canvas-stereo-meter" />;
};
export default CanvasStereoMeter;
