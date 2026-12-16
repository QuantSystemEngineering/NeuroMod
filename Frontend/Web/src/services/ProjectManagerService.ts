/**
 * Project and Template Serialization Service for DSGNRG NeuroMod DAW
 * Handles .neuromod project files, templates, auto-saves, and LocalStorage persistence.
 */

import { MidiTrack } from '../core/MidiEngine';
import { ModularCable, WindowablePanelId } from '../types/ModularGraphTypes';
import { ManagedWindowState } from '../components/windows/WindowManagerContext';
import { JuceBridge } from './JuceBridge';

export interface ProjectMetadata {
  id: string;
  name: string;
  author: string;
  genre: string;
  bpm: number;
  key: number;
  created: number;
  modified: number;
  notesCount: number;
  durationBeats: number;
}

export interface NeuroModProject {
  schemaVersion: '2.0.0';
  meta: ProjectMetadata;
  tracks: MidiTrack[];
  clips?: Array<Record<string, any>>;
  automationState?: {
    recordingMode: 'touch' | 'latch' | 'write';
  };
  mixer: {
    masterVolume: number;
    subgroups: Record<string, number>;
    auxSends: Record<string, Record<string, number>>;
  };
  modular?: {
    cables: ModularCable[];
  };
  windows?: Record<WindowablePanelId, Partial<ManagedWindowState>>;
  nativeState?: {
    vstStateXml?: string;
    audioTrackMono?: boolean[];
    audioClips?: Array<Record<string, any>>;
  };
}

export interface ProjectTemplate {
  id: string;
  name: string;
  genre: string;
  bpm: number;
  key: number;
  description: string;
  isFactory: boolean;
  project: NeuroModProject;
}

const LOCAL_STORAGE_ACTIVE_PROJECT_KEY = 'dsgnrg_active_project_v2';
const LOCAL_STORAGE_TEMPLATES_KEY = 'dsgnrg_user_templates_v2';

export class ProjectManagerService {
  private static instance: ProjectManagerService;

  private constructor() {}

  public static getInstance(): ProjectManagerService {
    if (!ProjectManagerService.instance) {
      ProjectManagerService.instance = new ProjectManagerService();
    }
    return ProjectManagerService.instance;
  }

  /**
   * Captures live native C++ VST3 XML states, Audio Clips, and Stereo/Mono track modes into a project bundle.
   */
  public async enrichProjectWithNativeState(project: NeuroModProject): Promise<NeuroModProject> {
    try {
      const jb = JuceBridge.getInstance();
      if (jb.isNative()) {
        const nativeState = await jb.exportNativeEngineState();
        if (nativeState) {
          return { ...project, nativeState };
        }
      }
    } catch (_) {}
    return project;
  }

  /**
   * Restores native C++ VST3 XML states, Audio Clips, and Stereo/Mono track modes from a loaded project bundle.
   */
  public async restoreNativeStateFromProject(project: NeuroModProject): Promise<{ restoredVsts: number; restoredClips: number }> {
    try {
      const jb = JuceBridge.getInstance();
      if (jb.isNative() && project.nativeState) {
        const res = await jb.importNativeEngineState(project.nativeState);
        return {
          restoredVsts: res?.restoredVsts ?? 0,
          restoredClips: res?.restoredClips ?? 0,
        };
      }
    } catch (_) {}
    return { restoredVsts: 0, restoredClips: 0 };
  }

  /**
   * Serializes current DAW state into a NeuroModProject JSON structure
   */
  public serializeProject(params: {
    name: string;
    bpm: number;
    key: number;
    genre: string;
    tracks: MidiTrack[];
    clips?: Array<Record<string, any>>;
    automationState?: {
      recordingMode: 'touch' | 'latch' | 'write';
    };
    masterVolume?: number;
    subgroups?: Record<string, number>;
    cables?: ModularCable[];
    windows?: Record<WindowablePanelId, ManagedWindowState>;
  }): NeuroModProject {
    const totalNotes = params.tracks.reduce((acc, t) => acc + (t.notes?.length || 0), 0);
    const maxBeat = Math.max(
      32,
      ...params.tracks.flatMap(t => (t.notes || []).map(n => (n.start || 0) + (n.duration || 1)))
    );

    const now = Date.now();
    return {
      schemaVersion: '2.0.0',
      meta: {
        id: `proj_${now}_${Math.random().toString(36).substr(2, 7)}`,
        name: params.name || 'Untitled DNB Project',
        author: 'NeuroMod Producer',
        genre: params.genre || 'neurofunk',
        bpm: params.bpm || 174,
        key: params.key ?? 5,
        created: now,
        modified: now,
        notesCount: totalNotes,
        durationBeats: Math.ceil(maxBeat)
      },
      tracks: JSON.parse(JSON.stringify(params.tracks)),
      clips: params.clips ? JSON.parse(JSON.stringify(params.clips)) : undefined,
      automationState: params.automationState ? { ...params.automationState } : undefined,
      mixer: {
        masterVolume: params.masterVolume ?? 1.0,
        subgroups: params.subgroups || {
          drum_bus: 1.0,
          bass_bus: 1.0,
          synth_bus: 1.0,
          master: 1.0
        },
        auxSends: {}
      },
      modular: {
        cables: params.cables ? JSON.parse(JSON.stringify(params.cables)) : []
      },
      windows: params.windows ? JSON.parse(JSON.stringify(params.windows)) : undefined
    };
  }

