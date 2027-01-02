import type { ArtDocument, ImageLayer, Layer, Paint, ShapeLayer, TextLayer } from '../types';
import { layerRotation, layerWorldBounds, paintHex, rotatePoint, solidPaintHex, type ResizeHandle, type Bounds } from './model';
import { resolveFontStack } from './fonts';
import { getProcessedImage } from './image-fx';
import { MaterialShapes, roundedPolygonToPath, type MaterialShapeName } from 'material-shapes-ts';

export interface PaintArtworkOptions { exportMode?: boolean; }

function hexToRgba(hex: string | undefined, alpha: number): string {
  const raw = (hex ?? '#000000').trim().replace(/^#/, '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const r = /^[0-9a-fA-F]{6}$/.test(full) ? parseInt(full.slice(0, 2), 16) : 0;
  const g = /^[0-9a-fA-F]{6}$/.test(full) ? parseInt(full.slice(2, 4), 16) : 0;
  const b = /^[0-9a-fA-F]{6}$/.test(full) ? parseInt(full.slice(4, 6), 16) : 0;
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

export interface ViewState { scale: number; offsetX: number; offsetY: number; fit: boolean; }
export interface ScreenRect { x: number; y: number; width: number; height: number; }
export interface HandleCenter { handle: ResizeHandle; x: number; y: number; }
export type DrawableImage = HTMLImageElement | ImageBitmap | HTMLCanvasElement;
export type ImageResolver = (sourceId: string) => DrawableImage | null;

let measureContext: CanvasRenderingContext2D | null = null;
function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureContext) return measureContext;
  if (typeof document === 'undefined') return null;
  measureContext = document.createElement('canvas').getContext('2d');
  return measureContext;
}

function clamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)); }

export function fontString(layer: Pick<TextLayer, 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle'>): string {
  const style = layer.fontStyle === 'italic' ? 'italic ' : '';
  return style + layer.fontWeight + ' ' + layer.fontSize + 'px ' + resolveFontStack(layer.fontFamily);
}

export function resolvePaintStyle(
  ctx: CanvasRenderingContext2D,
  paint: Paint,
  tokens: Record<string, string>,
  x: number,
  y: number,
  width: number,
  height: number,
): string | CanvasGradient {
  if (paint.kind !== 'gradient') return paintHex(paint, tokens);
  const fromColor = solidPaintHex(paint.from, tokens);
  const toColor = solidPaintHex(paint.to, tokens);
  if (typeof ctx.createLinearGradient !== 'function' || typeof ctx.createRadialGradient !== 'function') {
    return fromColor;
  }
  const cx = x + width / 2;
  const cy = y + height / 2;
  if (paint.gradientType === 'radial') {
    const r = Math.max(width, height) * 0.65;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(0.001, r));
    grad.addColorStop(0, fromColor);
    grad.addColorStop(1, toColor);
    return grad;
  }
  const rad = (paint.angle * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const halfSpan = (Math.abs(dx) * width + Math.abs(dy) * height) / 2;
  const grad = ctx.createLinearGradient(cx - dx * halfSpan, cy - dy * halfSpan, cx + dx * halfSpan, cy + dy * halfSpan);
  grad.addColorStop(0, fromColor);
  grad.addColorStop(1, toColor);
  return grad;
}

function measureLineWidth(ctx: CanvasRenderingContext2D, text: string, letterSpacing: number): number {
  const base = ctx.measureText(text).width;
  if (!letterSpacing || text.length <= 1) return base;
  if ('letterSpacing' in ctx) return base;
  return Math.max(0, base + letterSpacing * (text.length - 1));
}

export function wrapText(layer: Pick<TextLayer, 'text' | 'width' | 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'letterSpacing'>, context = getMeasureContext()): string[] {
  if (!context) return fallbackWrap(layer.text, layer.width, layer.fontSize);
  const spacing = layer.letterSpacing ?? 0;
  context.save();
  context.font = fontString(layer);
  if ('letterSpacing' in context) {
    (context as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = spacing + 'px';
  }
  const lines: string[] = [];
  for (const paragraph of layer.text.split('\n')) {
    if (paragraph === '') { lines.push(''); continue; }
    let current = '';
    for (const char of Array.from(paragraph)) {
      const candidate = current + char;
      if (current && measureLineWidth(context, candidate, spacing) > layer.width) {
        lines.push(current);
        current = char.trimStart();
      } else {
        current = candidate;
      }
    }
    lines.push(current);
  }
  context.restore();
  return lines;
}

function fallbackWrap(text: string, width: number, fontSize: number): string[] {
  const maxChars = Math.max(1, Math.floor(width / (fontSize * 0.58)));
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (!paragraph) { lines.push(''); continue; }
    for (let i = 0; i < paragraph.length; i += maxChars) lines.push(paragraph.slice(i, i + maxChars));
  }
  return lines;
}

export function textLayerHeight(layer: Pick<TextLayer, 'text' | 'width' | 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'letterSpacing' | 'lineHeight'>): number {
  const lines = wrapText(layer).length;
  return Math.max(layer.fontSize, Math.ceil(lines * layer.fontSize * layer.lineHeight + layer.fontSize * 0.16));
}

