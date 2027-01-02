import '@material/web/labs/gb/components/button/md-gb-button.js';
import '@material/web/labs/gb/components/switch/md-gb-switch.js';
import '@material/web/labs/gb/components/badge/md-gb-badge.js';
import '@material/web/labs/gb/styles/icon/md-gb-icon.js';
import '@material/web/textfield/outlined-text-field.js';
import '@material/web/progress/linear-progress.js';
import '@material/web/dialog/dialog.js';
import '@material/web/select/outlined-select.js';
import '@material/web/select/select-option.js';
import '@material/web/list/list.js';
import '@material/web/list/list-item.js';
import '@material/web/ripple/ripple.js';
import '@material/web/slider/slider.js';
import { adoptStyles } from '@material/web/labs/gb/styles/adopt-styles.js';
import { styles as m3Styles } from '@material/web/labs/gb/styles/m3.cssresult.js';
import './styles.css';
import sampleSvgRaw from './assets/monet-sample.svg?raw';
import type { ArtDocument, ImageLayer, Layer, Paint, PersistedState, ShapeLayer, SourceRecord, TextLayer, ThemeSnapshot, ThemeSpec, VariantKey } from './types';
import { DEFAULT_SEED, MAX_SEEDS, argbFromNormalizedHex, describeSeed, extractSeedsFromRgba, normalizeHex, seedHex } from './theme/monet';
import { VARIANTS, applyTokensToDocument, buildTokens, specFromSnapshot, specKey, snapshotName, variantLabel } from './theme/schemes';
import { contrastRatio, gradeContrast, previewContrastChecks } from './theme/contrast';
import { QuantizeClient } from './theme/quantize-client';
import { ImageImportError, formatBytes, readImageFile } from './lib/image';
import { clearPersistedData, deleteSourceImage, getSourceImage, loadPersistedState, loadUiPrefs, putSourceImage, savePersistedState, saveUiPrefs } from './lib/storage';
import * as EditorModel from './editor/model';
import type { Bounds, ResizeHandle } from './editor/model';
import { paintHex } from './editor/model';
import { DocumentHistory, type HistoryEntry } from './editor/history';
import { basicShapePathData, drawEditorCanvas, fitView, getMaterialShapePathData, hitFrameResizeHandle, hitPathNode, hitPathSegment, hitResizeHandle, hitRotateHandle, layerScreenRect, MATERIAL_SHAPE_NAMES, paintArtwork, textLayerHeight, type DrawableImage, type ViewState } from './editor/render';
import { alignLayers, distributeLayers, type AlignMode, type DistributeMode } from './editor/align';
import { DEFAULT_CHROMA_KEY, sampleBorderKeyColor, sampleImagePixelHex } from './editor/image-fx';
import { shapeDisplayName } from './editor/shape-labels';
import { CanvaUiController } from './editor/canva-ui';

adoptStyles(document, [m3Styles]);

const MAX_SNAPSHOTS = 5;
const DEFAULT_SPEC: ThemeSpec = { seed: DEFAULT_SEED, variant: 'tonalSpot', isDark: false, sourceKind: 'manual', sourceId: null, sourceLabel: '基础紫' };
const defaultTokens = buildTokens(DEFAULT_SPEC.seed, DEFAULT_SPEC.variant, false);
const quantizer = new QuantizeClient();
const prefs = loadUiPrefs();
let initialDark = prefs.lastIsDark ?? window.matchMedia('(prefers-color-scheme: dark)').matches;

interface GbButtonLike extends HTMLElement { disabled?: boolean; }
interface GbSwitchLike extends HTMLElement { selected?: boolean; }

type EditorView = 'lab' | 'editor';
type EditorTool = 'select' | 'text' | 'rect' | 'ellipse' | 'image' | 'draw' | 'eyedropper';

interface TextEditingState { layerId: string; startDoc: ArtDocument; originalText: string; }

interface CanvasDragState {
  mode: 'move' | 'resize' | 'shape-create' | 'pan' | 'frame-resize' | 'rotate' | 'draw' | 'marquee' | 'group-resize' | 'group-rotate' | 'node';
  pointerId: number;
  layerId?: string;
  handle?: ResizeHandle;
  startClientX: number;
  startClientY: number;
  startDocX: number;
  startDocY: number;
  startLayer?: { x: number; y: number; width: number; height: number };
  beforeDoc?: ArtDocument;
  beforeThemeId?: string | null;
  startOffsetX?: number;
  startOffsetY?: number;
  recorded?: boolean;
  changed?: boolean;
  shapeKind?: 'rect' | 'ellipse';
  beforeSelectedId?: string | null;
  wasFit?: boolean;
  aspect?: number;
  viewBefore?: ViewState;
  startRotation?: number;
  pathPoints?: Array<{ x: number; y: number }>;
  groupStarts?: Array<{ id: string; x: number; y: number }>;
  startSelectionBounds?: Bounds;
  groupBounds?: Bounds;
  groupStartPointerAngle?: number;
  nodeIndex?: number;
  nodePathPoints?: Array<{ x: number; y: number }>;
  addSelection?: boolean;
}

let state: PersistedState = makeEmptyState();
let pending: ThemeSpec | null = null;
let busy = false;
let toastTimer: number | undefined;
let toastHandler: (() => void) | null = null;
let fatalAnalysisMessage: string | null = null;
let autosaveTimer: number | undefined;
let history = new DocumentHistory(100);
const pageHistories = new Map<string, DocumentHistory>();
let currentView: EditorView = 'editor';
type DrawerTab = 'theme' | 'elements' | 'text' | 'uploads' | 'draw' | 'layers';
let activeDrawerTab: DrawerTab = 'elements';
let drawerCollapsed = false;
let brushWidth = 10;
let brushStyle: 'solid' | 'dashed' | 'dotted' = 'solid';
let brushPaint: Paint = { kind: 'role', role: 'primary' };
let canvaUi: CanvaUiController | null = null;
let drawerElementsPopulated = false;
let liveEditSnapshot: HistoryEntry | null = null;
let selectedLayerId: string | null = null;
let activePathNodeIndex: number | null = null;
let extraSelectedIds: string[] = [];
let deepSelectedGroupId: string | null = null;
let hoveredLayerId: string | null = null;
let marqueeRect: { x: number; y: number; width: number; height: number } | null = null;
let snapGuides: { x?: number; y?: number; gaps?: Array<{ axis: 'x' | 'y'; start: number; end: number; at: number }> } | null = null;
let clipboardLayers: Layer[] = [];
let clipboardStyle: Layer | null = null;
let clipboardPasteCount = 0;
let lastSystemClipboardText: string | null = null;
let activeTool: EditorTool = 'select';
let eyedropperLayerId: string | null = null;
let canvasView: ViewState | null = null;
let spaceHeld = false;
let textEditing: TextEditingState | null = null;
let canvasDrag: CanvasDragState | null = null;
const imageCache = new Map<string, DrawableImage>();
const imagePromises = new Map<string, Promise<DrawableImage | null>>();
let editorCanvasContext: CanvasRenderingContext2D | null = null;
let shapeLibraryMode: 'add' | 'replace' = 'add';
let shapeLibraryTargetId: string | null = null;
let shapeLibraryPopulated = false;
let docSizeDialogRatio = 1;

function makeEmptyState(): PersistedState {
  return { schemaVersion: 2, sources: [], snapshots: [], currentThemeId: null, document: EditorModel.createEmptyDocument() };
}

function $(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error('Missing element #' + id);
  return element;
}

function asButton(element: HTMLElement): GbButtonLike { return element as GbButtonLike; }
function asSwitch(element: HTMLElement): GbSwitchLike { return element as GbSwitchLike; }

function makeId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.() ?? (Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
  return prefix + '-' + random;
}

function layerSelectionIds(id: string): string[] {
  const layer = EditorModel.getLayer(state.document, id);
  if (!layer?.groupId) return [id];
  return state.document.layers.filter((item) => item.groupId === layer.groupId).map((item) => item.id);
}
function getSelectionWorldBounds(): Bounds | null {
  const boxes = getSelectedLayers().map((layer) => EditorModel.layerWorldBounds(layer));
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((box) => box.x)), y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
}
function getSelectedLayers(): Layer[] { return getSelectedIds().map((id) => EditorModel.getLayer(state.document, id)).filter((layer): layer is Layer => Boolean(layer)); }
function getSelectedIds(): string[] {
  return [...new Set([...(selectedLayerId ? [selectedLayerId] : []), ...extraSelectedIds])];
}
function setSelection(ids: string[]): void {
  const prevPrimary = selectedLayerId;
  const unique = [...new Set(ids)].filter((id) => Boolean(EditorModel.getLayer(state.document, id)));
  if (deepSelectedGroupId && !(unique.length > 0 && unique.every((id) => EditorModel.getLayer(state.document, id)?.groupId === deepSelectedGroupId))) deepSelectedGroupId = null;
  if (unique.length !== 1 || unique[0] !== selectedLayerId) activePathNodeIndex = null;
  selectedLayerId = unique[0] ?? null; extraSelectedIds = unique.slice(1);
  if (prevPrimary !== selectedLayerId) canvaUi?.closePopover();
}
function clearSelection(): void { setSelection([]); }

function getCurrentSnapshot(): ThemeSnapshot | null {
  return state.snapshots.find((snapshot) => snapshot.id === state.currentThemeId) ?? null;
}

function getPendingSource(): SourceRecord | null {
  if (!pending || pending.sourceKind !== 'image' || !pending.sourceId) return null;
  return state.sources.find((source) => source.id === pending!.sourceId) ?? null;
}

function isPendingStale(): boolean {
  const source = getPendingSource();
  return Boolean(source && pending?.sourceFingerprint && source.fingerprint !== pending.sourceFingerprint);
}

function isCandidateApplied(): boolean {
  const current = getCurrentSnapshot();
  return Boolean(current && pending && specKey(current) === specKey(pending));
}

