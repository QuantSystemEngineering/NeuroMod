import { describe, it, expect, beforeEach } from 'vitest';
import { ProjectManagerService } from '../services/ProjectManagerService';
import { SimpleMidiParser } from '../services/SimpleMidiParser';
import { MidiTrack } from '../core/MidiEngine';

describe('Project & Template Management & MIDI Parser Suite', () => {
  let projectService: ProjectManagerService;

  beforeEach(() => {
    projectService = ProjectManagerService.getInstance();
  });

  it('serializes and deserializes a project losslessly', () => {
    const mockTracks: MidiTrack[] = [
      {
        id: 't_kick',
        name: 'Punchy Kick',
        channel: 10,
        color: '#ff0000',
        volume: 0.9,
        pan: 0,
        muted: false,
        solo: false,
        notes: [
          { id: 'n1', note: 36, velocity: 110, start: 0, duration: 0.5, track: 0, channel: 10 },
          { id: 'n2', note: 36, velocity: 105, start: 4, duration: 0.5, track: 0, channel: 10 }
        ]
      },
      {
        id: 't_sub',
        name: 'Sub 808',
        channel: 1,
        color: '#00ff00',
        volume: 1.0,
        pan: 0,
        muted: false,
        solo: false,
        notes: [
          { id: 'n3', note: 24, velocity: 120, start: 0, duration: 4.0, track: 1, channel: 1 }
        ]
      }
    ];

    const project = projectService.serializeProject({
      name: 'Test Project Neuro',
      bpm: 174,
      key: 5,
      genre: 'neurofunk',
      tracks: mockTracks
    });

    expect(project.schemaVersion).toBe('2.0.0');
    expect(project.meta.name).toBe('Test Project Neuro');
    expect(project.meta.bpm).toBe(174);
    expect(project.meta.notesCount).toBe(3);
    expect(project.tracks.length).toBe(2);

    const jsonStr = JSON.stringify(project);
    const parsed = projectService.parseProjectJson(jsonStr);

    expect(parsed.meta.name).toBe('Test Project Neuro');
    expect(parsed.tracks[0].notes.length).toBe(2);
    expect(parsed.tracks[1].notes[0].note).toBe(24);
  });

  it('provides factory DNB starter templates', () => {
    const templates = projectService.getFactoryTemplates();
    expect(templates.length).toBeGreaterThanOrEqual(3);

    const neuroTpl = templates.find(t => t.genre === 'neurofunk');
    expect(neuroTpl).toBeDefined();
    expect(neuroTpl?.bpm).toBe(174);
    expect(neuroTpl?.project.tracks.length).toBe(8);

    const liquidTpl = templates.find(t => t.genre === 'liquid-dnb');
    expect(liquidTpl).toBeDefined();
    expect(liquidTpl?.bpm).toBe(175);
  });

  it('handles SimpleMidiParser header detection and validation', () => {
    // Construct a minimal valid MIDI header: "MThd", length=6, format=1, nTracks=1, division=480
    const buffer = new ArrayBuffer(22);
    const view = new DataView(buffer);
    // "MThd"
    view.setUint8(0, 0x4D); view.setUint8(1, 0x54); view.setUint8(2, 0x68); view.setUint8(3, 0x64);
    view.setUint32(4, 6);
    view.setUint16(8, 1); // format 1
    view.setUint16(10, 1); // 1 track
    view.setUint16(12, 480); // 480 ticks/quarter

    // "MTrk", length=4, delta 0, end of track meta (0xFF 0x2F 0x00)
    view.setUint8(14, 0x4D); view.setUint8(15, 0x54); view.setUint8(16, 0x72); view.setUint8(17, 0x6B);
    view.setUint32(18, 4);

    const parsed = SimpleMidiParser.parse(buffer);
    expect(parsed.format).toBe(1);
    expect(parsed.ticksPerQuarterNote).toBe(480);
    expect(parsed.tracks.length).toBe(1);
  });
});

