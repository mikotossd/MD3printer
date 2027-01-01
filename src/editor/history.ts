import type { ArtDocument } from '../types';

export interface HistoryEntry {
  document: ArtDocument;
  currentThemeId: string | null;
}

function cloneEntry(entry: HistoryEntry): HistoryEntry {
  return { document: structuredClone(entry.document), currentThemeId: entry.currentThemeId };
}

/** Simple bounded undo/redo stack. A new record clears the redo branch. */
export class DocumentHistory {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];

  constructor(private readonly limit = 100) {}

  get canUndo(): boolean { return this.undoStack.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }
  get depth(): number { return this.undoStack.length; }
  get redoDepth(): number { return this.redoStack.length; }

  /** Call BEFORE mutating the document/theme. */
  record(entry: HistoryEntry): void {
    this.undoStack.push(cloneEntry(entry));
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  undo(current: HistoryEntry): HistoryEntry | null {
    const previous = this.undoStack.pop();
    if (!previous) return null;
    this.redoStack.push(cloneEntry(current));
    return cloneEntry(previous);
  }

  redo(current: HistoryEntry): HistoryEntry | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    this.undoStack.push(cloneEntry(current));
    return cloneEntry(next);
  }

  /** Used when an in-progress drag/shape creation is cancelled with Escape. */
  discardLastRecord(): void { this.undoStack.pop(); }

  clear(): void { this.undoStack = []; this.redoStack = []; }
}