function specFromSource(source: SourceRecord, overrides: Partial<ThemeSpec> = {}): ThemeSpec {
  return {
    seed: source.seeds[0] ?? DEFAULT_SEED,
    variant: overrides.variant ?? pending?.variant ?? (source.fallback ? 'tonalSpot' : 'expressive'),
    isDark: overrides.isDark ?? pending?.isDark ?? initialDark,
    sourceKind: 'image',
    sourceId: source.id,
    sourceLabel: source.name,
    sourceFingerprint: source.fingerprint,
    ...overrides,
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof ImageImportError) return error.message;
  if (error instanceof Error) return error.message || '发生了未知错误。';
  return '发生了未知错误。';
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function setSaveStatus(status: 'loading' | 'saved' | 'saving' | 'error', detail?: string): void {
  const element = $('saveState');
  const text = $('saveStateText');
  element.dataset.state = status;
  text.textContent = status === 'loading' ? '读取本机数据…' : status === 'saving' ? '正在保存…' : status === 'saved' ? '已保存在本机' : '本机保存失败';
  if (detail) element.title = detail; else element.removeAttribute('title');
}

async function persistNow(): Promise<boolean> {
  if (autosaveTimer !== undefined) { window.clearTimeout(autosaveTimer); autosaveTimer = undefined; }
  syncActivePageDocument();
  setSaveStatus('saving');
  try {
    await savePersistedState(state);
    setSaveStatus('saved');
    return true;
  } catch (error) {
    console.error('[M3E] local persistence failed', error);
    setSaveStatus('error', errorMessage(error));
    return false;
  }
}

function scheduleAutosave(delay = 450): void {
  setSaveStatus('saving');
  if (autosaveTimer !== undefined) window.clearTimeout(autosaveTimer);
  autosaveTimer = window.setTimeout(() => { autosaveTimer = undefined; void persistNow(); }, delay);
}

function updateAnalysisMessage(message: string): void {
  const status = $('analysisState');
  const span = status.querySelector('span');
  if (span) span.textContent = message;
}

function showToast(message: string, actionLabel?: string, handler?: () => void): void {
  const toast = $('toast');
  const action = asButton($('toastAction'));
  $('toastMessage').textContent = message;
  window.clearTimeout(toastTimer);
  if (actionLabel && handler) {
    action.hidden = false;
    action.textContent = actionLabel;
    toastHandler = handler;
  } else {
    action.hidden = true;
    toastHandler = null;
  }
  toast.hidden = false;
  toastTimer = window.setTimeout(() => { toast.hidden = true; toastHandler = null; }, 6500);
}

function showImportError(message: string): void {
  const element = $('importError');
  element.textContent = message;
  element.hidden = false;
}

function clearImportError(): void {
  const element = $('importError');
  element.hidden = true;
  element.textContent = '';
}

function setBusy(value: boolean, message?: string): void {
  busy = value;
  $('app').setAttribute('aria-busy', String(value));
  if (value && message) updateAnalysisMessage(message);
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderSources(): void {
  const list = $('sourceList');
  list.replaceChildren();
  $('sourceCount').textContent = String(state.sources.length);
  $('sourceCount').setAttribute('aria-label', '色源数量：' + state.sources.length);

  if (!state.sources.length) {
    const empty = document.createElement('p');
    empty.className = 'source-empty';
    empty.textContent = '还没有色源。把一张图片拖进来，或点点上面的选择框。';
    list.append(empty);
    return;
  }

  for (const source of state.sources) {
    const selected = pending?.sourceKind === 'image' && pending.sourceId === source.id;
    const item = document.createElement('div');
    item.className = 'source-item' + (selected ? ' is-selected' : '');
    item.dataset.sourceId = source.id;

    const select = document.createElement('button');
    select.type = 'button';
    select.className = 'source-select';
    select.dataset.action = 'select-source';
    select.dataset.sourceId = source.id;
    select.setAttribute('aria-pressed', String(selected));
    select.setAttribute('aria-label', source.name + '，' + source.width + ' × ' + source.height + '，' + (selected ? '当前色源' : '点击用这张图取色'));

    const thumb = document.createElement('span');
    thumb.className = 'source-thumb';
    const image = document.createElement('img');
    image.src = source.thumbDataUrl;
    image.alt = '';
    image.width = 68;
    image.height = 68;
    thumb.append(image);

    const copy = document.createElement('span');
    copy.className = 'source-copy';
    const name = document.createElement('strong');
    name.textContent = source.name;
    const meta = document.createElement('span');
    meta.className = 'source-meta';
    meta.textContent = source.width + ' × ' + source.height + ' · ' + formatBytes(source.size) + ' · ' + source.seeds.length + ' 个种子';
    copy.append(name, meta);
    const marker = document.createElement('span');
    marker.className = 'source-marker';
    marker.setAttribute('aria-hidden', 'true');
    marker.textContent = selected ? '✓' : '';

    select.append(thumb, copy, marker);
    item.append(select);

    if (selected) {
      const actions = document.createElement('div');
      actions.className = 'source-actions';
      if (source.fallback) {
        const note = document.createElement('span');
        note.className = 'source-flag';
        note.textContent = source.fallbackReason === 'transparent' ? '透明图，已回退' : '低彩度，已回退';
        actions.append(note);
      }
      const replace = document.createElement('md-gb-button') as GbButtonLike;
      replace.setAttribute('type', 'button');
      replace.setAttribute('color', 'text');
      replace.setAttribute('size', 'xs');
      replace.dataset.action = 'replace-source';
      replace.dataset.sourceId = source.id;
      replace.textContent = '换一张图';
      actions.append(replace);
      item.append(actions);
    }
    list.append(item);
  }
}

function renderSelectedSourcePill(): void {
  const pill = $('selectedSourcePill');
  const label = $('selectedSourceLabel');
  if (!pending) { pill.hidden = true; return; }
  pill.hidden = false;
  if (pending.sourceKind === 'manual') { label.textContent = '手动种子 ' + seedHex(pending.seed); return; }
  const source = getPendingSource();
  label.textContent = '色源 · ' + pending.sourceLabel + (source && isPendingStale() ? '（已更新）' : '');
}

function renderSeedList(seeds: number[]): void {
  const list = $('seedList');
  list.replaceChildren();
  seeds.forEach((argb, index) => {
    const hex = seedHex(argb);
    const selected = pending?.seed === argb;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'seed-tile' + (selected ? ' is-selected' : '');
    button.dataset.seed = String(argb);
    button.dataset.action = 'pick-seed';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', String(selected));
    button.setAttribute('aria-label', '种子 ' + (index + 1) + '：' + describeSeed(argb) + '，' + hex);

    const swatch = document.createElement('span');
    swatch.className = 'seed-swatch';
    swatch.style.background = hex;
    swatch.style.color = contrastInk(hex);
    const number = document.createElement('span');
    number.className = 'seed-number';
    number.textContent = String(index + 1).padStart(2, '0');
    const mark = document.createElement('span');
    mark.className = 'seed-mark';
    mark.textContent = selected ? '✓' : '';
    swatch.append(number, mark);

    const caption = document.createElement('span');
    caption.className = 'seed-caption';
    const title = document.createElement('strong');
    title.textContent = describeSeed(argb);
    const code = document.createElement('span');
    code.className = 'mono';
    code.textContent = hex;
    caption.append(title, code);
    button.append(swatch, caption);
    list.append(button);
  });
}

function contrastInk(hex: string): string {
  // Pick black or white ink for small marks used on a seed swatch.
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.replace('#', '').slice(i - 1, i + 1), 16) / 255);
  const linear = [r, g, b].map((c) => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  const onWhite = 1.05 / (luminance + 0.05);
  const onBlack = (luminance + 0.05) / 0.05;
  return onBlack >= onWhite ? '#1D1B20' : '#FFFFFF';
}

function renderVariants(): void {
  const list = $('variantList');
  list.replaceChildren();
  if (!pending) return;
  for (const variant of VARIANTS) {
    const tokens = buildTokens(pending.seed, variant.key, pending.isDark);
    const selected = pending.variant === variant.key;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'variant-option' + (selected ? ' is-selected' : '');
    button.dataset.variant = variant.key;
    button.dataset.action = 'pick-variant';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', String(selected));
    button.setAttribute('aria-label', variant.label + '：' + variant.description);

    const head = document.createElement('span');
    head.className = 'variant-head';
    const name = document.createElement('strong');
    name.textContent = variant.label;
    const tag = document.createElement('span');
    tag.className = 'variant-tag';
    tag.textContent = variant.tag;
    head.append(name, tag);
    const desc = document.createElement('span');
    desc.className = 'variant-desc';
    desc.textContent = variant.description;
    const swatches = document.createElement('span');
    swatches.className = 'variant-swatches';
    swatches.setAttribute('aria-hidden', 'true');
    for (const role of ['primary', 'secondary', 'tertiary', 'surface'] as const) {
      const chip = document.createElement('i');
      chip.style.background = tokens[role] ?? '#ccc';
      swatches.append(chip);
    }
    const tick = document.createElement('span');
    tick.className = 'variant-tick';
    tick.textContent = selected ? '✓' : '';
    button.append(head, desc, swatches, tick);
    list.append(button);
  }
}

function renderSourcesFallbackNote(seeds: number[]): void {
  const note = $('seedFallbackNote');
  const source = getPendingSource();
  const show = Boolean(source && source.fallback && pending?.sourceFingerprint === source.fingerprint && !isPendingStale());
  note.hidden = !show;
  if (!show || !source) return;
  if (source.fallbackReason === 'transparent') note.textContent = '这张图没有可用的不透明像素，先用默认种子 #6750A4。换一张不透明的图试试。';
  else if (source.fallbackReason === 'low_chroma') note.textContent = '这张图的彩度很低，Monet 已回退到默认种子 #6750A4。也可以手动输入一个颜色。';
  else note.textContent = '没有找到合适的种子，先用默认种子 #6750A4。';
}

function renderSuggestions(): void {
  const analysisState = $('analysisState');
  const suggestions = $('suggestions');
  const analysisError = $('analysisError');
  analysisState.hidden = !busy;
  if (busy) { suggestions.hidden = true; analysisError.hidden = true; return; }

  if (!pending) {
    suggestions.hidden = true;
    if (fatalAnalysisMessage) {
      analysisError.hidden = false;
      $('analysisErrorMessage').textContent = fatalAnalysisMessage;
    } else {
      analysisError.hidden = true;
    }
    return;
  }
  analysisError.hidden = true;
  suggestions.hidden = false;

  const stale = isPendingStale();
  $('sourceChangedNote').hidden = !stale;
  for (const element of Array.from(suggestions.querySelectorAll<HTMLElement>('.seed-section, .variant-section, .apply-bar'))) {
    element.hidden = stale;
  }
  if (stale) return;

  const source = getPendingSource();
  const seeds = source ? source.seeds : [pending.seed];
  renderSeedList(seeds);
  $('seedCountLabel').textContent = source ? seeds.length + ' 个候选' : '手动种子';
  renderSourcesFallbackNote(seeds);
  renderVariants();
  const darkSwitch = asSwitch($('darkSwitch'));
  darkSwitch.selected = pending.isDark;
  darkSwitch.toggleAttribute('aria-checked', pending.isDark);
  const tokens = buildTokens(pending.seed, pending.variant, pending.isDark);
  const applied = isCandidateApplied();
  const applyButton = asButton($('applyBtn'));
  applyButton.disabled = applied;
  applyButton.textContent = applied ? '已应用' : '应用主题';
  $('applyImpact').textContent = '应用后：写入 ' + Object.keys(tokens).length + ' 个 color roles，更新页面与预演卡；可在提示条里撤销。';
}

function renderPreview(): void {
  const tokens = pending ? buildTokens(pending.seed, pending.variant, pending.isDark) : (getCurrentSnapshot()?.tokens ?? defaultTokens);
  const card = $('previewCard');
  for (const [name, value] of Object.entries(tokens)) card.style.setProperty('--pc-' + name, value);
  card.setAttribute('aria-label', '预演卡：' + (pending ? snapshotName(pending) : '基础主题'));

  const stateChip = $('candidateState');
  stateChip.dataset.state = busy ? 'loading' : !pending ? 'empty' : isCandidateApplied() ? 'applied' : 'candidate';
  stateChip.textContent = busy ? '分析中' : !pending ? '等色源' : isCandidateApplied() ? '已应用' : '候选';

  const source = getPendingSource();
  if (source) {
    const index = source.seeds.findIndex((seed) => seed === pending?.seed);
    $('previewIndex').textContent = String(index >= 0 ? index + 1 : 1).padStart(2, '0') + ' / ' + String(Math.max(1, source.seeds.length)).padStart(2, '0');
  } else if (pending) {
    $('previewIndex').textContent = 'MANUAL';
  }

  const list = $('contrastChecks');
  list.replaceChildren();
  const checks = previewContrastChecks(tokens);
  let passCount = 0;
  for (const check of checks) {
    if (check.pass) passCount += 1;
    const row = document.createElement('li');
    row.className = 'contrast-row ' + (check.pass ? 'is-pass' : 'is-warn');
    const mark = document.createElement('span');
    mark.className = 'contrast-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = check.pass ? '✓' : '!';
    const label = document.createElement('span');
    label.className = 'contrast-label';
    label.textContent = check.label;
    const ratio = document.createElement('strong');
    ratio.className = 'contrast-ratio';
    ratio.textContent = check.ratio.toFixed(1) + ':1';
    const rule = document.createElement('span');
    rule.className = 'contrast-rule';
    rule.textContent = (check.pass ? '通过' : '提醒') + ' · ≥' + check.threshold + ':1';
    row.title = check.fgLabel + ' on ' + check.bgLabel;
    row.append(mark, label, ratio, rule);
    list.append(row);
  }
  const summaryEl = document.getElementById('contrastSummary');
  if (summaryEl) {
    summaryEl.textContent = `${passCount}/${checks.length} 通过`;
    summaryEl.classList.toggle('is-warn', passCount < checks.length);
  }

  const wall = document.getElementById('labTokenPalette');
  if (wall) {
    wall.replaceChildren();
    const coreRoles: Array<[string, string]> = [
      ['primary', '主色'],
      ['primary-container', '主色浅底'],
      ['secondary', '辅色'],
      ['secondary-container', '辅色浅底'],
      ['tertiary', '强调色'],
      ['tertiary-container', '强调浅底'],
      ['surface', '画板底色'],
      ['on-surface', '主文字'],
    ];
    for (const [role, labelText] of coreRoles) {
      const hex = (tokens[role] ?? '#000000').toUpperCase();
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'token-swatch-card';
      card.title = '点击复制 ' + labelText + ' ' + hex;
      const chip = document.createElement('span');
      chip.className = 'token-swatch-color';
      chip.style.backgroundColor = hex;
      const copy = document.createElement('span');
      copy.className = 'token-swatch-copy';
      const title = document.createElement('strong'); title.textContent = labelText;
      const code = document.createElement('small'); code.textContent = hex;
      copy.append(title, code);
      card.append(chip, copy);
      card.addEventListener('click', () => {
        void navigator.clipboard?.writeText(hex).catch(() => undefined);
        showToast('已复制色值 ' + hex);
      });
      wall.append(card);
    }
  }
}

function renderCurrentTheme(): void {
  const current = getCurrentSnapshot();
  $('currentThemeName').textContent = current ? current.name : '还没有应用主题';
  $('currentThemeMeta').textContent = current ? '已保存 · ' + formatTime(current.createdAt) : '当前使用默认基础紫。';
  const dot = document.querySelector<HTMLElement>('.current-dot');
  if (dot) dot.style.background = current?.tokens.primary ?? defaultTokens.primary ?? '#6750A4';
}

function renderSnapshots(): void {
  const list = $('snapshotList');
  list.replaceChildren();
  if (!state.snapshots.length) {
    const empty = document.createElement('p');
    empty.className = 'snapshot-empty';
    empty.textContent = '还没有主题快照。选一套色、点「应用主题」，它就会留在这里。';
    list.append(empty);
    return;
  }
  state.snapshots.forEach((snapshot) => {
    const isCurrent = snapshot.id === state.currentThemeId;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'snapshot-row' + (isCurrent ? ' is-current' : '');
    button.dataset.snapshotId = snapshot.id;
    button.dataset.action = 'apply-snapshot';
    button.setAttribute('aria-pressed', String(isCurrent));
    button.setAttribute('aria-label', (isCurrent ? '当前主题：' : '切回主题：') + snapshot.name);

    const swatches = document.createElement('span');
    swatches.className = 'snapshot-swatches';
    swatches.setAttribute('aria-hidden', 'true');
    for (const role of ['primary', 'secondary', 'tertiary', 'surface']) {
      const chip = document.createElement('i');
      chip.style.background = snapshot.tokens[role] ?? '#ccc';
      swatches.append(chip);
    }
    const copy = document.createElement('span');
    copy.className = 'snapshot-copy';
    const name = document.createElement('strong');
    name.textContent = snapshot.name;
    const meta = document.createElement('small');
    const source = snapshot.sourceKind === 'image' && snapshot.sourceId ? state.sources.find((s) => s.id === snapshot.sourceId) : null;
    const changed = Boolean(source && snapshot.sourceFingerprint && source.fingerprint !== snapshot.sourceFingerprint);
    meta.textContent = formatTime(snapshot.createdAt) + (changed ? ' · 原色源图已换' : '');
    copy.append(name, meta);
    const action = document.createElement('span');
    action.className = 'snapshot-action';
    action.textContent = isCurrent ? '生效中' : '切回';
    button.append(swatches, copy, action);
    list.append(button);
  });
}

function renderAll(): void {
  renderSources();
  renderSelectedSourcePill();
  renderSuggestions();
  renderPreview();
  renderCurrentTheme();
  renderSnapshots();
  renderEditorView();
  renderViewSwitch();
}

// ---------------------------------------------------------------------------
// State actions
// ---------------------------------------------------------------------------

function applyTokensForCurrent(): void {
  const current = getCurrentSnapshot();
  if (current) applyTokensToDocument(current.tokens, current.isDark);
  else applyTokensToDocument(defaultTokens, false);
}

function snapshotForHistory(): HistoryEntry {
  return { document: EditorModel.cloneDocument(state.document), currentThemeId: state.currentThemeId };
}

function restoreHistoryEntry(entry: HistoryEntry): void {
  const themeChanged = entry.currentThemeId !== state.currentThemeId;
  state.document = EditorModel.cloneDocument(entry.document);
  state.currentThemeId = entry.currentThemeId;
  if (themeChanged) {
    const current = getCurrentSnapshot();
    if (current) pending = specFromSnapshot(current);
  }
  if (textEditing) discardTextEditing();
  if (selectedLayerId && !EditorModel.getLayer(state.document, selectedLayerId)) clearSelection();
  applyTokensForCurrent();
  renderAll();
  scheduleAutosave(250);
  void ensureDocumentImagesLoaded().then(() => { if (currentView === 'editor') renderEditorCanvasNow(); });
}

function undoLastThemeAction(): void { performUndo(); }

function performUndo(): void {
  const previous = history.undo(snapshotForHistory());
  if (!previous) { showToast('没有可撤销的操作。'); return; }
  restoreHistoryEntry(previous);
  showToast('已撤销。');
}

function performRedo(): void {
  const next = history.redo(snapshotForHistory());
  if (!next) { showToast('没有可重做的操作。'); return; }
  restoreHistoryEntry(next);
  showToast('已重做。');
}

function applySnapshot(snapshot: ThemeSnapshot, fromUser = true): void {
  if (fromUser) history.record(snapshotForHistory());
  state.currentThemeId = snapshot.id;
  pending = specFromSnapshot(snapshot);
  applyTokensForCurrent();
  void persistNow();
  renderAll();
  if (fromUser) showToast('已切回：' + snapshot.name, '撤销', performUndo);
}

function applyPendingTheme(): void {
  if (!pending || isPendingStale()) return;
  const snapshot: ThemeSnapshot = {
    ...pending,
    id: makeId('theme'),
    name: snapshotName(pending),
    createdAt: Date.now(),
    tokens: buildTokens(pending.seed, pending.variant, pending.isDark),
  };
  const previousThemeId = state.currentThemeId;
  history.record(snapshotForHistory());
  state.snapshots.unshift(snapshot);
  if (state.snapshots.length > MAX_SNAPSHOTS) {
    for (let i = state.snapshots.length - 1; i > 0; i -= 1) {
      if (state.snapshots[i].id !== previousThemeId) { state.snapshots.splice(i, 1); break; }
    }
  }
  state.currentThemeId = snapshot.id;
  applyTokensForCurrent();
  void persistNow();
  renderAll();
  const customCount = EditorModel.countCustomPaints(state.document);
  showToast('已应用主题：' + snapshot.name + (customCount ? ' · ' + customCount + ' 个自定义颜色未变' : ''), '撤销', performUndo);
}

function selectSource(sourceId: string): void {
  const source = state.sources.find((item) => item.id === sourceId);
  if (!source) return;
  if (pending?.sourceKind === 'image' && pending.sourceId === sourceId) return;
  pending = specFromSource(source);
  renderAll();
  window.requestAnimationFrame(() => {
    document.querySelector<HTMLButtonElement>('.source-select[aria-pressed="true"]')?.focus({ preventScroll: true });
  });
}

function reextractFromSource(): void {
  const source = getPendingSource();
  if (!source) return;
  pending = specFromSource(source, { seed: source.seeds[0] ?? DEFAULT_SEED, sourceFingerprint: source.fingerprint });
  renderAll();
  showToast('已用更新后的图片重新提取种子。还没应用到主题。');
}

function choosePendingSeed(argb: number): void {
  if (!pending) return;
  pending = { ...pending, seed: argb };
  renderAll();
  window.requestAnimationFrame(() => {
    document.querySelector<HTMLButtonElement>('.seed-tile[aria-checked="true"]')?.focus({ preventScroll: true });
  });
}

function choosePendingVariant(variant: VariantKey): void {
  if (!pending) return;
  pending = { ...pending, variant };
  renderAll();
  window.requestAnimationFrame(() => {
    document.querySelector<HTMLButtonElement>('.variant-option[aria-checked="true"]')?.focus({ preventScroll: true });
  });
}

function applyManualHex(): void {
  const input = $('hexInput') as HTMLElement & { value?: string };
  const normalized = normalizeHex(input.value ?? '');
  const error = $('hexError');
  if (!normalized) {
    error.textContent = '请输入 3 位或 6 位十六进制色值，例如 #6750A4 或 #EADDFF。';
    error.hidden = false;
    return;
  }
  error.hidden = true;
  input.value = normalized;
  const variant = pending?.variant ?? 'expressive';
  const isDark = pending?.isDark ?? initialDark;
  pending = { seed: argbFromNormalizedHex(normalized), variant, isDark, sourceKind: 'manual', sourceId: null, sourceLabel: '手动种子 ' + normalized };
  renderAll();
  showToast('已用 ' + normalized + ' 当作种子；点「应用主题」才会生效。');
}

// ---------------------------------------------------------------------------
// Image import + Monet analysis
// ---------------------------------------------------------------------------

async function sourceFromFile(file: File): Promise<{ source: SourceRecord; blob: Blob; ms: number; usedWorker: boolean; notice?: string }> {
  const asset = await readImageFile(file);
  updateAnalysisMessage('正在量化颜色并挑选 Monet 种子…');
  const start = performance.now();
  const analysis = await quantizer.analyze(asset.rgba);
  const ms = Math.round(performance.now() - start);
  const source: SourceRecord = {
    id: makeId('src'),
    name: file.name || '未命名图片',
    mime: asset.mime,
    size: file.size,
    width: asset.width,
    height: asset.height,
    fingerprint: asset.fingerprint,
    addedAt: Date.now(),
    thumbDataUrl: asset.thumbDataUrl,
    seeds: analysis.result.seeds.slice(0, MAX_SEEDS),
    fallback: analysis.result.fallback,
    fallbackReason: analysis.result.fallbackReason,
  };
  console.info('[M3E] Monet analysis', { file: source.name, ms, usedWorker: analysis.usedWorker, seeds: source.seeds.map(seedHex) });
  return { source, blob: asset.normalizedBlob ?? file, ms, usedWorker: analysis.usedWorker, notice: asset.notice };
}

function mergeDuplicateSources(): void {
  const kept: SourceRecord[] = [];
  const byFingerprint = new Map<string, string>();
  const idMap = new Map<string, string>();
  for (const source of state.sources) {
    const key = source.fingerprint || ('id:' + source.id);
    const existingId = byFingerprint.get(key);
    if (existingId) { idMap.set(source.id, existingId); continue; }
    byFingerprint.set(key, source.id); kept.push(source);
  }
  if (!idMap.size) return;
  state.sources = kept;
  for (const snapshot of state.snapshots) {
    if (snapshot.sourceId && idMap.has(snapshot.sourceId)) snapshot.sourceId = idMap.get(snapshot.sourceId)!;
  }
  for (const layer of state.document.layers) {
    if (layer.kind === 'image' && idMap.has(layer.sourceId)) layer.sourceId = idMap.get(layer.sourceId)!;
  }
  for (const oldId of idMap.keys()) void deleteSourceImage(oldId).catch(() => undefined);
}
async function importFiles(files: File[], replaceId: string | null): Promise<void> {
  if (busy) { showToast('正在处理上一张图片，稍等一下。'); return; }
  if (!files.length) return;
  if (replaceId) files = files.slice(0, 1);
  clearImportError();
  fatalAnalysisMessage = null;
  setBusy(true, '正在读取图片…');
  renderAll();
  let firstAdded: SourceRecord | null = null;
  let lastNotice: string | undefined;
  let addedCount = 0;
  try {
    for (const file of files) {
      updateAnalysisMessage('正在读取并分析：' + (file.name || '图片'));
      const built = await sourceFromFile(file);
      if (built.notice) lastNotice = built.notice;
      if (replaceId) {
        const index = state.sources.findIndex((source) => source.id === replaceId);
        if (index < 0) throw new Error('找不到要替换的色源。');
        const previous = state.sources[index];
        const replacement: SourceRecord = { ...built.source, id: previous.id, addedAt: previous.addedAt, replacedAt: Date.now() };
        state.sources[index] = replacement;
        await putSourceImage(previous.id, built.blob);
        imageCache.delete(previous.id); imagePromises.delete(previous.id);
        if (state.document.layers.some((layer) => layer.kind === 'image' && layer.sourceId === previous.id)) {
          void ensureImageLoaded(previous.id).then(() => { if (currentView === 'editor') renderEditorCanvasNow(); });
        }
        // Deliberately do not replace `pending`: the current candidate/theme must stay put.
        showToast('色源已替换 · 当前主题没有变。点「重新提取」查看新图的颜色。');
      } else {
        const existing = state.sources.find((item) => item.fingerprint === built.source.fingerprint);
        if (existing) {
          if (!firstAdded) firstAdded = existing;
        } else {
          state.sources.unshift(built.source);
          await putSourceImage(built.source.id, built.blob);
          if (!firstAdded) firstAdded = built.source;
          addedCount += 1;
        }
      }
    }
    if (!replaceId && firstAdded) {
      pending = specFromSource(firstAdded);
      showToast(lastNotice ?? (addedCount > 0 ? '已加入色源：' + firstAdded.name : '这张图已在素材里，已复用，不会重复添加。'));
    }
    await persistNow();
  } catch (error) {
    console.error('[M3E] import failed', error);
    showImportError(errorMessage(error));
  } finally {
    setBusy(false);
    renderAll();
  }
}

async function addSampleSource(): Promise<void> {
  const sampleFile = new File([sampleSvgRaw], 'monet-sample.svg', { type: 'image/svg+xml' });
  const built = await sourceFromFile(sampleFile);
  state.sources = [built.source];
  await putSourceImage(built.source.id, built.blob);
  pending = specFromSource(built.source);
  await persistNow();
}

function openFilePicker(replaceId: string | null = null): void {
  const input = $('fileInput') as HTMLInputElement;
  if (replaceId) input.dataset.replaceId = replaceId; else delete input.dataset.replaceId;
  input.value = '';
  input.click();
}

function previewFileList(files: FileList | null): File[] {
  return files ? Array.from(files) : [];
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------

$('topImportBtn').addEventListener('click', () => openFilePicker());
$('dropzone').addEventListener('click', () => openFilePicker());
$('dropzone').addEventListener('keydown', (event) => {
  const key = event as KeyboardEvent;
  if (key.key === 'Enter' || key.key === ' ') { key.preventDefault(); openFilePicker(); }
});

const dropzone = $('dropzone');
for (const name of ['dragenter', 'dragover']) {
  dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.add('is-dragging'); });
}
dropzone.addEventListener('dragleave', (event) => {
  const related = (event as DragEvent).relatedTarget as Node | null;
  if (!related || !dropzone.contains(related)) dropzone.classList.remove('is-dragging');
});
dropzone.addEventListener('drop', (event) => {
  event.preventDefault(); dropzone.classList.remove('is-dragging');
  const data = (event as DragEvent).dataTransfer;
  if (data?.files?.length) void importFiles(previewFileList(data.files), null);
});
for (const name of ['dragenter', 'dragover']) {
  window.addEventListener(name, (event) => event.preventDefault());
}
window.addEventListener('drop', (event) => event.preventDefault());
window.addEventListener('paste', (event) => {
  const target = event.target as HTMLElement | null;
  if (target && (target.closest('input, textarea, [contenteditable="true"]') || target.id === 'hexInput')) return;
  const files = Array.from((event as ClipboardEvent).clipboardData?.files ?? []);
  if (files.length) { event.preventDefault(); void importFiles(files, null); }
});

const fileInput = $('fileInput') as HTMLInputElement;
fileInput.addEventListener('change', () => {
  const files = previewFileList(fileInput.files);
  const replaceId = fileInput.dataset.replaceId ?? null;
  delete fileInput.dataset.replaceId;
  if (files.length) void importFiles(files, replaceId);
});

$('sourceList').addEventListener('click', (event) => {
  const target = (event.target as Element).closest<HTMLElement>('[data-action]');
  if (!target) return;
  const sourceId = target.dataset.sourceId;
  if (!sourceId) return;
  if (target.dataset.action === 'select-source') selectSource(sourceId);
  if (target.dataset.action === 'replace-source') openFilePicker(sourceId);
});

$('seedList').addEventListener('click', (event) => {
  const target = (event.target as Element).closest<HTMLElement>('[data-action="pick-seed"]');
  if (!target) return;
  const seed = Number(target.dataset.seed);
  if (Number.isFinite(seed)) choosePendingSeed(seed);
});

$('variantList').addEventListener('click', (event) => {
  const target = (event.target as Element).closest<HTMLElement>('[data-action="pick-variant"]');
  if (!target) return;
  const variant = target.dataset.variant as VariantKey | undefined;
  if (variant === 'expressive' || variant === 'tonalSpot' || variant === 'content') choosePendingVariant(variant);
});

$('snapshotList').addEventListener('click', (event) => {
  const target = (event.target as Element).closest<HTMLElement>('[data-action="apply-snapshot"]');
  if (!target) return;
  const snapshot = state.snapshots.find((item) => item.id === target.dataset.snapshotId);
  if (!snapshot) return;
  if (snapshot.id === state.currentThemeId) showToast('这套主题已经是当前生效的主题。');
  else applySnapshot(snapshot);
});

asSwitch($('darkSwitch')).addEventListener('change', () => {
  if (!pending) return;
  const isDark = Boolean(asSwitch($('darkSwitch')).selected);
  pending = { ...pending, isDark };
  initialDark = isDark;
  saveUiPrefs({ ...prefs, lastIsDark: isDark });
  renderAll();
});

$('applyBtn').addEventListener('click', applyPendingTheme);
$('reextractBtn').addEventListener('click', reextractFromSource);
$('manualBtn').addEventListener('click', applyManualHex);
$('hexInput').addEventListener('keydown', (event) => {
  const key = event as KeyboardEvent;
  if (key.key === 'Enter') { key.preventDefault(); applyManualHex(); }
});
$('hexInput').addEventListener('input', () => { $('hexError').hidden = true; });
$('toastAction').addEventListener('click', () => {
  const handler = toastHandler;
  const toast = $('toast');
  window.clearTimeout(toastTimer);
  toast.hidden = true; toastHandler = null;
  handler?.();
});

$('retrySampleBtn').addEventListener('click', () => void retrySample());

const clearDialog = $('clearDialog') as HTMLElement & { open?: boolean; show?: () => Promise<void>; close?: (value?: string) => Promise<void> };
function openClearDialog(): void { clearDialog.open = true; }
function closeClearDialog(): void { clearDialog.open = false; }
$('clearBtn').addEventListener('click', openClearDialog);
$('clearCancel').addEventListener('click', closeClearDialog);
$('clearConfirm').addEventListener('click', async () => {
  closeClearDialog();
  setBusy(true, '正在清空本机数据并重新准备示例…');
  renderAll();
  try {
    await clearPersistedData();
    try { localStorage.removeItem('m3e.lab.prefs.v1'); } catch { /* ignore */ }
    state = makeEmptyState(); initPagesState();
    pending = null; fatalAnalysisMessage = null;
    pageHistories.clear(); history = new DocumentHistory(100); pageHistories.set(state.currentPageId ?? 'page-1', history); clearSelection(); currentView = 'lab'; textEditing = null; canvasDrag = null; canvasView = null; imageCache.clear(); imagePromises.clear();
    initialDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTokensToDocument(defaultTokens, false);
    await addSampleSource();
    showToast('本机数据已清空，已重新放回示例图。');
  } catch (error) {
    fatalAnalysisMessage = errorMessage(error);
    console.error('[M3E] clear failed', error);
  } finally {
    setBusy(false);
    renderAll();
  }
});

