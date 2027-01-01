export interface ContrastCheck {
  id: string;
  label: string;
  fgLabel: string;
  bgLabel: string;
  fg: string;
  bg: string;
  ratio: number;
  threshold: number;
  pass: boolean;
  large: boolean;
}

export function parseHexColor(hex: string): [number, number, number] {
  const value = hex.trim().replace(/^#/, '');
  const expanded = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) throw new Error('Invalid hex color: ' + hex);
  return [parseInt(expanded.slice(0, 2), 16), parseInt(expanded.slice(2, 4), 16), parseInt(expanded.slice(4, 6), 16)];
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexColor(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio: 1..21. */
export function contrastRatio(foreground: string, background: string): number {
  const fg = relativeLuminance(foreground);
  const bg = relativeLuminance(background);
  const light = Math.max(fg, bg);
  const dark = Math.min(fg, bg);
  return (light + 0.05) / (dark + 0.05);
}

export function gradeContrast(ratio: number, largeText: boolean): { threshold: number; pass: boolean } {
  const threshold = largeText ? 3 : 4.5;
  return { threshold, pass: ratio >= threshold };
}

/** The four role pairings actually used by the fixed preview card. */
export function previewContrastChecks(tokens: Record<string, string>): ContrastCheck[] {
  const checks: Array<{ id: string; label: string; fgLabel: string; bgLabel: string; fgKey: string; bgKey: string; large: boolean }> = [
    { id: 'heading', label: '大标题', fgLabel: 'on-surface', bgLabel: 'surface', fgKey: 'on-surface', bgKey: 'surface', large: true },
    { id: 'copy', label: '说明文字', fgLabel: 'on-surface-variant', bgLabel: 'surface', fgKey: 'on-surface-variant', bgKey: 'surface', large: false },
    { id: 'cta', label: '主按钮文字', fgLabel: 'on-primary', bgLabel: 'primary', fgKey: 'on-primary', bgKey: 'primary', large: false },
    { id: 'tag', label: '标签文字', fgLabel: 'on-primary-container', bgLabel: 'primary-container', fgKey: 'on-primary-container', bgKey: 'primary-container', large: false },
  ];
  return checks.flatMap((check) => {
    const fg = tokens[check.fgKey];
    const bg = tokens[check.bgKey];
    if (!fg || !bg) return [];
    const ratio = contrastRatio(fg, bg);
    const grade = gradeContrast(ratio, check.large);
    return [{ id: check.id, label: check.label, fgLabel: check.fgLabel, bgLabel: check.bgLabel, fg, bg, ratio, threshold: grade.threshold, pass: grade.pass, large: check.large }];
  });
}
