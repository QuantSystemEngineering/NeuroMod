import React from 'react'
import { Play, Pause, Square, RotateCcw, Settings, Zap } from 'lucide-react'
import { useComposer } from '../context/ComposerContext'
import { useMidi } from '../context/MidiContext'

interface HeaderProps {
  onSidebarToggle: () => void
  darkMode: boolean
  onDarkModeToggle: () => void
}

export default function Header({ onSidebarToggle, darkMode, onDarkModeToggle }: HeaderProps) {
  const { state: composerState, actions: composerActions } = useComposer()
  const { state: midiState } = useMidi()

  const handlePlayPause = () => {
    composerActions.setPlaying(!composerState.isPlaying)
  }

  const handleStop = () => {
    composerActions.setPlaying(false)
    composerActions.setRecording(false)
  }

  const handleRecord = () => {
    composerActions.setRecording(!composerState.isRecording)
  }

  return (
    <header className="bg-dnb-dark/80 backdrop-blur-md border-b border-dnb-grid sticky top-0 z-40">
      <div className="flex items-center justify-between px-6 py-4">
        {/* Left Section */}
        <div className="flex items-center space-x-6">
          {/* Logo & Title */}
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 bg-gradient-to-br from-dnb-primary to-dnb-accent rounded-lg flex items-center justify-center">
              <Zap className="w-5 h-5 text-dnb-dark" />
            </div>
            <div>
              <h1 className="text-xl font-bold orbitron text-gradient">RAIDEN ALIEN</h1>
              <p className="text-xs text-dnb-primary/60">DNB Composer</p>
            </div>
          </div>

          {/* Transport Controls */}
          <div className="flex items-center space-x-2 bg-dnb-darker/50 rounded-lg p-2">
            <button
              onClick={handlePlayPause}
              className={`w-10 h-10 rounded-lg flex items-center justify-center transition-all duration-300 ${
                composerState.isPlaying 
                  ? 'bg-dnb-accent text-dnb-dark' 
                  : 'bg-dnb-primary text-dnb-dark hover:bg-dnb-primary/80'
              }`}
            >
              {composerState.isPlaying ? (
                <Pause className="w-5 h-5" />
              ) : (
                <Play className="w-5 h-5 ml-0.5" />
              )}
            </button>

            <button
              onClick={handleStop}
              className="w-10 h-10 rounded-lg bg-gray-600 hover:bg-gray-700 text-white flex items-center justify-center transition-all duration-300"
            >
              <Square className="w-4 h-4" />
            </button>

            <button
              onClick={handleRecord}
              className={`w-10 h-10 rounded-lg flex items-center justify-center transition-all duration-300 ${
                composerState.isRecording 
                  ? 'bg-red-600 pulse-glow' 
                  : 'bg-red-600/30 hover:bg-red-600/50'
              }`}
            >
              <div className={`w-4 h-4 rounded-full ${
                composerState.isRecording ? 'bg-white' : 'bg-red-400'
              }`} />
            </button>

            <div className="w-px h-6 bg-dnb-grid mx-2" />

            <button
              onClick={() => composerActions.generatePattern()}
              className="dnb-button text-sm px-4 py-2 h-10"
            >
              Generate
            </button>

            <button
              onClick={() => composerActions.clearPattern()}
              className="w-10 h-10 rounded-lg bg-dnb-lighter hover:bg-dnb-light text-dnb-primary flex items-center justify-center transition-all duration-300"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Center Section - Tempo & Key */}
        <div className="flex items-center space-x-6">
          {/* Tempo */}
          <div className="text-center">
            <div className="text-2xl font-bold orbitron text-dnb-primary">
              {composerState.tempo}
            </div>
            <div className="text-xs text-dnb-primary/60">BPM</div>
          </div>

          {/* Key */}
          <div className="text-center">
            <div className="text-lg font-semibold text-dnb-accent">
              {['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][composerState.key]}
            </div>
            <div className="text-xs text-dnb-primary/60 capitalize">{composerState.scale}</div>
          </div>

          {/* Genre */}
          <div className="text-center">
            <div className="text-sm font-semibold text-dnb-secondary uppercase tracking-wider">
              {composerState.genre}
            </div>
            <div className="text-xs text-dnb-primary/60">Genre</div>
          </div>
        </div>

        {/* Right Section */}
        <div className="flex items-center space-x-4">
          {/* Status Indicators */}
          <div className="flex items-center space-x-3">
            {/* MIDI Status */}
            <div className="flex items-center space-x-2">
              <div className={`w-2 h-2 rounded-full ${
                midiState.isInitialized ? 'bg-green-400' : 'bg-red-400'
              }`} />
              <span className="text-xs text-dnb-primary/60">MIDI</span>
            </div>

            {/* Reaper Status */}
            <div className="flex items-center space-x-2">
              <div className={`w-2 h-2 rounded-full ${
                composerState.reaperConnected ? 'bg-green-400' : 'bg-gray-400'
              }`} />
              <span className="text-xs text-dnb-primary/60">Reaper</span>
            </div>

            {/* AI Status */}
            <div className="flex items-center space-x-2">
              <div className={`w-2 h-2 rounded-full ${
                composerState.aiModelLoaded ? 'bg-green-400' : 'bg-yellow-400'
              }`} />
              <span className="text-xs text-dnb-primary/60">AI</span>
            </div>
          </div>

          {/* Settings Button */}
          <button
            className="w-10 h-10 rounded-lg bg-dnb-lighter hover:bg-dnb-light text-dnb-primary flex items-center justify-center transition-all duration-300"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      {composerState.isPlaying && (
        <div className="h-1 bg-dnb-darker">
          <div className="h-full bg-gradient-to-r from-dnb-primary to-dnb-accent animate-pulse" style={{ width: '45%' }} />
        </div>
      )}
    </header>
  )
}