async function retrySample(): Promise<void> {
  if (busy) return;
  setBusy(true, '正在准备示例图…');
  fatalAnalysisMessage = null;
  renderAll();
  try {
    await addSampleSource();
  } catch (error) {
    fatalAnalysisMessage = errorMessage(error);
    console.error('[M3E] sample retry failed', error);
  } finally {
    setBusy(false);
    renderAll();
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function initPagesState(): void {
  if (!Array.isArray(state.pages) || !state.pages.length) { state.pages = [{ id: 'page-1', name: '画板 1', document: state.document }]; state.currentPageId = state.pages[0].id; return; }
  state.pages = state.pages.map((page, index) => ({ id: typeof page.id === 'string' && page.id ? page.id : makeId('page'), name: typeof page.name === 'string' && page.name ? page.name : '画板 ' + (index + 1), document: EditorModel.normalizeDocument(page.document) }));
  if (!state.currentPageId || !state.pages.some((page) => page.id === state.currentPageId)) state.currentPageId = state.pages[0].id;
  const active = state.pages.find((page) => page.id === state.currentPageId)!; state.document = active.document;
}
function syncActivePageDocument(): void {
  if (!state.pages) return; const active = state.pages.find((page) => page.id === state.currentPageId); if (active) active.document = state.document;
}
function takePageSnapshot(): { pages: NonNullable<PersistedState['pages']>; currentPageId: string } { syncActivePageDocument(); return structuredClone({ pages: state.pages ?? [], currentPageId: state.currentPageId ?? '' }); }
function savePageHistory(): void { if (state.currentPageId) pageHistories.set(state.currentPageId, history); }
function restorePageHistory(): void { const id = state.currentPageId; if (!id) return; const existing = pageHistories.get(id); if (existing) history = existing; else { history = new DocumentHistory(100); pageHistories.set(id, history); } }
function startFreshPageHistory(pageId: string): void { history = new DocumentHistory(100); pageHistories.set(pageId, history); }
function afterPageChange(): void { clearSelection(); hoveredLayerId = null; marqueeRect = null; snapGuides = null; canvasDrag = null; textEditing = null; activeTool = 'select'; canvasView = null; renderEditorView(); scheduleAutosave(); }
function restorePageSnapshot(snapshot: ReturnType<typeof takePageSnapshot>): void { state.pages = snapshot.pages; state.currentPageId = snapshot.currentPageId; const active = state.pages.find((page) => page.id === state.currentPageId) ?? state.pages[0]; state.currentPageId = active.id; state.document = active.document; restorePageHistory(); afterPageChange(); }
function nextPageName(): string { const used = new Set((state.pages ?? []).map((page) => page.name)); let n = (state.pages ?? []).length + 1; while (used.has('画板 ' + n)) n += 1; return '画板 ' + n; }
function switchPage(pageId: string): void { if (pageId === state.currentPageId) return; if (textEditing) commitTextEditing(); syncActivePageDocument(); const target = state.pages?.find((page) => page.id === pageId); if (!target) return; savePageHistory(); state.currentPageId = pageId; state.document = target.document; restorePageHistory(); afterPageChange(); }
function addPage(): void { if (textEditing) commitTextEditing(); syncActivePageDocument(); const snapshot = takePageSnapshot(); savePageHistory(); const doc = EditorModel.createEmptyDocument(); doc.width = state.document.width; doc.height = state.document.height; doc.background = { kind: 'role', role: 'surface' }; const page = { id: makeId('page'), name: nextPageName(), document: doc }; (state.pages ??= []).push(page); state.currentPageId = page.id; state.document = doc; startFreshPageHistory(page.id); afterPageChange(); showToast('已添加新画板页面。', '撤销', () => restorePageSnapshot(snapshot)); }
function duplicatePage(): void { if (textEditing) commitTextEditing(); syncActivePageDocument(); const source = state.document; const index = (state.pages ?? []).findIndex((page) => page.id === state.currentPageId); const snapshot = takePageSnapshot(); savePageHistory(); const copyDoc = EditorModel.normalizeDocument(structuredClone(source)); const page = { id: makeId('page'), name: ((state.pages ?? [])[index]?.name ?? '画板') + ' 副本', document: copyDoc }; (state.pages ??= []).splice(index + 1, 0, page); state.currentPageId = page.id; state.document = copyDoc; startFreshPageHistory(page.id); afterPageChange(); showToast('已复制当前页面。', '撤销', () => restorePageSnapshot(snapshot)); }
function deleteCurrentPage(): void { if ((state.pages ?? []).length <= 1) { showToast('至少保留一个画板页面。'); return; } if (textEditing) commitTextEditing(); syncActivePageDocument(); const snapshot = takePageSnapshot(); savePageHistory(); const index = state.pages!.findIndex((page) => page.id === state.currentPageId); state.pages!.splice(index, 1); const next = state.pages![Math.min(index, state.pages!.length - 1)]; state.currentPageId = next.id; state.document = next.document; restorePageHistory(); afterPageChange(); showToast('已删除页面。', '撤销', () => restorePageSnapshot(snapshot)); }
function moveCurrentPage(direction: 1 | -1): void { syncActivePageDocument(); const index = state.pages!.findIndex((page) => page.id === state.currentPageId); const target = index + direction; if (index < 0 || target < 0 || target >= state.pages!.length) return; const snapshot = takePageSnapshot(); const [page] = state.pages!.splice(index, 1); state.pages!.splice(target, 0, page); renderEditorView(); scheduleAutosave(); showToast(direction < 0 ? '已前移页面。' : '已后移页面。', '撤销', () => restorePageSnapshot(snapshot)); }
function renderPageList(): void {
  syncActivePageDocument();
  const list = $('pageList');
  list.replaceChildren();
  const pages = state.pages ?? [];
  const countEl = document.getElementById('pageCount');
  if (countEl) countEl.textContent = pages.length + ' 页';
  pages.forEach((page, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'page-tab' + (page.id === state.currentPageId ? ' is-current' : '');
    button.dataset.pageId = page.id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(page.id === state.currentPageId));
    button.title = '双击重命名页面';
    const num = document.createElement('span'); num.className = 'page-num'; num.textContent = String(index + 1);
    const name = document.createElement('span'); name.className = 'page-name'; name.textContent = page.name;
    button.append(num, name);
    list.append(button);
  });
}
$('pageList').addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLElement>('[data-page-id]');
  if (button?.dataset.pageId) switchPage(button.dataset.pageId);
});
$('pageList').addEventListener('dblclick', (event) => {
  const button = (event.target as Element).closest<HTMLElement>('[data-page-id]');
  if (!button?.dataset.pageId) return;
  const page = state.pages?.find((item) => item.id === button.dataset.pageId);
  if (!page) return;
  const next = window.prompt('重命名页面：', page.name);
  if (next === null) return;
  const trimmed = next.trim();
  if (!trimmed || trimmed === page.name) return;
  page.name = trimmed;
  renderPageList();
  scheduleAutosave();
});
$('zoomLabel').addEventListener('dblclick', () => { if (currentView === 'editor' && canvasView) setCanvasZoom(1); });
$('zoomLabel').addEventListener('click', () => { if (currentView === 'editor' && canvasView) setCanvasZoom(1); });
$('addPageBtn').addEventListener('click', addPage);
document.getElementById('pageMoreBtn')?.addEventListener('click', (event) => {
  const target = event.currentTarget as HTMLElement;
  const menu = $('canvasContextMenu');
  canvaUi?.closePopover();
  menu.replaceChildren();
  const pages = state.pages ?? [];
  const index = pages.findIndex((p) => p.id === state.currentPageId);
  const add = (label: string, icon: string, fn: () => void, disabled = false, danger = false): void => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ctx-menu-item' + (danger ? ' danger' : '');
    b.setAttribute('role', 'menuitem');
    b.disabled = disabled;
    const left = document.createElement('span'); left.className = 'ctx-menu-item-left';
    const ic = document.createElement('span'); ic.className = 'ms-icon'; ic.textContent = icon; ic.setAttribute('aria-hidden', 'true');
    const txt = document.createElement('span'); txt.textContent = label;
    left.append(ic, txt); b.append(left);
    b.addEventListener('click', () => { canvaUi?.closeContextMenu(); fn(); });
    menu.append(b);
  };
  add('新增页面', 'add', addPage);
  add('复制当前页', 'content_copy', duplicatePage);
  add('重命名页面', 'edit', () => {
    const page = pages[index];
    if (!page) return;
    const next = window.prompt('重命名页面：', page.name);
    if (next && next.trim()) { page.name = next.trim(); renderPageList(); scheduleAutosave(); }
  });
  add('前移', 'arrow_back', () => moveCurrentPage(-1), index <= 0);
  add('后移', 'arrow_forward', () => moveCurrentPage(1), index < 0 || index >= pages.length - 1);
  add('删除当前页', 'delete', deleteCurrentPage, pages.length <= 1, true);
  menu.hidden = false;
  const rect = target.getBoundingClientRect();
  menu.style.left = Math.min(window.innerWidth - 228, Math.max(8, rect.left)) + 'px';
  menu.style.top = Math.max(8, rect.top - (menu.offsetHeight || 228) - 8) + 'px';
});
function restoreState(saved: PersistedState): void {
  state = saved;
  if (!Array.isArray(state.sources)) state.sources = [];
  if (!Array.isArray(state.snapshots)) state.snapshots = [];
}

async function boot(): Promise<void> {
  setSaveStatus('loading');
  applyTokensToDocument(defaultTokens, false);
  let saved: PersistedState | null = null;
  try {
    saved = await loadPersistedState();
  } catch (error) {
    console.error('[M3E] could not read IndexedDB', error);
    setSaveStatus('error', '无法读取 IndexedDB');
  }
  if (saved && ((saved as { schemaVersion?: number }).schemaVersion === 2 || (saved as { schemaVersion?: number }).schemaVersion === 1)) restoreState(saved as PersistedState);
  state.document = EditorModel.normalizeDocument(state.document);
  initPagesState();
  pageHistories.set(state.currentPageId ?? 'page-1', history);
  state.schemaVersion = 2;
  mergeDuplicateSources();
  const current = getCurrentSnapshot();
  if (current) {
    pending = specFromSnapshot(current);
    applyTokensToDocument(current.tokens, current.isDark);
  } else if (state.sources.length) {
    pending = specFromSource(state.sources[0]);
  }

  if (!state.sources.length && !current) {
    setBusy(true, '正在准备示例图…');
    renderAll();
    try { await addSampleSource(); } catch (error) { fatalAnalysisMessage = errorMessage(error); console.error('[M3E] sample boot failed', error); }
    setBusy(false);
  }
  if (saved) setSaveStatus('saved');
  currentView = 'editor';
  renderAll();
  window.requestAnimationFrame(() => enterEditorView());
}

function getCanvasTokens(): Record<string, string> {
  return getCurrentSnapshot()?.tokens ?? defaultTokens;
}

function getCurrentIsDark(): boolean {
  return getCurrentSnapshot()?.isDark ?? pending?.isDark ?? false;
}

function viewportSize(): { width: number; height: number } {
  const viewport = document.getElementById('canvasViewport');
  return { width: viewport?.clientWidth ?? 0, height: viewport?.clientHeight ?? 0 };
}

function setPressed(button: HTMLElement, pressed: boolean): void {
  button.setAttribute('aria-pressed', String(pressed));
  button.classList.toggle('is-active', pressed);
  if (pressed) button.dataset.active = 'true'; else delete button.dataset.active;
}

function syncViewSwitchIndicator(): void {
  const indicator = document.querySelector<HTMLElement>('.view-switch-indicator');
  const activeBtn = document.getElementById(currentView === 'lab' ? 'viewLabBtn' : 'viewEditorBtn');
  if (!indicator || !activeBtn) return;
  const width = activeBtn.offsetWidth;
  if (width > 0) {
    indicator.style.width = width + 'px';
    indicator.style.transform = `translateX(${activeBtn.offsetLeft - 4}px)`;
  }
}

let viewTransitionTimer: number | undefined;
function clearViewAnimClasses(el: HTMLElement): void {
  el.classList.remove('view-exit-left', 'view-exit-right', 'view-enter-from-right', 'view-enter-from-left');
}

function syncTopbarForView(isLab: boolean): void {
  const labActions = $('labTopActions');
  const editorActions = $('editorTopActions');
  labActions.classList.toggle('is-view-hidden', !isLab);
  labActions.setAttribute('aria-hidden', String(!isLab));
  (labActions as HTMLElement & { inert?: boolean }).inert = !isLab;
  editorActions.classList.toggle('is-view-hidden', isLab);
  editorActions.setAttribute('aria-hidden', String(isLab));
  (editorActions as HTMLElement & { inert?: boolean }).inert = isLab;

  const centerActions = document.getElementById('editorCenterActions');
  if (centerActions) {
    centerActions.classList.toggle('is-collapsed', isLab);
    centerActions.setAttribute('aria-hidden', String(isLab));
    (centerActions as HTMLElement & { inert?: boolean }).inert = isLab;
  }
}

function renderViewSwitch(): void {
  const isLab = currentView === 'lab';
  document.body.dataset.view = currentView;
  const app = document.getElementById('app');
  if (app) app.dataset.view = currentView;
  $('labMain').hidden = !isLab;
  $('editorMain').hidden = isLab;
  syncTopbarForView(isLab);
  setPressed($('viewLabBtn'), isLab);
  setPressed($('viewEditorBtn'), !isLab);
  window.requestAnimationFrame(syncViewSwitchIndicator);
}

function setEditorView(next: EditorView): void {
  if (next === currentView) return;
  if (viewTransitionTimer !== undefined) {
    window.clearTimeout(viewTransitionTimer);
    viewTransitionTimer = undefined;
  }
  const outgoing = currentView === 'lab' ? $('labMain') : $('editorMain');
  const incoming = next === 'lab' ? $('labMain') : $('editorMain');
  const toLab = next === 'lab';

  if (currentView === 'editor') {
    commitTextEditing();
    canvaUi?.closePopover();
    canvaUi?.closeContextMenu();
    canvasDrag = null;
    spaceHeld = false;
  }

  currentView = next;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const canAnimate = !reduced && typeof outgoing.offsetWidth === 'number' && outgoing.offsetWidth > 0;

  // Update topbar switch immediately so the pill glides right away
  document.body.dataset.view = currentView;
  const app = document.getElementById('app');
  if (app) app.dataset.view = currentView;
  syncTopbarForView(toLab);
  setPressed($('viewLabBtn'), toLab);
  setPressed($('viewEditorBtn'), !toLab);
  syncViewSwitchIndicator();

  clearViewAnimClasses(outgoing);
  clearViewAnimClasses(incoming);

  if (!canAnimate) {
    outgoing.hidden = true;
    incoming.hidden = false;
    if (next === 'editor') { renderEditorView(); enterEditorView(); }
    return;
  }

  outgoing.classList.add(toLab ? 'view-exit-left' : 'view-exit-right');
  viewTransitionTimer = window.setTimeout(() => {
    viewTransitionTimer = undefined;
    clearViewAnimClasses(outgoing);
    outgoing.hidden = true;
    incoming.hidden = false;
    incoming.classList.add(toLab ? 'view-enter-from-right' : 'view-enter-from-left');
    if (next === 'editor') {
      renderEditorView();
      enterEditorView();
    }
    window.setTimeout(() => clearViewAnimClasses(incoming), 460);
  }, 130);
}

const DRAWER_TITLES: Record<DrawerTab, string> = {
  theme: '主题配色',
  elements: '元素形状',
  text: '文字',
  uploads: '图片素材',
  draw: '画笔涂鸦',
  layers: '图层',
};

function setDrawerTab(tab: DrawerTab, allowCollapse = true): void {
  const drawer = $('canvaDrawer');
  if (allowCollapse && activeDrawerTab === tab && !drawerCollapsed) {
    drawerCollapsed = true;
    drawer.classList.add('is-collapsed');
    for (const btn of document.querySelectorAll<HTMLElement>('.rail-btn')) {
      btn.classList.remove('is-active');
      btn.setAttribute('aria-pressed', 'false');
    }
    window.requestAnimationFrame(() => handleWindowResize());
    return;
  }
  drawerCollapsed = false;
  drawer.classList.remove('is-collapsed');
  activeDrawerTab = tab;
  $('drawerTitle').textContent = DRAWER_TITLES[tab];
  for (const btn of document.querySelectorAll<HTMLElement>('.rail-btn')) {
    const match = btn.dataset.drawerTab === tab;
    btn.classList.toggle('is-active', match);
    btn.setAttribute('aria-pressed', String(match));
  }
  for (const panel of document.querySelectorAll<HTMLElement>('.drawer-body[data-panel]')) {
    panel.hidden = panel.dataset.panel !== tab;
  }
  if (tab === 'draw') {
    setActiveTool('draw');
    renderBrushDrawerPalette();
  } else if (activeTool === 'draw') {
    setActiveTool('select');
  }
  if (tab === 'elements') populateDrawerElements();
  if (tab === 'theme') renderThemeDrawer();
  window.requestAnimationFrame(() => handleWindowResize());
}

function populateDrawerElements(): void {
  if (drawerElementsPopulated) return;
  drawerElementsPopulated = true;
  const basicGrid = document.getElementById('drawerBasicShapeGrid');
  if (basicGrid) {
    basicGrid.replaceChildren();
    for (const spec of EditorModel.BASIC_SHAPE_SPECS) {
      const pathData = basicShapePathData(spec.name);
      if (!pathData) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'shape-tile' + (spec.stroke ? ' is-stroke' : '');
      btn.dataset.shapeName = spec.name;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-label', spec.label);
      btn.title = spec.label;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 1 1'); svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', pathData); svg.append(path);
      const label = document.createElement('span'); label.className = 'shape-tile-name'; label.textContent = spec.label;
      btn.append(svg, label);
      basicGrid.append(btn);
    }
  }
  const mdGrid = document.getElementById('drawerMdShapeGrid');
  if (mdGrid) {
    mdGrid.replaceChildren();
    for (const name of MATERIAL_SHAPE_NAMES) {
      const pathData = getMaterialShapePathData(name);
      if (!pathData) continue;
      const zh = shapeDisplayName(name);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'shape-tile';
      btn.dataset.shapeName = name;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-label', zh);
      btn.title = zh;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 1 1'); svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', pathData); svg.append(path);
      const label = document.createElement('span'); label.className = 'shape-tile-name'; label.textContent = zh;
      btn.append(svg, label);
      mdGrid.append(btn);
    }
  }
}

function applyThemeQuick(spec: ThemeSpec): void {
  const snapshot: ThemeSnapshot = {
    ...spec,
    id: makeId('theme'),
    name: snapshotName(spec),
    createdAt: Date.now(),
    tokens: buildTokens(spec.seed, spec.variant, spec.isDark),
  };
  const previousThemeId = state.currentThemeId;
  history.record(snapshotForHistory());
  state.snapshots.unshift(snapshot);
  if (state.snapshots.length > MAX_SNAPSHOTS) {
    for (let i = state.snapshots.length - 1; i > 0; i -= 1) {
      if (state.snapshots[i].id !== previousThemeId) { state.snapshots.splice(i, 1); break; }
    }
  }
  state.currentThemeId = snapshot.id;
  pending = spec;
  applyTokensForCurrent();
  void persistNow();
  renderAll();
  showToast('已切换主题：' + snapshot.name, '撤销', performUndo);
}

function applyThemeFromSourceId(sourceId: string): void {
  const source = state.sources.find((item) => item.id === sourceId);
  if (!source) { showToast('找不到这张图片的配色信息。'); return; }
  const current = getCurrentSnapshot();
  applyThemeQuick(specFromSource(source, {
    variant: current?.variant ?? 'expressive',
    isDark: current?.isDark ?? getCurrentIsDark(),
  }));
}

function renderThemeDrawer(): void {
  const sourceWrap = document.getElementById('drawerSourceSwatches');
  if (sourceWrap) {
    sourceWrap.replaceChildren();
    const activeSourceId = getCurrentSnapshot()?.sourceId ?? pending?.sourceId ?? null;
    for (const source of state.sources) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'drawer-source-pill' + (activeSourceId === source.id ? ' is-active' : '');
      btn.title = '从「' + source.name + '」取色';
      btn.setAttribute('aria-label', '从 ' + source.name + ' 取色');
      const img = document.createElement('img'); img.src = source.thumbDataUrl; img.alt = '';
      btn.append(img);
      btn.addEventListener('click', () => applyThemeFromSourceId(source.id));
      sourceWrap.append(btn);
    }
  }
  const seedRow = document.getElementById('drawerSeedRow');
  if (seedRow) {
    seedRow.replaceChildren();
    const current = getCurrentSnapshot();
    const activeSource = state.sources.find((s) => s.id === (current?.sourceId ?? pending?.sourceId)) ?? state.sources[0];
    const seeds = activeSource?.seeds ?? [DEFAULT_SEED];
    const activeSeed = current?.seed ?? pending?.seed ?? seeds[0];
    for (const argb of seeds) {
      const hex = seedHex(argb);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'drawer-seed-dot' + (activeSeed === argb ? ' is-active' : '');
      btn.style.backgroundColor = hex;
      btn.title = describeSeed(argb) + ' ' + hex;
      btn.setAttribute('aria-label', '使用主色 ' + hex);
      btn.addEventListener('click', () => {
        const base = current ? specFromSnapshot(current) : (activeSource ? specFromSource(activeSource) : DEFAULT_SPEC);
        applyThemeQuick({ ...base, seed: argb });
      });
      seedRow.append(btn);
    }
  }
  const varRow = document.getElementById('drawerVariantRow');
  if (varRow) {
    varRow.replaceChildren();
    const current = getCurrentSnapshot();
    const activeVariant = current?.variant ?? pending?.variant ?? 'expressive';
    const labels: Record<VariantKey, string> = { expressive: '灵动', tonalSpot: '柔和', content: '自然' };
    for (const v of VARIANTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'drawer-variant-btn' + (activeVariant === v.key ? ' is-active' : '');
      btn.textContent = labels[v.key] ?? v.label;
      btn.addEventListener('click', () => {
        const base = current ? specFromSnapshot(current) : (pending ?? DEFAULT_SPEC);
        applyThemeQuick({ ...base, variant: v.key });
      });
      varRow.append(btn);
    }
  }
  const snapList = document.getElementById('drawerSnapshotList');
  if (snapList) {
    snapList.replaceChildren();
    for (const snap of state.snapshots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'drawer-snapshot-item' + (snap.id === state.currentThemeId ? ' is-active' : '');
      const dots = document.createElement('span'); dots.className = 'drawer-snapshot-dots';
      for (const r of ['primary', 'primary-container', 'tertiary']) {
        const i = document.createElement('i'); i.style.backgroundColor = snap.tokens[r] ?? '#6750A4'; dots.append(i);
      }
      const label = document.createElement('span'); label.textContent = snap.name;
      btn.append(dots, label);
      btn.addEventListener('click', () => applySnapshot(snap));
      snapList.append(btn);
    }
  }
  const darkBtn = document.getElementById('drawerDarkToggle');
  if (darkBtn) {
    const icon = darkBtn.querySelector('.ms-icon');
    if (icon) icon.textContent = getCurrentIsDark() ? 'light_mode' : 'dark_mode';
    darkBtn.title = getCurrentIsDark() ? '切换到浅色模式' : '切换到深色模式';
  }
}

function renderBrushDrawerPalette(): void {
  const wrap = document.getElementById('brushColorPalette');
  if (!wrap) return;
  wrap.replaceChildren();
  const tokens = getCanvasTokens();
  const roles = ['primary', 'secondary', 'tertiary', 'on-surface', 'error', 'outline', 'primary-container', 'secondary-container', 'tertiary-container', 'surface', 'on-primary', 'on-tertiary-container'];
  for (const role of roles) {
    const hex = tokens[role] ?? '#6750A4';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch-btn' + (brushPaint.kind === 'role' && brushPaint.role === role ? ' is-active' : '');
    btn.style.backgroundColor = hex;
    btn.title = role + ' ' + hex;
    btn.setAttribute('aria-label', '画笔颜色 ' + hex);
    btn.addEventListener('click', () => {
      brushPaint = { kind: 'role', role };
      const hexInp = document.getElementById('brushColorHex') as HTMLInputElement | null;
      const pickInp = document.getElementById('brushColorPicker') as HTMLInputElement | null;
      if (hexInp) hexInp.value = hex.toUpperCase();
      if (pickInp && /^#[0-9a-fA-F]{6}$/.test(hex)) pickInp.value = hex;
      renderBrushDrawerPalette();
    });
    wrap.append(btn);
  }
}

// Legacy stubs kept so nothing else in theme-lab path breaks
function refreshEditorPaintOptions(): void { /* handled by CanvaUiController popovers */ }

function enterEditorView(): void {
  if (currentView !== 'editor') return;
  const size = viewportSize();
  if (!size.width || !size.height) return;
  if (!canvasView || canvasView.fit) canvasView = fitView(state.document, size.width, size.height);
  renderEditorCanvasNow();
  void ensureDocumentImagesLoaded().then(() => { if (currentView === 'editor') renderEditorCanvasNow(); });
}

function getLoadedImage(sourceId: string): DrawableImage | null {
  return imageCache.get(sourceId) ?? null;
}

async function ensureImageLoaded(sourceId: string): Promise<DrawableImage | null> {
  const cached = imageCache.get(sourceId);
  if (cached) return cached;
  const inFlight = imagePromises.get(sourceId);
  if (inFlight) return inFlight;
  const promise = (async () => {
    try {
      const blob = await getSourceImage(sourceId);
      const source = state.sources.find((item) => item.id === sourceId);
      const sourceUrl = blob ? URL.createObjectURL(blob) : source?.thumbDataUrl;
      if (!sourceUrl) return null;
      const image = new Image();
      image.decoding = 'async';
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve(); image.onerror = () => reject(new Error('图片解码失败'));
        image.src = sourceUrl;
      });
      if (blob) URL.revokeObjectURL(sourceUrl);
      imageCache.set(sourceId, image);
      return image;
    } catch (error) {
      console.warn('[M3E] image layer source could not be loaded', sourceId, error);
      return null;
    } finally {
      imagePromises.delete(sourceId);
    }
  })();
  imagePromises.set(sourceId, promise);
  return promise;
}

