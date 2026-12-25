import { describe, it, expect, beforeEach } from 'vitest';
import { uiHintService } from '../services/UiHintService';

describe('UX-P10: Intuitive Studio UI/UX Hint Service', () => {
  beforeEach(() => {
    uiHintService.clearHint();
  });

  it('1. Publishes hover hints and clears back to idle shortcut mode', () => {
    const received: Array<string | null> = [];
    const unsub = uiHintService.subscribe((h) => received.push(h ? h.title : null));

    uiHintService.setHint({
      title: 'Cutoff',
      description: 'NeuroReese filter cutoff',
      shortcut: 'Double-Click Reset',
    });
    expect(uiHintService.getHint()?.title).toBe('Cutoff');

    uiHintService.clearHint();
    expect(uiHintService.getHint()).toBeNull();
    expect(received).toEqual([null, 'Cutoff', null]);
    unsub();
  });
});
