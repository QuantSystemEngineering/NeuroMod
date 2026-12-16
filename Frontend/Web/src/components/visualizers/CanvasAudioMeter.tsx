import React, { useRef } from 'react';
import { useCanvasLoop } from './useCanvasLoop';
import { telemetryService } from '../../services/TelemetryService';

export type MeterChannel = 'master' | 'kick' | 'sub' | 'reese' | 'snare' | 'breaks' | 'pads' | 'leads' | 'audio';

export interface CanvasAudioMeterProps {
  width?: number;
  height?: number;
  channel?: MeterChannel;
  /** When set, the meter shows this track's real post-fader level. */
  trackId?: string;
}

export const CanvasAudioMeter: React.FC<CanvasAudioMeterProps> = ({
  width = 60,
  height = 200,
  channel = 'master',
  trackId,
}) => {
  const gradientCache = useRef<{ h: number; grad: CanvasGradient } | null>(null);

  const ref = useCanvasLoop((ctx, w, h, f) => {
    let bars: Array<[number, number]>;
    const trackLevel = trackId ? telemetryService.getTrackLevel(trackId) : -1;
    const tp = f.trackPeaks;
    const hasDiscrete = tp && tp.length >= 8 && (tp[0] + tp[1] + tp[2] + tp[3] + tp[4] + tp[5] + tp[6] + tp[7]) > 1e-5;
    if (trackLevel >= 0) {
      bars = [[trackLevel, trackLevel * 0.75]];
    } else if (channel === 'kick') {
      const p = hasDiscrete ? tp[0] : f.peakKick;
      bars = [[p, p * 0.72]];
    } else if (channel === 'snare') {
      const p = hasDiscrete ? tp[1] : f.peakKick * 0.85;
      bars = [[p, p * 0.72]];
    } else if (channel === 'breaks') {
      const p = hasDiscrete ? tp[2] : f.peakKick * 0.75;
      bars = [[p, p * 0.72]];
    } else if (channel === 'sub') {
      const p = hasDiscrete ? tp[3] : f.peakSub;
      bars = [[p, p * 0.78]];
    } else if (channel === 'reese') {
      const p = hasDiscrete ? tp[4] : f.peakReese;
      bars = [[p, p * 0.75]];
    } else if (channel === 'pads') {
      const p = hasDiscrete ? tp[5] : f.peakReese * 0.8;
      bars = [[p, p * 0.72]];
    } else if (channel === 'leads') {
      const p = hasDiscrete ? tp[6] : f.peakReese * 0.8;
      bars = [[p, p * 0.72]];
    } else if (channel === 'audio') {
      const p = hasDiscrete ? tp[7] : Math.max(f.peakMasterL, f.peakMasterR);
      bars = [[p, p * 0.75]];
    } else {
      bars = [
        [f.peakMasterL, f.rmsMasterL],
        [f.peakMasterR, f.rmsMasterR],
      ];
    }

    if (!gradientCache.current || gradientCache.current.h !== h) {
      const g = ctx.createLinearGradient(0, h, 0, 0);
      g.addColorStop(0, '#22c55e');
      g.addColorStop(0.75, '#eab308');
      g.addColorStop(1, '#ef4444');
      gradientCache.current = { h, grad: g };
    }
    const grad = gradientCache.current.grad;

    const count = bars.length;
    const gap = count > 1 ? 4 : 2;
    const bw = Math.max(2, (w - gap * (count + 1)) / count);

    for (let i = 0; i < count; i++) {
      const [peak, rms] = bars[i];
      const x = gap + i * (bw + gap);
      ctx.fillStyle = '#111';
      ctx.fillRect(x, 0, bw, h);
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(x, h - Math.min(1, peak) * h, bw, Math.min(1, peak) * h);
      ctx.globalAlpha = 1;
      ctx.fillRect(x, h - Math.min(1, rms) * h, bw, Math.min(1, rms) * h);
    }
  });

  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      data-logical-width={width}
      data-logical-height={height}
      data-channel={channel}
      data-testid="canvas-audio-meter"
    />
  );
};
export default CanvasAudioMeter;