async function ensureDocumentImagesLoaded(): Promise<void> {
  const ids = [...new Set(state.document.layers.filter((layer): layer is ImageLayer => layer.kind === 'image').map((layer) => layer.sourceId).filter(Boolean))];
  await Promise.all(ids.map((id) => ensureImageLoaded(id)));
}

function renderEditorCanvasNow(): void {
  if (currentView !== 'editor') return;
  const size = viewportSize();
  if (!size.width || !size.height) return;
  if (!canvasView || canvasView.fit) canvasView = fitView(state.document, size.width, size.height);
  const canvas = $('designCanvas') as HTMLCanvasElement;
  const drawingDocument = textEditing
    ? { ...state.document, layers: state.document.layers.filter((layer) => layer.id !== textEditing!.layerId) }
    : state.document;
  drawEditorCanvas(canvas, drawingDocument, getCanvasTokens(), getLoadedImage, canvasView, textEditing ? null : selectedLayerId, !textEditing && !selectedLayerId && activeTool === 'select', textEditing ? [] : getSelectedIds(), hoveredLayerId, marqueeRect, snapGuides);
  const zoomLabel = document.getElementById('zoomLabel');
  if (zoomLabel) zoomLabel.textContent = Math.round(canvasView.scale * 100) + '%';
  const zoomSlider = document.getElementById('zoomSlider') as (HTMLElement & { value?: number }) | null;
  if (zoomSlider && document.activeElement !== zoomSlider) {
    const pct = Math.min(300, Math.max(10, Math.round(canvasView.scale * 100)));
    zoomSlider.value = pct;
    zoomSlider.setAttribute('value', String(pct));
  }
  updateFloatingActions();
}

function updateFloatingActions(): void {
  const bar = document.getElementById('floatingActions');
  if (!bar) return;
  const selected = getSelectedLayers();
  if (currentView !== 'editor' || !canvasView || textEditing || canvasDrag || selected.length !== 1) {
    bar.hidden = true;
    return;
  }
  const layer = selected[0];
  const rect = layerScreenRect(layer, canvasView);
  const vp = viewportSize();
  const centerX = rect.x + rect.width / 2;
  let top = rect.y - 84;
  if (top < 10) top = Math.min(vp.height - 46, rect.y + rect.height + 18);
  const left = Math.min(vp.width - 96, Math.max(96, centerX));
  bar.style.left = Math.round(left) + 'px';
  bar.style.top = Math.round(Math.max(10, top)) + 'px';
  const colorBtn = document.getElementById('floatColorFromImgBtn');
  if (colorBtn) colorBtn.hidden = !(layer.kind === 'image' && state.sources.some((s) => s.id === layer.sourceId));
  const lockBtn = document.getElementById('floatLockBtn');
  if (lockBtn) {
    const ic = lockBtn.querySelector('.ms-icon');
    if (ic) ic.textContent = layer.locked ? 'lock' : 'lock_open';
    lockBtn.title = layer.locked ? '解锁' : '锁定';
  }
  bar.hidden = false;
}

function fitCanvasToViewport(): void {
  if (currentView !== 'editor') return;
  const size = viewportSize();
  if (!size.width || !size.height) return;
  canvasView = fitView(state.document, size.width, size.height);
  renderEditorCanvasNow();
}

function setCanvasZoom(scale: number, anchorX?: number, anchorY?: number): void {
  if (!canvasView) return;
  const size = viewportSize();
  if (!size.width || !size.height) return;
  const ax = anchorX ?? size.width / 2; const ay = anchorY ?? size.height / 2;
  const nextScale = Math.min(8, Math.max(0.05, scale));
  const docX = (ax - canvasView.offsetX) / canvasView.scale;
  const docY = (ay - canvasView.offsetY) / canvasView.scale;
  canvasView = { scale: nextScale, offsetX: ax - docX * nextScale, offsetY: ay - docY * nextScale, fit: false };
  renderEditorCanvasNow();
}

function handleWindowResize(): void {
  if (currentView !== 'editor') return;
  if (canvasView?.fit) canvasView = null;
  renderEditorCanvasNow();
}

function syncEditorUndoRedo(): void {
  asButton($('undoBtn')).disabled = !history.canUndo;
  asButton($('redoBtn')).disabled = !history.canRedo;
}

function renderEditorView(): void {
  refreshEditorPaintOptions();
  renderEditorThemeSummary();
  if (activeDrawerTab === 'theme') renderThemeDrawer();
  renderEditorSourceStrip();
  renderEditorLayerList();
  renderPageList();
  renderEditorToolState();
  renderCanvasEmptyState();
  syncEditorUndoRedo();
  syncDocumentLabels();
  renderInspector();
  renderEditorCanvasNow();
}

function renderEditorThemeSummary(): void {
  const current = getCurrentSnapshot();
  const nameEl = document.getElementById('editorThemeName');
  if (nameEl) nameEl.textContent = current ? current.name : '基础紫';
  const tokens = getCanvasTokens();
  const swatches = document.getElementById('editorThemeSwatches');
  if (swatches) {
    swatches.replaceChildren();
    for (const role of ['primary', 'primary-container', 'tertiary-container', 'surface-container-high']) {
      const swatch = document.createElement('span');
      swatch.style.backgroundColor = tokens[role] ?? '#6750A4';
      swatches.append(swatch);
    }
  }
}

function renderEditorSourceStrip(): void {
  const strip = $('editorSourceStrip');
  strip.replaceChildren();
  const countEl = document.getElementById('drawerAssetCount');
  if (countEl) countEl.textContent = state.sources.length + ' 张';
  if (!state.sources.length) {
    const note = document.createElement('p');
    note.className = 'drawer-tip';
    note.textContent = '还没有图片素材，点上方上传一张吧～';
    strip.append(note);
    return;
  }
  for (const source of state.sources) {
    const card = document.createElement('div');
    card.className = 'asset-card';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'asset-add-btn';
    button.dataset.editorSource = source.id;
    button.draggable = true;
    button.title = '点击或拖进画板：' + source.name;
    button.setAttribute('aria-label', '添加图片素材：' + source.name);
    const img = document.createElement('img'); img.src = source.thumbDataUrl; img.alt = '';
    const label = document.createElement('span'); label.className = 'asset-name'; label.textContent = source.name;
    button.append(img, label);
    const pickBtn = document.createElement('button');
    pickBtn.type = 'button';
    pickBtn.className = 'asset-pick-color-btn';
    pickBtn.title = '以此图提取画板配色';
    pickBtn.setAttribute('aria-label', '从 ' + source.name + ' 取色');
    const ic = document.createElement('span'); ic.className = 'ms-icon'; ic.textContent = 'palette'; ic.setAttribute('aria-hidden', 'true');
    pickBtn.append(ic);
    pickBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      applyThemeFromSourceId(source.id);
    });
    card.append(button, pickBtn);
    strip.append(card);
  }
}

function layerGlyph(kind: Layer['kind']): string { return kind === 'text' ? 'T' : kind === 'rect' ? '▭' : kind === 'ellipse' ? '◯' : kind === 'image' ? '▧' : kind === 'path' ? '∿' : '✦'; }

function renderEditorLayerList(): void {
  const list = $('editorLayerList');
  list.replaceChildren();
  $('editorLayerCount').textContent = state.document.layers.length + ' 层';
  if (!state.document.layers.length) {
    const note = document.createElement('p');
    note.className = 'drawer-tip';
    note.textContent = '还没有图层，去左侧加个文字或形状试试～';
    list.append(note);
    return;
  }
  const ordered = [...state.document.layers].reverse();
  const selectedIds = getSelectedIds();
  ordered.forEach((layer, revIdx) => {
    const isTop = revIdx === 0;
    const isBottom = revIdx === ordered.length - 1;
    const row = document.createElement('div');
    row.className = 'layer-item' + (selectedIds.includes(layer.id) ? ' is-selected' : '') + (!layer.visible ? ' is-hidden' : '');
    row.setAttribute('role', 'listitem');

    const selBtn = document.createElement('button');
    selBtn.type = 'button';
    selBtn.className = 'layer-select-btn';
    selBtn.dataset.layerId = layer.id;
    selBtn.dataset.layerAction = 'select';
    selBtn.setAttribute('aria-pressed', String(selectedIds.includes(layer.id)));
    const glyph = document.createElement('span'); glyph.className = 'layer-glyph'; glyph.textContent = layerGlyph(layer.kind); glyph.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span'); name.className = 'layer-name';
    if (layer.kind === 'text') {
      const preview = layer.text.replace(/\s+/g, ' ').trim();
      const shortText = preview ? Array.from(preview).slice(0, 16).join('') + (Array.from(preview).length > 16 ? '…' : '') : layer.name;
      name.textContent = shortText;
      name.title = preview || layer.name;
    } else {
      name.textContent = layer.name;
      name.title = layer.name;
    }
    selBtn.append(glyph, name);

    const actions = document.createElement('div');
    actions.className = 'layer-quick-actions';
    const hoverActions = document.createElement('div');
    hoverActions.className = 'layer-hover-actions';
    const makeMini = (action: string, icon: string, title: string, disabled = false, danger = false): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'layer-mini-btn' + (danger ? ' danger' : '');
      b.dataset.layerId = layer.id;
      b.dataset.layerAction = action;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.disabled = disabled;
      const ic = document.createElement('span'); ic.className = 'ms-icon'; ic.textContent = icon; ic.setAttribute('aria-hidden', 'true');
      b.append(ic);
      return b;
    };
    hoverActions.append(
      makeMini('up', 'arrow_upward', '上移一层', isTop),
      makeMini('down', 'arrow_downward', '下移一层', isBottom),
      makeMini('delete', 'delete', '删除', false, true),
    );
    actions.append(
      hoverActions,
      makeMini('vis', layer.visible ? 'visibility' : 'visibility_off', layer.visible ? '隐藏' : '显示'),
      makeMini('lock', layer.locked ? 'lock' : 'lock_open', layer.locked ? '解锁' : '锁定'),
    );
    row.append(selBtn, actions);
    list.append(row);
  });
}

function renderEditorToolState(): void {
  if (currentView === 'editor') {
    const vp = document.getElementById('canvasViewport');
    if (vp) vp.dataset.tool = activeTool;
  }
  const banner = document.getElementById('toolModeBanner');
  const bannerText = document.getElementById('toolModeBannerText');
  if (banner && bannerText) {
    if (activeTool === 'text') {
      bannerText.textContent = '点击画布任意位置放置文字';
      banner.hidden = false;
    } else if (activeTool === 'draw') {
      bannerText.textContent = '画笔模式：按住拖动涂鸦';
      banner.hidden = false;
    } else if (activeTool === 'eyedropper') {
      bannerText.textContent = '吸管模式：点击图片任意位置吸取抠像颜色';
      banner.hidden = false;
    } else {
      banner.hidden = true;
    }
  }
}

function setActiveTool(tool: EditorTool): void {
  activeTool = tool;
  if (tool !== 'eyedropper') eyedropperLayerId = null;
  renderEditorToolState();
  canvaUi?.renderContextBar();
  updateCanvasCursor();
}

function renderCanvasEmptyState(): void { $('canvasEmpty').hidden = state.document.layers.length > 0; }

function syncDocumentLabels(): void {
  const doc = state.document;
  const label = doc.width + ' × ' + doc.height + ' px';
  const sizeEl = document.getElementById('docSizeLabel'); if (sizeEl) sizeEl.textContent = label;
  const topEl = document.getElementById('docSizeTopLabel'); if (topEl) topEl.textContent = doc.width + ' × ' + doc.height;
  const e1 = document.getElementById('export1xDetail'); if (e1) e1.textContent = label;
  const e2 = document.getElementById('export2xDetail'); if (e2) e2.textContent = doc.width * 2 + ' × ' + doc.height * 2 + ' px';
  const allRow = document.getElementById('exportAllRow');
  const allDetail = document.getElementById('exportAllDetail');
  const pageCount = state.pages?.length ?? 1;
  if (allRow) allRow.hidden = pageCount < 2;
  if (allDetail) allDetail.textContent = `共 ${pageCount} 页 · ${doc.width * 2} × ${doc.height * 2} px`;
}

function syncSelectedGeometryFields(): void {
  updateFloatingActions();
}

function renderInspector(): void {
  canvaUi?.renderContextBar();
  updateFloatingActions();
}

function syncSelectedTextHeights(): void {
  for (const layer of getSelectedLayers()) {
    if (layer.kind === 'text') {
      const minH = textLayerHeight(layer);
      if (layer.height < minH) layer.height = minH;
    }
  }
}

function initEditorControls(): void {
  canvaUi = new CanvaUiController({
    getDocument: () => state.document,
    getTokens: getCanvasTokens,
    isDark: getCurrentIsDark,
    getSelectedLayers,
    getActiveTool: () => activeTool,
    hasClipboard: () => clipboardLayers.length > 0,
    hasClipboardStyle: () => Boolean(clipboardStyle),
    canPickThemeFromSource: (sourceId) => state.sources.some((s) => s.id === sourceId),
    sampleImageBorderColor: (sourceId) => {
      const img = getLoadedImage(sourceId);
      return img ? sampleBorderKeyColor(img) : null;
    },
    startChromaEyedropper: (layerId) => {
      eyedropperLayerId = layerId;
      activeTool = 'eyedropper';
      renderEditorToolState();
      canvaUi?.renderContextBar();
      updateCanvasCursor();
      showToast('吸管已就绪：点击画布上图片的目标背景色。');
    },
    beginLiveEdit: () => { liveEditSnapshot = snapshotForHistory(); },
    previewChange: (mutator) => {
      mutator();
      syncSelectedTextHeights();
      renderEditorCanvasNow();
      renderEditorLayerList();
    },
    endLiveEdit: () => {
      if (liveEditSnapshot) {
        history.record(liveEditSnapshot);
        liveEditSnapshot = null;
      }
      syncSelectedTextHeights();
      syncEditorUndoRedo();
      canvaUi?.renderContextBar();
      scheduleAutosave();
    },
    commitChange: (mutator) => {
      history.record(snapshotForHistory());
      mutator();
      syncSelectedTextHeights();
      renderEditorView();
      scheduleAutosave();
    },
    commitNumericSilently: (mutator) => {
      history.record(snapshotForHistory());
      mutator();
      syncSelectedTextHeights();
      syncEditorUndoRedo();
      renderEditorLayerList();
      renderEditorCanvasNow();
      scheduleAutosave();
    },
    openDocSizeDialog: () => openDocSizeDialog(),
    openShapeReplace: () => { if (selectedLayerId) openShapeLibrary('replace', selectedLayerId); },
    openCropDialog: () => { void openCropDialog(); },
    openImageReplace: () => openCanvasImagePicker(selectedLayerId),
    applyThemeFromImage: (sourceId) => applyThemeFromSourceId(sourceId),
    align: (mode: AlignMode) => { alignSelectedLayers(mode); },
    distribute: (mode: DistributeMode) => { distributeSelectedLayers(mode); },
    flip: (axis) => flipSelectedLayers(axis),
    groupSelection: () => groupSelectedLayers(),
    ungroupSelection: () => ungroupSelectedLayers(),
    duplicateSelection: () => duplicateSelectedLayer(),
    copySelection: () => copySelectionToClipboard(),
    pasteSelection: () => { void requestPasteClipboard(false); },
    copyStyle: () => copySelectedStyle(),
    pasteStyle: () => pasteStyleToSelection(),
    moveZ: (dir) => moveSelectionZ(dir),
    toggleLock: () => toggleSelectionLock(),
    toggleVisible: () => toggleSelectionVisible(),
    deleteSelection: () => { deleteSelectedLayers(); },
    deleteActivePathNode: () => { if (activePathNodeIndex !== null) deletePathNodeAt(activePathNodeIndex); },
    hasActivePathNode: () => activePathNodeIndex !== null,
    setActiveTool: (tool) => setActiveTool(tool),
  }, $('contextBarContent'), $('ctxPopover'), $('canvasContextMenu'));
}

initEditorControls();

function edClamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)); }

function addTextAtDoc(x: number, y: number, text = '双击编辑文字'): void {
  const doc = state.document;
  const width = Math.max(160, Math.min(Math.round(doc.width * 0.58), doc.width - 32));
  const layer = EditorModel.makeTextLayer(doc, 0, 0, width, text);
  layer.x = Math.round(edClamp(x, 16, Math.max(16, doc.width - width - 16)));
  layer.y = Math.round(edClamp(y, 16, Math.max(16, doc.height - 80)));
  layer.height = textLayerHeight(layer);
  history.record(snapshotForHistory());
  doc.layers.push(layer); setSelection([layer.id]); activeTool = 'select';
  renderEditorView(); scheduleAutosave();
  beginTextEdit(layer.id);
}

function addTextAtCenter(): void {
  const doc = state.document; addTextAtDoc(doc.width * 0.16, doc.height * 0.34, '你的标题');
}

function addShapeAtCenter(kind: 'rect' | 'ellipse' = 'rect'): void {
  const doc = state.document;
  const width = Math.round(doc.width * 0.58);
  const height = Math.round(kind === 'ellipse' ? width * 0.6 : doc.height * 0.28);
  const layer = EditorModel.makeShapeLayer(doc, kind, Math.round((doc.width - width) / 2), Math.round((doc.height - height) / 2), width, height);
  history.record(snapshotForHistory());
  doc.layers.push(layer); setSelection([layer.id]); activeTool = 'select';
  renderEditorView(); scheduleAutosave();
}

async function addImageLayerFromSource(sourceId: string): Promise<void> {
  const source = state.sources.find((item) => item.id === sourceId);
  if (!source) { showToast('找不到这张图片素材。'); return; }
  await ensureImageLoaded(sourceId);
  const doc = state.document;
  const maxW = doc.width * 0.56; const maxH = doc.height * 0.56;
  const aspect = source.width > 0 && source.height > 0 ? source.height / source.width : 1;
  let width = maxW; let height = width * aspect;
  if (height > maxH) { height = maxH; width = height / aspect; }
  const layer = EditorModel.makeImageLayer(doc, sourceId, source.name, Math.round((doc.width - width) / 2), Math.round((doc.height - height) / 2), Math.round(width), Math.round(height));
  history.record(snapshotForHistory());
  doc.layers.push(layer); setSelection([layer.id]); activeTool = 'select';
  renderEditorView(); scheduleAutosave();
}

function openCanvasImagePicker(replacingLayerId: string | null = null): void {
  const input = $('canvasImageInput') as HTMLInputElement;
  if (replacingLayerId) input.dataset.replaceLayerId = replacingLayerId; else delete input.dataset.replaceLayerId;
  input.value = ''; input.click();
}

async function importCanvasImageFile(file: File, replacingLayerId: string | null, insertToCanvas = true): Promise<void> {
  if (busy) { showToast('正在处理上一张图片，稍等一下。'); return; }
  commitTextEditing();
  setBusy(true, '正在读取图片…'); renderAll();
  try {
    const built = await sourceFromFile(file);
    const existing = state.sources.find((item) => item.fingerprint === built.source.fingerprint);
    const source = existing ?? built.source;
    if (!existing) { state.sources.unshift(built.source); await putSourceImage(built.source.id, built.blob); }
    if (replacingLayerId) {
      const layer = EditorModel.getLayer(state.document, replacingLayerId);
      if (!layer || layer.kind !== 'image') throw new Error('要替换的图片图层已经不存在。');
      history.record(snapshotForHistory());
      layer.sourceId = source.id; layer.crop = null; setSelection([layer.id]);
      await ensureImageLoaded(source.id);
      showToast(built.notice ?? (existing ? '已复用相同素材，图片已替换。' : '图片已替换，位置和尺寸保持不变。'));
    } else if (insertToCanvas) {
      await addImageLayerFromSource(source.id);
      showToast(built.notice ?? (existing ? '相同图片已在素材中，已复用，不重复添加。' : '图片已放进画板。'));
    } else {
      await ensureImageLoaded(source.id);
      showToast(built.notice ?? (existing ? '已在素材库中复用相同图片。' : '已加入素材库：' + source.name));
    }
    await persistNow();
  } catch (error) {
    console.error('[M3E] canvas image import failed', error);
    showImportError(errorMessage(error)); showToast('图片读取失败：' + errorMessage(error));
  } finally {
    setBusy(false); renderAll();
    if (currentView === 'editor') enterEditorView();
  }
}

async function importCanvasImageFiles(files: File[], replacingLayerId: string | null): Promise<void> {
  if (!files.length) return;
  if (replacingLayerId || files.length === 1) {
    await importCanvasImageFile(files[0], replacingLayerId, true);
    return;
  }
  if (busy) { showToast('正在处理上一张图片，稍等一下。'); return; }
  commitTextEditing();
  setBusy(true, '正在批量导入素材…'); renderAll();
  let added = 0;
  let lastNotice: string | undefined;
  try {
    for (const file of files) {
      updateAnalysisMessage('正在读取素材：' + (file.name || '图片'));
      const built = await sourceFromFile(file);
      if (built.notice) lastNotice = built.notice;
      const existing = state.sources.find((item) => item.fingerprint === built.source.fingerprint);
      if (!existing) {
        state.sources.unshift(built.source);
        await putSourceImage(built.source.id, built.blob);
        added += 1;
      }
    }
    await persistNow();
    showToast(lastNotice ?? `已批量导入 ${added} 张素材到「我的素材」，点击任意缩略图即可放入当前画板。`);
  } catch (error) {
    console.error('[M3E] batch canvas image import failed', error);
    showImportError(errorMessage(error)); showToast('图片读取失败：' + errorMessage(error));
  } finally {
    setBusy(false); renderAll();
    if (currentView === 'editor') enterEditorView();
  }
}

function deleteLayerById(id: string): void {
  const index = state.document.layers.findIndex((layer) => layer.id === id);
  if (index < 0) return;
  canvaUi?.closePopover();
  history.record(snapshotForHistory());
  state.document.layers.splice(index, 1);
  if (selectedLayerId === id) clearSelection();
  renderEditorView(); scheduleAutosave();
  showToast('已删除图层。', '撤销', performUndo);
}

