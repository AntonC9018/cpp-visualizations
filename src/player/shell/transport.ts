// Transport controls DOM, speed menu, scrub slider, status live region, endian toggle, and keyboard shortcuts.
import { type IconName, type PlayerStrings, icon } from '../constants.ts';
import { esc } from '../svg.ts';

export interface TransportHandlers {
  onAction(action: string): void;
  onSpeed(choice: string): void;
  onScrub(index: number): void;
  onByteOrder(littleEndian: boolean): void;
  onLine(line: number): void;
}

export interface TransportOptions {
  root: HTMLDivElement;
  svg: SVGSVGElement;
  S: PlayerStrings;
  stepCount: number;
  byteOrder: boolean;
  littleEndian: boolean;
  handlers: TransportHandlers;
}

export function transportMarkup(
  S: PlayerStrings,
  stepCount: number,
  byteOrder: boolean,
  littleEndian: boolean
): string {
  const button = (action: string, label: string, iconName: IconName, extra = ''): string =>
    `<button type="button" class="cv-button${extra}" ` +
    `data-action="${action}" aria-label="${esc(label)}" title="${esc(label)}">${icon(iconName)}` +
    `<span class="cv-label">${esc(label)}</span></button>`;
  const order = (side: 'le' | 'be', label: string, title: string): string =>
    `<button type="button" class="cv-endian-seg" data-endian-side="${side}" ` +
    `aria-pressed="${(side === 'le') === littleEndian}" title="${esc(title)}">${esc(label)}</button>`;
  const endianToggle = byteOrder
    ? `<div class="cv-endian" role="group" aria-label="${esc(S.byteOrder)}">` +
      order('le', S.littleEndianShort, S.littleEndian) +
      order('be', S.bigEndianShort, S.bigEndian) +
      '</div>'
    : '';
  return (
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
    `<div class="cv-progress"><input class="cv-scrub" type="range" min="0" max="${stepCount - 1}" value="0" ` +
    `step="1" aria-label="${esc(S.scrub)}"><span class="cv-count"></span></div></div>` +
    '<div class="cv-status" aria-live="polite"></div>'
  );
}

export class Transport {
  root: HTMLDivElement;
  S: PlayerStrings;
  controls: HTMLDivElement;
  playButton: HTMLButtonElement;
  scrub: HTMLInputElement;
  count: HTMLSpanElement;
  status: HTMLDivElement;
  private menu: HTMLSelectElement;
  private instantOption: HTMLOptionElement;
  private handlers: TransportHandlers;

  constructor(opts: TransportOptions) {
    this.root = opts.root;
    this.S = opts.S;
    this.handlers = opts.handlers;
    this.controls = opts.root.querySelector('.cv-controls') as HTMLDivElement;
    this.playButton = opts.root.querySelector('[data-action=play]') as HTMLButtonElement;
    this.scrub = opts.root.querySelector('.cv-scrub') as HTMLInputElement;
    this.count = opts.root.querySelector('.cv-count') as HTMLSpanElement;
    this.status = opts.root.querySelector('.cv-status') as HTMLDivElement;
    this.menu = opts.root.querySelector('.cv-speed') as HTMLSelectElement;
    this.instantOption = this.menu.querySelector('option[value=instant]') as HTMLOptionElement;

    opts.root.querySelector('.cv-transport')!.addEventListener('click', event => {
      const target = (event.target as Element | null)?.closest('[data-action]') as HTMLElement | null;
      if (target && target.dataset.action) {
        this.handlers.onAction(target.dataset.action);
      }
      const side = (event.target as Element | null)?.closest('[data-endian-side]') as HTMLElement | null;
      if (side) this.handlers.onByteOrder(side.dataset.endianSide === 'le');
    });

    this.menu.addEventListener('focus', () => this.spell());
    this.menu.addEventListener('blur', () => this.spell());
    this.menu.addEventListener('change', () => {
      this.handlers.onSpeed(this.menu.value);
    });

    this.scrub.addEventListener('input', () => {
      this.handlers.onScrub(Number(this.scrub.value));
    });

    opts.svg.addEventListener('click', event => {
      const line = (event.target as Element | null)?.closest('[data-line]') as HTMLElement | null;
      if (line && line.dataset.line !== undefined) {
        this.handlers.onLine(Number(line.dataset.line));
      }
    });

    opts.root.addEventListener('keydown', event => this.key(event));
  }

  // The menu keeps the width of `1.5×`: a word would push the controls onto two rows. So
  // Instant is a glyph once chosen, and a word to find (and type) while the menu has focus.
  private spell(): void {
    const focused = document.activeElement === this.menu;
    this.instantOption.textContent =
      focused && this.menu.value !== 'instant' ? `${this.S.instant} ⚡` : '⚡';
  }

  syncSpeed(instant: boolean, rate: number): void {
    const choice = instant ? 'instant' : String(rate);
    if (this.menu.value !== choice) this.menu.value = choice;
    const label = choice === 'instant' ? `${this.S.speed}: ${this.S.instant}` : this.S.speed;
    this.menu.title = label;
    this.menu.setAttribute('aria-label', label);
    this.spell();
  }

  syncByteOrder(littleEndian: boolean): void {
    for (const side of this.root.querySelectorAll<HTMLElement>('[data-endian-side]')) {
      side.setAttribute('aria-pressed', String((side.dataset.endianSide === 'le') === littleEndian));
    }
  }

  key(event: KeyboardEvent): void {
    const target = event.target as Element | null;
    if (!target) return;
    const lineEl = target.closest('[data-line]') as HTMLElement | null;
    if (lineEl && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.handlers.onLine(Number(lineEl.dataset.line));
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
      this.handlers.onAction(actions[event.key]);
    } else if (event.key === ' ' && !target.matches('button')) {
      event.preventDefault();
      this.handlers.onAction('play');
    }
  }

  update(state: { running: boolean; index: number; last: number; description?: string }): void {
    this.playButton.querySelector('.cv-icon')!.outerHTML = icon(state.running ? 'pause' : 'play');
    const label = state.running ? this.S.pause : this.S.play;
    this.playButton.querySelector('.cv-label')!.textContent = label;
    this.playButton.setAttribute('aria-label', label);
    this.playButton.title = label;
    for (const [action, disabled] of [
      ['back', state.index === 0],
      ['next', state.index === state.last],
    ] as const) {
      const button = this.root.querySelector(`[data-action=${action}]`) as HTMLButtonElement;
      if (disabled && document.activeElement === button) {
        this.root.focus({ preventScroll: true });
      }
      button.disabled = disabled;
    }
    this.scrub.value = String(state.index);
    this.count.textContent = `${state.index + 1} / ${state.last + 1}`;
    if (state.description !== undefined && this.status.textContent !== state.description) {
      this.status.textContent = state.description;
    }
  }
}
