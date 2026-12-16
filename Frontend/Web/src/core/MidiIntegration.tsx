/**
 * RAIDEN ALIEN DNB DAW - Component Integration System
 * Manages real-time synchronization between Piano Roll, Arrange View, and Sequencer
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { midiEngine, MidiEvent, TransportState } from './MidiEngine';

// ============================================================================
// INTEGRATION CONTEXT
// ============================================================================

interface MidiIntegrationContextType {
  // Shared state
  selectedNotes: Set<string>;
  selectedTracks: Set<string>;
  focusedComponent: 'piano-roll' | 'arrange-view' | 'sequencer' | null;
  viewSyncEnabled: boolean;
  
  // Shared actions
  selectNote: (noteId: string, trackId: string, exclusive?: boolean) => void;
  selectTrack: (trackId: string, exclusive?: boolean) => void;
  selectMultipleNotes: (noteIds: string[], trackId: string) => void;
  clearSelection: () => void;
  
  setFocusedComponent: (component: 'piano-roll' | 'arrange-view' | 'sequencer' | null) => void;
  setViewSync: (enabled: boolean) => void;
  
  // MIDI operations
  updateNotes: (noteUpdates: Map<string, Partial<any>>) => void;
  deleteNotes: (noteIds: Set<string>) => void;
  
  // Cross-component actions
  focusOnTime: (time: number) => void;
  focusOnNote: (noteId: string, trackId: string) => void;
  focusOnTrack: (trackId: string) => void;
  
  // Recording state
  isRecording: boolean;
  recordingTrack: string | null;
  
  // Playback state
  transportState: TransportState;
  
  // Component visibility
  showPianoRoll: boolean;
  showArrangeView: boolean;
  showSequencer: boolean;
  
  setShowPianoRoll: (show: boolean) => void;
  setShowArrangeView: (show: boolean) => void;
  setShowSequencer: (show: boolean) => void;
}

const MidiIntegrationContext = createContext<MidiIntegrationContextType | null>(null);

// ============================================================================
// INTEGRATION PROVIDER
// ============================================================================

interface MidiIntegrationProviderProps {
  children: React.ReactNode;
}

export function MidiIntegrationProvider({ children }: MidiIntegrationProviderProps) {
  // Selection state
  const [selectedNotes, setSelectedNotes] = useState<Set<string>>(new Set());
  const [selectedTracks, setSelectedTracks] = useState<Set<string>>(new Set());
  const [focusedComponent, setFocusedComponent] = useState<'piano-roll' | 'arrange-view' | 'sequencer' | null>(null);
  const [viewSyncEnabled, setViewSyncEnabled] = useState(true);
  
  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTrack, setRecordingTrack] = useState<string | null>(null);
  
  // Transport state
  const [transportState, setTransportState] = useState<TransportState>(midiEngine.getTransportState());
  
  // Component visibility
  const [showPianoRoll, setShowPianoRoll] = useState(false);
  const [showArrangeView, setShowArrangeView] = useState(false);
  const [showSequencer, setShowSequencer] = useState(false);

  // ============================================================================
  // MIDI ENGINE EVENT LISTENERS
  // ============================================================================

  useEffect(() => {
    const subscriptions: (() => void)[] = [];

    // Listen to transport changes
    subscriptions.push(
      midiEngine.subscribe('transport-change', (event: MidiEvent) => {
        setTransportState(event.data);
      })
    );

    // Listen to recording changes
    subscriptions.push(
      midiEngine.subscribe('recording-change', (event: MidiEvent) => {
        setIsRecording(event.data.isRecording);
        setRecordingTrack(event.data.trackId || null);
      })
    );

    // Listen to selection changes from components
    subscriptions.push(
      midiEngine.subscribe('selection-change', (event: MidiEvent) => {
        if (event.source !== 'integration-provider') {
          if (event.data.noteIds) {
            setSelectedNotes(new Set(event.data.noteIds));
          }
          if (event.data.trackIds) {
            setSelectedTracks(new Set(event.data.trackIds));
          }
        }
      })
    );

    return () => {
      subscriptions.forEach(unsubscribe => unsubscribe());
    };
  }, []);

  // ============================================================================
  // SELECTION ACTIONS
  // ============================================================================

  const selectNote = useCallback((noteId: string, trackId: string, exclusive = false) => {
    setSelectedNotes(prev => {
      const newSelection = exclusive ? new Set([noteId]) : new Set([...prev, noteId]);
      
      // Emit selection change event
      midiEngine.emit('selection-change', {
        noteIds: Array.from(newSelection),
        trackIds: [trackId],
        type: 'note-selection'
      }, 'integration-provider');
      
      return newSelection;
    });
    
    // Auto-select the track if not already selected
    if (!selectedTracks.has(trackId)) {
      selectTrack(trackId);
    }
  }, [selectedTracks]);

  const selectTrack = useCallback((trackId: string, exclusive = false) => {
    setSelectedTracks(prev => {
      const newSelection = exclusive ? new Set([trackId]) : new Set([...prev, trackId]);
      
      // Emit selection change event
      midiEngine.emit('selection-change', {
        trackIds: Array.from(newSelection),
        type: 'track-selection'
      }, 'integration-provider');
      
      return newSelection;
    });
  }, []);

  const selectMultipleNotes = useCallback((noteIds: string[], trackId: string) => {
    setSelectedNotes(new Set(noteIds));
    
    // Emit selection change event
    midiEngine.emit('selection-change', {
      noteIds,
      trackIds: [trackId],
      type: 'multi-note-selection'
    }, 'integration-provider');
    
    // Auto-select the track
    if (!selectedTracks.has(trackId)) {
      selectTrack(trackId);
    }
  }, [selectedTracks, selectTrack]);

  const clearSelection = useCallback(() => {
    setSelectedNotes(new Set());
    setSelectedTracks(new Set());
    
    // Emit selection change event
    midiEngine.emit('selection-change', {
      noteIds: [],
      trackIds: [],
      type: 'clear-selection'
    }, 'integration-provider');
  }, []);

  // ============================================================================
  // CROSS-COMPONENT FOCUS ACTIONS
  // ============================================================================

  const focusOnTime = useCallback((time: number) => {
    if (viewSyncEnabled) {
      // Set playhead position
      midiEngine.setTime(time);
      
      // Emit focus event for all components to sync their views
      midiEngine.emit('focus-change', {
        type: 'time-focus',
        time,
        source: focusedComponent
      }, 'integration-provider');
    }
  }, [viewSyncEnabled, focusedComponent]);

  const focusOnNote = useCallback((noteId: string, trackId: string) => {
    if (viewSyncEnabled) {
      // Select the note
      selectNote(noteId, trackId, true);
      
      // Find the note to get its position
      const track = midiEngine.getTrack(trackId);
      const note = track?.notes.find(n => n.id === noteId);
      
      if (note) {
        // Focus on the note's time position
        focusOnTime(note.start);
        
        // Emit focus event
        midiEngine.emit('focus-change', {
          type: 'note-focus',
          noteId,
          trackId,
          time: note.start,
          note: note.note,
          source: focusedComponent
        }, 'integration-provider');
      }
    }
  }, [viewSyncEnabled, focusedComponent, selectNote]);

  const focusOnTrack = useCallback((trackId: string) => {
    if (viewSyncEnabled) {
      // Select the track
      selectTrack(trackId, true);
      
      // Emit focus event
      midiEngine.emit('focus-change', {
        type: 'track-focus',
        trackId,
        source: focusedComponent
      }, 'integration-provider');
    }
  }, [viewSyncEnabled, focusedComponent, selectTrack]);

  // ============================================================================
  // COMPONENT VISIBILITY ACTIONS
  // ============================================================================

  const handleSetShowPianoRoll = useCallback((show: boolean) => {
    setShowPianoRoll(show);
    if (show) {
      setFocusedComponent('piano-roll');
    }
  }, []);

  const handleSetShowArrangeView = useCallback((show: boolean) => {
    setShowArrangeView(show);
    if (show) {
      setFocusedComponent('arrange-view');
    }
  }, []);

  const handleSetShowSequencer = useCallback((show: boolean) => {
    setShowSequencer(show);
    if (show) {
      setFocusedComponent('sequencer');
    }
  }, []);

  // ============================================================================
  // MIDI OPERATIONS
  // ============================================================================

  const updateNotes = useCallback((noteUpdates: Map<string, Partial<any>>) => {
    console.log('[MidiIntegration] updateNotes called with', noteUpdates.size, 'note updates');
    
    // Find tracks and update notes
    const tracks = midiEngine.getTracks();
    noteUpdates.forEach((updates, noteId) => {
      for (const track of tracks) {
        const note = track.notes.find(n => n.id === noteId);
        if (note) {
          console.log('[MidiIntegration] Updating note', noteId, 'in track', track.id, 'with updates:', updates);
          midiEngine.updateNote(track.id, noteId, updates);
          break;
        }
      }
    });
  }, []);

  const deleteNotes = useCallback((noteIds: Set<string>) => {
    console.log('[MidiIntegration] deleteNotes called with', noteIds.size, 'note IDs');
    
    // Find tracks and delete notes
    const tracks = midiEngine.getTracks();
    noteIds.forEach(noteId => {
      for (const track of tracks) {
        const note = track.notes.find(n => n.id === noteId);
        if (note) {
          console.log('[MidiIntegration] Deleting note', noteId, 'from track', track.id);
          midiEngine.removeNote(track.id, noteId);
          break;
        }
      }
    });

    // Clear selection of deleted notes
    setSelectedNotes(prev => {
      const newSelection = new Set(prev);
      noteIds.forEach(id => newSelection.delete(id));
      return newSelection;
    });
  }, []);

  // ============================================================================
  // CONTEXT VALUE
  // ============================================================================

  const contextValue = useMemo<MidiIntegrationContextType>(() => ({
    selectedNotes,
    selectedTracks,
    focusedComponent,
    viewSyncEnabled,
    selectNote,
    selectTrack,
    selectMultipleNotes,
    clearSelection,
    setFocusedComponent,
    setViewSync: setViewSyncEnabled,
    focusOnTime,
    focusOnNote,
    focusOnTrack,
    updateNotes,
    deleteNotes,
    isRecording,
    recordingTrack,
    transportState,
    showPianoRoll,
    showArrangeView,
    showSequencer,
    setShowPianoRoll: handleSetShowPianoRoll,
    setShowArrangeView: handleSetShowArrangeView,
    setShowSequencer: handleSetShowSequencer
  }), [
    selectedNotes,
    selectedTracks,
    focusedComponent,
    viewSyncEnabled,
    selectNote,
    selectTrack,
    selectMultipleNotes,
    clearSelection,
    focusOnTime,
    focusOnNote,
    focusOnTrack,
    updateNotes,
    deleteNotes,
    isRecording,
    recordingTrack,
    transportState,
    showPianoRoll,
    showArrangeView,
    showSequencer,
    handleSetShowPianoRoll,
    handleSetShowArrangeView,
    handleSetShowSequencer
  ]);

  return (
    <MidiIntegrationContext.Provider value={contextValue}>
      {children}
    </MidiIntegrationContext.Provider>
  );
}

// ============================================================================
// INTEGRATION HOOKS
// ============================================================================

export function useMidiIntegration(): MidiIntegrationContextType {
  const context = useContext(MidiIntegrationContext);
  if (!context) {
    throw new Error('useMidiIntegration must be used within a MidiIntegrationProvider');
  }
  return context;
}

// ============================================================================
// COMPONENT-SPECIFIC HOOKS
// ============================================================================

// Hook for Piano Roll components
export function usePianoRollIntegration() {
  const integration = useMidiIntegration();
  
  useEffect(() => {
    if (integration.showPianoRoll) {
      integration.setFocusedComponent('piano-roll');
    }
  }, [integration]);

  // Listen for focus events from other components
  useEffect(() => {
    const unsubscribe = midiEngine.subscribe('focus-change', (event: MidiEvent) => {
      if (event.source !== 'piano-roll' && integration.showPianoRoll) {
        // Handle focus changes from other components
        if (event.data.type === 'time-focus') {
          // Piano roll should scroll to show the focused time
        } else if (event.data.type === 'note-focus') {
          // Piano roll should scroll to show the focused note
        }
      }
    });

    return unsubscribe;
  }, [integration.showPianoRoll]);

  return {
    ...integration,
    component: 'piano-roll' as const,
    isActive: integration.focusedComponent === 'piano-roll'
  };
}

// Hook for Arrange View components  
export function useArrangeViewIntegration() {
  const integration = useMidiIntegration();
  
  useEffect(() => {
    if (integration.showArrangeView) {
      integration.setFocusedComponent('arrange-view');
    }
  }, [integration]);

  // Listen for focus events from other components
  useEffect(() => {
    const unsubscribe = midiEngine.subscribe('focus-change', (event: MidiEvent) => {
      if (event.source !== 'arrange-view' && integration.showArrangeView) {
        // Handle focus changes from other components
        if (event.data.type === 'time-focus') {
          // Arrange view should scroll to show the focused time
        } else if (event.data.type === 'track-focus') {
          // Arrange view should scroll to show the focused track
        }
      }
    });

    return unsubscribe;
  }, [integration.showArrangeView]);

  return {
    ...integration,
    component: 'arrange-view' as const,
    isActive: integration.focusedComponent === 'arrange-view'
  };
}

// Hook for Sequencer components
export function useSequencerIntegration() {
  const integration = useMidiIntegration();
  
  useEffect(() => {
    if (integration.showSequencer) {
      integration.setFocusedComponent('sequencer');
    }
  }, [integration]);

  return {
    ...integration,
    component: 'sequencer' as const,
    isActive: integration.focusedComponent === 'sequencer'
  };
}

// ============================================================================
// COMPONENT SYNCHRONIZATION UTILITIES
// ============================================================================

export class ComponentSync {
  static syncViewports(components: ('piano-roll' | 'arrange-view')[], time: number, zoom?: number) {
    // Sync multiple component viewports to show the same time range
    midiEngine.emit('viewport-sync', {
      components,
      time,
      zoom
    }, 'component-sync');
  }

  static syncSelections(sourceComponent: string, targetComponents: string[], selection: {
    noteIds?: string[];
    trackIds?: string[];
  }) {
    // Sync selections between components
    midiEngine.emit('selection-sync', {
      source: sourceComponent,
      targets: targetComponents,
      selection
    }, 'component-sync');
  }

  static broadcastAction(action: string, data: any, excludeComponents?: string[]) {
    // Broadcast an action to all components except excluded ones
    midiEngine.emit('broadcast-action', {
      action,
      data,
      exclude: excludeComponents || []
    }, 'component-sync');
  }
}

// ============================================================================
// REAL-TIME MIDI ROUTING UTILITIES
// ============================================================================

export class MidiRouter {
  static routeToTrack(inputChannel: number, trackId: string) {
    const track = midiEngine.getTrack(trackId);
    if (track) {
      midiEngine.setMidiRouting(inputChannel, [track.midiInputChannel || track.channel]);
    }
  }

  static createBus(_name: string, inputChannels: number[], outputChannels: number[]) {
    // Create a MIDI bus for routing multiple inputs to multiple outputs
    inputChannels.forEach(input => {
      midiEngine.setMidiRouting(input, outputChannels);
    });
  }

  static setupDNBRouting() {
    // Setup typical DNB routing: Drums->1, Bass->2, Lead->3, Pads->4, FX->5-8
    this.routeToTrack(10, 'drums');  // Standard MIDI channel 10 for drums
    this.routeToTrack(1, 'bass');
    this.routeToTrack(2, 'lead');
    this.routeToTrack(3, 'pads');
  }
}

export { midiEngine };