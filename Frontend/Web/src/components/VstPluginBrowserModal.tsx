import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { JuceBridge, LoadedVstSlot, VstPluginInfo, VstScanProgress } from '../services/JuceBridge';
import { setPluginDragData } from '../services/DragDropService';
import {
  X,
  RefreshCw,
  Search,
  Plug,
  Cpu,
  Sparkles,
  CheckCircle2,
  FolderPlus,
  FolderOpen,
  Trash2,
  Square,
  AlertTriangle,
  Star
} from 'lucide-react';

function mapChannelToNativeTrackIndex(channel: number | undefined, fallbackIndex: number): number {
  switch (channel) {
    case 10: return 0; // Kick
    case 11: return 1; // Snare
    case 12: return 2; // Breaks
    case 1:  return 3; // Sub Bass
    case 2:  return 4; // Reese Bass
    case 3:  return 5; // Pads
    case 4:  return 6; // Leads / FX
    default: return Math.max(0, Math.min(7, fallbackIndex));
  }
}

interface TrackTargetOption {
  id: string;
  name: string;
  channel: number;
}

interface VstPluginBrowserModalProps {
  isOpen: boolean;
  trackIndex: number;
  trackName: string;
  tracks?: TrackTargetOption[];
  loadedPlugins?: LoadedVstSlot[];
  initialSlotIndex?: number;
  onClose: () => void;
  onPluginLoaded: (trackIndex: number, slotIndex: number, plugin: VstPluginInfo) => void;
}

