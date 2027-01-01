import {
  Hct,
  MaterialDynamicColors,
  SchemeContent,
  SchemeExpressive,
  SchemeTonalSpot,
  hexFromArgb,
} from '@material/material-color-utilities';
import type { ThemeSnapshot, ThemeSpec, VariantKey } from '../types';
import { seedHex } from './monet';

export interface VariantInfo {
  key: VariantKey;
  label: string;
  tag: string;
  description: string;
}

export const VARIANTS: VariantInfo[] = [
  { key: 'expressive', label: 'Expressive', tag: '主推', description: '更有表情：色相更跳，容器之间的对比更明显。' },
  { key: 'tonalSpot', label: '标准 Material You', tag: '稳妥', description: '最接近系统动态配色：顺着量化种子的色相，平衡、耐看。' },
  { key: 'content', label: '贴近原图', tag: '含蓄', description: '尽量保留原图的色调关系，更轻、更克制。' },
];

export function variantLabel(variant: VariantKey): string {
  return VARIANTS.find((v) => v.key === variant)?.label ?? variant;
}

type SchemeCtor = new (hct: Hct, isDark: boolean, contrastLevel: number) => unknown;
const SCHEME_CTORS: Record<VariantKey, SchemeCtor> = {
  expressive: SchemeExpressive as unknown as SchemeCtor,
  tonalSpot: SchemeTonalSpot as unknown as SchemeCtor,
  content: SchemeContent as unknown as SchemeCtor,
};

interface DynamicColorLike { getArgb(scheme: unknown): number | undefined; }
const mdc = new MaterialDynamicColors();
const prototype = Object.getPrototypeOf(mdc) as Record<string, unknown>;

/** All zero-argument DynamicColor getters on MaterialDynamicColors, minus palette key helpers. */
const ROLE_METHODS: string[] = Object.getOwnPropertyNames(prototype).filter((name) => {
  if (name === 'constructor' || name === 'highestSurface') return false;
  if (name.endsWith('PaletteKeyColor')) return false;
  const value = (mdc as unknown as Record<string, unknown>)[name];
  return typeof value === 'function' && (value as (...args: unknown[]) => unknown).length === 0;
});

export function toCssRole(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

const tokenCache = new Map<string, Readonly<Record<string, string>>>();

export function buildTokens(seed: number, variant: VariantKey, isDark: boolean): Record<string, string> {
  const key = seed + '|' + variant + '|' + String(isDark);
  const cached = tokenCache.get(key);
  if (cached) return { ...cached };

  const Scheme = SCHEME_CTORS[variant];
  const scheme = new Scheme(Hct.fromInt(seed), isDark, 0);
  const tokens: Record<string, string> = {};
  for (const methodName of ROLE_METHODS) {
    try {
      const dynamicColor = (mdc as unknown as Record<string, () => DynamicColorLike>)[methodName]();
      const argb = dynamicColor.getArgb(scheme);
      if (typeof argb === 'number') tokens[toCssRole(methodName)] = hexFromArgb(argb).toUpperCase();
    } catch {
      // A future MCU version may rename or drop a role; keep the rest of the palette usable.
    }
  }

  const required = ['primary', 'on-primary', 'primary-container', 'on-primary-container', 'surface', 'on-surface', 'surface-container', 'outline'];
  if (required.some((name) => !tokens[name])) {
    throw new Error('MD3 color roles could not be generated for this seed.');
  }
  tokenCache.set(key, Object.freeze({ ...tokens }));
  return tokens;
}

export function tokensForSpec(spec: Pick<ThemeSpec, 'seed' | 'variant' | 'isDark'>): Record<string, string> {
  return buildTokens(spec.seed, spec.variant, spec.isDark);
}

export function snapshotName(spec: ThemeSpec): string {
  const origin = spec.sourceKind === 'manual' ? '手动种子 ' + seedHex(spec.seed) : '来自 ' + spec.sourceLabel;
  return origin + ' · ' + variantLabel(spec.variant) + ' · ' + (spec.isDark ? '暗' : '亮');
}

export function specKey(spec: Pick<ThemeSpec, 'seed' | 'variant' | 'isDark'>): string {
  return spec.seed + '|' + spec.variant + '|' + String(spec.isDark);
}

export function specFromSnapshot(snapshot: ThemeSnapshot): ThemeSpec {
  return {
    seed: snapshot.seed,
    variant: snapshot.variant,
    isDark: snapshot.isDark,
    sourceKind: snapshot.sourceKind,
    sourceId: snapshot.sourceId,
    sourceLabel: snapshot.sourceLabel,
    sourceFingerprint: snapshot.sourceFingerprint,
  };
}

const appliedRoleNames = new Set<string>();

/** Write the current theme onto :root so both Material Web generations, and our CSS, follow it. */
export function applyTokensToDocument(tokens: Record<string, string>, isDark: boolean): void {
  const rootStyle = document.documentElement.style;
  for (const name of [...appliedRoleNames]) {
    if (!(name in tokens)) {
      rootStyle.removeProperty('--md-sys-color-' + name);
      appliedRoleNames.delete(name);
    }
  }
  for (const [name, value] of Object.entries(tokens)) {
    rootStyle.setProperty('--md-sys-color-' + name, value);
    appliedRoleNames.add(name);
  }
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', tokens.surface ?? '#fef7ff');
}
