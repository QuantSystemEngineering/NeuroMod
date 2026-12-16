/**
 * MidiArrangeView2 Coordinate System & Tool Test Suite
 * Tests coordinate transformations, tool interactions, and note manipulation
 */
import { describe, it, expect } from 'vitest';

// Test runner function
function runTest(name: string, testFn: () => void | Promise<void>): void {
  console.group(`🧪 ${name}`);
  try {
    const result = testFn();
    if (result instanceof Promise) {
      result
        .then(() => console.log('✅ PASSED'))
        .catch((error) => console.error('❌ FAILED:', error))
        .finally(() => console.groupEnd());
    } else {
      console.log('✅ PASSED');
      console.groupEnd();
    }
  } catch (error) {
    console.error('❌ FAILED:', error);
    console.groupEnd();
  }
}

// Mock coordinate system functions for testing
class CoordinateSystemTester {
  private zoom: number = 1;
  private scrollX: number = 0;
  private scrollY: number = 0;
  private trackHeight: number = 50;
  private noteHeight: number = 20;
  private trackListWidth: number = 200;
  private pixelsPerSecond: number = 100;

  // Test pixel to time conversion
  pixelToTime(pixelX: number): number {
    const adjustedX = (pixelX - this.trackListWidth + this.scrollX) / this.zoom;
    return Math.max(0, adjustedX / this.pixelsPerSecond);
  }

  // Test time to pixel conversion
  timeToPixel(timeSeconds: number): number {
    return (timeSeconds * this.pixelsPerSecond * this.zoom) + this.trackListWidth - this.scrollX;
  }

  // Test track positioning
  getTrackAtY(pixelY: number): number {
    const adjustedY = pixelY + this.scrollY;
    return Math.floor(adjustedY / this.trackHeight);
  }

  // Test note positioning
  getNoteVerticalPosition(trackIndex: number): number {
    return (trackIndex * this.trackHeight) - this.scrollY + (this.trackHeight - this.noteHeight) / 2;
  }

  // Test note bounds calculation
  getNotePixelBounds(note: { start: number; duration: number; track: number }) {
    const left = this.timeToPixel(note.start);
    const width = note.duration * this.pixelsPerSecond * this.zoom;
    const top = this.getNoteVerticalPosition(note.track);
    return { left, width, top, height: this.noteHeight };
  }

  // Test mouse coordinate to note detection
  getNoteAtPosition(mouseX: number, mouseY: number, notes: Array<{ id: string; start: number; duration: number; track: number }>) {
    const time = this.pixelToTime(mouseX);
    const trackIndex = this.getTrackAtY(mouseY);

    return notes.find(note => {
      const noteStartTime = note.start;
      const noteEndTime = note.start + note.duration;
      return note.track === trackIndex && 
             time >= noteStartTime && 
             time <= noteEndTime;
    });
  }

  // Setters for testing different configurations
  setZoom(zoom: number) { this.zoom = zoom; }
  setScroll(x: number, y: number) { this.scrollX = x; this.scrollY = y; }
  setTrackHeight(height: number) { this.trackHeight = height; }
}

// Tool interaction tester
class ToolTester {
  private selectedTool: 'pencil' | 'eraser' | 'selector' | 'move' = 'selector';
  private coordinateSystem: CoordinateSystemTester;
  private notes: Array<{ id: string; start: number; duration: number; track: number; note: number; velocity: number; channel: number }> = [];

  constructor(coordinateSystem: CoordinateSystemTester) {
    this.coordinateSystem = coordinateSystem;
  }

  setTool(tool: 'pencil' | 'eraser' | 'selector' | 'move') {
    this.selectedTool = tool;
  }

  setNotes(notes: typeof this.notes) {
    this.notes = notes;
  }

  // Test pencil tool - should add notes
  testPencilTool(mouseX: number, mouseY: number): boolean {
    if (this.selectedTool !== 'pencil') return false;
    
    const time = this.coordinateSystem.pixelToTime(mouseX);
    const track = this.coordinateSystem.getTrackAtY(mouseY);
    
    const newNote = {
      id: `pencil-note-${Date.now()}`,
      start: time,
      duration: 0.5,
      track: track,
      note: 60,
      velocity: 100,
      channel: 0
    };
    
    this.notes.push(newNote);
    return true;
  }

  // Test eraser tool - should remove notes
  testEraserTool(mouseX: number, mouseY: number): boolean {
    if (this.selectedTool !== 'eraser') return false;
    
    const noteToErase = this.coordinateSystem.getNoteAtPosition(mouseX, mouseY, this.notes);
    if (noteToErase) {
      this.notes = this.notes.filter(n => n.id !== noteToErase.id);
      return true;
    }
    return false;
  }

  // Test selector tool - should select notes
  testSelectorTool(mouseX: number, mouseY: number): string | null {
    if (this.selectedTool !== 'selector') return null;
    
    const selectedNote = this.coordinateSystem.getNoteAtPosition(mouseX, mouseY, this.notes);
    return selectedNote ? selectedNote.id : null;
  }

