import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { ExternalLink, ArrowDownLeft, X, Maximize2, Minimize2, Minus } from 'lucide-react';

export type ModalDisplayMode = 'modal' | 'floating' | 'popout';

export interface DetachableModalFrameProps {
  id: string;
  title: string;
  icon?: string;
  isOpen: boolean;
  onClose: () => void;
  defaultWidth?: number;
  defaultHeight?: number;
  zIndex?: number;
  initialMode?: ModalDisplayMode;
  children: React.ReactNode;
}

// Global z-index & cascade coordinator so every floating window stacks cleanly and brings-to-front on click
let globalFloatingZ = 9600;
let globalCascadeSlot = 0;

function allocateFloatingZ(baseZ?: number): number {
  globalFloatingZ = Math.max(globalFloatingZ + 1, (baseZ ?? 9600) + 1);
  return globalFloatingZ;
}

function allocateCascadePos(defaultW: number, defaultH: number): { x: number; y: number } {
  const slot = globalCascadeSlot++;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const maxX = Math.max(24, vw - Math.min(defaultW, vw - 40) - 24);
  const maxY = Math.max(44, vh - Math.min(defaultH, vh - 80) - 24);
  const rawX = 64 + (slot % 8) * 36;
  const rawY = 56 + (slot % 7) * 30;
  return {
    x: Math.min(rawX, maxX),
    y: Math.min(rawY, maxY),
  };
}

/**
 * FLOAT-WIN-001: Pure Floating & Multi-Monitor OS Pop-Out Window Frame.
 * Never renders a blocking in-frame modal backdrop.
 *  - Always opens as a draggable, resizable, non-blocking Floating window
 *  - Click anywhere inside to bring to front
 *  - Supports Minimize, Maximize, Opacity, and true 2nd-Monitor OS Pop-Out
 */
