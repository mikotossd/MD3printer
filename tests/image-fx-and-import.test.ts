// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { applyAdjustmentsToRgba, applyChromaKeyToRgba, DEFAULT_CHROMA_KEY, DEFAULT_IMAGE_ADJUSTMENTS } from '../src/editor/image-fx';
import { createEmptyDocument, formatPaint, hitTest, makeImageLayer, makePathLayer, makeShapeLayer, normalizeDocument, paintHex, stripCopySuffix } from '../src/editor/model';
import { extractCdrImage, isCdrFile } from '../src/lib/cdr';
import { sanitizeSvgText } from '../src/lib/image';
import { extractSeedsFromRgba, seedHex } from '../src/theme/monet';

function writeU16(arr: Uint8Array, offset: number, v: number): void {
  arr[offset] = v & 0xff;
  arr[offset + 1] = (v >>> 8) & 0xff;
}

function writeU32(arr: Uint8Array, offset: number, v: number): void {
  arr[offset] = v & 0xff;
  arr[offset + 1] = (v >>> 8) & 0xff;
  arr[offset + 2] = (v >>> 16) & 0xff;
  arr[offset + 3] = (v >>> 24) & 0xff;
}

function makeStoredZip(name: string, payload: Uint8Array): Uint8Array {
  const nameBytes = new TextEncoder().encode(name);
  const localSize = 30 + nameBytes.length + payload.length;
  const cdSize = 46 + nameBytes.length;
  const total = localSize + cdSize + 22;
  const out = new Uint8Array(total);

  // Local file header
  writeU32(out, 0, 0x04034b50);
  writeU16(out, 4, 20);
  writeU16(out, 8, 0); // store
  writeU32(out, 18, payload.length);
  writeU32(out, 22, payload.length);
  writeU16(out, 26, nameBytes.length);
  out.set(nameBytes, 30);
  out.set(payload, 30 + nameBytes.length);

  // Central directory header
  const cd = localSize;
  writeU32(out, cd, 0x02014b50);
  writeU16(out, cd + 4, 20);
  writeU16(out, cd + 6, 20);
  writeU16(out, cd + 10, 0); // store
  writeU32(out, cd + 20, payload.length);
  writeU32(out, cd + 24, payload.length);
  writeU16(out, cd + 28, nameBytes.length);
  writeU32(out, cd + 42, 0); // local header offset
  out.set(nameBytes, cd + 46);

  // End of central directory
  const eocd = cd + cdSize;
  writeU32(out, eocd, 0x06054b50);
  writeU16(out, eocd + 8, 1);
  writeU16(out, eocd + 10, 1);
  writeU32(out, eocd + 12, cdSize);
  writeU32(out, eocd + 16, cd);
  return out;
}

function makeRiffCdrWithDispDib(w: number, h: number): Uint8Array {
  const rowBytes = Math.ceil((w * 3) / 4) * 4;
  const pixelBytes = rowBytes * h;
  const dibSize = 40 + pixelBytes;
  const dispSize = 4 + dibSize;
  const total = 12 + 8 + dispSize;
  const out = new Uint8Array(total);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  writeU32(out, 4, total - 8);
  out.set([0x43, 0x44, 0x52, 0x39], 8); // CDR9
  out.set([0x44, 0x49, 0x53, 0x50], 12); // DISP
  writeU32(out, 16, dispSize);
  writeU32(out, 20, 8); // CF_DIB
  // BITMAPINFOHEADER
  writeU32(out, 24, 40);
  writeU32(out, 28, w);
  writeU32(out, 32, h);
  writeU16(out, 36, 1);
  writeU16(out, 38, 24);
  writeU32(out, 44, pixelBytes);
  return out;
}