  /**
   * Triggers a browser file download of the project file (.neuromod)
   */
  public downloadProjectFile(project: NeuroModProject): void {
    const jsonStr = JSON.stringify(project, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = project.meta.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    a.href = url;
    a.download = `${safeName}.neuromod`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /**
   * Persists active project snapshot to LocalStorage for crash recovery and instant restore
   */
  public saveToLocalStorage(project: NeuroModProject): void {
    try {
      localStorage.setItem(LOCAL_STORAGE_ACTIVE_PROJECT_KEY, JSON.stringify(project));
    } catch (e) {
      console.warn('[ProjectManager] Failed to save project to LocalStorage:', e);
    }
  }

  /**
   * Retrieves active project from LocalStorage
   */
  public loadFromLocalStorage(): NeuroModProject | null {
    try {
      const data = localStorage.getItem(LOCAL_STORAGE_ACTIVE_PROJECT_KEY);
      if (!data) return null;
      return JSON.parse(data) as NeuroModProject;
    } catch (_) {
      return null;
    }
  }

  /**
   * Parses project file contents from an uploaded File or text
   */
  public parseProjectJson(jsonContent: string): NeuroModProject {
    const parsed = JSON.parse(jsonContent);
    if (!parsed || !Array.isArray(parsed.tracks)) {
      throw new Error('Invalid project structure: missing tracks array.');
    }
    return parsed as NeuroModProject;
  }

  /**
   * Gets factory starter templates
   */
  public getFactoryTemplates(): ProjectTemplate[] {
    return [
      {
        id: 'tpl_neurofunk_174',
        name: '⚡ Neurofunk Heavyweight (174 BPM / F Minor)',
        genre: 'neurofunk',
        bpm: 174,
        key: 5, // F Minor (Club 44Hz)
        description: 'Hard-hitting punchy two-step kick/snare, SubLock 808 sub, dual-formant Reese bass, and atmosphere pads.',
        isFactory: true,
        project: this.serializeProject({
          name: 'Neurofunk Heavyweight',
          bpm: 174,
          key: 5,
          genre: 'neurofunk',
          tracks: [
            { id: 't_kick', name: 'Kick / Main Beats', channel: 10, color: '#ef4444', instrument: 'drum-machine', muted: false, solo: false, volume: 1.0, pan: 0, notes: [] },
            { id: 't_snare', name: 'Snare / Ghost Snares', channel: 11, color: '#f97316', instrument: 'drum-machine', muted: false, solo: false, volume: 0.95, pan: 0, notes: [] },
            { id: 't_breaks', name: 'Hi-Hats / Breaks', channel: 12, color: '#eab308', instrument: 'sampler-kit', muted: false, solo: false, volume: 0.85, pan: 0.1, notes: [] },
            { id: 't_sub', name: 'Sub Bass (808/Sine)', channel: 1, color: '#3b82f6', instrument: 'sub-808', muted: false, solo: false, volume: 1.0, pan: 0, notes: [] },
            { id: 't_reese', name: 'Mid Bass (Reese)', channel: 2, color: '#6366f1', instrument: 'mono-bass', muted: false, solo: false, volume: 0.9, pan: 0, notes: [] },
            { id: 't_pad', name: 'Harmonic Pad / Chords', channel: 3, color: '#10b981', instrument: 'poly-pad', muted: false, solo: false, volume: 0.75, pan: -0.2, notes: [] },
            { id: 't_lead', name: 'Lead Synth / Arp', channel: 4, color: '#06b6d4', instrument: 'lead-synth', muted: false, solo: false, volume: 0.8, pan: 0.2, notes: [] },
            { id: 't_fx', name: 'FX & Transitions', channel: 5, color: '#ec4899', instrument: 'noise-synth', muted: false, solo: false, volume: 0.7, pan: 0, notes: [] }
          ]
        })
      },
      {
        id: 'tpl_liquid_soul_175',
        name: '🌊 Liquid Soul Roller (175 BPM / D# Minor)',
        genre: 'liquid-dnb',
        bpm: 175,
        key: 3, // D# Minor
        description: 'Smooth jazzy Rhodes chords, deep warm sub glide, crisp shuffling rolling breaks, and liquid vocal atmosphere.',
        isFactory: true,
        project: this.serializeProject({
          name: 'Liquid Soul Roller',
          bpm: 175,
          key: 3,
          genre: 'liquid-dnb',
          tracks: [
            { id: 't_kick', name: 'Deep Soft Kick', channel: 10, color: '#f87171', instrument: 'drum-machine', muted: false, solo: false, volume: 0.9, pan: 0, notes: [] },
            { id: 't_snare', name: 'Woody Rim Snare', channel: 11, color: '#fb923c', instrument: 'drum-machine', muted: false, solo: false, volume: 0.88, pan: 0, notes: [] },
            { id: 't_breaks', name: 'Amen Roller Shuffles', channel: 12, color: '#fde047', instrument: 'sampler-kit', muted: false, solo: false, volume: 0.9, pan: 0.15, notes: [] },
            { id: 't_sub', name: 'Warm Round Sub', channel: 1, color: '#60a5fa', instrument: 'sub-808', muted: false, solo: false, volume: 0.95, pan: 0, notes: [] },
            { id: 't_reese', name: 'Verve Vocal Bass', channel: 2, color: '#818cf8', instrument: 'liquid-pad', muted: false, solo: false, volume: 0.8, pan: 0, notes: [] },
            { id: 't_pad', name: 'Liquid Moog Chords', channel: 3, color: '#34d399', instrument: 'poly-pad', muted: false, solo: false, volume: 0.85, pan: 0, notes: [] },
            { id: 't_lead', name: 'Rhodes Electric Tines', channel: 4, color: '#22d3ee', instrument: 'lead-synth', muted: false, solo: false, volume: 0.75, pan: -0.15, notes: [] },
            { id: 't_fx', name: 'Vinyl Dust & Downlifter', channel: 5, color: '#f472b6', instrument: 'noise-synth', muted: false, solo: false, volume: 0.65, pan: 0, notes: [] }
          ]
        })
      },
      {
        id: 'tpl_jungle_amen_165',
        name: '🥁 1996 Jungle Amen (165 BPM / C Minor)',
        genre: 'jungle',
        bpm: 165,
        key: 0, // C Minor
        description: 'Raw timestretched 12-bit Amen break slices, 808 sub drops, dub siren delays, and retro rave stabs.',
        isFactory: true,
        project: this.serializeProject({
          name: '1996 Jungle Amen',
          bpm: 165,
          key: 0,
          genre: 'jungle',
          tracks: [
            { id: 't_kick', name: 'Raw 808 Kick Drop', channel: 10, color: '#ef4444', instrument: 'drum-machine', muted: false, solo: false, volume: 1.0, pan: 0, notes: [] },
            { id: 't_snare', name: 'Pitched Amen Snare', channel: 11, color: '#f97316', instrument: 'drum-machine', muted: false, solo: false, volume: 1.0, pan: 0, notes: [] },
            { id: 't_breaks', name: 'Chopped Amen Slices', channel: 12, color: '#eab308', instrument: 'sampler-kit', muted: false, solo: false, volume: 1.05, pan: 0, notes: [] },
            { id: 't_sub', name: 'Deep Sine Sub Bass', channel: 1, color: '#3b82f6', instrument: 'sub-808', muted: false, solo: false, volume: 1.1, pan: 0, notes: [] },
            { id: 't_reese', name: 'Dread Reese Bass', channel: 2, color: '#6366f1', instrument: 'mono-bass', muted: false, solo: false, volume: 0.9, pan: 0, notes: [] },
            { id: 't_pad', name: 'Oldschool Rave Strings', channel: 3, color: '#10b981', instrument: 'poly-pad', muted: false, solo: false, volume: 0.7, pan: 0, notes: [] },
            { id: 't_lead', name: 'Dub Siren FX', channel: 4, color: '#06b6d4', instrument: 'lead-synth', muted: false, solo: false, volume: 0.8, pan: 0.25, notes: [] },
            { id: 't_fx', name: 'Tape Echo Crashes', channel: 5, color: '#ec4899', instrument: 'noise-synth', muted: false, solo: false, volume: 0.75, pan: -0.25, notes: [] }
          ]
        })
      }
    ];
  }

  /**
   * Retrieves user custom saved templates from LocalStorage
   */
  public getUserTemplates(): ProjectTemplate[] {
    try {
      const data = localStorage.getItem(LOCAL_STORAGE_TEMPLATES_KEY);
      if (!data) return [];
      return JSON.parse(data) as ProjectTemplate[];
    } catch (_) {
      return [];
    }
  }

  /**
   * Saves a user custom template into LocalStorage
   */
  public saveUserTemplate(template: Omit<ProjectTemplate, 'id' | 'isFactory'>): ProjectTemplate {
    const existing = this.getUserTemplates();
    const newTpl: ProjectTemplate = {
      ...template,
      id: `tpl_user_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      isFactory: false
    };
    const updated = [newTpl, ...existing];
    localStorage.setItem(LOCAL_STORAGE_TEMPLATES_KEY, JSON.stringify(updated));
    return newTpl;
  }

  /**
   * Removes a user custom template
   */
  public deleteUserTemplate(templateId: string): void {
    const existing = this.getUserTemplates();
    const filtered = existing.filter(t => t.id !== templateId);
    localStorage.setItem(LOCAL_STORAGE_TEMPLATES_KEY, JSON.stringify(filtered));
  }
}

export const projectManager = ProjectManagerService.getInstance();

