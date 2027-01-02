import type { ArtDocument, GradientPaint, ImageAdjustments, ImageBlendMode, ImageChromaKey, ImageLayer, Layer, LayerBase, Paint, PathLayer, ShapeLayer, SolidPaint, TextLayer } from '../types';
import { FONT_FAMILIES } from './fonts';

export { FONT_FAMILIES };

export const MIN_ARTBOARD_SIZE = 16;
export const MAX_ARTBOARD_SIZE = 4096;
export const SIZE_PRESETS = [
  { width: 1080, height: 1080, label: '方图 · 1080×1080' },
  { width: 1080, height: 1350, label: '竖图 · 1080×1350' },
  { width: 1600, height: 900, label: '封面 · 1600×900' },
  { width: 1400, height: 900, label: '明信片 / QSL · 1400×900' },
];

export const ROLE_OPTIONS = [
  { role: 'surface', label: '画板底色' },
  { role: 'surface-container-lowest', label: '表面底色 1' },
  { role: 'surface-container-low', label: '表面底色 2' },
  { role: 'surface-container', label: '表面底色 3' },
  { role: 'surface-container-high', label: '表面底色 4' },
  { role: 'surface-container-highest', label: '表面底色 5' },
  { role: 'on-surface', label: '主文字' },
  { role: 'on-surface-variant', label: '次文字' },
  { role: 'primary', label: '主色' },
  { role: 'on-primary', label: '主色上的字' },
  { role: 'primary-container', label: '主色浅底' },
  { role: 'on-primary-container', label: '主色浅底上的字' },
  { role: 'secondary', label: '辅色' },
  { role: 'secondary-container', label: '辅色浅底' },
  { role: 'on-secondary-container', label: '辅色浅底上的字' },
  { role: 'tertiary', label: '强调色' },
  { role: 'tertiary-container', label: '强调色浅底' },
  { role: 'on-tertiary-container', label: '强调色浅底上的字' },
  { role: 'outline', label: '描边' },
  { role: 'outline-variant', label: '浅描边' },
  { role: 'error', label: '错误色' },
  { role: 'error-container', label: '错误浅底' },
];

export function roleOptionsForMode(isDark: boolean): Array<{ role: string; label: string }> {
  const surfaceLabels = isDark
    ? {
        'surface-container-lowest': '深底 1（最暗）',
        'surface-container-low': '深底 2（较暗）',
        'surface-container': '深底 3（中灰）',
        'surface-container-high': '深底 4（略亮）',
        'surface-container-highest': '深底 5（较亮）',
      }
    : {
        'surface-container-lowest': '浅底 1（最亮）',
        'surface-container-low': '浅底 2（较亮）',
        'surface-container': '浅底 3（柔和）',
        'surface-container-high': '浅底 4（略深）',
        'surface-container-highest': '浅底 5（较深）',
      };
  return ROLE_OPTIONS.map((opt) => ({
    role: opt.role,
    label: (surfaceLabels as Record<string, string>)[opt.role] ?? opt.label,
  }));
}

export interface GradientPreset {
  id: string;
  label: string;
  paint: GradientPaint;
}

export const GRADIENT_PRESETS: readonly GradientPreset[] = [
  {
    id: 'primary-tertiary',
    label: '主色 → 强调',
    paint: { kind: 'gradient', gradientType: 'linear', angle: 135, from: { kind: 'role', role: 'primary' }, to: { kind: 'role', role: 'tertiary' } },
  },
  {
    id: 'soft-containers',
    label: '柔光浅底',
    paint: { kind: 'gradient', gradientType: 'linear', angle: 135, from: { kind: 'role', role: 'primary-container' }, to: { kind: 'role', role: 'tertiary-container' } },
  },
  {
    id: 'primary-secondary',
    label: '主色 → 辅色',
    paint: { kind: 'gradient', gradientType: 'linear', angle: 90, from: { kind: 'role', role: 'primary' }, to: { kind: 'role', role: 'secondary' } },
  },
  {
    id: 'surface-glow',
    label: '底色微光',
    paint: { kind: 'gradient', gradientType: 'linear', angle: 180, from: { kind: 'role', role: 'surface' }, to: { kind: 'role', role: 'primary-container' } },
  },
  {
    id: 'tertiary-soft',
    label: '强调 → 浅底',
    paint: { kind: 'gradient', gradientType: 'linear', angle: 45, from: { kind: 'role', role: 'tertiary' }, to: { kind: 'role', role: 'primary-container' } },
  },
  {
    id: 'radial-halo',
    label: '径向柔晕',
    paint: { kind: 'gradient', gradientType: 'radial', angle: 0, from: { kind: 'role', role: 'tertiary-container' }, to: { kind: 'role', role: 'primary-container' } },
  },
];

