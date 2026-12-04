// Evaluation pane rendering: syntax-coloured expression text, rewrites, and type labels.
import type { Span, TraceOperation, TraceStep } from '../../core/trace_format.ts';
import { LINEAR, STANDARD, animateMotion, animateTransform } from '../anim/track.ts';
import { CHAR, CODE_CHAR, CODE_GUTTER, CODE_SIZE, KEYWORDS, LABEL, T } from '../constants.ts';
import { type PaneLabel, paneLabels, typeLabelWidth } from '../geometry.ts';
import { arrival, copyBegin, fills, lead, stores, walkOf } from '../model.ts';
import { paneLevels } from '../storage_path.ts';
import {
  animateAttr,
  animated,
  fade,
  glide,
  hide,
  markBox,
  pulse,
  rect,
  round,
  scaleAbout,
  settle,
  show,
  text,
} from '../svg.ts';
import { type SceneContext, inContext, typeColour, typeLabel } from './focus.ts';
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

export function paneText(
  c: SceneContext,
  x: number,
  y: number,
  paneStr: string,
  a: number,
  b: number,
  expr: Span | null | undefined
): string {
  const member = /(\.|->)$/.test(paneStr.slice(0, a));
  if (!expr) return colored(c, x, y, paneStr.slice(a, b), c.g.paneSize, true, member);
  const cuts = [a, Math.min(b, Math.max(a, expr[0])), Math.min(b, Math.max(a, expr[1])), b];
  let out = '';
  for (let i = 0; i < 3; i++) {
    const [from, to] = [cuts[i], cuts[i + 1]];
    if (from >= to) continue;
    const px = x + (from - a) * c.g.paneChar;
    const part = paneStr.slice(from, to);
    out +=
      i === 1
        ? colored(c, px, y, part, c.g.paneSize, true, /(\.|->)$/.test(paneStr.slice(0, from)))
        : text(px, y, part, c.g.paneSize, c.P.context);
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

export const settledPane = (c: SceneContext, step: TraceStep, x: number, y: number): string =>
  exprBackground(c, x, y, step.expr) +
  paneText(c, x, y, step.pane, 0, step.pane.length, step.expr);

const labelTop = (y: number, label: PaneLabel): number =>
  y - 70 - label.row * LABEL.row + (LABEL.pane - label.size) / 2;

/** The types of one step's pane, settled, with the pane's text starting at (x, y). */
export function paneTypes(c: SceneContext, step: TraceStep, x: number, y: number): string {
  const { P } = c;
  const op = step.op;
  const clash = op?.kind === 'clash';
  const labels = paneLabels(step, c.g.paneChar).map(label => ({ ...label, cx: x + label.cx }));
  const opStart = op && 'span' in op ? op.span[0] : undefined;
  const value = labels.find(label => !label.slot && label.start === opStart);
  const slot = labels.find(label => label.slot);
  let out = '';
  for (const part of step.types ?? []) {
    out +=
      `<path d="M ${round(x + part.span[0] * c.g.paneChar)} ${y + 14} H ${round(x + part.span[1] * c.g.paneChar)}" ` +
      `stroke="${typeColour(c, part.type)}" stroke-width="3" stroke-linecap="round"/>`;
  }
  for (const label of labels) {
    const top = labelTop(y, label);
    const middle = top + (label.size + 7) / 2;
    let mark = typeLabel(c, label.cx, top, label.type, label.size, typeColour(c, label.type));
    const current = c.animate && step === c.step && label === value;
    // A converted value's new unit pops; a unit that does not fit tries the slot and comes back.
    if (current && op?.kind === 'convert') {
      mark =
        `<g transform="translate(${round(label.cx)} ${round(middle)})"><g>${pulse(arrival(op) + 0.2)}` +
        `<g transform="translate(${round(-label.cx)} ${round(-middle)})">${mark}</g></g></g>`;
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
    out += `<g class="cv-pane-type">${mark}</g>`;
    if (clash && (label === value || label === slot)) {
      const w = typeLabelWidth(label.type, label.size);
      const h = label.size + 7;
      out += rect(label.cx - w / 2 - 4, top - 4, w + 8, h + 8, 'none', P.error, h / 2 + 4, 2.5);
    }
  }
  if (clash && value && slot) out += text((slot.cx + value.cx) / 2, y - 48, '≠', 26, P.error, 'middle');
  return out;
}

/** The pane, and over it the types of its parts: the old pane's give way to the new one's. */
/** Where a copied line flies from, at what size, and when; the step's code line by default. */
export interface CopyFlight {
  x?: number;
  y?: number;
  scale?: number;
  begin?: number;
}

export function pane(c: SceneContext, copying: boolean, flight: CopyFlight = {}): string {
  const { g, step, prev, op, animate } = c;
  const out = paneBody(c, copying, flight);
  if (!c.m.typed) return out;
  const types = (shown: TraceStep): string => paneTypes(c, shown, g.tx, g.ty);
  if (!animate) return out + types(step);
  const appear = (at: number, shown: TraceStep): string =>
    `<g opacity="0">${fade(0, 1, 0.25, at)}${types(shown)}</g>`;
  if (copying) return out + appear(copyBegin(c.m.steps, c.index) + T.copyTravel, step);
  if (op?.kind === 'clash') return out + appear(0.15, step);
  if (!op || !prev || stores(op) || op.kind === 'print') return out + types(step);
  return (
    out +
    `<g>${fade(1, 0, 0.2, Math.max(0, arrival(op) - 0.35))}${types(prev)}</g>` +
    appear(arrival(op) + 0.2, step)
  );
}

/**
 * The text of `prev`'s pane gives way to the step's at `at`: span `[s, e]` turns into what
 * stands there now, and the text after it glides to its new place. A result gathers from its
 * operands, which shrink into the middle of their span from `gather` on as it grows out of it.
 */
export function replaceSpan(
  c: SceneContext, prev: TraceStep, [s, e]: Span, at: number, gather: number | null
): string {
  const { g, step } = c;
  const { tx, ty } = g;
  const before = prev.pane;
  const length = step.pane.length - before.length + (e - s);
  const dx = (length - (e - s)) * g.paneChar;
  const sx = tx + s * g.paneChar;
  let old = paneText(c, sx, ty, before, s, e, prev.expr);
  let fresh = paneText(c, sx, ty, step.pane, s, s + length, step.expr);
  if (gather !== null) {
    old = scaleAbout(old, sx + ((e - s) * g.paneChar) / 2, ty - 11, 1, 0.45, gather, at - gather);
    fresh = scaleAbout(fresh, sx + (length * g.paneChar) / 2, ty - 11, 0.45, 1, at, 0.25);
  }
  return (
    paneText(c, tx, ty, before, 0, s, prev.expr) +
    `<g>${hide(at)}${old}</g>` +
    `<g opacity="0">${show(at)}${settle(fresh, ((e - s - length) / 2) * g.paneChar, at + 0.1)}</g>` +
    glide(paneText(c, tx + e * g.paneChar, ty, before, e, before.length, prev.expr), dx, at + 0.1, 0.3)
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
    out += `<g>${hide(at)}${paneText(c, tx, ty, prev.pane, 0, prev.pane.length, prev.expr)}</g>`;
    out += `<g opacity="0">${show(at)}${paneText(c, tx, ty, step.pane, 0, step.pane.length, step.expr)}</g>`;
    return out;
  }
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
    return out + replaceSpan(c, prev, op.span, at, op.kind === 'eval' || op.kind === 'convert' ? 0.15 : null);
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
    out += paneText(c, tx, ty, step.pane, 0, step.pane.length, step.expr);
    if (op.kind === 'write' && inContext(step, op.destination)) {
      const [ns, ne] = op.destination;
      out +=
        `<g opacity="0">${fade(0, 1, 0.2)}${fade(1, 0, 0.35, at + 0.15)}` +
        colored(c, tx + ns * c.g.paneChar, ty, step.pane.slice(ns, ne)) +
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
  return out + paneText(c, tx, ty, step.pane, 0, step.pane.length, step.expr);
}
