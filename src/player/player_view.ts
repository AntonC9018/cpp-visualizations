// Interactive step-by-step execution player view.
import type { ExecutionTrace } from '../core/trace_format.ts';
import {
  CODE_SIZE,
  FIELD_COLOURS,
  type IconName,
  KEYWORDS,
  PALETTE,
  type Palette,
  type PlayerStrings,
  T,
  TYPE_COLOURS,
  VARIABLE_COLOURS,
  icon,
  strings,
  themeName,
} from './constants.ts';
import {
  type Geometry,
  type GeometryOptions,
  type LayoutConfig,
  type LayoutMode,
  NARROW_STACK_BELOW,
  type TypeTarget,
  geometry,
} from './geometry.ts';
import { type PreparedModel, prepare, stepFocus, stepSeconds, stepWalkSeconds } from './model.ts';
import { lineTargets, placeLineTargets } from './parts/code_panel.ts';
import { type SceneContext, type TraceView, describe, viewOf } from './views/index.ts';
import { esc } from './svg.ts';

const DEFAULT_MAX_VIEWPORT_HEIGHT_FRACTION = 0.76;
const DEFAULT_MIN_CODE_PX = 12;
const FALLBACK_CONTROLS_HEIGHT = 78;

function parsePositiveNumber(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function parseBool(raw: string | undefined): boolean | undefined {
  if (raw === undefined) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === 'true' || v === '1' || v === '') return true;
  if (v === 'false' || v === '0') return false;
  return undefined;
}

/** Read per-player `data-cv-*` layout attributes from the host element. */
export function readHostLayoutConfig(host: HTMLElement): LayoutConfig {
  const ds = host.dataset;
  const cfg: LayoutConfig = {};
  const layout = ds.cvLayout?.trim().toLowerCase();
  if (layout === 'auto' || layout === 'side-by-side' || layout === 'stacked') {
    cfg.layout = layout as LayoutMode;
  }
  const rawMaxH = ds.cvMaxHeight?.trim().toLowerCase();
  if (rawMaxH === 'none' || rawMaxH === '0' || rawMaxH === 'off') {
    cfg.maxHeight = null;
  } else {
    const n = parsePositiveNumber(rawMaxH);
    if (n !== undefined) cfg.maxHeight = n;
  }
  const frac = parsePositiveNumber(ds.cvMaxHeightFraction);
  if (frac !== undefined && frac <= 1) cfg.maxViewportHeightFraction = frac;
  const maxScale = parsePositiveNumber(ds.cvMaxScale);
  if (maxScale !== undefined) cfg.maxScale = maxScale;
  const minBytePx = parsePositiveNumber(ds.cvMinBytePx);
  if (minBytePx !== undefined) cfg.minBytePx = minBytePx;
  const minCodePx = parsePositiveNumber(ds.cvMinCodePx);
  if (minCodePx !== undefined) cfg.minCodePx = minCodePx;
  const targetCodePx = parsePositiveNumber(ds.cvTargetCodePx);
  if (targetCodePx !== undefined) cfg.targetCodePx = targetCodePx;
  const expand = parseBool(ds.cvExpandCells);
  if (expand !== undefined) cfg.expandStackedCells = expand;
  const wrapAbove = parsePositiveNumber(ds.cvWrapFlushAbove);
  if (wrapAbove !== undefined) cfg.wrapFlushAbove = Math.floor(wrapAbove);
  return cfg;
}

function globalLayoutConfig(): LayoutConfig {
  if (typeof window === 'undefined') return {};
  return (window as { CourseVisualizationConfig?: LayoutConfig }).CourseVisualizationConfig ?? {};
}

