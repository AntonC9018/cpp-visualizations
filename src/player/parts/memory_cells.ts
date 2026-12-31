// Boxed memory cells, alignment gaps, reference tags, walk highlights, and operator marks.
import { arrayType } from '../../core/arrays.ts';
import { displayNumber } from '../../core/floats.ts';
import type { TraceStep } from '../../core/trace_format.ts';
import { CELL, CHAR, LABEL } from '../constants.ts';
import {
  type Geometry,
  type PlacedBox,
  frameOf,
  labelCentre,
  labelWidth,
} from '../geometry.ts';
import {
  arrival,
  continuesOperator,
  fills,
  landing,
  statementSteps,
  walkOf,
  walks,
} from '../model.ts';
import { memoryWalk, walkWindows } from '../storage_path.ts';
import { addressText, fade, glide, markBox, pulse, pulseAbout, rect, round, show, swapAt, text } from '../svg.ts';
import { type SceneContext, dim, typeColour, typeLabel } from './focus.ts';
import { structFrame } from './frames.ts';

/** The size of the address over a cell; its lettering is lighter than the text it was set for. */
const ADDRESS_LABEL = 17;

export function outline(c: SceneContext, box: PlacedBox, color: string): string {
  if (c.g.isStruct(box)) {
    const f = frameOf(box);
    return rect(f.x + 3, f.y + 3, f.w - 6, f.h - 6, 'none', color, 8, 3);
  }
  return rect(box.x + 4.5, box.y + 4.5, box.w - 9, box.h - 9, 'none', color, 0, 3);
}

export function tags(c: SceneContext, at: number): string {
  const { g, P, step, op } = c;
  const bound = step.refs || {};
  let out = '';
  for (const t of g.tags) {
    if (!bound[t.name]) continue;
    const h = t.style.size + 10;
    const x = t.cx - t.w / 2;
    const y = t.y - t.style.size + 1;
    const middle = y + h / 2;
    let markup = rect(x, y, t.w, h, P.panel, t.color, h / 2, 2);
    if (op && op.kind === 'alias' && op.name === t.name) {
      markup += `<g opacity="0">${fade(0, 0.45, 0.2)}${fade(0.45, 0, 0.5, at)}${rect(x, y, t.w, h, t.color, 'none', h / 2)}</g>`;
    }
    markup += text(t.cx, t.y, t.name, t.style.size, t.color, 'middle');
    if (op && op.kind === 'bind' && op.name === t.name) {
      markup = `<g opacity="0">${show(at)}${pulseAbout(t.cx, middle, markup, at - 0.05)}</g>`;
    }
    out += dim(c, t.name, markup);
  }
  return out;
}

/** Dashed boxes over the alignment gaps between cells `height` units tall. */
export function gaps(c: SceneContext, height: number): string {
  return c.g.gaps
    .map(
      ([x, w, y]) =>
        `<rect x="${round(x + 3)}" y="${y + 3}" width="${round(w - 6)}" ` +
        `height="${height - 6}" fill="none" stroke="${c.P.gapStroke}" stroke-dasharray="5 5"/>`
    )
    .join('');
}

