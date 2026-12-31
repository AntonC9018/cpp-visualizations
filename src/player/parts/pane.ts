// Evaluation pane rendering: syntax-coloured expression text, rewrites, and type labels.
import type { Span, TraceOperation, TraceStep } from '../../core/trace_format.ts';
import type { AddressedPane } from '../addresses.ts';
import { LINEAR, STANDARD, animateMotion, animateTransform, animateValue } from '../anim/track.ts';
import { CHAR, CODE_CHAR, CODE_GUTTER, CODE_SIZE, KEYWORDS, LABEL, T } from '../constants.ts';
import { type PaneLabel, paneLabels, typeLabelWidth } from '../geometry.ts';
import { arrival, copyBegin, fills, lead, opensScaling, opensStatement, scalingOf, stores, walkOf, workSeconds } from '../model.ts';
import { paneLevels } from '../storage_path.ts';
import {
  addressText,
  animateAttr,
  animated,
  bold,
  fade,
  glide,
  hide,
  markBox,
  pulseAbout,
  rect,
  round,
  scaleAbout,
  settle,
  show,
  swapAt,
  swept,
  text,
} from '../svg.ts';
import { type SceneContext, inContext, pointeeHighlight, pointeeOf, typeColour, typeLabel } from './focus.ts';
import { operatorMark, walkBoxes } from './memory_cells.ts';

export { typeColour, typeLabel };

export function colored(
  c: SceneContext,
  x: number,
  y: number,
  value: string,
  size = c.g.paneSize,
  mute = true,
  member = false
): string {
  let out = '';
  let cx = x;
  let isMember = member;
  for (const token of value.split(/(\b[A-Za-z_]\w*\b)/)) {
    if (!token) continue;
    const owner = !isMember ? c.g.owner(token) : undefined;
    const field = !owner ? c.g.field(token) : undefined;
    const color = owner
      ? owner.color
      : field
        ? (field.fieldColor ?? c.P.fg)
        : mute && KEYWORDS.has(token)
          ? c.P.context
          : c.P.fg;
    out += text(cx, y, token, size, color);
    isMember = /(\.|->)$/.test(token);
    cx += token.length * size * CHAR;
  }
  return out;
}

/** A step's pane, or a waiting caller's, as it is drawn. */
export type ShownPane = AddressedPane & { expr?: Span | null };

/** How much wider than its monospaced place in the text an address may be. */
const ADDRESS_ROOM = 1.12;

/**
 * Characters `[a, b)` of `value` with their start at `x`: addresses in their own lettering, each
 * centred where monospaced ones would stand, and the rest as `plain` draws it.
 */
export function lettered(
  x: number,
  y: number,
  { pane: value, addresses }: AddressedPane,
  [a, b]: Span,
  size: number,
  ink: (span: Span) => string,
  plain: (x: number, span: Span) => string
): string {
  const at = (k: number): number => x + (k - a) * size * CHAR;
  let out = '';
  let from = a;
  for (const [s, e] of addresses) {
    if (s < a || e > b) continue;
    if (s > from) out += plain(at(from), [from, s]);
    out += addressText((at(s) + at(e)) / 2, y, value.slice(s, e), size, ink([s, e]), (at(e) - at(s)) * ADDRESS_ROOM);
    from = e;
  }
  return from < b ? out + plain(at(from), [from, b]) : out;
}