export class Player {
  host: HTMLElement;
  m: PreparedModel;
  S: PlayerStrings;
  view: TraceView;
  index: number;
  elapsed: number;
  duration: number;
  rate: number;
  /** Steps jump to their settled state instead of animating. */
  instant: boolean;
  /** Memory's byte order, for a view that draws bytes. */
  littleEndian: boolean;
  running: boolean;
  continuous: boolean;
  pristine: boolean;
  animated: boolean;
  frame: number;
  last: number;
  stale: boolean;
  root!: HTMLDivElement;
  controls!: HTMLDivElement;
  svg!: SVGSVGElement;
  scene!: SVGGElement;
  lines!: Element[];
  playButton!: HTMLButtonElement;
  scrub!: HTMLInputElement;
  count!: HTMLSpanElement;
  status!: HTMLDivElement;
  typeBox!: HTMLDivElement;
  stacked: boolean | null;
  layoutConfig: LayoutConfig;
  private layoutWidth: number | undefined;
  private layoutStageHeight: number | null | undefined;
  private effectiveMaxScale: number;
  private syncSpeedMenu: (() => void) | null = null;
  observer: ResizeObserver | null = null;
  private onWindowResize: (() => void) | null = null;
  P!: Palette;
  g!: Geometry;
  shownType: TypeTarget | null;

  constructor(host: HTMLElement, trace: ExecutionTrace, layoutConfig: LayoutConfig = {}) {
    this.host = host;
    this.m = prepare(trace);
    this.S = strings();
    this.view = viewOf(this.m);
    this.layoutConfig = { ...layoutConfig };
    this.effectiveMaxScale = this.view.sizing.maxScale;
    this.index = 0;
    this.elapsed = 0;
    this.duration = 0;
    this.rate = 1;
    this.instant = false;
    this.littleEndian = true;
    this.running = false;
    this.continuous = false;
    this.pristine = true;
    this.animated = false;
    this.frame = 0;
    this.last = 0;
    this.stale = false;
    this.stacked = null;
    this.shownType = null;
    this.build();
    this.theme();
    this.settle(0);
  }