export function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = clamp(radius, 0, Math.min(Math.abs(width), Math.abs(height)) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawTextLayer(ctx: CanvasRenderingContext2D, layer: TextLayer, tokens: Record<string, string>): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(layer.x, layer.y, layer.width, layer.height);
  ctx.clip();
  ctx.font = fontString(layer);
  const spacing = layer.letterSpacing ?? 0;
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = spacing + 'px';
  }
  ctx.fillStyle = resolvePaintStyle(ctx, layer.color, tokens, layer.x, layer.y, layer.width, layer.height);
  ctx.textBaseline = 'top';
  ctx.textAlign = layer.textAlign;
  const lines = wrapText(layer);
  const anchorX = layer.textAlign === 'center' ? layer.x + layer.width / 2 : layer.textAlign === 'right' ? layer.x + layer.width : layer.x;
  const hasStroke = Boolean(layer.stroke && (layer.strokeWidth ?? 0) > 0);
  if (hasStroke) {
    const width = layer.strokeWidth ?? 0;
    ctx.strokeStyle = resolvePaintStyle(ctx, layer.stroke!, tokens, layer.x, layer.y, layer.width, layer.height);
    ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.setLineDash([]); ctx.lineCap = 'round';
    if (layer.strokeStyle === 'dashed') { ctx.lineCap = 'butt'; ctx.setLineDash([width * 3, width * 2]); }
    else if (layer.strokeStyle === 'dotted') ctx.setLineDash([0.1, width * 2]);
  }
  lines.forEach((line, index) => {
    const y = layer.y + index * layer.fontSize * layer.lineHeight;
    ctx.fillText(line, anchorX, y);
    if (hasStroke) ctx.strokeText(line, anchorX, y);
    if (layer.underline && line.length > 0) {
      const lineW = measureLineWidth(ctx, line, spacing);
      const ux = layer.textAlign === 'center' ? anchorX - lineW / 2 : layer.textAlign === 'right' ? anchorX - lineW : anchorX;
      const uy = y + layer.fontSize * 0.96;
      const prevStroke = ctx.strokeStyle;
      const prevWidth = ctx.lineWidth;
      const prevDash = ctx.getLineDash?.() ?? [];
      ctx.save();
      ctx.strokeStyle = resolvePaintStyle(ctx, layer.color, tokens, layer.x, layer.y, layer.width, layer.height);
      ctx.lineWidth = Math.max(1.5, layer.fontSize * 0.06);
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(ux, uy);
      ctx.lineTo(ux + lineW, uy);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = prevStroke;
      ctx.lineWidth = prevWidth;
      if (ctx.setLineDash) ctx.setLineDash(prevDash);
    }
  });
  ctx.restore();
}
const materialShapePathCache = new Map<string, string>();

/** Official Material 3 Expressive shape geometry, normalized to a 0..1 box. */
export function getMaterialShapePathData(name: string): string | null {
  const cached = materialShapePathCache.get(name); if (cached) return cached;
  try {
    const path = roundedPolygonToPath(MaterialShapes.byName(name as MaterialShapeName)).toSvgPathData();
    materialShapePathCache.set(name, path); return path;
  } catch { return null; }
}

export const MATERIAL_SHAPE_NAMES: readonly string[] = MaterialShapes.names;

