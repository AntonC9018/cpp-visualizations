// Hover tooltip controller (.cv-type) using getScreenCTM().inverse() hit-testing.
import { KEYWORDS } from '../constants.ts';
import type { Geometry, TypeTarget } from '../geometry.ts';
import type { PreparedModel } from '../model.ts';
import { esc } from '../svg.ts';

type Pointer = Pick<PointerEvent, 'clientX' | 'clientY'>;

export class Hover {
  svg: SVGSVGElement;
  typeBox: HTMLDivElement;
  shownType: TypeTarget | null = null;
  private m: PreparedModel;
  private getGeometry: () => Geometry | undefined;
  /** Where the pointer last was over the stage, while it is. */
  private pointer: Pointer | null = null;
  private suppressTouchClickUntil = 0;

  constructor(
    svg: SVGSVGElement,
    typeBox: HTMLDivElement,
    m: PreparedModel,
    getGeometry: () => Geometry | undefined
  ) {
    this.svg = svg;
    this.typeBox = typeBox;
    this.m = m;
    this.getGeometry = getGeometry;
    const track = (event: PointerEvent | null): void => {
      if (event?.type === 'pointerdown') this.suppressTouchClickUntil = 0;
      if (event && event.pointerType === 'touch') {
        this.pointer = null;
        if (event.type === 'pointerdown') {
          this.handle({ clientX: event.clientX, clientY: event.clientY });
          if (this.shownType) this.suppressTouchClickUntil = performance.now() + 400;
        }
        return;
      }
      this.pointer = event && { clientX: event.clientX, clientY: event.clientY };
      this.handle(this.pointer);
    };
    svg.addEventListener(
      'click',
      event => {
        if (performance.now() < this.suppressTouchClickUntil) {
          this.suppressTouchClickUntil = 0;
          event.stopPropagation();
          event.preventDefault();
        }
      },
      { capture: true }
    );
    svg.addEventListener('pointermove', track);
    svg.addEventListener('pointerdown', track);
    svg.addEventListener('pointerleave', () => track(null));
  }

  /** Reads what is under a still pointer again, after a redraw changed what the stage shows. */
  refresh(): void {
    this.handle(this.pointer);
  }

  clear(): void {
    this.shownType = null;
    this.typeBox.hidden = true;
  }

  handle(event: Pointer | null): void {
    const g = this.getGeometry();
    const targets = g ? g.typeTargets : [];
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
    if (!hit || !g) {
      this.typeBox.hidden = true;
      this.shownType = null;
      return;
    }
    if (this.shownType !== hit) {
      this.shownType = hit;
      this.typeBox.innerHTML =
        '<pre>' +
        (hit.note !== undefined ? esc(hit.note) : this.m.types[hit.type]
          .split(/(\b[A-Za-z_]\w*\b)/)
          .map(token => {
            const field = g.field(token);
            return field
              ? `<span style="color:${field.fieldColor}">${esc(token)}</span>`
              : KEYWORDS.has(token)
                ? `<span class="cv-type-keyword">${esc(token)}</span>`
                : esc(token);
          })
          .join('')) +
        '</pre>';
      this.typeBox.hidden = false;
      const view = this.typeBox.parentElement!.getBoundingClientRect();
      const stage = this.svg.getBoundingClientRect();
      const scale = stage.width / g.width;
      const box = this.typeBox;
      const left = stage.left - view.left + (hit.x + hit.w / 2) * scale - box.offsetWidth / 2;
      const top = stage.top - view.top + hit.y * scale - box.offsetHeight - 6;
      box.style.left = `${Math.max(4, Math.min(view.width - box.offsetWidth - 4, left))}px`;
      box.style.top = `${top >= 4 ? top : stage.top - view.top + (hit.y + hit.h) * scale + 6}px`;
    }
  }
}