  build(): void {
    const S = this.S;
    const root = document.createElement('div');
    root.className = 'cv-player not-content';
    root.tabIndex = 0;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', this.m.trace.title || S.stage);
    const button = (action: string, label: string, iconName: IconName, extra = ''): string =>
      `<button type="button" class="cv-button${extra}" ` +
      `data-action="${action}" aria-label="${esc(label)}" title="${esc(label)}">${icon(iconName)}` +
      `<span class="cv-label">${esc(label)}</span></button>`;
    const order = (side: 'le' | 'be', label: string, title: string): string =>
      `<button type="button" class="cv-endian-seg" data-endian-side="${side}" ` +
      `aria-pressed="${(side === 'le') === this.littleEndian}" title="${esc(title)}">${esc(label)}</button>`;
    const endianToggle = this.view.byteOrder
      ? `<div class="cv-endian" role="group" aria-label="${esc(S.byteOrder)}">` +
        order('le', S.littleEndianShort, S.littleEndian) +
        order('be', S.bigEndianShort, S.bigEndian) +
        '</div>'
      : '';
    root.innerHTML =
      '<div class="cv-view">' +
      `<svg class="cv-stage" role="group" aria-label="${esc(S.stage)}" xmlns="http://www.w3.org/2000/svg">` +
      `<g class="cv-scene" aria-hidden="true"></g><g class="cv-lines">${lineTargets(this.m, S)}</g></svg>` +
      '<div class="cv-type" aria-hidden="true" hidden></div></div>' +
      '<div class="cv-controls"><div class="cv-transport">' +
      button('play', S.play, 'play', ' cv-primary') +
      button('back', S.back, 'back') +
      button('next', S.next, 'next') +
      button('replay', S.replay, 'replay', ' cv-icon-only') +
      `<select class="cv-speed" aria-label="${esc(S.speed)}" title="${esc(S.speed)}">` +
      [0.5, 1, 1.5, 2]
        .map(v => `<option value="${v}"${v === 1 ? ' selected' : ''}>${v}×</option>`)
        .join('') +
      `<option value="instant" title="${esc(S.instant)}" aria-label="${esc(S.instant)}">⚡</option>` +
      '</select>' +
      endianToggle +
      button('reset', S.reset, 'reset', ' cv-reset') +
      '</div>' +
      `<div class="cv-progress"><input class="cv-scrub" type="range" min="0" max="${this.m.steps.length - 1}" value="0" ` +
      `step="1" aria-label="${esc(S.scrub)}"><span class="cv-count"></span></div></div>` +
      '<div class="cv-status" aria-live="polite"></div>';
    this.host.append(root);
    this.root = root;
    this.controls = root.querySelector('.cv-controls') as HTMLDivElement;
    this.svg = root.querySelector('.cv-stage') as SVGSVGElement;
    this.scene = root.querySelector('.cv-scene') as SVGGElement;
    this.lines = [...root.querySelectorAll('.cv-line')];
    this.playButton = root.querySelector('[data-action=play]') as HTMLButtonElement;
    this.scrub = root.querySelector('.cv-scrub') as HTMLInputElement;
    this.count = root.querySelector('.cv-count') as HTMLSpanElement;
    this.status = root.querySelector('.cv-status') as HTMLDivElement;
    root.querySelector('.cv-transport')!.addEventListener('click', event => {
      const target = (event.target as Element | null)?.closest('[data-action]') as HTMLElement | null;
      if (target && target.dataset.action) {
        this.invokeAction(target.dataset.action);
      }
      const side = (event.target as Element | null)?.closest('[data-endian-side]') as HTMLElement | null;
      if (side) this.byteOrder(side.dataset.endianSide === 'le');
    });
    const menu = root.querySelector('.cv-speed') as HTMLSelectElement;
    const instant = menu.querySelector('option[value=instant]') as HTMLOptionElement;
    // The menu keeps the width of `1.5×`: a word would push the controls onto two rows. So
    // Instant is a glyph once chosen, and a word to find (and type) while the menu has focus.
    const spell = (): void => {
      const focused = document.activeElement === menu;
      instant.textContent = focused && menu.value !== 'instant' ? `${S.instant} ⚡` : '⚡';
    };
    const syncMenu = (): void => {
      const choice = this.instant ? 'instant' : String(this.rate);
      if (menu.value !== choice) menu.value = choice;
      const label = choice === 'instant' ? `${S.speed}: ${S.instant}` : S.speed;
      menu.title = label;
      menu.setAttribute('aria-label', label);
      spell();
    };
    this.syncSpeedMenu = syncMenu;
    menu.addEventListener('focus', spell);
    menu.addEventListener('blur', spell);
    menu.addEventListener('change', () => {
      this.speed(menu.value);
    });
    this.scrub.addEventListener('input', () => {
      this.pristine = false;
      this.settle(Number(this.scrub.value));
    });
    this.svg.addEventListener('click', event => {
      const line = (event.target as Element | null)?.closest('[data-line]') as HTMLElement | null;
      if (line && line.dataset.line !== undefined) {
        this.line(Number(line.dataset.line));
      }
    });
    root.addEventListener('keydown', event => this.key(event));
    this.typeBox = root.querySelector('.cv-type') as HTMLDivElement;
    this.svg.addEventListener('pointermove', event => this.hoverType(event));
    this.svg.addEventListener('pointerdown', event => this.hoverType(event));
    this.svg.addEventListener('pointerleave', () => this.hoverType(null));
    this.stacked = null;
    if (window.ResizeObserver) {
      this.observer = new ResizeObserver(() => {
        if (this.root.clientWidth !== this.layoutWidth || this.stageHeightBudget(this.root.clientWidth) !== this.layoutStageHeight) {
          this.refresh();
        }
      });
      this.observer.observe(root);
    }
    this.onWindowResize = () => {
      if (this.root.clientWidth !== this.layoutWidth || this.stageHeightBudget(this.root.clientWidth) !== this.layoutStageHeight) {
        this.refresh();
      }
    };
    window.addEventListener('resize', this.onWindowResize);
  }

  /** Update layout parameters at runtime and re-render. */
  setLayout(config: LayoutConfig): void {
    this.layoutConfig = { ...this.layoutConfig, ...config };
    this.layoutWidth = undefined;
    this.layoutStageHeight = undefined;
    this.refresh();
  }

  private resolvedLayoutConfig(): LayoutConfig {
    return {
      ...globalLayoutConfig(),
      ...readHostLayoutConfig(this.host),
      ...this.layoutConfig,
    };
  }

