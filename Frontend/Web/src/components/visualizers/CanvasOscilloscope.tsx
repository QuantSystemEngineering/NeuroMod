import React from 'react';
import { useCanvasLoop } from './useCanvasLoop';

export const CanvasOscilloscope: React.FC<{ width?: number; height?: number }> = ({ width = 400, height = 120 }) => {
  const ref = useCanvasLoop((ctx, w, h, f) => {
    ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, w, h);
    const trace = (data: Float32Array, color: string) => {
      ctx.strokeStyle = color; ctx.beginPath();
      for (let i = 0; i < data.length; i++) {
        const x = (i / (data.length - 1)) * w, y = h / 2 - data[i] * (h / 2);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    };
    trace(f.waveformL, '#22d3ee'); trace(f.waveformR, '#f472b6');
  });
  return <canvas ref={ref} width={width} height={height} data-testid="canvas-oscilloscope" />;
};
export default CanvasOscilloscope;
