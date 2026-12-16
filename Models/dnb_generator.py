"""
DSGNRG DNB AI Composition Model
Example Python script for AI-powered MIDI generation
"""

import numpy as np
import random
from typing import List, Tuple

def generate_melody(seed_notes: List[int], length: int) -> List[int]:
    """
    Generate a DNB-style melody using AI/algorithmic approach
    
    Args:
        seed_notes: Initial notes to base generation on
        length: Number of notes to generate
    
    Returns:
        List of MIDI note numbers
    """
    if not seed_notes:
        seed_notes = [60, 62, 64]  # Default C major triad
    
    melody = []
    current_note = seed_notes[0]
    
    # DNB melody characteristics
    scale = [0, 2, 3, 5, 7, 8, 10]  # Natural minor scale intervals
    root = current_note % 12
    
    for i in range(length):
        # Tendency for stepwise motion with occasional leaps
        if random.random() < 0.7:  # 70% stepwise
            interval = random.choice([-2, -1, 1, 2])
        else:  # 30% leaps
            interval = random.choice([-7, -5, -4, 3, 4, 5, 7])
        
        # Keep within scale
        new_note = current_note + interval
        new_note_class = new_note % 12
        
        # Snap to scale if not already in it
        if (new_note_class - root) % 12 not in scale:
            closest_scale_note = min(scale, key=lambda x: abs((root + x) % 12 - new_note_class))
            new_note = (new_note // 12) * 12 + (root + closest_scale_note) % 12
        
        # Keep in reasonable range
        new_note = max(48, min(84, new_note))
        
        melody.append(new_note)
        current_note = new_note
    
    return melody

def generate_bassline(chord_progression: List[int]) -> List[int]:
    """
    Generate DNB-style bassline from chord progression
    
    Args:
        chord_progression: List of root notes for chords
    
    Returns:
        List of bass notes
    """
    bassline = []
    
    for chord_root in chord_progression:
        # DNB bass characteristics: root emphasis with some fifths
        bass_octave = (chord_root // 12) * 12 + 24  # Force to bass octave
        
        # 80% root, 20% fifth
        if random.random() < 0.8:
            bassline.append(bass_octave + (chord_root % 12))
        else:
            bassline.append(bass_octave + (chord_root % 12) + 7)  # Perfect fifth
            
        # Add passing tones occasionally
        if random.random() < 0.3:
            passing_tone = bassline[-1] + random.choice([-1, 1])
            bassline.append(passing_tone)
    
    return bassline

def generate_chord_progression(key: int, length: int) -> List[List[int]]:
    """
    Generate chord progression suitable for DNB
    
    Args:
        key: Root note of the key (0-11)
        length: Number of chords to generate
    
    Returns:
        List of chord note lists
    """
    # Common DNB progressions in minor keys
    minor_progressions = [
        [0, 3, 6, 2],   # i - III - VI - ii°
        [0, 6, 3, 7],   # i - VI - III - VII
        [0, 2, 3, 7],   # i - ii° - III - VII
        [0, 7, 6, 7]    # i - VII - VI - VII
    ]
    
    progression = random.choice(minor_progressions)
    chords = []
    
    # Build actual chords
    minor_scale = [0, 2, 3, 5, 7, 8, 10]
    
    for degree in progression[:length]:
        if degree < len(minor_scale):
            root = (key + minor_scale[degree]) % 12 + 60  # Middle octave
            # Build minor triad (adjust for chord quality)
            if degree in [0, 3, 6]:  # Minor chords
                chord = [root, root + 3, root + 7]
            elif degree in [2, 7]:   # Major chords  
                chord = [root, root + 4, root + 7]
            else:  # Diminished
                chord = [root, root + 3, root + 6]
                
            chords.append(chord)
    
    return chords

def analyze_complexity(melody: List[int]) -> float:
    """
    Analyze melodic complexity
    
    Args:
        melody: List of MIDI note numbers
    
    Returns:
        Complexity score (0.0 - 1.0)
    """
    if len(melody) < 2:
        return 0.0
    
    # Calculate interval variance
    intervals = []
    for i in range(1, len(melody)):
        intervals.append(abs(melody[i] - melody[i-1]))
    
    # Higher variance = higher complexity
    variance = np.var(intervals) if intervals else 0
    complexity = min(1.0, variance / 20.0)  # Normalize
    
    return complexity

def harmonize_melody(melody: List[int]) -> List[int]:
    """
    Add harmony notes to a melody
    
    Args:
        melody: Original melody notes
    
    Returns:
        Harmonized melody (original + harmony)
    """
    harmonized = []
    
    for note in melody:
        harmonized.append(note)  # Original note
        
        # Add harmony (thirds and fifths)
        if random.random() < 0.6:  # 60% chance for harmony
            harmony_interval = random.choice([3, 4, 7])  # Minor 3rd, Major 3rd, Perfect 5th
            harmony_note = note + harmony_interval
            
            # Keep harmony in reasonable range
            if harmony_note <= 84:
                harmonized.append(harmony_note)
    
    return harmonized

def apply_style(input_notes: List[int], style: str) -> List[int]:
    """
    Apply stylistic modifications to note sequence
    
    Args:
        input_notes: Original notes
        style: Style name ("liquid", "neurofunk", "jungle")
    
    Returns:
        Style-modified notes
    """
    output = input_notes.copy()
    
    if style.lower() == "liquid":
        # Liquid DNB: smoother, more legato
        # Add some chromatic passing tones
        enhanced = []
        for i, note in enumerate(output):
            enhanced.append(note)
            if i < len(output) - 1 and random.random() < 0.3:
                # Add chromatic passing tone
                next_note = output[i + 1]
                if abs(next_note - note) > 2:
                    passing = note + (1 if next_note > note else -1)
                    enhanced.append(passing)
        output = enhanced
        
    elif style.lower() == "neurofunk":
        # Neurofunk: more dissonant, angular
        for i in range(len(output)):
            if random.random() < 0.2:  # 20% chance to add dissonance
                output[i] += random.choice([-1, 1, 6, 10])  # Semi, tritone, minor 7th
                output[i] = max(24, min(96, output[i]))  # Keep in range
                
    elif style.lower() == "jungle":
        # Jungle: more syncopated, add grace notes
        enhanced = []
        for note in output:
            if random.random() < 0.25:  # 25% chance for grace note
                grace = note + random.choice([-2, -1, 1, 2])
                enhanced.append(grace)
            enhanced.append(note)
        output = enhanced
    
    return output

# Example usage and testing
if __name__ == "__main__":
    # Test the functions
    print("Testing DNB AI Composition Model...")
    
    # Test melody generation
    seed = [60, 62, 64]
    melody = generate_melody(seed, 16)
    print(f"Generated melody: {melody}")
    
    # Test bassline generation
    chords = [60, 65, 67, 62]
    bass = generate_bassline(chords)
    print(f"Generated bassline: {bass}")
    
    # Test chord progression
    progression = generate_chord_progression(0, 4)  # C minor
    print(f"Generated chord progression: {progression}")
    
    # Test complexity analysis
    complexity = analyze_complexity(melody)
    print(f"Melody complexity: {complexity:.2f}")
    
    # Test harmonization
    harmonized = harmonize_melody(melody[:8])
    print(f"Harmonized melody: {harmonized}")
    
    # Test style application
    liquid_style = apply_style(melody, "liquid")
    print(f"Liquid style melody: {liquid_style}")
    
    print("AI model ready for C++ integration!")