import { describe, it, expect } from 'vitest';
import {
  computeCrossfaderGain,
  linearToDbString,
  disableUnusedTrackSends
} from '../types/MixViewTypes';
import { JuceBridge } from '../services/JuceBridge';

describe('Bitwig Studio Mix View & Native VST3 Host Specification', () => {
  it('1. Computes Bitwig Crossfader A / both / B gain curves accurately', () => {
    // Track A: unaffected left-to-center, fades out center-to-right
    expect(computeCrossfaderGain('A', -1)).toBe(1.0);
    expect(computeCrossfaderGain('A', 0)).toBe(1.0);
    expect(computeCrossfaderGain('A', 0.5)).toBeCloseTo(0.5, 4);
    expect(computeCrossfaderGain('A', 1)).toBe(0.0);

    // Track B: unaffected right-to-center, fades out center-to-left
    expect(computeCrossfaderGain('B', 1)).toBe(1.0);
    expect(computeCrossfaderGain('B', 0)).toBe(1.0);
    expect(computeCrossfaderGain('B', -0.5)).toBeCloseTo(0.5, 4);
    expect(computeCrossfaderGain('B', -1)).toBe(0.0);

    // Both (diamond): unaffected across full crossfader range
    expect(computeCrossfaderGain('both', -1)).toBe(1.0);
    expect(computeCrossfaderGain('both', 0)).toBe(1.0);
    expect(computeCrossfaderGain('both', 1)).toBe(1.0);
  });

  it('2. Formats Channel Strip linear gains into dB readouts and disables unused sends', () => {
    expect(linearToDbString(1.0)).toBe('+0.0 dB');
    expect(linearToDbString(0)).toBe('-∞ dB');
    expect(linearToDbString(0.5)).toBe('-6.0 dB');

    const disabled = disableUnusedTrackSends(
      { aux1: 0.45, aux2: 0, aux3: 0.0, aux4: 0.7 },
      { aux1: true, aux2: true, aux3: true, aux4: true }
    );
    expect(disabled).toEqual({ aux1: true, aux2: false, aux3: false, aux4: true });
  });

  it('3. Manages VST3 plugin scan, load, bypass, GUI window, and unload via JuceBridge', async () => {
    const bridge = JuceBridge.getInstance();
    const scanned = await bridge.scanVstPlugins();
    const list = Array.isArray(scanned) ? scanned : scanned.plugins;
    expect(list.length).toBeGreaterThan(0);

    const first = list[0];
    const loaded: any = await bridge.loadPlugin(0, 0, first.identifier, 10, true);
    expect(loaded).toBeTruthy();
    expect(loaded.success).toBe(true);

    const activeAfterLoad = await bridge.getLoadedPlugins();
    expect(activeAfterLoad.some(s => s.trackIndex === 0 && s.slotIndex === 0 && s.identifier === first.identifier)).toBe(true);

    await bridge.setPluginBypass(0, 0, true);
    const activeAfterBypass = await bridge.getLoadedPlugins();
    expect(activeAfterBypass.find(s => s.trackIndex === 0 && s.slotIndex === 0)?.bypassed).toBe(true);

    expect(await bridge.openPluginWindow(0, 0)).toBe(true);
    expect(await bridge.closePluginWindow(0, 0)).toBe(true);

    const browsed = await bridge.browseAndLoadPlugin(1, 0, 11, true);
    expect(browsed.success).toBe(true);
    expect(browsed.plugin?.trackIndex).toBe(1);

    await bridge.unloadPlugin(0, 0);
    await bridge.unloadPlugin(1, 0);
    const activeAfterUnload = await bridge.getLoadedPlugins();
    expect(activeAfterUnload.some(s => s.trackIndex === 0 && s.slotIndex === 0)).toBe(false);
    expect(activeAfterUnload.some(s => s.trackIndex === 1 && s.slotIndex === 0)).toBe(false);
  });

  it('4. Reports supported plugin formats and manages custom VST2/VST3/LV2 scan folders & blacklist', async () => {
    const bridge = JuceBridge.getInstance();
    const formats = await bridge.getSupportedFormats();
    expect(formats).toContain('VST3');
    expect(formats).toContain('LV2');

    const customDir = 'D:/MyLegacyVST2Plugins';
    await bridge.addCustomScanPath(customDir);
    const pathsAfterAdd = await bridge.getScanPaths();
    expect(pathsAfterAdd).toContain(customDir);

    const browsedFolder = await bridge.browseScanFolder();
    expect(browsedFolder.success).toBe(true);
    expect(Array.isArray(browsedFolder.scanPaths)).toBe(true);

    await bridge.removeCustomScanPath(customDir);
    const pathsAfterRemove = await bridge.getScanPaths();
    expect(pathsAfterRemove).not.toContain(customDir);

    expect(await bridge.cancelVstScan()).toBe(true);
    expect(Array.isArray(await bridge.getBlacklistedPlugins())).toBe(true);
    expect(await bridge.clearPluginBlacklist()).toBe(true);
  });
});

