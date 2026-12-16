import { BaseModule } from '../shared/BaseModule'

export interface CompositionSettings {
  tempo: number
  key: number
  scale: string
  genre: string
  complexity: number
}

export interface Pattern {
  id: string
  name: string
  notes: Array<{
    note: number
    time: number
    duration: number
    velocity: number
  }>
  length: number
  genre: string
}

/**
 * Composition module for managing musical composition in the frontend
 */
export class CompositionModule extends BaseModule {
  private currentSettings: CompositionSettings = {
    tempo: 140,
    key: 0, // C
    scale: 'major',
    genre: 'dnb',
    complexity: 0.5
  }

  private patterns: Map<string, Pattern> = new Map()
  private activePatternId: string | null = null
  private isPlaying = false
  private isRecording = false

  constructor() {
    super('composition', 'Composition Engine', '1.0.0', [])
  }

  protected async onInitialize(): Promise<boolean> {
    // Load saved settings and patterns
    this.loadSettings()
    this.loadPatterns()
    
    return true
  }

  protected onShutdown(): void {
    this.saveSettings()
    this.savePatterns()
  }

  protected onSetupEventListeners(): void {
    // Listen for transport events
    this.subscribeToEvent('transport.play', this.handlePlay.bind(this))
    this.subscribeToEvent('transport.stop', this.handleStop.bind(this))
    this.subscribeToEvent('transport.pause', this.handlePause.bind(this))
    this.subscribeToEvent('transport.record', this.handleRecord.bind(this))
    
    // Listen for parameter changes
    this.subscribeToEvent('composition.parameter.changed', this.handleParameterChange.bind(this))
    
    // Listen for pattern requests
    this.subscribeToEvent('composition.generate.pattern', this.handleGeneratePattern.bind(this))
  }

  // Public API
  getSettings(): CompositionSettings {
    return { ...this.currentSettings }
  }

  updateSettings(updates: Partial<CompositionSettings>): void {
    this.currentSettings = { ...this.currentSettings, ...updates }
    this.publishEvent('composition.settings.updated', this.currentSettings)
    this.saveSettings()
  }

  generatePattern(): Pattern {
    // Generate a new pattern based on current settings
    const pattern: Pattern = {
      id: `pattern_${Date.now()}`,
      name: `Generated Pattern ${this.patterns.size + 1}`,
      notes: this.generateNotes(),
      length: 4, // 4 bars
      genre: this.currentSettings.genre
    }

    this.patterns.set(pattern.id, pattern)
    this.publishEvent('composition.pattern.generated', pattern)
    
    return pattern
  }

  getPattern(patternId: string): Pattern | undefined {
    return this.patterns.get(patternId)
  }

  getAllPatterns(): Pattern[] {
    return Array.from(this.patterns.values())
  }

  setActivePattern(patternId: string): void {
    if (this.patterns.has(patternId)) {
      this.activePatternId = patternId
      this.publishEvent('composition.pattern.activated', { patternId })
    }
  }

  getActivePattern(): Pattern | undefined {
    return this.activePatternId ? this.patterns.get(this.activePatternId) : undefined
  }

  deletePattern(patternId: string): boolean {
    const deleted = this.patterns.delete(patternId)
    if (deleted) {
      if (this.activePatternId === patternId) {
        this.activePatternId = null
      }
      this.publishEvent('composition.pattern.deleted', { patternId })
    }
    return deleted
  }

  play(): void {
    if (!this.isPlaying) {
      this.isPlaying = true
      this.publishEvent('composition.playback.started')
    }
  }

  stop(): void {
    if (this.isPlaying) {
      this.isPlaying = false
      this.publishEvent('composition.playback.stopped')
    }
  }

  pause(): void {
    if (this.isPlaying) {
      this.isPlaying = false
      this.publishEvent('composition.playback.paused')
    }
  }

  startRecording(): void {
    this.isRecording = true
    this.publishEvent('composition.recording.started')
  }

  stopRecording(): void {
    this.isRecording = false
    this.publishEvent('composition.recording.stopped')
  }

  getPlaybackState(): { isPlaying: boolean; isRecording: boolean } {
    return {
      isPlaying: this.isPlaying,
      isRecording: this.isRecording
    }
  }

  // Event handlers
  private handlePlay(): void {
    this.play()
  }

  private handleStop(): void {
    this.stop()
  }

  private handlePause(): void {
    this.pause()
  }

  private handleRecord(event: any): void {
    if (event.data?.enable) {
      this.startRecording()
    } else {
      this.stopRecording()
    }
  }

  private handleParameterChange(event: any): void {
    const { parameter, value } = event.data
    if (parameter in this.currentSettings) {
      this.updateSettings({ [parameter]: value })
    }
  }

  private handleGeneratePattern(): void {
    this.generatePattern()
  }

  // Pattern generation logic
  private generateNotes(): Pattern['notes'] {
    const notes: Pattern['notes'] = []
    const { tempo, key, complexity } = this.currentSettings
    
    // Simple pattern generation based on genre and settings
    const noteCount = Math.floor(8 + complexity * 16)
    const timeUnit = 60 / tempo / 4 // 16th note duration
    
    for (let i = 0; i < noteCount; i++) {
      const note = {
        note: key + 60 + Math.floor(Math.random() * 12), // Random note in octave
        time: i * timeUnit * (1 + Math.random()), // Slight timing variation
        duration: timeUnit * (0.5 + Math.random()), // Variable duration
        velocity: Math.floor(64 + Math.random() * 64) // Random velocity 64-127
      }
      notes.push(note)
    }
    
    return notes.sort((a, b) => a.time - b.time)
  }

  // Persistence
  private loadSettings(): void {
    const saved = this.getState('settings')
    if (saved) {
      this.currentSettings = { ...this.currentSettings, ...saved }
    }
  }

  private saveSettings(): void {
    this.setState('settings', this.currentSettings)
  }

  private loadPatterns(): void {
    const saved = this.getState('patterns', [])
    this.patterns.clear()
    
    for (const pattern of saved) {
      this.patterns.set(pattern.id, pattern)
    }
  }

  private savePatterns(): void {
    this.setState('patterns', Array.from(this.patterns.values()))
  }
}