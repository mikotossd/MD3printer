import { describe, expect, it } from 'vitest';
import { createEmptyDocument, makeMaterialShapeLayer, normalizeDocument, resizeBoundsAspect } from '../src/editor/model';
import type { ArtDocument } from '../src/types';
import { MATERIAL_SHAPE_NAMES, getMaterialShapePathData } from '../src/editor/render';

describe('M2.5 Material shape library', () => {
  it('exposes all 35 official Material Shapes with usable normalized path data', () => {
    expect(MATERIAL_SHAPE_NAMES.length).toBe(35);
    for (const expected of ['Circle', 'Square', 'Arch', 'Sunny', 'Heart', 'Cookie4Sided', 'Clover4Leaf', 'Burst', 'Gem']) expect(MATERIAL_SHAPE_NAMES).toContain(expected);
    for (const name of MATERIAL_SHAPE_NAMES) { const path = getMaterialShapePathData(name); expect(path, name).toBeTruthy(); expect(path!.startsWith('M'), name).toBe(true); expect(path!.length, name).toBeGreaterThan(80); }
    expect(getMaterialShapePathData('NotAShape')).toBeNull();
  });

  it('round-trips a Material shape layer through normalizeDocument', () => {
    const doc = createEmptyDocument(); doc.width = 1600; doc.height = 900;
    const layer = makeMaterialShapeLayer(doc, 'Heart', 300, 100, 400, 400); doc.layers.push(layer);
    const normalized = normalizeDocument(JSON.parse(JSON.stringify(doc)));
    const saved = normalized.layers[0]; expect(saved.kind).toBe('shape'); if (saved.kind === 'shape') { expect(saved.shapeName).toBe('Heart'); expect(saved.fill).toEqual({ kind: 'role', role: 'primary-container' }); }
  });

  it('migrates legacy image layers to contain mode (no accidental crop)', () => {
    const legacy = { width: 1080, height: 1080, background: { kind: 'role', role: 'surface' }, layers: [{ id: 'img', kind: 'image', name: 'legacy', x: 0, y: 0, width: 300, height: 200, opacity: 1, visible: true, locked: false, sourceId: 's1', cornerRadius: 0 }] } as unknown as ArtDocument;
    const normalized = normalizeDocument(legacy); const layer = normalized.layers[0]; expect(layer.kind).toBe('image'); if (layer.kind === 'image') expect(layer.imageFit).toBe('contain');
  });
});

describe('aspect-ratio-locked resize', () => {
  const start = { x: 50, y: 60, width: 300, height: 200 };
  it('keeps the image ratio from a diagonal corner drag', () => {
    const out = resizeBoundsAspect(start, 'se', 40, 5, 1.5);
    expect(out.width / out.height).toBeCloseTo(1.5, 8);
    expect(out.x).toBe(50); expect(out.y).toBe(60); expect(out.width).toBeCloseTo(340, 8);
  });
  it('anchors the opposite corner for w/n directions and uses the dominant axis', () => {
    const nw = resizeBoundsAspect(start, 'nw', -30, -10, 1.5);
    expect(nw.width / nw.height).toBeCloseTo(1.5, 8); expect(nw.x + nw.width).toBeCloseTo(350, 8); expect(nw.y + nw.height).toBeCloseTo(260, 8);
    const e = resizeBoundsAspect(start, 'e', -50, 0, 1.5); expect(e.width / e.height).toBeCloseTo(1.5, 8); expect(e.x).toBe(50); expect(e.width).toBeCloseTo(250, 8);
    const n = resizeBoundsAspect(start, 'n', 0, -50, 1.5); expect(n.width / n.height).toBeCloseTo(1.5, 8); expect(n.y + n.height).toBeCloseTo(260, 8);
  });
  it('respects a minimum size without breaking the ratio', () => {
    const tiny = resizeBoundsAspect(start, 'se', -900, -900, 1.5, 12); expect(tiny.width).toBeGreaterThanOrEqual(12); expect(tiny.height).toBeGreaterThanOrEqual(12); expect(tiny.width / tiny.height).toBeCloseTo(1.5, 8);
  });
});
