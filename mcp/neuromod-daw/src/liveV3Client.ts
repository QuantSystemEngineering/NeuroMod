import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export interface V3BridgeDiscovery {
  host: string;
  port: number;
  token: string;
  version?: string;
}

export class LiveV3Client {
  private nextId = 1;

  public getDiscoveryPath(): string {
    const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, "NeuroMod v3", "mcp_bridge.json");
  }

  public readDiscovery(): V3BridgeDiscovery {
    const p = this.getDiscoveryPath();
    if (!existsSync(p)) {
      throw new Error(
        `NeuroMod v3 live MCP bridge not found (${p}). Launch NeuroMod v3 first so its localhost MCP bridge starts.`,
      );
    }
    const raw = JSON.parse(readFileSync(p, "utf8")) as Partial<V3BridgeDiscovery>;
    if (!raw.port || !raw.token) {
      throw new Error(`Invalid NeuroMod v3 MCP bridge discovery file at ${p}`);
    }
    return {
      host: raw.host || "127.0.0.1",
      port: raw.port,
      token: raw.token,
      version: raw.version,
    };
  }

  public async call<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs = 15000): Promise<T> {
    const disc = this.readDiscovery();
    const id = this.nextId++;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`http://${disc.host}:${disc.port}/rpc`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${disc.token}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: ctrl.signal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`NeuroMod v3 bridge HTTP ${res.status}: ${text || res.statusText}`);
      }
      const json = (await res.json()) as { result?: T; error?: { code?: number; message?: string } };
      if (json.error) {
        throw new Error(json.error.message || `NeuroMod v3 RPC error ${json.error.code ?? -1}`);
      }
      return json.result as T;
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        throw new Error(`NeuroMod v3 RPC '${method}' timed out after ${timeoutMs}ms`);
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
}
