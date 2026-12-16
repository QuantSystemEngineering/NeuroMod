import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import * as Tone from 'tone'
import { audioContextManager } from '../audio/AudioContextManager'
import { DebugLogger } from '../services/DebugLogger'

interface MidiState {
  midiAccess: MIDIAccess | null
  midiInputs: MIDIInput[]
  midiOutputs: MIDIOutput[]
  selectedInput: string | null
  selectedOutput: string | null
  isInitialized: boolean
}

interface MidiActions {
  initializeMidi: () => Promise<void>
  selectInput: (deviceId: string) => void
  selectOutput: (deviceId: string) => void
  sendMidiNote: (note: number, velocity: number, duration: number) => void
  sendMidiCC: (controller: number, value: number) => void
  playSequence: (notes: Array<{ note: number; time: number; duration: number }>) => void
  sendToReaper: () => void
}

const MidiContext = createContext<{
  state: MidiState
  actions: MidiActions
} | undefined>(undefined)

export function MidiProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MidiState>({
    midiAccess: null,
    midiInputs: [],
    midiOutputs: [],
    selectedInput: null,
    selectedOutput: null,
    isInitialized: false
  })

  // Initialize Tone.js synthesizer lazily on the single shared AudioContext
  const [synth] = useState(() => {
    audioContextManager.ensureConfigured()
    const synthesizer = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 0.01, decay: 0.2, sustain: 0.2, release: 0.4 }
    })
    synthesizer.volume.value = -12
    return synthesizer
  })

  const initializeMidi = async () => {
    try {
      if (!navigator.requestMIDIAccess) {
        throw new Error('Web MIDI API not supported')
      }

      const midiAccess = await navigator.requestMIDIAccess()
      const inputs = Array.from(midiAccess.inputs.values()) as MIDIInput[]
      const outputs = Array.from(midiAccess.outputs.values()) as MIDIOutput[]

      setState((prev: MidiState) => ({
        ...prev,
        midiAccess,
        midiInputs: inputs,
        midiOutputs: outputs,
        isInitialized: true,
        selectedInput: prev.selectedInput ?? inputs[0]?.id ?? null,
        selectedOutput: prev.selectedOutput ?? outputs[0]?.id ?? null
      }))

      // Set up MIDI input listeners
      inputs.forEach(input => {
        input.onmidimessage = handleMidiMessage
      })

    } catch (error) {
      console.error('Failed to initialize MIDI:', error)
    }
  }

  const handleMidiMessage = (message: MIDIMessageEvent) => {
    const [status, note, velocity] = message.data
    const command = status >> 4

    if (command === 9 && velocity > 0) {
      const frequency = Tone.Frequency(note, 'midi').toFrequency()
      synth.triggerAttackRelease(frequency, '8n', undefined, velocity / 127)
    }
  }

  const selectInput = (deviceId: string) => {
    setState(prev => ({ ...prev, selectedInput: deviceId }))
  }

  const selectOutput = (deviceId: string) => {
    setState(prev => ({ ...prev, selectedOutput: deviceId }))
  }

  const sendMidiNote = (note: number, velocity: number, duration: number) => {
    if (state.selectedOutput && state.midiAccess) {
      const output = state.midiAccess.outputs.get(state.selectedOutput)
      if (output) {
        output.send([0x90, note, velocity])
        setTimeout(() => {
          output.send([0x80, note, 0])
        }, duration)
      }
    }

    const frequency = Tone.Frequency(note, 'midi').toFrequency()
    synth.triggerAttackRelease(frequency, Tone.Time(duration).toSeconds())
  }

  const sendMidiCC = (controller: number, value: number) => {
    if (state.selectedOutput && state.midiAccess) {
      const output = state.midiAccess.outputs.get(state.selectedOutput)
      if (output) {
        output.send([0xB0, controller, value])
      }
    }
  }

  const playSequence = (notes: Array<{ note: number; time: number; duration: number }>) => {
    void audioContextManager.ensureRunning()
    Tone.Transport.cancel()

    notes.forEach(({ note, time, duration }) => {
      Tone.Transport.schedule(() => {
        sendMidiNote(note, 100, duration)
      }, time)
    })

    Tone.Transport.start()
  }

  const sendToReaper = () => {
    DebugLogger.info('MidiContext', 'MIDI data queued for Reaper export')
  }

  const actions: MidiActions = {
    initializeMidi,
    selectInput,
    selectOutput,
    sendMidiNote,
    sendMidiCC,
    playSequence,
    sendToReaper
  }

  useEffect(() => {
    initializeMidi()
  }, [])

  return (
    <MidiContext.Provider value={{ state, actions }}>
      {children}
    </MidiContext.Provider>
  )
}

export function useMidi() {
  const context = useContext(MidiContext)
  if (context === undefined) {
    throw new Error('useMidi must be used within a MidiProvider')
  }
  return context
}