export interface BasicShapeSpec { name: string; label: string; stroke?: boolean; roundable?: boolean; }
export const BASIC_SHAPE_SPECS: BasicShapeSpec[] = [
  { name: 'basic-rect', label: '矩形', roundable: true },
  { name: 'basic-roundrect', label: '圆角矩形', roundable: true },
  { name: 'basic-ellipse', label: '椭圆' },
  { name: 'basic-diamond', label: '菱形' },
  { name: 'basic-triangle', label: '三角形' },
  { name: 'basic-pentagon', label: '五边形' },
  { name: 'basic-hexagon', label: '六边形' },
  { name: 'basic-star', label: '星形' },
  { name: 'basic-line', label: '直线', stroke: true },
  { name: 'basic-arrow', label: '箭头', stroke: true },
];
export function basicShapeSpec(name: string | undefined): BasicShapeSpec | null { return BASIC_SHAPE_SPECS.find((spec) => spec.name === name) ?? null; }

export function createEmptyDocument(): ArtDocument {
  return { width: 1080, height: 1080, background: { kind: 'role', role: 'surface' }, layers: [] };
}

export function normalizeDocument(input: unknown): ArtDocument {
  const fallback = createEmptyDocument();
  if (!input || typeof input !== 'object') return fallback;
  const raw = input as Partial<ArtDocument>;
  const width = clamp(Number(raw.width) || 1080, MIN_ARTBOARD_SIZE, MAX_ARTBOARD_SIZE);
  const height = clamp(Number(raw.height) || 1080, MIN_ARTBOARD_SIZE, MAX_ARTBOARD_SIZE);
  const normalized = Array.isArray(raw.layers) ? raw.layers.filter(isLayerLike).map(normalizeLayer) : [];
  const layers = normalized.map((layer) => layer.kind === 'shape' && (layer.shapeName === 'basic-line' || layer.shapeName === 'basic-arrow') ? upgradeLegacyLineShape(layer) : layer);
  return { width, height, background: normalizePaint(raw.background, { kind: 'role', role: 'surface' }), layers };
}

function clamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)); }

function normalizeSolidPaint(value: unknown, fallback: SolidPaint): SolidPaint {
  if (value && typeof value === 'object') {
    const candidate = value as Partial<SolidPaint>;
    if (candidate.kind === 'role' && typeof candidate.role === 'string') return { kind: 'role', role: candidate.role };
    if (candidate.kind === 'custom' && typeof candidate.hex === 'string') return { kind: 'custom', hex: candidate.hex };
  }
  return fallback;
}

function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const raw = value.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(raw)) return '#' + raw.split('').map((c) => c + c).join('').toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return '#' + raw.toUpperCase();
  return fallback;
}

const VALID_BLEND_MODES = new Set<ImageBlendMode>(['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten']);

function normalizeChromaKey(value: unknown): ImageChromaKey | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<ImageChromaKey>;
  return {
    enabled: raw.enabled === true,
    color: normalizeHexColor(raw.color, '#FFFFFF'),
    tolerance: clamp(Number.isFinite(raw.tolerance) ? Number(raw.tolerance) : 24, 0, 100),
    softness: clamp(Number.isFinite(raw.softness) ? Number(raw.softness) : 18, 0, 100),
    despill: clamp(Number.isFinite(raw.despill) ? Number(raw.despill) : 25, 0, 100),
    contiguous: raw.contiguous !== false,
  };
}