/** Characters `[a, b)` of a pane, coloured, but muted outside the part being evaluated. */
export function paneText(
  c: SceneContext,
  x: number,
  y: number,
  shown: ShownPane,
  a = 0,
  b = shown.pane.length,
  size = c.g.paneSize
): string {
  const { pane: value, expr } = shown;
  const [lit, unlit] = expr ?? [a, b];
  const evaluated = ([s, e]: Span): boolean => s >= lit && e <= unlit;
  const clamp = (k: number): number => Math.min(b, Math.max(a, k));
  const cuts = [a, clamp(lit), clamp(unlit), b];
  let out = '';
  for (let i = 0; i < 3; i++) {
    const part: Span = [cuts[i], cuts[i + 1]];
    if (part[0] >= part[1]) continue;
    out += lettered(
      x + (part[0] - a) * size * CHAR, y, shown, part, size,
      span => (evaluated(span) ? c.P.fg : c.P.context),
      (px, [s, e]) =>
        i === 1
          ? colored(c, px, y, value.slice(s, e), size, true, /(\.|->)$/.test(value.slice(0, s)))
          : text(px, y, value.slice(s, e), size, c.P.context)
    );
  }
  return out;
}

export function exprBackground(
  c: SceneContext,
  x: number,
  y: number,
  expr: Span | null | undefined,
  from: Span | null | undefined = null,
  begin = 0
): string {
  if (!expr || expr[0] === expr[1]) return '';
  const box = (e: Span): [number, number] => [
    x + e[0] * c.g.paneChar - 4,
    (e[1] - e[0]) * c.g.paneChar + 8,
  ];
  const [bx, bw] = box(expr);
  if (from && from[1] > from[0] && (from[0] !== expr[0] || from[1] !== expr[1])) {
    const [fx, fw] = box(from);
    const anims =
      animateAttr('x', fx, bx, 0.3, begin) + animateAttr('width', fw, bw, 0.3, begin);
    return animated(rect(fx, y - 33, fw, 44, c.P.highlight, 'none', 6), anims);
  }
  return rect(bx, y - 33, bw, 44, c.P.highlight, 'none', 6);
}

export const settledPane = (c: SceneContext, step: ShownPane, x: number, y: number): string =>
  exprBackground(c, x, y, step.expr) +
  paneText(c, x, y, step);

const labelTop = (y: number, label: PaneLabel): number =>
  y - 70 - label.row * LABEL.row + (LABEL.pane - label.size) / 2;

/** The line under a typed part of the pane's text, which starts at (x, y). */
const underline = (c: SceneContext, x: number, y: number, [s, e]: Span, type: string): string =>
  `<path d="M ${round(x + s * c.g.paneChar)} ${y + 14} H ${round(x + e * c.g.paneChar)}" ` +
  `stroke="${typeColour(c, type)}" stroke-width="3" stroke-linecap="round"/>`;

/** The types of one step's pane, settled, with the pane's text starting at (x, y). */
export const paneTypes = (c: SceneContext, step: TraceStep, x: number, y: number): string =>
  paneTypePieces(c, step, x, y).join('');

/** The types of one step's pane, one piece per underline, label or mark. */
function paneTypePieces(c: SceneContext, step: TraceStep, x: number, y: number): string[] {
  const { P } = c;
  const op = step.op;
  const clash = op?.kind === 'clash';
  const labels = paneLabels(step, c.g.paneChar).map(label => ({ ...label, cx: x + label.cx }));
  const opStart = op && 'span' in op ? op.span[0] : undefined;
  const value = labels.find(label => !label.slot && label.start === opStart);
  const slot = labels.find(label => label.slot);
  const out = (step.types ?? []).map(part => underline(c, x, y, part.span, part.type));
  for (const label of labels) {
    const top = labelTop(y, label);
    const middle = top + (label.size + 7) / 2;
    let mark = typeLabel(c, label.cx, top, label.type, label.size, typeColour(c, label.type));
    const current = c.animate && step === c.step && label === value;
    // A converted value's new unit pops; a unit that does not fit tries the slot and comes back.
    if (current && op?.kind === 'convert') {
      mark = pulseAbout(label.cx, middle, mark, arrival(op) + 0.2);
    }
    if (current && clash && slot) {
      mark =
        `<g>` +
        animateMotion({
          path: `M 0 0 H ${round(slot.cx - label.cx)}`,
          keyPoints: [0, 0.75, 0],
          times: [0, 0.55, 1],
          calcMode: 'linear',
          begin: 0.35,
          dur: T.clash - 0.4,
        }) +
        `${mark}</g>`;
    }
    out.push(`<g class="cv-pane-type">${mark}</g>`);
    if (clash && (label === value || label === slot)) {
      const w = typeLabelWidth(label.type, label.size);
      const h = label.size + 7;
      out.push(rect(label.cx - w / 2 - 4, top - 4, w + 8, h + 8, 'none', P.error, h / 2 + 4, 2.5));
    }
  }
  if (clash && value && slot) out.push(text((slot.cx + value.cx) / 2, y - 48, '≠', 26, P.error, 'middle'));
  return out;
}

