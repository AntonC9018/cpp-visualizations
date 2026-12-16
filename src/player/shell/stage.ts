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
import { lineTargets, placeLineTargets } from '../parts/code_panel.ts';
import { esc } from '../svg.ts';
import { type SceneContext, type TraceView, describe } from '../views/index.ts';
import { CodeScroller, follow, scrolledBy } from './scroller.ts';

export { follow };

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
  const minWidth = parsePositiveNumber(ds.cvMinWidth);
  if (minWidth !== undefined) cfg.minWidth = minWidth;
  const codeLineHeight = parsePositiveNumber(ds.cvLineHeight);
  if (codeLineHeight !== undefined) cfg.codeLineHeight = codeLineHeight;
  return cfg;
}

export function globalLayoutConfig(): LayoutConfig {
  if (typeof window === 'undefined') return {};
  return (window as { CourseVisualizationConfig?: LayoutConfig }).CourseVisualizationConfig ?? {};
}

export function stageMarkup(m: PreparedModel, S: PlayerStrings): string {
  return (
    '<div class="cv-view">' +
    `<svg class="cv-stage" role="group" aria-label="${esc(S.stage)}" xmlns="http://www.w3.org/2000/svg">` +
    `<g class="cv-scene" aria-hidden="true"></g>` +
    `<g class="cv-lines"><g class="cv-lines-scroll">${lineTargets(m, S)}</g></g></svg>` +
    '<div class="cv-type" aria-hidden="true" hidden></div></div>'
  );
}

export class Stage {
  host: HTMLElement;
  root: HTMLDivElement;
  m: PreparedModel;
  S: PlayerStrings;
  view: TraceView;
  svg: SVGSVGElement;
  scene: SVGGElement;
  lines: Element[];
  typeBox: HTMLDivElement;
  P!: Palette;
  g!: Geometry;
  /** The geometry the last step drew, as its view scoped it. */
  shown: Geometry | null = null;
  stacked: boolean | null = null;
  layoutConfig: LayoutConfig;
  /** Redraws the current moment after the reader scrolls the code. */
  onScroll: (() => void) | null = null;
  private readonly scroller: CodeScroller;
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
    const lineScroll = root.querySelector('.cv-lines-scroll') as SVGGElement;
    this.typeBox = root.querySelector('.cv-type') as HTMLDivElement;
    this.scroller = new CodeScroller({
      svg: this.svg,
      lineScroll,
      getGeometry: () => this.g,
      onScroll: () => this.onScroll?.(),
    });
  }

  get scroll(): Readonly<{ offset: number; manual: boolean; index: number }> {
    return this.scroller.scroll;
  }

  dispose(): void {
    this.scroller.dispose();
    this.onScroll = null;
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
      const vh = stableViewportHeight();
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
      ...(cfg.minWidth !== undefined ? { minWidth: cfg.minWidth } : {}),
      ...(cfg.codeLineHeight !== undefined ? { codeLineHeight: cfg.codeLineHeight } : {}),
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
    const scroll = this.scroller.scrollFor(opts.index, step.line, opts.animate);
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
    this.scroller.glideLines(scroll);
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

/**
 * The viewport height with the mobile browser's toolbars shown. `innerHeight` grows when a phone
 * hides its URL bar on scroll, which would rescale the player mid-scroll. The root element's
 * client height (the initial containing block) does not change with the toolbars.
 */
function stableViewportHeight(): number {
  const rootHeight = document.documentElement.clientHeight;
  return rootHeight > 0 ? Math.min(window.innerHeight, rootHeight) : window.innerHeight;
}