export function memory(c: SceneContext): string {
  const { g, P, step, prev, op } = c;
  const values = fills(op) && prev ? prev.values : step.values;
  const at = op ? arrival(op) : 0;
  const writing = new Set(fills(op) ? g.cellsOf(op.name).map(l => l.name) : []);
  const live = (l: { name: string }): boolean => values[l.name] != null || writing.has(l.name);
  let out = '';

  out += gaps(c, g.leaves[0]?.h ?? CELL);
  const arrays = new Set(g.groups.filter(s => arrayType(s.type ?? '')).map(s => s.name));
  const inArray = (name: string): boolean => [...arrays].some(a => name.startsWith(a + '.'));
  // An element shows its address while something points at it, or at what starts with it.
  const startsAt = (target: string, cell: { name: string; address: number }): boolean =>
    target === cell.name ||
    (cell.name.startsWith(target + '.') && g.box(target)?.address === cell.address);
  const pointed = (shown: TraceStep | null, cell: { name: string; address: number }): boolean =>
    Boolean(shown && Object.values(shown.targets).some(t => startsAt(t, cell)));
  // Once `&` has taken an address, it stays shown until the statement ends.
  const taking = (i: number, cell: { name: string; address: number }): boolean => {
    if (i < 0) return false;
    return statementSteps(c.m.steps, i).some(j => {
      const o = c.m.steps[j].op;
      return j <= i && o?.kind === 'addr' && startsAt(o.name, cell);
    });
  };
  // A variable's start address always shows, even when an array starts it.
  const startsVariable = (cell: { name: string; address: number }): boolean =>
    g.box(cell.name.split('.')[0])?.address === cell.address;
  const addressLabel = (cell: Geometry['leaves'][number], on: boolean): string =>
    addressText(labelCentre(cell)[0], cell.y - 12, cell.address, ADDRESS_LABEL, on ? P.muted : P.grey);
  const addressOf = (cell: Geometry['leaves'][number], on: boolean): string => {
    const label = addressLabel(cell, on);
    if (startsVariable(cell)) return label;
    const now = pointed(step, cell) || taking(c.index, cell);
    const before = c.animate ? pointed(prev, cell) || taking(c.index - 1, cell) : now;
    if (now && before) return label;
    // `&` shows the address as its walk lands; a pointer's write, as the value lands.
    const appear = op?.kind === 'addr' ? landing(op) : at;
    if (now) return `<g opacity="0">${fade(0, 1, 0.3, appear)}${label}</g>`;
    if (before) return `<g>${fade(1, 0, 0.3, at)}${label}</g>`;
    return '';
  };
  for (const s of g.groups) {
    const on = g.cellsOf(s.name).some(live);
    const arrayGroup = arrays.has(s.name) || s.label.startsWith('[');
    out += structFrame(c, s, on, arrayGroup);
  }
  if (op && op.kind === 'addr') {
    const cell = g.cellsOf(op.name)[0];
    const [lx, ly] = labelCentre(cell);
    out +=
      `<g opacity="0">${fade(0, 1, 0.15, landing(op))}${fade(1, 0, 0.2, at + 0.1)}` +
      rect(lx - labelWidth(cell) / 2 - 5, ly - 13, labelWidth(cell) + 10, 24, P.readFill, P.read, 5, 2) +
      '</g>';
  }
  for (const cell of g.leaves) {
    const on = live(cell);
    const changing = writing.has(cell.name);
    const element = cell.label.startsWith('[') && inArray(cell.name);
    const color = element ? cell.color : cell.fieldColor || cell.color;
    let markup = inArray(cell.name)
      ? addressOf(cell, on)
      : addressLabel(cell, on);
    markup += text(
      cell.x + cell.w / 2,
      cell.y + cell.h + (cell.group ? 28 : 34),
      cell.label,
      cell.group ? g.fieldSize : g.nameSize,
      on ? color : P.grey,
      'middle'
    );
    markup += rect(cell.x, cell.y, cell.w, cell.h, on ? P.panel : P.deadFill, 'none', 0);
    const border = rect(cell.x + 1.5, cell.y + 1.5, cell.w - 3, cell.h - 3, 'none', on ? color : P.deadStroke, 0, 3);
    // A reference's cell is dashed: it holds an address the code never spells.
    markup += cell.ref ? border.replace('/>', ' stroke-dasharray="7 5"/>') : border;
    if (on) {
      const shown = (value: unknown): string => {
        const display =
          typeof value === 'number' ? displayNumber(value, cell.floating ? cell.size : null) : String(value);
        const length = display.length;
        const maxSize = Math.max(30, Math.round(cell.h * 0.44));
        const size = Math.min(maxSize, (cell.w - Math.min(12, cell.w / 5)) / (length * CHAR));
        const ink = value === '?' ? P.grey : P.fg;
        return cell.kind === 'ptr'
          ? addressText(0, size / 3 + 1, display, round(size), ink, cell.w - 10)
          : text(0, size / 3 + 1, display, round(size), ink, 'middle');
      };
      markup +=
        `<g transform="translate(${round(cell.x + cell.w / 2)} ${cell.y + cell.h / 2})"><g>` +
        (changing ? pulse(at - 0.2) : '');
      const before = prev ? prev.values[cell.name] : null;
      const after = step.values[cell.name];
      if (changing && !Object.is(before, after)) {
        markup += swapAt(at, before != null ? shown(before) : '', shown(after));
      } else {
        markup += shown(changing ? after : values[cell.name]);
      }
      markup += '</g></g>';
    }
    out += dim(c, cell.name, markup);
  }
  if (walks(op)) out += chainHighlight(c, fills(op) ? P.write : P.read, walkOf(op), at);
  if (op && op.kind === 'deref') {
    // Following a computed address lights the cell with the pane's `*76`, from the start.
    const lit = op.via ? at - 0.15 : 0.15;
    out += `<g opacity="0">${fade(0, 1, 0.2, lit)}${outline(c, g.box(op.target)!, P.fg)}</g>`;
  }
  out += addressBadge(c) + pastTheEnd(c);
  if (op && op.kind === 'alias') {
    out += `<g opacity="0">${fade(0, 1, 0.2, at - 0.15)}${outline(c, g.box(op.target)!, P.fg)}</g>`;
  }
  if (op && op.kind === 'bind') {
    out += `<g opacity="0">${fade(0, 1, 0.2)}${fade(1, 0, 0.35, at + 0.5)}${outline(c, g.box(op.target)!, P.fg)}</g>`;
  }
  for (const label of g.typeLabels) {
    const on = g.cellsOf(label.name).some(live);
    const color = on ? typeColour(c, label.type) : P.deadStroke;
    out += dim(c, label.name, typeLabel(c, label.cx, label.top, label.type, LABEL.memory, color));
  }
  return out + tags(c, at);
}