  private stageHeightBudget(width: number): number | null {
    const cfg = this.resolvedLayoutConfig();
    if (cfg.maxHeight === null || cfg.maxHeight === 0) return null;
    let maxPlayerHeight: number | null = null;
    if (typeof cfg.maxHeight === 'number' && cfg.maxHeight > 0) {
      maxPlayerHeight = cfg.maxHeight;
    } else if (typeof window !== 'undefined' && window.innerHeight > 0) {
      const vh = window.innerHeight;
      const vw = window.innerWidth || width;
      const isNarrowPortrait = width > 0 && width < NARROW_STACK_BELOW && vh > vw * 1.15;
      // Fit within 75-80% of the viewport height so the header, summary, and taskbar stay clear.
      const defaultFraction = isNarrowPortrait ? 0.80 : DEFAULT_MAX_VIEWPORT_HEIGHT_FRACTION;
      const fraction = cfg.maxViewportHeightFraction ?? defaultFraction;
      maxPlayerHeight = Math.floor(vh * fraction);
    }
    if (maxPlayerHeight === null) return null;
    // Controls a page hides take no room; ones not laid out yet take their usual height.
    const hidden = !this.controls || getComputedStyle(this.controls).display === 'none';
    const controlsH = hidden ? 0 : this.controls.offsetHeight || FALLBACK_CONTROLS_HEIGHT;
    return Math.max(200, maxPlayerHeight - controlsH);
  }

  /** Draw memory in the given byte order. */
  byteOrder(littleEndian: boolean): void {
    if (littleEndian === this.littleEndian) return;
    this.littleEndian = littleEndian;
    for (const side of this.root.querySelectorAll<HTMLElement>('[data-endian-side]')) {
      side.setAttribute('aria-pressed', String((side.dataset.endianSide === 'le') === littleEndian));
    }
    this.refresh();
  }

  private invokeAction(action: string): void {
    switch (action) {
      case 'play':
        this.play();
        break;
      case 'back':
        this.back();
        break;
      case 'next':
        this.next();
        break;
      case 'replay':
        this.replay();
        break;
      case 'reset':
        this.reset();
        break;
      case 'end':
        this.end();
        break;
    }
  }

  key(event: KeyboardEvent): void {
    const target = event.target as Element | null;
    if (!target) return;
    const lineEl = target.closest('[data-line]') as HTMLElement | null;
    if (lineEl && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.line(Number(lineEl.dataset.line));
      return;
    }
    if (target.matches('input, select, textarea')) return;
    const actions: Record<string, string> = {
      ArrowLeft: 'back',
      ArrowRight: 'next',
      Home: 'reset',
      End: 'end',
    };
    if (actions[event.key]) {
      event.preventDefault();
      this.invokeAction(actions[event.key]);
    } else if (event.key === ' ' && !target.matches('button')) {
      event.preventDefault();
      this.play();
    }
  }

  hoverType(event: PointerEvent | null): void {
    const targets = this.g ? this.g.typeTargets : [];
    let hit: TypeTarget | null = null;
    if (event && targets.length) {
      const matrix = this.svg.getScreenCTM();
      if (matrix) {
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        hit =
          targets.find(
            t =>
              point.x >= t.x &&
              point.x <= t.x + t.w &&
              point.y >= t.y &&
              point.y <= t.y + t.h
          ) ?? null;
      }
    }
    this.svg.style.cursor = hit ? 'help' : '';
    if (!hit) {
      this.typeBox.hidden = true;
      this.shownType = null;
      return;
    }
    if (this.shownType !== hit) {
      this.shownType = hit;
      this.typeBox.innerHTML =
        '<pre>' +
        this.m.types[hit.type]
          .split(/(\b[A-Za-z_]\w*\b)/)
          .map(token => {
            const field = this.g.field(token);
            return field
              ? `<span style="color:${field.fieldColor}">${esc(token)}</span>`
              : KEYWORDS.has(token)
                ? `<span class="cv-type-keyword">${esc(token)}</span>`
                : esc(token);
          })
          .join('') +
        '</pre>';
      this.typeBox.hidden = false;
      const view = this.typeBox.parentElement!.getBoundingClientRect();
      const stage = this.svg.getBoundingClientRect();
      const scale = stage.width / this.g.width;
      const box = this.typeBox;
      const left = stage.left - view.left + (hit.x + hit.w / 2) * scale - box.offsetWidth / 2;
      const top = stage.top - view.top + hit.y * scale - box.offsetHeight - 6;
      box.style.left = `${Math.max(4, Math.min(view.width - box.offsetWidth - 4, left))}px`;
      box.style.top = `${top >= 4 ? top : stage.top - view.top + (hit.y + hit.h) * scale + 6}px`;
    }
  }

