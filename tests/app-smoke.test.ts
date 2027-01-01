// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import 'fake-indexeddb/auto';

vi.mock('../src/lib/image', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/image')>();
  return {
    ...actual,
    readImageFile: vi.fn(async (file: File) => {
      const budget = 24000;
      const rgba = new Uint8ClampedArray(budget * 4);
      const palette = file.name.includes('cool') ? [[38, 113, 220], [67, 190, 180], [190, 227, 246]] : file.name.includes('replace') ? [[200, 70, 60], [245, 183, 52], [104, 60, 167]] : [[241, 97, 80], [255, 190, 68], [40, 150, 145], [87, 79, 176], [231, 141, 172]];
      for (let i = 0; i < budget; i += 1) {
        const color = palette[Math.floor(i / Math.max(1, Math.floor(budget / palette.length))) % palette.length];
        rgba.set([color[0], color[1], color[2], 255], i * 4);
      }
      return {
        width: 1200,
        height: 800,
        rgba,
        thumbDataUrl: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#8763c5"/></svg>'),
        fingerprint: 'fp-' + file.name + '-' + file.size,
        mime: file.type || 'image/png',
      };
    }),
  };
});

async function waitFor(predicate: () => boolean, timeout = 4000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Timed out waiting for app state');
}

function el<T extends HTMLElement = HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error('Missing ' + selector);
  return node;
}

function click(node: Element | null): void {
  if (!node) throw new Error('Cannot click a missing node');
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
}

function fileFrom(name: string, type = 'image/png'): File {
  return new File([new Uint8Array([1, 2, 3, 4])], name, { type });
}

