import type { SeedExtraction } from './monet';
import { extractSeedsFromRgba } from './monet';

interface Pending {
  resolve: (result: SeedExtraction) => void;
  reject: (error: Error) => void;
}

/** Runs the CPU-heavy Monet quantizer off the main thread, with a sync fallback. */
export class QuantizeClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor() {
    if (typeof Worker === 'undefined') return;
    try {
      this.worker = new Worker(new URL('./quantize.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (event: MessageEvent<{ id: number; result?: SeedExtraction; error?: string }>) => {
        const item = this.pending.get(event.data.id);
        if (!item) return;
        this.pending.delete(event.data.id);
        if (event.data.error || !event.data.result) item.reject(new Error(event.data.error ?? 'Quantizer failed'));
        else item.resolve(event.data.result);
      };
      this.worker.onerror = () => {
        this.failAll(new Error('Quantizer worker failed'));
        this.worker?.terminate();
        this.worker = null;
      };
    } catch {
      this.worker = null;
    }
  }

  /** Returns { result, usedWorker } or falls back to a main-thread call. */
  async analyze(rgba: Uint8ClampedArray): Promise<{ result: SeedExtraction; usedWorker: boolean }> {
    if (this.worker) {
      try {
        const result = await new Promise<SeedExtraction>((resolve, reject) => {
          const id = this.nextId++;
          const buffer = rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.byteLength) as ArrayBuffer;
          this.pending.set(id, { resolve, reject });
          this.worker!.postMessage({ id, buffer }, [buffer]);
        });
        return { result, usedWorker: true };
      } catch {
        // If the worker is unavailable (test env, extension, etc.), the main thread still works.
      }
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    return { result: extractSeedsFromRgba(rgba), usedWorker: false };
  }

  private failAll(error: Error): void {
    for (const item of this.pending.values()) item.reject(error);
    this.pending.clear();
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.failAll(new Error('Quantizer disposed'));
  }
}
