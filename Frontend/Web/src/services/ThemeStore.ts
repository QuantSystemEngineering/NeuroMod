import { useSyncExternalStore } from 'react';

export type ThemeTemplateId =
  | 'cyber-obsidian'
  | 'cool-slate'
  | 'true-achromatic'
  | 'warm-earthy'
  | 'universal-navy';

export const THEME_STORAGE_KEY = 'neuromod.ui.themeTemplate.v2';
export const DEFAULT_THEME_ID: ThemeTemplateId = 'cool-slate';

export interface ThemeNeutralPalette {
  neutral900: string;
  neutral800: string;
  neutral700: string;
  neutral600: string;
  neutral500: string;
  neutral400: string;
  neutral300: string;
  neutral100: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  gridMajor: string;
  gridMinor: string;
  danger: string;
}

export interface ThemeTemplateDefinition {
  id: ThemeTemplateId;
  name: string;
  badge: string;
  description: string;
  palette: ThemeNeutralPalette;
}

export const NEUTRAL_TIER_METADATA: ReadonlyArray<{
  key: keyof Pick<
    ThemeNeutralPalette,
    | 'neutral900'
    | 'neutral800'
    | 'neutral700'
    | 'neutral600'
    | 'neutral500'
    | 'neutral400'
    | 'neutral300'
    | 'neutral100'
  >;
  token: string;
  role: string;
  useCase: string;
}> = [
  {
    key: 'neutral900',
    token: 'neutral-900',
    role: 'Deep Base',
    useCase: 'Main arrangement background, deep grid backing.',
  },
  {
    key: 'neutral800',
    token: 'neutral-800',
    role: 'Surface Mid',
    useCase: 'Clip view panel, piano roll background, mixer tracks.',
  },
  {
    key: 'neutral700',
    token: 'neutral-700',
    role: 'Surface Light',
    useCase: 'Top menu bar, transport bar background, utility sidebars.',
  },
  {
    key: 'neutral600',
    token: 'neutral-600',
    role: 'Elevated / Borders',
    useCase: 'Unselected clip blocks, control borders, inactive knobs.',
  },
  {
    key: 'neutral500',
    token: 'neutral-500',
    role: 'Muted Elements',
    useCase: 'Inactive tracks, timeline grid lines, slider tracks.',
  },
  {
    key: 'neutral400',
    token: 'neutral-400',
    role: 'Muted Text',
    useCase: 'Secondary labels, timestamp rulers, units (dB, Hz, MS).',
  },
  {
    key: 'neutral300',
    token: 'neutral-300',
    role: 'Primary Text',
    useCase: 'Track names, active value readouts, primary labels.',
  },
  {
    key: 'neutral100',
    token: 'neutral-100',
    role: 'Peak Highlight',
    useCase: 'Playhead line, active selected states, white keys.',
  },
];

export const THEME_TEMPLATES: readonly ThemeTemplateDefinition[] = [
  {
    id: 'cyber-obsidian',
    name: 'NeuroMod Cyber Obsidian',
    badge: 'Cyber Neon',
    description:
      'Original high-energy obsidian studio palette with emerald and electric violet neon accents.',
    palette: {
      neutral900: '#06070C',
      neutral800: '#0C0D14',
      neutral700: '#151722',
      neutral600: '#252838',
      neutral500: '#3F445B',
      neutral400: '#6B7280',
      neutral300: '#D1D5DB',
      neutral100: '#F3F4F6',
      accent: '#10B981',
      accentSoft: 'rgba(16,185,129,0.2)',
      accentText: '#07080D',
      gridMajor: 'rgba(16, 185, 129, 0.35)',
      gridMinor: 'rgba(255, 255, 255, 0.05)',
      danger: '#EF4444',
    },
  },
  {
    id: 'cool-slate',
    name: 'Cool Slate / Charcoal Blue',
    badge: 'DAW Neutral • Default',
    description:
      'Industry-standard 8-tier desaturated cold blue-gray palette engineered for long low-light studio sessions.',
    palette: {
      neutral900: '#0E1116',
      neutral800: '#161B22',
      neutral700: '#21262D',
      neutral600: '#30363D',
      neutral500: '#484F58',
      neutral400: '#6E7681',
      neutral300: '#9198A1',
      neutral100: '#E6EDF3',
      accent: '#58A6FF',
      accentSoft: 'rgba(88,166,255,0.16)',
      accentText: '#0E1116',
      gridMajor: '#484F58',
      gridMinor: 'rgba(72, 79, 88, 0.32)',
      danger: '#F85149',
    },
  },
  {
    id: 'true-achromatic',
    name: 'True Achromatic',
    badge: 'Achromatic',
    description:
      'Zero-temperature neutral charcoal, mid-gray, and crisp white highlights with zero pure black glare.',
    palette: {
      neutral900: '#121212',
      neutral800: '#1C1C1C',
      neutral700: '#282828',
      neutral600: '#3B3B3B',
      neutral500: '#595959',
      neutral400: '#888888',
      neutral300: '#C4C4C4',
      neutral100: '#F5F5F5',
      accent: '#E0E0E0',
      accentSoft: 'rgba(224,224,224,0.14)',
      accentText: '#121212',
      gridMajor: '#595959',
      gridMinor: 'rgba(89, 89, 89, 0.32)',
      danger: '#EF4444',
    },
  },
  {
    id: 'warm-earthy',
    name: 'Warm Earthy',
    badge: 'Warm Neutral',
    description:
      'Espresso charcoal, smoked taupe, beige primary labels, and ivory highlights for warm zero-fatigue focus.',
    palette: {
      neutral900: '#141210',
      neutral800: '#1E1B18',
      neutral700: '#2A2520',
      neutral600: '#3D362F',
      neutral500: '#5C5349',
      neutral400: '#8C8073',
      neutral300: '#C4B9AC',
      neutral100: '#F2ECE1',
      accent: '#D6C3A5',
      accentSoft: 'rgba(214,195,165,0.16)',
      accentText: '#141210',
      gridMajor: '#5C5349',
      gridMinor: 'rgba(92, 83, 73, 0.32)',
      danger: '#E05D5D',
    },
  },
  {
    id: 'universal-navy',
    name: 'Universal Wearable',
    badge: 'Navy Neutral',
    description:
      'Deep midnight navy anchor paired with balanced slate grays and clean cream-white peak accents.',
    palette: {
      neutral900: '#0D1321',
      neutral800: '#151E30',
      neutral700: '#1F2B42',
      neutral600: '#313F5B',
      neutral500: '#4D5B75',
      neutral400: '#7B88A1',
      neutral300: '#B8C2D4',
      neutral100: '#F4F5F0',
      accent: '#8AB4F8',
      accentSoft: 'rgba(138,180,248,0.16)',
      accentText: '#0D1321',
      gridMajor: '#4D5B75',
      gridMinor: 'rgba(77, 91, 117, 0.34)',
      danger: '#F87171',
    },
  },
];