export function basicShapePathData(name: string): string | null {
  const poly = (pts: number[][]): string => 'M' + pts.map((p) => p[0].toFixed(3) + ' ' + p[1].toFixed(3)).join('L') + 'Z';
  if (name === 'basic-rect') return 'M0 0H1V1H0Z';
  if (name === 'basic-roundrect') return 'M0.14 0H0.86Q1 0 1 0.14V0.86Q1 1 0.86 1H0.14Q0 1 0 0.86V0.14Q0 0 0.14 0Z';
  if (name === 'basic-ellipse') return 'M0.5 0A0.5 0.5 0 1 0 0.5 1A0.5 0.5 0 1 0 0.5 0Z';
  if (name === 'basic-diamond') return poly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]);
  if (name === 'basic-triangle') return poly([[0.5, 0], [1, 1], [0, 1]]);
  if (name === 'basic-pentagon' || name === 'basic-hexagon') { const n = name.endsWith('pentagon') ? 5 : 6; const pts = Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI * 2 / n; return [0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5]; }); return poly(pts); }
  if (name === 'basic-star') { const pts: number[][] = []; for (let i = 0; i < 10; i += 1) { const a = -Math.PI / 2 + i * Math.PI / 5; const radius = i % 2 === 0 ? 0.5 : 0.22; pts.push([0.5 + Math.cos(a) * radius, 0.5 + Math.sin(a) * radius]); } return poly(pts); }
  if (name === 'basic-line') return 'M0.06 0.5H0.94';
  if (name === 'basic-arrow') return 'M0.06 0.5H0.94M0.66 0.26L0.94 0.5L0.66 0.74';
  if (name === 'basic-curve') return 'M0.05 0.55C0.24 0.12 0.42 0.88 0.6 0.5S0.84 0.35 0.95 0.5';
  return null;
}
function strokeShapeLayerPath(ctx: CanvasRenderingContext2D, layer: ShapeLayer, tokens: Record<string, string>, widthScale = 1, path?: Path2D): void {
  const width = layer.strokeWidth ?? 0; if (width <= 0 || !layer.stroke) return;
  ctx.strokeStyle = paintHex(layer.stroke, tokens); ctx.lineWidth = width * widthScale; ctx.lineJoin = 'round'; ctx.setLineDash([]); ctx.lineCap = 'butt';
  if (layer.strokeStyle === 'dashed') ctx.setLineDash([width * widthScale * 3, width * widthScale * 2]);
  else if (layer.strokeStyle === 'dotted') { ctx.lineCap = 'round'; ctx.setLineDash([0.1, width * widthScale * 2]); }
  if (path) ctx.stroke(path); else ctx.stroke();
}
function drawBasicShapeLayer(ctx: CanvasRenderingContext2D, layer: ShapeLayer, tokens: Record<string, string>): void {
  const name = layer.shapeName ?? '';
  const noFill = layer.fill.kind === 'none';
  const paintStyle = noFill ? 'transparent' : resolvePaintStyle(ctx, layer.fill, tokens, layer.x, layer.y, layer.width, layer.height);
  if (name === 'basic-rect' || name === 'basic-roundrect') { roundedRectPath(ctx, layer.x, layer.y, layer.width, layer.height, layer.cornerRadius); if (!noFill) { ctx.fillStyle = paintStyle; ctx.fill(); } strokeShapeLayerPath(ctx, layer, tokens); return; }
  if (name === 'basic-ellipse') { ctx.beginPath(); ctx.ellipse(layer.x + layer.width / 2, layer.y + layer.height / 2, layer.width / 2, layer.height / 2, 0, 0, Math.PI * 2); if (!noFill) { ctx.fillStyle = paintStyle; ctx.fill(); } strokeShapeLayerPath(ctx, layer, tokens); return; }
  if (name === 'basic-line' || name === 'basic-arrow' || name === 'basic-curve') {
    const x = layer.x, y = layer.y, w = layer.width, h = layer.height; ctx.strokeStyle = noFill ? (tokens.primary ?? '#6750a4') : paintHex(layer.fill, tokens); ctx.lineWidth = Math.max(4, Math.min(w, h) * 0.09); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
    if (name === 'basic-line') { ctx.moveTo(x + w * 0.06, y + h * 0.5); ctx.lineTo(x + w * 0.94, y + h * 0.5); ctx.stroke(); }
    else if (name === 'basic-arrow') { ctx.moveTo(x + w * 0.06, y + h * 0.5); ctx.lineTo(x + w * 0.94, y + h * 0.5); ctx.moveTo(x + w * 0.66, y + h * 0.26); ctx.lineTo(x + w * 0.94, y + h * 0.5); ctx.lineTo(x + w * 0.66, y + h * 0.74); ctx.stroke(); }
    else { ctx.moveTo(x + w * 0.05, y + h * 0.55); ctx.bezierCurveTo(x + w * 0.24, y + h * 0.12, x + w * 0.42, y + h * 0.88, x + w * 0.6, y + h * 0.5); ctx.bezierCurveTo(x + w * 0.72, y + h * 0.26, x + w * 0.84, y + h * 0.35, x + w * 0.95, y + h * 0.5); ctx.stroke(); }
    return;
  }
  const pathData = basicShapePathData(name);
  if (pathData && typeof Path2D !== 'undefined') { const path = new Path2D(pathData); ctx.save(); ctx.translate(layer.x, layer.y); ctx.scale(layer.width, layer.height); if (!noFill) { ctx.fillStyle = resolvePaintStyle(ctx, layer.fill, tokens, 0, 0, 1, 1); ctx.fill(path); } strokeShapeLayerPath(ctx, layer, tokens, 1 / Math.min(layer.width, layer.height), path); ctx.restore(); }
  else { roundedRectPath(ctx, layer.x, layer.y, layer.width, layer.height, Math.min(layer.width, layer.height) * 0.25); if (!noFill) { ctx.fillStyle = paintStyle; ctx.fill(); } strokeShapeLayerPath(ctx, layer, tokens); }
}
function drawShapeLayer(ctx: CanvasRenderingContext2D, layer: ShapeLayer, tokens: Record<string, string>): void {
  const noFill = layer.fill.kind === 'none';
  ctx.save();
  if (!noFill) ctx.fillStyle = resolvePaintStyle(ctx, layer.fill, tokens, layer.x, layer.y, layer.width, layer.height);
  if (layer.kind === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(layer.x + layer.width / 2, layer.y + layer.height / 2, layer.width / 2, layer.height / 2, 0, 0, Math.PI * 2);
    if (!noFill) ctx.fill(); strokeShapeLayerPath(ctx, layer, tokens);
  } else if (layer.kind === 'shape') {
    if (layer.shapeName?.startsWith('basic-')) { drawBasicShapeLayer(ctx, layer, tokens); ctx.restore(); return; }
    const pathData = getMaterialShapePathData(layer.shapeName ?? 'Circle');
    if (pathData && typeof Path2D !== 'undefined') {
      const path = new Path2D(pathData);
      ctx.save(); ctx.translate(layer.x, layer.y); ctx.scale(layer.width, layer.height);
      if (!noFill) { ctx.fillStyle = resolvePaintStyle(ctx, layer.fill, tokens, 0, 0, 1, 1); ctx.fill(path); }
      strokeShapeLayerPath(ctx, layer, tokens, 1 / Math.min(layer.width, layer.height), path); ctx.restore();
    } else if (pathData) {
      // For non-browser test contexts without Path2D: keep the layer measurable and visible as a rounded box.
      roundedRectPath(ctx, layer.x, layer.y, layer.width, layer.height, Math.min(layer.width, layer.height) * 0.25); if (!noFill) ctx.fill(); strokeShapeLayerPath(ctx, layer, tokens);
    }
  } else {
    roundedRectPath(ctx, layer.x, layer.y, layer.width, layer.height, layer.cornerRadius);
    if (!noFill) ctx.fill(); strokeShapeLayerPath(ctx, layer, tokens);
  }
  ctx.restore();
}

