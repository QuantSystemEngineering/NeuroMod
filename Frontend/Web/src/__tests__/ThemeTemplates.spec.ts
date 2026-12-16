import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  THEME_TEMPLATES,
  THEME_STORAGE_KEY,
  DEFAULT_THEME_ID,
  getThemeTemplate,
  themeStore,
} from '../services/ThemeStore';
import { Settings } from '../components/Settings';

describe('NeuroMod UI Theme Templates & Settings Panel', () => {
  const originalDocument = (globalThis as any).document;
  const originalLocalStorage = (globalThis as any).localStorage;

  beforeEach(() => {
    const attrs = new Map<string, string>();
    const vars = new Map<string, string>();
    const storageMap = new Map<string, string>();

    (globalThis as any).document = {
      documentElement: {
        setAttribute: vi.fn((k: string, v: string) => attrs.set(k, v)),
        getAttribute: (k: string) => attrs.get(k) ?? null,
        style: {
          setProperty: vi.fn((k: string, v: string) => vars.set(k, v)),
          getPropertyValue: (k: string) => vars.get(k) ?? '',
        },
      },
    };

    (globalThis as any).localStorage = {
      getItem: vi.fn((k: string) => storageMap.get(k) ?? null),
      setItem: vi.fn((k: string, v: string) => {
        storageMap.set(k, String(v));
      }),
      removeItem: vi.fn((k: string) => storageMap.delete(k)),
    };

    themeStore.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalDocument === undefined) {
      delete (globalThis as any).document;
    } else {
      (globalThis as any).document = originalDocument;
    }
    if (originalLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = originalLocalStorage;
    }
  });

  it('1. Defines exactly 5 theme templates preserving default plus the 4 neutral palettes', () => {
    expect(THEME_TEMPLATES).toHaveLength(5);
    expect(THEME_TEMPLATES.map((t) => t.id)).toEqual([
      'cyber-obsidian',
      'cool-slate',
      'true-achromatic',
      'warm-earthy',
      'universal-navy',
    ]);
  });

  it('2. Maps exact 8-tier Cool Slate palette and forbids pure #000000 across neutral templates', () => {
    const coolSlate = getThemeTemplate('cool-slate').palette;
    expect(coolSlate.neutral900).toBe('#0E1116');
    expect(coolSlate.neutral800).toBe('#161B22');
    expect(coolSlate.neutral700).toBe('#21262D');
    expect(coolSlate.neutral600).toBe('#30363D');
    expect(coolSlate.neutral500).toBe('#484F58');
    expect(coolSlate.neutral400).toBe('#6E7681');
    expect(coolSlate.neutral300).toBe('#9198A1');
    expect(coolSlate.neutral100).toBe('#E6EDF3');

    const neutralTemplates = THEME_TEMPLATES.filter((t) => t.id !== 'cyber-obsidian');
    for (const tpl of neutralTemplates) {
      const hexValues = [
        tpl.palette.neutral900,
        tpl.palette.neutral800,
        tpl.palette.neutral700,
        tpl.palette.neutral600,
        tpl.palette.neutral500,
        tpl.palette.neutral400,
        tpl.palette.neutral300,
        tpl.palette.neutral100,
      ];
      for (const hex of hexValues) {
        expect(hex.toUpperCase()).not.toBe('#000000');
      }
    }
  });

  it('3. themeStore applies attributes/CSS vars, persists to localStorage, deduplicates updates, and resets', () => {
    const listener = vi.fn();
    const unsub = themeStore.subscribe(listener);

    themeStore.setTheme('warm-earthy');
    expect(listener).toHaveBeenCalledTimes(1);
    expect((globalThis as any).document.documentElement.getAttribute('data-theme')).toBe('warm-earthy');
    expect(
      (globalThis as any).document.documentElement.style.getPropertyValue('--nm-neutral-900')
    ).toBe('#141210');
    expect((globalThis as any).localStorage.setItem).toHaveBeenCalledWith(
      THEME_STORAGE_KEY,
      'warm-earthy'
    );

    // Repeating same theme does not re-notify subscribers
    themeStore.setTheme('warm-earthy');
    expect(listener).toHaveBeenCalledTimes(1);

    themeStore.setTheme('cyber-obsidian');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(
      (globalThis as any).document.documentElement.style.getPropertyValue('--nm-neutral-100')
    ).toBe('#F3F4F6');

    themeStore.reset();
    expect(DEFAULT_THEME_ID).toBe('cool-slate');
    expect(themeStore.getTheme()).toBe('cool-slate');
    expect((globalThis as any).document.documentElement.getAttribute('data-theme')).toBe(
      'cool-slate'
    );
    expect(listener).toHaveBeenCalledTimes(3);

    unsub();
  });

  it('4. Settings renders all 5 theme template cards and active 8-tier palette reference cleanly', () => {
    themeStore.setTheme('universal-navy');
    const html = renderToStaticMarkup(React.createElement(Settings));

    for (const tpl of THEME_TEMPLATES) {
      expect(html).toContain(tpl.name);
      expect(html).toContain(`data-testid="theme-card-${tpl.id}"`);
    }
    expect(html).toContain('Active');
    expect(html).toContain('#0D1321');
    expect(html).toContain('#F4F5F0');
  });
});