/** Where a copied line flies from, at what size, and when; the step's code line by default. */
export interface CopyFlight {
  x?: number;
  y?: number;
  scale?: number;
  begin?: number;
}

/** The pane, and over it the types of its parts. */
export function pane(c: SceneContext, copying: boolean, flight: CopyFlight = {}): string {
  return paneBody(c, copying, flight) + paneTypeLayer(c, copying) + scalingLabels(c);
}

/** The types over the pane: the old pane's give way to the new one's. */
export function paneTypeLayer(c: SceneContext, copying: boolean): string {
  const { g, step, prev, op, animate } = c;
  if (!c.m.typed) return '';
  const types = (shown: TraceStep): string => paneTypes(c, shown, g.tx, g.ty);
  const pieces = (shown: TraceStep): string[] => paneTypePieces(c, shown, g.tx, g.ty);
  if (!animate) return types(step);
  const appear = (at: number, shown: TraceStep): string =>
    `<g opacity="0">${fade(0, 1, 0.25, at)}${types(shown)}</g>`;
  if (copying) return appear(copyBegin(c.m.steps, c.index) + T.copyTravel, step);
  if (op?.kind === 'clash') return appear(0.15, step);
  if (!op || !prev || stores(op) || op.kind === 'print') return types(step);
  // What stands the same in both panes stays put; the rest of the old gives way to the new, but
  // only once the pointee of a scaling has left its label.
  const [before, after] = [pieces(prev), pieces(step)];
  const kept = after.filter(piece => before.includes(piece));
  const gone = before.filter(piece => !kept.includes(piece));
  const fresh = after.filter(piece => !kept.includes(piece));
  const leaves = opensScaling(op) ? arrival(op) - 0.1 : Math.max(0, arrival(op) - 0.35);
  return (
    kept.join('') +
    `<g>${fade(1, 0, 0.2, leaves)}${gone.join('')}</g>` +
    `<g opacity="0">${fade(0, 1, 0.25, arrival(op) + 0.2)}${fresh.join('')}</g>`
  );
}

/** A pointer operand's label over the pane, at `cx` and `top`, and the parts it underlines. */
interface OperandLabel {
  cx: number;
  top: number;
  size: number;
  type: string;
  under: Span[];
}

/**
 * The labels of the pointer operands at `pointers` in `shown`'s pane: the pane's own when it is
 * typed; else ones just above the pane, each underlining its operands, neighbours sharing one.
 */
function operandLabels(c: SceneContext, shown: TraceStep, pointers: Span[], type: string): OperandLabel[] {
  const { g } = c;
  const out: OperandLabel[] = [];
  if (c.m.typed) {
    const labels = paneLabels(shown, g.paneChar);
    for (const [start] of pointers) {
      // A label shared by neighbours of one type keeps the first one's start.
      const label = labels.filter(l => l.type === type && l.start <= start).at(-1);
      if (!label || out.some(l => l.cx === g.tx + label.cx)) continue;
      out.push({ cx: g.tx + label.cx, top: labelTop(g.ty, label), size: label.size, type, under: [] });
    }
    return out;
  }
  const size = LABEL.memory;
  const width = typeLabelWidth(type, size) + 12;
  // Suspended caller panes sit directly above the active pane, so put the operand label below it.
  const top = shown.stack?.length ? g.pane.y + g.pane.h + 8 : g.pane.y - (size + 7) - 12;
  for (const span of pointers) {
    const cx = g.tx + ((span[0] + span[1]) / 2) * g.paneChar;
    const last = out.at(-1);
    if (last && cx - last.cx < width) {
      last.cx = (last.cx * last.under.length + cx) / (last.under.length + 1);
      last.under.push(span);
    } else {
      out.push({ cx, top, size, type, under: [span] });
    }
  }
  return out;
}

