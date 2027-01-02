import type { ImageAdjustments, ImageBlendMode, ImageChromaKey, ImageLayer } from '../types';
import type { DrawableImage } from './render';

export const DEFAULT_CHROMA_KEY: ImageChromaKey = {
  enabled: false,
  color: '#FFFFFF',
  tolerance: 24,
  softness: 18,
  despill: 25,
  contiguous: true,
};

export const DEFAULT_IMAGE_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  temperature: 0,
  exposure: 0,
  grayscale: false,
  invert: false,
};

export interface ImageFilterPreset {
  id: string;
  label: string;
  values: Partial<ImageAdjustments>;
}

export const IMAGE_FILTER_PRESETS: readonly ImageFilterPreset[] = [
  { id: 'original', label: '原图', values: { brightness: 0, contrast: 0, saturation: 0, hue: 0, temperature: 0, exposure: 0, grayscale: false, invert: false } },
  { id: 'crisp', label: '通透', values: { brightness: 6, contrast: 14, saturation: 10, hue: 0, temperature: -4, exposure: 4, grayscale: false, invert: false } },
  { id: 'film', label: '胶片', values: { brightness: 2, contrast: -8, saturation: -14, hue: -2, temperature: 16, exposure: 2, grayscale: false, invert: false } },
  { id: 'night', label: '冷夜', values: { brightness: -6, contrast: 12, saturation: -6, hue: -6, temperature: -28, exposure: -4, grayscale: false, invert: false } },
  { id: 'warm', label: '暖阳', values: { brightness: 8, contrast: 8, saturation: 18, hue: 2, temperature: 28, exposure: 6, grayscale: false, invert: false } },
  { id: 'bw', label: '黑白', values: { brightness: 2, contrast: 18, saturation: 0, hue: 0, temperature: 0, exposure: 0, grayscale: true, invert: false } },
];

