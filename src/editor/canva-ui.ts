import type { ArtDocument, GradientPaint, ImageAdjustments, ImageBlendMode, ImageChromaKey, Layer, Paint, SolidPaint, StrokeStyle } from '../types';
import type { AlignMode, DistributeMode } from './align';
import { FONT_OPTIONS } from './fonts';
import {
  DEFAULT_CHROMA_KEY,
  DEFAULT_IMAGE_ADJUSTMENTS,
  IMAGE_BLEND_OPTIONS,
  IMAGE_FILTER_PRESETS,
  hasActiveAdjustments,
  hasActiveChromaKey,
} from './image-fx';
import { GRADIENT_PRESETS, isShapeLayer, paintHex, roleOptionsForMode, solidPaintHex } from './model';
import { basicShapePathData, getMaterialShapePathData, getShapeMaskPathData, textLayerHeight } from './render';
import { MASK_SHAPE_OPTIONS, shapeDisplayName } from './shape-labels';

export interface CanvaUiCallbacks {
  getDocument(): ArtDocument;
  getTokens(): Record<string, string>;
  isDark(): boolean;
  getSelectedLayers(): Layer[];
  getActiveTool(): 'select' | 'text' | 'rect' | 'ellipse' | 'image' | 'draw' | 'eyedropper';
  hasClipboard(): boolean;
  hasClipboardStyle(): boolean;
  canPickThemeFromSource(sourceId: string): boolean;
  sampleImageBorderColor(sourceId: string): string | null;
  startChromaEyedropper(layerId: string): void;
  /** Live update during slider drag without recording undo history. */
  previewChange(mutator: () => void): void;
  /** Commit a change as one undoable step and re-render UI. */
  commitChange(mutator: () => void): void;
  /** Commit a numeric input change without tearing down the context bar DOM. */
  commitNumericSilently(mutator: () => void): void;
  /** Record undo snapshot before a live slider drag starts (called once per drag). */
  beginLiveEdit(): void;
  /** Finish a live slider drag and save. */
  endLiveEdit(): void;
  openDocSizeDialog(): void;
  openShapeReplace(): void;
  openCropDialog(): void;
  openImageReplace(): void;
  applyThemeFromImage(sourceId: string): void;
  align(mode: AlignMode): void;
  distribute(mode: DistributeMode): void;
  flip(axis: 'x' | 'y'): void;
  groupSelection(): void;
  ungroupSelection(): void;
  duplicateSelection(): void;
  copySelection(): void;
  pasteSelection(): void;
  copyStyle(): void;
  pasteStyle(): void;
  moveZ(direction: 'front' | 'up' | 'down' | 'back'): void;
  toggleLock(): void;
  toggleVisible(): void;
  deleteSelection(): void;
  deleteActivePathNode(): void;
  hasActivePathNode(): boolean;
  setActiveTool(tool: 'select' | 'text' | 'draw'): void;
}

interface MdSliderEl extends HTMLElement {
  value?: number;
  min?: number;
  max?: number;
  step?: number;
  labeled?: boolean;
}

interface MdSwitchEl extends HTMLElement {
  selected?: boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function iconSpan(name: string): HTMLSpanElement {
  const span = el('span', 'ms-icon', name);
  span.setAttribute('aria-hidden', 'true');
  return span;
}

function attachRipple(host: HTMLElement): HTMLElement {
  host.classList.add('m3-ripple-host');
  const ripple = document.createElement('md-ripple');
  host.append(ripple);
  return host;
}

function createMdSlider(opts: { min: number; max: number; step?: number; value: number; labeled?: boolean; label?: string }): MdSliderEl {
  const slider = document.createElement('md-slider') as MdSliderEl;
  slider.className = 'm3-slider';
  slider.setAttribute('min', String(opts.min));
  slider.setAttribute('max', String(opts.max));
  slider.setAttribute('step', String(opts.step ?? 1));
  slider.setAttribute('value', String(opts.value));
  slider.min = opts.min;
  slider.max = opts.max;
  slider.step = opts.step ?? 1;
  slider.value = opts.value;
  if (opts.labeled === true) {
    slider.setAttribute('labeled', '');
    slider.labeled = true;
  } else {
    slider.labeled = false;
  }
  if (opts.label) slider.setAttribute('aria-label', opts.label);
  return slider;
}

function normalizeHexInput(input: string): string | null {
  const raw = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    return '#' + raw.split('').map((c) => c + c).join('').toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    return '#' + raw.toUpperCase();
  }
  return null;
}

function makeCtxButton(
  label: string,
  options: {
    icon?: string;
    trailingIcon?: string;
    swatch?: string;
    swatchChecker?: boolean;
    active?: boolean;
    primary?: boolean;
    danger?: boolean;
    title?: string;
    popoverKey?: string;
    fontFamily?: string;
    onClick?: (btn: HTMLButtonElement) => void;
  } = {},
): HTMLButtonElement {
  const btn = el('button', 'ctx-btn');
  btn.type = 'button';
  if (options.active) btn.classList.add('is-active');
  if (options.primary) btn.classList.add('is-primary');
  if (options.danger) btn.classList.add('is-danger');
  if (options.title) btn.title = options.title;
  if (options.popoverKey) {
    btn.dataset.popoverKey = options.popoverKey;
    btn.setAttribute('aria-expanded', 'false');
  }
  btn.setAttribute('aria-label', options.title || label);
  if (options.swatch || options.swatchChecker) {
    const sw = el('span', 'ctx-swatch' + (options.swatchChecker ? ' m3-checker-bg' : ''));
    if (!options.swatchChecker && options.swatch) sw.style.background = options.swatch;
    sw.setAttribute('aria-hidden', 'true');
    btn.append(sw);
  }
  if (options.icon) btn.append(iconSpan(options.icon));
  if (label) {
    const textSpan = el('span', 'ctx-btn-label', label);
    if (options.fontFamily) textSpan.style.fontFamily = options.fontFamily;
    btn.append(textSpan);
  }
  if (options.trailingIcon) {
    const tr = iconSpan(options.trailingIcon);
    tr.classList.add('ctx-trailing');
    btn.append(tr);
  }
  attachRipple(btn);
  if (options.onClick) btn.addEventListener('click', (e) => { e.stopPropagation(); options.onClick!(btn); });
  return btn;
}

function paintCssPreview(paint: Paint, tokens: Record<string, string>): string {
  if (paint.kind === 'none') return 'transparent';
  if (paint.kind === 'gradient') {
    const from = solidPaintHex(paint.from, tokens);
    const to = solidPaintHex(paint.to, tokens);
    if (paint.gradientType === 'radial') return `radial-gradient(circle, ${from}, ${to})`;
    return `linear-gradient(${paint.angle}deg, ${from}, ${to})`;
  }
  return paintHex(paint, tokens);
}

function paintToSolid(paint: Paint): SolidPaint {
  if (paint.kind === 'gradient') return paint.from;
  if (paint.kind === 'none') return { kind: 'role', role: 'primary' };
  return paint;
}

function solidRoleLabel(paint: SolidPaint, isDark: boolean): string {
  if (paint.kind === 'custom') return paint.hex.toUpperCase();
  const match = roleOptionsForMode(isDark).find((o) => o.role === paint.role);
  return match?.label ?? paint.role;
}

function buildSegmentedButtons<T extends string>(
  options: Array<{ value: T; label: string; icon?: string }>,
  activeValue: T,
  onSelect: (value: T) => void,
): HTMLElement {
  const wrap = el('div', 'm3-segmented');
  wrap.setAttribute('role', 'tablist');
  for (const opt of options) {
    const isActive = opt.value === activeValue;
    const btn = el('button', 'm3-seg-btn' + (isActive ? ' is-selected' : ''));
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(isActive));
    if (isActive) {
      const check = iconSpan('check');
      check.classList.add('m3-seg-check');
      btn.append(check);
    } else if (opt.icon) {
      btn.append(iconSpan(opt.icon));
    }
    btn.append(el('span', '', opt.label));
    attachRipple(btn);
    btn.addEventListener('click', () => onSelect(opt.value));
    wrap.append(btn);
  }
  return wrap;
}

