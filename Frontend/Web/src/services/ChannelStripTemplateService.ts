/**
 * ChannelStripTemplateService.ts (STUDIO-PRO-003)
 * Save, load, and delete complete Channel Strip Templates (.nmstrip.json):
 * Volume, Pan, Phase Invert, Mono/Stereo, 4-Band EQ, Aux Sends 1-4, and Insert Plugin Chain.
 */
import { JuceBridge } from './JuceBridge';
import type { ChannelEqSettings } from '../components/ChannelEqThumbnail';

export interface StripPluginEntry {
  type: string;
  name: string;
  identifier?: string;
  bypassed?: boolean;
  params?: Record<string, number>;
}

export interface ChannelStripTemplate {
  id: string;
  name: string;
  category: 'Drums' | 'Sub' | 'Reese' | 'Pads' | 'Leads' | 'Audio' | 'Master' | 'Custom';
  createdAt: number;
  filePath?: string;
  volume: number;
  pan: number;
  phaseInvert?: boolean;
  isMono?: boolean;
  eq?: ChannelEqSettings;
  auxSends?: { aux1: number; aux2: number; aux3: number; aux4: number };
  plugins?: StripPluginEntry[];
}

const STORAGE_KEY = 'neuromod_channel_strip_templates_v1';

const BUILTIN_TEMPLATES: ChannelStripTemplate[] = [
  {
    id: 'builtin_kick_punch',
    name: 'Kick Punch Bus',
    category: 'Drums',
    createdAt: 1700000000000,
    volume: 1.0,
    pan: 0,
    eq: { enabled: true, phaseInvert: false, hpfEnabled: true, hpfFreq: 30, lowGainDb: 2.5, lowFreq: 60, midGainDb: -2.0, midFreq: 320, midQ: 1.2, highGainDb: 1.5, highFreq: 4500 },
    auxSends: { aux1: 0.35, aux2: 0.0, aux3: 0.0, aux4: 0.0 },
  },
  {
    id: 'builtin_sub808_clean',
    name: 'SubLock 808 Clean Mono',
    category: 'Sub',
    createdAt: 1700000000001,
    volume: 0.95,
    pan: 0,
    isMono: true,
    eq: { enabled: true, phaseInvert: false, hpfEnabled: true, hpfFreq: 28, lowGainDb: 1.5, lowFreq: 55, midGainDb: -1.5, midFreq: 250, midQ: 1.2, highGainDb: -6.0, highFreq: 3000 },
    auxSends: { aux1: 0.0, aux2: 0.0, aux3: 0.0, aux4: 0.65 },
  },
  {
    id: 'builtin_neuro_reese',
    name: 'NeuroReese Mid-Side Bite',
    category: 'Reese',
    createdAt: 1700000000002,
    volume: 0.88,
    pan: 0,
    eq: { enabled: true, phaseInvert: false, hpfEnabled: true, hpfFreq: 95, lowGainDb: -3.0, lowFreq: 110, midGainDb: 3.0, midFreq: 1100, midQ: 1.1, highGainDb: 2.0, highFreq: 5500 },
    auxSends: { aux1: 0.25, aux2: 0.15, aux3: 0.1, aux4: 0.45 },
  },
  {
    id: 'builtin_liquid_pads',
    name: 'Liquid Pad Space',
    category: 'Pads',
    createdAt: 1700000000003,
    volume: 0.78,
    pan: 0,
    eq: { enabled: true, phaseInvert: false, hpfEnabled: true, hpfFreq: 140, lowGainDb: -4.0, lowFreq: 140, midGainDb: 0.5, midFreq: 1400, midQ: 1.0, highGainDb: 2.5, highFreq: 8000 },
    auxSends: { aux1: 0.0, aux2: 0.55, aux3: 0.35, aux4: 0.25 },
  },
];

class ChannelStripTemplateService {
  private loadLocal(): ChannelStripTemplate[] {
    try {
      if (typeof localStorage === 'undefined') return [];
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private saveLocal(list: ChannelStripTemplate[]): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // ignore storage quota errors
    }
  }

  public async listTemplates(): Promise<ChannelStripTemplate[]> {
    const local = this.loadLocal();
    const jb = JuceBridge.getInstance();
    let nativeList: ChannelStripTemplate[] = [];
    if (jb.isNative()) {
      try {
        const res = await jb.listChannelStripTemplates();
        if (Array.isArray(res)) nativeList = res;
      } catch {
        // fallback to local
      }
    }
    const seen = new Set<string>();
    const merged: ChannelStripTemplate[] = [];
    for (const item of [...nativeList, ...local, ...BUILTIN_TEMPLATES]) {
      const key = item.filePath || item.id || item.name;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
    return merged;
  }

  public async saveTemplate(
    tpl: Omit<ChannelStripTemplate, 'id' | 'createdAt'>,
    nativeTrackIndex?: number
  ): Promise<ChannelStripTemplate> {
    const full: ChannelStripTemplate = {
      ...tpl,
      id: `strip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    };

    const local = this.loadLocal().filter((t) => t.name.toLowerCase() !== full.name.toLowerCase());
    local.unshift(full);
    this.saveLocal(local);

    const jb = JuceBridge.getInstance();
    if (jb.isNative()) {
      try {
        const res = await jb.saveChannelStripTemplate(nativeTrackIndex ?? -1, full.name, full.category, full);
        if (res?.filePath) full.filePath = res.filePath;
      } catch {
        // local copy still saved
      }
    }
    return full;
  }

  public async deleteTemplate(tpl: ChannelStripTemplate): Promise<boolean> {
    if (tpl.id.startsWith('builtin_')) return false;
    const local = this.loadLocal().filter((t) => t.id !== tpl.id && t.name !== tpl.name);
    this.saveLocal(local);

    const jb = JuceBridge.getInstance();
    if (jb.isNative() && tpl.filePath) {
      try {
        await jb.deleteChannelStripTemplate(tpl.filePath);
      } catch {
        // ignore
      }
    }
    return true;
  }
}

export const channelStripTemplateService = new ChannelStripTemplateService();