function moveLayerZ(id: string, direction: 1 | -1): void {
  const index = state.document.layers.findIndex((layer) => layer.id === id);
  if (index < 0) return;
  const target = index + direction;
  if (target < 0 || target >= state.document.layers.length) return;
  history.record(snapshotForHistory());
  const [layer] = state.document.layers.splice(index, 1);
  state.document.layers.splice(target, 0, layer);
  setSelection([id]); renderEditorView(); scheduleAutosave();
}

function duplicateSelectedLayer(): void {
  const layer = EditorModel.getLayer(state.document, selectedLayerId);
  if (!layer) return;
  history.record(snapshotForHistory());
  const copy = structuredClone(layer); copy.id = makeId('layer');
  const baseName = EditorModel.stripCopySuffix(layer.name);
  copy.name = EditorModel.nextLayerName(state.document, baseName + ' 副本');
  copy.x += 24; copy.y += 24; copy.locked = false;
  state.document.layers.push(copy); setSelection([copy.id]);
  renderEditorView(); scheduleAutosave();
}

function moveSelectedBy(dx: number, dy: number): void {
  const ids = getSelectedIds(); if (!ids.length) return;
  const layers = ids.map((id) => EditorModel.getLayer(state.document, id)).filter((layer): layer is Layer => layer !== null && !layer.locked);
  if (!layers.length) return;
  history.record(snapshotForHistory());
  for (const layer of layers) { layer.x += dx; layer.y += dy; }
  syncSelectedGeometryFields(); syncEditorUndoRedo(); renderEditorCanvasNow(); scheduleAutosave(250);
}

function alignSelectedLayers(mode: AlignMode): void {
  const layers = getSelectedLayers(); if (!layers.length) return;
  const before = snapshotForHistory();
  if (!alignLayers(layers, state.document, mode)) return;
  history.record(before);
  renderEditorView(); scheduleAutosave();
}
function distributeSelectedLayers(mode: DistributeMode): void {
  const layers = getSelectedLayers(); if (layers.length < 3) return;
  const before = snapshotForHistory();
  if (!distributeLayers(layers, mode)) return;
  history.record(before);
  renderEditorView(); scheduleAutosave();
}
function moveSelectionZ(direction: 'front' | 'up' | 'down' | 'back'): void {
  const ids = getSelectedIds(); if (!ids.length) return;
  history.record(snapshotForHistory());
  const layers = state.document.layers;
  if (direction === 'front') {
    const picked = layers.filter((l) => ids.includes(l.id));
    const rest = layers.filter((l) => !ids.includes(l.id));
    state.document.layers = [...rest, ...picked];
  } else if (direction === 'back') {
    const picked = layers.filter((l) => ids.includes(l.id));
    const rest = layers.filter((l) => !ids.includes(l.id));
    state.document.layers = [...picked, ...rest];
  } else if (direction === 'up' && ids.length === 1) {
    const idx = layers.findIndex((l) => l.id === ids[0]);
    if (idx >= 0 && idx < layers.length - 1) { const [item] = layers.splice(idx, 1); layers.splice(idx + 1, 0, item); }
  } else if (direction === 'down' && ids.length === 1) {
    const idx = layers.findIndex((l) => l.id === ids[0]);
    if (idx > 0) { const [item] = layers.splice(idx, 1); layers.splice(idx - 1, 0, item); }
  }
  renderEditorView(); scheduleAutosave();
}
function toggleSelectionLock(): void {
  const layers = getSelectedLayers(); if (!layers.length) return;
  history.record(snapshotForHistory());
  const targetLocked = !layers.some((l) => l.locked);
  for (const l of layers) l.locked = targetLocked;
  renderEditorView(); scheduleAutosave();
}
function toggleSelectionVisible(): void {
  const layers = getSelectedLayers(); if (!layers.length) return;
  history.record(snapshotForHistory());
  const targetVisible = layers.some((l) => !l.visible);
  for (const l of layers) l.visible = targetVisible;
  renderEditorView(); scheduleAutosave();
}
function flipSelectedLayers(axis: 'x' | 'y'): void {
  const layers = getSelectedLayers(); if (!layers.length) return;
  history.record(snapshotForHistory());
  for (const layer of layers) { if (axis === 'x') layer.flipX = !layer.flipX; else layer.flipY = !layer.flipY; }
  scheduleAutosave(); renderEditorView();
}
function changeSelectedOpacity(percent: number): void {
  const layers = getSelectedLayers(); if (!layers.length) return;
  history.record(snapshotForHistory());
  for (const layer of layers) layer.opacity = edClamp(percent, 0, 100) / 100;
  scheduleAutosave(); renderEditorView();
}
function deleteSelectedLayers(): boolean {
  const ids = getSelectedIds(); if (!ids.length) return false;
  const layers = getSelectedLayers();
  if (layers.some((layer) => layer.locked)) { showToast('选中的图层里有锁定的，先解锁再删除。'); return true; }
  canvaUi?.closePopover();
  history.record(snapshotForHistory());
  state.document.layers = state.document.layers.filter((layer) => !ids.includes(layer.id));
  clearSelection(); renderEditorView(); scheduleAutosave();
  showToast(layers.length > 1 ? '已删除 ' + layers.length + ' 个图层。' : '已删除图层。', '撤销', performUndo); return true;
}
function groupSelectedLayers(): void {
  const layers = getSelectedLayers(); if (layers.length < 2) return;
  const gid = makeId('group'); history.record(snapshotForHistory());
  for (const layer of layers) layer.groupId = gid;
  renderEditorView(); scheduleAutosave(); showToast('已打组：点任一成员会选中整组。');
}
function ungroupSelectedLayers(): void {
  const layers = getSelectedLayers(); if (!layers.some((layer) => layer.groupId)) return;
  history.record(snapshotForHistory());
  for (const layer of layers) delete layer.groupId;
  renderEditorView(); scheduleAutosave(); showToast('已解组。');
}
function serialiseClipboardLayers(layers: Layer[]): string { return JSON.stringify({ type: 'm3e-layers', version: 1, layers }); }
function parseClipboardLayers(text: string): Layer[] | null {
  try { const data = JSON.parse(text) as { type?: unknown; version?: unknown; layers?: unknown }; if (data.type !== 'm3e-layers' || data.version !== 1 || !Array.isArray(data.layers) || !data.layers.length) return null;
    const normalized = EditorModel.normalizeDocument({ width: 1080, height: 1080, layers: data.layers }).layers; return normalized.length ? normalized : null;
  } catch { return null; }
}
function writeSystemClipboard(text: string): void {
  try { const api = navigator.clipboard; if (!api || typeof api.writeText !== 'function') return; void Promise.resolve(api.writeText(text)).catch(() => undefined); } catch { /* clipboard permission is optional */ }
}
function rememberSystemClipboard(layers: Layer[]): void { const text = serialiseClipboardLayers(layers); lastSystemClipboardText = text; writeSystemClipboard(text); }
async function readClipboardImageFile(): Promise<File | null> {
  try {
    const api = navigator.clipboard as unknown as { read?: () => Promise<Array<{ types: string[]; getType: (type: string) => Promise<Blob> }>> };
    if (!api || typeof api.read !== 'function') return null; const items = await api.read();
    for (const item of items) {
      const type = item.types.find((candidate) => candidate.startsWith('image/')); if (!type) continue; const blob = await item.getType(type); if (!blob || !blob.size) continue;
      const subtype = type.slice(6).replace('jpeg', 'jpg').replace('svg+xml', 'svg').replace('x-icon', 'ico');
      const blobName = typeof (blob as File).name === 'string' ? (blob as File).name : ''; const name = blobName || 'clipboard-image.' + (subtype || 'png');
      return new File([blob], name, { type: blob.type || type });
    }
  } catch { /* no permission or no clipboard.read */ } return null;
}
async function requestPasteClipboard(inPlace = false): Promise<void> {
  const clipboardImage = await readClipboardImageFile(); if (clipboardImage) { await importCanvasImageFile(clipboardImage, null); return; }
  let text: string | null = null; try { const api = navigator.clipboard; if (api && typeof api.readText === 'function') text = await api.readText(); } catch { /* fall back to internal clipboard */ }
  if (text && text !== lastSystemClipboardText) { const parsed = parseClipboardLayers(text); if (parsed) { clipboardLayers = parsed; clipboardPasteCount = 0; lastSystemClipboardText = text; } else { pastePlainTextAsLayer(text); return; } }
  pasteClipboard(inPlace);
}
function pastePlainTextAsLayer(raw: string): void {
  const text = raw.replace(/\r\n?/g, '\n'); if (!text.trim()) { showToast('剪贴板文本是空的。'); return; }
  const doc = state.document; const longest = Math.max(1, ...text.split('\n').map((line) => Array.from(line).length));
  const width = Math.round(Math.min(Math.max(160, doc.width - 32), Math.max(220, Math.min(doc.width * 0.58, longest * 30 + 40))));
  const layer = EditorModel.makeTextLayer(doc, 0, 0, width, text); layer.height = textLayerHeight(layer);
  const size = viewportSize(); let cx = doc.width / 2, cy = doc.height / 2; if (canvasView && size.width && size.height) { cx = (size.width / 2 - canvasView.offsetX) / canvasView.scale; cy = (size.height / 2 - canvasView.offsetY) / canvasView.scale; }
  layer.x = Math.round(edClamp(cx - layer.width / 2, 16, Math.max(16, doc.width - layer.width - 16))); layer.y = Math.round(edClamp(cy - layer.height / 2, 16, Math.max(16, doc.height - layer.height - 16)));
  history.record(snapshotForHistory()); doc.layers.push(layer); setSelection([layer.id]); activeTool = 'select'; renderEditorView(); scheduleAutosave(); showToast('已把剪贴板文本粘贴为文本图层。', '撤销', performUndo);
}
function copySelectionToClipboard(): void {
  const ids = new Set(getSelectedIds()); const layers = state.document.layers.filter((layer) => ids.has(layer.id));
  if (!layers.length) { showToast('先选一个对象再复制。'); return; }
  clipboardLayers = layers.map((layer) => structuredClone(layer)); clipboardPasteCount = 0; rememberSystemClipboard(clipboardLayers);
  showToast('已复制 ' + layers.length + ' 个图层。');
}
function cutSelectionToClipboard(): void {
  if (!getSelectedIds().length) { showToast('先选一个对象再剪切。'); return; }
  const ids = new Set(getSelectedIds()); const layers = state.document.layers.filter((layer) => ids.has(layer.id));
  clipboardLayers = layers.map((layer) => structuredClone(layer)); clipboardPasteCount = 0; rememberSystemClipboard(clipboardLayers);
  history.record(snapshotForHistory()); state.document.layers = state.document.layers.filter((layer) => !ids.has(layer.id)); clearSelection(); renderEditorView(); scheduleAutosave(); showToast('已剪切 ' + layers.length + ' 个图层。', '撤销', performUndo);
}
function pasteClipboard(inPlace = false): void {
  if (!clipboardLayers.length) { showToast('剪贴板里还没有内容。'); return; }
  const doc = state.document; const oldToNewGroup = new Map<string, string>(); const copies: Layer[] = [];
  const offset = inPlace ? 0 : 24 * (clipboardPasteCount + 1); if (!inPlace) clipboardPasteCount += 1;
  history.record(snapshotForHistory());
  for (const source of clipboardLayers) {
    const copy = structuredClone(source); copy.id = makeId('layer');
    if (copy.groupId) { if (!oldToNewGroup.has(copy.groupId)) oldToNewGroup.set(copy.groupId, makeId('group')); copy.groupId = oldToNewGroup.get(copy.groupId); }
    copy.x += offset; copy.y += offset; copy.name = EditorModel.nextLayerName(doc, EditorModel.stripCopySuffix(copy.name) + ' 副本');
    doc.layers.push(copy); copies.push(copy);
  }
  setSelection(copies.map((copy) => copy.id)); activeTool = 'select'; renderEditorView(); scheduleAutosave();
  showToast((inPlace ? '已原地粘贴 ' : '已粘贴 ') + copies.length + ' 个图层。', '撤销', performUndo);
}
function copySelectedStyle(): void {
  const source = getSelectedLayers()[0]; if (!source) { showToast('先选一个对象再复制样式。'); return; }
  clipboardStyle = structuredClone(source); showToast('已复制样式，选中其他对象后粘贴样式。');
}
function applyCopiedStyle(target: Layer, source: Layer): void {
  target.opacity = source.opacity; target.blur = source.blur; target.shadow = source.shadow; target.shadowBlur = source.shadowBlur; target.shadowOffsetX = source.shadowOffsetX; target.shadowOffsetY = source.shadowOffsetY; target.shadowColor = source.shadowColor; target.shadowOpacity = source.shadowOpacity;
  if (target.kind === 'text' && source.kind === 'text') {
    target.fontFamily = source.fontFamily; target.fontSize = source.fontSize; target.fontWeight = source.fontWeight;
    target.fontStyle = source.fontStyle; target.underline = source.underline; target.letterSpacing = source.letterSpacing;
    target.lineHeight = source.lineHeight; target.textAlign = source.textAlign; target.color = structuredClone(source.color);
    target.height = textLayerHeight(target);
  }
  else if (target.kind === 'image' && source.kind === 'image') {
    target.imageFit = source.imageFit; target.cornerRadius = source.cornerRadius;
    target.maskShape = source.maskShape; target.blendMode = source.blendMode;
    target.chromaKey = source.chromaKey ? structuredClone(source.chromaKey) : null;
    target.adjustments = source.adjustments ? structuredClone(source.adjustments) : null;
  }
  else if (target.kind === 'path' && source.kind === 'path') { target.stroke = structuredClone(source.stroke); target.strokeWidth = source.strokeWidth; target.strokeStyle = source.strokeStyle; }
  else if (EditorModel.isShapeLayer(target) && EditorModel.isShapeLayer(source)) { target.fill = structuredClone(source.fill); target.stroke = source.stroke ? structuredClone(source.stroke) : null; target.strokeWidth = source.strokeWidth; target.strokeStyle = source.strokeStyle; target.cornerRadius = source.cornerRadius; }
}
function pasteStyleToSelection(): void {
  if (!clipboardStyle) { showToast('还没有复制样式。先选中一个对象，用「复制样式」。'); return; }
  const targets = getSelectedLayers(); if (!targets.length) return; history.record(snapshotForHistory());
  for (const target of targets) applyCopiedStyle(target, clipboardStyle);
  renderEditorView(); scheduleAutosave(); showToast('已把样式粘贴到 ' + targets.length + ' 个对象。');
}
function setDocumentSize(widthValue: number, heightValue: number): void {
  const width = EditorModel.clampArtboardSize(widthValue); const height = EditorModel.clampArtboardSize(heightValue);
  if (width === state.document.width && height === state.document.height) { renderInspector(); return; }
  history.record(snapshotForHistory());
  state.document.width = width; state.document.height = height;
  canvasView = null;
  renderEditorView(); scheduleAutosave();
  showToast('画板尺寸：' + width + ' × ' + height + 'px。');
}

function applyDocumentSizeFromInputs(): void {
  const width = Number((document.getElementById('docWidthInput') as HTMLInputElement).value);
  const height = Number((document.getElementById('docHeightInput') as HTMLInputElement).value);
  setDocumentSize(Number.isFinite(width) ? width : state.document.width, Number.isFinite(height) ? height : state.document.height);
}

function resetDocumentDraft(): void {
  history.record(snapshotForHistory());
  state.document = EditorModel.createEmptyDocument();
  clearSelection(); activeTool = 'select'; canvasDrag = null; canvasView = null;
  discardTextEditing();
  renderEditorView(); scheduleAutosave();
  showToast('画板草稿已重置。', '撤销', performUndo);
}

function safeExportSegment(name: string): string {
  return name.trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || 'page';
}

async function exportDocAsPng(doc: ArtDocument, pageName: string, scale: 1 | 2): Promise<boolean> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(doc.width * scale); canvas.height = Math.round(doc.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.save(); ctx.scale(scale, scale); paintArtwork(ctx, doc, getCanvasTokens(), getLoadedImage, { exportMode: true }); ctx.restore();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `m3e-${safeExportSegment(pageName)}-${doc.width}x${doc.height}-${scale}x.png`;
  document.body.append(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 2500);
  return true;
}

async function exportCurrentPng(scale: 1 | 2): Promise<void> {
  await ensureDocumentImagesLoaded();
  syncActivePageDocument();
  const activePage = state.pages?.find((p) => p.id === state.currentPageId);
  const ok = await exportDocAsPng(state.document, activePage?.name ?? '画板', scale);
  if (!ok) { showToast('导出失败：浏览器没有生成 PNG。'); return; }
  showToast('已导出 PNG · ' + state.document.width * scale + ' × ' + state.document.height * scale + 'px。');
}

async function exportAllPagesPng(scale: 1 | 2): Promise<void> {
  syncActivePageDocument();
  const pages = state.pages ?? [{ id: 'page-1', name: '画板 1', document: state.document }];
  const allIds = [...new Set(pages.flatMap((p) => p.document.layers.filter((l): l is ImageLayer => l.kind === 'image').map((l) => l.sourceId).filter(Boolean)))];
  await Promise.all(allIds.map((id) => ensureImageLoaded(id)));
  let count = 0;
  for (const page of pages) {
    const ok = await exportDocAsPng(page.document, page.name, scale);
    if (ok) count += 1;
    await new Promise((r) => window.setTimeout(r, 180));
  }
  showToast(`已导出全部 ${count} 页 PNG（${scale}×）。`);
}

function beginTextEdit(layerId: string | null): void {
  if (!layerId || currentView !== 'editor') return;
  const target = EditorModel.getLayer(state.document, layerId);
  if (!target || target.kind !== 'text') return;
  if (textEditing) commitTextEditing();
  if (!canvasView) enterEditorView();
  if (!canvasView) return;
  setSelection([layerId]);
  textEditing = { layerId, startDoc: EditorModel.cloneDocument(state.document), originalText: target.text };
  renderEditorView();
  const textarea = $('textEditor') as HTMLTextAreaElement;
  const rect = layerScreenRect(target, canvasView);
  textarea.hidden = false; textarea.value = target.text;
  textarea.style.left = rect.x + 'px'; textarea.style.top = rect.y + 'px';
  textarea.style.width = Math.max(24, rect.width) + 'px'; textarea.style.height = Math.max(24, rect.height) + 'px';
  textarea.style.fontFamily = '"' + target.fontFamily + '", "Noto Sans SC", "Microsoft YaHei", sans-serif';
  textarea.style.fontSize = Math.max(8, target.fontSize * canvasView.scale) + 'px';
  textarea.style.fontWeight = String(target.fontWeight);
  textarea.style.lineHeight = Math.max(8, target.fontSize * target.lineHeight * canvasView.scale) + 'px';
  textarea.style.textAlign = target.textAlign;
  textarea.style.color = paintHex(target.color, getCanvasTokens());
  renderEditorCanvasNow();
  textarea.focus(); textarea.select();
}

function discardTextEditing(): void {
  textEditing = null;
  const textarea = document.getElementById('textEditor') as HTMLTextAreaElement | null;
  if (textarea) { textarea.hidden = true; textarea.value = ''; }
}

function onTextEditorInput(): void {
  if (!textEditing || !canvasView) return;
  const layer = EditorModel.getLayer(state.document, textEditing.layerId);
  if (!layer || layer.kind !== 'text') return;
  const textarea = $('textEditor') as HTMLTextAreaElement;
  layer.text = textarea.value;
  layer.height = textLayerHeight(layer);
  textarea.style.height = Math.max(24, layer.height * canvasView.scale) + 'px';
  syncSelectedGeometryFields(); renderEditorCanvasNow(); scheduleAutosave(700);
}

function commitTextEditing(cancel = false): void {
  if (!textEditing) return;
  const editing = textEditing;
  const layer = EditorModel.getLayer(state.document, editing.layerId);
  if (cancel) {
    state.document = EditorModel.cloneDocument(editing.startDoc);
  } else if (layer && layer.kind === 'text' && layer.text !== editing.originalText) {
    history.record({ document: EditorModel.cloneDocument(editing.startDoc), currentThemeId: state.currentThemeId });
  }
  discardTextEditing();
  if (selectedLayerId && !EditorModel.getLayer(state.document, selectedLayerId)) clearSelection();
  renderEditorView(); scheduleAutosave(350);
}

function getCanvasPoint(event: { clientX: number; clientY: number }): { sx: number; sy: number; x: number; y: number } {
  const canvas = $('designCanvas'); const rect = canvas.getBoundingClientRect();
  const view = canvasView ?? { scale: 1, offsetX: 0, offsetY: 0, fit: false };
  const sx = event.clientX - rect.left; const sy = event.clientY - rect.top;
  return { sx, sy, x: (sx - view.offsetX) / view.scale, y: (sy - view.offsetY) / view.scale };
}

function imageAspectFor(layer: ImageLayer): number {
  const source = state.sources.find((item) => item.id === layer.sourceId);
  if (source && source.width > 0 && source.height > 0) return (source.width * (layer.crop?.width ?? 1)) / (source.height * (layer.crop?.height ?? 1));
  return layer.width / Math.max(1, layer.height);
}
function captureCanvasPointer(pointerId: number): void {
  const canvas = $('designCanvas') as HTMLCanvasElement & { setPointerCapture?: (id: number) => void };
  try { canvas.setPointerCapture?.(pointerId); } catch { /* pointer capture is optional */ }
}

function releaseCanvasPointer(pointerId: number): void {
  const canvas = $('designCanvas') as HTMLCanvasElement & { releasePointerCapture?: (id: number) => void };
  try { canvas.releasePointerCapture?.(pointerId); } catch { /* ignore */ }
}

function startPanDrag(event: PointerEvent): void {
  if (!canvasView) return;
  canvasDrag = { mode: 'pan', pointerId: event.pointerId, startClientX: event.clientX, startClientY: event.clientY, startDocX: 0, startDocY: 0, startOffsetX: canvasView.offsetX, startOffsetY: canvasView.offsetY, wasFit: canvasView.fit };
  captureCanvasPointer(event.pointerId);
}