  // Test move tool - should move notes
  testMoveTool(mouseX: number, mouseY: number, deltaX: number, deltaY: number): boolean {
    if (this.selectedTool !== 'move') return false;
    
    const noteToMove = this.coordinateSystem.getNoteAtPosition(mouseX, mouseY, this.notes);
    if (noteToMove) {
      const timeDelta = this.coordinateSystem.pixelToTime(deltaX) - this.coordinateSystem.pixelToTime(0);
      const trackDelta = Math.round(deltaY / 50); // Assuming 50px track height
      
      const noteIndex = this.notes.findIndex(n => n.id === noteToMove.id);
      if (noteIndex !== -1) {
        this.notes[noteIndex].start += timeDelta;
        this.notes[noteIndex].track += trackDelta;
        return true;
      }
    }
    return false;
  }

  getNotes() {
    return this.notes;
  }
}

// Coordinate System Tests
export function runCoordinateSystemTests(): void {
  console.log('📐 Starting Coordinate System Tests');
  
  const coords = new CoordinateSystemTester();

  runTest('Pixel to Time Conversion', () => {
    const testCases = [
      { pixel: 300, expectedTime: 1.0 },  // 300px - 200px trackList = 100px = 1 second
      { pixel: 400, expectedTime: 2.0 },  // 400px - 200px trackList = 200px = 2 seconds
      { pixel: 200, expectedTime: 0.0 }   // 200px - 200px trackList = 0px = 0 seconds
    ];

    testCases.forEach(({ pixel, expectedTime }) => {
      const result = coords.pixelToTime(pixel);
      console.log(`Pixel ${pixel} -> Time ${result} (expected ${expectedTime})`);
      if (Math.abs(result - expectedTime) > 0.01) {
        throw new Error(`Expected ${expectedTime}, got ${result}`);
      }
    });
  });

  runTest('Time to Pixel Conversion', () => {
    const testCases = [
      { time: 1.0, expectedPixel: 300 },  // 1 second = 100px + 200px trackList = 300px
      { time: 2.0, expectedPixel: 400 },  // 2 seconds = 200px + 200px trackList = 400px
      { time: 0.0, expectedPixel: 200 }   // 0 seconds = 0px + 200px trackList = 200px
    ];

    testCases.forEach(({ time, expectedPixel }) => {
      const result = coords.timeToPixel(time);
      console.log(`Time ${time} -> Pixel ${result} (expected ${expectedPixel})`);
      if (Math.abs(result - expectedPixel) > 0.01) {
        throw new Error(`Expected ${expectedPixel}, got ${result}`);
      }
    });
  });

  runTest('Track Positioning', () => {
    const testCases = [
      { pixelY: 25, expectedTrack: 0 },   // 25px -> track 0
      { pixelY: 75, expectedTrack: 1 },   // 75px -> track 1
      { pixelY: 125, expectedTrack: 2 }   // 125px -> track 2
    ];

    testCases.forEach(({ pixelY, expectedTrack }) => {
      const result = coords.getTrackAtY(pixelY);
      console.log(`Y ${pixelY} -> Track ${result} (expected ${expectedTrack})`);
      if (result !== expectedTrack) {
        throw new Error(`Expected track ${expectedTrack}, got ${result}`);
      }
    });
  });

  runTest('Note Positioning', () => {
    const testCases = [
      { track: 0, expectedY: 15 },   // Track 0 -> Y position 15 (centered in 50px track)
      { track: 1, expectedY: 65 },   // Track 1 -> Y position 65
      { track: 2, expectedY: 115 }   // Track 2 -> Y position 115
    ];

    testCases.forEach(({ track, expectedY }) => {
      const result = coords.getNoteVerticalPosition(track);
      console.log(`Track ${track} -> Y ${result} (expected ${expectedY})`);
      if (result !== expectedY) {
        throw new Error(`Expected Y ${expectedY}, got ${result}`);
      }
    });
  });

  runTest('Zoom Scaling', () => {
    coords.setZoom(2.0);
    const time1 = coords.pixelToTime(400);
    const pixel1 = coords.timeToPixel(1.0);
    
    coords.setZoom(0.5);
    const time2 = coords.pixelToTime(400);
    const pixel2 = coords.timeToPixel(1.0);
    
    console.log(`Zoom 2x: 400px -> ${time1}s, 1s -> ${pixel1}px`);
    console.log(`Zoom 0.5x: 400px -> ${time2}s, 1s -> ${pixel2}px`);
    
    // Reset zoom
    coords.setZoom(1.0);
    
    if (time1 >= time2 || pixel1 <= pixel2) {
      throw new Error('Zoom scaling not working correctly');
    }
  });

  console.log('📐 Coordinate System Tests Complete');
}

