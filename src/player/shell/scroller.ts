// Interactive code-window scrolling: step-following, wheel, single-touch drag with boundary
// handoff, scrollbar thumb drag with pointer capture, focus-into-view, and click suppression.
import type { Geometry } from '../geometry.ts';
import { codeThumb, scrollGlide } from '../parts/code_panel.ts';
import type { SceneContext } from '../parts/focus.ts';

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
export function scrolledBy(g: Geometry, offset: number): Geometry {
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

export interface CodeScrollerOptions {
  svg: SVGSVGElement;
  lineScroll: SVGGElement;
  getGeometry: () => Geometry | undefined;
  onScroll: () => void;
}

interface TouchScrollState {
  id: number;
  startX: number;
  startY: number;
  lastY: number;
  locked: 'code' | 'page' | 'thumb' | null;
  moved: boolean;
  startOffset: number;
  thumbScale: number;
}

let clipSeq = 0;

export class CodeScroller {
  private readonly svg: SVGSVGElement;
  private readonly lineScroll: SVGGElement;
  private readonly getGeometry: () => Geometry | undefined;
  private readonly onScroll: () => void;
  private readonly clipId = `cv-code-clip-${++clipSeq}`;
  /** Removes the scroller's own listeners on dispose, and a drag/touch gesture's as it ends. */
  private readonly listening = new AbortController();
  private drag: AbortController | null = null;
  private touchListening: AbortController | null = null;
  private touchGesture: AbortController | null = null;
  private readonly handledTouchEvents = new WeakSet<Event>();
  /** Where the code is scrolled, whether the reader put it there, and for which step. */
  private state = { offset: 0, manual: false, index: -1 };
  private touchScroll: TouchScrollState | null = null;
  private suppressClickUntil = 0;
  private frame = 0;

  constructor(opts: CodeScrollerOptions) {
    this.svg = opts.svg;
    this.lineScroll = opts.lineScroll;
    this.getGeometry = opts.getGeometry;
    this.onScroll = opts.onScroll;
    this.attachListeners();
  }

  get scroll(): Readonly<{ offset: number; manual: boolean; index: number }> {
    return this.state;
  }

  /** The step's code scroll: following its line unless the reader scrolled during it. */
  scrollFor(index: number, line: number, animate: boolean): SceneContext['scroll'] {
    const g = this.getGeometry();
    const lines = this.svg.querySelector('.cv-lines');
    this.syncTouchListeners(Boolean(g?.codeView));
    if (!g?.codeView) {
      this.state = { offset: 0, manual: false, index };
      lines?.removeAttribute('clip-path');
      return undefined;
    }
    lines?.setAttribute('clip-path', `url(#${this.clipId})`);
    const from = this.state.offset;
    if (index !== this.state.index) this.state.manual = false;
    if (!this.state.manual) this.state.offset = follow(g, line, from);
    this.state.offset = Math.max(0, Math.min(this.state.offset, g.codeView.maxScroll));
    this.state.index = index;
    const to = this.state.offset;
    return { from: animate && !this.state.manual ? from : to, to, clip: this.clipId };
  }

  /** Line targets glide with the code as it follows the step, so each stays over its line. */
  glideLines(scroll: SceneContext['scroll']): void {
    this.lineScroll.querySelector(':scope > animateTransform')?.remove();
    const shift = scroll ? scroll.to - scroll.from : 0;
    if (shift) this.lineScroll.insertAdjacentHTML('beforeend', scrollGlide(shift));
  }

  dispose(): void {
    this.listening.abort();
    this.drag?.abort();
    this.touchListening?.abort();
    this.touchListening = null;
    this.touchGesture?.abort();
    this.touchGesture = null;
    this.touchScroll = null;
    this.suppressClickUntil = 0;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** The point under a pointer or touch event, in the stage's units. */
  private point(event: { clientX: number; clientY: number }): DOMPoint | null {
    const matrix = this.svg.getScreenCTM();
    return matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : null;
  }

  /** Stage units per CSS pixel. */
  private unitsPerPixel(): number {
    const g = this.getGeometry();
    const width = this.svg.getBoundingClientRect().width;
    return width > 0 && g ? g.width / width : 1;
  }

  private inCodePanel(p: DOMPoint | null): boolean {
    const g = this.getGeometry();
    if (!g?.codeView || !p) return false;
    const { x, y, w, h } = g.code;
    return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
  }

  /** Scrolls the code to `offset`, as far as it goes. */
  private scrollTo(offset: number): void {
    const view = this.getGeometry()?.codeView;
    if (!view) return;
    const next = Math.max(0, Math.min(view.maxScroll, offset));
    if (next === this.state.offset) return;
    this.state.offset = next;
    this.state.manual = true;
    if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.onScroll();
      });
    }
  }

  private readonly endTouch = (event?: Event): void => {
    if (event) {
      if (this.handledTouchEvents.has(event)) return;
      this.handledTouchEvents.add(event);
    }
    if (this.touchScroll?.moved) {
      this.suppressClickUntil = performance.now() + 400;
    }
    this.touchGesture?.abort();
    this.touchGesture = null;
    this.touchScroll = null;
  };

  private readonly onTouchMove = (event: TouchEvent): void => {
    if (this.handledTouchEvents.has(event)) return;
    this.handledTouchEvents.add(event);
    const state = this.touchScroll;
    const view = this.getGeometry()?.codeView;
    if (!state || !view || event.touches.length !== 1) {
      this.endTouch();
      return;
    }
    const touch = Array.from(event.touches).find(t => t.identifier === state.id);
    if (!touch) return;
    const stepDy = touch.clientY - state.lastY;
    state.lastY = touch.clientY;
    if (state.locked === 'page') return;

    if (state.locked === 'thumb') {
      const dy = touch.clientY - state.startY;
      if (Math.abs(dy) >= 2) state.moved = true;
      this.scrollTo(state.startOffset + dy * state.thumbScale);
      if (event.cancelable) event.preventDefault();
      return;
    }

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
      const atTop = dy > 0 && this.state.offset <= 0.5;
      const atBottom = dy < 0 && this.state.offset >= view.maxScroll - 0.5;
      if (atTop || atBottom) {
        state.locked = 'page';
        return;
      }
      state.locked = 'code';
      if (dist >= 5) state.moved = true;
      this.scrollTo(this.state.offset - dy * this.unitsPerPixel());
      if (event.cancelable) event.preventDefault();
      return;
    }

    if (Math.hypot(touch.clientX - state.startX, touch.clientY - state.startY) >= 5) {
      state.moved = true;
    }
    this.scrollTo(this.state.offset - stepDy * this.unitsPerPixel());
    if (event.cancelable) event.preventDefault();
  };

  /**
   * Attach non-passive touch listeners only while a scrollable code window exists, so non-scrolling
   * visualizations never block page swipes, while iOS WebKit sees a permanent non-passive touchmove
   * region before touchstart arrives.
   */
  private syncTouchListeners(enabled: boolean): void {
    if (!enabled) {
      this.touchListening?.abort();
      this.touchListening = null;
      this.touchGesture?.abort();
      this.touchGesture = null;
      this.touchScroll = null;
      return;
    }
    if (this.touchListening || this.listening.signal.aborted) return;
    const ctrl = (this.touchListening = new AbortController());
    const { signal } = ctrl;

    this.svg.addEventListener(
      'touchstart',
      event => {
        this.suppressClickUntil = 0;
        this.drag?.abort();
        this.drag = null;
        this.touchGesture?.abort();
        this.touchGesture = null;
        const g = this.getGeometry();
        if (event.touches.length !== 1 || !g?.codeView) {
          this.touchScroll = null;
          return;
        }
        const touch = event.touches[0];
        const onThumb = Boolean((event.target as Element | null)?.closest?.('.cv-code-thumb'));
        if (onThumb) {
          const thumb = codeThumb(g, this.state.offset);
          if (!thumb) {
            this.touchScroll = null;
            return;
          }
          // SVG child elements ignore CSS touch-action in Chromium; preventDefault stops page pan.
          if (event.cancelable) event.preventDefault();
          this.touchScroll = {
            id: touch.identifier,
            startX: touch.clientX,
            startY: touch.clientY,
            lastY: touch.clientY,
            locked: 'thumb',
            moved: false,
            startOffset: this.state.offset,
            thumbScale: thumb.scrollPerUnit * this.unitsPerPixel(),
          };
        } else {
          if (!this.inCodePanel(this.point(touch))) {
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
            startOffset: this.state.offset,
            thumbScale: 0,
          };
        }
        // Also bind on the original touch target when it is a child element so WebKit keeps
        // delivering moves even if scene.innerHTML detaches that node mid-drag.
        const target = event.target instanceof EventTarget ? event.target : this.svg;
        if (target !== this.svg) {
          const gesture = (this.touchGesture = new AbortController());
          target.addEventListener('touchmove', this.onTouchMove as EventListener, {
            passive: false,
            signal: gesture.signal,
          });
          target.addEventListener('touchend', this.endTouch, { passive: true, signal: gesture.signal });
          target.addEventListener('touchcancel', this.endTouch, { passive: true, signal: gesture.signal });
        }
      },
      { passive: false, signal }
    );
    this.svg.addEventListener('touchmove', this.onTouchMove, { passive: false, signal });
    this.svg.addEventListener('touchend', this.endTouch, { passive: true, signal });
    this.svg.addEventListener('touchcancel', this.endTouch, { passive: true, signal });
  }

  /** Wheel or touch drag over the code, a dragged thumb, and focus on a hidden line scroll the code. */
  private attachListeners(): void {
    const { signal } = this.listening;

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
        const g = this.getGeometry();
        if (!g?.codeView || !this.inCodePanel(this.point(event))) return;
        // The browser zooms on a pinch or Ctrl+wheel, which arrive as wheel events too.
        // A scroll the page already began cannot be taken over: it stays the page's.
        if (event.ctrlKey || !event.cancelable) return;
        // Code that scrolls keeps the wheel at its ends too, so the page never moves under the reader.
        event.preventDefault();
        const lines = event.deltaMode === 1 ? 30 : event.deltaMode === 2 ? g.code.h : 1;
        this.scrollTo(this.state.offset + event.deltaY * lines * (event.deltaMode ? 1 : this.unitsPerPixel()));
      },
      { passive: false, signal }
    );

    this.svg.addEventListener(
      'pointerdown',
      event => {
        this.suppressClickUntil = 0;
        // Touch thumb drags are handled exclusively by the non-passive touchstart/touchmove path.
        if (event.pointerType === 'touch') return;
        const g = this.getGeometry();
        if (!g?.codeView || !(event.target as Element).closest?.('.cv-code-thumb')) return;
        event.preventDefault();
        event.stopPropagation();
        const start = { y: event.clientY, offset: this.state.offset };
        const scale = codeThumb(g, start.offset)!.scrollPerUnit * this.unitsPerPixel();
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
        const g = this.getGeometry();
        const line = Number((event.target as HTMLElement).dataset?.line);
        if (!g?.codeView || Number.isNaN(line)) return;
        this.scrollTo(follow(g, line, this.state.offset));
      },
      { signal }
    );
  }
}