function normalizeImageAdjustments(value: unknown): ImageAdjustments | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<ImageAdjustments>;
  return {
    brightness: clamp(Number(raw.brightness) || 0, -100, 100),
    contrast: clamp(Number(raw.contrast) || 0, -100, 100),
    saturation: clamp(Number(raw.saturation) || 0, -100, 100),
    hue: clamp(Number(raw.hue) || 0, -180, 180),
    temperature: clamp(Number(raw.temperature) || 0, -100, 100),
    exposure: clamp(Number(raw.exposure) || 0, -100, 100),
    grayscale: raw.grayscale === true,
    invert: raw.invert === true,
  };
}

function normalizePaint(value: unknown, fallback: Paint): Paint {
  if (value && typeof value === 'object') {
    const candidate = value as Partial<Paint>;
    if (candidate.kind === 'none') return { kind: 'none' };
    if (candidate.kind === 'role' && typeof candidate.role === 'string') return { kind: 'role', role: candidate.role };
    if (candidate.kind === 'custom' && typeof candidate.hex === 'string') return { kind: 'custom', hex: candidate.hex };
    if (candidate.kind === 'gradient') {
      const grad = candidate as Partial<GradientPaint>;
      return {
        kind: 'gradient',
        gradientType: grad.gradientType === 'radial' ? 'radial' : 'linear',
        angle: ((Number(grad.angle) || 0) % 360 + 360) % 360,
        from: normalizeSolidPaint(grad.from, { kind: 'role', role: 'primary' }),
        to: normalizeSolidPaint(grad.to, { kind: 'role', role: 'tertiary' }),
      };
    }
  }
  return fallback;
}

function isLayerLike(value: unknown): value is Layer {
  if (!value || typeof value !== 'object') return false;
  const kind = (value as { kind?: string }).kind;
  return kind === 'text' || kind === 'rect' || kind === 'ellipse' || kind === 'shape' || kind === 'image' || kind === 'path';
}