export function getShapeMaskPathData(name: string): string | null {
  if (name.startsWith('basic-')) return basicShapePathData(name);
  return getMaterialShapePathData(name);
}

function drawImageLayer(ctx: CanvasRenderingContext2D, layer: ImageLayer, tokens: Record<string, string>, getImage: ImageResolver, options?: PaintArtworkOptions): void {
  const rawImage = getImage(layer.sourceId);
  const image = rawImage ? getProcessedImage(layer.sourceId, rawImage, layer, options?.exportMode ? 4096 : 1200) : null;
  const maskData = layer.maskShape ? getShapeMaskPathData(layer.maskShape) : null;
  const maskPath = maskData && typeof Path2D !== 'undefined' ? new Path2D(maskData) : null;

  ctx.save();
  if (layer.blendMode && layer.blendMode !== 'source-over') {
    ctx.globalCompositeOperation = layer.blendMode;
  }
  if (maskPath) {
    ctx.translate(layer.x, layer.y);
    ctx.scale(layer.width, layer.height);
    ctx.clip(maskPath);
    ctx.scale(1 / Math.max(1, layer.width), 1 / Math.max(1, layer.height));
    ctx.translate(-layer.x, -layer.y);
  } else {
    roundedRectPath(ctx, layer.x, layer.y, layer.width, layer.height, layer.cornerRadius);
    ctx.clip();
  }
  if (image && image.width > 0 && image.height > 0) {
    const fit = layer.imageFit ?? 'contain';
    const crop = layer.crop ?? { x: 0, y: 0, width: 1, height: 1 };
    const sx = crop.x * image.width, sy = crop.y * image.height; const sw = crop.width * image.width, sh = crop.height * image.height;
    if (fit === 'stretch') ctx.drawImage(image, sx, sy, sw, sh, layer.x, layer.y, layer.width, layer.height);
    else if (fit === 'cover') { const scale = Math.max(layer.width / sw, layer.height / sh); const sourceWidth = layer.width / scale, sourceHeight = layer.height / scale; ctx.drawImage(image, sx + (sw - sourceWidth) / 2, sy + (sh - sourceHeight) / 2, sourceWidth, sourceHeight, layer.x, layer.y, layer.width, layer.height); }
    else { const scale = Math.min(layer.width / sw, layer.height / sh); const drawWidth = sw * scale, drawHeight = sh * scale; ctx.drawImage(image, sx, sy, sw, sh, layer.x + (layer.width - drawWidth) / 2, layer.y + (layer.height - drawHeight) / 2, drawWidth, drawHeight); }
  } else {
    ctx.fillStyle = tokens['surface-container-highest'] ?? '#e6e0e9';
    ctx.fillRect(layer.x, layer.y, layer.width, layer.height);
    ctx.fillStyle = tokens['on-surface-variant'] ?? '#49454f';
    ctx.font = '600 28px "Noto Sans SC", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('图片加载中…', layer.x + layer.width / 2, layer.y + layer.height / 2);
  }
  ctx.restore();
  if (layer.stroke && (layer.strokeWidth ?? 0) > 0) {
    const width = layer.strokeWidth ?? 0;
    ctx.save();
    ctx.strokeStyle = paintHex(layer.stroke, tokens);
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    if (maskPath) {
      const scale = Math.min(layer.width, layer.height);
      const sw = width / Math.max(1, scale);
      ctx.translate(layer.x, layer.y);
      ctx.scale(layer.width, layer.height);
      ctx.lineWidth = sw;
      if (layer.strokeStyle === 'dashed') { ctx.lineCap = 'butt'; ctx.setLineDash([sw * 3, sw * 2]); }
      else if (layer.strokeStyle === 'dotted') ctx.setLineDash([0.001, sw * 2]);
      ctx.stroke(maskPath);
    } else {
      roundedRectPath(ctx, layer.x, layer.y, layer.width, layer.height, layer.cornerRadius);
      ctx.lineWidth = width;
      if (layer.strokeStyle === 'dashed') { ctx.lineCap = 'butt'; ctx.setLineDash([width * 3, width * 2]); }
      else if (layer.strokeStyle === 'dotted') ctx.setLineDash([0.1, width * 2]);
      ctx.stroke();
    }
    ctx.restore();
  }
}
function drawPathLayer(ctx: CanvasRenderingContext2D, layer: Layer, tokens: Record<string, string>): void {
  if (layer.kind !== 'path') return;
  const pts = layer.points.map((p) => ({ x: layer.x + p.x * layer.width, y: layer.y + p.y * layer.height }));
  if (!pts.length) return;
  ctx.save(); ctx.strokeStyle = paintHex(layer.stroke, tokens); ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = layer.strokeWidth; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.setLineDash([]); if (layer.strokeStyle === 'dashed') { ctx.lineCap = 'butt'; ctx.setLineDash([layer.strokeWidth * 3, layer.strokeWidth * 2]); } else if (layer.strokeStyle === 'dotted') ctx.setLineDash([0.1, layer.strokeWidth * 2]);
  if (pts.length === 1) { ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, layer.strokeWidth / 2, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return; }
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  if (layer.pathKind === 'line' || layer.pathKind === 'arrow') { for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y); }
  else { for (let i = 1; i < pts.length - 1; i += 1) { const midX = (pts[i].x + pts[i + 1].x) / 2, midY = (pts[i].y + pts[i + 1].y) / 2; ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY); } ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y); }
  ctx.stroke();
  if (layer.pathKind === 'arrow' && pts.length >= 2) {
    const last = pts[pts.length - 1], prev = pts[pts.length - 2]; const dx = last.x - prev.x, dy = last.y - prev.y; const len = Math.hypot(dx, dy);
    if (len > 0.001) { const ux = dx / len, uy = dy / len; const size = Math.max(layer.strokeWidth * 3.4, Math.min(layer.width, layer.height) * 0.26); const bx = last.x - ux * size, by = last.y - uy * size; const px = -uy * size * 0.55, py = ux * size * 0.55; ctx.beginPath(); ctx.moveTo(bx + px, by + py); ctx.lineTo(last.x, last.y); ctx.lineTo(bx - px, by - py); ctx.stroke(); }
  }
  ctx.restore();
}
export function paintArtwork(ctx: CanvasRenderingContext2D, doc: ArtDocument, tokens: Record<string, string>, getImage: ImageResolver, options?: PaintArtworkOptions): void {
  ctx.save();
  if (doc.background.kind !== 'none') {
    ctx.fillStyle = resolvePaintStyle(ctx, doc.background, tokens, 0, 0, doc.width, doc.height);
    ctx.fillRect(0, 0, doc.width, doc.height);
  }
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    ctx.save();
    ctx.globalAlpha = clamp(layer.opacity, 0, 1);
    if (layer.blur) ctx.filter = 'blur(' + layer.blur + 'px)';
    if (layer.shadow) {
      ctx.shadowColor = hexToRgba(layer.shadowColor, layer.shadowOpacity ?? 0.28);
      ctx.shadowBlur = layer.shadowBlur ?? 20;
      ctx.shadowOffsetX = layer.shadowOffsetX ?? 0;
      ctx.shadowOffsetY = layer.shadowOffsetY ?? 12;
    }
    const rotation = layerRotation(layer);
    const fx = layer.flipX ? -1 : 1, fy = layer.flipY ? -1 : 1;
    if (rotation || fx < 0 || fy < 0) { ctx.translate(layer.x + layer.width / 2, layer.y + layer.height / 2); ctx.rotate(rotation); ctx.scale(fx, fy); ctx.translate(-(layer.x + layer.width / 2), -(layer.y + layer.height / 2)); }
    if (layer.kind === 'text') drawTextLayer(ctx, layer, tokens);
    else if (layer.kind === 'image') drawImageLayer(ctx, layer, tokens, getImage, options);
    else if (layer.kind === 'path') drawPathLayer(ctx, layer, tokens);
    else drawShapeLayer(ctx, layer, tokens);
    ctx.restore();
  }
  ctx.restore();
}

