import React, { useRef, useEffect, useState } from 'react'

interface PatternVisualizationProps {
  pattern: any
  selectedTrack: string
  isPlaying: boolean
}

export default function PatternVisualization({ pattern, selectedTrack, isPlaying }: PatternVisualizationProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [playheadPosition, setPlayheadPosition] = useState(0)

  // Mock pattern data
  const mockPattern = {
    drums: {
      kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
      hihat: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0]
    },
    bass: [60, 0, 0, 60, 0, 62, 0, 0, 60, 0, 0, 60, 0, 58, 0, 0],
    melody: [72, 0, 74, 0, 76, 0, 0, 0, 74, 0, 72, 0, 0, 0, 0, 0],
    harmony: [64, 0, 0, 0, 67, 0, 0, 0, 71, 0, 0, 0, 67, 0, 0, 0]
  }

  const currentPattern = pattern || mockPattern

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // Set canvas size
    canvas.width = canvas.offsetWidth * window.devicePixelRatio
    canvas.height = canvas.offsetHeight * window.devicePixelRatio
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio)

    // Clear canvas
    ctx.fillStyle = '#0a0a0a'
    ctx.fillRect(0, 0, canvas.offsetWidth, canvas.offsetHeight)

    // Draw grid
    drawGrid(ctx, canvas.offsetWidth, canvas.offsetHeight)

    // Draw pattern based on selected track
    if (selectedTrack === 'drums') {
      drawDrumPattern(ctx, currentPattern.drums, canvas.offsetWidth, canvas.offsetHeight)
    } else {
      drawMelodicPattern(ctx, currentPattern[selectedTrack], canvas.offsetWidth, canvas.offsetHeight, selectedTrack)
    }

    // Draw playhead
    if (isPlaying) {
      drawPlayhead(ctx, playheadPosition, canvas.offsetWidth, canvas.offsetHeight)
    }
  }, [currentPattern, selectedTrack, isPlaying, playheadPosition])

  // Animate playhead
  useEffect(() => {
    if (!isPlaying) return

    const interval = setInterval(() => {
      setPlayheadPosition(prev => (prev + 1) % 16)
    }, 150) // Roughly 140 BPM

    return () => clearInterval(interval)
  }, [isPlaying])

  const drawGrid = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    const steps = 16
    const stepWidth = width / steps

    ctx.strokeStyle = 'rgba(0, 255, 136, 0.1)'
    ctx.lineWidth = 1

    // Vertical lines
    for (let i = 0; i <= steps; i++) {
      ctx.beginPath()
      ctx.moveTo(i * stepWidth, 0)
      ctx.lineTo(i * stepWidth, height)
      ctx.stroke()
    }

    // Horizontal lines
    const tracks = selectedTrack === 'drums' ? 3 : 8
    const trackHeight = height / tracks
    
    for (let i = 0; i <= tracks; i++) {
      ctx.beginPath()
      ctx.moveTo(0, i * trackHeight)
      ctx.lineTo(width, i * trackHeight)
      ctx.stroke()
    }

    // Emphasize beat boundaries
    ctx.strokeStyle = 'rgba(0, 255, 136, 0.3)'
    ctx.lineWidth = 2
    for (let i = 0; i <= steps; i += 4) {
      ctx.beginPath()
      ctx.moveTo(i * stepWidth, 0)
      ctx.lineTo(i * stepWidth, height)
      ctx.stroke()
    }
  }

  const drawDrumPattern = (ctx: CanvasRenderingContext2D, drums: any, width: number, height: number) => {
    const steps = 16
    const stepWidth = width / steps
    const trackHeight = height / 3
    
    const drumTracks = ['kick', 'snare', 'hihat']
    const colors = ['#ff4444', '#44ff44', '#ffff44']

    drumTracks.forEach((drum, trackIndex) => {
      const pattern = drums[drum] || []
      ctx.fillStyle = colors[trackIndex]
      
      pattern.forEach((hit: number, stepIndex: number) => {
        if (hit) {
          const x = stepIndex * stepWidth + 2
          const y = trackIndex * trackHeight + 2
          const w = stepWidth - 4
          const h = trackHeight - 4
          
          ctx.fillRect(x, y, w, h)
          
          // Add glow effect
          ctx.shadowColor = colors[trackIndex]
          ctx.shadowBlur = 10
          ctx.fillRect(x, y, w, h)
          ctx.shadowBlur = 0
        }
      })
    })
  }

  const drawMelodicPattern = (ctx: CanvasRenderingContext2D, notes: number[], width: number, height: number, track: string) => {
    const steps = 16
    const stepWidth = width / steps
    const noteRange = 24 // 2 octaves
    const noteHeight = height / noteRange
    
    const colors = {
      bass: '#0088ff',
      melody: '#00ff88',
      harmony: '#ff0088'
    }
    
    ctx.fillStyle = colors[track as keyof typeof colors] || '#ffffff'
    
    notes.forEach((note, stepIndex) => {
      if (note > 0) {
        const x = stepIndex * stepWidth + 2
        const y = height - ((note - 48) * noteHeight) - noteHeight + 2 // C3 as reference
        const w = stepWidth - 4
        const h = noteHeight - 4
        
        ctx.fillRect(x, y, w, h)
        
        // Add glow effect
        ctx.shadowColor = colors[track as keyof typeof colors] || '#ffffff'
        ctx.shadowBlur = 8
        ctx.fillRect(x, y, w, h)
        ctx.shadowBlur = 0
      }
    })
  }

  const drawPlayhead = (ctx: CanvasRenderingContext2D, position: number, width: number, height: number) => {
    const stepWidth = width / 16
    const x = position * stepWidth
    
    ctx.strokeStyle = '#00ff88'
    ctx.lineWidth = 3
    ctx.shadowColor = '#00ff88'
    ctx.shadowBlur = 10
    
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
    
    ctx.shadowBlur = 0
  }

  const handleCanvasClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return

    const rect = canvas.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    
    const step = Math.floor(x / (canvas.offsetWidth / 16))
    
    // Handle click to toggle pattern elements
    console.log(`Clicked step ${step} at position ${x}, ${y}`)
  }

  return (
    <div className="relative bg-dnb-darker rounded-lg p-4 min-h-64">
      <canvas
        ref={canvasRef}
        className="w-full h-64 cursor-pointer"
        onClick={handleCanvasClick}
      />
      
      {/* Pattern Info Overlay */}
      <div className="absolute top-2 left-2 text-xs text-dnb-primary/60">
        <div>Track: {selectedTrack}</div>
        <div>16 Steps • 4/4 Time</div>
        {isPlaying && <div>Playing • Step {playheadPosition + 1}</div>}
      </div>
      
      {/* Step Numbers */}
      <div className="flex justify-between text-xs text-dnb-primary/40 mt-2">
        {Array.from({ length: 16 }, (_, i) => (
          <span key={i} className="w-8 text-center">{i + 1}</span>
        ))}
      </div>
    </div>
  )
}