import React, { useEffect, useState } from 'react';
import { contextMenuService, type ContextMenuState } from '../services/ContextMenuService';

export const ContextMenuViewport: React.FC = () => {
  const [menu, setMenu] = useState<ContextMenuState>({ open: false, x: 0, y: 0, items: [] });

  useEffect(() => contextMenuService.subscribe(setMenu), []);

  useEffect(() => {
    if (!menu.open) return;
    const onClose = () => contextMenuService.close();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') contextMenuService.close();
    };
    window.addEventListener('mousedown', onClose);
    window.addEventListener('wheel', onClose, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onClose);
      window.removeEventListener('wheel', onClose);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu.open]);

  if (!menu.open || menu.items.length === 0) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const estHeight = menu.items.length * 30 + (menu.title ? 28 : 12);
  const left = Math.max(8, Math.min(vw - 228, menu.x));
  const top = Math.max(8, Math.min(vh - estHeight - 12, menu.y));

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left, top }}
      className="fixed z-[10000] w-56 rounded-lg bg-[#0d121f]/98 border border-cyan-500/45 shadow-2xl backdrop-blur-md py-1 font-mono text-xs text-slate-100 select-none"
      role="menu"
    >
      {menu.title && (
        <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-cyan-300 border-b border-white/10 truncate">
          {menu.title}
        </div>
      )}
      {menu.items.map((item, idx) => (
        <React.Fragment key={`${item.label}_${idx}`}>
          {item.dividerBefore && <div className="my-1 border-t border-white/10" />}
          <button
            type="button"
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              contextMenuService.close();
              item.onClick();
            }}
            className={`w-full px-3 py-1.5 flex items-center justify-between text-left transition ${
              item.disabled
                ? 'opacity-40 cursor-not-allowed'
                : item.danger
                ? 'text-rose-300 hover:bg-rose-600/30 hover:text-white'
                : 'text-slate-200 hover:bg-cyan-500/20 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2 truncate">
              {item.icon && <span className="w-3.5 text-center">{item.icon}</span>}
              <span className="truncate">{item.label}</span>
            </span>
            {item.shortcut && (
              <span className="text-[9px] text-slate-400 ml-2 flex-shrink-0">{item.shortcut}</span>
            )}
          </button>
        </React.Fragment>
      ))}
    </div>
  );
};
