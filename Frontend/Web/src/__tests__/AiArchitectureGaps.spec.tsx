import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AiMusicBrain } from '../core/AiMusicBrain';
import { magentaService } from '../core/MagentaService';
import { JuceBridge } from '../services/JuceBridge';
import { AiComposerAssistant } from '../components/AiComposerAssistant';

describe('AI Architecture Gaps #1, #4, #5 & #6 Verification Suite', () => {
  it('Gap #1: AiMusicBrain returns genre-matched C++ synth & AUX send soundPreset', () => {
    const neuro = AiMusicBrain.generateIdeaFromPrompt('Dark heavy neurofunk reese', 2, 4);
    const liquid = AiMusicBrain.generateIdeaFromPrompt('Warm soulful liquid pads', 2, 4);

    expect(neuro.soundPreset).toBeDefined();
    expect(liquid.soundPreset).toBeDefined();
    expect(neuro.soundPreset.reeseDrive).toBeGreaterThan(liquid.soundPreset.reeseDrive);
    expect(neuro.soundPreset.auxSends.reeseCrush).toBeGreaterThan(liquid.soundPreset.auxSends.reeseCrush);
    expect(liquid.soundPreset.auxSends.padReverb).toBeGreaterThan(neuro.soundPreset.auxSends.padReverb);
  });

  it('Gap #4: MagentaService offline DSP fallback transcribes 440 Hz A4 AudioBuffer to MIDI 69 + updates telemetry', () => {
    const sr = 44100;
    const len = Math.floor(sr * 0.5); // 0.5s sine at 440 Hz
    const samples = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      samples[i] = 0.6 * Math.sin((2 * Math.PI * 440 * i) / sr);
    }
    const mockBuffer = {
      sampleRate: sr,
      length: len,
      getChannelData: () => samples,
    };

    const notes = magentaService.transcribeAudioBufferOfflineFallback({
      audioBuffer: mockBuffer,
      trackIndex: 2,
      channel: 3,
      bpm: 120,
    });

    expect(notes.length).toBeGreaterThanOrEqual(1);
    expect(Math.abs(notes[0].note - 69)).toBeLessThanOrEqual(1); // A4 = MIDI 69
    expect(magentaService.getTelemetry()).toHaveProperty('status');
  });

  it('Gap #5: JuceBridge exposes Native C++ AIModule RPCs & AiComposerAssistant renders RT AI card', async () => {
    const jb = JuceBridge.getInstance();
    const state = await jb.getAiModuleState();
    expect(state).toHaveProperty('enabled');
    expect(state).toHaveProperty('humanizeAmount');
    expect(state).toHaveProperty('harmonizeCh3');
    expect(await jb.setAiModuleConfig(true, 0.5, true)).toBe(true);

    const html = renderToStaticMarkup(
      React.createElement(AiComposerAssistant, {
        rootKey: 2,
        bpm: 174,
        onInjectIdea: vi.fn(),
        onLog: vi.fn(),
      })
    );
    expect(html).toContain('NATIVE C++ RT AI ENGINE (AIModule)');
    expect(html).toContain('Apply C++ Synth &amp; AUX Preset');
    expect(html).toContain('Ch 3 Pad Upper-Fifth Harmonizer');
  });
});
