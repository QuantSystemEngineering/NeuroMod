// Version Control Module for RAIDEN ALIEN DNB DAW
// Provides comprehensive version control with rollback functionality

export interface ProjectVersion {
  id: string;
  version: string;
  timestamp: string;
  description: string;
  author: string;
  tracks: any[];
  settings: {
    tempo: number;
    key: number;
    scale: string;
    genre: string;
  };
  metadata: {
    trackCount: number;
    duration: number;
    fileSize: number;
    changes?: string[];
  };
  parentVersion?: string;
}

export interface VersionBranch {
  name: string;
  head: string; // version ID
  versions: string[];
  created: string;
  isActive: boolean;
}

export interface VersionControlOptions {
  maxVersions?: number;
  autoSave?: boolean;
  autoSaveInterval?: number; // in milliseconds
  compressionEnabled?: boolean;
  storageType?: 'localStorage' | 'indexedDB' | 'cloud';
}

export class VersionControlManager {
  private versions: Map<string, ProjectVersion> = new Map();
  private branches: Map<string, VersionBranch> = new Map();
  private currentBranch: string = 'main';
  private currentVersion: string | null = null;
  private options: VersionControlOptions;
  private autoSaveTimer: NodeJS.Timeout | null = null;

  constructor(options: VersionControlOptions = {}) {
    this.options = {
      maxVersions: 50,
      autoSave: true,
      autoSaveInterval: 30000, // 30 seconds
      compressionEnabled: true,
      storageType: 'localStorage',
      ...options
    };

    this.initializeStorage();
    this.createDefaultBranch();
    
    if (this.options.autoSave) {
      this.startAutoSave();
    }
  }

  private initializeStorage(): void {
    try {
      const storedVersions = localStorage.getItem('dsgnrg_versions_v2');
      const storedBranches = localStorage.getItem('dsgnrg_branches_v2');
      
      if (storedVersions) {
        const versionsData = JSON.parse(storedVersions);
        versionsData.forEach((version: ProjectVersion) => {
          this.versions.set(version.id, version);
        });
      }
      
      if (storedBranches) {
        const branchesData = JSON.parse(storedBranches);
        branchesData.forEach((branch: VersionBranch) => {
          this.branches.set(branch.name, branch);
        });
      }
    } catch (error) {
      console.warn('Failed to load version control data:', error);
    }
  }

  private persistStorage(): void {
    try {
      const versionsArray = Array.from(this.versions.values());
      const branchesArray = Array.from(this.branches.values());
      
      localStorage.setItem('dsgnrg_versions_v2', JSON.stringify(versionsArray));
      localStorage.setItem('dsgnrg_branches_v2', JSON.stringify(branchesArray));
      localStorage.setItem('dsgnrg_current_branch', this.currentBranch);
      localStorage.setItem('dsgnrg_current_version', this.currentVersion || '');
    } catch (error) {
      console.error('Failed to save version control data:', error);
    }
  }

  private createDefaultBranch(): void {
    if (!this.branches.has('main')) {
      const mainBranch: VersionBranch = {
        name: 'main',
        head: '',
        versions: [],
        created: new Date().toISOString(),
        isActive: true
      };
      this.branches.set('main', mainBranch);
    }
  }