function pathAbsolutePoints(layer: Layer): Array<{ x: number; y: number }> {
  if (layer.kind !== 'path') return []; return layer.points.map((p) => ({ x: layer.x + p.x * layer.width, y: layer.y + p.y * layer.height }));
}
function insertPathNodeAfter(layer: Layer, index: number, t: number): void {
  if (layer.kind !== 'path' || layer.locked || !layer.visible) return; const points = pathAbsolutePoints(layer); const a = points[index], b = points[index + 1]; if (!a || !b) return;
  history.record(snapshotForHistory()); points.splice(index + 1, 0, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); EditorModel.setPathLayerPoints(layer, points); activePathNodeIndex = index + 1; renderEditorView(); scheduleAutosave(); showToast('已在线段上添加节点。', '撤销', performUndo);
}
function deletePathNodeAt(index: number): void {
  const layer = EditorModel.getLayer(state.document, selectedLayerId); if (!layer || layer.kind !== 'path' || layer.locked) return;
  if (layer.points.length <= 2) { showToast('路径至少保留 2 个节点。'); return; }
  if (!Number.isInteger(index) || index < 0 || index >= layer.points.length) return; const points = pathAbsolutePoints(layer); history.record(snapshotForHistory()); points.splice(index, 1); EditorModel.setPathLayerPoints(layer, points); activePathNodeIndex = null; renderEditorView(); scheduleAutosave(); showToast('已删除节点。', '撤销', performUndo);
}
function onCanvasPointerDown(event: PointerEvent): void {
  if (currentView !== 'editor' || !canvasView) return;
  if (event.button !== 0 && event.button !== 1) return;
  (document.getElementById('canvasViewport') as HTMLElement | null)?.focus({ preventScroll: true });
  if (textEditing) commitTextEditing();
  if (!canvasView) return;
  if (event.button === 1 || spaceHeld) { event.preventDefault(); startPanDrag(event); return; }
  const point = getCanvasPoint(event);
  if (activeTool === 'eyedropper') {
    event.preventDefault();
    const hitPad = canvasView ? Math.max(0, 6 / canvasView.scale) : 0;
    const hit = EditorModel.hitTest(state.document, point.x, point.y, hitPad);
    const target = (eyedropperLayerId ? EditorModel.getLayer(state.document, eyedropperLayerId) : null) ?? (hit?.kind === 'image' ? hit : null);
    if (!target || target.kind !== 'image') {
      showToast('请点在图片上以吸取抠像颜色。');
      return;
    }
    const img = getLoadedImage(target.sourceId);
    if (!img) { showToast('图片还在加载中，请稍后再试。'); return; }
    const crop = target.crop ?? { x: 0, y: 0, width: 1, height: 1 };
    const lx = edClamp((point.x - target.x) / Math.max(1, target.width), 0, 1);
    const ly = edClamp((point.y - target.y) / Math.max(1, target.height), 0, 1);
    const sampled = sampleImagePixelHex(img, crop.x + lx * crop.width, crop.y + ly * crop.height);
    if (!sampled) { showToast('点到了透明区域，请点在背景像素上。'); return; }
    history.record(snapshotForHistory());
    target.chromaKey = { ...(target.chromaKey ?? DEFAULT_CHROMA_KEY), enabled: true, color: sampled };
    setSelection([target.id]);
    setActiveTool('select');
    renderEditorView();
    scheduleAutosave();
    showToast(`已吸取抠像颜色 ${sampled} 并启用色度抠像。`, '撤销', performUndo);
    return;
  }
  if (activeTool === 'text') { event.preventDefault(); addTextAtDoc(point.x, point.y); return; }
  if (activeTool === 'draw') {
    event.preventDefault();
    const beforeDoc = EditorModel.cloneDocument(state.document); const beforeSelectedId = selectedLayerId;
    const layer = EditorModel.makePathLayer(state.document, [{ x: point.x, y: point.y }], brushWidth);
    layer.stroke = structuredClone(brushPaint);
    layer.strokeStyle = brushStyle;
    history.record(snapshotForHistory()); state.document.layers.push(layer); setSelection([layer.id]);
    renderEditorView();
    canvasDrag = { mode: 'draw', pointerId: event.pointerId, layerId: layer.id, startClientX: event.clientX, startClientY: event.clientY, startDocX: point.x, startDocY: point.y, startLayer: { x: layer.x, y: layer.y, width: layer.width, height: layer.height }, beforeDoc, beforeThemeId: state.currentThemeId, recorded: true, beforeSelectedId, pathPoints: [{ x: point.x, y: point.y }] };
    captureCanvasPointer(event.pointerId); return;
  }
  if (activeTool === 'rect' || activeTool === 'ellipse') {
    event.preventDefault();
    const layer = EditorModel.makeShapeLayer(state.document, activeTool, point.x, point.y, 1, 1);
    const beforeDoc = EditorModel.cloneDocument(state.document);
    const beforeSelectedId = selectedLayerId;
    history.record(snapshotForHistory());
    state.document.layers.push(layer); setSelection([layer.id]);
    renderEditorView();
    canvasDrag = { mode: 'shape-create', pointerId: event.pointerId, layerId: layer.id, shapeKind: activeTool, startClientX: event.clientX, startClientY: event.clientY, startDocX: point.x, startDocY: point.y, startLayer: { x: point.x, y: point.y, width: 1, height: 1 }, recorded: true, beforeDoc, beforeThemeId: state.currentThemeId, beforeSelectedId };
    captureCanvasPointer(event.pointerId);
    return;
  }
  if (activeTool === 'image') return;
  if (activeTool === 'select' && !selectedLayerId) {
    const frameHandle = hitFrameResizeHandle(state.document, canvasView, point.sx, point.sy);
    if (frameHandle) {
      event.preventDefault();
      const viewBefore = { ...canvasView };
      canvasDrag = { mode: 'frame-resize', pointerId: event.pointerId, handle: frameHandle, startClientX: event.clientX, startClientY: event.clientY, startDocX: point.x, startDocY: point.y, startLayer: { x: 0, y: 0, width: state.document.width, height: state.document.height }, beforeDoc: EditorModel.cloneDocument(state.document), beforeThemeId: state.currentThemeId, recorded: false, viewBefore };
      canvasView = { ...canvasView, fit: false };
      captureCanvasPointer(event.pointerId);
      return;
    }
  }
  if (activeTool === 'select' && getSelectedIds().length > 1) {
    const gb = getSelectionWorldBounds();
    if (gb) {
      const dummy = { x: gb.x, y: gb.y, width: gb.width, height: gb.height, rotation: 0 } as unknown as Layer;
      if (hitRotateHandle(dummy, canvasView, point.sx, point.sy)) {
        event.preventDefault(); const centerX = gb.x + gb.width / 2, centerY = gb.y + gb.height / 2;
        canvasDrag = { mode: 'group-rotate', pointerId: event.pointerId, groupBounds: gb, groupStartPointerAngle: Math.atan2(point.y - centerY, point.x - centerX), startClientX: event.clientX, startClientY: event.clientY, startDocX: point.x, startDocY: point.y, beforeDoc: EditorModel.cloneDocument(state.document), beforeThemeId: state.currentThemeId, recorded: false };
        captureCanvasPointer(event.pointerId); return;
      }
      const handle = hitResizeHandle(dummy, canvasView, point.sx, point.sy);
      if (handle) { canvasDrag = { mode: 'group-resize', pointerId: event.pointerId, handle, groupBounds: gb, startClientX: event.clientX, startClientY: event.clientY, startDocX: point.x, startDocY: point.y, beforeDoc: EditorModel.cloneDocument(state.document), beforeThemeId: state.currentThemeId, recorded: false }; captureCanvasPointer(event.pointerId); event.preventDefault(); return; }
    }
  }

  const selected = EditorModel.getLayer(state.document, selectedLayerId);
  if (selected && selected.visible && !selected.locked && !extraSelectedIds.length) {
    if (selected.kind === 'path' && event.altKey) {
      const nodeIndex = hitPathNode(selected, canvasView, point.sx, point.sy);
      if (nodeIndex !== null) { event.preventDefault(); deletePathNodeAt(nodeIndex); return; }
    }
    if (selected.kind === 'path' && selected.pathKind !== 'freehand') {
      const nodeIndex = hitPathNode(selected, canvasView, point.sx, point.sy);
      if (nodeIndex !== null) {
        activePathNodeIndex = nodeIndex;
        const nodePathPoints = selected.points.map((p) => ({ x: selected.x + p.x * selected.width, y: selected.y + p.y * selected.height }));
        canvasDrag = { mode: 'node', pointerId: event.pointerId, layerId: selected.id, nodeIndex, nodePathPoints, startClientX: event.clientX, startClientY: event.clientY, startDocX: point.x, startDocY: point.y, startLayer: { x: selected.x, y: selected.y, width: selected.width, height: selected.height }, beforeDoc: EditorModel.cloneDocument(state.document), beforeThemeId: state.currentThemeId, recorded: false };
        captureCanvasPointer(event.pointerId); event.preventDefault(); return;
      }
    }
    if (hitRotateHandle(selected, canvasView, point.sx, point.sy)) {
      event.preventDefault();
      canvasDrag = { mode: 'rotate', pointerId: event.pointerId, layerId: selected.id, startClientX: event.clientX, startClientY: event.clientY, startDocX: point.x, startDocY: point.y, startLayer: { x: selected.x, y: selected.y, width: selected.width, height: selected.height }, beforeDoc: EditorModel.cloneDocument(state.document), beforeThemeId: state.currentThemeId, recorded: false, startRotation: EditorModel.layerRotation(selected) };
      captureCanvasPointer(event.pointerId);
      return;
    }
    const handle = hitResizeHandle(selected, canvasView, point.sx, point.sy);
    if (handle) {
      canvasDrag = { mode: 'resize', pointerId: event.pointerId, layerId: selected.id, handle, startClientX: event.clientX, startClientY: event.clientY, startDocX: point.x, startDocY: point.y, startLayer: { x: selected.x, y: selected.y, width: selected.width, height: selected.height }, beforeDoc: EditorModel.cloneDocument(state.document), beforeThemeId: state.currentThemeId, recorded: false, aspect: selected.kind === 'image' ? imageAspectFor(selected) : undefined };
      captureCanvasPointer(event.pointerId); event.preventDefault(); return;
    }
  }
  if (selected && selected.visible && !selected.locked && selected.kind === 'path' && !extraSelectedIds.length) {
    const nodeIndex = hitPathNode(selected, canvasView, point.sx, point.sy);
    if (nodeIndex !== null) {
      activePathNodeIndex = nodeIndex;
      const nodePathPoints = selected.points.map((p) => ({ x: selected.x + p.x * selected.width, y: selected.y + p.y * selected.height }));
      canvasDrag = { mode: 'node', pointerId: event.pointerId, layerId: selected.id, nodeIndex, nodePathPoints, startClientX: event.clientX, startClientY: event.clientY, startDocX: point.x, startDocY: point.y, startLayer: { x: selected.x, y: selected.y, width: selected.width, height: selected.height }, beforeDoc: EditorModel.cloneDocument(state.document), beforeThemeId: state.currentThemeId, recorded: false };
      captureCanvasPointer(event.pointerId); event.preventDefault(); return;
    }
  }
  const hit = EditorModel.hitTest(state.document, point.x, point.y, canvasView ? Math.max(0, 6 / canvasView.scale) : 0);
  if (hit) {
    const beforeDoc = EditorModel.cloneDocument(state.document);
    const activeIds = getSelectedIds();
    const clickedDeepGroup = Boolean(hit.groupId && (event.ctrlKey || event.metaKey));
    if (clickedDeepGroup) deepSelectedGroupId = hit.groupId ?? null;
    const isolatedHit = Boolean(hit.groupId && deepSelectedGroupId === hit.groupId);
    const hitIds = (clickedDeepGroup || isolatedHit) ? [hit.id] : layerSelectionIds(hit.id);
    if (event.shiftKey) {
      const allAlready = hitIds.every((id) => activeIds.includes(id));
      const next = allAlready ? activeIds.filter((id) => !hitIds.includes(id)) : [...activeIds, ...hitIds];
      setSelection(next); renderEditorView(); return;
    }
    const keepMulti = !isolatedHit && activeIds.length > 1 && activeIds.includes(hit.id);
    const recorded = false;
    if (!keepMulti) {
      // Never auto-raise a clicked layer: preserve explicit z-order like Canva/Figma.
      setSelection(hitIds); renderEditorView();
    } else {
      setSelection([hit.id, ...activeIds.filter((id) => id !== hit.id)]); renderEditorView();
    }
    const groupStarts = getSelectedIds().map((id) => { const layer = EditorModel.getLayer(state.document, id); return layer ? { id, x: layer.x, y: layer.y } : null; }).filter((item): item is { id: string; x: number; y: number } => Boolean(item));
    const startSelectionBounds = getSelectionWorldBounds() ?? undefined;
    canvasDrag = { mode: 'move', pointerId: event.pointerId, layerId: hit.id, startClientX: event.clientX, startClientY: event.clientY, startDocX: point.x, startDocY: point.y, startLayer: { x: hit.x, y: hit.y, width: hit.width, height: hit.height }, groupStarts, startSelectionBounds, beforeDoc, beforeThemeId: state.currentThemeId, recorded };
    captureCanvasPointer(event.pointerId);
  } else {
    // Empty-canvas drag starts a marquee. A tiny click clears the selection on pointerup.
    canvasDrag = { mode: 'marquee', pointerId: event.pointerId, startClientX: event.clientX, startClientY: event.clientY, startDocX: point.x, startDocY: point.y };
    marqueeRect = { x: point.x, y: point.y, width: 0, height: 0 };
    captureCanvasPointer(event.pointerId); event.preventDefault();
  }
}

