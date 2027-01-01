import { describe, expect, it } from 'vitest';
import { contrastRatio, gradeContrast, previewContrastChecks, relativeLuminance } from '../src/theme/contrast';
import { buildTokens } from '../src/theme/schemes';

describe('WCAG contrast helpers', () => {
  it('computes the canonical black/white ratio of 21', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  it('uses 4.5 for normal text and 3.0 for large text', () => {
    expect(gradeContrast(4.49, false).pass).toBe(false);
    expect(gradeContrast(4.5, false).pass).toBe(true);
    expect(gradeContrast(3.1, true).pass).toBe(true);
    expect(gradeContrast(2.99, true).pass).toBe(false);
  });

  it('returns finite ratios for the preview role pairs', () => {
    const tokens = buildTokens(0xff4477aa, 'expressive', false);
    const checks = previewContrastChecks(tokens);
    expect(checks).toHaveLength(4);
    for (const check of checks) {
      expect(Number.isFinite(check.ratio)).toBe(true);
      expect(check.ratio).toBeGreaterThan(1);
      expect(check.threshold).toBe(check.large ? 3 : 4.5);
    }
  });

  it('uses a valid luminance for every RGB channel', () => {
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 5);
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 5);
  });
});