function upgradeLegacyLineShape(layer: ShapeLayer): PathLayer {
  const { fill, cornerRadius: _cornerRadius, shapeName, ...rest } = layer;
  return { ...rest, kind: 'path', pathKind: shapeName === 'basic-arrow' ? 'arrow' : 'line', points: [{ x: 0.06, y: 0.5 }, { x: 0.94, y: 0.5 }], stroke: fill, strokeWidth: Math.max(4, Math.min(layer.width, layer.height) * 0.09) };
}
function normalizeLayer(layer: Layer): Layer {
  const base = {
    id: typeof layer.id === 'string' && layer.id ? layer.id : 'layer-' + Math.random().toString(36).slice(2),
    name: typeof layer.name === 'string' && layer.name ? layer.name : layer.kind,
    x: Number(layer.x) || 0, y: Number(layer.y) || 0,
    width: Math.max(1, Number(layer.width) || 1), height: Math.max(1, Number(layer.height) || 1),
    opacity: clamp(Number.isFinite(layer.opacity) ? layer.opacity : 1, 0, 1),
    visible: layer.visible !== false, locked: layer.locked === true,
    rotation: normalizeRotation(Number(layer.rotation) || 0),
    flipX: layer.flipX === true, flipY: layer.flipY === true,
    groupId: typeof layer.groupId === 'string' && layer.groupId ? layer.groupId : undefined,
    blur: clamp(Number(layer.blur) || 0, 0, 80),
    shadow: layer.shadow === true,
    shadowBlur: clamp(Number(layer.shadowBlur) || 0, 0, 120),
    shadowOffsetX: clamp(Number(layer.shadowOffsetX) || 0, -200, 200),
    shadowOffsetY: clamp(Number(layer.shadowOffsetY) || 0, -200, 200),
    shadowColor: normalizeHexColor(layer.shadowColor, '#000000'),
    shadowOpacity: clamp(Number.isFinite(layer.shadowOpacity) ? Number(layer.shadowOpacity) : 0.28, 0, 1),
  };
  if (layer.kind === 'text') {
    const fontFamily = typeof layer.fontFamily === 'string' && layer.fontFamily.trim() ? layer.fontFamily.trim() : 'Roboto Flex';
    return {
      ...base,
      kind: 'text',
      text: String(layer.text ?? ''),
      fontFamily,
      fontSize: clamp(Number(layer.fontSize) || 48, 8, 512),
      fontWeight: Number(layer.fontWeight) || 700,
      fontStyle: layer.fontStyle === 'italic' ? 'italic' : 'normal',
      underline: layer.underline === true,
      letterSpacing: clamp(Number(layer.letterSpacing) || 0, -10, 60),
      lineHeight: clamp(Number(layer.lineHeight) || 1.2, 0.7, 3),
      textAlign: layer.textAlign === 'center' || layer.textAlign === 'right' ? layer.textAlign : 'left',
      color: normalizePaint(layer.color, { kind: 'role', role: 'on-surface' }),
      stroke: layer.stroke ? normalizePaint(layer.stroke, { kind: 'role', role: 'outline' }) : null,
      strokeWidth: clamp(Number(layer.strokeWidth) || 0, 0, 80),
      strokeStyle: layer.strokeStyle === 'dashed' || layer.strokeStyle === 'dotted' ? layer.strokeStyle : 'solid',
    };
  }
  if (layer.kind === 'image') {
    const fit = layer.imageFit === 'cover' || layer.imageFit === 'stretch' ? layer.imageFit : 'contain';
    let crop = null;
    if (layer.crop && typeof layer.crop === 'object') { const x = clamp(Number(layer.crop.x) || 0, 0, 1), y = clamp(Number(layer.crop.y) || 0, 0, 1); crop = { x, y, width: clamp(Number(layer.crop.width) || 1, 0.01, 1 - x), height: clamp(Number(layer.crop.height) || 1, 0.01, 1 - y) }; }
    const maskShape = typeof layer.maskShape === 'string' && layer.maskShape.trim() ? layer.maskShape.trim() : null;
    return {
      ...base,
      kind: 'image',
      sourceId: typeof layer.sourceId === 'string' ? layer.sourceId : '',
      imageFit: fit,
      cornerRadius: Math.max(0, Number(layer.cornerRadius) || 0),
      crop,
      maskShape,
      stroke: layer.stroke ? normalizePaint(layer.stroke, { kind: 'role', role: 'outline' }) : null,
      strokeWidth: clamp(Number(layer.strokeWidth) || 0, 0, 80),
      strokeStyle: layer.strokeStyle === 'dashed' || layer.strokeStyle === 'dotted' ? layer.strokeStyle : 'solid',
      blendMode: layer.blendMode && VALID_BLEND_MODES.has(layer.blendMode) ? layer.blendMode : 'source-over',
      chromaKey: normalizeChromaKey(layer.chromaKey),
      adjustments: normalizeImageAdjustments(layer.adjustments),
    };
  }
  if (layer.kind === 'path') {
    const points = Array.isArray(layer.points) ? layer.points.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(0, 1600).map((p) => ({ x: clamp(Number(p.x), 0, 1), y: clamp(Number(p.y), 0, 1) })) : [];
    if (!points.length) points.push({ x: 0, y: 0 });
    return { ...base, kind: 'path', points, stroke: normalizePaint(layer.stroke, { kind: 'role', role: 'primary' }), strokeWidth: clamp(Number(layer.strokeWidth) || 10, 1, 160), strokeStyle: layer.strokeStyle === 'dashed' || layer.strokeStyle === 'dotted' ? layer.strokeStyle : 'solid', pathKind: layer.pathKind === 'line' || layer.pathKind === 'arrow' ? layer.pathKind : 'freehand' };
  }
  const shapeName = layer.kind === 'shape' && typeof layer.shapeName === 'string' ? layer.shapeName : undefined;
  return { ...base, kind: layer.kind, shapeName, fill: normalizePaint(layer.fill, { kind: 'role', role: 'primary-container' }), cornerRadius: Math.max(0, Number(layer.cornerRadius) || 0), stroke: layer.stroke ? normalizePaint(layer.stroke, { kind: 'role', role: 'outline' }) : null, strokeWidth: clamp(Number(layer.strokeWidth) || 0, 0, 160), strokeStyle: layer.strokeStyle === 'dashed' || layer.strokeStyle === 'dotted' ? layer.strokeStyle : 'solid' };
}

