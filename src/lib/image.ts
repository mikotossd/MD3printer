import { extractCdrImage, isCdrFile } from './cdr';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const EXTRACT_EDGE = 384;
export const THUMB_EDGE = 440;
export const ACCEPT_ATTR = 'image/*,.png,.jpg,.jpeg,.jfif,.pjpeg,.webp,.svg,.cdr,.gif,.avif,.bmp,.ico,.cur';
export const SUPPORTED_FORMATS_LABEL = 'PNG、JPEG、WebP、SVG、CDR、GIF、AVIF、BMP、ICO';

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png', apng: 'image/apng', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', pjpeg: 'image/jpeg', pjp: 'image/jpeg',
  webp: 'image/webp', svg: 'image/svg+xml', cdr: 'application/x-cdr', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', cur: 'image/x-icon',
};

export type ImageImportErrorCode = 'EMPTY' | 'TOO_LARGE' | 'NOT_IMAGE' | 'SVG_PARSE' | 'CDR_PARSE' | 'DECODE' | 'NO_PIXELS';

export class ImageImportError extends Error {
  readonly code: ImageImportErrorCode;
  constructor(code: ImageImportErrorCode, message: string) {
    super(message);
    this.name = 'ImageImportError';
    this.code = code;
  }
}

export interface DecodedImageAsset {
  width: number;
  height: number;
  /** RGBA pixels of a max-384px working copy, ready for Monet quantization. */
  rgba: Uint8ClampedArray;
  thumbDataUrl: string;
  fingerprint: string;
  mime: string;
  /** Normalized SVG / extracted CDR preview blob to persist in IndexedDB. */
  normalizedBlob?: Blob;
  /** Optional informational toast for converted formats (e.g. CDR preview). */
  notice?: string;
}

function extOf(name: string): string {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index + 1).toLowerCase() : '';
}

function mimeOf(file: File): string {
  const type = (file.type || '').toLowerCase();
  if (type) return type;
  return EXT_TO_MIME[extOf(file.name)] ?? 'application/octet-stream';
}

function isSvg(file: File, mime: string): boolean {
  return mime === 'image/svg+xml' || extOf(file.name) === 'svg';
}

function looksLikeImage(file: File, mime: string): boolean {
  return mime.startsWith('image/') || Boolean(EXT_TO_MIME[extOf(file.name)]);
}