export const IMAGE_BLEND_OPTIONS: ReadonlyArray<{ value: ImageBlendMode; label: string; meta: string }> = [
  { value: 'source-over', label: '正常', meta: '默认叠加' },
  { value: 'multiply', label: '正片叠底', meta: '滤掉白底，适合线稿 / Logo' },
  { value: 'screen', label: '滤色', meta: '滤掉黑底，适合光效' },
  { value: 'overlay', label: '叠加', meta: '增强明暗对比' },
  { value: 'darken', label: '变暗', meta: '保留较暗像素' },
  { value: 'lighten', label: '变亮', meta: '保留较亮像素' },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampByte(value: number): number {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return value;
}

function parseHexRgb(hex: string): [number, number, number] {
  const raw = hex.trim().replace(/^#/, '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [255, 255, 255];
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const hex = (n: number) => Math.round(clampByte(n)).toString(16).padStart(2, '0').toUpperCase();
  return '#' + hex(r) + hex(g) + hex(b);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function hasActiveChromaKey(key: ImageChromaKey | null | undefined): boolean {
  return Boolean(key && key.enabled);
}

export function hasActiveAdjustments(adj: ImageAdjustments | null | undefined): boolean {
  if (!adj) return false;
  return (
    Math.abs(adj.brightness) > 0.01 ||
    Math.abs(adj.contrast) > 0.01 ||
    Math.abs(adj.saturation) > 0.01 ||
    Math.abs(adj.hue) > 0.01 ||
    Math.abs(adj.temperature) > 0.01 ||
    Math.abs(adj.exposure) > 0.01 ||
    adj.grayscale === true ||
    adj.invert === true
  );
}

export function hasActiveImageFx(layer: Pick<ImageLayer, 'chromaKey' | 'adjustments'>): boolean {
  return hasActiveChromaKey(layer.chromaKey) || hasActiveAdjustments(layer.adjustments);
}

/**
 * In-place chroma key removal on RGBA pixels.
 * When `contiguous` is true, runs a border-seeded 4-neighbor BFS so interior highlights
 * matching the key color (white hair, shirts, eye sclera) remain untouched.
 */
export function applyChromaKeyToRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  key: ImageChromaKey,
): void {
  if (!key.enabled || width <= 0 || height <= 0) return;
  const [kr, kg, kb] = parseHexRgb(key.color);
  const tolDist = (clamp(key.tolerance, 0, 100) / 100) * 220;
  const softBand = Math.max(2, (clamp(key.softness, 0, 100) / 100) * 120);
  const maxDist = tolDist + softBand;
  const despill = clamp(key.despill, 0, 100) / 100;
  const total = width * height;

  const colorDistAt = (idx: number): number => {
    const p = idx * 4;
    const dr = rgba[p] - kr;
    const dg = rgba[p + 1] - kg;
    const db = rgba[p + 2] - kb;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  let bgMask: Uint8Array | null = null;
  if (key.contiguous) {
    bgMask = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    const trySeed = (idx: number): void => {
      if (bgMask![idx]) return;
      const p = idx * 4;
      if (rgba[p + 3] === 0 || colorDistAt(idx) <= maxDist) {
        bgMask![idx] = 1;
        queue[tail++] = idx;
      }
    };
    for (let x = 0; x < width; x += 1) {
      trySeed(x);
      if (height > 1) trySeed((height - 1) * width + x);
    }
    for (let y = 1; y < height - 1; y += 1) {
      trySeed(y * width);
      if (width > 1) trySeed(y * width + (width - 1));
    }
    while (head < tail) {
      const idx = queue[head++];
      const x = idx % width;
      const y = (idx - x) / width;
      if (x > 0) trySeed(idx - 1);
      if (x + 1 < width) trySeed(idx + 1);
      if (y > 0) trySeed(idx - width);
      if (y + 1 < height) trySeed(idx + width);
    }
  }

  for (let idx = 0; idx < total; idx += 1) {
    const p = idx * 4;
    const a = rgba[p + 3];
    if (a === 0) continue;
    const dist = colorDistAt(idx);
    if (dist > maxDist) continue;

    if (bgMask && !bgMask[idx]) {
      // Softly feather 1px fringe adjacent to the contiguous removed background
      const x = idx % width;
      const y = (idx - x) / width;
      const touchesBg =
        (x > 0 && bgMask[idx - 1] === 1) ||
        (x + 1 < width && bgMask[idx + 1] === 1) ||
        (y > 0 && bgMask[idx - width] === 1) ||
        (y + 1 < height && bgMask[idx + width] === 1);
      if (!touchesBg) continue;
    }

    if (dist <= tolDist) {
      rgba[p + 3] = 0;
      continue;
    }

    const alphaFactor = smoothstep(tolDist, maxDist, dist);
    rgba[p + 3] = Math.round(a * alphaFactor);
    if (despill > 0) {
      const strength = (1 - alphaFactor) * despill;
      const inv = 1 / Math.max(0.18, 1 - strength * 0.72);
      rgba[p] = clampByte((rgba[p] - kr * strength * 0.72) * inv);
      rgba[p + 1] = clampByte((rgba[p + 1] - kg * strength * 0.72) * inv);
      rgba[p + 2] = clampByte((rgba[p + 2] - kb * strength * 0.72) * inv);
    }
  }
}

/** In-place single-pass color and tone adjustments on RGBA pixels. */
export function applyAdjustmentsToRgba(rgba: Uint8ClampedArray, adj: ImageAdjustments): void {
  if (!hasActiveAdjustments(adj)) return;

  const exposureGain = Math.pow(2, clamp(adj.exposure, -100, 100) / 55);
  const brightOffset = clamp(adj.brightness, -100, 100) * 1.4;
  const contrastRaw = clamp(adj.contrast, -100, 100);
  const contrastFactor = Math.pow((contrastRaw + 100) / 100, 1.8);
  const satFactor = 1 + clamp(adj.saturation, -100, 100) / 100;
  const temp = clamp(adj.temperature, -100, 100) * 0.45;
  const hueRad = (clamp(adj.hue, -180, 180) * Math.PI) / 180;
  const hasHue = Math.abs(adj.hue) > 0.01;
  const cosA = Math.cos(hueRad);
  const sinA = Math.sin(hueRad);

  // Hue rotation matrix coefficients (Rodrigues around [1, 1, 1] / sqrt(3))
  const m00 = cosA + (1 - cosA) / 3;
  const m01 = (1 - cosA) / 3 - Math.sqrt(1 / 3) * sinA;
  const m02 = (1 - cosA) / 3 + Math.sqrt(1 / 3) * sinA;
  const m10 = (1 - cosA) / 3 + Math.sqrt(1 / 3) * sinA;
  const m11 = cosA + (1 - cosA) / 3;
  const m12 = (1 - cosA) / 3 - Math.sqrt(1 / 3) * sinA;
  const m20 = (1 - cosA) / 3 - Math.sqrt(1 / 3) * sinA;
  const m21 = (1 - cosA) / 3 + Math.sqrt(1 / 3) * sinA;
  const m22 = cosA + (1 - cosA) / 3;

  const doGray = adj.grayscale === true;
  const doInvert = adj.invert === true;

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    let r = rgba[i];
    let g = rgba[i + 1];
    let b = rgba[i + 2];

    if (exposureGain !== 1) {
      r *= exposureGain;
      g *= exposureGain;
      b *= exposureGain;
    }
    if (brightOffset !== 0) {
      r += brightOffset;
      g += brightOffset;
      b += brightOffset;
    }
    if (contrastFactor !== 1) {
      r = (r - 128) * contrastFactor + 128;
      g = (g - 128) * contrastFactor + 128;
      b = (b - 128) * contrastFactor + 128;
    }
    if (temp !== 0) {
      r += temp;
      g += temp * 0.1;
      b -= temp;
    }
    if (hasHue) {
      const nr = r * m00 + g * m01 + b * m02;
      const ng = r * m10 + g * m11 + b * m12;
      const nb = r * m20 + g * m21 + b * m22;
      r = nr;
      g = ng;
      b = nb;
    }
    if (doGray) {
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      r = luma;
      g = luma;
      b = luma;
    } else if (satFactor !== 1) {
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      r = luma + (r - luma) * satFactor;
      g = luma + (g - luma) * satFactor;
      b = luma + (b - luma) * satFactor;
    }
    if (doInvert) {
      r = 255 - clampByte(r);
      g = 255 - clampByte(g);
      b = 255 - clampByte(b);
    }

    rgba[i] = clampByte(r);
    rgba[i + 1] = clampByte(g);
    rgba[i + 2] = clampByte(b);
  }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 255;
}

/** Samples the 4 corners of an image and returns the median background color as #RRGGBB. */
export function sampleBorderKeyColor(image: DrawableImage): string {
  if (typeof document === 'undefined' || !image.width || !image.height) return '#FFFFFF';
  const edge = 64;
  const scale = Math.min(1, edge / Math.max(image.width, image.height));
  const w = Math.max(2, Math.round(image.width * scale));
  const h = Math.max(2, Math.round(image.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '#FFFFFF';
  ctx.drawImage(image, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const coords = [
    [0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1],
    [1, 1], [w - 2, 1], [1, h - 2], [w - 2, h - 2],
  ];
  for (const [cx, cy] of coords) {
    const p = (Math.min(h - 1, Math.max(0, cy)) * w + Math.min(w - 1, Math.max(0, cx))) * 4;
    if (data[p + 3] < 20) continue;
    rs.push(data[p]);
    gs.push(data[p + 1]);
    bs.push(data[p + 2]);
  }
  if (!rs.length) return '#FFFFFF';
  return rgbToHex(median(rs), median(gs), median(bs));
}

/** Samples a single pixel from an image at normalized (0..1, 0..1) coordinates. */
export function sampleImagePixelHex(image: DrawableImage, normX: number, normY: number): string | null {
  if (typeof document === 'undefined' || !image.width || !image.height) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const sx = Math.min(image.width - 1, Math.max(0, Math.floor(clamp(normX, 0, 1) * image.width)));
  const sy = Math.min(image.height - 1, Math.max(0, Math.floor(clamp(normY, 0, 1) * image.height)));
  ctx.drawImage(image, sx, sy, 1, 1, 0, 0, 1, 1);
  const p = ctx.getImageData(0, 0, 1, 1).data;
  if (p[3] === 0) return null;
  return rgbToHex(p[0], p[1], p[2]);
}

const MAX_CACHE_ENTRIES = 24;
const fxCache = new Map<string, HTMLCanvasElement>();

function cacheKeyFor(sourceId: string, image: DrawableImage, layer: ImageLayer, maxEdge: number): string {
  const k = hasActiveChromaKey(layer.chromaKey) ? layer.chromaKey! : null;
  const a = hasActiveAdjustments(layer.adjustments) ? layer.adjustments! : null;
  return [
    sourceId,
    image.width,
    image.height,
    maxEdge,
    k ? `k:${k.color}:${k.tolerance}:${k.softness}:${k.despill}:${k.contiguous ? 1 : 0}` : 'k0',
    a ? `a:${a.brightness}:${a.contrast}:${a.saturation}:${a.hue}:${a.temperature}:${a.exposure}:${a.grayscale ? 1 : 0}:${a.invert ? 1 : 0}` : 'a0',
  ].join('|');
}

export function clearImageFxCache(): void {
  fxCache.clear();
}

/**
 * Returns a processed canvas with chroma key & color adjustments applied, using an LRU cache.
 * When no FX are active, returns the original drawable with zero overhead.
 */
export function getProcessedImage(
  sourceId: string,
  image: DrawableImage,
  layer: Pick<ImageLayer, 'chromaKey' | 'adjustments'>,
  maxEdge = 1200,
): DrawableImage {
  if (!hasActiveImageFx(layer) || typeof document === 'undefined' || !image.width || !image.height) {
    return image;
  }
  const key = cacheKeyFor(sourceId, image, layer as ImageLayer, maxEdge);
  const hit = fxCache.get(key);
  if (hit) {
    fxCache.delete(key);
    fxCache.set(key, hit);
    return hit;
  }
  const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
  const w = Math.max(1, Math.round(image.width * scale));
  const h = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return image;
  ctx.drawImage(image, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  if (hasActiveChromaKey(layer.chromaKey)) {
    applyChromaKeyToRgba(imgData.data, w, h, layer.chromaKey!);
  }
  if (hasActiveAdjustments(layer.adjustments)) {
    applyAdjustmentsToRgba(imgData.data, layer.adjustments!);
  }
  ctx.putImageData(imgData, 0, 0);

  if (fxCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = fxCache.keys().next().value;
    if (oldest !== undefined) fxCache.delete(oldest);
  }
  fxCache.set(key, canvas);
  return canvas;
}