export function layerScreenRect(layer: Layer, view: ViewState): ScreenRect {
  return { x: view.offsetX + layer.x * view.scale, y: view.offsetY + layer.y * view.scale, width: layer.width * view.scale, height: layer.height * view.scale };
}

export function getHandleCenters(rect: ScreenRect): HandleCenter[] {
  const midX = rect.x + rect.width / 2; const midY = rect.y + rect.height / 2;
  const right = rect.x + rect.width; const bottom = rect.y + rect.height;
  return [
    { handle: 'nw', x: rect.x, y: rect.y }, { handle: 'n', x: midX, y: rect.y }, { handle: 'ne', x: right, y: rect.y },
    { handle: 'e', x: right, y: midY }, { handle: 'se', x: right, y: bottom }, { handle: 's', x: midX, y: bottom },
    { handle: 'sw', x: rect.x, y: bottom }, { handle: 'w', x: rect.x, y: midY },
  ];
}

export const ROTATION_HANDLE_GAP = 26;
export function getEditablePathNodeIndices(layer: Layer): number[] {
  if (layer.kind !== 'path') return []; const count = layer.points.length; if (!count) return [];
  if (count <= 48) return layer.points.map((_, index) => index);
  const step = Math.ceil(count / 48); const indices: number[] = [];
  for (let index = 0; index < count; index += step) indices.push(index);
  if (indices[indices.length - 1] !== count - 1) indices.push(count - 1);
  return indices;
}
export function getPathNodeScreenPoint(layer: Layer, index: number, view: ViewState): { x: number; y: number } | null {
  if (layer.kind !== 'path') return null; const point = layer.points[index]; if (!point) return null;
  let x = layer.x + point.x * layer.width, y = layer.y + point.y * layer.height;
  const angle = layerRotation(layer); if (angle) { const p = rotatePoint(x, y, layer.x + layer.width / 2, layer.y + layer.height / 2, angle); x = p.x; y = p.y; }
  return { x: view.offsetX + x * view.scale, y: view.offsetY + y * view.scale };
}
export function hitPathSegment(layer: Layer, view: ViewState, screenX: number, screenY: number, radius = 12): { index: number; t: number } | null {
  if (layer.kind !== 'path' || layer.points.length < 2) return null; let best: { index: number; t: number } | null = null, bestDistance = radius;
  for (let index = 0; index < layer.points.length - 1; index += 1) {
    const a = getPathNodeScreenPoint(layer, index, view), b = getPathNodeScreenPoint(layer, index + 1, view); if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y; const lengthSq = dx * dx + dy * dy; if (lengthSq < 0.0001) continue;
    const t = Math.max(0, Math.min(1, ((screenX - a.x) * dx + (screenY - a.y) * dy) / lengthSq)); const distance = Math.hypot(screenX - (a.x + dx * t), screenY - (a.y + dy * t));
    if (distance <= bestDistance) { bestDistance = distance; best = { index, t }; }
  }
  return best;
}
export function hitPathNode(layer: Layer, view: ViewState, screenX: number, screenY: number, radius = 11): number | null {
  if (layer.kind !== 'path') return null;
  let best: number | null = null, bestDistance = radius;
  for (const index of getEditablePathNodeIndices(layer)) { const point = getPathNodeScreenPoint(layer, index, view); if (!point) continue; const distance = Math.hypot(screenX - point.x, screenY - point.y); if (distance <= bestDistance) { bestDistance = distance; best = index; } }
  return best;
}
export function getLayerHandleCenters(layer: Layer, view: ViewState): HandleCenter[] {
  const rect = layerScreenRect(layer, view); const angle = layerRotation(layer);
  const centerX = rect.x + rect.width / 2, centerY = rect.y + rect.height / 2;
  return getHandleCenters(rect).map((center) => { const p = rotatePoint(center.x, center.y, centerX, centerY, angle); return { handle: center.handle, x: p.x, y: p.y }; });
}
export function getRotateHandleCenter(layer: Layer, view: ViewState): { x: number; y: number } {
  const rect = layerScreenRect(layer, view);
  return rotatePoint(rect.x + rect.width / 2, rect.y - ROTATION_HANDLE_GAP, rect.x + rect.width / 2, rect.y + rect.height / 2, layerRotation(layer));
}
export function hitRotateHandle(layer: Layer, view: ViewState, screenX: number, screenY: number, radius = 14): boolean {
  const center = getRotateHandleCenter(layer, view);
  return Math.hypot(screenX - center.x, screenY - center.y) <= radius;
}
export function hitResizeHandle(layer: Layer, view: ViewState, screenX: number, screenY: number, radius = 13): ResizeHandle | null {
  for (const center of getLayerHandleCenters(layer, view)) {
    if (Math.abs(screenX - center.x) <= radius && Math.abs(screenY - center.y) <= radius) return center.handle;
  }
  return null;
}

