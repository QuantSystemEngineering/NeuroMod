import React, { useState, useCallback, useRef, useEffect } from 'react';
import * as Tone from 'tone';
import { audioContextManager } from '../audio/AudioContextManager';

interface MidiNote {
  note: number;
  velocity: number;
  start: number;
  duration: number;
  track: number;
  channel: number;
  id: string;
}

interface MidiTrack {
  name: string;
  channel: number;
  notes: MidiNote[];
  color: string;
  muted: boolean;
  solo: boolean;
  volume: number;
  instrument?: string;
  effects?: Array<{
    id: string;
    type: 'reverb' | 'delay' | 'filter' | 'distortion' | 'chorus' | 'compressor';
    enabled: boolean;
    parameters: Record<string, number>;
  }>;
  automation?: Array<{
    parameter: string;
    points: { time: number; value: number }[];
  }>;
}

interface MidiPlayerProps {
  tracks: MidiTrack[];
  bpm?: number;
  onTrackUpdate?: (trackIndex: number, updates: Partial<MidiTrack>) => void;
  onExport?: () => void;
}

export function MidiPlayer({ tracks, bpm = 140, onTrackUpdate, onExport }: MidiPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(16); // 16 bars default
  const [loop, setLoop] = useState(true);
  const [masterVolume, setMasterVolume] = useState(0.7);
  
  // Audio context and instruments
  const masterGainRef = useRef<Tone.Gain | null>(null);
  const trackInstrumentsRef = useRef<Map<number, any>>(new Map());
  const scheduledEventsRef = useRef<number[]>([]);
  
  // Initialize audio system
  useEffect(() => {
    // Create master gain node
    if (!masterGainRef.current) {
      masterGainRef.current = new Tone.Gain(masterVolume).toDestination();
    }
    
    // Set up default instruments for each track
    tracks.forEach((track, index) => {
      if (!trackInstrumentsRef.current.has(index)) {
        let instrument: any;
        
        // Create appropriate instrument based on track type
        switch (track.name.toLowerCase()) {
          case 'drums':
          case 'percussion':
            instrument = new Tone.NoiseSynth({
              noise: { type: 'pink' },
              envelope: { attack: 0.001, decay: 0.1, sustain: 0, release: 0.1 }
            });
            break;
          case 'bass':
            instrument = new Tone.MonoSynth({
              oscillator: { type: 'sawtooth' },
              filter: { frequency: 1000, rolloff: -24 },
              envelope: { attack: 0.01, decay: 0.3, sustain: 0.4, release: 0.8 }
            });
            break;
          case 'lead':
          case 'melody':
            instrument = new Tone.Synth({
              oscillator: { type: 'square' },
              envelope: { attack: 0.02, decay: 0.1, sustain: 0.3, release: 0.5 }
            });
            break;
          case 'pad':
          case 'strings':
            instrument = new Tone.PolySynth(Tone.Synth, {
              oscillator: { type: 'sine' },
              envelope: { attack: 0.5, decay: 0.8, sustain: 0.6, release: 2 }
            });
            break;
          default:
            instrument = new Tone.PolySynth();
        }
        
        // Connect to master gain
        instrument.connect(masterGainRef.current!);
        trackInstrumentsRef.current.set(index, instrument);
      }
    });
    
    return () => {
      // Cleanup
      trackInstrumentsRef.current.forEach(instrument => {
        instrument.dispose();
      });
      trackInstrumentsRef.current.clear();
    };
  }, [tracks, masterVolume]);

  // Update master volume
  useEffect(() => {
    if (masterGainRef.current) {
      masterGainRef.current.gain.rampTo(masterVolume, 0.1);
    }
  }, [masterVolume]);

  // Calculate total duration from tracks
  useEffect(() => {
    let maxDuration = 16; // Minimum 16 beats
    tracks.forEach(track => {
      track.notes.forEach(note => {
        maxDuration = Math.max(maxDuration, note.start + note.duration);
      });
    });
    setDuration(Math.ceil(maxDuration));
  }, [tracks]);

  // Clear scheduled events
  const clearScheduledEvents = useCallback(() => {
    scheduledEventsRef.current.forEach(id => {
      Tone.Transport.clear(id);
    });
    scheduledEventsRef.current = [];
  }, []);

  // Schedule MIDI events
  const scheduleEvents = useCallback(() => {
    clearScheduledEvents();
    
    tracks.forEach((track, trackIndex) => {
      if (track.muted) return;
      
      const instrument = trackInstrumentsRef.current.get(trackIndex);
      if (!instrument) return;
      
      const trackVolume = track.volume / 127;
      
      track.notes.forEach(note => {
        const velocity = (note.velocity / 127) * trackVolume;
        const frequency = Tone.Frequency(note.note, 'midi').toFrequency();
        
        const eventId = Tone.Transport.schedule((time) => {
          if ('triggerAttackRelease' in instrument) {
            (instrument as any).triggerAttackRelease(
              frequency, 
              note.duration / 4, // Convert to Tone.js time
              time, 
              velocity
            );
          }
        }, note.start / 4); // Convert beat time to Tone.js time
        
        scheduledEventsRef.current.push(eventId);
      });
    });
  }, [tracks, clearScheduledEvents]);

  // Transport position update
  useEffect(() => {
    const updatePosition = () => {
      if (isPlaying) {
        const transportTime = Tone.Transport.seconds;
        const beatTime = (transportTime / 60) * bpm * 4; // Convert to beat time
        setCurrentTime(beatTime);
        
        // Loop handling
        if (loop && beatTime >= duration) {
          Tone.Transport.seconds = 0;
          setCurrentTime(0);
        } else if (!loop && beatTime >= duration) {
          handleStop();
        }
      }
    };
    
    const intervalId = setInterval(updatePosition, 50); // 20fps update
    return () => clearInterval(intervalId);
  }, [isPlaying, bpm, duration, loop]);

  // Playback controls
  const handlePlay = useCallback(async () => {
    await audioContextManager.ensureRunning();
    
    Tone.Transport.bpm.value = bpm;
    
    if (loop) {
      Tone.Transport.loopEnd = `${duration / 4}m`;
      Tone.Transport.loop = true;
    } else {
      Tone.Transport.loop = false;
    }
    
    scheduleEvents();
    Tone.Transport.start();
    setIsPlaying(true);
  }, [bpm, loop, duration, scheduleEvents]);

  const handlePause = useCallback(() => {
    Tone.Transport.pause();
    setIsPlaying(false);
  }, []);

  const handleStop = useCallback(() => {
    Tone.Transport.stop();
    Tone.Transport.seconds = 0;
    setCurrentTime(0);
    setIsPlaying(false);
    clearScheduledEvents();
  }, [clearScheduledEvents]);

  const handleSeek = useCallback((time: number) => {
    const transportTime = (time / 4 / bpm) * 60; // Convert beat time to seconds
    Tone.Transport.seconds = transportTime;
    setCurrentTime(time);
  }, [bpm]);

  // Export MIDI file
  const exportMidiFile = useCallback(() => {
    // Create MIDI file data structure
    const midiData = {
      ticksPerQuarter: 480,
      tracks: tracks.map((track) => ({
        name: track.name,
        channel: track.channel,
        events: track.notes.map(note => ({
          type: 'noteOn',
          time: Math.round(note.start * 480 / 4), // Convert to ticks
          note: note.note,
          velocity: note.velocity
        })).concat(
          track.notes.map(note => ({
            type: 'noteOff',
            time: Math.round((note.start + note.duration) * 480 / 4),
            note: note.note,
            velocity: 0
          }))
        ).sort((a, b) => a.time - b.time)
      }))
    };
    
    // Convert to MIDI file blob (simplified - would need full MIDI encoding)
    const midiBlob = new Blob([JSON.stringify(midiData, null, 2)], { 
      type: 'application/json' 
    });
    
    // Download
    const url = URL.createObjectURL(midiBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'composition.json'; // For now, export as JSON
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    if (onExport) {
      onExport();
    }
  }, [tracks, onExport]);

  // Track volume change
  const handleTrackVolumeChange = useCallback((trackIndex: number, volume: number) => {
    if (onTrackUpdate) {
      onTrackUpdate(trackIndex, { volume });
    }
  }, [onTrackUpdate]);

  // Track mute/solo with live playback update
  const handleTrackMute = useCallback((trackIndex: number) => {
    const track = tracks[trackIndex];
    const newMutedState = !track.muted;
    
    // Update track state
    if (onTrackUpdate) {
      onTrackUpdate(trackIndex, { muted: newMutedState });
    }
    
    // Update instrument volume in real-time without stopping playback
    const instrument = trackInstrumentsRef.current.get(trackIndex);
    if (instrument && 'volume' in instrument) {
      const targetVolume = newMutedState ? -Infinity : (track.volume / 127) * masterVolume;
      (instrument as any).volume.rampTo(targetVolume, 0.1);
    }
  }, [tracks, onTrackUpdate, masterVolume]);

  const handleTrackSolo = useCallback((trackIndex: number) => {
    const track = tracks[trackIndex];
    const newSoloState = !track.solo;
    
    if (onTrackUpdate) {
      onTrackUpdate(trackIndex, { solo: newSoloState });
    }
    
    // Update all track volumes based on solo state
    tracks.forEach((t, index) => {
      const instrument = trackInstrumentsRef.current.get(index);
      if (instrument && 'volume' in instrument) {
        let targetVolume;
        
        if (newSoloState && index === trackIndex) {
          // This track is being soloed
          targetVolume = (t.volume / 127) * masterVolume;
        } else if (tracks.some(tr => tr.solo) || newSoloState) {
          // Other tracks are soloed, or we're setting solo
          targetVolume = (index === trackIndex && newSoloState) ? (t.volume / 127) * masterVolume : -Infinity;
        } else {
          // No solo active
          targetVolume = t.muted ? -Infinity : (t.volume / 127) * masterVolume;
        }
        
        (instrument as any).volume.rampTo(targetVolume, 0.1);
      }
    });
  }, [tracks, onTrackUpdate, masterVolume]);

  // Time formatting
  const formatTime = useCallback((time: number) => {
    const measures = Math.floor(time / 16);
    const beats = Math.floor((time % 16) / 4);
    const sixteenths = Math.floor(time % 4);
    return `${measures + 1}.${beats + 1}.${sixteenths + 1}`;
  }, []);

  // Get default instrument based on track name
  const getDefaultInstrument = useCallback((trackName: string) => {
    const name = trackName.toLowerCase();
    if (name.includes('drum')) return 'drums';
    if (name.includes('bass')) return 'bass';
    if (name.includes('lead') || name.includes('melody')) return 'synth';
    if (name.includes('pad')) return 'pad';
    return 'synth';
  }, []);

  // Handle instrument change
  const handleInstrumentChange = useCallback((trackIndex: number, instrumentType: string) => {
    const oldInstrument = trackInstrumentsRef.current.get(trackIndex);
    if (oldInstrument) {
      oldInstrument.dispose();
    }

    let newInstrument: any;
    
    switch (instrumentType) {
      case 'mono':
        newInstrument = new Tone.MonoSynth({
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.01, decay: 0.3, sustain: 0.4, release: 0.8 }
        });
        break;
      case 'poly':
        newInstrument = new Tone.PolySynth();
        break;
      case 'fm':
        newInstrument = new Tone.FMSynth();
        break;
      case 'am':
        newInstrument = new Tone.AMSynth();
        break;
      case 'drums':
      case 'noise':
        newInstrument = new Tone.NoiseSynth({
          noise: { type: 'pink' },
          envelope: { attack: 0.001, decay: 0.1, sustain: 0, release: 0.1 }
        });
        break;
      case 'metal':
        newInstrument = new Tone.MetalSynth();
        break;
      case 'bass':
        newInstrument = new Tone.MonoSynth({
          oscillator: { type: 'square' },
          filter: { frequency: 400, rolloff: -24 },
          envelope: { attack: 0.01, decay: 0.2, sustain: 0.6, release: 0.8 }
        });
        break;
      case 'sub':
        newInstrument = new Tone.MonoSynth({
          oscillator: { type: 'sine' },
          filter: { frequency: 200, rolloff: -24 }
        });
        break;
      case 'pad':
        newInstrument = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sine' },
          envelope: { attack: 0.5, decay: 0.8, sustain: 0.6, release: 2 }
        });
        break;
      case 'pluck':
        newInstrument = new Tone.PluckSynth();
        break;
      default:
        newInstrument = new Tone.Synth();
    }

    newInstrument.connect(masterGainRef.current!);
    trackInstrumentsRef.current.set(trackIndex, newInstrument);
    
    // If playing, reschedule events
    if (isPlaying) {
      scheduleEvents();
    }
  }, [isPlaying, scheduleEvents]);

  return (
    <div className="midi-player bg-dnb-dark rounded-lg border border-dnb-primary/30 overflow-hidden">
      {/* Transport Controls */}
      <div className="p-4 border-b border-dnb-primary/20 bg-dnb-darker">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-dnb-primary orbitron">
            🎵 MIDI Sequencer
          </h2>
          <div className="flex items-center space-x-2 text-sm text-dnb-primary/70">
            <span>BPM: {bpm}</span>
            <span>|</span>
            <span>Time: {formatTime(currentTime)}</span>
            <span>|</span>
            <span>Duration: {formatTime(duration)}</span>
          </div>
        </div>
        
        {/* Playback Controls */}
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <button 
              onClick={isPlaying ? handlePause : handlePlay}
              className="dnb-button flex items-center space-x-2"
            >
              <span className="text-lg">
                {isPlaying ? '⏸️' : '▶️'}
              </span>
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            
            <button 
              onClick={handleStop}
              className="dnb-button-secondary flex items-center space-x-2"
            >
              <span className="text-lg">⏹️</span>
              <span>Stop</span>
            </button>
            
            <button
              onClick={() => setLoop(!loop)}
              className={`dnb-button-secondary transition-all duration-300 ${
                loop 
                  ? 'bg-dnb-accent text-dnb-darker border-dnb-accent shadow-lg shadow-dnb-accent/30' 
                  : 'bg-dnb-primary/10 text-dnb-primary/70 border-dnb-primary/30'
              }`}
            >
              <span className={loop ? 'animate-spin-slow' : ''}>
                🔄
              </span>
              <span className="ml-2 font-bold mononoki">
                Loop {loop ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>
          
          <div className="flex items-center space-x-4">
            {/* Master Volume */}
            <div className="flex items-center space-x-2">
              <span className="text-sm text-dnb-primary/70">Master:</span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={masterVolume}
                onChange={(e) => setMasterVolume(parseFloat(e.target.value))}
                className="dnb-slider w-20"
              />
              <span className="text-xs text-dnb-accent w-8">
                {Math.round(masterVolume * 100)}
              </span>
            </div>
            
            {/* Export Button */}
            <button 
              onClick={exportMidiFile}
              className="dnb-button-secondary text-sm"
            >
              💾 Export
            </button>
          </div>
        </div>
      </div>
      
      {/* Progress Bar */}
      <div className="p-4 border-b border-dnb-primary/20">
        <div className="relative">
          <div className="h-2 bg-dnb-darker rounded-full overflow-hidden">
            <div 
              className="h-full bg-gradient-to-r from-dnb-accent to-dnb-secondary transition-all duration-100"
              style={{ width: `${Math.min(100, (currentTime / duration) * 100)}%` }}
            />
          </div>
          <div 
            className="absolute top-0 w-1 h-2 bg-dnb-primary cursor-pointer"
            style={{ left: `${Math.min(100, (currentTime / duration) * 100)}%` }}
            onClick={(e) => {
              const rect = e.currentTarget.parentElement?.getBoundingClientRect();
              if (rect) {
                const clickX = e.clientX - rect.left;
                const percentage = clickX / rect.width;
                handleSeek(percentage * duration);
              }
            }}
          />
        </div>
        <div className="flex justify-between mt-2 text-xs text-dnb-primary/50">
          <span>{formatTime(0)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>
      
      {/* Track Mixer */}
      <div className="p-4">
        <h3 className="text-lg font-semibold mb-4 text-dnb-primary">Track Mixer</h3>
        <div className="space-y-3">
          {[...tracks].sort((a, b) => {
            // Use same sorting as MidiArrangeView2 for perfect alignment
            const getTrackTypeOrder = (trackName: string) => {
              const name = trackName.toLowerCase();
              if (name.includes('drum')) return 0; // DRUMS
              if (name.includes('bass')) return 1; // BASS
              if (name.includes('lead')) return 2; // LEAD
              if (name.includes('pad')) return 3; // PAD
              return 4; // FX
            };
            return getTrackTypeOrder(a.name) - getTrackTypeOrder(b.name);
          }).map((track, index) => {
            // Find original index for onTrackUpdate callback
            const originalIndex = tracks.findIndex(t => t === track);
            return (
              <div 
              key={`${track.name}-${track.channel}`}
              className="flex items-center justify-between p-3 bg-dnb-darker rounded-lg border border-dnb-primary/20"
            >
              {/* Track Info */}
              <div className="flex items-center space-x-3 min-w-0 flex-1">
                <div 
                  className="w-4 h-4 rounded-full border border-dnb-primary/30 pulse-glow"
                  style={{ backgroundColor: track.color }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center space-x-2">
                    <span className={`font-medium mononoki ${
                      track.muted ? 'text-dnb-primary/40 line-through' : 
                      track.solo ? 'text-dnb-accent font-bold' : 'text-dnb-primary'
                    }`}>
                      {track.name}
                    </span>
                    <span className="text-xs text-dnb-primary/50 mononoki">
                      ({track.notes.length} notes)
                    </span>
                  </div>
                  <div className="text-xs text-dnb-primary/60 mononoki mb-1">
                    Channel {track.channel}
                  </div>
                  
                  {/* VST Instrument Selector */}
                  <select 
                    className="text-xs bg-dnb-darker border border-dnb-primary/20 rounded px-2 py-1 text-dnb-primary mononoki"
                    defaultValue={getDefaultInstrument(track.name)}
                    onChange={(e) => handleInstrumentChange(originalIndex, e.target.value)}
                  >
                    <optgroup label="Synthesizers">
                      <option value="synth">Basic Synth</option>
                      <option value="mono">Mono Synth</option>
                      <option value="poly">Poly Synth</option>
                      <option value="fm">FM Synth</option>
                      <option value="am">AM Synth</option>
                    </optgroup>
                    <optgroup label="Drums & Percussion">
                      <option value="drums">Drum Kit</option>
                      <option value="noise">Noise Synth</option>
                      <option value="metal">Metal Synth</option>
                    </optgroup>
                    <optgroup label="Bass">
                      <option value="bass">Bass Synth</option>
                      <option value="sub">Sub Bass</option>
                    </optgroup>
                    <optgroup label="Pads & Strings">
                      <option value="pad">Pad Synth</option>
                      <option value="pluck">Pluck Synth</option>
                    </optgroup>
                  </select>
                </div>
              </div>
              
              {/* Track Controls */}
              <div className="flex items-center space-x-3">
                {/* Volume */}
                <div className="flex items-center space-x-2">
                  <span className="text-xs text-dnb-primary/70">Vol:</span>
                  <input
                    type="range"
                    min="0"
                    max="127"
                    value={track.volume}
                    onChange={(e) => handleTrackVolumeChange(originalIndex, parseInt(e.target.value))}
                    className="dnb-slider w-16"
                  />
                  <span className="text-xs text-dnb-accent w-8">
                    {Math.round((track.volume / 127) * 100)}
                  </span>
                </div>
                
                {/* Mute/Solo */}
                <button
                  onClick={() => handleTrackMute(index)}
                  className={`px-3 py-1 rounded text-xs font-bold transition-all duration-200 mononoki ${
                    track.muted 
                      ? 'bg-red-500 text-white shadow-lg shadow-red-500/30 pulse-glow' 
                      : 'bg-dnb-primary/20 text-dnb-primary hover:bg-dnb-primary/30 border border-dnb-primary/30'
                  }`}
                  title={track.muted ? 'Unmute Track' : 'Mute Track'}
                >
                  {track.muted ? '🔇' : '🔊'} M
                </button>
                
                <button
                  onClick={() => handleTrackSolo(index)}
                  className={`px-3 py-1 rounded text-xs font-bold transition-all duration-200 mononoki ${
                    track.solo 
                      ? 'bg-yellow-400 text-dnb-darker shadow-lg shadow-yellow-400/30 pulse-glow' 
                      : 'bg-dnb-primary/20 text-dnb-primary hover:bg-dnb-primary/30 border border-dnb-primary/30'
                  }`}
                  title={track.solo ? 'Unsolo Track' : 'Solo Track'}
                >
                  {track.solo ? '⭐' : '👤'} S
                </button>
              </div>
            </div>
            );
          })}
        </div>
        
        {/* Audio Context Warning */}
        {Tone.context.state !== 'running' && (
          <div className="mt-4 p-3 bg-yellow-500/20 border border-yellow-500/50 rounded-lg">
            <p className="text-yellow-200 text-sm">
              🔊 Click "Play" to start audio context. Audio playback requires user interaction.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}