import { describe, expect, it } from 'vitest';
import { alignLayers, distributeLayers } from '../src/editor/align';
import { FONT_FAMILIES, resolveFontStack } from '../src/editor/fonts';
import { countCustomPaints, createEmptyDocument, formatPaint, makeImageLayer, makeShapeLayer, makeTextLayer, normalizeDocument, paintHex } from '../src/editor/model';
import { fontString, getShapeMaskPathData } from '../src/editor/render';
import { MASK_SHAPE_OPTIONS, shapeDisplayName } from '../src/editor/shape-labels';
import { describeSeed, argbFromNormalizedHex } from '../src/theme/monet';
import type { GradientPaint } from '../src/types';

const TOKENS = {
  surface: '#FFF8F6',
  primary: '#6750A4',
  tertiary: '#7D5260',
  'primary-container': '#EADDFF',
  'on-surface': '#1D1B20',
};

describe('Canva × M3E features', () => {
  it('supports gradient paints in normalization, formatting, and custom counting', () => {
    const doc = createEmptyDocument();
    const grad: GradientPaint = {
      kind: 'gradient',
      gradientType: 'linear',
      angle: 135,
      from: { kind: 'role', role: 'primary' },
      to: { kind: 'custom', hex: '#FF8800' },
    };
    doc.background = grad;
    const normalized = normalizeDocument(doc);
    expect(normalized.background.kind).toBe('gradient');
    expect(paintHex(normalized.background, TOKENS)).toBe('#6750A4');
    expect(formatPaint(normalized.background, TOKENS)).toContain('线性渐变');
    expect(countCustomPaints(normalized)).toBe(1);
  });

  it('preserves text font styles (fontFamily, italic, underline, letterSpacing) and image maskShape', () => {
    const doc = createEmptyDocument();
    const text = makeTextLayer(doc, 20, 20, 300, 'Hello', {
      fontFamily: 'Noto Serif SC',
      fontStyle: 'italic',
      underline: true,
      letterSpacing: 4,
    });
    const img = makeImageLayer(doc, 'src-1', 'cat.png', 100, 100, 240, 240);
    img.maskShape = 'Heart';
    doc.layers.push(text, img);

    const normalized = normalizeDocument(doc);
    const t = normalized.layers[0];
    const i = normalized.layers[1];
    expect(t.kind === 'text' && t.fontFamily).toBe('Noto Serif SC');
    expect(t.kind === 'text' && t.fontStyle).toBe('italic');
    expect(t.kind === 'text' && t.underline).toBe(true);
    expect(t.kind === 'text' && t.letterSpacing).toBe(4);
    expect(t.kind === 'text' && fontString(t)).toContain('italic');
    expect(i.kind === 'image' && i.maskShape).toBe('Heart');
  });

  it('provides Chinese labels for MD3 shapes and valid SVG paths for mask options', () => {
    expect(shapeDisplayName('VerySunny')).toBe('太阳花');
    expect(shapeDisplayName('Ghostish')).toBe('小幽灵');
    expect(shapeDisplayName('Heart')).toBe('爱心');
    expect(MASK_SHAPE_OPTIONS.length).toBeGreaterThan(20);
    for (const mask of MASK_SHAPE_OPTIONS.slice(0, 12)) {
      expect(getShapeMaskPathData(mask.value)).toBeTruthy();
    }
  });

  it('provides multiple font options with fallback stacks', () => {
    expect(FONT_FAMILIES.length).toBeGreaterThanOrEqual(8);
    expect(resolveFontStack('Noto Serif SC')).toContain('serif');
    expect(resolveFontStack('JetBrains Mono')).toContain('monospace');
  });

  it('aligns a single layer to the artboard and multiple layers to selection bounds', () => {
    const doc = createEmptyDocument();
    const a = makeShapeLayer(doc, 'rect', 50, 80, 100, 100);
    expect(alignLayers([a], doc, 'centerX')).toBe(true);
    expect(a.x).toBe(490);
    expect(alignLayers([a], doc, 'bottom')).toBe(true);
    expect(a.y).toBe(980);

    const b = makeShapeLayer(doc, 'rect', 200, 200, 100, 100);
    a.x = 100; a.y = 100;
    expect(alignLayers([a, b], doc, 'right')).toBe(true);
    expect(a.x).toBe(200);
  });

  it('evenly distributes 3+ layers horizontally and vertically', () => {
    const doc = createEmptyDocument();
    const a = makeShapeLayer(doc, 'rect', 0, 0, 100, 50);
    const b = makeShapeLayer(doc, 'rect', 120, 40, 100, 50);
    const c = makeShapeLayer(doc, 'rect', 500, 300, 100, 50);

    expect(distributeLayers([a, b, c], 'horizontal')).toBe(true);
    // Total span 0..600, widths 300, gap = 150 -> b.x = 250
    expect(Math.round(b.x)).toBe(250);

    expect(distributeLayers([a, b, c], 'vertical')).toBe(true);
    // Total span 0..350, heights 150, gap = 100 -> b.y = 150
    expect(Math.round(b.y)).toBe(150);
  });

  it('labels bright yellow (#FFE35A) as 金黄 instead of 嫩绿', () => {
    const desc = describeSeed(argbFromNormalizedHex('#FFE35A'));
    expect(desc).toContain('金黄');
    expect(desc).not.toContain('嫩绿');
  });
});