/** A badge in `box` over the top edge of a cell, saying `label`, that fades in at `begin`. */
function badge(
  box: { x: number; y: number; w: number; h: number },
  label: string,
  size: number,
  style: { fill: string; stroke: string; ink: string; width: number },
  begin: number | null,
  lettering: (x: number, y: number, label: string, size: number, ink: string) => string =
    (cx, cy, said, em, ink) => text(cx, cy, said, em, ink, 'middle')
): string {
  const { x, y, w, h } = box;
  return (
    `<g opacity="${begin === null ? 1 : 0}">${begin === null ? '' : fade(0, 1, 0.3, begin)}` +
    `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${h}" rx="${round(h / 4.5)}" ` +
    `fill="${style.fill}" stroke="${style.stroke}" stroke-width="${style.width}"/>` +
    lettering(x + w / 2, y + h / 2 + size * 0.375, label, size, style.ink) +
    '</g>'
  );
}

/** A badge saying the code did something undefined, over the right end of `cell`. */
export function undefinedBadge(c: SceneContext, cell: PlacedBox, begin: number | null): string {
  const { P } = c;
  const box = { x: cell.x + cell.w - 48, y: cell.y - 26, w: 46, h: 18 };
  return badge(box, '⚠ UB', 12, { fill: P.bg, stroke: P.error, ink: P.error, width: 1.5 }, begin);
}

/**
 * Through a statement, the cell it reached by following a computed address, as `*(p + 1)`, wears
 * that address, from the step that follows it on.
 */
