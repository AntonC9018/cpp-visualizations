// Code panel, active-line stripe, tether to the evaluation pane, and interactive line targets.
import { CODE_CHAR, CODE_GUTTER, CODE_SIZE, type PlayerStrings } from '../constants.ts';
import type { Span } from '../../core/trace_format.ts';
import type { Geometry } from '../geometry.ts';
import { type PreparedModel, fills } from '../model.ts';
import { animateTransform } from '../anim/track.ts';
import { animateAttr, animated, esc, format, rect, round, text } from '../svg.ts';
import type { SceneContext } from './focus.ts';
import { colored } from './pane.ts';

/** The boxes `[x, y, w, h]` lighting columns `span` of `line`: one per wrapped row it reaches. */
export function spanBoxes(g: Geometry, line: number, span: Span): [number, number, number, number][] {
  const rows = g.codeRows[line];
  const wrapped = rows.length > 1;
  return rows.flatMap(row => {
    const start = Math.max(span[0], row.start);
    const end = Math.min(span[1], row.end);
    if (start >= end) return [];
    return [[
      g.code.x + CODE_GUTTER + (row.indent + start - row.start) * CODE_CHAR - 3,
      row.y - (wrapped ? 24 : 30),
      (end - start) * CODE_CHAR + 6,
      wrapped ? 31 : 40,
    ]];
  });
}

/** The columns of a line's statement: its text, without indent or trailing `;`. */
export const statementSpan = (source: string): Span => [
  source.length - source.trimStart().length,
  source.replace(/;\s*$/, '').trimEnd().length,
];

export interface CodeOptions {
  /** What the highlight covers on the step's line, instead of the line's own span. */
  span?: Span;
  /** What the highlight covered before, on `oldLine` or else the step's line: it morphs from there. */
  oldSpan?: Span;
  /** Drawn under the code text, over the highlight. */
  underlay?: string;
  /** Drawn over the code text, scrolling with it. */
  overlay?: string;
}

export function code(c: SceneContext, oldLine: number | null, options: CodeOptions = {}): string {
  const { m, g, P, step, op } = c;
  const { underlay = '', overlay = '' } = options;
  const x = g.code.x;
  const panel = rect(x, g.code.y, g.code.w, g.code.h, P.panel);
  let out = '';
  const boxes = (line: number, span?: Span): [number, number, number, number][] =>
    spanBoxes(g, line, span ?? m.spans[line] ?? statementSpan(m.source[line]));
  const y = g.lineY(step.line);
  const spans = boxes(step.line, options.span);
  const stripeColour = op?.kind === 'clash' ? P.error : fills(op) ? P.write : P.read;
  const continuationHeight = g.codeRows[step.line].at(-1)!.y - y;
  let stripe = rect(x + 8, y - 32, 4, 44 + continuationHeight, stripeColour, 'none', 0);
  let highlight = spans
    .map(([bx, by, bw, bh]) => rect(bx, by, bw, bh, P.highlight, 'none', 6))
    .join('');
  if (oldLine !== null) {
    stripe = animated(stripe, animateAttr('y', g.lineY(oldLine) - 32, y - 32));
  }
  const prev =
    oldLine !== null ? boxes(oldLine, options.oldSpan) : options.oldSpan ? boxes(step.line, options.oldSpan) : null;
  if (prev && prev.length === 1 && spans.length === 1) {
    const [ox, oy, ow, oh] = prev[0];
    const [nx, ny, nw, nh] = spans[0];
    highlight = animated(
      highlight,
      animateAttr('x', ox, nx) +
        animateAttr('y', oy, ny) +
        animateAttr('width', ow, nw) +
        animateAttr('height', oh, nh)
    );
  }
  out += stripe + highlight + underlay;
  m.source.forEach((source, i) => {
    out += text(x + 22, g.lineY(i), i + 1, 18, P.muted);
    const definition = /^\s*struct\b/.test(source);
    // Each line names what its own function's frame holds.
    const scope = c.lineContext?.(i) ?? c;
    for (const row of g.codeRows[i]) {
      out += colored(
        scope,
        x + CODE_GUTTER + row.indent * CODE_CHAR,
        row.y,
        source.slice(row.start, row.end),
        CODE_SIZE,
        definition,
        /(?:\.|->)\s*$/.test(source.slice(0, row.start))
      );
    }
  });
  for (const t of g.typeTargets) {
    if (t.underline) {
      out +=
        `<path d="M ${round(t.x + 1)} ${round(t.y + t.h - 1)} h ${round(t.w - 2)}" ` +
        `stroke="${P.muted}" stroke-width="1.6" stroke-dasharray="1.5 3.5" stroke-linecap="round" opacity="0.6"/>`;
    }
  }
  return panel + (c.scroll ? scrolling(c, out + overlay, c.scroll) : out + overlay);
}