export const VstPluginBrowserModal: React.FC<VstPluginBrowserModalProps> = ({
  isOpen,
  trackIndex,
  trackName,
  tracks,
  loadedPlugins = [],
  initialSlotIndex = 0,
  onClose,
  onPluginLoaded
}) => {
  const [plugins, setPlugins] = useState<VstPluginInfo[]>([]);
  const [supportedFormats, setSupportedFormats] = useState<string[]>(['VST3', 'LV2']);
  const [scanPaths, setScanPaths] = useState<string[]>([]);
  const [blacklisted, setBlacklisted] = useState<string[]>([]);
  const [showFolders, setShowFolders] = useState<boolean>(false);
  const [newFolderInput, setNewFolderInput] = useState<string>('');
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<VstScanProgress | null>(null);
  const [isBrowsingFile, setIsBrowsingFile] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'instrument' | 'effect' | 'favorites'>('all');
  const [filterFormat, setFilterFormat] = useState<string>('all');
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('neuromod_vst_favorites');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [selectedTrackIndex, setSelectedTrackIndex] = useState<number>(trackIndex);
  const [slotIndex, setSlotIndex] = useState<number>(Math.max(0, Math.min(7, initialSlotIndex)));
  const [autoOpenEditor, setAutoOpenEditor] = useState<boolean>(true);
  const [isPinnedOnTop, setIsPinnedOnTop] = useState<boolean>(true);
  const [isDetachedFloat, setIsDetachedFloat] = useState<boolean>(false);

  const toggleFavorite = (identifier: string) => {
    setFavorites((prev) => {
      const next = prev.includes(identifier) ? prev.filter((id) => id !== identifier) : [...prev, identifier];
      try { localStorage.setItem('neuromod_vst_favorites', JSON.stringify(next)); } catch { /* noop */ }
      return next;
    });
  };

  const bridge = JuceBridge.getInstance();

  const refreshMetadata = useCallback(async () => {
    try {
      const [avail, fmts, paths, bl] = await Promise.all([
        bridge.getAvailablePlugins(),
        bridge.getSupportedFormats(),
        bridge.getScanPaths(),
        bridge.getBlacklistedPlugins()
      ]);
      if (Array.isArray(avail)) setPlugins(avail);
      if (Array.isArray(fmts) && fmts.length > 0) setSupportedFormats(fmts);
      if (Array.isArray(paths)) setScanPaths(paths);
      if (Array.isArray(bl)) setBlacklisted(bl);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to query native plugin host state');
    }
  }, [bridge]);

  useEffect(() => {
    setSelectedTrackIndex(trackIndex);
  }, [trackIndex, isOpen]);

  useEffect(() => {
    setSlotIndex(initialSlotIndex);
  }, [initialSlotIndex, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setStatusMsg(null);
    void refreshMetadata();

    const unsub = bridge.on('vstScanProgress', (prog: VstScanProgress) => {
      if (!prog) return;
      setScanProgress(prog);
      if (prog.completed) {
        setIsScanning(false);
        void bridge.getAvailablePlugins().then((list) => {
          if (Array.isArray(list)) setPlugins(list);
        });
        void bridge.getBlacklistedPlugins().then((bl) => {
          if (Array.isArray(bl)) setBlacklisted(bl);
        });
      }
    });

    return () => {
      unsub();
    };
  }, [isOpen, bridge, refreshMetadata]);

  const activeTrackObj = tracks && tracks[selectedTrackIndex] ? tracks[selectedTrackIndex] : null;
  const activeTrackName = activeTrackObj ? activeTrackObj.name : trackName;
  const activeMidiChannel = activeTrackObj ? activeTrackObj.channel : 0;
  const nativeTrackIndex = mapChannelToNativeTrackIndex(activeTrackObj?.channel, selectedTrackIndex);
  const hasVst2Support = supportedFormats.some((f) => f.toUpperCase() === 'VST' || f.toUpperCase() === 'VST2');
  const trackOccupiedSlots = useMemo(
    () => loadedPlugins.filter((s) => s.trackIndex === nativeTrackIndex),
    [loadedPlugins, nativeTrackIndex]
  );

  const handleScan = async (forceRescan: boolean = false) => {
    setIsScanning(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setScanProgress({
      scanning: true,
      currentIndex: 0,
      totalFiles: 0,
      foundCount: plugins.length,
      failedCount: 0,
      currentFile: 'Searching plugin directories...',
      cancelled: false,
      completed: false
    });
    try {
      const res: any = await bridge.scanVstPlugins(forceRescan);
      if (res && typeof res === 'object' && !Array.isArray(res) && res.scanning) {
        setStatusMsg('Scanning VST3 folders in background...');
        return;
      }
      const list = Array.isArray(res) ? res : (res?.plugins || []);
      setPlugins(list);
      const bl = await bridge.getBlacklistedPlugins();
      if (Array.isArray(bl)) setBlacklisted(bl);

      if (res && typeof res === 'object' && !Array.isArray(res)) {
        if (res.cancelled) {
          setStatusMsg(`Scan stopped. ${list.length} plugin(s) cached.`);
        } else {
          setStatusMsg(
            `Scan complete: ${list.length} plugin(s) available`
            + (res.failedCount > 0 ? `, ${res.failedCount} skipped/blacklisted` : '')
          );
        }
      }
      setIsScanning(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to scan plugin directories');
      setIsScanning(false);
    }
  };

  const handleStopScan = async () => {
    setStatusMsg('Stopping plugin scan...');
    await bridge.cancelVstScan();
  };

  const handleResetBlacklist = async () => {
    await bridge.clearPluginBlacklist();
    setBlacklisted([]);
    await handleScan(true);
  };

  const handleAddFolder = async () => {
    const trimmed = newFolderInput.trim();
    if (!trimmed) return;
    await bridge.addCustomScanPath(trimmed);
    setNewFolderInput('');
    const updated = await bridge.getScanPaths();
    if (Array.isArray(updated)) setScanPaths(updated);
  };

  const handleBrowseFolder = async () => {
    setErrorMsg(null);
    try {
      const res = await bridge.browseScanFolder();
      if (res && res.success && Array.isArray(res.scanPaths)) {
        setScanPaths(res.scanPaths);
        setStatusMsg(`Added scan folder: ${res.path}`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to add scan folder');
    }
  };

  const handleRemoveFolder = async (path: string) => {
    await bridge.removeCustomScanPath(path);
    const updated = await bridge.getScanPaths();
    if (Array.isArray(updated)) setScanPaths(updated);
  };

  const handleBrowsePluginFile = async () => {
    setIsBrowsingFile(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await bridge.browseAndLoadPlugin(
        nativeTrackIndex,
        slotIndex,
        activeMidiChannel,
        autoOpenEditor
      );
      if (res?.cancelled) return;
      if (!res || res.success === false) {
        setErrorMsg(res?.error || 'Failed to load selected plugin file/bundle');
        return;
      }
      if (Array.isArray(res.plugins)) {
        setPlugins(res.plugins);
      }
      const loadedPlugin: VstPluginInfo = {
        name: res.plugin?.name || 'Loaded Plugin',
        manufacturer: res.plugin?.manufacturer || '3rd Party',
        category: res.plugin?.isInstrument ? 'Synth' : 'Effect',
        format: res.plugin?.format || 'VST3',
        identifier: res.plugin?.identifier || 'custom_vst3',
        isInstrument: Boolean(res.plugin?.isInstrument)
      };
      onPluginLoaded(nativeTrackIndex, slotIndex, loadedPlugin);
      setSlotIndex((prev) => Math.min(7, prev + 1));
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error browsing for plugin file');
    } finally {
      setIsBrowsingFile(false);
    }
  };

  const handleLoad = async (plugin: VstPluginInfo) => {
    setLoadingId(plugin.identifier);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res: any = await bridge.loadPlugin(
        nativeTrackIndex,
        slotIndex,
        plugin.identifier,
        activeMidiChannel,
        autoOpenEditor
      );
      if (res === false || (res && res.success === false)) {
        setErrorMsg(res?.error || `Failed to load ${plugin.name}`);
      } else {
        onPluginLoaded(nativeTrackIndex, slotIndex, plugin);
        setSlotIndex((prev) => Math.min(7, prev + 1));
        onClose();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || `Error loading ${plugin.name}`);
    } finally {
      setLoadingId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plugins.filter((p) => {
      if (filterType === 'instrument' && !p.isInstrument) return false;
      if (filterType === 'effect' && p.isInstrument) return false;
      if (filterType === 'favorites' && !favorites.includes(p.identifier)) return false;
      if (filterFormat !== 'all' && (p.format || 'VST3').toLowerCase() !== filterFormat.toLowerCase()) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.manufacturer.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q)
      );
    });
  }, [plugins, search, filterType, filterFormat, favorites]);

  if (!isOpen) return null;

  const progressPct = scanProgress && scanProgress.totalFiles > 0
    ? Math.min(100, Math.round((scanProgress.currentIndex / scanProgress.totalFiles) * 100))
    : 0;

  return (
    <div
      className={`fixed inset-0 ${isPinnedOnTop ? 'z-[9600]' : 'z-[230]'} ${
        isDetachedFloat
          ? 'pointer-events-none flex items-start justify-end p-6'
          : 'bg-black/75 backdrop-blur-sm flex items-center justify-center p-4'
      }`}
      onClick={isDetachedFloat ? undefined : onClose}
    >
      <div
        className={`pointer-events-auto ${
          isDetachedFloat ? 'w-[540px] max-h-[82vh]' : 'w-full max-w-3xl max-h-[86vh]'
        } flex flex-col smokey-panel border border-cyan-500/40 rounded-2xl shadow-[0_28px_70px_rgba(0,0,0,0.95)] overflow-hidden font-mono text-xs text-gray-200`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#0e101c] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5">
            <Plug className="w-4 h-4 text-cyan-400" />
            <div>
              <h3 className="text-sm font-bold text-cyan-300">Plugin Browser ({supportedFormats.join(' / ')})</h3>
              <p className="text-[10px] text-gray-400">
                Target: <span className="text-emerald-300 font-bold">{activeTrackName}</span> • Slot {slotIndex + 1} •{' '}
                {hasVst2Support ? (
                  <span className="text-purple-300 font-bold">VST3 / LV2 / VST2 Active</span>
                ) : (
                  <span
                    className="text-amber-300/90"
                    title="VST2 (.dll) hosting requires building with -DVST2_SDK_PATH=<Steinberg VST2 SDK>"
                  >
                    VST3 &amp; LV2 Active (VST2 requires SDK)
                  </span>
                )}
              </p>
            </div>
          </div>

            <div className="flex flex-wrap items-center gap-2">
              {!hasVst2Support && (() => {
                const wrapperPlugin = plugins.find((p) =>
                  /element|carla|patchwork|metaplugin|bidule/i.test(p.name)
                );
                return wrapperPlugin ? (
                  <button
                    type="button"
                    onClick={() => void handleLoad(wrapperPlugin)}
                    className="px-2 py-1 rounded bg-purple-600/30 hover:bg-purple-500/50 border border-purple-400/60 text-purple-100 text-[10px] font-bold transition"
                    title={`Load ${wrapperPlugin.name} VST3 wrapper to host legacy .dll VST2 plugins immediately (Zero-SDK)`}
                  >
                    🧩 Load VST2 Wrapper ({wrapperPlugin.name})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleBrowsePluginFile()}
                    className="px-2 py-1 rounded bg-amber-950/60 hover:bg-amber-900/70 border border-amber-500/40 text-amber-200 text-[10px] font-bold transition"
                    title="Zero-SDK VST2 Hosting: Install free Kushview Element VST3 or Carla VST3, then click here to load it and host any legacy .dll VST2 inside NeuroMod"
                  >
                    🧩 Host VST2 via Element/Carla VST3
                  </button>
                );
              })()}
              <button
                type="button"
                onClick={() => setIsPinnedOnTop((v) => !v)}
              className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                isPinnedOnTop
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  : 'bg-[#141826] border-white/10 text-gray-400 hover:text-white'
              }`}
              title="Toggle Always-on-Top"
            >
              📌 {isPinnedOnTop ? 'On Top' : 'Pin'}
            </button>
            <button
              type="button"
              onClick={() => setIsDetachedFloat((v) => !v)}
              className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                isDetachedFloat
                  ? 'bg-fuchsia-500/25 border-fuchsia-400/60 text-fuchsia-200'
                  : 'bg-[#141826] border-white/10 text-gray-400 hover:text-white'
              }`}
              title="Detach as non-blocking floating window so you can interact with the DAW behind it"
            >
              {isDetachedFloat ? '↙ Dock' : '↗ Detach'}
            </button>
            <button
              onClick={handleBrowsePluginFile}
              disabled={isBrowsingFile || loadingId !== null}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-950/90 hover:bg-emerald-900 border border-emerald-500/50 text-emerald-200 text-[11px] font-bold flex items-center space-x-1 transition disabled:opacity-50"
              title="Browse and immediately load a .vst3 / .lv2 / .dll file directly"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{isBrowsingFile ? 'Opening...' : 'Browse .vst3...'}</span>
            </button>

            <button
              onClick={() => setShowFolders(prev => !prev)}
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center space-x-1 transition ${
                showFolders
                  ? 'bg-purple-900/70 border-purple-400 text-purple-200'
                  : 'bg-white/5 border-white/10 text-gray-300 hover:text-white'
              }`}
              title="Manage custom VST2 / VST3 / LV2 scan directories"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Folders</span>
            </button>

            {isScanning ? (
              <button
                onClick={handleStopScan}
                className="px-3 py-1.5 rounded-lg bg-red-950 hover:bg-red-900 border border-red-500/60 text-red-200 font-bold flex items-center space-x-1.5 transition"
                title="Cancel the running plugin scan"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop Scan</span>
              </button>
            ) : (
              <button
                onClick={() => void handleScan(false)}
                className="px-3 py-1.5 rounded-lg bg-cyan-950 hover:bg-cyan-900 border border-cyan-500/50 text-cyan-300 font-bold flex items-center space-x-1.5 transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Scan Plugins</span>
              </button>
            )}

            <button onClick={onClose} className="p-1.5 rounded hover:bg-white/10 text-gray-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Scan Progress Bar */}
        {isScanning && scanProgress && (
          <div className="px-5 py-2.5 bg-[#0b1322] border-b border-cyan-500/30 space-y-1.5 text-[10px]">
            <div className="flex items-center justify-between text-cyan-200">
              <span className="truncate pr-3 font-bold">
                Scanning{scanProgress.totalFiles > 0 ? ` ${scanProgress.currentIndex}/${scanProgress.totalFiles}` : ''}:{' '}
                <span className="text-emerald-300">{scanProgress.currentFile || '...'}</span>
              </span>
              <span className="flex-shrink-0 text-gray-400">
                {scanProgress.foundCount} found{scanProgress.failedCount > 0 ? ` • ${scanProgress.failedCount} skipped` : ''}
              </span>
            </div>
            <div className="w-full h-1.5 bg-black/60 rounded-full overflow-hidden border border-white/10">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-150"
                style={{ width: `${scanProgress.totalFiles > 0 ? progressPct : 20}%` }}
              />
            </div>
          </div>
        )}

        {/* Collapsible Custom Plugin Folders Manager */}
        {showFolders && (
          <div className="px-5 py-3 bg-[#111320] border-b border-purple-500/30 space-y-2 text-[10px]">
            <div className="flex items-center justify-between">
              <span className="text-purple-300 font-bold uppercase">Plugin Scan Directories (64-bit VST3 / LV2 / VST2)</span>
              <div className="flex items-center space-x-2">
                <button
                  onClick={handleBrowseFolder}
                  className="px-2.5 py-1 rounded bg-purple-900/70 hover:bg-purple-800 border border-purple-400/50 text-purple-100 font-bold flex items-center space-x-1"
                >
                  <FolderOpen className="w-3 h-3" />
                  <span>Browse Folder...</span>
                </button>
                <button
                  onClick={() => void handleScan(true)}
                  disabled={isScanning}
                  className="px-2.5 py-1 rounded bg-cyan-950 hover:bg-cyan-900 border border-cyan-500/40 text-cyan-200 font-bold disabled:opacity-50"
                  title="Clear plugin cache and force full out-of-process rescan"
                >
                  Force Full Rescan
                </button>
              </div>
            </div>
            <div className="flex space-x-2">
              <input
                type="text"
                value={newFolderInput}
                onChange={(e) => setNewFolderInput(e.target.value)}
                placeholder="e.g. C:\Program Files\Common Files\VST3 or D:\Audio\VST3"
                className="flex-1 smokey-well border border-white/10 rounded px-2.5 py-1 text-xs text-cyan-200 outline-none focus:border-purple-400"
              />
              <button
                onClick={handleAddFolder}
                className="px-3 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white font-bold"
              >
                + Add Path
              </button>
            </div>
            <div className="max-h-24 overflow-y-auto space-y-1 custom-scrollbar">
              {scanPaths.map((p) => (
                <div key={p} className="flex items-center justify-between px-2 py-1 rounded bg-black/40 border border-white/5 text-gray-300">
                  <span className="truncate pr-2">{p}</span>
                  <button
                    onClick={() => handleRemoveFolder(p)}
                    className="text-gray-500 hover:text-red-400 p-0.5"
                    title="Remove custom scan path"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Blacklist Notice Banner */}
        {blacklisted.length > 0 && (
          <div className="mx-5 mt-3 px-3 py-2 rounded-lg bg-amber-950/60 border border-amber-500/40 text-amber-200 text-[10px] flex items-center justify-between gap-2">
            <span className="flex items-center space-x-1.5 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
              <span className="truncate">
                {blacklisted.length} incompatible or crashed plugin file(s) skipped safely during scan.
              </span>
            </span>
            <button
              onClick={handleResetBlacklist}
              disabled={isScanning}
              className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-100 font-bold flex-shrink-0 disabled:opacity-50"
            >
              Reset Blacklist &amp; Rescan
            </button>
          </div>
        )}

        {/* Search, Filter, Track & Slot Target */}
        <div className="px-5 py-3 bg-[#0a0c14] border-b border-white/10 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search plugins, manufacturers, categories..."
              className="w-full smokey-well border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-cyan-200 outline-none focus:border-cyan-400"
            />
          </div>

          <div className="flex items-center space-x-1 smokey-well p-0.5 rounded-lg border border-white/10 text-[10px]">
            {(['all', 'instrument', 'effect', 'favorites'] as const).map((ft) => (
              <button
                key={ft}
                onClick={() => setFilterType(ft)}
                className={`px-2 py-1 rounded capitalize transition ${
                  filterType === ft ? 'bg-cyan-500 text-black font-bold' : 'text-gray-400 hover:text-white'
                }`}
              >
                {ft === 'all' ? 'All' : ft === 'instrument' ? 'Synths' : ft === 'effect' ? 'FX' : '★ Favs'}
              </button>
            ))}
          </div>

          <select
            value={filterFormat}
            onChange={(e) => setFilterFormat(e.target.value)}
            className="bg-[#121420] border border-white/10 rounded-lg px-2 py-1 text-[10px] text-purple-300 outline-none"
            title="Filter by plugin format"
          >
            <option value="all">All Formats</option>
            <option value="VST3">VST3</option>
            <option value="LV2">LV2</option>
            <option value="VST" disabled={!hasVst2Support}>
              {hasVst2Support ? 'VST2' : 'VST2 (SDK req.)'}
            </option>
          </select>

          {tracks && tracks.length > 0 && (
            <select
              value={selectedTrackIndex}
              onChange={(e) => setSelectedTrackIndex(Number(e.target.value))}
              className="bg-[#121420] border border-white/10 rounded-lg px-2 py-1 text-[10px] text-cyan-300 outline-none max-w-[140px]"
              title="Target track"
            >
              {tracks.map((t, idx) => (
                <option key={t.id} value={idx}>
                  Trk {idx + 1}: {t.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={slotIndex}
            onChange={(e) => setSlotIndex(Number(e.target.value))}
            className="bg-[#121420] border border-white/10 rounded-lg px-2 py-1 text-[10px] text-emerald-300 outline-none"
          >
            <option value={0}>Slot 1</option>
            <option value={1}>Slot 2</option>
            <option value={2}>Slot 3</option>
            <option value={3}>Slot 4</option>
            <option value={4}>Slot 5</option>
            <option value={5}>Slot 6</option>
            <option value={6}>Slot 7</option>
            <option value={7}>Slot 8</option>
          </select>

          <label className="flex items-center space-x-1 text-[10px] text-gray-300 cursor-pointer select-none pl-1">
            <input
              type="checkbox"
              checked={autoOpenEditor}
              onChange={(e) => setAutoOpenEditor(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>Auto-open UI</span>
          </label>
        </div>

        {statusMsg && !errorMsg && (
          <div className="mx-5 mt-3 px-3 py-2 rounded-lg bg-cyan-950/60 border border-cyan-500/40 text-cyan-200 text-[11px]">
            {statusMsg}
          </div>
        )}

        {errorMsg && (
          <div className="mx-5 mt-3 px-3 py-2 rounded-lg bg-red-950/70 border border-red-500/50 text-red-200 text-[11px]">
            ⚠️ {errorMsg}
          </div>
        )}

        {/* Visual 8-Slot Target Insert Chain Rack (S1-S8) */}
        <div className="px-5 py-2 bg-[#0d101c] border-b border-white/10 flex items-center gap-2 text-[10px]">
          <span className="text-gray-400 uppercase font-bold shrink-0">Insert Rack (8):</span>
          <div className="grid grid-cols-4 gap-1.5 flex-1">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => {
              const occupied = trackOccupiedSlots.find((s) => s.slotIndex === idx);
              const isSelected = slotIndex === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSlotIndex(idx)}
                  className={`px-2 py-1 rounded border text-left truncate transition ${
                    isSelected
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 font-bold'
                      : occupied
                      ? 'bg-purple-950/50 border-purple-500/40 text-purple-200 hover:border-purple-400'
                      : 'bg-black/30 border-white/10 text-gray-500 hover:text-gray-300'
                  }`}
                  title={occupied ? `Slot ${idx + 1}: ${occupied.name} (Click to replace)` : `Target Empty Slot ${idx + 1}`}
                >
                  <span className="text-[9px] opacity-70 mr-1">S{idx + 1}</span>
                  <span>{occupied ? occupied.name : 'Empty'}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Plugin List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-1.5 custom-scrollbar">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-gray-500 space-y-2.5">
              <Cpu className="w-8 h-8 mx-auto text-gray-600" />
              <div>{isScanning ? 'Scanning installed plugins...' : 'No plugins found matching your filter.'}</div>
              <div className="flex items-center justify-center gap-2">
                {!isScanning && (
                  <button
                    onClick={() => void handleScan(false)}
                    className="px-3 py-1.5 rounded bg-cyan-950/80 hover:bg-cyan-900 text-cyan-300 border border-cyan-500/40"
                  >
                    Scan Plugins
                  </button>
                )}
                <button
                  onClick={handleBrowsePluginFile}
                  className="px-3 py-1.5 rounded bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-500/40"
                >
                  Browse .vst3 / .lv2 Bundle...
                </button>
              </div>
            </div>
          ) : (
            filtered.map((plugin) => {
              const isFav = favorites.includes(plugin.identifier);
              return (
              <div
                key={plugin.identifier}
                draggable
                onDragStart={(e) => {
                  setPluginDragData(e.dataTransfer, {
                    identifier: plugin.identifier,
                    name: plugin.name,
                    manufacturer: plugin.manufacturer,
                    format: plugin.format,
                    isInstrument: plugin.isInstrument,
                    filePath: plugin.fileOrIdentifier,
                  });
                }}
                onDoubleClick={() => void handleLoad(plugin)}
                className="p-2.5 rounded-xl bg-[#121622] border border-white/10 hover:border-cyan-400/50 flex items-center justify-between transition cursor-grab active:cursor-grabbing"
                title="Double-click to load or drag directly onto any Mixer channel strip"
              >
                <div className="min-w-0 pr-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavorite(plugin.identifier);
                    }}
                    className={`p-1 rounded transition ${isFav ? 'text-amber-400' : 'text-gray-600 hover:text-amber-300'}`}
                    title={isFav ? 'Remove from favorites' : 'Add to favorites'}
                  >
                    <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center space-x-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                          plugin.isInstrument
                            ? 'bg-purple-950 text-purple-300 border border-purple-500/40'
                            : 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                        }`}
                      >
                        {plugin.isInstrument ? 'Synth' : 'FX'}
                      </span>
                      <span className="font-bold text-gray-100 truncate">{plugin.name}</span>
                      <span className="text-[9px] px-1 rounded bg-white/5 text-cyan-300 border border-white/10">
                        {plugin.format || 'VST3'}
                      </span>
                    </div>
                    <div className="text-[10px] text-gray-400 mt-0.5 truncate" title={plugin.fileOrIdentifier || plugin.identifier}>
                      {plugin.manufacturer || 'Unknown Vendor'} • {plugin.category || (plugin.isInstrument ? 'Instrument' : 'Effect')}
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => handleLoad(plugin)}
                  disabled={loadingId === plugin.identifier}
                  className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-black font-bold flex items-center space-x-1 flex-shrink-0 transition disabled:opacity-50"
                >
                  {loadingId === plugin.identifier ? (
                    <RefreshCw className="w-3 h-3 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3 h-3" />
                  )}
                  <span>{loadingId === plugin.identifier ? 'Loading...' : `Load S${slotIndex + 1}`}</span>
                </button>
              </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-2.5 bg-[#0a0c14] border-t border-white/10 flex items-center justify-between text-[10px] text-gray-400">
          <span className="flex items-center space-x-1">
            <Sparkles className="w-3 h-3 text-cyan-400" />
            <span>{filtered.length} plugin{filtered.length === 1 ? '' : 's'} available</span>
          </span>
          <span>Out-of-process 64-bit VST3 &amp; LV2 scanner • Direct .vst3 browse supported</span>
        </div>
      </div>
    </div>
  );
};
