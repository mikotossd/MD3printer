import { describe, expect, it } from 'vitest';
import { findSnapAdjustment, findSpacingAdjustment } from '../src/editor/model';

describe('snapping math', () => {
  it('snaps a moving edge to the nearest target edge and returns its guide', () => {
    const result = findSnapAdjustment({ x: 100, y: 100, width: 100, height: 100 }, [{ x: 204, y: 0, width: 50, height: 50 }], 1000, 1000, 8);
    expect(result.dx).toBeCloseTo(4, 8); expect(result.dy).toBe(0); expect(result.guideX).toBe(204);
  });
  it('uses the artboard centre as an X candidate (and returns the guide)', () => {
    const result = findSnapAdjustment({ x: 180, y: 50, width: 100, height: 100 }, [], 600, 400, 60);
    expect(result.guideX).toBe(300); expect(result.dx).toBeCloseTo(20, 8);
  });
  it('keeps a guide when an edge is already exactly on the artboard centre', () => {
    const result = findSnapAdjustment({ x: 200, y: 50, width: 100, height: 100 }, [], 600, 400, 60);
    expect(result.guideX).toBe(300); expect(result.dx).toBe(0);
  });
  it('does not snap beyond the threshold', () => {
    const result = findSnapAdjustment({ x: 100, y: 100, width: 100, height: 100 }, [{ x: 212, y: 0, width: 50, height: 50 }], 1000, 1000, 8);
    expect(result.dx).toBe(0); expect(result.guideX).toBeUndefined();
  });

  it('snaps a selection to the midpoint of an existing horizontal gap (equal spacing)', () => {
    const result = findSpacingAdjustment({ x: 100, y: 100, width: 50, height: 50 }, [{ x: 0, y: 80, width: 100, height: 80 }, { x: 300, y: 80, width: 100, height: 80 }], 80);
    expect(result.dx).toBe(75); expect(result.dy).toBe(0); expect(result.gaps.length).toBe(1); expect(result.gaps[0].axis).toBe('x'); expect(result.gaps[0].start).toBe(100); expect(result.gaps[0].end).toBe(300);
  });
  it('does the same for a vertical gap and ignores gaps narrower than the selection', () => {
    const vertical = findSpacingAdjustment({ x: 100, y: 100, width: 50, height: 50 }, [{ x: 80, y: 0, width: 80, height: 100 }, { x: 80, y: 300, width: 80, height: 100 }], 80);
    expect(vertical.dy).toBe(75); expect(vertical.gaps[0].axis).toBe('y');
    const tooTight = findSpacingAdjustment({ x: 100, y: 100, width: 200, height: 50 }, [{ x: 0, y: 80, width: 100, height: 80 }, { x: 150, y: 80, width: 100, height: 80 }], 80);
    expect(tooTight.dx).toBe(0); expect(tooTight.gaps.length).toBe(0);
  });
});
