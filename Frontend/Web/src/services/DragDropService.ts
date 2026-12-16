/**
 * Unified HTML5 Drag-and-Drop MIME Payloads for NeuroMod DAW.
 * Enables dragging samples/grooves from LibraryBrowser or WorkingSetTray onto Arrange/Sampler,
 * and dragging VST3/LV2 plugins from VstPluginBrowserModal directly onto Mixer channel strips.
 */

export const MIME_NEUROMOD_SAMPLE = 'application/x-neuromod-sample';
export const MIME_NEUROMOD_PLUGIN = 'application/x-neuromod-plugin';

export interface NeuroModSamplePayload {
  id: string;
  name: string;
  filePath?: string;
  category?: string;
  bpm?: number;
  kind?: 'sample' | 'kit' | 'groove' | 'synth';
}

export interface NeuroModPluginPayload {
  identifier: string;
  name: string;
  manufacturer?: string;
  format?: string;
  isInstrument?: boolean;
  filePath?: string;
}

export function setSampleDragData(dt: DataTransfer, payload: NeuroModSamplePayload): void {
  const json = JSON.stringify(payload);
  dt.setData(MIME_NEUROMOD_SAMPLE, json);
  dt.setData('text/plain', payload.name);
  dt.effectAllowed = 'copy';
}

export function getSampleDragData(dt: DataTransfer | null): NeuroModSamplePayload | null {
  if (!dt) return null;
  const raw = dt.getData(MIME_NEUROMOD_SAMPLE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.name === 'string') return parsed as NeuroModSamplePayload;
  } catch {
    return null;
  }
  return null;
}

export function setPluginDragData(dt: DataTransfer, payload: NeuroModPluginPayload): void {
  const json = JSON.stringify(payload);
  dt.setData(MIME_NEUROMOD_PLUGIN, json);
  dt.setData('text/plain', payload.name);
  dt.effectAllowed = 'copy';
}

export function getPluginDragData(dt: DataTransfer | null): NeuroModPluginPayload | null {
  if (!dt) return null;
  const raw = dt.getData(MIME_NEUROMOD_PLUGIN);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.identifier === 'string') return parsed as NeuroModPluginPayload;
  } catch {
    return null;
  }
  return null;
}

export function hasNeuroModPayload(dt: DataTransfer | null, mime: string): boolean {
  if (!dt || !dt.types) return false;
  return Array.from(dt.types).includes(mime);
}
