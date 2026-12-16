import React, { createContext, useContext, useReducer, ReactNode } from 'react'

export interface ComposerState {
  isPlaying: boolean
  isRecording: boolean
  tempo: number
  key: number
  scale: string
  genre: string
  complexity: number
  currentPattern: any
  generatedMidi: any[]
  reaperConnected: boolean
  aiModelLoaded: boolean
}

export interface ComposerActions {
  setPlaying: (playing: boolean) => void
  setRecording: (recording: boolean) => void
  setTempo: (tempo: number) => void
  setKey: (key: number) => void
  setScale: (scale: string) => void
  setGenre: (genre: string) => void
  setComplexity: (complexity: number) => void
  generatePattern: () => void
  clearPattern: () => void
  connectReaper: () => void
  loadAIModel: () => void
  trainAIModel: (modelId: string, data: File) => void
  generateWithAI: (modelId: string) => void
}

type ComposerAction = 
  | { type: 'SET_PLAYING'; payload: boolean }
  | { type: 'SET_RECORDING'; payload: boolean }
  | { type: 'SET_TEMPO'; payload: number }
  | { type: 'SET_KEY'; payload: number }
  | { type: 'SET_SCALE'; payload: string }
  | { type: 'SET_GENRE'; payload: string }
  | { type: 'SET_COMPLEXITY'; payload: number }
  | { type: 'GENERATE_PATTERN' }
  | { type: 'CLEAR_PATTERN' }
  | { type: 'CONNECT_REAPER' }
  | { type: 'LOAD_AI_MODEL' }
  | { type: 'TRAIN_AI_MODEL'; payload: { modelId: string; data: File } }
  | { type: 'GENERATE_WITH_AI'; payload: string }

const initialState: ComposerState = {
  isPlaying: false,
  isRecording: false,
  tempo: 140,
  key: 0, // C
  scale: 'minor',
  genre: 'dnb',
  complexity: 0.5,
  currentPattern: null,
  generatedMidi: [],
  reaperConnected: false,
  aiModelLoaded: false
}

function composerReducer(state: ComposerState, action: ComposerAction): ComposerState {
  switch (action.type) {
    case 'SET_PLAYING':
      return { ...state, isPlaying: action.payload }
    case 'SET_RECORDING':
      return { ...state, isRecording: action.payload }
    case 'SET_TEMPO':
      return { ...state, tempo: action.payload }
    case 'SET_KEY':
      return { ...state, key: action.payload }
    case 'SET_SCALE':
      return { ...state, scale: action.payload }
    case 'SET_GENRE':
      return { ...state, genre: action.payload }
    case 'SET_COMPLEXITY':
      return { ...state, complexity: action.payload }
    case 'GENERATE_PATTERN':
      return { ...state, currentPattern: { generated: true } }
    case 'CLEAR_PATTERN':
      return { ...state, currentPattern: null, generatedMidi: [] }
    case 'CONNECT_REAPER':
      return { ...state, reaperConnected: true }
    case 'LOAD_AI_MODEL':
      return { ...state, aiModelLoaded: true }
    case 'TRAIN_AI_MODEL':
      console.log('Training AI model', action.payload.modelId, action.payload.data.name)
      return { ...state, aiModelLoaded: true }
    case 'GENERATE_WITH_AI':
      console.log('Generating with AI model', action.payload)
      return { ...state }
    default:
      return state
  }
}

const ComposerContext = createContext<{
  state: ComposerState
  actions: ComposerActions
} | undefined>(undefined)

export function ComposerProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(composerReducer, initialState)

  const actions: ComposerActions = {
    setPlaying: (playing) => dispatch({ type: 'SET_PLAYING', payload: playing }),
    setRecording: (recording) => dispatch({ type: 'SET_RECORDING', payload: recording }),
    setTempo: (tempo) => dispatch({ type: 'SET_TEMPO', payload: tempo }),
    setKey: (key) => dispatch({ type: 'SET_KEY', payload: key }),
    setScale: (scale) => dispatch({ type: 'SET_SCALE', payload: scale }),
    setGenre: (genre) => dispatch({ type: 'SET_GENRE', payload: genre }),
    setComplexity: (complexity) => dispatch({ type: 'SET_COMPLEXITY', payload: complexity }),
    generatePattern: () => dispatch({ type: 'GENERATE_PATTERN' }),
    clearPattern: () => dispatch({ type: 'CLEAR_PATTERN' }),
    connectReaper: () => dispatch({ type: 'CONNECT_REAPER' }),
    loadAIModel: () => dispatch({ type: 'LOAD_AI_MODEL' }),
    trainAIModel: (modelId, data) => dispatch({ type: 'TRAIN_AI_MODEL', payload: { modelId, data } }),
    generateWithAI: (modelId) => dispatch({ type: 'GENERATE_WITH_AI', payload: modelId })
  }

  return (
    <ComposerContext.Provider value={{ state, actions }}>
      {children}
    </ComposerContext.Provider>
  )
}

export function useComposer() {
  const context = useContext(ComposerContext)
  if (context === undefined) {
    throw new Error('useComposer must be used within a ComposerProvider')
  }
  return context
}