function cursorForHandle(handle: ResizeHandle, rotationRad: number): string {
  const baseAngles: Record<ResizeHandle, number> = {
    e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315,
  };
  const deg = ((baseAngles[handle] + (rotationRad * 180) / Math.PI) % 180 + 180) % 180;
  if (deg < 22.5 || deg >= 157.5) return 'ew-resize';
  if (deg < 67.5) return 'nwse-resize';
  if (deg < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

function setCanvasCursor(cursor: string): void {
  const canvas = document.getElementById('designCanvas') as HTMLCanvasElement | null;
  if (canvas && canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
}

function updateCanvasCursor(event?: PointerEvent): void {
  if (currentView !== 'editor') return;
  if (spaceHeld) { setCanvasCursor(canvasDrag?.mode === 'pan' ? 'grabbing' : 'grab'); return; }
  if (canvasDrag) {
    if (canvasDrag.mode === 'pan' || canvasDrag.mode === 'move' || canvasDrag.mode === 'rotate' || canvasDrag.mode === 'group-rotate' || canvasDrag.mode === 'node') {
      setCanvasCursor('grabbing');
    } else if (canvasDrag.mode === 'resize' && canvasDrag.handle) {
      const layer = EditorModel.getLayer(state.document, canvasDrag.layerId ?? null);
      setCanvasCursor(cursorForHandle(canvasDrag.handle, layer ? EditorModel.layerRotation(layer) : 0));
    } else if ((canvasDrag.mode === 'frame-resize' || canvasDrag.mode === 'group-resize') && canvasDrag.handle) {
      setCanvasCursor(cursorForHandle(canvasDrag.handle, 0));
    } else if (canvasDrag.mode === 'draw' || canvasDrag.mode === 'shape-create') {
      setCanvasCursor('crosshair');
    } else {
      setCanvasCursor('default');
    }
    return;
  }
  if (activeTool === 'text') { setCanvasCursor('text'); return; }
  if (activeTool === 'draw' || activeTool === 'eyedropper') { setCanvasCursor('crosshair'); return; }
  if (!event || !canvasView) { setCanvasCursor('default'); return; }
  const point = getCanvasPoint(event);
  if (getSelectedIds().length > 1) {
    const gb = getSelectionWorldBounds();
    if (gb) {
      const dummy = { x: gb.x, y: gb.y, width: gb.width, height: gb.height, rotation: 0 } as unknown as Layer;
      if (hitRotateHandle(dummy, canvasView, point.sx, point.sy)) { setCanvasCursor('grab'); return; }
      const gh = hitResizeHandle(dummy, canvasView, point.sx, point.sy);
      if (gh) { setCanvasCursor(cursorForHandle(gh, 0)); return; }
    }
  }
  const selected = EditorModel.getLayer(state.document, selectedLayerId);
  if (selected && selected.visible && !selected.locked && !extraSelectedIds.length) {
    if (selected.kind === 'path' && hitPathNode(selected, canvasView, point.sx, point.sy) !== null) {
      setCanvasCursor('pointer'); return;
    }
    if (hitRotateHandle(selected, canvasView, point.sx, point.sy)) { setCanvasCursor('grab'); return; }
    const rh = hitResizeHandle(selected, canvasView, point.sx, point.sy);
    if (rh) { setCanvasCursor(cursorForHandle(rh, EditorModel.layerRotation(selected))); return; }
  }
  if (!selectedLayerId) {
    const fh = hitFrameResizeHandle(state.document, canvasView, point.sx, point.sy);
    if (fh) { setCanvasCursor(cursorForHandle(fh, 0)); return; }
  }
  const hoverPad = Math.max(0, 6 / canvasView.scale);
  const hit = EditorModel.hitTest(state.document, point.x, point.y, hoverPad);
  setCanvasCursor(hit ? 'move' : 'default');
}

function onCanvasPointerMove(event: PointerEvent): void {
  if (!canvasDrag || canvasDrag.pointerId !== event.pointerId) {
    if (currentView === 'editor' && canvasView && !textEditing) {
      updateCanvasCursor(event);
      if (activeTool === 'select') {
        const hoverPoint = getCanvasPoint(event); const hover = EditorModel.hitTest(state.document, hoverPoint.x, hoverPoint.y, Math.max(0, 6 / canvasView.scale)); const next = hover?.id ?? null;
        if (next !== hoveredLayerId) { hoveredLayerId = next; renderEditorCanvasNow(); }
      }
    }
    return;
  }
  updateCanvasCursor(event);
  const drag = canvasDrag; event.preventDefault();
  if (drag.mode === 'pan' && canvasView) {
    canvasView = { ...canvasView, offsetX: (drag.startOffsetX ?? canvasView.offsetX) + (event.clientX - drag.startClientX), offsetY: (drag.startOffsetY ?? canvasView.offsetY) + (event.clientY - drag.startClientY), fit: false };
    renderEditorCanvasNow(); return;
  }
  const point = getCanvasPoint(event);
  if (drag.mode === 'frame-resize' && drag.handle && drag.startLayer) {
    const dx = point.x - drag.startDocX; const dy = point.y - drag.startDocY;
    if (!drag.recorded) {
      const moved = drag.handle === 'e' ? Math.abs(dx) >= 0.4 : drag.handle === 's' ? Math.abs(dy) >= 0.4 : Math.hypot(dx, dy) >= 0.4;
      if (!moved) return;
      history.record({ document: drag.beforeDoc!, currentThemeId: drag.beforeThemeId ?? null }); drag.recorded = true; syncEditorUndoRedo();
    }
    const bounds = EditorModel.resizeBounds(drag.startLayer, drag.handle, dx, dy, 16);
    state.document.width = EditorModel.clampArtboardSize(bounds.width);
    state.document.height = EditorModel.clampArtboardSize(bounds.height);
    syncDocumentLabels(); renderInspector(); renderEditorCanvasNow();
    return;
  }
  if (drag.mode === 'marquee') { const x = Math.min(drag.startDocX, point.x), y = Math.min(drag.startDocY, point.y); marqueeRect = { x, y, width: Math.abs(point.x - drag.startDocX), height: Math.abs(point.y - drag.startDocY) }; renderEditorCanvasNow(); return; }
  if (drag.mode === 'group-resize' && drag.handle && drag.groupBounds && drag.beforeDoc) {
    const dx = point.x - drag.startDocX, dy = point.y - drag.startDocY;
    if (!drag.recorded) { if (Math.abs(dx) < .2 && Math.abs(dy) < .2) return; history.record({ document: drag.beforeDoc, currentThemeId: drag.beforeThemeId ?? null }); drag.recorded = true; syncEditorUndoRedo(); }
    const gb = drag.groupBounds; const aspect = event.shiftKey ? gb.width / gb.height : undefined; const next = EditorModel.resizeLayerBounds(gb, drag.handle, dx, dy, 0, 12, aspect, event.altKey);
    const sx = next.width / gb.width, sy = next.height / gb.height;
    for (const id of getSelectedIds()) { const base = drag.beforeDoc.layers.find((item) => item.id === id), current = EditorModel.getLayer(state.document, id); if (!base || !current) continue; const cx = base.x + base.width / 2, cy = base.y + base.height / 2; current.x = next.x + (cx - gb.x) * sx - base.width * sx / 2; current.y = next.y + (cy - gb.y) * sy - base.height * sy / 2; current.width = Math.max(1, base.width * sx); current.height = Math.max(1, base.height * sy); }
    renderEditorCanvasNow(); return;
  }
  if (drag.mode === 'group-rotate' && drag.groupBounds && drag.beforeDoc) {
    const gb = drag.groupBounds; const cx = gb.x + gb.width / 2, cy = gb.y + gb.height / 2;
    let delta = Math.atan2(point.y - cy, point.x - cx) - (drag.groupStartPointerAngle ?? 0); delta = EditorModel.normalizeRotation(delta);
    if (event.shiftKey) delta = Math.round(delta / (Math.PI / 12)) * (Math.PI / 12);
    if (!drag.recorded) { if (Math.abs(delta) < 0.004) return; history.record({ document: drag.beforeDoc, currentThemeId: drag.beforeThemeId ?? null }); drag.recorded = true; syncEditorUndoRedo(); }
    for (const id of getSelectedIds()) { const base = drag.beforeDoc.layers.find((item) => item.id === id), current = EditorModel.getLayer(state.document, id); if (!base || !current) continue; const center = EditorModel.rotatePoint(base.x + base.width / 2, base.y + base.height / 2, cx, cy, delta); current.x = center.x - base.width / 2; current.y = center.y - base.height / 2; current.rotation = EditorModel.normalizeRotation(EditorModel.layerRotation(base) + delta); }
    renderEditorCanvasNow(); return;
  }
  const layer = drag.layerId ? EditorModel.getLayer(state.document, drag.layerId) : null;
  if (!layer || !drag.startLayer) return;
  const dx = point.x - drag.startDocX; const dy = point.y - drag.startDocY;
  if (drag.mode === 'node' && layer.kind === 'path' && drag.nodeIndex !== undefined && drag.nodePathPoints) {
    if (!drag.recorded) { if (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.2) return; history.record({ document: drag.beforeDoc!, currentThemeId: drag.beforeThemeId ?? null }); drag.recorded = true; syncEditorUndoRedo(); }
    drag.nodePathPoints[drag.nodeIndex] = { x: point.x, y: point.y };
    EditorModel.setPathLayerPoints(layer, drag.nodePathPoints);
    syncSelectedGeometryFields(); renderEditorCanvasNow(); return;
  }
  if (drag.mode === 'draw' && layer?.kind === 'path' && drag.pathPoints) {
    const last = drag.pathPoints[drag.pathPoints.length - 1];
    if (Math.hypot(point.x - last.x, point.y - last.y) < 0.8) return;
    drag.pathPoints.push({ x: point.x, y: point.y });
    EditorModel.setPathLayerPoints(layer, drag.pathPoints);
    syncSelectedGeometryFields(); renderEditorCanvasNow();
    return;
  }
  if (drag.mode === 'rotate') {
    const centerX = layer.x + layer.width / 2, centerY = layer.y + layer.height / 2;
    let angle = Math.atan2(point.y - centerY, point.x - centerX) + Math.PI / 2;
    if (event.shiftKey) angle = Math.round(angle / (Math.PI / 12)) * (Math.PI / 12);
    angle = EditorModel.normalizeRotation(angle);
    if (!drag.recorded) {
      const before = drag.startRotation ?? 0; const diff = Math.abs(EditorModel.normalizeRotation(angle - before));
      if (diff < 0.004) return;
      history.record({ document: drag.beforeDoc!, currentThemeId: drag.beforeThemeId ?? null }); drag.recorded = true; syncEditorUndoRedo();
    }
    layer.rotation = angle;
    renderEditorCanvasNow();
    return;
  }
  if (drag.mode === 'move') {
    if (!drag.recorded) {
      if (Math.abs(dx) < 0.4 && Math.abs(dy) < 0.4) return;
      history.record({ document: drag.beforeDoc!, currentThemeId: drag.beforeThemeId ?? null }); drag.recorded = true; syncEditorUndoRedo();
    }
    let moveDx = dx, moveDy = dy;
    if (!event.altKey && drag.startSelectionBounds && canvasView) {
      const movedBounds = { ...drag.startSelectionBounds, x: drag.startSelectionBounds.x + dx, y: drag.startSelectionBounds.y + dy };
      const selected = new Set(getSelectedIds());
      const targets = state.document.layers.filter((item) => item.visible && !selected.has(item.id)).map((item) => EditorModel.layerWorldBounds(item));
      const snapThreshold = 8 / canvasView.scale;
      const snap = EditorModel.findSnapAdjustment(movedBounds, targets, state.document.width, state.document.height, snapThreshold);
      let snapDx = snap.dx, snapDy = snap.dy; const guide: { x?: number; y?: number; gaps?: Array<{ axis: 'x' | 'y'; start: number; end: number; at: number }> } = { ...(snap.guideX !== undefined ? { x: snap.guideX } : {}), ...(snap.guideY !== undefined ? { y: snap.guideY } : {}) };
      if (snap.guideX === undefined || snap.guideY === undefined) { const spacing = EditorModel.findSpacingAdjustment(movedBounds, targets, snapThreshold); const useX = snap.guideX === undefined && spacing.dx !== 0; const useY = snap.guideY === undefined && spacing.dy !== 0; if (useX) { snapDx = spacing.dx; delete guide.x; } if (useY) { snapDy = spacing.dy; delete guide.y; } const chosen = spacing.gaps.filter((gap) => gap.axis === 'x' ? useX : useY); if (chosen.length) guide.gaps = chosen; }
      if (snapDx || snapDy || guide.gaps?.length) { moveDx += snapDx; moveDy += snapDy; snapGuides = guide; } else snapGuides = null;
    } else snapGuides = null;
    if (drag.groupStarts && drag.groupStarts.length > 1) {
      for (const startItem of drag.groupStarts) { const item = EditorModel.getLayer(state.document, startItem.id); if (item) { item.x = startItem.x + Math.round(moveDx); item.y = startItem.y + Math.round(moveDy); } }
    } else { layer.x = drag.startLayer.x + Math.round(moveDx); layer.y = drag.startLayer.y + Math.round(moveDy); }
    syncSelectedGeometryFields(); renderEditorCanvasNow(); return;
  }
  if (drag.mode === 'resize' && drag.handle) {
    if (!drag.recorded) {
      if (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.2) return;
      history.record({ document: drag.beforeDoc!, currentThemeId: drag.beforeThemeId ?? null }); drag.recorded = true; syncEditorUndoRedo();
    }
    const aspect = layer.kind === 'image' ? (event.shiftKey ? undefined : drag.aspect) : (event.shiftKey ? drag.startLayer.width / drag.startLayer.height : undefined);
    const bounds = EditorModel.resizeLayerBounds(drag.startLayer, drag.handle, dx, dy, EditorModel.layerRotation(layer), 12, aspect, event.altKey);
    layer.x = bounds.x; layer.y = bounds.y; layer.width = bounds.width; layer.height = bounds.height;
    if (layer.kind === 'text') layer.height = textLayerHeight(layer);
    syncSelectedGeometryFields(); renderEditorCanvasNow(); return;
  }
  if (drag.mode === 'shape-create') {
    layer.x = Math.round(Math.min(drag.startDocX, point.x)); layer.y = Math.round(Math.min(drag.startDocY, point.y));
    layer.width = Math.max(1, Math.round(Math.abs(point.x - drag.startDocX))); layer.height = Math.max(1, Math.round(Math.abs(point.y - drag.startDocY)));
    syncSelectedGeometryFields(); renderEditorCanvasNow();
  }
}

function cancelCanvasDrag(): void {
  const drag = canvasDrag; if (!drag) return;
  snapGuides = null; marqueeRect = null;
  canvasDrag = null; releaseCanvasPointer(drag.pointerId);
  if (drag.mode === 'pan') {
    if (canvasView) canvasView = { ...canvasView, offsetX: drag.startOffsetX ?? canvasView.offsetX, offsetY: drag.startOffsetY ?? canvasView.offsetY, fit: drag.wasFit ?? false };
    renderEditorCanvasNow(); return;
  }
  if (drag.mode === 'frame-resize') {
    if (drag.recorded) { state.document = drag.beforeDoc!; history.discardLastRecord(); }
    if (drag.viewBefore) canvasView = drag.viewBefore;
    renderEditorView();
    return;
  }
  if (drag.mode === 'marquee') { marqueeRect = null; renderEditorCanvasNow(); return; }
  if (drag.beforeDoc && (drag.mode === 'shape-create' || drag.recorded)) {
    state.document = drag.beforeDoc;
    history.discardLastRecord();
    if (drag.mode === 'shape-create' || drag.mode === 'draw') { setSelection(drag.beforeSelectedId ? [drag.beforeSelectedId] : []); activeTool = 'select'; }
  }
  renderEditorView();
}
function finishCanvasDrag(event?: PointerEvent): void {
  if (!canvasDrag) return;
  snapGuides = null;
  const drag = canvasDrag; canvasDrag = null;
  releaseCanvasPointer(drag.pointerId);
  if (drag.mode === 'pan') return;
  if (drag.mode === 'frame-resize') {
    if (drag.recorded) scheduleAutosave();
    else if (drag.viewBefore) canvasView = drag.viewBefore;
    renderEditorView();
    return;
  }
  if (drag.mode === 'marquee') {
    const area = marqueeRect; marqueeRect = null;
    if (area && (area.width >= 3 || area.height >= 3)) {
      const ids = state.document.layers.filter((item) => item.visible && !item.locked && EditorModel.boundsOverlap(EditorModel.layerWorldBounds(item), area)).map((item) => item.id);
      setSelection(ids);
    } else clearSelection();
    if (event) event.preventDefault(); renderEditorView(); return;
  }
  const layer = drag.layerId ? EditorModel.getLayer(state.document, drag.layerId) : null;
  if (drag.mode === 'draw') {
    if (!layer || (drag.pathPoints?.length ?? 0) < 2) { state.document = drag.beforeDoc!; history.discardLastRecord(); setSelection(drag.beforeSelectedId ? [drag.beforeSelectedId] : []); }
    else scheduleAutosave();
    activeTool = 'select';
    if (event) event.preventDefault();
    renderEditorView(); return;
  }
  if (drag.mode === 'shape-create' && layer) {
    if (layer.width < 12 || layer.height < 12) {
      const defaultWidth = Math.min(Math.max(120, Math.round(state.document.width * 0.32)), state.document.width - 32);
      const defaultHeight = layer.kind === 'ellipse' ? Math.round(defaultWidth * 0.62) : Math.min(Math.round(state.document.height * 0.22), state.document.height - 32);
      layer.width = defaultWidth; layer.height = Math.max(24, defaultHeight);
      layer.x = Math.round(edClamp(drag.startDocX, 16, Math.max(16, state.document.width - layer.width - 16)));
      layer.y = Math.round(edClamp(drag.startDocY, 16, Math.max(16, state.document.height - layer.height - 16)));
    }
    activeTool = 'select'; scheduleAutosave();
  } else if (drag.mode === 'move' || drag.mode === 'resize' || drag.mode === 'rotate' || drag.mode === 'group-resize' || drag.mode === 'group-rotate' || drag.mode === 'node') {
    if (drag.recorded) scheduleAutosave();
  }
  if (event) event.preventDefault();
  renderEditorView();
}

function onCanvasWheel(event: WheelEvent): void {
  if (currentView !== 'editor' || !canvasView) return;
  event.preventDefault();
  if (textEditing) commitTextEditing();
  if (!canvasView) return;
  const rect = $('designCanvas').getBoundingClientRect();
  setCanvasZoom(canvasView.scale * Math.exp(-event.deltaY * 0.0012), event.clientX - rect.left, event.clientY - rect.top);
}

function onCanvasDoubleClick(event: MouseEvent): void {
  if (currentView !== 'editor' || !canvasView) return;
  const point = getCanvasPoint(event); const hit = EditorModel.hitTest(state.document, point.x, point.y, Math.max(0, 6 / canvasView.scale));
  if (hit && hit.kind === 'text') { setSelection([hit.id]); renderEditorView(); beginTextEdit(hit.id); event.preventDefault(); return; }
  const selected = EditorModel.getLayer(state.document, selectedLayerId); if (!selected || selected.kind !== 'path' || extraSelectedIds.length || selected.locked || !selected.visible) return;
  if (hitPathNode(selected, canvasView, point.sx, point.sy) !== null) return;
  const segment = hitPathSegment(selected, canvasView, point.sx, point.sy); if (!segment) return; event.preventDefault(); insertPathNodeAfter(selected, segment.index, segment.t);
}
function changeSelectedLayer(mutate: (layer: Layer) => void): void {
  const layer = EditorModel.getLayer(state.document, selectedLayerId);
  if (!layer) return;
  history.record(snapshotForHistory());
  mutate(layer);
  if (layer.kind === 'text') layer.height = textLayerHeight(layer);
  scheduleAutosave(); renderEditorView();
}

function readInputNumber(id: string): number {
  return Number((document.getElementById(id) as HTMLInputElement).value);
}

function isTypingTarget(target: EventTarget | null): boolean {
  const active = document.activeElement as HTMLElement | null;
  if (active) {
    const tag = active.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'MD-OUTLINED-TEXT-FIELD' || tag === 'MD-SLIDER' || tag === 'MD-GB-SWITCH' || active.getAttribute('role') === 'slider' || active.isContentEditable) return true;
  }
  const element = target as HTMLElement | null;
  return Boolean(element?.closest?.('input, textarea, select, [contenteditable="true"], md-outlined-text-field, md-slider, md-gb-switch, [role="slider"]'));
}

function isTextEntryTarget(target: EventTarget | null): boolean {
  const active = document.activeElement as HTMLElement | null;
  if (active) {
    const tag = active.tagName;
    if (tag === 'TEXTAREA' || tag === 'MD-OUTLINED-TEXT-FIELD' || active.isContentEditable) return true;
    if (tag === 'INPUT') {
      const type = (active as HTMLInputElement).type.toLowerCase();
      return !['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset', 'image', 'number'].includes(type);
    }
  }
  const element = target as HTMLElement | null;
  return Boolean(element?.closest?.('textarea, [contenteditable="true"], md-outlined-text-field, input:not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="submit"]):not([type="reset"]):not([type="image"]):not([type="number"])'));
}

function onGlobalKeyDown(event: KeyboardEvent): void {
  if (document.querySelector('md-dialog[open]')) return;
  if (event.key === 'Escape' && !textEditing) {
    if (canvaUi?.isMenuOpen()) { canvaUi.closeContextMenu(); event.preventDefault(); return; }
    if (canvaUi?.isPopoverOpen()) { canvaUi.closePopover(); event.preventDefault(); return; }
  }
  // Space-to-pan is a canvas-level shortcut: allow it after using a select/button/number field,
  // while still letting text entry consume spaces. Design tools reserve Space for panning.
  const typingTarget = isTypingTarget(event.target);
  if (typingTarget && !(event.code === 'Space' && !isTextEntryTarget(event.target))) return;
  if (canvasDrag) { if (event.key === 'Escape') { event.preventDefault(); cancelCanvasDrag(); } return; }
  const mod = event.ctrlKey || event.metaKey;
  if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) performRedo(); else performUndo(); return; }
  if (mod && event.key.toLowerCase() === 'y') { event.preventDefault(); performRedo(); return; }
  if (currentView !== 'editor') return;
  if (mod && (event.key === '0' || event.code === 'Digit0')) { event.preventDefault(); setCanvasZoom(1); return; }
  const lowerKey = event.key.toLowerCase();
  if (mod && !event.altKey && lowerKey === 'd' && getSelectedIds().length) { event.preventDefault(); duplicateSelectedLayer(); return; }
  if (mod && event.altKey && lowerKey === 'c') { event.preventDefault(); copySelectedStyle(); return; }
  if (mod && event.altKey && lowerKey === 'v') { event.preventDefault(); pasteStyleToSelection(); return; }
  if (mod && !event.altKey && lowerKey === 'c') { event.preventDefault(); copySelectionToClipboard(); return; }
  if (mod && !event.altKey && lowerKey === 'x') { event.preventDefault(); cutSelectionToClipboard(); return; }
  if (mod && !event.altKey && lowerKey === 'v') { event.preventDefault(); void requestPasteClipboard(event.shiftKey); return; }
  if (currentView !== 'editor') return;
  if (event.code === 'Space') { event.preventDefault(); if (!spaceHeld) { spaceHeld = true; $('canvasViewport').classList.add('is-space-held'); updateCanvasCursor(); } return; }
  if (event.key === 'Escape') {
    if (canvaUi?.isMenuOpen()) { canvaUi.closeContextMenu(); event.preventDefault(); return; }
    if (canvaUi?.isPopoverOpen()) { canvaUi.closePopover(); event.preventDefault(); return; }
    if (activeTool !== 'select') { setActiveTool('select'); event.preventDefault(); }
    else if (activePathNodeIndex !== null) { activePathNodeIndex = null; renderEditorView(); event.preventDefault(); }
    else if (selectedLayerId) { clearSelection(); renderEditorView(); event.preventDefault(); }
    return;
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    const nodeLayer = EditorModel.getLayer(state.document, selectedLayerId); if (activePathNodeIndex !== null && nodeLayer?.kind === 'path' && activePathNodeIndex < nodeLayer.points.length && nodeLayer.points.length > 2) { event.preventDefault(); deletePathNodeAt(activePathNodeIndex); return; }
    if (getSelectedIds().length && deleteSelectedLayers()) event.preventDefault();
    return;
  }
  if (event.key.startsWith('Arrow') && getSelectedIds().length) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.shiftKey ? 10 : 1;
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
    if (dx || dy) { event.preventDefault(); moveSelectedBy(dx, dy); }
  }
}

function onGlobalKeyUp(event: KeyboardEvent): void {
  if (event.code === 'Space') { spaceHeld = false; $('canvasViewport').classList.remove('is-space-held'); updateCanvasCursor(); }
}

// ---- Editor navigation rail, drawers, popovers & toolbar -----------------------
$('viewLabBtn').addEventListener('click', () => setEditorView('lab'));
$('viewEditorBtn').addEventListener('click', () => setEditorView('editor'));

for (const btn of document.querySelectorAll<HTMLElement>('.rail-btn[data-drawer-tab]')) {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.drawerTab as DrawerTab;
    if (tab) setDrawerTab(tab, true);
  });
}
$('drawerCollapseBtn').addEventListener('click', () => {
  drawerCollapsed = true;
  $('canvaDrawer').classList.add('is-collapsed');
  for (const btn of document.querySelectorAll<HTMLElement>('.rail-btn')) {
    btn.classList.remove('is-active');
    btn.setAttribute('aria-pressed', 'false');
  }
  window.requestAnimationFrame(() => handleWindowResize());
});
$('drawerDarkToggle').addEventListener('click', () => {
  const current = getCurrentSnapshot();
  const base = current ? specFromSnapshot(current) : (pending ?? DEFAULT_SPEC);
  applyThemeQuick({ ...base, isDark: !getCurrentIsDark() });
});
$('openLabFromDrawerBtn').addEventListener('click', () => setEditorView('lab'));

const labColorPicker = document.getElementById('labManualColorPicker') as HTMLInputElement | null;
if (labColorPicker) {
  labColorPicker.addEventListener('input', () => {
    const hex = labColorPicker.value.toUpperCase();
    const hexInp = document.getElementById('hexInput') as HTMLInputElement | null;
    if (hexInp) hexInp.value = hex;
    const sw = document.getElementById('manualSwatch');
    if (sw) sw.style.backgroundColor = hex;
  });
}
document.getElementById('applyAndEditBtn')?.addEventListener('click', () => {
  if (pending && !isCandidateApplied()) applyPendingTheme();
  setEditorView('editor');
});

function addStyledTextPreset(text: string, fontSize: number, fontWeight: number): void {
  const doc = state.document;
  const width = Math.max(200, Math.round(doc.width * 0.68));
  const layer = EditorModel.makeTextLayer(doc, 0, 0, width, text, { fontSize, fontWeight, textAlign: 'center', fontFamily: 'Noto Sans SC' });
  layer.x = Math.round((doc.width - width) / 2);
  layer.height = textLayerHeight(layer);
  layer.y = Math.round((doc.height - layer.height) / 2);
  history.record(snapshotForHistory());
  doc.layers.push(layer);
  setSelection([layer.id]);
  activeTool = 'select';
  renderEditorView();
  scheduleAutosave();
}

function addQsoTablePreset(): void {
  const doc = state.document;
  const rows = ['To Radio', 'Date', 'Time (UTC)', 'Freq', 'Mode', 'RST', 'Power', 'QTH', 'Remarks'];
  const tableW = Math.round(Math.min(doc.width * 0.52, 720));
  const rowH = Math.max(42, Math.min(58, Math.round((doc.height * 0.62) / rows.length)));
  const tableH = rowH * rows.length;
  const x0 = Math.round(Math.max(40, Math.min(doc.width * 0.05, (doc.width - tableW) / 2)));
  const y0 = Math.round(Math.max(40, (doc.height - tableH) / 2));
  const colSplit = Math.round(x0 + tableW * 0.3);
  const gid = makeId('group');
  const created: string[] = [];

  history.record(snapshotForHistory());

  const frame = EditorModel.makeShapeLayer(doc, 'rect', x0, y0, tableW, tableH);
  frame.name = EditorModel.nextLayerName(doc, '通联表外框');
  frame.fill = { kind: 'none' };
  frame.cornerRadius = 0;
  frame.stroke = { kind: 'role', role: 'primary' };
  frame.strokeWidth = 3;
  frame.groupId = gid;
  doc.layers.push(frame);
  created.push(frame.id);

  const vLine = EditorModel.makePathLayer(doc, [{ x: colSplit, y: y0 }, { x: colSplit, y: y0 + tableH }], 2);
  vLine.name = EditorModel.nextLayerName(doc, '通联表竖线');
  vLine.pathKind = 'line';
  vLine.stroke = { kind: 'role', role: 'outline' };
  vLine.groupId = gid;
  doc.layers.push(vLine);
  created.push(vLine.id);

  rows.forEach((label, idx) => {
    const ry = y0 + idx * rowH;
    if (idx > 0) {
      const hLine = EditorModel.makePathLayer(doc, [{ x: x0, y: ry }, { x: x0 + tableW, y: ry }], 2);
      hLine.name = EditorModel.nextLayerName(doc, '通联表横线');
      hLine.pathKind = 'line';
      hLine.stroke = { kind: 'role', role: 'outline-variant' };
      hLine.groupId = gid;
      doc.layers.push(hLine);
      created.push(hLine.id);
    }
    const fontSize = Math.max(16, Math.min(22, Math.round(rowH * 0.4)));
    const text = EditorModel.makeTextLayer(doc, x0 + 16, ry + Math.round((rowH - fontSize * 1.2) / 2), Math.max(60, colSplit - x0 - 24), label, {
      fontFamily: 'JetBrains Mono',
      fontSize,
      fontWeight: 600,
      lineHeight: 1.15,
      textAlign: 'left',
      color: { kind: 'role', role: 'on-surface' },
    });
    text.name = EditorModel.nextLayerName(doc, label);
    text.height = textLayerHeight(text);
    text.groupId = gid;
    doc.layers.push(text);
    created.push(text.id);
  });

  setSelection(created);
  activeTool = 'select';
  renderEditorView();
  scheduleAutosave();
  showToast('已插入 9 行 QSL 通联确认表（已打组，Ctrl+点击可微调单项）。', '撤销', performUndo);
}

$('addQsoTableBtn').addEventListener('click', addQsoTablePreset);
$('addHeadingBtn').addEventListener('click', () => addStyledTextPreset('点击编辑大标题', 84, 800));
$('addSubheadingBtn').addEventListener('click', () => addStyledTextPreset('副标题或重点说明', 52, 700));
$('addBodyBtn').addEventListener('click', () => addStyledTextPreset('在这里写下正文内容，双击就能改字。', 32, 500));
$('toolTextPlaceBtn').addEventListener('click', () => setActiveTool('text'));
$('emptyAddTextBtn').addEventListener('click', () => addStyledTextPreset('来写个标题吧', 84, 800));
$('emptyAddShapeBtn').addEventListener('click', () => { setDrawerTab('elements', false); chooseShapeFromLibrary('VerySunny'); });
$('emptyAddImageBtn').addEventListener('click', () => openCanvasImagePicker());
$('toolModeCancelBtn').addEventListener('click', () => setActiveTool('select'));

$('drawerBasicShapeGrid').addEventListener('click', (event) => {
  const tile = (event.target as Element).closest<HTMLElement>('[data-shape-name]');
  if (tile?.dataset.shapeName) { shapeLibraryMode = 'add'; chooseShapeFromLibrary(tile.dataset.shapeName); }
});
$('drawerMdShapeGrid').addEventListener('click', (event) => {
  const tile = (event.target as Element).closest<HTMLElement>('[data-shape-name]');
  if (tile?.dataset.shapeName) { shapeLibraryMode = 'add'; chooseShapeFromLibrary(tile.dataset.shapeName); }
});

// Brush drawer controls
const brushWidthSlider = $('brushWidthSlider') as HTMLElement & { value?: number };
brushWidthSlider.addEventListener('input', () => {
  brushWidth = Number(brushWidthSlider.value ?? brushWidthSlider.getAttribute('value')) || 10;
  $('brushWidthVal').textContent = brushWidth + ' px';
});
$('brushStyleGroup').addEventListener('click', (event) => {
  const btn = (event.target as Element).closest<HTMLElement>('[data-brush-style]');
  const val = btn?.dataset.brushStyle;
  if (val !== 'solid' && val !== 'dashed' && val !== 'dotted') return;
  brushStyle = val;
  for (const child of $('brushStyleGroup').querySelectorAll('.seg-btn')) {
    child.classList.toggle('is-active', child === btn);
  }
});
const brushColorPicker = $('brushColorPicker') as HTMLInputElement;
const brushColorHex = $('brushColorHex') as HTMLInputElement;
brushColorPicker.addEventListener('input', () => {
  brushPaint = { kind: 'custom', hex: brushColorPicker.value.toUpperCase() };
  brushColorHex.value = brushColorPicker.value.toUpperCase();
  renderBrushDrawerPalette();
});
brushColorHex.addEventListener('change', () => {
  const normalized = normalizeHex(brushColorHex.value);
  if (!normalized) return;
  brushPaint = { kind: 'custom', hex: normalized };
  brushColorHex.value = normalized;
  brushColorPicker.value = normalized;
  renderBrushDrawerPalette();
});
$('exitDrawBtn').addEventListener('click', () => setDrawerTab('elements', false));