  theme(): void {
    this.root.dataset.cvTheme = themeName();
    const style = getComputedStyle(this.root);
    const read = (name: string): string => style.getPropertyValue('--cv-' + name).trim();
    const P: Record<string, any> = { outputLabel: this.S.output };
    for (const name of PALETTE) {
      const camel = name.replace(/-(\w)/g, (_, ch: string) => ch.toUpperCase());
      P[camel] = read(name) || '#808080';
    }
    P.vars = Array.from({ length: VARIABLE_COLOURS }, (_, i) => read('var-' + i) || '#808080');
    P.fields = Array.from({ length: FIELD_COLOURS }, (_, i) => read('field-' + i) || '#808080');
    P.types = Array.from({ length: TYPE_COLOURS }, (_, i) => read('type-' + i) || '#808080');
    this.P = P as Palette;
    this.layoutWidth = undefined;
    this.layoutStageHeight = undefined;
  }

  refresh(): void {
    this.theme();
    this.render(this.animated);
    if (this.animated) this.seek(this.elapsed);
  }

  private computeLayout(width: number, maxStageHeight: number | null): {
    g: Geometry;
    stacked: boolean;
    maxScale: number;
  } {
    const cfg = this.resolvedLayoutConfig();
    const { view, m } = this;
    const baseOpts: GeometryOptions = view.geometry?.(m, 1) ?? {};
    const squeezable: GeometryOptions =
      view.geometry && view.sizing.minSqueeze !== undefined && view.sizing.minSqueeze < 1
        ? { squeezed: { min: view.sizing.minSqueeze, options: (squeeze: number) => view.geometry!(m, squeeze) } }
        : {};
    const commonOpts: GeometryOptions = {
      ...baseOpts,
      ...squeezable,
      maxStageHeight,
      ...(cfg.targetCodePx !== undefined ? { targetCodePx: cfg.targetCodePx } : {}),
      ...(cfg.expandStackedCells !== undefined ? { expandStackedCells: cfg.expandStackedCells } : {}),
      ...(cfg.minBytePx !== undefined ? { minBytePx: cfg.minBytePx } : {}),
      ...(cfg.wrapFlushAbove !== undefined ? { wrapFlushAbove: cfg.wrapFlushAbove } : {}),
    };
    const narrowContainer = width > 0 && width < NARROW_STACK_BELOW;
    const sideMaxScale = cfg.maxScale ?? this.view.sizing.maxScale;
    const stackedMaxScale =
      cfg.maxScale ??
      (narrowContainer ? this.view.sizing.maxScale : (this.view.sizing.stackedMaxScale ?? this.view.sizing.maxScale));

    const buildSide = (squeeze = true) => {
      const opts = { ...commonOpts, maxScale: sideMaxScale };
      if (!squeeze) delete opts.squeezed;
      const g = geometry(this.m, this.P, false, width, opts);
      return { g, stacked: false, maxScale: sideMaxScale };
    };
    const buildStacked = () => {
      const g = geometry(this.m, this.P, true, width, {
        ...commonOpts,
        maxScale: stackedMaxScale,
        ...(commonOpts.minBytePx === undefined && this.view.sizing.minBytePx !== undefined
          ? { minBytePx: this.view.sizing.minBytePx }
          : {}),
      });
      return { g, stacked: true, maxScale: stackedMaxScale };
    };

    const mode = cfg.layout ?? 'auto';
    if (mode === 'stacked') return buildStacked();
    if (mode === 'side-by-side') return buildSide();
    if (width > 0 && width < this.view.sizing.stackBelow) return buildStacked();
    if (!baseOpts.flush || width <= 0) return buildSide();

    // Flush views (bits, punning) on medium/desktop widths: prefer side-by-side when both code
    // and byte cells stay comfortably readable; otherwise stack and use the full container width.
    // A squeeze only makes the chosen arrangement larger: it never decides the arrangement.
    const side = buildSide(false);
    const sideScale = Math.min(sideMaxScale, width / side.g.width);
    const sideCodePx = CODE_SIZE * sideScale;
    const sideBytePx = side.g.byteWidth * sideScale;
    const minCodePx = cfg.minCodePx ?? DEFAULT_MIN_CODE_PX;
    const minBytePx = cfg.minBytePx ?? this.view.sizing.minBytePx ?? 26;
    if (sideCodePx >= minCodePx && sideBytePx >= minBytePx) {
      return squeezable.squeezed ? buildSide() : side;
    }
    return buildStacked();
  }

