import React, { useEffect, useState } from 'react';
import { toastService, type ToastItem } from '../services/ToastService';

export const ToastViewport: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    return toastService.subscribe(setToasts);
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-12 right-4 z-[9999] flex flex-col gap-2 max-w-sm w-full pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const style =
          t.level === 'error'
            ? 'bg-rose-950/95 border-rose-500/80 text-rose-100'
            : t.level === 'warning'
            ? 'bg-amber-950/95 border-amber-400/80 text-amber-100'
            : t.level === 'success'
            ? 'bg-emerald-950/95 border-emerald-400/80 text-emerald-100'
            : 'bg-slate-900/95 border-cyan-500/60 text-cyan-100';

        const icon =
          t.level === 'error'
            ? '❌'
            : t.level === 'warning'
            ? '⚠️'
            : t.level === 'success'
            ? '✅'
            : 'ℹ️';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start justify-between gap-2 px-3 py-2 rounded-lg border shadow-2xl backdrop-blur-md text-xs font-mono ${style}`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <span className="flex-shrink-0">{icon}</span>
              <span className="break-words leading-snug">{t.message}</span>
            </div>
            <button
              type="button"
              onClick={() => toastService.dismiss(t.id)}
              className="text-white/60 hover:text-white font-bold px-1 flex-shrink-0"
              title="Dismiss"
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
};