export function cloneDocument(doc: ArtDocument): ArtDocument {
  return structuredClone(doc);
}

export function cloneLayer<T extends Layer>(layer: T): T { return structuredClone(layer); }

export function solidPaintHex(paint: SolidPaint, tokens: Record<string, string>): string {
  if (paint.kind === 'custom') return paint.hex;
  return tokens[paint.role] ?? '#000000';
}

export function paintHex(paint: Paint, tokens: Record<string, string>): string {
  if (paint.kind === 'none') return 'transparent';
  if (paint.kind === 'gradient') return solidPaintHex(paint.from, tokens);
  if (paint.kind === 'custom') return paint.hex;
  return tokens[paint.role] ?? '#000000';
}

export function formatPaint(paint: Paint, tokens: Record<string, string>): string {
  if (paint.kind === 'none') return '无填充';
  if (paint.kind === 'gradient') {
    return (paint.gradientType === 'radial' ? '径向渐变 ' : '线性渐变 ') + solidPaintHex(paint.from, tokens) + ' → ' + solidPaintHex(paint.to, tokens);
  }
  return paint.kind === 'role' ? paint.role + ' · ' + paintHex(paint, tokens) : '自定义 · ' + paint.hex;
}

function paintHasCustom(paint: Paint | null | undefined): boolean {
  if (!paint || paint.kind === 'none') return false;
  if (paint.kind === 'custom') return true;
  if (paint.kind === 'gradient') return paint.from.kind === 'custom' || paint.to.kind === 'custom';
  return false;
}

export function countCustomPaints(doc: ArtDocument): number {
  let count = paintHasCustom(doc.background) ? 1 : 0;
  for (const layer of doc.layers) {
    if (layer.kind === 'text' && paintHasCustom(layer.color)) count += 1;
    if (isShapeLayer(layer) && paintHasCustom(layer.fill)) count += 1;
    if (isShapeLayer(layer) && paintHasCustom(layer.stroke)) count += 1;
    if (layer.kind === 'path' && paintHasCustom(layer.stroke)) count += 1;
  }
  return count;
}

export function getLayer(doc: ArtDocument, id: string | null): Layer | null {
  return id ? doc.layers.find((layer) => layer.id === id) ?? null : null;
}

export function layerTopToBottom(doc: ArtDocument): Layer[] { return [...doc.layers].reverse(); }

export function hitTest(doc: ArtDocument, x: number, y: number, hitPad = 0): Layer | null {
  for (let i = doc.layers.length - 1; i >= 0; i -= 1) {
    const layer = doc.layers[i];
    if (!layer.visible || layer.locked) continue;
    let px = x, py = y; const angle = layerRotation(layer);
    if (angle) { const centerX = layer.x + layer.width / 2, centerY = layer.y + layer.height / 2; const p = rotatePoint(x, y, centerX, centerY, -angle); px = p.x; py = p.y; }
    const pad = Math.max(
      hitPad,
      layer.kind === 'path' ? Math.max(8, layer.strokeWidth / 2) : (layer.width < 24 || layer.height < 24 ? 8 : 0),
    );
    if (px >= layer.x - pad && px <= layer.x + layer.width + pad && py >= layer.y - pad && py <= layer.y + layer.height + pad) return layer;
  }
  return null;
}

export function stripCopySuffix(name: string): string {
  return name.replace(/(?:\s+副本)+(?:\s+\d+)?$/, '').replace(/\s+\d+$/, '').trim() || name.trim();
}

export function nextLayerName(doc: ArtDocument, base: string): string {
  const names = new Set(doc.layers.map((layer) => layer.name));
  let index = 1;
  while (names.has(base + ' ' + index)) index += 1;
  return base + ' ' + index;
}

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export interface Bounds { x: number; y: number; width: number; height: number; }

export function boundsOf(layer: Layer): Bounds { return { x: layer.x, y: layer.y, width: layer.width, height: layer.height }; }

