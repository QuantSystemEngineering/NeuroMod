/**
 * Curated Factory Figures for NeuroMod Harmony Architecture
 * Provides abstract DNB figures (Neuro Bass Riffs, Liquid Moog Arps, Atmospheric Chords)
 */

import { NeuroModFigure } from '../types/NeuroModHarmonyTypes';

export const FACTORY_FIGURES: NeuroModFigure[] = [
  {
    id: 'fig_neuro_reese_1',
    name: 'Neurofunk Reese Stutter',
    category: 'bass-riff',
    subgenre: 'neurofunk',
    lengthBeats: 16,
    tags: ['neuro', 'reese', 'stutter', 'syncopated'],
    notes: [
      { id: 'nr1', degree: 1, chordTone: true, octaveOffset: -1, start: 0, duration: 1.5, velocity: 115 },
      { id: 'nr2', degree: 1, chordTone: true, octaveOffset: -1, start: 1.75, duration: 0.75, velocity: 105 },
      { id: 'nr3', degree: 2, chordTone: false, octaveOffset: -1, start: 3, duration: 0.5, velocity: 95 },
      { id: 'nr4', degree: 1, chordTone: true, octaveOffset: -1, start: 4, duration: 2, velocity: 120 },
      { id: 'nr5', degree: 7, chordTone: true, octaveOffset: -1, start: 6.5, duration: 1, velocity: 100 },
      { id: 'nr6', degree: 1, chordTone: true, octaveOffset: -1, start: 8, duration: 3, velocity: 110 },
      { id: 'nr7', degree: 3, chordTone: true, octaveOffset: -1, start: 12, duration: 1.5, velocity: 105 },
      { id: 'nr8', degree: 2, chordTone: false, octaveOffset: -1, start: 14, duration: 1.5, velocity: 98 }
    ]
  },
  {
    id: 'fig_liquid_arp_1',
    name: 'Liquid Moog Pentatonic Arp',
    category: 'arpeggio',
    subgenre: 'liquid',
    lengthBeats: 16,
    tags: ['liquid', 'arp', 'pentatonic', 'soulful'],
    notes: [
      { id: 'la1', degree: 1, chordTone: true, octaveOffset: 0, start: 0, duration: 0.5, velocity: 90 },
      { id: 'la2', degree: 3, chordTone: true, octaveOffset: 0, start: 0.5, duration: 0.5, velocity: 85 },
      { id: 'la3', degree: 5, chordTone: true, octaveOffset: 0, start: 1, duration: 0.5, velocity: 92 },
      { id: 'la4', degree: 7, chordTone: true, octaveOffset: 0, start: 1.5, duration: 0.5, velocity: 88 },
      { id: 'la5', degree: 9, chordTone: true, octaveOffset: 1, start: 2, duration: 0.5, velocity: 96 },
      { id: 'la6', degree: 7, chordTone: true, octaveOffset: 0, start: 2.5, duration: 0.5, velocity: 86 },
      { id: 'la7', degree: 5, chordTone: true, octaveOffset: 0, start: 3, duration: 0.5, velocity: 90 },
      { id: 'la8', degree: 3, chordTone: true, octaveOffset: 0, start: 3.5, duration: 0.5, velocity: 82 },
      { id: 'la9', degree: 1, chordTone: true, octaveOffset: 0, start: 4, duration: 0.5, velocity: 90 },
      { id: 'la10', degree: 3, chordTone: true, octaveOffset: 0, start: 4.5, duration: 0.5, velocity: 85 },
      { id: 'la11', degree: 5, chordTone: true, octaveOffset: 0, start: 5, duration: 0.5, velocity: 92 },
      { id: 'la12', degree: 7, chordTone: true, octaveOffset: 0, start: 5.5, duration: 0.5, velocity: 88 },
      { id: 'la13', degree: 9, chordTone: true, octaveOffset: 1, start: 6, duration: 0.5, velocity: 96 },
      { id: 'la14', degree: 11, chordTone: false, octaveOffset: 1, start: 6.5, duration: 0.5, velocity: 89 },
      { id: 'la15', degree: 9, chordTone: true, octaveOffset: 1, start: 7, duration: 0.5, velocity: 94 },
      { id: 'la16', degree: 7, chordTone: true, octaveOffset: 0, start: 7.5, duration: 0.5, velocity: 84 }
    ]
  },
  {
    id: 'fig_pad_chords_1',
    name: 'Atmospheric Lush Voicing',
    category: 'pad-voicing',
    subgenre: 'liquid',
    lengthBeats: 16,
    tags: ['pad', 'chords', 'sustained', 'lush'],
    notes: [
      { id: 'pc1', degree: 1, chordTone: true, octaveOffset: 0, start: 0, duration: 8, velocity: 80 },
      { id: 'pc2', degree: 3, chordTone: true, octaveOffset: 0, start: 0, duration: 8, velocity: 75 },
      { id: 'pc3', degree: 5, chordTone: true, octaveOffset: 0, start: 0, duration: 8, velocity: 78 },
      { id: 'pc4', degree: 7, chordTone: true, octaveOffset: 0, start: 0, duration: 8, velocity: 72 },
      { id: 'pc5', degree: 1, chordTone: true, octaveOffset: 0, start: 8, duration: 8, velocity: 82 },
      { id: 'pc6', degree: 3, chordTone: true, octaveOffset: 0, start: 8, duration: 8, velocity: 76 },
      { id: 'pc7', degree: 5, chordTone: true, octaveOffset: 0, start: 8, duration: 8, velocity: 80 },
      { id: 'pc8', degree: 9, chordTone: true, octaveOffset: 1, start: 8, duration: 8, velocity: 74 }
    ]
  }
];

const CUSTOM_FIGURES_STORAGE_KEY = 'dsgnrg_custom_neuromod_figures';
const customFigures: NeuroModFigure[] = [];

function loadCustomFiguresFromStorage(): NeuroModFigure[] {
  try {
    if (customFigures.length === 0 && typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(CUSTOM_FIGURES_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as NeuroModFigure[];
        if (Array.isArray(parsed)) {
          customFigures.push(...parsed);
        }
      }
    }
  } catch (_) {}
  return customFigures;
}

export function getAllFigures(): NeuroModFigure[] {
  const custom = loadCustomFiguresFromStorage();
  const seen = new Set<string>();
  const combined: NeuroModFigure[] = [];
  [...custom, ...FACTORY_FIGURES].forEach(fig => {
    if (!seen.has(fig.id)) {
      seen.add(fig.id);
      combined.push(fig);
    }
  });
  return combined;
}

export function registerCustomFigure(figure: NeuroModFigure): void {
  loadCustomFiguresFromStorage();
  const existingIdx = customFigures.findIndex(f => f.id === figure.id);
  if (existingIdx >= 0) {
    customFigures[existingIdx] = figure;
  } else {
    customFigures.unshift(figure);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_FIGURES_STORAGE_KEY, JSON.stringify(customFigures));
    }
  } catch (_) {}
}

