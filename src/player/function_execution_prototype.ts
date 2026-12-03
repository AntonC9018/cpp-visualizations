// PROTOTYPE ONLY (issue #92, iteration 4): interactive shell with horizontal-wrapping frames,
// header frame default, 3 param-allocation highlight iterations (flash / slide / beam),
// and clickable implicit-return zones between void functions' last line and closing brace.

import {
  FIELD_COLOURS,
  type IconName,
  PALETTE,
  type Palette,
  T,
  TYPE_COLOURS,
  VARIABLE_COLOURS,
  icon,
  strings,
  themeName,
} from './constants.ts';
import { esc } from './svg.ts';
import { type FnScenario, SCENARIOS } from './fn_proto_scenarios.ts';
import {
  type AllocHighlightStyle,
  type CellSpacingMode,
  type FrameDecorationStyle,
  type StackLayoutMode,
  type TooltipData,
  renderUnified,
  stepDuration,
} from './fn_proto_renderer.ts';

interface ProtoOptions {
  spacing: CellSpacingMode;
  stackLayout: StackLayoutMode;
  frameStyle: FrameDecorationStyle;
  allocStyle: AllocHighlightStyle;
}

class ProtoPlayer {
  host: HTMLElement;
  scenario: FnScenario;
  opts: ProtoOptions;
  index: number;
  elapsed = 0;
  duration = 0;
  rate = 1;
  instant = false;
  running = false;
  continuous = false;
  animated = false;
  frame = 0;
  last = 0;
  P!: Palette;
  root!: HTMLDivElement;
  viewEl!: HTMLDivElement;
  svg!: SVGSVGElement;
  sceneG!: SVGGElement;
  linesG!: SVGGElement;
  tipEl!: HTMLDivElement;
  playBtn!: HTMLButtonElement;
  scrub!: HTMLInputElement;
  countEl!: HTMLSpanElement;
  captionEl!: HTMLDivElement;
  tooltips: Record<string, TooltipData> = {};

  constructor(host: HTMLElement, scenario: FnScenario, opts: ProtoOptions, initialIndex = 0) {
    this.host = host;
    this.scenario = scenario;
    this.opts = { ...opts };
    this.index = Math.max(0, Math.min(scenario.steps.length - 1, initialIndex));
    this.build();
    this.readPalette();
    this.settle(this.index);
  }

