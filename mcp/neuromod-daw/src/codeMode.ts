import vm from "node:vm";

export interface CatalogEntry {
  api: string;
  tags: string[];
  sig: string;
  desc: string;
}

export const DAW_API_CATALOG: CatalogEntry[] = [
  // --- Live NeuroMod v3 (Tracktion Engine over 127.0.0.1:17400) ---
  { api: "daw.v3.ping", tags: ["v3", "status", "health", "bridge"], sig: "await daw.v3.ping()", desc: "Check live NeuroMod v3 bridge status, port, and track count." },
  { api: "daw.v3.getSessionState", tags: ["v3", "session", "tracks", "solo", "mute", "bpm", "state"], sig: "await daw.v3.getSessionState({ compact?: true, onlySoloed?: false })", desc: "Read live BPM, transport, playhead, and tracks. Pass compact:true or onlySoloed:true for minimal tokens." },
  { api: "daw.v3.batch", tags: ["v3", "batch", "transaction", "undo"], sig: "await daw.v3.batch([{ method: 'v3.setTrackMixer', params: { trackIndex: 0, volumeDb: -2 } }, ...])", desc: "Execute multiple v3 RPCs in 1 HTTP call & 1 Undo transaction." },
  { api: "daw.v3.execDsl", tags: ["v3", "dsl", "magda", "undo", "chaos", "mod", "break", "synth", "dryrun"], sig: "await daw.v3.execDsl({ script: 'transport bpm=174\\nsynth reese set cutoff=1800 drive=0.6', label?: 'AI Edit', dryRun?: false })", desc: "Execute a MAGDA-style deterministic, undoable symbolic DSL script on the live Tracktion Edit (supports dryRun preview)." },
  { api: "daw.v3.setTransport", tags: ["v3", "transport", "play", "stop", "record", "bpm", "loop"], sig: "await daw.v3.setTransport({ action?: 'play'|'stop'|'record', bpm?: number, loop?: boolean })", desc: "Control live transport, BPM, and loop toggle." },
  { api: "daw.v3.setLoop", tags: ["v3", "loop", "transport"], sig: "await daw.v3.setLoop({ startBeat: number, endBeat: number, enabled?: boolean })", desc: "Set loop start/end in beats." },
  { api: "daw.v3.setPlayhead", tags: ["v3", "playhead", "seek", "transport"], sig: "await daw.v3.setPlayhead({ beat: number })", desc: "Move playhead to beat position." },
  { api: "daw.v3.addTempoChange", tags: ["v3", "tempo", "bpm", "automation"], sig: "await daw.v3.addTempoChange({ beat: number, bpm: number })", desc: "Insert a tempo automation point at beat." },
  { api: "daw.v3.addTrack", tags: ["v3", "track", "arrange"], sig: "await daw.v3.addTrack({ name?: string })", desc: "Append a new track to the live Edit." },
  { api: "daw.v3.renameTrack", tags: ["v3", "track", "rename"], sig: "await daw.v3.renameTrack({ trackIndex: number, name: string })", desc: "Rename a track." },
  { api: "daw.v3.setTrackMixer", tags: ["v3", "mixer", "volume", "pan", "mute", "solo", "freeze"], sig: "await daw.v3.setTrackMixer({ trackIndex, volumeDb?, volumeGain?, pan?, muted?, solo?, frozen? })", desc: "Set track volume, pan (-1..1), mute, solo, or freeze." },
  { api: "daw.v3.setTrackEq", tags: ["v3", "eq", "mixer", "filter", "phase"], sig: "await daw.v3.setTrackEq({ trackIndex, lowGainDb?, midGainDb?, highGainDb?, hpHz?, lpHz?, phaseInvert? })", desc: "Edit 4-band Channel Strip EQ & phase invert on a track." },
  { api: "daw.v3.setTrackAuxSend", tags: ["v3", "aux", "send", "mixer", "reverb", "delay"], sig: "await daw.v3.setTrackAuxSend({ trackIndex, busNum: 0..3, gainDb: -60..6 })", desc: "Set Aux Send bus level in dB." },
  { api: "daw.v3.getMidiNotes", tags: ["v3", "midi", "notes", "clip", "read"], sig: "await daw.v3.getMidiNotes({ trackIndex: number })", desc: "Read all MIDI clips and notes on a track." },
  { api: "daw.v3.writeMidiClip", tags: ["v3", "midi", "notes", "clip", "compose", "write"], sig: "await daw.v3.writeMidiClip({ trackIndex, clipName?, startBeat?, lengthBeats?, clearExisting?, notes: [{ pitch, startBeat, lengthBeats, velocity }] })", desc: "Write a MIDI clip directly onto a live track (syncs to Tracktion + React MIDI Arrange, undoable)." },
  { api: "daw.v3.deleteClip", tags: ["v3", "clip", "delete"], sig: "await daw.v3.deleteClip({ trackIndex: number, clipId: string })", desc: "Delete a MIDI or audio clip by ID." },
  { api: "daw.v3.setClipWarp", tags: ["v3", "clip", "warp", "audio", "pitch", "stretch"], sig: "await daw.v3.setClipWarp({ trackIndex, clipId, autoTempo?, speedRatio?, pitchChange? })", desc: "Configure time-stretch/warp/pitch on an audio clip." },
  { api: "daw.v3.importAudio", tags: ["v3", "audio", "import", "wav", "mp3", "clip"], sig: "await daw.v3.importAudio({ trackIndex: number, filePath: string, startBeat?: number })", desc: "Import a WAV/MP3/FLAC file onto a track." },
  { api: "daw.v3.listPlugins", tags: ["v3", "plugin", "vst3", "list"], sig: "await daw.v3.listPlugins()", desc: "List scanned VST3/LV2 plugins." },
  { api: "daw.v3.loadPlugin", tags: ["v3", "plugin", "vst3", "synth", "fx", "load"], sig: "await daw.v3.loadPlugin({ trackIndex: number, pluginType: string, insertIndex?: number })", desc: "Load a built-in synth/FX (neuromod_neuroreese, reverb, comp, etc.) or VST3 plugin." },
  { api: "daw.v3.unloadPlugin", tags: ["v3", "plugin", "unload", "remove"], sig: "await daw.v3.unloadPlugin({ trackIndex: number, pluginIndex: number })", desc: "Remove a plugin slot from a track." },
  { api: "daw.v3.setPluginBypass", tags: ["v3", "plugin", "bypass"], sig: "await daw.v3.setPluginBypass({ trackIndex: number, pluginIndex: number, bypassed: boolean })", desc: "Bypass or enable a plugin slot." },
  { api: "daw.v3.movePlugin", tags: ["v3", "plugin", "reorder", "move"], sig: "await daw.v3.movePlugin({ trackIndex: number, fromIndex: number, toIndex: number })", desc: "Reorder a plugin slot." },
  { api: "daw.v3.getPluginParams", tags: ["v3", "plugin", "params", "synth", "cutoff"], sig: "await daw.v3.getPluginParams({ trackIndex: number, pluginIndex?: number })", desc: "List all automatable parameters (id, name, value, min, max) of a plugin." },
  { api: "daw.v3.setPluginParam", tags: ["v3", "plugin", "param", "synth", "cutoff", "sound"], sig: "await daw.v3.setPluginParam({ trackIndex: number, pluginIndex?: number, paramId: string, value: number })", desc: "Set any automatable parameter on a built-in synth or VST3 plugin." },
  { api: "daw.v3.setAutomationPoint", tags: ["v3", "automation", "curve", "param"], sig: "await daw.v3.setAutomationPoint({ trackIndex: number, pluginIndex?: number, paramId: string, beat: number, value: number })", desc: "Add an automation curve point at a beat position." },
  { api: "daw.v3.looperGetState", tags: ["v3", "looper", "state"], sig: "await daw.v3.looperGetState()", desc: "Inspect all 8 Live Looper slots." },
  { api: "daw.v3.looperAction", tags: ["v3", "looper", "record", "play"], sig: "await daw.v3.looperAction({ slotIndex: 0..7, action: 'record'|'play'|'stop'|'overdub'|'clear'|'reverse' })", desc: "Trigger a Live Looper slot action." },
  { api: "daw.v3.looperVolume", tags: ["v3", "looper", "volume"], sig: "await daw.v3.looperVolume({ slotIndex: 0..7, volume: 0..1.5 })", desc: "Set Live Looper slot volume." },
  { api: "daw.v3.looperRetroGrab", tags: ["v3", "looper", "retro", "grab"], sig: "await daw.v3.looperRetroGrab({ slotIndex: 0..7, bars?: 1..8 })", desc: "Retrospectively grab the last N bars into a looper slot." },
  { api: "daw.v3.undo", tags: ["v3", "undo"], sig: "await daw.v3.undo()", desc: "Undo last edit in NeuroMod v3." },
  { api: "daw.v3.redo", tags: ["v3", "redo"], sig: "await daw.v3.redo()", desc: "Redo last undone edit in NeuroMod v3." },
  { api: "daw.v3.saveEdit", tags: ["v3", "save", "project"], sig: "await daw.v3.saveEdit({ filePath?: string })", desc: "Save the .tracktionedit session." },
  { api: "daw.v3.renderWav", tags: ["v3", "render", "wav", "export"], sig: "await daw.v3.renderWav({ outputPath?: string, durationSeconds?: number })", desc: "Render the live v3 session to stereo WAV." },
  { api: "daw.v3.getDebugLog", tags: ["v3", "debug", "log", "diagnostics"], sig: "await daw.v3.getDebugLog({ limit?: number, subsystem?: string })", desc: "Read recent live runtime diagnostics events." },
  { api: "daw.v3.clearDebugLog", tags: ["v3", "debug", "log"], sig: "await daw.v3.clearDebugLog()", desc: "Clear runtime diagnostics history." },

  // --- Headless CLI Engine (dsgnrg-cli.exe) ---
  { api: "daw.headless.status", tags: ["headless", "status", "cli"], sig: "await daw.headless.status()", desc: "Get headless engine status (tempo, transport, genre, params)." },
  { api: "daw.headless.getParameter", tags: ["headless", "param", "get"], sig: "await daw.headless.getParameter(paramId)", desc: "Read a headless engine parameter." },
  { api: "daw.headless.setParameter", tags: ["headless", "param", "set"], sig: "await daw.headless.setParameter(paramId, value)", desc: "Set a headless engine parameter." },
  { api: "daw.headless.setTransport", tags: ["headless", "transport", "bpm"], sig: "await daw.headless.setTransport({ action?, bpm?, seekSample? })", desc: "Control headless transport/BPM." },
  { api: "daw.headless.setGenre", tags: ["headless", "genre"], sig: "await daw.headless.setGenre('neurofunk'|'liquid'|'jungle'|'jumpup'|'halftime')", desc: "Set headless composition genre." },
  { api: "daw.headless.generate", tags: ["headless", "generate", "compose"], sig: "await daw.headless.generate({ genre?, bpm?, complexity?, rootKey? })", desc: "Generate a multi-track DNB composition in headless engine." },
  { api: "daw.headless.loadProject", tags: ["headless", "load", "project"], sig: "await daw.headless.loadProject(filePath)", desc: "Load a .neuromod/.json project inside workspace." },
  { api: "daw.headless.loadBreak", tags: ["headless", "break", "sample", "wav"], sig: "await daw.headless.loadBreak(filePath)", desc: "Load a break WAV into BreakSlicer Pro." },
  { api: "daw.headless.exportMidi", tags: ["headless", "export", "midi"], sig: "await daw.headless.exportMidi({ outputPath, bars? })", desc: "Export Type-1 MIDI into exports/." },
  { api: "daw.headless.exportWav", tags: ["headless", "export", "wav"], sig: "await daw.headless.exportWav({ outputPath, sampleRate?, bitDepth?, tailSeconds?, applyLimiter? })", desc: "Render stereo WAV into exports/." },
  { api: "daw.headless.exportStems", tags: ["headless", "export", "stems", "wav"], sig: "await daw.headless.exportStems({ outputDir?, prefix?, sampleRate?, bitDepth?, tailSeconds? })", desc: "Render discrete stem WAVs into exports/." },
  { api: "daw.pushToLiveLegacy", tags: ["legacy", "sync", "bpm", "push"], sig: "await daw.pushToLiveLegacy({ bpm?, genre?, parameters?, message? })", desc: "Write mcp_live_sync.json for legacy NeuroMod.exe / VST3." },
];

