import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { ManagedWindowState, useWindowActions } from './WindowManagerContext';
import { ExternalLink, Maximize2, Minimize2, Minus, X, ArrowDownLeft } from 'lucide-react';

interface DetachableWindowProps {
  windowState: ManagedWindowState;
  children: React.ReactNode;
}

/**
 * Renders a child inside an external OS Browser / Multi-Monitor window via React Portal
 * and copies parent stylesheets so Tailwind and custom CSS work seamlessly.
 */
const PopoutPortalWindow: React.FC<{
  windowState: ManagedWindowState;
  onCloseToDock: () => void;
  children: React.ReactNode;
}> = ({ windowState, onCloseToDock, children }) => {
  const [containerEl, setContainerEl] = useState<HTMLElement | null>(null);
  const externalWinRef = useRef<Window | null>(null);

  useEffect(() => {
    const features = `width=${windowState.width},height=${windowState.height},left=${windowState.x + 60},top=${windowState.y + 60},resizable=yes,scrollbars=yes`;
    const childWin = window.open('', `dsgnrg_popout_${windowState.id}`, features);

    if (!childWin) {
      // Browser or WebView blocked popup -> gracefully fall back to floating mode
      onCloseToDock();
      return;
    }

    externalWinRef.current = childWin;
    childWin.document.title = `${windowState.icon} ${windowState.title} — NeuroMod DAW`;

    // Clone all stylesheets and <style> tags from parent window
    const head = childWin.document.head;
    head.innerHTML = '';
    Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).forEach((node) => {
      head.appendChild(node.cloneNode(true));
    });

    childWin.document.body.className = 'bg-[#07060b] text-white overflow-auto m-0 p-0 select-none';
    childWin.document.body.innerHTML = '';

    const rootDiv = childWin.document.createElement('div');
    rootDiv.className = 'h-screen w-screen flex flex-col bg-[#07060b] text-white overflow-hidden';
    childWin.document.body.appendChild(rootDiv);
    setContainerEl(rootDiv);

    const handleUnload = () => {
      onCloseToDock();
    };
    childWin.addEventListener('beforeunload', handleUnload);

    return () => {
      childWin.removeEventListener('beforeunload', handleUnload);
      try {
        if (!childWin.closed) {
          childWin.close();
        }
      } catch (_) {}
    };
  }, [windowState.id]);

  if (!containerEl) return null;

  return ReactDOM.createPortal(
    <div className="flex flex-col h-full w-full bg-[#09080f] text-white">
      <div className="flex items-center justify-between px-3 py-2 bg-[#12101b] border-b border-purple-900/50 flex-shrink-0">
        <div className="flex items-center space-x-2">
          <span className="text-sm">{windowState.icon}</span>
          <span className="text-xs font-mono font-bold tracking-wider uppercase text-purple-200">
            {windowState.title}
          </span>
          <span className="px-1.5 py-0.5 text-[10px] font-mono bg-emerald-950/80 text-emerald-300 border border-emerald-700/50 rounded">
            OS Multi-Monitor Window
          </span>
        </div>
        <button
          onClick={onCloseToDock}
          className="px-2.5 py-1 bg-purple-950 hover:bg-purple-800 text-purple-200 border border-purple-700/50 rounded text-xs font-mono font-bold flex items-center space-x-1"
        >
          <ArrowDownLeft className="w-3.5 h-3.5" />
          <span>Dock Back to DAW</span>
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto p-3">{children}</div>
    </div>,
    containerEl
  );
};

