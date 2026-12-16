// Value flights for read, write, address-of, and reference bind transfers.
import type { Span } from '../../core/trace_format.ts';
import { flight } from '../anim/flight.ts';
import { CELL, T } from '../constants.ts';
import { labelCentre, valueCentre } from '../geometry.ts';
import { arrival, departure } from '../model.ts';
import { rect, round, text } from '../svg.ts';
import type { SceneContext } from './focus.ts';

/** A value in flight: boxed in its colour, centred on the origin. */
export function valueToken(c: SceneContext, value: string, color: string): string {
  const half = Math.max(28, (String(value).length * c.g.paneChar) / 2 + 12);
  return rect(-half, -25, 2 * half, 50, c.P.panel, color, 9) + text(0, 11, value, c.g.paneSize, c.P.fg, 'middle');
}

export function valueBox(
  c: SceneContext,
  value: string,
  color: string,
  path: string,
  begin: number,
  travel: number,
  end: number
): string {
  return flight({
    path,
    begin,
    dur: travel,
    end,
    fadeIn: 0.12,
    hideAt: end,
    token: valueToken(c, value, color),
    trail: {
      color,
      width: 3,
      opacity: 0.55,
      fadeIn: 0.25,
      fadeOut: 0.2,
      fadeOutAt: end - 0.2,
    },
  });
}

export function transfers(c: SceneContext): string {
  const { g, P, op } = c;
  if (!op) return '';
  const at = arrival(op);
  const begin = departure(op);
  const ty = g.ty - 11;
  const below = g.below;
  const spanCentre = (span: Span): number => g.tx + ((span[0] + span[1]) / 2) * c.g.paneChar;
  const p = (...values: number[]): string => values.map(round).join(' ');
  if (op.kind === 'read') {
    const [sx, sy] = valueCentre(g.box(op.name)!);
    const dx = spanCentre(op.span);
    return valueBox(
      c,
      op.value,
      P.read,
      `M ${p(sx, sy)} C ${p(sx, below)}, ${p(dx, below)}, ${p(dx, ty)}`,
      begin,
      T.travel,
      at
    );
  }
  if (op.kind === 'addr') {
    const cell = g.cellsOf(op.name)[0];
    const [sx, sy] = labelCentre(cell);
    const dx = spanCentre(op.span);
    const side = cell.x - 20;
    return valueBox(
      c,
      op.value,
      P.read,
      `M ${p(sx, sy)} C ${p(side, sy)}, ${p(side, cell.y + cell.h)}, ${p(side, below)} ` +
        `C ${p(side, ty)}, ${p(dx, ty - 60)}, ${p(dx, ty)}`,
      begin,
      T.travel,
      at
    );
  }
  // An argument passed flies into its parameter as a written value into its variable.
  if (op.kind === 'write' || op.kind === 'pass') {
    const sx = spanCentre(op.span);
    const [ex, ey] = valueCentre(g.box(op.name)!);
    return valueBox(
      c,
      op.value,
      P.write,
      `M ${p(sx, ty)} C ${p(sx, below)}, ${p(ex, below)}, ${p(ex, ey)}`,
      begin,
      T.travel,
      at
    );
  }
  if (op.kind === 'bind') {
    const tag = g.tags.find(t => t.name === op.name)!;
    const sx = spanCentre(op.destination);
    const ey = tag.y - tag.style.size / 2 + 4;
    return valueBox(
      c,
      op.name,
      tag.color,
      `M ${p(sx, ty)} C ${p(sx, ty - 70)}, ${p(tag.cx, ey + 70)}, ${p(tag.cx, ey)}`,
      begin,
      T.travel,
      at
    );
  }
  return '';
}
