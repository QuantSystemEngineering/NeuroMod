import React, { createContext, useCallback, useContext, useState } from 'react';
import type { FocusRegion } from './layoutConfig';

interface FocusRegionContextValue {
  activeRegion: FocusRegion;
  setActiveRegion: (region: FocusRegion) => void;
}

const FocusRegionContext = createContext<FocusRegionContextValue>({
  activeRegion: 'content',
  setActiveRegion: () => {},
});

/**
 * Tracks which top-level DAW workspace region holds keyboard focus
 * (modeled after MAGDA's PanelFocusTracker).
 */
export const FocusRegionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeRegion, setActiveRegionState] = useState<FocusRegion>('content');
  const setActiveRegion = useCallback((region: FocusRegion) => {
    setActiveRegionState((prev) => (prev === region ? prev : region));
  }, []);

  return (
    <FocusRegionContext.Provider value={{ activeRegion, setActiveRegion }}>
      {children}
    </FocusRegionContext.Provider>
  );
};

export function useFocusRegion(): FocusRegionContextValue {
  return useContext(FocusRegionContext);
}

interface FocusRegionPaneProps {
  region: FocusRegion;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

/**
 * Wraps a DAW panel region and draws a subtle non-layout-shifting focus ring
 * when that region is active.
 */
export const FocusRegionPane: React.FC<FocusRegionPaneProps> = ({
  region,
  className = '',
  style,
  children,
}) => {
  const { activeRegion, setActiveRegion } = useFocusRegion();
  const isActive = activeRegion === region;

  return (
    <div
      data-focus-region={region}
      onMouseDownCapture={() => setActiveRegion(region)}
      onFocusCapture={() => setActiveRegion(region)}
      style={style}
      className={`${className} ${isActive ? 'ring-1 ring-inset ring-cyan-500/35' : ''}`}
    >
      {children}
    </div>
  );
};
