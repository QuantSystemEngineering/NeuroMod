import { spawn, ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";

type Pending = {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
};

/**
 * Talks JSON-RPC 2.0 (one JSON object per line) to `dsgnrg-cli.exe --rpc-stdio`.
 * The child process is spawned lazily on first call and killed on dispose().
 */
export class DaemonClient {
  private child?: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor(
    private readonly cliPath: string,
    private readonly timeoutMs = 120_000,
  ) {}

  private ensureStarted(): ChildProcessWithoutNullStreams {
    if (this.child && !this.child.killed && this.child.exitCode === null) return this.child;
    if (!existsSync(this.cliPath)) {
      throw new Error(
        `dsgnrg-cli not found at "${this.cliPath}". Build it (cmake --build build --target dsgnrg-cli) or set NEUROMOD_CLI_PATH.`,
      );
    }
    const child = spawn(this.cliPath, ["--rpc-stdio"], {
      cwd: path.dirname(this.cliPath),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const rl = readline.createInterface({ input: child.stdout });
    rl.on("line", (line) => this.onLine(line));
    child.stderr.on("data", () => {
      /* engine logs go to stderr; never to MCP stdout */
    });
    child.on("exit", () => {
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error("NeuroMod engine process exited unexpectedly"));
        this.pending.delete(id);
      }
      this.child = undefined;
    });
    this.child = child;
    return child;
  }

  private onLine(line: string): void {
    let msg: { id?: number; result?: unknown; error?: { code: number; message: string } };
    try {
      msg = JSON.parse(line);
    } catch {
      return; // ignore non-JSON banner/log lines
    }
    if (typeof msg.id !== "number") return;
    const p = this.pending.get(msg.id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(msg.id);
    if (msg.error) p.reject(new Error(`${msg.error.message} (code ${msg.error.code})`));
    else p.resolve(msg.result);
  }

  call(method: string, params?: Record<string, unknown>): Promise<unknown> {
    const child = this.ensureStarted();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out after ${this.timeoutMs} ms waiting for ${method}`));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params: params ?? {} }) + "\n");
    });
  }

  dispose(): void {
    if (this.child && this.child.exitCode === null) {
      try {
        this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 0, method: "engine.shutdown" }) + "\n");
      } catch {
        /* ignore */
      }
      setTimeout(() => this.child?.kill(), 500).unref();
    }
  }
}
