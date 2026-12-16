import React, { useState } from 'react'

interface MidiKeyboardProps {
  onNotePlay: (note: number, velocity: number) => void
  activeNotes: number[]
}

export default function MidiKeyboard({ onNotePlay, activeNotes }: MidiKeyboardProps) {
  const [octave, setOctave] = useState(4)
  
  // C4 = 60 (middle C)
  const baseNote = octave * 12
  
  const whiteKeys = [0, 2, 4, 5, 7, 9, 11] // C, D, E, F, G, A, B
  const blackKeys = [1, 3, 6, 8, 10] // C#, D#, F#, G#, A#
  
  const keyNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
  
  const handleKeyPress = (noteOffset: number) => {
    const note = baseNote + noteOffset
    onNotePlay(note, 127) // Max velocity
  }
  
  return (
    <div className="bg-dnb-darker rounded-lg p-4">
      {/* Octave Control */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center space-x-2">
          <span className="text-sm text-dnb-primary/70">Octave:</span>
          <div className="flex items-center space-x-1">
            <button
              onClick={() => setOctave(Math.max(0, octave - 1))}
              className="px-2 py-1 bg-dnb-lighter hover:bg-dnb-light text-dnb-primary rounded text-sm"
            >
              -
            </button>
            <span className="w-8 text-center text-dnb-primary font-mono">{octave}</span>
            <button
              onClick={() => setOctave(Math.min(8, octave + 1))}
              className="px-2 py-1 bg-dnb-lighter hover:bg-dnb-light text-dnb-primary rounded text-sm"
            >
              +
            </button>
          </div>
        </div>
        <div className="text-xs text-dnb-primary/50">
          Range: {keyNames[0]}{octave} - {keyNames[11]}{octave}
        </div>
      </div>
      
      {/* Piano Keys */}
      <div className="relative h-20 bg-gray-900 rounded">
        {/* White Keys */}
        <div className="flex h-full">
          {whiteKeys.map((noteOffset, index) => {
            const note = baseNote + noteOffset
            const isActive = activeNotes.includes(note)
            return (
              <button
                key={`white-${noteOffset}`}
                onMouseDown={() => handleKeyPress(noteOffset)}
                className={`flex-1 border border-gray-600 rounded-b transition-all duration-100 ${
                  isActive 
                    ? 'bg-dnb-primary text-dnb-dark' 
                    : 'bg-white hover:bg-gray-100 text-gray-800'
                }`}
              >
                <div className="h-full flex items-end justify-center pb-2">
                  <span className="text-xs font-semibold">
                    {keyNames[noteOffset]}{octave}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
        
        {/* Black Keys */}
        <div className="absolute top-0 left-0 h-3/5 flex">
          {whiteKeys.map((_, whiteIndex) => {
            // Position black keys between white keys
            const blackKeyOffset = whiteIndex < 2 ? whiteIndex + 1 : 
                                  whiteIndex < 3 ? null : 
                                  whiteIndex + 2
            
            if (blackKeyOffset === null) return <div key={`spacer-${whiteIndex}`} className="flex-1" />
            
            const noteOffset = blackKeys.find(offset => 
              (whiteIndex === 0 && offset === 1) ||
              (whiteIndex === 1 && offset === 3) ||
              (whiteIndex === 3 && offset === 6) ||
              (whiteIndex === 4 && offset === 8) ||
              (whiteIndex === 5 && offset === 10)
            )
            
            if (!noteOffset) return <div key={`spacer-${whiteIndex}`} className="flex-1" />
            
            const note = baseNote + noteOffset
            const isActive = activeNotes.includes(note)
            
            return (
              <div key={`black-container-${whiteIndex}`} className="flex-1 relative">
                <button
                  onMouseDown={() => handleKeyPress(noteOffset)}
                  className={`absolute right-0 w-3/4 h-full rounded-b shadow-lg transition-all duration-100 ${
                    isActive 
                      ? 'bg-dnb-accent text-dnb-dark' 
                      : 'bg-gray-800 hover:bg-gray-700 text-white'
                  }`}
                  style={{ transform: 'translateX(50%)' }}
                >
                  <div className="h-full flex items-end justify-center pb-1">
                    <span className="text-xs font-semibold">
                      {keyNames[noteOffset]}{octave}
                    </span>
                  </div>
                </button>
              </div>
            )
          })}
        </div>
      </div>
      
      {/* Quick Play Buttons */}
      <div className="mt-4 flex items-center space-x-2">
        <span className="text-sm text-dnb-primary/70">Quick:</span>
        {['C', 'D', 'E', 'F', 'G', 'A', 'B'].map((noteName, index) => (
          <button
            key={noteName}
            onClick={() => handleKeyPress(whiteKeys[index])}
            className="px-2 py-1 bg-dnb-lighter hover:bg-dnb-light text-dnb-primary rounded text-sm font-mono"
          >
            {noteName}
          </button>
        ))}
      </div>
    </div>
  )
}