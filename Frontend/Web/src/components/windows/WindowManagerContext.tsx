import React, { createContext, useContext, useState, useCallback, useEffect, useMemo } from 'react';
import { WindowablePanelId } from '../../types/ModularGraphTypes';

export type WindowDisplayMode = 'docked' | 'floating' | 'popout';

export interface ManagedWindowState {
  id: WindowablePanelId;
  title: string;
  icon: string;
  mode: WindowDisplayMode;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  minimized: boolean;
  maximized: boolean;
  opacity: number;
}

export type WorkspaceWindowPreset =
  | 'all-docked'
  | 'eagle-eye-synths'
  | 'dual-screen-mastering'
  | 'beatmaker-rack';

interface WindowManagerContextValue {
  windows: Record<WindowablePanelId, ManagedWindowState>;
  openFloatingWindow: (id: WindowablePanelId, coords?: { x?: number; y?: number }) => void;
  openPopoutWindow: (id: WindowablePanelId) => void;
  dockWindow: (id: WindowablePanelId) => void;
  focusWindow: (id: WindowablePanelId) => void;
  moveWindow: (id: WindowablePanelId, x: number, y: number) => void;
  resizeWindow: (id: WindowablePanelId, width: number, height: number, x?: number, y?: number) => void;
  toggleMinimize: (id: WindowablePanelId) => void;
  toggleMaximize: (id: WindowablePanelId) => void;
  setWindowOpacity: (id: WindowablePanelId, opacity: number) => void;
  applyWorkspacePreset: (preset: WorkspaceWindowPreset) => void;
  dockAllWindows: () => void;
}

const STORAGE_KEY = 'dsgnrg_window_manager_state_v1';

export const DEFAULT_WINDOWS: Record<WindowablePanelId, ManagedWindowState> = {
  modular: {
    id: 'modular',
    title: 'Eagle-Eye Modular Patchbay',
    icon: '🕸️',
    mode: 'docked',
    x: 60,
    y: 70,
    width: 1100,
    height: 680,
    zIndex: 100,
    minimized: false,
    maximized: false,
    opacity: 0.98
  },
  mixer: {
    id: 'mixer',
    title: '8-Track Console & AUX Matrix',
    icon: '🎛️',
    mode: 'docked',
    x: 80,
    y: 90,
    width: 960,
    height: 600,
    zIndex: 101,
    minimized: false,
    maximized: false,
    opacity: 0.96
  },
  arrange: {
    id: 'arrange',
    title: 'Arrange Matrix & Timeline',
    icon: '📊',
    mode: 'docked',
    x: 100,
    y: 90,
    width: 1020,
    height: 620,
    zIndex: 102,
    minimized: false,
    maximized: false,
    opacity: 0.97
  },
  'midi-editor': {
    id: 'midi-editor',
    title: 'Dedicated MIDI Piano Roll & Velocity Editor',
    icon: '🎹',
    mode: 'docked',
    x: 110,
    y: 85,
    width: 980,
    height: 560,
    zIndex: 103,
    minimized: false,
    maximized: false,
    opacity: 0.98
  },
  trainer: {
    id: 'trainer',
    title: 'NeuroMod Chord Trainer & Scale-Lock Composer',
    icon: '🎮',
    mode: 'docked',
    x: 90,
    y: 80,
    width: 1080,
    height: 640,
    zIndex: 104,
    minimized: false,
    maximized: false,
    opacity: 0.98
  },
  synth: {
    id: 'synth',
    title: 'Synth Lab (Reese M1 / 808 / Verve)',
    icon: '🔊',
    mode: 'docked',
    x: 120,
    y: 80,
    width: 780,
    height: 580,
    zIndex: 103,
    minimized: false,
    maximized: false,
    opacity: 0.95
  },
  sampler: {
    id: 'sampler',
    title: 'Sampler Kits & Spectral Break Slicer',
    icon: '🥁',
    mode: 'docked',
    x: 420,
    y: 110,
    width: 780,
    height: 560,
    zIndex: 104,
    minimized: false,
    maximized: false,
    opacity: 0.95
  },
  matrix: {
    id: 'matrix',
    title: '64-Slot Modulation Matrix',
    icon: '⚡',
    mode: 'docked',
    x: 240,
    y: 120,
    width: 820,
    height: 560,
    zIndex: 105,
    minimized: false,
    maximized: false,
    opacity: 0.96
  },
  futuristic: {
    id: 'futuristic',
    title: 'Futuristic DNB & Euclidean Engine',
    icon: '🌀',
    mode: 'docked',
    x: 160,
    y: 140,
    width: 740,
    height: 460,
    zIndex: 106,
    minimized: false,
    maximized: false,
    opacity: 0.96
  },
  tracker: {
    id: 'tracker',
    title: 'Hex Pattern Tracker',
    icon: '🎛️',
    mode: 'docked',
    x: 180,
    y: 110,
    width: 860,
    height: 560,
    zIndex: 107,
    minimized: false,
    maximized: false,
    opacity: 0.96
  },
  'ai-assist': {
    id: 'ai-assist',
    title: 'Neural ML Composer Assistant',
    icon: '🧠',
    mode: 'docked',
    x: 220,
    y: 110,
    width: 760,
    height: 540,
    zIndex: 108,
    minimized: false,
    maximized: false,
    opacity: 0.96
  },
  harmony: {
    id: 'harmony',
    title: 'NeuroMod Harmonic Progression Canvas',
    icon: '🎼',
    mode: 'docked',
    x: 200,
    y: 100,
    width: 840,
    height: 560,
    zIndex: 109,
    minimized: false,
    maximized: false,
    opacity: 0.96
  },
  workspace: {
    id: 'workspace',
    title: '60Hz Telemetry & Device Inspector',
    icon: '📊',
    mode: 'docked',
    x: 140,
    y: 95,
    width: 960,
    height: 580,
    zIndex: 110,
    minimized: false,
    maximized: false,
    opacity: 0.95
  },
  reaper: {
    id: 'reaper',
    title: 'Reaper DAW Bridge & Stem Bouncer',
    icon: '🎚️',
    mode: 'docked',
    x: 260,
    y: 130,
    width: 760,
    height: 520,
    zIndex: 111,
    minimized: false,
    maximized: false,
    opacity: 0.96
  },
  library: {
    id: 'library',
    title: 'Vault Pattern & Preset Library',
    icon: '📦',
    mode: 'docked',
    x: 90,
    y: 120,
    width: 680,
    height: 540,
    zIndex: 112,
    minimized: false,
    maximized: false,
    opacity: 0.96
  }
};