describe('Image FX, SVG/CDR import & editor fixes', () => {
  it('removes green screen globally with chroma key', () => {
    const w = 4, h = 4;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      // Top half green, bottom half red
      const isGreen = i < 8;
      rgba.set(isGreen ? [0, 255, 0, 255] : [220, 40, 40, 255], i * 4);
    }
    applyChromaKeyToRgba(rgba, w, h, {
      ...DEFAULT_CHROMA_KEY,
      enabled: true,
      color: '#00FF00',
      tolerance: 25,
      softness: 15,
      despill: 30,
      contiguous: false,
    });
    expect(rgba[3]).toBe(0);
    expect(rgba[12 * 4 + 3]).toBe(255);
  });

  it('protects interior white highlights when contiguous white removal is enabled', () => {
    const w = 5, h = 5;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const isRing = x >= 1 && x <= 3 && y >= 1 && y <= 3 && !(x === 2 && y === 2);
        const p = (y * w + x) * 4;
        // Border & center are white; dark blue ring encloses the center highlight
        rgba.set(isRing ? [30, 50, 120, 255] : [255, 255, 255, 255], p);
      }
    }
    applyChromaKeyToRgba(rgba, w, h, {
      ...DEFAULT_CHROMA_KEY,
      enabled: true,
      color: '#FFFFFF',
      tolerance: 20,
      softness: 10,
      contiguous: true,
    });
    // Outer corner removed
    expect(rgba[3]).toBe(0);
    // Blue ring preserved
    expect(rgba[(1 * w + 1) * 4 + 3]).toBe(255);
    // Enclosed white center preserved!
    expect(rgba[(2 * w + 2) * 4 + 3]).toBe(255);
  });

  it('applies brightness, grayscale, and invert adjustments', () => {
    const rgba = new Uint8ClampedArray([100, 150, 200, 255]);
    applyAdjustmentsToRgba(rgba, { ...DEFAULT_IMAGE_ADJUSTMENTS, grayscale: true });
    expect(rgba[0]).toBe(rgba[1]);
    expect(rgba[1]).toBe(rgba[2]);

    const inv = new Uint8ClampedArray([10, 20, 30, 255]);
    applyAdjustmentsToRgba(inv, { ...DEFAULT_IMAGE_ADJUSTMENTS, invert: true });
    expect([inv[0], inv[1], inv[2]]).toEqual([245, 235, 225]);
  });

  it('fixes missing xmlns and converts mm units when sanitizing SVG', () => {
    const result = sanitizeSvgText('<svg width="140mm" height="90mm" viewBox="0 0 140 90"><rect width="140" height="90" fill="#14192E"/></svg>');
    expect(result.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(Math.round(result.width)).toBe(529);
    expect(Math.round(result.height)).toBe(340);
  });

  it('extracts preview PNG from ZIP-based CDR and BMP from RIFF-based CDR', async () => {
    expect(isCdrFile({ name: 'poster.cdr' })).toBe(true);
    expect(isCdrFile({ name: 'photo.png', type: 'image/png' })).toBe(false);

    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const zipCdr = makeStoredZip('previews/thumbnail.png', fakePng);
    const zipRes = await extractCdrImage(zipCdr);
    expect(zipRes.mime).toBe('image/png');
    expect(zipRes.notice).toContain('CDR');
    expect(new Uint8Array(await zipRes.blob.arrayBuffer())).toEqual(fakePng);

    const riffCdr = makeRiffCdrWithDispDib(2, 2);
    const riffRes = await extractCdrImage(riffCdr);
    expect(riffRes.mime).toBe('image/bmp');
    const bmp = new Uint8Array(await riffRes.blob.arrayBuffer());
    expect(bmp[0]).toBe(0x42); // 'B'
    expect(bmp[1]).toBe(0x4d); // 'M'
  });

  it('ignores near-white background pixels during Monet seed extraction', () => {
    const total = 1000;
    const rgba = new Uint8ClampedArray(total * 4);
    for (let i = 0; i < total; i += 1) {
      // 80% pure white background, 20% vivid royal blue subject
      rgba.set(i < 800 ? [252, 253, 255, 255] : [23, 112, 247, 255], i * 4);
    }
    const result = extractSeedsFromRgba(rgba, 3);
    expect(result.fallback).toBe(false);
    expect(seedHex(result.seeds[0]).toUpperCase()).toBe('#1770F7');
  });

  it('supports none paint, shadow customization, image FX normalization, stripCopySuffix, and thin-line hitTest', () => {
    const doc = createEmptyDocument();
    const shape = makeShapeLayer(doc, 'rect', 10, 10, 200, 100);
    shape.fill = { kind: 'none' };
    shape.shadow = true;
    shape.shadowColor = '#14192e';
    shape.shadowOpacity = 0.45;
    const img = makeImageLayer(doc, 'src-1', 'logo.png', 20, 20, 200, 200);
    expect(img.cornerRadius).toBe(0);
    img.blendMode = 'multiply';
    img.chromaKey = { enabled: true, color: '#fff', tolerance: 120, softness: -5, despill: 30, contiguous: true };
    img.adjustments = { brightness: 150, contrast: -20, saturation: 10, hue: 45, temperature: -15, exposure: 5, grayscale: true };
    const line = makePathLayer(doc, [{ x: 100, y: 100 }, { x: 300, y: 100 }], 2);
    doc.layers.push(shape, img, line);

    const norm = normalizeDocument(doc);
    const ns = norm.layers[0];
    const ni = norm.layers[1];
    expect(ns.kind === 'shape' || ns.kind === 'rect' ? paintHex(ns.fill, {}) : '').toBe('transparent');
    expect(ns.kind === 'rect' && formatPaint(ns.fill, {})).toBe('无填充');
    expect(ns.shadowColor).toBe('#14192E');
    expect(ns.shadowOpacity).toBe(0.45);
    expect(ni.kind === 'image' && ni.blendMode).toBe('multiply');
    expect(ni.kind === 'image' && ni.chromaKey?.color).toBe('#FFFFFF');
    expect(ni.kind === 'image' && ni.chromaKey?.tolerance).toBe(100);
    expect(ni.kind === 'image' && ni.chromaKey?.softness).toBe(0);
    expect(ni.kind === 'image' && ni.adjustments?.brightness).toBe(100);
    expect(ni.kind === 'image' && ni.adjustments?.grayscale).toBe(true);

    expect(stripCopySuffix('直线 副本 副本 副本 1')).toBe('直线');
    expect(stripCopySuffix('文字 3')).toBe('文字');

    // Hit-test near thin horizontal line succeeds with forgiving padding
    expect(hitTest(norm, 200, 106)?.id).toBe(line.id);
  });
});