const operandLabel = (c: SceneContext, l: OperandLabel): string =>
  l.under.map(span => underline(c, c.g.tx, c.g.ty, span, l.type)).join('') +
  typeLabel(c, l.cx, l.top, l.type, l.size, typeColour(c, l.type));

/**
 * The pointer operands' labels through a scaling. With types off they show up over the pane as
 * it opens, and go as the sum or difference takes the operands in. As it opens, the pointee in
 * them is highlighted and flies down into `sizeof(T)`.
 */
function scalingLabels(c: SceneContext): string {
  const { m, step, prev, op, index } = c;
  const next = index + 1 < m.steps.length && !opensStatement(m.steps, index + 1) ? scalingOf(m.steps[index + 1].op) : null;
  // A step of the scaling shows the operands the next step scales on.
  const settled = scalingOf(step.op) && next ? operandLabels(c, step, next.pointers, next.type) : [];
  const own = (labels: OperandLabel[]): string => (m.typed ? '' : labels.map(l => operandLabel(c, l)).join(''));
  const scaling = scalingOf(op);
  if (!prev || !scaling) return own(settled);
  const at = arrival(op!);
  const before = operandLabels(c, prev, scaling.pointers, scaling.type);
  // The operands are taken in once no step after scales on them.
  const taken = !settled.length;
  const opens = opensScaling(op);
  let out = '';
  if (taken) out += `<g>${fade(1, 0, 0.15, at - 0.2)}${own(before)}</g>`;
  else {
    const moved = settled.length === before.length && before.length ? [settled[0].cx - before[0].cx, settled[0].top - before[0].top] : [0, 0];
    const shown = opens ? `<g opacity="0">${fade(0, 1, 0.25, 0.1)}${own(before)}</g>` : own(before);
    out += moved[0] || moved[1]
      ? `<g>${animateTransform({ type: 'translate', from: '0 0', to: `${round(moved[0])} ${round(moved[1])}`, begin: at, dur: 0.3 })}${shown}</g>`
      : shown;
  }
  if (!opens || !before.length) return out;
  const leaves = at - 0.1;
  const highlighted = before
    .map(l => pointeeHighlight(c, l.cx, l.top, l.type, l.size, typeColour(c, l.type), 0.4))
    .join('');
  return out + `<g>${fade(1, 0, 0.01, leaves)}${highlighted}</g>` + pointeeFlight(c, before[0], leaves, at + 0.45);
}

/**
 * The highlighted pointee leaves the label `from` at `begin` and flies down into `sizeof(T)`,
 * landing at `land`, where it fades back into the pane's text.
 */
