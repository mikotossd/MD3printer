import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Resvg } from '@resvg/resvg-js';
import { PNG } from 'pngjs';
import { extractSeedsFromRgba, seedHex } from '../src/theme/monet';
import { VARIANTS, buildTokens } from '../src/theme/schemes';
import { previewContrastChecks } from '../src/theme/contrast';

describe('built-in sample artwork', () => {
  it('renders through resvg and produces five usable Monet seeds', () => {
    const svg = fs.readFileSync('src/assets/monet-sample.svg', 'utf8');
    const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 384 } });
    const pngBuffer = resvg.render().asPng();
    const png = PNG.sync.read(pngBuffer);
    const rgba = new Uint8ClampedArray(png.width * png.height * 4);
    for (let pixel = 0; pixel < png.width * png.height; pixel += 1) {
      rgba[pixel * 4] = png.data[pixel * 4];
      rgba[pixel * 4 + 1] = png.data[pixel * 4 + 1];
      rgba[pixel * 4 + 2] = png.data[pixel * 4 + 2];
      rgba[pixel * 4 + 3] = png.data[pixel * 4 + 3];
    }
    const started = performance.now();
    const result = extractSeedsFromRgba(rgba);
    console.log('built-in sample seeds:', result.seeds.map(seedHex).join(', '), '· extraction', Math.round(performance.now() - started) + 'ms');
    expect(extractSeedsFromRgba(rgba).seeds).toEqual(result.seeds);
    expect(result.fallback).toBe(false);
    expect(result.seeds.length).toBe(5);
    expect(new Set(result.seeds).size).toBe(5);
    for (const seed of result.seeds) {
      for (const variant of VARIANTS) {
        for (const isDark of [false, true]) {
          const checks = previewContrastChecks(buildTokens(seed, variant.key, isDark));
          expect(checks.every((check) => check.pass), seedHex(seed) + ' ' + variant.key + ' ' + isDark + ': ' + JSON.stringify(checks.map((check) => [check.id, check.ratio, check.threshold, check.pass]))).toBe(true);
        }
      }
    }
  });
});
