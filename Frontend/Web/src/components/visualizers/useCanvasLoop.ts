import { useEffect, useId, useRef } from 'react';
import { telemetryService, TelemetryFrame } from '../../services/TelemetryService';
import { canvasScheduler } from '../../services/CanvasScheduler';

/**
 * Runs a shared CanvasScheduler loop drawing to a canvas. Uses refs only,
 * so frames never trigger React re-renders. Supports HiDPI devicePixelRatio scaling.
 */
export function useCanvasLoop(
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number, frame: TelemetryFrame) => void,
  targetFps: number = 30
) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const loopId = useId();

  useEffect(() => {
    const releaseTelemetry = telemetryService.acquire();
    let cachedCtx: CanvasRenderingContext2D | null = null;
    let cachedLogicalW = 0;
    let cachedLogicalH = 0;

    const unsubScheduler = canvasScheduler.register(
      `canvas-loop:${loopId}`,
      () => {
        const c = ref.current;
        if (!c) return;
        if (!cachedCtx) {
          cachedCtx = c.getContext('2d');
        }
        const ctx = cachedCtx;
        if (!ctx) return;

        const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
        if (cachedLogicalW === 0) {
          cachedLogicalW = Number(c.dataset.logicalWidth) || c.width;
          cachedLogicalH = Number(c.dataset.logicalHeight) || c.height;
          if (!c.dataset.logicalWidth) {
            c.dataset.logicalWidth = String(cachedLogicalW);
            c.dataset.logicalHeight = String(cachedLogicalH);
          }
        }
        const logicalW = cachedLogicalW;
        const logicalH = cachedLogicalH;
        const targetW = Math.round(logicalW * dpr);
        const targetH = Math.round(logicalH * dpr);
        if (c.width !== targetW || c.height !== targetH) {
          c.width = targetW;
          c.height = targetH;
          c.style.width = `${logicalW}px`;
          c.style.height = `${logicalH}px`;
        }
        ctx.save();
        if (typeof ctx.scale === 'function') {
          ctx.scale(dpr, dpr);
        }
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, logicalW, logicalH);
        drawRef.current(ctx, logicalW, logicalH, telemetryService.getCurrentFrame());
        ctx.globalAlpha = 1;
        ctx.restore();
      },
      targetFps
    );

    return () => {
      unsubScheduler();
      releaseTelemetry();
    };
  }, [loopId, targetFps]);

  return ref;
}