function addressBadge(c: SceneContext): string {
  const { m, index, g, P } = c;
  const derefs = statementSteps(m.steps, index).filter(j => j <= index && m.steps[j].op?.kind === 'deref');
  return derefs
    .map(j => {
      const op = m.steps[j].op as Extract<TraceStep['op'], { kind: 'deref' }>;
      const cell = g.box(op.target);
      if (op.via || !cell || j === 0) return '';
      const address = String(cell.address);
      const box = { x: cell.x - 1, y: cell.y - 30, w: address.length * 16 * CHAR + 8, h: 24 };
      const style = { fill: P.derefFill, stroke: P.fg, ink: P.fg, width: 2 };
      return badge(box, address, 16, style, c.animate && j === index ? 0.15 : null, addressText);
    })
    .join('');
}

/** Reading or writing past the end of an array is undefined: every cell it lands on says so. */
function pastTheEnd(c: SceneContext): string {
  const { m, index, g } = c;
  const first = new Map<string, number>();
  for (let j = 0; j <= index; j++) {
    const op = m.steps[j].op;
    if (op?.kind === 'deref' && op.outside && !first.has(op.target)) first.set(op.target, j);
  }
  return [...first.entries()]
    .map(([target, j]) => {
      const cell = g.box(target);
      const op = m.steps[j].op as Extract<TraceStep['op'], { kind: 'deref' }>;
      return cell ? undefinedBadge(c, cell, c.animate && j === index ? arrival(op) - 0.3 : null) : '';
    })
    .join('');
}

/** Reading, writing or taking the address of `a.f[0]` outlines `a`, then `a.f`, then `a.f[0]`. */
export function chainHighlight(c: SceneContext, color: string, levels: string[], at: number): string {
  const { g } = c;
  const windows = memoryWalk(levels, at);
  return levels
    .map((level, k) => {
      const box = g.box(level);
      if (!box) return '';
      const [begin, leave] = windows[k];
      const hidden = begin > 0;
      const appear = hidden ? fade(0, 1, 0.15, begin) : '';
      // A light wash in the highlight colour: stronger on a cell than across a whole frame.
      const r = g.isStruct(box) ? frameOf(box) : box;
      const wash = `<g opacity="${g.isStruct(box) ? 0.1 : 0.22}">${rect(r.x + 3, r.y + 3, r.w - 6, r.h - 6, color, 'none', g.isStruct(box) ? 8 : 0)}</g>`;
      return `<g opacity="${hidden ? 0 : 1}">${appear}${fade(1, 0, 0.25, leave)}${wash}${outline(c, box, color)}</g>`;
    })
    .join('');
}

/** The pane's highlight box grows along the chain, `a` → `a.f` → `a.f[0]`, to each level's end. */
export function walkBoxes(
  ends: number[] | null,
  end: number,
  box: (chars: number) => string,
  whole: string
): string {
  if (!ends) return whole;
  const windows = walkWindows(ends.length, end);
  return ends
    .map((chars, k) => {
      const [begin, leave] = windows[k];
      return `<g opacity="0">${fade(0, 1, 0.15, begin)}${fade(1, 0, 0.2, leave)}${box(chars)}</g>`;
    })
    .join('');
}

/**
 * The operator whose operands convert, as the `+` of `a + a`: lit before the first conversion
 * starts, and through the rest, moving with the text after a conversion that changes its length.
 */
export function operatorMark(c: SceneContext, dx: number): string {
  const { op, P, g } = c;
  if (op?.kind !== 'convert' || !op.operator) return '';
  const [s, e] = op.operator;
  const at = arrival(op);
  const opens = !c.animate || !continuesOperator(c.m.steps, c.index);
  const lasts = continuesOperator(c.m.steps, c.index + 1);
  const box = markBox(g.tx + s * g.paneChar, g.ty, (e - s) * g.paneChar, P.fg, P.derefFill);
  const moved = s >= op.span[1] && dx !== 0 ? glide(box, dx, at + 0.1, 0.3) : box;
  return (
    `<g opacity="${opens ? 0 : 1}">${opens ? fade(0, 1, 0.25) : ''}` +
    `${lasts ? '' : fade(1, 0, 0.3, at + 0.3)}${moved}</g>`
  );
}