  build(): void {
    const S = strings();
    const root = document.createElement('div');
    root.className = 'cv-player not-content';
    root.tabIndex = 0;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', this.scenario.title);

    const button = (action: string, label: string, iconName: IconName, extra = ''): string =>
      `<button type="button" class="cv-button${extra}" data-action="${action}" ` +
      `aria-label="${esc(label)}" title="${esc(label)}">${icon(iconName)}` +
      `<span class="cv-label">${esc(label)}</span></button>`;

    root.innerHTML =
      '<div class="cv-view">' +
      '<svg class="cv-stage" role="group" xmlns="http://www.w3.org/2000/svg">' +
      '<g class="cv-scene"></g>' +
      '<g class="cv-lines"></g></svg>' +
      '<div class="proto-tooltip" hidden role="tooltip"></div>' +
      '</div>' +
      '<div class="proto-caption" aria-live="polite"></div>' +
      '<div class="cv-controls"><div class="cv-transport">' +
      button('play', S.play, 'play', ' cv-primary') +
      button('back', S.back, 'back') +
      button('next', S.next, 'next') +
      button('replay', S.replay, 'replay', ' cv-icon-only') +
      `<select class="cv-speed" aria-label="${esc(S.speed)}" title="${esc(S.speed)}">` +
      [0.5, 1, 1.5, 2]
        .map(v => `<option value="${v}"${v === 1 ? ' selected' : ''}>${v}×</option>`)
        .join('') +
      `<option value="instant" title="${esc(S.instant)}">⚡</option>` +
      '</select>' +
      button('reset', S.reset, 'reset', ' cv-reset') +
      '</div>' +
      `<div class="cv-progress"><input class="cv-scrub" type="range" min="0" max="${this.scenario.steps.length - 1}" ` +
      `value="${this.index}" step="1" aria-label="${esc(S.scrub)}"><span class="cv-count"></span></div></div>`;

    this.host.append(root);
    this.root = root;
    this.viewEl = root.querySelector('.cv-view') as HTMLDivElement;
    this.svg = root.querySelector('.cv-stage') as SVGSVGElement;
    this.sceneG = root.querySelector('.cv-scene') as SVGGElement;
    this.linesG = root.querySelector('.cv-lines') as SVGGElement;
    this.tipEl = root.querySelector('.proto-tooltip') as HTMLDivElement;
    this.playBtn = root.querySelector('[data-action=play]') as HTMLButtonElement;
    this.scrub = root.querySelector('.cv-scrub') as HTMLInputElement;
    this.countEl = root.querySelector('.cv-count') as HTMLSpanElement;
    this.captionEl = root.querySelector('.proto-caption') as HTMLDivElement;

    root.querySelector('.cv-transport')!.addEventListener('click', ev => {
      const btn = (ev.target as Element | null)?.closest('[data-action]') as HTMLElement | null;
      if (!btn?.dataset.action) return;
      switch (btn.dataset.action) {
        case 'play':
          this.togglePlay();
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
      }
    });

    const speedSel = root.querySelector('.cv-speed') as HTMLSelectElement;
    speedSel.addEventListener('change', () => {
      if (speedSel.value === 'instant') {
        this.instant = true;
        if (this.animated) this.settle(this.index);
      } else {
        this.instant = false;
        this.rate = Number(speedSel.value) || 1;
      }
    });

    this.scrub.addEventListener('input', () => {
      const target = Number(this.scrub.value);
      this.stop();
      this.settle(target);
    });

    this.svg.addEventListener('click', ev => {
      const impEl = (ev.target as Element | null)?.closest('[data-implicit-frame]') as HTMLElement | null;
      if (impEl?.dataset.implicitFrame) {
        this.jumpToImplicitReturn(impEl.dataset.implicitFrame);
        return;
      }
      const el = (ev.target as Element | null)?.closest('[data-line]') as HTMLElement | null;
      if (el?.dataset.line !== undefined) {
        this.jumpToLine(Number(el.dataset.line));
      }
    });

    const showFor = (target: Element | null): void => {
      const hit = target?.closest('[data-tip-id]') as Element | null;
      const tipId = hit?.getAttribute('data-tip-id');
      if (!hit || !tipId || !this.tooltips[tipId]) {
        this.hideTooltip();
        return;
      }
      this.showTooltip(this.tooltips[tipId], hit);
    };
    this.svg.addEventListener('pointerover', ev => showFor(ev.target as Element | null));
    this.svg.addEventListener('pointerout', ev => {
      const related = ev.relatedTarget as Element | null;
      if (!related?.closest('[data-tip-id]')) this.hideTooltip();
    });
    this.svg.addEventListener('focusin', ev => showFor(ev.target as Element | null));
    this.svg.addEventListener('focusout', ev => {
      const related = ev.relatedTarget as Element | null;
      if (!related?.closest('[data-tip-id]')) this.hideTooltip();
    });

    root.addEventListener('keydown', ev => {
      const target = ev.target as Element | null;
      if (!target || target.matches('input, select, textarea')) return;
      if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        this.back();
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        this.next();
      } else if (ev.key === ' ' && !target.matches('button')) {
        ev.preventDefault();
        this.togglePlay();
      } else if (ev.key === 'Home') {
        ev.preventDefault();
        this.reset();
      } else if (ev.key === 'Escape') {
        this.hideTooltip();
      }
    });
  }

  showTooltip(data: TooltipData, anchor: Element): void {
    this.tipEl.innerHTML = data.entries
      .map(
        e =>
          `<div class="proto-tip-line"><span class="proto-tip-range">${esc(e.range)}</span>` +
          `<span class="proto-tip-lbl">${esc(e.label)}</span></div>`
      )
      .join('');
    this.tipEl.hidden = false;

    const viewRect = this.viewEl.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    const tipW = this.tipEl.offsetWidth;
    const tipH = this.tipEl.offsetHeight;

    let left = anchorRect.left - viewRect.left + anchorRect.width / 2 - tipW / 2;
    left = Math.max(10, Math.min(viewRect.width - tipW - 10, left));
    let top = anchorRect.bottom - viewRect.top + 8;
    if (top + tipH > viewRect.height - 8) {
      top = Math.max(8, anchorRect.top - viewRect.top - tipH - 8);
    }
    this.tipEl.style.left = `${Math.round(left)}px`;
    this.tipEl.style.top = `${Math.round(top)}px`;
  }

  hideTooltip(): void {
    this.tipEl.hidden = true;
  }

  readPalette(): void {
    this.root.dataset.cvTheme = themeName();
    const style = getComputedStyle(this.root);
    const read = (name: string): string => style.getPropertyValue('--cv-' + name).trim();
    const P: Record<string, unknown> = { outputLabel: strings().output };
    for (const name of PALETTE) {
      const camel = name.replace(/-(\w)/g, (_, ch: string) => ch.toUpperCase());
      P[camel] = read(name) || '#808080';
    }
    P.vars = Array.from({ length: VARIABLE_COLOURS }, (_, i) => read('var-' + i) || '#808080');
    P.fields = Array.from({ length: FIELD_COLOURS }, (_, i) => read('field-' + i) || '#808080');
    P.types = Array.from({ length: TYPE_COLOURS }, (_, i) => read('type-' + i) || '#808080');
    this.P = P as unknown as Palette;
  }

  updateOptions(opts: ProtoOptions): void {
    this.opts = { ...opts };
    this.render(this.animated);
    if (this.animated) this.seek(this.elapsed);
  }

  refreshTheme(): void {
    this.readPalette();
    this.render(this.animated);
    if (this.animated) this.seek(this.elapsed);
  }

  render(animate: boolean): void {
    this.hideTooltip();
    const res = renderUnified({
      scenario: this.scenario,
      stepIndex: this.index,
      P: this.P,
      animate,
      spacing: this.opts.spacing,
      stackLayout: this.opts.stackLayout,
      frameStyle: this.opts.frameStyle,
      allocStyle: this.opts.allocStyle,
    });
    this.animated = animate;
    this.tooltips = res.tooltips;
    this.svg.setAttribute('viewBox', `0 0 ${Math.ceil(res.width)} ${Math.ceil(res.height)}`);
    this.svg.style.maxWidth = `min(100%, ${Math.ceil(res.width * 0.72)}px)`;
    this.sceneG.innerHTML = `<rect width="100%" height="100%" fill="${this.P.bg}"/>` + res.svg;

    // Regular clickable code lines + clickable implicit-return zones between last line & closing `}`!
    const lineHitRects = res.lineYs
      .map(
        (ly, i) =>
          `<rect class="cv-line" data-line="${i}" x="${res.codeX + 10}" y="${ly - 28}" ` +
          `width="${res.codeW - 20}" height="34" rx="6"/>`
      )
      .join('');
    const implicitHitRects = res.implicitZones
      .map(
        z =>
          `<g class="proto-implicit-zone" data-implicit-frame="${esc(z.frameId)}" tabindex="0" role="button" ` +
          `aria-label="Jump to implicit return in ${esc(z.frameId)}">` +
          `<rect class="proto-implicit-hit" x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="5" fill="transparent"/>` +
          `<rect class="proto-implicit-hint" x="${z.indentX - 6}" y="${z.midY - 12}" width="104" height="24" rx="5" ` +
          `fill="${this.P.highlight}" stroke="${this.P.vars[4]}" stroke-width="1.2" stroke-dasharray="4 3"/>` +
          `<text class="proto-implicit-hint" x="${z.indentX + 2}" y="${z.midY + 6}" font-size="18" fill="${this.P.vars[4]}" font-style="italic">return;</text>` +
          `</g>`
      )
      .join('');
    this.linesG.innerHTML = lineHitRects + implicitHitRects;

    this.finishPaths();
    this.seek(0);
    this.syncControls();
  }

  finishPaths(): void {
    for (const path of this.sceneG.querySelectorAll<SVGGeometryElement & HTMLElement>(
      '[data-grow],[data-follow]'
    )) {
      const length = path.getTotalLength();
      const grow = path.dataset.grow !== undefined;
      const begin = Number(grow ? path.dataset.grow : path.dataset.follow);
      const dur = grow ? 0.44 : T.follow;
      path.setAttribute('stroke-dasharray', `${length} ${length}`);
      path.setAttribute('stroke-dashoffset', String(length));
      const add = (attrs: Record<string, string | number>): void => {
        const anim = document.createElementNS(this.svg.namespaceURI, 'animate');
        for (const [k, v] of Object.entries(attrs)) anim.setAttribute(k, String(v));
        path.append(anim);
      };
      add({
        attributeName: 'stroke-dashoffset',
        from: length,
        to: 0,
        begin: `${begin}s`,
        dur: `${dur}s`,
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
          begin: `${begin + dur + 0.25}s`,
          dur: '0.4s',
          fill: 'freeze',
        });
      }
    }
  }

  seek(sec: number): void {
    try {
      this.svg.pauseAnimations();
      this.svg.setCurrentTime(sec);
    } catch {
      // Non-SMIL fallback
    }
  }

  syncControls(): void {
    const last = this.scenario.steps.length - 1;
    const S = strings();
    const iconEl = this.playBtn.querySelector('.cv-icon');
    if (iconEl) iconEl.outerHTML = icon(this.running ? 'pause' : 'play');
    const lbl = this.playBtn.querySelector('.cv-label');
    if (lbl) lbl.textContent = this.running ? S.pause : S.play;
    (this.root.querySelector('[data-action=back]') as HTMLButtonElement).disabled = this.index === 0;
    (this.root.querySelector('[data-action=next]') as HTMLButtonElement).disabled = this.index === last;
    this.scrub.value = String(this.index);
    this.countEl.textContent = `${this.index + 1} / ${last + 1}`;
    this.captionEl.textContent = this.scenario.steps[this.index].caption;
  }

  settle(idx: number): void {
    this.index = Math.max(0, Math.min(this.scenario.steps.length - 1, idx));
    this.elapsed = 0;
    this.duration = 0;
    this.render(false);
  }

  playStep(idx: number, continuous: boolean): void {
    this.stop();
    this.index = Math.max(0, Math.min(this.scenario.steps.length - 1, idx));
    if (this.instant) {
      this.render(false);
      if (continuous && this.index < this.scenario.steps.length - 1) {
        this.running = true;
        this.continuous = true;
        this.duration = T.instantHold;
        this.elapsed = 0;
        this.syncControls();
        this.startLoop();
      }
      return;
    }
    this.render(true);
    this.running = true;
    this.continuous = continuous;
    this.elapsed = 0;
    this.duration = stepDuration(this.scenario.steps[this.index]);
    this.syncControls();
    this.startLoop();
  }

  startLoop(): void {
    this.last = performance.now();
    const tick = (now: number): void => {
      if (!this.running) return;
      const dt = Math.min(0.1, (now - this.last) / 1000) * this.rate;
      this.last = now;
      this.elapsed += dt;
      if (this.animated) this.seek(Math.min(this.elapsed, this.duration));
      if (this.elapsed >= this.duration) {
        if (this.continuous && this.index < this.scenario.steps.length - 1) {
          this.playStep(this.index + 1, true);
          return;
        }
        this.stop();
        return;
      }
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    this.continuous = false;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.syncControls();
  }

  togglePlay(): void {
    if (this.running) {
      this.stop();
      return;
    }
    const nextIdx = this.index >= this.scenario.steps.length - 1 ? 0 : this.index + 1;
    this.playStep(nextIdx, true);
  }

  next(): void {
    if (this.index < this.scenario.steps.length - 1) this.playStep(this.index + 1, false);
  }

  back(): void {
    if (this.index > 0) {
      this.stop();
      this.settle(this.index - 1);
    }
  }

  replay(): void {
    this.playStep(this.index, false);
  }

  reset(): void {
    this.stop();
    this.settle(0);
  }

  jumpToLine(line: number): void {
    const idx = this.scenario.steps.findIndex((s, i) => i > this.index && s.line === line && !s.implicitReturn);
    const target = idx >= 0 ? idx : this.scenario.steps.findIndex(s => s.line === line && !s.implicitReturn);
    if (target >= 0) {
      this.stop();
      this.settle(target);
    }
  }

  jumpToImplicitReturn(frameId: string): void {
    const target = this.scenario.steps.findIndex(s => s.implicitReturn?.frameId === frameId);
    if (target >= 0) {
      this.playStep(target, false);
    }
  }
}