  private generateVersionId(): string {
    return `v_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private calculateDuration(tracks: any[]): number {
    if (!tracks.length) return 0;
    
    return Math.max(...tracks.flatMap(track => 
      track.notes?.map((note: any) => note.start + note.duration) || [0]
    ));
  }

  private estimateFileSize(data: any): number {
    return new Blob([JSON.stringify(data)]).size;
  }

  private startAutoSave(): void {
    if (this.autoSaveTimer) {
      clearInterval(this.autoSaveTimer);
    }
    
    this.autoSaveTimer = setInterval(() => {
      // Auto-save will be triggered by external state changes
      this.persistStorage();
    }, this.options.autoSaveInterval);
  }

  // Public API Methods
  
  public saveVersion(
    tracks: any[], 
    settings: ProjectVersion['settings'], 
    description: string = 'Auto-save',
    author: string = 'User'
  ): string {
    const versionId = this.generateVersionId();
    const timestamp = new Date().toISOString();
    
    const version: ProjectVersion = {
      id: versionId,
      version: `v${this.getVersionCount() + 1}.${this.getMinorVersion()}`,
      timestamp,
      description,
      author,
      tracks: JSON.parse(JSON.stringify(tracks)), // Deep clone
      settings: { ...settings },
      metadata: {
        trackCount: tracks.length,
        duration: this.calculateDuration(tracks),
        fileSize: this.estimateFileSize({ tracks, settings }),
        changes: this.detectChanges(tracks, settings)
      },
      parentVersion: this.currentVersion || undefined
    };

    this.versions.set(versionId, version);
    this.currentVersion = versionId;

    // Update current branch
    const currentBranch = this.branches.get(this.currentBranch);
    if (currentBranch) {
      currentBranch.head = versionId;
      currentBranch.versions.push(versionId);
    }

    // Cleanup old versions if needed
    this.cleanupOldVersions();
    this.persistStorage();

    return versionId;
  }

  public loadVersion(versionId: string): ProjectVersion | null {
    const version = this.versions.get(versionId);
    if (version) {
      this.currentVersion = versionId;
      this.persistStorage();
      return JSON.parse(JSON.stringify(version)); // Return deep clone
    }
    return null;
  }

  public getAllVersions(): ProjectVersion[] {
    const currentBranch = this.branches.get(this.currentBranch);
    if (!currentBranch) return [];
    
    return currentBranch.versions
      .map(id => this.versions.get(id))
      .filter((version): version is ProjectVersion => version !== undefined)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  public deleteVersion(versionId: string): boolean {
    if (!this.versions.has(versionId)) return false;
    
    // Don't delete if it's the only version or current version
    if (this.versions.size <= 1 || this.currentVersion === versionId) {
      return false;
    }

    this.versions.delete(versionId);
    
    // Remove from branch
    const currentBranch = this.branches.get(this.currentBranch);
    if (currentBranch) {
      currentBranch.versions = currentBranch.versions.filter(id => id !== versionId);
      
      // Update head if necessary
      if (currentBranch.head === versionId && currentBranch.versions.length > 0) {
        currentBranch.head = currentBranch.versions[currentBranch.versions.length - 1];
      }
    }

    this.persistStorage();
    return true;
  }

  public createBranch(branchName: string, fromVersion?: string): boolean {
    if (this.branches.has(branchName)) return false;
    
    const sourceVersion = fromVersion || this.currentVersion;
    if (!sourceVersion || !this.versions.has(sourceVersion)) return false;

    const newBranch: VersionBranch = {
      name: branchName,
      head: sourceVersion,
      versions: [sourceVersion],
      created: new Date().toISOString(),
      isActive: false
    };

    this.branches.set(branchName, newBranch);
    this.persistStorage();
    return true;
  }

  public switchBranch(branchName: string): boolean {
    if (!this.branches.has(branchName)) return false;
    
    // Deactivate current branch
    const oldBranch = this.branches.get(this.currentBranch);
    if (oldBranch) oldBranch.isActive = false;
    
    // Activate new branch
    const newBranch = this.branches.get(branchName);
    if (newBranch) {
      newBranch.isActive = true;
      this.currentBranch = branchName;
      this.currentVersion = newBranch.head;
    }
    
    this.persistStorage();
    return true;
  }

  public getBranches(): VersionBranch[] {
    return Array.from(this.branches.values());
  }

  public getCurrentBranch(): string {
    return this.currentBranch;
  }

  public getCurrentVersion(): string | null {
    return this.currentVersion;
  }

  public getVersionHistory(limit?: number): ProjectVersion[] {
    const versions = this.getAllVersions();
    return limit ? versions.slice(0, limit) : versions;
  }

  public rollback(versionId: string): ProjectVersion | null {
    const version = this.loadVersion(versionId);
    if (version) {
      // Create a new rollback version
      const rollbackDescription = `Rollback to ${version.version} (${version.description})`;
      this.saveVersion(version.tracks, version.settings, rollbackDescription);
      return version;
    }
    return null;
  }

  public getVersionStats(): {
    totalVersions: number;
    totalBranches: number;
    currentBranch: string;
    storageUsed: number;
    oldestVersion: string;
    newestVersion: string;
  } {
    const versions = Array.from(this.versions.values());
    const timestamps = versions.map(v => new Date(v.timestamp).getTime());
    
    return {
      totalVersions: this.versions.size,
      totalBranches: this.branches.size,
      currentBranch: this.currentBranch,
      storageUsed: this.estimateFileSize(Array.from(this.versions.values())),
      oldestVersion: versions.find(v => 
        new Date(v.timestamp).getTime() === Math.min(...timestamps)
      )?.version || 'None',
      newestVersion: versions.find(v => 
        new Date(v.timestamp).getTime() === Math.max(...timestamps)
      )?.version || 'None'
    };
  }

  private getVersionCount(): number {
    return this.versions.size;
  }

  private getMinorVersion(): number {
    const currentBranch = this.branches.get(this.currentBranch);
    return currentBranch ? currentBranch.versions.length : 0;
  }

  private detectChanges(tracks: any[], settings: ProjectVersion['settings']): string[] {
    if (!this.currentVersion) return ['Initial version'];
    
    const currentVersion = this.versions.get(this.currentVersion);
    if (!currentVersion) return ['Unknown changes'];
    
    const changes: string[] = [];
    
    // Detect setting changes
    if (currentVersion.settings.tempo !== settings.tempo) {
      changes.push(`Tempo: ${currentVersion.settings.tempo} → ${settings.tempo} BPM`);
    }
    if (currentVersion.settings.key !== settings.key) {
      const keyNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
      changes.push(`Key: ${keyNames[currentVersion.settings.key]} → ${keyNames[settings.key]}`);
    }
    if (currentVersion.settings.genre !== settings.genre) {
      changes.push(`Genre: ${currentVersion.settings.genre} → ${settings.genre}`);
    }
    
    // Detect track changes
    if (currentVersion.tracks.length !== tracks.length) {
      changes.push(`Tracks: ${currentVersion.tracks.length} → ${tracks.length}`);
    }
    
    return changes.length > 0 ? changes : ['Minor updates'];
  }

  private cleanupOldVersions(): void {
    if (!this.options.maxVersions) return;
    
    const currentBranch = this.branches.get(this.currentBranch);
    if (!currentBranch) return;
    
    const versionsToKeep = this.options.maxVersions;
    if (currentBranch.versions.length > versionsToKeep) {
      const versionsToDelete = currentBranch.versions.slice(0, -versionsToKeep);
      
      versionsToDelete.forEach(versionId => {
        this.versions.delete(versionId);
      });
      
      currentBranch.versions = currentBranch.versions.slice(-versionsToKeep);
    }
  }

  public exportVersions(): string {
    const exportData = {
      versions: Array.from(this.versions.values()),
      branches: Array.from(this.branches.values()),
      currentBranch: this.currentBranch,
      currentVersion: this.currentVersion,
      exportDate: new Date().toISOString(),
      appVersion: '1.0.0'
    };
    
    return JSON.stringify(exportData, null, 2);
  }

  public importVersions(data: string): boolean {
    try {
      const importData = JSON.parse(data);
      
      // Validate structure
      if (!importData.versions || !importData.branches) {
        throw new Error('Invalid version control data structure');
      }
      
      // Clear current data
      this.versions.clear();
      this.branches.clear();
      
      // Import data
      importData.versions.forEach((version: ProjectVersion) => {
        this.versions.set(version.id, version);
      });
      
      importData.branches.forEach((branch: VersionBranch) => {
        this.branches.set(branch.name, branch);
      });
      
      this.currentBranch = importData.currentBranch || 'main';
      this.currentVersion = importData.currentVersion;
      
      this.persistStorage();
      return true;
    } catch (error) {
      console.error('Failed to import version control data:', error);
      return false;
    }
  }

  public destroy(): void {
    if (this.autoSaveTimer) {
      clearInterval(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }
  }
}

// Singleton instance
export const versionControl = new VersionControlManager({
  maxVersions: 50,
  autoSave: true,
  autoSaveInterval: 30000,
  compressionEnabled: true,
  storageType: 'localStorage'
});