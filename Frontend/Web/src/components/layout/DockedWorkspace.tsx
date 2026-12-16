import React, { useState } from 'react';

interface Props {
  left: React.ReactNode;   // Library Browser
  center: React.ReactNode;
  right: React.ReactNode;  // Modulation Matrix / Inspector
  defaultLeftOpen?: boolean;
  defaultRightOpen?: boolean;
}

export const DockedWorkspace: React.FC<Props> = ({ left, center, right, defaultLeftOpen = true, defaultRightOpen = true }) => {
  const [leftOpen, setLeftOpen] = useState(defaultLeftOpen);
  const [rightOpen, setRightOpen] = useState(defaultRightOpen);
  const toggle: React.CSSProperties = { background: '#1f1f2e', color: '#aaa', border: 'none', width: 18, cursor: 'pointer' };
  return (
    <div data-testid="docked-workspace" style={{ display: 'flex', height: '100%', minHeight: 0, background: '#0b0b12', color: '#ddd' }}>
      {leftOpen && <aside data-testid="dock-left" style={{ width: 260, minWidth: 180, overflow: 'auto', borderRight: '1px solid #222' }}>{left}</aside>}
      <button aria-label="Toggle library browser" data-testid="toggle-left" style={toggle} onClick={() => setLeftOpen((v) => !v)}>{leftOpen ? '‹' : '›'}</button>
      <main style={{ flex: 1, minWidth: 0, overflow: 'auto' }}>{center}</main>
      <button aria-label="Toggle inspector" data-testid="toggle-right" style={toggle} onClick={() => setRightOpen((v) => !v)}>{rightOpen ? '›' : '‹'}</button>
      {rightOpen && <aside data-testid="dock-right" style={{ width: 300, minWidth: 200, overflow: 'auto', borderLeft: '1px solid #222' }}>{right}</aside>}
    </div>
  );
};
export default DockedWorkspace;