export function isShapeLayer(layer: Layer): layer is ShapeLayer {
  return layer.kind === 'rect' || layer.kind === 'ellipse' || layer.kind === 'shape';
}

/** Aspect-ratio-locked resize (Material/Excalidraw-like: image corners stay proportional by default). */
export function resizeBoundsAspect(start: Bounds, handle: ResizeHandle, dx: number, dy: number, aspect: number, minSize = 12): Bounds {
  const raw = resizeBounds(start, handle, dx, dy, minSize);
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : start.width / Math.max(1, start.height);
  const sx = raw.width / start.width; const sy = raw.height / start.height;
  const byWidth = handle === 'e' || handle === 'w' ? true : handle === 'n' || handle === 's' ? false : Math.abs(sx - 1) >= Math.abs(sy - 1);
  let width: number; let height: number;
  if (byWidth) { width = Math.max(minSize, raw.width); height = Math.max(minSize, width / safeAspect); width = height * safeAspect; }
  else { height = Math.max(minSize, raw.height); width = Math.max(minSize, height * safeAspect); height = width / safeAspect; }
  const x = handle.includes('w') ? start.x + start.width - width : start.x;
  const y = handle.includes('n') ? start.y + start.height - height : start.y;
  return { x, y, width, height };
}

export function resizeBounds(start: Bounds, handle: ResizeHandle, dx: number, dy: number, minSize = 12): Bounds {
  let left = start.x, top = start.y, right = start.x + start.width, bottom = start.y + start.height;
  if (handle.includes('w')) left = Math.min(right - minSize, start.x + dx);
  if (handle.includes('e')) right = Math.max(left + minSize, start.x + start.width + dx);
  if (handle.includes('n')) top = Math.min(bottom - minSize, start.y + dy);
  if (handle.includes('s')) bottom = Math.max(top + minSize, start.y + start.height + dy);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function normalizeRotation(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  let next = angle % (Math.PI * 2);
  if (next > Math.PI) next -= Math.PI * 2;
  if (next <= -Math.PI) next += Math.PI * 2;
  return next;
}
export function rotatePoint(x: number, y: number, centerX: number, centerY: number, angle: number): { x: number; y: number } {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const dx = x - centerX, dy = y - centerY;
  return { x: centerX + dx * cos - dy * sin, y: centerY + dx * sin + dy * cos };
}
export function layerRotation(layer: Pick<LayerBase, 'rotation'>): number { return Number.isFinite(layer.rotation) ? layer.rotation : 0; }
export function resizeLayerBounds(start: Bounds, handle: ResizeHandle, dx: number, dy: number, rotation: number, minSize = 12, aspect?: number, fromCenter = false): Bounds {
  const cos = Math.cos(rotation), sin = Math.sin(rotation);
  const localDx = dx * cos + dy * sin;
  const localDy = -dx * sin + dy * cos;
  if (fromCenter) {
    let width = start.width, height = start.height;
    if (handle.includes('e')) width = start.width + 2 * localDx; else if (handle.includes('w')) width = start.width - 2 * localDx;
    if (handle.includes('s')) height = start.height + 2 * localDy; else if (handle.includes('n')) height = start.height - 2 * localDy;
    if (aspect) {
      const pickWidth = handle === 'e' || handle === 'w' ? true : handle === 'n' || handle === 's' ? false : Math.abs(width / start.width - 1) >= Math.abs(height / start.height - 1);
      if (pickWidth) height = width / aspect; else width = height * aspect;
    }
    width = Math.max(minSize, width); height = Math.max(minSize, height);
    if (aspect) { if (width < height * aspect) width = height * aspect; else height = width / aspect; }
    const centerX = start.x + start.width / 2, centerY = start.y + start.height / 2;
    return { x: centerX - width / 2, y: centerY - height / 2, width, height };
  }
  const raw = aspect ? resizeBoundsAspect(start, handle, localDx, localDy, aspect, minSize) : resizeBounds(start, handle, localDx, localDy, minSize);
  if (!rotation) return raw;
  const anchorX = start.x + start.width / 2, anchorY = start.y + start.height / 2;
  const center = rotatePoint(raw.x + raw.width / 2, raw.y + raw.height / 2, anchorX, anchorY, rotation);
  return { x: center.x - raw.width / 2, y: center.y - raw.height / 2, width: raw.width, height: raw.height };
}
export function layerWorldBounds(layer: Layer): Bounds {
  const angle = layerRotation(layer);
  if (!angle) return boundsOf(layer);
  const centerX = layer.x + layer.width / 2, centerY = layer.y + layer.height / 2;
  const corners = [[layer.x, layer.y], [layer.x + layer.width, layer.y], [layer.x + layer.width, layer.y + layer.height], [layer.x, layer.y + layer.height]].map(([x, y]) => rotatePoint(x, y, centerX, centerY, angle));
  const xs = corners.map((p) => p.x), ys = corners.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}
export function boundsOverlap(a: Bounds, b: Bounds): boolean { return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y; }
export interface SnapResult { dx: number; dy: number; guideX?: number; guideY?: number; }
export function findSnapAdjustment(moving: Bounds, targets: Bounds[], artboardWidth: number, artboardHeight: number, threshold: number): SnapResult {
  const edgesX = [moving.x, moving.x + moving.width / 2, moving.x + moving.width];
  const edgesY = [moving.y, moving.y + moving.height / 2, moving.y + moving.height];
  const candidatesX = [...targets.flatMap((t) => [t.x, t.x + t.width / 2, t.x + t.width]), 0, artboardWidth / 2, artboardWidth];
  const candidatesY = [...targets.flatMap((t) => [t.y, t.y + t.height / 2, t.y + t.height]), 0, artboardHeight / 2, artboardHeight];
  const nearest = (edges: number[], candidates: number[]): { delta: number; guide?: number } => {
    let best = Infinity, guide: number | undefined;
    for (const edge of edges) for (const candidate of candidates) { const diff = candidate - edge; if (Math.abs(diff) < Math.abs(best)) { best = diff; guide = candidate; } }
    return Math.abs(best) <= threshold ? { delta: best, guide } : { delta: 0 };
  };
  const x = nearest(edgesX, candidatesX), y = nearest(edgesY, candidatesY);
  return { dx: x.delta, dy: y.delta, ...(x.guide !== undefined ? { guideX: x.guide } : {}), ...(y.guide !== undefined ? { guideY: y.guide } : {}) };
}
export interface SpacingGap { axis: 'x' | 'y'; start: number; end: number; at: number; }
export interface SpacingResult { dx: number; dy: number; gaps: SpacingGap[]; }
export function findSpacingAdjustment(moving: Bounds, targets: Bounds[], threshold: number): SpacingResult {
  let bestX = Infinity, dx = 0, gapX: SpacingGap | null = null;
  const sortedX = [...targets].sort((a, b) => a.x - b.x);
  for (let i = 0; i < sortedX.length; i += 1) for (let j = i + 1; j < sortedX.length; j += 1) {
    const left = sortedX[i], right = sortedX[j]; if (left.x + left.width >= right.x) continue;
    const start = left.x + left.width, end = right.x; const gapLength = end - start; if (gapLength <= moving.width) continue;
    const top = Math.max(left.y, right.y, moving.y), bottom = Math.min(left.y + left.height, right.y + right.height, moving.y + moving.height); if (bottom <= top) continue;
    const offset = (start + end) / 2 - (moving.x + moving.width / 2);
    if (Math.abs(offset) <= threshold && Math.abs(offset) < Math.abs(bestX)) { bestX = offset; dx = offset; gapX = { axis: 'x', start, end, at: (top + bottom) / 2 }; }
  }
  let bestY = Infinity, dy = 0, gapY: SpacingGap | null = null;
  const sortedY = [...targets].sort((a, b) => a.y - b.y);
  for (let i = 0; i < sortedY.length; i += 1) for (let j = i + 1; j < sortedY.length; j += 1) {
    const top = sortedY[i], bottom = sortedY[j]; if (top.y + top.height >= bottom.y) continue;
    const start = top.y + top.height, end = bottom.y; const gapLength = end - start; if (gapLength <= moving.height) continue;
    const left = Math.max(top.x, bottom.x, moving.x), right = Math.min(top.x + top.width, bottom.x + bottom.width, moving.x + moving.width); if (right <= left) continue;
    const offset = (start + end) / 2 - (moving.y + moving.height / 2);
    if (Math.abs(offset) <= threshold && Math.abs(offset) < Math.abs(bestY)) { bestY = offset; dy = offset; gapY = { axis: 'y', start, end, at: (left + right) / 2 }; }
  }
  return { dx, dy, gaps: [...(gapX ? [gapX] : []), ...(gapY ? [gapY] : [])] };
}
export function clampArtboardSize(value: number): number {
  return clamp(!Number.isFinite(value) ? 1080 : Math.round(value), MIN_ARTBOARD_SIZE, MAX_ARTBOARD_SIZE);
}

export function makeTextLayer(doc: ArtDocument, x: number, y: number, width: number, text = '双击编辑文字', overrides: Partial<TextLayer> = {}): TextLayer {
  return {
    id: 'layer-' + makeLocalId(),
    kind: 'text', name: nextLayerName(doc, '文字'),
    x, y, width, height: 100, opacity: 1, visible: true, locked: false, rotation: 0,
    text, fontFamily: 'Roboto Flex', fontSize: Math.min(108, Math.max(36, Math.round(width * 0.11))), fontWeight: 800, lineHeight: 1.08, textAlign: 'left', color: { kind: 'role', role: 'on-surface' },
    ...overrides,
  };
}

export function makeShapeLayer(doc: ArtDocument, kind: 'rect' | 'ellipse', x: number, y: number, width: number, height: number): ShapeLayer {
  return {
    id: 'layer-' + makeLocalId(),
    kind, name: nextLayerName(doc, kind === 'ellipse' ? '椭圆' : '矩形'),
    x, y, width, height, opacity: 1, visible: true, locked: false, rotation: 0,
    fill: { kind: 'role', role: kind === 'ellipse' ? 'tertiary-container' : 'primary-container' },
    cornerRadius: kind === 'rect' ? 40 : 0,
  };
}

export function makeImageLayer(doc: ArtDocument, sourceId: string, name: string, x: number, y: number, width: number, height: number): ImageLayer {
  return {
    id: 'layer-' + makeLocalId(), kind: 'image', name: nextLayerName(doc, '图片 · ' + name),
    x, y, width, height, opacity: 1, visible: true, locked: false, rotation: 0, sourceId, imageFit: 'contain', cornerRadius: 0,
    blendMode: 'source-over',
  };
}

export function makeMaterialShapeLayer(doc: ArtDocument, shapeName: string, x: number, y: number, width: number, height: number): ShapeLayer {
  return {
    id: 'layer-' + makeLocalId(), kind: 'shape', name: nextLayerName(doc, shapeName), shapeName,
    x, y, width, height, opacity: 1, visible: true, locked: false, rotation: 0,
    fill: { kind: 'role', role: 'primary-container' }, cornerRadius: 0,
  };
}

function pathBounds(points: Array<{ x: number; y: number }>): Bounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 1, height: 1 };
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}
export function setPathLayerPoints(layer: PathLayer, points: Array<{ x: number; y: number }>): void {
  const bounds = pathBounds(points); layer.x = bounds.x; layer.y = bounds.y; layer.width = bounds.width; layer.height = bounds.height;
  layer.points = points.map((p) => ({ x: (p.x - bounds.x) / bounds.width, y: (p.y - bounds.y) / bounds.height }));
}
export function makePathLayer(doc: ArtDocument, points: Array<{ x: number; y: number }>, strokeWidth = 10): PathLayer {
  const bounds = pathBounds(points);
  const layer: PathLayer = { id: 'layer-' + makeLocalId(), kind: 'path', name: nextLayerName(doc, '自由手绘'), x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, opacity: 1, visible: true, locked: false, rotation: 0, points: [], stroke: { kind: 'role', role: 'primary' }, strokeWidth, pathKind: 'freehand' };
  setPathLayerPoints(layer, points); return layer;
}
export function makeLocalId(): string {
  return globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}