// Floating quick actions above selected element
$('floatColorFromImgBtn').addEventListener('click', () => {
  const layer = EditorModel.getLayer(state.document, selectedLayerId);
  if (layer?.kind === 'image') applyThemeFromSourceId(layer.sourceId);
});
$('floatDuplicateBtn').addEventListener('click', duplicateSelectedLayer);
$('floatLockBtn').addEventListener('click', toggleSelectionLock);
$('floatDeleteBtn').addEventListener('click', () => { deleteSelectedLayers(); });

$('editorAddImageBtn').addEventListener('click', () => openCanvasImagePicker());
$('zoomInBtn').addEventListener('click', () => { if (textEditing) commitTextEditing(); if (canvasView) setCanvasZoom(canvasView.scale * 1.2); });
$('zoomOutBtn').addEventListener('click', () => { if (textEditing) commitTextEditing(); if (canvasView) setCanvasZoom(canvasView.scale / 1.2); });
const zoomSliderEl = $('zoomSlider') as HTMLElement & { value?: number };
zoomSliderEl.addEventListener('input', () => {
  const val = Number(zoomSliderEl.value ?? zoomSliderEl.getAttribute('value'));
  if (Number.isFinite(val)) setCanvasZoom(val / 100);
});
$('fitViewBtn').addEventListener('click', () => { if (textEditing) commitTextEditing(); fitCanvasToViewport(); });
$('undoBtn').addEventListener('click', () => { if (textEditing) commitTextEditing(); performUndo(); });
$('redoBtn').addEventListener('click', () => { if (textEditing) commitTextEditing(); performRedo(); });
const exportDialog = $('exportDialog') as HTMLElement & { open?: boolean };
$('exportBtn').addEventListener('click', () => { if (textEditing) commitTextEditing(); syncDocumentLabels(); exportDialog.open = true; });
$('exportCancel').addEventListener('click', () => { exportDialog.open = false; });
document.getElementById('exportCloseX')?.addEventListener('click', () => { exportDialog.open = false; });
$('export1xBtn').addEventListener('click', () => { exportDialog.open = false; void exportCurrentPng(1); });
$('export2xBtn').addEventListener('click', () => { exportDialog.open = false; void exportCurrentPng(2); });
document.getElementById('exportAll2xBtn')?.addEventListener('click', () => { exportDialog.open = false; void exportAllPagesPng(2); });

$('editorSourceStrip').addEventListener('click', (event) => {
  if ((event.target as Element).closest('.asset-pick-color-btn')) return;
  const button = (event.target as Element).closest<HTMLElement>('[data-editor-source]');
  if (!button?.dataset.editorSource) return;
  void addImageLayerFromSource(button.dataset.editorSource).then(() => showToast('图片已放进画板。'));
});
$('editorSourceStrip').addEventListener('dragstart', (event) => {
  const button = (event.target as Element).closest<HTMLElement>('[data-editor-source]');
  if (!button?.dataset.editorSource) return;
  const dragEvent = event as DragEvent;
  dragEvent.dataTransfer?.setData('application/x-m3e-source', button.dataset.editorSource);
  if (dragEvent.dataTransfer) dragEvent.dataTransfer.effectAllowed = 'copy';
});

$('editorLayerList').addEventListener('click', (event) => {
  const target = (event.target as Element).closest<HTMLElement>('[data-layer-action]');
  if (!target?.dataset.layerId) return;
  const id = target.dataset.layerId;
  const action = target.dataset.layerAction;
  if (textEditing) commitTextEditing();
  if (action === 'select') { setSelection(layerSelectionIds(id)); renderEditorView(); }
  else if (action === 'up') moveLayerZ(id, 1);
  else if (action === 'down') moveLayerZ(id, -1);
  else if (action === 'delete') deleteLayerById(id);
  else if (action === 'vis') {
    const layer = EditorModel.getLayer(state.document, id);
    if (layer) { history.record(snapshotForHistory()); layer.visible = !layer.visible; renderEditorView(); scheduleAutosave(); }
  } else if (action === 'lock') {
    const layer = EditorModel.getLayer(state.document, id);
    if (layer) { history.record(snapshotForHistory()); layer.locked = !layer.locked; renderEditorView(); scheduleAutosave(); }
  }
});

// ---- Reset dialog, file input, canvas and global input -------------------------
const resetDocDialog = $('resetDocDialog') as HTMLElement & { open?: boolean };
$('resetDocBtn').addEventListener('click', () => { resetDocDialog.open = true; });
$('resetDocCancel').addEventListener('click', () => { resetDocDialog.open = false; });
$('resetDocConfirm').addEventListener('click', () => { resetDocDialog.open = false; resetDocumentDraft(); });

$('canvasImageInput').addEventListener('change', () => {
  const input = $('canvasImageInput') as HTMLInputElement;
  const files = previewFileList(input.files); const replacingLayerId = input.dataset.replaceLayerId ?? null;
  if (files.length) void importCanvasImageFiles(files, replacingLayerId);
});

const designCanvas = $('designCanvas') as HTMLCanvasElement;
designCanvas.addEventListener('pointerdown', onCanvasPointerDown);
designCanvas.addEventListener('pointermove', onCanvasPointerMove);
designCanvas.addEventListener('pointerup', (event) => { finishCanvasDrag(event); updateCanvasCursor(event); });
designCanvas.addEventListener('pointercancel', () => { cancelCanvasDrag(); updateCanvasCursor(); });
designCanvas.addEventListener('wheel', onCanvasWheel, { passive: false });
designCanvas.addEventListener('dblclick', onCanvasDoubleClick);
designCanvas.addEventListener('contextmenu', (event) => {
  if (currentView !== 'editor' || !canvasView) return;
  event.preventDefault();
  if (textEditing) commitTextEditing();
  const rect = designCanvas.getBoundingClientRect();
  const sx = event.clientX - rect.left;
  const sy = event.clientY - rect.top;
  const docX = (sx - canvasView.offsetX) / canvasView.scale;
  const docY = (sy - canvasView.offsetY) / canvasView.scale;
  const hit = EditorModel.hitTest(state.document, docX, docY, Math.max(0, 6 / canvasView.scale));
  if (hit && !getSelectedIds().includes(hit.id)) {
    setSelection(layerSelectionIds(hit.id));
    renderEditorView();
  }
  canvaUi?.openContextMenu(event.clientX, event.clientY, hit);
});
designCanvas.addEventListener('pointerleave', () => { if (hoveredLayerId) { hoveredLayerId = null; renderEditorCanvasNow(); } });
const canvasViewport = $('canvasViewport');
canvasViewport.addEventListener('dragover', (event) => { if (currentView === 'editor') event.preventDefault(); });
canvasViewport.addEventListener('drop', (event) => {
  if (currentView !== 'editor') return;
  event.preventDefault();
  const sourceId = event.dataTransfer?.getData('application/x-m3e-source');
  if (sourceId && state.sources.some((item) => item.id === sourceId)) {
    void addImageLayerFromSource(sourceId).then(() => showToast('图片已放进画板。'));
    return;
  }
  const files = previewFileList(event.dataTransfer?.files ?? null); if (files.length) void importCanvasImageFiles(files, null);
});
const textEditor = $('textEditor') as HTMLTextAreaElement;
textEditor.addEventListener('input', onTextEditorInput);
textEditor.addEventListener('blur', () => { if (textEditing) commitTextEditing(); });
textEditor.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); commitTextEditing(false); }
  else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); commitTextEditing(false); }
});
window.addEventListener('keydown', onGlobalKeyDown);
window.addEventListener('keyup', onGlobalKeyUp);
window.addEventListener('blur', () => { spaceHeld = false; canvasViewport.classList.remove('is-space-held'); });
window.addEventListener('resize', handleWindowResize);

// ---------------------------------------------------------------------------
// M2.5 · always-accessible artboard size dialog + MD3 Expressive shape library
// ---------------------------------------------------------------------------

const shapeLibraryDialog = $('shapeLibraryDialog') as HTMLElement & { open?: boolean };

function populateShapeLibrary(): void {
  if (shapeLibraryPopulated) return;
  shapeLibraryPopulated = true;
  const basicGrid = $('basicShapeGrid'); basicGrid.replaceChildren();
  for (const spec of EditorModel.BASIC_SHAPE_SPECS) {
    const pathData = basicShapePathData(spec.name); if (!pathData) continue;
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'shape-tile basic-shape-tile' + (spec.stroke ? ' is-stroke' : ''); button.dataset.shapeName = spec.name; button.dataset.shapeFamily = 'basic';
    button.setAttribute('role', 'option'); button.setAttribute('aria-label', spec.label + ' 形状'); button.title = spec.label;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 1 1'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', pathData); svg.append(path);
    const label = document.createElement('span'); label.className = 'shape-tile-name'; label.textContent = spec.label;
    button.append(svg, label); basicGrid.append(button);
  }
  const grid = $('shapeLibraryGrid'); grid.replaceChildren();
  for (const name of MATERIAL_SHAPE_NAMES) {
    const pathData = getMaterialShapePathData(name); if (!pathData) continue;
    const zh = shapeDisplayName(name);
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'shape-tile'; button.dataset.shapeName = name; button.dataset.shapeFamily = 'md3';
    button.setAttribute('role', 'option'); button.setAttribute('aria-label', zh); button.title = zh;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 1 1'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', pathData);
    svg.append(path);
    const label = document.createElement('span'); label.className = 'shape-tile-name'; label.textContent = zh;
    button.append(svg, label); grid.append(button);
  }
}

function openShapeLibrary(mode: 'add' | 'replace', targetId: string | null = null): void {
  shapeLibraryMode = mode; shapeLibraryTargetId = targetId;
  populateShapeLibrary();
  shapeLibraryDialog.open = true;
}

function chooseShapeFromLibrary(name: string): void {
  const target = shapeLibraryMode === 'replace' ? EditorModel.getLayer(state.document, shapeLibraryTargetId) : null;
  const basic = EditorModel.basicShapeSpec(name);
  shapeLibraryDialog.open = false;
  if (target && EditorModel.isShapeLayer(target)) {
    history.record(snapshotForHistory());
    target.kind = 'shape'; target.shapeName = name; target.cornerRadius = name === 'basic-roundrect' ? 48 : 0;
    if (basic?.stroke) target.fill = { kind: 'role', role: 'primary' };
    setSelection([target.id]); activeTool = 'select';
    renderEditorView(); scheduleAutosave();
  } else if (basic?.stroke) {
    const doc = state.document; const small = Math.min(doc.width, doc.height); const width = Math.max(80, Math.round(doc.width * 0.52)); const cx = doc.width / 2, cy = doc.height / 2;
    const layer = EditorModel.makePathLayer(doc, [{ x: cx - width / 2, y: cy }, { x: cx + width / 2, y: cy }], Math.max(4, Math.round(small * 0.01)));
    layer.name = EditorModel.nextLayerName(doc, basic.label); layer.pathKind = name === 'basic-arrow' ? 'arrow' : 'line'; layer.stroke = { kind: 'role', role: 'primary' };
    history.record(snapshotForHistory()); doc.layers.push(layer); setSelection([layer.id]); activeTool = 'select'; renderEditorView(); scheduleAutosave();
  } else {
    const doc = state.document; const small = Math.min(doc.width, doc.height); const size = Math.max(24, Math.round(small * 0.48));
    const width = size; const height = size;
    const layer = EditorModel.makeMaterialShapeLayer(doc, name, Math.round((doc.width - width) / 2), Math.round((doc.height - height) / 2), width, height);
    layer.name = EditorModel.nextLayerName(doc, basic ? basic.label : shapeDisplayName(name));
    if (basic) { layer.cornerRadius = name === 'basic-roundrect' ? 48 : 0; }
    history.record(snapshotForHistory());
    doc.layers.push(layer); setSelection([layer.id]); activeTool = 'select';
    renderEditorView(); scheduleAutosave();
  }
  shapeLibraryMode = 'add'; shapeLibraryTargetId = null;
}

document.getElementById('toolShapeLibrary')?.addEventListener('click', () => { if (textEditing) commitTextEditing(); openShapeLibrary('add'); });
$('shapeLibraryClose').addEventListener('click', () => { shapeLibraryDialog.open = false; });
document.getElementById('shapeLibraryCloseX')?.addEventListener('click', () => { shapeLibraryDialog.open = false; });
$('shapeLibraryGrid').addEventListener('click', (event) => {
  const tile = (event.target as Element).closest<HTMLElement>('[data-shape-name]');
  if (tile?.dataset.shapeName) chooseShapeFromLibrary(tile.dataset.shapeName);
});
$('basicShapeGrid').addEventListener('click', (event) => {
  const tile = (event.target as Element).closest<HTMLElement>('[data-shape-name]');
  if (tile?.dataset.shapeName) chooseShapeFromLibrary(tile.dataset.shapeName);
});
document.getElementById('changeShapeBtn')?.addEventListener('click', () => { if (selectedLayerId) openShapeLibrary('replace', selectedLayerId); });

const cropDialog = $('cropDialog') as HTMLElement & { open?: boolean };
let cropTargetId: string | null = null;
let cropDraft: { x: number; y: number; width: number; height: number } | null = null;
let cropDrag: { pointerId: number; startX: number; startY: number; before: { x: number; y: number; width: number; height: number } | null; handle?: string } | null = null;
function hitCropHandle(crop: { x: number; y: number; width: number; height: number }, rect: DOMRect, clientX: number, clientY: number): string | null {
  const x = (clientX - rect.left) / rect.width, y = (clientY - rect.top) / rect.height; const tx = 12 / rect.width, ty = 12 / rect.height;
  const left = Math.abs(x - crop.x) <= tx, right = Math.abs(x - (crop.x + crop.width)) <= tx;
  const top = Math.abs(y - crop.y) <= ty, bottom = Math.abs(y - (crop.y + crop.height)) <= ty;
  if (left && top) return 'nw'; if (right && top) return 'ne'; if (right && bottom) return 'se'; if (left && bottom) return 'sw';
  if (top && x >= crop.x && x <= crop.x + crop.width) return 'n'; if (bottom && x >= crop.x && x <= crop.x + crop.width) return 's';
  if (left && y >= crop.y && y <= crop.y + crop.height) return 'w'; if (right && y >= crop.y && y <= crop.y + crop.height) return 'e';
  return null;
}
function renderCropDraft(): void {
  const box = $('cropBox'); const d = cropDraft; if (!d) { box.hidden = true; return; }
  box.hidden = false; box.style.left = d.x * 100 + '%'; box.style.top = d.y * 100 + '%'; box.style.width = d.width * 100 + '%'; box.style.height = d.height * 100 + '%';
  $('cropReadout').textContent = '保留：' + Math.round(d.width * 100) + '% × ' + Math.round(d.height * 100) + '% · 在图片上重新拖矩形可改裁剪。';
}
async function openCropDialog(): Promise<void> {
  const layer = EditorModel.getLayer(state.document, selectedLayerId); if (!layer || layer.kind !== 'image') return;
  const source = state.sources.find((item) => item.id === layer.sourceId); if (!source) { showToast('找不到这张图片素材。'); return; }
  await ensureImageLoaded(layer.sourceId); cropTargetId = layer.id; cropDraft = layer.crop ? { ...layer.crop } : { x: 0, y: 0, width: 1, height: 1 };
  ($('cropImage') as HTMLImageElement).src = source.thumbDataUrl; cropDialog.open = true; window.requestAnimationFrame(renderCropDraft);
}
document.getElementById('cropImageBtn')?.addEventListener('click', () => { void openCropDialog(); });
$('cropCancel').addEventListener('click', () => { cropDialog.open = false; });
document.getElementById('cropCloseX')?.addEventListener('click', () => { cropDialog.open = false; });
$('cropReset').addEventListener('click', () => { cropDraft = { x: 0, y: 0, width: 1, height: 1 }; renderCropDraft(); });
$('cropApply').addEventListener('click', () => {
  const layer = EditorModel.getLayer(state.document, cropTargetId); if (!layer || layer.kind !== 'image' || !cropDraft) return;
  const d = cropDraft; const full = d.x <= 0.001 && d.y <= 0.001 && d.width >= 0.999 && d.height >= 0.999;
  const prev = layer.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const next = full ? { x: 0, y: 0, width: 1, height: 1 } : { ...d };
  history.record(snapshotForHistory());
  const scaleX = next.width / Math.max(0.01, prev.width);
  const scaleY = next.height / Math.max(0.01, prev.height);
  const nextW = Math.max(12, Math.round(layer.width * scaleX));
  const nextH = Math.max(12, Math.round(layer.height * scaleY));
  layer.x = Math.round(layer.x + (layer.width - nextW) / 2);
  layer.y = Math.round(layer.y + (layer.height - nextH) / 2);
  layer.width = nextW;
  layer.height = nextH;
  layer.crop = full ? null : next;
  cropDialog.open = false; cropTargetId = null; cropDraft = null; renderEditorView(); scheduleAutosave(); showToast(full ? '已重置为完整原图。' : '已应用裁剪并贴合外框。', '撤销', performUndo);
});
cropDialog.addEventListener('closed', () => { cropTargetId = null; cropDraft = null; cropDrag = null; });
$('cropStage').addEventListener('pointerdown', (event) => {
  const pe = event as PointerEvent; if (!cropDraft) return; const rect = $('cropStage').getBoundingClientRect(); if (!rect.width || !rect.height) return;
  const handle = hitCropHandle(cropDraft, rect, pe.clientX, pe.clientY);
  cropDrag = { pointerId: pe.pointerId, startX: edClamp((pe.clientX - rect.left) / rect.width, 0, 1), startY: edClamp((pe.clientY - rect.top) / rect.height, 0, 1), before: { ...cropDraft }, handle: handle ?? undefined };
  if (!handle) cropDraft = { x: cropDrag.startX, y: cropDrag.startY, width: 0, height: 0 }; renderCropDraft(); ($('cropStage') as HTMLElement).setPointerCapture?.(pe.pointerId); pe.preventDefault();
});
$('cropStage').addEventListener('pointermove', (event) => {
  const pe = event as PointerEvent; if (!cropDrag || pe.pointerId !== cropDrag.pointerId || !cropDraft) return; const rect = $('cropStage').getBoundingClientRect(); if (!rect.width || !rect.height) return;
  const x = edClamp((pe.clientX - rect.left) / rect.width, 0, 1), y = edClamp((pe.clientY - rect.top) / rect.height, 0, 1);
  if (cropDrag.handle && cropDrag.before) {
    const b = cropDrag.before; let left = b.x, top = b.y, right = b.x + b.width, bottom = b.y + b.height;
    if (cropDrag.handle.includes('w')) left = Math.min(x, right - .02); else if (cropDrag.handle.includes('e')) right = Math.max(x, left + .02);
    if (cropDrag.handle.includes('n')) top = Math.min(y, bottom - .02); else if (cropDrag.handle.includes('s')) bottom = Math.max(y, top + .02);
    cropDraft = { x: left, y: top, width: right - left, height: bottom - top };
  } else cropDraft = { x: Math.min(cropDrag.startX, x), y: Math.min(cropDrag.startY, y), width: Math.abs(x - cropDrag.startX), height: Math.abs(y - cropDrag.startY) };
  renderCropDraft();
});
$('cropStage').addEventListener('pointerup', (event) => {
  const pe = event as PointerEvent; if (!cropDrag || pe.pointerId !== cropDrag.pointerId) return; const before = cropDrag.before;
  if (cropDraft && (cropDraft.width < 0.02 || cropDraft.height < 0.02)) cropDraft = before;
  cropDrag = null; if (cropDraft) renderCropDraft();
});
$('cropStage').addEventListener('pointercancel', () => { const before = cropDrag?.before; cropDrag = null; if (!before) return; cropDraft = before; renderCropDraft(); });
const docSizeDialog = $('docSizeDialog') as HTMLElement & { open?: boolean };
const docSizeDialogWidth = $('docSizeDialogWidth') as HTMLInputElement;
const docSizeDialogHeight = $('docSizeDialogHeight') as HTMLInputElement;
const docSizeDialogLock = asSwitch($('docSizeDialogLock'));

function openDocSizeDialog(): void {
  docSizeDialogRatio = state.document.width / Math.max(1, state.document.height);
  docSizeDialogWidth.value = String(state.document.width); docSizeDialogHeight.value = String(state.document.height);
  docSizeDialogLock.selected = true;
  docSizeDialog.open = true;
}

function syncDocSizeDialogFromWidth(): void {
  if (!docSizeDialogLock.selected) return;
  const width = Number(docSizeDialogWidth.value); if (!Number.isFinite(width) || width <= 0) return;
  docSizeDialogHeight.value = String(EditorModel.clampArtboardSize(width / docSizeDialogRatio));
}

function syncDocSizeDialogFromHeight(): void {
  if (!docSizeDialogLock.selected) return;
  const height = Number(docSizeDialogHeight.value); if (!Number.isFinite(height) || height <= 0) return;
  docSizeDialogWidth.value = String(EditorModel.clampArtboardSize(height * docSizeDialogRatio));
}

function applyDocSizeDialog(): void {
  const width = Number(docSizeDialogWidth.value); const height = Number(docSizeDialogHeight.value);
  if (!Number.isFinite(width) || !Number.isFinite(height)) { showToast('请输入有效的画板宽高。'); return; }
  docSizeDialog.open = false;
  setDocumentSize(width, height);
}

$('openDocSizeBtn').addEventListener('click', () => { if (textEditing) commitTextEditing(); openDocSizeDialog(); });
$('docSizeDialogCancel').addEventListener('click', () => { docSizeDialog.open = false; });
document.getElementById('docSizeCloseX')?.addEventListener('click', () => { docSizeDialog.open = false; });
$('docSizeDialogApply').addEventListener('click', applyDocSizeDialog);
docSizeDialogWidth.addEventListener('input', syncDocSizeDialogFromWidth);
docSizeDialogHeight.addEventListener('input', syncDocSizeDialogFromHeight);
docSizeDialogLock.addEventListener('change', () => {
  if (docSizeDialogLock.selected) {
    const width = Number(docSizeDialogWidth.value); const height = Number(docSizeDialogHeight.value);
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) docSizeDialogRatio = width / height;
  }
});
$('docSizeDialogPresets').addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLElement>('[data-doc-size-preset]');
  if (!button?.dataset.docSizePreset) return;
  const [width, height] = button.dataset.docSizePreset.split('x').map(Number);
  if (!width || !height) return;
  docSizeDialogRatio = width / height;
  docSizeDialogWidth.value = String(width); docSizeDialogHeight.value = String(height);
});

populateDrawerElements();
void boot();