export function searchCatalog(query: string, limit = 12): string {
  const q = (query || "").trim().toLowerCase();
  const tokens = q.split(/\s+/).filter(Boolean);
  let matches = DAW_API_CATALOG;
  if (tokens.length > 0 && q !== "all" && q !== "*") {
    matches = DAW_API_CATALOG.filter((entry) => {
      const hay = `${entry.api} ${entry.tags.join(" ")} ${entry.desc}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
    // Fallback to OR matching if strict AND returned empty
    if (matches.length === 0) {
      matches = DAW_API_CATALOG.filter((entry) => {
        const hay = `${entry.api} ${entry.tags.join(" ")} ${entry.desc}`.toLowerCase();
        return tokens.some((t) => hay.includes(t));
      });
    }
  }
  const sliced = matches.slice(0, Math.max(1, Math.min(50, limit)));
  if (sliced.length === 0) {
    return `No DAW APIs matched "${query}". Try "v3", "midi", "mixer", "plugin", "looper", "headless", "export", or "all".`;
  }
  return sliced.map((e) => `- ${e.sig}\n  ${e.desc}`).join("\n");
}

export interface ExecuteResult {
  ok: boolean;
  result?: unknown;
  logs?: string[];
  error?: string;
}

const MAX_OUTPUT_CHARS = 16000;

export async function executeCodeMode(
  code: string,
  daw: Record<string, unknown>,
  timeoutMs = 15000,
): Promise<ExecuteResult> {
  const logs: string[] = [];
  const safeConsole = {
    log: (...args: unknown[]) => logs.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")),
    warn: (...args: unknown[]) => logs.push("[warn] " + args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")),
    error: (...args: unknown[]) => logs.push("[error] " + args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")),
  };

  // Locked-down VM context: no process, require, fs, fetch, or Buffer. Only `daw` + safe JS primitives.
  const sandbox = Object.create(null);
  sandbox.daw = daw;
  sandbox.console = safeConsole;
  sandbox.Math = Math;
  sandbox.JSON = JSON;
  sandbox.Date = Date;
  sandbox.Array = Array;
  sandbox.Object = Object;
  sandbox.Number = Number;
  sandbox.String = String;
  sandbox.Boolean = Boolean;
  sandbox.RegExp = RegExp;
  sandbox.Map = Map;
  sandbox.Set = Set;
  sandbox.Promise = Promise;
  sandbox.Error = Error;
  sandbox.parseInt = parseInt;
  sandbox.parseFloat = parseFloat;
  sandbox.isNaN = isNaN;
  sandbox.isFinite = isFinite;

  const ctx = vm.createContext(sandbox, {
    name: "NeuroModCodeMode",
    codeGeneration: { strings: false, wasm: false },
  });

  const wrapped = `(async () => {\n${code}\n})()`;
  const script = new vm.Script(wrapped, { filename: "neuromod-execute.js" });

  let timer: NodeJS.Timeout | undefined;
  try {
    const promise = script.runInContext(ctx, { timeout: Math.min(timeoutMs, 5000) }) as Promise<unknown>;
    const result = await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Execution timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);

    const serialized = JSON.stringify(result);
    const safeResult =
      serialized && serialized.length > MAX_OUTPUT_CHARS
        ? { truncated: true, preview: serialized.slice(0, MAX_OUTPUT_CHARS) + "...(truncated)" }
        : result;

    return {
      ok: true,
      result: safeResult,
      ...(logs.length > 0 ? { logs } : {}),
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      ...(logs.length > 0 ? { logs } : {}),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
