// PROTOTYPE ONLY (issue #92): interactive shell, real .cv-player chrome, and ?variant=A|B|C switcher.
// Plan: Three radically different variants of function execution & stack frames, switchable via ?variant=.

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
  VARIANTS,
  type VariantId,
  renderVariant,
  stepDuration,
} from './fn_proto_variants.ts';

class ProtoPlayer {
  host: HTMLElement;
  scenario: FnScenario;
  variant: VariantId;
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
  svg!: SVGSVGElement;
  sceneG!: SVGGElement;
  linesG!: SVGGElement;
  playBtn!: HTMLButtonElement;
  scrub!: HTMLInputElement;
  countEl!: HTMLSpanElement;
  captionEl!: HTMLDivElement;
  onIndexChange?: (idx: number) => void;

  constructor(
    host: HTMLElement,
    scenario: FnScenario,
    variant: VariantId,
    initialIndex = 0,
    onIndexChange?: (idx: number) => void
  ) {
    this.host = host;
    this.scenario = scenario;
    this.variant = variant;
    this.index = Math.max(0, Math.min(scenario.steps.length - 1, initialIndex));
    this.onIndexChange = onIndexChange;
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
      '<g class="cv-scene" aria-hidden="true"></g>' +
      '<g class="cv-lines"></g></svg></div>' +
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
    this.svg = root.querySelector('.cv-stage') as SVGSVGElement;
    this.sceneG = root.querySelector('.cv-scene') as SVGGElement;
    this.linesG = root.querySelector('.cv-lines') as SVGGElement;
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
      const el = (ev.target as Element | null)?.closest('[data-line]') as HTMLElement | null;
      if (el?.dataset.line !== undefined) {
        this.jumpToLine(Number(el.dataset.line));
      }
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
      }
    });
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

  refreshTheme(): void {
    this.readPalette();
    this.render(this.animated);
    if (this.animated) this.seek(this.elapsed);
  }

  render(animate: boolean): void {
    const res = renderVariant(this.variant, {
      scenario: this.scenario,
      stepIndex: this.index,
      P: this.P,
      animate,
    });
    this.animated = animate;
    this.svg.setAttribute('viewBox', `0 0 ${Math.ceil(res.width)} ${Math.ceil(res.height)}`);
    this.svg.style.maxWidth = `min(100%, ${Math.ceil(res.width * 0.72)}px)`;
    this.sceneG.innerHTML = `<rect width="100%" height="100%" fill="${this.P.bg}"/>` + res.svg;
    this.linesG.innerHTML = res.lineYs
      .map(
        (ly, i) =>
          `<rect class="cv-line" data-line="${i}" x="${res.codeX + 10}" y="${ly - 32}" ` +
          `width="${res.codeW - 20}" height="46" rx="6"/>`
      )
      .join('');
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
      const dur = grow ? 0.55 : T.follow;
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
    this.onIndexChange?.(this.index);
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
    if (this.index < this.scenario.steps.length - 1) {
      this.playStep(this.index + 1, false);
    }
  }

  back(): void {
    this.stop();
    if (this.index > 0) this.settle(this.index - 1);
  }

  replay(): void {
    this.playStep(this.index, false);
  }

  reset(): void {
    this.stop();
    this.settle(0);
  }

  jumpToLine(line: number): void {
    this.stop();
    const steps = this.scenario.steps;
    const after = steps.findIndex((s, i) => i > this.index && s.line === line);
    const target = after >= 0 ? after : steps.findIndex(s => s.line === line);
    if (target >= 0) this.settle(target);
  }

  destroy(): void {
    this.stop();
    this.root.remove();
  }
}

// ============================================================================
// Page boot + ?variant=A|B|C floating switcher (preserves step indices!)
// ============================================================================

const savedStepByScenario = new Map<string, number>();
let activePlayers: ProtoPlayer[] = [];
let currentVariant: VariantId = 'A';

function readVariantFromUrl(): VariantId {
  const raw = (new URLSearchParams(location.search).get('variant') || 'A').toUpperCase();
  if (raw === 'B' || raw === 'C') return raw;
  return 'A';
}

function writeVariantToUrl(v: VariantId): void {
  const url = new URL(location.href);
  url.searchParams.set('variant', v);
  history.replaceState(null, '', url.toString());
}

function mountVariant(v: VariantId, updateUrl = true): void {
  currentVariant = v;
  if (updateUrl) writeVariantToUrl(v);

  for (const p of activePlayers) p.destroy();
  activePlayers = [];

  const meta = VARIANTS.find(m => m.id === v) ?? VARIANTS[0];
  const labelEl = document.getElementById('label');
  if (labelEl) labelEl.textContent = meta.shortLabel;

  const aboutEl = document.getElementById('about');
  if (aboutEl) {
    aboutEl.innerHTML =
      `<p><strong>Variant ${esc(meta.id)} — ${esc(meta.name)}</strong>: ${esc(meta.summary)}</p>` +
      '<ul>' +
      meta.decisions.map(d => `<li>${esc(d)}</li>`).join('') +
      '</ul>';
  }

  const sections = document.getElementById('sections');
  if (!sections) return;
  sections.innerHTML = '';

  for (const sc of SCENARIOS) {
    const sec = document.createElement('section');
    sec.className = 'scenario';
    sec.innerHTML = `<h2>${esc(sc.title)}</h2><p class="note">${esc(sc.note)}</p><div class="course-visualization"></div>`;
    sections.append(sec);
    const host = sec.querySelector('.course-visualization') as HTMLElement;
    const savedIdx = savedStepByScenario.get(sc.id) ?? 0;
    const player = new ProtoPlayer(host, sc, v, savedIdx, idx => {
      savedStepByScenario.set(sc.id, idx);
    });
    activePlayers.push(player);
  }
}

function cycleVariant(delta: number): void {
  const ids = VARIANTS.map(v => v.id);
  const idx = ids.indexOf(currentVariant);
  const next = ids[(idx + delta + ids.length) % ids.length];
  mountVariant(next);
}

function boot(): void {
  const initial = readVariantFromUrl();
  mountVariant(initial, false);

  document.getElementById('prev')?.addEventListener('click', () => cycleVariant(-1));
  document.getElementById('next')?.addEventListener('click', () => cycleVariant(1));
  document.getElementById('theme')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    for (const p of activePlayers) p.refreshTheme();
  });

  window.addEventListener('keydown', ev => {
    const target = ev.target as Element | null;
    if (target?.matches('input, select, textarea, [contenteditable]')) return;
    if (ev.key === '[') {
      ev.preventDefault();
      cycleVariant(-1);
      return;
    }
    if (ev.key === ']') {
      ev.preventDefault();
      cycleVariant(1);
      return;
    }
    // Don't steal ArrowLeft / ArrowRight when a player itself has focus!
    if (target?.closest('.cv-player')) return;
    if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      cycleVariant(-1);
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      cycleVariant(1);
    } else if (!ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      const upper = ev.key.toUpperCase();
      if (upper === 'A' || upper === 'B' || upper === 'C') {
        mountVariant(upper as VariantId);
      }
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
