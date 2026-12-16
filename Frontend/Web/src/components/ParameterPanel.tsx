import React from 'react'
import { Sliders, Music, Zap, Settings } from 'lucide-react'
import { useComposer } from '../context/ComposerContext'

export default function ParameterPanel() {
  const { state, actions } = useComposer()

  const scales = [
    { value: 'major', label: 'Major' },
    { value: 'minor', label: 'Minor' },
    { value: 'dorian', label: 'Dorian' },
    { value: 'mixolydian', label: 'Mixolydian' },
    { value: 'pentatonic', label: 'Pentatonic' },
    { value: 'blues', label: 'Blues' }
  ]

  const keys = [
    'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'
  ]

  return (
    <div className="space-y-6">
      {/* Tempo Control */}
      <div className="dnb-card">
        <div className="flex items-center space-x-2 mb-4">
          <Music className="w-5 h-5 text-dnb-accent" />
          <h3 className="font-semibold text-dnb-primary">Tempo</h3>
        </div>
        
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm text-dnb-primary/70">BPM</span>
            <span className="text-lg font-mono text-dnb-primary">{state.tempo}</span>
          </div>
          
          <input
            type="range"
            min="80"
            max="200"
            step="1"
            value={state.tempo}
            onChange={(e) => actions.setTempo(Number(e.target.value))}
            className="dnb-slider w-full"
          />
          
          <div className="flex justify-between text-xs text-dnb-primary/50">
            <span>80</span>
            <span>140</span>
            <span>200</span>
          </div>
        </div>
      </div>

      {/* Key & Scale */}
      <div className="dnb-card">
        <div className="flex items-center space-x-2 mb-4">
          <Settings className="w-5 h-5 text-dnb-accent" />
          <h3 className="font-semibold text-dnb-primary">Key & Scale</h3>
        </div>
        
        <div className="space-y-4">
          {/* Key Selection */}
          <div>
            <label className="block text-sm text-dnb-primary/70 mb-2">Key</label>
            <div className="grid grid-cols-6 gap-1">
              {keys.map((key, index) => (
                <button
                  key={key}
                  onClick={() => actions.setKey(index)}
                  className={`py-2 text-sm rounded transition-all duration-300 ${
                    state.key === index
                      ? 'bg-dnb-primary text-dnb-dark font-semibold'
                      : 'bg-dnb-lighter text-dnb-primary hover:bg-dnb-light'
                  }`}
                >
                  {key}
                </button>
              ))}
            </div>
          </div>
          
          {/* Scale Selection */}
          <div>
            <label className="block text-sm text-dnb-primary/70 mb-2">Scale</label>
            <select
              value={state.scale}
              onChange={(e) => actions.setScale(e.target.value)}
              className="dnb-input text-sm"
            >
              {scales.map((scale) => (
                <option key={scale.value} value={scale.value}>
                  {scale.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Complexity Control */}
      <div className="dnb-card">
        <div className="flex items-center space-x-2 mb-4">
          <Sliders className="w-5 h-5 text-dnb-accent" />
          <h3 className="font-semibold text-dnb-primary">Complexity</h3>
        </div>
        
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm text-dnb-primary/70">Level</span>
            <span className="text-lg font-mono text-dnb-primary">
              {Math.round(state.complexity * 100)}%
            </span>
          </div>
          
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={state.complexity}
            onChange={(e) => actions.setComplexity(Number(e.target.value))}
            className="dnb-slider w-full"
          />
          
          <div className="flex justify-between text-xs text-dnb-primary/50">
            <span>Simple</span>
            <span>Moderate</span>
            <span>Complex</span>
          </div>
        </div>
        
        {/* Complexity Description */}
        <div className="mt-3 p-3 bg-dnb-darker/50 rounded text-xs text-dnb-primary/60">
          {state.complexity < 0.3 && 'Simple patterns with basic rhythms and melodies'}
          {state.complexity >= 0.3 && state.complexity < 0.7 && 'Moderate complexity with some variations'}
          {state.complexity >= 0.7 && 'Complex patterns with advanced rhythms and harmonies'}
        </div>
      </div>

      {/* AI Controls */}
      <div className="dnb-card">
        <div className="flex items-center space-x-2 mb-4">
          <Zap className="w-5 h-5 text-dnb-accent" />
          <h3 className="font-semibold text-dnb-primary">AI Generation</h3>
        </div>
        
        <div className="space-y-3">
          <button
            onClick={() => actions.loadAIModel()}
            className={`w-full py-2 px-4 rounded-lg transition-all duration-300 ${
              state.aiModelLoaded
                ? 'bg-green-600/20 border border-green-600 text-green-400'
                : 'dnb-button'
            }`}
            disabled={state.aiModelLoaded}
          >
            {state.aiModelLoaded ? 'AI Model Ready' : 'Load AI Model'}
          </button>
          
          <div className="grid grid-cols-2 gap-2">
            <button className="py-2 px-3 bg-dnb-lighter hover:bg-dnb-light text-dnb-primary rounded text-sm transition-all duration-300">
              Drums
            </button>
            <button className="py-2 px-3 bg-dnb-lighter hover:bg-dnb-light text-dnb-primary rounded text-sm transition-all duration-300">
              Bass
            </button>
            <button className="py-2 px-3 bg-dnb-lighter hover:bg-dnb-light text-dnb-primary rounded text-sm transition-all duration-300">
              Melody
            </button>
            <button className="py-2 px-3 bg-dnb-lighter hover:bg-dnb-light text-dnb-primary rounded text-sm transition-all duration-300">
              Harmony
            </button>
          </div>
        </div>
      </div>

      {/* Export Options */}
      <div className="dnb-card">
        <h3 className="font-semibold text-dnb-primary mb-4">Export</h3>
        
        <div className="space-y-2">
          <button className="w-full py-2 px-4 bg-dnb-accent hover:bg-dnb-accent/80 text-dnb-dark rounded-lg font-semibold transition-all duration-300">
            Export MIDI
          </button>
          <button className="w-full py-2 px-4 bg-dnb-secondary hover:bg-dnb-secondary/80 text-white rounded-lg font-semibold transition-all duration-300">
            Send to Reaper
          </button>
        </div>
      </div>
    </div>
  )
}