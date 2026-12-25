#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readFileSync, mkdirSync, writeFileSync, renameSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { DaemonClient } from "./daemonClient.js";
import { LiveV3Client } from "./liveV3Client.js";
import { searchCatalog, executeCodeMode } from "./codeMode.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = process.env.NEUROMOD_ROOT ?? path.resolve(here, "..", "..", "..");
const cliPath = process.env.NEUROMOD_CLI_PATH ?? path.join(repoRoot, "build", "Debug", "dsgnrg-cli.exe");
const exportsDir = path.resolve(process.env.NEUROMOD_EXPORT_DIR ?? path.join(repoRoot, "exports"));
mkdirSync(exportsDir, { recursive: true });

const engine = new DaemonClient(cliPath);
const liveV3 = new LiveV3Client();

/** Resolve an output path and keep it inside the exports directory. */
function safeOut(p: string): string {
  const abs = path.resolve(path.isAbsolute(p) ? p : path.join(exportsDir, p));
  const rel = path.relative(exportsDir, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Output path must be inside ${exportsDir}`);
  }
  return abs;
}

/** Resolve an input path and keep it inside the repo or exports directory. */
function safeIn(p: string): string {
  const abs = path.resolve(p);
  for (const root of [repoRoot, exportsDir]) {
    const rel = path.relative(root, abs);
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) return abs;
  }
  throw new Error(`Input path must be inside the NeuroMod workspace (${repoRoot})`);
}

/** Unified DAW SDK injected into the Cloudflare Code Mode `execute` sandbox. */
const dawSdk = {
  v3: {
    ping: () => liveV3.call("v3.ping"),
    getSessionState: (opts: { compact?: boolean; onlySoloed?: boolean } = {}) =>
      liveV3.call("v3.getSessionState", opts),
    batch: (ops: Array<{ method: string; params?: Record<string, unknown> }>) =>
      liveV3.call("v3.batch", { ops }),
    execDsl: (params: { script: string; label?: string; dryRun?: boolean }) =>
      liveV3.call("v3.execDsl", params),
    setTransport: (params: { action?: "play" | "stop" | "record"; bpm?: number; loop?: boolean }) =>
      liveV3.call("v3.setTransport", params),
    setLoop: (params: { startBeat: number; endBeat: number; enabled?: boolean }) =>
      liveV3.call("v3.setLoop", params),
    setPlayhead: (params: { beat: number }) => liveV3.call("v3.setPlayhead", params),
    addTempoChange: (params: { beat: number; bpm: number }) => liveV3.call("v3.addTempoChange", params),
    addTrack: (params: { name?: string } = {}) => liveV3.call("v3.addTrack", params),
    renameTrack: (params: { trackIndex: number; name: string }) => liveV3.call("v3.renameTrack", params),
    setTrackMixer: (params: {
      trackIndex: number;
      volumeDb?: number;
      volumeGain?: number;
      pan?: number;
      muted?: boolean;
      solo?: boolean;
      frozen?: boolean;
    }) => liveV3.call("v3.setTrackMixer", params),
    setTrackEq: (params: {
      trackIndex: number;
      lowGainDb?: number;
      midGainDb?: number;
      highGainDb?: number;
      hpHz?: number;
      lpHz?: number;
      phaseInvert?: number;
    }) => liveV3.call("v3.setTrackEq", params),
    setTrackAuxSend: (params: { trackIndex: number; busNum: number; gainDb: number }) =>
      liveV3.call("v3.setTrackAuxSend", params),
    getMidiNotes: (params: { trackIndex: number }) => liveV3.call("v3.getMidiNotes", params),
    writeMidiClip: (params: {
      trackIndex: number;
      clipName?: string;
      startBeat?: number;
      lengthBeats?: number;
      clearExisting?: boolean;
      notes: Array<{ pitch: number; startBeat: number; lengthBeats: number; velocity?: number }>;
    }) => liveV3.call("v3.writeMidiClip", params),
    deleteClip: (params: { trackIndex: number; clipId: string }) => liveV3.call("v3.deleteClip", params),
    setClipWarp: (params: {
      trackIndex: number;
      clipId: string;
      autoTempo?: boolean;
      speedRatio?: number;
      pitchChange?: number;
    }) => liveV3.call("v3.setClipWarp", params),
    importAudio: (params: { trackIndex: number; filePath: string; startBeat?: number }) =>
      liveV3.call("v3.importAudio", params),
    listPlugins: () => liveV3.call("v3.listPlugins"),
    loadPlugin: (params: { trackIndex: number; pluginType: string; insertIndex?: number }) =>
      liveV3.call("v3.loadPlugin", params),
    unloadPlugin: (params: { trackIndex: number; pluginIndex: number }) => liveV3.call("v3.unloadPlugin", params),
    setPluginBypass: (params: { trackIndex: number; pluginIndex: number; bypassed: boolean }) =>
      liveV3.call("v3.setPluginBypass", params),
    movePlugin: (params: { trackIndex: number; fromIndex: number; toIndex: number }) =>
      liveV3.call("v3.movePlugin", params),
    getPluginParams: (params: { trackIndex: number; pluginIndex?: number }) =>
      liveV3.call("v3.getPluginParams", params),
    setPluginParam: (params: { trackIndex: number; pluginIndex?: number; paramId: string; value: number }) =>
      liveV3.call("v3.setPluginParam", params),
    setAutomationPoint: (params: {
      trackIndex: number;
      pluginIndex?: number;
      paramId: string;
      beat: number;
      value: number;
    }) => liveV3.call("v3.setAutomationPoint", params),
    looperGetState: () => liveV3.call("v3.looperGetState"),
    looperAction: (params: { slotIndex: number; action: string }) => liveV3.call("v3.looperAction", params),
    looperVolume: (params: { slotIndex: number; volume: number }) => liveV3.call("v3.looperVolume", params),
    looperRetroGrab: (params: { slotIndex: number; bars?: number }) => liveV3.call("v3.looperRetroGrab", params),
    undo: () => liveV3.call("v3.undo"),
    redo: () => liveV3.call("v3.redo"),
    saveEdit: (params: { filePath?: string } = {}) => liveV3.call("v3.saveEdit", params),
    renderWav: (params: { outputPath?: string; durationSeconds?: number } = {}) =>
      liveV3.call("v3.renderWav", params),
    getDebugLog: (params: { limit?: number; subsystem?: string } = {}) => liveV3.call("v3.getDebugLog", params),
    clearDebugLog: () => liveV3.call("v3.clearDebugLog"),
  },
  headless: {
    status: () => engine.call("engine.status"),
    getParameter: (paramId: string) => engine.call("engine.getParameter", { paramId }),
    setParameter: (paramId: string, value: number) => engine.call("engine.setParameter", { paramId, value }),
    setTransport: (params: { action?: string; bpm?: number; seekSample?: number }) =>
      engine.call("engine.setTransport", params),
    setGenre: (genre: string) => engine.call("engine.setGenre", { genre }),
    generate: (params: { genre?: string; bpm?: number; complexity?: number; rootKey?: number } = {}) =>
      engine.call("engine.generate", params),
    loadProject: (filePath: string) => engine.call("engine.loadProjectFile", { filePath: safeIn(filePath) }),
    loadBreak: (filePath: string) => engine.call("engine.loadBreakFile", { filePath: safeIn(filePath) }),
    exportMidi: (params: { outputPath: string; bars?: number }) =>
      engine.call("engine.exportMidi", { outputPath: safeOut(params.outputPath), bars: params.bars }),
    exportWav: (params: {
      outputPath: string;
      sampleRate?: number;
      bitDepth?: number;
      tailSeconds?: number;
      applyLimiter?: boolean;
    }) => engine.call("engine.exportWav", { ...params, outputPath: safeOut(params.outputPath) }),
    exportStems: (params: {
      outputDir?: string;
      prefix?: string;
      sampleRate?: number;
      bitDepth?: number;
      tailSeconds?: number;
    } = {}) =>
      engine.call("engine.exportStems", {
        ...params,
        outputDir: safeOut(params.outputDir ?? "stems"),
      }),
  },
  pushToLiveLegacy: (params: {
    bpm?: number;
    genre?: string;
    parameters?: Record<string, number>;
    message?: string;
  }) => {
    const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    const syncDir = path.join(appData, "NeuroMod");
    mkdirSync(syncDir, { recursive: true });
    const syncFile = path.join(syncDir, "mcp_live_sync.json");
    const tmpFile = `${syncFile}.tmp.${Date.now()}`;
    const payload = {
      timestamp: Date.now(),
      bpm: params.bpm,
      genre: params.genre,
      parameters: params.parameters ?? {},
      message: params.message ?? "MCP Live Sync",
    };
    writeFileSync(tmpFile, JSON.stringify(payload, null, 2), "utf8");
    renameSync(tmpFile, syncFile);
    return { pushed: true, syncFile, payload };
  },
};

// ============================================================================
// Cloudflare Code Mode MCP Server v3.0 — 2 Tools Total (search + execute)
// ============================================================================
const server = new McpServer({ name: "neuromod-daw", version: "3.0.0" });

server.tool(
  "search",
  "Discover NeuroMod DAW SDK methods (daw.v3.* for live Tracktion Engine GUI, daw.headless.* for CLI/export). Call with keywords like 'midi', 'mixer', 'plugin', 'looper', 'export', or 'all'.",
  {
    query: z.string().describe("Keyword(s) to search (e.g. 'midi', 'mixer', 'plugin', 'looper', 'export', 'all')"),
    limit: z.number().int().min(1).max(50).optional(),
  },
  async ({ query, limit }) => ({
    content: [{ type: "text", text: searchCatalog(query, limit ?? 12) }],
  }),
);

server.tool(
  "execute",
  "Run a sandboxed async JS snippet with the `daw` SDK (`daw.v3.*` and `daw.headless.*`) to batch multiple DAW operations in 1 call. Return a compact summary value.",
  {
    code: z.string().describe("Async JS body using `await daw.v3.*` or `await daw.headless.*`, ending with `return ...;`"),
    timeoutMs: z.number().int().min(500).max(60000).optional(),
  },
  async ({ code, timeoutMs }) => {
    const res = await executeCodeMode(code, dawSdk, timeoutMs ?? 15000);
    return {
      isError: !res.ok,
      content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
    };
  },
);

server.resource("status", "neuromod://status", async (uri) => {
  let text: string;
  try {
    text = JSON.stringify(await engine.call("engine.status"), null, 2);
  } catch (e) {
    text = e instanceof Error ? e.message : String(e);
  }
  return { contents: [{ uri: uri.href, mimeType: "application/json", text }] };
});

server.resource("knowledgebase", "neuromod://docs/knowledgebase", async (uri) => {
  let text: string;
  try {
    text = readFileSync(path.join(repoRoot, "docs", "KNOWLEDGEBASE.md"), "utf8");
  } catch (e) {
    text = e instanceof Error ? e.message : String(e);
  }
  return { contents: [{ uri: uri.href, mimeType: "text/markdown", text }] };
});

const shutdown = () => {
  engine.dispose();
  setTimeout(() => process.exit(0), 700).unref();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.stdin.on("close", shutdown);

const transport = new StdioServerTransport();
await server.connect(transport);