function pointeeFlight(c: SceneContext, from: OperandLabel, begin: number, land: number): string {
  const { g, P, step } = c;
  const pointee = pointeeOf(from.type);
  const at = step.pane.indexOf(`sizeof(${pointee})`);
  if (at < 0) return '';
  const [x, y] = [g.tx + (at + 'sizeof('.length) * g.paneChar, g.ty];
  const [fx, fy] = [from.cx - (from.type.length * from.size * CHAR) / 2, from.top + from.size + 1];
  const scale = round(from.size / g.paneSize);
  const dur = land - begin;
  // It leaves in the label's colours and lands in the pane's.
  const recolour = (attributeName: string, from: string, to: string): string =>
    animateValue({ attributeName, from, to, dur, begin });
  const word =
    `<g fill="${P.pointee}" stroke="${P.pointeeHalo}">` +
    recolour('fill', P.pointee, P.pointeeLanded) +
    recolour('stroke', P.pointeeHalo, P.pane) +
    bold(text(0, 0, pointee, g.paneSize, 'inherit'), 'inherit', g.paneSize) +
    '</g>';
  return (
    `<g opacity="0">${fade(0, 1, 0.01, begin)}${fade(1, 0, 0.01, land)}` +
    `<g transform="translate(${round(fx)} ${round(fy)})">` +
    animateTransform({ type: 'translate', from: `${round(fx)} ${round(fy)}`, to: `${round(x)} ${round(y)}`, begin, dur }) +
    `<g transform="scale(${scale})">${animateTransform({ type: 'scale', from: scale, to: 1, begin, dur })}${word}</g>` +
    '</g></g>' +
    `<g opacity="0">${fade(0, 1, 0.01, land)}${fade(1, 0, 0.15, land + 0.4)}` +
    `<g transform="translate(${round(x)} ${round(y)})">${word}</g></g>`
  );
}

/**
 * The text of `prev`'s pane gives way to the step's at `at`: span `[s, e]` turns into what
 * stands there now, and the text after it glides to its new place. A result gathers from its
 * operands, which shrink into the middle of their span from `gather` on as it grows out of it.
 */
export function replaceSpan(
  c: SceneContext, prev: ShownPane, [s, e]: Span, at: number, gather: number | null
): string {
  const { g, step } = c;
  const { tx, ty } = g;
  const before = prev.pane;
  const length = step.pane.length - before.length + (e - s);
  const dx = (length - (e - s)) * g.paneChar;
  const sx = tx + s * g.paneChar;
  let old = paneText(c, sx, ty, prev, s, e);
  let fresh = paneText(c, sx, ty, step, s, s + length);
  if (gather !== null) {
    old = scaleAbout(old, sx + ((e - s) * g.paneChar) / 2, ty - 11, 1, 0.45, gather, at - gather);
    fresh = scaleAbout(fresh, sx + (length * g.paneChar) / 2, ty - 11, 0.45, 1, at, 0.25);
  }
  return (
    paneText(c, tx, ty, prev, 0, s) +
    `<g>${hide(at)}${old}</g>` +
    `<g opacity="0">${show(at)}${settle(fresh, ((e - s - length) / 2) * g.paneChar, at + 0.1)}</g>` +
    glide(paneText(c, tx + e * g.paneChar, ty, prev, e), dx, at + 0.1, 0.3)
  );
}

/**
 * `1` opening into `(1 × sizeof(int))`: lit first, it slides to where it now stands, and what is
 * new around it shows up as it settles.
 */
function opening(c: SceneContext, prev: ShownPane, op: TraceOperation & { span: Span }): string {
  const { g, P, step } = c;
  const { tx, ty, paneChar } = g;
  const before = prev.pane;
  const [s, e] = op.span;
  const length = step.pane.length - before.length + (e - s);
  const k = step.pane.slice(s, s + length).indexOf(before.slice(s, e));
  const at = arrival(op);
  const sx = tx + s * paneChar;
  const lit = swept(sx - 2, ty - g.paneSize * 0.95, (e - s) * paneChar + 4, g.paneSize * 1.25,
    `rx="2" fill="${P.fg}" fill-opacity="0.2"`, lead(op), T.sweep);
  return (
    exprBackground(c, tx, ty, step.expr, prev.expr, at + 0.1) +
    `<g>${fade(1, 0, 0.2, at - 0.1)}${lit}</g>` +
    paneText(c, tx, ty, prev, 0, s) +
    glide(paneText(c, sx, ty, prev, s, e), k * paneChar, at, 0.3) +
    `<g opacity="0">${fade(0, 1, 0.3, at + 0.15)}` +
    paneText(c, sx, ty, step, s, s + k) +
    paneText(c, sx + (k + e - s) * paneChar, ty, step, s + k + (e - s), s + length) +
    '</g>' +
    glide(paneText(c, tx + e * paneChar, ty, prev, e), (length - (e - s)) * paneChar, at, 0.3)
  );
}