export const FRAME_RESIZE_HANDLES: readonly ResizeHandle[] = ['e', 's', 'se'];
export function artboardScreenRect(doc: ArtDocument, view: ViewState): ScreenRect {
  return { x: view.offsetX, y: view.offsetY, width: doc.width * view.scale, height: doc.height * view.scale };
}
export function getFrameResizeHandleCenters(doc: ArtDocument, view: ViewState): HandleCenter[] {
  return getHandleCenters(artboardScreenRect(doc, view)).filter((center) => FRAME_RESIZE_HANDLES.includes(center.handle));
}
/** Only the right / bottom edges + bottom-right corner can be dragged (top-left anchored canvas). */
export function hitFrameResizeHandle(doc: ArtDocument, view: ViewState, screenX: number, screenY: number): ResizeHandle | null {
  const rect = artboardScreenRect(doc, view); const edge = 9;
  const inY = screenY >= rect.y - edge && screenY <= rect.y + rect.height + edge;
  const inX = screenX >= rect.x - edge && screenX <= rect.x + rect.width + edge;
  if (screenX >= rect.x + rect.width - edge && screenX <= rect.x + rect.width + edge && inY) return screenY >= rect.y + rect.height - edge ? 'se' : 'e';
  if (screenY >= rect.y + rect.height - edge && screenY <= rect.y + rect.height + edge && inX) return 's';
  return null;
}
export function fitView(doc: ArtDocument, viewportWidth: number, viewportHeight: number, padding = 46): ViewState {
  const scale = Math.max(0.05, Math.min(2, (viewportWidth - padding * 2) / doc.width, (viewportHeight - padding * 2) / doc.height));
  return { scale, offsetX: (viewportWidth - doc.width * scale) / 2, offsetY: (viewportHeight - doc.height * scale) / 2, fit: true };
}

