// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import 'fake-indexeddb/auto';
import { getEditablePathNodeIndices, getPathNodeScreenPoint, getRotateHandleCenter, fitView, getLayerHandleCenters, ROTATION_HANDLE_GAP } from '../src/editor/render';
import { createEmptyDocument, layerWorldBounds, normalizeDocument, rotatePoint } from '../src/editor/model';
import { buildTokens } from '../src/theme/schemes';
import { DEFAULT_SEED } from '../src/theme/monet';

vi.mock('../src/lib/image', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/image')>();
  return {
    ...actual,
    readImageFile: vi.fn(async (file: File) => {
      const budget = 24000; const rgba = new Uint8ClampedArray(budget * 4);
      const palette = file.name.includes('cool') ? [[38, 113, 220], [67, 190, 180], [190, 227, 246]] : [[241, 97, 80], [255, 190, 68], [40, 150, 145], [87, 79, 176], [231, 141, 172]];
      for (let i = 0; i < budget; i += 1) { const color = palette[Math.floor(i / Math.max(1, Math.floor(budget / palette.length))) % palette.length]; rgba.set([color[0], color[1], color[2], 255], i * 4); }
      return { width: 1200, height: 800, rgba, thumbDataUrl: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#7799cc"/></svg>'), fingerprint: 'fp-' + file.name + '-' + file.size, mime: file.type || 'image/png' };
    }),
  };
});

const fakeContexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
const exportSizes: number[][] = [];
let saved: typeof import('../src/lib/storage');

function getFakeContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const existing = fakeContexts.get(canvas); if (existing) return existing;
  const target: Record<string, unknown> = { canvas };
  target.measureText = (text: string) => ({ width: Array.from(text).reduce((sum, char) => sum + (char.codePointAt(0)! > 255 ? 12 : 7), 0) });
  for (const method of ['save', 'restore', 'setTransform', 'clearRect', 'fillRect', 'translate', 'scale', 'beginPath', 'rect', 'clip', 'fillText', 'ellipse', 'quadraticCurveTo', 'moveTo', 'lineTo', 'closePath', 'fill', 'drawImage', 'strokeRect', 'stroke', 'setLineDash']) target[method] = () => undefined;
  const context = new Proxy(target, {
    get(t, property) { if (property in t) return t[property as string]; return () => undefined; },
    set(t, property, value) { t[property as string] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  fakeContexts.set(canvas, context); return context;
}

async function waitFor(predicate: () => boolean, timeout = 5000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (predicate()) return; await new Promise((resolve) => setTimeout(resolve, 20)); }
  throw new Error('Timed out waiting for editor state');
}
function el<T extends HTMLElement = HTMLElement>(selector: string): T { const node = document.querySelector<T>(selector); if (!node) throw new Error('Missing ' + selector); return node; }
function click(node: Element | null): void { if (!node) throw new Error('Cannot click a missing node'); node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true })); }
function pointer(target: Element, type: string, x: number, y: number, pointerId = 17, modifiers: { shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = {}): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { clientX: x, clientY: y, pointerId, button: 0, buttons: type === 'pointerup' ? 0 : 1, shiftKey: Boolean(modifiers.shiftKey), altKey: Boolean(modifiers.altKey), ctrlKey: Boolean(modifiers.ctrlKey), metaKey: Boolean(modifiers.metaKey) });
  target.dispatchEvent(event);
}
const defaultView = fitView(createEmptyDocument(), 800, 600);
function changeInput(id: string, value: number | string): void {
  const node = document.getElementById(id) as HTMLInputElement;
  node.value = String(value);
  node.dispatchEvent(new Event('change', { bubbles: true }));
}
function screenOf(docX: number, docY: number): [number, number] { return [defaultView.offsetX + docX * defaultView.scale, defaultView.offsetY + docY * defaultView.scale]; }
async function waitSavedAndLoad() { await waitFor(() => el('#saveState').dataset.state === 'saved'); const state = (await saved.loadPersistedState())!; if (!state) throw new Error('No persisted state'); return state; }