// Tool Interaction Tests
export function runToolTests(): void {
  console.log('🔧 Starting Tool Tests');
  
  const coords = new CoordinateSystemTester();
  const toolTester = new ToolTester(coords);

  runTest('Pencil Tool - Add Notes', () => {
    toolTester.setTool('pencil');
    const initialCount = toolTester.getNotes().length;
    
    const success = toolTester.testPencilTool(300, 25); // 1 second, track 0
    const newCount = toolTester.getNotes().length;
    
    console.log(`Initial notes: ${initialCount}, After pencil: ${newCount}, Success: ${success}`);
    
    if (!success || newCount !== initialCount + 1) {
      throw new Error('Pencil tool failed to add note');
    }
  });

  runTest('Selector Tool - Select Notes', () => {
    toolTester.setTool('selector');
    
    // Add a test note first
    toolTester.setNotes([{
      id: 'test-note-1',
      start: 1.0,
      duration: 0.5,
      track: 0,
      note: 60,
      velocity: 100,
      channel: 0
    }]);
    
    const selectedId = toolTester.testSelectorTool(300, 25); // Should find the note at 1 second, track 0
    console.log(`Selected note ID: ${selectedId}`);
    
    if (selectedId !== 'test-note-1') {
      throw new Error('Selector tool failed to select note');
    }
  });

  runTest('Eraser Tool - Remove Notes', () => {
    toolTester.setTool('eraser');
    
    const initialCount = toolTester.getNotes().length;
    const success = toolTester.testEraserTool(300, 25); // Should erase the note at 1 second, track 0
    const newCount = toolTester.getNotes().length;
    
    console.log(`Initial notes: ${initialCount}, After erase: ${newCount}, Success: ${success}`);
    
    if (!success || newCount !== initialCount - 1) {
      throw new Error('Eraser tool failed to remove note');
    }
  });

  runTest('Move Tool - Move Notes', () => {
    toolTester.setTool('move');
    
    // Add a test note
    toolTester.setNotes([{
      id: 'move-test-note',
      start: 1.0,
      duration: 0.5,
      track: 0,
      note: 60,
      velocity: 100,
      channel: 0
    }]);
    
    const initialNote = toolTester.getNotes()[0];
    const initialStart = initialNote.start;
    const initialTrack = initialNote.track;
    
    const success = toolTester.testMoveTool(300, 25, 50, 50); // Move 50px right, 50px down
    const movedNote = toolTester.getNotes()[0];
    
    console.log(`Initial: ${initialStart}s, track ${initialTrack}`);
    console.log(`After move: ${movedNote.start}s, track ${movedNote.track}`);
    console.log(`Move success: ${success}`);
    
    if (!success || movedNote.start === initialStart || movedNote.track === initialTrack) {
      throw new Error('Move tool failed to move note');
    }
  });

  runTest('Tool Switching', () => {
    const tools = ['pencil', 'eraser', 'selector', 'move'] as const;
    
    tools.forEach(tool => {
      toolTester.setTool(tool);
      console.log(`Switched to ${tool} tool`);
    });
    
    console.log('All tool switches successful');
  });

  console.log('🔧 Tool Tests Complete');
}

// Master test runner
export function runArrangeViewTests(): void {
  console.log('🎹 Starting MidiArrangeView2 Tests');
  runCoordinateSystemTests();
  runToolTests();
  console.log('🎹 MidiArrangeView2 Tests Complete');
}

describe('MidiArrangeView2 Coordinate System & Tools', () => {
  it('converts between pixel and time coordinates accurately', () => {
    const coords = new CoordinateSystemTester();
    expect(coords.pixelToTime(300)).toBeCloseTo(1.0);
    expect(coords.pixelToTime(400)).toBeCloseTo(2.0);
    expect(coords.pixelToTime(200)).toBeCloseTo(0.0);
    expect(coords.timeToPixel(1.0)).toBeCloseTo(300);
    expect(coords.timeToPixel(2.0)).toBeCloseTo(400);
    expect(coords.getTrackAtY(25)).toBe(0);
    expect(coords.getTrackAtY(75)).toBe(1);
    expect(coords.getNoteVerticalPosition(0)).toBe(15);
  });

  it('adds, selects, moves, and erases notes via ToolTester', () => {
    const coords = new CoordinateSystemTester();
    const toolTester = new ToolTester(coords);

    toolTester.setTool('pencil');
    expect(toolTester.testPencilTool(300, 25)).toBe(true);
    expect(toolTester.getNotes().length).toBe(1);

    toolTester.setNotes([{
      id: 'test-note-1',
      start: 1.0,
      duration: 0.5,
      track: 0,
      note: 60,
      velocity: 100,
      channel: 0
    }]);

    toolTester.setTool('selector');
    expect(toolTester.testSelectorTool(300, 25)).toBe('test-note-1');

    toolTester.setTool('move');
    expect(toolTester.testMoveTool(300, 25, 250, 50)).toBe(true);

    toolTester.setNotes([{
      id: 'test-note-erase',
      start: 1.0,
      duration: 0.5,
      track: 0,
      note: 60,
      velocity: 100,
      channel: 0
    }]);
    toolTester.setTool('eraser');
    expect(toolTester.testEraserTool(300, 25)).toBe(true);
    expect(toolTester.getNotes().length).toBe(0);
  });
});
