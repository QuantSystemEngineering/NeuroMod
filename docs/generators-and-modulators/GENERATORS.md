# Composition, Rhythm, Harmonic & AI Generators

## 1. C++ Real-Time / Algorithmic Generators (`Source/MidiComposer/` & `Source/DSP/`)
- **`EuclideanGenerator.h`**: Zero-allocation Bjorklund rhythm generator (`FixedEuclideanPattern<64>`) with cyclic rotation and groove swing (`applyGrooveSwing()`).
- **`PatternGenerator.{h,cpp}`**:
  - `generateBreakMutator()`: Emits Ch 10 Kicks, Ch 11 Snares/ghosts, and Ch 12 Euclidean Break Slices (`36..51`).
  - `generateSubLockedBass()`: Generates Ch 1 monophonic sub-bass locked to 40–55 Hz fundamental.
  - `generateArpeggio()`: Generates Ch 4 syncopated melodic arpeggios.
- **`ComposerEngine.{h,cpp}` & `MusicTheory.{h,cpp}`**: Multi-track MIDI generation preserving discrete channels (Ch 1–12) and modal DNB scales (Dorian, Phrygian Dominant, Aeolian, Melodic Minor).

## 2. Frontend Symbolic, Phrase & AI Engines (`Frontend/Web/src/core/`)
- **`SymbolicHarmonicEngine.ts`**: NeuroMod harmonic vector model (`HarmonicContainer[]`) with nearest-neighbor voice leading (`< 3` semitones average movement), reverse key/scale detection, and Markov tension-based next-chord suggestions (`suggestNextChords()`).
- **`PhraseFactory.ts`**: Decouples `RhythmProfile` from `PitchContour` via `zipPhrase()` with $\pm 5\text{ ms}$ humanization and octave folding.
- **`GenreTemplateEngine.ts`**: 15-genre full-song arrangement templates (Neurofunk, Liquid, 1996 Jungle, Jump-Up, Breakcore, House, Techno, Trance, Trap, Boom Bap, Future Bass, Nu-Jazz) spanning up to 256 bars.
- **`AiOrchestratorEngine.ts` & `AiMusicBrain.ts`**: Coordinates macro song structure, harmony, phrases, kit selection, and mix routing from natural-language prompts or genre/energy profiles.
- **`AutoMixMasterEngine.ts`**: Autonomous LUFS loudness targeting (`-14 LUFS` streaming vs. `-6.8 LUFS` club DNB) and kick-sub sidechain unmasking.
