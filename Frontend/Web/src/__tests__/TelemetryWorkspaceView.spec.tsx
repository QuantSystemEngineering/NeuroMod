import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TelemetryWorkspaceView } from '../components/layout/TelemetryWorkspaceView';
import { JuceBridge } from '../services/JuceBridge';

describe('TelemetryWorkspaceView — partial chaos payload resilience', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders cleanly without throwing when getChaosState returns undefined audioSub/audioReese', () => {
    const jb = JuceBridge.getInstance();
    vi.spyOn(jb, 'getChaosState').mockResolvedValue({
      lorenz: 0.42,
      rossler: -0.15,
      henon: 0.08,
      audioSub: undefined as unknown as number,
      audioReese: undefined as unknown as number,
      frozen: false,
    } as never);

    const html = renderToStaticMarkup(<TelemetryWorkspaceView onLog={() => {}} />);
    expect(html).toContain('Lorenz Attractor');
    expect(html).toContain('Audio-Rate Sub Tap');
    expect(html).toContain('0.00');
  });
});