/** The written variable's name in the pane, its box growing along its chain. */
function writeDestination(c: SceneContext, op: Extract<TraceOperation, { kind: 'write' }>, tight: number): string {
  const { g, P, step } = c;
  const at = arrival(op);
  const [ns, ne] = op.destination;
  const destination = (chars: number): string =>
    rect(g.tx + ns * g.paneChar - 3, g.ty - 32, chars * g.paneChar + 6 - tight, 42, 'none', P.write, 6, 2);
  return walkBoxes(
    paneLevels(walkOf(op), step.pane, ns),
    at + 0.4,
    destination,
    `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.3, at + 0.4)}${destination(ne - ns)}</g>`
  );
}

function paneBody(c: SceneContext, copying: boolean, flight: CopyFlight = {}): string {
  const { g, P, step, prev, op } = c;
  const tx = g.tx;
  const ty = g.ty;
  let out = `<g class="cv-pane">${rect(g.pane.x, g.pane.y, g.pane.w, g.pane.h, P.pane)}</g>`;
  if (copying) {
    const srcLine = c.m.source[step.line] ?? '';
    const leadIndent = srcLine.length - srcLine.trimStart().length;
    const sx = flight.x ?? g.code.x + CODE_GUTTER + leadIndent * CODE_CHAR;
    const sy = flight.y ?? g.lineY(step.line);
    const begin = flight.begin ?? copyBegin(c.m.steps, c.index);
    const total = begin + T.copyTravel;
    if (prev) {
      out += `<g>${fade(1, 0, 0.3, begin + 0.2)}${settledPane(c, prev, tx, ty)}</g>`;
    }
    const scale = flight.scale ?? CODE_SIZE / c.g.paneSize;
    out +=
      `<g opacity="0">${show(begin)}` +
      animateMotion({
        dur: total,
        path: `M ${round(sx)} ${round(sy)} L ${tx} ${ty}`,
        keyPoints: [0, 0, 1],
        times: [0, Number((begin / total).toFixed(4)), 1],
        ease: [LINEAR, STANDARD],
      }) +
      `<g transform="scale(${scale})">` +
      animateTransform({
        type: 'scale',
        from: scale,
        to: 1,
        begin,
        dur: T.copyTravel,
      }) +
      `<g opacity="0">${fade(0, 1, 0.12, begin)}${fade(1, 0, 0.12, total)}` +
      rect(-8, -36, step.pane.length * c.g.paneChar + 16, 48, P.highlight, P.read, 7, 2) +
      '</g>' +
      settledPane(c, step, 0, 0) +
      '</g></g>';
    return out;
  }
  if (op?.kind === 'read' && op.compound && prev) {
    // `a += b` opens into `a = 5 + b`: the read value lands on the operator, and the pane, which
    // changes all over, turns into its opened form at once, the value marked where it now stands.
    const [s, e] = op.span;
    const at = arrival(op);
    const left = prev.pane.slice(0, s).trimEnd().length + ' = '.length;
    out += exprBackground(c, tx, ty, step.expr, prev.expr, at);
    // The operand it reads, the whole pane before the operator, grows its box along its chain.
    const operand = prev.pane.length - prev.pane.trimStart().length;
    out += walkBoxes(
      paneLevels(walkOf(op), prev.pane, operand),
      at - 0.1,
      chars => markBox(tx + operand * c.g.paneChar, ty, chars * c.g.paneChar, P.read, P.readFill),
      ''
    );
    out +=
      `<g opacity="0">${fade(0, 1, 0.15)}${hide(at)}` +
      `${markBox(tx + s * c.g.paneChar, ty, (e - s) * c.g.paneChar, P.read, P.readFill)}</g>` +
      `<g opacity="0">${show(at)}${fade(1, 0, 0.3, at + 0.3)}` +
      `${markBox(tx + left * c.g.paneChar, ty, op.value.length * c.g.paneChar, P.read, P.readFill)}</g>`;
    out += swapAt(
      at,
      paneText(c, tx, ty, prev),
      paneText(c, tx, ty, step)
    );
    return out;
  }
  if (op && prev && opensScaling(op)) return out + opening(c, prev, op);
  if (
    op &&
    prev &&
    (op.kind === 'read' ||
      op.kind === 'addr' ||
      op.kind === 'deref' ||
      op.kind === 'eval' ||
      op.kind === 'alias' ||
      op.kind === 'convert')
  ) {
    const before = prev.pane;
    const [s, e] = op.span;
    const length = step.pane.length - before.length + (e - s);
    const at = arrival(op);
    const dx = (length - (e - s)) * c.g.paneChar;
    const sx = tx + s * c.g.paneChar;
    const [stroke, fill] =
      op.kind === 'read' || op.kind === 'addr'
        ? [P.read, P.readFill]
        : op.kind === 'convert'
          ? [P.write, P.writeFill]
          : [P.fg, P.derefFill];
    out += exprBackground(c, tx, ty, step.expr, prev.expr, at + 0.1);
    // `&a.f` grows its box from `&a`.
    out += walkBoxes(
      op.kind === 'read' || op.kind === 'addr' ? paneLevels(walkOf(op), before, s) : null,
      at - 0.1,
      chars => markBox(sx, ty, chars * c.g.paneChar, stroke, fill),
      `<g opacity="0">${fade(0, 1, 0.15, lead(op))}${fade(1, 0, 0.2, at - 0.1)}${markBox(sx, ty, (e - s) * c.g.paneChar, stroke, fill)}</g>`
    );
    out += operatorMark(c, dx);
    return out + replaceSpan(c, prev, op.span, at, op.kind === 'eval' || op.kind === 'convert' ? 0.15 + workSeconds(op) : null);
  }
  out += exprBackground(c, tx, ty, step.expr);
  if (fills(op)) {
    // The value written, or the argument passed, lights until it lands in its cell.
    const at = arrival(op);
    const [vs, ve] = op.span;
    const tight = op.kind === 'write' && op.destination[1] === vs ? 4 : 0;
    out +=
      `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.2, at + 0.15)}` +
      rect(tx + vs * c.g.paneChar - 3 + tight, ty - 32, (ve - vs) * c.g.paneChar + 6 - tight, 42, P.writeFill, P.write, 6, 2) +
      '</g>';
    if (op.kind === 'write') out += writeDestination(c, op, tight);
    out += paneText(c, tx, ty, step);
    if (op.kind === 'write' && inContext(step, op.destination)) {
      const [ns, ne] = op.destination;
      out +=
        `<g opacity="0">${fade(0, 1, 0.2)}${fade(1, 0, 0.35, at + 0.15)}` +
        paneText(c, tx + ns * c.g.paneChar, ty, { ...step, expr: null }, ns, ne) +
        '</g>';
    }
    return out;
  }
  if (op && op.kind === 'bind') {
    const at = arrival(op);
    const [vs, ve] = op.span;
    const [ns, ne] = op.destination;
    out += `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.2, at + 0.15)}${markBox(tx + ns * c.g.paneChar, ty, (ne - ns) * c.g.paneChar, P.fg, P.derefFill)}</g>`;
    out +=
      `<g opacity="0">${fade(0, 1, 0.15)}${fade(1, 0, 0.3, at + 0.4)}` +
      rect(tx + vs * c.g.paneChar - 3, ty - 32, (ve - vs) * c.g.paneChar + 6, 42, 'none', P.fg, 6, 2) +
      '</g>';
  }
  return out + paneText(c, tx, ty, step);
}