function buildMaskSvg(maskName: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 1 1');
  svg.setAttribute('aria-hidden', 'true');
  const d = maskName.startsWith('basic-') ? basicShapePathData(maskName) : getMaterialShapePathData(maskName);
  if (d) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

interface MenuItemSpec {
  value: string;
  label: string;
  meta?: string;
  fontFamily?: string;
  selected?: boolean;
  icon?: string;
  onSelect: () => void;
}

interface SliderControlRef {
  element: HTMLElement;
  setValue(v: number): void;
}

export class CanvaUiController {
  private cb: CanvaUiCallbacks;
  private contextBarContent: HTMLElement;
  private popoverEl: HTMLElement;
  private menuEl: HTMLElement;
  private openPopoverKey: string | null = null;
  private popoverAnchor: HTMLElement | null = null;
  private liveEditActive = false;

  constructor(cb: CanvaUiCallbacks, contextBarContent: HTMLElement, popoverEl: HTMLElement, menuEl: HTMLElement) {
    this.cb = cb;
    this.contextBarContent = contextBarContent;
    this.popoverEl = popoverEl;
    this.menuEl = menuEl;

    document.addEventListener('pointerdown', (e) => {
      const target = e.target as Element | null;
      if (!target) return;
      if (!this.popoverEl.hidden && !this.popoverEl.contains(target) && !(this.popoverAnchor && this.popoverAnchor.contains(target))) {
        // Let clicks on another toolbar popover trigger switch directly without double-click friction.
        if (target.closest?.('.ctx-btn[data-popover-key]')) return;
        this.closePopover();
      }
      if (!this.menuEl.hidden && !this.menuEl.contains(target)) {
        this.closeContextMenu();
      }
    });
    window.addEventListener('resize', () => {
      this.closePopover();
      this.closeContextMenu();
    });
  }

  public isPopoverOpen(): boolean { return !this.popoverEl.hidden; }
  public isMenuOpen(): boolean { return !this.menuEl.hidden; }

  public closePopover(): void {
    this.popoverEl.hidden = true;
    this.popoverEl.classList.remove('is-wide', 'is-menu');
    this.popoverEl.removeAttribute('data-placement');
    this.popoverEl.replaceChildren();
    if (this.popoverAnchor) this.popoverAnchor.setAttribute('aria-expanded', 'false');
    this.popoverAnchor = null;
    this.openPopoverKey = null;
    if (this.liveEditActive) {
      this.liveEditActive = false;
      this.cb.endLiveEdit();
    }
  }

  public closeContextMenu(): void {
    this.menuEl.hidden = true;
    this.menuEl.replaceChildren();
  }

  private togglePopover(key: string, anchor: HTMLElement, render: (root: HTMLElement) => void, opts: { wide?: boolean; menu?: boolean } = {}): void {
    if (this.openPopoverKey === key && !this.popoverEl.hidden) {
      this.closePopover();
      return;
    }
    this.closeContextMenu();
    if (this.popoverAnchor) this.popoverAnchor.setAttribute('aria-expanded', 'false');
    this.openPopoverKey = key;
    this.popoverAnchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    this.popoverEl.classList.toggle('is-wide', Boolean(opts.wide));
    this.popoverEl.classList.toggle('is-menu', Boolean(opts.menu));
    this.popoverEl.replaceChildren();
    render(this.popoverEl);

    // Re-trigger MD3 enter animation cleanly on every open
    this.popoverEl.hidden = true;
    this.popoverEl.removeAttribute('data-placement');
    this.popoverEl.hidden = false;
    this.positionFloating(this.popoverEl, anchor.getBoundingClientRect());
  }

  private positionFloating(panel: HTMLElement, anchorRect: DOMRect): void {
    const pad = 10;
    const width = panel.offsetWidth || 296;
    const height = panel.offsetHeight || 240;
    let left = anchorRect.left;
    if (left + width > window.innerWidth - pad) left = window.innerWidth - width - pad;
    if (left < pad) left = pad;
    const placeTop = anchorRect.bottom + 8 + height > window.innerHeight - pad && anchorRect.top - height - 8 >= pad;
    const top = placeTop ? anchorRect.top - height - 8 : anchorRect.bottom + 8;
    panel.style.left = Math.round(left) + 'px';
    panel.style.top = Math.round(Math.max(pad, top)) + 'px';
    panel.dataset.placement = placeTop ? 'top' : 'bottom';
  }

  private bindLiveMdSlider(
    slider: MdSliderEl,
    numInput: HTMLInputElement | null,
    min: number,
    max: number,
    step: number,
    apply: (v: number) => void,
    afterChange?: (v: number) => void,
  ): void {
    const formatNum = (v: number): string => (step < 1 ? String(Number(v.toFixed(2))) : String(Math.round(v)));
    const clampVal = (v: number): number => Math.min(max, Math.max(min, v));

    slider.addEventListener('pointerdown', () => {
      if (!this.liveEditActive) {
        this.liveEditActive = true;
        this.cb.beginLiveEdit();
      }
    });
    slider.addEventListener('input', () => {
      const v = clampVal(Number(slider.value ?? slider.getAttribute('value') ?? 0));
      if (numInput && document.activeElement !== numInput) numInput.value = formatNum(v);
      if (!this.liveEditActive) {
        this.liveEditActive = true;
        this.cb.beginLiveEdit();
      }
      this.cb.previewChange(() => apply(v));
      afterChange?.(v);
    });
    const finish = (): void => {
      if (this.liveEditActive) {
        this.liveEditActive = false;
        this.cb.endLiveEdit();
      }
    };
    slider.addEventListener('change', finish);
    slider.addEventListener('pointerup', finish);

    if (numInput) {
      numInput.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.stopPropagation();
        }
      });
      numInput.addEventListener('change', () => {
        const parsed = Number(numInput.value);
        if (!Number.isFinite(parsed)) {
          numInput.value = formatNum(Number(slider.value ?? min));
          return;
        }
        const v = clampVal(step < 1 ? Number(parsed.toFixed(2)) : Math.round(parsed));
        numInput.value = formatNum(v);
        slider.value = v;
        slider.setAttribute('value', String(v));
        this.cb.commitNumericSilently(() => apply(v));
        afterChange?.(v);
      });
    }
  }

  private createSliderWithInput(opts: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    unit?: string;
    apply: (v: number) => void;
    afterChange?: (v: number) => void;
  }): SliderControlRef {
    const step = opts.step ?? 1;
    const formatNum = (v: number): string => (step < 1 ? String(Number(v.toFixed(2))) : String(Math.round(v)));
    const wrap = el('div', 'm3-slider-row');
    const head = el('div', 'pop-label');
    head.append(el('span', '', opts.label));

    const numWrap = el('span', 'm3-slider-num-wrap');
    const numInput = el('input', 'm3-slider-num');
    numInput.type = 'number';
    numInput.min = String(opts.min);
    numInput.max = String(opts.max);
    numInput.step = String(step);
    numInput.value = formatNum(opts.value);
    numInput.setAttribute('aria-label', opts.label + ' 数值');
    numWrap.append(numInput);
    if (opts.unit) numWrap.append(el('span', 'm3-slider-unit', opts.unit));
    head.append(numWrap);

    const slider = createMdSlider({ min: opts.min, max: opts.max, step, value: opts.value, labeled: false, label: opts.label });
    this.bindLiveMdSlider(slider, numInput, opts.min, opts.max, step, opts.apply, opts.afterChange);
    wrap.append(head, slider);

    return {
      element: wrap,
      setValue(v: number) {
        const clamped = Math.min(opts.max, Math.max(opts.min, v));
        slider.value = clamped;
        slider.setAttribute('value', String(clamped));
        numInput.value = formatNum(clamped);
      },
    };
  }

  private openMdMenuPopover(key: string, anchor: HTMLElement, items: MenuItemSpec[]): void {
    this.togglePopover(key, anchor, (root) => {
      const list = el('div', 'm3-menu-list');
      list.setAttribute('role', 'menu');
      for (const item of items) {
        const btn = el('button', 'm3-menu-item' + (item.selected ? ' is-selected' : ''));
        btn.type = 'button';
        btn.setAttribute('role', 'menuitemradio');
        btn.setAttribute('aria-checked', String(Boolean(item.selected)));
        const leading = el('span', 'm3-menu-leading');
        leading.append(iconSpan(item.selected ? 'check' : (item.icon ?? '')));
        if (!item.selected && !item.icon) leading.classList.add('is-empty');
        const body = el('span', 'm3-menu-copy');
        const label = el('span', 'm3-menu-label', item.label);
        if (item.fontFamily) label.style.fontFamily = item.fontFamily;
        body.append(label);
        if (item.meta) body.append(el('span', 'm3-menu-meta', item.meta));
        btn.append(leading, body);
        attachRipple(btn);
        btn.addEventListener('click', () => {
          item.onSelect();
          this.closePopover();
        });
        list.append(btn);
      }
      root.append(list);
    }, { menu: true });
  }

  // ---- Paint Picker Popover (MD3 Segmented + None + Gradient Hex Stops) -----
  private openPaintPopover(
    key: string,
    anchor: HTMLElement,
    title: string,
    getPaint: () => Paint,
    setPaint: (p: Paint) => void,
    allowGradient = true,
    allowClear?: () => void,
    allowNone = false,
  ): void {
    this.togglePopover(key, anchor, (root) => {
      const current = getPaint();
      let tab: 'role' | 'gradient' | 'custom' =
        current.kind === 'gradient' && allowGradient ? 'gradient' : current.kind === 'custom' ? 'custom' : 'role';
      let editingStop: 'from' | 'to' | null = null;

      const head = el('div', 'pop-title');
      head.append(el('span', '', title));
      if (allowClear) {
        const clearBtn = el('button', 'link-btn', '移除描边');
        clearBtn.type = 'button';
        clearBtn.addEventListener('click', () => {
          this.cb.commitChange(allowClear);
          this.closePopover();
        });
        head.append(clearBtn);
      } else if (allowNone) {
        const noneBtn = el('button', 'link-btn', current.kind === 'none' ? '已无填充' : '无填充 / 透明');
        noneBtn.type = 'button';
        noneBtn.addEventListener('click', () => {
          this.cb.commitChange(() => setPaint({ kind: 'none' }));
          this.closePopover();
        });
        head.append(noneBtn);
      }
      root.append(head);

      const segWrap = el('div', 'pop-seg-slot');
      const body = el('div', 'pop-body-slot');

      const tabOptions: Array<{ value: typeof tab; label: string }> = allowGradient
        ? [{ value: 'role', label: '主题色' }, { value: 'gradient', label: '渐变' }, { value: 'custom', label: '自定义' }]
        : [{ value: 'role', label: '主题色' }, { value: 'custom', label: '自定义' }];

      const renderTabs = (): void => {
        segWrap.replaceChildren(
          buildSegmentedButtons(tabOptions, tab, (next) => {
            tab = next;
            editingStop = null;
            renderTabs();
            renderBody();
          }),
        );
      };

      const renderRoleGrid = (container: HTMLElement, activeRole: string | null, onPick: (role: string) => void, maxHeight?: string): void => {
        const liveTokens = this.cb.getTokens();
        const grid = el('div', 'role-list-grid');
        if (maxHeight) grid.style.maxHeight = maxHeight;
        for (const opt of roleOptionsForMode(this.cb.isDark())) {
          const hex = liveTokens[opt.role] ?? '#000000';
          const btn = el('button', 'role-chip-btn' + (activeRole === opt.role ? ' is-active' : ''));
          btn.type = 'button';
          const sw = el('span', 'role-chip-swatch');
          sw.style.backgroundColor = hex;
          const copy = el('span', 'role-chip-copy');
          copy.append(el('strong', '', opt.label), el('small', '', hex));
          btn.append(sw, copy);
          attachRipple(btn);
          btn.addEventListener('click', () => onPick(opt.role));
          grid.append(btn);
        }
        container.append(grid);
      };

      const renderBody = (): void => {
        body.replaceChildren();
        const livePaint = getPaint();
        const liveTokens = this.cb.getTokens();

        if (tab === 'role') {
          renderRoleGrid(body, livePaint.kind === 'role' ? livePaint.role : null, (role) => {
            this.cb.commitChange(() => setPaint({ kind: 'role', role }));
            renderBody();
          });
          return;
        }

        if (tab === 'custom') {
          const currentHex = livePaint.kind === 'none' ? '#FFFFFF' : paintHex(livePaint, liveTokens);
          const field = el('div', 'm3-hex-card');
          const dotWrap = el('label', 'm3-color-dot-input');
          dotWrap.style.backgroundColor = currentHex;
          dotWrap.title = '点击打开系统取色盘';
          const colorInput = el('input');
          colorInput.type = 'color';
          colorInput.setAttribute('aria-label', '选择自定义颜色');
          colorInput.value = /^#[0-9a-fA-F]{6}$/.test(currentHex) ? currentHex : '#6750a4';
          dotWrap.append(colorInput);

          const textWrap = el('div', 'm3-hex-input-wrap');
          textWrap.append(el('span', 'm3-hex-caption', '十六进制色值'));
          const textInput = el('input', 'm3-hex-text');
          textInput.type = 'text';
          textInput.spellcheck = false;
          textInput.setAttribute('aria-label', '自定义十六进制色值');
          textInput.value = currentHex.toUpperCase();
          textWrap.append(textInput);

          colorInput.addEventListener('input', () => {
            const hex = colorInput.value.toUpperCase();
            dotWrap.style.backgroundColor = hex;
            textInput.value = hex;
            if (!this.liveEditActive) { this.liveEditActive = true; this.cb.beginLiveEdit(); }
            this.cb.previewChange(() => setPaint({ kind: 'custom', hex }));
          });
          colorInput.addEventListener('change', () => {
            if (this.liveEditActive) { this.liveEditActive = false; this.cb.endLiveEdit(); }
          });
          textInput.addEventListener('change', () => {
            const normalized = normalizeHexInput(textInput.value);
            if (normalized) {
              colorInput.value = normalized;
              dotWrap.style.backgroundColor = normalized;
              textInput.value = normalized;
              this.cb.commitNumericSilently(() => setPaint({ kind: 'custom', hex: normalized }));
            } else {
              textInput.value = currentHex.toUpperCase();
            }
          });
          field.append(dotWrap, textWrap);
          body.append(field);
          body.append(el('p', 'drawer-tip', '自定义颜色在切换主题时保持不变。'));
          return;
        }

        // Gradient tab — pure MD3 cards + inline hex stops
        const presetLabel = el('div', 'pop-label');
        presetLabel.append(el('span', '', '主题渐变预设'));
        body.append(presetLabel);

        const pGrid = el('div', 'grad-preset-grid');
        for (const preset of GRADIENT_PRESETS) {
          const isMatch =
            livePaint.kind === 'gradient' &&
            livePaint.gradientType === preset.paint.gradientType &&
            livePaint.from.kind === 'role' &&
            preset.paint.from.kind === 'role' &&
            livePaint.from.role === preset.paint.from.role &&
            livePaint.to.kind === 'role' &&
            preset.paint.to.kind === 'role' &&
            livePaint.to.role === preset.paint.to.role;

          const card = el('button', 'grad-preset-card' + (isMatch ? ' is-selected' : ''));
          card.type = 'button';
          const swatch = el('span', 'grad-preset-swatch');
          swatch.style.background = paintCssPreview(preset.paint, liveTokens);
          if (isMatch) {
            const tick = el('span', 'grad-preset-tick');
            tick.append(iconSpan('check'));
            swatch.append(tick);
          }
          const name = el('span', 'grad-preset-label', preset.label);
          card.append(swatch, name);
          attachRipple(card);
          card.addEventListener('click', () => {
            this.cb.commitChange(() => setPaint(structuredClone(preset.paint)));
            editingStop = null;
            renderBody();
          });
          pGrid.append(card);
        }
        body.append(pGrid);

        const grad: GradientPaint = livePaint.kind === 'gradient'
          ? livePaint
          : { kind: 'gradient', gradientType: 'linear', angle: 135, from: paintToSolid(livePaint), to: { kind: 'role', role: 'tertiary' } };

        if (livePaint.kind !== 'gradient') {
          const applyGradBtn = el('button', 'pill-btn is-tonal full-width', '启用渐变填充');
          applyGradBtn.type = 'button';
          attachRipple(applyGradBtn);
          applyGradBtn.addEventListener('click', () => {
            this.cb.commitChange(() => setPaint(structuredClone(grad)));
            renderBody();
          });
          body.append(applyGradBtn);
          return;
        }

        const typeWrap = el('div', 'pop-seg-slot compact');
        typeWrap.append(
          buildSegmentedButtons(
            [{ value: 'linear', label: '线性渐变' }, { value: 'radial', label: '径向渐变' }],
            grad.gradientType,
            (t) => {
              this.cb.commitChange(() => setPaint({ ...grad, gradientType: t }));
              renderBody();
            },
          ),
        );
        body.append(typeWrap);

        if (grad.gradientType === 'linear') {
          const angleCtrl = this.createSliderWithInput({
            label: '渐变角度',
            value: Math.round(grad.angle),
            min: 0,
            max: 360,
            step: 5,
            unit: '°',
            apply: (v) => {
              const cur = getPaint();
              if (cur.kind === 'gradient') setPaint({ ...cur, angle: v });
            },
          });
          body.append(angleCtrl.element);
        }

        const stopsGrid = el('div', 'pop-grid-2 m3-stops-row');
        const buildStopCard = (which: 'from' | 'to', titleText: string, stopVal: SolidPaint): HTMLElement => {
          const card = el('div', 'm3-stop-card' + (editingStop === which ? ' is-open' : ''));
          const caption = el('span', 'm3-stop-caption', titleText);
          const row = el('div', 'm3-stop-controls');
          const hex = solidPaintHex(stopVal, liveTokens).toUpperCase();

          const dotWrap = el('label', 'm3-color-dot-input sm');
          dotWrap.style.backgroundColor = hex;
          dotWrap.title = '自定义颜色';
          const picker = el('input');
          picker.type = 'color';
          picker.setAttribute('aria-label', titleText + '自定义颜色');
          picker.value = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#6750a4';

          const roleBtn = el('button', 'm3-stop-role-btn');
          roleBtn.type = 'button';
          const roleNameEl = el('span', 'm3-stop-role-name', solidRoleLabel(stopVal, this.cb.isDark()));
          roleBtn.append(roleNameEl, iconSpan(editingStop === which ? 'expand_less' : 'expand_more'));
          attachRipple(roleBtn);
          roleBtn.addEventListener('click', () => {
            editingStop = editingStop === which ? null : which;
            renderBody();
          });

          const hexInput = el('input', 'm3-stop-hex');
          hexInput.type = 'text';
          hexInput.spellcheck = false;
          hexInput.value = hex;
          hexInput.setAttribute('aria-label', titleText + '十六进制色值');

          picker.addEventListener('input', () => {
            const nextHex = picker.value.toUpperCase();
            dotWrap.style.backgroundColor = nextHex;
            hexInput.value = nextHex;
            roleNameEl.textContent = nextHex;
            if (!this.liveEditActive) { this.liveEditActive = true; this.cb.beginLiveEdit(); }
            this.cb.previewChange(() => {
              const cur = getPaint();
              if (cur.kind === 'gradient') setPaint({ ...cur, [which]: { kind: 'custom', hex: nextHex } });
            });
          });
          picker.addEventListener('change', () => {
            if (this.liveEditActive) { this.liveEditActive = false; this.cb.endLiveEdit(); }
          });

          hexInput.addEventListener('change', () => {
            const normalized = normalizeHexInput(hexInput.value);
            if (!normalized) {
              hexInput.value = solidPaintHex(stopVal, this.cb.getTokens()).toUpperCase();
              return;
            }
            hexInput.value = normalized;
            picker.value = normalized;
            dotWrap.style.backgroundColor = normalized;
            roleNameEl.textContent = normalized;
            this.cb.commitNumericSilently(() => {
              const cur = getPaint();
              if (cur.kind === 'gradient') setPaint({ ...cur, [which]: { kind: 'custom', hex: normalized } });
            });
          });

          dotWrap.append(picker);
          row.append(dotWrap, roleBtn);
          card.append(caption, row, hexInput);
          return card;
        };

        stopsGrid.append(buildStopCard('from', '起点色', grad.from), buildStopCard('to', '终点色', grad.to));
        body.append(stopsGrid);

        if (editingStop) {
          const inlinePick = el('div', 'm3-inline-role-drawer');
          const curStop = editingStop === 'from' ? grad.from : grad.to;
          const activeRole = curStop.kind === 'role' ? curStop.role : null;
          renderRoleGrid(inlinePick, activeRole, (role) => {
            const cur = getPaint();
            if (cur.kind === 'gradient') {
              this.cb.commitChange(() => setPaint({ ...cur, [editingStop!]: { kind: 'role', role } }));
            }
            editingStop = null;
            renderBody();
          }, '156px');
          body.append(inlinePick);
        }
      };

      renderTabs();
      renderBody();
      root.append(segWrap, body);
    }, { wide: true });
  }

  private openRangePopover(key: string, anchor: HTMLElement, title: string, value: number, min: number, max: number, unit: string, apply: (v: number) => void): void {
    this.togglePopover(key, anchor, (root) => {
      root.append(el('div', 'pop-title', title));
      const ctrl = this.createSliderWithInput({
        label: title,
        value: Math.round(value),
        min,
        max,
        step: 1,
        unit,
        apply,
      });
      root.append(ctrl.element);
    });
  }

  private openStrokePopover(
    key: string,
    anchor: HTMLElement,
    getStroke: () => { paint: Paint | null | undefined; width: number; style: StrokeStyle },
    update: (patch: { paint?: Paint | null; width?: number; style?: StrokeStyle }) => void,
  ): void {
    this.togglePopover(key, anchor, (root) => {
      const s = getStroke();
      const tokens = this.cb.getTokens();
      root.append(el('div', 'pop-title', '描边设置'));

      const wCtrl = this.createSliderWithInput({
        label: '描边粗细',
        value: Math.round(s.width),
        min: 0,
        max: 40,
        step: 1,
        unit: 'px',
        apply: (v) => update({ width: v }),
      });
      root.append(wCtrl.element);

      const styleLabel = el('div', 'pop-label');
      styleLabel.append(el('span', '', '线条样式'));
      let curStyle: StrokeStyle = s.style;
      const segWrap = el('div');
      const renderStyleSeg = (): void => {
        segWrap.replaceChildren(
          buildSegmentedButtons(
            [{ value: 'solid', label: '实线' }, { value: 'dashed', label: '虚线' }, { value: 'dotted', label: '点线' }],
            curStyle,
            (val) => {
              curStyle = val;
              this.cb.commitChange(() => update({ style: val, width: getStroke().width > 0 ? getStroke().width : 4 }));
              renderStyleSeg();
            },
          ),
        );
      };
      renderStyleSeg();
      root.append(styleLabel, segWrap);

      const cLabel = el('div', 'pop-label');
      cLabel.append(el('span', '', '描边颜色'));
      root.append(cLabel);
      const customHex = s.paint ? paintHex(s.paint, tokens) : '#79747E';
      const customRow = el('div', 'm3-inline-hex-row');
      const dotWrap = el('label', 'm3-color-dot-input sm');
      dotWrap.style.backgroundColor = customHex === 'transparent' ? '#79747E' : customHex;
      const picker = el('input');
      picker.type = 'color';
      picker.setAttribute('aria-label', '自定义描边颜色');
      picker.value = /^#[0-9a-fA-F]{6}$/.test(customHex) ? customHex : '#79747E';
      const hexInp = el('input', 'm3-stop-hex');
      hexInp.type = 'text';
      hexInp.spellcheck = false;
      hexInp.value = customHex === 'transparent' ? '#79747E' : customHex.toUpperCase();
      hexInp.setAttribute('aria-label', '描边色值');
      picker.addEventListener('input', () => {
        const nextHex = picker.value.toUpperCase();
        dotWrap.style.backgroundColor = nextHex;
        hexInp.value = nextHex;
        if (!this.liveEditActive) { this.liveEditActive = true; this.cb.beginLiveEdit(); }
        this.cb.previewChange(() => update({ paint: { kind: 'custom', hex: nextHex }, width: getStroke().width > 0 ? getStroke().width : 2 }));
      });
      picker.addEventListener('change', () => {
        if (this.liveEditActive) { this.liveEditActive = false; this.cb.endLiveEdit(); }
      });
      hexInp.addEventListener('change', () => {
        const norm = normalizeHexInput(hexInp.value);
        if (!norm) return;
        hexInp.value = norm;
        picker.value = norm;
        dotWrap.style.backgroundColor = norm;
        this.cb.commitNumericSilently(() => update({ paint: { kind: 'custom', hex: norm }, width: getStroke().width > 0 ? getStroke().width : 2 }));
      });
      dotWrap.append(picker);
      customRow.append(dotWrap, el('span', 'm3-inline-hex-label', '自定义'), hexInp);
      root.append(customRow);

      const grid = el('div', 'role-list-grid');
      grid.style.maxHeight = '132px';
      grid.style.marginTop = '8px';
      const activeRole = s.paint?.kind === 'role' ? s.paint.role : null;
      for (const opt of roleOptionsForMode(this.cb.isDark()).filter((o) => ['outline', 'outline-variant', 'primary', 'secondary', 'tertiary', 'on-surface', 'surface', 'error'].includes(o.role))) {
        const hex = tokens[opt.role] ?? '#000000';
        const btn = el('button', 'role-chip-btn' + (activeRole === opt.role ? ' is-active' : ''));
        btn.type = 'button';
        const sw = el('span', 'role-chip-swatch');
        sw.style.backgroundColor = hex;
        const copy = el('span', 'role-chip-copy');
        copy.append(el('strong', '', opt.label));
        btn.append(sw, copy);
        attachRipple(btn);
        btn.addEventListener('click', () => {
          this.cb.commitChange(() => update({ paint: { kind: 'role', role: opt.role }, width: getStroke().width > 0 ? getStroke().width : 4 }));
          this.closePopover();
        });
        grid.append(btn);
      }
      root.append(grid);
    });
  }

  private openTextSpacingPopover(key: string, anchor: HTMLElement, layer: Extract<Layer, { kind: 'text' }>): void {
    this.togglePopover(key, anchor, (root) => {
      root.append(el('div', 'pop-title', '文字间距'));
      const lhCtrl = this.createSliderWithInput({
        label: '行高倍数',
        value: Number(layer.lineHeight.toFixed(2)),
        min: 0.8,
        max: 3.0,
        step: 0.05,
        unit: '×',
        apply: (v) => {
          layer.lineHeight = v;
          layer.height = textLayerHeight(layer);
        },
      });
      const lsCtrl = this.createSliderWithInput({
        label: '字间距',
        value: Math.round(layer.letterSpacing ?? 0),
        min: -6,
        max: 40,
        step: 1,
        unit: 'px',
        apply: (v) => {
          layer.letterSpacing = v;
          layer.height = textLayerHeight(layer);
        },
      });
      root.append(lhCtrl.element, lsCtrl.element);
    });
  }

  private openEffectsPopover(key: string, anchor: HTMLElement, layer: Layer): void {
    this.togglePopover(key, anchor, (root) => {
      root.append(el('div', 'pop-title', '效果与阴影'));

      const opCtrl = this.createSliderWithInput({
        label: '不透明度',
        value: Math.round(layer.opacity * 100),
        min: 0,
        max: 100,
        step: 1,
        unit: '%',
        apply: (v) => { layer.opacity = v / 100; },
      });
      const blurCtrl = this.createSliderWithInput({
        label: '高斯模糊',
        value: Math.round(layer.blur ?? 0),
        min: 0,
        max: 60,
        step: 1,
        unit: 'px',
        apply: (v) => { layer.blur = v; },
      });
      root.append(opCtrl.element, blurCtrl.element);

      const shadowRow = el('div', 'm3-switch-row');
      shadowRow.append(el('span', '', '开启阴影'));
      const shadowSwitch = document.createElement('md-gb-switch') as MdSwitchEl;
      shadowSwitch.selected = layer.shadow === true;
      shadowSwitch.setAttribute('aria-label', '开启阴影');
      shadowRow.append(shadowSwitch);

      const shadowParams = el('div');
      shadowParams.hidden = layer.shadow !== true;

      const sColorRow = el('div', 'm3-inline-hex-row');
      const curShadowHex = (layer.shadowColor ?? '#000000').toUpperCase();
      const sDot = el('label', 'm3-color-dot-input sm');
      sDot.style.backgroundColor = curShadowHex;
      sDot.title = '阴影颜色';
      const sPicker = el('input');
      sPicker.type = 'color';
      sPicker.value = /^#[0-9a-fA-F]{6}$/.test(curShadowHex) ? curShadowHex : '#000000';
      sPicker.setAttribute('aria-label', '阴影颜色');
      const sHex = el('input', 'm3-stop-hex');
      sHex.type = 'text';
      sHex.spellcheck = false;
      sHex.value = curShadowHex;
      sHex.setAttribute('aria-label', '阴影色值');
      sPicker.addEventListener('input', () => {
        const nextHex = sPicker.value.toUpperCase();
        sDot.style.backgroundColor = nextHex;
        sHex.value = nextHex;
        if (!this.liveEditActive) { this.liveEditActive = true; this.cb.beginLiveEdit(); }
        this.cb.previewChange(() => { layer.shadow = true; layer.shadowColor = nextHex; });
      });
      sPicker.addEventListener('change', () => {
        if (this.liveEditActive) { this.liveEditActive = false; this.cb.endLiveEdit(); }
      });
      sHex.addEventListener('change', () => {
        const norm = normalizeHexInput(sHex.value);
        if (!norm) return;
        sHex.value = norm;
        sPicker.value = norm;
        sDot.style.backgroundColor = norm;
        this.cb.commitNumericSilently(() => { layer.shadow = true; layer.shadowColor = norm; });
      });
      sDot.append(sPicker);
      sColorRow.append(sDot, el('span', 'm3-inline-hex-label', '阴影颜色'), sHex);

      const sOpCtrl = this.createSliderWithInput({
        label: '阴影不透明度',
        value: Math.round((layer.shadowOpacity ?? 0.28) * 100),
        min: 0,
        max: 100,
        step: 1,
        unit: '%',
        apply: (v) => { layer.shadow = true; layer.shadowOpacity = v / 100; },
      });
      const sBlurCtrl = this.createSliderWithInput({
        label: '阴影模糊',
        value: Math.round(layer.shadowBlur ?? 20),
        min: 0,
        max: 100,
        step: 1,
        unit: 'px',
        apply: (v) => { layer.shadow = true; layer.shadowBlur = v; },
      });

      const offGrid = el('div', 'pop-grid-2');
      offGrid.style.marginTop = '8px';
      const oxField = el('label', 'pop-field');
      oxField.append(el('span', '', '水平偏移 X'));
      const ox = el('input'); ox.type = 'number'; ox.value = String(Math.round(layer.shadowOffsetX ?? 0));
      ox.addEventListener('change', () => this.cb.commitNumericSilently(() => { layer.shadow = true; layer.shadowOffsetX = Number(ox.value) || 0; }));
      oxField.append(ox);
      const oyField = el('label', 'pop-field');
      oyField.append(el('span', '', '垂直偏移 Y'));
      const oy = el('input'); oy.type = 'number'; oy.value = String(Math.round(layer.shadowOffsetY ?? 12));
      oy.addEventListener('change', () => this.cb.commitNumericSilently(() => { layer.shadow = true; layer.shadowOffsetY = Number(oy.value) || 0; }));
      oyField.append(oy);
      offGrid.append(oxField, oyField);
      shadowParams.append(sColorRow, sOpCtrl.element, sBlurCtrl.element, offGrid);

      shadowSwitch.addEventListener('change', () => {
        const on = Boolean(shadowSwitch.selected);
        shadowParams.hidden = !on;
        this.cb.commitChange(() => {
          layer.shadow = on;
          if (on) {
            layer.shadowBlur = layer.shadowBlur ?? 20;
            layer.shadowOffsetX = layer.shadowOffsetX ?? 0;
            layer.shadowOffsetY = layer.shadowOffsetY ?? 12;
            layer.shadowColor = layer.shadowColor ?? '#000000';
            layer.shadowOpacity = layer.shadowOpacity ?? 0.28;
          }
        });
      });

      root.append(shadowRow, shadowParams);
    });
  }

  private openPositionPopover(key: string, anchor: HTMLElement, selected: Layer[]): void {
    this.togglePopover(key, anchor, (root) => {
      const multi = selected.length > 1;
      root.append(el('div', 'pop-title', multi ? `对齐与分布（${selected.length} 个）` : '位置与对齐'));

      const alignLabel = el('div', 'pop-label');
      alignLabel.append(el('span', '', multi ? '对齐到选区外框' : '对齐到画板'));
      root.append(alignLabel);

      const alignGrid = el('div', 'pop-action-grid');
      const alignItems: Array<[AlignMode, string, string]> = [
        ['left', 'align_horizontal_left', '左对齐'],
        ['centerX', 'align_horizontal_center', '水平居中'],
        ['right', 'align_horizontal_right', '右对齐'],
        ['top', 'align_vertical_top', '顶对齐'],
        ['centerY', 'align_vertical_center', '垂直居中'],
        ['bottom', 'align_vertical_bottom', '底对齐'],
      ];
      for (const [mode, icon, label] of alignItems) {
        const b = el('button', 'pop-action-btn');
        b.type = 'button';
        b.append(iconSpan(icon), el('span', '', label));
        attachRipple(b);
        b.addEventListener('click', () => this.cb.align(mode));
        alignGrid.append(b);
      }
      root.append(alignGrid);

      if (selected.length >= 3) {
        const distLabel = el('div', 'pop-label');
        distLabel.append(el('span', '', '等距分布'));
        const distGrid = el('div', 'pop-grid-2');
        const hBtn = el('button', 'pop-action-btn');
        hBtn.type = 'button';
        hBtn.append(iconSpan('horizontal_distribute'), el('span', '', '水平等距'));
        attachRipple(hBtn);
        hBtn.addEventListener('click', () => this.cb.distribute('horizontal'));
        const vBtn = el('button', 'pop-action-btn');
        vBtn.type = 'button';
        vBtn.append(iconSpan('vertical_distribute'), el('span', '', '垂直等距'));
        attachRipple(vBtn);
        vBtn.addEventListener('click', () => this.cb.distribute('vertical'));
        distGrid.append(hBtn, vBtn);
        root.append(distLabel, distGrid);
      }

      const zLabel = el('div', 'pop-label');
      zLabel.append(el('span', '', '图层顺序'));
      const zGrid = el('div', 'pop-grid-2');
      for (const [dir, label] of [['front', '移到顶层'], ['back', '移到底层'], ['up', '上移一层'], ['down', '下移一层']] as const) {
        const b = el('button', 'pill-btn is-subtle compact', label);
        b.type = 'button';
        attachRipple(b);
        b.addEventListener('click', () => this.cb.moveZ(dir));
        zGrid.append(b);
      }
      root.append(zLabel, zGrid);

      if (selected.length === 1) {
        const layer = selected[0];
        const geoLabel = el('div', 'pop-label');
        geoLabel.append(el('span', '', '精确坐标与角度'));
        const grid = el('div', 'pop-grid-2');
        const makeNum = (label: string, val: number, onChange: (v: number) => void, minVal?: number): { wrap: HTMLElement; input: HTMLInputElement } => {
          const f = el('label', 'pop-field');
          f.append(el('span', '', label));
          const inp = el('input');
          inp.type = 'number';
          if (minVal !== undefined) inp.min = String(minVal);
          inp.value = String(Math.round(val));
          inp.addEventListener('change', () => {
            const n = Number(inp.value);
            if (Number.isFinite(n)) this.cb.commitNumericSilently(() => onChange(n));
          });
          f.append(inp);
          return { wrap: f, input: inp };
        };
        const hField = makeNum('高 H', layer.height, (v) => {
          if (layer.kind === 'text') {
            layer.height = Math.max(Math.ceil(textLayerHeight(layer)), Math.round(v));
            hField.input.value = String(Math.round(layer.height));
          } else {
            layer.height = Math.max(2, Math.round(v));
          }
        }, 2);
        const wField = makeNum('宽 W', layer.width, (v) => {
          layer.width = Math.max(2, Math.round(v));
          if (layer.kind === 'text') {
            layer.height = textLayerHeight(layer);
            hField.input.value = String(Math.round(layer.height));
          }
        }, 2);

        grid.append(
          makeNum('X', layer.x, (v) => { layer.x = Math.round(v); }).wrap,
          makeNum('Y', layer.y, (v) => { layer.y = Math.round(v); }).wrap,
          wField.wrap,
          hField.wrap,
          makeNum('旋转 °', (layer.rotation * 180) / Math.PI, (v) => { layer.rotation = (v * Math.PI) / 180; }).wrap,
        );
        if (layer.kind === 'path' && (layer.pathKind === 'line' || layer.pathKind === 'arrow')) {
          grid.append(
            makeNum('线条粗细', layer.strokeWidth, (v) => { layer.strokeWidth = Math.max(1, Math.min(160, Math.round(v))); }, 1).wrap,
          );
        }
        const flipWrap = el('div', 'pop-field');
        flipWrap.append(el('span', '', '镜像翻转'));
        const flipRow = el('div', 'pop-grid-2');
        const fx = el('button', 'pill-btn is-subtle compact', '水平');
        fx.type = 'button'; attachRipple(fx); fx.addEventListener('click', () => this.cb.flip('x'));
        const fy = el('button', 'pill-btn is-subtle compact', '垂直');
        fy.type = 'button'; attachRipple(fy); fy.addEventListener('click', () => this.cb.flip('y'));
        flipRow.append(fx, fy);
        flipWrap.append(flipRow);
        grid.append(flipWrap);
        root.append(geoLabel, grid);
      }
    });
  }

  private openMaskPopover(key: string, anchor: HTMLElement, layer: Extract<Layer, { kind: 'image' }>): void {
    this.togglePopover(key, anchor, (root) => {
      root.append(el('div', 'pop-title', '图片形状蒙版'));
      const grid = el('div', 'mask-grid');

      const noneBtn = el('button', 'mask-tile' + (!layer.maskShape ? ' is-active' : ''));
      noneBtn.type = 'button';
      noneBtn.append(iconSpan('crop_square'), el('span', '', '无蒙版'));
      attachRipple(noneBtn);
      noneBtn.addEventListener('click', () => {
        this.cb.commitChange(() => { layer.maskShape = null; });
        this.closePopover();
      });
      grid.append(noneBtn);

      for (const opt of MASK_SHAPE_OPTIONS) {
        if (!getShapeMaskPathData(opt.value)) continue;
        const btn = el('button', 'mask-tile' + (layer.maskShape === opt.value ? ' is-active' : ''));
        btn.type = 'button';
        btn.title = opt.label;
        btn.append(buildMaskSvg(opt.value), el('span', '', opt.label));
        attachRipple(btn);
        btn.addEventListener('click', () => {
          this.cb.commitChange(() => {
            layer.maskShape = opt.value;
            layer.imageFit = 'cover';
          });
          this.closePopover();
        });
        grid.append(btn);
      }
      root.append(grid);
    }, { wide: true });
  }

  // ---- Chroma Key & Blend Mode Popover --------------------------------------
  private openChromaKeyPopover(key: string, anchor: HTMLElement, layer: Extract<Layer, { kind: 'image' }>): void {
    this.togglePopover(key, anchor, (root) => {
      const ensureKey = (): ImageChromaKey => {
        if (!layer.chromaKey) layer.chromaKey = { ...DEFAULT_CHROMA_KEY };
        return layer.chromaKey;
      };
      const initKey: ImageChromaKey = layer.chromaKey ? { ...layer.chromaKey } : { ...DEFAULT_CHROMA_KEY };

      root.append(el('div', 'pop-title', '色度抠像与混合'));

      const enableRow = el('div', 'm3-switch-row');
      enableRow.style.marginTop = '0';
      enableRow.append(el('span', '', '开启色度抠像'));
      const enableSwitch = document.createElement('md-gb-switch') as MdSwitchEl;
      enableSwitch.selected = initKey.enabled;
      enableSwitch.setAttribute('aria-label', '开启色度抠像');
      enableRow.append(enableSwitch);
      root.append(enableRow);

      const presetsRow = el('div', 'm3-preset-chips');
      const presetDefs: Array<{ label: string; color: string; contiguous: boolean; tolerance: number; softness: number; despill: number }> = [
        { label: '去白底', color: '#FFFFFF', contiguous: true, tolerance: 22, softness: 18, despill: 20 },
        { label: '绿幕', color: '#00FF00', contiguous: false, tolerance: 34, softness: 20, despill: 45 },
        { label: '蓝幕', color: '#0000FF', contiguous: false, tolerance: 34, softness: 20, despill: 45 },
      ];

      const keyBody = el('div');
      keyBody.hidden = !initKey.enabled;

      const colorCard = el('div', 'm3-inline-hex-row');
      const dot = el('label', 'm3-color-dot-input sm');
      dot.style.backgroundColor = initKey.color;
      dot.title = '选择抠像颜色';
      const picker = el('input');
      picker.type = 'color';
      picker.value = /^#[0-9a-fA-F]{6}$/.test(initKey.color) ? initKey.color : '#FFFFFF';
      picker.setAttribute('aria-label', '选择抠像颜色');
      const hexInp = el('input', 'm3-stop-hex');
      hexInp.type = 'text';
      hexInp.spellcheck = false;
      hexInp.value = initKey.color.toUpperCase();
      hexInp.setAttribute('aria-label', '抠像颜色十六进制');
      dot.append(picker);

      const autoBtn = el('button', 'pill-btn is-tonal compact', '自动吸底色');
      autoBtn.type = 'button';
      autoBtn.title = '采样图片四角中值色作为背景色';
      const dropBtn = el('button', 'icon-btn sm');
      dropBtn.type = 'button';
      dropBtn.title = '在画布上点选抠像颜色';
      dropBtn.setAttribute('aria-label', '吸管取色');
      dropBtn.append(iconSpan('colorize'));

      colorCard.append(dot, hexInp, autoBtn, dropBtn);

      const contigRow = el('div', 'm3-switch-row');
      contigRow.append(el('span', '', '仅抠外围连通背景（保护高光）'));
      const contigSwitch = document.createElement('md-gb-switch') as MdSwitchEl;
      contigSwitch.selected = initKey.contiguous;
      contigSwitch.setAttribute('aria-label', '仅抠外围连通背景');
      contigRow.append(contigSwitch);

      const tolCtrl = this.createSliderWithInput({
        label: '容差',
        value: initKey.tolerance,
        min: 0,
        max: 100,
        step: 1,
        apply: (v) => { const k = ensureKey(); k.enabled = true; k.tolerance = v; },
      });
      const softCtrl = this.createSliderWithInput({
        label: '边缘羽化',
        value: initKey.softness,
        min: 0,
        max: 100,
        step: 1,
        apply: (v) => { const k = ensureKey(); k.enabled = true; k.softness = v; },
      });
      const despillCtrl = this.createSliderWithInput({
        label: '去溢色',
        value: initKey.despill,
        min: 0,
        max: 100,
        step: 1,
        apply: (v) => { const k = ensureKey(); k.enabled = true; k.despill = v; },
      });

      const syncColorUi = (hex: string): void => {
        dot.style.backgroundColor = hex;
        picker.value = hex;
        hexInp.value = hex;
      };

      for (const p of presetDefs) {
        const chip = el('button', 'm3-chip-btn', p.label);
        chip.type = 'button';
        attachRipple(chip);
        chip.addEventListener('click', () => {
          this.cb.commitChange(() => {
            layer.chromaKey = {
              enabled: true,
              color: p.color,
              tolerance: p.tolerance,
              softness: p.softness,
              despill: p.despill,
              contiguous: p.contiguous,
            };
          });
          enableSwitch.selected = true;
          keyBody.hidden = false;
          contigSwitch.selected = p.contiguous;
          syncColorUi(p.color);
          tolCtrl.setValue(p.tolerance);
          softCtrl.setValue(p.softness);
          despillCtrl.setValue(p.despill);
        });
        presetsRow.append(chip);
      }

      enableSwitch.addEventListener('change', () => {
        const on = Boolean(enableSwitch.selected);
        keyBody.hidden = !on;
        this.cb.commitChange(() => {
          ensureKey().enabled = on;
        });
      });

      contigSwitch.addEventListener('change', () => {
        const on = Boolean(contigSwitch.selected);
        this.cb.commitChange(() => {
          const k = ensureKey();
          k.enabled = true;
          k.contiguous = on;
        });
      });

      picker.addEventListener('input', () => {
        const nextHex = picker.value.toUpperCase();
        syncColorUi(nextHex);
        if (!this.liveEditActive) { this.liveEditActive = true; this.cb.beginLiveEdit(); }
        this.cb.previewChange(() => {
          const k = ensureKey();
          k.enabled = true;
          k.color = nextHex;
        });
      });
      picker.addEventListener('change', () => {
        if (this.liveEditActive) { this.liveEditActive = false; this.cb.endLiveEdit(); }
      });

      hexInp.addEventListener('change', () => {
        const norm = normalizeHexInput(hexInp.value);
        if (!norm) { hexInp.value = ensureKey().color; return; }
        syncColorUi(norm);
        this.cb.commitNumericSilently(() => {
          const k = ensureKey();
          k.enabled = true;
          k.color = norm;
        });
      });

      autoBtn.addEventListener('click', () => {
        const sampled = this.cb.sampleImageBorderColor(layer.sourceId);
        if (!sampled) return;
        syncColorUi(sampled);
        enableSwitch.selected = true;
        keyBody.hidden = false;
        this.cb.commitNumericSilently(() => {
          const k = ensureKey();
          k.enabled = true;
          k.color = sampled;
        });
      });

      dropBtn.addEventListener('click', () => {
        this.closePopover();
        this.cb.startChromaEyedropper(layer.id);
      });

      keyBody.append(colorCard, contigRow, tolCtrl.element, softCtrl.element, despillCtrl.element);

      // Blend mode section (always visible)
      const div = el('div', 'drawer-divider');
      const blendLabel = el('div', 'pop-label');
      blendLabel.append(el('span', '', '混合模式'));
      const blendGrid = el('div', 'pop-grid-3');
      const curBlend: ImageBlendMode = layer.blendMode ?? 'source-over';
      const blendBtns: HTMLButtonElement[] = [];
      for (const opt of IMAGE_BLEND_OPTIONS) {
        const b = el('button', 'm3-chip-btn' + (curBlend === opt.value ? ' is-selected' : ''), opt.label);
        b.type = 'button';
        b.title = opt.meta;
        attachRipple(b);
        b.addEventListener('click', () => {
          this.cb.commitNumericSilently(() => { layer.blendMode = opt.value; });
          for (const other of blendBtns) other.classList.remove('is-selected');
          b.classList.add('is-selected');
        });
        blendBtns.push(b);
        blendGrid.append(b);
      }

      root.append(presetsRow, keyBody, div, blendLabel, blendGrid);
    }, { wide: true });
  }

  // ---- Image Color & Tone Adjustments Popover -------------------------------
  private openImageAdjustPopover(key: string, anchor: HTMLElement, layer: Extract<Layer, { kind: 'image' }>): void {
    this.togglePopover(key, anchor, (root) => {
      const ensureAdj = (): ImageAdjustments => {
        if (!layer.adjustments) layer.adjustments = { ...DEFAULT_IMAGE_ADJUSTMENTS };
        return layer.adjustments;
      };
      const init: ImageAdjustments = layer.adjustments ? { ...DEFAULT_IMAGE_ADJUSTMENTS, ...layer.adjustments } : { ...DEFAULT_IMAGE_ADJUSTMENTS };

      const head = el('div', 'pop-title');
      head.append(el('span', '', '图片调色与滤镜'));
      const resetBtn = el('button', 'link-btn', '重置');
      resetBtn.type = 'button';
      head.append(resetBtn);
      root.append(head);

      const presetRow = el('div', 'm3-preset-chips');
      const ctrls: Record<'brightness' | 'contrast' | 'saturation' | 'temperature' | 'exposure' | 'hue', SliderControlRef> = {
        brightness: this.createSliderWithInput({
          label: '亮度', value: init.brightness, min: -100, max: 100, step: 1,
          apply: (v) => { ensureAdj().brightness = v; },
        }),
        contrast: this.createSliderWithInput({
          label: '对比度', value: init.contrast, min: -100, max: 100, step: 1,
          apply: (v) => { ensureAdj().contrast = v; },
        }),
        saturation: this.createSliderWithInput({
          label: '饱和度', value: init.saturation, min: -100, max: 100, step: 1,
          apply: (v) => { ensureAdj().saturation = v; },
        }),
        temperature: this.createSliderWithInput({
          label: '色温', value: init.temperature, min: -100, max: 100, step: 1,
          apply: (v) => { ensureAdj().temperature = v; },
        }),
        exposure: this.createSliderWithInput({
          label: '曝光', value: init.exposure, min: -100, max: 100, step: 1,
          apply: (v) => { ensureAdj().exposure = v; },
        }),
        hue: this.createSliderWithInput({
          label: '色相', value: init.hue, min: -180, max: 180, step: 1, unit: '°',
          apply: (v) => { ensureAdj().hue = v; },
        }),
      };

      const grayRow = el('div', 'm3-switch-row');
      grayRow.append(el('span', '', '黑白 / 灰度'));
      const graySw = document.createElement('md-gb-switch') as MdSwitchEl;
      graySw.selected = init.grayscale === true;
      graySw.setAttribute('aria-label', '黑白 / 灰度');
      grayRow.append(graySw);

      const invRow = el('div', 'm3-switch-row');
      invRow.style.marginTop = '4px';
      invRow.append(el('span', '', '反色'));
      const invSw = document.createElement('md-gb-switch') as MdSwitchEl;
      invSw.selected = init.invert === true;
      invSw.setAttribute('aria-label', '反色');
      invRow.append(invSw);

      const applyPresetValues = (values: Partial<ImageAdjustments>): void => {
        const next: ImageAdjustments = { ...DEFAULT_IMAGE_ADJUSTMENTS, ...values };
        this.cb.commitNumericSilently(() => { layer.adjustments = next; });
        ctrls.brightness.setValue(next.brightness);
        ctrls.contrast.setValue(next.contrast);
        ctrls.saturation.setValue(next.saturation);
        ctrls.temperature.setValue(next.temperature);
        ctrls.exposure.setValue(next.exposure);
        ctrls.hue.setValue(next.hue);
        graySw.selected = next.grayscale === true;
        invSw.selected = next.invert === true;
      };

      for (const preset of IMAGE_FILTER_PRESETS) {
        const btn = el('button', 'm3-chip-btn', preset.label);
        btn.type = 'button';
        attachRipple(btn);
        btn.addEventListener('click', () => applyPresetValues(preset.values));
        presetRow.append(btn);
      }

      resetBtn.addEventListener('click', () => applyPresetValues(DEFAULT_IMAGE_ADJUSTMENTS));
      graySw.addEventListener('change', () => this.cb.commitNumericSilently(() => { ensureAdj().grayscale = Boolean(graySw.selected); }));
      invSw.addEventListener('change', () => this.cb.commitNumericSilently(() => { ensureAdj().invert = Boolean(invSw.selected); }));

      const flipRow = el('div', 'pop-grid-2');
      flipRow.style.marginTop = '10px';
      const fx = el('button', 'pill-btn is-subtle compact', '水平翻转');
      fx.type = 'button'; attachRipple(fx); fx.addEventListener('click', () => this.cb.flip('x'));
      const fy = el('button', 'pill-btn is-subtle compact', '垂直翻转');
      fy.type = 'button'; attachRipple(fy); fy.addEventListener('click', () => this.cb.flip('y'));
      flipRow.append(fx, fy);

      root.append(
        presetRow,
        ctrls.brightness.element,
        ctrls.contrast.element,
        ctrls.saturation.element,
        ctrls.temperature.element,
        ctrls.exposure.element,
        ctrls.hue.element,
        grayRow,
        invRow,
        flipRow,
      );
    }, { wide: true });
  }

  // ---- Render Top Context Bar ----------------------------------------------
  public renderContextBar(): void {
    const root = this.contextBarContent;
    root.replaceChildren();
    const doc = this.cb.getDocument();
    const tokens = this.cb.getTokens();
    const selected = this.cb.getSelectedLayers();
    const tool = this.cb.getActiveTool();

    if (selected.length === 0) {
      root.append(
        makeCtxButton('画板背景', {
          swatch: paintCssPreview(doc.background, tokens),
          swatchChecker: doc.background.kind === 'none',
          popoverKey: 'bg-paint',
          onClick: (btn) => this.openPaintPopover('bg-paint', btn, '画板背景填充', () => doc.background, (p) => { doc.background = p; }, true),
        }),
        el('span', 'ctx-sep'),
        makeCtxButton(`${doc.width} × ${doc.height}`, {
          icon: 'aspect_ratio',
          title: '调整画板尺寸',
          onClick: () => this.cb.openDocSizeDialog(),
        }),
      );
      if (tool === 'draw') {
        root.append(el('span', 'ctx-sep'), el('span', 'ctx-badge', '画笔模式 · 按住拖动涂鸦'));
        root.append(makeCtxButton('完成', { onClick: () => this.cb.setActiveTool('select') }));
      } else if (tool === 'text') {
        root.append(el('span', 'ctx-sep'), el('span', 'ctx-badge', '文字模式 · 点击画布放置'));
        root.append(makeCtxButton('取消', { onClick: () => this.cb.setActiveTool('select') }));
      } else if (tool === 'eyedropper') {
        root.append(el('span', 'ctx-sep'), el('span', 'ctx-badge', '吸管模式 · 点击图片取色'));
        root.append(makeCtxButton('取消', { onClick: () => this.cb.setActiveTool('select') }));
      } else {
        root.append(el('span', 'ctx-spacer'), el('span', 'ctx-hint', '点选对象编辑属性 · 右键菜单更多操作'));
      }
      return;
    }

    if (selected.length > 1) {
      const first = selected[0];
      const allGrouped = selected.every((l) => Boolean(l.groupId) && l.groupId === first.groupId);
      root.append(
        el('span', 'ctx-badge', `已选 ${selected.length} 项`),
        el('span', 'ctx-sep'),
        makeCtxButton('对齐与分布', {
          icon: 'align_horizontal_left',
          primary: true,
          popoverKey: 'multi-pos',
          onClick: (btn) => this.openPositionPopover('multi-pos', btn, selected),
        }),
        makeCtxButton(allGrouped ? '解组' : '打组', {
          icon: allGrouped ? 'group_off' : 'workspaces',
          onClick: () => allGrouped ? this.cb.ungroupSelection() : this.cb.groupSelection(),
        }),
        makeCtxButton(Math.round(first.opacity * 100) + '%', {
          icon: 'opacity',
          title: '不透明度',
          popoverKey: 'multi-opacity',
          onClick: (btn) => this.openRangePopover('multi-opacity', btn, '统一不透明度', Math.round(first.opacity * 100), 0, 100, '%', (v) => {
            for (const l of selected) l.opacity = v / 100;
          }),
        }),
        makeCtxButton('', { icon: 'flip', title: '水平翻转', onClick: () => this.cb.flip('x') }),
        makeCtxButton('', { icon: 'flip_camera_android', title: '垂直翻转', onClick: () => this.cb.flip('y') }),
        el('span', 'ctx-spacer'),
        makeCtxButton('删除', { icon: 'delete', danger: true, onClick: () => this.cb.deleteSelection() }),
      );
      return;
    }

    const layer = selected[0];
    if (layer.kind === 'text') {
      const currentFont = FONT_OPTIONS.find((f) => f.family === layer.fontFamily) ?? FONT_OPTIONS[0];
      const fontBtn = makeCtxButton(currentFont.label, {
        trailingIcon: 'expand_more',
        title: '选择字体',
        popoverKey: 'text-font',
        fontFamily: currentFont.stack,
        onClick: (btn) => this.openMdMenuPopover(
          'text-font',
          btn,
          FONT_OPTIONS.map((f) => ({
            value: f.family,
            label: f.label,
            meta: f.sample,
            fontFamily: f.stack,
            selected: layer.fontFamily === f.family,
            onSelect: () => this.cb.commitChange(() => { layer.fontFamily = f.family; layer.height = textLayerHeight(layer); }),
          })),
        ),
      });
      fontBtn.classList.add('ctx-dropdown-pill');

      const stepper = el('div', 'ctx-stepper');
      const minus = el('button', '', '−'); minus.type = 'button'; minus.setAttribute('aria-label', '减小字号');
      const sizeInput = el('input'); sizeInput.type = 'number'; sizeInput.min = '8'; sizeInput.max = '512'; sizeInput.value = String(Math.round(layer.fontSize)); sizeInput.setAttribute('aria-label', '字号');
      const plus = el('button', '', '+'); plus.type = 'button'; plus.setAttribute('aria-label', '增大字号');
      minus.addEventListener('click', () => this.cb.commitChange(() => { layer.fontSize = Math.max(8, layer.fontSize - 4); layer.height = textLayerHeight(layer); }));
      plus.addEventListener('click', () => this.cb.commitChange(() => { layer.fontSize = Math.min(512, layer.fontSize + 4); layer.height = textLayerHeight(layer); }));
      sizeInput.addEventListener('change', () => {
        const v = Number(sizeInput.value);
        if (Number.isFinite(v)) {
          const nextSize = Math.min(512, Math.max(8, Math.round(v)));
          sizeInput.value = String(nextSize);
          this.cb.commitNumericSilently(() => { layer.fontSize = nextSize; layer.height = textLayerHeight(layer); });
        }
      });
      stepper.append(minus, sizeInput, plus);

      const alignIcons = { left: 'format_align_left', center: 'format_align_center', right: 'format_align_right' } as const;

      root.append(
        fontBtn,
        stepper,
        makeCtxButton('', {
          swatch: paintCssPreview(layer.color, tokens),
          title: '文字颜色 / 渐变',
          popoverKey: 'text-color',
          onClick: (btn) => this.openPaintPopover('text-color', btn, '文字颜色', () => layer.color, (p) => { layer.color = p; }, true),
        }),
        makeCtxButton('', {
          icon: 'format_bold',
          active: layer.fontWeight >= 600,
          title: '加粗',
          onClick: () => this.cb.commitChange(() => { layer.fontWeight = layer.fontWeight >= 600 ? 400 : 800; layer.height = textLayerHeight(layer); }),
        }),
        makeCtxButton('', {
          icon: 'format_italic',
          active: layer.fontStyle === 'italic',
          title: '斜体',
          onClick: () => this.cb.commitChange(() => { layer.fontStyle = layer.fontStyle === 'italic' ? 'normal' : 'italic'; }),
        }),
        makeCtxButton('', {
          icon: 'format_underlined',
          active: layer.underline === true,
          title: '下划线',
          onClick: () => this.cb.commitChange(() => { layer.underline = !layer.underline; }),
        }),
        makeCtxButton('', {
          icon: alignIcons[layer.textAlign],
          title: '对齐方式',
          popoverKey: 'text-align',
          onClick: (btn) => this.openMdMenuPopover('text-align', btn, [
            { value: 'left', label: '左对齐', icon: 'format_align_left', selected: layer.textAlign === 'left', onSelect: () => this.cb.commitChange(() => { layer.textAlign = 'left'; }) },
            { value: 'center', label: '居中对齐', icon: 'format_align_center', selected: layer.textAlign === 'center', onSelect: () => this.cb.commitChange(() => { layer.textAlign = 'center'; }) },
            { value: 'right', label: '右对齐', icon: 'format_align_right', selected: layer.textAlign === 'right', onSelect: () => this.cb.commitChange(() => { layer.textAlign = 'right'; }) },
          ]),
        }),
        makeCtxButton('间距', {
          icon: 'format_line_spacing',
          title: '行高与字间距',
          popoverKey: 'text-spacing',
          onClick: (btn) => this.openTextSpacingPopover('text-spacing', btn, layer),
        }),
        el('span', 'ctx-sep'),
        makeCtxButton('描边', {
          icon: 'border_color',
          popoverKey: 'text-stroke',
          onClick: (btn) => this.openStrokePopover('text-stroke', btn,
            () => ({ paint: layer.stroke, width: layer.strokeWidth ?? 0, style: layer.strokeStyle ?? 'solid' }),
            (patch) => {
              if (patch.paint !== undefined) layer.stroke = patch.paint;
              if (patch.width !== undefined) { layer.strokeWidth = patch.width; if (patch.width > 0) layer.stroke = layer.stroke ?? { kind: 'role', role: 'outline' }; }
              if (patch.style !== undefined) layer.strokeStyle = patch.style;
            },
          ),
        }),
        makeCtxButton('效果', {
          icon: 'blur_on',
          title: '透明度、模糊与阴影',
          popoverKey: 'layer-effects',
          onClick: (btn) => this.openEffectsPopover('layer-effects', btn, layer),
        }),
        makeCtxButton('位置', {
          icon: 'align_horizontal_center',
          popoverKey: 'layer-pos',
          onClick: (btn) => this.openPositionPopover('layer-pos', btn, [layer]),
        }),
      );
    } else if (isShapeLayer(layer)) {
      const canRound = layer.kind === 'rect' || layer.shapeName === 'basic-rect' || layer.shapeName === 'basic-roundrect';
      root.append(
        makeCtxButton('填充', {
          swatch: paintCssPreview(layer.fill, tokens),
          swatchChecker: layer.fill.kind === 'none',
          title: '填充颜色 / 渐变 / 无填充',
          popoverKey: 'shape-fill',
          onClick: (btn) => this.openPaintPopover('shape-fill', btn, '形状填充', () => layer.fill, (p) => { layer.fill = p; }, true, undefined, true),
        }),
        makeCtxButton('描边', {
          icon: 'line_weight',
          popoverKey: 'shape-stroke',
          onClick: (btn) => this.openStrokePopover('shape-stroke', btn,
            () => ({ paint: layer.stroke, width: layer.strokeWidth ?? 0, style: layer.strokeStyle ?? 'solid' }),
            (patch) => {
              if (patch.paint !== undefined) layer.stroke = patch.paint;
              if (patch.width !== undefined) { layer.strokeWidth = patch.width; if (patch.width > 0) layer.stroke = layer.stroke ?? { kind: 'role', role: 'outline' }; }
              if (patch.style !== undefined) layer.strokeStyle = patch.style;
            },
          ),
        }),
      );
      if (canRound) {
        root.append(makeCtxButton(`圆角 ${Math.round(layer.cornerRadius)}`, {
          icon: 'rounded_corner',
          popoverKey: 'shape-radius',
          onClick: (btn) => this.openRangePopover('shape-radius', btn, '圆角半径', layer.cornerRadius, 0, Math.max(0, Math.round(Math.min(layer.width, layer.height) / 2)), 'px', (v) => { layer.cornerRadius = v; }),
        }));
      }
      root.append(
        makeCtxButton('换形状', { icon: 'swap_horiz', onClick: () => this.cb.openShapeReplace() }),
        el('span', 'ctx-sep'),
        makeCtxButton(Math.round(layer.opacity * 100) + '%', {
          icon: 'opacity',
          title: '不透明度',
          popoverKey: 'layer-opacity',
          onClick: (btn) => this.openRangePopover('layer-opacity', btn, '不透明度', Math.round(layer.opacity * 100), 0, 100, '%', (v) => { layer.opacity = v / 100; }),
        }),
        makeCtxButton('效果', {
          icon: 'blur_on',
          popoverKey: 'layer-effects',
          onClick: (btn) => this.openEffectsPopover('layer-effects', btn, layer),
        }),
        makeCtxButton('位置', {
          icon: 'align_horizontal_center',
          popoverKey: 'layer-pos',
          onClick: (btn) => this.openPositionPopover('layer-pos', btn, [layer]),
        }),
        makeCtxButton('', { icon: 'flip', title: '水平翻转', onClick: () => this.cb.flip('x') }),
      );
    } else if (layer.kind === 'image') {
      const canColor = this.cb.canPickThemeFromSource(layer.sourceId);
      if (canColor) {
        root.append(makeCtxButton('取色', {
          icon: 'palette',
          primary: true,
          title: '用这张图片的配色一键换肤',
          onClick: () => this.cb.applyThemeFromImage(layer.sourceId),
        }), el('span', 'ctx-sep'));
      }
      root.append(
        makeCtxButton('抠像', {
          icon: 'auto_fix_high',
          active: hasActiveChromaKey(layer.chromaKey) || (layer.blendMode && layer.blendMode !== 'source-over') ? true : false,
          title: '色度抠像与混合模式',
          popoverKey: 'img-chroma',
          onClick: (btn) => this.openChromaKeyPopover('img-chroma', btn, layer),
        }),
        makeCtxButton('调色', {
          icon: 'tune',
          active: hasActiveAdjustments(layer.adjustments),
          title: '图片亮度 / 对比度 / 滤镜',
          popoverKey: 'img-adjust',
          onClick: (btn) => this.openImageAdjustPopover('img-adjust', btn, layer),
        }),
        makeCtxButton(layer.maskShape ? `蒙版·${shapeDisplayName(layer.maskShape)}` : '蒙版', {
          icon: 'masks',
          active: Boolean(layer.maskShape),
          popoverKey: 'img-mask',
          onClick: (btn) => this.openMaskPopover('img-mask', btn, layer),
        }),
        makeCtxButton('裁剪', { icon: 'crop', onClick: () => this.cb.openCropDialog() }),
      );
      if (!layer.maskShape) {
        root.append(makeCtxButton(`圆角 ${Math.round(layer.cornerRadius)}`, {
          icon: 'rounded_corner',
          popoverKey: 'img-radius',
          onClick: (btn) => this.openRangePopover('img-radius', btn, '图片圆角', layer.cornerRadius, 0, Math.max(0, Math.round(Math.min(layer.width, layer.height) / 2)), 'px', (v) => { layer.cornerRadius = v; }),
        }));
      }
      const fitMap = { contain: '完整显示', cover: '填满画框', stretch: '拉伸铺满' } as const;
      const curFit = layer.imageFit ?? 'contain';
      const fitBtn = makeCtxButton(fitMap[curFit], {
        trailingIcon: 'expand_more',
        title: '图片适配方式',
        popoverKey: 'img-fit',
        onClick: (btn) => this.openMdMenuPopover('img-fit', btn, [
          { value: 'contain', label: '完整显示', meta: '等比缩放，不裁切', selected: curFit === 'contain', onSelect: () => this.cb.commitChange(() => { layer.imageFit = 'contain'; }) },
          { value: 'cover', label: '填满画框', meta: '居中裁切多余部分', selected: curFit === 'cover', onSelect: () => this.cb.commitChange(() => { layer.imageFit = 'cover'; }) },
          { value: 'stretch', label: '拉伸铺满', meta: '可能改变宽高比例', selected: curFit === 'stretch', onSelect: () => this.cb.commitChange(() => { layer.imageFit = 'stretch'; }) },
        ]),
      });
      fitBtn.classList.add('ctx-dropdown-pill');

      root.append(
        fitBtn,
        makeCtxButton('边框', {
          icon: 'border_style',
          popoverKey: 'img-stroke',
          onClick: (btn) => this.openStrokePopover('img-stroke', btn,
            () => ({ paint: layer.stroke, width: layer.strokeWidth ?? 0, style: layer.strokeStyle ?? 'solid' }),
            (patch) => {
              if (patch.paint !== undefined) layer.stroke = patch.paint;
              if (patch.width !== undefined) { layer.strokeWidth = patch.width; if (patch.width > 0) layer.stroke = layer.stroke ?? { kind: 'role', role: 'outline' }; }
              if (patch.style !== undefined) layer.strokeStyle = patch.style;
            },
          ),
        }),
        makeCtxButton('效果', {
          icon: 'blur_on',
          title: '透明度、模糊与阴影',
          popoverKey: 'layer-effects',
          onClick: (btn) => this.openEffectsPopover('layer-effects', btn, layer),
        }),
        makeCtxButton('位置', {
          icon: 'align_horizontal_center',
          popoverKey: 'layer-pos',
          onClick: (btn) => this.openPositionPopover('layer-pos', btn, [layer]),
        }),
        makeCtxButton('换图', { icon: 'image', onClick: () => this.cb.openImageReplace() }),
      );
    } else if (layer.kind === 'path') {
      root.append(
        makeCtxButton('线条颜色', {
          swatch: paintCssPreview(layer.stroke, tokens),
          popoverKey: 'path-color',
          onClick: (btn) => this.openPaintPopover('path-color', btn, '线条颜色', () => layer.stroke, (p) => { layer.stroke = p; }, false),
        }),
        makeCtxButton(`粗细 ${Math.round(layer.strokeWidth)}`, {
          icon: 'line_weight',
          popoverKey: 'path-width',
          onClick: (btn) => this.openRangePopover('path-width', btn, '线条粗细', layer.strokeWidth, 1, 80, 'px', (v) => { layer.strokeWidth = v; }),
        }),
        makeCtxButton(Math.round(layer.opacity * 100) + '%', {
          icon: 'opacity',
          title: '不透明度',
          popoverKey: 'layer-opacity',
          onClick: (btn) => this.openRangePopover('layer-opacity', btn, '不透明度', Math.round(layer.opacity * 100), 0, 100, '%', (v) => { layer.opacity = v / 100; }),
        }),
        makeCtxButton('效果', {
          icon: 'blur_on',
          popoverKey: 'layer-effects',
          onClick: (btn) => this.openEffectsPopover('layer-effects', btn, layer),
        }),
        makeCtxButton('位置', {
          icon: 'align_horizontal_center',
          popoverKey: 'layer-pos',
          onClick: (btn) => this.openPositionPopover('layer-pos', btn, [layer]),
        }),
      );
      if (this.cb.hasActivePathNode()) {
        root.append(makeCtxButton('删节点', { icon: 'remove_circle_outline', danger: true, onClick: () => this.cb.deleteActivePathNode() }));
      }
    }

    if (layer.groupId) {
      root.append(makeCtxButton('解组', { icon: 'group_off', onClick: () => this.cb.ungroupSelection() }));
    }
    root.append(
      el('span', 'ctx-spacer'),
      makeCtxButton('', { icon: 'delete', danger: true, title: '删除 (Delete)', onClick: () => this.cb.deleteSelection() }),
    );
  }

  // ---- Custom Right-Click Context Menu -------------------------------------
  public openContextMenu(clientX: number, clientY: number, hitLayer: Layer | null): void {
    this.closePopover();
    const root = this.menuEl;
    root.replaceChildren();
    const selected = this.cb.getSelectedLayers();

    const addItem = (label: string, icon: string, action: () => void, opts: { kbd?: string; danger?: boolean; disabled?: boolean } = {}): void => {
      const btn = el('button', 'ctx-menu-item' + (opts.danger ? ' danger' : ''));
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      if (opts.disabled) btn.disabled = true;
      const left = el('span', 'ctx-menu-item-left');
      left.append(iconSpan(icon), el('span', '', label));
      btn.append(left);
      if (opts.kbd) btn.append(el('span', 'ctx-menu-kbd', opts.kbd));
      attachRipple(btn);
      btn.addEventListener('click', () => {
        this.closeContextMenu();
        action();
      });
      root.append(btn);
    };
    const sep = (): void => { root.append(el('div', 'ctx-menu-sep')); };

    if (!hitLayer && !selected.length) {
      addItem('粘贴', 'content_paste', () => this.cb.pasteSelection(), { kbd: 'Ctrl+V', disabled: !this.cb.hasClipboard() });
      sep();
      addItem('画板尺寸…', 'aspect_ratio', () => this.cb.openDocSizeDialog());
    } else {
      const single = selected.length === 1 ? selected[0] : null;
      if (single && single.kind === 'image' && this.cb.canPickThemeFromSource(single.sourceId)) {
        addItem('以此图提取画板配色', 'palette', () => this.cb.applyThemeFromImage(single.sourceId));
        sep();
      }
      addItem('复制', 'content_copy', () => this.cb.copySelection(), { kbd: 'Ctrl+C' });
      addItem('粘贴', 'content_paste', () => this.cb.pasteSelection(), { kbd: 'Ctrl+V', disabled: !this.cb.hasClipboard() });
      addItem('创建副本', 'file_copy', () => this.cb.duplicateSelection(), { kbd: 'Ctrl+D' });
      if (single) {
        addItem('复制样式', 'format_paint', () => this.cb.copyStyle());
        addItem('粘贴样式', 'brush', () => this.cb.pasteStyle(), { disabled: !this.cb.hasClipboardStyle() });
      }
      sep();
      addItem('置于顶层', 'flip_to_front', () => this.cb.moveZ('front'));
      addItem('上移一层', 'arrow_upward', () => this.cb.moveZ('up'));
      addItem('下移一层', 'arrow_downward', () => this.cb.moveZ('down'));
      addItem('置于底层', 'flip_to_back', () => this.cb.moveZ('back'));
      sep();
      addItem(selected.length > 1 ? '水平居中（选区）' : '水平居中（画板）', 'align_horizontal_center', () => this.cb.align('centerX'));
      addItem(selected.length > 1 ? '垂直居中（选区）' : '垂直居中（画板）', 'align_vertical_center', () => this.cb.align('centerY'));
      if (selected.length >= 3) {
        addItem('水平等距分布', 'horizontal_distribute', () => this.cb.distribute('horizontal'));
        addItem('垂直等距分布', 'vertical_distribute', () => this.cb.distribute('vertical'));
      }
      if (selected.length > 1) {
        const grouped = selected.every((l) => Boolean(l.groupId) && l.groupId === selected[0].groupId);
        addItem(grouped ? '解组' : '打组', grouped ? 'group_off' : 'workspaces', () => grouped ? this.cb.ungroupSelection() : this.cb.groupSelection());
      } else if (single?.groupId) {
        addItem('解组', 'group_off', () => this.cb.ungroupSelection());
      }
      sep();
      const locked = selected.some((l) => l.locked);
      addItem(locked ? '解锁' : '锁定', locked ? 'lock_open' : 'lock', () => this.cb.toggleLock());
      addItem('隐藏 / 显示', 'visibility_off', () => this.cb.toggleVisible());
      addItem('删除', 'delete', () => this.cb.deleteSelection(), { kbd: 'Del', danger: true });
    }

    root.hidden = true;
    root.hidden = false;
    const pad = 8;
    const w = root.offsetWidth || 220;
    const h = root.offsetHeight || 280;
    const left = Math.min(Math.max(pad, clientX), window.innerWidth - w - pad);
    const top = Math.min(Math.max(pad, clientY), window.innerHeight - h - pad);
    root.style.left = Math.round(left) + 'px';
    root.style.top = Math.round(top) + 'px';
  }
}