// ============================================================================
// Page bootstrap + live switches
// ============================================================================

const params = new URLSearchParams(location.search);
const opts: ProtoOptions = {
  spacing: params.get('spacing') === 'original' ? 'original' : 'flush',
  stackLayout: params.get('frames') === 'stacked' ? 'stacked' : 'horizontal',
  frameStyle:
    params.get('style') === 'brackets'
      ? 'brackets'
      : params.get('style') === 'spine'
        ? 'spine'
        : 'header',
  allocStyle:
    params.get('alloc') === 'slide'
      ? 'slide'
      : params.get('alloc') === 'beam'
        ? 'beam'
        : 'flash',
};

const FRAME_STYLES: FrameDecorationStyle[] = ['header', 'brackets', 'spine'];
const ALLOC_STYLES: AllocHighlightStyle[] = ['flash', 'slide', 'beam'];

const sectionsEl = document.getElementById('sections')!;
const allocBtn = document.getElementById('alloc') as HTMLButtonElement;
const framesBtn = document.getElementById('frames') as HTMLButtonElement;
const styleBtn = document.getElementById('style') as HTMLButtonElement;
const spacingBtn = document.getElementById('spacing') as HTMLButtonElement;
const themeBtn = document.getElementById('theme') as HTMLButtonElement;

