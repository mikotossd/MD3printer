import {
  Hct,
  QuantizerCelebi,
  Score,
  argbFromHex,
  argbFromRgb,
  hexFromArgb,
} from '@material/material-color-utilities';
import type { FallbackReason } from '../types';

export const DEFAULT_SEED = argbFromHex('#6750A4');
export const MAX_SEEDS = 5;

export interface SeedExtraction {
  seeds: number[];
  fallback: boolean;
  fallbackReason?: FallbackReason;
}

const MAX_PIXELS_FOR_QUANTIZE = 90000;

function hashRgba(rgba: Uint8ClampedArray): number {
  let hash = 2166136261;
  const stride = Math.max(4, Math.floor(rgba.length / 8192) * 4);
  for (let i = 0; i < rgba.length; i += stride) {
    hash ^= rgba[i]; hash = Math.imul(hash, 16777619);
    hash ^= rgba[i + 1] ?? 0; hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Small deterministic PRNG used only to seed the k-means extra clusters in MCU's WSMeans. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}


/**
 * The pure Monet step: opaque RGBA pixels -> QuantizerCelebi -> Score -> up to five seeds.
 * Runs in a Web Worker and in the main-thread fallback; no DOM dependencies.
 */
export function extractSeedsFromRgba(rgba: Uint8ClampedArray, desired = MAX_SEEDS): SeedExtraction {
  const allPixels: number[] = [];
  const foregroundPixels: number[] = [];
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] !== 255) continue;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const argb = argbFromRgb(r, g, b);
    allPixels.push(argb);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const spread = max - min;
    const isNearWhiteBg = r > 238 && g > 238 && b > 238 && spread < 18;
    const isNearBlackBg = r < 14 && g < 14 && b < 14 && spread < 18;
    if (!isNearWhiteBg && !isNearBlackBg) {
      foregroundPixels.push(argb);
    }
  }
  if (!allPixels.length) {
    return { seeds: [DEFAULT_SEED], fallback: true, fallbackReason: 'transparent' };
  }

  // Filter out pure white/black backdrop pixels when meaningful subject pixels exist.
  const pixels = foregroundPixels.length >= Math.max(64, Math.floor(allPixels.length * 0.03))
    ? foregroundPixels
    : allPixels;

  // Very large photos are sampled deterministically; the input is already downscaled in image.ts.
  const sampled = pixels.length > MAX_PIXELS_FOR_QUANTIZE ? pixels.filter((_, i) => i % Math.ceil(pixels.length / MAX_PIXELS_FOR_QUANTIZE) === 0) : pixels;
  // Material's WSMeans quantizer adds random extra clusters when Wu produced fewer than requested.
  // Temporarily seed Math.random for the synchronous call so the same image yields the same seeds.
  const originalRandom = Math.random;
  let quantized: Map<number, number>;
  try {
    Math.random = seededRandom(hashRgba(rgba));
    quantized = QuantizerCelebi.quantize(sampled, 128);
  } finally {
    Math.random = originalRandom;
  }

  // A grayscale image has no usable chroma to seed a dynamic scheme. Use a neutral fallback
  // before Score supplies its blue fallback, and tell the UI why it happened.
  const colorChroma = [...quantized.keys()].map((argb) => Hct.fromInt(argb).chroma);
  if (!colorChroma.length || Math.max(...colorChroma) < 8) {
    return { seeds: [DEFAULT_SEED], fallback: true, fallbackReason: 'low_chroma' };
  }

  const scored = Score.score(quantized, { desired });
  const seeds = [...new Set(scored)].slice(0, desired);
  if (!seeds.length) {
    return { seeds: [DEFAULT_SEED], fallback: true, fallbackReason: 'no_seeds' };
  }
  return { seeds, fallback: false };
}

export function seedHex(argb: number): string {
  return hexFromArgb(argb).toUpperCase();
}

/** A short, deterministic human label for a seed; no random poetry. */
export function describeSeed(argb: number): string {
  const hct = Hct.fromInt(argb);
  const hue = ((hct.hue % 360) + 360) % 360;
  const chroma = hct.chroma;
  let family: string;
  if (hue < 20) family = '偏红的珊瑚';
  else if (hue < 50) family = '暖橙';
  else if (hue < 108) family = '金黄';
  else if (hue < 135) family = '嫩绿';
  else if (hue < 165) family = '草绿';
  else if (hue < 195) family = '青绿';
  else if (hue < 225) family = '青蓝';
  else if (hue < 255) family = '偏冷的蓝';
  else if (hue < 285) family = '靛蓝';
  else if (hue < 320) family = '紫罗兰';
  else if (hue < 350) family = '洋红';
  else family = '玫红';

  if (chroma < 10) return '近中性 · 很安静';
  if (chroma < 30) return family + ' · 柔和';
  if (chroma < 65) return family + ' · 明亮';
  return family + ' · 高饱和';
}

export function normalizeHex(input: string): string | null {
  const value = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(value)) {
    return '#' + value.split('').map((c) => c + c).join('').toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(value)) return '#' + value.toUpperCase();
  return null;
}

export function argbFromNormalizedHex(hex: string): number {
  return argbFromHex(hex);
}