function parseLength(value: string | null): number | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.endsWith('%')) return null;
  const match = trimmed.match(/^([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*(px|mm|cm|in|pt|pc)?$/);
  if (!match) return null;
  const num = parseFloat(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = match[2] ?? 'px';
  const factor = unit === 'mm' ? 3.7795275591
    : unit === 'cm' ? 37.795275591
    : unit === 'in' ? 96
    : unit === 'pt' ? 1.3333333333
    : unit === 'pc' ? 16
    : 1;
  return num * factor;
}

interface SanitizedSvg { svg: string; width: number; height: number; }

/**
 * SVG is accepted as an image, never as inline HTML. In addition to using <img> (which
 * does not run scripts), strip active/external-bearing nodes and references from the XML
 * so an imported SVG cannot phone home or embed a document. Local data: and #refs stay.
 */
export function sanitizeSvgText(input: string): SanitizedSvg {
  const doc = new DOMParser().parseFromString(input, 'image/svg+xml');
  if (doc.querySelector('parsererror') || doc.documentElement.tagName.toLowerCase() !== 'svg') {
    throw new ImageImportError('SVG_PARSE', 'SVG 解析失败：请确认它是有效的 SVG 文件。');
  }
  const svg = doc.documentElement;
  if (!svg.getAttribute('xmlns')) {
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }
  doc.querySelectorAll('script,foreignObject,iframe,object,embed,audio,video').forEach((node) => node.remove());
  const allowed = /^(#|data:image\/)/i;
  for (const element of Array.from(svg.querySelectorAll('*'))) {
    for (const attr of Array.from(element.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) element.removeAttribute(attr.name);
      else if (name === 'href' || name === 'xlink:href') {
        if (!allowed.test(attr.value.trim())) element.removeAttribute(attr.name);
      } else if (name === 'style' && /url\(\s*['\"]?(?!#|data:image\/)/i.test(attr.value)) {
        element.removeAttribute(attr.name);
      }
    }
  }
  for (const style of Array.from(svg.querySelectorAll('style'))) {
    style.textContent = (style.textContent ?? '')
      .replace(/@import[^;]+;/gi, '')
      .replace(/url\(\s*['\"]?(?!#|data:image\/)[^)]*\)/gi, 'none');
  }

  const viewBox = svg.getAttribute('viewBox');
  let viewWidth: number | null = null;
  let viewHeight: number | null = null;
  if (viewBox) {
    const numbers = viewBox.trim().split(/[\s,]+/).map(Number);
    if (numbers.length === 4 && numbers.every(Number.isFinite) && numbers[2] > 0 && numbers[3] > 0) {
      viewWidth = numbers[2]; viewHeight = numbers[3];
    }
  }
  const width = parseLength(svg.getAttribute('width')) ?? viewWidth ?? 512;
  const height = parseLength(svg.getAttribute('height')) ?? viewHeight ?? 512;
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  if (!viewBox) svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);

  return { svg: new XMLSerializer().serializeToString(svg), width, height };
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The browser could not decode this image.'));
    image.src = url;
  });
}

interface Drawable {
  source: CanvasImageSource;
  width: number;
  height: number;
  normalizedBlob?: Blob;
  cleanup: () => void;
}

async function loadDrawable(file: File, mime: string): Promise<Drawable> {
  if (isSvg(file, mime)) {
    const svg = sanitizeSvgText(await file.text());
    const blob = new Blob([svg.svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    try {
      const image = await loadHtmlImage(url);
      return { source: image, width: Math.round(svg.width), height: Math.round(svg.height), normalizedBlob: blob, cleanup: () => URL.revokeObjectURL(url) };
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  }

  // createImageBitmap with from-image applies EXIF orientation and decodes the first frame.
  if (typeof createImageBitmap !== 'undefined') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close() };
    } catch {
      // fall through to <img> for browsers whose createImageBitmap has less decoder support
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await loadHtmlImage(url);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) throw new Error('No image dimensions');
    return { source: image, width, height, cleanup: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function drawToCanvas(source: CanvasImageSource, sourceWidth: number, sourceHeight: number, edge: number): HTMLCanvasElement {
  const scale = Math.min(1, edge / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new ImageImportError('DECODE', '无法创建画布来读取这张图片。');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // A deterministic non-crypto fallback for old contexts; only used to detect source changes.
  let hash = 2166136261;
  for (const byte of new Uint8Array(buffer)) { hash ^= byte; hash = Math.imul(hash, 16777619); }
  return (hash >>> 0).toString(16);
}

export async function readImageFile(file: File): Promise<DecodedImageAsset> {
  if (!file.size) throw new ImageImportError('EMPTY', '这个文件是空的。');
  if (file.size > MAX_FILE_BYTES) throw new ImageImportError('TOO_LARGE', '图片超过 20 MB，请先压缩后再试。');
  const rawMime = mimeOf(file);
  const cdrMode = isCdrFile(file);
  if (!cdrMode && !looksLikeImage(file, rawMime)) {
    throw new ImageImportError('NOT_IMAGE', '这不是图片文件。支持 ' + SUPPORTED_FORMATS_LABEL + '，也接受浏览器能解码的其它图片格式。');
  }

  const bytes = await file.arrayBuffer();
  const fingerprint = await sha256Hex(bytes);

  let effectiveFile = file;
  let mime = rawMime;
  let normalizedBlob: Blob | undefined;
  let notice: string | undefined;

  if (cdrMode) {
    try {
      const extracted = await extractCdrImage(new Uint8Array(bytes));
      mime = extracted.mime;
      normalizedBlob = extracted.blob;
      notice = extracted.notice;
      const ext = mime === 'image/svg+xml' ? 'svg' : mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : 'bmp';
      effectiveFile = new File([extracted.blob], file.name.replace(/\.cdr$/i, '') + '.' + ext, { type: mime });
    } catch (error) {
      throw new ImageImportError('CDR_PARSE', error instanceof Error ? error.message : 'CDR 文件解析失败。');
    }
  }

  let drawable: Drawable;
  try {
    drawable = await loadDrawable(effectiveFile, mime);
  } catch (error) {
    if (error instanceof ImageImportError) throw error;
    throw new ImageImportError('DECODE', '无法读取这张图片。支持 ' + SUPPORTED_FORMATS_LABEL + '，也接受浏览器能解码的其它图片格式。');
  }

  try {
    const workCanvas = drawToCanvas(drawable.source, drawable.width, drawable.height, EXTRACT_EDGE);
    const context = workCanvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new ImageImportError('DECODE', '无法读取这张图片的像素。');
    const rgba = context.getImageData(0, 0, workCanvas.width, workCanvas.height).data;
    const thumbCanvas = drawToCanvas(drawable.source, drawable.width, drawable.height, THUMB_EDGE);
    let thumbDataUrl = thumbCanvas.toDataURL('image/webp', 0.92);
    if (!thumbDataUrl.startsWith('data:image/webp')) thumbDataUrl = thumbCanvas.toDataURL('image/png');
    return {
      width: drawable.width,
      height: drawable.height,
      rgba,
      thumbDataUrl,
      fingerprint,
      mime,
      normalizedBlob: drawable.normalizedBlob ?? normalizedBlob,
      notice,
    };
  } finally {
    drawable.cleanup();
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}
