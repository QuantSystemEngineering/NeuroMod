/**
 * RAIDEN ALIEN DNB DAW - Central Library Vault Store & Presets
 * 
 * Manages 3 Asset Tiers:
 * 1. Sample Kits (DnbSamplerEngine configurations)
 * 2. Synth Presets (Serum-like Wavetable + 4-Op FM SoundSynthesizer patches)
 * 3. MIDI Groove & Pattern Vault (Curated Drum Breaks, Reese Basslines, Liquid Progressions)
 */

import { SynthParameters } from '../audio/DnbSoundSynthesizer';

export type AssetType = 'sample-kit' | 'synth-preset' | 'midi-pattern' | 'midi-groove' | 'full-song-template';
export type SubgenreTag = 'neurofunk' | 'liquid' | 'jungle' | 'jump-up' | 'halftime' | 'all';

export interface LibraryItemMetadata {
  id: string;
  name: string;
  type: AssetType;
  subgenre: SubgenreTag;
  tags: string[];
  author: string;
  rating?: number;
  favorite: boolean;
  createdAt: string;
  description: string;
  bpm?: number;
  kitPayload?: { kitId: string };
  synthPayload?: Partial<SynthParameters>;
  midiPayload?: {
    channel: number;
    bars?: number;
    bpm?: number;
    rootKey?: number;
    scaleMode?: string;
    dnaCode?: string;
    rhythmSeed?: number;
    pitchSeed?: number;
    notes: Array<{ note: number; start: number; duration: number; velocity: number }>;
  };
}

const CUSTOM_ASSETS_STORAGE_KEY = 'dsgnrg_custom_midi_assets';

export class LibraryVault {
  private static instance: LibraryVault;
  private items: LibraryItemMetadata[] = [];
  private favorites: Set<string> = new Set();

  private constructor() {
    this.loadFactoryLibrary();
    this.loadCustomAssetsFromStorage();
    this.loadFavoritesFromStorage();
  }

  public static getInstance(): LibraryVault {
    if (!LibraryVault.instance) {
      LibraryVault.instance = new LibraryVault();
    }
    return LibraryVault.instance;
  }

  private loadCustomAssetsFromStorage(): void {
    try {
      const stored = localStorage.getItem(CUSTOM_ASSETS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as LibraryItemMetadata[];
        if (Array.isArray(parsed)) {
          const existingIds = new Set(this.items.map(i => i.id));
          parsed.forEach(item => {
            if (item && item.id && !existingIds.has(item.id)) {
              this.items.unshift(item);
              existingIds.add(item.id);
            }
          });
        }
      }
    } catch (_) {}
  }

  public saveCustomMidiAsset(item: LibraryItemMetadata): void {
    const idx = this.items.findIndex(existing => existing.id === item.id);
    if (idx >= 0) {
      this.items[idx] = item;
    } else {
      this.items.unshift(item);
    }

    try {
      const customOnly = this.items.filter(
        i => (i.type === 'midi-pattern' || i.type === 'midi-groove') && i.id.startsWith('asset_')
      );
      localStorage.setItem(CUSTOM_ASSETS_STORAGE_KEY, JSON.stringify(customOnly));
    } catch (_) {}
  }

  private loadFavoritesFromStorage(): void {
    try {
      const stored = localStorage.getItem('dsgnrg_library_favs');
      if (stored) {
        const parsed = JSON.parse(stored);
        this.favorites = new Set(parsed);
      }
    } catch (_) {}
  }

  private saveFavoritesToStorage(): void {
    try {
      localStorage.setItem('dsgnrg_library_favs', JSON.stringify(Array.from(this.favorites)));
    } catch (_) {}
  }

  public toggleFavorite(id: string): boolean {
    if (this.favorites.has(id)) {
      this.favorites.delete(id);
    } else {
      this.favorites.add(id);
    }
    this.saveFavoritesToStorage();
    return this.favorites.has(id);
  }

  public isFavorite(id: string): boolean {
    return this.favorites.has(id);
  }

  public getAllItems(): LibraryItemMetadata[] {
    return this.items.map(item => ({
      ...item,
      favorite: this.favorites.has(item.id)
    }));
  }

  public queryItems(params: {
    type?: AssetType | 'all';
    subgenre?: SubgenreTag | 'all';
    search?: string;
    favoritesOnly?: boolean;
  }): LibraryItemMetadata[] {
    const isMidiFilter = params.type === 'midi-pattern' || params.type === 'midi-groove';
    return this.getAllItems().filter(item => {
      if (params.type && params.type !== 'all') {
        const isMidiItem = item.type === 'midi-pattern' || item.type === 'midi-groove';
        if (isMidiFilter) {
          if (!isMidiItem) return false;
        } else if (item.type !== params.type) {
          return false;
        }
      }
      if (params.subgenre && params.subgenre !== 'all' && item.subgenre !== params.subgenre) return false;
      if (params.favoritesOnly && !item.favorite) return false;

      if (params.search && params.search.trim() !== '') {
        const q = params.search.toLowerCase().trim();
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesDesc = item.description.toLowerCase().includes(q);
        const matchesTags = item.tags.some(t => t.toLowerCase().includes(q));
        if (!matchesName && !matchesDesc && !matchesTags) return false;
      }

      return true;
    });
  }

