// SVG stage: viewBox, height budget, layout config readers, palette reader, scene render,
// stroke-dashoffset path completion, and SMIL seek.
import {
  CODE_SIZE,
  FIELD_COLOURS,
  PALETTE,
  type Palette,
  type PlayerStrings,
  T,
  TYPE_COLOURS,
  VARIABLE_COLOURS,
} from '../constants.ts';
import {
  type Geometry,
  type GeometryOptions,
  type LayoutConfig,
  type LayoutMode,
  NARROW_STACK_BELOW,
  geometry,
} from '../geometry.ts';
import { type PreparedModel, stepFocus } from '../model.ts';
import { codeThumb, lineTargets, placeLineTargets, scrollGlide } from '../parts/code_panel.ts';
import { type SceneContext, type TraceView, describe } from '../views/index.ts';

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

export function globalLayoutConfig(): LayoutConfig {
  if (typeof window === 'undefined') return {};
  return (window as { CourseVisualizationConfig?: LayoutConfig }).CourseVisualizationConfig ?? {};
}

const escAttr = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function stageMarkup(m: PreparedModel, S: PlayerStrings): string {
  return (
    '<div class="cv-view">' +
    `<svg class="cv-stage" role="group" aria-label="${escAttr(S.stage)}" xmlns="http://www.w3.org/2000/svg">` +
    `<g class="cv-scene" aria-hidden="true"></g>` +
    `<g class="cv-lines"><g class="cv-lines-scroll">${lineTargets(m, S)}</g></g></svg>` +
    '<div class="cv-type" aria-hidden="true" hidden></div></div>'
  );
}

/** The offset that shows `line` in the code's window, moving as little as it can from `offset`. */
export function follow(g: Geometry, line: number, offset: number): number {
  const view = g.codeView;
  if (!view) return 0;
  const pad = 40;
  // The line's highlight, and the implicit-return pill above a closing brace.
  const top = g.lineY(line) - 44 - g.code.y;
  const bottom = g.codeRows[line].at(-1)!.y + 22 - g.code.y;
  let next = offset;
  if (top - pad < next) next = top - pad;
  if (bottom + pad > next + view.h) next = bottom + pad - view.h;
  return Math.max(0, Math.min(view.maxScroll, next));
}

/**
 * The geometry with its code scrolled `offset` units up. A code target keeps only its part inside
 * the window, and its underline only while its bottom edge shows.
 */
function scrolledBy(g: Geometry, offset: number): Geometry {
  const top = g.code.y;
  const bottom = g.code.y + g.code.h;
  return {
    ...g,
    lineY: i => g.lineY(i) - offset,
    codeRows: g.codeRows.map(rows => rows.map(row => ({ ...row, y: row.y - offset }))),
    typeTargets: g.typeTargets.flatMap(t => {
      if (!t.underline) return [t];
      const end = t.y - offset + t.h;
      const y = Math.max(top, t.y - offset);
      const h = Math.min(bottom, end) - y;
      return h > 0 ? [{ ...t, y, h, underline: end <= bottom }] : [];
    }),
  };
}

let clipSeq = 0;

export class Stage {
  host: HTMLElement;
  root: HTMLDivElement;
  m: PreparedModel;
  S: PlayerStrings;
  view: TraceView;
  svg: SVGSVGElement;
  scene: SVGGElement;
  lines: Element[];
  /** The line targets' group, which glides with the code as it scrolls to a step's line. */
  private lineScroll: SVGGElement;
  typeBox: HTMLDivElement;
  P!: Palette;
  g!: Geometry;
  /** The geometry the last step drew, as its view scoped it. */
  shown: Geometry | null = null;
  stacked: boolean | null = null;
  layoutConfig: LayoutConfig;
  /** Redraws the current moment after the reader scrolls the code. */
  onScroll: (() => void) | null = null;
  /** Where the code is scrolled, whether the reader put it there, and for which step. */
  private scroll = { offset: 0, manual: false, index: -1 };
  private readonly clipId = `cv-code-clip-${++clipSeq}`;
  /** Removes the stage's own listeners on dispose, and a thumb drag's as it ends. */
  private readonly listening = new AbortController();
  private drag: AbortController | null = null;
  private touchScroll: {
    id: number;
    startX: number;
    startY: number;
    lastY: number;
    locked: 'code' | 'page' | null;
    moved: boolean;
  } | null = null;
  private suppressClickUntil = 0;
  private frame = 0;
  private layoutWidth: number | undefined;
  private layoutStageHeight: number | null | undefined;
  private effectiveMaxScale: number;