interface WindowActionsContextValue {
  openFloatingWindow: (id: WindowablePanelId, coords?: { x?: number; y?: number }) => void;
  openPopoutWindow: (id: WindowablePanelId) => void;
  dockWindow: (id: WindowablePanelId) => void;
  focusWindow: (id: WindowablePanelId) => void;
  moveWindow: (id: WindowablePanelId, x: number, y: number) => void;
  resizeWindow: (id: WindowablePanelId, width: number, height: number, x?: number, y?: number) => void;
  toggleMinimize: (id: WindowablePanelId) => void;
  toggleMaximize: (id: WindowablePanelId) => void;
  setWindowOpacity: (id: WindowablePanelId, opacity: number) => void;
  applyWorkspacePreset: (preset: WorkspaceWindowPreset) => void;
  dockAllWindows: () => void;
}

const WindowManagerContext = createContext<WindowManagerContextValue | null>(null);
const WindowActionsContext = createContext<WindowActionsContextValue | null>(null);

export const WindowManagerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [windows, setWindows] = useState<Record<WindowablePanelId, ManagedWindowState>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const merged = { ...DEFAULT_WINDOWS };
        (Object.keys(DEFAULT_WINDOWS) as WindowablePanelId[]).forEach((k) => {
          if (parsed[k]) {
            merged[k] = {
              ...DEFAULT_WINDOWS[k],
              ...parsed[k],
              // Never auto-open OS popouts on cold page reload to avoid browser popup blocker
              mode: parsed[k].mode === 'popout' ? 'floating' : parsed[k].mode
            };
          }
        });
        return merged;
      }
    } catch (_) {}
    return DEFAULT_WINDOWS;
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(windows));
      } catch (_) {}
    }, 500);
    return () => window.clearTimeout(timer);
  }, [windows]);

  const getNextZIndex = useCallback((state: Record<WindowablePanelId, ManagedWindowState>) => {
    let maxZ = 100;
    Object.values(state).forEach((w) => {
      if (w.zIndex > maxZ) maxZ = w.zIndex;
    });
    return maxZ + 1;
  }, []);

  const focusWindow = useCallback(
    (id: WindowablePanelId) => {
      setWindows((prev) => {
        const nextZ = getNextZIndex(prev);
        return {
          ...prev,
          [id]: {
            ...prev[id],
            zIndex: nextZ,
            minimized: false
          }
        };
      });
    },
    [getNextZIndex]
  );

  const openFloatingWindow = useCallback(
    (id: WindowablePanelId, coords?: { x?: number; y?: number }) => {
      setWindows((prev) => {
        const nextZ = getNextZIndex(prev);
        const current = prev[id];
        return {
          ...prev,
          [id]: {
            ...current,
            mode: 'floating',
            minimized: false,
            zIndex: nextZ,
            x: coords?.x !== undefined ? Math.max(16, coords.x) : current.x,
            y: coords?.y !== undefined ? Math.max(48, coords.y) : current.y
          }
        };
      });
    },
    [getNextZIndex]
  );

  const openPopoutWindow = useCallback(
    (id: WindowablePanelId) => {
      setWindows((prev) => {
        const nextZ = getNextZIndex(prev);
        return {
          ...prev,
          [id]: {
            ...prev[id],
            mode: 'popout',
            minimized: false,
            zIndex: nextZ
          }
        };
      });
    },
    [getNextZIndex]
  );

  const dockWindow = useCallback((id: WindowablePanelId) => {
    setWindows((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        mode: 'docked',
        minimized: false,
        maximized: false
      }
    }));
  }, []);

  const moveWindow = useCallback((id: WindowablePanelId, x: number, y: number) => {
    setWindows((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        x: Math.max(0, Math.round(x)),
        y: Math.max(36, Math.round(y))
      }
    }));
  }, []);

  const resizeWindow = useCallback(
    (id: WindowablePanelId, width: number, height: number, x?: number, y?: number) => {
      setWindows((prev) => ({
        ...prev,
        [id]: {
          ...prev[id],
          width: Math.max(340, Math.round(width)),
          height: Math.max(240, Math.round(height)),
          x: x !== undefined ? Math.max(0, Math.round(x)) : prev[id].x,
          y: y !== undefined ? Math.max(36, Math.round(y)) : prev[id].y
        }
      }));
    },
    []
  );

  const toggleMinimize = useCallback((id: WindowablePanelId) => {
    setWindows((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        minimized: !prev[id].minimized
      }
    }));
  }, []);

  const toggleMaximize = useCallback(
    (id: WindowablePanelId) => {
      setWindows((prev) => {
        const nextZ = getNextZIndex(prev);
        return {
          ...prev,
          [id]: {
            ...prev[id],
            maximized: !prev[id].maximized,
            minimized: false,
            zIndex: nextZ
          }
        };
      });
    },
    [getNextZIndex]
  );

  const setWindowOpacity = useCallback((id: WindowablePanelId, opacity: number) => {
    setWindows((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        opacity: Math.max(0.45, Math.min(1.0, opacity))
      }
    }));
  }, []);

  const dockAllWindows = useCallback(() => {
    setWindows((prev) => {
      const next = { ...prev };
      (Object.keys(next) as WindowablePanelId[]).forEach((k) => {
        next[k] = {
          ...next[k],
          mode: 'docked',
          minimized: false,
          maximized: false
        };
      });
      return next;
    });
  }, []);

  const applyWorkspacePreset = useCallback((preset: WorkspaceWindowPreset) => {
    setWindows((prev) => {
      const next = { ...prev };
      (Object.keys(next) as WindowablePanelId[]).forEach((k) => {
        next[k] = { ...next[k], mode: 'docked', minimized: false, maximized: false };
      });

      if (preset === 'eagle-eye-synths') {
        next.synth = {
          ...next.synth,
          mode: 'floating',
          x: 60,
          y: 110,
          width: 680,
          height: 520,
          zIndex: 210,
          opacity: 0.92
        };
        next.matrix = {
          ...next.matrix,
          mode: 'floating',
          x: 760,
          y: 110,
          width: 680,
          height: 520,
          zIndex: 211,
          opacity: 0.92
        };
      } else if (preset === 'dual-screen-mastering') {
        next.workspace = {
          ...next.workspace,
          mode: 'floating',
          x: 70,
          y: 95,
          width: 780,
          height: 540,
          zIndex: 220,
          opacity: 0.95
        };
        next.mixer = {
          ...next.mixer,
          mode: 'floating',
          x: 680,
          y: 130,
          width: 820,
          height: 540,
          zIndex: 221,
          opacity: 0.95
        };
      } else if (preset === 'beatmaker-rack') {
        next.sampler = {
          ...next.sampler,
          mode: 'floating',
          x: 60,
          y: 100,
          width: 720,
          height: 530,
          zIndex: 230,
          opacity: 0.94
        };
        next.futuristic = {
          ...next.futuristic,
          mode: 'floating',
          x: 790,
          y: 100,
          width: 660,
          height: 460,
          zIndex: 231,
          opacity: 0.94
        };
      }

      return next;
    });
  }, []);

  const actionsValue = useMemo<WindowActionsContextValue>(() => ({
    openFloatingWindow,
    openPopoutWindow,
    dockWindow,
    focusWindow,
    moveWindow,
    resizeWindow,
    toggleMinimize,
    toggleMaximize,
    setWindowOpacity,
    applyWorkspacePreset,
    dockAllWindows
  }), [
    openFloatingWindow,
    openPopoutWindow,
    dockWindow,
    focusWindow,
    moveWindow,
    resizeWindow,
    toggleMinimize,
    toggleMaximize,
    setWindowOpacity,
    applyWorkspacePreset,
    dockAllWindows
  ]);

  const contextValue = useMemo<WindowManagerContextValue>(() => ({
    windows,
    ...actionsValue
  }), [windows, actionsValue]);

  return (
    <WindowActionsContext.Provider value={actionsValue}>
      <WindowManagerContext.Provider value={contextValue}>
        {children}
      </WindowManagerContext.Provider>
    </WindowActionsContext.Provider>
  );
};

export const useWindowManager = (): WindowManagerContextValue => {
  const ctx = useContext(WindowManagerContext);
  if (!ctx) {
    throw new Error('useWindowManager must be used within a WindowManagerProvider');
  }
  return ctx;
};

export const useWindowActions = (): WindowActionsContextValue => {
  const ctx = useContext(WindowActionsContext);
  if (!ctx) {
    throw new Error('useWindowActions must be used within a WindowManagerProvider');
  }
  return ctx;
};