const players: ProtoPlayer[] = [];

for (const sc of SCENARIOS) {
  const sec = document.createElement('section');
  sec.className = 'scenario';
  const h2 = document.createElement('h2');
  h2.textContent = sc.title;
  const note = document.createElement('p');
  note.className = 'note';
  note.textContent = sc.note;
  const box = document.createElement('div');
  box.className = 'course-visualization';
  sec.append(h2, note, box);
  sectionsEl.append(sec);
  players.push(new ProtoPlayer(box, sc, opts, 0));
}

function syncBar(): void {
  allocBtn.textContent = `alloc: ${opts.allocStyle}`;
  framesBtn.textContent = `frames: ${opts.stackLayout}`;
  styleBtn.textContent = `frame: ${opts.frameStyle}`;
  spacingBtn.textContent = opts.spacing === 'flush' ? 'cells: flush' : 'cells: GAP';
  const url = new URL(location.href);
  url.searchParams.set('alloc', opts.allocStyle);
  url.searchParams.set('frames', opts.stackLayout);
  url.searchParams.set('style', opts.frameStyle);
  url.searchParams.set('spacing', opts.spacing);
  history.replaceState(null, '', url);
}
syncBar();

function applyAll(): void {
  syncBar();
  for (const p of players) p.updateOptions(opts);
}

allocBtn.addEventListener('click', () => {
  const next = (ALLOC_STYLES.indexOf(opts.allocStyle) + 1) % ALLOC_STYLES.length;
  opts.allocStyle = ALLOC_STYLES[next];
  applyAll();
  // Replay any player currently sitting on an `alloc_params` step so the new highlight is immediately visible!
  for (const p of players) {
    if (p.scenario.steps[p.index].op?.kind === 'alloc_params') {
      p.playStep(p.index, false);
    }
  }
});

framesBtn.addEventListener('click', () => {
  opts.stackLayout = opts.stackLayout === 'horizontal' ? 'stacked' : 'horizontal';
  applyAll();
});

styleBtn.addEventListener('click', () => {
  const next = (FRAME_STYLES.indexOf(opts.frameStyle) + 1) % FRAME_STYLES.length;
  opts.frameStyle = FRAME_STYLES[next];
  applyAll();
});

spacingBtn.addEventListener('click', () => {
  opts.spacing = opts.spacing === 'flush' ? 'original' : 'flush';
  applyAll();
});

themeBtn.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  for (const p of players) p.refreshTheme();
});