async function chooseFile(name: string, type = 'image/png'): Promise<void> {
  const input = el<HTMLInputElement>('#fileInput');
  const file = fileFrom(name, type);
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('M1 app smoke test (happy-dom)', () => {
  beforeAll(async () => {
    if (!window.matchMedia) {
      Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
    }
    // happy-dom does not implement ElementInternals yet. The Material Web labs
    // components use it for ARIA and form state; a minimal stand-in is enough for the logic test.
    if (!(HTMLElement.prototype as unknown as { attachInternals?: unknown }).attachInternals) {
      (HTMLElement.prototype as unknown as { attachInternals: () => unknown }).attachInternals = function () {
        const validity = { badInput: false, customError: false, patternMismatch: false, rangeOverflow: false, rangeUnderflow: false, stepMismatch: false, tooLong: false, tooShort: false, typeMismatch: false, valueMissing: false, valid: true };
        return {
          role: '', ariaLabel: '', ariaChecked: null, ariaDisabled: null, form: null, labels: [], states: new Set(),
          validity, validationMessage: '', willValidate: false,
          checkValidity: () => true, reportValidity: () => true,
          setFormValue() {}, setValidity() {},
        };
      };
    }
    const html = fs.readFileSync('index.html', 'utf8');
    const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? '';
    document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/gi, '');
    document.head.innerHTML = '<meta name="theme-color" content="#6750A4">';
    await import('../src/main');
    await waitFor(() => document.querySelectorAll('.source-item').length === 1);
    await waitFor(() => document.querySelectorAll('.seed-tile').length >= 3);
  }, 20000);

  it('registers the official Material Web elements used by M1', () => {
    for (const tag of ['md-gb-button', 'md-gb-switch', 'md-gb-badge', 'md-gb-icon', 'md-outlined-text-field', 'md-linear-progress', 'md-dialog']) {
      expect(customElements.get(tag), tag).toBeTruthy();
    }
  });

  it('boots with the built-in sample, seeds, variants, preview and contrast checks', () => {
    expect(document.querySelectorAll('.source-item').length).toBe(1);
    expect(document.querySelectorAll('.seed-tile').length).toBeGreaterThanOrEqual(3);
    expect(document.querySelectorAll('.variant-option').length).toBe(3);
    expect(document.querySelectorAll('.contrast-row').length).toBe(4);
    expect((el('#saveStateText').textContent ?? '')).toContain('已保存');
    expect(el('#previewCard').style.getPropertyValue('--pc-primary')).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(el('#currentThemeName').textContent).toContain('还没有应用');
  });

  it('can choose another seed, choose another variant and apply a theme snapshot', async () => {
    const secondSeed = document.querySelectorAll<HTMLElement>('.seed-tile')[1];
    click(secondSeed);
    await waitFor(() => document.querySelectorAll('.seed-tile')[1].getAttribute('aria-checked') === 'true');
    const variant = document.querySelector<HTMLElement>('.variant-option[data-variant="tonalSpot"]');
    click(variant);
    await waitFor(() => document.querySelector('.variant-option[data-variant="tonalSpot"]')?.getAttribute('aria-checked') === 'true');
    const lightSurface = el('#previewCard').style.getPropertyValue('--pc-surface');
    const darkSwitch = el('#darkSwitch') as HTMLElement & { selected: boolean };
    darkSwitch.selected = true;
    darkSwitch.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => el('#previewCard').style.getPropertyValue('--pc-surface') !== lightSurface);
    click(el('#applyBtn'));
    await waitFor(() => (el('#currentThemeName').textContent ?? '').includes('标准 Material You'));
    expect(el('#currentThemeName').textContent).toContain('暗');
    expect(document.querySelectorAll('.snapshot-row').length).toBe(1);
    expect(el('#candidateState').textContent).toBe('已应用');
    expect(el('#toast').hidden).toBe(false);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.getPropertyValue('--md-sys-color-primary')).toMatch(/^#/);
  });

  it('undoes the last apply back to the prior state', async () => {
    click(el('#toastAction'));
    await waitFor(() => (el('#currentThemeName').textContent ?? '').includes('还没有应用'));
    expect(document.querySelectorAll('.snapshot-row').length).toBe(1);
  });

  it('rejects invalid manual hex and accepts a valid seed', async () => {
    const field = el<HTMLElement & { value: string }>('#hexInput');
    field.value = 'purple';
    click(el('#manualBtn'));
    expect(el('#hexError').hidden).toBe(false);
    field.value = '#3764c8';
    click(el('#manualBtn'));
    await waitFor(() => (document.querySelector('#selectedSourceLabel')?.textContent ?? '').includes('#3764C8'));
    expect(el('#hexError').hidden).toBe(true);
    expect(document.querySelector('#sourceList .source-item.is-selected')).toBeNull();
  });

  it('adds another source and switches to its own seeds', async () => {
    await chooseFile('cool-blue.png');
    await waitFor(() => document.querySelectorAll('.source-item').length === 2);
    await waitFor(() => (document.querySelector('#selectedSourceLabel')?.textContent ?? '').includes('cool-blue.png'));
    expect(document.querySelectorAll('.seed-tile').length).toBeGreaterThanOrEqual(3);
    expect(el('#saveStateText').textContent).toContain('已保存');
  });

  it('supports replacing a selected source without changing the currently applied theme', async () => {
    click(el('#applyBtn'));
    await waitFor(() => (el('#candidateState').textContent ?? '') === '已应用');
    const oldTheme = el('#currentThemeName').textContent;
    const replace = document.querySelector<HTMLElement>('[data-action="replace-source"]');
    expect(replace).toBeTruthy();
    click(replace);
    const input = el<HTMLInputElement>('#fileInput');
    expect(input.dataset.replaceId).toBeTruthy();
    Object.defineProperty(input, 'files', { configurable: true, value: [fileFrom('replace-colors.png')] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => (el('#sourceChangedNote').hidden === false));
    expect(el('#currentThemeName').textContent).toBe(oldTheme);
    expect(el('#previewCard').getAttribute('style')).toBeTruthy();
    click(el('#reextractBtn'));
    await waitFor(() => el('#sourceChangedNote').hidden === true);
    expect(el('#candidateState').textContent).toBe('候选');
  });

  it('can switch back to the snapshot from history', async () => {
    const row = Array.from(document.querySelectorAll<HTMLElement>('.snapshot-row')).find((item) => !item.classList.contains('is-current'));
    expect(row).toBeTruthy();
    click(row ?? null);
    await waitFor(() => (el('#candidateState').textContent ?? '') === '已应用');
    expect(document.querySelectorAll('.snapshot-row.is-current').length).toBe(1);
    await waitFor(() => el('#saveState').dataset.state === 'saved');
  });

  it('has persisted sources, snapshots and the current theme id in IndexedDB', async () => {
    const { loadPersistedState } = await import('../src/lib/storage');
    const stored = await loadPersistedState();
    expect(stored?.sources.length).toBe(2);
    expect(stored?.snapshots.length).toBe(2);
    expect(stored?.currentThemeId).toBeTruthy();
    expect(stored?.snapshots.some((snapshot) => snapshot.id === stored.currentThemeId)).toBe(true);
  });
});
