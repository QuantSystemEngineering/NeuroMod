/**
 * LocalOnnxSidecarService.ts (MAGENTA-004: Tier 2 Local Python/ONNX Sidecar Bridge)
 * Optional HTTP client for local DDSP timbre transfer, MT3 multi-instrument transcription,
 * and Magenta RealTime streaming (default http://127.0.0.1:8765) with graceful offline fallback.
 */

export interface SidecarHealth {
  online: boolean;
  endpoint: string;
  models: string[];
  latencyMs?: number;
  error?: string;
}

export interface Mt3NoteResult {
  note: number;
  start: number;
  duration: number;
  velocity: number;
  program?: number;
}

class LocalOnnxSidecarService {
  private baseUrl = 'http://127.0.0.1:8765';

  public getEndpoint(): string {
    return this.baseUrl;
  }

  public setEndpoint(url: string): void {
    this.baseUrl = url.replace(/\/+$/, '');
  }

  public async checkHealth(timeoutMs: number = 1500): Promise<SidecarHealth> {
    const t0 = performance.now();
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}/health`, { signal: ctrl.signal });
      if (!res.ok) {
        return { online: false, endpoint: this.baseUrl, models: [], error: `HTTP ${res.status}` };
      }
      const data = (await res.json()) as { models?: string[] };
      return {
        online: true,
        endpoint: this.baseUrl,
        models: Array.isArray(data.models) ? data.models : ['ddsp', 'mt3', 'magenta-rt'],
        latencyMs: Math.round(performance.now() - t0),
      };
    } catch (err) {
      return {
        online: false,
        endpoint: this.baseUrl,
        models: [],
        error: err instanceof Error ? err.message : 'Sidecar offline',
      };
    } finally {
      window.clearTimeout(timer);
    }
  }

  public async transcribeAudioMt3(audioBase64: string, bpm: number): Promise<{ success: boolean; notes: Mt3NoteResult[]; error?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/transcribe-mt3`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64, bpm }),
      });
      if (!res.ok) return { success: false, notes: [], error: `HTTP ${res.status}` };
      const data = (await res.json()) as { notes?: Mt3NoteResult[] };
      return { success: true, notes: Array.isArray(data.notes) ? data.notes : [] };
    } catch (err) {
      return { success: false, notes: [], error: err instanceof Error ? err.message : 'Sidecar offline' };
    }
  }

  public async requestDdspTimbreTransfer(
    audioBase64: string,
    targetTimbre: 'reese-neuro' | 'liquid-violin' | 'brass-foghorn' | 'sub-808'
  ): Promise<{ success: boolean; outputBase64?: string; error?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/ddsp-timbre-transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64, targetTimbre }),
      });
      if (!res.ok) return { success: false, error: `HTTP ${res.status}` };
      const data = (await res.json()) as { outputBase64?: string };
      return { success: Boolean(data.outputBase64), outputBase64: data.outputBase64 };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Sidecar offline' };
    }
  }
}

export const localOnnxSidecar = new LocalOnnxSidecarService();