const VALID_THEME_IDS = new Set<ThemeTemplateId>(THEME_TEMPLATES.map((t) => t.id));

export function isValidThemeId(v: unknown): v is ThemeTemplateId {
  return typeof v === 'string' && VALID_THEME_IDS.has(v as ThemeTemplateId);
}

export function getThemeTemplate(id: ThemeTemplateId): ThemeTemplateDefinition {
  return THEME_TEMPLATES.find((t) => t.id === id) || THEME_TEMPLATES[0];
}

export function applyThemeToDocument(id: ThemeTemplateId): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const tpl = getThemeTemplate(id);
  const p = tpl.palette;
  const root = document.documentElement;
  root.setAttribute('data-theme', tpl.id);

  const style = root.style;
  if (!style || typeof style.setProperty !== 'function') return;
  style.setProperty('--nm-neutral-900', p.neutral900);
  style.setProperty('--nm-neutral-800', p.neutral800);
  style.setProperty('--nm-neutral-700', p.neutral700);
  style.setProperty('--nm-neutral-600', p.neutral600);
  style.setProperty('--nm-neutral-500', p.neutral500);
  style.setProperty('--nm-neutral-400', p.neutral400);
  style.setProperty('--nm-neutral-300', p.neutral300);
  style.setProperty('--nm-neutral-100', p.neutral100);
  style.setProperty('--nm-accent', p.accent);
  style.setProperty('--nm-accent-soft', p.accentSoft);
  style.setProperty('--nm-accent-text', p.accentText);
  style.setProperty('--nm-grid-major', p.gridMajor);
  style.setProperty('--nm-grid-minor', p.gridMinor);
  style.setProperty('--nm-danger', p.danger);
}

type ThemeListener = () => void;

class ThemeStore {
  private currentTheme: ThemeTemplateId = DEFAULT_THEME_ID;
  private initialized = false;
  private listeners = new Set<ThemeListener>();

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        const saved = localStorage.getItem(THEME_STORAGE_KEY);
        if (isValidThemeId(saved)) {
          this.currentTheme = saved;
        }
      }
    } catch (_) {}
  }

  public init(): ThemeTemplateId {
    if (!this.initialized) {
      this.loadFromStorage();
      this.initialized = true;
    }
    applyThemeToDocument(this.currentTheme);
    return this.currentTheme;
  }

  public getTheme = (): ThemeTemplateId => this.currentTheme;

  public setTheme(id: ThemeTemplateId): void {
    const nextId: ThemeTemplateId = isValidThemeId(id) ? id : DEFAULT_THEME_ID;
    const changed = nextId !== this.currentTheme;
    this.currentTheme = nextId;
    this.initialized = true;

    applyThemeToDocument(nextId);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(THEME_STORAGE_KEY, nextId);
      }
    } catch (_) {}

    if (changed) {
      this.notify();
    }
  }

  public reset(): void {
    this.setTheme(DEFAULT_THEME_ID);
  }

  public subscribe = (listener: ThemeListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private notify(): void {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (_) {}
    });
  }
}

export const themeStore = new ThemeStore();

export function useThemeTemplate(): ThemeTemplateId {
  return useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getTheme,
    themeStore.getTheme
  );
}
