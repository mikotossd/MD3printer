import { describe, expect, it } from 'vitest';
import { DocumentHistory, type HistoryEntry } from '../src/editor/history';
import { createEmptyDocument } from '../src/editor/model';

function entry(n: number): HistoryEntry {
  const document = createEmptyDocument();
  document.width = 1080 + n; document.layers = [{ id: 'l' + n, kind: 'rect', name: 'r', x: n, y: n, width: 10, height: 10, opacity: 1, visible: true, locked: false, rotation: 0, fill: { kind: 'role', role: 'primary' }, cornerRadius: 0 }];
  return { document, currentThemeId: 'theme-' + n };
}

describe('DocumentHistory', () => {
  it('supports well beyond 50 undo steps and redo', () => {
    const history = new DocumentHistory(100);
    for (let n = 1; n <= 70; n += 1) history.record(entry(n));
    expect(history.depth).toBe(70);
    let current = entry(71);
    for (let n = 70; n >= 1; n -= 1) {
      const previous = history.undo(current);
      expect(previous).not.toBeNull(); current = previous!;
      expect(current.document.width).toBe(1080 + n);
    }
    expect(history.canUndo).toBe(false);
    expect(history.redoDepth).toBe(70);
    for (let n = 2; n <= 71; n += 1) { current = history.redo(current)!; expect(current.document.width).toBe(1080 + n); }
    expect(history.canRedo).toBe(false);
  });

  it('bounds the stack at its limit and a new record clears redo', () => {
    const history = new DocumentHistory(100);
    for (let n = 1; n <= 130; n += 1) history.record(entry(n));
    expect(history.depth).toBe(100);
    let current = entry(131);
    current = history.undo(current)!; expect(current.document.width).toBe(1210);
    expect(history.canRedo).toBe(true);
    history.record(entry(999));
    expect(history.canRedo).toBe(false);
    expect(history.undo(current)?.document.width).toBe(999 + 1080);
  });
});