  render(animate: boolean): void {
    const width = this.root.clientWidth;
    const maxStageHeight = this.stageHeightBudget(width);
    if (width !== this.layoutWidth || maxStageHeight !== this.layoutStageHeight) {
      const layout = this.computeLayout(width, maxStageHeight);
      this.stacked = layout.stacked;
      this.g = layout.g;
      this.effectiveMaxScale = layout.maxScale;
      this.layoutWidth = width;
      this.layoutStageHeight = maxStageHeight;
      this.shownType = null;
      this.typeBox.hidden = true;
    }
    const steps = this.m.steps;
    const step = steps[this.index];
    const prev = this.index ? steps[this.index - 1] : null;
    const g = this.g;
    const c: SceneContext = {
      m: this.m,
      g,
      P: this.P,
      S: this.S,
      index: this.index,
      step,
      prev,
      animate,
      op: animate ? step.op : null,
      focus: stepFocus(this.m, this.index, animate),
      littleEndian: this.littleEndian,
    };
    const ctx = this.view.resolveContext ? this.view.resolveContext(c) : c;
    this.animated = animate;
    this.svg.setAttribute('viewBox', `0 0 ${Math.ceil(g.width)} ${Math.ceil(g.height)}`);
    let maxWidth = Math.ceil(g.width * this.effectiveMaxScale);
    if (maxStageHeight !== null && g.height > 0) {
      const heightLimitedWidth = Math.floor((maxStageHeight * g.width) / g.height);
      maxWidth = Math.min(maxWidth, heightLimitedWidth);
    }
    this.svg.style.maxWidth = `min(100%, ${Math.max(1, maxWidth)}px)`;
    this.scene.innerHTML = `<rect width="100%" height="100%" fill="${this.P.bg}"/>` + this.view.scene(ctx);
    placeLineTargets(g, this.lines);
    this.finishPaths();
    this.seek(0);
    this.update(describe(ctx));
  }

  finishPaths(): void {
    for (const path of this.scene.querySelectorAll<SVGGeometryElement & HTMLElement>(
      '[data-grow],[data-follow]'
    )) {
      const length = path.getTotalLength();
      const grow = path.dataset.grow !== undefined;
      const begin = Number(grow ? path.dataset.grow : path.dataset.follow);
      const dur = grow ? 0.6 : T.follow;
      path.setAttribute('stroke-dasharray', `${length} ${length}`);
      path.setAttribute('stroke-dashoffset', String(length));
      const add = (attributes: Record<string, string | number>): void => {
        const animation = document.createElementNS(this.svg.namespaceURI, 'animate');
        for (const [key, value] of Object.entries(attributes)) {
          animation.setAttribute(key, String(value));
        }
        path.append(animation);
      };
      add({
        attributeName: 'stroke-dashoffset',
        from: length,
        to: 0,
        begin: begin + 's',
        dur: dur + 's',
        calcMode: 'spline',
        keyTimes: '0;1',
        keySplines: '0.4 0 0.2 1',
        fill: 'freeze',
      });
      if (!grow) {
        add({
          attributeName: 'opacity',
          from: 1,
          to: 0,
          begin: begin + dur + 0.25 + 's',
          dur: '0.4s',
          fill: 'freeze',
        });
      }
    }
  }

  seek(seconds: number): void {
    this.svg.pauseAnimations();
    this.svg.setCurrentTime(seconds);
  }

  update(description?: string): void {
    const last = this.m.steps.length - 1;
    this.playButton.querySelector('.cv-icon')!.outerHTML = icon(this.running ? 'pause' : 'play');
    const label = this.running ? this.S.pause : this.S.play;
    this.playButton.querySelector('.cv-label')!.textContent = label;
    this.playButton.setAttribute('aria-label', label);
    this.playButton.title = label;
    for (const [action, disabled] of [
      ['back', this.index === 0],
      ['next', this.index === last],
    ] as const) {
      const button = this.root.querySelector(`[data-action=${action}]`) as HTMLButtonElement;
      if (disabled && document.activeElement === button) {
        this.root.focus({ preventScroll: true });
      }
      button.disabled = disabled;
    }
    this.scrub.value = String(this.index);
    this.count.textContent = `${this.index + 1} / ${last + 1}`;
    if (description !== undefined && this.status.textContent !== description) {
      this.status.textContent = description;
    }
  }

