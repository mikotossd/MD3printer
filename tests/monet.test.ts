import { describe, expect, it } from 'vitest';
import { DEFAULT_SEED, describeSeed, extractSeedsFromRgba, normalizeHex, seedHex } from '../src/theme/monet';
import { VARIANTS, buildTokens, specKey, snapshotName } from '../src/theme/schemes';

function blocks(colors: Array<[number, number, number, number]>): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(colors.reduce((sum, item) => sum + item[3], 0) * 4);
  let cursor = 0;
  for (const [r, g, b, count] of colors) {
    for (let i = 0; i < count; i += 1) { rgba.set([r, g, b, 255], cursor); cursor += 4; }
  }
  return rgba;
}

describe('Monet seed extraction', () => {
  it('returns up to five ranked seeds from a colorful block image', () => {
    const rgba = blocks([[231, 83, 59, 140], [43, 119, 212, 110], [243, 184, 49, 80], [55, 160, 115, 70], [133, 80, 201, 55]]);
    const result = extractSeedsFromRgba(rgba);
    expect(result.fallback).toBe(false);
    expect(result.seeds.length).toBeGreaterThanOrEqual(3);
    expect(result.seeds.length).toBeLessThanOrEqual(5);
    expect(new Set(result.seeds).size).toBe(result.seeds.length);
    expect(extractSeedsFromRgba(rgba).seeds).toEqual(result.seeds);
  });

  it('falls back for fully transparent images', () => {
    const result = extractSeedsFromRgba(new Uint8ClampedArray(400).fill(0));
    expect(result).toEqual({ seeds: [DEFAULT_SEED], fallback: true, fallbackReason: 'transparent' });
  });

  it('detects a low-chroma grayscale image and gives a usable fallback', () => {
    const result = extractSeedsFromRgba(blocks([[28, 28, 28, 100], [128, 128, 128, 200], [232, 232, 232, 90]]));
    expect(result.fallback).toBe(true);
    expect(result.fallbackReason).toBe('low_chroma');
    expect(result.seeds[0]).toBe(DEFAULT_SEED);
  });

  it('normalizes short and long hex values', () => {
    expect(normalizeHex('6750a4')).toBe('#6750A4');
    expect(normalizeHex('#abc')).toBe('#AABBCC');
    expect(normalizeHex('#12345')).toBeNull();
    expect(normalizeHex('purple')).toBeNull();
    expect(seedHex(DEFAULT_SEED)).toBe('#6750A4');
  });

  it('describes seed hue and chroma deterministically', () => {
    expect(describeSeed(DEFAULT_SEED)).toContain('紫');
    expect(describeSeed(DEFAULT_SEED)).toBe(describeSeed(DEFAULT_SEED));
  });
});

describe('MD3 role generation', () => {
  it.each(VARIANTS.map((v) => v.key))('builds all required color roles for %s', (variant) => {
    const light = buildTokens(0xff6750a4, variant, false);
    const dark = buildTokens(0xff6750a4, variant, true);
    for (const token of ['primary', 'on-primary', 'primary-container', 'on-primary-container', 'secondary', 'tertiary', 'surface', 'surface-container', 'on-surface', 'on-surface-variant', 'outline']) {
      expect(light[token]).toMatch(/^#[0-9A-F]{6}$/);
      expect(dark[token]).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(Object.keys(light).length).toBeGreaterThan(35);
    expect(light.surface).not.toBe(dark.surface);
  });

  it('different schemes yield a different primary or secondary palette', () => {
    const expressive = buildTokens(0xffe8684a, 'expressive', false);
    const tonal = buildTokens(0xffe8684a, 'tonalSpot', false);
    expect(expressive).not.toEqual(tonal);
  });

  it('builds a human snapshot name and a stable spec key', () => {
    const spec = { seed: 0xff6750a4, variant: 'expressive' as const, isDark: false, sourceKind: 'image' as const, sourceId: 'src-1', sourceLabel: 'field.svg', sourceFingerprint: 'abc' };
    expect(snapshotName(spec)).toBe('来自 field.svg · Expressive · 亮');
    expect(specKey(spec)).toBe('4284960932|expressive|false');
  });
});