  public addItem(item: LibraryItemMetadata): void {
    this.items.unshift(item);
  }

  // ============================================================================
  // FACTORY PRESETS VAULT
  // ============================================================================
  private loadFactoryLibrary(): void {
    this.items = [
      // 1. SAMPLE KITS
      {
        id: 'kit-neuro-heavyweight',
        name: '⚡ Neurofunk Heavyweight Kit',
        type: 'sample-kit',
        subgenre: 'neurofunk',
        tags: ['Punchy', 'Hard', 'Tech', 'Transient'],
        author: 'DSGNRG Studio',
        rating: 5,
        favorite: false,
        createdAt: '2026-10',
        description: 'Exponential pitch-drop kick, layered 200Hz snare, and metallic pulse hats.',
        kitPayload: { kitId: 'neuro_heavyweight' }
      },
      {
        id: 'kit-liquid-soul',
        name: '🌊 Liquid Soul & Roller Kit',
        type: 'sample-kit',
        subgenre: 'liquid',
        tags: ['Warm', 'Acoustic', 'Smooth', 'Roller'],
        author: 'Raiden Alien',
        rating: 5,
        favorite: false,
        createdAt: '2026-10',
        description: 'Warm rounded deep kick, acoustic rimshot snare, and shimmering top loop.',
        kitPayload: { kitId: 'liquid_soul' }
      },
      {
        id: 'kit-1996-jungle',
        name: '🥢 1996 Jungle Amen Break Kit',
        type: 'sample-kit',
        subgenre: 'jungle',
        tags: ['Amen', 'Raw', 'Breakbeat', 'Classic'],
        author: 'DSGNRG Studio',
        rating: 5,
        favorite: false,
        createdAt: '2026-10',
        description: 'Classic pitched Winston break, ghost snares, and chopped transient slices.',
        kitPayload: { kitId: 'jungle_amen' }
      },

      // 2. SYNTHESIZER PRESETS
      {
        id: 'synth-neuro-reese-prime',
        name: '🌪️ Neuro Reese Prime (Vowel Morph)',
        type: 'synth-preset',
        subgenre: 'neurofunk',
        tags: ['Bass', 'Wavetable', 'Vowel', 'Drive'],
        author: 'DSGNRG DSP',
        rating: 5,
        favorite: false,
        createdAt: '2026-10',
        description: 'Detuned multi-saw Reese through dual vowel formant filters and saturated drive.',
        synthPayload: {
          mode: 'wavetable',
          wavetableType: 'DigitalReese',
          morphPosition: 0.72,
          unisonVoices: 5,
          unisonDetune: 24,
          filterCutoff: 1950,
          filterResonance: 4.8,
          filterType: 'lowpass',
          lfoRate: 4.2,
          lfoDepth: 0.45,
          attack: 0.01,
          decay: 0.5,
          sustain: 0.8,
          release: 0.2
        }
      },
      {
        id: 'synth-liquid-verve-moog',
        name: '🎹 Liquid Verve Moog (24dB Ladder)',
        type: 'synth-preset',
        subgenre: 'liquid',
        tags: ['Pad', 'Moog', 'Poly', 'Warm'],
        author: 'Raiden Alien',
        rating: 5,
        favorite: false,
        createdAt: '2026-10',
        description: 'Warm analog ladder pad with gentle LFO chorus sweep for deep rollers.',
        synthPayload: {
          mode: 'wavetable',
          wavetableType: 'SubHarmonics',
          morphPosition: 0.35,
          unisonVoices: 4,
          unisonDetune: 12,
          filterCutoff: 2400,
          filterResonance: 2.2,
          filterType: 'lowpass',
          lfoRate: 0.8,
          lfoDepth: 0.25,
          attack: 0.08,
          decay: 1.2,
          sustain: 0.65,
          release: 0.4
        }
      },
      {
        id: 'synth-tech-lead-fm',
        name: '🚀 Cyber Tech FM Arp Lead',
        type: 'synth-preset',
        subgenre: 'neurofunk',
        tags: ['FM', 'Lead', 'Metallic', 'Arp'],
        author: 'DSGNRG DSP',
        rating: 4,
        favorite: false,
        createdAt: '2026-10',
        description: '4-Op FM matrix with 3.5x harmonic ratio for cutting through heavy sub basslines.',
        synthPayload: {
          mode: 'fm',
          fmHarmonicity: 3.5,
          fmModulationIndex: 12.0,
          carrierWave: 'sawtooth',
          modulatorWave: 'sine',
          fmFeedback: 0.35,
          filterCutoff: 3800,
          filterResonance: 3.0,
          filterType: 'lowpass',
          attack: 0.005,
          decay: 0.35,
          sustain: 0.2,
          release: 0.15
        }
      },
      {
        id: 'synth-sublock-pure-sine',
        name: '🔊 SubLock 46Hz Pure Sine Sub',
        type: 'synth-preset',
        subgenre: 'neurofunk',
        tags: ['Sub', 'Sine', 'Phase-Locked', '808'],
        author: 'DSGNRG DSP',
        rating: 5,
        favorite: false,
        createdAt: '2026-10',
        description: 'Ultra-clean sub oscillator with zero harmonic bleed and tight envelope punch.',
        synthPayload: {
          mode: 'wavetable',
          wavetableType: 'PureSine',
          morphPosition: 0.0,
          unisonVoices: 1,
          unisonDetune: 0,
          filterCutoff: 180,
          filterResonance: 1.0,
          filterType: 'lowpass',
          attack: 0.002,
          decay: 0.8,
          sustain: 1.0,
          release: 0.15
        }
      },

      // 3. MIDI GROOVES & PATTERNS
      {
        id: 'midi-amen-roller-16b',
        name: '🥢 Classic Amen 174 Break Chop (4 Bars)',
        type: 'midi-pattern',
        subgenre: 'jungle',
        tags: ['Drums', 'Chop', 'Ghost Snares', '174BPM'],
        author: 'DSGNRG Studio',
        rating: 5,
        favorite: false,
        createdAt: '2026-10',
        description: 'Syncopated classic Amen slice arrangement on Ch 12 with snappy ghost flams.',
        midiPayload: {
          channel: 12,
          notes: [
            { note: 36, start: 0, duration: 0.5, velocity: 1.0 },
            { note: 42, start: 0.5, duration: 0.25, velocity: 0.7 },
            { note: 38, start: 1.0, duration: 0.5, velocity: 0.95 },
            { note: 42, start: 1.5, duration: 0.25, velocity: 0.65 },
            { note: 38, start: 1.75, duration: 0.25, velocity: 0.55 },
            { note: 36, start: 2.5, duration: 0.5, velocity: 0.9 },
            { note: 38, start: 3.0, duration: 0.5, velocity: 0.95 },
            { note: 40, start: 3.5, duration: 0.25, velocity: 0.75 },
            { note: 38, start: 3.75, duration: 0.25, velocity: 0.8 }
          ]
        }
      },
      {
        id: 'midi-neuro-tech-reese-4b',
        name: '⚡ Syncopated Neuro Reese Stabs (D Minor)',
        type: 'midi-pattern',
        subgenre: 'neurofunk',
        tags: ['Bass', 'Reese', 'D-Minor', 'Stab'],
        author: 'DSGNRG Studio',
        rating: 5,
        favorite: false,
        createdAt: '2026-10',
        description: 'Heavy offbeat Reese stabs on Ch 2 tuned to D1/D2 with glide transitions.',
        midiPayload: {
          channel: 2,
          notes: [
            { note: 38, start: 0.75, duration: 0.5, velocity: 0.95 },
            { note: 41, start: 1.5, duration: 0.25, velocity: 0.85 },
            { note: 38, start: 2.25, duration: 0.75, velocity: 1.0 },
            { note: 43, start: 3.5, duration: 0.5, velocity: 0.9 }
          ]
        }
      },
      {
        id: 'midi-liquid-dorian-chords',
        name: '🎹 D Dorian 9th Liquid Progression (8 Bars)',
        type: 'midi-pattern',
        subgenre: 'liquid',
        tags: ['Pad', 'Chords', 'Dorian', 'Voicings'],
        author: 'Raiden Alien',
        rating: 5,
        favorite: false,
        createdAt: '2026-10',
        description: 'Smooth jazz-influenced Dmin9 -> G13 -> Cmaj9 -> Bdim chords on Ch 3.',
        midiPayload: {
          channel: 3,
          notes: [
            // Bar 1-2: Dmin9
            { note: 62, start: 0, duration: 7.5, velocity: 0.75 },
            { note: 65, start: 0, duration: 7.5, velocity: 0.7 },
            { note: 69, start: 0, duration: 7.5, velocity: 0.72 },
            { note: 72, start: 0, duration: 7.5, velocity: 0.68 },
            // Bar 3-4: G13
            { note: 59, start: 8, duration: 7.5, velocity: 0.74 },
            { note: 65, start: 8, duration: 7.5, velocity: 0.7 },
            { note: 67, start: 8, duration: 7.5, velocity: 0.7 },
            { note: 71, start: 8, duration: 7.5, velocity: 0.65 }
          ]
        }
      }
    ];
  }

  public static getItems(): LibraryItemMetadata[] {
    return LibraryVault.getInstance().getAllItems();
  }
}

export const libraryVault = LibraryVault.getInstance();