export const DetachableWindow: React.FC<DetachableWindowProps> = ({ windowState, children }) => {
  const [isPinned, setIsPinned] = useState(true);
  const {
    focusWindow,
    moveWindow,
    resizeWindow,
    dockWindow,
    openPopoutWindow,
    openFloatingWindow,
    toggleMinimize,
    toggleMaximize,
    setWindowOpacity
  } = useWindowActions();

  const windowElRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    dx: number;
    dy: number;
    rafId: number | null;
  } | null>(null);

  const resizeRef = useRef<{
    dir: string;
    startX: number;
    startY: number;
    origW: number;
    origH: number;
    origX: number;
    origY: number;
  } | null>(null);

  if (windowState.mode === 'docked') {
    return null;
  }

  if (windowState.mode === 'popout') {
    return (
      <PopoutPortalWindow
        windowState={windowState}
        onCloseToDock={() => openFloatingWindow(windowState.id)}
      >
        {children}
      </PopoutPortalWindow>
    );
  }

  if (windowState.minimized) {
    return null;
  }

  const handleHeaderMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.preventDefault();
    focusWindow(windowState.id);
    if (windowState.maximized) return;

    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: windowState.x,
      origY: windowState.y,
      dx: 0,
      dy: 0,
      rafId: null
    };

    const applyDragTransform = () => {
      if (!dragRef.current || !windowElRef.current) return;
      dragRef.current.rafId = null;
      windowElRef.current.style.transform = `translate3d(${dragRef.current.dx}px, ${dragRef.current.dy}px, 0)`;
    };

    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      const rawX = dragRef.current.origX + (ev.clientX - dragRef.current.startX);
      const rawY = dragRef.current.origY + (ev.clientY - dragRef.current.startY);
      const clampedX = Math.max(0, rawX);
      const clampedY = Math.max(36, rawY);
      dragRef.current.dx = clampedX - dragRef.current.origX;
      dragRef.current.dy = clampedY - dragRef.current.origY;
      if (dragRef.current.rafId === null) {
        dragRef.current.rafId = requestAnimationFrame(applyDragTransform);
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (dragRef.current) {
        if (dragRef.current.rafId !== null) cancelAnimationFrame(dragRef.current.rafId);
        const finalX = dragRef.current.origX + dragRef.current.dx;
        const finalY = dragRef.current.origY + dragRef.current.dy;
        if (windowElRef.current) {
          windowElRef.current.style.transform = '';
        }
        if (dragRef.current.dx !== 0 || dragRef.current.dy !== 0) {
          moveWindow(windowState.id, finalX, finalY);
        }
        dragRef.current = null;
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResize = (dir: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    focusWindow(windowState.id);

    resizeRef.current = {
      dir,
      startX: e.clientX,
      startY: e.clientY,
      origW: windowState.width,
      origH: windowState.height,
      origX: windowState.x,
      origY: windowState.y
    };

    const onMove = (ev: MouseEvent) => {
      if (!resizeRef.current) return;
      const { dir: d, startX, startY, origW, origH, origX, origY } = resizeRef.current;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;

      let nextW = origW;
      let nextH = origH;
      let nextX = origX;
      let nextY = origY;

      if (d.includes('e')) nextW = origW + dx;
      if (d.includes('s')) nextH = origH + dy;
      if (d.includes('w')) {
        nextW = origW - dx;
        if (nextW >= 340) nextX = origX + dx;
      }
      if (d.includes('n')) {
        nextH = origH - dy;
        if (nextH >= 240) nextY = origY + dy;
      }

      resizeWindow(windowState.id, nextW, nextH, nextX, nextY);
    };

    const onUp = () => {
      resizeRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const effectiveZIndex = Math.max(500, windowState.zIndex) + (isPinned ? 10000 : 0);

  const style: React.CSSProperties = windowState.maximized
    ? {
        position: 'fixed',
        left: 16,
        top: 52,
        width: 'calc(100vw - 32px)',
        height: 'calc(100vh - 68px)',
        zIndex: effectiveZIndex,
        opacity: windowState.opacity
      }
    : {
        position: 'fixed',
        left: windowState.x,
        top: windowState.y,
        width: windowState.width,
        height: windowState.height,
        zIndex: effectiveZIndex,
        opacity: windowState.opacity
      };

  return (
    <div
      ref={windowElRef}
      data-testid={`floating-window-${windowState.id}`}
      style={style}
      onMouseDown={() => focusWindow(windowState.id)}
      className="flex flex-col rounded-xl bg-[#090810]/95 backdrop-blur-xl border border-purple-500/40 shadow-[0_20px_60px_rgba(0,0,0,0.85)] overflow-hidden"
    >
      {/* Window Title Bar */}
      <div
        onMouseDown={handleHeaderMouseDown}
        onDoubleClick={() => toggleMaximize(windowState.id)}
        className="flex items-center justify-between px-3 py-2 bg-gradient-to-r from-[#171326] via-[#12101d] to-[#0f171a] border-b border-purple-900/50 cursor-move select-none flex-shrink-0"
      >
        <div className="flex items-center space-x-2">
          <span className="text-sm">{windowState.icon}</span>
          <span className="text-xs font-mono font-extrabold tracking-wider uppercase text-purple-200">
            {windowState.title}
          </span>
          <span className="px-1.5 py-0.5 text-[9px] font-mono uppercase bg-purple-950/80 text-cyan-300 border border-cyan-500/30 rounded">
            Floating
          </span>
        </div>

        <div className="flex items-center space-x-2">
          {/* Transparency Slider so user can see modular patch cables behind the window */}
          <div className="hidden sm:flex items-center space-x-1 bg-[#09080e] px-2 py-0.5 rounded border border-purple-900/40">
            <span className="text-[9px] font-mono text-gray-400">Alpha</span>
            <input
              type="range"
              min="0.5"
              max="1"
              step="0.05"
              value={windowState.opacity}
              onChange={(e) => setWindowOpacity(windowState.id, Number(e.target.value))}
              className="w-12 h-1 accent-cyan-400 cursor-pointer"
              title="Adjust window transparency to see Eagle-Eye cables underneath"
            />
          </div>

          <button
            onClick={() => setIsPinned((p) => !p)}
            className={`px-2 py-1 rounded border text-[10px] font-mono font-bold transition-all ${
              isPinned
                ? 'bg-amber-500/25 border-amber-400 text-amber-300 shadow-sm shadow-amber-900/50'
                : 'bg-[#141222] hover:bg-amber-950/60 text-slate-400 hover:text-amber-300 border-slate-700/60'
            }`}
            title={isPinned ? 'Pinned Always-on-Top (Click to unpin)' : 'Pin Window Always-on-Top'}
          >
            {isPinned ? '📌 Pinned' : '📌 Pin'}
          </button>

          <button
            onClick={() => openPopoutWindow(windowState.id)}
            className="px-2 py-1 rounded bg-[#141222] hover:bg-cyan-950 text-cyan-300 border border-cyan-700/40 text-[10px] font-mono font-bold flex items-center space-x-1 transition-all"
            title="Pop out into a separate OS Multi-Monitor Window"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Pop-Out</span>
          </button>

          <button
            onClick={() => dockWindow(windowState.id)}
            className="px-2 py-1 rounded bg-[#141222] hover:bg-emerald-950 text-emerald-300 border border-emerald-700/40 text-[10px] font-mono font-bold flex items-center space-x-1 transition-all"
            title="Dock window back into main DAW tab bar"
          >
            <ArrowDownLeft className="w-3 h-3" />
            <span>Dock</span>
          </button>

          <button
            onClick={() => toggleMinimize(windowState.id)}
            className="p-1 rounded bg-[#141222] hover:bg-purple-900 text-gray-300"
            title="Minimize to bottom dock bar"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => toggleMaximize(windowState.id)}
            className="p-1 rounded bg-[#141222] hover:bg-purple-900 text-gray-300"
            title={windowState.maximized ? 'Restore Window Size' : 'Maximize Floating Window'}
          >
            {windowState.maximized ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            onClick={() => dockWindow(windowState.id)}
            className="p-1 rounded bg-red-950/60 hover:bg-red-800 text-red-200 border border-red-800/40"
            title="Close floating window (returns to Dock)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Window Content Body */}
      <div className="flex-1 min-h-0 overflow-auto p-3 custom-scrollbar bg-[#07060c]/95">
        {children}
      </div>

      {/* 8-Way Resize Handles */}
      {!windowState.maximized && (
        <>
          <div
            onMouseDown={startResize('e')}
            className="absolute top-2 bottom-2 right-0 w-1.5 cursor-ew-resize hover:bg-cyan-400/40"
          />
          <div
            onMouseDown={startResize('s')}
            className="absolute bottom-0 left-2 right-2 h-1.5 cursor-ns-resize hover:bg-cyan-400/40"
          />
          <div
            onMouseDown={startResize('w')}
            className="absolute top-2 bottom-2 left-0 w-1.5 cursor-ew-resize hover:bg-cyan-400/40"
          />
          <div
            onMouseDown={startResize('n')}
            className="absolute top-0 left-2 right-2 h-1.5 cursor-ns-resize hover:bg-cyan-400/40"
          />
          <div
            onMouseDown={startResize('se')}
            className="absolute bottom-0 right-0 w-3.5 h-3.5 cursor-nwse-resize bg-purple-500/30 hover:bg-cyan-400/80 rounded-tl"
          />
          <div
            onMouseDown={startResize('sw')}
            className="absolute bottom-0 left-0 w-3 h-3 cursor-nesw-resize hover:bg-cyan-400/60"
          />
        </>
      )}
    </div>
  );
};

