import React, { useRef, useEffect, useState, useCallback } from 'react';
import * as Tone from 'tone';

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

interface PianoRollProps {
  tracks: MidiTrack[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  onTimeChange: (time: number) => void;
  onNoteSelect: (note: MidiNote | null) => void;
  onNoteEdit: (noteId: string, updates: Partial<MidiNote>) => void;
}

export function PianoRollVisualizer({ 
  tracks, 
  isPlaying, 
  currentTime, 
  duration,
  onTimeChange,
  onNoteSelect,
  onNoteEdit 
}: PianoRollProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [scrollX, setScrollX] = useState(0);
  const [scrollY, setScrollY] = useState(0);
  const [selectedNote, setSelectedNote] = useState<MidiNote | null>(null);
  
  // Canvas dimensions
  const canvasWidth = 1200;
  const canvasHeight = 600;
  const pianoWidth = 80;
  const trackHeight = 20;
  const noteHeight = 16;
  
  // MIDI note range (C2 to C7)
  const minNote = 36; // C2
  const maxNote = 96; // C7
  const noteRange = maxNote - minNote;
  
  // Colors
  const colors = {
    background: '#0a0a0a',
    grid: '#333333',
    piano: '#1a1a1a',
    whiteKey: '#f0f0f0',
    blackKey: '#333333',
    playhead: '#00ff88',
    measure: '#666666'
  };

  const trackColors = [
    '#ff4444', // Drums - Red
    '#4444ff', // Bass - Blue  
    '#44ff44', // Lead - Green
    '#ffff44', // Pads - Yellow
    '#ff44ff', // FX - Magenta
    '#44ffff', // Percussion - Cyan
    '#ff8844', // Vocals - Orange
    '#8844ff'  // Other - Purple
  ];

  // Get note name from MIDI number
  const getNoteLabel = useCallback((noteNum: number): string => {
    const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const octave = Math.floor(noteNum / 12) - 1;
    const noteName = noteNames[noteNum % 12];
    return `${noteName}${octave}`;
  }, []);

  // Convert time to pixel position
  const timeToPixel = useCallback((time: number): number => {
    return (time / duration) * (canvasWidth - pianoWidth) * zoom;
  }, [duration, zoom, canvasWidth, pianoWidth]);

  // Convert pixel to time
  const pixelToTime = useCallback((pixel: number): number => {
    return ((pixel + scrollX) / zoom / (canvasWidth - pianoWidth)) * duration;
  }, [scrollX, zoom, canvasWidth, pianoWidth, duration]);

  // Convert MIDI note to Y position
  const noteToY = useCallback((noteNum: number): number => {
    const relativeNote = noteNum - minNote;
    return canvasHeight - ((relativeNote / noteRange) * canvasHeight) - scrollY;
  }, [canvasHeight, noteRange, scrollY]);

  // Draw piano keys
  const drawPiano = useCallback((ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = colors.piano;
    ctx.fillRect(0, 0, pianoWidth, canvasHeight);
    
    // Draw white keys first
    for (let i = minNote; i <= maxNote; i++) {
      const noteInOctave = i % 12;
      const isBlackKey = [1, 3, 6, 8, 10].includes(noteInOctave);
      
      if (!isBlackKey) {
        const y = noteToY(i);
        ctx.fillStyle = colors.whiteKey;
        ctx.fillRect(0, y - noteHeight/2, pianoWidth - 1, noteHeight);
        ctx.strokeStyle = colors.grid;
        ctx.strokeRect(0, y - noteHeight/2, pianoWidth - 1, noteHeight);
        
        // Label octave C notes
        if (noteInOctave === 0) {
          ctx.fillStyle = '#000';
          ctx.font = '10px monospace';
          ctx.fillText(getNoteLabel(i), 5, y + 3);
        }
      }
    }
    
    // Draw black keys on top
    for (let i = minNote; i <= maxNote; i++) {
      const noteInOctave = i % 12;
      const isBlackKey = [1, 3, 6, 8, 10].includes(noteInOctave);
      
      if (isBlackKey) {
        const y = noteToY(i);
        ctx.fillStyle = colors.blackKey;
        ctx.fillRect(0, y - noteHeight/2, pianoWidth * 0.6, noteHeight);
      }
    }
  }, [colors, pianoWidth, canvasHeight, minNote, maxNote, noteToY, noteHeight, getNoteLabel]);

  // Draw grid
  const drawGrid = useCallback((ctx: CanvasRenderingContext2D) => {
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 0.5;
    
    // Horizontal lines (notes)
    for (let i = minNote; i <= maxNote; i++) {
      const y = noteToY(i);
      ctx.beginPath();
      ctx.moveTo(pianoWidth, y);
      ctx.lineTo(canvasWidth, y);
      ctx.stroke();
    }
    
    // Vertical lines (time grid)
    const beatsPerMeasure = 4;
    const measuresCount = Math.ceil(duration / 4); // Assume 4/4 time
    
    for (let measure = 0; measure <= measuresCount; measure++) {
      for (let beat = 0; beat < beatsPerMeasure; beat++) {
        const time = measure * 4 + beat;
        const x = pianoWidth + timeToPixel(time) - scrollX;
        
        if (x >= pianoWidth && x <= canvasWidth) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, canvasHeight);
          
          // Thicker line for measure starts
          ctx.lineWidth = beat === 0 ? 1 : 0.25;
          ctx.strokeStyle = beat === 0 ? colors.measure : colors.grid;
          ctx.stroke();
        }
      }
    }
  }, [colors, pianoWidth, canvasWidth, canvasHeight, minNote, maxNote, noteToY, duration, timeToPixel, scrollX]);

  // Draw MIDI notes
  const drawNotes = useCallback((ctx: CanvasRenderingContext2D) => {
    tracks.forEach((track, trackIndex) => {
      if (track.muted) return;
      
      const trackColor = trackColors[trackIndex % trackColors.length];
      
      track.notes.forEach((note) => {
        const x = pianoWidth + timeToPixel(note.start) - scrollX;
        const y = noteToY(note.note);
        const width = timeToPixel(note.duration);
        const height = noteHeight - 2;
        
        // Skip notes outside visible area
        if (x + width < pianoWidth || x > canvasWidth || y < -noteHeight || y > canvasHeight + noteHeight) {
          return;
        }
        
        // Note body
        const alpha = track.solo ? 1.0 : (track.volume / 127) * 0.8;
        ctx.fillStyle = selectedNote === note ? '#ffffff' : trackColor + Math.floor(alpha * 255).toString(16).padStart(2, '0');
        ctx.fillRect(x, y - height/2, Math.max(width, 2), height);
        
        // Note border
        ctx.strokeStyle = selectedNote === note ? '#00ff88' : trackColor;
        ctx.lineWidth = selectedNote === note ? 2 : 1;
        ctx.strokeRect(x, y - height/2, Math.max(width, 2), height);
        
        // Velocity indicator
        const velocityHeight = (note.velocity / 127) * height;
        ctx.fillStyle = trackColor + '44';
        ctx.fillRect(x, y - velocityHeight/2, Math.max(width, 2), velocityHeight);
      });
    });
  }, [tracks, trackColors, pianoWidth, timeToPixel, scrollX, noteToY, noteHeight, canvasWidth, canvasHeight, selectedNote]);

  // Draw playhead
  const drawPlayhead = useCallback((ctx: CanvasRenderingContext2D) => {
    const x = pianoWidth + timeToPixel(currentTime) - scrollX;
    
    if (x >= pianoWidth && x <= canvasWidth) {
      ctx.strokeStyle = colors.playhead;
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvasHeight);
      ctx.stroke();
      
      // Playhead triangle
      ctx.fillStyle = colors.playhead;
      ctx.beginPath();
      ctx.moveTo(x - 6, 0);
      ctx.lineTo(x + 6, 0);
      ctx.lineTo(x, 12);
      ctx.closePath();
      ctx.fill();
    }
  }, [currentTime, pianoWidth, timeToPixel, scrollX, canvasWidth, canvasHeight, colors.playhead]);

  // Main render function
  const render = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    
    // Clear canvas
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
    
    // Draw components in order
    drawGrid(ctx);
    drawNotes(ctx);
    drawPlayhead(ctx);
    drawPiano(ctx);
  }, [colors.background, canvasWidth, canvasHeight, drawGrid, drawNotes, drawPlayhead, drawPiano]);

  // Mouse event handlers
  const handleMouseDown = useCallback((event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    
    // Check if clicking on piano keys
    if (x < pianoWidth) {
      // Find clicked note
      for (let i = minNote; i <= maxNote; i++) {
        const noteY = noteToY(i);
        if (Math.abs(y - noteY) < noteHeight / 2) {
          // Play the note
          const frequency = Tone.Frequency(i, 'midi').toFrequency();
          const synth = new Tone.Synth().toDestination();
          synth.triggerAttackRelease(frequency, '8n');
          break;
        }
      }
      return;
    }
    
    // Check if clicking on timeline
    const clickTime = pixelToTime(x - pianoWidth);
    if (event.shiftKey) {
      // Seek to position
      onTimeChange(Math.max(0, Math.min(duration, clickTime)));
    } else {
      // Check for note selection
      let clickedNote: MidiNote | null = null;
      
      for (const track of tracks) {
        for (const note of track.notes) {
          const noteX = pianoWidth + timeToPixel(note.start) - scrollX;
          const noteY = noteToY(note.note);
          const noteWidth = timeToPixel(note.duration);
          
          if (x >= noteX && x <= noteX + noteWidth && 
              Math.abs(y - noteY) < noteHeight / 2) {
            clickedNote = note;
            break;
          }
        }
        if (clickedNote) break;
      }
      
      setSelectedNote(clickedNote);
      onNoteSelect(clickedNote);
    }
  }, [pianoWidth, minNote, maxNote, noteToY, noteHeight, pixelToTime, onTimeChange, duration, tracks, timeToPixel, scrollX, onNoteSelect]);

  // Zoom and pan controls
  const handleWheel = useCallback((event: React.WheelEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    
    if (event.ctrlKey || event.metaKey) {
      // Zoom
      const zoomFactor = event.deltaY > 0 ? 0.9 : 1.1;
      setZoom(prev => Math.max(0.1, Math.min(10, prev * zoomFactor)));
    } else if (event.shiftKey) {
      // Horizontal scroll
      setScrollX(prev => Math.max(0, prev + event.deltaY));
    } else {
      // Vertical scroll
      setScrollY(prev => Math.max(-canvasHeight/2, Math.min(canvasHeight/2, prev + event.deltaY)));
    }
  }, [canvasHeight]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        event.preventDefault();
        // Toggle play/pause (handled by parent component)
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Render on state changes
  useEffect(() => {
    render();
  }, [render, tracks, currentTime, zoom, scrollX, scrollY, selectedNote]);

  return (
    <div 
      ref={containerRef}
      className="piano-roll-container bg-dnb-darker border border-dnb-primary/30 rounded-lg overflow-hidden"
      style={{ width: canvasWidth, height: canvasHeight + 100 }}
    >
      {/* Timeline and controls */}
      <div className="bg-dnb-dark p-4 border-b border-dnb-primary/30">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-lg font-semibold text-dnb-primary">Piano Roll</h3>
          <div className="flex items-center space-x-4 text-sm">
            <div>
              <span className="text-dnb-primary/70">Time: </span>
              <span className="text-dnb-accent font-mono">
                {Math.floor(currentTime)}:{String(Math.floor((currentTime % 1) * 100)).padStart(2, '0')}
              </span>
            </div>
            <div>
              <span className="text-dnb-primary/70">Zoom: </span>
              <span className="text-dnb-accent">{Math.round(zoom * 100)}%</span>
            </div>
          </div>
        </div>
        
        {/* Zoom controls */}
        <div className="flex items-center space-x-2">
          <button 
            className="dnb-button-sm"
            onClick={() => setZoom(prev => Math.max(0.1, prev * 0.8))}
          >
            Zoom Out
          </button>
          <button 
            className="dnb-button-sm"
            onClick={() => setZoom(1)}
          >
            Reset Zoom
          </button>
          <button 
            className="dnb-button-sm"
            onClick={() => setZoom(prev => Math.min(10, prev * 1.25))}
          >
            Zoom In
          </button>
          
          <div className="flex-1"></div>
          
          <div className="text-xs text-dnb-primary/50">
            Shift+Click: Seek | Ctrl+Scroll: Zoom | Shift+Scroll: Pan
          </div>
        </div>
      </div>
      
      {/* Canvas */}
      <canvas
        ref={canvasRef}
        width={canvasWidth}
        height={canvasHeight}
        onMouseDown={handleMouseDown}
        onWheel={handleWheel}
        className="cursor-crosshair"
        style={{ display: 'block' }}
      />
      
      {/* Track info panel */}
      <div className="bg-dnb-dark p-2 border-t border-dnb-primary/30 max-h-20 overflow-y-auto">
        <div className="flex space-x-4 text-xs">
          {tracks.map((track, index) => (
            <div key={index} className="flex items-center space-x-2">
              <div 
                className="w-3 h-3 rounded"
                style={{ backgroundColor: trackColors[index % trackColors.length] }}
              />
              <span className={track.muted ? 'text-dnb-primary/40 line-through' : 'text-dnb-primary'}>
                {track.name}
              </span>
              <span className="text-dnb-primary/60">
                ({track.notes.length} notes)
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}