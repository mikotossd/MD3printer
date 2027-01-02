export type VariantKey = 'expressive' | 'tonalSpot' | 'content';
export type FallbackReason = 'transparent' | 'low_chroma' | 'no_seeds';

export interface ThemeSpec {
  /** ARGB integer from Material Color Utilities. */
  seed: number;
  variant: VariantKey;
  isDark: boolean;
  sourceKind: 'image' | 'manual';
  sourceId: string | null;
  sourceLabel: string;
  /** Fingerprint of the source image when the seed was read. Used to surface stale sources. */
  sourceFingerprint?: string;
}

export interface ThemeSnapshot extends ThemeSpec {
  id: string;
  name: string;
  createdAt: number;
  /** Official CSS custom-property names (without the --md-sys-color- prefix) -> #rrggbb. */
  tokens: Record<string, string>;
}

export interface SourceRecord {
  id: string;
  name: string;
  mime: string;
  size: number;
  width: number;
  height: number;
  fingerprint: string;
  addedAt: number;
  /** 480px-ish preview, stored locally so reloads work without the original blob. */
  thumbDataUrl: string;
  seeds: number[];
  fallback: boolean;
  fallbackReason?: FallbackReason;
  replacedAt?: number;
}

export type NonePaint = { kind: 'none' };
export type SolidPaint = { kind: 'role'; role: string } | { kind: 'custom'; hex: string };
export interface GradientPaint {
  kind: 'gradient';
  gradientType: 'linear' | 'radial';
  /** Degrees clockwise from left-to-right (0 = horizontal, 90 = top-to-bottom, 135 = diagonal). */
  angle: number;
  from: SolidPaint;
  to: SolidPaint;
}
export type Paint = SolidPaint | GradientPaint | NonePaint;

export interface LayerBase {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  /** Rotation around the layer's centre, radians clockwise on screen. 0 / missing = upright. */
  rotation: number;
  /** Mirror around the layer centre; optional for old docs (missing = false). */
  flipX?: boolean;
  flipY?: boolean;
  /** Optional group membership (same id on every member). Missing = ungrouped. */
  groupId?: string;
  /** Our extension (Excalidraw core has no shadow/blur props on generic elements). */
  blur?: number;
  shadow?: boolean;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  shadowColor?: string;
  shadowOpacity?: number;
}

export interface TextLayer extends LayerBase {
  kind: 'text';
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  fontStyle?: 'normal' | 'italic';
  underline?: boolean;
  letterSpacing?: number;
  lineHeight: number;
  textAlign: 'left' | 'center' | 'right';
  color: Paint;
  /** Outline drawn with strokeText on top of the fill. */
  stroke?: Paint | null;
  strokeWidth?: number;
  strokeStyle?: StrokeStyle;
}

export type StrokeStyle = 'solid' | 'dashed' | 'dotted';

export interface ShapeLayer extends LayerBase {
  kind: 'rect' | 'ellipse' | 'shape';
  /** Name from the official Material 3 Expressive MaterialShapes set. Only used by kind 'shape'. */
  shapeName?: string;
  fill: Paint;
  cornerRadius: number;
  /** Optional outline. Missing/null means no stroke. */
  stroke?: Paint | null;
  strokeWidth?: number;
  strokeStyle?: StrokeStyle;
}

export type ImageFit = 'contain' | 'cover' | 'stretch';
export type ImageBlendMode = 'source-over' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten';

export interface ImageChromaKey {
  enabled: boolean;
  /** Target key color in #RRGGBB format. */
  color: string;
  /** 0..100 distance tolerance around key color. */
  tolerance: number;
  /** 0..100 edge feather / smoothstep width. */
  softness: number;
  /** 0..100 color despill strength on semi-transparent edges. */
  despill: number;
  /** Flood-fill only from image borders to preserve interior highlights. */
  contiguous: boolean;
}

export interface ImageAdjustments {
  /** -100..100 */
  brightness: number;
  /** -100..100 */
  contrast: number;
  /** -100..100 */
  saturation: number;
  /** -180..180 degrees */
  hue: number;
  /** -100..100 (negative = cool, positive = warm) */
  temperature: number;
  /** -100..100 */
  exposure: number;
  grayscale?: boolean;
  invert?: boolean;
}

export interface ImageCrop {
  /** Normalised source rectangle (0..1): which part of the original image is kept. */
  x: number; y: number; width: number; height: number;
}

export interface ImageLayer extends LayerBase {
  kind: 'image';
  sourceId: string;
  /** contain = whole image visible (default); cover = fill and intentionally crop; stretch = fill without crop. */
  imageFit: ImageFit;
  cornerRadius: number;
  crop?: ImageCrop | null;
  /** Optional shape mask (basic-* or MD3 Expressive MaterialShape name). */
  maskShape?: string | null;
  /** Optional frame stroke around the clipped image. */
  stroke?: Paint | null;
  strokeWidth?: number;
  strokeStyle?: StrokeStyle;
  /** Canvas compositing blend mode. */
  blendMode?: ImageBlendMode;
  /** Non-destructive chroma key / background removal. */
  chromaKey?: ImageChromaKey | null;
  /** Non-destructive color & tone adjustments. */
  adjustments?: ImageAdjustments | null;
}

export interface PathLayer extends LayerBase {
  kind: 'path';
  /** Pointer samples, normalised 0..1 to the layer's bounding box. */
  points: Array<{ x: number; y: number }>;
  stroke: Paint;
  strokeWidth: number;
  strokeStyle?: StrokeStyle;
  /** line/arrow use two editable points and draw an arrowhead; freehand is the sampled brush. */
  pathKind?: 'freehand' | 'line' | 'arrow';
}

export type Layer = TextLayer | ShapeLayer | ImageLayer | PathLayer;

export interface ArtDocument {
  width: number;
  height: number;
  background: Paint;
  layers: Layer[];
}

export interface ArtboardPage { id: string; name: string; document: ArtDocument; }

export interface PersistedState {
  schemaVersion: 2;
  sources: SourceRecord[];
  snapshots: ThemeSnapshot[];
  currentThemeId: string | null;
  document: ArtDocument;
  /** Multi-page extension: `document` mirrors the active page document. */
  pages?: ArtboardPage[];
  currentPageId?: string;
}
