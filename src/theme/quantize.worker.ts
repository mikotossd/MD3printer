/// <reference lib="webworker" />
import { extractSeedsFromRgba } from './monet';

interface QuantizeRequest {
  id: number;
  buffer: ArrayBuffer;
}

interface QuantizeResponse {
  id: number;
  result?: ReturnType<typeof extractSeedsFromRgba>;
  error?: string;
}

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (event: MessageEvent<QuantizeRequest>) => {
  const { id, buffer } = event.data;
  try {
    const result = extractSeedsFromRgba(new Uint8ClampedArray(buffer));
    const response: QuantizeResponse = { id, result };
    ctx.postMessage(response);
  } catch (error) {
    const response: QuantizeResponse = { id, error: error instanceof Error ? error.message : String(error) };
    ctx.postMessage(response);
  }
};