  settle(index: number): void {
    this.stop();
    this.continuous = false;
    this.index = Math.max(0, Math.min(this.m.steps.length - 1, index));
    this.elapsed = this.duration = 0;
    this.render(false);
  }

  start(index: number, autoplay = false): void {
    this.stop();
    this.pristine = false;
    this.continuous = autoplay;
    this.index = index;
    this.elapsed = 0;
    // Instant, a step shows settled; playing, it holds there a moment before the next.
    this.duration = this.instant ? (autoplay ? T.instantHold : 0) : (this.view.stepSeconds ? this.view.stepSeconds(this.m, index) : stepSeconds(this.m.steps, index));
    this.render(!this.instant);
    if (this.duration > 0 || autoplay) this.resume();
  }

  /**
   * A speed menu choice: a playback rate, or `instant`. A step under way at Instant settles: a
   * running one holds there before the next, a paused one stays paused.
   */
  speed(choice: string): void {
    this.instant = choice === 'instant';
    if (!this.instant) this.rate = Number(choice);
    this.syncSpeedMenu?.();
    if (!this.instant || !this.animated) return;
    if (this.running) {
      this.start(this.index, this.continuous);
    } else if (!this.finished) {
      this.render(false);
      this.elapsed = this.duration = 0;
    }
  }

  resume(): void {
    this.running = true;
    this.last = performance.now();
    this.update();
    if (!this.frame) this.frame = requestAnimationFrame(now => this.tick(now));
  }

  stop(): void {
    this.running = false;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  pause(): void {
    this.stop();
    this.update();
  }

  disconnect(): void {
    this.pause();
    this.observer?.disconnect();
    this.observer = null;
    if (this.onWindowResize) {
      window.removeEventListener('resize', this.onWindowResize);
      this.onWindowResize = null;
    }
  }

  tick(now: number): void {
    this.frame = 0;
    if (!this.running) return;
    // The rate speeds animations; a settled step's hold is wall-clock time.
    const rate = this.animated ? this.rate : 1;
    this.elapsed = Math.min(this.duration, this.elapsed + ((now - this.last) / 1000) * rate);
    this.last = now;
    if (this.animated) this.seek(this.elapsed);
    if (this.elapsed < this.duration) {
      this.frame = requestAnimationFrame(time => this.tick(time));
      return;
    }
    this.running = false;
    if (this.continuous && this.index < this.m.steps.length - 1) {
      this.start(this.index + 1, true);
    } else {
      this.continuous = false;
      this.render(false);
      this.elapsed = this.duration;
      this.update();
    }
  }

  get finished(): boolean {
    return this.elapsed >= this.duration;
  }

  play(): void {
    if (this.running) return this.pause();
    const last = this.m.steps.length - 1;
    if (this.pristine || (this.index === last && this.finished)) {
      this.start(0, true);
    } else if (this.finished) {
      this.start(this.index + 1, true);
    } else {
      this.continuous = true;
      this.resume();
    }
  }

  next(): void {
    if (this.index < this.m.steps.length - 1) this.start(this.index + 1);
  }

  back(): void {
    this.pristine = false;
    this.settle(this.index - 1);
  }

  replay(): void {
    this.start(this.index);
  }

  reset(): void {
    this.pristine = true;
    this.settle(0);
  }

  end(): void {
    this.pristine = false;
    this.settle(this.m.steps.length - 1);
  }

  line(line: number): void {
    const index = this.m.steps.findIndex(step => step.line === line);
    if (index >= 0) {
      this.pristine = false;
      this.settle(index);
    }
  }

  inspect(index: number, seconds: number | null = null): void {
    if (seconds === null) return this.settle(index);
    this.start(index);
    this.stop();
    this.continuous = false;
    if (this.animated) this.seek(seconds);
    this.elapsed = seconds;
    this.update();
  }

  /** The extra 1× time a multi-level storage walk adds to step `index`'s animation. */
  walkSeconds(index: number): number {
    return stepWalkSeconds(this.m.steps, index);
  }
}