/** Draws the whole editor view (artboard + selection overlay), sized to the CSS box at devicePixelRatio. */
export function drawEditorCanvas(canvas: HTMLCanvasElement, doc: ArtDocument, tokens: Record<string, string>, getImage: ImageResolver, view: ViewState, selectedId: string | null, showFrameHandles = false, selectedIds: string[] = selectedId ? [selectedId] : [], hoveredId: string | null = null, marquee: Bounds | null = null, guides: { x?: number; y?: number; gaps?: Array<{ axis: 'x' | 'y'; start: number; end: number; at: number }> } | null = null): void {
  const cssWidth = canvas.clientWidth; const cssHeight = canvas.clientHeight;
  if (!cssWidth || !cssHeight) return;
  const dpr = clamp(window.devicePixelRatio || 1, 1, 3);
  const pixelWidth = Math.round(cssWidth * dpr); const pixelHeight = Math.round(cssHeight * dpr);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  ctx.fillStyle = tokens['surface-container-low'] ?? '#f1ecf4';
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  // Soft artboard shadow, with a subtle outer ring so dark-mode artboards stay distinct.
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, .30)'; ctx.shadowBlur = 32; ctx.shadowOffsetY = 12;
  ctx.fillStyle = tokens.surface ?? '#fff';
  roundedRectPath(ctx, view.offsetX, view.offsetY, doc.width * view.scale, doc.height * view.scale, Math.max(4, 12 * view.scale));
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(view.offsetX, view.offsetY);
  ctx.scale(view.scale, view.scale);
  ctx.beginPath(); ctx.rect(0, 0, doc.width, doc.height); ctx.clip();
  paintArtwork(ctx, doc, tokens, getImage);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = tokens.outline ?? tokens['outline-variant'] ?? '#cac4d0';
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(view.offsetX, view.offsetY, doc.width * view.scale, doc.height * view.scale);
  ctx.restore();

  const selected = selectedId ? doc.layers.find((layer) => layer.id === selectedId) : null;
  if (!selected && showFrameHandles) {
    const rect = artboardScreenRect(doc, view);
    ctx.save();
    ctx.strokeStyle = tokens.primary ?? '#6750a4'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 5]);
    ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
    ctx.setLineDash([]);
    for (const center of getFrameResizeHandleCenters(doc, view)) {
      ctx.fillStyle = tokens['surface-container-lowest'] ?? '#ffffff';
      ctx.strokeStyle = tokens.primary ?? '#6750a4'; ctx.lineWidth = 2;
      roundedRectPath(ctx, center.x - 6, center.y - 6, 12, 12, 3); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = tokens.primary ?? '#6750a4';
    ctx.font = '700 11px "Noto Sans SC", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText('画板 · 拖右边 / 下边 / 右下角改大小', rect.x, rect.y - 7);
    ctx.restore();
  }
  if (selected && selectedIds.length <= 1) {
    const corners = getLayerHandleCenters(selected, view).filter((center) => ['nw', 'ne', 'se', 'sw'].includes(center.handle));
    const rotateCenter = getRotateHandleCenter(selected, view);
    const topMid = getLayerHandleCenters(selected, view).find((center) => center.handle === 'n')!;
    ctx.save();
    ctx.strokeStyle = tokens.primary ?? '#6750a4';
    ctx.lineWidth = 2; ctx.setLineDash([]);
    ctx.beginPath(); corners.forEach((point, index) => { if (index === 0) ctx.moveTo(point.x, point.y); else ctx.lineTo(point.x, point.y); }); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(topMid.x, topMid.y); ctx.lineTo(rotateCenter.x, rotateCenter.y); ctx.stroke();
    for (const center of getLayerHandleCenters(selected, view)) {
      ctx.fillStyle = tokens['surface-container-lowest'] ?? '#ffffff';
      ctx.strokeStyle = tokens.primary ?? '#6750a4'; ctx.lineWidth = 2;
      roundedRectPath(ctx, center.x - 5, center.y - 5, 10, 10, 3); ctx.fill(); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(rotateCenter.x, rotateCenter.y, 10, 0, Math.PI * 2);
    ctx.fillStyle = tokens['surface-container-lowest'] ?? '#ffffff'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = tokens.primary ?? '#6750a4'; ctx.font = '700 15px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('↻', rotateCenter.x, rotateCenter.y + 1);
    ctx.restore();
  }
  if (selected && selected.kind === 'path' && selectedIds.length <= 1) {
    ctx.save(); ctx.fillStyle = tokens['surface-container-lowest'] ?? '#ffffff'; ctx.strokeStyle = tokens.primary ?? '#6750a4'; ctx.lineWidth = 1.5; ctx.setLineDash([]);
    for (const index of getEditablePathNodeIndices(selected)) { const point = getPathNodeScreenPoint(selected, index, view); if (!point) continue; ctx.beginPath(); ctx.arc(point.x, point.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  }
  if (selectedIds.length > 1) {
    ctx.save(); ctx.strokeStyle = tokens.primary ?? '#6750a4'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
    for (const id of selectedIds) {
      const layer = doc.layers.find((item) => item.id === id); if (!layer) continue;
      const corners = getLayerHandleCenters(layer, view).filter((center) => ['nw', 'ne', 'se', 'sw'].includes(center.handle));
      ctx.beginPath(); corners.forEach((point, index) => { if (index === 0) ctx.moveTo(point.x, point.y); else ctx.lineTo(point.x, point.y); }); ctx.closePath(); ctx.stroke();
    }
    ctx.restore();
    const boxes = selectedIds.map((id) => doc.layers.find((layer) => layer.id === id)).filter((layer): layer is Layer => Boolean(layer)).map((layer) => layerWorldBounds(layer));
    if (boxes.length) {
      const bx = Math.min(...boxes.map((b) => b.x)), by = Math.min(...boxes.map((b) => b.y));
      const bw = Math.max(...boxes.map((b) => b.x + b.width)) - bx, bh = Math.max(...boxes.map((b) => b.y + b.height)) - by;
      const rect: ScreenRect = { x: view.offsetX + bx * view.scale, y: view.offsetY + by * view.scale, width: bw * view.scale, height: bh * view.scale };
      const rotateCenter = { x: rect.x + rect.width / 2, y: rect.y - ROTATION_HANDLE_GAP };
      ctx.save(); ctx.strokeStyle = tokens.primary ?? '#6750a4'; ctx.lineWidth = 2; ctx.setLineDash([]); ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
      ctx.beginPath(); ctx.moveTo(rect.x + rect.width / 2, rect.y); ctx.lineTo(rotateCenter.x, rotateCenter.y); ctx.stroke();
      for (const center of getHandleCenters(rect)) { ctx.fillStyle = tokens['surface-container-lowest'] ?? '#ffffff'; roundedRectPath(ctx, center.x - 5, center.y - 5, 10, 10, 3); ctx.fill(); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(rotateCenter.x, rotateCenter.y, 10, 0, Math.PI * 2); ctx.fillStyle = tokens['surface-container-lowest'] ?? '#ffffff'; ctx.fill(); ctx.stroke();
      ctx.fillStyle = tokens.primary ?? '#6750a4'; ctx.font = '700 15px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('↻', rotateCenter.x, rotateCenter.y + 1); ctx.restore();
    }
  }
  if (hoveredId && !selectedIds.includes(hoveredId)) {
    const hovered = doc.layers.find((layer) => layer.id === hoveredId);
    if (hovered) {
      const corners = getLayerHandleCenters(hovered, view).filter((center) => ['nw', 'ne', 'se', 'sw'].includes(center.handle));
      ctx.save(); ctx.strokeStyle = tokens.primary ?? '#6750a4'; ctx.globalAlpha = .55; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
      ctx.beginPath(); corners.forEach((point, index) => { if (index === 0) ctx.moveTo(point.x, point.y); else ctx.lineTo(point.x, point.y); }); ctx.closePath(); ctx.stroke(); ctx.restore();
    }
  }
  if (marquee) {
    ctx.save(); ctx.fillStyle = tokens.primary ?? '#6750a4'; ctx.globalAlpha = .10; ctx.fillRect(view.offsetX + marquee.x * view.scale, view.offsetY + marquee.y * view.scale, marquee.width * view.scale, marquee.height * view.scale);
    ctx.globalAlpha = 1; ctx.strokeStyle = tokens.primary ?? '#6750a4'; ctx.lineWidth = 1.5; ctx.strokeRect(view.offsetX + marquee.x * view.scale, view.offsetY + marquee.y * view.scale, marquee.width * view.scale, marquee.height * view.scale); ctx.restore();
  }
  if (guides) { ctx.save(); ctx.strokeStyle = tokens.primary ?? '#6750a4'; ctx.lineWidth = 1.25; ctx.setLineDash([]);
    if (guides.gaps) for (const gap of guides.gaps) {
      if (gap.axis === 'x') { const gy = view.offsetY + gap.at * view.scale, x1 = view.offsetX + gap.start * view.scale, x2 = view.offsetX + gap.end * view.scale; ctx.beginPath(); ctx.moveTo(x1, gy); ctx.lineTo(x2, gy); ctx.moveTo(x1, gy - 4); ctx.lineTo(x1, gy + 4); ctx.moveTo(x2, gy - 4); ctx.lineTo(x2, gy + 4); ctx.stroke(); ctx.font = '700 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillStyle = tokens.primary ?? '#6750a4'; ctx.fillText('等距', (x1 + x2) / 2, gy - 5); }
      else { const gx = view.offsetX + gap.at * view.scale, y1 = view.offsetY + gap.start * view.scale, y2 = view.offsetY + gap.end * view.scale; ctx.beginPath(); ctx.moveTo(gx, y1); ctx.lineTo(gx, y2); ctx.moveTo(gx - 4, y1); ctx.lineTo(gx + 4, y1); ctx.moveTo(gx - 4, y2); ctx.lineTo(gx + 4, y2); ctx.stroke(); ctx.font = '700 11px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = tokens.primary ?? '#6750a4'; ctx.fillText('等距', gx + 7, (y1 + y2) / 2); }
    }
    if (typeof guides.x === 'number') { const gx = view.offsetX + guides.x * view.scale; ctx.beginPath(); ctx.moveTo(gx, view.offsetY); ctx.lineTo(gx, view.offsetY + doc.height * view.scale); ctx.stroke(); }
    if (typeof guides.y === 'number') { const gy = view.offsetY + guides.y * view.scale; ctx.beginPath(); ctx.moveTo(view.offsetX, gy); ctx.lineTo(view.offsetX + doc.width * view.scale, gy); ctx.stroke(); }
    ctx.restore(); }
}