/**
 * Code in its scrolling window: clipped to the panel, moving from the step's old offset to its
 * new one (`content` is drawn at the new), with a thumb showing where the window is.
 */
function scrolling(c: SceneContext, content: string, scroll: NonNullable<SceneContext['scroll']>): string {
  const { g, P } = c;
  const view = g.codeView;
  if (!view) return content;
  const { x, y, w, h } = g.code;
  const shift = scroll.to - scroll.from;
  const moving = shift
    ? `<g transform="translate(0 ${round(shift)})">${scrollGlide(shift)}${content}</g>`
    : content;
  const thumb = codeThumb(g, scroll.to)!;
  return (
    `<defs><clipPath id="${scroll.clip}"><rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" rx="8"/></clipPath></defs>` +
    `<g class="cv-code-scroll" clip-path="url(#${scroll.clip})">${moving}</g>` +
    `<g class="cv-code-thumb">` +
    `<rect class="cv-code-thumb-hit" x="${round(x + w - 26)}" y="${round(Math.max(y, thumb.y - 8))}" width="26" height="${round(Math.min(h, thumb.h + 16))}" fill="transparent"/>` +
    `<rect class="cv-code-thumb-bar" x="${round(x + w - 9)}" y="${round(thumb.y)}" width="6" height="${round(thumb.h)}" rx="3" fill="${P.muted}" opacity="0.55"/>` +
    `</g>`
  );
}

/** The glide of what the code window holds, from `shift` units below its place to its place. */
export const scrollGlide = (shift: number): string =>
  animateTransform({ type: 'translate', from: `0 ${round(shift)}`, to: '0 0', dur: 0.45 });

/** Inset of the thumb's track from the code window's top and bottom. */
const TRACK_INSET = 4;

/**
 * The scroll thumb at `offset`: its top and height, and the scroll offset one unit of its travel
 * along the track moves. Null when the code does not scroll.
 */
export function codeThumb(g: Geometry, offset: number): { y: number; h: number; scrollPerUnit: number } | null {
  const view = g.codeView;
  if (!view) return null;
  const track = Math.max(1, g.code.h - 2 * TRACK_INSET);
  const h = Math.min(track, Math.max(28, (track * view.h) / view.contentH));
  const travel = Math.max(1, track - h);
  return { y: g.code.y + TRACK_INSET + (travel * offset) / view.maxScroll, h, scrollPerUnit: view.maxScroll / travel };
}

/** Where a line's arcs and tethers leave the code: at the line, or the window's edge past it. */
export const lineEdge = (g: Geometry, line: number): number =>
  Math.max(g.code.y + 8, Math.min(g.code.y + g.code.h - 8, g.lineY(line) - 10));

export function tether(c: SceneContext, oldLine: number | null): string {
  const { g, P, step } = c;
  const right = g.code.x + g.code.w;
  const mid = g.pane.y + g.pane.h / 2;
  const path = (line: number): string =>
    g.stacked
      ? `M ${round(right + 5)} ${round(lineEdge(g, line))} H ${round(right + 18)} V ${mid} H ${round(g.pane.x + g.pane.w)}`
      : `M ${round(right + 5)} ${round(lineEdge(g, line))} H ${round(right + 28)} V ${mid} H ${round(g.pane.x)}`;
  const d = path(step.line);
  return animated(
    `<path d="${d}" fill="none" stroke="${P.tether}" stroke-width="2"/>`,
    oldLine !== null ? animateAttr('d', path(oldLine), d) : ''
  );
}

export function lineTargets(m: PreparedModel, S: PlayerStrings): string {
  return m.source
    .map(
      (source, i) =>
        `<rect class="cv-line" data-line="${i}" tabindex="0" role="button" ` +
        `aria-label="${esc(format(S.jump, { line: i + 1, code: source }))}" rx="6" height="48"/>`
    )
    .join('');
}

export function placeLineTargets(g: Geometry, targets: Element[]): void {
  const rightInset = g.codeView ? 26 : 12;
  const targetWidth = Math.max(0, round(g.code.w - 12 - rightInset));
  const step = g.codeRows.length > 1 ? g.lineY(1) - g.codeRows[0].at(-1)!.y : 56;
  const baseH = Math.min(48, Math.max(32, Math.round(step - 4)));
  const topOffset = Math.min(34, Math.round(baseH * 0.7));
  targets.forEach((target, i) => {
    target.setAttribute('x', String(g.code.x + 12));
    target.setAttribute('y', String(g.lineY(i) - topOffset));
    target.setAttribute('width', String(targetWidth));
    target.setAttribute('height', String(baseH + g.codeRows[i].at(-1)!.y - g.lineY(i)));
  });
}