  constructor(
    host: HTMLElement,
    root: HTMLDivElement,
    m: PreparedModel,
    S: PlayerStrings,
    view: TraceView,
    layoutConfig: LayoutConfig = {}
  ) {
    this.host = host;
    this.root = root;
    this.m = m;
    this.S = S;
    this.view = view;
    this.layoutConfig = { ...layoutConfig };
    this.effectiveMaxScale = view.sizing.maxScale;
    this.svg = root.querySelector('.cv-stage') as SVGSVGElement;
    this.scene = root.querySelector('.cv-scene') as SVGGElement;
    this.lines = [...root.querySelectorAll('.cv-line')];
    this.lineScroll = root.querySelector('.cv-lines-scroll') as SVGGElement;
    this.typeBox = root.querySelector('.cv-type') as HTMLDivElement;
    this.listenToScroll();
  }

  /** The point under a pointer event, in the stage's units. */
  private point(event: { clientX: number; clientY: number }): DOMPoint | null {
    const matrix = this.svg.getScreenCTM();
    return matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : null;
  }

  /** Stage units per CSS pixel. */
  private unitsPerPixel(): number {
    const width = this.svg.getBoundingClientRect().width;
    return width > 0 && this.g ? this.g.width / width : 1;
  }

  /** Scrolls the code to `offset`, as far as it goes; false when that leaves it where it was. */
  private scrollTo(offset: number): boolean {
    const view = this.g?.codeView;
    if (!view) return false;
    const next = Math.max(0, Math.min(view.maxScroll, offset));
    if (next === this.scroll.offset) return false;
    this.scroll.offset = next;
    this.scroll.manual = true;
    if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.onScroll?.();
      });
    }
    return true;
  }

  /** The wheel or touch drag over the code, a dragged thumb, and focus on a hidden line scroll the code. */
  private listenToScroll(): void {
    const { signal } = this.listening;
    const inCodePanel = (p: DOMPoint | null): boolean => {
      const g = this.g;
      if (!g?.codeView || !p) return false;
      const { x, y, w, h } = g.code;
      return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
    };

    // Suppress trailing clicks generated after a touch-scroll or thumb drag so lines are not jumped to.
    this.svg.addEventListener(
      'click',
      event => {
        if (performance.now() < this.suppressClickUntil) {
          this.suppressClickUntil = 0;
          event.stopPropagation();
          event.preventDefault();
        }
      },
      { capture: true, signal }
    );

    this.svg.addEventListener(
      'wheel',
      event => {
        const g = this.g;
        const p = this.point(event);
        if (!g?.codeView || !inCodePanel(p)) return;
        const lines = event.deltaMode === 1 ? 30 : event.deltaMode === 2 ? g.code.h : 1;
        // At either end the page scrolls on.
        if (this.scrollTo(this.scroll.offset + event.deltaY * lines * (event.deltaMode ? 1 : this.unitsPerPixel()))) {
          event.preventDefault();
        }
      },
      { passive: false, signal }
    );

    // Direct touch scrolling on the code area, handing off to the page at scroll boundaries.
    this.svg.addEventListener(
      'touchstart',
      event => {
        if (event.touches.length !== 1 || !this.g?.codeView) {
          this.touchScroll = null;
          return;
        }
        if ((event.target as Element | null)?.closest?.('.cv-code-thumb')) {
          this.touchScroll = null;
          return;
        }
        const touch = event.touches[0];
        if (!inCodePanel(this.point(touch))) {
          this.touchScroll = null;
          return;
        }
        this.touchScroll = {
          id: touch.identifier,
          startX: touch.clientX,
          startY: touch.clientY,
          lastY: touch.clientY,
          locked: null,
          moved: false,
        };
      },
      { passive: true, signal }
    );

    this.svg.addEventListener(
      'touchmove',
      event => {
        const state = this.touchScroll;
        const view = this.g?.codeView;
        if (!state || !view || event.touches.length !== 1) {
          this.touchScroll = null;
          return;
        }
        const touch = Array.from(event.touches).find(t => t.identifier === state.id);
        if (!touch) return;
        const stepDy = touch.clientY - state.lastY;
        state.lastY = touch.clientY;
        if (state.locked === 'page') return;

        if (state.locked === null) {
          const dx = touch.clientX - state.startX;
          const dy = touch.clientY - state.startY;
          // Decide on the first real move (>= 2px) so iOS Safari honors preventDefault() on the
          // first touchmove, while keeping click suppression gated on >= 5px of travel.
          const dist = Math.hypot(dx, dy);
          if (dist < 2) return;
          if (Math.abs(dx) > Math.abs(dy)) {
            state.locked = 'page';
            return;
          }
          // At either end, let the page scroll instead of trapping the reader.
          const atTop = dy > 0 && this.scroll.offset <= 0.5;
          const atBottom = dy < 0 && this.scroll.offset >= view.maxScroll - 0.5;
          if (atTop || atBottom) {
            state.locked = 'page';
            return;
          }
          state.locked = 'code';
          if (dist >= 5) state.moved = true;
          this.scrollTo(this.scroll.offset - dy * this.unitsPerPixel());
          if (event.cancelable) event.preventDefault();
          return;
        }

        if (Math.hypot(touch.clientX - state.startX, touch.clientY - state.startY) >= 5) {
          state.moved = true;
        }
        this.scrollTo(this.scroll.offset - stepDy * this.unitsPerPixel());
        if (event.cancelable) event.preventDefault();
      },
      { passive: false, signal }
    );

    const endTouch = (): void => {
      if (this.touchScroll?.moved) {
        this.suppressClickUntil = performance.now() + 400;
      }
      this.touchScroll = null;
    };
    this.svg.addEventListener('touchend', endTouch, { passive: true, signal });
    this.svg.addEventListener('touchcancel', endTouch, { passive: true, signal });

    this.svg.addEventListener(
      'pointerdown',
      event => {
        if (!this.g?.codeView || !(event.target as Element).closest?.('.cv-code-thumb')) return;
        event.preventDefault();
        event.stopPropagation();
        const start = { y: event.clientY, offset: this.scroll.offset };
        const scale = codeThumb(this.g, start.offset)!.scrollPerUnit * this.unitsPerPixel();
        let moved = false;
        // Only the pointer that took the thumb moves it, until it lets go or loses capture.
        this.drag?.abort();
        const drag = (this.drag = new AbortController());
        const own = (e: PointerEvent): boolean => e.pointerId === event.pointerId;
        try {
          this.svg.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic pointer events in tests may not have an active pointer id.
        }
        this.svg.addEventListener(
          'pointermove',
          e => {
            if (!own(e)) return;
            if (Math.abs(e.clientY - start.y) >= 3) moved = true;
            this.scrollTo(start.offset + (e.clientY - start.y) * scale);
          },
          { signal: drag.signal }
        );
        for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
          this.svg.addEventListener(
            end,
            e => {
              if (!own(e)) return;
              if (moved) this.suppressClickUntil = performance.now() + 400;
              drag.abort();
            },
            { signal: drag.signal }
          );
        }
      },
      { signal }
    );
    this.svg.querySelector('.cv-lines')?.addEventListener(
      'focusin',
      event => {
        const line = Number((event.target as HTMLElement).dataset?.line);
        if (!this.g?.codeView || Number.isNaN(line)) return;
        this.scrollTo(follow(this.g, line, this.scroll.offset));
      },
      { signal }
    );
  }

  dispose(): void {
    this.listening.abort();
    this.drag?.abort();
    this.touchScroll = null;
    this.suppressClickUntil = 0;
    this.onScroll = null;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** Line targets glide with the code as it follows the step, so each stays over its line. */
  private glideLines(scroll: SceneContext['scroll']): void {
    this.lineScroll.querySelector(':scope > animateTransform')?.remove();
    const shift = scroll ? scroll.to - scroll.from : 0;
    if (shift) this.lineScroll.insertAdjacentHTML('beforeend', scrollGlide(shift));
  }

  /** The step's code scroll: following its line unless the reader scrolled during it. */
  private scrollFor(index: number, line: number, animate: boolean): SceneContext['scroll'] {
    const g = this.g;
    const lines = this.svg.querySelector('.cv-lines');
    if (!g.codeView) {
      this.scroll = { offset: 0, manual: false, index };
      lines?.removeAttribute('clip-path');
      return undefined;
    }
    lines?.setAttribute('clip-path', `url(#${this.clipId})`);
    const from = this.scroll.offset;
    if (index !== this.scroll.index) this.scroll.manual = false;
    if (!this.scroll.manual) this.scroll.offset = follow(g, line, from);
    this.scroll.offset = Math.max(0, Math.min(this.scroll.offset, g.codeView.maxScroll));
    this.scroll.index = index;
    const to = this.scroll.offset;
    return { from: animate && !this.scroll.manual ? from : to, to, clip: this.clipId };
  }

  readPalette(): Palette {
    const style = getComputedStyle(this.root);
    const read = (name: string): string => style.getPropertyValue('--cv-' + name).trim();
    const P: Record<string, unknown> = { outputLabel: this.S.output };
    for (const name of PALETTE) {
      const camel = name.replace(/-(\w)/g, (_, ch: string) => ch.toUpperCase());
      P[camel] = read(name) || '#808080';
    }
    P.vars = Array.from({ length: VARIABLE_COLOURS }, (_, i) => read('var-' + i) || '#808080');
    P.fields = Array.from({ length: FIELD_COLOURS }, (_, i) => read('field-' + i) || '#808080');
    P.types = Array.from({ length: TYPE_COLOURS }, (_, i) => read('type-' + i) || '#808080');
    this.P = P as unknown as Palette;
    this.invalidateLayout();
    return this.P;
  }

  invalidateLayout(): void {
    this.layoutWidth = undefined;
    this.layoutStageHeight = undefined;
  }

  setLayout(config: LayoutConfig): void {
    this.layoutConfig = { ...this.layoutConfig, ...config };
    this.invalidateLayout();
  }

  resolvedLayoutConfig(): LayoutConfig {
    return {
      ...globalLayoutConfig(),
      ...readHostLayoutConfig(this.host),
      ...this.layoutConfig,
    };
  }

  stageHeightBudget(width: number, controls: HTMLDivElement | null): number | null {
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
    const hidden = !controls || getComputedStyle(controls).display === 'none';
    const controlsH = hidden ? 0 : controls.offsetHeight || FALLBACK_CONTROLS_HEIGHT;
    return Math.max(200, maxPlayerHeight - controlsH);
  }

  needsResize(width: number, controls: HTMLDivElement | null): boolean {
    return (
      width !== this.layoutWidth ||
      this.stageHeightBudget(width, controls) !== this.layoutStageHeight
    );
  }

  computeLayout(
    width: number,
    maxStageHeight: number | null
  ): { g: Geometry; stacked: boolean; maxScale: number } {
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
    const sideMaxScale = cfg.maxScale ?? view.sizing.maxScale;
    const stackedMaxScale =
      cfg.maxScale ??
      (narrowContainer ? view.sizing.maxScale : (view.sizing.stackedMaxScale ?? view.sizing.maxScale));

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
        ...(commonOpts.minBytePx === undefined && view.sizing.minBytePx !== undefined
          ? { minBytePx: view.sizing.minBytePx }
          : {}),
      });
      return { g, stacked: true, maxScale: stackedMaxScale };
    };

    const mode = cfg.layout ?? 'auto';
    if (mode === 'stacked') return buildStacked();
    if (mode === 'side-by-side') return buildSide();
    if (width > 0 && width < view.sizing.stackBelow) return buildStacked();
    if (!baseOpts.flush || width <= 0) return buildSide();

    // Flush views (bits, punning) on medium/desktop widths: prefer side-by-side when both code
    // and byte cells stay comfortably readable; otherwise stack and use the full container width.
    // A squeeze only makes the chosen arrangement larger: it never decides the arrangement.
    const side = buildSide(false);
    const sideScale = Math.min(sideMaxScale, width / side.g.width);
    const sideCodePx = CODE_SIZE * sideScale;
    const sideBytePx = side.g.byteWidth * sideScale;
    const minCodePx = cfg.minCodePx ?? DEFAULT_MIN_CODE_PX;
    const minBytePx = cfg.minBytePx ?? view.sizing.minBytePx ?? 26;
    if (sideCodePx >= minCodePx && sideBytePx >= minBytePx) {
      return squeezable.squeezed ? buildSide() : side;
    }
    return buildStacked();
  }

  render(opts: {
    index: number;
    animate: boolean;
    littleEndian: boolean;
    controls: HTMLDivElement | null;
    onLayoutChange?: () => void;
  }): { description: string } {
    const width = this.root.clientWidth;
    const maxStageHeight = this.stageHeightBudget(width, opts.controls);
    if (width !== this.layoutWidth || maxStageHeight !== this.layoutStageHeight) {
      const layout = this.computeLayout(width, maxStageHeight);
      this.stacked = layout.stacked;
      this.g = layout.g;
      this.effectiveMaxScale = layout.maxScale;
      this.layoutWidth = width;
      this.layoutStageHeight = maxStageHeight;
      opts.onLayoutChange?.();
    }
    const steps = this.m.steps;
    const step = steps[opts.index];
    const prev = opts.index ? steps[opts.index - 1] : null;
    const scroll = this.scrollFor(opts.index, step.line, opts.animate);
    const g = scroll ? scrolledBy(this.g, scroll.to) : this.g;
    const c: SceneContext = {
      m: this.m,
      g,
      scroll,
      P: this.P,
      S: this.S,
      index: opts.index,
      step,
      prev,
      animate: opts.animate,
      op: opts.animate ? step.op : null,
      focus: stepFocus(this.m, opts.index, opts.animate),
      littleEndian: opts.littleEndian,
    };
    const ctx = this.view.resolveContext ? this.view.resolveContext(c) : c;
    this.shown = ctx.g;
    this.svg.setAttribute('viewBox', `0 0 ${Math.ceil(g.width)} ${Math.ceil(g.height)}`);
    let maxWidth = Math.ceil(g.width * this.effectiveMaxScale);
    if (maxStageHeight !== null && g.height > 0) {
      const heightLimitedWidth = Math.floor((maxStageHeight * g.width) / g.height);
      maxWidth = Math.min(maxWidth, heightLimitedWidth);
    }
    this.svg.style.maxWidth = `min(100%, ${Math.max(1, maxWidth)}px)`;
    this.scene.innerHTML = `<rect width="100%" height="100%" fill="${this.P.bg}"/>` + this.view.scene(ctx);
    placeLineTargets(g, this.lines);
    this.glideLines(scroll);
    this.finishPaths();
    this.seek(0);
    return { description: (this.view.describe ?? describe)(ctx) };
  }

  finishPaths(): void {
    for (const path of this.scene.querySelectorAll<SVGGeometryElement & HTMLElement>(
      '[data-grow],[data-follow]'
    )) {
      const length = path.getTotalLength();
      const grow = path.dataset.grow !== undefined;
      const begin = Number(grow ? path.dataset.grow : path.dataset.follow);
      const dur = Number(path.dataset.dur ?? (grow ? 0.6 : T.follow));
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
}
