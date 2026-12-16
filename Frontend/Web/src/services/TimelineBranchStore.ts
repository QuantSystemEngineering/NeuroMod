/**
 * TimelineBranchStore.ts (INNOV-004: "Git for Drops & Arrangements")
 * Snapshot entire arrangement state (MIDI tracks + Audio Clips) into parallel named branches
 * for instant 1-click A/B/C drop switch-ups and non-destructive arrangement experiments.
 */
import type { MidiNote } from '../core/MidiEngine';
import type { InspectableAudioClip } from '../components/arranger/AudioClipInspectorDrawer';

export interface ArrangementBranch {
  id: string;
  name: string;
  createdAt: number;
  trackNotesById: Record<string, MidiNote[]>;
  audioClips: InspectableAudioClip[];
}

type BranchListener = (branches: ArrangementBranch[], activeId: string) => void;

class TimelineBranchStore {
  private branches: ArrangementBranch[] = [
    {
      id: 'branch_main',
      name: 'Main',
      createdAt: Date.now(),
      trackNotesById: {},
      audioClips: [],
    },
  ];
  private activeBranchId: string = 'branch_main';
  private listeners = new Set<BranchListener>();

  private emit(): void {
    const snap = [...this.branches];
    this.listeners.forEach((fn) => fn(snap, this.activeBranchId));
  }

  public getState(): { branches: ArrangementBranch[]; activeId: string } {
    return { branches: [...this.branches], activeId: this.activeBranchId };
  }

  public subscribe(listener: BranchListener): () => void {
    this.listeners.add(listener);
    listener([...this.branches], this.activeBranchId);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public saveActiveSnapshot(trackNotesById: Record<string, MidiNote[]>, audioClips: InspectableAudioClip[]): void {
    this.branches = this.branches.map((b) =>
      b.id === this.activeBranchId
        ? {
            ...b,
            trackNotesById: JSON.parse(JSON.stringify(trackNotesById)),
            audioClips: JSON.parse(JSON.stringify(audioClips)),
          }
        : b
    );
  }

  public createBranch(
    name: string,
    trackNotesById: Record<string, MidiNote[]>,
    audioClips: InspectableAudioClip[]
  ): ArrangementBranch {
    this.saveActiveSnapshot(trackNotesById, audioClips);
    const created: ArrangementBranch = {
      id: `branch_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: name.trim() || `Drop ${this.branches.length}`,
      createdAt: Date.now(),
      trackNotesById: JSON.parse(JSON.stringify(trackNotesById)),
      audioClips: JSON.parse(JSON.stringify(audioClips)),
    };
    this.branches = [...this.branches, created];
    this.activeBranchId = created.id;
    this.emit();
    return created;
  }

  public switchBranch(
    targetId: string,
    currentTrackNotesById: Record<string, MidiNote[]>,
    currentAudioClips: InspectableAudioClip[]
  ): ArrangementBranch | null {
    if (targetId === this.activeBranchId) return null;
    this.saveActiveSnapshot(currentTrackNotesById, currentAudioClips);
    const target = this.branches.find((b) => b.id === targetId);
    if (!target) return null;
    this.activeBranchId = target.id;
    this.emit();
    return {
      ...target,
      trackNotesById: JSON.parse(JSON.stringify(target.trackNotesById)),
      audioClips: JSON.parse(JSON.stringify(target.audioClips)),
    };
  }

  public deleteBranch(targetId: string): void {
    if (targetId === 'branch_main' || this.branches.length <= 1) return;
    this.branches = this.branches.filter((b) => b.id !== targetId);
    if (this.activeBranchId === targetId) {
      this.activeBranchId = 'branch_main';
    }
    this.emit();
  }
}

export const timelineBranchStore = new TimelineBranchStore();