export const DetachableModalFrame: React.FC<DetachableModalFrameProps> = ({
  id,
  title,
  icon = '🪟',
  isOpen,
  onClose,
  defaultWidth = 760,
  defaultHeight = 600,
  zIndex = 9600,
  initialMode = 'floating',
  children,
}) => {
  const normalizedInitial: 'floating' | 'popout' = initialMode === 'popout' ? 'popout' : 'floating';
  const [mode, setMode] = useState<'floating' | 'popout'>(normalizedInitial);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => allocateCascadePos(defaultWidth, defaultHeight));
  const [size, setSize] = useState<{ w: number; h: number }>({ w: defaultWidth, h: defaultHeight });
  const [currentZ, setCurrentZ] = useState<number>(() => allocateFloatingZ(zIndex));
  const [minimized, setMinimized] = useState<boolean>(false);
  const [maximized, setMaximized] = useState<boolean>(false);
  const [opacity, setOpacity] = useState<number>(0.98);
  const [popoutContainer, setPopoutContainer] = useState<HTMLElement | null>(null);

  const popoutWinRef = useRef<Window | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const resizeRef = useRef<{ startX: number; startY: number; origW: number; origH: number } | null>(null);
  const wasOpenRef = useRef<boolean>(false);

  // Bring newly opened windows to front & un-minimize
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setCurrentZ(allocateFloatingZ(zIndex));
      setMinimized(false);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, zIndex]);

  // Manage OS Multi-Monitor Pop-Out Window lifecycle
  useEffect(() => {
    if (!isOpen || mode !== 'popout') {
      if (popoutWinRef.current && !popoutWinRef.current.closed) {
        try {
          popoutWinRef.current.close();
        } catch {
          // ignore
        }
      }
      popoutWinRef.current = null;
      setPopoutContainer(null);
      return;
    }

    const features = `width=${size.w},height=${size.h},left=${pos.x + 80},top=${pos.y + 60},resizable=yes,scrollbars=yes`;
    const childWin = window.open('', `neuromod_modal_${id}`, features);
    if (!childWin) {
      setMode('floating');
      return;
    }

    popoutWinRef.current = childWin;
    childWin.document.title = `${icon} ${title} — NeuroMod GDAW`;

    const head = childWin.document.head;
    head.innerHTML = '';
    Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).forEach((node) => {
      head.appendChild(node.cloneNode(true));
    });

    childWin.document.body.className = 'bg-[#07060b] text-white m-0 p-0 overflow-hidden';
    childWin.document.body.innerHTML = '';

    const rootDiv = childWin.document.createElement('div');
    rootDiv.className = 'h-screen w-screen flex flex-col bg-[#09080f] text-white overflow-hidden';
    childWin.document.body.appendChild(rootDiv);
    setPopoutContainer(rootDiv);

    const handleUnload = () => {
      setPopoutContainer(null);
      setMode('floating');
    };
    childWin.addEventListener('beforeunload', handleUnload);

    return () => {
      childWin.removeEventListener('beforeunload', handleUnload);
      try {
        if (!childWin.closed) childWin.close();
      } catch {
        // ignore
      }
      popoutWinRef.current = null;
      setPopoutContainer(null);
    };
  }, [isOpen, mode, id, icon, title, pos.x, pos.y, size.w, size.h]);

  if (!isOpen) return null;

  const bringToFront = () => {
    setCurrentZ(allocateFloatingZ(zIndex));
  };

  const handleHeaderDragStart = (e: React.MouseEvent) => {
    if (mode !== 'floating' || maximized) return;
    if ((e.target as HTMLElement).closest('button, input, select')) return;
    e.preventDefault();
    bringToFront();
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };

    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      setPos({
        x: Math.max(0, dragRef.current.origX + (ev.clientX - dragRef.current.startX)),
        y: Math.max(24, dragRef.current.origY + (ev.clientY - dragRef.current.startY)),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleResizeStart = (e: React.MouseEvent) => {
    if (mode !== 'floating' || maximized || minimized) return;
    e.preventDefault();
    e.stopPropagation();
    bringToFront();
    resizeRef.current = { startX: e.clientX, startY: e.clientY, origW: size.w, origH: size.h };

    const onMove = (ev: MouseEvent) => {
      if (!resizeRef.current) return;
      setSize({
        w: Math.max(360, resizeRef.current.origW + (ev.clientX - resizeRef.current.startX)),
        h: Math.max(240, resizeRef.current.origH + (ev.clientY - resizeRef.current.startY)),
      });
    };
    const onUp = () => {
      resizeRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const titleBar = (
    <div
      onMouseDown={handleHeaderDragStart}
      onDoubleClick={() => {
        if (mode === 'floating') setMaximized((m) => !m);
      }}
      className={`flex items-center justify-between px-3 py-1.5 bg-[#12101d] border-b border-cyan-500/35 select-none flex-shrink-0 ${
        mode === 'floating' ? 'cursor-move' : ''
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-sm">{icon}</span>
        <span className="text-[11px] font-mono font-bold tracking-wider uppercase text-cyan-200 truncate">
          {title}
        </span>
        {mode === 'popout' && (
          <span className="px-1.5 py-0.5 text-[9px] font-mono bg-emerald-950 text-emerald-300 border border-emerald-700/60 rounded">
            2ND MONITOR
          </span>
        )}
      </div>

      <div className="flex items-center gap-1">
        {mode === 'floating' && !minimized && (
          <input
            type="range"
            min={0.5}
            max={1}
            step={0.05}
            value={opacity}
            onChange={(e) => setOpacity(parseFloat(e.target.value))}
            title="Window Opacity"
            className="w-12 accent-cyan-400 cursor-pointer mr-1"
          />
        )}

        {mode !== 'popout' ? (
          <button
            type="button"
            onClick={() => setMode('popout')}
            title="Pop out to OS Multi-Monitor Window (move to 2nd monitor)"
            className="px-1.5 py-0.5 rounded bg-emerald-950/70 hover:bg-emerald-800/80 border border-emerald-600/40 text-emerald-200 text-[10px] font-mono font-bold flex items-center gap-1"
          >
            <ExternalLink className="w-3 h-3" />
            <span>2nd Mon</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setMode('floating')}
            title="Return to Floating Window"
            className="px-1.5 py-0.5 rounded bg-cyan-950/70 hover:bg-cyan-800/80 border border-cyan-600/40 text-cyan-200 text-[10px] font-mono font-bold flex items-center gap-1"
          >
            <ArrowDownLeft className="w-3 h-3" />
            <span>Float</span>
          </button>
        )}

        {mode === 'floating' && (
          <>
            <button
              type="button"
              onClick={() => {
                setMinimized((m) => !m);
                if (!minimized) setMaximized(false);
              }}
              title={minimized ? 'Restore Window' : 'Minimize Window'}
              className="p-1 rounded hover:bg-white/10 text-gray-300"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setMinimized(false);
                setMaximized((m) => !m);
              }}
              title={maximized ? 'Restore Size' : 'Maximize'}
              className="p-1 rounded hover:bg-white/10 text-gray-300"
            >
              {maximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onClose}
          title="Close Window"
          className="p-1 rounded hover:bg-rose-600/80 text-gray-300 hover:text-white"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  // Mode 1: True OS Multi-Monitor Pop-Out Window
  if (mode === 'popout') {
    if (!popoutContainer) return null;
    return ReactDOM.createPortal(
      <div className="flex flex-col h-full w-full bg-[#09080f] text-white overflow-hidden">
        {titleBar}
        <div className="flex-1 min-h-0 overflow-auto">{children}</div>
      </div>,
      popoutContainer
    );
  }

  // Mode 2 (Default & Only In-App Mode): Draggable & Resizable Non-Blocking Floating Window
  const style: React.CSSProperties = maximized
    ? { position: 'fixed', top: 44, left: 10, right: 10, bottom: 10, zIndex: currentZ, opacity }
    : minimized
      ? { position: 'fixed', left: pos.x, top: pos.y, width: 320, height: 'auto', zIndex: currentZ, opacity }
      : { position: 'fixed', left: pos.x, top: pos.y, width: size.w, height: size.h, zIndex: currentZ, opacity };

  return (
    <div
      style={style}
      onMouseDownCapture={bringToFront}
      className="flex flex-col bg-[#0b0a14] border border-cyan-500/50 rounded-xl shadow-[0_18px_60px_rgba(0,0,0,0.85)] overflow-hidden"
    >
      {titleBar}
      {!minimized && <div className="flex-1 min-h-0 overflow-auto">{children}</div>}
      {!maximized && !minimized && (
        <div
          onMouseDown={handleResizeStart}
          title="Drag to resize window"
          className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize bg-gradient-to-tl from-cyan-400/50 to-transparent"
        />
      )}
    </div>
  );
};
