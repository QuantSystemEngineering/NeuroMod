/**
 * RAIDEN ALIEN DNB DAW - Genre Template Engine
 * 
 * Generates and configures full song production templates spanning:
 * 1. 256-Bar Full Arrangement Stems across all 8 tracks.
 * 2. Genre Drum Kit & Slice Mappings (DnbSamplerEngine).
 * 3. Track Channel Strip Mix Configurations (Volume, Pan, Instrument, Sends).
 * 4. AUX Bus Mix/Mastering Chains (Parallel Crush, Reverb, Delay, Sidechain).
 * 
 * Supports:
 * - DNB: Neurofunk, Liquid, Jungle, Jump-Up, Halftime, Breakcore
 * - Club / 4x4: House, Deep House, Tech House, Minimal Techno, Trance, Techno-Trance
 * - Street / Urban: Hip-Hop, Trap, Future Bass, Jazz / Nu-Jazz
 */

import { DnbEngine } from './DnbEngine';
import { dnbSampler } from '../audio/DnbSamplerEngine';
import { soundSynthesizer } from '../audio/DnbSoundSynthesizer';
import { MidiNote, MidiTrack } from './MidiEngine';

export type SupportedGenre =
  | 'neurofunk'
  | 'liquid-dnb'
  | 'jump-up'
  | 'jungle'
  | 'halftime'
  | 'breakcore'
  | 'house'
  | 'deep-house'
  | 'tech-house'
  | 'minimal-techno'
  | 'trance'
  | 'techno-trance'
  | 'hiphop'
  | 'trap'
  | 'future-bass'
  | 'jazz';

export interface GenreTemplate {
  id: string;
  name: string;
  genre: SupportedGenre;
  category: 'DNB & Jungle' | 'House & Techno' | 'Trance' | 'Street & Urban' | 'Jazz & Bass';
  bpm: number;
  rootKey: number; // 0=C, 2=D, etc.
  scale: string;
  description: string;
  kitId: string;
  sections: Array<{ name: string; startBar: number; bars: number; color: string }>;
  mixSettings: {
    drumBusDrive: number;
    bassBusMonoMaker: boolean;
    aux1Crush: number;
    aux2Reverb: number;
    aux3Delay: number;
    masterLoudness: number;
  };
}