describe('M2 editor smoke test (happy-dom)', () => {
  beforeAll(async () => {
    if (!window.matchMedia) Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
    if (!(HTMLElement.prototype as unknown as { attachInternals?: unknown }).attachInternals) {
      (HTMLElement.prototype as unknown as { attachInternals: () => unknown }).attachInternals = function () {
        const validity = { badInput: false, customError: false, patternMismatch: false, rangeOverflow: false, rangeUnderflow: false, stepMismatch: false, tooLong: false, tooShort: false, typeMismatch: false, valueMissing: false, valid: true };
        return { role: '', ariaLabel: '', ariaChecked: null, ariaDisabled: null, form: null, labels: [], states: new Set(), validity, validationMessage: '', willValidate: false, checkValidity: () => true, reportValidity: () => true, setFormValue() {}, setValidity() {} };
      };
    }
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value(this: HTMLCanvasElement, type: string) { return type === '2d' ? getFakeContext(this) : null; } });
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', { configurable: true, value(this: HTMLCanvasElement, callback: (blob: Blob | null) => void) { exportSizes.push([this.width, this.height]); callback(new Blob(['png'], { type: 'image/png' })); } });
    Object.defineProperty(HTMLAnchorElement.prototype, 'click', { configurable: true, value() { /* happy-dom has no downloads; dimensions are recorded by toBlob above */ } });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:test-' + Math.random().toString(36).slice(2) });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => undefined });
    class InstantImage {
      width = 1200; height = 800; decoding = ''; onload: ((event: Event) => void) | null = null; onerror: ((event: Event) => void) | null = null; #src = '';
      set src(value: string) { this.#src = value; queueMicrotask(() => this.onload?.(new Event('load'))); }
      get src(): string { return this.#src; }
    }
    Object.defineProperty(window, 'Image', { configurable: true, value: InstantImage });
    const html = fs.readFileSync('index.html', 'utf8'); const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? '';
    document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/gi, '');
    document.head.innerHTML = '<meta name="theme-color" content="#6750A4">';
    await import('../src/main');
    await waitFor(() => document.querySelectorAll('.source-item').length === 1);
    await waitFor(() => document.querySelectorAll('.seed-tile').length >= 3);
    saved = await import('../src/lib/storage');
    const viewport = el('#canvasViewport'); const canvas = el<HTMLCanvasElement>('#designCanvas');
    for (const node of [viewport, canvas]) { Object.defineProperty(node, 'clientWidth', { configurable: true, value: 800 }); Object.defineProperty(node, 'clientHeight', { configurable: true, value: 600 }); }
    canvas.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, toJSON() {} }) as DOMRect;
  }, 20000);

  it('opens the M2 canvas view from the top switcher with a quiet empty state, not duplicate quick actions', () => {
    expect(el('#editorMain').hidden).toBe(true);
    click(el('#viewEditorBtn'));
    expect(el('#editorMain').hidden).toBe(false);
    expect(el('#labMain').hidden).toBe(true);
    expect(el('#docSizeLabel').textContent).toContain('1080 × 1080');
    expect(el('#canvasEmpty').hidden).toBe(false);
    expect(document.getElementById('actualSizeBtn')).toBeNull(); expect(document.querySelectorAll('#canvasEmpty md-gb-button').length).toBe(0); expect(el('#canvasEmpty').textContent).toContain('画板还是空的');
    expect(el('#editorLayerCount').textContent).toContain('0');
    const fitLabel = el('#zoomLabel').textContent; expect(fitLabel).toMatch(/%$/);
    click(el('#zoomInBtn')); expect(el('#zoomLabel').textContent).not.toBe(fitLabel);
    click(el('#fitViewBtn')); expect(el('#zoomLabel').textContent).toBe(fitLabel);
  });

  it('opens the always-visible artboard-size dialog, respects ratio lock and applies a rectangular board', async () => {
    const fitLabel = el('#zoomLabel').textContent;
    click(el('#openDocSizeBtn'));
    const dialog = el<HTMLElement & { open?: boolean }>('#docSizeDialog'); expect(dialog.open).toBe(true);
    const width = el<HTMLInputElement>('#docSizeDialogWidth'); const height = el<HTMLInputElement>('#docSizeDialogHeight');
    expect(width.value).toBe('1080'); expect(height.value).toBe('1080');
    width.value = '1600'; width.dispatchEvent(new Event('input', { bubbles: true }));
    expect(height.value).toBe('1600');
    click(document.querySelector('[data-doc-size-preset="1600x900"]'));
    expect(width.value).toBe('1600'); expect(height.value).toBe('900');
    click(el('#docSizeDialogApply')); expect(dialog.open).toBe(false);
    let state = await waitSavedAndLoad(); expect(state.document.width).toBe(1600); expect(state.document.height).toBe(900);
    expect(el('#docSizeLabel').textContent).toContain('1600 × 900');
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    state = (await saved.loadPersistedState())!; expect(state.document.width).toBe(1080); expect(state.document.height).toBe(1080);
    expect(el('#zoomLabel').textContent).toBe(fitLabel);
  });

  it('drags the artboard edge handle directly, undoes it, and Esc cancels an in-progress frame resize', async () => {
    const canvas = el<HTMLCanvasElement>('#designCanvas');
    const [hx, hy] = screenOf(1080, 1080);
    pointer(canvas, 'pointerdown', hx, hy, 25); pointer(canvas, 'pointermove', hx + 30, hy + 20, 25); pointer(canvas, 'pointerup', hx + 30, hy + 20, 25);
    await waitFor(() => !el('#docSizeLabel').textContent?.includes('1080 × 1080'));
    let state = await waitSavedAndLoad();
    expect(state.document.width).toBeGreaterThan(1080); expect(state.document.height).toBeGreaterThan(1080);
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    state = (await saved.loadPersistedState())!; expect(state.document.width).toBe(1080); expect(state.document.height).toBe(1080);
    // A drag that is cancelled by Esc restores the document before it was committed.
    pointer(canvas, 'pointerdown', hx, hy, 26); pointer(canvas, 'pointermove', hx + 30, hy + 20, 26);
    expect(el('#docSizeLabel').textContent).not.toBe('1080 × 1080 px');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    pointer(canvas, 'pointerup', hx + 30, hy + 20, 26);
    expect(el('#docSizeLabel').textContent).toBe('1080 × 1080 px');
    expect((await saved.loadPersistedState())!.document.width).toBe(1080);
  });

  it('adds a text layer from the empty state and commits multi-line inline editing', async () => {
    click(el('#toolText')); const canvas = el<HTMLCanvasElement>('#designCanvas'); pointer(canvas, 'pointerdown', ...screenOf(220, 320), 41); pointer(canvas, 'pointerup', ...screenOf(220, 320), 41);
    expect(document.querySelectorAll('.editor-layer-row').length).toBe(1);
    const textarea = el<HTMLTextAreaElement>('#textEditor');
    await waitFor(() => !textarea.hidden);
    expect(textarea.value).toBe('双击编辑文字');
    textarea.value = 'MY CARD\nHELLO M2'; textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('blur'));
    expect(textarea.hidden).toBe(true);
    expect(el('#selectedLayerKind').textContent).toContain('文字');
    expect(el('#textProps').hidden).toBe(false);
    expect(el('#textContrastHint').textContent).toMatch(/:1/);
    const state = await waitSavedAndLoad();
    const layer = state.document.layers[0];
    expect(layer.kind).toBe('text');
    expect(layer.kind === 'text' ? layer.text : '').toBe('MY CARD\nHELLO M2');
  });

  it('adds a Square from the MD3 shape library, sets geometry, adds an image, aspect-locks its resize and brings a clicked layer to front', async () => {
    click(el('#toolShapeLibrary'));
    const shapeDialog = el<HTMLElement & { open?: boolean }>('#shapeLibraryDialog'); expect(shapeDialog.open).toBe(true);
    click(document.querySelector('.shape-tile[data-shape-name="Square"]'));
    await waitFor(() => document.querySelectorAll('.editor-layer-row').length === 2);
    expect(el('#selectedLayerKind').textContent).toContain('Square');

    changeInput('propX', 100); changeInput('propY', 600); changeInput('propW', 400); changeInput('propH', 250);
    const shapeState = await waitSavedAndLoad(); const square = shapeState.document.layers.find((layer) => layer.kind === 'shape');
    if (!square || square.kind !== 'shape') throw new Error('no square');
    expect([square.shapeName, square.x, square.y, square.width, square.height]).toEqual(['Square', 100, 600, 400, 250]);

    click(document.querySelector('.editor-source-thumb'));
    await waitFor(() => document.querySelectorAll('.editor-layer-row').length === 3);
    const state = await waitSavedAndLoad();
    expect(state.document.layers.map((layer) => layer.kind)).toEqual(['text', 'shape', 'image']);
    const imageLayer = state.document.layers[2]; if (imageLayer.kind !== 'image') throw new Error('no image');
    expect(imageLayer.imageFit).toBe('contain');
    const imageOldW = Number(el<HTMLInputElement>('#propW').value);
    const canvas = el<HTMLCanvasElement>('#designCanvas');
    const [ihx, ihy] = screenOf(imageLayer.x + imageLayer.width, imageLayer.y + imageLayer.height);
    pointer(canvas, 'pointerdown', ihx, ihy, 24); pointer(canvas, 'pointermove', ihx + 40, ihy + 5, 24); pointer(canvas, 'pointerup', ihx + 40, ihy + 5, 24);
    await waitFor(() => Number(el<HTMLInputElement>('#propW').value) > imageOldW);
    const imageAfterResize = await waitSavedAndLoad(); const resizedImage = imageAfterResize.document.layers.find((layer) => layer.kind === 'image');
    if (!resizedImage || resizedImage.kind !== 'image') throw new Error('resized layer is not image');
    expect(resizedImage.width).toBeGreaterThan(imageLayer.width);
    expect(resizedImage.width / resizedImage.height).toBeCloseTo(imageLayer.width / imageLayer.height, 2);
    expect(resizedImage.width / resizedImage.height).toBeCloseTo(1.5, 2);

    // Click the part of the Square that is not covered by the image: it should rise to the top of the layer stack.
    const [mx, my] = screenOf(150, 820);
    pointer(canvas, 'pointerdown', mx, my, 30); pointer(canvas, 'pointerup', mx, my, 30);
    await waitFor(() => document.querySelector('.editor-layer-row .layer-name')?.textContent?.includes('Square') === true);
    const raised = await waitSavedAndLoad();
    expect(raised.document.layers.map((layer) => layer.kind)).toEqual(['text', 'image', 'shape']);
    expect(el('#selectedLayerKind').textContent).toContain('Square');
  });

  it('resizes with a handle as exactly one undo step and redo repeats it', async () => {
    const before = await saved.loadPersistedState(); if (!before) throw new Error('no state');
    const rect = before.document.layers.find((layer) => layer.kind === 'shape'); if (!rect) throw new Error('no shape');
    click(document.querySelector('.editor-layer-select[data-layer-id="' + rect.id + '"]'));
    expect(el('#selectedLayerKind').textContent).toContain('Square');
    const oldW = el<HTMLInputElement>('#propW').value;
    const [hx, hy] = screenOf(rect.x + rect.width, rect.y + rect.height);
    const canvas = el<HTMLCanvasElement>('#designCanvas');
    pointer(canvas, 'pointerdown', hx, hy, 22); pointer(canvas, 'pointermove', hx + 30, hy + 20, 22); pointer(canvas, 'pointerup', hx + 30, hy + 20, 22);
    await waitFor(() => el<HTMLInputElement>('#propW').value !== oldW);
    const grownW = el<HTMLInputElement>('#propW').value;
    expect(Number(grownW)).toBeGreaterThan(Number(oldW));
    click(el('#undoBtn'));
    expect(el<HTMLInputElement>('#propW').value).toBe(oldW);
    await waitFor(() => el('#saveState').dataset.state === 'saved');
    click(el('#redoBtn'));
    expect(el<HTMLInputElement>('#propW').value).toBe(grownW);
    await waitFor(() => el('#saveState').dataset.state === 'saved');
  });

  it('applies a new theme without moving layers, keeps custom colors, and one undo restores the theme', async () => {
    const before = await saved.loadPersistedState(); if (!before) throw new Error('no state');
    const shapeSelect = el<HTMLSelectElement>('#shapeFillRole');
    shapeSelect.value = '__custom__'; shapeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    const hex = el<HTMLInputElement>('#shapeFillHex'); hex.value = '#FF3B30'; hex.dispatchEvent(new Event('change', { bubbles: true }));
    const customState = await waitSavedAndLoad(); const rectBefore = customState.document.layers.find((layer) => layer.kind === 'shape');
    expect(rectBefore && rectBefore.kind === 'shape' ? rectBefore.fill : null).toEqual({ kind: 'custom', hex: '#FF3B30' });
    const layoutBefore = customState.document.layers.map((layer) => [layer.x, layer.y, layer.width, layer.height]);
    const textBefore = customState.document.layers.find((layer) => layer.kind === 'text'); if (!textBefore || textBefore.kind !== 'text') throw new Error('no text');
    expect(textBefore.color).toEqual({ kind: 'role', role: 'on-surface' });
    const oldTokens = buildTokens(DEFAULT_SEED, 'tonalSpot', false);

    click(el('#viewLabBtn')); expect(el('#labMain').hidden).toBe(false);
    const input = el<HTMLInputElement>('#fileInput'); const file = new File([new Uint8Array([1, 2, 3])], 'cool-blue.png', { type: 'image/png' }); Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => el('#sourceCount').textContent === '2');
    await waitFor(() => document.querySelectorAll('.seed-tile').length >= 3);
    await new Promise((resolve) => setTimeout(resolve, 250));
    click(el('#applyBtn'));
    await waitFor(() => !el('#currentThemeName').textContent?.includes('还没有应用'));
    expect(el('#toastMessage').textContent).toContain('自定义颜色未变');
    const after = await waitSavedAndLoad();
    expect(after.snapshots.length).toBe(1); expect(after.currentThemeId).toBe(after.snapshots[0].id);
    expect(after.snapshots[0].tokens.primary).not.toBe(oldTokens.primary);
    expect(after.document.layers.map((layer) => [layer.x, layer.y, layer.width, layer.height])).toEqual(layoutBefore);
    const rectAfter = after.document.layers.find((layer) => layer.kind === 'shape');
    expect(rectAfter && rectAfter.kind === 'shape' ? rectAfter.fill : null).toEqual({ kind: 'custom', hex: '#FF3B30' });
    expect(after.document.layers.find((layer) => layer.kind === 'text')?.kind).toBe('text');
    const textAfter = after.document.layers.find((layer) => layer.kind === 'text'); if (textAfter && textAfter.kind === 'text') expect(textAfter.color).toEqual({ kind: 'role', role: 'on-surface' });

    click(el('#viewEditorBtn'));
    expect(el('#editorThemeName').textContent).toBe(after.snapshots[0].name);
    expect(el('#selectedLayerKind').textContent).toContain('Square');
    expect(el<HTMLInputElement>('#shapeFillHex').value).toBe('#FF3B30');
    expect(String(el('#shapeFillSwatch').style.backgroundColor).toLowerCase()).toBe('#ff3b30');
    const themeTokens = after.snapshots[0].tokens;
    const primaryOption = document.querySelector('#backgroundRole md-select-option[value="primary"]') as (HTMLElement & { displayText: string }) | null;
    expect(primaryOption?.querySelector('[slot="supporting-text"]')?.textContent).toBe(themeTokens.primary);
    expect(primaryOption?.displayText).toContain(themeTokens.primary);
    expect(String((primaryOption?.querySelector('.paint-option-swatch') as HTMLElement).style.backgroundColor).toLowerCase()).toBe(themeTokens.primary.toLowerCase());
    expect(primaryOption?.displayText.startsWith('主色 · ')).toBe(true);
    expect(document.querySelector('#backgroundRole')?.textContent ?? '').not.toContain('surface-container');
    click(el('#undoBtn'));
    await waitFor(() => el('#saveState').dataset.state === 'saved');
    const undone = await saved.loadPersistedState(); expect(undone?.currentThemeId).toBeNull();
    expect(el('#editorThemeName').textContent).toContain('尚未应用');
    click(el('#redoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    expect((await saved.loadPersistedState())?.currentThemeId).toBe(after.snapshots[0].id);
  });

  it('exports via an explicit 1x/2x dialog and removes the ambiguous multiplier selector', async () => {
    exportSizes.length = 0;
    expect(document.getElementById('exportScale')).toBeNull();
    click(el('#exportBtn'));
    const dialog = el<HTMLElement & { open?: boolean }>('#exportDialog'); expect(dialog.open).toBe(true);
    expect(el('#export1xDetail').textContent).toContain('1080 × 1080'); expect(el('#export2xDetail').textContent).toContain('2160 × 2160');
    click(el('#export1xBtn'));
    await waitFor(() => exportSizes.length === 1); expect(dialog.open).toBe(false);
    click(el('#exportBtn')); click(el('#export2xBtn'));
    await waitFor(() => exportSizes.length === 2);
    expect(exportSizes).toEqual([[1080, 1080], [2160, 2160]]);
  });

  it('applies a size preset as one undoable change, and reset draft needs confirmation + undo', async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(el('#inspectorEmpty').hidden).toBe(false);
    click(document.querySelector('[data-size-preset="1600x900"]'));
    const sizedState = await waitSavedAndLoad(); expect(sizedState.document.width).toBe(1600); expect(sizedState.document.height).toBe(900);
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    const afterSizeUndo = await saved.loadPersistedState(); expect(afterSizeUndo?.document.width).toBe(1080);
    const layersBeforeReset = afterSizeUndo?.document.layers.length ?? -1;
    click(el('#resetDocBtn')); const dialog = el('#resetDocDialog') as HTMLElement & { open?: boolean }; expect(dialog.open).toBe(true);
    click(el('#resetDocCancel')); expect(dialog.open).toBe(false); expect(el('#editorLayerCount').textContent).toContain(String(layersBeforeReset));
    click(el('#resetDocBtn')); click(el('#resetDocConfirm'));
    const resetState = await waitSavedAndLoad(); expect(resetState.document.layers.length).toBe(0); expect(el('#canvasEmpty').hidden).toBe(false);
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    const restoredAfterReset = await saved.loadPersistedState(); expect(restoredAfterReset?.document.layers.length).toBe(layersBeforeReset);
    expect(restoredAfterReset?.currentThemeId).toBeTruthy();
  });

  it('shows all 35 official MD3 Expressive shapes and swaps a shape from the library', async () => {
    const beforeCount = (await saved.loadPersistedState())!.document.layers.length;
    click(el('#toolShapeLibrary'));
    const dialog = el<HTMLElement & { open?: boolean }>('#shapeLibraryDialog'); expect(dialog.open).toBe(true);
    expect(document.querySelectorAll('#shapeLibraryGrid .shape-tile').length).toBe(35);
    expect(document.querySelectorAll('#basicShapeGrid .basic-shape-tile').length).toBe(10);
    expect(document.querySelector('.shape-tile[data-shape-name="Heart"]')).toBeTruthy();
    click(document.querySelector('.shape-tile[data-shape-name="Heart"]'));
    expect(dialog.open).toBe(false);
    await waitFor(() => document.querySelectorAll('.editor-layer-row').length === beforeCount + 1);
    expect(el('#selectedLayerKind').textContent).toContain('Heart');
    expect(el('#shapeCornerField').hidden).toBe(true);
    let state = await waitSavedAndLoad(); let shape = state.document.layers[state.document.layers.length - 1];
    expect(shape.kind).toBe('shape'); if (shape.kind === 'shape') expect(shape.shapeName).toBe('Heart');
    click(el('#changeShapeBtn')); expect(dialog.open).toBe(true);
    click(document.querySelector('.shape-tile[data-shape-name="Sunny"]'));
    await waitFor(() => el('#selectedLayerKind').textContent?.includes('Sunny') === true);
    state = await waitSavedAndLoad(); shape = state.document.layers[state.document.layers.length - 1];
    expect(shape.kind).toBe('shape'); if (shape.kind === 'shape') expect(shape.shapeName).toBe('Sunny');
  });

  it('offers basic shapes/lines and rotates a shape with the rotation handle or the numeric field', async () => {
    const beforeCount = (await saved.loadPersistedState())!.document.layers.length;
    click(el('#toolShapeLibrary'));
    click(document.querySelector('.basic-shape-tile[data-shape-name="basic-diamond"]'));
    await waitFor(() => document.querySelectorAll('.editor-layer-row').length === beforeCount + 1);
    expect(el('#selectedLayerKind').textContent).toContain('菱形');
    let state = await waitSavedAndLoad(); let shape = state.document.layers[state.document.layers.length - 1];
    expect(shape.kind).toBe('shape'); if (shape.kind === 'shape') expect(shape.shapeName).toBe('basic-diamond');

    const rotationInput = el<HTMLInputElement>('#propRotation'); rotationInput.value = '45'; rotationInput.dispatchEvent(new Event('change', { bubbles: true }));
    state = await waitSavedAndLoad(); shape = state.document.layers[state.document.layers.length - 1];
    expect(shape.rotation).toBeCloseTo(Math.PI / 4, 3);
    changeInput('propRotation', 0);
    state = await waitSavedAndLoad(); shape = state.document.layers[state.document.layers.length - 1];
    expect(shape.rotation).toBeCloseTo(0, 5);
    const handle = getRotateHandleCenter(shape, defaultView); const center = screenOf(shape.x + shape.width / 2, shape.y + shape.height / 2);
    const canvas = el<HTMLCanvasElement>('#designCanvas');
    pointer(canvas, 'pointerdown', handle.x, handle.y, 33); pointer(canvas, 'pointermove', center[0] + 200, center[1], 33); pointer(canvas, 'pointerup', center[0] + 200, center[1], 33);
    await waitFor(() => Math.abs(Number(el<HTMLInputElement>('#propRotation').value) - 90) < 2);
    state = await waitSavedAndLoad(); shape = state.document.layers[state.document.layers.length - 1];
    expect(shape.rotation).toBeCloseTo(Math.PI / 2, 2);
  });

  it('draws a hand-guided curve: pointer samples define the bend instead of a locked preset', async () => {
    const before = await saved.loadPersistedState(); if (!before) throw new Error('no state');
    const countBefore = before.document.layers.length; const canvas = el<HTMLCanvasElement>('#designCanvas');
    click(el('#toolDraw')); expect(el('#toolDraw').getAttribute('aria-pressed')).toBe('true');
    const pts = [[300, 300], [340, 280], [390, 340], [450, 430], [530, 400], [600, 330]];
    const sp = pts.map(([x, y]) => screenOf(x, y));
    pointer(canvas, 'pointerdown', sp[0][0], sp[0][1], 40);
    for (let i = 1; i < sp.length; i += 1) pointer(canvas, 'pointermove', sp[i][0], sp[i][1], 40);
    pointer(canvas, 'pointerup', sp[sp.length - 1][0], sp[sp.length - 1][1], 40);
    await waitFor(() => document.querySelectorAll('.editor-layer-row').length === countBefore + 1);
    expect(el('#selectedLayerKind').textContent).toContain('自由手绘');
    let state = await waitSavedAndLoad(); const path = state.document.layers[state.document.layers.length - 1] as any;
    expect(path.kind).toBe('path'); expect(path.points.length).toBeGreaterThanOrEqual(4);
    expect(path.width).toBeGreaterThan(200); expect(path.height).toBeGreaterThan(80);
    expect(path.points[1].y).not.toBe(path.points[0].y);
    expect(new Set(path.points.map((p: any) => p.x.toFixed(3))).size).toBeGreaterThan(2);
    expect(el('#toolSelect').getAttribute('aria-pressed')).toBe('true');
    const widthInput = el<HTMLInputElement>('#propPathWidth'); widthInput.value = '20'; widthInput.dispatchEvent(new Event('change', { bubbles: true }));
    state = await waitSavedAndLoad(); expect((state.document.layers[state.document.layers.length - 1] as any).strokeWidth).toBe(20);
  });

  it('supports marquee multi-select, Shift-click toggle, and a group move as one undo step', async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const state = (await saved.loadPersistedState())!;
    const visible = state.document.layers.filter((layer) => layer.visible && !layer.locked); expect(visible.length).toBeGreaterThan(1);
    const boxes = visible.map((layer) => layerWorldBounds(layer));
    const sx = Math.max(2, Math.min(...boxes.map((box) => box.x)) - 20), sy = Math.max(2, Math.min(...boxes.map((box) => box.y)) - 20);
    const ex = Math.min(1078, Math.max(...boxes.map((box) => box.x + box.width)) + 20), ey = Math.min(1078, Math.max(...boxes.map((box) => box.y + box.height)) + 20);
    const canvas = el<HTMLCanvasElement>('#designCanvas');
    pointer(canvas, 'pointerdown', ...screenOf(sx, sy), 51); pointer(canvas, 'pointermove', ...screenOf(ex, ey), 51); pointer(canvas, 'pointerup', ...screenOf(ex, ey), 51);
    await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === visible.length);
    expect(el('#inspectorMulti').hidden).toBe(false); expect(el('#inspectorSelected').hidden).toBe(true);
    expect(el('#multiSelectionHeading').textContent).toContain(String(visible.length));
    click(el('#alignRightBtn')); const aligned = await waitSavedAndLoad();
    const rightEdges = aligned.document.layers.filter((l) => visible.some((v) => v.id === l.id)).map((l) => { const b = layerWorldBounds(l); return b.x + b.width; });
    expect(Math.max(...rightEdges) - Math.min(...rightEdges)).toBeLessThan(1);
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    const opacityInput = el<HTMLInputElement>('#multiOpacity'); opacityInput.value = '50'; opacityInput.dispatchEvent(new Event('change', { bubbles: true }));
    const faded = await waitSavedAndLoad(); expect(faded.document.layers.filter((l) => visible.some((v) => v.id === l.id)).every((l) => Math.abs(l.opacity - .5) < 1e-9)).toBe(true);
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    const before = state.document.layers.map((layer) => [layer.x, layer.y]);
    const top = state.document.layers[state.document.layers.length - 1];
    const center = screenOf(top.x + top.width / 2, top.y + top.height / 2);
    const dx = 30, dy = 18;
    pointer(canvas, 'pointerdown', center[0], center[1], 52); pointer(canvas, 'pointermove', center[0] + dx, center[1] + dy, 52); pointer(canvas, 'pointerup', center[0] + dx, center[1] + dy, 52);
    const moved = await waitSavedAndLoad();
    const expectedDx = Math.round(dx / defaultView.scale), expectedDy = Math.round(dy / defaultView.scale);
    for (let i = 0; i < before.length; i += 1) { expect(moved.document.layers[i].x).toBeCloseTo(before[i][0] + expectedDx, 5); expect(moved.document.layers[i].y).toBeCloseTo(before[i][1] + expectedDy, 5); }
    const movedTop = moved.document.layers[moved.document.layers.length - 1];
    const movedCenter = screenOf(movedTop.x + movedTop.width / 2, movedTop.y + movedTop.height / 2);
    pointer(canvas, 'pointerdown', movedCenter[0], movedCenter[1], 53, { shiftKey: true });
    await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === visible.length - 1);
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    const undone = (await saved.loadPersistedState())!;
    for (let i = 0; i < before.length; i += 1) { expect(undone.document.layers[i].x).toBeCloseTo(before[i][0], 5); expect(undone.document.layers[i].y).toBeCloseTo(before[i][1], 5); }
  });

  it('groups/ungroups the multi-selection and clicking one member selects the whole group', async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const state = (await saved.loadPersistedState())!; const visible = state.document.layers.filter((layer) => layer.visible && !layer.locked);
    const boxes = visible.map((layer) => layerWorldBounds(layer));
    const sx = Math.max(2, Math.min(...boxes.map((b) => b.x)) - 20), sy = Math.max(2, Math.min(...boxes.map((b) => b.y)) - 20);
    const ex = Math.min(1078, Math.max(...boxes.map((b) => b.x + b.width)) + 20), ey = Math.min(1078, Math.max(...boxes.map((b) => b.y + b.height)) + 20);
    const canvas = el<HTMLCanvasElement>('#designCanvas');
    pointer(canvas, 'pointerdown', ...screenOf(sx, sy), 61); pointer(canvas, 'pointermove', ...screenOf(ex, ey), 61); pointer(canvas, 'pointerup', ...screenOf(ex, ey), 61);
    await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === visible.length);
    click(el('#groupSelectionBtn'));
    const grouped = await waitSavedAndLoad();
    const groupedIds = visible.map((layer) => grouped.document.layers.find((item) => item.id === layer.id)!.groupId);
    expect(new Set(groupedIds).size).toBe(1); expect(groupedIds[0]).toBeTruthy();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelectorAll('.editor-layer-row.is-selected').length).toBe(0);
    const top = grouped.document.layers[grouped.document.layers.length - 1];
    const center = screenOf(top.x + top.width / 2, top.y + top.height / 2);
    pointer(canvas, 'pointerdown', center[0], center[1], 62); pointer(canvas, 'pointerup', center[0], center[1], 62);
    await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === visible.length);
    click(el('#ungroupSelectionBtn')); const ungrouped = await waitSavedAndLoad();
    expect(visible.every((layer) => !ungrouped.document.layers.find((item) => item.id === layer.id)!.groupId)).toBe(true);
  });

  it('has a 100% view control and flips the selected layer horizontally/vertically', async () => {
    const row = document.querySelector('.editor-layer-select'); if (!row) throw new Error('no layer row');
    click(row); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    el('#zoomLabel').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })); expect(el('#zoomLabel').textContent).toBe('100%');
    const layerId = (row as HTMLElement).dataset.layerId!; const layer = (await saved.loadPersistedState())!.document.layers.find((item) => item.id === layerId)!;
    click(el('#flipHorizontalBtn')); const afterX = await waitSavedAndLoad(); expect((afterX.document.layers.find((item) => item.id === layerId) as any).flipX).toBe(true);
    click(el('#flipVerticalBtn')); const afterY = await waitSavedAndLoad(); expect((afterY.document.layers.find((item) => item.id === layerId) as any).flipX).toBe(true); expect((afterY.document.layers.find((item) => item.id === layerId) as any).flipY).toBe(true);
    expect(layer.id).toBe(layerId);
  });

  it('resizes around the centre with Alt and rotates/resizes a multi-selection around its group bounds', async () => {
    click(el('#fitViewBtn')); let state = (await saved.loadPersistedState())!;
    const chosen = state.document.layers.find((layer) => !layer.locked && Math.abs(layer.rotation) < 1e-6 && !layer.groupId); if (!chosen) throw new Error('no upright layer');
    click(document.querySelector('.editor-layer-select[data-layer-id="' + chosen.id + '"]'));
    await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    const canvas = el<HTMLCanvasElement>('#designCanvas');
    const east = getLayerHandleCenters(chosen, defaultView).find((center) => center.handle === 'e')!;
    pointer(canvas, 'pointerdown', east.x, east.y, 71); pointer(canvas, 'pointermove', east.x + 30, east.y, 71, { altKey: true }); pointer(canvas, 'pointerup', east.x + 30, east.y, 71);
    const resized = await waitSavedAndLoad(); const after = resized.document.layers.find((layer) => layer.id === chosen.id)!;
    expect(after.x + after.width / 2).toBeCloseTo(chosen.x + chosen.width / 2, 4); expect(after.y + after.height / 2).toBeCloseTo(chosen.y + chosen.height / 2, 4);
    expect(after.width).toBeCloseTo(chosen.width + 2 * (30 / defaultView.scale), 2); expect(after.height).toBeCloseTo(chosen.height, 5);
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    state = (await saved.loadPersistedState())!; const visible = state.document.layers.filter((layer) => layer.visible && !layer.locked);
    const boxes = visible.map((layer) => layerWorldBounds(layer));
    const sx0 = Math.max(2, Math.min(...boxes.map((b) => b.x)) - 20), sy0 = Math.max(2, Math.min(...boxes.map((b) => b.y)) - 20);
    const ex0 = Math.min(1078, Math.max(...boxes.map((b) => b.x + b.width)) + 20), ey0 = Math.min(1078, Math.max(...boxes.map((b) => b.y + b.height)) + 20);
    pointer(canvas, 'pointerdown', ...screenOf(sx0, sy0), 72); pointer(canvas, 'pointermove', ...screenOf(ex0, ey0), 72); pointer(canvas, 'pointerup', ...screenOf(ex0, ey0), 72);
    await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === visible.length);
    const gx = Math.min(...boxes.map((b) => b.x)), gy = Math.min(...boxes.map((b) => b.y)), gMaxX = Math.max(...boxes.map((b) => b.x + b.width)), gMaxY = Math.max(...boxes.map((b) => b.y + b.height));
    const gcx = (gx + gMaxX) / 2, gcy = (gy + gMaxY) / 2; const screenCenter = screenOf(gcx, gcy);
    pointer(canvas, 'pointerdown', screenCenter[0], screenCenter[1] - (gcy - gy) * defaultView.scale - ROTATION_HANDLE_GAP, 73);
    pointer(canvas, 'pointermove', screenCenter[0] + 200, screenCenter[1], 73); pointer(canvas, 'pointerup', screenCenter[0] + 200, screenCenter[1], 73);
    const rotated = await waitSavedAndLoad();
    for (const base of visible) { const now = rotated.document.layers.find((layer) => layer.id === base.id)!; const c = rotatePoint(base.x + base.width / 2, base.y + base.height / 2, gcx, gcy, Math.PI / 2); expect(now.x + now.width / 2).toBeCloseTo(c.x, 2); expect(now.y + now.height / 2).toBeCloseTo(c.y, 2); }
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    pointer(canvas, 'pointerdown', ...screenOf(gMaxX, gMaxY), 74); pointer(canvas, 'pointermove', screenOf(gMaxX, gMaxY)[0] + 30, screenOf(gMaxX, gMaxY)[1] + 20, 74); pointer(canvas, 'pointerup', screenOf(gMaxX, gMaxY)[0] + 30, screenOf(gMaxX, gMaxY)[1] + 20, 74);
    const scaled = await waitSavedAndLoad(); const newBoxes = scaled.document.layers.filter((layer) => visible.some((item) => item.id === layer.id)).map((layer) => layerWorldBounds(layer));
    expect(Math.max(...newBoxes.map((b) => b.x + b.width))).toBeCloseTo(gMaxX + 30 / defaultView.scale, 1);
    expect(Math.max(...newBoxes.map((b) => b.y + b.height))).toBeCloseTo(gMaxY + 20 / defaultView.scale, 1);
  });

  it('adds a role-bound stroke to shape layers with editable width and custom hex', async () => {
    const state = (await saved.loadPersistedState())!; const shape = state.document.layers.find((layer) => layer.kind === 'shape' && layer.shapeName === 'Square'); if (!shape) throw new Error('no Square');
    click(document.querySelector('.editor-layer-select[data-layer-id="' + shape.id + '"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    expect(el('#shapeStrokeFields').hidden).toBe(false);
    expect(document.querySelectorAll('#shapeStrokeRole md-select-option').length).toBe(23);
    const width = el<HTMLInputElement>('#shapeStrokeWidth'); width.value = '30'; width.dispatchEvent(new Event('change', { bubbles: true }));
    let after = await waitSavedAndLoad(); let next = after.document.layers.find((layer) => layer.id === shape.id)!; if (next.kind !== 'shape') throw new Error('not shape');
    expect(next.stroke).toEqual({ kind: 'role', role: 'outline' }); expect(next.strokeWidth).toBe(30); expect(next.strokeStyle).toBe('solid');
    const hex = el<HTMLInputElement>('#shapeStrokeHex'); hex.value = '#FF3B30'; hex.dispatchEvent(new Event('change', { bubbles: true }));
    after = await waitSavedAndLoad(); next = after.document.layers.find((layer) => layer.id === shape.id)!; if (next.kind !== 'shape') throw new Error('not shape');
    expect(next.stroke).toEqual({ kind: 'custom', hex: '#FF3B30' });
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
  });

  it('applies generic blur and shadow effects to a selected layer', async () => {
    const state = (await saved.loadPersistedState())!; const selectedRow = document.querySelector<HTMLElement>('.editor-layer-row.is-selected'); if (!selectedRow?.dataset.layerId) throw new Error('no selected layer');
    const id = selectedRow.dataset.layerId; const blur = el<HTMLInputElement>('#propBlur'); blur.value = '6'; blur.dispatchEvent(new Event('change', { bubbles: true }));
    let after = await waitSavedAndLoad(); let layer = after.document.layers.find((item) => item.id === id)!; expect(layer.blur).toBe(6);
    const shadow = el<HTMLInputElement>('#propShadow'); shadow.checked = true; shadow.dispatchEvent(new Event('change', { bubbles: true }));
    const sb = el<HTMLInputElement>('#propShadowBlur'); sb.value = '14'; sb.dispatchEvent(new Event('change', { bubbles: true }));
    const sx = el<HTMLInputElement>('#propShadowOffsetX'); sx.value = '5'; sx.dispatchEvent(new Event('change', { bubbles: true }));
    const sy = el<HTMLInputElement>('#propShadowOffsetY'); sy.value = '9'; sy.dispatchEvent(new Event('change', { bubbles: true }));
    after = await waitSavedAndLoad(); layer = after.document.layers.find((item) => item.id === id)!;
    expect(layer.shadow).toBe(true); expect(layer.shadowBlur).toBe(14); expect(layer.shadowOffsetX).toBe(5); expect(layer.shadowOffsetY).toBe(9);
    // effects are stored in history and undo restores the previous values
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
  });

  it('crops an image by dragging a normalized rectangle in the crop dialog, with undo', async () => {
    const before = (await saved.loadPersistedState())!; const image = before.document.layers.find((layer) => layer.kind === 'image'); if (!image) throw new Error('no image layer');
    click(document.querySelector('.editor-layer-select[data-layer-id="' + image.id + '"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    click(el('#cropImageBtn')); const dialog = el<HTMLElement & { open?: boolean }>('#cropDialog'); await waitFor(() => dialog.open === true);
    const stage = el('#cropStage'); Object.defineProperty(stage, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }) });
    pointer(stage, 'pointerdown', 50, 25, 81); pointer(stage, 'pointermove', 150, 75, 81); pointer(stage, 'pointerup', 150, 75, 81);
    click(el('#cropApply')); await waitFor(() => dialog.open === false);
    const cropped = await waitSavedAndLoad(); const got = cropped.document.layers.find((layer) => layer.id === image.id)!; if (got.kind !== 'image') throw new Error('not image');
    expect(got.crop).toMatchObject({ x: .25, y: .25, width: .5, height: .5 }); expect(el('#imageCropSummary').hidden).toBe(false);
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    const undone = (await saved.loadPersistedState())!.document.layers.find((layer) => layer.id === image.id)!; if (undone.kind !== 'image') throw new Error('not image'); expect(undone.crop ?? null).toBeNull();
  });

  it('edits a freehand path node and recomputes its normalised bbox as one undo step', async () => {
    const state = (await saved.loadPersistedState())!; const path = state.document.layers.find((layer) => layer.kind === 'path'); if (!path || path.kind !== 'path') throw new Error('no path');
    click(document.querySelector('.editor-layer-select[data-layer-id="' + path.id + '"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    const handles = getLayerHandleCenters(path, defaultView);
    const index = getEditablePathNodeIndices(path).find((i) => { const p = getPathNodeScreenPoint(path, i, defaultView)!; return handles.every((h) => Math.hypot(p.x - h.x, p.y - h.y) > 20); });
    if (index === undefined) throw new Error('no editable interior node'); const point = getPathNodeScreenPoint(path, index, defaultView)!;
    const beforeAbs = { x: path.x + path.points[index].x * path.width, y: path.y + path.points[index].y * path.height };
    const canvas = el<HTMLCanvasElement>('#designCanvas');
    pointer(canvas, 'pointerdown', point.x, point.y, 91); pointer(canvas, 'pointermove', point.x + 40, point.y + 20, 91); pointer(canvas, 'pointerup', point.x + 40, point.y + 20, 91);
    const moved = await waitSavedAndLoad(); const next = moved.document.layers.find((layer) => layer.id === path.id)!; if (next.kind !== 'path') throw new Error('not path');
    expect(next.points.length).toBe(path.points.length);
    expect(next.x + next.points[index].x * next.width).toBeCloseTo(beforeAbs.x + 40 / defaultView.scale, 2);
    expect(next.y + next.points[index].y * next.height).toBeCloseTo(beforeAbs.y + 20 / defaultView.scale, 2);
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    const undone = (await saved.loadPersistedState())!.document.layers.find((layer) => layer.id === path.id)!; if (undone.kind !== 'path') throw new Error('not path');
    expect(undone.x + undone.points[index].x * undone.width).toBeCloseTo(beforeAbs.x, 2);
  });

  it('copies/cuts/pastes layers with undo, supports paste-in-place and copy/paste style shortcuts', async () => {
    const press = (key: string, mods: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ctrlKey: true, ...mods }));
    const state = (await saved.loadPersistedState())!; const original = state.document.layers.find((layer) => layer.kind === 'path')!; const count = state.document.layers.length;
    click(document.querySelector('.editor-layer-select[data-layer-id="' + original.id + '"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    press('c'); press('v'); await waitFor(() => document.querySelectorAll('.editor-layer-row').length === count + 1);
    let after = await waitSavedAndLoad(); let copy = after.document.layers[after.document.layers.length - 1];
    expect(copy.kind).toBe('path'); expect(copy.id).not.toBe(original.id); expect(copy.x).toBeCloseTo(original.x + 24, 5); expect(copy.y).toBeCloseTo(original.y + 24, 5);
    if (copy.kind === 'path' && original.kind === 'path') expect(copy.points).toEqual(original.points);
    press('v'); await waitFor(() => document.querySelectorAll('.editor-layer-row').length === count + 2);
    after = await waitSavedAndLoad(); copy = after.document.layers[after.document.layers.length - 1]; expect(copy.x).toBeCloseTo(original.x + 48, 5);
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
    click(document.querySelector('.editor-layer-select[data-layer-id="' + original.id + '"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    press('v', { shiftKey: true }); await waitFor(() => document.querySelectorAll('.editor-layer-row').length === count + 2);
    after = await waitSavedAndLoad(); copy = after.document.layers[after.document.layers.length - 1]; expect(copy.x).toBeCloseTo(original.x, 5); expect(copy.y).toBeCloseTo(original.y, 5); const placedCopyId = copy.id;
    // copy style from original, change the copy's stroke width, then paste style back
    press('c', { altKey: true }); const changed = copy; if (changed.kind !== 'path') throw new Error('copy not path');
    changeInput('propPathWidth', 77); await waitFor(() => el('#saveState').dataset.state === 'saved');
    click(document.querySelector('.editor-layer-select[data-layer-id="' + placedCopyId + '"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    press('v', { altKey: true }); await waitFor(() => el('#saveState').dataset.state === 'saved');
    const styled = (await saved.loadPersistedState())!.document.layers.find((layer) => layer.id === placedCopyId)!; expect(styled.kind).toBe('path'); if (styled.kind === 'path') expect(styled.strokeWidth).toBe(original.kind === 'path' ? original.strokeWidth : -1);
    // cut this copy and paste it back from clipboard
    press('x'); await waitFor(() => document.querySelectorAll('.editor-layer-row').length === count + 1);
    press('v'); await waitFor(() => document.querySelectorAll('.editor-layer-row').length === count + 2);
  });

  it('adds, switches, duplicates, reorders and deletes artboard pages with a toast undo', async () => {
    const before = (await saved.loadPersistedState())!; const firstPageId = before.currentPageId!; const layerCount = before.document.layers.length; const pageCountBefore = before.pages!.length;
    click(el('#addPageBtn')); let after = await waitSavedAndLoad(); expect(after.pages!.length).toBe(pageCountBefore + 1); expect(after.currentPageId).not.toBe(firstPageId); expect(after.document.layers.length).toBe(0);
    expect(el('#pageCount').textContent).toContain(String(pageCountBefore + 1)); expect(el('#editorLayerCount').textContent).toContain('0 层');
    click(document.querySelectorAll('.page-tab')[0]); after = await waitSavedAndLoad(); expect(after.currentPageId).toBe(firstPageId); expect(after.document.layers.length).toBe(layerCount);
    click(el('#duplicatePageBtn')); after = await waitSavedAndLoad(); expect(after.pages!.length).toBe(pageCountBefore + 2); expect(after.document.layers.length).toBe(layerCount);
    const duplicatedPageId = after.currentPageId!; expect(after.pages!.findIndex((page) => page.id === duplicatedPageId)).toBe(1);
    click(el('#pageDownBtn')); after = await waitSavedAndLoad(); expect(after.pages![2].id).toBe(duplicatedPageId); expect(after.pages![1].document.layers.length).toBe(0);
    click(el('#pageUpBtn')); after = await waitSavedAndLoad(); expect(after.pages![1].id).toBe(duplicatedPageId);
    click(el('#deletePageBtn')); after = await waitSavedAndLoad(); expect(after.pages!.length).toBe(pageCountBefore + 1);
    click(el('#toastAction')); after = await waitSavedAndLoad(); expect(after.pages!.length).toBe(pageCountBefore + 2); expect(after.pages!.some((page) => page.id === duplicatedPageId)).toBe(true);
  });

  it('resizes an existing crop rectangle with a corner handle instead of always redrawing it', async () => {
    const state = (await saved.loadPersistedState())!; const image = state.document.layers.find((layer) => layer.kind === 'image'); if (!image) throw new Error('no image on current page');
    click(document.querySelector('.editor-layer-select[data-layer-id="' + image.id + '"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    click(el('#cropImageBtn')); const dialog = el<HTMLElement & { open?: boolean }>('#cropDialog'); await waitFor(() => dialog.open === true);
    const stage = el('#cropStage'); Object.defineProperty(stage, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }) });
    pointer(stage, 'pointerdown', 197, 98, 101); pointer(stage, 'pointermove', 150, 75, 101); pointer(stage, 'pointerup', 150, 75, 101);
    click(el('#cropApply')); await waitFor(() => dialog.open === false);
    const after = await waitSavedAndLoad(); const got = after.document.layers.find((layer) => layer.id === image.id)!; if (got.kind !== 'image') throw new Error('not image');
    expect(got.crop).toMatchObject({ x: 0, y: 0, width: .75, height: .75 });
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved');
  });

  it('creates basic line/arrow as editable two-point paths and drags a line endpoint (plus path colour)', async () => {
    let state = (await saved.loadPersistedState())!; const before = state.document.layers.length;
    click(el('#toolShapeLibrary')); click(document.querySelector('.basic-shape-tile[data-shape-name="basic-line"]'));
    await waitFor(() => document.querySelectorAll('.editor-layer-row').length === before + 1); expect(el('#selectedLayerKind').textContent).toContain('直线');
    state = await waitSavedAndLoad(); let line = state.document.layers[state.document.layers.length - 1]; if (line.kind !== 'path') throw new Error('line not path');
    expect(line.pathKind).toBe('line'); expect(line.points.length).toBe(2); expect(line.points[0].y).toBeCloseTo(line.points[1].y, 5);
    const endPt = getPathNodeScreenPoint(line, 1, defaultView)!; const oldEnd = { x: line.x + line.points[1].x * line.width, y: line.y + line.points[1].y * line.height };
    const canvas = el<HTMLCanvasElement>('#designCanvas'); pointer(canvas, 'pointerdown', endPt.x, endPt.y, 111); pointer(canvas, 'pointermove', endPt.x + 28, endPt.y + 18, 111); pointer(canvas, 'pointerup', endPt.x + 28, endPt.y + 18, 111);
    state = await waitSavedAndLoad(); line = state.document.layers[state.document.layers.length - 1]; if (line.kind !== 'path') throw new Error('line not path');
    expect(line.points.length).toBe(2); expect(line.x + line.points[1].x * line.width).toBeCloseTo(oldEnd.x + 28 / defaultView.scale, 2); expect(line.y + line.points[1].y * line.height).toBeCloseTo(oldEnd.y + 18 / defaultView.scale, 2);
    const pathHex = el<HTMLInputElement>('#pathStrokeHex'); pathHex.value = '#00AAFF'; pathHex.dispatchEvent(new Event('change', { bubbles: true }));
    state = await waitSavedAndLoad(); line = state.document.layers[state.document.layers.length - 1]; if (line.kind !== 'path') throw new Error('line not path'); expect(line.stroke).toEqual({ kind: 'custom', hex: '#00AAFF' });
    click(el('#toolShapeLibrary')); click(document.querySelector('.basic-shape-tile[data-shape-name="basic-arrow"]'));
    await waitFor(() => el('#selectedLayerKind').textContent?.includes('箭头') === true); state = await waitSavedAndLoad(); const arrow = state.document.layers[state.document.layers.length - 1];
    expect(arrow.kind).toBe('path'); if (arrow.kind === 'path') { expect(arrow.pathKind).toBe('arrow'); expect(arrow.points.length).toBe(2); }
    const legacy = createEmptyDocument(); legacy.layers.push({ id: 'legacy-line', kind: 'shape', shapeName: 'basic-line', name: '旧直线', x: 20, y: 30, width: 200, height: 40, opacity: 1, visible: true, locked: false, rotation: 0, fill: { kind: 'role', role: 'primary' }, cornerRadius: 0 } as never);
    const migrated = normalizeDocument(legacy).layers[0]; expect(migrated.kind).toBe('path'); if (migrated.kind === 'path') { expect(migrated.pathKind).toBe('line'); expect(migrated.points.length).toBe(2); expect(migrated.stroke).toEqual({ kind: 'role', role: 'primary' }); }
  });

  it('inserts a path node by double-clicking a segment and deletes nodes via Delete and Alt-click', async () => {
    let state = (await saved.loadPersistedState())!; let path = state.document.layers[state.document.layers.length - 1]; if (path.kind !== 'path') throw new Error('no path');
    click(document.querySelector('.editor-layer-select[data-layer-id="' + path.id + '"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    const canvas = el<HTMLCanvasElement>('#designCanvas'); const dbl = (x: number, y: number) => canvas.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    const a = getPathNodeScreenPoint(path, 0, defaultView)!; const b = getPathNodeScreenPoint(path, 1, defaultView)!; dbl((a.x + b.x) / 2, (a.y + b.y) / 2);
    state = await waitSavedAndLoad(); path = state.document.layers[state.document.layers.length - 1]; if (path.kind !== 'path') throw new Error('path missing');
    expect(path.points.length).toBe(3); expect(path.pathKind).toBe('arrow');
    expect(el('#pathNodeHint').textContent).toContain('已选节点'); expect((el('#deletePathNodeBtn') as HTMLButtonElement).disabled).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })); await waitFor(() => el('#saveState').dataset.state === 'saved');
    state = (await saved.loadPersistedState())!; path = state.document.layers[state.document.layers.length - 1]; if (path.kind !== 'path') throw new Error('path missing'); expect(path.points.length).toBe(2);
    const mid2 = { x: getPathNodeScreenPoint(path, 0, defaultView)!.x / 2 + getPathNodeScreenPoint(path, 1, defaultView)!.x / 2, y: getPathNodeScreenPoint(path, 0, defaultView)!.y / 2 + getPathNodeScreenPoint(path, 1, defaultView)!.y / 2 }; dbl(mid2.x, mid2.y);
    state = await waitSavedAndLoad(); path = state.document.layers[state.document.layers.length - 1]; if (path.kind !== 'path') throw new Error('path missing'); expect(path.points.length).toBe(3);
    const node = getPathNodeScreenPoint(path, 1, defaultView)!; pointer(canvas, 'pointerdown', node.x, node.y, 121, { altKey: true }); pointer(canvas, 'pointerup', node.x, node.y, 121, { altKey: true }); await waitFor(() => el('#saveState').dataset.state === 'saved');
    state = (await saved.loadPersistedState())!; path = state.document.layers[state.document.layers.length - 1]; if (path.kind !== 'path') throw new Error('path missing'); expect(path.points.length).toBe(2);
  });

  it('writes m3e-layers JSON to the system clipboard and pastes JSON from another tab via readText', async () => {
    const state = (await saved.loadPersistedState())!; const original = state.document.layers[state.document.layers.length - 1]; const count = state.document.layers.length;
    click(document.querySelector('.editor-layer-select[data-layer-id="' + original.id + '"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    let written = ''; const clipboard = { writeText: vi.fn(async (text: string) => { written = text; }), readText: vi.fn(async () => written) };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
    const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ctrlKey: true }));
    press('c'); await waitFor(() => written.length > 0); const payload = JSON.parse(written); expect(payload.type).toBe('m3e-layers'); expect(payload.version).toBe(1); expect(payload.layers[0].id).toBe(original.id);
    payload.layers[0].name = '跨标签直线'; payload.layers[0].x = original.x; payload.layers[0].y = original.y; written = JSON.stringify(payload);
    press('v'); await waitFor(() => document.querySelectorAll('.editor-layer-row').length === count + 1); let after = await waitSavedAndLoad(); let pasted = after.document.layers[after.document.layers.length - 1];
    expect(pasted.id).not.toBe(original.id); expect(pasted.name).toContain('跨标签直线'); expect(pasted.x).toBeCloseTo(original.x + 24, 5);
    press('v'); await waitFor(() => document.querySelectorAll('.editor-layer-row').length === count + 2); after = await waitSavedAndLoad(); pasted = after.document.layers[after.document.layers.length - 1]; expect(pasted.x).toBeCloseTo(original.x + 48, 5);
    written = 'ordinary plain text from another app'; press('v'); await waitFor(() => document.querySelectorAll('.editor-layer-row').length === count + 3); after = await waitSavedAndLoad(); pasted = after.document.layers[after.document.layers.length - 1]; expect(pasted.kind).toBe('text'); if (pasted.kind === 'text') expect(pasted.text).toContain('ordinary plain text');
  });

  it('adds text/image stroke width+colour through the inspector and normalizes path dashed style', async () => {
    let state = (await saved.loadPersistedState())!; const text = state.document.layers.find((layer) => layer.kind === 'text')!; const image = state.document.layers.find((layer) => layer.kind === 'image')!; const path = state.document.layers.find((layer) => layer.kind === 'path' && layer.pathKind === 'freehand')!;
    click(document.querySelector('.editor-layer-select[data-layer-id="' + text.id + '"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1);
    changeInput('textStrokeWidth', 6); state = await waitSavedAndLoad(); let gotText = state.document.layers.find((layer) => layer.id === text.id)!; if (gotText.kind !== 'text') throw new Error('not text');
    expect(gotText.strokeWidth).toBe(6); expect(gotText.stroke).toEqual({ kind: 'role', role: 'outline' }); expect(gotText.color).toEqual(text.kind === 'text' ? text.color : null);
    const textHex = el<HTMLInputElement>('#textStrokeHex'); textHex.value = '#FF00AA'; textHex.dispatchEvent(new Event('change', { bubbles: true })); state = await waitSavedAndLoad(); gotText = state.document.layers.find((layer) => layer.id === text.id)!; if (gotText.kind !== 'text') throw new Error('not text'); expect(gotText.stroke).toEqual({ kind: 'custom', hex: '#FF00AA' });
    click(document.querySelector('.editor-layer-select[data-layer-id="' + image.id + '"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1); changeInput('imageStrokeWidth', 5); state = await waitSavedAndLoad(); const gotImage = state.document.layers.find((layer) => layer.id === image.id)!; if (gotImage.kind !== 'image') throw new Error('not image'); expect(gotImage.strokeWidth).toBe(5); expect(gotImage.stroke).toEqual({ kind: 'role', role: 'outline' });
    expect(document.getElementById('pathStrokeStyle')).toBeTruthy(); const normalized = normalizeDocument({ width: 1080, height: 1080, layers: [{ ...path, strokeStyle: 'dashed' }] } as never).layers.find((layer) => layer.id === path.id)!; if (normalized.kind !== 'path') throw new Error('not path'); expect(normalized.strokeStyle).toBe('dashed');
  });

  it('pastes unrecognized system clipboard plain text as a selected editable text layer, with undo', async () => {
    let state = (await saved.loadPersistedState())!; const before = state.document.layers.length; const clipText = '第一行文字\nSecond line';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => {}), readText: vi.fn(async () => clipText) } });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true, cancelable: true, ctrlKey: true })); await waitFor(() => document.querySelectorAll('.editor-layer-row').length === before + 1);
    state = await waitSavedAndLoad(); const pasted = state.document.layers[state.document.layers.length - 1]; expect(pasted.kind).toBe('text'); if (pasted.kind === 'text') expect(pasted.text).toBe(clipText);
    expect(el('#textProps').hidden).toBe(false); expect(el('#textEditor').hidden).toBe(true);
    click(el('#undoBtn')); await waitFor(() => el('#saveState').dataset.state === 'saved'); state = (await saved.loadPersistedState())!; expect(state.document.layers.length).toBe(before);
  });

  it('keeps independent undo/redo stacks per page across page switches', async () => {
    let state = (await saved.loadPersistedState())!; const pageA = state.currentPageId!; const disabled = (id: string) => (el(id) as HTMLElement & { disabled?: boolean }).disabled === true;
    click(el('#addPageBtn')); state = await waitSavedAndLoad(); const pageB = state.currentPageId!; expect(pageB).not.toBe(pageA); expect(state.document.layers.length).toBe(0);
    expect(disabled('#undoBtn')).toBe(true); expect(disabled('#redoBtn')).toBe(true);
    click(el('#toolShapeLibrary')); click(document.querySelector('.shape-tile[data-shape-name="Square"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row').length === 1);
    state = await waitSavedAndLoad(); expect(state.document.layers.length).toBe(1); expect(disabled('#undoBtn')).toBe(false);
    click(el('#undoBtn')); state = await waitSavedAndLoad(); expect(state.document.layers.length).toBe(0); expect(disabled('#undoBtn')).toBe(true); expect(disabled('#redoBtn')).toBe(false);
    click(document.querySelector('.page-tab[data-page-id="' + pageA + '"]')); state = await waitSavedAndLoad(); expect(state.currentPageId).toBe(pageA); expect(disabled('#redoBtn')).toBe(false);
    click(document.querySelector('.page-tab[data-page-id="' + pageB + '"]')); state = await waitSavedAndLoad(); expect(state.currentPageId).toBe(pageB); expect(disabled('#redoBtn')).toBe(false); expect(disabled('#undoBtn')).toBe(true);
    click(el('#redoBtn')); state = await waitSavedAndLoad(); expect(state.document.layers.length).toBe(1); expect(disabled('#undoBtn')).toBe(false); expect(disabled('#redoBtn')).toBe(true);
    click(document.querySelector('.page-tab[data-page-id="' + pageA + '"]')); await waitSavedAndLoad(); click(document.querySelector('.page-tab[data-page-id="' + pageB + '"]')); state = await waitSavedAndLoad(); expect(state.document.layers.length).toBe(1); expect(disabled('#undoBtn')).toBe(false);
  });

  it('renames the current page and resets zoom to 100% from the zoom label double-click and Ctrl+0', async () => {
    let state = (await saved.loadPersistedState())!; const pageId = state.currentPageId!; changeInput('pageNameInput', '封面设计'); state = await waitSavedAndLoad();
    expect(state.pages!.find((page) => page.id === pageId)!.name).toBe('封面设计'); expect(document.querySelector('.page-tab.is-current .page-name')?.textContent).toBe('封面设计');
    const zoom = el('#zoomLabel'); expect(zoom.textContent).not.toBe('100%'); zoom.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })); expect(zoom.textContent).toBe('100%');
    click(el('#zoomOutBtn')); expect(zoom.textContent).not.toBe('100%'); window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', code: 'Digit0', ctrlKey: true, bubbles: true, cancelable: true })); expect(zoom.textContent).toBe('100%');
  });

  it('deep-selects a grouped member with Ctrl/Cmd+click and keeps single selection until Escape', async () => {
    click(el('#fitViewBtn')); expect(el('#zoomLabel').textContent).not.toBe('100%'); let state = (await saved.loadPersistedState())!;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); click(el('#toolShapeLibrary')); click(document.querySelector('.shape-tile[data-shape-name="Square"]')); await waitFor(() => document.querySelectorAll('.editor-layer-row').length >= 2);
    state = await waitSavedAndLoad(); const visible = state.document.layers.filter((layer) => layer.visible && !layer.locked); const boxes = visible.map((layer) => layerWorldBounds(layer));
    const sx = Math.max(2, Math.min(...boxes.map((b) => b.x)) - 20), sy = Math.max(2, Math.min(...boxes.map((b) => b.y)) - 20); const ex = Math.min(1078, Math.max(...boxes.map((b) => b.x + b.width)) + 20), ey = Math.min(1078, Math.max(...boxes.map((b) => b.y + b.height)) + 20);
    const canvas = el<HTMLCanvasElement>('#designCanvas'); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); pointer(canvas, 'pointerdown', ...screenOf(sx, sy), 131); pointer(canvas, 'pointermove', ...screenOf(ex, ey), 131); pointer(canvas, 'pointerup', ...screenOf(ex, ey), 131); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === visible.length); click(el('#groupSelectionBtn'));
    state = await waitSavedAndLoad(); const groupIds = visible.map((layer) => state.document.layers.find((item) => item.id === layer.id)!.groupId); expect(new Set(groupIds).size).toBe(1); const groupId = groupIds[0]; expect(groupId).toBeTruthy();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); const top = state.document.layers[state.document.layers.length - 1]; const center = screenOf(top.x + top.width / 2, top.y + top.height / 2);
    pointer(canvas, 'pointerdown', center[0] + 0.25, center[1] + 0.25, 132); pointer(canvas, 'pointerup', center[0] + 0.25, center[1] + 0.25, 132); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === visible.length); expect(document.querySelectorAll('.editor-layer-row.is-selected').length).toBe(visible.length);
    pointer(canvas, 'pointerdown', center[0] + 0.25, center[1] + 0.25, 133, { ctrlKey: true }); pointer(canvas, 'pointerup', center[0] + 0.25, center[1] + 0.25, 133, { ctrlKey: true }); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === 1); expect(document.querySelector('.editor-layer-select[data-layer-id="' + top.id + '"]')?.closest('.editor-layer-row')?.classList.contains('is-selected')).toBe(true);
    pointer(canvas, 'pointerdown', center[0] + 0.25, center[1] + 0.25, 134); pointer(canvas, 'pointerup', center[0] + 0.25, center[1] + 0.25, 134); expect(document.querySelectorAll('.editor-layer-row.is-selected').length).toBe(1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); pointer(canvas, 'pointerdown', center[0] + 0.25, center[1] + 0.25, 135); pointer(canvas, 'pointerup', center[0] + 0.25, center[1] + 0.25, 135); await waitFor(() => document.querySelectorAll('.editor-layer-row.is-selected').length === visible.length);
  });

  it('pastes an image from navigator.clipboard.read() through the existing image-import pipeline before text', async () => {
    let state = (await saved.loadPersistedState())!; const beforeLayers = state.document.layers.length; const beforeSources = state.sources.length;
    const imageFile = new File([new Uint8Array([137, 80, 78, 71])], 'clipboard-shot.png', { type: 'image/png' }); const getType = vi.fn(async () => imageFile); const readText = vi.fn(async () => 'should not be used as text');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText, writeText: vi.fn(async () => {}), read: vi.fn(async () => [{ types: ['image/png'], getType }]) } });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', bubbles: true, cancelable: true, ctrlKey: true }));
    await waitFor(() => document.querySelectorAll('.editor-layer-row').length === beforeLayers + 1, 12000); state = await waitSavedAndLoad(); const pasted = state.document.layers[state.document.layers.length - 1];
    expect(pasted.kind).toBe('image'); expect(state.sources.length).toBe(beforeSources + 1); expect(state.sources.some((source) => source.name === 'clipboard-shot.png')).toBe(true); expect(readText).not.toHaveBeenCalled();
    if (pasted.kind === 'image') expect(pasted.sourceId).toBe(state.sources.find((source) => source.name === 'clipboard-shot.png')!.id);
  });

});