export class GenreTemplateEngine {
  public static readonly TEMPLATES: GenreTemplate[] = [
    // --- 1. DNB & JUNGLE ---
    {
      id: 'neurofunk-heavyweight',
      name: '⚡ Neurofunk Heavyweight (Tech / Aggressive)',
      genre: 'neurofunk',
      category: 'DNB & Jungle',
      bpm: 174,
      rootKey: 2, // D Minor
      scale: 'phrygian',
      kitId: 'neuro_heavyweight',
      description: 'Hard-hitting punchy kicks, detuned Reese multi-saw stabs, pure 46Hz sub, and aggressive sidechaining.',
      sections: [
        { name: 'Intro Atmosphere', startBar: 0, bars: 16, color: '#3b82f6' },
        { name: 'Build-Up & Snare Roll', startBar: 16, bars: 16, color: '#a855f7' },
        { name: 'DROP 1 (Tech Roller)', startBar: 32, bars: 32, color: '#ef4444' },
        { name: 'Roller Section', startBar: 64, bars: 32, color: '#f97316' },
        { name: 'Breakdown / Space', startBar: 96, bars: 16, color: '#06b6d4' },
        { name: 'DROP 2 (Switch-Up)', startBar: 112, bars: 32, color: '#dc2626' },
        { name: 'Outro', startBar: 144, bars: 16, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.85,
        bassBusMonoMaker: true,
        aux1Crush: 0.75,
        aux2Reverb: 0.35,
        aux3Delay: 0.4,
        masterLoudness: 0.95
      }
    },
    {
      id: 'liquid-soul-roller',
      name: '🌊 Liquid Soul & Roller (Deep / Harmonic)',
      genre: 'liquid-dnb',
      category: 'DNB & Jungle',
      bpm: 174,
      rootKey: 5, // F Dorian
      scale: 'dorian',
      kitId: 'liquid_soul',
      description: 'Acoustic rimshots, lush 9th chord progressions, warm analog ladder Moog pads, and rolling sub bass.',
      sections: [
        { name: 'Lush Chords Intro', startBar: 0, bars: 16, color: '#06b6d4' },
        { name: 'Vocal & Shuffles Build', startBar: 16, bars: 16, color: '#8b5cf6' },
        { name: 'DROP 1 (Liquid Roller)', startBar: 32, bars: 32, color: '#10b981' },
        { name: 'Deep Roller Extension', startBar: 64, bars: 32, color: '#3b82f6' },
        { name: 'Piano & Strings Breakdown', startBar: 96, bars: 24, color: '#06b6d4' },
        { name: 'DROP 2 (Melodic Climax)', startBar: 120, bars: 32, color: '#10b981' },
        { name: 'Gentle Outro', startBar: 152, bars: 16, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.35,
        bassBusMonoMaker: true,
        aux1Crush: 0.25,
        aux2Reverb: 0.75,
        aux3Delay: 0.55,
        masterLoudness: 0.85
      }
    },
    {
      id: 'jungle-amen-1996',
      name: '🥢 1996 Jungle Classic (Raw Amen / Vintage)',
      genre: 'jungle',
      category: 'DNB & Jungle',
      bpm: 168,
      rootKey: 9, // A Minor
      scale: 'minor',
      kitId: 'jungle_amen',
      description: 'Chopped 16-slice Winston Amen break, deep 808 subs, reggae stabs, and retro pitch drops.',
      sections: [
        { name: 'Sample & Pad Intro', startBar: 0, bars: 16, color: '#eab308' },
        { name: 'Amen Snare Build', startBar: 16, bars: 16, color: '#f97316' },
        { name: 'DROP 1 (Chopped Amen)', startBar: 32, bars: 32, color: '#ef4444' },
        { name: 'Ghost Snare Roller', startBar: 64, bars: 32, color: '#eab308' },
        { name: 'Dub Siren Breakdown', startBar: 96, bars: 16, color: '#84cc16' },
        { name: 'DROP 2 (Maximum Slices)', startBar: 112, bars: 32, color: '#ef4444' },
        { name: 'Outro Break', startBar: 144, bars: 16, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.65,
        bassBusMonoMaker: true,
        aux1Crush: 0.5,
        aux2Reverb: 0.45,
        aux3Delay: 0.6,
        masterLoudness: 0.9
      }
    },
    {
      id: 'jumpup-offbeat',
      name: '🎚️ Jump-Up Offbeat Energy (Laser Bass / Bounce)',
      genre: 'jump-up',
      category: 'DNB & Jungle',
      bpm: 175,
      rootKey: 6, // F# Minor
      scale: 'minor',
      kitId: 'neuro_heavyweight',
      description: 'Hard-hitting punch kicks, offbeat laser squeak bass, distorted 808s, and maximalist energy.',
      sections: [
        { name: 'Laser Intro', startBar: 0, bars: 8, color: '#ec4899' },
        { name: 'High-Pitch Build', startBar: 8, bars: 8, color: '#f43f5e' },
        { name: 'DROP 1 (Offbeat Bounce)', startBar: 16, bars: 32, color: '#ef4444' },
        { name: 'Energy Sustained', startBar: 48, bars: 32, color: '#f97316' },
        { name: 'Vocal Hook Break', startBar: 80, bars: 16, color: '#ec4899' },
        { name: 'DROP 2 (Stutter Jump)', startBar: 96, bars: 32, color: '#ef4444' },
        { name: 'Fast Outro', startBar: 128, bars: 8, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.9,
        bassBusMonoMaker: true,
        aux1Crush: 0.8,
        aux2Reverb: 0.2,
        aux3Delay: 0.35,
        masterLoudness: 0.98
      }
    },
    {
      id: 'breakcore-venetian',
      name: '🌪️ Breakcore Glitch Assault (220 BPM / Extreme)',
      genre: 'breakcore',
      category: 'DNB & Jungle',
      bpm: 210,
      rootKey: 2, // D Minor
      scale: 'harmonic-minor',
      kitId: 'jungle_amen',
      description: 'Extreme micro-slicing (1/64th rolls), chaotic Amen velocity stutter, abrasive distortion, and industrial sub.',
      sections: [
        { name: 'Glitch Ambient Intro', startBar: 0, bars: 16, color: '#ef4444' },
        { name: 'Accelerando Build', startBar: 16, bars: 16, color: '#f43f5e' },
        { name: 'DROP 1 (Speedcore Chops)', startBar: 32, bars: 32, color: '#dc2626' },
        { name: 'Noise Static Interlude', startBar: 64, bars: 16, color: '#6b7280' },
        { name: 'DROP 2 (Maximum Glitch)', startBar: 80, bars: 48, color: '#ef4444' },
        { name: 'Decay Outro', startBar: 128, bars: 16, color: '#374151' }
      ],
      mixSettings: {
        drumBusDrive: 0.95,
        bassBusMonoMaker: true,
        aux1Crush: 0.9,
        aux2Reverb: 0.3,
        aux3Delay: 0.7,
        masterLoudness: 0.99
      }
    },

    // --- 2. HOUSE & TECHNO ---
    {
      id: 'house-classic-909',
      name: '🏠 Classic 909 Chicago House (Soul & Groove)',
      genre: 'house',
      category: 'House & Techno',
      bpm: 126,
      rootKey: 0, // C Minor
      scale: 'minor',
      kitId: 'liquid_soul',
      description: 'Solid 4-on-the-floor 909 kick, snappy clap on 2 & 4, swung 16th hats, organ bassline, and uplifting piano stabs.',
      sections: [
        { name: 'Kick & Hat Intro', startBar: 0, bars: 16, color: '#f59e0b' },
        { name: 'Organ Bass Groove', startBar: 16, bars: 16, color: '#10b981' },
        { name: 'MAIN DROP (Piano Stabs)', startBar: 32, bars: 32, color: '#3b82f6' },
        { name: 'Vocal Hook Breakdown', startBar: 64, bars: 16, color: '#8b5cf6' },
        { name: 'DROP 2 (Full Ensemble)', startBar: 80, bars: 32, color: '#3b82f6' },
        { name: 'DJ Friendly Outro', startBar: 112, bars: 16, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.5,
        bassBusMonoMaker: true,
        aux1Crush: 0.4,
        aux2Reverb: 0.45,
        aux3Delay: 0.35,
        masterLoudness: 0.9
      }
    },
    {
      id: 'deep-house-melodic',
      name: '🍸 Deep House & Melodic (Atmospheric / Warm)',
      genre: 'deep-house',
      category: 'House & Techno',
      bpm: 123,
      rootKey: 7, // G Dorian
      scale: 'dorian',
      kitId: 'liquid_soul',
      description: 'Warm analog chords, subtle shakers, round FM sub bass, and dreamy tape-saturated atmospheres.',
      sections: [
        { name: 'Warm Filtered Intro', startBar: 0, bars: 16, color: '#06b6d4' },
        { name: 'Bassline Introduction', startBar: 16, bars: 16, color: '#10b981' },
        { name: 'DROP 1 (Lush Melodic)', startBar: 32, bars: 32, color: '#8b5cf6' },
        { name: 'Deep Ambient Breakdown', startBar: 64, bars: 24, color: '#06b6d4' },
        { name: 'DROP 2 (Full Warmth)', startBar: 88, bars: 32, color: '#8b5cf6' },
        { name: 'Subtle Outro', startBar: 120, bars: 16, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.3,
        bassBusMonoMaker: true,
        aux1Crush: 0.2,
        aux2Reverb: 0.7,
        aux3Delay: 0.5,
        masterLoudness: 0.85
      }
    },
    {
      id: 'tech-house-groover',
      name: '🕺 Tech House Club Groover (Punchy & Rolling)',
      genre: 'tech-house',
      category: 'House & Techno',
      bpm: 128,
      rootKey: 4, // E Minor
      scale: 'minor',
      kitId: 'neuro_heavyweight',
      description: 'Tight clicky kick, bouncy pitched tom fills, rolling syncopated sub bass, and crisp vocal chops.',
      sections: [
        { name: 'Tight Beat Intro', startBar: 0, bars: 16, color: '#f59e0b' },
        { name: 'Percussion Rise', startBar: 16, bars: 16, color: '#eab308' },
        { name: 'DROP 1 (Rolling Groove)', startBar: 32, bars: 32, color: '#10b981' },
        { name: 'Snare Riser Breakdown', startBar: 64, bars: 16, color: '#ec4899' },
        { name: 'DROP 2 (Bass Modulation)', startBar: 80, bars: 32, color: '#10b981' },
        { name: 'Percussive Outro', startBar: 112, bars: 16, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.7,
        bassBusMonoMaker: true,
        aux1Crush: 0.6,
        aux2Reverb: 0.3,
        aux3Delay: 0.4,
        masterLoudness: 0.93
      }
    },
    {
      id: 'minimal-techno-berlin',
      name: '🏢 Berlin Minimal Techno (Hypnotic / Raw)',
      genre: 'minimal-techno',
      category: 'House & Techno',
      bpm: 130,
      rootKey: 1, // C# Minor
      scale: 'minor',
      kitId: 'neuro_heavyweight',
      description: 'Deep resonant kick rumble, metallic hats, hypnotic modular sequence, and industrial warehouse reverb.',
      sections: [
        { name: 'Sub Rumble Intro', startBar: 0, bars: 16, color: '#374151' },
        { name: 'Hi-Hat Layers', startBar: 16, bars: 16, color: '#4b5563' },
        { name: 'DROP 1 (Hypnotic Drive)', startBar: 32, bars: 48, color: '#1f2937' },
        { name: 'Modular Drone Interlude', startBar: 80, bars: 16, color: '#6b7280' },
        { name: 'DROP 2 (Industrial Peak)', startBar: 96, bars: 48, color: '#111827' },
        { name: 'Stripped Outro', startBar: 144, bars: 16, color: '#374151' }
      ],
      mixSettings: {
        drumBusDrive: 0.6,
        bassBusMonoMaker: true,
        aux1Crush: 0.4,
        aux2Reverb: 0.6,
        aux3Delay: 0.45,
        masterLoudness: 0.92
      }
    },

    // --- 3. TRANCE & TECHNO-TRANCE ---
    {
      id: 'uplifting-trance-138',
      name: '✨ Uplifting Trance 138 (Euphoric Melodies)',
      genre: 'trance',
      category: 'Trance',
      bpm: 138,
      rootKey: 9, // A Minor
      scale: 'minor',
      kitId: 'liquid_soul',
      description: 'Fast rolling driving bassline (16th notes), massive detuned supersaw leads, emotional piano breakdown, and epic snare roll.',
      sections: [
        { name: 'Driving Bassline Intro', startBar: 0, bars: 16, color: '#3b82f6' },
        { name: 'Melodic Arp Build', startBar: 16, bars: 16, color: '#06b6d4' },
        { name: 'DROP 1 (Rolling Trance)', startBar: 32, bars: 32, color: '#8b5cf6' },
        { name: 'Euphoric Piano Breakdown', startBar: 64, bars: 32, color: '#ec4899' },
        { name: 'EPIC DROP 2 (Full Supersaws)', startBar: 96, bars: 48, color: '#a855f7' },
        { name: 'Melodic Fade Outro', startBar: 144, bars: 16, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.5,
        bassBusMonoMaker: true,
        aux1Crush: 0.35,
        aux2Reverb: 0.8,
        aux3Delay: 0.65,
        masterLoudness: 0.94
      }
    },
    {
      id: 'techno-trance-hard',
      name: '⚡ Hard Techno-Trance (145 BPM / Acid Peak)',
      genre: 'techno-trance',
      category: 'Trance',
      bpm: 145,
      rootKey: 2, // D Minor
      scale: 'phrygian',
      kitId: 'neuro_heavyweight',
      description: 'Distorted 909 kick, screamin 303 acid line with resonance modulation, psytrance offbeat bass triplets, and peak-time rave energy.',
      sections: [
        { name: 'Heavy Kick Intro', startBar: 0, bars: 16, color: '#ef4444' },
        { name: 'Acid Resonance Rise', startBar: 16, bars: 16, color: '#f59e0b' },
        { name: 'DROP 1 (Acid Techno Assault)', startBar: 32, bars: 32, color: '#dc2626' },
        { name: 'Vocal Hook Silence Break', startBar: 64, bars: 16, color: '#a855f7' },
        { name: 'DROP 2 (Maximum Rave Peak)', startBar: 80, bars: 48, color: '#ef4444' },
        { name: 'Outro Beat', startBar: 128, bars: 16, color: '#374151' }
      ],
      mixSettings: {
        drumBusDrive: 0.85,
        bassBusMonoMaker: true,
        aux1Crush: 0.75,
        aux2Reverb: 0.4,
        aux3Delay: 0.5,
        masterLoudness: 0.97
      }
    },

    // --- 4. STREET & URBAN ---
    {
      id: 'trap-808-banger',
      name: '🔥 Trap 808 Banger (Rolling Hats & Heavy Bass)',
      genre: 'trap',
      category: 'Street & Urban',
      bpm: 140, // 70 halftime feel
      rootKey: 1, // C# Minor
      scale: 'phrygian',
      kitId: 'neuro_heavyweight',
      description: 'Booming distorted 808 glides, rapid 1/32 and 1/64 hi-hat rolls with pitch automation, crisp punchy claps, and minor key dark bells.',
      sections: [
        { name: 'Dark Bell Intro', startBar: 0, bars: 8, color: '#ef4444' },
        { name: 'Hat Rolls Build', startBar: 8, bars: 8, color: '#f59e0b' },
        { name: 'DROP 1 (808 Glide Assault)', startBar: 16, bars: 32, color: '#dc2626' },
        { name: 'Melody Interlude', startBar: 48, bars: 16, color: '#a855f7' },
        { name: 'DROP 2 (Secondary 808 Pattern)', startBar: 64, bars: 32, color: '#dc2626' },
        { name: 'Trap Outro', startBar: 96, bars: 8, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.75,
        bassBusMonoMaker: false, // Let 808 breathe
        aux1Crush: 0.65,
        aux2Reverb: 0.3,
        aux3Delay: 0.4,
        masterLoudness: 0.96
      }
    },
    {
      id: 'hiphop-boom-bap',
      name: '🎤 90s Boom Bap Hip-Hop (Gritty / Vinyl)',
      genre: 'hiphop',
      category: 'Street & Urban',
      bpm: 92,
      rootKey: 9, // A Minor
      scale: 'minor',
      kitId: 'jungle_amen',
      description: 'Unquantized swinging kick & fat snare, vinyl crackle, sampled jazz bassline, muted trumpet chops, and raw street atmosphere.',
      sections: [
        { name: 'Vinyl Crackle Intro', startBar: 0, bars: 8, color: '#f59e0b' },
        { name: 'Verse 1 (Boom Bap Groove)', startBar: 8, bars: 16, color: '#10b981' },
        { name: 'Chorus / Scratch Hook', startBar: 24, bars: 8, color: '#3b82f6' },
        { name: 'Verse 2 (Bass Variation)', startBar: 32, bars: 16, color: '#10b981' },
        { name: 'Chorus 2', startBar: 48, bars: 8, color: '#3b82f6' },
        { name: 'Outro Scratches', startBar: 56, bars: 8, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.6,
        bassBusMonoMaker: true,
        aux1Crush: 0.5,
        aux2Reverb: 0.35,
        aux3Delay: 0.3,
        masterLoudness: 0.88
      }
    },

    // --- 5. JAZZ & BASS ---
    {
      id: 'future-bass-chords',
      name: '🦄 Future Bass Super Chords (Wobbly / Lush)',
      genre: 'future-bass',
      category: 'Jazz & Bass',
      bpm: 150,
      rootKey: 3, // Eb Major
      scale: 'major',
      kitId: 'liquid_soul',
      description: 'LFO sidechain-wobbling 7th and 9th supersaws, snappy pitched snares, vocal chops, and deep melodic 808 bass.',
      sections: [
        { name: 'Chime & Vocal Intro', startBar: 0, bars: 8, color: '#ec4899' },
        { name: 'Snare Build Up', startBar: 8, bars: 8, color: '#a855f7' },
        { name: 'DROP 1 (Wobble Chords)', startBar: 16, bars: 16, color: '#06b6d4' },
        { name: 'Atmospheric Bridge', startBar: 32, bars: 8, color: '#10b981' },
        { name: 'DROP 2 (Climax Wobble)', startBar: 40, bars: 16, color: '#06b6d4' },
        { name: 'Outro Chords', startBar: 56, bars: 8, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.45,
        bassBusMonoMaker: true,
        aux1Crush: 0.3,
        aux2Reverb: 0.6,
        aux3Delay: 0.5,
        masterLoudness: 0.92
      }
    },
    {
      id: 'nu-jazz-fusion',
      name: '🎷 Nu-Jazz & Broken Beat (Sophisticated / 9ths)',
      genre: 'jazz',
      category: 'Jazz & Bass',
      bpm: 120,
      rootKey: 5, // F Major / Dorian
      scale: 'dorian',
      kitId: 'liquid_soul',
      description: 'Complex ii-V-I jazz changes, 11th and 13th extensions, syncopated ride cymbals, acoustic upright bass, and Rhodes electric piano.',
      sections: [
        { name: 'Rhodes Chords Intro', startBar: 0, bars: 8, color: '#06b6d4' },
        { name: 'Upright Bass Entrance', startBar: 8, bars: 8, color: '#10b981' },
        { name: 'Head / Main Melody (A)', startBar: 16, bars: 16, color: '#8b5cf6' },
        { name: 'Solo / Improvisation (B)', startBar: 32, bars: 16, color: '#f59e0b' },
        { name: 'Head Recapitulation', startBar: 48, bars: 16, color: '#8b5cf6' },
        { name: 'Cadenza Outro', startBar: 64, bars: 8, color: '#6b7280' }
      ],
      mixSettings: {
        drumBusDrive: 0.2,
        bassBusMonoMaker: true,
        aux1Crush: 0.1,
        aux2Reverb: 0.65,
        aux3Delay: 0.4,
        masterLoudness: 0.82
      }
    }
  ];

  /**
   * Retrieves a template by ID
   */
  public static getTemplate(idOrGenre: string): GenreTemplate {
    return (
      this.TEMPLATES.find(t => t.id === idOrGenre || t.genre === idOrGenre) ||
      this.TEMPLATES[0]
    );
  }

  /**
   * Generates complete stems across all 8 tracks for the chosen template
   */
  public static generateTemplateStems(
    templateId: string,
    existingTracks: MidiTrack[]
  ): { tracks: MidiTrack[]; totalBars: number; sections: any[] } {
    const template = this.getTemplate(templateId);

    // Load Drum Kit into Sampler Engine
    dnbSampler.loadKit(template.kitId);

    // Calculate total bars from sections
    const lastSection = template.sections[template.sections.length - 1];
    const totalBars = lastSection.startBar + lastSection.bars;

    // Generate Stems for all 8 tracks using DnbEngine
    const updatedTracks: MidiTrack[] = existingTracks.map((track, trackIdx) => {
      const generatedNotes = DnbEngine.generateSingleTrackGroove(
        track.channel,
        totalBars,
        template.genre,
        template.rootKey
      );

      return {
        ...track,
        notes: generatedNotes.map((n, i) => ({
          ...n,
          id: `tpl-${template.id}-t${trackIdx}-${i}`,
          track: trackIdx,
          channel: track.channel
        }))
      };
    });

    return {
      tracks: updatedTracks,
      totalBars,
      sections: template.sections
    };
  }
}
